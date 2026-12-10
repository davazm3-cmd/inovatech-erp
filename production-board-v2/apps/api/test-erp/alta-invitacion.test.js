import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID, createHash} from 'node:crypto';
import {owner, sesion, nuevaApp, config, USERS} from './helpers.js';
import {poolRuntime} from '../src/conexiones.js';
import {ApiError} from '../src/security.js';

// Alta por invitación (AUD-18; H-03, OPE-02) y entrada sin segundo factor (SEG-07, retirado el 2026-10-21), con un proveedor OIDC falso que entrega las claims
// de cada intento (la vía con el Keycloak de desarrollo la cubre tests/erp-invitacion.e2e.mjs sobre una base --instalar).
//   invitar → el código se muestra una sola vez y la base guarda su huella → /auth/invitacion → proveedor → callback →
//   usuario con su cuenta (issuer, sub), solo los permisos de sus roles, invitación «vinculada» y bitácora.
const lab = config.labId;
const sha = v => createHash('sha256').update(v).digest('hex');
const NAV = {accept: 'text/html,application/xhtml+xml', 'sec-fetch-mode': 'navigate'};
let app, runtime;
const S = {};
const P = proveedorFalso();

// Proveedor falso con el contrato de proveedorOidc (oidc.js): cada URL de autorización lleva el estado del intento y el
// canje devuelve las claims fijadas para ese intento (con el nonce y el estado que la API espera).
function proveedorFalso() {
  const intentos = new Map();
  let proximas = null;
  const prompts = [];
  return {
    prompts,
    claims(c) {proximas = c;},
    actual: () => ({falso: true}),
    obtener: async () => ({falso: true}),
    calentar() {}, cerrar() {},
    urlAutorizacion: (_c, p) => {
      assert.ok(['login', 'create'].includes(p.prompt), p.prompt);
      prompts.push(p.prompt);
      assert.equal(p.code_challenge_method, 'S256');
      intentos.set(p.state, {nonce: p.nonce, claims: proximas});
      return new URL(`http://proveedor.invalid/auth?state=${encodeURIComponent(p.state)}`);
    },
    canjear: async (_c, url, {expectedState, expectedNonce}) => {
      const state = url.searchParams.get('state');
      const i = intentos.get(state);
      if (!i || state !== expectedState || i.nonce !== expectedNonce) throw new Error('canje inválido');
      intentos.delete(state);
      return {...i.claims};
    },
    urlCierre: () => new URL('http://proveedor.invalid/logout'),
  };
}
const cookieDe = (r, nombre) => [].concat(r.headers['set-cookie'] ?? []).find(c => c.startsWith(`${nombre}=`))?.split(';')[0] ?? null;

before(async () => {
  app = await nuevaApp({oidc: P});
  runtime = poolRuntime(config, {max: 2});
  for (const u of ['admin', 'tecnico', 'direccion']) S[u] = await sesion(u);
});
after(async () => {
  // Las personas dadas de alta aquí (cuentas «sub-…») no deben alterar a las suites siguientes: sin roles y suspendidas.
  const altas = "SELECT user_id FROM user_identities WHERE laboratory_id=$1 AND subject LIKE 'sub-%'";
  await owner.query(`DELETE FROM user_roles WHERE laboratory_id=$1 AND user_id IN (${altas})`, [lab]);
  await owner.query(`UPDATE users SET active=false WHERE laboratory_id=$1 AND id IN (${altas})`, [lab]);
  await app.close(); await runtime.end(); await owner.end();
});

const post = (a, s, url, payload, key = randomUUID()) => a.inject({method: 'POST', url, payload,
  headers: {cookie: `innovatech_session=${s.token}`, origin: config.origin, 'x-csrf-token': s.csrf, 'idempotency-key': key}});
async function invitar(a, {roles = ['Calidad'], key = randomUUID(), email = `invitada-${randomUUID().slice(0, 8)}@example.invalid`} = {}) {
  const ids = (await owner.query('SELECT id FROM roles WHERE laboratory_id=$1 AND label=ANY($2::text[])', [lab, roles])).rows.map(r => r.id);
  assert.equal(ids.length, roles.length);
  const r = await post(a, S.admin, '/api/v1/configuracion/invitaciones', {email, display_name: `Persona invitada ${email.slice(9, 17)} · SINTÉTICA`, role_ids: ids}, key);
  return {r, body: r.json(), email, ids, key};
}
// Presenta el código como lo haría el formulario de /auth/invitacion y sigue hasta el callback con las claims dadas.
async function presentar(a, proveedor, codigo, claims, headers = {}) {
  proveedor.claims(claims);
  return a.inject({method: 'POST', url: '/auth/invitacion', payload: `codigo=${encodeURIComponent(codigo)}`,
    headers: {...headers, 'content-type': 'application/x-www-form-urlencoded', origin: config.origin}});
}
const callback = (a, form, headers = {}) => a.inject({url: `/auth/callback?code=falso&state=${encodeURIComponent(new URL(form.headers.location).searchParams.get('state'))}`,
  headers: {...headers, cookie: cookieDe(form, 'innovatech_oidc')}});
async function aceptar(a, proveedor, codigo, claims, {headers = NAV} = {}) {
  const form = await presentar(a, proveedor, codigo, claims, headers);
  if (form.statusCode !== 303) return {form};
  const cb = await callback(a, form, headers);
  return {form, cb, sesion: cookieDe(cb, 'innovatech_session')};
}

test('H-03 · invitar → aceptar con la cuenta del proveedor: usuario, identidad, solo los permisos de sus roles, vinculada y bitácora', async () => {
  const {r, body, email, ids, key} = await invitar(app);
  assert.equal(r.statusCode, 201, r.body);
  assert.match(body.codigo, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(body.enlace, `${config.origin}/auth/invitacion#${body.codigo}`);
  const horas = (new Date(body.vence_en) - Date.now()) / 3600000;
  assert.ok(horas > 71.9 && horas <= 72, `vence en 72 h (${horas})`);
  // La base guarda solo la huella; el resultado guardado de la operación no tiene el código; repetir la clave no lo muestra.
  const fila = (await owner.query('SELECT code_hash,status FROM user_invitations WHERE laboratory_id=$1 AND id=$2', [lab, body.invitation_id])).rows[0];
  assert.deepEqual(fila, {code_hash: sha(body.codigo), status: 'pendiente'});
  const op = (await owner.query('SELECT result::text AS r FROM operations WHERE laboratory_id=$1 AND operation_id=$2', [lab, key])).rows[0].r;
  assert.ok(!op.includes(body.codigo), 'el código no queda en el resultado de la operación');
  const replay = await post(app, S.admin, '/api/v1/configuracion/invitaciones', {email, display_name: `Persona invitada ${email.slice(9, 17)} · SINTÉTICA`, role_ids: ids}, key);
  assert.equal(replay.statusCode, 201);
  assert.deepEqual(Object.keys(replay.json()).sort(), ['invitation_id', 'operation_id', 'status', 'vence_en']);
  assert.equal((await owner.query("SELECT count(*)::int n FROM audit_entries WHERE entity_id=$1 AND action='codigo_invitacion_emitido'", [body.invitation_id])).rows[0].n, 1);

  // Página de la invitación: formulario fijo, script único con su huella en la CSP y form-action hacia el proveedor.
  const pagina = await app.inject({url: '/auth/invitacion', headers: NAV});
  assert.equal(pagina.statusCode, 200);
  assert.match(pagina.headers['content-security-policy'], /script-src 'sha256-[A-Za-z0-9+/=]+'/);
  assert.match(pagina.headers['content-security-policy'], new RegExp(`form-action 'self' ${new URL(config.issuer).origin}`));
  assert.match(pagina.headers['content-security-policy'], /frame-ancestors 'none'/);
  assert.ok(pagina.body.includes('Entrar con mi cuenta'));
  assert.ok(pagina.body.includes('name="cuenta" value="nueva">Crear mi cuenta'), 'ofrece crear la cuenta en el proveedor');
  assert.equal(pagina.headers['referrer-policy'], 'same-origin', 'el formulario conserva su Origin (con no-referrer sería null)');

  // Formulario de otro origen o código mal formado: rechazados sin iniciar nada.
  const ajeno = await app.inject({method: 'POST', url: '/auth/invitacion', payload: `codigo=${body.codigo}`,
    headers: {'content-type': 'application/x-www-form-urlencoded', origin: 'http://evil.example'}});
  assert.deepEqual([ajeno.statusCode, ajeno.json().code], [403, 'ORIGEN_INVALIDO']);
  const malo = await app.inject({method: 'POST', url: '/auth/invitacion', payload: 'codigo=no-es-un-codigo',
    headers: {'content-type': 'application/x-www-form-urlencoded', origin: config.origin}});
  assert.deepEqual([malo.statusCode, malo.json().code], [400, 'INVITACION_INVALIDA']);

  // «Crear mi cuenta» pide el registro al proveedor (prompt=create); no consume la invitación, que se consume en el callback.
  const crear = await app.inject({method: 'POST', url: '/auth/invitacion', payload: `codigo=${body.codigo}&cuenta=nueva`,
    headers: {...NAV, 'content-type': 'application/x-www-form-urlencoded', origin: config.origin}});
  assert.equal(crear.statusCode, 303);
  assert.equal(P.prompts.at(-1), 'create');

  const sub = `sub-invitada-${randomUUID()}`;
  const a = await aceptar(app, P, body.codigo, {sub});
  assert.equal(a.form.statusCode, 303);
  assert.equal(P.prompts.at(-1), 'login', 'sin elegir, el formulario entra con una cuenta existente');
  assert.equal(a.cb.statusCode, 302, a.cb.body);
  assert.equal(a.cb.headers.location, '/');
  assert.ok(a.sesion, 'se abre la sesión de la persona invitada');
  const ses = (await app.inject({url: '/api/v1/session', headers: {cookie: a.sesion}})).json();
  assert.equal(ses.display_name, `Persona invitada ${email.slice(9, 17)} · SINTÉTICA`);
  assert.deepEqual(ses.roles, ['Calidad']);
  const esperados = (await owner.query("SELECT DISTINCT permission FROM role_permissions WHERE laboratory_id=$1 AND role_id=ANY($2::uuid[]) AND scope='laboratorio' ORDER BY permission",
    [lab, ids])).rows.map(x => x.permission);
  assert.deepEqual(ses.lab_capabilities, esperados, 've solo los permisos de sus roles');
  assert.ok(!ses.lab_capabilities.includes('configuracion.usuarios'));

  const inv = (await owner.query('SELECT status,linked_user_id,code_hash,linked_at IS NOT NULL AS fecha FROM user_invitations WHERE laboratory_id=$1 AND id=$2', [lab, body.invitation_id])).rows[0];
  assert.deepEqual([inv.status, inv.linked_user_id, inv.code_hash, inv.fecha], ['vinculada', ses.user_id, null, true]);
  assert.deepEqual((await owner.query('SELECT issuer,subject FROM user_identities WHERE user_id=$1', [ses.user_id])).rows, [{issuer: config.issuer, subject: sub}]);
  assert.equal((await owner.query('SELECT contact_email FROM user_profiles WHERE user_id=$1', [ses.user_id])).rows[0].contact_email, email);
  const bit = (await owner.query("SELECT actor_id,data FROM audit_entries WHERE laboratory_id=$1 AND entity_id=$2 AND action='invitacion_aceptada'", [lab, body.invitation_id])).rows;
  assert.equal(bit.length, 1);
  assert.equal(bit[0].actor_id, ses.user_id);
  assert.deepEqual([bit[0].data.subject, bit[0].data.invited_by, bit[0].data.role_ids], [sub, USERS.admin, ids]);

  // Un solo uso: el mismo código ya no inicia nada, ni con otra cuenta.
  const otra = await aceptar(app, P, body.codigo, {sub: `sub-otra-${randomUUID()}`}, {headers: {}});
  assert.deepEqual([otra.form.statusCode, otra.form.json().code], [400, 'INVITACION_INVALIDA']);
  // La lista de Usuarios muestra a la persona con su cuenta vinculada; la invitación aparece como vinculada.
  const lista = (await app.inject({url: '/api/v1/configuracion/invitaciones?estado=vinculada', headers: {cookie: `innovatech_session=${S.admin.token}`}})).json();
  assert.ok(lista.items.some(i => i.id === body.invitation_id && i.linked_user_id === ses.user_id && i.code_expires_at === null));
});

test('H-03 · el vínculo no se secuestra: código vencido, renovado, cancelado, cuenta ya vinculada y carreras de un solo uso', async () => {
  // Vencido: 410 al presentarlo (y la función lo rechaza aunque el intento ya estuviera iniciado).
  const v = await invitar(app);
  const iniciado = await presentar(app, P, v.body.codigo, {sub: `sub-${randomUUID()}`});
  assert.equal(iniciado.statusCode, 303);
  await owner.query("UPDATE user_invitations SET code_expires_at=clock_timestamp()-interval '1 second' WHERE laboratory_id=$1 AND id=$2", [lab, v.body.invitation_id]);
  const vencido = await aceptar(app, P, v.body.codigo, {sub: `sub-${randomUUID()}`}, {headers: {}});
  assert.deepEqual([vencido.form.statusCode, vencido.form.json().code], [410, 'INVITACION_VENCIDA']);
  const tarde = await callback(app, iniciado);
  assert.deepEqual([tarde.statusCode, tarde.json().code], [410, 'INVITACION_VENCIDA']);
  assert.equal((await owner.query('SELECT status FROM user_invitations WHERE id=$1', [v.body.invitation_id])).rows[0].status, 'pendiente');

  // Renovar: código nuevo (se muestra una vez), el anterior deja de servir; el nuevo vincula.
  const ren = await post(app, S.admin, `/api/v1/configuracion/invitaciones/${v.body.invitation_id}/codigo`, {});
  assert.equal(ren.statusCode, 200, ren.body);
  assert.notEqual(ren.json().codigo, v.body.codigo);
  assert.equal((await post(app, S.direccion, `/api/v1/configuracion/invitaciones/${v.body.invitation_id}/codigo`, {})).statusCode, 403);
  assert.equal((await aceptar(app, P, v.body.codigo, {sub: 'x'}, {headers: {}})).form.json().code, 'INVITACION_INVALIDA');
  const ok = await aceptar(app, P, ren.json().codigo, {sub: `sub-${randomUUID()}`});
  assert.equal(ok.cb.statusCode, 302);
  assert.equal((await post(app, S.admin, `/api/v1/configuracion/invitaciones/${v.body.invitation_id}/codigo`, {})).json().code, 'INVITACION_NO_PENDIENTE');
  assert.equal((await post(app, S.admin, `/api/v1/configuracion/invitaciones/${randomUUID()}/codigo`, {})).statusCode, 404);

  // Cancelada: su código ya no sirve.
  const c = await invitar(app);
  assert.equal((await post(app, S.admin, `/api/v1/configuracion/invitaciones/${c.body.invitation_id}/cancelacion`, {})).statusCode, 200);
  assert.equal((await aceptar(app, P, c.body.codigo, {sub: 'x'}, {headers: {}})).form.json().code, 'INVITACION_INVALIDA');

  // Cuenta que ya tiene acceso (la del técnico): no se consume la invitación; página explicativa en navegación.
  const y = await invitar(app);
  const subTecnico = (await owner.query('SELECT subject FROM user_identities WHERE user_id=$1', [USERS.tecnico])).rows[0].subject;
  const ya = await aceptar(app, P, y.body.codigo, {sub: subTecnico});
  assert.equal(ya.cb.statusCode, 409);
  assert.ok(ya.cb.body.includes('Esa cuenta ya tiene acceso'));
  assert.ok(!ya.sesion);
  assert.equal((await owner.query('SELECT status FROM user_invitations WHERE id=$1', [y.body.invitation_id])).rows[0].status, 'pendiente');

  // Dos intentos con el mismo código y cuentas distintas: solo uno vincula (bloqueo de la invitación).
  const d = await invitar(app);
  const intentos = [];
  for (let i = 0; i < 2; i++) intentos.push(await presentar(app, P, d.body.codigo, {sub: `sub-carrera-${i}-${randomUUID()}`}));
  const res = await Promise.all(intentos.map(f => callback(app, f)));
  assert.deepEqual(res.map(x => x.statusCode).sort(), [302, 400]);
  assert.equal((await owner.query('SELECT count(*)::int n FROM user_identities WHERE subject LIKE $1', ['sub-carrera-%'])).rows[0].n, 1);
});

test('H-03 · el runtime solo registra invitaciones pendientes sin código; emitir códigos exige la operación reservada', async () => {
  const c = await runtime.connect();
  try {
    await c.query('BEGIN');
    const id = randomUUID(), op = randomUUID();
    await c.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash) VALUES($1,$2,$3,'invitarUsuario','x')", [lab, USERS.admin, op]);
    await c.query('SAVEPOINT s');
    await assert.rejects(c.query(`INSERT INTO user_invitations(laboratory_id,id,email,display_name,invited_by,operation_id,code_hash,code_expires_at)
      VALUES($1,$2,'a@example.invalid','A',$3,$4,$5,now()+interval '1 day')`, [lab, id, USERS.admin, op, sha('x')]), /runtime may only register a pending invitation without code/);
    await c.query('ROLLBACK TO SAVEPOINT s');
    await c.query("INSERT INTO user_invitations(laboratory_id,id,email,display_name,invited_by,operation_id) VALUES($1,$2,'a@example.invalid','A',$3,$4)", [lab, id, USERS.admin, op]);
    // La operación reservada de invitarUsuario solo emite el código de SU invitación.
    await c.query('SAVEPOINT s');
    await assert.rejects(c.query('SELECT * FROM admin_issue_invitation_code($1,$2,$3,$4)', [USERS.admin, op, randomUUID(), sha('x')]), /INVITACION_INEXISTENTE/);
    await c.query('ROLLBACK TO SAVEPOINT s');
    // Otra operación (otro comando, otro actor o sin reservar) no emite códigos.
    await assert.rejects(c.query('SELECT * FROM admin_issue_invitation_code($1,$2,$3,$4)', [USERS.direccion, op, id, sha('x')]), /NO_AUTORIZADO/);
  } finally {await c.query('ROLLBACK'); c.release();}
  await assert.rejects(runtime.query('SELECT * FROM admin_issue_invitation_code($1,$2,$3,$4)', [USERS.admin, randomUUID(), randomUUID(), sha('x')]), /NO_AUTORIZADO/);
  await assert.rejects(runtime.query("INSERT INTO users(laboratory_id,id,display_name) VALUES($1,$2,'X')", [lab, randomUUID()]), e => e.code === '42501');
  await assert.rejects(runtime.query("INSERT INTO user_identities(laboratory_id,user_id,issuer,subject) VALUES($1,$2,'i','s')", [lab, USERS.admin]), e => e.code === '42501');
  await assert.rejects(runtime.query('SELECT * FROM accept_user_invitation($1,$2,$3)', [sha('inexistente'), config.issuer, 'sub-x']), /INVITACION_INVALIDA/);
});

test('SEG-07 · sin segundo factor para nadie: Administración, dinero y una invitación de Finanzas entran con contraseña', async () => {
  // Punto 1 de CAPTURA-DECISIONES-CIERRE (David, 2026-10-21): ningún usuario entra con segundo factor.
  const subAdmin = (await owner.query('SELECT subject FROM user_identities WHERE user_id=$1', [USERS.admin])).rows[0].subject;
  const login = async claims => {
    P.claims(claims);
    const l = await app.inject({url: '/auth/login'});
    const cb = await callback(app, l, NAV);
    return {cb, sesion: cookieDe(cb, 'innovatech_session')};
  };
  const adm = await login({sub: subAdmin, acr: '1', amr: ['pwd']});
  assert.equal(adm.cb.statusCode, 302, adm.cb.body);
  assert.ok(!adm.cb.body.includes('segundo factor'));
  const s1 = (await app.inject({url: '/api/v1/session', headers: {cookie: adm.sesion}})).json();
  assert.ok(s1.lab_capabilities.includes('configuracion.usuarios'));
  assert.equal('segundo_factor' in s1, false, 'la sesión ya no informa segundo factor ni permisos retenidos');

  // Una sesión sin segundo factor ejerce Finanzas.
  const s = await sesion('direccion');
  const d = (await app.inject({url: '/api/v1/session', headers: {cookie: `innovatech_session=${s.token}`}})).json();
  assert.ok(d.lab_capabilities.includes('finanzas.leer'));
  const fin = await app.inject({url: '/api/v1/finanzas/resumen', headers: {cookie: `innovatech_session=${s.token}`}});
  assert.equal(fin.statusCode, 200, fin.body);

  // Invitación con un rol de dinero (Finanzas) aceptada con contraseña sola: queda vinculada.
  const f = await invitar(app, {roles: ['Finanzas']});
  assert.equal(f.r.statusCode, 201, f.r.body);
  const sub = `sub-finanzas-${randomUUID()}`;
  const ok = await aceptar(app, P, f.body.codigo, {sub, amr: ['pwd']});
  assert.equal(ok.cb.statusCode, 302, ok.cb.body);
  assert.equal((await owner.query('SELECT status FROM user_invitations WHERE id=$1', [f.body.invitation_id])).rows[0].status, 'vinculada');
  const sf = (await app.inject({url: '/api/v1/session', headers: {cookie: ok.sesion}})).json();
  assert.ok(sf.lab_capabilities.includes('finanzas.leer'));
});

test('CX-09 · un cliente «laboratorio» no tiene portal: la invitación con portal se rechaza con 422 CLIENTE_SIN_PORTAL y no deja invitación', async () => {
  const cliente = randomUUID(), email = `portal-lab-${randomUUID().slice(0, 8)}@example.invalid`;
  await owner.query("INSERT INTO customers(laboratory_id,id,kind,display_name) VALUES($1,$2,'laboratorio','Laboratorio invitación CX-09 SINTÉTICO')", [lab, cliente]);
  const r = await post(app, S.admin, '/api/v1/configuracion/invitaciones', {email, display_name: 'Portal laboratorio · SINTÉTICA', role_ids: [],
    portal: {customer_id: cliente, kind: 'independent_dentist', dentist_id: null, dentist_ids: [], branch_ids: [], dentist_restricted: false, branch_restricted: false, reason: 'Prueba CX-09'}});
  assert.equal(r.statusCode, 422, r.body);
  assert.equal(r.json().code, 'CLIENTE_SIN_PORTAL');
  assert.equal((await owner.query('SELECT count(*)::int AS n FROM user_invitations WHERE laboratory_id=$1 AND email=$2', [lab, email])).rows[0].n, 0);
});

// PAR (David, 2026-12-09): si el envío previo al proveedor falla, /auth/login y /auth/invitacion responden 503 con código
// (página fija en navegación), sin cookie de intento ni intento guardado, y la invitación sigue pendiente.
test('PAR fallido · 503 PROVEEDOR_IDENTIDAD_NO_DISPONIBLE sin intento, sin cookie y sin consumir la invitación', async () => {
  const caido = {...proveedorFalso(), urlAutorizacion: async () => {throw new ApiError(503, 'PROVEEDOR_IDENTIDAD_NO_DISPONIBLE', 'sin proveedor');}};
  const a = await nuevaApp({oidc: caido});
  try {
    const intentos = async () => (await owner.query('SELECT count(*)::int n FROM oidc_attempts')).rows[0].n;
    const antes = await intentos();
    const json = await a.inject({url: '/auth/login'});
    assert.deepEqual([json.statusCode, json.json().code], [503, 'PROVEEDOR_IDENTIDAD_NO_DISPONIBLE']);
    assert.equal(cookieDe(json, 'innovatech_oidc'), null, 'sin cookie de intento');
    const nav = await a.inject({url: '/auth/login', headers: NAV});
    assert.equal(nav.statusCode, 503); assert.match(nav.headers['content-type'], /^text\/html/);
    assert.ok(nav.body.includes('El servicio de inicio de sesión no responde'));
    const {body} = await invitar(app);
    const form = await presentar(a, caido, body.codigo, {sub: `sub-par-${randomUUID()}`});
    assert.deepEqual([form.statusCode, form.json().code], [503, 'PROVEEDOR_IDENTIDAD_NO_DISPONIBLE']);
    assert.equal(cookieDe(form, 'innovatech_oidc'), null);
    const formNav = await presentar(a, caido, body.codigo, {sub: `sub-par-${randomUUID()}`}, NAV);
    assert.equal(formNav.statusCode, 503); assert.ok(formNav.body.includes('El servicio de inicio de sesión no responde'));
    assert.equal(await intentos(), antes, 'no queda intento guardado');
    assert.equal((await owner.query('SELECT status FROM user_invitations WHERE laboratory_id=$1 AND id=$2', [lab, body.invitation_id])).rows[0].status, 'pendiente');
  } finally {await a.close();}
});
