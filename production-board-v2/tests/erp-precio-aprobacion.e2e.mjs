// Grupo de precio (decisiones de David del 2026-10-06 tras la revisión de la etapa 3), en el navegador con inicio de sesión
// real en Keycloak:
//  · AUD-24 (R6; TRV-05): «Imprimir / PDF» del listado de órdenes sale sin la columna Paciente a quien no tiene
//    `ordenes.exportar_pacientes`, como el CSV; con el permiso, con ella. La hoja de una orden no cambia (erp-browser).
//  · AUD-27 y AUD-28 (R5 y R7): en la revisión, el diálogo dice qué concepto no tiene precio junto al importe manual; con
//    importe 0 y motivo la orden se aprueba sin cargo; un importe negativo o con más de dos decimales no se envía.
//  · El aviso de la aprobación dice el importe del cargo solo a quien ve la economía de las órdenes (SPEC §3.3.1; H-07).
// MODIFICA datos: solo contra una base de PRUEBA, con el arnés aislado:
//   node dev/erp/entorno-prueba.mjs --caso precio_nav --web 3025 --api 3125 -- node --test --test-concurrency=1 tests/erp-precio-aprobacion.e2e.mjs
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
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
// Comando y lectura con la sesión del navegador (CSRF + clave de idempotencia), para preparar datos.
const comando = (page, path, body) => page.evaluate(async ({path, body}) => {
  const s = await (await fetch('/api/v1/session')).json();
  const r = await fetch(`/api/v1${path}`, {method: 'POST', headers: {'Content-Type': 'application/json', 'X-CSRF-Token': s.csrf_token, 'Idempotency-Key': crypto.randomUUID()},
    body: JSON.stringify(body)});
  return {status: r.status, body: await r.json().catch(() => null)};
}, {path, body});
const lectura = (page, path) => page.evaluate(async (p) => {
  const r = await fetch(`/api/v1${p}`);
  return {status: r.status, body: await r.json().catch(() => null)};
}, path);
async function abrirOrden(page, folio) {
  await page.getByPlaceholder('Buscar orden, paciente o dentista…').fill(folio);
  await page.locator('table tbody tr').filter({hasText: folio}).first().click();
  await page.getByRole('dialog').filter({hasText: folio}).getByText('Progreso productivo').first().waitFor({timeout: 20000});
}
// Una orden en revisión, de un cliente activo y con un solo trabajo vigente (semilla).
const ordenEnRevision = async () => (await q(`SELECT oa.order_id AS id,oa.folio,h.patient_reference AS paciente FROM order_admin oa JOIN orders o ON o.id=oa.order_id
  JOIN order_header_versions h ON (h.order_id,h.header_revision)=(o.id,o.header_revision) JOIN customer_profiles cp ON cp.customer_id=o.customer_id
  WHERE oa.review_status='en_revision' AND cp.status='activo' AND (SELECT count(*) FROM works w WHERE w.order_id=o.id AND w.retired_at IS NULL)=1
  ORDER BY oa.folio_number LIMIT 1`))[0];

test('AUD-24 · «Imprimir / PDF» del listado: sin ordenes.exportar_pacientes, sin la columna Paciente ni el nombre; con el permiso, con ellos', async () => {
  const orden = await ordenEnRevision();
  assert.ok(orden, 'una orden en revisión en la semilla');
  for (const [usuario, conPaciente] of [['coordinador', false], ['admin-lab', true]]) {
    const {context, page, errores} = await login(usuario);
    await page.getByPlaceholder('Buscar orden, paciente o dentista…').fill(orden.folio);
    await page.locator('table tbody tr').filter({hasText: orden.folio}).first().waitFor();
    // En pantalla el nombre sigue a la vista de quien lee órdenes (CLI-05).
    assert.equal(await page.locator('table tbody tr').filter({hasText: orden.paciente}).count() > 0, true, `${usuario}: el paciente se ve en pantalla`);
    await page.getByRole('button', {name: 'Exportar'}).click();
    const opcion = page.getByTestId('ordenes-imprimir-listado');
    assert.equal((await opcion.innerText()).trim(), conPaciente ? 'Imprimir / PDF (filtro actual)' : 'Imprimir / PDF (filtro actual, sin paciente)');
    const [listado] = await Promise.all([page.waitForEvent('popup'), opcion.click()]);
    await listado.waitForLoadState();
    const cabecera = await listado.locator('th').allInnerTexts();
    const texto = await listado.locator('body').innerText();
    assert.ok(texto.includes(orden.folio), 'el listado impreso respeta el filtro actual');
    assert.equal(cabecera.includes('Paciente'), conPaciente, `${usuario}: columna Paciente ${conPaciente ? 'presente' : 'ausente'}: ${cabecera.join(', ')}`);
    assert.equal(texto.includes(orden.paciente), conPaciente, `${usuario}: el nombre del paciente ${conPaciente ? 'sí' : 'no'} viaja en el documento`);
    await listado.close();
    if (!conPaciente) await page.getByText('Listado sin la columna Paciente').first().waitFor();
    assert.deepEqual(errores, []);
    await context.close();
  }
});

test('AUD-27 y AUD-28 · revisión con un concepto sin precio: el diálogo lo nombra junto al importe manual; con 0 y motivo se aprueba sin cargo', async () => {
  const orden = await ordenEnRevision();
  const adm = await login('admin-lab');
  // Preparación (comando real retirarPrecio): el único trabajo de la orden pierde su precio en la lista que cotiza.
  const cot = (await lectura(adm.page, `/tablero/ordenes/${orden.id}/cotizacion`)).body;
  const [linea] = cot.pricing.lines;
  const [fila] = await q('SELECT revision::text AS revision FROM price_list_items WHERE price_list_id=$1 AND catalog_item_id=$2', [cot.pricing.price_list_id, linea.catalog_item_id]);
  const retiro = await comando(adm.page, '/configuracion/precios/retiro', {reason: 'Faltante para probar AUD-27 y AUD-28 (e2e)',
    retiros: [{price_list_id: cot.pricing.price_list_id, catalog_item_id: linea.catalog_item_id, expected_revision: fila.revision}]});
  assert.equal(retiro.status, 200, JSON.stringify(retiro.body));
  // El concepto se nombra por su variante y su trabajo, como en el rechazo PRECIOS_PENDIENTES y en la bitácora.
  const sinPrecio = `Sin precio: ${linea.display_name} (trabajo ${linea.position})`;

  // Sin economía (Coordinación revisa): ve qué concepto no tiene precio, sin importes ni la opción de importe manual. AUD-55
  // (2026-10-07): «Aprobar orden» queda deshabilitado con la explicación (tests/erp-pantallas-aud53-55.e2e.mjs).
  const coord = await login('coordinador');
  await abrirOrden(coord.page, orden.folio);
  await coord.page.getByRole('button', {name: 'Revisar'}).click();
  const avisoCoord = coord.page.getByRole('dialog').getByTestId('aprobacion-sin-precio');
  await avisoCoord.waitFor();
  assert.equal((await avisoCoord.innerText()).trim(),
    `Falta el precio de ${linea.display_name} (trabajo ${linea.position}): lo aprueba quien ve la economía (importe manual) o se agrega a la lista`);
  assert.equal(await coord.page.getByRole('dialog').getByRole('button', {name: 'Aprobar orden'}).isDisabled(), true);
  assert.equal(await coord.page.getByTestId('aprobacion-importe-manual').count(), 0, 'sin economía no fija importes');
  assert.deepEqual(coord.errores, []);
  await coord.context.close();

  // Con economía (Administración): la lista de conceptos sin precio y, junto a ella, el importe manual.
  await abrirOrden(adm.page, orden.folio);
  await adm.page.getByRole('button', {name: 'Revisar'}).click();
  const dialogo = adm.page.getByRole('dialog').filter({hasText: 'Fecha compromiso'});
  const caja = dialogo.getByTestId('aprobacion-sin-precio');
  await caja.waitFor();
  await caja.getByText(sinPrecio, {exact: true}).waitFor();
  await caja.getByTestId('aprobacion-importe-manual').click();
  const importe = caja.getByLabel('Importe manual', {exact: true});
  await caja.getByLabel('Motivo del importe manual').fill('Sin cargo mientras se captura el precio (e2e AUD-27)');
  await dialogo.getByText('Incorporar a producción al aprobar').click();
  const aprobar = dialogo.getByRole('button', {name: 'Aprobar orden'});
  // Negativos: con signo o con más de dos decimales no se envía (el servidor también los rechaza con 422).
  for (const malo of ['-1', '0.004', '12.345']) {
    await importe.fill(malo);
    await caja.getByText('Importe de 0 o más, sin signo y con hasta 2 decimales.').waitFor();
    assert.equal(await aprobar.isDisabled(), true, malo);
  }
  await importe.fill('0');
  assert.match(await caja.getByTestId('aprobacion-sin-cargo').innerText(), /Con importe 0 la orden se aprueba sin cargo/);
  await aprobar.click();
  await adm.page.getByText(`${orden.folio} aprobada`).first().waitFor({timeout: 15000});
  await adm.page.getByText('Sin cargo (importe manual 0)').first().waitFor();
  const [despues] = await q(`SELECT oa.review_status,oa.amount::text AS amount,oa.amount_source,(SELECT count(*)::int FROM charges c WHERE c.order_id=oa.order_id) AS cargos,
    (SELECT a.data FROM audit_entries a WHERE a.entity_id=oa.order_id AND a.action='orden_aprobada') AS bitacora FROM order_admin oa WHERE oa.order_id=$1`, [orden.id]);
  assert.deepEqual([despues.review_status, despues.amount, despues.amount_source, despues.cargos], ['revisada_conforme', '0.00', 'manual', 0]);
  assert.deepEqual([despues.bitacora.amount, despues.bitacora.manual_reason], ['0', 'Sin cargo mientras se captura el precio (e2e AUD-27)']);
  assert.deepEqual(adm.errores, []);
  await adm.context.close();
});

test('aviso de la aprobación: sin la economía de las órdenes nombra el cargo sin su importe; con ella, con su importe (SPEC §3.3.1; H-07)', async () => {
  // Dos órdenes en revisión con todos sus precios: la de la prueba anterior ya se aprobó (y su variante perdió el precio).
  const adm = await login('admin-lab');
  const conPrecios = [];
  for (const o of await q(`SELECT oa.order_id AS id,oa.folio FROM order_admin oa JOIN orders o ON o.id=oa.order_id
    JOIN customer_profiles cp ON cp.customer_id=o.customer_id WHERE oa.review_status='en_revision' AND cp.status='activo' ORDER BY oa.folio_number`)) {
    const cot = (await lectura(adm.page, `/tablero/ordenes/${o.id}/cotizacion`)).body;
    if (cot.manual_amount_allowed === false && cot.pending_settings.length === 0 && Number(cot.pricing.total) > 0) conPrecios.push(o);
  }
  assert.ok(conPrecios.length >= 2, `dos órdenes en revisión con todos sus precios: ${JSON.stringify(conPrecios)}`);
  const coord = await login('coordinador');
  for (const [sesion, orden, conImporte] of [[coord, conPrecios[0], false], [adm, conPrecios[1], true]]) {
    await abrirOrden(sesion.page, orden.folio);
    await sesion.page.getByRole('button', {name: 'Revisar'}).click();
    const dialogo = sesion.page.getByRole('dialog').filter({hasText: 'Fecha compromiso'});
    await dialogo.getByText('Incorporar a producción al aprobar').click();
    await dialogo.getByRole('button', {name: 'Aprobar orden'}).click();
    const aviso = sesion.page.locator('[data-sonner-toast]').filter({hasText: `${orden.folio} aprobada`}).first();
    await aviso.waitFor({timeout: 15000});
    const texto = await aviso.innerText();
    // La aprobación sí creó el cargo con su importe: lo que cambia es quién lo ve en el aviso.
    const [cargo] = await q("SELECT folio,amount::text AS amount FROM charges WHERE order_id=$1 AND kind='orden'", [orden.id]);
    assert.ok(cargo && Number(cargo.amount) > 0, JSON.stringify(cargo));
    assert.ok(texto.includes(`Cargo ${cargo.folio}`), texto);
    const importe = Number(cargo.amount).toLocaleString('es-MX', {style: 'currency', currency: 'MXN'});
    assert.equal(texto.includes(importe), conImporte, `${conImporte ? 'con' : 'sin'} el importe ${importe}: ${texto}`);
    if (!conImporte) assert.ok(!texto.includes('$'), `ningún importe en el aviso de Coordinación: ${texto}`);
    assert.deepEqual(sesion.errores, []);
  }
  await coord.context.close();
  await adm.context.close();
});
