import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner, sesion, nuevaApp, cliente, capturarOrden, aprobarOrden, config, USERS} from './helpers.js';
import {compensarCargoCancelacionCaptura} from '../src/dominio/captura-cancelacion-integracion.js';

// P2-1 (David, 2026-12-08): «Solo alguien de Finanzas» emite la nota de crédito. Cuando quien cancela una orden antes de producción
// no puede acreditar (cobranza y facturar), el cargo no recibe la nota automática: su saldo queda «por decidir», Finanzas recibe el
// aviso y la emite con «se acredita». Quien sí puede (Administración) la sigue dejando sola, como en D28.
let app, http;
const S = {};
const lab = config.labId;
before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  for (const u of ['admin', 'finanzas', 'recepcion', 'coordinador']) S[u] = await sesion(u);
});
after(async () => {await app.close(); await owner.end();});

const ok = (r, status = 200) => {assert.equal(r.status, status, JSON.stringify(r.body)); return r.body;};
const uno = async (sql, args = []) => (await owner.query(sql, args)).rows[0];
const notas = async cargoId => Number((await uno('SELECT count(*) AS n FROM charge_credits WHERE laboratory_id=$1 AND charge_id=$2', [lab, cargoId])).n);
const cargoDe = orderId => uno(`SELECT ch.id,ch.folio,ch.customer_id,ch.amount::numeric(14,2)::text AS amount FROM charges ch
  WHERE ch.laboratory_id=$1 AND ch.order_id=$2 AND ch.kind='orden'`, [lab, orderId]);
async function ordenConCargo(paciente) {
  const {orderId} = await capturarOrden(http, S.recepcion, {customerCode: 'CLN-008', patient: `${paciente} · SINTÉTICO`});
  await aprobarOrden(http, S.coordinador, orderId);
  const cargo = await cargoDe(orderId);
  assert.ok(cargo, 'la aprobación creó el cargo');
  return {orderId, cargo};
}
async function cancelar(quien, orderId) {
  const d = ok(await http.get(quien, `/api/v1/tablero/ordenes/${orderId}`));
  return ok(await http.post(quien, `/api/v1/tablero/ordenes/${orderId}/cancelacion`, {expected_revision: d.revision,
    reason: 'Prueba P2-1: el paciente no volvió · SINTÉTICO'}));
}

test('P2-1 · Recepción cancela antes de producción: sin nota automática, el saldo queda por decidir y Finanzas la emite', async () => {
  const {orderId, cargo} = await ordenConCargo('Paciente P2-1 Recepción');
  const r = await cancelar(S.recepcion, orderId);
  assert.equal(r.credit_note, null, 'Recepción no emite la nota');
  assert.equal(await notas(cargo.id), 0);
  const aviso = await uno(`SELECT body,audience_permission FROM notifications WHERE laboratory_id=$1 AND kind='finanzas.orden_cancelada'
    AND entity_id=$2 ORDER BY created_at DESC LIMIT 1`, [lab, orderId]);
  assert.equal(aviso.audience_permission, 'finanzas.cobranza');
  const aplicado = (await uno('SELECT coalesce(sum(amount),0)::numeric(14,2)::text AS a FROM payment_applications WHERE laboratory_id=$1 AND charge_id=$2',
    [lab, cargo.id])).a;
  // Las pruebas de anticipos reversan los suyos al terminar: el cargo nace sin pagos aplicados.
  assert.equal(aplicado, '0.00');
    assert.match(aviso.body, /queda por decidir\. Finanzas emite la nota de crédito/);
    const est = ok(await http.get(S.admin, `/api/v1/tablero/ordenes/${orderId}`)).economy?.payment_status;
    assert.equal(est, 'por-decidir');
    // Finanzas la emite con «se acredita».
    const rev = ok(await http.get(S.finanzas, `/api/v1/finanzas/cuentas/${cargo.customer_id}`)).revision;
    const d = ok(await http.post(S.finanzas, `/api/v1/finanzas/cargos/${cargo.id}/decision`, {decision: 'se_acredita',
      reason: 'Prueba P2-1: Finanzas acredita · SINTÉTICO', expected_account_revision: rev}), 201);
    assert.ok(d.credit_folio, 'la nota la emite Finanzas');
    assert.equal(await notas(cargo.id), 1);
});

test('P2-1 · Administración (puede acreditar) sigue dejando la nota automática al cancelar antes de producción', async () => {
  const {orderId, cargo} = await ordenConCargo('Paciente P2-1 Administración');
  const aplicado = (await uno('SELECT coalesce(sum(amount),0)::numeric(14,2)::text AS a FROM payment_applications WHERE laboratory_id=$1 AND charge_id=$2',
    [lab, cargo.id])).a;
  assert.equal(aplicado, '0.00');
  const r = await cancelar(S.admin, orderId);
  assert.ok(r.credit_note?.folio, 'nota automática de D28');
  assert.equal(await notas(cargo.id), 1);
});

// Camino de Captura y del portal (cancelarOrdenCapturaIntegrada → compensarCargoCancelacionCaptura), con la sesión que llega:
// sin permisos de Finanzas, con uno solo de los dos y con ambos. Dentro de una transacción que se deshace.
const grants = (...permisos) => permisos.map(permission => ({permission, scope: 'laboratorio'}));
async function compensarComo(auth) {
  const {orderId, cargo} = await ordenConCargo('Paciente P2-1 Captura');
  const c = await owner.connect();
  try {
    await c.query('BEGIN');
    const key = randomUUID();
    await c.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash) VALUES($1,$2,$3,'cancelarOrdenCaptura','p2-1-SINTETICO')",
      [lab, auth.user_id, key]);
    const r = await compensarCargoCancelacionCaptura(c, config, {orderId, auth, key, reason: 'Prueba P2-1 por Captura · SINTÉTICO'});
    const n = Number((await c.query('SELECT count(*) AS n FROM charge_credits WHERE laboratory_id=$1 AND charge_id=$2', [lab, cargo.id])).rows[0].n);
    const aviso = (await c.query(`SELECT body,audience_permission FROM notifications WHERE laboratory_id=$1 AND kind='finanzas.orden_cancelada' AND entity_id=$2`,
      [lab, orderId])).rows;
    return {r, n, aviso};
  } finally {await c.query('ROLLBACK'); c.release();}
}

test('P2-1 · por Captura o el portal, sin los dos permisos de Finanzas no sale la nota y Finanzas recibe el aviso', async () => {
  for (const permisos of [['ordenes.cancelar'], ['ordenes.cancelar', 'finanzas.facturar'], ['ordenes.cancelar', 'finanzas.cobranza']]) {
    const {r, n, aviso} = await compensarComo({user_id: USERS.recepcion, grants: grants(...permisos)});
    assert.equal(r.credit, null, permisos.join(','));
    assert.equal(n, 0, permisos.join(','));
    assert.equal(aviso.length, 1, JSON.stringify(aviso));
    assert.equal(aviso[0].audience_permission, 'finanzas.cobranza');
    assert.match(aviso[0].body, /queda por decidir\. Finanzas emite la nota de crédito/);
  }
});

test('P2-1 · por Captura, con cobranza y facturar sí sale la nota automática', async () => {
  const {r, n, aviso} = await compensarComo({user_id: USERS.admin, grants: grants('ordenes.cancelar', 'finanzas.cobranza', 'finanzas.facturar')});
  assert.match(r.credit?.folio ?? '', /^NCR-\d{5}$/);
  assert.equal(n, 1);
  assert.equal(aviso.length, 0, 'con la nota emitida no hay nada por decidir');
});
