// Cambio de módulo en el cascarón (DashboardPage.jsx; B03, David, 2026-11-21). Se sirve la web compilada (`dist/apps/web`) y
// se retiene la descarga de la parte de Inventarios para ver qué pasa mientras llega. Casos:
//   a) sin nada que perder: el módulo saliente (Órdenes) se desmonta de inmediato, no emite peticiones y «Cargando módulo…»
//      aparece solo pasados 300 ms;
//   b) con algo que perder (texto escrito en un campo, regla de lib/recargaSegura.js): la pantalla anterior se sostiene, el
//      texto sigue y «Cargando módulo…» aparece encima pasados 300 ms; al llegar la parte, Inventarios la sustituye.
// Sin dependencia del tiempo real (David, 2026-11-21): el reloj de la página es el simulado de Playwright y se detiene antes
// del clic; los 300 ms y los temporizadores de Órdenes se recorren con `clock.runFor`. Toda comprobación de la pantalla
// saliente se hace con la descarga de Inventarios todavía retenida, y ninguna aserción depende de cuánto tardó algo.
// Requiere `npm run build` antes. Solo con el arnés aislado:
//   node dev/erp/entorno-prueba.mjs --caso tanda1_cambio --web 3027 --api 3127 -- node --test tests/erp-cambio-modulo.e2e.mjs
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {existsSync, readFileSync, statSync} from 'node:fs';
import {extname, join, normalize} from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';
import {abrirModulo} from './_modulos.mjs';
import {PASSWORD_SINTETICA} from '../apps/api/src/semillas/identidades.js';

import {BUSCAR_ORDENES} from './_produccion.mjs';
const env = process.env;
if (!/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(env.ERP_DB_NAME || '')) throw new Error('Exige ERP_DB_NAME=innovatech_erp_local_test_<caso>.');
if (!/^302[1-9]$/.test(env.ERP_WEB_PORT ?? '')) throw new Error('Exige ERP_WEB_PORT 3021–3029 (la web del arnés aislado).');
const BASE = `http://127.0.0.1:${env.ERP_WEB_PORT}`;
const OIDC_PORT = String(env.ERP_OIDC_PORT || 58091);
const DIST = fileURLToPath(new URL('../dist/apps/web/', import.meta.url));
const TIPOS = {'.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon',
  '.woff2': 'font/woff2', '.json': 'application/json', '.txt': 'text/plain'};
const CONSULTA_ORDENES = 'POST /api/v1/tablero/ordenes/consultas';
const LISTA_ORDENES = 'GET /api/v1/tablero/ordenes';
// Más allá de todos los temporizadores de Órdenes: la consulta de la lista (200 ms, lib/useConsultaLista.js), la búsqueda de
// autorizadas (300 ms) y el refresco de operación (60 s, lib/operacion.js).
const MAS_ALLA_DE_ORDENES = 61000;

let browser;
before(async () => {
  if (!existsSync(join(DIST, 'index.html'))) throw new Error('Falta dist/apps/web: ejecute npm run build antes de esta prueba.');
  browser = await chromium.launch();
});
after(async () => {await browser?.close();});

// Contexto con sesión iniciada. `estado.retener(prefijo)` detiene la descarga de esa parte hasta `soltar()`.
async function abrir() {
  const context = await browser.newContext({viewport: {width: 1500, height: 950}, locale: 'es-MX'});
  const estado = {retenida: null, soltar: () => {}, peticiones: []};
  estado.retener = prefijo => {
    let abrirPaso; const paso = new Promise(r => {abrirPaso = r;});
    estado.retenida = {prefijo, paso};
    estado.soltar = () => {estado.retenida = null; abrirPaso();};
  };
  await context.route('**/*', async route => {
    const req = route.request();
    const u = new URL(req.url());
    if (u.origin !== BASE || u.pathname.startsWith('/api/') || u.pathname.startsWith('/auth/')) return route.continue();
    const nombre = u.pathname.split('/').pop();
    const r = estado.retenida;
    if (r && u.pathname.startsWith('/assets/') && nombre.startsWith(`${r.prefijo}-`)) await r.paso;
    let archivo = normalize(join(DIST, decodeURIComponent(u.pathname)));
    if (!archivo.startsWith(DIST) || !existsSync(archivo) || statSync(archivo).isDirectory()) archivo = join(DIST, 'index.html');
    return route.fulfill({status: 200, body: readFileSync(archivo), headers: {'content-type': TIPOS[extname(archivo)] ?? 'application/octet-stream'}});
  });
  const page = await context.newPage();
  page.on('request', r => {
    const u = new URL(r.url());
    if (u.pathname.startsWith('/api/')) estado.peticiones.push(`${r.method()} ${u.pathname}`);
  });
  // La primera lista de Órdenes recibida (registrada antes de abrir Órdenes, para no perderla).
  estado.listaRecibida = page.waitForResponse(r => new URL(r.url()).pathname === '/api/v1/tablero/ordenes' && r.ok(), {timeout: 60000});
  await page.goto(`${BASE}/`);
  await page.getByRole('button', {name: 'Iniciar sesión'}).click();
  await page.waitForURL(u => new URL(u).port === OIDC_PORT);
  await page.fill('#username', 'admin-lab');
  await page.fill('#password', PASSWORD_SINTETICA);
  await page.click('#kc-login');
  await page.waitForURL(u => u.toString().startsWith(BASE));
  // Reloj simulado desde la carga de Órdenes; corre al ritmo real hasta que la prueba lo detiene.
  await page.clock.install();
  // La vuelta del proveedor no pasa por el «servidor» de la prueba (redirecciones): se vuelve a cargar la web compilada, en Órdenes.
  await page.goto(`${BASE}/?modulo=ordenes`);
  const nav = page.locator('nav[aria-label="Módulos principales"]');
  await nav.getByRole('button').first().waitFor({timeout: 30000});
  const modulo = name => abrirModulo(page, name);
  return {context, page, estado, modulo};
}
const buscadorOrdenes = page => page.getByPlaceholder(BUSCAR_ORDENES);
const tituloOrdenes = page => page.locator('#contenido main h1, #contenido h1').filter({hasText: 'Órdenes de trabajo'});
const cargandoEnBlanco = page => page.locator('#contenido [role="status"]').filter({hasText: 'Cargando módulo'});
const cargandoSostenido = page => page.getByTestId('cargando-modulo-sostenido');
// Órdenes con su lista ya consultada. Después se detiene el reloj: desde ahí, ningún temporizador corre sin `runFor`.
async function ordenesListas(page, estado) {
  await buscadorOrdenes(page).waitFor({timeout: 30000});
  await estado.listaRecibida;
  assert.ok(estado.peticiones.includes(CONSULTA_ORDENES), 'Órdenes consultó su lista al abrir');
  await page.clock.pauseAt(await page.evaluate(() => Date.now()) + 1000);
}
// Con el reloj detenido, avanza `ms` simulados disparando los temporizadores que venzan.
const recorrer = (page, ms) => page.clock.runFor(ms);

test('a) sin nada que perder: Órdenes se desmonta de inmediato, no emite peticiones y el aviso de carga espera 300 ms', {timeout: 300000}, async () => {
  const {context, page, estado, modulo} = await abrir();
  try {
    await ordenesListas(page, estado);
    estado.retener('InventariosPage');
    await modulo('Inventarios');
    const desdeClic = estado.peticiones.length;
    await page.waitForURL(u => /modulo=inventarios/.test(new URL(u).search));
    // Con la parte de Inventarios retenida, Órdenes se desmonta: si se sostuviera, seguiría montada hasta soltarla.
    await buscadorOrdenes(page).waitFor({state: 'detached', timeout: 10000});
    assert.equal(await tituloOrdenes(page).count(), 0, 'Órdenes ya no está montada con la dirección nueva');
    // Los 300 ms con el reloj detenido: a los 299 todavía nada; a los 300, «Cargando módulo…» en blanco, sin pantalla anterior.
    await recorrer(page, 299);
    assert.equal(await cargandoEnBlanco(page).count(), 0, 'sin «Cargando módulo…» antes de 300 ms');
    await recorrer(page, 1);
    await cargandoEnBlanco(page).waitFor({timeout: 10000});
    assert.equal(await cargandoSostenido(page).count(), 0, 'no es el caso sostenido');
    // Más allá de los temporizadores de Órdenes, todavía con la parte retenida: Órdenes no pidió nada.
    await recorrer(page, MAS_ALLA_DE_ORDENES);
    const tras = estado.peticiones.slice(desdeClic);
    assert.ok(!tras.includes(CONSULTA_ORDENES) && !tras.includes(LISTA_ORDENES), `Órdenes no consulta tras el clic: ${JSON.stringify(tras)}`);
    assert.equal(await buscadorOrdenes(page).count(), 0, 'Órdenes sigue desmontada');
    await page.clock.resume();
    estado.soltar();
    await cargandoEnBlanco(page).waitFor({state: 'detached', timeout: 30000});
    assert.equal(await buscadorOrdenes(page).count(), 0);
  } finally {await context.close();}
});

test('b) con texto escrito: la pantalla anterior se sostiene, el texto sigue y «Cargando módulo…» aparece encima pasados 300 ms', {timeout: 300000}, async () => {
  const {context, page, estado, modulo} = await abrir();
  try {
    await ordenesListas(page, estado);
    // Búsqueda tecleada y clic enseguida, como haría una persona (con el reloj detenido, su consulta de 200 ms no corre).
    await buscadorOrdenes(page).fill('zz-sin-resultados');
    estado.retener('InventariosPage');
    await modulo('Inventarios');
    const desdeClic = estado.peticiones.length;
    await page.waitForURL(u => /modulo=inventarios/.test(new URL(u).search));
    assert.equal(await buscadorOrdenes(page).inputValue(), 'zz-sin-resultados', 'la pantalla anterior se sostiene con lo escrito');
    await recorrer(page, 299);
    assert.equal(await cargandoSostenido(page).count(), 0, 'sin aviso antes de 300 ms');
    await recorrer(page, 1);
    await cargandoSostenido(page).waitFor({timeout: 10000});
    assert.equal(await buscadorOrdenes(page).count(), 1, 'el aviso va encima de la pantalla anterior');
    assert.equal(await buscadorOrdenes(page).inputValue(), 'zz-sin-resultados', 'el texto sigue');
    await recorrer(page, MAS_ALLA_DE_ORDENES);
    // Dato para la decisión de David (la regla no se cambia aquí): si la pantalla sostenida vuelve a consultar.
    console.log('[cambio-modulo] sostenida, peticiones tras el clic:', JSON.stringify(estado.peticiones.slice(desdeClic)));
    await page.clock.resume();
    estado.soltar();
    await cargandoSostenido(page).waitFor({state: 'detached', timeout: 30000});
    await buscadorOrdenes(page).waitFor({state: 'detached', timeout: 30000});
  } finally {await context.close();}
});
