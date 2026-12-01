import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner, sesion, nuevaApp, cliente, capturarOrden, aprobarOrden, config} from './helpers.js';
import {poolRuntime} from '../src/conexiones.js';

// AUD-69 (decisión de David del 2026-10-07): cobranza registra su decisión sobre el saldo de una orden cancelada «por decidir»
// (AUD-59: cancelada antes de producción con un pago aplicado por una persona; D28 no pone la nota), con motivo:
//  · «se cobra»: el saldo vuelve a los tramos (y a los vencidos y al DSO) desde ese día;
//  · «se acredita»: nota de crédito por el saldo, con el mecanismo de las notas;
//  · quién, cuándo y por qué quedan en la bitácora; la devolución de dinero sigue fuera (FIN-04).
// Comando POST /api/v1/finanzas/cargos/:id/decision (registrarDecisionCobranza): finanzas.cobranza, idempotente, con
// expected_account_revision. Sobre PostgreSQL real con los comandos reales (aprobación, pago de Finanzas, cancelación, reverso,
// decisión); órdenes nuevas de la clínica de ejemplo CLN-008 con paciente «· SINTÉTICO». Lo que mueve vencidos y DSO está en
// finanzas-vencidos-por-decidir.test.js e ingreso-dso-cortes.test.js. AUD-71 (2026-10-08): lo decidido «se cobra» es venta desde ese
// día (ingreso-se-cobra.test.js); por eso cada «se cobra» de estas pruebas se revierte al terminar (AUD-81,
// finanzas-decision-reversion.test.js) y el saldo se acredita: su venta queda en cero para las pruebas que siguen; la que tiene una
// nota de crédito posterior ya no se revierte (AUD-84): la nota resta su venta (AUD-83) y el cargo se archiva. AUD-74:
// finanzas-decision-acreditar.test.js.
let app, http, runtime;
const S = {};
const lab = config.labId;
const tz = config.laboratoryTimezone;
const CLIENTE = 'CLN-008';
before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  runtime = poolRuntime(config);
  for (const u of ['admin', 'finanzas', 'recepcion', 'coordinador', 'lectura']) S[u] = await sesion(u);
});
after(async () => {await app.close(); await runtime.end(); await owner.end();});

const ok = (r, status = 200) => {assert.equal(r.status, status, JSON.stringify(r.body)); return r.body;};
const uno = async (sql, args = []) => (await owner.query(sql, args)).rows[0];
const hoy = async () => (await uno('SELECT (clock_timestamp() AT TIME ZONE $1)::date::text AS d', [tz])).d;
const menos = async (a, b) => (await uno('SELECT ($1::numeric-$2::numeric)::numeric(14,2)::text AS s', [a, b])).s;
const cuentaDe = async id => ok(await http.get(S.finanzas, `/api/v1/finanzas/cuentas/${id}`));
const saldoDe = async chargeId => (await uno(`SELECT (ch.amount-coalesce((SELECT sum(a.amount) FROM payment_applications a WHERE a.laboratory_id=ch.laboratory_id AND a.charge_id=ch.id),0)
  -coalesce((SELECT sum(x.amount) FROM charge_credits x WHERE x.laboratory_id=ch.laboratory_id AND x.charge_id=ch.id),0))::numeric(14,2)::text AS s
  FROM charges ch WHERE ch.laboratory_id=$1 AND ch.id=$2`, [lab, chargeId])).s;
const decidir = (who, chargeId, body, opciones) => http.post(who, `/api/v1/finanzas/cargos/${chargeId}/decision`, body, opciones);
// Cierre (AUD-81): la «se cobra» vigente del cargo se revierte y el saldo que quede por decidir se acredita.
async function cerrar(o) {
  const vigente = await uno(`SELECT d.id FROM collection_decisions d WHERE d.laboratory_id=$1 AND d.charge_id=$2 AND d.decision='se_cobra'
    AND NOT EXISTS(SELECT 1 FROM collection_decision_reversals r WHERE r.laboratory_id=d.laboratory_id AND r.decision_id=d.id)`, [lab, o.cargo.id]);
  if (vigente) {
    ok(await http.post(S.finanzas, `/api/v1/finanzas/decisiones-cobranza/${vigente.id}/reversion`, {reason: 'Cierre de la prueba AUD-69 · SINTÉTICO',
      expected_account_revision: (await cuentaDe(o.cliente.id)).revision}), 201);
  }
  if (Number(await saldoDe(o.cargo.id)) > 0) {
    ok(await decidir(S.finanzas, o.cargo.id, {decision: 'se_acredita', reason: 'Cierre de la prueba AUD-69 · SINTÉTICO',
      expected_account_revision: (await cuentaDe(o.cliente.id)).revision}), 201);
  }
}
const enAging = async folio => {
  const a = ok(await http.get(S.finanzas, '/api/v1/finanzas/aging'));
  return {porDecidir: a.por_decidir.items.find(i => i.folio === folio) ?? null, cargo: a.clientes.flatMap(c => c.cargos).find(c => c.folio === folio) ?? null,
    puede: a.puede_decidir};
};

// Orden de CLN-008 aprobada (sin llegar a producción) con un pago de Finanzas aplicado a su cargo; con `cancelar`, cancelada antes
// de producción: D28 no pone la nota y su saldo queda «por decidir».
async function ordenConPago({cancelar = true, pago = '100.00', incorporar = false} = {}) {
  const cli = await uno(`SELECT cu.id,cu.display_name AS nombre FROM customers cu JOIN customer_profiles cp ON (cp.laboratory_id,cp.customer_id)=(cu.laboratory_id,cu.id)
    WHERE cu.laboratory_id=$1 AND cp.code=$2`, [lab, CLIENTE]);
  const {orderId} = await capturarOrden(http, S.recepcion, {customerCode: CLIENTE, patient: 'Paciente AUD-69 · SINTÉTICO'});
  await aprobarOrden(http, S.coordinador, orderId, {incorporar});
  const cargo = await uno(`SELECT ch.id,ch.folio,ch.amount::text AS importe,oa.folio AS orden FROM charges ch
    JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(ch.laboratory_id,ch.order_id) WHERE ch.laboratory_id=$1 AND ch.order_id=$2 AND ch.kind='orden'`, [lab, orderId]);
  const ctx = ok(await http.get(S.finanzas, '/api/v1/finanzas/contadores')).contextos_pago[0]?.context_id;
  assert.ok(ctx, 'Finanzas tiene la concesión de pago manual');
  const p = ok(await http.post(S.finanzas, '/api/v1/finanzas/pagos', {context_id: ctx, customer_id: cli.id, amount: pago, method: 'efectivo', received_on: await hoy(),
    expected_account_revision: (await cuentaDe(cli.id)).revision, applications: [{charge_id: cargo.id, amount: pago}]}), 201);
  if (cancelar) {
    const d = ok(await http.get(S.admin, `/api/v1/tablero/ordenes/${orderId}`));
    const can = ok(await http.post(S.admin, `/api/v1/tablero/ordenes/${orderId}/cancelacion`, {expected_revision: d.revision,
      reason: 'Prueba AUD-69: cancelada con un pago aplicado · SINTÉTICO'}));
    assert.equal(can.credit_note, null, 'D28: con un pago aplicado no hay nota automática; cobranza decide');
  }
  return {orderId, cliente: cli, cargo, pagoId: p.payment_id, saldo: await menos(cargo.importe, pago)};
}

test('AUD-69: permisos, datos y estado: solo finanzas.cobranza, con motivo, sobre un cargo por decidir y con la revisión vigente de la cuenta', async () => {
  const o = await ordenConPago();
  const base = {decision: 'se_cobra', reason: 'Prueba AUD-69: se cobra la cuota de cancelación · SINTÉTICO'};
  const rev = async () => (await cuentaDe(o.cliente.id)).revision;
  // Permisos: Dirección (lee Finanzas, sin cobranza) y Recepción reciben 403; nada cambia.
  assert.equal((await decidir(S.lectura, o.cargo.id, {...base, expected_account_revision: await rev()})).status, 403);
  assert.equal((await decidir(S.recepcion, o.cargo.id, {...base, expected_account_revision: await rev()})).status, 403);
  // El servidor dice quién puede decidir (solo presentación): Finanzas sí, Dirección no.
  assert.equal((await enAging(o.cargo.folio)).puede, true);
  assert.equal(ok(await http.get(S.lectura, '/api/v1/finanzas/aging')).puede_decidir, false);
  // Datos: motivo obligatorio (sin él, vacío o solo espacios), decisión conocida, sin campos extra.
  for (const body of [{decision: 'se_cobra'}, {...base, reason: ''}, {...base, reason: '   '}, {...base, decision: 'se_devuelve'}, {...base, monto: '1.00'},
    {...base, reason: 'x'.repeat(501)}]) {
    const r = await decidir(S.finanzas, o.cargo.id, {...body, expected_account_revision: await rev()});
    assert.equal(r.status, 400, JSON.stringify(body));
  }
  assert.equal((await decidir(S.finanzas, randomUUID(), {...base, expected_account_revision: await rev()})).status, 404, 'cargo inexistente');
  // Revisión de la cuenta: con una vieja, 409 SALDO_CAMBIO.
  const vieja = await decidir(S.finanzas, o.cargo.id, {...base, expected_account_revision: String(Number(await rev()) - 1)});
  assert.deepEqual([vieja.status, vieja.body.code], [409, 'SALDO_CAMBIO']);
  // Solo un cargo por decidir: el de una orden vigente, el de una cancelada en producción y una nota de cargo no lo están.
  const vigente = await ordenConPago({cancelar: false});
  let r = await decidir(S.finanzas, vigente.cargo.id, {...base, expected_account_revision: await rev()});
  assert.deepEqual([r.status, r.body.code], [409, 'NO_POR_DECIDIR'], 'orden vigente');
  const enProduccion = await ordenConPago({cancelar: false, incorporar: true});
  const d = ok(await http.get(S.admin, `/api/v1/tablero/ordenes/${enProduccion.orderId}`));
  ok(await http.post(S.admin, `/api/v1/tablero/ordenes/${enProduccion.orderId}/cancelacion`, {expected_revision: d.revision,
    reason: 'Prueba AUD-69: cancelada en producción · SINTÉTICO'}));
  r = await decidir(S.finanzas, enProduccion.cargo.id, {...base, expected_account_revision: await rev()});
  assert.deepEqual([r.status, r.body.code], [409, 'NO_POR_DECIDIR'], 'la cancelada en producción no es «por decidir» (AUD-59)');
  const nca = ok(await http.post(S.finanzas, '/api/v1/finanzas/notas-cargo', {customer_id: o.cliente.id, concept: 'Prueba AUD-69 · SINTÉTICO', amount: '50.00',
    expected_account_revision: await rev()}), 201);
  r = await decidir(S.finanzas, nca.charge_id, {...base, expected_account_revision: await rev()});
  assert.deepEqual([r.status, r.body.code], [409, 'NO_POR_DECIDIR'], 'nota de cargo');
  // Ningún rechazo dejó decisión ni nota: el cargo sigue por decidir con su saldo.
  assert.equal((await uno('SELECT count(*)::int AS n FROM collection_decisions WHERE laboratory_id=$1 AND charge_id=$2', [lab, o.cargo.id])).n, 0);
  assert.equal(await saldoDe(o.cargo.id), o.saldo);
  assert.ok((await enAging(o.cargo.folio)).porDecidir, 'sigue por decidir');
  // Cierre: cobranza lo acredita (deja el saldo en cero; no se queda por decidir para las pruebas siguientes).
  ok(await decidir(S.finanzas, o.cargo.id, {decision: 'se_acredita', reason: 'Cierre de la prueba AUD-69 · SINTÉTICO', expected_account_revision: await rev()}), 201);
});

test('AUD-69: «se cobra» saca el cargo de «por decidir» y lo devuelve a su tramo, sin nota ni cambio del cargo; la bitácora dice quién, cuándo y por qué', async () => {
  const o = await ordenConPago();
  let a = await enAging(o.cargo.folio);
  assert.deepEqual(a.porDecidir && [a.porDecidir.balance, a.cargo.tramo, a.cargo.por_decidir], [o.saldo, null, true], 'por decidir, sin tramo');
  const cuenta = await cuentaDe(o.cliente.id);
  const motivo = 'Prueba AUD-69: el cliente acepta pagar la cuota de cancelación · SINTÉTICO';
  const key = randomUUID();
  const r = ok(await decidir(S.finanzas, o.cargo.id, {decision: 'se_cobra', reason: motivo, expected_account_revision: cuenta.revision}, {key}), 201);
  assert.deepEqual({decision: r.decision, amount: r.amount, charge: r.charge_folio, order: r.order_folio, credit: r.credit_folio, balance: r.charge_balance},
    {decision: 'se_cobra', amount: o.saldo, charge: o.cargo.folio, order: o.cargo.orden, credit: null, balance: o.saldo});
  assert.equal(r.account_revision, String(Number(cuenta.revision) + 1), 'la cuenta avanza su revisión');
  // Idempotencia: la misma clave reproduce el acuse sin otra decisión; otra decisión sobre el mismo cargo ya no procede.
  const again = await decidir(S.finanzas, o.cargo.id, {decision: 'se_cobra', reason: motivo, expected_account_revision: cuenta.revision}, {key});
  assert.deepEqual([again.status, again.body.decision_id], [201, r.decision_id], 'reintento con la misma clave');
  const otra = await decidir(S.finanzas, o.cargo.id, {decision: 'se_acredita', reason: motivo, expected_account_revision: r.account_revision});
  assert.deepEqual([otra.status, otra.body.code], [409, 'NO_POR_DECIDIR'], 'ya decidido: no está por decidir');
  // Efecto: fuera de «por decidir», en su tramo por su vencimiento (que no cambia), sin nota de crédito y con el mismo saldo.
  a = await enAging(o.cargo.folio);
  assert.equal(a.porDecidir, null, 'ya no está por decidir');
  assert.deepEqual(a.cargo && [a.cargo.por_decidir, Number.isInteger(a.cargo.tramo), a.cargo.balance, a.cargo.cobro_decidido_el], [false, true, o.saldo, await hoy()]);
  assert.equal((await uno('SELECT count(*)::int AS n FROM charge_credits WHERE laboratory_id=$1 AND charge_id=$2', [lab, o.cargo.id])).n, 0, 'sin nota');
  assert.equal((await uno('SELECT due_date::text AS d FROM charges WHERE laboratory_id=$1 AND id=$2', [lab, o.cargo.id])).d,
    (await cuentaDe(o.cliente.id)).cargos_abiertos.find(c => c.id === o.cargo.id).due_date, 'el vencimiento del cargo no cambia');
  // La decisión y la bitácora: quién, cuándo y por qué.
  const dec = await uno(`SELECT decision,amount::text AS amount,reason,decided_by,credit_id,${'to_char(decided_at AT TIME ZONE \'UTC\',\'YYYY-MM-DD"T"HH24:MI:SS.US"Z"\')'} AS at
    FROM collection_decisions WHERE laboratory_id=$1 AND id=$2`, [lab, r.decision_id]);
  assert.deepEqual(dec, {decision: 'se_cobra', amount: o.saldo, reason: motivo, decided_by: S.finanzas.user, credit_id: null, at: r.decided_at});
  const bit = await uno("SELECT actor_id,module,entity,entity_id,data FROM audit_entries WHERE laboratory_id=$1 AND operation_id=$2 AND action='por_decidir_se_cobra'", [lab, key]);
  assert.deepEqual({actor: bit.actor_id, modulo: bit.module, entidad: bit.entity, id: bit.entity_id, motivo: bit.data.reason, monto: bit.data.amount, cuando: bit.data.decided_at,
    orden: bit.data.order}, {actor: S.finanzas.user, modulo: 'finanzas', entidad: 'cargo', id: o.cargo.id, motivo, monto: o.saldo, cuando: r.decided_at, orden: o.cargo.orden});
  await cerrar(o);
});

test('AUD-69: «se acredita» emite la nota de crédito por todo el saldo; la devolución del pago no se hace (FIN-04) y un reverso deja el saldo otra vez por decidir', async () => {
  const o = await ordenConPago();
  const cuenta = await cuentaDe(o.cliente.id);
  const motivo = 'Prueba AUD-69: se acredita el saldo de la cancelación · SINTÉTICO';
  const key = randomUUID();
  const r = ok(await decidir(S.finanzas, o.cargo.id, {decision: 'se_acredita', reason: motivo, expected_account_revision: cuenta.revision}, {key}), 201);
  assert.ok(/^NCR-\d+$/.test(r.credit_folio), `folio de nota de crédito: ${r.credit_folio}`);
  assert.deepEqual([r.decision, r.amount, r.charge_balance], ['se_acredita', o.saldo, '0.00']);
  // La nota: el mecanismo de las notas de crédito (charge_credits, su folio y su entrada de bitácora), por todo el saldo.
  const nota = await uno('SELECT amount::text AS amount,reason,created_by,operation_id FROM charge_credits WHERE laboratory_id=$1 AND id=$2', [lab, r.credit_id]);
  assert.deepEqual([nota.amount, nota.created_by, nota.operation_id], [o.saldo, S.finanzas.user, key]);
  assert.ok(nota.reason.includes(motivo), `el motivo de la nota nombra la decisión: ${nota.reason}`);
  const bit = (await owner.query('SELECT action,entity,data FROM audit_entries WHERE laboratory_id=$1 AND operation_id=$2 ORDER BY action', [lab, key])).rows;
  assert.deepEqual(bit.map(b => b.action), ['nota_credito_registrada', 'por_decidir_se_acredita']);
  assert.deepEqual([bit[1].data.reason, bit[1].data.credit_folio, bit[1].data.amount], [motivo, r.credit_folio, o.saldo]);
  // Idempotencia: el reintento no emite otra nota.
  assert.deepEqual((await decidir(S.finanzas, o.cargo.id, {decision: 'se_acredita', reason: motivo, expected_account_revision: cuenta.revision}, {key})).body.credit_id, r.credit_id);
  assert.equal((await uno('SELECT count(*)::int AS n FROM charge_credits WHERE laboratory_id=$1 AND charge_id=$2', [lab, o.cargo.id])).n, 1, 'una sola nota');
  // Sin saldo, ya no está por decidir; el pago de la persona sigue aplicado a la cancelada: devolverlo es FIN-04.
  assert.equal((await enAging(o.cargo.folio)).porDecidir, null);
  assert.equal(await saldoDe(o.cargo.id), '0.00');
  const pago = ok(await http.get(S.finanzas, `/api/v1/finanzas/pagos/${o.pagoId}`));
  assert.deepEqual([pago.status, pago.unapplied, pago.aplicaciones.map(x => x.charge_id)], ['aplicado', '0.00', [o.cargo.id]], 'el pago no se devuelve');
  // Un reverso del pago le devuelve saldo: vuelve a estar por decidir (AUD-59) y cobranza decide otra vez (aquí, «se cobra»).
  ok(await http.post(S.finanzas, `/api/v1/finanzas/pagos/${o.pagoId}/reverso`, {expected_account_revision: (await cuentaDe(o.cliente.id)).revision,
    reason: 'Prueba AUD-69: el pago se reversa · SINTÉTICO'}));
  const pd = (await enAging(o.cargo.folio)).porDecidir;
  assert.deepEqual(pd && pd.balance, '100.00', 'otra vez por decidir, por lo que el reverso le devolvió');
  const r2 = ok(await decidir(S.finanzas, o.cargo.id, {decision: 'se_cobra', reason: 'Prueba AUD-69: tras el reverso se cobra · SINTÉTICO',
    expected_account_revision: (await cuentaDe(o.cliente.id)).revision}), 201);
  assert.deepEqual([r2.decision, r2.amount, r2.credit_folio], ['se_cobra', '100.00', null]);
  assert.deepEqual((await owner.query('SELECT decision FROM collection_decisions WHERE laboratory_id=$1 AND charge_id=$2 ORDER BY decided_at', [lab, o.cargo.id])).rows
    .map(x => x.decision), ['se_acredita', 'se_cobra'], 'las dos decisiones quedan en la historia');
  await cerrar(o);
});

test('AUD-69: la base repite las reglas: solo el comando, solo sobre una cancelada antes de producción, por todo el saldo, y nada se edita ni se borra', async () => {
  const o = await ordenConPago();
  const r = ok(await decidir(S.finanzas, o.cargo.id, {decision: 'se_cobra', reason: 'Prueba AUD-69 de la base · SINTÉTICO',
    expected_account_revision: (await cuentaDe(o.cliente.id)).revision}), 201);
  const opDecision = (await uno('SELECT operation_id FROM collection_decisions WHERE laboratory_id=$1 AND id=$2', [lab, r.decision_id])).operation_id;
  const vigente = await ordenConPago({cancelar: false});
  const opPago = (await uno('SELECT operation_id FROM payments WHERE laboratory_id=$1 AND id=$2', [lab, vigente.pagoId])).operation_id;
  const insertar = (chargeId, amount, operationId, decision = 'se_cobra') => owner.query(`INSERT INTO collection_decisions(laboratory_id,id,charge_id,decision,amount,reason,decided_by,operation_id)
    VALUES($1,$2,$3,$4,$5,'Prueba directa · SINTÉTICO',$6,$7)`, [lab, randomUUID(), chargeId, decision, amount, S.finanzas.user, operationId]);
  await assert.rejects(insertar(vigente.cargo.id, vigente.saldo, opPago), /NO_AUTORIZADO/, 'con la operación de otro comando');
  await assert.rejects(insertar(vigente.cargo.id, vigente.saldo, opDecision), /NO_POR_DECIDIR/, 'el cargo de una orden vigente');
  const otra = await ordenConPago();
  await assert.rejects(insertar(otra.cargo.id, '1.00', opDecision), /DECISION_INVALIDA/, '«se cobra» por menos que el saldo');
  await assert.rejects(insertar(otra.cargo.id, otra.saldo, opDecision, 'se_acredita'), /DECISION_INVALIDA/, '«se acredita» sin su nota de crédito');
  await assert.rejects(insertar(o.cargo.id, o.saldo, opDecision), /collection_decisions_se_cobra_ronda|NO_POR_DECIDIR|DECISION_INVALIDA|duplicate key/, 'un segundo «se cobra»');
  // «Se acredita» solo sobre un cargo que sigue por decidir y con la nota de crédito de la MISMA operación. La nota normal (comando de
  // notas, finanzas.facturar) es de otra operación: con ella por todo el saldo, la base no admite «se acredita» ni en la orden ya
  // decidida «se cobra» ni en una que seguía por decidir (sin las dos reglas, ambas inserciones pasaban).
  const notaNormal = async x => ok(await http.post(S.finanzas, '/api/v1/finanzas/notas-credito', {charge_id: x.cargo.id, amount: await saldoDe(x.cargo.id),
    reason: 'Prueba AUD-69: nota de crédito normal · SINTÉTICO', expected_account_revision: (await cuentaDe(x.cliente.id)).revision}), 201);
  const acreditar = (x, nc) => owner.query(`INSERT INTO collection_decisions(laboratory_id,id,charge_id,decision,amount,reason,credit_id,decided_by,operation_id)
    VALUES($1,$2,$3,'se_acredita',$4,'Prueba directa · SINTÉTICO',$5,$6,$7)`, [lab, randomUUID(), x.cargo.id, nc.amount, nc.credit_id, S.finanzas.user, opDecision]);
  await assert.rejects(acreditar(o, await notaNormal(o)), /NO_POR_DECIDIR/, '«se acredita» después de «se cobra»');
  const tercera = await ordenConPago();
  await assert.rejects(acreditar(tercera, await notaNormal(tercera)), /DECISION_INVALIDA/, '«se acredita» con la nota de crédito de otra operación');
  assert.equal((await uno("SELECT count(*)::int AS n FROM collection_decisions WHERE laboratory_id=$1 AND charge_id=ANY($2::uuid[]) AND decision='se_acredita'",
    [lab, [o.cargo.id, tercera.cargo.id]])).n, 0, 'ninguna de las dos quedó registrada');
  // El runtime solo lee e inserta: no edita ni borra una decisión; el dueño tampoco (inmutable).
  await assert.rejects(runtime.query("UPDATE collection_decisions SET reason='cambio' WHERE laboratory_id=$1 AND id=$2", [lab, r.decision_id]), /permission denied|42501/);
  await assert.rejects(runtime.query('DELETE FROM collection_decisions WHERE laboratory_id=$1 AND id=$2', [lab, r.decision_id]), /permission denied|42501/);
  await assert.rejects(owner.query("UPDATE collection_decisions SET reason='cambio' WHERE laboratory_id=$1 AND id=$2", [lab, r.decision_id]), /immutable|inmutable/i);
  // Cierre: la otra queda acreditada (sin saldo por decidir para las pruebas siguientes) y la tercera, que sigue por decidir, se
  // acredita. La decidida «se cobra» ya no se revierte: tiene la nota normal posterior (AUD-84, 409 MOVIMIENTOS_POSTERIORES), que
  // resta de su venta lo mismo que se decidió (AUD-83): su venta neta es cero y se archiva.
  ok(await decidir(S.finanzas, otra.cargo.id, {decision: 'se_acredita', reason: 'Cierre de la prueba AUD-69 · SINTÉTICO',
    expected_account_revision: (await cuentaDe(otra.cliente.id)).revision}), 201);
  const noRev = await http.post(S.finanzas, `/api/v1/finanzas/decisiones-cobranza/${r.decision_id}/reversion`, {reason: 'Cierre de la prueba AUD-69 · SINTÉTICO',
    expected_account_revision: (await cuentaDe(o.cliente.id)).revision});
  assert.deepEqual([noRev.status, noRev.body.code], [409, 'MOVIMIENTOS_POSTERIORES']);
  assert.equal(await saldoDe(o.cargo.id), '0.00');
  await archivar(o);
  await cerrar(tercera);
});

// Cierre de un cargo cuya «se cobra» ya no se revierte (AUD-84) y cuya venta neta es cero: todo lo suyo (cargo, pagos, aplicaciones,
// notas, cancelación y decisión) se corre 400 días atrás con SQL de dueño y los disparadores suspendidos, solo en esa transacción, sin
// cambiar su orden ni sus intervalos, para no quedar en las ventanas de las pruebas que siguen.
async function archivar(o) {
  const c = await owner.connect();
  try {
    await c.query('BEGIN');
    await c.query('SET LOCAL session_replication_role = replica');
    const k = "interval '400 days'";
    await c.query(`UPDATE payments p SET received_on=p.received_on-400,created_at=p.created_at-${k},reversed_at=p.reversed_at-${k} WHERE p.laboratory_id=$1
      AND p.id IN (SELECT a.payment_id FROM payment_applications a WHERE a.laboratory_id=$1 AND a.charge_id=$2)`, [lab, o.cargo.id]);
    await c.query(`UPDATE payment_applications SET created_at=created_at-${k} WHERE laboratory_id=$1 AND charge_id=$2`, [lab, o.cargo.id]);
    await c.query(`UPDATE charge_credits SET created_at=created_at-${k} WHERE laboratory_id=$1 AND charge_id=$2`, [lab, o.cargo.id]);
    await c.query(`UPDATE collection_decisions SET decided_at=decided_at-${k} WHERE laboratory_id=$1 AND charge_id=$2`, [lab, o.cargo.id]);
    await c.query(`UPDATE order_admin oa SET cancelled_at=oa.cancelled_at-${k} FROM charges ch WHERE (ch.laboratory_id,ch.order_id)=(oa.laboratory_id,oa.order_id)
      AND ch.laboratory_id=$1 AND ch.id=$2`, [lab, o.cargo.id]);
    await c.query(`UPDATE charges SET issued_on=issued_on-400,due_date=due_date-400,created_at=created_at-${k} WHERE laboratory_id=$1 AND id=$2`, [lab, o.cargo.id]);
    await c.query('COMMIT');
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally {c.release();}
}
