import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner, sesion, nuevaApp, cliente, config, USERS, pagosYCostos, ALMACEN_PRINCIPAL} from './helpers.js';

// Finanzas fase 2 sobre PostgreSQL real: cuentas por pagar contra las compras de Inventarios (facturas, pagos,
// aplicaciones, reverso, anulación, antigüedad), valuación de inventario (la de Inventarios desglosada), activos
// (depreciación configurable) y rentabilidad por orden (material valorado por Inventarios, mano de obra de Destajo).
// Cada prueba crea sus propias compras con un proveedor nuevo, así se puede repetir sobre la misma base de prueba.
let app, http;
const S = {};
const lab = config.labId;
before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  for (const u of ['admin', 'coordinador', 'tecnico', 'finanzas', 'lectura', 'almacen', 'recepcion']) S[u] = await sesion(u);
  // DEC-5: en la semilla de desarrollo solo el usuario recepcion tiene el rol «Pagos y costos»; estas pruebas usan los perfiles a los que el administrador del laboratorio
  // se lo daría (comando real). Los valores de fábrica se prueban en pagos-costos.test.js.
  await pagosYCostos(http, S.admin, CON_PAGOS);
  // Usuario SINTÉTICO con finanzas.leer únicamente (sin costos de inventario, sin nómina, sin equipos): fixture de permisos.
  const role = randomUUID(), user = randomUUID();
  await owner.query('INSERT INTO roles(laboratory_id,id,label) VALUES($1,$2,$3)', [lab, role, `Solo lectura de finanzas ${role.slice(0, 6)} (prueba)`]);
  await owner.query("INSERT INTO role_permissions(id,laboratory_id,role_id,permission,scope,dentist_id) VALUES($1,$2,$3,'finanzas.leer','laboratorio',NULL)", [randomUUID(), lab, role]);
  await owner.query('INSERT INTO users(laboratory_id,id,display_name) VALUES($1,$2,$3)', [lab, user, 'Lector de finanzas (prueba) · SINTÉTICO']);
  await owner.query('INSERT INTO user_roles(laboratory_id,user_id,role_id) VALUES($1,$2,$3)', [lab, user, role]);
  S.lector = await sesion(user);
});
after(async () => {await pagosYCostos(http, S.admin, CON_PAGOS, false); await app.close(); await owner.end();});
const CON_PAGOS = ['recepcion', 'finanzas', 'lectura', 'admin'];

const hoy = async () => (await owner.query('SELECT (clock_timestamp() AT TIME ZONE $1)::date::text AS d', [config.laboratoryTimezone])).rows[0].d;
const masDias = async (d, n) => (await owner.query('SELECT ($1::date+$2::int)::text AS d', [d, n])).rows[0].d;
const codigo = prefijo => `${prefijo}-${randomUUID().slice(0, 6).toUpperCase()}`;
const sku = async code => (await owner.query('SELECT id FROM skus WHERE laboratory_id=$1 AND code=$2', [lab, code])).rows[0].id;
// Centavos exactos (BigInt) para comparar importes de texto sin flotantes.
const cents = v => {const [e, d = ''] = String(v).replace('-', '').split('.'); return BigInt(e + d.padEnd(2, '0').slice(0, 2)) * (String(v).startsWith('-') ? -1n : 1n);};
const deCents = n => {const neg = n < 0n, a = (neg ? -n : n).toString().padStart(3, '0'); return `${neg ? '-' : ''}${a.slice(0, -2)}.${a.slice(-2)}`;};
const sumar = vs => deCents(vs.reduce((a, v) => a + cents(v ?? '0'), 0n));

// Compra real por los comandos de Inventarios: proveedor nuevo, OC enviada y (opcional) recibida.
async function compra({proveedor = null, cantidad = '10', costo = '92.5', recibir = true, enviar = true} = {}) {
  let prv = proveedor;
  if (!prv) {
    const r = await http.post(S.almacen, '/api/v1/inventario/proveedores', {code: codigo('PRVF'), name: `Proveedor de prueba finanzas ${randomUUID().slice(0, 4)} · EJEMPLO`});
    assert.equal(r.status, 201, JSON.stringify(r.body));
    prv = {id: r.body.supplier_id, code: r.body.supplier_code};
  }
  let r = await http.post(S.almacen, '/api/v1/inventario/compras/ordenes', {supplier_id: prv.id, warehouse_id: ALMACEN_PRINCIPAL,
    lines: [{sku_id: await sku('SKU-TORNILLO'), quantity: cantidad}]});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const oc = r.body.purchase_order_id;
  // AUD-03: Almacén prepara la OC sin precio; lo captura quien tiene el permiso de costos (aquí Finanzas, con «Pagos y costos»).
  assert.equal((await http.post(S.finanzas, `/api/v1/inventario/compras/ordenes/${oc}/precios`, {expected_revision: '1', lines: [{line: 1, unit_cost: costo}]})).status, 200);
  if (enviar) {
    // Aprobación obligatoria de la OC (043): la aprueba Administración, distinta de quien compra.
    assert.equal((await http.post(S.admin, `/api/v1/inventario/compras/ordenes/${oc}/aprobacion`, {expected_revision: '2', note: 'Compra conforme (prueba)'})).status, 200);
    assert.equal((await http.post(S.almacen, `/api/v1/inventario/compras/ordenes/${oc}/envio`, {expected_revision: '3'})).status, 200);
  }
  if (recibir) {
    r = await http.post(S.almacen, `/api/v1/inventario/compras/ordenes/${oc}/recepcion`, {expected_revision: '4',
      lines: [{line: 1, new_lot: {code: codigo('LT'), expires_at: await masDias(await hoy(), 300)}, quantity: cantidad}]});
    assert.equal(r.status, 201, JSON.stringify(r.body));
  }
  const det = await http.get(S.finanzas, `/api/v1/finanzas/cxp/compras/${oc}`);
  assert.equal(det.status, 200, JSON.stringify(det.body));
  return {prv, oc, folio: det.body.folio, receipts: det.body.receipts.map(x => x.id)};
}
async function revision(supplierId, who = S.finanzas) {
  const r = await http.get(who, `/api/v1/finanzas/cxp/proveedores/${supplierId}`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body.revision;
}
async function factura(c, body = {}) {
  const r = await http.post(S.finanzas, '/api/v1/finanzas/cxp/facturas', {purchase_order_id: c.oc, receipt_ids: c.receipts, supplier_folio: codigo('F'),
    invoice_date: await hoy(), amount: '925.00', expected_supplier_revision: await revision(c.prv.id), ...body});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body;
}
const saldoFactura = async id => (await owner.query(`SELECT (i.amount-coalesce((SELECT sum(a.amount) FROM supplier_payment_applications a WHERE a.laboratory_id=i.laboratory_id
  AND a.invoice_id=i.id),0))::text AS s FROM supplier_invoices i WHERE i.id=$1`, [id])).rows[0].s;

test('fase 2 · lecturas: finanzas, dirección y administración leen; coordinación, técnico y almacén reciben 403', async () => {
  const urls = ['/api/v1/finanzas/cxp/resumen', '/api/v1/finanzas/cxp/compras', '/api/v1/finanzas/cxp/facturas', '/api/v1/finanzas/cxp/proveedores',
    '/api/v1/finanzas/cxp/pagos', '/api/v1/finanzas/cxp/aging', '/api/v1/finanzas/rentabilidad/ordenes', '/api/v1/finanzas/rentabilidad/unidades',
    '/api/v1/finanzas/inventario/valuacion', '/api/v1/finanzas/activos'];
  for (const url of urls) {
    for (const who of ['finanzas', 'lectura', 'admin']) assert.equal((await http.get(S[who], url)).status, 200, `${who} ${url}`);
    for (const who of ['coordinador', 'tecnico', 'almacen']) assert.equal((await http.get(S[who], url)).status, 403, `${who} ${url}`);
    // DEC-5: Recepción («Pagos y costos» en la semilla de desarrollo) ve la valuación del inventario (costos) y nada más de Finanzas.
    assert.equal((await http.get(S.recepcion, url)).status, url === '/api/v1/finanzas/inventario/valuacion' ? 200 : 403, `recepcion ${url}`);
  }
  assert.equal((await app.inject({url: '/api/v1/finanzas/cxp/facturas'})).statusCode, 401);
  // Solo finanzas.leer: CxP y rentabilidad sí (sin costos ni nómina); valuación (inventario.costos) y activos (equipos.leer) no.
  assert.equal((await http.get(S.lector, '/api/v1/finanzas/cxp/facturas')).status, 200);
  assert.equal((await http.get(S.lector, '/api/v1/finanzas/inventario/valuacion')).status, 403);
  assert.equal((await http.get(S.lector, '/api/v1/finanzas/activos')).status, 403);
  const rl = (await http.get(S.lector, '/api/v1/finanzas/rentabilidad/ordenes?actualizar=1')).body;
  assert.equal(rl.visibilidad.material, false);
  assert.equal(rl.visibilidad.mano_obra, false);
  assert.ok(rl.items.length > 0 && rl.items.every(i => i.material === null && i.mano_obra === null && i.margen === null && i.motivos.some(m => /permiso/.test(m))));
  // Parámetros inválidos → 400; detalle inexistente → 404.
  assert.equal((await http.get(S.finanzas, '/api/v1/finanzas/cxp/facturas?estado=rara')).status, 400);
  assert.equal((await http.get(S.finanzas, '/api/v1/finanzas/rentabilidad/ordenes?actualizar=1&desde=2026-02-30')).status, 400);
  assert.equal((await http.get(S.finanzas, `/api/v1/finanzas/cxp/pagos/${randomUUID()}`)).status, 404);
  assert.equal((await http.get(S.finanzas, `/api/v1/finanzas/cxp/compras/${randomUUID()}`)).status, 404);
  // Contadores: CxP y efectivo de Logística por recibir; facultades de fase 2 evaluadas por el servidor.
  const k = (await http.get(S.finanzas, '/api/v1/finanzas/contadores')).body;
  for (const campo of ['saldo', 'vencido', 'facturas_abiertas', 'facturas_vencidas', 'recepciones_sin_factura']) assert.ok(campo in k.cxp, campo);
  assert.match(k.efectivo_por_recibir.monto, /^\d+\.\d{2}$/);
  assert.equal(k.puede.cxp, true);
  assert.equal(k.puede.reversar_cxp, true);
  const d = (await http.get(S.lectura, '/api/v1/finanzas/contadores')).body;
  assert.equal(d.puede.cxp, false);
  assert.equal(d.puede.activos, false);
});

test('CxP · factura de proveedor contra OC y recepciones: vencimiento por días de crédito, conciliación y rechazos', async () => {
  const c = await compra();
  const base = {purchase_order_id: c.oc, receipt_ids: c.receipts, supplier_folio: 'FAC-100', invoice_date: await masDias(await hoy(), -3), amount: '1073.00'};
  assert.equal((await http.post(S.lectura, '/api/v1/finanzas/cxp/facturas', {...base, expected_supplier_revision: '0'})).status, 403);
  assert.equal((await http.post(S.coordinador, '/api/v1/finanzas/cxp/facturas', {...base, expected_supplier_revision: '0'})).status, 403);
  assert.equal((await http.post(S.finanzas, '/api/v1/finanzas/cxp/facturas', {...base, iva: '16', expected_supplier_revision: '0'})).status, 400);
  assert.equal((await http.post(S.finanzas, '/api/v1/finanzas/cxp/facturas', {...base, amount: '10.001', expected_supplier_revision: '0'})).status, 400);
  let r = await http.post(S.finanzas, '/api/v1/finanzas/cxp/facturas', {...base, invoice_date: await masDias(await hoy(), 2), expected_supplier_revision: '0'});
  assert.equal(r.status, 422);
  assert.equal(r.body.code, 'FECHA_FUTURA');
  r = await http.post(S.finanzas, '/api/v1/finanzas/cxp/facturas', {...base, expected_supplier_revision: '7'});
  assert.equal(r.status, 409);
  assert.equal(r.body.code, 'SALDO_CAMBIO');
  // Alta: proveedor sin días propios → valor por defecto de finanzas.cxp; la diferencia contra lo recibido es informativa.
  const politica = (await http.get(S.finanzas, '/api/v1/configuracion/ajustes/finanzas.cxp')).body;
  const key = randomUUID();
  r = await http.post(S.finanzas, '/api/v1/finanzas/cxp/facturas', {...base, expected_supplier_revision: '0'}, {key});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(r.body.credit_days, String(politica.payload.dias_credito_default));
  assert.equal(r.body.due_date, await masDias(base.invoice_date, politica.payload.dias_credito_default));
  assert.equal(r.body.received_value, '925.00');
  assert.equal(r.body.difference, '148.00');
  assert.match(r.body.folio, /^FP-\d{5}$/);
  const f1 = r.body;
  // Reintento con la misma clave: mismo resultado, sin duplicar.
  const replay = await http.post(S.finanzas, '/api/v1/finanzas/cxp/facturas', {...base, expected_supplier_revision: '0'}, {key});
  assert.equal(replay.status, 201);
  assert.equal(replay.body.invoice_id, f1.invoice_id);
  const db = (await owner.query(`SELECT i.supplier_id,i.due_date::text AS due,i.credit_days,(SELECT count(*) FROM supplier_invoice_receipts s WHERE s.invoice_id=i.id)::int AS rec
    FROM supplier_invoices i WHERE i.laboratory_id=$1 AND i.purchase_order_id=$2`, [lab, c.oc])).rows;
  assert.equal(db.length, 1);
  assert.equal(db[0].supplier_id, c.prv.id);
  assert.equal(db[0].rec, 1);
  assert.ok((await owner.query("SELECT 1 FROM audit_entries WHERE laboratory_id=$1 AND entity='factura_proveedor' AND entity_id=$2 AND action='factura_proveedor_registrada'",
    [lab, f1.invoice_id])).rowCount === 1);
  // Mismo folio del proveedor (sin distinguir mayúsculas ni espacios) → 409; recepción ya amparada → 409.
  r = await http.post(S.finanzas, '/api/v1/finanzas/cxp/facturas', {...base, receipt_ids: [], supplier_folio: ' fac-100 ', expected_supplier_revision: f1.supplier_revision});
  assert.equal(r.body.code, 'FOLIO_PROVEEDOR_DUPLICADO');
  r = await http.post(S.finanzas, '/api/v1/finanzas/cxp/facturas', {...base, supplier_folio: 'FAC-101', expected_supplier_revision: f1.supplier_revision});
  assert.equal(r.body.code, 'RECEPCION_YA_FACTURADA');
  // Recepción de otra OC → 422; OC en borrador → 409.
  const otra = await compra({proveedor: c.prv});
  r = await http.post(S.finanzas, '/api/v1/finanzas/cxp/facturas', {...base, receipt_ids: otra.receipts, supplier_folio: 'FAC-102', expected_supplier_revision: f1.supplier_revision});
  assert.equal(r.status, 422);
  assert.equal(r.body.code, 'RECEPCION_AJENA');
  const borrador = await compra({proveedor: c.prv, enviar: false, recibir: false});
  r = await http.post(S.finanzas, '/api/v1/finanzas/cxp/facturas', {...base, purchase_order_id: borrador.oc, receipt_ids: [], supplier_folio: 'FAC-103',
    expected_supplier_revision: f1.supplier_revision});
  assert.equal(r.status, 409);
  assert.equal(r.body.code, 'OC_NO_FACTURABLE');
  // Lecturas: conciliación y estado de la factura; la OC muestra lo facturado y la otra OC su recepción sin factura.
  const lista = (await http.get(S.finanzas, `/api/v1/finanzas/cxp/facturas?supplier_id=${c.prv.id}`)).body.items;
  const fila = lista.find(x => x.id === f1.invoice_id);
  assert.equal(fila.conciliacion, 'diferencia');
  assert.equal(fila.difference, '148.00');
  assert.equal(fila.estado, 'abierta');
  assert.equal(fila.balance, '1073.00');
  const compras = (await http.get(S.finanzas, `/api/v1/finanzas/cxp/compras?supplier_id=${c.prv.id}`)).body.items;
  assert.equal(compras.find(x => x.id === c.oc).invoiced_amount, '1073.00');
  assert.equal(compras.find(x => x.id === otra.oc).receipts_without_invoice, 1);
  // Días de crédito propios del proveedor (configuración versionada): la siguiente factura vence con ellos.
  const nuevo = {...politica.payload, dias_por_proveedor: {...politica.payload.dias_por_proveedor, [c.prv.code]: 10}};
  r = await http.post(S.finanzas, '/api/v1/configuracion/ajustes/finanzas.cxp', {expected_revision: politica.revision, payload: nuevo, reason: 'Crédito de proveedor de prueba'});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const f2 = await factura(otra, {supplier_folio: 'FAC-104', invoice_date: base.invoice_date});
  assert.equal(f2.credit_days, '10');
  assert.equal(f2.due_date, await masDias(base.invoice_date, 10));
  assert.equal(f2.difference, '0.00');
  r = await http.post(S.finanzas, '/api/v1/configuracion/ajustes/finanzas.cxp', {expected_revision: r.body.revision, payload: politica.payload, reason: 'Restaurar valores de ejemplo'});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const proveedor = (await http.get(S.finanzas, `/api/v1/finanzas/cxp/proveedores/${c.prv.id}`)).body;
  assert.equal(proveedor.saldo, '1998.00');
  assert.equal(proveedor.facturas_abiertas.length, 2);
});

test('CxP · pagos a proveedor: aplicaciones, anticipo, reverso con motivo, anulación y antigüedad', async () => {
  const c = await compra();
  const fa = await factura(c, {supplier_folio: 'A-1'});
  const sinRecibir = await compra({proveedor: c.prv, recibir: false, cantidad: '5', costo: '100'});
  const fb = await factura(sinRecibir, {receipt_ids: [], supplier_folio: 'B-1', amount: '500.00'});
  // AUD-14 (b) (David, 2026-10-06; 074): sin recepción, todo el importe de B excede lo recibido y no se paga sin la autorización de
  // otra persona; Administración (con cuentas por pagar) la autoriza con motivo para seguir con el recorrido de pagos.
  assert.deepEqual([fb.excess, fb.requires_authorization], ['500.00', true]);
  const aut = await http.post(S.admin, `/api/v1/finanzas/cxp/facturas/${fb.invoice_id}/autorizacion-excedente`, {reason: 'Anticipo pactado antes de la entrega (prueba)',
    expected_supplier_revision: await revision(c.prv.id)});
  assert.equal(aut.status, 200, JSON.stringify(aut.body));
  const pagoBase = {supplier_id: c.prv.id, method: 'transferencia', reference: 'SPEI-PRUEBA-1', paid_on: await hoy()};
  // Transferencia sin referencia → 400; aplicaciones por encima del saldo o del pago → 422; factura de otro proveedor → 422.
  assert.equal((await http.post(S.finanzas, '/api/v1/finanzas/cxp/pagos', {...pagoBase, reference: null, amount: '10', expected_supplier_revision: await revision(c.prv.id)})).status, 400);
  let r = await http.post(S.finanzas, '/api/v1/finanzas/cxp/pagos', {...pagoBase, amount: '1000.00', expected_supplier_revision: await revision(c.prv.id),
    applications: [{invoice_id: fb.invoice_id, amount: '600.00'}]});
  assert.equal(r.body.code, 'APLICACION_EXCEDE_SALDO');
  r = await http.post(S.finanzas, '/api/v1/finanzas/cxp/pagos', {...pagoBase, amount: '100.00', expected_supplier_revision: await revision(c.prv.id),
    applications: [{invoice_id: fb.invoice_id, amount: '200.00'}]});
  assert.equal(r.body.code, 'APLICACION_EXCEDE_PAGO');
  const ajena = await compra();
  const fx = await factura(ajena, {supplier_folio: 'X-1'});
  r = await http.post(S.finanzas, '/api/v1/finanzas/cxp/pagos', {...pagoBase, amount: '100.00', expected_supplier_revision: await revision(c.prv.id),
    applications: [{invoice_id: fx.invoice_id, amount: '100.00'}]});
  assert.equal(r.body.code, 'FACTURA_AJENA');
  assert.equal((await http.post(S.lectura, '/api/v1/finanzas/cxp/pagos', {...pagoBase, amount: '1.00', expected_supplier_revision: '0'})).status, 403);
  // Pago aplicado a dos facturas (A completa, B parcial).
  r = await http.post(S.finanzas, '/api/v1/finanzas/cxp/pagos', {...pagoBase, amount: '1000.00', expected_supplier_revision: await revision(c.prv.id),
    applications: [{invoice_id: fa.invoice_id, amount: '925.00'}, {invoice_id: fb.invoice_id, amount: '75.00'}]});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(r.body.status, 'aplicado');
  assert.equal(r.body.unapplied, '0.00');
  const p1 = r.body;
  assert.equal(await saldoFactura(fa.invoice_id), '0.00');
  assert.equal(await saldoFactura(fb.invoice_id), '425.00');
  // Anticipo en efectivo sin aplicar y su aplicación posterior.
  r = await http.post(S.finanzas, '/api/v1/finanzas/cxp/pagos', {...pagoBase, method: 'efectivo', reference: null, amount: '300.00', expected_supplier_revision: p1.supplier_revision});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(r.body.status, 'sin_aplicar');
  const p2 = r.body;
  r = await http.post(S.finanzas, `/api/v1/finanzas/cxp/pagos/${p2.payment_id}/aplicacion`, {expected_supplier_revision: p2.supplier_revision,
    applications: [{invoice_id: fb.invoice_id, amount: '301.00'}]});
  assert.equal(r.body.code, 'APLICACION_EXCEDE_PAGO');
  r = await http.post(S.finanzas, `/api/v1/finanzas/cxp/pagos/${p2.payment_id}/aplicacion`, {expected_supplier_revision: p2.supplier_revision,
    applications: [{invoice_id: fb.invoice_id, amount: '300.00'}]});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.status, 'aplicado');
  assert.equal(await saldoFactura(fb.invoice_id), '125.00');
  // La factura con pagos no se anula.
  r = await http.post(S.finanzas, `/api/v1/finanzas/cxp/facturas/${fb.invoice_id}/anulacion`, {reason: 'Captura duplicada (prueba)', expected_supplier_revision: r.body.supplier_revision});
  assert.equal(r.status, 409);
  assert.equal(r.body.code, 'FACTURA_CON_PAGOS');
  // Reverso: dirección 403; sin motivo 400; revisión vieja 409; correcto restituye los saldos de A y B.
  let rev = await revision(c.prv.id);
  assert.equal((await http.post(S.lectura, `/api/v1/finanzas/cxp/pagos/${p1.payment_id}/reverso`, {expected_supplier_revision: rev, reason: 'x'})).status, 403);
  assert.equal((await http.post(S.finanzas, `/api/v1/finanzas/cxp/pagos/${p1.payment_id}/reverso`, {expected_supplier_revision: rev, reason: ' '})).status, 400);
  assert.equal((await http.post(S.finanzas, `/api/v1/finanzas/cxp/pagos/${p1.payment_id}/reverso`, {expected_supplier_revision: '1', reason: 'Prueba'})).body.code, 'SALDO_CAMBIO');
  r = await http.post(S.finanzas, `/api/v1/finanzas/cxp/pagos/${p1.payment_id}/reverso`, {expected_supplier_revision: rev, reason: 'Transferencia devuelta por el banco (prueba)'});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.reversed, true);
  assert.equal(r.body.facturas_restituidas, '2');
  assert.equal(await saldoFactura(fa.invoice_id), '925.00');
  assert.equal(await saldoFactura(fb.invoice_id), '200.00');
  r = await http.post(S.finanzas, `/api/v1/finanzas/cxp/pagos/${p1.payment_id}/reverso`, {expected_supplier_revision: r.body.supplier_revision, reason: 'Otra vez'});
  assert.equal(r.body.code, 'YA_REVERSADO');
  rev = await revision(c.prv.id);
  r = await http.post(S.finanzas, `/api/v1/finanzas/cxp/pagos/${p1.payment_id}/aplicacion`, {expected_supplier_revision: rev, applications: [{invoice_id: fa.invoice_id, amount: '1.00'}]});
  assert.equal(r.body.code, 'PAGO_REVERSADO');
  const det = (await http.get(S.finanzas, `/api/v1/finanzas/cxp/pagos/${p1.payment_id}`)).body;
  assert.equal(det.status, 'reversado');
  assert.equal(det.reversal_reason, 'Transferencia devuelta por el banco (prueba)');
  assert.equal(sumar(det.aplicaciones.map(a => a.amount)), '0.00');
  // Anular B: primero se reversa el anticipo aplicado; después la anulación (una vez) libera la factura.
  r = await http.post(S.finanzas, `/api/v1/finanzas/cxp/pagos/${p2.payment_id}/reverso`, {expected_supplier_revision: rev, reason: 'Anticipo devuelto (prueba)'});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await http.post(S.finanzas, `/api/v1/finanzas/cxp/facturas/${fb.invoice_id}/anulacion`, {reason: 'Captura con importe equivocado (prueba)', expected_supplier_revision: r.body.supplier_revision});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.cancelled, true);
  r = await http.post(S.finanzas, `/api/v1/finanzas/cxp/facturas/${fb.invoice_id}/anulacion`, {reason: 'Otra vez', expected_supplier_revision: r.body.supplier_revision});
  assert.equal(r.body.code, 'YA_ANULADA');
  r = await http.post(S.finanzas, '/api/v1/finanzas/cxp/pagos', {...pagoBase, amount: '10.00', expected_supplier_revision: await revision(c.prv.id),
    applications: [{invoice_id: fb.invoice_id, amount: '10.00'}]});
  assert.equal(r.body.code, 'FACTURA_ANULADA');
  // El mismo folio del proveedor puede volver a capturarse una vez anulada la factura anterior.
  const fb2 = await factura(sinRecibir, {receipt_ids: [], supplier_folio: 'B-1', amount: '500.00'});
  assert.notEqual(fb2.invoice_id, fb.invoice_id);
  // Antigüedad: el saldo del proveedor por tramo suma su total; la factura A (con fecha de hace 60 días) cae vencida.
  const vieja = await compra({proveedor: c.prv});
  const fv = await factura(vieja, {supplier_folio: 'V-1', invoice_date: await masDias(await hoy(), -60)});
  const ag = (await http.get(S.finanzas, '/api/v1/finanzas/cxp/aging')).body;
  const fila = ag.proveedores.find(p => p.supplier_id === c.prv.id);
  assert.equal(fila.total, sumar(fila.por_tramo));
  assert.equal(fila.total, sumar(['925.00', '500.00', '925.00']));
  const fvAg = fila.facturas.find(f => f.id === fv.invoice_id);
  assert.ok(fvAg.dias > 0 && fvAg.tramo > 0, JSON.stringify(fvAg));
  assert.equal(ag.total, sumar(ag.tramos.map(t => t.monto)));
  const lista = (await http.get(S.finanzas, `/api/v1/finanzas/cxp/pagos?supplier_id=${c.prv.id}`)).body.items;
  assert.equal(lista.filter(p => p.status === 'reversado').length, 2);
  assert.ok((await owner.query("SELECT 1 FROM audit_entries WHERE laboratory_id=$1 AND entity='pago_proveedor' AND entity_id=$2 AND action='pago_proveedor_reversado'",
    [lab, p1.payment_id])).rowCount === 1);
});

test('valuación de inventario: total, almacenes y categorías coinciden con el valor de Inventarios', async () => {
  const fin = await http.get(S.finanzas, '/api/v1/finanzas/inventario/valuacion');
  assert.equal(fin.status, 200, JSON.stringify(fin.body));
  const inv = (await http.get(S.finanzas, '/api/v1/inventario/valor')).body;
  const v = fin.body;
  assert.equal(v.method, inv.method);
  assert.equal(v.totals.total, inv.totals.total);
  assert.equal(v.totals.apto, inv.totals.apto);
  assert.equal(v.totals.perdida, inv.totals.perdida);
  assert.equal(v.totals.posiciones_sin_costo, inv.totals.posiciones_sin_costo);
  assert.equal(sumar(v.by_warehouse.map(w => w.valor)), v.totals.total);
  assert.equal(sumar(v.by_category.map(w => w.valor)), v.totals.total);
  assert.equal(sumar(v.cells.map(w => w.valor)), v.totals.total);
  for (const w of inv.by_warehouse) assert.equal(v.by_warehouse.find(x => x.warehouse_id === w.warehouse_id)?.valor, w.valor, w.warehouse_code);
  for (const s of inv.by_state) assert.equal(v.by_state.find(x => x.state === s.state).valor, s.valor, s.state);
  assert.ok(v.by_category.some(cat => cat.category_label !== 'Sin categoría'));
  // Movimientos valorados del periodo con el mismo método (las recepciones entran en positivo).
  assert.ok(Array.isArray(v.movimientos.items));
  const desde = await masDias(await hoy(), -60);
  const per = (await http.get(S.finanzas, `/api/v1/finanzas/inventario/valuacion?desde=${desde}`)).body;
  assert.equal(per.movimientos.desde, desde);
  const rec = per.movimientos.items.find(m => m.kind === 'recepcion');
  assert.ok(rec && cents(rec.valor) > 0n, JSON.stringify(per.movimientos.items));
  assert.equal((await http.get(S.finanzas, `/api/v1/finanzas/inventario/valuacion?desde=${await hoy()}&hasta=${desde}`)).status, 400);
});

test('activos: depreciación en línea recta y por saldos decrecientes según finanzas.depreciacion; baja congelada', async () => {
  const r = await http.get(S.finanzas, '/api/v1/finanzas/activos');
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const a = r.body;
  assert.equal(a.configuracion.metodo, 'linea_recta');
  const meses = async (desde, hasta) => (await owner.query('SELECT (extract(year FROM age($2::date,$1::date))*12+extract(month FROM age($2::date,$1::date)))::int AS m',
    [desde, hasta])).rows[0].m;
  // Línea recta: acumulada = round((costo − residual) × meses ÷ (vida × 12), 2), sin pasar de costo − residual.
  const fres = a.items.find(i => i.code === 'FRES-N-01');
  const m = await meses(fres.fecha_base, a.hoy);
  assert.equal(fres.meses_transcurridos, m);
  const C = cents(fres.acquisition_cost), R = cents(fres.valor_residual), n = BigInt(fres.vida_anios * 12);
  assert.equal(R, (C * BigInt(a.configuracion.valor_residual_pct * 100) + 5000n) / 10000n);
  const num = (C - R) * BigInt(Math.min(m, Number(n)));
  let acc = num / n; if ((num % n) * 2n >= n) acc += 1n;
  assert.equal(fres.depreciacion_acumulada, deCents(acc));
  assert.equal(fres.valor_libros, deCents(C - acc));
  assert.equal(fres.estado_calculo, 'en_uso');
  // Equipo dado de baja: el cálculo se congela en la fecha de baja y no deprecia en el mes.
  const pul = a.items.find(i => i.code === 'PUL-N-01');
  assert.equal(pul.retirado, true);
  assert.equal(pul.depreciacion_mes, '0.00');
  assert.equal(pul.estado_calculo, 'retirado');
  assert.equal(pul.valor_libros, pul.valor_residual);
  // Totales del parque activo = suma de los equipos no retirados con cálculo.
  const activos = a.items.filter(i => !i.retirado && i.depreciacion_acumulada !== null);
  assert.equal(a.totales.valor_libros, sumar(activos.map(i => i.valor_libros)));
  assert.equal(a.totales.depreciacion_acumulada, sumar(activos.map(i => i.depreciacion_acumulada)));
  // Saldos decrecientes (configuración versionada): valor en libros = costo × (1 − factor ÷ vida)^(meses ÷ 12), mínimo el residual.
  const cfg = (await http.get(S.finanzas, '/api/v1/configuracion/ajustes/finanzas.depreciacion')).body;
  assert.equal((await http.post(S.lectura, '/api/v1/configuracion/ajustes/finanzas.depreciacion', {expected_revision: cfg.revision, payload: cfg.payload, reason: 'x'})).status, 403);
  let w = await http.post(S.finanzas, '/api/v1/configuracion/ajustes/finanzas.depreciacion', {expected_revision: cfg.revision,
    payload: {...cfg.payload, metodo: 'saldos_decrecientes'}, reason: 'Prueba de método (prueba)'});
  assert.equal(w.status, 200, JSON.stringify(w.body));
  try {
    const sd = (await http.get(S.finanzas, '/api/v1/finanzas/activos')).body;
    const f2 = sd.items.find(i => i.code === 'FRES-N-01');
    const factor = cfg.payload.factor_saldos_decrecientes;
    const esperado = Math.max(Number(f2.valor_residual), Number(f2.acquisition_cost) * Math.pow(1 - factor / f2.vida_anios, f2.meses_transcurridos / 12));
    assert.ok(Math.abs(Number(f2.valor_libros) - esperado) <= 0.011, `${f2.valor_libros} vs ${esperado}`);
    assert.equal(sumar([f2.valor_libros, f2.depreciacion_acumulada]), deCents(cents(f2.acquisition_cost)));
    assert.ok(cents(f2.depreciacion_acumulada) > cents(fres.depreciacion_acumulada), 'saldos decrecientes acelera la depreciación');
  } finally {
    w = await http.post(S.finanzas, '/api/v1/configuracion/ajustes/finanzas.depreciacion', {expected_revision: w.body.revision, payload: cfg.payload, reason: 'Restaurar valores de ejemplo'});
    assert.equal(w.status, 200, JSON.stringify(w.body));
  }
});

test('rentabilidad por orden: material = costo de Inventarios, mano de obra = líneas de destajo, notas de crédito y margen', async () => {
  const desde = await masDias(await hoy(), -90);
  const r = await http.get(S.finanzas, `/api/v1/finanzas/rentabilidad/ordenes?actualizar=1&desde=${desde}`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const {items, totales, visibilidad} = r.body;
  assert.equal(visibilidad.material, true);
  assert.equal(visibilidad.mano_obra, true);
  assert.ok(items.length > 0);
  const metodo = visibilidad.metodo;
  // Material: la misma regla de Inventarios (cargos de material de inventory_material_charges, 042: consumo directo y desde
  // custodia, pérdidas y bajas de custodia) por orden.
  const conMaterial = items.filter(i => i.movimientos > 0);
  assert.ok(conMaterial.length > 0);
  for (const i of conMaterial) {
    const esperado = (await owner.query(`SELECT round(sum(quantity*unit_cost),2)::text AS v FROM inventory_material_charges($1,$3::text,NULL) WHERE order_id=$2`,
      [lab, i.order_id, metodo])).rows[0].v;
    assert.equal(i.material, esperado, i.folio);
  }
  // Coincide con el costo por orden del reporte de Inventarios para las órdenes con todos sus movimientos en su periodo.
  const rep = (await http.get(S.finanzas, '/api/v1/inventario/reportes')).body;
  let comparadas = 0;
  for (const o of rep.costo_por_orden ?? []) {
    const i = items.find(x => x.order_id === o.order_id);
    if (!i) continue;
    const fuera = (await owner.query(`SELECT count(*)::int AS n FROM inventory_material_charges($1,NULL,NULL) ch WHERE ch.order_id=$2
      AND (ch.at AT TIME ZONE $3)::date NOT BETWEEN $4::date AND $5::date`, [lab, o.order_id, config.laboratoryTimezone, rep.periodo.desde, rep.periodo.hasta])).rows[0].n;
    if (fuera) continue;
    assert.equal(i.material, o.costo_material, i.folio);
    comparadas += 1;
  }
  assert.ok(comparadas > 0, 'al menos una orden comparable con el reporte de Inventarios');
  // Mano de obra: Σ líneas de nómina de la corrida vigente de sus participaciones (la semilla no repite participaciones entre periodos).
  const conMano = items.filter(i => i.mano_obra_completa);
  assert.ok(conMano.length > 0);
  for (const i of conMano) {
    const esperado = (await owner.query(`SELECT round(coalesce(sum(l.amount),0),2)::text AS v FROM payroll_lines l
      JOIN payroll_periods per ON (per.laboratory_id,per.id,per.current_run)=(l.laboratory_id,l.period_id,l.run)
      JOIN piecework_participations p ON (p.laboratory_id,p.id)=(l.laboratory_id,l.participation_id) WHERE l.laboratory_id=$1 AND p.order_id=$2`, [lab, i.order_id])).rows[0].v;
    assert.equal(i.mano_obra, esperado, i.folio);
  }
  // Margen = ingreso − material − mano de obra solo cuando ambos costos están completos; si no, null con motivos.
  for (const i of items) {
    if (i.material_completo && i.mano_obra_completa) {
      assert.equal(i.margen, deCents(cents(i.ingreso) - cents(i.material) - cents(i.mano_obra)), i.folio);
      assert.equal(i.motivos.length, 0);
    } else {
      assert.equal(i.margen, null, i.folio);
      assert.ok(i.motivos.length > 0, i.folio);
    }
    assert.equal(i.ingreso, deCents(cents(i.cargo) - cents(i.notas_credito)), i.folio);
  }
  const completas = items.filter(i => i.margen !== null);
  assert.ok(completas.length > 0, 'al menos una orden con margen calculable');
  assert.equal(totales.con_margen, completas.length);
  assert.equal(totales.margen, sumar(completas.map(i => i.margen)));
  // Nota de crédito: reduce el ingreso de la orden.
  const objetivo = completas[0];
  const cuenta = (await http.get(S.finanzas, `/api/v1/finanzas/cuentas/${objetivo.customer_id}`)).body;
  const saldo = (await owner.query(`SELECT (ch.amount-coalesce((SELECT sum(a.amount) FROM payment_applications a WHERE a.charge_id=ch.id),0)
    -coalesce((SELECT sum(x.amount) FROM charge_credits x WHERE x.charge_id=ch.id),0))::numeric AS s FROM charges ch WHERE ch.id=$1`, [objetivo.charge_id])).rows[0].s;
  if (Number(saldo) >= 10) {
    const nc = await http.post(S.finanzas, '/api/v1/finanzas/notas-credito', {charge_id: objetivo.charge_id, amount: '10.00', reason: 'Bonificación de prueba (rentabilidad)',
      expected_account_revision: cuenta.revision});
    assert.equal(nc.status, 201, JSON.stringify(nc.body));
    const det = (await http.get(S.finanzas, `/api/v1/finanzas/rentabilidad/ordenes/${objetivo.order_id}`)).body;
    assert.equal(det.orden.ingreso, deCents(cents(objetivo.ingreso) - 1000n));
    assert.equal(det.orden.margen, deCents(cents(objetivo.margen) - 1000n));
  }
  // Detalle: los movimientos y las participaciones suman lo informado.
  const det = (await http.get(S.finanzas, `/api/v1/finanzas/rentabilidad/ordenes/${objetivo.order_id}`)).body;
  assert.equal(sumar(det.materiales.map(x => x.costo)), det.orden.material);
  assert.equal(sumar(det.participaciones.map(x => x.monto)), det.orden.mano_obra);
  assert.equal((await http.get(S.finanzas, `/api/v1/finanzas/rentabilidad/ordenes/${randomUUID()}`)).status, 404);
  // Dirección lee lo mismo (economía, costos y nómina en lectura).
  const dir = (await http.get(S.lectura, `/api/v1/finanzas/rentabilidad/ordenes/${objetivo.order_id}`)).body;
  assert.equal(dir.orden.margen, det.orden.margen);
  // UP en proceso: costos reales a la fecha por unidad.
  const up = (await http.get(S.finanzas, '/api/v1/finanzas/rentabilidad/unidades')).body;
  assert.ok(Array.isArray(up.items));
  for (const u of up.items.filter(x => x.movimientos > 0)) assert.ok(u.material !== null || u.movimientos_sin_costo > 0, u.code);
  void USERS;
});
