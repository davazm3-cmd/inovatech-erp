// Configuración › borradores sin guardar y la barra superior (lib/guardaSalida.js). Cambiar de módulo desde la barra con un
// borrador abre la misma confirmación que los botones propios de Configuración: «Cancelar» se queda con el borrador intacto
// y «Descartar y salir» cambia de módulo. Sin borradores, la barra cambia de módulo sin preguntar, y al salir de
// Configuración la guarda se retira: entre los demás módulos no se pregunta. A ancho de teléfono, el panel lateral (que en
// Configuración solo lleva a sus categorías) y la barra también preguntan. «← Órdenes» también pregunta (la guarda está
// dentro de irA); la barra ejecutiva y sus indicadores solo se muestran en Producción.
// Solo con el arnés aislado:
//   node dev/erp/entorno-prueba.mjs --caso config_barra -- node --test tests/configuracion-barra-guarda.e2e.mjs
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {abrirModulo} from './_modulos.mjs';
import {PASSWORD_SINTETICA} from '../apps/api/src/semillas/identidades.js';

const env = process.env;
if (!/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(env.ERP_DB_NAME || '')) throw new Error('Exige ERP_DB_NAME=innovatech_erp_local_test_<caso>.');
if (!/^302[1-9]$/.test(env.ERP_WEB_PORT ?? '')) throw new Error('Exige ERP_WEB_PORT 3021–3029 (la web del arnés aislado).');
const BASE = `http://127.0.0.1:${env.ERP_WEB_PORT}`;
const OIDC_PORT = String(env.ERP_OIDC_PORT || 58091);
const INTERRUPTOR = 'Mostrar entregadas en el tablero';

let browser;
before(async () => {browser = await chromium.launch();});
after(async () => {await browser?.close();});

// Sesión de admin-lab en Configuración › Estaciones y rutas, con la sección «Reglas del tablero» cargada.
async function enConfiguracion({telefono = false} = {}) {
  const context = await browser.newContext({viewport: telefono ? {width: 390, height: 844} : {width: 1500, height: 950}, locale: 'es-MX'});
  const page = await context.newPage();
  const errores = [];
  page.on('pageerror', e => errores.push(e.message));
  await page.goto(`${BASE}/`);
  await page.getByRole('button', {name: 'Iniciar sesión'}).click();
  await page.waitForURL(u => new URL(u).port === OIDC_PORT);
  await page.fill('#username', 'admin-lab');
  await page.fill('#password', PASSWORD_SINTETICA);
  await page.click('#kc-login');
  await page.waitForURL(u => u.toString().startsWith(BASE));
  if (telefono) await page.goto(`${BASE}/?modulo=configuracion&pestana=estaciones`);
  else {
    await page.goto(`${BASE}/?modulo=configuracion`);
    await page.getByRole('complementary').filter({has: page.getByPlaceholder('Buscar configuración…')})
      .getByRole('button', {name: 'Estaciones y rutas', exact: true}).click();
  }
  const tablero = page.getByRole('region', {name: 'Reglas del tablero'});
  await tablero.locator('[data-scope]').waitFor({timeout: 30000});
  return {context, page, errores, interruptor: tablero.getByRole('switch', {name: INTERRUPTOR}), modulo: name => abrirModulo(page, name)};
}
const modulo = page => new URL(page.url()).searchParams.get('modulo');
const confirmacion = page => page.getByRole('alertdialog', {name: 'Cambios sin guardar'});

test('con un borrador, la barra superior pregunta: Cancelar lo conserva y «Descartar y salir» cambia de módulo', {timeout: 120000}, async () => {
  const {context, page, errores, interruptor, modulo: boton} = await enConfiguracion();
  try {
    const inicial = await interruptor.getAttribute('aria-checked');
    await interruptor.click();
    await page.getByRole('region', {name: 'Cambios sin guardar'}).waitFor();

    await boton('Producción');
    await confirmacion(page).waitFor();
    assert.equal(modulo(page), 'configuracion', 'no sale mientras pregunta');
    await confirmacion(page).getByRole('button', {name: 'Cancelar'}).click();
    await confirmacion(page).waitFor({state: 'hidden'});
    assert.equal(modulo(page), 'configuracion', 'Cancelar se queda en Configuración');
    assert.notEqual(await interruptor.getAttribute('aria-checked'), inicial, 'el borrador sigue');

    await boton('Producción');
    await confirmacion(page).getByRole('button', {name: 'Descartar y salir'}).click();
    await page.waitForURL(u => new URL(u).searchParams.get('modulo') === 'produccion');
    assert.equal(await confirmacion(page).count(), 0);
    assert.deepEqual(errores, []);
  } finally {await context.close();}
});

// Hueco del #203 (ERP-PENDIENTES): la guarda va dentro de irA, así que la barra de arriba y «← Órdenes» también preguntan,
// y una sola vez: al confirmar, la salida ya no vuelve a pasar por la guarda. Desde el rediseño de Órdenes (2026-11-27) los
// indicadores de la barra ejecutiva solo se muestran en Producción: en Configuración no hay ninguno que pulsar.
test('con un borrador, la barra de arriba y «← Órdenes» también preguntan, una sola vez', {timeout: 120000}, async () => {
  const {context, page, errores, interruptor, modulo: boton} = await enConfiguracion();
  try {
    await interruptor.click();
    await page.getByRole('region', {name: 'Cambios sin guardar'}).waitFor();
    assert.equal(await page.locator('[role="region"][aria-label="Barra ejecutiva de flujo"]').count(), 0, 'sin barra ejecutiva fuera de Producción');

    await boton('Producción');
    await confirmacion(page).waitFor();
    assert.equal(modulo(page), 'configuracion', 'no sale mientras pregunta');
    await confirmacion(page).getByRole('button', {name: 'Cancelar'}).click();
    await confirmacion(page).waitFor({state: 'hidden'});
    assert.equal(modulo(page), 'configuracion', 'Cancelar se queda en Configuración');

    await page.getByTestId('modulo-volver').click();
    await confirmacion(page).waitFor();
    await confirmacion(page).getByRole('button', {name: 'Descartar y salir'}).click();
    await page.waitForURL(u => new URL(u).searchParams.get('modulo') !== 'configuracion');
    await page.waitForTimeout(500);
    assert.equal(await confirmacion(page).count(), 0, 'no vuelve a preguntar');
    assert.notEqual(modulo(page), 'configuracion');
    assert.deepEqual(errores, []);
  } finally {await context.close();}
});

test('sin borradores, la barra superior cambia de módulo sin preguntar', {timeout: 120000}, async () => {
  const {context, page, errores, modulo: boton} = await enConfiguracion();
  try {
    await boton('Producción');
    await page.waitForURL(u => new URL(u).searchParams.get('modulo') === 'produccion');
    assert.equal(await confirmacion(page).count(), 0, 'sin confirmación');
    assert.deepEqual(errores, []);
  } finally {await context.close();}
});

test('al salir de Configuración la guarda se retira: entre otros módulos la barra no pregunta', {timeout: 120000}, async () => {
  const {context, page, errores, interruptor, modulo: boton} = await enConfiguracion();
  try {
    await interruptor.click();
    await page.getByRole('region', {name: 'Cambios sin guardar'}).waitFor();
    await boton('Producción');
    await confirmacion(page).getByRole('button', {name: 'Descartar y salir'}).click();
    await page.waitForURL(u => new URL(u).searchParams.get('modulo') === 'produccion');
    for (const [nombre, id] of [['Inventarios', 'inventarios'], ['Dentistas', 'dentistas'], ['Producción', 'produccion']]) {
      await boton(nombre);
      await page.waitForURL(u => new URL(u).searchParams.get('modulo') === id);
      assert.equal(await confirmacion(page).count(), 0, `sin confirmación al ir a ${nombre}`);
    }
    assert.deepEqual(errores, []);
  } finally {await context.close();}
});

test('a ancho de teléfono: el panel lateral y la barra preguntan con un borrador', {timeout: 120000}, async () => {
  const {context, page, errores, interruptor, modulo: boton} = await enConfiguracion({telefono: true});
  try {
    const inicial = await interruptor.getAttribute('aria-checked');
    await interruptor.click();
    await page.getByRole('region', {name: 'Cambios sin guardar'}).waitFor();
    // Panel lateral: en Configuración solo lleva a sus categorías, que pasan por la misma confirmación.
    await page.getByRole('button', {name: 'Abrir menú'}).click();
    const panel = page.getByRole('dialog', {name: 'Panel del laboratorio'});
    await panel.getByRole('button', {name: 'Seguridad y auditoría', exact: true}).click();
    await confirmacion(page).waitFor();
    await confirmacion(page).getByRole('button', {name: 'Cancelar'}).click();
    await confirmacion(page).waitFor({state: 'hidden'});
    if (await panel.isVisible()) await page.keyboard.press('Escape');
    await panel.waitFor({state: 'hidden'});
    assert.notEqual(await interruptor.getAttribute('aria-checked'), inicial, 'el borrador sigue tras Cancelar');
    // Barra de módulos a ancho de teléfono.
    await boton('Producción');
    await confirmacion(page).getByRole('button', {name: 'Descartar y salir'}).click();
    await page.waitForURL(u => new URL(u).searchParams.get('modulo') === 'produccion');
    assert.deepEqual(errores, []);
  } finally {await context.close();}
});
