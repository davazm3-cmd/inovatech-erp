// Decisiones de David del 2026-10-08 (AUD-115, AUD-117, AUD-121 y AUD-122; migración 078) en el navegador (Chromium y Firefox, el
// navegador de David), con inicio de sesión real en Keycloak, sobre la base SEMBRADA. Los datos se preparan con los comandos reales
// (sesiones sintéticas del arnés); la pantalla se revisa con la sesión de cada usuario:
//  · AUD-115: «Orden … regresada a revisión» sale de «No leídas» en la campana cuando la orden se aprueba, para quien revisa órdenes.
//  · AUD-117: en Finanzas › Facturas de proveedor, una factura cuyo excedente subió por encima de lo autorizado (Inventarios corrigió
//    una recepción) dice cuánto subió, cuánto se paga y qué falta por autorizar; otra persona autoriza lo nuevo desde el diálogo.
//  · AUD-121 y AUD-122: Configuración › Notificaciones › Planificador de avisos: un interruptor por tarea, apagado de fábrica; sin
//    tareas encendidas avisa que no corre; cada ejecución dice «A nombre de: Sistema (planificador)» y quién lo encendió.
// MODIFICA datos (deja el planificador apagado): solo contra una base de PRUEBA, con el arnés aislado:
//   node dev/erp/entorno-prueba.mjs --caso t15_nav --web 3024 --api 3124 -- node --test --test-concurrency=1 tests/erp-avisos-cxp-planificador.e2e.mjs
//   (con NAVEGADOR=firefox, la misma suite en Firefox)
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {chromium, firefox} from 'playwright';
import {abrirModulo, abrirVistaFinanzas} from './_modulos.mjs';
import {nuevaApp, cliente, sesion, owner, config, USERS, ALMACEN_PRINCIPAL, capturarOrden, aprobarOrden} from '../apps/api/test-erp/helpers.js';
import {darPagosYCostos, quitarPagosYCostos} from './_pagos-costos.mjs';

if (!/^302[1-9]$/.test(process.env.ERP_WEB_PORT ?? '')) {
  throw new Error('Esta suite escribe datos: exige ERP_WEB_PORT 3021–3029 (la web del arnés aislado); 3020 es la aplicación de trabajo.');
}
const BASE = `http://127.0.0.1:${process.env.ERP_WEB_PORT}`;
const OIDC_PORT = String(process.env.ERP_OIDC_PORT || 58091);
const MOTOR = process.env.NAVEGADOR === 'firefox' ? firefox : chromium;
const lab = config.labId;
const sufijo = randomUUID().slice(0, 6).toUpperCase();
const ok = (r, status = 200) => {assert.equal(r.status, status, JSON.stringify(r.body)); return r.body;};
const uno = async (sql, args = []) => (await owner.query(sql, args)).rows[0];
let browser, app, http;
const S = {};
// Recepción ya no trae «Pagos y costos» de fábrica (David, 2026-12-08): esta prueba se lo da como lo haría el administrador.
before(async () => { await darPagosYCostos(owner);
  browser = await MOTOR.launch();
  app = await nuevaApp({planificador: {iniciar: false}});
  http = cliente(app);
  for (const u of ['admin', 'coordinador', 'recepcion', 'almacen', 'finanzas']) S[u] = await sesion(u);
});
after(async () => { await quitarPagosYCostos(owner);await browser?.close(); await app?.close(); await owner.end();});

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
  await page.getByTestId('aviso-entorno').waitFor({timeout: 30000});
  return {context, page, errores};
}
const modulo = (page, nombre) => abrirModulo(page, nombre);
async function categoria(page, nombre) {
  await modulo(page, 'Configuración');
  await page.getByRole('complementary').filter({has: page.getByPlaceholder('Buscar configuración…')}).getByRole('button', {name: nombre, exact: true}).click();
}
// Campana: los títulos visibles con el filtro indicado («Todas» o «No leídas»), después de recargar la página.
async function campana(page, filtro) {
  await page.goto(`${BASE}/`);
  await page.getByTestId('aviso-entorno').waitFor({timeout: 30000});
  await page.getByRole('button', {name: 'Notificaciones', exact: true}).click();
  const panel = page.getByRole('dialog').filter({hasText: 'Marcar todas'});
  await panel.waitFor();
  await panel.getByRole('button', {name: filtro, exact: true}).click();
  await page.waitForTimeout(300);
  return panel;
}

test('AUD-115: «Orden … regresada a revisión» sale de «No leídas» al aprobar la orden', {timeout: 180000}, async () => {
  const o = await capturarOrden(http, S.recepcion, {customerCode: 'CLN-001', patient: `Paciente e2e AUD-115 ${sufijo} · SINTÉTICO`});
  const detalle = async () => ok(await http.get(S.coordinador, `/api/v1/tablero/ordenes/${o.orderId}`));
  ok(await http.post(S.coordinador, `/api/v1/tablero/ordenes/${o.orderId}/revision`, {expected_revision: (await detalle()).revision, observations: 'Falta el color (e2e) · SINTÉTICO'}));
  ok(await http.post(S.admin, `/api/v1/tablero/ordenes/${o.orderId}/regreso-revision`, {expected_revision: (await detalle()).revision, reason: 'Se devolvió por error (e2e) · SINTÉTICO'}));
  const titulo = `Orden ${(await detalle()).folio} regresada a revisión`;
  const coord = await login('coordinador');
  try {
    let panel = await campana(coord.page, 'No leídas');
    await panel.getByText(titulo).waitFor({timeout: 15000});
    await coord.page.keyboard.press('Escape');
    await aprobarOrden(http, S.coordinador, o.orderId);
    panel = await campana(coord.page, 'No leídas');
    assert.equal(await panel.getByText(titulo).count(), 0, 'resuelto: ya no está entre las no leídas');
    await panel.getByRole('button', {name: 'Todas', exact: true}).click();
    await panel.getByText(titulo).waitFor({timeout: 15000});
    const fila = panel.locator('li').filter({hasText: titulo});
    assert.equal(await fila.getByRole('button').getAttribute('title'), 'Marcar como no leído', 'se ve leído; no se borró');
    assert.deepEqual(coord.errores, []);
  } finally {
    await coord.context.close();
  }
});

test('AUD-117: la factura cuyo excedente subió por encima de lo autorizado lo dice y otra persona autoriza lo nuevo', {timeout: 240000}, async () => {
  // Compra real: 10 × 92.50 (925.00); llegan 6 (555.00); Finanzas factura toda la OC (excede 370.00) y Administración lo autoriza.
  const prv = ok(await http.post(S.almacen, '/api/v1/inventario/proveedores', {code: `PRV7-${sufijo}`, name: `Proveedor e2e AUD-117 ${sufijo} · EJEMPLO`}), 201);
  const sku = (await uno("SELECT id FROM skus WHERE laboratory_id=$1 AND code='SKU-TORNILLO'", [lab])).id;
  const oc = ok(await http.post(S.almacen, '/api/v1/inventario/compras/ordenes', {supplier_id: prv.supplier_id, warehouse_id: ALMACEN_PRINCIPAL, lines: [{sku_id: sku, quantity: '10'}]}), 201);
  let r = ok(await http.post(S.recepcion, `/api/v1/inventario/compras/ordenes/${oc.purchase_order_id}/precios`, {expected_revision: oc.revision, lines: [{line: 1, unit_cost: '92.5'}]}));
  r = ok(await http.post(S.admin, `/api/v1/inventario/compras/ordenes/${oc.purchase_order_id}/aprobacion`, {expected_revision: r.revision, note: 'e2e AUD-117'}));
  r = ok(await http.post(S.almacen, `/api/v1/inventario/compras/ordenes/${oc.purchase_order_id}/envio`, {expected_revision: r.revision}));
  const caduca = (await uno("SELECT ((clock_timestamp() AT TIME ZONE 'America/Mexico_City')::date+300)::text AS d")).d;
  ok(await http.post(S.almacen, `/api/v1/inventario/compras/ordenes/${oc.purchase_order_id}/recepcion`, {expected_revision: r.revision,
    lines: [{line: 1, new_lot: {code: `L7-${sufijo}`, expires_at: caduca}, quantity: '6'}]}), 201);
  const det = ok(await http.get(S.finanzas, `/api/v1/finanzas/cxp/compras/${oc.purchase_order_id}`));
  const hoy = (await uno("SELECT (clock_timestamp() AT TIME ZONE 'America/Mexico_City')::date::text AS d")).d;
  const f = ok(await http.post(S.finanzas, '/api/v1/finanzas/cxp/facturas', {purchase_order_id: oc.purchase_order_id, receipt_ids: det.receipts.map(x => x.id),
    supplier_folio: `E7-${sufijo}`, invoice_date: hoy, amount: '925.00', expected_supplier_revision: det.supplier_revision}), 201);
  assert.equal(f.excess, '370.00');
  const revProveedor = async () => ok(await http.get(S.finanzas, `/api/v1/finanzas/cxp/proveedores/${prv.supplier_id}`)).revision;
  ok(await http.post(S.admin, `/api/v1/finanzas/cxp/facturas/${f.invoice_id}/autorizacion-excedente`, {reason: 'Flete pactado (e2e AUD-117)', expected_supplier_revision: await revProveedor()}));
  // Inventarios corrige 2 de las 6 recibidas: lo recibido baja a 370.00 y el excedente sube a 555.00 (185.00 por encima de lo autorizado).
  const mov = (await uno('SELECT movement_id FROM inventory_purchase_receipt_lines WHERE laboratory_id=$1 AND purchase_order_id=$2', [lab, oc.purchase_order_id])).movement_id;
  ok(await http.post(S.almacen, `/api/v1/inventario/movimientos/${mov}/correccion`, {quantity: '2', reason: 'Se capturó de más (e2e AUD-117) · SINTÉTICO'}), 201);

  const abrirFacturas = async page => {
    await page.goto(`${BASE}/`);
    await page.getByTestId('aviso-entorno').waitFor({timeout: 30000});
    await abrirModulo(page, 'Finanzas');
    await abrirVistaFinanzas(page, 'compras');
    await page.getByRole('tab', {name: 'Facturas de proveedor', exact: true}).click();
    await page.getByLabel('Buscar facturas de proveedor').fill(f.folio);
    await page.getByTestId(`cxp-factura-${f.folio}`).waitFor({timeout: 15000});
  };
  const fin = await login('finanzas');
  const adm = await login('admin-lab');
  try {
    await abrirFacturas(fin.page);
    assert.match(await fin.page.getByTestId(`cxp-excedente-${f.folio}`).innerText(),
      /El excedente subió a \$555\.00: \$185\.00 por encima de lo autorizado pide autorización; se pagan hasta \$740\.00/);
    assert.match(await fin.page.getByTestId(`cxp-excedente-autorizado-${f.folio}`).innerText(), /Excedente de \$370\.00 autorizado por/);
    assert.equal(await fin.page.getByTestId(`cxp-autorizar-${f.folio}`).isDisabled(), true, 'quien registró la factura no autoriza lo nuevo');
    // Otra persona (Administración) autoriza lo nuevo desde el diálogo, que dice cuánto.
    await abrirFacturas(adm.page);
    await adm.page.getByTestId(`cxp-autorizar-${f.folio}`).click();
    const dialogo = adm.page.getByRole('dialog');
    await dialogo.getByText(/El excedente subió a \$555\.00 después de autorizarse: autorizas los \$185\.00 nuevos/).waitFor();
    await adm.page.fill('#cxp-motivo', 'El proveedor justificó el cobro (e2e AUD-117)');
    await dialogo.getByRole('button', {name: 'Autorizar excedente'}).click();
    await adm.page.getByTestId(`cxp-excedente-autorizado-${f.folio}`).filter({hasText: '$555.00'}).waitFor({timeout: 15000});
    assert.equal(await adm.page.getByTestId(`cxp-excedente-${f.folio}`).count(), 0, 'ya no pide autorización');
    const auts = (await owner.query('SELECT authorized_excess::text AS e FROM supplier_invoice_excess_authorizations WHERE laboratory_id=$1 AND invoice_id=$2 ORDER BY authorized_excess',
      [lab, f.invoice_id])).rows.map(x => x.e);
    assert.deepEqual(auts, ['370.00', '555.00']);
    assert.deepEqual([...fin.errores, ...adm.errores], []);
  } finally {
    await fin.context.close(); await adm.context.close();
  }
});

test('AUD-121 y AUD-122: el planificador tiene un interruptor por tarea, apagado de fábrica, y corre a nombre de «Sistema (planificador)»', {timeout: 240000}, async () => {
  const adm = await login('admin-lab');
  const {page} = adm;
  const admin = (await uno('SELECT display_name FROM users WHERE laboratory_id=$1 AND id=$2', [lab, USERS.admin])).display_name;
  try {
    await categoria(page, 'Notificaciones');
    const sec = page.getByRole('region', {name: 'Planificador de avisos'});
    await sec.getByTestId('planificador').waitFor({timeout: 20000});
    assert.equal(await sec.getByTestId('planificador-estado').getAttribute('data-estado'), 'apagado');
    assert.match(await sec.getByTestId('planificador-corre-como').innerText(), /a nombre de «Sistema \(planificador\)»/);
    // Cinco tareas, todas apagadas de fábrica.
    const ids = ['equipos.alertas', 'finanzas.vencidos', 'inteligencia.pronostico', 'logistica.alertas', 'ordenes.sin_avance'];
    for (const id of ids) {
      const s = sec.getByTestId(`planificador-tarea-${id}`);
      assert.equal(await s.getAttribute('aria-checked'), 'false', `${id} apagada de fábrica`);
    }
    for (const nombre of ['Órdenes sin avance', 'Pronóstico semanal']) await sec.getByText(nombre, {exact: true}).waitFor();
    // Encendido con frecuencia pero sin tareas: avisa que no corre.
    await sec.getByTestId('planificador-encendido').click();
    await sec.getByTestId('planificador-frecuencia').fill('60');
    await sec.getByText('Encendido sin ninguna tarea encendida no corre').waitFor();
    // Con dos tareas encendidas, se guarda con motivo.
    await sec.getByTestId('planificador-tarea-ordenes.sin_avance').click();
    await sec.getByTestId('planificador-tarea-inteligencia.pronostico').click();
    assert.equal(await sec.getByText('Encendido sin ninguna tarea encendida no corre').count(), 0);
    await sec.getByTestId('planificador-motivo').fill(`Prueba e2e AUD-122 ${sufijo} · SINTÉTICO`);
    await sec.getByTestId('planificador-guardar').click();
    await sec.locator('[data-testid="planificador-estado"][data-estado="encendido"]').waitFor({timeout: 20000});
    const [v] = (await owner.query('SELECT tasks FROM scheduler_settings_versions WHERE laboratory_id=$1 ORDER BY revision DESC LIMIT 1', [lab])).rows;
    assert.deepEqual(v.tasks, {'equipos.alertas': false, 'finanzas.vencidos': false, 'inteligencia.pronostico': true, 'logistica.alertas': false, 'ordenes.sin_avance': true});
    // Una ejecución (la de esta prueba, con su propio instante).
    let r;
    for (let i = 0; i < 20; i++) {
      r = await app.planificador.tick({ahora: '2026-10-08T10:30:00Z'});
      if (r.estado !== 'ocupado') break;
      await page.waitForTimeout(500);
    }
    assert.ok(['ejecutada', 'ya_corrio'].includes(r.estado), JSON.stringify(r));
    await categoria(page, 'Identidad visual');
    await categoria(page, 'Notificaciones');
    await sec.getByTestId('planificador-ejecucion').first().waitFor({timeout: 20000});
    assert.equal(await sec.getByTestId('planificador-actor').first().innerText(), 'Sistema (planificador)');
    assert.equal(await sec.getByTestId('planificador-encendido-por').first().innerText(), admin);
    assert.match(await sec.locator('tbody').innerText(), /Órdenes sin avance: \d+ evaluado\(s\), \d+ aviso\(s\) nuevo\(s\)/);
    assert.match(await sec.locator('tbody').innerText(), /Pronóstico semanal: (registrado para la semana del|la semana del \d{4}-\d{2}-\d{2} ya tenía pronóstico)/);
    // Se apaga.
    await sec.getByTestId('planificador-encendido').click();
    await sec.getByTestId('planificador-motivo').fill(`Fin de la prueba e2e AUD-122 ${sufijo} · SINTÉTICO`);
    await sec.getByTestId('planificador-guardar').click();
    await sec.locator('[data-testid="planificador-estado"][data-estado="apagado"]').waitFor({timeout: 20000});
    assert.deepEqual(adm.errores, []);
  } finally {
    await adm.context.close();
  }
});
