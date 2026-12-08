import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner, sesion, nuevaApp, cliente, capturarOrden, config, ALMACEN_PRINCIPAL} from './helpers.js';
import {createDispatcher} from '../src/dispatcher.js';
import {auditarInventario} from '../src/dominio/consistencia-inventario.js';
import {poolRuntime} from '../src/conexiones.js';

// David (2026-12-07; migración 259): «Quítalo, el sistema internamente debe validar que exista el material y aun si no hay deja
// guardar la orden pero la detiene en producción por falta de material». Se liberan solos al llegar el material.
//  · Aprobar e incorporar nunca fallan por material (ni por artículo inactivo): la reserva queda «faltante».
//  · Las unidades de la orden quedan en espera con el motivo «Falta de material», a nombre del sistema.
//  · Una entrada que cubre lo que faltaba pasa la reserva a «reservada» (FIFO) y libera las unidades; una insuficiente no; una
//    espera con otro motivo no se toca.
let app, http, runtime;
const S = {};
const lab = config.labId;
const PRINCIPAL = ALMACEN_PRINCIPAL;
const sufijo = randomUUID().slice(0, 6).toUpperCase();
let seq = 0;
const ZIRCONIO = 'Corona de zirconio · EJEMPLO', CARILLA = 'Carilla de porcelana · EJEMPLO', GUARDA = 'Prótesis parcial acrílica · EJEMPLO';
const MOTIVO = 'Falta de material';

before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  runtime = poolRuntime(config);
  for (const u of ['recepcion', 'coordinador', 'almacen', 'admin']) S[u] = await sesion(u);
});
after(async () => {await app.close(); await runtime.end(); await owner.end();});

const paciente = p => `${p} ${sufijo}-${++seq} · SINTÉTICO`;
const fechaMas = async d => (await owner.query("SELECT ((clock_timestamp() AT TIME ZONE 'America/Mexico_City')::date+$1::int)::text AS d", [d])).rows[0].d;
async function procesar(orderId) {
  const ids = (await owner.query("SELECT id FROM business_events WHERE laboratory_id=$1 AND order_id=$2 AND published_at IS NULL AND type='orden_enviada'", [lab, orderId])).rows.map(r => r.id);
  if (!ids.length) return;
  const errores = [];
  await createDispatcher(runtime, config, {eventIds: ids, batch: ids.length + 1, onError: e => errores.push(e)}).tick();
  assert.deepEqual(errores.map(e => e.message), []);
}
async function aprobar(orderId, {incorporar = true} = {}) {
  const d = (await http.get(S.coordinador, `/api/v1/tablero/ordenes/${orderId}`)).body;
  const q = (await http.get(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/cotizacion`)).body;
  return http.post(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/aprobacion`, {expected_revision: d.revision, priority: 'normal',
    committed_due_date: q.suggested_committed_due_date, incorporar});
}
const reservasDe = async orderId => (await owner.query(`SELECT r.id,s.id AS sku_id,s.code,r.status,r.quantity::text AS quantity FROM stock_reservations r
  JOIN skus s ON (s.laboratory_id,s.id)=(r.laboratory_id,r.sku_id) WHERE r.laboratory_id=$1 AND r.order_id=$2 ORDER BY s.code`, [lab, orderId])).rows;
const unidadesDe = async orderId => (await owner.query(`SELECT pu.id,pu.code,pu.revision::text AS revision,pu.on_hold_at,pu.hold_reason,u.system_kind
  FROM production_units pu LEFT JOIN users u ON (u.laboratory_id,u.id)=(pu.laboratory_id,pu.on_hold_by) WHERE pu.laboratory_id=$1 AND pu.order_id=$2 ORDER BY pu.code`, [lab, orderId])).rows;
async function recibir(skuId, quantity) {
  const r = await http.post(S.almacen, '/api/v1/inventario/recepciones', {contract_version: '1', warehouse_id: PRINCIPAL, reference: `ME ${sufijo}`,
    lines: [{sku_id: skuId, new_lot: {code: `ME-${sufijo}-${++seq}`, expires_at: await fechaMas(300)}, quantity}]});
  assert.equal(r.status, 201, JSON.stringify(r.body));
}
// Orden aprobada y en producción sin material en existencia: cada demanda queda «faltante».
async function ordenSinMaterial(variant) {
  const {orderId} = await capturarOrden(http, S.recepcion, {variant, quantity: '900', patient: paciente('Paciente ME')});
  await procesar(orderId);
  const r = await aprobar(orderId);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return orderId;
}
const eventosEspera = async unitId => (await owner.query("SELECT e.type,e.cause,e.note,u.system_kind FROM production_unit_events e LEFT JOIN users u ON (u.laboratory_id,u.id)=(e.laboratory_id,e.actor_id) WHERE e.laboratory_id=$1 AND e.unit_id=$2 AND e.type LIKE 'espera%' ORDER BY e.seq", [lab, unitId])).rows;

test('aprobar e incorporar con material insuficiente procede: reserva «faltante» y unidades en espera «Falta de material» a nombre del sistema', async () => {
  const orderId = await ordenSinMaterial(ZIRCONIO);
  const rs = await reservasDe(orderId);
  assert.ok(rs.length > 0 && rs.every(r => r.status === 'faltante'), JSON.stringify(rs));
  const us = await unidadesDe(orderId);
  assert.ok(us.length > 0);
  for (const u of us) {
    assert.ok(u.on_hold_at, `${u.code} debe esperar`);
    assert.deepEqual([u.hold_reason, u.system_kind], [MOTIVO, 'planificador']);
    assert.deepEqual((await eventosEspera(u.id)).map(e => [e.type, e.cause, e.system_kind]), [['espera_iniciada', MOTIVO, 'planificador']]);
  }
  // En producción la unidad en espera no avanza.
  const r = await http.post(S.coordinador, `/api/v1/produccion/unidades/${us[0].id}/inicio`, {expected_revision: us[0].revision});
  assert.equal(r.body.code, 'UNIDAD_EN_ESPERA', JSON.stringify(r.body));
  assert.equal((await owner.query("SELECT count(*)::int AS n FROM audit_entries WHERE laboratory_id=$1 AND entity_id=$2 AND action='orden_retenida_por_material'", [lab, orderId])).rows[0].n, 1);
});

test('una entrada insuficiente no libera; la que cubre todo pasa las reservas a «reservada» y libera las unidades sola', async () => {
  const orderId = await ordenSinMaterial(CARILLA);
  const rs = await reservasDe(orderId);
  assert.ok(rs.length > 0 && rs.every(r => r.status === 'faltante'));
  const [primera, ...otras] = rs;
  // Insuficiente: menos de lo que pide la primera reserva.
  await recibir(primera.sku_id, (Number(primera.quantity) / 2).toFixed(4));
  assert.ok((await reservasDe(orderId)).every(r => r.status === 'faltante'), 'la entrada insuficiente no cambia nada');
  assert.ok((await unidadesDe(orderId)).every(u => u.on_hold_at && u.hold_reason === MOTIVO));
  // Completa la primera: queda reservada, pero a la orden aún le falta lo demás.
  await recibir(primera.sku_id, (Number(primera.quantity) * 2).toFixed(4));
  let ahora = await reservasDe(orderId);
  assert.equal(ahora.find(r => r.id === primera.id).status, 'reservada');
  if (otras.length) assert.ok((await unidadesDe(orderId)).every(u => u.on_hold_at), 'con una reserva aún faltante no se libera');
  for (const o of otras) await recibir(o.sku_id, (Number(o.quantity) * 2).toFixed(4));
  ahora = await reservasDe(orderId);
  assert.ok(ahora.every(r => r.status === 'reservada'), JSON.stringify(ahora));
  for (const u of await unidadesDe(orderId)) {
    assert.equal(u.on_hold_at, null, `${u.code} debe quedar libre`);
    assert.deepEqual((await eventosEspera(u.id)).map(e => [e.type, e.cause, e.system_kind]), [['espera_iniciada', MOTIVO, 'planificador'], ['espera_liberada', MOTIVO, 'planificador']]);
  }
  const acciones = (await owner.query(`SELECT count(*)::int AS n FROM inventory_reservation_actions a JOIN stock_reservations r ON (r.laboratory_id,r.id)=(a.laboratory_id,a.reservation_id)
    WHERE a.laboratory_id=$1 AND r.order_id=$2 AND a.action='protegida'`, [lab, orderId])).rows[0].n;
  assert.equal(acciones, rs.length, 'cada reserva restablecida deja su acción');
  const cx = await owner.connect();
  try {
    const auditoria = await auditarInventario(cx, config);
    assert.deepEqual(auditoria.checks.filter(x => x.level === 'error' && x.failures).map(x => x.code), []);
  } finally {cx.release();}
});

test('una espera con otro motivo no se libera al llegar el material', async () => {
  const orderId = await ordenSinMaterial(GUARDA);
  const [u] = await unidadesDe(orderId);
  let r = await http.post(S.coordinador, `/api/v1/produccion/unidades/${u.id}/liberar-espera`, {expected_revision: u.revision});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await http.post(S.coordinador, `/api/v1/produccion/unidades/${u.id}/espera`, {expected_revision: r.body.revision ?? (await unidadesDe(orderId))[0].revision, motivo: 'Espera del color del dentista'});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  for (const x of await reservasDe(orderId)) await recibir(x.sku_id, (Number(x.quantity) * 2).toFixed(4));
  assert.ok((await reservasDe(orderId)).every(x => x.status === 'reservada'), 'la reserva sí se restablece');
  const [despues] = await unidadesDe(orderId);
  assert.deepEqual([despues.on_hold_at !== null, despues.hold_reason], [true, 'Espera del color del dentista']);
});

test('con material suficiente no hay retención', async () => {
  const {orderId} = await capturarOrden(http, S.recepcion, {variant: ZIRCONIO, quantity: '1', patient: paciente('Paciente ME suficiente')});
  await procesar(orderId);
  const demanda = (await owner.query(`SELECT DISTINCT d.sku_id FROM business_events e CROSS JOIN LATERAL jsonb_array_elements(e.content->'demand') w
    CROSS JOIN LATERAL jsonb_array_elements(w->'lines') l CROSS JOIN LATERAL (SELECT (l->>'sku_id')::uuid AS sku_id) d WHERE e.laboratory_id=$1 AND e.order_id=$2 AND e.type='orden_enviada'`, [lab, orderId])).rows;
  for (const d of demanda) await recibir(d.sku_id, '1000');
  const r = await aprobar(orderId);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.ok((await reservasDe(orderId)).every(x => x.status === 'reservada'));
  const us = await unidadesDe(orderId);
  assert.ok(us.length > 0 && us.every(u => u.on_hold_at === null));
});

test('un artículo inactivo no bloquea aprobar: la reserva queda «faltante» y el trabajo espera', async () => {
  const {orderId} = await capturarOrden(http, S.recepcion, {variant: ZIRCONIO, quantity: '1', patient: paciente('Paciente ME inactivo')});
  await procesar(orderId);
  const skuId = (await owner.query(`SELECT (l->>'sku_id')::uuid AS id FROM business_events e CROSS JOIN LATERAL jsonb_array_elements(e.content->'demand') w
    CROSS JOIN LATERAL jsonb_array_elements(w->'lines') l WHERE e.laboratory_id=$1 AND e.order_id=$2 AND e.type='orden_enviada' LIMIT 1`, [lab, orderId])).rows[0].id;
  await recibir(skuId, '1000');
  await owner.query('UPDATE skus SET active=false WHERE laboratory_id=$1 AND id=$2', [lab, skuId]);
  try {
    const r = await aprobar(orderId);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal((await reservasDe(orderId)).find(x => x.sku_id === skuId).status, 'faltante');
    assert.ok((await unidadesDe(orderId)).every(u => u.on_hold_at && u.hold_reason === MOTIVO));
  } finally {
    await owner.query('UPDATE skus SET active=true WHERE laboratory_id=$1 AND id=$2', [lab, skuId]);
  }
});

test('si la reserva llega después de que ya hay unidades (consumidor asíncrono), las unidades también esperan', async () => {
  const {orderId} = await capturarOrden(http, S.recepcion, {variant: GUARDA, quantity: '90000', patient: paciente('Paciente ME asíncrono')});
  const r = await aprobar(orderId);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(await reservasDe(orderId), [], 'Inventarios aún no procesa la demanda');
  assert.ok((await unidadesDe(orderId)).every(u => u.on_hold_at === null), 'sin reserva faltante aún no hay retención');
  await procesar(orderId);
  const rs = await reservasDe(orderId);
  assert.ok(rs.length > 0 && rs.some(x => x.status === 'faltante'), JSON.stringify(rs));
  const us = await unidadesDe(orderId);
  assert.ok(us.length > 0 && us.every(u => u.on_hold_at && u.hold_reason === MOTIVO && u.system_kind === 'planificador'));
});
