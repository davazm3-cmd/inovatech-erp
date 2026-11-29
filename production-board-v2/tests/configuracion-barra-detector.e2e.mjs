// Configuración › «Descartar y salir» desde la barra de módulos con la regla de lib/recargaSegura.js (tanda 1, B03). Con
// borradores, la barra pregunta (lib/guardaSalida.js); al descartar ya no hay nada que perder, así que Configuración se
// desmonta de inmediato y no queda sostenida con «Cargando módulo…» encima mientras llega la parte del módulo nuevo. Se
// prueba con un interruptor cambiado y con texto escrito: antes del arreglo (olvidarTextoEscrito), el texto escrito dejaba
// la pantalla sostenida. Se sirve la web compilada y se retiene la descarga de la parte de Producción, como en
// tests/erp-cambio-modulo.e2e.mjs.
// Requiere `npm run build` antes. Solo con el arnés aislado:
//   node dev/erp/entorno-prueba.mjs --caso config_detector --web 3027 --api 3127 -- node --test tests/configuracion-barra-detector.e2e.mjs
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {existsSync, readFileSync, statSync} from 'node:fs';
import {extname, join, normalize} from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';
import {abrirModulo} from './_modulos.mjs';
import {PASSWORD_SINTETICA} from '../apps/api/src/semillas/identidades.js';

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

// Contexto con sesión iniciada. `estado.retener(prefijo)` detiene la descarga de esa parte hasta `soltar()`.
async function abrir() {
  const context = await browser.newContext({viewport: {width: 1500, height: 950}, locale: 'es-MX'});
  const estado = {retenida: null, soltar: () => {}};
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
  await page.goto(`${BASE}/`);
  await page.getByRole('button', {name: 'Iniciar sesión'}).click();
  await page.waitForURL(u => new URL(u).port === OIDC_PORT);
  await page.fill('#username', 'admin-lab');
  await page.fill('#password', PASSWORD_SINTETICA);
  await page.click('#kc-login');
  await page.waitForURL(u => u.toString().startsWith(BASE));
  // La vuelta del proveedor no pasa por el «servidor» de la prueba (redirecciones): se vuelve a cargar la web compilada.
  await page.goto(`${BASE}/?modulo=configuracion&pestana=estaciones`);
  const nav = page.locator('nav[aria-label="Módulos principales"]');
  await nav.getByRole('button').first().waitFor({timeout: 30000});
  const modulo = name => abrirModulo(page, name);
  return {context, page, estado, modulo};
}
const cargandoEnBlanco = page => page.locator('#contenido [role="status"]').filter({hasText: 'Cargando módulo'});
const cargandoSostenido = page => page.getByTestId('cargando-modulo-sostenido');
const confirmacion = page => page.getByRole('alertdialog', {name: 'Cambios sin guardar'});

for (const via of ['interruptor', 'texto escrito']) {
  test(`tras «Descartar y salir» (${via}), Configuración se desmonta y no queda sostenida`, {timeout: 300000}, async () => {
    const {context, page, estado, modulo} = await abrir();
    try {
      const tablero = page.getByRole('region', {name: 'Reglas del tablero'});
      await tablero.locator('[data-scope]').waitFor({timeout: 30000});
      if (via === 'interruptor') await tablero.getByRole('switch', {name: 'Mostrar entregadas en el tablero'}).click();
      else await page.getByRole('region', {name: 'Plazos sugeridos de compromiso'}).getByLabel('Alta').fill('0.9');
      await page.getByRole('region', {name: 'Cambios sin guardar'}).waitFor();
      estado.retener('ProduccionPage');
      await modulo('Producción').click();
      // Desde aquí se anota si el aviso de pantalla sostenida llega a aparecer en algún momento, no solo al mirar.
      await page.evaluate(() => {
        window.__sostenidoVisto = false;
        const ver = () => {if (document.querySelector('[data-testid="cargando-modulo-sostenido"]')) window.__sostenidoVisto = true;};
        new MutationObserver(ver).observe(document.body, {childList: true, subtree: true});
        ver();
      });
      await confirmacion(page).getByRole('button', {name: 'Descartar y salir'}).click();
      await page.waitForURL(u => new URL(u).searchParams.get('modulo') === 'produccion');
      // La dirección cambia antes de que React dibuje el cambio de módulo: se espera el resultado final, no el instante. Con
      // la parte de Producción retenida, una Configuración sostenida seguiría montada hasta soltarla y aquí vencería la espera.
      await tablero.waitFor({state: 'detached', timeout: 10000});
      assert.equal(await tablero.count(), 0, 'Configuración ya no está montada');
      await cargandoEnBlanco(page).waitFor({timeout: 5000});
      assert.equal(await cargandoSostenido(page).count(), 0, 'sin «Cargando módulo…» sobre la pantalla anterior');
      assert.equal(await tablero.count(), 0, 'Configuración sigue desmontada');
      estado.soltar();
      await cargandoEnBlanco(page).waitFor({state: 'detached', timeout: 30000});
      assert.equal(await confirmacion(page).count(), 0);
      assert.equal(await page.evaluate(() => window.__sostenidoVisto), false, 'el aviso de pantalla sostenida nunca apareció');
    } finally {await context.close();}
  });
}
