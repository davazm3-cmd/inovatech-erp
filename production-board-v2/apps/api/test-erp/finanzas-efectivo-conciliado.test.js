import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner, sesion, nuevaApp, cliente, config, USERS, esperarBloqueadas, afirmarEsperaEn} from './helpers.js';
import {operacion} from '../src/semillas/_util.js';

// AUD-02 (decisión de David del 2026-10-06; hallazgo H-16): «mientras el efectivo esté conciliado, el reverso se rechaza con un
// aviso; Finanzas primero usa "Reabrir conciliación", con motivo y registro en la bitácora, y la custodia vuelve a "recibido";
// después se reversa el pago; conciliar bloquea la cuenta del cliente, como los demás comandos de dinero». Migración 073
// (guard_logistics_cash y guard_payment_cash_reconciled). Sobre PostgreSQL real con los comandos reales de Logística › Caja y de
// Finanzas; efectivo y pagos SINTÉTICOS de la clínica de ejemplo CLN-004. Cada prueba termina sin remanentes: los pagos que crea
// quedan reversados (no dejan anticipos que otras pruebas aplicarían al aprobar).
let app, http;
const S = {};
const L = '/api/v1/logistica';
const lab = config.labId;
before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  for (const u of ['admin', 'finanzas', 'logistica', 'direccion']) S[u] = await sesion(u);
});
after(async () => {await app.close(); await owner.end();});

const ok = (r, status = 200) => {assert.equal(r.status, status, JSON.stringify(r.body)); return r.body;};
const uno = async (sql, args = []) => (await owner.query(sql, args)).rows[0];
let CLIENTE, MENSAJERO, CTX;
async function datos() {
  CLIENTE ??= (await uno("SELECT customer_id FROM customer_profiles WHERE laboratory_id=$1 AND code='CLN-004'", [lab])).customer_id;
  MENSAJERO ??= (await uno("SELECT id FROM staff_members WHERE laboratory_id=$1 AND employee_code='MEN-01'", [lab])).id;
  CTX ??= (await uno("SELECT id FROM order_contexts WHERE laboratory_id=$1 AND user_id=$2 AND kind='lab_admin'", [lab, USERS.finanzas])).id;
}
const cuenta = async () => ok(await http.get(S.finanzas, `/api/v1/finanzas/cuentas/${CLIENTE}`));
const fila = async id => ok(await http.get(S.finanzas, `${L}/caja`)).items.find(i => i.id === id);
const pagoEnLista = async folio => ok(await http.get(S.finanzas, `/api/v1/finanzas/pagos?q=${encodeURIComponent(folio)}`)).items.find(p => p.folio === folio);
async function pago(amount) {
  const c = await cuenta();
  return ok(await http.post(S.finanzas, '/api/v1/finanzas/pagos', {context_id: CTX, customer_id: CLIENTE, amount, method: 'efectivo', received_on: c.hoy,
    expected_account_revision: c.revision}), 201);
}
const reversar = async (paymentId, reason = 'Prueba AUD-02: pago registrado por error · SINTÉTICO') =>
  http.post(S.finanzas, `/api/v1/finanzas/pagos/${paymentId}/reverso`, {expected_account_revision: (await cuenta()).revision, reason});
// Efectivo registrado por Logística, entregado a Finanzas y contado por Finanzas (con `contado` distinto, «diferencia»).
async function efectivoRecibido(amount, contado = amount) {
  await datos();
  const x = ok(await http.post(S.logistica, `${L}/caja`, {customer_id: CLIENTE, courier_staff_id: MENSAJERO, amount, note: 'Cobro de prueba AUD-02 · SINTÉTICO'}), 201);
  let it = await fila(x.custody_id);
  ok(await http.post(S.logistica, `${L}/caja/${it.id}/entrega`, {expected_revision: it.revision}));
  it = await fila(x.custody_id);
  ok(await http.post(S.finanzas, `${L}/caja/${it.id}/recepcion`, {expected_revision: it.revision, counted_amount: contado,
    ...(contado === amount ? {} : {difference_reason: 'Faltante de prueba · SINTÉTICO'})}));
  return fila(x.custody_id);
}
async function conciliado(amount, contado = amount) {
  const it = await efectivoRecibido(amount, contado);
  const p = await pago(contado);
  ok(await http.post(S.finanzas, `${L}/caja/${it.id}/conciliacion`, {expected_revision: it.revision, payment_id: p.payment_id}));
  return {custody: await fila(it.id), pago: p};
}
const reabrir = async (who, it, body, opciones) => http.post(who, `${L}/caja/${it.id}/reapertura`, {expected_revision: it.revision, ...body}, opciones);

test('AUD-02: con el efectivo conciliado, el reverso del pago se rechaza (409 EFECTIVO_CONCILIADO) y la base también lo impide; nada cambia', async () => {
  const {custody, pago: p} = await conciliado('321.00');
  assert.equal(custody.status, 'conciliado');
  // La lista de Pagos dice que el pago concilia efectivo de Caja (la pantalla lo avisa antes de intentar el reverso).
  assert.equal((await pagoEnLista(p.folio)).efectivo_conciliado, custody.folio);
  assert.equal(ok(await http.get(S.finanzas, `/api/v1/finanzas/pagos/${p.payment_id}`)).efectivo_conciliado, custody.folio);
  const antes = await cuenta();
  const r = await reversar(p.payment_id);
  assert.equal(r.status, 409, JSON.stringify(r.body));
  assert.equal(r.body.code, 'EFECTIVO_CONCILIADO');
  assert.match(r.body.message, new RegExp(`${custody.folio}.*reabra la conciliación`));
  assert.equal((await uno('SELECT reversed_at FROM payments WHERE laboratory_id=$1 AND id=$2', [lab, p.payment_id])).reversed_at, null);
  assert.equal((await cuenta()).revision, antes.revision, 'la cuenta no avanzó');
  assert.equal((await fila(custody.id)).status, 'conciliado');
  // La base lo repite aunque un error futuro se saltara la revisión del comando (073: guard_payment_cash_reconciled).
  const c = await owner.connect();
  try {
    await c.query('BEGIN');
    const op = await operacion(c, config, {actor: USERS.finanzas, command: 'reversarPago'});
    await assert.rejects(c.query(`UPDATE payments SET reversed_at=clock_timestamp(),reversed_by=$3,reversal_reason='x',reversal_operation_id=$4
      WHERE laboratory_id=$1 AND id=$2`, [lab, p.payment_id, USERS.finanzas, op]), /EFECTIVO_CONCILIADO/);
  } finally {await c.query('ROLLBACK'); c.release();}
  // Cierre: reabrir y reversar (lo prueba la siguiente).
  ok(await reabrir(S.finanzas, await fila(custody.id), {reason: 'Cierre de la prueba AUD-02 · SINTÉTICO'}));
  ok(await reversar(p.payment_id));
});

test('AUD-02: «Reabrir conciliación» exige cobranza, motivo, la revisión vigente y un efectivo conciliado; la base no deja salir de conciliado sin ella', async () => {
  const {custody, pago: p} = await conciliado('222.00');
  const motivo = 'Prueba AUD-02: el pago se registró por error · SINTÉTICO';
  // Permisos: Logística (custodia, sin cobranza) y Dirección (lee Finanzas) reciben 403.
  for (const who of [S.logistica, S.direccion]) assert.equal((await reabrir(who, custody, {reason: motivo})).status, 403);
  // Datos: motivo obligatorio, no vacío y de hasta 500; sin campos extra.
  for (const body of [{}, {reason: ''}, {reason: '   '}, {reason: 'x'.repeat(501)}, {reason: motivo, payment_id: p.payment_id}]) {
    assert.equal((await reabrir(S.finanzas, custody, body)).status, 400, JSON.stringify(body));
  }
  // Revisión vigente.
  const viejo = await reabrir(S.finanzas, {...custody, revision: String(Number(custody.revision) - 1)}, {reason: motivo});
  assert.deepEqual([viejo.status, viejo.body.code], [409, 'REVISION_CAMBIO']);
  // Solo un efectivo conciliado.
  const recibido = await efectivoRecibido('11.00');
  const noConciliado = await reabrir(S.finanzas, recibido, {reason: motivo});
  assert.deepEqual([noConciliado.status, noConciliado.body.code], [409, 'TRANSICION_INVALIDA']);
  // Nada cambió.
  const sigue = await fila(custody.id);
  assert.deepEqual([sigue.status, sigue.payment_folio, sigue.revision, sigue.reapertura], ['conciliado', p.folio, custody.revision, null]);
  // La base: sin el evento de la reapertura de su comando, la custodia no sale de «conciliado».
  const c = await owner.connect();
  try {
    await c.query('BEGIN');
    await assert.rejects(c.query(`UPDATE logistics_cash_custody SET status='recibido',payment_id=NULL,reconciled_at=NULL,reconciled_by=NULL,revision=revision+1
      WHERE laboratory_id=$1 AND id=$2`, [lab, custody.id]), /conciliado/);
    await c.query('ROLLBACK');
    // Con un evento de reapertura de otro comando, tampoco.
    await c.query('BEGIN');
    const op = await operacion(c, config, {actor: USERS.finanzas, command: 'conciliarEfectivo'});
    await c.query(`INSERT INTO logistics_cash_events(laboratory_id,id,custody_id,seq,type,note,payment_id,actor_id,operation_id)
      VALUES($1,$2,$3,(SELECT max(seq)+1 FROM logistics_cash_events WHERE laboratory_id=$1 AND custody_id=$3),'conciliacion_reabierta','x',$4,$5,$6)`,
    [lab, randomUUID(), custody.id, p.payment_id, USERS.finanzas, op]);
    await assert.rejects(c.query(`UPDATE logistics_cash_custody SET status='recibido',payment_id=NULL,reconciled_at=NULL,reconciled_by=NULL,revision=revision+1
      WHERE laboratory_id=$1 AND id=$2`, [lab, custody.id]), /conciliado/);
    await c.query('ROLLBACK');
    // El evento de reapertura exige el pago y el motivo.
    await c.query('BEGIN');
    const op2 = await operacion(c, config, {actor: USERS.finanzas, command: 'reabrirConciliacionEfectivo'});
    await assert.rejects(c.query(`INSERT INTO logistics_cash_events(laboratory_id,id,custody_id,seq,type,note,actor_id,operation_id)
      VALUES($1,$2,$3,99,'conciliacion_reabierta','x',$4,$5)`, [lab, randomUUID(), custody.id, USERS.finanzas, op2]), /logistics_cash_events_reapertura/);
  } finally {await c.query('ROLLBACK').catch(() => {}); c.release();}
  // Cierre.
  ok(await reabrir(S.finanzas, await fila(custody.id), {reason: motivo}));
  ok(await reversar(p.payment_id));
  const r2 = await fila(recibido.id);
  const p2 = await pago('11.00');
  ok(await http.post(S.finanzas, `${L}/caja/${r2.id}/conciliacion`, {expected_revision: r2.revision, payment_id: p2.payment_id}));
  ok(await reabrir(S.finanzas, await fila(r2.id), {reason: motivo}));
  ok(await reversar(p2.payment_id));
});

test('AUD-02: reabrir devuelve el efectivo a «recibido» sin pago, con evento, bitácora e idempotencia; después el reverso procede y Caja lo muestra', async () => {
  const {custody, pago: p} = await conciliado('333.00');
  const motivo = 'Prueba AUD-02: transferencia duplicada · SINTÉTICO';
  const r = await reabrir(S.finanzas, custody, {reason: motivo});
  const acuse = ok(r);
  assert.deepEqual([acuse.status, acuse.payment_folio], ['recibido', p.folio]);
  // Idempotencia: la misma clave con el mismo cuerpo devuelve el mismo acuse sin repetir nada.
  const repetida = ok(await reabrir(S.finanzas, custody, {reason: motivo}, {key: r.key}));
  assert.deepEqual(repetida, acuse);
  const it = await fila(custody.id);
  assert.deepEqual([it.status, it.payment_folio, it.reconciled_at, it.revision], ['recibido', null, null, acuse.revision]);
  assert.deepEqual([it.reapertura.payment_folio, it.reapertura.payment_reversed, it.reapertura.reason], [p.folio, false, motivo]);
  const ev = (await owner.query('SELECT type,payment_id,note FROM logistics_cash_events WHERE laboratory_id=$1 AND custody_id=$2 ORDER BY seq', [lab, custody.id])).rows;
  assert.deepEqual(ev.map(e => e.type), ['registrado', 'entregado_finanzas', 'recibido', 'conciliado', 'conciliacion_reabierta']);
  assert.deepEqual([ev[4].payment_id, ev[4].note], [p.payment_id, motivo]);
  const bit = await uno(`SELECT actor_id,data FROM audit_entries WHERE laboratory_id=$1 AND entity_id=$2 AND action='conciliacion_reabierta'`, [lab, custody.id]);
  assert.deepEqual([bit.actor_id, bit.data.pago, bit.data.motivo, bit.data.estado], [USERS.finanzas, p.folio, motivo, 'recibido']);
  // La lista de Pagos ya no lo da por conciliado; el reverso procede.
  assert.equal((await pagoEnLista(p.folio)).efectivo_conciliado, null);
  ok(await reversar(p.payment_id));
  // Caja dice que el pago que se desvinculó quedó reversado.
  assert.equal((await fila(custody.id)).reapertura.payment_reversed, true);
  // Un pago reversado no concilia (el comando y la base).
  const ahora = await fila(custody.id);
  const conReversado = await http.post(S.finanzas, `${L}/caja/${ahora.id}/conciliacion`, {expected_revision: ahora.revision, payment_id: p.payment_id});
  assert.deepEqual([conReversado.status, conReversado.body.code], [422, 'PAGO_NO_VALIDO']);
  const c = await owner.connect();
  try {
    await c.query('BEGIN');
    await assert.rejects(c.query(`UPDATE logistics_cash_custody SET status='conciliado',payment_id=$3,reconciled_at=clock_timestamp(),reconciled_by=$4,revision=revision+1
      WHERE laboratory_id=$1 AND id=$2`, [lab, custody.id, p.payment_id, USERS.finanzas]), /PAGO_NO_VALIDO/);
  } finally {await c.query('ROLLBACK'); c.release();}
  // El efectivo se concilia con el pago correcto y se puede reabrir otra vez (la última reapertura es la que se muestra).
  const bueno = await pago('333.00');
  ok(await http.post(S.finanzas, `${L}/caja/${ahora.id}/conciliacion`, {expected_revision: ahora.revision, payment_id: bueno.payment_id}));
  const otra = await fila(custody.id);
  assert.deepEqual([otra.status, otra.payment_folio], ['conciliado', bueno.folio]);
  assert.equal(otra.reapertura.payment_folio, p.folio, 'conserva la reapertura anterior como historia');
  ok(await reabrir(S.finanzas, otra, {reason: 'Cierre de la prueba AUD-02 · SINTÉTICO'}));
  assert.equal((await fila(custody.id)).reapertura.payment_folio, bueno.folio);
  ok(await reversar(bueno.payment_id));
});

test('AUD-02: el efectivo con diferencia vuelve a «diferencia» al reabrir (el estado que tenía antes de conciliar)', async () => {
  const {custody, pago: p} = await conciliado('150.00', '140.00');
  assert.equal(custody.status, 'conciliado');
  const acuse = ok(await reabrir(S.finanzas, custody, {reason: 'Prueba AUD-02 con diferencia · SINTÉTICO'}));
  assert.equal(acuse.status, 'diferencia');
  const it = await fila(custody.id);
  assert.deepEqual([it.status, it.counted_amount, it.difference_reason, it.payment_folio], ['diferencia', '140.00', 'Faltante de prueba · SINTÉTICO', null]);
  ok(await reversar(p.payment_id));
});

test('AUD-02: conciliar bloquea primero la cuenta del cliente (como reversar): espera a quien la tiene y después concluye', async () => {
  const it = await efectivoRecibido('77.00');
  const p = await pago('77.00');
  const c = await owner.connect();
  let conciliacion;
  try {
    await c.query('BEGIN');
    await c.query('SELECT 1 FROM customer_account_state WHERE laboratory_id=$1 AND customer_id=$2 FOR UPDATE', [lab, CLIENTE]);
    const s = await sesion('finanzas');
    conciliacion = http.post(s, `${L}/caja/${it.id}/conciliacion`, {expected_revision: it.revision, payment_id: p.payment_id});
    const [espera] = await esperarBloqueadas(e => /customer_account_state/.test(e.query), {que: 'conciliaciones esperando la cuenta del cliente'});
    afirmarEsperaEn(espera, {sentencia: /customer_account_state/, tabla: 'customer_account_state'}, 'la conciliación');
    // La custodia no está bloqueada todavía: la cuenta va primero.
    const libre = await owner.query('SELECT 1 FROM logistics_cash_custody WHERE laboratory_id=$1 AND id=$2 FOR UPDATE NOWAIT', [lab, it.id]).then(() => true, () => false);
    assert.equal(libre, true, 'la custodia sigue libre mientras la conciliación espera la cuenta');
  } finally {await c.query('ROLLBACK'); c.release();}
  assert.equal(ok(await conciliacion).status, 'conciliado');
  ok(await reabrir(S.finanzas, await fila(it.id), {reason: 'Cierre de la prueba AUD-02 · SINTÉTICO'}));
  ok(await reversar(p.payment_id));
});
