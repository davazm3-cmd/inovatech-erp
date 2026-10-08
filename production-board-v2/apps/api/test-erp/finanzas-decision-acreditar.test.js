import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner, sesion, nuevaApp, cliente, capturarOrden, aprobarOrden, config} from './helpers.js';

// AUD-74 (decisión de David del 2026-10-08): «"Se acredita" pide cobranza Y facturar: quien emite notas de crédito sigue siendo
// quien tiene ese permiso. "Se cobra" sigue solo con cobranza». Sobre PostgreSQL real con los comandos reales (aprobación, pago de
// Finanzas, cancelación, decisión y reversión de cobranza); órdenes nuevas de la clínica de ejemplo CLN-008 con paciente
// «· SINTÉTICO». Las personas de prueba se crean como lo haría el administrador (rol con permisos de laboratorio), con nombre
// «· SINTÉTICO», y al terminar se les retira el rol y se desactivan (con cobranza serían responsables posibles de los casos de
// cobranza de las pruebas que siguen). Cada «se cobra» de la prueba se revierte y se acredita al terminar (AUD-81): su venta
// (AUD-71) queda en cero para las pruebas que siguen.
let app, http;
const S = {};
const lab = config.labId;
const tz = config.laboratoryTimezone;
const CLIENTE = 'CLN-008';
const sufijo = randomUUID().slice(0, 6).toUpperCase();

const creados = [];
async function usuarioCon(nombre, permisos) {
  const uid = randomUUID(), rid = randomUUID();
  creados.push(uid);
  await owner.query('INSERT INTO users(laboratory_id,id,display_name) VALUES($1,$2,$3)', [lab, uid, `${nombre} ${sufijo} · SINTÉTICO`]);
  await owner.query('INSERT INTO roles(laboratory_id,id,label) VALUES($1,$2,$3)', [lab, rid, `${nombre} ${sufijo}`]);
  for (const p of permisos) {
    await owner.query("INSERT INTO role_permissions(id,laboratory_id,role_id,permission,scope,dentist_id) VALUES($1,$2,$3,$4,'laboratorio',NULL)", [randomUUID(), lab, rid, p]);
  }
  await owner.query('INSERT INTO user_roles(laboratory_id,user_id,role_id) VALUES($1,$2,$3)', [lab, uid, rid]);
  return sesion(uid);
}

before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  for (const u of ['admin', 'finanzas', 'recepcion', 'coordinador', 'direccion']) S[u] = await sesion(u);
  S.cobranza = await usuarioCon('Cobranza sin facturar', ['finanzas.leer', 'finanzas.cobranza']);
  S.facturar = await usuarioCon('Facturar sin cobranza', ['finanzas.leer', 'finanzas.facturar']);
});
after(async () => {
  await owner.query('DELETE FROM user_roles WHERE laboratory_id=$1 AND user_id=ANY($2::uuid[])', [lab, creados]);
  await owner.query('UPDATE users SET active=false WHERE laboratory_id=$1 AND id=ANY($2::uuid[])', [lab, creados]);
  await app.close(); await owner.end();
});

const ok = (r, status = 200) => {assert.equal(r.status, status, JSON.stringify(r.body)); return r.body;};
const uno = async (sql, args = []) => (await owner.query(sql, args)).rows[0];
const hoy = async () => (await uno('SELECT (clock_timestamp() AT TIME ZONE $1)::date::text AS d', [tz])).d;
const cuentaDe = async id => ok(await http.get(S.finanzas, `/api/v1/finanzas/cuentas/${id}`));
const decidir = (who, chargeId, body, opciones) => http.post(who, `/api/v1/finanzas/cargos/${chargeId}/decision`, body, opciones);
const revertir = (who, decisionId, body, opciones) => http.post(who, `/api/v1/finanzas/decisiones-cobranza/${decisionId}/reversion`, body, opciones);

// Orden de CLN-008 aprobada sin llegar a producción, con un pago de Finanzas de 100.00 aplicado y cancelada: por decidir.
async function porDecidir() {
  const cli = await uno(`SELECT cu.id FROM customers cu JOIN customer_profiles cp ON (cp.laboratory_id,cp.customer_id)=(cu.laboratory_id,cu.id)
    WHERE cu.laboratory_id=$1 AND cp.code=$2`, [lab, CLIENTE]);
  const {orderId} = await capturarOrden(http, S.recepcion, {customerCode: CLIENTE, patient: 'Paciente AUD-74 · SINTÉTICO'});
  await aprobarOrden(http, S.coordinador, orderId);
  const cargo = await uno("SELECT id,folio,amount::text AS importe FROM charges WHERE laboratory_id=$1 AND order_id=$2 AND kind='orden'", [lab, orderId]);
  const ctx = ok(await http.get(S.finanzas, '/api/v1/finanzas/contadores')).contextos_pago[0].context_id;
  ok(await http.post(S.finanzas, '/api/v1/finanzas/pagos', {context_id: ctx, customer_id: cli.id, amount: '100.00', method: 'efectivo', received_on: await hoy(),
    expected_account_revision: (await cuentaDe(cli.id)).revision, applications: [{charge_id: cargo.id, amount: '100.00'}]}), 201);
  const d = ok(await http.get(S.admin, `/api/v1/tablero/ordenes/${orderId}`));
  const can = ok(await http.post(S.admin, `/api/v1/tablero/ordenes/${orderId}/cancelacion`, {expected_revision: d.revision, reason: 'Prueba AUD-74 · SINTÉTICO'}));
  assert.equal(can.credit_note, null, 'con un pago aplicado decide cobranza');
  return {orderId, cliente: cli, cargo};
}
// Lo que escribe la base sobre un cargo y una cuenta: decisiones, notas de crédito, revisión de la cuenta y entradas de bitácora.
const huella = async (o, key) => uno(`SELECT (SELECT count(*) FROM collection_decisions WHERE laboratory_id=$1 AND charge_id=$2)::int AS decisiones,
    (SELECT count(*) FROM charge_credits WHERE laboratory_id=$1 AND charge_id=$2)::int AS notas,
    (SELECT revision::text FROM customer_account_state WHERE laboratory_id=$1 AND customer_id=$3) AS revision,
    (SELECT count(*) FROM operations WHERE laboratory_id=$1 AND operation_id=$4)::int AS operaciones,
    (SELECT count(*) FROM audit_entries WHERE laboratory_id=$1 AND operation_id=$4)::int AS bitacora`, [lab, o.cargo.id, o.cliente.id, key]);

test('AUD-74: «se acredita» sin facturar responde 403 y no escribe nada; con cobranza y facturar emite la nota', async () => {
  const o = await porDecidir();
  const motivo = 'Prueba AUD-74: se acredita el saldo · SINTÉTICO';
  // Negativo: cobranza sin facturar no acredita. 403 antes de reservar la clave: ni operación, ni nota, ni decisión, ni bitácora,
  // y la cuenta conserva su revisión.
  const rev = (await cuentaDe(o.cliente.id)).revision;
  const key = randomUUID();
  const r = await decidir(S.cobranza, o.cargo.id, {decision: 'se_acredita', reason: motivo, expected_account_revision: rev}, {key});
  assert.deepEqual([r.status, r.body.code], [403, 'NO_AUTORIZADO'], JSON.stringify(r.body));
  assert.match(r.body.message, /facturar/, 'el rechazo dice que falta el permiso de facturar');
  assert.deepEqual(await huella(o, key), {decisiones: 0, notas: 0, revision: rev, operaciones: 0, bitacora: 0}, 'no escribe nada');
  // Facturar sin cobranza tampoco decide (la decisión es de cobranza).
  const sinCobranza = await decidir(S.facturar, o.cargo.id, {decision: 'se_acredita', reason: motivo, expected_account_revision: rev});
  assert.equal(sinCobranza.status, 403);
  // La clave rechazada no quedó consumida: la misma persona la usa para lo que sí puede («se cobra»), que no dependía de facturar.
  const cobra = ok(await decidir(S.cobranza, o.cargo.id, {decision: 'se_cobra', reason: 'Prueba AUD-74: se cobra con cobranza · SINTÉTICO',
    expected_account_revision: rev}, {key}), 201);
  assert.deepEqual([cobra.decision, cobra.credit_folio], ['se_cobra', null], '«se cobra» sigue solo con cobranza');
  // Cobranza sin facturar también revierte su «se cobra» (AUD-81 pide solo cobranza); el saldo vuelve a por decidir.
  const rv = ok(await revertir(S.cobranza, cobra.decision_id, {reason: 'Prueba AUD-74: se revierte para acreditar · SINTÉTICO',
    expected_account_revision: cobra.account_revision}), 201);
  assert.equal(rv.por_decidir, true);
  // Positivo: con cobranza y facturar (Finanzas) «se acredita» emite la nota por todo el saldo.
  const acr = ok(await decidir(S.finanzas, o.cargo.id, {decision: 'se_acredita', reason: motivo, expected_account_revision: rv.account_revision}), 201);
  assert.ok(/^NCR-\d+$/.test(acr.credit_folio) && acr.charge_balance === '0.00', JSON.stringify(acr));
  assert.equal((await uno('SELECT count(*)::int AS n FROM charge_credits WHERE laboratory_id=$1 AND charge_id=$2 AND created_by=$3', [lab, o.cargo.id, S.finanzas.user])).n, 1);
});

test('AUD-74: el servidor dice quién puede elegir «se acredita» (solo presentación) y el comando lo vuelve a exigir', async () => {
  const leer = async who => {
    const a = ok(await http.get(who, '/api/v1/finanzas/aging'));
    const k = ok(await http.get(who, '/api/v1/finanzas/contadores'));
    return [a.puede_decidir, a.puede_acreditar, k.puede.cobranza, k.puede.acreditar];
  };
  assert.deepEqual(await leer(S.finanzas), [true, true, true, true], 'cobranza y facturar');
  assert.deepEqual(await leer(S.cobranza), [true, false, true, false], 'cobranza sin facturar: decide «se cobra», no acredita');
  assert.deepEqual(await leer(S.facturar), [false, false, false, false], 'facturar sin cobranza: no decide');
  assert.deepEqual(await leer(S.direccion), [false, false, false, false], 'solo lectura');
  // Aunque la pantalla no le ofrezca la opción, el comando la rechaza si alguien la pide.
  const o = await porDecidir();
  const r = await decidir(S.cobranza, o.cargo.id, {decision: 'se_acredita', reason: 'Prueba AUD-74 directa · SINTÉTICO',
    expected_account_revision: (await cuentaDe(o.cliente.id)).revision});
  assert.equal(r.status, 403);
  // Cierre: Finanzas acredita (sin saldo por decidir para las pruebas siguientes).
  ok(await decidir(S.finanzas, o.cargo.id, {decision: 'se_acredita', reason: 'Cierre de la prueba AUD-74 · SINTÉTICO',
    expected_account_revision: (await cuentaDe(o.cliente.id)).revision}), 201);
});
