// Tiempos de producción por paso y por producto (187; decisión de David del 2026-10-18, docs/ERP-TIEMPOS-PRODUCCION-PLAN.md):
// Configuración → Estaciones y rutas → Tiempos de producción, con inicio de sesión real en Keycloak. Cada paso se comprueba
// en la base. Crea una ruta SINTÉTICA con sufijo único: no toca los tiempos de las rutas sembradas.
// MODIFICA datos: solo contra una base de PRUEBA, con el arnés aislado:
//   node dev/erp/entorno-prueba.mjs --caso tiempos_web --web 3022 --api 3122 -- node --test --test-concurrency=1 tests/erp-tiempos.e2e.mjs
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import {chromium} from 'playwright';

import {abrirModulo} from './_modulos.mjs';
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
async function abrirTiempos(page) {
  await abrirModulo(page, 'Configuración');
  await page.getByRole('complementary').filter({has: page.getByPlaceholder('Buscar configuración…')})
    .getByRole('button', {name: 'Estaciones y rutas', exact: true}).click();
  const region = page.getByRole('region', {name: 'Tiempos de producción'});
  await region.getByTestId('tabla-tiempos').waitFor();
  return region;
}

test('Tiempos de producción en pantalla: recuadro del laboratorio, rango por paso, «depende», cálculo y guardado', async () => {
  const s = await login('admin-lab');
  // Ruta de prueba en Fija: el primer paso con 30 min en el nodo (rutas anteriores a 187), los otros sin minutos.
  const [fija] = await q("SELECT id,label FROM production_lines WHERE code='fija'");
  const est = Object.fromEntries((await q("SELECT code,id FROM stations WHERE code IN ('diseno','calidad','entrega')")).map(r => [r.code, r.id]));
  const nombre = `Ruta de tiempos ${sufijo}`;
  const creada = await comando(s.page, '/produccion/rutas', {name: nombre, line_id: fija.id, variant: 'Prueba de navegador · SINTÉTICA',
    nodes: [{label: 'Diseño CAD', station_id: est.diseno, node_type: 'obligatorio', estimated_minutes: 30},
      {label: 'Inspección final', station_id: est.calidad, node_type: 'obligatorio', estimated_minutes: null},
      {label: 'Entrega', station_id: est.entrega, node_type: 'obligatorio', estimated_minutes: null}]});
  assert.equal(creada.status, 201, JSON.stringify(creada.body));
  const [ruta] = await q('SELECT id,code FROM production_routes WHERE id=$1', [creada.body.route_id]);

  let region = await abrirTiempos(s.page);
  assert.match(await s.page.getByTestId('aviso-datos-tiempos').innerText(), /los da el laboratorio/);
  await region.getByLabel('Línea', {exact: true}).selectOption({label: fija.label});
  await region.getByLabel('Ruta', {exact: true}).selectOption(ruta.id);
  // Sin juego guardado: el paso muestra los minutos de su nodo; los demás, sin dato.
  const fila = code => region.getByTestId(`paso-${code}`);
  assert.equal(await region.getByLabel('Máximo de Diseño CAD', {exact: true}).inputValue(), '30');
  assert.match(await fila('inspeccion-final').innerText(), /sin dato/);
  assert.match(await region.innerText(), /2 de 3 pasos sin tiempo/);

  await region.getByLabel('Mínimo de Diseño CAD', {exact: true}).fill('1');
  await region.getByLabel('Unidad de mínimo de diseño cad', {exact: true}).selectOption('h');
  await region.getByLabel('Máximo de Diseño CAD', {exact: true}).fill('2');
  await region.getByLabel('Unidad de máximo de diseño cad', {exact: true}).selectOption('h');
  await region.getByLabel('Inspección final depende', {exact: true}).check();
  await region.getByLabel('Nota de Inspección final', {exact: true}).fill('Depende de la actividad');
  await region.getByLabel('Máximo de Entrega', {exact: true}).fill('1');
  await region.getByLabel('Unidad de máximo de entrega', {exact: true}).selectOption('dia');
  assert.match(await fila('diseno-cad').innerText(), /2 h/, 'para calcular se usa el máximo');
  const jornada = await s.page.evaluate(async () => (await (await fetch('/api/v1/produccion/tiempos')).json()).jornada_horas);
  if (jornada) assert.match(await fila('entrega').innerText(), new RegExp(`${Number(jornada)} h`), 'un día vale una jornada');
  await region.getByRole('button', {name: 'Guardar tiempos'}).click();
  await s.page.locator('[data-sonner-toast]').getByText('Tiempos guardados').first().waitFor();

  const pasos = await q(`SELECT st.node_code,st.min_value::text AS min,st.min_unit,st.max_value::text AS max,st.max_unit,st.depends,st.note
    FROM production_step_times st JOIN production_time_sets t ON (t.laboratory_id,t.id)=(st.laboratory_id,st.set_id)
    WHERE t.route_id=$1 AND t.catalog_item_id IS NULL ORDER BY st.node_code`, [ruta.id]);
  assert.deepEqual(pasos.map(p => [p.node_code, p.min, p.min_unit, p.max, p.max_unit, p.depends, p.note]), [
    ['diseno-cad', '1.00', 'h', '2.00', 'h', false, null],
    ['entrega', null, null, '1.00', 'dia', false, null],
    ['inspeccion-final', null, null, null, null, true, 'Depende de la actividad'],
  ]);
  const [bitacora] = await q("SELECT count(*)::int AS n FROM audit_entries WHERE entity_id=$1 AND action='tiempos_guardados'", [ruta.id]);
  assert.equal(bitacora.n, 1);

  // Tras recargar, los tiempos vuelven del servidor; «depende» sin número sigue sin tiempo para calcular.
  await s.page.reload();
  await s.page.waitForSelector('[data-testid="aviso-entorno"]', {timeout: 30000});
  region = await abrirTiempos(s.page);
  await region.getByLabel('Línea', {exact: true}).selectOption({label: fija.label});
  await region.getByLabel('Ruta', {exact: true}).selectOption(ruta.id);
  assert.equal(await region.getByLabel('Mínimo de Diseño CAD', {exact: true}).inputValue(), '1');
  assert.equal(await region.getByLabel('Unidad de máximo de diseño cad', {exact: true}).inputValue(), 'h');
  assert.equal(await region.getByLabel('Inspección final depende', {exact: true}).isChecked(), true);
  assert.match(await fila('inspeccion-final').innerText(), /sin dato/);
  assert.equal(await region.getByRole('button', {name: 'Guardar tiempos'}).isDisabled(), true, 'sin cambios no hay nada que guardar');
  assert.deepEqual(s.errores, []);
  await s.context.close();
});
