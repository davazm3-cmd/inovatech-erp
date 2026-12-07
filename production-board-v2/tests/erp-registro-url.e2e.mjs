// Registro abierto en la dirección (enmienda acotada de H-45, David 2026-12-05; docs/ERP-GUIA-MODULOS.md), en el navegador con
// inicio de sesión real en Keycloak:
//  · Panel (Órdenes): `registro=<folio>` en la dirección; recargar lo conserva; Esc lo cierra y quita `registro`; abrirlo reemplaza
//    la entrada del historial (no agrega); la pestaña de estado vive en `estado=` y sobrevive a recargar.
//  · Página completa (Inventarios): abrir la ficha agrega una entrada y pone `registro=<código>`; recargar la conserva; «Atrás»
//    regresa a la lista sin `registro`.
//  · Un registro que no existe se quita de la dirección; un módulo que la sesión no ve cae en su inicio; cambiar de módulo descarta
//    el registro.
// Solo lectura (datos de las semillas de ejemplo). Con el arnés aislado, desde production-board-v2:
//   node --env-file-if-exists=.env dev/erp/entorno-prueba.mjs --caso <c> --web 3028 --api 3128 -- \
//     node --test --test-concurrency=1 tests/erp-registro-url.e2e.mjs
// Con NAVEGADOR=firefox corre en Firefox.
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {chromium, firefox} from 'playwright';
import {abrirModulo, tieneModulo, esperarVistaInventarios} from './_modulos.mjs';
import {BUSCAR_ORDENES} from './_produccion.mjs';

if (!/^302[1-9]$/.test(process.env.ERP_WEB_PORT ?? '')) {
  throw new Error('Exige ERP_WEB_PORT 3021–3029 (la web del arnés aislado); 3020 es la aplicación de trabajo.');
}
const BASE = `http://127.0.0.1:${process.env.ERP_WEB_PORT}`;
const OIDC_PORT = String(process.env.ERP_OIDC_PORT || 58091);
const MOTOR = process.env.NAVEGADOR === 'firefox' ? firefox : chromium;
let browser;
before(async () => {browser = await MOTOR.launch();});
after(async () => {await browser?.close();});

async function login(usuario, {ruta = '/'} = {}) {
  const context = await browser.newContext({viewport: {width: 1500, height: 950}, locale: 'es-MX'});
  const page = await context.newPage();
  const errores = [];
  page.on('pageerror', e => errores.push(String(e)));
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
const largo = page => page.evaluate(() => history.length);
const recargar = async page => {
  await page.reload();
  await page.waitForSelector('[data-testid="aviso-entorno"]', {timeout: 30000});
};
const sinRegistro = page => page.waitForFunction(() => !new URL(location.href).searchParams.has('registro'), null, {timeout: 20000});
const filasOrdenes = page => page.locator('table tbody tr');
const panelOrden = (page, folio) => page.getByRole('dialog').filter({hasText: folio});
async function primerFolio(page) {
  await page.getByPlaceholder(BUSCAR_ORDENES).waitFor({timeout: 30000});
  await filasOrdenes(page).first().waitFor({timeout: 30000});
  const texto = await filasOrdenes(page).first().locator('td').first().innerText();
  const folio = texto.trim().split(/\s+/)[0];
  assert.match(folio, /^[A-Za-z0-9._:-]{1,64}$/, `folio legible de la primera orden («${texto}»)`);
  return folio;
}
const tarjetas = page => page.getByTestId('inv-art-tarjeta');
async function primerArticulo(page) {
  await tarjetas(page).first().waitFor({timeout: 30000});
  const boton = tarjetas(page).first();
  const codigo = (await boton.locator('span').first().innerText()).trim();
  assert.match(codigo, /^[A-Za-z0-9._:-]{1,64}$/, `código legible del primer artículo («${codigo}»)`);
  return {boton, codigo};
}

test('Órdenes (panel): abrir pone registro=<folio> sin agregar entrada; recargar lo conserva; Esc lo cierra y quita registro', async () => {
  const s = await login('coordinador');
  const folio = await primerFolio(s.page);
  assert.equal(consulta(s.page).registro, undefined, 'la lista no trae registro');
  const antes = await largo(s.page);
  await filasOrdenes(s.page).first().click();
  await panelOrden(s.page, folio).waitFor({timeout: 20000});
  await s.page.waitForFunction(f => new URL(location.href).searchParams.get('registro') === f, folio);
  assert.equal(consulta(s.page).registro, folio);
  assert.equal(await largo(s.page), antes, 'abrir un panel reemplaza la entrada del historial (no agrega)');

  await recargar(s.page);
  await panelOrden(s.page, folio).waitFor({timeout: 20000});
  assert.equal(consulta(s.page).registro, folio, 'recargar conserva el registro');

  await s.page.keyboard.press('Escape');
  await panelOrden(s.page, folio).waitFor({state: 'hidden', timeout: 20000});
  await sinRegistro(s.page);
  assert.equal(consulta(s.page).registro, undefined);
  assert.deepEqual(s.errores, []);
  await s.context.close();
});

test('Órdenes (estado): elegir «En proceso» pone estado= en la dirección y recargar lo conserva', async () => {
  const s = await login('coordinador');
  await s.page.getByPlaceholder(BUSCAR_ORDENES).waitFor({timeout: 30000});
  const grupo = s.page.getByRole('group', {name: 'Estado de la orden'});
  await grupo.getByRole('button', {name: /^En proceso/}).click();
  await s.page.waitForFunction(() => new URL(location.href).searchParams.get('estado') === 'en-proceso');
  assert.equal(consulta(s.page).estado, 'en-proceso');
  const url0 = s.page.url();
  await recargar(s.page);
  await s.page.getByPlaceholder(BUSCAR_ORDENES).waitFor({timeout: 30000});
  const linea = [];
  for (let i = 0; i < 6; i++) { linea.push(s.page.url()); await s.page.waitForTimeout(500); }
  assert.equal(consulta(s.page).estado, 'en-proceso', `recargar conserva el estado (antes ${url0}; después ${JSON.stringify(linea)})`);
  assert.equal(await s.page.getByRole('group', {name: 'Estado de la orden'}).getByRole('button', {name: /^En proceso/}).getAttribute('aria-pressed'), 'true');
  assert.deepEqual(s.errores, []);
  await s.context.close();
});

test('Inventarios (página): abrir la ficha agrega entrada y pone registro=<código>; recargar la conserva; Atrás regresa a la lista', async () => {
  const s = await login('almacen', {ruta: '/?modulo=inventarios&pestana=existencias'});
  await esperarVistaInventarios(s.page, 'existencias', 30000);
  const {boton, codigo} = await primerArticulo(s.page);
  const antes = await largo(s.page);
  await boton.click();
  await s.page.getByTestId('inv-art-pagina').waitFor({timeout: 20000});
  await s.page.waitForFunction(c => new URL(location.href).searchParams.get('registro') === c, codigo);
  assert.equal(consulta(s.page).registro, codigo);
  assert.equal(await largo(s.page), antes + 1, 'abrir una página completa agrega una entrada');

  await recargar(s.page);
  await s.page.getByTestId('inv-art-pagina').waitFor({timeout: 20000});
  assert.equal(consulta(s.page).registro, codigo, 'recargar conserva la ficha');

  await s.page.goBack();
  await tarjetas(s.page).first().waitFor({timeout: 20000});
  assert.equal(await s.page.getByTestId('inv-art-pagina').count(), 0, 'Atrás regresa a la lista');
  assert.equal(consulta(s.page).registro, undefined);
  assert.equal(consulta(s.page).modulo, 'inventarios');
  assert.deepEqual(s.errores, []);
  await s.context.close();
});

test('Registro inexistente: Inventarios y Órdenes terminan en la lista y sin registro en la dirección', async () => {
  const a = await login('almacen', {ruta: '/?modulo=inventarios&pestana=existencias&registro=NO-EXISTE-999'});
  await sinRegistro(a.page);
  await tarjetas(a.page).first().waitFor({timeout: 30000});
  assert.equal(await a.page.getByTestId('inv-art-pagina').count(), 0);
  assert.equal(consulta(a.page).registro, undefined);
  assert.deepEqual(a.errores, []);
  await a.context.close();

  const o = await login('coordinador', {ruta: '/?registro=NO-EXISTE-999'});
  await o.page.getByPlaceholder(BUSCAR_ORDENES).waitFor({timeout: 30000});
  await sinRegistro(o.page);
  assert.equal(await o.page.getByRole('dialog').count(), 0, 'no queda un panel abierto');
  assert.equal(consulta(o.page).registro, undefined);
  assert.deepEqual(o.errores, []);
  await o.context.close();
});

test('Rol sin permiso: quien no ve Inventarios no abre la ficha por la dirección y cae en su inicio', async () => {
  const s = await login('mensajero', {ruta: '/?modulo=inventarios&pestana=existencias&registro=PRB-ADHE'});
  assert.equal(await tieneModulo(s.page, 'Inventarios'), false, 'El mensajero no ve Inventarios');
  await s.page.waitForTimeout(1500);
  assert.equal(await s.page.getByTestId('inv-art-pagina').count(), 0, 'no se ve la ficha');
  assert.equal(await s.page.getByTestId('barra-pestanas-inventarios').count(), 0, 'ni el módulo');
  assert.notEqual(consulta(s.page).modulo, 'inventarios', 'cae en su inicio');
  assert.deepEqual(s.errores, []);
  await s.context.close();
});

test('Cambiar de módulo desde un registro abierto: la dirección nueva no lleva registro', async () => {
  const s = await login('coordinador', {ruta: '/?modulo=inventarios&pestana=existencias'});
  await esperarVistaInventarios(s.page, 'existencias', 30000);
  const {boton, codigo} = await primerArticulo(s.page);
  await boton.click();
  await s.page.waitForFunction(c => new URL(location.href).searchParams.get('registro') === c, codigo);
  await abrirModulo(s.page, 'Órdenes de trabajo');
  await s.page.waitForFunction(() => new URL(location.href).searchParams.get('modulo') !== 'inventarios');
  await sinRegistro(s.page);
  await s.page.getByPlaceholder(BUSCAR_ORDENES).waitFor({timeout: 30000});
  assert.equal(consulta(s.page).registro, undefined);
  assert.equal(await s.page.getByTestId('inv-art-pagina').count(), 0);
  assert.deepEqual(s.errores, []);
  await s.context.close();
});

test('Órdenes (búsqueda): un folio viaja como q=<folio>; recargar lo conserva; «Juan Pérez» (con espacio) quita q', async () => {
  const s = await login('coordinador');
  const folio = await primerFolio(s.page);
  const cuadro = s.page.getByPlaceholder(BUSCAR_ORDENES);
  await cuadro.fill(folio);
  await s.page.waitForFunction(f => new URL(location.href).searchParams.get('q') === f, folio, {timeout: 20000});
  assert.equal(consulta(s.page).q, folio);

  await recargar(s.page);
  await cuadro.waitFor({timeout: 30000});
  assert.equal(await cuadro.inputValue(), folio, 'recargar conserva el texto del cuadro');
  assert.equal(consulta(s.page).q, folio);

  await cuadro.fill('Juan Pérez');
  await s.page.waitForFunction(() => !new URL(location.href).searchParams.has('q'), null, {timeout: 20000});
  assert.equal(consulta(s.page).q, undefined, 'con espacio, q no viaja');
  assert.equal(await cuadro.inputValue(), 'Juan Pérez', 'el cuadro conserva lo escrito');
  assert.deepEqual(s.errores, []);
  await s.context.close();
});
