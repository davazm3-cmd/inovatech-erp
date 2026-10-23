import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {owner, sesion, nuevaApp, cliente, capturarOrden, aprobarOrden, procesarEventos, config, pagosYCostos} from './helpers.js';

// AUD-70 (decisión de David del 2026-10-07): «regla única (AUD-57): un costo de una orden cancelada —destajo calculado después o
// costo de una cancelada en producción— cuenta en la fecha en que se conoce, como línea aparte de ese periodo. Ningún periodo
// informado cambia».
//  · El destajo de una cancelada que no es fila (costo de órdenes canceladas) cuenta cuando se conoce su monto: al calcular la
//    nómina; un recálculo que lo cambia cuenta la diferencia en el periodo del recálculo. El periodo de la cancelación conserva la
//    participación como pendiente.
//  · La cancelada en producción con cargo es una fila del periodo de su cargo con el costo que se conocía al cancelarse; lo que se le
//    registra o se conoce después va como «costo posterior de órdenes canceladas en producción» en el periodo en que se conoce.
// Sobre PostgreSQL real con los comandos reales (aprobación, surtido, consumo, avance con destajo, cancelación, cálculo de la nómina,
// corrección de la participación, resolución de lo entregado); para llevar un hecho a un periodo anterior se cambia su instante con
// SQL de dueño en la base del arnés, solo en esa transacción y con los disparadores suspendidos (como ingreso-costo-registro.test.js).
// El instante de una corrida de nómina que se lleva atrás se restituye al terminar. Periodos: P2 = los últimos 30 días (incluye hoy),
// P1 = los 30 anteriores y P0 = los 30 anteriores a P1. Datos sintéticos: órdenes nuevas de CLN-001 (paciente «· SINTÉTICO»).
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
  // DEC-5: «Pagos y costos» a Finanzas (comando real): ve el material y calcula la nómina; ya lee la nómina.
  await pagosYCostos(http, S.admin, CON_PAGOS);
  // Usuarios SINTÉTICOS: con finanzas.leer y nómina, sin costos de inventario; y con solo finanzas.leer.
  for (const [clave, permisos] of [['lectorNomina', ['finanzas.leer', 'nomina.leer']], ['lector', ['finanzas.leer']]]) {
    const role = randomUUID(), user = randomUUID();
    await owner.query('INSERT INTO roles(laboratory_id,id,label) VALUES($1,$2,$3)', [lab, role, `Prueba AUD-70 ${clave} ${role.slice(0, 6)} · SINTÉTICO`]);
    for (const p of permisos) {
      await owner.query("INSERT INTO role_permissions(id,laboratory_id,role_id,permission,scope,dentist_id) VALUES($1,$2,$3,$4,'laboratorio',NULL)", [randomUUID(), lab, role, p]);
    }
    await owner.query('INSERT INTO users(laboratory_id,id,display_name) VALUES($1,$2,$3)', [lab, user, `Lector AUD-70 ${clave} · SINTÉTICO`]);
    await owner.query('INSERT INTO user_roles(laboratory_id,user_id,role_id) VALUES($1,$2,$3)', [lab, user, role]);
    S[clave] = await sesion(user);
  }
});
after(async () => {await pagosYCostos(http, S.admin, CON_PAGOS, false); await app.close(); await runtime.end(); await owner.end();});

const ok = (r, status = 200) => {assert.equal(r.status, status, JSON.stringify(r.body)); return r.body;};
const uno = async (sql, args = []) => (await owner.query(sql, args)).rows[0];
const mas = async (...v) => (await uno('SELECT coalesce(sum(x::numeric),0)::numeric(14,2)::text AS s FROM unnest($1::text[]) x', [v])).s;
const menos = async (a, b) => (await uno('SELECT ($1::numeric-$2::numeric)::numeric(14,2)::text AS s', [a, b])).s;
const hoyMas = async dias => (await uno('SELECT ((clock_timestamp() AT TIME ZONE $1)::date+$2::int)::text AS d', [tz, dias])).d;
async function periodos() {
  return {hoy: await hoyMas(0), p2: {desde: await hoyMas(-29), hasta: await hoyMas(0)}, p1: {desde: await hoyMas(-59), hasta: await hoyMas(-30)},
    p0: {desde: await hoyMas(-89), hasta: await hoyMas(-60)}};
}
const rentabilidad = async (who, p) => ok(await http.get(who, `/api/v1/finanzas/rentabilidad/ordenes?actualizar=1&desde=${p.desde}&hasta=${p.hasta}${p.q ? `&q=${encodeURIComponent(p.q)}` : ''}`));
const costoDe = (linea, orderId) => linea.items.find(i => i.order_id === orderId);
// Totales comparables de una línea de costo (las cifras del periodo; la custodia es el estado vigente).
const cifras = c => ({ordenes: c.ordenes, material: c.material, movimientos: c.movimientos, mano_obra: c.mano_obra, participaciones: c.participaciones,
  pendientes: c.participaciones_pendientes, total: c.total});
const staff = async code => (await uno('SELECT id FROM staff_members WHERE laboratory_id=$1 AND employee_code=$2', [lab, code])).id;
// Material cargado a la orden con la función de Inventarios (oráculo independiente de dominio/rentabilidad.js).
const materialDe = (orderId, metodo, kind = null) => uno(`SELECT coalesce(round(sum(quantity*unit_cost),2),0)::numeric(14,2)::text AS v,count(*)::int AS n
  FROM inventory_material_charges($1,$3::text) WHERE order_id=$2 AND ($4::text IS NULL OR kind=$4)`, [lab, orderId, metodo, kind]);
// Destajo vigente de una participación (la corrida vigente del periodo que la calculó) con el oráculo de las líneas de nómina.
const destajoDe = participationId => uno(`SELECT i.outcome,coalesce((SELECT sum(l.amount) FROM payroll_lines l WHERE l.laboratory_id=i.laboratory_id AND l.period_id=i.period_id
    AND l.run=i.run AND l.participation_id=i.participation_id),0)::numeric(14,2)::text AS monto,i.period_id,i.run
  FROM payroll_run_items i JOIN payroll_periods p ON (p.laboratory_id,p.id,p.current_run)=(i.laboratory_id,i.period_id,i.run)
  WHERE i.laboratory_id=$1 AND i.participation_id=$2 AND p.status<>'cancelado' ORDER BY p.starts_on DESC LIMIT 1`, [lab, participationId]);
// La nómina calcula TODAS las participaciones elegibles (dominio/destajo.js, elegibles), no solo las de la prueba: al llevar su
// corrida a P1, la prueba reescribe también el historial del destajo de las demás órdenes canceladas de la base con participaciones
// sin liquidar (de otras pruebas de la misma base, p. ej. ingreso-canceladas.test.js). Esas órdenes AJENAS se descuentan de las
// comparaciones de periodo; cada una se lee con la búsqueda por su folio, porque la lista de la línea se trunca.
const ajenasConDestajo = async propia => (await owner.query(`SELECT DISTINCT oa.order_id,oa.folio FROM piecework_participations p
    JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(p.laboratory_id,p.order_id)
  WHERE p.laboratory_id=$1 AND oa.cancelled_at IS NOT NULL AND oa.order_id<>$2
    AND NOT EXISTS(SELECT 1 FROM payroll_settlements st WHERE st.laboratory_id=p.laboratory_id AND st.participation_id=p.id)`, [lab, propia])).rows;
// La línea de costo del periodo `p`: la respuesta completa (`r`) y sus cifras sin las órdenes ajenas (`c`), con lo cancelado antes del
// periodo. Las restas, en PostgreSQL (numeric).
async function sinAjenas(p, ajenas, linea = 'costo_canceladas') {
  const r = await rentabilidad(S.finanzas, p);
  let c = {...cifras(r[linea]), antes_mano_obra: r[linea].canceladas_antes_del_periodo.mano_obra};
  for (const a of ajenas) {
    const k = costoDe((await rentabilidad(S.finanzas, {...p, q: a.folio}))[linea], a.order_id);
    if (!k) continue;
    const m = await uno(`SELECT ($1::numeric-coalesce($2::numeric,0))::numeric(14,2)::text AS material,($3::numeric-coalesce($4::numeric,0))::numeric(14,2)::text AS mano_obra,
        ($5::numeric-coalesce($2::numeric,0)-coalesce($4::numeric,0))::numeric(14,2)::text AS total,
        ($6::numeric-CASE WHEN $7::boolean THEN coalesce($4::numeric,0) ELSE 0 END)::numeric(14,2)::text AS antes_mano_obra`,
    [c.material, k.material, c.mano_obra, k.mano_obra, c.total, c.antes_mano_obra, k.cancelada_antes_del_periodo]);
    c = {...c, ...m, ordenes: c.ordenes - 1, movimientos: c.movimientos - k.movimientos, participaciones: c.participaciones - k.participaciones,
      pendientes: c.pendientes - k.participaciones_pendientes};
  }
  return {r, c};
}

// Cambia instantes con SQL de dueño; solo en esta transacción se suspenden los disparadores (los hechos son inmutables para la
// aplicación). `local` es 'AAAA-MM-DD HH:MI' en hora del laboratorio.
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
async function cancelar(orderId, reason) {
  const d = ok(await http.get(S.admin, `/api/v1/tablero/ordenes/${orderId}`));
  return ok(await http.post(S.admin, `/api/v1/tablero/ordenes/${orderId}/cancelacion`, {expected_revision: d.revision, reason}));
}
// Un periodo de nómina ABIERTO (el en curso, reabierto si estaba en revisión, o uno nuevo tras el último), como destajo.test.js.
async function periodoAbierto() {
  let list = ok(await http.get(S.finanzas, '/api/v1/nomina/periodos'));
  const p = list.items.find(x => ['abierto', 'en_revision'].includes(x.estado));
  if (p?.estado === 'en_revision') ok(await http.post(S.finanzas, `/api/v1/nomina/periodos/${p.id}/reapertura`, {expected_revision: p.revision, motivo: 'Preparación de la prueba AUD-70'}));
  if (!p) {
    const desde = list.ultimo_hasta ? (await uno('SELECT ($1::date+1)::text AS d', [list.ultimo_hasta])).d : await hoyMas(0);
    const hasta = (await uno('SELECT greatest($1::date+14,$2::date)::text AS d', [desde, await hoyMas(0)])).d;
    ok(await http.post(S.finanzas, '/api/v1/nomina/periodos', {desde, hasta, etiqueta: 'Periodo de prueba AUD-70'}), 201);
  }
  list = ok(await http.get(S.finanzas, '/api/v1/nomina/periodos'));
  return list.items.find(x => x.estado === 'abierto');
}
// Calcula la nómina abierta con el comando real (Finanzas con «Pagos y costos»: nomina.aprobar) y devuelve su corrida.
async function calcularNomina() {
  const p = await periodoAbierto();
  const r = ok(await http.post(S.finanzas, `/api/v1/nomina/periodos/${p.id}/calculo`, {expected_revision: p.revision}));
  return {periodId: p.id, run: Number(r.run)};
}
// Orden de CLN-001 aprobada (con `aprobar`, por omisión Coordinación) y con su demanda reservada.
async function ordenNueva({incorporar = false, aprobar = null} = {}) {
  const {orderId, workIds} = await capturarOrden(http, S.recepcion, {customerCode: 'CLN-001', patient: `Paciente AUD-70 ${sufijo}-${++seq} · SINTÉTICO`});
  const ap = aprobar ? await aprobar(orderId) : await aprobarOrden(http, S.coordinador, orderId, {incorporar});
  await procesarEventos(runtime, orderId);
  const folio = (await uno('SELECT folio FROM order_admin WHERE laboratory_id=$1 AND order_id=$2', [lab, orderId])).folio;
  const unidad = (await owner.query('SELECT id,code,revision::text AS revision FROM production_units WHERE laboratory_id=$1 AND order_id=$2', [lab, orderId])).rows[0] ?? null;
  return {orderId, workId: workIds[0], folio, unidad, ap};
}
// La unidad sale de su primera estación (Escaneo) con su participación de destajo, sin cálculo de nómina todavía.
async function avanzarConDestajo(o) {
  const u = await uno('SELECT revision::text AS revision FROM production_units WHERE laboratory_id=$1 AND id=$2', [lab, o.unidad.id]);
  ok(await http.post(S.coordinador, `/api/v1/produccion/unidades/${o.unidad.id}/avance`, {expected_revision: u.revision,
    participacion: {responsable_staff_id: await staff('EMP-01'), colaboradores: [], evidencia: true, completitud: 'completa'}}));
  return (await uno('SELECT id,revision FROM piecework_participations WHERE laboratory_id=$1 AND order_id=$2', [lab, o.orderId]));
}
// Entrega a la custodia de producción el colorante reservado del trabajo (lote nuevo recibido en el almacén de la reserva).
async function surtirColorante(o) {
  const res = await uno(`SELECT r.id,r.warehouse_id,r.quantity::text AS q FROM stock_reservations r JOIN skus s ON (s.laboratory_id,s.id)=(r.laboratory_id,r.sku_id)
    WHERE r.laboratory_id=$1 AND r.work_id=$2 AND s.code='SKU-COLORANTE' AND r.status IN ('reservada','faltante')`, [lab, o.workId]);
  assert.ok(res, 'la orden tiene la reserva de colorante');
  const sku = await uno("SELECT id FROM skus WHERE laboratory_id=$1 AND code='SKU-COLORANTE'", [lab]);
  let r = ok(await http.post(S.almacen, '/api/v1/inventario/recepciones', {contract_version: '1', warehouse_id: res.warehouse_id, reference: `AUD-70 ${sufijo}-${++seq}`,
    lines: [{sku_id: sku.id, new_lot: {code: `A70-${sufijo}-${seq}`, expires_at: await hoyMas(400)}, quantity: '5'}]}), 201);
  const lote = r.lines[0].lot_id;
  r = ok(await http.post(S.almacen, '/api/v1/inventario/surtidos', {contract_version: '1', order_id: o.orderId, warehouse_id: res.warehouse_id,
    lines: [{reservation_id: res.id, lot_id: lote, quantity: res.q}]}), 201);
  return {entrega: r.movements[0].movement_id, lote, cantidad: res.q};
}

test('AUD-70: el destajo de una cancelada calculado después cuenta en el periodo del cálculo; el recálculo, su diferencia en el suyo; ningún periodo informado cambia', async () => {
  const per = await periodos();
  const p0Dia = await hoyMas(-70), p1Dia = await hoyMas(-40);
  // Cancelada en producción sin cargo (importe manual 0 mientras falta el precio, AUD-27; el precio se retira y se restituye con los
  // comandos reales): no es fila; su costo va al «costo de órdenes canceladas».
  let listId = null, item = null, antes = null;
  const precio = () => uno('SELECT price::text AS price,revision::text AS revision FROM price_list_items WHERE laboratory_id=$1 AND price_list_id=$2 AND catalog_item_id=$3',
    [lab, listId, item]);
  const aprobarSinCargo = async orderId => {
    listId = ok(await http.get(S.admin, `/api/v1/tablero/ordenes/${orderId}/cotizacion`)).pricing.price_list_id;
    item = (await uno(`SELECT v.catalog_item_id AS id FROM works w JOIN work_versions v ON (v.laboratory_id,v.work_id,v.work_revision)=(w.laboratory_id,w.id,w.work_revision)
      WHERE w.laboratory_id=$1 AND w.order_id=$2`, [lab, orderId])).id;
    antes = await precio();
    ok(await http.post(S.admin, '/api/v1/configuracion/precios/retiro', {reason: `Faltante para probar AUD-70 (${sufijo})`,
      retiros: [{price_list_id: listId, catalog_item_id: item, expected_revision: antes.revision}]}));
    try {
      const q = ok(await http.get(S.admin, `/api/v1/tablero/ordenes/${orderId}/cotizacion`));
      return ok(await http.post(S.admin, `/api/v1/tablero/ordenes/${orderId}/aprobacion`, {expected_revision: q.revision, priority: 'normal',
        committed_due_date: q.suggested_committed_due_date, manual_amount: '0', manual_reason: 'Prueba AUD-70: sin cargo mientras falta el precio · SINTÉTICO', incorporar: true}));
    } finally {
      ok(await http.post(S.admin, '/api/v1/configuracion/precios', {reason: `Restituye el precio (${sufijo})`,
        cambios: [{price_list_id: listId, catalog_item_id: item, expected_revision: (await precio()).revision, price: antes.price}]}));
    }
  };
  const o = await ordenNueva({aprobar: aprobarSinCargo});
  assert.deepEqual([o.ap.charge_folio, Boolean(o.unidad)], [null, true], 'aprobada sin cargo y en producción');
  const part = await avanzarConDestajo(o);
  await cancelar(o.orderId, 'Prueba AUD-70: cancelada en producción sin cargo, con destajo sin calcular · SINTÉTICO');
  // La participación y la cancelación son de P0 (registrada antes de cancelar); la nómina aún no la calcula.
  await alInstante([
    ['UPDATE order_admin SET cancelled_at=$3::timestamp AT TIME ZONE $4 WHERE laboratory_id=$1 AND order_id=$2', [lab, o.orderId, ...instante(`${p0Dia} 10:00`)]],
    ['UPDATE piecework_participations SET created_at=$3::timestamp AT TIME ZONE $4 WHERE laboratory_id=$1 AND id=$2', [lab, part.id, ...instante(`${p0Dia} 09:00`)]],
  ]);
  const ajenas = await ajenasConDestajo(o.orderId);
  const foto = async () => ({p0: await sinAjenas(per.p0, ajenas), p1: await sinAjenas(per.p1, ajenas), p2: await sinAjenas(per.p2, ajenas)});
  const base = await foto();
  let k = costoDe(base.p0.r.costo_canceladas, o.orderId);
  assert.deepEqual(k && {participaciones: k.participaciones, pendientes: k.participaciones_pendientes, mano_obra: k.mano_obra},
    {participaciones: 1, pendientes: 1, mano_obra: null}, 'P0, el periodo de la cancelación: el destajo sin cálculo, pendiente');
  assert.ok(!costoDe(base.p1.r.costo_canceladas, o.orderId) && !costoDe(base.p2.r.costo_canceladas, o.orderId));

  // La nómina se calcula después: la corrida se lleva a P1 (se restituye al terminar).
  const r1 = await calcularNomina();
  const d1 = await destajoDe(part.id);
  assert.ok(d1.outcome === 'pagable' && Number(d1.monto) > 0, `la nómina la calcula: ${JSON.stringify(d1)}`);
  const original = (await uno('SELECT calculated_at FROM payroll_runs WHERE laboratory_id=$1 AND period_id=$2 AND run=$3', [lab, r1.periodId, r1.run])).calculated_at;
  await alInstante([['UPDATE payroll_runs SET calculated_at=$4::timestamp AT TIME ZONE $5 WHERE laboratory_id=$1 AND period_id=$2 AND run=$3',
    [lab, r1.periodId, r1.run, ...instante(`${p1Dia} 12:00`)]]]);
  try {
    const x = await foto();
    // P0, ya informado, no cambia: la participación sigue pendiente y sin monto (antes de AUD-70 pasaba de «sin cálculo» a su monto).
    assert.deepEqual(x.p0.c, base.p0.c, 'P0 no cambia');
    k = costoDe(x.p0.r.costo_canceladas, o.orderId);
    assert.deepEqual(k && [k.participaciones_pendientes, k.mano_obra], [1, null], 'P0 conserva la participación pendiente');
    // P1, el del cálculo: el monto, como costo de una orden cancelada en un periodo anterior.
    k = costoDe(x.p1.r.costo_canceladas, o.orderId);
    assert.deepEqual(k && {mano_obra: k.mano_obra, participaciones: k.participaciones, pendientes: k.participaciones_pendientes, antes: k.cancelada_antes_del_periodo, el: k.cancelada_el},
      {mano_obra: d1.monto, participaciones: 1, pendientes: 0, antes: true, el: p0Dia}, 'P1: el destajo cuenta en la fecha del cálculo');
    assert.equal(x.p1.c.mano_obra, await mas(base.p1.c.mano_obra, d1.monto));
    assert.equal(x.p1.c.antes_mano_obra, await mas(base.p1.c.antes_mano_obra, d1.monto));
    assert.ok(!costoDe(x.p2.r.costo_canceladas, o.orderId), 'P2: nada todavía');
    assert.deepEqual(x.p2.c, base.p2.c, 'P2 no cambia');

    // Se corrige la participación (complejidad alta) y se recalcula hoy: la diferencia cuenta en P2; P0 y P1 no cambian.
    ok(await http.post(S.coordinador, `/api/v1/destajo/participaciones/${part.id}/correccion`, {expected_revision: String(part.revision),
      responsable_staff_id: await staff('EMP-01'), colaboradores: [], complejidad: 'alta', evidencia: true, completitud: 'completa',
      motivo: 'Prueba AUD-70: la complejidad era alta · SINTÉTICO'}));
    await calcularNomina();
    const d2 = await destajoDe(part.id);
    assert.ok(d2.outcome === 'pagable' && Number(d2.monto) > Number(d1.monto), `el recálculo cambia el monto: ${d1.monto} → ${d2.monto}`);
    const y = await foto();
    assert.deepEqual(y.p0.c, x.p0.c, 'P0 no cambia');
    assert.deepEqual(y.p1.c, x.p1.c, 'P1 no cambia: el recálculo es de hoy');
    const dif = await menos(d2.monto, d1.monto);
    k = costoDe(y.p2.r.costo_canceladas, o.orderId);
    assert.deepEqual(k && {mano_obra: k.mano_obra, participaciones: k.participaciones, pendientes: k.participaciones_pendientes, antes: k.cancelada_antes_del_periodo},
      {mano_obra: dif, participaciones: 1, pendientes: 0, antes: true}, 'P2: la diferencia del recálculo');
    assert.equal(y.p2.c.mano_obra, await mas(base.p2.c.mano_obra, dif));
    // Ningún costo desaparece ni se cuenta dos veces: P0 + P1 + P2 = el destajo vigente (la columna Mano de obra, AUD-58).
    assert.equal(await mas(costoDe(y.p0.r.costo_canceladas, o.orderId).mano_obra ?? '0', costoDe(y.p1.r.costo_canceladas, o.orderId).mano_obra, k.mano_obra), d2.monto);
    // Inteligencia › Rentabilidad (últimos 30 días = P2): el mismo costo de canceladas, con todas las órdenes.
    const bi = ok(await http.get(S.finanzas, '/api/v1/inteligencia/rentabilidad?periodo=30d'));
    assert.deepEqual(cifras(bi.costos.costo_canceladas), cifras(y.p2.r.costo_canceladas), 'Inteligencia: el mismo costo de canceladas');
    // DEC-5: con nómina y sin costos de inventario se ve el destajo; sin nómina ni costos, nada.
    const nom = await rentabilidad(S.lectorNomina, per.p2);
    assert.deepEqual(costoDe(nom.costo_canceladas, o.orderId)?.mano_obra, dif);
    assert.deepEqual((await rentabilidad(S.lector, per.p2)).costo_canceladas, {visible: false, material_motivo: 'sin_permiso', mano_obra_motivo: 'sin_permiso'});
  } finally {
    await alInstante([['UPDATE payroll_runs SET calculated_at=$4 WHERE laboratory_id=$1 AND period_id=$2 AND run=$3', [lab, r1.periodId, r1.run, original]]]);
  }
});

test('AUD-70: la cancelada en producción con cargo conserva en su fila el costo que se conocía al cancelarse; lo registrado o calculado después es «costo posterior» del periodo en que se conoce', async () => {
  const per = await periodos();
  const p1Dia = await hoyMas(-40);
  const o = await ordenNueva({incorporar: true});
  assert.ok(o.unidad && o.ap.charge_folio, 'en producción y con cargo');
  const s = await surtirColorante(o);
  assert.equal((await http.post(S.tecnico, '/api/v1/inventario/consumos', {unit_id: o.unidad.id, warehouse_id: null, lines: [{lot_id: s.lote, quantity: '0.1'}]})).status, 201);
  const part = await avanzarConDestajo(o);
  const can = await cancelar(o.orderId, 'Prueba AUD-70: cancelada en producción con cargo · SINTÉTICO');
  assert.deepEqual([can.credit_note, can.units_cancelled.length], [null, 1], 'D27: en producción el cargo no cambia');
  // Todo lo anterior a la cancelación es de P1: el cargo (09:00), la entrega (08:00), el consumo (10:00), la participación (11:00) y la
  // cancelación (12:00). Su fila es de P1.
  await alInstante([
    ["UPDATE charges SET issued_on=$3::date,created_at=($3::date::timestamp+time '09:00') AT TIME ZONE $4 WHERE laboratory_id=$1 AND order_id=$2 AND kind='orden'",
      [lab, o.orderId, p1Dia, tz]],
    ['UPDATE inventory_delivery_custody SET created_at=$3::timestamp AT TIME ZONE $4 WHERE laboratory_id=$1 AND delivery_movement_id=$2', [lab, s.entrega, ...instante(`${p1Dia} 08:00`)]],
    ["UPDATE inventory_custody_entries SET created_at=$3::timestamp AT TIME ZONE $4 WHERE laboratory_id=$1 AND delivery_movement_id=$2 AND kind='consumido'",
      [lab, s.entrega, ...instante(`${p1Dia} 10:00`)]],
    ['UPDATE piecework_participations SET created_at=$3::timestamp AT TIME ZONE $4 WHERE laboratory_id=$1 AND id=$2', [lab, part.id, ...instante(`${p1Dia} 11:00`)]],
    ['UPDATE order_admin SET cancelled_at=$3::timestamp AT TIME ZONE $4 WHERE laboratory_id=$1 AND order_id=$2', [lab, o.orderId, ...instante(`${p1Dia} 12:00`)]],
  ]);
  const metodo = (await rentabilidad(S.finanzas, per.p2)).visibilidad.metodo;
  const consumo = await materialDe(o.orderId, metodo, 'consumo_custodia');
  assert.ok(consumo.n === 1 && Number(consumo.v) > 0, JSON.stringify(consumo));
  const fila = r => r.items.find(i => i.order_id === o.orderId);
  const filaDe = f => f && {material: f.material, movimientos: f.movimientos, custodia: f.material_en_custodia, mano_obra: f.mano_obra, estado_mo: f.mano_obra_estado,
    margen: f.margen, el: f.cancelada_el};
  const base1 = await rentabilidad(S.finanzas, per.p1), base2 = await rentabilidad(S.finanzas, per.p2);
  assert.deepEqual(filaDe(fila(base1)), {material: consumo.v, movimientos: 1, custodia: 1, mano_obra: null, estado_mo: 'pendiente', margen: null, el: p1Dia},
    'P1: su fila con el consumo previo, lo entregado aún en custodia y el destajo sin calcular');
  // Sin costo posterior todavía. En P1, el de su cancelación, la línea la nombra solo por lo entregado aún sin resolver (estado
  // vigente, como el costo de órdenes canceladas): lo que se resuelva contará en el periodo en que se registre.
  let k = costoDe(base1.costo_posterior_canceladas_en_produccion, o.orderId);
  assert.deepEqual(k && {material: k.material, movimientos: k.movimientos, custodia: k.material_en_custodia, mano_obra: k.mano_obra, participaciones: k.participaciones},
    {material: null, movimientos: 0, custodia: 1, mano_obra: null, participaciones: 0}, 'P1: aviso de lo entregado sin resolver, sin importes');
  assert.ok(!costoDe(base2.costo_posterior_canceladas_en_produccion, o.orderId), 'P2: nada todavía');

  // Hoy (P2) se calcula la nómina y lo entregado que quedaba se pierde: los dos se conocen después de la cancelación.
  await calcularNomina();
  const d = await destajoDe(part.id);
  assert.ok(d.outcome === 'pagable' && Number(d.monto) > 0, JSON.stringify(d));
  const k0 = await uno('SELECT revision::text AS revision,pending::text AS pending,assigned::text AS assigned FROM inventory_delivery_custody WHERE laboratory_id=$1 AND delivery_movement_id=$2',
    [lab, s.entrega]);
  const motivo = (await uno("SELECT code FROM tech_catalog_items WHERE laboratory_id=$1 AND catalog_key='motivos_merma' AND active ORDER BY ordinal,code LIMIT 1", [lab])).code;
  ok(await http.post(S.almacen, `/api/v1/inventario/material-entregado/${s.entrega}/resolucion`, {expected_revision: k0.revision,
    lines: [{kind: 'perdido', quantity: Number(k0.pending) > 0 ? k0.pending : k0.assigned, reason_code: motivo, note: 'Prueba AUD-70: perdido después de cancelar · SINTÉTICO'}]}));
  const perdida = await materialDe(o.orderId, metodo, 'perdida_custodia');
  assert.ok(perdida.n === 1 && Number(perdida.v) > 0, JSON.stringify(perdida));
  const x1 = await rentabilidad(S.finanzas, per.p1), x2 = await rentabilidad(S.finanzas, per.p2);
  // P1, ya informado, no cambia: su fila conserva el costo que se conocía al cancelarse (antes de AUD-70 sumaba la pérdida y el destajo).
  assert.deepEqual(filaDe(fila(x1)), filaDe(fila(base1)), 'la fila de P1 no cambia');
  assert.deepEqual([x1.totales.material_registrado, x1.totales.mano_obra_registrada, x1.totales.margen], [base1.totales.material_registrado, base1.totales.mano_obra_registrada,
    base1.totales.margen], 'los totales de P1 no cambian');
  assert.notEqual(fila(x1).material, (await materialDe(o.orderId, metodo)).v, 'control: hoy la orden tiene más material del que su fila cuenta');
  // P2: «costo posterior de órdenes canceladas en producción», con la fecha de su cargo y la de su cancelación.
  k = costoDe(x2.costo_posterior_canceladas_en_produccion, o.orderId);
  assert.deepEqual(k && {material: k.material, movimientos: k.movimientos, mano_obra: k.mano_obra, participaciones: k.participaciones, pendientes: k.participaciones_pendientes,
    cargo: k.cargo_emitido, el: k.cancelada_el, antes: k.cancelada_antes_del_periodo, en_produccion: k.en_produccion},
  {material: perdida.v, movimientos: 1, mano_obra: d.monto, participaciones: 1, pendientes: 0, cargo: p1Dia, el: p1Dia, antes: true, en_produccion: true},
  'P2: la pérdida y el destajo calculado después');
  const b = base2.costo_posterior_canceladas_en_produccion, c2 = x2.costo_posterior_canceladas_en_produccion;
  assert.deepEqual(cifras(c2), {...cifras(b), ordenes: b.ordenes + 1, material: await mas(b.material, perdida.v), movimientos: b.movimientos + 1,
    mano_obra: await mas(b.mano_obra, d.monto), participaciones: b.participaciones + 1, total: await mas(b.total, perdida.v, d.monto)}, 'los totales de P2 los suman');
  assert.ok(!costoDe(x1.costo_posterior_canceladas_en_produccion, o.orderId), 'P1 no tiene costo posterior de la orden (y ya no queda nada sin resolver)');
  assert.deepEqual(cifras(x1.costo_posterior_canceladas_en_produccion), {...cifras(base1.costo_posterior_canceladas_en_produccion),
    ordenes: base1.costo_posterior_canceladas_en_produccion.ordenes - 1}, 'P1: ningún importe cambia; solo deja de nombrarla por la custodia resuelta');
  assert.ok(!costoDe(x2.costo_canceladas, o.orderId), 'es una fila: no está en el costo de órdenes canceladas');
  // Ningún costo desaparece: fila (P1) + costo posterior (P2) = todo el material de la orden y su destajo vigente.
  assert.equal(await mas(fila(x1).material, k.material), (await materialDe(o.orderId, metodo)).v);
  assert.equal(await mas(fila(x1).mano_obra ?? '0', k.mano_obra), d.monto);
  // Su desglose dice qué se registró después de la cancelación y qué se conocía del destajo al cancelarse.
  const det = ok(await http.get(S.finanzas, `/api/v1/finanzas/rentabilidad/ordenes/${o.orderId}?desde=${per.p1.desde}&hasta=${per.p1.hasta}`));
  assert.deepEqual(det.materiales.map(m => [m.movement_type, m.posterior_a_cancelacion]), [['consumo_custodia', false], ['perdida_custodia', true]]);
  assert.deepEqual(det.participaciones.map(p => [p.monto, p.monto_al_cancelar, p.estado_al_cancelar]), [[d.monto, null, 'sin_calculo']]);
  assert.deepEqual([det.orden.material, det.orden.mano_obra_estado], [consumo.v, 'pendiente'], 'el desglose de la fila: lo de la cancelación');
  // Inteligencia › Rentabilidad (últimos 30 días = P2): el mismo costo posterior.
  const bi = ok(await http.get(S.finanzas, '/api/v1/inteligencia/rentabilidad?periodo=30d'));
  assert.deepEqual(cifras(bi.costos.costo_posterior_canceladas), cifras(c2), 'Inteligencia: el mismo costo posterior');
  // DEC-5: con nómina y sin costos de inventario, el destajo y no el material; sin ninguno, nada.
  const nom = (await rentabilidad(S.lectorNomina, per.p2)).costo_posterior_canceladas_en_produccion;
  assert.deepEqual([nom.visible, nom.material, nom.total, costoDe(nom, o.orderId)?.mano_obra, costoDe(nom, o.orderId)?.material], [true, null, null, d.monto, null]);
  assert.deepEqual((await rentabilidad(S.lector, per.p2)).costo_posterior_canceladas_en_produccion, {visible: false, material_motivo: 'sin_permiso', mano_obra_motivo: 'sin_permiso'});
});
