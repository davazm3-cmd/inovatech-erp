// Cuarentena de eventos en el perfil erp (pantallas /inventario/cuarentena y /inventario/cuarentena/:eventId): bandeja,
// detalle por secciones, autorización de acceso y concesión individual y revocable de inventario.resolver (F5).
// Reescritura para el perfil erp de las pruebas heredadas de los perfiles h021/h022 (que se retiran):
//   · tests/cuarentena-browser.test.mjs (incremento II: bandeja y detalle, solo lectura) → B01–B08;
//   · tests/cuarentena-oidc-browser.test.mjs (V05: usuario sin inventario.resolver y llamadas manipuladas) → B02;
//   · tests/f5-concesion-oidc.test.mjs (concesión manual, individual y revocable) → F5-A…F5-F.
// Inicio de sesión REAL en Keycloak con los usuarios sintéticos del realm erp; verificación en la base con el pool del dueño.
// Cómo se llega a la cuarentena (sin eventos fabricados): la variante crítica de prueba NO tiene receta (no hay alta de
// variantes por API y el comando de recetas rechaza una receta vacía en una variante crítica, así que el dueño crea solo el
// registro de catálogo, como apps/api/test-erp/nucleo-piloto-r3.test.js); Recepción da de alta la orden por la API (alta
// v2) con la sesión de su navegador y el DESPACHADOR DE LA API DEL ARNÉS (consumidor real, 5 intentos, espera 2^n·10 s) la
// lleva a cuarentena con DEMANDA_CRITICA_VACIA en ~5 min. La «demanda inconsistente» (SNAPSHOT_INCONSISTENTE) sale de una
// orden que congeló una receta con un artículo que, antes de que el despachador procese el evento, Producción retira de la
// receta y Almacén desactiva con sus comandos reales. Los permisos se dan y quitan solo con la interfaz o los comandos
// reales de Configuración (rol sembrado «Almacén», que tiene inventario.resolver).
// Diferencias con lo heredado (detalle en el informe de la entrega): sin textos de error inyectados, snapshots inválidos
// ni 22 versiones de resolución (solo existían con eventos y consumidores fabricados); la bandeja no tiene filtros (el
// servidor no los admite); el «alcance incorrecto» no existe en erp (los roles solo conceden alcance laboratorio).
// MODIFICA datos: solo contra una base de PRUEBA, con el arnés aislado:
//   node dev/erp/entorno-prueba.mjs --caso e2e_cuar --web 3027 --api 3127 -- node --test --test-concurrency=1 tests/erp-cuarentena.e2e.mjs
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {chromium} from 'playwright';
import {demandSnapshot} from '../apps/api/src/inventory.js';
import {almacenPredeterminado} from '../apps/api/src/almacen.js';

import {abrirModulo} from './_modulos.mjs';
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
const db = new pg.Pool({host: '127.0.0.1', port: Number(env.ERP_DB_PORT || 55441), database: DB, user: 'innovatech_owner', password: 'innovatech_local_owner', max: 6});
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
const U = {admin: 'a0000000-0000-4000-8000-000000000001', coordinador: 'a0000000-0000-4000-8000-000000000002', tecnico: 'a0000000-0000-4000-8000-000000000003',
  calidad: 'a0000000-0000-4000-8000-000000000004', almacen: 'a0000000-0000-4000-8000-000000000005', direccion: 'a0000000-0000-4000-8000-000000000008',
  recepcion: 'a0000000-0000-4000-8000-000000000009'};
const sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async (fn, what, ms = 20000, every = 50) => {
  const end = Date.now() + ms;
  for (;;) {const v = await fn(); if (v) return v; if (Date.now() > end) throw new Error('tiempo agotado: ' + what); await sleep(every);}
};
const settle = page => page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
const doubleActivate = loc => loc.evaluate(b => {b.click(); b.click();});
let browser, L;
const contexts = [];
const pages = [];

// ── Sesiones e interacción con la API desde el navegador ────────────────────────────────────────────────────────────
async function login(usuario) {
  const context = await browser.newContext({viewport: {width: 1500, height: 950}, locale: 'es-MX'});
  contexts.push(context);
  const page = await context.newPage();
  page.setDefaultTimeout(20000);
  const errores = [];
  page.on('pageerror', e => errores.push(String(e)));
  await page.goto(`${BASE}/`);
  await page.getByRole('button', {name: 'Iniciar sesión'}).click();
  await page.waitForURL(u => new URL(u).port === OIDC_PORT);
  await page.fill('#username', usuario);
  await page.fill('#password', PASSWORD);
  await page.click('#kc-login');
  await page.waitForURL(u => u.toString().startsWith(BASE));
  await page.waitForSelector('[data-testid="aviso-entorno"]', {timeout: 30000});
  const s = await page.evaluate(async () => (await fetch('/api/v1/session')).json());
  const who = {usuario, context, page, errores, id: s.user_id};
  pages.push(who);
  return who;
}
// Comando con la sesión del navegador (CSRF + clave de idempotencia).
const comando = (page, path, body, {key = randomUUID(), headers = {}} = {}) => page.evaluate(async ({path, body, key, headers}) => {
  const s = await (await fetch('/api/v1/session')).json().catch(() => ({}));
  const r = await fetch(`/api/v1${path}`, {method: 'POST', headers: {'Content-Type': 'application/json', 'X-CSRF-Token': s.csrf_token ?? '', 'Idempotency-Key': key, ...headers},
    body: JSON.stringify(body)});
  return {status: r.status, body: await r.json().catch(() => null), key};
}, {path, body, key, headers});
const lectura = (page, path) => page.evaluate(async path => {
  const r = await fetch(`/api/v1${path}`);
  return {status: r.status, body: await r.json().catch(() => null)};
}, path);

// ── Datos de prueba ─────────────────────────────────────────────────────────────────────────────────────────────────
// Registro de catálogo de una variante crítica (removible) SIN receta: solo el dueño puede crearlo (no hay alta de
// variantes por API). Todo lo demás (artículos, recetas, órdenes, aprobaciones, permisos) va por comandos reales.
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
  const r = await comando(alm.page, '/inventario/articulos', {code, name: `Material e2e cuarentena ${TAG} · SINTÉTICO`, unit: 'g'});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return {id: r.body.sku_id, code, unit: 'g'};
}
async function publicarReceta(coo, itemId, lines) {
  const r = await comando(coo.page, `/produccion/recetas/${itemId}`, {expected_version: '0', reason: `Receta e2e cuarentena ${TAG} (prueba)`, notes: null,
    lines: lines.map(([sku_id, quantity]) => ({sku_id, quantity}))});
  assert.equal(r.status, 201, JSON.stringify(r.body));
}
let alta = null;
// Alta v2 por Recepción con su contexto de laboratorio (cliente CLN-001), como apps/api/test-erp/helpers.js.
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
    header: {patient_reference: `${paciente} · e2e cuarentena ${TAG} · SINTÉTICO`, requesting_dentist_id: alta.dentist}, works}, {headers: {'X-Order-Context': alta.context_id}});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  await emitirDemandaLegada(r.body.order_id, r.body.operation_id, U.recepcion);
  const [ev] = await q("SELECT id,order_id,content FROM business_events WHERE laboratory_id=$1 AND order_id=$2 AND type='orden_enviada'", [L, r.body.order_id]);
  return {orderId: r.body.order_id, id: ev.id, content: ev.content, works: ev.content.demand.map(d => d.work_id)};
}
// Aprobación por Administración. El importe manual solo se acepta cuando falta un precio (FIN-16 d, REQ-07; etapa 3 de la
// auditoría): la variante crítica de prueba no tiene precio de lista y lo lleva; la fija sí lo tiene y se aprueba con su precio.
// D1: la reserva nace al aprobar; si el evento sigue sin procesar (o en cuarentena), la creará el consumidor al procesarlo.
async function aprobar(adm, orderId) {
  const d = await lectura(adm.page, `/tablero/ordenes/${orderId}`);
  const cot = await lectura(adm.page, `/tablero/ordenes/${orderId}/cotizacion`);
  const manual = cot.body.manual_amount_allowed
    ? {manual_amount: '100.00', manual_reason: `e2e cuarentena ${TAG}: variante de prueba sin precio de lista`} : {};
  const r = await comando(adm.page, `/tablero/ordenes/${orderId}/aprobacion`, {expected_revision: d.body.revision, priority: 'normal',
    committed_due_date: cot.body.suggested_committed_due_date, ...manual});
  assert.equal(r.status, 200, JSON.stringify(r.body));
}
const evento = async id => (await q(`SELECT attempt_count,quarantined_at,next_attempt_at,published_at,last_error,selected_resolution_version,
  public.event_state_token(laboratory_id,id,published_at,quarantined_at,next_attempt_at,attempt_count,selected_resolution_version,last_error) AS token
  FROM business_events WHERE laboratory_id=$1 AND id=$2`, [L, id]))[0];
// Espera a que el despachador de la API del arnés lleve los eventos a cuarentena (5 intentos reales, espera exponencial).
async function esperarCuarentena(ids, ms = 480000) {
  const t0 = Date.now();
  let aviso = t0;
  for (;;) {
    const rows = await q('SELECT id,quarantined_at IS NOT NULL AS q,published_at IS NOT NULL AS p FROM business_events WHERE laboratory_id=$1 AND id=ANY($2::uuid[])', [L, ids]);
    assert.deepEqual(rows.filter(r => r.p).map(r => r.id), [], 'ningún evento crítico se publica sin resolución');
    const faltan = rows.filter(r => !r.q).length;
    if (!faltan) return Math.round((Date.now() - t0) / 1000);
    if (Date.now() - t0 > ms) throw new Error(`tiempo agotado: ${faltan} de ${ids.length} eventos sin cuarentena`);
    if (Date.now() - aviso > 60000) {console.log(`[espera] ${faltan} de ${ids.length} eventos aún sin cuarentena (${Math.round((Date.now() - t0) / 1000)} s)`); aviso = Date.now();}
    await sleep(1000);
  }
}
const sqlQueue = async n => (await q('SELECT id FROM business_events WHERE laboratory_id=$1 AND published_at IS NULL AND quarantined_at IS NOT NULL ORDER BY sequence DESC LIMIT $2',
  [L, n])).map(r => r.id);
const sqlReservations = async id => q(`SELECT r.id,r.quantity::text AS q,r.fulfilled::text AS f FROM stock_reservations r JOIN works w ON (w.laboratory_id,w.id)=(r.laboratory_id,r.work_id)
  WHERE r.laboratory_id=$1 AND r.source_event_id=$2 ORDER BY w.position,r.sku_id,r.id`, [L, id]);
const resolutions = async id => q('SELECT version,authorized_by,reason FROM event_resolutions WHERE laboratory_id=$1 AND event_id=$2 ORDER BY version', [L, id]);
const opsOf = async (actor, key) => q('SELECT status FROM operations WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3', [L, actor, key]);
const closures = async key => q('SELECT actor_id,event_id,reason FROM resolucion_intent_closures WHERE laboratory_id=$1 AND operation_id=$2', [L, key]);
const membership = async user => (await q(`SELECT count(*)::int AS n FROM user_roles ur JOIN roles r ON (r.laboratory_id,r.id)=(ur.laboratory_id,ur.role_id)
  WHERE ur.laboratory_id=$1 AND ur.user_id=$2 AND r.label='Almacén'`, [L, user]))[0].n;

// ── Interfaz ────────────────────────────────────────────────────────────────────────────────────────────────────────
const region = (page, name) => page.getByRole('region', {name, exact: true});
const rowsOf = (page, name, attr) => region(page, name).locator('tbody tr').evaluateAll((rs, a) => rs.map(r => r.getAttribute(a)), attr);
async function openEvent(page, id) {
  await page.goto(`${BASE}/inventario/cuarentena/${id}`);
  await page.getByRole('article', {name: `Evento ${id}`}).waitFor();
}
const panel = page => region(page, 'Resolución de demanda');
const phase = page => panel(page).locator('[data-flow-phase]').getAttribute('data-flow-phase');
const waitPhase = (page, p, ms = 20000) => until(async () => (await phase(page).catch(() => null)) === p, `fase ${p}`, ms);
const refs = page => page.evaluate(() => Object.keys(localStorage).filter(k => k.includes(':resolucion:')).map(k => JSON.parse(localStorage.getItem(k))));
// Barrera de transporte: retiene respuestas REALES (route.fetch) de las peticiones que cumplen `match`; nunca fabrica.
async function barrier(page, pattern, match) {
  const st = {requests: [], held: [], delivered: 0, hold: true, abortNext: false};
  const handler = async route => {
    const u = new URL(route.request().url());
    if (!match(u)) return route.fallback();
    const id = u.pathname + u.search;
    st.requests.push(id);
    if (st.abortNext) {st.abortNext = false; await route.abort('failed'); st.delivered++; return;}
    const response = await route.fetch();
    if (st.hold) await new Promise(open => st.held.push({id, open}));
    await route.fulfill({response}).catch(() => {});
    st.delivered++;
  };
  await page.route(pattern, handler);
  st.release = (pred = () => true) => {const out = st.held.filter(h => pred(h.id)); st.held = st.held.filter(h => !pred(h.id)); out.forEach(h => h.open()); return out.length;};
  st.remove = async () => {st.hold = false; st.release(); await page.unroute(pattern, handler).catch(() => {});};
  return st;
}
// Monitor de la página de consulta: ninguna escritura ni llamada a autorización o cierre; cuerpos de la API para revisar
// que el texto crudo del error almacenado nunca sale del servidor.
const writes = [], apiBodies = [];
function watch(page) {
  page.on('request', r => {
    const u = new URL(r.url());
    // B01 arranca en Órdenes: su lista pide el corte de lectura (POST …/tablero/ordenes/consultas, 200 ms después de
    // abrirse) si la navegación a Inventarios tarda. Es una lectura de otra pantalla; cualquier otra petición sigue contando.
    if (r.method() === 'POST' && u.pathname === '/api/v1/tablero/ordenes/consultas') return;
    if (u.pathname.startsWith('/api/') && (r.method() !== 'GET' || u.pathname === '/api/v1/inventario/resoluciones' || /\/cerrar$|\/resoluciones\/operaciones\//.test(u.pathname))) {
      writes.push(`${r.method()} ${u.pathname}`);
    }
  });
  page.on('response', async r => {
    if (new URL(r.url()).pathname.startsWith('/api/')) {try {apiBodies.push(await r.text());} catch {/* navegación en curso */}}
  });
}
// Texto crudo de los errores almacenados (sufijos de last_error): nunca debe verse ni salir por la API.
const RAW = ['sin demanda efectiva', 'requiere resolución autorizada', 'inexistente o inactivo'];

// ── Preparación ─────────────────────────────────────────────────────────────────────────────────────────────────────
let adm, admCmd, alm, rec, coo, rolAlmacen, resina;
const F = {crit: []};
before(async () => {
  browser = await chromium.launch();
  [{laboratory_id: L}] = await q('SELECT laboratory_id FROM users WHERE id=$1', [U.admin]);
  [adm, admCmd, alm, rec, coo] = [await login('admin-lab'), await login('admin-lab'), await login('almacen'), await login('recepcion'), await login('coordinador')];
  for (const [w, u] of [[adm, 'admin'], [alm, 'almacen'], [rec, 'recepcion'], [coo, 'coordinador']]) assert.equal(w.id, U[u], `sesión OIDC de ${w.usuario}`);
  watch(adm.page);
  [{id: rolAlmacen}] = await q("SELECT id FROM roles WHERE laboratory_id=$1 AND label='Almacén'", [L]);
  assert.ok((await q("SELECT 1 FROM role_permissions WHERE laboratory_id=$1 AND role_id=$2 AND permission='inventario.resolver' AND scope='laboratorio'", [L, rolAlmacen])).length,
    'el rol sembrado «Almacén» concede inventario.resolver (010_base_erp.js)');
  [resina] = await q("SELECT id,unit FROM skus WHERE laboratory_id=$1 AND code='SKU-RESINA'", [L]);
  // Variantes de prueba.
  F.vCrit = await varianteSinReceta(`Prótesis sin receta · e2e cuarentena ${TAG} · SINTÉTICA`);
  F.vInc = await varianteSinReceta(`Prótesis con artículo dado de baja · e2e cuarentena ${TAG} · SINTÉTICA`);
  F.vSesenta = await varianteSinReceta(`Prótesis de 60 materiales · e2e cuarentena ${TAG} · SINTÉTICA`);
  const baja = await articulo(alm, `SKU-CQ-${TAG}-BAJA`), sustituto = await articulo(alm, `SKU-CQ-${TAG}-SUST`);
  await publicarReceta(coo, F.vInc.id, [[baja.id, '1']]);
  F.sesenta = [];
  for (let i = 0; i < 60; i++) F.sesenta.push(await articulo(alm, `SKU-CQ-${TAG}-L${String(i).padStart(2, '0')}`));
  await publicarReceta(coo, F.vSesenta.id, F.sesenta.map(s => [s.id, '1.5']));
  const [fija] = await q(`SELECT i.id,i.category,i.current_version::text AS version,v.unit FROM catalog_items i
    JOIN catalog_item_versions v ON (v.laboratory_id,v.item_id,v.version)=(i.laboratory_id,i.id,i.current_version) WHERE i.laboratory_id=$1 AND v.display_name='fija · EJEMPLO SINTÉTICO'`, [L]);
  F.fija = fija;
  // Órdenes: 22 críticas (la bandeja pagina de 20 en 20), una con demanda inconsistente, una de 25 trabajos aprobada (reservas)
  // y una de dos trabajos con 60 líneas cada uno.
  for (let i = 0; i < 22; i++) F.crit.push(await capturar(rec, [F.vCrit], `Paciente crítico ${String(i).padStart(2, '0')}`));
  // Demanda inconsistente por una vía real: la orden congela la receta con el artículo «BAJA»; antes de que el despachador
  // procese el evento (retenido con un bloqueo de fila, que el despachador salta con SKIP LOCKED), Producción publica una
  // receta nueva sin ese artículo y Almacén lo desactiva (el comando lo impide mientras esté en una receta vigente).
  for (let i = 0; i < 4 && !F.inc; i++) {
    const o = await capturar(rec, [F.vInc], `Paciente inconsistente ${i}`);
    const c = await db.connect();
    try {
      await c.query('BEGIN');
      const r = await c.query('SELECT attempt_count,published_at FROM business_events WHERE laboratory_id=$1 AND id=$2 FOR UPDATE NOWAIT', [L, o.id]).catch(() => null);
      if (!r || r.rows[0].attempt_count !== 0 || r.rows[0].published_at) continue;
      assert.deepEqual(o.content.demand[0].lines.map(l => l.sku_id), [baja.id]);
      const nueva = await comando(coo.page, `/produccion/recetas/${F.vInc.id}`, {expected_version: '1', reason: `Sustitución del artículo · e2e cuarentena ${TAG}`, notes: null,
        lines: [{sku_id: sustituto.id, quantity: '1'}]});
      assert.equal(nueva.status, 201, JSON.stringify(nueva.body));
      const dado = await comando(alm.page, `/inventario/articulos/${baja.id}/estado`, {expected_revision: '1', active: false, reason: `e2e cuarentena ${TAG}: artículo retirado`});
      assert.equal(dado.status, 200, JSON.stringify(dado.body));
      F.inc = o;
    } finally {await c.query('ROLLBACK').catch(() => {}); c.release();}
  }
  assert.ok(F.inc, 'evento con demanda inconsistente preparado');
  F.e25 = await capturar(rec, Array.from({length: 25}, () => F.fija), 'Paciente de 25 trabajos');
  F.e60 = await capturar(rec, [F.vSesenta, {...F.vSesenta, quantity: '1.5'}], 'Paciente de 60 materiales');
  for (const e of F.crit) assert.deepEqual([e.content.demand[0].lines, e.content.demand[0].warnings], [[], ['empty_recipe_detected']]);
  await aprobar(admCmd, F.e25.orderId);
  [F.ev1, F.ev2, F.ev3] = [F.crit[21], F.crit[20], F.crit[19]];
  await aprobar(admCmd, F.ev1.orderId);
  console.log('fixtures', JSON.stringify({tag: TAG, criticos: F.crit.length, inconsistente: F.inc.id, e25: F.e25.id, e60: F.e60.id}));
});
after(async () => {
  await Promise.all(contexts.map(c => c.close().catch(() => {})));
  await browser?.close();
  await db.end();
});

// ── Pruebas que no necesitan la cuarentena (corren mientras el despachador hace sus intentos) ────────────────────────
test('B07 · evento en espera de reintento: el siguiente intento real cambia el estado; aviso al consultar otra sección y actualización coherente', {timeout: 120000}, async () => {
  const fresh = await capturar(rec, [F.vCrit], 'Paciente en reintento');
  F.backoff = fresh;
  await until(async () => (await evento(fresh.id)).attempt_count >= 1, 'primer intento del despachador', 60000, 200);
  const page = adm.page;
  await openEvent(page, fresh.id);
  assert.equal(await page.locator('[data-event-state]').getAttribute('data-event-state'), 'backoff');
  assert.ok((await region(page, 'Estado actual').innerText()).includes('el momento real depende del ciclo del procesador'));
  const t1 = await page.getByRole('article').getAttribute('data-state-token');
  assert.equal(t1, (await evento(fresh.id)).token, 'token de la cabecera = definición SQL');
  await until(async () => (await evento(fresh.id)).attempt_count >= 2, 'segundo intento real (espera de 20 s)', 60000, 250);
  await page.getByRole('button', {name: 'Consultar trabajos'}).click();
  await page.getByText('El estado del evento cambió; actualiza.').waitFor();
  await page.getByRole('button', {name: 'Actualizar evento'}).click();
  await page.getByRole('article', {name: `Evento ${fresh.id}`}).waitFor();
  const h = (await lectura(page, `/inventario/eventos/${fresh.id}`)).body;
  assert.equal(await page.getByRole('article').getAttribute('data-state-token'), h.state.state_token);
  assert.notEqual(h.state.state_token, t1);
  assert.equal(await page.getByText('El estado del evento cambió; actualiza.').count(), 0);
  assert.equal(await region(page, 'Trabajos del snapshot').locator('tbody tr').count(), 0, 'secciones anteriores invalidadas');
  await page.getByRole('button', {name: 'Consultar trabajos'}).waitFor();
  assert.equal(await region(page, 'Estado actual').locator('dt:text-is("Intentos") + dd').innerText(), String(h.state.attempt_count));
  assert.ok(h.state.attempt_count >= 2);
  assert.deepEqual(adm.errores, []);
});

test('B03 · estados procesado, diferido y pendiente con sus textos; el pendiente pasa a procesado tras el despachador', {timeout: 120000}, async () => {
  const page = adm.page;
  const [procesado] = await q("SELECT id FROM business_events WHERE laboratory_id=$1 AND type='orden_enviada' AND published_at IS NOT NULL ORDER BY sequence LIMIT 1", [L]);
  const [diferido] = await q("SELECT id FROM business_events WHERE laboratory_id=$1 AND type='material_surtido' AND published_at IS NULL ORDER BY sequence LIMIT 1", [L]);
  F.procesado = procesado.id; F.diferido = diferido.id;
  await openEvent(page, procesado.id);
  assert.equal(await page.locator('[data-event-state]').getAttribute('data-event-state'), 'procesado');
  assert.ok((await region(page, 'Estado actual').innerText()).includes('No significa envío a un broker externo.'));
  await openEvent(page, diferido.id);
  assert.equal(await page.locator('[data-event-state]').getAttribute('data-event-state'), 'diferido');
  assert.ok((await region(page, 'Estado actual').innerText()).includes('Tipo diferido: espera a que exista un consumidor para su tipo. No es un error.'));
  // Pendiente: orden recién dada de alta cuyo evento se retiene con un bloqueo de fila (el despachador usa SKIP LOCKED y lo
  // salta). Si el despachador lo tomó antes del bloqueo, se repite con otra orden.
  let pendiente = null;
  for (let i = 0; i < 4 && !pendiente; i++) {
    const o = await capturar(rec, [F.fija], `Paciente pendiente ${i}`);
    const c = await db.connect();
    try {
      await c.query('BEGIN');
      const r = await c.query('SELECT attempt_count,published_at FROM business_events WHERE laboratory_id=$1 AND id=$2 FOR UPDATE NOWAIT', [L, o.id]).catch(() => null);
      if (!r || r.rows[0].attempt_count !== 0 || r.rows[0].published_at) continue;
      await openEvent(page, o.id);
      assert.equal(await page.locator('[data-event-state]').getAttribute('data-event-state'), 'pendiente');
      assert.ok((await region(page, 'Estado actual').innerText()).includes('Pendiente: elegible para el procesador. No indica que se esté procesando.'));
      pendiente = o;
    } finally {await c.query('ROLLBACK').catch(() => {}); c.release();}
  }
  assert.ok(pendiente, 'se observó un evento pendiente');
  await until(async () => (await evento(pendiente.id)).published_at, 'el despachador procesa el evento liberado', 30000, 250);
  await page.getByRole('button', {name: 'Actualizar evento'}).click();
  await until(async () => (await page.locator('[data-event-state]').getAttribute('data-event-state').catch(() => null)) === 'procesado', 'procesado en pantalla');
  assert.deepEqual(adm.errores, []);
});

test('B05 · respuestas tardías: la cabecera de otro evento y las líneas de otro trabajo no se aplican; una petición antigua no libera la exclusión nueva', {timeout: 120000}, async () => {
  const page = adm.page;
  const b = await barrier(page, '**/api/v1/inventario/eventos/**', u => u.pathname.endsWith(`/${F.procesado}`));
  try {
    await page.goto(`${BASE}/inventario/cuarentena/${F.procesado}`);
    await until(() => b.held.length === 1, 'cabecera A retenida');
    await page.evaluate(id => {history.pushState({}, '', `/inventario/cuarentena/${id}`); dispatchEvent(new PopStateEvent('popstate'));}, F.diferido);
    await page.getByRole('article', {name: `Evento ${F.diferido}`}).waitFor();
    b.release(); await until(() => b.delivered === 1, 'A entregada'); await settle(page);
    assert.equal(await page.getByRole('article').count(), 1);
    assert.equal(await page.getByRole('article').getAttribute('aria-label'), `Evento ${F.diferido}`);
  } finally {await b.remove();}
  // Líneas: la página 2 del trabajo 1 queda retenida, se cambia al trabajo 2 y su exclusión no la libera la respuesta antigua.
  await openEvent(page, F.e60.id);
  await page.getByRole('button', {name: 'Consultar trabajos'}).click();
  await region(page, 'Trabajos del snapshot').locator('tbody tr').nth(1).waitFor();
  await page.getByRole('button', {name: 'Ver líneas del trabajo 1'}).click();
  await region(page, 'Líneas del trabajo 1').locator('tbody tr').nth(49).waitFor();
  const lb = await barrier(page, '**/api/v1/inventario/eventos/**', u => u.pathname.includes('/trabajos/') && u.searchParams.has('cursor'));
  try {
    await region(page, 'Líneas del trabajo 1').locator('[data-paginator="lineas"]').click();
    await until(() => lb.held.length === 1, 'página 2 del trabajo 1 retenida');
    await page.getByRole('button', {name: 'Ver líneas del trabajo 2'}).click();
    await region(page, 'Líneas del trabajo 2').locator('tbody tr').nth(49).waitFor();
    const more2 = region(page, 'Líneas del trabajo 2').locator('[data-paginator="lineas"]');
    await doubleActivate(more2);
    await until(() => lb.held.length === 2, 'página 2 del trabajo 2 retenida');
    assert.equal(lb.requests.length, 2, 'una petición del trabajo 1 y una del trabajo 2');
    lb.release(id => id.includes('/trabajos/1/')); await until(() => lb.delivered === 1, 'trabajo 1 entregado'); await settle(page);
    await doubleActivate(more2); await settle(page);
    assert.equal(lb.requests.length, 2, 'la respuesta antigua no liberó la exclusión del trabajo 2');
    lb.release(); await until(() => lb.delivered === 2, 'trabajo 2 entregado'); await settle(page);
    const expected = F.e60.content.demand[1].lines;
    await until(async () => (await region(page, 'Líneas del trabajo 2').locator('tbody tr').count()) === 60, '60 líneas del trabajo 2');
    assert.deepEqual(await region(page, 'Líneas del trabajo 2').locator('td[data-field="quantity"]').allInnerTexts(), expected.map(l => l.quantity), 'solo filas del trabajo 2, cantidades exactas');
    assert.deepEqual(await region(page, 'Líneas del trabajo 2').locator('td[data-field="sku_id"]').allInnerTexts(), expected.map(l => l.sku_id));
  } finally {await lb.remove();}
  assert.deepEqual(adm.errores, []);
});

test('B04/B06/B08 · trabajos y reservas paginados (doble activación, cursor), fallo de transporte con reintento y valores exactos frente a PostgreSQL', {timeout: 180000}, async () => {
  const page = adm.page;
  // 25 trabajos × 2 líneas de la receta sintética; la aprobación (D1) reserva: 50 reservas del evento.
  const expected = await until(async () => {const r = await sqlReservations(F.e25.id); return r.length === 50 ? r : null;}, 'reservas de la orden aprobada', 60000, 500);
  await openEvent(page, F.e25.id);
  const b = await barrier(page, '**/api/v1/inventario/eventos/**', u => u.pathname.endsWith('/trabajos') && u.searchParams.has('cursor'));
  try {
    await page.getByRole('button', {name: 'Consultar trabajos'}).click();
    await region(page, 'Trabajos del snapshot').locator('tbody tr').nth(19).waitFor();
    const more = region(page, 'Trabajos del snapshot').locator('[data-paginator="trabajos"]');
    await doubleActivate(more); await until(() => b.held.length >= 1, 'trabajos 2 retenida'); await settle(page);
    assert.equal(await more.getAttribute('aria-busy'), 'true');
    b.release(); await until(() => b.delivered === b.requests.length, 'entregas'); await settle(page);
    assert.equal(b.requests.length, 1, 'doble activación: una sola petición');
    const works = await region(page, 'Trabajos del snapshot').locator('tbody tr td:nth-child(2)').allInnerTexts();
    assert.deepEqual(works, F.e25.works, '25 trabajos en el orden del snapshot, sin duplicados');
  } finally {await b.remove();}
  await page.getByRole('button', {name: 'Consultar reservas'}).click();
  const res = region(page, 'Reservas del evento');
  await res.locator('tbody tr').nth(19).waitFor();
  while (await res.locator('[data-paginator="reservas"]').count()) {
    const n = await res.locator('tbody tr').count();
    await res.locator('[data-paginator="reservas"]').click();
    await until(async () => (await res.locator('tbody tr').count()) > n, 'página siguiente de reservas');
  }
  assert.deepEqual(await rowsOf(page, 'Reservas del evento', 'data-reservation-id'), expected.map(r => r.id));
  assert.deepEqual(await res.locator('td[data-field="quantity"]').allInnerTexts(), expected.map(r => r.q), 'cantidad exacta como texto');
  assert.deepEqual(await res.locator('td[data-field="fulfilled"]').allInnerTexts(), expected.map(r => r.f), 'surtido exacto como texto');
  // B06: fallo de transporte en la página 2: filas y cursor conservados; el reintento pide la MISMA página, sin duplicar.
  await page.getByRole('button', {name: 'Actualizar evento'}).click();
  await page.getByRole('article', {name: `Evento ${F.e25.id}`}).waitFor();
  await page.getByRole('button', {name: 'Consultar reservas'}).click();
  await res.locator('tbody tr').nth(19).waitFor();
  const ab = await barrier(page, '**/api/v1/inventario/eventos/**', u => u.pathname.endsWith('/reservas') && u.searchParams.has('cursor'));
  try {
    ab.hold = false; ab.abortNext = true;
    await res.locator('[data-paginator="reservas"]').click();
    await res.getByText('Fallo de transporte al consultar. Puedes reintentar.').waitFor();
    assert.equal(await res.locator('tbody tr').count(), 20, 'filas conservadas');
    await res.getByRole('button', {name: 'Reintentar'}).click();
    await until(async () => (await res.locator('tbody tr').count()) === 40, 'reintento de la página 2');
    assert.equal(ab.requests.length, 2, 'una petición abortada y una reintentada');
    assert.equal(ab.requests[0], ab.requests[1], 'el reintento usa el mismo cursor');
    await res.locator('[data-paginator="reservas"]').click();
    await until(async () => (await res.locator('tbody tr').count()) === 50, 'página 3');
    const got = await rowsOf(page, 'Reservas del evento', 'data-reservation-id');
    assert.deepEqual(got, expected.map(r => r.id)); assert.equal(new Set(got).size, got.length);
  } finally {await ab.remove();}
  // B08: cantidades exactas de las líneas (texto del snapshot, sin aritmética en la interfaz).
  await openEvent(page, F.e60.id);
  await page.getByRole('button', {name: 'Consultar trabajos'}).click();
  await page.getByRole('button', {name: 'Ver líneas del trabajo 1'}).click();
  const lines = region(page, 'Líneas del trabajo 1');
  await lines.locator('tbody tr').nth(49).waitFor();
  await lines.locator('[data-paginator="lineas"]').click();
  await until(async () => (await lines.locator('tbody tr').count()) === 60, '60 líneas del trabajo 1');
  assert.deepEqual(await lines.locator('td[data-field="quantity"]').allInnerTexts(), F.e60.content.demand[0].lines.map(l => l.quantity));
  assert.deepEqual(await lines.locator('td[data-field="sku_code"]').allInnerTexts(), F.e60.content.demand[0].lines.map(l => l.sku_code));
  assert.deepEqual(adm.errores, []);
});

test('B08 · secciones vacías activadas con el teclado (versiones, auditoría y reservas)', {timeout: 60000}, async () => {
  const page = adm.page;
  await openEvent(page, F.crit[0].id);
  for (const [button, section, text] of [['Consultar versiones', 'Versiones de resolución', 'El evento no tiene resoluciones.'],
    ['Consultar auditoría', 'Auditoría de reanudaciones', 'Sin reanudaciones ni cierres registrados.'], ['Consultar reservas', 'Reservas del evento', 'El evento no ha creado reservas.']]) {
    const target = page.getByRole('button', {name: button, exact: true});
    let focused = false;
    for (let i = 0; i < 80 && !focused; i++) {await page.keyboard.press('Tab'); focused = await target.evaluate(el => el === document.activeElement);}
    assert.ok(focused, `${button} alcanzable con Tab`);
    await page.keyboard.press('Enter');
    await region(page, section).getByText(text).waitFor();
  }
  assert.deepEqual(adm.errores, []);
});

// ── Cuarentena por el despachador de la API ─────────────────────────────────────────────────────────────────────────
test('espera · el despachador de la API lleva los eventos a cuarentena con 5 intentos reales (DEMANDA_CRITICA_VACIA y SNAPSHOT_INCONSISTENTE)', {timeout: 600000}, async () => {
  const ids = [...F.crit.map(e => e.id), F.inc.id, F.backoff.id];
  const s = await esperarCuarentena(ids);
  console.log(`[espera] ${ids.length} eventos en cuarentena tras ${s} s más`);
  const rows = await q(`SELECT e.id,e.attempt_count,e.last_error,e.next_attempt_at,
      (SELECT count(*)::int FROM stock_reservations r WHERE r.laboratory_id=e.laboratory_id AND r.source_event_id=e.id) AS reservas,
      (SELECT count(*)::int FROM event_deliveries d WHERE d.laboratory_id=e.laboratory_id AND d.event_id=e.id) AS entregas
    FROM business_events e WHERE e.laboratory_id=$1 AND e.id=ANY($2::uuid[])`, [L, ids]);
  for (const r of rows) {
    assert.deepEqual([r.attempt_count, r.next_attempt_at, r.reservas, r.entregas], [5, null, 0, 0], `evento ${r.id}`);
    assert.match(r.last_error, r.id === F.inc.id ? /^SNAPSHOT_INCONSISTENTE: / : /^DEMANDA_CRITICA_VACIA: /);
  }
});

test('B01 · navegación desde el tablero, bandeja y detalle coinciden con la API y PostgreSQL; el error crudo no se muestra', {timeout: 120000}, async () => {
  const page = adm.page;
  await page.goto(`${BASE}/`);
  await abrirModulo(page, 'Inventarios');
  // Rediseño de Inventarios: el acceso vive al final del menú «Más» de la barra (como en erp-cuarentena-acceso).
  await page.getByTestId('inventarios-mas').click();
  await page.getByTestId('inv-cuarentena-eventos').click();
  await page.waitForURL(/\/inventario\/cuarentena$/);
  const tray = region(page, 'Bandeja de cuarentena');
  await tray.locator('tbody tr').first().waitFor();
  const expected = await sqlQueue(20);
  assert.equal(expected.length, 20);
  assert.deepEqual(await rowsOf(page, 'Bandeja de cuarentena', 'data-event-id'), expected);
  const api = await lectura(page, '/inventario/eventos/cuarentena?limit=20');
  assert.deepEqual(api.body.items.map(i => i.event_id), expected);
  const row = tray.locator(`tr[data-event-id="${F.ev1.id}"]`);
  assert.equal(await row.locator('[data-error-code]').getAttribute('data-error-code'), 'DEMANDA_CRITICA_VACIA');
  assert.ok((await row.innerText()).includes('Un trabajo crítico no tiene demanda de material; requiere una resolución autorizada.'));
  assert.ok((await row.innerText()).includes('Candidata (informativo)'));
  await page.getByRole('link', {name: `Abrir evento ${F.ev1.id}`}).click();
  const article = page.getByRole('article', {name: `Evento ${F.ev1.id}`});
  await article.waitFor();
  const h = (await lectura(page, `/inventario/eventos/${F.ev1.id}`)).body;
  assert.equal(await page.locator('[data-event-state]').getAttribute('data-event-state'), 'cuarentena');
  assert.equal(h.state.state, 'cuarentena');
  assert.equal(await article.getAttribute('data-state-token'), h.state.state_token);
  assert.equal(h.state.state_token, (await evento(F.ev1.id)).token, 'token = definición SQL única');
  assert.equal(await region(page, 'Estado actual').locator('[data-error-code]').getAttribute('data-error-code'), 'DEMANDA_CRITICA_VACIA');
  assert.ok((await region(page, 'Estado actual').innerText()).includes('Candidata a resolución (informativo).'));
  assert.ok((await region(page, 'Datos del evento').innerText()).includes(F.ev1.orderId));
  await panel(page).getByRole('button', {name: 'Preparar resolución', exact: true}).waitFor();
  const text = await page.locator('main').innerText();
  for (const f of RAW) assert.ok(!text.includes(f), `la pantalla no muestra el texto crudo «${f}»`);
  assert.deepEqual(adm.errores, []);
});

test('B04 · bandeja paginada: doble activación, una petición e incorporación por cursor; identidad y orden contra PostgreSQL', {timeout: 60000}, async () => {
  const page = adm.page;
  await page.goto(`${BASE}/inventario/cuarentena`);
  const tray = region(page, 'Bandeja de cuarentena');
  await tray.locator('tbody tr').first().waitFor();
  const all = await sqlQueue(1000);
  assert.ok(all.length > 20 && all.length <= 40, `dos páginas de bandeja (${all.length} eventos)`);
  const b = await barrier(page, '**/api/v1/inventario/eventos/**', u => u.pathname.endsWith('/cuarentena') && u.searchParams.has('cursor'));
  try {
    const more = tray.locator('[data-paginator="bandeja"]');
    await doubleActivate(more); await until(() => b.held.length >= 1, 'página 2 retenida'); await settle(page);
    assert.equal(await more.getAttribute('aria-busy'), 'true');
    b.release(); await until(() => b.delivered === b.requests.length, 'entregas'); await settle(page);
    assert.equal(b.requests.length, 1, `peticiones de la página 2: ${b.requests.length}`);
  } finally {await b.remove();}
  await until(async () => (await tray.locator('tbody tr').count()) === all.length, 'bandeja completa');
  const got = await rowsOf(page, 'Bandeja de cuarentena', 'data-event-id');
  assert.deepEqual(got, all); assert.equal(new Set(got).size, all.length);
  await tray.getByText('Fin de la sección.').waitFor();
  assert.deepEqual(adm.errores, []);
});

test('B03/B17 · error conocido no resoluble (demanda inconsistente): el detalle lo explica y no ofrece preparar; sin escrituras desde la consulta', {timeout: 60000}, async () => {
  const page = adm.page;
  await openEvent(page, F.inc.id);
  assert.equal(await page.locator('[data-event-state]').getAttribute('data-event-state'), 'cuarentena');
  assert.equal(await region(page, 'Estado actual').locator('[data-error-code]').getAttribute('data-error-code'), 'SNAPSHOT_INCONSISTENTE');
  const estado = await region(page, 'Estado actual').innerText();
  assert.ok(estado.includes('La demanda registrada en el evento es inconsistente.'));
  assert.ok(estado.includes('No es candidata a resolución.'));
  await panel(page).getByText('El error del evento no admite una resolución de demanda.').waitFor();
  assert.equal(await panel(page).getByRole('button', {name: 'Preparar resolución', exact: true}).count(), 0);
  const text = await page.locator('main').innerText();
  for (const f of RAW) assert.ok(!text.includes(f), `la pantalla no muestra el texto crudo «${f}»`);
  // Todo lo anterior (B01–B08) fue consulta: la interfaz no escribió ni llamó a autorización o cierre, y ninguna respuesta
  // de la API contiene el texto crudo de los errores almacenados.
  assert.deepEqual(writes, [], 'la interfaz no emitió escrituras ni llamó a autorización o cierre');
  for (const body of apiBodies) for (const f of RAW) assert.ok(!body.includes(f), `respuesta de la API contiene «${f}»`);
  console.log('B08', JSON.stringify({respuestas_api: apiBodies.length, escrituras: writes.length}));
  assert.deepEqual(adm.errores, []);
});

test('B02/V05 · sin sesión, sin permiso (Técnico: lee inventario, no resuelve) por la navegación, la ruta directa y llamadas manipuladas: todo rechazado, cero efectos', {timeout: 90000}, async () => {
  const ev = F.crit[0];
  const guestCtx = await browser.newContext(); contexts.push(guestCtx);
  const guest = await guestCtx.newPage();
  await guest.goto(`${BASE}/inventario/cuarentena/${ev.id}`);
  await guest.getByText('Tu sesión venció. Vuelve a iniciar sesión para ver la cuarentena.').waitFor();
  assert.equal(await guest.locator('tbody tr').count(), 0);
  // Respuesta 42 (2026-10-22): Dirección tiene los permisos de Administración, también inventario.resolver; sin permiso es el Técnico.
  const dir = await login('tecnico');
  assert.equal(dir.id, U.tecnico);
  await dir.page.goto(`${BASE}/ordenes`);
  // B7 (David, 2026-12-05): el personal del laboratorio ve en la captura la barra común del ERP.
  await dir.page.getByRole('navigation', {name: 'Módulos principales'}).waitFor();
  assert.equal(await dir.page.getByRole('link', {name: 'Cuarentena de inventario'}).count(), 0, 'sin la capacidad no hay acceso en la navegación');
  await dir.page.goto(`${BASE}/inventario/cuarentena/${ev.id}`);
  await dir.page.getByRole('alert', {name: 'Acceso denegado'}).waitFor();
  assert.equal(await dir.page.locator('tbody tr').count(), 0);
  assert.equal(await dir.page.getByRole('article').count(), 0);
  const session = (await lectura(dir.page, '/session')).body;
  assert.equal(session.capabilities.includes('inventario.resolver'), false);
  assert.equal(session.capabilities.includes('inventario.leer'), true, 'Técnico lee inventario, pero no resuelve');
  const before = (await evento(ev.id)).token;
  const key = randomUUID();
  const calls = [(await lectura(dir.page, `/inventario/eventos/${ev.id}`)).status, (await lectura(dir.page, '/inventario/eventos/cuarentena')).status,
    (await lectura(dir.page, '/inventario/resoluciones/skus?q=SKU')).status,
    (await comando(dir.page, '/inventario/resoluciones', {contract_version: '2', event_id: ev.id, expected_state_token: before,
      authorized_demand: [{work_id: ev.works[0], lines: [{sku_id: resina.id, quantity: '1', unit: resina.unit}]}], reason: 'manipulada'}, {key})).status,
    (await comando(dir.page, `/inventario/resoluciones/operaciones/${key}/cerrar`, {contract_version: '1', event_id: ev.id, reason: 'manipulada'})).status,
    (await lectura(dir.page, `/inventario/resoluciones/operaciones/${key}`)).status];
  assert.deepEqual(calls, [403, 403, 403, 403, 403, 403]);
  assert.deepEqual(await opsOf(U.tecnico, key), []);
  assert.deepEqual(await closures(key), []);
  assert.deepEqual(await resolutions(ev.id), []);
  assert.equal((await evento(ev.id)).token, before, 'evento intacto');
  assert.deepEqual(dir.errores, []);
});

test('B02 · rol retirado con la pantalla abierta (la respuesta tardía no repuebla) y sesión cerrada en otra pestaña (401)', {timeout: 120000}, async () => {
  const ev = F.crit[0];
  const cal = await login('calidad');
  assert.equal((await comando(admCmd.page, `/configuracion/usuarios/${U.calidad}/roles`, {role_id: rolAlmacen, miembro: true})).status, 200);
  assert.equal(await membership(U.calidad), 1);
  try {
    const p = cal.page;
    await openEvent(p, ev.id);
    const b = await barrier(p, '**/api/v1/inventario/eventos/**', u => u.pathname.endsWith('/auditoria'));
    try {
      await p.getByRole('button', {name: 'Consultar auditoría'}).click();
      await until(() => b.held.length === 1, 'auditoría retenida');
      assert.equal((await comando(admCmd.page, `/configuracion/usuarios/${U.calidad}/roles`, {role_id: rolAlmacen, miembro: false})).status, 200);
      assert.equal(await membership(U.calidad), 0);
      await p.getByRole('button', {name: 'Actualizar bandeja'}).click();
      await p.getByRole('alert', {name: 'Acceso denegado'}).waitFor();
      b.release(); await until(() => b.delivered === 1, 'respuesta tardía entregada'); await settle(p);
      assert.equal(await p.locator('[data-audit-id]').count(), 0, 'la respuesta tardía no repuebla datos');
      assert.equal(await p.locator('tbody tr').count(), 0);
      assert.equal(await p.getByRole('article').count(), 0);
    } finally {await b.remove();}
  } finally {
    if (await membership(U.calidad)) await comando(admCmd.page, `/configuracion/usuarios/${U.calidad}/roles`, {role_id: rolAlmacen, miembro: false});
  }
  // 401: Almacén cierra su sesión (POST /auth/logout, el mismo que usa el tablero) desde otra pestaña con la pantalla abierta.
  const alm2 = await login('almacen');
  await openEvent(alm2.page, ev.id);
  const other = await alm2.context.newPage();
  await other.goto(`${BASE}/inventario/cuarentena`);
  const out = await other.evaluate(async () => {
    const s = await (await fetch('/api/v1/session')).json();
    return (await fetch('/auth/logout', {method: 'POST', headers: {'X-CSRF-Token': s.csrf_token}})).status;
  });
  assert.equal(out, 204);
  await alm2.page.getByRole('button', {name: 'Actualizar evento'}).click();
  await alm2.page.getByRole('alert', {name: 'Sesión requerida'}).waitFor();
  assert.equal(await alm2.page.getByRole('article').count(), 0);
  assert.equal(await alm2.page.locator('tbody tr').count(), 0);
  assert.deepEqual([...cal.errores, ...alm2.errores], []);
});

// ── F5 · concesión individual y revocable de inventario.resolver con el rol real «Almacén» ──────────────────────────
const demandaResina = (ev, token, reason) => ({contract_version: '2', event_id: ev.id, expected_state_token: token,
  authorized_demand: [{work_id: ev.works[0], lines: [{sku_id: resina.id, quantity: '1', unit: resina.unit}]}], reason});
async function prepare(page, reason) {
  await panel(page).getByRole('button', {name: 'Preparar resolución', exact: true}).click();
  const d = page.getByRole('group', {name: 'Borrador de resolución'});
  await d.waitFor();
  assert.equal(await d.getByRole('checkbox', {name: 'Incluir trabajo 1', exact: true}).isChecked(), true, 'el trabajo que requiere cobertura viene incluido');
  await d.getByLabel('Buscar SKU', {exact: true}).fill('SKU-RESINA');
  await d.getByRole('button', {name: 'Buscar', exact: true}).click();
  await d.getByRole('button', {name: 'Añadir SKU-RESINA', exact: true}).click();
  await d.getByLabel('Cantidad de SKU-RESINA en trabajo 1', {exact: true}).fill('1');
  await d.getByLabel('Motivo de la resolución', {exact: true}).fill(reason);
  await d.getByRole('button', {name: 'Revisar resolución', exact: true}).click();
  await page.getByRole('group', {name: 'Resumen de la resolución'}).waitFor();
}
const denied = async who => [(await lectura(who.page, '/inventario/eventos/cuarentena')).status, (await lectura(who.page, `/inventario/eventos/${F.ev1.id}`)).status];
let keyE;

test('F5-A · sin concesión: la navegación no ofrece la pantalla y el servidor rechaza consulta y autorización, sin efectos', {timeout: 60000}, async () => {
  assert.equal(await membership(U.coordinador), 0);
  const key = randomUUID();
  const s = [...await denied(coo), (await comando(coo.page, '/inventario/resoluciones', demandaResina(F.ev1, (await evento(F.ev1.id)).token, 'A sin permiso'), {key})).status];
  assert.deepEqual(s, [403, 403, 403]);
  assert.deepEqual(await opsOf(U.coordinador, key), []);
  assert.deepEqual(await resolutions(F.ev1.id), []);
  await coo.page.goto(`${BASE}/ordenes`);
  await coo.page.getByRole('navigation', {name: 'Módulos principales'}).waitFor();
  assert.equal(await coo.page.getByRole('link', {name: 'Cuarentena de inventario'}).count(), 0);
  await coo.page.goto(`${BASE}/inventario/cuarentena`);
  await coo.page.getByRole('alert', {name: 'Acceso denegado'}).waitFor();
});

test('F5-B · concesión desde Configuración (interfaz): acceso y autorización permitidos; procesamiento por el despachador, reservas y auditoría', {timeout: 120000}, async () => {
  const p = admCmd.page;
  await p.goto(`${BASE}/`);
  await abrirModulo(p, 'Configuración');
  await p.getByRole('complementary').filter({has: p.getByPlaceholder('Buscar configuración…')}).getByRole('button', {name: 'Usuarios, roles y permisos', exact: true}).click();
  const usuarios = p.getByRole('region', {name: 'Usuarios del laboratorio'});
  await usuarios.getByRole('button', {name: 'Acciones de Luis Torres · Coordinación SINTÉTICO'}).click();
  await p.getByRole('menuitem', {name: 'Gestionar roles…'}).click();
  const dlg = p.getByRole('dialog');
  await dlg.getByRole('checkbox', {name: 'Almacén', exact: true}).click();
  await dlg.getByRole('button', {name: /Aplicar 1 cambio/}).click();
  await p.locator('[data-sonner-toast]').getByText('Roles actualizados').first().waitFor();
  assert.equal(await membership(U.coordinador), 1, 'concesión individual: el rol «Almacén» asignado solo a Coordinación');
  const page = coo.page;
  await page.goto(`${BASE}/inventario/cuarentena`);
  await page.getByRole('link', {name: `Abrir evento ${F.ev1.id}`}).click();
  await page.getByRole('article', {name: `Evento ${F.ev1.id}`}).waitFor();
  await prepare(page, `receta faltante cubierta · e2e F5 ${TAG}`);
  await panel(page).getByRole('button', {name: 'Autorizar resolución', exact: true}).click();
  await waitPhase(page, 'confirmada');
  assert.ok((await panel(page).innerText()).includes('Resolución autorizada (versión 1); consulta el estado de procesamiento.'));
  assert.deepEqual((await resolutions(F.ev1.id)).map(x => [x.version, x.authorized_by]), [[1, U.coordinador]]);
  // Procesamiento por el despachador de la API (orden aprobada: reserva con la versión autorizada).
  await until(async () => (await evento(F.ev1.id)).published_at, 'procesamiento del evento reanudado', 30000, 250);
  const rs = await sqlReservations(F.ev1.id);
  assert.deepEqual(rs.map(r => r.q), ['1.0000']);
  await page.reload();
  await page.getByRole('article', {name: `Evento ${F.ev1.id}`}).waitFor();
  await page.getByRole('button', {name: 'Consultar reservas'}).click();
  await region(page, 'Reservas del evento').locator(`tr[data-reservation-id="${rs[0].id}"]`).waitFor();
  const audit = region(page, 'Auditoría de reanudaciones');
  await audit.getByRole('button', {name: 'Consultar auditoría', exact: true}).click();
  await audit.getByText(`e2e F5 ${TAG}`, {exact: false}).first().waitFor();
  assert.deepEqual(coo.errores, []);
});

test('F5-C · actor de control (Técnico) sin concesión: continúa sin acceso', {timeout: 60000}, async () => {
  const tec = await login('tecnico');
  const key = randomUUID();
  const s = [...await denied(tec), (await comando(tec.page, '/inventario/resoluciones', demandaResina(F.ev2, (await evento(F.ev2.id)).token, 'C control'), {key})).status];
  assert.deepEqual(s, [403, 403, 403]);
  assert.deepEqual(await opsOf(U.tecnico, key), []);
  assert.equal(await membership(U.tecnico), 0);
});

test('F5-E (preparación) · intención pendiente: la petición se retiene en el navegador y nunca llega al servidor', {timeout: 60000}, async () => {
  const page = coo.page;
  await openEvent(page, F.ev2.id);
  await prepare(page, 'intención pendiente · e2e F5');
  let held = null, open, settled;
  const gate = new Promise(x => {open = x;}), done = new Promise(x => {settled = x;});
  const handler = async route => {held = route.request(); try {await gate; await route.abort('failed').catch(() => {});} finally {settled();}};
  await page.route('**/api/v1/inventario/resoluciones', handler);
  try {
    await panel(page).getByRole('button', {name: 'Autorizar resolución', exact: true}).click();
    await until(() => held, 'POST retenido');
  } finally {open(); if (held) await done; await page.unroute('**/api/v1/inventario/resoluciones', handler);}
  keyE = held.headers()['idempotency-key'];
  await waitPhase(page, 'incierto');
  assert.deepEqual(await opsOf(U.coordinador, keyE), [], 'nunca llegó al servidor');
  assert.ok((await refs(page)).some(r => r.operation_id === keyE), 'referencia local guardada antes del envío');
});

test('F5-G y F5-D · una autorización en curso termina antes de que la revocación confirme; después, todo se rechaza', {timeout: 90000}, async () => {
  const holder = await db.connect();
  let post, revoke;
  const observed = {};
  try {
    await holder.query('BEGIN');
    await holder.query('SELECT 1 FROM business_events WHERE laboratory_id=$1 AND id=$2 FOR UPDATE', [L, F.ev3.id]);
    const hp = (await holder.query('SELECT pg_backend_pid() AS p')).rows[0].p;
    post = comando(coo.page, '/inventario/resoluciones', demandaResina(F.ev3, (await evento(F.ev3.id)).token, 'en curso · e2e F5'));
    const authPid = await until(async () => (await q('SELECT pid FROM pg_stat_activity WHERE datname=current_database() AND $1=ANY(pg_blocking_pids(pid))', [hp]))[0]?.pid,
      'autorización en curso esperando el evento');
    revoke = comando(admCmd.page, `/configuracion/usuarios/${U.coordinador}/roles`, {role_id: rolAlmacen, miembro: false});
    await until(async () => (await q(`SELECT 1 FROM pg_stat_activity WHERE datname=current_database() AND $1=ANY(pg_blocking_pids(pid))
      AND query ILIKE '%admin_set_role_membership%'`, [authPid])).length === 1, 'revocación esperando a la autorización en curso');
    observed.revocacion_espera = true;
  } finally {await holder.query('ROLLBACK'); holder.release();}
  const pr = await post;
  assert.equal(pr.status, 200, 'la autorización iniciada con permiso confirma');
  const rv = await revoke;
  assert.equal(rv.status, 200, JSON.stringify(rv.body));
  assert.equal(await membership(U.coordinador), 0);
  assert.deepEqual((await resolutions(F.ev3.id)).map(x => x.version), [1]);
  const key = randomUUID();
  const s = [...await denied(coo), (await comando(coo.page, '/inventario/resoluciones', demandaResina(F.ev2, (await evento(F.ev2.id)).token, 'D tras revocar'), {key})).status];
  assert.deepEqual(s, [403, 403, 403]);
  assert.deepEqual(await opsOf(U.coordinador, key), []);
  assert.deepEqual((await resolutions(F.ev1.id)).map(x => x.version), [1], 'la autorización confirmada de ev1 permanece (sin revocación retroactiva)');
  console.log('F5-G', JSON.stringify({...observed, autorizacion: pr.status, revocacion: rv.status}));
});

test('F5-E · tras revocar: la intención conserva su referencia pero no puede consultarse ni cerrarse', {timeout: 60000}, async () => {
  const page = coo.page;
  await page.reload();
  await page.getByRole('alert', {name: 'Acceso denegado'}).waitFor();
  assert.ok((await refs(page)).some(r => r.operation_id === keyE), 'referencia local conservada');
  const consult = (await lectura(page, `/inventario/resoluciones/operaciones/${keyE}`)).status;
  const close = (await comando(page, `/inventario/resoluciones/operaciones/${keyE}/cerrar`, {contract_version: '1', event_id: F.ev2.id, reason: 'cierre sin permiso'})).status;
  assert.deepEqual([consult, close], [403, 403]);
  assert.deepEqual(await closures(keyE), []);
});

test('F5-F · restitución explícita: la intención se recupera (resultado no determinado) y se cierra, sin duplicar efectos; revocación final', {timeout: 90000}, async () => {
  assert.equal((await comando(admCmd.page, `/configuracion/usuarios/${U.coordinador}/roles`, {role_id: rolAlmacen, miembro: true})).status, 200);
  try {
    const page = coo.page;
    await openEvent(page, F.ev2.id);
    await waitPhase(page, 'incierto');
    await panel(page).getByText('El servidor aún no tiene un resultado para esta intención (resultado todavía no determinado).').waitFor();
    await panel(page).getByRole('button', {name: 'Cerrar intención…'}).click();
    await panel(page).getByLabel('Motivo del cierre', {exact: true}).fill('intención recuperada tras restituir · e2e F5');
    await panel(page).getByRole('button', {name: 'Confirmar cierre de la intención'}).click();
    await waitPhase(page, 'cerrada');
    assert.deepEqual(await opsOf(U.coordinador, keyE), []);
    assert.deepEqual(await closures(keyE), [{actor_id: U.coordinador, event_id: F.ev2.id, reason: 'intención recuperada tras restituir · e2e F5'}]);
    assert.deepEqual(await resolutions(F.ev2.id), []);
    assert.deepEqual((await resolutions(F.ev1.id)).map(x => x.version), [1]);
    assert.deepEqual((await resolutions(F.ev3.id)).map(x => x.version), [1]);
    assert.deepEqual(await refs(page), [], 'referencia olvidada tras el resultado definitivo');
    assert.deepEqual(coo.errores, []);
  } finally {
    assert.equal((await comando(admCmd.page, `/configuracion/usuarios/${U.coordinador}/roles`, {role_id: rolAlmacen, miembro: false})).status, 200);
    assert.equal(await membership(U.coordinador), 0, 'la prueba termina sin concesión');
  }
});
