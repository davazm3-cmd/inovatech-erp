import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {owner, sesion, nuevaApp, cliente, capturarOrden, aprobarOrden, config} from './helpers.js';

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
  // Sin pagos aplicados (CLN-008 puede traer anticipos de otras pruebas: se mide lo que quede aplicado).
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
  {
    assert.match(aviso.body, /queda por decidir\. Finanzas emite la nota de crédito/);
    const est = ok(await http.get(S.admin, `/api/v1/tablero/ordenes/${orderId}`)).economy?.payment_status;
    assert.equal(est, 'por-decidir');
    // Finanzas la emite con «se acredita».
    const rev = ok(await http.get(S.finanzas, `/api/v1/finanzas/cuentas/${cargo.customer_id}`)).revision;
    const d = ok(await http.post(S.finanzas, `/api/v1/finanzas/cargos/${cargo.id}/decision`, {decision: 'se_acredita',
      reason: 'Prueba P2-1: Finanzas acredita · SINTÉTICO', expected_account_revision: rev}), 201);
    assert.ok(d.credit_folio, 'la nota la emite Finanzas');
    assert.equal(await notas(cargo.id), 1);
  }
});

test('P2-1 · Administración (puede acreditar) sigue dejando la nota automática al cancelar antes de producción', async () => {
  const {orderId, cargo} = await ordenConCargo('Paciente P2-1 Administración');
  const aplicado = (await uno('SELECT coalesce(sum(amount),0)::numeric(14,2)::text AS a FROM payment_applications WHERE laboratory_id=$1 AND charge_id=$2',
    [lab, cargo.id])).a;
  assert.equal(aplicado, '0.00');
  const r = await cancelar(S.admin, orderId);
  {
    assert.ok(r.credit_note?.folio, 'nota automática de D28');
    assert.equal(await notas(cargo.id), 1);
  }
});
