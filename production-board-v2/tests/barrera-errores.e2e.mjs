// Barrera de errores (components/layout/BarreraErrores.jsx; David, 2026-11-22). Se sirve la web compilada (`dist/apps/web`) y
// el archivo de una pantalla se sustituye por uno que falla al dibujarse mientras `window.__reparada` no sea verdadero. Casos:
//   a) un módulo del tablero que falla: aviso en español con «Reintentar» dentro del módulo, la barra de módulos sigue
//      funcionando, y «Reintentar» lo vuelve a dibujar cuando ya no falla;
//   b) una página fuera del tablero (la estación) que falla: el mismo aviso a pantalla completa, sin la pantalla de error en
//      inglés de React Router, y «Reintentar» la recupera.
// Requiere `npm run build` antes. Solo con el arnés aislado:
//   node dev/erp/entorno-prueba.mjs --caso barrera --web 3022 --api 3122 -- node --test tests/barrera-errores.e2e.mjs
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {existsSync, readFileSync, statSync} from 'node:fs';
import {extname, join, normalize} from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';
import {abrirModulo} from './_modulos.mjs';

const env = process.env;
if (!/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(env.ERP_DB_NAME || '')) throw new Error('Exige ERP_DB_NAME=innovatech_erp_local_test_<caso>.');
if (!/^302[1-9]$/.test(env.ERP_WEB_PORT ?? '')) throw new Error('Exige ERP_WEB_PORT 3021–3029 (la web del arnés aislado).');
const BASE = `http://127.0.0.1:${env.ERP_WEB_PORT}`;
const OIDC_PORT = String(env.ERP_OIDC_PORT || 58091);
const DIST = fileURLToPath(new URL('../dist/apps/web/', import.meta.url));
const TIPOS = {'.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon',
  '.woff2': 'font/woff2', '.json': 'application/json', '.txt': 'text/plain'};
// Pantalla sustituta: falla al dibujarse hasta que la prueba la «repara»; luego muestra un texto reconocible.
const FALLA = 'export default function PantallaQueFalla() { if (!window.__reparada) throw new Error("Falla de prueba al dibujar · SINTÉTICA"); return "Pantalla reparada · SINTÉTICA"; }';

let browser;
before(async () => {
  if (!existsSync(join(DIST, 'index.html'))) throw new Error('Falta dist/apps/web: ejecute npm run build antes de esta prueba.');
  browser = await chromium.launch();
});
after(async () => {await browser?.close();});

// Contexto con sesión iniciada; los archivos de /assets cuyo nombre empieza por `rompe-` se sirven como la pantalla que falla.
async function abrir(rompe) {
  const context = await browser.newContext({viewport: {width: 1500, height: 950}, locale: 'es-MX'});
  await context.route('**/*', async route => {
    const u = new URL(route.request().url());
    if (u.origin !== BASE || u.pathname.startsWith('/api/') || u.pathname.startsWith('/auth/')) return route.continue();
    if (u.pathname.startsWith('/assets/') && u.pathname.split('/').pop().startsWith(`${rompe}-`))
      return route.fulfill({status: 200, body: FALLA, headers: {'content-type': 'text/javascript'}});
    let archivo = normalize(join(DIST, decodeURIComponent(u.pathname)));
    if (!archivo.startsWith(DIST) || !existsSync(archivo) || statSync(archivo).isDirectory()) archivo = join(DIST, 'index.html');
    return route.fulfill({status: 200, body: readFileSync(archivo), headers: {'content-type': TIPOS[extname(archivo)] ?? 'application/octet-stream'}});
  });
  const page = await context.newPage();
  await page.goto(`${BASE}/`);
  await page.getByRole('button', {name: 'Iniciar sesión'}).click();
  await page.waitForURL(u => new URL(u).port === OIDC_PORT);
  await page.fill('#username', 'admin-lab');
  await page.fill('#password', 'Sintetico-local-123!');
  await page.click('#kc-login');
  await page.waitForURL(u => u.toString().startsWith(BASE));
  await page.goto(`${BASE}/`);
  const nav = page.locator('nav[aria-label="Módulos principales"]');
  await nav.getByRole('button').first().waitFor({timeout: 30000});
  return {context, page, modulo: name => abrirModulo(page, name)};
}
const barrera = page => page.getByTestId('barrera-error');
const sinPantallaInglesa = async page => assert.equal(await page.getByText('Unexpected Application Error').count(), 0, 'sin la pantalla de error de React Router');

test('a) un módulo que falla al dibujarse: aviso con «Reintentar» dentro del módulo y la barra sigue funcionando', {timeout: 300000}, async () => {
  const {context, page, modulo} = await abrir('LogisticaPage');
  try {
    await modulo('Logística').click();
    await barrera(page).waitFor({timeout: 30000});
    assert.match(await barrera(page).innerText(), /No se pudo mostrar Logística[\s\S]*El resto del portal sigue funcionando/);
    await sinPantallaInglesa(page);
    assert.equal(await page.locator('#contenido [data-testid="barrera-error"]').count(), 1, 'el aviso queda dentro del módulo');
    // La barra de módulos sigue: otro módulo abre normal y la barrera se olvida al cambiar de módulo.
    await modulo('Finanzas').click();
    await page.locator('#contenido [role="tab"]').filter({hasText: 'Resumen y tendencia'}).waitFor({timeout: 30000});
    assert.equal(await barrera(page).count(), 0);
    // De vuelta en Logística sigue fallando; «Reintentar» con el fallo ya resuelto la dibuja.
    await modulo('Logística').click();
    await barrera(page).waitFor({timeout: 30000});
    await page.getByTestId('barrera-reintentar').click();
    await barrera(page).waitFor({timeout: 10000});
    await page.evaluate(() => {window.__reparada = true;});
    await page.getByTestId('barrera-reintentar').click();
    await page.locator('#contenido').getByText('Pantalla reparada · SINTÉTICA').waitFor({timeout: 10000});
    assert.equal(await barrera(page).count(), 0);
  } finally {await context.close();}
});

test('b) una página fuera del tablero que falla: el mismo aviso a pantalla completa y «Reintentar» la recupera', {timeout: 300000}, async () => {
  const {context, page} = await abrir('EstacionPage');
  try {
    await page.goto(`${BASE}/estacion`);
    await barrera(page).waitFor({timeout: 30000});
    assert.match(await barrera(page).innerText(), /No se pudo mostrar esta pantalla[\s\S]*Reintentar/);
    await sinPantallaInglesa(page);
    await page.evaluate(() => {window.__reparada = true;});
    await page.getByTestId('barrera-reintentar').click();
    await page.getByText('Pantalla reparada · SINTÉTICA').waitFor({timeout: 10000});
    assert.equal(await barrera(page).count(), 0);
  } finally {await context.close();}
});
