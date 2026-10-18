import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {owner, sesion, nuevaApp, cliente, capturarOrden, aprobarOrden, config} from './helpers.js';

// AUD-25 (decisión de David del 2026-10-06; R1 de la revisión de la etapa 3): un solo cálculo del ingreso neto, compartido por
// Inteligencia, Dentistas y Finanzas › Rentabilidad (dominio/ingreso-neto.js). La nota de crédito cuenta en su propia fecha y
// no reexpresa un periodo ya informado. Excepción R-194: la orden cancelada antes de producción sale de ventas, rentabilidad e
// indicadores en todos los periodos y se muestra aparte como «canceladas» (en el periodo de su cancelación). AUD-37 (David,
// 2026-10-07): la cancelada en producción (D27) cuenta como venta por lo que Finanzas no acredite y se muestra aparte como
// «cancelada en producción»; ventas, saldo y DSO cuadran. AUD-56 (David, 2026-10-07): los «cargos del mes» del estado de cuenta
// de Dentistas ya no usan este cálculo: son la cuenta del cliente, con las notas de crédito del mes aparte. AUD-71 (David,
// 2026-10-08): lo que cobranza decide cobrar de una cancelada antes de producción es venta en la fecha de la decisión, y una
// reversión (AUD-81) lo resta en la suya: los oráculos lo cuentan (ingreso-se-cobra.test.js lo prueba).
// Periodos: P2 = «Últimos 30 días» de Inteligencia (el de Dentistas «30 días») y P1 = su comparador, los 30 días previos. Para
// que una orden se apruebe en P1 se aprueba con el comando real y después se lleva la fecha de su cargo (el hecho que cuenta
// para el ingreso) a P1 con SQL de dueño en la base del arnés; la cancelación y las notas se registran con los comandos
// reales, en P2. Datos sintéticos: órdenes de la semilla de ejemplo, paciente «· SINTÉTICO».
let app, http;
const S = {};
const lab = config.labId;
const tz = config.laboratoryTimezone;
const CLIENTE = 'CLN-008';
before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  for (const u of ['admin', 'finanzas', 'recepcion', 'coordinador']) S[u] = await sesion(u);
});
after(async () => {await app.close(); await owner.end();});

const ok = (r, status = 200) => {assert.equal(r.status, status, JSON.stringify(r.body)); return r.body;};
const uno = async (sql, args) => (await owner.query(sql, args)).rows[0];
const mas = async (...v) => (await uno('SELECT coalesce(sum(x::numeric),0)::numeric(14,2)::text AS s FROM unnest($1::text[]) x', [v])).s;
const menos = async (a, b) => (await uno('SELECT ($1::numeric-$2::numeric)::numeric(14,2)::text AS s', [a, b])).s;
const kpi = (d, id) => d.kpis.find(k => k.id === id);

// Oráculo independiente del código (otra formulación de la misma definición): Σ de cargos emitidos en [d, h] − Σ de notas de
// crédito con fecha del laboratorio en [d, h], de cargos que no son de una orden cancelada antes de producción (sin unidades;
// la cancelada en producción cuenta, AUD-37), + Σ de decisiones «se cobra» con fecha en [d, h] − Σ de sus reversiones con fecha en
// [d, h] (AUD-71, AUD-81), − notas de crédito y + reversos de pago posteriores a una «se cobra» vigente (AUD-83, POSTERIORES_SE_COBRA);
// opcionalmente de un cliente.
// AUD-83, otra formulación: con la «se cobra» `d` vigente en el instante del movimiento (después de decidirla y antes de revertirla),
// cada nota de crédito del cargo (−) y cada aplicación negativa (el reverso de un pago) por lo que ese pago había aplicado al cargo
// hasta la decisión (+). Columnas: charge_id, importe, at (instante de la nota o del reverso del pago). $1 = laboratorio.
const POSTERIORES_SE_COBRA = `SELECT x.charge_id,-x.amount AS importe,x.created_at AS at FROM charge_credits x
      JOIN collection_decisions d ON (d.laboratory_id,d.charge_id)=(x.laboratory_id,x.charge_id) AND d.decision='se_cobra' AND d.decided_at<x.created_at
      WHERE x.laboratory_id=$1 AND NOT EXISTS(SELECT 1 FROM collection_decision_reversals r WHERE r.laboratory_id=d.laboratory_id AND r.decision_id=d.id AND r.reversed_at<=x.created_at)
    UNION ALL SELECT a.charge_id,least(-a.amount,pre.s),p.reversed_at FROM payment_applications a JOIN payments p ON (p.laboratory_id,p.id)=(a.laboratory_id,a.payment_id)
      JOIN collection_decisions d ON (d.laboratory_id,d.charge_id)=(a.laboratory_id,a.charge_id) AND d.decision='se_cobra' AND d.decided_at<a.created_at
      CROSS JOIN LATERAL (SELECT coalesce(sum(a0.amount),0) AS s FROM payment_applications a0 WHERE a0.laboratory_id=a.laboratory_id AND a0.payment_id=a.payment_id
        AND a0.charge_id=a.charge_id AND a0.created_at<=d.decided_at) pre
      WHERE a.laboratory_id=$1 AND a.amount<0 AND pre.s>0
        AND NOT EXISTS(SELECT 1 FROM collection_decision_reversals r WHERE r.laboratory_id=d.laboratory_id AND r.decision_id=d.id AND r.reversed_at<=a.created_at)`;
const VENTA = `(oa.cancelled_at IS NULL OR EXISTS(SELECT 1 FROM production_units pu WHERE pu.laboratory_id=ch.laboratory_id AND pu.order_id=ch.order_id))`;
const ORACULO = `SELECT coalesce(sum(v),0)::numeric(14,2)::text AS neto FROM (
    SELECT ch.amount AS v FROM charges ch LEFT JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(ch.laboratory_id,ch.order_id)
      WHERE ch.laboratory_id=$1 AND ch.issued_on BETWEEN $2::date AND $3::date AND ${VENTA} AND ($5::uuid IS NULL OR ch.customer_id=$5)
    UNION ALL SELECT -x.amount FROM charge_credits x JOIN charges ch ON (ch.laboratory_id,ch.id)=(x.laboratory_id,x.charge_id)
      LEFT JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(ch.laboratory_id,ch.order_id)
      WHERE x.laboratory_id=$1 AND (x.created_at AT TIME ZONE $4)::date BETWEEN $2::date AND $3::date AND ${VENTA}
        AND ($5::uuid IS NULL OR ch.customer_id=$5)
    UNION ALL SELECT d.amount FROM collection_decisions d JOIN charges ch ON (ch.laboratory_id,ch.id)=(d.laboratory_id,d.charge_id)
      WHERE d.laboratory_id=$1 AND d.decision='se_cobra' AND (d.decided_at AT TIME ZONE $4)::date BETWEEN $2::date AND $3::date AND ($5::uuid IS NULL OR ch.customer_id=$5)
    UNION ALL SELECT -d.amount FROM collection_decision_reversals r JOIN collection_decisions d ON (d.laboratory_id,d.id)=(r.laboratory_id,r.decision_id)
      JOIN charges ch ON (ch.laboratory_id,ch.id)=(d.laboratory_id,d.charge_id)
      WHERE r.laboratory_id=$1 AND (r.reversed_at AT TIME ZONE $4)::date BETWEEN $2::date AND $3::date AND ($5::uuid IS NULL OR ch.customer_id=$5)
    UNION ALL SELECT m.importe FROM (${POSTERIORES_SE_COBRA}) m JOIN charges ch ON (ch.laboratory_id,ch.id)=($1,m.charge_id)
      WHERE (m.at AT TIME ZONE $4)::date BETWEEN $2::date AND $3::date AND ($5::uuid IS NULL OR ch.customer_id=$5)) t`;
const oraculo = async (p, customerId = null) => (await uno(ORACULO, [lab, p.desde, p.hasta, tz, customerId])).neto;

// Periodos de Inteligencia (fechas del laboratorio): P2 actual y P1 su comparador.
async function periodos() {
  const d = ok(await http.get(S.admin, '/api/v1/inteligencia/rentabilidad?periodo=30d'));
  return {hoy: d.hoy, p2: {desde: d.periodo.desde, hasta: d.periodo.hasta}, p1: {desde: d.periodo.comparador.desde, hasta: d.periodo.comparador.hasta}};
}
const rentabilidad = async (p, q = null) => ok(await http.get(S.admin,
  `/api/v1/finanzas/rentabilidad/ordenes?actualizar=1&desde=${p.desde}&hasta=${p.hasta}${q ? `&q=${encodeURIComponent(q)}` : ''}`));

// Todo lo que muestran los tres módulos del ingreso del cliente y del laboratorio, leído con permiso de economía.
async function leer(per, cli) {
  const intel = ok(await http.get(S.admin, '/api/v1/inteligencia/rentabilidad?periodo=30d'));
  const conc = ok(await http.get(S.admin, '/api/v1/inteligencia/hechos?kpi=clientes.concentracion_top5&periodo=30d'));
  const hechos = ok(await http.get(S.admin, '/api/v1/inteligencia/hechos?kpi=rentabilidad.ingreso_cargado&periodo=30d'));
  const k = kpi(intel, 'rentabilidad.ingreso_cargado');
  const est = async (periodo, filtro = `&cliente=${cli.id}`) => ok(await http.get(S.admin, `/api/v1/dentistas/estadisticas?periodo=${periodo}${filtro}`)).economia;
  return {
    kpi: {valor: k.valor, previo: k.comparador?.valor_anterior ?? null}, intel, hechos,
    concCliente: conc.filas.find(f => f.cliente === cli.nombre)?.cargado ?? null,
    rentP2: await rentabilidad(per.p2), rentP1: await rentabilidad(per.p1),
    rentP2Cli: await rentabilidad(per.p2, cli.nombre), rentP1Cli: await rentabilidad(per.p1, cli.nombre),
    dent30: await est('30d'), dent90: await est('90d'), dent30Lab: await est('30d', ''),
    cuenta: ok(await http.get(S.admin, `/api/v1/dentistas/estado-cuenta/clientes/${cli.id}`)).resumen,
    estadoCuenta: ok(await http.get(S.admin, '/api/v1/dentistas/estado-cuenta')).kpis,
    // Series por mes: «cargado» de Inteligencia (todo el laboratorio, 6 meses) y «facturado por mes» de Dentistas (el cliente, 12
    // meses). `fin`: Inteligencia › Finanzas completa (saldo por cobrar y DSO).
    ...(fin => ({mensual: fin.mensual, fin}))(ok(await http.get(S.admin, '/api/v1/inteligencia/finanzas?periodo=30d'))), dent12: await est('12m'),
  };
}
// Ventas, saldo y DSO cuadran (AUD-37): el DSO del periodo es el saldo por cobrar al corte, sin lo «por decidir» de la antigüedad
// (AUD-59), ÷ el ingreso cargado del periodo × sus días, con las cifras que muestra Inteligencia (oráculo en numeric).
async function dsoCuadra(x, per) {
  const saldo = kpi(x.fin, 'finanzas.saldo_por_cobrar').valor, dso = kpi(x.fin, 'finanzas.dso').valor, porDecidir = x.fin.aging.por_decidir.monto;
  const esperado = (await uno('SELECT CASE WHEN $2::numeric>0 THEN round(($1::numeric-$5::numeric)/$2::numeric*($4::date-$3::date+1),1)::text END AS v',
    [saldo, x.kpi.valor, per.p2.desde, per.p2.hasta, porDecidir])).v;
  assert.equal(dso, esperado, `DSO = (saldo ${saldo} − por decidir ${porDecidir}) ÷ ingreso ${x.kpi.valor} × días del periodo`);
}
// Valor de un mes (AAAA-MM) en una serie mensual; un mes sin movimientos no aparece en la de Dentistas: vale 0.
const delMes = (serie, mes, campo) => serie.find(m => m.mes === mes)?.[campo] ?? '0.00';
// Los dos meses que mueven las pruebas: el del cargo llevado a P1 (40 días atrás, siempre un mes anterior) y el mes en curso.
const meses = (x, p1Dia, hoy) => ({
  intel: [delMes(x.mensual, p1Dia.slice(0, 7), 'cargado'), delMes(x.mensual, hoy.slice(0, 7), 'cargado')],
  dent: [delMes(x.dent12.por_mes, p1Dia.slice(0, 7), 'facturado'), delMes(x.dent12.por_mes, hoy.slice(0, 7), 'facturado')],
});

// Lleva el cargo de la orden a `dia` (fecha de emisión y registro): solo en esta transacción de dueño se suspenden los
// disparadores (el cargo es inmutable para la aplicación); nada más cambia.
async function cargoAlDia(orderId, dia) {
  const c = await owner.connect();
  try {
    await c.query('BEGIN');
    await c.query('SET LOCAL session_replication_role = replica');
    const r = await c.query(`UPDATE charges SET issued_on=$3::date,created_at=($3::date::timestamp+time '10:00') AT TIME ZONE $4
      WHERE laboratory_id=$1 AND order_id=$2 AND kind='orden' RETURNING id`, [lab, orderId, dia, tz]);
    assert.equal(r.rowCount, 1, 'la orden tiene su cargo');
    await c.query('COMMIT');
    return r.rows[0].id;
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally {c.release();}
}
// Lleva el registro de una nota de crédito a un instante dado en hora del laboratorio (`local`, 'AAAA-MM-DD HH:MI'), con la
// misma suspensión de disparadores que cargoAlDia (la nota es inmutable para la aplicación).
async function notaAlInstante(noteId, local) {
  const c = await owner.connect();
  try {
    await c.query('BEGIN');
    await c.query('SET LOCAL session_replication_role = replica');
    const r = await c.query('UPDATE charge_credits SET created_at=$3::timestamp AT TIME ZONE $4 WHERE laboratory_id=$1 AND id=$2', [lab, noteId, local, tz]);
    assert.equal(r.rowCount, 1, 'la nota existe');
    await c.query('COMMIT');
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally {c.release();}
}
// El importe de la orden es el de su cargo en la base: el acuse de la aprobación solo lo trae a quien ve la economía de las
// órdenes (Coordinación aprueba sin verlo y recibe el folio del cargo sin su importe; SPEC §3.3.1, H-07).
const cargoDe = orderId => uno(`SELECT ch.amount::text AS importe,ch.folio FROM charges ch WHERE ch.laboratory_id=$1 AND ch.order_id=$2 AND ch.kind='orden'`,
  [lab, orderId]);
async function ordenAprobada() {
  const {orderId, customerId} = await capturarOrden(http, S.recepcion, {customerCode: CLIENTE});
  const ap = await aprobarOrden(http, S.coordinador, orderId);
  const cargo = await cargoDe(orderId);
  assert.ok(cargo && Number(cargo.importe) > 0 && ap.charge_folio === cargo.folio, `la orden nace con cargo: ${JSON.stringify({ap, cargo})}`);
  const folio = (await uno('SELECT folio FROM order_admin WHERE laboratory_id=$1 AND order_id=$2', [lab, orderId])).folio;
  return {orderId, customerId, importe: cargo.importe, folio};
}
async function datosCliente() {
  return uno(`SELECT cu.id,cu.display_name AS nombre FROM customers cu JOIN customer_profiles cp ON (cp.laboratory_id,cp.customer_id)=(cu.laboratory_id,cu.id)
    WHERE cu.laboratory_id=$1 AND cp.code=$2`, [lab, CLIENTE]);
}

test('aprobada en un periodo y cancelada en el siguiente: el primero no la cuenta, el segundo no la resta y «canceladas» la muestra', async () => {
  const per = await periodos();
  const cli = await datosCliente();
  const p1Dia = (await uno('SELECT ($1::date-40)::text AS d', [per.hoy])).d;
  assert.ok(p1Dia >= per.p1.desde && p1Dia <= per.p1.hasta, `${p1Dia} cae en P1 ${JSON.stringify(per.p1)}`);
  const base = await leer(per, cli);

  // Control positivo: mientras no está cancelada, la orden cuenta en el periodo de su cargo (P2 al aprobarla; P1 al moverla).
  const a = await ordenAprobada();
  let x = await leer(per, cli);
  assert.equal(x.kpi.valor, await mas(base.kpi.valor, a.importe), 'aprobada hoy: cuenta en P2');
  assert.equal(x.dent30.facturado, await mas(base.dent30.facturado, a.importe), 'Dentistas (30 días) también');
  await cargoAlDia(a.orderId, p1Dia);
  x = await leer(per, cli);
  assert.equal(x.kpi.valor, base.kpi.valor, 'su cargo es de P1: P2 no la tiene');
  assert.equal(x.kpi.previo, await mas(base.kpi.previo, a.importe), 'P1 la cuenta mientras no está cancelada');
  assert.equal(x.rentP1.ingreso_neto, await mas(base.rentP1.ingreso_neto, a.importe));
  assert.ok(x.rentP1.items.some(i => i.order_id === a.orderId && i.ingreso === a.importe), 'Rentabilidad: fila de la orden en P1');
  assert.equal(x.dent90.facturado, await mas(base.dent90.facturado, a.importe), 'Dentistas (90 días, P1 y P2)');
  // Series por mes: el cargo cuenta en el mes de su emisión, no en el mes en curso.
  const m0 = meses(base, p1Dia, per.hoy);
  assert.deepEqual(meses(x, p1Dia, per.hoy), {intel: [await mas(m0.intel[0], a.importe), m0.intel[1]], dent: [await mas(m0.dent[0], a.importe), m0.dent[1]]},
    'Inteligencia (cargado por mes) y Dentistas (facturado por mes): el cargo en el mes de P1');

  // Cancelación hoy (P2), antes de producción: D28 deja el saldo en cero con una nota de crédito automática por el total.
  const d = ok(await http.get(S.admin, `/api/v1/tablero/ordenes/${a.orderId}`));
  const can = ok(await http.post(S.admin, `/api/v1/tablero/ordenes/${a.orderId}/cancelacion`, {expected_revision: d.revision,
    reason: 'Prueba AUD-25: aprobada en un periodo y cancelada en el siguiente · SINTÉTICO'}));
  assert.equal(can.credit_note?.amount, a.importe, 'nota automática por el total');
  x = await leer(per, cli);

  // El periodo 1 no la cuenta (en ningún módulo).
  assert.equal(x.kpi.previo, base.kpi.previo, 'Inteligencia: P1 sin la cancelada');
  assert.equal(x.rentP1.ingreso_neto, base.rentP1.ingreso_neto, 'Rentabilidad: P1 sin la cancelada');
  assert.equal(x.rentP1.totales.ingreso, base.rentP1.totales.ingreso);
  assert.ok(!x.rentP1.items.some(i => i.order_id === a.orderId), 'Rentabilidad: sin fila en P1');
  assert.equal(x.dent90.facturado, base.dent90.facturado, 'Dentistas (90 días): sin la cancelada');
  // El periodo 2 no la resta: ni su cargo ni la nota automática cuentan.
  assert.equal(x.kpi.valor, base.kpi.valor, 'Inteligencia: P2 no resta la nota automática');
  assert.equal(x.rentP2.ingreso_neto, base.rentP2.ingreso_neto, 'Rentabilidad: P2 no la resta');
  assert.deepEqual(x.rentP2.ajustes, base.rentP2.ajustes, 'la nota automática no es un ajuste de periodos anteriores');
  assert.equal(x.dent30.facturado, base.dent30.facturado, 'Dentistas (30 días): no la resta');
  assert.equal(x.cuenta.facturado_total, base.cuenta.facturado_total, 'Dentistas: facturación histórica del cliente sin la cancelada');
  // AUD-56: «cargos del mes» y «notas de crédito del mes» son la cuenta del cliente, no el ingreso: el cargo de la cancelada es de
  // P1 (otro mes) y su nota automática, de hoy, que la cuenta muestra aparte aunque la orden salga del ingreso.
  assert.equal(x.cuenta.cargos_mes, base.cuenta.cargos_mes, 'Dentistas: el cargo de la cancelada es de otro mes');
  assert.equal(x.cuenta.notas_credito_mes, await mas(base.cuenta.notas_credito_mes, a.importe), 'Dentistas: la nota automática es de este mes (AUD-56)');
  assert.equal(x.estadoCuenta.facturado_anio, base.estadoCuenta.facturado_anio, 'Dentistas: facturación del año sin la cancelada');
  assert.ok(!x.hechos.filas.some(f => f.orden === a.folio), 'hechos del ingreso cargado: ni el cargo ni la nota de la cancelada');
  assert.deepEqual(meses(x, p1Dia, per.hoy), m0, 'series por mes: ni el mes de P1 cuenta el cargo ni el mes en curso resta la nota automática');
  // «Canceladas» la muestra en P2 (el periodo de su cancelación) y no en P1.
  assert.deepEqual(x.intel.canceladas, {ordenes: base.intel.canceladas.ordenes + 1, importe: await mas(base.intel.canceladas.importe, a.importe),
    notas_credito: await mas(base.intel.canceladas.notas_credito, a.importe)}, 'Inteligencia: canceladas del periodo');
  assert.equal(x.rentP2.canceladas.ordenes, base.rentP2.canceladas.ordenes + 1);
  assert.equal(x.rentP2.canceladas.importe, await mas(base.rentP2.canceladas.importe, a.importe));
  const fila = x.rentP2.canceladas.items.find(i => i.order_id === a.orderId);
  assert.deepEqual(fila && {folio: fila.folio, importe: fila.importe, notas: fila.notas_credito, el: fila.cancelada_el},
    {folio: a.folio, importe: a.importe, notas: a.importe, el: per.hoy}, 'Rentabilidad: la cancelada aparte, con su importe y su fecha');
  assert.deepEqual(x.rentP1.canceladas, base.rentP1.canceladas, 'P1 no la muestra: se canceló en P2');
  assert.deepEqual(x.dent30.canceladas, {ordenes: base.dent30.canceladas.ordenes + 1, importe: await mas(base.dent30.canceladas.importe, a.importe)});
  assert.deepEqual(x.cuenta.canceladas_anio, {ordenes: base.cuenta.canceladas_anio.ordenes + 1, importe: await mas(base.cuenta.canceladas_anio.importe, a.importe)});
  assert.equal(x.estadoCuenta.canceladas_anio.ordenes, base.estadoCuenta.canceladas_anio.ordenes + 1);
  assert.match(kpi(x.intel, 'rentabilidad.ingreso_cargado').nota, /Fuera del ingreso: \d+ orden\(es\) cancelada\(s\) antes de producción en el periodo/);
  // AUD-37: no llegó a producción, así que no es una «cancelada en producción» en ningún módulo.
  assert.deepEqual([x.intel.canceladas_en_produccion, x.rentP2.canceladas_en_produccion.ordenes, x.dent30.canceladas_en_produccion, x.cuenta.canceladas_en_produccion_anio],
    [base.intel.canceladas_en_produccion, base.rentP2.canceladas_en_produccion.ordenes, base.dent30.canceladas_en_produccion, base.cuenta.canceladas_en_produccion_anio]);
  assert.ok(!x.rentP2.canceladas_en_produccion.items.some(i => i.order_id === a.orderId));
  // Los saldos no usan este cálculo: el cargo y su nota siguen en la cuenta (saldo 0 de ese cargo).
  const cargo = await uno(`SELECT ch.amount::text AS a,(SELECT sum(x.amount) FROM charge_credits x WHERE x.laboratory_id=ch.laboratory_id AND x.charge_id=ch.id)::text AS n
    FROM charges ch WHERE ch.laboratory_id=$1 AND ch.order_id=$2`, [lab, a.orderId]);
  assert.deepEqual(cargo, {a: a.importe, n: a.importe});
  // Una orden cancelada no tiene rentabilidad: el desglose lo rechaza (y el de una vigente sí responde).
  const det = await http.get(S.admin, `/api/v1/finanzas/rentabilidad/ordenes/${a.orderId}`);
  assert.equal(det.status, 409, JSON.stringify(det.body));
  assert.equal(det.body.code, 'ORDEN_CANCELADA');
  // Cuadre con el oráculo independiente en los dos periodos.
  assert.equal(x.kpi.valor, await oraculo(per.p2));
  assert.equal(x.kpi.previo, await oraculo(per.p1));
});

test('una nota de un periodo posterior resta en su periodo sin reexpresar el del cargo, y los tres módulos dan el mismo ingreso neto', async () => {
  const per = await periodos();
  const cli = await datosCliente();
  const p1Dia = (await uno('SELECT ($1::date-40)::text AS d', [per.hoy])).d;
  // Orden B aprobada en P1 (su cargo se lleva a P1).
  const b = await ordenAprobada();
  const chargeB = await cargoAlDia(b.orderId, p1Dia);
  const antes = await leer(per, cli);
  // Nota de crédito hoy (P2) sobre el cargo de B, con el comando real de Finanzas.
  const NOTA = '300.00';
  const cuenta = ok(await http.get(S.finanzas, `/api/v1/finanzas/cuentas/${cli.id}`));
  ok(await http.post(S.finanzas, '/api/v1/finanzas/notas-credito', {charge_id: chargeB, amount: NOTA, reason: 'Prueba AUD-25: nota en un periodo posterior · SINTÉTICO',
    expected_account_revision: cuenta.revision}), 201);
  // Orden C aprobada hoy (P2): el cliente queda con ingreso neto positivo en P2 (entra a la tabla de la concentración).
  const cOrd = await ordenAprobada();
  const x = await leer(per, cli);

  // P1, periodo ya informado: la nota no lo reexpresa (ni el total ni la fila de B).
  assert.equal(x.kpi.previo, antes.kpi.previo, 'Inteligencia: P1 igual');
  assert.equal(x.rentP1.ingreso_neto, antes.rentP1.ingreso_neto, 'Rentabilidad: P1 igual');
  const filaB = x.rentP1.items.find(i => i.order_id === b.orderId);
  assert.deepEqual(filaB && [filaB.cargo, filaB.notas_credito, filaB.ingreso], [b.importe, '0.00', b.importe], 'la fila de B en P1 no resta la nota posterior');
  assert.equal(x.dent90.facturado, await mas(antes.dent90.facturado, cOrd.importe, `-${NOTA}`), 'Dentistas (90 días): la nota resta una vez, en su fecha');
  // Series por mes: el mes del cargo de B no cambia; la nota resta en el mes en curso, junto con el cargo de C.
  const m0 = meses(antes, p1Dia, per.hoy);
  assert.deepEqual(meses(x, p1Dia, per.hoy), {intel: [m0.intel[0], await mas(m0.intel[1], cOrd.importe, `-${NOTA}`)],
    dent: [m0.dent[0], await mas(m0.dent[1], cOrd.importe, `-${NOTA}`)]}, 'Inteligencia y Dentistas por mes: la nota en su mes, sin reexpresar el del cargo');
  // P2: la nota resta en su periodo; en Rentabilidad, como ajuste aparte (B no es fila de P2).
  assert.equal(x.kpi.valor, await mas(antes.kpi.valor, cOrd.importe, `-${NOTA}`), 'Inteligencia: P2 = antes + C − nota');
  assert.ok(!x.rentP2.items.some(i => i.order_id === b.orderId), 'B no es fila de P2');
  assert.ok(x.rentP2.items.some(i => i.order_id === cOrd.orderId && i.ingreso === cOrd.importe), 'C es fila de P2');
  assert.equal(x.rentP2.ajustes.notas_ordenes_anteriores.importe, await mas(antes.rentP2.ajustes.notas_ordenes_anteriores.importe, `-${NOTA}`));
  assert.equal(x.rentP2.ajustes.notas_ordenes_anteriores.notas, antes.rentP2.ajustes.notas_ordenes_anteriores.notas + 1);
  assert.equal(x.rentP2Cli.ajustes.notas_ordenes_anteriores.importe, await mas(antes.rentP2Cli.ajustes.notas_ordenes_anteriores.importe, `-${NOTA}`));
  // El desglose de B en P1 informa la nota posterior aparte: cuenta en su propio periodo.
  const detB = ok(await http.get(S.admin, `/api/v1/finanzas/rentabilidad/ordenes/${b.orderId}?desde=${per.p1.desde}&hasta=${per.p1.hasta}`));
  assert.deepEqual([detB.orden.ingreso, detB.notas_fuera_del_periodo], [b.importe, {importe: NOTA, notas: 1}]);
  // Sin periodo, el desglose es la orden completa a la fecha (cargo menos todas sus notas).
  const detTodo = ok(await http.get(S.admin, `/api/v1/finanzas/rentabilidad/ordenes/${b.orderId}`));
  assert.deepEqual([detTodo.orden.ingreso, detTodo.notas_fuera_del_periodo.notas], [await menos(b.importe, NOTA), 0]);

  // Mismo cliente, mismo periodo (P2): Inteligencia, Dentistas y Rentabilidad dan el mismo ingreso neto, el del oráculo.
  const esperado = await oraculo(per.p2, cli.id);
  assert.ok(Number(esperado) > 0, `el cliente tiene ingreso neto positivo en P2: ${esperado}`);
  assert.ok(x.rentP2Cli.items.length > 0 && x.rentP2Cli.items.every(i => i.customer_id === cli.id), 'la búsqueda de Rentabilidad es solo del cliente');
  // Rentabilidad dice qué búsqueda aplicó (la pantalla deja de llamar a esa cifra «el mismo de Inteligencia y Dentistas»).
  assert.deepEqual([x.rentP2.busqueda, x.rentP2Cli.busqueda], [null, cli.nombre]);
  assert.deepEqual({inteligencia: x.concCliente, dentistas: x.dent30.facturado, rentabilidad: x.rentP2Cli.ingreso_neto},
    {inteligencia: esperado, dentistas: esperado, rentabilidad: esperado}, 'cliente en P2');
  // Rentabilidad: órdenes del periodo + ajustes = ingreso neto.
  const r2 = x.rentP2Cli;
  assert.equal(await mas(r2.totales.ingreso, r2.ajustes.notas_ordenes_anteriores.importe, r2.ajustes.notas_cargo.importe, r2.ajustes.se_cobra.importe), r2.ingreso_neto);
  // Mismo cliente en P1: Rentabilidad = oráculo (Inteligencia solo da el comparador del laboratorio).
  assert.equal(x.rentP1Cli.ingreso_neto, await oraculo(per.p1, cli.id), 'cliente en P1');
  // Todo el laboratorio, mismo periodo: el KPI, Rentabilidad y Dentistas coinciden con el oráculo en P2 y en P1.
  const labP2 = await oraculo(per.p2), labP1 = await oraculo(per.p1);
  assert.deepEqual({kpi: x.kpi.valor, rentabilidad: x.rentP2.ingreso_neto, dentistas: x.dent30Lab.facturado}, {kpi: labP2, rentabilidad: labP2, dentistas: labP2}, 'laboratorio en P2');
  assert.deepEqual({kpi: x.kpi.previo, rentabilidad: x.rentP1.ingreso_neto}, {kpi: labP1, rentabilidad: labP1}, 'laboratorio en P1');
  assert.equal(await mas(x.rentP2.totales.ingreso, x.rentP2.ajustes.notas_ordenes_anteriores.importe, x.rentP2.ajustes.notas_cargo.importe, x.rentP2.ajustes.se_cobra.importe),
    x.rentP2.ingreso_neto);
  // Los hechos del indicador listan la nota en su fecha (P2) y suman el valor del indicador.
  assert.ok(x.hechos.filas.some(f => f.tipo === 'Nota de crédito' && f.orden === b.folio && f.importe === `-${NOTA}` && f.fecha === per.hoy));
  if (!x.hechos.truncado) assert.equal(await mas(...x.hechos.filas.map(f => f.importe)), x.kpi.valor);
});

// «Su propia fecha» es la fecha del laboratorio en que se registró la nota (zona del laboratorio, America/Mexico_City por
// omisión), no la del servidor: a las 23:30 del último día de P1 ya es el día siguiente en UTC, y la nota cuenta en P1; a las
// 00:10 del primer día de P2, en P2. Lo mismo en los tres módulos y en el desglose de la orden.
test('la fecha de una nota de crédito es la del laboratorio: a las 23:30 del último día de P1 cuenta en P1 y a las 00:10 del siguiente, en P2', async () => {
  const per = await periodos();
  const cli = await datosCliente();
  const p1Dia = (await uno('SELECT ($1::date-40)::text AS d', [per.hoy])).d;
  const dOrd = await ordenAprobada();
  const charge = await cargoAlDia(dOrd.orderId, p1Dia);
  const antes = await leer(per, cli);
  const NOTA = '50.00';
  const cuenta = ok(await http.get(S.finanzas, `/api/v1/finanzas/cuentas/${cli.id}`));
  const nc = ok(await http.post(S.finanzas, '/api/v1/finanzas/notas-credito', {charge_id: charge, amount: NOTA,
    reason: 'Prueba AUD-25: fecha de la nota en la zona del laboratorio · SINTÉTICO', expected_account_revision: cuenta.revision}), 201);
  const filaP1 = x => x.rentP1.items.find(i => i.order_id === dOrd.orderId);
  const desglose = async () => ok(await http.get(S.admin, `/api/v1/finanzas/rentabilidad/ordenes/${dOrd.orderId}?desde=${per.p1.desde}&hasta=${per.p1.hasta}`));

  // Último minuto de P1 en hora del laboratorio.
  await notaAlInstante(nc.credit_id, `${per.p1.hasta} 23:30`);
  const utc = (await uno(`SELECT (($1::timestamp AT TIME ZONE $2) AT TIME ZONE 'UTC')::date::text AS d`, [`${per.p1.hasta} 23:30`, tz])).d;
  let x = await leer(per, cli);
  assert.equal(x.kpi.previo, await mas(antes.kpi.previo, `-${NOTA}`), `Inteligencia: la nota cuenta en P1 (en UTC ya es ${utc})`);
  assert.equal(x.rentP1.ingreso_neto, await mas(antes.rentP1.ingreso_neto, `-${NOTA}`), 'Rentabilidad: P1 la resta');
  assert.deepEqual(filaP1(x) && [filaP1(x).notas_credito, filaP1(x).ingreso], [NOTA, await menos(dOrd.importe, NOTA)], 'en la fila de la orden, porque es del mismo periodo');
  assert.deepEqual((await desglose()).notas_fuera_del_periodo, {importe: '0.00', notas: 0}, 'el desglose de P1 la cuenta dentro');
  assert.deepEqual([x.kpi.valor, x.rentP2.ingreso_neto, x.dent30.facturado], [antes.kpi.valor, antes.rentP2.ingreso_neto, antes.dent30.facturado], 'P2 no la resta');
  assert.deepEqual(x.rentP2.ajustes, antes.rentP2.ajustes);
  assert.equal(x.dent90.facturado, await mas(antes.dent90.facturado, `-${NOTA}`), 'Dentistas (90 días): una vez');
  assert.deepEqual([x.kpi.previo, x.kpi.valor], [await oraculo(per.p1), await oraculo(per.p2)]);

  // Primeros minutos de P2: la misma nota ya es de P2 y resta como ajuste (notas sobre órdenes de periodos anteriores).
  await notaAlInstante(nc.credit_id, `${per.p2.desde} 00:10`);
  x = await leer(per, cli);
  assert.deepEqual([x.kpi.previo, x.rentP1.ingreso_neto], [antes.kpi.previo, antes.rentP1.ingreso_neto], 'P1 ya no la cuenta');
  assert.deepEqual(filaP1(x) && [filaP1(x).notas_credito, filaP1(x).ingreso], ['0.00', dOrd.importe]);
  assert.deepEqual((await desglose()).notas_fuera_del_periodo, {importe: NOTA, notas: 1}, 'el desglose de P1 la informa aparte');
  assert.equal(x.kpi.valor, await mas(antes.kpi.valor, `-${NOTA}`), 'Inteligencia: P2 la resta');
  assert.equal(x.rentP2.ajustes.notas_ordenes_anteriores.importe, await mas(antes.rentP2.ajustes.notas_ordenes_anteriores.importe, `-${NOTA}`));
  assert.equal(x.rentP2.ingreso_neto, await mas(antes.rentP2.ingreso_neto, `-${NOTA}`));
  assert.equal(x.dent30.facturado, await mas(antes.dent30.facturado, `-${NOTA}`), 'Dentistas (30 días): P2 la resta');
  assert.deepEqual([x.kpi.previo, x.kpi.valor], [await oraculo(per.p1), await oraculo(per.p2)]);
});

// AUD-37 (David, 2026-10-07; antes, con AUD-25, también salía del ingreso): la orden cancelada EN producción (D27), cuyo cargo
// no cambia y cuya nota decide Finanzas (D28), cuenta como venta por lo que Finanzas no acredite: su cargo en su fecha y cada
// nota en la suya, como cualquier orden. Además se muestra aparte, como «cancelada en producción», en el periodo de su
// cancelación. Aquí se aprueba con su cargo llevado a P1 y se cancela en producción hoy (P2): P1 conserva la venta y P2 no la
// resta; la nota posterior de Finanzas resta en su fecha (P2) sin reexpresar P1. Su saldo sigue en la cuenta: ventas, saldo y
// DSO cuadran.
test('cancelada en producción (D27, AUD-37): cuenta como venta en el periodo de su cargo, sale aparte como «cancelada en producción» y una nota posterior de Finanzas resta en su fecha', async () => {
  const per = await periodos();
  const cli = await datosCliente();
  const p1Dia = (await uno('SELECT ($1::date-40)::text AS d', [per.hoy])).d;
  const base = await leer(per, cli);
  const {orderId} = await capturarOrden(http, S.recepcion, {customerCode: CLIENTE, patient: 'Paciente AUD-37 · SINTÉTICO'});
  const ap = await aprobarOrden(http, S.coordinador, orderId, {incorporar: true});
  assert.ok(ap.units?.length > 0, 'la orden entra a producción al aprobarla');
  const {importe} = await cargoDe(orderId);
  const folio = (await uno('SELECT folio FROM order_admin WHERE laboratory_id=$1 AND order_id=$2', [lab, orderId])).folio;
  const chargeId = await cargoAlDia(orderId, p1Dia);
  const d = ok(await http.get(S.admin, `/api/v1/tablero/ordenes/${orderId}`));
  const can = ok(await http.post(S.admin, `/api/v1/tablero/ordenes/${orderId}/cancelacion`, {expected_revision: d.revision,
    reason: 'Prueba AUD-37: cancelada en producción · SINTÉTICO'}));
  assert.equal(can.credit_note, null, 'en producción el cargo no cambia: decide Finanzas (D27, D28)');
  assert.ok(can.units_cancelled.length > 0, 'sus unidades se cancelan con ella');
  const x = await leer(per, cli);

  // P1, el periodo de su cargo: cuenta como venta en los tres módulos (control: antes de AUD-37 no contaba).
  assert.equal(x.kpi.previo, await mas(base.kpi.previo, importe), 'Inteligencia: P1 la cuenta');
  assert.equal(x.rentP1.ingreso_neto, await mas(base.rentP1.ingreso_neto, importe), 'Rentabilidad: P1 la cuenta');
  const filaP1 = v => v.rentP1.items.find(i => i.order_id === orderId);
  assert.deepEqual(filaP1(x) && [filaP1(x).ingreso, filaP1(x).notas_credito, filaP1(x).cancelada_el], [importe, '0.00', per.hoy],
    'Rentabilidad: es fila de P1, marcada como cancelada en producción');
  assert.equal(x.dent90.facturado, await mas(base.dent90.facturado, importe), 'Dentistas (90 días)');
  assert.equal(x.cuenta.facturado_total, await mas(base.cuenta.facturado_total, importe), 'Dentistas: facturación histórica del cliente');
  // P2, el de su cancelación: no la resta, y la muestra aparte sin tocar «canceladas» (las de antes de producción).
  assert.deepEqual([x.kpi.valor, x.rentP2.ingreso_neto, x.dent30.facturado, x.cuenta.cargos_mes],
    [base.kpi.valor, base.rentP2.ingreso_neto, base.dent30.facturado, base.cuenta.cargos_mes], 'P2 no la resta');
  assert.ok(!x.rentP2.items.some(i => i.order_id === orderId), 'no es fila de P2: su cargo es de P1');
  assert.deepEqual([x.intel.canceladas, x.rentP2.canceladas.ordenes, x.dent30.canceladas, x.cuenta.canceladas_anio],
    [base.intel.canceladas, base.rentP2.canceladas.ordenes, base.dent30.canceladas, base.cuenta.canceladas_anio], '«canceladas» es solo de antes de producción');
  assert.ok(!x.rentP2.canceladas.items.some(i => i.order_id === orderId));
  const b = base.intel.canceladas_en_produccion;
  assert.deepEqual(x.intel.canceladas_en_produccion, {ordenes: b.ordenes + 1, importe: await mas(b.importe, importe), notas_credito: b.notas_credito,
    neto: await mas(b.neto, importe)}, 'Inteligencia: cancelada en producción del periodo, con su neto');
  const fila = v => v.rentP2.canceladas_en_produccion.items.find(i => i.order_id === orderId);
  assert.deepEqual(fila(x) && {folio: fila(x).folio, importe: fila(x).importe, notas: fila(x).notas_credito, neto: fila(x).neto, el: fila(x).cancelada_el},
    {folio, importe, notas: '0.00', neto: importe, el: per.hoy}, 'Rentabilidad: aparte, con su cargo, sus notas y su neto');
  assert.deepEqual(x.rentP1.canceladas_en_produccion, base.rentP1.canceladas_en_produccion, 'P1 no la muestra aparte: se canceló en P2');
  assert.deepEqual(x.dent30.canceladas_en_produccion, {...base.dent30.canceladas_en_produccion, ordenes: base.dent30.canceladas_en_produccion.ordenes + 1,
    importe: await mas(base.dent30.canceladas_en_produccion.importe, importe), neto: await mas(base.dent30.canceladas_en_produccion.neto, importe)});
  assert.equal(x.cuenta.canceladas_en_produccion_anio.ordenes, base.cuenta.canceladas_en_produccion_anio.ordenes + 1);
  assert.equal(x.estadoCuenta.canceladas_en_produccion_anio.neto, await mas(base.estadoCuenta.canceladas_en_produccion_anio.neto, importe));
  // La nota del indicador y la de sus hechos la nombran en P2, el periodo de su cancelación, sin decir que su neto esté en el
  // ingreso de P2: su cargo cuenta en P1, el periodo de su emisión.
  for (const nota of [kpi(x.intel, 'rentabilidad.ingreso_cargado').nota, x.hechos.nota]) {
    assert.match(nota, /Cuentan como venta, con su cargo en su fecha y cada nota de crédito en la suya: \d+ orden\(es\) cancelada\(s\) en producción en el periodo/);
    assert.doesNotMatch(nota, /Dentro del ingreso/);
  }
  // Su saldo sigue en la cuenta del cliente: la venta, el saldo y el DSO cuentan el mismo cargo.
  const cuenta = ok(await http.get(S.finanzas, `/api/v1/finanzas/cuentas/${cli.id}`));
  assert.ok(cuenta.cargos_abiertos.some(cg => cg.order_folio === folio && cg.balance === importe), 'el cargo sigue abierto en Cuentas por cobrar');
  await dsoCuadra(x, per);
  assert.deepEqual([x.kpi.valor, x.kpi.previo], [await oraculo(per.p2), await oraculo(per.p1)]);
  // Cuenta para la rentabilidad: su desglose responde, a diferencia del de una cancelada antes de producción.
  const det = ok(await http.get(S.admin, `/api/v1/finanzas/rentabilidad/ordenes/${orderId}?desde=${per.p1.desde}&hasta=${per.p1.hasta}`));
  assert.deepEqual([det.orden.ingreso, det.orden.cancelada_el], [importe, per.hoy]);

  // Finanzas decide una nota parcial hoy (P2): resta en su fecha, como cualquier nota, y no reexpresa P1.
  const NOTA = '100.00';
  ok(await http.post(S.finanzas, '/api/v1/finanzas/notas-credito', {charge_id: chargeId, amount: NOTA, reason: 'Prueba AUD-37: nota de una cancelada en producción · SINTÉTICO',
    expected_account_revision: cuenta.revision}), 201);
  const y = await leer(per, cli);
  assert.deepEqual([y.kpi.previo, y.rentP1.ingreso_neto, y.cuenta.facturado_total], [x.kpi.previo, x.rentP1.ingreso_neto, await mas(x.cuenta.facturado_total, `-${NOTA}`)],
    'P1 no se reexpresa; la histórica resta la nota una vez');
  assert.deepEqual(filaP1(y) && [filaP1(y).ingreso, filaP1(y).notas_credito], [importe, '0.00'], 'la fila de P1 no resta la nota posterior');
  assert.equal(y.kpi.valor, await mas(base.kpi.valor, `-${NOTA}`), 'Inteligencia: P2 resta la nota');
  assert.equal(y.rentP2.ingreso_neto, await mas(base.rentP2.ingreso_neto, `-${NOTA}`), 'Rentabilidad: P2 resta la nota');
  assert.deepEqual([y.rentP2.ajustes.notas_ordenes_anteriores.importe, y.rentP2.ajustes.notas_ordenes_anteriores.notas],
    [await mas(x.rentP2.ajustes.notas_ordenes_anteriores.importe, `-${NOTA}`), x.rentP2.ajustes.notas_ordenes_anteriores.notas + 1], 'como nota sobre una orden de un periodo anterior');
  assert.equal(y.dent30.facturado, await mas(base.dent30.facturado, `-${NOTA}`), 'Dentistas (30 días): P2 la resta');
  assert.equal(y.dent90.facturado, await mas(x.dent90.facturado, `-${NOTA}`), 'Dentistas (90 días): una vez');
  // AUD-56: en la cuenta del cliente, la nota va aparte, en «notas de crédito del mes»; «cargos del mes» no la resta.
  assert.deepEqual([y.cuenta.cargos_mes, y.cuenta.notas_credito_mes], [x.cuenta.cargos_mes, await mas(x.cuenta.notas_credito_mes, NOTA)],
    'Dentistas: la nota es de este mes y el cargo, de otro (AUD-56)');
  assert.ok(y.hechos.filas.some(f => f.tipo === 'Nota de crédito' && f.orden === folio && f.importe === `-${NOTA}` && f.fecha === per.hoy),
    'la nota está en los hechos del indicador, en su fecha');
  assert.deepEqual(y.intel.canceladas_en_produccion, {...x.intel.canceladas_en_produccion, notas_credito: await mas(x.intel.canceladas_en_produccion.notas_credito, NOTA),
    neto: await mas(x.intel.canceladas_en_produccion.neto, `-${NOTA}`)}, 'neto = cargo − notas de crédito a la fecha');
  assert.deepEqual(fila(y) && [fila(y).notas_credito, fila(y).neto], [NOTA, await menos(importe, NOTA)]);
  const saldo = await menos(importe, NOTA);
  const cuentaY = ok(await http.get(S.finanzas, `/api/v1/finanzas/cuentas/${cli.id}`));
  assert.ok(cuentaY.cargos_abiertos.some(cg => cg.order_folio === folio && cg.balance === saldo), 'la nota baja el saldo del cargo');
  await dsoCuadra(y, per);
  assert.deepEqual([y.kpi.valor, y.kpi.previo], [await oraculo(per.p2), await oraculo(per.p1)]);
});

test('Dentistas por doctor: directorio, ficha, estado de cuenta y resumen dan la facturación del cálculo único (sin canceladas antes de producción)', async () => {
  const cli = await datosCliente();
  // El doctor solicitante de las órdenes de la prueba (capturarOrden toma el primer doctor vinculado al cliente).
  const doc = await uno(`SELECT d.id,d.display_name AS nombre FROM customer_dentists cd JOIN dentists d ON (d.laboratory_id,d.id)=(cd.laboratory_id,cd.dentist_id)
    WHERE cd.laboratory_id=$1 AND cd.customer_id=$2 AND cd.active ORDER BY cd.dentist_id LIMIT 1`, [lab, cli.id]);
  const hoy = (await uno('SELECT (clock_timestamp() AT TIME ZONE $1)::date::text AS d', [tz])).d;
  // Oráculo: cargos de las órdenes del doctor (opcionalmente de un cliente) y sus notas de crédito, sin las órdenes canceladas
  // antes de producción (sin unidades; la cancelada en producción de la prueba anterior cuenta, AUD-37), más lo decidido «se cobra»
  // de sus canceladas menos lo revertido (AUD-71, AUD-81), con las notas y los reversos de pago posteriores a la decisión (AUD-83),
  // que no es una orden con cargo; año = fechas desde el 1 de enero.
  const oraculoDoctor = async (customerId = null) => uno(`WITH todas AS (SELECT o.id,(oa.cancelled_at IS NULL
          OR EXISTS(SELECT 1 FROM production_units pu WHERE pu.laboratory_id=o.laboratory_id AND pu.order_id=o.id)) AS venta FROM orders o
        JOIN order_header_versions h ON (h.laboratory_id,h.order_id,h.header_revision)=(o.laboratory_id,o.id,o.header_revision)
        JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(o.laboratory_id,o.id)
        WHERE o.laboratory_id=$1 AND h.requesting_dentist_id=$2 AND ($5::uuid IS NULL OR o.customer_id=$5)),
      ord AS (SELECT id FROM todas WHERE venta),
      mv AS (SELECT ch.issued_on AS f,ch.amount AS v,1 AS c,true AS o FROM charges ch WHERE ch.laboratory_id=$1 AND ch.order_id IN (SELECT id FROM ord)
        UNION ALL SELECT (x.created_at AT TIME ZONE $3)::date,-x.amount,0,true FROM charge_credits x JOIN charges ch ON (ch.laboratory_id,ch.id)=(x.laboratory_id,x.charge_id)
          WHERE x.laboratory_id=$1 AND ch.order_id IN (SELECT id FROM ord)
        UNION ALL SELECT (d.decided_at AT TIME ZONE $3)::date,d.amount,0,false FROM collection_decisions d JOIN charges ch ON (ch.laboratory_id,ch.id)=(d.laboratory_id,d.charge_id)
          WHERE d.laboratory_id=$1 AND d.decision='se_cobra' AND ch.order_id IN (SELECT id FROM todas)
        UNION ALL SELECT (r.reversed_at AT TIME ZONE $3)::date,-d.amount,0,false FROM collection_decision_reversals r
          JOIN collection_decisions d ON (d.laboratory_id,d.id)=(r.laboratory_id,r.decision_id) JOIN charges ch ON (ch.laboratory_id,ch.id)=(d.laboratory_id,d.charge_id)
          WHERE r.laboratory_id=$1 AND ch.order_id IN (SELECT id FROM todas)
        UNION ALL SELECT (m.at AT TIME ZONE $3)::date,m.importe,0,false FROM (${POSTERIORES_SE_COBRA}) m JOIN charges ch ON (ch.laboratory_id,ch.id)=($1,m.charge_id)
          WHERE ch.order_id IN (SELECT id FROM todas))
    SELECT coalesce(sum(v),0)::numeric(14,2)::text AS total,coalesce(sum(v) FILTER (WHERE f>=date_trunc('year',$4::date)::date),0)::numeric(14,2)::text AS anio,
      coalesce(sum(c),0)::int AS cargos,coalesce(sum(v) FILTER (WHERE o),0)::numeric(14,2)::text AS de_ordenes FROM mv`, [lab, doc.id, tz, hoy, customerId]);
  const o = await oraculoDoctor();
  assert.ok(o.cargos > 0, 'el doctor tiene órdenes con cargo vigentes');
  const ficha = ok(await http.get(S.admin, `/api/v1/dentistas/doctores/${doc.id}`)).economia;
  assert.deepEqual([ficha.facturado_total, ficha.facturado_anio, ficha.ordenes_con_cargo], [o.total, o.anio, o.cargos], 'ficha del doctor');
  // Promedio por orden: lo facturado de sus órdenes con cargo (sin lo decidido «se cobra», AUD-71, como en Estadísticas) ÷ órdenes con cargo.
  assert.equal(ficha.promedio_orden, (await uno('SELECT round($1::numeric/$2::int,2)::text AS p', [o.de_ordenes, o.cargos])).p, 'promedio = facturado de órdenes ÷ órdenes con cargo');
  const dir = ok(await http.get(S.admin, `/api/v1/dentistas/doctores?q=${encodeURIComponent(doc.nombre)}`)).items.find(d => d.id === doc.id);
  assert.deepEqual([dir.economia.facturado_total, dir.economia.facturado_anio], [o.total, o.anio], 'directorio de doctores');
  const ec = ok(await http.get(S.admin, '/api/v1/dentistas/estado-cuenta')).doctores.find(d => d.id === doc.id);
  assert.deepEqual([ec.facturado_total, ec.facturado_anio], [o.total, o.anio], 'estado de cuenta por doctor');
  const ecCli = ok(await http.get(S.admin, `/api/v1/dentistas/estado-cuenta/clientes/${cli.id}`)).doctores.find(d => d.id === doc.id);
  const oCli = await oraculoDoctor(cli.id);
  assert.deepEqual(ecCli && [ecCli.facturado_total, ecCli.facturado_anio], [oCli.total, oCli.anio], 'estado de cuenta del cliente: sus órdenes con este doctor');
  const top = ok(await http.get(S.admin, '/api/v1/dentistas/resumen')).top_doctores.find(d => d.id === doc.id);
  if (top) assert.equal(top.facturado_anio, o.anio, 'top de doctores del resumen');
  // Sin economía, ni el directorio ni la ficha llevan importes (control negativo).
  const sinEco = ok(await http.get(S.recepcion, `/api/v1/dentistas/doctores?q=${encodeURIComponent(doc.nombre)}`)).items.find(d => d.id === doc.id);
  assert.deepEqual(sinEco.economia, {visible: false});
  assert.deepEqual(ok(await http.get(S.recepcion, `/api/v1/dentistas/doctores/${doc.id}`)).economia, {visible: false});
});

test('sin permiso de economía no se calcula ni se filtra el ingreso ni las canceladas', async () => {
  const cli = await datosCliente();
  // Recepción no tiene economía: Dentistas responde sin importes ni canceladas, y Rentabilidad e Inteligencia › Rentabilidad no responden.
  const est = ok(await http.get(S.recepcion, `/api/v1/dentistas/estadisticas?periodo=30d&cliente=${cli.id}`));
  assert.deepEqual(est.economia, {visible: false});
  assert.ok(est.top_doctores.length > 0 && est.top_doctores.every(t => !('facturado' in t)), 'el ranking existe y no lleva importes');
  const res = ok(await http.get(S.recepcion, '/api/v1/dentistas/resumen'));
  assert.deepEqual(res.economia, {visible: false});
  assert.ok(res.top_doctores.length > 0 && res.top_doctores.every(t => !('facturado_anio' in t)));
  assert.equal((await http.get(S.recepcion, '/api/v1/dentistas/estado-cuenta')).status, 403);
  assert.equal((await http.get(S.recepcion, '/api/v1/finanzas/rentabilidad/ordenes?actualizar=1')).status, 403);
  assert.equal((await http.get(S.coordinador, '/api/v1/inteligencia/rentabilidad?periodo=30d')).status, 403);
  // Con economía, sí (control positivo), con las dos partes de las canceladas (AUD-37).
  const con = ok(await http.get(S.admin, `/api/v1/dentistas/estadisticas?periodo=30d&cliente=${cli.id}`));
  assert.equal(con.economia.visible, true);
  assert.ok(/^\d+$/.test(String(con.economia.canceladas.ordenes)) && /^-?\d+\.\d{2}$/.test(con.economia.facturado));
  assert.ok(/^\d+$/.test(String(con.economia.canceladas_en_produccion.ordenes)) && /^-?\d+\.\d{2}$/.test(con.economia.canceladas_en_produccion.neto));
});
