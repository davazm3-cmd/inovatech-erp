import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {owner, sesion, nuevaApp, cliente, capturarOrden, aprobarOrden, config} from './helpers.js';
import {SALDO, clinicaNueva, cargoDe, pagar, cancelar, seCobra} from './vencidos-comun.js';

// AUD-98 (decisión de David del 2026-10-08): con el filtro Cobranza › Por decidir, Órdenes trae todas las canceladas que siguen por
// decidir, aunque tengan más de 60 días. Sin ese filtro, la lista sigue con sus 60 días. Solo para quien ve importes.
// El servidor da ese conjunto con `GET /tablero/ordenes?cobranza=por-decidir` (sin ventana); sin economía, 403 y no se aplica.
// Sobre PostgreSQL real con los comandos reales (alta de clínica, captura, aprobación, pago de Finanzas, cancelación y decisión de
// cobranza). La cancelación «de hace 90 días» se lleva atrás con SQL de dueño en la base del arnés (cancelada90). Pacientes y
// textos «· SINTÉTICO». El oráculo es una consulta independiente de la definición de «por decidir» (AUD-59, AUD-69, AUD-81).
let app, http;
const S = {};
const lab = config.labId;
before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  for (const u of ['admin', 'finanzas', 'recepcion', 'coordinador']) S[u] = await sesion(u);
});
after(async () => {await app.close(); await owner.end();});

function ok(r, status = 200) {assert.equal(r.status, status, JSON.stringify(r.body)); return r.body;}
const uno = async (sql, args = []) => (await owner.query(sql, args)).rows[0];
const lista = (who, q = 'dias_historial=60') => http.get(who, `/api/v1/tablero/ordenes?${q}`);
const ids = body => body.items.map(i => i.order_id);

// Oráculo independiente: órdenes del laboratorio canceladas sin unidades de producción, con el cargo de la orden con saldo y sin
// decisión «se cobra» vigente (sin revertir).
async function oraculoPorDecidir() {
  return (await owner.query(`SELECT oa.order_id FROM order_admin oa JOIN charges ch ON (ch.laboratory_id,ch.order_id)=(oa.laboratory_id,oa.order_id) AND ch.kind='orden'
    WHERE oa.laboratory_id=$1 AND oa.cancelled_at IS NOT NULL AND ${SALDO}>0
      AND NOT EXISTS(SELECT 1 FROM production_units pu WHERE pu.laboratory_id=oa.laboratory_id AND pu.order_id=oa.order_id)
      AND NOT EXISTS(SELECT 1 FROM collection_decisions d WHERE d.laboratory_id=ch.laboratory_id AND d.charge_id=ch.id AND d.decision='se_cobra'
        AND NOT EXISTS(SELECT 1 FROM collection_decision_reversals r WHERE r.laboratory_id=d.laboratory_id AND r.decision_id=d.id))`, [lab])).rows
    .map(r => r.order_id).sort();
}
// La cancelación de la orden se lleva 90 días atrás: SQL de dueño en la base del arnés, solo en esta transacción y con los
// disparadores suspendidos (guard_order_admin no deja cambiar una orden cancelada), como atrasar() en vencidos-comun.js.
async function cancelada90(orderId) {
  const c = await owner.connect();
  try {
    await c.query('BEGIN');
    await c.query('SET LOCAL session_replication_role = replica');
    const r = await c.query("UPDATE order_admin SET cancelled_at=clock_timestamp()-interval '90 days' WHERE laboratory_id=$1 AND order_id=$2 AND cancelled_at IS NOT NULL",
      [lab, orderId]);
    assert.equal(r.rowCount, 1);
    await c.query('COMMIT');
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally {c.release();}
}
// Orden aprobada de la clínica (con un pago de 100 de Finanzas si `pago`), cancelada por Administración; `incorporar`, a producción.
async function cancelada(cli, etiqueta, {pago = true, incorporar = false} = {}) {
  const o = await capturarOrden(http, S.recepcion, {customerCode: cli.code, patient: `Paciente ${etiqueta} · SINTÉTICO`});
  await aprobarOrden(http, S.coordinador, o.orderId, {incorporar});
  const cargo = await cargoDe(o.orderId);
  if (pago) await pagar(http, S.finanzas, cli.id, cargo.id, '100.00');
  await cancelar(http, S.admin, o.orderId, `Prueba AUD-98: ${etiqueta} · SINTÉTICO`);
  return {...o, cargo};
}

test('AUD-98: con el filtro «por decidir», la cancelada por decidir de hace 90 días llega; sin el filtro, la lista sigue con sus 60 días', async () => {
  const cli = await clinicaNueva(http, S.recepcion, {etiqueta: 'AUD-98'});
  // A: por decidir, cancelada hace 90 días. B: por decidir, cancelada hoy (dentro de la ventana).
  const a = await cancelada(cli, 'AUD-98 A vieja');
  await cancelada90(a.orderId);
  const b = await cancelada(cli, 'AUD-98 B reciente');
  // Negativos de hace 90 días: F cancelada sin pagos (D28 pone la nota: sin saldo) y E cancelada en producción (Finanzas decide;
  // no es por decidir). Y C, abierta en revisión: no es por decidir.
  const f = await cancelada(cli, 'AUD-98 F sin saldo', {pago: false});
  await cancelada90(f.orderId);
  const e = await cancelada(cli, 'AUD-98 E en producción', {incorporar: true});
  await cancelada90(e.orderId);
  const c = await capturarOrden(http, S.recepcion, {customerCode: cli.code, patient: 'Paciente AUD-98 C abierta · SINTÉTICO'});

  // Sin el filtro: la lista operativa de 60 días no trae A (ni F ni E); sí B y C.
  const normal = ok(await lista(S.admin));
  assert.ok(!ids(normal).includes(a.orderId), 'A, cancelada hace 90 días, fuera de la ventana');
  assert.ok(ids(normal).includes(b.orderId) && ids(normal).includes(c.orderId), 'control: B y C dentro de la ventana');
  for (const o of [f, e]) assert.ok(!ids(normal).includes(o.orderId));

  // Con el filtro (quien ve importes): todas las por decidir del laboratorio, A incluida, y nada más; igual al oráculo.
  const pd = ok(await lista(S.admin, 'cobranza=por-decidir'));
  assert.equal(pd.economy_visible, true);
  assert.deepEqual(ids(pd).sort(), await oraculoPorDecidir(), 'el conjunto es el del oráculo');
  assert.ok(ids(pd).includes(a.orderId) && ids(pd).includes(b.orderId), 'A (90 días) y B (hoy)');
  for (const o of [f, e, c]) assert.ok(!ids(pd).includes(o.orderId), 'ni la cancelada sin saldo, ni la cancelada en producción, ni la abierta');
  assert.ok(pd.items.every(i => i.economy.payment_status === 'por-decidir'), 'todas con su estado «por-decidir»');
  const itemA = pd.items.find(i => i.order_id === a.orderId);
  assert.equal(itemA.estado_general, 'cancelada');
  assert.equal(itemA.economy.charge_id, a.cargo.id);
  assert.ok(!('por_decidir' in itemA), 'la marca interna no sale del servidor');
  // El filtro no depende de la ventana que se pida.
  assert.deepEqual(ids(ok(await lista(S.admin, 'cobranza=por-decidir&dias_historial=0'))).sort(), ids(pd).sort());
  // Finanzas (finanzas.leer) también ve importes.
  assert.ok(ids(ok(await lista(S.finanzas, 'cobranza=por-decidir'))).includes(a.orderId));

  // «Se cobra» sobre A: deja de estar por decidir y sale del filtro; B sigue.
  await seCobra(http, S.finanzas, cli.id, a.cargo.id, 'Prueba AUD-98: se cobra A · SINTÉTICO');
  const tras = ok(await lista(S.admin, 'cobranza=por-decidir'));
  assert.ok(!ids(tras).includes(a.orderId) && ids(tras).includes(b.orderId));
  assert.deepEqual(ids(tras).sort(), await oraculoPorDecidir());
});

test('AUD-98: sin permiso de economía el filtro no se aplica (403) y la lista sigue con sus 60 días; un valor desconocido es 400', async () => {
  const cli = await clinicaNueva(http, S.recepcion, {etiqueta: 'AUD-98 permisos'});
  const a = await cancelada(cli, 'AUD-98 permisos');
  await cancelada90(a.orderId);
  assert.ok(ids(ok(await lista(S.admin, 'cobranza=por-decidir'))).includes(a.orderId), 'control positivo con economía');
  // Coordinación (ordenes.leer sin ordenes.economia ni finanzas.leer) y Recepción.
  for (const who of ['coordinador', 'recepcion']) {
    const r = await lista(S[who], 'cobranza=por-decidir');
    assert.equal(r.status, 403, `${who}: ${JSON.stringify(r.body)}`);
    assert.equal(r.body.code ?? r.body.error, 'NO_AUTORIZADO', JSON.stringify(r.body));
    assert.ok(!JSON.stringify(r.body).includes(a.orderId), `${who}: el dato no llega`);
    const normal = ok(await lista(S[who]));
    assert.equal(normal.economy_visible, false);
    assert.ok(!ids(normal).includes(a.orderId), `${who}: sin el filtro, la ventana de 60 días`);
    assert.ok(!JSON.stringify(normal).includes('por-decidir'), `${who}: ni el estado`);
  }
  for (const q of ['cobranza=vencido', 'cobranza=', 'cobranza=por-decidir&cobranza=por-decidir']) assert.equal((await lista(S.admin, q)).status, 400, q);
});
