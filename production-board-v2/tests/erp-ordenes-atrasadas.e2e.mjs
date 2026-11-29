// Hoja de ruta, rama 1 (fix/ordenes-atrasadas, David 2026-10-20) en el navegador: Órdenes de trabajo marca «N días de atraso»
// (siempre en rojo) en las órdenes abiertas con compromiso vencido y «N días por aceptar» en las que esperan aceptación; el
// filtro «Solo atrasadas» del popover deja solo las atrasadas y muestra su contador; el detalle lleva la fila «Plazo». Sin el
// ajuste «Alerta de órdenes por aceptar» la antigüedad de «Por aceptar» no se resalta; al guardarlo en Configuración con un
// umbral alcanzado, sí. Técnico (sin economía) ve las mismas marcas.
// Inicia sesión real en Keycloak. MODIFICA datos: captura y aprueba órdenes con los comandos reales (app en proceso sobre la
// misma base) y fija compromiso, entrega y antigüedad del envío con SQL de dueño. Solo corre con el arnés aislado. Uso (desde
// production-board-v2):
//   env ERP_COMPOSE_PROJECT=<proyecto> ERP_DB_PORT=<pg> ERP_OIDC_PORT=<oidc> node dev/erp/entorno-prueba.mjs \
//     --caso ordenes_atrasadas_ui --web 3027 --api 3127 -- node --test --test-concurrency=1 tests/erp-ordenes-atrasadas.e2e.mjs
// Con NAVEGADOR=firefox corre en Firefox (el navegador de David).
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {chromium, firefox} from 'playwright';
import {nuevaApp, cliente, sesion, capturarOrden, aprobarOrden, owner, config} from '../apps/api/test-erp/helpers.js';

import {BUSCAR_TABLERO} from './_produccion.mjs';
import {abrirModulo} from './_modulos.mjs';
if (!/^302[1-9]$/.test(process.env.ERP_WEB_PORT ?? '')) {
  throw new Error('Esta suite escribe datos: exige ERP_WEB_PORT 3021–3029 (la web del arnés aislado); 3020 es la aplicación de trabajo.');
}
const BASE = `http://127.0.0.1:${process.env.ERP_WEB_PORT}`;
const OIDC_PORT = String(process.env.ERP_OIDC_PORT || 58091);
const MOTOR = process.env.NAVEGADOR === 'firefox' ? firefox : chromium;
const ETIQUETA = 'ATRASO-UI';
let app, http, browser, hoy;
const O = {};
const uno = async (sql, args = []) => (await owner.query(sql, args)).rows[0];

before(async () => {
  app = await nuevaApp({dispatcher: false});
  http = cliente(app);
  const [recepcion, coordinador] = await Promise.all(['recepcion', 'coordinador'].map(sesion));
  hoy = (await uno('SELECT (clock_timestamp() AT TIME ZONE $1)::date::text AS d', [config.laboratoryTimezone])).d;
  const dia = (n) => {const d = new Date(`${hoy}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10);};
  const fijar = (id, fecha) => owner.query('UPDATE order_admin SET committed_due_date=$3,revision=revision+1 WHERE laboratory_id=$1 AND order_id=$2',
    [config.labId, id, fecha]);
  for (const k of ['atrasada', 'aTiempo', 'entregada']) {
    O[k] = {id: (await capturarOrden(http, recepcion, {patient: `${ETIQUETA} ${k} · SINTÉTICO`})).orderId};
    await aprobarOrden(http, coordinador, O[k].id);
  }
  O.porAceptar = {id: (await capturarOrden(http, recepcion, {patient: `${ETIQUETA} porAceptar · SINTÉTICO`})).orderId};
  await fijar(O.atrasada.id, dia(-3));
  await fijar(O.aTiempo.id, dia(4));
  await fijar(O.entregada.id, dia(-2));
  await owner.query('UPDATE order_admin SET delivered_at=clock_timestamp(),revision=revision+1 WHERE laboratory_id=$1 AND order_id=$2',
    [config.labId, O.entregada.id]);
  const c = await owner.connect();
  try {
    await c.query('BEGIN'); await c.query('SET LOCAL session_replication_role=replica');
    await c.query("UPDATE orders SET submitted_at=now()-interval '4 days' WHERE laboratory_id=$1 AND id=$2", [config.labId, O.porAceptar.id]);
    await c.query('COMMIT');
  } catch (e) {await c.query('ROLLBACK'); throw e;} finally {c.release();}
  for (const o of Object.values(O)) o.folio = (await uno('SELECT folio FROM order_admin WHERE laboratory_id=$1 AND order_id=$2', [config.labId, o.id])).folio;
  // Punto de partida: el ajuste sin valor. La semilla de ejemplo ya trae 1 día (decisión de David del 2026-10-22); se retira para
  // probar el estado de fábrica de la instalación real, que no lo siembra.
  const d = await owner.connect();
  try {
    await d.query('BEGIN'); await d.query('SET LOCAL session_replication_role=replica');
    await d.query("DELETE FROM settings_current WHERE laboratory_id=$1 AND scope='ordenes.alertas'", [config.labId]);
    await d.query("DELETE FROM settings_versions WHERE laboratory_id=$1 AND scope='ordenes.alertas'", [config.labId]);
    await d.query('COMMIT');
  } catch (e) {await d.query('ROLLBACK'); throw e;} finally {d.release();}
  assert.equal(await uno("SELECT 1 AS x FROM settings_current WHERE laboratory_id=$1 AND scope='ordenes.alertas'", [config.labId]), undefined);
  browser = await MOTOR.launch();
});
after(async () => {await browser?.close(); await app?.close(); await owner.end();});

async function login(usuario) {
  const context = await browser.newContext({viewport: {width: 1500, height: 950}, locale: 'es-MX'});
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
  page.on('response', r => {if (r.url().includes('/api/v1/') && r.status() >= 400) errores.push(`http ${r.status()} ${r.url().replace(BASE, '')}`);});
  return {context, page, errores};
}
const texto = async (locator) => (await locator.innerText()).replace(/\s+/g, ' ').trim();
const filas = page => page.locator('table tbody tr');
const fila = (page, folio) => filas(page).filter({hasText: folio}).first();
const foliosVisibles = async page => (await filas(page).locator('td:first-child').allInnerTexts()).map(t => t.trim()).sort();
const buscar = (page, q) => page.getByPlaceholder(BUSCAR_TABLERO).fill(q);
const marca = (locator, tipo) => locator.getByTestId(tipo === 'atraso' ? 'orden-dias-atraso' : 'orden-dias-por-aceptar');

async function comprobarMarcas(page, alertaPorAceptar) {
  await buscar(page, ETIQUETA);
  await fila(page, O.atrasada.folio).waitFor({timeout: 20000});
  const atraso = marca(fila(page, O.atrasada.folio), 'atraso');
  assert.equal(await texto(atraso), '3 días de atraso');
  assert.equal(await atraso.getAttribute('data-alerta'), 'si');
  const espera = marca(fila(page, O.porAceptar.folio), 'por-aceptar');
  assert.equal(await texto(espera), '4 días por aceptar');
  assert.equal(await espera.getAttribute('data-alerta'), alertaPorAceptar);
  for (const k of ['aTiempo', 'entregada']) {
    const f = fila(page, O[k].folio);
    await f.waitFor();
    assert.equal(await marca(f, 'atraso').count(), 0, `${k} sin atraso`);
    assert.equal(await marca(f, 'por-aceptar').count(), 0, `${k} sin espera`);
  }
}

test('Órdenes: marcas de atraso y de «Por aceptar», filtro y contador de atrasadas, y fila «Plazo» en el detalle', async () => {
  const {context, page, errores} = await login('admin-lab');
  await comprobarMarcas(page, 'no');

  // El contador del popover es el del servidor; el filtro deja solo la atrasada de las cuatro.
  const servidor = await page.evaluate(async () => (await (await fetch('/api/v1/tablero/ordenes')).json()).items.filter(o => o.dias_atraso != null).length);
  await page.getByRole('button', {name: 'Filtros adicionales'}).click();
  await page.getByText(`Atrasadas · ${servidor}`, {exact: true}).waitFor();
  await page.getByTestId('filtro-atrasadas').click();
  await page.keyboard.press('Escape');
  await page.waitForFunction((n) => document.querySelectorAll('table tbody tr').length === n, 1);
  assert.deepEqual(await foliosVisibles(page), [O.atrasada.folio]);
  // Sin la búsqueda, todas las visibles llevan marca de atraso.
  await buscar(page, '');
  await page.waitForFunction((n) => document.querySelectorAll('table tbody tr').length === n, servidor);
  assert.equal(await page.locator('table tbody tr [data-testid="orden-dias-atraso"]').count(), servidor);
  await page.getByRole('button', {name: 'Filtros adicionales'}).click();
  await page.getByTestId('filtro-atrasadas').click();
  await page.keyboard.press('Escape');

  // Detalle: fila «Plazo» con la misma marca.
  await buscar(page, ETIQUETA);
  await fila(page, O.atrasada.folio).click();
  const det = page.getByRole('dialog').filter({hasText: O.atrasada.folio});
  await det.getByText('Progreso productivo').first().waitFor({timeout: 20000});
  assert.equal(await texto(det.getByTestId('orden-dias-atraso')), '3 días de atraso');
  await det.getByText('Plazo', {exact: true}).waitFor();
  assert.deepEqual(errores, []);
  await context.close();
});

test('Configuración «Alerta de órdenes por aceptar»: sin valor no resalta; con umbral alcanzado, sí', async () => {
  const {context, page, errores} = await login('admin-lab');
  await abrirModulo(page, 'Configuración');
  await page.getByRole('navigation', {name: 'Categorías de configuración'}).getByRole('button', {name: 'Captura de órdenes'}).click();
  const seccion = page.locator('[data-scope="ordenes.alertas"]');
  await seccion.waitFor({timeout: 20000});
  const campo = seccion.getByLabel('Días en «Por aceptar» antes de avisar');
  assert.equal(await campo.inputValue(), '', 'sin valor de fábrica');
  await campo.fill('3');
  await page.getByLabel('Motivo del cambio').fill('Umbral sintético de la prueba de atrasadas');
  await page.getByRole('button', {name: 'Guardar cambios'}).click();
  await page.getByText('Configuración guardada').first().waitFor({timeout: 10000});
  const guardado = await uno("SELECT v.payload FROM settings_current c JOIN settings_versions v USING (laboratory_id,scope,revision) WHERE c.laboratory_id=$1 AND c.scope='ordenes.alertas'",
    [config.labId]);
  assert.deepEqual(guardado.payload, {dias_por_aceptar: 3});

  await page.goto(`${BASE}/`);
  await page.waitForSelector('[data-testid="aviso-entorno"]', {timeout: 30000});
  await comprobarMarcas(page, 'si');
  assert.deepEqual(errores, []);
  await context.close();

  // Técnico, sin economía ni Configuración: mismas marcas y la misma alerta.
  const tec = await login('tecnico');
  await comprobarMarcas(tec.page, 'si');
  assert.deepEqual(tec.errores, []);
  await tec.context.close();
});
