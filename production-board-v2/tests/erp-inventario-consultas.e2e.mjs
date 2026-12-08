// Consultas y exportaciones de Inventarios (fase 13; seguimiento de la auditoría C11.15, C11.03, C1.12, DEF-INV-10 d–e):
// recorrido de interfaz con inicio de sesión real en Keycloak. Almacén exporta existencias, kardex (con rango de días) y
// valor por artículo; consulta el saldo a una fecha y lo exporta; ve la cobertura del artículo y el tiempo de entrega en el
// reorden, y adjunta una ficha al artículo. Cada descarga se lee y se compara con la base.
// MODIFICA datos (un adjunto): solo contra una base de PRUEBA, con el arnés aislado:
//   node dev/erp/entorno-prueba.mjs --caso consultas --web 3028 --api 3128 -- node --test --test-concurrency=1 tests/erp-inventario-consultas.e2e.mjs
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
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
let browser;
before(async () => {browser = await chromium.launch();});
after(async () => {await browser?.close(); await db.end();});

async function login(usuario) {
  const context = await browser.newContext({viewport: {width: 1500, height: 950}, locale: 'es-MX', acceptDownloads: true});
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
// Descarga que dispara `accion` y su contenido (UTF-8 con BOM).
async function descargar(page, accion) {
  const [d] = await Promise.all([page.waitForEvent('download'), accion()]);
  const texto = await readFile(await d.path(), 'utf8');
  assert.ok(texto.startsWith('\uFEFF'), 'UTF-8 con BOM');
  return {nombre: d.suggestedFilename(), lineas: texto.slice(1).split('\r\n').filter(Boolean)};
}
const dia = async d => (await q("SELECT ((clock_timestamp() AT TIME ZONE 'America/Mexico_City')::date+$1::int)::text AS d", [d]))[0].d;

// DEC-5 (David, 2026-10-05): en la semilla de desarrollo solo el usuario recepcion tiene el rol «Pagos y costos». Esta prueba exporta el valor del inventario,
// así que el administrador se lo da a Almacén (como en Configuración → Usuarios) y se lo quita al terminar.
const ALMACEN = 'a0000000-0000-4000-8000-000000000005';
test('Almacén exporta existencias, kardex, valor y saldo a una fecha; ve cobertura y entrega en el reorden; adjunta la ficha de un artículo', async () => {
  await q("INSERT INTO user_roles(laboratory_id,user_id,role_id) SELECT laboratory_id,$1,id FROM roles WHERE label='Pagos y costos' ON CONFLICT DO NOTHING", [ALMACEN]);
  const {context, page, errores} = await login('almacen');
  await abrirModulo(page, 'Inventarios');

  // Existencias › Por artículo (auditoría de UX, A2): columna «Disponible», desglose al enfocar y filtro «Bajo mínimo».
  await abrirVistaInventarios(page, 'catalogo');
  await page.getByTestId('inv-art-tarjeta').first().waitFor();
  await page.getByRole('columnheader', {name: 'Disponible'}).waitFor();
  // SKU-COLORANTE trae un lote vencido con existencia (semilla): su cifra lleva desglose con lo caducado.
  const filaColorante = page.getByRole('row').filter({has: page.locator('.font-mono', {hasText: /^SKU-COLORANTE$/})});
  const cifra = filaColorante.getByTestId('inv-art-disponible');
  await cifra.waitFor();
  assert.equal(await page.getByTestId('inv-art-desglose').count(), 0, 'el desglose no está abierto de entrada');
  await cifra.focus();
  const desglose = page.getByTestId('inv-art-desglose');
  await desglose.waitFor();
  assert.equal(await desglose.getAttribute('role'), 'tooltip');
  assert.match(await desglose.innerText(), /Caducado/);
  await page.keyboard.press('Escape');
  await desglose.waitFor({state: 'detached'});
  // Filtro «Bajo mínimo»: deja solo filas con la marca (o el vacío) y se quita al volver a pulsarlo.
  const filtro = page.getByTestId('inv-art-filtro-bajo-minimo');
  const totalFilas = await page.getByTestId('inv-art-tarjeta').count();
  const n = Number((await filtro.innerText()).match(/Bajo mínimo · (\d+)/)?.[1]);
  assert.ok(Number.isInteger(n), 'el filtro muestra su conteo');
  assert.equal(await page.getByTestId('inv-art-bajo-minimo').count(), n);
  assert.equal(await filtro.getAttribute('aria-pressed'), 'false');
  await filtro.click();
  assert.equal(await filtro.getAttribute('aria-pressed'), 'true');
  if (n > 0) {
    assert.equal(await page.getByTestId('inv-art-tarjeta').count(), n, 'solo quedan los artículos bajo mínimo');
    assert.equal(await page.getByTestId('inv-art-bajo-minimo').count(), n);
    for (const tono of await page.getByTestId('inv-art-bajo-minimo').evaluateAll(els => els.map(e => e.getAttribute('data-tono')))) assert.ok(['naranja', 'rojo'].includes(tono), tono);
  } else {
    await page.getByText('Ningún artículo coincide con los filtros').waitFor();
  }
  await filtro.click();
  assert.equal(await filtro.getAttribute('aria-pressed'), 'false');
  assert.equal(await page.getByTestId('inv-art-tarjeta').count(), totalFilas, 'quitar el filtro devuelve todos los artículos');

  // Existencias: el CSV trae una fila por posición vigente y, con permiso de costos, el valor.
  await abrirVistaInventarios(page, 'por-ubicacion');
  await page.getByTestId('inv-existencia-fila').first().waitFor();
  let csv = await descargar(page, () => page.getByTestId('inv-existencias-csv').click());
  assert.match(csv.nombre, /^existencias-\d{4}-\d{2}-\d{2}\.csv$/);
  assert.ok(csv.lineas[0].startsWith('Código,Artículo,Unidad,Lote,Vence,Almacén') && csv.lineas[0].includes('Valor'), csv.lineas[0]);
  const [pos] = await q('SELECT count(*)::int AS n FROM stock_balances WHERE on_hand>0');
  assert.equal(csv.lineas.length - 1, pos.n);

  // Movimientos: el rango de días filtra la vista y la exportación.
  await abrirVistaInventarios(page, 'movimientos');
  const desde = await dia(-7);
  await page.getByTestId('inv-mov-desde').fill(desde);
  csv = await descargar(page, () => page.getByTestId('inv-kardex-csv').click());
  assert.match(csv.nombre, /^kardex-\d{4}-\d{2}-\d{2}\.csv$/);
  assert.ok(csv.lineas[0].startsWith('Fecha y hora,Tipo,Código,Artículo,Lote,Almacén,Cantidad'), csv.lineas[0]);
  const [mov] = await q(`SELECT count(*)::int AS n FROM stock_movements WHERE created_at>=($1::date::timestamp AT TIME ZONE 'America/Mexico_City')`, [desde]);
  assert.equal(csv.lineas.length - 1, mov.n);
  assert.ok(csv.lineas.slice(1).every(l => l.slice(0, 10) >= desde), 'solo movimientos desde el día elegido');

  // Valor inventario: valor por artículo.
  await abrirVistaInventarios(page, 'valor');
  csv = await descargar(page, () => page.getByTestId('inv-valor-csv').click());
  assert.match(csv.nombre, /^valor-inventario-\d{4}-\d{2}-\d{2}\.csv$/);
  assert.equal(csv.lineas.length - 1, (await q('SELECT count(*)::int AS n FROM skus'))[0].n);

  // Reportes → saldo a una fecha (ayer): la tabla y el CSV coinciden con el libro al cierre del día.
  await abrirVistaInventarios(page, 'solo-reportes');
  const ayer = await dia(-1);
  await page.getByTestId('inv-saldos-fecha-dia').fill(ayer);
  await page.getByTestId('inv-saldos-resumen').waitFor();
  const [saldo] = await q(`SELECT count(*)::int AS n FROM (SELECT 1 FROM stock_movements WHERE created_at<(($1::date+1)::timestamp AT TIME ZONE 'America/Mexico_City')
    GROUP BY sku_id,lot_id,warehouse_id HAVING sum(quantity)<>0) x`, [ayer]);
  assert.match(await page.getByTestId('inv-saldos-resumen').innerText(), new RegExp(`^${saldo.n} posición`));
  csv = await descargar(page, () => page.getByTestId('inv-saldos-csv').click());
  assert.equal(csv.nombre, `saldos-al-${ayer}.csv`);
  assert.equal(csv.lineas.length - 1, saldo.n);

  // Reorden: cobertura del artículo y tiempo de entrega del proveedor habitual (solo informan).
  await abrirVistaInventarios(page, 'reorden');
  await page.getByTestId('inv-reorden-fila').first().waitFor();
  const [conEntrega] = await q(`SELECT count(*)::int AS n FROM inventory_reorder_points rp JOIN inventory_sku_profiles sp ON (sp.laboratory_id,sp.sku_id)=(rp.laboratory_id,rp.sku_id)
    JOIN inventory_suppliers s ON (s.laboratory_id,s.id)=(sp.laboratory_id,sp.default_supplier_id) WHERE rp.active AND s.lead_time_days IS NOT NULL`);
  assert.equal(await page.getByTestId('inv-reorden-cobertura').filter({hasText: 'Entrega:'}).count(), conEntrega.n);

  // Ficha del artículo: Almacén (inventario.configurar) adjunta un documento.
  await abrirVistaInventarios(page, 'por-ubicacion');
  const fila = page.getByTestId('inv-existencia-fila').first();
  const codigo = await fila.locator('.font-mono').first().innerText();
  await fila.locator('button').first().click();
  // La ficha abre en «Existencias»; los documentos adjuntos están en «Datos» (SPEC-INVENTARIOS RI-20).
  await page.getByTestId('inv-art-apartado-datos').click();
  const png = Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010802000000907753de0000000c4944415408d763f8cfc000000301010018dd8db40000000049454e44ae426082', 'hex');
  await page.getByTestId('inv-evidencia-articulo').setInputFiles({name: 'ficha-e2e.png', mimeType: 'image/png', buffer: png});
  await page.waitForSelector('text=Evidencia «ficha-e2e.png» adjuntada');
  const [adj] = await q(`SELECT a.entity FROM attachments a JOIN skus s ON s.id=a.entity_id WHERE a.entity='articulo' AND s.code=$1 AND a.file_name='ficha-e2e.png'`, [codigo]);
  assert.equal(adj?.entity, 'articulo');

  assert.deepEqual(errores, []);
  await context.close();
  await q("DELETE FROM user_roles WHERE user_id=$1 AND role_id=(SELECT id FROM roles WHERE label='Pagos y costos')", [ALMACEN]);
});
