import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {pagosYCostos, owner, sesion, nuevaApp, cliente, config, ALMACEN_PRINCIPAL, emitirDemandaLegada} from './helpers.js';
import {createDispatcher} from '../src/dispatcher.js';
import {availabilitySql} from '../src/stock-availability.js';
import {poolRuntime} from '../src/conexiones.js';

// Material entregado al corregir o retirar trabajos y material en evaluación (migraciones 040 y 041; política aprobada por
// David el 2026-10-04 y su autorización de construcción; docs/ERP-PENDIENTES.md §9 y §10), sobre PostgreSQL real con los
// comandos reales. Los criterios de reutilización son SINTÉTICOS; sin criterio, Calidad evalúa manualmente.
let app, http, runtime;
const S = {};
const lab = config.labId;
const sufijo = randomUUID().slice(0, 6).toUpperCase();
let lotes = 0;
before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  runtime = poolRuntime(config);
  for (const u of ['recepcion', 'coordinador', 'tecnico', 'almacen', 'admin', 'calidad']) S[u] = await sesion(u);
  // Recepción ya no trae «Pagos y costos» de fábrica (David, 2026-12-08): esta prueba se lo da como lo haría el administrador.
  await pagosYCostos(http, S.admin, ['recepcion']);
});
after(async () => {await pagosYCostos(http, S.admin, ['recepcion'], false); await criterios([]); await app.close(); await runtime.end(); await owner.end();});

const ctxDe = async code => (await owner.query(`SELECT oc.id AS context_id,cp.customer_id FROM order_contexts oc
  JOIN customer_profiles cp ON cp.laboratory_id=oc.laboratory_id
  WHERE oc.laboratory_id=$1 AND oc.user_id=$2 AND oc.kind='lab_staff' AND oc.capture_duty='reception' AND oc.customer_id IS NULL AND cp.code=$3`, [lab, S.recepcion.user, code])).rows[0];
const item = async name => (await owner.query(`SELECT i.id,i.category,i.current_version::text AS version,v.unit,v.details_schema_version FROM catalog_items i
  JOIN catalog_item_versions v ON (v.laboratory_id,v.item_id,v.version)=(i.laboratory_id,i.id,i.current_version) WHERE i.laboratory_id=$1 AND v.display_name=$2`,
[lab, name])).rows[0];
const skuDe = async code => (await owner.query('SELECT id,unit FROM skus WHERE laboratory_id=$1 AND code=$2', [lab, code])).rows[0];
const almacen = async code => (await owner.query('SELECT id FROM warehouses WHERE laboratory_id=$1 AND code=$2', [lab, code])).rows[0].id;
const codigoAlmacen = async id => (await owner.query('SELECT code FROM warehouses WHERE laboratory_id=$1 AND id=$2', [lab, id])).rows[0].code;
const detalle = async id => (await http.get(S.coordinador, `/api/v1/tablero/ordenes/${id}`)).body;
const hoyMas = async dias => (await owner.query("SELECT ((clock_timestamp() AT TIME ZONE 'America/Mexico_City')::date+$1::int)::text AS d", [dias])).rows[0].d;

async function capturar(trabajos, patient) {
  const ctx = await ctxDe('CLN-001');
  const [{dentist_id}] = (await owner.query('SELECT dentist_id FROM customer_dentists WHERE laboratory_id=$1 AND customer_id=$2 AND active ORDER BY dentist_id LIMIT 1',
    [lab, ctx.customer_id])).rows;
  const works = [];
  for (const t of trabajos) {
    const it = await item(t.variant);
    works.push({client_work_key: randomUUID(), category: it.category, catalog_item_id: it.id, catalog_item_version: it.version, quantity: t.quantity, unit: it.unit,
      details_schema_version: it.details_schema_version, details: {}});
  }
  const r = await http.post(S.recepcion, '/api/v1/orders', {contract_version: '2', customer_id: ctx.customer_id, context_id: ctx.context_id,
    header: {patient_reference: `${patient} ${sufijo} · SINTÉTICO`, requesting_dentist_id: dentist_id}, works}, {extraHeaders: {'x-order-context': ctx.context_id}});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  // Decisión 35 (David, 2026-10-21): la demanda nace al aprobar. Estas pruebas parten del estado previo (demanda emitida al capturar).
  await emitirDemandaLegada(r.body.order_id, r.key);
  return r.body.order_id;
}
// Procesa la demanda pendiente de la orden (orden_enviada). material_surtido es un tipo diferido: el despachador no lo publica.
// D1 (David, 2026-10-04): la reserva nace al aprobar y una orden aprobada ya no vuelve a corrección, así que el material
// surtido a una orden que después se corrige solo existe en datos previos a D1 (o en futuras correcciones después de aprobar).
// La lógica de esa corrección se conserva; estas pruebas recrean ese estado procesando la demanda con el consumidor sin el
// corte de D1 (como antes de D1: reserva al capturar). La reserva al aprobar se prueba en reservas-aprobacion.test.js.
const PREVIO_D1 = {...config, reservarAlCapturar: true};
async function procesar(orderId) {
  const ids = (await owner.query("SELECT id FROM business_events WHERE laboratory_id=$1 AND order_id=$2 AND published_at IS NULL AND type='orden_enviada'",
    [lab, orderId])).rows.map(r => r.id);
  if (!ids.length) return;
  const errores = [];
  const s = await createDispatcher(runtime, PREVIO_D1, {eventIds: ids, batch: ids.length + 1, onError: e => errores.push(e)}).tick();
  assert.deepEqual(errores.map(e => e.message), []);
  assert.equal(s.published, ids.length, JSON.stringify(s));
}
async function devolver(orderId) {
  const d = await detalle(orderId);
  const r = await http.post(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/revision`, {expected_revision: d.revision, observations: 'Cantidad por corregir (prueba)'});
  assert.equal(r.status, 200, JSON.stringify(r.body));
}
const trabajos = async orderId => (await owner.query(`SELECT w.id,w.position,w.work_revision::text AS rev,(w.retired_at IS NOT NULL) AS retirado FROM works w
  WHERE w.laboratory_id=$1 AND w.order_id=$2 ORDER BY w.position`, [lab, orderId])).rows;
async function corregir(orderId, {works = [], withdrawn = []}) {
  const ctx = await ctxDe('CLN-001');
  const d = await detalle(orderId);
  const body = {contract_version: '2', customer_id: ctx.customer_id, context_id: ctx.context_id, expected_revision: d.revision, reason: 'Corrección con material entregado (prueba)',
    works: [], withdrawn_work_ids: withdrawn};
  for (const w of works) {
    const it = await item(w.variant);
    body.works.push({work_id: w.id, category: it.category, catalog_item_id: it.id, catalog_item_version: it.version, quantity: w.quantity, unit: it.unit,
      details_schema_version: it.details_schema_version});
  }
  return http.raw(S.recepcion, {method: 'PATCH', url: `/api/v1/orders/${orderId}`, payload: body, headers: {'idempotency-key': randomUUID(), 'x-order-context': ctx.context_id}});
}
async function recibirLote(skuCode, quantity, warehouseId = ALMACEN_PRINCIPAL) {
  const sku = await skuDe(skuCode);
  lotes += 1;
  const r = await http.post(S.almacen, '/api/v1/inventario/recepciones', {contract_version: '1', warehouse_id: warehouseId, reference: `PRUEBA ${sufijo}-${lotes}`,
    lines: [{sku_id: sku.id, new_lot: {code: `MC-${sufijo}-${lotes}`, expires_at: await hoyMas(400)}, quantity}]});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body.lines[0].lot_id;
}
async function surtir(orderId, workId, skuCode, lotId, quantity) {
  const res = (await owner.query(`SELECT r.id,r.warehouse_id FROM stock_reservations r JOIN skus s ON (s.laboratory_id,s.id)=(r.laboratory_id,r.sku_id)
    WHERE r.laboratory_id=$1 AND r.work_id=$2 AND s.code=$3 AND r.status IN ('reservada','faltante')`, [lab, workId, skuCode])).rows[0];
  const r = await http.post(S.almacen, '/api/v1/inventario/surtidos', {contract_version: '1', order_id: orderId, warehouse_id: res.warehouse_id,
    lines: [{reservation_id: res.id, lot_id: lotId, quantity}]});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body.movements[0].movement_id;
}
const custodia = async movementId => (await owner.query(`SELECT revision::text AS revision,delivered::text AS delivered,assigned::text AS assigned,pending::text AS pending,
  in_return::text AS in_return,returned::text AS returned,consumed::text AS consumed,lost::text AS lost,rejected::text AS rejected,written_off::text AS written_off
  FROM inventory_delivery_custody WHERE laboratory_id=$1 AND delivery_movement_id=$2`, [lab, movementId])).rows[0];
const cobertura = async (workId, skuCode) => (await owner.query(`SELECT v.demand::text AS demand,v.provisional::text AS provisional FROM inventory_work_material_coverage v
  JOIN skus s ON (s.laboratory_id,s.id)=(v.laboratory_id,v.sku_id) WHERE v.laboratory_id=$1 AND v.work_id=$2 AND s.code=$3`, [lab, workId, skuCode])).rows[0];
const reservas = async (workId, skuCode) => (await owner.query(`SELECT r.status,r.quantity::text AS quantity,r.fulfilled::text AS fulfilled FROM stock_reservations r
  JOIN skus s ON (s.laboratory_id,s.id)=(r.laboratory_id,r.sku_id) WHERE r.laboratory_id=$1 AND r.work_id=$2 AND s.code=$3 ORDER BY r.created_at,r.id`,
[lab, workId, skuCode])).rows;
const movimientos = async workId => (await owner.query(`SELECT movement_type AS t,quantity::text AS q FROM stock_movements WHERE laboratory_id=$1 AND work_id=$2
  ORDER BY created_at,id`, [lab, workId])).rows;
const saldo = async (lotId, warehouseId) => (await owner.query('SELECT coalesce(sum(on_hand),0)::numeric(14,4)::text AS q FROM stock_balances WHERE laboratory_id=$1 AND lot_id=$2 AND warehouse_id=$3',
  [lab, lotId, warehouseId])).rows[0].q;
// 270: lo que pide evaluación entra al lote «en revisión» de su lote, en la Bodega.
const revisionDe = async lot => (await owner.query('SELECT id FROM stock_lots WHERE laboratory_id=$1 AND review_of_lot_id=$2', [lab, lot])).rows[0]?.id;
const itemDe = async movementId => (await owner.query(`SELECT id,revision::text AS revision,origin,quantity::text AS quantity,pending::text AS pending,released::text AS released,
  rejected::text AS rejected,written_off::text AS written_off FROM inventory_quarantine_items WHERE laboratory_id=$1 AND movement_id=$2`, [lab, movementId])).rows[0];
const itemPorId = async id => (await owner.query(`SELECT id,revision::text AS revision,pending::text AS pending,released::text AS released,rejected::text AS rejected,
  written_off::text AS written_off FROM inventory_quarantine_items WHERE laboratory_id=$1 AND id=$2`, [lab, id])).rows[0];
const resolver = (who, id, revision, lines, {key = randomUUID()} = {}) => http.post(who, `/api/v1/inventario/material-entregado/${id}/resolucion`,
  {expected_revision: revision, lines}, {key});
const medicion = (quantity, unit = 'disco', method = 'conteo') => ({quantity, unit, method});
const evaluarEntrega = (who, id, revision, result, measurement, {key = randomUUID(), justification = 'Dictamen SINTÉTICO de prueba'} = {}) => http.post(who,
  `/api/v1/inventario/material-entregado/${id}/evaluacion`, {expected_revision: revision, result, measurement, justification}, {key});
const evaluarCuarentena = (who, id, revision, result, measurement, {key = randomUUID(), justification = 'Dictamen SINTÉTICO de prueba', warehouse_id = null} = {}) =>
  http.post(who, `/api/v1/inventario/cuarentena/${id}/evaluacion`, {expected_revision: revision, result, measurement, justification, warehouse_id}, {key});
const recibir = (who, id, body, {key = randomUUID()} = {}) => http.post(who, `/api/v1/inventario/material-entregado/devoluciones/${id}/recepcion`, body, {key});
const baja = (who, evaluationId, quantity, reason_code, {key = randomUUID()} = {}) => http.post(who, `/api/v1/inventario/evaluaciones/${evaluationId}/baja`,
  {quantity, reason_code, note: 'Baja SINTÉTICA de prueba'}, {key});
const listado = async (who = S.almacen, estado = 'todos') => (await http.get(who, `/api/v1/inventario/material-entregado?estado=${estado}`)).body;
const motivo = async () => (await owner.query("SELECT code FROM tech_catalog_items WHERE laboratory_id=$1 AND catalog_key='motivos_merma' AND active ORDER BY ordinal,code LIMIT 1",
  [lab])).rows[0].code;
async function criterios(lista) {
  const actual = (await http.get(S.admin, '/api/v1/configuracion/ajustes/inventario.reutilizacion')).body;
  const r = await http.post(S.admin, '/api/v1/configuracion/ajustes/inventario.reutilizacion', {expected_revision: actual.revision ?? '0', payload: {criterios: lista},
    reason: 'Criterios SINTÉTICOS de prueba'});
  assert.equal(r.status, 200, JSON.stringify(r.body));
}
const CERAMICA = {categoria: 'ceramica', articulo: null, criterio: 'SINTÉTICO: disco sin fresar y empaque íntegro', requiere_evaluacion: true, metodo_medicion: 'conteo'};
const costoDe = async movementId => (await owner.query(`SELECT unit_cost::numeric(14,4)::text AS unit_cost,cost_source FROM inventory_movement_costs($1,'promedio_ponderado')
  WHERE movement_id=$2`, [lab, movementId])).rows[0];
const utilizable = async (warehouseId, skuCode) => (await owner.query(availabilitySql, [lab, warehouseId, (await skuDe(skuCode)).id, await hoyMas(0)])).rows[0].e;
const ops = async key => (await owner.query('SELECT count(*)::int AS n FROM operations WHERE laboratory_id=$1 AND operation_id=$2', [lab, key])).rows[0].n;
const sub = (a, b) => owner.query('SELECT ($1::numeric-$2::numeric)::numeric(14,4)::text AS d', [a, b]).then(r => r.rows[0].d);

// Corona de zirconio por 3 (3 discos y 0.6 de colorante), 3 discos entregados; devuelta y corregida a 1.
async function coronaEntregadaYCorregida(nombre, {cantidad = '1'} = {}) {
  const lote = await recibirLote('SKU-ZIR-DISCO', '10');
  const orderId = await capturar([{variant: 'Corona de zirconio · EJEMPLO', quantity: '3'}], nombre);
  await procesar(orderId);
  const [w] = await trabajos(orderId);
  const entrega = await surtir(orderId, w.id, 'SKU-ZIR-DISCO', lote, '3');
  const costo = await costoDe(entrega);
  await devolver(orderId);
  const movAntes = await movimientos(w.id);
  const r = await corregir(orderId, {works: [{id: w.id, variant: 'Corona de zirconio · EJEMPLO', quantity: cantidad}]});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  await procesar(orderId);
  return {orderId, w, lote, entrega, costo, movAntes, correccion: r.body};
}

test('corregir con material entregado: queda pendiente de evaluación, sin movimientos, y solo se reserva lo que falta', async () => {
  await criterios([]);
  const {w, entrega, movAntes, correccion} = await coronaEntregadaYCorregida('Paciente EV-1');
  assert.deepEqual(correccion.material_pending.map(m => [m.position, m.sku_code, m.quantity, m.covered]), [[1, 'SKU-ZIR-DISCO', '3.0000', '1.0000']]);
  assert.deepEqual(await movimientos(w.id), movAntes, 'la corrección no mueve existencias ni consume');
  const k = await custodia(entrega);
  assert.deepEqual([k.delivered, k.assigned, k.pending], ['3.0000', '0.0000', '3.0000']);
  assert.deepEqual(await cobertura(w.id, 'SKU-ZIR-DISCO'), {demand: '1.0000', provisional: '1.0000'});
  assert.deepEqual(await reservas(w.id, 'SKU-ZIR-DISCO'), [{status: 'surtida', quantity: '3.0000', fulfilled: '3.0000'}], 'sin reserva nueva del disco');
  const fila = (await listado(S.almacen, 'abiertos')).deliveries.find(x => x.delivery_movement_id === entrega);
  assert.deepEqual([fila.pending, fila.max_conservable, fila.criterion, fila.units.unit, fila.units.purchase_unit], ['3.0000', '1.0000', null, 'disco', 'caja']);
});

test('Calidad conserva lo compatible al corregir (evaluación manual sin criterio): sigue asignado al trabajo, sin devolución, salida ni reserva duplicadas', async () => {
  await criterios([]);
  const {w, entrega, movAntes} = await coronaEntregadaYCorregida('Paciente EV-2');
  let k = await custodia(entrega);
  // Solo Calidad (calidad.liberar_material) evalúa: ni Almacén, ni Administración, ni Coordinación, ni Técnico, ni Recepción.
  for (const who of [S.almacen, S.admin, S.coordinador, S.tecnico, S.recepcion]) {
    const no = await evaluarEntrega(who, entrega, k.revision, 'apto', medicion('1'));
    assert.equal(no.status, 403);
    assert.equal(await ops(no.key), 0);
  }
  // Medición: sin conversión fija no hay cantidad (no se inventa); no se conserva más de lo que la demanda corregida pide.
  assert.equal((await evaluarEntrega(S.calidad, entrega, k.revision, 'apto', medicion('5', 'g', 'pesaje'))).body.code, 'UNIDAD_SIN_CONVERSION');
  assert.equal((await evaluarEntrega(S.calidad, entrega, k.revision, 'apto', medicion('2'))).body.code, 'SIN_DEMANDA_PARA_CONSERVAR');
  assert.equal((await http.post(S.calidad, `/api/v1/inventario/material-entregado/${entrega}/evaluacion`, {expected_revision: k.revision, result: 'apto',
    measurement: medicion('1')})).status, 400, 'la justificación es obligatoria');
  // Apto: 0.2 caja = 1 disco (presentación de compra, conversión fija del catálogo), evaluación manual.
  const key = randomUUID(), justification = 'Disco sellado y sin fresar: compatible con la corona corregida (prueba)';
  const r = await evaluarEntrega(S.calidad, entrega, k.revision, 'apto', medicion('0.2', 'caja', 'conteo'), {key, justification});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual([r.body.result, r.body.quantity, r.body.manual, r.body.custody.assigned, r.body.custody.pending, r.body.additional_reservation],
    ['apto', '1.0000', true, '1.0000', '2.0000', null]);
  assert.deepEqual((await evaluarEntrega(S.calidad, entrega, k.revision, 'apto', medicion('0.2', 'caja', 'conteo'), {key, justification})).body, r.body, 'reintento: mismo acuse');
  const ev = (await owner.query(`SELECT result,quantity::text AS q,measured_quantity::text AS mq,measured_unit,measure_factor::text AS f,measure_method,criterion,justification,
    evaluated_by,measured_by,evaluated_at IS NOT NULL AS fechada FROM inventory_material_evaluations WHERE laboratory_id=$1 AND id=$2`, [lab, r.body.evaluation_id])).rows[0];
  assert.deepEqual([ev.result, ev.q, ev.mq, ev.measured_unit, ev.f, ev.measure_method, ev.criterion, ev.justification, ev.evaluated_by, ev.measured_by, ev.fechada],
    ['apto', '1.0000', '0.2000', 'caja', '5.000000', 'conteo', null, justification, S.calidad.user, S.calidad.user, true]);
  // Sin doble descuento: ningún movimiento nuevo, ninguna reserva nueva del disco; la cobertura quedó confirmada.
  assert.deepEqual(await movimientos(w.id), movAntes);
  assert.deepEqual(await reservas(w.id, 'SKU-ZIR-DISCO'), [{status: 'surtida', quantity: '3.0000', fulfilled: '3.0000'}]);
  assert.deepEqual(await cobertura(w.id, 'SKU-ZIR-DISCO'), {demand: '1.0000', provisional: '0.0000'});
  k = await custodia(entrega);
  assert.deepEqual([k.assigned, k.pending], ['1.0000', '2.0000']);
});

test('corregir con material ya consumido conserva su historial (otra corrección después no lo reescribe)', async () => {
  await criterios([]);
  const {orderId, w, entrega, costo} = await coronaEntregadaYCorregida('Paciente EV-3');
  let k = await custodia(entrega);
  const r = await resolver(S.almacen, entrega, k.revision, [{kind: 'consumido', quantity: '1', note: 'Disco fresado para la versión anterior (prueba)'}]);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  // Segunda corrección (2 coronas): lo consumido sigue consumido y con su costo; lo demás sigue por resolver.
  await devolver(orderId);
  const c2 = await corregir(orderId, {works: [{id: w.id, variant: 'Corona de zirconio · EJEMPLO', quantity: '2'}]});
  assert.equal(c2.status, 200, JSON.stringify(c2.body));
  await procesar(orderId);
  k = await custodia(entrega);
  assert.deepEqual([k.consumed, k.pending, k.assigned], ['1.0000', '2.0000', '0.0000']);
  const historia = (await owner.query(`SELECT kind,quantity::text AS q FROM inventory_custody_entries WHERE laboratory_id=$1 AND delivery_movement_id=$2 ORDER BY number`,
    [lab, entrega])).rows;
  assert.deepEqual(historia.map(h => [h.kind, h.q]), [['por_resolver', '3.0000'], ['consumido', '1.0000']], 'la segunda corrección no duplica lo que ya estaba por resolver');
  assert.deepEqual(await costoDe(entrega), costo, 'el costo de la entrega no cambió');
  assert.deepEqual((await movimientos(w.id)).map(m => [m.t, m.q]), [['surtido', '-3.0000']], 'consumido no es otra salida');
  assert.deepEqual(await cobertura(w.id, 'SKU-ZIR-DISCO'), {demand: '2.0000', provisional: '2.0000'}, 'la demanda corregida (2) la cubre lo pendiente');
});

test('devolver parcialmente, recibir en cuarentena con medición, evaluar y liberar; nada sale de cuarentena por otra vía', async () => {
  await criterios([]);
  const {entrega, lote} = await coronaEntregadaYCorregida('Paciente EV-4');
  let k = await custodia(entrega);
  let r = await resolver(S.almacen, entrega, k.revision, [{kind: 'devolucion', quantity: '1.5'}]);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const dev = r.body.returns[0].return_id;
  const principal = ALMACEN_PRINCIPAL;
  const utilAntes = await utilizable(principal, 'SKU-ZIR-DISCO');
  for (const who of [S.coordinador, S.calidad, S.tecnico]) assert.equal((await recibir(who, dev, {measurement: medicion('1')})).status, 403);
  assert.equal((await recibir(S.almacen, dev, {measurement: medicion('2')})).body.code, 'CANTIDAD_EXCEDE_REGISTRADA');
  // Almacén mide 1 disco (conteo): sin criterio entra a la Bodega como lote «en revisión»; el 0.5 que no llegó vuelve a «por resolver».
  r = await recibir(S.almacen, dev, {measurement: medicion('1'), note: 'Contado en almacén (prueba)'});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual([r.body.retained, r.body.warehouse_code, r.body.shortfall, r.body.criterion], [true, 'ALMACEN-PRINCIPAL', '0.5000', null]);
  k = await custodia(entrega);
  assert.deepEqual([k.pending, k.in_return, k.returned], ['2.0000', '0.0000', '1.0000']);
  const it = await itemDe(r.body.movement_id);
  const revision = await revisionDe(lote);
  assert.ok(revision, 'su lote en revisión');
  assert.deepEqual([it.origin, it.quantity, it.pending], ['devolucion', '1.0000', '1.0000']);
  assert.equal(await saldo(revision, principal), '1.0000');
  assert.equal(await utilizable(principal, 'SKU-ZIR-DISCO'), utilAntes, 'lo que está en cuarentena no entra al disponible');
  // Ninguna otra vía saca material en evaluación.
  const mer = await http.post(S.almacen, '/api/v1/inventario/mermas', {kind: 'merma', lot_id: revision, warehouse_id: principal, quantity: '0.5', reason_code: await motivo()});
  assert.deepEqual([mer.status, mer.body.code], [409, 'MATERIAL_EN_EVALUACION']);
  const bj = await http.post(S.almacen, '/api/v1/inventario/mermas', {kind: 'baja', lot_id: revision, warehouse_id: principal, quantity: '0.5', reason_code: await motivo()});
  assert.deepEqual([bj.status, bj.body.code], [409, 'BAJA_NO_APLICA']);
  // Evaluar y liberar: solo Calidad; manual (sin criterio) con resultado y justificación.
  for (const who of [S.almacen, S.admin, S.coordinador]) assert.equal((await evaluarCuarentena(who, it.id, it.revision, 'apto', medicion('1'))).status, 403);
  const key = randomUUID(), justification = 'Empaque íntegro, apto (prueba)';
  r = await evaluarCuarentena(S.calidad, it.id, it.revision, 'apto', medicion('1'), {key, justification});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual([r.body.result, r.body.manual, r.body.pending, r.body.warehouse_code], ['apto', true, '0.0000', await codigoAlmacen(principal)]);
  assert.deepEqual((await evaluarCuarentena(S.calidad, it.id, it.revision, 'apto', medicion('1'), {key, justification})).body, r.body, 'reintento: mismo acuse');
  assert.equal(await saldo(revision, principal), '0.0000');
  assert.equal(await utilizable(principal, 'SKU-ZIR-DISCO'), (Number(utilAntes) + 1).toFixed(4), 'lo apto vuelve a su lote y al disponible');
  const tras = await itemPorId(it.id);
  assert.deepEqual([tras.pending, tras.released], ['0.0000', '1.0000']);
  const q = (await listado(S.calidad)).quarantine.find(x => x.id === it.id);
  assert.deepEqual([q.return_folio !== null, q.evaluations.length, q.evaluations[0].justification, q.evaluations[0].evaluated_by.includes('Calidad')],
    [true, 1, justification, true]);
});

test('evaluar no apto y dar de baja una sola vez: en cuarentena es una salida; lo entregado no se descuenta dos veces', async () => {
  await criterios([]);
  const codigo = await motivo();
  // a) En cuarentena: devolución recibida → no apto → baja por Almacén con referencia a la evaluación.
  const {entrega, lote} = await coronaEntregadaYCorregida('Paciente EV-5');
  let k = await custodia(entrega);
  let r = await resolver(S.almacen, entrega, k.revision, [{kind: 'devolucion', quantity: '1'}]);
  r = await recibir(S.almacen, r.body.returns[0].return_id, {measurement: medicion('1')});
  const revision = await revisionDe(lote), principal = ALMACEN_PRINCIPAL;
  const it = await itemDe(r.body.movement_id);
  r = await evaluarCuarentena(S.calidad, it.id, it.revision, 'no_apto', medicion('1'), {justification: 'Disco astillado: no apto (prueba)'});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const evQ = r.body.evaluation_id;
  let t = await itemPorId(it.id);
  assert.deepEqual([t.pending, t.rejected], ['0.0000', '1.0000']);
  assert.equal(await saldo(revision, principal), '1.0000', 'mientras no se ejecute la baja sigue identificado y retenido');
  for (const who of [S.calidad, S.coordinador, S.tecnico]) assert.equal((await baja(who, evQ, '1', codigo)).status, 403);
  // Dos bajas simultáneas de lo mismo (Almacén y Administración, ambos con inventario.ajustar): una sola aplica.
  const par = await Promise.all([baja(S.almacen, evQ, '1', codigo), baja(S.admin, evQ, '1', codigo)]);
  assert.deepEqual(par.map(x => x.status).sort(), [201, 409], JSON.stringify(par.map(x => x.body)));
  const i = par.findIndex(x => x.status === 201);
  assert.deepEqual((await baja(i === 0 ? S.almacen : S.admin, evQ, '1', codigo, {key: par[i].key})).body, par[i].body, 'reintento: mismo acuse');
  assert.equal((await baja(S.almacen, evQ, '0.5', codigo)).body.code, 'BAJA_EXCEDE');
  assert.equal(await saldo(revision, principal), '0.0000');
  t = await itemPorId(it.id);
  assert.deepEqual([t.rejected, t.written_off], ['0.0000', '1.0000']);
  const perdida = (await owner.query(`SELECT lo.kind,lo.quantity::text AS q FROM inventory_material_disposals d JOIN inventory_losses lo ON (lo.laboratory_id,lo.id)=(d.laboratory_id,d.loss_id)
    WHERE d.laboratory_id=$1 AND d.evaluation_id=$2`, [lab, evQ])).rows;
  assert.deepEqual(perdida, [{kind: 'baja', q: '1.0000'}], 'una sola salida, ligada a la evaluación');
  // b) Entregado: no apto en custodia → baja clasificada, sin otra salida del almacén.
  k = await custodia(entrega);
  const movAntes = (await owner.query('SELECT count(*)::int AS n FROM stock_movements WHERE laboratory_id=$1', [lab])).rows[0].n;
  r = await evaluarEntrega(S.calidad, entrega, k.revision, 'no_apto', medicion('0.5'), {justification: 'Disco parcialmente fresado, no reutilizable (prueba)'});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual([r.body.custody.pending, r.body.custody.rejected], ['1.5000', '0.5000']);
  const d = await baja(S.almacen, r.body.evaluation_id, '0.5', codigo);
  assert.equal(d.status, 201, JSON.stringify(d.body));
  assert.equal(d.body.loss_folio, null, 'ya salió con la entrega');
  assert.equal((await baja(S.almacen, r.body.evaluation_id, '0.5', codigo)).body.code, 'BAJA_EXCEDE');
  k = await custodia(entrega);
  assert.deepEqual([k.rejected, k.written_off], ['0.0000', '0.5000']);
  assert.equal((await owner.query('SELECT count(*)::int AS n FROM stock_movements WHERE laboratory_id=$1', [lab])).rows[0].n, movAntes, 'sin doble descuento');
  // Lo apto no se da de baja.
  k = await custodia(entrega);
  const apto = await evaluarEntrega(S.calidad, entrega, k.revision, 'apto', medicion('1'));
  assert.equal(apto.status, 200, JSON.stringify(apto.body));
  assert.equal((await baja(S.almacen, apto.body.evaluation_id, '1', codigo)).body.code, 'EVALUACION_APTA');
});

test('trasladar a cuarentena: queda en evaluación con su origen y fuera del disponible hasta evaluarse', async () => {
  await criterios([]);
  const principal = ALMACEN_PRINCIPAL, cuarentena = await almacen('CUARENTENA');
  const lote = await recibirLote('SKU-COLORANTE', '30');
  const utilAntes = await utilizable(principal, 'SKU-COLORANTE');
  const tr = await http.post(S.almacen, '/api/v1/inventario/transferencias', {lot_id: lote, from_warehouse_id: principal, to_warehouse_id: cuarentena, quantity: '10',
    reason: 'Frasco con sello dudoso (prueba)'});
  assert.equal(tr.status, 201, JSON.stringify(tr.body));
  const it = await itemDe(tr.body.in_movement_id);
  assert.deepEqual([it.origin, it.pending], ['ajuste', '10.0000']);
  assert.equal(await utilizable(cuarentena, 'SKU-COLORANTE'), '0');
  const fila = (await listado(S.almacen, 'abiertos')).quarantine.find(x => x.id === it.id);
  assert.deepEqual([fila.transfer_folio, fila.from_warehouse_code], [tr.body.folio, await codigoAlmacen(principal)]);
  const sku = await skuDe('SKU-COLORANTE');
  const eleg = (await http.get(S.almacen, `/api/v1/inventario/lotes-elegibles?sku_id=${sku.id}&warehouse_id=${cuarentena}`)).body;
  assert.ok(Array.isArray(eleg.lots) && eleg.lots.length > 0 && eleg.lots.every(l => !l.eligible), JSON.stringify(eleg));
  // Apto parcial (vuelve a su almacén de origen) y no apto del resto.
  let r = await evaluarCuarentena(S.calidad, it.id, it.revision, 'apto', medicion('6', 'ml', 'volumen'), {justification: 'Sello íntegro (prueba)'});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(await utilizable(principal, 'SKU-COLORANTE'), await sub(utilAntes, '4'));
  const sig = await itemPorId(it.id);
  r = await evaluarCuarentena(S.calidad, it.id, sig.revision, 'no_apto', medicion('4', 'ml', 'volumen'), {justification: 'Sello roto (prueba)'});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const fin = await itemPorId(it.id);
  assert.deepEqual([fin.pending, fin.released, fin.rejected], ['0.0000', '6.0000', '4.0000']);
});

test('recepción sin cuantificar cuando el método no está soportado; después se cuantifica', async () => {
  await criterios([{categoria: null, articulo: 'SKU-ZIR-DISCO', criterio: 'SINTÉTICO: remanente de disco fresado; requiere pesaje no soportado', requiere_evaluacion: true,
    metodo_medicion: 'no_soportado'}]);
  const {entrega, lote} = await coronaEntregadaYCorregida('Paciente EV-6');
  let k = await custodia(entrega);
  let r = await resolver(S.almacen, entrega, k.revision, [{kind: 'devolucion', quantity: '2'}]);
  const dev = r.body.returns[0].return_id;
  assert.equal((await recibir(S.almacen, dev, {measurement: medicion('2')})).body.code, 'METODO_NO_SOPORTADO', 'no se inventa una cantidad');
  r = await recibir(S.almacen, dev, {sin_cuantificar: true, note: 'Remanente de disco fresado: requiere pesaje no soportado (prueba)'});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual([r.body.status, r.body.movement_id], ['sin_cuantificar', null]);
  k = await custodia(entrega);
  assert.deepEqual([k.in_return, k.returned], ['2.0000', '0.0000'], 'sigue identificado como devolución en curso, sin existencia');
  assert.equal(await saldo(lote, await almacen('CUARENTENA')), '0.0000');
  assert.equal((await listado(S.almacen, 'abiertos')).returns.find(x => x.id === dev).status, 'sin_cuantificar');
  // Con un criterio que permite contar, Almacén la cuantifica: entra a cuarentena.
  await criterios([CERAMICA]);
  r = await http.post(S.almacen, `/api/v1/inventario/material-entregado/devoluciones/${dev}/cuantificacion`, {measurement: medicion('2'), note: 'Contados (prueba)'});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual([r.body.status, r.body.retained, r.body.received_quantity], ['recibida', true, '2.0000']);
  const row = (await owner.query('SELECT received_by,quantified_by,reception_note FROM inventory_delivery_returns WHERE laboratory_id=$1 AND id=$2', [lab, dev])).rows[0];
  assert.deepEqual([row.received_by, row.quantified_by, row.reception_note], [S.almacen.user, S.almacen.user, 'Remanente de disco fresado: requiere pesaje no soportado (prueba)']);
});

test('reintentos y concurrencia: resoluciones, recepciones y evaluaciones simultáneas aplican una sola vez', async () => {
  await criterios([CERAMICA, {categoria: null, articulo: 'SKU-ZIR-DISCO', criterio: 'SINTÉTICO: sellado, sin evaluación', requiere_evaluacion: false, metodo_medicion: 'conteo'}]);
  const {entrega, lote} = await coronaEntregadaYCorregida('Paciente EV-7');
  let k = await custodia(entrega);
  let par = await Promise.all([resolver(S.almacen, entrega, k.revision, [{kind: 'devolucion', quantity: '2'}]),
    resolver(S.coordinador, entrega, k.revision, [{kind: 'devolucion', quantity: '2'}])]);
  assert.deepEqual(par.map(x => x.status).sort(), [200, 409]);
  const dev = par.find(x => x.status === 200).body.returns[0].return_id;
  const antes = await saldo(lote, ALMACEN_PRINCIPAL);
  par = await Promise.all([1, 2, 3].map(() => recibir(S.almacen, dev, {measurement: medicion('2')})));
  assert.deepEqual(par.map(x => x.status).sort(), [200, 409, 409]);
  assert.equal(par.find(x => x.status === 200).body.retained, false, 'el criterio del artículo (sin evaluación) manda sobre el de la familia');
  assert.equal(await sub(await saldo(lote, ALMACEN_PRINCIPAL), antes), '2.0000');
  k = await custodia(entrega);
  par = await Promise.all([evaluarEntrega(S.calidad, entrega, k.revision, 'no_apto', medicion('1')), evaluarEntrega(S.calidad, entrega, k.revision, 'no_apto', medicion('1'))]);
  assert.deepEqual(par.map(x => x.status).sort(), [200, 409]);
  assert.equal((await custodia(entrega)).rejected, '1.0000');
});

test('si lo que cubría la demanda corregida resulta no apto, lo que falta se reserva por la vía normal (sin duplicar)', async () => {
  await criterios([]);
  const lote = await recibirLote('SKU-ZIR-DISCO', '10');
  const orderId = await capturar([{variant: 'Corona de zirconio · EJEMPLO', quantity: '1'}], 'Paciente EV-8');
  await procesar(orderId);
  const [w] = await trabajos(orderId);
  const entrega = await surtir(orderId, w.id, 'SKU-ZIR-DISCO', lote, '1');
  await devolver(orderId);
  const c = await corregir(orderId, {works: [{id: w.id, variant: 'Corona de zirconio · EJEMPLO', quantity: '3'}]});
  assert.equal(c.status, 200, JSON.stringify(c.body));
  const k = await custodia(entrega);
  let r = await evaluarEntrega(S.calidad, entrega, k.revision, 'no_apto', medicion('1'));
  assert.deepEqual([r.status, r.body.code], [409, 'DEMANDA_PENDIENTE'], 'espera a que Inventarios procese la demanda corregida');
  assert.deepEqual(await custodia(entrega), k);
  await procesar(orderId);
  r = await evaluarEntrega(S.calidad, entrega, k.revision, 'no_apto', medicion('1'), {justification: 'No apto: se reserva otro (prueba)'});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.additional_reservation, {sku_code: 'SKU-ZIR-DISCO', quantity: '3.0000', additional: '1.0000'});
  await procesar(orderId);
  const disco = await reservas(w.id, 'SKU-ZIR-DISCO');
  assert.deepEqual(disco.map(x => [x.status, x.quantity]), [['surtida', '1.0000'], ['cancelada', '2.0000'], [disco[2].status, '3.0000']]);
});

test('retiro con material entregado: la obligación sigue visible para Almacén; no se conserva ni se reasigna', async () => {
  await criterios([]);
  const lote = await recibirLote('SKU-ZIR-DISCO', '10');
  const orderId = await capturar([{variant: 'Corona de zirconio · EJEMPLO', quantity: '1'}, {variant: 'Corona de zirconio · EJEMPLO', quantity: '2'}], 'Paciente EV-9');
  await procesar(orderId);
  const [w1, w2] = await trabajos(orderId);
  const entrega = await surtir(orderId, w2.id, 'SKU-ZIR-DISCO', lote, '2');
  const reservasW1 = JSON.stringify(await reservas(w1.id, 'SKU-ZIR-DISCO'));
  await devolver(orderId);
  const c = await corregir(orderId, {withdrawn: [w2.id]});
  assert.equal(c.status, 200, JSON.stringify(c.body));
  await procesar(orderId);
  assert.equal(JSON.stringify(await reservas(w1.id, 'SKU-ZIR-DISCO')), reservasW1, 'nada pasa al otro trabajo');
  const k = await custodia(entrega);
  const r = await evaluarEntrega(S.calidad, entrega, k.revision, 'apto', medicion('1'));
  assert.deepEqual([r.status, r.body.code], [409, 'TRABAJO_RETIRADO']);
  const fila = (await listado(S.almacen, 'abiertos')).deliveries.find(x => x.delivery_movement_id === entrega);
  assert.deepEqual([fila.retired, fila.pending, fila.max_conservable], [true, '2.0000', '0.0000']);
  assert.equal((await http.get(S.recepcion, '/api/v1/inventario/material-entregado')).status, 403);
});

test('costo histórico: corregir, evaluar o devolver no cambian el costo de la entrega; la devolución hereda su costo aunque el promedio cambie', async () => {
  await criterios([{categoria: 'ceramica', articulo: null, criterio: 'SINTÉTICO: sellado', requiere_evaluacion: false, metodo_medicion: 'conteo'}]);
  const {orderId, entrega, costo} = await coronaEntregadaYCorregida('Paciente EV-10');
  const sku = await skuDe('SKU-ZIR-DISCO');
  const proveedor = (await owner.query('SELECT id FROM inventory_suppliers WHERE laboratory_id=$1 AND active ORDER BY code LIMIT 1', [lab])).rows[0].id;
  let oc = await http.post(S.almacen, '/api/v1/inventario/compras/ordenes', {supplier_id: proveedor, warehouse_id: ALMACEN_PRINCIPAL,
    lines: [{sku_id: sku.id, quantity: '5'}]});
  assert.equal(oc.status, 201, JSON.stringify(oc.body));
  const ocId = oc.body.purchase_order_id;
  // AUD-03: el precio lo captura quien tiene el permiso de costos (Recepción, «Pagos y costos» en la semilla de desarrollo).
  oc = await http.post(S.recepcion, `/api/v1/inventario/compras/ordenes/${ocId}/precios`, {expected_revision: oc.body.revision, lines: [{line: 1, unit_cost: '9999.0000'}]});
  assert.equal(oc.status, 200, JSON.stringify(oc.body));
  oc = await http.post(S.admin, `/api/v1/inventario/compras/ordenes/${ocId}/aprobacion`, {expected_revision: oc.body.revision, note: 'Compra conforme (prueba)'});
  assert.equal(oc.status, 200, JSON.stringify(oc.body));
  oc = await http.post(S.almacen, `/api/v1/inventario/compras/ordenes/${ocId}/envio`, {expected_revision: oc.body.revision});
  assert.equal(oc.status, 200, JSON.stringify(oc.body));
  oc = await http.post(S.almacen, `/api/v1/inventario/compras/ordenes/${ocId}/recepcion`, {expected_revision: oc.body.revision,
    lines: [{line: 1, new_lot: {code: `OC-${sufijo}`, expires_at: await hoyMas(500)}, quantity: '5'}]});
  assert.equal(oc.status, 201, JSON.stringify(oc.body));
  const k = await custodia(entrega);
  let r = await resolver(S.almacen, entrega, k.revision, [{kind: 'consumido', quantity: '0.5'}, {kind: 'perdido', quantity: '0.5', reason_code: await motivo()},
    {kind: 'devolucion', quantity: '1'}]);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await recibir(S.almacen, r.body.returns[0].return_id, {measurement: medicion('1')});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(await costoDe(entrega), costo, 'el costo de la entrega no cambió');
  assert.deepEqual(await costoDe(r.body.movement_id), {unit_cost: costo.unit_cost, cost_source: 'entrega'}, 'la devolución hereda el costo de su entrega');
  const neto = (await owner.query(`SELECT round(sum(-m.quantity*mc.unit_cost),2)::text AS v FROM stock_movements m
    JOIN inventory_movement_costs($1,'promedio_ponderado') mc ON mc.movement_id=m.id WHERE m.laboratory_id=$1 AND m.order_id=$2
    AND m.movement_type IN ('surtido','consumo','devolucion') AND m.sku_id=$3`, [lab, orderId, sku.id])).rows[0].v;
  assert.equal(neto, (await owner.query('SELECT round(2*$1::numeric,2)::text AS v', [costo.unit_cost])).rows[0].v, 'lo consumido y perdido siguen cargados a la orden');
});

test('defensas de la base: estados sin su historia, salidas de cuarentena, evaluaciones reescritas y bajas de más se rechazan', async () => {
  await criterios([]);
  const {entrega, lote} = await coronaEntregadaYCorregida('Paciente EV-11');
  let k = await custodia(entrega);
  let r = await resolver(S.almacen, entrega, k.revision, [{kind: 'devolucion', quantity: '1'}]);
  r = await recibir(S.almacen, r.body.returns[0].return_id, {measurement: medicion('1')});
  const it = await itemDe(r.body.movement_id);
  k = await custodia(entrega);
  const ev = await evaluarEntrega(S.calidad, entrega, k.revision, 'no_apto', medicion('0.5'));
  assert.equal(ev.status, 200, JSON.stringify(ev.body));
  const revision = await revisionDe(lote), cuarentena = ALMACEN_PRINCIPAL;
  const intento = async (sql, params, patron) => {
    const c = await runtime.connect();
    try {
      await c.query('BEGIN');
      await assert.rejects(async () => {await c.query(sql, params); await c.query('COMMIT');}, patron);
    } finally {await c.query('ROLLBACK').catch(() => {}); c.release();}
  };
  await intento('UPDATE inventory_delivery_custody SET pending=pending-1,assigned=assigned+1,revision=revision+1 WHERE laboratory_id=$1 AND delivery_movement_id=$2',
    [lab, entrega], /disagrees with its entries/);
  await intento('UPDATE inventory_delivery_custody SET pending=pending+1,revision=revision+1 WHERE laboratory_id=$1 AND delivery_movement_id=$2', [lab, entrega],
    /inventory_delivery_custody_balance/);
  await intento('UPDATE inventory_quarantine_items SET pending=pending-1,released=released+1,revision=revision+1 WHERE laboratory_id=$1 AND id=$2', [lab, it.id],
    /disagrees with its evaluations/);
  const sku = await skuDe('SKU-ZIR-DISCO');
  await intento(`INSERT INTO stock_movements(laboratory_id,id,sku_id,lot_id,warehouse_id,movement_type,quantity,unit,actor_id,reason)
    VALUES($1,$2,$3,$4,$5,'merma',-0.5,'disco',$6,'por fuera (prueba)')`, [lab, randomUUID(), sku.id, revision, cuarentena, S.almacen.user], /MATERIAL_EN_EVALUACION/);
  // El runtime ni siquiera tiene UPDATE sobre las evaluaciones (y el disparador las haría inmutables de todos modos).
  await intento('UPDATE inventory_material_evaluations SET justification=$3 WHERE laboratory_id=$1 AND id=$2', [lab, ev.body.evaluation_id, 'reescrita'],
    /permission denied|immutable historical record/);
  await assert.rejects(owner.query('UPDATE inventory_material_evaluations SET justification=$3 WHERE laboratory_id=$1 AND id=$2', [lab, ev.body.evaluation_id, 'reescrita']),
    /immutable historical record/);
  const op = (await owner.query('SELECT actor_id,operation_id FROM operations WHERE laboratory_id=$1 AND actor_id=$2 LIMIT 1', [lab, S.almacen.user])).rows[0];
  await intento(`INSERT INTO inventory_material_disposals(laboratory_id,id,evaluation_id,quantity,reason_code,executed_by,operation_id) VALUES($1,$2,$3,1,$4,$5,$6)`,
    [lab, randomUUID(), ev.body.evaluation_id, await motivo(), op.actor_id, op.operation_id], /cannot exceed/);
});

test('Administración de accesos puede asignar calidad.liberar_material a otro responsable y retirárselo; sin el permiso se niega', async () => {
  await criterios([]);
  const {entrega} = await coronaEntregadaYCorregida('Paciente EV-12');
  let k = await custodia(entrega);
  let r = await evaluarEntrega(S.tecnico, entrega, k.revision, 'no_apto', medicion('1'));
  assert.equal(r.status, 403);
  assert.equal(await ops(r.key), 0);
  // Administración (configuracion.usuarios) define un rol con el permiso y lo asigna al técnico: nada más lo habilita.
  r = await http.post(S.admin, '/api/v1/configuracion/roles', {label: `Responsable técnico ${sufijo} · SINTÉTICO`, permisos: ['calidad.liberar_material', 'inventario.leer']});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const rol = r.body.role_id;
  r = await http.post(S.admin, `/api/v1/configuracion/usuarios/${S.tecnico.user}/roles`, {role_id: rol, miembro: true});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await evaluarEntrega(await sesion('tecnico'), entrega, k.revision, 'no_apto', medicion('1'), {justification: 'Evaluado por el responsable designado (prueba)'});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const ev = (await owner.query('SELECT evaluated_by,justification FROM inventory_material_evaluations WHERE laboratory_id=$1 AND id=$2', [lab, r.body.evaluation_id])).rows[0];
  assert.deepEqual(ev, {evaluated_by: S.tecnico.user, justification: 'Evaluado por el responsable designado (prueba)'});
  // Retirado el rol, se vuelve a negar (la baja sigue siendo de Almacén: el responsable técnico no la ejecuta).
  assert.equal((await baja(await sesion('tecnico'), r.body.evaluation_id, '1', await motivo())).status, 403);
  r = await http.post(S.admin, `/api/v1/configuracion/usuarios/${S.tecnico.user}/roles`, {role_id: rol, miembro: false});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  k = await custodia(entrega);
  r = await evaluarEntrega(await sesion('tecnico'), entrega, k.revision, 'no_apto', medicion('1'));
  assert.equal(r.status, 403);
  assert.equal(await ops(r.key), 0);
});

test('recibir directamente en cuarentena: entra en evaluación ligado a su recepción y fuera del disponible; liberar exige elegir el almacén', async () => {
  await criterios([]);
  const cuarentena = await almacen('CUARENTENA');
  const lote = await recibirLote('SKU-COLORANTE', '12', cuarentena);
  const mov = (await owner.query("SELECT id FROM stock_movements WHERE laboratory_id=$1 AND lot_id=$2 AND movement_type='recepcion'", [lab, lote])).rows[0].id;
  const it = await itemDe(mov);
  assert.deepEqual([it.origin, it.quantity, it.pending], ['recepcion', '12.0000', '12.0000']);
  assert.equal(await utilizable(cuarentena, 'SKU-COLORANTE'), '0');
  const sku = await skuDe('SKU-COLORANTE');
  const eleg = (await http.get(S.almacen, `/api/v1/inventario/lotes-elegibles?sku_id=${sku.id}&warehouse_id=${cuarentena}`)).body;
  assert.ok(eleg.lots.length > 0 && eleg.lots.every(l => !l.eligible), 'ningún consumo ni surtido lo toma');
  const fila = (await listado(S.calidad, 'abiertos')).quarantine.find(x => x.id === it.id);
  assert.deepEqual([fila.origin, fila.entered_by.includes('Almac'), fila.return_folio, fila.transfer_folio], ['recepcion', true, null, null]);
  // Sin almacén de destino (no hay origen al que volver) no se libera: la evaluación no se registra.
  let r = await evaluarCuarentena(S.calidad, it.id, it.revision, 'apto', medicion('12', 'ml', 'volumen'));
  assert.deepEqual([r.status, r.body.code], [422, 'DATOS_INVALIDOS']);
  assert.equal((await owner.query('SELECT count(*)::int AS n FROM inventory_material_evaluations WHERE laboratory_id=$1 AND item_id=$2', [lab, it.id])).rows[0].n, 0);
  r = await evaluarCuarentena(S.calidad, it.id, it.revision, 'apto', medicion('12', 'ml', 'volumen'), {warehouse_id: ALMACEN_PRINCIPAL,
    justification: 'Inspección de recepción conforme (prueba)'});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual([r.body.pending, r.body.warehouse_code], ['0.0000', await codigoAlmacen(ALMACEN_PRINCIPAL)]);
  assert.equal(await saldo(lote, cuarentena), '0.0000');
  assert.equal(await saldo(lote, ALMACEN_PRINCIPAL), '12.0000');
});

test('tras corregir e incorporar, la devolución por UP solo toma lo conservado y la custodia lo registra; nunca lo no apto ni lo dado de baja', async () => {
  await criterios([]);
  const {orderId, w, lote, entrega} = await coronaEntregadaYCorregida('Paciente EV-13');
  let k = await custodia(entrega);
  let r = await evaluarEntrega(S.calidad, entrega, k.revision, 'no_apto', medicion('2'), {justification: 'Discos con fresado parcial (prueba)'});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await baja(S.almacen, r.body.evaluation_id, '1', await motivo());
  assert.equal(r.status, 201, JSON.stringify(r.body));
  k = await custodia(entrega);
  r = await evaluarEntrega(S.calidad, entrega, k.revision, 'apto', medicion('1'), {justification: 'Disco sellado (prueba)'});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  k = await custodia(entrega);
  assert.deepEqual([k.assigned, k.pending, k.rejected, k.written_off], ['1.0000', '0.0000', '1.0000', '1.0000']);
  // Coordinación aprueba e incorpora la orden corregida: el trabajo entra a producción con su UP.
  const d = await detalle(orderId);
  const cot = (await http.get(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/cotizacion`)).body;
  r = await http.post(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/aprobacion`, {expected_revision: d.revision, priority: 'normal',
    committed_due_date: cot.suggested_committed_due_date, incorporar: true});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const up = (await owner.query('SELECT id FROM production_units WHERE laboratory_id=$1 AND work_id=$2', [lab, w.id])).rows[0].id;
  const devolverUp = quantity => http.post(S.almacen, '/api/v1/inventario/devoluciones', {unit_id: up, lot_id: lote, warehouse_id: ALMACEN_PRINCIPAL,
    quantity, note: 'Sobrante (prueba)'});
  // Solo lo conservado (1) puede volver: lo no apto (1) y lo dado de baja (1) no.
  r = await devolverUp('2');
  assert.deepEqual([r.status, r.body.code], [409, 'DEVOLUCION_EXCEDE']);
  const antes = await saldo(lote, ALMACEN_PRINCIPAL);
  r = await devolverUp('1');
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(await sub(await saldo(lote, ALMACEN_PRINCIPAL), antes), '1.0000');
  assert.deepEqual(r.body.returns.map(x => [x.delivery_movement_id, x.quantity]), [[entrega, '1.0000']]);
  k = await custodia(entrega);
  assert.deepEqual([k.assigned, k.returned, k.rejected, k.written_off], ['0.0000', '1.0000', '1.0000', '1.0000'], 'pasa de asignado a devuelto');
  // La entrada de la bitácora liga el movimiento de devolución, que vuelve al costo de su entrega (042), sin registro de consumo.
  const e = (await owner.query(`SELECT e.kind,e.quantity::text AS q,e.consumption_id,m.movement_type AS mov,m.quantity::text AS mq FROM inventory_custody_entries e
    JOIN stock_movements m ON (m.laboratory_id,m.id)=(e.laboratory_id,e.movement_id) WHERE e.laboratory_id=$1 AND e.delivery_movement_id=$2`, [lab, entrega])).rows;
  assert.deepEqual(e, [{kind: 'devuelto_up', q: '1.0000', consumption_id: null, mov: 'devolucion', mq: '1.0000'}]);
  const costo = async id => (await owner.query('SELECT cost_promedio::text AS c,source_promedio AS s FROM inventory_movement_cost_snapshots WHERE laboratory_id=$1 AND movement_id=$2',
    [lab, id])).rows[0];
  assert.deepEqual(await costo(r.body.returns[0].movement_id), {c: (await costo(entrega)).c, s: 'entrega'});
  assert.equal((await devolverUp('0.5')).body.code, 'DEVOLUCION_EXCEDE');
  const fila = (await listado(S.almacen, 'todos')).deliveries.find(x => x.delivery_movement_id === entrega);
  assert.ok(fila.entries.some(x => x.kind === 'devuelto_up'));
});

test('cuantificación parcial: lo medido entra una sola vez y el resto sigue sin cuantificar con la misma recepción; reintentos y concurrencia sin doble incorporación', async () => {
  await criterios([CERAMICA]);
  const {entrega, lote} = await coronaEntregadaYCorregida('Paciente EV-P');
  const cuarentena = ALMACEN_PRINCIPAL;
  let k = await custodia(entrega);
  let r = await resolver(S.almacen, entrega, k.revision, [{kind: 'devolucion', quantity: '3'}]);
  const dev = r.body.returns[0].return_id;
  r = await recibir(S.almacen, dev, {sin_cuantificar: true, note: 'Llegaron piezas mezcladas: se miden por partes (prueba)'});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const cuantificar = (id, body, key = randomUUID()) => http.post(S.almacen, `/api/v1/inventario/material-entregado/devoluciones/${id}/cuantificacion`, body, {key});
  // Sin permiso de recibir no se cuantifica.
  assert.equal((await http.post(S.tecnico, `/api/v1/inventario/material-entregado/devoluciones/${dev}/cuantificacion`, {measurement: medicion('1'), parcial: true})).status, 403);
  // Primera parte (1 de 3) con respuesta perdida: el reintento con la misma clave devuelve el mismo acuse.
  const key = randomUUID();
  r = await cuantificar(dev, {measurement: medicion('1'), parcial: true, note: 'Primera parte (prueba)'}, key);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual([r.body.status, r.body.received_quantity, r.body.shortfall, r.body.remainder.quantity], ['recibida', '1.0000', '0.0000', '2.0000']);
  assert.deepEqual((await cuantificar(dev, {measurement: medicion('1'), parcial: true, note: 'Primera parte (prueba)'}, key)).body, r.body);
  const resto = r.body.remainder.return_id;
  assert.equal(await saldo(await revisionDe(lote), cuarentena), '1.0000');
  k = await custodia(entrega);
  assert.deepEqual([k.in_return, k.returned, k.pending], ['2.0000', '1.0000', '0.0000'], 'el resto sigue en devolución, sin faltante');
  const fila = (await owner.query(`SELECT status,received_by,reception_note,parent_return_id,movement_id FROM inventory_delivery_returns WHERE laboratory_id=$1 AND id=$2`,
    [lab, resto])).rows[0];
  assert.deepEqual([fila.status, fila.received_by, fila.reception_note, fila.parent_return_id, fila.movement_id],
    ['sin_cuantificar', S.almacen.user, 'Llegaron piezas mezcladas: se miden por partes (prueba)', dev, null], 'misma recepción física, sin movimiento');
  // La madre ya no admite otra cuantificación (incorporación única).
  assert.equal((await cuantificar(dev, {measurement: medicion('1')})).body.code, 'DEVOLUCION_NO_PENDIENTE');
  // El resto: dos cuantificaciones simultáneas (una parcial y una final): solo una aplica.
  const par = await Promise.all([cuantificar(resto, {measurement: medicion('1'), parcial: true}), cuantificar(resto, {measurement: medicion('2')})]);
  assert.deepEqual(par.map(x => x.status).sort(), [200, 409], JSON.stringify(par.map(x => x.body)));
  const ok = par.find(x => x.status === 200).body;
  const movimientos = (await owner.query(`SELECT count(*)::int AS n,coalesce(sum(quantity),0)::numeric(14,4)::text AS q FROM stock_movements
    WHERE laboratory_id=$1 AND lot_id=$2 AND warehouse_id=$3 AND movement_type='devolucion'`, [lab, await revisionDe(lote), cuarentena])).rows[0];
  if (ok.remainder) {
    // Ganó la parcial (1 de 2): queda un último resto de 1; se cierra midiendo 0.5: lo que no apareció vuelve a «por resolver».
    assert.deepEqual([movimientos.n, movimientos.q], [2, '2.0000']);
    r = await cuantificar(ok.remainder.return_id, {measurement: medicion('0.5')});
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.shortfall, '0.5000');
    k = await custodia(entrega);
    assert.deepEqual([k.in_return, k.returned, k.pending], ['0.0000', '2.5000', '0.5000']);
  } else {
    // Ganó la final (2 de 2): no hay resto ni faltante.
    assert.deepEqual([movimientos.n, movimientos.q, ok.shortfall], [2, '3.0000', '0.0000']);
    k = await custodia(entrega);
    assert.deepEqual([k.in_return, k.returned, k.pending], ['0.0000', '3.0000', '0.0000']);
  }
  // Cada medición conserva su factor y su método.
  const medidas = (await owner.query(`SELECT measure_factor::text AS f,measure_method AS m FROM inventory_delivery_returns WHERE laboratory_id=$1 AND delivery_movement_id=$2
    AND status='recibida'`, [lab, entrega])).rows;
  assert.ok(medidas.length >= 2 && medidas.every(x => x.f === '1.000000' && x.m === 'conteo'), JSON.stringify(medidas));
  // La base rechaza un resto que no refleja a su madre o que no la divide exactamente.
  const op = (await owner.query('SELECT actor_id,operation_id FROM operations WHERE laboratory_id=$1 AND actor_id=$2 LIMIT 1', [lab, S.almacen.user])).rows[0];
  const c = await runtime.connect();
  try {
    await c.query('BEGIN');
    await assert.rejects(c.query(`INSERT INTO inventory_delivery_returns(laboratory_id,id,delivery_movement_id,order_id,work_id,sku_id,lot_id,unit,quantity,registered_by,operation_id,
        status,received_by,reception_operation_id,received_at,reception_note,parent_return_id)
      SELECT laboratory_id,$3,delivery_movement_id,order_id,work_id,sku_id,lot_id,unit,1,$4,$5,'sin_cuantificar',received_by,reception_operation_id,received_at,reception_note,id
      FROM inventory_delivery_returns WHERE laboratory_id=$1 AND id=$2`, [lab, dev, randomUUID(), op.actor_id, op.operation_id]), /mirrors its return/);
  } finally {await c.query('ROLLBACK'); c.release();}
});
