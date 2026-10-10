import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {owner, sesion, nuevaApp, cliente, capturarOrden, aprobarOrden, config} from './helpers.js';

// AUD-56 (decisión de David del 2026-10-07): en la vista previa interna del portal, «Estado de cuenta (resumen)» muestra la cuenta
// de la clínica, no el ingreso del laboratorio: «Cargos del mes» (los cargos que se le emitieron en el mes, sin restar notas ni
// excluir canceladas), «Notas de crédito del mes» aparte y el saldo; nunca un neto que pueda salir negativo. El estado de cuenta
// de Dentistas sale de la misma cuenta (mismas cifras); su facturación del año y la histórica siguen con el cálculo único de
// ingreso (AUD-25: sin las canceladas antes de producción). Sobre PostgreSQL real con los comandos reales; órdenes nuevas de la
// clínica de ejemplo CLN-007 con paciente «· SINTÉTICO». Su configuración del portal se fija con el comando real y se restituye al
// terminar. Para que una orden sea de otro mes se aprueba con el comando real y se lleva la fecha de su cargo a 40 días atrás
// con SQL de dueño en la base del arnés (como ingreso-neto-periodos.test.js); al terminar, su nota de crédito también.
let app, http;
const S = {};
const lab = config.labId;
const tz = config.laboratoryTimezone;
const CLIENTE = 'CLN-007';
let cli, det;
before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  for (const u of ['admin', 'recepcion', 'coordinador', 'direccion', 'finanzas']) S[u] = await sesion(u);
  cli = (await owner.query(`SELECT cu.id,cu.display_name AS nombre FROM customers cu JOIN customer_profiles cp ON (cp.laboratory_id,cp.customer_id)=(cu.laboratory_id,cu.id)
    WHERE cu.laboratory_id=$1 AND cp.code=$2`, [lab, CLIENTE])).rows[0];
  det = ok(await http.get(S.recepcion, `/api/v1/dentistas/clientes/${cli.id}`));
});
after(async () => {
  const actual = (await http.get(S.recepcion, `/api/v1/dentistas/clientes/${cli.id}`)).body.portal;
  await configurar(det.portal.visibilidad, actual.revision);
  await app.close(); await owner.end();
});

function ok(r, status = 200) {assert.equal(r.status, status, JSON.stringify(r.body)); return r.body;}
const uno = async (sql, args = []) => (await owner.query(sql, args)).rows[0];
const mas = async (...v) => (await uno('SELECT coalesce(sum(x::numeric),0)::numeric(14,2)::text AS s FROM unnest($1::text[]) x', [v])).s;
const hoy = async () => (await uno('SELECT (clock_timestamp() AT TIME ZONE $1)::date::text AS d', [tz])).d;
async function configurar(visibilidad, revision) {
  return ok(await http.post(S.recepcion, `/api/v1/dentistas/clientes/${cli.id}/portal/configuracion`, {expected_revision: revision, visibilidad,
    quien_crea: det.portal.quien_crea, quien_aprueba: det.portal.quien_aprueba, responsable_id: det.portal.responsable_id}));
}
// La cuenta que muestran el portal (vista previa, con economía) y el estado de cuenta de Dentistas.
const portal = async (who = S.direccion) => ok(await http.get(who, `/api/v1/dentistas/clientes/${cli.id}/portal`));
const estadoCuenta = async () => ok(await http.get(S.direccion, `/api/v1/dentistas/estado-cuenta/clientes/${cli.id}`)).resumen;
// Oráculo de la cuenta, independiente del código: cargos emitidos en el mes (fecha de emisión), notas de crédito registradas en
// el mes (fecha del laboratorio) y saldo (cargos − pagos aplicados − notas), todo del cliente.
const MES = "BETWEEN date_trunc('month',$3::date)::date AND $3::date";
async function oraculoCuenta() {
  return uno(`SELECT
      (SELECT coalesce(sum(ch.amount),0) FROM charges ch WHERE ch.laboratory_id=$1 AND ch.customer_id=$2 AND ch.issued_on ${MES})::numeric(14,2)::text AS cargos_mes,
      (SELECT coalesce(sum(x.amount),0) FROM charge_credits x JOIN charges ch ON (ch.laboratory_id,ch.id)=(x.laboratory_id,x.charge_id)
        WHERE x.laboratory_id=$1 AND ch.customer_id=$2 AND (x.created_at AT TIME ZONE $4)::date ${MES})::numeric(14,2)::text AS notas_credito_mes,
      (SELECT coalesce(sum(ch.amount-coalesce((SELECT sum(a.amount) FROM payment_applications a WHERE a.laboratory_id=ch.laboratory_id AND a.charge_id=ch.id),0)
        -coalesce((SELECT sum(x.amount) FROM charge_credits x WHERE x.laboratory_id=ch.laboratory_id AND x.charge_id=ch.id),0)),0)
        FROM charges ch WHERE ch.laboratory_id=$1 AND ch.customer_id=$2)::numeric(14,2)::text AS saldo`, [lab, cli.id, await hoy(), tz]);
}
// Ingreso neto del mes del cliente con el cálculo único (lo que mostraba «Cargos del mes» antes de AUD-56): cargos y notas del mes
// sin las órdenes canceladas antes de producción (sin unidades; AUD-25, AUD-37).
const VENTA = `(oa.cancelled_at IS NULL OR EXISTS(SELECT 1 FROM production_units pu WHERE pu.laboratory_id=ch.laboratory_id AND pu.order_id=ch.order_id))`;
async function ingresoDelMes() {
  return (await uno(`SELECT coalesce(sum(v),0)::numeric(14,2)::text AS v FROM (
      SELECT ch.amount AS v FROM charges ch LEFT JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(ch.laboratory_id,ch.order_id)
        WHERE ch.laboratory_id=$1 AND ch.customer_id=$2 AND ch.issued_on ${MES} AND ${VENTA}
      UNION ALL SELECT -x.amount FROM charge_credits x JOIN charges ch ON (ch.laboratory_id,ch.id)=(x.laboratory_id,x.charge_id)
        LEFT JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(ch.laboratory_id,ch.order_id)
        WHERE x.laboratory_id=$1 AND ch.customer_id=$2 AND (x.created_at AT TIME ZONE $4)::date ${MES} AND ${VENTA}) t`, [lab, cli.id, await hoy(), tz])).v;
}
const cuenta = c => ({cargos_mes: c.cargos_mes, notas_credito_mes: c.notas_credito_mes, saldo: c.saldo});
// Las dos vistas dan la cuenta del oráculo; nunca un importe negativo.
async function cuadra(que) {
  const p = (await portal()).cuenta, e = await estadoCuenta(), o = await oraculoCuenta();
  assert.deepEqual(cuenta(p), o, `${que}: el portal muestra la cuenta del cliente`);
  assert.deepEqual(cuenta(e), o, `${que}: el estado de cuenta de Dentistas, la misma cuenta`);
  for (const v of Object.values(o)) assert.ok(Number(v) >= 0, `${que}: ningún importe negativo (${JSON.stringify(o)})`);
  return {p, e};
}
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
// Lleva el registro de una nota de crédito a un instante (`local`, 'AAAA-MM-DD HH:MI' en hora del laboratorio), con la misma
// suspensión de disparadores que cargoAlDia (la nota es inmutable para la aplicación).
async function alInstante(noteId, local) {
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
const cargoDe = orderId => uno("SELECT id,amount::text AS importe FROM charges WHERE laboratory_id=$1 AND order_id=$2 AND kind='orden'", [lab, orderId]);

test('AUD-56: el portal y el estado de cuenta muestran los cargos del mes (con la cancelada), las notas del mes aparte y el saldo; la facturación sigue sin la cancelada', async () => {
  await configurar(['ordenes', 'estado_cuenta', 'historial'], det.portal.revision);
  const anticipos = ok(await http.get(S.finanzas, `/api/v1/finanzas/cuentas/${cli.id}`)).anticipos;
  assert.equal(Number(anticipos), 0, `${CLIENTE} sin anticipos: el cargo nace sin pagos aplicados y la cancelación pone la nota de D28`);
  const base = await cuadra('al empezar');

  // A: aprobada hoy. Su cargo es del mes: suma a los cargos del mes y al saldo; también a la facturación del año (ingreso).
  const a = await capturarOrden(http, S.recepcion, {customerCode: CLIENTE, patient: 'Paciente AUD-56 cancelada · SINTÉTICO'});
  await aprobarOrden(http, S.coordinador, a.orderId);
  const cargoA = await cargoDe(a.orderId);
  let x = await cuadra('aprobada');
  assert.equal(x.p.cargos_mes, await mas(base.p.cargos_mes, cargoA.importe), 'su cargo es del mes');
  assert.equal(x.e.facturado_anio, await mas(base.e.facturado_anio, cargoA.importe), 'control: vigente, cuenta en la facturación');

  // Cancelada antes de producción, sin pagos: D28 deja su saldo en cero con una nota automática. La cuenta conserva el cargo del
  // mes (sin excluir canceladas) y muestra la nota aparte; el saldo vuelve. La facturación (ingreso) ya no la cuenta.
  const d = ok(await http.get(S.admin, `/api/v1/tablero/ordenes/${a.orderId}`));
  const can = ok(await http.post(S.admin, `/api/v1/tablero/ordenes/${a.orderId}/cancelacion`, {expected_revision: d.revision,
    reason: 'Prueba AUD-56: cancelada antes de producción · SINTÉTICO'}));
  assert.equal(can.credit_note?.amount, cargoA.importe, 'D28: nota automática por el total');
  const ingresoAntes = await ingresoDelMes();
  x = await cuadra('cancelada');
  assert.deepEqual(cuenta(x.p), {cargos_mes: await mas(base.p.cargos_mes, cargoA.importe), notas_credito_mes: await mas(base.p.notas_credito_mes, cargoA.importe),
    saldo: base.p.saldo}, 'cargos del mes con la cancelada, su nota aparte y el saldo sin ella');
  assert.equal(x.e.facturado_anio, base.e.facturado_anio, 'la facturación del año sigue con el cálculo de ingreso: sin la cancelada (AUD-25)');
  assert.ok(x.e.canceladas_anio.ordenes >= 1, 'la facturación la informa aparte, entre las canceladas antes de producción');

  // B: una orden de otro mes con una nota de crédito de hoy que deja NEGATIVO el ingreso del mes del cliente (el cálculo que
  // mostraba antes «Cargos del mes»). La cuenta no la resta de los cargos: la muestra en las notas del mes, sin ningún neto.
  const b = await capturarOrden(http, S.recepcion, {customerCode: CLIENTE, quantity: '4', patient: 'Paciente AUD-56 otro mes · SINTÉTICO'});
  await aprobarOrden(http, S.coordinador, b.orderId);
  const cargoB = await cargoDe(b.orderId);
  const otroMes = (await uno('SELECT ($1::date-40)::text AS d', [await hoy()])).d;
  await cargoAlDia(b.orderId, otroMes);
  assert.equal(await ingresoDelMes(), ingresoAntes, 'el cargo de B no es del mes');
  const nota = await uno(`SELECT (greatest($1::numeric,0)+100)::numeric(14,2)::text AS n,(greatest($1::numeric,0)+100)<=$2::numeric AS cabe,
    ($1::numeric-greatest($1::numeric,0)-100)::numeric(14,2)::text AS ingreso`, [ingresoAntes, cargoB.importe]);
  assert.ok(nota.cabe, `la nota (${nota.n}) cabe en el saldo de B (${cargoB.importe})`);
  const cta = ok(await http.get(S.finanzas, `/api/v1/finanzas/cuentas/${cli.id}`));
  const nc = ok(await http.post(S.finanzas, '/api/v1/finanzas/notas-credito', {charge_id: cargoB.id, amount: nota.n,
    reason: 'Prueba AUD-56: nota del mes sobre un cargo de otro mes · SINTÉTICO', expected_account_revision: cta.revision}), 201);
  try {
    const ingreso = await ingresoDelMes();
    assert.ok(ingreso === nota.ingreso && Number(ingreso) < 0, `el ingreso del mes del cliente queda negativo (${ingreso})`);
    const y = await cuadra('nota del mes sobre un cargo de otro mes');
    assert.deepEqual(cuenta(y.p), {cargos_mes: x.p.cargos_mes, notas_credito_mes: await mas(x.p.notas_credito_mes, nota.n),
      saldo: await mas(x.p.saldo, cargoB.importe, `-${nota.n}`)}, 'cargos del mes sin cambio, la nota aparte y el saldo con B menos su nota');
    assert.ok(!Object.keys(y.p).some(k => /neto/.test(k)), 'la cuenta no trae ningún neto del mes');
    assert.ok(Number(y.p.cargos_mes) >= 0 && Number(y.p.notas_credito_mes) > 0, 'dos importes positivos, por separado');
  } finally {
    // La nota se lleva al mes de su cargo: el ingreso de este mes y de los últimos 30 días de CLN-007 queda como estaba para las
    // pruebas que siguen (inteligencia-ingreso-neto.test.js espera la clínica sin ingreso en el periodo).
    await alInstante(nc.credit_id, `${otroMes} 12:00`);
  }
});

test('AUD-56: sin «Estado de cuenta» en el portal o sin permiso de economía, ni cargos ni notas del mes salen del servidor', async () => {
  const actual = ok(await http.get(S.recepcion, `/api/v1/dentistas/clientes/${cli.id}`)).portal;
  await configurar(['ordenes', 'estado_cuenta', 'historial'], actual.revision);
  // Recepción no tiene economía: la vista previa no trae la cuenta (control negativo de permiso).
  const sinEco = await portal(S.recepcion);
  assert.deepEqual([sinEco.ve.estado_cuenta, sinEco.cuenta_visible, sinEco.cuenta], [true, false, null]);
  assert.equal((await http.get(S.recepcion, `/api/v1/dentistas/estado-cuenta/clientes/${cli.id}`)).status, 403, 'el estado de cuenta de Dentistas exige economía');
  // Con economía, la cuenta sí sale (control positivo).
  const con = await portal();
  assert.ok(con.cuenta_visible && 'cargos_mes' in con.cuenta && 'notas_credito_mes' in con.cuenta);
  // La clínica sin «Estado de cuenta»: nada de la cuenta, tampoco a quien tiene economía (control negativo de visibilidad).
  const r = await configurar(['ordenes', 'historial'], ok(await http.get(S.recepcion, `/api/v1/dentistas/clientes/${cli.id}`)).portal.revision);
  assert.ok(r.revision);
  const sinVista = await portal();
  assert.deepEqual([sinVista.ve.estado_cuenta, sinVista.cuenta_visible, sinVista.cuenta], [false, false, null]);
});
