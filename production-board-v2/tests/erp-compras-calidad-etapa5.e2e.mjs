// Etapa 5 de la auditoría del 2026-10-06 en pantalla (decisiones de David del 2026-10-06, migración 074), con inicio de sesión real
// en Keycloak; los datos se preparan con los comandos reales desde la sesión de cada usuario:
//  · AUD-14 (b): la factura de proveedor que excede lo recibido o la OC dice cuánto excede y cuánto se paga sin autorización; quien la
//    registró ve «Autorizar excedente» deshabilitado y otra persona con cuentas por pagar lo autoriza con motivo.
//  · AUD-110 (David, 2026-10-08; migración 075): las recepciones que llegan después se amparan desde Facturas de proveedor y el
//    excedente se recalcula hasta dejar de pedir autorización; «El excedente lo autoriza otra persona» se apaga en Configuración ›
//    Finanzas y cobranza › Cuentas por pagar con motivo, y entonces quien registró la factura la autoriza (aviso de excepción).
//    AUD-116 (2026-10-08): apagarla exige «Política de pagos manuales» (Finanzas la ve bloqueada; Administración la apaga).
//    AUD-117: la autorización dice cuánto cubre (el excedente que lo nuevo rebase vuelve a pedirla: erp-cxp-excedente-vigente).
//  · AUD-10: al cancelar la orden, su no conformidad se cierra sola con «Orden cancelada»; Calidad la reabre con motivo.
//  · AUD-16: la ficha del artículo avisa, sin bloquear, cuando una receta vigente declara otro rendimiento.
// Con NAVEGADOR=firefox corre en Firefox (el navegador de David).
// MODIFICA datos: solo contra una base de PRUEBA, con el arnés aislado:
//   node dev/erp/entorno-prueba.mjs --caso q42_nav --web 3026 --api 3126 -- node --test --test-concurrency=1 tests/erp-compras-calidad-etapa5.e2e.mjs
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {chromium, firefox} from 'playwright';

import {abrirVistaProduccion} from './_produccion.mjs';
import {abrirModulo, abrirVistaFinanzas, abrirVistaInventarios} from './_modulos.mjs';
import {darPagosYCostos, quitarPagosYCostos} from './_pagos-costos.mjs';
const env = process.env;
const DB = env.ERP_DB_NAME || '';
if (!/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(DB)) {
  throw new Error('Esta suite modifica datos: exige ERP_DB_NAME=innovatech_erp_local_test_<caso> (nunca la base de trabajo).');
}
if (!/^302[1-9]$/.test(env.ERP_WEB_PORT ?? '')) {
  throw new Error('Esta suite escribe datos: exige ERP_WEB_PORT 3021–3029 (la web del arnés aislado). 3020 es la aplicación de trabajo.');
}
const BASE = `http://127.0.0.1:${env.ERP_WEB_PORT}`;
const OIDC_PORT = String(env.ERP_OIDC_PORT || 58091);
const MOTOR = env.NAVEGADOR === 'firefox' ? firefox : chromium;
const db = new pg.Pool({host: '127.0.0.1', port: Number(env.ERP_DB_PORT || 55441), database: DB, user: 'innovatech_owner', password: 'innovatech_local_owner', max: 2});
const q = async (sql, params = []) => (await db.query(sql, params)).rows;
const sufijo = randomUUID().slice(0, 6).toUpperCase();
let browser;
// Recepción ya no trae «Pagos y costos» de fábrica (David, 2026-12-08): esta prueba se lo da como lo haría el administrador.
before(async () => { await darPagosYCostos(db);browser = await MOTOR.launch();});
after(async () => { await quitarPagosYCostos(db);await browser?.close(); await db.end();});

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
// Comandos y lecturas reales desde la sesión del usuario (CSRF de su sesión y clave de idempotencia).
const comando = (page, url, body) => page.evaluate(async ([u, b]) => {
  const s = await fetch('/api/v1/session').then(x => x.json());
  const r = await fetch(`/api/v1${u}`, {method: 'POST', headers: {'Content-Type': 'application/json', 'X-CSRF-Token': s.csrf_token, 'Idempotency-Key': crypto.randomUUID()},
    body: JSON.stringify(b)});
  return {status: r.status, body: await r.json().catch(() => null)};
}, [url, body]);
const leer = (page, url) => page.evaluate(u => fetch(`/api/v1${u}`).then(r => r.json()), url);
const ok = (r, status = 200) => {assert.equal(r.status, status, JSON.stringify(r.body)); return r.body;};

test('AUD-14 (b): la factura que excede lo recibido dice cuánto excede; quien la registró no la autoriza y otra persona la autoriza con motivo', async () => {
  // Compra real: Administración arma la OC, Finanzas («Pagos y costos» en la semilla de esta suite no hace falta: el precio lo
  // captura quien ve costos) captura el precio, Administración aprueba, envía y recibe; Finanzas registra una factura mayor.
  const adm = await login('admin-lab');
  const prv = ok(await comando(adm.page, '/inventario/proveedores', {code: `PRV5-${sufijo}`, name: `Proveedor etapa 5 ${sufijo} · EJEMPLO`}), 201);
  const [{id: sku}] = await q("SELECT id FROM skus WHERE code='SKU-TORNILLO'");
  const [{id: almacen}] = await q("SELECT id FROM warehouses WHERE code='ALMACEN-PRINCIPAL'");
  const oc = ok(await comando(adm.page, '/inventario/compras/ordenes', {supplier_id: prv.supplier_id, warehouse_id: almacen, lines: [{sku_id: sku, quantity: '10'}]}), 201);
  const rec = await login('recepcion');
  let r = ok(await comando(rec.page, `/inventario/compras/ordenes/${oc.purchase_order_id}/precios`, {expected_revision: oc.revision, lines: [{line: 1, unit_cost: '92.5'}]}));
  await rec.context.close();
  r = ok(await comando(adm.page, `/inventario/compras/ordenes/${oc.purchase_order_id}/aprobacion`, {expected_revision: r.revision, note: 'Compra conforme (e2e)'}));
  r = ok(await comando(adm.page, `/inventario/compras/ordenes/${oc.purchase_order_id}/envio`, {expected_revision: r.revision}));
  const [{d: caduca}] = await q("SELECT ((clock_timestamp() AT TIME ZONE 'America/Mexico_City')::date+300)::text AS d");
  ok(await comando(adm.page, `/inventario/compras/ordenes/${oc.purchase_order_id}/recepcion`, {expected_revision: r.revision,
    lines: [{line: 1, new_lot: {code: `L5-${sufijo}`, expires_at: caduca}, quantity: '10'}]}), 201);
  const fin = await login('finanzas');
  const det = await leer(fin.page, `/finanzas/cxp/compras/${oc.purchase_order_id}`);
  const [{hoy}] = await q("SELECT (clock_timestamp() AT TIME ZONE 'America/Mexico_City')::date::text AS hoy");
  const f = ok(await comando(fin.page, '/finanzas/cxp/facturas', {purchase_order_id: oc.purchase_order_id, receipt_ids: det.receipts.map(x => x.id),
    supplier_folio: `E5-${sufijo}`, invoice_date: hoy, amount: '1000.00', expected_supplier_revision: det.supplier_revision}), 201);
  assert.equal(f.excess, '75.00', '1000.00 contra 925.00 recibido');
  const abrirFacturas = async page => {
    await page.goto(`${BASE}/`); // H-45: Recargar conserva el módulo y la pestaña; se vuelve a la pantalla de inicio
    await page.waitForSelector('[data-testid="aviso-entorno"]', {timeout: 30000});
    await abrirModulo(page, 'Finanzas');
    await abrirVistaFinanzas(page, 'compras');
    await page.getByRole('tab', {name: 'Facturas de proveedor', exact: true}).click();
    await page.getByLabel('Buscar facturas de proveedor').fill(f.folio);
  };
  // Quien la registró: ve el excedente y lo que se paga sin autorización, con «Autorizar excedente» deshabilitado.
  await abrirFacturas(fin.page);
  const aviso = fin.page.getByTestId(`cxp-excedente-${f.folio}`);
  await aviso.waitFor({timeout: 15000});
  assert.match(await aviso.innerText(), /Excede \$75\.00: se pagan hasta \$925\.00 sin autorización/);
  assert.equal(await fin.page.getByTestId(`cxp-autorizar-${f.folio}`).isDisabled(), true);
  // Otra persona (Administración, con cuentas por pagar) lo autoriza desde la pantalla con motivo.
  await abrirFacturas(adm.page);
  await adm.page.getByTestId(`cxp-autorizar-${f.folio}`).click();
  await adm.page.fill('#cxp-motivo', 'Flete pactado con el proveedor (e2e)');
  await adm.page.getByRole('button', {name: 'Autorizar excedente'}).last().click();
  await adm.page.getByTestId(`cxp-excedente-autorizado-${f.folio}`).waitFor({timeout: 15000});
  const [z] = await q('SELECT z.reason,u.display_name FROM supplier_invoice_excess_authorizations z JOIN users u ON u.id=z.authorized_by WHERE z.invoice_id=$1', [f.invoice_id]);
  assert.equal(z.reason, 'Flete pactado con el proveedor (e2e)');
  await abrirFacturas(fin.page);
  // AUD-117: dice también cuánto cubre la autorización (el excedente que tenía la factura al autorizarse).
  assert.match(await fin.page.getByTestId(`cxp-excedente-autorizado-${f.folio}`).innerText(), new RegExp(`Excedente de \\$75\\.00 autorizado por ${z.display_name}`));
  assert.equal(await fin.page.getByTestId(`cxp-autorizar-${f.folio}`).count(), 0);
  assert.deepEqual([...fin.errores, ...adm.errores], []);
  await fin.context.close(); await adm.context.close();
});

// AUD-110: compra real de 10 piezas a 92.50 (925.00) con recepción parcial; Finanzas factura lo pedido contra lo recibido.
async function compraParcial(adm, etiqueta, recibidas) {
  const prv = ok(await comando(adm.page, '/inventario/proveedores', {code: `PRV${etiqueta}-${sufijo}`, name: `Proveedor ${etiqueta} ${sufijo} · EJEMPLO`}), 201);
  const [{id: sku}] = await q("SELECT id FROM skus WHERE code='SKU-TORNILLO'");
  const [{id: almacen}] = await q("SELECT id FROM warehouses WHERE code='ALMACEN-PRINCIPAL'");
  const oc = ok(await comando(adm.page, '/inventario/compras/ordenes', {supplier_id: prv.supplier_id, warehouse_id: almacen, lines: [{sku_id: sku, quantity: '10'}]}), 201);
  const rec = await login('recepcion');
  let r = ok(await comando(rec.page, `/inventario/compras/ordenes/${oc.purchase_order_id}/precios`, {expected_revision: oc.revision, lines: [{line: 1, unit_cost: '92.5'}]}));
  await rec.context.close();
  r = ok(await comando(adm.page, `/inventario/compras/ordenes/${oc.purchase_order_id}/aprobacion`, {expected_revision: r.revision, note: 'Compra conforme (e2e AUD-110)'}));
  r = ok(await comando(adm.page, `/inventario/compras/ordenes/${oc.purchase_order_id}/envio`, {expected_revision: r.revision}));
  const [{d: caduca}] = await q("SELECT ((clock_timestamp() AT TIME ZONE 'America/Mexico_City')::date+300)::text AS d");
  const recibir = async cantidad => {
    r = ok(await comando(adm.page, `/inventario/compras/ordenes/${oc.purchase_order_id}/recepcion`, {expected_revision: r.revision,
      lines: [{line: 1, new_lot: {code: `L${etiqueta}-${sufijo}-${randomUUID().slice(0, 4)}`, expires_at: caduca}, quantity: cantidad}]}), 201);
  };
  await recibir(recibidas);
  return {oc, recibir};
}
async function facturarComo(page, ocId, amount, folio) {
  const det = await leer(page, `/finanzas/cxp/compras/${ocId}`);
  const [{hoy}] = await q("SELECT (clock_timestamp() AT TIME ZONE 'America/Mexico_City')::date::text AS hoy");
  return ok(await comando(page, '/finanzas/cxp/facturas', {purchase_order_id: ocId, receipt_ids: det.receipts.filter(x => !x.invoice_folio).map(x => x.id),
    supplier_folio: folio, invoice_date: hoy, amount, expected_supplier_revision: det.supplier_revision}), 201);
}
async function abrirFacturasDe(page, folio) {
  await page.goto(`${BASE}/`); // H-45: Recargar conserva el módulo y la pestaña; se vuelve a la pantalla de inicio
  await page.waitForSelector('[data-testid="aviso-entorno"]', {timeout: 30000});
  await abrirModulo(page, 'Finanzas');
  await abrirVistaFinanzas(page, 'compras');
  await page.getByRole('tab', {name: 'Facturas de proveedor', exact: true}).click();
  await page.getByLabel('Buscar facturas de proveedor').fill(folio);
  await page.getByTestId(`cxp-factura-${folio}`).waitFor({timeout: 15000});
}

test('AUD-110: las recepciones que llegan después se amparan desde Facturas; el excedente se recalcula y deja de pedir autorización', async () => {
  const adm = await login('admin-lab');
  const {oc, recibir} = await compraParcial(adm, 'R', '4');
  const fin = await login('finanzas');
  const f = await facturarComo(fin.page, oc.purchase_order_id, '925.00', `E110-${sufijo}`);
  assert.deepEqual([f.received_value, f.excess], ['370.00', '555.00'], '925.00 contra 370.00 recibido');
  await abrirFacturasDe(fin.page, f.folio);
  assert.match(await fin.page.getByTestId(`cxp-excedente-${f.folio}`).innerText(), /Excede \$555\.00: se pagan hasta \$370\.00 sin autorización/);
  assert.equal(await fin.page.getByTestId(`cxp-amparar-${f.folio}`).count(), 0, 'sin recepciones nuevas no se ofrece amparar');
  // Llegan las otras 6 piezas: la fila ofrece ampararlas.
  await recibir('6');
  await abrirFacturasDe(fin.page, f.folio);
  await fin.page.getByTestId(`cxp-amparar-${f.folio}`).click();
  const hoja = fin.page.getByRole('dialog').filter({hasText: `Amparar recepciones en ${f.folio}`});
  await hoja.waitFor();
  const casillas = hoja.getByRole('checkbox');
  await casillas.first().waitFor({timeout: 15000});
  assert.equal(await casillas.count(), 1);
  assert.equal(await casillas.first().isChecked(), true, 'se propone la recepción nueva');
  await hoja.getByTestId('cxp-amparar-confirmar').click();
  const resultado = hoja.getByTestId('cxp-amparo-resultado');
  await resultado.waitFor({timeout: 15000});
  assert.match(await resultado.innerText(), /El excedente bajó de \$555\.00 a \$0\.00: ya no pide autorización/);
  await hoja.getByRole('button', {name: 'Listo'}).click();
  const [x] = await q('SELECT received_value::text,excess::text FROM supplier_invoices WHERE id=$1', [f.invoice_id]);
  assert.deepEqual(x, {received_value: '925.00', excess: '0.00'});
  await abrirFacturasDe(fin.page, f.folio);
  assert.equal(await fin.page.getByTestId(`cxp-excedente-${f.folio}`).count(), 0, 'ya no pide autorización');
  assert.equal(await fin.page.getByTestId(`cxp-autorizar-${f.folio}`).count(), 0);
  assert.equal(await fin.page.getByTestId(`cxp-amparar-${f.folio}`).count(), 0);
  assert.deepEqual([...fin.errores, ...adm.errores], []);
  await fin.context.close(); await adm.context.close();
});

// AUD-116 (David, 2026-10-08): apagarla exige «Política de pagos manuales»: quien no lo tiene ve el interruptor bloqueado con la
// explicación; Administración (lo tiene de fábrica) la apaga.
test('AUD-110 y AUD-116: «El excedente lo autoriza otra persona» la apaga con motivo quien tiene «Política de pagos manuales»; apagada, quien registró la factura la autoriza con aviso de excepción', async () => {
  const politica = async () => (await q("SELECT v.payload FROM settings_current s JOIN settings_versions v USING (laboratory_id,scope,revision) WHERE s.scope='finanzas.cxp'"))[0].payload;
  const original = await politica();
  const adm = await login('admin-lab');
  const {oc} = await compraParcial(adm, 'P', '10');
  const fin = await login('finanzas');
  const f = await facturarComo(fin.page, oc.purchase_order_id, '1000.00', `E110P-${sufijo}`);
  assert.equal(f.excess, '75.00');
  const abrirCxp = async page => {
    await abrirModulo(page, 'Configuración');
    await page.getByRole('complementary').filter({has: page.getByPlaceholder('Buscar configuración…')})
      .getByRole('button', {name: 'Finanzas y cobranza', exact: true}).click();
    const sec = page.getByRole('region', {name: 'Cuentas por pagar a proveedores'});
    await sec.locator('[data-scope]').waitFor({timeout: 15000});
    return sec;
  };
  try {
    // AUD-116: Finanzas (sin «Política de pagos manuales») la ve encendida y sin poder apagarla, con la explicación.
    const secFin = await abrirCxp(fin.page);
    const reglaFin = secFin.getByRole('switch', {name: 'El excedente lo autoriza otra persona'});
    assert.deepEqual([await reglaFin.getAttribute('aria-checked'), await reglaFin.isDisabled()], ['true', true], 'encendida de fábrica y bloqueada sin el permiso');
    assert.match(await secFin.locator('[data-bloqueo="excedente_autoriza_otra_persona"]').innerText(), /Apagarla exige el permiso «Política de pagos manuales»/);
    // Administración (con el permiso) la apaga con motivo.
    const sec = await abrirCxp(adm.page);
    const regla = sec.getByRole('switch', {name: 'El excedente lo autoriza otra persona'});
    assert.deepEqual([await regla.getAttribute('aria-checked'), await regla.isDisabled()], ['true', false], 'con el permiso se puede apagar');
    await regla.click();
    // Sin motivo no se guarda.
    await adm.page.getByRole('button', {name: 'Guardar cambios'}).waitFor();
    assert.equal(await adm.page.getByRole('button', {name: 'Guardar cambios'}).isDisabled(), true, 'sin motivo no se guarda');
    const motivo = `Una sola persona en cuentas por pagar (e2e AUD-110 ${sufijo})`;
    await adm.page.getByLabel('Motivo del cambio').fill(motivo);
    await adm.page.getByRole('button', {name: 'Guardar cambios'}).click();
    await adm.page.getByText('Configuración guardada').first().waitFor();
    assert.equal((await politica()).excedente_autoriza_otra_persona, false);
    const [v] = await q("SELECT reason FROM settings_versions WHERE scope='finanzas.cxp' ORDER BY revision DESC LIMIT 1");
    assert.equal(v.reason, motivo);
    // Apagada: quien registró la factura ve «Autorizar excedente» habilitado y el diálogo avisa la excepción.
    await abrirFacturasDe(fin.page, f.folio);
    const boton = fin.page.getByTestId(`cxp-autorizar-${f.folio}`);
    assert.equal(await boton.isDisabled(), false);
    await boton.click();
    const dialogo = fin.page.getByRole('dialog');
    await dialogo.getByText(/tu autorización quedará escrita como excepción/).waitFor();
    await fin.page.fill('#cxp-motivo', 'Flete pactado; una sola persona en CxP (e2e)');
    await dialogo.getByRole('button', {name: 'Autorizar excedente'}).click();
    await fin.page.getByTestId(`cxp-excedente-autorizado-${f.folio}`).waitFor({timeout: 15000});
    const [exc] = await q("SELECT data FROM audit_entries WHERE entity_id=$1 AND action='excedente_autorizado_con_regla_apagada'", [f.invoice_id]);
    assert.equal(exc.data.reason, 'Flete pactado; una sola persona en CxP (e2e)');
    assert.deepEqual([...fin.errores, ...adm.errores], []);
  } finally {
    // Se deja como estaba: versión nueva con el payload original exacto (el de la semilla, sin las claves que el esquema completa).
    if (JSON.stringify(await politica()) !== JSON.stringify(original)) {
      const [v] = await q("SELECT s.laboratory_id,s.revision,v.operation_id,v.actor_id FROM settings_current s JOIN settings_versions v USING (laboratory_id,scope,revision) WHERE s.scope='finanzas.cxp'");
      await q('INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason) VALUES($1,$2,$3,$4,$5,$6,$7)',
        [v.laboratory_id, 'finanzas.cxp', Number(v.revision) + 1, original, v.actor_id, v.operation_id, `Fin de la prueba e2e AUD-110 ${sufijo}`]);
      await q("UPDATE settings_current SET revision=$2 WHERE laboratory_id=$1 AND scope='finanzas.cxp'", [v.laboratory_id, Number(v.revision) + 1]);
    }
    await fin.context.close(); await adm.context.close();
  }
});

test('AUD-10: la no conformidad de una orden cancelada aparece cerrada con «Orden cancelada» y Calidad la reabre con motivo', async () => {
  const cal = await login('calidad');
  const coord = await login('coordinador');
  // Una unidad en flujo que no está en ningún envío: su orden se puede cancelar (D27).
  const candidatas = await q(`SELECT pu.id,pu.order_id FROM production_units pu JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(pu.laboratory_id,pu.order_id)
    WHERE pu.status='en_flujo' AND oa.cancelled_at IS NULL
      AND NOT EXISTS(SELECT 1 FROM logistics_shipment_units su WHERE su.unit_id=pu.id AND su.removed_at IS NULL) ORDER BY pu.unit_number DESC LIMIT 10`);
  let nc = null;
  for (const u of candidatas) {
    const x = ok(await comando(cal.page, '/calidad/no-conformidades', {unit_id: u.id, severity: 'menor', description: `Margen abierto ${sufijo} (e2e · SINTÉTICO)`}), 201);
    const d = await leer(coord.page, `/tablero/ordenes/${u.order_id}`);
    const c = await comando(coord.page, `/tablero/ordenes/${u.order_id}/cancelacion`, {expected_revision: d.revision, reason: `Cancelada para la prueba ${sufijo} (e2e)`});
    if (c.status === 200) {nc = x; break;}
  }
  assert.ok(nc, 'alguna orden en producción se pudo cancelar');
  await coord.context.close();
  const page = cal.page;
  await abrirModulo(page, 'Producción');
  await page.waitForSelector('section[aria-label^="Estación"]');
  await abrirVistaProduccion(page, 'no-conformidades');
  await page.getByRole('combobox').filter({hasText: 'Pendientes de resolver'}).click();
  await page.getByRole('option', {name: 'Todos los estados (incluye cerradas)'}).click();
  await page.getByPlaceholder('Buscar por NC, orden, UP o descripción…').fill(nc.nc_code);
  await page.getByTestId(`nc-orden-cancelada-${nc.nc_code}`).waitFor({timeout: 15000});
  await page.getByText('Resolución: Orden cancelada').first().waitFor();
  await page.getByRole('button', {name: `Acciones para ${nc.nc_code}`}).click();
  await page.getByRole('menuitem', {name: 'Reabrir con motivo…'}).click();
  const boton = page.getByRole('button', {name: 'Reabrir no conformidad'});
  assert.equal(await boton.isDisabled(), true, 'sin motivo no se reabre');
  await page.getByLabel('Motivo de la reapertura').fill('El defecto se repite en otra orden del paciente (e2e)');
  await boton.click();
  await page.getByTestId(`nc-reabierta-${nc.nc_code}`).waitFor({timeout: 15000});
  const [x] = await q('SELECT status,resolution,reopen_reason FROM nonconformities WHERE id=$1', [nc.nc_id]);
  assert.deepEqual(x, {status: 'abierta', resolution: null, reopen_reason: 'El defecto se repite en otra orden del paciente (e2e)'});
  assert.deepEqual(cal.errores, []);
  await cal.context.close();
});

test('AUD-16: la ficha del artículo avisa, sin bloquear, que una receta vigente declara otro rendimiento', async () => {
  const PRODUCTO = 'Barra de fijación · EJEMPLO';
  const adm = await login('admin-lab');
  const code = `DISCO-E5-${sufijo}`;
  const art = ok(await comando(adm.page, '/inventario/articulos', {code, name: `Disco etapa 5 ${sufijo} · SINTÉTICO`, unit: 'disco', yield_per_unit: '10', yield_label: 'coronas'}), 201);
  const coord = await login('coordinador');
  const [{id: producto}] = await q(`SELECT ci.id FROM catalog_items ci JOIN catalog_item_versions v ON (v.laboratory_id,v.item_id,v.version)=(ci.laboratory_id,ci.id,ci.current_version)
    WHERE v.display_name=$1`, [PRODUCTO]);
  const receta = await leer(coord.page, `/produccion/recetas/${producto}`);
  const previas = receta.lines.map(l => ({sku_id: l.sku_id, ...(l.yield_pieces ? {yield_pieces: l.yield_pieces} : {quantity: l.quantity}), route_node: l.route_node}));
  ok(await comando(coord.page, `/produccion/recetas/${producto}`, {expected_version: receta.recipe_version, reason: `Rendimiento e2e ${sufijo}`, notes: null,
    lines: [...previas, {sku_id: art.sku_id, yield_pieces: '12', route_node: null}]}), 201);
  try {
    const alm = await login('almacen');
    await abrirModulo(alm.page, 'Inventarios');
    await alm.page.getByTestId('abrir-resumen-inventarios').waitFor();
    await abrirVistaInventarios(alm.page, 'catalogo');
    await alm.page.getByPlaceholder('Buscar código, artículo o presentación…').fill(code);
    await alm.page.getByTestId('inv-art-tarjeta').filter({hasText: code}).first().click();
    await alm.page.getByTestId('inv-art-apartado-datos').click();
    const aviso = alm.page.getByTestId('inv-art-rendimiento-difiere');
    await aviso.waitFor({timeout: 15000});
    const texto = await aviso.innerText();
    assert.match(texto, /El rendimiento de la ficha \(10 coronas por disco\) difiere del de una receta vigente/);
    assert.match(texto, new RegExp(`${PRODUCTO}: 12 por disco`));
    assert.deepEqual(alm.errores, []);
    await alm.context.close();
  } finally {
    const vigente = await leer(coord.page, `/produccion/recetas/${producto}`);
    ok(await comando(coord.page, `/produccion/recetas/${producto}`, {expected_version: vigente.recipe_version, reason: `Restaurar la receta (e2e ${sufijo})`, notes: null,
      lines: previas}), 201);
    await coord.context.close(); await adm.context.close();
  }
});
