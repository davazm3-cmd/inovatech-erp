// Compras con aprobación obligatoria (migración 043; decisión de David del 2026-10-04): recorrido de interfaz con
// inicio de sesión real en Keycloak. Almacén (comprar) crea y edita la OC manual, no la aprueba ni la envía sin aprobación;
// Administración (aprobar) la aprueba desde la interfaz; editar las líneas vence la aprobación; con la aprobación vigente,
// Almacén la envía. Casos denegados por la API con la sesión del navegador y comprobación en la base.
// MODIFICA datos: solo contra una base de PRUEBA, con el arnés aislado:
//   node dev/erp/entorno-prueba.mjs --caso compras --web 3027 --api 3127 -- node --test --test-concurrency=1 tests/erp-compras.e2e.mjs
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {chromium} from 'playwright';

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
let browser;
before(async () => {browser = await chromium.launch();});
after(async () => {await browser?.close(); await db.end();});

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
async function abrirOC(page, folio) {
  await page.reload();
  await page.waitForSelector('[data-testid="aviso-entorno"]', {timeout: 30000});
  await page.getByRole('button', {name: 'Inventarios'}).first().click();
  await page.getByTestId('inv-tab-compras').click();
  await page.getByTestId('inv-compras-ordenes').click();
  await page.getByTestId('inv-oc-item').filter({hasText: folio}).first().click();
}
const oc = async id => (await q(`SELECT status,approval_status,revision::text AS revision,approved_by IS NOT NULL AS aprobada_por,edited_by IS NOT NULL AS editada,
  send_policy FROM inventory_purchase_orders WHERE id=$1`, [id]))[0];

test('compra manual con aprobación obligatoria desde la interfaz: Almacén crea y edita; solo quien aprueba aprueba; editar vence la aprobación; después se envía', async () => {
  const alm = await login('almacen');
  const [prov] = await q('SELECT id FROM inventory_suppliers WHERE active ORDER BY code LIMIT 1');
  const [w] = await q("SELECT id FROM warehouses WHERE code='ALMACEN-PRINCIPAL'");
  const [sku] = await q("SELECT id FROM skus WHERE code='SKU-COLORANTE'");
  const r = await comando(alm.page, '/inventario/compras/ordenes', {supplier_id: prov.id, warehouse_id: w.id, notes: `Compra manual (e2e ${tag})`,
    lines: [{sku_id: sku.id, quantity: '5', unit_cost: '120'}]});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const {purchase_order_id: id, folio} = r.body;
  assert.deepEqual([(await oc(id)).status, (await oc(id)).approval_status], ['borrador', 'pendiente']);

  // Almacén ve la OC pendiente de aprobación, sin botón para aprobar y con el envío bloqueado y su motivo.
  await abrirOC(alm.page, folio);
  await alm.page.getByTestId('inv-oc-aprobacion').filter({hasText: 'Aprobación pendiente'}).waitFor();
  await alm.page.getByTestId('inv-oc-bloqueo-envio').waitFor();
  assert.equal(await alm.page.getByTestId('inv-oc-enviar').isDisabled(), true);
  assert.equal(await alm.page.getByTestId('inv-oc-aprobar').count(), 0);
  // Por la API tampoco: aprobar exige inventario.aprobar_compras y enviar exige la aprobación vigente.
  assert.equal((await comando(alm.page, `/inventario/compras/ordenes/${id}/aprobacion`, {expected_revision: '1', note: 'x'})).status, 403);
  const envio = await comando(alm.page, `/inventario/compras/ordenes/${id}/envio`, {expected_revision: '1'});
  assert.deepEqual([envio.status, envio.body?.code], [409, 'APROBACION_REQUERIDA']);

  // Administración la aprueba desde la interfaz, con comentario.
  const adm = await login('admin-lab');
  await abrirOC(adm.page, folio);
  await adm.page.getByTestId('inv-oc-aprobar').click();
  const dlg = adm.page.getByRole('dialog').filter({hasText: `Aprobar ${folio}`});
  await dlg.locator('textarea').fill(`Proveedor y precio conformes (e2e ${tag})`);
  await dlg.getByRole('button', {name: 'Aprobar OC'}).click();
  await adm.page.getByText(`${folio} aprobada`).first().waitFor();
  assert.deepEqual([(await oc(id)).approval_status, (await oc(id)).aprobada_por], ['aprobada', true]);

  // Almacén edita la cantidad desde la interfaz: la aprobación vence y el envío vuelve a bloquearse.
  await abrirOC(alm.page, folio);
  await alm.page.getByTestId('inv-oc-aprobacion').filter({hasText: 'Aprobada'}).waitFor();
  await alm.page.getByTestId('inv-oc-editar').click();
  const hoja = alm.page.getByRole('dialog').filter({hasText: `Editar ${folio}`});
  await hoja.getByTestId('inv-oc-linea-cantidad-0').fill('8');
  await hoja.getByTestId('inv-oc-crear').click();
  await hoja.waitFor({state: 'hidden'});
  const tras = await oc(id);
  assert.deepEqual([tras.approval_status, tras.editada], ['pendiente', true], 'cambiar las líneas exige aprobar de nuevo');
  await abrirOC(alm.page, folio);
  await alm.page.getByTestId('inv-oc-aprobacion').filter({hasText: 'Aprobación pendiente'}).waitFor();
  assert.equal(await alm.page.getByTestId('inv-oc-enviar').isDisabled(), true);

  // Aprobada otra vez, Almacén la envía desde la interfaz; la base guarda la política aplicada.
  const rev = (await oc(id)).revision;
  assert.equal((await comando(adm.page, `/inventario/compras/ordenes/${id}/aprobacion`, {expected_revision: rev, note: 'Cantidad ajustada conforme (e2e)'})).status, 200);
  await abrirOC(alm.page, folio);
  await alm.page.getByTestId('inv-oc-enviar').click();
  await alm.page.getByText(`${folio} enviada (registro interno)`).first().waitFor();
  const fin = await oc(id);
  assert.equal(fin.status, 'enviada');
  assert.equal(fin.send_policy?.requiere_aprobacion, true);
  assert.deepEqual(alm.errores, []);
  assert.deepEqual(adm.errores, []);
  await alm.context.close();
  await adm.context.close();
});
