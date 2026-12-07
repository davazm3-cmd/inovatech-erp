import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import {owner, sesion, nuevaApp, cliente, capturarOrden, ordenAprobadaYReservada, procesarEventos, config, USERS, ALMACEN_PRINCIPAL} from './helpers.js';
import {createApp} from '../src/app.js';
import {createDispatcher, defaultConsumers} from '../src/dispatcher.js';
import {registerSurtido} from '../src/surtido.js';
import {labDateSql, evaluationInstant} from '../src/stock-availability.js';
import {ApiError} from '../src/security.js';
import {poolRuntime} from '../src/conexiones.js';

// Núcleo del surtido en el perfil erp, portado de la suite heredada (apps/api/test): surtido-queries (Fase 3.2: consultas y
// comprobantes), surtido-close (cierre de la intención propia), surtido-closure (Z1 zona horaria, T1 agregados grandes, T2 un
// solo instante), surtido-recovery (H3: identidad completa de la operación) y surtido-review (H2 tipos sin consumidor, H3
// origen de la reserva, H4 estados deterministas). Cada prueba conserva su identificador heredado al inicio del título.
//
// Adaptaciones al perfil erp (sobre PostgreSQL real, con los comandos reales):
//  · Las órdenes son altas v2 de Recepción; la reserva nace al APROBAR (D1): capturar → aprobar → procesar el evento.
//  · Sin usuarios ni concesiones fabricados: Almacén, Coordinación y Administración tienen inventario.surtir con alcance de
//    laboratorio; Recepción no lo tiene. En erp toda concesión es de alcance laboratorio (semilla 010 y admin_define_role de la
//    migración 020), así que los casos heredados de «surtir con alcance de otro dentista» no existen aquí y no se portan.
//  · Material propio y determinista, por la vía real: un artículo nuevo (guardarArticulo) en la receta de una variante
//    sembrada (publicarReceta, D9) y lotes por la recepción real. Al final se restaura la receta sintética de la variante, como
//    recetas-referencia, para no cambiar la demanda que esperan las demás suites.
//  · El surtido entrega a la custodia de producción del trabajo (040): se comprueba además la custodia de cada entrega.
//  · Los estados que solo se fabrican a mano (reserva con origen alterado, evento de tipo desconocido, consumidor que falla)
//    existen solo dentro de una transacción que se revierte: el código real corre dentro con el rol del runtime.
let app, http, runtime;
const S = {};
const lab = config.labId, W = ALMACEN_PRINCIPAL, TZ = config.laboratoryTimezone;
const sufijo = randomUUID().slice(0, 6).toUpperCase();
let seq = 0;
// Variante sembrada cuya receta se apunta al material propio de cada prueba (removible, como el fixture heredado) y otra cuya
// receta no se toca (órdenes que solo necesitan un evento orden_enviada real).
const VARIANTE = 'Prótesis total · EJEMPLO', OTRA = 'Rebase de prótesis · EJEMPLO';
let variante, recetaOriginal, recetaCambiada = false, PRODUCCION;
const nombre = {};

before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  runtime = poolRuntime(config, {max: 6});
  for (const u of ['recepcion', 'coordinador', 'almacen', 'admin']) S[u] = await sesion(u);
  for (const u of Object.keys(S)) nombre[u] = (await owner.query('SELECT display_name FROM users WHERE laboratory_id=$1 AND id=$2', [lab, USERS[u]])).rows[0].display_name;
  variante = (await owner.query(`SELECT ci.id,cv.version AS item_version FROM catalog_items ci
    JOIN catalog_item_versions cv ON (cv.laboratory_id,cv.item_id,cv.version)=(ci.laboratory_id,ci.id,ci.current_version) WHERE ci.laboratory_id=$1 AND cv.display_name=$2`,
  [lab, VARIANTE])).rows[0];
  recetaOriginal = (await owner.query(`SELECT l.sku_id,l.quantity::text AS quantity,l.yield_pieces::text AS yield_pieces,l.route_node,l.note FROM recipes r JOIN recipe_lines l
    ON (l.laboratory_id,l.catalog_item_id,l.catalog_item_version,l.recipe_version)=(r.laboratory_id,r.catalog_item_id,r.catalog_item_version,r.current_recipe_version)
    WHERE r.laboratory_id=$1 AND r.catalog_item_id=$2 ORDER BY l.line`, [lab, variante.id])).rows
    .map(l => Object.fromEntries(Object.entries(l).filter(([k, v]) => v !== null && !(k === 'quantity' && l.yield_pieces !== null))));
  PRODUCCION = (await owner.query("SELECT id FROM warehouses WHERE laboratory_id=$1 AND code='PRODUCCION'", [lab])).rows[0].id;
});
after(async () => {
  try {
    // Restaura la receta sintética de la variante (una versión nueva con las líneas de antes), como recetas-referencia.
    if (recetaCambiada) {
      const actual = (await owner.query('SELECT current_recipe_version AS a FROM recipes WHERE laboratory_id=$1 AND catalog_item_id=$2', [lab, variante.id])).rows[0].a;
      await owner.query("SELECT public.publish_recipe_version($1,$2,$3,$4,NULL,NULL,'Restaurar la receta sintética (prueba de surtido)',NULL,$5::jsonb,'sintetica')",
        [lab, variante.id, variante.item_version, actual, JSON.stringify(recetaOriginal)]);
    }
  } finally {await app.close(); await runtime.end(); await owner.end();}
});

// ── Utilidades ─────────────────────────────────────────────────────────────────────────────────────────────────────
// Artículo nuevo por la vía real (Almacén, guardarArticulo): nadie más lo reserva ni lo recibe.
async function articulo() {
  const code = `SUR-${sufijo}-${++seq}`, name = `Material de surtido ${sufijo}-${seq} · SINTÉTICO`;
  const r = await http.post(S.almacen, '/api/v1/inventario/articulos', {code, name, unit: 'g'});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return {skuId: r.body.sku_id, code, name};
}
// Equivalente erp del ownSku heredado: artículo propio como única línea de la receta vigente de VARIANTE (Coordinación,
// publicarReceta). Las órdenes capturadas a continuación congelan esa receta en su evento orden_enviada.
async function materialPropio(perUnit) {
  const sku = await articulo();
  const v = (await http.get(S.coordinador, `/api/v1/produccion/recetas/${variante.id}`)).body;
  const r = await http.post(S.coordinador, `/api/v1/produccion/recetas/${variante.id}`, {expected_version: v.recipe_version,
    reason: `Material propio de la prueba de surtido ${sufijo} (sintético)`, notes: null, lines: [{sku_id: sku.skuId, quantity: perUnit}]});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  recetaCambiada = true;
  return sku;
}
// Lote nuevo por la recepción real (Almacén). Por defecto al almacén principal y con vencimiento explícito (regla H1-C).
async function lote(skuId, quantity, {expira = '2099-12-31', almacen = W} = {}) {
  const code = `LS-${sufijo}-${++seq}`;
  const r = await http.post(S.almacen, '/api/v1/inventario/recepciones', {contract_version: '1', warehouse_id: almacen, reference: `SURTIDO ${sufijo}`,
    lines: [{sku_id: skuId, new_lot: {code, expires_at: expira}, quantity}]});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return {id: r.body.lines[0].lot_id, code};
}
const reservasDe = async orderId => (await owner.query(`SELECT r.id,r.work_id,r.sku_id,r.status,r.warehouse_id,r.quantity::text AS quantity,r.fulfilled::text AS fulfilled,
    w.position FROM stock_reservations r JOIN works w ON (w.laboratory_id,w.id)=(r.laboratory_id,r.work_id) WHERE r.laboratory_id=$1 AND r.order_id=$2 ORDER BY w.position,r.id`,
[lab, orderId])).rows;
const eventoDe = async orderId => (await owner.query("SELECT * FROM business_events WHERE laboratory_id=$1 AND order_id=$2 AND type='orden_enviada' ORDER BY sequence LIMIT 1",
  [lab, orderId])).rows[0];
// Orden real de VARIANTE (un trabajo por cantidad): alta v2, aprobación (D1) y evento procesado por el consumidor real.
async function reservar(cantidades = ['1']) {
  const o = await ordenAprobadaYReservada(http, runtime, S, {works: cantidades.map(quantity => ({variant: VARIANTE, quantity}))});
  return {order_id: o.orderId, rs: await reservasDe(o.orderId), event: await eventoDe(o.orderId)};
}
// Orden solo capturada (sin aprobar ni procesar), con su evento orden_enviada pendiente.
async function capturada(variant = OTRA) {
  const o = await capturarOrden(http, S.recepcion, {variant});
  return {order_id: o.orderId, event: await eventoDe(o.orderId)};
}
const surtir = (user, key, payload) => http.post(user, '/api/v1/inventario/surtidos', {contract_version: '1', ...payload}, {key});
// Consulta con o sin sesión; `text` es el cuerpo serializado para buscar fugas de datos.
async function consultar(user, url) {
  if (user) {
    const r = await http.get(user, url);
    return {...r, text: JSON.stringify(r.body)};
  }
  const r = await app.inject({url});
  return {status: r.statusCode, body: r.json(), text: r.body};
}
const recuperar = (user, key) => consultar(user, `/api/v1/inventario/surtidos/${key}`);
const comprobante = (user, eventId) => consultar(user, `/api/v1/inventario/comprobantes/${eventId}`);
const cerrar = (user, key, orderId) => http.post(user, `/api/v1/inventario/surtidos/${key}/cerrar`,
  {contract_version: '1', order_id: orderId, reason: 'Solicitud perdida; cerrar clave antes de volver a capturar'});
const isText = v => typeof v === 'string' && /^(0|[1-9][0-9]*)(\.[0-9]+)?$/.test(v);
// 040: cada entrega queda en la custodia de producción del trabajo, asignada (no consumida) por lo surtido.
const custodias = async movementIds => (await owner.query(`SELECT delivery_movement_id AS movement_id,order_id,work_id,sku_id,lot_id,warehouse_id,
    delivered::text AS delivered,assigned::text AS assigned,consumed::text AS consumed FROM inventory_delivery_custody
  WHERE laboratory_id=$1 AND delivery_movement_id=ANY($2::uuid[]) ORDER BY delivery_movement_id`, [lab, movementIds])).rows;
// Espera (hasta 2.5 s) a que alguna sesión del runtime en ESTA base quede bloqueada por `pid`.
async function esperarBloqueadaPor(pid, que) {
  const inicio = Date.now();
  while (!(await owner.query(`SELECT 1 FROM pg_stat_activity WHERE datname=current_database() AND usename='innovatech_api'
    AND pg_blocking_pids(pid) @> ARRAY[$1::int]`, [pid])).rowCount) {
    if (Date.now() - inicio > 2500) throw new Error(que);
    await new Promise(r => setTimeout(r, 20));
  }
}
// Transacción del dueño que se REVIERTE al final. Lo que solo puede fabricarse a mano (y dejaría la auditoría de inventario
// o el outbox en rojo) existe solo dentro de ella. El código real (comando o despachador) corre dentro con el rol del runtime:
// cada transacción suya (BEGIN … COMMIT/ROLLBACK) es un SAVEPOINT de esta, así ve lo fabricado y nada sobrevive.
async function revertida(fn) {
  const c = await owner.connect();
  try {
    await c.query('BEGIN');
    let n = 0;
    const pool = {async connect() {
      const sp = `codigo_real_${++n}`;
      return {
        async query(sql, params) {
          const s = typeof sql === 'string' ? sql.trim() : null;
          if (s === 'BEGIN') {await c.query(`SAVEPOINT ${sp}`); await c.query("SELECT set_config('innovatech.laboratory_id',$1,true)", [lab]); return c.query('SET LOCAL ROLE innovatech_api');}
          if (s === 'COMMIT') {await c.query(`RELEASE SAVEPOINT ${sp}`); return c.query('RESET ROLE');}
          if (s === 'ROLLBACK') {await c.query(`ROLLBACK TO SAVEPOINT ${sp}`); return c.query(`RELEASE SAVEPOINT ${sp}`);}
          return c.query(sql, params);
        },
        release() {},
      };
    }};
    return await fn(c, pool);
  } finally {await c.query('ROLLBACK').catch(() => {}); c.release();}
}
// surtirMaterial real (mismo registerSurtido y mismo manejo de errores que la app) sobre un pool dado.
async function appSurtido(pool) {
  const a = Fastify({logger: false});
  await a.register(cookie);
  a.setErrorHandler((e, req, reply) => {
    const status = e instanceof ApiError ? e.status : e.statusCode === 400 ? 400 : 503;
    reply.code(status).send({code: e instanceof ApiError ? e.code : status === 400 ? 'DATOS_INVALIDOS' : 'SERVICIO_NO_DISPONIBLE', message: e.message});
  });
  registerSurtido(a, pool, config);
  return a;
}
async function surtirEn(a, user, key, payload) {
  const r = await a.inject({method: 'POST', url: '/api/v1/inventario/surtidos', payload: {contract_version: '1', ...payload},
    headers: {cookie: `innovatech_session=${user.token}`, origin: config.origin, 'x-csrf-token': user.csrf, 'idempotency-key': key}});
  return {status: r.statusCode, body: r.json()};
}

// ═══ surtido-queries.test.js · Fase 3.2 · consultas del flujo de surtido ═══════════════════════════════════════════════
test('A01 y A05 el autorizado consulta las reservas de una orden de su alcance; cantidades como texto según contrato', async () => {
  const {skuId, code, name} = await materialPropio('10');
  await lote(skuId, '25');
  const o = await reservar(['1', '2']);          // 10 (reservada: 10 ≤ 25) y 20 (faltante: 20 > 15)
  const r = await consultar(S.almacen, `/api/v1/inventario/ordenes/${o.order_id}/reservas`);
  assert.equal(r.status, 200, r.text);
  const body = r.body;
  assert.deepEqual(Object.keys(body).sort(), ['evaluated_at', 'lab_date', 'order_id', 'reservations', 'timezone']);
  assert.equal(body.order_id, o.order_id);
  assert.equal(body.timezone, 'America/Mexico_City');
  assert.match(body.lab_date, /^\d{4}-\d{2}-\d{2}$/);
  assert.ok(!Number.isNaN(Date.parse(body.evaluated_at)));
  assert.deepEqual(body.reservations.map(x => ({...x, warehouse_name: undefined})), [
    {reservation_id: o.rs[0].id, work_id: o.rs[0].work_id, work_position: 1, sku_id: skuId, sku_code: code, sku_name: name, unit: 'g', warehouse_id: W,
      warehouse_code: 'ALMACEN-PRINCIPAL', warehouse_name: undefined, quantity: '10.0000', fulfilled: '0.0000', pending: '10.0000', status: 'reservada'},
    {reservation_id: o.rs[1].id, work_id: o.rs[1].work_id, work_position: 2, sku_id: skuId, sku_code: code, sku_name: name, unit: 'g', warehouse_id: W,
      warehouse_code: 'ALMACEN-PRINCIPAL', warehouse_name: undefined, quantity: '20.0000', fulfilled: '0.0000', pending: '20.0000', status: 'faltante'}]);
  for (const x of body.reservations) for (const k of ['quantity', 'fulfilled', 'pending']) assert.ok(isText(x[k]), k);
  // Sin datos internos: ni sesión, ni operaciones, ni auditoría.
  assert.ok(!/csrf|token_hash|request_hash|last_error|attempt_count/.test(r.text));
});

test('A02 y A03 sin permiso o sin sesión no se accede a ninguna consulta (erp: sin el caso de alcance de otro dentista)', async () => {
  const {skuId} = await materialPropio('10');
  await lote(skuId, '25');
  const o = await reservar();
  const key = randomUUID();
  assert.equal((await surtir(S.almacen, key, {order_id: o.order_id, warehouse_id: W, lines: [{reservation_id: o.rs[0].id, lot_id: (await lote(skuId, '5')).id, quantity: '1'}]})).status, 201);
  const eventId = (await owner.query("SELECT id FROM business_events WHERE operation_id=$1 AND type='material_surtido'", [key])).rows[0].id;
  const urls = [`/api/v1/inventario/ordenes/${o.order_id}/reservas`, `/api/v1/inventario/ordenes/${o.order_id}/lotes?sku_id=${skuId}&warehouse_id=${W}`,
    `/api/v1/inventario/ordenes/${o.order_id}/surtidos`, `/api/v1/inventario/comprobantes/${eventId}`];
  for (const url of urls) {
    // Recepción captura y lee órdenes, pero no tiene inventario.surtir.
    const r = await consultar(S.recepcion, url);
    assert.equal(r.status, 403, `${url} ${r.text}`);
    assert.equal(r.body.code, 'NO_AUTORIZADO');
    assert.ok(!r.text.includes(skuId));
    assert.equal((await consultar(null, url)).status, 401, url);
    assert.equal((await consultar(S.almacen, url)).status, 200, url);
  }
  // Recuperación (Fase 3.2 H3): identidad completa. Sin permiso, 403; con permiso pero sin operación propia con esa clave,
  // unknown sin revelar nada del surtido ajeno; el emisor la recupera.
  const recovery = `/api/v1/inventario/surtidos/${key}`;
  assert.equal((await consultar(S.recepcion, recovery)).status, 403);
  assert.equal((await consultar(null, recovery)).status, 401);
  const foreign = await consultar(S.coordinador, recovery);
  assert.equal(foreign.status, 202);
  assert.deepEqual(foreign.body, {status: 'unknown', operation_id: key, code: 'DESCONOCIDA_O_EN_CURSO'});
  assert.equal((await consultar(S.almacen, recovery)).body.receipt.event_id, eventId);
  // Sin el permiso no se revela si la orden existe: mismo 403 para una orden inexistente.
  assert.equal((await consultar(S.recepcion, `/api/v1/inventario/ordenes/${randomUUID()}/reservas`)).status, 403);
  assert.equal((await consultar(S.almacen, `/api/v1/inventario/ordenes/${randomUUID()}/reservas`)).status, 404);
});

test('A04 identificadores incompatibles o mal formados se rechazan', async () => {
  const a = await materialPropio('10');
  await lote(a.skuId, '25');
  const o = await reservar();
  const b = await articulo();                    // SKU que no está en ninguna reserva de la orden
  const otherWarehouse = randomUUID();
  for (const [name, url, status, code] of [
    ['SKU de otra orden', `/api/v1/inventario/ordenes/${o.order_id}/lotes?sku_id=${b.skuId}&warehouse_id=${W}`, 422, 'SURTIDO_INCONSISTENTE'],
    ['almacén ajeno a la reserva', `/api/v1/inventario/ordenes/${o.order_id}/lotes?sku_id=${a.skuId}&warehouse_id=${otherWarehouse}`, 422, 'SURTIDO_INCONSISTENTE'],
    ['sku_id mal formado', `/api/v1/inventario/ordenes/${o.order_id}/lotes?sku_id=x&warehouse_id=${W}`, 400, 'DATOS_INVALIDOS'],
    ['filtro desconocido', `/api/v1/inventario/ordenes/${o.order_id}/lotes?sku_id=${a.skuId}&warehouse_id=${W}&laboratory_id=${randomUUID()}`, 400, 'DATOS_INVALIDOS'],
    ['orden mal formada', '/api/v1/inventario/ordenes/no-uuid/reservas', 400, 'DATOS_INVALIDOS'],
    ['límite fuera de rango', `/api/v1/inventario/ordenes/${o.order_id}/surtidos?limit=500`, 400, 'DATOS_INVALIDOS'],
    ['cursor inválido', `/api/v1/inventario/ordenes/${o.order_id}/surtidos?cursor=abc`, 400, 'DATOS_INVALIDOS'],
    ['operación mal formada', '/api/v1/inventario/surtidos/no-uuid', 400, 'DATOS_INVALIDOS'],
  ]) {
    const r = await consultar(S.almacen, url);
    assert.equal(r.status, status, `${name}: ${r.text}`);
    assert.equal(r.body.code, code, name);
  }
});

test('A06 lotes vigentes, vencidos y sin fecha con elegibilidad correcta; E, C y L una sola vez por clave', async () => {
  const {skuId, code, name} = await materialPropio('10');
  // La recepción real no admite lotes vencidos ni sin fecha (regla 016): se reciben vigentes y el dueño fija después su
  // vencimiento (como custodia-produccion); se restauran al final. El lote sin existencia en el principal se recibe en otro
  // almacén: en la clave consultada no tiene saldo.
  const good = await lote(skuId, '25', {expira: '2099-12-31'}), old = await lote(skuId, '7', {expira: '2099-12-30'}),
    nodate = await lote(skuId, '3', {expira: '2099-12-29'}), empty = await lote(skuId, '1', {expira: '2098-01-01', almacen: PRODUCCION});
  await owner.query("UPDATE stock_lots SET expires_at='2020-01-01' WHERE laboratory_id=$1 AND id=$2", [lab, old.id]);
  await owner.query('UPDATE stock_lots SET expires_at=NULL WHERE laboratory_id=$1 AND id=$2', [lab, nodate.id]);
  try {
    const o = await reservar();                  // E=25 (solo el vigente), reservada 10 → C=10, L=15
    const r = await consultar(S.almacen, `/api/v1/inventario/ordenes/${o.order_id}/lotes?sku_id=${skuId}&warehouse_id=${W}`);
    assert.equal(r.status, 200, r.text);
    const body = r.body;
    assert.deepEqual(body.key, {warehouse_id: W, sku_id: skuId, sku_code: code, sku_name: name, unit: 'g', usable: '25.0000', committed: '10.0000', free: '15.0000'});
    assert.equal(body.timezone, 'America/Mexico_City');
    const by = Object.fromEntries(body.lots.map(l => [l.lot_id, l]));
    assert.deepEqual(by[good.id], {lot_id: good.id, code: good.code, expires_at: '2099-12-31', on_hand: '25.0000', eligible: true, ineligible_reason: null});
    assert.deepEqual(by[old.id], {lot_id: old.id, code: old.code, expires_at: '2020-01-01', on_hand: '7.0000', eligible: false, ineligible_reason: 'vencido el 1 ene 2020'});
    assert.deepEqual(by[nodate.id], {lot_id: nodate.id, code: nodate.code, expires_at: null, on_hand: '3.0000', eligible: false, ineligible_reason: 'sin fecha de vencimiento'});
    assert.deepEqual(by[empty.id], {lot_id: empty.id, code: empty.code, expires_at: '2098-01-01', on_hand: '0', eligible: true, ineligible_reason: null});
    assert.equal(body.lots.length, 4);
    // Ningún lote repite L ni lleva disponibilidad propia.
    for (const l of body.lots) assert.deepEqual(Object.keys(l).sort(), ['code', 'eligible', 'expires_at', 'ineligible_reason', 'lot_id', 'on_hand']);
  } finally {
    await owner.query("UPDATE stock_lots SET expires_at='2099-12-30' WHERE laboratory_id=$1 AND id=$2", [lab, old.id]);
    await owner.query("UPDATE stock_lots SET expires_at='2099-12-29' WHERE laboratory_id=$1 AND id=$2", [lab, nodate.id]);
  }
});

test('A07, A08 y A09 el comprobante coincide con movimientos y evento persistidos, no cambia con surtidos posteriores y no depende de published_at', async () => {
  const {skuId, code, name} = await materialPropio('10');
  const l1 = await lote(skuId, '6'), l2 = await lote(skuId, '20');
  const o = await reservar();
  const rid = o.rs[0].id;
  const key = randomUUID();
  assert.equal((await surtir(S.almacen, key, {order_id: o.order_id, warehouse_id: W, lines: [{reservation_id: rid, lot_id: l1.id, quantity: '2.5'},
    {reservation_id: rid, lot_id: l2.id, quantity: '1.25'}]})).status, 201);
  const first = await recuperar(S.almacen, key);
  assert.equal(first.status, 200, first.text);
  const receipt = first.body.receipt;
  assert.equal(first.body.status, 'confirmed');
  // Contra lo persistido.
  const movements = (await owner.query('SELECT id,lot_id,(-quantity)::text AS q,unit,work_id,order_id,actor_id FROM stock_movements WHERE operation_id=$1 ORDER BY id', [key])).rows;
  const event = (await owner.query("SELECT * FROM business_events WHERE operation_id=$1 AND type='material_surtido'", [key])).rows[0];
  assert.equal(event.published_at, null);
  assert.equal(receipt.dispatch.published, false);           // A09: diferido y consultable
  assert.equal(receipt.event_id, event.id);
  assert.equal(receipt.operation_id, key);
  assert.equal(receipt.order_id, o.order_id);
  assert.equal(new Date(receipt.issued_at).toISOString(), event.created_at.toISOString());
  assert.equal(receipt.lab_date, event.content.lab_date);
  assert.deepEqual(receipt.actor, {user_id: USERS.almacen, display_name: nombre.almacen});
  assert.deepEqual(receipt.warehouse, {warehouse_id: W, code: 'ALMACEN-PRINCIPAL', display_name: receipt.warehouse.display_name});
  assert.deepEqual(receipt.lines.map(l => [l.movement_id, l.lot_id, l.quantity, l.unit, l.work_id]).sort(), movements.map(m => [m.id, m.lot_id, m.q, m.unit, m.work_id]).sort());
  assert.deepEqual(receipt.lines.map(l => [l.lot_code, l.quantity, l.sku_code, l.reservation_id, l.lot_expires_at, l.work_position]).sort(),
    [[l1.code, '2.5000', code, rid, '2099-12-31', 1], [l2.code, '1.2500', code, rid, '2099-12-31', 1]].sort());
  assert.deepEqual(receipt.reservations, [{reservation_id: rid, work_id: o.rs[0].work_id, sku_id: skuId, sku_code: code, sku_name: name, unit: 'g', issued: '3.7500',
    fulfilled_after: '3.7500', quantity: '10.0000', status_after: 'reservada'}]);
  assert.deepEqual(event.content.lines.map(l => l.movement_id).sort(), movements.map(m => m.id).sort());
  // 040 (erp): cada movimiento entregó a la custodia de producción del trabajo, asignado y sin consumir.
  assert.deepEqual(await custodias(movements.map(m => m.id)), [...movements].sort((x, y) => (x.id < y.id ? -1 : 1)).map(m => ({movement_id: m.id, order_id: o.order_id,
    work_id: o.rs[0].work_id, sku_id: skuId, lot_id: m.lot_id, warehouse_id: W, delivered: m.q, assigned: m.q, consumed: '0.0000'})));
  // DTO explícito: sin datos internos de la operación ni del outbox.
  assert.deepEqual(Object.keys(receipt).sort(), ['actor', 'dispatch', 'event_id', 'issued_at', 'lab_date', 'lines', 'operation_id', 'order_id', 'reservations', 'warehouse']);
  assert.ok(!/request_hash|attempt_count|last_error|csrf|synthetic/.test(first.text));
  // A08: un surtido posterior no altera el comprobante anterior.
  const key2 = randomUUID();
  assert.equal((await surtir(S.almacen, key2, {order_id: o.order_id, warehouse_id: W, lines: [{reservation_id: rid, lot_id: l2.id, quantity: '6.25'}]})).status, 201);
  assert.equal((await owner.query('SELECT fulfilled::text AS f,status FROM stock_reservations WHERE id=$1', [rid])).rows[0].f, '10.0000');
  const again = await recuperar(S.almacen, key);
  assert.deepEqual(again.body.receipt, receipt);
  const second = (await recuperar(S.almacen, key2)).body.receipt;
  assert.deepEqual(second.reservations.map(r => [r.issued, r.fulfilled_after, r.status_after]), [['6.2500', '10.0000', 'surtida']]);
  // Rechazo terminal y operación desconocida: mismo vocabulario que la recuperación existente.
  const rejectedKey = randomUUID();
  assert.equal((await surtir(S.almacen, rejectedKey, {order_id: o.order_id, warehouse_id: W, lines: [{reservation_id: rid, lot_id: l2.id, quantity: '1'}]})).status, 409);
  const rejected = await recuperar(S.almacen, rejectedKey);
  assert.equal(rejected.status, 200);
  assert.deepEqual(rejected.body, {status: 'rejected', operation_id: rejectedKey, code: 'RESERVA_NO_SURTIBLE', message: rejected.body.message});
  const unknown = await recuperar(S.almacen, randomUUID());
  assert.equal(unknown.status, 202);
  assert.equal(unknown.body.status, 'unknown');
});

test('A10 el listado de comprobantes pagina con orden estable del más reciente al más antiguo', async () => {
  const {skuId} = await materialPropio('10');
  const l1 = await lote(skuId, '50');
  const o = await reservar();
  const keys = [];
  for (const q of ['1', '2', '3']) {
    const k = randomUUID();
    keys.push(k);
    assert.equal((await surtir(S.almacen, k, {order_id: o.order_id, warehouse_id: W, lines: [{reservation_id: o.rs[0].id, lot_id: l1.id, quantity: q}]})).status, 201);
  }
  const seen = [];
  let cursor = null, pages = 0;
  do {
    const r = await consultar(S.almacen, `/api/v1/inventario/ordenes/${o.order_id}/surtidos?limit=2${cursor ? `&cursor=${cursor}` : ''}`);
    assert.equal(r.status, 200, r.text);
    const page = r.body;
    assert.ok(page.items.length <= 2);
    seen.push(...page.items);
    cursor = page.next_cursor;
    assert.ok(++pages <= 3);
  } while (cursor);
  assert.deepEqual(seen.map(i => i.operation_id), [...keys].reverse());
  assert.deepEqual(Object.keys(seen[0]).sort(), ['actor_name', 'event_id', 'issued_at', 'lines', 'operation_id']);
  assert.equal(seen[0].actor_name, nombre.almacen);
  assert.equal(seen[0].lines, 1);
  const all = (await consultar(S.almacen, `/api/v1/inventario/ordenes/${o.order_id}/surtidos`)).body;
  assert.equal(all.items.length, 3);
  assert.equal(all.next_cursor, null);
});

// ═══ surtido-close.test.js · cierre de la intención propia (dos actores pueden usar la misma clave) ═══════════════════
// Almacén y Coordinación tienen inventario.surtir con alcance de laboratorio; Recepción no lo tiene.
test('C01 cierre persistente sin payload: replay del cierre y petición tardía no surten; otro actor conserva su clave', async () => {
  const s = await materialPropio('10');
  const l = await lote(s.skuId, '40');
  const o = await reservar();
  const key = randomUUID();
  const closed = await cerrar(S.almacen, key, o.order_id);
  assert.equal(closed.status, 200, JSON.stringify(closed.body));
  assert.equal(closed.body.status, 'closed');
  assert.deepEqual((await cerrar(S.almacen, key, o.order_id)).body, closed.body);
  assert.equal((await recuperar(S.almacen, key)).body.status, 'closed');
  const payload = {order_id: o.order_id, warehouse_id: W, lines: [{reservation_id: o.rs[0].id, lot_id: l.id, quantity: '3'}]};
  const late = await surtir(S.almacen, key, payload);
  assert.equal(late.status, 409, JSON.stringify(late.body));
  assert.equal(late.body.code, 'OPERACION_CERRADA');
  assert.equal((await owner.query('SELECT count(*)::int n FROM stock_movements WHERE actor_id=$1 AND operation_id=$2', [USERS.almacen, key])).rows[0].n, 0);
  assert.equal((await owner.query('SELECT count(*)::int n FROM operations WHERE actor_id=$1 AND operation_id=$2', [USERS.almacen, key])).rows[0].n, 0);
  assert.equal((await surtir(S.coordinador, key, payload)).status, 201);
  const c = await runtime.connect();
  try {
    await c.query('BEGIN');
    await assert.rejects(c.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash) VALUES($1,$2,$3,'surtirMaterial','direct-synthetic')",
      [lab, USERS.almacen, key]), e => e.code === 'P0C01');
  } finally {await c.query('ROLLBACK'); c.release();}
  await assert.rejects(runtime.query('DELETE FROM surtido_intent_closures WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3', [lab, USERS.almacen, key]));
});

test('C02 cierre no cancela un surtido confirmado ni cambia un rechazo terminal; exige sesión, CSRF y permiso (erp: sin alcance por dentista)', async () => {
  const s = await materialPropio('10');
  const l = await lote(s.skuId, '40');
  const o = await reservar();
  const key = randomUUID();
  const payload = {order_id: o.order_id, warehouse_id: W, lines: [{reservation_id: o.rs[0].id, lot_id: l.id, quantity: '3'}]};
  assert.equal((await surtir(S.almacen, key, payload)).status, 201);
  const existing = await cerrar(S.almacen, key, o.order_id);
  assert.equal(existing.status, 200, JSON.stringify(existing.body));
  assert.equal(existing.body.status, 'confirmed');
  assert.equal((await owner.query('SELECT count(*)::int n FROM surtido_intent_closures WHERE actor_id=$1 AND operation_id=$2', [USERS.almacen, key])).rows[0].n, 0);
  const rejectedKey = randomUUID();
  await surtir(S.almacen, rejectedKey, {...payload, lines: [{...payload.lines[0], quantity: '11'}]});
  assert.equal((await cerrar(S.almacen, rejectedKey, o.order_id)).body.status, 'rejected');
  assert.equal((await cerrar(S.recepcion, randomUUID(), o.order_id)).status, 403);
  const noCsrf = await app.inject({method: 'POST', url: `/api/v1/inventario/surtidos/${randomUUID()}/cerrar`, headers: {cookie: `innovatech_session=${S.almacen.token}`},
    payload: {contract_version: '1', order_id: o.order_id, reason: 'ensayo'}});
  assert.equal(noCsrf.statusCode, 403);
});

const surtirEnCliente = (h, key, payload) => h.post(S.almacen, '/api/v1/inventario/surtidos', {contract_version: '1', ...payload}, {key});
test('C03 un surtido en curso gana: el cierre espera su clave y recupera confirmado tras el COMMIT', async () => {
  const s = await materialPropio('10');
  const l = await lote(s.skuId, '40');
  const o = await reservar();
  const key = randomUUID();
  let release, entered, pid;
  const gate = new Promise(r => {release = r;}), arrived = new Promise(r => {entered = r;});
  const a = await nuevaApp({afterMovement: async ({client}) => {pid = (await client.query('SELECT pg_backend_pid() pid')).rows[0].pid; entered(); await gate;}});
  const h = cliente(a);
  let issuing, closing;
  const deadline = setTimeout(() => release(), 4000);
  try {
    issuing = surtirEnCliente(h, key, {order_id: o.order_id, warehouse_id: W, lines: [{reservation_id: o.rs[0].id, lot_id: l.id, quantity: '3'}]});
    await Promise.race([arrived, new Promise((_, reject) => setTimeout(() => reject(new Error('no llegó al movimiento')), 3000))]);
    closing = cerrar(S.almacen, key, o.order_id);
    await esperarBloqueadaPor(pid, 'el cierre no esperó la clave en curso');
    release();
    const [posted, closed] = await Promise.all([issuing, closing]);
    assert.equal(posted.status, 201, JSON.stringify(posted.body));
    assert.equal(closed.body.status, 'confirmed', JSON.stringify(closed.body));
  } finally {clearTimeout(deadline); release(); await Promise.allSettled([issuing, closing]); await a.close();}
  assert.equal((await owner.query('SELECT count(*)::int n FROM stock_movements WHERE actor_id=$1 AND operation_id=$2', [USERS.almacen, key])).rows[0].n, 1);
});

test('C04 el cierre gana bajo solapamiento: el POST espera al cierre y luego se rechaza sin movimientos', async () => {
  const s = await materialPropio('10');
  const l = await lote(s.skuId, '40');
  const o = await reservar();
  const key = randomUUID();
  const c = await runtime.connect();
  let posting;
  try {
    await c.query('BEGIN');
    const pid = (await c.query('SELECT pg_backend_pid() pid')).rows[0].pid;
    await c.query("INSERT INTO surtido_intent_closures(laboratory_id,actor_id,operation_id,order_id,reason) VALUES($1,$2,$3,$4,'carrera sintética cierre primero')",
      [lab, USERS.almacen, key, o.order_id]);
    posting = surtir(S.almacen, key, {order_id: o.order_id, warehouse_id: W, lines: [{reservation_id: o.rs[0].id, lot_id: l.id, quantity: '3'}]});
    await esperarBloqueadaPor(pid, 'el POST no esperó al cierre');
    await c.query('COMMIT');
    const r = await posting;
    assert.equal(r.status, 409, JSON.stringify(r.body));
    assert.equal(r.body.code, 'OPERACION_CERRADA');
  } finally {await c.query('ROLLBACK'); c.release(); await Promise.allSettled([posting]);}
  assert.equal((await owner.query('SELECT count(*)::int n FROM stock_movements WHERE actor_id=$1 AND operation_id=$2', [USERS.almacen, key])).rows[0].n, 0);
});

// ═══ surtido-closure.test.js · cierre de la Fase 3.1: Z1, T1 y T2 ═════════════════════════════════════════════════════
const line = (reservation_id, lot_id, quantity) => ({reservation_id, lot_id, quantity});
// Pool real con espía del SQL emitido por la aplicación; restaura el cliente al liberarlo.
function spyPool(seen) {
  return {async connect() {
    const c = await runtime.connect();
    const query = c.query, release = c.release;
    c.query = (sql, args) => {seen.push(String(sql)); return query.call(c, sql, args);};
    c.release = (...a) => {c.query = query; c.release = release; return release.apply(c, a);};
    return c;
  }};
}
function lockThenInstant(seen, what) {
  const locks = seen.map((s, i) => (s.includes('stock_key_lock') ? i : -1)).filter(i => i >= 0);
  const rowLocks = seen.map((s, i) => (s.includes('FROM stock_balances WHERE (laboratory_id,sku_id,lot_id,warehouse_id)') && s.includes('FOR UPDATE') ? i : -1)).filter(i => i >= 0);
  // Sentencias que derivan la fecha de evaluación (AT TIME ZONE). La selección del dispatcher también usa clock_timestamp()
  // para su backoff; esa no deriva lab_date y no es objeto de T2.
  const instants = seen.map((s, i) => (s.includes('AT TIME ZONE') ? i : -1)).filter(i => i >= 0);
  assert.ok(locks.length >= 1, `${what}: sin advisory locks`);
  assert.ok(rowLocks.length >= 1, `${what}: sin bloqueo de saldos`);
  assert.equal(instants.length, 1, `${what}: exactamente una sentencia deriva la fecha de evaluación`);
  assert.equal(seen[instants[0]].split('clock_timestamp').length - 1, 1, `${what}: clock_timestamp() aparece una sola vez en la sentencia`);
  assert.ok(instants[0] > Math.max(...locks, ...rowLocks), `${what}: el instante se captura después de los bloqueos de inventario`);
}

test('Z1 la zona operativa confirmada es America/Mexico_City; sin zona válida el servidor no arranca ni evalúa fechas', async () => {
  assert.equal(TZ, 'America/Mexico_City');
  for (const bad of [undefined, null, '', 'Zona/Inexistente', 'UTC+6', 'CST']) {
    await assert.rejects(createApp({...config, laboratoryTimezone: bad}).then(a => a.close().then(() => {throw new Error(`arrancó con zona ${bad}`);})), /ZONA_HORARIA/,
      `arranque con ${bad}`);
  }
  const c = await runtime.connect();
  try {await assert.rejects(evaluationInstant(c, {...config, laboratoryTimezone: undefined}), /ZONA_HORARIA_NO_CONFIGURADA/);} finally {c.release();}
});

async function verifyBigIssue(o, l1, l2, key, response, expectedStatusBefore) {
  assert.equal(response.status, 201, JSON.stringify(response.body));
  assert.deepEqual(response.body.reservations.map(r => [r.issued, r.fulfilled, r.quantity, r.status]),
    [['6000000000.0000', '6000000000.0000', '6000000000.0000', 'surtida'], ['6000000000.0000', '6000000000.0000', '6000000000.0000', 'surtida']]);
  // Desde otra conexión: movimientos, saldos, reservas y evento.
  assert.deepEqual((await owner.query('SELECT quantity::text AS q FROM stock_movements WHERE operation_id=$1 ORDER BY id', [key])).rows.map(r => r.q),
    ['-6000000000.0000', '-6000000000.0000']);
  assert.deepEqual((await owner.query('SELECT on_hand::text AS v FROM stock_balances WHERE lot_id=ANY($1::uuid[]) ORDER BY lot_id', [[l1, l2]])).rows.map(r => r.v), ['0.0000', '0.0000']);
  assert.deepEqual((await owner.query('SELECT fulfilled::text AS f,status FROM stock_reservations WHERE order_id=$1 ORDER BY id', [o.order_id])).rows,
    [{f: '6000000000.0000', status: 'surtida'}, {f: '6000000000.0000', status: 'surtida'}]);
  const ev = (await owner.query("SELECT content FROM business_events WHERE operation_id=$1 AND type='material_surtido'", [key])).rows[0].content;
  assert.deepEqual(ev.lines.map(l => l.quantity), ['6000000000.0000', '6000000000.0000']);
  assert.deepEqual(ev.reservations.map(r => r.issued), ['6000000000.0000', '6000000000.0000']);
  assert.equal((await owner.query("SELECT (sum((l->>'quantity')::numeric))::text AS t FROM jsonb_array_elements($1::jsonb) l", [JSON.stringify(ev.lines)])).rows[0].t, '12000000000.0000');
  assert.deepEqual(o.rs.map(r => r.status), [expectedStatusBefore, expectedStatusBefore]);
  // 040 (erp): las dos entregas quedan en custodia de producción con su cantidad exacta.
  const k = await custodias(response.body.movements.map(m => m.movement_id));
  assert.deepEqual(k.map(x => [x.delivered, x.assigned, x.consumed]), [['6000000000.0000', '6000000000.0000', '0.0000'], ['6000000000.0000', '6000000000.0000', '0.0000']]);
}
test('T1-R dos reservas reservada del mismo SKU: cada cantidad cabe en numeric(14,4), la suma R=12000000000.0000 no; el surtido se acepta exacto', async () => {
  const {skuId} = await materialPropio('6000000000');
  const l1 = (await lote(skuId, '6000000000')).id, l2 = (await lote(skuId, '6000000000')).id;   // E=12000000000 antes de reservar
  const o = await reservar(['1', '1']);
  assert.deepEqual(o.rs.map(r => [r.quantity, r.status]), [['6000000000.0000', 'reservada'], ['6000000000.0000', 'reservada']]);
  const key = randomUUID();
  const r = await surtir(S.almacen, key, {order_id: o.order_id, warehouse_id: W, lines: [line(o.rs[0].id, l1, '6000000000'), line(o.rs[1].id, l2, '6000000000')]});
  await verifyBigIssue(o, l1, l2, key, r, 'reservada');
});
test('T1-F dos reservas faltante del mismo SKU con existencia libre posterior: F=12000000000.0000 se acepta exacto', async () => {
  const {skuId} = await materialPropio('6000000000');
  const o = await reservar(['1', '1']);                                          // E=0 al reservar → faltante
  assert.deepEqual(o.rs.map(r => [r.quantity, r.status]), [['6000000000.0000', 'faltante'], ['6000000000.0000', 'faltante']]);
  const l1 = (await lote(skuId, '6000000000')).id, l2 = (await lote(skuId, '6000000000')).id;   // después: E=12000000000, C=0, L=12000000000
  const key = randomUUID();
  const r = await surtir(S.almacen, key, {order_id: o.order_id, warehouse_id: W, lines: [line(o.rs[0].id, l1, '6000000000'), line(o.rs[1].id, l2, '6000000000')]});
  await verifyBigIssue(o, l1, l2, key, r, 'faltante');
});
test('T1 las cantidades individuales fuera del contrato siguen rechazándose; una cobertura insuficiente con sumas grandes también', async () => {
  const {skuId} = await materialPropio('6000000000');
  const o = await reservar(['1', '1']);
  const l1 = (await lote(skuId, '6000000000')).id, l2 = (await lote(skuId, '5000000000')).id;
  for (const q of ['10000000000', '12000000000.0000', '9999999999.99999', '1e10']) {
    const r = await surtir(S.almacen, randomUUID(), {order_id: o.order_id, warehouse_id: W, lines: [line(o.rs[0].id, l1, q)]});
    assert.equal(r.status, 422, `${q}: ${JSON.stringify(r.body)}`);
    assert.equal(r.body.code, 'SURTIDO_INCONSISTENTE');
  }
  // Se piden 6e9 + 6e9 a dos faltantes con E=11e9: el lote de 5e9 no alcanza y se rechaza por posición.
  const over = await surtir(S.almacen, randomUUID(), {order_id: o.order_id, warehouse_id: W, lines: [line(o.rs[0].id, l1, '6000000000'), line(o.rs[1].id, l2, '6000000000')]});
  assert.equal(over.status, 409, JSON.stringify(over.body));
  assert.equal(over.body.code, 'EXISTENCIA_INSUFICIENTE');
  assert.deepEqual((await owner.query('SELECT on_hand::text AS v FROM stock_balances WHERE lot_id=ANY($1::uuid[]) ORDER BY on_hand', [[l1, l2]])).rows.map(r => r.v),
    ['5000000000.0000', '6000000000.0000']);
});

test('T2a sin instante inyectado: at y lab_date salen del mismo instante, en la zona confirmada', async () => {
  const c = await runtime.connect();
  try {
    const antes = (await c.query('SELECT clock_timestamp() AS t')).rows[0].t;
    const {at, lab_date} = await evaluationInstant(c, config);
    const despues = (await c.query('SELECT clock_timestamp() AS t')).rows[0].t;
    assert.ok(at >= antes && at <= despues, 'el instante devuelto está entre las dos lecturas del reloj');
    assert.equal(lab_date, (await c.query('SELECT ($1::timestamptz AT TIME ZONE $2)::date::text AS d', [at, 'America/Mexico_City'])).rows[0].d);
  } finally {c.release();}
  assert.equal(labDateSql.split('clock_timestamp').length - 1, 1, 'una sola evaluación del reloj en la consulta');
  assert.match(labDateSql, /MATERIALIZED/);
});
test('T2b dos lados de medianoche en America/Mexico_City, y T2c rechazo de zona inválida', async () => {
  const at = async (instant, tz) => (await runtime.query(labDateSql, [instant, tz])).rows[0];
  assert.equal((await at('2026-09-27T05:59:59Z', TZ)).lab_date, '2026-09-26');
  assert.equal((await at('2026-09-27T06:00:00Z', TZ)).lab_date, '2026-09-27');
  const injected = await at('2026-09-27T06:00:00Z', TZ);
  assert.equal(injected.at.toISOString(), '2026-09-27T06:00:00.000Z');
  await assert.rejects(runtime.query(labDateSql, ['2026-09-27T06:00:00Z', 'Zona/Inexistente']), /time zone/);
});
test('T2d el consumidor de reservas y surtirMaterial capturan el instante después de lockStockKeys, una sola vez', async () => {
  const {skuId} = await materialPropio('10');
  const l1 = (await lote(skuId, '10')).id;
  // Consumidor real sobre un pool espía: la orden se aprueba antes (D1) y su evento lo procesa el despachador espiado.
  const {orderId} = await capturarOrden(http, S.recepcion, {variant: VARIANTE});
  const d = (await http.get(S.coordinador, `/api/v1/tablero/ordenes/${orderId}`)).body;
  const q = (await http.get(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/cotizacion`)).body;
  assert.equal((await http.post(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/aprobacion`, {expected_revision: d.revision, priority: 'normal',
    committed_due_date: q.suggested_committed_due_date, incorporar: false})).status, 200);
  const seenConsumer = [], errors = [];
  const ev = await eventoDe(orderId);
  assert.equal((await createDispatcher(spyPool(seenConsumer), config, {eventIds: [ev.id], batch: 1, onError: e => errors.push(e)}).tick()).published, 1,
    JSON.stringify(errors.map(e => e.message)));
  lockThenInstant(seenConsumer, 'consumidor de reservas');
  const rs = await reservasDe(orderId);
  // surtirMaterial real (mismo registerSurtido) sobre un Fastify de prueba cuyo pool es el espía.
  const seenIssue = [];
  const spied = await appSurtido(spyPool(seenIssue));
  try {
    const r = await surtirEn(spied, S.almacen, randomUUID(), {order_id: orderId, warehouse_id: W, lines: [line(rs[0].id, l1, '4')]});
    assert.equal(r.status, 201, JSON.stringify(r.body));
  } finally {await spied.close();}
  lockThenInstant(seenIssue, 'surtirMaterial');
  assert.equal((await owner.query('SELECT on_hand::text AS v FROM stock_balances WHERE lot_id=$1', [l1])).rows[0].v, '6.0000');
});

// ═══ surtido-recovery.test.js · H3: identidad completa de operación y comprobante compartido por event_id ═════════════
// Almacén (A) y Coordinación (B) usan EXACTAMENTE la misma clave de idempotencia, como permite el esquema; Administración (C)
// tiene alcance sobre las órdenes sin operación propia; Recepción no tiene el permiso.
test('H3a-H3f e H3i dos actores con la misma clave: cada uno recupera solo su operación; los comprobantes se comparten por event_id con alcance sobre la orden', async () => {
  const s = await materialPropio('10');
  const l1 = await lote(s.skuId, '40');
  const oa = await reservar(), ob = await reservar();
  const key = randomUUID();                                                       // MISMA clave para ambos actores
  const ra = await surtir(S.almacen, key, {order_id: oa.order_id, warehouse_id: W, lines: [{reservation_id: oa.rs[0].id, lot_id: l1.id, quantity: '3'}]});
  const rb = await surtir(S.coordinador, key, {order_id: ob.order_id, warehouse_id: W, lines: [{reservation_id: ob.rs[0].id, lot_id: l1.id, quantity: '7'}]});
  assert.equal(ra.status, 201, JSON.stringify(ra.body));
  assert.equal(rb.status, 201, JSON.stringify(rb.body));                          // H3c: ambas válidas
  const rows = (await owner.query("SELECT actor_id,order_id,status FROM operations WHERE laboratory_id=$1 AND operation_id=$2 AND command='surtirMaterial' ORDER BY created_at",
    [lab, key])).rows;
  assert.deepEqual(rows.map(r => [r.actor_id, r.order_id, r.status]), [[USERS.almacen, oa.order_id, 'confirmed'], [USERS.coordinador, ob.order_id, 'confirmed']]);
  const events = (await owner.query("SELECT id,actor_id,order_id FROM business_events WHERE laboratory_id=$1 AND operation_id=$2 AND type='material_surtido'", [lab, key])).rows;
  const ea = events.find(e => e.actor_id === USERS.almacen), eb = events.find(e => e.actor_id === USERS.coordinador);
  assert.equal(events.length, 2);
  assert.notEqual(ea.id, eb.id);
  for (let i = 0; i < 3; i++) {                                                   // H3i: repetido
    const a = await recuperar(S.almacen, key), b = await recuperar(S.coordinador, key);
    assert.equal(a.status, 200, a.text);
    assert.equal(b.status, 200, b.text);
    assert.equal(a.body.status, 'confirmed');
    assert.equal(b.body.status, 'confirmed');
    const A = a.body.receipt, B = b.body.receipt;
    assert.deepEqual([A.event_id, A.order_id, A.actor.user_id, A.operation_id, A.lines.map(l => l.quantity)], [ea.id, oa.order_id, USERS.almacen, key, ['3.0000']]);
    assert.deepEqual([B.event_id, B.order_id, B.actor.user_id, B.operation_id, B.lines.map(l => l.quantity)], [eb.id, ob.order_id, USERS.coordinador, key, ['7.0000']]);
    assert.ok(!a.text.includes(ob.order_id) && !a.text.includes(eb.id), 'A no ve nada de B');
    assert.ok(!b.text.includes(oa.order_id) && !b.text.includes(ea.id), 'B no ve nada de A');
  }
  // H3e: comprobante compartido por event_id, para quien tiene alcance sobre la orden (también otro actor).
  for (const [reader, event, order, actor, q] of [[S.coordinador, ea, oa, USERS.almacen, '3.0000'], [S.almacen, eb, ob, USERS.coordinador, '7.0000'],
    [S.admin, ea, oa, USERS.almacen, '3.0000'], [S.admin, eb, ob, USERS.coordinador, '7.0000']]) {
    const r = await comprobante(reader, event.id);
    assert.equal(r.status, 200, r.text);
    const rec = r.body.receipt;
    assert.deepEqual(Object.keys(r.body), ['receipt']);
    assert.deepEqual([rec.event_id, rec.order_id, rec.actor.user_id, rec.operation_id, rec.lines.map(l => l.quantity)], [event.id, order.order_id, actor, key, [q]]);
    assert.deepEqual(Object.keys(rec).sort(), ['actor', 'dispatch', 'event_id', 'issued_at', 'lab_date', 'lines', 'operation_id', 'order_id', 'reservations', 'warehouse']);
  }
  // H3f: sin permiso, rechazo aunque se conozca event_id (erp: no existe el caso de alcance de otro dentista).
  for (const event of [ea, eb]) {
    const r = await comprobante(S.recepcion, event.id);
    assert.equal(r.status, 403, r.text);
    assert.equal(r.body.code, 'NO_AUTORIZADO');
    assert.ok(!r.text.includes(event.id));
  }
  assert.equal((await comprobante(S.almacen, randomUUID())).status, 404);
  assert.equal((await comprobante(S.almacen, 'no-uuid')).status, 400);
  // El listado de cada orden da el event_id correcto.
  const list = (await consultar(S.admin, `/api/v1/inventario/ordenes/${oa.order_id}/surtidos`)).body;
  assert.deepEqual(list.items.map(i => [i.event_id, i.operation_id]), [[ea.id, key]]);
  // Persistido: un movimiento por actor, con su cantidad.
  assert.deepEqual((await owner.query('SELECT actor_id,order_id,(-quantity)::text AS q FROM stock_movements WHERE operation_id=$1 ORDER BY created_at', [key])).rows,
    [{actor_id: USERS.almacen, order_id: oa.order_id, q: '3.0000'}, {actor_id: USERS.coordinador, order_id: ob.order_id, q: '7.0000'}]);
});
test('H3g un actor sin operación propia no recibe como confirmada la de otro con la misma clave', async () => {
  const s = await materialPropio('10');
  const l1 = await lote(s.skuId, '40');
  const o = await reservar();
  const key = randomUUID();
  assert.equal((await surtir(S.almacen, key, {order_id: o.order_id, warehouse_id: W, lines: [{reservation_id: o.rs[0].id, lot_id: l1.id, quantity: '2'}]})).status, 201);
  for (const [who, reader] of [['admin', S.admin], ['coordinador', S.coordinador]]) {
    for (let i = 0; i < 2; i++) {
      const r = await recuperar(reader, key);
      assert.equal(r.status, 202, `${who}: ${r.text}`);
      assert.deepEqual(r.body, {status: 'unknown', operation_id: key, code: 'DESCONOCIDA_O_EN_CURSO'});
      assert.ok(!r.text.includes(o.order_id));
    }
  }
  assert.equal((await recuperar(S.recepcion, key)).status, 403);
  assert.equal((await recuperar(S.almacen, key)).body.receipt.order_id, o.order_id);
});
test('H3h rechazo propio y confirmado ajeno con la misma clave no se confunden', async () => {
  const s = await materialPropio('10');
  const l1 = await lote(s.skuId, '40');
  const oa = await reservar(), ob = await reservar();
  const key = randomUUID();
  // Coordinación confirma; Almacén, con la misma clave, recibe un rechazo terminal propio (excede el pendiente).
  assert.equal((await surtir(S.coordinador, key, {order_id: ob.order_id, warehouse_id: W, lines: [{reservation_id: ob.rs[0].id, lot_id: l1.id, quantity: '4'}]})).status, 201);
  const rejected = await surtir(S.almacen, key, {order_id: oa.order_id, warehouse_id: W, lines: [{reservation_id: oa.rs[0].id, lot_id: l1.id, quantity: '11'}]});
  assert.equal(rejected.status, 409, JSON.stringify(rejected.body));
  assert.equal(rejected.body.code, 'CANTIDAD_EXCEDE_PENDIENTE');
  for (let i = 0; i < 2; i++) {
    const a = await recuperar(S.almacen, key);
    assert.equal(a.status, 200, a.text);
    assert.deepEqual([a.body.status, a.body.operation_id, a.body.code], ['rejected', key, 'CANTIDAD_EXCEDE_PENDIENTE']);
    assert.ok(!a.text.includes(ob.order_id), 'el rechazo propio no expone el surtido ajeno');
    const b = await recuperar(S.coordinador, key);
    assert.equal(b.status, 200, b.text);
    assert.deepEqual([b.body.status, b.body.receipt.order_id, b.body.receipt.actor.user_id, b.body.receipt.lines.map(l => l.quantity)],
      ['confirmed', ob.order_id, USERS.coordinador, ['4.0000']]);
  }
  assert.equal((await owner.query("SELECT count(*)::int AS n FROM stock_movements WHERE operation_id=$1 AND movement_type='surtido'", [key])).rows[0].n, 1);
  assert.equal((await owner.query('SELECT fulfilled::text AS f FROM stock_reservations WHERE id=$1', [oa.rs[0].id])).rows[0].f, '0.0000');
});

// ═══ surtido-review.test.js · revisión de la Fase 3.1: H2, H3 y H4 ═══════════════════════════════════════════════════
const eventRow = async (id, c = owner) => (await c.query('SELECT * FROM business_events WHERE laboratory_id=$1 AND id=$2', [lab, id])).rows[0];
async function issuedEvent() {
  const {skuId} = await materialPropio('20');
  const l = await lote(skuId, '100');                                            // SKU propio: E y C controlados
  const o = await reservar();
  const r = await surtir(S.almacen, randomUUID(), {order_id: o.order_id, warehouse_id: W, lines: [{reservation_id: o.rs[0].id, lot_id: l.id, quantity: '3'}]});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return {...o, lot: l.id, surtido: await eventRow(r.body.event_id)};
}
test('H2a material_surtido es conocido sin consumidor: el dispatcher no lo selecciona ni lo contabiliza', async () => {
  const {surtido} = await issuedEvent();
  const errors = [];
  const d = createDispatcher(runtime, config, {eventIds: [surtido.id], batch: 1, onError: e => errors.push(e)});
  assert.deepEqual(await d.tick(), {events: 0, published: 0, failed: 0, quarantined: 0, delivered: 0, skipped: 0});
  assert.equal(errors.length, 0);
  const despues = await eventRow(surtido.id);
  assert.equal(despues.attempt_count, 0);
  assert.equal(despues.next_attempt_at, null);
  assert.equal(despues.published_at, null);
  assert.equal(despues.quarantined_at, null);
  assert.equal(despues.last_error, null);
});
test('H2b un evento ejecutable posterior se procesa aunque haya material_surtido anteriores pendientes', async () => {
  const {surtido} = await issuedEvent();
  // Orden posterior solo capturada: en erp su evento se valida y publica sin reservar (D1, pendiente de aprobación).
  const later = await capturada();
  assert.ok(BigInt(later.event.sequence) > BigInt(surtido.sequence));
  const errors = [];
  const d = createDispatcher(runtime, config, {eventIds: [surtido.id, later.event.id], batch: 5, onError: e => errors.push(e)});
  assert.deepEqual(await d.tick(), {events: 1, published: 1, failed: 0, quarantined: 0, delivered: 1, skipped: 0}, JSON.stringify(errors.map(e => e.message)));
  assert.ok((await eventRow(later.event.id)).published_at);
  assert.equal((await eventRow(surtido.id)).published_at, null);
  assert.equal((await eventRow(surtido.id)).attempt_count, 0);
});
test('H2c un tipo realmente desconocido conserva el error, el backoff y la contabilidad', async () => {
  const o = await capturada();
  // El evento de tipo desconocido existe solo en la transacción revertida (dejaría fallando al despachador de las demás suites).
  await revertida(async (c, pool) => {
    const id = randomUUID();
    await c.query("INSERT INTO business_events(laboratory_id,id,order_id,actor_id,operation_id,type,revision,schema_version,content) VALUES($1,$2,$3,$4,$5,'tipo_desconocido_rev',1,'1','{}')",
      [lab, id, o.order_id, o.event.actor_id, o.event.operation_id]);
    const errors = [];
    const d = createDispatcher(pool, config, {eventIds: [id], batch: 1, onError: e => errors.push(e)});
    assert.deepEqual(await d.tick(), {events: 1, published: 0, failed: 1, quarantined: 0, delivered: 0, skipped: 0});
    assert.match(errors[0].message, /TIPO_SIN_CONSUMIDOR tipo_desconocido_rev/);
    const despues = await eventRow(id, c);
    assert.equal(despues.attempt_count, 1);
    assert.ok(despues.next_attempt_at > new Date());
    assert.equal(despues.published_at, null);
  });
  await procesarEventos(runtime, o.order_id);          // limpieza: el evento real de la orden queda procesado (pendiente de aprobación)
});
test('H2d un consumidor registrado que falla conserva rollback, backoff y cuarentena al quinto intento', async () => {
  const o = await capturada();
  // La cuarentena del evento real existe solo en la transacción revertida; después se procesa con el consumidor real.
  await revertida(async (c, pool) => {
    const errors = [];
    const d = createDispatcher(pool, config, {eventIds: [o.event.id], batch: 1, onError: e => errors.push(e), consumers: {orden_enviada: [{name: 'inventory_reservation_consumer',
      async handle(cx) {
        await cx.query("INSERT INTO event_deliveries(laboratory_id,event_id,consumer,outcome) VALUES($1,$2,'efecto_parcial_rev','{}')", [lab, o.event.id]);
        throw new Error('fallo sintético H2d');
      }}]}});
    for (let i = 1; i <= 5; i++) {
      if (i > 1) await c.query('UPDATE business_events SET next_attempt_at=clock_timestamp() WHERE id=$1', [o.event.id]);   // vence el backoff del propio fixture
      const s = await d.tick();
      assert.equal(s.events, 1, `intento ${i}`);
      const row = await eventRow(o.event.id, c);
      assert.equal(row.attempt_count, i);
      assert.match(row.last_error, /fallo sintético H2d/);
      assert.equal((await c.query('SELECT count(*)::int AS n FROM event_deliveries WHERE event_id=$1', [o.event.id])).rows[0].n, 0, `efecto revertido en intento ${i}`);
      if (i < 5) {
        assert.equal(row.quarantined_at, null);
        assert.ok(row.next_attempt_at > new Date());
      } else {
        assert.ok(row.quarantined_at);
        assert.equal(row.next_attempt_at, null);
        assert.equal(s.quarantined, 1);
      }
    }
    assert.deepEqual(await d.tick(), {events: 0, published: 0, failed: 0, quarantined: 0, delivered: 0, skipped: 0});
  });
  await procesarEventos(runtime, o.order_id);
});
test('H2e un material_surtido pendiente se procesa al registrar un consumidor con efecto verificable, sin reescribir su contenido', async () => {
  const {surtido, lot} = await issuedEvent();
  const antes = JSON.stringify(surtido.content);
  const consumers = {...defaultConsumers, material_surtido: [{name: 'rev31_totales_surtidos', async handle(c, cfg, ev) {
    // Efecto: total surtido calculado en numeric desde el contenido congelado, persistido en la entrega.
    const total = (await c.query("SELECT sum((l->>'quantity')::numeric)::text AS t FROM jsonb_array_elements($1::jsonb) l", [JSON.stringify(ev.content.lines)])).rows[0].t;
    return {status: 'totalizado', issued_total: total, lot_ids: ev.content.lines.map(l => l.lot_id)};
  }}]};
  // El consumidor de ensayo no existe en el producto: su entrega vive solo en la transacción revertida.
  await revertida(async (c, pool) => {
    const errors = [];
    const d = createDispatcher(pool, config, {eventIds: [surtido.id], batch: 1, onError: e => errors.push(e), consumers});
    assert.deepEqual(await d.tick(), {events: 1, published: 1, failed: 0, quarantined: 0, delivered: 1, skipped: 0}, JSON.stringify(errors.map(e => e.message)));
    const despues = await eventRow(surtido.id, c);
    assert.ok(despues.published_at);
    assert.equal(despues.attempt_count, 0);
    assert.equal(JSON.stringify(despues.content), antes);
    const delivery = (await c.query('SELECT consumer,outcome FROM event_deliveries WHERE event_id=$1', [surtido.id])).rows;
    assert.deepEqual(delivery, [{consumer: 'rev31_totales_surtidos', outcome: {status: 'totalizado', issued_total: '3.0000', lot_ids: [lot]}}]);
  });
});

// H3: estados inconsistentes que solo puede fabricar el dueño: un evento de origen adicional (publicado) con snapshot alterado
// y una reserva que lo referencia. Existen solo en la transacción revertida (RESERVA_ORIGEN los marcaría en la auditoría).
async function craftedReservation(c, order, realEvent, contentPatch, skuId, warehouseId = W) {
  const evId = randomUUID();
  const content = {...realEvent.content, ...contentPatch};
  await c.query("INSERT INTO business_events(laboratory_id,id,order_id,actor_id,operation_id,type,revision,schema_version,content,published_at) VALUES($1,$2,$3,$4,$5,'orden_enviada',2,'2',$6,now())",
    [lab, evId, realEvent.order_id, realEvent.actor_id, realEvent.operation_id, content]);
  const workId = (await c.query('SELECT id FROM works WHERE laboratory_id=$1 AND order_id=$2 ORDER BY position LIMIT 1', [lab, order])).rows[0].id;
  const rid = randomUUID();
  await c.query("INSERT INTO stock_reservations(laboratory_id,id,order_id,work_id,sku_id,warehouse_id,quantity,unit,status,source_event_id) VALUES($1,$2,$3,$4,$5,$6,20,'g','reservada',$7)",
    [lab, rid, order, workId, skuId, warehouseId, evId]);
  return {reservation_id: rid, event_id: evId};
}
const snapshotState = async (c, reservationIds, lots) => ({
  movements: (await c.query('SELECT count(*)::int AS n FROM stock_movements WHERE laboratory_id=$1 AND lot_id=ANY($2::uuid[])', [lab, lots])).rows[0].n,
  balances: (await c.query('SELECT lot_id,on_hand::text AS on_hand FROM stock_balances WHERE laboratory_id=$1 AND lot_id=ANY($2::uuid[]) ORDER BY lot_id', [lab, lots])).rows,
  reservations: (await c.query('SELECT id,fulfilled::text AS fulfilled,status FROM stock_reservations WHERE laboratory_id=$1 AND id=ANY($2::uuid[]) ORDER BY id', [lab, reservationIds])).rows,
  surtidos: (await c.query("SELECT count(*)::int AS n FROM business_events WHERE laboratory_id=$1 AND type='material_surtido' AND order_id=ANY(SELECT order_id FROM stock_reservations WHERE id=ANY($2::uuid[]))",
    [lab, reservationIds])).rows[0].n,
});
async function expectOriginReject(c, surtidor, order, rid, lot, detail) {
  const antes = await snapshotState(c, [rid], [lot]);
  const key = randomUUID();
  const r = await surtirEn(surtidor, S.almacen, key, {order_id: order, warehouse_id: W, lines: [{reservation_id: rid, lot_id: lot, quantity: '1'}]});
  assert.equal(r.status, 422, `${detail}: ${JSON.stringify(r.body)}`);
  assert.equal(r.body.code, 'ORIGEN_INCONSISTENTE', detail);
  assert.deepEqual(await snapshotState(c, [rid], [lot]), antes, `${detail}: efectos tras el rechazo`);
  const op = (await c.query('SELECT status,result FROM operations WHERE laboratory_id=$1 AND operation_id=$2', [lab, key])).rows[0];
  assert.equal(op.status, 'rejected');
  assert.equal(op.result.code, 'ORIGEN_INCONSISTENTE');
}
test('H3a caso coherente: reserva, solicitud y snapshot de origen coinciden y el surtido se acepta', async () => {
  const {skuId} = await materialPropio('20');
  const l = await lote(skuId, '50');
  const o = await reservar();
  assert.equal(o.rs[0].warehouse_id, W);
  assert.equal(o.event.content.warehouse_id, W);
  const r = await surtir(S.almacen, randomUUID(), {order_id: o.order_id, warehouse_id: W, lines: [{reservation_id: o.rs[0].id, lot_id: l.id, quantity: '2'}]});
  assert.equal(r.status, 201, JSON.stringify(r.body));
});
test('H3b reserva y solicitud coinciden, pero el snapshot de origen apunta a otro almacén existente: rechazo sin efectos', async () => {
  const sku = await articulo();
  const l = await lote(sku.skuId, '50');
  const o = await capturada();
  await revertida(async (c, pool) => {
    const otherWarehouse = randomUUID();
    await c.query("INSERT INTO warehouses(laboratory_id,id,code,display_name) VALUES($1,$2,$3,'Almacén fixture REV 3.1 · SINTÉTICO')", [lab, otherWarehouse, `ALMACEN-REV-${otherWarehouse.slice(0, 8)}`]);
    const {reservation_id} = await craftedReservation(c, o.order_id, o.event, {warehouse_id: otherWarehouse}, sku.skuId);
    const surtidor = await appSurtido(pool);
    try {await expectOriginReject(c, surtidor, o.order_id, reservation_id, l.id, 'snapshot con otro almacén');} finally {await surtidor.close();}
  });
  await procesarEventos(runtime, o.order_id);
});
test('H3c snapshot sin destino válido, origen de otra orden y origen inexistente', async () => {
  const sku = await articulo();
  const l = await lote(sku.skuId, '50');
  // Una orden por caso: stock_reservations es única por (trabajo, SKU).
  const a = await capturada(), b = await capturada(), o = await capturada(), other = await capturada(), fresh = await capturada();
  await revertida(async (c, pool) => {
    const surtidor = await appSurtido(pool);
    try {
      const missing = await craftedReservation(c, a.order_id, a.event, {warehouse_id: undefined}, sku.skuId);
      await expectOriginReject(c, surtidor, a.order_id, missing.reservation_id, l.id, 'snapshot sin warehouse_id');
      const bogus = await craftedReservation(c, b.order_id, b.event, {warehouse_id: 'no-es-uuid'}, sku.skuId);
      await expectOriginReject(c, surtidor, b.order_id, bogus.reservation_id, l.id, 'snapshot con warehouse_id inválido');
      const foreign = await craftedReservation(c, o.order_id, other.event, {}, sku.skuId);   // reserva de la orden o cuyo origen es el evento de otra orden
      await expectOriginReject(c, surtidor, o.order_id, foreign.reservation_id, l.id, 'origen de otra orden');
    } finally {await surtidor.close();}
  });
  // Origen inexistente: la clave foránea lo impide al insertar la reserva; se muestra el rechazo real (nada se escribe).
  await assert.rejects(owner.query("INSERT INTO stock_reservations(laboratory_id,id,order_id,work_id,sku_id,warehouse_id,quantity,unit,status,source_event_id) SELECT $1,$2,$3,id,$4,$5,1,'g','reservada',$6 FROM works WHERE order_id=$3 LIMIT 1",
    [lab, randomUUID(), fresh.order_id, sku.skuId, W, randomUUID()]), e => e.code === '23503');
  for (const x of [a, b, o, other, fresh]) await procesarEventos(runtime, x.order_id);
});

test('H4 fixtures deterministas: una reserva nace reservada y otra faltante por el flujo real; el parcial autorizado por el contrato se surte', async () => {
  const {skuId} = await materialPropio('20');
  const l = await lote(skuId, '30');                // disponible 30; la primera orden reserva 20 → reservada
  const first = await reservar();
  assert.deepEqual(first.rs.map(r => [r.sku_id, r.quantity, r.status]), [[skuId, '20.0000', 'reservada']]);
  const second = await reservar();                  // disponible 30−20=10 < 20 → faltante
  assert.deepEqual(second.rs.map(r => [r.sku_id, r.quantity, r.status]), [[skuId, '20.0000', 'faltante']]);
  // Surtido parcial de la 'reservada': definido por el contrato (quantity ≤ pendiente; estado sin cambio).
  const r = await surtir(S.almacen, randomUUID(), {order_id: first.order_id, warehouse_id: W, lines: [{reservation_id: first.rs[0].id, lot_id: l.id, quantity: '5'}]});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.deepEqual(r.body.reservations.map(x => [x.fulfilled, x.status]), [['5.0000', 'reservada']]);
  assert.equal((await owner.query('SELECT on_hand::text AS v FROM stock_balances WHERE lot_id=$1', [l.id])).rows[0].v, '25.0000');
  // La política de surtido de la 'faltante' (H1-B) está pendiente de decisión: aquí solo se verifica la preparación.
  assert.equal((await owner.query('SELECT status FROM stock_reservations WHERE id=$1', [second.rs[0].id])).rows[0].status, 'faltante');
});
