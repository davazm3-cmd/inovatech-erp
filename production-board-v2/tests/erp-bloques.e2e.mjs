// Bloques B a G (docs/ERP-PENDIENTES.md): recorridos de interfaz con inicio de sesión real en Keycloak, llamadas a la API con
// la sesión del navegador (casos permitidos y denegados) y consulta a la base. MODIFICA datos: solo contra una base de
// PRUEBA, con el arnés aislado:
//   node dev/erp/entorno-prueba.mjs --caso bloques --web 3023 --api 3123 -- node --test --test-concurrency=1 tests/erp-bloques.e2e.mjs
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {chromium} from 'playwright';
import {abrirModulo, abrirVistaFinanzas} from './_modulos.mjs';
import {hexAHsl} from '../apps/web/src/lib/marca.js';
import {demandSnapshot} from '../apps/api/src/inventory.js';
import {almacenPredeterminado} from '../apps/api/src/almacen.js';
import {LAB_ID} from '../apps/api/src/config.js';

import {abrirVistaProduccion, BUSCAR_ORDENES, BUSCAR_TABLERO} from './_produccion.mjs';
import {fecha} from '../apps/web/src/lib/fechas.js';
import {darPagosYCostos, quitarPagosYCostos} from './_pagos-costos.mjs';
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
const tag = randomUUID().slice(0, 6).toUpperCase();
let browser;
// Recepción ya no trae «Pagos y costos» de fábrica (David, 2026-12-08): esta prueba se lo da como lo haría el administrador.
before(async () => { await darPagosYCostos(db);browser = await chromium.launch();});
after(async () => { await quitarPagosYCostos(db);await browser?.close(); await db.end();});

async function login(usuario) {
  const context = await browser.newContext({viewport: {width: 1500, height: 950}, locale: 'es-MX'});
  const page = await context.newPage();
  const errores = [];
  page.on('pageerror', e => errores.push(String(e)));
  await page.goto(`${BASE}/`);
  await page.waitForURL(u => new URL(u).port === OIDC_PORT);
  await page.fill('#username', usuario);
  await page.fill('#password', 'Sintetico-local-123!');
  await page.click('#kc-login');
  await page.waitForURL(u => u.toString().startsWith(BASE));
  await page.waitForSelector('[data-testid="aviso-entorno"]', {timeout: 30000});
  return {context, page, errores};
}
// Comando con la sesión del navegador (CSRF + clave de idempotencia); devuelve la clave para buscarla en `operations`.
const comando = (page, path, body, {method = 'POST', headers = {}} = {}) => page.evaluate(async ({path, body, method, headers}) => {
  const s = await (await fetch('/api/v1/session')).json();
  const key = crypto.randomUUID();
  const r = await fetch(`/api/v1${path}`, {method, headers: {'Content-Type': 'application/json', 'X-CSRF-Token': s.csrf_token, 'Idempotency-Key': key, ...headers},
    body: JSON.stringify(body)});
  return {status: r.status, body: await r.json().catch(() => null), key};
}, {path, body, method, headers});
const lectura = (page, path) => page.evaluate(async (p) => {
  const r = await fetch(`/api/v1${p}`);
  return {status: r.status, body: await r.json().catch(() => null)};
}, path);
const operaciones = async key => (await q('SELECT count(*)::int AS n FROM operations WHERE operation_id=$1', [key]))[0].n;
// D1 (David, 2026-10-04): la reserva nace al aprobar. Aprobación por la API con la fecha compromiso sugerida.
async function aprobarPorApi(page, orderId) {
  const cot = (await lectura(page, `/tablero/ordenes/${orderId}/cotizacion`)).body;
  const [{revision}] = await q('SELECT revision::text FROM order_admin WHERE order_id=$1', [orderId]);
  return comando(page, `/tablero/ordenes/${orderId}/aprobacion`, {expected_revision: revision, priority: 'normal', committed_due_date: cot.suggested_committed_due_date});
}
const sinPublicar = async orderId => (await q('SELECT count(*)::int AS n FROM business_events WHERE order_id=$1 AND published_at IS NULL', [orderId]))[0].n === 0;
async function abrirOrden(page, folio) {
  await page.getByPlaceholder(BUSCAR_ORDENES).fill(folio);
  await page.locator('table tbody tr').filter({hasText: folio}).first().click();
  await page.getByRole('dialog').filter({hasText: folio}).getByText('Progreso productivo').first().waitFor({timeout: 20000});
}
// La orden de la Captura aún no aprobada no tiene «Progreso productivo»: basta su detalle abierto.
async function abrirDetalle(page, folio) {
  await page.keyboard.press('Escape');
  await page.getByRole('dialog').first().waitFor({state: 'hidden'});
  await page.getByPlaceholder(BUSCAR_ORDENES).fill(folio);
  await page.locator('table tbody tr').filter({hasText: folio}).first().click();
  await page.getByRole('dialog').filter({hasText: folio}).waitFor({timeout: 20000});
}
async function esperar(condicion, mensaje, ms = 30000) {
  const fin = Date.now() + ms;
  while (Date.now() < fin) { if (await condicion()) return; await new Promise(r => setTimeout(r, 500)); }
  assert.fail(mensaje);
}
// La Captura solo duplica órdenes capturadas en ella (capture_schema='captura-v1'; #219): «Duplicar» se comprueba sobre una orden
// registrada por la Captura, con la ventana de duplicados SINTÉTICA que exige el envío (como ordenDeCaptura de erp-browser.e2e.mjs).
async function ordenDeCaptura(page, contexto) {
  const c = await db.connect();
  try {
    await c.query('BEGIN');
    if ((await c.query(`SELECT 1 FROM settings_current WHERE laboratory_id=$1 AND scope='ordenes.duplicados'`, [LAB_ID])).rowCount === 0) {
      const op = randomUUID(), admin = 'a0000000-0000-4000-8000-000000000001';
      await c.query(`INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash) VALUES($1,$2,$3,'guardarConfiguracion','VENTANA-SINTETICA-DUPLICAR')`, [LAB_ID, admin, op]);
      await c.query(`INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason)
        VALUES($1,'ordenes.duplicados',(SELECT coalesce(max(revision),0)+1 FROM settings_versions WHERE laboratory_id=$1 AND scope='ordenes.duplicados'),$2,$3,$4,'Ventana SINTÉTICA de navegador')`,
        [LAB_ID, {valor: 24, unidad: 'horas'}, admin, op]);
      await c.query(`INSERT INTO settings_current(laboratory_id,scope,revision) SELECT $1,'ordenes.duplicados',max(revision) FROM settings_versions WHERE laboratory_id=$1 AND scope='ordenes.duplicados'`, [LAB_ID]);
      await c.query(`UPDATE operations SET status='confirmed',http_status=200,result='{}' WHERE laboratory_id=$1 AND operation_id=$2`, [LAB_ID, op]);
    }
    await c.query('COMMIT');
  } catch (e) {await c.query('ROLLBACK'); throw e;} finally {c.release();}
  const [{id: item}] = await q(`SELECT i.id FROM catalog_items i JOIN catalog_item_versions v ON (v.laboratory_id,v.item_id,v.version)=(i.laboratory_id,i.id,i.current_version)
    WHERE v.display_name='Corona (ejemplo)'`);
  const [{customer_id: cliente, dentista}] = await q(`SELECT cp.customer_id, (SELECT d.id FROM customer_dentists cd JOIN dentists d ON d.id=cd.dentist_id
    WHERE cd.customer_id=cp.customer_id AND cd.active AND d.active ORDER BY d.display_name, d.id LIMIT 1) AS dentista FROM customer_profiles cp WHERE cp.code='CLN-001'`);
  const paciente = `Paciente ${tag} Duplicar · SINTÉTICO`;
  const id = await page.evaluate(async ({contexto, item, cliente, dentista, paciente}) => {
    const s = await (await fetch('/api/v1/session')).json();
    const h = {'Content-Type': 'application/json', 'X-CSRF-Token': s.csrf_token, 'X-Order-Context': contexto};
    const llamar = async (method, path, body) => {
      const r = await fetch(`/api/v1${path}`, {method, headers: {...h, 'Idempotency-Key': crypto.randomUUID()}, body: body && JSON.stringify(body)});
      const json = await r.json();
      if (!r.ok) throw new Error(`${method} ${path}: ${r.status} ${JSON.stringify(json)}`);
      return json;
    };
    const {order_id: id} = await llamar('POST', '/captura/ordenes', {contract_version: '2', context_id: contexto, customer_id: cliente,
      header: {patient_reference: paciente, requesting_dentist_id: dentista, dentition: 'adulta', received_at: null, requested_due_date: null, instructions: null},
      tooth_states: [], sent_items: [], works: [{client_work_key: crypto.randomUUID(), catalog_item_id: item, catalog_item_version: '1', quantity: '1',
        description: null, instructions: 'Instrucciones Duplicar SINTÉTICAS', requested_due_date: null,
        lines: [{line_no: 1, line_key: crypto.randomUUID(), catalog_item_id: item, catalog_item_version: '1', restoration_kind: 'definitiva',
          clinical_data: {}, teeth: [{tooth: 11, role: 'unidad'}], connectors: []}]}]});
    await llamar('POST', `/captura/ordenes/${id}/escaneos`, {context_id: contexto, url: 'https://example.com/escaneo-duplicar-sintetico', replaces_link_id: null});
    const dto = await fetch(`/api/v1/captura/ordenes/${id}`, {headers: h}).then(r => r.json());
    const archivos = await (await fetch(`/api/v1/archivos?entidad=orden&id=${id}&incluir_retirados=1`, {headers: h})).json();
    const enlaces = await (await fetch(`/api/v1/captura/ordenes/${id}/escaneos`, {headers: h})).json();
    await llamar('POST', `/captura/ordenes/${id}/enviar`, {context_id: contexto, expected_revision: dto.revision,
      attachment_ids: (archivos.items ?? []).filter(a => !a.withdrawn).map(a => a.id), scan_link_ids: (enlaces.items ?? []).filter(l => l.current).map(l => l.id)});
    return id;
  }, {contexto, item, cliente, dentista, paciente});
  const [oa] = await q('SELECT folio FROM order_admin WHERE order_id=$1', [id]);
  return {id, folio: oa.folio};
}
// Alta real (contrato 2) con la sesión de Recepción en su contexto del cliente; el despachador de la API reserva la receta.
async function capturar(page, {customerCode = 'CLN-001', variant = 'Corona de zirconio · EJEMPLO', variants = [variant], patient}) {
  const yo = (await lectura(page, '/session')).body.user_id;
  const [ctx] = await q(`SELECT oc.id AS context_id,cp.customer_id FROM order_contexts oc JOIN customer_profiles cp ON cp.laboratory_id=oc.laboratory_id
    WHERE oc.user_id=$1 AND oc.kind='lab_staff' AND oc.capture_duty='reception' AND cp.code=$2`, [yo, customerCode]);
  const [dentista] = await q('SELECT dentist_id FROM customer_dentists WHERE customer_id=$1 AND active ORDER BY dentist_id LIMIT 1', [ctx.customer_id]);
  const works = [];
  for (const v of variants) {
    const [it] = await q(`SELECT i.id,i.category,i.current_version::text AS version,v.unit,v.details_schema_version FROM catalog_items i
      JOIN catalog_item_versions v ON (v.laboratory_id,v.item_id,v.version)=(i.laboratory_id,i.id,i.current_version) WHERE v.display_name=$1`, [v]);
    works.push({client_work_key: randomUUID(), category: it.category, catalog_item_id: it.id, catalog_item_version: it.version, quantity: '1', unit: it.unit,
      details_schema_version: it.details_schema_version, details: {}});
  }
  const r = await comando(page, '/orders', {contract_version: '2', customer_id: ctx.customer_id, context_id: ctx.context_id,
    header: {patient_reference: patient, requesting_dentist_id: dentista.dentist_id}, works}, {headers: {'X-Order-Context': ctx.context_id}});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const [oa] = await q('SELECT folio FROM order_admin WHERE order_id=$1', [r.body.order_id]);
  await emitirDemandaLegada(r.body.order_id, r.body.operation_id, yo);
  await esperar(async () => (await q('SELECT count(*)::int AS n FROM business_events WHERE order_id=$1 AND published_at IS NULL', [r.body.order_id]))[0].n === 0,
    'el despachador procesa la demanda de la orden');
  return {id: r.body.order_id, folio: oa.folio, ctx};
}

test('B · corregir y reenviar: Recepción corrige desde el tablero la orden devuelta; quien no captura no ve la acción y la API lo rechaza sin escribir', async () => {
  const rec = await login('recepcion');
  const orden = await capturar(rec.page, {patient: `Paciente ${tag} B · SINTÉTICO`});
  const [w] = await q('SELECT id FROM works WHERE order_id=$1', [orden.id]);
  // D1: la captura congela la demanda (disco y colorante) sin reservar; la reserva nace al aprobar.
  assert.equal((await q('SELECT count(*)::int AS n FROM stock_reservations WHERE work_id=$1', [w.id]))[0].n, 0, 'en revisión no se reserva');
  const [dem] = await q("SELECT jsonb_array_length(content->'demand'->0->'lines') AS n FROM business_events WHERE order_id=$1 AND type='orden_enviada'", [orden.id]);
  assert.equal(dem.n, 2, 'la captura congeló la demanda de disco y colorante');

  // Coordinación la devuelve desde la interfaz.
  const coord = await login('coordinador');
  await abrirOrden(coord.page, orden.folio);
  await coord.page.getByRole('button', {name: 'Revisar'}).click();
  const dialogo = coord.page.getByRole('dialog').filter({hasText: `Revisión de ${orden.folio}`});
  await dialogo.getByRole('button', {name: 'Requiere corrección'}).click();
  const observacion = `La cantidad es 2 coronas (e2e ${tag})`;
  await dialogo.getByPlaceholder('Qué falta o qué se debe corregir').fill(observacion);
  await dialogo.getByRole('button', {name: 'Devolver con observaciones'}).click();
  await coord.page.waitForSelector(`text=${orden.folio} devuelta con observaciones`);
  assert.deepEqual(coord.errores, []);

  // Denegado: el técnico no ve «Corregir y reenviar» y la API le responde 403 sin registrar la operación.
  const tec = await login('tecnico');
  await abrirOrden(tec.page, orden.folio);
  assert.equal(await tec.page.getByTestId('corregir-reenviar').count(), 0);
  const [{revision}] = await q('SELECT revision::text FROM order_admin WHERE order_id=$1', [orden.id]);
  const huella = async () => (await q(`SELECT (SELECT revision::text FROM orders WHERE id=$1) AS rev,(SELECT review_status FROM order_admin WHERE order_id=$1) AS estado,
    (SELECT count(*)::int FROM work_versions WHERE work_id=$2) AS versiones,(SELECT count(*)::int FROM stock_reservations WHERE work_id=$2 AND status='cancelada') AS canceladas`,
  [orden.id, w.id]))[0];
  const antes = await huella();
  const [it] = await q(`SELECT i.id,i.category,i.current_version::text AS version,v.unit,v.details_schema_version FROM catalog_items i
    JOIN catalog_item_versions v ON (v.laboratory_id,v.item_id,v.version)=(i.laboratory_id,i.id,i.current_version) WHERE v.display_name='Corona de zirconio · EJEMPLO'`);
  const no = await comando(tec.page, `/orders/${orden.id}`, {contract_version: '2', customer_id: orden.ctx.customer_id, context_id: orden.ctx.context_id,
    expected_revision: revision, reason: 'Sin permiso (e2e)', works: [{work_id: w.id, category: it.category, catalog_item_id: it.id, catalog_item_version: it.version,
      quantity: '2', unit: it.unit, details_schema_version: it.details_schema_version}]}, {method: 'PATCH', headers: {'X-Order-Context': orden.ctx.context_id}});
  assert.equal(no.status, 403, JSON.stringify(no.body));
  assert.deepEqual(await huella(), antes);
  assert.equal(await operaciones(no.key), 0);
  assert.deepEqual(tec.errores, []);
  await tec.context.close();

  // Permitido: Recepción abre la orden en el tablero, ve las observaciones, corrige la cantidad y reenvía.
  await rec.page.reload();
  await rec.page.waitForSelector('[data-testid="aviso-entorno"]');
  await abrirOrden(rec.page, orden.folio);
  await rec.page.getByTestId('corregir-reenviar').click();
  await rec.page.getByRole('heading', {name: `Corregir y reenviar la orden ${orden.folio}`}).waitFor({timeout: 30000});
  assert.equal((await rec.page.getByTestId('correccion-observaciones').innerText()).trim(), observacion);
  await rec.page.getByLabel('Corregir el trabajo 1').check();
  await rec.page.getByLabel('Cantidad del trabajo 1').fill('2');
  await rec.page.getByLabel('Motivo de la corrección').fill(`Cantidad corregida según la observación (e2e ${tag})`);
  await rec.page.getByRole('button', {name: 'Enviar corrección y reenviar a revisión'}).click();
  await rec.page.getByText(`Orden ${orden.folio} corregida y reenviada a revisión.`).waitFor();
  const [tras] = await q(`SELECT oa.review_status,w.work_revision::text AS rev,v.quantity::text AS cantidad FROM order_admin oa JOIN works w ON w.order_id=oa.order_id
    JOIN work_versions v ON (v.work_id,v.work_revision)=(w.id,w.work_revision) WHERE oa.order_id=$1`, [orden.id]);
  assert.deepEqual(tras, {review_status: 'en_revision', rev: '2', cantidad: '2'});
  await esperar(() => sinPublicar(orden.id), 'el despachador procesa la demanda corregida');
  assert.equal((await q('SELECT count(*)::int AS n FROM stock_reservations WHERE work_id=$1', [w.id]))[0].n, 0, 'la demanda corregida aún no se reserva');
  assert.deepEqual(rec.errores, []);
  await rec.context.close();

  // Vuelve a la bandeja de revisión: Coordinación la ve con «Revisar».
  // El panel de la orden vive en la dirección (?registro=<folio>, fase 1 de paneles, David 2026-12-05): recargar lo vuelve a abrir.
  await coord.page.reload();
  await coord.page.waitForSelector('[data-testid="aviso-entorno"]');
  assert.match(coord.page.url(), new RegExp(`registro=${orden.folio}`));
  await coord.page.getByRole('dialog').filter({hasText: orden.folio}).getByText('Progreso productivo').first().waitFor({timeout: 20000});
  await coord.page.getByRole('button', {name: 'Revisar'}).waitFor();
  // D1: al aprobarla se reserva la demanda corregida (2 coronas).
  const ap = await aprobarPorApi(coord.page, orden.id);
  assert.equal(ap.status, 200, JSON.stringify(ap.body));
  const nuevas = await q("SELECT quantity::text AS q FROM stock_reservations WHERE work_id=$1 AND status<>'cancelada' ORDER BY quantity", [w.id]);
  assert.deepEqual(nuevas.map(r => r.q), ['0.4000', '2.0000']);
  assert.deepEqual(coord.errores, []);
  await coord.context.close();
});

test('C · cambiar fechas: Coordinación cambia la fecha deseada y la de recepción con cobertura por trabajo y motivo; el técnico no ve la acción y la API lo rechaza', async () => {
  const [orden] = await q(`SELECT oa.order_id AS id,oa.folio FROM order_admin oa WHERE oa.review_status='en_revision' AND oa.delivered_at IS NULL
    ORDER BY (SELECT count(*) FROM works w WHERE w.order_id=oa.order_id) DESC,oa.folio_number LIMIT 1`);
  assert.ok(orden, 'una orden en revisión');
  const works = await q('SELECT id,position FROM works WHERE order_id=$1 ORDER BY position', [orden.id]);
  const huella = async () => (await q(`SELECT (SELECT header_revision::text FROM orders WHERE id=$1) AS hrev,(SELECT count(*)::int FROM order_header_changes WHERE order_id=$1) AS cambios`,
    [orden.id]))[0];

  // Denegado: el técnico no ve la acción y la API le responde 403 sin registrar la operación.
  const tec = await login('tecnico');
  await abrirOrden(tec.page, orden.folio);
  assert.equal(await tec.page.getByRole('button', {name: 'Cambiar fechas'}).count(), 0);
  const antes = await huella();
  const [{revision}] = await q('SELECT revision::text FROM order_admin WHERE order_id=$1', [orden.id]);
  const no = await comando(tec.page, `/tablero/ordenes/${orden.id}/cabecera`, {expected_revision: revision, requested_due_date: '2099-01-01', reason: 'Sin permiso (e2e)',
    coverage: works.map(w => ({work_id: w.id, affected: false, justification: 'No aplica'}))});
  assert.equal(no.status, 403, JSON.stringify(no.body));
  assert.deepEqual(await huella(), antes);
  assert.equal(await operaciones(no.key), 0);
  assert.deepEqual(tec.errores, []);
  await tec.context.close();

  // Permitido: Coordinación, desde la hoja de la orden.
  const coord = await login('coordinador');
  await abrirOrden(coord.page, orden.folio);
  await coord.page.getByRole('button', {name: 'Cambiar fechas'}).click();
  const dlg = coord.page.getByRole('dialog').filter({hasText: `Cambiar fechas de ${orden.folio}`});
  await dlg.getByLabel('Fecha deseada', {exact: true}).fill('2099-04-15');
  await dlg.getByLabel('Fecha de recepción (hora local)').fill('2026-10-02T10:15');
  const guardar = dlg.getByRole('button', {name: 'Guardar fechas'});
  await dlg.getByLabel('Motivo', {exact: true}).fill(`El cliente aclaró la fecha que pidió (e2e ${tag})`);
  await dlg.getByLabel('Justificación del impacto').fill('Las fechas no cambian el diseño, el material ni la ruta');
  assert.equal(await guardar.isDisabled(), true, 'sin confirmar cada trabajo no se guarda');
  for (const w of works) await dlg.getByLabel(`No afecta al trabajo ${w.position}`).check();
  await guardar.click();
  await coord.page.waitForSelector(`text=${orden.folio}: fechas actualizadas`);
  const esperado = await coord.page.evaluate(() => new Date('2026-10-02T10:15').toISOString());
  const [h] = await q(`SELECT h.requested_due_date::text AS f,to_char(h.received_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS rec FROM orders o
    JOIN order_header_versions h ON (h.order_id,h.header_revision)=(o.id,o.header_revision) WHERE o.id=$1`, [orden.id]);
  assert.deepEqual(h, {f: '2099-04-15', rec: esperado});
  const [cambio] = await q(`SELECT c.classification,c.reason,(SELECT count(*)::int FROM order_header_change_works x WHERE x.change_id=c.id AND NOT x.affected) AS cubiertos
    FROM order_header_changes c WHERE c.order_id=$1`, [orden.id]);
  assert.deepEqual(cambio, {classification: 'administrativa', reason: `El cliente aclaró la fecha que pidió (e2e ${tag})`, cubiertos: works.length});
  // Visible: la hoja muestra la fecha deseada nueva y la actividad registra el cambio.
  await coord.page.getByRole('dialog').filter({hasText: orden.folio}).getByText(fecha('2099-04-15')).waitFor();
  const act = await lectura(coord.page, `/tablero/ordenes/${orden.id}/actividad`);
  assert.ok(act.body.items.some(e => e.type === 'cabecera_actualizada' && e.detail.includes(tag)));
  assert.deepEqual(coord.errores, []);
  await coord.context.close();
});

test('E · retirar precio: Administración lo retira con motivo desde Configuración; la revisión lo muestra sin precio; recapturarlo lo reactiva; Finanzas no puede', async () => {
  const rec = await login('recepcion');
  const orden = await capturar(rec.page, {variant: 'Puente de zirconio · EJEMPLO', patient: `Paciente ${tag} E · SINTÉTICO`});
  await rec.context.close();
  const adm = await login('admin-lab');
  const cot = (await lectura(adm.page, `/tablero/ordenes/${orden.id}/cotizacion`)).body;
  assert.ok(cot.pricing.total, 'la variante tiene precio en la lista del cliente');
  const listId = cot.pricing.price_list_id;
  const [lista] = await q('SELECT name FROM price_lists WHERE id=$1', [listId]);
  const [item] = await q(`SELECT i.id FROM catalog_items i JOIN catalog_item_versions v ON (v.laboratory_id,v.item_id,v.version)=(i.laboratory_id,i.id,i.current_version)
    WHERE v.display_name='Puente de zirconio · EJEMPLO'`);
  const fila = async () => (await q(`SELECT price::text AS price,revision::text AS revision,retired_at IS NOT NULL AS retirado,retire_reason FROM price_list_items
    WHERE price_list_id=$1 AND catalog_item_id=$2`, [listId, item.id]))[0];
  const antes = await fila();

  // Denegado: Finanzas ve importes pero no gestiona la configuración.
  const fin = await login('finanzas');
  const no = await comando(fin.page, '/configuracion/precios/retiro', {reason: 'Sin permiso (e2e)', retiros: [{price_list_id: listId, catalog_item_id: item.id, expected_revision: antes.revision}]});
  assert.equal(no.status, 403, JSON.stringify(no.body));
  assert.equal(await operaciones(no.key), 0);
  assert.deepEqual(await fila(), antes);
  await fin.context.close();

  // Permitido: Administración, desde Configuración › Precios.
  await abrirModulo(adm.page, 'Configuración');
  await adm.page.getByRole('complementary').filter({has: adm.page.getByPlaceholder('Buscar configuración…')}).getByRole('button', {name: 'Precios', exact: true}).click();
  const listas = adm.page.getByRole('region', {name: 'Listas de precios'});
  await listas.getByRole('button', {name: 'Retirar precio de Puente de zirconio · EJEMPLO'}).click();
  const dlg = adm.page.getByRole('dialog').filter({hasText: 'Retirar precio de Puente de zirconio · EJEMPLO'});
  await dlg.getByLabel(`Retirar de ${lista.name}`).check();
  const motivo = `Variante fuera de esta lista (e2e ${tag})`;
  await dlg.getByLabel('Motivo').fill(motivo);
  await dlg.getByRole('button', {name: 'Retirar precio', exact: true}).click();
  await adm.page.locator('[data-sonner-toast]').getByText('Precio retirado').first().waitFor();
  const retirada = await fila();
  assert.deepEqual([retirada.retirado, retirada.retire_reason, retirada.price], [true, motivo, antes.price]);
  const celda = listas.getByLabel(`Precio de Puente de zirconio · EJEMPLO en ${lista.name}`);
  await listas.locator(`input[data-retirado="si"][aria-label="Precio de Puente de zirconio · EJEMPLO en ${lista.name}"]`).waitFor();
  assert.deepEqual([await celda.getAttribute('data-retirado'), await celda.getAttribute('placeholder'), await celda.inputValue()], ['si', 'Retirado', '']);

  // La revisión de la orden lo muestra sin precio.
  await abrirModulo(adm.page, 'Órdenes de trabajo');
  await abrirOrden(adm.page, orden.folio);
  await adm.page.getByRole('button', {name: 'Revisar'}).click();
  await adm.page.getByRole('dialog').filter({hasText: `Revisión de ${orden.folio}`}).getByText('Sin precio: Puente de zirconio · EJEMPLO').waitFor();

  // Recapturar el importe en la matriz lo reactiva. Se cierran el diálogo de revisión y la hoja de la orden.
  for (let i = 0; i < 3 && await adm.page.locator('[role="dialog"]').count(); i++) {
    await adm.page.keyboard.press('Escape');
    await adm.page.waitForTimeout(300);
  }
  await adm.page.waitForFunction(() => !document.querySelector('[role="dialog"]'));
  await abrirModulo(adm.page, 'Configuración');
  await adm.page.getByRole('complementary').filter({has: adm.page.getByPlaceholder('Buscar configuración…')}).getByRole('button', {name: 'Precios', exact: true}).click();
  // R-103: un precio en $0 no se guarda sin confirmar que va sin cargo.
  const importe = listas.getByLabel(`Precio de Puente de zirconio · EJEMPLO en ${lista.name}`);
  await importe.fill('0');
  await listas.getByLabel('Motivo del cambio de precios').fill(`Vuelve a la lista (e2e ${tag})`);
  const sinCargo = listas.getByTestId('precios-sin-cargo');
  assert.equal(await listas.getByRole('button', {name: 'Guardar precios'}).isDisabled(), true);
  await sinCargo.check();
  assert.equal(await listas.getByRole('button', {name: 'Guardar precios'}).isDisabled(), false);
  await importe.fill(String(Number(antes.price)));
  await sinCargo.waitFor({state: 'detached'});
  await listas.getByRole('button', {name: 'Guardar precios'}).click();
  await adm.page.locator('[data-sonner-toast]').getByText('Precios guardados').first().waitFor();
  const reactivada = await fila();
  assert.deepEqual([reactivada.retirado, reactivada.price], [false, antes.price]);
  assert.deepEqual(adm.errores, []);
  await adm.context.close();
});

test('F · saldo vencido bajo demanda: Finanzas evalúa y avisa desde Cuentas por cobrar; el aviso llega a su panel sin importes; quien solo lee Finanzas no puede evaluar', async () => {
  const hoy = (await q("SELECT (clock_timestamp() AT TIME ZONE 'America/Mexico_City')::date::text AS d"))[0].d;
  const vencidos = await q(`SELECT DISTINCT ch.customer_id FROM charges ch WHERE ch.due_date<$1::date
    AND ch.amount>coalesce((SELECT sum(a.amount) FROM payment_applications a WHERE a.charge_id=ch.id),0)+coalesce((SELECT sum(x.amount) FROM charge_credits x WHERE x.charge_id=ch.id),0)`, [hoy]);
  const yaHoy = new Set((await q(`SELECT entity_id FROM notifications WHERE kind='finanzas.vencido' AND (created_at AT TIME ZONE 'America/Mexico_City')::date=$1::date`, [hoy]))
    .map(r => r.entity_id));
  const nuevos = vencidos.filter(v => !yaHoy.has(v.customer_id));
  const cuantos = async () => (await q("SELECT count(*)::int AS n FROM notifications WHERE kind='finanzas.vencido'"))[0].n;

  // Denegado: quien lee Cuentas por cobrar pero no gestiona la cobranza: sin botón y 403 sin registrar la operación. Desde la respuesta 42
  // (2026-10-22) Dirección trae también finanzas.cobranza: se usa Técnico con un rol sintético que solo lee Finanzas.
  const [lab] = await q('SELECT laboratory_id AS id FROM roles LIMIT 1');
  const rolLectura = randomUUID();
  await q('INSERT INTO roles(laboratory_id,id,label) VALUES($1,$2,$3)', [lab.id, rolLectura, `Finanzas lectura ${rolLectura.slice(0, 6)} · SINTÉTICO`]);
  await q("INSERT INTO role_permissions(id,laboratory_id,role_id,permission,scope,dentist_id) VALUES($1,$2,$3,'finanzas.leer','laboratorio',NULL)", [randomUUID(), lab.id, rolLectura]);
  await q('INSERT INTO user_roles(laboratory_id,user_id,role_id) VALUES($1,$2,$3)', [lab.id, 'a0000000-0000-4000-8000-000000000003', rolLectura]);
  const dir = await login('tecnico');
  await abrirModulo(dir.page, 'Finanzas');
  await abrirVistaFinanzas(dir.page, 'cxc');
  await dir.page.getByLabel('Buscar en cuentas por cobrar').waitFor();
  assert.equal(await dir.page.getByRole('button', {name: 'Avisar saldos vencidos'}).count(), 0);
  const antes = await cuantos();
  const no = await comando(dir.page, '/finanzas/avisos-vencidos/evaluacion', {});
  assert.equal(no.status, 403, JSON.stringify(no.body));
  assert.equal(await operaciones(no.key), 0);
  assert.equal(await cuantos(), antes);
  assert.deepEqual(dir.errores, []);
  await dir.context.close();

  // Permitido: Finanzas evalúa desde la interfaz.
  const fin = await login('finanzas');
  await abrirModulo(fin.page, 'Finanzas');
  await abrirVistaFinanzas(fin.page, 'cxc');
  await fin.page.getByRole('button', {name: 'Avisar saldos vencidos'}).click();
  await fin.page.getByText(`Saldos vencidos evaluados: ${vencidos.length} cliente(s) · ${nuevos.length} aviso(s) nuevo(s)`).waitFor();
  assert.equal(await cuantos(), antes + nuevos.length);
  const emitidos = await q(`SELECT title,body FROM notifications WHERE kind='finanzas.vencido' AND entity_id=ANY($1::uuid[])
    AND (created_at AT TIME ZONE 'America/Mexico_City')::date=$2::date AND title LIKE 'Saldo vencido: %'`, [nuevos.map(v => v.customer_id), hoy]);
  assert.equal(emitidos.length, nuevos.length);
  assert.ok(emitidos.every(a => !/\$|\d+\.\d{2}/.test(a.body)), 'sin importes');
  // Visible en su panel de avisos.
  await fin.page.getByRole('button', {name: 'Notificaciones'}).click();
  if (emitidos.length) await fin.page.locator('li').filter({hasText: emitidos[0].title}).first().waitFor();
  // Repetir el mismo día no duplica.
  await fin.page.keyboard.press('Escape');
  await fin.page.getByRole('button', {name: 'Avisar saldos vencidos'}).click();
  await fin.page.getByText(`Saldos vencidos evaluados: ${vencidos.length} cliente(s) · 0 aviso(s) nuevo(s)`).waitFor();
  assert.equal(await cuantos(), antes + nuevos.length);
  assert.deepEqual(fin.errores, []);
  await fin.context.close();
});

// ── Bloque G: efectos de configuración ─────────────────────────────────────────────────────────────────────────────
async function irAConfiguracion(page, categoria) {
  await abrirModulo(page, 'Configuración');
  await page.getByRole('complementary').filter({has: page.getByPlaceholder('Buscar configuración…')}).getByRole('button', {name: categoria, exact: true}).click();
}
// Espera el guardado PROPIO: la barra «Cambios sin guardar» desaparece solo cuando el servidor confirma este guardado. El aviso
// «Configuración guardada» no basta: el de un guardado anterior puede seguir en pantalla (causa comprobada de la falla
// intermitente del mapa de calor, _analisis/verificacion-fase14-inventarios/mapa-calor/).
async function guardarConfiguracion(page, motivo) {
  await page.getByLabel('Motivo del cambio').fill(motivo);
  await page.getByRole('button', {name: 'Guardar cambios'}).click();
  await page.getByRole('region', {name: 'Cambios sin guardar'}).waitFor({state: 'detached'});
  await page.locator('[data-sonner-toast]').getByText('Configuración guardada').first().waitFor();
}
// Cambio por API con la sesión del navegador (preparación y restauración); devuelve el contenido anterior.
async function ajuste(page, scope, cambios, motivo) {
  const cur = (await lectura(page, `/configuracion/ajustes/${scope}`)).body;
  const r = await comando(page, `/configuracion/ajustes/${scope}`, {expected_revision: cur.revision, payload: {...cur.payload, ...cambios}, reason: motivo});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return cur.payload;
}
const cssVar = (page, nombre) => page.evaluate((n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim(), nombre);
async function recargar(page) {
  await page.goto(`${BASE}/`); // H-45: Recargar conserva el módulo y la pestaña; se vuelve a la pantalla de inicio
  await page.waitForSelector('[data-testid="aviso-entorno"]', {timeout: 30000});
}

test('G · nombre e identidad visual: Administración los cambia en Configuración y la interfaz los aplica sin volver a entrar; otro usuario también los ve', async () => {
  const adm = await login('admin-lab');
  const general = (await lectura(adm.page, '/configuracion/ajustes/laboratorio.general')).body.payload;
  const marca = (await lectura(adm.page, '/configuracion/ajustes/identidad.marca')).body.payload;
  assert.equal(await adm.page.getByTestId('nombre-laboratorio').innerText(), general.nombre, 'la cabecera ya muestra el nombre configurado');
  assert.equal(await cssVar(adm.page, '--primary'), hexAHsl(marca.color_primario), 'y el color primario configurado');
  const nombre = `Laboratorio ${tag} · SINTÉTICO`;
  try {
    await irAConfiguracion(adm.page, 'Laboratorio');
    await adm.page.getByRole('region', {name: 'Datos generales'}).getByLabel('Nombre del laboratorio').fill(nombre);
    await guardarConfiguracion(adm.page, `Nombre en la cabecera (e2e ${tag})`);
    await adm.page.getByTestId('nombre-laboratorio').filter({hasText: nombre}).waitFor();
    await irAConfiguracion(adm.page, 'Identidad visual');
    const visual = adm.page.getByRole('region', {name: 'Identidad visual'});
    await visual.getByLabel('Color primario').fill('#aa3300');
    await visual.getByLabel('Tipografía').selectOption('system');
    await guardarConfiguracion(adm.page, `Identidad visual (e2e ${tag})`);
    await adm.page.waitForFunction((v) => getComputedStyle(document.documentElement).getPropertyValue('--primary').trim() === v, hexAHsl('#aa3300'));
    assert.match(await adm.page.evaluate(() => getComputedStyle(document.body).fontFamily), /^ui-sans-serif/);
    const [v] = await q(`SELECT v.payload FROM settings_current s JOIN settings_versions v USING (laboratory_id,scope,revision) WHERE s.scope='identidad.marca'`);
    assert.deepEqual([v.payload.color_primario, v.payload.fuente], ['#aa3300', 'system']);
    const tec = await login('tecnico');
    assert.equal(await tec.page.getByTestId('nombre-laboratorio').innerText(), nombre);
    assert.equal(await cssVar(tec.page, '--primary'), hexAHsl('#aa3300'));
    assert.deepEqual(tec.errores, []);
    await tec.context.close();
  } finally {
    await ajuste(adm.page, 'laboratorio.general', general, `Restaurar (e2e ${tag})`);
    await ajuste(adm.page, 'identidad.marca', marca, `Restaurar (e2e ${tag})`);
  }
  assert.deepEqual(adm.errores, []);
  await adm.context.close();
});

test('G · Producción: «Mostrar entregadas» las deja en el tablero solo para consulta; el inicio de semana (DEF-04) ordena el mapa de calor semanal', async () => {
  const [ent] = await q(`SELECT code FROM production_units WHERE status='entregada' AND delivered_at>now()-interval '29 days' ORDER BY delivered_at DESC LIMIT 1`);
  assert.ok(ent, 'una UP entregada en los últimos 30 días');
  const [{dow}] = await q("SELECT extract(dow FROM (clock_timestamp() AT TIME ZONE 'America/Mexico_City')::date)::int AS dow");
  const adm = await login('admin-lab');
  const tablero = (await lectura(adm.page, '/configuracion/ajustes/produccion.tablero')).body.payload;
  const operacion = (await lectura(adm.page, '/configuracion/ajustes/laboratorio.operacion')).body.payload;
  assert.deepEqual([tablero.mostrar_entregadas, operacion.dia_inicio_semana], [false, 'lunes']);
  const tarjeta = () => adm.page.locator(`article[aria-label="Unidad de Producción ${ent.code}"]`);
  const aProduccion = async () => {
    await abrirModulo(adm.page, 'Producción');
    await adm.page.waitForSelector('section[aria-label^="Estación"]');
  };
  // El tablero pagina (25 por página, 2026-10-10): se busca la UP por su código para no depender de la página.
  const buscarUP = async () => {
    // La lista pide un corte (POST …/consultas con los filtros) y luego su página (GET con consulta_id).
    // Las páginas se escuchan desde antes de escribir: el portal pide la página en cuanto llega el corte y, si la prueba
    // empezaba a esperarla después de leer el corte, la respuesta ya había pasado (CI 2026-11-24: 30 s sin evento).
    const paginas = new Map();
    const oir = r => {const u = new URL(r.url()); if (u.pathname === '/api/v1/produccion/tablero' && u.searchParams.get('consulta_id')) paginas.set(u.searchParams.get('consulta_id'), r);};
    adm.page.on('response', oir);
    try {
      const corte = adm.page.waitForResponse(r => new URL(r.url()).pathname === '/api/v1/produccion/tablero/consultas' && r.request().postDataJSON()?.q === ent.code);
      await adm.page.getByPlaceholder(BUSCAR_TABLERO).first().fill(ent.code);
      const {consulta_id} = await (await corte).json();
      const pagina = paginas.get(consulta_id) ?? await adm.page.waitForResponse(r => {const u = new URL(r.url()); return u.pathname === '/api/v1/produccion/tablero' && u.searchParams.get('consulta_id') === consulta_id;});
      await pagina.finished();
    } finally {adm.page.off('response', oir);}
  };
  const cabeceraHoy = async (primero, hoy) => {
    await abrirVistaProduccion(adm.page, 'capacidad');
    // El mapa por día está en el segmento «Semana en curso» de Capacidad (SPEC-PRODUCCION RP-20).
    await adm.page.getByRole('button', {name: 'Semana en curso', exact: true}).click();
    await adm.page.getByTestId('heatmap-dia-0').waitFor();
    assert.equal((await adm.page.getByTestId('heatmap-dia-0').innerText()).slice(0, 3), primero);
    assert.match(await adm.page.getByTestId(`heatmap-dia-${hoy}`).innerText(), /· hoy$/);
  };
  try {
    await aProduccion();
    await buscarUP();
    assert.equal(await tarjeta().count(), 0, 'apagado: la UP entregada no está en el tablero');
    await cabeceraHoy('Lun', (dow + 6) % 7);
    await irAConfiguracion(adm.page, 'Estaciones y rutas');
    await adm.page.getByRole('region', {name: 'Reglas del tablero'}).getByRole('switch', {name: 'Mostrar entregadas en el tablero'}).click();
    await guardarConfiguracion(adm.page, `Mostrar entregadas (e2e ${tag})`);
    await irAConfiguracion(adm.page, 'Laboratorio');
    await adm.page.getByRole('region', {name: 'Parámetros de operación'}).getByLabel('Inicio de semana').selectOption('domingo');
    await guardarConfiguracion(adm.page, `Semana desde el domingo (e2e ${tag})`);
    await recargar(adm.page);
    await aProduccion();
    // El resumen es una foto con atraso acotado (60 s, 05a2d22): «Actualizar» lo relee exacto con los ajustes recién guardados.
    const exacto = adm.page.waitForResponse(r => {const u = new URL(r.url()); return u.pathname === '/api/v1/produccion/resumen' && u.searchParams.get('actualizar') === '1';});
    await adm.page.getByTitle('Volver a leer del servidor').click();
    await exacto;
    await buscarUP();
    await tarjeta().waitFor();
    assert.equal(await tarjeta().locator('button:disabled').filter({hasText: 'Entregada'}).count(), 1, 'acción «Entregada» deshabilitada: solo consulta');
    assert.equal(await tarjeta().locator('button:enabled').filter({hasText: /Completar estación|Inspeccionar|Entregar$/}).count(), 0);
    assert.equal(await tarjeta().getByRole('button', {name: /^Más acciones/}).count(), 0);
    await cabeceraHoy('Dom', dow);
  } finally {
    await ajuste(adm.page, 'produccion.tablero', tablero, `Restaurar (e2e ${tag})`);
    await ajuste(adm.page, 'laboratorio.operacion', operacion, `Restaurar (e2e ${tag})`);
  }
  assert.deepEqual(adm.errores, []);
  await adm.context.close();
});

test('G · ventana preferida: al crear un envío, Logística propone la franja de la ventana preferida (Matutina → Mañana, Vespertina → Mediodía)', async () => {
  const log = await login('logistica');
  const despacho = (await lectura(log.page, '/configuracion/ajustes/logistica.despacho')).body.payload;
  assert.equal(despacho.ventana_preferida, 'am');
  const abrirCrear = async () => {
    await abrirModulo(log.page, 'Logística');
    await log.page.getByTestId('tab-envios').click();
    const crear = log.page.locator('[data-testid^="crear-envio-"]').first();
    await crear.waitFor({timeout: 20000});
    await crear.click();
    return log.page.getByRole('dialog');
  };
  try {
    let dlg = await abrirCrear();
    assert.equal((await dlg.getByTestId('ventana-franja').innerText()).trim(), 'Mañana · 09:00–11:00');
    await dlg.getByText('Ventana preferida del laboratorio: Matutina (se sugiere Mañana). Puedes cambiarla.').waitFor();
    await log.page.keyboard.press('Escape');
    await ajuste(log.page, 'logistica.despacho', {ventana_preferida: 'pm'}, `Ventana vespertina (e2e ${tag})`);
    await recargar(log.page);
    dlg = await abrirCrear();
    assert.equal((await dlg.getByTestId('ventana-franja').innerText()).trim(), 'Mediodía · 13:00–15:00');
    await log.page.keyboard.press('Escape');
  } finally {
    await ajuste(log.page, 'logistica.despacho', despacho, `Restaurar (e2e ${tag})`);
  }
  assert.deepEqual(log.errores, []);
  await log.context.close();
});

test('G · «Aceptar doctores sin clínica» apagado: el alta exige una clínica en la interfaz y la API lo rechaza sin crear el doctor', async () => {
  const adm = await login('admin-lab');
  const antes = await ajuste(adm.page, 'clientes.independientes', {permitir_independientes: false}, `Sin doctores sin clínica (e2e ${tag})`);
  try {
    const rec = await login('recepcion');
    const nombre = `Dra. Sin clínica ${tag} · SINTÉTICA`;
    const no = await comando(rec.page, '/dentistas/doctores', {nombre, codigo: `DSC-${tag}`, especialidad: null, segmento: null, telefono: null, email: null, canal: null,
      clinicas: [], cuenta_independiente: null});
    assert.equal(no.status, 422, JSON.stringify(no.body));
    assert.equal(no.body.code, 'OPCION_NO_DISPONIBLE');
    assert.equal((await q('SELECT count(*)::int AS n FROM dentists WHERE display_name=$1', [nombre]))[0].n, 0);
    await abrirModulo(rec.page, /Dentistas/);
    // SPEC-DENTISTAS: las vistas llevan data-testid dent-tab-<clave>.
    await rec.page.getByTestId('dent-tab-doctores').click();
    await rec.page.getByRole('button', {name: 'Nuevo doctor'}).click();
    const dlg = rec.page.getByRole('dialog', {name: 'Nuevo doctor'});
    await dlg.getByLabel(/^Nombre( \*)?$/).fill(nombre);
    await dlg.getByTestId('doctor-exige-clinica').waitFor();
    const registrar = dlg.getByRole('button', {name: 'Registrar doctor'});
    // El estado del botón se lee después de que la pantalla lo calcula: con la máquina cargada, la lectura inmediata llegaba
    // antes del render (falla intermitente en la corrida de tres carriles del 2026-10-07; el servidor ya había respondido 422).
    await rec.page.waitForFunction(b => b.disabled, await registrar.elementHandle(), {timeout: 5000}).catch(() => {});
    assert.equal(await registrar.isDisabled(), true, 'sin clínica no se registra');
    // Una sola clínica por doctor (DP30, `1af7bf6`): se elige con su botón de opción.
    await dlg.getByRole('radiogroup', {name: 'Clínica para la que trabaja'}).locator('label').filter({has: rec.page.locator('input[type="radio"]')}).first().click();
    assert.equal(await registrar.isDisabled(), false, 'con una clínica sí');
    await registrar.click();
    await rec.page.locator('[data-sonner-toast]').getByText('Doctor registrado').first().waitFor();
    const [d] = await q(`SELECT (SELECT count(*)::int FROM customer_dentists cd JOIN customers cu ON cu.id=cd.customer_id WHERE cd.dentist_id=d.id AND cd.active AND cu.kind='clinic') AS clinicas
      FROM dentists d WHERE d.display_name=$1`, [nombre]);
    assert.equal(d.clinicas, 1);
    assert.deepEqual(rec.errores, []);
    await rec.context.close();
  } finally {
    await ajuste(adm.page, 'clientes.independientes', antes, `Restaurar (e2e ${tag})`);
  }
  await adm.context.close();
});

test('G · sin plazos ni restricciones configurados, Producción no supone valores (DEF-05): «configuración pendiente» y «—»', async () => {
  const coord = await login('coordinador');
  // Se simula un laboratorio sin esos dos ámbitos quitándolos del resumen que lee el tablero (la base no cambia).
  await coord.page.route('**/api/v1/produccion/resumen', async (route) => {
    const r = await route.fetch();
    const body = await r.json();
    body.estructura.settings['produccion.plazos'] = null;
    body.estructura.settings['produccion.restricciones'] = null;
    body.parametros.plazos = null;
    body.parametros.restricciones = null;
    for (const station of body.model.stations) station.constraintScore = null;
    body.model.sla.prediccion = {...body.model.sla.prediccion, predichas: null, total: null, probabilidad: null, umbral: null};
    body.model.capacity = {...body.model.capacity, total: 0};
    await route.fulfill({response: r, json: body});
  });
  await coord.page.route('**/api/v1/produccion/tablero*', async (route) => {
    const r = await route.fetch();
    const body = await r.json();
    for (const station of body.model.stations) station.constraintScore = null;
    body.model.sla.prediccion = {...body.model.sla.prediccion, predichas: null, total: null, probabilidad: null, umbral: null};
    body.model.capacity = {...body.model.capacity, total: 0};
    await route.fulfill({response: r, json: body});
  });
  await recargar(coord.page);
  await abrirModulo(coord.page, 'Producción');
  await coord.page.waitForSelector('section[aria-label^="Estación"]');
  // H-49: el aviso nombra los ajustes como Configuración (sin claves técnicas) y Coordinación (produccion.configurar) los abre.
  // En Producción el aviso va compacto en la barra ejecutiva (SPEC-PRODUCCION RP-10): «Configurar» despliega los nombres.
  await coord.page.getByTestId('aviso-configuracion-abrir').click();
  const nombres = coord.page.getByRole('dialog');
  await nombres.getByText('Plazos sugeridos de compromiso, Cuello de botella y saturación').waitFor();
  assert.doesNotMatch(await nombres.innerText(), /produccion\./);
  assert.doesNotMatch(await coord.page.getByTestId('aviso-configuracion').innerText(), /produccion\./);
  await coord.page.keyboard.press('Escape');
  const estacion = coord.page.locator('section[aria-label^="Estación"]').first();
  // El índice está en «Ver indicadores» de la columna (SPEC-PRODUCCION RP-12).
  await estacion.getByRole('button', {name: 'Ver indicadores'}).click();
  await estacion.locator('dt', {hasText: 'Índice de cuello de botella'}).locator('xpath=following-sibling::dd[1]').filter({hasText: /^—$/}).waitFor();
  await abrirVistaProduccion(coord.page, 'riesgo-sla');
  await coord.page.getByText('falta configurar').first().waitFor();
  // Auditoría de UX (A1): cada cifra que depende de un ajuste vacío dice qué falta, en lugar de un porcentaje inventado.
  const comprometida = coord.page.getByTestId('sla-comprometida-falta-configurar');
  await comprometida.waitFor();
  await coord.page.getByTestId('sla-probabilidad-falta-configurar').waitFor();
  assert.doesNotMatch(await comprometida.innerText(), /%/, 'sin capacidad no hay porcentaje de capacidad comprometida');
  await abrirVistaProduccion(coord.page, 'capacidad');
  await coord.page.getByTestId('capacidad-falta-configurar').waitFor();
  // Con la configuración real vuelven los valores calculados.
  await coord.page.unroute('**/api/v1/produccion/resumen');
  await coord.page.unroute('**/api/v1/produccion/tablero*');
  await recargar(coord.page);
  await abrirModulo(coord.page, 'Producción');
  await coord.page.waitForSelector('section[aria-label^="Estación"]');
  // Los nombres solo están en el desplegable de «Configurar»: si queda otro ajuste pendiente, se abre y no nombra los plazos.
  if (await coord.page.getByTestId('aviso-configuracion-abrir').count()) {
    await coord.page.getByTestId('aviso-configuracion-abrir').click();
    await coord.page.getByRole('dialog').waitFor();
    assert.doesNotMatch(await coord.page.getByRole('dialog').innerText(), /Plazos sugeridos de compromiso/);
    await coord.page.keyboard.press('Escape');
  }
  assert.equal(await coord.page.getByText('Plazos sugeridos de compromiso').count(), 0);
  const est2 = coord.page.locator('section[aria-label^="Estación"]').first();
  await est2.getByRole('button', {name: 'Ver indicadores'}).click();
  assert.match(await est2.locator('dt', {hasText: 'Índice de cuello de botella'}).locator('xpath=following-sibling::dd[1]').innerText(), /^\d+$/);
  // Columnas plegables (David, 2026-12-05): la persona pliega una estación, sigue plegada al recargar y un clic la despliega.
  const nombreEst = (await est2.getAttribute('aria-label')).replace(/^Estación /, '');
  await est2.getByRole('button', {name: `Plegar estación ${nombreEst}`}).click();
  const plegada = coord.page.locator(`section[aria-label="Estación ${nombreEst}"][data-plegada="true"]`);
  await plegada.waitFor();
  assert.equal(await plegada.getByRole('button', {name: 'Ver indicadores'}).count(), 0, 'plegada no muestra sus tarjetas ni indicadores');
  await recargar(coord.page);
  await abrirModulo(coord.page, 'Producción');
  await plegada.waitFor();
  await plegada.getByRole('button', {name: `Desplegar estación ${nombreEst}`}).click();
  await coord.page.locator(`section[aria-label="Estación ${nombreEst}"]`).getByRole('button', {name: 'Ver indicadores'}).waitFor();
  assert.deepEqual(coord.errores, []);
  await coord.context.close();
});

// ── Pendientes técnicos de la corrección ────────────────────────────────────────────────────────────────────────────
async function devolverPorApi(page, orderId, observaciones) {
  const [{revision}] = await q('SELECT revision::text FROM order_admin WHERE order_id=$1', [orderId]);
  const r = await comando(page, `/tablero/ordenes/${orderId}/revision`, {expected_revision: revision, observations: observaciones});
  assert.equal(r.status, 200, JSON.stringify(r.body));
}

test('B · agregar y retirar trabajos al corregir: Recepción retira uno y agrega otro desde la interfaz; el retirado conserva su historia y no reserva al aprobar', async () => {
  const rec = await login('recepcion');
  const orden = await capturar(rec.page, {variants: ['Corona de zirconio · EJEMPLO', 'Puente de zirconio · EJEMPLO'], patient: `Paciente ${tag} B2 · SINTÉTICO`});
  const [w1, w2] = await q('SELECT id,position FROM works WHERE order_id=$1 ORDER BY position', [orden.id]);
  const coord = await login('coordinador');
  await devolverPorApi(coord.page, orden.id, `Sobra el puente y falta una carilla (e2e ${tag})`);
  await coord.context.close();

  await rec.page.reload();
  await rec.page.waitForSelector('[data-testid="aviso-entorno"]');
  await abrirOrden(rec.page, orden.folio);
  await rec.page.getByTestId('corregir-reenviar').click();
  await rec.page.getByRole('heading', {name: `Corregir y reenviar la orden ${orden.folio}`}).waitFor({timeout: 30000});
  await rec.page.getByLabel('Retirar el trabajo 2').check();
  await rec.page.getByTestId('correccion-retiro-2').waitFor();
  assert.equal(await rec.page.getByLabel('Corregir el trabajo 2').isDisabled(), true, 'retirar excluye corregir');
  await rec.page.getByRole('button', {name: 'Agregar trabajo'}).click();
  await rec.page.getByLabel('Variante del trabajo agregado 1').selectOption({label: 'Carilla de porcelana · EJEMPLO'});
  await rec.page.getByLabel('Cantidad del trabajo agregado 1').fill('2');
  await rec.page.getByLabel('Motivo de la corrección').fill(`Retiro del puente y alta de dos carillas (e2e ${tag})`);
  await rec.page.getByRole('button', {name: 'Enviar corrección y reenviar a revisión'}).click();
  await rec.page.getByText(`Orden ${orden.folio} corregida y reenviada a revisión.`).waitFor();
  await rec.page.getByText('Trabajos agregados: 3.').waitFor();
  await rec.page.getByText('Trabajos retirados: 2 (conservan su historia).').waitFor();
  const filas = await q(`SELECT position,retired_at IS NOT NULL AS retirado,retire_reason,(SELECT count(*)::int FROM work_versions v WHERE v.work_id=w.id) AS versiones
    FROM works w WHERE order_id=$1 ORDER BY position`, [orden.id]);
  assert.deepEqual(filas.map(f => [f.position, f.retirado, f.versiones]), [[1, false, 1], [2, true, 1], [3, false, 1]]);
  assert.match(filas[1].retire_reason, new RegExp(tag));
  const [{estado}] = await q("SELECT review_status AS estado FROM order_admin WHERE order_id=$1", [orden.id]);
  assert.equal(estado, 'en_revision');
  // D1: en revisión nada se reserva; al aprobar se reservan los trabajos vigentes (1 y el agregado), nunca el retirado.
  await esperar(() => sinPublicar(orden.id), 'el despachador procesa la demanda del trabajo agregado');
  assert.equal((await q('SELECT count(*)::int AS n FROM stock_reservations r JOIN works w ON w.id=r.work_id WHERE w.order_id=$1', [orden.id]))[0].n, 0);
  const coord2 = await login('coordinador');
  const ap = await aprobarPorApi(coord2.page, orden.id);
  assert.equal(ap.status, 200, JSON.stringify(ap.body));
  await coord2.context.close();
  const porTrabajo = await q(`SELECT w.position,count(r.id)::int AS n FROM works w LEFT JOIN stock_reservations r ON r.work_id=w.id AND r.status<>'cancelada'
    WHERE w.order_id=$1 GROUP BY w.position ORDER BY w.position`, [orden.id]);
  assert.deepEqual(porTrabajo.map(x => [x.position, x.n]), [[1, 2], [2, 0], [3, 1]], 'el retirado no reserva; el trabajo 1 y el agregado sí');
  void w1; void w2;
  // El tablero ya no muestra el retirado.
  const det = (await lectura(rec.page, `/tablero/ordenes/${orden.id}`)).body;
  assert.deepEqual(det.works.map(w => w.position), [1, 3]);
  assert.deepEqual(rec.errores, []);
  await rec.context.close();
});

test('B · solo quien captura ve «Corregir y reenviar», «Duplicar» y «Nueva orden» (ACC-01): un rol sin crear órdenes no captura', async () => {
  const rec = await login('recepcion');
  const orden = await capturar(rec.page, {patient: `Paciente ${tag} B3 · SINTÉTICO`});
  const capturada = await ordenDeCaptura(rec.page, orden.ctx.context_id);
  const coord = await login('coordinador');
  await devolverPorApi(coord.page, orden.id, `Revisar la cantidad (e2e ${tag})`);
  await coord.context.close();
  // Captura por rol (David, 2026-10-23; 215): Coordinación trae ordenes.crear y captura; el Técnico solo lee órdenes.
  const tec = await login('tecnico');
  const contextos = (await lectura(tec.page, '/order-contexts')).body.items;
  assert.deepEqual(contextos.filter(c => c.permissions.includes('orders.create')), [], 'el Técnico no tiene contextos de captura');
  await tec.page.reload();
  await tec.page.waitForSelector('[data-testid="aviso-entorno"]');
  await abrirOrden(tec.page, orden.folio);
  assert.equal(await tec.page.getByRole('button', {name: 'Revisar', exact: true}).count(), 0, 'sin «Revisar» en una orden devuelta');
  assert.equal(await tec.page.getByTestId('corregir-reenviar').count(), 0, 'sin «Corregir y reenviar»');
  const hoja = tec.page.getByRole('dialog').filter({hasText: orden.folio});
  assert.equal(await hoja.getByRole('button', {name: 'Duplicar'}).count(), 0, 'sin «Duplicar»');
  assert.equal(await tec.page.getByRole('button', {name: /Nueva orden|^Nueva$/}).count(), 0, 'sin «Nueva orden»');
  await abrirDetalle(tec.page, capturada.folio);
  assert.equal(await tec.page.getByRole('dialog').filter({hasText: capturada.folio}).getByRole('button', {name: 'Duplicar'}).count(), 0,
    'sin «Duplicar» tampoco en una orden de la Captura');
  assert.deepEqual(tec.errores, []);
  await tec.context.close();
  // Recepción, con contexto del cliente, sí ve las tres.
  await rec.page.reload();
  await rec.page.waitForSelector('[data-testid="aviso-entorno"]');
  await rec.page.getByRole('button', {name: /Nueva orden|^Nueva$/}).first().waitFor();
  await abrirOrden(rec.page, orden.folio);
  await rec.page.getByTestId('corregir-reenviar').waitFor();
  // «Duplicar» solo se ofrece en órdenes de la Captura (#219): Recepción lo ve en la orden registrada por la Captura.
  await abrirDetalle(rec.page, capturada.folio);
  await rec.page.getByRole('dialog').filter({hasText: capturada.folio}).getByRole('button', {name: 'Duplicar'}).waitFor();
  assert.deepEqual(rec.errores, []);
  await rec.context.close();
});
