// Regla única de cambios sin guardar (David, 2026-11-22; apps/web/src/lib/recargaSegura.js y lib/guardaSalida.js). Toda
// pantalla con marca propia debe (a) preguntar al cambiar de módulo, (b) preguntar al cerrar la pestaña y (c) seguir protegida
// de la recarga cuando falta una parte del portal. Además: cambiar de categoría en Configuración y cerrar el editor de rutas sin
// salir de Producción preguntan con el mismo diálogo; una pantalla que se desmonta sin guardar ni descartar no deja su marca; el
// texto en buscadores o filtros nunca hace preguntar al cerrar la pestaña. Captura es la única excepción (sus propias suites).
//
// (c) se comprueba con Atrás del navegador hacia un módulo cuya parte falta: Atrás no pasa por la guarda (límite conocido, ver
// ERP-PENDIENTES), así que es el camino por el que una pantalla con marca puede encontrarse con una parte faltante.
// Corre en el arnés aislado: node dev/erp/entorno-prueba.mjs --caso <caso> --web 3022 --api 3122 -- node --test <este archivo>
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

// Contexto con sesión iniciada; la web compilada la sirve la prueba para poder hacer faltar una parte (`estado.faltan`).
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
  const modulo = name => abrirModulo(page, name);
  return {context, page, estado, modulo};
}
const dialogoSalida = page => page.getByRole('alertdialog', {name: 'Cambios sin guardar'});
const aviso = page => page.getByTestId('aviso-parte-no-cargada');
const moduloEnDireccion = page => new URL(page.url()).searchParams.get('modulo');
const categoria = (page, nombre) => page.getByRole('navigation', {name: 'Categorías de configuración'}).getByRole('button', {name: nombre, exact: true});
async function irAConfiguracion(page, pestana) {
  await page.goto(`${BASE}/?modulo=configuracion&pestana=${pestana}`);
}
// Deja una entrada del historial hacia `destino` detrás de la pantalla actual, sin que la aplicación lo note: Atrás la lleva ahí.
const prepararAtras = (page, destino) => page.evaluate((d) => {
  const actual = location.pathname + location.search;
  history.replaceState(history.state, '', `/?modulo=${d}`);
  history.pushState(history.state, '', actual);
}, destino);
// Cerrar la pestaña: devuelve el tipo de diálogo que pidió el navegador, o null si se cerró sin preguntar.
async function cerrarPestana(page) {
  const cerrada = page.waitForEvent('close', {timeout: 15000}).then(() => null, () => 'sigue abierta');
  const dialogo = page.waitForEvent('dialog', {timeout: 15000}).then(async d => {const t = d.type(); await d.dismiss(); return t;}, () => null);
  await page.close({runBeforeUnload: true});
  return Promise.race([cerrada, dialogo]);
}

// Cada pantalla: cómo llegar, cómo dejar un borrador (devuelve el campo que lo conserva) y su etiqueta en el diálogo.
const PANTALLAS = [
  {nombre: 'Mi cuenta (perfil)', etiqueta: 'tu perfil', modulo: 'cuenta',
    async borrador(page) {
      await page.getByRole('button', {name: 'Cuenta', exact: true}).click();
      await page.getByRole('menuitem', {name: 'Mi cuenta'}).click();
      const campo = page.locator('#contenido').getByLabel('Puesto', {exact: true});
      await campo.waitFor();
      await campo.fill('Borrador de la regla');
      return campo;
    }},
  {nombre: 'Tiempos', etiqueta: 'los tiempos de producción', modulo: 'configuracion',
    async borrador(page) {
      await irAConfiguracion(page, 'estaciones');
      const region = page.getByRole('region', {name: 'Tiempos de producción'});
      await region.getByTestId('tabla-tiempos').waitFor({timeout: 30000});
      const campo = region.locator('input[aria-label^="Máximo de "]').first();
      await campo.fill('97');
      return campo;
    }},
  {nombre: 'Checklist', etiqueta: 'el checklist de inspección', modulo: 'configuracion',
    async borrador(page) {
      await irAConfiguracion(page, 'calidad');
      const region = page.getByRole('region', {name: 'Checklist de inspección final'});
      await region.getByRole('button', {name: 'Agregar punto'}).click({timeout: 30000});
      await region.getByLabel('Clave del punto').fill('regla_unica');
      await region.getByLabel('Punto de inspección').fill('Punto de la regla única · SINTÉTICO');
      await region.getByRole('button', {name: 'Agregar al checklist'}).click();
      const campo = region.getByLabel('Punto regla_unica', {exact: true});
      await campo.waitFor();
      return campo;
    }},
  {nombre: 'Precios', etiqueta: 'las listas de precios', modulo: 'configuracion',
    async borrador(page) {
      await irAConfiguracion(page, 'precios');
      const region = page.getByRole('region', {name: 'Listas de precios'});
      const campo = region.locator('input[aria-label^="Precio de "]').first();
      await campo.waitFor({timeout: 30000});
      await campo.fill('2222.5');
      await region.getByText('1 precio(s) modificado(s)').waitFor();
      return campo;
    }},
  {nombre: 'Editor de rutas', etiqueta: 'el editor de rutas', modulo: 'produccion',
    async borrador(page) {
      await page.goto(`${BASE}/?modulo=produccion&pestana=rutas`);
      await page.getByRole('button', {name: 'Abrir editor'}).first().click({timeout: 30000});
      await page.getByRole('heading', {name: 'Editor de ruta', exact: true}).waitFor();
      const campo = page.getByLabel('Nombre de la ruta');
      await campo.fill('Ruta renombrada por la regla · SINTÉTICA');
      return campo;
    }},
  {nombre: 'Configuración (sección versionada)', etiqueta: '1 sección', modulo: 'configuracion',
    async borrador(page) {
      await irAConfiguracion(page, 'laboratorio');
      const campo = page.getByRole('region', {name: 'Datos generales'}).getByLabel('Nombre del laboratorio');
      await campo.waitFor({timeout: 30000});
      await campo.fill('Borrador de la regla');
      return campo;
    }},
];

for (const p of PANTALLAS) {
  test(`${p.nombre}: (a) cambiar de módulo pregunta, (c) no se recarga y (b) cerrar la pestaña pregunta`, {timeout: 300000}, async () => {
    const {context, page, estado, modulo} = await abrir();
    try {
      const campo = await p.borrador(page);
      const valor = campo ? await campo.inputValue() : null;
      // (a) La barra de módulos pregunta con el diálogo genérico, que nombra la pantalla; «Cancelar» se queda con el borrador.
      await modulo('Finanzas').click();
      await dialogoSalida(page).waitFor({timeout: 10000});
      assert.match(await dialogoSalida(page).innerText(), new RegExp(`Tienes cambios sin guardar en ${p.etiqueta}\\.`));
      await dialogoSalida(page).getByRole('button', {name: 'Cancelar'}).click();
      await dialogoSalida(page).waitFor({state: 'detached'});
      assert.equal(moduloEnDireccion(page), p.modulo);
      if (campo) assert.equal(await campo.inputValue(), valor);
      // (c) Atrás hacia un módulo cuya parte falta: con la marca no se recarga; el aviso lo dice y el borrador sigue montado.
      if (campo) await campo.evaluate(el => {window.__campo = el;});
      await prepararAtras(page, 'logistica');
      estado.faltan.add('LogisticaPage');
      estado.documentos = 0;
      await page.evaluate(() => history.back());
      await aviso(page).waitFor({timeout: 30000});
      await page.waitForTimeout(3000);
      assert.equal(estado.documentos, 0, 'no se recargó');
      assert.match(await aviso(page).innerText(), /cambios sin guardar/);
      if (campo) assert.deepEqual(await page.evaluate(() => ({conectado: window.__campo.isConnected, valor: window.__campo.value})), {conectado: true, valor});
      // (b) Cerrar la pestaña pide confirmación.
      assert.equal(await cerrarPestana(page), 'beforeunload');
    } finally {await context.close();}
  });
}

test('Configuración: cambiar de categoría con un borrador en Tiempos pregunta con el mismo diálogo', {timeout: 300000}, async () => {
  const {context, page, modulo} = await abrir();
  try {
    const campo = await PANTALLAS.find(p => p.nombre === 'Tiempos').borrador(page);
    await categoria(page, 'Precios').click();
    await dialogoSalida(page).waitFor({timeout: 10000});
    assert.match(await dialogoSalida(page).innerText(), /Tienes cambios sin guardar en los tiempos de producción\./);
    await dialogoSalida(page).getByRole('button', {name: 'Cancelar'}).click();
    assert.equal(await categoria(page, 'Estaciones y rutas').getAttribute('aria-current'), 'page');
    assert.equal(await campo.inputValue(), '97');
    // «Descartar y salir» cambia de categoría; Tiempos se desmonta y su marca se va: salir del módulo ya no pregunta.
    await categoria(page, 'Precios').click();
    await dialogoSalida(page).getByRole('button', {name: 'Descartar y salir'}).click();
    await page.getByRole('region', {name: 'Listas de precios'}).waitFor({timeout: 30000});
    assert.equal(await categoria(page, 'Precios').getAttribute('aria-current'), 'page');
    await modulo('Finanzas').click();
    await page.waitForURL(u => /modulo=finanzas/.test(new URL(u).search));
    assert.equal(await dialogoSalida(page).count(), 0);
  } finally {await context.close();}
});

test('Editor de rutas: cerrarlo sin salir de Producción pregunta (← Rutas, subpestaña, pestaña de Producción)', {timeout: 300000}, async () => {
  const {context, page, modulo} = await abrir();
  try {
    const campo = await PANTALLAS.find(p => p.nombre === 'Editor de rutas').borrador(page);
    const cerrarCon = async (boton) => {
      await boton.click();
      await dialogoSalida(page).waitFor({timeout: 10000});
      assert.match(await dialogoSalida(page).innerText(), /Tienes cambios sin guardar en el editor de rutas\./);
    };
    for (const boton of [page.getByRole('button', {name: 'Rutas', exact: true}), page.getByRole('tab', {name: 'Versiones'})]) {
      await cerrarCon(boton);
      await dialogoSalida(page).getByRole('button', {name: 'Cancelar'}).click();
      await dialogoSalida(page).waitFor({state: 'detached'});
      assert.equal(await campo.inputValue(), 'Ruta renombrada por la regla · SINTÉTICA', 'el editor sigue abierto con el cambio');
    }
    await cerrarCon(page.locator('[data-tab="tablero"]'));
    await dialogoSalida(page).getByRole('button', {name: 'Descartar y salir'}).click();
    await campo.waitFor({state: 'detached', timeout: 10000});
    assert.equal(await page.locator('[data-tab="tablero"]').getAttribute('aria-current'), 'page');
    await modulo('Finanzas').click();
    await page.waitForURL(u => /modulo=finanzas/.test(new URL(u).search));
    assert.equal(await dialogoSalida(page).count(), 0);
  } finally {await context.close();}
});

test('una pantalla que se desmonta sin guardar ni descartar no deja su marca', {timeout: 300000}, async () => {
  const {context, page, modulo} = await abrir();
  try {
    await page.goto(`${BASE}/?modulo=finanzas`);
    await page.locator('#contenido [role="tab"]').filter({hasText: 'Resumen y tendencia'}).waitFor({timeout: 30000});
    await PANTALLAS[0].borrador(page);
    // Atrás vuelve a Finanzas (ya cargada) sin pasar por la guarda: Mi cuenta se desmonta con su borrador.
    await page.evaluate(() => history.back());
    await page.waitForURL(u => /modulo=finanzas/.test(new URL(u).search));
    await page.locator('#contenido').getByLabel('Puesto', {exact: true}).waitFor({state: 'detached', timeout: 30000});
    await modulo('Logística').click();
    await page.waitForURL(u => /modulo=logistica/.test(new URL(u).search));
    assert.equal(await dialogoSalida(page).count(), 0, 'cambiar de módulo ya no pregunta');
    assert.equal(await cerrarPestana(page), null, 'cerrar la pestaña ya no pregunta');
  } finally {await context.close();}
});

test('texto en un buscador o filtro, sin marca propia: ni el cambio de módulo ni el cierre de la pestaña preguntan', {timeout: 300000}, async () => {
  const {context, page, modulo} = await abrir();
  try {
    await page.goto(`${BASE}/?modulo=finanzas&pestana=cxc`);
    await page.getByLabel('Buscar en cuentas por cobrar').fill('texto de búsqueda');
    await modulo('Logística').click();
    await page.waitForURL(u => /modulo=logistica/.test(new URL(u).search));
    assert.equal(await dialogoSalida(page).count(), 0);
    await page.goto(`${BASE}/?modulo=configuracion`);
    await page.getByPlaceholder('Buscar configuración…').fill('precios');
    assert.equal(await cerrarPestana(page), null);
  } finally {await context.close();}
});
