// LIS-30 (David, 2026-11-20): Órdenes, Tablero de producción, Consumo UP y Diferencias pueden mostrar una foto de hasta 30 s.
// En pantalla: las cuatro dicen «Actualizado hace…» con la hora de la foto y la estación no. Si la lista estaba atrasada y otra
// sesión cambió lo que se veía, el comando de Diferencias o de Consumo UP recibe un 409: la pantalla lo dice, vuelve a leer la
// lista y no se escribe nada. Cada paso se comprueba en la base.
// MODIFICA datos: solo contra una base de PRUEBA, con el arnés aislado:
//   node dev/erp/entorno-prueba.mjs --caso lis30 --web 3028 --api 3128 --frescura-listas 30 -- node --test --test-concurrency=1 tests/erp-lis30-listas.e2e.mjs
// El arnés arranca la API con las listas exactas (0) salvo que se pida --frescura-listas: esta suite exige 30, el atraso real.
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import {chromium} from 'playwright';
import {owner, nuevaApp, cliente, sesion, capturarOrden, aprobarOrden} from '../apps/api/test-erp/helpers.js';

const env = process.env;
const DB = env.ERP_DB_NAME || '';
if (!/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(DB)) {
  throw new Error('Esta suite modifica datos: exige ERP_DB_NAME=innovatech_erp_local_test_<caso> (nunca la base de trabajo).');
}
if (!/^302[1-9]$/.test(env.ERP_WEB_PORT ?? '')) {
  throw new Error('Esta suite escribe datos: exige ERP_WEB_PORT 3021–3029 (la web del arnés aislado). 3020 es la aplicación de trabajo: su interfaz escribiría en la base de trabajo.');
}
if (env.ERP_PRUEBAS_FRESCURA_LISTAS !== '30') {
  throw new Error('Esta suite prueba el atraso real de las listas: córrala con el arnés y --frescura-listas 30.');
}
const BASE = `http://127.0.0.1:${env.ERP_WEB_PORT}`;
const OIDC_PORT = String(env.ERP_OIDC_PORT || 58091);
const db = new pg.Pool({host: '127.0.0.1', port: Number(env.ERP_DB_PORT || 55441), database: DB, user: 'innovatech_owner', password: 'innovatech_local_owner', max: 2});
const q = async (sql, params = []) => (await db.query(sql, params)).rows;
const AVISO = 'La lista cambió y se actualizó; revisa y vuelve a intentarlo.';
const EDAD = /^Actualizado hace (un momento|\d{1,2} s)$/;
let browser;
before(async () => {browser = await chromium.launch();});
after(async () => {await browser?.close(); await db.end(); await owner.end();});

async function login(usuario) {
  const context = await browser.newContext({viewport: {width: 1500, height: 950}, locale: 'es-MX'});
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
const comando = (page, path, body) => page.evaluate(async ({path, body}) => {
  const s = await (await fetch('/api/v1/session')).json();
  const r = await fetch(`/api/v1${path}`, {method: 'POST', headers: {'Content-Type': 'application/json', 'X-CSRF-Token': s.csrf_token,
    'Idempotency-Key': crypto.randomUUID()}, body: JSON.stringify(body)});
  return {status: r.status, body: await r.json().catch(() => null)};
}, {path, body});
const elegir = async (page, trigger, nombre) => {
  await trigger.click();
  await page.getByRole('option', {name: nombre}).first().click();
};
const edad = async locator => (await locator.getByTestId('actualizado-hace').innerText()).trim();
// Lote vigente, sin retención y con existencia libre del artículo en el almacén principal.
const lotesLibres = async (code, cantidad) => (await q(`SELECT b.lot_id FROM stock_balances b JOIN stock_lots l ON l.id=b.lot_id JOIN skus s ON s.id=b.sku_id
  JOIN warehouses w ON w.id=b.warehouse_id WHERE s.code=$1 AND w.code='ALMACEN-PRINCIPAL' AND b.on_hand>=$2::numeric AND l.expires_at>current_date+1
    AND NOT EXISTS(SELECT 1 FROM inventory_lot_holds h WHERE h.lot_id=b.lot_id AND h.released_at IS NULL) ORDER BY l.expires_at`, [code, cantidad])).map(r => r.lot_id);
// Peticiones de lectura de una lista hechas después de `desde` (marca de `vigilar`).
function vigilar(page, patron) {
  const vistas = [];
  page.on('request', r => {if (r.method() === 'GET' || r.method() === 'POST') {const u = new URL(r.url()); if (patron.test(u.pathname)) vistas.push(Date.now());}});
  return {desde: () => Date.now(), despuesDe: t => vistas.filter(x => x > t).length};
}

test('las cuatro listas dicen la edad de su foto; la estación no', async () => {
  const {context, page, errores} = await login('admin-lab');
  try {
    await page.goto(`${BASE}/?modulo=ordenes`);
    const pagOrdenes = page.getByLabel('Paginación de órdenes');
    await pagOrdenes.getByTestId('actualizado-hace').waitFor();
    assert.match(await edad(pagOrdenes), EDAD);

    await page.getByRole('button', {name: 'Producción'}).first().click();
    await page.locator('nav[aria-label="Vistas de Producción"] button[data-tab="tablero"]').click();
    await page.waitForSelector('section[aria-label^="Estación"]');
    const pagTablero = page.getByLabel('Paginación', {exact: true});
    await pagTablero.getByTestId('actualizado-hace').waitFor();
    assert.match(await edad(pagTablero), EDAD);

    await page.getByRole('button', {name: 'Inventarios'}).first().click();
    await page.getByTestId('inv-tab-consumo-pu').click();
    const pagConsumo = page.getByLabel('Paginación', {exact: true});
    await pagConsumo.getByText(/registros · Página 1/).waitFor();
    await pagConsumo.getByTestId('actualizado-hace').waitFor();
    assert.match(await edad(pagConsumo), EDAD);

    await page.getByTestId('inv-tab-diferencias').click();
    await page.getByTestId('dif-filtro-por_cerrar').click();
    await page.getByTestId('dif-csv').waitFor();
    await page.getByTestId('actualizado-hace').waitFor();
    assert.match(await edad(page), EDAD);

    // La estación lee siempre exacto (escaneo): no muestra edad de foto.
    await page.goto(`${BASE}/estacion`);
    await page.getByTestId('estacion-sin-registro').waitFor();
    assert.equal(await page.getByTestId('actualizado-hace').count(), 0);
    assert.deepEqual(errores, []);
  } finally {await context.close();}
});

test('Diferencias: si otra sesión cambió el pendiente, aceptar da el aviso, relee la lista y no registra nada', async () => {
  // OT-0013 (en flujo) prevé 6 g de porcelana opaca; con 5 g consumidos queda 1 g por cerrar.
  const [up] = await q("SELECT pu.id,pu.code,pu.work_id FROM production_units pu JOIN order_admin oa ON oa.order_id=pu.order_id WHERE oa.folio='OT-0013'");
  assert.ok(up, 'la semilla tiene OT-0013 en producción');
  const principal = (await q("SELECT id FROM warehouses WHERE code='ALMACEN-PRINCIPAL'"))[0].id;
  const tec = await login('tecnico');
  const coord = await login('coordinador');
  try {
    const [lote] = await lotesLibres('SKU-PORC-OPACA', '6');
    let r = await comando(tec.page, '/inventario/consumos', {unit_id: up.id, warehouse_id: principal, lines: [{lot_id: lote, quantity: '5'}]});
    assert.equal(r.status, 201, JSON.stringify(r.body));

    // Coordinación abre la línea y prepara la aceptación del menor consumo (pendiente 1 g).
    await coord.page.getByRole('button', {name: 'Inventarios'}).first().click();
    await coord.page.getByTestId('inv-tab-diferencias').click();
    await coord.page.getByTestId('dif-filtro-por_cerrar').click();
    await coord.page.locator('[data-testid="dif-fila"][data-linea="OT-0013|SKU-PORC-OPACA"]').click();
    await coord.page.getByTestId('dif-detalle').waitFor();
    assert.equal(await coord.page.getByTestId('dif-cantidad-pendiente').innerText(), '1 g');
    await coord.page.getByTestId('dif-aceptar').click();
    await coord.page.getByTestId('dif-motivo').fill('Capa de opaco más delgada (e2e LIS-30)');

    // Mientras tanto, el técnico (otra sesión) registra 0.5 g más: el pendiente que vio Coordinación ya no es el vigente.
    r = await comando(tec.page, '/inventario/consumos', {unit_id: up.id, warehouse_id: principal, lines: [{lot_id: lote, quantity: '0.5'}]});
    assert.equal(r.status, 201, JSON.stringify(r.body));

    const lecturas = vigilar(coord.page, /^\/api\/v1\/inventario\/diferencias$/);
    const t = lecturas.desde();
    await coord.page.getByTestId('dif-aceptar-enviar').click();
    await coord.page.getByText(AVISO).waitFor({timeout: 15000});
    for (let i = 0; i < 50 && !lecturas.despuesDe(t); i++) await coord.page.waitForTimeout(100);
    assert.ok(lecturas.despuesDe(t) > 0, 'tras el 409 la lista de Diferencias se volvió a leer');
    // La relectura trae el dato nuevo (quien recibe un 409 lee exacto): el pendiente pasa de 1 g a 0.5 g en pantalla.
    const pendiente = coord.page.locator('[data-testid="dif-fila"][data-linea="OT-0013|SKU-PORC-OPACA"]');
    let visto = '';
    for (let i = 0; i < 100 && !visto.includes('0.5 g'); i++) {visto = await pendiente.innerText().catch(() => ''); if (!visto.includes('0.5 g')) await coord.page.waitForTimeout(100);}
    assert.match(visto, /0\.5 g/, `la fila muestra el pendiente nuevo tras la relectura: ${visto}`);
    const difs = await q(`SELECT count(*)::int AS n FROM inventory_demand_differences d JOIN skus s ON s.id=d.sku_id WHERE d.work_id=$1 AND s.code='SKU-PORC-OPACA'`, [up.work_id]);
    assert.equal(difs[0].n, 0, 'el 409 no registró ninguna diferencia');
    assert.deepEqual(coord.errores, []);
    assert.deepEqual(tec.errores, []);
  } finally {await coord.context.close(); await tec.context.close();}
});

test('Consumo UP: si otra sesión retuvo el lote, registrar da el aviso, relee la lista y no registra nada', async () => {
  const [up] = await q("SELECT pu.id,pu.code,pu.work_id FROM production_units pu JOIN order_admin oa ON oa.order_id=pu.order_id WHERE oa.folio='OT-0013'");
  const tec = await login('tecnico');
  const admin = await login('admin-lab');
  try {
    await tec.page.getByRole('button', {name: 'Inventarios'}).first().click();
    await tec.page.getByTestId('inv-tab-consumo-pu').click();
    await tec.page.getByTestId('inv-consumo-abrir').click();
    await elegir(tec.page, tec.page.getByTestId('inv-consumo-up'), new RegExp(`^${up.code} · OT-0013`));
    await tec.page.getByTestId('inv-consumo-material-SKU-COCR').waitFor();
    await elegir(tec.page, tec.page.getByTestId('inv-consumo-sku-0'), /^SKU-COCR/);
    await tec.page.getByTestId('inv-consumo-lote-0').click();
    await tec.page.locator('[role="option"]:not([data-disabled])').filter({hasText: 'sugerido (vence primero)'}).click();
    await tec.page.getByTestId('inv-consumo-cantidad-0').fill('1');

    // Mientras tanto, Administración (otra sesión) bloquea los lotes libres de CoCr: el lote elegido ya no se puede consumir.
    const lotes = await lotesLibres('SKU-COCR', '1');
    assert.ok(lotes.length > 0);
    for (const lot_id of lotes) {
      const r = await comando(admin.page, '/inventario/retenciones', {lot_id, warehouse_id: null, kind: 'bloqueo', reason: 'Bloqueo concurrente (e2e LIS-30)'});
      assert.equal(r.status, 201, JSON.stringify(r.body));
    }
    const consumos = async () => (await q('SELECT count(*)::int AS n FROM inventory_consumptions WHERE work_id=$1', [up.work_id]))[0].n;
    const antes = await consumos();

    const lecturas = vigilar(tec.page, /^\/api\/v1\/inventario\/consumo-up\/lista\/consultas$/);
    const t = lecturas.desde();
    await tec.page.getByTestId('inv-consumo-registrar').click();
    await tec.page.getByText(AVISO).waitFor({timeout: 15000});
    for (let i = 0; i < 50 && !lecturas.despuesDe(t); i++) await tec.page.waitForTimeout(100);
    assert.ok(lecturas.despuesDe(t) > 0, 'tras el 409 la lista de Consumo UP se volvió a leer');
    assert.equal(await consumos(), antes, 'el 409 no registró consumo');
    assert.deepEqual(tec.errores, []);
    assert.deepEqual(admin.errores, []);
  } finally {await tec.context.close(); await admin.context.close();}
});

test('Tablero de producción: tras regresar una UP, su tarjeta cambia de columna con la respuesta del comando y la página no se vacía mientras llega la lectura exacta', async () => {
  const {context, page, errores} = await login('coordinador');
  try {
    await page.getByRole('button', {name: 'Producción'}).first().click();
    await page.locator('nav[aria-label="Vistas de Producción"] button[data-tab="tablero"]').click();
    await page.waitForSelector('section[aria-label^="Estación"] article');
    const candidatas = await q(`SELECT pu.code,pu.id,s.code AS estacion FROM production_units pu JOIN stations s ON s.id=pu.station_id
      WHERE pu.status='en_flujo' AND s.kind='operativa' AND pu.node_ordinal>1 ORDER BY pu.unit_number LIMIT 30`);
    let u = null;
    for (const c of candidatas) if (await page.locator(`article[aria-label="Unidad de Producción ${c.code}"]`).count()) {u = c; break;}
    assert.ok(u, 'hay en la primera página una UP en una estación operativa que se puede regresar');
    const card = page.locator(`article[aria-label="Unidad de Producción ${u.code}"]`);
    const columna = () => page.locator(`section[aria-label^="Estación"]:has(article[aria-label="Unidad de Producción ${u.code}"])`).getAttribute('aria-label');
    const antes = await columna();

    // La relectura de la lista se retiene: lo que se vea mientras tanto viene de la respuesta del comando.
    let retener = false, soltar;
    const liberada = new Promise(r => {soltar = r;});
    await page.route('**/api/v1/produccion/tablero/consultas', async route => {if (retener) await liberada; await route.continue();});
    retener = true;
    await card.getByRole('button', {name: `Más acciones para ${u.code}`}).click();
    await page.getByRole('menuitem', {name: /Regresar a estación/}).click();
    await page.locator('#ret-station').click(); await page.getByRole('option').first().click();
    await page.locator('#ret-type').click(); await page.getByRole('option', {name: 'Retrabajo'}).click();
    await page.locator('#ret-cause').click(); await page.getByRole('option', {name: 'Error de diseño'}).click();
    await page.getByRole('button', {name: 'Confirmar regreso'}).click();
    await page.waitForSelector(`text=${u.code} regresada`);
    const [destino] = await q('SELECT s.code,s.label FROM production_units pu JOIN stations s ON s.id=pu.station_id WHERE pu.id=$1', [u.id]);
    assert.notEqual(destino.code, u.estacion);
    await page.waitForFunction(({code, label}) => {
      const a = document.querySelector(`article[aria-label="Unidad de Producción ${code}"]`);
      return a?.closest('section[aria-label^="Estación"]')?.getAttribute('aria-label')?.includes(label);
    }, {code: u.code, label: destino.label}, {timeout: 5000});
    assert.notEqual(await columna(), antes);
    assert.equal(await page.getByText('Cargando página…').count(), 0, 'la página que se ve no se vacía mientras se relee');

    retener = false; soltar();
    await page.waitForTimeout(1500);
    assert.match(await columna(), new RegExp(destino.label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
    assert.deepEqual(errores, []);
  } finally {await context.close();}
});

test('Consumo UP: lo que entra sin pasar por esta API (otra réplica, un guion) aparece en la lista en 30 s o menos', async () => {
  const {context, page, errores} = await login('admin-lab');
  const pager = page.getByLabel('Paginación', {exact: true});
  // Hora de salida de cada lectura de la lista (alta del corte).
  const salidas = [];
  page.on('request', r => {if (r.method() === 'POST' && new URL(r.url()).pathname === '/api/v1/inventario/consumo-up/lista/consultas') salidas.push(Date.now());});
  const leer = async () => {
    const n = salidas.length;
    await page.goto(`${BASE}/`);
    await page.getByRole('button', {name: 'Inventarios'}).first().click();
    await page.getByTestId('inv-tab-consumo-pu').click();
    const texto = await pager.getByText(/registros · Página 1/).innerText();
    assert.ok(salidas.length > n, 'cada lectura pide su corte a la API');
    return {total: Number(texto.match(/^(\d+) registros/)[1]), salida: salidas[n]};
  };
  try {
    const antes = (await leer()).total;
    // Otra instancia de la aplicación, en este proceso: la API que sirve al navegador no ve estos comandos ni marca autor.
    const app = await nuevaApp();
    let esperado, escrito;
    try {
      const http = cliente(app), recepcion = await sesion('recepcion'), coordinador = await sesion('coordinador');
      const order = await capturarOrden(http, recepcion, {patient: 'Fuera de la API · SINTÉTICO',
        works: [{variant: 'Corona de zirconio · EJEMPLO', quantity: '1'}, {variant: 'Corona de zirconio · EJEMPLO', quantity: '1'}]});
      await aprobarOrden(http, coordinador, order.orderId, {incorporar: true});
      escrito = Date.now();
      // Lectura exacta en esa instancia (recién creada, sin foto): lo que la lista debe llegar a mostrar.
      const ref = await http.get(await sesion('admin'), '/api/v1/inventario/consumo-up');
      assert.equal(ref.status, 200);
      esperado = ref.body.items.length;
    } finally {await app.close();}
    assert.ok(esperado > antes, `la orden nueva agrega UP a Consumo (${antes} → ${esperado})`);
    let vista;
    for (let i = 0; i < 40; i++) {
      vista = await leer();
      // Lo que garantiza LIS-30: una lectura que sale 30 s o más después de la escritura ya no puede servir la foto vieja.
      if (vista.total !== esperado) {
        assert.ok(vista.salida - escrito < 30_000, `una lectura salida ${vista.salida - escrito} ms después de la escritura aún no veía las UP nuevas`);
      } else break;
      await page.waitForTimeout(1000);
    }
    assert.equal(vista.total, esperado, 'la lista mostró las UP nuevas');
    assert.deepEqual(errores, []);
  } finally {await context.close();}
});
