// AUD-25, AUD-37, AUD-38 y AUD-39 en el navegador (perfil erp): el ingreso neto es el mismo en Finanzas › Rentabilidad por
// orden, Dentistas › Estadísticas e Inteligencia; las órdenes canceladas se muestran aparte en las tres vistas, separadas en
// «antes de producción» (fuera del ingreso, R-194) y «en producción» (dentro del ingreso por su neto, AUD-37); Rentabilidad
// muestra aparte el «costo de órdenes canceladas» (AUD-38) y el portal de la clínica cuenta sus «Tipos de trabajo» sin las
// canceladas (AUD-39), todo con las cifras del servidor. Inicia sesión real en Keycloak. MODIFICA datos: crea órdenes
// SINTÉTICAS, las aprueba (una sin cargo, con un precio retirado y restituido), entrega y pierde material, registra destajo y las
// cancela con los comandos reales (app en proceso sobre la misma base), así que solo corre con el arnés aislado. Uso (desde
// production-board-v2):
//   env ERP_COMPOSE_PROJECT=inovatech-erp-dev ERP_DB_PORT=55442 ERP_OIDC_PORT=58092 node dev/erp/entorno-prueba.mjs --caso <c> \
//     --web 3026 --api 3126 -- node --test --test-concurrency=1 tests/erp-ingreso-neto.e2e.mjs
// Con INGRESO_CAPTURAS=<carpeta> guarda una captura de cada vista revisada.
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {mkdirSync} from 'node:fs';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {chromium} from 'playwright';
import {nuevaApp, cliente, sesion, capturarOrden, aprobarOrden, procesarEventos, pagosYCostos, owner, config} from '../apps/api/test-erp/helpers.js';

import {abrirModulo, abrirVistaFinanzas, abrirVistaInteligencia, esperarVistaInteligencia, esperarEmergenteListo} from './_modulos.mjs';
import {poolRuntime} from '../apps/api/src/conexiones.js';
import { fecha } from '../apps/web/src/lib/fechas.js';
if (!/^302[1-9]$/.test(process.env.ERP_WEB_PORT ?? '')) {
  throw new Error('Esta suite escribe datos: exige ERP_WEB_PORT 3021–3029 (la web del arnés aislado); 3020 es la aplicación de trabajo.');
}
const BASE = `http://127.0.0.1:${process.env.ERP_WEB_PORT}`;
const OIDC_PORT = String(process.env.ERP_OIDC_PORT || 58091);
const dinero = (v) => Number(v).toLocaleString('es-MX', {style: 'currency', currency: 'MXN', minimumFractionDigits: 2, maximumFractionDigits: 2});
const CAPTURAS = process.env.INGRESO_CAPTURAS ?? null;
if (CAPTURAS) mkdirSync(CAPTURAS, {recursive: true});
const captura = async (page, nombre) => {if (CAPTURAS) await page.screenshot({path: join(CAPTURAS, `${nombre}.png`), fullPage: true});};
const lab = config.labId;
const sufijo = randomUUID().slice(0, 6).toUpperCase();
let app, http, runtime, browser;
const S = {};
const cancelada = {}, enProduccion = {}, conCosto = {}, sinCargo = {};
const CLIENTE = 'CLN-003';
const uno = async (sql, args = []) => (await owner.query(sql, args)).rows[0];
const ok = (r, status = 200) => {assert.equal(r.status, status, JSON.stringify(r.body)); return r.body;};
async function cancelar(orderId, reason) {
  const d = ok(await http.get(S.admin, `/api/v1/tablero/ordenes/${orderId}`));
  return ok(await http.post(S.admin, `/api/v1/tablero/ordenes/${orderId}/cancelacion`, {expected_revision: d.revision, reason}));
}
// El importe es el del cargo en la base: el acuse de la aprobación no lo trae a Coordinación, que no ve la economía.
const cargoYFolio = orderId => uno(`SELECT ch.amount::text AS importe,oa.folio FROM order_admin oa
  LEFT JOIN charges ch ON (ch.laboratory_id,ch.order_id,ch.kind)=(oa.laboratory_id,oa.order_id,'orden') WHERE oa.laboratory_id=$1 AND oa.order_id=$2`, [lab, orderId]);

before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  runtime = poolRuntime(config);
  for (const u of ['admin', 'recepcion', 'coordinador', 'almacen']) S[u] = await sesion(u);
  // DEC-5: «Pagos y costos» a Finanzas, como lo haría el administrador del laboratorio, para ver el costo de las canceladas.
  await pagosYCostos(http, S.admin, ['finanzas']);
  // 1. Aprobada y cancelada hoy, antes de producción (D28: nota automática por el total): sale del ingreso y queda en
  //    «canceladas antes de producción» del periodo.
  let o = await capturarOrden(http, S.recepcion, {customerCode: CLIENTE, patient: 'Paciente AUD-25 · SINTÉTICO'});
  await aprobarOrden(http, S.coordinador, o.orderId);
  await cancelar(o.orderId, 'Recorrido AUD-25 · SINTÉTICO');
  Object.assign(cancelada, {orderId: o.orderId, ...(await cargoYFolio(o.orderId))});
  // 2. Aprobada, en producción y cancelada hoy (D27): el cargo no cambia y cuenta como venta (AUD-37); se muestra aparte.
  o = await capturarOrden(http, S.recepcion, {customerCode: CLIENTE, patient: 'Paciente AUD-37 · SINTÉTICO'});
  const ap = await aprobarOrden(http, S.coordinador, o.orderId, {incorporar: true});
  assert.ok(ap.units.length > 0, 'entra a producción');
  const can = await cancelar(o.orderId, 'Recorrido AUD-37 · SINTÉTICO');
  assert.equal(can.credit_note, null);
  Object.assign(enProduccion, {orderId: o.orderId, ...(await cargoYFolio(o.orderId))});
  // 3. Aprobada sin llegar a producción, con su colorante entregado, cancelada y con lo entregado perdido: su material es el
  //    «costo de órdenes canceladas» del periodo de su cancelación (AUD-38).
  o = await capturarOrden(http, S.recepcion, {customerCode: CLIENTE, patient: 'Paciente AUD-38 · SINTÉTICO'});
  await aprobarOrden(http, S.coordinador, o.orderId);
  await procesarEventos(runtime, o.orderId);
  const res = await uno(`SELECT r.id,r.warehouse_id,r.quantity::text AS q,r.sku_id FROM stock_reservations r JOIN skus s ON (s.laboratory_id,s.id)=(r.laboratory_id,r.sku_id)
    WHERE r.laboratory_id=$1 AND r.work_id=$2 AND s.code='SKU-COLORANTE' AND r.status IN ('reservada','faltante')`, [lab, o.workIds[0]]);
  assert.ok(res, 'reserva de colorante');
  const vence = (await uno("SELECT ((clock_timestamp() AT TIME ZONE 'America/Mexico_City')::date+400)::text AS d")).d;
  let r = ok(await http.post(S.almacen, '/api/v1/inventario/recepciones', {contract_version: '1', warehouse_id: res.warehouse_id, reference: `Recorrido AUD-38 ${sufijo}`,
    lines: [{sku_id: res.sku_id, new_lot: {code: `R38-${sufijo}`, expires_at: vence}, quantity: '5'}]}), 201);
  r = ok(await http.post(S.almacen, '/api/v1/inventario/surtidos', {contract_version: '1', order_id: o.orderId, warehouse_id: res.warehouse_id,
    lines: [{reservation_id: res.id, lot_id: r.lines[0].lot_id, quantity: res.q}]}), 201);
  const entrega = r.movements[0].movement_id;
  await cancelar(o.orderId, 'Recorrido AUD-38 · SINTÉTICO');
  const k = await uno('SELECT revision::text AS revision,pending::text AS pending FROM inventory_delivery_custody WHERE laboratory_id=$1 AND delivery_movement_id=$2', [lab, entrega]);
  const motivo = (await uno("SELECT code FROM tech_catalog_items WHERE laboratory_id=$1 AND catalog_key='motivos_merma' AND active ORDER BY ordinal,code LIMIT 1", [lab])).code;
  ok(await http.post(S.almacen, `/api/v1/inventario/material-entregado/${entrega}/resolucion`, {expected_revision: k.revision,
    lines: [{kind: 'perdido', quantity: k.pending, reason_code: motivo, note: 'Recorrido AUD-38 · SINTÉTICO'}]}));
  const m = await uno("SELECT round(sum(quantity*unit_cost),2)::text AS v FROM inventory_material_charges($1,'promedio_ponderado') WHERE order_id=$2", [lab, o.orderId]);
  assert.ok(Number(m.v) > 0, 'la pérdida tiene costo');
  Object.assign(conCosto, {orderId: o.orderId, material: m.v, folio: (await cargoYFolio(o.orderId)).folio});
  // 4. En producción sin cargo (importe manual 0 mientras falta el precio, AUD-27; el precio se retira y se restituye con los
  //    comandos reales), con su participación de destajo aún sin cálculo de nómina, y cancelada: entra al «costo de órdenes
  //    canceladas», que avisa que ese destajo todavía no suma (AUD-38).
  o = await capturarOrden(http, S.recepcion, {customerCode: CLIENTE, patient: 'Paciente AUD-38 sin cargo · SINTÉTICO'});
  const listId = ok(await http.get(S.admin, `/api/v1/tablero/ordenes/${o.orderId}/cotizacion`)).pricing.price_list_id;
  const item = (await uno(`SELECT v.catalog_item_id AS id FROM works w JOIN work_versions v ON (v.laboratory_id,v.work_id,v.work_revision)=(w.laboratory_id,w.id,w.work_revision)
    WHERE w.laboratory_id=$1 AND w.order_id=$2`, [lab, o.orderId])).id;
  const precio = () => uno('SELECT price::text AS price,revision::text AS revision FROM price_list_items WHERE laboratory_id=$1 AND price_list_id=$2 AND catalog_item_id=$3',
    [lab, listId, item]);
  const antes = await precio();
  ok(await http.post(S.admin, '/api/v1/configuracion/precios/retiro', {reason: `Faltante del recorrido AUD-38 (${sufijo})`,
    retiros: [{price_list_id: listId, catalog_item_id: item, expected_revision: antes.revision}]}));
  try {
    const q = ok(await http.get(S.admin, `/api/v1/tablero/ordenes/${o.orderId}/cotizacion`));
    assert.equal(q.manual_amount_allowed, true, 'falta el precio: se admite el importe manual');
    const sin = ok(await http.post(S.admin, `/api/v1/tablero/ordenes/${o.orderId}/aprobacion`, {expected_revision: q.revision, priority: 'normal',
      committed_due_date: q.suggested_committed_due_date, manual_amount: '0', manual_reason: 'Recorrido AUD-38: sin cargo mientras falta el precio · SINTÉTICO',
      incorporar: true}));
    assert.deepEqual([sin.charge_folio, sin.units.length > 0], [null, true], 'sin cargo y en producción');
  } finally {
    ok(await http.post(S.admin, '/api/v1/configuracion/precios', {reason: `Restituye el precio del recorrido AUD-38 (${sufijo})`,
      cambios: [{price_list_id: listId, catalog_item_id: item, expected_revision: (await precio()).revision, price: antes.price}]}));
  }
  const up = await uno('SELECT id,revision::text AS revision FROM production_units WHERE laboratory_id=$1 AND order_id=$2', [lab, o.orderId]);
  const emp = (await uno("SELECT id FROM staff_members WHERE laboratory_id=$1 AND employee_code='EMP-01'", [lab])).id;
  ok(await http.post(S.coordinador, `/api/v1/produccion/unidades/${up.id}/avance`, {expected_revision: up.revision,
    participacion: {staff_id: emp, evidencia: true, completitud: 'completa'}}));
  await cancelar(o.orderId, 'Recorrido AUD-38 sin cargo · SINTÉTICO');
  Object.assign(sinCargo, {orderId: o.orderId, folio: (await cargoYFolio(o.orderId)).folio});
  browser = await chromium.launch();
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
  // Desde aquí, ninguna lectura de la API debe responder con error (antes de iniciar sesión, /session responde 401).
  page.on('response', r => {if (r.url().includes('/api/v1/') && r.status() >= 400) errores.push(`http ${r.status()} ${r.url().replace(BASE, '')}`);});
  return {context, page, errores};
}
const api = (page, url) => page.evaluate(async (u) => (await fetch(`/api/v1${u}`)).json(), url);
const texto = async (locator) => (await locator.innerText()).replace(/\s+/g, ' ');

test('Finanzas › Rentabilidad, Dentistas › Estadísticas e Inteligencia: el mismo ingreso neto, las canceladas aparte (antes y en producción) y el costo de canceladas', async () => {
  const {context, page, errores} = await login('finanzas');
  // Cifras del servidor con la sesión del navegador: últimos 30 días en los tres módulos.
  const bi30 = await api(page, '/inteligencia/rentabilidad?periodo=30d');
  const {desde, hasta} = bi30.periodo;
  const fin = await api(page, `/finanzas/rentabilidad/ordenes?desde=${desde}&hasta=${hasta}`);
  const dent = await api(page, '/dentistas/estadisticas?periodo=30d');
  const kpi = bi30.kpis.find(k => k.id === 'rentabilidad.ingreso_cargado').valor;
  assert.deepEqual([fin.ingreso_neto, dent.economia.facturado], [kpi, kpi], 'mismo ingreso neto en los tres módulos (servidor)');
  assert.ok(fin.canceladas.items.some(i => i.order_id === cancelada.orderId), 'la cancelada antes de producción está en «canceladas»');
  assert.ok(fin.canceladas_en_produccion.items.some(i => i.order_id === enProduccion.orderId), 'la cancelada en producción está aparte');
  assert.ok(fin.items.some(i => i.order_id === enProduccion.orderId && i.cancelada_el), 'y es una fila: cuenta como venta (AUD-37)');
  assert.ok(fin.costo_canceladas.items.some(i => i.order_id === conCosto.orderId && i.material === conCosto.material), 'su material perdido va al costo de canceladas');

  // Finanzas › Rentabilidad por orden (últimos 30 días, el periodo por omisión).
  await abrirModulo(page, 'Finanzas');
  await abrirVistaFinanzas(page, 'rentabilidad', 'por-orden');
  await page.getByTestId('rent-ingreso-neto').waitFor({timeout: 20000});
  assert.ok((await page.getByTestId('rent-ingreso-neto').innerText()).includes(dinero(fin.ingreso_neto)), 'ingreso neto en pantalla');
  assert.ok((await page.getByTestId('rent-ajuste-anteriores').innerText()).includes(dinero(fin.ajustes.notas_ordenes_anteriores.importe)));
  const canc = await texto(page.getByTestId('rent-canceladas'));
  assert.ok(canc.includes(`Canceladas antes de producción en el periodo: ${fin.canceladas.ordenes} orden(es) · ${dinero(fin.canceladas.importe)}`), canc);
  assert.ok((await page.getByTestId(`rent-cancelada-${cancelada.folio}`).innerText()).includes(dinero(cancelada.importe)), 'la cancelada con su importe');
  assert.equal(await page.getByTestId(`rent-orden-${cancelada.folio}`).count(), 0, 'la cancelada antes de producción no es una fila de rentabilidad');
  // AUD-37: la cancelada en producción es una fila con su marca y además sale aparte, con su neto.
  const prod = await texto(page.getByTestId('rent-canceladas-produccion'));
  const p = fin.canceladas_en_produccion;
  assert.ok(prod.includes(`Canceladas en producción en el periodo: ${p.ordenes} orden(es) · ${dinero(p.neto)} neto`), prod);
  // B5 (David, 2026-12-05): sin notas con fórmulas.
  assert.ok(!prod.includes('cuenta como venta'), prod);
  assert.ok((await page.getByTestId(`rent-cancelada-produccion-${enProduccion.folio}`).innerText()).includes(dinero(enProduccion.importe)));
  await page.getByTestId(`rent-orden-${enProduccion.folio}`).waitFor({timeout: 15000});
  assert.match(await page.getByTestId(`rent-orden-cancelada-${enProduccion.folio}`).innerText(), /cancelada en producción el \d{1,2} (ene|feb|mar|abr|may|jun|jul|ago|sep|oct|nov|dic) \d{4}/);
  // AUD-38: el costo de las canceladas que no son filas, aparte, con el material de la cancelada antes de producción.
  const costo = await texto(page.getByTestId('rent-costo-canceladas'));
  const c = fin.costo_canceladas;
  assert.ok(costo.includes(`Costo de órdenes canceladas en el periodo: ${dinero(c.total)} · ${c.ordenes} orden(es)`), costo);
  assert.ok(costo.includes(`material ${dinero(c.material)}`) && costo.includes(`destajo ${dinero(c.mano_obra)}`), costo);
  assert.ok((await texto(page.getByTestId(`rent-costo-cancelada-${conCosto.folio}`))).includes(`material ${dinero(conCosto.material)}`));
  // La cancelada en producción sin cargo también está aparte, y su destajo sin cálculo de nómina no suma: la pantalla lo avisa.
  assert.ok(c.participaciones_pendientes >= 1 && c.items.some(i => i.order_id === sinCargo.orderId && i.en_produccion), 'la cancelada en producción sin cargo');
  assert.ok(costo.includes(`${c.participaciones_pendientes} participación(es) de destajo sin cálculo de nómina: no suman.`), costo);
  assert.ok((await texto(page.getByTestId(`rent-costo-cancelada-${sinCargo.folio}`))).includes('cancelada en producción, sin cargo,'));
  assert.ok((await page.getByTestId('rent-ingreso-neto').innerText()).includes('Ingreso neto') && !(await page.getByTestId('rent-ingreso-neto').innerText()).includes('de lo buscado'), 'sin búsqueda: el total del laboratorio');
  await captura(page, '1-finanzas-rentabilidad');
  await page.getByTestId('rent-costo-canceladas').scrollIntoViewIfNeeded();
  await captura(page, '1c-finanzas-costo-canceladas');
  // Con una búsqueda (el cliente de las canceladas), las cifras son solo de lo buscado y el bloque ya no dice que sea el ingreso
  // neto de Inteligencia y Dentistas; al borrarla, vuelve el total.
  const nombre = fin.canceladas.items.find(i => i.order_id === cancelada.orderId).customer_name;
  const finQ = await api(page, `/finanzas/rentabilidad/ordenes?desde=${desde}&hasta=${hasta}&q=${encodeURIComponent(nombre)}`);
  assert.deepEqual([fin.busqueda, finQ.busqueda], [null, nombre], 'el servidor dice qué búsqueda aplicó');
  await page.getByLabel('Buscar órdenes').fill(nombre);
  await page.getByTestId('rent-ingreso-neto').getByText('Ingreso neto de lo buscado').waitFor({timeout: 20000});
  const netoQ = await page.getByTestId('rent-ingreso-neto').innerText();
  assert.ok(netoQ.includes(dinero(finQ.ingreso_neto)) && netoQ.includes('Ingreso neto de lo buscado'), netoQ);
  assert.ok((await page.getByTestId('rent-neto').innerText()).includes(`búsqueda «${nombre}»`));
  assert.ok((await texto(page.getByTestId('rent-canceladas')))
    .includes(`Canceladas antes de producción en el periodo: ${finQ.canceladas.ordenes} orden(es) · ${dinero(finQ.canceladas.importe)}`), 'canceladas de lo buscado');
  assert.ok((await texto(page.getByTestId('rent-canceladas-produccion')))
    .includes(`Canceladas en producción en el periodo: ${finQ.canceladas_en_produccion.ordenes} orden(es) · ${dinero(finQ.canceladas_en_produccion.neto)} neto`));
  assert.ok((await texto(page.getByTestId('rent-costo-canceladas'))).includes(`${finQ.costo_canceladas.ordenes} orden(es)`), 'costo de canceladas de lo buscado');
  await captura(page, '1b-finanzas-rentabilidad-busqueda');
  await page.getByLabel('Buscar órdenes').fill('');
  await page.getByTestId('rent-ingreso-neto').getByText('Ingreso neto', {exact: true}).waitFor({timeout: 20000});
  assert.ok((await page.getByTestId('rent-ingreso-neto').innerText()).includes(dinero(fin.ingreso_neto)), 'sin búsqueda, otra vez el total');

  // Dentistas › Estadísticas, «30 días»: el facturado es el mismo y las canceladas del periodo se ven aparte, en sus dos partes.
  await abrirModulo(page, 'Dentistas');
  // SPEC-DENTISTAS: Estadísticas vive en Dentistas › Más (antes pestaña directa).
  await page.getByTestId('dentistas-mas').click();
  await page.getByTestId('dent-tab-estadisticas').click();
  await page.getByRole('group', {name: 'Periodo'}).getByRole('button', {name: '30 días'}).click();
  await page.getByTestId('dent-canceladas').waitFor({timeout: 20000});
  await page.getByText(`Periodo: ${fecha(dent.desde)} a ${fecha(dent.hasta)}`).waitFor({timeout: 20000});
  const facturado = await page.getByText('Facturado', { exact: true }).locator('xpath=preceding-sibling::p[1]').innerText();
  assert.equal(facturado.trim(), dinero(kpi), 'Dentistas muestra el mismo ingreso neto');
  assert.ok((await texto(page.getByTestId('dent-canceladas')))
    .includes(`Canceladas antes de producción en el periodo: ${dent.economia.canceladas.ordenes} orden(es) · ${dinero(dent.economia.canceladas.importe)}`));
  const dp = dent.economia.canceladas_en_produccion;
  assert.ok(dp.ordenes >= 1);
  assert.ok((await texto(page.getByTestId('dent-canceladas-produccion'))).includes(`Canceladas en producción en el periodo: ${dp.ordenes} orden(es) · ${dinero(dp.neto)} neto`));
  await captura(page, '2-dentistas-estadisticas');
  // SPEC-DENTISTAS: el facturado del año y sus canceladas viven en el Resumen de la barra (popover), con los valores de /dentistas/resumen.
  const res = (await api(page, '/dentistas/resumen')).economia;
  await page.getByTestId('abrir-resumen-dentistas').click();
  const cajaRes = page.getByTestId('dent-resumen-facturado');
  await cajaRes.waitFor({timeout: 20000});
  const tRes = await texto(cajaRes);
  assert.ok(tRes.includes(dinero(res.facturado_anio)) && tRes.includes('Facturado en el año'), tRes);
  assert.ok(tRes.includes(`Fuera: ${res.canceladas_anio.ordenes} cancelada(s) antes de producción, ${dinero(res.canceladas_anio.importe)}`), tRes);
  assert.ok(tRes.includes(`Dentro: ${res.canceladas_en_produccion_anio.ordenes} cancelada(s) en producción, ${dinero(res.canceladas_en_produccion_anio.neto)} neto`), tRes);
  await esperarEmergenteListo(page, 'resumen-dentistas');
  await page.keyboard.press('Escape');
  await page.getByTestId('resumen-dentistas').waitFor({state: 'detached'});

  // Inteligencia › Rentabilidad (periodo configurado por omisión): los recuadros de canceladas y el costo de canceladas son los
  // del servidor.
  const def = (await api(page, '/inteligencia/resumen')).periodo_default;
  const bi = await api(page, `/inteligencia/rentabilidad?periodo=${def}`);
  await abrirModulo(page, 'Inteligencia de Negocios');
  await abrirVistaInteligencia(page, 'rentabilidad');
  await esperarVistaInteligencia(page, 'rentabilidad');
  const recuadro = page.locator('[data-seccion="canceladas"]');
  await recuadro.waitFor({timeout: 20000});
  assert.ok((await texto(recuadro)).includes(`Canceladas antes de producción en el periodo: ${bi.canceladas.ordenes} orden(es) · ${dinero(bi.canceladas.importe)}`));
  assert.ok(bi.canceladas.ordenes >= 1 && bi.canceladas_en_produccion.ordenes >= 1);
  assert.ok((await texto(page.locator('[data-seccion="canceladas-produccion"]')))
    .includes(`Canceladas en producción en el periodo: ${bi.canceladas_en_produccion.ordenes} orden(es) · ${dinero(bi.canceladas_en_produccion.neto)} neto`));
  assert.equal(bi.costos.estado, 'ok', 'Finanzas con «Pagos y costos» ve el costo directo');
  const bc = bi.costos.costo_canceladas;
  // SPEC-INTELIGENCIA (D-B2): el costo de canceladas ya no se repite en Ventas; vive en Finanzas › Rentabilidad. Equivalente:
  // la cifra y el destajo pendiente siguen en el servidor, y Inteligencia no los repite.
  assert.ok(bc.participaciones_pendientes >= 1 && Number(bc.total) >= Number(conCosto.material), `el costo de canceladas del servidor incluye al menos el material perdido del caso (${conCosto.material}): ${bc.total}`);
  assert.equal(await page.locator('[data-seccion="costo-canceladas"]').count(), 0, 'Inteligencia no repite el costo de canceladas');
  await captura(page, '3-inteligencia-rentabilidad');
  assert.deepEqual(errores, []);
  await context.close();
});

test('Dentistas › portal de la clínica: «Tipos de trabajo» sin las órdenes canceladas (AUD-39)', async () => {
  const {context, page, errores} = await login('finanzas');
  const cli = await uno("SELECT cu.id,cu.display_name FROM customers cu JOIN customer_profiles cp ON (cp.laboratory_id,cp.customer_id)=(cu.laboratory_id,cu.id) WHERE cp.code=$1",
    [CLIENTE]);
  const portal = await api(page, `/dentistas/clientes/${cli.id}/portal`);
  assert.equal(portal.ve.tipos_trabajo, true, `${CLIENTE} tiene «Tipos de trabajo» en su portal`);
  // Oráculo en la base: trabajos vigentes de las órdenes NO canceladas del cliente, por categoría (las tres de esta suite están canceladas).
  const oraculo = (await owner.query(`SELECT ci.category AS categoria,count(*)::int AS trabajos,count(DISTINCT w.order_id)::int AS ordenes FROM works w
    JOIN orders o ON (o.laboratory_id,o.id)=(w.laboratory_id,w.order_id) JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(o.laboratory_id,o.id)
    JOIN work_versions v ON (v.laboratory_id,v.work_id,v.work_revision)=(w.laboratory_id,w.id,w.work_revision) JOIN catalog_items ci ON (ci.laboratory_id,ci.id)=(v.laboratory_id,v.catalog_item_id)
    WHERE w.laboratory_id=$1 AND o.customer_id=$2 AND w.retired_at IS NULL AND oa.cancelled_at IS NULL GROUP BY 1 ORDER BY 1`, [lab, cli.id])).rows;
  assert.deepEqual(portal.tipos.map(t => ({categoria: t.categoria, trabajos: t.trabajos, ordenes: t.ordenes})).sort((a, b) => a.categoria.localeCompare(b.categoria)), oraculo,
    'el servidor no cuenta las canceladas');
  await abrirModulo(page, 'Dentistas');
  await page.getByTestId('dent-tab-clinicas').click();
  await page.getByLabel('Buscar clínica').fill(CLIENTE);
  const tarjeta = page.getByRole('button', {name: `Abrir ficha de ${cli.display_name}`});
  await tarjeta.waitFor({timeout: 20000});
  await tarjeta.getByRole('button', {name: 'Abrir portal'}).click();
  const vista = page.getByRole('dialog', {name: 'Vista previa del portal de la clínica'});
  // SPEC-DENTISTAS: «Tipos de trabajo» ya no es pestaña: es una sección de Inicio del portal (mismos valores, sin canceladas).
  await vista.getByTestId('portal-tipos-nota').waitFor({timeout: 15000});
  assert.match(await vista.getByTestId('portal-tipos-nota').innerText(), /^Trabajos de sus órdenes por categoría, sin las canceladas\.$/);
  for (const t of portal.tipos) {
    await vista.getByText(`${t.trabajos} trabajos · ${t.ordenes} órdenes${t.monto !== undefined ? ` · ${dinero(t.monto)}` : ''}`).first().waitFor({timeout: 15000});
  }
  await captura(page, '4-portal-tipos-de-trabajo');
  assert.deepEqual(errores, []);
  await context.close();
});
