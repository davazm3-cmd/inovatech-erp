// B1 en pantalla (David, 2026-12-05, opción «b» tras la ronda 5 del revisor): ninguna pantalla muestra una fecha con la forma
// «2026-12-01» ni un mes «2026-11». El formato único es el de apps/web/src/lib/fechas.js («12 nov 2026»). La prueba unitaria
// tests/fechas-b1.test.mjs revisa el código por nombres de campo; esta revisa lo que se ve, sin importar cómo se llame el campo:
// abre con admin-lab cada pestaña de cada módulo (lib/navegacion.js PESTANAS), Órdenes, la bandeja de Captura, Cuarentena y la
// estación, y falla si el texto visible trae una fecha cruda. Los valores de los campos de captura (<input type="date">) no son
// texto visible y no cuentan. Solo lee: no escribe datos.
//   node --env-file-if-exists=.env dev/erp/entorno-prueba.mjs --caso fvis --web 3027 --api 3127 -- node --test --test-concurrency=1 tests/erp-fechas-visibles.e2e.mjs
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {readFileSync} from 'node:fs';

const env = process.env;
if (!/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(env.ERP_DB_NAME || '')) throw new Error('Exige el arnés aislado (ERP_DB_NAME=innovatech_erp_local_test_<caso>).');
if (!/^302[1-9]$/.test(env.ERP_WEB_PORT ?? '')) throw new Error('Exige ERP_WEB_PORT 3021–3029 (arnés aislado).');
const BASE = `http://127.0.0.1:${env.ERP_WEB_PORT}`;
const OIDC_PORT = String(env.ERP_OIDC_PORT || 58091);

// Fecha AAAA-MM-DD o mes AAAA-MM sueltos: no forman parte de un código (ORD-2026-…, lotes, folios) ni de un instante técnico.
const FECHA_CRUDA = /(?<![\w./-])20\d{2}-(0[1-9]|1[0-2])(-(0[1-9]|[12]\d|3[01]))?(?![\w/-]|:\d)/g;
// Excepciones con motivo: [dirección, texto exacto]. Vacía al crearla; cada fila nueva necesita el motivo y el OK del revisor.
const PERMITIDAS = [];

let browser;
let context;
let page;
before(async () => {
  browser = await chromium.launch();
  context = await browser.newContext({viewport: {width: 1444, height: 900}, locale: 'es-MX'});
  page = await context.newPage();
  await page.goto(`${BASE}/`);
  await page.getByRole('button', {name: 'Iniciar sesión'}).click();
  await page.waitForURL(u => new URL(u).port === OIDC_PORT);
  await page.fill('#username', 'admin-lab');
  await page.fill('#password', 'Sintetico-local-123!');
  await page.click('#kc-login');
  await page.waitForURL(u => u.toString().startsWith(BASE));
  await page.waitForSelector('[data-testid="aviso-entorno"]', {timeout: 30000});
});
after(async () => { await context?.close(); await browser?.close(); });

async function crudasEn(direccion) {
  await page.goto(`${BASE}${direccion}`);
  await page.waitForLoadState('networkidle', {timeout: 30000}).catch(() => {});
  // Lo que carga después de la primera respuesta (listas, tarjetas): espera a que no quede ningún «Cargando…».
  await page.waitForFunction(() => !/Cargando…/.test(document.body.innerText), null, {timeout: 20000}).catch(() => {});
  const texto = await page.evaluate(() => document.body.innerText);
  const hallazgos = [];
  for (const m of texto.matchAll(FECHA_CRUDA)) {
    if (PERMITIDAS.some(([d, t]) => d === direccion && t === m[0])) continue;
    hallazgos.push(`${m[0]} en «${texto.slice(Math.max(0, m.index - 40), m.index + m[0].length + 20).replace(/\s+/g, ' ')}»`);
  }
  return hallazgos;
}

// Pestañas leídas del código (navegacion.js usa alias de Vite y no se importa en Node): cada `modulo: ['…', …]` de PESTANAS y,
// para Configuración, cada categoría de estructura.js. Si la lista se vacía, la prueba falla en vez de pasar sin revisar.
const web = (r) => readFileSync(new URL(`../apps/web/src/${r}`, import.meta.url), 'utf8');
const bloque = web('lib/navegacion.js').split('export const PESTANAS = {')[1].split('\n};')[0];
const PESTANAS = Object.fromEntries([...bloque.replace(/\/\/.*$/gm, '').matchAll(/'?([a-z-]+)'?:\s*\[([^\]]*)\]/g)]
  .map(([, m, l]) => [m, [...l.matchAll(/'([a-z-]+)'/g)].map(x => x[1])]));
PESTANAS.configuracion = [...web('components/configuracion/estructura.js').matchAll(/^ {4}id: '([a-z-]+)', label: '[^']*', icon:/gm)].map(x => x[1]);
const DIRECCIONES = [
  '/ordenes', '/captura/por-aceptar', '/inventario/cuarentena', '/estacion',
  ...Object.entries(PESTANAS).flatMap(([modulo, pestanas]) => pestanas.map(p => `/?modulo=${modulo}&pestana=${p}`)),
];

test('la lista de pantallas está completa', () => {
  for (const m of ['produccion', 'equipos', 'logistica', 'inventarios', 'finanzas', 'inteligencia-negocios', 'dentistas', 'configuracion']) {
    assert.ok(PESTANAS[m]?.length >= 5, `${m}: ${PESTANAS[m]}`);
  }
});

test('expresión: reconoce fechas y meses crudos, no códigos ni horas', () => {
  const casos = (t) => [...t.matchAll(FECHA_CRUDA)].map(m => m[0]);
  assert.deepEqual(casos('vence 2026-12-01.'), ['2026-12-01']);
  assert.deepEqual(casos('Mes 2026-11 · total'), ['2026-11']);
  assert.deepEqual(casos('ORD-2026-11-12 LOTE/2026-01 2026-11-12T10:00 v2026-01-01'), []);
  assert.deepEqual(casos('12 nov 2026, 18:33'), []);
});

test('ninguna pantalla del ERP muestra una fecha AAAA-MM-DD ni un mes AAAA-MM', {timeout: 15 * 60 * 1000}, async () => {
  const fallas = [];
  for (const direccion of DIRECCIONES) {
    const h = await crudasEn(direccion);
    if (h.length) fallas.push(`${direccion}\n    ${[...new Set(h)].slice(0, 8).join('\n    ')}`);
  }
  assert.equal(fallas.length, 0, `fechas crudas visibles:\n  ${fallas.join('\n  ')}`);
});
