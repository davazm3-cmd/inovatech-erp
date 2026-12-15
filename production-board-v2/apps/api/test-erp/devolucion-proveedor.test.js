import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {pagosYCostos, owner, sesion, nuevaApp, cliente, config, ALMACEN_PRINCIPAL} from './helpers.js';
import {poolRuntime} from '../src/conexiones.js';
import {operacion} from '../src/semillas/_util.js';

// D16 (David, 2026-12-10; migración 268) sobre PostgreSQL real con los comandos reales y datos sintéticos: Almacén devuelve al
// proveedor material de una OC (lote y cantidad), sale del inventario y el sistema genera la nota de crédito (cantidad × precio de
// la OC) que baja el saldo por pagar de la factura de esa OC. Sin factura queda «por aplicar» y se aplica sola al registrarla.
let app, http, runtime;
const S = {};
const lab = config.labId;
const sufijo = randomUUID().slice(0, 6).toUpperCase();
const ok = (r, status = 200) => {assert.equal(r.status, status, JSON.stringify(r.body)); return r.body;};
const rechazo = r => [r.status, r.body.code];
const uno = async (sql, params = []) => (await owner.query(sql, params)).rows[0];
const hoyMas = async d => (await uno("SELECT ((clock_timestamp() AT TIME ZONE 'America/Mexico_City')::date+$1::int)::text AS d", [d])).d;
const saldo = async (lot, wh) => (await uno('SELECT coalesce(sum(on_hand),0)::numeric(14,4)::text AS q FROM stock_balances WHERE laboratory_id=$1 AND lot_id=$2 AND warehouse_id=$3', [lab, lot, wh])).q;
const C = {};
let seq = 0;
// Bodega única (270): lo dañado aceptado está en la Bodega, en el lote «en revisión» de su lote.
const bodega = ALMACEN_PRINCIPAL;
const revisionDe = async lot => (await uno('SELECT id FROM stock_lots WHERE laboratory_id=$1 AND review_of_lot_id=$2', [lab, lot])).id;

before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  runtime = poolRuntime(config);
  for (const u of ['admin', 'almacen', 'recepcion', 'finanzas', 'lectura', 'calidad']) S[u] = await sesion(u);
  await pagosYCostos(http, S.admin, ['recepcion']);
  C.proveedor = ok(await http.post(S.almacen, '/api/v1/inventario/proveedores', {code: `PRVD16-${sufijo}`, name: `Proveedor D16 ${sufijo} · EJEMPLO`}), 201).supplier_id;
});
after(async () => {await pagosYCostos(http, S.admin, ['recepcion'], false); await app.close(); await runtime.end(); await owner.end();});

async function articulo(extra = {}) {
  const r = ok(await http.post(S.almacen, '/api/v1/inventario/articulos', {code: `D16-${sufijo}-${++seq}`, name: `Artículo D16 ${sufijo} · SINTÉTICO`, unit: 'unidad', ...extra}), 201);
  return r.sku_id;
}
// OC aprobada, enviada y recibida: Almacén la arma sin precio, Recepción captura el precio, Administración aprueba, Almacén envía y recibe.
async function comprar({quantity = '10', precio = '12.5', recibir = '10', diferencias = {}, piezaEntera = false} = {}) {
  const sku = await articulo(piezaEntera ? {whole_units: true, yield_per_unit: '8', yield_label: 'restauraciones'} : {});
  const oc = ok(await http.post(S.almacen, '/api/v1/inventario/compras/ordenes', {supplier_id: C.proveedor, warehouse_id: ALMACEN_PRINCIPAL, lines: [{sku_id: sku, quantity}]}), 201);
  let r = ok(await http.post(S.recepcion, `/api/v1/inventario/compras/ordenes/${oc.purchase_order_id}/precios`, {expected_revision: oc.revision, lines: [{line: 1, unit_cost: precio}]}));
  r = ok(await http.post(S.admin, `/api/v1/inventario/compras/ordenes/${oc.purchase_order_id}/aprobacion`, {expected_revision: r.revision, note: 'D16 (prueba)'}));
  r = ok(await http.post(S.almacen, `/api/v1/inventario/compras/ordenes/${oc.purchase_order_id}/envio`, {expected_revision: r.revision}));
  const rec = ok(await http.post(S.almacen, `/api/v1/inventario/compras/ordenes/${oc.purchase_order_id}/recepcion`, {expected_revision: r.revision,
    lines: [{line: 1, new_lot: {code: `D16-${sufijo}-${randomUUID().slice(0, 4)}`, expires_at: await hoyMas(300)}, quantity: recibir, ...diferencias}]}), 201);
  return {id: oc.purchase_order_id, folio: oc.folio, sku, lot: rec.lines[0].lot_id, rec};
}
const devolver = (oc, body, who = S.almacen) => http.post(who, `/api/v1/inventario/compras/ordenes/${oc.id}/devoluciones`,
  {po_line: 1, lot_id: oc.lot, warehouse_id: ALMACEN_PRINCIPAL, reason: 'Llegó con el empaque abierto (prueba D16)', ...body});
const cxpDetalle = async oc => ok(await http.get(S.finanzas, `/api/v1/finanzas/cxp/compras/${oc.id}`));
async function facturar(oc, amount) {
  const det = await cxpDetalle(oc);
  return ok(await http.post(S.finanzas, '/api/v1/finanzas/cxp/facturas', {purchase_order_id: oc.id, receipt_ids: (det.receipts.some(x => !x.invoice_folio) ? det.receipts.filter(x => !x.invoice_folio) : det.receipts).map(x => x.id),
    supplier_folio: `FD16-${sufijo}-${randomUUID().slice(0, 6)}`, invoice_date: await hoyMas(0), amount, expected_supplier_revision: det.supplier_revision}), 201);
}
const factura = async id => ok(await http.get(S.finanzas, `/api/v1/finanzas/cxp/facturas?supplier_id=${C.proveedor}&estado=todas`)).items.find(f => f.id === id);
const revProveedor = async () => ok(await http.get(S.finanzas, `/api/v1/finanzas/cxp/proveedores/${C.proveedor}`)).revision;
const pagar = async (invoiceId, amount) => http.post(S.finanzas, '/api/v1/finanzas/cxp/pagos', {supplier_id: C.proveedor, amount, method: 'efectivo',
  paid_on: await hoyMas(0), expected_supplier_revision: await revProveedor(), applications: [{invoice_id: invoiceId, amount}]});
const nota = async returnId => uno('SELECT id,folio,amount::text AS amount FROM supplier_credit_notes WHERE laboratory_id=$1 AND return_id=$2', [lab, returnId]);
// Aplicado vigente: lo aplicado a facturas que no se anularon.
const aplicado = async noteId => (await uno(`SELECT coalesce(sum(a.amount),0)::numeric(14,2)::text AS q FROM supplier_credit_note_applications a
  JOIN supplier_invoices i ON (i.laboratory_id,i.id)=(a.laboratory_id,a.invoice_id) WHERE a.laboratory_id=$1 AND a.note_id=$2 AND i.cancelled_at IS NULL`, [lab, noteId])).q;

test('con factura: sale el lote, queda el movimiento, la nota vale cantidad × precio de la OC y baja el saldo; no se paga por el saldo anterior', async () => {
  const oc = await comprar({precio: '12.5'});
  const f = await facturar(oc, '125.00');
  const antes = await saldo(oc.lot, ALMACEN_PRINCIPAL);
  assert.equal(antes, '10.0000');
  const r = ok(await devolver(oc, {quantity: '4'}), 201);
  assert.match(r.folio, /^DV/);
  assert.equal(await saldo(oc.lot, ALMACEN_PRINCIPAL), '6.0000');
  const mov = await uno(`SELECT m.movement_type,m.quantity::text AS q FROM stock_movements m JOIN inventory_supplier_returns d ON (d.laboratory_id,d.movement_id)=(m.laboratory_id,m.id)
    WHERE d.laboratory_id=$1 AND d.id=$2`, [lab, r.return_id]);
  assert.deepEqual([mov.movement_type, mov.q], ['ajuste', '-4.0000']);
  const n = await nota(r.return_id);
  assert.equal(n.amount, '50.00');
  assert.match(n.folio, /^NC-/);
  assert.equal(await aplicado(n.id), '50.00');
  const fa = await factura(f.invoice_id);
  assert.deepEqual([fa.amount, fa.credited, Number(fa.applied), fa.balance], ['125.00', '50.00', 0, '75.00']);
  const mal = await pagar(f.invoice_id, '125.00');
  assert.ok(mal.status >= 400 && mal.status < 500, JSON.stringify(mal.body));
  ok(await pagar(f.invoice_id, '75.00'), 201);
  const pagada = await factura(f.invoice_id);
  assert.equal(pagada.balance, '0.00');
  // El detalle de CxP muestra la nota y la lectura de Inventarios la devolución con su nota.
  const lect = ok(await http.get(S.finanzas, `/api/v1/inventario/compras/ordenes/${oc.id}/devoluciones`));
  assert.equal(lect.returns.length, 1);
  assert.equal(lect.returns[0].credit_note_folio, n.folio);
  assert.equal(lect.returns[0].credit_note_state, 'aplicada');
  assert.equal(await uno('SELECT count(*)::int AS n FROM audit_entries WHERE laboratory_id=$1 AND entity_id=$2 AND action=$3', [lab, r.return_id, 'material_devuelto_proveedor']).then(x => x.n), 1);
  assert.equal(await uno("SELECT count(*)::int AS n FROM notifications WHERE laboratory_id=$1 AND kind='finanzas.devolucion_proveedor' AND entity_id=$2", [lab, oc.id]).then(x => x.n), 1);
});

test('sin factura la nota queda «por aplicar» y se aplica sola al registrar la factura', async () => {
  const oc = await comprar({precio: '20'});
  const r = ok(await devolver(oc, {quantity: '3'}), 201);
  const n = await nota(r.return_id);
  assert.equal(n.amount, '60.00');
  assert.equal(await aplicado(n.id), '0.00');
  const lect = ok(await http.get(S.finanzas, `/api/v1/inventario/compras/ordenes/${oc.id}/devoluciones`));
  assert.equal(lect.returns[0].credit_note_state, 'por_aplicar');
  const f = await facturar(oc, '200.00');
  assert.equal(await aplicado(n.id), '60.00');
  const fa = await factura(f.invoice_id);
  assert.deepEqual([fa.credited, fa.balance], ['60.00', '140.00']);
});

test('si el saldo de la factura no alcanza se aplica lo que alcance y el resto queda por aplicar', async () => {
  const oc = await comprar({precio: '10'});
  const f = await facturar(oc, '100.00');
  ok(await pagar(f.invoice_id, '80.00'), 201);
  const r = ok(await devolver(oc, {quantity: '5'}), 201);
  const n = await nota(r.return_id);
  assert.equal(n.amount, '50.00');
  assert.equal(await aplicado(n.id), '20.00', 'solo cabe el saldo de la factura');
  const fa = await factura(f.invoice_id);
  assert.deepEqual([fa.credited, fa.balance], ['20.00', '0.00']);
  const lect = ok(await http.get(S.finanzas, `/api/v1/inventario/compras/ordenes/${oc.id}/devoluciones`));
  assert.equal(lect.returns[0].credit_note_state, 'parcial');
  assert.equal(lect.returns[0].credit_note_applied, '20.00');
});

test('topes: más de lo recibido, más de lo devuelto antes, más del saldo del lote, lote de otra OC y fracción de pieza', async () => {
  const oc = await comprar({precio: '5'});
  assert.deepEqual(rechazo(await devolver(oc, {quantity: '11'})), [409, 'DEVOLUCION_EXCEDE']);
  ok(await devolver(oc, {quantity: '6'}), 201);
  assert.deepEqual(rechazo(await devolver(oc, {quantity: '5'})), [409, 'DEVOLUCION_EXCEDE']);
  // Una parte del lote ya salió por otra vía: no se devuelve lo que no hay.
  const oc2 = await comprar({precio: '5'});
  ok(await http.post(S.almacen, '/api/v1/inventario/mermas', {kind: 'merma', lot_id: oc2.lot, warehouse_id: ALMACEN_PRINCIPAL, quantity: '8', reason_code: 'manipulacion'}), 201);
  assert.deepEqual(rechazo(await devolver(oc2, {quantity: '3'})), [409, 'DEVOLUCION_EXCEDE']);
  // Lote de otra OC.
  const otra = await comprar({precio: '5'});
  assert.deepEqual(rechazo(await devolver(oc, {quantity: '1', lot_id: otra.lot})), [422, 'DATOS_INVALIDOS']);
  // D5: una pieza entera no se devuelve en fracción.
  const sinFraccion = await comprar({precio: '5', piezaEntera: true});
  assert.deepEqual(rechazo(await devolver(sinFraccion, {quantity: '1.5'})), [409, 'PIEZA_ENTERA']);
});

test('del lote en revisión resuelve la partida abierta de lo dañado aceptado', async () => {
  const oc = await comprar({precio: '10', quantity: '20', recibir: '10', diferencias: {damaged_accepted: {quantity: '4', reason: 'Caja golpeada'}}});
  const rev = await revisionDe(oc.lot);
  assert.equal(await saldo(rev, bodega), '4.0000');
  const r = ok(await http.post(S.almacen, `/api/v1/inventario/compras/ordenes/${oc.id}/devoluciones`,
    {po_line: 1, lot_id: rev, warehouse_id: bodega, quantity: '3', reason: 'Dañado, se regresa al proveedor (prueba D16)'}), 201);
  assert.equal(await saldo(rev, bodega), '1.0000');
  const cu = await uno(`SELECT q.pending::text AS pending,q.returned::text AS returned FROM inventory_quarantine_items q JOIN inventory_receipt_differences d
    ON (d.laboratory_id,d.movement_id)=(q.laboratory_id,q.movement_id) WHERE d.laboratory_id=$1 AND d.purchase_order_id=$2`, [lab, oc.id]);
  assert.deepEqual([cu.pending, cu.returned], ['1.0000', '3.0000']);
  assert.equal((await nota(r.return_id)).amount, '30.00');
  assert.deepEqual(rechazo(await http.post(S.almacen, `/api/v1/inventario/compras/ordenes/${oc.id}/devoluciones`,
    {po_line: 1, lot_id: rev, warehouse_id: bodega, quantity: '2', reason: 'Más de lo que sigue en evaluación (prueba D16)'})), [409, 'DEVOLUCION_EXCEDE']);
});

test('sin permiso de recibir no se devuelve (403) y la nota y la devolución no se editan ni se borran con el rol de la API', async () => {
  const oc = await comprar({precio: '7'});
  assert.equal((await devolver(oc, {quantity: '1'}, S.lectura)).status, 403);
  const r = ok(await devolver(oc, {quantity: '1'}), 201);
  const sqls = ['UPDATE inventory_supplier_returns SET reason=$2 WHERE id=$1', 'DELETE FROM inventory_supplier_returns WHERE id=$1 AND $2::text IS NOT NULL',
    'UPDATE supplier_credit_notes SET amount=1 WHERE return_id=$1 AND $2::text IS NOT NULL', 'DELETE FROM supplier_credit_notes WHERE return_id=$1 AND $2::text IS NOT NULL'];
  // 1) El disparador de registro inmutable rechaza con el dueño de la base (que sí tiene el privilegio): se prueba el disparador mismo.
  const dueno = await owner.connect();
  try {
    await dueno.query('BEGIN');
    for (const sql of sqls) {
      await dueno.query('SAVEPOINT s');
      await assert.rejects(dueno.query(sql, [r.return_id, 'x']), e => e.code === 'P0001' || /inmutable|immutable|solo.*agregar/i.test(e.message), sql);
      await dueno.query('ROLLBACK TO s');
    }
    await dueno.query('ROLLBACK');
  } finally {dueno.release();}
  // 2) El rol de la API ni siquiera tiene el privilegio: «permission denied».
  const client = await runtime.connect();
  try {
    await client.query('BEGIN');
    await client.query("SELECT set_config('app.laboratory_id',$1,true)", [lab]);
    for (const sql of sqls) {
      await client.query('SAVEPOINT s');
      await assert.rejects(client.query(sql, [r.return_id, 'x']), e => e.code === '42501' && /permission denied/i.test(e.message), sql);
      await client.query('ROLLBACK TO s');
    }
    await client.query('ROLLBACK');
  } finally {client.release();}
});

test('el aging y el saldo del proveedor cuadran con las notas aplicadas', async () => {
  const oc = await comprar({precio: '10'});
  const f = await facturar(oc, '100.00');
  const antes = ok(await http.get(S.finanzas, `/api/v1/finanzas/cxp/proveedores/${C.proveedor}`));
  ok(await devolver(oc, {quantity: '2'}), 201);
  const despues = ok(await http.get(S.finanzas, `/api/v1/finanzas/cxp/proveedores/${C.proveedor}`));
  const dif = (a, b) => (Math.round(Number(a) * 100) - Math.round(Number(b) * 100)) / 100;
  assert.equal(dif(antes.saldo, despues.saldo), 20, 'el saldo del proveedor baja lo que vale la nota');
  assert.equal(despues.saldo_favor, antes.saldo_favor, 'la nota se aplicó entera: el saldo a favor no cambia');
  const fa = await factura(f.invoice_id);
  assert.equal(fa.balance, '80.00');
  const det = await cxpDetalle(oc);
  const inv = det.invoices.find(i => i.id === f.invoice_id);
  assert.equal(inv.credited, '20.00');
});

// ---- Ronda 1 (David, 2026-12-11) ----
const anularDev = (id, body = {}, who = S.finanzas) => http.post(who, `/api/v1/finanzas/cxp/devoluciones/${id}/anular`, {reason: 'Se devuelve el trato (prueba D16)', ...body});
const notasDe = async (q = '') => ok(await http.get(S.finanzas, `/api/v1/finanzas/cxp/notas-credito?supplier_id=${C.proveedor}${q}`));
const reembolsar = (id, body = {}, who = S.finanzas) => http.post(who, `/api/v1/finanzas/cxp/notas-credito/${id}/reembolso`, {reference: 'SPEI-PRUEBA', ...body});

test('DEVOLUCION_SIN_IMPORTE: una cantidad que no vale ni un centavo se rechaza antes de escribir', async () => {
  const oc = await comprar({precio: '0.01', quantity: '10', recibir: '10'});
  const antes = await saldo(oc.lot, ALMACEN_PRINCIPAL);
  assert.deepEqual(rechazo(await devolver(oc, {quantity: '0.0001'})), [409, 'DEVOLUCION_SIN_IMPORTE']);
  assert.equal(await saldo(oc.lot, ALMACEN_PRINCIPAL), antes);
  assert.equal((await uno('SELECT count(*)::int AS n FROM inventory_supplier_returns WHERE laboratory_id=$1 AND purchase_order_id=$2', [lab, oc.id])).n, 0);
});

test('OC en borrador o cancelada, OC o línea inexistentes y precio de una OC enviada intocable', async () => {
  const sku = await articulo();
  const bor = ok(await http.post(S.almacen, '/api/v1/inventario/compras/ordenes', {supplier_id: C.proveedor, warehouse_id: ALMACEN_PRINCIPAL, lines: [{sku_id: sku, quantity: '2'}]}), 201);
  const ocB = {id: bor.purchase_order_id, lot: randomUUID()};
  assert.deepEqual(rechazo(await devolver(ocB, {quantity: '1'})), [409, 'TRANSICION_INVALIDA']);
  const canc = ok(await http.post(S.almacen, `/api/v1/inventario/compras/ordenes/${bor.purchase_order_id}/cancelacion`, {expected_revision: bor.revision, reason: 'Prueba D16'}));
  assert.ok(canc);
  assert.deepEqual(rechazo(await devolver(ocB, {quantity: '1'})), [409, 'TRANSICION_INVALIDA']);
  assert.equal((await devolver({id: randomUUID(), lot: randomUUID()}, {quantity: '1'})).status, 404);
  const oc = await comprar({precio: '4'});
  assert.deepEqual(rechazo(await devolver(oc, {quantity: '1', po_line: 7})), [422, 'DATOS_INVALIDOS']);
  // Una OC enviada no puede tener una línea sin precio: ni se envía sin precios (el comando) ni se quita el precio después (la base).
  const sinPrecio = await comprar({precio: '4'});
  await assert.rejects(owner.query('UPDATE inventory_purchase_order_lines SET unit_cost=NULL WHERE laboratory_id=$1 AND purchase_order_id=$2', [lab, sinPrecio.id]),
    e => e.code === 'P0001', 'la base no deja quitar el precio a una OC enviada');
  assert.equal((await uno('SELECT unit_cost::text AS c FROM inventory_purchase_order_lines WHERE laboratory_id=$1 AND purchase_order_id=$2', [lab, sinPrecio.id])).c, '4.0000');
});

test('lectura de devoluciones: 403 sin permiso; Almacén no recibe importes, y quien solo ve inventario no ve existencias de lote editables', async () => {
  const oc = await comprar({precio: '9.37'});
  ok(await devolver(oc, {quantity: '2'}), 201);
  assert.equal((await http.get(S.tecnico ?? S.lectura, `/api/v1/inventario/compras/ordenes/${oc.id}/devoluciones`)).status, 403);
  const alm = ok(await http.get(S.almacen, `/api/v1/inventario/compras/ordenes/${oc.id}/devoluciones`));
  // Sobre todo el JSON (también lots[].unit_cost): ni el precio ni el importe de la nota aparecen.
  const texto = JSON.stringify(alm);
  assert.ok(!texto.includes('9.37') && !texto.includes('18.74'), `Almacén sin costos no recibe precio ni importe: ${texto}`);
  assert.ok(alm.lots.every(l => l.unit_cost == null), texto);
  assert.ok(alm.returns.every(x => x.amount == null && x.credit_note_amount == null && x.credit_note_pending == null), texto);
  const fin = ok(await http.get(S.finanzas, `/api/v1/inventario/compras/ordenes/${oc.id}/devoluciones`));
  assert.equal(fin.returns[0].credit_note_amount, '18.74');
  const sinInventario = ok(await http.get(S.recepcion, `/api/v1/inventario/compras/ordenes/${oc.id}/devoluciones`));
  assert.deepEqual([sinInventario.stock_visible, sinInventario.lots], [false, []], 'con solo «Pagos y costos» no se ven existencias ni lotes del almacén');
  assert.equal(sinInventario.returns[0].credit_note_amount, '18.74');
  assert.ok(Array.isArray(alm.lots) && alm.lots.length >= 1);
});

test('anular la factura reaplica las notas de la OC a las otras facturas y deja el saldo sin negativos', async () => {
  const oc = await comprar({precio: '10'});
  const f1 = await facturar(oc, '100.00');
  const r = ok(await devolver(oc, {quantity: '3'}), 201);
  const n = await nota(r.return_id);
  assert.equal(await aplicado(n.id), '30.00');
  const det = await cxpDetalle(oc);
  const rev = await http.post(S.finanzas, `/api/v1/finanzas/cxp/facturas/${f1.invoice_id}/anulacion`, {reason: 'Prueba D16 anulación', expected_supplier_revision: det.supplier_revision});
  ok(rev);
  const n2 = await notasDe();
  const esta = n2.notes.find(x => x.id === n.id);
  assert.equal(esta.state, 'por_aplicar', 'sin factura vigente la nota vuelve a «por aplicar»');
  assert.equal(n2.saldo_favor !== null, true);
  const f2 = await facturar(oc, '100.00');
  assert.equal(await aplicado(n.id), '30.00', 'la nota se aplicó sola a la factura nueva');
  assert.equal((await factura(f2.invoice_id)).balance, '70.00');
});

test('reverso de un pago con nota aplicada: la factura vuelve a deber lo pagado y la nota sigue aplicada', async () => {
  const oc = await comprar({precio: '10'});
  const f = await facturar(oc, '100.00');
  const r = ok(await devolver(oc, {quantity: '2'}), 201);
  const n = await nota(r.return_id);
  const p = ok(await pagar(f.invoice_id, '80.00'), 201);
  assert.equal((await factura(f.invoice_id)).balance, '0.00');
  ok(await http.post(S.admin, `/api/v1/finanzas/cxp/pagos/${p.payment_id}/reverso`, {expected_supplier_revision: await revProveedor(), reason: 'Prueba D16 reverso'}));
  const fa = await factura(f.invoice_id);
  assert.deepEqual([fa.credited, fa.balance], ['20.00', '80.00']);
  assert.equal(await aplicado(n.id), '20.00');
});

test('el mismo envío con la misma clave de operación no duplica la devolución ni la nota', async () => {
  const oc = await comprar({precio: '10'});
  const key = randomUUID();
  const body = {po_line: 1, lot_id: oc.lot, warehouse_id: ALMACEN_PRINCIPAL, quantity: '2', reason: 'Doble envío (prueba D16)'};
  const a = await http.post(S.almacen, `/api/v1/inventario/compras/ordenes/${oc.id}/devoluciones`, body, {key});
  const b = await http.post(S.almacen, `/api/v1/inventario/compras/ordenes/${oc.id}/devoluciones`, body, {key});
  assert.equal(a.status, 201);
  assert.equal(b.status, 201);
  assert.equal(a.body.return_id, b.body.return_id);
  assert.equal((await uno('SELECT count(*)::int AS n FROM inventory_supplier_returns WHERE laboratory_id=$1 AND purchase_order_id=$2', [lab, oc.id])).n, 1);
  assert.equal(await saldo(oc.lot, ALMACEN_PRINCIPAL), '8.0000');
});

test('dos devoluciones simultáneas no exceden lo recibido', async () => {
  const oc = await comprar({precio: '3'});
  const rs = await Promise.all([devolver(oc, {quantity: '6'}), devolver(oc, {quantity: '6'})]);
  const buenas = rs.filter(r => r.status === 201).length;
  assert.equal(buenas, 1, JSON.stringify(rs.map(r => [r.status, r.body.code])));
  assert.ok(rs.some(r => r.status === 409), JSON.stringify(rs.map(r => [r.status, r.body.code])));
  assert.equal(await saldo(oc.lot, ALMACEN_PRINCIPAL), '4.0000');
});

test('anulación: otra persona de CxP, motivo obligatorio, el material regresa, el saldo sube y la nota se cancela', async () => {
  const oc = await comprar({precio: '10'});
  const f = await facturar(oc, '100.00');
  const r = ok(await devolver(oc, {quantity: '4'}), 201);
  const n = await nota(r.return_id);
  assert.equal((await factura(f.invoice_id)).balance, '60.00');
  assert.equal(await saldo(oc.lot, ALMACEN_PRINCIPAL), '6.0000');
  // Permisos y reglas.
  assert.equal((await anularDev(r.return_id, {}, S.almacen)).status, 403);
  assert.equal((await anularDev(r.return_id, {reason: ''})).status, 400);
  const mismo = ok(await http.post(S.admin, '/api/v1/inventario/compras/ordenes/' + oc.id + '/devoluciones',
    {po_line: 1, lot_id: oc.lot, warehouse_id: ALMACEN_PRINCIPAL, quantity: '1', reason: 'La registra Dirección (prueba D16)'}), 201);
  assert.deepEqual(rechazo(await anularDev(mismo.return_id, {}, S.admin)), [409, 'ANULA_OTRA_PERSONA']);
  // Anula otra persona.
  const a = ok(await anularDev(r.return_id));
  assert.equal(a.folio, r.folio);
  assert.equal(await saldo(oc.lot, ALMACEN_PRINCIPAL), '9.0000', 'volvieron 4; queda fuera 1 de la devolución de Dirección');
  assert.equal((await factura(f.invoice_id)).balance, '90.00');
  assert.deepEqual(rechazo(await anularDev(r.return_id)), [409, 'YA_ANULADA']);
  const lista = await notasDe(`&purchase_order_id=${oc.id}`);
  assert.equal(lista.notes.find(x => x.id === n.id).state, 'anulada');
  const mov = await uno(`SELECT m.movement_type,m.quantity::text AS q,m.reason FROM stock_movements m JOIN inventory_supplier_return_voids v ON (v.laboratory_id,v.movement_id)=(m.laboratory_id,m.id)
    WHERE v.laboratory_id=$1 AND v.return_id=$2`, [lab, r.return_id]);
  assert.deepEqual([mov.movement_type, mov.q], ['ajuste', '4.0000']);
  assert.match(mov.reason, /^Anulación de la devolución DV/);
  assert.equal((await uno("SELECT count(*)::int AS n FROM audit_entries WHERE laboratory_id=$1 AND entity_id=$2 AND action='devolucion_proveedor_anulada'", [lab, r.return_id])).n, 1);
  assert.equal((await uno("SELECT count(*)::int AS n FROM notifications WHERE laboratory_id=$1 AND kind='inventario.devolucion_anulada' AND entity_id=$2", [lab, oc.id])).n, 1);
  // La anulación es un registro nuevo: no se edita ni se borra.
  const dueno = await owner.connect();
  try {
    await dueno.query('BEGIN');
    await dueno.query('SAVEPOINT s');
    await assert.rejects(dueno.query('UPDATE inventory_supplier_return_voids SET reason=$2 WHERE return_id=$1', [r.return_id, 'x']), e => e.code === 'P0001' || /inmutable|immutable/i.test(e.message));
    await dueno.query('ROLLBACK');
  } finally {dueno.release();}
  // No se puede volver a devolver una cantidad ya anulada por encima de lo que hay: lo devuelto vigente es 1.
  assert.deepEqual(rechazo(await devolver(oc, {quantity: '10'})), [409, 'DEVOLUCION_EXCEDE']);
});

test('anulación con la factura ya pagada apoyada en la nota: la factura vuelve a deber, nunca queda negativa', async () => {
  const oc = await comprar({precio: '10'});
  const f = await facturar(oc, '100.00');
  const r = ok(await devolver(oc, {quantity: '2'}), 201);
  ok(await pagar(f.invoice_id, '80.00'), 201);
  assert.equal((await factura(f.invoice_id)).balance, '0.00');
  ok(await anularDev(r.return_id));
  const fa = await factura(f.invoice_id);
  assert.deepEqual([fa.credited, fa.balance], ['0.00', '20.00']);
});


// ---- Ronda 2 (David, 2026-12-11): el estado de la nota se deriva de importes; reembolso por otra persona; pruebas faltantes ----
const post = (who, url, body, key) => http.post(who, url, body, key ? {key} : undefined);
const anularK = (id, key, body = {}, who = S.finanzas) => post(who, `/api/v1/finanzas/cxp/devoluciones/${id}/anular`, {reason: 'Se devuelve el trato (prueba D16)', ...body}, key);
const reembolsarK = (id, key, body = {}, who = S.finanzas) => post(who, `/api/v1/finanzas/cxp/notas-credito/${id}/reembolso`, {reference: 'SPEI-PRUEBA', refunded_on: body.refunded_on ?? new Date().toISOString().slice(0, 10), ...body}, key);
const estado = async (oc, noteId) => (await notasDe(`&purchase_order_id=${oc.id}`)).notes.find(x => x.id === noteId);
const refunds = async noteId => (await uno('SELECT count(*)::int AS n FROM supplier_credit_note_refunds WHERE laboratory_id=$1 AND note_id=$2', [lab, noteId])).n;
// Recibe otra tanda de una OC ya enviada (nuevo lote) para poder registrar la siguiente factura.
async function recibirMas(oc, quantity) {
  oc.rec = ok(await http.post(S.almacen, `/api/v1/inventario/compras/ordenes/${oc.id}/recepcion`, {expected_revision: oc.rec.revision,
    lines: [{line: 1, new_lot: {code: `D16-${sufijo}-${randomUUID().slice(0, 4)}`, expires_at: await hoyMas(300)}, quantity}]}), 201);
  return oc.rec;
}

test('decisión B: factura pagada completa → devolución → nota a favor → la siguiente factura de la OC la aplica sola', async () => {
  const oc = await comprar({precio: '10', quantity: '20', recibir: '10'});
  const f = await facturar(oc, '100.00');
  ok(await pagar(f.invoice_id, '100.00'), 201);
  const r = ok(await devolver(oc, {quantity: '3'}), 201);
  const n = await nota(r.return_id);
  assert.equal(await aplicado(n.id), '0.00');
  const e = await estado(oc, n.id);
  assert.deepEqual([e.state, e.pending, e.applied, e.refunded], ['por_aplicar', '30.00', '0.00', '0.00']);
  assert.equal((await notasDe(`&purchase_order_id=${oc.id}`)).saldo_favor, '30.00');
  assert.equal((await http.get(S.almacen, '/api/v1/finanzas/cxp/notas-credito')).status, 403);
  await recibirMas(oc, '10');
  const f2 = await facturar(oc, '100.00');
  assert.equal(await aplicado(n.id), '30.00', 'la nota a favor se aplicó sola a la siguiente factura');
  const fa = await factura(f2.invoice_id);
  assert.deepEqual([fa.credited, fa.balance], ['30.00', '70.00']);
  assert.equal((await notasDe(`&purchase_order_id=${oc.id}`)).saldo_favor, '0.00');
});

test('reembolso derivado de importes: nota 100, aplica 40 a A, reembolsa 60 (ya pagado), anula A → los 40 vuelven a saldo a favor y se aplican o se reembolsan otra vez', async () => {
  for (const salida of ['aplica', 'reembolsa']) {
    const oc = await comprar({precio: '10', quantity: '30', recibir: '10'});
    const a = await facturar(oc, '40.00');
    // Una segunda factura pagada completa deja pagado 100 a esa OC (condición para poder reembolsar).
    await recibirMas(oc, '10');
    const p = await facturar(oc, '100.00');
    ok(await pagar(p.invoice_id, '100.00'), 201);
    const r = ok(await devolver(oc, {quantity: '10'}), 201);
    const n = await nota(r.return_id);
    assert.equal(n.amount, '100.00');
    assert.equal(await aplicado(n.id), '40.00');
    const hoy = await hoyMas(0);
    const r1 = ok(await reembolsar(n.id, {refunded_on: hoy}), 201);
    assert.equal(r1.amount, '60.00', 'el reembolso cubre solo lo pendiente en ese momento');
    let e = await estado(oc, n.id);
    assert.deepEqual([e.state, e.applied, e.refunded, e.pending], ['reembolsada', '40.00', '60.00', '0.00']);
    // Se anula la factura donde estaba aplicada: los 40 vuelven a ser saldo a favor (sin 409 ni saldo varado).
    ok(await http.post(S.finanzas, `/api/v1/finanzas/cxp/facturas/${a.invoice_id}/anulacion`, {reason: 'Prueba D16 anulación de A', expected_supplier_revision: (await cxpDetalle(oc)).supplier_revision}));
    e = await estado(oc, n.id);
    assert.deepEqual([e.applied, e.refunded, e.pending, e.state], ['0.00', '60.00', '40.00', 'parcial']);
    assert.equal((await notasDe(`&purchase_order_id=${oc.id}`)).saldo_favor, '40.00');
    if (salida === 'aplica') {
      await recibirMas(oc, '10');
      const b = await facturar(oc, '50.00');
      assert.equal(await aplicado(n.id), '40.00', 'registrar otra factura de la OC los aplica');
      assert.deepEqual([(await factura(b.invoice_id)).credited, (await factura(b.invoice_id)).balance], ['40.00', '10.00']);
      e = await estado(oc, n.id);
      assert.deepEqual([e.state, e.pending], ['reembolsada', '0.00']);
    } else {
      const r2 = ok(await reembolsar(n.id, {refunded_on: hoy, reference: 'SPEI-SEGUNDO'}), 201);
      assert.equal(r2.amount, '40.00');
      assert.equal(await refunds(n.id), 2);
      e = await estado(oc, n.id);
      assert.deepEqual([e.state, e.refunded, e.pending, e.refund_reference], ['reembolsada', '100.00', '0.00', 'SPEI-SEGUNDO']);
      assert.deepEqual(rechazo(await reembolsar(n.id, {refunded_on: hoy})), [409, 'YA_REEMBOLSADA']);
    }
    assert.deepEqual(rechazo(await anularDev(r.return_id)), [409, 'NOTA_REEMBOLSADA'], 'con un reembolso el dinero ya regresó: la devolución no se anula');
  }
});

// David, 2026-12-12: solo se reembolsa si a ese proveedor ya se le pagó algo por esa OC; sin pago la nota espera a la factura.
test('NOTA_SIN_PAGO: sin factura y con factura sin pagos no se reembolsa; tras pagar sí, hasta lo pagado; el disparador lo repite', async () => {
  const hoy = await hoyMas(0);
  // Sin factura.
  const oc = await comprar({precio: '10'});
  const r = ok(await devolver(oc, {quantity: '3'}), 201);
  const n = await nota(r.return_id);
  const sin = await reembolsar(n.id, {refunded_on: hoy});
  assert.deepEqual(rechazo(sin), [409, 'NOTA_SIN_PAGO']);
  assert.match(sin.body.message ?? sin.body.error ?? JSON.stringify(sin.body), /no se puede reembolsar|espera a la factura/);
  assert.equal(await refunds(n.id), 0);
  let e = await estado(oc, n.id);
  assert.deepEqual([e.state, e.can_refund], ['por_aplicar', false]);
  // El disparador lo repite aunque se salte el servidor.
  const op = await operacion(owner, config, {actor: S.finanzas.user, command: 'reembolsarNotaCredito'});
  await assert.rejects(owner.query(`INSERT INTO supplier_credit_note_refunds(laboratory_id,id,note_id,amount,refunded_on,reference,created_by,operation_id)
    VALUES($1,$2,$3,'30.00',$4::date,'X',$5,$6)`, [lab, randomUUID(), n.id, hoy, S.finanzas.user, op]), x => /NOTA_SIN_PAGO/.test(x.message));
  assert.equal(await refunds(n.id), 0);
  // Con factura sin pagos: la nota se aplica a la factura; con nota por aplicar de otra OC sin pagos tampoco.
  const oc2 = await comprar({precio: '10', quantity: '20', recibir: '10'});
  const f = await facturar(oc2, '100.00');
  ok(await pagar(f.invoice_id, '100.00'), 201);
  await recibirMas(oc2, '10');
  await facturar(oc2, '100.00');
  const r2 = ok(await devolver(oc2, {quantity: '2'}), 201);
  const n2 = await nota(r2.return_id);
  assert.equal(await aplicado(n2.id), '20.00', 'la nota se descuenta de la factura sin pagos');
  // Una nota con saldo a favor y la única factura sin pagos: se reproduce la rama «factura sin pagos» con otra OC.
  const oc3 = await comprar({precio: '10', quantity: '20', recibir: '10'});
  await facturar(oc3, '30.00');
  const r3 = ok(await devolver(oc3, {quantity: '5'}), 201);
  const n3 = await nota(r3.return_id);
  assert.equal(await aplicado(n3.id), '30.00');
  // Pendiente 20 sin pagos: NOTA_SIN_PAGO (factura vigente sin pagos).
  e = await estado(oc3, n3.id);
  assert.deepEqual([e.pending, e.can_refund], ['20.00', false]);
  assert.deepEqual(rechazo(await reembolsar(n3.id, {refunded_on: hoy})), [409, 'NOTA_SIN_PAGO']);
  // Éxito tras pagar: factura de 50 sobre 10 recibidas (100). Nota 20 aplicada, se pagan los 30 restantes, nota 30 queda a favor y se reembolsa
  // (30 = pagado); una tercera nota de 20 ya excede lo pagado (30 reembolsado + 20 > 30).
  const oc4 = await comprar({precio: '10'});
  const f4 = await facturar(oc4, '50.00');
  const r4 = ok(await devolver(oc4, {quantity: '2'}), 201);
  assert.equal(await aplicado((await nota(r4.return_id)).id), '20.00');
  ok(await pagar(f4.invoice_id, '30.00'), 201);
  const r5 = ok(await devolver(oc4, {quantity: '3'}), 201);
  const n5 = await nota(r5.return_id);
  assert.equal(await aplicado(n5.id), '0.00', 'la factura ya está cubierta por pagos y notas: la segunda nota queda a favor');
  e = await estado(oc4, n5.id);
  assert.deepEqual([e.pending, e.can_refund], ['30.00', true]);
  ok(await reembolsar(n5.id, {refunded_on: hoy}), 201);
  const r6 = ok(await devolver(oc4, {quantity: '2'}), 201);
  const n6 = await nota(r6.return_id);
  assert.deepEqual(rechazo(await reembolsar(n6.id, {refunded_on: hoy})), [409, 'NOTA_SIN_PAGO'], 'pagado 30, ya reembolsado 30: 20 más lo excede');
  const op6 = await operacion(owner, config, {actor: S.finanzas.user, command: 'reembolsarNotaCredito'});
  await assert.rejects(owner.query(`INSERT INTO supplier_credit_note_refunds(laboratory_id,id,note_id,amount,refunded_on,reference,created_by,operation_id)
    VALUES($1,$2,$3,'20.00',$4::date,'X',$5,$6)`, [lab, randomUUID(), n6.id, hoy, S.finanzas.user, op6]), x => /NOTA_SIN_PAGO/.test(x.message));
});

test('reembolso: otra persona distinta de quien registró la devolución (servidor y disparador), sin importe parcial, 403, 404, NOTA_ANULADA y NOTA_SIN_SALDO', async () => {
  const oc = await comprar({precio: '10'});
  const f = await facturar(oc, '100.00');
  ok(await pagar(f.invoice_id, '100.00'), 201);
  const hoy = await hoyMas(0);
  // Dirección registra la devolución y no puede reembolsarla ella misma; Finanzas sí.
  const d = ok(await http.post(S.admin, `/api/v1/inventario/compras/ordenes/${oc.id}/devoluciones`,
    {po_line: 1, lot_id: oc.lot, warehouse_id: ALMACEN_PRINCIPAL, quantity: '3', reason: 'La registra Dirección (prueba D16)'}), 201);
  const n = await nota(d.return_id);
  assert.deepEqual(rechazo(await reembolsar(n.id, {refunded_on: hoy}, S.admin)), [409, 'REEMBOLSA_OTRA_PERSONA']);
  assert.equal(await refunds(n.id), 0);
  // El disparador de la base lo repite aunque se salte el servidor.
  const op = await operacion(owner, config, {actor: S.admin.user, command: 'reembolsarNotaCredito'});
  await assert.rejects(owner.query(`INSERT INTO supplier_credit_note_refunds(laboratory_id,id,note_id,amount,refunded_on,reference,created_by,operation_id)
    VALUES($1,$2,$3,'30.00',$4::date,'X',$5,$6)`, [lab, randomUUID(), n.id, hoy, S.admin.user, op]), e => /REEMBOLSA_OTRA_PERSONA/.test(e.message));
  assert.equal(await refunds(n.id), 0);
  assert.equal((await reembolsar(n.id, {refunded_on: hoy}, S.almacen)).status, 403);
  assert.equal((await reembolsar(n.id, {refunded_on: hoy, amount: '10.00'})).status, 400, 'no hay reembolso parcial: el cuerpo no acepta importe');
  assert.equal((await reembolsar(randomUUID(), {refunded_on: hoy})).status, 404);
  assert.equal((await anularDev(randomUUID())).status, 404);
  // NOTA_ANULADA: una devolución anulada no se reembolsa (finanzas la anula; la registró Dirección).
  ok(await anularDev(d.return_id));
  assert.deepEqual(rechazo(await reembolsar(n.id, {refunded_on: hoy})), [409, 'NOTA_ANULADA']);
  // NOTA_SIN_SALDO: la nota está aplicada entera a una factura, no hay saldo a favor que reembolsar.
  const oc2 = await comprar({precio: '10'});
  await facturar(oc2, '100.00');
  const r2 = ok(await devolver(oc2, {quantity: '2'}), 201);
  const n2 = await nota(r2.return_id);
  assert.equal(await aplicado(n2.id), '20.00');
  assert.deepEqual(rechazo(await reembolsar(n2.id, {refunded_on: hoy})), [409, 'NOTA_SIN_SALDO']);
  assert.equal(await refunds(n2.id), 0);
});

test('reverso de un pago reaplica a la factura las notas que estaban por aplicar', async () => {
  const oc = await comprar({precio: '10'});
  const f = await facturar(oc, '100.00');
  const p = ok(await pagar(f.invoice_id, '100.00'), 201);
  const r = ok(await devolver(oc, {quantity: '3'}), 201);
  const n = await nota(r.return_id);
  assert.equal(await aplicado(n.id), '0.00', 'factura pagada: la nota quedó por aplicar');
  ok(await http.post(S.admin, `/api/v1/finanzas/cxp/pagos/${p.payment_id}/reverso`, {expected_supplier_revision: await revProveedor(), reason: 'Prueba D16 reverso con nota por aplicar'}));
  assert.equal(await aplicado(n.id), '30.00', 'al reversar el pago, la factura vuelve a tener saldo y toma la nota');
  const fa = await factura(f.invoice_id);
  assert.deepEqual([fa.credited, fa.balance], ['30.00', '70.00']);
  assert.equal((await estado(oc, n.id)).state, 'aplicada');
});

test('anular una devolución que salió del lote en revisión deja una partida nueva en evaluación y ese material se puede volver a devolver', async () => {
  const oc = await comprar({precio: '10', quantity: '20', recibir: '10', diferencias: {damaged_accepted: {quantity: '4', reason: 'Caja golpeada'}}});
  const rev = await revisionDe(oc.lot);
  assert.equal(await saldo(rev, bodega), '4.0000');
  const r = ok(await http.post(S.almacen, `/api/v1/inventario/compras/ordenes/${oc.id}/devoluciones`,
    {po_line: 1, lot_id: rev, warehouse_id: bodega, quantity: '3', reason: 'Dañado (prueba D16)'}), 201);
  assert.equal(await saldo(rev, bodega), '1.0000');
  ok(await anularDev(r.return_id));
  assert.equal(await saldo(rev, bodega), '4.0000');
  const ev = await uno(`SELECT count(*)::int AS n,coalesce(sum(pending),0)::text AS pend FROM inventory_quarantine_items WHERE laboratory_id=$1 AND lot_id=$2 AND warehouse_id=$3 AND pending>0`, [lab, rev, bodega]);
  assert.deepEqual([ev.n, Number(ev.pend)], [2, 4], 'quedó la partida de 1 y una nueva de 3 en evaluación');
  const dev = ok(await http.get(S.finanzas, `/api/v1/inventario/compras/ordenes/${oc.id}/devoluciones`));
  assert.equal(dev.lots.find(l => l.lot_id === rev).max, '4.0000');
  // Se puede devolver otra vez todo lo que sigue en evaluación (las dos partidas).
  const otra = ok(await http.post(S.almacen, `/api/v1/inventario/compras/ordenes/${oc.id}/devoluciones`,
    {po_line: 1, lot_id: rev, warehouse_id: bodega, quantity: '4', reason: 'Se regresa todo lo dañado (prueba D16)'}), 201);
  assert.equal(await saldo(rev, bodega), '0.0000');
  assert.equal((await nota(otra.return_id)).amount, '40.00');
});

test('carreras: anular vs reembolsar y anular vs pagar (una gana, la otra 409); doble anulación y doble reembolso con claves distintas; la misma clave repite', async () => {
  // Anular vs pagar, con la misma revisión del proveedor: una gana y la otra recibe SALDO_CAMBIO.
  const oc = await comprar({precio: '10'});
  const f = await facturar(oc, '100.00');
  const r = ok(await devolver(oc, {quantity: '2'}), 201);
  const rev = await revProveedor();
  const rs = await Promise.all([anularDev(r.return_id, {expected_supplier_revision: rev}),
    http.post(S.finanzas, '/api/v1/finanzas/cxp/pagos', {supplier_id: C.proveedor, amount: '80.00', method: 'efectivo', paid_on: await hoyMas(0), expected_supplier_revision: rev,
      applications: [{invoice_id: f.invoice_id, amount: '80.00'}]})]);
  assert.deepEqual(rs.map(x => x.status).sort(), [200, 409].sort().map((_, i) => i === 0 ? rs.find(x => x.status < 300).status : 409).sort(), JSON.stringify(rs.map(x => [x.status, x.body.code])));
  assert.equal(rs.filter(x => x.status === 409 && x.body.code === 'SALDO_CAMBIO').length, 1, JSON.stringify(rs.map(x => [x.status, x.body.code])));
  // Anular vs reembolsar sobre una nota a favor, sin revisión: se serializan y la segunda se rechaza con su motivo.
  const oc2 = await comprar({precio: '10'});
  const f2 = await facturar(oc2, '100.00');
  ok(await pagar(f2.invoice_id, '100.00'), 201);
  const r2 = ok(await devolver(oc2, {quantity: '2'}), 201);
  const n2 = await nota(r2.return_id);
  const hoy = await hoyMas(0);
  const cr = await Promise.all([anularK(r2.return_id), reembolsarK(n2.id, undefined, {refunded_on: hoy})]);
  const estados = cr.map(x => x.status);
  assert.equal(estados.filter(x => x < 300).length, 1, JSON.stringify(cr.map(x => [x.status, x.body.code])));
  assert.equal(cr.find(x => x.status >= 400).status, 409);
  assert.ok(['NOTA_REEMBOLSADA', 'NOTA_ANULADA', 'YA_ANULADA'].includes(cr.find(x => x.status >= 400).body.code), JSON.stringify(cr.map(x => x.body)));
  // Doble anulación con claves distintas.
  const oc3 = await comprar({precio: '10'});
  const r3 = ok(await devolver(oc3, {quantity: '2'}), 201);
  const da = await Promise.all([anularK(r3.return_id, randomUUID()), anularK(r3.return_id, randomUUID())]);
  assert.deepEqual(da.map(x => x.status).sort(), [200, 409]);
  assert.equal(da.find(x => x.status === 409).body.code, 'YA_ANULADA');
  assert.equal((await uno('SELECT count(*)::int AS n FROM inventory_supplier_return_voids WHERE laboratory_id=$1 AND return_id=$2', [lab, r3.return_id])).n, 1);
  assert.equal(await saldo(oc3.lot, ALMACEN_PRINCIPAL), '10.0000');
  // Doble reembolso con claves distintas.
  const oc4 = await comprar({precio: '10'});
  const f4 = await facturar(oc4, '100.00');
  ok(await pagar(f4.invoice_id, '100.00'), 201);
  const r4 = ok(await devolver(oc4, {quantity: '2'}), 201);
  const n4 = await nota(r4.return_id);
  const dr = await Promise.all([reembolsarK(n4.id, randomUUID(), {refunded_on: hoy}), reembolsarK(n4.id, randomUUID(), {refunded_on: hoy})]);
  assert.deepEqual(dr.map(x => x.status).sort(), [201, 409]);
  assert.equal(dr.find(x => x.status === 409).body.code, 'YA_REEMBOLSADA');
  assert.equal(await refunds(n4.id), 1);
});

test('idempotencia: reintentar con la misma clave devuelve lo mismo al anular y al reembolsar, sin repetir el efecto', async () => {
  const oc = await comprar({precio: '10'});
  const r = ok(await devolver(oc, {quantity: '2'}), 201);
  const k = randomUUID();
  const a1 = ok(await anularK(r.return_id, k));
  const a2 = ok(await anularK(r.return_id, k));
  assert.equal(a2.operation_id, a1.operation_id);
  assert.equal((await uno('SELECT count(*)::int AS n FROM inventory_supplier_return_voids WHERE laboratory_id=$1 AND return_id=$2', [lab, r.return_id])).n, 1);
  assert.equal(await saldo(oc.lot, ALMACEN_PRINCIPAL), '10.0000');
  const oc2 = await comprar({precio: '10'});
  const f2 = await facturar(oc2, '100.00');
  ok(await pagar(f2.invoice_id, '100.00'), 201);
  const r2 = ok(await devolver(oc2, {quantity: '2'}), 201);
  const n2 = await nota(r2.return_id);
  const hoy = await hoyMas(0), k2 = randomUUID();
  const b1 = ok(await reembolsarK(n2.id, k2, {refunded_on: hoy}), 201);
  const b2 = ok(await reembolsarK(n2.id, k2, {refunded_on: hoy}), 201);
  assert.equal(b2.operation_id, b1.operation_id);
  assert.equal(await refunds(n2.id), 1);
});

test('ANULA_OTRA_PERSONA: quien registró la devolución no la anula (servidor y disparador de la base)', async () => {
  const oc = await comprar({precio: '10'});
  const d = ok(await http.post(S.admin, `/api/v1/inventario/compras/ordenes/${oc.id}/devoluciones`,
    {po_line: 1, lot_id: oc.lot, warehouse_id: ALMACEN_PRINCIPAL, quantity: '2', reason: 'La registra Dirección (prueba D16)'}), 201);
  assert.deepEqual(rechazo(await anularDev(d.return_id, {}, S.admin)), [409, 'ANULA_OTRA_PERSONA']);
  const mov = (await uno("SELECT id FROM stock_movements WHERE laboratory_id=$1 AND lot_id=$2 ORDER BY created_at DESC LIMIT 1", [lab, oc.lot])).id;
  const op = await operacion(owner, config, {actor: S.admin.user, command: 'anularDevolucionProveedor'});
  await assert.rejects(owner.query(`INSERT INTO inventory_supplier_return_voids(laboratory_id,id,return_id,reason,movement_id,voided_by,operation_id)
    VALUES($1,$2,$3,'Salto el servidor',$4,$5,$6)`, [lab, randomUUID(), d.return_id, mov, S.admin.user, op]), x => /ANULA_OTRA_PERSONA/.test(x.message));
  assert.equal((await uno('SELECT count(*)::int AS n FROM inventory_supplier_return_voids WHERE laboratory_id=$1 AND return_id=$2', [lab, d.return_id])).n, 0);
});

test('M-1: dos conexiones del dueño insertan a la vez un reembolso y una aplicación positiva sobre la misma nota: una falla', async () => {
  const oc = await comprar({precio: '10', quantity: '20', recibir: '10'});
  const f = await facturar(oc, '100.00');
  ok(await pagar(f.invoice_id, '100.00'), 201);
  await recibirMas(oc, '10');
  const h = await facturar(oc, '100.00');
  const r = ok(await devolver(oc, {quantity: '3'}), 201);
  const n = await nota(r.return_id);
  assert.equal(await aplicado(n.id), '30.00', 'se aplicó sola a la factura con saldo');
  ok(await pagar(h.invoice_id, '70.00'), 201); // algo pagado: el reembolso procede (NOTA_SIN_PAGO)
  // Se deja la nota libre con una aplicación negativa (como hace la anulación) para que compitan a mano un reembolso y una aplicación.
  const opN = await operacion(owner, config, {actor: S.finanzas.user, command: 'devolverMaterialProveedor'});
  await owner.query(`INSERT INTO supplier_credit_note_applications(laboratory_id,id,note_id,invoice_id,purchase_order_id,amount,applied_by,operation_id)
    VALUES($1,$2,$3,$4,$5,'-30.00',$6,$7)`, [lab, randomUUID(), n.id, h.invoice_id, oc.id, S.finanzas.user, opN]);
  assert.equal(await aplicado(n.id), '0.00');
  const hoy = await hoyMas(0);
  const c1 = await owner.connect(), c2 = await owner.connect();
  try {
    const opR = await operacion(owner, config, {actor: S.finanzas.user, command: 'reembolsarNotaCredito'});
    const opA = await operacion(owner, config, {actor: S.finanzas.user, command: 'devolverMaterialProveedor'});
    await c1.query('BEGIN'); await c2.query('BEGIN');
    const res = await Promise.allSettled([
      c1.query(`INSERT INTO supplier_credit_note_refunds(laboratory_id,id,note_id,amount,refunded_on,reference,created_by,operation_id)
        VALUES($1,$2,$3,'30.00',$4::date,'X',$5,$6)`, [lab, randomUUID(), n.id, hoy, S.finanzas.user, opR]).then(() => c1.query('COMMIT')),
      c2.query(`INSERT INTO supplier_credit_note_applications(laboratory_id,id,note_id,invoice_id,purchase_order_id,amount,applied_by,operation_id)
        VALUES($1,$2,$3,$4,$5,'30.00',$6,$7)`, [lab, randomUUID(), n.id, h.invoice_id, oc.id, S.finanzas.user, opA]).then(() => c2.query('COMMIT'))]);
    assert.equal(res.filter(x => x.status === 'rejected').length, 1, JSON.stringify(res.map(x => x.reason?.message)));
  } finally {
    await c1.query('ROLLBACK').catch(() => {}); await c2.query('ROLLBACK').catch(() => {});
    c1.release(); c2.release();
  }
  const e = await uno(`WITH x AS (SELECT (SELECT coalesce(sum(amount),0) FROM supplier_credit_note_applications WHERE note_id=$1) a,
    (SELECT coalesce(sum(amount),0) FROM supplier_credit_note_refunds WHERE note_id=$1) b) SELECT (a+b)::numeric(14,2)::text AS t FROM x`, [n.id]);
  assert.equal(e.t, '30.00', 'aplicado + reembolsado nunca pasa del importe de la nota');
});

test('/devoluciones oculta los importes de la nota sin ver precios de compra (mismo criterio que /notas-credito)', async () => {
  const oc = await comprar({precio: '10'});
  ok(await devolver(oc, {quantity: '2'}), 201);
  const lista = async who => ok(await http.get(who, `/api/v1/inventario/compras/ordenes/${oc.id}/devoluciones`)).returns;
  const f = (await lista(S.finanzas))[0];
  assert.ok(f.credit_note_amount != null && f.credit_note_pending != null && 'credit_note_applied' in f && 'credit_note_refunded' in f);
  const a = (await lista(S.almacen))[0];
  for (const k of ['credit_note_amount', 'credit_note_applied', 'credit_note_refunded', 'credit_note_pending', 'credit_note_id']) assert.ok(!(k in a), `${k} oculto para Almacén`);
  assert.ok(a.credit_note_folio && a.credit_note_state);
});

test('anular una devolución con el lote bajo retención vigente: el material regresa (ajuste) o sale un 409 claro, nunca 503', async () => {
  const oc = await comprar({precio: '10'});
  const r = ok(await devolver(oc, {quantity: '2'}), 201);
  const ret = await http.post(S.almacen, '/api/v1/inventario/retenciones', {lot_id: oc.lot, warehouse_id: null, kind: 'bloqueo', reason: 'Prueba D16 retención'});
  assert.ok(ret.status < 300, JSON.stringify(ret.body));
  const x = await anularDev(r.return_id);
  assert.ok(x.status === 200 || (x.status === 409 && typeof x.body.code === 'string'), JSON.stringify(x.body));
  assert.notEqual(x.status, 503);
});

test('las aplicaciones y los reembolsos son registros inmutables (disparador, con el dueño de la base)', async () => {
  const oc = await comprar({precio: '10'});
  const f = await facturar(oc, '100.00');
  const r = ok(await devolver(oc, {quantity: '2'}), 201);
  const n = await nota(r.return_id);
  ok(await pagar(f.invoice_id, '80.00'), 201);
  const oc2 = await comprar({precio: '10'});
  const f2 = await facturar(oc2, '100.00');
  ok(await pagar(f2.invoice_id, '100.00'), 201);
  const r2 = ok(await devolver(oc2, {quantity: '1'}), 201);
  const n2 = await nota(r2.return_id);
  ok(await reembolsar(n2.id, {refunded_on: await hoyMas(0)}), 201);
  const dueno = await owner.connect();
  try {
    await dueno.query('BEGIN');
    for (const [sql, id] of [['UPDATE supplier_credit_note_applications SET amount=1 WHERE note_id=$1 AND $2::text IS NOT NULL', n.id],
      ['DELETE FROM supplier_credit_note_applications WHERE note_id=$1 AND $2::text IS NOT NULL', n.id],
      ['UPDATE supplier_credit_note_refunds SET reference=$2 WHERE note_id=$1', n2.id], ['DELETE FROM supplier_credit_note_refunds WHERE note_id=$1 AND $2::text IS NOT NULL', n2.id]]) {
      await dueno.query('SAVEPOINT s');
      await assert.rejects(dueno.query(sql, [id, 'x']), e => e.code === 'P0001' || /inmutable|immutable|solo.*agregar/i.test(e.message), sql);
      await dueno.query('ROLLBACK TO s');
    }
    await dueno.query('ROLLBACK');
  } finally {dueno.release();}
});

test('quien solo lee Finanzas ve notas y saldo a favor sin importes ni datos del reembolso', async () => {
  const oc = await comprar({precio: '10'});
  const f = await facturar(oc, '100.00');
  ok(await pagar(f.invoice_id, '100.00'), 201);
  const r = ok(await devolver(oc, {quantity: '3'}), 201);
  const n = await nota(r.return_id);
  ok(await reembolsar(n.id, {refunded_on: await hoyMas(0), reference: 'SPEI-SECRETO-D16', note: 'Nota interna del reembolso D16'}), 201);
  const lec = ok(await http.get(S.lectura, `/api/v1/finanzas/cxp/notas-credito?supplier_id=${C.proveedor}&purchase_order_id=${oc.id}`));
  const texto = JSON.stringify(lec);
  assert.deepEqual([lec.prices_visible, lec.saldo_favor], [false, null]);
  assert.ok(!texto.includes('SPEI-SECRETO-D16') && !texto.includes('Nota interna del reembolso D16') && !texto.includes('30.00'), texto);
  assert.ok(lec.notes.every(x => x.amount == null && x.pending == null && x.applied == null && x.refunded == null && x.refunded_on == null && x.refund_reference == null && x.refund_note == null), texto);
  const prov = ok(await http.get(S.lectura, '/api/v1/finanzas/cxp/proveedores'));
  assert.ok(prov.items.every(p => p.saldo_favor == null), 'el saldo a favor de los proveedores tampoco se muestra sin precios');
  const completo = await estado(oc, n.id);
  assert.deepEqual([completo.refund_reference, completo.refunded], ['SPEI-SECRETO-D16', '30.00']);
  // La bitácora del reembolso no lleva importe.
  const b = await uno("SELECT data FROM audit_entries WHERE laboratory_id=$1 AND entity_id=$2 AND action='nota_credito_reembolsada'", [lab, n.id]);
  assert.ok(!('amount' in b.data) && !/\b30(\.00)?\b/.test(JSON.stringify(b.data)), JSON.stringify(b.data));
});

test('excedente de tres vías con notas: el disparador 078 redefinido cuenta las notas y una factura cubierta por notas no dispara excedente', async () => {
  const fn = await uno("SELECT prosrc FROM pg_proc WHERE proname='check_supplier_application_excess'");
  assert.match(fn.prosrc, /supplier_credit_note_applications/);
  // Factura por 100 amparando solo 6 recibidas (60): excede 40 sin autorizar. La devolución de 4 baja el saldo con una nota de 40.
  const oc = await comprar({precio: '10', quantity: '10', recibir: '6'});
  const f = await facturar(oc, '100.00');
  assert.equal(f.excess, '40.00');
  const r = ok(await devolver(oc, {quantity: '4'}), 201);
  assert.equal(await aplicado((await nota(r.return_id)).id), '40.00');
  assert.equal((await factura(f.invoice_id)).balance, '60.00');
  // Pagos + notas no pueden pasar de lo que no excede (60): solo caben 20 sin autorización.
  const mal = await pagar(f.invoice_id, '21.00');
  assert.deepEqual(rechazo(mal), [409, 'EXCEDENTE_SIN_AUTORIZACION'], JSON.stringify(mal.body));
  ok(await pagar(f.invoice_id, '20.00'), 201);
  // Factura sin excedente cubierta en parte por una nota: no pide autorización ni recalcula un excedente.
  const oc2 = await comprar({precio: '10'});
  const g = await facturar(oc2, '100.00');
  assert.equal(g.excess, '0.00');
  ok(await devolver(oc2, {quantity: '4'}), 201);
  const v = await factura(g.invoice_id);
  assert.deepEqual([v.requiere_autorizacion, v.excess, v.balance], [false, '0.00', '60.00']);
  ok(await pagar(g.invoice_id, '60.00'), 201);
  assert.equal((await factura(g.invoice_id)).balance, '0.00');
  const recalculos = (await owner.query(`SELECT 1 FROM audit_entries WHERE laboratory_id=$1 AND entity_id=$2 AND action='excedente_factura_recalculado'`, [lab, g.invoice_id])).rowCount;
  assert.equal(recalculos, 0, 'la nota no genera recálculos de excedente (AUD-127/AUD-130)');
});
