import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner, sesion, nuevaApp, cliente, capturarOrden, aprobarOrden, config, ALMACEN_PRINCIPAL, esperarBloqueadas, afirmarEsperaEn} from './helpers.js';
import {createDispatcher} from '../src/dispatcher.js';
import {reintentosTransitorios} from '../src/commands.js';
import {inventoryReservationConsumer, RESERVATION_CONSUMER} from '../src/inventory.js';
import {allowed} from '../src/security.js';
import {labDateSql} from '../src/stock-availability.js';
import {poolRuntime} from '../src/conexiones.js';

// Núcleo del comando surtirMaterial (POST /api/v1/inventario/surtidos, contrato 1) sobre PostgreSQL real, portado de la suite
// heredada (test/surtido.test.js, pruebas S01–S16, y test/surtido-rules.test.js, reglas H1 P01–P17) al perfil erp:
//  · Las órdenes son reales: alta v2 por Recepción, aprobación por Coordinación y su evento procesado por el consumidor de
//    reservas (D1, David 2026-10-04: la reserva nace al APROBAR; ya no al capturar).
//  · 040 (David, 2026-10-04): el surtido ENTREGA a la custodia de producción del trabajo; no es consumo. La salida del almacén
//    (movimiento 'surtido' negativo y saldo del lote), las reservas, el evento y el acuse del contrato 1 no cambian; además se
//    comprueba la custodia que crea cada entrega (y que un rechazo o una reversión no la crea).
//  · Material propio por prueba (regla H1: E y C dependen solo de la prueba): artículos creados con el comando real
//    guardarArticulo y recetas publicadas con el comando real publicarReceta sobre dos variantes de la semilla que
//    ninguna otra prueba usa; al terminar se les publica de nuevo su receta original de la semilla.
//  · Lotes por la recepción real (recibirMaterial). Lo que el runtime no recibe (lote vencido o sin fecha) se prepara como en
//    custodia-produccion.test.js: se recibe vigente y el propietario le cambia la fecha; al terminar la prueba se restaura.
//  · Sincronización de carreras por costura en proceso (afterMovement) y estado observado en pg_stat_activity de ESTA base;
//    nunca sleep como evidencia. Tiempo controlado por la costura clock de createApp y del consumidor, nunca por HTTP.
//  · TRX-04 (auditoría del 2026-10-06): cada petición de una carrera lleva su propia sesión (S.almacen, S.almacen2 o una
//    sesión más del mismo usuario) y la prueba afirma en qué candado de negocio espera la segunda. Con una sola sesión, la
//    segunda esperaba en `sessions` y la «carrera» corría en serie.
let app, http, runtime;
const S = {};
const lab = config.labId, W = ALMACEN_PRINCIPAL, TZ = config.laboratoryTimezone;
const hooks = {after: null, clock: null};
const sufijo = randomUUID().slice(0, 6).toUpperCase();
let seq = 0, PRODUCCION = null;
// Variantes de la semilla sin uso en otras pruebas. Las tres categorías vigentes son críticas (llevan receta): la prueba
// sustituye la receta por su material propio y al terminar publica de nuevo la original.
const VARIANTES = [{nombre: 'Prótesis parcial acrílica · EJEMPLO'}, {nombre: 'Prótesis híbrida · EJEMPLO'}];
let M, N;   // material compartido por las pruebas S (como el SKU de la suite heredada): 20 g y 8 g por unidad de trabajo

before(async () => {
  app = await nuevaApp({afterMovement: ctx => hooks.after?.(ctx), clock: () => hooks.clock?.()});
  http = cliente(app);
  runtime = poolRuntime(config, {max: 8});
  for (const u of ['recepcion', 'coordinador', 'almacen', 'tecnico', 'calidad']) S[u] = await sesion(u);
  S.almacen2 = await sesion('almacen');   // segunda sesión del mismo usuario para las carreras (TRX-04)
  for (const v of VARIANTES) {
    v.id = (await owner.query(`SELECT ci.id FROM catalog_items ci JOIN catalog_item_versions cv ON (cv.laboratory_id,cv.item_id,cv.version)=(ci.laboratory_id,ci.id,ci.current_version)
      WHERE ci.laboratory_id=$1 AND cv.display_name=$2`, [lab, v.nombre])).rows[0]?.id;
    assert.ok(v.id, `falta la variante ${v.nombre} en la semilla`);
    const det = (await http.get(S.coordinador, `/api/v1/produccion/recetas/${v.id}`)).body;
    assert.equal(det.critical, true, `${v.nombre} es de una categoría crítica: lleva receta`);
    // Receta original de la semilla para restaurarla al terminar: cada línea lleva cantidad o rendimiento.
    v.original = det.lines.map(l => ({sku_id: l.sku_id, ...(l.yield_pieces ? {yield_pieces: l.yield_pieces} : {quantity: l.quantity}), route_node: l.route_node}));
    v.actual = null;
    v.tocada = false;
  }
  PRODUCCION = (await http.get(S.almacen, '/api/v1/inventario/catalogos')).body.almacenes.find(w => w.code === 'PRODUCCION').id;
  M = await material('20');
  N = await material('8');
});
after(async () => {
  try {
    // Restaura la receta original de las variantes usadas (comando real).
    for (const v of VARIANTES.filter(x => x.tocada)) {
      const vigente = (await http.get(S.coordinador, `/api/v1/produccion/recetas/${v.id}`)).body;
      const r = await http.post(S.coordinador, `/api/v1/produccion/recetas/${v.id}`, {expected_version: vigente.recipe_version,
        reason: 'Restaurar la receta de la semilla (prueba de surtido)', notes: null, lines: v.original});
      assert.equal(r.status, 201, JSON.stringify(r.body));
    }
  } finally {
    await app?.close(); await runtime.end(); await owner.end();
  }
});

// ── Utilidades ─────────────────────────────────────────────────────────────────────────────────────────────────────
const gate = () => {
  let open, reached;
  const opened = new Promise(r => (open = r)), arrived = new Promise(r => (reached = r));
  return {opened, arrived, reach: () => reached(), open: () => open()};
};
const hoyMas = async dias => (await owner.query('SELECT ((clock_timestamp() AT TIME ZONE $2)::date+$1::int)::text AS d', [dias, TZ])).rows[0].d;

// Artículo propio (comando real guardarArticulo) con `perUnit` gramos por unidad de trabajo en la receta que se le asigne.
async function material(perUnit) {
  const code = `SUR-${sufijo}-${++seq}`;
  const r = await http.post(S.almacen, '/api/v1/inventario/articulos', {code, name: `Material de surtido ${code} · SINTÉTICO`, unit: 'g'});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const m = {skuId: r.body.sku_id, code, perUnit};
  m.work = (quantity = '1') => ({mat: m, quantity});
  return m;
}
// La variante lleva como receta vigente exactamente este material (comando real publicarReceta). La demanda se congela al
// capturar: cambiar después la receta no altera órdenes anteriores.
async function asegurarReceta(v, m) {
  if (v.actual === m) return;
  const vigente = (await http.get(S.coordinador, `/api/v1/produccion/recetas/${v.id}`)).body;
  const r = await http.post(S.coordinador, `/api/v1/produccion/recetas/${v.id}`, {expected_version: vigente.recipe_version,
    reason: `Material propio de la prueba de surtido (${m.code})`, notes: null, lines: [{sku_id: m.skuId, quantity: m.perUnit}]});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  v.actual = m;
  v.tocada = true;
}
// Procesa el evento orden_enviada de la orden con el consumidor real de reservas; `clock` es la costura de tiempo en proceso.
async function procesar(orderId, clock = null) {
  const ids = (await owner.query("SELECT id FROM business_events WHERE laboratory_id=$1 AND order_id=$2 AND type='orden_enviada' AND published_at IS NULL",
    [lab, orderId])).rows.map(r => r.id);
  const errores = [];
  const consumers = {orden_enviada: [{name: RESERVATION_CONSUMER, handle: (c, cfg, e) => inventoryReservationConsumer(c, cfg, e, {clock: clock ?? undefined})}]};
  const s = await createDispatcher(runtime, config, {eventIds: ids, batch: ids.length + 1, onError: e => errores.push(e), consumers}).tick();
  assert.deepEqual(errores.map(e => e.message), []);
  assert.equal(s.published, ids.length, JSON.stringify(s));
}
// Orden real → aprobación → consumidor de reservas (D1). Cada trabajo es {mat, quantity}; hasta dos materiales distintos por
// orden (uno por variante). Devuelve las reservas por id (rs, r) y por código de artículo (by).
async function ordenReservada(works, {clock = null} = {}) {
  const distintos = [...new Set(works.map(w => w.mat))];
  assert.ok(distintos.length <= VARIANTES.length, 'como máximo un material distinto por variante');
  const variante = new Map(distintos.map((m, i) => [m, VARIANTES[i]]));
  for (const [m, v] of variante) await asegurarReceta(v, m);
  const o = await capturarOrden(http, S.recepcion, {patient: `Paciente surtido ${sufijo}-${++seq} · SINTÉTICO`,
    works: works.map(w => ({variant: variante.get(w.mat).nombre, quantity: w.quantity}))});
  await aprobarOrden(http, S.coordinador, o.orderId);
  await procesar(o.orderId, clock);
  const rows = (await owner.query(`SELECT r.id,r.work_id,r.sku_id,s.code,r.unit,r.quantity::text AS quantity,r.fulfilled::text AS fulfilled,r.status
    FROM stock_reservations r JOIN skus s ON (s.laboratory_id,s.id)=(r.laboratory_id,r.sku_id) WHERE r.laboratory_id=$1 AND r.order_id=$2 ORDER BY r.id`,
  [lab, o.orderId])).rows;
  assert.equal(rows.length, works.length, 'una reserva por trabajo');
  return {order_id: o.orderId, rs: rows, r: rows[0], by: Object.fromEntries(rows.map(x => [x.code, x]))};
}
// Lote nuevo por la recepción real con caducidad explícita (por defecto, vigente) en el almacén indicado.
async function lote(m, quantity, {dias = 400, almacen = W} = {}) {
  const r = await http.post(S.almacen, '/api/v1/inventario/recepciones', {contract_version: '1', warehouse_id: almacen, reference: `SURTIDO ${sufijo}-${++seq}`,
    lines: [{sku_id: m.skuId, new_lot: {code: `LS-${sufijo}-${seq}`, expires_at: await hoyMas(dias)}, quantity}]});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body.lines[0].lot_id;
}
// Fecha de caducidad fijada por el propietario (el runtime no recibe lotes vencidos ni sin fecha); devuelve cómo restaurarla.
async function caducidad(lotId, fecha) {
  const previa = (await owner.query('SELECT expires_at::text AS d FROM stock_lots WHERE laboratory_id=$1 AND id=$2', [lab, lotId])).rows[0].d;
  await owner.query('UPDATE stock_lots SET expires_at=$3::date WHERE laboratory_id=$1 AND id=$2', [lab, lotId, fecha]);
  return () => owner.query('UPDATE stock_lots SET expires_at=$3::date WHERE laboratory_id=$1 AND id=$2', [lab, lotId, previa]);
}
const surtir = (who, key, payload) => http.post(who, '/api/v1/inventario/surtidos', {contract_version: '1', ...payload}, {key});
const line = (reservation_id, lot_id, quantity) => ({reservation_id, lot_id, quantity});
const onHand = async lotId => (await owner.query("SELECT coalesce((SELECT on_hand::text FROM stock_balances WHERE laboratory_id=$1 AND lot_id=$2 AND warehouse_id=$3),'0') AS v",
  [lab, lotId, W])).rows[0].v;
const reservation = async id => (await owner.query('SELECT fulfilled::text AS fulfilled,quantity::text AS quantity,status FROM stock_reservations WHERE laboratory_id=$1 AND id=$2',
  [lab, id])).rows[0];
const movements = async key => (await owner.query('SELECT id,lot_id,quantity::text AS quantity,work_id,order_id FROM stock_movements WHERE laboratory_id=$1 AND operation_id=$2 ORDER BY lot_id',
  [lab, key])).rows;
const movementsOf = async key => (await movements(key)).length;
const eventOf = async key => (await owner.query("SELECT * FROM business_events WHERE laboratory_id=$1 AND operation_id=$2 AND type='material_surtido'", [lab, key])).rows[0];
const operationOf = async key => (await owner.query('SELECT status,http_status,result FROM operations WHERE laboratory_id=$1 AND operation_id=$2', [lab, key])).rows[0];
// 040: custodia de producción creada por las entregas de una operación (una por movimiento de surtido).
const custodias = async key => (await owner.query(`SELECT k.order_id,k.work_id,k.lot_id,k.delivered::text AS delivered,k.assigned::text AS assigned,k.consumed::text AS consumed
  FROM inventory_delivery_custody k JOIN stock_movements m ON (m.laboratory_id,m.id)=(k.laboratory_id,k.delivery_movement_id)
  WHERE k.laboratory_id=$1 AND m.operation_id=$2 ORDER BY k.lot_id,k.delivered`, [lab, key])).rows;
const custodiasDeOrden = async orderId => (await owner.query('SELECT count(*)::int AS n FROM inventory_delivery_custody WHERE laboratory_id=$1 AND order_id=$2',
  [lab, orderId])).rows[0].n;
const consumosDeOrden = async orderId => (await owner.query('SELECT count(*)::int AS n FROM inventory_consumptions WHERE laboratory_id=$1 AND order_id=$2',
  [lab, orderId])).rows[0].n;
// Oráculo independiente del contrato (escrito aquí, no importado del código): E = on_hand de lotes elegibles a la fecha (con
// fecha, no vencidos y sin retención vigente) en el almacén; C = pendiente de las reservadas; L = max(0, E − C).
async function ecl(m, labDate = null) {
  const date = labDate ?? (await owner.query('SELECT (clock_timestamp() AT TIME ZONE $1)::date::text AS d', [TZ])).rows[0].d;
  return (await owner.query(`SELECT e::text AS e,c::text AS c,greatest(0,e-c)::text AS l FROM (SELECT
    (SELECT coalesce(sum(b.on_hand),0) FROM stock_balances b JOIN stock_lots lo ON (lo.laboratory_id,lo.id)=(b.laboratory_id,b.lot_id)
      WHERE b.laboratory_id=$1 AND b.warehouse_id=$2 AND b.sku_id=$3 AND lo.expires_at IS NOT NULL AND lo.expires_at>=$4::date
        AND NOT EXISTS (SELECT 1 FROM inventory_lot_holds h WHERE h.laboratory_id=b.laboratory_id AND h.lot_id=b.lot_id AND h.released_at IS NULL
          AND (h.warehouse_id IS NULL OR h.warehouse_id=b.warehouse_id))) AS e,
    (SELECT coalesce(sum(quantity-fulfilled),0) FROM stock_reservations WHERE laboratory_id=$1 AND warehouse_id=$2 AND sku_id=$3 AND status='reservada') AS c) x`,
  [lab, W, m.skuId, date])).rows[0];
}
// Rechazo 409 sin efectos: E, C, L, saldos de los lotes, reservas tocadas, movimientos y custodias, iguales que antes.
async function expectReject(key, payload, code, m, lots) {
  const foto = async () => ({ecl: await ecl(m), lots: await Promise.all(lots.map(onHand)), rs: await Promise.all(payload.lines.map(l => reservation(l.reservation_id))),
    custodias: await custodiasDeOrden(payload.order_id)});
  const antes = await foto();
  const r = await surtir(S.almacen, key, payload);
  assert.equal(r.status, 409, JSON.stringify(r.body));
  assert.equal(r.body.code, code, JSON.stringify(r.body));
  assert.deepEqual(await foto(), antes, 'efectos tras el rechazo');
  assert.equal(await movementsOf(key), 0);
  return r;
}
// Dónde espera la segunda petición de una carrera, según el protocolo de surtido.js (trabajos → claves de inventario →
// reservas): dos surtidos de la MISMA orden se ordenan en la fila de sus trabajos; de órdenes distintas con el mismo artículo
// y almacén, en la clave de inventario (stock_key_lock, bloqueo consultivo). Un reintento de la MISMA operación espera al
// reservar su clave (INSERT INTO operations) en el bloqueo de intención de esa clave (intent_key_lock, consultivo, que toma
// el disparador guard_operation_intent) hasta que confirme la transacción de la primera.
const EN_TRABAJOS = {sentencia: /^SELECT 1 FROM works WHERE .*FOR UPDATE/, tabla: 'works'};
const EN_CLAVE_INVENTARIO = {sentencia: /^SELECT stock_key_lock\(/, tabla: 'advisory'};
const EN_CLAVE_OPERACION = {sentencia: /^INSERT INTO operations\(/, tabla: 'advisory'};
// Carrera controlada (TRX-04). La primera petición se detiene tras su primer movimiento con los bloqueos tomados y publica el
// pid de su conexión; cada una de las `siguientes` debe aparecer en pg_stat_activity (de ESTA base) esperando un bloqueo
// cuyo bloqueador es exactamente ese pid (pg_blocking_pids), en el candado de negocio `espera` y nunca en su sesión. Con
// timeout, y la barrera se libera siempre en finally para no dejar la primera petición colgada.
async function carrera(primera, siguientes, espera, que) {
  const g = gate();
  let armed = true, firstPid = null;
  hooks.after = async ({client, index}) => {
    if (armed && index === 1) {armed = false; firstPid = (await client.query('SELECT pg_backend_pid() AS pid')).rows[0].pid; g.reach(); await g.opened;}
  };
  try {
    const p1 = primera();
    await Promise.race([g.arrived, p1.then(r => {throw new Error(`la primera petición terminó sin llegar a la barrera: ${r.status} ${JSON.stringify(r.body)}`);})]);
    assert.ok(firstPid, 'pid de la primera conexión');
    const resto = siguientes.map(f => f());
    // pg_stat_activity.query y wait_event se leen en instantes distintos: una petición que acaba de pasar de su lectura previa
    // (SELECT de la orden) a reservar su clave puede mostrar la sentencia anterior con la espera ya vigente. Se sondea hasta
    // que las n peticiones bloqueadas por la primera esperan, TODAS, en el candado y la sentencia esperados; si alguna espera
    // en otro lado de forma sostenida (4 s), no se completa el conjunto y la prueba falla mostrando dónde esperaba cada una.
    const enSuLugar = e => {try {afirmarEsperaEn(e, espera, que); return true;} catch {return false;}};
    const esperas = await esperarBloqueadas(e => e.por.includes(firstPid) && enSuLugar(e),
      {n: resto.length, que: `peticiones bloqueadas por la primera y esperando en ${espera.tabla} (${espera.sentencia})`});
    for (const e of esperas) {
      assert.notEqual(e.pid, firstPid);
      afirmarEsperaEn(e, espera, que);
    }
    g.open();
    return Promise.all([p1, ...resto]);
  } finally {g.open(); hooks.after = null;}
}
// Dos peticiones distintas: cada una recibe su propia sesión de Almacén (nunca la misma).
const race = (first, second, espera) => carrera(() => first(S.almacen), [() => second(S.almacen2)], espera, 'la segunda petición');
// La MISMA operación (misma clave, que es por usuario) enviada a la vez desde n sesiones del mismo usuario.
async function replayConcurrente(n, key, payload) {
  const sesiones = [S.almacen, S.almacen2];
  while (sesiones.length < n) sesiones.push(await sesion('almacen'));
  return carrera(() => surtir(sesiones[0], key, payload), sesiones.slice(1).map(s => () => surtir(s, key, payload)), EN_CLAVE_OPERACION, 'el reintento');
}
const interbloqueos = () => reintentosTransitorios.get('40P01') ?? 0;

// ── surtido.test.js (S01–S16) ──────────────────────────────────────────────────────────────────────────────────────
test('S01 actor sin permiso de surtir no surte (sin operación, movimientos, custodia ni cambios); un alcance de otro dentista no autoriza', async () => {
  const o = await ordenReservada([M.work()]);
  const lot = await lote(M, '100');
  // Recepción captura órdenes pero no surte; Técnico y Calidad leen inventario pero no surten.
  for (const who of [S.recepcion, S.tecnico, S.calidad]) {
    const key = randomUUID();
    const r = await surtir(who, key, {order_id: o.order_id, warehouse_id: W, lines: [line(o.by[M.code].id, lot, '5')]});
    assert.equal(r.status, 403, JSON.stringify(r.body));
    assert.equal(await operationOf(key), undefined);
    assert.equal((await movements(key)).length, 0);
  }
  assert.equal(await onHand(lot), '100.0000');
  assert.equal((await reservation(o.by[M.code].id)).fulfilled, '0.0000');
  assert.equal(await custodiasDeOrden(o.order_id), 0);
  // Alcance: el comando evalúa inventario.surtir contra el dentista solicitante de la orden (surtido.js, authorize). En erp los
  // permisos vienen de roles de alcance laboratorio y no hay comando que conceda un alcance por dentista: se comprueba la regla.
  const dentista = (await owner.query(`SELECT h.requesting_dentist_id AS d FROM orders x JOIN order_header_versions h
    ON (h.laboratory_id,h.order_id,h.header_revision)=(x.laboratory_id,x.id,x.header_revision) WHERE x.laboratory_id=$1 AND x.id=$2`, [lab, o.order_id])).rows[0].d;
  const otro = (await owner.query('SELECT id FROM dentists WHERE laboratory_id=$1 AND id<>$2 ORDER BY id LIMIT 1', [lab, dentista])).rows[0].id;
  const grant = d => ({grants: [{permission: 'inventario.surtir', scope: 'dentista', dentist_id: d}], links: []});
  assert.equal(allowed(grant(otro), 'inventario.surtir', dentista), false, 'alcance de otro dentista');
  assert.equal(allowed(grant(dentista), 'inventario.surtir', dentista), true, 'control: el mismo dentista sí');
});

test('S02 identificadores ajenos o incompatibles se rechazan como rechazo terminal sin efectos', async () => {
  const a = await ordenReservada([M.work()]), b = await ordenReservada([M.work(), N.work()]);
  const lm = await lote(M, '100'), ln = await lote(N, '100');
  const cases = [
    ['reserva de otra orden', {order_id: a.order_id, warehouse_id: W, lines: [line(b.by[M.code].id, lm, '1')]}, 422, 'SURTIDO_INCONSISTENTE'],
    ['almacén distinto', {order_id: a.order_id, warehouse_id: randomUUID(), lines: [line(a.by[M.code].id, lm, '1')]}, 422, 'SURTIDO_INCONSISTENTE'],
    ['lote de otro SKU', {order_id: a.order_id, warehouse_id: W, lines: [line(a.by[M.code].id, ln, '1')]}, 422, 'SURTIDO_INCONSISTENTE'],
    ['lote inexistente', {order_id: a.order_id, warehouse_id: W, lines: [line(a.by[M.code].id, randomUUID(), '1')]}, 422, 'SURTIDO_INCONSISTENTE'],
    ['reserva inexistente', {order_id: a.order_id, warehouse_id: W, lines: [line(randomUUID(), lm, '1')]}, 422, 'SURTIDO_INCONSISTENTE'],
    ['orden inexistente', {order_id: randomUUID(), warehouse_id: W, lines: [line(a.by[M.code].id, lm, '1')]}, 404, 'ORDEN_INEXISTENTE'],
  ];
  for (const [name, payload, status, code] of cases) {
    const key = randomUUID();
    const r = await surtir(S.almacen, key, payload);
    assert.equal(r.status, status, name + ': ' + JSON.stringify(r.body));
    assert.equal(r.body.code, code, name);
    assert.equal((await movements(key)).length, 0, name);
    if (status !== 404) {const op = await operationOf(key); assert.equal(op.status, 'rejected', name); assert.equal(op.result.code, code, name);}
  }
  assert.equal(await onHand(lm), '100.0000');
  assert.equal(await onHand(ln), '100.0000');
  assert.equal((await reservation(a.by[M.code].id)).fulfilled, '0.0000');
  assert.equal((await reservation(b.by[M.code].id)).fulfilled, '0.0000');
  assert.equal(await custodiasDeOrden(a.order_id) + await custodiasDeOrden(b.order_id), 0);
});

test('S03 cantidades inválidas, campos desconocidos y líneas duplicadas se rechazan antes de escribir', async () => {
  const o = await ordenReservada([M.work()]);
  const lot = await lote(M, '100');
  const rid = o.by[M.code].id;
  for (const q of ['0', '0.0000', '-1', '1e3', '1.00001', '12345678901', '.5', 'abc', '']) {
    const key = randomUUID();
    const r = await surtir(S.almacen, key, {order_id: o.order_id, warehouse_id: W, lines: [line(rid, lot, q)]});
    assert.equal(r.status, 422, q + ': ' + JSON.stringify(r.body));
    assert.equal(r.body.code, 'SURTIDO_INCONSISTENTE', q);
    assert.equal(await operationOf(key), undefined, q);
  }
  for (const [name, payload] of [['cantidad numérica', {order_id: o.order_id, warehouse_id: W, lines: [{reservation_id: rid, lot_id: lot, quantity: 5}]}],
    ['campo desconocido', {order_id: o.order_id, warehouse_id: W, lines: [{...line(rid, lot, '1'), sku_id: M.skuId}]}],
    ['actor desde el cliente', {order_id: o.order_id, warehouse_id: W, actor_id: S.almacen.user, lines: [line(rid, lot, '1')]}],
    ['sin líneas', {order_id: o.order_id, warehouse_id: W, lines: []}]]) {
    const r = await surtir(S.almacen, randomUUID(), payload);
    assert.equal(r.status, 400, name + ': ' + JSON.stringify(r.body));
  }
  const dup = await surtir(S.almacen, randomUUID(), {order_id: o.order_id, warehouse_id: W, lines: [line(rid, lot, '1'), line(rid, lot, '2')]});
  assert.equal(dup.status, 422);
  assert.match(dup.body.message, /línea repetida/);
  assert.equal(await onHand(lot), '100.0000');
  assert.equal((await reservation(rid)).fulfilled, '0.0000');
  assert.equal(await custodiasDeOrden(o.order_id), 0);
});

test('S04 surtido parcial: movimiento negativo, saldo y fulfilled exactos, estado sin cambio y entrega a la custodia del trabajo (no consumo); una reserva faltante también se surte con existencia real', async () => {
  const o = await ordenReservada([M.work()]);
  const lot = await lote(M, '100');
  const rid = o.by[M.code].id;
  const key = randomUUID();
  const r = await surtir(S.almacen, key, {order_id: o.order_id, warehouse_id: W, lines: [line(rid, lot, '5.25')]});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const initial = o.by[M.code].status;   // 'reservada' o 'faltante' según la existencia previa del material; el parcial no lo cambia
  assert.deepEqual(r.body.reservations, [{reservation_id: rid, work_id: o.by[M.code].work_id, sku_id: M.skuId, unit: 'g', issued: '5.2500', fulfilled: '5.2500',
    quantity: '20.0000', status: initial}]);
  assert.deepEqual((await movements(key)).map(m => [m.lot_id, m.quantity, m.work_id, m.order_id]), [[lot, '-5.2500', o.by[M.code].work_id, o.order_id]]);
  assert.equal(await onHand(lot), '94.7500');
  assert.deepEqual(await reservation(rid), {fulfilled: '5.2500', quantity: '20.0000', status: initial});
  // 040: lo entregado queda en la custodia de producción, asignado al trabajo y sin consumir.
  assert.deepEqual(await custodias(key), [{order_id: o.order_id, work_id: o.by[M.code].work_id, lot_id: lot, delivered: '5.2500', assigned: '5.2500', consumed: '0.0000'}]);
  assert.equal(await consumosDeOrden(o.order_id), 0, 'surtir no es consumo');
  // Reserva 'faltante' (20000 g no disponibles al reservar) y un lote nuevo con 3 g.
  const big = await ordenReservada([M.work('1000')]);
  assert.equal(big.by[M.code].status, 'faltante');
  const zir = await lote(M, '3');
  const k2 = randomUUID();
  const r2 = await surtir(S.almacen, k2, {order_id: big.order_id, warehouse_id: W, lines: [line(big.by[M.code].id, zir, '2')]});
  assert.equal(r2.status, 201, JSON.stringify(r2.body));
  assert.deepEqual(await reservation(big.by[M.code].id), {fulfilled: '2.0000', quantity: '20000.0000', status: 'faltante'});
  assert.equal(await onHand(zir), '1.0000');
  assert.deepEqual((await custodias(k2)).map(k => [k.delivered, k.assigned]), [['2.0000', '2.0000']]);
});

test('S05 surtido completo: la reserva pasa a surtida y no admite más surtidos', async () => {
  const o = await ordenReservada([M.work()]);
  const lot = await lote(M, '100');
  const rid = o.by[M.code].id;
  assert.equal((await surtir(S.almacen, randomUUID(), {order_id: o.order_id, warehouse_id: W, lines: [line(rid, lot, '5')]})).status, 201);
  const done = await surtir(S.almacen, randomUUID(), {order_id: o.order_id, warehouse_id: W, lines: [line(rid, lot, '15')]});
  assert.equal(done.status, 201, JSON.stringify(done.body));
  assert.equal(done.body.reservations[0].status, 'surtida');
  assert.deepEqual(await reservation(rid), {fulfilled: '20.0000', quantity: '20.0000', status: 'surtida'});
  assert.equal(await onHand(lot), '80.0000');
  const more = await surtir(S.almacen, randomUUID(), {order_id: o.order_id, warehouse_id: W, lines: [line(rid, lot, '1')]});
  assert.equal(more.status, 409);
  assert.equal(more.body.code, 'RESERVA_NO_SURTIBLE');
  assert.equal(await onHand(lot), '80.0000');
  assert.equal(await custodiasDeOrden(o.order_id), 2, 'una custodia por cada entrega aceptada');
});

test('S06 una reserva repartida entre dos lotes: agregación por reserva y descuento por posición', async () => {
  const o = await ordenReservada([M.work()]);
  const a = await lote(M, '10'), b = await lote(M, '50');
  const rid = o.by[M.code].id;
  const key = randomUUID();
  const r = await surtir(S.almacen, key, {order_id: o.order_id, warehouse_id: W, lines: [line(rid, a, '10'), line(rid, b, '10')]});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.deepEqual(await reservation(rid), {fulfilled: '20.0000', quantity: '20.0000', status: 'surtida'});
  assert.equal(await onHand(a), '0.0000');
  assert.equal(await onHand(b), '40.0000');
  assert.deepEqual((await movements(key)).map(m => m.quantity).sort(), ['-10.0000', '-10.0000']);
  assert.deepEqual((await custodias(key)).map(k => [k.lot_id, k.delivered, k.assigned]).sort(), [[a, '10.0000', '10.0000'], [b, '10.0000', '10.0000']].sort());
});

test('S07 varias reservas contra un mismo lote: el límite se aplica a la suma, no a cada línea', async () => {
  // Material propio de la prueba: con el material compartido del archivo, C y E dependerían de las pruebas anteriores.
  const K = await material('20');
  const lot = await lote(K, '30');
  const c = await ordenReservada([K.work(), K.work()]);   // E=30: primer trabajo reservada (20 ≤ 30), segundo faltante (20 > 10)
  const res = c.rs.find(x => x.status === 'reservada').id;
  const fal = c.rs.find(x => x.status === 'faltante').id;
  const over = await surtir(S.almacen, randomUUID(), {order_id: c.order_id, warehouse_id: W, lines: [line(res, lot, '20'), line(fal, lot, '20')]});
  assert.equal(over.status, 409, JSON.stringify(over.body));
  assert.equal(over.body.code, 'EXISTENCIA_INSUFICIENTE');
  assert.equal(await onHand(lot), '30.0000');
  // Regla H1 6d: E=30, C=20. R=15, F=10 cumple E−R−F=5 ≥ C−R=5 y F ≤ L=10.
  const ok = await surtir(S.almacen, randomUUID(), {order_id: c.order_id, warehouse_id: W, lines: [line(res, lot, '15'), line(fal, lot, '10')]});
  assert.equal(ok.status, 201, JSON.stringify(ok.body));
  assert.equal(await onHand(lot), '5.0000');
  assert.equal((await reservation(res)).fulfilled, '15.0000');
  assert.equal((await reservation(fal)).fulfilled, '10.0000');
});

test('S08 cantidad superior a la pendiente se rechaza, también cuando se reparte entre lotes', async () => {
  const o = await ordenReservada([M.work()]);
  const a = await lote(M, '100'), b = await lote(M, '100');
  const rid = o.by[M.code].id;
  const single = await surtir(S.almacen, randomUUID(), {order_id: o.order_id, warehouse_id: W, lines: [line(rid, a, '25')]});
  assert.equal(single.status, 409);
  assert.equal(single.body.code, 'CANTIDAD_EXCEDE_PENDIENTE');
  const split = await surtir(S.almacen, randomUUID(), {order_id: o.order_id, warehouse_id: W, lines: [line(rid, a, '15'), line(rid, b, '10')]});
  assert.equal(split.status, 409);
  assert.equal(split.body.code, 'CANTIDAD_EXCEDE_PENDIENTE');
  assert.equal(await onHand(a), '100.0000');
  assert.equal(await onHand(b), '100.0000');
  assert.equal((await reservation(rid)).fulfilled, '0.0000');
});

test('S09 existencias insuficientes: lote corto y lote sin saldo en el almacén', async () => {
  const o = await ordenReservada([M.work()]);
  // El lote sin saldo en el almacén del surtido se recibe (comando real) en otro almacén.
  const short = await lote(M, '5'), empty = await lote(M, '4', {almacen: PRODUCCION});
  const rid = o.by[M.code].id;
  for (const [lot, q] of [[short, '10'], [empty, '1']]) {
    const r = await surtir(S.almacen, randomUUID(), {order_id: o.order_id, warehouse_id: W, lines: [line(rid, lot, q)]});
    assert.equal(r.status, 409, JSON.stringify(r.body));
    assert.equal(r.body.code, 'EXISTENCIA_INSUFICIENTE');
  }
  assert.equal(await onHand(short), '5.0000');
  assert.equal(await onHand(empty), '0');
  assert.equal((await reservation(rid)).fulfilled, '0.0000');
});

test('S10 fallo tras el primer movimiento: rollback de movimientos, saldos, custodias, reservas y evento; sin operación persistida', async () => {
  const o = await ordenReservada([M.work()]);
  const a = await lote(M, '100'), b = await lote(M, '100');
  const rid = o.by[M.code].id;
  const key = randomUUID();
  hooks.after = ({index}) => {if (index === 1) throw new Error('fallo sintético tras el primer movimiento');};
  try {
    const r = await surtir(S.almacen, key, {order_id: o.order_id, warehouse_id: W, lines: [line(rid, a, '5'), line(rid, b, '5')]});
    assert.equal(r.status, 503, JSON.stringify(r.body));
  } finally {hooks.after = null;}
  assert.equal((await movements(key)).length, 0);
  assert.equal(await onHand(a), '100.0000');
  assert.equal(await onHand(b), '100.0000');
  assert.equal(await custodiasDeOrden(o.order_id), 0, 'la custodia de la primera entrega también se revierte');
  assert.deepEqual(await reservation(rid), {fulfilled: '0.0000', quantity: '20.0000', status: o.by[M.code].status});
  assert.equal(await eventOf(key), undefined);
  assert.equal(await operationOf(key), undefined);
  // La clave sigue utilizable: el reintento surte.
  assert.equal((await surtir(S.almacen, key, {order_id: o.order_id, warehouse_id: W, lines: [line(rid, a, '5'), line(rid, b, '5')]})).status, 201);
  assert.equal((await reservation(rid)).fulfilled, '10.0000');
  assert.equal((await custodias(key)).length, 2);
});

test('S11 replay secuencial y ocho concurrentes con la misma clave: un solo surtido efectivo, mismo acuse', async () => {
  const o = await ordenReservada([M.work()]);
  const lot = await lote(M, '100');
  const rid = o.by[M.code].id;
  const key = randomUUID(), payload = {order_id: o.order_id, warehouse_id: W, lines: [line(rid, lot, '4')]};
  // Ocho sesiones del mismo usuario: la primera se detiene con la clave reservada y las otras siete esperan esa clave.
  const responses = await replayConcurrente(8, key, payload);
  assert.equal(responses.length, 8);
  for (const r of responses) assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(new Set(responses.map(r => JSON.stringify(r.body))).size, 1);
  const again = await surtir(S.almacen, key, payload);
  assert.equal(again.status, 201);
  assert.equal(JSON.stringify(again.body), JSON.stringify(responses[0].body));
  assert.equal((await movements(key)).length, 1);
  assert.equal(await onHand(lot), '96.0000');
  assert.deepEqual(await reservation(rid), {fulfilled: '4.0000', quantity: '20.0000', status: o.by[M.code].status});
  assert.equal((await owner.query("SELECT count(*)::int AS n FROM business_events WHERE laboratory_id=$1 AND operation_id=$2 AND type='material_surtido'", [lab, key])).rows[0].n, 1);
  assert.equal((await custodias(key)).length, 1, 'una sola entrega a la custodia');
});

test('S12 misma clave con payload distinto se rechaza sin efectos', async () => {
  const o = await ordenReservada([M.work()]);
  const lot = await lote(M, '100');
  const rid = o.by[M.code].id;
  const key = randomUUID();
  assert.equal((await surtir(S.almacen, key, {order_id: o.order_id, warehouse_id: W, lines: [line(rid, lot, '1')]})).status, 201);
  const other = await surtir(S.almacen, key, {order_id: o.order_id, warehouse_id: W, lines: [line(rid, lot, '2')]});
  assert.equal(other.status, 409);
  assert.equal(other.body.code, 'OPERACION_REUTILIZADA');
  assert.equal(await onHand(lot), '99.0000');
  assert.equal((await reservation(rid)).fulfilled, '1.0000');
  assert.deepEqual((await custodias(key)).map(k => k.delivered), ['1.0000']);
});

test('S13 dos operaciones sobre la misma reserva: ninguna sobrepasa el pendiente', async () => {
  const o = await ordenReservada([M.work()]);
  const lot = await lote(M, '100');
  const rid = o.by[M.code].id;
  // Misma orden: la segunda espera en la fila del trabajo y revalida el pendiente con lo que confirmó la primera.
  const [r1, r2] = await race(s => surtir(s, randomUUID(), {order_id: o.order_id, warehouse_id: W, lines: [line(rid, lot, '15')]}),
    s => surtir(s, randomUUID(), {order_id: o.order_id, warehouse_id: W, lines: [line(rid, lot, '15')]}), EN_TRABAJOS);
  assert.equal(r1.status, 201, JSON.stringify(r1.body));
  assert.equal(r2.status, 409, JSON.stringify(r2.body));
  assert.equal(r2.body.code, 'CANTIDAD_EXCEDE_PENDIENTE');
  assert.deepEqual(await reservation(rid), {fulfilled: '15.0000', quantity: '20.0000', status: o.by[M.code].status});
  assert.equal(await onHand(lot), '85.0000');
  assert.equal(await custodiasDeOrden(o.order_id), 1);
});

test('S14 dos operaciones sobre el mismo stock: ninguna produce saldo negativo', async () => {
  const a = await ordenReservada([M.work()]), b = await ordenReservada([M.work()]);
  const lot = await lote(M, '30');
  // Órdenes distintas (trabajos distintos) sobre el mismo lote: la segunda espera en la clave de inventario del artículo.
  const [r1, r2] = await race(s => surtir(s, randomUUID(), {order_id: a.order_id, warehouse_id: W, lines: [line(a.by[M.code].id, lot, '20')]}),
    s => surtir(s, randomUUID(), {order_id: b.order_id, warehouse_id: W, lines: [line(b.by[M.code].id, lot, '20')]}), EN_CLAVE_INVENTARIO);
  assert.equal(r1.status, 201, JSON.stringify(r1.body));
  assert.equal(r2.status, 409, JSON.stringify(r2.body));
  assert.equal(r2.body.code, 'EXISTENCIA_INSUFICIENTE');
  assert.equal(await onHand(lot), '10.0000');
  assert.equal((await reservation(a.by[M.code].id)).fulfilled, '20.0000');
  assert.equal((await reservation(b.by[M.code].id)).fulfilled, '0.0000');
  assert.equal(await custodiasDeOrden(b.order_id), 0);
});

test('S15 peticiones multilínea en orden inverso bajo solapamiento: sin deadlock y resultado consistente', async () => {
  const o = await ordenReservada([M.work(), N.work()]);
  const lm = await lote(M, '100'), ln = await lote(N, '100');
  const rm = o.by[M.code].id, rn = o.by[N.code].id;
  const antes = interbloqueos();
  // Líneas en orden inverso: las dos toman los trabajos en el mismo orden (por id), y la segunda espera en el primero de ellos.
  const [r1, r2] = await race(s => surtir(s, randomUUID(), {order_id: o.order_id, warehouse_id: W, lines: [line(rm, lm, '5'), line(rn, ln, '2')]}),
    s => surtir(s, randomUUID(), {order_id: o.order_id, warehouse_id: W, lines: [line(rn, ln, '2'), line(rm, lm, '5')]}), EN_TRABAJOS);
  assert.equal(r1.status, 201, JSON.stringify(r1.body));
  assert.equal(r2.status, 201, JSON.stringify(r2.body));
  assert.equal(interbloqueos(), antes, 'sin interbloqueos ocultos por el reintento de runCommand');
  assert.equal((await reservation(rm)).fulfilled, '10.0000');
  assert.equal((await reservation(rn)).fulfilled, '4.0000');
  assert.equal(await onHand(lm), '90.0000');
  assert.equal(await onHand(ln), '96.0000');
});

// Expectativa de H2 (revisión 3.1): material_surtido es un tipo conocido sin consumidor activo; el dispatcher no lo selecciona
// ni lo contabiliza, en lugar de fallar hasta la cuarentena.
test('S16 evento material_surtido con contenido exacto; el dispatcher lo deja pendiente sin intentos ni efectos', async () => {
  const o = await ordenReservada([M.work()]);
  const lot = await lote(M, '100');
  const rid = o.by[M.code].id;
  const key = randomUUID();
  const r = await surtir(S.almacen, key, {order_id: o.order_id, warehouse_id: W, lines: [line(rid, lot, '7')]});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const ev = await eventOf(key);
  const [m] = await movements(key);
  assert.equal(ev.schema_version, '1');
  assert.equal(ev.actor_id, S.almacen.user);
  assert.equal(ev.operation_id, key);
  assert.equal(ev.order_id, o.order_id);
  assert.equal(ev.id, r.body.event_id);
  const labDate = (await owner.query('SELECT (clock_timestamp() AT TIME ZONE $1)::date::text AS d', [TZ])).rows[0].d;
  assert.deepEqual(ev.content, {order_id: o.order_id, warehouse_id: W, lab_date: labDate,
    reservations: [{reservation_id: rid, work_id: o.by[M.code].work_id, sku_id: M.skuId, unit: 'g', issued: '7.0000', fulfilled: '7.0000', quantity: '20.0000',
      status: o.by[M.code].status}],
    lines: [{movement_id: m.id, reservation_id: rid, work_id: o.by[M.code].work_id, sku_id: M.skuId, lot_id: lot, quantity: '7.0000', unit: 'g'}]});
  const errors = [];
  const d = createDispatcher(runtime, config, {eventIds: [ev.id], batch: 1, onError: e => errors.push(e)});
  assert.deepEqual(await d.tick(), {events: 0, published: 0, failed: 0, quarantined: 0, delivered: 0, skipped: 0});
  assert.equal(errors.length, 0);
  const despues = (await owner.query('SELECT attempt_count,published_at,quarantined_at,next_attempt_at,last_error FROM business_events WHERE laboratory_id=$1 AND id=$2',
    [lab, ev.id])).rows[0];
  assert.equal(despues.attempt_count, 0);
  assert.equal(despues.published_at, null);
  assert.equal(despues.quarantined_at, null);
  assert.equal(despues.next_attempt_at, null);
  assert.equal(despues.last_error, null);
  assert.equal(await onHand(lot), '93.0000');
  assert.equal((await reservation(rid)).fulfilled, '7.0000');
});

// ── surtido-rules.test.js (reglas H1: P01–P17) ─────────────────────────────────────────────────────────────────────
// Cada prueba crea su propio material (receta de 10 g por unidad de trabajo) y sus lotes: E y C dependen solo de la prueba.
test('P01 E=10: A queda reservada y B faltante; B no puede surtir ni 1', async () => {
  const X = await material('10');
  const l1 = await lote(X, '10');
  const A = await ordenReservada([X.work()]), B = await ordenReservada([X.work()]);
  assert.equal(A.r.status, 'reservada');
  assert.equal(B.r.status, 'faltante');
  assert.deepEqual(await ecl(X), {e: '10.0000', c: '10.0000', l: '0'});
  await expectReject(randomUUID(), {order_id: B.order_id, warehouse_id: W, lines: [line(B.r.id, l1, '1')]}, 'COBERTURA_INSUFICIENTE', X, [l1]);
});

test('P02 y P13 una recepción elegible de 4 permite surtir 4 a la faltante, nunca 5; la faltante conserva su estado y no crea compromiso', async () => {
  const X = await material('10');
  const l1 = await lote(X, '10');
  const A = await ordenReservada([X.work()]), B = await ordenReservada([X.work()]);
  assert.equal(B.r.status, 'faltante');
  const l2 = await lote(X, '4');
  assert.deepEqual(await ecl(X), {e: '14.0000', c: '10.0000', l: '4.0000'});
  // Se pide contra l1 (10 físicas) para que el límite físico no sea el que decide: F=5 > L=4 → cobertura.
  await expectReject(randomUUID(), {order_id: B.order_id, warehouse_id: W, lines: [line(B.r.id, l1, '5')]}, 'COBERTURA_INSUFICIENTE', X, [l1, l2]);
  const key = randomUUID();
  const ok = await surtir(S.almacen, key, {order_id: B.order_id, warehouse_id: W, lines: [line(B.r.id, l2, '4')]});
  assert.equal(ok.status, 201, JSON.stringify(ok.body));
  assert.deepEqual(await reservation(B.r.id), {fulfilled: '4.0000', quantity: '10.0000', status: 'faltante'});
  assert.deepEqual(await ecl(X), {e: '10.0000', c: '10.0000', l: '0'});   // C intacto: la faltante no protege; lo entregado ya no es existencia
  assert.equal(await onHand(l2), '0.0000');
  assert.equal((await reservation(A.r.id)).status, 'reservada');
  assert.deepEqual((await custodias(key)).map(k => [k.work_id, k.assigned]), [[B.r.work_id, '4.0000']], 'los 4 quedan en la custodia del trabajo de B');
});

test('P03 dos faltantes concurrentes compiten por 4 unidades libres: el total entregado no excede 4', async () => {
  const X = await material('10');
  const l1 = await lote(X, '10');
  await ordenReservada([X.work()]);
  const B1 = await ordenReservada([X.work()]), B2 = await ordenReservada([X.work()]);
  assert.equal(B1.r.status, 'faltante');
  assert.equal(B2.r.status, 'faltante');
  await lote(X, '4');                                        // E=14, C=10 → L=4 libres
  // Ambas piden 3 contra l1 (10 físicas): la segunda no cabe por cobertura, no por existencia del lote. Órdenes distintas:
  // la segunda espera en la clave de inventario y calcula E, C y L después de la primera.
  const [r1, r2] = await race(s => surtir(s, randomUUID(), {order_id: B1.order_id, warehouse_id: W, lines: [line(B1.r.id, l1, '3')]}),
    s => surtir(s, randomUUID(), {order_id: B2.order_id, warehouse_id: W, lines: [line(B2.r.id, l1, '3')]}), EN_CLAVE_INVENTARIO);
  assert.equal(r1.status, 201, JSON.stringify(r1.body));
  assert.equal(r2.status, 409, JSON.stringify(r2.body));
  assert.equal(r2.body.code, 'COBERTURA_INSUFICIENTE');
  assert.equal(await onHand(l1), '7.0000');
  assert.equal((await reservation(B1.r.id)).fulfilled, '3.0000');
  assert.equal((await reservation(B2.r.id)).fulfilled, '0.0000');
  assert.deepEqual(await ecl(X), {e: '11.0000', c: '10.0000', l: '1.0000'});
});

test('P04 petición mixta R=5 y F=4 con E=14, C=10: acepta y deja E=5, C=5', async () => {
  const X = await material('10');
  await lote(X, '10');
  await ordenReservada([X.work()]);
  await ordenReservada([X.work()]);
  await lote(X, '4');
  assert.deepEqual(await ecl(X), {e: '14.0000', c: '10.0000', l: '4.0000'});
  // Las dos reservas anteriores son de órdenes distintas: el comando surte una orden por petición. Se prueba la mezcla con una
  // orden que tiene una reserva reservada y otra faltante (dos trabajos, misma orden).
  const Y = await material('10');
  const m1 = await lote(Y, '10');
  const AB = await ordenReservada([Y.work(), Y.work()]);   // primer trabajo: reservada (10 ≤ 10); segundo: faltante (10 > 0)
  assert.deepEqual(AB.rs.map(x => x.status).sort(), ['faltante', 'reservada']);
  const m2 = await lote(Y, '4');
  const res = AB.rs.find(x => x.status === 'reservada'), fal = AB.rs.find(x => x.status === 'faltante');
  const ok = await surtir(S.almacen, randomUUID(), {order_id: AB.order_id, warehouse_id: W, lines: [line(res.id, m1, '5'), line(fal.id, m2, '4')]});
  assert.equal(ok.status, 201, JSON.stringify(ok.body));
  assert.deepEqual(await ecl(Y), {e: '5.0000', c: '5.0000', l: '0'});
  assert.deepEqual(await reservation(res.id), {fulfilled: '5.0000', quantity: '10.0000', status: 'reservada'});
  assert.deepEqual(await reservation(fal.id), {fulfilled: '4.0000', quantity: '10.0000', status: 'faltante'});
});

test('P05 petición mixta R=5 y F=5 con E=14, C=10: rechaza sin efectos', async () => {
  const X = await material('10');
  await lote(X, '10');
  const AB = await ordenReservada([X.work(), X.work()]);
  await lote(X, '5');
  assert.ok(AB.rs.find(x => x.status === 'reservada') && AB.rs.find(x => x.status === 'faltante'));
  assert.deepEqual(await ecl(X), {e: '15.0000', c: '10.0000', l: '5.0000'});
  // E=15 aquí; el ejemplo del contrato exige E=14, C=10: se construye con lote de 4.
  const Z = await material('10');
  const n1 = await lote(Z, '10');
  const AB3 = await ordenReservada([Z.work(), Z.work()]);
  const n2 = await lote(Z, '4');
  const res3 = AB3.rs.find(x => x.status === 'reservada'), fal3 = AB3.rs.find(x => x.status === 'faltante');
  assert.deepEqual(await ecl(Z), {e: '14.0000', c: '10.0000', l: '4.0000'});
  const rej = await expectReject(randomUUID(), {order_id: AB3.order_id, warehouse_id: W, lines: [line(res3.id, n1, '5'), line(fal3.id, n2, '4'), line(fal3.id, n1, '1')]},
    'COBERTURA_INSUFICIENTE', Z, [n1, n2]);
  assert.match(rej.body.message, /E=14\.0000.*C=10\.0000.*R=5\.0000.*F=5\.0000/);
});

test('P06 varias líneas y lotes se agregan por reserva, por posición y por SKU', async () => {
  const X = await material('10');
  const l1 = await lote(X, '6'), l2 = await lote(X, '8');
  const A = await ordenReservada([X.work()]);
  assert.equal(A.r.status, 'reservada');
  // Por posición: 3+3 al lote de 6 cabe físicamente, pero las dos reservas son faltantes (L=4 tras A): F=6 > L=4.
  const AB = await ordenReservada([X.work(), X.work()]);
  const [x, y] = AB.rs;
  assert.deepEqual([x.status, y.status], ['faltante', 'faltante']);
  await expectReject(randomUUID(), {order_id: AB.order_id, warehouse_id: W, lines: [line(x.id, l1, '3'), line(y.id, l1, '3')]}, 'COBERTURA_INSUFICIENTE', X, [l1, l2]);
  const r = await surtir(S.almacen, randomUUID(), {order_id: A.order_id, warehouse_id: W, lines: [line(A.r.id, l1, '6'), line(A.r.id, l2, '4')]});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.deepEqual(await reservation(A.r.id), {fulfilled: '10.0000', quantity: '10.0000', status: 'surtida'});
  assert.equal(await onHand(l1), '0.0000');
  assert.equal(await onHand(l2), '4.0000');
  assert.deepEqual(await ecl(X), {e: '4.0000', c: '0', l: '4.0000'});
});

test('P07 lote vencido: no respalda una nueva reservada y no admite surtido', async () => {
  const X = await material('10');
  const old = await lote(X, '10');
  const restaurar = await caducidad(old, '2020-01-01');
  try {
    const A = await ordenReservada([X.work()]);
    assert.equal(A.r.status, 'faltante');
    assert.deepEqual(await ecl(X), {e: '0', c: '0', l: '0'});
    const r = await surtir(S.almacen, randomUUID(), {order_id: A.order_id, warehouse_id: W, lines: [line(A.r.id, old, '1')]});
    assert.equal(r.status, 409, JSON.stringify(r.body));
    assert.equal(r.body.code, 'LOTE_NO_ELEGIBLE');
    assert.match(r.body.message, /vencid/);
    assert.equal(await onHand(old), '10.0000');
    assert.equal(await custodiasDeOrden(A.order_id), 0);
  } finally {await restaurar();}
});

test('P08 lote sin fecha: mismo resultado, con error explícito', async () => {
  const X = await material('10');
  const nd = await lote(X, '10');
  const restaurar = await caducidad(nd, null);
  try {
    const A = await ordenReservada([X.work()]);
    assert.equal(A.r.status, 'faltante');
    const r = await surtir(S.almacen, randomUUID(), {order_id: A.order_id, warehouse_id: W, lines: [line(A.r.id, nd, '1')]});
    assert.equal(r.status, 409, JSON.stringify(r.body));
    assert.equal(r.body.code, 'LOTE_NO_ELEGIBLE');
    assert.match(r.body.message, /sin fecha de vencimiento/);
    assert.equal(await onHand(nd), '10.0000');
  } finally {await restaurar();}
});

test('P09 lote que vence hoy es elegible; mañana no (instante controlado en la zona configurada)', async () => {
  const X = await material('10');
  const hoy = await hoyMas(0), manana = await hoyMas(1);
  const today = await lote(X, '10', {dias: 0});
  hooks.clock = () => `${hoy}T18:00:00Z`;   // 12:00 en America/Mexico_City → fecha del laboratorio = hoy
  try {
    const A = await ordenReservada([X.work()], {clock: hooks.clock});
    assert.equal(A.r.status, 'reservada');
    assert.equal((await surtir(S.almacen, randomUUID(), {order_id: A.order_id, warehouse_id: W, lines: [line(A.r.id, today, '2')]})).status, 201);
    hooks.clock = () => `${manana}T18:00:00Z`;   // 12:00 del día siguiente → el lote ya no es elegible
    const r = await surtir(S.almacen, randomUUID(), {order_id: A.order_id, warehouse_id: W, lines: [line(A.r.id, today, '2')]});
    assert.equal(r.status, 409, JSON.stringify(r.body));
    assert.equal(r.body.code, 'LOTE_NO_ELEGIBLE');
    assert.equal(await onHand(today), '8.0000');
    assert.equal((await reservation(A.r.id)).fulfilled, '2.0000');
  } finally {hooks.clock = null;}
});

test('P10 la función de fecha compartida produce la fecha correcta a ambos lados de medianoche (instantes explícitos)', async () => {
  const at = async (instant, tz) => (await runtime.query(labDateSql, [instant, tz])).rows[0].lab_date;
  assert.equal(await at('2026-09-27T05:59:59Z', 'America/Mexico_City'), '2026-09-26');
  assert.equal(await at('2026-09-27T06:00:00Z', 'America/Mexico_City'), '2026-09-27');
  assert.equal(await at('2026-09-27T05:59:59Z', 'Etc/UTC'), '2026-09-27');
  assert.equal(await at('2026-09-27T06:00:00Z', TZ), (await runtime.query("SELECT ('2026-09-27T06:00:00Z'::timestamptz AT TIME ZONE $1)::date::text AS d", [TZ])).rows[0].d);
  await assert.rejects(runtime.query(labDateSql, ['2026-09-27T06:00:00Z', 'Zona/Inexistente']));
});

test('P11 E<C por vencimiento: rechazo por déficit sin reasignar ni alterar compromisos', async () => {
  const X = await material('10');
  const hoy = await hoyMas(0), manana = await hoyMas(1);
  const soon = await lote(X, '10', {dias: 0}), later = await lote(X, '3');
  hooks.clock = () => `${hoy}T18:00:00Z`;
  try {
    const A = await ordenReservada([X.work()], {clock: hooks.clock});
    assert.equal(A.r.status, 'reservada');                   // E=13, C=10
    hooks.clock = () => `${manana}T18:00:00Z`;               // E=3 < C=10
    assert.deepEqual(await ecl(X, manana), {e: '3.0000', c: '10.0000', l: '0'});
    const r = await surtir(S.almacen, randomUUID(), {order_id: A.order_id, warehouse_id: W, lines: [line(A.r.id, later, '1')]});
    assert.equal(r.status, 409, JSON.stringify(r.body));
    assert.equal(r.body.code, 'COBERTURA_INSUFICIENTE');
    assert.deepEqual(await reservation(A.r.id), {fulfilled: '0.0000', quantity: '10.0000', status: 'reservada'});
    assert.equal(await onHand(soon), '10.0000');
    assert.equal(await onHand(later), '3.0000');
  } finally {hooks.clock = null;}
});

test('P12 parcial de reservada: conserva estado y reduce su pendiente protegido', async () => {
  const X = await material('10');
  const l1 = await lote(X, '10');
  const A = await ordenReservada([X.work()]);
  const key = randomUUID();
  assert.equal((await surtir(S.almacen, key, {order_id: A.order_id, warehouse_id: W, lines: [line(A.r.id, l1, '4')]})).status, 201);
  assert.deepEqual(await reservation(A.r.id), {fulfilled: '4.0000', quantity: '10.0000', status: 'reservada'});
  assert.deepEqual(await ecl(X), {e: '6.0000', c: '6.0000', l: '0'});
  assert.deepEqual((await custodias(key)).map(k => [k.delivered, k.assigned, k.consumed]), [['4.0000', '4.0000', '0.0000']]);
});

test('P14 surtido completo: surtida; un intento posterior se rechaza', async () => {
  const X = await material('10');
  const l1 = await lote(X, '10');
  const A = await ordenReservada([X.work()]);
  assert.equal((await surtir(S.almacen, randomUUID(), {order_id: A.order_id, warehouse_id: W, lines: [line(A.r.id, l1, '10')]})).status, 201);
  assert.deepEqual(await reservation(A.r.id), {fulfilled: '10.0000', quantity: '10.0000', status: 'surtida'});
  const r = await surtir(S.almacen, randomUUID(), {order_id: A.order_id, warehouse_id: W, lines: [line(A.r.id, l1, '1')]});
  assert.equal(r.status, 409);
  assert.equal(r.body.code, 'RESERVA_NO_SURTIBLE');
});

test('P15 replay concurrente con la misma clave: un único efecto', async () => {
  const X = await material('10');
  const l1 = await lote(X, '10');
  const A = await ordenReservada([X.work()]);
  const key = randomUUID(), payload = {order_id: A.order_id, warehouse_id: W, lines: [line(A.r.id, l1, '3')]};
  const rs = await replayConcurrente(8, key, payload);
  assert.equal(rs.length, 8);
  for (const r of rs) assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(new Set(rs.map(r => JSON.stringify(r.body))).size, 1);
  assert.equal(await movementsOf(key), 1);
  assert.equal(await onHand(l1), '7.0000');
  assert.equal((await reservation(A.r.id)).fulfilled, '3.0000');
  assert.equal((await custodias(key)).length, 1);
});

test('P16 fallo tras el primer movimiento: rollback de todos los efectos', async () => {
  const X = await material('10');
  const l1 = await lote(X, '5'), l2 = await lote(X, '5');
  const A = await ordenReservada([X.work()]);
  const key = randomUUID();
  hooks.after = ({index}) => {if (index === 1) throw new Error('fallo sintético H1');};
  try {
    assert.equal((await surtir(S.almacen, key, {order_id: A.order_id, warehouse_id: W, lines: [line(A.r.id, l1, '2'), line(A.r.id, l2, '2')]})).status, 503);
  } finally {hooks.after = null;}
  assert.equal(await movementsOf(key), 0);
  assert.equal(await onHand(l1), '5.0000');
  assert.equal(await onHand(l2), '5.0000');
  assert.deepEqual(await reservation(A.r.id), {fulfilled: '0.0000', quantity: '10.0000', status: 'reservada'});
  assert.equal((await owner.query("SELECT count(*)::int AS n FROM business_events WHERE laboratory_id=$1 AND operation_id=$2 AND type='material_surtido'", [lab, key])).rows[0].n, 0);
  assert.equal(await custodiasDeOrden(A.order_id), 0);
});

test('P17 peticiones multilínea inversas bajo solapamiento: respetan el protocolo de bloqueos', async () => {
  const X1 = await material('10'), X2 = await material('10');
  const a1 = await lote(X1, '10'), a2 = await lote(X2, '10');
  const A = await ordenReservada([X1.work(), X2.work()]);
  assert.deepEqual(A.rs.map(x => x.status), ['reservada', 'reservada']);
  const [x, y] = A.rs;
  const loteDe = r => (r.sku_id === X1.skuId ? a1 : a2);
  const antes = interbloqueos();
  const [r1, r2] = await race(s => surtir(s, randomUUID(), {order_id: A.order_id, warehouse_id: W, lines: [line(x.id, loteDe(x), '2'), line(y.id, loteDe(y), '2')]}),
    s => surtir(s, randomUUID(), {order_id: A.order_id, warehouse_id: W, lines: [line(y.id, loteDe(y), '2'), line(x.id, loteDe(x), '2')]}), EN_TRABAJOS);
  assert.equal(r1.status, 201, JSON.stringify(r1.body));
  assert.equal(r2.status, 201, JSON.stringify(r2.body));
  assert.equal(interbloqueos(), antes, 'sin interbloqueos ocultos por el reintento de runCommand');
  assert.equal((await reservation(x.id)).fulfilled, '4.0000');
  assert.equal((await reservation(y.id)).fulfilled, '4.0000');
  assert.equal(await onHand(a1), '6.0000');
  assert.equal(await onHand(a2), '6.0000');
});
