import {test, before, after, afterEach} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner, sesion, nuevaApp, cliente, capturarOrden, config, pagosYCostos, ALMACEN_PRINCIPAL} from './helpers.js';
import {createDispatcher} from '../src/dispatcher.js';
import {availabilitySql} from '../src/stock-availability.js';
import {poolRuntime} from '../src/conexiones.js';

// Surtido a custodia de producción y consumo desde ella (migración 040; decisiones de David del 2026-10-04: separar surtido
// y consumo, y devoluciones según la demanda vigente), sobre PostgreSQL real con los comandos reales. Cada prueba crea sus
// propios datos.
let app, http, runtime;
const S = {};
const lab = config.labId;
const sufijo = randomUUID().slice(0, 6).toUpperCase();
let seq = 0;
before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  runtime = poolRuntime(config);
  for (const u of ['recepcion', 'coordinador', 'tecnico', 'almacen', 'admin', 'calidad', 'finanzas']) S[u] = await sesion(u);
  // DEC-5: en la semilla de desarrollo solo el usuario recepcion tiene el rol «Pagos y costos»; estas pruebas usan los perfiles a los que el administrador del laboratorio
  // se lo daría (comando real). Los valores de fábrica se prueban en pagos-costos.test.js.
  await pagosYCostos(http, S.admin, CON_PAGOS);
});
after(async () => {await pagosYCostos(http, S.admin, CON_PAGOS, false); await app.close(); await runtime.end(); await owner.end();});
// Materiales de Consumo incrementales (LIS-30, sprint 3, migración 263): tras cada prueba (surtidos, consumos, devoluciones,
// custodia y correcciones reales) se lee Consumo por UP con la verificación activa; la producción incremental se compara
// byte a byte con la consulta completa en la misma instantánea y una diferencia hace fallar la lectura.
process.env.ERP_CONSUMO_VERIFICAR = '1';
afterEach(async () => {
  const r = await http.get(S.almacen, '/api/v1/inventario/consumo-up');
  assert.equal(r.status, 200, JSON.stringify(r.body));
});
after(() => {delete process.env.ERP_CONSUMO_VERIFICAR;});
const CON_PAGOS = ['almacen', 'finanzas', 'admin'];

const PRINCIPAL = ALMACEN_PRINCIPAL;
const hoyMas = async dias => (await owner.query("SELECT ((clock_timestamp() AT TIME ZONE 'America/Mexico_City')::date+$1::int)::text AS d", [dias])).rows[0].d;
const skuDe = async code => (await owner.query('SELECT id,unit FROM skus WHERE laboratory_id=$1 AND code=$2', [lab, code])).rows[0];
const sub = (a, b) => owner.query('SELECT ($1::numeric-$2::numeric)::numeric(14,4)::text AS d', [a, b]).then(r => r.rows[0].d);
async function recibirLote(skuCode, quantity) {
  const sku = await skuDe(skuCode);
  const r = await http.post(S.almacen, '/api/v1/inventario/recepciones', {contract_version: '1', warehouse_id: PRINCIPAL, reference: `PRUEBA ${sufijo}-${++seq}`,
    lines: [{sku_id: sku.id, new_lot: {code: `CU-${sufijo}-${seq}`, expires_at: await hoyMas(400)}, quantity}]});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body.lines[0].lot_id;
}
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
// Orden real (alta v2) de coronas, aprobada e incorporada (con su UP), con su demanda reservada.
async function ordenEnProduccion(cantidad = '1') {
  const {orderId} = await capturarOrden(http, S.recepcion, {customerCode: 'CLN-001', variant: 'Corona de zirconio · EJEMPLO', quantity: cantidad});
  const d = (await http.get(S.coordinador, `/api/v1/tablero/ordenes/${orderId}`)).body;
  const q = (await http.get(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/cotizacion`)).body;
  const r = await http.post(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/aprobacion`, {expected_revision: d.revision, priority: 'normal',
    committed_due_date: q.suggested_committed_due_date, incorporar: true});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  await procesar(orderId);
  const u = (await owner.query('SELECT id,work_id,code FROM production_units WHERE laboratory_id=$1 AND order_id=$2', [lab, orderId])).rows[0];
  return {orderId, unitId: u.id, workId: u.work_id, unitCode: u.code};
}
async function surtir(o, skuCode, lotId, quantity) {
  const res = (await owner.query(`SELECT r.id,r.warehouse_id FROM stock_reservations r JOIN skus s ON (s.laboratory_id,s.id)=(r.laboratory_id,r.sku_id)
    WHERE r.laboratory_id=$1 AND r.work_id=$2 AND s.code=$3 AND r.status IN ('reservada','faltante') ORDER BY r.created_at DESC`, [lab, o.workId, skuCode])).rows[0];
  const r = await http.post(S.almacen, '/api/v1/inventario/surtidos', {contract_version: '1', order_id: o.orderId, warehouse_id: res.warehouse_id,
    lines: [{reservation_id: res.id, lot_id: lotId, quantity}]});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body.movements[0].movement_id;
}
const consumir = (who, o, lotId, quantity, {key = randomUUID(), warehouse = null} = {}) => http.post(who, '/api/v1/inventario/consumos',
  {unit_id: o.unitId, warehouse_id: warehouse, lines: [{lot_id: lotId, quantity}]}, {key});
// La corona también lleva colorante (0.2 por pieza): se entrega a la custodia y, si se pide, se consume. El estado de
// materiales es del trabajo completo.
async function colorante(o, {consumir: consumirlo = false} = {}) {
  const res = (await owner.query(`SELECT r.quantity::text AS q FROM stock_reservations r JOIN skus s ON (s.laboratory_id,s.id)=(r.laboratory_id,r.sku_id)
    WHERE r.laboratory_id=$1 AND r.work_id=$2 AND s.code='SKU-COLORANTE' AND r.status IN ('reservada','faltante')`, [lab, o.workId])).rows[0];
  const lote = await recibirLote('SKU-COLORANTE', '20');
  await surtir(o, 'SKU-COLORANTE', lote, res.q);
  if (consumirlo) assert.equal((await consumir(S.tecnico, o, lote, res.q)).status, 201);
}
const custodia = async movementId => (await owner.query(`SELECT revision::text AS revision,delivered::text AS delivered,assigned::text AS assigned,
  pending::text AS pending,returned::text AS returned,consumed::text AS consumed,lost::text AS lost,rejected::text AS rejected,written_off::text AS written_off
  FROM inventory_delivery_custody WHERE laboratory_id=$1 AND delivery_movement_id=$2`, [lab, movementId])).rows[0];
const utilizable = async skuCode => (await owner.query(availabilitySql, [lab, PRINCIPAL, (await skuDe(skuCode)).id, await hoyMas(0)])).rows[0].e;
const estado = async o => (await http.get(S.coordinador, '/api/v1/produccion/unidades')).body.items.find(u => u.unit_id === o.unitId).materials_status;
const reservas = async (o, skuCode) => (await owner.query(`SELECT r.status,r.quantity::text AS quantity FROM stock_reservations r JOIN skus s ON (s.laboratory_id,s.id)=(r.laboratory_id,r.sku_id)
  WHERE r.laboratory_id=$1 AND r.work_id=$2 AND s.code=$3 ORDER BY r.created_at,r.id`, [lab, o.workId, skuCode])).rows;
const cargos = async (o, skuCode = 'SKU-ZIR-DISCO') => (await owner.query(`SELECT ch.kind,ch.quantity::numeric(14,4)::text AS q FROM inventory_material_charges($1,'promedio_ponderado',$2) ch
  JOIN skus s ON (s.laboratory_id,s.id)=($1,ch.sku_id) WHERE s.code=$3 ORDER BY ch.at,ch.kind`, [lab, o.workId, skuCode])).rows.map(x => `${x.kind} ${x.q}`);
const costoEntrega = async movementId => (await owner.query(`SELECT unit_cost::numeric(14,4)::text AS c FROM inventory_movement_costs($1,'promedio_ponderado') WHERE movement_id=$2`,
  [lab, movementId])).rows[0].c;
const movimientos = async (o, skuCode = 'SKU-ZIR-DISCO') => (await owner.query(`SELECT m.movement_type AS t,m.quantity::text AS q FROM stock_movements m
  JOIN skus s ON (s.laboratory_id,s.id)=(m.laboratory_id,m.sku_id) WHERE m.laboratory_id=$1 AND m.work_id=$2 AND s.code=$3 ORDER BY m.created_at,m.id`,
[lab, o.workId, skuCode])).rows.map(x => `${x.t} ${x.q}`);
const motivo = async () => (await owner.query("SELECT code FROM tech_catalog_items WHERE laboratory_id=$1 AND catalog_key='motivos_merma' AND active ORDER BY ordinal,code LIMIT 1",
  [lab])).rows[0].code;
const valorCustodia = async () => (await http.get(S.admin, '/api/v1/inventario/valor')).body.totals.en_custodia.valor;
const mul = (q, c) => owner.query('SELECT round($1::numeric*$2::numeric,2)::text AS v', [q, c]).then(r => r.rows[0].v);
const fin0 = r => r.body.orden.material_en_custodia;

test('surtir entrega a la custodia de producción: sale del almacén, no es consumo, no está disponible para otros y conserva su valor', async () => {
  const lote = await recibirLote('SKU-ZIR-DISCO', '5');
  const o = await ordenEnProduccion('3');
  const antes = await utilizable('SKU-ZIR-DISCO');
  const custodiaAntes = await valorCustodia();
  const entrega = await surtir(o, 'SKU-ZIR-DISCO', lote, '3');
  await colorante(o);
  const k = await custodia(entrega);
  assert.deepEqual([k.delivered, k.assigned, k.consumed], ['3.0000', '3.0000', '0.0000']);
  assert.equal(await utilizable('SKU-ZIR-DISCO'), await sub(antes, '3'), 'lo que está en custodia no es disponible para otros trabajos');
  assert.deepEqual(await cargos(o), [], 'entregar a la custodia no carga material al trabajo');
  const discoCustodia = (await http.get(S.finanzas, `/api/v1/finanzas/rentabilidad/ordenes/${o.orderId}`)).body.custodia.find(x => x.sku_code === 'SKU-ZIR-DISCO');
  assert.equal(discoCustodia.quantity, '3.0000');
  assert.equal(await estado(o), 'surtido');
  const costo = await costoEntrega(entrega);
  const valorOrden = (await owner.query(`SELECT round(sum(open_qty*unit_cost),2)::text AS v FROM inventory_custody_value($1,'promedio_ponderado') WHERE order_id=$2`,
    [lab, o.orderId])).rows[0].v;
  const disco = (await owner.query(`SELECT round(open_qty*unit_cost,2)::text AS v FROM inventory_custody_value($1,'promedio_ponderado') WHERE delivery_movement_id=$2`,
    [lab, entrega])).rows[0].v;
  assert.equal(disco, await mul('3', costo), 'los 3 discos en custodia valen lo que costó su entrega');
  assert.equal(await valorCustodia(), (await owner.query('SELECT ($1::numeric+$2::numeric)::numeric(14,2)::text AS v', [custodiaAntes, valorOrden])).rows[0].v,
    'el valor de lo entregado sigue en inventario (en custodia de producción)');
  const r = (await http.get(S.finanzas, `/api/v1/finanzas/rentabilidad/ordenes/${o.orderId}`)).body;
  assert.equal(r.orden.material_completo, false);
  assert.equal(r.orden.material_en_custodia, 2, 'disco y colorante siguen en custodia');
});

test('consumo parcial desde la custodia y devolución del resto: cantidades y valor conciliados en Inventarios, Producción y Finanzas', async () => {
  const lote = await recibirLote('SKU-ZIR-DISCO', '5');
  const o = await ordenEnProduccion('3');
  const entrega = await surtir(o, 'SKU-ZIR-DISCO', lote, '3');
  await colorante(o);
  const costo = await costoEntrega(entrega);
  const saldoAntes = (await owner.query('SELECT on_hand::text AS q FROM stock_balances WHERE laboratory_id=$1 AND lot_id=$2 AND warehouse_id=$3', [lab, lote, PRINCIPAL])).rows[0].q;
  // El técnico consume 2 de la custodia (sin almacén): ningún movimiento de almacén nuevo.
  let r = await consumir(S.tecnico, o, lote, '2');
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.deepEqual([r.body.lines[0].movement_id, r.body.lines[0].delivery_movement_id, r.body.reservations], [null, entrega, []]);
  assert.deepEqual((await movimientos(o)).filter(m => m.startsWith('consumo')), [], 'ningún consumo de almacén');
  let k = await custodia(entrega);
  assert.deepEqual([k.assigned, k.consumed], ['1.0000', '2.0000']);
  assert.equal(await estado(o), 'surtido', 'consumido 2 de una demanda de 3');
  // Sobrante: vuelve al almacén por la devolución por UP (excedente): no genera necesidad.
  r = await http.post(S.almacen, '/api/v1/inventario/devoluciones', {unit_id: o.unitId, lot_id: lote, warehouse_id: PRINCIPAL, quantity: '1', motivo: 'excedente',
    note: 'Sobró un disco (prueba)'});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(r.body.additional_reservation, null);
  k = await custodia(entrega);
  assert.deepEqual([k.delivered, k.assigned, k.consumed, k.returned], ['3.0000', '0.0000', '2.0000', '1.0000'], 'entregado = consumido + devuelto');
  assert.equal((await owner.query('SELECT on_hand::text AS q FROM stock_balances WHERE laboratory_id=$1 AND lot_id=$2 AND warehouse_id=$3', [lab, lote, PRINCIPAL])).rows[0].q,
    (await owner.query('SELECT ($1::numeric+1)::numeric(14,4)::text AS q', [saldoAntes])).rows[0].q);
  assert.deepEqual(await cargos(o), ['consumo_custodia 2.0000'], 'solo lo consumido se carga; la devolución de custodia no es abono');
  assert.equal(fin0(await http.get(S.finanzas, `/api/v1/finanzas/rentabilidad/ordenes/${o.orderId}`)), 1, 'el colorante sigue en custodia: material incompleto');
  // Mismas cifras en las tres vistas.
  const det = (await http.get(S.tecnico, `/api/v1/inventario/consumo-up/${o.unitId}`)).body.materials.find(m => m.sku_code === 'SKU-ZIR-DISCO');
  assert.deepEqual([det.surtido, det.consumo, det.devuelto, det.en_custodia, det.neto], ['3.0000', '2.0000', '1.0000', '0.0000', '2.0000']);
  const costoInv = (await http.get(S.admin, `/api/v1/inventario/consumo-up/${o.unitId}`)).body.materials.find(m => m.sku_code === 'SKU-ZIR-DISCO').costo;
  const fin = (await http.get(S.finanzas, `/api/v1/finanzas/rentabilidad/ordenes/${o.orderId}`)).body;
  const discoFin = fin.materiales.filter(m => m.sku_code === 'SKU-ZIR-DISCO');
  assert.deepEqual(discoFin.map(m => [m.movement_type, m.quantity]), [['consumo_custodia', '2.0000']]);
  assert.equal(costoInv, await mul('2', costo));
  assert.equal(discoFin[0].costo, await mul('2', costo));
  assert.equal(fin.orden.material_en_custodia, 1);
});

test('sustitución de material no apto en producción: Calidad lo declara no apto, se reserva y entrega otro sin duplicar la demanda; Almacén lo da de baja una vez', async () => {
  const lote = await recibirLote('SKU-ZIR-DISCO', '4');
  const o = await ordenEnProduccion('1');
  await colorante(o, {consumir: true});
  const entrega = await surtir(o, 'SKU-ZIR-DISCO', lote, '1');
  let k = await custodia(entrega);
  // Almacén no evalúa; Calidad sí (lo asignado solo se declara no apto).
  assert.equal((await http.post(S.almacen, `/api/v1/inventario/material-entregado/${entrega}/evaluacion`, {expected_revision: k.revision, origen: 'asignado',
    result: 'no_apto', measurement: {quantity: '1', unit: 'disco', method: 'conteo'}, justification: 'x'})).status, 403);
  assert.equal((await http.post(S.calidad, `/api/v1/inventario/material-entregado/${entrega}/evaluacion`, {expected_revision: k.revision, origen: 'asignado',
    result: 'apto', measurement: {quantity: '1', unit: 'disco', method: 'conteo'}, justification: 'x'})).status, 400);
  let r = await http.post(S.calidad, `/api/v1/inventario/material-entregado/${entrega}/evaluacion`, {expected_revision: k.revision, origen: 'asignado',
    result: 'no_apto', measurement: {quantity: '1', unit: 'disco', method: 'conteo'}, justification: 'Disco con fisura antes de fresar (prueba)'});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.additional_reservation, {sku_code: 'SKU-ZIR-DISCO', quantity: '1.0000', additional: '1.0000'});
  const evaluacion = r.body.evaluation_id;
  k = await custodia(entrega);
  assert.deepEqual([k.assigned, k.rejected], ['0.0000', '1.0000']);
  await procesar(o.orderId);
  const otra = await surtir(o, 'SKU-ZIR-DISCO', lote, '1');
  r = await consumir(S.tecnico, o, lote, '1');
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(r.body.lines[0].delivery_movement_id, otra, 'consume de lo asignado, no de lo no apto');
  assert.equal(await estado(o), 'surtido', 'lo no apto sigue identificado y retenido hasta su baja');
  r = await http.post(S.almacen, `/api/v1/inventario/evaluaciones/${evaluacion}/baja`, {quantity: '1', reason_code: await motivo(), note: 'Baja del disco con fisura (prueba)'});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(await estado(o), 'consumido', 'la demanda (1) no se duplicó con la reserva de sustitución');
  assert.equal(r.body.loss_folio, null, 'ya había salido del almacén con la entrega');
  assert.equal((await http.post(S.almacen, `/api/v1/inventario/evaluaciones/${evaluacion}/baja`, {quantity: '1', reason_code: await motivo()})).body.code, 'BAJA_EXCEDE');
  assert.deepEqual((await cargos(o)).sort(), ['baja_custodia 1.0000', 'consumo_custodia 1.0000']);
  assert.deepEqual(await movimientos(o), ['surtido -1.0000', 'surtido -1.0000'], 'dos discos salieron del almacén: uno se dio de baja y otro se consumió');
});

test('pérdida en producción: conserva su costo y lo que el trabajo necesita se repone sin duplicar existencias', async () => {
  const lote = await recibirLote('SKU-ZIR-DISCO', '4');
  const o = await ordenEnProduccion('1');
  await colorante(o, {consumir: true});
  const entrega = await surtir(o, 'SKU-ZIR-DISCO', lote, '1');
  const k = await custodia(entrega);
  let r = await http.post(S.almacen, `/api/v1/inventario/material-entregado/${entrega}/resolucion`, {expected_revision: k.revision, origen: 'asignado',
    lines: [{kind: 'perdido', quantity: '1', reason_code: await motivo(), note: 'Se cayó y se astilló (prueba)'}]});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.additional_reservation.additional, '1.0000');
  assert.equal((await custodia(entrega)).lost, '1.0000');
  await procesar(o.orderId);
  await surtir(o, 'SKU-ZIR-DISCO', lote, '1');
  r = await consumir(S.tecnico, o, lote, '1');
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(await estado(o), 'consumido');
  assert.deepEqual((await cargos(o)).sort(), ['consumo_custodia 1.0000', 'perdida_custodia 1.0000'], 'la pérdida conserva su costo, aparte del consumo');
  assert.deepEqual(await movimientos(o), ['surtido -1.0000', 'surtido -1.0000']);
});

test('retrabajo que obliga a rehacer: el consumo inutilizado conserva historia y costo, y la demanda se repone por la vía normal', async () => {
  const lote = await recibirLote('SKU-ZIR-DISCO', '4');
  const o = await ordenEnProduccion('1');
  await colorante(o, {consumir: true});
  await surtir(o, 'SKU-ZIR-DISCO', lote, '1');
  let r = await consumir(S.tecnico, o, lote, '1');
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(await estado(o), 'consumido');
  const sku = await skuDe('SKU-ZIR-DISCO');
  const body = {sku_id: sku.id, quantity: '1', reason: 'Corona fracturada: se rehace (prueba)'};
  for (const who of [S.almacen, S.tecnico, S.recepcion]) assert.equal((await http.post(who, `/api/v1/inventario/trabajos/${o.workId}/inutilizacion`, body)).status, 403);
  assert.equal((await http.post(S.calidad, `/api/v1/inventario/trabajos/${o.workId}/inutilizacion`, {...body, quantity: '2'})).body.code, 'INUTILIZACION_EXCEDE');
  const key = randomUUID();
  r = await http.post(S.calidad, `/api/v1/inventario/trabajos/${o.workId}/inutilizacion`, body, {key});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.deepEqual([r.body.need, r.body.additional_reservation.additional], ['1.0000', '1.0000'], 'lo que el trabajo necesita de nuevo se reserva');
  assert.deepEqual((await http.post(S.calidad, `/api/v1/inventario/trabajos/${o.workId}/inutilizacion`, body, {key})).body, r.body, 'reintento: mismo acuse');
  assert.equal((await owner.query('SELECT pending::text AS p FROM inventory_material_line($1,$2,$3)', [lab, o.workId, sku.id])).rows[0].p, '1.0000',
    'el consumo inutilizado ya no satisface la demanda');
  // H-13 (auditoría del 2026-10-06): la reposición espera en su evento a que Inventarios la procese; mientras tanto el estado de
  // materiales lo dice («demanda-pendiente»), no lo da por entregado.
  assert.equal(await estado(o), 'demanda-pendiente', 'la necesidad repuesta aún no la procesa Inventarios');
  await procesar(o.orderId);
  assert.equal(await estado(o), 'reservado', 'la reposición queda reservada');
  await surtir(o, 'SKU-ZIR-DISCO', lote, '1');
  r = await consumir(S.tecnico, o, lote, '1');
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(await estado(o), 'consumido');
  assert.deepEqual(await cargos(o), ['consumo_custodia 1.0000', 'consumo_custodia 1.0000'], 'los dos consumos conservan su costo');
  const inu = (await owner.query('SELECT quantity::text AS q,reason FROM inventory_consumption_inutilizations WHERE laboratory_id=$1 AND work_id=$2', [lab, o.workId])).rows;
  assert.deepEqual(inu, [{q: '1.0000', reason: 'Corona fracturada: se rehace (prueba)'}]);
});

test('devolución según la demanda vigente: por sustitución deja pendiente lo necesario; por excedente no genera necesidad', async () => {
  const lote = await recibirLote('SKU-ZIR-DISCO', '4');
  const a = await ordenEnProduccion('1');
  await surtir(a, 'SKU-ZIR-DISCO', lote, '1');
  let r = await http.post(S.almacen, '/api/v1/inventario/devoluciones', {unit_id: a.unitId, lot_id: lote, warehouse_id: PRINCIPAL, quantity: '1', motivo: 'sustitucion',
    note: 'Lote equivocado: se cambia (prueba)'});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(r.body.additional_reservation.additional, '1.0000', 'el trabajo mantiene su necesidad');
  await procesar(a.orderId);
  assert.deepEqual((await reservas(a, 'SKU-ZIR-DISCO')).map(x => [x.status, x.quantity]).at(-1), ['reservada', '1.0000']);
  const b = await ordenEnProduccion('1');
  await surtir(b, 'SKU-ZIR-DISCO', lote, '1');
  await consumir(S.tecnico, b, lote, '0.5');
  r = await http.post(S.almacen, '/api/v1/inventario/devoluciones', {unit_id: b.unitId, lot_id: lote, warehouse_id: PRINCIPAL, quantity: '0.5', motivo: 'excedente'});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(r.body.additional_reservation, null);
  const tras = await reservas(b, 'SKU-ZIR-DISCO');
  assert.ok(tras.length > 0 && tras.every(x => x.status !== 'reservada'), 'un excedente no genera necesidad adicional');
  // No se devuelve lo consumido ni más de lo asignado.
  assert.equal((await http.post(S.almacen, '/api/v1/inventario/devoluciones', {unit_id: b.unitId, lot_id: lote, warehouse_id: PRINCIPAL, quantity: '0.5'})).body.code,
    'DEVOLUCION_EXCEDE');
});

test('reintentos y concurrencia: dos consumos simultáneos de lo último en custodia aplican una vez; el reintento devuelve el mismo acuse', async () => {
  const lote = await recibirLote('SKU-ZIR-DISCO', '3');
  const o = await ordenEnProduccion('1');
  const entrega = await surtir(o, 'SKU-ZIR-DISCO', lote, '1');
  const par = await Promise.all([consumir(S.tecnico, o, lote, '1'), consumir(S.almacen, o, lote, '1')]);
  assert.deepEqual(par.map(x => x.status).sort(), [201, 409], JSON.stringify(par.map(x => x.body)));
  assert.equal(par.find(x => x.status === 409).body.code, 'CUSTODIA_INSUFICIENTE');
  const ok = par.find(x => x.status === 201);
  const who = par[0].status === 201 ? S.tecnico : S.almacen;
  assert.deepEqual((await consumir(who, o, lote, '1', {key: ok.key})).body, ok.body);
  assert.deepEqual([(await custodia(entrega)).consumed, (await custodia(entrega)).assigned], ['1.0000', '0.0000']);
  assert.equal((await owner.query('SELECT count(*)::int AS n FROM inventory_consumptions WHERE laboratory_id=$1 AND work_id=$2', [lab, o.workId])).rows[0].n, 1);
  assert.equal((await consumir(S.recepcion, o, lote, '1')).status, 403);
});

test('la base exige que un consumo desde la custodia quede reflejado en ella y que no exceda lo consumido al inutilizar', async () => {
  const lote = await recibirLote('SKU-ZIR-DISCO', '3');
  const o = await ordenEnProduccion('1');
  const entrega = await surtir(o, 'SKU-ZIR-DISCO', lote, '1');
  const sku = await skuDe('SKU-ZIR-DISCO');
  const op = (await owner.query('SELECT actor_id,operation_id FROM operations WHERE laboratory_id=$1 AND actor_id=$2 LIMIT 1', [lab, S.tecnico.user])).rows[0];
  const intento = async (sql, params, patron) => {
    const c = await runtime.connect();
    try {
      await c.query('BEGIN');
      await assert.rejects(async () => {await c.query(sql, params); await c.query('COMMIT');}, patron);
    } finally {await c.query('ROLLBACK').catch(() => {}); c.release();}
  };
  await intento(`INSERT INTO inventory_consumptions(laboratory_id,id,movement_id,delivery_movement_id,order_id,work_id,production_unit_id,sku_id,lot_id,warehouse_id,unit,
      quantity,created_by,operation_id) VALUES($1,$2,NULL,$3,$4,$5,$6,$7,$8,$9,'disco',1,$10,$11)`,
  [lab, randomUUID(), entrega, o.orderId, o.workId, o.unitId, sku.id, lote, PRINCIPAL, op.actor_id, op.operation_id], /disagrees with its custody entries/);
  await intento(`INSERT INTO inventory_consumption_inutilizations(laboratory_id,id,order_id,work_id,sku_id,unit,quantity,reason,created_by,operation_id)
      VALUES($1,$2,$3,$4,$5,'disco',1,'por fuera',$6,$7)`, [lab, randomUUID(), o.orderId, o.workId, sku.id, op.actor_id, op.operation_id], /cannot inutilize more/);
});

// ── Versión del trabajo: lo consumido en una versión anterior conserva su costo y no cubre la demanda corregida ────────────
const ctxRecepcion = async () => (await owner.query(`SELECT oc.id AS context_id,cp.customer_id FROM order_contexts oc
  JOIN customer_profiles cp ON cp.laboratory_id=oc.laboratory_id
  WHERE oc.laboratory_id=$1 AND oc.user_id=$2 AND oc.kind='lab_staff' AND oc.capture_duty='reception' AND oc.customer_id IS NULL AND cp.code='CLN-001'`, [lab, S.recepcion.user])).rows[0];
async function corregirCantidad(orderId, workId, quantity) {
  let d = (await http.get(S.coordinador, `/api/v1/tablero/ordenes/${orderId}`)).body;
  let r = await http.post(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/revision`, {expected_revision: d.revision, observations: 'Cantidad por corregir (prueba)'});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const ctx = await ctxRecepcion();
  d = (await http.get(S.coordinador, `/api/v1/tablero/ordenes/${orderId}`)).body;
  const it = (await owner.query(`SELECT i.id,i.category,i.current_version::text AS version,v.unit,v.details_schema_version FROM catalog_items i
    JOIN catalog_item_versions v ON (v.laboratory_id,v.item_id,v.version)=(i.laboratory_id,i.id,i.current_version) WHERE i.laboratory_id=$1 AND v.display_name=$2`,
  [lab, 'Corona de zirconio · EJEMPLO'])).rows[0];
  r = await http.raw(S.recepcion, {method: 'PATCH', url: `/api/v1/orders/${orderId}`, headers: {'idempotency-key': randomUUID(), 'x-order-context': ctx.context_id},
    payload: {contract_version: '2', customer_id: ctx.customer_id, context_id: ctx.context_id, expected_revision: d.revision, reason: 'Corrección de cantidad (prueba)',
      works: [{work_id: workId, category: it.category, catalog_item_id: it.id, catalog_item_version: it.version, quantity, unit: it.unit,
        details_schema_version: it.details_schema_version}], withdrawn_work_ids: []}});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  await procesar(orderId);
}
const satisfecho = async (workId, skuCode = 'SKU-ZIR-DISCO') => (await owner.query('SELECT inventory_satisfied_quantity($1,$2,$3)::numeric(14,4)::text AS q',
  [lab, workId, (await skuDe(skuCode)).id])).rows[0].q;

test('resolver lo asignado como consumido lo registra como consumo de la versión vigente; tras corregir el trabajo conserva su costo sin cubrir la nueva demanda', async () => {
  const lote = await recibirLote('SKU-ZIR-DISCO', '6');
  const {orderId} = await capturarOrden(http, S.recepcion, {variant: 'Corona de zirconio · EJEMPLO', quantity: '1'});
  await procesar(orderId);
  const workId = (await owner.query('SELECT id FROM works WHERE laboratory_id=$1 AND order_id=$2', [lab, orderId])).rows[0].id;
  const o = {orderId, workId};
  const entrega = await surtir(o, 'SKU-ZIR-DISCO', lote, '1');
  const k = await custodia(entrega);
  // Consumido de lo asignado: exige permiso de surtir; queda como consumo registrado (sin movimiento de almacén) de la versión 1.
  const cuerpo = {expected_revision: k.revision, origen: 'asignado', lines: [{kind: 'consumido', quantity: '1', note: 'Se usó en la prueba de color (prueba)'}]};
  assert.equal((await http.post(S.recepcion, `/api/v1/inventario/material-entregado/${entrega}/resolucion`, cuerpo)).status, 403);
  const r = await http.post(S.almacen, `/api/v1/inventario/material-entregado/${entrega}/resolucion`, cuerpo);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual([r.body.custody.assigned, r.body.custody.consumed], ['0.0000', '1.0000']);
  const co = (await owner.query(`SELECT movement_id,delivery_movement_id,work_revision::text AS v,quantity::text AS q FROM inventory_consumptions
    WHERE laboratory_id=$1 AND work_id=$2`, [lab, workId])).rows;
  assert.deepEqual(co, [{movement_id: null, delivery_movement_id: entrega, v: '1', q: '1.0000'}]);
  assert.equal(await satisfecho(workId), '1.0000');
  assert.deepEqual(await cargos(o), ['consumo_custodia 1.0000']);
  // Corregir la cantidad (1 → 2 coronas) congela una demanda nueva (versión 2): lo consumido en la 1 conserva su costo y no la cubre.
  await corregirCantidad(orderId, workId, '2');
  assert.equal((await owner.query('SELECT work_revision::text AS v FROM works WHERE laboratory_id=$1 AND id=$2', [lab, workId])).rows[0].v, '2');
  assert.equal(await satisfecho(workId), '0.0000', 'el consumo de la versión 1 no cubre la versión 2');
  assert.deepEqual(await cargos(o), ['consumo_custodia 1.0000'], 'su costo sigue cargado al trabajo');
  assert.deepEqual((await reservas(o, 'SKU-ZIR-DISCO')).map(x => [x.status, x.quantity]), [['surtida', '1.0000'], ['reservada', '2.0000']],
    'la versión 2 reserva sus dos discos por la vía normal');
  // Inutilizar exige consumo de la versión vigente.
  const sku = await skuDe('SKU-ZIR-DISCO');
  assert.equal((await http.post(S.calidad, `/api/v1/inventario/trabajos/${workId}/inutilizacion`, {sku_id: sku.id, quantity: '1', reason: 'x'})).body.code, 'INUTILIZACION_EXCEDE');
});

// ── Restricciones vigentes del lote: la evaluación no las omite y lo retenido o vencido no se consume ────────────────────
test('restricciones del lote: lo entregado de un lote retenido o vencido no se consume; Calidad no lo declara apto (sí no apto); sin caducidad = información insuficiente', async () => {
  const lote = await recibirLote('SKU-ZIR-DISCO', '6');
  const o = await ordenEnProduccion('2');
  const entrega = await surtir(o, 'SKU-ZIR-DISCO', lote, '2');
  // Bloqueo de todo el laboratorio después de la entrega.
  let r = await http.post(S.almacen, '/api/v1/inventario/retenciones', {lot_id: lote, warehouse_id: null, kind: 'bloqueo', reason: 'Sospecha de defecto del lote (prueba)'});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const hold = r.body.hold_id;
  r = await consumir(S.tecnico, o, lote, '1');
  assert.deepEqual([r.status, r.body.code], [409, 'LOTE_RETENIDO']);
  const fila = (await http.get(S.calidad, '/api/v1/inventario/material-entregado?estado=en_custodia')).body.deliveries.find(x => x.delivery_movement_id === entrega);
  assert.deepEqual(fila.restrictions.map(x => x.code), ['LOTE_RETENIDO']);
  // Resolver lo asignado como consumido tampoco lo omite.
  let k = await custodia(entrega);
  r = await http.post(S.almacen, `/api/v1/inventario/material-entregado/${entrega}/resolucion`, {expected_revision: k.revision, origen: 'asignado',
    lines: [{kind: 'consumido', quantity: '1'}]});
  assert.deepEqual([r.status, r.body.code], [409, 'LOTE_RETENIDO']);
  // Calidad sí puede declararlo no apto (dirección restrictiva): el trabajo conserva su necesidad.
  r = await http.post(S.calidad, `/api/v1/inventario/material-entregado/${entrega}/evaluacion`, {expected_revision: k.revision, origen: 'asignado', result: 'no_apto',
    measurement: {quantity: '1', unit: 'disco', method: 'conteo'}, justification: 'Lote bloqueado: se sustituye (prueba)'});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.additional_reservation.additional, '1.0000');
  // Liberada la retención, lo asignado restante se consume.
  r = await http.post(S.almacen, `/api/v1/inventario/retenciones/${hold}/liberacion`, {reason: 'Lote revisado sin defecto (prueba)'});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  // Vencido a la fecha del laboratorio: no se consume.
  await owner.query('UPDATE stock_lots SET expires_at=$3::date WHERE laboratory_id=$1 AND id=$2', [lab, lote, await hoyMas(-1)]);
  r = await consumir(S.tecnico, o, lote, '1');
  assert.deepEqual([r.status, r.body.code], [409, 'LOTE_VENCIDO']);
  await owner.query('UPDATE stock_lots SET expires_at=$3::date WHERE laboratory_id=$1 AND id=$2', [lab, lote, await hoyMas(400)]);
  r = await consumir(S.tecnico, o, lote, '1');
  assert.equal(r.status, 201, JSON.stringify(r.body));

  // Material por evaluar tras una corrección (2 → 1 coronas): sin fecha de caducidad registrada falta información indispensable.
  const lote2 = await recibirLote('SKU-ZIR-DISCO', '6');
  const {orderId} = await capturarOrden(http, S.recepcion, {variant: 'Corona de zirconio · EJEMPLO', quantity: '2'});
  await procesar(orderId);
  const workId = (await owner.query('SELECT id FROM works WHERE laboratory_id=$1 AND order_id=$2', [lab, orderId])).rows[0].id;
  const entrega2 = await surtir({orderId, workId}, 'SKU-ZIR-DISCO', lote2, '2');
  await corregirCantidad(orderId, workId, '1');
  await owner.query('UPDATE stock_lots SET expires_at=NULL WHERE laboratory_id=$1 AND id=$2', [lab, lote2]);
  k = await custodia(entrega2);
  assert.deepEqual([k.pending, k.assigned], ['2.0000', '0.0000']);
  const apto = {expected_revision: k.revision, result: 'apto', measurement: {quantity: '1', unit: 'disco', method: 'conteo'}, justification: 'Sin daño visible (prueba)'};
  r = await http.post(S.calidad, `/api/v1/inventario/material-entregado/${entrega2}/evaluacion`, apto);
  assert.deepEqual([r.status, r.body.code], [409, 'INFORMACION_INSUFICIENTE'], 'sin criterio la evaluación es manual, pero no suple la caducidad');
  assert.equal((await custodia(entrega2)).pending, '2.0000', 'sigue retenido');
  await owner.query('UPDATE stock_lots SET expires_at=$3::date WHERE laboratory_id=$1 AND id=$2', [lab, lote2, await hoyMas(400)]);
  r = await http.post(S.calidad, `/api/v1/inventario/material-entregado/${entrega2}/evaluacion`, apto);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.manual, true);
});

test('procedencia de costos: clasifica la base congelada de cada movimiento sin recalcularla; lo desconocido no suma; sin permiso de costos se niega', async () => {
  assert.equal((await http.get(S.tecnico, '/api/v1/inventario/costos/procedencia')).status, 403);
  const r = await http.get(S.admin, '/api/v1/inventario/costos/procedencia');
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const clases = new Set(['documento', 'referencia', 'derivado', 'heredado', 'desconocido']);
  assert.ok(r.body.classes.length > 0 && r.body.classes.every(c => clases.has(c.clase)), JSON.stringify(r.body.classes));
  const n = (await owner.query('SELECT count(*)::int AS n FROM inventory_movement_cost_snapshots WHERE laboratory_id=$1', [lab])).rows[0].n;
  assert.equal(r.body.classes.reduce((s, c) => s + c.movimientos, 0), n, 'cada movimiento con costo congelado se clasifica una vez');
  const desc = r.body.classes.find(c => c.clase === 'desconocido');
  if (desc) assert.equal(desc.valor_movido, null, 'lo desconocido no se valora como cero');
  // Cambiar el costo de referencia después no altera la base congelada de un movimiento anterior.
  const lote = await recibirLote('SKU-ZIR-DISCO', '2');
  const mov = (await owner.query("SELECT id FROM stock_movements WHERE laboratory_id=$1 AND lot_id=$2 AND movement_type='recepcion'", [lab, lote])).rows[0].id;
  const antes = (await owner.query('SELECT cost_estandar::text,cost_promedio::text,cost_lote::text FROM inventory_movement_cost_snapshots WHERE laboratory_id=$1 AND movement_id=$2',
    [lab, mov])).rows[0];
  const sku = await skuDe('SKU-ZIR-DISCO');
  const ref = (await owner.query('SELECT reference_cost::text AS c FROM inventory_sku_profiles WHERE laboratory_id=$1 AND sku_id=$2', [lab, sku.id])).rows[0].c;
  await owner.query('UPDATE inventory_sku_profiles SET reference_cost=coalesce(reference_cost,0)+100,revision=revision+1 WHERE laboratory_id=$1 AND sku_id=$2', [lab, sku.id]);
  try {
    const despues = (await owner.query('SELECT cost_estandar::text,cost_promedio::text,cost_lote::text FROM inventory_movement_cost_snapshots WHERE laboratory_id=$1 AND movement_id=$2',
      [lab, mov])).rows[0];
    assert.deepEqual(despues, antes);
  } finally {
    await owner.query('UPDATE inventory_sku_profiles SET reference_cost=$3,revision=revision+1 WHERE laboratory_id=$1 AND sku_id=$2', [lab, sku.id, ref]);
  }
});
