import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {owner, sesion, nuevaApp, cliente, capturarOrden, aprobarOrden, config} from './helpers.js';

// AUD-67 (decisión de David del 2026-10-07): «consistente con AUD-25 ("en todos los periodos"): en cualquier corte, la orden
// cancelada antes de producción queda fuera del numerador (saldo) y del denominador (venta) del DSO. Así el comparador no se
// infla». AUD-69: si cobranza decide «se cobra», su saldo vuelve al DSO desde ese día (nunca a un corte anterior); AUD-71: y lo
// decidido entra al denominador el mismo día, como venta (saldo y venta juntos); AUD-81: al revertir la decisión, los dos salen.
// El caso del verificador: orden con cargo y pago en el periodo anterior, cancelada hoy: el comparador («vs. corte del …») no sube.
// También la cancelada con nota automática (D28), cuyo saldo en aquel corte era todo el cargo. Sobre PostgreSQL real con los
// comandos reales (aprobación, pago de Finanzas, cancelación y decisión de cobranza); el cargo y el pago se llevan 40 días atrás
// (antes del corte del comparador de «Últimos 30 días») con SQL de dueño en la base del arnés, solo en esa transacción y con los
// disparadores suspendidos. Órdenes nuevas de CLN-008, paciente «· SINTÉTICO». El oráculo es una consulta independiente.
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

// Lo que muestra Inteligencia (Últimos 30 días): DSO de hoy y del corte anterior, saldo al corte anterior e ingreso del periodo
// anterior (los dos componentes del comparador).
async function leer() {
  const fin = ok(await http.get(S.finanzas, '/api/v1/inteligencia/finanzas?periodo=30d'));
  const rent = ok(await http.get(S.finanzas, '/api/v1/inteligencia/rentabilidad?periodo=30d'));
  const dso = kpi(fin, 'finanzas.dso'), saldo = kpi(fin, 'finanzas.saldo_por_cobrar'), ingreso = kpi(rent, 'rentabilidad.ingreso_cargado');
  return {dso: dso.valor, previo: dso.comparador?.valor_anterior ?? null, cobertura: dso.cobertura, saldoHoy: saldo.valor, saldoCorte: saldo.comparador.valor_anterior,
    ingresoHoy: ingreso.valor, ingresoAnterior: ingreso.comparador.valor_anterior, dias: fin.periodo.dias, porDecidir: fin.aging.por_decidir.monto};
}
// Oráculo (otra formulación): saldo a un instante de los cargos de órdenes HOY canceladas antes de producción (sin unidades),
// salvo los que cobranza decidió cobrar hasta ese instante sin revertirlo hasta entonces (AUD-81); y el saldo por cobrar a ese
// instante. `instante`: 'corte' (el del comparador: hoy a esta hora menos 30 días, en hora del laboratorio) o 'ahora'.
async function fueraDelDso(instante) {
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

// Orden de CLN-008 aprobada sin llegar a producción, con su cargo (y, con `pago`, un pago aplicado) llevados 40 días atrás.
async function ordenDelPeriodoAnterior(pago = null) {
  const cli = await uno(`SELECT cu.id FROM customers cu JOIN customer_profiles cp ON (cp.laboratory_id,cp.customer_id)=(cu.laboratory_id,cu.id)
    WHERE cu.laboratory_id=$1 AND cp.code=$2`, [lab, CLIENTE]);
  const {orderId} = await capturarOrden(http, S.recepcion, {customerCode: CLIENTE, patient: 'Paciente AUD-67 · SINTÉTICO'});
  await aprobarOrden(http, S.coordinador, orderId);
  const cargo = await uno("SELECT id,folio,amount::text AS importe FROM charges WHERE laboratory_id=$1 AND order_id=$2 AND kind='orden'", [lab, orderId]);
  let pagoId = null;
  if (pago) {
    const ctx = ok(await http.get(S.finanzas, '/api/v1/finanzas/contadores')).contextos_pago[0].context_id;
    pagoId = ok(await http.post(S.finanzas, '/api/v1/finanzas/pagos', {context_id: ctx, customer_id: cli.id, amount: pago, method: 'efectivo', received_on: await hoy(),
      expected_account_revision: (await cuentaDe(cli.id)).revision, applications: [{charge_id: cargo.id, amount: pago}]}), 201).payment_id;
  }
  const c = await owner.connect();
  try {
    await c.query('BEGIN');
    await c.query('SET LOCAL session_replication_role = replica');
    const dia = await hoy();
    await c.query(`UPDATE charges SET issued_on=$3::date-40,due_date=$3::date-10,created_at=(($3::date-40)::timestamp+time '09:00') AT TIME ZONE $4
      WHERE laboratory_id=$1 AND id=$2`, [lab, cargo.id, dia, tz]);
    if (pagoId) {
      await c.query(`UPDATE payments SET received_on=$3::date-40,created_at=(($3::date-40)::timestamp+time '10:00') AT TIME ZONE $4 WHERE laboratory_id=$1 AND id=$2`,
        [lab, pagoId, dia, tz]);
      await c.query(`UPDATE payment_applications SET created_at=(($3::date-40)::timestamp+time '10:00') AT TIME ZONE $4 WHERE laboratory_id=$1 AND payment_id=$2`,
        [lab, pagoId, dia, tz]);
    }
    await c.query('COMMIT');
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally {c.release();}
  return {orderId, cliente: cli, cargo, saldoCorte: pago ? await menos(cargo.importe, pago) : cargo.importe};
}
async function cancelar(orderId) {
  const d = ok(await http.get(S.admin, `/api/v1/tablero/ordenes/${orderId}`));
  return ok(await http.post(S.admin, `/api/v1/tablero/ordenes/${orderId}/cancelacion`, {expected_revision: d.revision,
    reason: 'Prueba AUD-67: cancelada hoy, con cargo del periodo anterior · SINTÉTICO'}));
}
// El DSO y su comparador cuadran con el oráculo: (saldo al corte − lo de canceladas antes de producción) ÷ ingreso × días.
async function cuadra(x, que) {
  const corte = await fueraDelDso('corte'), ahora = await fueraDelDso('ahora');
  assert.equal(corte.saldo, x.saldoCorte, `${que}: el oráculo usa el mismo corte que Inteligencia`);
  assert.equal(x.previo, await dsoDe(corte.saldo, corte.fuera, x.ingresoAnterior, x.dias), `${que}: DSO del corte anterior`);
  assert.equal(x.dso, await dsoDe(ahora.saldo, ahora.fuera, x.ingresoHoy, x.dias), `${que}: DSO de hoy`);
  return {corte, ahora};
}

test('AUD-67: orden con cargo y pago en el periodo anterior, cancelada hoy: el comparador del DSO no sube (fuera del saldo y de la venta en ese corte); con «se cobra», vuelve al DSO desde hoy con su venta (AUD-69, AUD-71) y, revertida, sale (AUD-81)', async () => {
  const base = await leer();
  await cuadra(base, 'al empezar');
  const o = await ordenDelPeriodoAnterior('100.00');
  // Control positivo: vigente, su cargo cuenta en la venta del periodo anterior y su saldo en el corte de ese periodo.
  const v = await leer();
  await cuadra(v, 'vigente');
  assert.equal(v.ingresoAnterior, await mas(base.ingresoAnterior, o.cargo.importe), 'vigente: venta del periodo anterior');
  assert.equal(v.saldoCorte, await mas(base.saldoCorte, o.saldoCorte), 'vigente: saldo en el corte anterior');

  const can = await cancelar(o.orderId);
  assert.equal(can.credit_note, null, 'D28: con un pago aplicado decide cobranza (por decidir, AUD-59)');
  const x = await leer();
  const {corte} = await cuadra(x, 'cancelada hoy');
  // R-194: su venta sale del periodo anterior; la cuenta (saldo por cobrar) en aquel corte la sigue teniendo.
  assert.equal(x.ingresoAnterior, base.ingresoAnterior, 'fuera de la venta del periodo anterior');
  assert.equal(x.saldoCorte, await mas(base.saldoCorte, o.saldoCorte), 'el saldo por cobrar de aquel corte la cuenta (es la cuenta)');
  // AUD-67: tampoco cuenta en el numerador del DSO de aquel corte: el comparador queda como si no existiera.
  assert.equal(x.previo, base.previo, 'el comparador no sube');
  assert.equal(x.dso, base.dso, 'el DSO de hoy tampoco cambia (por decidir: fuera, AUD-59)');
  // Control: antes de AUD-67 el numerador del corte la contaba y el comparador subía (si la diferencia se ve con un decimal).
  const inflado = await uno('SELECT round(($1::numeric-$2::numeric+$3::numeric)/$4::numeric*$5::int,1)::text AS v,$3::numeric/$4::numeric*$5::int>=0.1 AS visible',
    [corte.saldo, corte.fuera, o.saldoCorte, x.ingresoAnterior, x.dias]);
  if (inflado.visible) assert.ok(Number(inflado.v) > Number(x.previo), `antes de AUD-67 el comparador habría sido ${inflado.v} (no ${x.previo})`);

  // AUD-69: cobranza decide «se cobra»: el saldo vuelve al DSO desde hoy; el corte anterior (antes de la decisión) no cambia. AUD-71:
  // lo decidido (su saldo) es venta de hoy: entra al denominador junto con el saldo al numerador; la venta del periodo anterior no
  // cambia.
  const dec = ok(await http.post(S.finanzas, `/api/v1/finanzas/cargos/${o.cargo.id}/decision`, {decision: 'se_cobra', reason: 'Prueba AUD-67: se cobra · SINTÉTICO',
    expected_account_revision: (await cuentaDe(o.cliente.id)).revision}), 201);
  const y = await leer();
  await cuadra(y, 'se cobra');
  assert.equal(y.previo, base.previo, 'el corte anterior no cambia: la decisión es de hoy');
  assert.equal(y.porDecidir, base.porDecidir, 'ya no está por decidir');
  assert.deepEqual([y.ingresoHoy, y.ingresoAnterior], [await mas(x.ingresoHoy, o.saldoCorte), x.ingresoAnterior], 'lo decidido es venta de hoy; el periodo anterior no cambia');
  const conSaldo = await uno('SELECT round(($1::numeric+$2::numeric)/$3::numeric*$4::int,1)::text AS v', [await menos(y.saldoHoy, y.porDecidir), '0', y.ingresoHoy, y.dias]);
  assert.equal(y.dso, conSaldo.v, 'el DSO de hoy cuenta su saldo y su venta');
  const juntos = await uno('SELECT round(($1::numeric-$2::numeric+$3::numeric)/($4::numeric+$3::numeric)*$5::int,1)::text AS v',
    [x.saldoHoy, x.porDecidir, o.saldoCorte, x.ingresoHoy, x.dias]);
  assert.equal(y.dso, juntos.v, 'saldo y venta entran juntos: (saldo − por decidir + su saldo) ÷ (ingreso + lo decidido)');

  // AUD-81: la decisión se revierte hoy: su saldo sale otra vez del numerador y la reversión resta lo decidido del ingreso de hoy.
  ok(await http.post(S.finanzas, `/api/v1/finanzas/decisiones-cobranza/${dec.decision_id}/reversion`, {reason: 'Prueba AUD-81: se revierte · SINTÉTICO',
    expected_account_revision: (await cuentaDe(o.cliente.id)).revision}), 201);
  const z = await leer();
  await cuadra(z, 'revertida');
  assert.deepEqual([z.dso, z.previo, z.ingresoHoy, z.ingresoAnterior, z.porDecidir], [x.dso, x.previo, x.ingresoHoy, x.ingresoAnterior, x.porDecidir],
    'como cuando estaba por decidir');
  // Cierre: cobranza acredita el saldo (sin saldo por decidir para las pruebas siguientes).
  ok(await http.post(S.finanzas, `/api/v1/finanzas/cargos/${o.cargo.id}/decision`, {decision: 'se_acredita', reason: 'Cierre de la prueba AUD-67 · SINTÉTICO',
    expected_account_revision: (await cuentaDe(o.cliente.id)).revision}), 201);
});

test('AUD-67: la cancelada antes de producción con nota automática (D28) tampoco infla el comparador: en aquel corte su saldo era todo el cargo', async () => {
  const base = await leer();
  const o = await ordenDelPeriodoAnterior();
  const can = await cancelar(o.orderId);
  assert.equal(can.credit_note?.amount, o.cargo.importe, 'D28: nota automática por el total, hoy');
  const x = await leer();
  await cuadra(x, 'cancelada con nota automática');
  assert.deepEqual([x.ingresoAnterior, x.saldoCorte], [base.ingresoAnterior, await mas(base.saldoCorte, o.cargo.importe)], 'fuera de la venta; en la cuenta de aquel corte');
  assert.deepEqual([x.previo, x.dso, x.saldoHoy], [base.previo, base.dso, base.saldoHoy], 'ni el comparador ni el DSO de hoy cambian; hoy su saldo es cero');
});
