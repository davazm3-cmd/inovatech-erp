import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner, USERS, config} from './helpers.js';

// Utilidades de las pruebas de AUD-72 y AUD-73 (vencidos-aprobacion.test.js, vencidos-dentistas.test.js y
// tests/erp-vencidos-dentistas.e2e.mjs). Solo sobre la base de prueba del arnés (helpers.js lo exige).
const lab = config.labId;
const tz = config.laboratoryTimezone;
const ok = (r, status = 200) => {assert.equal(r.status, status, JSON.stringify(r.body)); return r.body;};
const uno = async (sql, args = []) => (await owner.query(sql, args)).rows[0];
export const hoy = async () => (await uno('SELECT (clock_timestamp() AT TIME ZONE $1)::date::text AS d', [tz])).d;

// Saldo de un cargo (alias ch) para los oráculos: importe − pagos aplicados − notas de crédito.
export const SALDO = `ch.amount-coalesce((SELECT sum(a.amount) FROM payment_applications a WHERE a.laboratory_id=ch.laboratory_id AND a.charge_id=ch.id),0)
  -coalesce((SELECT sum(x.amount) FROM charge_credits x WHERE x.laboratory_id=ch.laboratory_id AND x.charge_id=ch.id),0)`;

// Clínica nueva, sin cargos ni pagos: su único vencido es el que crea la prueba, sea cual sea el orden de la suite (las clínicas
// de la semilla acumulan cargos, vencidos y anticipos de otras pruebas). Se da de alta con el comando real (Atención a clientes),
// activa, con un doctor activo de la semilla y las vistas de portal indicadas. Su contexto de captura de Recepción no tiene
// comando (la semilla lo crea para cada cliente de ejemplo, 020_clientes.js): lo escribe el dueño en esta base desechable.
export async function clinicaNueva(http, recepcion, {etiqueta, visibilidad = ['ordenes']}) {
  const doc = await uno(`SELECT d.id FROM dentists d JOIN dentist_profiles dp ON (dp.laboratory_id,dp.dentist_id)=(d.laboratory_id,d.id)
    WHERE d.laboratory_id=$1 AND d.active AND dp.code LIKE 'DOC-%' ORDER BY dp.code DESC LIMIT 1`, [lab]);
  assert.ok(doc, 'un doctor de ejemplo activo');
  const code = `VEN-${randomUUID().slice(0, 8).toUpperCase()}`;
  const nombre = `Clínica ${etiqueta} ${code} · SINTÉTICA`;
  const r = ok(await http.post(recepcion, '/api/v1/dentistas/clientes', {nombre, codigo: code, estado: 'activo', canales: ['email'], dentistas: [doc.id],
    portal: {visibilidad, quien_crea: 'dentistas', quien_aprueba: 'laboratorio'}}), 201);
  const ctx = randomUUID();
  await owner.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id) VALUES($1,$2,$3,'lab_staff',$4)", [lab, ctx, USERS.recepcion, r.customer_id]);
  await owner.query("INSERT INTO order_context_grants(laboratory_id,context_id,permission) VALUES($1,$2,'orders.create'),($1,$2,'orders.read')", [lab, ctx]);
  return {id: r.customer_id, code, nombre};
}

export const cargoDe = orderId => uno(`SELECT ch.id,ch.folio,ch.amount::text AS importe,oa.folio AS orden FROM charges ch
  JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(ch.laboratory_id,ch.order_id) WHERE ch.laboratory_id=$1 AND ch.order_id=$2 AND ch.kind='orden'`, [lab, orderId]);
export const cuenta = async (http, finanzas, customerId) => ok(await http.get(finanzas, `/api/v1/finanzas/cuentas/${customerId}`));

// Pago en efectivo de Finanzas (comando real) aplicado a un cargo.
export async function pagar(http, finanzas, customerId, chargeId, amount) {
  const ctx = ok(await http.get(finanzas, '/api/v1/finanzas/contadores')).contextos_pago[0].context_id;
  ok(await http.post(finanzas, '/api/v1/finanzas/pagos', {context_id: ctx, customer_id: customerId, amount, method: 'efectivo', received_on: await hoy(),
    expected_account_revision: (await cuenta(http, finanzas, customerId)).revision, applications: [{charge_id: chargeId, amount}]}), 201);
}
// Cancelación de la orden (comando real de Administración).
export async function cancelar(http, admin, orderId, reason) {
  const d = ok(await http.get(admin, `/api/v1/tablero/ordenes/${orderId}`));
  return ok(await http.post(admin, `/api/v1/tablero/ordenes/${orderId}/cancelacion`, {expected_revision: d.revision, reason}));
}
// «Se cobra» de cobranza (comando real, AUD-69) sobre el cargo de una orden cancelada por decidir.
export async function seCobra(http, finanzas, customerId, chargeId, reason) {
  return ok(await http.post(finanzas, `/api/v1/finanzas/cargos/${chargeId}/decision`, {decision: 'se_cobra', reason,
    expected_account_revision: (await cuenta(http, finanzas, customerId)).revision}), 201);
}
// El cargo se emitió hace 100 días y venció hace 70: SQL de dueño en la base del arnés, solo en esta transacción y con los
// disparadores suspendidos (como finanzas-vencidos-por-decidir.test.js).
export async function atrasar(chargeId) {
  const c = await owner.connect();
  try {
    await c.query('BEGIN');
    await c.query('SET LOCAL session_replication_role = replica');
    const r = await c.query(`UPDATE charges SET issued_on=$3::date-100,due_date=$3::date-70,created_at=(($3::date-100)::timestamp+time '09:00') AT TIME ZONE $4
      WHERE laboratory_id=$1 AND id=$2`, [lab, chargeId, await hoy(), tz]);
    assert.equal(r.rowCount, 1);
    await c.query('COMMIT');
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally {c.release();}
}
