import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner, sesion, nuevaApp, cliente, capturarOrden, aprobarOrden, config} from './helpers.js';
import {poolRuntime} from '../src/conexiones.js';

// AUD-81 (decisión de David del 2026-10-08): «"Revertir decisión", con motivo: el saldo vuelve a "por decidir" (y sale otra vez de
// vencidos y DSO). La decisión original y la reversión quedan en la bitácora. Una "se acredita" no se revierte: ya emitió su nota».
// Comando POST /api/v1/finanzas/decisiones-cobranza/:id/reversion (revertirDecisionCobranza): finanzas.cobranza, idempotente, con
// motivo y expected_account_revision; migración 070 (collection_decision_reversals y la guarda que la repite). Sobre PostgreSQL real
// con los comandos reales (aprobación, pago de Finanzas, cancelación, decisión, reversión y notas); órdenes nuevas de la clínica de
// ejemplo CLN-008 con paciente «· SINTÉTICO». Lo que mueve la venta y el DSO está en ingreso-se-cobra.test.js. Cada cargo de la
// prueba termina sin saldo y sin «se cobra» vigente: su venta (AUD-71) queda en cero para las pruebas que siguen.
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
const cuentaDe = async id => ok(await http.get(S.finanzas, `/api/v1/finanzas/cuentas/${id}`));
const decidir = (who, chargeId, body, opciones) => http.post(who, `/api/v1/finanzas/cargos/${chargeId}/decision`, body, opciones);
const revertir = (who, decisionId, body, opciones) => http.post(who, `/api/v1/finanzas/decisiones-cobranza/${decisionId}/reversion`, body, opciones);
const saldoDe = async chargeId => (await uno(`SELECT (ch.amount-coalesce((SELECT sum(a.amount) FROM payment_applications a WHERE a.laboratory_id=ch.laboratory_id AND a.charge_id=ch.id),0)
  -coalesce((SELECT sum(x.amount) FROM charge_credits x WHERE x.laboratory_id=ch.laboratory_id AND x.charge_id=ch.id),0))::numeric(14,2)::text AS s
  FROM charges ch WHERE ch.laboratory_id=$1 AND ch.id=$2`, [lab, chargeId])).s;
const enAging = async folio => {
  const a = ok(await http.get(S.finanzas, '/api/v1/finanzas/aging'));
  return {porDecidir: a.por_decidir.items.find(i => i.folio === folio) ?? null, seCobra: a.se_cobra.items.find(i => i.folio === folio) ?? null,
    cargo: a.clientes.flatMap(c => c.cargos).find(c => c.folio === folio) ?? null};
};

// Orden de CLN-008 aprobada sin producción, con un pago de Finanzas aplicado y cancelada: por decidir. Con `seCobra`, cobranza ya
// decidió cobrar su saldo.
async function ordenDecidida({seCobra = true, pago = '100.00'} = {}) {
  const cli = await uno(`SELECT cu.id,cu.display_name AS nombre FROM customers cu JOIN customer_profiles cp ON (cp.laboratory_id,cp.customer_id)=(cu.laboratory_id,cu.id)
    WHERE cu.laboratory_id=$1 AND cp.code=$2`, [lab, CLIENTE]);
  const {orderId} = await capturarOrden(http, S.recepcion, {customerCode: CLIENTE, patient: 'Paciente AUD-81 · SINTÉTICO'});
  await aprobarOrden(http, S.coordinador, orderId);
  const cargo = await uno(`SELECT ch.id,ch.folio,ch.amount::text AS importe,oa.folio AS orden FROM charges ch
    JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(ch.laboratory_id,ch.order_id) WHERE ch.laboratory_id=$1 AND ch.order_id=$2 AND ch.kind='orden'`, [lab, orderId]);
  const ctx = ok(await http.get(S.finanzas, '/api/v1/finanzas/contadores')).contextos_pago[0].context_id;
  const p = ok(await http.post(S.finanzas, '/api/v1/finanzas/pagos', {context_id: ctx, customer_id: cli.id, amount: pago, method: 'efectivo', received_on: await hoy(),
    expected_account_revision: (await cuentaDe(cli.id)).revision, applications: [{charge_id: cargo.id, amount: pago}]}), 201);
  const d = ok(await http.get(S.admin, `/api/v1/tablero/ordenes/${orderId}`));
  ok(await http.post(S.admin, `/api/v1/tablero/ordenes/${orderId}/cancelacion`, {expected_revision: d.revision, reason: 'Prueba AUD-81 · SINTÉTICO'}));
  const saldo = await saldoDe(cargo.id);
  let decision = null;
  if (seCobra) {
    decision = ok(await decidir(S.finanzas, cargo.id, {decision: 'se_cobra', reason: 'Prueba AUD-81: se cobra (equivocada) · SINTÉTICO',
      expected_account_revision: (await cuentaDe(cli.id)).revision}), 201);
  }
  return {orderId, cliente: cli, cargo, pagoId: p.payment_id, saldo, decision};
}
// Cierre: el saldo que quede por decidir se acredita (Finanzas tiene cobranza y facturar).
async function acreditar(o) {
  if (Number(await saldoDe(o.cargo.id)) <= 0) return;
  ok(await decidir(S.finanzas, o.cargo.id, {decision: 'se_acredita', reason: 'Cierre de la prueba AUD-81 · SINTÉTICO',
    expected_account_revision: (await cuentaDe(o.cliente.id)).revision}), 201);
}

test('AUD-81: permisos, datos y estado: solo finanzas.cobranza, con motivo, sobre una decisión existente y con la revisión vigente de la cuenta', async () => {
  const o = await ordenDecidida();
  const motivo = 'Prueba AUD-81: la decisión fue equivocada · SINTÉTICO';
  const rev = async () => (await cuentaDe(o.cliente.id)).revision;
  // Permisos: Dirección (lee Finanzas, sin cobranza) y Recepción reciben 403; nada cambia.
  for (const who of [S.lectura, S.recepcion]) {
    assert.equal((await revertir(who, o.decision.decision_id, {reason: motivo, expected_account_revision: await rev()})).status, 403);
  }
  // Datos: motivo obligatorio (sin él, vacío, solo espacios o de más de 500), sin campos extra; la decisión debe existir.
  for (const body of [{}, {reason: ''}, {reason: '   '}, {reason: 'x'.repeat(501)}, {reason: motivo, decision: 'se_acredita'}]) {
    assert.equal((await revertir(S.finanzas, o.decision.decision_id, {...body, expected_account_revision: await rev()})).status, 400, JSON.stringify(body));
  }
  assert.equal((await revertir(S.finanzas, o.decision.decision_id, {reason: motivo})).status, 400, 'sin la revisión de la cuenta');
  assert.equal((await revertir(S.finanzas, randomUUID(), {reason: motivo, expected_account_revision: await rev()})).status, 404, 'decisión inexistente');
  // Revisión de la cuenta: con una vieja, 409 SALDO_CAMBIO.
  const vieja = await revertir(S.finanzas, o.decision.decision_id, {reason: motivo, expected_account_revision: String(Number(await rev()) - 1)});
  assert.deepEqual([vieja.status, vieja.body.code], [409, 'SALDO_CAMBIO']);
  // Ningún rechazo revirtió: la decisión sigue vigente (el cargo en su tramo, fuera de por decidir).
  assert.equal((await uno('SELECT count(*)::int AS n FROM collection_decision_reversals WHERE laboratory_id=$1 AND decision_id=$2', [lab, o.decision.decision_id])).n, 0);
  const a = await enAging(o.cargo.folio);
  assert.deepEqual([a.porDecidir, a.seCobra?.decision_id, a.cargo?.por_decidir], [null, o.decision.decision_id, false]);
  // Cierre.
  ok(await revertir(S.finanzas, o.decision.decision_id, {reason: motivo, expected_account_revision: await rev()}), 201);
  await acreditar(o);
});

test('AUD-81: revertir «se cobra» devuelve el saldo a «por decidir» (fuera de los tramos y de los vencidos), conserva la decisión y deja las dos en la bitácora', async () => {
  const o = await ordenDecidida();
  let a = await enAging(o.cargo.folio);
  assert.deepEqual(a.seCobra && [a.seCobra.decision_id, a.seCobra.balance, a.seCobra.decision_amount, a.seCobra.cobro_decidido_el],
    [o.decision.decision_id, o.saldo, o.saldo, await hoy()], 'decidida: en la lista «se cobra» con su decisión, para revertirla');
  const cargos = async estado => ok(await http.get(S.finanzas, `/api/v1/finanzas/cargos?estado=${estado}&customer_id=${o.cliente.id}`)).items.find(x => x.folio === o.cargo.folio);
  assert.deepEqual([(await cargos('abiertos'))?.decision_id, (await cargos('por_decidir')) ?? null], [o.decision.decision_id, null]);
  const cuenta = await cuentaDe(o.cliente.id);
  assert.equal(cuenta.cargos_abiertos.find(x => x.id === o.cargo.id)?.decision_id, o.decision.decision_id, 'la cuenta dice la decisión vigente');
  const motivo = 'Prueba AUD-81: se decidió cobrar por error; era acreditar · SINTÉTICO';
  const key = randomUUID();
  const r = ok(await revertir(S.finanzas, o.decision.decision_id, {reason: motivo, expected_account_revision: cuenta.revision}, {key}), 201);
  assert.deepEqual({decision: r.decision_id, cargo: r.charge_folio, orden: r.order_folio, importe: r.amount, saldo: r.charge_balance, pd: r.por_decidir},
    {decision: o.decision.decision_id, cargo: o.cargo.folio, orden: o.cargo.orden, importe: o.saldo, saldo: o.saldo, pd: true});
  assert.equal(r.account_revision, String(Number(cuenta.revision) + 1), 'la cuenta avanza su revisión');
  // Idempotencia: la misma clave reproduce el acuse sin otra reversión; otra clave ya no procede (una sola reversión por decisión).
  const again = await revertir(S.finanzas, o.decision.decision_id, {reason: motivo, expected_account_revision: cuenta.revision}, {key});
  assert.deepEqual([again.status, again.body.reversal_id], [201, r.reversal_id], 'reintento con la misma clave');
  const otra = await revertir(S.finanzas, o.decision.decision_id, {reason: motivo, expected_account_revision: r.account_revision});
  assert.deepEqual([otra.status, otra.body.code], [409, 'YA_REVERTIDA']);
  // B1 (revisor F4 R6, I-1): el mensaje da el día y la hora del LABORATORIO del instante guardado (no el día UTC: de 18:00 a
  // 24:00 en México ya sería el día siguiente). La reversión es inmutable, así que se compara con su instante real.
  const {t: instante} = await uno('SELECT reversed_at AS t FROM collection_decision_reversals WHERE laboratory_id=$1 AND decision_id=$2', [lab, o.decision.decision_id]);
  const local = new Intl.DateTimeFormat('en-CA', {timeZone: config.laboratoryTimezone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'})
    .formatToParts(instante).reduce((a, p) => ({...a, [p.type]: p.value}), {});
  const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
  assert.match(otra.body.message, new RegExp(`ya se revirtió \\(${Number(local.day)} ${MESES[Number(local.month) - 1]} ${local.year}, ${local.hour}:${local.minute}\\)`));
  assert.equal((await uno('SELECT count(*)::int AS n FROM collection_decision_reversals WHERE laboratory_id=$1 AND decision_id=$2', [lab, o.decision.decision_id])).n, 1);
  // Efecto: otra vez por decidir, aparte de los tramos y fuera de los vencidos y corrientes; dice cuándo se revirtió.
  a = await enAging(o.cargo.folio);
  assert.deepEqual(a.porDecidir && [a.porDecidir.balance, a.porDecidir.revertida_el, a.cargo.tramo, a.cargo.por_decidir, a.cargo.cobro_decidido_el],
    [o.saldo, await hoy(), null, true, null], 'por decidir, sin tramo');
  assert.equal(a.seCobra, null, 'ya no está en la lista «se cobra»');
  assert.deepEqual([(await cargos('por_decidir'))?.estado, (await cargos('por_decidir'))?.revertida_el, await cargos('vencidos') ?? null, await cargos('corrientes') ?? null],
    ['por_decidir', await hoy(), null, null], 'ni vencido ni corriente');
  // La decisión original no se borra ni cambia; la reversión es su propio registro con quién, cuándo y por qué.
  const dec = await uno('SELECT decision,amount::text AS amount,reason,decided_by,decision_round FROM collection_decisions WHERE laboratory_id=$1 AND id=$2', [lab, o.decision.decision_id]);
  assert.deepEqual(dec, {decision: 'se_cobra', amount: o.saldo, reason: 'Prueba AUD-81: se cobra (equivocada) · SINTÉTICO', decided_by: S.finanzas.user, decision_round: 1});
  const rv = await uno(`SELECT reason,reversed_by,to_char(reversed_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS at FROM collection_decision_reversals
    WHERE laboratory_id=$1 AND id=$2`, [lab, r.reversal_id]);
  assert.deepEqual(rv, {reason: motivo, reversed_by: S.finanzas.user, at: r.reversed_at});
  const bit = (await owner.query(`SELECT action,actor_id,entity,entity_id,data FROM audit_entries WHERE laboratory_id=$1 AND entity='cargo' AND entity_id=$2
    AND action IN ('por_decidir_se_cobra','decision_cobranza_revertida') ORDER BY occurred_at,action`, [lab, o.cargo.id])).rows;
  assert.deepEqual(bit.map(b => b.action), ['por_decidir_se_cobra', 'decision_cobranza_revertida'], 'la decisión original y la reversión, en la bitácora');
  assert.deepEqual({actor: bit[1].actor_id, motivo: bit[1].data.reason, decision: bit[1].data.decision_id, monto: bit[1].data.amount, cuando: bit[1].data.reversed_at,
    decidida: bit[1].data.decided_at}, {actor: S.finanzas.user, motivo, decision: o.decision.decision_id, monto: o.saldo, cuando: r.reversed_at, decidida: o.decision.decided_at});
  // Cobranza decide otra vez: aquí «se cobra» (ronda 2) y, de nuevo equivocada, se revierte; después «se acredita».
  const d2 = ok(await decidir(S.finanzas, o.cargo.id, {decision: 'se_cobra', reason: 'Prueba AUD-81: se vuelve a decidir · SINTÉTICO',
    expected_account_revision: r.account_revision}), 201);
  assert.equal((await uno('SELECT decision_round FROM collection_decisions WHERE laboratory_id=$1 AND id=$2', [lab, d2.decision_id])).decision_round, 2);
  assert.equal((await enAging(o.cargo.folio)).seCobra?.decision_id, d2.decision_id, 'la vigente es la nueva');
  const r2 = ok(await revertir(S.finanzas, d2.decision_id, {reason: 'Prueba AUD-81: segunda reversión · SINTÉTICO', expected_account_revision: d2.account_revision}), 201);
  const acr = ok(await decidir(S.finanzas, o.cargo.id, {decision: 'se_acredita', reason: 'Prueba AUD-81: ahora sí se acredita · SINTÉTICO',
    expected_account_revision: r2.account_revision}), 201);
  assert.deepEqual([acr.charge_balance, (await enAging(o.cargo.folio)).porDecidir], ['0.00', null], 'con la nota, sin saldo por decidir');
  assert.deepEqual((await owner.query('SELECT decision FROM collection_decisions WHERE laboratory_id=$1 AND charge_id=$2 ORDER BY decided_at', [lab, o.cargo.id])).rows
    .map(x => x.decision), ['se_cobra', 'se_cobra', 'se_acredita'], 'las tres decisiones quedan en la historia');
  // Una «se acredita» no se revierte: ya emitió su nota (409 con el folio de la nota).
  const noRev = await revertir(S.finanzas, acr.decision_id, {reason: 'Prueba AUD-81: no procede · SINTÉTICO', expected_account_revision: acr.account_revision});
  assert.deepEqual([noRev.status, noRev.body.code], [409, 'NO_REVERSIBLE']);
  assert.ok(noRev.body.message.includes('«se acredita» no se revierte') && noRev.body.message.includes(acr.credit_folio), noRev.body.message);
  assert.equal((await uno('SELECT count(*)::int AS n FROM collection_decision_reversals WHERE laboratory_id=$1 AND decision_id=$2', [lab, acr.decision_id])).n, 0);
});

// AUD-84 (David, 2026-10-08) reemplaza lo que esta prueba esperaba con AUD-81 (que una «se cobra» sin saldo por una nota normal
// posterior también se revertía): con una nota de crédito después de la decisión, «Revertir decisión» ya no procede (409
// MOVIMIENTOS_POSTERIORES) y la nota resta de la venta en su fecha (AUD-83). El detalle (pagos, reversos, la vista de Aging y de
// Cuentas por cobrar) está en finanzas-decision-movimientos.test.js. Al final el cargo se archiva (como allá): su venta neta es cero y
// queda fuera de las ventanas de las pruebas que siguen.
test('AUD-84: sin saldo por una nota de crédito normal después de «se cobra», la decisión ya no se revierte; su línea lo dice', async () => {
  const o = await ordenDecidida();
  ok(await http.post(S.finanzas, '/api/v1/finanzas/notas-credito', {charge_id: o.cargo.id, amount: o.saldo, reason: 'Prueba AUD-84: nota normal por todo el saldo · SINTÉTICO',
    expected_account_revision: (await cuentaDe(o.cliente.id)).revision}), 201);
  // Sin saldo no está en Cuentas por cobrar abiertas ni en la antigüedad, pero su línea (filtro «todos») dice la decisión vigente y
  // que ya no se puede revertir.
  const linea = ok(await http.get(S.finanzas, `/api/v1/finanzas/cargos?estado=todos&customer_id=${o.cliente.id}`)).items.find(x => x.folio === o.cargo.folio);
  assert.deepEqual([linea?.balance, linea?.decision_id, linea?.revertible], ['0.00', o.decision.decision_id, false]);
  const rev = (await cuentaDe(o.cliente.id)).revision;
  const r = await revertir(S.finanzas, o.decision.decision_id, {reason: 'Prueba AUD-84: la venta no debía contar · SINTÉTICO', expected_account_revision: rev});
  assert.deepEqual([r.status, r.body.code], [409, 'MOVIMIENTOS_POSTERIORES']);
  assert.equal((await uno('SELECT count(*)::int AS n FROM collection_decision_reversals WHERE laboratory_id=$1 AND decision_id=$2', [lab, o.decision.decision_id])).n, 0);
  assert.equal((await cuentaDe(o.cliente.id)).revision, rev, 'nada se escribió');
  await archivar(o.cargo.id);
});

// Cierre de un cargo cuya «se cobra» ya no se revierte (AUD-84): todo lo suyo (cargo, pagos, aplicaciones, notas, cancelación y
// decisión) se corre 400 días atrás con SQL de dueño y los disparadores suspendidos, solo en esa transacción, sin cambiar su orden
// ni sus intervalos. Su venta neta (lo decidido − la nota) es cero y así no queda en las ventanas de otras pruebas.
async function archivar(chargeId) {
  const c = await owner.connect();
  try {
    await c.query('BEGIN');
    await c.query('SET LOCAL session_replication_role = replica');
    const k = "interval '400 days'";
    await c.query(`UPDATE payments p SET received_on=p.received_on-400,created_at=p.created_at-${k},reversed_at=p.reversed_at-${k} WHERE p.laboratory_id=$1
      AND p.id IN (SELECT a.payment_id FROM payment_applications a WHERE a.laboratory_id=$1 AND a.charge_id=$2)`, [lab, chargeId]);
    await c.query(`UPDATE payment_applications SET created_at=created_at-${k} WHERE laboratory_id=$1 AND charge_id=$2`, [lab, chargeId]);
    await c.query(`UPDATE charge_credits SET created_at=created_at-${k} WHERE laboratory_id=$1 AND charge_id=$2`, [lab, chargeId]);
    await c.query(`UPDATE collection_decision_reversals r SET reversed_at=r.reversed_at-${k} FROM collection_decisions d
      WHERE (d.laboratory_id,d.id)=(r.laboratory_id,r.decision_id) AND d.laboratory_id=$1 AND d.charge_id=$2`, [lab, chargeId]);
    await c.query(`UPDATE collection_decisions SET decided_at=decided_at-${k} WHERE laboratory_id=$1 AND charge_id=$2`, [lab, chargeId]);
    await c.query(`UPDATE order_admin oa SET cancelled_at=oa.cancelled_at-${k} FROM charges ch WHERE (ch.laboratory_id,ch.order_id)=(oa.laboratory_id,oa.order_id)
      AND ch.laboratory_id=$1 AND ch.id=$2`, [lab, chargeId]);
    await c.query(`UPDATE charges SET issued_on=issued_on-400,due_date=due_date-400,created_at=created_at-${k} WHERE laboratory_id=$1 AND id=$2`, [lab, chargeId]);
    await c.query('COMMIT');
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally {c.release();}
}

test('AUD-81: la base repite las reglas: solo el comando, solo una «se cobra», una reversión por decisión y nada se edita ni se borra', async () => {
  const o = await ordenDecidida();
  const r = ok(await revertir(S.finanzas, o.decision.decision_id, {reason: 'Prueba AUD-81 de la base · SINTÉTICO',
    expected_account_revision: (await cuentaDe(o.cliente.id)).revision}), 201);
  const opReversion = (await uno('SELECT operation_id FROM collection_decision_reversals WHERE laboratory_id=$1 AND id=$2', [lab, r.reversal_id])).operation_id;
  const opDecision = (await uno('SELECT operation_id FROM collection_decisions WHERE laboratory_id=$1 AND id=$2', [lab, o.decision.decision_id])).operation_id;
  const insertar = (decisionId, operationId) => owner.query(`INSERT INTO collection_decision_reversals(laboratory_id,id,decision_id,reason,reversed_by,operation_id)
    VALUES($1,$2,$3,'Prueba directa · SINTÉTICO',$4,$5)`, [lab, randomUUID(), decisionId, S.finanzas.user, operationId]);
  const otra = await ordenDecidida();
  await assert.rejects(insertar(otra.decision.decision_id, opDecision), /NO_AUTORIZADO/, 'con la operación de otro comando');
  await assert.rejects(insertar(o.decision.decision_id, opReversion), /collection_decision_reversals_laboratory_id_decision_id_key|duplicate key/, 'una segunda reversión');
  // «Se acredita» no se revierte, ni directo en la base.
  const rv2 = ok(await revertir(S.finanzas, otra.decision.decision_id, {reason: 'Prueba AUD-81 · SINTÉTICO', expected_account_revision: (await cuentaDe(otra.cliente.id)).revision}), 201);
  const acr = ok(await decidir(S.finanzas, otra.cargo.id, {decision: 'se_acredita', reason: 'Prueba AUD-81 · SINTÉTICO', expected_account_revision: rv2.account_revision}), 201);
  await assert.rejects(insertar(acr.decision_id, opReversion), /NO_REVERSIBLE/, 'una «se acredita»');
  // Con la reversión, la guarda admite otra decisión; con una «se cobra» vigente, ninguna (tampoco dos en la misma ronda).
  const d2 = ok(await decidir(S.finanzas, o.cargo.id, {decision: 'se_cobra', reason: 'Prueba AUD-81: ronda 2 · SINTÉTICO',
    expected_account_revision: (await cuentaDe(o.cliente.id)).revision}), 201);
  const directa = (decision, amount) => owner.query(`INSERT INTO collection_decisions(laboratory_id,id,charge_id,decision,amount,reason,decided_by,operation_id)
    VALUES($1,$2,$3,$4,$5,'Prueba directa · SINTÉTICO',$6,$7)`, [lab, randomUUID(), o.cargo.id, decision, amount, S.finanzas.user, opDecision]);
  await assert.rejects(directa('se_cobra', o.saldo), /NO_POR_DECIDIR|collection_decisions_se_cobra_ronda/, 'otra «se cobra» con una vigente');
  // El runtime solo lee e inserta: no edita ni borra una reversión; el dueño tampoco (inmutable).
  await assert.rejects(runtime.query("UPDATE collection_decision_reversals SET reason='cambio' WHERE laboratory_id=$1 AND id=$2", [lab, r.reversal_id]), /permission denied|42501/);
  await assert.rejects(runtime.query('DELETE FROM collection_decision_reversals WHERE laboratory_id=$1 AND id=$2', [lab, r.reversal_id]), /permission denied|42501/);
  await assert.rejects(owner.query("UPDATE collection_decision_reversals SET reason='cambio' WHERE laboratory_id=$1 AND id=$2", [lab, r.reversal_id]), /immutable|inmutable/i);
  // La ronda la pone la guarda, no quien inserta.
  assert.equal((await uno('SELECT decision_round FROM collection_decisions WHERE laboratory_id=$1 AND id=$2', [lab, d2.decision_id])).decision_round, 2);
  // Cierre: se revierte la ronda 2 y se acredita.
  ok(await revertir(S.finanzas, d2.decision_id, {reason: 'Cierre de la prueba AUD-81 · SINTÉTICO', expected_account_revision: (await cuentaDe(o.cliente.id)).revision}), 201);
  await acreditar(o);
});
