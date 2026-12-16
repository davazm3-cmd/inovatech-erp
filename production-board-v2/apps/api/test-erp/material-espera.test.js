import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner, sesion, nuevaApp, cliente, capturarOrden, config, ALMACEN_PRINCIPAL} from './helpers.js';
import {createDispatcher} from '../src/dispatcher.js';
import {auditarInventario} from '../src/dominio/consistencia-inventario.js';
import {poolRuntime} from '../src/conexiones.js';
import {retenerPorMaterial} from '../src/dominio/espera-material.js';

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
let seq = 0, nOrden = 0;
// Cada orden pide tres veces más que la anterior: lo recibido por las pruebas previas (2×) nunca cubre la demanda siguiente.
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
async function aprobar(orderId, {incorporar = true, priority = 'normal'} = {}) {
  const d = (await http.get(S.coordinador, `/api/v1/tablero/ordenes/${orderId}`)).body;
  const q = (await http.get(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/cotizacion`)).body;
  return http.post(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/aprobacion`, {expected_revision: d.revision, priority,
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
async function ordenSinMaterial(variant, quantity = String(100 * 3 ** ++nOrden)) {
  const {orderId} = await capturarOrden(http, S.recepcion, {variant, quantity, patient: paciente('Paciente ME')});
  await procesar(orderId);
  const r = await aprobar(orderId);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return orderId;
}
const eventosEspera = async unitId => (await owner.query("SELECT e.type,e.cause,e.note,u.system_kind FROM production_unit_events e LEFT JOIN users u ON (u.laboratory_id,u.id)=(e.laboratory_id,e.actor_id) WHERE e.laboratory_id=$1 AND e.unit_id=$2 AND e.type LIKE 'espera%' ORDER BY e.seq", [lab, unitId])).rows;

test('aprobar e incorporar con material insuficiente procede: reserva «faltante» y unidades en espera «Falta de material» a nombre del sistema', async () => {
  const orderId = await ordenSinMaterial(ZIRCONIO);
  const rs = await reservasDe(orderId);
  // El disco de zirconio no alcanza; lo demás (colorante) lo cubre la existencia de la semilla.
  assert.deepEqual(rs.map(r => [r.code, r.status]), [['SKU-COLORANTE', 'reservada'], ['SKU-ZIR-DISCO', 'faltante']], JSON.stringify(rs));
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

const skuDe = async code => (await owner.query('SELECT id FROM skus WHERE laboratory_id=$1 AND code=$2', [lab, code])).rows[0].id;
async function conTx(fn) {
  const c = await owner.connect();
  try {
    await c.query('BEGIN');
    const r = await fn(c);
    await c.query('COMMIT');
    return r;
  } catch (e) {await c.query('ROLLBACK'); throw e;} finally {c.release();}
}
const liberarAMano = async (u, nota = 'A mano (prueba)') => {
  const rev = (await unidadesDe((await owner.query('SELECT order_id FROM production_units WHERE id=$1', [u.id])).rows[0].order_id)).find(x => x.id === u.id).revision;
  return http.post(S.coordinador, `/api/v1/produccion/unidades/${u.id}/liberar-espera`, {expected_revision: rev, nota});
};

test('solo se libera lo que retuvo el sistema: una espera manual con el mismo motivo se queda', async () => {
  const orderId = await ordenSinMaterial(CARILLA);
  const [u] = await unidadesDe(orderId);
  let r = await liberarAMano(u);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const rev = (await unidadesDe(orderId))[0].revision;
  r = await http.post(S.coordinador, `/api/v1/produccion/unidades/${u.id}/espera`, {expected_revision: rev, motivo: MOTIVO});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  for (const x of await reservasDe(orderId)) await recibir(x.sku_id, (Number(x.quantity) * 2).toFixed(4));
  assert.ok((await reservasDe(orderId)).every(x => x.status === 'reservada'));
  const [d] = await unidadesDe(orderId);
  assert.ok(d.on_hold_at, 'la espera manual no se libera sola');
  assert.equal(d.system_kind, null);
});

test('una liberación manual de la retención por material no se vuelve a retener', async () => {
  const orderId = await ordenSinMaterial(GUARDA);
  const [u] = await unidadesDe(orderId);
  assert.equal((await liberarAMano(u)).status, 200);
  assert.equal(await conTx(c => retenerPorMaterial(c, config, {orderId})), 0);
  assert.equal((await unidadesDe(orderId))[0].on_hold_at, null);
});

test('retiene solo las unidades de los trabajos a los que les falta material', async () => {
  const orderId = await ordenSinMaterial(ZIRCONIO);
  const [u] = await unidadesDe(orderId);
  assert.ok(u.on_hold_at);
  const workId = (await owner.query('SELECT work_id FROM production_units WHERE id=$1', [u.id])).rows[0].work_id;
  // Si las reservas de ese trabajo dejan de faltar (aquí: se cancelan), la unidad ya no se retiene de nuevo.
  assert.equal((await liberarAMano(u)).status, 200);
  await owner.query("UPDATE stock_reservations SET status='cancelada' WHERE laboratory_id=$1 AND work_id=$2", [lab, workId]);
  assert.equal(await conTx(c => retenerPorMaterial(c, config, {orderId})), 0);
});

test('una entrada de otro artículo o de otro almacén no toca las reservas ajenas', async () => {
  const orderId = await ordenSinMaterial(CARILLA);
  const rs = await reservasDe(orderId);
  const ajeno = await skuDe('SKU-TORNILLO');
  assert.ok(!rs.some(x => x.sku_id === ajeno));
  await recibir(ajeno, '5000');
  assert.ok((await reservasDe(orderId)).every(x => x.status === 'faltante'));
  assert.ok((await unidadesDe(orderId)).every(u => u.on_hold_at));
  // Mismo artículo, otro almacén: no cubre la reserva del almacén principal.
  const otro = (await owner.query(`SELECT w.id FROM warehouses w LEFT JOIN inventory_warehouse_profiles p ON (p.laboratory_id,p.warehouse_id)=(w.laboratory_id,w.id)
    WHERE w.laboratory_id=$1 AND w.id<>$2 AND w.active AND coalesce(p.kind,'') NOT IN ('cuarentena') ORDER BY w.code LIMIT 1`, [lab, PRINCIPAL])).rows[0];
  if (otro) {
    const r = await http.post(S.almacen, '/api/v1/inventario/recepciones', {contract_version: '1', warehouse_id: otro.id, reference: `ME-otro ${sufijo}`,
      lines: [{sku_id: rs[0].sku_id, new_lot: {code: `MEO-${sufijo}-${++seq}`, expires_at: await fechaMas(300)}, quantity: (Number(rs[0].quantity) * 3).toFixed(4)}]});
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.ok((await reservasDe(orderId)).every(x => x.status === 'faltante'), 'otro almacén no cubre');
    assert.ok((await unidadesDe(orderId)).every(u => u.on_hold_at));
  }
});

test('dos recepciones concurrentes del mismo artículo: sin interbloqueo, la reserva se restablece y la unidad se libera una sola vez', async () => {
  const orderId = await ordenSinMaterial(GUARDA);
  const rs = await reservasDe(orderId);
  await Promise.all(rs.flatMap(x => [recibir(x.sku_id, (Number(x.quantity) * 2).toFixed(4)), recibir(x.sku_id, (Number(x.quantity) * 2).toFixed(4))]));
  assert.ok((await reservasDe(orderId)).every(x => x.status === 'reservada'));
  for (const u of await unidadesDe(orderId)) {
    assert.equal(u.on_hold_at, null);
    assert.deepEqual((await eventosEspera(u.id)).map(e => e.type), ['espera_iniciada', 'espera_liberada']);
  }
});

test('una unidad ocupada por otra operación durante la entrada se libera sola con la siguiente entrada', async () => {
  const orderId = await ordenSinMaterial(GUARDA);
  const rs = await reservasDe(orderId);
  const [u] = await unidadesDe(orderId);
  // Otra operación tiene tomada la unidad mientras entra el material: la liberación la omite (SKIP LOCKED).
  const otra = await owner.connect();
  try {
    await otra.query('BEGIN');
    await otra.query('SELECT 1 FROM production_units WHERE id=$1 FOR UPDATE', [u.id]);
    for (const x of rs) await recibir(x.sku_id, (Number(x.quantity) * 2).toFixed(4));
    await otra.query('COMMIT');
  } finally {otra.release();}
  assert.ok((await reservasDe(orderId)).every(x => x.status === 'reservada'), 'la reserva sí se restableció');
  assert.ok((await unidadesDe(orderId))[0].on_hold_at, 'la unidad ocupada se omitió y sigue retenida');
  // Siguiente entrada de cualquiera de sus artículos: ya sin faltantes, barre y libera.
  await recibir(rs[0].sku_id, '1');
  const [libre] = await unidadesDe(orderId);
  assert.equal(libre.on_hold_at, null);
  assert.deepEqual((await eventosEspera(u.id)).map(e => [e.type, e.system_kind]), [['espera_iniciada', 'planificador'], ['espera_liberada', 'planificador']]);
});

test('una unidad ocupada al llegar la reserva asíncrona no tira la reserva: se retiene con la siguiente entrada; sin cuenta del sistema falla claro', async () => {
  const {orderId} = await capturarOrden(http, S.recepcion, {variant: GUARDA, quantity: String(100 * 3 ** ++nOrden), patient: paciente('Paciente ME ocupada')});
  assert.equal((await aprobar(orderId)).status, 200);
  const [u] = await unidadesDe(orderId);
  const otra = await owner.connect();
  try {
    await otra.query('BEGIN');
    await otra.query('SELECT 1 FROM production_units WHERE id=$1 FOR UPDATE', [u.id]);
    await procesar(orderId); // el consumidor crea las reservas y omite la unidad ocupada, sin error ni cuarentena
    await otra.query('COMMIT');
  } finally {otra.release();}
  const rs = await reservasDe(orderId);
  assert.ok(rs.some(x => x.status === 'faltante'), 'la reserva se creó');
  assert.equal((await unidadesDe(orderId))[0].on_hold_at, null, 'la unidad ocupada quedó sin retener');
  // Sin la cuenta del sistema no se atribuye a una persona: error claro (las guardas de la 078 impiden quitar la cuenta de una base
  // real, así que se simula con un cliente que no la encuentra).
  const sinCuenta = {query: async sql => {
    if (/FROM stock_reservations WHERE/.test(sql) && /LIMIT 1/.test(sql)) return {rowCount: 1, rows: [{}]};
    if (/count\(\*\)/.test(sql)) return {rows: [{n: 1}]};
    if (/FROM production_units/.test(sql)) return {rows: [{id: u.id, code: u.code, work_id: null, order_id: orderId, node_ordinal: 1, station_id: null}]};
    if (/system_kind/.test(sql)) return {rows: []};
    throw new Error(`consulta inesperada: ${sql.slice(0, 60)}`);
  }};
  await assert.rejects(retenerPorMaterial(sinCuenta, config, {orderId}), e => e.code === 'USUARIO_SISTEMA_AUSENTE');
  assert.equal((await unidadesDe(orderId))[0].on_hold_at, null);
  // Siguiente entrada (aunque no cubra): la retiene.
  const faltante = rs.find(x => x.status === 'faltante');
  await recibir(faltante.sku_id, '1');
  const [ahora] = await unidadesDe(orderId);
  assert.ok(ahora.on_hold_at);
  assert.deepEqual([ahora.hold_reason, ahora.system_kind], [MOTIVO, 'planificador']);
});

test('prioridad Alta: cuando llega el material, las reservas de las órdenes Alta se restablecen primero aunque se aprobaran después', async () => {
  const q = String(100 * 3 ** ++nOrden);
  const normal = (await capturarOrden(http, S.recepcion, {variant: GUARDA, quantity: q, patient: paciente('Paciente ME normal')})).orderId;
  const alta = (await capturarOrden(http, S.recepcion, {variant: GUARDA, quantity: q, patient: paciente('Paciente ME alta')})).orderId;
  for (const o of [normal, alta]) await procesar(o);
  assert.equal((await aprobar(normal)).status, 200);
  assert.equal((await aprobar(alta, {priority: 'alta'})).status, 200);
  const rn = (await reservasDe(normal)).find(x => x.status === 'faltante'), ra = (await reservasDe(alta)).find(x => x.status === 'faltante');
  assert.ok(rn && ra && rn.sku_id === ra.sku_id, 'dos faltantes de la misma clave');
  // Entra material de a poco: solo alcanza para una de las dos, y es la Alta.
  for (let i = 0; i < 12 && (await reservasDe(alta)).find(x => x.id === ra.id).status !== 'reservada'; i++) await recibir(ra.sku_id, (Number(ra.quantity) / 4).toFixed(4));
  assert.equal((await reservasDe(alta)).find(x => x.id === ra.id).status, 'reservada');
  assert.equal((await reservasDe(normal)).find(x => x.id === rn.id).status, 'faltante', 'la normal, aprobada antes, espera a la Alta');
  assert.ok((await unidadesDe(alta)).every(u => u.on_hold_at === null));
  assert.ok((await unidadesDe(normal)).every(u => u.on_hold_at));
});

test('liberación manual: el mismo faltante no se retiene de nuevo; un faltante nuevo después de la liberación sí', async () => {
  const orderId = await ordenSinMaterial(GUARDA);
  const [u] = await unidadesDe(orderId);
  assert.equal((await liberarAMano(u)).status, 200);
  const f = (await reservasDe(orderId)).find(x => x.status === 'faltante');
  // Entra material que no cubre: la unidad sigue libre (es el mismo faltante).
  await recibir(f.sku_id, '1');
  assert.equal((await unidadesDe(orderId))[0].on_hold_at, null);
  assert.equal(await conTx(c => retenerPorMaterial(c, config, {orderId})), 0);
  // Aparece un faltante nuevo (otro artículo) para el mismo trabajo, después de la liberación: se vuelve a retener.
  const workId = (await owner.query('SELECT work_id FROM production_units WHERE id=$1', [u.id])).rows[0].work_id;
  const tornillo = await skuDe('SKU-TORNILLO');
  const base = (await owner.query('SELECT source_event_id,warehouse_id,unit FROM stock_reservations WHERE laboratory_id=$1 AND id=$2', [lab, f.id])).rows[0];
  await owner.query(`INSERT INTO stock_reservations(laboratory_id,id,order_id,work_id,sku_id,warehouse_id,quantity,unit,status,source_event_id)
    VALUES($1,$2,$3,$4,$5,$6,7,$7,'faltante',$8)`, [lab, randomUUID(), orderId, workId, tornillo, base.warehouse_id, (await owner.query('SELECT unit FROM skus WHERE laboratory_id=$1 AND id=$2', [lab, tornillo])).rows[0].unit, base.source_event_id]);
  assert.equal(await conTx(c => retenerPorMaterial(c, config, {orderId})), 1);
  const [de] = await unidadesDe(orderId);
  assert.deepEqual([de.hold_reason, de.system_kind], [MOTIVO, 'planificador']);
});

test('auditoría 2026-12-15: cancelar el último faltante o protegerlo a mano también libera lo detenido por «Falta de material»', async () => {
  const cancelar = id => http.post(S.almacen, `/api/v1/inventario/reservas/${id}/cancelacion`, {reason: 'Ya no se usa (prueba)'});
  // Sin faltantes de las pruebas anteriores: son más antiguos y tomarían primero lo que entre.
  for (const r of (await owner.query("SELECT id FROM stock_reservations WHERE laboratory_id=$1 AND status='faltante'", [lab])).rows) assert.equal((await cancelar(r.id)).status, 200);
  const a = await ordenSinMaterial(ZIRCONIO, '30000'), b = await ordenSinMaterial(ZIRCONIO, '90000');
  const disco = async o => (await reservasDe(o)).find(r => r.code === 'SKU-ZIR-DISCO');
  const ra = await disco(a), rb = await disco(b);
  // Los demás materiales de las dos sí llegan; solo falta el disco.
  for (const r of [...await reservasDe(a), ...await reservasDe(b)]) if (r.code !== 'SKU-ZIR-DISCO' && r.status === 'faltante') await recibir(r.sku_id, r.quantity);
  // Entra lo que pide la segunda: la primera (más antigua) toma su parte y a la segunda ya no le alcanza.
  await recibir(rb.sku_id, rb.quantity);
  assert.deepEqual([(await reservasDe(a)).find(r => r.id === ra.id).status, (await reservasDe(b)).find(r => r.id === rb.id).status], ['reservada', 'faltante']);
  assert.equal((await cancelar(ra.id)).status, 200);
  assert.ok((await unidadesDe(b)).every(u => u.on_hold_at), 'sigue detenida hasta protegerla');
  const p = await http.post(S.almacen, '/api/v1/inventario/reservas/proteccion', {sku_id: rb.sku_id, warehouse_id: PRINCIPAL});
  assert.equal(p.status, 200, JSON.stringify(p.body));
  assert.ok(p.body.reservations.includes(rb.id), JSON.stringify(p.body));
  assert.ok((await unidadesDe(b)).every(u => !u.on_hold_at), 'protegida, vuelve a producción');
  const c = await ordenSinMaterial(ZIRCONIO, '90000');
  for (const r of (await reservasDe(c)).filter(x => x.status === 'faltante')) {
    assert.ok((await unidadesDe(c)).every(u => u.on_hold_at));
    assert.equal((await cancelar(r.id)).status, 200);
  }
  assert.ok((await unidadesDe(c)).every(u => !u.on_hold_at), 'sin faltantes, vuelve a producción');
});
