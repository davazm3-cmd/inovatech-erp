import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {owner, sesion, nuevaApp, cliente, capturarOrden, aprobarOrden, config} from './helpers.js';

// AUD-71 (decisión de David del 2026-10-08): «"Se cobra" = lo que se decidió cobrar es venta desde el día de la decisión (en ese
// periodo, sin tocar los anteriores). Así el DSO cuenta saldo y venta juntos, como pide AUD-67». En el cálculo único de ingreso neto
// (dominio/ingreso-neto.js), así que Inteligencia, Dentistas y Finanzas › Rentabilidad lo ven igual, aparte como «cancelada · se
// cobra (decisión de cobranza)». AUD-81: al revertir la decisión, la venta deja de contar desde la fecha de la reversión, sin
// reexpresar, y el saldo sale otra vez del DSO.
// Periodos: P2 = «Últimos 30 días» de Inteligencia (el «30 días» de Dentistas) y P1 = su comparador, los 30 días previos. El cargo
// de la orden (y su pago) se llevan a P1 con SQL de dueño en la base del arnés, solo en esa transacción y con los disparadores
// suspendidos (como ingreso-dso-cortes.test.js); para separar la decisión de su reversión, la cancelación y la decisión se llevan a
// ayer del mismo modo. La aprobación, el pago, la cancelación, la decisión y la reversión son los comandos reales. Órdenes nuevas de
// la clínica de ejemplo CLN-008 con paciente «· SINTÉTICO». Los oráculos son consultas independientes a la base. Cada cargo de la
// prueba termina sin saldo y sin «se cobra» vigente.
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
const uno = async (sql, args = []) => (await owner.query(sql, args)).rows[0];
const mas = async (...v) => (await uno('SELECT coalesce(sum(x::numeric),0)::numeric(14,2)::text AS s FROM unnest($1::text[]) x', [v])).s;
const menos = async (a, b) => (await uno('SELECT ($1::numeric-$2::numeric)::numeric(14,2)::text AS s', [a, b])).s;
const hoy = async () => (await uno('SELECT (clock_timestamp() AT TIME ZONE $1)::date::text AS d', [tz])).d;
const kpi = (d, id) => d.kpis.find(k => k.id === id);
const cuentaDe = async id => ok(await http.get(S.finanzas, `/api/v1/finanzas/cuentas/${id}`));
const porId = filas => Object.fromEntries(filas.map(f => [f.id, f.ingreso]));

// Oráculo de ingreso neto de una ventana de fechas del laboratorio, otra formulación de la definición: cargos emitidos − notas de
// crédito (fecha del laboratorio) que no son de una orden cancelada antes de producción, + decisiones «se cobra» (fecha de la
// decisión) − sus reversiones (fecha de la reversión) − notas de crédito posteriores a la decisión vigente + reversos de pago
// posteriores por lo que el pago había aplicado hasta la decisión (AUD-83; sus casos, en ingreso-se-cobra-posterior.test.js).
const VENTA = `(oa.cancelled_at IS NULL OR EXISTS(SELECT 1 FROM production_units pu WHERE pu.laboratory_id=ch.laboratory_id AND pu.order_id=ch.order_id))`;
const ORACULO = `SELECT coalesce(sum(v),0)::numeric(14,2)::text AS neto FROM (
    SELECT ch.amount AS v FROM charges ch LEFT JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(ch.laboratory_id,ch.order_id)
      WHERE ch.laboratory_id=$1 AND ch.issued_on BETWEEN $2::date AND $3::date AND ${VENTA}
    UNION ALL SELECT -x.amount FROM charge_credits x JOIN charges ch ON (ch.laboratory_id,ch.id)=(x.laboratory_id,x.charge_id)
      LEFT JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(ch.laboratory_id,ch.order_id)
      WHERE x.laboratory_id=$1 AND (x.created_at AT TIME ZONE $4)::date BETWEEN $2::date AND $3::date AND ${VENTA}
    UNION ALL SELECT d.amount FROM collection_decisions d WHERE d.laboratory_id=$1 AND d.decision='se_cobra' AND (d.decided_at AT TIME ZONE $4)::date BETWEEN $2::date AND $3::date
    UNION ALL SELECT -d.amount FROM collection_decision_reversals r JOIN collection_decisions d ON (d.laboratory_id,d.id)=(r.laboratory_id,r.decision_id)
      WHERE r.laboratory_id=$1 AND (r.reversed_at AT TIME ZONE $4)::date BETWEEN $2::date AND $3::date
    UNION ALL SELECT -x.amount FROM charge_credits x JOIN collection_decisions d ON (d.laboratory_id,d.charge_id)=(x.laboratory_id,x.charge_id)
      WHERE x.laboratory_id=$1 AND d.decision='se_cobra' AND x.created_at>d.decided_at AND (x.created_at AT TIME ZONE $4)::date BETWEEN $2::date AND $3::date
        AND NOT EXISTS(SELECT 1 FROM collection_decision_reversals r WHERE r.laboratory_id=d.laboratory_id AND r.decision_id=d.id AND r.reversed_at<=x.created_at)
    UNION ALL SELECT least(-a.amount,(SELECT coalesce(sum(a0.amount),0) FROM payment_applications a0 WHERE a0.laboratory_id=a.laboratory_id AND a0.payment_id=a.payment_id
        AND a0.charge_id=a.charge_id AND a0.created_at<=d.decided_at))
      FROM payment_applications a JOIN payments p ON (p.laboratory_id,p.id)=(a.laboratory_id,a.payment_id)
      JOIN collection_decisions d ON (d.laboratory_id,d.charge_id)=(a.laboratory_id,a.charge_id)
      WHERE a.laboratory_id=$1 AND a.amount<0 AND d.decision='se_cobra' AND a.created_at>d.decided_at AND (p.reversed_at AT TIME ZONE $4)::date BETWEEN $2::date AND $3::date
        AND NOT EXISTS(SELECT 1 FROM collection_decision_reversals r WHERE r.laboratory_id=d.laboratory_id AND r.decision_id=d.id AND r.reversed_at<=a.created_at)
        AND (SELECT coalesce(sum(a0.amount),0) FROM payment_applications a0 WHERE a0.laboratory_id=a.laboratory_id AND a0.payment_id=a.payment_id
          AND a0.charge_id=a.charge_id AND a0.created_at<=d.decided_at)>0) t`;
const oraculo = async p => (await uno(ORACULO, [lab, p.desde, p.hasta, tz])).neto;
// Oráculo del DSO a un instante: saldo de los cargos creados hasta entonces (aplicaciones y notas hasta entonces) y la parte de
// órdenes HOY canceladas antes de producción sin una «se cobra» vigente en ese instante (decidida antes y no revertida antes).
// `instante`: 'corte' (el del comparador: hoy a esta hora menos 30 días, en hora del laboratorio) o 'ahora'.
async function saldoAl(instante) {
  const t = instante === 'corte' ? `((clock_timestamp() AT TIME ZONE $2)-interval '30 days') AT TIME ZONE $2` : 'clock_timestamp()';
  return uno(`WITH s AS (SELECT ch.amount-coalesce((SELECT sum(a.amount) FROM payment_applications a WHERE a.laboratory_id=ch.laboratory_id AND a.charge_id=ch.id AND a.created_at<=${t}),0)
      -coalesce((SELECT sum(x.amount) FROM charge_credits x WHERE x.laboratory_id=ch.laboratory_id AND x.charge_id=ch.id AND x.created_at<=${t}),0) AS saldo,
      (oa.cancelled_at IS NOT NULL AND NOT EXISTS(SELECT 1 FROM production_units pu WHERE pu.laboratory_id=oa.laboratory_id AND pu.order_id=oa.order_id)
        AND NOT EXISTS(SELECT 1 FROM collection_decisions d WHERE d.laboratory_id=ch.laboratory_id AND d.charge_id=ch.id AND d.decision='se_cobra' AND d.decided_at<=${t}
          AND NOT EXISTS(SELECT 1 FROM collection_decision_reversals r WHERE r.laboratory_id=d.laboratory_id AND r.decision_id=d.id AND r.reversed_at<=${t}))) AS fuera
    FROM charges ch LEFT JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(ch.laboratory_id,ch.order_id) WHERE ch.laboratory_id=$1 AND ch.created_at<=${t})
    SELECT coalesce(sum(saldo),0)::numeric(14,2)::text AS saldo,coalesce(sum(saldo) FILTER (WHERE fuera),0)::numeric(14,2)::text AS fuera FROM s WHERE saldo>0`,
  instante === 'corte' ? [lab, tz] : [lab]);
}
const dsoDe = async (saldo, fuera, ingreso, dias) => (await uno('SELECT CASE WHEN $3::numeric>0 THEN round(($1::numeric-$2::numeric)/$3::numeric*$4::int,1)::text END AS v',
  [saldo, fuera, ingreso, dias])).v;

// Periodos de Inteligencia (fechas del laboratorio): P2 actual y P1 su comparador.
async function periodos() {
  const d = ok(await http.get(S.admin, '/api/v1/inteligencia/rentabilidad?periodo=30d'));
  return {hoy: d.hoy, dias: d.periodo.dias, p2: {desde: d.periodo.desde, hasta: d.periodo.hasta}, p1: {desde: d.periodo.comparador.desde, hasta: d.periodo.comparador.hasta}};
}
const rentabilidad = async p => ok(await http.get(S.admin, `/api/v1/finanzas/rentabilidad/ordenes?actualizar=1&desde=${p.desde}&hasta=${p.hasta}`));
const suma = (...v) => mas(...v);

// Todo lo que muestran los tres módulos del ingreso, el DSO y la antigüedad, leído con permiso de economía.
async function leer(per, cli) {
  const intel = ok(await http.get(S.admin, '/api/v1/inteligencia/rentabilidad?periodo=30d'));
  const fin = ok(await http.get(S.admin, '/api/v1/inteligencia/finanzas?periodo=30d'));
  const est = async periodo => ok(await http.get(S.admin, `/api/v1/dentistas/estadisticas?periodo=${periodo}&cliente=${cli.id}`)).economia;
  const k = kpi(intel, 'rentabilidad.ingreso_cargado'), dso = kpi(fin, 'finanzas.dso');
  return {
    ingreso: k.valor, ingresoP1: k.comparador?.valor_anterior ?? null, cobertura: k.cobertura, nota: k.nota, intel, sede: porId(intel.por_sede), linea: porId(intel.por_linea),
    sumaSede: await suma(...intel.por_sede.map(f => f.ingreso)), sumaLinea: await suma(...intel.por_linea.map(f => f.ingreso)),
    dso: dso.valor, dsoP1: dso.comparador?.valor_anterior ?? null, dsoCobertura: dso.cobertura, saldo: kpi(fin, 'finanzas.saldo_por_cobrar').valor,
    porDecidir: fin.aging.por_decidir.monto, mensual: fin.mensual.find(m => m.en_curso).cargado,
    rentP2: await rentabilidad(per.p2), rentP1: await rentabilidad(per.p1), dent30: await est('30d'), dent90: await est('90d'),
    cuentaDent: ok(await http.get(S.admin, `/api/v1/dentistas/estado-cuenta/clientes/${cli.id}`)).resumen,
  };
}
// Órdenes del periodo + ajustes (notas de órdenes anteriores, notas de cargo y «se cobra») = ingreso neto de Finanzas › Rentabilidad.
const cuadraRent = async r => assert.equal(await mas(r.totales.ingreso, r.ajustes.notas_ordenes_anteriores.importe, r.ajustes.notas_cargo.importe, r.ajustes.se_cobra.importe),
  r.ingreso_neto, 'Finanzas › Rentabilidad: órdenes + ajustes = ingreso neto');
// El DSO y su comparador cuadran con los oráculos y con lo que muestra Inteligencia (ingreso del KPI y lo por decidir).
async function dsoCuadra(x, per, que) {
  const ahora = await saldoAl('ahora'), corte = await saldoAl('corte');
  assert.equal(x.ingreso, await oraculo(per.p2), `${que}: ingreso de P2 = oráculo`);
  assert.equal(x.ingresoP1, await oraculo(per.p1), `${que}: ingreso de P1 = oráculo`);
  assert.equal(x.dso, await dsoDe(ahora.saldo, ahora.fuera, x.ingreso, per.dias), `${que}: DSO de hoy = (saldo − fuera) ÷ ingreso × días`);
  assert.equal(x.dsoP1, await dsoDe(corte.saldo, corte.fuera, x.ingresoP1, per.dias), `${que}: DSO del corte anterior`);
  assert.equal(x.dso, await dsoDe(x.saldo, x.porDecidir, x.ingreso, per.dias), `${que}: con las cifras que muestra Inteligencia`);
  assert.equal(x.sumaSede, x.ingreso, `${que}: por sede suma el KPI`);
}

async function datosCliente() {
  return uno(`SELECT cu.id,cu.display_name AS nombre FROM customers cu JOIN customer_profiles cp ON (cp.laboratory_id,cp.customer_id)=(cu.laboratory_id,cu.id)
    WHERE cu.laboratory_id=$1 AND cp.code=$2`, [lab, CLIENTE]);
}
// Orden de CLN-008 aprobada sin llegar a producción, con un pago de Finanzas de 100.00 aplicado; su cargo y su pago se llevan
// `diasAtras` días atrás (vence 30 días después de su emisión).
async function ordenConPago(cli, diasAtras) {
  const {orderId} = await capturarOrden(http, S.recepcion, {customerCode: CLIENTE, patient: 'Paciente AUD-71 · SINTÉTICO'});
  await aprobarOrden(http, S.coordinador, orderId);
  const cargo = await uno(`SELECT ch.id,ch.folio,ch.amount::text AS importe,oa.folio AS orden FROM charges ch
    JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(ch.laboratory_id,ch.order_id) WHERE ch.laboratory_id=$1 AND ch.order_id=$2 AND ch.kind='orden'`, [lab, orderId]);
  const ctx = ok(await http.get(S.finanzas, '/api/v1/finanzas/contadores')).contextos_pago[0].context_id;
  const pagoId = ok(await http.post(S.finanzas, '/api/v1/finanzas/pagos', {context_id: ctx, customer_id: cli.id, amount: '100.00', method: 'efectivo', received_on: await hoy(),
    expected_account_revision: (await cuentaDe(cli.id)).revision, applications: [{charge_id: cargo.id, amount: '100.00'}]}), 201).payment_id;
  await comoDueno(async (c, dia) => {
    await c.query(`UPDATE charges SET issued_on=$3::date-$5::int,due_date=$3::date-$5::int+30,created_at=(($3::date-$5::int)::timestamp+time '09:00') AT TIME ZONE $4
      WHERE laboratory_id=$1 AND id=$2`, [lab, cargo.id, dia, tz, diasAtras]);
    await c.query(`UPDATE payments SET received_on=$3::date-$5::int,created_at=(($3::date-$5::int)::timestamp+time '10:00') AT TIME ZONE $4 WHERE laboratory_id=$1 AND id=$2`,
      [lab, pagoId, dia, tz, diasAtras]);
    await c.query(`UPDATE payment_applications SET created_at=(($3::date-$5::int)::timestamp+time '10:00') AT TIME ZONE $4 WHERE laboratory_id=$1 AND payment_id=$2`,
      [lab, pagoId, dia, tz, diasAtras]);
  });
  return {orderId, cargo, saldo: await menos(cargo.importe, '100.00')};
}
// SQL de dueño con los disparadores suspendidos, solo en esa transacción (los registros son inmutables para la aplicación).
async function comoDueno(fn) {
  const c = await owner.connect();
  try {
    await c.query('BEGIN');
    await c.query('SET LOCAL session_replication_role = replica');
    await fn(c, await hoy());
    await c.query('COMMIT');
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally {c.release();}
}
async function cancelar(orderId) {
  const d = ok(await http.get(S.admin, `/api/v1/tablero/ordenes/${orderId}`));
  const can = ok(await http.post(S.admin, `/api/v1/tablero/ordenes/${orderId}/cancelacion`, {expected_revision: d.revision, reason: 'Prueba AUD-71 · SINTÉTICO'}));
  assert.equal(can.credit_note, null, 'D28: con un pago aplicado no hay nota automática; cobranza decide');
}
const decidir = async (cli, chargeId, decision) => ok(await http.post(S.finanzas, `/api/v1/finanzas/cargos/${chargeId}/decision`, {decision,
  reason: `Prueba AUD-71: ${decision} · SINTÉTICO`, expected_account_revision: (await cuentaDe(cli.id)).revision}), 201);
const revertir = async (cli, decisionId) => ok(await http.post(S.finanzas, `/api/v1/finanzas/decisiones-cobranza/${decisionId}/reversion`, {
  reason: 'Prueba AUD-81: la decisión fue equivocada · SINTÉTICO', expected_account_revision: (await cuentaDe(cli.id)).revision}), 201);

test('AUD-71: decisión «se cobra» en P2 de una orden con cargo en P1: P1 no cambia, P2 cuenta lo decidido como venta (aparte, en los tres módulos) y el DSO cuenta saldo y venta juntos', async () => {
  const per = await periodos();
  const cli = await datosCliente();
  const o = await ordenConPago(cli, 40);
  await cancelar(o.orderId);
  const base = await leer(per, cli);
  await dsoCuadra(base, per, 'cancelada, por decidir');
  await cuadraRent(base.rentP2);

  const d = await decidir(cli, o.cargo.id, 'se_cobra');
  assert.deepEqual([d.amount, d.charge_balance], [o.saldo, o.saldo], 'se decide cobrar todo el saldo');
  const x = await leer(per, cli);
  // P1 (el periodo del cargo) no cambia en ningún módulo: ni su cargo ni lo decidido cuentan ahí.
  assert.equal(x.ingresoP1, base.ingresoP1, 'Inteligencia: P1 igual');
  assert.deepEqual([x.rentP1.ingreso_neto, x.rentP1.ajustes, x.rentP1.canceladas_se_cobra.importe], [base.rentP1.ingreso_neto, base.rentP1.ajustes,
    base.rentP1.canceladas_se_cobra.importe], 'Finanzas › Rentabilidad: P1 igual');
  // P2 (el de la decisión) cuenta lo decidido como venta, en los tres módulos.
  assert.equal(x.ingreso, await mas(base.ingreso, o.saldo), 'Inteligencia: el ingreso de P2 suma lo decidido');
  assert.equal(x.rentP2.ingreso_neto, await mas(base.rentP2.ingreso_neto, o.saldo), 'Finanzas › Rentabilidad: el ingreso neto de P2 lo suma');
  assert.equal(x.dent30.facturado, await mas(base.dent30.facturado, o.saldo), 'Dentistas (30 días): el facturado del cliente lo suma');
  assert.equal(x.dent90.facturado, await mas(base.dent90.facturado, o.saldo), 'Dentistas (90 días)');
  assert.equal(x.cuentaDent.facturado_total, await mas(base.cuentaDent.facturado_total, o.saldo), 'Dentistas: facturación histórica del cliente');
  assert.equal(x.mensual, await mas(base.mensual, o.saldo), 'Inteligencia: cargado del mes en curso');
  // Aparte, sin mezclarlo con las ventas normales: su propio renglón y su propio bloque; la orden no es una fila de la rentabilidad.
  assert.deepEqual(x.rentP2.ajustes.se_cobra, {etiqueta: 'Cancelada · se cobra (decisión de cobranza)', importe: await mas(base.rentP2.ajustes.se_cobra.importe, o.saldo),
    decisiones: base.rentP2.ajustes.se_cobra.decisiones + 1, reversiones: base.rentP2.ajustes.se_cobra.reversiones,
    notas_credito: base.rentP2.ajustes.se_cobra.notas_credito, reversos_pago: base.rentP2.ajustes.se_cobra.reversos_pago});
  await cuadraRent(x.rentP2);
  assert.equal(x.rentP2.totales.ingreso, base.rentP2.totales.ingreso, 'las órdenes del periodo no cambian');
  assert.ok(!x.rentP2.items.some(i => i.order_id === o.orderId) && !x.rentP1.items.some(i => i.order_id === o.orderId), 'la cancelada no es una fila');
  const item = x.rentP2.canceladas_se_cobra.items.find(i => i.decision_id === d.decision_id);
  assert.deepEqual(item && [item.tipo, item.importe, item.folio, item.charge_folio, item.fecha], ['decision', o.saldo, o.cargo.orden, o.cargo.folio, per.hoy]);
  assert.deepEqual([x.rentP2.canceladas.ordenes, x.rentP2.canceladas.importe], [base.rentP2.canceladas.ordenes, base.rentP2.canceladas.importe],
    'sigue entre las canceladas antes de producción por su cancelación: la decisión no la cambia');
  assert.deepEqual([x.intel.canceladas_se_cobra.importe, x.intel.canceladas_se_cobra.decisiones],
    [await mas(base.intel.canceladas_se_cobra.importe, o.saldo), base.intel.canceladas_se_cobra.decisiones + 1], 'Inteligencia: aparte');
  assert.equal(x.sede.cancelada_se_cobra, await mas(base.sede.cancelada_se_cobra ?? '0', o.saldo), 'por sede, en su propio renglón');
  assert.equal(x.linea.cancelada_se_cobra, await mas(base.linea.cancelada_se_cobra ?? '0', o.saldo), 'por línea, en su propio renglón');
  for (const [id, v] of Object.entries(base.sede)) if (id !== 'cancelada_se_cobra') assert.equal(x.sede[id], v, `la sede ${id} no cambia`);
  assert.equal(x.sumaLinea, await mas(base.sumaLinea, o.saldo), 'por línea suma lo decidido');
  assert.match(x.cobertura, /cancelada · se cobra \(decisión de cobranza\): \$/, 'la cobertura del indicador lo dice aparte');
  assert.match(x.nota, /Suma a la venta de este periodo, aparte: cancelada · se cobra \(decisión de cobranza\)/);
  // Hechos del indicador y del DSO: la decisión con su propio tipo, no como nota de crédito; el DSO la nombra aparte en el
  // denominador y sus componentes suman el ingreso del periodo.
  const hi = ok(await http.get(S.admin, '/api/v1/inteligencia/hechos?kpi=rentabilidad.ingreso_cargado&periodo=30d'));
  const filaDec = hi.filas.filter(f => f.folio === o.cargo.folio);
  assert.deepEqual(filaDec.map(f => [f.tipo, f.importe, f.fecha]), [['Decisión «se cobra»', o.saldo, per.hoy]], 'tipo propio en los hechos');
  const hd = ok(await http.get(S.admin, '/api/v1/inteligencia/hechos?kpi=finanzas.dso&periodo=30d')).filas;
  const comp = t => hd.find(f => f.concepto.startsWith(t)).valor.replace(/[−$]/g, '');
  assert.equal(comp('Cancelada · se cobra'), await mas(base.rentP2.ajustes.se_cobra.importe, o.saldo), 'el DSO la nombra aparte');
  assert.equal(await menos(await mas(comp('Cargos emitidos'), comp('Cancelada · se cobra')), comp('Notas de crédito')), comp('Ingreso cargado del periodo'),
    'cargos − notas + se cobra = denominador');
  // DSO: desde la decisión, su saldo entra al numerador y lo decidido al denominador, juntos; el comparador no cambia.
  await dsoCuadra(x, per, 'se cobra');
  assert.equal(x.porDecidir, await menos(base.porDecidir, o.saldo), 'ya no está por decidir');
  assert.equal(x.dsoP1, base.dsoP1, 'el corte anterior no cambia: la decisión es de hoy');
  assert.match(x.dsoCobertura, /incluye \$[\d.]+ de cancelada · se cobra \(decisión de cobranza\)/);
  // La frescura de Finanzas en Inteligencia cuenta la decisión: mueve el ingreso y el DSO (antes de la revisión decía el último pago).
  assert.equal(x.intel.fuentes.finanzas.ultimo_hecho, d.decided_at, 'frescura de Finanzas = la decisión');
  assert.equal(x.dso, await dsoDe(await mas(base.saldo), await menos(base.porDecidir, o.saldo), await mas(base.ingreso, o.saldo), per.dias),
    'saldo y venta entran juntos: (saldo − por decidir de antes + su saldo) ÷ (ingreso de antes + lo decidido)');

  // AUD-81 el mismo día: la reversión resta lo decidido en su fecha (hoy): P2 vuelve a su valor; el saldo sale otra vez del DSO.
  const r = await revertir(cli, d.decision_id);
  assert.equal(r.por_decidir, true);
  const y = await leer(per, cli);
  assert.equal(y.intel.fuentes.finanzas.ultimo_hecho, r.reversed_at, 'frescura de Finanzas = la reversión');
  await dsoCuadra(y, per, 'revertida');
  assert.deepEqual([y.ingreso, y.ingresoP1, y.rentP2.ingreso_neto, y.dent30.facturado, y.dso, y.dsoP1, y.porDecidir],
    [base.ingreso, base.ingresoP1, base.rentP2.ingreso_neto, base.dent30.facturado, base.dso, base.dsoP1, base.porDecidir], 'como antes de decidir');
  assert.deepEqual(y.rentP2.ajustes.se_cobra, {...x.rentP2.ajustes.se_cobra, importe: base.rentP2.ajustes.se_cobra.importe, reversiones: base.rentP2.ajustes.se_cobra.reversiones + 1},
    'la decisión y su reversión, cada una en su fecha');
  const hy = ok(await http.get(S.admin, '/api/v1/inteligencia/hechos?kpi=rentabilidad.ingreso_cargado&periodo=30d')).filas.filter(f => f.folio === o.cargo.folio);
  assert.deepEqual(hy.map(f => [f.tipo, f.importe]).sort(), [['Decisión «se cobra»', o.saldo], ['Reversión de «se cobra»', `-${o.saldo}`]], 'hechos: decisión y reversión');
  const rv = y.rentP2.canceladas_se_cobra.items.find(i => i.decision_id === d.decision_id && i.tipo === 'reversion');
  assert.deepEqual(rv && [rv.importe, rv.fecha], [`-${o.saldo}`, per.hoy]);
  await cuadraRent(y.rentP2);
  // Cierre: cobranza lo acredita (sin saldo por decidir para las pruebas siguientes; la nota de una cancelada no es venta).
  await decidir(cli, o.cargo.id, 'se_acredita');
  const z = await leer(per, cli);
  assert.deepEqual([z.ingreso, z.dso], [base.ingreso, await dsoDe(z.saldo, z.porDecidir, z.ingreso, per.dias)]);
});

test('AUD-81: decisión de ayer revertida hoy: el periodo de la decisión no se reexpresa y la venta deja de contar desde hoy', async () => {
  const per = await periodos();
  const cli = await datosCliente();
  const o = await ordenConPago(cli, 3);
  await cancelar(o.orderId);
  const d = await decidir(cli, o.cargo.id, 'se_cobra');
  // La cancelación y la decisión se llevan a ayer (la reversión la pone la base con su instante: hoy).
  await comoDueno(async (c, dia) => {
    await c.query(`UPDATE order_admin SET cancelled_at=(($3::date-1)::timestamp+time '09:00') AT TIME ZONE $4 WHERE laboratory_id=$1 AND order_id=$2`, [lab, o.orderId, dia, tz]);
    await c.query(`UPDATE collection_decisions SET decided_at=(($3::date-1)::timestamp+time '12:00') AT TIME ZONE $4 WHERE laboratory_id=$1 AND id=$2`, [lab, d.decision_id, dia, tz]);
  });
  const ayer = (await uno('SELECT ($1::date-1)::text AS d', [per.hoy])).d;
  const dias = {ayer: {desde: ayer, hasta: ayer}, hoy: {desde: per.hoy, hasta: per.hoy}, ambos: {desde: ayer, hasta: per.hoy}};
  const leerDias = async () => {
    const out = {};
    for (const [k, p] of Object.entries(dias)) out[k] = await rentabilidad(p);
    out.kpiHoy = kpi(ok(await http.get(S.admin, '/api/v1/inteligencia/rentabilidad?periodo=hoy')), 'rentabilidad.ingreso_cargado').valor;
    return out;
  };
  const antes = await leerDias();
  assert.equal(antes.ayer.ajustes.se_cobra.decisiones, 1, 'lo decidido cuenta ayer, el día de la decisión');
  assert.equal(antes.ayer.ajustes.se_cobra.importe, o.saldo);
  for (const p of Object.values(dias)) assert.equal((await rentabilidad(p)).ingreso_neto, await oraculo(p), `oráculo ${JSON.stringify(p)}`);

  const r = await revertir(cli, d.decision_id);
  const despues = await leerDias();
  // El periodo de la decisión no cambia: lo decidido sigue contando ayer.
  assert.deepEqual([despues.ayer.ingreso_neto, despues.ayer.ajustes.se_cobra], [antes.ayer.ingreso_neto, antes.ayer.ajustes.se_cobra], 'ayer no se reexpresa');
  // Hoy, la reversión lo resta; ayer y hoy juntos, se compensan.
  assert.equal(despues.hoy.ingreso_neto, await menos(antes.hoy.ingreso_neto, o.saldo), 'hoy resta lo decidido');
  assert.deepEqual([despues.hoy.ajustes.se_cobra.importe, despues.hoy.ajustes.se_cobra.reversiones],
    [await menos(antes.hoy.ajustes.se_cobra.importe, o.saldo), antes.hoy.ajustes.se_cobra.reversiones + 1]);
  assert.equal(despues.ambos.ingreso_neto, await menos(antes.ambos.ingreso_neto, o.saldo));
  assert.equal(despues.kpiHoy, await menos(antes.kpiHoy, o.saldo), 'Inteligencia (hoy) también resta lo decidido');
  const it = despues.hoy.canceladas_se_cobra.items.find(i => i.decision_id === d.decision_id);
  assert.deepEqual(it && [it.tipo, it.importe, it.fecha], ['reversion', `-${o.saldo}`, per.hoy]);
  assert.ok(!despues.ayer.canceladas_se_cobra.items.some(i => i.tipo === 'reversion' && i.decision_id === d.decision_id), 'la reversión no está en el periodo de la decisión');
  for (const p of Object.values(dias)) assert.equal((await rentabilidad(p)).ingreso_neto, await oraculo(p), `oráculo ${JSON.stringify(p)}`);
  // El saldo vuelve a por decidir: aparte en la antigüedad y fuera del DSO.
  const a = ok(await http.get(S.finanzas, '/api/v1/finanzas/aging'));
  assert.ok(a.por_decidir.items.some(i => i.id === o.cargo.id && i.revertida_el === per.hoy), 'otra vez por decidir');
  assert.equal(r.charge_balance, o.saldo);
  // Cierre.
  await decidir(cli, o.cargo.id, 'se_acredita');
});
