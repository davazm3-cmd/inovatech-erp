// Acceso a la cuarentena de eventos (/inventario/cuarentena):
//  1. «Iniciar sesión» desde la pantalla de cuarentena regresa a ella (antes terminaba en /alta-local).
//  2. El módulo Inventarios ofrece la entrada «Cuarentena de eventos» solo a quien resuelve (inventario.resolver); antes
//     solo se llegaba desde la página antigua /ordenes.
// Solo lee; exige la base y la web del arnés aislado:
//   node dev/erp/entorno-prueba.mjs --caso cuar_acceso --web 3026 --api 3126 -- node --test tests/erp-cuarentena-acceso.e2e.mjs
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';

import {abrirModulo} from './_modulos.mjs';
const env = process.env;
if (!/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(env.ERP_DB_NAME || '')) {
  throw new Error('Exige ERP_DB_NAME=innovatech_erp_local_test_<caso> (nunca la base de trabajo).');
}
if (!/^302[1-9]$/.test(env.ERP_WEB_PORT ?? '')) {
  throw new Error('Exige ERP_WEB_PORT 3021–3029 (la web del arnés aislado).');
}
const BASE = `http://127.0.0.1:${env.ERP_WEB_PORT}`;
const OIDC_PORT = String(env.ERP_OIDC_PORT || 58091);
let browser;
before(async () => {browser = await chromium.launch();});
after(async () => {await browser?.close();});

async function credenciales(page, usuario) {
  await page.waitForURL(u => new URL(u).port === OIDC_PORT);
  await page.fill('#username', usuario);
  await page.fill('#password', 'Sintetico-local-123!');
  await page.click('#kc-login');
  await page.waitForURL(u => u.toString().startsWith(BASE));
}

test('«Iniciar sesión» desde la cuarentena regresa a la cuarentena', async () => {
  const context = await browser.newContext({locale: 'es-MX'});
  const page = await context.newPage();
  await page.goto(`${BASE}/inventario/cuarentena`);
  await page.getByRole('link', {name: 'Iniciar sesión'}).click();
  await credenciales(page, 'almacen');
  assert.equal(new URL(page.url()).pathname, '/inventario/cuarentena');
  await context.close();
});

test('Inventarios ofrece «Cuarentena de eventos» a quien resuelve y no a quien solo consulta', async () => {
  for (const [usuario, ve] of [['almacen', true], ['tecnico', false]]) {
    const context = await browser.newContext({viewport: {width: 1500, height: 950}, locale: 'es-MX'});
    const page = await context.newPage();
    await page.goto(`${BASE}/`);
    await page.getByRole('button', {name: 'Iniciar sesión'}).click();
    await credenciales(page, usuario);
    await page.waitForSelector('[data-testid="aviso-entorno"]', {timeout: 30000});
    await abrirModulo(page, 'Inventarios');
    await page.getByTestId('barra-pestanas-inventarios').waitFor();
    const enlace = page.getByTestId('inv-cuarentena-eventos');
    assert.equal(await enlace.count(), ve ? 1 : 0, usuario);
    if (ve) {
      // El acceso vive al final del menú «Más» de la barra.
      await page.getByTestId('inventarios-mas').click();
      await enlace.click();
      await page.waitForURL(u => new URL(u).pathname === '/inventario/cuarentena');
    }
    await context.close();
  }
});
