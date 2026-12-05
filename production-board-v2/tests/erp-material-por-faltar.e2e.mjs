// Material por faltar (paso 5): Inventarios › Reorden muestra la sección con lo que no alcanza, el recuadro de qué cuenta y
// los folios de las órdenes enviadas sin aprobar. Inicio de sesión real en Keycloak; la orden se envía con el comando real
// (API en proceso sobre la misma base de prueba) y la tabla de la pantalla se compara con la lectura HTTP.
// Con NAVEGADOR=firefox corre en Firefox (el navegador de David); con MPF_CAPTURAS=<carpeta> guarda una captura.
// MODIFICA datos (órdenes enviadas): solo contra una base de PRUEBA, con el arnés aislado:
//   node dev/erp/entorno-prueba.mjs --caso mat5_ui --web 3027 --api 3127 -- node --test --test-concurrency=1 tests/erp-material-por-faltar.e2e.mjs
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {chromium, firefox} from 'playwright';
import {owner, sesion, nuevaApp, cliente, capturarOrden, config, ALMACEN_PRINCIPAL} from '../apps/api/test-erp/helpers.js';
import {materialPorFaltarSql} from '../apps/api/src/modulos/inventarios/abastecimiento-sql.js';
import {fechaLaboratorio} from '../apps/api/src/dominio/inventarios.js';

import {abrirModulo, abrirVistaInventarios} from './_modulos.mjs';
const env = process.env;
if (!/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(env.ERP_DB_NAME || '')) {
  throw new Error('Esta suite modifica datos: exige ERP_DB_NAME=innovatech_erp_local_test_<caso> (nunca la base de trabajo).');
}
if (!/^302[1-9]$/.test(env.ERP_WEB_PORT ?? '')) {
  throw new Error('Esta suite escribe datos: exige ERP_WEB_PORT 3021–3029 (la web del arnés aislado).');
}
const BASE = `http://127.0.0.1:${env.ERP_WEB_PORT}`;
const OIDC_PORT = String(env.ERP_OIDC_PORT || 58091);
const MOTOR = env.NAVEGADOR === 'firefox' ? firefox : chromium;
const DISCO = 'SKU-ZIR-DISCO';
const sufijo = randomUUID().slice(0, 6).toUpperCase();
const n = x => Number(x ?? 0);
let browser, app, http;
const S = {};

before(async () => {
  browser = await MOTOR.launch();
  app = await nuevaApp();
  http = cliente(app);
  for (const u of ['recepcion', 'almacen']) S[u] = await sesion(u);
});
after(async () => {await browser?.close(); await app?.close?.(); await owner.end();});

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
  return {context, page, errores};
}

test('Almacén ve en Reorden el material que no alcanza, con necesidad, disponible, falta y los folios que lo piden', async () => {
  // Una orden enviada sin aprobar más grande que lo disponible del disco: queda por faltar.
  const lectura = async () => (await http.get(S.almacen, '/api/v1/inventario/material-por-faltar')).body;
  const disco = x => x.items.find(i => i.sku_code === DISCO);
  // La cantidad se calcula con la consulta (la fila existe también cuando alcanza) para rebasar lo disponible.
  const skuId = (await owner.query('SELECT id FROM skus WHERE laboratory_id=$1 AND code=$2', [config.labId, DISCO])).rows[0].id;
  const fecha = await fechaLaboratorio(owner, config);
  const antes = (await materialPorFaltarSql(owner, config, fecha, {skuId, warehouseId: ALMACEN_PRINCIPAL})).items[0];
  const holgura = antes ? Math.max(0, n(antes.available) - n(antes.need)) : null;
  const unaOrden = await capturarOrden(http, S.recepcion, {variant: 'Corona de zirconio · EJEMPLO', quantity: '1', patient: `Paciente por faltar UI ${sufijo}-0 · SINTÉTICO`});
  const despues = (await materialPorFaltarSql(owner, config, fecha, {skuId, warehouseId: ALMACEN_PRINCIPAL})).items[0];
  const porPieza = n(despues.demand) - n(antes?.demand);
  assert.ok(porPieza > 0, 'la corona de zirconio pide disco en su demanda');
  const qty = String(Math.ceil(((holgura ?? n(despues.available)) + 1) / porPieza) + 1);
  assert.ok(unaOrden.orderId);
  const o = await capturarOrden(http, S.recepcion, {variant: 'Corona de zirconio · EJEMPLO', quantity: qty, patient: `Paciente por faltar UI ${sufijo} · SINTÉTICO`});
  const folio = (await owner.query('SELECT folio FROM order_admin WHERE laboratory_id=$1 AND order_id=$2', [config.labId, o.orderId])).rows[0].folio;
  const r = await lectura();
  const it = disco(r);
  assert.ok(it, `el disco no alcanza tras la orden de ${qty}: ${JSON.stringify(r.items.map(i => i.sku_code))}`);
  assert.ok(it.folios.includes(folio), JSON.stringify(it.folios));

  const {context, page, errores} = await login('almacen');
  await abrirModulo(page, 'Inventarios');
  await abrirVistaInventarios(page, 'reorden');
  const seccion = page.getByTestId('inv-mpf');
  await seccion.waitFor();
  await page.getByTestId('inv-mpf-fila').first().waitFor();
  assert.match(await page.getByTestId('inv-mpf-recuadro').innerText(), /órdenes enviadas que aún no se aprueban[\s\S]*OC en borrador, enviadas o parciales/);
  assert.equal(await page.getByTestId('inv-mpf-fila').count(), r.items.length, 'una fila por artículo y almacén de la lectura');
  assert.equal(await page.getByTestId('inv-mpf-total').innerText(), `${r.items.length} artículo(s)`);
  assert.equal(await page.getByTestId('inv-mpf-sin-dato').count(), r.lineas_sin_dato > 0 ? 1 : 0);

  const filaDisco = page.getByTestId('inv-mpf-fila').filter({hasText: DISCO});
  assert.equal(await filaDisco.count(), 1);
  const texto = await filaDisco.innerText();
  assert.ok(texto.includes(folio), `el folio ${folio} aparece en la fila: ${texto}`);
  assert.ok(texto.includes(it.warehouse_code), texto);
  const falta = (await filaDisco.getByTestId('inv-mpf-falta').innerText()).replace(/[^\d.]/g, '');
  assert.equal(n(falta), n(it.missing), `falta en pantalla ${falta} frente a la lectura ${it.missing}`);

  // El filtro de texto de Reorden también filtra la sección.
  await page.getByPlaceholder(/Buscar/).first().fill('zzz-sin-coincidencia');
  await page.getByTestId('inv-mpf-vacio').waitFor();
  assert.match(await page.getByTestId('inv-mpf-vacio').innerText(), /filtrados/);

  if (env.MPF_CAPTURAS) {
    await page.getByPlaceholder(/Buscar/).first().fill('');
    await page.getByTestId('inv-mpf-fila').first().waitFor();
    await page.screenshot({path: `${env.MPF_CAPTURAS}/material-por-faltar-${env.NAVEGADOR || 'chromium'}.png`});
  }
  assert.deepEqual(errores, []);
  await context.close();
});
