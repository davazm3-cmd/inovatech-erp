// AUD-70 en el navegador (perfil erp), con las cifras del servidor: la cancelada en producción con cargo conserva en su fila el
// costo que se conocía al cancelarse; lo registrado después (lo entregado que se pierde) sale como «costo posterior de órdenes
// canceladas en producción» en el periodo en que se registra: Finanzas › Rentabilidad (recuadro y desglose de la orden) e
// Inteligencia › Rentabilidad.
// Inicia sesión real en Keycloak. MODIFICA datos: crea una orden SINTÉTICA de CLN-001, la aprueba en producción, le entrega y consume
// colorante, la cancela y pierde lo entregado con los comandos reales (app en proceso sobre la misma base); lo anterior a la
// cancelación se lleva 40 días atrás con SQL de dueño. Solo corre con el arnés aislado. Uso (desde production-board-v2):
//   env ERP_COMPOSE_PROJECT=inovatech-erp-dev ERP_DB_PORT=55442 ERP_OIDC_PORT=58092 node dev/erp/entorno-prueba.mjs --caso <c> \
//     --web 3026 --api 3126 -- node --test --test-concurrency=1 tests/erp-ingreso-posterior.e2e.mjs
// Con NAVEGADOR=firefox corre en Firefox (el navegador de David); con INGRESO_CAPTURAS=<carpeta> guarda una captura de cada vista.
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {mkdirSync} from 'node:fs';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {chromium, firefox} from 'playwright';
import {nuevaApp, cliente, sesion, capturarOrden, aprobarOrden, procesarEventos, pagosYCostos, owner, config} from '../apps/api/test-erp/helpers.js';

import {abrirModulo, abrirVistaFinanzas, abrirVistaInteligencia, esperarVistaInteligencia} from './_modulos.mjs';
import {poolRuntime} from '../apps/api/src/conexiones.js';
import {fechaDiaTexto} from '../shared/fechas-texto.js';
if (!/^302[1-9]$/.test(process.env.ERP_WEB_PORT ?? '')) {
  throw new Error('Esta suite escribe datos: exige ERP_WEB_PORT 3021–3029 (la web del arnés aislado); 3020 es la aplicación de trabajo.');
}
const BASE = `http://127.0.0.1:${process.env.ERP_WEB_PORT}`;
const OIDC_PORT = String(process.env.ERP_OIDC_PORT || 58091);
const MOTOR = process.env.NAVEGADOR === 'firefox' ? firefox : chromium;
const dinero = (v) => Number(v).toLocaleString('es-MX', {style: 'currency', currency: 'MXN', minimumFractionDigits: 2, maximumFractionDigits: 2});
const CAPTURAS = process.env.INGRESO_CAPTURAS ?? null;
if (CAPTURAS) mkdirSync(CAPTURAS, {recursive: true});
const captura = async (page, nombre) => {if (CAPTURAS) await page.screenshot({path: join(CAPTURAS, `${nombre}.png`), fullPage: true});};
const lab = config.labId;
const tz = config.laboratoryTimezone;
const sufijo = randomUUID().slice(0, 6).toUpperCase();
let app, http, runtime, browser;
const S = {};
const orden = {};
const uno = async (sql, args = []) => (await owner.query(sql, args)).rows[0];
const ok = (r, status = 200) => {assert.equal(r.status, status, JSON.stringify(r.body)); return r.body;};
const hoyMas = async dias => (await uno('SELECT ((clock_timestamp() AT TIME ZONE $1)::date+$2::int)::text AS d', [tz, dias])).d;
const materialDe = (orderId, kind) => uno(`SELECT coalesce(round(sum(quantity*unit_cost),2),0)::numeric(14,2)::text AS v FROM inventory_material_charges($1,'promedio_ponderado')
  WHERE order_id=$2 AND kind=$3`, [lab, orderId, kind]);

before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  runtime = poolRuntime(config);
  for (const u of ['admin', 'recepcion', 'coordinador', 'almacen', 'tecnico', 'finanzas']) S[u] = await sesion(u);
  // DEC-5: «Pagos y costos» a Finanzas, como lo haría el administrador del laboratorio, para ver el material.
  await pagosYCostos(http, S.admin, ['finanzas']);
  const o = await capturarOrden(http, S.recepcion, {customerCode: 'CLN-001', patient: 'Paciente AUD-70 · SINTÉTICO'});
  const ap = await aprobarOrden(http, S.coordinador, o.orderId, {incorporar: true});
  assert.ok(ap.charge_folio && ap.units?.length, 'en producción y con cargo');
  await procesarEventos(runtime, o.orderId);
  const unidad = await uno('SELECT id FROM production_units WHERE laboratory_id=$1 AND order_id=$2', [lab, o.orderId]);
  const res = await uno(`SELECT r.id,r.warehouse_id,r.quantity::text AS q,r.sku_id FROM stock_reservations r JOIN skus s ON (s.laboratory_id,s.id)=(r.laboratory_id,r.sku_id)
    WHERE r.laboratory_id=$1 AND r.work_id=$2 AND s.code='SKU-COLORANTE' AND r.status IN ('reservada','faltante')`, [lab, o.workIds[0]]);
  let r = ok(await http.post(S.almacen, '/api/v1/inventario/recepciones', {contract_version: '1', warehouse_id: res.warehouse_id, reference: `Recorrido AUD-70 ${sufijo}`,
    lines: [{sku_id: res.sku_id, new_lot: {code: `R70-${sufijo}`, expires_at: await hoyMas(400)}, quantity: '5'}]}), 201);
  const lote = r.lines[0].lot_id;
  r = ok(await http.post(S.almacen, '/api/v1/inventario/surtidos', {contract_version: '1', order_id: o.orderId, warehouse_id: res.warehouse_id,
    lines: [{reservation_id: res.id, lot_id: lote, quantity: res.q}]}), 201);
  const entrega = r.movements[0].movement_id;
  ok(await http.post(S.tecnico, '/api/v1/inventario/consumos', {unit_id: unidad.id, warehouse_id: null, lines: [{lot_id: lote, quantity: '0.1'}]}), 201);
  const d = ok(await http.get(S.admin, `/api/v1/tablero/ordenes/${o.orderId}`));
  ok(await http.post(S.admin, `/api/v1/tablero/ordenes/${o.orderId}/cancelacion`, {expected_revision: d.revision, reason: 'Recorrido AUD-70 · SINTÉTICO'}));
  // Lo anterior a la cancelación es de hace 40 días: el cargo, la entrega, el consumo y la cancelación.
  const p1Dia = await hoyMas(-40);
  const c = await owner.connect();
  try {
    await c.query('BEGIN');
    await c.query('SET LOCAL session_replication_role = replica');
    await c.query("UPDATE charges SET issued_on=$3::date,created_at=($3::date::timestamp+time '09:00') AT TIME ZONE $4 WHERE laboratory_id=$1 AND order_id=$2 AND kind='orden'",
      [lab, o.orderId, p1Dia, tz]);
    await c.query("UPDATE inventory_delivery_custody SET created_at=($3::date::timestamp+time '08:00') AT TIME ZONE $4 WHERE laboratory_id=$1 AND delivery_movement_id=$2",
      [lab, entrega, p1Dia, tz]);
    await c.query(`UPDATE inventory_custody_entries SET created_at=($3::date::timestamp+time '10:00') AT TIME ZONE $4 WHERE laboratory_id=$1 AND delivery_movement_id=$2
      AND kind='consumido'`, [lab, entrega, p1Dia, tz]);
    await c.query("UPDATE order_admin SET cancelled_at=($3::date::timestamp+time '12:00') AT TIME ZONE $4 WHERE laboratory_id=$1 AND order_id=$2", [lab, o.orderId, p1Dia, tz]);
    await c.query('COMMIT');
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally {c.release();}
  // Hoy se pierde lo que quedaba entregado: se conoce después de la cancelación.
  const k = await uno('SELECT revision::text AS revision,pending::text AS pending,assigned::text AS assigned FROM inventory_delivery_custody WHERE laboratory_id=$1 AND delivery_movement_id=$2',
    [lab, entrega]);
  const motivo = (await uno("SELECT code FROM tech_catalog_items WHERE laboratory_id=$1 AND catalog_key='motivos_merma' AND active ORDER BY ordinal,code LIMIT 1", [lab])).code;
  ok(await http.post(S.almacen, `/api/v1/inventario/material-entregado/${entrega}/resolucion`, {expected_revision: k.revision,
    lines: [{kind: 'perdido', quantity: Number(k.pending) > 0 ? k.pending : k.assigned, reason_code: motivo, note: 'Recorrido AUD-70: perdido después de cancelar · SINTÉTICO'}]}));
  const folio = (await uno('SELECT folio FROM order_admin WHERE laboratory_id=$1 AND order_id=$2', [lab, o.orderId])).folio;
  Object.assign(orden, {orderId: o.orderId, folio, p1Dia, consumo: (await materialDe(o.orderId, 'consumo_custodia')).v, perdida: (await materialDe(o.orderId, 'perdida_custodia')).v});
  assert.ok(Number(orden.consumo) > 0 && Number(orden.perdida) > 0, JSON.stringify(orden));
  browser = await MOTOR.launch();
});
after(async () => {
  await pagosYCostos(http, S.admin, ['finanzas'], false);
  await browser?.close(); await app?.close(); await runtime?.end(); await owner.end();
});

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
  page.on('response', r => {if (r.url().includes('/api/v1/') && r.status() >= 400) errores.push(`http ${r.status()} ${r.url().replace(BASE, '')}`);});
  return {context, page, errores};
}
const api = (page, url) => page.evaluate(async (u) => (await fetch(`/api/v1${u}`)).json(), url);
const texto = async (locator) => (await locator.innerText()).replace(/\s+/g, ' ');

test('Finanzas e Inteligencia › Rentabilidad: lo perdido después de cancelar es costo posterior del periodo en que se registra; la fila conserva lo de la cancelación (AUD-70)', async () => {
  const {context, page, errores} = await login('finanzas');
  const p2 = {desde: await hoyMas(-29), hasta: await hoyMas(0)}, p90 = {desde: await hoyMas(-89), hasta: await hoyMas(0)};
  const f2 = await api(page, `/finanzas/rentabilidad/ordenes?desde=${p2.desde}&hasta=${p2.hasta}`);
  const k = f2.costo_posterior_canceladas_en_produccion.items.find(i => i.order_id === orden.orderId);
  assert.deepEqual(k && [k.material, k.cargo_emitido, k.cancelada_el], [orden.perdida, orden.p1Dia, orden.p1Dia], 'el servidor la pone en el periodo de la pérdida');
  const f90 = await api(page, `/finanzas/rentabilidad/ordenes?desde=${p90.desde}&hasta=${p90.hasta}`);
  assert.equal(f90.items.find(i => i.order_id === orden.orderId)?.material, orden.consumo, 'su fila: solo el consumo previo a la cancelación');
  await abrirModulo(page, 'Finanzas');
  await abrirVistaFinanzas(page, 'rentabilidad', 'por-orden');
  // «Últimos 30 días»: el recuadro del costo posterior con la orden, su cargo y su cancelación de hace 40 días.
  const recuadro = page.getByTestId('rent-costo-posterior');
  await recuadro.waitFor({timeout: 20000});
  assert.ok((await texto(recuadro)).includes(`Costo posterior de órdenes canceladas en producción: ${dinero(f2.costo_posterior_canceladas_en_produccion.total)}`));
  const item = page.getByTestId(`rent-costo-posterior-${orden.folio}`);
  const t = await texto(item);
  assert.ok(t.includes(`material ${dinero(orden.perdida)}`) && t.includes(`del ${fechaDiaTexto(orden.p1Dia)} · cancelada en producción el ${fechaDiaTexto(orden.p1Dia)}`), t);
  await item.scrollIntoViewIfNeeded();
  await captura(page, '1-finanzas-costo-posterior');
  // «Últimos 90 días»: la fila de la orden conserva el consumo previo y su desglose marca la pérdida como posterior.
  await page.getByLabel('Periodo de rentabilidad').click();
  await page.getByRole('option', {name: 'Últimos 90 días'}).click();
  const fila = page.getByTestId(`rent-orden-${orden.folio}`);
  await fila.waitFor({timeout: 20000});
  assert.ok((await texto(fila)).includes(dinero(orden.consumo)), 'la fila con el material de la cancelación');
  await fila.click();
  const aviso = page.getByTestId('rent-fila-al-cancelar');
  await aviso.waitFor({timeout: 20000});
  // B5 (2026-12-05): el aviso solo da la fecha; lo posterior se marca en el desglose (aserción siguiente).
  assert.equal(await texto(aviso), `Cancelada en producción el ${fechaDiaTexto(orden.p1Dia)}.`);
  const sheet = page.getByRole('dialog');
  assert.equal(await sheet.getByText('después de cancelar · costo posterior').count(), 1, 'la pérdida, marcada como posterior');
  await captura(page, '2-finanzas-desglose');
  await page.keyboard.press('Escape');
  // Inteligencia › Rentabilidad (periodo por omisión): la misma línea, con la cifra del servidor.
  const def = (await api(page, '/inteligencia/resumen')).periodo_default;
  const bi = await api(page, `/inteligencia/rentabilidad?periodo=${def}`);
  assert.equal(bi.costos.estado, 'ok');
  await abrirModulo(page, 'Inteligencia de Negocios');
  await abrirVistaInteligencia(page, 'rentabilidad');
  await esperarVistaInteligencia(page, 'rentabilidad');
  // SPEC-INTELIGENCIA (D-B2): el costo posterior ya no se repite en Ventas; vive en Finanzas › Rentabilidad (aserción de arriba).
  // Equivalente: la cifra sigue en el servidor y la pantalla de Inteligencia no la repite.
  assert.ok(Number(bi.costos.costo_posterior_canceladas.total) >= Number(orden.perdida), `el costo posterior del servidor incluye al menos lo perdido del caso (${orden.perdida}): ${bi.costos.costo_posterior_canceladas.total}`);
  assert.equal(await page.locator('[data-seccion="costo-posterior-canceladas"]').count(), 0, 'Inteligencia no repite el costo posterior');
  await captura(page, '3-inteligencia-costo-posterior');
  assert.deepEqual(errores, []);
  await context.close();
});
