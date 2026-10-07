// AUD-25 en el navegador (perfil erp): el ingreso neto es el mismo en Finanzas › Rentabilidad por orden, Dentistas ›
// Estadísticas e Inteligencia, y las órdenes canceladas se muestran aparte («Canceladas en el periodo») en las tres vistas,
// con las cifras del servidor. Inicia sesión real en Keycloak. MODIFICA datos: crea una orden SINTÉTICA, la aprueba y la
// cancela con los comandos reales (app en proceso sobre la misma base), así que solo corre con el arnés aislado. Uso (desde
// production-board-v2):
//   env ERP_COMPOSE_PROJECT=labden-erp-dev ERP_DB_PORT=55442 ERP_OIDC_PORT=58092 node dev/erp/entorno-prueba.mjs --caso <c> \
//     --web 3026 --api 3126 -- node --test --test-concurrency=1 tests/erp-ingreso-neto.e2e.mjs
// Con INGRESO_CAPTURAS=<carpeta> guarda una captura de cada vista revisada.
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {mkdirSync} from 'node:fs';
import {join} from 'node:path';
import {chromium} from 'playwright';
import {nuevaApp, cliente, sesion, capturarOrden, aprobarOrden, owner, config} from '../apps/api/test-erp/helpers.js';

if (!/^302[1-9]$/.test(process.env.ERP_WEB_PORT ?? '')) {
  throw new Error('Esta suite escribe datos: exige ERP_WEB_PORT 3021–3029 (la web del arnés aislado); 3020 es la aplicación de trabajo.');
}
const BASE = `http://127.0.0.1:${process.env.ERP_WEB_PORT}`;
const OIDC_PORT = String(process.env.ERP_OIDC_PORT || 58091);
const dinero = (v) => Number(v).toLocaleString('es-MX', {style: 'currency', currency: 'MXN', minimumFractionDigits: 2, maximumFractionDigits: 2});
const CAPTURAS = process.env.INGRESO_CAPTURAS ?? null;
if (CAPTURAS) mkdirSync(CAPTURAS, {recursive: true});
const captura = async (page, nombre) => {if (CAPTURAS) await page.screenshot({path: join(CAPTURAS, `${nombre}.png`), fullPage: true});};
let app, http, browser;
const S = {};
const cancelada = {};

before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  for (const u of ['admin', 'recepcion', 'coordinador']) S[u] = await sesion(u);
  // Una orden aprobada y cancelada hoy, antes de producción (D28: nota automática por el total): sale del ingreso y queda
  // en «canceladas» del periodo.
  const {orderId} = await capturarOrden(http, S.recepcion, {customerCode: 'CLN-003', patient: 'Paciente AUD-25 · SINTÉTICO'});
  await aprobarOrden(http, S.coordinador, orderId);
  const d = (await http.get(S.admin, `/api/v1/tablero/ordenes/${orderId}`)).body;
  const r = await http.post(S.admin, `/api/v1/tablero/ordenes/${orderId}/cancelacion`, {expected_revision: d.revision, reason: 'Recorrido AUD-25 · SINTÉTICO'});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  // El importe es el del cargo en la base: el acuse de la aprobación no lo trae a Coordinación, que no ve la economía.
  const {importe, folio} = (await owner.query(`SELECT ch.amount::text AS importe,oa.folio FROM charges ch
    JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(ch.laboratory_id,ch.order_id) WHERE ch.laboratory_id=$1 AND ch.order_id=$2 AND ch.kind='orden'`,
  [config.labId, orderId])).rows[0];
  Object.assign(cancelada, {orderId, importe, folio});
  browser = await chromium.launch();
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
  await page.waitForSelector('[data-testid="aviso-entorno"]', {timeout: 20000});
  // Desde aquí, ninguna lectura de la API debe responder con error (antes de iniciar sesión, /session responde 401).
  page.on('response', r => {if (r.url().includes('/api/v1/') && r.status() >= 400) errores.push(`http ${r.status()} ${r.url().replace(BASE, '')}`);});
  return {context, page, errores};
}
const api = (page, url) => page.evaluate(async (u) => (await fetch(`/api/v1${u}`)).json(), url);

test('Finanzas › Rentabilidad, Dentistas › Estadísticas e Inteligencia: el mismo ingreso neto y las canceladas aparte', async () => {
  const {context, page, errores} = await login('finanzas');
  // Cifras del servidor con la sesión del navegador: últimos 30 días en los tres módulos.
  const bi30 = await api(page, '/inteligencia/rentabilidad?periodo=30d');
  const {desde, hasta} = bi30.periodo;
  const fin = await api(page, `/finanzas/rentabilidad/ordenes?desde=${desde}&hasta=${hasta}`);
  const dent = await api(page, '/dentistas/estadisticas?periodo=30d');
  const kpi = bi30.kpis.find(k => k.id === 'rentabilidad.ingreso_cargado').valor;
  assert.deepEqual([fin.ingreso_neto, dent.economia.facturado], [kpi, kpi], 'mismo ingreso neto en los tres módulos (servidor)');
  assert.ok(fin.canceladas.ordenes >= 1 && fin.canceladas.items.some(i => i.order_id === cancelada.orderId), 'la orden cancelada de hoy está en «canceladas»');

  // Finanzas › Rentabilidad por orden (últimos 30 días, el periodo por omisión).
  await page.getByRole('button', {name: 'Finanzas'}).first().click();
  await page.waitForSelector('[data-testid="fin-facultades"]', {timeout: 15000});
  await page.getByRole('tab', {name: /Rentabilidad por orden/}).first().click();
  await page.getByTestId('rent-ingreso-neto').waitFor({timeout: 20000});
  assert.ok((await page.getByTestId('rent-ingreso-neto').innerText()).includes(dinero(fin.ingreso_neto)), 'ingreso neto en pantalla');
  assert.ok((await page.getByTestId('rent-ajuste-anteriores').innerText()).includes(dinero(fin.ajustes.notas_ordenes_anteriores.importe)));
  const canc = await page.getByTestId('rent-canceladas').innerText();
  assert.ok(canc.includes(`Canceladas en el periodo: ${fin.canceladas.ordenes} orden(es) · ${dinero(fin.canceladas.importe)}`), canc);
  const fila = page.getByTestId(`rent-cancelada-${cancelada.folio}`);
  assert.ok((await fila.innerText()).includes(dinero(cancelada.importe)), 'la cancelada con su importe');
  assert.equal(await page.getByTestId(`rent-orden-${cancelada.folio}`).count(), 0, 'la cancelada no es una fila de rentabilidad');
  assert.ok((await page.getByTestId('rent-ingreso-neto').innerText()).includes('el mismo de Inteligencia y Dentistas'), 'sin búsqueda: el total del laboratorio');
  await captura(page, '1-finanzas-rentabilidad');
  // Con una búsqueda (el cliente de la cancelada), las cifras son solo de lo buscado y el bloque ya no dice que sea el ingreso
  // neto de Inteligencia y Dentistas; al borrarla, vuelve el total.
  const nombre = fin.canceladas.items.find(i => i.order_id === cancelada.orderId).customer_name;
  const finQ = await api(page, `/finanzas/rentabilidad/ordenes?desde=${desde}&hasta=${hasta}&q=${encodeURIComponent(nombre)}`);
  assert.deepEqual([fin.busqueda, finQ.busqueda], [null, nombre], 'el servidor dice qué búsqueda aplicó');
  await page.getByLabel('Buscar órdenes').fill(nombre);
  await page.getByTestId('rent-ingreso-neto').getByText('Ingreso neto de lo buscado').waitFor({timeout: 20000});
  const netoQ = await page.getByTestId('rent-ingreso-neto').innerText();
  assert.ok(netoQ.includes(dinero(finQ.ingreso_neto)) && !netoQ.includes('el mismo de Inteligencia'), netoQ);
  assert.ok((await page.getByTestId('rent-neto').innerText()).includes(`búsqueda «${nombre}»`));
  assert.ok((await page.getByTestId('rent-canceladas').innerText())
    .includes(`Canceladas en el periodo: ${finQ.canceladas.ordenes} orden(es) · ${dinero(finQ.canceladas.importe)}`), 'canceladas de lo buscado');
  await captura(page, '1b-finanzas-rentabilidad-busqueda');
  await page.getByLabel('Buscar órdenes').fill('');
  await page.getByTestId('rent-ingreso-neto').getByText('Ingreso neto (el mismo de Inteligencia y Dentistas)').waitFor({timeout: 20000});
  assert.ok((await page.getByTestId('rent-ingreso-neto').innerText()).includes(dinero(fin.ingreso_neto)), 'sin búsqueda, otra vez el total');

  // Dentistas › Estadísticas, «30 días»: el facturado es el mismo y las canceladas del periodo se ven aparte.
  await page.getByRole('button', {name: 'Dentistas'}).first().click();
  await page.getByRole('tablist').first().getByRole('tab', {name: /^Estadísticas/}).click();
  await page.getByRole('group', {name: 'Periodo'}).getByRole('button', {name: '30 días'}).click();
  await page.getByTestId('dent-canceladas').waitFor({timeout: 20000});
  await page.getByText(`Periodo: ${dent.desde} a ${dent.hasta}`).waitFor({timeout: 20000});
  const facturado = await page.getByText('Facturado (cargos − notas de crédito)').locator('xpath=preceding-sibling::p[1]').innerText();
  assert.equal(facturado.trim(), dinero(kpi), 'Dentistas muestra el mismo ingreso neto');
  assert.ok((await page.getByTestId('dent-canceladas').innerText())
    .includes(`Canceladas en el periodo: ${dent.economia.canceladas.ordenes} orden(es) · ${dinero(dent.economia.canceladas.importe)}`));
  await captura(page, '2-dentistas-estadisticas');

  // Inteligencia › Rentabilidad (periodo configurado por omisión): el recuadro de canceladas es el del servidor.
  const def = (await api(page, '/inteligencia/resumen')).periodo_default;
  const bi = await api(page, `/inteligencia/rentabilidad?periodo=${def}`);
  await page.getByRole('button', {name: /Inteligencia de Negocios/}).first().click();
  await page.getByRole('tab', {name: 'Rentabilidad', exact: true}).click();
  const recuadro = page.locator('[data-seccion="canceladas"]');
  await recuadro.waitFor({timeout: 20000});
  assert.ok((await recuadro.innerText()).includes(`Canceladas en el periodo: ${bi.canceladas.ordenes} orden(es) · ${dinero(bi.canceladas.importe)}`));
  assert.ok(bi.canceladas.ordenes >= 1);
  await captura(page, '3-inteligencia-rentabilidad');
  assert.deepEqual(errores, []);
  await context.close();
});
