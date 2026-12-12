// D16 (David, 2026-12-10; migración 268): devolución de material al proveedor desde la interfaz con inicio de sesión real en
// Keycloak. Almacén devuelve parte de un lote recibido de una OC: sale del inventario y se genera la nota de crédito (cantidad × precio
// de la OC); con factura baja su saldo, sin factura queda «por aplicar» y se aplica sola al registrar la factura.
// MODIFICA datos: solo contra una base de PRUEBA, con el arnés aislado:
//   node dev/erp/entorno-prueba.mjs --caso d16_e2e --web 3028 --api 3128 -- node --test --test-concurrency=1 tests/erp-devolucion-proveedor.e2e.mjs
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {chromium} from 'playwright';

import {abrirModulo, abrirVistaInventarios, abrirVistaFinanzas, barraFinanzas} from './_modulos.mjs';
const env = process.env;
const DB = env.ERP_DB_NAME || '';
if (!/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(DB)) {
  throw new Error('Esta suite modifica datos: exige ERP_DB_NAME=innovatech_erp_local_test_<caso> (nunca la base de trabajo).');
}
if (!/^302[1-9]$/.test(env.ERP_WEB_PORT ?? '')) {
  throw new Error('Esta suite escribe datos: exige ERP_WEB_PORT 3021–3029 (la web del arnés aislado). 3020 es la aplicación de trabajo: su interfaz escribiría en la base de trabajo.');
}
const BASE = `http://127.0.0.1:${env.ERP_WEB_PORT}`;
const OIDC_PORT = String(env.ERP_OIDC_PORT || 58091);
const db = new pg.Pool({host: '127.0.0.1', port: Number(env.ERP_DB_PORT || 55441), database: DB, user: 'innovatech_owner', password: 'innovatech_local_owner', max: 2});
const q = async (sql, params = []) => (await db.query(sql, params)).rows;
const tag = randomUUID().slice(0, 6).toUpperCase();
const LAB = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', ADMIN = 'a0000000-0000-4000-8000-000000000001';
// «Pagos y costos» para Administración durante la prueba (captura de precios), como en tests/erp-compras.e2e.mjs.
const pagosYCostos = miembro => q(miembro
  ? "INSERT INTO user_roles(laboratory_id,user_id,role_id) SELECT $1,$2,id FROM roles WHERE laboratory_id=$1 AND label='Pagos y costos' ON CONFLICT DO NOTHING"
  : "DELETE FROM user_roles WHERE laboratory_id=$1 AND user_id=$2 AND role_id=(SELECT id FROM roles WHERE laboratory_id=$1 AND label='Pagos y costos')", [LAB, ADMIN]);
let browser;
before(async () => {browser = await chromium.launch(); await pagosYCostos(true);});
after(async () => {await pagosYCostos(false); await browser?.close(); await db.end();});

async function login(usuario) {
  const context = await browser.newContext({viewport: {width: 1500, height: 950}, locale: 'es-MX'});
  const page = await context.newPage();
  const errores = [];
  page.on('pageerror', e => errores.push(String(e)));
  await page.goto(`${BASE}/`);
  await page.waitForURL(u => new URL(u).port === OIDC_PORT);
  await page.fill('#username', usuario);
  await page.fill('#password', 'Sintetico-local-123!');
  await page.click('#kc-login');
  await page.waitForURL(u => u.toString().startsWith(BASE));
  await page.waitForSelector('[data-testid="aviso-entorno"]', {timeout: 30000});
  return {context, page, errores};
}
const comando = (page, path, body) => page.evaluate(async ({path, body}) => {
  const s = await (await fetch('/api/v1/session')).json();
  const r = await fetch(`/api/v1${path}`, {method: 'POST', headers: {'Content-Type': 'application/json', 'X-CSRF-Token': s.csrf_token,
    'Idempotency-Key': crypto.randomUUID()}, body: JSON.stringify(body)});
  return {status: r.status, body: await r.json().catch(() => null)};
}, {path, body});
async function abrirOC(page, folio) {
  await page.goto(`${BASE}/`);
  await page.waitForSelector('[data-testid="aviso-entorno"]', {timeout: 30000});
  await abrirModulo(page, 'Inventarios');
  await page.getByTestId('abrir-resumen-inventarios').waitFor();
  await abrirVistaInventarios(page, 'compras');
  await page.getByTestId('inv-compras-ordenes').click();
  await page.getByTestId('inv-oc-item').filter({hasText: folio}).first().click();
}
// OC enviada de un artículo nuevo: Almacén la crea, Administración captura el precio y la aprueba, Almacén la envía.
async function ocEnviada(alm, adm, cantidad) {
  const [prov] = await q('SELECT id FROM inventory_suppliers WHERE active ORDER BY code LIMIT 1');
  const [w] = await q("SELECT id FROM warehouses WHERE code='ALMACEN-PRINCIPAL'");
  let r = await comando(alm.page, '/inventario/articulos', {code: `D16E-${tag}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`, name: `Artículo D16 e2e ${tag} · SINTÉTICO`, unit: 'unidad'});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const sku = r.body.sku_id;
  r = await comando(alm.page, '/inventario/compras/ordenes', {supplier_id: prov.id, warehouse_id: w.id, notes: `Devolución (e2e ${tag})`, lines: [{sku_id: sku, quantity: cantidad}]});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const id = r.body.purchase_order_id, folio = r.body.folio;
  r = await comando(adm.page, `/inventario/compras/ordenes/${id}/precios`, {expected_revision: r.body.revision, lines: [{line: 1, unit_cost: '10'}]});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await comando(adm.page, `/inventario/compras/ordenes/${id}/aprobacion`, {expected_revision: r.body.revision, note: 'Aprobada (e2e D16)'});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await comando(alm.page, `/inventario/compras/ordenes/${id}/envio`, {expected_revision: r.body.revision});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return {id, folio, sku};
}
const fechaVence = async () => (await q("SELECT ((clock_timestamp() AT TIME ZONE 'America/Mexico_City')::date+400)::text AS d"))[0].d;
const hoy = async () => (await q("SELECT (clock_timestamp() AT TIME ZONE 'America/Mexico_City')::date::text AS d"))[0].d;
async function recibida(alm, adm, cantidad) {
  const oc = await ocEnviada(alm, adm, cantidad);
  const [rev] = await q('SELECT revision::text AS r FROM inventory_purchase_orders WHERE id=$1', [oc.id]);
  const lote = `D16E-${tag}-${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
  const r = await comando(alm.page, `/inventario/compras/ordenes/${oc.id}/recepcion`, {expected_revision: rev.r, reference: `REM-${tag}`,
    lines: [{line: 1, new_lot: {code: lote, expires_at: await fechaVence()}, quantity: cantidad}]});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return {...oc, lote};
}
async function devolverUI(page, oc, cantidad, motivo) {
  await abrirOC(page, oc.folio);
  await page.getByTestId('inv-oc-devoluciones').waitFor();
  await page.getByTestId('inv-oc-devolver').first().click();
  const dlg = page.getByRole('dialog').filter({hasText: 'Registrar devolución'});
  await dlg.waitFor();
  await dlg.getByTestId('inv-oc-devolver-cantidad').fill(cantidad);
  await dlg.getByPlaceholder('Describe el motivo…').fill(motivo);
  await dlg.getByRole('button', {name: 'Registrar devolución'}).click();
  await page.getByTestId('inv-oc-devolucion').first().waitFor();
}

test('sin factura: Almacén devuelve parte del lote, baja el inventario y la nota queda «Por aplicar»; al registrar la factura se aplica sola', async () => {
  const alm = await login('almacen'), adm = await login('admin-lab'), fin = await login('finanzas');
  const oc = await recibida(alm, adm, '10');
  await devolverUI(alm.page, oc, '4', 'Empaque abierto (e2e D16)');
  const tarjeta = await alm.page.getByTestId('inv-oc-devoluciones').innerText();
  assert.ok(tarjeta.includes('Empaque abierto (e2e D16)') && tarjeta.includes('NC-'), tarjeta);
  // Quien ve importes (Administración con «Pagos y costos») ve el estado de la nota.
  await abrirOC(adm.page, oc.folio);
  await adm.page.getByTestId('inv-oc-nota-estado').first().waitFor();
  assert.match(await adm.page.getByTestId('inv-oc-nota-estado').first().innerText(), /Por aplicar/);
  const [s] = await q("SELECT sum(b.on_hand)::numeric(14,2)::text AS q FROM stock_balances b JOIN stock_lots lo ON (lo.laboratory_id,lo.id)=(b.laboratory_id,b.lot_id) WHERE lo.code=$1", [oc.lote]);
  assert.equal(s.q, '6.00');
  const [n] = await q('SELECT n.amount::text AS a, (SELECT count(*)::int FROM supplier_credit_note_applications x WHERE x.note_id=n.id) AS ap FROM supplier_credit_notes n JOIN inventory_supplier_returns r ON r.id=n.return_id WHERE r.purchase_order_id=$1', [oc.id]);
  assert.deepEqual([n.a, n.ap], ['40.00', 0]);
  const info = await fin.page.evaluate(async (id) => (await (await fetch(`/api/v1/finanzas/cxp/compras/${id}`)).json()), oc.id);
  const f = await comando(fin.page, '/finanzas/cxp/facturas', {purchase_order_id: oc.id, receipt_ids: info.receipts.map(x => x.id), supplier_folio: `FD16-${tag}-1`,
    invoice_date: await hoy(), amount: '100.00', expected_supplier_revision: info.supplier_revision});
  assert.equal(f.status, 201, JSON.stringify(f.body));
  const [ap] = await q('SELECT coalesce(sum(a.amount),0)::text AS t FROM supplier_credit_note_applications a WHERE a.purchase_order_id=$1', [oc.id]);
  assert.equal(ap.t, '40.00');
  assert.deepEqual(alm.errores, []);
  await alm.context.close(); await adm.context.close(); await fin.context.close();
});

test('con factura: la nota baja el saldo y finanzas lo ve en la factura; no se devuelve más de lo que hay', async () => {
  const alm = await login('almacen'), adm = await login('admin-lab'), fin = await login('finanzas');
  const oc = await recibida(alm, adm, '10');
  const info = await fin.page.evaluate(async (id) => (await (await fetch(`/api/v1/finanzas/cxp/compras/${id}`)).json()), oc.id);
  const f = await comando(fin.page, '/finanzas/cxp/facturas', {purchase_order_id: oc.id, receipt_ids: info.receipts.map(x => x.id), supplier_folio: `FD16-${tag}-2`,
    invoice_date: await hoy(), amount: '100.00', expected_supplier_revision: info.supplier_revision});
  assert.equal(f.status, 201, JSON.stringify(f.body));
  await devolverUI(alm.page, oc, '3', 'Lote equivocado (e2e D16)');
  const lista = await fin.page.evaluate(async (id) => (await (await fetch(`/api/v1/finanzas/cxp/compras/${id}`)).json()), oc.id);
  const inv = lista.invoices.find(i => i.id === f.body.invoice_id);
  assert.equal(inv.credited, '30.00');
  // Más de lo que queda (7) no se registra.
  await alm.page.getByTestId('inv-oc-devolver').first().click();
  const dlg = alm.page.getByRole('dialog').filter({hasText: 'Registrar devolución'});
  await dlg.getByTestId('inv-oc-devolver-cantidad').fill('8');
  await dlg.getByPlaceholder('Describe el motivo…').fill('Demasiado (e2e D16)');
  assert.equal(await dlg.getByRole('button', {name: 'Registrar devolución'}).isDisabled(), true);
  assert.deepEqual(alm.errores, []);
  await alm.context.close(); await adm.context.close(); await fin.context.close();
});

async function notasDeCredito(page) {
  await abrirModulo(page, 'Finanzas');
  await barraFinanzas(page).waitFor({timeout: 15000});
  await abrirVistaFinanzas(page, 'compras');
  await page.getByRole('tab', {name: 'Notas de crédito', exact: true}).click();
  await page.getByTestId('cxp-notas-credito').waitFor();
}
const devolverApi = async (alm, oc, cantidad) => {
  const r = await comando(alm.page, `/inventario/compras/ordenes/${oc.id}/devoluciones`, {po_line: 1,
    lot_id: (await q('SELECT id FROM stock_lots WHERE code=$1', [oc.lote]))[0].id, warehouse_id: (await q("SELECT id FROM warehouses WHERE code='ALMACEN-PRINCIPAL'"))[0].id,
    quantity: cantidad, reason: 'Defecto de fábrica (e2e D16)'});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body;
};
const existencia = async (oc) => (await q('SELECT coalesce(sum(b.on_hand),0)::numeric(14,2)::text AS q FROM stock_balances b JOIN stock_lots lo ON (lo.laboratory_id,lo.id)=(b.laboratory_id,b.lot_id) WHERE lo.code=$1', [oc.lote]))[0].q;

test('Finanzas ve la nota en «Notas de crédito» y anula la devolución: el material regresa y la nota queda «Anulada»', async () => {
  const alm = await login('almacen'), adm = await login('admin-lab'), fin = await login('finanzas');
  const oc = await recibida(alm, adm, '10');
  const dev = await devolverApi(alm, oc, '4');
  assert.equal(await existencia(oc), '6.00');
  await notasDeCredito(fin.page);
  await fin.page.getByLabel('Buscar notas de crédito').fill(oc.folio);
  const fila = fin.page.getByTestId(`cxp-nota-${dev.credit_note_folio}`);
  await fila.waitFor();
  assert.match(await fin.page.getByTestId(`cxp-nota-estado-${dev.credit_note_folio}`).innerText(), /Por aplicar/);
  assert.match(await fin.page.getByTestId('cxp-saldo-favor').innerText(), /\$/);
  await fila.getByRole('button', {name: 'Anular devolución'}).click();
  const dlg = fin.page.getByRole('dialog').filter({hasText: 'Anular la devolución'});
  await dlg.getByLabel('Motivo (obligatorio)').fill('El proveedor rechazó la devolución (e2e D16)');
  await dlg.getByRole('button', {name: 'Anular devolución'}).click();
  await fin.page.getByTestId(`cxp-nota-estado-${dev.credit_note_folio}`).filter({hasText: 'Anulada'}).waitFor();
  assert.equal(await existencia(oc), '10.00');
  assert.equal(await fila.getByRole('button', {name: 'Anular devolución'}).count(), 0, 'una nota anulada ya no ofrece acciones');
  assert.deepEqual(fin.errores, []);
  await alm.context.close(); await adm.context.close(); await fin.context.close();
});

test('reembolso solo con algo pagado: sin pago el botón no sale y el servidor responde NOTA_SIN_PAGO; tras pagar, Finanzas la marca reembolsada y deja de aplicarse', async () => {
  const alm = await login('almacen'), adm = await login('admin-lab'), fin = await login('finanzas');
  // Sin factura ni pagos: la nota espera a la factura.
  const oc0 = await recibida(alm, adm, '10');
  const dev0 = await devolverApi(alm, oc0, '2');
  await notasDeCredito(fin.page);
  await fin.page.getByLabel('Buscar notas de crédito').fill(oc0.folio);
  await fin.page.getByTestId(`cxp-nota-${dev0.credit_note_folio}`).waitFor();
  assert.equal(await fin.page.getByTestId(`cxp-nota-reembolsar-${dev0.credit_note_folio}`).count(), 0, 'sin pago no se ofrece «Marcar reembolsada»');
  assert.match(await fin.page.getByTestId(`cxp-nota-sin-pago-${dev0.credit_note_folio}`).innerText(), /Sin pago/);
  const [n0] = await q('SELECT id FROM supplier_credit_notes WHERE folio=$1', [dev0.credit_note_folio]);
  const rech = await comando(fin.page, `/finanzas/cxp/notas-credito/${n0.id}/reembolso`, {refunded_on: await hoy(), reference: `TRANSF-${tag}`});
  assert.equal(rech.status, 409, JSON.stringify(rech.body));
  assert.equal(rech.body.code, 'NOTA_SIN_PAGO');
  // Con factura pagada: la devolución queda como saldo a favor y sí se reembolsa.
  const oc = await recibida(alm, adm, '10');
  const info = await fin.page.evaluate(async (id) => (await (await fetch(`/api/v1/finanzas/cxp/compras/${id}`)).json()), oc.id);
  const f = await comando(fin.page, '/finanzas/cxp/facturas', {purchase_order_id: oc.id, receipt_ids: info.receipts.map(x => x.id), supplier_folio: `FD16-${tag}-3`,
    invoice_date: await hoy(), amount: '100.00', expected_supplier_revision: info.supplier_revision});
  assert.equal(f.status, 201, JSON.stringify(f.body));
  const [oq] = await q('SELECT supplier_id FROM inventory_purchase_orders WHERE id=$1', [oc.id]);
  const rev = await fin.page.evaluate(async (id) => (await (await fetch(`/api/v1/finanzas/cxp/proveedores/${id}`)).json()).revision, oq.supplier_id);
  const pago = await comando(fin.page, '/finanzas/cxp/pagos', {supplier_id: oq.supplier_id, amount: '100.00', method: 'efectivo', paid_on: await hoy(), expected_supplier_revision: rev,
    applications: [{invoice_id: f.body.invoice_id, amount: '100.00'}]});
  assert.equal(pago.status, 201, JSON.stringify(pago.body));
  const dev = await devolverApi(alm, oc, '2');
  await fin.page.reload();
  await notasDeCredito(fin.page);
  await fin.page.getByLabel('Buscar notas de crédito').fill(oc.folio);
  await fin.page.getByTestId(`cxp-nota-reembolsar-${dev.credit_note_folio}`).click();
  const dlg = fin.page.getByRole('dialog').filter({hasText: 'Marcar reembolsada'});
  await dlg.getByTestId('cxp-nota-reembolso-fecha').fill(await hoy());
  await dlg.getByTestId('cxp-nota-reembolso-referencia').fill(`TRANSF-${tag}`);
  await dlg.getByTestId('cxp-nota-reembolso-confirmar').click();
  await fin.page.getByTestId(`cxp-nota-estado-${dev.credit_note_folio}`).filter({hasText: 'Reembolsada'}).waitFor();
  const [ap] = await q('SELECT coalesce(sum(a.amount),0)::text AS t FROM supplier_credit_note_applications a JOIN supplier_credit_notes n ON n.id=a.note_id WHERE n.folio=$1', [dev.credit_note_folio]);
  assert.equal(ap.t, '0', 'una nota reembolsada no se aplica a la factura');
  assert.deepEqual(fin.errores, []);
  await alm.context.close(); await adm.context.close(); await fin.context.close();
});
