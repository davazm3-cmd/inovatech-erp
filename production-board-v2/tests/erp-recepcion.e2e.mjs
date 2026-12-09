// Recepción de materiales en el perfil erp (apps/web/src/components/inventarios/RecepcionPanel.jsx, montada en
// Inventarios › Recepción; la antigua página suelta /inventario/recepcion se retiró el 2026-12-05 y lleva ahí). Reescribe para el perfil erp los escenarios de las pruebas de navegador
// heredadas (h021): tests/recepcion-browser.test.mjs (N01–N07), tests/recepcion-repair-browser.test.mjs (H1–H4 y P1–P5),
// tests/recepcion-catalogo-browser.test.mjs (D1-J) y tests/recepcion-oidc-browser.test.mjs (N05). Inicio de sesión real en
// Keycloak con los usuarios sintéticos del realm erp: almacen (recibe y lee), tecnico y calidad (solo leen), recepcion (sin
// permisos de inventario) y admin-lab (Configuración). Los permisos se dan y se quitan con el comando real de Configuración
// (asignarRol), nunca con INSERT. Los datos de prueba (artículos, lotes vencidos o sin fecha, movimientos con instante
// explícito) se crean como owner, igual que en las pruebas heredadas, porque ningún comando produce esos casos límite.
// Interceptaciones (solo transporte): se retiene o se pierde la respuesta REAL del servidor; el contenido siempre es real.
// Aserción nueva (R01): dentro del módulo Inventarios, confirmar una recepción vuelve a pedir /api/v1/inventario/resumen para la
// cabecera y para el resumen lateral, sin recargar la página, y sus cifras cambian.
// MODIFICA datos: solo contra una base de PRUEBA, con el arnés aislado:
//   env ERP_COMPOSE_PROJECT=inovatech-erp-dev ERP_DB_PORT=55442 ERP_OIDC_PORT=58092 node dev/erp/entorno-prueba.mjs --caso e2e_rec --web 3028 --api 3128 -- node --test --test-concurrency=1 tests/erp-recepcion.e2e.mjs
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
const db = new pg.Pool({host: '127.0.0.1', port: Number(env.ERP_DB_PORT || 55441), database: DB, user: 'innovatech_owner', password: 'innovatech_local_owner', max: 3});
const q = async (sql, params = []) => (await db.query(sql, params)).rows;
const USUARIOS = {
  'admin-lab': 'a0000000-0000-4000-8000-000000000001', tecnico: 'a0000000-0000-4000-8000-000000000003', calidad: 'a0000000-0000-4000-8000-000000000004',
  almacen: 'a0000000-0000-4000-8000-000000000005', recepcion: 'a0000000-0000-4000-8000-000000000009',
};
const ALMACEN_NOMBRE = 'Rosa Méndez · Almacén SINTÉTICA';
const POST = '**/api/v1/inventario/recepciones';
const esPost = r => r.method() === 'POST' && new URL(r.url()).pathname === '/api/v1/inventario/recepciones';
let browser, L, W;
before(async () => {
  browser = await chromium.launch();
  L = (await q('SELECT id FROM laboratory_context'))[0].id;
  W = (await q("SELECT id FROM warehouses WHERE code='ALMACEN-PRINCIPAL'"))[0].id;
});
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
  return {context, page, errores, id: USUARIOS[usuario]};
}
const lectura = (page, path) => page.evaluate(async path => {
  const r = await fetch(`/api/v1${path}`);
  return {status: r.status, body: await r.json().catch(() => null)};
}, path);
// Comando con la sesión del navegador (cookie, CSRF y Origin reales). `raw` reenvía un cuerpo exacto con una clave dada.
const enviar = (page, path, body, {key = null, raw = null} = {}) => page.evaluate(async ({path, body, key, raw}) => {
  const s = await (await fetch('/api/v1/session')).json();
  const r = await fetch(`/api/v1${path}`, {method: 'POST', headers: {'Content-Type': 'application/json', 'X-CSRF-Token': s.csrf_token,
    'Idempotency-Key': key || crypto.randomUUID()}, body: raw ?? JSON.stringify(body)});
  return {status: r.status, body: await r.json().catch(() => null)};
}, {path, body, key, raw});
async function hasta(condicion, mensaje, ms = 15000) {
  const fin = Date.now() + ms;
  while (Date.now() < fin) {
    if (await condicion()) return;
    await new Promise(r => setTimeout(r, 150));
  }
  assert.fail(`tiempo agotado: ${mensaje}`);
}

// ── Pantalla ──────────────────────────────────────────────────────────────────────────────────────────────────────────
const region = page => page.getByRole('region', {name: 'Recepción de materiales', exact: true});
// La dirección del módulo (Inventarios › Recepción) abre el panel sin pasar por la barra; la página suelta ya no existe.
const DIRECCION_RECEPCION = '/?modulo=inventarios&pestana=recepcion';
async function abrirPagina(page) {await page.goto(`${BASE}${DIRECCION_RECEPCION}`); await region(page).waitFor(); return region(page);}
async function abrirPestana(page) {
  await abrirModulo(page, 'Inventarios');
  await abrirVistaInventarios(page, 'recepcion');
  await region(page).waitFor();
  return region(page);
}
// B7 (2026-12-05): el material se elige con el buscador con sugerencias (SelectorBusqueda), no con botones «Elegir».
async function buscar(page, code) {
  const campo = page.getByRole('combobox', {name: 'Buscar material', exact: true});
  await campo.click();
  await campo.fill(code);
  await page.getByRole('listbox', {name: 'Buscar material'}).getByRole('option').filter({hasText: `${code} · `}).first().click();
}
async function elegirMaterial(page, warehouseId, code) {
  await page.getByLabel('Almacén de recepción', {exact: true}).selectOption(warehouseId);
  await buscar(page, code);
  await page.getByRole('region', {name: `Lotes de ${code}`, exact: true}).getByText(/Fecha del laboratorio/).waitFor();
}
async function loteNuevo(page, code, expires, quantity) {
  await page.getByRole('radio', {name: 'Lote nuevo', exact: true}).check();
  await page.getByLabel('Código del lote nuevo', {exact: true}).fill(code);
  if (expires) await page.getByLabel('Vencimiento del lote nuevo', {exact: true}).fill(expires);
  await page.getByLabel('Cantidad recibida', {exact: true}).fill(quantity);
  await page.getByRole('button', {name: 'Agregar línea', exact: true}).click();
}
async function loteExistente(page, code, quantity) {
  await page.getByRole('radio', {name: `Lote ${code}`, exact: true}).check();
  await page.getByLabel('Cantidad recibida', {exact: true}).fill(quantity);
  await page.getByRole('button', {name: 'Agregar línea', exact: true}).click();
}
async function revisar(page, reference) {
  await page.getByLabel('Referencia de la recepción', {exact: true}).fill(reference);
  await page.getByRole('button', {name: 'Revisar resumen', exact: true}).click();
  await page.getByRole('region', {name: 'Resumen de la recepción', exact: true}).waitFor();
}
const comprobante = page => page.getByRole('region', {name: 'Comprobante de recepción', exact: true});
const pendiente = page => page.getByRole('region', {name: 'Recepción pendiente de confirmar', exact: true});
const guardado = page => page.evaluate(() => Object.fromEntries(Object.entries(localStorage).filter(([k]) => k.includes(':recepcion:'))));
const sinSecretos = s => assert.ok(!/quantity|lot_id|new_lot|csrf|innovatech_session|reference/.test(JSON.stringify(s)), JSON.stringify(s));
const settle = loc => loc.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));

// ── Datos de prueba (owner) y consultas de verificación ──────────────────────────────────────────────────────────────
async function articulo(prefijo = 'SKU-E2E') {
  const id = randomUUID(), code = `${prefijo}-${id.slice(0, 8)}`;
  await q("INSERT INTO skus(laboratory_id,id,code,display_name,unit,synthetic) VALUES($1,$2,$3,'Material de prueba e2e recepción · SINTÉTICO','g',true)", [L, id, code]);
  return {id, code};
}
async function lote(skuId, expires = '2099-12-31', code = null) {
  const id = randomUUID(), c = code ?? `LOTE-E2E-${id.slice(0, 8)}`;
  await q('INSERT INTO stock_lots(laboratory_id,id,sku_id,code,expires_at) VALUES($1,$2,$3,$4,$5::date)', [L, id, skuId, c, expires]);
  return {id, code: c};
}
async function almacenNuevo() {
  const id = randomUUID(), code = `ALMACEN-E2E-${id.slice(0, 8)}`;
  await q("INSERT INTO warehouses(laboratory_id,id,code,display_name) VALUES($1,$2,$3,'Almacén de prueba e2e recepción')", [L, id, code]);
  return {id, code};
}
async function movimiento(skuId, lotId, at, actorId, wh = W, cantidad = '1') {
  const id = randomUUID();
  await q(`INSERT INTO stock_movements(laboratory_id,id,sku_id,lot_id,warehouse_id,movement_type,quantity,unit,actor_id,reason,created_at)
    VALUES($1,$2,$3,$4,$5,'recepcion',$6::numeric,'g',$7,'dato de prueba e2e recepción',$8::timestamptz)`, [L, id, skuId, lotId, wh, cantidad, actorId, at]);
  return id;
}
const idsMovimientos = async (where, args) => (await q(`SELECT id FROM stock_movements WHERE ${where} ORDER BY created_at DESC,id DESC`, args)).map(r => r.id);
const loteDe = async (skuId, code) => q('SELECT id,expires_at::text AS expires_at FROM stock_lots WHERE laboratory_id=$1 AND sku_id=$2 AND code=$3', [L, skuId, code]);
const existencia = async (lotId, wh = W) => (await q("SELECT coalesce((SELECT on_hand::text FROM stock_balances WHERE lot_id=$1 AND warehouse_id=$2),'none') AS v", [lotId, wh]))[0].v;
const movimientosDeLote = async lotId => (await q("SELECT quantity::text AS q FROM stock_movements WHERE laboratory_id=$1 AND lot_id=$2 ORDER BY created_at,id", [L, lotId])).map(r => r.q);
const movimientosDeRecepcion = async (actorId, key) => q(`SELECT lot_id,quantity::text AS q FROM stock_movements WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3
  AND movement_type='recepcion' ORDER BY lot_id`, [L, actorId, key]);
const recepcionesDe = async (actorId, key) => q('SELECT id,reference FROM stock_receptions WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3', [L, actorId, key]);
const ordenarPorLote = arr => [...arr].sort((a, b) => (a.lot_id < b.lot_id ? -1 : 1));

// Barrera de transporte: obtiene la respuesta REAL y la retiene hasta liberarla (o la aborta una vez); cuenta peticiones.
function compuerta(ms = 20000) {
  let abrir; const abierta = new Promise(r => {abrir = r;});
  const t = setTimeout(() => abrir('timeout'), ms);
  return {abierta, abrir: () => {clearTimeout(t); abrir('open');}};
}
const until = async (fn, what, ms = 10000) => {
  const t0 = Date.now();
  while (!fn()) {
    if (Date.now() - t0 > ms) throw new Error('timeout esperando ' + what);
    await new Promise(r => setTimeout(r, 20));
  }
};
async function barrera(page, pattern, match) {
  const state = {requests: [], held: [], delivered: 0, hold: true, abortNext: false};
  const handler = async route => {
    const u = new URL(route.request().url());
    if (!match(u)) return route.continue();
    state.requests.push({sku: u.searchParams.get('sku_id'), cursor: u.searchParams.get('cursor')});
    if (state.abortNext) {state.abortNext = false; await route.abort('failed'); state.delivered++; return;}
    const response = await route.fetch();
    if (state.hold) await new Promise(open => state.held.push({sku: u.searchParams.get('sku_id'), open}));
    await route.fulfill({response}); state.delivered++;
  };
  await page.route(pattern, handler);
  state.release = (pred = () => true) => {const out = state.held.filter(pred); state.held = state.held.filter(h => !pred(h)); out.forEach(h => h.open()); return out.length;};
  state.remove = async () => {state.hold = false; state.release(); await page.unroute(pattern, handler);};
  return state;
}
// Dos activaciones en la MISMA tarea de JavaScript: React no vuelve a pintar entre ambas.
const dobleActivacion = button => button.evaluate(btn => {btn.click(); btn.click();});

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
test('R01 (N01) Inventarios › Recepción: lote nuevo y existente, comprobante, listado e historial; la cabecera y el resumen lateral se vuelven a consultar sin recargar', async () => {
  const alm = await login('almacen');
  const {page} = alm;
  const sku = await articulo();
  const viejo = await lote(sku.id, '2099-06-30');
  await abrirModulo(page, 'Inventarios');
  // Rediseño 2026-12-03: ya no hay panel lateral ni cifra en la pestaña Existencias; el resumen es el popover «Resumen» y las posiciones
  // se leen del mismo servicio que lo alimenta (/inventario/resumen).
  await page.getByTestId('abrir-resumen-inventarios').waitFor({timeout: 20000});
  const insignia = async () => (await lectura(page, '/inventario/resumen')).body.totals.posiciones;
  await hasta(async () => (await insignia()) > 0, 'el resumen cuenta posiciones');
  const posicionesAntes = await insignia();
  // Marca de página: si algo recargara la página, desaparecería.
  await page.evaluate(() => {window.__sinRecarga = 'R01';});
  await abrirVistaInventarios(page, 'recepcion');
  await region(page).waitFor();
  await elegirMaterial(page, W, sku.code);
  const code = `N01-${randomUUID().slice(0, 8)}`;
  await loteNuevo(page, code, '2099-12-31', '12.5');
  await loteExistente(page, viejo.code, '7');
  await revisar(page, 'REMISIÓN N01 ERP');
  const resumen = await page.getByRole('region', {name: 'Resumen de la recepción'}).innerText();
  assert.match(resumen, new RegExp(`lote ${code} \\(nuevo\\) · vence 31 dic 2099: 12\\.5 g`));
  assert.match(resumen, new RegExp(`Total ${sku.code}: 19\\.5000 g`));

  // Peticiones del resumen del inventario posteriores a la confirmación del servidor.
  let confirmado = false;
  const resumenes = [];
  page.on('request', r => {
    const u = new URL(r.url());
    if (confirmado && r.method() === 'GET' && u.pathname === '/api/v1/inventario/resumen') resumenes.push(u.search);
  });
  page.on('response', r => {if (esPost(r.request()) && r.status() === 201) confirmado = true;});
  const posted = page.waitForResponse(r => esPost(r.request()));
  await page.getByRole('button', {name: 'Confirmar recepción', exact: true}).click();
  const respuesta = await posted;
  assert.equal(respuesta.status(), 201);
  const key = respuesta.request().headers()['idempotency-key'];
  await comprobante(page).waitFor();
  const texto = await comprobante(page).innerText();
  assert.match(texto, /REMISIÓN N01 ERP/);
  assert.match(texto, new RegExp(`${code} \\(creado\\)`));
  assert.match(texto, /12\.5000 g/);
  assert.match(texto, /7\.0000 g/);
  assert.match(texto, new RegExp(ALMACEN_NOMBRE));

  // Rediseño 2026-12-03: la página pide un solo resumen (/inventario/resumen?dias=30); `resumenes` solo recoge las peticiones
  // posteriores a la confirmación, así que el contador pasa de 0 a al menos 1: se vuelve a pedir sin recargar.
  await hasta(() => resumenes.includes('?dias=30'), `peticiones del resumen tras confirmar: ${JSON.stringify(resumenes)}`);
  // …y sus cifras cambian: dos posiciones nuevas en el resumen y sus «Disponibles».
  await hasta(async () => (await insignia()) === posicionesAntes + 2, `insignia de Existencias ${posicionesAntes} → ${posicionesAntes + 2}`);
  // El panel con «Últimos movimientos» se retiró: el popover «Resumen» muestra «Disponibles» con lo que dice el servidor.
  await page.getByTestId('abrir-resumen-inventarios').click();
  const disponibles = page.getByTestId('resumen-inventarios').getByRole('group', {name: 'Cifras de inventarios'}).getByRole('button', {name: /Disponibles/});
  await hasta(async () => {
    const api2 = await lectura(page, '/inventario/resumen');
    const n = api2.body.by_state?.find(x => x.state === 'disponible')?.posiciones ?? 0;
    return (await disponibles.innerText()).trim().startsWith(String(n));
  }, 'el resumen muestra las posiciones disponibles que dice el servidor');
  await page.keyboard.press('Escape');
  assert.equal(await page.evaluate(() => window.__sinRecarga), 'R01', 'sin recargar la página');
  const api = await lectura(page, '/inventario/resumen');
  assert.equal(api.body.totals.posiciones, posicionesAntes + 2, 'la insignia coincide con el servidor');

  // Base de datos: movimientos por la clave, existencias y cabecera.
  const [nuevo] = await loteDe(sku.id, code);
  assert.deepEqual(await movimientosDeRecepcion(alm.id, key), ordenarPorLote([{lot_id: nuevo.id, q: '12.5000'}, {lot_id: viejo.id, q: '7.0000'}]));
  assert.equal(await existencia(nuevo.id), '12.5000');
  assert.equal(await existencia(viejo.id), '7.0000');
  const [cabecera] = await recepcionesDe(alm.id, key);
  assert.equal(cabecera.reference, 'REMISIÓN N01 ERP');
  assert.match(texto, new RegExp(cabecera.id));

  // Listado y comprobante compartido; historial con dos entradas.
  await page.getByRole('button', {name: 'Cerrar comprobante', exact: true}).click();
  await page.getByRole('button', {name: 'Ver recepción REMISIÓN N01 ERP', exact: true}).first().click();
  await comprobante(page).waitFor();
  assert.match(await comprobante(page).innerText(), new RegExp(cabecera.id));
  await page.getByRole('button', {name: 'Consultar historial', exact: true}).click();
  const tabla = page.getByRole('table', {name: 'Movimientos', exact: true});
  await tabla.waitFor();
  assert.equal(await tabla.locator('tbody tr[data-direction="entrada"]').count(), 2);
  assert.match(await tabla.innerText(), /REMISIÓN N01 ERP/);
  sinSecretos(await guardado(page));
  assert.deepEqual(await guardado(page), {});

  // «Últimos movimientos» ya no está en un panel lateral: Más › Movimientos muestra los dos lotes recibidos del artículo.
  await abrirVistaInventarios(page, 'movimientos');
  await page.getByPlaceholder('Buscar artículo, lote u orden…').fill(sku.code);
  const filas = page.getByTestId('inv-mov-fila');
  await filas.filter({hasText: code}).first().waitFor();
  await filas.filter({hasText: viejo.code}).first().waitFor();
  assert.equal(await filas.filter({hasText: code}).count(), 1, 'una entrada del lote nuevo');
  assert.equal(await filas.filter({hasText: viejo.code}).count(), 1, 'una entrada del lote existente');
  assert.equal(await page.evaluate(() => window.__sinRecarga), 'R01', 'sin recargar la página');

  // La página suelta /inventario/recepcion se retiró (David, 2026-12-05): la dirección lleva a Inventarios › Recepción del ERP.
  await page.goto(`${BASE}/inventario/recepcion`);
  await region(page).waitFor();
  const destino = new URL(page.url());
  assert.equal(destino.pathname, '/');
  assert.equal(destino.searchParams.get('modulo'), 'inventarios');
  assert.equal(destino.searchParams.get('pestana'), 'recepcion');
  assert.equal(await page.getByRole('heading', {name: 'Mancilla InovvaTech · Recepción de materiales'}).count(), 0, 'sin la cabecera de la página suelta');
  await page.getByRole('button', {name: 'Ver recepción REMISIÓN N01 ERP', exact: true}).first().waitFor();
  assert.deepEqual(alm.errores, []);
  await alm.context.close();
});

test('R02 (N02) permisos: sin permiso no hay recepción; quien solo lee no registra; la petición manipulada se rechaza; Configuración da y quita «Almacén»', async () => {
  const sku = await articulo();
  // Recepción (Atención a clientes): sin inventario.recibir ni inventario.leer.
  // Sin la página suelta, quien no tiene permisos de inventario ni ve el panel aunque escriba la dirección.
  const rec = await login('recepcion');
  await rec.page.goto(`${BASE}${DIRECCION_RECEPCION}`);
  await rec.page.getByTestId('aviso-entorno').waitFor();
  await rec.page.waitForLoadState('networkidle');
  assert.equal(await region(rec.page).count(), 0, 'sin permiso no aparece Recepción de materiales');
  // Desde el 2026-12-08 (David, #346) Recepción ve Órdenes, Logística y Dentistas, nada de Inventarios: ni la barra ni la vista
  // Recepción aparecen, aunque escriba la dirección.
  assert.equal(await rec.page.getByTestId('barra-pestanas-inventarios').count(), 0, 'sin la barra de Inventarios');
  assert.equal(await rec.page.getByTestId('inv-tab-recepcion').count(), 0, 'sin la vista Recepción en la barra de Inventarios');
  assert.equal(await rec.page.getByLabel('Almacén de recepción').count(), 0);
  // Técnico: solo inventario.leer, desde Inventarios › Recepción.
  const tec = await login('tecnico');
  await abrirPestana(tec.page);
  await tec.page.getByText(/puede consultar recepciones, pero no registrarlas/).waitFor();
  assert.equal(await tec.page.getByLabel('Almacén de recepción').count(), 0);
  for (const who of [rec, tec]) {
    const code = `N02-${randomUUID().slice(0, 8)}`;
    const r = await enviar(who.page, '/inventario/recepciones', {contract_version: '1', warehouse_id: W, reference: 'MANIPULADA',
      lines: [{sku_id: sku.id, new_lot: {code, expires_at: '2099-12-31'}, quantity: '1'}]});
    assert.equal(r.status, 403, JSON.stringify(r.body));
    assert.deepEqual(await loteDe(sku.id, code), []);
  }

  // Configuración → Usuarios: el administrador da el rol «Almacén» a Calidad (solo lectura de inventario) y luego se lo quita.
  const [rol] = await q("SELECT id FROM roles WHERE laboratory_id=$1 AND label='Almacén'", [L]);
  const miembro = async () => (await q('SELECT 1 FROM user_roles WHERE user_id=$1 AND role_id=$2', [USUARIOS.calidad, rol.id])).length === 1;
  assert.equal(await miembro(), false, 'de fábrica, Calidad no tiene el rol Almacén');
  const adm = await login('admin-lab');
  const cal = await login('calidad');
  const asignar = async valor => {
    const r = await enviar(adm.page, `/configuracion/usuarios/${USUARIOS.calidad}/roles`, {role_id: rol.id, miembro: valor});
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(await miembro(), valor);
  };
  try {
    await abrirPestana(cal.page);
    await cal.page.getByText(/puede consultar recepciones, pero no registrarlas/).waitFor();
    await asignar(true);
    // Con el rol: registra desde la interfaz.
    await cal.page.reload();
    await cal.page.waitForSelector('[data-testid="aviso-entorno"]', {timeout: 30000});
    await abrirPestana(cal.page);
    const l1 = await lote(sku.id);
    await elegirMaterial(cal.page, W, sku.code);
    await loteExistente(cal.page, l1.code, '2');
    await revisar(cal.page, 'REMISIÓN N02 CON ROL');
    await cal.page.getByRole('button', {name: 'Confirmar recepción', exact: true}).click();
    await comprobante(cal.page).waitFor();
    assert.equal(await existencia(l1.id), '2.0000');
    // Captura otra; antes de confirmar, el administrador le quita el rol: el servidor la rechaza y las líneas se conservan.
    await cal.page.getByRole('button', {name: 'Cerrar comprobante', exact: true}).click();
    const l2 = await lote(sku.id);
    await buscar(cal.page, sku.code);
    await cal.page.getByRole('region', {name: `Lotes de ${sku.code}`, exact: true}).getByText(/Fecha del laboratorio/).waitFor();
    await loteExistente(cal.page, l2.code, '3');
    await revisar(cal.page, 'REMISIÓN N02 SIN ROL');
    await asignar(false);
    const posted = cal.page.waitForResponse(r => esPost(r.request()));
    await cal.page.getByRole('button', {name: 'Confirmar recepción', exact: true}).click();
    assert.equal((await posted).status(), 403);
    const aviso = region(cal.page).locator('[data-kind="permiso"]');
    await aviso.waitFor();
    assert.match(await aviso.innerText(), /El servidor no autoriza esta operación para tu sesión/);
    assert.match(await aviso.innerText(), /se conservan sin cambios/);
    assert.match(await cal.page.getByRole('region', {name: 'Líneas de la recepción'}).innerText(), new RegExp(l2.code));
    assert.equal(await existencia(l2.id), 'none');
    // Al recargar, la pantalla vuelve a ser de solo lectura.
    await cal.page.reload();
    await cal.page.waitForSelector('[data-testid="aviso-entorno"]', {timeout: 30000});
    await abrirPestana(cal.page);
    await cal.page.getByText(/puede consultar recepciones, pero no registrarlas/).waitFor();
  } finally {
    if (await miembro()) await enviar(adm.page, `/configuracion/usuarios/${USUARIOS.calidad}/roles`, {role_id: rol.id, miembro: false});
  }
  const [ops] = await q("SELECT count(*)::int AS n FROM operations WHERE command='asignarRol' AND actor_id=$1 AND status='confirmed'", [USUARIOS['admin-lab']]);
  assert.ok(ops.n >= 2, 'dar y quitar quedan como operaciones del administrador');
  assert.deepEqual([...rec.errores, ...tec.errores, ...adm.errores, ...cal.errores], []);
  for (const s of [rec, tec, adm, cal]) await s.context.close();
});

test('R03 (N03) doble clic y respuesta perdida después del COMMIT no duplican; se recupera con la clave guardada sin reenviar', async () => {
  const alm = await login('almacen');
  const {page} = alm;
  const sku = await articulo();
  const l = await lote(sku.id);
  const posts = [];
  const onRequest = r => {if (esPost(r)) posts.push({key: r.headers()['idempotency-key'], body: r.postData()});};
  page.on('request', onRequest);
  try {
    await abrirPagina(page);
    await elegirMaterial(page, W, sku.code);
    await loteExistente(page, l.code, '2');
    await revisar(page, 'REMISIÓN N03 DOBLE');
    await page.getByRole('button', {name: 'Confirmar recepción', exact: true}).dblclick();
    await comprobante(page).waitFor();
    assert.equal(new Set(posts.map(p => p.key)).size, 1, 'una sola clave');
    assert.equal(await existencia(l.id), '2.0000');
    // Respuesta perdida: el servidor real confirma y el navegador no recibe la respuesta.
    posts.length = 0;
    let perdida = false;
    const perder = async route => {
      if (route.request().method() !== 'POST' || perdida) return route.continue();
      perdida = true;
      const response = await route.fetch();
      assert.equal(response.status(), 201);
      await route.abort('failed');
    };
    await page.route(POST, perder);
    try {
      await page.getByRole('button', {name: 'Cerrar comprobante', exact: true}).click();
      await loteExistente(page, l.code, '3');
      await revisar(page, 'REMISIÓN N03 PERDIDA');
      await page.getByRole('button', {name: 'Confirmar recepción', exact: true}).click();
      await pendiente(page).waitFor();
      assert.equal(await comprobante(page).count(), 0, 'sin éxito sin confirmación del servidor');
      assert.equal(await existencia(l.id), '5.0000', 'el COMMIT sí ocurrió');
      assert.equal(await page.getByLabel('Almacén de recepción').isDisabled(), true, 'no se captura otra recepción mientras es incierta');
      const ref = Object.values(await guardado(page)).map(v => JSON.parse(v));
      assert.equal(ref.length, 1);
      assert.equal(ref[0].operation_id, posts[0].key, 'la clave de recuperación queda guardada');
      sinSecretos(await guardado(page));
      await page.getByRole('button', {name: 'Reintentar el mismo envío', exact: true}).click();
      await comprobante(page).waitFor();
      await region(page).getByText(/La recepción sí se registró/).waitFor();
    } finally {await page.unroute(POST, perder);}
  } finally {page.off('request', onRequest);}
  assert.equal(posts.length, 1, 'la recuperación consultó primero y no reenvió');
  assert.equal(await existencia(l.id), '5.0000');
  assert.deepEqual(await movimientosDeLote(l.id), ['2.0000', '3.0000']);
  // La misma clave con el mismo cuerpo reproduce el resultado sin aplicarlo otra vez.
  const replay = await enviar(page, '/inventario/recepciones', null, {key: posts[0].key, raw: posts[0].body});
  assert.equal(replay.status, 201);
  assert.equal(await existencia(l.id), '5.0000');
  assert.deepEqual(await guardado(page), {});
  assert.deepEqual(alm.errores, []);
  await alm.context.close();
});

test('R04 (N04) un fallo al leer el comprobante después del COMMIT conserva la confirmación, sobrevive a la recarga y no reenvía', async () => {
  const alm = await login('almacen');
  const {page} = alm;
  const sku = await articulo();
  const l = await lote(sku.id);
  let fallando = true, posts = 0;
  const onRequest = r => {if (esPost(r)) posts++;};
  const romper = async route => (fallando && route.request().method() === 'GET' ? route.abort('failed') : route.continue());
  page.on('request', onRequest);
  await abrirPagina(page);
  await elegirMaterial(page, W, sku.code);
  await loteExistente(page, l.code, '4');
  await revisar(page, 'REMISIÓN N04');
  await page.route('**/api/v1/inventario/recepciones/intenciones/*', romper);
  try {
    await page.getByRole('button', {name: 'Confirmar recepción', exact: true}).click();
    const confirmada = page.getByRole('region', {name: 'Recepción confirmada', exact: true});
    await confirmada.waitFor();
    await confirmada.locator('[data-kind="confirmado"][data-reading="no"]').waitFor();
    await confirmada.getByText(/Motivo de la lectura fallida/).waitFor();
    assert.equal(await region(page).locator('[data-kind="rechazo"]').count(), 0);
    assert.equal(await pendiente(page).count(), 0);
    const kept = Object.values(await guardado(page)).map(v => JSON.parse(v));
    assert.equal(kept.length, 1);
    assert.equal(kept[0].confirmed, true);
    sinSecretos(await guardado(page));
    assert.equal(await existencia(l.id), '4.0000');
    await page.reload();
    await region(page).waitFor();
    await confirmada.waitFor();
    fallando = false;
    await page.getByRole('button', {name: 'Reintentar lectura del comprobante', exact: true}).click();
    await comprobante(page).waitFor();
  } finally {
    fallando = false;
    page.off('request', onRequest);
    await page.unroute('**/api/v1/inventario/recepciones/intenciones/*', romper);
  }
  assert.equal(posts, 1);
  assert.equal(await existencia(l.id), '4.0000');
  assert.deepEqual(await guardado(page), {});
  assert.deepEqual(alm.errores, []);
  await alm.context.close();
});

test('R05 (N06) reglas de lote y vencimiento en pantalla y en el servidor; D18: «no caduca» solo en categorías configuradas', async () => {
  const alm = await login('almacen');
  const {page} = alm;
  const sku = await articulo();
  const vencido = await lote(sku.id, '2020-01-01'), sinFecha = await lote(sku.id, null), bueno = await lote(sku.id, '2099-03-03');
  await abrirPagina(page);
  await elegirMaterial(page, W, sku.code);
  const lotes = page.getByRole('region', {name: `Lotes de ${sku.code}`, exact: true});
  assert.equal(await page.getByRole('radio', {name: `Lote ${vencido.code}`, exact: true}).isDisabled(), true);
  assert.equal(await page.getByRole('radio', {name: `Lote ${sinFecha.code}`, exact: true}).isDisabled(), true);
  assert.equal(await page.getByRole('radio', {name: `Lote ${bueno.code}`, exact: true}).isDisabled(), false);
  const texto = await lotes.innerText();
  assert.match(texto, /No se puede recibir: vencido el 1 ene 2020/);
  assert.match(texto, /No se puede recibir: sin fecha de vencimiento/);
  // Material sin categoría «no caduca»: no se ofrece la casilla.
  await page.getByRole('radio', {name: 'Lote nuevo', exact: true}).check();
  assert.equal(await page.getByLabel('El lote no caduca').count(), 0);
  // Mismo código con otro vencimiento: la pantalla lo detiene sin corregir.
  await loteNuevo(page, bueno.code, '2098-01-01', '1');
  await region(page).locator('[data-kind="lote"]').getByText(/ya existe con vencimiento 3 mar 2099/).waitFor();
  // Lote nuevo vencido: lo rechaza el servidor y se conservan las líneas.
  const pasado = `N06-${randomUUID().slice(0, 8)}`;
  await loteNuevo(page, pasado, '2021-01-01', '1');
  await revisar(page, 'REMISIÓN N06');
  await page.getByRole('button', {name: 'Confirmar recepción', exact: true}).click();
  const alerta = region(page).locator('[data-kind="rechazo"]');
  await alerta.waitFor();
  assert.equal(await alerta.getAttribute('data-code'), 'LOTE_NO_ELEGIBLE');
  assert.match(await alerta.innerText(), /se conservan sin cambios/);
  assert.match(await page.getByRole('region', {name: 'Líneas de la recepción'}).innerText(), new RegExp(pasado));
  assert.deepEqual(await loteDe(sku.id, pasado), []);
  // Peticiones manipuladas: el servidor aplica las reglas aunque la pantalla no las envíe.
  const send = data => enviar(page, '/inventario/recepciones', {contract_version: '1', warehouse_id: W, reference: 'MANIPULADA N06', ...data});
  for (const l of [vencido, sinFecha]) {
    const r = await send({lines: [{sku_id: sku.id, lot_id: l.id, quantity: '1'}]});
    assert.deepEqual([r.status, r.body?.code], [409, 'LOTE_NO_ELEGIBLE']);
    assert.equal(await existencia(l.id), 'none');
  }
  const choque = await send({lines: [{sku_id: sku.id, new_lot: {code: bueno.code, expires_at: '2098-01-01'}, quantity: '1'}]});
  assert.deepEqual([choque.status, choque.body?.code], [409, 'LOTE_INCOMPATIBLE']);
  assert.deepEqual((await loteDe(sku.id, bueno.code)).map(l => l.expires_at), ['2099-03-03']);
  const sinCaducidad = `N06-SC-${randomUUID().slice(0, 6)}`;
  const requerida = await send({lines: [{sku_id: sku.id, new_lot: {code: sinCaducidad, expires_at: null}, quantity: '1'}]});
  assert.deepEqual([requerida.status, requerida.body?.code], [422, 'CADUCIDAD_REQUERIDA']);
  assert.deepEqual(await loteDe(sku.id, sinCaducidad), []);

  // D18: un artículo de una categoría configurada como «no caduca» (inventario.caducidad) admite el lote nuevo sin fecha.
  const [nc] = await q(`SELECT s.id,s.code,s.unit FROM skus s JOIN inventory_sku_profiles p ON (p.laboratory_id,p.sku_id)=(s.laboratory_id,s.id)
    WHERE s.laboratory_id=$1 AND s.active AND p.category_code=ANY(ARRAY(SELECT jsonb_array_elements_text(v.payload->'categorias_sin_caducidad')
      FROM settings_current c JOIN settings_versions v ON (v.laboratory_id,v.scope,v.revision)=(c.laboratory_id,c.scope,c.revision)
      WHERE c.laboratory_id=$1 AND c.scope='inventario.caducidad')) ORDER BY s.code LIMIT 1`, [L]);
  assert.ok(nc, 'la semilla tiene un artículo de una categoría «no caduca»');
  const cat = await lectura(page, `/inventario/recepcion/catalogo?limit=5&q=${encodeURIComponent(nc.code)}`);
  assert.equal(cat.body.skus.find(s => s.sku_id === nc.id)?.no_expiry, true, 'el catálogo lo marca no_expiry');
  await page.reload();
  await region(page).waitFor();
  await elegirMaterial(page, W, nc.code);
  const codeNc = `D18-${randomUUID().slice(0, 8)}`;
  await page.getByRole('radio', {name: 'Lote nuevo', exact: true}).check();
  await page.getByLabel('Código del lote nuevo', {exact: true}).fill(codeNc);
  await page.getByLabel('El lote no caduca', {exact: true}).check();
  assert.equal(await page.getByLabel('Vencimiento del lote nuevo', {exact: true}).isDisabled(), true);
  await page.getByLabel('Cantidad recibida', {exact: true}).fill('2');
  await page.getByRole('button', {name: 'Agregar línea', exact: true}).click();
  assert.match(await page.getByRole('region', {name: 'Líneas de la recepción'}).innerText(), new RegExp(`lote ${codeNc} \\(nuevo\\) · no caduca: 2`));
  await revisar(page, 'REMISIÓN D18');
  const posted = page.waitForResponse(r => esPost(r.request()));
  await page.getByRole('button', {name: 'Confirmar recepción', exact: true}).click();
  const body = JSON.parse((await posted).request().postData());
  assert.equal(body.contract_version, '1');
  assert.deepEqual(body.lines[0].new_lot, {code: codeNc, expires_at: null}, 'sin fecha en el contrato vigente');
  await comprobante(page).waitFor();
  const fila = comprobante(page).getByRole('table', {name: 'Líneas del comprobante de recepción'}).locator('tbody tr').filter({hasText: codeNc});
  assert.match(await fila.innerText(), /no caduca/);
  assert.deepEqual((await loteDe(nc.id, codeNc)).map(l => l.expires_at), ['infinity'], '«no caduca» es un dato conocido');
  // El lote «no caduca» sigue siendo recibible.
  await page.getByRole('button', {name: 'Cerrar comprobante', exact: true}).click();
  await buscar(page, nc.code);
  await page.getByRole('region', {name: `Lotes de ${nc.code}`, exact: true}).getByText(/Fecha del laboratorio/).waitFor();
  for (let i = 0; i < 10 && !(await page.getByRole('radio', {name: `Lote ${codeNc}`, exact: true}).count()) && await page.getByRole('button', {name: 'Cargar más lotes'}).count(); i++) {
    await page.getByRole('button', {name: 'Cargar más lotes'}).click();
    await page.waitForTimeout(300);
  }
  assert.equal(await page.getByRole('radio', {name: `Lote ${codeNc}`, exact: true}).isDisabled(), false);
  assert.deepEqual(alm.errores, []);
  await alm.context.close();
});

test('R06 (N07) recarga sin payload: se consulta o se cierra la clave guardada; la petición tardía original queda rechazada', async () => {
  const alm = await login('almacen');
  const {page} = alm;
  const sku = await articulo();
  const l = await lote(sku.id);
  await abrirPagina(page);
  await elegirMaterial(page, W, sku.code);
  await loteExistente(page, l.code, '6');
  await revisar(page, 'REMISIÓN N07');
  const retenidas = [];
  const retener = async route => {
    const r = route.request();
    if (r.method() !== 'POST') return route.continue();
    retenidas.push({key: r.headers()['idempotency-key'], body: r.postData()});
    await route.abort('failed');
  };
  await page.route(POST, retener);
  try {
    await page.getByRole('button', {name: 'Confirmar recepción', exact: true}).click();
    await pendiente(page).waitFor();
  } finally {await page.unroute(POST, retener);}
  assert.equal(retenidas.length, 1);
  assert.equal(await existencia(l.id), 'none', 'la petición retenida no llegó al servidor');
  await page.reload();
  await region(page).waitFor();
  await pendiente(page).waitFor();
  assert.match(await pendiente(page).innerText(), new RegExp(retenidas[0].key));
  assert.equal(await page.getByRole('button', {name: 'Reintentar el mismo envío'}).count(), 0, 'sin payload no se reenvía ni reconstruye');
  assert.equal(await page.getByLabel('Almacén de recepción').isDisabled(), true, 'no se habilita otra recepción');
  await page.getByRole('button', {name: 'Consultar resultado', exact: true}).click();
  await region(page).locator('[data-kind="incierto"]').waitFor();
  await page.getByRole('button', {name: 'Cerrar esta clave sin recibir', exact: true}).click();
  await page.getByText(/La clave quedó cerrada sin recibir/).waitFor();
  assert.deepEqual(await guardado(page), {});
  assert.equal(await page.getByLabel('Almacén de recepción').isDisabled(), false);
  const [cierre] = await q('SELECT reason FROM recepcion_intent_closures WHERE actor_id=$1 AND operation_id=$2', [alm.id, retenidas[0].key]);
  assert.ok(cierre, 'el cierre quedó en el servidor');
  const tardia = await enviar(page, '/inventario/recepciones', null, {key: retenidas[0].key, raw: retenidas[0].body});
  assert.deepEqual([tardia.status, tardia.body?.code], [409, 'OPERACION_CERRADA']);
  assert.equal(await existencia(l.id), 'none');
  assert.deepEqual(await recepcionesDe(alm.id, retenidas[0].key), []);
  assert.deepEqual(alm.errores, []);
  await alm.context.close();
});

test('R07 (D1-J) catálogo de recepción paginado más allá de un código largo multibyte, sin duplicar filas', async () => {
  const tag = 'D1J' + randomUUID().slice(0, 8);
  const relleno = ['ñ', '€', '&', '?', '#', '%', '+', ' ', '/', '"', '\\', '漢'];
  const codes = [];
  for (let n = 0; n < 26; n++) {
    let code = `${tag}-${String(n).padStart(2, '0')}-`;
    if (n === 19) {let i = 0; while (code.length < 100) code += relleno[i++ % relleno.length];} else code += 'corto';
    const id = randomUUID();
    await q("INSERT INTO skus(laboratory_id,id,code,display_name,unit,synthetic) VALUES($1,$2,$3,'Material D1-J e2e · SINTÉTICO','g',true)", [L, id, code]);
    codes.push({id, code});
  }
  const esperado = (await q('SELECT id FROM skus WHERE laboratory_id=$1 AND active AND (code ILIKE $2 OR display_name ILIKE $2) ORDER BY code', [L, `%${tag}%`])).map(r => r.id);
  assert.deepEqual(esperado, codes.map(c => c.id), 'orden real: el código largo es el 20.º');
  const alm = await login('almacen');
  const {page} = alm;
  const reg = await abrirPagina(page);
  // B7: el buscador pide la primera página al servidor; la paginación por cursor del servidor se sigue comprobando aquí.
  const busqueda = page.waitForResponse(r => {const u = new URL(r.url()); return u.pathname === '/api/v1/inventario/recepcion/catalogo' && u.searchParams.get('q') === tag;});
  const campo = page.getByRole('combobox', {name: 'Buscar material', exact: true});
  await campo.click();
  await campo.fill(tag);
  const primera = await busqueda;
  assert.equal(primera.status(), 200);
  const p1 = await primera.json();
  assert.deepEqual(p1.skus.map(s => s.sku_id), esperado.slice(0, 20), 'la primera página del servidor');
  const opciones = page.getByRole('listbox', {name: 'Buscar material'}).getByRole('option');
  await opciones.filter({hasText: codes[19].code.slice(0, 20)}).first().waitFor();
  assert.equal(await opciones.count(), 20, 'el buscador muestra la primera página');
  assert.ok(p1.next_cursor, 'hay página siguiente');
  const p2 = await lectura(page, `/inventario/recepcion/catalogo?limit=20&q=${encodeURIComponent(tag)}&cursor=${encodeURIComponent(p1.next_cursor)}`);
  assert.equal(p2.status, 200, 'el cursor emitido fue aceptado');
  const todas = [...p1.skus, ...p2.body.skus].map(s => s.sku_id);
  assert.deepEqual(todas, esperado);
  assert.equal(new Set(todas).size, 26, 'sin filas duplicadas');
  assert.equal(p2.body.next_cursor ?? null, null, 'fin del catálogo');
  await buscar(page, codes[22].code);
  assert.match(await reg.locator('[data-field="material"]').innerText(), new RegExp(codes[22].code));
  assert.deepEqual(alm.errores, []);
  await alm.context.close();
});

// ── Reparaciones H1–H4 ─────────────────────────────────────────────────────────────────────────────────────────────────
const tablaMov = page => page.getByRole('table', {name: 'Movimientos', exact: true});
async function mostrados(page) {
  if (!(await tablaMov(page).count())) return [];
  return tablaMov(page).locator('tbody tr').evaluateAll(rs => rs.map(r => r.getAttribute('data-movement-id')));
}
async function consultar(page) {
  const done = page.waitForResponse(r => new URL(r.url()).pathname === '/api/v1/inventario/movimientos');
  await page.getByRole('button', {name: 'Consultar historial', exact: true}).click();
  await done;
  await tablaMov(page).or(page.getByText('Sin movimientos en este filtro.')).first().waitFor();
}
async function todoElHistorial(page) {
  for (let i = 0; i < 10 && await page.getByRole('button', {name: 'Cargar movimientos anteriores', exact: true}).count(); i++) {
    const antes = (await mostrados(page)).length;
    const done = page.waitForResponse(r => new URL(r.url()).pathname === '/api/v1/inventario/movimientos');
    await page.getByRole('button', {name: 'Cargar movimientos anteriores', exact: true}).click();
    await done;
    // Igual que «Cargar más lotes» (R11): el botón cambia de texto mientras se procesa la página; se esperan las filas nuevas.
    await tablaMov(page).locator('tbody tr').nth(antes).waitFor();
  }
  return mostrados(page);
}

test('R08 (H1) con solo inventario.leer se eligen material y almacén y se consulta el historial; no se puede registrar', async () => {
  const tec = await login('tecnico');
  const {page} = tec;
  const m = await articulo('SKU-H1');
  const l = await lote(m.id);
  const w2 = await almacenNuevo();
  const enW = [await movimiento(m.id, l.id, '2026-07-02T10:00:00Z', tec.id, W, '1.0001'), await movimiento(m.id, l.id, '2026-07-02T11:00:00Z', tec.id, W, '2.0001')];
  const enW2 = [await movimiento(m.id, l.id, '2026-07-02T12:00:00Z', tec.id, w2.id, '3.0001')];
  await abrirPestana(page);
  await buscar(page, m.code);
  await page.getByLabel('Almacén del historial', {exact: true}).selectOption(W);
  await consultar(page);
  assert.deepEqual(await mostrados(page), [...enW].reverse());
  await page.getByLabel('Almacén del historial', {exact: true}).selectOption(w2.id);
  await consultar(page);
  assert.deepEqual(await mostrados(page), enW2);
  for (const label of ['Almacén de recepción', 'Cantidad recibida']) assert.equal(await page.getByLabel(label).count(), 0, label);
  for (const name of ['Agregar línea', 'Revisar resumen', 'Confirmar recepción']) assert.equal(await page.getByRole('button', {name}).count(), 0, name);
  const r = await enviar(page, '/inventario/recepciones', {contract_version: '1', warehouse_id: W, reference: 'MANIPULADA H1', lines: [{sku_id: m.id, lot_id: l.id, quantity: '1'}]});
  assert.equal(r.status, 403);
  assert.deepEqual(await idsMovimientos('lot_id=$1', [l.id]), [enW2[0], enW[1], enW[0]]);
  assert.deepEqual(tec.errores, []);
  await tec.context.close();
});

test('R09 (H2) cambiar material, almacén o fechas invalida resultados y cursor; una respuesta tardía no reemplaza la actual; la paginación coincide con PostgreSQL', async () => {
  const alm = await login('almacen');
  const {page} = alm;
  const a = await articulo('SKU-H2A'), b = await articulo('SKU-H2B');
  const la = await lote(a.id), lb = await lote(b.id);
  const w2 = await almacenNuevo();
  const aIds = [];
  for (let i = 0; i < 12; i++) aIds.push(await movimiento(a.id, la.id, `2026-07-03T10:00:${String(i).padStart(2, '0')}.250000Z`, alm.id));
  const bIds = [];
  for (let i = 0; i < 3; i++) bIds.push(await movimiento(b.id, lb.id, `2026-07-03T11:00:0${i}Z`, alm.id));
  const aW2 = [await movimiento(a.id, la.id, '2026-07-04T10:00:00Z', alm.id, w2.id)];
  const hist = page.getByRole('region', {name: 'Historial de movimientos'});
  // A. Material: A con dos páginas; al cambiar a B no queda nada de A ni su cursor.
  await abrirPagina(page);
  await buscar(page, a.code);
  await consultar(page);
  assert.equal((await mostrados(page)).length, 10);
  await buscar(page, b.code);
  assert.deepEqual((await mostrados(page)).filter(id => aIds.includes(id)), [], 'sin movimientos de A tras cambiar a B');
  assert.equal(await page.getByRole('button', {name: 'Cargar movimientos anteriores', exact: true}).count(), 0, 'sin cursor de A');
  await consultar(page);
  assert.deepEqual(await mostrados(page), [...bIds].reverse());
  assert.match(await hist.innerText(), new RegExp(`Mostrando: ${b.code}`));
  // B. Almacén y rango de fechas.
  await buscar(page, a.code);
  await consultar(page);
  await page.getByLabel('Almacén del historial', {exact: true}).selectOption(w2.id);
  assert.deepEqual(await mostrados(page), [], 'resultados invalidados al cambiar almacén');
  await consultar(page);
  assert.deepEqual(await mostrados(page), aW2);
  await page.getByLabel('Almacén del historial', {exact: true}).selectOption('');
  await page.getByLabel('Historial desde', {exact: true}).fill('2026-07-04');
  await page.getByLabel('Historial hasta', {exact: true}).fill('2026-07-04');
  await consultar(page);
  assert.deepEqual(await mostrados(page), aW2);
  await page.getByLabel('Historial desde', {exact: true}).fill('2026-07-03');
  assert.deepEqual(await mostrados(page), [], 'resultados invalidados al cambiar fechas');
  await page.getByLabel('Historial desde', {exact: true}).fill('');
  await page.getByLabel('Historial hasta', {exact: true}).fill('');
  // D. Paginación completa sin cambiar filtros.
  await consultar(page);
  assert.deepEqual(await todoElHistorial(page), await idsMovimientos('sku_id=$1', [a.id]));
  // C. Respuesta tardía: se retiene la respuesta real de A, se consulta B y se libera A.
  const g = compuerta();
  let retenida = false;
  const hold = async route => {
    const u = new URL(route.request().url());
    if (u.searchParams.get('sku_id') === a.id && !retenida) {const response = await route.fetch(); retenida = true; await g.abierta; return route.fulfill({response});}
    return route.continue();
  };
  await page.route('**/api/v1/inventario/movimientos*', hold);
  try {
    await page.getByRole('button', {name: 'Consultar historial', exact: true}).click();
    const tarde = page.waitForResponse(r => new URL(r.url()).searchParams.get('sku_id') === a.id);
    await buscar(page, b.code);
    await consultar(page);
    assert.deepEqual(await mostrados(page), [...bIds].reverse());
    g.abrir();
    await tarde;
    await settle(hist);
    assert.deepEqual(await mostrados(page), [...bIds].reverse(), 'la respuesta tardía de A no reemplaza a B');
    assert.match(await hist.innerText(), new RegExp(`Mostrando: ${b.code}`));
  } finally {g.abrir(); await page.unroute('**/api/v1/inventario/movimientos*', hold);}
  assert.deepEqual(alm.errores, []);
  await alm.context.close();
});

test('R10 (H3) elegir un día devuelve exactamente sus movimientos en la zona del laboratorio, con todas las fracciones y sin el día siguiente', async () => {
  const alm = await login('almacen');
  const {page} = alm;
  const tz = (await lectura(page, '/session')).body.laboratory_timezone;
  assert.ok(tz, 'la sesión informa la zona del laboratorio');
  const lim = async dia => (await q(`SELECT to_char(($1::date::timestamp AT TIME ZONE $2) AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS') AS t`, [dia, tz]))[0].t;
  const ini = await lim('2026-08-15'), sig = await lim('2026-08-16');
  const m = await articulo('SKU-H3');
  const l = await lote(m.id);
  const menos = async (base, intervalo) => (await q(`SELECT to_char(($1::timestamp - $2::interval),'YYYY-MM-DD"T"HH24:MI:SS.US') AS t`, [base, intervalo]))[0].t;
  await movimiento(m.id, l.id, `${await menos(ini, '1 microsecond')}Z`, alm.id);
  const inicio = await movimiento(m.id, l.id, `${ini}Z`, alm.id);
  const medio = await movimiento(m.id, l.id, `${await menos(sig, '0.5 second')}Z`, alm.id);
  const ultimo = await movimiento(m.id, l.id, `${await menos(sig, '1 microsecond')}Z`, alm.id);
  await movimiento(m.id, l.id, `${sig}Z`, alm.id);
  await abrirPagina(page);
  await buscar(page, m.code);
  await page.getByLabel('Historial desde', {exact: true}).fill('2026-08-15');
  await page.getByLabel('Historial hasta', {exact: true}).fill('2026-08-15');
  await consultar(page);
  assert.deepEqual(await mostrados(page), [ultimo, medio, inicio]);
  assert.deepEqual(alm.errores, []);
  await alm.context.close();
});

test('R11 (H4) un lote vigente detrás de 200 vencidos se alcanza paginando y se recibe reutilizando su identidad; una página tardía no se mezcla con otro material', async () => {
  const alm = await login('almacen');
  const {page} = alm;
  const m = await articulo('SKU-H4'), otro = await articulo('SKU-H4O');
  await q(`INSERT INTO stock_lots(laboratory_id,id,sku_id,code,expires_at) SELECT $1,gen_random_uuid(),$2,'VENCIDO-'||lpad(n::text,3,'0'),date '2000-01-01'+n
    FROM generate_series(1,200) n`, [L, m.id]);
  const valido = await lote(m.id, '2099-12-31', 'VIGENTE-H4');
  await lote(m.id, null, 'SIN-FECHA-H4');
  const otros = [(await lote(otro.id, '2099-01-01', 'OTRO-1')).id, (await lote(otro.id, '2099-02-01', 'OTRO-2')).id];
  const esperado = (await q("SELECT id FROM stock_lots WHERE sku_id=$1 ORDER BY coalesce(expires_at,'infinity'::date),code,id", [m.id])).map(r => r.id);
  await abrirPagina(page);
  await page.getByLabel('Almacén de recepción', {exact: true}).selectOption(W);
  await buscar(page, m.code);
  const lotes = page.getByRole('region', {name: `Lotes de ${m.code}`, exact: true});
  await lotes.getByText(/Fecha del laboratorio/).waitFor();
  const filasLote = loc => loc.locator('tbody tr').evaluateAll(rs => rs.map(r => r.getAttribute('data-lot-id')));
  assert.ok((await filasLote(lotes)).length < esperado.length, 'la primera página está acotada');
  for (let i = 0; i < 10 && await page.getByRole('button', {name: 'Cargar más lotes', exact: true}).count(); i++) {
    const antes = (await filasLote(lotes)).length;
    const done = page.waitForResponse(r => new URL(r.url()).pathname === '/api/v1/inventario/recepcion/lotes');
    await page.getByRole('button', {name: 'Cargar más lotes', exact: true}).click();
    await done;
    // Mientras la página se procesa el botón dice «Cargando lotes…»: sin esperar las filas nuevas, el ejecutor lento no lo
    // encontraba y el bucle salía antes de la última página (CI 2026-11-24).
    await lotes.locator('tbody tr').nth(antes).waitFor();
  }
  assert.deepEqual(await filasLote(lotes), esperado);
  assert.match(await lotes.innerText(), /No se puede recibir: vencido el 2 ene 2000/);
  assert.match(await lotes.innerText(), /No se puede recibir: sin fecha de vencimiento/);
  await loteExistente(page, 'VIGENTE-H4', '3');
  await revisar(page, 'REMISIÓN H4');
  const posted = page.waitForResponse(r => esPost(r.request()));
  await page.getByRole('button', {name: 'Confirmar recepción', exact: true}).click();
  const key = (await posted).request().headers()['idempotency-key'];
  await comprobante(page).waitFor();
  assert.deepEqual(await movimientosDeRecepcion(alm.id, key), [{lot_id: valido.id, q: '3.0000'}]);
  assert.equal((await q('SELECT count(*)::int AS n FROM stock_lots WHERE sku_id=$1', [m.id]))[0].n, 202, 'no se creó otro lote');
  // Respuesta tardía de «más lotes» de m después de cambiar a otro material: no se mezcla.
  await page.getByRole('button', {name: 'Cerrar comprobante', exact: true}).click();
  const g = compuerta();
  let retenida = false;
  const hold = async route => {
    const u = new URL(route.request().url());
    if (u.searchParams.get('sku_id') === m.id && u.searchParams.get('cursor') && !retenida) {retenida = true; const response = await route.fetch(); await g.abierta; return route.fulfill({response});}
    return route.continue();
  };
  await page.route('**/api/v1/inventario/recepcion/lotes*', hold);
  try {
    await buscar(page, m.code);
    await lotes.getByText(/Fecha del laboratorio/).waitFor();
    const tarde = page.waitForResponse(r => new URL(r.url()).searchParams.get('cursor') !== null);
    await page.getByRole('button', {name: 'Cargar más lotes', exact: true}).click();
    await buscar(page, otro.code);
    const regOtro = page.getByRole('region', {name: `Lotes de ${otro.code}`, exact: true});
    await regOtro.getByText(/Fecha del laboratorio/).waitFor();
    g.abrir();
    await tarde;
    await settle(regOtro);
    assert.deepEqual(await filasLote(regOtro), otros);
    assert.equal(await page.getByRole('region', {name: `Lotes de ${m.code}`}).count(), 0);
  } finally {g.abrir(); await page.unroute('**/api/v1/inventario/recepcion/lotes*', hold);}
  assert.deepEqual(alm.errores, []);
  await alm.context.close();
});

test('R12 (P1–P5 lotes) dos activaciones con la respuesta retenida, continuación, fallo de transporte, cambio de consulta y liberación antigua', async () => {
  const alm = await login('almacen');
  const {page} = alm;
  const m = await articulo('SKU-P-L'), otro = await articulo('SKU-P-LO');
  await q(`INSERT INTO stock_lots(laboratory_id,id,sku_id,code,expires_at) SELECT $1,gen_random_uuid(),$2,'P-'||lpad(n::text,3,'0'),date '2090-01-01'+n FROM generate_series(1,130) n`, [L, m.id]);
  await q(`INSERT INTO stock_lots(laboratory_id,id,sku_id,code,expires_at) SELECT $1,gen_random_uuid(),$2,'Q-'||lpad(n::text,3,'0'),date '2090-01-01'+n FROM generate_series(1,70) n`, [L, otro.id]);
  const esperado = async id => (await q("SELECT id FROM stock_lots WHERE sku_id=$1 ORDER BY coalesce(expires_at,'infinity'::date),code,id", [id])).map(r => r.id);
  const todos = await esperado(m.id), todosOtro = await esperado(otro.id);
  await abrirPagina(page);
  await page.getByLabel('Almacén de recepción', {exact: true}).selectOption(W);
  const regLotes = code => page.getByRole('region', {name: `Lotes de ${code}`, exact: true});
  const filas = r => r.locator('tbody tr').evaluateAll(x => x.map(y => y.getAttribute('data-lot-id')));
  const mas = page.locator('[data-paginator="lotes"]');
  const primera = async code => {await buscar(page, code); await regLotes(code).getByText(/Fecha del laboratorio/).waitFor();};
  const b = await barrera(page, '**/api/v1/inventario/recepcion/lotes*', u => u.searchParams.has('cursor'));
  try {
    // P1.
    await primera(m.code);
    assert.deepEqual(await filas(regLotes(m.code)), todos.slice(0, 50));
    await dobleActivacion(mas);
    await until(() => b.held.length >= 1, 'respuesta retenida');
    await settle(regLotes(m.code));
    b.release();
    await until(() => b.delivered === b.requests.length, 'entregas');
    await settle(regLotes(m.code));
    assert.equal(b.requests.length, 1, 'una sola petición de la página 2');
    assert.deepEqual(await filas(regLotes(m.code)), todos.slice(0, 100));
    // P2.
    b.hold = false;
    await mas.click();
    await until(() => b.delivered === b.requests.length && b.requests.length === 2, 'página 3');
    await settle(regLotes(m.code));
    assert.deepEqual(await filas(regLotes(m.code)), todos);
    assert.equal(await mas.count(), 0);
    // P3.
    await primera(otro.code);
    b.requests.length = 0; b.delivered = 0; b.abortNext = true;
    await mas.click();
    await page.getByText(/No se pudo contactar al servidor/).waitFor();
    assert.deepEqual(await filas(regLotes(otro.code)), todosOtro.slice(0, 50));
    assert.equal(await mas.isDisabled(), false);
    await mas.click();
    await until(() => b.delivered === 2, 'reintento');
    await settle(regLotes(otro.code));
    assert.deepEqual(await filas(regLotes(otro.code)), todosOtro);
    assert.equal(b.requests[0].cursor, b.requests[1].cursor, 'se reintentó el mismo cursor');
    // P4 y P5.
    b.hold = true;
    await primera(m.code);
    b.requests.length = 0; b.delivered = 0;
    await mas.click();
    await until(() => b.held.some(h => h.sku === m.id), 'A retenida');
    await primera(otro.code);
    await mas.click();
    await until(() => b.held.some(h => h.sku === otro.id), 'B retenida');
    b.release(h => h.sku === m.id);
    await until(() => b.delivered === 1, 'A entregada');
    await settle(regLotes(otro.code));
    assert.deepEqual(await filas(regLotes(otro.code)), todosOtro.slice(0, 50), 'la respuesta antigua de A no altera B');
    await dobleActivacion(mas);
    await settle(regLotes(otro.code));
    assert.equal(b.requests.length, 2, `A y B, sin petición duplicada de B: ${JSON.stringify(b.requests.map(r => (r.sku === m.id ? 'A' : 'B')))}`);
    b.release();
    await until(() => b.delivered === b.requests.length, 'B entregada');
    await settle(regLotes(otro.code));
    assert.deepEqual(await filas(regLotes(otro.code)), todosOtro);
  } finally {await b.remove();}
  assert.deepEqual(alm.errores, []);
  await alm.context.close();
});

test('R13 (P1–P5 historial) dos activaciones con la respuesta retenida, continuación, fallo de transporte, cambio de consulta y liberación antigua', async () => {
  const tec = await login('tecnico');
  const {page} = tec;
  const a = await articulo('SKU-P-HA'), b2 = await articulo('SKU-P-HB');
  const la = await lote(a.id), lb = await lote(b2.id);
  for (let i = 0; i < 25; i++) await movimiento(a.id, la.id, `2026-07-10T10:00:${String(i).padStart(2, '0')}.123456Z`, tec.id);
  for (let i = 0; i < 15; i++) await movimiento(b2.id, lb.id, `2026-07-10T11:00:${String(i).padStart(2, '0')}.654321Z`, tec.id);
  const allA = await idsMovimientos('sku_id=$1', [a.id]), allB = await idsMovimientos('sku_id=$1', [b2.id]);
  const mas = page.locator('[data-paginator="historial"]');
  const hist = page.getByRole('region', {name: 'Historial de movimientos'});
  await abrirPagina(page);
  const bar = await barrera(page, '**/api/v1/inventario/movimientos*', u => u.searchParams.has('cursor'));
  try {
    // P1.
    await buscar(page, a.code);
    await consultar(page);
    assert.deepEqual(await mostrados(page), allA.slice(0, 10));
    await dobleActivacion(mas);
    await until(() => bar.held.length >= 1, 'respuesta retenida');
    await settle(hist);
    bar.release();
    await until(() => bar.delivered === bar.requests.length, 'entregas');
    await settle(hist);
    assert.equal(bar.requests.length, 1, 'una sola petición de la página 2');
    assert.deepEqual(await mostrados(page), allA.slice(0, 20));
    // P2.
    bar.hold = false;
    await mas.click();
    await until(() => bar.delivered === bar.requests.length && bar.requests.length === 2, 'página 3');
    await settle(hist);
    assert.deepEqual(await mostrados(page), allA);
    assert.equal(await mas.count(), 0);
    // P3.
    await buscar(page, b2.code);
    await consultar(page);
    bar.requests.length = 0; bar.delivered = 0; bar.abortNext = true;
    await mas.click();
    await page.getByText(/No se pudo contactar al servidor/).waitFor();
    assert.deepEqual(await mostrados(page), allB.slice(0, 10));
    assert.equal(await mas.isDisabled(), false);
    await mas.click();
    await until(() => bar.delivered === 2, 'reintento');
    await settle(hist);
    assert.deepEqual(await mostrados(page), allB);
    assert.equal(bar.requests[0].cursor, bar.requests[1].cursor);
    // P4 y P5.
    bar.hold = true;
    await buscar(page, a.code);
    await consultar(page);
    bar.requests.length = 0; bar.delivered = 0;
    await mas.click();
    await until(() => bar.held.some(h => h.sku === a.id), 'A retenida');
    await buscar(page, b2.code);
    await consultar(page);
    await mas.click();
    await until(() => bar.held.some(h => h.sku === b2.id), 'B retenida');
    bar.release(h => h.sku === a.id);
    await until(() => bar.delivered === 1, 'A entregada');
    await settle(hist);
    assert.deepEqual(await mostrados(page), allB.slice(0, 10), 'la respuesta antigua de A no altera B');
    await dobleActivacion(mas);
    await settle(hist);
    assert.equal(bar.requests.length, 2, `A y B, sin petición duplicada de B: ${JSON.stringify(bar.requests.map(r => (r.sku === a.id ? 'A' : 'B')))}`);
    bar.release();
    await until(() => bar.delivered === bar.requests.length, 'B entregada');
    await settle(hist);
    assert.deepEqual(await mostrados(page), allB);
  } finally {await bar.remove();}
  assert.deepEqual(tec.errores, []);
  await tec.context.close();
});

test('R14 (N05, D4 de David 2026-12-07) material en faltante: la recepción que la cubre la pasa a reservada; historial y comprobante coherentes; el cierre de sesión retira el acceso', async () => {
  const [falta] = await q(`SELECT r.id,r.sku_id,s.code,r.status,r.fulfilled::text AS fulfilled,r.quantity::text AS quantity FROM stock_reservations r
    JOIN skus s ON (s.laboratory_id,s.id)=(r.laboratory_id,r.sku_id) WHERE r.laboratory_id=$1 AND r.status='faltante' AND r.warehouse_id=$2 AND s.active ORDER BY s.code,r.id LIMIT 1`, [L, W]);
  assert.ok(falta, 'la semilla tiene una reserva en faltante');
  // D4: la entrada cubre completas todas las faltantes de ese artículo y almacén (lo pendiente, redondeado hacia arriba); las de otros
  // artículos no se cubren y deben seguir faltantes.
  const delArticulo = await q("SELECT id,(quantity-fulfilled)::text AS pendiente FROM stock_reservations WHERE laboratory_id=$1 AND sku_id=$2 AND warehouse_id=$3 AND status='faltante' ORDER BY id", [L, falta.sku_id, W]);
  const entra = String(Math.ceil(delArticulo.reduce((a, r) => a + Number(r.pendiente), 0)));
  const ajenas = await q("SELECT id,status FROM stock_reservations WHERE laboratory_id=$1 AND status='faltante' AND NOT (sku_id=$2 AND warehouse_id=$3) ORDER BY id", [L, falta.sku_id, W]);
  const alm = await login('almacen');
  const {page, context} = alm;
  await abrirPagina(page);
  await elegirMaterial(page, W, falta.code);
  const code = `N05-${randomUUID().slice(0, 8)}`;
  await loteNuevo(page, code, '2099-12-31', entra);
  await revisar(page, 'REMISIÓN N05 ERP');
  const posted = page.waitForResponse(r => esPost(r.request()));
  await page.getByRole('button', {name: 'Confirmar recepción', exact: true}).click();
  const key = (await posted).request().headers()['idempotency-key'];
  await comprobante(page).waitFor();
  assert.match(await comprobante(page).innerText(), new RegExp(ALMACEN_NOMBRE));
  assert.match(await comprobante(page).innerText(), new RegExp(`${entra}\\.0000`));
  const [nuevo] = await loteDe(falta.sku_id, code);
  assert.equal(await existencia(nuevo.id), `${entra}.0000`);
  // D4 (David, 2026-12-07): al entrar material que las cubre, las faltantes del artículo pasan solas a reservada (antes N05: la recepción
  // no las convertía); nunca se surten solas (fulfilled no cambia) y las de otros artículos, sin material, siguen faltantes.
  const [despues] = await q('SELECT status,fulfilled::text AS fulfilled FROM stock_reservations WHERE id=$1', [falta.id]);
  assert.deepEqual(despues, {status: 'reservada', fulfilled: falta.fulfilled}, 'la recepción restablece la faltante que cubre');
  assert.deepEqual((await q("SELECT status FROM stock_reservations WHERE id=ANY($1::uuid[]) AND status<>'reservada'", [delArticulo.map(r => r.id)])), [], 'todas las del artículo quedaron cubiertas');
  assert.deepEqual(await q('SELECT id,status FROM stock_reservations WHERE id=ANY($1::uuid[]) ORDER BY id', [ajenas.map(r => r.id)]), ajenas, 'las de otros artículos siguen faltantes');
  const movs = await q("SELECT movement_type,quantity::text AS q,actor_id,operation_id FROM stock_movements WHERE lot_id=$1 ORDER BY created_at,id", [nuevo.id]);
  assert.deepEqual(movs.map(x => [x.movement_type, x.q, x.actor_id, x.operation_id]), [['recepcion', `${entra}.0000`, alm.id, key]]);
  // Historial y comprobante desde la pantalla.
  await page.getByRole('button', {name: 'Cerrar comprobante', exact: true}).click();
  await page.getByRole('button', {name: 'Consultar historial', exact: true}).click();
  const tabla = tablaMov(page);
  await tabla.waitFor();
  const fila = tabla.locator('tbody tr').filter({hasText: code});
  assert.equal(await fila.count(), 1);
  assert.equal(await fila.getAttribute('data-direction'), 'entrada');
  assert.match(await fila.innerText(), /REMISIÓN N05 ERP/);
  await page.getByRole('button', {name: 'Ver recepción REMISIÓN N05 ERP', exact: true}).first().click();
  await comprobante(page).waitFor();
  assert.match(await comprobante(page).innerText(), new RegExp(code));
  // Cierre de sesión real desde Inventarios › Recepción, con el menú Cuenta del ERP (la página suelta se retiró el 2026-12-05):
  // cierra la sesión local y sigue al proveedor de identidad, que pide confirmar y regresa al inicio.
  await page.getByRole('button', {name: 'Cuenta'}).click();
  await page.getByRole('menuitem', {name: 'Cerrar sesión'}).click();
  await page.waitForURL(u => new URL(u).port === OIDC_PORT, {timeout: 15000});
  await page.locator('#kc-logout').click();
  await page.waitForURL(u => u.toString().startsWith(BASE), {timeout: 15000});
  await page.getByRole('button', {name: 'Iniciar sesión'}).waitFor({timeout: 15000});
  assert.equal(await region(page).count(), 0);
  assert.equal((await context.request.get(`${BASE}/api/v1/inventario/recepciones`)).status(), 401);
  assert.deepEqual(alm.errores, []);
  await context.close();
});
