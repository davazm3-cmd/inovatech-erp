// El portal sobre un laboratorio RECIÉN INSTALADO (npm run instalar: sin catálogo, clientes, ajustes ni datos de ejemplo),
// como lo verá el laboratorio real el primer día. El primer administrador entra con su cuenta del proveedor OIDC, ve los 9
// roles propuestos y recorre todos los módulos y sus pestañas sin errores de página ni de la API. La única respuesta de
// error admitida es 409 CONFIGURACION_PENDIENTE, que la pantalla informa (falta un ajuste que solo da el laboratorio).
// Solo con el arnés en modo instalación:
//   node dev/erp/entorno-prueba.mjs --caso instalacion --web 3022 --api 3122 --instalar -- node --test tests/instalacion.e2e.mjs
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import {chromium} from 'playwright';

const env = process.env;
const DB = env.ERP_DB_NAME || '';
if (!/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(DB)) throw new Error('Exige ERP_DB_NAME=innovatech_erp_local_test_<caso> (nunca la base de trabajo).');
if (!/^302[1-9]$/.test(env.ERP_WEB_PORT ?? '')) throw new Error('Exige ERP_WEB_PORT 3021–3029 (la web del arnés aislado).');
const BASE = `http://127.0.0.1:${env.ERP_WEB_PORT}`;
const OIDC_PORT = String(env.ERP_OIDC_PORT || 58091);
const db = new pg.Pool({host: '127.0.0.1', port: Number(env.ERP_DB_PORT || 55441), database: DB, user: 'innovatech_owner', password: 'innovatech_local_owner', max: 2});
const q = async (sql, params = []) => (await db.query(sql, params)).rows;
const PESTANAS = '[role="tab"], [data-tab], [data-testid^="inv-tab-"], nav[aria-label="Categorías de configuración"] button';
let browser;
before(async () => {
  const [{usuarios, catalogo}] = await q('SELECT (SELECT count(*) FROM users)::int AS usuarios,(SELECT count(*) FROM catalog_items)::int AS catalogo');
  if (usuarios !== 1 || catalogo !== 0) throw new Error('Esta suite exige un laboratorio recién instalado: arnés con --instalar.');
  browser = await chromium.launch();
});
after(async () => {await browser?.close(); await db.end();});

test('primer administrador: entra, ve los roles propuestos y recorre todo el portal sin errores', {timeout: 600000}, async () => {
  const context = await browser.newContext({viewport: {width: 1500, height: 950}, locale: 'es-MX'});
  const page = await context.newPage();
  const problemas = [], pendientes = [];
  let lugar = 'inicio de sesión';
  page.on('pageerror', e => problemas.push(`${lugar} · ${e.message}`));
  page.on('response', r => {
    const u = new URL(r.url());
    if (!u.pathname.startsWith('/api/v1/') || r.status() < 400) return;
    if (r.status() === 401 && u.pathname === '/api/v1/session' && lugar === 'inicio de sesión') return;
    const donde = lugar;
    pendientes.push(r.json().catch(() => ({})).then(b => {
      if (r.status() !== 409 || b.code !== 'CONFIGURACION_PENDIENTE') problemas.push(`${donde} · ${r.status()} ${u.pathname} ${b.code ?? ''}`);
    }));
  });

  await page.goto(`${BASE}/`);
  await page.getByTestId('aviso-entorno-inicio').waitFor();
  await page.getByRole('button', {name: 'Iniciar sesión'}).click();
  await page.waitForURL(u => new URL(u).port === OIDC_PORT);
  await page.fill('#username', 'admin-lab');
  await page.fill('#password', 'Sintetico-local-123!');
  await page.click('#kc-login');
  await page.waitForURL(u => u.toString().startsWith(BASE));
  await page.getByTestId('aviso-entorno').waitFor({timeout: 30000});
  const sesion = await page.evaluate(() => fetch('/api/v1/session').then(r => r.json()));
  assert.equal(sesion.display_name, 'Administración de prueba');
  assert.deepEqual(sesion.roles, ['Administración del laboratorio']);
  assert.equal(sesion.environment, 'desarrollo');
  const roles = await page.evaluate(() => fetch('/api/v1/configuracion/roles').then(r => r.json()));
  assert.equal(roles.items.length, 10);
  assert.equal(roles.items.filter(r => r.label.endsWith(' · propuesta')).length, 9, 'los 9 roles propuestos, rotulados');

  const nav = page.locator('nav[aria-label="Módulos principales"]');
  await nav.getByRole('button').first().waitFor({timeout: 20000});
  const modulos = (await nav.getByRole('button').allInnerTexts()).map(t => t.trim()).filter(Boolean);
  assert.equal(modulos.length, 9, `los 9 módulos: ${modulos.join(', ')}`);
  let recorridas = 0;
  for (const modulo of modulos) {
    lugar = modulo;
    await nav.getByRole('button', {name: modulo, exact: true}).click();
    await page.waitForTimeout(1200);
    const tabs = page.locator(PESTANAS);
    const n = await tabs.count();
    for (let i = 0; i < n; i++) {
      const nombre = (await tabs.nth(i).innerText()).replace(/\s+/g, ' ').trim();
      lugar = `${modulo} › ${nombre}`;
      await tabs.nth(i).click();
      await page.waitForTimeout(700);
      assert.equal(await nav.count(), 1, `${lugar}: el tablero sigue en pie`);
      recorridas += 1;
    }
  }
  await Promise.all(pendientes);
  assert.ok(recorridas > 50, `pestañas recorridas: ${recorridas}`);
  assert.deepEqual(problemas, []);
  // Producción › Capacidad sin estaciones: explica qué configurar en lugar de caerse.
  await nav.getByRole('button', {name: 'Producción', exact: true}).click();
  await page.locator('[data-tab="capacidad"], [role="tab"]').filter({hasText: 'Capacidad'}).first().click();
  await page.getByTestId('capacidad-sin-estaciones').waitFor();
  await context.close();
});
