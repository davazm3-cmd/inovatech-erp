// Alta del personal por invitación (AUD-18; H-03, OPE-02) sobre un laboratorio RECIÉN INSTALADO (npm run instalar), con el
// Keycloak de desarrollo: Administración invita desde Configuración › Usuarios, entrega el enlace de un solo uso, la persona
// lo abre, entra con SU cuenta del proveedor y queda dada de alta con los roles de la invitación; la invitación queda
// «vinculada» con su entrada en la bitácora.
//  1. Vía de API (fetch, sin navegador): Calidad.
//  2. Vía de la interfaz (navegador): Técnico, y Administración lo ve en la lista.
// Solo con el arnés en modo instalación (las cuentas calidad y tecnico del realm no están vinculadas en una base instalada):
//   node dev/erp/entorno-prueba.mjs --caso e4_invitacion --web 3027 --api 3127 --instalar -- node --test --test-concurrency=1 tests/erp-invitacion.e2e.mjs
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import {chromium} from 'playwright';

import {abrirModulo} from './_modulos.mjs';
const env = process.env;
const DB = env.ERP_DB_NAME || '';
if (!/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(DB)) throw new Error('Exige ERP_DB_NAME=innovatech_erp_local_test_<caso> (nunca la base de trabajo).');
if (!/^302[1-9]$/.test(env.ERP_WEB_PORT ?? '')) throw new Error('Exige ERP_WEB_PORT 3021–3029 (la web del arnés aislado).');
const BASE = `http://127.0.0.1:${env.ERP_WEB_PORT}`;
const OIDC_PORT = String(env.ERP_OIDC_PORT || 58091);
const PASSWORD = 'Sintetico-local-123!';
const db = new pg.Pool({host: '127.0.0.1', port: Number(env.ERP_DB_PORT || 55441), database: DB, user: 'innovatech_owner', password: 'innovatech_local_owner', max: 2});
const q = async (sql, params = []) => (await db.query(sql, params)).rows;
let browser;
before(async () => {
  const [{usuarios}] = await q('SELECT count(*)::int AS usuarios FROM users');
  if (usuarios < 1 || (await q('SELECT 1 FROM catalog_items LIMIT 1')).length) throw new Error('Esta suite exige un laboratorio recién instalado: arnés con --instalar.');
  browser = await chromium.launch();
});
after(async () => {await browser?.close(); await db.end();});

// Navegador mínimo con cookies (redirecciones manuales), para la vía de API.
function agente() {
  const jar = new Map();
  const guardar = r => {for (const c of r.headers.getSetCookie?.() ?? []) {const [kv] = c.split(';'); const i = kv.indexOf('='); const v = kv.slice(i + 1); if (v) jar.set(kv.slice(0, i), v); else jar.delete(kv.slice(0, i));}};
  const cookies = () => [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
  return {
    jar,
    async ir(url, init = {}) {
      const r = await fetch(url, {redirect: 'manual', ...init, headers: {...(init.headers ?? {}), cookie: cookies()}});
      guardar(r);
      return r;
    },
  };
}
// Sigue el inicio de sesión en Keycloak a partir de la redirección de la API hasta volver a la aplicación.
async function iniciarEnKeycloak(a, urlProveedor, usuario) {
  assert.equal(new URL(urlProveedor).port, OIDC_PORT, `redirige al proveedor: ${urlProveedor}`);
  // Con PAR (David, 2026-12-09) Keycloak consume el request_uri y redirige dentro de sí mismo a su formulario; un navegador
  // sigue esos saltos solo, este cliente HTTP los sigue a mano y solo dentro del proveedor.
  let pagina = await a.ir(urlProveedor);
  for (let i = 0; i < 3 && [302, 303].includes(pagina.status); i++) {
    const siguiente = new URL(pagina.headers.get('location'), urlProveedor);
    assert.equal(siguiente.port, OIDC_PORT, `salto dentro del proveedor: ${siguiente}`);
    pagina = await a.ir(siguiente.href);
  }
  const html = await pagina.text();
  const accion = html.match(/<form[^>]*id="kc-form-login"[^>]*action="([^"]+)"/)?.[1]?.replace(/&amp;/g, '&');
  assert.ok(accion, 'formulario de Keycloak');
  const r = await a.ir(accion, {method: 'POST', headers: {'content-type': 'application/x-www-form-urlencoded'},
    body: new URLSearchParams({username: usuario, password: PASSWORD, credentialId: ''})});
  const vuelta = r.headers.get('location');
  assert.ok(vuelta?.startsWith(`${BASE}/auth/callback`), `Keycloak vuelve al callback: ${r.status} ${vuelta}`);
  return a.ir(vuelta);
}
async function sesionApi(usuario) {
  const a = agente();
  const login = await a.ir(`${BASE}/auth/login`);
  assert.equal(login.status, 302);
  const cb = await iniciarEnKeycloak(a, login.headers.get('location'), usuario);
  assert.equal(cb.status, 302);
  const ses = await (await a.ir(`${BASE}/api/v1/session`)).json();
  return {a, ses};
}
const postApi = (s, path, body) => s.a.ir(`${BASE}/api/v1${path}`, {method: 'POST', headers: {'content-type': 'application/json', origin: BASE,
  'x-csrf-token': s.ses.csrf_token, 'idempotency-key': crypto.randomUUID()}, body: JSON.stringify(body)});
// Política de acceso: en una instalación nueva no viene configurada (dato del laboratorio); se permite invitar.
async function permitirInvitaciones(s) {
  const actual = await (await s.a.ir(`${BASE}/api/v1/configuracion/ajustes/accesos.politica`)).json();
  if (actual.payload?.invitar_usuarios === true) return;
  const r = await postApi(s, '/configuracion/ajustes/accesos.politica', {expected_revision: actual.revision,
    payload: {invitar_usuarios: true, verificacion_automatica: false}, reason: 'Prueba de alta por invitación'});
  assert.equal(r.status, 200, await r.text());
}
const permisosDe = async labels => (await q(`SELECT DISTINCT p.permission FROM role_permissions p JOIN roles r ON (r.laboratory_id,r.id)=(p.laboratory_id,p.role_id)
  WHERE r.label=ANY($1::text[]) AND p.scope='laboratorio' ORDER BY p.permission`, [labels])).map(x => x.permission);

test('API · invitar → la persona entra con su cuenta (calidad) → solo los permisos de su rol; vinculada y en la bitácora', {timeout: 120000}, async () => {
  const admin = await sesionApi('admin-lab');
  assert.deepEqual(admin.ses.roles, ['Administración del laboratorio']);
  await permitirInvitaciones(admin);
  const [{id: rol}] = await q("SELECT id FROM roles WHERE label='Calidad · propuesta'");
  const inv = await postApi(admin, '/configuracion/invitaciones', {email: 'calidad-invitada@example.invalid', display_name: 'Carlos Díaz · Calidad invitada SINTÉTICA', role_ids: [rol]});
  assert.equal(inv.status, 201);
  const {enlace, codigo, invitation_id: invitacion} = await inv.json();
  assert.equal(enlace, `${BASE}/auth/invitacion#${codigo}`);

  // La persona (otro navegador) presenta el código y entra con su cuenta.
  const persona = agente();
  const pagina = await persona.ir(`${BASE}/auth/invitacion`);
  assert.equal(pagina.status, 200);
  const form = await persona.ir(`${BASE}/auth/invitacion`, {method: 'POST', headers: {'content-type': 'application/x-www-form-urlencoded', origin: BASE},
    body: new URLSearchParams({codigo})});
  assert.equal(form.status, 303);
  const cb = await iniciarEnKeycloak(persona, form.headers.get('location'), 'calidad');
  assert.deepEqual([cb.status, cb.headers.get('location')], [302, '/']);
  const ses = await (await persona.ir(`${BASE}/api/v1/session`)).json();
  assert.equal(ses.display_name, 'Carlos Díaz · Calidad invitada SINTÉTICA');
  assert.deepEqual(ses.roles, ['Calidad · propuesta']);
  assert.deepEqual(ses.lab_capabilities, await permisosDe(['Calidad · propuesta']), 've solo los permisos de sus roles');
  assert.equal((await persona.ir(`${BASE}/api/v1/configuracion/usuarios`)).status, 403);

  const [fila] = await q('SELECT status,linked_user_id,code_hash FROM user_invitations WHERE id=$1', [invitacion]);
  assert.deepEqual(fila, {status: 'vinculada', linked_user_id: ses.user_id, code_hash: null});
  const [ident] = await q('SELECT subject FROM user_identities WHERE user_id=$1', [ses.user_id]);
  assert.equal(ident.subject, '55555555-5555-4555-8555-555555555504', 'su cuenta (sub) del proveedor');
  const bit = await q("SELECT actor_id,data->>'subject' AS sub FROM audit_entries WHERE entity_id=$1 AND action='invitacion_aceptada'", [invitacion]);
  assert.deepEqual(bit, [{actor_id: ses.user_id, sub: ident.subject}]);
  // El enlace ya no sirve.
  const otra = agente();
  const reuso = await otra.ir(`${BASE}/auth/invitacion`, {method: 'POST', headers: {'content-type': 'application/x-www-form-urlencoded', origin: BASE, accept: 'text/html'},
    body: new URLSearchParams({codigo})});
  assert.equal(reuso.status, 400);
  assert.match(await reuso.text(), /La invitación no es válida/);
});

test('Interfaz · Administración invita al técnico, le entrega el enlace y él entra con su cuenta', {timeout: 180000}, async () => {
  // Administración.
  const ctxAdmin = await browser.newContext({viewport: {width: 1500, height: 950}, locale: 'es-MX'});
  const page = await ctxAdmin.newPage();
  const errores = [];
  page.on('pageerror', e => errores.push(String(e)));
  await page.goto(`${BASE}/`);
  await page.getByRole('button', {name: 'Iniciar sesión'}).click();
  await page.waitForURL(u => new URL(u).port === OIDC_PORT);
  await page.fill('#username', 'admin-lab');
  await page.fill('#password', PASSWORD);
  await page.click('#kc-login');
  await page.waitForURL(u => u.toString().startsWith(BASE));
  await page.getByTestId('aviso-entorno').waitFor({timeout: 30000});
  const pol = await page.evaluate(async () => {
    const s = await (await fetch('/api/v1/session')).json();
    const a = await (await fetch('/api/v1/configuracion/ajustes/accesos.politica')).json();
    if (a.payload?.invitar_usuarios === true) return 200;
    return (await fetch('/api/v1/configuracion/ajustes/accesos.politica', {method: 'POST', headers: {'Content-Type': 'application/json', 'X-CSRF-Token': s.csrf_token,
      'Idempotency-Key': crypto.randomUUID()}, body: JSON.stringify({expected_revision: a.revision, payload: {invitar_usuarios: true, verificacion_automatica: false}, reason: 'Prueba de alta por invitación'})})).status;
  });
  assert.equal(pol, 200);
  await abrirModulo(page, 'Configuración');
  await page.getByRole('complementary').filter({has: page.getByPlaceholder('Buscar configuración…')})
    .getByRole('button', {name: 'Usuarios, roles y permisos', exact: true}).click();
  const usuarios = page.getByRole('region', {name: 'Usuarios del laboratorio'});
  await usuarios.getByRole('button', {name: 'Invitar usuario'}).click();
  const dlg = page.getByRole('dialog');
  await dlg.getByLabel('Correo').fill('tecnico-invitado@example.invalid');
  await dlg.getByLabel('Nombre').fill('Jorge Rivas · Técnico invitado SINTÉTICO');
  await dlg.getByRole('group', {name: 'Roles propuestos'}).getByRole('button', {name: 'Técnico de producción · propuesta', exact: true}).click();
  await dlg.getByRole('button', {name: 'Registrar invitación'}).click();
  await dlg.getByText('Se muestra una sola vez.').waitFor();
  const enlace = await dlg.getByLabel('Enlace de invitación').inputValue();
  assert.match(enlace, new RegExp(`^${BASE}/auth/invitacion#[A-Za-z0-9_-]{43}$`));
  await dlg.getByRole('button', {name: 'Listo'}).click();
  const filaInv = usuarios.getByRole('row').filter({hasText: 'tecnico-invitado@example.invalid'});
  await filaInv.getByText(/^Vence /).waitFor();

  // El técnico abre el enlace en su propio navegador.
  const ctxTec = await browser.newContext({viewport: {width: 1300, height: 900}, locale: 'es-MX'});
  const tec = await ctxTec.newPage();
  const erroresTec = [];
  tec.on('pageerror', e => erroresTec.push(String(e)));
  tec.on('console', m => {if (m.type() === 'error') erroresTec.push(m.text());});
  await tec.goto(enlace);
  await tec.getByRole('heading', {name: 'Aceptar la invitación'}).waitFor();
  assert.equal(await tec.getByLabel('Código de invitación').inputValue(), enlace.split('#')[1], 'el código del enlace llena el campo');
  assert.equal(new URL(tec.url()).hash, '', 'el código sale de la barra de direcciones');
  await tec.getByRole('button', {name: 'Entrar con mi cuenta'}).click();
  await tec.waitForURL(u => new URL(u).port === OIDC_PORT);
  await tec.fill('#username', 'tecnico');
  await tec.fill('#password', PASSWORD);
  await tec.click('#kc-login');
  await tec.waitForURL(u => u.toString().startsWith(BASE));
  await tec.getByTestId('aviso-entorno').waitFor({timeout: 30000});
  const ses = await tec.evaluate(() => fetch('/api/v1/session').then(r => r.json()));
  assert.equal(ses.display_name, 'Jorge Rivas · Técnico invitado SINTÉTICO');
  assert.deepEqual(ses.roles, ['Técnico de producción · propuesta']);
  assert.deepEqual(ses.lab_capabilities, await permisosDe(['Técnico de producción · propuesta']));
  // Firefox registra, además, que la CSP deliberada de las páginas de acceso de la API (default-src 'none', apps/api/src/oidc.js) le bloqueó
  // /favicon.ico (img-src); es el mismo aviso que Chromium da como «Failed to load resource». Solo se tolera ese favicon: toda otra violación de CSP falla.
  const faviconBloqueado = /Content-Security-Policy:.*\(img-src\) at \S+\/favicon\.ico /;
  assert.deepEqual(erroresTec.filter(e => !/401|Failed to load resource/.test(e) && !faviconBloqueado.test(e)), [], 'sin errores de página ni de CSP');

  // Administración lo ve dado de alta, con su cuenta vinculada, y la invitación vinculada.
  await page.reload();
  await abrirModulo(page, 'Configuración');
  await page.getByRole('complementary').filter({has: page.getByPlaceholder('Buscar configuración…')})
    .getByRole('button', {name: 'Usuarios, roles y permisos', exact: true}).click();
  const fila = page.getByRole('region', {name: 'Usuarios del laboratorio'}).getByRole('row').filter({hasText: 'Jorge Rivas · Técnico invitado SINTÉTICO'});
  await fila.waitFor();
  assert.equal(await fila.getByText('Sin cuenta de acceso vinculada').count(), 0);
  const [inv] = await q("SELECT status FROM user_invitations WHERE email='tecnico-invitado@example.invalid'");
  assert.equal(inv.status, 'vinculada');
  assert.equal((await q("SELECT count(*)::int n FROM audit_entries WHERE action='invitacion_aceptada'"))[0].n, 2);
  assert.deepEqual(errores, []);
  await ctxTec.close();
  await ctxAdmin.close();
});
