import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {owner, sesion, nuevaApp, cliente, capturarOrden, aprobarOrden, procesarEventos, config, pagosYCostos} from './helpers.js';

// AUD-57 (decisión de David del 2026-10-07): el costo de una orden cancelada cuenta en la fecha en que se registra, como las notas
// de crédito (AUD-25): sale en el «costo de órdenes canceladas» de ese periodo y no cambia un periodo ya informado. Lo registrado
// antes de la cancelación cuenta en la fecha de la cancelación (antes no era costo de una cancelada). El destajo sigue la regla de
// la columna Mano de obra (AUD-58) y cuenta en la fecha en que se registra la participación. Sobre PostgreSQL real con los
// comandos reales (aprobación, surtido, consumo, avance, cancelación, resolución de lo entregado y registro de destajo); para
// llevar un hecho a un periodo anterior se cambia su instante con SQL de dueño en la base del arnés, solo en esa transacción y
// con los disparadores suspendidos (como ingreso-neto-periodos.test.js). Periodos: P2 = los últimos 30 días (incluye hoy), P1 =
// los 30 anteriores y P0 = los 30 anteriores a P1. Datos sintéticos: órdenes nuevas de CLN-001 (paciente «· SINTÉTICO»).
let app, http, runtime;
const S = {};
const lab = config.labId;
const tz = config.laboratoryTimezone;
const sufijo = randomUUID().slice(0, 6).toUpperCase();
let seq = 0;
const CON_PAGOS = ['finanzas'];
before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  runtime = new pg.Pool(config.db);
  for (const u of ['admin', 'finanzas', 'recepcion', 'coordinador', 'almacen', 'tecnico']) S[u] = await sesion(u);
  // DEC-5: «Pagos y costos» a Finanzas, como lo haría el administrador del laboratorio (comando real); la nómina ya la lee.
  await pagosYCostos(http, S.admin, CON_PAGOS);
  // Usuario SINTÉTICO con finanzas.leer y nómina, sin costos de inventario: ve el destajo y no el material.
  const role = randomUUID(), user = randomUUID();
  await owner.query('INSERT INTO roles(laboratory_id,id,label) VALUES($1,$2,$3)', [lab, role, `Prueba AUD-57 ${role.slice(0, 6)} · SINTÉTICO`]);
  for (const p of ['finanzas.leer', 'nomina.leer']) {
    await owner.query("INSERT INTO role_permissions(id,laboratory_id,role_id,permission,scope,dentist_id) VALUES($1,$2,$3,$4,'laboratorio',NULL)", [randomUUID(), lab, role, p]);
  }
  await owner.query('INSERT INTO users(laboratory_id,id,display_name) VALUES($1,$2,$3)', [lab, user, 'Lector AUD-57 · SINTÉTICO']);
  await owner.query('INSERT INTO user_roles(laboratory_id,user_id,role_id) VALUES($1,$2,$3)', [lab, user, role]);
  S.lectorNomina = await sesion(user);
});
after(async () => {await pagosYCostos(http, S.admin, CON_PAGOS, false); await app.close(); await runtime.end(); await owner.end();});

const ok = (r, status = 200) => {assert.equal(r.status, status, JSON.stringify(r.body)); return r.body;};
const uno = async (sql, args = []) => (await owner.query(sql, args)).rows[0];
const mas = async (...v) => (await uno('SELECT coalesce(sum(x::numeric),0)::numeric(14,2)::text AS s FROM unnest($1::text[]) x', [v])).s;
const hoyMas = async dias => (await uno('SELECT ((clock_timestamp() AT TIME ZONE $1)::date+$2::int)::text AS d', [tz, dias])).d;
async function periodos() {
  return {hoy: await hoyMas(0), p2: {desde: await hoyMas(-29), hasta: await hoyMas(0)}, p1: {desde: await hoyMas(-59), hasta: await hoyMas(-30)},
    p0: {desde: await hoyMas(-89), hasta: await hoyMas(-60)}};
}
const rentabilidad = async (who, p) => ok(await http.get(who, `/api/v1/finanzas/rentabilidad/ordenes?actualizar=1&desde=${p.desde}&hasta=${p.hasta}`));
const costoDe = (r, orderId) => r.costo_canceladas.items.find(i => i.order_id === orderId);
// Totales comparables del costo de canceladas (las cifras del periodo; la custodia es el estado vigente y se compara aparte).
const cifras = c => ({ordenes: c.ordenes, material: c.material, movimientos: c.movimientos, sin_costo: c.movimientos_sin_costo, mano_obra: c.mano_obra,
  participaciones: c.participaciones, pendientes: c.participaciones_pendientes, total: c.total});
// Material cargado a la orden con la función de Inventarios (oráculo independiente de dominio/rentabilidad.js), opcionalmente
// solo de un tipo de cargo y registrado en una ventana de fechas del laboratorio.
const materialDe = (orderId, metodo, {kind = null, desde = null, hasta = null} = {}) => uno(`SELECT coalesce(round(sum(quantity*unit_cost),2),0)::numeric(14,2)::text AS v,
    count(*)::int AS n FROM inventory_material_charges($1,$3::text) WHERE order_id=$2 AND ($4::text IS NULL OR kind=$4)
    AND ($5::date IS NULL OR (at AT TIME ZONE $7)::date>=$5::date) AND ($6::date IS NULL OR (at AT TIME ZONE $7)::date<=$6::date)`,
[lab, orderId, metodo, kind, desde, hasta, tz]);

// Orden de CLN-001 aprobada (con `aprobar`, por omisión Coordinación) y con su demanda reservada (D1: la reserva nace al aprobar).
async function ordenNueva({incorporar = false, aprobar = null} = {}) {
  const {orderId, workIds} = await capturarOrden(http, S.recepcion, {customerCode: 'CLN-001', patient: `Paciente AUD-57 ${sufijo}-${++seq} · SINTÉTICO`});
  const ap = aprobar ? await aprobar(orderId) : await aprobarOrden(http, S.coordinador, orderId, {incorporar});
  await procesarEventos(runtime, orderId);
  const folio = (await uno('SELECT folio FROM order_admin WHERE laboratory_id=$1 AND order_id=$2', [lab, orderId])).folio;
  const unidad = (await owner.query('SELECT id,code,revision::text AS revision FROM production_units WHERE laboratory_id=$1 AND order_id=$2', [lab, orderId])).rows[0] ?? null;
  return {orderId, workId: workIds[0], folio, unidad, ap};
}
// Entrega a la custodia de producción el colorante reservado del trabajo (lote nuevo recibido en el almacén de la reserva).
async function surtirColorante(o) {
  const res = await uno(`SELECT r.id,r.warehouse_id,r.quantity::text AS q FROM stock_reservations r JOIN skus s ON (s.laboratory_id,s.id)=(r.laboratory_id,r.sku_id)
    WHERE r.laboratory_id=$1 AND r.work_id=$2 AND s.code='SKU-COLORANTE' AND r.status IN ('reservada','faltante')`, [lab, o.workId]);
  assert.ok(res, 'la orden tiene la reserva de colorante');
  const sku = await uno("SELECT id FROM skus WHERE laboratory_id=$1 AND code='SKU-COLORANTE'", [lab]);
  let r = ok(await http.post(S.almacen, '/api/v1/inventario/recepciones', {contract_version: '1', warehouse_id: res.warehouse_id, reference: `AUD-57 ${sufijo}-${++seq}`,
    lines: [{sku_id: sku.id, new_lot: {code: `A57-${sufijo}-${seq}`, expires_at: await hoyMas(400)}, quantity: '5'}]}), 201);
  const lote = r.lines[0].lot_id;
  r = ok(await http.post(S.almacen, '/api/v1/inventario/surtidos', {contract_version: '1', order_id: o.orderId, warehouse_id: res.warehouse_id,
    lines: [{reservation_id: res.id, lot_id: lote, quantity: res.q}]}), 201);
  return {entrega: r.movements[0].movement_id, lote, cantidad: res.q};
}
async function cancelar(orderId, reason) {
  const d = ok(await http.get(S.admin, `/api/v1/tablero/ordenes/${orderId}`));
  return ok(await http.post(S.admin, `/api/v1/tablero/ordenes/${orderId}/cancelacion`, {expected_revision: d.revision, reason}));
}
// Cambia instantes con SQL de dueño: `local` es 'AAAA-MM-DD HH:MI' en hora del laboratorio. Solo en esta transacción se suspenden
// los disparadores (los hechos son inmutables para la aplicación); nada más cambia.
async function alInstante(sentencias) {
  const c = await owner.connect();
  try {
    await c.query('BEGIN');
    await c.query('SET LOCAL session_replication_role = replica');
    for (const [sql, args, filas = 1] of sentencias) {
      const r = await c.query(sql, args);
      assert.ok(r.rowCount >= filas, `${sql.slice(0, 60)}… cambió ${r.rowCount} fila(s)`);
    }
    await c.query('COMMIT');
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally {c.release();}
}
const instante = local => [local, tz];
// La cancelación de la orden (y la nota automática de D28, si la hubo) en un instante del pasado: es la fecha que usa el costo de
// canceladas. Las unidades conservan la suya: el historial de Producción las cuenta por su propia creación y cancelación
// (lecturas-historia.test.js), y una unidad no se cancela antes de crearse.
const cancelacionAl = (orderId, local) => alInstante([
  ['UPDATE order_admin SET cancelled_at=$3::timestamp AT TIME ZONE $4 WHERE laboratory_id=$1 AND order_id=$2 AND cancelled_at IS NOT NULL', [lab, orderId, ...instante(local)]],
  [`UPDATE charge_credits x SET created_at=$3::timestamp AT TIME ZONE $4 FROM charges ch WHERE (ch.laboratory_id,ch.id)=(x.laboratory_id,x.charge_id)
    AND ch.laboratory_id=$1 AND ch.order_id=$2`, [lab, orderId, ...instante(local)], 0],
]);
const cargoAlDia = (orderId, dia) => alInstante([[`UPDATE charges SET issued_on=$3::date,created_at=($3::date::timestamp+time '09:00') AT TIME ZONE $4
  WHERE laboratory_id=$1 AND order_id=$2 AND kind='orden'`, [lab, orderId, dia, tz]]]);
async function motivoMerma() {
  return (await uno("SELECT code FROM tech_catalog_items WHERE laboratory_id=$1 AND catalog_key='motivos_merma' AND active ORDER BY ordinal,code LIMIT 1", [lab])).code;
}
async function perder(entrega, cantidad, nota) {
  const k = await uno('SELECT revision::text AS revision,pending::text AS pending FROM inventory_delivery_custody WHERE laboratory_id=$1 AND delivery_movement_id=$2', [lab, entrega]);
  ok(await http.post(S.almacen, `/api/v1/inventario/material-entregado/${entrega}/resolucion`, {expected_revision: k.revision,
    lines: [{kind: 'perdido', quantity: cantidad ?? k.pending, reason_code: await motivoMerma(), note: nota}]}));
}

test('AUD-57: cancelada en P1 con una pérdida registrada en P1 y otra en P2: P1 no cambia al registrar la segunda y P2 la muestra', async () => {
  const per = await periodos();
  const p1Dia = await hoyMas(-40);
  const base2 = await rentabilidad(S.finanzas, per.p2);
  assert.deepEqual([base2.visibilidad.material, base2.visibilidad.mano_obra, base2.costo_canceladas.visible], [true, true, true], 'Finanzas con «Pagos y costos» ve los dos costos');
  const metodo = base2.visibilidad.metodo;

  // Orden aprobada sin incorporar (nunca llega a producción), con su colorante entregado a la custodia; su cargo es de P1 y se
  // cancela en P1 (D28: sin pagos, nota automática), con lo entregado por resolver.
  const o = await ordenNueva();
  assert.equal(o.unidad, null, 'sin unidades de producción');
  const s = await surtirColorante(o);
  const mitad = (await uno('SELECT round($1::numeric/2,4)::text AS m', [s.cantidad])).m;
  await cargoAlDia(o.orderId, p1Dia);
  const can = await cancelar(o.orderId, 'Prueba AUD-57: cancelada antes de producción con material entregado · SINTÉTICO');
  assert.ok(can.credit_note, 'D28: la nota automática deja el saldo en cero');
  await cancelacionAl(o.orderId, `${p1Dia} 10:00`);
  // Primera pérdida, registrada en P1 (después de la cancelación).
  await perder(s.entrega, mitad, 'Prueba AUD-57: pérdida registrada en el periodo de la cancelación · SINTÉTICO');
  await alInstante([[`UPDATE inventory_custody_entries SET created_at=$3::timestamp AT TIME ZONE $4 WHERE laboratory_id=$1 AND delivery_movement_id=$2 AND kind='perdido'`,
    [lab, s.entrega, `${p1Dia} 12:00`, tz]]]);
  const m1 = await materialDe(o.orderId, metodo, {kind: 'perdida_custodia'});
  assert.ok(m1.n === 1 && Number(m1.v) > 0, `la primera pérdida es un cargo de material con costo: ${JSON.stringify(m1)}`);

  const x1 = await rentabilidad(S.finanzas, per.p1), x2 = await rentabilidad(S.finanzas, per.p2);
  let k = costoDe(x1, o.orderId);
  assert.deepEqual(k && {material: k.material, movimientos: k.movimientos, custodia: k.material_en_custodia, el: k.cancelada_el, antes: k.cancelada_antes_del_periodo},
    {material: m1.v, movimientos: 1, custodia: 1, el: p1Dia, antes: false}, 'P1 la muestra con su primera pérdida y lo que sigue en custodia');
  assert.ok(!costoDe(x2, o.orderId), 'P2 todavía no: no se canceló en P2 ni se le registró costo en P2');
  assert.deepEqual(cifras(x2.costo_canceladas), cifras(base2.costo_canceladas), 'P2 no cambia');

  // Segunda pérdida, registrada hoy (P2), con el comando real: cuenta en P2, no en el periodo de la cancelación.
  await perder(s.entrega, null, 'Prueba AUD-57: pérdida registrada un periodo después de la cancelación · SINTÉTICO');
  const m2 = await materialDe(o.orderId, metodo, {kind: 'perdida_custodia', desde: per.p2.desde, hasta: per.p2.hasta});
  assert.ok(m2.n === 1 && Number(m2.v) > 0, JSON.stringify(m2));
  const y1 = await rentabilidad(S.finanzas, per.p1), y2 = await rentabilidad(S.finanzas, per.p2);

  // P1, ya informado, no cambia: ni sus cifras ni el material de la orden. Solo la custodia, que es el estado vigente: ya no queda
  // nada por resolver.
  assert.deepEqual(cifras(y1.costo_canceladas), cifras(x1.costo_canceladas), 'P1 no cambia');
  k = costoDe(y1, o.orderId);
  assert.deepEqual(k && [k.material, k.movimientos, k.material_en_custodia], [m1.v, 1, 0], 'la fila de P1 conserva su material; la custodia ya se resolvió');
  assert.equal(y1.costo_canceladas.ordenes_con_material_en_custodia, x1.costo_canceladas.ordenes_con_material_en_custodia - 1);
  // Control: antes de AUD-57 se sumaba al periodo de la cancelación (P1 tendría las dos pérdidas).
  assert.notEqual(k.material, await mas(m1.v, m2.v), 'P1 no suma la pérdida registrada después');

  // P2 la muestra: la orden cancelada en P1 entra a P2 con lo que se le registró en P2.
  k = costoDe(y2, o.orderId);
  assert.deepEqual(k && {material: k.material, movimientos: k.movimientos, custodia: k.material_en_custodia, el: k.cancelada_el, antes: k.cancelada_antes_del_periodo,
    destajo: k.participaciones}, {material: m2.v, movimientos: 1, custodia: 0, el: p1Dia, antes: true, destajo: 0}, 'P2: la segunda pérdida, de una orden cancelada en P1');
  assert.deepEqual(cifras(y2.costo_canceladas), {...cifras(x2.costo_canceladas), ordenes: x2.costo_canceladas.ordenes + 1,
    material: await mas(x2.costo_canceladas.material, m2.v), movimientos: x2.costo_canceladas.movimientos + 1, total: await mas(x2.costo_canceladas.total, m2.v)},
  'P2 suma la segunda pérdida');
  const a2 = y2.costo_canceladas.canceladas_antes_del_periodo, b2 = x2.costo_canceladas.canceladas_antes_del_periodo;
  assert.deepEqual(a2, {ordenes: b2.ordenes + 1, material: await mas(b2.material, m2.v), mano_obra: b2.mano_obra, total: await mas(b2.total, m2.v)},
    'aparte: lo registrado en P2 de órdenes canceladas en periodos anteriores');
  // Ningún costo desaparece ni se cuenta dos veces: P1 + P2 = todo el material de la orden.
  assert.equal(await mas(costoDe(y1, o.orderId).material, k.material), (await materialDe(o.orderId, metodo)).v);
  // Inteligencia › Rentabilidad (últimos 30 días = P2) da el mismo costo de canceladas.
  const bi = ok(await http.get(S.finanzas, '/api/v1/inteligencia/rentabilidad?periodo=30d'));
  assert.deepEqual(cifras(bi.costos.costo_canceladas), cifras(y2.costo_canceladas), 'Inteligencia: el mismo costo de canceladas');
  assert.deepEqual(bi.costos.costo_canceladas.canceladas_antes_del_periodo, a2);
});

test('AUD-57: lo consumido antes de la cancelación cuenta en el periodo de la cancelación; el destajo registrado después, en el periodo de su registro', async () => {
  const per = await periodos();
  const p1Dia = await hoyMas(-40), p0Dia = await hoyMas(-70);
  const base = {p0: await rentabilidad(S.finanzas, per.p0), p1: await rentabilidad(S.finanzas, per.p1), p2: await rentabilidad(S.finanzas, per.p2)};
  const metodo = base.p2.visibilidad.metodo;
  // En producción y sin cargo (importe manual 0 mientras falta el precio, AUD-27; el precio se retira y se restituye con los comandos
  // reales): una cancelada en producción sin cargo no es fila, su costo va a la línea aparte (AUD-38).
  let listId = null, item = null, antes = null;
  const precio = () => uno('SELECT price::text AS price,revision::text AS revision FROM price_list_items WHERE laboratory_id=$1 AND price_list_id=$2 AND catalog_item_id=$3',
    [lab, listId, item]);
  const aprobarSinCargo = async orderId => {
    listId = ok(await http.get(S.admin, `/api/v1/tablero/ordenes/${orderId}/cotizacion`)).pricing.price_list_id;
    item = (await uno(`SELECT v.catalog_item_id AS id FROM works w JOIN work_versions v ON (v.laboratory_id,v.work_id,v.work_revision)=(w.laboratory_id,w.id,w.work_revision)
      WHERE w.laboratory_id=$1 AND w.order_id=$2`, [lab, orderId])).id;
    antes = await precio();
    ok(await http.post(S.admin, '/api/v1/configuracion/precios/retiro', {reason: `Faltante para probar AUD-57 (${sufijo})`,
      retiros: [{price_list_id: listId, catalog_item_id: item, expected_revision: antes.revision}]}));
    try {
      const q = ok(await http.get(S.admin, `/api/v1/tablero/ordenes/${orderId}/cotizacion`));
      assert.equal(q.manual_amount_allowed, true, 'falta el precio: el importe manual se admite');
      return ok(await http.post(S.admin, `/api/v1/tablero/ordenes/${orderId}/aprobacion`, {expected_revision: q.revision, priority: 'normal',
        committed_due_date: q.suggested_committed_due_date, manual_amount: '0', manual_reason: 'Prueba AUD-57: sin cargo mientras falta el precio · SINTÉTICO', incorporar: true}));
    } finally {
      ok(await http.post(S.admin, '/api/v1/configuracion/precios', {reason: `Restituye el precio (${sufijo})`,
        cambios: [{price_list_id: listId, catalog_item_id: item, expected_revision: (await precio()).revision, price: antes.price}]}));
    }
  };
  const o = await ordenNueva({aprobar: aprobarSinCargo});
  assert.deepEqual([o.ap.charge_folio, Boolean(o.unidad)], [null, true], 'aprobada sin cargo y en producción');
  const s = await surtirColorante(o);
  ok(await http.post(S.tecnico, '/api/v1/inventario/consumos', {unit_id: o.unidad.id, warehouse_id: null, lines: [{lot_id: s.lote, quantity: '0.1'}]}), 201);
  // La unidad sale de su primera estación sin participación de destajo (se registrará después de cancelar).
  const up = await uno('SELECT revision::text AS revision FROM production_units WHERE laboratory_id=$1 AND id=$2', [lab, o.unidad.id]);
  ok(await http.post(S.tecnico, `/api/v1/produccion/unidades/${o.unidad.id}/avance`, {expected_revision: up.revision}));
  const visita = (await uno(`SELECT id FROM production_unit_events WHERE laboratory_id=$1 AND unit_id=$2 AND type='salida' ORDER BY seq LIMIT 1`, [lab, o.unidad.id])).id;
  const can = await cancelar(o.orderId, 'Prueba AUD-57: cancelada en producción sin cargo · SINTÉTICO');
  assert.deepEqual([can.charge_folio, can.units_cancelled.length], [null, 1]);
  // La cancelación fue en P1 y el consumo, en P0: antes de que la orden se cancelara.
  await cancelacionAl(o.orderId, `${p1Dia} 10:00`);
  await alInstante([[`UPDATE inventory_custody_entries SET created_at=$3::timestamp AT TIME ZONE $4 WHERE laboratory_id=$1 AND kind='consumido'
    AND delivery_movement_id=$2`, [lab, s.entrega, `${p0Dia} 10:00`, tz]]]);
  const consumo = await materialDe(o.orderId, metodo);
  assert.ok(consumo.n === 1 && Number(consumo.v) > 0, `el consumo es su único cargo de material: ${JSON.stringify(consumo)}`);
  assert.equal((await materialDe(o.orderId, metodo, {desde: per.p0.desde, hasta: per.p0.hasta})).n, 1, 'registrado en P0');

  // El destajo de ese paso se registra hoy (P2), después de cancelar, con el comando real (sin cálculo de nómina: pendiente).
  const staff = (await uno("SELECT id FROM staff_members WHERE laboratory_id=$1 AND employee_code='EMP-01'", [lab])).id;
  ok(await http.post(S.coordinador, '/api/v1/destajo/participaciones', {visita_id: visita, responsable_staff_id: staff, colaboradores: [], complejidad: null, evidencia: true,
    completitud: 'completa', tiempo_min: 30, marcas: [], motivo: 'Prueba AUD-57: destajo registrado después de cancelar · SINTÉTICO'}), 201);

  const x = {p0: await rentabilidad(S.finanzas, per.p0), p1: await rentabilidad(S.finanzas, per.p1), p2: await rentabilidad(S.finanzas, per.p2)};
  // P0, cuando se registró el consumo, la orden no estaba cancelada: no la muestra (un periodo ya informado no cambia al cancelar).
  assert.ok(!costoDe(x.p0, o.orderId), 'P0 no la muestra');
  assert.deepEqual(cifras(x.p0.costo_canceladas), cifras(base.p0.costo_canceladas), 'P0 no cambia');
  // P1, el de la cancelación: el consumo de antes cuenta aquí; el destajo registrado después, no.
  let k = costoDe(x.p1, o.orderId);
  assert.deepEqual(k && {material: k.material, movimientos: k.movimientos, destajo: k.participaciones, en_produccion: k.en_produccion, el: k.cancelada_el, custodia: k.material_en_custodia},
    {material: consumo.v, movimientos: 1, destajo: 0, en_produccion: true, el: p1Dia, custodia: 1}, 'P1: el consumo previo a la cancelación, sin el destajo posterior');
  assert.deepEqual(cifras(x.p1.costo_canceladas), {...cifras(base.p1.costo_canceladas), ordenes: base.p1.costo_canceladas.ordenes + 1,
    material: await mas(base.p1.costo_canceladas.material, consumo.v), movimientos: base.p1.costo_canceladas.movimientos + 1,
    total: await mas(base.p1.costo_canceladas.total, consumo.v)});
  // P2, el de su registro: el destajo (sin cálculo de nómina: no suma y se dice), de una orden cancelada en P1.
  k = costoDe(x.p2, o.orderId);
  assert.deepEqual(k && {material: k.material, movimientos: k.movimientos, destajo: k.participaciones, pendientes: k.participaciones_pendientes, mano_obra: k.mano_obra,
    antes: k.cancelada_antes_del_periodo, custodia: k.material_en_custodia},
  {material: null, movimientos: 0, destajo: 1, pendientes: 1, mano_obra: null, antes: true, custodia: 0}, 'P2: el destajo registrado después de cancelar');
  assert.deepEqual(cifras(x.p2.costo_canceladas), {...cifras(base.p2.costo_canceladas), ordenes: base.p2.costo_canceladas.ordenes + 1,
    participaciones: base.p2.costo_canceladas.participaciones + 1, pendientes: base.p2.costo_canceladas.participaciones_pendientes + 1});
  assert.equal(x.p2.costo_canceladas.canceladas_antes_del_periodo.ordenes, base.p2.costo_canceladas.canceladas_antes_del_periodo.ordenes + 1);
  // DEC-5: con nómina y sin costos de inventario se ve el destajo de P2, no el material (ni el aparte de periodos anteriores).
  const nom = await rentabilidad(S.lectorNomina, per.p2);
  k = costoDe(nom, o.orderId);
  assert.deepEqual(k && [k.material, k.participaciones, k.participaciones_pendientes], [null, 1, 1]);
  assert.deepEqual([nom.costo_canceladas.material, nom.costo_canceladas.total, nom.costo_canceladas.canceladas_antes_del_periodo.material,
    nom.costo_canceladas.canceladas_antes_del_periodo.total], [null, null, null, null], 'sin «Pagos y costos», ningún importe de material');
  assert.ok(!costoDe(await rentabilidad(S.lectorNomina, per.p1), o.orderId), 'en P1 su único costo es material: sin permiso de costos no aparece');
});
