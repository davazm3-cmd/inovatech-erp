import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {owner, sesion, nuevaApp, cliente, config, USERS, aprobarOrden} from './helpers.js';
import {digest} from '../src/security.js';
import {resolveOrderContext, authorizeClinicalDetails} from '../src/order-access.js';
import {requireCustomerRead} from '../src/customer-access.js';
import {poolRuntime} from '../src/conexiones.js';

// Núcleo del alta de órdenes (POST /api/v1/orders) y de la lectura de datos dentales persistidos (O-2), sobre PostgreSQL real,
// portado de la suite heredada al perfil erp: test/capture.test.js (9 pruebas) y test/clinical-read.test.js (O2-1…O2-10).
//  · El alta v1 (cuerpo sin contract_version) ya no existe en erp (400 CONTRATO_CLIENTE_REQUERIDO): toda alta es v2, con
//    customer_id, context_id y la cabecera X-Order-Context de un contexto sembrado (Recepción para CLN-001; los dentistas A y B
//    con su cuenta independiente).
//  · Ningún usuario, rol, concesión ni contexto se inserta a mano: las sesiones salen de sesion(); los permisos se retiran y se
//    reponen con los comandos reales de Configuración (definirRol, cambiarEstadoUsuario) y las relaciones con los de Dentistas
//    (guardarDentista, vincularDentista). El propietario solo toca filas que la propia prueba creó (sus sesiones y las
//    revisiones de los trabajos de sus órdenes).
//  · La semilla erp no tiene contextos clinic_dentist, clinic_admin ni technician, ni un lab_admin con órdenes asignadas, y
//    ningún comando los crea: los casos de lectura clínica que dependen de ellos se comprueban sobre la decisión pura del
//    servidor (prueba O2-D) con la orden real persistida; los recorridos HTTP usan los contextos que sí existen.
let app, http;
const S = {};
const lab = config.labId;
const TAG = 'O2-' + randomUUID().slice(0, 8);
const CATEGORIAS = ['fija', 'removible', 'implante'];
let armado = false;
// Costura en proceso (afterWork): la falla sintética tras el primer trabajo solo se arma en la prueba que la necesita.
const opciones = {afterWork: async ({index}) => {if (armado && index === 0) throw new Error('Falla sintética tras el primer trabajo');}};
const ALTA = {};   // Recepción → CLN-001: contexto, cliente y dentista vinculado
let body;
const reiniciar = async () => {await app.close(); app = await nuevaApp(opciones); http = cliente(app);};

// ── Utilidades del alta ──────────────────────────────────────────────────────────────────────────────────────────────
function cabeceras(s, extra = {}, {contexto = ALTA.contextId} = {}) {
  return {cookie: `innovatech_session=${s.token}`, origin: config.origin, 'x-csrf-token': s.csrf, ...(contexto ? {'x-order-context': contexto} : {}), ...extra};
}
const send = (key, payload = body) => app.inject({method: 'POST', url: '/api/v1/orders', headers: cabeceras(S.recepcion, {'idempotency-key': key}), payload});
const leer = (url, s = S.recepcion, opts) => app.inject({url, headers: cabeceras(s, {}, opts)});
const counts = async () => Object.fromEntries(await Promise.all(['orders', 'works', 'order_header_versions', 'work_versions', 'work_assignments', 'business_events', 'operations']
  .map(async t => [t, Number((await owner.query(`SELECT count(*) FROM ${t}`)).rows[0].count)])));
async function rolPorEtiqueta(label) {
  const r = await http.get(S.admin, '/api/v1/configuracion/roles');
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const rol = r.body.items.find(x => x.label === label);
  assert.ok(rol, `falta el rol «${label}»`);
  return rol;
}
async function definirRol(rol, permisos) {
  const r = await http.post(S.admin, `/api/v1/configuracion/roles/${rol.id}`, {expected_firma: rol.firma, label: rol.label, permisos});
  assert.equal(r.status, 200, JSON.stringify(r.body));
}
async function estadoUsuario(userId, activo) {
  const r = await http.post(S.admin, `/api/v1/configuracion/usuarios/${userId}/estado`, {activo});
  assert.equal(r.status, 200, JSON.stringify(r.body));
}
async function vincular(clienteId, dentistaId, activo) {
  const r = await http.post(S.admin, '/api/v1/dentistas/vinculos', {cliente_id: clienteId, dentista_id: dentistaId, activo});
  assert.equal(r.status, 200, JSON.stringify(r.body));
}
async function nuevoDentista(nombre, clinicas = []) {
  const r = await http.post(S.admin, '/api/v1/dentistas/doctores', {nombre, clinicas});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body.dentist_id;
}

// ── Utilidades de la lectura clínica (O-2) ─────────────────────────────────────────────────────────────────────────────
// Contenido dental que nunca debe aparecer en una respuesta no autorizada.
const DENTAL_MARKERS = ['"positions"', '"tooth"', '"absent"', '"material"', '"support"', '"guide"', '"tone"', '"arch"', '"variant"', 'Cerámica demo', 'Resina demo', 'vita-classical', 'ips-natural-die', 'MARCA-O2'];
const noDental = (text, where) => {for (const m of DENTAL_MARKERS) assert.ok(!text.includes(m), `${where}: contiene ${m}`);};
const fx = {};
let bridge, basic;
const DA = 'dddddddd-0000-4000-8000-000000000001', DB = 'dddddddd-0000-4000-8000-000000000002';
const POSITIONS = [
  {tooth: 14, absent: false, support: 'natural', role: 'abutment', treatments: ['bridge'], material: 'Cerámica demo', component: '', confirmed: true},
  {tooth: 15, absent: true, support: 'none', role: 'pontic', treatments: ['bridge'], material: 'Resina demo', component: '', confirmed: true},
  {tooth: 16, absent: null, support: 'natural', role: 'abutment', treatments: [], material: '', component: '', confirmed: false}];
const DETAILS = {variant: 'bridge', arch: 'upper', colors: {work: {guide: 'vita-classical', tone: 'A2'}, substrate: {guide: 'ips-natural-die', tone: 'ND2'}, gum: {guide: '', tone: ''}}, positions: POSITIONS};
const res = r => ({status: r.statusCode, body: r.body, json: () => JSON.parse(r.body)});
const detail = async (s, ctx, order) => res(await app.inject({url: `/api/v1/orders/${order}`, headers: cabeceras(s, {}, {contexto: ctx})}));
async function createOrder(s, ctx, cust, dent, {dental = DETAILS, withBasic = true} = {}) {
  const key = randomUUID();
  const works = [{client_work_key: randomUUID(), category: bridge.category, catalog_item_id: bridge.catalog_item_id, catalog_item_version: String(bridge.catalog_item_version), quantity: '1',
    unit: bridge.unit, details_schema_version: bridge.details_schema_version, details: dental},
  ...(withBasic ? [{client_work_key: randomUUID(), category: basic.category, catalog_item_id: basic.catalog_item_id, catalog_item_version: String(basic.catalog_item_version), quantity: '1',
    unit: basic.unit, details_schema_version: 'sin-detalles-v1', details: {}}] : [])];
  const payload = {contract_version: '2', customer_id: cust, context_id: ctx, header: {patient_reference: `PACIENTE O2 SINTÉTICO ${TAG}`, requesting_dentist_id: dent, origin_channel: 'ensayo'}, works};
  const r = res(await app.inject({method: 'POST', url: '/api/v1/orders', headers: cabeceras(s, {'idempotency-key': key}, {contexto: ctx}), payload}));
  assert.equal(r.status, 201, r.body);
  return {id: r.json().order_id, key, payload, receipt: r, ctx, session: s};
}
// Oráculo independiente: revisión vigente de cada trabajo dental y sus campos aprobados (sin confirmed).
async function oracle(order) {
  const rows = (await owner.query(`SELECT w.id work_id,w.work_revision::text,v.details_schema_version,v.details FROM works w
    JOIN work_versions v ON (v.laboratory_id,v.work_id,v.work_revision)=(w.laboratory_id,w.id,w.work_revision)
    WHERE w.laboratory_id=$1 AND w.order_id=$2 AND v.details_schema_version LIKE 'dental-v1/%' ORDER BY w.position`, [lab, order])).rows;
  return rows.map(r => ({work_id: r.work_id, work_revision: r.work_revision, details_schema_version: r.details_schema_version, details: {variant: r.details.variant, arch: r.details.arch,
    colors: {work: r.details.colors.work, substrate: r.details.colors.substrate, gum: r.details.colors.gum},
    positions: r.details.positions.map(({confirmed, ...p}) => {void confirmed; return p;})}}));
}
const dentalWorks = b => b.works.filter(w => 'clinical_details_status' in w);
async function assertAuthorized(s, ctx, order, where) {
  const r = await detail(s, ctx, order); assert.equal(r.status, 200, `${where}: ${r.body}`);
  const got = dentalWorks(r.json()); const expected = await oracle(order);
  assert.deepEqual(got.map(w => w.clinical_details_status), expected.map(() => 'authorized'), where);
  assert.deepEqual(got.map(w => ({work_id: w.work_id, work_revision: w.work_revision, details_schema_version: w.details_schema_version, details: w.details})), expected, `${where}: igual a PostgreSQL`);
  for (const w of got) for (const p of w.details.positions) assert.deepEqual(Object.keys(p).sort(), ['absent', 'component', 'material', 'role', 'support', 'tooth', 'treatments'], `${where}: campos aprobados`);
  assert.ok(!r.body.includes('"confirmed"'), `${where}: sin confirmed`);
  const plain = r.json().works.filter(w => !('clinical_details_status' in w)); assert.ok(plain.every(w => !('details' in w)), `${where}: trabajo básico sin details`);
  return r;
}
async function assertNotAuthorized(s, ctx, order, where) {
  const r = await detail(s, ctx, order); assert.equal(r.status, 200, `${where}: lee la parte operativa (${r.body})`);
  assert.ok(dentalWorks(r.json()).length > 0);
  assert.ok(dentalWorks(r.json()).every(w => w.clinical_details_status === 'not_authorized' && !('details' in w)), `${where}: not_authorized`);
  noDental(r.body, where); return r;
}
async function assertDenied(s, ctx, order, status, where) {
  const r = await detail(s, ctx, order); assert.equal(r.status, status, `${where}: ${r.body}`); noDental(r.body, where); return r;
}

before(async () => {
  app = await nuevaApp(opciones);
  http = cliente(app);
  for (const u of ['admin', 'recepcion', 'coordinador']) S[u] = await sesion(u);
  // Alta: contexto de Recepción para CLN-001 y el primer dentista activo vinculado (igual que capturarOrden).
  const ctx = (await owner.query(`SELECT oc.id AS context_id,cp.customer_id FROM order_contexts oc JOIN customer_profiles cp ON cp.laboratory_id=oc.laboratory_id
    WHERE oc.laboratory_id=$1 AND oc.user_id=$2 AND oc.kind='lab_staff' AND oc.capture_duty='reception' AND oc.customer_id IS NULL AND cp.code='CLN-001'`, [lab, USERS.recepcion])).rows[0];
  ALTA.contextId = ctx.context_id; ALTA.customerId = ctx.customer_id;
  ALTA.dentistId = (await owner.query('SELECT dentist_id FROM customer_dentists WHERE laboratory_id=$1 AND customer_id=$2 AND active ORDER BY dentist_id LIMIT 1', [lab, ctx.customer_id])).rows[0].dentist_id;
  // Catálogo del alta: la semilla erp tiene más variantes sin-detalles-v1 que las 3 base; lo que la API ofrece se compara con
  // una consulta independiente, y el alta usa la variante base de cada una de las 3 categorías.
  const catalog = JSON.parse((await leer('/api/v1/alta/catalogo')).body).items.filter(w => w.details_schema_version === 'sin-detalles-v1');
  const enBase = (await owner.query(`SELECT i.id FROM catalog_items i JOIN catalog_item_versions v ON (v.laboratory_id,v.item_id,v.version)=(i.laboratory_id,i.id,i.current_version)
    WHERE i.laboratory_id=$1 AND v.enabled AND v.details_schema_version='sin-detalles-v1'`, [lab])).rows.map(r => r.id);
  assert.deepEqual(catalog.map(w => w.catalog_item_id).sort(), enBase.sort());
  const base = CATEGORIAS.map(c => catalog.find(w => w.category === c && w.display_name === `${c} · EJEMPLO SINTÉTICO`));
  assert.ok(base.every(Boolean), 'una variante base sin-detalles-v1 por categoría');
  body = {contract_version: '2', customer_id: ALTA.customerId, context_id: ALTA.contextId,
    header: {patient_reference: 'PACIENTE SINTÉTICO API', requesting_dentist_id: ALTA.dentistId, origin_channel: 'ensayo'},
    works: base.map(w => ({client_work_key: randomUUID(), category: w.category, catalog_item_id: w.catalog_item_id, catalog_item_version: String(w.catalog_item_version), quantity: '2',
      unit: w.unit, details_schema_version: w.details_schema_version, details: {}}))};

  // Lectura clínica: contextos sembrados de los dentistas A y B (cuenta independiente), de Recepción y del administrador.
  const indep = async dentist => (await owner.query(`SELECT user_id,id AS context_id,customer_id FROM order_contexts WHERE laboratory_id=$1 AND kind='independent_dentist' AND dentist_id=$2 AND active`,
    [lab, dentist])).rows[0];
  fx.A = await indep(DA); fx.B = await indep(DB);
  assert.ok(fx.A && fx.B, 'contextos independent_dentist de los dentistas A y B en la semilla');
  const recepcionDe = async customer => (await owner.query("SELECT id FROM order_contexts WHERE laboratory_id=$1 AND user_id=$2 AND kind='lab_staff' AND customer_id IS NULL AND capture_duty='reception' AND active AND EXISTS(SELECT 1 FROM customers cu WHERE cu.laboratory_id=order_contexts.laboratory_id AND cu.id=$3 AND cu.active)",
    [lab, USERS.recepcion, customer])).rows[0].id;
  fx.recIA = await recepcionDe(fx.A.customer_id); fx.recCLN = ALTA.contextId;
  fx.adminCtx = (await owner.query("SELECT id FROM order_contexts WHERE laboratory_id=$1 AND user_id=$2 AND kind='lab_admin'", [lab, USERS.admin])).rows[0].id;
  S.dA = await sesion(fx.A.user_id); S.dB = await sesion(fx.B.user_id);
  const dentalCatalog = JSON.parse((await leer('/api/v1/alta/catalogo', S.dA, {contexto: fx.A.context_id})).body).items;
  bridge = dentalCatalog.find(i => i.details_schema_version === 'dental-v1/bridge');
  basic = dentalCatalog.find(i => i.details_schema_version === 'sin-detalles-v1' && i.display_name === 'removible · EJEMPLO SINTÉTICO');
  assert.ok(bridge && basic, 'catálogo con variante de puente y removible');
  fx.OI = await createOrder(S.dA, fx.A.context_id, fx.A.customer_id, DA);                 // capturada por el propio dentista A en su cuenta
  fx.OR = await createOrder(S.recepcion, fx.recIA, fx.A.customer_id, DA);                 // capturada por Recepción para el dentista A
  fx.OB = await createOrder(S.dB, fx.B.context_id, fx.B.customer_id, DB);                 // otro dentista, otra cuenta
  // Clínica: un dentista propio de la prueba preserva el vínculo activo único de A con su cuenta independiente.
  fx.DC = await nuevoDentista(`Dentista clínica ${TAG} · SINTÉTICO`, [ALTA.customerId]);
  fx.OC = await createOrder(S.recepcion, fx.recCLN, ALTA.customerId, fx.DC);
  // Misma cuenta del dentista A con otro solicitante: la cuenta independiente admite un solo dentista vinculado, así que el
  // vínculo de A se retira, se vincula un dentista propio de la prueba, Recepción captura y se repone el vínculo de A.
  fx.DX = await nuevoDentista(`Dentista X ${TAG} · SINTÉTICO`);
  await vincular(fx.A.customer_id, DA, false);
  try {
    await vincular(fx.A.customer_id, fx.DX, true);
    fx.OX = await createOrder(S.recepcion, fx.recIA, fx.A.customer_id, fx.DX);
  } finally {
    await vincular(fx.A.customer_id, fx.DX, false);
    await vincular(fx.A.customer_id, DA, true);
  }
});
after(async () => {
  try {
    if (fx.DC) await vincular(ALTA.customerId, fx.DC, false);
  } finally {
    await app?.close(); await owner.end();
  }
});

// ── capture.test.js ────────────────────────────────────────────────────────────────────────────────────────────────────
test('OIDC niega callback sin estado/cookie, estado alterado y replay', async () => {
  assert.equal((await app.inject({url: '/auth/callback?code=falso&state=falso'})).statusCode, 400);
  const login = await app.inject({url: '/auth/login'}); assert.equal(login.statusCode, 302);
  // PAR (David, 2026-12-09): el navegador solo ve client_id y un request_uri de un solo uso; regreso, estado, nonce y PKCE
  // viajaron de servidor a servidor y quedan guardados en el intento.
  const url = new URL(login.headers.location);
  assert.deepEqual([...url.searchParams.keys()].sort(), ['client_id', 'request_uri']);
  assert.match(url.searchParams.get('request_uri'), /^urn:ietf:params:oauth:request_uri:/);
  const cookie = login.headers['set-cookie'].split(';')[0];
  const intento = (await owner.query('SELECT state, nonce, verifier FROM oidc_attempts WHERE token_hash=$1', [digest(cookie.split('=')[1])])).rows[0];
  assert.ok(intento.state && intento.nonce); assert.match(intento.verifier, /^[A-Za-z0-9_-]{43,128}$/, 'verificador PKCE (RFC 7636)');
  assert.equal((await app.inject({url: '/auth/callback?code=falso&state=alterado', headers: {cookie}})).statusCode, 400);
  assert.equal((await app.inject({url: '/auth/callback?code=falso&state=' + intento.state, headers: {cookie}})).statusCode, 400);
});

// O-3: el callback rechazado sigue siendo 400 y sin sesión; en una navegación se presenta la página de recuperación
// (fija, sin valores del intento, acción explícita a /auth/login) y fuera de navegación se conserva el JSON.
test('OIDC callback rechazado: página de recuperación en navegación, JSON fuera de ella, sin sesión ni reutilización', async () => {
  const nav = {accept: 'text/html,application/xhtml+xml', 'sec-fetch-mode': 'navigate'};
  const sessions = async () => (await owner.query('SELECT count(*)::int n FROM sessions')).rows[0].n; const antes = await sessions();
  const json = await app.inject({url: '/auth/callback?code=falso-json&state=falso-json'});
  assert.deepEqual([json.statusCode, json.json().code], [400, 'OIDC_INVALIDO']);
  const page = async r => {
    assert.equal(r.statusCode, 400); assert.match(r.headers['content-type'], /^text\/html/);
    assert.match(r.headers['content-security-policy'], /default-src 'none'/); assert.equal(r.headers['cache-control'], 'no-store');
    assert.ok(r.body.includes('<a href="/auth/login">Iniciar sesión de nuevo</a>')); assert.ok(!/<script|http-equiv="refresh"/i.test(r.body), 'sin redirección automática');
    for (const f of ['falso-nav', 'alterado-nav', 'code=', 'state=', 'OIDC_INVALIDO']) assert.ok(!r.body.includes(f), `sin «${f}»`);
    assert.ok(!String(r.headers['set-cookie'] || '').includes('innovatech_session='), 'no se emite sesión');
  };
  await page(await app.inject({url: '/auth/callback?code=falso-nav&state=falso-nav', headers: nav}));
  const login = await app.inject({url: '/auth/login'}); const cookie = login.headers['set-cookie'].split(';')[0];
  const {state} = (await owner.query('SELECT state FROM oidc_attempts WHERE token_hash=$1', [digest(cookie.split('=')[1])])).rows[0];
  await page(await app.inject({url: '/auth/callback?code=falso-nav&state=alterado-nav', headers: {...nav, cookie}}));
  // El intento quedó consumido por el callback fallido: el mismo navegador con el estado correcto también se rechaza.
  await page(await app.inject({url: `/auth/callback?code=falso-nav&state=${state}`, headers: {...nav, cookie}}));
  assert.equal(await sessions(), antes, 'ningún callback rechazado crea sesión');
});

test('contrato 2 obligatorio: sin contract_version o sin contexto se rechaza; la clave de otro comando no se reproduce', async () => {
  const antes = await counts();
  // Alta sin cliente (cuerpo anterior, sin contract_version): retirada.
  const {contract_version, customer_id, context_id, ...v1} = body; void contract_version; void customer_id; void context_id;
  const sinContrato = await send(randomUUID(), v1);
  assert.deepEqual([sinContrato.statusCode, sinContrato.json().code], [400, 'CONTRATO_CLIENTE_REQUERIDO']);
  // Rutas de captura sin el contexto elegido.
  for (const url of ['/api/v1/orders', '/api/v1/alta/solicitantes', '/api/v1/alta/catalogo', `/api/v1/operations/${randomUUID()}`]) {
    const r = await leer(url, S.recepcion, {contexto: null});
    assert.deepEqual([r.statusCode, r.json().code], [400, 'CONTEXTO_REQUERIDO'], url);
  }
  assert.deepEqual(await counts(), antes, 'ningún rechazo escribe');
  // Recepción registra un dentista (otro comando) y reutiliza su clave para un alta: no se interpreta como alta.
  const alta = await http.post(S.recepcion, '/api/v1/dentistas/doctores', {nombre: `Dr. Clave ajena ${TAG}`, clinicas: []});
  assert.equal(alta.status, 201, JSON.stringify(alta.body));
  const reutilizada = await send(alta.key);
  assert.deepEqual([reutilizada.statusCode, reutilizada.json().code], [409, 'OPERACION_REUTILIZADA']);
  const acuse = await leer(`/api/v1/operations/${alta.key}`);
  assert.deepEqual([acuse.statusCode, acuse.json().code], [409, 'OPERACION_REUTILIZADA']);
  assert.equal((await owner.query('SELECT count(*)::int AS n FROM orders')).rows[0].n, antes.orders, 'sin orden nueva');
});

test('dato real (R-59): un concepto sin la marca de ensayo se ofrece en el catálogo y se captura', async t => {
  // Aún no hay comando de catálogo (guardarConcepto, propuesto en la SPEC): el concepto lo crea el propietario, como la carga del
  // catálogo del laboratorio, sin la marca synthetic. Antes, el esquema lo rechazaba (CHECK(synthetic)) y la captura lo ocultaba.
  const id = randomUUID(), c = await owner.connect();
  try {
    await c.query('BEGIN');
    await c.query("INSERT INTO catalog_items(laboratory_id,id,category) VALUES($1,$2,'removible')", [lab, id]);
    await c.query("INSERT INTO catalog_item_versions(laboratory_id,item_id,version,display_name,unit,details_schema_version) VALUES($1,$2,1,$3,'pieza','sin-detalles-v1')",
      [lab, id, `Concepto real ${TAG}`]);
    await c.query('COMMIT');
  } catch (e) {await c.query('ROLLBACK'); throw e;} finally {c.release();}
  // La versión capturada es histórica e inmutable. Al terminar, publicar una versión 2 deshabilitada y mover solo el puntero vigente.
  t.after(async () => {
    const c = await owner.connect();
    try {
      await c.query('BEGIN');
      const version = await c.query(`INSERT INTO catalog_item_versions(laboratory_id,item_id,version,display_name,unit,details_schema_version,synthetic,enabled)
        SELECT laboratory_id,item_id,2,display_name,unit,details_schema_version,synthetic,false
        FROM catalog_item_versions WHERE laboratory_id=$1 AND item_id=$2 AND version=1`, [lab, id]);
      assert.equal(version.rowCount, 1, 'se conserva la versión histórica y nace la inactiva');
      const pointer = await c.query('UPDATE catalog_items SET current_version=2 WHERE laboratory_id=$1 AND id=$2 AND current_version=1', [lab, id]);
      assert.equal(pointer.rowCount, 1, 'la versión vigente pasa a la inactiva');
      await c.query('COMMIT');
    } catch (e) {await c.query('ROLLBACK'); throw e;} finally {c.release();}
  });
  assert.equal((await owner.query('SELECT synthetic FROM catalog_item_versions WHERE laboratory_id=$1 AND item_id=$2', [lab, id])).rows[0].synthetic, false);
  const item = JSON.parse((await leer('/api/v1/alta/catalogo')).body).items.find(i => i.catalog_item_id === id);
  assert.ok(item, 'el catálogo de captura ofrece el concepto real');
  const r = await send(randomUUID(), {...body, works: [{client_work_key: randomUUID(), category: 'removible', catalog_item_id: id, catalog_item_version: '1',
    quantity: '1', unit: 'pieza', details_schema_version: 'sin-detalles-v1', details: {}}]});
  assert.equal(r.statusCode, 201, r.body);
  const asignacion = (await owner.query(`SELECT a.reason FROM work_assignments a JOIN works w ON (w.laboratory_id,w.id)=(a.laboratory_id,a.work_id)
    WHERE w.laboratory_id=$1 AND w.order_id=$2`, [lab, r.json().order_id])).rows;
  assert.deepEqual(asignacion, [{reason: 'RUTA_OPERATIVA_PENDIENTE'}]);
  // Decisión 35 (David, 2026-10-21; CA-178): la demanda nace al aprobar, no al crear.
  const enviada = () => owner.query("SELECT content FROM business_events WHERE laboratory_id=$1 AND order_id=$2 AND type='orden_enviada'", [lab, r.json().order_id]);
  assert.equal((await enviada()).rowCount, 0, 'el alta heredada ya no emite orden_enviada');
});

test('decisión 35 (CA-178): la aprobación del tablero emite orden_enviada una vez, con la demanda y sin marca sintética', async () => {
  const r = await send(randomUUID());
  assert.equal(r.statusCode, 201, r.body);
  const orderId = r.json().order_id;
  const enviada = async () => (await owner.query("SELECT content,actor_id FROM business_events WHERE laboratory_id=$1 AND order_id=$2 AND type='orden_enviada'", [lab, orderId])).rows;
  assert.deepEqual(await enviada(), [], 'sin evento al crear');
  await aprobarOrden(http, S.coordinador, orderId);
  const eventos = await enviada();
  assert.equal(eventos.length, 1, 'la aprobación emite orden_enviada una sola vez');
  const works = (await owner.query('SELECT id FROM works WHERE laboratory_id=$1 AND order_id=$2 ORDER BY position', [lab, orderId])).rows.map(x => x.id);
  const {content} = eventos[0];
  assert.equal('synthetic' in content, false, 'el evento no se marca como sintético');
  assert.deepEqual(content.work_ids, works);
  assert.deepEqual(content.demand.map(d => d.work_id), works, 'la demanda se congela por trabajo al aprobar');
  assert.equal(content.contract_version, '2');
  assert.equal(eventos[0].actor_id, USERS.coordinador, 'la emite quien aprueba');
  assert.ok(content.warehouse_id, 'con el almacén predeterminado');
});

test('sin almacén predeterminado la aprobación se rechaza (409) y no deja evento; el alta ya no lo pide (decisión 35); el predeterminado es una marca de la base', async () => {
  const principal = (await owner.query('SELECT id FROM warehouses WHERE laboratory_id=$1 AND is_default', [lab])).rows;
  assert.equal(principal.length, 1, 'la semilla marca un almacén predeterminado');
  // Aún no hay comando para cambiar el predeterminado: el propietario retira la marca y la repone al terminar.
  await owner.query('UPDATE warehouses SET is_default=false WHERE laboratory_id=$1 AND id=$2', [lab, principal[0].id]);
  try {
    const r = await send(randomUUID());
    assert.equal(r.statusCode, 201, r.body);
    const orderId = r.json().order_id;
    const d = (await http.get(S.coordinador, `/api/v1/tablero/ordenes/${orderId}`)).body;
    const q = (await http.get(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/cotizacion`)).body;
    const a = await http.post(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/aprobacion`, {expected_revision: d.revision, priority: 'normal',
      committed_due_date: q.suggested_committed_due_date, incorporar: false});
    assert.deepEqual([a.status, a.body.code], [409, 'ALMACEN_PREDETERMINADO_AUSENTE']);
    const fila = (await owner.query(`SELECT oa.review_status,(SELECT count(*)::int FROM business_events e WHERE e.laboratory_id=oa.laboratory_id AND e.order_id=oa.order_id
      AND e.type='orden_enviada') AS eventos FROM order_admin oa WHERE oa.laboratory_id=$1 AND oa.order_id=$2`, [lab, orderId])).rows[0];
    assert.deepEqual(fila, {review_status: 'en_revision', eventos: 0}, 'ni aprobada ni con evento');
  } finally {
    await owner.query('UPDATE warehouses SET is_default=true WHERE laboratory_id=$1 AND id=$2', [lab, principal[0].id]);
  }
  await assert.rejects(owner.query('INSERT INTO warehouses(laboratory_id,id,code,display_name,is_default) VALUES($1,$2,$3,$4,true)',
    [lab, randomUUID(), `OTRO-${TAG}`, 'Otro predeterminado']), e => e.code === '23505', 'uno solo por laboratorio');
});

test('creación no exige lectura/revisión, tres trabajos atómicos y consulta tras reiniciar API', async () => {
  // En erp la lectura de una orden v2 la da el contexto (orders.read) y ningún comando retira una concesión de contexto; lo que
  // sí se retira con un comando real es «ordenes.leer» del rol de Recepción (definirRol). Sin él, el alta v2 se confirma igual;
  // la lectura sin contexto es 400 CONTEXTO_REQUERIDO (el contrato 2 siempre exige elegir el contexto de captura).
  const rol = await rolPorEtiqueta('Atención a clientes');
  assert.ok(rol.permisos.includes('ordenes.leer'));
  await definirRol(rol, rol.permisos.filter(p => p !== 'ordenes.leer'));
  let id;
  try {
    const result = await send(randomUUID()); assert.equal(result.statusCode, 201, result.body);
    id = result.json().order_id;
    const sinContexto = await leer('/api/v1/orders/' + id, S.recepcion, {contexto: null});
    assert.deepEqual([sinContexto.statusCode, sinContexto.json().code], [400, 'CONTEXTO_REQUERIDO']);
  } finally {
    await definirRol(await rolPorEtiqueta('Atención a clientes'), rol.permisos);
  }
  await reiniciar();
  const read = await leer('/api/v1/orders/' + id); assert.equal(read.statusCode, 200, read.body);
  assert.equal(read.json().works.length, 3); assert.equal(read.json().header.requesting_dentist_id, body.header.requesting_dentist_id);
  assert.equal(read.json().captured_by, USERS.recepcion); assert.ok(read.json().works.every(w => w.execution === null));
});

test('fallo intermedio revierte cabecera/trabajos/evento/acuse; misma clave permite reintentar', async () => {
  const antes = await counts(), key = randomUUID(); armado = true;
  const failed = await send(key); armado = false; assert.equal(failed.statusCode, 503);
  assert.deepEqual(await counts(), antes);
  assert.equal((await leer('/api/v1/operations/' + key)).statusCode, 202);
  assert.equal((await send(key)).statusCode, 201);
});

test('solicitudes concurrentes misma clave confirman una sola orden; payload diferente rechaza', async () => {
  const antes = await counts(), key = randomUUID();
  const responses = await Promise.all(Array.from({length: 8}, () => send(key)));
  for (const r of responses) assert.equal(r.statusCode, 201, r.body);
  assert.equal(new Set(responses.map(r => r.json().order_id)).size, 1);
  const now = await counts(); assert.equal(now.orders - antes.orders, 1); assert.equal(now.works - antes.works, 3);
  assert.equal((await send(key, {...body, header: {...body.header, patient_reference: 'OTRO SINTÉTICO'}})).statusCode, 409);
  const recovered = await leer('/api/v1/operations/' + key);
  assert.deepEqual(recovered.json().result, responses[0].json());
});

test('rechazo terminal no escribe negocio y su reintento devuelve mismo rechazo', async () => {
  const antes = await counts(), key = randomUUID(), invalid = structuredClone(body); invalid.works[1].category = 'fija';
  if (body.works[1].category === 'fija') invalid.works[1].category = 'implante';
  const result = await send(key, invalid); assert.equal(result.statusCode, 422, result.body);
  const now = await counts(); assert.equal(now.orders, antes.orders); assert.equal(now.works, antes.works); assert.equal(now.operations, antes.operations + 1);
  assert.deepEqual((await send(key, invalid)).json(), result.json());
});

test('identidades manipuladas, fecha inválida, permisos revocados y replay están protegidos', async () => {
  // La autoridad del alta v2 es el contexto más la relación cliente–dentista. Sin comando que retire una concesión de contexto,
  // la revocación es la de la relación: un dentista propio de la prueba (guardarDentista) vinculado a CLN-001 al que se le
  // retira el vínculo con vincularDentista y se le repone.
  const propio = {...body, header: {...body.header, requesting_dentist_id: await nuevoDentista(`Dentista alta ${TAG} · SINTÉTICO`, [ALTA.customerId])}};
  const id = randomUUID(); assert.equal((await send(id, propio)).statusCode, 201);
  assert.equal((await send(randomUUID(), {...propio, captured_by: USERS.recepcion})).statusCode, 400);
  assert.equal((await send(randomUUID(), {...propio, header: {...propio.header, requested_due_date: '2026-02-30'}})).statusCode, 400);
  await vincular(ALTA.customerId, propio.header.requesting_dentist_id, false);
  try {
    assert.equal((await send(id, propio)).statusCode, 403);
    assert.equal((await leer('/api/v1/operations/' + id)).statusCode, 403);
  } finally {
    await vincular(ALTA.customerId, propio.header.requesting_dentist_id, true);
  }
  // Control: con el vínculo repuesto, el mismo reintento vuelve a autorizarse (el 403 lo causó la revocación).
  assert.equal((await send(id, propio)).statusCode, 201);
  // Usuario suspendido con el comando real cambiarEstadoUsuario (que además revoca sus sesiones): ni la sesión anterior ni una
  // sesión nueva sirven. Al reactivarlo, la prueba continúa con una sesión nueva.
  await estadoUsuario(USERS.recepcion, false);
  try {
    const nueva = await sesion('recepcion');
    assert.equal((await app.inject({url: '/api/v1/session', headers: cabeceras(nueva)})).statusCode, 401);
    assert.equal((await app.inject({url: '/api/v1/session', headers: cabeceras(S.recepcion)})).statusCode, 401);
  } finally {
    await estadoUsuario(USERS.recepcion, true);
  }
  S.recepcion = await sesion('recepcion');
});

test('runtime no puede modificar permisos/historia; FK y orden vacía se rechazan', async () => {
  const runtime = poolRuntime(config);
  try {
    await assert.rejects(runtime.query('UPDATE users SET active=false WHERE id=$1', [USERS.recepcion]), /runtime cannot edit/);
    await assert.rejects(runtime.query('DELETE FROM user_grants WHERE user_id=$1', [USERS.recepcion]), /permission denied/);
    await assert.rejects(runtime.query("UPDATE order_header_versions SET patient_reference='alterado'"), /permission denied/);
    await assert.rejects(runtime.query('INSERT INTO orders(laboratory_id,id,captured_by,submitted_by) VALUES($1,$2,$3,$3)', [lab, randomUUID(), USERS.recepcion]));
  } finally {await runtime.end();}
});

test('orden y acuse sobreviven a terminar un proceso backend y arrancar otro', async () => {
  const key = randomUUID(), created = await send(key); assert.equal(created.statusCode, 201);
  const id = created.json().order_id;
  // El proceso hijo solo hereda lo que se le pasa: el perfil y la base de PRUEBA del arnés (ERP_*), nunca la base de trabajo.
  const env = {APP_ENV: process.env.APP_ENV};
  for (const k of ['ERP_DB_NAME', 'ERP_DB_PORT', 'ERP_OIDC_PORT', 'ERP_API_PORT', 'ERP_WEB_PORT']) if (process.env[k]) env[k] = process.env[k];
  assert.equal(env.ERP_DB_NAME, config.db.database);
  async function start() {
    const source = `import {createApp} from ${JSON.stringify(new URL('../src/app.js', import.meta.url).href)};
      import {cargarConfig} from ${JSON.stringify(new URL('../src/config.js', import.meta.url).href)};
      const config=cargarConfig();const app=await createApp(config);await app.listen({host:'127.0.0.1',port:0});
      console.log(app.server.address().port+' '+config.db.database);
      process.on('SIGTERM',async()=>{await app.close();process.exit(0)});`;
    const child = spawn(process.execPath, ['--input-type=module', '-e', source], {env, stdio: ['ignore', 'pipe', 'pipe']});
    let errors = ''; child.stderr.on('data', b => {errors += b;});
    const [port, database] = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => {child.kill(); reject(new Error('Backend start timeout ' + errors));}, 15000);
      child.stdout.once('data', b => {clearTimeout(timer); resolve(String(b).trim().split(' '));});
      child.once('exit', code => {clearTimeout(timer); if (code) reject(new Error(errors));});
    });
    assert.equal(database, config.db.database, 'el proceso hijo usa la base de prueba');
    return {child, port: Number(port)};
  }
  for (let i = 0; i < 2; i++) {
    const {child, port} = await start();
    try {
      const detalle = await fetch(`http://127.0.0.1:${port}/api/v1/orders/${id}`, {headers: cabeceras(S.recepcion)});
      assert.equal(detalle.status, 200); assert.equal((await detalle.json()).works.length, 3);
      const operation = await fetch(`http://127.0.0.1:${port}/api/v1/operations/${key}`, {headers: cabeceras(S.recepcion)});
      assert.deepEqual((await operation.json()).result, created.json());
    } finally {const exit = once(child, 'exit'); child.kill('SIGTERM'); await exit;}
  }
});

// ── clinical-read.test.js (O-2) ────────────────────────────────────────────────────────────────────────────────────────
test('O2-1 positivos: independent_dentist lee exactamente lo persistido (revisión vigente, campos aprobados)', async () => {
  // clinic_dentist: la semilla erp no tiene ese contexto (ver O2-D).
  await assertAuthorized(S.dA, fx.A.context_id, fx.OI.id, 'independent_dentist');
});
test('O2-2 la relación, no el capturista: la orden capturada por Recepción para el dentista A es legible por A', async () => {
  // «Otro usuario con su propio contexto para el mismo dentista y cliente»: la semilla erp no lo tiene (ver O2-D).
  await assertAuthorized(S.dA, fx.A.context_id, fx.OR.id, 'dentista solicitante de una orden capturada por recepción');
});
test('O2-3 otro dentista: sin datos dentales de la orden ajena; sí de la propia', async () => {
  // «Otro dentista de la MISMA clínica»: la semilla erp no tiene contextos clinic_dentist (ver O2-D); aquí el otro dentista es
  // B con su propia cuenta independiente.
  await assertDenied(S.dB, fx.B.context_id, fx.OI.id, 404, 'dentista B sobre orden de A');
  await assertAuthorized(S.dB, fx.B.context_id, fx.OB.id, 'dentista B sobre su propia orden');
});
test('O2-4 mismo dentista en otro cliente/contexto: sin datos de la orden ajena', async () => {
  await assertDenied(S.dA, fx.A.context_id, fx.OC.id, 404, 'contexto independiente sobre orden de clínica');
});
test('O2-5 independent_dentist del mismo cliente con solicitante distinto: lectura operativa sí, dental nunca', async () => {
  await assertNotAuthorized(S.dA, fx.A.context_id, fx.OX.id, 'cuenta de A sobre orden de su cliente con otro solicitante');
});
test('O2-6 contexto ajeno, sin contexto y revocaciones: rechazo y sin datos dentales', async () => {
  await assertDenied(S.dB, fx.A.context_id, fx.OI.id, 403, 'contexto de otro usuario');
  // Sin contexto: el contrato 2 exige elegir el contexto de captura (400 CONTEXTO_REQUERIDO), sin revelar la orden ni datos dentales.
  await assertDenied(S.dA, null, fx.OI.id, 400, 'sin contexto');
  // Escenario propio de revocaciones: cada una se aplica, se comprueba y se restaura antes de la siguiente.
  const o = await createOrder(S.dA, fx.A.context_id, fx.A.customer_id, DA); await assertAuthorized(S.dA, fx.A.context_id, o.id, 'antes de revocar');
  await vincular(fx.A.customer_id, DA, false);
  try {await assertDenied(S.dA, fx.A.context_id, o.id, 403, 'relación cliente–dentista inactiva');} finally {await vincular(fx.A.customer_id, DA, true);}
  await assertAuthorized(S.dA, fx.A.context_id, o.id, 'restaurado tras relación cliente–dentista inactiva');
  await estadoUsuario(fx.A.user_id, false);
  try {
    await assertDenied(await sesion(fx.A.user_id), fx.A.context_id, o.id, 401, 'usuario inactivo');
    await assertDenied(S.dA, fx.A.context_id, o.id, 401, 'usuario inactivo (sesión revocada al suspender)');
  } finally {await estadoUsuario(fx.A.user_id, true);}
  S.dA = await sesion(fx.A.user_id);
  await assertAuthorized(S.dA, fx.A.context_id, o.id, 'restaurado tras usuario inactivo');
  // Sesiones: filas creadas por la propia prueba (sesion()).
  const token = digest(S.dA.token);
  await owner.query('UPDATE sessions SET revoked=true WHERE laboratory_id=$1 AND token_hash=$2', [lab, token]);
  try {await assertDenied(S.dA, fx.A.context_id, o.id, 401, 'sesión revocada');} finally {await owner.query('UPDATE sessions SET revoked=false WHERE laboratory_id=$1 AND token_hash=$2', [lab, token]);}
  await assertAuthorized(S.dA, fx.A.context_id, o.id, 'restaurado tras sesión revocada');
  const exp = (await owner.query('SELECT expires_at FROM sessions WHERE token_hash=$1', [token])).rows[0].expires_at;
  await owner.query("UPDATE sessions SET expires_at=now()-interval '1 second' WHERE token_hash=$1", [token]);
  try {await assertDenied(S.dA, fx.A.context_id, o.id, 401, 'sesión vencida');} finally {await owner.query('UPDATE sessions SET expires_at=$2 WHERE token_hash=$1', [token, exp]);}
  // Punto 1 de CAPTURA-DECISIONES-CIERRE (David, 2026-10-21): la inactividad ya no corta la sesión.
  await owner.query("UPDATE sessions SET last_seen_at=now()-interval '31 minutes' WHERE token_hash=$1", [token]);
  await assertAuthorized(S.dA, fx.A.context_id, o.id, 'sesión inactiva más de 30 minutos sigue vigente');
  await owner.query('UPDATE sessions SET last_seen_at=now() WHERE token_hash=$1', [token]);
  // Sin comando real ni datos propios con qué hacerlo (no portados aquí; su decisión pura está en O2-D): contexto sin
  // orders.read, contexto inactivo, cliente inactivo, dentista inactivo y orders.read retirado.
});
test('O2-7 recepción que capturó y personal del laboratorio: sin lectura dental', async () => {
  await assertNotAuthorized(S.recepcion, fx.recIA, fx.OR.id, 'recepción que capturó la orden');
  await assertNotAuthorized(S.recepcion, fx.recIA, fx.OI.id, 'recepción del cliente');
  // Administrador de clínica, técnico con la orden asignada y lab_admin con la orden en alcance: sin contexto sembrado (O2-D).
  // El lab_admin sembrado no tiene órdenes en alcance: ni siquiera la parte operativa, y nunca datos dentales.
  await assertDenied(S.admin, fx.adminCtx, fx.OI.id, 404, 'lab_admin sin la orden en alcance');
});
test('O2-8 presencia true/false/null y material indicado/vacío: respuesta idéntica a PostgreSQL, sin completar', async () => {
  const r = await assertAuthorized(S.dA, fx.A.context_id, fx.OI.id, 'valores');
  const pos = dentalWorks(r.json())[0].details.positions;
  assert.deepEqual(pos.map(p => [p.tooth, p.absent, p.material]), [[14, false, 'Cerámica demo'], [15, true, 'Resina demo'], [16, null, '']]);
  const db = (await owner.query(`SELECT v.details->'positions' p FROM works w JOIN work_versions v ON (v.laboratory_id,v.work_id,v.work_revision)=(w.laboratory_id,w.id,w.work_revision)
    WHERE w.laboratory_id=$1 AND w.order_id=$2 AND w.position=1`, [lab, fx.OI.id])).rows[0].p;
  assert.deepEqual(db.map(p => [p.tooth, p.absent, p.material]), [[14, false, 'Cerámica demo'], [15, true, 'Resina demo'], [16, null, '']]);
});
test('O2-9 JSON dental inválido o con campos desconocidos en la revisión vigente: unavailable, sin filtración; la revisión vigente manda', async () => {
  // Revisión 2 escrita por el propietario sobre trabajos de órdenes que la propia prueba creó.
  const addRevision = async (order, details) => {
    const w = (await owner.query('SELECT w.id,v.* FROM works w JOIN work_versions v ON (v.laboratory_id,v.work_id,v.work_revision)=(w.laboratory_id,w.id,w.work_revision) WHERE w.laboratory_id=$1 AND w.order_id=$2 AND w.position=1', [lab, order])).rows[0];
    const c = await owner.connect();
    try {
      await c.query('BEGIN');
      await c.query(`INSERT INTO work_versions(laboratory_id,work_id,work_revision,catalog_item_id,catalog_item_version,description,quantity,unit,instructions,details_schema_version,details)
        VALUES($1,$2,2,$3,$4,$5,$6,$7,$8,$9,$10)`, [lab, w.id, w.catalog_item_id, w.catalog_item_version, w.description, w.quantity, w.unit, w.instructions, w.details_schema_version, details]);
      await c.query('UPDATE works SET work_revision=2 WHERE laboratory_id=$1 AND id=$2', [lab, w.id]); await c.query('COMMIT');
    } catch (e) {await c.query('ROLLBACK'); throw e;} finally {c.release();}
  };
  const invalid = [['campo desconocido en posición', {...DETAILS, positions: [{...POSITIONS[0], nota: 'MARCA-O2 clínica libre'}]}],
    ['campo desconocido raíz', {...DETAILS, observaciones: 'MARCA-O2 texto'}],
    ['estructura inválida', {variant: 'bridge', arch: 'upper', positions: 'MARCA-O2'}],
    ['variante distinta del esquema', {...DETAILS, variant: 'mixed'}]];
  for (const [name, details] of invalid) {
    const o = await createOrder(S.dA, fx.A.context_id, fx.A.customer_id, DA); await addRevision(o.id, details);
    const r = await detail(S.dA, fx.A.context_id, o.id); assert.equal(r.status, 200, r.body);
    const w = dentalWorks(r.json()); assert.deepEqual(w.map(x => [x.clinical_details_status, 'details' in x]), [['unavailable', false]], name);
    noDental(r.body, name);
  }
  // Revisión 2 válida: se lee la vigente (work_revision 2), no la 1.
  const o = await createOrder(S.dA, fx.A.context_id, fx.A.customer_id, DA); const changed = {...DETAILS, positions: [{...POSITIONS[0], material: 'Resina demo'}]};
  await addRevision(o.id, changed);
  const r = await assertAuthorized(S.dA, fx.A.context_id, o.id, 'revisión vigente 2');
  assert.deepEqual(dentalWorks(r.json()).map(w => [w.work_revision, w.details.positions[0].material]), [['2', 'Resina demo']]);
});
test('O2-10 listado, acuse, replay y recuperación: sin contenido dental', async () => {
  const o = fx.OI;
  noDental(o.receipt.body, 'acuse');
  const replay = res(await app.inject({method: 'POST', url: '/api/v1/orders', headers: cabeceras(S.dA, {'idempotency-key': o.key}, {contexto: o.ctx}), payload: o.payload}));
  assert.equal(replay.status, 201, replay.body); assert.deepEqual(replay.json(), o.receipt.json()); noDental(replay.body, 'replay');
  const op = res(await app.inject({url: `/api/v1/operations/${o.key}`, headers: cabeceras(S.dA, {}, {contexto: o.ctx})}));
  assert.equal(op.status, 200, op.body); assert.equal(op.json().result.order_id, o.id); noDental(op.body, 'recuperación');
  const list = res(await app.inject({url: '/api/v1/orders', headers: cabeceras(S.dA, {}, {contexto: o.ctx})}));
  assert.equal(list.status, 200, list.body); assert.ok(list.json().items.some(i => i.operational?.order_id === o.id || i.order_id === o.id), 'la orden aparece en el listado');
  noDental(list.body, 'listado');
});
test('O2-D decisión clínica de los contextos que la semilla erp no tiene (de O2-1, O2-2, O2-3, O2-4, O2-6 y O2-7), sobre la orden real', async () => {
  // Misma decisión que aplica GET /api/v1/orders/:id tras resolver el contexto (requireCustomerRead y authorizeClinicalDetails),
  // con la orden de clínica persistida (cliente, tipo y dentista solicitante leídos de PostgreSQL) y contextos construidos en
  // memoria: no se escribe ninguna concesión.
  const row = (await owner.query(`SELECT o.id,o.laboratory_id,o.customer_id,c.kind AS customer_kind,h.requesting_dentist_id FROM orders o
    JOIN customers c ON (c.laboratory_id,c.id)=(o.laboratory_id,o.customer_id)
    JOIN order_header_versions h ON (h.laboratory_id,h.order_id,h.header_revision)=(o.laboratory_id,o.id,o.header_revision) WHERE o.laboratory_id=$1 AND o.id=$2`, [lab, fx.OC.id])).rows[0];
  assert.deepEqual([row.customer_id, row.customer_kind, row.requesting_dentist_id], [ALTA.customerId, 'clinic', fx.DC]);
  const order = {...row, header: {requesting_dentist_id: row.requesting_dentist_id}};
  const otraClinica = (await owner.query("SELECT customer_id FROM customer_profiles WHERE laboratory_id=$1 AND code='CLN-002'", [lab])).rows[0].customer_id;
  const contexto = props => {
    const id = randomUUID();
    return resolveOrderContext({active: true, user_id: props.user ?? randomUUID(), laboratory_id: lab,
      contexts: [{id, active: true, customer_id: null, dentist_id: null, order_ids: [], permissions: ['orders.create', 'orders.read'], ...props}]}, id);
  };
  const lectura = context => {
    try {
      const model = requireCustomerRead({context}, order);
      return {status: 200, dental: authorizeClinicalDetails(context, model).allowed};
    } catch (e) {return {status: e.status};}
  };
  const clinica = {customer_id: ALTA.customerId};
  assert.deepEqual(lectura(contexto({kind: 'clinic_dentist', ...clinica, dentist_id: fx.DC})), {status: 200, dental: true}, 'O2-1 clinic_dentist');
  assert.deepEqual(lectura(contexto({kind: 'clinic_dentist', ...clinica, dentist_id: fx.DC, user: randomUUID()})), {status: 200, dental: true}, 'O2-2 otro usuario, mismo dentista y clínica');
  assert.deepEqual(lectura(contexto({kind: 'clinic_dentist', ...clinica, dentist_id: DB})), {status: 404}, 'O2-3 otro dentista de la misma clínica');
  assert.deepEqual(lectura(contexto({kind: 'clinic_dentist', customer_id: otraClinica, dentist_id: fx.DC})), {status: 404}, 'O2-4 mismo dentista, otra clínica');
  assert.deepEqual(lectura(contexto({kind: 'clinic_dentist', ...clinica, dentist_id: fx.DC, permissions: ['orders.create']})), {status: 403}, 'O2-6 sin orders.read');
  assert.equal(contexto({kind: 'clinic_dentist', ...clinica, dentist_id: fx.DC, active: false}), null, 'O2-6 contexto inactivo: no se resuelve');
  assert.deepEqual(lectura(contexto({kind: 'clinic_admin', ...clinica, permissions: ['orders.read', 'orders.economy.read']})), {status: 200, dental: false}, 'O2-7 administrador de clínica');
  assert.deepEqual(lectura(contexto({kind: 'technician', permissions: ['orders.read'], order_ids: [fx.OC.id]})), {status: 200, dental: false}, 'O2-7 técnico con la orden asignada');
  assert.deepEqual(lectura(contexto({kind: 'lab_admin', permissions: ['orders.read'], order_ids: [fx.OC.id]})), {status: 200, dental: false}, 'O2-7 lab_admin con la orden en alcance');
});
