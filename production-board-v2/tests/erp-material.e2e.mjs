// Material entregado y en evaluación (migraciones 040 y 041; política aprobada por David el 2026-10-04 y su autorización de
// construcción): recorridos de interfaz con inicio de sesión real en Keycloak. Recepción corrige; Almacén resuelve, recibe con
// medición, traslada a cuarentena y da de baja; Calidad evalúa y libera. Casos denegados por la API con la sesión del navegador
// y comprobación en la base. Sin criterios de reutilización configurados: Calidad evalúa manualmente.
// MODIFICA datos: solo contra una base de PRUEBA, con el arnés aislado:
//   node dev/erp/entorno-prueba.mjs --caso material --web 3024 --api 3124 -- node --test --test-concurrency=1 tests/erp-material.e2e.mjs
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {chromium} from 'playwright';
import {demandSnapshot} from '../apps/api/src/inventory.js';
import {almacenPredeterminado} from '../apps/api/src/almacen.js';
import {availabilitySql} from '../apps/api/src/stock-availability.js';

import {BUSCAR_ORDENES} from './_produccion.mjs';
import {abrirModulo, abrirVistaInventarios} from './_modulos.mjs';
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
before(async () => {browser = await chromium.launch();});
after(async () => {await browser?.close(); await db.end();});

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
async function esperar(condicion, mensaje, ms = 30000) {
  const fin = Date.now() + ms;
  while (Date.now() < fin) { if (await condicion()) return; await new Promise(r => setTimeout(r, 500)); }
  assert.fail(mensaje);
}
// Selector de la interfaz (Radix): abre el disparador y elige la opción por su texto.
async function elegir(page, disparador, opcion) {
  await disparador.click();
  await page.getByRole('option', {name: opcion}).first().click();
}
async function abrirOrden(page, folio) {
  await page.getByPlaceholder(BUSCAR_ORDENES).fill(folio);
  await page.locator('table tbody tr').filter({hasText: folio}).first().click();
  await page.getByRole('dialog').filter({hasText: folio}).getByText('Progreso productivo').first().waitFor({timeout: 20000});
}
async function inventarios(page, pestana) {
  await page.reload();
  await page.waitForSelector('[data-testid="aviso-entorno"]', {timeout: 30000});
  await abrirModulo(page, 'Inventarios');
  await abrirVistaInventarios(page, pestana);
}
async function materialEntregado(page) {
  await inventarios(page, 'material');
  await page.getByText('Material entregado y en evaluación').first().waitFor();
}
async function contexto(page) {
  const yo = (await lectura(page, '/session')).body.user_id;
  const [ctx] = await q(`SELECT oc.id AS context_id,cp.customer_id FROM order_contexts oc JOIN customer_profiles cp ON cp.laboratory_id=oc.laboratory_id
    WHERE oc.user_id=$1 AND oc.kind='lab_staff' AND oc.capture_duty='reception' AND cp.code='CLN-001'`, [yo]);
  return ctx;
}
const corona = async () => (await q(`SELECT i.id,i.category,i.current_version::text AS version,v.unit,v.details_schema_version FROM catalog_items i
  JOIN catalog_item_versions v ON (v.laboratory_id,v.item_id,v.version)=(i.laboratory_id,i.id,i.current_version) WHERE v.display_name='Corona de zirconio · EJEMPLO'`))[0];
// D1 (David, 2026-10-04): la reserva nace al aprobar y una orden aprobada ya no vuelve a corrección, así que el material
// entregado a una orden que se corrige solo existe en datos previos a D1. Estos recorridos prueban esa corrección (040), cuya
// lógica se conserva: después de que el despachador procesa cada demanda (pendiente de aprobación), se insertan con el rol
// propietario las reservas que hacía el consumidor antes de D1, con su mismo criterio («reservada» si cabe completa en lo
// libre; si no, «faltante»), como la preparación de erp-cierre. La reserva al aprobar se prueba en erp-reservas.
async function reservarComoAntesDeD1(orderId) {
  const eventos = await q(`SELECT e.id,e.order_id,e.content FROM business_events e JOIN event_deliveries d ON d.event_id=e.id
    WHERE e.order_id=$1 AND e.type='orden_enviada' AND d.outcome->>'status'='pendiente_aprobacion'
      AND NOT EXISTS(SELECT 1 FROM stock_reservations r WHERE r.source_event_id=e.id) ORDER BY e.sequence`, [orderId]);
  for (const e of eventos) {
    for (const w of e.content.demand) {
      for (const l of [...w.lines].sort((a, b) => (a.sku_id < b.sku_id ? -1 : 1))) {
        const [x] = await q(`SELECT ($1::numeric<=greatest(0,
            (SELECT coalesce(sum(b.on_hand),0) FROM stock_balances b JOIN stock_lots lo ON lo.id=b.lot_id WHERE b.warehouse_id=$2 AND b.sku_id=$3 AND lo.expires_at>=current_date
              AND NOT EXISTS(SELECT 1 FROM inventory_lot_holds h WHERE h.lot_id=b.lot_id AND h.released_at IS NULL AND (h.warehouse_id IS NULL OR h.warehouse_id=b.warehouse_id)))
            -(SELECT coalesce(sum(r.quantity-r.fulfilled),0) FROM stock_reservations r WHERE r.warehouse_id=$2 AND r.sku_id=$3 AND r.status='reservada'))) AS cabe`,
        [l.quantity, e.content.warehouse_id, l.sku_id]);
        await db.query(`INSERT INTO stock_reservations(laboratory_id,id,order_id,work_id,sku_id,warehouse_id,quantity,unit,status,source_event_id)
          SELECT laboratory_id,$1,$2,$3,$4,$5,$6::numeric,$7,$8,$9 FROM business_events WHERE id=$9`,
        [randomUUID(), e.order_id, w.work_id, l.sku_id, e.content.warehouse_id, l.quantity, l.unit, x.cabe ? 'reservada' : 'faltante', e.id]);
      }
    }
  }
}
const demandaProcesada = async orderId => {
  await esperar(async () => (await q("SELECT count(*)::int AS n FROM business_events WHERE order_id=$1 AND published_at IS NULL AND type='orden_enviada'",
    [orderId]))[0].n === 0, 'el despachador procesa la demanda de la orden');
  await reservarComoAntesDeD1(orderId);
};
async function capturar(page, {trabajos, patient}) {
  const ctx = await contexto(page);
  const [dentista] = await q('SELECT dentist_id FROM customer_dentists WHERE customer_id=$1 AND active ORDER BY dentist_id LIMIT 1', [ctx.customer_id]);
  const it = await corona();
  const works = trabajos.map(cantidad => ({client_work_key: randomUUID(), category: it.category, catalog_item_id: it.id, catalog_item_version: it.version, quantity: cantidad,
    unit: it.unit, details_schema_version: it.details_schema_version, details: {}}));
  const r = await comando(page, '/orders', {contract_version: '2', customer_id: ctx.customer_id, context_id: ctx.context_id,
    header: {patient_reference: patient, requesting_dentist_id: dentista.dentist_id}, works}, {headers: {'X-Order-Context': ctx.context_id}});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const [oa] = await q('SELECT folio FROM order_admin WHERE order_id=$1', [r.body.order_id]);
  await emitirDemandaLegada(r.body.order_id, r.body.operation_id, (await lectura(page, '/session')).body.user_id);
  await demandaProcesada(r.body.order_id);
  return {id: r.body.order_id, folio: oa.folio};
}
// Corrección por la API con la sesión de Recepción (la corrección por interfaz la recorre la primera prueba).
async function corregirApi(page, orderId, workId, cantidad) {
  const ctx = await contexto(page);
  const it = await corona();
  const [oa] = await q('SELECT revision::text AS revision FROM order_admin WHERE order_id=$1', [orderId]);
  const r = await comando(page, `/orders/${orderId}`, {contract_version: '2', customer_id: ctx.customer_id, context_id: ctx.context_id, expected_revision: oa.revision,
    reason: `Corrección (e2e ${tag})`, works: [{work_id: workId, category: it.category, catalog_item_id: it.id, catalog_item_version: it.version, quantity: cantidad,
      unit: it.unit, details_schema_version: it.details_schema_version}], withdrawn_work_ids: []}, {method: 'PATCH', headers: {'X-Order-Context': ctx.context_id}});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  await demandaProcesada(orderId);
}
// Almacén recibe un lote nuevo y entrega (surtido heredado) al trabajo; devuelve el movimiento de la entrega.
async function entregar(page, workId, orderId, cantidad) {
  const [disco] = await q("SELECT id FROM skus WHERE code='SKU-ZIR-DISCO'");
  const [res] = await q("SELECT id,warehouse_id FROM stock_reservations WHERE work_id=$1 AND sku_id=$2 AND status IN ('reservada','faltante')", [workId, disco.id]);
  const lote = `E2E-${tag}-${randomUUID().slice(0, 4)}`;
  const rec = await comando(page, '/inventario/recepciones', {contract_version: '1', warehouse_id: res.warehouse_id, reference: `E2E ${lote}`,
    lines: [{sku_id: disco.id, new_lot: {code: lote, expires_at: '2029-12-31'}, quantity: '10'}]});
  assert.equal(rec.status, 201, JSON.stringify(rec.body));
  const s = await comando(page, '/inventario/surtidos', {contract_version: '1', order_id: orderId, warehouse_id: res.warehouse_id,
    lines: [{reservation_id: res.id, lot_id: rec.body.lines[0].lot_id, quantity: cantidad}]});
  assert.equal(s.status, 201, JSON.stringify(s.body));
  return {entrega: s.body.movements[0].movement_id, lote: rec.body.lines[0].lot_id, almacen: res.warehouse_id};
}
async function devolverOrden(page, orderId) {
  const [{revision}] = await q('SELECT revision::text FROM order_admin WHERE order_id=$1', [orderId]);
  const r = await comando(page, `/tablero/ordenes/${orderId}/revision`, {expected_revision: revision, observations: `Cantidad por corregir (e2e ${tag})`});
  assert.equal(r.status, 200, JSON.stringify(r.body));
}
async function abrirCorreccion(page, folio) {
  await page.goto(`${BASE}/`);
  await page.waitForSelector('[data-testid="aviso-entorno"]', {timeout: 30000});
  await abrirOrden(page, folio);
  await page.getByTestId('corregir-reenviar').click();
  await page.getByRole('heading', {name: `Corregir y reenviar la orden ${folio}`}).waitFor({timeout: 30000});
}
async function corregirUi(page, folio, cantidad, motivo) {
  await abrirCorreccion(page, folio);
  await page.getByLabel('Corregir el trabajo 1').check();
  await page.getByLabel('Cantidad del trabajo 1').fill(cantidad);
  await page.getByLabel('Motivo de la corrección').fill(motivo);
  await page.getByRole('button', {name: 'Enviar corrección y reenviar a revisión'}).click();
  await page.getByText(/Material ya entregado queda pendiente de evaluación en Inventarios y no disponible para uso/).waitFor();
}
// Evaluación de Calidad desde la interfaz (diálogo abierto): resultado, medición, justificación.
async function evaluarEnDialogo(page, dlg, {resultado, cantidad, unidad = null, metodo = null, justificacion}) {
  await dlg.getByTestId(resultado === 'apto' ? 'mat-resultado-apto' : 'mat-resultado-no-apto').click();
  await dlg.getByTestId('mat-medida').fill(cantidad);
  if (unidad) await elegir(page, dlg.getByTestId('mat-medida-unidad'), unidad);
  if (metodo) await elegir(page, dlg.getByTestId('mat-medida-metodo'), metodo);
  await dlg.getByTestId('mat-justificacion').fill(justificacion);
  await dlg.getByTestId('mat-evaluar-enviar').click();
}
const CERO = {assigned: '0.0000', pending: '0.0000', in_return: '0.0000', returned: '0.0000', consumed: '0.0000', lost: '0.0000', rejected: '0.0000', written_off: '0.0000'};
const custodia = async entrega => (await q(`SELECT assigned::text AS assigned,pending::text AS pending,in_return::text AS in_return,returned::text AS returned,
  consumed::text AS consumed,lost::text AS lost,rejected::text AS rejected,written_off::text AS written_off FROM inventory_delivery_custody WHERE delivery_movement_id=$1`, [entrega]))[0];
const saldo = async (lote, almacen) => (await q('SELECT coalesce(sum(on_hand),0)::numeric(14,4)::text AS q FROM stock_balances WHERE lot_id=$1 AND warehouse_id=$2',
  [lote, almacen]))[0].q;
const fechaLab = async () => (await q("SELECT (clock_timestamp() AT TIME ZONE 'America/Mexico_City')::date::text AS d"))[0].d;
// Existencia utilizable (E) del artículo en el almacén: misma definición que el surtido.
const utilizable = async (almacen, skuId) => {
  const [lab] = await q('SELECT laboratory_id FROM warehouses WHERE id=$1', [almacen]);
  return (await q(availabilitySql, [lab.laboratory_id, almacen, skuId, await fechaLab()]))[0].e;
};
const motivoMerma = async () => (await q("SELECT code,label FROM tech_catalog_items WHERE catalog_key='motivos_merma' AND active ORDER BY ordinal,code LIMIT 1"))[0];

test('corregir: Calidad conserva lo compatible (evaluación manual, medido en la presentación de compra) sin doble descuento; lo consumido conserva su historial en otra corrección', async () => {
  const rec = await login('recepcion');
  const orden = await capturar(rec.page, {trabajos: ['3'], patient: `Paciente ${tag} M1 · SINTÉTICO`});
  const [w] = await q('SELECT id FROM works WHERE order_id=$1', [orden.id]);
  const alm = await login('almacen');
  const {entrega} = await entregar(alm.page, w.id, orden.id, '3');
  const costo = (await q('SELECT cost_estandar::text,cost_promedio::text,cost_lote::text FROM inventory_movement_cost_snapshots WHERE movement_id=$1', [entrega]))[0];
  const coord = await login('coordinador');
  await devolverOrden(coord.page, orden.id);

  // Recepción corrige 3 → 1 desde la interfaz: lo entregado queda pendiente de evaluación, sin movimientos.
  await corregirUi(rec.page, orden.folio, '1', `Era una corona (e2e ${tag})`);
  assert.deepEqual(await custodia(entrega), {...CERO, pending: '3.0000'});

  // Almacén resuelve lo consumido desde la interfaz; no ve «Evaluar» y la API se lo niega sin registrar la operación.
  await materialEntregado(alm.page);
  let fila = alm.page.getByTestId('mat-entrega').filter({hasText: orden.folio});
  assert.equal((await fila.getByTestId('mat-pendiente').innerText()).trim(), '3');
  assert.equal(await fila.getByTestId('mat-evaluar').count(), 0);
  await fila.getByTestId('mat-resolver').click();
  const dlg = alm.page.getByRole('dialog').filter({hasText: 'Resolver material entregado'});
  await dlg.getByTestId('mat-consumido').fill('1');
  await dlg.getByText('Quedarán 2 disco pendientes de evaluación.').waitFor();
  await dlg.getByTestId('mat-resolver-enviar').click();
  await alm.page.getByText(/Resolución registrada: quedan 2 disco pendientes de evaluación/).waitFor();
  const [k] = await q('SELECT revision::text AS r FROM inventory_delivery_custody WHERE delivery_movement_id=$1', [entrega]);
  const no = await comando(alm.page, `/inventario/material-entregado/${entrega}/evaluacion`, {expected_revision: k.r, result: 'apto',
    measurement: {quantity: '1', unit: 'disco', method: 'conteo'}, justification: 'Sin permiso (e2e)'});
  assert.equal(no.status, 403);
  assert.equal(await operaciones(no.key), 0);

  // Calidad evalúa apto 0.2 caja (= 1 disco por la conversión fija del catálogo), manual: sigue asignado al trabajo corregido.
  const cal = await login('calidad');
  await materialEntregado(cal.page);
  fila = cal.page.getByTestId('mat-entrega').filter({hasText: orden.folio});
  assert.equal(await fila.getByTestId('mat-resolver').count(), 0, 'Calidad no resuelve (inventario.surtir)');
  await fila.getByTestId('mat-evaluar').click();
  const ev = cal.page.getByRole('dialog').filter({hasText: 'Evaluar material entregado'});
  await ev.getByText(/Sin criterio definido para este material ni su familia: evaluación manual de Calidad/).waitFor();
  await ev.getByTestId('mat-rendimiento').waitFor();
  await ev.getByTestId('mat-resultado-apto').click();
  await ev.getByTestId('mat-medida').fill('0.2');
  await elegir(cal.page, ev.getByTestId('mat-medida-unidad'), 'caja (= 5 disco)');
  await ev.getByText('= 1 disco (conversión fija del catálogo)').waitFor();
  const justificacion = `Disco sellado, compatible con la corona corregida (e2e ${tag})`;
  await ev.getByTestId('mat-justificacion').fill(justificacion);
  await ev.getByTestId('mat-evaluar-enviar').click();
  await cal.page.getByText(/EV-\d+: 1 disco conservados para el trabajo 1 \(evaluación manual\)/).waitFor();
  assert.deepEqual(await custodia(entrega), {...CERO, assigned: '1.0000', pending: '1.0000', consumed: '1.0000'});
  const [evaluacion] = await q(`SELECT ev.result,ev.quantity::text AS q,ev.measured_quantity::text AS mq,ev.measured_unit,ev.measure_method,ev.criterion,ev.justification,
      u.display_name AS evaluo,m.display_name AS midio,ev.evaluated_at IS NOT NULL AS fechada
    FROM inventory_material_evaluations ev JOIN users u ON u.id=ev.evaluated_by JOIN users m ON m.id=ev.measured_by WHERE ev.delivery_movement_id=$1`, [entrega]);
  assert.deepEqual([evaluacion.result, evaluacion.q, evaluacion.mq, evaluacion.measured_unit, evaluacion.measure_method, evaluacion.criterion, evaluacion.justification,
    evaluacion.fechada], ['apto', '1.0000', '0.2000', 'caja', 'conteo', null, justificacion, true]);
  assert.match(evaluacion.evaluo, /Calidad/);
  assert.equal(evaluacion.midio, evaluacion.evaluo);
  // Sin doble descuento: ni devolución ni salida ni reserva nuevas del disco.
  assert.deepEqual((await q('SELECT movement_type FROM stock_movements WHERE work_id=$1', [w.id])).map(m => m.movement_type), ['surtido']);
  const [disco] = await q("SELECT id FROM skus WHERE code='SKU-ZIR-DISCO'");
  assert.deepEqual((await q('SELECT status FROM stock_reservations WHERE work_id=$1 AND sku_id=$2', [w.id, disco.id])).map(r => r.status), ['surtida']);
  const [cov] = await q('SELECT provisional::text AS p FROM inventory_work_material_coverage WHERE work_id=$1', [w.id]);
  assert.equal(cov.p, '0.0000');

  // Otra corrección (1 → 2): lo consumido conserva su historia y su costo; lo conservado vuelve a evaluación para la nueva versión.
  await devolverOrden(coord.page, orden.id);
  await corregirUi(rec.page, orden.folio, '2', `Eran dos coronas (e2e ${tag})`);
  assert.deepEqual(await custodia(entrega), {...CERO, pending: '2.0000', consumed: '1.0000'});
  const historia = await q('SELECT kind,quantity::text AS q FROM inventory_custody_entries WHERE delivery_movement_id=$1 ORDER BY number', [entrega]);
  assert.deepEqual(historia.map(h => `${h.kind} ${h.q}`), ['por_resolver 3.0000', 'consumido 1.0000', 'conservado 1.0000', 'por_resolver 1.0000']);
  assert.deepEqual((await q('SELECT cost_estandar::text,cost_promedio::text,cost_lote::text FROM inventory_movement_cost_snapshots WHERE movement_id=$1', [entrega]))[0], costo,
    'el costo congelado de la entrega no cambia');
  await materialEntregado(cal.page);
  fila = cal.page.getByTestId('mat-entrega').filter({hasText: orden.folio});
  await fila.getByTestId('mat-historia').click();
  const bitacora = cal.page.getByTestId('mat-bitacora');
  await bitacora.getByText(/Consumido 1 disco/).waitFor();
  await bitacora.getByText(/Conservado \(apto\) 1 disco/).waitFor();
  for (const s of [rec, alm, cal, coord]) { assert.deepEqual(s.errores, []); await s.context.close(); }
});

test('devolver parcialmente, recibir en revisión (bodega única) con medición, evaluar y devolver lo apto a su lote; lo no apto se da de baja una sola vez (reintento con respuesta perdida y bajas simultáneas); sin permiso no se libera ni se da de baja', async () => {
  const rec = await login('recepcion');
  const orden = await capturar(rec.page, {trabajos: ['3'], patient: `Paciente ${tag} M2 · SINTÉTICO`});
  const [w] = await q('SELECT id FROM works WHERE order_id=$1', [orden.id]);
  const alm = await login('almacen');
  const {entrega, lote, almacen: principal} = await entregar(alm.page, w.id, orden.id, '3');
  const coord = await login('coordinador');
  await devolverOrden(coord.page, orden.id);
  await coord.context.close();
  await corregirApi(rec.page, orden.id, w.id, '1');
  await rec.context.close();
  const [disco] = await q("SELECT id FROM skus WHERE code='SKU-ZIR-DISCO'");
  const motivo = await motivoMerma();
  const utilAntes = await utilizable(principal, disco.id);

  // Almacén registra la devolución de 1.5 y la recibe midiendo 1 disco: entra a la Bodega como lote «en revisión»; lo que faltó vuelve a pendiente.
  await materialEntregado(alm.page);
  await alm.page.getByTestId('mat-entrega').filter({hasText: orden.folio}).getByTestId('mat-resolver').click();
  const dlg = alm.page.getByRole('dialog').filter({hasText: 'Resolver material entregado'});
  await dlg.getByTestId('mat-devolucion-cantidad').fill('1.5');
  await dlg.getByTestId('mat-resolver-enviar').click();
  await alm.page.getByText(/Resolución registrada: quedan 1\.5 disco pendientes de evaluación · DEV-/).waitFor();
  assert.equal(await utilizable(principal, disco.id), utilAntes, 'lo registrado como devolución sigue en custodia de producción, no disponible');
  await alm.page.getByTestId('mat-devolucion').filter({hasText: orden.folio}).getByTestId('mat-recibir').click();
  const rdlg = alm.page.getByRole('dialog').filter({hasText: 'Recibir devolución'});
  await rdlg.getByText(/Sin criterio de reutilización: entra en revisión/).waitFor();
  await rdlg.getByTestId('mat-medida').fill('1');
  await rdlg.getByTestId('mat-recibir-enviar').click();
  await alm.page.getByText(/recibida: 1 disco en ALMACEN-PRINCIPAL · CU-\d+ en evaluación · faltaron 0\.5 disco/).waitFor();
  assert.deepEqual(await custodia(entrega), {...CERO, pending: '2.0000', returned: '1.0000'});
  const [dev] = await q(`SELECT r.status,r.measured_quantity::text AS mq,r.measure_method,u.display_name AS recibio FROM inventory_delivery_returns r
    JOIN users u ON u.id=r.received_by WHERE r.delivery_movement_id=$1`, [entrega]);
  assert.deepEqual([dev.status, dev.mq, dev.measure_method], ['recibida', '1.0000', 'conteo']);
  assert.match(dev.recibio, /Almac/);
  const [item] = await q(`SELECT qi.id,qi.origin,qi.pending::text AS pending FROM inventory_quarantine_items qi JOIN inventory_delivery_returns r ON r.movement_id=qi.movement_id
    WHERE r.delivery_movement_id=$1`, [entrega]);
  assert.deepEqual([item.origin, item.pending], ['devolucion', '1.0000']);
  // Bodega única (270): lo devuelto quedó en el lote «en revisión» de su lote, en la misma Bodega, y ese lote queda retenido.
  const [original] = await q('SELECT code FROM stock_lots WHERE id=$1', [lote]);
  const [rev] = await q('SELECT id,code FROM stock_lots WHERE review_of_lot_id=$1', [lote]);
  assert.equal(rev.code, `${original.code} (en revisión)`);
  assert.equal(await saldo(rev.id, principal), '1.0000');
  assert.equal(await utilizable(principal, disco.id), utilAntes, 'lo que está en revisión no entra al disponible');
  assert.equal((await q("SELECT count(*)::int AS n FROM inventory_lot_holds WHERE lot_id=$1 AND kind='cuarentena' AND released_at IS NULL", [rev.id]))[0].n, 1,
    'el lote en revisión queda retenido');
  // Almacén no evalúa ni libera: la interfaz no lo ofrece y la API lo niega sin registrar la operación.
  const cuAlm = alm.page.getByTestId('mat-cuarentena').filter({hasText: orden.folio});
  await cuAlm.waitFor();
  assert.equal(await cuAlm.getByTestId('mat-cu-evaluar').count(), 0);
  let no = await comando(alm.page, `/inventario/cuarentena/${item.id}/evaluacion`, {expected_revision: '1', result: 'apto',
    measurement: {quantity: '1', unit: 'disco', method: 'conteo'}, justification: 'Sin permiso (e2e)'});
  assert.equal(no.status, 403);
  assert.equal(await operaciones(no.key), 0);

  // Calidad, en la interfaz: 0.6 apto (vuelve a su lote original, sin traspaso ni almacén que elegir) y 0.4 no apto.
  const cal = await login('calidad');
  await materialEntregado(cal.page);
  const cuCal = cal.page.getByTestId('mat-cuarentena').filter({hasText: orden.folio});
  await cuCal.getByTestId('mat-cu-evaluar').click();
  let edlg = cal.page.getByRole('dialog').filter({hasText: 'Evaluar material en cuarentena'});
  await edlg.getByTestId('mat-resultado-apto').click();
  await edlg.getByText('Apto: vuelve a su lote original y queda disponible.').waitFor();
  assert.equal(await edlg.getByTestId('mat-evaluar-almacen').count(), 0, 'sin almacén al que liberar');
  await evaluarEnDialogo(cal.page, edlg, {resultado: 'apto', cantidad: '0.6', justificacion: `Empaque íntegro (e2e ${tag})`});
  await cal.page.getByText(/EV-\d+: 0\.6 disco aptos: vuelven a su lote en ALMACEN-PRINCIPAL \(evaluación manual\)/).waitFor();
  // Se espera a que la fila recargue (revisión nueva) antes de evaluar otra vez; si no, la segunda evaluación sale con la
  // revisión anterior y el servidor responde 409 REVISION_CAMBIO.
  await cuCal.getByTestId('mat-cu-pendiente').filter({hasText: /En evaluación 0\.4\b/}).waitFor();
  await cuCal.getByTestId('mat-cu-evaluar').click();
  edlg = cal.page.getByRole('dialog').filter({hasText: 'Evaluar material en cuarentena'});
  await evaluarEnDialogo(cal.page, edlg, {resultado: 'no_apto', cantidad: '0.4', justificacion: `Disco astillado (e2e ${tag})`});
  await cal.page.getByText(/EV-\d+: 0\.4 disco no aptos · retenidos en CU-\d+ hasta su baja/).waitFor();
  const [it] = await q('SELECT pending::text AS p,released::text AS r,rejected::text AS x FROM inventory_quarantine_items WHERE id=$1', [item.id]);
  assert.deepEqual(it, {p: '0.0000', r: '0.6000', x: '0.4000'});
  assert.equal(await saldo(rev.id, principal), '0.4000', 'lo no apto sigue identificado y retenido en el lote en revisión');
  assert.equal(await utilizable(principal, disco.id), (await q('SELECT ($1::numeric+0.6)::numeric(14,4)::text AS v', [utilAntes]))[0].v);
  // El reintegro es un par de ajustes ligado a la evaluación: sale del lote en revisión y entra al lote original, en la Bodega.
  const [liberacion] = await q(`SELECT ev.justification,u.display_name AS evaluo,ev.transfer_id,mi.quantity::text AS q,mo.lot_id AS desde,mi.lot_id AS hacia,
      mo.warehouse_id AS de_almacen,mi.warehouse_id AS a_almacen FROM inventory_material_evaluations ev JOIN users u ON u.id=ev.evaluated_by
    JOIN stock_movements mo ON mo.id=ev.release_out_movement_id JOIN stock_movements mi ON mi.id=ev.release_in_movement_id
    WHERE ev.item_id=$1 AND ev.result='apto'`, [item.id]);
  assert.deepEqual([liberacion.justification, liberacion.q, liberacion.desde, liberacion.hacia, liberacion.transfer_id],
    [`Empaque íntegro (e2e ${tag})`, '0.6000', rev.id, lote, null]);
  assert.deepEqual([liberacion.de_almacen, liberacion.a_almacen], [principal, principal]);
  assert.match(liberacion.evaluo, /Calidad/);
  // Calidad evalúa no apto 0.5 de lo entregado (sigue en la mesa): queda retenido hasta su baja.
  await cal.page.getByTestId('mat-entrega').filter({hasText: orden.folio}).getByTestId('mat-evaluar').click();
  edlg = cal.page.getByRole('dialog').filter({hasText: 'Evaluar material entregado'});
  await evaluarEnDialogo(cal.page, edlg, {resultado: 'no_apto', cantidad: '0.5', justificacion: `Disco con fresado parcial (e2e ${tag})`});
  await cal.page.getByText(/EV-\d+: 0\.5 disco no aptos · retenidos hasta su baja/).waitFor();
  assert.deepEqual(await custodia(entrega), {...CERO, pending: '1.5000', returned: '1.0000', rejected: '0.5000'});
  // Calidad no da de baja: la interfaz no lo ofrece y la API lo niega sin registrar la operación.
  await cal.page.getByTestId('mat-no-apto').first().waitFor();
  assert.equal(await cal.page.getByTestId('mat-baja').count(), 0);
  const [evEntrega] = await q("SELECT id FROM inventory_material_evaluations WHERE delivery_movement_id=$1 AND result='no_apto'", [entrega]);
  no = await comando(cal.page, `/inventario/evaluaciones/${evEntrega.id}/baja`, {quantity: '0.5', reason_code: motivo.code});
  assert.equal(no.status, 403);
  assert.equal(await operaciones(no.key), 0);

  // Almacén da de baja lo entregado no apto desde la interfaz. La primera respuesta se pierde en la red (el servidor sí la
  // aplicó); al volver a enviar lo mismo, la clave se conserva y no se aplica dos veces (DEF-INV-02).
  await materialEntregado(alm.page);
  await alm.page.getByTestId('mat-no-apto').filter({hasText: '(entregado)'}).filter({hasText: orden.folio}).getByTestId('mat-baja').click();
  const bdlg = alm.page.getByRole('dialog').filter({hasText: 'Dar de baja lo no apto'});
  await bdlg.getByText(/ya salió con la entrega; la baja lo clasifica sin otra salida del almacén/).waitFor();
  await elegir(alm.page, bdlg.getByTestId('mat-baja-motivo'), motivo.label);
  const claves = [];
  let perder = true;
  await alm.page.route('**/api/v1/inventario/evaluaciones/*/baja', async (route) => {
    claves.push(route.request().headers()['idempotency-key']);
    if (perder) { perder = false; await route.fetch(); await route.abort('failed'); return; }
    await route.continue();
  });
  const bajas = async id => (await q('SELECT count(*)::int AS n FROM inventory_material_disposals WHERE evaluation_id=$1', [id]))[0].n;
  await bdlg.getByTestId('mat-baja-enviar').click();
  await esperar(async () => (await bajas(evEntrega.id)) === 1, 'el servidor aplicó la primera baja aunque la respuesta se perdió');
  await bdlg.getByTestId('mat-baja-enviar').waitFor();
  await esperar(async () => bdlg.getByTestId('mat-baja-enviar').isEnabled(), 'el formulario permite reintentar');
  await bdlg.getByTestId('mat-baja-enviar').click();
  await alm.page.getByText(/BJ-\d+: 0\.5 disco dados de baja \(EV-\d+\) · sin otra salida: ya había salido con la entrega/).waitFor();
  await alm.page.unroute('**/api/v1/inventario/evaluaciones/*/baja');
  assert.equal(claves.length, 2);
  assert.equal(claves[0], claves[1], 'el reintento usa la misma clave de operación');
  assert.equal(await bajas(evEntrega.id), 1, 'una sola baja');
  assert.equal(await operaciones(claves[0]), 1);
  assert.deepEqual(await custodia(entrega), {...CERO, pending: '1.5000', returned: '1.0000', written_off: '0.5000'});
  assert.equal((await q('SELECT count(*)::int AS n FROM inventory_losses WHERE lot_id=$1', [lote]))[0].n, 0, 'lo entregado no se descuenta otra vez');

  // Dos bajas simultáneas de lo no apto en cuarentena (Almacén y Administración, ambos con inventario.ajustar): una sola aplica.
  const adm = await login('admin-lab');
  const [evQ] = await q("SELECT id FROM inventory_material_evaluations WHERE item_id=$1 AND result='no_apto'", [item.id]);
  const par = await Promise.all([alm, adm].map(s => comando(s.page, `/inventario/evaluaciones/${evQ.id}/baja`, {quantity: '0.4', reason_code: motivo.code})));
  assert.deepEqual(par.map(x => x.status).sort(), [201, 409], JSON.stringify(par.map(x => x.body)));
  assert.equal(par.find(x => x.status === 409).body.code, 'BAJA_EXCEDE');
  const perdidas = await q(`SELECT lo.kind,lo.quantity::text AS q,w.code,lo.lot_id=$2 AS del_lote_en_revision FROM inventory_material_disposals d
    JOIN inventory_losses lo ON lo.id=d.loss_id JOIN warehouses w ON w.id=lo.warehouse_id WHERE d.evaluation_id=$1`, [evQ.id, rev.id]);
  assert.deepEqual(perdidas, [{kind: 'baja', q: '0.4000', code: 'ALMACEN-PRINCIPAL', del_lote_en_revision: true}], 'una sola salida, ligada a la evaluación');
  assert.equal(await saldo(rev.id, principal), '0.0000');

  // La historia completa queda visible: evaluaciones con quién, cuánto, resultado, dictamen y baja.
  await materialEntregado(cal.page);
  await cal.page.getByTestId('mat-estado').click();
  await cal.page.getByRole('option', {name: 'Todo el historial'}).click();
  const historia = cal.page.getByTestId('mat-cuarentena').filter({hasText: orden.folio});
  const apta = historia.locator('[data-testid="mat-evaluacion"][data-resultado="apto"]');
  await apta.waitFor();
  assert.doesNotMatch(await apta.innerText(), /liberado a/, 'lo apto volvió a su lote: sin traspaso a otro almacén');
  await historia.getByText(/BJ-\d+: baja de 0\.4 disco · motivo: .* · salida MER-\d+/).waitFor();
  for (const s of [alm, cal, adm]) { assert.deepEqual(s.errores, []); await s.context.close(); }
});

// Bodega única (270): ya no hay traspaso a un almacén de cuarentena. Lo que vuelve de un trabajo y Calidad debe revisar se
// devuelve desde Movimientos marcando «Calidad debe evaluarlo»: entra a la Bodega como lote «en revisión».
test('devolver desde Movimientos para que Calidad lo evalúe: entra al lote en revisión, fuera del disponible, y lo apto vuelve a su lote; sin traspaso', async () => {
  const rec = await login('recepcion');
  const ctx = await contexto(rec.page);
  const [dentista] = await q('SELECT dentist_id FROM customer_dentists WHERE customer_id=$1 AND active ORDER BY dentist_id LIMIT 1', [ctx.customer_id]);
  const it = await corona();
  const alta = await comando(rec.page, '/orders', {contract_version: '2', customer_id: ctx.customer_id, context_id: ctx.context_id,
    header: {patient_reference: `Paciente ${tag} REV · SINTÉTICO`, requesting_dentist_id: dentista.dentist_id},
    works: [{client_work_key: randomUUID(), category: it.category, catalog_item_id: it.id, catalog_item_version: it.version, quantity: '2', unit: it.unit,
      details_schema_version: it.details_schema_version, details: {}}]}, {headers: {'X-Order-Context': ctx.context_id}});
  assert.equal(alta.status, 201, JSON.stringify(alta.body));
  const orderId = alta.body.order_id;
  await demandaProcesada(orderId);
  await rec.context.close();
  const coord = await login('coordinador');
  const det = (await lectura(coord.page, `/tablero/ordenes/${orderId}`)).body;
  const cot = (await lectura(coord.page, `/tablero/ordenes/${orderId}/cotizacion`)).body;
  const ap = await comando(coord.page, `/tablero/ordenes/${orderId}/aprobacion`, {expected_revision: det.revision, priority: 'normal',
    committed_due_date: cot.suggested_committed_due_date, incorporar: true});
  assert.equal(ap.status, 200, JSON.stringify(ap.body));
  await demandaProcesada(orderId);
  await coord.context.close();
  const [up] = await q('SELECT id,code,work_id FROM production_units WHERE order_id=$1', [orderId]);
  const [disco] = await q("SELECT id FROM skus WHERE code='SKU-ZIR-DISCO'");

  const alm = await login('almacen');
  const {lote, almacen: principal} = await entregar(alm.page, up.work_id, orderId, '2');
  const [original] = await q('SELECT code FROM stock_lots WHERE id=$1', [lote]);
  const antes = await utilizable(principal, disco.id);

  await inventarios(alm.page, 'movimientos');
  await alm.page.getByTestId('inv-mov-nuevo').click();
  const sh = alm.page.getByRole('dialog').filter({hasText: 'Registrar movimiento'});
  await sh.getByTestId('inv-mov-tipo').click();
  assert.equal(await alm.page.getByRole('option', {name: /Transferencia entre almacenes/}).count(), 0, 'Movimientos ya no ofrece el traspaso');
  await alm.page.keyboard.press('Escape');
  await elegir(alm.page, sh.getByTestId('inv-mov-tipo'), 'Devolución de trabajo a almacén');
  await elegir(alm.page, sh.getByTestId('inv-mov-sku'), /SKU-ZIR-DISCO/);
  await elegir(alm.page, sh.getByTestId('inv-mov-up'), new RegExp(up.code));
  await elegir(alm.page, sh.getByTestId('inv-mov-lote'), new RegExp(`${original.code} · 2 disco sin consumir`));
  await sh.getByTestId('inv-mov-cantidad').fill('1');
  await elegir(alm.page, sh.getByTestId('inv-mov-recibe'), /Bodega|Almac[eé]n principal/i);
  await elegir(alm.page, sh.getByTestId('inv-mov-devolucion-motivo'), /^Excedente/);
  await sh.getByTestId('inv-mov-en-revision').check();
  // La primera respuesta se pierde en la red (el servidor sí registró la devolución); reenviar lo mismo no la duplica (DEF-INV-02).
  const claves = [];
  let perder = true;
  await alm.page.route('**/api/v1/inventario/devoluciones', async (route) => {
    claves.push(route.request().headers()['idempotency-key']);
    if (perder) { perder = false; await route.fetch(); await route.abort('failed'); return; }
    await route.continue();
  });
  const devoluciones = async () => (await q("SELECT count(*)::int AS n FROM stock_movements WHERE work_id=$1 AND movement_type='devolucion'", [up.work_id]))[0].n;
  await sh.getByTestId('inv-mov-registrar').click();
  await esperar(async () => (await devoluciones()) === 1, 'el servidor registró la devolución aunque la respuesta se perdió');
  await esperar(async () => sh.getByTestId('inv-mov-registrar').isEnabled(), 'el formulario permite reintentar');
  await sh.getByTestId('inv-mov-registrar').click();
  await alm.page.getByText(/: devolución de 1 disco/).waitFor();
  await alm.page.unroute('**/api/v1/inventario/devoluciones');
  assert.equal(claves.length, 2);
  assert.equal(claves[0], claves[1], 'el reintento usa la misma clave de operación');
  assert.equal(await devoluciones(), 1, 'una sola devolución');
  // Entró a la Bodega, al lote «en revisión» del lote entregado, retenido y en evaluación; el lote original no cambió.
  const [rev] = await q('SELECT id,code FROM stock_lots WHERE review_of_lot_id=$1', [lote]);
  assert.equal(rev.code, `${original.code} (en revisión)`);
  const [mov] = await q("SELECT lot_id,warehouse_id FROM stock_movements WHERE work_id=$1 AND movement_type='devolucion'", [up.work_id]);
  assert.deepEqual([mov.lot_id, mov.warehouse_id], [rev.id, principal]);
  assert.equal((await q('SELECT count(*)::int AS n FROM inventory_transfers WHERE lot_id=ANY($1::uuid[])', [[lote, rev.id]]))[0].n, 0, 'sin traspaso');
  const [item] = await q('SELECT id,origin,pending::text AS pending FROM inventory_quarantine_items WHERE lot_id=$1', [rev.id]);
  assert.deepEqual([item.origin, item.pending], ['devolucion', '1.0000']);
  assert.equal(await saldo(rev.id, principal), '1.0000');
  assert.equal(await utilizable(principal, disco.id), antes, 'lo que está en revisión no entra al disponible');
  assert.deepEqual(alm.errores, []);
  await alm.context.close();

  // Calidad lo ve con su origen y lo evalúa apto sin elegir almacén: vuelve a su lote original y queda disponible.
  const cal = await login('calidad');
  await materialEntregado(cal.page);
  const fila = cal.page.getByTestId('mat-cuarentena').filter({hasText: original.code});
  const [{folio}] = await q('SELECT folio FROM order_admin WHERE order_id=$1', [orderId]);
  await fila.getByText(new RegExp(`Devolución (DEV|MC)-\\d+ de ${folio} · trabajo 1`)).waitFor();
  await fila.getByTestId('mat-cu-evaluar').click();
  const dlg = cal.page.getByRole('dialog').filter({hasText: 'Evaluar material en cuarentena'});
  await dlg.getByTestId('mat-resultado-apto').click();
  await dlg.getByText('Apto: vuelve a su lote original y queda disponible.').waitFor();
  assert.equal(await dlg.getByTestId('mat-evaluar-almacen').count(), 0, 'sin almacén al que liberar');
  await evaluarEnDialogo(cal.page, dlg, {resultado: 'apto', cantidad: '1', justificacion: `Sello íntegro tras revisión (e2e ${tag})`});
  await cal.page.getByText(/EV-\d+: 1 disco aptos: vuelven a su lote en ALMACEN-PRINCIPAL/).waitFor();
  assert.equal(await saldo(rev.id, principal), '0.0000');
  assert.equal(await utilizable(principal, disco.id), (await q('SELECT ($1::numeric+1)::numeric(14,4)::text AS v', [antes]))[0].v);
  assert.equal((await q('SELECT count(*)::int AS n FROM inventory_transfers WHERE lot_id=ANY($1::uuid[])', [[lote, rev.id]]))[0].n, 0, 'sin traspaso al liberar');
  assert.deepEqual(cal.errores, []);
  await cal.context.close();
});

test('retiro con material entregado: la obligación del trabajo retirado sigue a la vista de Almacén; Calidad no la conserva y Almacén la devuelve', async () => {
  const rec = await login('recepcion');
  const orden = await capturar(rec.page, {trabajos: ['1', '1'], patient: `Paciente ${tag} M3 · SINTÉTICO`});
  const [, w2] = await q('SELECT id FROM works WHERE order_id=$1 ORDER BY position', [orden.id]);
  const alm = await login('almacen');
  const {entrega} = await entregar(alm.page, w2.id, orden.id, '1');
  const coord = await login('coordinador');
  await devolverOrden(coord.page, orden.id);
  await coord.context.close();

  await abrirCorreccion(rec.page, orden.folio);
  await rec.page.getByLabel('Retirar el trabajo 2').check();
  await rec.page.getByLabel('Motivo de la corrección').fill(`Se retira la segunda corona (e2e ${tag})`);
  await rec.page.getByRole('button', {name: 'Enviar corrección y reenviar a revisión'}).click();
  await rec.page.getByText(/Trabajos retirados: 2/).waitFor();
  await rec.page.getByText(/Material ya entregado queda pendiente de evaluación en Inventarios/).waitFor();
  assert.deepEqual(rec.errores, []);
  await rec.context.close();

  // Calidad: «apto» no se ofrece para un trabajo retirado (no se conserva ni se reasigna).
  const cal = await login('calidad');
  await materialEntregado(cal.page);
  const filaCal = cal.page.getByTestId('mat-entrega').filter({hasText: orden.folio});
  await filaCal.getByText('Trabajo retirado').waitFor();
  await filaCal.getByTestId('mat-evaluar').click();
  const edlg = cal.page.getByRole('dialog').filter({hasText: 'Evaluar material entregado'});
  await edlg.getByText(/Trabajo retirado: su material no se conserva ni se reasigna/).waitFor();
  assert.equal(await edlg.getByTestId('mat-resultado-apto').isDisabled(), true);
  await cal.page.keyboard.press('Escape');
  assert.deepEqual(cal.errores, []);
  await cal.context.close();

  await materialEntregado(alm.page);
  const fila = alm.page.getByTestId('mat-entrega').filter({hasText: orden.folio});
  await fila.getByText('Trabajo retirado').waitFor();
  await fila.getByTestId('mat-resolver').click();
  const dlg = alm.page.getByRole('dialog').filter({hasText: 'Resolver material entregado'});
  await dlg.getByTestId('mat-devolucion-cantidad').fill('1');
  await dlg.getByTestId('mat-resolver-enviar').click();
  await alm.page.getByText(/Resolución registrada: quedan 0 disco pendientes de evaluación · DEV-/).waitFor();
  assert.deepEqual(await custodia(entrega), {...CERO, in_return: '1.0000'});
  const [w] = await q('SELECT retired_at IS NOT NULL AS retirado FROM works WHERE id=$1', [w2.id]);
  assert.equal(w.retirado, true);
  // La devolución pendiente del retirado sigue a la vista de Almacén para recibirla.
  await alm.page.getByTestId('mat-devolucion').filter({hasText: orden.folio}).filter({hasText: '(retirado)'}).getByTestId('mat-recibir').waitFor();
  assert.deepEqual(alm.errores, []);
  await alm.context.close();
});
