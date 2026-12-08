// Auditoría de UX, fase 2 (A4 y A5, David 2026-12-05): barra principal de módulos, menú de tres rayas y logo.
//  · A5: orden fijo de la barra; «Más» muestra el nombre del módulo abierto con aria-current; ya no existe «← Órdenes»
//    (`modulo-volver`); el logo es un botón que lleva a la pantalla de inicio del perfil.
//  · A4: el menú de tres rayas (pantalla angosta) es la navegación completa: todos los módulos, el activo marcado, navegar y cerrar.
// Solo lectura. Con el arnés aislado:
//   env ERP_COMPOSE_PROJECT=inovatech-erp-dev ERP_DB_PORT=55442 ERP_OIDC_PORT=58092 node dev/erp/entorno-prueba.mjs --caso uxf2a \
//     --web 3025 --api 3125 -- node --test --test-concurrency=1 tests/erp-barra-principal.e2e.mjs
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {chromium, firefox} from 'playwright';
import {abrirModulo, navModulos} from './_modulos.mjs';
import {BUSCAR_ORDENES} from './_produccion.mjs';

if (!/^302[1-9]$/.test(process.env.ERP_WEB_PORT ?? '')) {
  throw new Error('Exige ERP_WEB_PORT 3021–3029 (la web del arnés aislado); 3020 es la aplicación de trabajo.');
}
const limpiar = t => t.replace(/\s+/g, ' ').trim();
const BASE = `http://127.0.0.1:${process.env.ERP_WEB_PORT}`;
const OIDC_PORT = String(process.env.ERP_OIDC_PORT || 58091);
const MOTOR = process.env.NAVEGADOR === 'firefox' ? firefox : chromium;
let browser;
before(async () => {browser = await MOTOR.launch();});
after(async () => {await browser?.close();});

async function login(usuario, viewport = {width: 1500, height: 950}) {
  const context = await browser.newContext({viewport, locale: 'es-MX'});
  const page = await context.newPage();
  const errores = [];
  page.on('pageerror', e => errores.push(String(e)));
  await page.goto(BASE);
  await page.getByRole('button', {name: 'Iniciar sesión'}).click();
  await page.waitForURL(u => new URL(u).port === OIDC_PORT);
  await page.fill('#username', usuario);
  await page.fill('#password', 'Sintetico-local-123!');
  await page.click('#kc-login');
  await page.waitForURL(u => u.toString().startsWith(BASE));
  await page.waitForSelector('[data-testid="aviso-entorno"]', {timeout: 30000});
  await navModulos(page).getByRole('button').first().waitFor({timeout: 30000});
  return {context, page, errores};
}
// Módulo abierto: el botón marcado de la barra (puede ser «Más» con su nombre). La pantalla de inicio no lleva `modulo` en la dirección.
const activo = async page => {
  const marcado = navModulos(page).locator('[aria-current="page"]');
  await marcado.first().waitFor({timeout: 30000});
  return limpiar(await marcado.first().innerText());
};
const logo = page => page.locator('[data-testid^="logo-inicio"]:visible').first();
// Nombres de los módulos en la barra, en orden (sin «Más»).
const enBarra = async page => {
  await navModulos(page).locator('button:not([data-testid="modulos-mas"])').first().waitFor({timeout: 30000});
  return (await navModulos(page).locator('button:not([data-testid="modulos-mas"])').allInnerTexts()).map(limpiar).filter(Boolean);
};

test('A5 · orden fijo a 1012 px: abrir un módulo de «Más» no mueve la barra; «Más» lleva su nombre con aria-current', async () => {
  const s = await login('admin-lab', {width: 1012, height: 800});
  const mas = navModulos(s.page).getByTestId('modulos-mas');
  assert.equal(await mas.count(), 1, 'a 1012 px no caben todos y hay «Más»');
  const antes = await enBarra(s.page);
  await mas.click();
  const items = await s.page.getByRole('menu').getByRole('menuitem').allInnerTexts();
  assert.ok(items.length > 0);
  const elegido = limpiar(items[items.length - 1]);
  await s.page.getByRole('menu').getByRole('menuitem', {name: elegido, exact: true}).click();
  await s.page.waitForFunction(() => document.querySelector('[data-testid="modulos-mas"]')?.getAttribute('aria-current') === 'page');
  assert.equal(limpiar(await navModulos(s.page).getByTestId('modulos-mas').innerText()), elegido, '«Más» muestra el nombre del módulo abierto');
  const despues = await enBarra(s.page);
  assert.deepEqual(despues.slice(0, antes.length - 1), antes.slice(0, antes.length - 1), 'los módulos que ya estaban visibles conservan su lugar y orden');
  assert.equal(await navModulos(s.page).locator('[aria-current="page"]').count(), 1, 'un solo módulo marcado');
  // El menú marca el módulo abierto.
  await navModulos(s.page).getByTestId('modulos-mas').click();
  // Un solo aria-current en el documento (el botón «Más»); en el menú el abierto se marca con data-activa (revisión R1 de la fase 2).
  assert.equal(await s.page.getByRole('menuitem', {name: elegido, exact: true}).getAttribute('data-activa'), 'true');
  assert.equal(await s.page.locator('[aria-current="page"]').count(), 1, 'con el menú abierto sigue habiendo una sola marca');
  await s.page.keyboard.press('Escape');
  // Con un módulo de la barra abierto, «Más» vuelve a su nombre.
  await abrirModulo(s.page, antes[0]);
  await s.page.waitForFunction(() => document.querySelector('[data-testid="modulos-mas"]')?.getAttribute('aria-current') !== 'page');
  assert.equal(limpiar(await navModulos(s.page).getByTestId('modulos-mas').innerText()), 'Más');
  assert.deepEqual(s.errores, []);
  await s.context.close();
});

test('A5 · «← Órdenes» ya no existe y el logo lleva al inicio (rol que ve Órdenes)', async () => {
  const s = await login('coordinador');
  await s.page.getByPlaceholder(BUSCAR_ORDENES).waitFor({timeout: 30000});
  const inicio = await activo(s.page);
  assert.match(inicio, /Órdenes/);
  await abrirModulo(s.page, 'Inventarios', {exact: false});
  await s.page.waitForFunction(() => new URL(location.href).searchParams.get('modulo') === 'inventarios');
  assert.equal(await s.page.getByTestId('modulo-volver').count(), 0, 'no hay botón «← Órdenes»');
  const l = logo(s.page);
  assert.equal(await l.getAttribute('aria-label'), 'Ir al inicio');
  await l.click();
  await s.page.getByPlaceholder(BUSCAR_ORDENES).waitFor({timeout: 30000});
  assert.equal(await activo(s.page), inicio, 'vuelve a Órdenes, su pantalla de inicio');
  assert.deepEqual(s.errores, []);
  await s.context.close();
});

test('A5 · el logo lleva al inicio de un rol que no ve Órdenes', async () => {
  const s = await login('almacen');
  assert.equal(await navModulos(s.page).getByRole('button', {name: 'Órdenes', exact: true}).count(), 0, 'este rol no ve Órdenes');
  const inicio = await activo(s.page);
  const otro = (await enBarra(s.page)).find(t => t !== inicio);
  await abrirModulo(s.page, otro);
  await s.page.waitForFunction(n => document.querySelector('nav[aria-label="Módulos principales"] [aria-current="page"]')?.textContent.replace(/\s+/g, ' ').trim() === n, otro);
  assert.equal(await s.page.getByTestId('modulo-volver').count(), 0);
  await logo(s.page).click();
  await s.page.waitForFunction(n => document.querySelector('nav[aria-label="Módulos principales"] [aria-current="page"]')?.textContent.replace(/\s+/g, ' ').trim() === n, inicio);
  assert.deepEqual(s.errores, []);
  await s.context.close();
});

test('A4 · menú de tres rayas: todos los módulos, el activo marcado; elegir uno navega y cierra', async () => {
  const s = await login('admin-lab', {width: 800, height: 900});
  const nombres = await (async () => {
    // A 800 px la barra no se ve completa; los módulos que la sesión ve son los del menú.
    await s.page.getByRole('button', {name: /menú de navegación|abrir menú/i}).first().click();
    return (await s.page.getByTestId('menu-navegacion').getByRole('button').allInnerTexts()).map(limpiar);
  })();
  assert.ok(nombres.length >= 5, `el menú lista los módulos (${nombres.join(', ')})`);
  assert.ok(await s.page.getByTestId('menu-nombre-laboratorio').isVisible(), 'logo y nombre del laboratorio arriba');
  const activos = s.page.getByTestId('menu-navegacion').locator('[aria-current="page"]');
  assert.equal(await activos.count(), 1, 'el módulo abierto está marcado');
  assert.equal(await activos.getAttribute('data-testid'), 'menu-modulo-ordenes', 'el inicio de admin-lab es Órdenes');
  const otro = s.page.getByTestId('menu-navegacion').locator('button:not([aria-current])').first();
  const id = (await otro.getAttribute('data-testid')).replace('menu-modulo-', '');
  await otro.click();
  await s.page.getByTestId('menu-navegacion').waitFor({state: 'detached'});
  await s.page.waitForFunction(i => new URL(location.href).searchParams.get('modulo') === i, id);
  assert.deepEqual(s.errores, []);
  await s.context.close();
});
