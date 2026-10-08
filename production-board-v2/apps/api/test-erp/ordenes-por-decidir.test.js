import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {owner, sesion, nuevaApp, cliente, capturarOrden, aprobarOrden, config} from './helpers.js';
import {SALDO, clinicaNueva, cargoDe, pagar, cancelar, seCobra, atrasar} from './vencidos-comun.js';

// AUD-87, AUD-88 y AUD-89 (decisiones de David del 2026-10-08): lo «por decidir» (orden cancelada antes de producción con saldo y
// sin decisión «se cobra», AUD-59 y AUD-69) fuera de lo vencido en Órdenes, la revisión y el portal.
//  · AUD-87: el estado administrativo de la orden (economy.payment_status) es «por-decidir», nunca «vencido» ni «pendiente»; tras
//    «se cobra» vuelve a su estado normal (vencido si ya venció). Solo lo ve quien ve importes, como hoy.
//  · AUD-88: la cotización de la revisión da a quien ve importes el saldo por decidir del cliente (customer.por_decidir); sin
//    importes no llega. No cambia la política de crédito (overdue_charges sigue sin contarlo, AUD-72).
//  · AUD-89: la vista previa del portal da, por doctor solicitante, la parte de su saldo que está en revisión
//    (saldos_en_revision_por_doctor), solo de los doctores que la tienen y solo con la cuenta visible.
// Sobre PostgreSQL real con los comandos reales (alta de clínica y de doctor, vínculos, captura, aprobación, pago de Finanzas,
// cancelación y decisión de cobranza). Cada prueba usa una clínica nueva (vencidos-comun.js); los cargos que deben vencer se llevan
// 100 días atrás con SQL de dueño en la base del arnés. Pacientes y textos «· SINTÉTICO». El oráculo es una consulta independiente.
let app, http;
const S = {};
const lab = config.labId;
const VISTAS = ['ordenes', 'estado_cuenta', 'historial', 'tipos_trabajo', 'alertas'];
before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  for (const u of ['admin', 'finanzas', 'recepcion', 'coordinador']) S[u] = await sesion(u);
});
after(async () => {await app.close(); await owner.end();});

function ok(r, status = 200) {assert.equal(r.status, status, JSON.stringify(r.body)); return r.body;}
const uno = async (sql, args = []) => (await owner.query(sql, args)).rows[0];
const menos = async (a, b) => (await uno('SELECT ($1::numeric-$2::numeric)::numeric(14,2)::text AS s', [a, b])).s;
const suma = async (...v) => (await uno('SELECT coalesce(sum(x::numeric),0)::numeric(14,2)::text AS s FROM unnest($1::text[]) x', [v])).s;
const detalle = (who, orderId) => http.get(who, `/api/v1/tablero/ordenes/${orderId}`).then(r => ok(r));
const lista = who => http.get(who, '/api/v1/tablero/ordenes?dias_historial=30').then(r => ok(r));
const cotizacion = (who, orderId) => http.get(who, `/api/v1/tablero/ordenes/${orderId}/cotizacion`).then(r => ok(r));
// Oráculo independiente del estado de cobro de la orden: sin cargo, pagado, por decidir (cancelada sin unidades de producción, con
// saldo y sin decisión «se cobra» sin revertir), vencido o pendiente.
async function oraculo(orderId) {
  return (await uno(`SELECT CASE WHEN ch.id IS NULL THEN 'sin-cargo' WHEN ${SALDO}<=0 THEN 'pagado'
      WHEN oa.cancelled_at IS NOT NULL AND NOT EXISTS(SELECT 1 FROM production_units pu WHERE pu.laboratory_id=oa.laboratory_id AND pu.order_id=oa.order_id)
        AND NOT EXISTS(SELECT 1 FROM collection_decisions d WHERE d.laboratory_id=ch.laboratory_id AND d.charge_id=ch.id AND d.decision='se_cobra'
          AND NOT EXISTS(SELECT 1 FROM collection_decision_reversals r WHERE r.laboratory_id=d.laboratory_id AND r.decision_id=d.id)) THEN 'por-decidir'
      WHEN ch.due_date<(clock_timestamp() AT TIME ZONE $3)::date THEN 'vencido' ELSE 'pendiente' END AS e
    FROM order_admin oa LEFT JOIN charges ch ON (ch.laboratory_id,ch.order_id)=(oa.laboratory_id,oa.order_id) AND ch.kind='orden'
    WHERE oa.laboratory_id=$1 AND oa.order_id=$2`, [lab, orderId, config.laboratoryTimezone])).e;
}
// El estado de la orden en el detalle y en la lista del tablero (con economía), comprobado contra el oráculo.
async function estado(orderId, que) {
  const d = await detalle(S.admin, orderId);
  const item = (await lista(S.admin)).items.find(i => i.order_id === orderId);
  assert.ok(item, `${que}: la orden está en la lista`);
  const esperado = await oraculo(orderId);
  assert.deepEqual([d.economy.payment_status, item.economy.payment_status], [esperado, esperado], `${que}: detalle y lista = oráculo`);
  assert.ok(!('por_decidir' in d) && !('por_decidir' in item) && !('por_decidir' in d.economy), `${que}: la marca interna no sale del servidor`);
  return esperado;
}
// Orden aprobada de la clínica con un pago de 100 de Finanzas; `vencer` lleva su cargo 100 días atrás; `incorporar`, a producción.
async function ordenPagada(cli, etiqueta, {vencer = false, incorporar = false} = {}) {
  const o = await capturarOrden(http, S.recepcion, {customerCode: cli.code, patient: `Paciente ${etiqueta} · SINTÉTICO`});
  await aprobarOrden(http, S.coordinador, o.orderId, {incorporar});
  const cargo = await cargoDe(o.orderId);
  await pagar(http, S.finanzas, cli.id, cargo.id, '100.00');
  if (vencer) await atrasar(cargo.id);
  return {...o, cargo, saldo: await menos(cargo.importe, '100.00')};
}

test('AUD-87: la cancelada antes de producción con saldo sin decidir es «por-decidir», no «vencido» ni «pendiente»; tras «se cobra» vuelve a su estado normal', async () => {
  const cli = await clinicaNueva(http, S.recepcion, {etiqueta: 'AUD-87'});
  // A vencida y B sin vencer, las dos aprobadas sin producción con un pago aplicado.
  const a = await ordenPagada(cli, 'AUD-87 A', {vencer: true});
  const b = await ordenPagada(cli, 'AUD-87 B');
  // Control positivo antes de cancelar: A vencida, B pendiente.
  assert.equal(await estado(a.orderId, 'A vigente'), 'vencido');
  assert.equal(await estado(b.orderId, 'B vigente'), 'pendiente');

  // Canceladas antes de producción con el pago aplicado: D28 no pone la nota y su saldo queda por decidir.
  for (const o of [a, b]) assert.equal((await cancelar(http, S.admin, o.orderId, 'Prueba AUD-87: cancelada con un pago aplicado · SINTÉTICO')).credit_note, null);
  assert.equal(await estado(a.orderId, 'A cancelada'), 'por-decidir', 'vencida: por decidir, no vencido');
  assert.equal(await estado(b.orderId, 'B cancelada'), 'por-decidir', 'sin vencer: por decidir, no pendiente');
  // Fuera de las vencidas de la lista (lo que filtra y cuenta la pantalla), con su propio estado.
  const items = (await lista(S.admin)).items.filter(i => [a.orderId, b.orderId].includes(i.order_id));
  assert.deepEqual(items.map(i => i.economy.payment_status), ['por-decidir', 'por-decidir']);
  assert.deepEqual(items.map(i => i.economy.balance).sort(), [a.saldo, b.saldo].sort(), 'el saldo sigue');

  // AUD-69: «se cobra» vuelve cada una a su estado normal: A vencido (ya venció) y B pendiente.
  await seCobra(http, S.finanzas, cli.id, a.cargo.id, 'Prueba AUD-87: se cobra A · SINTÉTICO');
  assert.equal(await estado(a.orderId, 'A se cobra'), 'vencido');
  assert.equal(await estado(b.orderId, 'B sigue'), 'por-decidir', 'la decisión de A no toca B');
  await seCobra(http, S.finanzas, cli.id, b.cargo.id, 'Prueba AUD-87: se cobra B · SINTÉTICO');
  assert.equal(await estado(b.orderId, 'B se cobra'), 'pendiente');
});

test('AUD-87: la cancelada en producción y la cancelada sin saldo no son «por-decidir»', async () => {
  const cli = await clinicaNueva(http, S.recepcion, {etiqueta: 'AUD-87 negativos'});
  // E: incorporada a producción, vencida y cancelada (D27): Finanzas decide y, mientras, es un vencido como cualquier otro (AUD-37).
  const e = await ordenPagada(cli, 'AUD-87 en producción', {vencer: true, incorporar: true});
  assert.equal((await cancelar(http, S.admin, e.orderId, 'Prueba AUD-87: cancelada en producción · SINTÉTICO')).credit_note, null);
  assert.equal(await estado(e.orderId, 'cancelada en producción'), 'vencido');
  // F: cancelada antes de producción sin pagos: D28 pone la nota por todo el cargo y no queda saldo (pagado).
  const f = await capturarOrden(http, S.recepcion, {customerCode: cli.code, patient: 'Paciente AUD-87 sin pago · SINTÉTICO'});
  await aprobarOrden(http, S.coordinador, f.orderId);
  assert.ok((await cancelar(http, S.admin, f.orderId, 'Prueba AUD-87: cancelada sin pagos · SINTÉTICO')).credit_note, 'D28 pone la nota');
  assert.equal(await estado(f.orderId, 'cancelada sin saldo'), 'pagado');
});

test('AUD-87: sin permiso de economía ni el estado de cobro ni la marca salen del servidor', async () => {
  const cli = await clinicaNueva(http, S.recepcion, {etiqueta: 'AUD-87 permisos'});
  const a = await ordenPagada(cli, 'AUD-87 permisos', {vencer: true});
  await cancelar(http, S.admin, a.orderId, 'Prueba AUD-87: permisos · SINTÉTICO');
  assert.equal(await estado(a.orderId, 'con economía'), 'por-decidir', 'control positivo');
  // Coordinación lee órdenes sin economía (ni ordenes.economia ni finanzas.leer).
  const l = await lista(S.coordinador);
  assert.equal(l.economy_visible, false);
  const item = l.items.find(i => i.order_id === a.orderId);
  const d = await detalle(S.coordinador, a.orderId);
  for (const [que, x] of [['lista', item], ['detalle', d]]) {
    assert.deepEqual(x.economy, {visible: false}, que);
    assert.ok(!('por_decidir' in x), `${que}: sin la marca`);
    assert.ok(!JSON.stringify(x).includes('por-decidir') && !JSON.stringify(x).includes(a.saldo), `${que}: ni el estado ni el saldo`);
  }
  const csv = await http.get(S.coordinador, '/api/v1/tablero/ordenes.csv');
  assert.equal(csv.status, 200);
  assert.ok(!String(csv.body).includes('por-decidir') && !String(csv.body).includes('Cobranza'), 'el CSV sin economía no lleva cobranza');
  const csvEco = await http.get(S.admin, '/api/v1/tablero/ordenes.csv');
  assert.ok(String(csvEco.body).split('\n').some(f => f.includes(a.cargo.orden) && f.trim().endsWith('por-decidir')), 'con economía, el CSV dice por-decidir');
});

test('AUD-88: la revisión da el saldo por decidir del cliente solo a quien ve importes; no cuenta como vencido ni cambia la política', async () => {
  const cli = await clinicaNueva(http, S.recepcion, {etiqueta: 'AUD-88'});
  const a = await ordenPagada(cli, 'AUD-88 A', {vencer: true});
  const b = await ordenPagada(cli, 'AUD-88 B');
  const c = await capturarOrden(http, S.recepcion, {customerCode: cli.code, patient: 'Paciente AUD-88 C · SINTÉTICO'});
  // Control: sin nada por decidir, el saldo por decidir es 0 y A cuenta como vencido.
  let q = await cotizacion(S.admin, c.orderId);
  assert.deepEqual([q.customer.por_decidir, q.customer.overdue_charges], ['0.00', 1]);

  for (const o of [a, b]) await cancelar(http, S.admin, o.orderId, 'Prueba AUD-88: cancelada con un pago aplicado · SINTÉTICO');
  const pd = await suma(a.saldo, b.saldo);
  q = await cotizacion(S.admin, c.orderId);
  assert.deepEqual([q.customer.por_decidir, q.customer.overdue_charges], [pd, 0], 'todo el saldo por decidir, vencido o no; no es vencido');
  assert.equal(q.customer.balance, await suma(a.saldo, b.saldo), 'el saldo del cliente lo incluye');
  // Sin importes (Coordinación revisa sin economía): ni el saldo ni lo por decidir.
  const sin = await cotizacion(S.coordinador, c.orderId);
  assert.ok(!('por_decidir' in sin.customer) && !('balance' in sin.customer), JSON.stringify(sin.customer));
  assert.equal(sin.customer.overdue_charges, 0);

  // Caso negativo: la cancelada en producción con saldo no es por decidir (es un vencido de la política).
  const e = await ordenPagada(cli, 'AUD-88 en producción', {vencer: true, incorporar: true});
  await cancelar(http, S.admin, e.orderId, 'Prueba AUD-88: cancelada en producción · SINTÉTICO');
  q = await cotizacion(S.admin, c.orderId);
  assert.deepEqual([q.customer.por_decidir, q.customer.overdue_charges], [pd, 1]);

  // «Se cobra» sobre A: deja de estar por decidir (y vuelve a los vencidos, AUD-72).
  await seCobra(http, S.finanzas, cli.id, a.cargo.id, 'Prueba AUD-88: se cobra · SINTÉTICO');
  q = await cotizacion(S.admin, c.orderId);
  assert.deepEqual([q.customer.por_decidir, q.customer.overdue_charges], [b.saldo, 2]);
});

test('AUD-89: el portal da por doctor la parte de su saldo en revisión, solo de quien la tiene y solo con la cuenta visible', async () => {
  const cli = await clinicaNueva(http, S.recepcion, {etiqueta: 'AUD-89', visibilidad: VISTAS});
  const docX = (await uno('SELECT dentist_id FROM customer_dentists WHERE laboratory_id=$1 AND customer_id=$2 AND active', [lab, cli.id])).dentist_id;
  // A, del doctor X, queda por decidir.
  const a = await ordenPagada(cli, 'AUD-89 A');
  await cancelar(http, S.admin, a.orderId, 'Prueba AUD-89: cancelada con un pago aplicado · SINTÉTICO');
  // El doctor Y (alta real con la clínica) pide B, con saldo normal: se desactiva el vínculo de X para que la captura lo elija.
  const docY = ok(await http.post(S.admin, '/api/v1/dentistas/doctores', {nombre: `Dr. AUD-89 ${cli.code} · SINTÉTICO`, clinicas: [cli.id]}), 201).dentist_id;
  ok(await http.post(S.admin, '/api/v1/dentistas/vinculos', {cliente_id: cli.id, dentista_id: docX, activo: false}));
  const b = await capturarOrden(http, S.recepcion, {customerCode: cli.code, patient: 'Paciente AUD-89 B · SINTÉTICO'});
  await aprobarOrden(http, S.coordinador, b.orderId);
  const cargoB = await cargoDe(b.orderId);
  assert.equal((await uno(`SELECT h.requesting_dentist_id AS d FROM orders o JOIN order_header_versions h ON (h.laboratory_id,h.order_id,h.header_revision)=(o.laboratory_id,o.id,o.header_revision)
    WHERE o.laboratory_id=$1 AND o.id=$2`, [lab, b.orderId])).d, docY, 'B la pide el doctor Y');

  let p = ok(await http.get(S.admin, `/api/v1/dentistas/clientes/${cli.id}/portal`));
  assert.deepEqual(p.saldos_por_doctor, {[docX]: a.saldo, [docY]: cargoB.importe}, 'el saldo de cada doctor');
  assert.deepEqual(p.saldos_en_revision_por_doctor, {[docX]: a.saldo}, 'solo X tiene saldo en revisión; Y no aparece');
  assert.equal(p.cuenta.saldo_en_revision, a.saldo, 'cuadra con la cuenta');

  // Sin economía (Atención a clientes): ni saldos por doctor ni su parte en revisión.
  const sin = ok(await http.get(S.recepcion, `/api/v1/dentistas/clientes/${cli.id}/portal`));
  assert.deepEqual([sin.cuenta_visible, sin.saldos_por_doctor, sin.saldos_en_revision_por_doctor], [false, null, null]);

  // «Se cobra» sobre A: ya no está en revisión; el saldo de X sigue.
  await seCobra(http, S.finanzas, cli.id, a.cargo.id, 'Prueba AUD-89: se cobra · SINTÉTICO');
  p = ok(await http.get(S.admin, `/api/v1/dentistas/clientes/${cli.id}/portal`));
  assert.deepEqual([p.saldos_por_doctor[docX], p.saldos_en_revision_por_doctor], [a.saldo, {}]);
});
