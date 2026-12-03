// Surtido a la custodia de producción y consumo desde ella (migración 040; decisiones de David del 2026-10-04: separar
// surtido y consumo; devoluciones según la demanda vigente). Recorrido de interfaz con inicio de sesión real en Keycloak:
// Almacén entrega, el técnico consume parte de lo entregado desde «Consumo por UP» (con una respuesta perdida en la red),
// Almacén devuelve el resto por excedente desde Movimientos y las cifras coinciden en Inventarios, Producción y Finanzas.
// Casos denegados por la API con la sesión del navegador y comprobación en la base.
// MODIFICA datos: solo contra una base de PRUEBA, con el arnés aislado:
//   node dev/erp/entorno-prueba.mjs --caso custodia --web 3025 --api 3125 -- node --test --test-concurrency=1 tests/erp-custodia.e2e.mjs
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
let browser;
before(async () => {browser = await chromium.launch();});
after(async () => {await browser?.close(); await db.end();});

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
const comando = (page, path, body, {method = 'POST', headers = {}} = {}) => page.evaluate(async ({path, body, method, headers}) => {
  const s = await (await fetch('/api/v1/session')).json();
  const key = crypto.randomUUID();
  const r = await fetch(`/api/v1${path}`, {method, headers: {'Content-Type': 'application/json', 'X-CSRF-Token': s.csrf_token, 'Idempotency-Key': key, ...headers},
    body: JSON.stringify(body)});
  return {status: r.status, body: await r.json().catch(() => null), key};
}, {path, body, method, headers});
const lectura = (page, path) => page.evaluate(async (p) => {
  const r = await fetch(`/api/v1${p}`);
  return {status: r.status, body: await r.json().catch(() => null)};
}, path);
async function esperar(condicion, mensaje, ms = 30000) {
  const fin = Date.now() + ms;
  while (Date.now() < fin) { if (await condicion()) return; await new Promise(r => setTimeout(r, 500)); }
  assert.fail(mensaje);
}
async function elegir(page, disparador, opcion) {
  await disparador.click();
  await page.getByRole('option', {name: opcion}).first().click();
}
async function inventarios(page, pestana) {
  await page.reload();
  await page.waitForSelector('[data-testid="aviso-entorno"]', {timeout: 30000});
  await abrirModulo(page, 'Inventarios');
  await abrirVistaInventarios(page, pestana);
}
const demandaProcesada = orderId => esperar(async () => (await q("SELECT count(*)::int AS n FROM business_events WHERE order_id=$1 AND published_at IS NULL AND type='orden_enviada'",
  [orderId]))[0].n === 0, 'el despachador procesa la demanda de la orden');
const custodia = async movementId => (await q(`SELECT delivered::text AS delivered,assigned::text AS assigned,consumed::text AS consumed,returned::text AS returned,
  pending::text AS pending FROM inventory_delivery_custody WHERE delivery_movement_id=$1`, [movementId]))[0];
const saldo = async (lotId, warehouseId) => (await q('SELECT coalesce(sum(on_hand),0)::numeric(14,4)::text AS q FROM stock_balances WHERE lot_id=$1 AND warehouse_id=$2',
  [lotId, warehouseId]))[0].q;

test('surtido a custodia → consumo parcial desde lo entregado (con respuesta perdida) → devolución del resto por excedente: cantidades y valor conciliados en Inventarios, Producción y Finanzas', async () => {
  // Recepción captura (3 coronas); Coordinación aprueba e incorpora (nace la UP).
  const rec = await login('recepcion');
  const yo = (await lectura(rec.page, '/session')).body.user_id;
  const [ctx] = await q(`SELECT oc.id AS context_id,cp.customer_id FROM order_contexts oc JOIN customer_profiles cp ON cp.laboratory_id=oc.laboratory_id
    WHERE oc.user_id=$1 AND oc.kind='lab_staff' AND oc.capture_duty='reception' AND cp.code='CLN-001'`, [yo]);
  const [dentista] = await q('SELECT dentist_id FROM customer_dentists WHERE customer_id=$1 AND active ORDER BY dentist_id LIMIT 1', [ctx.customer_id]);
  const [it] = await q(`SELECT i.id,i.category,i.current_version::text AS version,v.unit,v.details_schema_version FROM catalog_items i
    JOIN catalog_item_versions v ON (v.laboratory_id,v.item_id,v.version)=(i.laboratory_id,i.id,i.current_version) WHERE v.display_name='Corona de zirconio · EJEMPLO'`);
  const alta = await comando(rec.page, '/orders', {contract_version: '2', customer_id: ctx.customer_id, context_id: ctx.context_id,
    header: {patient_reference: `Custodia ${tag} · SINTÉTICO`, requesting_dentist_id: dentista.dentist_id},
    works: [{client_work_key: randomUUID(), category: it.category, catalog_item_id: it.id, catalog_item_version: it.version, quantity: '3', unit: it.unit,
      details_schema_version: it.details_schema_version, details: {}}]}, {headers: {'X-Order-Context': ctx.context_id}});
  assert.equal(alta.status, 201, JSON.stringify(alta.body));
  const orderId = alta.body.order_id;
  await demandaProcesada(orderId);
  await rec.context.close();
  const coord = await login('coordinador');
  const det = (await lectura(coord.page, `/tablero/ordenes/${orderId}`)).body;
  const cot = (await lectura(coord.page, `/tablero/ordenes/${orderId}/cotizacion`)).body;
  const ap = await comando(coord.page, `/tablero/ordenes/${orderId}/aprobacion`, {expected_revision: det.revision, priority: 'normal',
    committed_due_date: cot.suggested_committed_due_date, incorporar: true});
  assert.equal(ap.status, 200, JSON.stringify(ap.body));
  // Decisión 35 (2026-10-21): la demanda de material nace al aprobar; el despachador crea las reservas después.
  await demandaProcesada(orderId);
  await coord.context.close();
  const [up] = await q('SELECT id,code,work_id FROM production_units WHERE order_id=$1', [orderId]);

  // Almacén recibe un lote y entrega (surtido) los 3 discos: salen del almacén a la custodia de producción del trabajo.
  const alm = await login('almacen');
  const [disco] = await q("SELECT id FROM skus WHERE code='SKU-ZIR-DISCO'");
  const [res] = await q("SELECT id,warehouse_id FROM stock_reservations WHERE work_id=$1 AND sku_id=$2 AND status IN ('reservada','faltante')", [up.work_id, disco.id]);
  const codigo = `E2E-${tag}-CUS`;
  const r1 = await comando(alm.page, '/inventario/recepciones', {contract_version: '1', warehouse_id: res.warehouse_id, reference: `E2E ${codigo}`,
    lines: [{sku_id: disco.id, new_lot: {code: codigo, expires_at: '2029-12-31'}, quantity: '10'}]});
  assert.equal(r1.status, 201, JSON.stringify(r1.body));
  const lote = r1.body.lines[0].lot_id;
  // El surtido se hace desde el panel heredado de la interfaz (Surtido y consumo → Surtir reservas de una orden): su contrato
  // no cambió; ahora además deja el material en la custodia de producción del trabajo.
  const [{folio}] = await q('SELECT folio FROM order_admin WHERE order_id=$1', [orderId]);
  await inventarios(alm.page, 'surtido');
  await alm.page.getByTestId('inv-surtir-abrir').click();
  await alm.page.getByTestId('inv-surtir-orden').click();
  await alm.page.getByRole('option').filter({hasText: folio}).first().click();
  await alm.page.getByRole('checkbox', {name: /· SKU-ZIR-DISCO/i}).check();
  const filaLote = alm.page.locator('tr').filter({hasText: codigo});
  await filaLote.filter({hasText: 'Elegible'}).waitFor({timeout: 15000});
  await filaLote.locator('input').first().fill('3');
  await alm.page.getByRole('button', {name: 'Revisar resumen'}).click();
  await alm.page.getByRole('region', {name: 'Resumen del surtido'}).waitFor();
  await alm.page.getByRole('button', {name: 'Confirmar surtido'}).click();
  await alm.page.getByText(/Surtido confirmado por el servidor/).first().waitFor({timeout: 20000});
  const [{id: entrega}] = await q("SELECT id FROM stock_movements WHERE work_id=$1 AND lot_id=$2 AND movement_type='surtido'", [up.work_id, lote]);
  assert.deepEqual(await custodia(entrega), {delivered: '3.0000', assigned: '3.0000', consumed: '0.0000', returned: '0.0000', pending: '0.0000'});
  assert.equal(await saldo(lote, res.warehouse_id), '7.0000');
  // La custodia se ve en «Material entregado» (filtro En custodia de producción).
  await alm.page.keyboard.press('Escape');
  await inventarios(alm.page, 'material');
  await elegir(alm.page, alm.page.getByTestId('mat-estado'), 'En custodia de producción');
  const fila = alm.page.getByTestId('mat-entrega').filter({hasText: codigo});
  await fila.waitFor();
  assert.equal((await fila.getByTestId('mat-asignado').innerText()).trim(), '3');

  // Sin permiso: Recepción no consume; el técnico no devuelve.
  const tec = await login('tecnico');
  const recD = await login('recepcion');
  assert.equal((await comando(recD.page, '/inventario/consumos', {unit_id: up.id, warehouse_id: null, lines: [{lot_id: lote, quantity: '1'}]})).status, 403);
  await recD.context.close();
  assert.equal((await comando(tec.page, '/inventario/devoluciones', {unit_id: up.id, lot_id: lote, warehouse_id: res.warehouse_id, quantity: '1', motivo: 'excedente'})).status, 403);

  // El técnico registra el consumo de 2 desde lo entregado; la primera respuesta se pierde y el reintento no duplica.
  await inventarios(tec.page, 'consumo-pu');
  await tec.page.getByPlaceholder('Buscar orden o trabajo…').fill(up.code);
  const filaUp = tec.page.getByTestId('inv-consumo-up-fila').filter({hasText: up.code});
  await filaUp.getByTitle('Registrar consumo').click();
  const sh = tec.page.getByRole('dialog').filter({hasText: 'Registrar consumo por trabajo'});
  await sh.getByTestId('inv-consumo-origen').filter({hasText: 'Entregado al trabajo (custodia de producción)'}).waitFor();
  await elegir(tec.page, sh.getByTestId('inv-consumo-custodia-0'), new RegExp(`lote ${codigo}`));
  await sh.getByTestId('inv-consumo-cantidad-0').fill('2');
  const claves = [];
  let perder = true;
  await tec.page.route('**/api/v1/inventario/consumos', async (route) => {
    claves.push(route.request().headers()['idempotency-key']);
    if (perder) { perder = false; await route.fetch(); await route.abort('failed'); return; }
    await route.continue();
  });
  const consumos = async () => (await q('SELECT count(*)::int AS n FROM inventory_consumptions WHERE work_id=$1', [up.work_id]))[0].n;
  await sh.getByTestId('inv-consumo-registrar').click();
  await esperar(async () => (await consumos()) === 1, 'el servidor registró el consumo aunque la respuesta se perdió');
  await esperar(async () => sh.getByTestId('inv-consumo-registrar').isEnabled(), 'la hoja permite reintentar');
  await sh.getByTestId('inv-consumo-registrar').click();
  await tec.page.getByText(new RegExp(`Consumo registrado en ${up.code}: CON-\\d+ 2 disco`)).waitFor();
  await tec.page.unroute('**/api/v1/inventario/consumos');
  assert.equal(claves.length, 2);
  assert.equal(claves[0], claves[1], 'el reintento usa la misma clave de operación');
  assert.equal(await consumos(), 1, 'un solo consumo');
  const [co] = await q('SELECT movement_id,delivery_movement_id,quantity::text AS q,work_revision::text AS v FROM inventory_consumptions WHERE work_id=$1', [up.work_id]);
  assert.deepEqual(co, {movement_id: null, delivery_movement_id: entrega, q: '2.0000', v: '1'});
  assert.deepEqual(await custodia(entrega), {delivered: '3.0000', assigned: '1.0000', consumed: '2.0000', returned: '0.0000', pending: '0.0000'});
  assert.equal(await saldo(lote, res.warehouse_id), '7.0000', 'consumir lo entregado no mueve el almacén');
  // La fila de la UP muestra lo cargado y lo que sigue en custodia.
  await inventarios(tec.page, 'consumo-pu');
  await tec.page.getByPlaceholder('Buscar orden o trabajo…').fill(up.code);
  await tec.page.getByTestId('inv-consumo-up-fila').filter({hasText: up.code}).getByText('en custodia 1 disco').waitFor();
  assert.deepEqual(tec.errores, []);
  await tec.context.close();

  // Almacén devuelve el disco sobrante por excedente desde Movimientos: la hoja solo ofrece los lotes que la UP tiene
  // entregados sin consumir; vuelve al almacén al costo de su entrega y no genera necesidad.
  await inventarios(alm.page, 'movimientos');
  await alm.page.getByTestId('inv-mov-nuevo').click();
  const mv = alm.page.getByRole('dialog').filter({hasText: 'Registrar movimiento'});
  await elegir(alm.page, mv.getByTestId('inv-mov-tipo'), 'Devolución de trabajo a almacén');
  await elegir(alm.page, mv.getByTestId('inv-mov-sku'), /SKU-ZIR-DISCO/);
  await elegir(alm.page, mv.getByTestId('inv-mov-up'), new RegExp(up.code));
  await elegir(alm.page, mv.getByTestId('inv-mov-lote'), new RegExp(`${codigo} · 1 disco sin consumir`));
  await mv.getByTestId('inv-mov-cantidad').fill('1');
  await elegir(alm.page, mv.getByTestId('inv-mov-recibe'), /Almac[eé]n principal/i);
  await elegir(alm.page, mv.getByTestId('inv-mov-devolucion-motivo'), /^Excedente/);
  await mv.getByTestId('inv-mov-registrar').click();
  await alm.page.getByText(/: devolución de 1 disco$/).waitFor();
  assert.deepEqual(await custodia(entrega), {delivered: '3.0000', assigned: '0.0000', consumed: '2.0000', returned: '1.0000', pending: '0.0000'});
  assert.equal(await saldo(lote, res.warehouse_id), '8.0000');
  assert.deepEqual((await q("SELECT status FROM stock_reservations WHERE work_id=$1 AND sku_id=$2 AND status IN ('reservada','faltante')", [up.work_id, disco.id])), [],
    'un excedente no genera reserva');
  assert.deepEqual(alm.errores, []);
  await alm.context.close();

  // Las mismas cifras en Inventarios (consumo por UP), Producción (trazabilidad) y Finanzas (rentabilidad). DEC-5: los costos
  // los ve «Pagos y costos» (en la semilla de desarrollo, Recepción); aquí el administrador se lo da a Finanzas y se lo quita al terminar.
  const FINANZAS = 'a0000000-0000-4000-8000-000000000007';
  const [{id: PAGOS}] = await q("SELECT id FROM roles WHERE label='Pagos y costos'");
  const adm = await login('admin-lab');
  const membresia = async miembro => {
    const r = await comando(adm.page, `/configuracion/usuarios/${FINANZAS}/roles`, {role_id: PAGOS, miembro});
    assert.equal(r.status, 200, JSON.stringify(r.body));
  };
  await membresia(true);
  const fin = await login('finanzas');
  const [costo] = await q("SELECT unit_cost::numeric(14,4)::text AS c FROM inventory_movement_costs((SELECT laboratory_id FROM production_units WHERE id=$1),'promedio_ponderado') WHERE movement_id=$2",
    [up.id, entrega]);
  const [esperado] = await q('SELECT round(2*$1::numeric,2)::text AS v', [costo.c]);
  const inv = (await lectura(fin.page, `/inventario/consumo-up/${up.id}`)).body.materials.find(m => m.sku_code === 'SKU-ZIR-DISCO');
  assert.deepEqual([inv.surtido, inv.consumo, inv.devuelto, inv.en_custodia, inv.neto], ['3.0000', '2.0000', '1.0000', '0.0000', '2.0000']);
  const rent = (await lectura(fin.page, `/finanzas/rentabilidad/ordenes/${orderId}`)).body;
  const cargos = rent.materiales.filter(m => m.sku_code === 'SKU-ZIR-DISCO');
  assert.deepEqual(cargos.map(m => [m.movement_type, m.quantity, m.costo]), [['consumo_custodia', '2.0000', esperado.v]]);
  assert.equal(inv.costo, esperado.v, 'Inventarios y Finanzas cargan el mismo costo, una sola vez');
  assert.deepEqual(fin.errores, []);
  await fin.context.close();
  await membresia(false);
  await adm.context.close();
  const coord2 = await login('coordinador');
  const traz = (await lectura(coord2.page, `/produccion/trazabilidad?unit_id=${up.id}`)).body.items.filter(x => x.sku_code === 'SKU-ZIR-DISCO')
    .map(x => [x.movement_type, x.quantity]).sort();
  assert.deepEqual(traz, [['consumo_custodia', '2.0000'], ['devolucion', '-1.0000'], ['surtido', '3.0000']]);
  await coord2.context.close();
});
