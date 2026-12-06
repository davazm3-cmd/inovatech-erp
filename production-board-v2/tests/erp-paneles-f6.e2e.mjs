// Fase 6 de paneles (David, 2026-12-06), en el navegador con inicio de sesión real en Keycloak:
//  · Logística (Tablero): la tarjeta abre un panel ANGOSTO (~480 px) a 1144 y a 1444 px, sin textos ni botones cortados, con la letra
//    de 12 px o más; su registro vive en la dirección (`registro=`) y recargar lo conserva; «Ver orden» abre la orden relacionada
//    (`?modulo=ordenes&registro=<folio>&vista=completo`) y «Atrás» regresa al tablero con su panel.
//  · Inteligencia: el detalle de un indicador abre un panel AMPLIO (720–900 px). «Ver en Equipos» solo existe en «Bloqueos vigentes»
//    (el único indicador cuya lista de origen es exactamente su conjunto con parámetros de dirección que el destino ya acepta); abre
//    Equipos › Bloqueos (que arranca en «Vigentes») y su lista coincide con el valor del indicador. Los demás indicadores no llevan
//    enlace, y una sesión sin acceso a Equipos tampoco lo ve.
// Solo lectura (semillas de ejemplo). Con el arnés aislado, desde production-board-v2:
//   node --env-file-if-exists=.env dev/erp/entorno-prueba.mjs --caso pf6 --web 3025 --api 3125 -- \
//     node --test --test-concurrency=1 tests/erp-paneles-f6.e2e.mjs
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {chromium, firefox} from 'playwright';
import {abrirModulo, abrirVistaInteligencia, esperarVistaInteligencia} from './_modulos.mjs';

if (!/^302[1-9]$/.test(process.env.ERP_WEB_PORT ?? '')) {
  throw new Error('Exige ERP_WEB_PORT 3021–3029 (la web del arnés aislado); 3020 es la aplicación de trabajo.');
}
const BASE = `http://127.0.0.1:${process.env.ERP_WEB_PORT}`;
const OIDC_PORT = String(process.env.ERP_OIDC_PORT || 58091);
const MOTOR = process.env.NAVEGADOR === 'firefox' ? firefox : chromium;
let browser;
before(async () => {browser = await MOTOR.launch();});
after(async () => {await browser?.close();});

async function login(usuario, {ruta = '/', ancho = 1500, quitarPermisos = []} = {}) {
  const context = await browser.newContext({viewport: {width: ancho, height: 950}, locale: 'es-MX'});
  const page = await context.newPage();
  const errores = [];
  page.on('pageerror', e => errores.push(String(e)));
  if (quitarPermisos.length) {
    // Solo la copia que la interfaz tiene de sus permisos: el servidor sigue autorizando cada lectura.
    await page.route('**/api/v1/session', async route => {
      const r = await route.fetch();
      const j = await r.json();
      if (Array.isArray(j.lab_capabilities)) j.lab_capabilities = j.lab_capabilities.filter(p => !quitarPermisos.includes(p));
      await route.fulfill({response: r, json: j});
    });
  }
  await page.goto(`${BASE}${ruta}`);
  await page.getByRole('button', {name: 'Iniciar sesión'}).click();
  await page.waitForURL(u => new URL(u).port === OIDC_PORT);
  await page.fill('#username', usuario);
  await page.fill('#password', 'Sintetico-local-123!');
  await page.click('#kc-login');
  await page.waitForURL(u => u.toString().startsWith(BASE));
  await page.waitForSelector('[data-testid="aviso-entorno"]', {timeout: 30000});
  return {context, page, errores};
}
const consulta = page => Object.fromEntries(new URL(page.url()).searchParams);
const recargar = async page => {
  await page.reload();
  await page.waitForSelector('[data-testid="aviso-entorno"]', {timeout: 30000});
};

// Nada cortado dentro del panel: ningún elemento con texto se desborda ni se recorta con puntos suspensivos, los botones caben en el
// panel y la letra es de 12 px o más.
async function sinCortes(panel) {
  return panel.evaluate(el => {
    const caja = el.getBoundingClientRect();
    const problemas = [];
    for (const n of el.querySelectorAll('*')) {
      const r = n.getBoundingClientRect();
      if (!r.width || !r.height) continue;
      const cs = getComputedStyle(n);
      if (cs.display === 'none' || cs.visibility === 'hidden' || n.closest('.sr-only')) continue;
      const nombre = `${n.tagName.toLowerCase()}${n.dataset.testid ? `[${n.dataset.testid}]` : ''} «${(n.textContent || '').trim().slice(0, 30)}»`;
      if (cs.textOverflow === 'ellipsis' || n.className?.toString().includes('line-clamp')) problemas.push(`recorta con … : ${nombre}`);
      if (n.scrollWidth > n.clientWidth + 1 && !['visible'].includes(cs.overflowX) && cs.overflowX !== 'auto' && cs.overflowX !== 'scroll') problemas.push(`desborda: ${nombre}`);
      if (n.tagName === 'BUTTON' && (r.left < caja.left - 1 || r.right > caja.right + 1)) problemas.push(`botón fuera del panel: ${nombre}`);
      const tieneTexto = [...n.childNodes].some(c => c.nodeType === 3 && c.textContent.trim());
      if (tieneTexto && parseFloat(cs.fontSize) < 12) problemas.push(`letra de ${cs.fontSize}: ${nombre}`);
    }
    return problemas;
  });
}

async function abrirTarjeta(page) {
  const tarjeta = page.locator('[data-testid^="centro-card-"]').first();
  await tarjeta.waitFor({timeout: 30000});
  const folio = (await tarjeta.getAttribute('data-testid')).replace('centro-card-', '');
  await tarjeta.click();
  const panel = page.getByTestId('centro-panel');
  await panel.waitFor({timeout: 20000});
  return {folio, panel};
}

for (const ancho of [1144, 1444]) {
  test(`Logística (panel de la tarjeta) a ${ancho} px: angosto, sin cortes y con su registro en la dirección`, async () => {
    const s = await login('coordinador', {ruta: '/?modulo=logistica&pestana=tablero', ancho});
    const {panel} = await abrirTarjeta(s.page);
    const caja = await panel.boundingBox();
    assert.ok(Math.abs(caja.width - 480) <= 2, `ancho del panel ${caja.width} (angosto = 480)`);
    assert.deepEqual(await sinCortes(panel), []);
    const registro = consulta(s.page).registro;
    assert.ok(registro, 'la tarjeta abierta pone registro= en la dirección');
    assert.equal(await s.page.getByTestId('detalle-completo').count(), 0, 'sin «Detalle completo»: el enlace es «Ver orden»');
    assert.ok(await panel.getByTestId('centro-ver-orden').count() >= 1, 'hay «Ver orden»');
    assert.deepEqual(s.errores, []);
    await s.context.close();
  });
}

test('Logística: recargar conserva el panel; Esc lo cierra y quita registro', async () => {
  const s = await login('coordinador', {ruta: '/?modulo=logistica&pestana=tablero'});
  const {folio, panel} = await abrirTarjeta(s.page);
  const registro = consulta(s.page).registro;
  await recargar(s.page);
  await s.page.getByTestId('centro-panel').waitFor({timeout: 30000});
  assert.equal(consulta(s.page).registro, registro, 'recargar conserva el registro');
  assert.ok(await s.page.getByTestId('centro-panel').getByText(folio).first().isVisible());
  await s.page.keyboard.press('Escape');
  await panel.waitFor({state: 'hidden', timeout: 20000});
  await s.page.waitForFunction(() => !new URL(location.href).searchParams.has('registro'), null, {timeout: 20000});
  await s.context.close();
});

test('Logística: «Ver orden» abre la orden relacionada en la dirección y «Atrás» regresa al tablero con su panel', async () => {
  const s = await login('coordinador', {ruta: '/?modulo=logistica&pestana=tablero'});
  const {panel} = await abrirTarjeta(s.page);
  const registro = consulta(s.page).registro;
  const enlace = panel.getByTestId('centro-ver-orden').first();
  const folio = await enlace.getAttribute('data-folio');
  await enlace.click();
  await s.page.waitForFunction(f => { const p = new URL(location.href).searchParams; return p.get('modulo') === 'ordenes' && p.get('registro') === f && p.get('vista') === 'completo'; }, folio, {timeout: 20000});
  const q = consulta(s.page);
  assert.equal(q.pestana, undefined, 'sin pestaña de Logística en la dirección de Órdenes');
  // Es la PÁGINA completa de la orden (Fase 3), con su folio.
  const pagina = s.page.getByTestId('orden-pagina');
  await pagina.waitFor({timeout: 30000});
  assert.ok(await pagina.getByText(folio).first().isVisible(), 'la página muestra el folio pedido');
  await s.page.goBack();
  await s.page.getByTestId('centro-panel').waitFor({timeout: 30000});
  assert.equal(consulta(s.page).modulo, 'logistica');
  assert.equal(consulta(s.page).registro, registro);
  assert.deepEqual(s.errores, []);
  await s.context.close();
});

test('Logística: «Ver orden» abre la página de una orden que la lista activa no trae (estado de la dirección que la excluye)', async () => {
  const s = await login('coordinador', {ruta: '/?modulo=logistica&pestana=tablero'});
  const {panel} = await abrirTarjeta(s.page);
  const folio = await panel.getByTestId('centro-ver-orden').first().getAttribute('data-folio');
  // La dirección pide una pestaña de estado en la que esa orden no está (Canceladas): el servidor la busca por folio.
  await s.page.goto(`${BASE}/?modulo=ordenes&estado=cancelada&registro=${folio}&vista=completo`);
  await s.page.getByTestId('orden-pagina').waitFor({timeout: 30000});
  assert.ok(await s.page.getByTestId('orden-pagina').getByText(folio).first().isVisible());
  assert.equal(consulta(s.page).registro, folio);
  assert.deepEqual(s.errores, []);
  await s.context.close();
});

test('Logística: sin acceso a Órdenes la tarjeta no ofrece «Ver orden»', async () => {
  const s = await login('coordinador', {ruta: '/?modulo=logistica&pestana=tablero', quitarPermisos: ['ordenes.leer', 'ordenes.revisar', 'ordenes.gestionar']});
  const {panel} = await abrirTarjeta(s.page);
  assert.equal(await panel.getByTestId('centro-ver-orden').count(), 0);
  assert.ok(await panel.getByTestId('centro-cerrar').isVisible(), 'el panel sí abre');
  await s.context.close();
});

const kpiBloqueos = '[data-kpi="equipos.bloqueos_vigentes"]';
async function abrirDetalle(page, id) {
  const tarjeta = page.locator(`[data-kpi="${id}"]`);
  await tarjeta.waitFor({timeout: 30000});
  await tarjeta.getByRole('button', {name: /Ver detalle/}).click();
  const panel = page.getByTestId('drilldown-panel');
  await panel.waitFor({timeout: 20000});
  return panel;
}

test('Inteligencia: el detalle es un panel amplio; «Ver en Equipos» abre Bloqueos vigentes y su lista coincide con el indicador', async () => {
  const s = await login('direccion');
  await abrirModulo(s.page, 'Inteligencia de Negocios');
  await esperarVistaInteligencia(s.page, 'hoy');
  await abrirVistaInteligencia(s.page, 'areas');
  const valor = await s.page.locator(`${kpiBloqueos} [data-valor]`).first().getAttribute('data-valor');
  const panel = await abrirDetalle(s.page, 'equipos.bloqueos_vigentes');
  const caja = await panel.boundingBox();
  assert.ok(caja.width >= 719 && caja.width <= 901, `ancho del panel ${caja.width} (amplio = 720–900)`);
  assert.deepEqual(await sinCortes(panel), []);
  const enlace = panel.getByTestId('drilldown-ver-en');
  assert.equal((await enlace.innerText()).trim(), 'Ver en Equipos');
  await enlace.click();
  await s.page.waitForFunction(() => { const p = new URL(location.href).searchParams; return p.get('modulo') === 'equipos' && p.get('pestana') === 'bloqueos'; }, null, {timeout: 20000});
  const vigentes = s.page.getByRole('tab', {name: /^Vigentes/});
  await vigentes.waitFor({timeout: 30000});
  assert.equal(await vigentes.getAttribute('aria-selected'), 'true', 'Bloqueos abre en «Vigentes»');
  const mostrando = s.page.getByText(/^Mostrando \d+ de \d+$/).first();
  await mostrando.waitFor({timeout: 30000});
  const n = (await mostrando.innerText()).match(/^Mostrando (\d+) de/)[1];
  assert.equal(n, valor, `la lista de Vigentes (${n}) coincide con el indicador (${valor})`);
  assert.deepEqual(s.errores, []);
  await s.context.close();
});

test('Inteligencia: un indicador sin lista exacta en su módulo no lleva «Ver en…»', async () => {
  const s = await login('direccion');
  await abrirModulo(s.page, 'Inteligencia de Negocios');
  await esperarVistaInteligencia(s.page, 'hoy');
  const panel = await abrirDetalle(s.page, 'hoy.ot_en_produccion');
  const caja = await panel.boundingBox();
  assert.ok(caja.width >= 719 && caja.width <= 901, `ancho del panel ${caja.width}`);
  assert.equal(await panel.getByTestId('drilldown-ver-en').count(), 0);
  await s.context.close();
});

test('Inteligencia: una sesión sin acceso a Equipos no ve «Ver en Equipos»', async () => {
  const s = await login('direccion', {quitarPermisos: ['equipos.leer']});
  await abrirModulo(s.page, 'Inteligencia de Negocios');
  await esperarVistaInteligencia(s.page, 'hoy');
  await abrirVistaInteligencia(s.page, 'areas');
  const panel = await abrirDetalle(s.page, 'equipos.bloqueos_vigentes');
  assert.equal(await panel.getByTestId('drilldown-ver-en').count(), 0);
  await s.context.close();
});
