// Compras con aprobación obligatoria (migración 043; decisión de David del 2026-10-04) y costos de compra (AUD-03, David
// 2026-10-06; 061): recorrido de interfaz con inicio de sesión real en Keycloak. Almacén (comprar, sin el permiso de costos)
// crea y edita la OC manual SIN precio y sin verlo; no la aprueba ni la envía sin precios ni aprobación. Quien tiene el
// permiso de costos captura el precio desde la interfaz: aquí Administración, a quien la prueba da «Pagos y costos» como lo
// haría el administrador del laboratorio (en la semilla de desarrollo lo tiene Recepción, que desde AUD-21 entra solo a Inventarios › Compras:
// lo recorre tests/erp-compras-costos.e2e.mjs). Administración la aprueba; editar las líneas vence la aprobación y conserva el
// precio; con la aprobación vigente, Almacén la envía. Cambiar el proveedor deja pendientes los precios del anterior (R16/R25,
// revisión de la etapa 3). Casos denegados por la API con la sesión del navegador y comprobación en la base.
// MODIFICA datos: solo contra una base de PRUEBA, con el arnés aislado:
//   node dev/erp/entorno-prueba.mjs --caso compras --web 3027 --api 3127 -- node --test --test-concurrency=1 tests/erp-compras.e2e.mjs
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {chromium} from 'playwright';

import {abrirModulo, abrirVistaInventarios} from './_modulos.mjs';
const env = process.env;
const DB = env.ERP_DB_NAME || '';
if (!/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(DB)) {
  throw new Error('Esta suite modifica datos: exige ERP_DB_NAME=innovatech_erp_local_test_<caso> (nunca la base de trabajo).');
}
if (!/^302[1-9]$/.test(env.ERP_WEB_PORT ?? '')) {
  throw new Error('Esta suite escribe datos: exige ERP_WEB_PORT 3021–3029 (la web del arnés aislado). 3020 es la aplicación de trabajo: su interfaz escribiría en la base de trabajo.');
}
const BASE = `http://127.0.0.1:${env.ERP_WEB_PORT}`;
const OIDC_PORT = String(env.ERP_OIDC_PORT || 58091);
const db = new pg.Pool({host: '127.0.0.1', port: Number(env.ERP_DB_PORT || 55441), database: DB, user: 'innovatech_owner', password: 'innovatech_local_owner', max: 2});
const q = async (sql, params = []) => (await db.query(sql, params)).rows;
const tag = randomUUID().slice(0, 6).toUpperCase();
const LAB = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', ADMIN = 'a0000000-0000-4000-8000-000000000001';
// «Pagos y costos» para Administración durante la prueba (DEC-5: el administrador del laboratorio lo reasigna por usuario).
const pagosYCostos = miembro => q(miembro
  ? "INSERT INTO user_roles(laboratory_id,user_id,role_id) SELECT $1,$2,id FROM roles WHERE laboratory_id=$1 AND label='Pagos y costos' ON CONFLICT DO NOTHING"
  : "DELETE FROM user_roles WHERE laboratory_id=$1 AND user_id=$2 AND role_id=(SELECT id FROM roles WHERE laboratory_id=$1 AND label='Pagos y costos')", [LAB, ADMIN]);
let browser;
before(async () => {browser = await chromium.launch(); await pagosYCostos(true);});
after(async () => {await pagosYCostos(false); await browser?.close(); await db.end();});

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
const comando = (page, path, body) => page.evaluate(async ({path, body}) => {
  const s = await (await fetch('/api/v1/session')).json();
  const r = await fetch(`/api/v1${path}`, {method: 'POST', headers: {'Content-Type': 'application/json', 'X-CSRF-Token': s.csrf_token,
    'Idempotency-Key': crypto.randomUUID()}, body: JSON.stringify(body)});
  return {status: r.status, body: await r.json().catch(() => null)};
}, {path, body});
// El resumen llega después de abrir el módulo y sus contadores ensanchan las pestañas. Un clic en ese instante se perdía en
// Firefox (el botón se presiona sobre una pestaña y se suelta sobre otra): se espera el resumen pintado.
// Inventarios con la lectura cargada: el botón «Resumen» de la barra solo sale con inventario.leer (el panel lateral con los
// contadores `inv-estado-*` se retiró; el resumen es ahora un popover que se abre a pedido).
const resumenPintado = page => page.getByTestId('abrir-resumen-inventarios').waitFor();
async function abrirOC(page, folio) {
  await page.goto(`${BASE}/`); // H-45: Recargar conserva el módulo y la pestaña; se vuelve a la pantalla de inicio
  await page.waitForSelector('[data-testid="aviso-entorno"]', {timeout: 30000});
  await abrirModulo(page, 'Inventarios');
  await resumenPintado(page);
  await abrirVistaInventarios(page, 'compras');
  await page.getByTestId('inv-compras-ordenes').click();
  await page.getByTestId('inv-oc-item').filter({hasText: folio}).first().click();
}
const oc = async id => (await q(`SELECT status,approval_status,revision::text AS revision,approved_by IS NOT NULL AS aprobada_por,edited_by IS NOT NULL AS editada,
  send_policy FROM inventory_purchase_orders WHERE id=$1`, [id]))[0];

const precio = async id => (await q('SELECT unit_cost::text AS c FROM inventory_purchase_order_lines WHERE purchase_order_id=$1 AND line=1', [id]))[0].c;
// El formulario de edición precarga la OC en un efecto, después de abrirse: se espera el valor en lugar de leer el primer
// instante (leerlo antes daba '' de vez en cuando).
async function esperarValor(locator, esperado, ms = 5000) {
  const t0 = Date.now();
  for (;;) {
    const v = await locator.inputValue();
    if (v === esperado) return;
    if (Date.now() - t0 > ms) assert.equal(v, esperado);
    await new Promise(r => setTimeout(r, 50));
  }
}

test('compra manual: Almacén la prepara sin precio y sin verlo; quien tiene el permiso de costos lo captura; solo quien aprueba aprueba; editar vence la aprobación y conserva el precio; después se envía', async () => {
  const alm = await login('almacen');
  const [prov] = await q('SELECT id FROM inventory_suppliers WHERE active ORDER BY code LIMIT 1');
  const [w] = await q("SELECT id FROM warehouses WHERE code='ALMACEN-PRINCIPAL'");
  const [sku] = await q("SELECT id FROM skus WHERE code='SKU-COLORANTE'");
  // AUD-03: un precio enviado por Almacén se rechaza; sin precio, la OC se crea en borrador.
  const conPrecio = await comando(alm.page, '/inventario/compras/ordenes', {supplier_id: prov.id, warehouse_id: w.id, lines: [{sku_id: sku.id, quantity: '5', unit_cost: '120'}]});
  assert.equal(conPrecio.status, 403, JSON.stringify(conPrecio.body));
  const r = await comando(alm.page, '/inventario/compras/ordenes', {supplier_id: prov.id, warehouse_id: w.id, notes: `Compra manual (e2e ${tag})`,
    lines: [{sku_id: sku.id, quantity: '5'}]});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const {purchase_order_id: id, folio} = r.body;
  assert.deepEqual([(await oc(id)).status, (await oc(id)).approval_status, await precio(id)], ['borrador', 'pendiente', null]);

  // Almacén ve la OC con el precio pendiente y sin precios visibles; sin botón para aprobar ni para capturar precios, y con el
  // envío bloqueado y su motivo.
  await abrirOC(alm.page, folio);
  await alm.page.getByTestId('inv-oc-aprobacion').filter({hasText: 'Aprobación pendiente'}).waitFor();
  await alm.page.getByTestId('inv-oc-precios-pendientes').filter({hasText: '1 línea(s) sin precio'}).waitFor();
  await alm.page.getByTestId('inv-oc-precios-visibilidad').filter({hasText: 'Precios ocultos'}).waitFor();
  await alm.page.getByTestId('inv-oc-bloqueo-envio').filter({hasText: 'Faltan precios'}).waitFor();
  assert.equal(await alm.page.getByRole('columnheader', {name: 'Costo unit.'}).count(), 0);
  assert.equal(await alm.page.getByTestId('inv-oc-enviar').isDisabled(), true);
  assert.equal(await alm.page.getByTestId('inv-oc-aprobar').count(), 0);
  assert.equal(await alm.page.getByTestId('inv-oc-precios').count(), 0);
  // Por la API tampoco: aprobar exige inventario.aprobar_compras, capturar el precio exige el permiso de costos y enviar
  // exige todos los precios.
  assert.equal((await comando(alm.page, `/inventario/compras/ordenes/${id}/aprobacion`, {expected_revision: '1', note: 'x'})).status, 403);
  assert.equal((await comando(alm.page, `/inventario/compras/ordenes/${id}/precios`, {expected_revision: '1', lines: [{line: 1, unit_cost: '120'}]})).status, 403);
  const envio = await comando(alm.page, `/inventario/compras/ordenes/${id}/envio`, {expected_revision: '1'});
  assert.deepEqual([envio.status, envio.body?.code], [409, 'PRECIOS_INCOMPLETOS']);

  // Administración (con «Pagos y costos») no puede aprobarla sin precio; captura el precio desde la interfaz.
  const adm = await login('admin-lab');
  await abrirOC(adm.page, folio);
  assert.equal(await adm.page.getByTestId('inv-oc-aprobar').isDisabled(), true, 'sin precios no se aprueba');
  await adm.page.getByTestId('inv-oc-precios').click();
  const captura = adm.page.getByRole('dialog').filter({hasText: `Capturar precios · ${folio}`});
  await captura.getByTestId('inv-oc-precio-linea-0').fill('120');
  await captura.getByTestId('inv-oc-precios-guardar').click();
  await adm.page.getByText(`${folio}: precios guardados`).first().waitFor();
  assert.equal(await precio(id), '120.0000');
  await abrirOC(adm.page, folio);
  await adm.page.getByTestId('inv-oc-precios-visibilidad').filter({hasText: 'Precios visibles'}).waitFor();
  assert.equal(await adm.page.getByTestId('inv-oc-precios-pendientes').count(), 0);

  // Administración la aprueba desde la interfaz, con comentario.
  await adm.page.getByTestId('inv-oc-aprobar').click();
  const dlg = adm.page.getByRole('dialog').filter({hasText: `Aprobar ${folio}`});
  await dlg.locator('textarea').fill(`Proveedor y precio conformes (e2e ${tag})`);
  await dlg.getByRole('button', {name: 'Aprobar OC'}).click();
  await adm.page.getByText(`${folio} aprobada`).first().waitFor();
  assert.deepEqual([(await oc(id)).approval_status, (await oc(id)).aprobada_por], ['aprobada', true]);

  // Almacén edita la cantidad desde la interfaz (sin campo de costo): la aprobación vence, el precio capturado se conserva y
  // el envío vuelve a bloquearse.
  await abrirOC(alm.page, folio);
  await alm.page.getByTestId('inv-oc-aprobacion').filter({hasText: 'Aprobada'}).waitFor();
  await alm.page.getByTestId('inv-oc-editar').click();
  const hoja = alm.page.getByRole('dialog').filter({hasText: `Editar ${folio}`});
  assert.equal(await hoja.getByTestId('inv-oc-linea-costo-0').count(), 0, 'Almacén no captura precios');
  await hoja.getByTestId('inv-oc-linea-cantidad-0').fill('8');
  await hoja.getByTestId('inv-oc-crear').click();
  await hoja.waitFor({state: 'hidden'});
  const tras = await oc(id);
  assert.deepEqual([tras.approval_status, tras.editada], ['pendiente', true], 'cambiar las líneas exige aprobar de nuevo');
  assert.equal(await precio(id), '120.0000', 'el precio capturado se conserva');
  await abrirOC(alm.page, folio);
  await alm.page.getByTestId('inv-oc-aprobacion').filter({hasText: 'Aprobación pendiente'}).waitFor();
  assert.equal(await alm.page.getByTestId('inv-oc-enviar').isDisabled(), true);

  // Aprobada otra vez, Almacén la envía desde la interfaz; la base guarda la política aplicada.
  const rev = (await oc(id)).revision;
  assert.equal((await comando(adm.page, `/inventario/compras/ordenes/${id}/aprobacion`, {expected_revision: rev, note: 'Cantidad ajustada conforme (e2e)'})).status, 200);
  await abrirOC(alm.page, folio);
  await alm.page.getByTestId('inv-oc-enviar').click();
  await alm.page.getByText(`${folio} enviada (registro interno)`).first().waitFor();
  const fin = await oc(id);
  assert.equal(fin.status, 'enviada');
  assert.equal(fin.send_policy?.requiere_aprobacion, true);
  assert.deepEqual(alm.errores, []);
  assert.deepEqual(adm.errores, []);
  await alm.context.close();
  await adm.context.close();
});

test('cambiar el proveedor desde la interfaz deja pendientes los precios del anterior (R16/R25) y avisa a quien tiene el permiso de costos (R14)', async () => {
  const [prov, otro] = await q('SELECT id,code,name FROM inventory_suppliers WHERE active ORDER BY code LIMIT 2');
  assert.ok(otro, 'la semilla trae al menos dos proveedores activos');
  const [w] = await q("SELECT id FROM warehouses WHERE code='ALMACEN-PRINCIPAL'");
  const [sku] = await q("SELECT id FROM skus WHERE code='SKU-COLORANTE'");
  const alm = await login('almacen');
  const adm = await login('admin-lab');
  let r = await comando(alm.page, '/inventario/compras/ordenes', {supplier_id: prov.id, warehouse_id: w.id, notes: `Cambio de proveedor (e2e ${tag})`,
    lines: [{sku_id: sku.id, quantity: '5'}]});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const {purchase_order_id: id, folio} = r.body;
  r = await comando(adm.page, `/inventario/compras/ordenes/${id}/precios`, {expected_revision: r.body.revision, lines: [{line: 1, unit_cost: '120'}]});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const elegir = async (page, p) => {
    await page.getByTestId('inv-oc-proveedor').click();
    await page.getByRole('option', {name: `${p.code} · ${p.name}`, exact: true}).click();
  };

  // Con el permiso de costos, el precio precargado era del proveedor anterior: elegir otro lo vacía y lo avisa; volver al
  // original lo repone. Se cierra sin guardar.
  await abrirOC(adm.page, folio);
  await adm.page.getByTestId('inv-oc-editar').click();
  const hojaAdm = adm.page.getByRole('dialog').filter({hasText: `Editar ${folio}`});
  await esperarValor(hojaAdm.getByTestId('inv-oc-linea-costo-0'), '120');
  await elegir(adm.page, otro);
  await hojaAdm.getByTestId('inv-oc-cambio-proveedor').filter({hasText: 'los precios del anterior no pasan al nuevo'}).waitFor();
  await esperarValor(hojaAdm.getByTestId('inv-oc-linea-costo-0'), '');
  await elegir(adm.page, prov);
  await esperarValor(hojaAdm.getByTestId('inv-oc-linea-costo-0'), '120');
  assert.equal(await hojaAdm.getByTestId('inv-oc-cambio-proveedor').count(), 0);
  await adm.page.keyboard.press('Escape');
  await hojaAdm.waitFor({state: 'hidden'});

  // Almacén cambia el proveedor desde la interfaz: ve el aviso, guarda y la línea queda con el precio pendiente.
  await abrirOC(alm.page, folio);
  await alm.page.getByTestId('inv-oc-editar').click();
  const hoja = alm.page.getByRole('dialog').filter({hasText: `Editar ${folio}`});
  await elegir(alm.page, otro);
  await hoja.getByTestId('inv-oc-cambio-proveedor').filter({hasText: 'deja todas las líneas con precio pendiente'}).waitFor();
  await hoja.getByTestId('inv-oc-crear').click();
  await alm.page.getByText(`${folio} guardada · cambió el proveedor: precios pendientes`).first().waitFor();
  await hoja.waitFor({state: 'hidden'});
  const [fila] = await q('SELECT o.supplier_id,l.unit_cost FROM inventory_purchase_orders o JOIN inventory_purchase_order_lines l ON l.purchase_order_id=o.id WHERE o.id=$1', [id]);
  assert.deepEqual([fila.supplier_id, fila.unit_cost], [otro.id, null]);
  await abrirOC(alm.page, folio);
  await alm.page.getByTestId('inv-oc-precios-pendientes').filter({hasText: '1 línea(s) sin precio'}).waitFor();
  await alm.page.getByTestId('inv-oc-bloqueo-envio').filter({hasText: 'Faltan precios'}).waitFor();
  assert.equal(await alm.page.getByTestId('inv-oc-enviar').isDisabled(), true);
  // R14: el alta sin precio y el cambio de proveedor avisaron a quien tiene el permiso de costos.
  const avisos = await q("SELECT audience_permission AS a FROM notifications WHERE entity_id=$1 AND kind='inventario.compra_precios' ORDER BY created_at", [id]);
  assert.deepEqual(avisos.map(x => x.a), ['inventario.costos', 'inventario.costos']);
  assert.deepEqual(alm.errores, []);
  assert.deepEqual(adm.errores, []);
  await alm.context.close();
  await adm.context.close();
});

test('solicitudes de compra: Almacén ve las cotizaciones sin precios, no las registra y no elige (AUD-21)', async () => {
  const alm = await login('almacen');
  await abrirModulo(alm.page, 'Inventarios');
  await resumenPintado(alm.page);
  await abrirVistaInventarios(alm.page, 'compras');
  // La solicitud de resina de la semilla está en comparación: dos cotizaciones abiertas, ninguna elegida.
  const [resina] = await q(`SELECT 'SOL-'||lpad(r.number::text,5,'0') AS folio FROM inventory_purchase_requests r JOIN skus s ON s.id=r.sku_id
    WHERE s.code='SKU-RESINA' AND r.status='abierta' ORDER BY r.number LIMIT 1`);
  await alm.page.getByTestId('inv-sol-item').filter({hasText: resina.folio}).first().click();
  await alm.page.getByTestId('inv-cot-precios-nota').filter({hasText: 'solo los ve quien tiene el permiso de costos'}).waitFor();
  assert.equal(await alm.page.getByTestId('inv-cot-fila').count(), 2);
  assert.equal(await alm.page.getByRole('columnheader', {name: 'Costo unit.'}).count(), 0);
  assert.equal(await alm.page.getByTestId('inv-cot-nueva').count(), 0);
  assert.equal(await alm.page.getByTestId('inv-cot-seleccionar').count(), 0, 'la cotización la elige quien ve precios');
  const lista = await alm.page.evaluate(() => fetch('/api/v1/inventario/compras/solicitudes').then(r => r.json()));
  assert.equal(lista.prices_visible, false);
  assert.ok(lista.items.flatMap(s => s.quotes).every(x => x.unit_cost === null && x.total === null));
  assert.deepEqual(alm.errores, []);
  await alm.context.close();
});
