// D15, segunda parte (decisión de David del 2026-10-04; migración 051): recorrido de interfaz con inicio de sesión real en
// Keycloak. Almacén corrige una recepción contra OC desde el detalle de la OC (la OC vuelve a parcial) y un consumo desde
// «Surtido y consumo» (lo corregido vuelve a la custodia del trabajo). Cada paso se comprueba en la base. Deja capturas en
// $ERP_CAPTURAS si se indica.
// MODIFICA datos: solo contra una base de PRUEBA, con el arnés aislado:
//   node dev/erp/entorno-prueba.mjs --caso d15web --web 3027 --api 3127 -- node --test --test-concurrency=1 tests/erp-correcciones-d15.e2e.mjs
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import {chromium} from 'playwright';

import {abrirModulo, abrirVistaInventarios} from './_modulos.mjs';
import {darPagosYCostos, quitarPagosYCostos} from './_pagos-costos.mjs';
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
const CAPTURAS = env.ERP_CAPTURAS || null;
const db = new pg.Pool({host: '127.0.0.1', port: Number(env.ERP_DB_PORT || 55441), database: DB, user: 'innovatech_owner', password: 'innovatech_local_owner', max: 2});
const q = async (sql, params = []) => (await db.query(sql, params)).rows;
const sufijo = Date.now().toString(36).slice(-5).toUpperCase();
let browser;
// Recepción ya no trae «Pagos y costos» de fábrica (David, 2026-12-08): esta prueba se lo da como lo haría el administrador.
before(async () => { await darPagosYCostos(db);browser = await chromium.launch();});
after(async () => { await quitarPagosYCostos(db);await browser?.close(); await db.end();});

async function login(usuario) {
  const context = await browser.newContext({viewport: {width: 1500, height: 950}, locale: 'es-MX'});
  const page = await context.newPage();
  const errores = [];
  page.on('pageerror', e => errores.push(String(e)));
  await page.goto(`${BASE}/`);
  await page.getByRole('button', {name: 'Iniciar sesión'}).click();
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
// Espera a que terminen las animaciones de los diálogos antes de capturar.
const captura = async (page, nombre) => {if (CAPTURAS) {await page.waitForTimeout(600); await page.screenshot({path: `${CAPTURAS}/${nombre}.png`});}};

test('D15 en pantalla: recepción contra OC corregida desde el detalle de la OC, y consumo corregido desde «Surtido y consumo»', async () => {
  const [prv] = await q("SELECT id FROM inventory_suppliers WHERE active ORDER BY code LIMIT 1");
  const [sku] = await q("SELECT id FROM skus WHERE code='SKU-TORNILLO'");
  const [principal] = await q("SELECT id FROM warehouses WHERE code='ALMACEN-PRINCIPAL'");
  const [fecha] = (await q("SELECT ((clock_timestamp() AT TIME ZONE 'America/Mexico_City')::date+400)::text AS d")).map(x => x.d);

  // 1. Una OC propia (Almacén la crea sin precio y la envía, Recepción —«Pagos y costos» en la semilla de desarrollo— captura el precio,
  // AUD-03, y Administración la aprueba) y su recepción de 10 tornillos, capturada de más.
  const adm = await login('admin-lab');
  const rec = await login('recepcion');
  let s = await login('almacen');
  let r = await comando(s.page, '/inventario/compras/ordenes', {supplier_id: prv.id, warehouse_id: principal.id, lines: [{sku_id: sku.id, quantity: '10'}]});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const oc = r.body;
  r = await comando(rec.page, `/inventario/compras/ordenes/${oc.purchase_order_id}/precios`, {expected_revision: oc.revision, lines: [{line: 1, unit_cost: '92'}]});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  await rec.context.close();
  r = await comando(adm.page, `/inventario/compras/ordenes/${oc.purchase_order_id}/aprobacion`, {expected_revision: r.body.revision, note: 'Aprobada (prueba D15)'});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await comando(s.page, `/inventario/compras/ordenes/${oc.purchase_order_id}/envio`, {expected_revision: r.body.revision});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await comando(s.page, `/inventario/compras/ordenes/${oc.purchase_order_id}/recepcion`, {expected_revision: r.body.revision,
    lines: [{line: 1, new_lot: {code: `TP-${sufijo}`, expires_at: fecha}, quantity: '10'}]});
  assert.deepEqual([r.status, r.body.status], [201, 'recibida'], JSON.stringify(r.body));
  await adm.context.close();

  // 2. Detalle de la OC → Recepciones → «Corregir»: llegaron 6, no 10.
  await abrirModulo(s.page, 'Inventarios');
  await abrirVistaInventarios(s.page, 'compras');
  await s.page.getByTestId('inv-compras-ordenes').click();
  await s.page.getByTestId('inv-oc-item').filter({hasText: oc.folio}).click();
  const lineaRec = s.page.getByTestId('inv-oc-recepcion-linea').filter({hasText: `TP-${sufijo}`});
  await lineaRec.waitFor();
  await lineaRec.getByTestId('inv-oc-recepcion-corregir').click();
  const dlg = s.page.getByTestId('inv-corregir');
  await dlg.getByTestId('inv-corregir-oc').waitFor();
  assert.match(await dlg.getByTestId('inv-corregir-oc').innerText(), new RegExp(`${oc.folio}[\\s\\S]*línea 1: pedido 10[\\s\\S]*recibido 10`));
  assert.match(await dlg.innerText(), /vuelve a quedar pendiente en su línea de la OC/);
  await s.page.getByTestId('inv-corregir-cantidad').fill('4');
  await s.page.getByPlaceholder('Qué se capturó mal y qué es lo correcto…').fill('Llegaron 6 tornillos; se capturaron 10 (prueba D15)');
  await captura(s.page, '01-corregir-recepcion-oc');
  await s.page.getByTestId('inv-corregir-enviar').click();
  await s.page.waitForSelector(`text=/COR-\\d{5}: Recepción contra OC corregida en 4.*${oc.folio} queda parcial/`, {timeout: 15000});
  const [po] = await q('SELECT o.status,l.received_qty::text AS r FROM inventory_purchase_orders o JOIN inventory_purchase_order_lines l ON l.purchase_order_id=o.id WHERE o.id=$1',
    [oc.purchase_order_id]);
  assert.deepEqual([po.status, po.r], ['parcial', '6.0000']);
  await s.page.getByText(/corregido 4, queda 6/).waitFor();
  await captura(s.page, '02-oc-parcial-con-correccion');

  // 3. Consumo desde la custodia (UP-9 de la semilla tiene resina entregada sin consumir): se registran 3 y se corrige 1.
  const [up] = await q(`SELECT pu.id,pu.code,k.lot_id,k.delivery_movement_id,k.assigned::text AS a FROM inventory_delivery_custody k
    JOIN production_units pu ON pu.work_id=k.work_id JOIN skus s ON s.id=k.sku_id WHERE pu.status='en_flujo' AND s.code='SKU-RESINA' AND k.assigned>=3
    ORDER BY pu.code LIMIT 1`);
  assert.ok(up, 'la semilla tiene resina asignada a una UP en flujo');
  r = await comando(s.page, '/inventario/consumos', {unit_id: up.id, warehouse_id: null, lines: [{lot_id: up.lot_id, quantity: '3'}]});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const con = r.body.lines[0];
  await abrirVistaInventarios(s.page, 'surtido');
  await s.page.getByPlaceholder('Buscar orden, artículo o lote…').fill(up.code);
  const fila = s.page.getByTestId('inv-sc-fila').filter({hasText: '3'}).filter({has: s.page.getByTestId('inv-sc-corregir')}).first();
  await fila.waitFor();
  await fila.getByTestId('inv-sc-corregir').click();
  const dc = s.page.getByTestId('inv-corregir-consumo');
  await dc.getByTestId('inv-corregir-consumo-destino').waitFor();
  assert.match(await dc.getByTestId('inv-corregir-consumo-destino').innerText(), /Vuelve a la custodia del trabajo/);
  assert.match(await dc.innerText(), new RegExp(`${con.folio}[\\s\\S]*Capturado 3`));
  await s.page.getByTestId('inv-corregir-consumo-cantidad').fill('1');
  await dc.getByPlaceholder('Qué se capturó mal y qué es lo correcto…').fill('Se usaron 2 g; se capturaron 3 (prueba D15)');
  await captura(s.page, '03-corregir-consumo');
  await s.page.getByTestId('inv-corregir-consumo-enviar').click();
  await s.page.waitForSelector(`text=/COR-\\d{5}: ${con.folio} corregido en 1.*a la custodia del trabajo/`, {timeout: 15000});
  const [k] = await q('SELECT assigned::text AS a,consumed::text AS c FROM inventory_delivery_custody WHERE delivery_movement_id=$1', [up.delivery_movement_id]);
  const [a0] = await q('SELECT ($1::numeric-2)::numeric(14,4)::text AS a', [up.a]);
  assert.deepEqual(k.a, a0.a, 'quedan asignados los de antes menos los 2 que sí se usaron');
  await s.page.getByTestId('inv-sc-corregido').first().waitFor();
  await s.page.getByTestId('inv-sc-fila').filter({hasText: 'Consumo corregido'}).first().waitFor();
  await captura(s.page, '04-surtido-consumo-con-correccion');
  assert.deepEqual(s.errores, []);
  await s.context.close();
});
