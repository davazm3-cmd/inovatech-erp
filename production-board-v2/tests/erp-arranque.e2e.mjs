// Bloque 1 de la fase 17 (decisiones de David del 2026-10-04): recorrido de interfaz con inicio de sesión real en Keycloak.
//  · D11: Configuración explica cada método de costeo antes de capturar (el laboratorio elige; valor inicial promedio ponderado).
//  · Requisito de David: cada pantalla que depende de datos que solo da el laboratorio lo avisa con un recuadro.
//  · D17: Almacén valida un CSV de carga inicial (un lote «no caduca» por su categoría, D18) y lo carga; queda en el historial.
//  · D15: Almacén corrige parte de esa captura desde Movimientos; el contramovimiento queda como «Corrección».
// Cada paso se comprueba en la base.
// MODIFICA datos: solo contra una base de PRUEBA, con el arnés aislado:
//   node dev/erp/entorno-prueba.mjs --caso arranque --web 3027 --api 3127 -- node --test --test-concurrency=1 tests/erp-arranque.e2e.mjs
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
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
const sufijo = Date.now().toString(36).slice(-5).toUpperCase();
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
const comando = (page, path, body) => page.evaluate(async ({path, body}) => {
  const s = await (await fetch('/api/v1/session')).json();
  const r = await fetch(`/api/v1${path}`, {method: 'POST', headers: {'Content-Type': 'application/json', 'X-CSRF-Token': s.csrf_token,
    'Idempotency-Key': crypto.randomUUID()}, body: JSON.stringify(body)});
  return {status: r.status, body: await r.json().catch(() => null)};
}, {path, body});
const categoria = (page, nombre) => page.getByRole('complementary').filter({has: page.getByPlaceholder('Buscar configuración…')})
  .getByRole('button', {name: nombre, exact: true}).click();

test('Bloque 1 en pantalla: nota del costeo, recuadros de datos del laboratorio, carga inicial validada y cargada, y corrección de esa captura', async () => {
  // 1. Configuración: la nota del método de costeo y los recuadros de datos que da el laboratorio.
  let s = await login('admin-lab');
  await abrirModulo(s.page, 'Configuración');
  await categoria(s.page, 'Inventarios y almacenes');
  const nota = s.page.getByRole('region', {name: 'Método de costeo'}).getByTestId('nota-costeo');
  await nota.waitFor();
  const texto = await nota.innerText();
  assert.match(texto, /Elige el método antes de empezar a capturar/);
  // B5 (David, 2026-12-05): ninguna nota explica cómo se calcula cada método; solo queda la línea de uso.
  assert.doesNotMatch(texto, /cada artículo tiene un solo costo promedio|existencia ×|Ejemplo:/);
  for (const id of ['caducidad', 'reutilizacion', 'motivos-merma', 'almacenes']) await s.page.getByTestId(`aviso-datos-${id}`).waitFor();
  await s.page.getByRole('region', {name: 'Caducidad de lotes'}).getByText('Categorías que no caducan').waitFor();
  await categoria(s.page, 'Calidad y checklist');
  await s.page.getByTestId('aviso-datos-requisitos-tecnicos').waitFor();
  await categoria(s.page, 'Estaciones y rutas');
  await s.page.getByTestId('aviso-datos-motivos-consumo-adicional').waitFor();
  await categoria(s.page, 'Usuarios, roles y permisos');
  assert.match(await s.page.getByTestId('aviso-datos-roles').innerText(), /Revisión técnica de diferencias de material/);
  assert.deepEqual(s.errores, []);
  await s.context.close();

  // 2. Carga inicial (Almacén): dos artículos nuevos; el de aleaciones sin caducidad («no caduca» por su categoría, semilla).
  //    AUD-22: Almacén no envía costos; sin costo de referencia, los dos lotes quedan sin costo y la vista previa lo avisa.
  s = await login('almacen');
  const codigos = [`ART-${sufijo}-A`, `ART-${sufijo}-B`];
  for (const [code, cat] of [[codigos[0], 'acrilicos'], [codigos[1], 'aleaciones']]) {
    const r = await comando(s.page, '/inventario/articulos', {code, name: `Artículo de arranque ${code} · SINTÉTICO`, unit: 'g', category_code: cat});
    assert.equal(r.status, 201, JSON.stringify(r.body));
  }
  const [fecha] = (await q("SELECT ((clock_timestamp() AT TIME ZONE 'America/Mexico_City')::date+300)::text AS d")).map(x => x.d);
  const csv = `articulo,almacen,lote,caducidad,cantidad,costo_unitario,documento\r\n${codigos[0]},ALMACEN-PRINCIPAL,L-${sufijo}-1,${fecha},12,,FAC-${sufijo}\r\n`
    + `${codigos[1]},ALMACEN-PRINCIPAL,L-${sufijo}-2,,4,,\r\n`;
  await abrirModulo(s.page, 'Inventarios');
  await abrirVistaInventarios(s.page, 'carga-inicial');
  assert.match(await s.page.getByTestId('aviso-datos-carga-inicial').innerText(), /lo da el laboratorio/);
  await s.page.getByTestId('inv-carga-referencia').fill(`Inventario físico ${sufijo}`);
  await s.page.getByTestId('inv-carga-archivo').setInputFiles({name: 'existencias.csv', mimeType: 'text/csv', buffer: Buffer.from(csv, 'utf8')});
  await s.page.getByTestId('inv-carga-validar').click();
  await s.page.getByTestId('inv-carga-resumen').waitFor();
  assert.match(await s.page.getByTestId('inv-carga-resumen').innerText(), /2 líneas · 0 con errores/);
  assert.deepEqual(await s.page.getByTestId('inv-carga-linea').evaluateAll(f => f.map(x => x.dataset.estado)), ['aviso', 'aviso']);
  assert.match(await s.page.getByTestId('inv-carga-linea').nth(1).innerText(), /No caduca[\s\S]*Desconocido/);
  await s.page.getByTestId('inv-carga-cargar').click();
  await s.page.waitForSelector('text=/CI-\\d{5}: 2 líneas cargadas/', {timeout: 15000});
  const [carga] = await q('SELECT h.id,h.line_count FROM inventory_initial_loads h WHERE h.reference=$1', [`Inventario físico ${sufijo}`]);
  assert.equal(carga?.line_count, 2);
  const lineas = await q(`SELECT l.code AS lote,l.expires_at::text AS e,x.unit_cost::text AS c,x.movement_id FROM inventory_initial_load_lines x
    JOIN stock_lots l ON l.id=x.lot_id WHERE x.load_id=$1 ORDER BY x.line`, [carga.id]);
  assert.deepEqual(lineas.map(l => [l.e === 'infinity', l.c]), [[false, null], [true, null]]);
  await s.page.getByTestId('inv-carga-historial-fila').first().waitFor();

  // 3. Corrección (D15): se cargaron 12 g de más 2; desde Movimientos se corrigen 2 con su motivo.
  await abrirVistaInventarios(s.page, 'movimientos');
  await s.page.getByPlaceholder('Buscar artículo, lote, orden, trabajo, responsable…').fill(`L-${sufijo}-1`);
  const fila = s.page.getByTestId('inv-mov-fila').filter({hasText: `L-${sufijo}-1`}).first();
  await fila.waitFor();
  assert.match(await fila.innerText(), /\+\s*Carga inicial[\s\S]*CI-\d{5} · carga inicial/);
  await fila.getByTestId('inv-mov-corregir').click();
  await s.page.getByTestId('inv-corregir').getByText(/Se puede corregir hasta 12/).waitFor();
  await s.page.getByTestId('inv-corregir-cantidad').fill('2');
  await s.page.getByPlaceholder('Qué se capturó mal y qué es lo correcto…').fill('Se contaron 2 g de más en el inventario físico (prueba)');
  await s.page.getByTestId('inv-corregir-enviar').click();
  await s.page.waitForSelector('text=/COR-\\d{5}: Carga inicial corregida en 2/', {timeout: 15000});
  const [cor] = await q('SELECT kind,quantity::text AS q FROM inventory_capture_corrections WHERE original_movement_id=$1', [lineas[0].movement_id]);
  assert.deepEqual([cor?.kind, cor?.q], ['carga_inicial', '2.0000']);
  const saldo = (await q(`SELECT sum(b.on_hand)::text AS q FROM stock_balances b JOIN stock_lots l ON l.id=b.lot_id WHERE l.code=$1`, [`L-${sufijo}-1`]))[0].q;
  assert.equal(saldo, '10.0000');
  await s.page.getByTestId('inv-mov-fila').filter({hasText: /COR-\d{5} · corrección/}).first().waitFor();
  assert.match(await s.page.getByTestId('inv-mov-fila').filter({hasText: /COR-\d{5} · corrección/}).first().innerText(), /±\s*Corrección/);
  assert.deepEqual(s.errores, []);
  await s.context.close();
});
