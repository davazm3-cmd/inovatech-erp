// Órdenes de trabajo (Fase 3 de paneles, David 2026-12-05): clic en una orden = panel ANGOSTO (vistazo rápido, `registro=<folio>`,
// reemplaza la entrada del historial); «Detalle completo» = PÁGINA completa (`registro=<folio>&vista=completo`, agrega entrada) con
// FichaRegistro y pestañas; recargar conserva lo abierto; «Atrás» regresa al panel y de ahí a la lista; las acciones (pestaña Notas
// internas) funcionan en la página. Solo lectura (datos de las semillas de ejemplo). Con el arnés aislado, desde production-board-v2:
//   node --env-file-if-exists=.env dev/erp/entorno-prueba.mjs --caso pf3 --web 3028 --api 3128 -- \
//     node --test --test-concurrency=1 tests/erp-orden-pagina.e2e.mjs
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {BUSCAR_ORDENES} from './_produccion.mjs';

if (!/^302[1-9]$/.test(process.env.ERP_WEB_PORT ?? '')) {
  throw new Error('Exige ERP_WEB_PORT 3021–3029 (la web del arnés aislado); 3020 es la aplicación de trabajo.');
}
const BASE = `http://127.0.0.1:${process.env.ERP_WEB_PORT}`;
const OIDC_PORT = String(process.env.ERP_OIDC_PORT || 58091);
let browser;
before(async () => {browser = await chromium.launch();});
after(async () => {await browser?.close();});

async function login(usuario, ancho = 1444) {
  const context = await browser.newContext({viewport: {width: ancho, height: 900}, locale: 'es-MX'});
  const page = await context.newPage();
  const errores = [];
  page.on('pageerror', e => errores.push(String(e)));
  await page.goto(`${BASE}/`);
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
const largo = page => page.evaluate(() => history.length);
const recargar = async page => {
  await page.reload();
  await page.waitForSelector('[data-testid="aviso-entorno"]', {timeout: 30000});
};
async function primerFolio(page) {
  await page.getByPlaceholder(BUSCAR_ORDENES).waitFor({timeout: 30000});
  const filas = page.locator('table tbody tr');
  await filas.first().waitFor({timeout: 30000});
  const folio = (await filas.first().locator('td').first().innerText()).trim().split(/\s+/)[0];
  assert.match(folio, /^[A-Za-z0-9._:-]{1,64}$/);
  return folio;
}
const panel = page => page.getByTestId('orden-panel');
const pagina = page => page.getByTestId('orden-pagina');

// Nada del panel queda cortado: el cuadro del panel cabe en la ventana y ningún botón del pie sale de él.
async function sinCortes(page, ancho) {
  // Espera a que termine la animación de entrada (el panel entra deslizándose desde la derecha).
  await page.waitForFunction(() => { const r = document.querySelector('[data-testid="orden-panel"]')?.getBoundingClientRect(); return r && Math.abs(r.right - window.innerWidth) < 1; }, null, {timeout: 10000});
  const caja = await panel(page).boundingBox();
  assert.ok(caja.x >= 0 && caja.x + caja.width <= ancho + 1, `el panel cabe en ${ancho} px (x=${caja.x}, ancho=${caja.width})`);
  assert.ok(caja.width <= 500, `el panel es angosto (~480 px), mide ${caja.width}`);
  for (const b of await panel(page).locator('button').all()) {
    if (!(await b.isVisible())) continue;
    const c = await b.boundingBox();
    assert.ok(c.x >= caja.x - 1 && c.x + c.width <= caja.x + caja.width + 1, `un botón del panel queda cortado (${await b.innerText()})`);
  }
  const desborde = await panel(page).evaluate(el => el.scrollWidth - el.clientWidth);
  assert.ok(desborde <= 1, `el panel no se desplaza de lado (desborde ${desborde})`);
}

for (const ancho of [1144, 1444]) {
  test(`Panel angosto a ${ancho} px: abre con registro=<folio>, reemplaza la entrada y no corta el pie`, async () => {
    const s = await login('coordinador', ancho);
    const folio = await primerFolio(s.page);
    const antes = await largo(s.page);
    await s.page.locator('table tbody tr').first().click();
    await panel(s.page).waitFor({timeout: 20000});
    await s.page.waitForFunction(f => new URL(location.href).searchParams.get('registro') === f, folio);
    assert.equal(consulta(s.page).vista, undefined, 'el panel no lleva vista=completo');
    assert.equal(await largo(s.page), antes, 'abrir el panel no agrega entrada');
    await panel(s.page).getByText(folio).first().waitFor();
    await panel(s.page).getByRole('button', {name: 'Imprimir'}).waitFor();
    await panel(s.page).getByTestId('detalle-completo').waitFor();
    await sinCortes(s.page, ancho);
    assert.deepEqual(s.errores, []);
    await s.context.close();
  });
}

test('«Detalle completo» abre la página con pestañas; recargar la conserva; «Atrás» regresa al panel y luego a la lista', async () => {
  const s = await login('coordinador');
  const folio = await primerFolio(s.page);
  await s.page.locator('table tbody tr').first().click();
  await panel(s.page).waitFor({timeout: 20000});
  const antes = await largo(s.page);
  await panel(s.page).getByTestId('detalle-completo').click();
  await pagina(s.page).waitFor({timeout: 20000});
  await s.page.waitForFunction(() => new URL(location.href).searchParams.get('vista') === 'completo');
  assert.equal(consulta(s.page).registro, folio, 'el folio sigue en la dirección');
  assert.equal(await largo(s.page), antes + 1, 'la página completa agrega una entrada');
  assert.equal(await panel(s.page).count(), 0, 'ya no está el panel');
  assert.equal(await s.page.getByRole('dialog').count(), 0, 'la página no es un diálogo');
  await pagina(s.page).getByText(folio).first().waitFor();
  const pestanas = s.page.getByRole('tablist', {name: 'Secciones de la orden'}).getByRole('tab');
  const nombres = (await pestanas.allInnerTexts()).map(t => t.replace(/\d+$/, '').trim());
  for (const n of ['Resumen', 'Materiales', 'Actividad', 'Notas internas', 'Archivos', 'Chat']) assert.ok(nombres.some(t => t.startsWith(n)), `pestaña ${n} (${nombres})`);
  await s.page.getByTestId('orden-volver').waitFor();
  assert.match(await s.page.getByTestId('orden-volver').innerText(), /Órdenes de trabajo/);

  await recargar(s.page);
  await pagina(s.page).waitFor({timeout: 30000});
  assert.equal(consulta(s.page).registro, folio, 'recargar conserva la orden');
  assert.equal(consulta(s.page).vista, 'completo', 'recargar conserva la página');

  // Entrada agregada por este tablero: «← Órdenes de trabajo» y «Atrás» regresan; la entrada previa es el panel.
  await s.page.goBack();
  await panel(s.page).waitFor({timeout: 20000});
  assert.equal(consulta(s.page).vista, undefined);
  assert.equal(consulta(s.page).registro, folio);
  await s.page.keyboard.press('Escape');
  await panel(s.page).waitFor({state: 'hidden', timeout: 20000});
  await s.page.waitForFunction(() => !new URL(location.href).searchParams.has('registro'));
  assert.deepEqual(s.errores, []);
  await s.context.close();
});

test('Una acción funciona en la página: Notas internas muestra su cuerpo y «Atrás» después sigue regresando', async () => {
  const s = await login('coordinador');
  const folio = await primerFolio(s.page);
  await s.page.goto(`${BASE}/?registro=${folio}&vista=completo`);
  await pagina(s.page).waitFor({timeout: 30000});
  const tab = s.page.getByRole('tab', {name: /^Notas internas/});
  await tab.click();
  assert.equal(await tab.getAttribute('aria-selected'), 'true');
  await s.page.getByRole('button', {name: 'Nueva nota'}).waitFor({timeout: 20000});
  await s.page.getByRole('tab', {name: /^Actividad/}).click();
  await s.page.getByRole('tab', {name: /^Resumen/}).click();
  assert.equal(await s.page.getByRole('tab', {name: /^Resumen/}).getAttribute('aria-selected'), 'true');
  // «← Órdenes de trabajo» en una página abierta por enlace (sin entrada agregada) quita el registro sin salir del tablero.
  await s.page.getByTestId('orden-volver').click();
  await s.page.getByPlaceholder(BUSCAR_ORDENES).waitFor({timeout: 30000});
  assert.equal(consulta(s.page).registro, undefined);
  assert.equal(consulta(s.page).vista, undefined);
  assert.deepEqual(s.errores, []);
  await s.context.close();
});
