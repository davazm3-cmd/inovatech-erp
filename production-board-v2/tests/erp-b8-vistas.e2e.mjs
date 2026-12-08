// B8 (David, 2026-12-05) en pantalla, hallazgo M-4 del revisor de la Fase 4: sin categorías no hay filtro ni columna de
// Categoría en el catálogo de Inventarios; el contador de Cuentas por cobrar dice «N cargos de M clientes» con las cifras de lo
// que se ve; Envíos sin trabajos listos ni envíos muestra un solo mensaje. («Nuevo plan» solo en Planes lo cubre
// erp-equipos-vistas; la paginación abajo, erp-paginacion-produccion; la barra del ERP en la Captura con cambios sin guardar,
// erp-navegacion-etapa6.)
// Los estados vacíos no existen con los datos de ejemplo (siempre hay categorías y trabajos): para verlos, la respuesta REAL del
// servidor se recibe y solo se vacía la lista que decide el estado; el resto de la respuesta queda igual. Solo lee: no escribe datos.
//   node --env-file-if-exists=.env dev/erp/entorno-prueba.mjs --caso b8v --web 3028 --api 3128 -- node --test --test-concurrency=1 tests/erp-b8-vistas.e2e.mjs
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {abrirVistaInventarios} from './_modulos.mjs';

const env = process.env;
if (!/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(env.ERP_DB_NAME || '')) throw new Error('Exige el arnés aislado (ERP_DB_NAME=innovatech_erp_local_test_<caso>).');
if (!/^302[1-9]$/.test(env.ERP_WEB_PORT ?? '')) throw new Error('Exige ERP_WEB_PORT 3021–3029 (arnés aislado).');
const BASE = `http://127.0.0.1:${env.ERP_WEB_PORT}`;
const OIDC_PORT = String(env.ERP_OIDC_PORT || 58091);
let browser;
before(async () => { browser = await chromium.launch(); });
after(async () => { await browser?.close(); });

async function login() {
  const context = await browser.newContext({viewport: {width: 1444, height: 900}, locale: 'es-MX'});
  const page = await context.newPage();
  const errores = [];
  page.on('pageerror', e => errores.push(String(e)));
  await page.goto(`${BASE}/`);
  await page.getByRole('button', {name: 'Iniciar sesión'}).click();
  await page.waitForURL(u => new URL(u).port === OIDC_PORT);
  await page.fill('#username', 'admin-lab');
  await page.fill('#password', 'Sintetico-local-123!');
  await page.click('#kc-login');
  await page.waitForURL(u => u.toString().startsWith(BASE));
  await page.waitForSelector('[data-testid="aviso-entorno"]', {timeout: 30000});
  return {context, page, errores};
}
// Recibe la respuesta real y cambia solo las listas indicadas.
const vaciar = (page, patron, campos) => page.route(patron, async route => {
  const r = await route.fetch();
  const json = await r.json();
  for (const c of campos) json[c] = [];
  await route.fulfill({response: r, json});
});

test('Inventarios › Catálogo: con categorías hay filtro; sin categorías no hay filtro ni columna «Categoría»', async () => {
  const {context, page, errores} = await login();
  await page.goto(`${BASE}/?modulo=inventarios&pestana=existencias`);
  await abrirVistaInventarios(page, 'catalogo');
  const filtro = page.getByRole('combobox', {name: 'Filtrar por categoría'});
  await filtro.waitFor();
  await vaciar(page, '**/api/v1/inventario/catalogos', ['categorias']);
  await page.goto(`${BASE}/?modulo=inventarios&pestana=existencias`);
  await abrirVistaInventarios(page, 'catalogo');
  await page.getByPlaceholder('Buscar código, artículo o presentación…').waitFor();
  await page.waitForLoadState('networkidle');
  assert.equal(await filtro.count(), 0, 'sin filtro de categoría');
  assert.equal(await page.getByRole('columnheader', {name: 'Categoría', exact: true}).count(), 0, 'sin columna de categoría');
  assert.deepEqual(errores, []);
  await context.close();
});

test('Finanzas › Cuentas por cobrar: el contador dice «N cargos de M clientes» con las cifras de la lista', async () => {
  const {context, page, errores} = await login();
  const respuesta = page.waitForResponse(r => new URL(r.url()).pathname === '/api/v1/finanzas/cargos' && r.ok());
  await page.goto(`${BASE}/?modulo=finanzas&pestana=cxc`);
  const {items = []} = await (await respuesta).json();
  const n = items.length, m = new Set(items.map(c => c.customer_id)).size;
  assert.ok(n > 0, 'los datos de ejemplo traen cargos abiertos');
  const esperado = `${n} ${n === 1 ? 'cargo' : 'cargos'} de ${m} ${m === 1 ? 'cliente' : 'clientes'}`;
  await page.getByText(new RegExp(`^${esperado}( \\(los primeros 500\\))?$`)).waitFor();
  assert.deepEqual(errores, []);
  await context.close();
});

test('Logística › Envíos: sin trabajos listos y sin envíos hay un solo mensaje, no dos cajas vacías', async () => {
  const {context, page, errores} = await login();
  await vaciar(page, '**/api/v1/logistica/envios', ['items', 'candidatos']);
  await page.goto(`${BASE}/?modulo=logistica&pestana=envios`);
  await page.getByText('Sin envíos', {exact: true}).waitFor();
  assert.equal(await page.getByText('Sin envíos', {exact: true}).count(), 1);
  assert.equal(await page.getByTestId('candidatos').count(), 0, 'sin la caja de trabajos listos');
  assert.equal(await page.getByText('No hay trabajos listos sin envío.', {exact: true}).count(), 0);
  assert.deepEqual(errores, []);
  await context.close();
});
