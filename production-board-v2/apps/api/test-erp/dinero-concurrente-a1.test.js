import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner, sesion, nuevaApp, cliente, config, pagosYCostos, esperarBloqueadas, afirmarEsperaEn, ALMACEN_PRINCIPAL} from './helpers.js';
import {reintentosTransitorios} from '../src/commands.js';

// A1 (dinero): dos operaciones de dinero SIMULTÁNEAS sobre el mismo recurso, con peticiones HTTP reales (cada una con su propia
// sesión, TRX-04) y el resultado exacto que daría ejecutarlas una tras otra según el código:
//  · cobranza y cuentas por pagar: cada comando lleva la revisión de la cuenta (cliente o proveedor) que el usuario leyó. La
//    primera en la cola del candado de la ficha (customer_account_state / supplier_account_state, FOR UPDATE) se aplica y
//    avanza la revisión; la segunda ve una revisión distinta y responde 409 SALDO_CAMBIO sin escribir nada.
//  · nómina: el candado es la fila del periodo (payroll_periods FOR UPDATE) con expected_revision → 409 REVISION_CAMBIO.
// Barrera real: el dueño retiene el candado del recurso, se lanza la primera petición, se espera a que quede bloqueada ahí, se
// lanza la segunda (la cola de candados de fila de PostgreSQL es FIFO: el orden es el de lanzamiento), se espera a que las dos
// estén esperando y se suelta. Ninguna de las pruebas admite un reintento por interbloqueo (40P01).
// Todo con datos SINTÉTICOS de cada prueba (cliente, proveedor y compras propios).
let app, http;
const S = {};
const lab = config.labId;
const sufijo = randomUUID().slice(0, 6).toUpperCase();
const CON_PAGOS = ['recepcion', 'finanzas'];
const ok = (r, status = 200) => {assert.equal(r.status, status, JSON.stringify(r.body)); return r.body;};
const uno = async (sql, params = []) => (await owner.query(sql, params)).rows[0];
const reintentos = () => reintentosTransitorios.get('40P01') ?? 0;
const hoy = async () => (await uno('SELECT (clock_timestamp() AT TIME ZONE $1)::date::text AS d', [config.laboratoryTimezone])).d;

async function usuarioCon(nombre, permisos) {
  const uid = randomUUID(), rid = randomUUID();
  await owner.query('INSERT INTO users(laboratory_id,id,display_name) VALUES($1,$2,$3)', [lab, uid, `${nombre} ${sufijo} · SINTÉTICO`]);
  await owner.query('INSERT INTO roles(laboratory_id,id,label) VALUES($1,$2,$3)', [lab, rid, `${nombre} ${sufijo}`]);
  for (const p of permisos) {
    await owner.query("INSERT INTO role_permissions(id,laboratory_id,role_id,permission,scope,dentist_id) VALUES($1,$2,$3,$4,'laboratorio',NULL)", [randomUUID(), lab, rid, p]);
  }
  await owner.query('INSERT INTO user_roles(laboratory_id,user_id,role_id) VALUES($1,$2,$3)', [lab, uid, rid]);
  return uid;
}

before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  for (const u of ['admin', 'finanzas', 'recepcion', 'almacen']) S[u] = await sesion(u);
  await pagosYCostos(http, S.admin, CON_PAGOS);
  S.cxpUser = await usuarioCon('CxP carrera A1', ['finanzas.leer', 'finanzas.cxp']);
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
after(async () => {await limpiarAnticipos(); await pagosYCostos(http, S.admin, CON_PAGOS, false); await app.close(); await owner.end();});

// Dos peticiones a la vez. `bloqueo` es el candado que retiene el dueño; `tabla` la tabla por la que ambas esperan.
async function carrera({bloqueoSql, bloqueoParams, tabla, primera, segunda, desde = tabla}) {
  const x = await owner.connect();
  const antes = reintentos();
  let pa, pb;
  const filtro = e => e.query.includes(tabla);
  try {
    await x.query('BEGIN');
    await x.query(bloqueoSql, bloqueoParams);
    pa = primera();
    const [a] = await esperarBloqueadas(filtro, {que: `la primera petición esperando ${tabla}`});
    afirmarEsperaEn(a, {sentencia: new RegExp(`FROM ${desde}`), tabla}, 'la primera petición');
    pb = segunda();
    const dos = await esperarBloqueadas(filtro, {n: 2, que: `las dos peticiones esperando ${tabla}`});
    for (const e of dos) afirmarEsperaEn(e, {sentencia: new RegExp(`FROM ${desde}`), tabla}, 'cada petición');
  } finally {await x.query('COMMIT'); x.release();}
  const [ra, rb] = await Promise.all([pa, pb]);
  assert.equal(reintentos() - antes, 0, 'ningún interbloqueo (40P01) que el reintento ocultaría');
  for (const r of [ra, rb]) assert.ok(r.status < 500, `sin 5xx: ${JSON.stringify(r.body)}`);
  return [ra, rb];
}

// ── Cobranza ─────────────────────────────────────────────────────────────────────────────────────────────────────
async function clienteNuevo() {
  const id = randomUUID();
  await owner.query("INSERT INTO customers(laboratory_id,id,kind,display_name) VALUES($1,$2,'clinic',$3)", [lab, id, `Clínica carrera A1 ${id.slice(0, 8)} · SINTÉTICA`]);
  await owner.query("INSERT INTO customer_profiles(laboratory_id,customer_id,status,credit_days) VALUES($1,$2,'activo',30)", [lab, id]);
  return id;
}
const cuenta = async id => ok(await http.get(S.finanzas, `/api/v1/finanzas/cuentas/${id}`));
async function cargoNuevo(customerId, amount) {
  const c = await cuenta(customerId);
  return ok(await http.post(S.finanzas, '/api/v1/finanzas/notas-cargo', {customer_id: customerId, concept: 'Cargo carrera A1 · SINTÉTICO', amount, expected_account_revision: c.revision}), 201);
}
const contexto = async () => ok(await http.get(S.finanzas, '/api/v1/finanzas/contadores')).contextos_pago[0].context_id;
const bloqueoCuenta = customerId => ({bloqueoSql: 'SELECT 1 FROM customer_account_state WHERE laboratory_id=$1 AND customer_id=$2 FOR UPDATE', bloqueoParams: [lab, customerId],
  tabla: 'customer_account_state'});
const saldoCargo = async chargeId => (await uno(`SELECT (ch.amount-coalesce((SELECT sum(a.amount) FROM payment_applications a WHERE a.laboratory_id=ch.laboratory_id AND a.charge_id=ch.id),0)
  -coalesce((SELECT sum(x.amount) FROM charge_credits x WHERE x.laboratory_id=ch.laboratory_id AND x.charge_id=ch.id),0))::text AS s FROM charges ch WHERE ch.laboratory_id=$1 AND ch.id=$2`, [lab, chargeId])).s;
const aplicadoCargo = async chargeId => (await uno('SELECT coalesce(sum(amount),0)::text AS a FROM payment_applications WHERE laboratory_id=$1 AND charge_id=$2', [lab, chargeId])).a;
const creditosCargo = async chargeId => (await uno('SELECT coalesce(sum(amount),0)::text AS a FROM charge_credits WHERE laboratory_id=$1 AND charge_id=$2', [lab, chargeId])).a;
const nPagos = async customerId => (await uno('SELECT count(*)::int AS n FROM payments WHERE laboratory_id=$1 AND customer_id=$2', [lab, customerId])).n;

test('A1-1: dos pagos al mismo cargo a la vez: se aplica el primero, el segundo da 409 SALDO_CAMBIO y no queda doble aplicación', async () => {
  const customerId = await clienteNuevo();
  const cargo = await cargoNuevo(customerId, '100.00');
  const ctx = await contexto();
  const rev = (await cuenta(customerId)).revision;
  const pago = async who => http.post(who, '/api/v1/finanzas/pagos', {context_id: ctx, customer_id: customerId, amount: '60.00', method: 'efectivo', received_on: await hoy(),
    expected_account_revision: rev, applications: [{charge_id: cargo.charge_id, amount: '60.00'}]});
  const A = await sesion('finanzas'), B = await sesion('finanzas');
  const [a, b] = await carrera({...bloqueoCuenta(customerId), primera: () => pago(A), segunda: () => pago(B)});
  assert.equal(a.status, 201, JSON.stringify(a.body));
  assert.deepEqual([b.status, b.body.code], [409, 'SALDO_CAMBIO'], JSON.stringify(b.body));
  assert.equal(await aplicadoCargo(cargo.charge_id), '60.00');
  assert.equal(await saldoCargo(cargo.charge_id), '40.00');
  assert.equal(await nPagos(customerId), 1, 'el rechazado no escribió un pago');
});

test('A1-2: un pago y una nota de crédito sobre el mismo cargo a la vez: se aplica el primero, el segundo da 409 SALDO_CAMBIO', async () => {
  const customerId = await clienteNuevo();
  const cargo = await cargoNuevo(customerId, '100.00');
  const ctx = await contexto();
  const rev = (await cuenta(customerId)).revision;
  const A = await sesion('finanzas'), B = await sesion('finanzas');
  const pago = async () => http.post(A, '/api/v1/finanzas/pagos', {context_id: ctx, customer_id: customerId, amount: '70.00', method: 'efectivo', received_on: await hoy(),
    expected_account_revision: rev, applications: [{charge_id: cargo.charge_id, amount: '70.00'}]});
  const nota = () => http.post(B, '/api/v1/finanzas/notas-credito', {charge_id: cargo.charge_id, amount: '50.00', reason: 'Carrera A1 (prueba)', expected_account_revision: rev});
  const [a, b] = await carrera({...bloqueoCuenta(customerId), primera: pago, segunda: nota});
  assert.equal(a.status, 201, JSON.stringify(a.body));
  assert.deepEqual([b.status, b.body.code], [409, 'SALDO_CAMBIO'], JSON.stringify(b.body));
  assert.equal(await aplicadoCargo(cargo.charge_id), '70.00');
  assert.equal(await creditosCargo(cargo.charge_id), '0', 'la nota rechazada no dejó crédito');
  assert.equal(await saldoCargo(cargo.charge_id), '30.00', 'sin saldo negativo');
});

test('A1-5: aplicación del remanente de un pago y reverso del mismo pago a la vez: se aplica el primero, el reverso da 409 SALDO_CAMBIO y el pago sigue vigente', async () => {
  const customerId = await clienteNuevo();
  const cargo = await cargoNuevo(customerId, '100.00');
  const ctx = await contexto();
  let rev = (await cuenta(customerId)).revision;
  const p = ok(await http.post(S.finanzas, '/api/v1/finanzas/pagos', {context_id: ctx, customer_id: customerId, amount: '80.00', method: 'efectivo', received_on: await hoy(),
    expected_account_revision: rev, applications: [{charge_id: cargo.charge_id, amount: '50.00'}]}), 201);
  assert.equal(p.unapplied, '30.00');
  rev = (await cuenta(customerId)).revision;
  const A = await sesion('finanzas'), B = await sesion('finanzas');
  const aplica = () => http.post(A, `/api/v1/finanzas/pagos/${p.payment_id}/aplicacion`, {expected_account_revision: rev, applications: [{charge_id: cargo.charge_id, amount: '30.00'}]});
  const reversa = () => http.post(B, `/api/v1/finanzas/pagos/${p.payment_id}/reverso`, {expected_account_revision: rev, reason: 'Carrera A1 (prueba)'});
  const [a, b] = await carrera({...bloqueoCuenta(customerId), primera: aplica, segunda: reversa});
  assert.equal(a.status, 200, JSON.stringify(a.body));
  assert.deepEqual([a.body.applied, a.body.unapplied, a.body.status], ['80.00', '0.00', 'aplicado']);
  assert.deepEqual([b.status, b.body.code], [409, 'SALDO_CAMBIO'], JSON.stringify(b.body));
  assert.equal(await aplicadoCargo(cargo.charge_id), '80.00');
  assert.equal(await saldoCargo(cargo.charge_id), '20.00');
  assert.equal((await uno('SELECT reversed_at FROM payments WHERE laboratory_id=$1 AND id=$2', [lab, p.payment_id])).reversed_at, null);
});

// ── Cuentas por pagar ────────────────────────────────────────────────────────────────────────────────────────────
test('A1-3: dos pagos a la misma factura de proveedor a la vez: se aplica el primero, el segundo da 409 SALDO_CAMBIO y no hay sobrepago', async () => {
  const hoyMas = async d => (await uno("SELECT ($1::date+$2::int)::text AS d", [await hoy(), d])).d;
  const proveedor = ok(await http.post(S.almacen, '/api/v1/inventario/proveedores', {code: `PRVA1-${sufijo}`, name: `Proveedor carrera A1 ${sufijo} · EJEMPLO`}), 201).supplier_id;
  const sku = (await uno("SELECT id FROM skus WHERE laboratory_id=$1 AND code='SKU-TORNILLO'", [lab])).id;
  let oc = ok(await http.post(S.almacen, '/api/v1/inventario/compras/ordenes', {supplier_id: proveedor, warehouse_id: ALMACEN_PRINCIPAL, lines: [{sku_id: sku, quantity: '10'}]}), 201);
  const ocId = oc.purchase_order_id;
  let r = ok(await http.post(S.recepcion, `/api/v1/inventario/compras/ordenes/${ocId}/precios`, {expected_revision: oc.revision, lines: [{line: 1, unit_cost: '211.37'}]}));
  r = ok(await http.post(S.admin, `/api/v1/inventario/compras/ordenes/${ocId}/aprobacion`, {expected_revision: r.revision, note: 'Carrera A1 (prueba)'}));
  r = ok(await http.post(S.almacen, `/api/v1/inventario/compras/ordenes/${ocId}/envio`, {expected_revision: r.revision}));
  ok(await http.post(S.almacen, `/api/v1/inventario/compras/ordenes/${ocId}/recepcion`, {expected_revision: r.revision,
    lines: [{line: 1, new_lot: {code: `LA1-${sufijo}`, expires_at: await hoyMas(300)}, quantity: '10'}]}), 201);
  const rec = await uno(`SELECT receipt_id FROM inventory_purchase_receipt_lines WHERE laboratory_id=$1 AND purchase_order_id=$2 LIMIT 1`, [lab, ocId]);
  const cxp = await sesion(S.cxpUser);
  const det = ok(await http.get(cxp, `/api/v1/finanzas/cxp/compras/${ocId}`));
  const factura = ok(await http.post(cxp, '/api/v1/finanzas/cxp/facturas', {purchase_order_id: ocId, receipt_ids: [rec.receipt_id], supplier_folio: `FA1-${sufijo}`,
    invoice_date: await hoyMas(0), amount: '2113.70', expected_supplier_revision: det.supplier_revision}), 201);
  const rev = ok(await http.get(cxp, `/api/v1/finanzas/cxp/proveedores/${proveedor}`)).revision;
  const A = await sesion(S.cxpUser), B = await sesion(S.cxpUser);
  const pago = async who => http.post(who, '/api/v1/finanzas/cxp/pagos', {supplier_id: proveedor, amount: '1500.00', method: 'efectivo', paid_on: await hoyMas(0),
    expected_supplier_revision: rev, applications: [{invoice_id: factura.invoice_id, amount: '1500.00'}]});
  const [a, b] = await carrera({bloqueoSql: 'SELECT 1 FROM supplier_account_state WHERE laboratory_id=$1 AND supplier_id=$2 FOR UPDATE', bloqueoParams: [lab, proveedor],
    tabla: 'supplier_account_state', primera: () => pago(A), segunda: () => pago(B)});
  assert.equal(a.status, 201, JSON.stringify(a.body));
  assert.deepEqual([b.status, b.body.code], [409, 'SALDO_CAMBIO'], JSON.stringify(b.body));
  const aplicado = (await uno('SELECT coalesce(sum(amount),0)::text AS a FROM supplier_payment_applications WHERE laboratory_id=$1 AND invoice_id=$2', [lab, factura.invoice_id])).a;
  assert.equal(aplicado, '1500.00');
  assert.equal((await uno('SELECT (si.amount-$3::numeric)::text AS s FROM supplier_invoices si WHERE si.laboratory_id=$1 AND si.id=$2', [lab, factura.invoice_id, aplicado])).s, '613.70');
  assert.equal((await uno('SELECT count(*)::int AS n FROM supplier_payments WHERE laboratory_id=$1 AND supplier_id=$2', [lab, proveedor])).n, 1);
});

// ── Nómina ───────────────────────────────────────────────────────────────────────────────────────────────────────
test('A1-4: dos pagos de nómina al mismo empleado a la vez: se registra el primero, el segundo da 409 REVISION_CAMBIO y el total pagado es uno solo', async () => {
  const emp = (await uno("SELECT id FROM staff_members WHERE laboratory_id=$1 AND employee_code='EMP-01'", [lab])).id;
  let list = ok(await http.get(S.finanzas, '/api/v1/nomina/periodos'));
  let p = list.items.find(x => ['abierto', 'en_revision'].includes(x.estado));
  if (!p) {
    const desde = list.ultimo_hasta ? (await uno('SELECT ($1::date+1)::text AS d', [list.ultimo_hasta])).d : await hoy();
    const hasta = (await uno('SELECT greatest($1::date+14,$2::date)::text AS d', [desde, await hoy()])).d;
    ok(await http.post(S.finanzas, '/api/v1/nomina/periodos', {desde, hasta, etiqueta: 'Periodo carrera A1'}), 201);
    list = ok(await http.get(S.finanzas, '/api/v1/nomina/periodos'));
    p = list.items.find(x => x.estado === 'abierto');
  }
  const url = `/api/v1/nomina/periodos/${p.id}`;
  let r = p.estado === 'abierto' ? ok(await http.post(S.finanzas, `${url}/calculo`, {expected_revision: p.revision})) : {revision: p.revision};
  r = ok(await http.post(S.finanzas, `${url}/revision`, {expected_revision: (await http.get(S.finanzas, url)).body.periodo.revision}));
  r = ok(await http.post(S.finanzas, `${url}/ajustes`, {expected_revision: r.revision, staff_id: emp, monto: '120.00', motivo: 'Bono carrera A1 (prueba)'}), 201);
  // Aprueba otra persona (Recepción, «Pagos y costos» de fábrica): quien registró el ajuste no aprueba.
  r = ok(await http.post(S.recepcion, `${url}/aprobacion`, {expected_revision: r.revision}));
  assert.equal(r.status, 'aprobado');
  const rev = (await http.get(S.finanzas, url)).body.periodo.revision;
  // Total esperado, calculado aparte del servidor: líneas del último cálculo + ajustes del empleado, a centavos.
  const esperado = (await uno(`SELECT round(coalesce((SELECT sum(amount) FROM payroll_lines WHERE laboratory_id=$1 AND period_id=$2 AND staff_id=$3
      AND run=(SELECT max(run) FROM payroll_runs WHERE laboratory_id=$1 AND period_id=$2)),0)
    +coalesce((SELECT sum(amount) FROM payroll_adjustments WHERE laboratory_id=$1 AND period_id=$2 AND staff_id=$3),0),2)::numeric(14,4)::text AS t`, [lab, p.id, emp])).t;
  const A = await sesion('finanzas'), B = await sesion('finanzas');
  const pago = who => http.post(who, `${url}/pagos`, {expected_revision: rev, staff_ids: [emp], metodo: 'efectivo'});
  const [a, b] = await carrera({bloqueoSql: 'SELECT 1 FROM payroll_periods WHERE laboratory_id=$1 AND id=$2 FOR UPDATE', bloqueoParams: [lab, p.id],
    tabla: 'payroll_periods', primera: () => pago(A), segunda: () => pago(B)});
  assert.equal(a.status, 200, JSON.stringify(a.body));
  assert.equal(a.body.pagos[0].amount, esperado);
  assert.deepEqual([b.status, b.body.code], [409, 'REVISION_CAMBIO'], JSON.stringify(b.body));
  const pagado = await uno('SELECT count(*)::int AS n,coalesce(sum(amount),0)::text AS total FROM payroll_payments WHERE laboratory_id=$1 AND period_id=$2 AND staff_id=$3 AND reversed_at IS NULL', [lab, p.id, emp]);
  assert.deepEqual(pagado, {n: 1, total: esperado});
});

// ── Anticipo: validación de Caja contra reverso del mismo pago ──────────────────────────────────────────────────────
// La «aprobación» real de un pago de anticipo es la validación de Caja (revisarAnticipo); el reverso es /pagos/:id/reverso.
// Ambos bloquean primero la ORDEN (order_admin/orders FOR UPDATE, como leerOrden) y después la cuenta del cliente: la barrera es la orden. Resultado exigido, igual que en secuencia: el primero
// en la cola gana y el otro da un 409 de negocio; nunca un pago reversado con el anticipo «validado».
test('A1-6: Caja valida el anticipo de un pago y otra petición reversa ese mismo pago a la vez: gana el primero, el otro da 409 y no queda pago reversado con anticipo validado', async () => {
  // Datos sintéticos mínimos: una orden de la semilla sin anticipo vigente, su cliente y un pago de anticipo por validar.
  const orden = await uno(`SELECT o.id,o.customer_id FROM orders o JOIN order_admin a ON (a.laboratory_id,a.order_id)=(o.laboratory_id,o.id)
    WHERE o.laboratory_id=$1 AND a.cancelled_at IS NULL AND a.delivered_at IS NULL
      AND NOT EXISTS (SELECT 1 FROM order_prepayments x WHERE x.laboratory_id=o.laboratory_id AND x.order_id=o.id) ORDER BY o.id LIMIT 1`, [lab]);
  assert.ok(orden, 'la semilla trae al menos una orden abierta sin anticipo');
  const customerId = orden.customer_id;
  await cargoNuevo(customerId, '10.00'); // deja creada y vigente la ficha de la cuenta del cliente
  const ctx = await contexto();
  const paymentId = randomUUID(), prepaymentId = randomUUID(), op = randomUUID();
  await owner.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash,status,http_status,result) VALUES($1,$2,$3,'guardarConfiguracion','anticipo-A1-SINTETICO','confirmed',200,'{}')",
    [lab, S.finanzas.user, op]);
  await owner.query(`INSERT INTO payments(laboratory_id,id,customer_id,amount,method,reference,received_on,context_id,recorded_by,operation_id)
    VALUES($1,$2,$3,'90.00','transferencia','REF-A1-SINTETICA',$4,$5,$6,$7)`, [lab, paymentId, customerId, await hoy(), ctx, S.finanzas.user, op]);
  await owner.query(`INSERT INTO order_prepayments(laboratory_id,id,order_id,customer_id,payment_id,pct,quote_revision,quote_total,discount_amount,total,registered_by,operation_id)
    VALUES($1,$2,$3,$4,$5,10,1,100,10,90,$6,$7)`, [lab, prepaymentId, orden.id, customerId, paymentId, S.finanzas.user, op]);
  pagosDeAnticipo.push({paymentId, customerId});
  const rev = (await cuenta(customerId)).revision;
  const A = await sesion('finanzas'), B = await sesion('finanzas');
  const valida = () => http.post(A, `/api/v1/finanzas/anticipos/${prepaymentId}/validacion`, {});
  const reversa = () => http.post(B, `/api/v1/finanzas/pagos/${paymentId}/reverso`, {expected_account_revision: rev, reason: 'Carrera A1 anticipo (prueba)'});
  const [a, b] = await carrera({bloqueoSql: 'SELECT 1 FROM order_admin WHERE laboratory_id=$1 AND order_id=$2 FOR UPDATE', bloqueoParams: [lab, orden.id],
    tabla: 'order_admin', desde: 'orders', primera: valida, segunda: reversa});
  assert.equal(a.status, 200, JSON.stringify(a.body));
  assert.equal(a.body.status, 'validado');
  assert.deepEqual([b.status, b.body.code], [409, 'SALDO_CAMBIO'], `el reverso que llega segundo debe dar su 409 de negocio: ${JSON.stringify(b.body)}`);
  const anticipo = await uno('SELECT status FROM order_prepayments WHERE laboratory_id=$1 AND id=$2', [lab, prepaymentId]);
  const pago = await uno('SELECT reversed_at FROM payments WHERE laboratory_id=$1 AND id=$2', [lab, paymentId]);
  assert.equal(anticipo.status, 'validado');
  assert.equal(pago.reversed_at, null, 'un pago reversado no puede tener su anticipo validado');
});
