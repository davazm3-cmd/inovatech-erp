import {test, before, after, afterEach} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner, sesion, nuevaApp, cliente, capturarOrden, config, USERS, ALMACEN_PRINCIPAL} from './helpers.js';
import {createDispatcher} from '../src/dispatcher.js';
import {auditarInventario} from '../src/dominio/consistencia-inventario.js';
import {poolRuntime} from '../src/conexiones.js';

// D27, opción 1 (David, 2026-10-05; migración 052): cancelar una orden que ya está en producción. Sus unidades en flujo o
// listas pasan a «cancelada» y salen del tablero, de Calidad y de Logística con su historia; el destajo de lo hecho se paga
// normal; el cargo no cambia y Finanzas decide la nota de crédito; el material sigue D2 (a). Sobre PostgreSQL real con los
// comandos reales; las órdenes de la semilla dan los casos de destajo, retrabajo y envíos.
let app, http, runtime;
const S = {};
const lab = config.labId;
const PRINCIPAL = ALMACEN_PRINCIPAL;
const sufijo = randomUUID().slice(0, 6).toUpperCase();
let seq = 0;
before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  runtime = poolRuntime(config);
  for (const u of ['recepcion', 'coordinador', 'tecnico', 'almacen', 'logistica', 'calidad']) S[u] = await sesion(u);
});
after(async () => {await app.close(); await runtime.end(); await owner.end();});
// LIS-30 sprint 4 (264): después de cada caso (avances, entregas, regresos, cancelaciones reales) el historial por días se
// compara con la lectura de una pieza (ERP_HISTORIAL_VERIFICAR: una diferencia hace fallar la lectura).
process.env.ERP_HISTORIAL_VERIFICAR = '1';
afterEach(async () => {
  const r = await http.get(S.coordinador, '/api/v1/produccion/historial?dias=30');
  assert.equal(r.status, 200, JSON.stringify(r.body));
});
after(() => {delete process.env.ERP_HISTORIAL_VERIFICAR;});

const uno = async (sql, params = []) => (await owner.query(sql, params)).rows[0];
const hoyMas = async dias => (await uno("SELECT ((clock_timestamp() AT TIME ZONE 'America/Mexico_City')::date+$1::int)::text AS d", [dias])).d;
const detalle = async orderId => (await http.get(S.coordinador, `/api/v1/tablero/ordenes/${orderId}`)).body;
const cancelar = async (orderId, reason = 'El dentista canceló el caso (prueba D27)') => http.post(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/cancelacion`,
  {expected_revision: (await detalle(orderId)).revision, reason});
const ordenDe = async folio => (await uno('SELECT order_id FROM order_admin WHERE laboratory_id=$1 AND folio=$2', [lab, folio])).order_id;
const unidad = async code => uno(`SELECT id,code,status,cancelled_at IS NOT NULL AS cancelada,cancel_reason,revision::text AS revision FROM production_units
  WHERE laboratory_id=$1 AND code=$2`, [lab, code]);
const avisos = async kind => Number((await uno('SELECT count(*)::int AS n FROM notifications WHERE laboratory_id=$1 AND kind=$2', [lab, kind])).n);
async function auditoria() {
  const c = await owner.connect();
  try {return (await auditarInventario(c, config)).checks.filter(x => x.level === 'error' && x.failures).map(x => `${x.code}: ${JSON.stringify(x.examples)}`);}
  finally {c.release();}
}
// Como en custodia-produccion: la demanda se procesa con el consumidor sin el corte de D1.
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
async function ordenEnProduccion() {
  const {orderId} = await capturarOrden(http, S.recepcion, {customerCode: 'CLN-001', variant: 'Corona de zirconio · EJEMPLO', quantity: '1'});
  const d = await detalle(orderId);
  const q = (await http.get(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/cotizacion`)).body;
  const r = await http.post(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/aprobacion`, {expected_revision: d.revision, priority: 'normal',
    committed_due_date: q.suggested_committed_due_date, incorporar: true});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  await procesar(orderId);
  const u = await uno('SELECT id,work_id,code FROM production_units WHERE laboratory_id=$1 AND order_id=$2', [lab, orderId]);
  return {orderId, unitId: u.id, workId: u.work_id, unitCode: u.code};
}

test('D27 · orden en producción con material: la unidad pasa a cancelada y sale del tablero; reservas, material y cargo como en D2 (a)', async () => {
  const o = await ordenEnProduccion();
  // Colorante entregado a la custodia del trabajo y consumido en parte; el disco sigue reservado.
  const color = await uno(`SELECT r.id,r.warehouse_id,r.quantity::text AS q FROM stock_reservations r JOIN skus s ON (s.laboratory_id,s.id)=(r.laboratory_id,r.sku_id)
    WHERE r.laboratory_id=$1 AND r.work_id=$2 AND s.code='SKU-COLORANTE' AND r.status IN ('reservada','faltante')`, [lab, o.workId]);
  const sku = await uno("SELECT id FROM skus WHERE laboratory_id=$1 AND code='SKU-COLORANTE'", [lab]);
  let r = await http.post(S.almacen, '/api/v1/inventario/recepciones', {contract_version: '1', warehouse_id: PRINCIPAL, reference: `D27 ${sufijo}-${++seq}`,
    lines: [{sku_id: sku.id, new_lot: {code: `D27-${sufijo}-${seq}`, expires_at: await hoyMas(400)}, quantity: '5'}]});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const lote = r.body.lines[0].lot_id;
  r = await http.post(S.almacen, '/api/v1/inventario/surtidos', {contract_version: '1', order_id: o.orderId, warehouse_id: color.warehouse_id,
    lines: [{reservation_id: color.id, lot_id: lote, quantity: color.q}]});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  r = await http.post(S.tecnico, '/api/v1/inventario/consumos', {unit_id: o.unitId, warehouse_id: null, lines: [{lot_id: lote, quantity: '0.1'}]});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const cargo = await uno(`SELECT folio,amount::text AS amount FROM charges WHERE laboratory_id=$1 AND order_id=$2 AND kind='orden'`, [lab, o.orderId]);
  assert.ok(cargo, 'la orden aprobada ya tiene cargo');
  let d = await detalle(o.orderId);
  assert.equal(d.puede.cancelar, true, 'una orden en producción ya se puede cancelar');
  const n = {fin: await avisos('finanzas.orden_cancelada'), alm: await avisos('inventario.orden_cancelada')};
  const enProduccion = async () => Number((await http.get(S.coordinador, '/api/v1/inteligencia/hoy')).body.kpis.find(k => k.id === 'hoy.ot_en_produccion').valor);
  const enProduccionAntes = await enProduccion();
  r = await cancelar(o.orderId);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.units_cancelled.map(u => [u.code, u.status]), [[o.unitCode, 'en_flujo']]);
  assert.equal(await enProduccion(), enProduccionAntes - 1, 'una orden cancelada ya no cuenta como en producción');
  assert.equal(r.body.charge_folio, cargo.folio);
  assert.equal(r.body.credit_note, null, 'en producción decide Finanzas (D27; D28 opción 3)');
  assert.ok(r.body.reservations_cancelled.some(x => x.sku_code === 'SKU-ZIR-DISCO'), JSON.stringify(r.body.reservations_cancelled));
  assert.deepEqual(r.body.material_to_resolve.map(x => [x.sku_code, x.quantity]), [['SKU-COLORANTE', (await uno('SELECT ($1::numeric-0.1)::numeric(14,4)::text AS q', [color.q])).q]]);
  // La unidad: cancelada con su motivo y su evento; fuera del tablero; ya no avanza.
  const u = await unidad(o.unitCode);
  assert.deepEqual([u.status, u.cancelada, u.cancel_reason], ['cancelada', true, 'El dentista canceló el caso (prueba D27)']);
  const ev = await uno(`SELECT type,cause FROM production_unit_events WHERE laboratory_id=$1 AND unit_id=$2 ORDER BY seq DESC LIMIT 1`, [lab, o.unitId]);
  assert.equal(ev.type, 'cancelada');
  assert.equal(ev.cause, 'El dentista canceló el caso (prueba D27)');
  const tablero = (await http.get(S.coordinador, '/api/v1/produccion/unidades')).body.items;
  assert.ok(!tablero.some(x => x.id === o.unitId), 'la unidad cancelada sale del tablero');
  r = await http.post(S.coordinador, `/api/v1/produccion/unidades/${o.unitId}/avance`, {expected_revision: u.revision});
  assert.deepEqual([r.status, r.body.code], [409, 'UNIDAD_CANCELADA'], JSON.stringify(r.body));
  // Una unidad cancelada está cerrada, como una entregada: ya no recibe consumos, ni directos del almacén.
  r = await http.post(S.tecnico, '/api/v1/inventario/consumos', {unit_id: o.unitId, warehouse_id: PRINCIPAL, lines: [{lot_id: lote, quantity: '0.1'}]});
  assert.deepEqual([r.status, r.body.code], [409, 'UNIDAD_CANCELADA'], JSON.stringify(r.body));
  // La orden: cancelada, con su unidad visible como cancelada; el cargo no cambió y Finanzas y Almacén tienen su aviso.
  d = await detalle(o.orderId);
  assert.deepEqual([d.estado_general, d.puede.cancelar, d.units[0].status], ['cancelada', false, 'cancelada']);
  assert.equal((await uno('SELECT amount::text AS amount FROM charges WHERE laboratory_id=$1 AND folio=$2', [lab, cargo.folio])).amount, cargo.amount);
  assert.deepEqual([await avisos('finanzas.orden_cancelada'), await avisos('inventario.orden_cancelada')], [n.fin + 1, n.alm + 1]);
  const fin = await uno(`SELECT body FROM notifications WHERE laboratory_id=$1 AND kind='finanzas.orden_cancelada' ORDER BY created_at DESC LIMIT 1`, [lab]);
  assert.match(fin.body, /estaba en producción \(1 unidad\(es\)\); el destajo de los pasos hechos se paga normal/);
  // Material: lo consumido sigue siendo cargo de la orden; lo entregado sin consumir queda por resolver con causa «cancelacion».
  const k = await uno(`SELECT assigned::text AS a,pending::text AS p,consumed::text AS c FROM inventory_delivery_custody WHERE laboratory_id=$1 AND work_id=$2`,
    [lab, o.workId]);
  assert.deepEqual([k.a, k.c], ['0.0000', '0.1000']);
  const pr = await uno(`SELECT cause FROM inventory_custody_entries e JOIN inventory_delivery_custody k ON k.delivery_movement_id=e.delivery_movement_id
    WHERE e.laboratory_id=$1 AND k.work_id=$2 AND e.kind='por_resolver'`, [lab, o.workId]);
  assert.equal(pr.cause, 'cancelacion');
  assert.deepEqual(await auditoria(), []);
});

test('D27 · el destajo de los pasos hechos no cambia y el retrabajo abierto se cancela; Calidad recibe el aviso', async () => {
  // OT-0018 (semilla): UP-14 en flujo, con participaciones de destajo y el retrabajo RT-2026-001 en proceso (regreso desde el
  // tablero). La OT-0020 no se usa aquí: semilla-recorridos la necesita viva para su retrabajo.
  const orderId = await ordenDe('OT-0018');
  const up = await unidad('UP-14');
  assert.equal(up.status, 'en_flujo');
  const destajo = async () => (await owner.query(`SELECT id,revision::text AS revision FROM piecework_participations WHERE laboratory_id=$1 AND unit_id=$2 ORDER BY id`,
    [lab, up.id])).rows;
  const antes = await destajo();
  assert.ok(antes.length > 0, 'la semilla registra destajo de UP-14');
  const rw = await uno(`SELECT id,code,status FROM reworks WHERE laboratory_id=$1 AND unit_id=$2 AND status IN ('pendiente','en_proceso')`, [lab, up.id]);
  assert.ok(rw, 'la semilla tiene un retrabajo abierto de UP-14');
  const n = await avisos('calidad.orden_cancelada');
  const r = await cancelar(orderId);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.reworks_cancelled, [rw.code]);
  assert.deepEqual(await destajo(), antes, 'las participaciones quedan como estaban: se pagan normal');
  const rw2 = await uno('SELECT status,cancel_reason FROM reworks WHERE laboratory_id=$1 AND id=$2', [lab, rw.id]);
  assert.equal(rw2.status, 'cancelado');
  assert.equal(rw2.cancel_reason, 'El dentista canceló el caso (prueba D27)');
  assert.equal(await avisos('calidad.orden_cancelada'), n + 1);
  // Un retrabajo cancelado ya no cambia de estado.
  const x = await http.post(S.calidad, `/api/v1/calidad/retrabajos/${rw.id}/estado`, {expected_revision: (await uno('SELECT revision::text AS r FROM reworks WHERE laboratory_id=$1 AND id=$2',
    [lab, rw.id])).r, status: 'completado'});
  assert.deepEqual([x.status, x.body.code], [409, 'TRANSICION_INVALIDA'], JSON.stringify(x.body));
  // La orden cancelada ya no se vuelve a cancelar.
  assert.equal((await http.post(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/cancelacion`, {expected_revision: (await detalle(orderId)).revision,
    reason: 'Otra vez (prueba)'})).status, 409);
  assert.deepEqual(await auditoria(), []);
});

// Orden de dos trabajos aprobada e incorporada (dos unidades). La primera avanza hasta que Calidad la libera y queda lista; la
// segunda sigue en flujo, así que la orden sigue «En producción».
async function ordenConUnaLista() {
  const ctx = await uno(`SELECT oc.id AS context_id,cp.customer_id FROM order_contexts oc JOIN customer_profiles cp ON cp.laboratory_id=oc.laboratory_id
    WHERE oc.laboratory_id=$1 AND oc.user_id=$2 AND oc.kind='lab_staff' AND oc.capture_duty='reception' AND oc.customer_id IS NULL AND cp.code='CLN-003'`, [lab, USERS.recepcion]);
  const dentista = await uno('SELECT dentist_id FROM customer_dentists WHERE laboratory_id=$1 AND customer_id=$2 AND active ORDER BY dentist_id LIMIT 1', [lab, ctx.customer_id]);
  const item = await uno(`SELECT i.id,i.category,i.current_version,v.unit,v.details_schema_version FROM catalog_items i
    JOIN catalog_item_versions v ON (v.laboratory_id,v.item_id,v.version)=(i.laboratory_id,i.id,i.current_version) WHERE i.laboratory_id=$1 AND v.display_name=$2`,
  [lab, 'Rebase de prótesis · EJEMPLO']);
  const trabajo = () => ({client_work_key: randomUUID(), category: item.category, catalog_item_id: item.id, catalog_item_version: String(item.current_version),
    quantity: '1', unit: item.unit, details_schema_version: item.details_schema_version, details: {}});
  let r = await http.post(S.recepcion, '/api/v1/orders', {contract_version: '2', customer_id: ctx.customer_id, context_id: ctx.context_id,
    header: {patient_reference: `D27 logística ${sufijo}-${++seq} · SINTÉTICO`, requesting_dentist_id: dentista.dentist_id}, works: [trabajo(), trabajo()]},
  {extraHeaders: {'x-order-context': ctx.context_id}});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const orderId = r.body.order_id;
  const d = await detalle(orderId);
  const q = (await http.get(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/cotizacion`)).body;
  r = await http.post(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/aprobacion`, {expected_revision: d.revision, priority: 'normal',
    committed_due_date: q.suggested_committed_due_date, incorporar: true});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  await procesar(orderId);
  const [lista, enFlujo] = (await owner.query('SELECT id,code,revision::text AS revision FROM production_units WHERE laboratory_id=$1 AND order_id=$2 ORDER BY unit_number',
    [lab, orderId])).rows;
  let revision = lista.revision;
  for (let i = 0; i < 20; i++) {
    r = await http.post(S.tecnico, `/api/v1/produccion/unidades/${lista.id}/avance`, {expected_revision: revision});
    if (r.status === 409 && r.body.code === 'CALIDAD_PENDIENTE') break;
    assert.equal(r.status, 200, JSON.stringify(r.body));
    revision = r.body.revision;
    if (r.body.station === 'calidad') break;
  }
  const checklist = (await http.get(S.calidad, '/api/v1/calidad/checklists')).body.items[0];
  r = await http.post(S.calidad, `/api/v1/calidad/unidades/${lista.id}/inspeccion`, {expected_revision: revision, checklist_id: checklist.id,
    checklist_version: checklist.current_version, results: checklist.items.map(x => ({item_id: x.id, ...(x.type === 'check' ? {checked: true} : {value: 'ok'})})),
    outcome: 'aprobada', materials_justification: 'Prueba de D27 (sin materiales)'});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual([(await unidad(lista.code)).status, (await unidad(enFlujo.code)).status], ['lista', 'en_flujo']);
  assert.equal((await detalle(orderId)).estado_general, 'en-proceso');
  return {orderId, lista, enFlujo};
}
const L = '/api/v1/logistica';
const envio = async id => (await http.get(S.logistica, `${L}/envios/${id}`)).body;

test('D27 · Logística: la partida de un envío abierto sale del envío; un bulto sellado se retira antes; una orden terminada no se cancela', async () => {
  // Orden en producción con una unidad lista que Logística consolida en un envío abierto (su bulto queda abierto).
  const a = await ordenConUnaLista();
  let r = await http.post(S.logistica, `${L}/envios`, {unit_ids: [a.lista.id]});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const abierto = r.body;
  const n = await avisos('logistica.orden_cancelada');
  r = await cancelar(a.orderId);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.units_cancelled.map(u => [u.code, u.status]), [[a.lista.code, 'lista'], [a.enFlujo.code, 'en_flujo']]);
  assert.deepEqual(r.body.shipments, [{unit: a.lista.code, shipment: abierto.shipment_code}]);
  const su = await uno('SELECT removed_at IS NOT NULL AS fuera,remove_reason FROM logistics_shipment_units WHERE laboratory_id=$1 AND shipment_id=$2 AND unit_id=$3',
    [lab, abierto.shipment_id, a.lista.id]);
  assert.equal(su.fuera, true);
  assert.equal(su.remove_reason, 'El dentista canceló el caso (prueba D27)');
  const ce = await uno('SELECT type FROM logistics_custody_events WHERE laboratory_id=$1 AND package_id=$2 ORDER BY seq DESC LIMIT 1', [lab, abierto.package_id]);
  assert.equal(ce.type, 'unidad_retirada');
  assert.equal(await avisos('logistica.orden_cancelada'), n + 1);
  // La unidad cancelada ya no se puede consolidar.
  r = await http.post(S.logistica, `${L}/envios`, {unit_ids: [a.lista.id]});
  assert.deepEqual([r.status, r.body.code], [409, 'UNIDAD_NO_LISTA'], JSON.stringify(r.body));

  // Otra orden en producción con su unidad lista en un bulto sellado: la cancelación se rechaza y nada cambia.
  const b = await ordenConUnaLista();
  r = await http.post(S.logistica, `${L}/envios`, {unit_ids: [b.lista.id]});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const shipmentId = r.body.shipment_id;
  let pkg = (await envio(shipmentId)).packages[0];
  for (const item of pkg.checklist.filter(x => x.required)) {
    r = await http.post(S.logistica, `${L}/bultos/${pkg.id}/receta`, {expected_revision: pkg.revision, item_id: item.id, hecho: true});
    assert.equal(r.status, 200, JSON.stringify(r.body));
    pkg = (await envio(shipmentId)).packages[0];
  }
  r = await http.post(S.logistica, `${L}/bultos/${pkg.id}/sello`, {expected_revision: pkg.revision, seal_number: `D27-${sufijo}`});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await cancelar(b.orderId);
  assert.deepEqual([r.status, r.body.code], [409, 'BULTO_SELLADO'], JSON.stringify(r.body));
  assert.match(r.body.message, new RegExp(`${b.lista.code} está en el bulto sellado ${pkg.code}`));
  assert.deepEqual([(await unidad(b.lista.code)).status, (await unidad(b.enFlujo.code)).status], ['lista', 'en_flujo']);
  assert.equal((await detalle(b.orderId)).estado_general, 'en-proceso');

  // Una orden terminada no se cancela (R-192; David, 2026-10-05: «Una orden terminada NO se cancela»). En la semilla, OT-0021
  // (UP-17, en el bulto sellado de CONS-00001) y OT-0022 (UP-18) tienen su única unidad lista.
  for (const [folio, up] of [['OT-0021', 'UP-17'], ['OT-0022', 'UP-18']]) {
    const id = await ordenDe(folio);
    const det = await detalle(id);
    assert.deepEqual([det.estado_general, det.puede.cancelar], ['terminada', false], folio);
    r = await cancelar(id);
    assert.deepEqual([r.status, r.body.code], [409, 'ORDEN_TERMINADA'], `${folio} ${JSON.stringify(r.body)}`);
    assert.equal((await unidad(up)).status, 'lista');
    assert.equal((await detalle(id)).estado_general, 'terminada');
  }
  assert.deepEqual(await auditoria(), []);
});
