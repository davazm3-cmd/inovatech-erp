import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {owner, sesion, nuevaApp, cliente, capturarOrden, aprobarOrden, config} from './helpers.js';

// AUD-83 (decisión de David del 2026-10-08): «Nota de crédito posterior sobre un cargo decidido "se cobra" → resta de la venta en la
// fecha de la nota (como cualquier nota). Pago revertido posterior → suma a la venta en la fecha del reverso (la clínica vuelve a deber
// eso y ya estaba decidido cobrarlo). Periodos anteriores no cambian. Inteligencia, Dentistas y Finanzas lo muestran dentro de
// "Cancelada · se cobra"». En el cálculo único de ingreso neto (dominio/ingreso-neto.js): ajustes.se_cobra y canceladas_se_cobra de
// Finanzas › Rentabilidad, el KPI, sus renglones y sus hechos en Inteligencia (con su propio tipo, no «Nota de crédito») y el DSO;
// el facturado de Dentistas. Con AUD-84 una decisión con movimientos posteriores ya no se revierte; aquí también se prueba que lo que
// ocurre DESPUÉS de una reversión (sin movimientos antes) no cuenta: el cargo vuelve a estar por decidir, fuera de ventas.
// Periodos: el día de la decisión (ayer: la cancelación y la decisión se llevan a ayer con SQL de dueño, solo en esa transacción y con
// los disparadores suspendidos, como ingreso-se-cobra.test.js) y hoy (el de la nota o el reverso, que pone la base); P2 = «Últimos 30
// días» de Inteligencia y P1 su comparador, donde está el cargo (y su pago de 100.00), llevado 40 días atrás. La aprobación, los
// pagos, la cancelación, la decisión, las notas, los reversos y la reversión son los comandos reales; órdenes nuevas de la clínica
// de ejemplo CLN-008 con paciente «· SINTÉTICO». Los oráculos son consultas independientes a la base. Cada cargo termina sin saldo y
// con venta neta cero, y se archiva (todo lo suyo 400 días atrás) para no quedar en las ventanas de las pruebas que siguen.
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
const saldoDe = async chargeId => (await uno(`SELECT (ch.amount-coalesce((SELECT sum(a.amount) FROM payment_applications a WHERE a.laboratory_id=ch.laboratory_id AND a.charge_id=ch.id),0)
  -coalesce((SELECT sum(x.amount) FROM charge_credits x WHERE x.laboratory_id=ch.laboratory_id AND x.charge_id=ch.id),0))::numeric(14,2)::text AS s
  FROM charges ch WHERE ch.laboratory_id=$1 AND ch.id=$2`, [lab, chargeId])).s;

// Oráculo de ingreso neto de una ventana de fechas del laboratorio, otra formulación de la definición: cargos y notas de crédito
// que no son de una orden cancelada antes de producción, + decisiones «se cobra» − sus reversiones, y AUD-83: con la «se cobra» `d`
// vigente en el instante del movimiento (después de decidirla y antes de revertirla), − cada nota de crédito del cargo (fecha de la
// nota) y + cada reverso de pago por lo que ese pago había aplicado al cargo hasta la decisión (fecha del reverso).
const VENTA = `(oa.cancelled_at IS NULL OR EXISTS(SELECT 1 FROM production_units pu WHERE pu.laboratory_id=ch.laboratory_id AND pu.order_id=ch.order_id))`;
const VIGENTE_EN = t => `d.decision='se_cobra' AND d.decided_at<${t}
  AND NOT EXISTS(SELECT 1 FROM collection_decision_reversals r WHERE r.laboratory_id=d.laboratory_id AND r.decision_id=d.id AND r.reversed_at<=${t})`;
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
      WHERE x.laboratory_id=$1 AND ${VIGENTE_EN('x.created_at')} AND (x.created_at AT TIME ZONE $4)::date BETWEEN $2::date AND $3::date
    UNION ALL SELECT pre.s FROM payments p JOIN payment_applications a ON (a.laboratory_id,a.payment_id)=(p.laboratory_id,p.id) AND a.amount<0
      JOIN collection_decisions d ON (d.laboratory_id,d.charge_id)=(a.laboratory_id,a.charge_id)
      CROSS JOIN LATERAL (SELECT least(-a.amount,coalesce(sum(a0.amount),0)) AS s FROM payment_applications a0 WHERE a0.laboratory_id=a.laboratory_id
        AND a0.payment_id=a.payment_id AND a0.charge_id=a.charge_id AND a0.created_at<=d.decided_at) pre
      WHERE p.laboratory_id=$1 AND ${VIGENTE_EN('a.created_at')} AND pre.s>0 AND (p.reversed_at AT TIME ZONE $4)::date BETWEEN $2::date AND $3::date) t`;
const oraculo = async p => (await uno(ORACULO, [lab, p.desde, p.hasta, tz])).neto;
// Oráculo del DSO a un instante (como ingreso-se-cobra.test.js): saldo de los cargos creados hasta entonces y la parte de órdenes HOY
// canceladas antes de producción sin una «se cobra» vigente en ese instante.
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

// Periodos: P2 (30 días) y P1 (su comparador) de Inteligencia, y los días de la decisión (ayer) y del movimiento posterior (hoy).
async function periodos() {
  const d = ok(await http.get(S.admin, '/api/v1/inteligencia/rentabilidad?periodo=30d'));
  const ayer = (await uno('SELECT ($1::date-1)::text AS d', [d.hoy])).d;
  return {hoy: d.hoy, dias: d.periodo.dias, p2: {desde: d.periodo.desde, hasta: d.periodo.hasta}, p1: {desde: d.periodo.comparador.desde, hasta: d.periodo.comparador.hasta},
    ayer: {desde: ayer, hasta: ayer}, dia: {desde: d.hoy, hasta: d.hoy}, ambos: {desde: ayer, hasta: d.hoy}};
}
const rentabilidad = async p => ok(await http.get(S.admin, `/api/v1/finanzas/rentabilidad/ordenes?actualizar=1&desde=${p.desde}&hasta=${p.hasta}`));
// Lo que muestran Inteligencia (KPI, renglones, canceladas, hechos y DSO), Finanzas › Rentabilidad (P1, P2, ayer, hoy y los dos días)
// y Dentistas (facturado del cliente en 30 días), leído con permiso de economía.
async function leer(per, cli) {
  const intel = ok(await http.get(S.admin, '/api/v1/inteligencia/rentabilidad?periodo=30d'));
  const fin = ok(await http.get(S.admin, '/api/v1/inteligencia/finanzas?periodo=30d'));
  const k = kpi(intel, 'rentabilidad.ingreso_cargado'), dso = kpi(fin, 'finanzas.dso');
  const hechos = ok(await http.get(S.admin, '/api/v1/inteligencia/hechos?kpi=rentabilidad.ingreso_cargado&periodo=30d')).filas;
  const hd = ok(await http.get(S.admin, '/api/v1/inteligencia/hechos?kpi=finanzas.dso&periodo=30d')).filas;
  return {
    ingreso: k.valor, ingresoP1: k.comparador?.valor_anterior ?? null, notasKpi: Number(/(\d+) nota\(s\) de crédito/.exec(k.cobertura)?.[1]), intel, sede: porId(intel.por_sede),
    dso: dso.valor, dsoP1: dso.comparador?.valor_anterior ?? null, saldo: kpi(fin, 'finanzas.saldo_por_cobrar').valor, porDecidir: fin.aging.por_decidir.monto, hechos,
    dsoComp: t => hd.find(f => f.concepto.startsWith(t)).valor.replace(/[−$]/g, ''),
    rentP1: await rentabilidad(per.p1), rentP2: await rentabilidad(per.p2), ayer: await rentabilidad(per.ayer), dia: await rentabilidad(per.dia),
    ambos: await rentabilidad(per.ambos),
    dent30: ok(await http.get(S.admin, `/api/v1/dentistas/estadisticas?periodo=30d&cliente=${cli.id}`)).economia,
  };
}
const cuadraRent = async (r, que) => assert.equal(await mas(r.totales.ingreso, r.ajustes.notas_ordenes_anteriores.importe, r.ajustes.notas_cargo.importe,
  r.ajustes.se_cobra.importe), r.ingreso_neto, `${que}: Finanzas › Rentabilidad: órdenes + ajustes = ingreso neto`);
// Todo cuadra con los oráculos: el ingreso de cada ventana (Inteligencia y Finanzas › Rentabilidad), el DSO de hoy y el del corte
// anterior, por sede, y los componentes del DSO.
async function cuadra(x, per, que) {
  assert.equal(x.ingreso, await oraculo(per.p2), `${que}: ingreso de P2 = oráculo`);
  assert.equal(x.ingresoP1, await oraculo(per.p1), `${que}: ingreso de P1 = oráculo`);
  for (const k of ['rentP1', 'rentP2', 'ayer', 'dia', 'ambos']) {
    const p = {rentP1: per.p1, rentP2: per.p2, ayer: per.ayer, dia: per.dia, ambos: per.ambos}[k];
    assert.equal(x[k].ingreso_neto, await oraculo(p), `${que}: Finanzas › Rentabilidad ${k} = oráculo`);
    await cuadraRent(x[k], `${que} (${k})`);
  }
  assert.equal(x.rentP2.ingreso_neto, x.ingreso, `${que}: Finanzas › Rentabilidad = Inteligencia`);
  assert.equal(await mas(...Object.values(x.sede)), x.ingreso, `${que}: por sede suma el KPI`);
  const ahora = await saldoAl('ahora'), corte = await saldoAl('corte');
  assert.equal(x.dso, await dsoDe(ahora.saldo, ahora.fuera, x.ingreso, per.dias), `${que}: DSO de hoy = (saldo − fuera) ÷ ingreso × días`);
  assert.equal(x.dsoP1, await dsoDe(corte.saldo, corte.fuera, x.ingresoP1, per.dias), `${que}: DSO del corte anterior`);
  assert.equal(x.dso, await dsoDe(x.saldo, x.porDecidir, x.ingreso, per.dias), `${que}: con las cifras que muestra Inteligencia`);
  assert.equal(await menos(await mas(x.dsoComp('Cargos emitidos'), x.dsoComp('Cancelada · se cobra')), x.dsoComp('Notas de crédito')), x.dsoComp('Ingreso cargado del periodo'),
    `${que}: cargos − notas + se cobra = denominador del DSO`);
  assert.equal(x.dsoComp('Cancelada · se cobra'), x.rentP2.ajustes.se_cobra.importe, `${que}: el DSO nombra lo «se cobra» del periodo`);
}
// Lo que no debe cambiar con un movimiento posterior: el día de la decisión, P1 (el periodo del cargo) y su DSO.
function anterioresIntactos(antes, despues, que) {
  assert.deepEqual([despues.ayer.ingreso_neto, despues.ayer.ajustes.se_cobra, despues.ayer.canceladas_se_cobra.importe, despues.ayer.canceladas_se_cobra.movimientos],
    [antes.ayer.ingreso_neto, antes.ayer.ajustes.se_cobra, antes.ayer.canceladas_se_cobra.importe, antes.ayer.canceladas_se_cobra.movimientos], `${que}: el día de la decisión no cambia`);
  assert.deepEqual([despues.ingresoP1, despues.rentP1.ingreso_neto, despues.rentP1.ajustes, despues.dsoP1], [antes.ingresoP1, antes.rentP1.ingreso_neto, antes.rentP1.ajustes,
    antes.dsoP1], `${que}: P1 no cambia`);
}

async function datosCliente() {
  return uno(`SELECT cu.id,cu.display_name AS nombre FROM customers cu JOIN customer_profiles cp ON (cp.laboratory_id,cp.customer_id)=(cu.laboratory_id,cu.id)
    WHERE cu.laboratory_id=$1 AND cp.code=$2`, [lab, CLIENTE]);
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
const contexto = async () => ok(await http.get(S.finanzas, '/api/v1/finanzas/contadores')).contextos_pago[0].context_id;
const pagar = async (o, monto) => ok(await http.post(S.finanzas, '/api/v1/finanzas/pagos', {context_id: await contexto(), customer_id: o.cli.id, amount: monto,
  method: 'efectivo', received_on: await hoy(), expected_account_revision: (await cuentaDe(o.cli.id)).revision, applications: [{charge_id: o.cargo.id, amount: monto}]}), 201);
const reversar = async (o, paymentId) => ok(await http.post(S.finanzas, `/api/v1/finanzas/pagos/${paymentId}/reverso`, {
  reason: 'Prueba AUD-83: reverso · SINTÉTICO', expected_account_revision: (await cuentaDe(o.cli.id)).revision}));
const nota = async (o, monto) => ok(await http.post(S.finanzas, '/api/v1/finanzas/notas-credito', {charge_id: o.cargo.id, amount: monto,
  reason: 'Prueba AUD-83: nota posterior a «se cobra» · SINTÉTICO', expected_account_revision: (await cuentaDe(o.cli.id)).revision}), 201);
const decidir = async (o, decision) => ok(await http.post(S.finanzas, `/api/v1/finanzas/cargos/${o.cargo.id}/decision`, {decision,
  reason: `Prueba AUD-83: ${decision} · SINTÉTICO`, expected_account_revision: (await cuentaDe(o.cli.id)).revision}), 201);
const revertir = async o => http.post(S.finanzas, `/api/v1/finanzas/decisiones-cobranza/${o.decision.decision_id}/reversion`, {
  reason: 'Prueba AUD-83: la decisión fue equivocada · SINTÉTICO', expected_account_revision: (await cuentaDe(o.cli.id)).revision});

// Orden de CLN-008 aprobada sin producción, con un pago de Finanzas de 100.00 aplicado; su cargo y su pago, 40 días atrás (P1). Se
// cancela (D28: con el pago no hay nota automática) y cobranza decide «se cobra»; la cancelación y la decisión se llevan a ayer.
async function ordenDecidida(cli) {
  const {orderId} = await capturarOrden(http, S.recepcion, {customerCode: CLIENTE, patient: 'Paciente AUD-83 · SINTÉTICO'});
  await aprobarOrden(http, S.coordinador, orderId);
  const cargo = await uno(`SELECT ch.id,ch.folio,ch.amount::text AS importe,oa.folio AS orden FROM charges ch
    JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(ch.laboratory_id,ch.order_id) WHERE ch.laboratory_id=$1 AND ch.order_id=$2 AND ch.kind='orden'`, [lab, orderId]);
  const o = {orderId, cli, cargo};
  const pago = await pagar(o, '100.00');
  o.pagoPrevio = pago.payment_id;
  o.pagoPrevioFolio = pago.folio;
  await comoDueno(async (c, dia) => {
    await c.query(`UPDATE charges SET issued_on=$3::date-40,due_date=$3::date-10,created_at=(($3::date-40)::timestamp+time '09:00') AT TIME ZONE $4
      WHERE laboratory_id=$1 AND id=$2`, [lab, cargo.id, dia, tz]);
    await c.query(`UPDATE payments SET received_on=$3::date-40,created_at=(($3::date-40)::timestamp+time '10:00') AT TIME ZONE $4 WHERE laboratory_id=$1 AND id=$2`,
      [lab, o.pagoPrevio, dia, tz]);
    await c.query(`UPDATE payment_applications SET created_at=(($3::date-40)::timestamp+time '10:00') AT TIME ZONE $4 WHERE laboratory_id=$1 AND payment_id=$2`,
      [lab, o.pagoPrevio, dia, tz]);
  });
  const d = ok(await http.get(S.admin, `/api/v1/tablero/ordenes/${orderId}`));
  const can = ok(await http.post(S.admin, `/api/v1/tablero/ordenes/${orderId}/cancelacion`, {expected_revision: d.revision, reason: 'Prueba AUD-83 · SINTÉTICO'}));
  assert.equal(can.credit_note, null, 'D28: con un pago aplicado decide cobranza');
  o.decision = await decidir(o, 'se_cobra');
  o.saldo = o.decision.amount;
  await comoDueno(async (c, dia) => {
    await c.query(`UPDATE order_admin SET cancelled_at=(($3::date-1)::timestamp+time '09:00') AT TIME ZONE $4 WHERE laboratory_id=$1 AND order_id=$2`, [lab, orderId, dia, tz]);
    await c.query(`UPDATE collection_decisions SET decided_at=(($3::date-1)::timestamp+time '12:00') AT TIME ZONE $4 WHERE laboratory_id=$1 AND id=$2`,
      [lab, o.decision.decision_id, dia, tz]);
  });
  return o;
}
// Cierre con venta neta cero (se reversan los pagos vivos del cargo y una nota de crédito por todo el saldo resta lo que quedó como
// venta) y archivo: todo lo del cargo 400 días atrás, sin cambiar su orden ni sus intervalos.
async function cerrar(o) {
  const vivos = (await owner.query(`SELECT DISTINCT p.id FROM payments p JOIN payment_applications a ON (a.laboratory_id,a.payment_id)=(p.laboratory_id,p.id)
    WHERE p.laboratory_id=$1 AND a.charge_id=$2 AND p.reversed_at IS NULL`, [lab, o.cargo.id])).rows;
  const vigente = (await uno(`SELECT count(*)::int AS n FROM collection_decisions d WHERE d.laboratory_id=$1 AND d.charge_id=$2 AND d.decision='se_cobra'
    AND NOT EXISTS(SELECT 1 FROM collection_decision_reversals r WHERE r.laboratory_id=d.laboratory_id AND r.decision_id=d.id)`, [lab, o.cargo.id])).n > 0;
  if (vigente) {
    for (const p of vivos) await reversar(o, p.id);
    const s = await saldoDe(o.cargo.id);
    if (Number(s) > 0) await nota(o, s);
  } else if (Number(await saldoDe(o.cargo.id)) > 0) await decidir(o, 'se_acredita');
  await comoDueno(async c => {
    const k = "interval '400 days'";
    await c.query(`UPDATE payments p SET received_on=p.received_on-400,created_at=p.created_at-${k},reversed_at=p.reversed_at-${k} WHERE p.laboratory_id=$1
      AND p.id IN (SELECT a.payment_id FROM payment_applications a WHERE a.laboratory_id=$1 AND a.charge_id=$2)`, [lab, o.cargo.id]);
    await c.query(`UPDATE payment_applications SET created_at=created_at-${k} WHERE laboratory_id=$1 AND charge_id=$2`, [lab, o.cargo.id]);
    await c.query(`UPDATE charge_credits SET created_at=created_at-${k} WHERE laboratory_id=$1 AND charge_id=$2`, [lab, o.cargo.id]);
    await c.query(`UPDATE collection_decision_reversals r SET reversed_at=r.reversed_at-${k} FROM collection_decisions d
      WHERE (d.laboratory_id,d.id)=(r.laboratory_id,r.decision_id) AND d.laboratory_id=$1 AND d.charge_id=$2`, [lab, o.cargo.id]);
    await c.query(`UPDATE collection_decisions SET decided_at=decided_at-${k} WHERE laboratory_id=$1 AND charge_id=$2`, [lab, o.cargo.id]);
    await c.query(`UPDATE order_admin SET cancelled_at=cancelled_at-${k} WHERE laboratory_id=$1 AND order_id=$2`, [lab, o.orderId]);
    await c.query(`UPDATE charges SET issued_on=issued_on-400,due_date=due_date-400,created_at=created_at-${k} WHERE laboratory_id=$1 AND id=$2`, [lab, o.cargo.id]);
  });
}

test('AUD-83: notas de crédito parcial y total después de «se cobra» restan de la venta en su fecha, dentro de «cancelada · se cobra»; el día de la decisión y P1 no cambian; el DSO cuadra', async () => {
  const per = await periodos();
  const cli = await datosCliente();
  const o = await ordenDecidida(cli);
  const x0 = await leer(per, cli);
  await cuadra(x0, per, 'decidida ayer');
  assert.ok(x0.ayer.canceladas_se_cobra.decisiones >= 1, 'la decisión cuenta ayer');

  // Nota parcial hoy.
  const N1 = '120.00';
  const n1 = await nota(o, N1);
  const x1 = await leer(per, cli);
  anterioresIntactos(x0, x1, 'nota parcial');
  assert.equal(x1.dia.ingreso_neto, await menos(x0.dia.ingreso_neto, N1), 'hoy resta la nota');
  assert.equal(x1.dia.ajustes.se_cobra.importe, await menos(x0.dia.ajustes.se_cobra.importe, N1), 'dentro de «cancelada · se cobra»');
  assert.deepEqual(x1.dia.ajustes.notas_ordenes_anteriores, x0.dia.ajustes.notas_ordenes_anteriores, 'no es una nota de crédito normal');
  const sc = x1.dia.canceladas_se_cobra;
  assert.deepEqual([sc.notas_credito, sc.movimientos, sc.decisiones, sc.importe], [x0.dia.canceladas_se_cobra.notas_credito + 1, x0.dia.canceladas_se_cobra.movimientos + 1,
    x0.dia.canceladas_se_cobra.decisiones, await menos(x0.dia.canceladas_se_cobra.importe, N1)]);
  const it = sc.items.find(i => i.tipo === 'nota_credito' && i.charge_folio === o.cargo.folio);
  assert.deepEqual(it && [it.importe, it.fecha, it.folio, it.decision_id], [`-${N1}`, per.hoy, o.cargo.orden, o.decision.decision_id], 'la nota, en la lista aparte');
  // Inteligencia (P2), sus renglones y sus hechos; Dentistas (30 días).
  assert.equal(x1.ingreso, await menos(x0.ingreso, N1), 'Inteligencia: el ingreso de P2 resta la nota');
  assert.equal(x1.notasKpi, x0.notasKpi, 'la cobertura no la cuenta como nota de crédito normal');
  assert.deepEqual([x1.intel.canceladas_se_cobra.notas_credito, x1.intel.canceladas_se_cobra.importe],
    [x0.intel.canceladas_se_cobra.notas_credito + 1, await menos(x0.intel.canceladas_se_cobra.importe, N1)], 'Inteligencia: dentro de «cancelada · se cobra»');
  assert.equal(x1.sede.cancelada_se_cobra, await menos(x0.sede.cancelada_se_cobra, N1), 'por sede, en el renglón «cancelada · se cobra»');
  for (const [id, v] of Object.entries(x0.sede)) if (id !== 'cancelada_se_cobra') assert.equal(x1.sede[id], v, `la sede ${id} no cambia`);
  assert.match(x1.intel.kpis.find(k => k.id === 'rentabilidad.ingreso_cargado').nota, /nota\(s\) de crédito posteriores a la decisión/);
  const filaNota = x1.hechos.filter(f => f.folio === n1.folio);
  assert.deepEqual(filaNota.map(f => [f.tipo, f.importe, f.fecha, f.orden]), [['Nota de crédito posterior a «se cobra»', `-${N1}`, per.hoy, o.cargo.orden]], 'tipo propio en los hechos');
  assert.equal(x1.dent30.facturado, await menos(x0.dent30.facturado, N1), 'Dentistas: el facturado resta la nota');
  assert.deepEqual([x1.dent30.canceladas_se_cobra.notas_credito, x1.dent30.canceladas_se_cobra.importe],
    [x0.dent30.canceladas_se_cobra.notas_credito + 1, await menos(x0.dent30.canceladas_se_cobra.importe, N1)], 'Dentistas: dentro de «cancelada · se cobra»');
  // DSO: la nota baja el saldo y la venta juntos; el componente de notas normales no cambia.
  assert.equal(x1.dsoComp('Notas de crédito'), x0.dsoComp('Notas de crédito'));
  assert.equal(x1.dsoComp('Cancelada · se cobra'), await menos(x0.dsoComp('Cancelada · se cobra'), N1));
  await cuadra(x1, per, 'nota parcial');

  // Nota total (el resto del saldo), también hoy: la venta neta de lo decidido queda en cero en los dos días juntos.
  const N2 = await saldoDe(o.cargo.id);
  assert.equal(N2, await menos(o.saldo, N1));
  await nota(o, N2);
  const x2 = await leer(per, cli);
  anterioresIntactos(x0, x2, 'nota total');
  assert.equal(x2.dia.ingreso_neto, await menos(x0.dia.ingreso_neto, o.saldo), 'hoy resta todo lo decidido');
  assert.equal(x2.ambos.ingreso_neto, await menos(x0.ambos.ingreso_neto, o.saldo), 'ayer y hoy juntos: lo decidido menos las notas');
  assert.equal(x2.ingreso, await menos(x0.ingreso, o.saldo));
  assert.equal(await saldoDe(o.cargo.id), '0.00');
  await cuadra(x2, per, 'nota total');
  // AUD-84: con notas posteriores ya no se revierte, así que la reversión nunca resta una venta ya acreditada.
  const r = await revertir(o);
  assert.deepEqual([r.status, r.body.code], [409, 'MOVIMIENTOS_POSTERIORES']);
  await cerrar(o);
});

test('AUD-83: un reverso de pago después de «se cobra» suma a la venta en su fecha lo que ese pago había aplicado antes de la decisión; el de un pago posterior no suma', async () => {
  const per = await periodos();
  const cli = await datosCliente();
  const o = await ordenDecidida(cli);
  const x0 = await leer(per, cli);
  // Un pago posterior a la decisión (50.00) es cobro de lo ya decidido: no mueve la venta; su reverso tampoco.
  const p = await pagar(o, '50.00');
  const x1 = await leer(per, cli);
  assert.deepEqual([x1.ingreso, x1.dia.ingreso_neto, x1.ambos.ingreso_neto], [x0.ingreso, x0.dia.ingreso_neto, x0.ambos.ingreso_neto], 'cobrar no es vender');
  await cuadra(x1, per, 'pago posterior');
  await reversar(o, p.payment_id);
  const x2 = await leer(per, cli);
  assert.deepEqual([x2.ingreso, x2.dia.ingreso_neto, x2.dia.canceladas_se_cobra.reversos_pago], [x0.ingreso, x0.dia.ingreso_neto, x0.dia.canceladas_se_cobra.reversos_pago],
    'el reverso de un pago posterior no suma: ya era venta');
  assert.equal(x2.hechos.filter(f => f.folio === p.folio).length, 0, 'sin hecho para ese reverso');
  await cuadra(x2, per, 'reverso de un pago posterior');

  // Reverso del pago anterior a la decisión (100.00): la clínica vuelve a deberlo y ya estaba decidido cobrarlo.
  await reversar(o, o.pagoPrevio);
  const x3 = await leer(per, cli);
  anterioresIntactos(x0, x3, 'reverso del pago anterior');
  assert.equal(x3.dia.ingreso_neto, await mas(x0.dia.ingreso_neto, '100.00'), 'hoy suma lo reversado');
  assert.equal(x3.dia.ajustes.se_cobra.importe, await mas(x0.dia.ajustes.se_cobra.importe, '100.00'), 'dentro de «cancelada · se cobra»');
  const sc = x3.dia.canceladas_se_cobra;
  assert.deepEqual([sc.reversos_pago, sc.movimientos], [x0.dia.canceladas_se_cobra.reversos_pago + 1, x0.dia.canceladas_se_cobra.movimientos + 1]);
  const it = sc.items.find(i => i.tipo === 'reverso_pago' && i.charge_folio === o.cargo.folio);
  assert.deepEqual(it && [it.importe, it.fecha, it.folio], ['100.00', per.hoy, o.cargo.orden]);
  assert.equal(x3.ingreso, await mas(x0.ingreso, '100.00'), 'Inteligencia: P2 suma lo reversado');
  assert.equal(x3.sede.cancelada_se_cobra, await mas(x0.sede.cancelada_se_cobra, '100.00'));
  assert.equal(x3.intel.canceladas_se_cobra.reversos_pago, x0.intel.canceladas_se_cobra.reversos_pago + 1);
  assert.deepEqual(x3.hechos.filter(f => f.folio === o.pagoPrevioFolio).map(f => [f.tipo, f.importe, f.fecha]), [['Reverso de pago posterior a «se cobra»', '100.00', per.hoy]]);
  assert.equal(x3.dent30.facturado, await mas(x0.dent30.facturado, '100.00'), 'Dentistas: el facturado lo suma');
  assert.equal(await saldoDe(o.cargo.id), await mas(o.saldo, '100.00'), 'el saldo sube lo mismo');
  await cuadra(x3, per, 'reverso del pago anterior');
  // AUD-84: con movimientos posteriores no se revierte.
  assert.equal((await revertir(o)).body.code, 'MOVIMIENTOS_POSTERIORES');
  await cerrar(o);
});

test('AUD-83 con AUD-81: lo que pasa después de revertir una «se cobra» (sin movimientos antes) no cuenta: el cargo vuelve a estar por decidir, fuera de ventas', async () => {
  const per = await periodos();
  const cli = await datosCliente();
  const o = await ordenDecidida(cli);
  const x0 = await leer(per, cli);
  const r = ok(await revertir(o), 201);
  assert.equal(r.por_decidir, true);
  const x1 = await leer(per, cli);
  assert.equal(x1.dia.ingreso_neto, await menos(x0.dia.ingreso_neto, o.saldo), 'la reversión resta lo decidido hoy');
  anterioresIntactos(x0, x1, 'reversión');
  // Después de la reversión: el reverso del pago anterior y una nota de crédito ya no son de una «se cobra» vigente.
  await reversar(o, o.pagoPrevio);
  await nota(o, '10.00');
  const x2 = await leer(per, cli);
  assert.deepEqual([x2.ingreso, x2.dia.ingreso_neto, x2.dia.canceladas_se_cobra.movimientos, x2.notasKpi], [x1.ingreso, x1.dia.ingreso_neto, x1.dia.canceladas_se_cobra.movimientos,
    x1.notasKpi], 'no mueven la venta ni cuentan como notas normales (cancelada antes de producción, R-194)');
  assert.equal(x2.hechos.filter(f => f.folio === o.pagoPrevioFolio).length, 0);
  assert.equal(x2.porDecidir, await mas(x1.porDecidir, '90.00'), 'por decidir: + el pago reversado − la nota');
  await cuadra(x2, per, 'después de la reversión');
  await cerrar(o);
});
