import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner, sesion, nuevaApp, cliente, capturarOrden, config, ALMACEN_PRINCIPAL} from './helpers.js';
import {createDispatcher} from '../src/dispatcher.js';
import {auditarInventario} from '../src/dominio/consistencia-inventario.js';
import {poolRuntime} from '../src/conexiones.js';

// AUD-14 (a) (David, 2026-10-06; H-95, migración 074) sobre PostgreSQL real con los comandos reales: devolver como excedente
// registra en el mismo paso una diferencia aceptada «no fue necesario» (D20) por esa cantidad, así que la reposición siguiente no
// vuelve a reservar lo devuelto. Es el recorrido de la auditoría (FUN-20): 3 coronas, 3 discos entregados, 1 consumido, 1
// devuelto como excedente y 1 perdido: la pérdida repone 1, no 2.
let app, http, runtime;
const S = {};
const lab = config.labId;
const PRINCIPAL = ALMACEN_PRINCIPAL;
const sufijo = randomUUID().slice(0, 6).toUpperCase();
let seq = 0;
const uno = async (sql, params = []) => (await owner.query(sql, params)).rows[0];
const ok = (r, status = 200) => {assert.equal(r.status, status, JSON.stringify(r.body)); return r.body;};
before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  runtime = poolRuntime(config);
  for (const u of ['recepcion', 'coordinador', 'tecnico', 'almacen']) S[u] = await sesion(u);
});
after(async () => {await app.close(); await runtime.end(); await owner.end();});

const hoyMas = async dias => (await uno("SELECT ((clock_timestamp() AT TIME ZONE 'America/Mexico_City')::date+$1::int)::text AS d", [dias])).d;
async function recibirLote(skuCode, quantity) {
  const sku = await uno('SELECT id FROM skus WHERE laboratory_id=$1 AND code=$2', [lab, skuCode]);
  const r = ok(await http.post(S.almacen, '/api/v1/inventario/recepciones', {contract_version: '1', warehouse_id: PRINCIPAL, reference: `EXC ${sufijo}-${++seq}`,
    lines: [{sku_id: sku.id, new_lot: {code: `EX-${sufijo}-${seq}`, expires_at: await hoyMas(400)}, quantity}]}), 201);
  return r.lines[0].lot_id;
}
// Como en custodia-produccion: la demanda se procesa con el consumidor sin el corte de D1 (reserva al procesar el evento).
const PREVIO_D1 = {...config, reservarAlCapturar: true};
async function procesar(orderId) {
  const ids = (await owner.query("SELECT id FROM business_events WHERE laboratory_id=$1 AND order_id=$2 AND published_at IS NULL AND type='orden_enviada'",
    [lab, orderId])).rows.map(r => r.id);
  if (!ids.length) return;
  const s = await createDispatcher(runtime, PREVIO_D1, {eventIds: ids, batch: ids.length + 1}).tick();
  assert.equal(s.published, ids.length, JSON.stringify(s));
}
async function ordenEnProduccion(cantidad) {
  const {orderId} = await capturarOrden(http, S.recepcion, {customerCode: 'CLN-001', variant: 'Corona de zirconio · EJEMPLO', quantity: cantidad});
  const d = (await http.get(S.coordinador, `/api/v1/tablero/ordenes/${orderId}`)).body;
  const q = (await http.get(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/cotizacion`)).body;
  ok(await http.post(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/aprobacion`, {expected_revision: d.revision, priority: 'normal',
    committed_due_date: q.suggested_committed_due_date, incorporar: true}));
  await procesar(orderId);
  const u = await uno('SELECT id,work_id,code FROM production_units WHERE laboratory_id=$1 AND order_id=$2', [lab, orderId]);
  return {orderId, unitId: u.id, workId: u.work_id, unitCode: u.code};
}
async function surtir(o, skuCode, lotId, quantity) {
  const res = await uno(`SELECT r.id,r.warehouse_id FROM stock_reservations r JOIN skus s ON (s.laboratory_id,s.id)=(r.laboratory_id,r.sku_id)
    WHERE r.laboratory_id=$1 AND r.work_id=$2 AND s.code=$3 AND r.status IN ('reservada','faltante') ORDER BY r.created_at DESC`, [lab, o.workId, skuCode]);
  const r = ok(await http.post(S.almacen, '/api/v1/inventario/surtidos', {contract_version: '1', order_id: o.orderId, warehouse_id: res.warehouse_id,
    lines: [{reservation_id: res.id, lot_id: lotId, quantity}]}), 201);
  return r.movements[0].movement_id;
}
const disco = async () => (await uno("SELECT id FROM skus WHERE laboratory_id=$1 AND code='SKU-ZIR-DISCO'", [lab])).id;
const linea = async o => uno('SELECT estimated::text AS e,consumed::text AS c,accepted::text AS a,pending::text AS p FROM inventory_material_line($1,$2,$3)',
  [lab, o.workId, await disco()]);
const diferencias = async o => (await owner.query(`SELECT d.cause,d.status,d.quantity::text AS q,d.pending_before::text AS antes,d.consumed::text AS consumido,
    e.kind AS entrada,d.reason FROM inventory_demand_differences d LEFT JOIN inventory_custody_entries e ON (e.laboratory_id,e.id)=(d.laboratory_id,d.return_entry_id)
  WHERE d.laboratory_id=$1 AND d.work_id=$2 AND d.sku_id=$3 ORDER BY d.number`, [lab, o.workId, await disco()])).rows;
const motivoMerma = async () => (await uno("SELECT code FROM tech_catalog_items WHERE laboratory_id=$1 AND catalog_key='motivos_merma' AND active ORDER BY ordinal,code LIMIT 1",
  [lab])).code;
const custodia = async entrega => uno('SELECT revision::text AS revision,assigned::text AS assigned FROM inventory_delivery_custody WHERE laboratory_id=$1 AND delivery_movement_id=$2',
  [lab, entrega]);
async function sinFallasDeAuditoria() {
  const c = await owner.connect();
  try {assert.deepEqual((await auditarInventario(c, config)).checks.filter(k => k.level === 'error' && k.failures).map(k => `${k.code}: ${JSON.stringify(k.examples)}`), []);}
  finally {c.release();}
}

test('AUD-14 (a), recorrido de la auditoría: la devolución por UP como excedente registra «no fue necesario» y la pérdida siguiente repone 1, no 2', async () => {
  const lote = await recibirLote('SKU-ZIR-DISCO', '6');
  const o = await ordenEnProduccion('3');
  const entrega = await surtir(o, 'SKU-ZIR-DISCO', lote, '3');
  ok(await http.post(S.tecnico, '/api/v1/inventario/consumos', {unit_id: o.unitId, warehouse_id: null, lines: [{lot_id: lote, quantity: '1'}]}), 201);
  const r = ok(await http.post(S.almacen, '/api/v1/inventario/devoluciones', {unit_id: o.unitId, lot_id: lote, warehouse_id: PRINCIPAL, quantity: '1', motivo: 'excedente',
    note: 'Sobró un disco (prueba · SINTÉTICO)'}), 201);
  assert.equal(r.additional_reservation, null);
  assert.equal(r.difference.quantity, '1.0000', JSON.stringify(r));
  assert.match(r.difference.folio, /^DIF-\d{5}$/);
  assert.deepEqual(await diferencias(o), [{cause: 'no_necesario', status: 'aceptada', q: '1.0000', antes: '2.0000', consumido: '1.0000', entrada: 'devuelto_up',
    reason: `Devolución ${r.returns[0].folio} por excedente: lo devuelto no fue necesario (AUD-14 a)`}]);
  assert.deepEqual(await linea(o), {e: '3.0000', c: '1.0000', a: '1.0000', p: '1.0000'}, 'la línea sigue pendiente por el disco asignado');
  const bitacora = await uno(`SELECT data FROM audit_entries WHERE laboratory_id=$1 AND action='diferencia_aceptada' AND data->>'folio'=$2`, [lab, r.difference.folio]);
  assert.deepEqual([bitacora.data.origen, bitacora.data.cause], ['devolucion_excedente', 'no_necesario']);
  // Se pierde el disco que quedaba asignado: repone 1 (antes de la 074 reponía 2).
  const k = await custodia(entrega);
  assert.equal(k.assigned, '1.0000');
  const p = ok(await http.post(S.almacen, `/api/v1/inventario/material-entregado/${entrega}/resolucion`, {expected_revision: k.revision, origen: 'asignado',
    lines: [{kind: 'perdido', quantity: '1', reason_code: await motivoMerma(), note: 'Se cayó al fresar (prueba · SINTÉTICO)'}]}));
  assert.deepEqual(p.additional_reservation, {sku_code: 'SKU-ZIR-DISCO', quantity: '1.0000', additional: '1.0000'});
  assert.equal(p.difference, null, 'una pérdida no registra diferencia');
  await sinFallasDeAuditoria();
});

test('AUD-14 (a): devolver lo asignado como excedente al resolverlo también registra la diferencia aceptada, ligada a la devolución registrada', async () => {
  const lote = await recibirLote('SKU-ZIR-DISCO', '4');
  const o = await ordenEnProduccion('2');
  const entrega = await surtir(o, 'SKU-ZIR-DISCO', lote, '2');
  const k = await custodia(entrega);
  const r = ok(await http.post(S.almacen, `/api/v1/inventario/material-entregado/${entrega}/resolucion`, {expected_revision: k.revision, origen: 'asignado',
    motivo: 'excedente', lines: [{kind: 'devolucion', quantity: '1'}], note: 'Un disco no se necesitó (prueba · SINTÉTICO)'}));
  assert.equal(r.difference.quantity, '1.0000', JSON.stringify(r));
  assert.equal(r.additional_reservation, null);
  const difs = await diferencias(o);
  assert.deepEqual(difs.map(d => [d.cause, d.status, d.q, d.consumido, d.entrada]), [['no_necesario', 'aceptada', '1.0000', '0.0000', 'devolucion_registrada']]);
  assert.match(difs[0].reason, new RegExp(`Devolución ${r.returns[0].folio} por excedente`));
  assert.deepEqual(await linea(o), {e: '2.0000', c: '0.0000', a: '1.0000', p: '1.0000'});
  await sinFallasDeAuditoria();
});

test('AUD-14 (a), casos negativos: una devolución para sustituir no registra diferencia y repone; la diferencia no pasa del pendiente ni de lo devuelto', async () => {
  const lote = await recibirLote('SKU-ZIR-DISCO', '8');
  // Sustitución: el trabajo mantiene su necesidad, sin diferencia.
  const o = await ordenEnProduccion('2');
  await surtir(o, 'SKU-ZIR-DISCO', lote, '2');
  const r = ok(await http.post(S.almacen, '/api/v1/inventario/devoluciones', {unit_id: o.unitId, lot_id: lote, warehouse_id: PRINCIPAL, quantity: '1', motivo: 'sustitucion'}), 201);
  assert.equal(r.difference, null);
  assert.equal(r.additional_reservation?.additional, '1.0000');
  assert.deepEqual(await diferencias(o), []);
  // Excedente mayor que el pendiente: 3 coronas, 2 consumidos y 1 devuelto de 3 entregados → pendiente 1, diferencia 1.
  const o2 = await ordenEnProduccion('3');
  const entrega = await surtir(o2, 'SKU-ZIR-DISCO', lote, '3');
  ok(await http.post(S.tecnico, '/api/v1/inventario/consumos', {unit_id: o2.unitId, warehouse_id: null, lines: [{lot_id: lote, quantity: '2'}]}), 201);
  const x = ok(await http.post(S.almacen, '/api/v1/inventario/devoluciones', {unit_id: o2.unitId, lot_id: lote, warehouse_id: PRINCIPAL, quantity: '1', motivo: 'excedente'}), 201);
  assert.equal(x.difference.quantity, '1.0000');
  assert.deepEqual(await linea(o2), {e: '3.0000', c: '2.0000', a: '1.0000', p: '0.0000'});
  // La base no admite una diferencia por excedente mayor que lo devuelto en esa operación, ni ligada a otra cosa que una devolución.
  const entrada = await uno(`SELECT id FROM inventory_custody_entries WHERE laboratory_id=$1 AND delivery_movement_id=$2 AND kind='devuelto_up'`, [lab, entrega]);
  const dif = await uno(`SELECT order_id,requested_by,request_operation_id FROM inventory_demand_differences WHERE laboratory_id=$1 AND work_id=$2`, [lab, o2.workId]);
  const skuDisco = await disco();
  const insertar = (cantidad, entry) => owner.query(`INSERT INTO inventory_demand_differences(laboratory_id,id,order_id,work_id,sku_id,unit,cause,quantity,estimated,consumed,
      pending_before,reason,requested_by,request_operation_id,status,return_entry_id) VALUES($1,$2,$3,$4,$5,'disco','no_necesario',$6,3,2,$6,'x',$7,$8,'aceptada',$9)`,
  [lab, randomUUID(), dif.order_id, o2.workId, skuDisco, cantidad, dif.requested_by, dif.request_operation_id, entry]);
  await assert.rejects(insertar('2', entrada.id), /does not exceed what was returned|inventory_demand_differences_devolucion_unica/);
  const consumo = await uno(`SELECT id FROM inventory_custody_entries WHERE laboratory_id=$1 AND delivery_movement_id=$2 AND kind='consumido'`, [lab, entrega]);
  if (consumo) await assert.rejects(insertar('0.5', consumo.id), /belongs to a return of the same work and article/);
  await sinFallasDeAuditoria();
});
