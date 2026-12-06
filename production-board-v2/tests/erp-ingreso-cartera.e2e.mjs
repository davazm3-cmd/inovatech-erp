// AUD-56, AUD-57 y AUD-59 en el navegador (perfil erp), con las cifras del servidor:
//  · AUD-56: la vista previa del portal muestra la cuenta de la clínica en «Estado de cuenta (resumen)»: cargos del mes (con la
//    cancelada), notas de crédito del mes aparte y el saldo; el estado de cuenta de Dentistas, las mismas cifras;
//  · AUD-59: la orden cancelada antes de producción con un pago aplicado va aparte, como «orden cancelada · por decidir», en la
//    antigüedad de Finanzas (pestaña, Resumen) y en Inteligencia › Finanzas;
//  · AUD-57: la pérdida registrada un periodo después de la cancelación sale en el costo de canceladas del periodo de su registro,
//    con la fecha de cancelación del periodo anterior.
// Inicia sesión real en Keycloak. MODIFICA datos: crea órdenes SINTÉTICAS, las aprueba, registra un pago y entrega y pierde
// material, y las cancela con los comandos reales (app en proceso sobre la misma base); la cancelación de AUD-57 se lleva a 40
// días atrás con SQL de dueño. Solo corre con el arnés aislado. Uso (desde production-board-v2):
//   env ERP_COMPOSE_PROJECT=inovatech-erp-dev ERP_DB_PORT=55442 ERP_OIDC_PORT=58092 node dev/erp/entorno-prueba.mjs --caso <c> \
//     --web 3026 --api 3126 -- node --test --test-concurrency=1 tests/erp-ingreso-cartera.e2e.mjs
// Con NAVEGADOR=firefox corre en Firefox (el navegador de David); con CARTERA_CAPTURAS=<carpeta> guarda una captura de cada vista.
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {mkdirSync} from 'node:fs';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {chromium, firefox} from 'playwright';
import {nuevaApp, cliente, sesion, capturarOrden, aprobarOrden, procesarEventos, pagosYCostos, owner, config} from '../apps/api/test-erp/helpers.js';

import {abrirModulo, abrirVistaFinanzas, barraFinanzas, abrirVistaInteligencia, esperarVistaInteligencia} from './_modulos.mjs';
import {poolRuntime} from '../apps/api/src/conexiones.js';
import {fecha} from '../apps/web/src/lib/fechas.js';
if (!/^302[1-9]$/.test(process.env.ERP_WEB_PORT ?? '')) {
  throw new Error('Esta suite escribe datos: exige ERP_WEB_PORT 3021–3029 (la web del arnés aislado); 3020 es la aplicación de trabajo.');
}
const BASE = `http://127.0.0.1:${process.env.ERP_WEB_PORT}`;
const OIDC_PORT = String(process.env.ERP_OIDC_PORT || 58091);
const MOTOR = process.env.NAVEGADOR === 'firefox' ? firefox : chromium;
const dinero = (v) => Number(v).toLocaleString('es-MX', {style: 'currency', currency: 'MXN', minimumFractionDigits: 2, maximumFractionDigits: 2});
const CAPTURAS = process.env.CARTERA_CAPTURAS ?? null;
if (CAPTURAS) mkdirSync(CAPTURAS, {recursive: true});
const captura = async (page, nombre) => {if (CAPTURAS) await page.screenshot({path: join(CAPTURAS, `${nombre}.png`), fullPage: true});};
const lab = config.labId;
const tz = config.laboratoryTimezone;
const sufijo = randomUUID().slice(0, 6).toUpperCase();
let app, http, runtime, browser;
const S = {};
const cuenta = {}, porDecidir = {}, posterior = {};
const uno = async (sql, args = []) => (await owner.query(sql, args)).rows[0];
const ok = (r, status = 200) => {assert.equal(r.status, status, JSON.stringify(r.body)); return r.body;};
const hoyMas = async dias => (await uno('SELECT ((clock_timestamp() AT TIME ZONE $1)::date+$2::int)::text AS d', [tz, dias])).d;
const clienteDe = code => uno(`SELECT cu.id,cu.display_name FROM customers cu JOIN customer_profiles cp ON (cp.laboratory_id,cp.customer_id)=(cu.laboratory_id,cu.id)
  WHERE cu.laboratory_id=$1 AND cp.code=$2`, [lab, code]);
const cargoYFolio = orderId => uno(`SELECT ch.id,ch.amount::text AS importe,oa.folio FROM order_admin oa
  LEFT JOIN charges ch ON (ch.laboratory_id,ch.order_id,ch.kind)=(oa.laboratory_id,oa.order_id,'orden') WHERE oa.laboratory_id=$1 AND oa.order_id=$2`, [lab, orderId]);
async function cancelar(orderId, reason) {
  const d = ok(await http.get(S.admin, `/api/v1/tablero/ordenes/${orderId}`));
  return ok(await http.post(S.admin, `/api/v1/tablero/ordenes/${orderId}/cancelacion`, {expected_revision: d.revision, reason}));
}

before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  runtime = poolRuntime(config);
  for (const u of ['admin', 'recepcion', 'coordinador', 'almacen', 'finanzas']) S[u] = await sesion(u);
  // DEC-5: «Pagos y costos» a Finanzas, como lo haría el administrador del laboratorio, para ver el costo de las canceladas.
  await pagosYCostos(http, S.admin, ['finanzas']);
  // 1. AUD-56 (CLN-007): aprobada y cancelada hoy antes de producción, sin pagos (D28: nota automática por el total). Su cargo y su
  //    nota son del mes: la cuenta los muestra por separado.
  let o = await capturarOrden(http, S.recepcion, {customerCode: 'CLN-007', patient: 'Paciente AUD-56 · SINTÉTICO'});
  await aprobarOrden(http, S.coordinador, o.orderId);
  let can = await cancelar(o.orderId, 'Recorrido AUD-56 · SINTÉTICO');
  assert.ok(can.credit_note, 'D28: nota automática');
  Object.assign(cuenta, {orderId: o.orderId, ...(await cargoYFolio(o.orderId))});
  // 2. AUD-59 (CLN-008): aprobada, con un pago de Finanzas aplicado a su cargo y cancelada antes de producción: D28 no pone la nota
  //    y cobranza decide; su saldo queda «por decidir».
  o = await capturarOrden(http, S.recepcion, {customerCode: 'CLN-008', patient: 'Paciente AUD-59 · SINTÉTICO'});
  await aprobarOrden(http, S.coordinador, o.orderId);
  const cargo = await cargoYFolio(o.orderId);
  const ctx = ok(await http.get(S.finanzas, '/api/v1/finanzas/contadores')).contextos_pago[0].context_id;
  const cta = ok(await http.get(S.finanzas, `/api/v1/finanzas/cuentas/${o.customerId}`));
  ok(await http.post(S.finanzas, '/api/v1/finanzas/pagos', {context_id: ctx, customer_id: o.customerId, amount: '100.00', method: 'efectivo', received_on: await hoyMas(0),
    expected_account_revision: cta.revision, applications: [{charge_id: cargo.id, amount: '100.00'}]}), 201);
  can = await cancelar(o.orderId, 'Recorrido AUD-59 · SINTÉTICO');
  assert.equal(can.credit_note, null, 'con un pago aplicado decide cobranza');
  Object.assign(porDecidir, {orderId: o.orderId, ...cargo, saldo: (await uno('SELECT ($1::numeric-100)::numeric(14,2)::text AS s', [cargo.importe])).s});
  // 3. AUD-57 (CLN-001): aprobada sin llegar a producción, con su colorante entregado, cancelada hace 40 días (P1) y con lo
  //    entregado perdido hoy (P2): ese costo cuenta hoy, no en el periodo de la cancelación.
  o = await capturarOrden(http, S.recepcion, {customerCode: 'CLN-001', patient: 'Paciente AUD-57 · SINTÉTICO'});
  await aprobarOrden(http, S.coordinador, o.orderId);
  await procesarEventos(runtime, o.orderId);
  const res = await uno(`SELECT r.id,r.warehouse_id,r.quantity::text AS q,r.sku_id FROM stock_reservations r JOIN skus s ON (s.laboratory_id,s.id)=(r.laboratory_id,r.sku_id)
    WHERE r.laboratory_id=$1 AND r.work_id=$2 AND s.code='SKU-COLORANTE' AND r.status IN ('reservada','faltante')`, [lab, o.workIds[0]]);
  assert.ok(res, 'reserva de colorante');
  let r = ok(await http.post(S.almacen, '/api/v1/inventario/recepciones', {contract_version: '1', warehouse_id: res.warehouse_id, reference: `Recorrido AUD-57 ${sufijo}`,
    lines: [{sku_id: res.sku_id, new_lot: {code: `R57-${sufijo}`, expires_at: await hoyMas(400)}, quantity: '5'}]}), 201);
  r = ok(await http.post(S.almacen, '/api/v1/inventario/surtidos', {contract_version: '1', order_id: o.orderId, warehouse_id: res.warehouse_id,
    lines: [{reservation_id: res.id, lot_id: r.lines[0].lot_id, quantity: res.q}]}), 201);
  const entrega = r.movements[0].movement_id;
  await cancelar(o.orderId, 'Recorrido AUD-57 · SINTÉTICO');
  const p1Dia = await hoyMas(-40);
  const c = await owner.connect();
  try {
    await c.query('BEGIN');
    await c.query('SET LOCAL session_replication_role = replica');
    await c.query("UPDATE order_admin SET cancelled_at=($3::date::timestamp+time '10:00') AT TIME ZONE $4 WHERE laboratory_id=$1 AND order_id=$2", [lab, o.orderId, p1Dia, tz]);
    await c.query(`UPDATE charge_credits x SET created_at=($3::date::timestamp+time '10:00') AT TIME ZONE $4 FROM charges ch
      WHERE (ch.laboratory_id,ch.id)=(x.laboratory_id,x.charge_id) AND ch.laboratory_id=$1 AND ch.order_id=$2`, [lab, o.orderId, p1Dia, tz]);
    await c.query('COMMIT');
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally {c.release();}
  const k = await uno('SELECT revision::text AS revision,pending::text AS pending FROM inventory_delivery_custody WHERE laboratory_id=$1 AND delivery_movement_id=$2', [lab, entrega]);
  const motivo = (await uno("SELECT code FROM tech_catalog_items WHERE laboratory_id=$1 AND catalog_key='motivos_merma' AND active ORDER BY ordinal,code LIMIT 1", [lab])).code;
  ok(await http.post(S.almacen, `/api/v1/inventario/material-entregado/${entrega}/resolucion`, {expected_revision: k.revision,
    lines: [{kind: 'perdido', quantity: k.pending, reason_code: motivo, note: 'Recorrido AUD-57: perdido un periodo después de la cancelación · SINTÉTICO'}]}));
  const m = await uno("SELECT round(sum(quantity*unit_cost),2)::text AS v FROM inventory_material_charges($1,'promedio_ponderado') WHERE order_id=$2", [lab, o.orderId]);
  assert.ok(Number(m.v) > 0, 'la pérdida tiene costo');
  Object.assign(posterior, {orderId: o.orderId, material: m.v, p1Dia, folio: (await cargoYFolio(o.orderId)).folio});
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
  // Desde aquí, ninguna lectura de la API debe responder con error (antes de iniciar sesión, /session responde 401).
  page.on('response', r => {if (r.url().includes('/api/v1/') && r.status() >= 400) errores.push(`http ${r.status()} ${r.url().replace(BASE, '')}`);});
  return {context, page, errores};
}
const api = (page, url) => page.evaluate(async (u) => (await fetch(`/api/v1${u}`)).json(), url);
const texto = async (locator) => (await locator.innerText()).replace(/\s+/g, ' ');
async function irAFinanzas(page) {
  await abrirModulo(page, 'Finanzas');
  await barraFinanzas(page).waitFor({timeout: 15000});
}

test('Dentistas: el portal y el estado de cuenta muestran los cargos del mes, las notas del mes aparte y el saldo (AUD-56)', async () => {
  const {context, page, errores} = await login('finanzas');
  const cli = await clienteDe('CLN-007');
  const portal = await api(page, `/dentistas/clientes/${cli.id}/portal`);
  assert.equal(portal.cuenta_visible, true, 'CLN-007 tiene «Estado de cuenta» en su portal y Finanzas ve la economía');
  const c = portal.cuenta;
  assert.ok(Number(c.cargos_mes) >= Number(cuenta.importe) && Number(c.notas_credito_mes) >= Number(cuenta.importe),
    `el cargo de la cancelada está en los cargos del mes y su nota en las notas del mes: ${JSON.stringify({cargos: c.cargos_mes, notas: c.notas_credito_mes})}`);
  await abrirModulo(page, 'Dentistas');
  await page.getByTestId('dent-tab-clinicas').click();
  await page.getByLabel('Buscar clínica').fill('CLN-007');
  const tarjeta = page.getByRole('button', {name: `Abrir ficha de ${cli.display_name}`});
  await tarjeta.waitFor({timeout: 20000});
  await tarjeta.getByRole('button', {name: 'Abrir portal'}).click();
  const vista = page.getByRole('dialog', {name: 'Vista previa del portal de la clínica'});
  const resumen = vista.getByTestId('portal-cuenta-resumen');
  await resumen.waitFor({timeout: 20000});
  // SPEC-DENTISTAS: el portal titula la sección «Su cuenta» (antes «Estado de cuenta (resumen)»); mismas cifras.
  assert.match(await texto(resumen), /Su cuenta/);
  assert.ok((await texto(vista.getByTestId('portal-cargos-mes'))).includes(dinero(c.cargos_mes)), 'cargos del mes del servidor');
  assert.ok((await texto(vista.getByTestId('portal-notas-mes'))).includes(dinero(c.notas_credito_mes)), 'notas de crédito del mes, aparte');
  // SPEC-DENTISTAS: lo que antes se leía en el detalle del Estado de cuenta de Dentistas («Cargos del mes» / «Notas de crédito del mes»,
  // equal con el servidor) vive ahora en las tarjetas de Inicio del portal: misma etiqueta y mismo valor exacto.
  for (const [id, etiq, valor] of [['portal-cargos-mes', 'Cargos del mes', c.cargos_mes], ['portal-notas-mes', 'Notas de crédito del mes', c.notas_credito_mes]]) {
    const tarj = vista.getByTestId(id);
    assert.equal((await tarj.locator('p').nth(0).innerText()).trim(), etiq);
    assert.equal((await tarj.locator('p').nth(1).innerText()).trim(), dinero(valor));
  }
  assert.ok((await texto(vista.getByTestId('portal-saldo'))).includes(dinero(c.saldo)), 'saldo');
  assert.doesNotMatch(await texto(resumen), /-\$|−\$/, 'ningún importe negativo');
  await captura(page, '1-portal-cuenta');
  await vista.getByRole('button', {name: 'Cerrar portal'}).click();

  // Estado de cuenta de Dentistas: el detalle del cliente da las mismas cifras de la cuenta.
  const e = (await api(page, `/dentistas/estado-cuenta/clientes/${cli.id}`)).resumen;
  assert.deepEqual([e.cargos_mes, e.notas_credito_mes], [c.cargos_mes, c.notas_credito_mes], 'la misma cuenta que el portal');
  // SPEC-DENTISTAS: el Estado de cuenta ya no es vista de Dentistas (a); el cargo, su nota y el saldo viven en Finanzas › Estados (b).
  assert.equal(await page.getByTestId('dent-tab-estado-cuenta').count(), 0, 'Estado de cuenta ya no es pestaña de Dentistas');
  await abrirModulo(page, 'Finanzas');
  await abrirVistaFinanzas(page, 'estados');
  await page.getByLabel('Cliente del estado de cuenta').click();
  await page.getByRole('option', {name: cli.display_name}).click();
  await page.getByLabel('Periodo', {exact: true}).click();
  await page.getByRole('option', {name: 'Desde el inicio', exact: true}).click();
  const det = page.getByTestId('fin-estado-cuenta');
  await det.waitFor({timeout: 20000});
  const cargoFolio = (await uno('SELECT folio FROM charges WHERE laboratory_id=$1 AND id=$2', [lab, cuenta.id])).folio;
  const notaFolio = (await uno('SELECT folio FROM charge_credits WHERE laboratory_id=$1 AND charge_id=$2 ORDER BY created_at LIMIT 1', [lab, cuenta.id])).folio;
  assert.ok((await texto(page.getByTestId(`fin-mov-${cargoFolio}`))).includes(dinero(cuenta.importe)), 'el cargo de la cancelada, con su importe');
  assert.ok((await texto(page.getByTestId(`fin-mov-${notaFolio}`))).includes(dinero(cuenta.importe)), 'su nota de crédito, aparte, con su importe');
  assert.ok((await texto(det)).includes(`por cobrar ${dinero(c.saldo)}`), 'el mismo saldo que el portal');
  await captura(page, '2-finanzas-estado-cuenta');
  assert.deepEqual(errores, []);
  await context.close();
});

test('Finanzas e Inteligencia: «Orden cancelada · por decidir» aparte de los tramos de la antigüedad (AUD-59)', async () => {
  const {context, page, errores} = await login('finanzas');
  const aging = await api(page, '/finanzas/aging');
  const pd = aging.por_decidir;
  const item = pd.items.find(i => i.order_folio === porDecidir.folio);
  assert.deepEqual(item && item.balance, porDecidir.saldo, 'el servidor la lista aparte con su saldo');
  const cuadra = await uno('SELECT sum(x::numeric)=$2::numeric AS ok FROM unnest($1::text[]) x', [[...aging.tramos.map(t => t.monto), pd.monto], aging.total]);
  assert.ok(cuadra.ok, 'tramos + por decidir = saldo total');
  await irAFinanzas(page);
  await abrirVistaFinanzas(page, 'aging');
  const bloque = page.getByTestId('fin-aging-por-decidir');
  await bloque.waitFor({timeout: 20000});
  const t = await texto(bloque);
  assert.ok(t.includes('Orden cancelada · por decidir') && t.includes(dinero(pd.monto)), t);
  assert.ok((await texto(page.getByTestId(`fin-por-decidir-${porDecidir.folio}`))).includes(dinero(porDecidir.saldo)), 'la orden, con su saldo');
  // SPEC-FINANZAS D-F7: sin la fórmula en pantalla; el total y lo por decidir incluido se muestran con las cifras del servidor.
  const totalTxt = await texto(page.getByTestId('fin-aging-total'));
  assert.ok(totalTxt.includes(dinero(aging.total)) && totalTxt.includes(`incluidos ${dinero(pd.monto)}`), `el total cuadra en pantalla: ${totalTxt}`);
  const tabla = await texto(page.getByTestId('fin-aging-clientes'));
  assert.ok(/por decidir/i.test(tabla) && tabla.includes(dinero(porDecidir.saldo)), `columna aparte por cliente: ${tabla}`);
  await captura(page, '3-finanzas-aging');
  // El panel lateral se retiró y la pestaña Resumen pasó a ventana: la antigüedad con lo por decidir aparte vive en Antigüedad (arriba)
  // y en el Resumen el vencido muestra lo por decidir aparte, con la cifra de los contadores.
  assert.equal(await page.getByTestId('fin-summary').count(), 0, 'sin panel lateral');
  await abrirVistaFinanzas(page, 'resumen');
  const vencidoResumen = page.getByTestId('fin-resumen-vencido');
  await vencidoResumen.waitFor({timeout: 20000});
  const rv = await api(page, '/finanzas/resumen');
  if (rv.vencido_por_decidir?.cargos > 0) assert.ok((await texto(vencidoResumen)).includes(`aparte, ${rv.vencido_por_decidir.etiqueta.toLowerCase()}: ${dinero(rv.vencido_por_decidir.monto)} vencido`), await texto(vencidoResumen));
  await page.keyboard.press('Escape');
  // Inteligencia › Finanzas: aparte de los rangos de la cartera.
  const def = (await api(page, '/inteligencia/resumen')).periodo_default;
  const fin = await api(page, `/inteligencia/finanzas?periodo=${def}`);
  assert.ok(fin.aging.por_decidir.items.some(i => i.orden === porDecidir.folio), 'Inteligencia la lista aparte');
  await abrirModulo(page, 'Inteligencia de Negocios');
  await abrirVistaInteligencia(page, 'areas');
  await esperarVistaInteligencia(page, 'areas');
  // SPEC-INTELIGENCIA: Áreas muestra el saldo vencido con su cobertura; la lista por orden ya no vive en Inteligencia.
  const kv = page.locator('[data-area="finanzas"] [data-kpi="finanzas.vencido"]');
  await kv.waitFor({timeout: 20000});
  // La tarjeta muestra el vencido del servidor (sin lo por decidir, AUD-68) y, si lo por decidir ya está vencido, lo dice aparte con
  // la cifra del servidor; la lista por orden se comprobó arriba en Finanzas › Antigüedad y en la API de Inteligencia.
  const kpiVencido = fin.kpis.find(x => x.id === 'finanzas.vencido');
  assert.equal(await kv.locator('[data-valor]').getAttribute('data-valor'), String(kpiVencido.valor ?? ''), 'la tarjeta muestra el vencido del servidor');
  const apartado = /(sin|incluye) (\$[\d.,]+ de \d+ orden\(es\) cancelada\(s\) · por decidir(?:, vencidas)?)/.exec(kpiVencido.cobertura || '');
  if (apartado) assert.equal(await texto(kv.locator('[data-por-decidir]')), `${apartado[1] === 'sin' ? 'No incluye' : 'Incluye'} ${apartado[2]}`, 'la tarjeta lo muestra aparte, con la cifra del servidor');
  else assert.equal(await kv.locator('[data-por-decidir]').count(), 0, 'sin nota cuando el servidor no trae lo por decidir en esta cifra');
  await captura(page, '4-inteligencia-finanzas');
  assert.deepEqual(errores, []);
  await context.close();
});

test('Finanzas › Rentabilidad: la pérdida registrada un periodo después de la cancelación sale en el periodo de su registro (AUD-57)', async () => {
  const {context, page, errores} = await login('finanzas');
  const p2 = {desde: await hoyMas(-29), hasta: await hoyMas(0)}, p1 = {desde: await hoyMas(-59), hasta: await hoyMas(-30)};
  const fin2 = await api(page, `/finanzas/rentabilidad/ordenes?desde=${p2.desde}&hasta=${p2.hasta}`);
  const k = fin2.costo_canceladas.items.find(i => i.order_id === posterior.orderId);
  assert.deepEqual(k && [k.material, k.cancelada_el, k.cancelada_antes_del_periodo], [posterior.material, posterior.p1Dia, true],
    'el servidor la pone en el periodo de la pérdida, con su cancelación del periodo anterior');
  const fin1 = await api(page, `/finanzas/rentabilidad/ordenes?desde=${p1.desde}&hasta=${p1.hasta}`);
  assert.ok(!fin1.costo_canceladas.items.some(i => i.order_id === posterior.orderId), 'el periodo de la cancelación no la suma');
  await irAFinanzas(page);
  await abrirVistaFinanzas(page, 'rentabilidad', 'por-orden');
  const fila = page.getByTestId(`rent-costo-cancelada-${posterior.folio}`);
  await fila.waitFor({timeout: 20000});
  const f = await texto(fila);
  assert.ok(f.includes(`material ${dinero(posterior.material)}`) && f.includes(`cancelada antes de producción el ${fecha(posterior.p1Dia)}`), f);
  await fila.scrollIntoViewIfNeeded();
  await captura(page, '5-finanzas-costo-canceladas');
  assert.deepEqual(errores, []);
  await context.close();
});
