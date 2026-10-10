// O-2 · lectura de los datos dentales (clínicos) persistidos de una orden, en el perfil erp. Reescribe para el perfil erp los
// escenarios de tests/lectura-clinica-oidc-browser.test.mjs (evidencia citada en docs/ERP-DECISIONES-PENDIENTES.md, «O-2»):
// solo el dentista solicitante, en su contexto de dentista, lee el detalle (`GET /api/v1/orders/:id` → clinical_details_status
// 'authorized', apps/api/src/order-access.js authorizeClinicalDetails); Recepción del laboratorio recibe la orden sin datos
// dentales ('not_authorized'); otro dentista, otro cliente y la administración del laboratorio, nada (404); el tablero del
// laboratorio (`GET /api/v1/tablero/ordenes/:id`) no proyecta el detalle ('pending_read_policy'). No usa la maqueta
// /captura-dental-preview (retirada): la lectura es la real de /ordenes y del tablero.
// Usuarios sintéticos del realm erp, con inicio de sesión real en Keycloak: dentista-a y dentista-b (contexto propio de
// dentista independiente), recepcion (contexto de captura por cliente), admin-lab (contexto lab_admin y Configuración) y
// tecnico, coordinador y calidad (tablero). Las órdenes se crean con la sesión de cada actor. Las revocaciones usan comandos
// reales: vincularDentista (desactivar el vínculo cliente–dentista) y Configuración → cambiarEstadoUsuario (suspender, que
// revoca las sesiones); ambos se restauran al terminar.
// MODIFICA datos: solo contra una base de PRUEBA, con el arnés aislado:
//   env ERP_COMPOSE_PROJECT=labden-erp-dev ERP_DB_PORT=55442 ERP_OIDC_PORT=58092 node dev/erp/entorno-prueba.mjs --caso e2e_rec --web 3028 --api 3128 -- node --test --test-concurrency=1 tests/erp-lectura-clinica.e2e.mjs
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {chromium} from 'playwright';
import {guides as GUIDES} from '../shared/dental-catalog.mjs';

const env = process.env;
const DB = env.ERP_DB_NAME || '';
if (!/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(DB)) {
  throw new Error('Esta suite modifica datos: exige ERP_DB_NAME=innovatech_erp_local_test_<caso> (nunca la base de trabajo).');
}
if (!/^302[1-9]$/.test(env.ERP_WEB_PORT ?? '')) {
  throw new Error('Esta suite escribe datos: exige ERP_WEB_PORT 3021–3029 (la web del arnés aislado). 3020 es la aplicación de trabajo: su interfaz escribiría en la base de trabajo.');
}
const BASE = `http://127.0.0.1:${env.ERP_WEB_PORT}`;
const OIDC_PORT = String(env.ERP_OIDC_PORT || 58091);
const db = new pg.Pool({host: '127.0.0.1', port: Number(env.ERP_DB_PORT || 55441), database: DB, user: 'innovatech_owner', password: 'innovatech_local_owner', max: 2});
const q = async (sql, params = []) => (await db.query(sql, params)).rows;

const ADMIN = 'a0000000-0000-4000-8000-000000000001', RECEPCION = 'a0000000-0000-4000-8000-000000000009';
const DENTISTA_A = 'dddddddd-0000-4000-8000-000000000001', DENTISTA_B = 'dddddddd-0000-4000-8000-000000000002';
const SUBJECT = {a: '11111111-1111-4111-8111-111111111111', b: '22222222-2222-4222-8222-222222222222'};
const BRIDGE = {id: 'd0310000-0000-4000-8000-000000000001', category: 'fija', unit: 'conjunto_sintetico', schema: 'dental-v1/bridge'};
const TOTAL = {id: 'd0310000-0000-4000-8000-000000000002', category: 'removible', unit: 'conjunto_sintetico', schema: 'dental-v1/total'};
const MARKERS = ['"positions"', '"tooth"', '"absent"', '"material"', '"support"', '"guide"', '"tone"', '"arch"', '"variant"', 'Cerámica demo', 'Resina demo', 'vita-classical', 'ips-natural-die'];
const P = (tooth, absent, support, role, material, treatments = ['bridge']) => ({tooth, absent, support, role, treatments, material, component: '', confirmed: true});
const DETAILS = a => ({variant: 'bridge', arch: 'upper', colors: {work: {guide: 'vita-classical', tone: 'A2'}, substrate: {guide: 'ips-natural-die', tone: 'ND2'}, gum: {guide: '', tone: ''}}, positions: a});
const presence = v => (v === false ? 'Presente' : v === true ? 'Ausente' : 'Presencia sin indicar');
const material = v => v || 'Material sin indicar';

let browser, L;
const ids = {};
before(async () => {
  browser = await chromium.launch();
  L = (await q('SELECT id FROM laboratory_context'))[0].id;
  for (const k of ['a', 'b']) {
    const [u] = await q('SELECT user_id FROM user_identities WHERE subject=$1', [SUBJECT[k]]);
    const [c] = await q("SELECT id,customer_id FROM order_contexts WHERE user_id=$1 AND kind='independent_dentist' AND active", [u.user_id]);
    ids[k] = {user: u.user_id, ctx: c.id, customer: c.customer_id};
  }
  ids.rec = (await q("SELECT id FROM order_contexts WHERE user_id=$1 AND customer_id=$2 AND kind='lab_staff' AND active", [RECEPCION, ids.a.customer]))[0].id;
  ids.adm = (await q("SELECT id FROM order_contexts WHERE user_id=$1 AND kind='lab_admin' AND active", [ADMIN]))[0].id;
});
after(async () => {await browser?.close(); await db.end();});

// Cuentas que entran a su captura de órdenes (/ordenes) y no al tablero (H-47, lib/navegacion.js destinoSinModulos).
const ENTRADA_CAPTURA = new Set(['dentista-a', 'dentista-b']);
async function login(usuario, {initScript} = {}) {
  const context = await browser.newContext({viewport: {width: 1500, height: 950}, locale: 'es-MX'});
  if (initScript) await context.addInitScript(initScript);
  const page = await context.newPage();
  page.setDefaultTimeout(20000);
  const errores = [];
  page.on('pageerror', e => errores.push(String(e)));
  await page.goto(`${BASE}/`);
  await page.getByRole('button', {name: 'Iniciar sesión'}).click();
  await page.waitForURL(u => new URL(u).port === OIDC_PORT);
  await page.fill('#username', usuario);
  await page.fill('#password', 'Sintetico-local-123!');
  await page.click('#kc-login');
  await page.waitForURL(u => u.toString().startsWith(BASE));
  if (ENTRADA_CAPTURA.has(usuario)) {
    // H-47: el dentista (sin módulos del laboratorio y con contexto de captura) entra a su captura en /ordenes, sin el aviso del
    // tablero: ese aviso solo vive los milisegundos entre la sesión y sus contextos, antes de la redirección (esperarlo era una
    // carrera). Se exige el destino y la captura con la sesión ya leída (el selector de contexto solo aparece con sesión).
    await page.waitForURL(u => new URL(u).pathname === '/ordenes', {timeout: 30000});
    await page.getByLabel('Cliente y contexto autorizado', {exact: true}).waitFor({timeout: 30000});
  } else {
    await page.waitForSelector('[data-testid="aviso-entorno"]', {timeout: 30000});
  }
  return {context, page, errores};
}
const lectura = (page, path, headers = {}) => page.evaluate(async ({path, headers}) => {
  const r = await fetch(`/api/v1${path}`, {headers});
  return {status: r.status, text: await r.text()};
}, {path, headers});
const comando = (page, path, body, headers = {}) => page.evaluate(async ({path, body, headers}) => {
  const s = await (await fetch('/api/v1/session')).json();
  const r = await fetch(`/api/v1${path}`, {method: 'POST', headers: {'Content-Type': 'application/json', 'X-CSRF-Token': s.csrf_token,
    'Idempotency-Key': crypto.randomUUID(), ...headers}, body: JSON.stringify(body)});
  return {status: r.status, body: await r.json().catch(() => null)};
}, {path, body, headers});
async function orden(who, ctx, customer, dentist, details, label, item = BRIDGE) {
  const r = await comando(who.page, '/orders', {contract_version: '2', context_id: ctx, customer_id: customer,
    header: {patient_reference: `PACIENTE O2 ${label} SINTÉTICO`, requesting_dentist_id: dentist, origin_channel: 'ensayo'},
    works: [{client_work_key: randomUUID(), category: item.category, catalog_item_id: item.id, catalog_item_version: '1', quantity: '1', unit: item.unit,
      details_schema_version: item.schema, details}]}, {'X-Order-Context': ctx});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body.order_id;
}
const oraculo = async id => (await q(`SELECT w.id work_id,w.work_revision::text,v.details FROM works w
  JOIN work_versions v ON (v.laboratory_id,v.work_id,v.work_revision)=(w.laboratory_id,w.id,w.work_revision) WHERE w.laboratory_id=$1 AND w.order_id=$2 ORDER BY w.position`, [L, id]))
  .map(r => ({work_id: r.work_id, work_revision: r.work_revision,
    details: {variant: r.details.variant, arch: r.details.arch, colors: r.details.colors, positions: r.details.positions.map(({confirmed, ...p}) => {void confirmed; return p;})}}));
// Abre el detalle en /ordenes y devuelve la respuesta HTTP real del detalle (estado y cuerpo).
async function abrir(who, orderId, ctx) {
  const wait = who.page.waitForResponse(r => new URL(r.url()).pathname === `/api/v1/orders/${orderId}` && r.request().method() === 'GET');
  await who.page.goto(`${BASE}/ordenes/orders/${orderId}?context=${ctx}`);
  const resp = await wait;
  return {status: resp.status(), body: await resp.text()};
}
const seccionDental = page => page.getByRole('region', {name: 'Datos dentales guardados'});
async function posicionesEnPantalla(page) {
  const out = {};
  for (const tooth of [14, 15, 16]) {
    const el = page.locator(`[aria-label="Detalle posición ${tooth}"]`);
    out[tooth] = {presencia: await el.locator('[data-field="presence"]').innerText(), material: await el.locator('[data-field="material"]').innerText()};
  }
  return out;
}
async function autorizado(who, orderId, ctx, name) {
  const r = await abrir(who, orderId, ctx);
  assert.equal(r.status, 200, `${name}: ${r.body}`);
  const body = JSON.parse(r.body);
  const got = body.works.map(w => ({status: w.clinical_details_status, work_id: w.work_id, work_revision: w.work_revision, details: w.details}));
  const exp = await oraculo(orderId);
  assert.deepEqual(got, exp.map(e => ({status: 'authorized', ...e})), `${name}: respuesta igual a PostgreSQL`);
  await seccionDental(who.page).waitFor();
  const screen = await posicionesEnPantalla(who.page);
  const expected = Object.fromEntries(exp[0].details.positions.map(p => [p.tooth, {presencia: presence(p.absent), material: `Material de restauración: ${material(p.material)}`}]));
  assert.deepEqual(screen, expected, `${name}: pantalla coherente con PostgreSQL`);
  assert.equal(await who.page.locator(`[data-work-revision="${exp[0].work_revision}"]`).count(), 1, `${name}: revisión vigente visible`);
}
async function sinDatos(page, name) {
  assert.equal(await seccionDental(page).count(), 0, `${name}: sin sección dental`);
  const text = await page.locator('body').innerText();
  for (const m of ['Cerámica demo', 'Resina demo', 'Presencia sin indicar', 'Material sin indicar', 'VITA classical']) assert.ok(!text.includes(m), `${name}: pantalla contiene ${m}`);
}
const sinMarcas = (texto, name) => {for (const m of MARKERS) assert.ok(!texto.includes(m), `${name}: la respuesta contiene ${m}`);};
async function noAutorizado(who, orderId, ctx, name) {
  const r = await abrir(who, orderId, ctx);
  assert.equal(r.status, 200, `${name}: HTTP 200 con lectura operativa (${r.body})`);
  const body = JSON.parse(r.body);
  assert.ok(body.works.length > 0 && body.works.every(w => w.clinical_details_status === 'not_authorized' && !('details' in w)), `${name}: not_authorized`);
  sinMarcas(r.body, name);
  await who.page.getByText('Este contexto no tiene acceso a los datos dentales.').first().waitFor();
  await sinDatos(who.page, name);
}
async function denegado(who, orderId, ctx, status, name) {
  const r = await abrir(who, orderId, ctx);
  assert.equal(r.status, status, `${name}: ${r.body}`);
  sinMarcas(r.body, name);
  await who.page.getByText('No se pudo cargar la orden').waitFor();
  await sinDatos(who.page, name);
}
const elegirContexto = (page, ctx) => page.getByLabel('Cliente y contexto autorizado', {exact: true}).selectOption(ctx);

// Señal de consumo para las respuestas retenidas: Response.json marca el cuerpo consumido por la aplicación.
const MARCA_CONSUMO = () => {
  window.__o2Consumidas = [];
  const json = Response.prototype.json;
  Response.prototype.json = function () {
    const retenida = this.headers.get('x-o2-retenida');
    const p = json.call(this);
    if (retenida) p.then(() => setTimeout(() => window.__o2Consumidas.push(retenida), 0), () => setTimeout(() => window.__o2Consumidas.push(retenida), 0));
    return p;
  };
};

let A, B, REC, ADM, OI, OR, OB;
const guideName = id => GUIDES.find(g => g.id === id)?.name;
const expectedColor = c => (!c.guide && !c.tone ? 'Sin indicar' : c.tone ? `${guideName(c.guide)} · ${c.tone}` : `${guideName(c.guide)} · Tono sin indicar`);

test('preparación: inicio de sesión real y órdenes propias de esta ejecución (presencia true/false/null; material indicado y vacío)', async () => {
  A = await login('dentista-a', {initScript: MARCA_CONSUMO});
  B = await login('dentista-b');
  REC = await login('recepcion');
  ADM = await login('admin-lab');
  OI = await orden(A, ids.a.ctx, ids.a.customer, DENTISTA_A, DETAILS([P(14, false, 'natural', 'abutment', 'Cerámica demo'), P(15, true, 'none', 'pontic', 'Resina demo'), P(16, null, 'natural', 'abutment', '', [])]), 'INDEPENDIENTE');
  OR = await orden(REC, ids.rec, ids.a.customer, DENTISTA_A, DETAILS([P(14, false, 'natural', 'abutment', 'Resina demo'), P(15, null, 'none', 'pontic', 'Cerámica demo'), P(16, true, 'implant', 'abutment', '', [])]), 'RECEPCIÓN');
  OB = await orden(B, ids.b.ctx, ids.b.customer, DENTISTA_B, DETAILS([P(14, false, 'natural', 'abutment', 'Cerámica demo'), P(15, true, 'none', 'pontic', ''), P(16, false, 'natural', 'abutment', 'Resina demo')]), 'DENTISTA B');
  const [cap] = await q('SELECT captured_by,capture_context_id FROM orders WHERE id=$1', [OR]);
  assert.deepEqual(cap, {captured_by: RECEPCION, capture_context_id: ids.rec}, 'OR la capturó Recepción en su contexto del cliente');
});

test('positivo: el dentista solicitante lee el detalle en su contexto, también de la orden que capturó Recepción; respuesta y pantalla iguales a PostgreSQL', async () => {
  await autorizado(A, OI, ids.a.ctx, 'dentista-independiente');
  await autorizado(A, OR, ids.a.ctx, 'solicitante-de-orden-capturada-por-recepcion');
});

test('Recepción del laboratorio (que capturó y del cliente): HTTP 200 operativo, not_authorized, sin datos en red ni en pantalla', async () => {
  await noAutorizado(REC, OR, ids.rec, 'recepcion-que-capturo');
  await noAutorizado(REC, OI, ids.rec, 'recepcion-del-cliente');
});

test('otro dentista, orden de otro cliente y administración del laboratorio (contexto lab_admin): 404 sin datos', async () => {
  await denegado(B, OI, ids.b.ctx, 404, 'otro-dentista');
  await denegado(A, OB, ids.a.ctx, 404, 'dentista-orden-de-otro-cliente');
  await denegado(ADM, OI, ids.adm, 404, 'administracion-del-laboratorio');
});

test('personal del laboratorio en el tablero (técnico, coordinación, calidad): la orden sin detalle clínico (pending_read_policy) y el aviso en el detalle completo', async () => {
  const [{folio}] = await q('SELECT folio FROM order_admin WHERE order_id=$1', [OI]);
  const sesiones = [];
  for (const usuario of ['tecnico', 'coordinador', 'calidad']) {
    const s = await login(usuario);
    sesiones.push(s);
    const r = await lectura(s.page, `/tablero/ordenes/${OI}`);
    assert.equal(r.status, 200, `${usuario}: ${r.text}`);
    assert.deepEqual(JSON.parse(r.text).clinical_details, {status: 'pending_read_policy'}, `${usuario}: sin detalle clínico`);
    sinMarcas(r.text, `${usuario}-tablero`);
    // Sin contexto de captura, la lectura de captura no alcanza la orden: exige elegir el contexto (400 CONTEXTO_REQUERIDO).
    const sinContexto = await lectura(s.page, `/orders/${OI}`);
    assert.equal(sinContexto.status, 400, `${usuario}: ${sinContexto.text}`);
    assert.equal(JSON.parse(sinContexto.text).code, 'CONTEXTO_REQUERIDO', usuario);
    sinMarcas(sinContexto.text, `${usuario}-captura`);
  }
  // En pantalla (técnico): Órdenes de trabajo → la orden → Detalle completo → Resumen.
  const {page, errores} = sesiones[0];
  await page.getByRole('button', {name: 'Órdenes de trabajo'}).first().click();
  await page.getByPlaceholder('Buscar orden, paciente o dentista…').fill(folio);
  await page.locator('table tbody tr').filter({hasText: folio}).first().click();
  await page.getByRole('dialog').filter({hasText: folio}).getByRole('button', {name: /Detalle completo/}).click();
  const aviso = page.getByText(/Detalle clínico de la captura \(dientes, colores, instrucciones\)/);
  await aviso.waitFor();
  assert.match(await aviso.innerText(), /no se muestra aquí/);
  await sinDatos(page, 'tablero-tecnico');
  assert.deepEqual(errores, []);
  for (const s of sesiones) await s.context.close();
});

test('cambio de contexto tras mostrar datos: al dejar de elegir el contexto se retiran (el dentista tiene un solo contexto en el perfil erp)', async () => {
  await autorizado(A, OI, ids.a.ctx, 'antes-de-cambiar-contexto');
  await elegirContexto(A.page, '');
  await A.page.getByText('Seleccione el contexto autorizado para consultar esta orden.').waitFor();
  await sinDatos(A.page, 'tras-cambiar-contexto');
});

test('revocación del vínculo cliente–dentista (comando real vincularDentista) tras mostrar datos: 403 y retirada; al restaurarlo vuelve la lectura', async () => {
  const vinculo = async () => (await q('SELECT active FROM customer_dentists WHERE customer_id=$1 AND dentist_id=$2', [ids.a.customer, DENTISTA_A]))[0].active;
  await autorizado(A, OI, ids.a.ctx, 'antes-de-revocar');
  const r = await comando(ADM.page, '/dentistas/vinculos', {cliente_id: ids.a.customer, dentista_id: DENTISTA_A, activo: false});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  try {
    assert.equal(await vinculo(), false);
    await elegirContexto(A.page, '');
    await A.page.getByText('Seleccione el contexto autorizado para consultar esta orden.').waitFor();
    const wait = A.page.waitForResponse(x => new URL(x.url()).pathname === `/api/v1/orders/${OI}` && x.request().headers()['x-order-context'] === ids.a.ctx);
    await elegirContexto(A.page, ids.a.ctx);
    const resp = await wait;
    assert.equal(resp.status(), 403);
    sinMarcas(await resp.text(), 'tras-revocar-relacion');
    await A.page.getByText('No se pudo cargar la orden').waitFor();
    await sinDatos(A.page, 'tras-revocar-relacion');
  } finally {
    const back = await comando(ADM.page, '/dentistas/vinculos', {cliente_id: ids.a.customer, dentista_id: DENTISTA_A, activo: true});
    assert.equal(back.status, 200, JSON.stringify(back.body));
  }
  assert.equal(await vinculo(), true);
  await autorizado(A, OI, ids.a.ctx, 'tras-restaurar-relacion');
});

test('H-O2-1 formateador: guía+tono, guía sin tono y ambos vacíos en trabajo, sustrato y encía; referencias desconocidas explícitas', async () => {
  const page = A.page;
  await page.goto(`${BASE}/ordenes`);
  const cases = [['work', {guide: 'vita-classical', tone: 'A2'}], ['work', {guide: 'vita-classical', tone: ''}], ['work', {guide: '', tone: ''}],
    ['substrate', {guide: 'ips-natural-die', tone: 'ND3'}], ['substrate', {guide: 'ips-natural-die', tone: ''}], ['substrate', {guide: '', tone: ''}],
    ['gum', {guide: 'gum-a', tone: 'E-01'}], ['gum', {guide: 'gum-b', tone: ''}], ['gum', {guide: '', tone: ''}]];
  const got = await page.evaluate(async cs => {const m = await import('/src/lib/dental.js'); return cs.map(([, c]) => m.colorLabel(c));}, cases);
  assert.deepEqual(got, cases.map(([, c]) => expectedColor(c)), 'tres estados por uso');
  const unknown = await page.evaluate(async () => {const m = await import('/src/lib/dental.js'); return [m.colorLabel({guide: 'ceramic-a', tone: 'C-01'}), m.colorLabel({guide: 'vita-classical', tone: 'Z9'})];});
  assert.deepEqual(unknown, ['Sin indicar · catálogo anterior: requiere reselección', 'VITA classical A1–D4 · tono no reconocido: requiere reselección'], 'referencias desconocidas explícitas');
  const sheet = await page.evaluate(async () => {
    const m = await import('/src/lib/dental.js');
    const s = m.dentalSheet({works: [
      {id: 'b', quantity: 1, variant: 'bridge', arch: 'upper', colors: {work: {guide: 'vita-classical', tone: ''}, substrate: {guide: 'ips-natural-die', tone: ''}, gum: {guide: '', tone: ''}}, positions: [{tooth: 14, absent: false, support: 'natural', role: 'abutment', treatments: [], material: '', component: ''}]},
      {id: 't', quantity: 1, variant: 'total', arch: 'upper', colors: {work: {guide: '', tone: ''}, substrate: {guide: '', tone: ''}, gum: {guide: 'gum-b', tone: ''}}, positions: []}]});
    return s.works.map(w => ({baseWork: w.baseWork, baseSubstrate: w.baseSubstrate, gum: w.gum, pos: w.positions.map(p => ({workColor: p.workColor, substrate: p.substrate}))}));
  });
  assert.deepEqual(sheet, [{baseWork: 'VITA classical A1–D4 · Tono sin indicar', baseSubstrate: 'IPS Natural Die Material · Tono sin indicar', gum: 'No aplica',
    pos: [{workColor: 'VITA classical A1–D4 · Tono sin indicar · heredado del trabajo', substrate: 'IPS Natural Die Material · Tono sin indicar · heredado del trabajo'}]},
  {baseWork: 'Sin indicar', baseSubstrate: 'No aplica', gum: 'Encía demo · guía B · Tono sin indicar · trabajo / arcada superior', pos: []}]);
});

test('H-O2-1 captura en /ordenes: selección de guía sin tono, con tono y retirada (sin la maqueta /captura-dental-preview)', async () => {
  const page = A.page;
  await page.goto(`${BASE}/ordenes?context=${ids.a.ctx}`);
  await page.getByLabel('Variante del trabajo 1', {exact: true}).selectOption(BRIDGE.id);
  const ed = page.getByRole('region', {name: /Datos dentales/});
  await ed.waitFor();
  await ed.getByLabel('Arcada').selectOption('upper');
  await ed.getByRole('button', {name: 'Posición dental 14', exact: true}).click();
  const live = use => page.getByRole('group', {name: use, exact: true}).locator('[aria-live="polite"]');
  const seen = {};
  await page.getByLabel('Guía de trabajo', {exact: true}).selectOption('vita-classical');
  seen.trabajo_sin_tono = await live('Trabajo').innerText();
  await page.getByLabel('Guía de sustrato', {exact: true}).selectOption('ips-natural-die');
  seen.sustrato_sin_tono = await live('Sustrato').innerText();
  await ed.getByRole('button', {name: 'Posición dental 14', exact: true}).click();
  const dlg = page.getByRole('dialog');
  await dlg.waitFor();
  seen.dialogo = await dlg.getByRole('region', {name: 'Colores heredados'}).innerText();
  await dlg.getByRole('button', {name: 'Cancelar'}).click();
  await dlg.waitFor({state: 'detached'});
  await page.getByLabel('Tono de trabajo', {exact: true}).selectOption('A2');
  seen.trabajo_con_tono = await live('Trabajo').innerText();
  await page.getByLabel('Guía de trabajo', {exact: true}).selectOption('');
  seen.trabajo_vacio = await live('Trabajo').innerText();
  assert.equal(seen.trabajo_sin_tono, 'VITA classical A1–D4 · Tono sin indicar');
  assert.equal(seen.sustrato_sin_tono, 'IPS Natural Die Material · Tono sin indicar');
  assert.ok(seen.dialogo.includes('VITA classical A1–D4 · Tono sin indicar') && seen.dialogo.includes('IPS Natural Die Material · Tono sin indicar'), 'diálogo de posición');
  assert.equal(seen.trabajo_con_tono, 'VITA classical A1–D4 · A2');
  assert.equal(seen.trabajo_vacio, 'Sin indicar');
  // Encía (variante total) en captura.
  page.once('dialog', d => d.accept());
  await page.getByLabel('Variante del trabajo 1', {exact: true}).selectOption(TOTAL.id);
  await ed.waitFor();
  await page.getByLabel('Guía de encía', {exact: true}).selectOption('gum-b');
  assert.equal(await live('Encía').innerText(), 'Encía demo · guía B · Tono sin indicar');
});

test('H-O2-1 detalle persistido: pantalla = respuesta API = PostgreSQL en los tres estados de trabajo, sustrato y encía', async () => {
  const C = (guide, tone) => ({guide, tone});
  const E = C('', '');
  const pos14 = [P(14, false, 'natural', 'abutment', 'Cerámica demo')];
  const bridge = (work, substrate) => ({variant: 'bridge', arch: 'upper', colors: {work, substrate, gum: E}, positions: pos14});
  const total = (work, gum) => ({variant: 'total', arch: 'upper', colors: {work, substrate: E, gum}, positions: []});
  const specs = [['puente-completo-sustrato-sin-tono', BRIDGE, bridge(C('vita-classical', 'A2'), C('ips-natural-die', ''))],
    ['puente-trabajo-sin-tono-sustrato-completo', BRIDGE, bridge(C('vita-classical', ''), C('ips-natural-die', 'ND3'))],
    ['puente-sin-colores', BRIDGE, bridge(E, E)],
    ['total-completo', TOTAL, total(C('acrylic-a', 'D-01'), C('gum-a', 'E-01'))],
    ['total-guias-sin-tono', TOTAL, total(C('acrylic-b', ''), C('gum-b', ''))],
    ['total-sin-colores', TOTAL, total(E, E)]];
  for (const [name, item, details] of specs) {
    const orderId = await orden(A, ids.a.ctx, ids.a.customer, DENTISTA_A, details, `HO2-1 ${name}`, item);
    const http = await abrir(A, orderId, ids.a.ctx);
    assert.equal(http.status, 200);
    const apiColors = JSON.parse(http.body).works[0].details.colors;
    const dbc = (await q(`SELECT v.details->'colors' c FROM works w JOIN work_versions v ON (v.laboratory_id,v.work_id,v.work_revision)=(w.laboratory_id,w.id,w.work_revision)
      WHERE w.laboratory_id=$1 AND w.order_id=$2`, [L, orderId]))[0].c;
    assert.deepEqual(apiColors, dbc, `${name}: API = PostgreSQL`);
    assert.deepEqual(dbc, details.colors, `${name}: PostgreSQL = enviado`);
    await seccionDental(A.page).waitFor();
    const text = (await seccionDental(A.page).innerText()).split('\n').map(l => l.trim());
    const hasNatural = details.positions.some(p => p.support === 'natural');
    const exp = {trabajo: `Trabajo: ${expectedColor(dbc.work)}`, sustrato: `Sustrato: ${hasNatural ? expectedColor(dbc.substrate) : 'No aplica'}`,
      encia: `Encía: ${details.variant === 'total' ? `${expectedColor(dbc.gum)} · trabajo / arcada superior` : 'No aplica'}`};
    for (const [k, v] of Object.entries(exp)) assert.ok(text.includes(v), `${name}: pantalla ${k} «${v}»`);
    if (hasNatural) {
      const ptext = await A.page.locator('[aria-label="Detalle posición 14"]').innerText();
      assert.ok(ptext.includes(`Trabajo: ${expectedColor(dbc.work)} · heredado del trabajo`) && ptext.includes(`Sustrato: ${expectedColor(dbc.substrate)} · heredado del trabajo`), `${name}: posición 14`);
    }
  }
});

// Respuestas tardías con señales explícitas (sin esperas fijas): 1) la respuesta real se obtiene y queda retenida; 2) el cambio
// de contexto u orden termina; 3) la respuesta anterior se libera y la aplicación consume su cuerpo (marca x-o2-retenida), más
// dos fotogramas; 4) solo entonces se comprueba la pantalla.
const deferred = () => {let resolve; const promise = new Promise(r => {resolve = r;}); return {promise, resolve};};
async function conRetenida(orderId, label, fn) {
  const fetched = deferred(), release = deferred(), fulfilled = deferred();
  let pending = true;
  const url = u => u.pathname === `/api/v1/orders/${orderId}`;
  const hold = async route => {
    if (!pending || route.request().headers()['x-order-context'] !== ids.a.ctx) return route.continue();
    pending = false;
    const resp = await route.fetch();
    fetched.resolve({status: resp.status(), body: await resp.text()});
    await release.promise;
    await route.fulfill({response: resp, headers: {...resp.headers(), 'x-o2-retenida': label}});
    fulfilled.resolve();
  };
  await A.page.route(url, hold);
  try {
    await fn({
      retained: async () => {const f = await fetched.promise; assert.equal(f.status, 200); assert.ok(f.body.includes('"authorized"'), 'la respuesta retenida contiene datos dentales autorizados'); return f;},
      deliver: async () => {
        release.resolve();
        await fulfilled.promise;
        await A.page.waitForFunction(l => window.__o2Consumidas?.includes(l), label);
        await A.page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
      },
    });
  } finally {release.resolve(); await A.page.unroute(url, hold);}
}

test('respuestas retenidas de la misma orden (al dejar el contexto) o de otra orden, entregadas después del cambio: no alteran ni revelan', async () => {
  // (a) Misma orden: se deja de elegir el contexto mientras la respuesta autorizada sigue retenida.
  await conRetenida(OR, 'mismo-pedido', async ({retained, deliver}) => {
    await A.page.goto(`${BASE}/ordenes/orders/${OR}?context=${ids.a.ctx}`);
    await retained();
    await elegirContexto(A.page, '');
    await A.page.getByText('Seleccione el contexto autorizado para consultar esta orden.').waitFor();
    await deliver();
    await sinDatos(A.page, 'retenida-mismo-pedido');
    assert.equal(await A.page.getByText('Seleccione el contexto autorizado para consultar esta orden.').count(), 1, 'el estado nuevo se mantiene');
  });
  // (b) La respuesta autorizada de OR queda retenida mientras se navega a OI en el mismo contexto.
  await conRetenida(OR, 'otra-orden', async ({retained, deliver}) => {
    await A.page.goto(`${BASE}/ordenes/orders/${OR}?context=${ids.a.ctx}`);
    await retained();
    const shown = A.page.waitForResponse(r => new URL(r.url()).pathname === `/api/v1/orders/${OI}`);
    await A.page.evaluate(([oi, ctx]) => {window.history.pushState({}, '', `/ordenes/orders/${oi}?context=${ctx}`); window.dispatchEvent(new PopStateEvent('popstate'));}, [OI, ids.a.ctx]);
    assert.equal((await shown).status(), 200);
    await seccionDental(A.page).waitFor();
    const antes = await posicionesEnPantalla(A.page);
    await deliver();
    const visible = await A.page.locator('dt:text-is("Identificador de orden") + dd').innerText();
    assert.equal(visible, OI, 'la respuesta tardía de otra orden no sustituye al detalle actual');
    const screen = await posicionesEnPantalla(A.page);
    assert.deepEqual(screen, antes, 'el detalle vigente no cambia');
    assert.deepEqual(screen[16], {presencia: 'Presencia sin indicar', material: 'Material de restauración: Material sin indicar'}, 'siguen los datos de OI');
  });
});

test('sesión revocada tras mostrar datos (Configuración → suspender usuario): 401, retirada y pantalla de inicio de sesión; se reactiva', async () => {
  await autorizado(A, OI, ids.a.ctx, 'antes-de-revocar-sesion');
  const r = await comando(ADM.page, `/configuracion/usuarios/${ids.a.user}/estado`, {activo: false});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  try {
    assert.ok(Number(r.body.revoked_sessions) >= 1, 'la suspensión revocó la sesión abierta');
    await elegirContexto(A.page, '');
    await A.page.getByText('Seleccione el contexto autorizado para consultar esta orden.').waitFor();
    const wait = A.page.waitForResponse(x => new URL(x.url()).pathname === `/api/v1/orders/${OI}` && x.request().headers()['x-order-context'] === ids.a.ctx);
    await elegirContexto(A.page, ids.a.ctx);
    assert.equal((await wait).status(), 401);
    await A.page.getByRole('link', {name: 'Iniciar sesión'}).waitFor();
    await sinDatos(A.page, 'tras-revocar-sesion');
  } finally {
    const back = await comando(ADM.page, `/configuracion/usuarios/${ids.a.user}/estado`, {activo: true});
    assert.equal(back.status, 200, JSON.stringify(back.body));
  }
  assert.equal((await q('SELECT active FROM users WHERE id=$1', [ids.a.user]))[0].active, true);
});

test('cierre de sesión tras mostrar datos: retirada y el servidor ya no responde a la sesión cerrada', async () => {
  const a2 = await login('dentista-a');
  await autorizado(a2, OI, ids.a.ctx, 'antes-de-cerrar-sesion');
  await a2.page.getByRole('button', {name: 'Cerrar sesión'}).click();
  await a2.page.getByRole('link', {name: 'Iniciar sesión'}).waitFor();
  await sinDatos(a2.page, 'tras-cerrar-sesion');
  assert.equal((await a2.context.request.get(`${BASE}/api/v1/orders/${OI}`, {headers: {'X-Order-Context': ids.a.ctx}})).status(), 401);
  assert.deepEqual(a2.errores, []);
  await a2.context.close();
});

test('cierre: sin errores de página en las sesiones de la suite', async () => {
  const todas = [A, B, REC, ADM].filter(Boolean);
  assert.deepEqual(todas.flatMap(s => s.errores), []);
  for (const s of todas) await s.context.close();
});
