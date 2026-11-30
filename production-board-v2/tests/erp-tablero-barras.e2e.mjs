// Barras de desplazamiento del Tablero de Flujo (2026-10-05). En Chrome, Edge y Safari, `.board-scroll` dibuja sus barras
// con ::-webkit-scrollbar (20 px al pie, 12 px a la derecha). Firefox no admite esos estilos y en macOS las oculta hasta
// desplazarse: ahí flow/DesplazamientoTablero.jsx dibuja barras propias, siempre visibles y arrastrables. La prueba revisa
// las nativas en Chromium y fuerza las propias (window.__barrasPropias) para revisar medidas, arrastre y paginación.
// Solo lectura (desplaza el tablero; no cambia datos). Con el arnés aislado:
//   node dev/erp/entorno-prueba.mjs --caso barras --web 3027 --api 3127 -- node --test --test-concurrency=1 tests/erp-tablero-barras.e2e.mjs
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';

import {abrirModulo} from './_modulos.mjs';
const env = process.env;
const BASE = `http://127.0.0.1:${env.ERP_WEB_PORT || 3020}`;
const OIDC_PORT = String(env.ERP_OIDC_PORT || 58091);
let browser;
// Sin --hide-scrollbars (Playwright lo pone en modo headless): las barras nativas deben ocupar su espacio real.
before(async () => {browser = await chromium.launch({ignoreDefaultArgs: ['--hide-scrollbars']});});
after(async () => {await browser?.close();});

async function tablero({propias}) {
  const context = await browser.newContext({viewport: {width: 1280, height: 800}, locale: 'es-MX'});
  if (propias) await context.addInitScript(() => { window.__barrasPropias = true; });
  const page = await context.newPage();
  const errores = [];
  page.on('pageerror', e => errores.push(String(e)));
  await page.goto(`${BASE}/`);
  await page.getByRole('button', {name: 'Iniciar sesión'}).click();
  await page.waitForURL(u => new URL(u).port === OIDC_PORT);
  await page.fill('#username', 'coordinador');
  await page.fill('#password', 'Sintetico-local-123!');
  await page.click('#kc-login');
  await page.waitForURL(u => u.toString().startsWith(BASE));
  await page.waitForSelector('[data-testid="aviso-entorno"]', {timeout: 30000});
  await abrirModulo(page, 'Producción');
  await page.locator('.board-scroll').waitFor();
  await page.waitForTimeout(800);
  return {context, page, errores};
}
const medir = page => page.evaluate(() => {
  const el = document.querySelector('.board-scroll');
  const h = document.querySelector('[data-testid="barra-tablero-h"]'), v = document.querySelector('[data-testid="barra-tablero-v"]');
  return {nativaH: el.offsetHeight - el.clientHeight, nativaV: el.offsetWidth - el.clientWidth, x: Math.round(el.scrollLeft), y: Math.round(el.scrollTop),
    desborda: el.scrollWidth > el.clientWidth && el.scrollHeight > el.clientHeight,
    propiaH: h ? Math.round(h.getBoundingClientRect().height) : null, propiaV: v ? Math.round(v.getBoundingClientRect().width) : null,
    propiaHAbajo: h ? Math.round(h.getBoundingClientRect().bottom) : null,
    // Área del tablero: el contenedor de la rejilla y su barra; debajo va la paginación (desde 2026-10-10), que no es parte del área.
    areaAbajo: Math.round(el.parentElement.parentElement.getBoundingClientRect().bottom), ventana: innerHeight};
});
async function arrastrar(page, selector, dx, dy) {
  const caja = await page.locator(selector).boundingBox();
  await page.mouse.move(caja.x + caja.width / 2, caja.y + caja.height / 2);
  await page.mouse.down();
  await page.mouse.move(caja.x + caja.width / 2 + dx, caja.y + caja.height / 2 + dy, {steps: 8});
  await page.mouse.up();
}

test('Chromium: barras nativas del tablero (20 px al pie y 12 px a la derecha), sin barras propias', async () => {
  const s = await tablero({propias: false});
  const m = await medir(s.page);
  assert.equal(m.desborda, true, 'la semilla llena el tablero en las dos direcciones');
  assert.deepEqual([m.nativaH, m.nativaV, m.propiaH, m.propiaV], [20, 12, null, null]);
  assert.deepEqual(s.errores, []);
  await s.context.close();
});

test('sin ::-webkit-scrollbar (Firefox): barras propias siempre visibles, arrastrables y con paginación en la pista', async () => {
  const s = await tablero({propias: true});
  let m = await medir(s.page);
  assert.deepEqual([m.nativaH, m.nativaV, m.propiaH, m.propiaV], [0, 0, 20, 12], 'las nativas se ocultan y las propias miden lo mismo');
  assert.equal(m.propiaHAbajo, m.areaAbajo, 'la barra horizontal queda al pie del área visible del tablero');
  assert.ok(m.areaAbajo <= m.ventana, 'el área del tablero cabe en la ventana');
  await arrastrar(s.page, '[data-testid="barra-tablero-h"] .barra-propia-pulgar', 300, 0);
  m = await medir(s.page);
  assert.ok(m.x > 0, `arrastrar la barra horizontal desplaza el tablero (${m.x})`);
  await arrastrar(s.page, '[data-testid="barra-tablero-v"] .barra-propia-pulgar', 0, 150);
  const v = await medir(s.page);
  assert.ok(v.y > 0, `arrastrar la barra vertical desplaza el tablero (${v.y})`);
  const pista = await s.page.locator('[data-testid="barra-tablero-h"]').boundingBox();
  await s.page.mouse.click(pista.x + 8, pista.y + pista.height / 2);
  assert.ok((await medir(s.page)).x < v.x, 'un clic en la pista antes del pulgar regresa casi una pantalla');
  assert.deepEqual(s.errores, []);
  await s.context.close();
});
