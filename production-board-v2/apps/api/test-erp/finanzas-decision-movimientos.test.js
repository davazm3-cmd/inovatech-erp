import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner, sesion, nuevaApp, cliente, capturarOrden, aprobarOrden, config} from './helpers.js';

// AUD-84 (decisión de David del 2026-10-08): «"Revertir decisión" solo si después de la decisión no hay pagos ni notas de crédito
// sobre ese cargo (el saldo sigue igual al decidido). Si ya los hay: el botón se ve deshabilitado con "Ya tiene pagos o notas después
// de la decisión; corrígelos primero" y el servidor responde 409. Así la reversión nunca borra venta cobrada».
// AUD-94 (misma fecha): «"Distribuir automáticamente" no propone importes para cargos por decidir. Esos cargos siguen en la lista,
// marcados "por decidir", y Finanzas puede aplicarles a mano. Tras "se cobra" entran a la propuesta normal por vencimiento»: aquí, el
// dato del servidor con que la propuesta los distingue (`por_decidir` de /finanzas/cuentas/:id) y la aplicación manual; la propuesta
// misma, en tests/dinero-distribuir.test.mjs y en el navegador (tests/erp-pagos-por-decidir.e2e.mjs).
// Sobre PostgreSQL real con los comandos reales (aprobación, pago de Finanzas, cancelación, decisión, pagos, reversos, notas y
// reversión); órdenes nuevas de la clínica de ejemplo CLN-008 con paciente «· SINTÉTICO». Lo que esos movimientos mueven en la venta
// (AUD-83) está en ingreso-se-cobra-posterior.test.js. Cada cargo termina sin saldo y con venta neta cero, y se archiva (todo lo suyo
// 400 días atrás) para no quedar en las ventanas de las pruebas que siguen.
let app, http;
const S = {};
const lab = config.labId;
const tz = config.laboratoryTimezone;
const CLIENTE = 'CLN-008';
const TEXTO = 'Ya tiene pagos o notas después de la decisión; corrígelos primero';
before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  for (const u of ['admin', 'finanzas', 'recepcion', 'coordinador']) S[u] = await sesion(u);
});
after(async () => {await app.close(); await owner.end();});

const ok = (r, status = 200) => {assert.equal(r.status, status, JSON.stringify(r.body)); return r.body;};
const uno = async (sql, args = []) => (await owner.query(sql, args)).rows[0];
const hoy = async () => (await uno('SELECT (clock_timestamp() AT TIME ZONE $1)::date::text AS d', [tz])).d;
const cuentaDe = async id => ok(await http.get(S.finanzas, `/api/v1/finanzas/cuentas/${id}`));
const decidir = async (o, decision) => ok(await http.post(S.finanzas, `/api/v1/finanzas/cargos/${o.cargo.id}/decision`, {decision,
  reason: `Prueba AUD-84: ${decision} · SINTÉTICO`, expected_account_revision: (await cuentaDe(o.cliente.id)).revision}), 201);
const revertir = async (o, decisionId) => http.post(S.finanzas, `/api/v1/finanzas/decisiones-cobranza/${decisionId}/reversion`,
  {reason: 'Prueba AUD-84: la decisión fue equivocada · SINTÉTICO', expected_account_revision: (await cuentaDe(o.cliente.id)).revision});
const saldoDe = async chargeId => (await uno(`SELECT (ch.amount-coalesce((SELECT sum(a.amount) FROM payment_applications a WHERE a.laboratory_id=ch.laboratory_id AND a.charge_id=ch.id),0)
  -coalesce((SELECT sum(x.amount) FROM charge_credits x WHERE x.laboratory_id=ch.laboratory_id AND x.charge_id=ch.id),0))::numeric(14,2)::text AS s
  FROM charges ch WHERE ch.laboratory_id=$1 AND ch.id=$2`, [lab, chargeId])).s;
const contexto = async () => ok(await http.get(S.finanzas, '/api/v1/finanzas/contadores')).contextos_pago[0].context_id;
async function pagar(o, monto, aplicar = monto) {
  return ok(await http.post(S.finanzas, '/api/v1/finanzas/pagos', {context_id: await contexto(), customer_id: o.cliente.id, amount: monto, method: 'efectivo',
    received_on: await hoy(), expected_account_revision: (await cuentaDe(o.cliente.id)).revision,
    applications: aplicar ? [{charge_id: o.cargo.id, amount: aplicar}] : []}), 201);
}
const reversar = async (o, paymentId) => ok(await http.post(S.finanzas, `/api/v1/finanzas/pagos/${paymentId}/reverso`, {
  reason: 'Prueba AUD-84: reverso · SINTÉTICO', expected_account_revision: (await cuentaDe(o.cliente.id)).revision}));
const nota = async (o, monto) => ok(await http.post(S.finanzas, '/api/v1/finanzas/notas-credito', {charge_id: o.cargo.id, amount: monto,
  reason: 'Prueba AUD-84: nota de crédito · SINTÉTICO', expected_account_revision: (await cuentaDe(o.cliente.id)).revision}), 201);

// Lo que dicen de la decisión las tres lecturas que llevan «Revertir decisión»: Aging (lista «se cobra» y cargos del cliente),
// Cuentas por cobrar (cargos, filtro «todos») y la cuenta del cliente (cargos abiertos).
async function vistas(o) {
  const a = ok(await http.get(S.finanzas, '/api/v1/finanzas/aging'));
  const linea = ok(await http.get(S.finanzas, `/api/v1/finanzas/cargos?estado=todos&customer_id=${o.cliente.id}`)).items.find(x => x.id === o.cargo.id);
  const abierto = (await cuentaDe(o.cliente.id)).cargos_abiertos.find(x => x.id === o.cargo.id) ?? null;
  return {seCobra: a.se_cobra.items.find(x => x.id === o.cargo.id) ?? null, agingCargo: a.clientes.flatMap(c => c.cargos).find(x => x.id === o.cargo.id) ?? null, linea, abierto};
}
const revertibleEn = v => [v.seCobra?.revertible, v.agingCargo?.revertible, v.linea?.revertible, v.abierto?.revertible];

// Orden de CLN-008 aprobada sin producción, con un pago de Finanzas de 100.00 aplicado ANTES de cancelarla y decidir, y cancelada:
// por decidir. Con `seCobra`, cobranza decide cobrar su saldo.
async function ordenDecidida({seCobra = true} = {}) {
  const cli = await uno(`SELECT cu.id,cu.display_name AS nombre FROM customers cu JOIN customer_profiles cp ON (cp.laboratory_id,cp.customer_id)=(cu.laboratory_id,cu.id)
    WHERE cu.laboratory_id=$1 AND cp.code=$2`, [lab, CLIENTE]);
  const {orderId} = await capturarOrden(http, S.recepcion, {customerCode: CLIENTE, patient: 'Paciente AUD-84 · SINTÉTICO'});
  await aprobarOrden(http, S.coordinador, orderId);
  const cargo = await uno(`SELECT ch.id,ch.folio,ch.amount::text AS importe,oa.folio AS orden FROM charges ch
    JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(ch.laboratory_id,ch.order_id) WHERE ch.laboratory_id=$1 AND ch.order_id=$2 AND ch.kind='orden'`, [lab, orderId]);
  const o = {orderId, cliente: cli, cargo};
  o.pagoPrevio = (await pagar(o, '100.00')).payment_id;
  const d = ok(await http.get(S.admin, `/api/v1/tablero/ordenes/${orderId}`));
  ok(await http.post(S.admin, `/api/v1/tablero/ordenes/${orderId}/cancelacion`, {expected_revision: d.revision, reason: 'Prueba AUD-84 · SINTÉTICO'}));
  o.saldo = await saldoDe(cargo.id);
  o.decision = seCobra ? await decidir(o, 'se_cobra') : null;
  return o;
}
// La reversión rechazada no escribió nada: ni reversión, ni bitácora, ni revisión nueva de la cuenta; la decisión sigue vigente.
async function rechazada(o, r, revisionAntes) {
  assert.deepEqual([r.status, r.body.code], [409, 'MOVIMIENTOS_POSTERIORES'], JSON.stringify(r.body));
  assert.ok(r.body.message.includes(TEXTO) && r.body.message.includes(o.cargo.folio), r.body.message);
  assert.equal((await uno('SELECT count(*)::int AS n FROM collection_decision_reversals WHERE laboratory_id=$1 AND decision_id=$2', [lab, o.decision.decision_id])).n, 0);
  assert.equal((await uno(`SELECT count(*)::int AS n FROM audit_entries WHERE laboratory_id=$1 AND entity='cargo' AND entity_id=$2 AND action='decision_cobranza_revertida'`,
    [lab, o.cargo.id])).n, 0);
  assert.equal((await cuentaDe(o.cliente.id)).revision, revisionAntes, 'la cuenta no avanzó');
}
// Cierre con venta neta cero: se reversan los pagos que sigan aplicados al cargo (el anterior a la decisión suma lo suyo; uno
// posterior no suma, AUD-83) y una nota de crédito por todo el saldo resta lo mismo que quedó como venta (lo decidido + lo reversado
// de antes). Después, el archivo.
async function cerrar(o) {
  const vivos = (await owner.query(`SELECT DISTINCT p.id FROM payments p JOIN payment_applications a ON (a.laboratory_id,a.payment_id)=(p.laboratory_id,p.id)
    WHERE p.laboratory_id=$1 AND a.charge_id=$2 AND p.reversed_at IS NULL`, [lab, o.cargo.id])).rows;
  for (const p of vivos) await reversar(o, p.id);
  const s = await saldoDe(o.cargo.id);
  if (Number(s) > 0) await nota(o, s);
  const c = await owner.connect();
  try {
    await c.query('BEGIN');
    await c.query('SET LOCAL session_replication_role = replica');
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
    await c.query('COMMIT');
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally {c.release();}
}

test('AUD-84: sin movimientos después de la decisión se revierte (el pago anterior a la decisión no cuenta); con un pago aplicado después, 409 y las vistas lo dicen', async () => {
  // Positivo: el pago de 100.00 es anterior a la decisión; nada después. Las tres vistas dicen que se puede revertir y se revierte.
  const a = await ordenDecidida();
  assert.deepEqual(revertibleEn(await vistas(a)), [true, true, true, true], 'revertible en Aging, Cuentas por cobrar y la cuenta');
  ok(await revertir(a, a.decision.decision_id), 201);
  await decidir(a, 'se_acredita');

  // Negativo: un pago aplicado después de la decisión (parcial, 50.00).
  const o = await ordenDecidida();
  await pagar(o, '50.00');
  const v = await vistas(o);
  assert.deepEqual(revertibleEn(v), [false, false, false, false], 'ya no se revierte, en las tres vistas');
  assert.equal(v.seCobra.decision_id, o.decision.decision_id, 'sigue en la lista «se cobra» de Aging, con su decisión');
  const rev = (await cuentaDe(o.cliente.id)).revision;
  await rechazada(o, await revertir(o, o.decision.decision_id), rev);
  // La idempotencia del rechazo: la misma clave reproduce el 409 sin escribir.
  const key = randomUUID();
  const body = {reason: 'Prueba AUD-84: reintento · SINTÉTICO', expected_account_revision: rev};
  const r1 = await http.post(S.finanzas, `/api/v1/finanzas/decisiones-cobranza/${o.decision.decision_id}/reversion`, body, {key});
  const r2 = await http.post(S.finanzas, `/api/v1/finanzas/decisiones-cobranza/${o.decision.decision_id}/reversion`, body, {key});
  assert.deepEqual([r1.status, r1.body.code, r2.status, r2.body.code], [409, 'MOVIMIENTOS_POSTERIORES', 409, 'MOVIMIENTOS_POSTERIORES']);
  await rechazada(o, r2, rev);
  await cerrar(o);
});

test('AUD-84: un reverso de pago después de la decisión (del pago anterior o de uno posterior) también impide revertir', async () => {
  // Reverso del pago anterior a la decisión: la clínica vuelve a deber esos 100.00 (AUD-83 los suma a la venta).
  const o = await ordenDecidida();
  await reversar(o, o.pagoPrevio);
  assert.deepEqual(revertibleEn(await vistas(o)), [false, false, false, false]);
  await rechazada(o, await revertir(o, o.decision.decision_id), (await cuentaDe(o.cliente.id)).revision);
  await cerrar(o);

  // Un pago posterior aplicado y reversado: aunque el saldo volvió a ser el decidido, hubo movimientos después de la decisión.
  const p = await ordenDecidida();
  const pago = await pagar(p, '30.00');
  await reversar(p, pago.payment_id);
  assert.equal(await saldoDe(p.cargo.id), p.saldo, 'el saldo es otra vez el decidido');
  assert.deepEqual(revertibleEn(await vistas(p)), [false, false, false, false], 'pero hubo movimientos después de la decisión');
  await rechazada(p, await revertir(p, p.decision.decision_id), (await cuentaDe(p.cliente.id)).revision);
  await cerrar(p);
});

test('AUD-84: una nota de crédito parcial después de la decisión impide revertir; una decisión nueva (tras revertir la anterior) se mide desde su propio instante', async () => {
  const o = await ordenDecidida();
  await nota(o, '25.00');
  assert.deepEqual(revertibleEn(await vistas(o)), [false, false, false, false]);
  await rechazada(o, await revertir(o, o.decision.decision_id), (await cuentaDe(o.cliente.id)).revision);
  await cerrar(o);

  // Ronda 2: la «se cobra» se revierte sin movimientos, el pago anterior se reversa mientras está por decidir (antes de la nueva
  // decisión) y se decide cobrar otra vez: ese reverso es anterior a la nueva decisión, así que se puede revertir.
  const p = await ordenDecidida();
  ok(await revertir(p, p.decision.decision_id), 201);
  await reversar(p, p.pagoPrevio);
  p.decision = await decidir(p, 'se_cobra');
  assert.equal(p.decision.amount, (await uno('SELECT ($1::numeric+100)::numeric(14,2)::text AS s', [p.saldo])).s, 'la nueva decisión toma el saldo con el pago reversado');
  assert.deepEqual(revertibleEn(await vistas(p)), [true, true, true, true], 'los movimientos anteriores a la nueva decisión no la bloquean');
  ok(await revertir(p, p.decision.decision_id), 201);
  await decidir(p, 'se_acredita');
});

test('AUD-94: la cuenta del cliente marca el cargo por decidir (`por_decidir`) para la propuesta de «Distribuir automáticamente»; se le aplica a mano y, tras «se cobra», ya no está marcado', async () => {
  const o = await ordenDecidida({seCobra: false});
  let abierto = (await cuentaDe(o.cliente.id)).cargos_abiertos.find(x => x.id === o.cargo.id);
  assert.deepEqual([abierto?.por_decidir, abierto?.estado, abierto?.balance], [true, 'por_decidir', o.saldo], 'sigue en la lista de cargos abiertos, marcado por decidir');
  // Un cargo normal del mismo cliente no lleva la marca.
  // «Normal»: el cargo de una orden no cancelada (otras pruebas dejan por decidir cargos de órdenes canceladas del mismo cliente).
  const cancelados = new Set((await owner.query(`SELECT ch.id FROM charges ch JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(ch.laboratory_id,ch.order_id)
    WHERE ch.laboratory_id=$1 AND oa.cancelled_at IS NOT NULL`, [lab])).rows.map(x => x.id));
  const normal = (await cuentaDe(o.cliente.id)).cargos_abiertos.find(x => x.id !== o.cargo.id && Number(x.balance) > 0 && !cancelados.has(x.id));
  if (normal) assert.equal(normal.por_decidir, false, 'el cargo normal no está por decidir');
  // A mano sí se le aplica un pago (Finanzas lo decide): sigue por decidir (el saldo baja).
  await pagar(o, '20.00');
  abierto = (await cuentaDe(o.cliente.id)).cargos_abiertos.find(x => x.id === o.cargo.id);
  assert.deepEqual([abierto.por_decidir, abierto.balance], [true, (await uno('SELECT ($1::numeric-20)::numeric(14,2)::text AS s', [o.saldo])).s]);
  // Tras «se cobra», la cuenta ya no lo marca: entra a la propuesta normal por su vencimiento (orden de la lista: vencimiento).
  o.decision = await decidir(o, 'se_cobra');
  const cuenta = await cuentaDe(o.cliente.id);
  abierto = cuenta.cargos_abiertos.find(x => x.id === o.cargo.id);
  assert.deepEqual([abierto.por_decidir, abierto.estado === 'por_decidir', abierto.decision_id], [false, false, o.decision.decision_id]);
  const orden = cuenta.cargos_abiertos.map(x => x.due_date);
  assert.deepEqual(orden, [...orden].sort(), 'la lista va por vencimiento, el orden de la propuesta');
  // Cierre: sin movimientos después de la decisión se revierte y se acredita.
  ok(await revertir(o, o.decision.decision_id), 201);
  await decidir(o, 'se_acredita');
});
