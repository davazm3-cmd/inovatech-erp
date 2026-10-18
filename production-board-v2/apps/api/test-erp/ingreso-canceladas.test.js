import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {owner, sesion, nuevaApp, cliente, capturarOrden, aprobarOrden, procesarEventos, config, pagosYCostos} from './helpers.js';

// AUD-37 y AUD-38 (decisiones de David del 2026-10-07) en Finanzas › Rentabilidad e Inteligencia, sobre PostgreSQL real con
// los comandos reales:
//  · AUD-37: la cancelada antes de producción sigue fuera del ingreso; la cancelada en producción (D27) cuenta como venta: es una
//    fila de la rentabilidad, con su costo, y además se muestra aparte como «cancelada en producción». Lo que distingue los dos
//    casos es el dato con que la cancelación decide la nota (D28): si la orden tiene unidades de producción.
//  · AUD-38: Rentabilidad muestra aparte, en el periodo de la cancelación, el «costo de órdenes canceladas» (material y destajo)
//    de las canceladas que no son filas: las de antes de producción y las que no tienen cargo. Ningún costo desaparece. Cada parte
//    solo con su permiso (DEC-5): material con «Pagos y costos» y método de costeo; destajo con nómina.
// Periodos: P2 = los últimos 30 días (incluye hoy, el día de las cancelaciones) y P1 = los 30 anteriores. Datos sintéticos:
// órdenes nuevas de CLN-001 (paciente «· SINTÉTICO») y lotes recibidos aquí.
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
  // Usuarios SINTÉTICOS: solo finanzas.leer (ni costos ni nómina) y finanzas.leer con nómina (sin costos de inventario).
  for (const [clave, permisos] of [['lector', ['finanzas.leer']], ['lectorNomina', ['finanzas.leer', 'nomina.leer']]]) {
    const role = randomUUID(), user = randomUUID();
    await owner.query('INSERT INTO roles(laboratory_id,id,label) VALUES($1,$2,$3)', [lab, role, `Prueba AUD-38 ${clave} ${role.slice(0, 6)} · SINTÉTICO`]);
    for (const p of permisos) {
      await owner.query("INSERT INTO role_permissions(id,laboratory_id,role_id,permission,scope,dentist_id) VALUES($1,$2,$3,$4,'laboratorio',NULL)", [randomUUID(), lab, role, p]);
    }
    await owner.query('INSERT INTO users(laboratory_id,id,display_name) VALUES($1,$2,$3)', [lab, user, `Lector AUD-38 ${clave} · SINTÉTICO`]);
    await owner.query('INSERT INTO user_roles(laboratory_id,user_id,role_id) VALUES($1,$2,$3)', [lab, user, role]);
    S[clave] = await sesion(user);
  }
});
after(async () => {await pagosYCostos(http, S.admin, CON_PAGOS, false); await app.close(); await runtime.end(); await owner.end();});

const ok = (r, status = 200) => {assert.equal(r.status, status, JSON.stringify(r.body)); return r.body;};
const uno = async (sql, args = []) => (await owner.query(sql, args)).rows[0];
const mas = async (...v) => (await uno('SELECT coalesce(sum(x::numeric),0)::numeric(14,2)::text AS s FROM unnest($1::text[]) x', [v])).s;
const hoyMas = async dias => (await uno('SELECT ((clock_timestamp() AT TIME ZONE $1)::date+$2::int)::text AS d', [tz, dias])).d;
async function ventanas() {
  return {hoy: await hoyMas(0), p2: {desde: await hoyMas(-29), hasta: await hoyMas(0)}, p1: {desde: await hoyMas(-59), hasta: await hoyMas(-30)}};
}
const rentabilidad = async (who, p, q = null) => ok(await http.get(who,
  `/api/v1/finanzas/rentabilidad/ordenes?actualizar=1&desde=${p.desde}&hasta=${p.hasta}${q ? `&q=${encodeURIComponent(q)}` : ''}`));
const costoDe = (r, orderId) => r.costo_canceladas.items.find(i => i.order_id === orderId);
// Material cargado a la orden con la función de Inventarios (oráculo independiente de dominio/rentabilidad.js).
const materialDe = (orderId, metodo) => uno(`SELECT round(sum(quantity*unit_cost),2)::text AS v,count(*)::int AS n,count(*) FILTER (WHERE unit_cost IS NULL)::int AS sin_costo
  FROM inventory_material_charges($1,$3::text) WHERE order_id=$2`, [lab, orderId, metodo]);
const cargoDe = orderId => uno("SELECT id,amount::text AS importe,folio FROM charges WHERE laboratory_id=$1 AND order_id=$2 AND kind='orden'", [lab, orderId]);

// Orden de CLN-001 aprobada (con `aprobar`, por omisión Coordinación) y con su demanda reservada (D1: la reserva nace al aprobar).
async function ordenNueva({incorporar = false, aprobar = null} = {}) {
  const {orderId, workIds} = await capturarOrden(http, S.recepcion, {customerCode: 'CLN-001', patient: `Paciente AUD-38 ${sufijo}-${++seq} · SINTÉTICO`});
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
  let r = ok(await http.post(S.almacen, '/api/v1/inventario/recepciones', {contract_version: '1', warehouse_id: res.warehouse_id, reference: `AUD-38 ${sufijo}-${++seq}`,
    lines: [{sku_id: sku.id, new_lot: {code: `A38-${sufijo}-${seq}`, expires_at: await hoyMas(400)}, quantity: '5'}]}), 201);
  const lote = r.lines[0].lot_id;
  r = ok(await http.post(S.almacen, '/api/v1/inventario/surtidos', {contract_version: '1', order_id: o.orderId, warehouse_id: res.warehouse_id,
    lines: [{reservation_id: res.id, lot_id: lote, quantity: res.q}]}), 201);
  return {entrega: r.movements[0].movement_id, lote, cantidad: res.q};
}
const consumir = (o, lote, quantity) => http.post(S.tecnico, '/api/v1/inventario/consumos', {unit_id: o.unidad.id, warehouse_id: null, lines: [{lot_id: lote, quantity}]});
async function cancelar(orderId, reason) {
  const d = ok(await http.get(S.admin, `/api/v1/tablero/ordenes/${orderId}`));
  return ok(await http.post(S.admin, `/api/v1/tablero/ordenes/${orderId}/cancelacion`, {expected_revision: d.revision, reason}));
}
// Lleva el cargo de la orden a `dia` (fecha de emisión y registro) con SQL de dueño; solo en esta transacción se suspenden los
// disparadores (el cargo es inmutable para la aplicación), como en ingreso-neto-periodos.test.js.
async function cargoAlDia(orderId, dia) {
  const c = await owner.connect();
  try {
    await c.query('BEGIN');
    await c.query('SET LOCAL session_replication_role = replica');
    const r = await c.query(`UPDATE charges SET issued_on=$3::date,created_at=($3::date::timestamp+time '10:00') AT TIME ZONE $4
      WHERE laboratory_id=$1 AND order_id=$2 AND kind='orden'`, [lab, orderId, dia, tz]);
    assert.equal(r.rowCount, 1, 'la orden tiene su cargo');
    await c.query('COMMIT');
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally {c.release();}
}
// Totales comparables del costo de canceladas.
const totalesCosto = c => ({ordenes: c.ordenes, material: c.material, movimientos: c.movimientos, custodia: c.ordenes_con_material_en_custodia, mano_obra: c.mano_obra,
  participaciones: c.participaciones, pendientes: c.participaciones_pendientes, total: c.total});
// AUD-37: «así ventas, saldo y DSO cuadran». Ingreso cargado, saldo por cobrar y DSO que muestra Inteligencia (últimos 30 días),
// y lo «por decidir» de su antigüedad (AUD-59), que el DSO no cuenta.
async function cuadre() {
  const rent = ok(await http.get(S.finanzas, '/api/v1/inteligencia/rentabilidad?periodo=30d'));
  const fin = ok(await http.get(S.finanzas, '/api/v1/inteligencia/finanzas?periodo=30d'));
  const valor = (d, id) => d.kpis.find(k => k.id === id).valor;
  return {ingreso: valor(rent, 'rentabilidad.ingreso_cargado'), saldo: valor(fin, 'finanzas.saldo_por_cobrar'), dso: valor(fin, 'finanzas.dso'), dias: fin.periodo.dias,
    porDecidir: fin.aging.por_decidir.monto};
}
// DSO = (saldo − por decidir) ÷ ingreso × días (oráculo en numeric, con las cifras que muestra Inteligencia; AUD-59).
const dsoDe = async x => (await uno('SELECT CASE WHEN $2::numeric>0 THEN round(($1::numeric-$4::numeric)/$2::numeric*$3::int,1)::text END AS v',
  [x.saldo, x.ingreso, x.dias, x.porDecidir])).v;
// Saldo del cargo de la orden: importe − aplicaciones de pago − notas de crédito (la cuenta del cliente).
const saldoCargo = async orderId => (await uno(`SELECT (ch.amount
    -coalesce((SELECT sum(a.amount) FROM payment_applications a WHERE a.laboratory_id=ch.laboratory_id AND a.charge_id=ch.id),0)
    -coalesce((SELECT sum(x.amount) FROM charge_credits x WHERE x.laboratory_id=ch.laboratory_id AND x.charge_id=ch.id),0))::numeric(14,2)::text AS s
  FROM charges ch WHERE ch.laboratory_id=$1 AND ch.order_id=$2 AND ch.kind='orden'`, [lab, orderId])).s;

test('AUD-38: el material perdido de una cancelada antes de producción sale en «costo de órdenes canceladas» del periodo de su cancelación; no es fila ni ingreso (AUD-37)', async () => {
  const per = await ventanas();
  const p1Dia = await hoyMas(-40);
  const base2 = await rentabilidad(S.finanzas, per.p2), base1 = await rentabilidad(S.finanzas, per.p1);
  assert.deepEqual([base2.visibilidad.material, base2.visibilidad.mano_obra, base2.costo_canceladas.visible], [true, true, true], 'Finanzas con «Pagos y costos» ve los dos costos');
  const metodo = base2.visibilidad.metodo;
  const c0 = await cuadre();

  // Orden aprobada sin incorporar (nunca llega a producción), con su colorante entregado a la custodia; su cargo se lleva a P1.
  const o = await ordenNueva();
  assert.equal(o.unidad, null, 'sin unidades de producción');
  const {importe} = await cargoDe(o.orderId);
  const s = await surtirColorante(o);
  await cargoAlDia(o.orderId, p1Dia);
  const can = await cancelar(o.orderId, 'Prueba AUD-38: cancelada antes de producción con material entregado · SINTÉTICO');
  assert.equal(can.credit_note?.amount, importe, 'D28: antes de producción, la nota automática deja el saldo en cero');
  assert.deepEqual(can.material_to_resolve.map(m => m.quantity), [s.cantidad], 'lo entregado queda por resolver');

  // Cancelada, con lo entregado aún por resolver: la orden ya está en la línea aparte (P2, el de su cancelación) con su material en
  // custodia, sin costo todavía; ni es fila ni cuenta en el ingreso de P1 (su cargo) ni de P2 (su nota automática).
  const x2 = await rentabilidad(S.finanzas, per.p2), x1 = await rentabilidad(S.finanzas, per.p1);
  let k = costoDe(x2, o.orderId);
  assert.deepEqual(k && {en_produccion: k.en_produccion, material: k.material, custodia: k.material_en_custodia, el: k.cancelada_el, folio: k.folio},
    {en_produccion: false, material: null, custodia: 1, el: per.hoy, folio: o.folio}, 'en la línea aparte, con su material en custodia');
  assert.deepEqual(totalesCosto(x2.costo_canceladas), {...totalesCosto(base2.costo_canceladas), ordenes: base2.costo_canceladas.ordenes + 1,
    custodia: base2.costo_canceladas.ordenes_con_material_en_custodia + 1}, 'lo entregado aún no es costo: solo cuenta la orden y su custodia');
  assert.ok(!x1.costo_canceladas.items.some(i => i.order_id === o.orderId) && x1.costo_canceladas.ordenes === base1.costo_canceladas.ordenes,
    'P1, el periodo de su cargo, no la muestra: va en el de su cancelación');
  assert.ok(![...x1.items, ...x2.items].some(i => i.order_id === o.orderId), 'no es fila de ningún periodo');
  assert.deepEqual([x1.ingreso_neto, x2.ingreso_neto], [base1.ingreso_neto, base2.ingreso_neto], 'fuera del ingreso en todos los periodos (R-194)');
  assert.ok(x2.canceladas.items.some(i => i.order_id === o.orderId) && !x2.canceladas_en_produccion.items.some(i => i.order_id === o.orderId),
    'es una cancelada antes de producción, no en producción (AUD-37)');
  // AUD-37, ventas, saldo y DSO cuadran: fuera de ventas y con su saldo en cero (D28), no mueve ni el ingreso, ni el saldo por
  // cobrar, ni el DSO.
  assert.equal(await saldoCargo(o.orderId), '0.00', 'D28: su cargo queda en cero');
  const c1 = await cuadre();
  assert.deepEqual([c1.ingreso, c1.saldo, c1.dso], [c0.ingreso, c0.saldo, c0.dso], 'ni la venta, ni el saldo, ni el DSO cambian');

  // Almacén resuelve lo entregado como perdido: ese material es costo de la orden y sale en la línea aparte con su valor.
  const motivo = (await uno("SELECT code FROM tech_catalog_items WHERE laboratory_id=$1 AND catalog_key='motivos_merma' AND active ORDER BY ordinal,code LIMIT 1", [lab])).code;
  const custodia = await uno('SELECT revision::text AS revision,pending::text AS pending FROM inventory_delivery_custody WHERE laboratory_id=$1 AND delivery_movement_id=$2',
    [lab, s.entrega]);
  ok(await http.post(S.almacen, `/api/v1/inventario/material-entregado/${s.entrega}/resolucion`, {expected_revision: custodia.revision,
    lines: [{kind: 'perdido', quantity: custodia.pending, reason_code: motivo, note: 'Prueba AUD-38: se perdió tras la cancelación · SINTÉTICO'}]}));
  const m = await materialDe(o.orderId, metodo);
  assert.ok(m.n > 0 && m.sin_costo === 0 && Number(m.v) > 0, `la pérdida es un cargo de material con costo: ${JSON.stringify(m)}`);
  const y2 = await rentabilidad(S.finanzas, per.p2);
  k = costoDe(y2, o.orderId);
  assert.deepEqual(k && [k.material, k.movimientos, k.material_en_custodia, k.mano_obra, k.participaciones], [m.v, m.n, 0, null, 0], 'con el valor de Inventarios');
  assert.deepEqual(totalesCosto(y2.costo_canceladas), {...totalesCosto(x2.costo_canceladas), material: await mas(x2.costo_canceladas.material, m.v),
    movimientos: x2.costo_canceladas.movimientos + m.n, custodia: x2.costo_canceladas.ordenes_con_material_en_custodia - 1,
    total: await mas(x2.costo_canceladas.total, m.v)}, 'el total suma su material');
  assert.equal(y2.costo_canceladas.total, await mas(y2.costo_canceladas.material, y2.costo_canceladas.mano_obra), 'total = material + destajo');
  assert.deepEqual([y2.ingreso_neto, y2.totales.material_registrado], [base2.ingreso_neto, base2.totales.material_registrado],
    'ni el ingreso ni el material de las filas cambian: el costo va aparte');
  // Con la misma búsqueda que las filas: su folio la encuentra; otro texto, no.
  const q = (await rentabilidad(S.finanzas, per.p2, o.folio)).costo_canceladas;
  assert.ok(q.items.some(i => i.order_id === o.orderId && i.material === m.v), 'la búsqueda por su folio la encuentra');
  assert.ok(q.items.every(i => `${i.folio} ${i.charge_folio ?? ''} ${i.customer_name ?? ''}`.includes(o.folio)) && q.ordenes === q.items.length, 'solo lo que coincide');
  assert.equal((await rentabilidad(S.finanzas, per.p2, `sin-coincidencia-${sufijo}`)).costo_canceladas.ordenes, 0);
  // Inteligencia › Rentabilidad muestra el mismo costo junto al costo directo (últimos 30 días = P2).
  const bi = ok(await http.get(S.finanzas, '/api/v1/inteligencia/rentabilidad?periodo=30d'));
  assert.equal(bi.costos.estado, 'ok');
  assert.deepEqual(totalesCosto(bi.costos.costo_canceladas), totalesCosto(y2.costo_canceladas), 'Inteligencia: el mismo costo de canceladas');
  assert.deepEqual([bi.canceladas, bi.canceladas_en_produccion], [{ordenes: y2.canceladas.ordenes, importe: y2.canceladas.importe, notas_credito: y2.canceladas.notas_credito},
    {ordenes: y2.canceladas_en_produccion.ordenes, importe: y2.canceladas_en_produccion.importe, notas_credito: y2.canceladas_en_produccion.notas_credito,
      neto: y2.canceladas_en_produccion.neto}], 'Inteligencia: las mismas canceladas aparte');
  // Una cancelada antes de producción no tiene rentabilidad: el desglose lo rechaza y remite a la línea aparte.
  const det = await http.get(S.finanzas, `/api/v1/finanzas/rentabilidad/ordenes/${o.orderId}`);
  assert.deepEqual([det.status, det.body.code], [409, 'ORDEN_CANCELADA']);
  assert.match(det.body.message, /antes de producción.*costo de órdenes canceladas/);

  // DEC-5: sin costos de inventario ni nómina no se calcula nada; con nómina sola, el destajo y no el material.
  const sin = await rentabilidad(S.lector, per.p2);
  assert.deepEqual(sin.costo_canceladas, {visible: false, material_motivo: 'sin_permiso', mano_obra_motivo: 'sin_permiso'}, 'sin permisos de costos, ninguna cifra');
  const nom = await rentabilidad(S.lectorNomina, per.p2);
  assert.deepEqual([nom.costo_canceladas.visible, nom.costo_canceladas.visibilidad, nom.costo_canceladas.material, nom.costo_canceladas.total],
    [true, {material: false, mano_obra: true}, null, null], 'sin «Pagos y costos» no hay material ni total');
  assert.ok(!costoDe(nom, o.orderId), 'su único costo es material: sin permiso de costos no aparece');
  assert.ok(nom.costo_canceladas.items.every(i => i.material === null));
});

test('AUD-37 y AUD-38: la cancelada en producción con cargo es una fila con su material (su costo va con ella) y no entra al costo de canceladas', async () => {
  const per = await ventanas();
  const base = await rentabilidad(S.finanzas, per.p2);
  const metodo = base.visibilidad.metodo;
  const c0 = await cuadre();
  const o = await ordenNueva({incorporar: true});
  assert.ok(o.unidad, 'entra a producción al aprobarla');
  const {importe} = await cargoDe(o.orderId);
  const s = await surtirColorante(o);
  assert.equal((await consumir(o, s.lote, '0.1')).status, 201, 'consume parte del colorante entregado');
  const can = await cancelar(o.orderId, 'Prueba AUD-37: cancelada en producción con material consumido · SINTÉTICO');
  assert.deepEqual([can.credit_note, can.units_cancelled.map(u => u.code)], [null, [o.unidad.code]], 'en producción el cargo no cambia (D27)');
  const m = await materialDe(o.orderId, metodo);
  assert.ok(m.n > 0 && m.sin_costo === 0, JSON.stringify(m));

  const x = await rentabilidad(S.finanzas, per.p2);
  const fila = x.items.find(i => i.order_id === o.orderId);
  assert.deepEqual(fila && {ingreso: fila.ingreso, material: fila.material, custodia: fila.material_en_custodia, el: fila.cancelada_el},
    {ingreso: importe, material: m.v, custodia: 1, el: per.hoy}, 'fila del periodo de su cargo, con su material y la marca de cancelada en producción');
  assert.equal(x.ingreso_neto, await mas(base.ingreso_neto, importe), 'cuenta como venta');
  assert.equal(x.totales.material_registrado, await mas(base.totales.material_registrado, m.v), 'su material está en el de las filas');
  assert.ok(!costoDe(x, o.orderId), 'no entra al costo de canceladas: su costo va con su fila');
  assert.deepEqual(totalesCosto(x.costo_canceladas), totalesCosto(base.costo_canceladas), 'el costo de canceladas no cambia');
  const p = x.canceladas_en_produccion.items.find(i => i.order_id === o.orderId);
  assert.deepEqual(p && [p.importe, p.notas_credito, p.neto], [importe, '0.00', importe], 'aparte como cancelada en producción, con su neto');
  assert.deepEqual([x.canceladas.ordenes, x.canceladas_en_produccion.ordenes], [base.canceladas.ordenes, base.canceladas_en_produccion.ordenes + 1]);
  // AUD-37, ventas, saldo y DSO cuadran en el mismo periodo: su cargo está a la vez en el ingreso y, con su saldo, en el saldo por
  // cobrar, que el DSO divide entre ese mismo ingreso.
  const saldo = await saldoCargo(o.orderId);
  assert.ok(Number(saldo) > 0, 'el cargo sigue abierto: decide Finanzas');
  const c1 = await cuadre();
  assert.deepEqual([c1.ingreso, c1.saldo], [await mas(c0.ingreso, importe), await mas(c0.saldo, saldo)], 'la venta suma su cargo y el saldo, su saldo');
  assert.equal(c1.dso, await dsoDe(c1), 'DSO = saldo ÷ ingreso × días, los dos con la cancelada en producción');
  // AUD-59: llegó a producción, así que no es «orden cancelada · por decidir»: su saldo sigue en su tramo y en el numerador del
  // DSO. El oráculo del DSO resta lo por decidir que da el servidor; sin estas comprobaciones no vería el error de contarla ahí.
  assert.equal(c1.porDecidir, c0.porDecidir, 'Inteligencia: lo por decidir no cambia');
  const {folio: cargoFolio} = await cargoDe(o.orderId);
  const ag = ok(await http.get(S.finanzas, '/api/v1/finanzas/aging'));
  const cg = ag.clientes.flatMap(c => c.cargos).find(c => c.folio === cargoFolio);
  assert.deepEqual(cg && [cg.por_decidir, Number.isInteger(cg.tramo), cg.balance], [false, true, saldo], 'Finanzas: su saldo, en su tramo');
  assert.ok(!ag.por_decidir.items.some(i => i.folio === cargoFolio), 'Finanzas: no está aparte, como por decidir');
  // Su desglose responde como el de cualquier orden: el material suma lo de su fila.
  const det = ok(await http.get(S.finanzas, `/api/v1/finanzas/rentabilidad/ordenes/${o.orderId}`));
  assert.equal(await mas(...det.materiales.map(r => r.costo)), m.v);
  assert.equal(det.custodia.length, 1, 'lo entregado sin consumir queda por resolver');
});

test('AUD-38: la cancelada en producción sin cargo (importe manual 0, AUD-27) lleva su material y su destajo a la línea aparte; no es fila ni cancelada con cargo', async () => {
  const per = await ventanas();
  const base = await rentabilidad(S.finanzas, per.p2);
  const metodo = base.visibilidad.metodo;
  // Sin precio en la lista del cliente (retiro con el comando real, restituido al terminar) se aprueba con importe manual 0: sin cargo.
  let listId = null, item = null, antes = null;
  const precio = async () => uno('SELECT price::text AS price,revision::text AS revision FROM price_list_items WHERE laboratory_id=$1 AND price_list_id=$2 AND catalog_item_id=$3',
    [lab, listId, item]);
  const aprobarSinCargo = async orderId => {
    const q0 = ok(await http.get(S.admin, `/api/v1/tablero/ordenes/${orderId}/cotizacion`));
    listId = q0.pricing.price_list_id;
    item = (await uno(`SELECT v.catalog_item_id AS id FROM works w JOIN work_versions v ON (v.laboratory_id,v.work_id,v.work_revision)=(w.laboratory_id,w.id,w.work_revision)
      WHERE w.laboratory_id=$1 AND w.order_id=$2`, [lab, orderId])).id;
    antes = await precio();
    ok(await http.post(S.admin, '/api/v1/configuracion/precios/retiro', {reason: `Faltante para probar AUD-38 (${sufijo})`,
      retiros: [{price_list_id: listId, catalog_item_id: item, expected_revision: antes.revision}]}));
    try {
      const q = ok(await http.get(S.admin, `/api/v1/tablero/ordenes/${orderId}/cotizacion`));
      assert.equal(q.manual_amount_allowed, true, 'falta el precio: el importe manual se admite');
      return ok(await http.post(S.admin, `/api/v1/tablero/ordenes/${orderId}/aprobacion`, {expected_revision: q.revision, priority: 'normal',
        committed_due_date: q.suggested_committed_due_date, manual_amount: '0', manual_reason: 'Prueba AUD-38: sin cargo mientras falta el precio · SINTÉTICO', incorporar: true}));
    } finally {
      ok(await http.post(S.admin, '/api/v1/configuracion/precios', {reason: `Restituye el precio (${sufijo})`,
        cambios: [{price_list_id: listId, catalog_item_id: item, expected_revision: (await precio()).revision, price: antes.price}]}));
    }
  };
  const o = await ordenNueva({aprobar: aprobarSinCargo});
  assert.deepEqual([o.ap.charge_folio, Boolean(o.unidad)], [null, true], 'aprobada sin cargo y en producción');
  assert.equal(await cargoDe(o.orderId), undefined);
  const s = await surtirColorante(o);
  assert.equal((await consumir(o, s.lote, '0.1')).status, 201);
  // La unidad sale de su primera estación con su participación de destajo (aún sin cálculo de nómina).
  const staff = (await uno("SELECT id FROM staff_members WHERE laboratory_id=$1 AND employee_code='EMP-01'", [lab])).id;
  const unidad = await uno('SELECT revision::text AS revision FROM production_units WHERE laboratory_id=$1 AND id=$2', [lab, o.unidad.id]);
  ok(await http.post(S.coordinador, `/api/v1/produccion/unidades/${o.unidad.id}/avance`, {expected_revision: unidad.revision,
    participacion: {responsable_staff_id: staff, colaboradores: [], evidencia: true, completitud: 'completa'}}));
  const part = await uno('SELECT count(*)::int AS n FROM piecework_participations WHERE laboratory_id=$1 AND order_id=$2', [lab, o.orderId]);
  assert.equal(part.n, 1, 'su participación de destajo quedó registrada');
  const can = await cancelar(o.orderId, 'Prueba AUD-38: cancelada en producción sin cargo · SINTÉTICO');
  assert.deepEqual([can.charge_folio, can.credit_note, can.units_cancelled.length], [null, null, 1]);
  const m = await materialDe(o.orderId, metodo);
  assert.ok(m.n > 0 && m.sin_costo === 0, JSON.stringify(m));

  const x = await rentabilidad(S.finanzas, per.p2);
  const k = costoDe(x, o.orderId);
  assert.deepEqual(k && {en_produccion: k.en_produccion, material: k.material, custodia: k.material_en_custodia, participaciones: k.participaciones,
    pendientes: k.participaciones_pendientes, mano_obra: k.mano_obra, cargo: k.charge_folio},
  {en_produccion: true, material: m.v, custodia: 1, participaciones: 1, pendientes: 1, mano_obra: null, cargo: null},
  'en la línea aparte: su material y su destajo (sin cálculo de nómina, no suma y se dice)');
  assert.deepEqual(totalesCosto(x.costo_canceladas), {...totalesCosto(base.costo_canceladas), ordenes: base.costo_canceladas.ordenes + 1,
    material: await mas(base.costo_canceladas.material, m.v), movimientos: base.costo_canceladas.movimientos + m.n,
    custodia: base.costo_canceladas.ordenes_con_material_en_custodia + 1, participaciones: base.costo_canceladas.participaciones + 1,
    pendientes: base.costo_canceladas.participaciones_pendientes + 1, total: await mas(base.costo_canceladas.total, m.v)});
  assert.equal(x.costo_canceladas.en_produccion_sin_cargo, base.costo_canceladas.en_produccion_sin_cargo + 1, 'se cuenta como cancelada en producción sin cargo');
  assert.ok(!x.items.some(i => i.order_id === o.orderId), 'sin cargo no es fila');
  assert.ok(![...x.canceladas.items, ...x.canceladas_en_produccion.items].some(i => i.order_id === o.orderId), 'ni cancelada con cargo');
  assert.equal(x.ingreso_neto, base.ingreso_neto, 'sin cargo no mueve el ingreso');
  // Con nómina y sin costos de inventario: se ve su destajo, no su material.
  const nom = costoDe(await rentabilidad(S.lectorNomina, per.p2), o.orderId);
  assert.deepEqual(nom && [nom.material, nom.participaciones, nom.participaciones_pendientes], [null, 1, 1]);
});
