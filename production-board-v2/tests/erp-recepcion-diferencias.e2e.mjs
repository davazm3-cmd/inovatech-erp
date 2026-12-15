// D21 (David, 2026-10-30, opción B; migración 267): recepción contra OC con diferencias, desde la interfaz con inicio de sesión
// real en Keycloak. Almacén recibe una línea con bueno + dañado + rechazado + faltante: lo bueno entra al almacén de la OC, lo dañado
// a su lote «en revisión» dentro de la Bodega (bodega única, 270), lo rechazado y lo que no llegó solo se anotan; el detalle muestra «Diferencias al recibir». Una OC enviada que solo
// recibió diferencias (nada entró) se cierra con motivo desde la interfaz (no se cancela porque ya tiene una recepción).
// MODIFICA datos: solo contra una base de PRUEBA, con el arnés aislado:
//   node dev/erp/entorno-prueba.mjs --caso d21_e2e --web 3027 --api 3127 -- node --test --test-concurrency=1 tests/erp-recepcion-diferencias.e2e.mjs
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {chromium} from 'playwright';

import {abrirModulo, abrirVistaInventarios} from './_modulos.mjs';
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
  let r = await comando(alm.page, '/inventario/articulos', {code: `D21E-${tag}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`, name: `Artículo D21 e2e ${tag} · SINTÉTICO`, unit: 'unidad'});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const sku = r.body.sku_id;
  r = await comando(alm.page, '/inventario/compras/ordenes', {supplier_id: prov.id, warehouse_id: w.id, notes: `Diferencias (e2e ${tag})`, lines: [{sku_id: sku, quantity: cantidad}]});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const id = r.body.purchase_order_id, folio = r.body.folio;
  r = await comando(adm.page, `/inventario/compras/ordenes/${id}/precios`, {expected_revision: r.body.revision, lines: [{line: 1, unit_cost: '10'}]});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await comando(adm.page, `/inventario/compras/ordenes/${id}/aprobacion`, {expected_revision: r.body.revision, note: 'Aprobada (e2e D21)'});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await comando(alm.page, `/inventario/compras/ordenes/${id}/envio`, {expected_revision: r.body.revision});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return {id, folio, sku};
}
const fechaVence = async () => (await q("SELECT ((clock_timestamp() AT TIME ZONE 'America/Mexico_City')::date+400)::text AS d"))[0].d;

test('recibir con bueno + dañado + rechazado + faltante: lo bueno a su lote, lo dañado a su lote en revisión, y el detalle muestra «Diferencias al recibir»', async () => {
  const alm = await login('almacen'), adm = await login('admin-lab');
  const {id, folio} = await ocEnviada(alm, adm, '100');
  await abrirOC(alm.page, folio);
  await alm.page.getByTestId('inv-oc-recibir').click();
  const hoja = alm.page.getByRole('dialog').filter({hasText: `Recibir ${folio}`});
  await hoja.waitFor();
  const lote = `D21E-${tag}-A`;
  await hoja.getByTestId('inv-oc-lote').fill(lote);
  await hoja.getByTestId('inv-oc-vence').fill(await fechaVence());
  await hoja.getByTestId('inv-oc-cantidad').fill('60');
  await hoja.getByTestId('inv-oc-danado').fill('10');
  await hoja.getByTestId('inv-oc-danado-motivo').fill('Caja golpeada');
  await hoja.getByTestId('inv-oc-rechazado').fill('5');
  await hoja.getByTestId('inv-oc-rechazado-motivo').fill('Lote equivocado');
  await hoja.getByTestId('inv-oc-faltante').fill('8');
  await hoja.getByTestId('inv-oc-faltante-motivo').fill('La remisión lo trae y no llegó');
  // Bodega única: no hay almacén de cuarentena que elegir.
  assert.equal(await hoja.getByTestId('inv-oc-cuarentena').count(), 0);
  await hoja.getByTestId('inv-oc-recibir-confirmar').click();
  await alm.page.getByText(`${folio}: recepción registrada (parcial)`).first().waitFor();
  await alm.page.getByTestId('inv-oc-diferencias').waitFor();
  assert.equal(await alm.page.getByTestId('inv-oc-diferencia').count(), 3);
  const tabla = await alm.page.getByTestId('inv-oc-diferencias').innerText();
  for (const t of ['Dañado, aceptado en revisión', 'Rechazado', 'No llegó', 'Caja golpeada', 'Lote equivocado', 'La remisión lo trae y no llegó']) assert.ok(tabla.includes(t), `falta «${t}» en Diferencias al recibir`);
  const [oc] = await q('SELECT status FROM inventory_purchase_orders WHERE id=$1', [id]);
  assert.equal(oc.status, 'parcial');
  const [l] = await q('SELECT received_qty::text AS r FROM inventory_purchase_order_lines WHERE purchase_order_id=$1 AND line=1', [id]);
  assert.equal(l.r, '70.0000', 'recibido = bueno + dañado');
  // Lo bueno queda en el lote; lo dañado, en su lote en revisión, los dos en la Bodega (almacén predeterminado).
  const saldos = await q(`SELECT (lo.review_of_lot_id IS NOT NULL) AS en_revision, bool_and(w.is_default) AS en_bodega, sum(b.on_hand)::numeric(14,4)::text AS q
    FROM stock_balances b JOIN stock_lots lo ON (lo.laboratory_id,lo.id)=(b.laboratory_id,b.lot_id) JOIN warehouses w ON (w.laboratory_id,w.id)=(b.laboratory_id,b.warehouse_id)
    LEFT JOIN stock_lots o ON (o.laboratory_id,o.id)=(lo.laboratory_id,lo.review_of_lot_id)
    WHERE coalesce(o.code,lo.code)=$1 GROUP BY 1 ORDER BY 1`, [lote]);
  assert.deepEqual(saldos.map(s => [s.en_revision, s.en_bodega, s.q]), [[false, true, '60.0000'], [true, true, '10.0000']], JSON.stringify(saldos));
  const dif = await q('SELECT kind FROM inventory_receipt_differences WHERE purchase_order_id=$1 ORDER BY kind', [id]);
  assert.deepEqual(dif.map(d => d.kind), ['danado_aceptado', 'faltante', 'rechazado']);
  assert.deepEqual(alm.errores, []);
  await alm.context.close(); await adm.context.close();
});

test('una OC enviada que solo recibió diferencias se cierra con motivo desde la interfaz (ya no se cancela)', async () => {
  const alm = await login('almacen'), adm = await login('admin-lab');
  const {id, folio} = await ocEnviada(alm, adm, '20');
  await abrirOC(alm.page, folio);
  // Sin recepciones se puede cancelar y todavía no se puede cerrar con motivo.
  await alm.page.getByTestId('inv-oc-cancelar').waitFor();
  assert.equal(await alm.page.getByTestId('inv-oc-cerrar').count(), 0);
  await alm.page.getByTestId('inv-oc-recibir').click();
  const hoja = alm.page.getByRole('dialog').filter({hasText: `Recibir ${folio}`});
  await hoja.waitFor();
  await hoja.getByTestId('inv-oc-rechazado').fill('20');
  await hoja.getByTestId('inv-oc-rechazado-motivo').fill('Todo el envío llegó equivocado');
  await hoja.getByTestId('inv-oc-recibir-confirmar').click();
  await alm.page.getByText(`${folio}: recepción registrada (sin entrada de material)`).first().waitFor();
  await alm.page.getByTestId('inv-oc-diferencias').waitFor();
  assert.equal(await alm.page.getByTestId('inv-oc-diferencia').count(), 1);
  assert.equal((await q('SELECT status FROM inventory_purchase_orders WHERE id=$1', [id]))[0].status, 'enviada', 'nada entró: la OC sigue enviada');
  // Con la recepción registrada ya no se cancela: se cierra con motivo.
  await alm.page.getByTestId('inv-oc-cancelar').waitFor({state: 'detached'});
  const cerrar = alm.page.getByTestId('inv-oc-cerrar');
  await cerrar.waitFor();
  assert.ok((await cerrar.innerText()).includes('Cerrar con motivo'));
  await cerrar.click();
  const dlg = alm.page.getByRole('dialog').filter({hasText: `Cerrar ${folio} con motivo`});
  await dlg.waitFor();
  await dlg.locator('textarea').fill('El proveedor no repondrá el envío');
  await dlg.getByRole('button', {name: 'Cerrar OC'}).click();
  await alm.page.getByText(`${folio}: Cerrada con faltante`).first().waitFor();
  const [fin] = await q('SELECT status FROM inventory_purchase_orders WHERE id=$1', [id]);
  assert.equal(fin.status, 'cerrada');
  assert.deepEqual(alm.errores, []);
  await alm.context.close(); await adm.context.close();
});
