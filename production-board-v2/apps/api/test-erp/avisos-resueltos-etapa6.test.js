import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner, sesion, nuevaApp, cliente, capturarOrden, aprobarOrden, config, USERS} from './helpers.js';

// AUD-115 (decisión de David del 2026-10-08; mecanismo de AUD-96, migración 071), sobre PostgreSQL real con los comandos reales:
//  · «Orden … regresada a revisión» (AUD-105, T19) se resuelve al aprobar o al devolver otra vez la orden;
//  · «Conciliación de CJ-… reabierta» (AUD-108) se resuelve al volver a conciliar ese efectivo;
//  · resuelto se ve leído para todos, también para quien recibe el permiso de su audiencia después; no se borra nada. El aviso de
//    otra orden u otro efectivo no se toca.
// Datos SINTÉTICOS: órdenes de la clínica de ejemplo CLN-001; efectivo y pagos de CLN-004 (cada prueba deja el pago reversado).
let app, http;
const S = {};
const lab = config.labId;
const L = '/api/v1/logistica';
const sufijo = randomUUID().slice(0, 6).toUpperCase();
const REGRESADA = 'orden.regresada_revision', REABIERTA = 'logistica.conciliacion_reabierta';
const ok = (r, status = 200) => {assert.equal(r.status, status, JSON.stringify(r.body)); return r.body;};
const uno = async (sql, args = []) => (await owner.query(sql, args)).rows[0];
const creados = [];

// Usuario sintético con un rol propio (solo los permisos indicados).
async function usuarioCon(nombre, permisos) {
  const uid = randomUUID(), rid = randomUUID();
  await owner.query('INSERT INTO users(laboratory_id,id,display_name) VALUES($1,$2,$3)', [lab, uid, `${nombre} ${sufijo} · SINTÉTICO`]);
  await owner.query('INSERT INTO roles(laboratory_id,id,label) VALUES($1,$2,$3)', [lab, rid, `${nombre} ${randomUUID().slice(0, 4)} ${sufijo}`]);
  for (const p of permisos) {
    await owner.query("INSERT INTO role_permissions(id,laboratory_id,role_id,permission,scope,dentist_id) VALUES($1,$2,$3,$4,'laboratorio',NULL)", [randomUUID(), lab, rid, p]);
  }
  await owner.query('INSERT INTO user_roles(laboratory_id,user_id,role_id) VALUES($1,$2,$3)', [lab, uid, rid]);
  creados.push(uid);
  return sesion(uid);
}
before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  for (const u of ['admin', 'coordinador', 'recepcion', 'finanzas', 'logistica']) S[u] = await sesion(u);
});
// Sin remanentes: las personas de esta prueba dejan de tener su rol (otras pruebas listan quién revisa órdenes o concilia).
after(async () => {
  for (const uid of creados) await owner.query('DELETE FROM user_roles WHERE laboratory_id=$1 AND user_id=$2', [lab, uid]);
  await app.close(); await owner.end();
});

// Lo que ve una sesión en su panel de avisos de un tipo y una entidad: [{id, read}].
const panel = async (who, kind, entityId) => ok(await http.get(who, '/api/v1/avisos?limit=100')).items
  .filter(n => n.kind === kind && n.entity_id === entityId).map(n => ({id: n.id, read: n.read}));
const resueltos = async (kind, entityId) => (await uno(`SELECT count(*)::int AS n FROM notification_resolutions r JOIN notifications n
  ON (n.laboratory_id,n.id)=(r.laboratory_id,r.notification_id) WHERE n.laboratory_id=$1 AND n.kind=$2 AND n.entity_id=$3`, [lab, kind, entityId])).n;
const cuantos = async (kind, entityId) => (await uno('SELECT count(*)::int AS n FROM notifications WHERE laboratory_id=$1 AND kind=$2 AND entity_id=$3', [lab, kind, entityId])).n;

// ── Orden regresada a revisión ─────────────────────────────────────────────────────────────────────────────────────────────
const detalle = async orderId => ok(await http.get(S.coordinador, `/api/v1/tablero/ordenes/${orderId}`));
const devolver = async orderId => ok(await http.post(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/revision`, {expected_revision: (await detalle(orderId)).revision,
  observations: `Falta el color (prueba AUD-115 ${sufijo}) · SINTÉTICO`}));
const regresar = async orderId => ok(await http.post(S.admin, `/api/v1/tablero/ordenes/${orderId}/regreso-revision`, {expected_revision: (await detalle(orderId)).revision,
  reason: `Se devolvió por error (prueba AUD-115 ${sufijo}) · SINTÉTICO`}));
async function regresada(paciente) {
  const o = await capturarOrden(http, S.recepcion, {customerCode: 'CLN-001', patient: `${paciente} ${sufijo} · SINTÉTICO`});
  await devolver(o.orderId);
  await regresar(o.orderId);
  return o.orderId;
}

test('AUD-115: «Orden … regresada a revisión» queda leída para todos al aprobar la orden, también para quien recibe el permiso después; la de otra orden sigue sin leer', async () => {
  const revisor = await usuarioCon('Revisa órdenes antes', ['ordenes.leer', 'ordenes.revisar']);
  const A = await regresada('Paciente AUD-115 aprobar');
  const B = await regresada('Paciente AUD-115 otra orden');
  // Sin resolver: sin leer para quien revisa órdenes (Coordinación y la persona sintética).
  for (const who of [S.coordinador, revisor]) {
    assert.deepEqual((await panel(who, REGRESADA, A)).map(x => x.read), [false]);
    assert.deepEqual((await panel(who, REGRESADA, B)).map(x => x.read), [false]);
  }
  await aprobarOrden(http, S.coordinador, A);
  // Resuelto: leído para todos, sin borrar el aviso.
  assert.equal(await cuantos(REGRESADA, A), 1, 'no se borra nada');
  assert.equal(await resueltos(REGRESADA, A), 1);
  for (const who of [S.coordinador, revisor]) assert.deepEqual((await panel(who, REGRESADA, A)).map(x => x.read), [true]);
  // Quien recibe el permiso después de la resolución también lo ve leído.
  const despues = await usuarioCon('Revisa órdenes después', ['ordenes.leer', 'ordenes.revisar']);
  assert.deepEqual((await panel(despues, REGRESADA, A)).map(x => x.read), [true]);
  // El de la otra orden no se toca: sigue sin leer, también para quien llegó después.
  assert.equal(await resueltos(REGRESADA, B), 0);
  for (const who of [S.coordinador, revisor, despues]) assert.deepEqual((await panel(who, REGRESADA, B)).map(x => x.read), [false]);
});

test('AUD-115: al devolver otra vez la orden, «regresada a revisión» queda leída para todos; un rechazo (revisión vencida) no la resuelve', async () => {
  const A = await regresada('Paciente AUD-115 devolver');
  // Negativo: una devolución rechazada (revisión vieja) no resuelve el aviso.
  const vieja = String(Number((await detalle(A)).revision) - 1);
  const r = await http.post(S.coordinador, `/api/v1/tablero/ordenes/${A}/revision`, {expected_revision: vieja, observations: 'Revisión vieja · SINTÉTICO'});
  assert.equal(r.status, 409, JSON.stringify(r.body));
  assert.equal(await resueltos(REGRESADA, A), 0);
  assert.deepEqual((await panel(S.coordinador, REGRESADA, A)).map(x => x.read), [false]);
  // Devuelta otra vez: resuelto.
  await devolver(A);
  assert.equal(await resueltos(REGRESADA, A), 1);
  assert.deepEqual((await panel(S.coordinador, REGRESADA, A)).map(x => x.read), [true]);
  const despues = await usuarioCon('Revisa órdenes tras devolver', ['ordenes.leer', 'ordenes.revisar']);
  assert.deepEqual((await panel(despues, REGRESADA, A)).map(x => x.read), [true]);
  // Regresarla otra vez avisa de nuevo, sin leer: el aviso nuevo nace sin resolver.
  await regresar(A);
  const avisos = await panel(S.coordinador, REGRESADA, A);
  assert.equal(avisos.length, 2);
  assert.deepEqual(avisos.map(x => x.read).sort(), [false, true]);
});

// ── Conciliación de efectivo reabierta ─────────────────────────────────────────────────────────────────────────────────────
let CLIENTE, MENSAJERO, CTX;
const cuenta = async () => ok(await http.get(S.finanzas, `/api/v1/finanzas/cuentas/${CLIENTE}`));
const fila = async id => ok(await http.get(S.finanzas, `${L}/caja`)).items.find(i => i.id === id);
// Efectivo registrado, entregado, contado y conciliado con un pago en efectivo del mismo importe; después, reabierto con motivo.
async function reabierto(amount) {
  CLIENTE ??= (await uno("SELECT customer_id FROM customer_profiles WHERE laboratory_id=$1 AND code='CLN-004'", [lab])).customer_id;
  MENSAJERO ??= (await uno("SELECT id FROM staff_members WHERE laboratory_id=$1 AND employee_code='MEN-01'", [lab])).id;
  CTX ??= (await uno("SELECT id FROM order_contexts WHERE laboratory_id=$1 AND user_id=$2 AND kind='lab_admin'", [lab, USERS.finanzas])).id;
  const x = ok(await http.post(S.logistica, `${L}/caja`, {customer_id: CLIENTE, courier_staff_id: MENSAJERO, amount, note: `Cobro AUD-115 ${sufijo} · SINTÉTICO`}), 201);
  let it = await fila(x.custody_id);
  ok(await http.post(S.logistica, `${L}/caja/${it.id}/entrega`, {expected_revision: it.revision}));
  it = await fila(x.custody_id);
  ok(await http.post(S.finanzas, `${L}/caja/${it.id}/recepcion`, {expected_revision: it.revision, counted_amount: amount}));
  it = await fila(x.custody_id);
  const c = await cuenta();
  const p = ok(await http.post(S.finanzas, '/api/v1/finanzas/pagos', {context_id: CTX, customer_id: CLIENTE, amount, method: 'efectivo', received_on: c.hoy,
    expected_account_revision: c.revision}), 201);
  ok(await http.post(S.finanzas, `${L}/caja/${it.id}/conciliacion`, {expected_revision: it.revision, payment_id: p.payment_id}));
  it = await fila(x.custody_id);
  ok(await http.post(S.finanzas, `${L}/caja/${it.id}/reapertura`, {expected_revision: it.revision, reason: `Pago al cliente equivocado ${sufijo} · SINTÉTICO`}));
  return {id: it.id, pago: p};
}
const conciliar = async (id, paymentId) => http.post(S.finanzas, `${L}/caja/${id}/conciliacion`, {expected_revision: (await fila(id)).revision, payment_id: paymentId});
const reversar = async paymentId => ok(await http.post(S.finanzas, `/api/v1/finanzas/pagos/${paymentId}/reverso`,
  {expected_account_revision: (await cuenta()).revision, reason: `Cierre de la prueba AUD-115 ${sufijo} · SINTÉTICO`}));

test('AUD-115: volver a conciliar el efectivo deja leída para todos su «Conciliación de CJ-… reabierta», también para quien recibe el permiso después; la de otro efectivo no', async () => {
  const cobranza = await usuarioCon('Cobranza antes', ['finanzas.leer', 'finanzas.cobranza', 'logistica.leer']);
  const A = await reabierto('31.15');
  const B = await reabierto('31.25');
  for (const id of [A.id, B.id]) assert.deepEqual((await panel(cobranza, REABIERTA, id)).map(x => x.read), [false], 'sin resolver: sin leer');
  // Negativo: una conciliación rechazada (el pago de otro efectivo) no resuelve el aviso.
  const r = await conciliar(A.id, B.pago.payment_id);
  assert.equal(r.status, 422, JSON.stringify(r.body));
  assert.equal(await resueltos(REABIERTA, A.id), 0);
  // Se concilia otra vez con su pago: resuelto, sin borrar nada.
  ok(await conciliar(A.id, A.pago.payment_id));
  assert.equal(await cuantos(REABIERTA, A.id), 1);
  assert.equal(await resueltos(REABIERTA, A.id), 1);
  for (const who of [cobranza, S.admin]) assert.deepEqual((await panel(who, REABIERTA, A.id)).map(x => x.read), [true]);
  const despues = await usuarioCon('Cobranza después', ['finanzas.leer', 'finanzas.cobranza', 'logistica.leer']);
  assert.deepEqual((await panel(despues, REABIERTA, A.id)).map(x => x.read), [true]);
  // El del otro efectivo sigue sin leer para todos.
  assert.equal(await resueltos(REABIERTA, B.id), 0);
  for (const who of [cobranza, despues]) assert.deepEqual((await panel(who, REABIERTA, B.id)).map(x => x.read), [false]);
  // Cierre: reabrir la conciliada para poder reversar su pago; reversar los dos pagos.
  const it = await fila(A.id);
  ok(await http.post(S.finanzas, `${L}/caja/${A.id}/reapertura`, {expected_revision: it.revision, reason: `Cierre AUD-115 ${sufijo} · SINTÉTICO`}));
  await reversar(A.pago.payment_id);
  await reversar(B.pago.payment_id);
});
