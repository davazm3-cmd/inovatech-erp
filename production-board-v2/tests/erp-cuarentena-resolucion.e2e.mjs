// Resolución de eventos en cuarentena desde la interfaz del perfil erp (/inventario/cuarentena/:eventId, contrato 2 de
// components/cuarentena/resolucion.js): preparar, revisar y autorizar; respuesta perdida y recuperación por clave; cierre
// de intención; concurrencia entre dos usuarios; rechazos asociados (D2); acceso retirado y sesión cerrada.
// Reescritura para el perfil erp de las pruebas heredadas de los perfiles h021/h022 (que se retiran):
//   · tests/cuarentena-resolucion-browser.test.mjs (incremento III-B, B01–B19) → R01–R17;
//   · tests/cuarentena-oidc-browser.test.mjs (incremento V, V01–V09; V05 está en erp-cuarentena.e2e.mjs) → dentro de R01–R17;
//   · tests/cuarentena-d2-browser.test.mjs (deuda D2, K1–K3) → K1 (en R04), K2 y K3.
// El contrato 1 de resoluciones está retirado (decisión del dueño): no se prueba. El cierre de intención usa su propio
// cuerpo contract_version '1' (vigente; resolutions.js).
// Inicio de sesión REAL en Keycloak (usuarios sintéticos del realm erp); verificación en la base con el pool del dueño.
// Cuarentena real: variante crítica SIN receta (registro de catálogo creado por el dueño: no hay alta de variantes por API),
// orden dada de alta por Recepción por la API (alta v2) con la sesión de su navegador y el DESPACHADOR DE LA API DEL ARNÉS
// (consumidor real, 5 intentos, espera 2^n·10 s). Solo se intercepta TRANSPORTE (retener, abortar o descartar respuestas
// reales); nunca se fabrica un resultado. Las barreras de concurrencia son bloqueos reales de fila verificados en
// pg_stat_activity. Los permisos se dan y quitan con los comandos reales de Configuración (rol sembrado «Almacén», que
// tiene inventario.resolver). Única fila escrita por el dueño fuera del catálogo: el rechazo HISTÓRICO anterior a D2 de K2
// (formato que el servidor actual ya no produce, como apps/api/test-erp/nucleo-resoluciones.test.js D2-G).
// MODIFICA datos: solo contra una base de PRUEBA, con el arnés aislado:
//   node dev/erp/entorno-prueba.mjs --caso e2e_cuar --web 3027 --api 3127 -- node --test --test-concurrency=1 tests/erp-cuarentena-resolucion.e2e.mjs
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID, createHash} from 'node:crypto';
import pg from 'pg';
import {chromium} from 'playwright';
import {demandSnapshot} from '../apps/api/src/inventory.js';
import {almacenPredeterminado} from '../apps/api/src/almacen.js';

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
const PASSWORD = 'Sintetico-local-123!';
const db = new pg.Pool({host: '127.0.0.1', port: Number(env.ERP_DB_PORT || 55441), database: DB, user: 'innovatech_owner', password: 'innovatech_local_owner', max: 8});
const q = async (sql, params = []) => (await db.query(sql, params)).rows;
// Decisión 35 (David, 2026-10-21): la alta de la orden ya no emite `orden_enviada` (la demanda nace al aprobar). Estas pruebas parten
// del estado previo (demanda emitida al capturar): se registra el evento con la misma forma y la demanda congelada que emitía la ruta
// heredada, como emitirDemandaLegada de apps/api/test-erp/helpers.js.
async function emitirDemandaLegada(orderId, operationId, actorId) {
  const [o] = await q('SELECT laboratory_id,customer_id,capture_context_id AS context_id FROM orders WHERE id=$1', [orderId]);
  const cfg = {labId: o.laboratory_id};
  const ws = await q(`SELECT w.id,v.catalog_item_id,v.catalog_item_version::text AS catalog_item_version,v.quantity::text AS quantity,v.work_revision::text AS work_revision,
    (SELECT i.category FROM catalog_items i WHERE i.laboratory_id=w.laboratory_id AND i.id=v.catalog_item_id) AS category
    FROM works w JOIN work_versions v ON (v.laboratory_id,v.work_id,v.work_revision)=(w.laboratory_id,w.id,w.work_revision)
    WHERE w.laboratory_id=$1 AND w.order_id=$2 AND w.retired_at IS NULL ORDER BY w.position`, [o.laboratory_id, orderId]);
  const demand = await demandSnapshot(db, cfg, ws.map(w => ({client_work_key: randomUUID(), work_id: w.id, work_revision: w.work_revision, category: w.category,
    catalog_item_id: w.catalog_item_id, catalog_item_version: w.catalog_item_version, quantity: w.quantity})));
  const id = randomUUID();
  await db.query("INSERT INTO business_events(laboratory_id,id,order_id,actor_id,operation_id,type,revision,schema_version,content) VALUES($1,$2,$3,$4,$5,'orden_enviada',1,'2',$6)",
    [o.laboratory_id, id, orderId, actorId, operationId, {work_ids: ws.map(w => w.id), demand, warehouse_id: await almacenPredeterminado(db, cfg, {requerido: true}),
      contract_version: '2', customer_id: o.customer_id, context_id: o.context_id}]);
  return id;
}
const TAG = randomUUID().slice(0, 6).toUpperCase();
const U = {admin: 'a0000000-0000-4000-8000-000000000001', almacen: 'a0000000-0000-4000-8000-000000000005', logistica: 'a0000000-0000-4000-8000-000000000006',
  recepcion: 'a0000000-0000-4000-8000-000000000009'};
const US = `'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'`;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async (fn, what, ms = 20000, every = 25) => {
  const end = Date.now() + ms;
  for (;;) {const v = await fn(); if (v) return v; if (Date.now() > end) throw new Error('tiempo agotado: ' + what); await sleep(every);}
};
const settle = page => page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
let browser, L;
const contexts = [];
const report = {};

// ── Sesiones ────────────────────────────────────────────────────────────────────────────────────────────────────────
// Inicio de sesión real en Keycloak en una página ya abierta. Con la sesión SSO del MISMO usuario viva (cierre solo local),
// Keycloak (prompt=login) pide reautenticarse con el usuario fijo: se comprueba quién es y solo se escribe la contraseña.
async function entrar(page, usuario) {
  await page.goto(`${BASE}/`);
  await page.getByRole('button', {name: 'Iniciar sesión'}).click();
  await page.waitForURL(u => new URL(u).port === OIDC_PORT);
  await page.locator('#password').waitFor();
  if (await page.locator('#username').isEditable().catch(() => false)) await page.fill('#username', usuario);
  else {
    const shown = await page.evaluate(() => [...document.querySelectorAll('input')].filter(i => i.type !== 'password').map(i => i.value));
    assert.ok(shown.includes(usuario) || (await page.locator('body').innerText()).includes(usuario), `reautenticación del mismo usuario (${usuario})`);
  }
  await page.fill('#password', PASSWORD);
  await page.click('#kc-login');
  await page.waitForURL(u => u.toString().startsWith(BASE));
  await page.waitForSelector('[data-testid="aviso-entorno"]', {timeout: 30000});
  return (await page.evaluate(async () => (await fetch('/api/v1/session')).json())).user_id;
}
async function login(usuario) {
  const context = await browser.newContext({viewport: {width: 1500, height: 950}, locale: 'es-MX'});
  contexts.push(context);
  const page = await context.newPage();
  page.setDefaultTimeout(20000);
  const errores = [];
  page.on('pageerror', e => errores.push(String(e)));
  const id = await entrar(page, usuario);
  return {usuario, context, page, errores, id};
}
// Cierre completo desde el menú de cuenta del tablero: sesión local y sesión de Keycloak (para entrar con otro usuario).
async function salir(page) {
  await page.goto(`${BASE}/`);
  await page.getByRole('button', {name: 'Cuenta'}).click();
  await page.getByRole('menuitem', {name: 'Cerrar sesión'}).click();
  await page.waitForURL(u => new URL(u).port === OIDC_PORT, {timeout: 15000});
  await page.locator('#kc-logout').click();
  await page.waitForURL(u => u.toString().startsWith(BASE), {timeout: 15000});
  await page.getByRole('button', {name: 'Iniciar sesión'}).waitFor({timeout: 15000});
}
// Cierre SOLO de la sesión local (POST /auth/logout, el mismo endpoint del tablero), sin tocar Keycloak.
const cerrarSesionLocal = page => page.evaluate(async () => {
  const s = await (await fetch('/api/v1/session')).json();
  return (await fetch('/auth/logout', {method: 'POST', headers: {'X-CSRF-Token': s.csrf_token}})).status;
});
const comando = (page, path, body, {key = randomUUID(), headers = {}} = {}) => page.evaluate(async ({path, body, key, headers}) => {
  const s = await (await fetch('/api/v1/session')).json().catch(() => ({}));
  const r = await fetch(`/api/v1${path}`, {method: 'POST', headers: {'Content-Type': 'application/json', 'X-CSRF-Token': s.csrf_token ?? '', 'Idempotency-Key': key, ...headers},
    body: typeof body === 'string' ? body : JSON.stringify(body)});
  return {status: r.status, body: await r.json().catch(() => null), key};
}, {path, body, key, headers});
const lectura = (page, path) => page.evaluate(async path => {const r = await fetch(`/api/v1${path}`); return {status: r.status, body: await r.json().catch(() => null)};}, path);

// ── Datos de prueba ─────────────────────────────────────────────────────────────────────────────────────────────────
async function varianteSinReceta(nombre) {
  const id = randomUUID();
  const c = await db.connect();
  try {
    await c.query('BEGIN');
    await c.query("INSERT INTO catalog_items(laboratory_id,id,category) VALUES($1,$2,'removible')", [L, id]);
    await c.query(`INSERT INTO catalog_item_versions(laboratory_id,item_id,version,display_name,unit,details_schema_version,synthetic)
      VALUES($1,$2,1,$3,'pieza_sintetica','sin-detalles-v1',true)`, [L, id, nombre]);
    await c.query('COMMIT');
  } catch (e) {await c.query('ROLLBACK'); throw e;} finally {c.release();}
  return {id, version: '1', category: 'removible', unit: 'pieza_sintetica'};
}
async function articulo(alm, code) {
  const r = await comando(alm.page, '/inventario/articulos', {code, name: `Material e2e resolución ${TAG} · SINTÉTICO`, unit: 'g'});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return {id: r.body.sku_id, code, unit: 'g'};
}
let alta = null;
async function capturar(rec, trabajos, paciente) {
  if (!alta) {
    const [ctx] = await q(`SELECT oc.id AS context_id,cp.customer_id FROM order_contexts oc JOIN customer_profiles cp ON cp.laboratory_id=oc.laboratory_id
      WHERE oc.laboratory_id=$1 AND oc.user_id=$2 AND oc.kind='lab_staff' AND oc.capture_duty='reception' AND cp.code='CLN-001'`, [L, U.recepcion]);
    const [d] = await q('SELECT dentist_id FROM customer_dentists WHERE laboratory_id=$1 AND customer_id=$2 AND active ORDER BY dentist_id LIMIT 1', [L, ctx.customer_id]);
    alta = {...ctx, dentist: d.dentist_id};
  }
  const works = trabajos.map(t => ({client_work_key: randomUUID(), category: t.category, catalog_item_id: t.id, catalog_item_version: t.version, quantity: t.quantity ?? '1',
    unit: t.unit, details_schema_version: 'sin-detalles-v1', details: {}}));
  const r = await comando(rec.page, '/orders', {contract_version: '2', customer_id: alta.customer_id, context_id: alta.context_id,
    header: {patient_reference: `${paciente} · e2e resolución ${TAG} · SINTÉTICO`, requesting_dentist_id: alta.dentist}, works}, {headers: {'X-Order-Context': alta.context_id}});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  await emitirDemandaLegada(r.body.order_id, r.body.operation_id, U.recepcion);
  const [ev] = await q("SELECT id,order_id,content FROM business_events WHERE laboratory_id=$1 AND order_id=$2 AND type='orden_enviada'", [L, r.body.order_id]);
  const critico = ev.content.demand.findIndex(d => d.category === 'removible' && !d.lines.length);
  return {orderId: r.body.order_id, id: ev.id, content: ev.content, works: ev.content.demand.map(d => d.work_id), critico, ordinal: critico + 1};
}
async function aprobar(adm, orderId) {
  const d = await lectura(adm.page, `/tablero/ordenes/${orderId}`);
  const cot = await lectura(adm.page, `/tablero/ordenes/${orderId}/cotizacion`);
  const r = await comando(adm.page, `/tablero/ordenes/${orderId}/aprobacion`, {expected_revision: d.body.revision, priority: 'normal',
    committed_due_date: cot.body.suggested_committed_due_date, manual_amount: '100.00', manual_reason: `e2e resolución ${TAG}: variante de prueba sin precio de lista`});
  assert.equal(r.status, 200, JSON.stringify(r.body));
}
const evento = async id => (await q(`SELECT attempt_count,quarantined_at,next_attempt_at,published_at,last_error,selected_resolution_version,content,
  public.event_state_token(laboratory_id,id,published_at,quarantined_at,next_attempt_at,attempt_count,selected_resolution_version,last_error) AS token
  FROM business_events WHERE laboratory_id=$1 AND id=$2`, [L, id]))[0];
const tokenOf = async id => (await evento(id)).token;
async function esperarCuarentena(ids, ms = 480000, codigo = /^DEMANDA_CRITICA_VACIA: /) {
  const t0 = Date.now();
  let aviso = t0;
  for (;;) {
    const rows = await q('SELECT id,quarantined_at IS NOT NULL AS q,published_at IS NOT NULL AS p,attempt_count,last_error FROM business_events WHERE laboratory_id=$1 AND id=ANY($2::uuid[])', [L, ids]);
    assert.deepEqual(rows.filter(r => r.p).map(r => r.id), [], 'ningún evento se publica en este tramo');
    const faltan = rows.filter(r => !r.q).length;
    if (!faltan) {
      for (const r of rows) {assert.equal(r.attempt_count, 5, `intentos de ${r.id}`); assert.match(r.last_error, codigo);}
      return Math.round((Date.now() - t0) / 1000);
    }
    if (Date.now() - t0 > ms) throw new Error(`tiempo agotado: ${faltan} de ${ids.length} eventos sin cuarentena`);
    if (Date.now() - aviso > 60000) {console.log(`[espera] ${faltan} de ${ids.length} eventos aún sin cuarentena (${Math.round((Date.now() - t0) / 1000)} s)`); aviso = Date.now();}
    await sleep(1000);
  }
}
const dbx = {
  resolutions: async id => q('SELECT version,authorized_by,authorized_demand,reason FROM event_resolutions WHERE laboratory_id=$1 AND event_id=$2 ORDER BY version', [L, id]),
  audits: async id => q('SELECT actor_id,operation_id,new_selected_version FROM resume_audit WHERE laboratory_id=$1 AND event_id=$2 ORDER BY created_at', [L, id]),
  auditsExact: async id => q(`SELECT actor_id,operation_id,reason,previous_selected_version,new_selected_version,previous_attempt_count,previous_last_error,
    to_char(previous_quarantined_at AT TIME ZONE 'UTC',${US}) previous_quarantined_at,to_char(previous_next_attempt_at AT TIME ZONE 'UTC',${US}) previous_next_attempt_at
    FROM resume_audit WHERE laboratory_id=$1 AND event_id=$2`, [L, id]),
  exact: async id => (await q(`SELECT attempt_count,last_error,to_char(quarantined_at AT TIME ZONE 'UTC',${US}) quarantined_at,
    to_char(next_attempt_at AT TIME ZONE 'UTC',${US}) next_attempt_at,selected_resolution_version,to_char(published_at AT TIME ZONE 'UTC',${US}) published_at
    FROM business_events WHERE laboratory_id=$1 AND id=$2`, [L, id]))[0],
  selected: async id => (await q('SELECT selected_resolution_version AS v,published_at IS NOT NULL AS published FROM business_events WHERE laboratory_id=$1 AND id=$2', [L, id]))[0],
  op: async (actor, key) => (await q('SELECT status,http_status,result FROM operations WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3', [L, actor, key]))[0] ?? null,
  opsFor: async (actor, eventId) => q("SELECT operation_id,status FROM operations WHERE laboratory_id=$1 AND actor_id=$2 AND command='autorizarYReanudar' AND result->>'event_id'=$3",
    [L, actor, eventId]),
  opsCount: async actor => (await q("SELECT count(*)::int AS n FROM operations WHERE laboratory_id=$1 AND actor_id=$2 AND command='autorizarYReanudar'", [L, actor]))[0].n,
  closures: async key => q('SELECT actor_id,event_id,reason FROM resolucion_intent_closures WHERE laboratory_id=$1 AND operation_id=$2', [L, key]),
  reservations: async id => q(`SELECT r.id,r.sku_id,r.work_id,r.quantity::text AS q,r.status FROM stock_reservations r JOIN works w ON (w.laboratory_id,w.id)=(r.laboratory_id,r.work_id)
    WHERE r.laboratory_id=$1 AND r.source_event_id=$2 ORDER BY w.position,r.sku_id,r.id`, [L, id]),
  deliveries: async id => q('SELECT outcome FROM event_deliveries WHERE laboratory_id=$1 AND event_id=$2', [L, id]),
  membership: async user => (await q(`SELECT count(*)::int AS n FROM user_roles ur JOIN roles r ON (r.laboratory_id,r.id)=(ur.laboratory_id,ur.role_id)
    WHERE ur.laboratory_id=$1 AND ur.user_id=$2 AND r.label='Almacén'`, [L, user]))[0].n,
};

// ── Interfaz ────────────────────────────────────────────────────────────────────────────────────────────────────────
const panel = page => page.getByRole('region', {name: 'Resolución de demanda', exact: true});
const phase = page => panel(page).locator('[data-flow-phase]').getAttribute('data-flow-phase');
// Diagnóstico: al agotar el tiempo se informa la última fase observada y cuántas referencias locales hay.
async function waitPhase(page, p, ms = 20000) {
  let last = null;
  try {await until(async () => (last = await phase(page).catch(() => null)) === p, `fase ${p}`, ms);} catch (e) {
    const n = await page.evaluate(() => Object.keys(localStorage).filter(k => k.includes(':resolucion:')).length).catch(() => '?');
    throw new Error(`${e.message}; última fase observada: ${last}; referencias locales: ${n}`);
  }
}
async function openEvent(page, id) {
  await page.goto(`${BASE}/inventario/cuarentena/${id}`);
  await page.getByRole('article', {name: `Evento ${id}`}).waitFor();
}
let S = [];
async function prepare(page, {sku = S[0], quantity = '2.5000', reason = `motivo e2e ${TAG}`, ordinal = 1} = {}) {
  await panel(page).getByRole('button', {name: 'Preparar resolución', exact: true}).click();
  const draft = page.getByRole('group', {name: 'Borrador de resolución'});
  await draft.waitFor();
  assert.equal(await draft.getByRole('checkbox', {name: `Incluir trabajo ${ordinal}`, exact: true}).isChecked(), true, 'el trabajo que requiere cobertura viene incluido');
  await draft.getByLabel('Buscar SKU', {exact: true}).fill(sku.code);
  await draft.getByRole('button', {name: 'Buscar', exact: true}).click();
  await draft.getByRole('button', {name: `Añadir ${sku.code}`, exact: true}).click();
  await draft.getByLabel(`Cantidad de ${sku.code} en trabajo ${ordinal}`, {exact: true}).fill(quantity);
  await draft.getByLabel('Motivo de la resolución', {exact: true}).fill(reason);
  await draft.getByRole('button', {name: 'Revisar resolución', exact: true}).click();
  await page.getByRole('group', {name: 'Resumen de la resolución'}).waitFor();
}
const authorizeButton = page => panel(page).getByRole('button', {name: 'Autorizar resolución', exact: true});
const refs = page => page.evaluate(() => Object.keys(localStorage).filter(k => k.includes(':resolucion:')).map(k => JSON.parse(localStorage.getItem(k))));
const refsOf = async (page, eventId) => (await refs(page)).filter(r => r.event_id === eventId);
const remember = (page, actor, eventId, key) => page.evaluate(([a, ev, k]) => localStorage.setItem(`innovatech.local-order-operation:resolucion:${a}:${ev}`,
  JSON.stringify({actor_id: a, event_id: ev, command: 'autorizarYReanudar', operation_id: k, created_at: new Date().toISOString()})), [actor, eventId, key]);
const logs = new WeakMap();
// Registro por página: POST de autorización (clave y cuerpo), cierres y consultas de la intención propia.
function watch(page) {
  if (logs.has(page)) return logs.get(page);
  const log = {posts: [], closes: [], consults: []};
  page.on('request', r => {
    const u = new URL(r.url());
    if (r.method() === 'POST' && u.pathname === '/api/v1/inventario/resoluciones') log.posts.push({key: r.headers()['idempotency-key'], body: r.postData()});
    if (r.method() === 'POST' && u.pathname.endsWith('/cerrar')) log.closes.push(u.pathname.split('/').at(-2));
    if (r.method() === 'GET' && u.pathname.startsWith('/api/v1/inventario/resoluciones/operaciones/')) log.consults.push(u.pathname.split('/').at(-1));
  });
  logs.set(page, log);
  return log;
}
async function intercept(page, pattern, fn) {await page.route(pattern, fn); return () => page.unroute(pattern, fn).catch(() => {});}
async function closeFromUi(page, reason) {
  await panel(page).getByRole('button', {name: 'Cerrar intención…'}).click();
  await panel(page).getByLabel('Motivo del cierre', {exact: true}).fill(reason);
  await panel(page).getByRole('button', {name: 'Confirmar cierre de la intención'}).click();
}
const abortPost = page => intercept(page, '**/api/v1/inventario/resoluciones', route => route.abort('failed'));   // nunca llega al servidor
const demanda = (ev, sku, quantity = '1') => [{work_id: ev.works[ev.critico], lines: [{sku_id: sku.id, quantity, unit: sku.unit}]}];
async function apiAuthorize(who, ev, sku = S[24], {key} = {}) {
  const r = await comando(who.page, '/inventario/resoluciones', {contract_version: '2', event_id: ev.id, expected_state_token: await tokenOf(ev.id),
    authorized_demand: demanda(ev, sku), reason: `autorización de fixture e2e ${TAG}`}, {key});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r;
}
// Sesiones del runtime de ESTA base esperando un bloqueo (barreras de concurrencia).
const lockWaiters = async () => q(`SELECT pid,pg_blocking_pids(pid) AS by,query FROM pg_stat_activity WHERE datname=current_database() AND wait_event_type='Lock'
  AND cardinality(pg_blocking_pids(pid))>0`);
const grant = async (miembro, user = U.logistica) => {
  const r = await comando(admCmd.page, `/configuracion/usuarios/${user}/roles`, {role_id: rolAlmacen, miembro});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(await dbx.membership(user), miembro ? 1 : 0);
};

// ── Preparación ─────────────────────────────────────────────────────────────────────────────────────────────────────
let adm, admCmd, alm, rec, log, rolAlmacen, resina;
const R = {};
let SX12, SX16;
before(async () => {
  browser = await chromium.launch();
  [{laboratory_id: L}] = await q('SELECT laboratory_id FROM users WHERE id=$1', [U.admin]);
  [adm, admCmd, alm, rec] = [await login('admin-lab'), await login('admin-lab'), await login('almacen'), await login('recepcion')];
  for (const [w, u] of [[adm, 'admin'], [alm, 'almacen'], [rec, 'recepcion']]) assert.equal(w.id, U[u], `sesión OIDC de ${w.usuario}`);
  log = watch(adm.page);
  [{id: rolAlmacen}] = await q("SELECT id FROM roles WHERE laboratory_id=$1 AND label='Almacén'", [L]);
  [resina] = await q("SELECT id,unit FROM skus WHERE laboratory_id=$1 AND code='SKU-RESINA'", [L]);
  for (let i = 0; i < 25; i++) S.push(await articulo(alm, `SKU-CR-${TAG}-${String(i).padStart(2, '0')}`));
  SX12 = await articulo(alm, `SKU-CRX-${TAG}-12`);
  SX16 = await articulo(alm, `SKU-CRX-${TAG}-16`);
  const vCrit = await varianteSinReceta(`Prótesis sin receta · e2e resolución ${TAG} · SINTÉTICA`);
  const [fija] = await q(`SELECT i.id,i.category,i.current_version::text AS version,v.unit FROM catalog_items i
    JOIN catalog_item_versions v ON (v.laboratory_id,v.item_id,v.version)=(i.laboratory_id,i.id,i.current_version) WHERE i.laboratory_id=$1 AND v.display_name='fija · EJEMPLO SINTÉTICO'`, [L]);
  for (const k of ['r01', 'r02', 'r03', 'r04', 'r05a', 'r05b', 'r06', 'r07', 'r08', 'r09', 'r10a', 'r10b', 'r12', 'r13', 'r16']) R[k] = await capturar(rec, [vCrit], `Paciente ${k}`);
  R.r17 = await capturar(rec, [vCrit, fija], 'Paciente demanda mixta');
  for (const k of ['r11', 'r15']) R[k] = await capturar(rec, [...Array.from({length: 54}, () => fija), vCrit], `Paciente ${k} de 55 trabajos`);
  for (const e of Object.values(R)) assert.deepEqual([e.content.demand[e.critico].lines, e.content.demand[e.critico].warnings], [[], ['empty_recipe_detected']]);
  assert.deepEqual([R.r11.ordinal, R.r17.ordinal, R.r01.ordinal], [55, 1, 1]);
  await aprobar(admCmd, R.r01.orderId);
  await aprobar(admCmd, R.r17.orderId);
  console.log('fixtures', JSON.stringify({tag: TAG, eventos: Object.keys(R).length}));
});
after(async () => {
  if (admCmd && await dbx.membership(U.logistica).catch(() => 0)) await grant(false).catch(() => {});
  await Promise.all(contexts.map(c => c.close().catch(() => {})));
  await browser?.close();
  console.log('resolucion', JSON.stringify(report));
  await db.end();
});

// ── D2 sin cuarentena: rechazo histórico y rechazo de otro evento (corren mientras el despachador hace sus intentos) ──
async function publicados(n) {
  return q(`SELECT id,content->'demand'->0->>'work_id' AS work_id FROM business_events WHERE laboratory_id=$1 AND type='orden_enviada' AND published_at IS NOT NULL
    AND jsonb_typeof(content->'demand')='array' AND jsonb_array_length(content->'demand')>0 ORDER BY sequence LIMIT $2`, [L, n]);
}
test('K2 · rechazo histórico sin evento (formato anterior a D2): no verificable; resultado y huella intactos', {timeout: 60000}, async () => {
  const [ev] = await publicados(1);
  const key = randomUUID();
  const body = {contract_version: '2', event_id: ev.id, authorized_demand: [{work_id: ev.work_id, lines: []}], reason: 'histórico K2'};
  await q(`INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash,status,http_status,result) VALUES($1,$2,$3,'autorizarYReanudar',$4,'rejected',422,$5)`,
    [L, U.admin, key, createHash('sha256').update(JSON.stringify(body)).digest('hex'), {code: 'RESOLUCION_INCONSISTENTE', message: 'RESOLUCION_INCONSISTENTE: histórico', operation_id: key}]);
  const before = await dbx.op(U.admin, key);
  const page = adm.page;
  await openEvent(page, ev.id);
  await remember(page, U.admin, ev.id, key);
  await page.reload();
  await page.getByRole('article', {name: `Evento ${ev.id}`}).waitFor();
  await panel(page).locator('[data-outcome="rechazada"]').waitFor();
  assert.equal(await panel(page).locator('[data-association]').getAttribute('data-association'), 'no_verificable');
  const text = await panel(page).innerText();
  assert.ok(text.includes('Rechazo histórico: su asociación con un evento no pudo verificarse; no se atribuye a este evento.'));
  assert.ok(!text.includes('Rechazo asociado'));
  assert.deepEqual(await dbx.op(U.admin, key), before, 'la consulta no reescribe el resultado almacenado');
  assert.deepEqual(adm.errores, []);
});

test('K3 · resultado de la clave asociado a OTRO evento: no se atribuye al evento abierto ni se continúa en silencio', {timeout: 60000}, async () => {
  const [a, b] = await publicados(2);
  const key = randomUUID();
  const r = await comando(adm.page, '/inventario/resoluciones', {contract_version: '2', event_id: b.id, expected_state_token: await tokenOf(b.id),
    authorized_demand: [{work_id: b.work_id, lines: [{sku_id: resina.id, quantity: '1', unit: resina.unit}]}], reason: 'rechazo real para B'}, {key});
  assert.deepEqual([r.status, r.body.code], [409, 'EVENTO_PUBLICADO']);
  assert.equal((await dbx.op(U.admin, key)).result.event_id, b.id, 'el rechazo persistido conserva el evento solicitado');
  const page = adm.page;
  await openEvent(page, a.id);
  await remember(page, U.admin, a.id, key);
  await page.reload();
  await page.getByRole('article', {name: `Evento ${a.id}`}).waitFor();
  await panel(page).locator('[data-outcome="rechazada"]').waitFor();
  assert.equal(await panel(page).locator('[data-association]').getAttribute('data-association'), 'otro_evento');
  const text = await panel(page).innerText();
  assert.ok(text.includes(`corresponde a otro evento (${b.id}); no pertenece al evento abierto`));
  assert.ok(!text.includes('Rechazo asociado al evento solicitado'));
  await panel(page).getByRole('button', {name: 'Entendido: preparar una intención nueva para este evento'}).waitFor();
  assert.equal(await panel(page).getByRole('button', {name: 'Preparar otra intención', exact: true}).count(), 0, 'sin continuación silenciosa');
  assert.deepEqual(adm.errores, []);
});

test('espera · el despachador de la API lleva los eventos a cuarentena con 5 intentos reales', {timeout: 600000}, async () => {
  const s = await esperarCuarentena(Object.values(R).map(e => e.id));
  console.log(`[espera] ${Object.keys(R).length} eventos en cuarentena tras ${s} s más`);
});

// ── C8 (preparación): reanudar con una versión que deja de ser válida antes del procesamiento ────────────────────────
// Almacén autoriza por la API con el artículo SX16; justo después (antes de que el despachador tome el evento) Almacén
// desactiva SX16 con el comando real. Orden garantizado con bloqueos reales: un primer bloqueo retiene el evento, la
// autorización espera tras él y una segunda conexión espera tras la autorización; al liberar el primero, la autorización
// confirma y la segunda conexión toma el evento (el despachador usa SKIP LOCKED y lo salta) mientras se desactiva SX16.
// El despachador falla después con RESOLUCION_INCONSISTENTE y, tras 5 intentos reales, el evento vuelve a cuarentena
// con la versión 1 seleccionada (se verifica en la última prueba).
test('C8 (preparación) · autorización confirmada y artículo desactivado antes del procesamiento (barreras de bloqueo reales)', {timeout: 90000}, async () => {
  const ev = R.r16;
  const holder = await db.connect(), second = await db.connect();
  let holderOpen = false, secondOpen = false;
  try {
    await holder.query('BEGIN'); holderOpen = true;
    await holder.query('SELECT 1 FROM business_events WHERE laboratory_id=$1 AND id=$2 FOR UPDATE', [L, ev.id]);
    const hp = (await holder.query('SELECT pg_backend_pid() AS p')).rows[0].p;
    const post = apiAuthorize(alm, ev, SX16);
    const authPid = await until(async () => (await lockWaiters()).find(w => w.by.includes(hp) && w.query.includes('authorize_and_resume_v2'))?.pid, 'autorización esperando el evento');
    await second.query('BEGIN'); secondOpen = true;
    const sp = (await second.query('SELECT pg_backend_pid() AS p')).rows[0].p;
    const lock2 = second.query('SELECT 1 FROM business_events WHERE laboratory_id=$1 AND id=$2 FOR UPDATE', [L, ev.id]);
    await until(async () => (await lockWaiters()).some(w => w.pid === sp), 'segunda conexión en espera tras la autorización');
    await holder.query('ROLLBACK'); holderOpen = false;
    const r = await post;
    report.C8 = {autorizacion: r.status, autorizacion_pid: authPid};
    await lock2;
    assert.equal((await evento(ev.id)).published_at, null);
    const off = await comando(alm.page, `/inventario/articulos/${SX16.id}/estado`, {expected_revision: '1', active: false, reason: `e2e resolución ${TAG}: artículo retirado tras autorizar`});
    assert.equal(off.status, 200, JSON.stringify(off.body));
  } finally {
    if (holderOpen) await holder.query('ROLLBACK').catch(() => {});
    if (secondOpen) await second.query('ROLLBACK').catch(() => {});
    holder.release(); second.release();
  }
  assert.deepEqual(await dbx.selected(ev.id), {v: 1, published: false});
  R.r16.preparado = Date.now();
});

// ── Preparar, revisar, autorizar y procesamiento posterior ──────────────────────────────────────────────────────────
test('R01 (B01, B02, V01) · preparar, revisar y autorizar: cuerpo exacto, una resolución, auditoría con el estado previo exacto; procesamiento por el despachador, reservas, versiones y auditoría en pantalla; reproducción con la misma clave', {timeout: 120000}, async () => {
  const ev = R.r01, page = adm.page;
  const token = await tokenOf(ev.id), pre = await dbx.exact(ev.id), original = structuredClone((await evento(ev.id)).content);
  assert.deepEqual([pre.attempt_count, pre.selected_resolution_version, pre.next_attempt_at, pre.published_at], [5, null, null, null]);
  await openEvent(page, ev.id);
  await prepare(page, {quantity: '2.5000', reason: 'motivo R01'});
  await authorizeButton(page).click();
  await waitPhase(page, 'confirmada');
  assert.equal(await panel(page).getByRole('status').filter({hasText: 'Resolución autorizada'}).first().innerText(), 'Resolución autorizada (versión 1); consulte el estado de procesamiento.');
  const post = log.posts.at(-1), body = JSON.parse(post.body);
  assert.deepEqual(body, {contract_version: '2', event_id: ev.id, expected_state_token: token, authorized_demand: [{work_id: ev.works[0], lines: [{sku_id: S[0].id, quantity: '2.5000', unit: 'g'}]}], reason: 'motivo R01'});
  const res = await dbx.resolutions(ev.id);
  assert.deepEqual(res.map(r => [r.version, r.authorized_by, r.reason]), [[1, U.admin, 'motivo R01']]);
  assert.deepEqual(res[0].authorized_demand, body.authorized_demand);
  assert.deepEqual(await dbx.auditsExact(ev.id), [{actor_id: U.admin, operation_id: post.key, reason: 'motivo R01', previous_selected_version: null, new_selected_version: 1,
    previous_attempt_count: pre.attempt_count, previous_last_error: pre.last_error, previous_quarantined_at: pre.quarantined_at, previous_next_attempt_at: null}], 'estado previo exacto en la auditoría');
  assert.deepEqual((await dbx.op(U.admin, post.key)).result.previous, {selected_resolution_version: null, attempt_count: 5, last_error: pre.last_error,
    quarantined_at: pre.quarantined_at, next_attempt_at: null}, 'estado previo exacto en operations.result');
  assert.deepEqual(await refsOf(page, ev.id), [], 'referencia olvidada tras resultado definitivo');
  // Autorizar ≠ procesar: sin estado de procesamiento hasta una lectura posterior; el despachador de la API reserva después.
  assert.equal(await panel(page).locator('[data-processing]').count(), 0);
  await until(async () => {
    await panel(page).getByRole('button', {name: 'Actualizar estado del evento'}).click();
    await sleep(700);
    return (await panel(page).locator('[data-processing]').getAttribute('data-processing').catch(() => null)) === 'procesado';
  }, 'procesado tras el despachador', 40000, 300);
  assert.ok((await panel(page).innerText()).includes('Resolución autorizada (versión 1)'), 'la autorización se distingue del procesamiento');
  const [delivery] = await dbx.deliveries(ev.id);
  assert.equal(delivery.outcome.resolution_version, 1, 'se consumió exactamente la versión autorizada');
  const rs = await dbx.reservations(ev.id);
  assert.deepEqual(rs.map(r => [r.sku_id, r.work_id, r.q]), [[S[0].id, ev.works[0], '2.5000']]);
  await page.getByRole('button', {name: 'Consultar reservas'}).click();
  const reservas = page.getByRole('region', {name: 'Reservas del evento'});
  await reservas.locator(`tr[data-reservation-id="${rs[0].id}"]`).waitFor();
  assert.equal(await reservas.locator('td[data-field="quantity"]').innerText(), '2.5000');
  const versions = page.getByRole('region', {name: 'Versiones de resolución'});
  await versions.getByRole('button', {name: 'Consultar versiones'}).click();
  assert.match(await versions.locator('tr[data-version="1"]').innerText(), /^1\s+Sí/);
  const audit = page.getByRole('region', {name: 'Auditoría de reanudaciones'});
  await audit.getByRole('button', {name: 'Consultar auditoría'}).click();
  assert.match(await audit.locator('tr[data-audit-id]').innerText(), /Autorización[\s\S]*motivo R01/);
  assert.deepEqual((await evento(ev.id)).content, original, 'snapshot original intacto');
  // V01-B7: misma clave y mismo cuerpo con la sesión OIDC tras el procesamiento: mismo recibo y ninguna fila nueva.
  const snap = [(await dbx.resolutions(ev.id)).length, (await dbx.audits(ev.id)).length, rs.map(r => r.id), (await dbx.opsFor(U.admin, ev.id)).length];
  const replay = await comando(page, '/inventario/resoluciones', post.body, {key: post.key});
  assert.equal(replay.status, 200);
  const stored = (await lectura(page, `/inventario/resoluciones/operaciones/${post.key}`)).body;
  assert.deepEqual(replay.body, stored.receipt, 'mismo recibo');
  assert.deepEqual([(await dbx.resolutions(ev.id)).length, (await dbx.audits(ev.id)).length, (await dbx.reservations(ev.id)).map(r => r.id), (await dbx.opsFor(U.admin, ev.id)).length], snap);
  report.R01 = {clave: post.key, version: 1, reserva: rs[0].id};
  assert.deepEqual(adm.errores, []);
});

test('R02 (B03) · doble activación: una intención, una petición, una autorización', {timeout: 60000}, async () => {
  const ev = R.r02, page = adm.page;
  await openEvent(page, ev.id);
  await prepare(page);
  const before = log.posts.length, held = [];
  const release = await intercept(page, '**/api/v1/inventario/resoluciones', async route => {const r = await route.fetch(); await new Promise(open => held.push(open)); await route.fulfill({response: r});});
  try {
    await authorizeButton(page).evaluate(b => {b.click(); b.click();});
    await until(() => held.length === 1, 'POST retenido'); await settle(page);
    assert.equal(log.posts.length - before, 1, 'una sola petición');
    held.forEach(o => o());
    await waitPhase(page, 'confirmada');
  } finally {held.forEach(o => o()); await release();}
  assert.equal((await dbx.resolutions(ev.id)).length, 1);
  assert.equal((await dbx.audits(ev.id)).length, 1);
  assert.equal((await dbx.opsFor(U.admin, ev.id)).length, 1, 'una sola operación del actor para el evento');
});

test('R03 (B04, V09) · dos usuarios (Administración y Almacén) autorizan con el mismo token y una barrera real: uno confirma; el otro ESTADO_CAMBIADO, conserva el borrador y no reenvía', {timeout: 90000}, async () => {
  const ev = R.r03, token = await tokenOf(ev.id);
  const pa = adm.page, pb = alm.page, la = watch(pa), lb = watch(pb);
  await openEvent(pa, ev.id); await prepare(pa, {reason: 'R03 Administración'});
  await openEvent(pb, ev.id); await prepare(pb, {sku: S[1], quantity: '2.0000', reason: 'R03 Almacén'});
  const [a0, b0] = [la.posts.length, lb.posts.length];
  const holder = await db.connect();
  try {
    await holder.query('BEGIN');
    await holder.query('SELECT 1 FROM business_events WHERE laboratory_id=$1 AND id=$2 FOR UPDATE', [L, ev.id]);
    const hp = (await holder.query('SELECT pg_backend_pid() AS p')).rows[0].p;
    await authorizeButton(pa).click(); await authorizeButton(pb).click();
    await until(async () => {
      const r = (await lockWaiters()).filter(x => x.query.includes('authorize_and_resume_v2'));
      const direct = r.filter(x => x.by.includes(hp)), chained = r.filter(x => !x.by.includes(hp) && direct.some(d => x.by.includes(d.pid)));
      return direct.length >= 1 && direct.length + chained.length === 2;
    }, 'dos autorizaciones en espera tras la barrera');
  } finally {await holder.query('ROLLBACK'); holder.release();}
  await until(async () => {
    const x = await phase(pa).catch(() => null), y = await phase(pb).catch(() => null);
    return ['confirmada', 'rechazada'].includes(x) && ['confirmada', 'rechazada'].includes(y) && x !== y;
  }, 'resultados finales distintos');
  const sides = [[pa, U.admin, la, a0], [pb, U.almacen, lb, b0]];
  const win = (await phase(pa)) === 'confirmada' ? sides[0] : sides[1], lose = win === sides[0] ? sides[1] : sides[0];
  assert.ok((await panel(win[0]).innerText()).includes('Resolución autorizada (versión 1); consulte el estado de procesamiento.'));
  assert.equal(await panel(lose[0]).locator('[data-rejection-code]').getAttribute('data-rejection-code'), 'ESTADO_CAMBIADO');
  assert.ok((await panel(lose[0]).innerText()).includes('El borrador se conserva para revisarlo; actualice el evento antes de preparar una intención nueva.'));
  assert.equal(JSON.parse(lose[2].posts.at(-1).body).expected_state_token, token, 'el perdedor envió el token con el que preparó');
  assert.deepEqual((await dbx.resolutions(ev.id)).map(r => [r.version, r.authorized_by]), [[1, win[1]]]);
  assert.equal((await dbx.audits(ev.id)).length, 1);
  const lost = await dbx.op(lose[1], lose[2].posts.at(-1).key);
  assert.deepEqual([lost.status, lost.result.code], ['rejected', 'ESTADO_CAMBIADO']);
  // El perdedor conserva el borrador; con el estado actual el evento ya no admite resolución y nada se reenvía.
  await panel(lose[0]).getByRole('button', {name: 'Preparar otra intención'}).click();
  await panel(lose[0]).getByRole('button', {name: 'Revisar borrador con el estado actual'}).waitFor();
  assert.equal(lose[2].posts.length - lose[3], 1, 'sin reenvío automático');
  await lose[0].getByRole('button', {name: 'Actualizar evento'}).click();
  await lose[0].getByRole('article', {name: `Evento ${ev.id}`}).waitFor();
  await until(async () => panel(lose[0]).getByRole('button', {name: 'Revisar borrador con el estado actual'}).isDisabled(), 'el borrador no se reactiva');
  assert.equal(lose[2].posts.length - lose[3], 1);
  report.R03 = {ganador: win[1], perdedor: lose[1]};
  assert.deepEqual([...adm.errores, ...alm.errores], []);
});

test('R04 (B05, K1) · el evento se procesa antes del envío: EVENTO_PUBLICADO asociado al evento abierto, sin autorización adicional', {timeout: 90000}, async () => {
  const ev = R.r04, page = adm.page;
  await openEvent(page, ev.id);
  await prepare(page);
  await apiAuthorize(alm, ev);
  await until(async () => (await evento(ev.id)).published_at, 'el despachador procesa el evento reanudado', 30000, 250);
  const before = log.posts.length;
  await authorizeButton(page).click();
  await waitPhase(page, 'rechazada');
  assert.equal(log.posts.length - before, 1);
  const out = panel(page).locator('[data-outcome="rechazada"]');
  assert.equal(await out.getAttribute('data-rejection-code'), 'EVENTO_PUBLICADO');
  assert.equal(await out.getAttribute('data-association'), 'registrada');
  const text = await panel(page).innerText();
  assert.ok(text.includes(`Rechazo asociado al evento solicitado ${ev.id}.`));
  assert.ok(text.includes('El evento ya fue procesado; consulte su estado. No se intentará otra autorización.'));
  const key = log.posts.at(-1).key, stored = await dbx.op(U.admin, key);
  assert.deepEqual([stored.status, stored.result.code, stored.result.event_id], ['rejected', 'EVENTO_PUBLICADO', ev.id], 'oráculo en PostgreSQL');
  assert.deepEqual((await dbx.resolutions(ev.id)).map(r => r.authorized_by), [U.almacen], 'solo la autorización de Almacén');
  assert.deepEqual(await dbx.selected(ev.id), {v: 1, published: true}, 'selección sin cambios');
});

test('R05 (B06, B13) · respuesta del POST perdida después del COMMIT (activación con teclado repetida): «Consultar resultado» recupera confirmed sin segunda versión; un refresco fallido conserva la confirmación', {timeout: 90000}, async () => {
  const ev = R.r05a, page = adm.page;
  await openEvent(page, ev.id);
  await prepare(page);
  let discarded = null;
  const postsBefore = log.posts.length;
  const release = await intercept(page, '**/api/v1/inventario/resoluciones', async route => {const r = await route.fetch(); discarded = r.status(); await route.abort('failed');});
  try {
    await authorizeButton(page).focus();
    await page.keyboard.press('Enter'); await page.keyboard.press('Enter');
    await waitPhase(page, 'incierto');
  } finally {await release();}
  assert.equal(log.posts.length - postsBefore, 1, 'una sola intención y una sola petición');
  assert.equal(discarded, 200, 'el servidor confirmó; la respuesta se descartó en el transporte');
  assert.ok(!(await panel(page).innerText()).includes('Resolución autorizada'), 'sin éxito supuesto');
  assert.equal((await refsOf(page, ev.id)).length, 1, 'referencia conservada');
  const before = log.posts.length;
  await panel(page).getByRole('button', {name: 'Consultar resultado'}).click();
  await waitPhase(page, 'confirmada');
  assert.equal(log.posts.length, before, 'sin reenvío');
  assert.equal((await dbx.resolutions(ev.id)).length, 1);
  const release2 = await intercept(page, '**/api/v1/inventario/eventos/*', route => (new URL(route.request().url()).pathname === `/api/v1/inventario/eventos/${ev.id}` ? route.abort('failed') : route.fallback()));
  try {
    await panel(page).getByRole('button', {name: 'Actualizar estado del evento'}).click();
    await panel(page).getByText('La información del evento no pudo actualizarse; la autorización sigue confirmada.').waitFor();
    assert.ok((await panel(page).innerText()).includes('Resolución autorizada (versión 1)'));
  } finally {await release2();}
});

test('R05b (V02) · respuesta perdida después del COMMIT y recarga: la recuperación automática muestra confirmed, sin autorización nueva', {timeout: 60000}, async () => {
  const ev = R.r05b, page = adm.page;
  await openEvent(page, ev.id);
  await prepare(page);
  let discarded = null;
  const before = log.posts.length;
  const release = await intercept(page, '**/api/v1/inventario/resoluciones', async route => {const r = await route.fetch(); discarded = r.status(); await route.abort('failed');});
  try {await authorizeButton(page).click(); await waitPhase(page, 'incierto');} finally {await release();}
  assert.equal(discarded, 200);
  await page.reload();
  await page.getByRole('article', {name: `Evento ${ev.id}`}).waitFor();
  await waitPhase(page, 'confirmada');
  assert.equal(log.posts.length - before, 1, 'ninguna autorización nueva');
  assert.equal((await dbx.resolutions(ev.id)).length, 1);
  assert.equal((await dbx.opsFor(U.admin, ev.id)).length, 1);
  assert.equal((await dbx.audits(ev.id)).length, 1);
});

test('R06 (B07, V03) · POST retenido antes del servidor y recarga sin contenido: resultado no determinado, cierre explícito y entrega tardía rechazada (OPERACION_CERRADA)', {timeout: 90000}, async () => {
  const ev = R.r06, page = adm.page;
  await openEvent(page, ev.id);
  await prepare(page);
  // Barrera explícita: el manejador retiene la petición y, al liberarla tras la recarga, la ABORTA (nunca la continúa).
  let held = null, openGate, settled;
  const gate = new Promise(r => {openGate = r;}), handled = new Promise(r => {settled = r;});
  const handler = async route => {held = route.request(); try {await gate; await route.abort('failed').catch(() => {});} finally {settled();}};
  await page.route('**/api/v1/inventario/resoluciones', handler);
  let key, late;
  try {
    await authorizeButton(page).click();
    await until(() => held, 'POST retenido');
    key = held.headers()['idempotency-key'];
    late = {body: held.postData(), csrf: held.headers()['x-csrf-token']};
    await page.reload();
    await page.getByRole('article', {name: `Evento ${ev.id}`}).waitFor();
  } finally {openGate(); if (held) await handled; await page.unroute('**/api/v1/inventario/resoluciones', handler).catch(() => {});}
  assert.equal(await dbx.op(U.admin, key), null, 'la petición retenida nunca llegó al servidor');
  await waitPhase(page, 'incierto');
  const text = await panel(page).innerText();
  assert.ok(text.includes('resultado todavía no determinado'));
  assert.ok(text.includes('no se reconstruye ni se reenvía'));
  await panel(page).getByRole('button', {name: 'Cerrar intención…'}).click();
  assert.ok((await panel(page).innerText()).includes('Cerrar esta intención impide que su clave se ejecute posteriormente. No resuelve el evento ni cancela la orden. Si la autorización ya terminó, se mostrará su resultado.'));
  await panel(page).getByLabel('Motivo del cierre', {exact: true}).fill('petición perdida en la red');
  await panel(page).getByRole('button', {name: 'Confirmar cierre de la intención'}).click();
  await waitPhase(page, 'cerrada');
  assert.deepEqual(await dbx.closures(key), [{actor_id: U.admin, event_id: ev.id, reason: 'petición perdida en la red'}]);
  const r = await page.context().request.post(`${BASE}/api/v1/inventario/resoluciones`, {headers: {'Content-Type': 'application/json', 'X-CSRF-Token': late.csrf,
    'Idempotency-Key': key, Origin: BASE}, data: late.body});
  assert.deepEqual([r.status(), (await r.json()).code], [409, 'OPERACION_CERRADA'], 'entrega tardía de la misma petición rechazada');
  assert.equal((await dbx.resolutions(ev.id)).length, 0);
  assert.equal(await dbx.op(U.admin, key), null);
  report.R06 = {clave: key, cierre: 'closed', tardia: 'OPERACION_CERRADA'};
});

test('R07 (B08) · la autorización gana antes del cierre: la pantalla muestra confirmed, nunca intención cerrada', {timeout: 60000}, async () => {
  const ev = R.r07, page = adm.page;
  await openEvent(page, ev.id);
  await prepare(page);
  const release = await intercept(page, '**/api/v1/inventario/resoluciones', async route => {await route.fetch(); await route.abort('failed');});
  try {await authorizeButton(page).click(); await waitPhase(page, 'incierto');} finally {await release();}
  await closeFromUi(page, 'intento de cierre');
  await waitPhase(page, 'confirmada');
  assert.ok(!(await panel(page).innerText()).includes('Intención cerrada'));
  const key = log.posts.at(-1).key;
  assert.deepEqual(await dbx.closures(key), []);
  assert.equal((await dbx.resolutions(ev.id)).length, 1);
});

test('R08 (B09, V04) · respuesta del cierre perdida después del COMMIT: la pantalla no inventa éxito; la consulta recupera closed y hay un solo cierre', {timeout: 60000}, async () => {
  const ev = R.r08, page = adm.page;
  await openEvent(page, ev.id);
  await prepare(page);
  const r1 = await abortPost(page);
  try {await authorizeButton(page).click(); await waitPhase(page, 'incierto');} finally {await r1();}
  const key = log.posts.at(-1).key;
  let closeStatus = null;
  const r2 = await intercept(page, '**/api/v1/inventario/resoluciones/operaciones/*/cerrar', async route => {const r = await route.fetch(); closeStatus = r.status(); await route.abort('failed');});
  try {await closeFromUi(page, 'cierre con respuesta perdida'); await waitPhase(page, 'cierre_incierto');} finally {await r2();}
  assert.equal(closeStatus, 200);
  assert.ok(!(await panel(page).innerText()).includes('Intención cerrada'), 'no se declara closed sin respuesta');
  await panel(page).getByRole('button', {name: 'Consultar resultado'}).click();
  await waitPhase(page, 'cerrada');
  assert.equal((await dbx.closures(key)).length, 1);
  assert.equal((await dbx.resolutions(ev.id)).length, 0);
});

test('R09 (B10, V07) · fallo de consulta, rol retirado (403) y sesión cerrada: sin reenvío, sin rechazo inventado y referencia conservada; tras restituir y volver a entrar, la intención se recupera y se cierra', {timeout: 150000}, async () => {
  const ev = R.r09;
  await grant(true);
  try {
    const who = await login('logistica');
    assert.equal(who.id, U.logistica);
    const p = who.page, l = watch(p);
    await openEvent(p, ev.id);
    await prepare(p);
    const r1 = await abortPost(p);
    try {await authorizeButton(p).click(); await waitPhase(p, 'incierto');} finally {await r1();}
    const key = l.posts[0].key;
    const r2 = await intercept(p, '**/api/v1/inventario/resoluciones/operaciones/*', route => route.abort('failed'));
    try {await panel(p).getByRole('button', {name: 'Consultar resultado'}).click(); await waitPhase(p, 'fallo_consulta');} finally {await r2();}
    assert.ok((await panel(p).innerText()).includes('la referencia se conserva'));
    assert.ok(!(await panel(p).innerText()).includes('rechazada'));
    assert.deepEqual((await refsOf(p, ev.id)).map(r => r.operation_id), [key]);
    await grant(false);
    await panel(p).getByRole('button', {name: 'Consultar resultado'}).click();
    await p.getByRole('alert', {name: 'Acceso denegado'}).waitFor();
    assert.equal(await p.getByRole('region', {name: 'Resolución de demanda'}).count(), 0, 'datos protegidos retirados');
    assert.deepEqual((await refsOf(p, ev.id)).map(r => r.operation_id), [key], 'referencia conservada tras 403');
    assert.equal(await cerrarSesionLocal(p), 204);
    await p.reload();
    await p.getByText('Sesión ausente o vencida. Identifíquese con el proveedor OIDC local de ensayo.').waitFor();
    assert.deepEqual((await refsOf(p, ev.id)).map(r => r.operation_id), [key], 'referencia conservada tras cerrar la sesión');
    assert.equal(l.posts.length, 1, 'nunca se reenvió');
    assert.equal(await dbx.op(U.logistica, key), null);
    // V07: se restituye el rol y el mismo actor vuelve a autenticarse en Keycloak; recupera su intención y la cierra.
    await grant(true);
    assert.equal(await entrar(p, 'logistica'), U.logistica);
    await openEvent(p, ev.id);
    await waitPhase(p, 'incierto');
    await panel(p).getByRole('button', {name: 'Consultar resultado'}).click();
    await waitPhase(p, 'incierto');
    await closeFromUi(p, 'cierre tras volver a entrar');
    await waitPhase(p, 'cerrada');
    assert.deepEqual(await dbx.closures(key), [{actor_id: U.logistica, event_id: ev.id, reason: 'cierre tras volver a entrar'}]);
    assert.equal((await dbx.resolutions(ev.id)).length, 0);
    assert.deepEqual(who.errores, []);
  } finally {if (await dbx.membership(U.logistica)) await grant(false);}
});

test('R10 (B11, V06) · navegación con una consulta retenida y cambio de actor en el mismo navegador por inicio de sesión real: aislamiento de intenciones', {timeout: 150000}, async () => {
  const e1 = R.r10a, e2 = R.r10b;
  const a = await login('almacen'), pa = a.page, la = watch(pa);
  await openEvent(pa, e1.id);
  await prepare(pa);
  const r1 = await abortPost(pa);
  try {await authorizeButton(pa).click(); await waitPhase(pa, 'incierto');} finally {await r1();}
  const keyA = la.posts[0].key;
  // La consulta automática de e1 queda retenida; se abre e2; al liberar e1, e2 queda intacto.
  const held = [];
  const r2 = await intercept(pa, '**/api/v1/inventario/resoluciones/operaciones/*', async route => {const r = await route.fetch(); await new Promise(o => held.push(o)); await route.fulfill({response: r}).catch(() => {});});
  try {
    await pa.reload();
    await until(() => held.length === 1, 'consulta de e1 retenida');
    await pa.evaluate(id => {history.pushState({}, '', `/inventario/cuarentena/${id}`); dispatchEvent(new PopStateEvent('popstate'));}, e2.id);
    await pa.getByRole('article', {name: `Evento ${e2.id}`}).waitFor();
    held.forEach(o => o()); await settle(pa);
    assert.equal(await phase(pa), 'inactivo', 'e2 intacto');
    assert.equal(await pa.locator('[data-outcome]').count(), 0);
  } finally {held.forEach(o => o()); await r2();}
  // Cambio de actor: cierre completo (tablero + Keycloak) y entrada de Administración en el mismo navegador.
  await salir(pa);
  assert.equal(await entrar(pa, 'admin-lab'), U.admin);
  const consults = la.consults.length, closes = la.closes.length;
  await openEvent(pa, e1.id);
  assert.equal(await phase(pa), 'inactivo', 'Administración no ve la intención de Almacén');
  assert.equal(la.consults.length, consults, 'no consulta la clave de otro actor');
  assert.equal(la.closes.length, closes, 'no la cierra');
  assert.deepEqual((await refs(pa)).map(r => [r.actor_id, r.operation_id]), [[U.almacen, keyA]], 'la referencia de Almacén permanece, ligada a Almacén');
  const sesionesAntes = (await q('SELECT count(*)::int AS n FROM sessions WHERE laboratory_id=$1 AND user_id=$2', [L, U.almacen]))[0].n;
  await salir(pa);
  assert.equal(await entrar(pa, 'almacen'), U.almacen);
  assert.equal((await q('SELECT count(*)::int AS n FROM sessions WHERE laboratory_id=$1 AND user_id=$2', [L, U.almacen]))[0].n, sesionesAntes + 1, 'sesión nueva por inicio de sesión real');
  await openEvent(pa, e1.id);
  await waitPhase(pa, 'incierto');
  assert.ok(la.consults.slice(consults).includes(keyA), 'Almacén consulta su propia intención al volver');
  await closeFromUi(pa, 'cierre tras cambio de actor');
  await waitPhase(pa, 'cerrada');
  assert.deepEqual((await dbx.closures(keyA)).map(c => c.actor_id), [U.almacen]);
  report.R10 = {clave_almacen: keyA, aislamiento: true};
  assert.deepEqual(a.errores, []);
});

test('R11 (B12) · 55 trabajos y 25 SKU en varias páginas: borrador completo sin duplicados y demanda autorizada exacta', {timeout: 90000}, async () => {
  const ev = R.r11, page = adm.page;
  await openEvent(page, ev.id);
  await panel(page).getByRole('button', {name: 'Preparar resolución', exact: true}).click();
  const draft = page.getByRole('group', {name: 'Borrador de resolución'});
  await draft.waitFor();
  const ids = await draft.locator('tr[data-draft-work]').evaluateAll(r => r.map(x => x.getAttribute('data-draft-work')));
  assert.deepEqual(ids, ev.works, '55 trabajos de dos páginas, en orden');
  assert.equal(new Set(ids).size, 55);
  assert.equal(await draft.getByRole('checkbox', {name: 'Incluir trabajo 55', exact: true}).isChecked(), true);
  assert.equal(await draft.getByRole('checkbox', {name: 'Incluir trabajo 1', exact: true}).isChecked(), false, 'los trabajos con receta no se incluyen solos');
  await draft.getByLabel('Buscar SKU', {exact: true}).fill(`SKU-CR-${TAG}-`);
  await draft.getByRole('button', {name: 'Buscar', exact: true}).click();
  await draft.getByRole('button', {name: `Añadir ${S[0].code}`}).waitFor();
  await draft.locator('[data-paginator="skus"]').click();
  await draft.getByRole('button', {name: `Añadir ${S[24].code}`}).waitFor();
  const listed = await draft.locator('li[data-sku-id]').evaluateAll(r => r.map(x => x.getAttribute('data-sku-id')));
  assert.deepEqual(listed, S.map(k => k.id), '25 SKU de dos páginas, sin duplicados');
  await draft.getByRole('button', {name: `Añadir ${S[23].code}`}).click();
  await draft.getByLabel(`Cantidad de ${S[23].code} en trabajo 55`).fill('0.0001');
  await draft.getByLabel('Motivo de la resolución').fill('motivo R11');
  await draft.getByRole('button', {name: 'Revisar resolución'}).click();
  await authorizeButton(page).click();
  await waitPhase(page, 'confirmada');
  assert.deepEqual((await dbx.resolutions(ev.id))[0].authorized_demand, [{work_id: ev.works[54], lines: [{sku_id: S[23].id, quantity: '0.0001', unit: 'g'}]}]);
});

test('R12 (B14, B15) · rechazo definitivo por un artículo desactivado tras revisar (mensaje de dominio, sin texto técnico), cierre con fallo transitorio e intención nueva: transiciones y claves distintas', {timeout: 120000}, async () => {
  const ev = R.r12, page = adm.page;
  await openEvent(page, ev.id);
  await prepare(page, {sku: SX12, reason: 'intento 1'});
  const start = log.posts.length;
  const off = await comando(alm.page, `/inventario/articulos/${SX12.id}/estado`, {expected_revision: '1', active: false, reason: `e2e resolución ${TAG}: artículo retirado tras revisar`});
  assert.equal(off.status, 200, JSON.stringify(off.body));
  await authorizeButton(page).click();
  await waitPhase(page, 'rechazada');
  assert.equal(await panel(page).locator('[data-rejection-code]').getAttribute('data-rejection-code'), 'RESOLUCION_INCONSISTENTE');
  const text = await panel(page).innerText();
  assert.ok(text.includes('La demanda autorizada no es válida para este evento.'));
  for (const f of ['SELECT', 'INSERT', 'violates', 'sku_id', 'P0001', 'inactivo']) assert.ok(!text.includes(f), `sin texto técnico «${f}»`);
  assert.deepEqual([(await dbx.resolutions(ev.id)).length, (await dbx.audits(ev.id)).length], [0, 0]);
  await panel(page).getByRole('button', {name: 'Preparar otra intención'}).click();
  await prepare(page, {sku: S[2], reason: 'intento 2'});
  const r1 = await abortPost(page);
  try {await authorizeButton(page).click(); await waitPhase(page, 'incierto');} finally {await r1();}
  let failedClose = 0;
  const r2 = await intercept(page, '**/api/v1/inventario/resoluciones/operaciones/*/cerrar', async route => (failedClose++ === 0 ? route.abort('failed') : route.fallback()));
  try {
    await closeFromUi(page, 'cierre con fallo transitorio');
    await waitPhase(page, 'cierre_incierto');
    await panel(page).getByRole('button', {name: 'Reintentar el mismo cierre'}).click();
    await waitPhase(page, 'cerrada');
  } finally {await r2();}
  await panel(page).getByRole('button', {name: 'Preparar otra intención'}).click();
  await prepare(page, {sku: S[3], reason: 'intento 3'});
  await authorizeButton(page).click();
  await waitPhase(page, 'confirmada');
  const keys = log.posts.slice(start).map(p => p.key);
  assert.equal(keys.length, 3);
  assert.equal(new Set(keys).size, 3, 'claves distintas por intención');
  assert.deepEqual(log.closes.slice(-2), [keys[1], keys[1]], 'el reintento del cierre usó la misma clave');
  assert.deepEqual([(await dbx.op(U.admin, keys[0])).status, (await dbx.op(U.admin, keys[0])).result.code], ['rejected', 'RESOLUCION_INCONSISTENTE']);
  assert.deepEqual((await dbx.closures(keys[1])).map(c => c.reason), ['cierre con fallo transitorio']);
  assert.equal(await dbx.op(U.admin, keys[1]), null);
  assert.equal((await dbx.op(U.admin, keys[2])).status, 'confirmed');
  report.R12 = {claves: keys, estados: ['rechazada RESOLUCION_INCONSISTENTE', 'cerrada', 'confirmada']};
});

test('R13 (B16) · rol retirado con el formulario abierto: al autorizar, 403, acceso denegado y datos retirados, sin efectos', {timeout: 90000}, async () => {
  const ev = R.r13;
  await grant(true);
  try {
    const who = await login('logistica');
    const p = who.page, l = watch(p);
    await openEvent(p, ev.id);
    await prepare(p, {reason: 'motivo R13'});
    await grant(false);
    const responses = [];
    p.on('response', r => {if (r.request().method() === 'POST' && new URL(r.url()).pathname === '/api/v1/inventario/resoluciones') responses.push(r.status());});
    await authorizeButton(p).click();
    await p.getByRole('alert', {name: 'Acceso denegado'}).waitFor();
    assert.deepEqual(responses, [403]);
    assert.equal(await p.getByRole('article', {name: `Evento ${ev.id}`}).count(), 0, 'la vista del evento se retiró');
    assert.equal(await p.getByRole('region', {name: 'Resolución de demanda'}).count(), 0, 'datos protegidos retirados');
    assert.equal(await dbx.op(U.logistica, l.posts[0].key), null, 'sin operación');
    assert.deepEqual([(await dbx.resolutions(ev.id)).length, (await dbx.audits(ev.id)).length], [0, 0]);
    assert.deepEqual(who.errores, []);
  } finally {if (await dbx.membership(U.logistica)) await grant(false);}
});

test('R15 (B18) · el estado cambia entre páginas de la preparación: se explica y no se ofrece autorizar', {timeout: 60000}, async () => {
  const ev = R.r15, page = adm.page;
  await openEvent(page, ev.id);
  const before = await dbx.opsCount(U.admin);
  let held = false, open, settled = () => {};
  const gate = new Promise(r => {open = r;}), handled = new Promise(r => {settled = r;});
  const pattern = `**/api/v1/inventario/eventos/${ev.id}/trabajos?*`;
  // La página 2 se retiene y, al liberarse, continúa hacia el servidor (que lee el estado NUEVO).
  const handler = async route => {
    if (!new URL(route.request().url()).searchParams.has('cursor')) return route.fallback();
    held = true;
    try {await gate; await route.continue();} finally {settled();}
  };
  await page.route(pattern, handler);
  try {
    await panel(page).getByRole('button', {name: 'Preparar resolución', exact: true}).click();
    await until(() => held, 'página 2 retenida');
    await apiAuthorize(alm, ev);
  } finally {open(); if (held) await handled; await page.unroute(pattern, handler).catch(() => {});}
  await panel(page).getByText('El estado del evento cambió durante la preparación; actualice el evento y vuelva a preparar.').waitFor();
  assert.equal(await authorizeButton(page).count(), 0, 'no se ofrece autorizar');
  assert.equal(await page.getByRole('group', {name: 'Resumen de la resolución'}).count(), 0);
  assert.equal(await dbx.opsCount(U.admin), before, 'ninguna operación del actor de la interfaz');
});

test('R17 (V08) · demanda mixta: el trabajo sustituido reserva la resolución y el otro, su snapshot', {timeout: 90000}, async () => {
  const ev = R.r17, page = adm.page, snap = structuredClone(ev.content);
  assert.deepEqual(snap.demand.map(d => d.lines.length), [0, 2]);
  await openEvent(page, ev.id);
  await prepare(page, {sku: S[4], quantity: '1.2500', reason: 'demanda mixta'});
  await authorizeButton(page).click();
  await waitPhase(page, 'confirmada');
  assert.deepEqual((await dbx.resolutions(ev.id))[0].authorized_demand, [{work_id: snap.demand[0].work_id, lines: [{sku_id: S[4].id, quantity: '1.2500', unit: 'g'}]}], 'solo el trabajo 1');
  await until(async () => (await evento(ev.id)).published_at, 'procesamiento por el despachador', 30000, 250);
  const rs = await dbx.reservations(ev.id);
  const byWork = w => rs.filter(r => r.work_id === w).map(r => [r.sku_id, r.q]);
  assert.deepEqual(byWork(snap.demand[0].work_id), [[S[4].id, '1.2500']], 'trabajo sustituido: línea de la resolución');
  assert.deepEqual(byWork(snap.demand[1].work_id), snap.demand[1].lines.map(l => [l.sku_id, Number(l.quantity).toFixed(4)]), 'trabajo no sustituido: líneas del snapshot');
  assert.equal(rs.length, 3);
  assert.deepEqual((await evento(ev.id)).content, snap);
});

test('C8 y D9 · tras reanudar con una versión que dejó de ser válida, el despachador falla 5 veces y el evento vuelve a cuarentena: la versión 1 sigue visible como seleccionada; el error no resoluble se explica y no se ofrece preparar', {timeout: 600000}, async () => {
  const ev = R.r16;
  await esperarCuarentena([ev.id], 480000, /^RESOLUCION_INCONSISTENTE: /);
  const page = adm.page;
  await openEvent(page, ev.id);
  assert.equal(await page.locator('[data-event-state]').getAttribute('data-event-state'), 'cuarentena');
  const estado = page.getByRole('region', {name: 'Estado actual'});
  assert.equal(await estado.locator('[data-error-code]').getAttribute('data-error-code'), 'RESOLUCION_INCONSISTENTE');
  assert.ok((await estado.innerText()).includes('No es candidata a resolución.'));
  await panel(page).getByText('El error del evento no admite una resolución de demanda.').waitFor();
  assert.equal(await panel(page).getByRole('button', {name: 'Preparar resolución', exact: true}).count(), 0);
  const versions = page.getByRole('region', {name: 'Versiones de resolución'});
  await versions.getByRole('button', {name: 'Consultar versiones'}).click();
  const row = versions.locator('tr[data-version="1"]');
  await row.waitFor();
  assert.match(await row.innerText(), /^1\s+Sí/);
  const audit = page.getByRole('region', {name: 'Auditoría de reanudaciones'});
  await audit.getByRole('button', {name: 'Consultar auditoría'}).click();
  assert.match(await audit.locator('tr[data-audit-id]').innerText(), /Autorización[\s\S]*Rosa Méndez/);
  assert.deepEqual(await dbx.selected(ev.id), {v: 1, published: false});
  assert.deepEqual([(await dbx.reservations(ev.id)).length, (await dbx.deliveries(ev.id)).length], [0, 0], 'sin reservas ni entregas parciales');
  report.C8.recuarentena_s = Math.round((Date.now() - R.r16.preparado) / 1000);
  assert.deepEqual(adm.errores, []);
});
