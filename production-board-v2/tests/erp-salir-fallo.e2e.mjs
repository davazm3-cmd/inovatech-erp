// Salir (DV-1130-02, ronda 1): si POST /auth/salir falla, la sesión sigue viva y la pantalla avisa; no se da por cerrada.
// El transporte se intercepta (500); la sesión es la real del arnés aislado. No escribe datos.
//   node --env-file-if-exists=.env dev/erp/entorno-prueba.mjs --caso sal1 --web 3026 --api 3126 -- node --test --test-concurrency=1 tests/erp-salir-fallo.e2e.mjs
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';

const env = process.env;
if (!/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(env.ERP_DB_NAME || '')) throw new Error('Exige el arnés aislado (ERP_DB_NAME=innovatech_erp_local_test_<caso>).');
if (!/^302[1-9]$/.test(env.ERP_WEB_PORT ?? '')) throw new Error('Exige ERP_WEB_PORT 3021–3029 (arnés aislado).');
const BASE = `http://127.0.0.1:${env.ERP_WEB_PORT}`;
const OIDC_PORT = String(env.ERP_OIDC_PORT || 58091);
let browser;
before(async () => { browser = await chromium.launch(); });
after(async () => { await browser?.close(); });

async function login(usuario) {
  const context = await browser.newContext({viewport: {width: 1500, height: 950}, locale: 'es-MX'});
  const page = await context.newPage();
  await page.goto(`${BASE}/`);
  await page.getByRole('button', {name: 'Iniciar sesión'}).click();
  await page.waitForURL(u => new URL(u).port === OIDC_PORT);
  await page.fill('#username', usuario);
  await page.fill('#password', 'Sintetico-local-123!');
  await page.click('#kc-login');
  await page.waitForURL(u => u.toString().startsWith(BASE));
  await page.waitForSelector('[data-testid="aviso-entorno"]', {timeout: 30000});
  return {context, page};
}
const estadoSesion = page => page.evaluate(async () => (await fetch('/api/v1/session')).status);

test('menú Cuenta: con el POST de salir en 500 la sesión sigue y aparece el aviso', async () => {
  const {context, page} = await login('almacen');
  let posts = 0;
  await page.route('**/auth/salir', route => { if (route.request().method() === 'POST') { posts++; return route.fulfill({status: 500, contentType: 'application/json', body: '{}'}); } return route.continue(); });
  await page.getByRole('button', {name: 'Cuenta'}).click();
  await page.getByRole('menuitem', {name: 'Cerrar sesión'}).click();
  await page.getByText('No se pudo cerrar la sesión. Intenta de nuevo.').first().waitFor();
  assert.equal(posts, 1);
  assert.ok(new URL(page.url()).href.startsWith(BASE), 'no navegó al proveedor');
  assert.equal(await estadoSesion(page), 200, 'la sesión sigue viva');
  await context.close();
});

test('Recepción local: con el POST de salir en 500 muestra el aviso y conserva la sesión', async () => {
  const {context, page} = await login('almacen');
  await page.route('**/auth/salir', route => route.request().method() === 'POST' ? route.fulfill({status: 500, contentType: 'application/json', body: '{}'}) : route.continue());
  await page.goto(`${BASE}/inventario/recepcion`);
  await page.getByRole('button', {name: 'Cerrar sesión'}).click();
  await page.getByRole('alert').filter({hasText: 'No se pudo cerrar la sesión'}).waitFor();
  assert.equal(await estadoSesion(page), 200);
  await context.close();
});
