// Bloque 2 de la fase 17 (decisiones de David del 2026-10-04): recorrido de interfaz con inicio de sesión real en Keycloak.
//  · D9: Coordinación (Producción) publica una versión nueva de una receta desde Producción → Rutas de producción → Recetas; el
//    recuadro avisa que las recetas reales las da el laboratorio; Almacén la consulta sin poder editar.
//  · D7: la línea del disco se captura por rendimiento (coronas por disco) y la receta muestra la fracción por pieza.
//  · D8: en Unidades y rendimiento, el técnico registra el remanente reutilizable estimado de una unidad abierta.
// Cada paso se comprueba en la base.
// MODIFICA datos: solo contra una base de PRUEBA, con el arnés aislado:
//   node dev/erp/entorno-prueba.mjs --caso recetas --web 3027 --api 3127 -- node --test --test-concurrency=1 tests/erp-recetas.e2e.mjs
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import {chromium} from 'playwright';

import {abrirVistaProduccion} from './_produccion.mjs';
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
async function aRecetas(page) {
  await abrirModulo(page, 'Producción');
  await abrirVistaProduccion(page, 'rutas');
  await page.getByRole('tab', {name: 'Recetas', exact: true}).click();
  await page.getByTestId('aviso-datos-recetas').waitFor();
}
const VARIANTE = 'Corona de zirconio · EJEMPLO';

test('Bloque 2 en pantalla: Producción publica una receta con el rendimiento del disco; Almacén la consulta; el técnico registra el remanente de una unidad abierta', async () => {
  // 1. D9 y D7: Coordinación captura el disco por rendimiento (16 coronas por disco) y publica la versión 2.
  let s = await login('coordinador');
  await aRecetas(s.page);
  assert.match(await s.page.getByTestId('aviso-datos-recetas').innerText(), /Las recetas reales .* las da el laboratorio/);
  await s.page.getByTestId('receta-fila').filter({hasText: VARIANTE}).click();
  await s.page.getByTestId('receta-lineas').getByText('SKU-ZIR-DISCO').waitFor();
  const editor = s.page.getByTestId('receta-editor');
  const disco = editor.getByTestId('receta-linea-editor').first();
  await disco.getByRole('combobox', {name: 'Tipo de cantidad'}).click();
  await s.page.getByRole('option', {name: 'Rendimiento (piezas por unidad)'}).click();
  await disco.getByLabel('Valor').fill('16');
  await editor.getByLabel('Motivo del cambio').fill('Rendimiento del disco por corona (recorrido)');
  await editor.getByTestId('receta-publicar').click();
  await s.page.waitForSelector('text=/Receta publicada: versión 2/', {timeout: 15000});
  await s.page.getByTestId('receta-lineas').getByText('16 piezas por disco').waitFor();
  const [v] = await q(`SELECT v.source,l.quantity::text AS q,l.yield_pieces::text AS y FROM recipe_versions v JOIN recipe_lines l USING (laboratory_id,catalog_item_id,catalog_item_version,recipe_version)
    JOIN catalog_item_versions cv ON (cv.laboratory_id,cv.item_id,cv.version)=(v.laboratory_id,v.catalog_item_id,v.catalog_item_version) JOIN skus s ON s.id=l.sku_id
    WHERE cv.display_name=$1 AND v.recipe_version=2 AND s.code='SKU-ZIR-DISCO'`, [VARIANTE]);
  assert.deepEqual([v?.source, v?.q, v?.y], ['laboratorio', '0.0625', '16.0000']);
  assert.deepEqual(s.errores, []);
  await s.context.close();

  // 2. Almacén consulta la receta sin poder editarla.
  s = await login('almacen');
  await aRecetas(s.page);
  await s.page.getByTestId('receta-fila').filter({hasText: VARIANTE}).click();
  await s.page.getByText('Solo consulta: mantener recetas requiere el permiso «Mantener recetas» de Producción.').waitFor();
  assert.equal(await s.page.getByTestId('receta-editor').count(), 0);
  // 3. D8: Almacén abre un disco (unidad abierta) y el técnico registra su remanente reutilizable estimado.
  const [lote] = await q(`SELECT b.lot_id FROM stock_balances b JOIN stock_lots l ON l.id=b.lot_id JOIN skus k ON k.id=b.sku_id JOIN warehouses w ON w.id=b.warehouse_id
    WHERE k.code='SKU-ZIR-DISCO' AND w.code='ALMACEN-PRINCIPAL' AND b.on_hand>=1 AND l.expires_at>current_date
      AND NOT EXISTS(SELECT 1 FROM inventory_lot_holds h WHERE h.lot_id=b.lot_id AND h.released_at IS NULL) ORDER BY l.expires_at LIMIT 1`);
  const [w] = await q("SELECT (SELECT id FROM warehouses WHERE code='ALMACEN-PRINCIPAL') AS p,(SELECT id FROM warehouses WHERE code='PRODUCCION') AS d");
  const ua = await comando(s.page, '/inventario/unidades-abiertas', {lot_id: lote.lot_id, from_warehouse_id: w.p, to_warehouse_id: w.d, machine: null, note: 'Recorrido D8'});
  assert.equal(ua.status, 201, JSON.stringify(ua.body));
  await s.context.close();
  s = await login('tecnico');
  await abrirModulo(s.page, 'Inventarios');
  await abrirVistaInventarios(s.page, 'unidades');
  const fila = s.page.locator('tr').filter({hasText: ua.body.folio});
  await fila.getByTestId('inv-ua-remanente').click();
  await s.page.getByTestId('inv-ua-remanente-piezas').fill('3');
  await s.page.getByTestId('inv-ua-remanente-enviar').click();
  await s.page.waitForSelector(`text=${ua.body.folio}: remanente reutilizable de 3`, {timeout: 15000});
  await fila.getByTestId('inv-ua-aprovechable').getByText(/3 pza/).waitFor();
  assert.match(await fila.getByTestId('inv-ua-aprovechable').innerText(), /3 pza\s*\(estimación\)/);
  const [r] = await q('SELECT reusable_pieces::text AS p,reusable_basis AS b,status FROM inventory_open_units WHERE id=$1', [ua.body.open_unit_id]);
  assert.deepEqual([r.p, r.b, r.status], ['3.0000', 'estimacion', 'abierta']);
  assert.deepEqual(s.errores, []);
  await s.context.close();
});
