// Recarga segura al faltar una parte del portal (apps/web/src/lib/recargaSegura.js; David, 2026-11-19, opción 1). Se sirve la
// web compilada (`dist/apps/web`) y se hace faltar el archivo de un módulo (404), como pasa en una pestaña abierta con la versión
// anterior tras publicar una nueva. Casos:
//   a) sin cambios: se recarga sola una vez; si sigue faltando, aviso con «Recargar» y sin ciclo;
//   b) borrador en Mi cuenta y salida por Adelante del navegador (la barra ya pregunta): no se recarga, el borrador sigue montado bajo el aviso y
//      «Seguir aquí» vuelve a él;
//   c) texto escrito en un formulario sin marca propia (Finanzas): no se recarga y el texto sigue;
//   d) tras escribir en un buscador y un cambio de módulo que termina bien, la siguiente falla sí se recarga sola;
//   e) borrador en Configuración: cerrar la pestaña pide confirmación.
// Requiere `npm run build` antes. Solo con el arnés aislado:
//   node dev/erp/entorno-prueba.mjs --caso tanda1_recarga --web 3027 --api 3127 -- node --test tests/erp-recarga-parte.e2e.mjs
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

let browser;
before(async () => {
  if (!existsSync(join(DIST, 'index.html'))) throw new Error('Falta dist/apps/web: ejecute npm run build antes de esta prueba.');
  browser = await chromium.launch();
});
after(async () => {await browser?.close();});

// Contexto con sesión iniciada. `faltan` es el conjunto de prefijos de archivo de /assets que responden 404 (se cambia en vivo).
async function abrir() {
  const context = await browser.newContext({viewport: {width: 1500, height: 950}, locale: 'es-MX'});
  const estado = {faltan: new Set(), documentos: 0};
  await context.route('**/*', async route => {
    const req = route.request();
    const u = new URL(req.url());
    if (u.origin !== BASE || u.pathname.startsWith('/api/') || u.pathname.startsWith('/auth/')) return route.continue();
    if (req.resourceType() === 'document') estado.documentos++;
    const nombre = u.pathname.split('/').pop();
    if (u.pathname.startsWith('/assets/') && [...estado.faltan].some(p => nombre.startsWith(`${p}-`))) return route.fulfill({status: 404, body: 'Not Found'});
    let archivo = normalize(join(DIST, decodeURIComponent(u.pathname)));
    if (!archivo.startsWith(DIST) || !existsSync(archivo) || statSync(archivo).isDirectory()) archivo = join(DIST, 'index.html');
    return route.fulfill({status: 200, body: readFileSync(archivo), headers: {'content-type': TIPOS[extname(archivo)] ?? 'application/octet-stream'}});
  });
  const page = await context.newPage();
  const errores = [];
  page.on('pageerror', e => errores.push(e.message));
  await page.goto(`${BASE}/`);
  await page.getByRole('button', {name: 'Iniciar sesión'}).click();
  await page.waitForURL(u => new URL(u).port === OIDC_PORT);
  await page.fill('#username', 'admin-lab');
  await page.fill('#password', 'Sintetico-local-123!');
  await page.click('#kc-login');
  await page.waitForURL(u => u.toString().startsWith(BASE));
  // La vuelta del proveedor no pasa por el «servidor» de la prueba (redirecciones): se vuelve a cargar la web compilada.
  await page.goto(`${BASE}/`);
  const nav = page.locator('nav[aria-label="Módulos principales"]');
  await nav.getByRole('button').first().waitFor({timeout: 30000});
  const modulo = name => abrirModulo(page, name);
  estado.documentos = 0;
  return {context, page, estado, modulo, errores};
}
const aviso = page => page.getByTestId('aviso-parte-no-cargada');
const quieto = page => page.waitForTimeout(3000);
// «Cargando módulo…» solo aparece en la primera carga de la página; en un cambio de módulo la pantalla anterior sigue a la vista.
const cargaLista = page => page.locator('#contenido [role="status"]').filter({hasText: 'Cargando módulo'}).waitFor({state: 'detached', timeout: 30000});

test('a) sin cambios: se recarga sola una vez y, si la parte sigue faltando, muestra el aviso sin ciclo', {timeout: 300000}, async () => {
  const {context, page, estado, modulo} = await abrir();
  try {
    await cargaLista(page);
    estado.faltan.add('FinanzasPage');
    await modulo('Finanzas').click();
    await aviso(page).waitFor({timeout: 30000});
    await quieto(page);
    assert.equal(estado.documentos, 1, 'una sola recarga');
    assert.match(await aviso(page).innerText(), /ya se recargó hace poco/);
    // «Recargar» con la parte ya disponible abre el módulo.
    estado.faltan.clear();
    await page.getByTestId('aviso-parte-recargar').click();
    await page.waitForLoadState('load');
    await cargaLista(page);
    await assert.rejects(aviso(page).waitFor({timeout: 2000}));
    assert.equal(estado.documentos, 2);
    assert.match(new URL(page.url()).search, /modulo=finanzas/);
  } finally {await context.close();}
});

test('b) borrador en Mi cuenta: no se recarga, el borrador sigue bajo el aviso y «Seguir aquí» vuelve a él', {timeout: 300000}, async () => {
  const {context, page, estado} = await abrir();
  try {
    await page.getByRole('button', {name: 'Cuenta', exact: true}).click();
    await page.getByRole('menuitem', {name: 'Mi cuenta'}).click();
    const puesto = page.locator('#contenido').getByLabel('Puesto', {exact: true});
    await puesto.waitFor();
    await puesto.fill('Borrador sin guardar');
    // El campo se toma del localizador, no de document.activeElement: al cerrarse, el menú «Cuenta» devuelve el foco a su
    // botón y, con el ejecutor lento, eso ocurría después de escribir (CI 2026-11-24: se comparaba el botón, valor '').
    await puesto.evaluate(campo => {window.__campo = campo;});
    // Con la regla única (lib/guardaSalida.js) la barra de módulos ya pregunta antes de salir de Mi cuenta, así que la parte
    // faltante solo se pide con los botones del navegador, que no pasan por la guarda (límite conocido, ERP-PENDIENTES): se deja
    // una entrada a Finanzas delante de Mi cuenta y se llega a ella con Adelante, para que «Seguir aquí» (Atrás) vuelva a Mi
    // cuenta. La barra la cubre tests/cambios-sin-guardar-regla.e2e.mjs.
    await page.evaluate(() => {
      history.pushState({...history.state, idx: (history.state?.idx ?? 0) + 1, key: 'adelante'}, '', '/?modulo=finanzas');
      history.back();
    });
    await page.waitForURL(u => /modulo=cuenta/.test(new URL(u).search));
    await page.waitForTimeout(500);
    estado.faltan.add('FinanzasPage');
    await page.evaluate(() => history.forward());
    await aviso(page).waitFor({timeout: 30000});
    await quieto(page);
    assert.equal(estado.documentos, 0, 'no se recargó');
    assert.match(await aviso(page).innerText(), /cambios sin guardar/);
    // La pantalla anterior sigue montada debajo, con lo escrito.
    assert.deepEqual(await page.evaluate(() => ({conectado: window.__campo.isConnected, valor: window.__campo.value})), {conectado: true, valor: 'Borrador sin guardar'});
    await page.getByTestId('aviso-parte-seguir').click();
    await aviso(page).waitFor({state: 'detached'});
    await page.waitForURL(u => /modulo=cuenta/.test(new URL(u).search));
    assert.equal(await puesto.inputValue(), 'Borrador sin guardar');
  } finally {await context.close();}
});

test('c) texto escrito en un formulario sin marca propia (Finanzas): no se recarga y el texto sigue', {timeout: 300000}, async () => {
  const {context, page, estado, modulo} = await abrir();
  try {
    // Cuentas por cobrar tiene un buscador de texto (el resumen no tiene campos).
    await page.goto(`${BASE}/?modulo=finanzas&pestana=cxc`);
    await cargaLista(page);
    estado.documentos = 0;
    const campo = page.locator('#contenido input:not([type]), #contenido input[type="text"], #contenido input[type="search"], #contenido textarea').first();
    await campo.waitFor({timeout: 30000});
    await campo.fill('texto de Finanzas');
    await campo.evaluate(el => {window.__campo = el;}); // del localizador, no del foco (ver caso b)
    estado.faltan.add('LogisticaPage');
    await modulo('Logística').click();
    await aviso(page).waitFor({timeout: 30000});
    await quieto(page);
    assert.equal(estado.documentos, 0, 'no se recargó');
    assert.match(await aviso(page).innerText(), /Escribiste en un campo/);
    assert.deepEqual(await page.evaluate(() => ({conectado: window.__campo.isConnected, valor: window.__campo.value})), {conectado: true, valor: 'texto de Finanzas'});
    await page.getByTestId('aviso-parte-seguir').click();
    await page.waitForURL(u => /modulo=finanzas/.test(new URL(u).search));
    assert.equal(await campo.inputValue(), 'texto de Finanzas');
  } finally {await context.close();}
});

test('d) tras escribir en un buscador y un cambio de módulo que termina bien, la siguiente falla sí se recarga sola', {timeout: 300000}, async () => {
  const {context, page, estado, modulo} = await abrir();
  try {
    await modulo('Configuración').click();
    await page.getByPlaceholder('Buscar configuración…').fill('precios');
    await modulo('Finanzas').click();
    // El cambio de módulo es una transición: la dirección cambia antes de que el módulo nuevo esté montado. Se espera a ver
    // Finanzas (sus pestañas), es decir, a que el cambio termine bien.
    await page.locator('#contenido [role="tab"]').filter({hasText: 'Resumen y tendencia'}).waitFor({timeout: 30000});
    estado.faltan.add('LogisticaPage');
    const recarga = page.waitForEvent('load', {timeout: 30000});
    await modulo('Logística').click();
    await recarga;
    await aviso(page).waitFor({timeout: 30000}); // tras la recarga la parte sigue faltando: aviso, sin ciclo
    await quieto(page);
    assert.equal(estado.documentos, 1, 'una sola recarga');
  } finally {await context.close();}
});

test('e) borrador en Configuración: cerrar la pestaña pide confirmación', {timeout: 300000}, async () => {
  const {context, page, modulo} = await abrir();
  try {
    await modulo('Configuración').click();
    await page.getByRole('complementary').filter({has: page.getByPlaceholder('Buscar configuración…')}).getByRole('button', {name: 'Laboratorio', exact: true}).click();
    const nombre = page.getByRole('region', {name: 'Datos generales'}).getByLabel('Nombre del laboratorio');
    await nombre.waitFor();
    await nombre.fill('Borrador sin guardar');
    await page.getByText('Tienes cambios sin guardar en 1 sección').waitFor();
    // Cerrar la pestaña con el borrador: el navegador pide confirmación (beforeunload).
    const dialogo = page.waitForEvent('dialog', {timeout: 10000});
    await page.close({runBeforeUnload: true});
    const d = await dialogo;
    assert.equal(d.type(), 'beforeunload');
    await d.dismiss();
    assert.equal(page.isClosed(), false);
  } finally {await context.close();}
});
