import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner, sesion, nuevaApp, cliente, capturarOrden, config, ALMACEN_PRINCIPAL} from './helpers.js';
import {createDispatcher} from '../src/dispatcher.js';
import {auditarInventario} from '../src/dominio/consistencia-inventario.js';
import {operacion, sid, FINANZAS_ID} from '../src/semillas/_util.js';
import {poolRuntime} from '../src/conexiones.js';
import {diasHabilesAtrasoCaptura, validarCalendarioCaptura} from '../../../shared/captura-fechas.mjs';

// Bloque 3 de la fase 17 (decisiones de David del 2026-10-04; migración 048), sobre PostgreSQL real con los comandos reales:
//  · D1: la reserva nace al aprobar la orden; antes, su demanda queda congelada y visible sin comprometer existencia.
//  · D2 (a): Coordinación cancela una orden sin unidades de producción: libera sus reservas, deja por resolver lo entregado y
//    avisa en el momento a Almacén (y a Finanzas si hay cargo). Nada se libera solo.
//  · D2 (b): órdenes aprobadas con reservas que llevan los días configurados sin avance: lista y aviso a quien puede cancelar.
//  · D3: si la existencia utilizable ya no cubre lo protegido, las reservas con la fecha compromiso más lejana pasan solas a
//    faltante, con acción registrada y aviso a Almacén.
let app, http, runtime;
const S = {};
const lab = config.labId;
const PRINCIPAL = ALMACEN_PRINCIPAL;
const sufijo = randomUUID().slice(0, 6).toUpperCase();
let seq = 0;
const ZIRCONIO = 'Corona de zirconio · EJEMPLO', CARILLA = 'Carilla de porcelana · EJEMPLO', GUARDA = 'Prótesis parcial acrílica · EJEMPLO';

before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  runtime = poolRuntime(config);
  for (const u of ['recepcion', 'coordinador', 'almacen', 'calidad', 'finanzas', 'admin']) S[u] = await sesion(u);
});
after(async () => {await app.close(); await runtime.end(); await owner.end();});

// ── Utilidades ─────────────────────────────────────────────────────────────────────────────────────────────────────
const paciente = p => `${p} ${sufijo}-${++seq} · SINTÉTICO`;
const skuDe = async code => (await owner.query('SELECT id FROM skus WHERE laboratory_id=$1 AND code=$2', [lab, code])).rows[0].id;
const fechaMas = async d => (await owner.query("SELECT ((clock_timestamp() AT TIME ZONE 'America/Mexico_City')::date+$1::int)::text AS d", [d])).rows[0].d;
async function procesar(orderId) {
  const ids = (await owner.query("SELECT id FROM business_events WHERE laboratory_id=$1 AND order_id=$2 AND published_at IS NULL AND type='orden_enviada'", [lab, orderId])).rows.map(r => r.id);
  if (!ids.length) return;
  const errores = [];
  const s = await createDispatcher(runtime, config, {eventIds: ids, batch: ids.length + 1, onError: e => errores.push(e)}).tick();
  assert.deepEqual(errores.map(e => e.message), []);
  assert.equal(s.published, ids.length, JSON.stringify(s));
}
const detalle = async orderId => (await http.get(S.coordinador, `/api/v1/tablero/ordenes/${orderId}`)).body;
async function aprobar(orderId, {fecha = null, incorporar = false} = {}) {
  const d = await detalle(orderId);
  const q = (await http.get(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/cotizacion`)).body;
  return http.post(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/aprobacion`, {expected_revision: d.revision, priority: 'normal',
    committed_due_date: fecha ?? q.suggested_committed_due_date, incorporar});
}
const cancelar = async (who, orderId, reason = 'El dentista no volvió con el caso (prueba)') => http.post(who, `/api/v1/tablero/ordenes/${orderId}/cancelacion`,
  {expected_revision: (await detalle(orderId)).revision, reason});
const reservasDe = async orderId => (await owner.query(`SELECT r.id,s.code,r.status,r.quantity::text AS quantity,r.source_event_id FROM stock_reservations r
  JOIN skus s ON (s.laboratory_id,s.id)=(r.laboratory_id,r.sku_id) WHERE r.laboratory_id=$1 AND r.order_id=$2 ORDER BY s.code,r.created_at`, [lab, orderId])).rows;
const eventosDe = async orderId => (await owner.query(`SELECT e.id,e.content,d.outcome FROM business_events e
  LEFT JOIN event_deliveries d ON (d.laboratory_id,d.event_id)=(e.laboratory_id,e.id) WHERE e.laboratory_id=$1 AND e.order_id=$2 AND e.type='orden_enviada'
  ORDER BY e.sequence`, [lab, orderId])).rows;
const demandaDe = ev => ev.content.demand.flatMap(w => w.lines.map(l => [l.sku_code, l.quantity])).sort();
const avisos = async (kind, entityId) => (await owner.query(`SELECT title,body,audience_permission FROM notifications WHERE laboratory_id=$1 AND kind=$2 AND entity_id=$3
  ORDER BY created_at`, [lab, kind, entityId])).rows;
async function recibir(code, quantity) {
  const r = await http.post(S.almacen, '/api/v1/inventario/recepciones', {contract_version: '1', warehouse_id: PRINCIPAL, reference: `D3 ${sufijo}`,
    lines: [{sku_id: await skuDe(code), new_lot: {code: `RA-${sufijo}-${++seq}`, expires_at: await fechaMas(300)}, quantity}]});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body.lines[0].lot_id;
}
async function ajuste(scope, payload) {
  const cur = (await http.get(S.admin, `/api/v1/configuracion/ajustes/${scope}`)).body;
  const r = await http.post(S.admin, `/api/v1/configuracion/ajustes/${scope}`, {expected_revision: cur.revision, payload: {...cur.payload, ...payload},
    reason: 'Prueba automatizada del bloque 3 (sintético)'});
  assert.equal(r.status, 200, JSON.stringify(r.body));
}
async function auditoria() {
  const c = await owner.connect();
  try {
    const r = await auditarInventario(c, config);
    return r.checks.filter(x => x.level === 'error' && x.failures).map(x => `${x.code}: ${JSON.stringify(x.examples)}`);
  } finally {c.release();}
}

// ── D1 ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
test('D1: la orden en revisión congela su demanda sin reservar; al aprobarla nace la reserva, ligada al evento de su demanda', async () => {
  const {orderId} = await capturarOrden(http, S.recepcion, {variant: ZIRCONIO, quantity: '2', patient: paciente('Paciente D1')});
  await procesar(orderId);
  assert.deepEqual(await reservasDe(orderId), [], 'en revisión no compromete existencia');
  const [ev] = await eventosDe(orderId);
  assert.deepEqual([ev.outcome.status, ev.outcome.reserved], ['pendiente_aprobacion', 0], 'el evento se valida y publica sin reservar');
  let d = await detalle(orderId);
  assert.equal(d.materials_status, 'por-reservar');
  assert.deepEqual(d.demand.map(x => [x.sku_code, x.quantity]).sort(), demandaDe(ev), 'la demanda congelada se ve antes de aprobar');
  const r = await aprobar(orderId);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const rs = await reservasDe(orderId);
  assert.deepEqual(rs.map(x => [x.code, x.quantity]).sort(), demandaDe(ev));
  assert.ok(rs.length > 0 && rs.every(x => x.source_event_id === ev.id), 'la reserva sigue ligada al evento de su demanda');
  assert.deepEqual([r.body.reservations.lineas, r.body.reservations.reservadas + r.body.reservations.faltantes, r.body.reservations.en_curso], [rs.length, rs.length, 0]);
  d = await detalle(orderId);
  assert.ok(['reservado', 'incompleto'].includes(d.materials_status), d.materials_status);
  const bit = (await owner.query("SELECT data FROM order_events WHERE laboratory_id=$1 AND order_id=$2 AND type='orden_aprobada'", [lab, orderId])).rows[0].data;
  assert.equal(bit.reservas.reservadas + bit.reservas.faltantes, rs.length, 'la bitácora de la orden registra lo reservado al aprobar');
  assert.deepEqual(await auditoria(), []);
});

test('D1: si Inventarios aún no procesa la demanda al aprobar, la reserva la hace el consumidor al procesarla (la orden ya está aprobada)', async () => {
  const {orderId} = await capturarOrden(http, S.recepcion, {variant: ZIRCONIO, quantity: '1', patient: paciente('Paciente D1 en curso')});
  const r = await aprobar(orderId);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual([r.body.reservations.lineas, r.body.reservations.en_curso], [0, 1]);
  assert.deepEqual(await reservasDe(orderId), []);
  await procesar(orderId);
  const [ev] = await eventosDe(orderId);
  assert.equal(ev.outcome.status, 'reserved');
  assert.deepEqual((await reservasDe(orderId)).map(x => [x.code, x.quantity]).sort(), demandaDe(ev));
});

test('D1 con D20: lo aceptado como «no necesario» antes de aprobar ya no se reserva al aprobar', async () => {
  const PORC = 'SKU-PORC-OPACA';
  const {orderId} = await capturarOrden(http, S.recepcion, {variant: CARILLA, patient: paciente('Paciente D1 D20')});
  await procesar(orderId);
  const workId = (await owner.query('SELECT id,work_revision::text AS r FROM works WHERE laboratory_id=$1 AND order_id=$2', [lab, orderId])).rows[0];
  let r = await http.post(S.coordinador, '/api/v1/inventario/diferencias', {work_id: workId.id, sku_id: await skuDe(PORC), expected_work_revision: workId.r,
    cause: 'no_necesario', reason: 'No se requiere opaco (prueba D1)', expected_pending: '2'});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.deepEqual([r.body.status, r.body.reservation_released], ['en_revision', null], 'antes de aprobar no hay reserva que liberar');
  r = await http.post(S.calidad, `/api/v1/inventario/diferencias/${r.body.difference_id}/revision`, {result: 'confirmada', note: 'Verificado (prueba D1)'});
  assert.deepEqual([r.status, r.body.status], [200, 'aceptada'], JSON.stringify(r.body));
  r = await aprobar(orderId);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const rs = await reservasDe(orderId);
  const [ev] = await eventosDe(orderId);
  assert.deepEqual(rs.map(x => [x.code, x.quantity]).sort(), demandaDe(ev).filter(([code]) => code !== PORC), 'reserva lo demás de la receta, sin el opaco');
  assert.deepEqual(await auditoria(), []);
});

// ── D2 (a) ─────────────────────────────────────────────────────────────────────────────────────────────────────────
test('D2 (a): Coordinación cancela una orden aprobada sin producción: libera reservas, deja por resolver lo entregado y avisa a Almacén y a Finanzas', async () => {
  const lote = await recibir('SKU-ZIR-DISCO', '5');
  const {orderId} = await capturarOrden(http, S.recepcion, {variant: ZIRCONIO, quantity: '1', patient: paciente('Paciente D2')});
  await procesar(orderId);
  let r = await aprobar(orderId);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const disco = (await reservasDe(orderId)).find(x => x.code === 'SKU-ZIR-DISCO');
  r = await http.post(S.almacen, '/api/v1/inventario/surtidos', {contract_version: '1', order_id: orderId, warehouse_id: PRINCIPAL,
    lines: [{reservation_id: disco.id, lot_id: lote, quantity: '1'}]});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal((await cancelar(S.almacen, orderId)).status, 403, 'cancelar exige ordenes.cancelar (Recepción, Coordinación y Administración); Almacén no lo tiene');
  r = await http.post(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/cancelacion`, {expected_revision: '1', reason: 'Revisión vieja (prueba)'});
  assert.deepEqual([r.status, r.body.code], [409, 'REVISION_CAMBIO']);
  const abiertas = (await reservasDe(orderId)).filter(x => ['reservada', 'faltante'].includes(x.status));
  r = await cancelar(S.coordinador, orderId);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.status, 'cancelada');
  assert.deepEqual(r.body.reservations_cancelled.map(x => x.sku_code).sort(), abiertas.map(x => x.code).sort());
  assert.deepEqual(r.body.material_to_resolve.map(x => [x.sku_code, x.quantity]), [['SKU-ZIR-DISCO', '1.0000']]);
  assert.match(r.body.charge_folio ?? '', /\S/, 'la orden aprobada tenía cargo');
  // Reservas canceladas con su acción; lo entregado queda por resolver con causa «cancelación»; el cargo no cambia.
  const rs = await reservasDe(orderId);
  assert.deepEqual(rs.filter(x => ['reservada', 'faltante'].includes(x.status)), []);
  const acciones = (await owner.query(`SELECT a.action,a.reason FROM inventory_reservation_actions a JOIN stock_reservations r ON (r.laboratory_id,r.id)=(a.laboratory_id,a.reservation_id)
    WHERE r.laboratory_id=$1 AND r.order_id=$2`, [lab, orderId])).rows;
  assert.ok(acciones.length === abiertas.length && acciones.every(a => a.action === 'cancelada' && a.reason === 'El dentista no volvió con el caso (prueba)'), JSON.stringify(acciones));
  const custodia = (await owner.query(`SELECT k.assigned::text AS assigned,k.pending::text AS pending,(SELECT string_agg(e.cause,',') FROM inventory_custody_entries e
    WHERE e.laboratory_id=k.laboratory_id AND e.delivery_movement_id=k.delivery_movement_id AND e.kind='por_resolver') AS causas
    FROM inventory_delivery_custody k WHERE k.laboratory_id=$1 AND k.order_id=$2`, [lab, orderId])).rows;
  assert.deepEqual(custodia, [{assigned: '0.0000', pending: '1.0000', causas: 'cancelacion'}]);
  // D28, opción 3 (David, 2026-10-05): no llegó a producción y no tenía pagos: una nota de crédito deja el saldo en cero.
  const cargo = (await owner.query(`SELECT ch.amount::text AS amount,(SELECT sum(x.amount) FROM charge_credits x WHERE x.laboratory_id=ch.laboratory_id AND x.charge_id=ch.id)::text AS nota,
    (SELECT string_agg(x.reason,' | ') FROM charge_credits x WHERE x.laboratory_id=ch.laboratory_id AND x.charge_id=ch.id) AS motivo
    FROM charges ch WHERE ch.laboratory_id=$1 AND ch.order_id=$2`, [lab, orderId])).rows;
  assert.equal(cargo.length, 1, 'el cargo se conserva como historia');
  assert.match(r.body.credit_note?.folio ?? '', /^NCR-\d{5}$/); // AUD-15: prefijo propio de las notas de crédito (073)
  assert.equal(cargo[0].nota, cargo[0].amount, 'saldo en cero');
  assert.equal(r.body.credit_note.amount, null, 'DEC-5: Coordinación no ve el importe de la nota en el acuse');
  assert.match(cargo[0].motivo, /cancelada antes de producción/);
  const almacen = await avisos('inventario.orden_cancelada', orderId);
  assert.equal(almacen.length, 1);
  assert.equal(almacen[0].audience_permission, 'inventario.surtir');
  assert.match(almacen[0].body, /reserva\(s\) liberada\(s\).*material entregado por resolver/);
  const finanzas = await avisos('finanzas.orden_cancelada', orderId);
  assert.deepEqual(finanzas.map(x => x.audience_permission), ['finanzas.cobranza']);
  assert.match(finanzas[0].body, new RegExp(`nota de crédito ${r.body.credit_note.folio} dejó el saldo en cero`));
  // La orden cancelada ya no cambia y queda a la vista como historia.
  const d = await detalle(orderId);
  assert.deepEqual([d.estado_general, d.cancellation.reason, d.puede.cancelar], ['cancelada', 'El dentista no volvió con el caso (prueba)', false]);
  for (const intento of [() => aprobar(orderId), () => cancelar(S.coordinador, orderId),
    async () => http.post(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/incorporacion`, {expected_revision: (await detalle(orderId)).revision})]) {
    const x = await intento();
    assert.deepEqual([x.status, x.body.code], [409, 'ORDEN_CANCELADA'], JSON.stringify(x.body));
  }
  const lista = (await http.get(S.coordinador, '/api/v1/tablero/ordenes')).body.items.find(x => x.order_id === orderId);
  assert.equal(lista?.estado_general, 'cancelada');
  assert.deepEqual(await auditoria(), []);
});

test('D2 (a): una orden en revisión se cancela sin aviso a Almacén; su demanda pendiente no reserva; devuelta, ya no se corrige; en producción también se cancela (D27)', async () => {
  // En revisión y aún sin procesar: no toca inventario, y su evento se publica sin reservar.
  const a = await capturarOrden(http, S.recepcion, {variant: ZIRCONIO, quantity: '1', patient: paciente('Paciente D2 revisión')});
  let r = await cancelar(S.coordinador, a.orderId);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual([r.body.reservations_cancelled, r.body.material_to_resolve, r.body.charge_folio], [[], [], null]);
  assert.deepEqual(await avisos('inventario.orden_cancelada', a.orderId), [], 'sin efecto en inventario no hay aviso a Almacén');
  await procesar(a.orderId);
  const [ev] = await eventosDe(a.orderId);
  assert.equal(ev.outcome.status, 'orden_cancelada');
  assert.deepEqual(await reservasDe(a.orderId), []);
  // Devuelta para corregir y cancelada: la corrección ya no aplica.
  const b = await capturarOrden(http, S.recepcion, {variant: ZIRCONIO, quantity: '1', patient: paciente('Paciente D2 devuelta')});
  await procesar(b.orderId);
  r = await http.post(S.coordinador, `/api/v1/tablero/ordenes/${b.orderId}/revision`, {expected_revision: (await detalle(b.orderId)).revision, observations: 'Falta información (prueba)'});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal((await cancelar(S.coordinador, b.orderId)).status, 200);
  const ctx = (await owner.query(`SELECT oc.id AS context_id,cp.customer_id FROM order_contexts oc JOIN customer_profiles cp ON cp.laboratory_id=oc.laboratory_id
    WHERE oc.laboratory_id=$1 AND oc.user_id=$2 AND oc.kind='lab_staff' AND oc.capture_duty='reception' AND oc.customer_id IS NULL AND cp.code='CLN-001'`, [lab, S.recepcion.user])).rows[0];
  r = await http.raw(S.recepcion, {method: 'PATCH', url: `/api/v1/orders/${b.orderId}`, headers: {'idempotency-key': randomUUID(), 'x-order-context': ctx.context_id},
    payload: {contract_version: '2', customer_id: ctx.customer_id, context_id: ctx.context_id, expected_revision: (await detalle(b.orderId)).revision,
      reason: 'Corrección después de cancelar (prueba)', header: {patient_reference: paciente('Paciente corregido')}}});
  assert.deepEqual([r.status, r.body.code], [409, 'ORDEN_CANCELADA'], JSON.stringify(r.body));
  // Con unidades en producción también se cancela (D27, opción 1, 2026-10-05): su unidad pasa a «cancelada» (detalle en
  // cancelacion-produccion.test.js).
  const c = await capturarOrden(http, S.recepcion, {variant: ZIRCONIO, quantity: '1', patient: paciente('Paciente D2 producción')});
  await procesar(c.orderId);
  r = await aprobar(c.orderId, {incorporar: true});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal((await detalle(c.orderId)).puede.cancelar, true);
  r = await cancelar(S.coordinador, c.orderId);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.units_cancelled.map(u => u.status), ['en_flujo']);
  assert.equal((await detalle(c.orderId)).puede.cancelar, false);
});

// ── D2 (b) ─────────────────────────────────────────────────────────────────────────────────────────────────────────
test('D2 (b): con los días configurados se listan las órdenes aprobadas con reservas sin avance; la evaluación avisa una vez al día a quien cancela', async () => {
  // Recepción cancela (David, 2026-12-08, ACC-01) y por eso ve la lista.
  assert.equal((await http.get(S.recepcion, '/api/v1/tablero/ordenes/sin-avance')).status, 200);
  assert.equal((await http.get(S.admin, '/api/v1/tablero/ordenes/sin-avance')).status, 200);
  await ajuste('inventario.reservas', {dias_sin_avance: 365});
  let l = (await http.get(S.coordinador, '/api/v1/tablero/ordenes/sin-avance')).body;
  assert.deepEqual([l.configured, l.dias_sin_avance, l.items], [true, 365, []]);
  await ajuste('inventario.reservas', {dias_sin_avance: 1});
  const {orderId: nueva} = await capturarOrden(http, S.recepcion, {variant: ZIRCONIO, quantity: '1', patient: paciente('Paciente D2b hoy')});
  await procesar(nueva);
  assert.equal((await aprobar(nueva)).status, 200);
  l = (await http.get(S.coordinador, '/api/v1/tablero/ordenes/sin-avance')).body;
  // Esperado, calculado aparte: aprobadas, sin entregar ni cancelar, con reservas abiertas y cuyo último avance (bitácora sin notas
  // ni archivos, o movimiento de material) fue ayer o antes, con la fecha del laboratorio. INV-12 (d): con el calendario del
  // laboratorio (si otra prueba lo dejó instalado) cuenta al menos 1 día hábil; sin calendario, 1 día natural.
  const hoyLab = (await owner.query("SELECT (clock_timestamp() AT TIME ZONE 'America/Mexico_City')::date::text AS d")).rows[0].d;
  const calendario = (await owner.query(`SELECT v.payload FROM settings_versions v WHERE v.laboratory_id=$1 AND v.scope='laboratorio.calendario'
    AND v.payload->>'vigente_desde'<=$2 ORDER BY v.revision DESC LIMIT 1`, [lab, hoyLab])).rows[0]?.payload ?? null;
  const candidatas = (await owner.query(`SELECT oa.folio,x.ultimo_dia,($2::date-x.ultimo_dia::date) AS naturales FROM order_admin oa
      CROSS JOIN LATERAL (SELECT (greatest(
        (SELECT max(e.at) FROM order_events e WHERE e.laboratory_id=oa.laboratory_id AND e.order_id=oa.order_id AND e.type NOT LIKE 'nota\\_%' AND e.type NOT LIKE 'archivo\\_%'),
        (SELECT max(m.created_at) FROM stock_movements m WHERE m.laboratory_id=oa.laboratory_id AND m.order_id=oa.order_id)) AT TIME ZONE 'America/Mexico_City')::date::text AS ultimo_dia) x
    WHERE oa.laboratory_id=$1 AND oa.approved_at IS NOT NULL AND oa.delivered_at IS NULL AND oa.cancelled_at IS NULL
      AND EXISTS(SELECT 1 FROM stock_reservations r WHERE r.laboratory_id=oa.laboratory_id AND r.order_id=oa.order_id AND r.status IN ('reservada','faltante'))
    ORDER BY oa.folio`, [lab, hoyLab])).rows;
  let habiles = null;
  try { if (calendario) { validarCalendarioCaptura(calendario); habiles = calendario; } } catch { habiles = null; }
  const esperado = candidatas.filter(x => (habiles ? diasHabilesAtrasoCaptura({vencimiento: x.ultimo_dia, hoy: hoyLab, calendar: habiles}) : x.naturales) >= 1).map(x => x.folio);
  assert.equal(l.dias_habiles, Boolean(habiles), 'con calendario válido los días son hábiles');
  assert.ok(l.items.every(x => x.dias_habiles === Boolean(habiles)), JSON.stringify(l.items[0]));
  assert.ok(esperado.length > 0, 'la semilla tiene órdenes aprobadas con reservas y sin avance reciente');
  assert.deepEqual(l.items.map(x => x.folio).sort(), esperado);
  assert.ok(l.items.every(x => x.dias >= 1 && x.abiertas > 0), JSON.stringify(l.items[0]));
  assert.ok(!l.items.some(x => x.order_id === nueva), 'una orden aprobada hoy no está sin avance');
  assert.equal(l.can_cancel, true);
  let r = await http.post(S.coordinador, '/api/v1/tablero/ordenes/sin-avance/evaluacion', {});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual([r.body.evaluadas, r.body.notificadas], [String(esperado.length), String(esperado.length)]);
  const enviados = (await owner.query(`SELECT count(*)::int AS n,count(*) FILTER (WHERE audience_permission='ordenes.cancelar')::int AS a FROM notifications
    WHERE laboratory_id=$1 AND kind='orden.sin_avance'`, [lab])).rows[0];
  assert.deepEqual([enviados.n, enviados.a], [esperado.length, esperado.length]);
  r = await http.post(S.coordinador, '/api/v1/tablero/ordenes/sin-avance/evaluacion', {});
  assert.deepEqual([r.status, r.body.notificadas], [200, '0'], 'un aviso por orden y día');
  await ajuste('inventario.reservas', {dias_sin_avance: 15});
});

// ── D3 ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
test('D3: si una merma deja lo protegido sin cobertura, pasa a faltante la reserva con la fecha compromiso más lejana; la revisión detecta lo que no tiene evento', async () => {
  // Artículo propio de la prueba, en la receta de la guarda oclusal (ninguna otra prueba la usa); se restaura al final.
  let r = await http.post(S.almacen, '/api/v1/inventario/articulos', {code: `D3-${sufijo}`, name: `Material D3 ${sufijo} (prueba)`, unit: 'unidad', category_code: 'consumibles'});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const sku = r.body.sku_id;
  const guarda = (await owner.query(`SELECT ci.id FROM catalog_items ci JOIN catalog_item_versions v ON (v.laboratory_id,v.item_id,v.version)=(ci.laboratory_id,ci.id,ci.current_version)
    WHERE ci.laboratory_id=$1 AND v.display_name=$2`, [lab, GUARDA])).rows[0].id;
  const original = (await http.get(S.coordinador, `/api/v1/produccion/recetas/${guarda}`)).body;
  r = await http.post(S.coordinador, `/api/v1/produccion/recetas/${guarda}`, {expected_version: original.recipe_version, reason: 'Material de prueba D3', notes: null,
    lines: [{sku_id: sku, quantity: '2'}]});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const lote = await recibir(`D3-${sufijo}`, '4');
  const orden = async (dias) => {
    const {orderId} = await capturarOrden(http, S.recepcion, {variant: GUARDA, quantity: '1', patient: paciente('Paciente D3')});
    await procesar(orderId);
    const x = await aprobar(orderId, {fecha: await fechaMas(dias)});
    assert.equal(x.status, 200, JSON.stringify(x.body));
    return {orderId, reserva: (await reservasDe(orderId)).find(y => y.code === `D3-${sufijo}`)};
  };
  const cerca = await orden(10), lejos = await orden(20);
  assert.deepEqual([cerca.reserva.status, lejos.reserva.status], ['reservada', 'reservada'], 'utilizable 4, comprometido 4');
  r = await http.post(S.almacen, '/api/v1/inventario/mermas', {kind: 'merma', lot_id: lote, warehouse_id: PRINCIPAL, quantity: '1', reason_code: 'manipulacion',
    note: 'Pieza dañada al manipularla (prueba D3)'});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const estado = async id => (await owner.query('SELECT status FROM stock_reservations WHERE laboratory_id=$1 AND id=$2', [lab, id])).rows[0].status;
  assert.deepEqual([await estado(cerca.reserva.id), await estado(lejos.reserva.id)], ['reservada', 'faltante'], 'cae la de la fecha compromiso más lejana');
  const accion = (await owner.query('SELECT action,previous_status,reason FROM inventory_reservation_actions WHERE laboratory_id=$1 AND reservation_id=$2', [lab, lejos.reserva.id])).rows;
  assert.equal(accion.length, 1);
  assert.deepEqual([accion[0].action, accion[0].previous_status], ['degradada', 'reservada']);
  assert.match(accion[0].reason, /Existencia utilizable 3\.0000 por debajo de lo comprometido 4\.0000: merma MER-\d{5}/);
  const aviso = await avisos('inventario.reserva_faltante', sku);
  assert.equal(aviso.length, 1);
  assert.equal(aviso[0].audience_permission, 'inventario.surtir');
  // Lo que no tiene un evento propio (p. ej. un lote que caducó) lo detecta la revisión de reservas. Aquí se simula volviendo a
  // proteger la reserva por fuera: utilizable 3, comprometido 4.
  await owner.query("UPDATE stock_reservations SET status='reservada' WHERE laboratory_id=$1 AND id=$2", [lab, lejos.reserva.id]);
  assert.equal((await http.post(S.recepcion, '/api/v1/inventario/reservas/revision', {})).status, 403);
  r = await http.post(S.almacen, '/api/v1/inventario/reservas/revision', {});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual([r.body.degraded, r.body.reservations], [1, [lejos.reserva.id]]);
  assert.equal(await estado(lejos.reserva.id), 'faltante');
  r = await http.post(S.almacen, '/api/v1/inventario/reservas/revision', {});
  assert.equal(r.body.degraded, 0, 'sin faltante de cobertura no degrada nada');
  // Restaura la receta de la guarda.
  const vigente = (await http.get(S.coordinador, `/api/v1/produccion/recetas/${guarda}`)).body;
  r = await http.post(S.coordinador, `/api/v1/produccion/recetas/${guarda}`, {expected_version: vigente.recipe_version, reason: 'Restaurar la receta de la semilla (prueba)',
    notes: null, lines: original.lines.map(l => ({sku_id: l.sku_id, quantity: l.quantity, route_node: l.route_node}))});
  assert.equal(r.status, 201, JSON.stringify(r.body));
});

test('D28 (opción 3): con pagos aplicados, la cancelación sin producción no emite nota de crédito; decide Finanzas', async () => {
  const {orderId, customerId} = await capturarOrden(http, S.recepcion, {variant: ZIRCONIO, quantity: '1', patient: paciente('Paciente D28')});
  await procesar(orderId);
  let r = await aprobar(orderId);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const cargo = (await owner.query("SELECT id FROM charges WHERE laboratory_id=$1 AND order_id=$2 AND kind='orden'", [lab, orderId])).rows[0];
  // Un pago de 1.00 aplicado al cargo (como lo registraría Finanzas).
  const op = await operacion(owner, config, {actor: FINANZAS_ID, command: 'registrarPago'});
  const pago = randomUUID();
  await owner.query(`INSERT INTO payments(laboratory_id,id,customer_id,amount,method,reference,received_on,context_id,recorded_by,operation_id)
    VALUES($1,$2,$3,'1.00','transferencia','SPEI-D28',(now() AT TIME ZONE $4)::date,$5,$6,$7)`,
  [lab, pago, customerId, config.laboratoryTimezone, sid(`contexto:lab_admin:${FINANZAS_ID}`), FINANZAS_ID, op]);
  await owner.query(`INSERT INTO payment_applications(laboratory_id,id,payment_id,charge_id,amount,applied_by,operation_id) VALUES($1,$2,$3,$4,'1.00',$5,$6)`,
    [lab, randomUUID(), pago, cargo.id, FINANZAS_ID, op]);
  r = await cancelar(S.coordinador, orderId);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.credit_note, null);
  assert.equal((await owner.query('SELECT count(*)::int AS n FROM charge_credits WHERE laboratory_id=$1 AND charge_id=$2', [lab, cargo.id])).rows[0].n, 0);
  const finanzas = await avisos('finanzas.orden_cancelada', orderId);
  assert.match(finanzas[0].body, /El cargo no cambió: Finanzas decide/);
});
