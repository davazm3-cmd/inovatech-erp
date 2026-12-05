// Etapa 6 de la auditoría técnica del 2026-10-06 sobre un laboratorio RECIÉN INSTALADO (npm run instalar: sin catálogo, clientes,
// ajustes ni datos de ejemplo), como lo verá el laboratorio el primer día:
//  · H-49: el aviso de configuración pendiente nombra los ajustes como Configuración (sin claves técnicas) y el primer administrador
//    llega con su enlace a la categoría donde se capturan;
//  · H-113 (regla de AUD-19): Órdenes sin órdenes dice «Todavía no hay órdenes» con el recuadro de «datos que da el laboratorio» y el
//    camino a Configuración, no «Ninguna orden coincide con los filtros».
// Solo lectura. Solo con el arnés en modo instalación y con su propia base (no lleva el prefijo erp-: el bucle de suites de
// navegador corre las erp-*.e2e.mjs sobre la semilla, y esta exige una instalación nueva, como tests/instalacion.e2e.mjs):
//   env ERP_COMPOSE_PROJECT=inovatech-erp-dev ERP_DB_PORT=55442 ERP_OIDC_PORT=58092 node dev/erp/entorno-prueba.mjs --caso <c> \
//     --web 3023 --api 3123 --instalar -- node --test --test-concurrency=1 tests/instalacion-navegacion.e2e.mjs
// Con NAVEGADOR=firefox corre en Firefox (el navegador de David).
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import {chromium, firefox} from 'playwright';

const env = process.env;
const DB = env.ERP_DB_NAME || '';
if (!/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(DB)) throw new Error('Exige ERP_DB_NAME=innovatech_erp_local_test_<caso> (nunca la base de trabajo).');
if (!/^302[1-9]$/.test(env.ERP_WEB_PORT ?? '')) throw new Error('Exige ERP_WEB_PORT 3021–3029 (la web del arnés aislado).');
const BASE = `http://127.0.0.1:${env.ERP_WEB_PORT}`;
const OIDC_PORT = String(env.ERP_OIDC_PORT || 58091);
const MOTOR = env.NAVEGADOR === 'firefox' ? firefox : chromium;
const db = new pg.Pool({host: '127.0.0.1', port: Number(env.ERP_DB_PORT || 55441), database: DB, user: 'innovatech_owner', password: 'innovatech_local_owner', max: 2});
let browser;
before(async () => {
  const [{usuarios, ordenes}] = (await db.query('SELECT (SELECT count(*) FROM users WHERE system_kind IS NULL)::int AS usuarios,(SELECT count(*) FROM orders)::int AS ordenes')).rows;
  if (usuarios !== 1 || ordenes !== 0) throw new Error('Esta suite exige un laboratorio recién instalado: arnés con --instalar.');
  browser = await MOTOR.launch();
});
after(async () => {await browser?.close(); await db.end();});

test('laboratorio nuevo: aviso de ajustes con nombres para personas y enlace; Órdenes explica que todavía no hay órdenes', async () => {
  const context = await browser.newContext({viewport: {width: 1366, height: 768}, locale: 'es-MX'});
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
  await page.getByTestId('aviso-entorno').waitFor({timeout: 30000});

  // H-113: el servidor dice que no hay ninguna orden (caso negativo de hay_ordenes; el positivo está en flujo.test.js).
  const tablero = await page.evaluate(async () => (await fetch('/api/v1/tablero/ordenes')).json());
  assert.equal(tablero.hay_ordenes, false, 'recién instalado: ninguna orden');
  assert.deepEqual(tablero.items, []);
  const vacio = page.getByTestId('ordenes-vacio-sin-ordenes');
  await vacio.waitFor({timeout: 30000});
  const t = await vacio.innerText();
  assert.match(t, /Todavía no hay órdenes/);
  assert.match(t, /Datos que da el laboratorio/);
  assert.doesNotMatch(t, /Ninguna orden coincide|Limpiar filtros/);
  await page.getByTestId('ordenes-vacio-configuracion').click();
  await page.getByRole('heading', {name: 'Configuración', level: 1}).waitFor({timeout: 20000});
  assert.equal(new URL(page.url()).searchParams.get('modulo'), 'configuracion');

  // H-49. Desde el rediseño de Órdenes v2 (6d9eb77, David 2026-11-27) el aviso de ajustes pendientes vive solo en Producción: compacto en
  // la barra ejecutiva (SPEC-PRODUCCION RP-10), con los nombres en «Configurar». El primer módulo del administrador es Órdenes.
  await page.goto(`${BASE}/?modulo=produccion&pestana=tablero`);
  const aviso = page.getByTestId('aviso-configuracion');
  await aviso.waitFor({timeout: 30000});
  await aviso.getByTestId('aviso-configuracion-abrir').click();
  const texto = await page.getByRole('dialog').innerText();
  assert.match(texto, /Capacidad y estándares por estación/);
  assert.match(texto, /Configuración › Estaciones y rutas/);
  assert.doesNotMatch(texto, /produccion\.|laboratorio\.operacion/, 'sin claves técnicas');
  assert.equal(await page.getByTestId('aviso-configuracion-ajeno').count(), 0, 'Administración puede guardarlos todos');
  // El enlace del aviso lleva a la categoría.
  await page.getByTestId('aviso-configuracion-ir-estaciones').click();
  await page.getByRole('heading', {name: 'Estaciones y rutas'}).waitFor({timeout: 20000});
  assert.deepEqual(errores, []);
  await context.close();
});
