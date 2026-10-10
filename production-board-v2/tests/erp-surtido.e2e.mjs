// Surtido de reservas por orden (SurtidoPanel) en el perfil erp: Inventarios › Surtido y consumo › «Surtir reservas de una
// orden». Reescribe para erp los escenarios de las pruebas heredadas surtido-browser, surtido-recovery-browser,
// surtido-close-browser y surtido-oidc-browser (pilas h021, que se retiran): surtido parcial y desde varios lotes, permisos,
// rechazo por un cambio concurrente, doble clic, respuesta perdida y recuperación por clave, intención incierta que no se
// libera por tiempo, lectura fallida del comprobante (red y 403 real), cierre explícito de la clave, lotes no elegibles,
// comprobante histórico y sesión OIDC real. En erp el surtido ENTREGA a la custodia de producción del trabajo (migración 040):
// cada surtido se comprueba en la base contra sus reservas, sus movimientos y su custodia. Con D1 la reserva nace al aprobar.
//
// Datos: inicio de sesión real en Keycloak; todo se crea con los comandos reales desde la sesión del navegador. Cada caso usa
// un material propio (Almacén lo da de alta) que Coordinación publica como receta de «Prótesis total · EJEMPLO» (10 g por
// pieza), así E, C y L son exactas; Recepción captura la orden (alta v2), Coordinación la aprueba (D1) y Almacén recibe los
// lotes. Los permisos se dan y se quitan con el comando real del administrador (asignarRol), nunca con SQL.
// MODIFICA datos: solo contra una base de PRUEBA, con el arnés aislado:
//   node dev/erp/entorno-prueba.mjs --caso e2e_sur --web 3029 --api 3129 -- node --test --test-concurrency=1 tests/erp-surtido.e2e.mjs
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {chromium} from 'playwright';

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
const ALMACEN = {id: 'a0000000-0000-4000-8000-000000000005', nombre: 'Rosa Méndez · Almacén SINTÉTICA'};
const TECNICO = {id: 'a0000000-0000-4000-8000-000000000003', nombre: 'Jorge Rivas · Técnico SINTÉTICO'};
const RECEPCION = 'a0000000-0000-4000-8000-000000000009';
const VARIANTE = 'Prótesis total · EJEMPLO';
const POST_URL = '**/api/v1/inventario/surtidos';
const CLAVE_LOCAL = 'innovatech.local-order-operation:surtido:';

let browser;
const contextos = [];
// Sesiones para preparar datos con los comandos reales (no son las de la pantalla bajo prueba).
const F = {};
let PRINCIPAL, ctx, dentista, variante;
before(async () => {
  browser = await chromium.launch();
  F.rec = await login('recepcion');
  F.coord = await login('coordinador');
  F.alm = await login('almacen');
  F.adm = await login('admin-lab');
  [{id: PRINCIPAL}] = await q("SELECT id FROM warehouses WHERE code='ALMACEN-PRINCIPAL'");
  [ctx] = await q(`SELECT oc.id AS context_id,oc.customer_id FROM order_contexts oc JOIN customer_profiles cp ON (cp.laboratory_id,cp.customer_id)=(oc.laboratory_id,oc.customer_id)
    WHERE oc.user_id=$1 AND oc.kind='lab_staff' AND cp.code='CLN-001'`, [RECEPCION]);
  [dentista] = await q('SELECT dentist_id FROM customer_dentists WHERE customer_id=$1 AND active ORDER BY dentist_id LIMIT 1', [ctx.customer_id]);
  [variante] = await q(`SELECT i.id,i.category,i.current_version::text AS version,v.unit,v.details_schema_version FROM catalog_items i
    JOIN catalog_item_versions v ON (v.laboratory_id,v.item_id,v.version)=(i.laboratory_id,i.id,i.current_version) WHERE v.display_name=$1`, [VARIANTE]);
  assert.ok(variante, `la semilla tiene la variante ${VARIANTE}`);
});
after(async () => {
  for (const c of contextos) await c.close().catch(() => {});
  await browser?.close();
  await db.end();
});

async function login(usuario) {
  const context = await browser.newContext({viewport: {width: 1500, height: 950}, locale: 'es-MX'});
  contextos.push(context);
  const page = await context.newPage();
  page.setDefaultTimeout(30000);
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
// Comando con la sesión del navegador: misma cookie, su CSRF y una clave de operación (o la indicada). `raw` envía el cuerpo
// exacto (p. ej. la petición original retenida del navegador).
const comando = (page, path, body, {key = null, raw = null, headers = {}} = {}) => page.evaluate(async ({path, body, key, raw, headers}) => {
  const s = await (await fetch('/api/v1/session')).json();
  const k = key ?? crypto.randomUUID();
  const r = await fetch(`/api/v1${path}`, {method: 'POST', headers: {'Content-Type': 'application/json', 'X-CSRF-Token': s.csrf_token, 'Idempotency-Key': k, ...headers},
    body: raw ?? JSON.stringify(body)});
  return {status: r.status, body: await r.json().catch(() => null), key: k};
}, {path, body, key, raw, headers});
const lectura = (page, path) => page.evaluate(async (p) => {
  const r = await fetch(`/api/v1${p}`);
  return {status: r.status, body: await r.json().catch(() => null)};
}, path);
async function esperar(condicion, mensaje, ms = 30000) {
  const fin = Date.now() + ms;
  while (Date.now() < fin) { if (await condicion()) return; await new Promise(r => setTimeout(r, 250)); }
  assert.fail(mensaje);
}
const gate = (ms = 15000) => {let open; const opened = new Promise(r => open = r); const timer = setTimeout(() => open('timeout'), ms);
  return {opened, open: () => {clearTimeout(timer); open('open');}};};

// ── Datos con los comandos reales ──────────────────────────────────────────────────────────────────────────────────────
let nMaterial = 0, nLote = 0;
// Material propio: Almacén lo da de alta y Coordinación lo publica como única línea de la receta de la variante. Las órdenes
// capturadas después congelan esta receta en su demanda (orden_enviada); una publicación posterior no las cambia.
async function material(porPieza = '10') {
  const code = `E2E-SUR-${tag}-${++nMaterial}`;
  const a = await comando(F.alm.page, '/inventario/articulos', {code, name: `Material e2e de surtido ${tag}-${nMaterial} · SINTÉTICO`, unit: 'g'});
  assert.equal(a.status, 201, JSON.stringify(a.body));
  const receta = await lectura(F.coord.page, `/produccion/recetas/${variante.id}`);
  assert.equal(receta.status, 200, JSON.stringify(receta.body));
  const p = await comando(F.coord.page, `/produccion/recetas/${variante.id}`, {expected_version: receta.body.recipe_version,
    reason: `Material propio de la prueba de surtido (e2e ${tag})`, lines: [{sku_id: a.body.sku_id, quantity: porPieza}]});
  assert.equal(p.status, 201, JSON.stringify(p.body));
  return {skuId: a.body.sku_id, code};
}
async function lote(sku, cantidad, caducidad = '2099-12-31') {
  const code = `L-${tag}-${++nLote}`;
  const r = await comando(F.alm.page, '/inventario/recepciones', {contract_version: '1', warehouse_id: PRINCIPAL, reference: `E2E surtido ${code}`,
    lines: [{sku_id: sku.skuId, new_lot: {code, expires_at: caducidad}, quantity: cantidad}]});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return {id: r.body.lines[0].lot_id, code};
}
// Orden real: Recepción la captura (alta v2), el despachador procesa su demanda y Coordinación la aprueba e incorpora; con D1
// la reserva nace al aprobar.
async function orden(etiqueta, trabajos = 1) {
  const patient = `Surtido ${tag} ${etiqueta} · SINTÉTICO`;
  const alta = await comando(F.rec.page, '/orders', {contract_version: '2', customer_id: ctx.customer_id, context_id: ctx.context_id,
    header: {patient_reference: patient, requesting_dentist_id: dentista.dentist_id},
    works: Array.from({length: trabajos}, () => ({client_work_key: randomUUID(), category: variante.category, catalog_item_id: variante.id,
      catalog_item_version: variante.version, quantity: '1', unit: variante.unit, details_schema_version: variante.details_schema_version, details: {}}))},
  {headers: {'X-Order-Context': ctx.context_id}});
  assert.equal(alta.status, 201, JSON.stringify(alta.body));
  const orderId = alta.body.order_id;
  await esperar(async () => (await q("SELECT count(*)::int AS n FROM business_events WHERE order_id=$1 AND published_at IS NULL AND type='orden_enviada'",
    [orderId]))[0].n === 0, 'el despachador procesa la demanda de la orden');
  assert.deepEqual(await q('SELECT id FROM stock_reservations WHERE order_id=$1', [orderId]), [], 'D1: antes de aprobar no hay reserva');
  const det = (await lectura(F.coord.page, `/tablero/ordenes/${orderId}`)).body;
  const cot = (await lectura(F.coord.page, `/tablero/ordenes/${orderId}/cotizacion`)).body;
  const ap = await comando(F.coord.page, `/tablero/ordenes/${orderId}/aprobacion`, {expected_revision: det.revision, priority: 'normal',
    committed_due_date: cot.suggested_committed_due_date, incorporar: true});
  assert.equal(ap.status, 200, JSON.stringify(ap.body));
  await esperar(async () => (await q('SELECT count(*)::int AS n FROM stock_reservations WHERE order_id=$1', [orderId]))[0].n === trabajos,
    'D1: la reserva nace al aprobar');
  const rs = await q(`SELECT r.id,r.status,w.position,r.work_id,r.unit FROM stock_reservations r JOIN works w ON (w.laboratory_id,w.id)=(r.laboratory_id,r.work_id)
    WHERE r.order_id=$1 ORDER BY w.position`, [orderId]);
  const [{folio}] = await q('SELECT folio FROM order_admin WHERE order_id=$1', [orderId]);
  return {orderId, folio, patient, rs};
}

// ── Comprobaciones en la base (pool del dueño) ─────────────────────────────────────────────────────────────────────────
const movimientos = orderId => q(`SELECT id,lot_id,work_id,(-quantity)::text AS q,operation_id,actor_id FROM stock_movements
  WHERE order_id=$1 AND movement_type='surtido' ORDER BY created_at,id`, [orderId]);
const reserva = async id => (await q('SELECT fulfilled::text AS fulfilled,status FROM stock_reservations WHERE id=$1', [id]))[0];
const existencia = async lotId => (await q('SELECT coalesce(sum(on_hand),0)::numeric(14,4)::text AS v FROM stock_balances WHERE lot_id=$1 AND warehouse_id=$2',
  [lotId, PRINCIPAL]))[0].v;
const eventos = orderId => q("SELECT id,operation_id,actor_id FROM business_events WHERE order_id=$1 AND type='material_surtido' ORDER BY sequence", [orderId]);
// 040: cada movimiento de surtido entrega a la custodia de producción de SU trabajo: asignado completo y nada consumido. Sin
// movimiento no hay custodia.
async function custodiaCuadra(orderId) {
  const m = await movimientos(orderId);
  const k = await q(`SELECT delivery_movement_id AS id,work_id,lot_id,warehouse_id,delivered::text AS delivered,assigned::text AS assigned,consumed::text AS consumed,
    returned::text AS returned FROM inventory_delivery_custody WHERE order_id=$1`, [orderId]);
  const fila = x => JSON.stringify(x);
  assert.deepEqual(k.map(x => fila([x.id, x.work_id, x.lot_id, x.warehouse_id, x.delivered, x.assigned, x.consumed, x.returned])).sort(),
    m.map(x => fila([x.id, x.work_id, x.lot_id, PRINCIPAL, x.q, x.q, '0.0000', '0.0000'])).sort(),
    'cada surtido queda en la custodia de producción del trabajo: entregado = asignado, sin consumir');
  return k.length;
}

// ── Pantalla ───────────────────────────────────────────────────────────────────────────────────────────────────────────
const panel = page => page.getByRole('region', {name: 'Surtido de materiales', exact: true});
async function elegirOrden(page, folio) {
  await page.getByTestId('inv-surtir-orden').click();
  await page.getByRole('option', {name: new RegExp(`^${folio} · `)}).click();
  await panel(page).waitFor();
}
// Recarga y abre Inventarios › Surtido y consumo › «Surtir reservas» con la orden indicada (la recarga cierra la hoja).
async function abrirSurtido(page, folio) {
  await page.reload();
  await page.waitForSelector('[data-testid="aviso-entorno"]', {timeout: 30000});
  await page.getByRole('button', {name: 'Inventarios'}).first().click();
  await page.getByTestId('inv-tab-surtido').click();
  await page.getByTestId('inv-surtir-abrir').click();
  await page.getByRole('dialog').filter({hasText: 'Surtir reservas de una orden'}).waitFor();
  await elegirOrden(page, folio);
}
async function elegir(page, posicion, code) {
  await page.getByRole('checkbox', {name: `Surtir trabajo ${posicion} · ${code}`, exact: true}).check();
  await page.getByRole('region', {name: `Lotes de ${code}`, exact: true}).waitFor();
}
const cantidad = (page, lotCode, posicion) => page.getByLabel(`Cantidad del lote ${lotCode} para trabajo ${posicion}`, {exact: true});
async function revisar(page) {
  await page.getByRole('button', {name: 'Revisar resumen', exact: true}).click();
  await page.getByRole('region', {name: 'Resumen del surtido', exact: true}).waitFor();
}
const guardado = page => page.evaluate(p => Object.fromEntries(Object.entries(localStorage).filter(([k]) => k.startsWith(p))), CLAVE_LOCAL);
const filaReserva = (page, n = 1) => panel(page).getByRole('table', {name: 'Reservas de la orden'}).getByRole('row').nth(n);
const esPost = r => r.method() === 'POST' && new URL(r.url()).pathname === '/api/v1/inventario/surtidos';
// Surtido confirmado por el POST cuya lectura del comprobante falló: ni rechazo ni incierto, y la referencia se conserva.
async function confirmadoSinLeer(page, key) {
  const confirmed = page.getByRole('region', {name: 'Surtido confirmado', exact: true});
  const pending = page.getByRole('region', {name: 'Surtido pendiente de confirmar', exact: true});
  const rejection = panel(page).locator('[data-kind="rechazo"],[data-kind="permiso"]');
  await confirmed.or(pending).or(rejection).first().waitFor();
  assert.equal(await rejection.count(), 0, 'un fallo de lectura del comprobante no es un rechazo del comando');
  assert.equal(await pending.count(), 0, 'el resultado no es incierto: el POST confirmó');
  assert.ok(JSON.stringify(await guardado(page)).includes(key), 'la referencia del surtido confirmado se conserva');
  await confirmed.locator('[data-kind="confirmado"][data-reading="no"]').waitFor();
  await confirmed.getByText(/Motivo de la lectura fallida/).waitFor();
  assert.ok(JSON.stringify(await guardado(page)).includes(key), 'un fallo de lectura no borra la referencia confirmada');
  return confirmed;
}

let b01;
test('B01 Almacén abre la orden desde Surtido y consumo, consulta reservas y lotes (E, C, L), surte un parcial y ve su comprobante; la entrega queda en custodia', async () => {
  const s = await material('10');
  const l1 = await lote(s, '25');
  const o = await orden('B01', 2);   // dos trabajos: la orden sigue con reservas abiertas para B08
  assert.deepEqual(o.rs.map(r => [r.position, r.status, r.unit]), [[1, 'reservada', 'g'], [2, 'reservada', 'g']]);
  const alm = await login('almacen');
  const page = alm.page;
  await abrirSurtido(page, o.folio);
  const region = panel(page);
  const row = filaReserva(page);
  await row.getByText('10.0000 g').first().waitFor();
  assert.match(await row.innerText(), /Reservada/);
  await elegir(page, 1, s.code);
  const lots = page.getByRole('region', {name: `Lotes de ${s.code}`, exact: true});
  assert.equal(await lots.locator('[data-field="usable"]').innerText(), '25.0000 g');
  assert.equal(await lots.locator('[data-field="committed"]').innerText(), '20.0000 g');
  assert.equal(await lots.locator('[data-field="free"]').innerText(), '5.0000 g');
  assert.equal(await lots.locator('[data-field="free"]').count(), 1, 'L aparece una sola vez por material');
  await cantidad(page, l1.code, 1).fill('2.5');
  await revisar(page);
  assert.match(await page.getByRole('region', {name: 'Resumen del surtido'}).innerText(), new RegExp(`lote ${l1.code}: 2\\.5 g`));
  assert.equal((await movimientos(o.orderId)).length, 0, 'nada se escribe antes de confirmar');
  await page.getByRole('button', {name: 'Confirmar surtido', exact: true}).click();
  const receipt = page.getByRole('region', {name: 'Comprobante de surtido', exact: true});
  await receipt.waitFor();
  const text = await receipt.innerText();
  assert.match(text, new RegExp(l1.code));
  assert.match(text, /2\.5000 g/);
  assert.ok(text.includes(ALMACEN.nombre), text);
  assert.match(text, /acumulado tras el surtido 2\.5000 de 10\.0000; estado Reservada/);
  // El comprobante y el aviso de éxito (tras refrescar las reservas por red) son transiciones distintas: se espera la segunda.
  await region.locator('[data-kind="exito"]').waitFor({timeout: 10000});
  assert.equal(await region.locator('[data-kind="exito"]').count(), 1);
  const m = await movimientos(o.orderId);
  assert.deepEqual(m.map(x => [x.lot_id, x.q, x.actor_id, x.work_id]), [[l1.id, '2.5000', ALMACEN.id, o.rs[0].work_id]]);
  assert.deepEqual(await reserva(o.rs[0].id), {fulfilled: '2.5000', status: 'reservada'});
  assert.deepEqual(await reserva(o.rs[1].id), {fulfilled: '0.0000', status: 'reservada'});
  assert.equal(await existencia(l1.id), '22.5000');
  assert.equal(await custodiaCuadra(o.orderId), 1);
  assert.match(text, new RegExp(m[0].id));
  assert.match(await filaReserva(page).innerText(), /2\.5000 g[\s\S]*7\.5000 g/, 'tras el éxito las reservas se refrescan');
  // erp: la lista de Surtido y consumo muestra la entrega como «a custodia», con su orden.
  await page.keyboard.press('Escape');
  const fila = page.getByTestId('inv-sc-fila').filter({hasText: l1.code}).first();
  await fila.waitFor();
  const filaTexto = await fila.innerText();
  assert.match(filaTexto, /a custodia/i);
  assert.ok(filaTexto.includes(o.folio), filaTexto);
  b01 = {order: o, lot: l1, sku: s, operation: m[0].operation_id};
  assert.deepEqual(alm.errores, []);
});

test('B02 una reserva se surte desde dos lotes y el resumen muestra cantidades y totales correctos', async () => {
  const s = await material('10');
  const a = await lote(s, '6', '2098-01-01'), b = await lote(s, '20', '2099-12-31');
  const o = await orden('B02');
  const alm = await login('almacen');
  const page = alm.page;
  await abrirSurtido(page, o.folio);
  await elegir(page, 1, s.code);
  await cantidad(page, a.code, 1).fill('3');
  await cantidad(page, b.code, 1).fill('4.5');
  await revisar(page);
  const summary = await page.getByRole('region', {name: 'Resumen del surtido'}).innerText();
  assert.match(summary, new RegExp(`lote ${a.code}: 3 g`));
  assert.match(summary, new RegExp(`lote ${b.code}: 4\\.5 g`));
  assert.match(summary, new RegExp(`Total trabajo 1 · ${s.code}: 7\\.5000 g de 10\\.0000 pendientes`));
  assert.match(summary, new RegExp(`Total ${s.code}: 7\\.5000 g`));
  await page.getByRole('button', {name: 'Confirmar surtido', exact: true}).click();
  await page.getByRole('region', {name: 'Comprobante de surtido', exact: true}).waitFor();
  assert.deepEqual((await movimientos(o.orderId)).map(x => [x.lot_id, x.q]).sort(), [[a.id, '3.0000'], [b.id, '4.5000']].sort());
  assert.deepEqual(await reserva(o.rs[0].id), {fulfilled: '7.5000', status: 'reservada'});
  assert.equal(await existencia(a.id), '3.0000');
  assert.equal(await existencia(b.id), '15.5000');
  assert.equal(await custodiaCuadra(o.orderId), 2, 'una custodia por lote entregado');
  assert.deepEqual(alm.errores, []);
});

test('B03 sin inventario.surtir (Técnico) la pantalla no ofrece surtir y la API rechaza el acceso directo sin efectos', async () => {
  const s = await material('10');
  const l1 = await lote(s, '25');
  const o = await orden('B03');
  const tec = await login('tecnico');
  const page = tec.page;
  await page.getByRole('button', {name: 'Inventarios'}).first().click();
  await page.getByTestId('inv-tab-surtido').click();
  await page.getByTestId('inv-consumo-abrir').waitFor();   // la barra de Surtido y consumo ya cargó (el técnico consume)
  assert.equal(await page.getByTestId('inv-surtir-abrir').count(), 0, 'sin permiso de surtido no aparece «Surtir reservas»');
  for (const url of [`/inventario/ordenes/${o.orderId}/reservas`, `/inventario/ordenes/${o.orderId}/lotes?sku_id=${s.skuId}&warehouse_id=${PRINCIPAL}`,
    `/inventario/ordenes/${o.orderId}/surtidos`]) {
    const r = await lectura(page, url);
    assert.deepEqual([r.status, r.body?.code], [403, 'NO_AUTORIZADO'], url);
  }
  const post = await comando(page, '/inventario/surtidos', {contract_version: '1', order_id: o.orderId, warehouse_id: PRINCIPAL,
    lines: [{reservation_id: o.rs[0].id, lot_id: l1.id, quantity: '1'}]});
  assert.deepEqual([post.status, post.body?.code], [403, 'NO_AUTORIZADO']);
  assert.equal((await movimientos(o.orderId)).length, 0);
  assert.equal(await existencia(l1.id), '25.0000');
  assert.equal(await custodiaCuadra(o.orderId), 0);
  assert.deepEqual(tec.errores, []);
});

test('B04 tras mostrar disponibilidad otra operación consume la existencia libre: la confirmación se rechaza sin movimientos y conserva lo capturado', async () => {
  const s = await material('10');
  const l1 = await lote(s, '10');
  await orden('B04 protegida');                                 // reservada: C=10
  const b = await orden('B04 b'), c = await orden('B04 c');     // ambas faltantes (E−C=0)
  assert.deepEqual([b.rs[0].status, c.rs[0].status], ['faltante', 'faltante']);
  const l2 = await lote(s, '4');                                // E=14, C=10, L=4
  const alm = await login('almacen');
  const page = alm.page;
  await abrirSurtido(page, b.folio);
  await elegir(page, 1, s.code);
  const lots = page.getByRole('region', {name: `Lotes de ${s.code}`, exact: true});
  assert.equal(await lots.locator('[data-field="free"]').innerText(), '4.0000 g');
  await cantidad(page, l2.code, 1).fill('3');
  await revisar(page);
  // Otra operación real (Almacén, otra sesión) consume 3 de las 4 libres para la otra faltante.
  const rival = await comando(F.alm.page, '/inventario/surtidos', {contract_version: '1', order_id: c.orderId, warehouse_id: PRINCIPAL,
    lines: [{reservation_id: c.rs[0].id, lot_id: l1.id, quantity: '3'}]});
  assert.equal(rival.status, 201, JSON.stringify(rival.body));
  await page.getByRole('button', {name: 'Confirmar surtido', exact: true}).click();
  const alert = panel(page).locator('[data-kind="rechazo"]');
  await alert.waitFor();
  assert.equal(await alert.getAttribute('data-code'), 'COBERTURA_INSUFICIENTE');
  assert.match(await alert.innerText(), /Lo capturado se conserva/);
  assert.equal(await lots.locator('[data-field="free"]').innerText(), '1.0000 g', 'datos refrescados');
  assert.equal(await cantidad(page, l2.code, 1).inputValue(), '3', 'captura intacta');
  assert.equal(await page.getByRole('region', {name: 'Comprobante de surtido'}).count(), 0);
  assert.equal((await movimientos(b.orderId)).length, 0);
  assert.deepEqual(await reserva(b.rs[0].id), {fulfilled: '0.0000', status: 'faltante'});
  assert.equal(await existencia(l2.id), '4.0000');
  assert.equal(await custodiaCuadra(b.orderId), 0, 'el rechazo no deja custodia');
  assert.equal(await custodiaCuadra(c.orderId), 1, 'la operación rival sí entregó a su custodia');
  assert.deepEqual(alm.errores, []);
});

test('B05 doble clic o envío repetido con la misma clave no duplica el surtido ni la custodia', async () => {
  const s = await material('10');
  const l1 = await lote(s, '25');
  const o = await orden('B05');
  const alm = await login('almacen');
  const page = alm.page;
  await abrirSurtido(page, o.folio);
  await elegir(page, 1, s.code);
  await cantidad(page, l1.code, 1).fill('2');
  await revisar(page);
  const posts = [];
  const listener = r => {if (esPost(r)) posts.push(r.headers()['idempotency-key']);};
  page.on('request', listener);
  try {
    await page.getByRole('button', {name: 'Confirmar surtido', exact: true}).dblclick();
    await page.getByRole('region', {name: 'Comprobante de surtido', exact: true}).waitFor();
  } finally {page.off('request', listener);}
  assert.equal(new Set(posts).size, 1, 'una sola clave de idempotencia');
  assert.deepEqual((await movimientos(o.orderId)).map(x => x.q), ['2.0000']);
  assert.deepEqual(await reserva(o.rs[0].id), {fulfilled: '2.0000', status: 'reservada'});
  assert.equal(await existencia(l1.id), '23.0000');
  // Envío repetido con la misma clave y el mismo contenido: mismo resultado, sin efecto nuevo.
  const replay = await comando(page, '/inventario/surtidos', {contract_version: '1', order_id: o.orderId, warehouse_id: PRINCIPAL,
    lines: [{reservation_id: o.rs[0].id, lot_id: l1.id, quantity: '2'}]}, {key: posts[0]});
  assert.equal(replay.status, 201, JSON.stringify(replay.body));
  assert.equal(replay.body.operation_id, posts[0]);
  assert.equal((await movimientos(o.orderId)).length, 1);
  assert.equal(await custodiaCuadra(o.orderId), 1);
  assert.deepEqual(alm.errores, []);
});

test('B06 se pierde la respuesta después del COMMIT: la intención se conserva y el reintento con la misma clave recupera el resultado sin duplicar', async () => {
  const s = await material('10');
  const l1 = await lote(s, '25');
  const o = await orden('B06');
  const alm = await login('almacen');
  const page = alm.page;
  await abrirSurtido(page, o.folio);
  await elegir(page, 1, s.code);
  await cantidad(page, l1.code, 1).fill('4');
  await revisar(page);
  const sent = [];
  let dropped = false;
  const handler = async route => {
    const request = route.request();
    if (request.method() !== 'POST') return route.continue();
    sent.push({key: request.headers()['idempotency-key'], body: request.postData()});
    if (dropped) return route.continue();
    dropped = true;
    const response = await route.fetch();          // el backend real procesa y confirma
    assert.equal(response.status(), 201);
    await route.abort('failed');                  // el navegador nunca recibe la respuesta
  };
  await page.route(POST_URL, handler);
  try {
    await page.getByRole('button', {name: 'Confirmar surtido', exact: true}).click();
    const pending = page.getByRole('region', {name: 'Surtido pendiente de confirmar', exact: true});
    await pending.waitFor();
    assert.match(await panel(page).locator('[data-kind="conexion"]').innerText(), /No se confirmó la respuesta/);
    assert.equal(await page.getByRole('region', {name: 'Comprobante de surtido'}).count(), 0, 'sin éxito sin confirmación del servidor');
    assert.deepEqual((await movimientos(o.orderId)).map(x => x.q), ['4.0000'], 'el COMMIT sí ocurrió');
    assert.equal(await custodiaCuadra(o.orderId), 1, 'y la entrega ya está en custodia');
    assert.equal(await page.getByRole('checkbox', {name: `Surtir trabajo 1 · ${s.code}`, exact: true}).isDisabled(), true, 'mientras es incierto no se captura otra intención');
    assert.equal(await page.getByRole('button', {name: 'Revisar resumen'}).count(), 0);
    assert.match(await pending.innerText(), new RegExp(sent[0].key));
    const stored = Object.values(await guardado(page)).join('');
    assert.match(stored, new RegExp(sent[0].key));
    assert.ok(!/quantity|lot_id|csrf/.test(stored), stored);
    await page.getByRole('button', {name: 'Reintentar el mismo envío', exact: true}).click();
    const receipt = page.getByRole('region', {name: 'Comprobante de surtido', exact: true});
    await receipt.waitFor();
    assert.match(await receipt.innerText(), /4\.0000 g/);
    assert.match(await receipt.innerText(), new RegExp(sent[0].key));
  } finally {await page.unroute(POST_URL, handler);}
  assert.equal(new Set(sent.map(x => x.key)).size, 1, 'nunca se generó otra clave');
  assert.equal(new Set(sent.map(x => x.body)).size, 1, 'el contenido reenviado es idéntico');
  // Reenvío explícito de la misma clave y el mismo contenido exactos capturados del navegador.
  const replay = await comando(page, '/inventario/surtidos', null, {key: sent[0].key, raw: sent[0].body});
  assert.equal(replay.status, 201, JSON.stringify(replay.body));
  assert.equal(replay.body.operation_id, sent[0].key);
  assert.deepEqual((await movimientos(o.orderId)).map(x => x.q), ['4.0000']);
  assert.deepEqual(await reserva(o.rs[0].id), {fulfilled: '4.0000', status: 'reservada'});
  assert.equal(await existencia(l1.id), '21.0000');
  assert.equal(await custodiaCuadra(o.orderId), 1);
  assert.deepEqual(await guardado(page), {}, 'referencia liberada tras resolver');
  assert.deepEqual(alm.errores, []);
});

test('B07 un lote vencido o retenido no puede seleccionarse; una petición manipulada la rechaza el backend', async () => {
  const s = await material('10');
  // Carga inicial (comando real; la única entrada que admite un lote ya vencido: queda caducado, no elegible) y una retención.
  const [bueno, viejo, retenido] = ['OK', 'VENC', 'RET'].map(x => `L-${tag}-${x}-${nMaterial}`);
  const csv = ['articulo,almacen,lote,caducidad,cantidad,costo_unitario', `${s.code},ALMACEN-PRINCIPAL,${bueno},2099-12-31,25,`,
    `${s.code},ALMACEN-PRINCIPAL,${viejo},2020-01-01,9,`, `${s.code},ALMACEN-PRINCIPAL,${retenido},2099-06-30,9,`].join('\n');
  const carga = await comando(F.alm.page, '/inventario/carga-inicial', {csv, reference: `E2E surtido ${tag} lotes no elegibles`, file_name: null});
  assert.equal(carga.status, 201, JSON.stringify(carga.body));
  const ids = Object.fromEntries((await q('SELECT code,id FROM stock_lots WHERE sku_id=$1', [s.skuId])).map(r => [r.code, r.id]));
  const ret = await comando(F.alm.page, '/inventario/retenciones', {lot_id: ids[retenido], warehouse_id: PRINCIPAL, kind: 'bloqueo',
    reason: `Lote bloqueado para la prueba de surtido (e2e ${tag})`});
  assert.equal(ret.status, 201, JSON.stringify(ret.body));
  const o = await orden('B07');
  assert.equal(o.rs[0].status, 'reservada', 'E cuenta solo el lote elegible (25)');
  const alm = await login('almacen');
  const page = alm.page;
  await abrirSurtido(page, o.folio);
  // erp: la hoja avisa los lotes retenidos de los artículos de la orden.
  const aviso = page.getByTestId('inv-surtir-retenidos');
  await aviso.waitFor();
  assert.ok((await aviso.innerText()).includes(retenido));
  await elegir(page, 1, s.code);
  const lots = page.getByRole('region', {name: `Lotes de ${s.code}`, exact: true});
  assert.equal(await cantidad(page, viejo, 1).isDisabled(), true);
  assert.equal(await cantidad(page, retenido, 1).isDisabled(), true);
  assert.equal(await cantidad(page, bueno, 1).isDisabled(), false);
  const texto = await lots.innerText();
  assert.match(texto, /No elegible: vencido el 2020-01-01/);
  assert.match(texto, /No elegible: retenido \(cuarentena, bloqueo o recall\)/);
  assert.equal(await lots.locator('[data-field="usable"]').innerText(), '25.0000 g', 'los lotes no elegibles no cuentan en E');
  for (const code of [viejo, retenido]) {
    const r = await comando(page, '/inventario/surtidos', {contract_version: '1', order_id: o.orderId, warehouse_id: PRINCIPAL,
      lines: [{reservation_id: o.rs[0].id, lot_id: ids[code], quantity: '1'}]});
    assert.deepEqual([r.status, r.body?.code], [409, 'LOTE_NO_ELEGIBLE'], code);
    assert.equal(await existencia(ids[code]), '9.0000');
  }
  assert.equal((await movimientos(o.orderId)).length, 0);
  assert.equal(await custodiaCuadra(o.orderId), 0);
  assert.deepEqual(alm.errores, []);
});

test('B08 el comprobante se consulta de nuevo y conserva su contenido histórico tras un surtido posterior', async () => {
  assert.ok(b01, 'requiere B01');
  const {order: o, lot: l1, operation, sku} = b01;
  const first = await lectura(F.alm.page, `/inventario/surtidos/${operation}`);
  assert.equal(first.status, 200, JSON.stringify(first.body));
  // Surtido posterior real sobre la misma reserva: la completa.
  const later = await comando(F.alm.page, '/inventario/surtidos', {contract_version: '1', order_id: o.orderId, warehouse_id: PRINCIPAL,
    lines: [{reservation_id: o.rs[0].id, lot_id: l1.id, quantity: '7.5'}]});
  assert.equal(later.status, 201, JSON.stringify(later.body));
  assert.deepEqual(await reserva(o.rs[0].id), {fulfilled: '10.0000', status: 'surtida'});
  assert.deepEqual((await lectura(F.alm.page, `/inventario/surtidos/${operation}`)).body, first.body);
  assert.equal(await custodiaCuadra(o.orderId), 2);
  const alm = await login('almacen');
  const page = alm.page;
  await abrirSurtido(page, o.folio);   // el trabajo 2 sigue con su reserva abierta
  const history = page.getByRole('region', {name: 'Comprobantes de la orden', exact: true});
  await history.waitFor();
  assert.equal(await history.getByRole('listitem').count(), 2);
  await page.getByRole('button', {name: 'Ver comprobante 2', exact: true}).click();   // el más antiguo
  const receipt = page.getByRole('region', {name: 'Comprobante de surtido', exact: true});
  await receipt.waitFor();
  const text = await receipt.innerText();
  assert.match(text, new RegExp(operation));
  assert.match(text, /2\.5000 g/);
  assert.match(text, /acumulado tras el surtido 2\.5000 de 10\.0000; estado Reservada/);
  assert.ok(!/7\.5000/.test(text));
  assert.equal(await page.getByRole('checkbox', {name: `Surtir trabajo 1 · ${sku.code}`, exact: true}).isDisabled(), true, 'la reserva surtida no se selecciona');
  assert.equal(await page.getByRole('checkbox', {name: `Surtir trabajo 2 · ${sku.code}`, exact: true}).isDisabled(), false);
  assert.deepEqual(alm.errores, []);
});

test('B06b un surtido que COMPLETA la reserva y pierde la respuesta: su orden sale del selector, pero la hoja avisa y la referencia se resuelve', async () => {
  const s = await material('10');
  const l1 = await lote(s, '25');
  const o = await orden('B06b');
  const alm = await login('almacen');
  const page = alm.page;
  await abrirSurtido(page, o.folio);
  await elegir(page, 1, s.code);
  await cantidad(page, l1.code, 1).fill('10');
  await revisar(page);
  let key = null;
  const handler = async route => {
    if (route.request().method() !== 'POST') return route.continue();
    key = route.request().headers()['idempotency-key'];
    const response = await route.fetch();          // el backend real procesa y confirma
    assert.equal(response.status(), 201);
    await route.abort('failed');                  // el navegador nunca recibe la respuesta
  };
  await page.route(POST_URL, handler);
  try {
    await page.getByRole('button', {name: 'Confirmar surtido', exact: true}).click();
    await page.getByRole('region', {name: 'Surtido pendiente de confirmar', exact: true}).waitFor();
  } finally {await page.unroute(POST_URL, handler);}
  assert.deepEqual(await reserva(o.rs[0].id), {fulfilled: '10.0000', status: 'surtida'}, 'la reserva quedó completa');
  // Tras recargar, la orden ya no tiene reservas abiertas y no aparece en el selector; la hoja avisa de la referencia pendiente.
  await page.reload();
  await page.waitForSelector('[data-testid="aviso-entorno"]', {timeout: 30000});
  await page.getByRole('button', {name: 'Inventarios'}).first().click();
  await page.getByTestId('inv-tab-surtido').click();
  await page.getByTestId('inv-surtir-abrir').click();
  const aviso = page.getByTestId('inv-surtir-pendientes');
  await aviso.waitFor();
  const selector = page.getByTestId('inv-surtir-orden');
  if (await selector.count()) {
    await selector.click();
    assert.equal(await page.getByRole('option', {name: new RegExp(`^${o.folio} · `)}).count(), 0, 'la orden completa no está entre las de reservas abiertas');
    await page.keyboard.press('Escape');
  }
  await aviso.getByTestId('inv-surtir-pendiente-revisar').click();
  await page.getByRole('region', {name: 'Surtido pendiente de confirmar', exact: true}).waitFor();
  await page.getByRole('button', {name: 'Consultar resultado', exact: true}).click();
  const receipt = page.getByRole('region', {name: 'Comprobante de surtido', exact: true});
  await receipt.waitFor();
  assert.match(await receipt.innerText(), new RegExp(key));
  assert.deepEqual((await movimientos(o.orderId)).map(x => x.q), ['10.0000'], 'un solo surtido');
  assert.equal(await custodiaCuadra(o.orderId), 1);
  assert.deepEqual(await guardado(page), {}, 'referencia liberada tras resolver');
  assert.deepEqual(alm.errores, []);
});

test('H1 una intención incierta no se libera por tiempo, sobrevive a la recarga y a otra orden, y se resuelve al entregar la petición original', async () => {
  const s = await material('10');
  const l1 = await lote(s, '40');
  const o1 = await orden('H1 a'), o2 = await orden('H1 b');
  const alm = await login('almacen');   // contexto propio: el reloj simulado se instala en todo el contexto
  const page = alm.page;
  await abrirSurtido(page, o1.folio);
  await elegir(page, 1, s.code);
  await cantidad(page, l1.code, 1).fill('4');
  await revisar(page);
  // H1a: la petición original se retiene antes de llegar al backend.
  const held = [];
  const hold = async route => {const r = route.request(); if (r.method() !== 'POST') return route.continue();
    held.push({key: r.headers()['idempotency-key'], body: r.postData()}); await route.abort('failed');};
  await page.route(POST_URL, hold);
  try {
    await page.getByRole('button', {name: 'Confirmar surtido', exact: true}).click();
    await page.getByRole('region', {name: 'Surtido pendiente de confirmar', exact: true}).waitFor();
  } finally {await page.unroute(POST_URL, hold);}
  assert.equal(held.length, 1);
  assert.match(held[0].key, /^[0-9a-f-]{36}$/);
  assert.equal((await movimientos(o1.orderId)).length, 0, 'la petición retenida no llegó al backend');
  const before = await guardado(page);
  assert.equal(Object.keys(before).length, 1);
  assert.ok(Object.values(before)[0].includes(held[0].key));
  assert.ok(!/quantity|lot_id|csrf|innovatech_session/.test(JSON.stringify(before)), 'sin payload ni credenciales en el navegador');
  // H1b: recargar pierde el cuerpo en memoria y conserva la referencia.
  await abrirSurtido(page, o1.folio);
  const pending = page.getByRole('region', {name: 'Surtido pendiente de confirmar', exact: true});
  await pending.waitFor();
  assert.match(await pending.innerText(), new RegExp(held[0].key));
  assert.equal(await page.getByRole('button', {name: 'Reintentar el mismo envío'}).count(), 0, 'sin cuerpo no se reenvía ni se reconstruye');
  // H1c: el servidor no conoce la operación.
  await page.getByRole('button', {name: 'Consultar resultado', exact: true}).click();
  await panel(page).locator('[data-kind="incierto"]').waitFor();
  const direct = await lectura(page, `/inventario/surtidos/${held[0].key}`);
  assert.deepEqual([direct.status, direct.body?.status], [202, 'unknown']);
  // H1d: la referencia pasa a tener más de 10 minutos (fecha de la referencia y reloj del navegador; no el del sistema).
  await page.evaluate(p => {for (const [k, v] of Object.entries(localStorage)) if (k.startsWith(p)) {const ref = JSON.parse(v);
    ref.created_at = new Date(Date.now() - 10 * 60 * 1000).toISOString(); localStorage.setItem(k, JSON.stringify(ref));}}, CLAVE_LOCAL);
  await page.clock.install({time: new Date(Date.now() + 10 * 60 * 1000)});
  await abrirSurtido(page, o1.folio);
  await pending.waitFor();
  await page.getByRole('button', {name: 'Consultar resultado', exact: true}).click();
  await panel(page).locator('[data-kind="incierto"]').waitFor();
  // H1e: ni liberación por tiempo ni nueva intención para esta orden.
  assert.equal(await panel(page).getByRole('button', {name: /Liberar/}).count(), 0, 'no existe liberación por tiempo');
  assert.ok(!/ya no existe una solicitud en curso|Referencia liberada/.test(await panel(page).innerText()));
  assert.equal(await page.getByRole('checkbox', {name: `Surtir trabajo 1 · ${s.code}`, exact: true}).isDisabled(), true);
  assert.equal(await page.getByRole('button', {name: 'Revisar resumen'}).count(), 0);
  assert.match(await pending.innerText(), new RegExp(held[0].key));
  // Otra orden en la misma hoja: se surte por completo y no destruye la referencia pendiente de la primera.
  await elegirOrden(page, o2.folio);
  await filaReserva(page).waitFor();
  assert.equal(await page.getByRole('region', {name: 'Surtido pendiente de confirmar'}).count(), 0, 'la otra orden no hereda la intención incierta');
  await elegir(page, 1, s.code);
  await cantidad(page, l1.code, 1).fill('1');
  await revisar(page);
  await page.getByRole('button', {name: 'Confirmar surtido', exact: true}).click();
  await page.getByRole('region', {name: 'Comprobante de surtido', exact: true}).waitFor();
  assert.deepEqual((await movimientos(o2.orderId)).map(m => m.q), ['1.0000']);
  const after = await guardado(page);
  assert.equal(Object.keys(after).length, 1, 'solo queda la referencia de la primera orden');
  assert.ok(Object.values(after)[0].includes(held[0].key) && Object.values(after)[0].includes(o1.orderId));
  await elegirOrden(page, o1.folio);
  await pending.waitFor();
  assert.match(await pending.innerText(), new RegExp(held[0].key));
  // H1f: la petición original retenida llega ahora al backend real, con su clave y su cuerpo exactos y la misma sesión.
  const delivered = await comando(page, '/inventario/surtidos', null, {key: held[0].key, raw: held[0].body});
  assert.equal(delivered.status, 201, JSON.stringify(delivered.body));
  assert.equal(delivered.body.operation_id, held[0].key);
  // H1g: la pantalla recupera el resultado.
  await page.getByRole('button', {name: 'Consultar resultado', exact: true}).click();
  const receipt = page.getByRole('region', {name: 'Comprobante de surtido', exact: true});
  await receipt.waitFor();
  assert.match(await receipt.innerText(), new RegExp(held[0].key));
  assert.match(await receipt.innerText(), /4\.0000 g/);
  assert.equal(await page.getByRole('region', {name: 'Surtido pendiente de confirmar'}).count(), 0);
  assert.deepEqual(await guardado(page), {}, 'referencia cerrada solo tras el resultado definitivo');
  // H1h: un único surtido con esa clave, actor y cantidades exactas; su custodia.
  const m = await movimientos(o1.orderId);
  assert.deepEqual(m.map(x => [x.operation_id, x.actor_id, x.lot_id, x.q]), [[held[0].key, ALMACEN.id, l1.id, '4.0000']]);
  assert.deepEqual(await reserva(o1.rs[0].id), {fulfilled: '4.0000', status: 'reservada'});
  assert.equal(await existencia(l1.id), '35.0000');
  assert.deepEqual((await eventos(o1.orderId)).map(e => e.operation_id), [held[0].key]);
  assert.equal(await custodiaCuadra(o1.orderId), 1);
  assert.equal(await custodiaCuadra(o2.orderId), 1);
  assert.deepEqual(alm.errores, []);
});

test('H2 pérdida de conexión al leer el comprobante: el surtido queda confirmado, no se reenvía y el comprobante se recupera después', async () => {
  const s = await material('10');
  const l1 = await lote(s, '40');
  const o = await orden('H2 red');
  const alm = await login('almacen');
  const page = alm.page;
  await abrirSurtido(page, o.folio);
  await elegir(page, 1, s.code);
  await cantidad(page, l1.code, 1).fill('5');
  await revisar(page);
  const posts = [];
  const onRequest = r => {if (esPost(r)) posts.push(r.headers()['idempotency-key']);};
  page.on('request', onRequest);
  let failing = true, broken = 0;
  const breakReads = async route => {if (failing && route.request().method() === 'GET') {broken++; return route.abort('failed');} return route.continue();};
  const readFailed = async (n, confirmed) => {
    await esperar(async () => broken >= n, `la lectura fallida ${n}`, 10000);
    await confirmed.locator('[data-kind="confirmado"][data-reading="no"]').waitFor();
    await confirmed.getByText(/Motivo de la lectura fallida/).waitFor();
  };
  await page.route('**/api/v1/inventario/surtidos/*', breakReads);
  await page.route('**/api/v1/inventario/comprobantes/*', breakReads);
  try {
    await page.getByRole('button', {name: 'Confirmar surtido', exact: true}).click();   // el POST confirma de verdad
    const confirmed = await confirmadoSinLeer(page, posts[0]);
    assert.match(await confirmed.innerText(), /comprobante no disponible/i);
    assert.match(await confirmed.innerText(), new RegExp(posts[0]));
    assert.equal(await page.getByRole('button', {name: 'Reintentar el mismo envío'}).count(), 0);
    const kept = JSON.stringify(await guardado(page));
    assert.ok(kept.includes(posts[0]), 'referencia conservada');
    assert.ok(!/quantity|lot_id|csrf/.test(kept));
    assert.deepEqual((await movimientos(o.orderId)).map(m => [m.operation_id, m.q]), [[posts[0], '5.0000']]);
    assert.equal(await custodiaCuadra(o.orderId), 1);
    // Las reservas sí se pudieron leer: la tabla refleja el surtido aplicado aunque falte el comprobante.
    await filaReserva(page).getByText('5.0000 g', {exact: true}).first().waitFor();
    assert.match(await filaReserva(page).innerText(), /5\.0000 g[\s\S]*5\.0000 g/);
    assert.equal(await confirmed.locator('[data-field="stale"]').count(), 0);
    // Reintentar la lectura mientras sigue fallando no cambia nada ni reenvía.
    assert.equal(broken, 1);
    await page.getByRole('button', {name: 'Reintentar lectura del comprobante', exact: true}).click();
    await readFailed(2, confirmed);
    assert.ok(JSON.stringify(await guardado(page)).includes(posts[0]));
    // La recarga conserva la confirmación; la lectura automática al abrir también falla y no la pierde.
    await abrirSurtido(page, o.folio);
    await confirmed.waitFor();
    await readFailed(3, confirmed);
    assert.ok(JSON.stringify(await guardado(page)).includes(posts[0]));
    failing = false;
    await page.getByRole('button', {name: 'Reintentar lectura del comprobante', exact: true}).click();
    const receipt = page.getByRole('region', {name: 'Comprobante de surtido', exact: true});
    await receipt.waitFor();
    assert.match(await receipt.innerText(), new RegExp(posts[0]));
    assert.match(await receipt.innerText(), /5\.0000 g/);
    assert.deepEqual(await guardado(page), {});
  } finally {
    failing = false;
    page.off('request', onRequest);
    await page.unroute('**/api/v1/inventario/surtidos/*', breakReads);
    await page.unroute('**/api/v1/inventario/comprobantes/*', breakReads);
  }
  assert.equal(posts.length, 1, 'un solo POST');
  assert.deepEqual((await movimientos(o.orderId)).map(m => [m.operation_id, m.q]), [[posts[0], '5.0000']]);
  assert.deepEqual(await reserva(o.rs[0].id), {fulfilled: '5.0000', status: 'reservada'});
  assert.equal(await existencia(l1.id), '35.0000');
  assert.equal(await custodiaCuadra(o.orderId), 1);
  assert.deepEqual(alm.errores, []);
});

test('H2 403 real del backend al leer el comprobante (permiso retirado por el administrador): no libera la referencia ni se toma por rechazo del surtido', async () => {
  const s = await material('10');
  const l1 = await lote(s, '40');
  const o = await orden('H2 403');
  // El Técnico recibe el rol «Almacén» (y con él inventario.surtir) con el comando real del administrador; así se le puede
  // retirar el permiso sin quitarle su rol de Técnico.
  const [{id: rolAlmacen}] = await q("SELECT id FROM roles WHERE label='Almacén'");
  const asignar = async miembro => {
    const r = await comando(F.adm.page, `/configuracion/usuarios/${TECNICO.id}/roles`, {role_id: rolAlmacen, miembro});
    assert.equal(r.status, 200, JSON.stringify(r.body));
  };
  await asignar(true);
  try {
    const tec = await login('tecnico');
    const page = tec.page;
    await abrirSurtido(page, o.folio);
    await elegir(page, 1, s.code);
    await cantidad(page, l1.code, 1).fill('6');
    await revisar(page);
    const posts = [];
    const onRequest = r => {if (esPost(r)) posts.push(r.headers()['idempotency-key']);};
    page.on('request', onRequest);
    // Se retiene la PRIMERA lectura hasta retirar de verdad el permiso; luego sigue al backend real, que responde 403.
    const g = gate();
    let first = true;
    const statuses = [];
    const holdRead = async route => {if (route.request().method() === 'GET' && first) {first = false; await g.opened;} return route.continue();};
    const onResponse = r => {const p = new URL(r.url()).pathname;
      if (r.request().method() === 'GET' && (/\/inventario\/surtidos\/[0-9a-f-]{36}$/.test(p) || /\/inventario\/comprobantes\//.test(p))) statuses.push(r.status());};
    page.on('response', onResponse);
    await page.route('**/api/v1/inventario/surtidos/*', holdRead);
    await page.route('**/api/v1/inventario/comprobantes/*', holdRead);
    try {
      const posted = page.waitForResponse(r => esPost(r.request()));
      await page.getByRole('button', {name: 'Confirmar surtido', exact: true}).click();
      assert.equal((await posted).status(), 201, 'el surtido fue real');
      await asignar(false);                                                    // retiro real del permiso
      g.open();
      const confirmed = await confirmadoSinLeer(page, posts[0]);
      assert.deepEqual(statuses, [403], '403 emitido por el backend real');
      assert.match(await confirmed.innerText(), /comprobante no disponible/i);
      // AUD-123: el motivo se explica con texto y el código queda en data-code, no en el texto visible.
      const motivo = confirmed.locator('[data-code="NO_AUTORIZADO"]');
      assert.match(await motivo.innerText(), /^Motivo de la lectura fallida: El servidor no autoriza esta operación para su sesión\./);
      assert.doesNotMatch(await confirmed.innerText(), /NO_AUTORIZADO/);
      assert.deepEqual((await movimientos(o.orderId)).map(m => [m.operation_id, m.q, m.actor_id]), [[posts[0], '6.0000', TECNICO.id]]);
      // Sin el permiso tampoco se pueden leer las reservas: la pantalla advierte que la tabla es anterior.
      await confirmed.locator('[data-field="stale"]').waitFor();
      // Se restablece el permiso (comando real) y se recupera el comprobante sin reenviar.
      await asignar(true);
      await page.getByRole('button', {name: 'Reintentar lectura del comprobante', exact: true}).click();
      const receipt = page.getByRole('region', {name: 'Comprobante de surtido', exact: true});
      await receipt.waitFor();
      assert.deepEqual(statuses, [403, 200], 'primera lectura rechazada por el backend; la segunda, servida');
      await filaReserva(page).getByText('4.0000 g', {exact: true}).waitFor();
      assert.match(await filaReserva(page).innerText(), /6\.0000 g[\s\S]*4\.0000 g/);
      assert.match(await receipt.innerText(), new RegExp(posts[0]));
      assert.match(await receipt.innerText(), /6\.0000 g/);
      assert.ok((await receipt.innerText()).includes(TECNICO.nombre));
      assert.deepEqual(await guardado(page), {});
    } finally {
      g.open();
      page.off('request', onRequest);
      page.off('response', onResponse);
      await page.unroute('**/api/v1/inventario/surtidos/*', holdRead);
      await page.unroute('**/api/v1/inventario/comprobantes/*', holdRead);
    }
    assert.equal(posts.length, 1, 'un solo POST');
    assert.deepEqual((await movimientos(o.orderId)).map(m => [m.operation_id, m.q]), [[posts[0], '6.0000']]);
    assert.deepEqual(await reserva(o.rs[0].id), {fulfilled: '6.0000', status: 'reservada'});
    assert.equal(await custodiaCuadra(o.orderId), 1);
    assert.deepEqual(tec.errores, []);
  } finally {
    await asignar(false);   // deja al Técnico como lo sembró la base
  }
});

test('CIERRE cerrar en el servidor una intención incierta sin cuerpo impide el envío tardío y permite una nueva intención', async () => {
  const s = await material('10');
  const l1 = await lote(s, '20');
  const o = await orden('Cierre');
  const alm = await login('almacen');
  const page = alm.page;
  await abrirSurtido(page, o.folio);
  await elegir(page, 1, s.code);
  await cantidad(page, l1.code, 1).fill('3');
  await revisar(page);
  let held;
  const hold = async route => {held = {key: route.request().headers()['idempotency-key'], body: route.request().postData()}; await route.abort('failed');};
  await page.route(POST_URL, hold);
  try {
    await page.getByRole('button', {name: 'Confirmar surtido', exact: true}).click();
    await page.getByRole('region', {name: 'Surtido pendiente de confirmar', exact: true}).waitFor();
  } finally {await page.unroute(POST_URL, hold);}
  await abrirSurtido(page, o.folio);
  await page.getByRole('region', {name: 'Surtido pendiente de confirmar', exact: true}).waitFor();
  assert.equal(await page.getByRole('button', {name: 'Reintentar el mismo envío', exact: true}).count(), 0);
  await page.getByRole('button', {name: 'Resolver cerrando la clave', exact: true}).click();
  // Se pierde la respuesta del cierre DESPUÉS del COMMIT: no se borra la referencia.
  let closed;
  const lose = async route => {closed = await route.fetch(); await route.abort('failed');};
  await page.route('**/api/v1/inventario/surtidos/*/cerrar', lose);
  try {
    await page.getByRole('button', {name: 'Confirmar cierre en servidor', exact: true}).click();
    await page.getByText(/No se confirmó el cierre/).waitFor();
    assert.equal(closed.status(), 200);
    assert.equal((await closed.json()).status, 'closed');
    assert.ok(JSON.stringify(await guardado(page)).includes(held.key));
  } finally {await page.unroute('**/api/v1/inventario/surtidos/*/cerrar', lose);}
  await page.getByRole('button', {name: 'Consultar resultado', exact: true}).click();
  await page.getByText(/La clave quedó cerrada sin surtir/).waitFor();
  assert.deepEqual(await guardado(page), {});
  const late = await comando(page, '/inventario/surtidos', null, {key: held.key, raw: held.body});
  assert.deepEqual([late.status, late.body?.code], [409, 'OPERACION_CERRADA']);
  assert.equal((await movimientos(o.orderId)).length, 0);
  assert.equal(await custodiaCuadra(o.orderId), 0);
  // Nueva intención, con otra clave.
  await elegir(page, 1, s.code);
  await cantidad(page, l1.code, 1).fill('3');
  await revisar(page);
  await page.getByRole('button', {name: 'Confirmar surtido', exact: true}).click();
  await page.getByRole('region', {name: 'Comprobante de surtido', exact: true}).waitFor();
  const m = await movimientos(o.orderId);
  assert.equal(m.length, 1);
  assert.equal(m[0].q, '3.0000');
  assert.notEqual(m[0].operation_id, held.key);
  assert.equal(await custodiaCuadra(o.orderId), 1);
  assert.deepEqual(alm.errores, []);
});

test('OIDC real (Keycloak del arnés): sesión propia del almacenista, surtido con su identidad, sin permiso, callback inválido y cierre de sesión', async () => {
  const sesiones = async () => (await q('SELECT count(*)::int AS n FROM sessions WHERE user_id=$1 AND NOT revoked AND expires_at>now()', [ALMACEN.id]))[0].n;
  const antes = await sesiones();
  const alm = await login('almacen');
  const page = alm.page;
  const sesion = await lectura(page, '/session');
  assert.equal(sesion.status, 200);
  assert.equal(sesion.body.user_id, ALMACEN.id, 'la sesión la emitió el callback OIDC para el usuario vinculado');
  assert.equal(await sesiones(), antes + 1);
  const s = await material('10');
  const l1 = await lote(s, '20');
  const o = await orden('OIDC');
  await abrirSurtido(page, o.folio);
  await elegir(page, 1, s.code);
  await cantidad(page, l1.code, 1).fill('3');
  await revisar(page);
  await page.getByRole('button', {name: 'Confirmar surtido', exact: true}).click();
  await page.getByRole('region', {name: 'Comprobante de surtido', exact: true}).waitFor();
  const m = await movimientos(o.orderId);
  assert.deepEqual(m.map(x => [x.actor_id, x.q]), [[ALMACEN.id, '3.0000']]);
  assert.equal(await custodiaCuadra(o.orderId), 1);
  // Sin permiso (Técnico): 403 en la consulta de reservas.
  const tec = await login('tecnico');
  assert.equal((await lectura(tec.page, `/inventario/ordenes/${o.orderId}/reservas`)).status, 403);
  // Visitante sin sesión: el inicio redirige al proveedor, un callback inventado se rechaza y no hay sesión.
  const v = await browser.newContext();
  contextos.push(v);
  const inicio = await v.request.get(`${BASE}/auth/login`, {maxRedirects: 0});
  assert.equal(inicio.status(), 302);
  assert.equal(new URL(inicio.headers().location).port, OIDC_PORT);
  const callback = await v.request.get(`${BASE}/auth/callback?state=invalid&code=invalid`);
  assert.equal(callback.status(), 400);
  assert.equal((await callback.json()).code, 'OIDC_INVALIDO');
  assert.equal((await v.request.get(`${BASE}/api/v1/session`)).status(), 401);
  // Cierre de sesión: la misma cookie ya no autoriza nada.
  const salida = await page.evaluate(async () => {
    const s = await (await fetch('/api/v1/session')).json();
    return (await fetch('/auth/logout', {method: 'POST', headers: {'X-CSRF-Token': s.csrf_token}})).status;
  });
  assert.equal(salida, 204);
  assert.equal((await lectura(page, '/session')).status, 401);
  assert.equal((await lectura(page, `/inventario/ordenes/${o.orderId}/reservas`)).status, 401);
  assert.equal(await sesiones(), antes);
  assert.deepEqual([...alm.errores, ...tec.errores], []);
});
