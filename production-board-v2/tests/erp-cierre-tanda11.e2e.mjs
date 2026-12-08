// Cierre de la undécima tanda: decisiones del 2026-10-08 (noche), sugerencias aceptadas por autorización previa de David, en el
// navegador (Chromium y Firefox, el navegador de David) con inicio de sesión real en Keycloak, sobre la base SEMBRADA. Los datos se
// preparan con los comandos reales (sesiones sintéticas del arnés); la pantalla se revisa con la sesión de cada usuario:
//  · AUD-126: «Excedente de FP-… subió» llega a la campana de quien autoriza excedentes (no a quien registró la factura, con la
//    regla encendida) y su regla aparece en Configuración › Notificaciones › Avisos.
//  · AUD-127: en Finanzas › Facturas de proveedor, la factura ya pagada cuyo excedente subió dice «Pagada por encima de lo
//    autorizado», que no se revirtió ningún pago y que pide una autorización posterior; otra persona la autoriza desde el diálogo y
//    la marca queda («ya se autorizó después»). Quien solo lee Finanzas ve la marca, sin importes.
//  · AUD-128: en el teléfono (menos de 768 px) la barra ejecutiva va compacta en todos los módulos, también Órdenes y Producción, sin
//    botón para desplegarla; a 800 px, Órdenes la muestra completa como antes.
// MODIFICA datos (una compra, una factura y su pago sintéticos): solo contra una base de PRUEBA, con el arnés aislado:
//   env ERP_COMPOSE_PROJECT=inovatech-erp-dev ERP_DB_PORT=55442 ERP_OIDC_PORT=58092 node dev/erp/entorno-prueba.mjs --caso <c> \
//     --web 3021 --api 3121 -- node --test --test-concurrency=1 tests/erp-cierre-tanda11.e2e.mjs
//   (con NAVEGADOR=firefox, la misma suite en Firefox)
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {chromium, firefox} from 'playwright';
import {abrirModulo, abrirVistaFinanzas} from './_modulos.mjs';
import {nuevaApp, cliente, sesion, owner, config, ALMACEN_PRINCIPAL} from '../apps/api/test-erp/helpers.js';
import {darPagosYCostos, quitarPagosYCostos} from './_pagos-costos.mjs';

if (!/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(process.env.ERP_DB_NAME || '')) {
  throw new Error('Esta suite modifica datos: exige ERP_DB_NAME=innovatech_erp_local_test_<caso> (nunca la base de trabajo).');
}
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
  for (const u of ['admin', 'recepcion', 'almacen', 'finanzas']) S[u] = await sesion(u);
});
after(async () => { await quitarPagosYCostos(owner);await browser?.close(); await app?.close(); await owner.end();});

// Rol de prueba sin costos ni cuentas por pagar: desde la respuesta 42 (2026-10-22) Administración y Dirección traen todo, así que
// el actor «solo lee» es Calidad con este rol, que el administrador asignaría por usuario; se retira al terminar.
async function conRolSoloLectura(permisos, fn) {
  const rol = randomUUID(), usuario = 'a0000000-0000-4000-8000-000000000004';
  await owner.query('INSERT INTO roles(laboratory_id,id,label) VALUES($1,$2,$3)', [config.labId, rol, `Solo lectura ${rol.slice(0, 6)} · SINTÉTICO`]);
  for (const p of permisos) await owner.query("INSERT INTO role_permissions(id,laboratory_id,role_id,permission,scope,dentist_id) VALUES($1,$2,$3,$4,'laboratorio',NULL)", [randomUUID(), config.labId, rol, p]);
  await owner.query('INSERT INTO user_roles(laboratory_id,user_id,role_id) VALUES($1,$2,$3)', [config.labId, usuario, rol]);
  try {return await fn();} finally {
    await owner.query('DELETE FROM user_roles WHERE laboratory_id=$1 AND role_id=$2', [config.labId, rol]);
    await owner.query('DELETE FROM role_permissions WHERE laboratory_id=$1 AND role_id=$2', [config.labId, rol]);
    await owner.query('DELETE FROM roles WHERE laboratory_id=$1 AND id=$2', [config.labId, rol]);
  }
}

async function login(usuario, {viewport = {width: 1500, height: 950}, ruta = '/'} = {}) {
  const context = await browser.newContext({viewport, locale: 'es-MX'});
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
  await page.getByTestId('aviso-entorno').waitFor({timeout: 30000});
  return {context, page, errores};
}
const modulo = (page, nombre) => abrirModulo(page, nombre);
async function categoria(page, nombre) {
  await modulo(page, 'Configuración');
  await page.getByRole('complementary').filter({has: page.getByPlaceholder('Buscar configuración…')}).getByRole('button', {name: nombre, exact: true}).click();
}
async function campana(page) {
  await page.goto(`${BASE}/`);
  await page.getByTestId('aviso-entorno').waitFor({timeout: 30000});
  await page.getByRole('button', {name: 'Notificaciones', exact: true}).click();
  const panel = page.getByRole('dialog').filter({hasText: 'Marcar todas'});
  await panel.waitFor();
  await panel.getByRole('button', {name: 'Todas', exact: true}).click();
  await page.waitForTimeout(300);
  return panel;
}

test('AUD-126 y AUD-127: factura pagada cuyo excedente sube: aviso propio, marca «pagada por encima de lo autorizado» y autorización posterior', {timeout: 240000}, async () => {
  // Compra real: 10 × 92.50 (925.00), llegan las 10; Finanzas factura y paga 925.00. Inventarios corrige 4: el excedente sube a 370.00.
  const prv = ok(await http.post(S.almacen, '/api/v1/inventario/proveedores', {code: `PRV11-${sufijo}`, name: `Proveedor e2e AUD-127 ${sufijo} · EJEMPLO`}), 201);
  const sku = (await uno("SELECT id FROM skus WHERE laboratory_id=$1 AND code='SKU-TORNILLO'", [lab])).id;
  const oc = ok(await http.post(S.almacen, '/api/v1/inventario/compras/ordenes', {supplier_id: prv.supplier_id, warehouse_id: ALMACEN_PRINCIPAL, lines: [{sku_id: sku, quantity: '10'}]}), 201);
  let r = ok(await http.post(S.recepcion, `/api/v1/inventario/compras/ordenes/${oc.purchase_order_id}/precios`, {expected_revision: oc.revision, lines: [{line: 1, unit_cost: '92.5'}]}));
  r = ok(await http.post(S.admin, `/api/v1/inventario/compras/ordenes/${oc.purchase_order_id}/aprobacion`, {expected_revision: r.revision, note: 'e2e AUD-127'}));
  r = ok(await http.post(S.almacen, `/api/v1/inventario/compras/ordenes/${oc.purchase_order_id}/envio`, {expected_revision: r.revision}));
  const caduca = (await uno("SELECT ((clock_timestamp() AT TIME ZONE 'America/Mexico_City')::date+300)::text AS d")).d;
  ok(await http.post(S.almacen, `/api/v1/inventario/compras/ordenes/${oc.purchase_order_id}/recepcion`, {expected_revision: r.revision,
    lines: [{line: 1, new_lot: {code: `L11-${sufijo}`, expires_at: caduca}, quantity: '10'}]}), 201);
  const det = ok(await http.get(S.finanzas, `/api/v1/finanzas/cxp/compras/${oc.purchase_order_id}`));
  const hoy = (await uno("SELECT (clock_timestamp() AT TIME ZONE 'America/Mexico_City')::date::text AS d")).d;
  const f = ok(await http.post(S.finanzas, '/api/v1/finanzas/cxp/facturas', {purchase_order_id: oc.purchase_order_id, receipt_ids: det.receipts.map(x => x.id),
    supplier_folio: `E11-${sufijo}`, invoice_date: hoy, amount: '925.00', expected_supplier_revision: det.supplier_revision}), 201);
  assert.equal(f.excess, '0.00');
  const revProveedor = async () => ok(await http.get(S.finanzas, `/api/v1/finanzas/cxp/proveedores/${prv.supplier_id}`)).revision;
  ok(await http.post(S.finanzas, '/api/v1/finanzas/cxp/pagos', {supplier_id: prv.supplier_id, amount: '925.00', method: 'efectivo', paid_on: hoy,
    expected_supplier_revision: await revProveedor(), applications: [{invoice_id: f.invoice_id, amount: '925.00'}]}), 201);
  const mov = (await uno('SELECT movement_id FROM inventory_purchase_receipt_lines WHERE laboratory_id=$1 AND purchase_order_id=$2', [lab, oc.purchase_order_id])).movement_id;
  ok(await http.post(S.almacen, `/api/v1/inventario/movimientos/${mov}/correccion`, {quantity: '4', reason: 'Se capturó de más (e2e AUD-127) · SINTÉTICO'}), 201);

  const abrirFacturas = async page => {
    await page.goto(`${BASE}/`);
    await page.getByTestId('aviso-entorno').waitFor({timeout: 30000});
    await abrirModulo(page, 'Finanzas');
    await abrirVistaFinanzas(page, 'compras');
    await page.getByRole('tab', {name: 'Facturas de proveedor', exact: true}).click();
    await page.getByRole('combobox', {name: 'Estado de la factura'}).click();
    await page.getByRole('option', {name: 'Todas', exact: true}).click();
    await page.getByLabel('Buscar facturas de proveedor').fill(f.folio);
    await page.getByTestId(`cxp-factura-${f.folio}`).waitFor({timeout: 15000});
  };
  const fin = await login('finanzas');
  const adm = await login('admin-lab');
  const dir = await login('direccion');
  try {
    // Quien registró la factura: la marca y la autorización posterior pendiente; no la autoriza él (regla encendida).
    await abrirFacturas(fin.page);
    const marca = fin.page.getByTestId(`cxp-pagada-sobre-autorizado-${f.folio}`);
    assert.match(await marca.innerText(), /Pagada por encima de lo autorizado: pide una autorización posterior de otra persona con cuentas por pagar\./);
    assert.match(await marca.innerText(), /No se revirtió ningún pago\./);
    assert.equal(await marca.getAttribute('data-autorizacion'), 'pendiente');
    assert.equal(await fin.page.getByTestId(`cxp-autorizar-${f.folio}`).isDisabled(), true, 'quien registró la factura no autoriza');
    // AUD-126: el aviso no le llega a quien registró la factura; sí a Administración (autoriza excedentes).
    let panel = await campana(fin.page);
    assert.equal(await panel.getByText(`Excedente de ${f.folio} subió`).count(), 0);
    panel = await campana(adm.page);
    await panel.getByText(`Excedente de ${f.folio} subió`).first().waitFor({timeout: 15000});
    const texto = await panel.innerText();
    assert.match(texto, /no se revierte ningún pago/);
    assert.ok(!texto.includes('370.00') && !texto.includes('$370'), 'el aviso no lleva importes');
    await adm.page.keyboard.press('Escape');
    // Quien solo lee Finanzas (rol de prueba: sin «Pagos y costos») ve la marca, sin importes. Dirección ya no es solo lectura:
    // desde la respuesta 42 (2026-10-22) trae «Pagos y costos» y ve el excedente.
    await abrirFacturas(dir.page);
    assert.match(await dir.page.getByTestId(`cxp-pagada-sobre-autorizado-${f.folio}`).innerText(), /Pagada por encima de lo autorizado/);
    assert.ok((await dir.page.getByTestId(`cxp-factura-${f.folio}`).innerText()).includes('370.00'), 'Dirección, con Pagos y costos, ve el excedente');
    await conRolSoloLectura(['finanzas.leer', 'inventario.leer'], async () => {
      const lec = await login('calidad');
      try {
        await abrirFacturas(lec.page);
        assert.match(await lec.page.getByTestId(`cxp-pagada-sobre-autorizado-${f.folio}`).innerText(), /Pagada por encima de lo autorizado/);
        assert.ok(!(await lec.page.getByTestId(`cxp-factura-${f.folio}`).innerText()).includes('370.00'));
      } finally {await lec.context.close();}
    });

    // Otra persona (Administración) autoriza después desde el diálogo, que dice que es la autorización posterior.
    await abrirFacturas(adm.page);
    await adm.page.getByTestId(`cxp-autorizar-${f.folio}`).click();
    const dialogo = adm.page.getByRole('dialog');
    await dialogo.getByText(/ya está pagada por encima de lo autorizado: esta es su autorización posterior/).waitFor();
    await adm.page.fill('#cxp-motivo', 'El proveedor justificó el cobro (e2e AUD-127)');
    await dialogo.getByRole('button', {name: 'Autorizar excedente'}).click();
    await adm.page.getByTestId(`cxp-pagada-sobre-autorizado-${f.folio}`).filter({hasText: 'ya se autorizó después'}).waitFor({timeout: 15000});
    assert.equal(await adm.page.getByTestId(`cxp-excedente-${f.folio}`).count(), 0, 'ya no pide autorización');
    assert.equal((await uno('SELECT coalesce(sum(amount),0)::text AS a FROM supplier_payment_applications WHERE laboratory_id=$1 AND invoice_id=$2', [lab, f.invoice_id])).a,
      '925.00', 'no se revirtió ningún pago');
    // La regla del aviso, en Configuración › Notificaciones.
    await categoria(adm.page, 'Notificaciones');
    await adm.page.getByLabel('Panel: Excedente de una factura de proveedor subió (quien autoriza excedentes)').waitFor({timeout: 15000});
    assert.deepEqual([...fin.errores, ...adm.errores, ...dir.errores], []);
  } finally {
    await fin.context.close(); await adm.context.close(); await dir.context.close();
  }
});

test('AUD-128: en el teléfono la barra ejecutiva va compacta y fija en Producción (los demás módulos no la llevan); a 800 px va completa', {timeout: 180000}, async () => {
  const s = await login('admin-lab', {viewport: {width: 390, height: 844}, ruta: '/?modulo=ordenes'});
  try {
    const barra = s.page.getByTestId('barra-ejecutiva');
    // Desde el rediseño de Órdenes (6d9eb77) la barra ejecutiva va solo en Producción (SPEC-PRODUCCION RP-10).
    await s.page.goto(`${BASE}/?modulo=ordenes`);
    await s.page.getByTestId('aviso-entorno').waitFor({timeout: 30000});
    await s.page.waitForTimeout(500);
    assert.equal(await barra.count(), 0, 'Órdenes: sin barra ejecutiva');
    for (const ruta of ['/?modulo=produccion']) {
      await s.page.goto(`${BASE}${ruta}`);
      await s.page.getByTestId('aviso-entorno').waitFor({timeout: 30000});
      await barra.waitFor({timeout: 30000});
      assert.equal(await barra.isVisible(), true, `${ruta}: la barra se ve`);
      assert.equal(await barra.getAttribute('data-modo'), 'compacta', `${ruta}: compacta en el teléfono`);
      assert.equal(await s.page.getByTestId('barra-ejecutiva-alternar').count(), 0, `${ruta}: sin botón para desplegarla`);
      const alto = await barra.evaluate((el) => el.getBoundingClientRect().height);
      assert.ok(alto <= 44, `${ruta}: una sola línea (${alto} px)`);
      assert.equal(await s.page.evaluate(() => document.scrollingElement.scrollWidth > innerWidth + 1), false, `${ruta}: sin desplazamiento horizontal`);
    }
    // Entre 640 y 768 px sigue siendo teléfono: compacta y sin botón (D-P14 retiró la preferencia «desplegada»).
    await s.page.setViewportSize({width: 700, height: 900});
    await s.page.goto(`${BASE}/?modulo=inventarios`);
    await s.page.getByTestId('aviso-entorno').waitFor({timeout: 30000});
    await s.page.waitForTimeout(500);
    assert.equal(await barra.count(), 0, 'Inventarios: sin barra ejecutiva');
    await s.page.goto(`${BASE}/?modulo=produccion`);
    await s.page.getByTestId('aviso-entorno').waitFor({timeout: 30000});
    await barra.waitFor({timeout: 30000});
    assert.equal(await barra.getAttribute('data-modo'), 'compacta');
    assert.equal(await s.page.getByTestId('barra-ejecutiva-alternar').count(), 0);
    // A 800 px (escritorio angosto): completa, como AUD-101.
    await s.page.setViewportSize({width: 800, height: 900});
    await s.page.goto(`${BASE}/?modulo=produccion`);
    await s.page.getByTestId('aviso-entorno').waitFor({timeout: 30000});
    await barra.waitFor({timeout: 30000});
    await s.page.waitForFunction(() => document.querySelector('[data-testid="barra-ejecutiva"]')?.getAttribute('data-modo') === 'completa', null, {timeout: 10000});
    // Al angostar la ventana a teléfono sin recargar, se compacta.
    await s.page.setViewportSize({width: 390, height: 844});
    await s.page.waitForFunction(() => document.querySelector('[data-testid="barra-ejecutiva"]')?.getAttribute('data-modo') === 'compacta', null, {timeout: 10000});
    assert.deepEqual(s.errores, []);
  } finally {
    await s.context.close();
  }
});
