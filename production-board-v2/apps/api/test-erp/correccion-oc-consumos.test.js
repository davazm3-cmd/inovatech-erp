import {test, before, after, afterEach} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner, sesion, nuevaApp, cliente, capturarOrden, config, pagosYCostos, ALMACEN_PRINCIPAL, almacenHeredado} from './helpers.js';
import {createDispatcher} from '../src/dispatcher.js';
import {auditarInventario} from '../src/dominio/consistencia-inventario.js';
import {poolRuntime} from '../src/conexiones.js';

// D15, segunda parte (David, 2026-10-04; migración 051): la recepción contra OC y los consumos también se corrigen después de
// capturados, con inventario.ajustar. Nada se borra. La OC baja lo recibido de su línea y su estado lo refleja; Cuentas por pagar
// leen lo neto y la factura no cambia. Lo corregido de un consumo deja de ser consumo: regresa al almacén (directo) o a la
// custodia del trabajo (o por resolver si el trabajo ya no lo usará), y el consumo real, los cargos y la unidad abierta cuentan
// solo lo neto. Sobre PostgreSQL real con los comandos reales.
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
  for (const u of ['recepcion', 'coordinador', 'tecnico', 'almacen', 'admin', 'calidad', 'finanzas']) S[u] = await sesion(u);
  // Recepción ya no trae «Pagos y costos» de fábrica (David, 2026-12-08): esta prueba se lo da como lo haría el administrador.
  await pagosYCostos(http, S.admin, ['recepcion']);
});
after(async () => {await pagosYCostos(http, S.admin, ['recepcion'], false); await app.close(); await runtime.end(); await owner.end();});
// Materiales de Consumo incrementales (LIS-30, sprint 3, migración 263): tras cada prueba (surtidos, consumos, devoluciones,
// custodia y correcciones reales) se lee Consumo por UP con la verificación activa; la producción incremental se compara
// byte a byte con la consulta completa en la misma instantánea y una diferencia hace fallar la lectura.
process.env.ERP_CONSUMO_VERIFICAR = '1';
afterEach(async () => {
  const r = await http.get(S.almacen, '/api/v1/inventario/consumo-up');
  assert.equal(r.status, 200, JSON.stringify(r.body));
});
after(() => {delete process.env.ERP_CONSUMO_VERIFICAR;});

const uno = async (sql, params = []) => (await owner.query(sql, params)).rows[0];
const resta = async (a, b) => (await uno('SELECT ($1::numeric-$2::numeric)::numeric(14,4)::text AS d', [a, b])).d;
const hoyMas = async dias => (await uno("SELECT ((clock_timestamp() AT TIME ZONE 'America/Mexico_City')::date+$1::int)::text AS d", [dias])).d;
const skuDe = async code => uno('SELECT id,unit FROM skus WHERE laboratory_id=$1 AND code=$2', [lab, code]);
const saldo = async (lot, wh = PRINCIPAL) => (await uno('SELECT coalesce(sum(on_hand),0)::numeric(14,4)::text AS q FROM stock_balances WHERE laboratory_id=$1 AND lot_id=$2 AND warehouse_id=$3',
  [lab, lot, wh])).q;
const linea = (work, sku) => uno(`SELECT estimated::text AS estimated,consumed::text AS real,pending::text AS pending,excess::text AS excess,open_unit
  FROM inventory_material_line($1,$2,$3)`, [lab, work, sku]);
const custodia = delivery => uno(`SELECT assigned::text AS assigned,pending::text AS pending,consumed::text AS consumed,revision::text AS revision
  FROM inventory_delivery_custody WHERE laboratory_id=$1 AND delivery_movement_id=$2`, [lab, delivery]);
const cargos = async (work, sku) => (await uno(`SELECT coalesce(sum(quantity),0)::numeric(14,4)::text AS q FROM inventory_material_charges($1,NULL,$2) WHERE sku_id=$3`,
  [lab, work, sku])).q;
const avisos = async kind => Number((await uno('SELECT count(*)::int AS n FROM notifications WHERE laboratory_id=$1 AND kind=$2', [lab, kind])).n);
const vistaMov = (mov, who = S.almacen) => http.get(who, `/api/v1/inventario/movimientos/${mov}/correccion`);
const corregirMov = (mov, quantity, who = S.almacen, reason = 'Error de captura (prueba D15)') =>
  http.post(who, `/api/v1/inventario/movimientos/${mov}/correccion`, {quantity, reason});
const vistaCon = (id, who = S.almacen) => http.get(who, `/api/v1/inventario/consumos/${id}/correccion`);
const corregirCon = (id, quantity, who = S.almacen, reason = 'Se capturó de más (prueba D15)') =>
  http.post(who, `/api/v1/inventario/consumos/${id}/correccion`, {quantity, reason});
async function auditoria() {
  const c = await owner.connect();
  try {return (await auditarInventario(c, config)).checks.filter(x => x.level === 'error' && x.failures).map(x => `${x.code}: ${JSON.stringify(x.examples)}`);}
  finally {c.release();}
}
async function recibirLote(skuCode, quantity) {
  const sku = await skuDe(skuCode);
  const r = await http.post(S.almacen, '/api/v1/inventario/recepciones', {contract_version: '1', warehouse_id: PRINCIPAL, reference: `D15 ${sufijo}-${++seq}`,
    lines: [{sku_id: sku.id, new_lot: {code: `CO-${sufijo}-${seq}`, expires_at: await hoyMas(400)}, quantity}]});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body.lines[0].lot_id;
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
  const d = (await http.get(S.coordinador, `/api/v1/tablero/ordenes/${orderId}`)).body;
  const q = (await http.get(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/cotizacion`)).body;
  const r = await http.post(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/aprobacion`, {expected_revision: d.revision, priority: 'normal',
    committed_due_date: q.suggested_committed_due_date, incorporar: true});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  await procesar(orderId);
  const u = await uno('SELECT id,work_id,code FROM production_units WHERE laboratory_id=$1 AND order_id=$2', [lab, orderId]);
  return {orderId, unitId: u.id, workId: u.work_id, unitCode: u.code};
}
// OC propia de la prueba (la semilla conserva sus OC para otras pruebas): Almacén la crea y la envía, Recepción («Pagos y
// costos» de fábrica) captura el precio (AUD-03) y Administración la aprueba.
async function ocNueva(skuCode, quantity, unitCost) {
  const sku = await skuDe(skuCode);
  const prv = (await uno('SELECT id FROM inventory_suppliers WHERE laboratory_id=$1 AND active ORDER BY code LIMIT 1', [lab])).id;
  let r = await http.post(S.almacen, '/api/v1/inventario/compras/ordenes', {supplier_id: prv, warehouse_id: PRINCIPAL,
    lines: [{sku_id: sku.id, quantity}]});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const id = r.body.purchase_order_id;
  r = await http.post(S.recepcion, `/api/v1/inventario/compras/ordenes/${id}/precios`, {expected_revision: r.body.revision, lines: [{line: 1, unit_cost: unitCost}]});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await http.post(S.admin, `/api/v1/inventario/compras/ordenes/${id}/aprobacion`, {expected_revision: r.body.revision, note: 'Aprobada (prueba D15)'});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await http.post(S.almacen, `/api/v1/inventario/compras/ordenes/${id}/envio`, {expected_revision: r.body.revision});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return {id, folio: r.body.folio, revision: r.body.revision};
}
const reserva = (o, skuCode) => uno(`SELECT r.id,r.warehouse_id,r.status,r.quantity::text AS quantity,r.fulfilled::text AS fulfilled FROM stock_reservations r
  JOIN skus s ON (s.laboratory_id,s.id)=(r.laboratory_id,r.sku_id) WHERE r.laboratory_id=$1 AND r.work_id=$2 AND s.code=$3 ORDER BY r.created_at DESC LIMIT 1`,
[lab, o.workId, skuCode]);
async function surtir(o, skuCode, lotId, quantity) {
  const res = await reserva(o, skuCode);
  const r = await http.post(S.almacen, '/api/v1/inventario/surtidos', {contract_version: '1', order_id: o.orderId, warehouse_id: res.warehouse_id,
    lines: [{reservation_id: res.id, lot_id: lotId, quantity}]});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body.movements[0].movement_id;
}
const consumir = (o, lotId, quantity, warehouse = null) => http.post(S.tecnico, '/api/v1/inventario/consumos', {unit_id: o.unitId, warehouse_id: warehouse,
  lines: [{lot_id: lotId, quantity}]});

test('D15 · recepción contra OC: baja lo recibido de la línea, la OC vuelve a parcial, CxP lee lo neto y el costo por lote promedia solo lo que quedó', async () => {
  const oc = await ocNueva('SKU-TORNILLO', '40', '92');
  const lote = `OC-${sufijo}`;
  let r = await http.post(S.almacen, `/api/v1/inventario/compras/ordenes/${oc.id}/recepcion`, {expected_revision: oc.revision,
    lines: [{line: 1, new_lot: {code: lote, expires_at: await hoyMas(500)}, quantity: '40'}]});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(r.body.status, 'recibida');
  const rec = r.body.lines[0];
  let v = (await vistaMov(rec.movement_id)).body;
  assert.deepEqual([v.kind, v.correctable, v.max, v.document, v.purchase_order.po_line, v.purchase_order.received, v.purchase_order.invoice],
    ['recepcion_oc', true, '40.0000', oc.folio, 1, '40.0000', null], JSON.stringify(v));
  // Se recibieron 25, no 40: la corrección saca 15 del lote y la línea vuelve a tener 15 pendientes.
  r = await corregirMov(rec.movement_id, '15');
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.deepEqual([r.body.kind, r.body.purchase_order.folio, r.body.purchase_order.status, r.body.purchase_order.received, r.body.purchase_order.pending],
    ['recepcion_oc', oc.folio, 'parcial', '25.0000', '15.0000']);
  assert.equal(await saldo(rec.lot_id), '25.0000');
  const det = (await http.get(S.almacen, `/api/v1/inventario/compras/ordenes/${oc.id}`)).body;
  assert.equal(det.status, 'parcial');
  assert.deepEqual([det.lines_list[0].received_qty, det.lines_list[0].pending], ['25.0000', '15.0000']);
  const lr = det.receipts.at(-1).lines[0];
  assert.deepEqual([lr.quantity, lr.corrected, lr.net, lr.movement_id], ['40.0000', '15.0000', '25.0000', rec.movement_id]);
  // Cuentas por pagar: el valor recibido de esa recepción es lo neto (25 × 92).
  const cxp = (await http.get(S.finanzas, `/api/v1/finanzas/cxp/compras/${oc.id}`)).body;
  assert.equal(cxp.receipts.at(-1).value, '2300.00', JSON.stringify(cxp.receipts));
  assert.deepEqual([cxp.receipts.at(-1).lines[0].captured, cxp.receipts.at(-1).lines[0].corrected], ['40.0000', '15.0000']);
  // El dato correcto se captura por la vía normal: llegan los 15 y la OC vuelve a quedar recibida.
  const det2 = (await http.get(S.almacen, `/api/v1/inventario/compras/ordenes/${oc.id}`)).body;
  r = await http.post(S.almacen, `/api/v1/inventario/compras/ordenes/${oc.id}/recepcion`, {expected_revision: det2.revision,
    lines: [{line: 1, lot_id: rec.lot_id, quantity: '15'}]});
  assert.deepEqual([r.status, r.body.status], [201, 'recibida'], JSON.stringify(r.body));
  // Costo por lote: el mismo lote con 10 de carga inicial a 50 en otro almacén. Promedia lo que quedó: (40 × 92 + 10 × 50) ÷ 50.
  // Bodega única: la carga inicial no aplica donde el artículo ya tiene movimientos; va a un almacén heredado (fixture), como antes a PRODUCCION.
  await almacenHeredado('HEREDADO-D15');
  const csv = `articulo,almacen,lote,caducidad,cantidad,costo_unitario,documento\r\nSKU-TORNILLO,HEREDADO-D15,${lote},${await hoyMas(500)},10,50,`;
  // AUD-22: el costo capturado en la carga exige el permiso de costos; Almacén lo recibe solo para esta carga (comando real).
  await pagosYCostos(http, S.admin, ['almacen']);
  let carga;
  try {carga = await http.post(S.almacen, '/api/v1/inventario/carga-inicial', {csv, reference: `D15 OC ${sufijo}`});}
  finally {await pagosYCostos(http, S.admin, ['almacen'], false);}
  assert.equal(carga.status, 201, JSON.stringify(carga.body));
  const lc = await uno("SELECT unit_cost::numeric(14,4)::text AS c,cost_source AS f FROM inventory_lot_costs($1,'identificado_por_lote') WHERE lot_id=$2", [lab, rec.lot_id]);
  assert.deepEqual([lc.c, lc.f], ['83.6000', 'compra'], 'sin la corrección serían (55 × 92 + 500) ÷ 65');
  // No se corrige más de lo que queda en la posición, ni sin privilegio; la base no deja bajar lo recibido sin corrección.
  await http.post(S.almacen, '/api/v1/inventario/mermas', {kind: 'merma', lot_id: rec.lot_id, warehouse_id: PRINCIPAL, quantity: '30', reason_code: 'remanente'});
  r = await corregirMov(rec.movement_id, '11');
  assert.deepEqual([r.status, r.body.code], [409, 'CORRECCION_EXCEDE'], JSON.stringify(r.body));
  assert.match(r.body.message, /en la posición quedan 10\.0000/);
  assert.equal((await corregirMov(rec.movement_id, '1', S.tecnico)).status, 403);
  await assert.rejects(owner.query('UPDATE inventory_purchase_order_lines SET received_qty=received_qty-1 WHERE laboratory_id=$1 AND purchase_order_id=$2', [lab, oc.id]),
    /only decrease by a reception correction/);
  assert.deepEqual(await auditoria(), []);
});

test('D15 · recepción contra OC con factura: la factura no cambia, Finanzas recibe el aviso y la conciliación muestra la diferencia', async () => {
  const fila = await uno(`SELECT rl.movement_id,rl.receipt_id,o.id AS oc FROM inventory_purchase_receipt_lines rl JOIN inventory_purchase_orders o ON (o.laboratory_id,o.id)=(rl.laboratory_id,rl.purchase_order_id)
    JOIN skus s ON (s.laboratory_id,s.id)=(rl.laboratory_id,rl.sku_id) WHERE rl.laboratory_id=$1 AND o.number=1 AND s.code='SKU-PORC-OPACA'`, [lab]);
  const factura = await uno(`SELECT i.folio,i.amount::text AS amount FROM supplier_invoice_receipts sir JOIN supplier_invoices i ON (i.laboratory_id,i.id)=(sir.laboratory_id,sir.invoice_id)
    WHERE sir.laboratory_id=$1 AND sir.receipt_id=$2 AND i.cancelled_at IS NULL`, [lab, fila.receipt_id]);
  assert.ok(factura, 'la semilla ampara la recepción de OC-00001 con una factura');
  const antes = (await http.get(S.finanzas, `/api/v1/finanzas/cxp/compras/${fila.oc}`)).body;
  const v = (await vistaMov(fila.movement_id)).body;
  assert.deepEqual([v.kind, v.purchase_order.folio, v.purchase_order.invoice], ['recepcion_oc', 'OC-00001', factura.folio]);
  const n = await avisos('finanzas.recepcion_corregida');
  const r = await corregirMov(fila.movement_id, '2');
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.deepEqual([r.body.purchase_order.status, r.body.purchase_order.invoice], ['parcial', factura.folio]);
  assert.equal(await avisos('finanzas.recepcion_corregida'), n + 1);
  const despues = (await http.get(S.finanzas, `/api/v1/finanzas/cxp/compras/${fila.oc}`)).body;
  const valor = rs => rs.reduce((a, x) => a + Number(x.value), 0);
  assert.equal((valor(antes.receipts) - valor(despues.receipts)).toFixed(2), '15.00', '2 g × 7.50 menos de valor recibido');
  const fac = (await http.get(S.finanzas, '/api/v1/finanzas/cxp/facturas')).body.items.find(x => x.folio === factura.folio);
  assert.equal(fac.amount, factura.amount, 'la factura es el documento del proveedor: no cambia');
  assert.deepEqual(await auditoria(), []);
});

test('D15 · consumo desde la custodia de un trabajo en curso: lo corregido vuelve a lo asignado; el real, los cargos y la bitácora cuentan lo neto', async () => {
  const o = await ordenEnProduccion();
  const color = await skuDe('SKU-COLORANTE');
  const res = await reserva(o, 'SKU-COLORANTE');
  const lote = await recibirLote('SKU-COLORANTE', '5');
  const entrega = await surtir(o, 'SKU-COLORANTE', lote, res.quantity);
  let r = await consumir(o, lote, res.quantity);
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const con = r.body.lines[0];
  assert.deepEqual(await linea(o.workId, color.id), {estimated: res.quantity, real: res.quantity, pending: '0.0000', excess: '0.0000', open_unit: false});
  let v = (await vistaCon(con.consumption_id)).body;
  assert.deepEqual([v.source, v.destination, v.correctable, v.max, v.net], ['custodia', 'asignado', true, res.quantity, res.quantity], JSON.stringify(v));
  // Se capturó todo lo reservado y se usaron 0.05 menos: esos 0.05 vuelven a la custodia del trabajo.
  const neto = await resta(res.quantity, '0.05');
  r = await corregirCon(con.consumption_id, '0.05');
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.deepEqual([r.body.destination, r.body.consumption_folio, r.body.line.real, r.body.line.pending], ['asignado', con.folio, neto, '0.0500']);
  assert.match(r.body.folio, /^COR-\d{5}$/);
  const k = await custodia(entrega);
  assert.deepEqual([k.assigned, k.pending, k.consumed], ['0.0500', '0.0000', neto]);
  assert.equal(await cargos(o.workId, color.id), neto, 'el cargo de material es lo neto');
  const bit = await uno(`SELECT kind,target,quantity::text AS q FROM inventory_custody_entries WHERE laboratory_id=$1 AND delivery_movement_id=$2 ORDER BY number DESC LIMIT 1`,
    [lab, entrega]);
  assert.deepEqual(bit, {kind: 'consumo_corregido', target: 'asignado', q: '0.0500'});
  // Lo que vuelve a la custodia cubre la demanda: no se reserva otra vez.
  assert.equal(r.body.additional_reservation, null);
  // Más de lo que sigue siendo consumo se rechaza; el resto sí se corrige; corregido por completo ya no se corrige.
  r = await corregirCon(con.consumption_id, res.quantity);
  assert.deepEqual([r.status, r.body.code], [409, 'CORRECCION_EXCEDE'], JSON.stringify(r.body));
  assert.equal((await corregirCon(con.consumption_id, neto)).status, 201);
  v = (await vistaCon(con.consumption_id)).body;
  assert.deepEqual([v.correctable, v.net, v.corrected], [false, '0.0000', res.quantity]);
  assert.match(v.reason, /por completo/);
  assert.equal(v.corrections.length, 2);
  assert.equal((await corregirCon(con.consumption_id, '0.01', S.tecnico)).status, 403);
  // La lista «Surtido y consumo» muestra lo corregido y las correcciones como filas propias.
  const sc = (await http.get(S.almacen, `/api/v1/inventario/surtido-consumo?q=${encodeURIComponent(o.unitCode)}&limit=50`)).body.items;
  assert.ok(sc.some(x => x.kind === 'consumo' && x.consumption_id === con.consumption_id && x.corrected === res.quantity), JSON.stringify(sc));
  assert.equal(sc.filter(x => x.kind === 'correccion' && x.consumption_id === con.consumption_id).length, 2);
  // El trabajo puede volver a consumir lo que regresó a su custodia.
  assert.equal((await consumir(o, lote, '0.01')).status, 201);
  assert.deepEqual(await auditoria(), []);
});

test('D15 · consumo directo: regresa al almacén al costo del consumo; lo que falta a la demanda se reserva por la vía normal; desde Movimientos se remite al consumo', async () => {
  const o = await ordenEnProduccion();
  const color = await skuDe('SKU-COLORANTE');
  const res = await reserva(o, 'SKU-COLORANTE');
  const lote = await recibirLote('SKU-COLORANTE', '5');
  let r = await consumir(o, lote, res.quantity, PRINCIPAL);
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const con = r.body.lines[0];
  assert.equal(con.applied_to_reservation, res.quantity, 'el consumo directo atendió la reserva del trabajo');
  assert.equal(await saldo(lote), await resta('5', res.quantity));
  const mv = (await vistaMov(con.movement_id)).body;
  assert.deepEqual([mv.kind, mv.correctable, mv.consumption_id], ['consumo', false, con.consumption_id]);
  assert.match(mv.reason, /Surtido y consumo/);
  r = await corregirCon(con.consumption_id, res.quantity);
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(r.body.destination, 'almacen');
  assert.equal(await saldo(lote), '5.0000', 'regresó todo al lote');
  const leg = await uno('SELECT in_movement_id,reversed_exit_movement_id FROM inventory_capture_corrections WHERE laboratory_id=$1 AND id=$2', [lab, r.body.correction_id]);
  assert.equal(leg.reversed_exit_movement_id, con.movement_id);
  const [cOrig, cLeg] = await Promise.all([con.movement_id, leg.in_movement_id].map(m => uno(`SELECT cost_promedio::text AS c,source_promedio AS f
    FROM inventory_movement_cost_snapshots WHERE laboratory_id=$1 AND movement_id=$2`, [lab, m])));
  assert.deepEqual([cLeg.c, cLeg.f], [cOrig.c, 'correccion']);
  assert.equal(await cargos(o.workId, color.id), '0.0000');
  // La demanda vuelve a estar pendiente: se reserva por la vía normal (evento de material adicional que procesa Inventarios).
  assert.deepEqual([r.body.line.real, r.body.line.pending], ['0.0000', res.quantity]);
  assert.deepEqual([r.body.additional_reservation?.quantity, r.body.additional_reservation?.additional], [res.quantity, res.quantity], JSON.stringify(r.body));
  await procesar(o.orderId);
  const nueva = await reserva(o, 'SKU-COLORANTE');
  assert.deepEqual([nueva.status, nueva.quantity, nueva.fulfilled], ['reservada', res.quantity, '0.0000']);
  const vieja = await uno('SELECT status,fulfilled::text AS f FROM stock_reservations WHERE laboratory_id=$1 AND id=$2', [lab, res.id]);
  assert.deepEqual([vieja.status, vieja.f], ['surtida', res.quantity], 'la reserva atendida queda como historia');
  assert.deepEqual(await auditoria(), []);
});

test('D15 · consumo de un trabajo ya entregado: queda por resolver para Almacén, Coordinación recibe el aviso y la diferencia se acepta después', async () => {
  // OT-0028 (semilla): resina consumida desde la custodia y unidad entregada.
  const co = await uno(`SELECT co.id,co.work_id,co.sku_id,co.delivery_movement_id,co.quantity::text AS q FROM inventory_consumptions co
    JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(co.laboratory_id,co.order_id) JOIN skus s ON (s.laboratory_id,s.id)=(co.laboratory_id,co.sku_id)
    WHERE co.laboratory_id=$1 AND oa.folio='OT-0028' AND s.code='SKU-RESINA' AND co.delivery_movement_id IS NOT NULL ORDER BY co.number LIMIT 1`, [lab]);
  assert.ok(co, 'la semilla tiene el consumo de resina de OT-0028');
  const antes = await linea(co.work_id, co.sku_id);
  assert.equal(antes.pending, '0.0000');
  const v = (await vistaCon(co.id)).body;
  assert.deepEqual([v.destination, v.unit_delivered], ['pendiente', true]);
  const [nAlm, nCoord] = [await avisos('inventario.material_por_resolver'), await avisos('inventario.consumo_corregido')];
  let r = await corregirCon(co.id, '1');
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.deepEqual([r.body.destination, r.body.line.pending], ['pendiente', '1.0000']);
  assert.deepEqual([await avisos('inventario.material_por_resolver'), await avisos('inventario.consumo_corregido')], [nAlm + 1, nCoord + 1]);
  const k = await custodia(co.delivery_movement_id);
  assert.equal(k.pending, '1.0000');
  // La auditoría lo señala: un trabajo entregado con demanda sin cubrir.
  assert.ok((await auditoria()).some(x => x.startsWith('TRABAJO_ENTREGADO')));
  // Almacén lo resuelve (se tiró) y Coordinación acepta el menor consumo.
  r = await http.post(S.almacen, `/api/v1/inventario/material-entregado/${co.delivery_movement_id}/resolucion`, {expected_revision: k.revision, origen: 'pendiente',
    lines: [{kind: 'perdido', quantity: '1', reason_code: 'remanente'}]});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const w = await uno('SELECT work_revision::text AS r FROM works WHERE laboratory_id=$1 AND id=$2', [lab, co.work_id]);
  r = await http.post(S.coordinador, '/api/v1/inventario/diferencias', {work_id: co.work_id, sku_id: co.sku_id, cause: 'menor_consumo',
    reason: 'Se usó 1 g menos de lo capturado (corrección D15)', expected_work_revision: w.r, expected_pending: '1'});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  if (r.body.status === 'en_revision') {
    const req = await uno(`SELECT coalesce(array(SELECT x->>'codigo' FROM jsonb_array_elements(requirements) x),'{}') AS c FROM inventory_demand_differences WHERE laboratory_id=$1 AND id=$2`,
      [lab, r.body.difference_id]);
    const rv = await http.post(S.calidad, `/api/v1/inventario/diferencias/${r.body.difference_id}/revision`, {result: 'confirmada', note: 'Revisado (prueba D15)',
      requirements_confirmed: req.c.filter(Boolean)});
    assert.equal(rv.status, 200, JSON.stringify(rv.body));
  }
  assert.equal((await linea(co.work_id, co.sku_id)).pending, '0.0000');
  assert.deepEqual(await auditoria(), []);
});

test('D15 · atribución de una unidad abierta: se corrige completa y la fracción vuelve a la unidad; cerrada la unidad ya no se corrige', async () => {
  const o = await ordenEnProduccion();
  const ou = await uno("SELECT id,revision::text AS revision FROM inventory_open_units WHERE laboratory_id=$1 AND status='abierta' ORDER BY number LIMIT 1", [lab]);
  const usado = async () => (await uno(`SELECT (coalesce((SELECT sum(quantity) FROM inventory_consumptions_net WHERE laboratory_id=$1 AND open_unit_id=$2),0)
    +coalesce((SELECT sum(quantity) FROM inventory_losses WHERE laboratory_id=$1 AND open_unit_id=$2),0))::numeric(14,4)::text AS u`, [lab, ou.id])).u;
  const antes = await usado();
  let r = await http.post(S.tecnico, `/api/v1/inventario/unidades-abiertas/${ou.id}/atribucion`, {unit_id: o.unitId, pieces: '1'});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const at = r.body.lines[0];
  const v = (await vistaCon(at.consumption_id)).body;
  assert.deepEqual([v.full_only, v.destination, v.open_unit_folio !== null], [true, 'almacen', true]);
  r = await corregirCon(at.consumption_id, '0.01');
  assert.deepEqual([r.status, r.body.code], [422, 'CORRECCION_TOTAL_REQUERIDA'], JSON.stringify(r.body));
  r = await corregirCon(at.consumption_id, at.quantity, S.almacen, 'Se atribuyó a la unidad equivocada (prueba D15)');
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(await usado(), antes, 'la fracción vuelve a la unidad');
  const lista = (await http.get(S.almacen, '/api/v1/inventario/unidades-abiertas?estado=todas')).body.items.find(x => x.id === ou.id);
  assert.ok(lista.attributions.some(a => a.id === at.consumption_id && a.corrected === at.quantity), JSON.stringify(lista.attributions));
  // Cerrada la unidad (su remanente pasa a merma), sus atribuciones ya no se corrigen.
  const otra = await uno(`SELECT id FROM inventory_consumptions_net WHERE laboratory_id=$1 AND open_unit_id=$2 AND quantity>0 LIMIT 1`, [lab, ou.id]);
  const vivo = await uno('SELECT revision::text AS revision FROM inventory_open_units WHERE laboratory_id=$1 AND id=$2', [lab, ou.id]);
  r = await http.post(S.almacen, `/api/v1/inventario/unidades-abiertas/${ou.id}/cierre`, {expected_revision: vivo.revision, reason_code: 'remanente'});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  if (otra) {
    const x = await corregirCon(otra.id, '0.01');
    assert.deepEqual([x.status, x.body.code], [409, 'CAPTURA_NO_CORREGIBLE']);
    assert.match(x.body.message, /ya se cerró/);
  }
  assert.deepEqual(await auditoria(), []);
});
