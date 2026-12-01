import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {owner, sesion, nuevaApp, cliente, capturarOrden, aprobarOrden, config, USERS} from './helpers.js';
import {poolRuntime} from '../src/conexiones.js';

// AUD-07 (decisión de David del 2026-10-06; hallazgo H-38): «solo para el anticipo que aplicó el sistema: al cancelar se desaplica
// y vuelve a ser saldo a favor del cliente, y después sale la nota automática por el total del cargo; un pago aplicado por una
// persona sigue como hoy: decide Finanzas (D28); devolver dinero sigue siendo manual (FIN-04)». Comando real cancelarOrden
// (modulos/tablero-ordenes.js) sobre PostgreSQL real: anticipos registrados por Finanzas (registrarPago sin aplicaciones), que
// crearCargoDeOrden aplica solo al aprobar; órdenes SINTÉTICAS de la clínica de ejemplo CLN-008. Las aserciones parten de lo que
// la aprobación aplicó de verdad (otras pruebas pudieron dejar anticipos de CLN-008), y cada prueba reversa al final los pagos que
// registró: no deja anticipos que otras pruebas aplicarían al aprobar.
let app, http, runtime;
const S = {};
const lab = config.labId;
const tz = config.laboratoryTimezone;
before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  runtime = poolRuntime(config);
  for (const u of ['admin', 'finanzas', 'recepcion', 'coordinador']) S[u] = await sesion(u);
});
after(async () => {await app.close(); await runtime.end(); await owner.end();});

const ok = (r, status = 200) => {assert.equal(r.status, status, JSON.stringify(r.body)); return r.body;};
const uno = async (sql, args = []) => (await owner.query(sql, args)).rows[0];
const filas = async (sql, args = []) => (await owner.query(sql, args)).rows;
const hoy = async () => (await uno('SELECT (clock_timestamp() AT TIME ZONE $1)::date::text AS d', [tz])).d;
let CLI, CTX;
async function datos() {
  CLI ??= await uno(`SELECT cu.id FROM customers cu JOIN customer_profiles cp ON (cp.laboratory_id,cp.customer_id)=(cu.laboratory_id,cu.id)
    WHERE cu.laboratory_id=$1 AND cp.code='CLN-008'`, [lab]);
  CTX ??= ok(await http.get(S.finanzas, '/api/v1/finanzas/contadores')).contextos_pago[0].context_id;
}
const revisionCuenta = async () => ok(await http.get(S.finanzas, `/api/v1/finanzas/cuentas/${CLI.id}`)).revision;
// Pago de Finanzas; sin aplicaciones es un anticipo (saldo a favor).
async function pago(amount, applications = []) {
  return ok(await http.post(S.finanzas, '/api/v1/finanzas/pagos', {context_id: CTX, customer_id: CLI.id, amount, method: 'transferencia',
    reference: 'Prueba AUD-07 · SINTÉTICO', received_on: await hoy(), expected_account_revision: await revisionCuenta(), applications}), 201);
}
const reversar = async id => ok(await http.post(S.finanzas, `/api/v1/finanzas/pagos/${id}/reverso`, {expected_account_revision: await revisionCuenta(),
  reason: 'Cierre de la prueba AUD-07 · SINTÉTICO'}));
// Remanente (saldo a favor) de cada pago vigente del cliente.
const remanentes = async () => new Map((await filas(`SELECT p.id,(p.amount-coalesce((SELECT sum(a.amount) FROM payment_applications a
  WHERE a.laboratory_id=p.laboratory_id AND a.payment_id=p.id),0))::numeric(14,2)::text AS r FROM payments p
  WHERE p.laboratory_id=$1 AND p.customer_id=$2 AND p.reversed_at IS NULL`, [lab, CLI.id])).map(x => [x.id, x.r]));
const cargoDe = orderId => uno(`SELECT ch.id,ch.folio,ch.amount::text AS amount,ch.operation_id,ch.created_by,
  (ch.amount-coalesce((SELECT sum(a.amount) FROM payment_applications a WHERE a.laboratory_id=ch.laboratory_id AND a.charge_id=ch.id),0)
   -coalesce((SELECT sum(x.amount) FROM charge_credits x WHERE x.laboratory_id=ch.laboratory_id AND x.charge_id=ch.id),0))::numeric(14,2)::text AS balance,
  coalesce((SELECT sum(a.amount) FROM payment_applications a WHERE a.laboratory_id=ch.laboratory_id AND a.charge_id=ch.id),0)::numeric(14,2)::text AS applied
  FROM charges ch WHERE ch.laboratory_id=$1 AND ch.order_id=$2 AND ch.kind='orden'`, [lab, orderId]);
const automaticas = cargo => filas(`SELECT payment_id,amount::text AS amount FROM payment_applications WHERE laboratory_id=$1 AND charge_id=$2
  AND operation_id=$3 AND applied_by=$4 AND amount>0 ORDER BY created_at`, [lab, cargo.id, cargo.operation_id, cargo.created_by]);
async function cancelar(orderId, reason = 'Prueba AUD-07: el paciente no volvió · SINTÉTICO') {
  const d = ok(await http.get(S.admin, `/api/v1/tablero/ordenes/${orderId}`));
  return ok(await http.post(S.admin, `/api/v1/tablero/ordenes/${orderId}/cancelacion`, {expected_revision: d.revision, reason}));
}
const estadoCobro = async orderId => ok(await http.get(S.admin, `/api/v1/tablero/ordenes/${orderId}`)).economy?.payment_status;

test('AUD-07: cancelada antes de producción, el anticipo que aplicó el sistema se desaplica, vuelve a ser saldo a favor y sale la nota por el total del cargo', async () => {
  await datos();
  const anticipo = await pago('80.00');
  const {orderId} = await capturarOrden(http, S.recepcion, {customerCode: 'CLN-008', patient: 'Paciente AUD-07 · SINTÉTICO'});
  const antes = await remanentes();
  const ap = await aprobarOrden(http, S.coordinador, orderId);
  assert.ok(Number(ap.anticipos_aplicados) >= 1, 'la aprobación aplicó al menos un anticipo');
  const cargo = await cargoDe(orderId);
  const auto = await automaticas(cargo);
  assert.ok(auto.some(a => a.payment_id === anticipo.payment_id), 'el anticipo de la prueba se aplicó solo');
  assert.ok(Number(cargo.applied) > 0);
  const revAntes = await revisionCuenta();
  const r = await cancelar(orderId);
  // La nota automática sale por el total del cargo y deja el saldo en cero.
  assert.ok(r.credit_note, JSON.stringify(r));
  assert.match(r.credit_note.folio, /^NCR-\d{5}$/, 'AUD-15: prefijo propio de las notas de crédito');
  assert.equal(r.credit_note.amount, cargo.amount);
  const despues = await cargoDe(orderId);
  assert.deepEqual([despues.applied, despues.balance], ['0.00', '0.00']);
  // Cada anticipo vuelve a tener el remanente que tenía antes de aprobar: saldo a favor del cliente.
  const ahora = await remanentes();
  for (const a of auto) assert.equal(ahora.get(a.payment_id), antes.get(a.payment_id), `remanente de ${a.payment_id}`);
  // Contramovimiento (nunca se borra): una aplicación negativa por anticipo, de quien canceló y en su operación.
  const negativas = await filas(`SELECT payment_id,amount::text AS amount,applied_by FROM payment_applications WHERE laboratory_id=$1 AND charge_id=$2 AND amount<0`, [lab, cargo.id]);
  assert.deepEqual(negativas.map(n => [n.payment_id, n.amount, n.applied_by]).sort(), auto.map(a => [a.payment_id, `-${a.amount}`, USERS.admin]).sort());
  assert.equal(Number(await revisionCuenta()), Number(revAntes) + 1, 'la cuenta avanza una vez');
  // Ya no está por decidir: su saldo es cero.
  assert.equal(await estadoCobro(orderId), 'pagado');
  // Bitácora y aviso a Finanzas.
  const bit = await uno(`SELECT data FROM audit_entries WHERE laboratory_id=$1 AND entity_id=$2 AND action='orden_cancelada'`, [lab, orderId]);
  assert.equal(bit.data.anticipos_desaplicados.length, auto.length);
  assert.equal(bit.data.credit_note.folio, r.credit_note.folio);
  const aviso = await uno(`SELECT body FROM notifications WHERE laboratory_id=$1 AND kind='finanzas.orden_cancelada' AND entity_id=$2`, [lab, orderId]);
  assert.match(aviso.body, /anticipo que el sistema aplicó al aprobar se desaplicó y vuelve a ser saldo a favor/);
  assert.match(aviso.body, new RegExp(`nota de crédito ${r.credit_note.folio}`));
  await reversar(anticipo.payment_id);
});

test('AUD-07: lo que aplicó una persona sigue como hoy: el anticipo del sistema se desaplica, no sale nota y la orden queda por decidir (D28)', async () => {
  await datos();
  const anticipo = await pago('40.00');
  const {orderId} = await capturarOrden(http, S.recepcion, {customerCode: 'CLN-008', patient: 'Paciente AUD-07 mixto · SINTÉTICO'});
  const antes = await remanentes();
  await aprobarOrden(http, S.coordinador, orderId);
  const cargo = await cargoDe(orderId);
  const auto = await automaticas(cargo);
  assert.ok(auto.length >= 1);
  // Una persona aplica otro pago al mismo cargo.
  const persona = await pago('25.00', [{charge_id: cargo.id, amount: '25.00'}]);
  const r = await cancelar(orderId);
  assert.equal(r.credit_note, null, 'con un pago aplicado por una persona decide Finanzas');
  const despues = await cargoDe(orderId);
  assert.equal(despues.applied, '25.00', 'solo queda lo que aplicó la persona');
  assert.equal(despues.balance, (await uno('SELECT ($1::numeric-25)::numeric(14,2)::text AS s', [cargo.amount])).s);
  const ahora = await remanentes();
  for (const a of auto) assert.equal(ahora.get(a.payment_id), antes.get(a.payment_id), 'el anticipo del sistema volvió a ser saldo a favor');
  assert.equal(ahora.get(persona.payment_id), '0.00', 'el pago de la persona sigue aplicado');
  assert.equal(await estadoCobro(orderId), 'por-decidir');
  const aviso = await uno(`SELECT body FROM notifications WHERE laboratory_id=$1 AND kind='finanzas.orden_cancelada' AND entity_id=$2`, [lab, orderId]);
  assert.match(aviso.body, /se desaplicó.*Queda lo que aplicó una persona: Finanzas decide/);
  // Cierre: se reversan los pagos de la prueba (el cargo recupera todo su saldo) y Finanzas acredita ese saldo por decidir: el
  // cargo termina en cero y sin anticipos de la prueba.
  await reversar(anticipo.payment_id);
  await reversar(persona.payment_id);
  ok(await http.post(S.finanzas, `/api/v1/finanzas/cargos/${cargo.id}/decision`, {decision: 'se_acredita', reason: 'Cierre de la prueba AUD-07 · SINTÉTICO',
    expected_account_revision: await revisionCuenta()}), 201);
  assert.equal((await cargoDe(orderId)).balance, '0.00');
});

test('AUD-07: sin anticipo aplicado por el sistema no se desaplica nada (D28 como hoy); un anticipo ya reversado tampoco', async () => {
  await datos();
  // Anticipo que el sistema aplica y Finanzas reversa antes de la cancelación: su aplicación neta ya es cero.
  const anticipo = await pago('30.00');
  const {orderId} = await capturarOrden(http, S.recepcion, {customerCode: 'CLN-008', patient: 'Paciente AUD-07 reversado · SINTÉTICO'});
  await aprobarOrden(http, S.coordinador, orderId);
  const cargo = await cargoDe(orderId);
  assert.ok((await automaticas(cargo)).some(a => a.payment_id === anticipo.payment_id));
  await reversar(anticipo.payment_id);
  // Lo que otras pruebas pudieran haber dejado como anticipo también se reversa aquí, para que el cargo quede sin aplicaciones.
  for (const a of await automaticas(cargo)) {
    if ((await uno('SELECT reversed_at FROM payments WHERE laboratory_id=$1 AND id=$2', [lab, a.payment_id])).reversed_at === null) await reversar(a.payment_id);
  }
  const negativasAntes = (await filas('SELECT 1 FROM payment_applications WHERE laboratory_id=$1 AND charge_id=$2 AND amount<0', [lab, cargo.id])).length;
  const r = await cancelar(orderId);
  assert.ok(r.credit_note, 'sin nada aplicado sale la nota de D28');
  assert.equal(r.credit_note.amount, cargo.amount);
  assert.equal((await filas('SELECT 1 FROM payment_applications WHERE laboratory_id=$1 AND charge_id=$2 AND amount<0', [lab, cargo.id])).length, negativasAntes,
    'la cancelación no agregó contramovimientos');
  const bit = await uno(`SELECT data FROM audit_entries WHERE laboratory_id=$1 AND entity_id=$2 AND action='orden_cancelada'`, [lab, orderId]);
  assert.deepEqual(bit.data.anticipos_desaplicados, []);
});

test('AUD-07: si la orden llegó a producción, el anticipo aplicado no se toca: decide Finanzas (D27)', async () => {
  await datos();
  const anticipo = await pago('35.00');
  const {orderId} = await capturarOrden(http, S.recepcion, {customerCode: 'CLN-008', patient: 'Paciente AUD-07 en producción · SINTÉTICO'});
  const antes = await remanentes();
  await aprobarOrden(http, S.coordinador, orderId, {incorporar: true});
  const cargo = await cargoDe(orderId);
  const auto = await automaticas(cargo);
  assert.ok(auto.length >= 1);
  const r = await cancelar(orderId);
  assert.equal(r.credit_note, null);
  assert.ok(r.units_cancelled.length >= 1, 'estaba en producción');
  const despues = await cargoDe(orderId);
  assert.equal(despues.applied, cargo.applied, 'el anticipo sigue aplicado');
  const ahora = await remanentes();
  for (const a of auto) assert.notEqual(ahora.get(a.payment_id), antes.get(a.payment_id));
  // Cierre: se reversan los pagos aplicados (el cargo recupera su saldo) y Finanzas emite la nota por todo el saldo.
  for (const a of auto) {
    if ((await uno('SELECT reversed_at FROM payments WHERE laboratory_id=$1 AND id=$2', [lab, a.payment_id])).reversed_at === null) await reversar(a.payment_id);
  }
  assert.ok(auto.some(a => a.payment_id === anticipo.payment_id));
  const saldo = (await cargoDe(orderId)).balance;
  ok(await http.post(S.finanzas, '/api/v1/finanzas/notas-credito', {charge_id: cargo.id, amount: saldo, reason: 'Cierre de la prueba AUD-07 · SINTÉTICO',
    expected_account_revision: await revisionCuenta()}), 201);
});

test('DEC-5: Coordinación cancela sin ver el importe de la nota automática (folio sí); quien ve la economía lo recibe', async () => {
  await datos();
  const {orderId} = await capturarOrden(http, S.recepcion, {customerCode: 'CLN-008', patient: 'Paciente DEC-5 cancelación · SINTÉTICO'});
  await aprobarOrden(http, S.coordinador, orderId);
  const cargo = await cargoDe(orderId);
  // Sin aplicaciones (lo que otras pruebas pudieran haber dejado como anticipo se reversa) sale la nota de D28.
  for (const a of await automaticas(cargo)) {
    if ((await uno('SELECT reversed_at FROM payments WHERE laboratory_id=$1 AND id=$2', [lab, a.payment_id])).reversed_at === null) await reversar(a.payment_id);
  }
  const d = ok(await http.get(S.coordinador, `/api/v1/tablero/ordenes/${orderId}`));
  const r = ok(await http.post(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/cancelacion`, {expected_revision: d.revision,
    reason: 'Prueba DEC-5: Coordinación cancela sin ver importes · SINTÉTICO'}));
  assert.match(r.credit_note?.folio ?? '', /^NCR-\d{5}$/);
  assert.equal(r.credit_note.amount, null, 'sin ordenes.economia ni finanzas.leer, el acuse no trae el importe');
  assert.equal((await uno('SELECT amount::text AS a FROM charge_credits WHERE laboratory_id=$1 AND folio=$2', [lab, r.credit_note.folio])).a, cargo.amount,
    'la nota sí es por el total del cargo');
  // La repetición idempotente del mismo acuse a la misma persona tampoco lo trae (se guarda ya proyectado).
  const otra = await http.post(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/cancelacion`, {expected_revision: d.revision,
    reason: 'Prueba DEC-5: Coordinación cancela sin ver importes · SINTÉTICO'}, {key: r.operation_id});
  assert.equal(otra.status, 200, JSON.stringify(otra.body));
  assert.equal(otra.body.credit_note.amount, null);
});
