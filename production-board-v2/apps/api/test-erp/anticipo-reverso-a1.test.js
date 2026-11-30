import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner, sesion, nuevaApp, cliente, config, pagosYCostos, esperarBloqueadas, afirmarEsperaEn} from './helpers.js';
import {reintentosTransitorios} from '../src/commands.js';
import {textoMotivoRechazoPorReverso, textoAnticipoPagoReversado, textoAnticipoYaRevisado} from '../../../shared/pago-anticipado-textos.mjs';

// A1 (David, 2026-11-27): anticipo de una orden y reverso del pago en Finanzas.
//  · reversar a mano el pago de un anticipo «por validar» lo deja «rechazado» en la misma transacción (evento de la orden, aviso,
//    auditoría, motivo «Pago reversado en Finanzas: <motivo>», revisado por quien reversa); el recibo trae anticipo:'rechazado'.
//  · Caja no puede validar un anticipo cuyo pago ya se reversó (409 PAGO_REVERSADO); sí puede rechazarlo sin pisar el reverso.
//  · reverso y revisión de Caja bloquean primero la ORDEN y luego la cuenta del cliente: la barrera de las carreras es la fila de
//    la orden (order_admin / orders), el dueño la retiene y el orden de llegada es el de lanzamiento (cola FIFO).
// Datos: cada prueba toma su propia orden abierta de la semilla sin anticipo y le crea pago y anticipo sintéticos.
let app, http;
const S = {};
const lab = config.labId;
const ok = (r, status = 200) => {assert.equal(r.status, status, JSON.stringify(r.body)); return r.body;};
const uno = async (sql, params = []) => (await owner.query(sql, params)).rows[0];
const reintentos = () => reintentosTransitorios.get('40P01') ?? 0;
const hoy = async () => (await uno('SELECT (clock_timestamp() AT TIME ZONE $1)::date::text AS d', [config.laboratoryTimezone])).d;

before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  for (const u of ['admin', 'finanzas']) S[u] = await sesion(u);
  await pagosYCostos(http, S.admin, ['finanzas']);
});
// Al terminar, ningún pago de anticipo creado aquí queda vigente con su anticipo por validar o validado: Finanzas lo cuenta
// como anticipo del cliente, pero no se aplica a sus otras órdenes, y las pruebas de FIFO de otros archivos usan los mismos
// clientes de la semilla. Se reversa por la API, como haría Finanzas (el reverso rechaza el anticipo).
const pagosDeAnticipo = [];
async function limpiarAnticipos() {
  for (const {paymentId, customerId} of pagosDeAnticipo) {
    const vigente = (await owner.query(`SELECT 1 FROM payments p JOIN order_prepayments op ON (op.laboratory_id,op.payment_id)=(p.laboratory_id,p.id)
      WHERE p.laboratory_id=$1 AND p.id=$2 AND p.reversed_at IS NULL AND op.status<>'rechazado'`, [config.labId, paymentId])).rowCount;
    if (!vigente) continue;
    const rev = (await http.get(S.finanzas, `/api/v1/finanzas/cuentas/${customerId}`)).body.revision;
    const r = await http.post(S.finanzas, `/api/v1/finanzas/pagos/${paymentId}/reverso`, {expected_account_revision: rev, reason: 'Limpieza de la prueba A1 · SINTÉTICO'});
    assert.equal(r.status, 200, JSON.stringify(r.body));
  }
}
after(async () => {await limpiarAnticipos(); await pagosYCostos(http, S.admin, ['finanzas'], false); await app.close(); await owner.end();});

const cuenta = async id => ok(await http.get(S.finanzas, `/api/v1/finanzas/cuentas/${id}`));
const contexto = async () => ok(await http.get(S.finanzas, '/api/v1/finanzas/contadores')).contextos_pago[0].context_id;

// Orden de la semilla abierta, sin anticipo alguno, con su pago de anticipo (90.00, transferencia) y el anticipo «por validar».
async function anticipoPropio(etiqueta) {
  const orden = await uno(`SELECT o.id,o.customer_id FROM orders o JOIN order_admin a ON (a.laboratory_id,a.order_id)=(o.laboratory_id,o.id)
    WHERE o.laboratory_id=$1 AND a.cancelled_at IS NULL AND a.delivered_at IS NULL
      AND NOT EXISTS (SELECT 1 FROM order_prepayments x WHERE x.laboratory_id=o.laboratory_id AND x.order_id=o.id) ORDER BY random() LIMIT 1`, [lab]);
  assert.ok(orden, 'la semilla trae al menos una orden abierta sin anticipo');
  const customerId = orden.customer_id;
  ok(await http.post(S.finanzas, '/api/v1/finanzas/notas-cargo', {customer_id: customerId, concept: `Cargo ${etiqueta} · SINTÉTICO`, amount: '10.00',
    expected_account_revision: (await cuenta(customerId)).revision}), 201); // deja creada la ficha de la cuenta
  const ctx = await contexto();
  const paymentId = randomUUID(), prepaymentId = randomUUID(), op = randomUUID();
  await owner.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash,status,http_status,result) VALUES($1,$2,$3,'guardarConfiguracion',$4,'confirmed',200,'{}')",
    [lab, S.finanzas.user, op, `anticipo-reverso-${etiqueta}-SINTETICO`]);
  await owner.query(`INSERT INTO payments(laboratory_id,id,customer_id,amount,method,reference,received_on,context_id,recorded_by,operation_id)
    VALUES($1,$2,$3,'90.00','transferencia',$4,$5,$6,$7,$8)`, [lab, paymentId, customerId, `REF-${etiqueta}-SINTETICA`, await hoy(), ctx, S.finanzas.user, op]);
  await owner.query(`INSERT INTO order_prepayments(laboratory_id,id,order_id,customer_id,payment_id,pct,quote_revision,quote_total,discount_amount,total,registered_by,operation_id)
    VALUES($1,$2,$3,$4,$5,10,1,100,10,90,$6,$7)`, [lab, prepaymentId, orden.id, customerId, paymentId, S.finanzas.user, op]);
  pagosDeAnticipo.push({paymentId, customerId});
  return {orderId: orden.id, customerId, paymentId, prepaymentId, op};
}
const reversar = async (f, motivo, sess = S.finanzas) => http.post(sess, `/api/v1/finanzas/pagos/${f.paymentId}/reverso`,
  {expected_account_revision: (await cuenta(f.customerId)).revision, reason: motivo});
const validar = (f, sess = S.finanzas) => http.post(sess, `/api/v1/finanzas/anticipos/${f.prepaymentId}/validacion`, {});
const rechazar = (f, reason, sess = S.finanzas) => http.post(sess, `/api/v1/finanzas/anticipos/${f.prepaymentId}/rechazo`, {reason});
const anticipoDe = f => uno('SELECT status,reviewed_by,reviewed_at,review_reason FROM order_prepayments WHERE laboratory_id=$1 AND id=$2', [lab, f.prepaymentId]);
const pagoDe = f => uno('SELECT reversed_at,reversed_by,reversal_reason,reversal_operation_id FROM payments WHERE laboratory_id=$1 AND id=$2', [lab, f.paymentId]);

// Barrera: el dueño retiene la fila de la orden; A y B esperan ahí (cada una con su sesión: TRX-04).
async function carreraEnOrden(f, primera, segunda) {
  const x = await owner.connect();
  const antes = reintentos();
  let pa, pb;
  const filtro = e => e.tablas.includes('order_admin') || e.tablas.includes('orders');
  try {
    await x.query('BEGIN');
    await x.query('SELECT 1 FROM order_admin WHERE laboratory_id=$1 AND order_id=$2 FOR UPDATE', [lab, f.orderId]);
    pa = primera();
    const [a] = await esperarBloqueadas(filtro, {que: 'la primera petición esperando la orden'});
    afirmarEsperaEn(a, {sentencia: /FROM orders/, tabla: 'order_admin'}, 'la primera petición');
    pb = segunda();
    const dos = await esperarBloqueadas(filtro, {n: 2, que: 'las dos peticiones esperando la orden'});
    for (const e of dos) afirmarEsperaEn(e, {sentencia: /FROM orders/, tabla: 'order_admin'}, 'cada petición');
  } finally {await x.query('COMMIT'); x.release();}
  const [ra, rb] = await Promise.all([pa, pb]);
  assert.equal(reintentos() - antes, 0, 'ningún interbloqueo (40P01) que el reintento ocultaría');
  for (const r of [ra, rb]) assert.ok(r.status < 500, `sin 5xx: ${JSON.stringify(r.body)}`);
  return [ra, rb];
}

test('a1_ant1: reverso manual del pago de un anticipo por validar lo deja rechazado con su motivo, evento, aviso y recibo', async () => {
  const f = await anticipoPropio('ant1');
  const motivo = 'Se depositó dos veces (prueba)';
  const r = ok(await reversar(f, motivo));
  assert.equal(r.reversed, true);
  assert.equal(r.anticipo, 'rechazado');
  const a = await anticipoDe(f);
  assert.equal(a.status, 'rechazado');
  assert.equal(a.review_reason, `Pago reversado en Finanzas: ${motivo}`);
  assert.equal(a.review_reason, textoMotivoRechazoPorReverso(motivo));
  assert.equal(a.reviewed_by, S.finanzas.user);
  assert.ok(a.reviewed_at);
  const p = await pagoDe(f);
  assert.ok(p.reversed_at);
  assert.equal(p.reversed_by, S.finanzas.user);
  assert.equal(p.reversal_reason, motivo);
  const ev = (await owner.query("SELECT actor_id,title,data FROM order_events WHERE laboratory_id=$1 AND order_id=$2 AND type='anticipo_rechazado'", [lab, f.orderId])).rows;
  assert.equal(ev.length, 1);
  assert.equal(ev[0].actor_id, S.finanzas.user);
  assert.equal(ev[0].data.prepayment_id, f.prepaymentId);
  assert.equal(ev[0].data.origen, 'reverso_finanzas');
  const av = (await owner.query("SELECT audience_permission FROM notifications WHERE laboratory_id=$1 AND kind='finanzas.anticipo_rechazado' AND entity_id=$2", [lab, f.paymentId])).rows;
  assert.equal(av.length, 1);
  assert.equal(av[0].audience_permission, 'finanzas.reversar');
  const au = (await owner.query("SELECT count(*)::int AS n FROM audit_entries WHERE laboratory_id=$1 AND entity_id=$2 AND action='anticipo_rechazado'", [lab, f.paymentId])).rows[0];
  assert.equal(au.n, 1);
  // El pago se reversa una sola vez: un segundo reverso da su 409 y no vuelve a tocar nada.
  const otra = await reversar(f, 'Otra vez (prueba)');
  assert.equal(otra.status, 409, JSON.stringify(otra.body));
  assert.deepEqual(await pagoDe(f), p);
  assert.equal((await owner.query("SELECT count(*)::int AS n FROM order_events WHERE laboratory_id=$1 AND order_id=$2 AND type='anticipo_rechazado'", [lab, f.orderId])).rows[0].n, 1);
});

test('a1_ant2: reverso y validación de Caja a la vez, el reverso primero: reverso 200, validación 409 ANTICIPO_YA_REVISADO, anticipo rechazado', async () => {
  const f = await anticipoPropio('ant2');
  const rev = (await cuenta(f.customerId)).revision;
  const A = await sesion('finanzas'), B = await sesion('finanzas');
  const [a, b] = await carreraEnOrden(f,
    () => http.post(A, `/api/v1/finanzas/pagos/${f.paymentId}/reverso`, {expected_account_revision: rev, reason: 'Carrera A1 reverso primero (prueba)'}),
    () => validar(f, B));
  assert.equal(a.status, 200, JSON.stringify(a.body));
  assert.equal(a.body.anticipo, 'rechazado');
  assert.deepEqual([b.status, b.body.code], [409, 'ANTICIPO_YA_REVISADO'], JSON.stringify(b.body));
  assert.equal(b.body.message, textoAnticipoYaRevisado());
  assert.equal((await anticipoDe(f)).status, 'rechazado');
  assert.ok((await pagoDe(f)).reversed_at, 'el pago quedó reversado');
});

test('a1_ant3: validación de Caja y reverso a la vez, la validación primero: validación 200, reverso 409 SALDO_CAMBIO, anticipo validado y pago sin reversar', async () => {
  const f = await anticipoPropio('ant3');
  const rev = (await cuenta(f.customerId)).revision;
  const A = await sesion('finanzas'), B = await sesion('finanzas');
  const [a, b] = await carreraEnOrden(f, () => validar(f, A),
    () => http.post(B, `/api/v1/finanzas/pagos/${f.paymentId}/reverso`, {expected_account_revision: rev, reason: 'Carrera A1 validación primero (prueba)'}));
  assert.equal(a.status, 200, JSON.stringify(a.body));
  assert.equal(a.body.status, 'validado');
  assert.deepEqual([b.status, b.body.code], [409, 'SALDO_CAMBIO'], JSON.stringify(b.body));
  assert.equal((await anticipoDe(f)).status, 'validado');
  assert.equal((await pagoDe(f)).reversed_at, null);
});

test('a1_ant4: pago ya reversado con el anticipo por validar (estado heredado): validar da 409 PAGO_REVERSADO; rechazar da 200 sin pisar el reverso', async () => {
  const f = await anticipoPropio('ant4');
  const f2 = await anticipoPropio('ant4b');
  for (const x of [f, f2]) {
    await owner.query('UPDATE payments SET reversed_at=clock_timestamp(),reversed_by=$3,reversal_reason=$4,reversal_operation_id=$5 WHERE laboratory_id=$1 AND id=$2',
      [lab, x.paymentId, S.finanzas.user, 'Reverso heredado (prueba)', x.op]);
  }
  const antes = await pagoDe(f2);
  const v = await validar(f);
  assert.deepEqual([v.status, v.body.code], [409, 'PAGO_REVERSADO'], JSON.stringify(v.body));
  const folio = (await uno('SELECT folio FROM payments WHERE laboratory_id=$1 AND id=$2', [lab, f.paymentId])).folio;
  assert.equal(v.body.message, textoAnticipoPagoReversado({folio}));
  assert.equal((await anticipoDe(f)).status, 'por_validar', 'la validación rechazada no cambia nada');
  const r = await rechazar(f2, 'Rechazo de Caja sobre pago ya reversado (prueba)');
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const a = await anticipoDe(f2);
  assert.equal(a.status, 'rechazado');
  assert.equal(a.reviewed_by, S.finanzas.user);
  assert.deepEqual(await pagoDe(f2), antes, 'el reverso original (cuándo, quién, motivo y operación) no se sobrescribe');
});

const eventos = (f, type) => owner.query("SELECT actor_id,data FROM order_events WHERE laboratory_id=$1 AND order_id=$2 AND type=$3", [lab, f.orderId, type]).then(r => r.rows);
const estadoAnticipo = async f => ok(await http.get(S.admin, `/api/v1/captura/ordenes/${f.orderId}/pago-anticipado`));

test('a1_ant5: reverso del pago de un anticipo ya validado lo deja rechazado (David, 2026-11-27) y la orden ya no lo muestra vigente', async () => {
  const f = await anticipoPropio('ant5');
  assert.equal(ok(await validar(f)).status, 'validado');
  assert.equal((await anticipoDe(f)).status, 'validado');
  const motivo = 'Cheque devuelto (prueba)';
  const r = ok(await reversar(f, motivo));
  assert.equal(r.reversed, true);
  assert.equal(r.anticipo, 'rechazado');
  const a = await anticipoDe(f);
  assert.equal(a.status, 'rechazado');
  assert.equal(a.review_reason, textoMotivoRechazoPorReverso(motivo));
  assert.match(a.review_reason, /^Pago reversado en Finanzas: /);
  assert.equal(a.reviewed_by, S.finanzas.user);
  assert.ok((await pagoDe(f)).reversed_at);
  const [ev] = await eventos(f, 'anticipo_rechazado');
  assert.ok(ev, 'evento de la orden');
  assert.equal(ev.data.estado_previo, 'validado');
  assert.equal(ev.data.cargo_con_descuento, false);
  assert.equal(ev.data.origen, 'reverso_finanzas');
  const au = await uno("SELECT data FROM audit_entries WHERE laboratory_id=$1 AND entity_id=$2 AND action='anticipo_rechazado'", [lab, f.paymentId]);
  assert.equal(au.data.estado_previo, 'validado');
  assert.equal(au.data.cargo_con_descuento, false);
  const aviso = await uno("SELECT body FROM notifications WHERE laboratory_id=$1 AND kind='finanzas.anticipo_rechazado' AND entity_id=$2", [lab, f.paymentId]);
  assert.equal(aviso.body, textoMotivoRechazoPorReverso(motivo).slice(0, 200), 'sin cargo con descuento el aviso lleva solo el motivo');
  const e = await estadoAnticipo(f);
  assert.equal(e.anticipo.status, 'rechazado');
  assert.equal(e.anticipo.pago_reversado, true);
  // Ya no hay anticipo vigente: o se ofrece registrar otro (aplica y puede_registrar, sin motivo), o no aplica con su motivo.
  if (e.aplica) assert.deepEqual([e.puede_registrar, e.motivo_codigo], [true, null], JSON.stringify(e));
  else assert.ok(['ADEUDO', 'EN_PRODUCCION', 'ANTICIPO_RECHAZADO', 'SIN_COTIZACION', 'ORDEN_CERRADA', 'SIN_PORCENTAJE'].includes(e.motivo_codigo), JSON.stringify(e));
  // Un rechazado ya no se mueve ni se vuelve a revisar.
  const otra = await validar(f);
  assert.equal(otra.status, 409, JSON.stringify(otra.body));
});

test('a1_ant7: el candado del anticipo solo deja validado a rechazado con el pago reversado; nada más se mueve (SQL del dueño)', async () => {
  const intentar = async (f, sql, params = []) => {
    const x = await owner.connect();
    try {
      await x.query('BEGIN');
      await x.query('SAVEPOINT s');
      await assert.rejects(x.query(sql, [lab, f.prepaymentId, ...params]), e => e.code === '23514', sql);
    } finally {await x.query('ROLLBACK'); x.release();}
  };
  const A = 'UPDATE order_prepayments SET status=$3,reviewed_at=$4,reviewed_by=$5,review_reason=$6 WHERE laboratory_id=$1 AND id=$2';
  // validado -> rechazado con el pago SIN reversar: 23514.
  const f = await anticipoPropio('ant7a');
  ok(await validar(f));
  assert.equal((await pagoDe(f)).reversed_at, null);
  await intentar(f, A, ['rechazado', new Date(), S.finanzas.user, 'sin reverso (prueba)']);
  assert.equal((await anticipoDe(f)).status, 'validado');
  // validado -> por_validar: 23514 (con o sin reverso).
  await intentar(f, 'UPDATE order_prepayments SET status=$3,reviewed_at=NULL,reviewed_by=NULL WHERE laboratory_id=$1 AND id=$2', ['por_validar']);
  // Con el pago reversado, validado -> rechazado pasa por el candado (lo hace el reverso); después rechazado -> validado y por_validar fallan.
  ok(await reversar(f, 'candado (prueba)'));
  assert.equal((await anticipoDe(f)).status, 'rechazado');
  await intentar(f, A, ['validado', new Date(), S.finanzas.user, 'reabrir (prueba)']);
  await intentar(f, 'UPDATE order_prepayments SET status=$3,reviewed_at=NULL,reviewed_by=NULL,review_reason=NULL WHERE laboratory_id=$1 AND id=$2', ['por_validar']);
  // Los datos fijos de un validado tampoco cambian.
  const g = await anticipoPropio('ant7b');
  ok(await validar(g));
  await intentar(g, 'UPDATE order_prepayments SET total=$3 WHERE laboratory_id=$1 AND id=$2', ['91.00']);
  // Con el pago reversado (por SQL, para que el anticipo siga validado): validado -> rechazado que además cambie un dato fijo falla,
  // y validado -> validado (cambiar el motivo de revisión) también.
  await owner.query('UPDATE payments SET reversed_at=clock_timestamp(),reversed_by=$3,reversal_reason=$4,reversal_operation_id=$5 WHERE laboratory_id=$1 AND id=$2',
    [lab, g.paymentId, S.finanzas.user, 'Reverso por SQL (prueba)', g.op]);
  assert.ok((await pagoDe(g)).reversed_at);
  assert.equal((await anticipoDe(g)).status, 'validado');
  await intentar(g, 'UPDATE order_prepayments SET status=$3,total=$4,reviewed_at=$5,reviewed_by=$6,review_reason=$7 WHERE laboratory_id=$1 AND id=$2',
    ['rechazado', '91.00', new Date(), S.finanzas.user, 'cambia el total (prueba)']);
  await intentar(g, 'UPDATE order_prepayments SET review_reason=$3 WHERE laboratory_id=$1 AND id=$2', ['validado con pago reversado (prueba)']);
  assert.equal((await anticipoDe(g)).status, 'validado');
});
