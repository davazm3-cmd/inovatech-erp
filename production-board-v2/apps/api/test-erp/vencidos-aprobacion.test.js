import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {owner, sesion, nuevaApp, cliente, capturarOrden, aprobarOrden, config} from './helpers.js';
import {SALDO, clinicaNueva, cargoDe, pagar, cancelar, seCobra, atrasar} from './vencidos-comun.js';

// AUD-72 (decisión de David del 2026-10-08): lo «por decidir» (orden cancelada antes de producción con saldo y sin decisión «se
// cobra», AUD-59 y AUD-69) no es deuda vencida mientras cobranza no decida: no bloquea aprobaciones con la política «Bloquear
// aprobación con saldo vencido» (finanzas.credito.bloquear_con_vencido, 409 CLIENTE_CON_VENCIDO) ni cuenta en los cargos vencidos
// de la cotización de aprobación (`overdue_charges`), como en AUD-68. Cualquier otro cargo vencido sigue bloqueando; con «se
// cobra», el cargo vuelve a contar desde ese instante.
// Sobre PostgreSQL real con los comandos reales (configuración, alta de clínica, captura, aprobación, pago de Finanzas, nota de
// cargo, cancelación y decisión de cobranza). Cada prueba usa una clínica nueva (vencidos-comun.js), sin cargos ni pagos de otras
// pruebas; los cargos se llevan 100 días atrás (vencen hace 70) con SQL de dueño en la base del arnés. La política se enciende con
// el comando real y se restituye al terminar. Pacientes y textos «· SINTÉTICO». El oráculo es una consulta independiente a la base.
let app, http, politica;
const S = {};
const lab = config.labId;
const tz = config.laboratoryTimezone;
const AJUSTE = '/api/v1/configuracion/ajustes/finanzas.credito';
before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  for (const u of ['admin', 'finanzas', 'recepcion', 'coordinador']) S[u] = await sesion(u);
  politica = ok(await http.get(S.admin, AJUSTE)).payload;
  assert.ok(politica, 'la semilla configura finanzas.credito');
});
after(async () => {
  try {
    await credito(politica, 'Prueba AUD-72: se restituye la política de crédito · SINTÉTICO');
  } finally {await app.close(); await owner.end();}
});

function ok(r, status = 200) {assert.equal(r.status, status, JSON.stringify(r.body)); return r.body;}
const uno = async (sql, args = []) => (await owner.query(sql, args)).rows[0];
async function credito(payload, reason) {
  const cur = ok(await http.get(S.admin, AJUSTE));
  return ok(await http.post(S.admin, AJUSTE, {expected_revision: cur.revision, payload, reason}));
}
const cotizacion = async orderId => ok(await http.get(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/cotizacion`));
// Intento de aprobación con el comando real (Coordinación), con la fecha compromiso sugerida.
async function aprobar(orderId) {
  const d = ok(await http.get(S.coordinador, `/api/v1/tablero/ordenes/${orderId}`));
  const q = await cotizacion(orderId);
  return http.post(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/aprobacion`, {expected_revision: d.revision, priority: 'normal',
    committed_due_date: q.suggested_committed_due_date});
}
// Oráculo independiente: cargos del cliente con saldo y vencimiento anterior a hoy, separados en por decidir (orden cancelada sin
// unidades de producción y sin decisión «se cobra») y los demás (los vencidos de la política).
async function oraculo(customerId) {
  return uno(`SELECT count(*) FILTER (WHERE NOT pd)::int AS vencidos,count(*) FILTER (WHERE pd)::int AS por_decidir FROM (
      SELECT coalesce(oa.cancelled_at IS NOT NULL AND NOT EXISTS(SELECT 1 FROM production_units pu WHERE pu.laboratory_id=oa.laboratory_id AND pu.order_id=oa.order_id)
          AND NOT EXISTS(SELECT 1 FROM collection_decisions d WHERE d.laboratory_id=ch.laboratory_id AND d.charge_id=ch.id AND d.decision='se_cobra'),false) AS pd
        FROM charges ch LEFT JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(ch.laboratory_id,ch.order_id)
        WHERE ch.laboratory_id=$1 AND ch.customer_id=$2 AND ch.due_date<(clock_timestamp() AT TIME ZONE $3)::date AND ${SALDO}>0) t`, [lab, customerId, tz]);
}

test('AUD-72: lo por decidir no bloquea la aprobación ni cuenta en la cotización; un vencido normal sí; con «se cobra» vuelve a contar (AUD-69)', async () => {
  const cli = await clinicaNueva(http, S.recepcion, {etiqueta: 'AUD-72'});
  await credito({...politica, bloquear_con_vencido: true}, 'Prueba AUD-72: bloquear la aprobación con saldo vencido · SINTÉTICO');

  // A: aprobada (no llega a producción) con un pago de Finanzas aplicado; su cargo vence hace 70 días: un vencido normal.
  const a = await capturarOrden(http, S.recepcion, {customerCode: cli.code, patient: 'Paciente AUD-72 A · SINTÉTICO'});
  await aprobarOrden(http, S.coordinador, a.orderId);
  const cargoA = await cargoDe(a.orderId);
  await pagar(http, S.finanzas, cli.id, cargoA.id, '100.00');
  await atrasar(cargoA.id);

  // B espera aprobación. Control positivo: con el vencido normal, la cotización lo cuenta y la política bloquea.
  const b = await capturarOrden(http, S.recepcion, {customerCode: cli.code, patient: 'Paciente AUD-72 B · SINTÉTICO'});
  assert.deepEqual(await oraculo(cli.id), {vencidos: 1, por_decidir: 0});
  let q = await cotizacion(b.orderId);
  assert.deepEqual([q.customer.overdue_charges, q.credit_policy.bloquear_con_vencido], [1, true], 'la cotización cuenta el vencido normal');
  let r = await aprobar(b.orderId);
  assert.deepEqual([r.status, r.body.code], [409, 'CLIENTE_CON_VENCIDO'], JSON.stringify(r.body));

  // A se cancela antes de producción con el pago aplicado: D28 no pone la nota y su saldo queda por decidir. Ya no es deuda vencida:
  // la cotización no lo cuenta y la política no bloquea la aprobación de B (AUD-72).
  const can = await cancelar(http, S.admin, a.orderId, 'Prueba AUD-72: cancelada con un pago aplicado · SINTÉTICO');
  assert.equal(can.credit_note, null, 'con un pago aplicado decide cobranza');
  assert.deepEqual(await oraculo(cli.id), {vencidos: 0, por_decidir: 1});
  q = await cotizacion(b.orderId);
  assert.equal(q.customer.overdue_charges, 0, 'lo por decidir no cuenta como vencido en la cotización');
  r = await aprobar(b.orderId);
  assert.equal(r.status, 200, `lo por decidir no bloquea: ${JSON.stringify(r.body)}`);
  const cargoB = await cargoDe(b.orderId);
  assert.equal(r.body.charge_folio, cargoB.folio);

  // Caso negativo: con un vencido normal además de lo por decidir, sigue bloqueado. B vence hace 70 días; C espera aprobación.
  await atrasar(cargoB.id);
  const c = await capturarOrden(http, S.recepcion, {customerCode: cli.code, patient: 'Paciente AUD-72 C · SINTÉTICO'});
  assert.deepEqual(await oraculo(cli.id), {vencidos: 1, por_decidir: 1});
  assert.equal((await cotizacion(c.orderId)).customer.overdue_charges, 1, 'cuenta B y no A');
  r = await aprobar(c.orderId);
  assert.deepEqual([r.status, r.body.code], [409, 'CLIENTE_CON_VENCIDO'], 'un vencido normal sigue bloqueando');

  // B se liquida con un pago de Finanzas: el único vencido vuelve a ser lo por decidir, que no cuenta.
  await pagar(http, S.finanzas, cli.id, cargoB.id, cargoB.importe);
  assert.deepEqual(await oraculo(cli.id), {vencidos: 0, por_decidir: 1});
  assert.equal((await cotizacion(c.orderId)).customer.overdue_charges, 0);

  // AUD-69: cobranza decide «se cobra» sobre A. Desde ese instante es un vencido más: la cotización lo cuenta y la política bloquea.
  await seCobra(http, S.finanzas, cli.id, cargoA.id, 'Prueba AUD-72: se cobra · SINTÉTICO');
  assert.deepEqual(await oraculo(cli.id), {vencidos: 1, por_decidir: 0});
  assert.equal((await cotizacion(c.orderId)).customer.overdue_charges, 1, 'con «se cobra» vuelve a contar');
  r = await aprobar(c.orderId);
  assert.deepEqual([r.status, r.body.code], [409, 'CLIENTE_CON_VENCIDO'], 'y vuelve a bloquear');

  // Control de la política: apagada, el mismo vencido ya no impide aprobar (el bloqueo es de «Bloquear con vencido»).
  await credito({...politica, bloquear_con_vencido: false}, 'Prueba AUD-72: política apagada · SINTÉTICO');
  q = await cotizacion(c.orderId);
  assert.deepEqual([q.customer.overdue_charges, q.credit_policy.bloquear_con_vencido], [1, false], 'la cotización sigue informando el vencido');
  r = await aprobar(c.orderId);
  assert.equal(r.status, 200, JSON.stringify(r.body));
});

test('AUD-72: una nota de cargo vencida (sin orden) sigue bloqueando la aprobación y contando en la cotización', async () => {
  const cli = await clinicaNueva(http, S.recepcion, {etiqueta: 'AUD-72 nota de cargo'});
  await credito({...politica, bloquear_con_vencido: true}, 'Prueba AUD-72: bloquear la aprobación con saldo vencido · SINTÉTICO');
  // Nota de cargo de Finanzas (comando real), que vence hace 70 días: no es de una orden, nunca es por decidir.
  const cta = ok(await http.get(S.finanzas, `/api/v1/finanzas/cuentas/${cli.id}`));
  const nota = ok(await http.post(S.finanzas, '/api/v1/finanzas/notas-cargo', {customer_id: cli.id, concept: 'Prueba AUD-72: nota de cargo · SINTÉTICO',
    amount: '350.00', expected_account_revision: cta.revision}), 201);
  const o = await capturarOrden(http, S.recepcion, {customerCode: cli.code, patient: 'Paciente AUD-72 nota de cargo · SINTÉTICO'});
  assert.equal((await cotizacion(o.orderId)).customer.overdue_charges, 0, 'control: sin vencer, no cuenta');
  await atrasar(nota.charge_id);
  assert.deepEqual(await oraculo(cli.id), {vencidos: 1, por_decidir: 0}, 'la nota de cargo no es por decidir');
  assert.equal((await cotizacion(o.orderId)).customer.overdue_charges, 1, 'la cotización la cuenta');
  const r = await aprobar(o.orderId);
  assert.deepEqual([r.status, r.body.code], [409, 'CLIENTE_CON_VENCIDO'], JSON.stringify(r.body));
});

test('AUD-72: la orden cancelada en producción con saldo vencido no es «por decidir»: sigue bloqueando la aprobación y contando en la cotización', async () => {
  const cli = await clinicaNueva(http, S.recepcion, {etiqueta: 'AUD-72 en producción'});
  await credito({...politica, bloquear_con_vencido: true}, 'Prueba AUD-72: bloquear la aprobación con saldo vencido · SINTÉTICO');
  // E: aprobada e incorporada a producción, con un pago de Finanzas aplicado; vence hace 70 días y se cancela en producción (D27):
  // Finanzas decide lo que acredita y, mientras, su saldo es un vencido como cualquier otro (AUD-37), no «por decidir» (AUD-59).
  const e = await capturarOrden(http, S.recepcion, {customerCode: cli.code, patient: 'Paciente AUD-72 en producción · SINTÉTICO'});
  await aprobarOrden(http, S.coordinador, e.orderId, {incorporar: true});
  const cargoE = await cargoDe(e.orderId);
  await pagar(http, S.finanzas, cli.id, cargoE.id, '100.00');
  await atrasar(cargoE.id);
  const o = await capturarOrden(http, S.recepcion, {customerCode: cli.code, patient: 'Paciente AUD-72 en producción F · SINTÉTICO'});
  assert.equal((await cancelar(http, S.admin, e.orderId, 'Prueba AUD-72: cancelada en producción · SINTÉTICO')).credit_note, null, 'en producción decide Finanzas');
  assert.deepEqual(await oraculo(cli.id), {vencidos: 1, por_decidir: 0}, 'la cancelada en producción no es por decidir');
  assert.equal((await cotizacion(o.orderId)).customer.overdue_charges, 1, 'la cotización la cuenta');
  const r = await aprobar(o.orderId);
  assert.deepEqual([r.status, r.body.code], [409, 'CLIENTE_CON_VENCIDO'], JSON.stringify(r.body));
});
