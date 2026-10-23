import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID, createHash} from 'node:crypto';
import {owner, sesion, nuevaApp, cliente, config, USERS} from './helpers.js';

// Punto 1 de CAPTURA-DECISIONES-CIERRE (David, 2026-10-21): la sesión no vence por tiempo ni por inactividad y nadie
// necesita segundo factor; dura hasta que el navegador se cierra. Cerrar sesión, suspender o dar de baja la cuenta del
// portal, desactivar al usuario y revocar el contexto la siguen cortando. Esta prueba comprueba las dos caras.
const lab = config.labId, sha = v => createHash('sha256').update(v).digest('hex');
const NAV = {accept: 'text/html,application/xhtml+xml', 'sec-fetch-mode': 'navigate'};
const cookieDe = (r, nombre) => [].concat(r.headers['set-cookie'] ?? []).find(c => c.startsWith(`${nombre}=`)) ?? null;
let app, http, admin;

function proveedorFalso() {
  const intentos = new Map();
  let proximas = null;
  return {
    claims(c) {proximas = c;},
    actual: () => ({falso: true}), obtener: async () => ({falso: true}), calentar() {}, cerrar() {},
    urlAutorizacion: (_c, p) => {intentos.set(p.state, {nonce: p.nonce, claims: proximas}); return new URL(`http://proveedor.invalid/auth?state=${encodeURIComponent(p.state)}`);},
    canjear: async (_c, url, {expectedState, expectedNonce}) => {
      const state = url.searchParams.get('state'), i = intentos.get(state);
      if (!i || state !== expectedState || i.nonce !== expectedNonce) throw new Error('canje inválido');
      intentos.delete(state); return {...i.claims};
    },
    urlCierre: () => new URL('http://proveedor.invalid/logout'),
  };
}
const P = proveedorFalso();

before(async () => {app = await nuevaApp({oidc: P}); http = cliente(app); admin = await sesion('admin');});
after(async () => {await app.close(); await owner.end();});

const one = async (sql, args) => (await owner.query(sql, args)).rows[0];
const sesionDe = s => ({cookie: `innovatech_session=${s.token}`});
const estado = async (s, url = '/api/v1/session', headers = {}) => (await app.inject({url, headers: {...sesionDe(s), ...headers}})).statusCode;
// Sesión sin fecha de vencimiento (como las de OIDC), abierta hace 40 días y sin uso desde hace 40 días.
const envejecer = s => owner.query(`UPDATE sessions SET expires_at='infinity', created_at=now()-interval '40 days',
  last_seen_at=now()-interval '40 days' WHERE token_hash=$1`, [sha(s.token)]);

async function cuentaPortal(kind = 'clinic_admin') {
  const clinic = await one(`SELECT id FROM customers WHERE laboratory_id=$1 AND kind='clinic' AND active ORDER BY id LIMIT 1`, [lab]);
  const portal = {customer_id: clinic.id, kind, dentist_id: null, dentist_ids: [], branch_ids: [], dentist_restricted: false,
    branch_restricted: false, reason: 'Sesión sin vencimiento · SINTÉTICO'};
  const r = await http.post(admin, '/api/v1/configuracion/invitaciones', {
    email: `sesion-${randomUUID().slice(0, 8)}@example.invalid`, display_name: `Portal sesión ${randomUUID().slice(0, 8)} · SINTÉTICO`, role_ids: [], portal});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const usuario = (await owner.query('SELECT usuario FROM accept_user_invitation($1,$2,$3)',
    [sha(r.body.codigo), config.issuer, `d1-sesion-${randomUUID()}`])).rows[0].usuario;
  const ctx = await one('SELECT id FROM order_contexts WHERE laboratory_id=$1 AND user_id=$2', [lab, usuario]);
  return {usuario, ctx: ctx.id};
}
const cambiarEstado = (ctx, e) => http.post(admin, `/api/v1/captura/usuarios-portal/${ctx}/estado`, {estado: e, motivo: `Sesión ${e} · SINTÉTICO`});

test('D1 · la sesión de OIDC no vence: sin fecha de fin, cookie de sesión, sin segundo factor y vigente tras 40 días sin uso', async () => {
  const sub = (await one('SELECT subject FROM user_identities WHERE user_id=$1', [USERS.admin])).subject;
  P.claims({sub, acr: '1', amr: ['pwd']});
  const l = await app.inject({url: '/auth/login'});
  const cb = await app.inject({url: `/auth/callback?code=falso&state=${encodeURIComponent(new URL(l.headers.location).searchParams.get('state'))}`,
    headers: {...NAV, cookie: cookieDe(l, 'innovatech_oidc').split(';')[0]}});
  assert.equal(cb.statusCode, 302, cb.body);
  const galleta = cookieDe(cb, 'innovatech_session');
  assert.ok(galleta, 'abre sesión con contraseña sola');
  assert.doesNotMatch(galleta, /max-age|expires=/i, 'la cookie dura lo que dure el navegador');
  const token = galleta.split(';')[0].split('=')[1];
  const fila = await one(`SELECT expires_at='infinity'::timestamptz AS sin_fin, second_factor FROM sessions WHERE token_hash=$1`, [sha(token)]);
  assert.deepEqual(fila, {sin_fin: true, second_factor: false});
  const s = {token};
  await envejecer(s);
  assert.equal(await estado(s), 200, 'ni la antigüedad ni la inactividad cortan la sesión');
  assert.equal(await estado(s, '/api/v1/finanzas/resumen'), 200, 'el dinero se consulta sin segundo factor');
});

test('D1 · cerrar sesión la corta aunque no tenga vencimiento', async () => {
  const s = await sesion('admin');
  await envejecer(s);
  assert.equal(await estado(s), 200);
  const r = await app.inject({method: 'POST', url: '/auth/logout', headers: {...sesionDe(s), origin: config.origin, 'x-csrf-token': s.csrf}});
  assert.equal(r.statusCode, 204, r.body);
  assert.equal(await estado(s), 401);
  assert.equal(await estado(s, '/api/v1/finanzas/resumen'), 401);
});

test('D1 · suspender y dar de baja la cuenta del portal cortan la sesión', async () => {
  const {usuario, ctx} = await cuentaPortal();
  const s1 = await sesion(usuario);
  await envejecer(s1);
  assert.equal(await estado(s1), 200);
  assert.equal((await cambiarEstado(ctx, 'suspendido')).status, 200);
  assert.equal(await estado(s1), 401, 'suspender corta la sesión abierta');
  assert.equal((await cambiarEstado(ctx, 'activo')).status, 200);
  assert.equal(await estado(s1), 401, 'reactivar no revive la sesión cortada');
  const s2 = await sesion(usuario);
  await envejecer(s2);
  assert.equal(await estado(s2), 200);
  assert.equal((await cambiarEstado(ctx, 'baja')).status, 200);
  assert.equal(await estado(s2), 401, 'dar de baja corta la sesión abierta');
});

test('D1 · revocar el contexto le quita el acceso; desactivar al usuario corta la sesión', async () => {
  const {usuario, ctx} = await cuentaPortal('clinic_staff');
  const s = await sesion(usuario);
  await envejecer(s);
  const catalogo = () => estado(s, '/api/v1/captura/catalogo', {'x-order-context': ctx});
  assert.equal(await catalogo(), 200, 'antes de revocar, el contexto da acceso');
  await owner.query('DELETE FROM order_context_grants WHERE laboratory_id=$1 AND context_id=$2', [lab, ctx]);
  assert.equal(await catalogo(), 403, 'el contexto revocado ya no autoriza');
  await owner.query('UPDATE order_contexts SET active=false WHERE laboratory_id=$1 AND id=$2', [lab, ctx]);
  assert.equal(await catalogo(), 403, 'el contexto desactivado tampoco');
  assert.equal(await estado(s), 200, 'la sesión sigue: revocar el contexto no es cerrar sesión');
  await owner.query('UPDATE users SET active=false WHERE laboratory_id=$1 AND id=$2', [lab, usuario]);
  assert.equal(await estado(s), 401, 'el usuario desactivado pierde la sesión');
});
