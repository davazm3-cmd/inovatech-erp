// Órdenes de trabajo (Fase 3 de paneles, David 2026-12-05): clic en una orden = panel ANGOSTO (vistazo rápido, `registro=<folio>`,
// reemplaza la entrada del historial); «Detalle completo» = PÁGINA completa (`registro=<folio>&vista=detalle`, agrega entrada) con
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
    assert.equal(consulta(s.page).vista, undefined, 'el panel no lleva vista=detalle');
    assert.equal(await largo(s.page), antes, 'abrir el panel no agrega entrada');
    await panel(s.page).getByText(folio).first().waitFor();
    await panel(s.page).getByRole('button', {name: 'Imprimir'}).waitFor();
    await panel(s.page).getByRole('button', {name: 'Producción'}).waitFor();
    await panel(s.page).getByTestId('detalle-completo').waitFor();
    await sinCortes(s.page, ancho);
    assert.deepEqual(s.errores, []);
    await s.context.close();
  });
}

// Vistazo «como Notion» (David, 2026-12-09): el panel no bloquea la lista. Sin sombra, un clic en otra orden cambia el panel sin
// cerrarlo, la lista queda completa a su izquierda y la otra orden también reemplaza la entrada del historial.
test('Con el panel abierto, un clic en otra orden de la lista cambia el panel sin cerrarlo', async () => {
  const s = await login('coordinador', 1444);
  await primerFolio(s.page);
  const filas = s.page.locator('table tbody tr');
  assert.ok(await filas.count() >= 2, 'hacen falta dos órdenes en la lista');
  const folioDe = async i => (await filas.nth(i).locator('td').first().innerText()).trim().split(/\s+/)[0];
  const [f1, f2] = [await folioDe(0), await folioDe(1)];
  const antes = await largo(s.page);
  await filas.nth(0).locator('td').first().click();
  await panel(s.page).getByText(f1).first().waitFor({timeout: 20000});
  assert.equal(await s.page.locator('[data-state="open"].fixed.inset-0').count(), 0, 'sin capa que oscurezca la lista');
  const celda = await filas.nth(1).locator('td').first().boundingBox();
  const caja = await panel(s.page).boundingBox();
  assert.ok(celda.x + celda.width <= caja.x, 'la lista queda a la izquierda del panel, sin taparse');
  await filas.nth(1).locator('td').first().click();
  await s.page.waitForFunction(f => new URL(location.href).searchParams.get('registro') === f, f2);
  await panel(s.page).getByText(f2).first().waitFor({timeout: 20000});
  assert.equal(await panel(s.page).count(), 1, 'sigue un solo panel abierto');
  assert.equal(await largo(s.page), antes, 'cambiar de orden no agrega entradas');
  await s.page.getByText('Entregado ≠ pagado').first().click();
  assert.equal(await panel(s.page).isVisible(), true, 'un clic afuera no cierra el panel');
  await s.page.keyboard.press('Escape');
  await panel(s.page).waitFor({state: 'hidden', timeout: 20000});
  assert.deepEqual(s.errores, []);
  await s.context.close();
});

test('«Detalle completo» abre la página con pestañas; recargar la conserva; «Atrás» regresa al panel y luego a la lista', async () => {
  const s = await login('coordinador');
  const folio = await primerFolio(s.page);
  await s.page.locator('table tbody tr').first().click();
  await panel(s.page).waitFor({timeout: 20000});
  const antes = await largo(s.page);
  for (const nombre of ['Imprimir', 'Producción']) assert.equal(await panel(s.page).getByRole('button', {name: nombre, exact: true}).count(), 1, `${nombre} en el panel`);
  const duplicarEnPanel = await panel(s.page).getByRole('button', {name: 'Duplicar', exact: true}).count();
  await panel(s.page).getByTestId('detalle-completo').click();
  await pagina(s.page).waitFor({timeout: 20000});
  await s.page.waitForFunction(() => new URL(location.href).searchParams.get('vista') === 'detalle');
  assert.equal(consulta(s.page).registro, folio, 'el folio sigue en la dirección');
  assert.equal(await largo(s.page), antes + 1, 'la página completa agrega una entrada');
  assert.equal(await panel(s.page).count(), 0, 'ya no está el panel');
  assert.equal(await s.page.getByRole('dialog').count(), 0, 'la página no es un diálogo');
  await pagina(s.page).getByText(folio).first().waitFor();
  // Las mismas acciones del panel están en el encabezado de la página (Duplicar solo si la orden se puede duplicar: igual en ambos).
  for (const nombre of ['Imprimir', 'Producción']) assert.equal(await pagina(s.page).getByRole('button', {name: nombre, exact: true}).count(), 1, `${nombre} en la página`);
  assert.equal(await pagina(s.page).getByRole('button', {name: 'Duplicar', exact: true}).count(), duplicarEnPanel, 'Duplicar: igual que en el panel');
  const pestanas = s.page.getByRole('tablist', {name: 'Secciones de la orden'}).getByRole('tab');
  const nombres = (await pestanas.allInnerTexts()).map(t => t.replace(/\d+$/, '').trim());
  for (const n of ['Resumen', 'Materiales', 'Actividad', 'Notas internas', 'Archivos', 'Chat']) assert.ok(nombres.some(t => t.startsWith(n)), `pestaña ${n} (${nombres})`);
  await s.page.getByTestId('orden-volver').waitFor();
  assert.match(await s.page.getByTestId('orden-volver').innerText(), /Órdenes de trabajo/);

  await recargar(s.page);
  await pagina(s.page).waitFor({timeout: 30000});
  assert.equal(consulta(s.page).registro, folio, 'recargar conserva la orden');
  assert.equal(consulta(s.page).vista, 'detalle', 'recargar conserva la página');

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

test('Una orden fuera de la lista (búsqueda que no la incluye) abre su página por enlace directo y recargar la conserva', async () => {
  const s = await login('coordinador');
  const folio = await primerFolio(s.page);
  // La búsqueda `q` deja la lista sin esa orden: se resuelve por su folio en el servidor, no se quita de la dirección.
  await s.page.goto(`${BASE}/?q=SinCoincidenciaZZ&registro=${folio}&vista=detalle`);
  await pagina(s.page).waitFor({timeout: 30000});
  await pagina(s.page).getByText(folio).first().waitFor();
  await s.page.waitForTimeout(1500);
  assert.equal(consulta(s.page).registro, folio);
  assert.equal(consulta(s.page).vista, 'detalle');
  await recargar(s.page);
  await pagina(s.page).waitFor({timeout: 30000});
  assert.equal(consulta(s.page).registro, folio, 'recargar conserva la orden');
  // Un folio que el servidor no conoce sí se quita.
  await s.page.goto(`${BASE}/?registro=NO-EXISTE-999&vista=detalle`);
  await s.page.getByPlaceholder(BUSCAR_ORDENES).waitFor({timeout: 30000});
  await s.page.waitForFunction(() => !new URL(location.href).searchParams.has('registro'), null, {timeout: 20000});
  assert.equal(consulta(s.page).vista, undefined);
  assert.deepEqual(s.errores, []);
  await s.context.close();
});

test('Con una pestaña de estado filtrada, una acción que cambia el estado no cierra la página: sigue abierta con el estado nuevo', async () => {
  const s = await login('admin-lab');
  // Busca, en las pestañas de estado, una orden que ofrezca «Cancelar orden» en su página.
  let hallada = null;
  for (const estado of ['en-proceso', 'aprobada', 'en-revision']) {
    await s.page.goto(`${BASE}/?estado=${estado}`);
    await s.page.getByPlaceholder(BUSCAR_ORDENES).waitFor({timeout: 30000});
    await s.page.waitForTimeout(800);
    const folios = [];
    for (const t of (await s.page.locator('table tbody tr td:first-child').allInnerTexts()).slice(0, 6)) folios.push(t.trim().split(/\s+/)[0]);
    for (const f of folios.filter(Boolean)) {
      await s.page.goto(`${BASE}/?estado=${estado}&registro=${f}&vista=detalle`);
      await pagina(s.page).waitFor({timeout: 30000});
      const boton = s.page.getByTestId('cancelar-orden');
      await boton.waitFor({timeout: 4000}).catch(() => {});
      if (await boton.count()) { hallada = {estado, folio: f}; break; }
    }
    if (hallada) break;
  }
  assert.ok(hallada, 'las semillas tienen una orden en proceso, aprobada o en revisión que se pueda cancelar desde la página');
  await s.page.getByTestId('cancelar-orden').click();
  const dialogo = s.page.getByTestId('cancelar-orden-dialogo');
  await dialogo.getByLabel('Motivo').fill('Prueba de la página de la orden (e2e)');
  await dialogo.getByTestId('cancelar-orden-confirmar').click();
  await s.page.locator('[data-sonner-toast]').getByText(`${hallada.folio} cancelada`).first().waitFor({timeout: 20000});
  // La orden ya no pertenece a esa pestaña, pero la página sigue abierta y muestra su estado nuevo.
  await s.page.waitForTimeout(2500);
  assert.equal(await pagina(s.page).count(), 1, 'la página sigue abierta');
  assert.equal(consulta(s.page).registro, hallada.folio);
  assert.equal(consulta(s.page).vista, 'detalle');
  assert.equal(consulta(s.page).estado, hallada.estado, 'la pestaña de estado no cambió');
  await pagina(s.page).getByText(/Cancelada/).first().waitFor({timeout: 20000});
  assert.equal(await s.page.getByTestId('cancelar-orden').count(), 0, 'ya no se ofrece cancelarla otra vez');
  assert.deepEqual(s.errores, []);
  await s.context.close();
});

test('Un rol sin acceso a las órdenes (mensajero) no ve la orden por enlace directo y el registro se quita de la dirección', async () => {
  const c = await login('coordinador');
  const folio = await primerFolio(c.page);
  await c.context.close();
  const s = await login('mensajero');
  // `registro` es de la pantalla donde se abre: se pide la de Órdenes de trabajo, que este rol no ve.
  await s.page.goto(`${BASE}/?modulo=ordenes&registro=${folio}&vista=detalle`);
  await s.page.waitForFunction(() => !new URL(location.href).searchParams.has('registro'), null, {timeout: 30000})
    .catch(e => { throw new Error(`la dirección conservó el registro: ${s.page.url()} (${e.message})`); });
  assert.equal(consulta(s.page).vista, undefined, 'se quita también la vista');
  assert.equal(await pagina(s.page).count(), 0, 'la página de la orden no se muestra');
  assert.equal(await panel(s.page).count(), 0, 'ni el panel');
  assert.equal(await s.page.getByText(folio, {exact: true}).count(), 0, 'ni el folio en pantalla');
  assert.deepEqual(s.errores, []);
  await s.context.close();
});

test('Una acción funciona en la página: Notas internas muestra su cuerpo y «Atrás» después sigue regresando', async () => {
  const s = await login('coordinador');
  const folio = await primerFolio(s.page);
  await s.page.goto(`${BASE}/?registro=${folio}&vista=detalle`);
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
