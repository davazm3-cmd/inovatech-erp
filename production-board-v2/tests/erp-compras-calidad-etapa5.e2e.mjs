// Etapa 5 de la auditoría del 2026-10-06 en pantalla (decisiones de David del 2026-10-06, migración 074), con inicio de sesión real
// en Keycloak; los datos se preparan con los comandos reales desde la sesión de cada usuario:
//  · AUD-14 (b): la factura de proveedor que excede lo recibido o la OC dice cuánto excede y cuánto se paga sin autorización; quien la
//    registró ve «Autorizar excedente» deshabilitado y otra persona con cuentas por pagar lo autoriza con motivo.
//  · AUD-10: al cancelar la orden, su no conformidad se cierra sola con «Orden cancelada»; Calidad la reabre con motivo.
//  · AUD-16: la ficha del artículo avisa, sin bloquear, cuando una receta vigente declara otro rendimiento.
// Con NAVEGADOR=firefox corre en Firefox (el navegador de David).
// MODIFICA datos: solo contra una base de PRUEBA, con el arnés aislado:
//   node dev/erp/entorno-prueba.mjs --caso q42_nav --web 3026 --api 3126 -- node --test --test-concurrency=1 tests/erp-compras-calidad-etapa5.e2e.mjs
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {chromium, firefox} from 'playwright';

const env = process.env;
const DB = env.ERP_DB_NAME || '';
if (!/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(DB)) {
  throw new Error('Esta suite modifica datos: exige ERP_DB_NAME=innovatech_erp_local_test_<caso> (nunca la base de trabajo).');
}
if (!/^302[1-9]$/.test(env.ERP_WEB_PORT ?? '')) {
  throw new Error('Esta suite escribe datos: exige ERP_WEB_PORT 3021–3029 (la web del arnés aislado). 3020 es la aplicación de trabajo.');
}
const BASE = `http://127.0.0.1:${env.ERP_WEB_PORT}`;
const OIDC_PORT = String(env.ERP_OIDC_PORT || 58091);
const MOTOR = env.NAVEGADOR === 'firefox' ? firefox : chromium;
const db = new pg.Pool({host: '127.0.0.1', port: Number(env.ERP_DB_PORT || 55441), database: DB, user: 'innovatech_owner', password: 'innovatech_local_owner', max: 2});
const q = async (sql, params = []) => (await db.query(sql, params)).rows;
const sufijo = randomUUID().slice(0, 6).toUpperCase();
let browser;
before(async () => {browser = await MOTOR.launch();});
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
// Comandos y lecturas reales desde la sesión del usuario (CSRF de su sesión y clave de idempotencia).
const comando = (page, url, body) => page.evaluate(async ([u, b]) => {
  const s = await fetch('/api/v1/session').then(x => x.json());
  const r = await fetch(`/api/v1${u}`, {method: 'POST', headers: {'Content-Type': 'application/json', 'X-CSRF-Token': s.csrf_token, 'Idempotency-Key': crypto.randomUUID()},
    body: JSON.stringify(b)});
  return {status: r.status, body: await r.json().catch(() => null)};
}, [url, body]);
const leer = (page, url) => page.evaluate(u => fetch(`/api/v1${u}`).then(r => r.json()), url);
const ok = (r, status = 200) => {assert.equal(r.status, status, JSON.stringify(r.body)); return r.body;};

test('AUD-14 (b): la factura que excede lo recibido dice cuánto excede; quien la registró no la autoriza y otra persona la autoriza con motivo', async () => {
  // Compra real: Administración arma la OC, Finanzas («Pagos y costos» en la semilla de esta suite no hace falta: el precio lo
  // captura quien ve costos) captura el precio, Administración aprueba, envía y recibe; Finanzas registra una factura mayor.
  const adm = await login('admin-lab');
  const prv = ok(await comando(adm.page, '/inventario/proveedores', {code: `PRV5-${sufijo}`, name: `Proveedor etapa 5 ${sufijo} · EJEMPLO`}), 201);
  const [{id: sku}] = await q("SELECT id FROM skus WHERE code='SKU-TORNILLO'");
  const [{id: almacen}] = await q("SELECT id FROM warehouses WHERE code='ALMACEN-PRINCIPAL'");
  const oc = ok(await comando(adm.page, '/inventario/compras/ordenes', {supplier_id: prv.supplier_id, warehouse_id: almacen, lines: [{sku_id: sku, quantity: '10'}]}), 201);
  const rec = await login('recepcion');
  let r = ok(await comando(rec.page, `/inventario/compras/ordenes/${oc.purchase_order_id}/precios`, {expected_revision: oc.revision, lines: [{line: 1, unit_cost: '92.5'}]}));
  await rec.context.close();
  r = ok(await comando(adm.page, `/inventario/compras/ordenes/${oc.purchase_order_id}/aprobacion`, {expected_revision: r.revision, note: 'Compra conforme (e2e)'}));
  r = ok(await comando(adm.page, `/inventario/compras/ordenes/${oc.purchase_order_id}/envio`, {expected_revision: r.revision}));
  const [{d: caduca}] = await q("SELECT ((clock_timestamp() AT TIME ZONE 'America/Mexico_City')::date+300)::text AS d");
  ok(await comando(adm.page, `/inventario/compras/ordenes/${oc.purchase_order_id}/recepcion`, {expected_revision: r.revision,
    lines: [{line: 1, new_lot: {code: `L5-${sufijo}`, expires_at: caduca}, quantity: '10'}]}), 201);
  const fin = await login('finanzas');
  const det = await leer(fin.page, `/finanzas/cxp/compras/${oc.purchase_order_id}`);
  const [{hoy}] = await q("SELECT (clock_timestamp() AT TIME ZONE 'America/Mexico_City')::date::text AS hoy");
  const f = ok(await comando(fin.page, '/finanzas/cxp/facturas', {purchase_order_id: oc.purchase_order_id, receipt_ids: det.receipts.map(x => x.id),
    supplier_folio: `E5-${sufijo}`, invoice_date: hoy, amount: '1000.00', expected_supplier_revision: det.supplier_revision}), 201);
  assert.equal(f.excess, '75.00', '1000.00 contra 925.00 recibido');
  const abrirFacturas = async page => {
    await page.reload();
    await page.waitForSelector('[data-testid="aviso-entorno"]', {timeout: 30000});
    await page.getByRole('button', {name: 'Finanzas'}).first().click();
    await page.waitForSelector('[data-testid="fin-facultades"]', {timeout: 15000});
    await page.getByRole('tab', {name: /Compras y CxP/}).first().click();
    await page.getByRole('tab', {name: 'Facturas de proveedor'}).click();
    await page.getByLabel('Buscar facturas de proveedor').fill(f.folio);
  };
  // Quien la registró: ve el excedente y lo que se paga sin autorización, con «Autorizar excedente» deshabilitado.
  await abrirFacturas(fin.page);
  const aviso = fin.page.getByTestId(`cxp-excedente-${f.folio}`);
  await aviso.waitFor({timeout: 15000});
  assert.match(await aviso.innerText(), /Excede \$75\.00: se pagan hasta \$925\.00 sin autorización/);
  assert.equal(await fin.page.getByTestId(`cxp-autorizar-${f.folio}`).isDisabled(), true);
  // Otra persona (Administración, con cuentas por pagar) lo autoriza desde la pantalla con motivo.
  await abrirFacturas(adm.page);
  await adm.page.getByTestId(`cxp-autorizar-${f.folio}`).click();
  await adm.page.fill('#cxp-motivo', 'Flete pactado con el proveedor (e2e)');
  await adm.page.getByRole('button', {name: 'Autorizar excedente'}).last().click();
  await adm.page.getByTestId(`cxp-excedente-autorizado-${f.folio}`).waitFor({timeout: 15000});
  const [z] = await q('SELECT z.reason,u.display_name FROM supplier_invoice_excess_authorizations z JOIN users u ON u.id=z.authorized_by WHERE z.invoice_id=$1', [f.invoice_id]);
  assert.equal(z.reason, 'Flete pactado con el proveedor (e2e)');
  await abrirFacturas(fin.page);
  assert.match(await fin.page.getByTestId(`cxp-excedente-autorizado-${f.folio}`).innerText(), new RegExp(`Excedente autorizado por ${z.display_name}`));
  assert.equal(await fin.page.getByTestId(`cxp-autorizar-${f.folio}`).count(), 0);
  assert.deepEqual([...fin.errores, ...adm.errores], []);
  await fin.context.close(); await adm.context.close();
});

test('AUD-10: la no conformidad de una orden cancelada aparece cerrada con «Orden cancelada» y Calidad la reabre con motivo', async () => {
  const cal = await login('calidad');
  const coord = await login('coordinador');
  // Una unidad en flujo que no está en ningún envío: su orden se puede cancelar (D27).
  const candidatas = await q(`SELECT pu.id,pu.order_id FROM production_units pu JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(pu.laboratory_id,pu.order_id)
    WHERE pu.status='en_flujo' AND oa.cancelled_at IS NULL
      AND NOT EXISTS(SELECT 1 FROM logistics_shipment_units su WHERE su.unit_id=pu.id AND su.removed_at IS NULL) ORDER BY pu.unit_number DESC LIMIT 10`);
  let nc = null;
  for (const u of candidatas) {
    const x = ok(await comando(cal.page, '/calidad/no-conformidades', {unit_id: u.id, severity: 'menor', description: `Margen abierto ${sufijo} (e2e · SINTÉTICO)`}), 201);
    const d = await leer(coord.page, `/tablero/ordenes/${u.order_id}`);
    const c = await comando(coord.page, `/tablero/ordenes/${u.order_id}/cancelacion`, {expected_revision: d.revision, reason: `Cancelada para la prueba ${sufijo} (e2e)`});
    if (c.status === 200) {nc = x; break;}
  }
  assert.ok(nc, 'alguna orden en producción se pudo cancelar');
  await coord.context.close();
  const page = cal.page;
  await page.getByRole('button', {name: 'Producción'}).first().click();
  await page.waitForSelector('section[aria-label^="Estación"]');
  await page.getByRole('button', {name: /^No conformidades/}).first().click();
  await page.getByRole('combobox').filter({hasText: 'Pendientes de resolver'}).click();
  await page.getByRole('option', {name: 'Todos los estados (incluye cerradas)'}).click();
  await page.getByPlaceholder('Buscar por NC, orden, UP o descripción…').fill(nc.nc_code);
  await page.getByTestId(`nc-orden-cancelada-${nc.nc_code}`).waitFor({timeout: 15000});
  await page.getByText('Resolución: Orden cancelada').first().waitFor();
  await page.getByRole('button', {name: `Acciones para ${nc.nc_code}`}).click();
  await page.getByRole('menuitem', {name: 'Reabrir con motivo…'}).click();
  const boton = page.getByRole('button', {name: 'Reabrir no conformidad'});
  assert.equal(await boton.isDisabled(), true, 'sin motivo no se reabre');
  await page.getByLabel('Motivo de la reapertura').fill('El defecto se repite en otra orden del paciente (e2e)');
  await boton.click();
  await page.getByTestId(`nc-reabierta-${nc.nc_code}`).waitFor({timeout: 15000});
  const [x] = await q('SELECT status,resolution,reopen_reason FROM nonconformities WHERE id=$1', [nc.nc_id]);
  assert.deepEqual(x, {status: 'abierta', resolution: null, reopen_reason: 'El defecto se repite en otra orden del paciente (e2e)'});
  assert.deepEqual(cal.errores, []);
  await cal.context.close();
});

test('AUD-16: la ficha del artículo avisa, sin bloquear, que una receta vigente declara otro rendimiento', async () => {
  const PRODUCTO = 'Barra de fijación · EJEMPLO';
  const adm = await login('admin-lab');
  const code = `DISCO-E5-${sufijo}`;
  const art = ok(await comando(adm.page, '/inventario/articulos', {code, name: `Disco etapa 5 ${sufijo} · SINTÉTICO`, unit: 'disco', yield_per_unit: '10', yield_label: 'coronas'}), 201);
  const coord = await login('coordinador');
  const [{id: producto}] = await q(`SELECT ci.id FROM catalog_items ci JOIN catalog_item_versions v ON (v.laboratory_id,v.item_id,v.version)=(ci.laboratory_id,ci.id,ci.current_version)
    WHERE v.display_name=$1`, [PRODUCTO]);
  const receta = await leer(coord.page, `/produccion/recetas/${producto}`);
  const previas = receta.lines.map(l => ({sku_id: l.sku_id, ...(l.yield_pieces ? {yield_pieces: l.yield_pieces} : {quantity: l.quantity}), route_node: l.route_node}));
  ok(await comando(coord.page, `/produccion/recetas/${producto}`, {expected_version: receta.recipe_version, reason: `Rendimiento e2e ${sufijo}`, notes: null,
    lines: [...previas, {sku_id: art.sku_id, yield_pieces: '12', route_node: null}]}), 201);
  try {
    const alm = await login('almacen');
    await alm.page.getByRole('button', {name: 'Inventarios'}).first().click();
    await alm.page.locator('[data-testid^="inv-estado-"]').first().waitFor();
    await alm.page.getByTestId('inv-tab-catalogo').click();
    await alm.page.getByPlaceholder('Buscar código, artículo o presentación…').fill(code);
    await alm.page.getByTestId('inv-art-tarjeta').filter({hasText: code}).first().click();
    const aviso = alm.page.getByTestId('inv-art-rendimiento-difiere');
    await aviso.waitFor({timeout: 15000});
    const texto = await aviso.innerText();
    assert.match(texto, /El rendimiento de la ficha \(10 coronas por disco\) difiere del de una receta vigente/);
    assert.match(texto, new RegExp(`${PRODUCTO}: 12 por disco`));
    assert.deepEqual(alm.errores, []);
    await alm.context.close();
  } finally {
    const vigente = await leer(coord.page, `/produccion/recetas/${producto}`);
    ok(await comando(coord.page, `/produccion/recetas/${producto}`, {expected_version: vigente.recipe_version, reason: `Restaurar la receta (e2e ${sufijo})`, notes: null,
      lines: previas}), 201);
    await coord.context.close(); await adm.context.close();
  }
});
