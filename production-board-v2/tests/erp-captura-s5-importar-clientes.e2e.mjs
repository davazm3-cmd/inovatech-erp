// Respuesta 25 del cuestionario de Captura (David, 2026-10-22): importar clientes desde Excel con filtro de seguridad.
// Configuración › Dentistas, clínicas y matrices › Importar clientes desde Excel: plantilla, archivo rechazado por el filtro
// (macros), vista previa con una fila mala (todo o nada) y carga correcta. Inicia sesión real en Keycloak. MODIFICA datos
// (da de alta clínicas SINTÉTICAS): solo corre con el arnés aislado. Uso (desde production-board-v2):
//   node dev/erp/entorno-prueba.mjs --caso s5_importar --web 3022 --api 3122 -- node --test --test-concurrency=1 tests/erp-captura-s5-importar-clientes.e2e.mjs
// Con NAVEGADOR=firefox corre en Firefox.
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {chromium, firefox} from 'playwright';
import {owner} from '../apps/api/test-erp/helpers.js';
import {ENCABEZADO, filaOk, libro, maliciosos} from './soporte/xlsx-sinteticos.mjs';

import {abrirModulo} from './_modulos.mjs';
if (!/^302[1-9]$/.test(process.env.ERP_WEB_PORT ?? '')) {
  throw new Error('Esta suite escribe datos: exige ERP_WEB_PORT 3021–3029 (la web del arnés aislado); 3020 es la aplicación de trabajo.');
}
const BASE = `http://127.0.0.1:${process.env.ERP_WEB_PORT}`;
const OIDC_PORT = String(process.env.ERP_OIDC_PORT || 58091);
const MOTOR = process.env.NAVEGADOR === 'firefox' ? firefox : chromium;
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
let browser;

before(async () => {browser = await MOTOR.launch();});
after(async () => {await browser?.close(); await owner.end();});

async function abrir() {
  const context = await browser.newContext({viewport: {width: 1500, height: 950}, locale: 'es-MX', acceptDownloads: true});
  const page = await context.newPage();
  const errores = [];
  page.on('pageerror', e => errores.push(String(e)));
  await page.goto(`${BASE}/`);
  await page.getByRole('button', {name: 'Iniciar sesión'}).click();
  await page.waitForURL(u => new URL(u).port === OIDC_PORT);
  await page.fill('#username', 'admin-lab');
  await page.fill('#password', 'Sintetico-local-123!');
  await page.click('#kc-login');
  await page.waitForURL(u => u.toString().startsWith(BASE));
  await page.waitForSelector('[data-testid="aviso-entorno"]', {timeout: 20000});
  await abrirModulo(page, 'Configuración');
  await page.getByRole('complementary').filter({has: page.getByPlaceholder('Buscar configuración…')})
    .getByRole('button', {name: 'Dentistas, clínicas y matrices', exact: true}).click();
  const seccion = page.getByTestId('importar-clientes');
  await seccion.waitFor({timeout: 20000});
  return {context, page, seccion, errores};
}
const subir = (seccion, nombre, buffer) => seccion.getByTestId('importar-clientes-archivo').setInputFiles({name: nombre, mimeType: XLSX, buffer});
const conteo = async (patron) => Number((await owner.query('SELECT count(*)::int AS n FROM customers WHERE display_name LIKE $1', [patron])).rows[0].n);

test('importar clientes: recuadro de nada precargado, plantilla, rechazo por macros, fila mala sin cargar y carga correcta', async () => {
  const {context, page, seccion, errores} = await abrir();
  try {
    // Recuadro de «nada precargado» de la sección.
    await page.getByTestId('aviso-datos-importar-clientes').waitFor({timeout: 10000});

    // Plantilla descargable.
    const [descarga] = await Promise.all([page.waitForEvent('download'), seccion.getByTestId('importar-clientes-plantilla').click()]);
    assert.match(descarga.suggestedFilename(), /\.xlsx$/);

    // Archivo con macros: el filtro lo rechaza con motivo claro y no crea nada.
    const macros = maliciosos().find(m => m.motivo === 'MACROS');
    await subir(seccion, macros.nombre, macros.contenido);
    await seccion.getByTestId('importar-clientes-validar').click();
    await seccion.getByTestId('importar-clientes-error').waitFor({timeout: 10000});
    assert.match(await seccion.getByTestId('importar-clientes-error').innerText(), /macro/i);
    assert.equal(await seccion.getByTestId('importar-clientes-cargar').isDisabled(), true);

    // Una fila mala (estado inválido): vista previa con el error por fila; no se puede confirmar.
    const malo = libro([ENCABEZADO, filaOk(901), filaOk(902, {1: 'inexistente'})]);
    await subir(seccion, 'con-error.xlsx', malo);
    await seccion.getByTestId('importar-clientes-validar').click();
    await seccion.getByTestId('importar-clientes-linea').first().waitFor({timeout: 10000});
    assert.equal(await seccion.locator('[data-estado="error"]').count(), 1);
    assert.equal(await seccion.getByTestId('importar-clientes-cargar').isDisabled(), true);
    assert.equal(await conteo('Clínica sintética 90%'), 0);

    // Archivo correcto: vista previa limpia y confirmación.
    await subir(seccion, 'bueno.xlsx', libro([ENCABEZADO, filaOk(911), filaOk(912)]));
    await seccion.getByTestId('importar-clientes-validar').click();
    await seccion.locator('[data-estado="ok"]').first().waitFor({timeout: 10000});
    assert.equal(await seccion.locator('[data-estado="error"]').count(), 0);
    await seccion.getByTestId('importar-clientes-cargar').click();
    await seccion.getByTestId('importar-clientes-aviso').waitFor({timeout: 20000});
    assert.match(await seccion.getByTestId('importar-clientes-aviso').innerText(), /2 clientes/);
    assert.equal(await conteo('Clínica sintética 91%'), 2);
    assert.deepEqual(errores, []);
  } finally {
    await context.close();
  }
});
