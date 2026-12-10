// Recorridos de navegador del perfil erp: interfaz → API → PostgreSQL, con inicio de sesión real en Keycloak y
// usuarios sintéticos. MODIFICA datos: solo se ejecuta contra una base de PRUEBA (innovatech_erp_local_test_<caso>)
// con la API y Vite arrancados sobre esa misma base. Uso (ver docs/ERP-LOCAL-MAC.md):
//   ERP_DB_NAME=innovatech_erp_local_test_e2e npm run erp:e2e
// Cada prueba prepara sus propios datos (vía API con la sesión del usuario) para poder repetirse.
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import {createHash, randomUUID} from 'node:crypto';
import {chromium} from 'playwright';
import {RECEPCION_ID} from '../apps/api/src/semillas/_util.js';
import {LAB_ID} from '../apps/api/src/config.js';

import {abrirVistaProduccion, BUSCAR_ORDENES} from './_produccion.mjs';
import {abrirModulo, abrirFichaEquipo} from './_modulos.mjs';
const env = process.env;
const DB = env.ERP_DB_NAME || '';
if (!/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(DB)) {
  throw new Error('erp:e2e modifica datos: exige ERP_DB_NAME=innovatech_erp_local_test_<caso> (nunca la base de trabajo).');
}
if (!/^302[1-9]$/.test(env.ERP_WEB_PORT ?? '')) {
  throw new Error('Esta suite escribe datos: exige ERP_WEB_PORT 3021–3029 (la web del arnés aislado). 3020 es la aplicación de trabajo: su interfaz escribiría en la base de trabajo.');
}
const BASE = `http://127.0.0.1:${env.ERP_WEB_PORT}`;
const OIDC_PORT = String(env.ERP_OIDC_PORT || 58091);
const PASSWORD = 'Sintetico-local-123!';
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
  await page.waitForURL(u => new URL(u).port === OIDC_PORT);
  await page.fill('#username', usuario);
  await page.fill('#password', PASSWORD);
  await page.click('#kc-login');
  await page.waitForURL(u => u.toString().startsWith(BASE));
  await page.waitForSelector('[data-testid="aviso-entorno"]', {timeout: 20000});
  return {context, page, errores};
}
// Comando con la sesión del navegador (CSRF + clave de idempotencia), para preparar datos de una prueba.
async function comando(page, path, body) {
  return page.evaluate(async ({path, body}) => {
    const s = await (await fetch('/api/v1/session')).json();
    const r = await fetch(`/api/v1${path}`, {method: 'POST', headers: {'Content-Type': 'application/json', 'X-CSRF-Token': s.csrf_token,
      'Idempotency-Key': crypto.randomUUID()}, body: JSON.stringify(body)});
    return {status: r.status, body: await r.json()};
  }, {path, body});
}
// Preparación: lleva una UP en flujo hasta la estación de Calidad con comandos reales de coordinación.
async function llevarACalidad() {
  const {context, page} = await login('coordinador');
  const [u] = await q(`SELECT pu.id,pu.code FROM production_units pu JOIN stations s ON s.id=pu.station_id WHERE pu.status='en_flujo' AND s.kind='operativa'
    AND pu.quality_status<>'rechazada' AND NOT EXISTS(SELECT 1 FROM reworks r WHERE r.unit_id=pu.id AND r.status<>'completado') ORDER BY pu.unit_number LIMIT 1`);
  assert.ok(u, 'hay una UP en flujo para preparar la prueba');
  for (let i = 0; i < 20; i++) {
    const [x] = await q(`SELECT pu.revision::text AS revision,s.kind FROM production_units pu JOIN stations s ON s.id=pu.station_id WHERE pu.id=$1`, [u.id]);
    if (x.kind === 'calidad') break;
    const r = await comando(page, `/produccion/unidades/${u.id}/avance`, {expected_revision: x.revision});
    assert.equal(r.status, 200, JSON.stringify(r.body));
  }
  await context.close();
  return u;
}
// Completar una estación con material previsto abre primero el paso de consumo; aquí se completa sin registrarlo.
async function completadaOConConsumo(page, code) {
  const dialogo = page.getByRole('dialog').filter({hasText: 'Material previsto'});
  await Promise.race([page.waitForSelector(`text=${code} →`, {timeout: 15000}).catch(() => {}), dialogo.waitFor({timeout: 15000}).catch(() => {})]);
  if (await dialogo.isVisible()) await dialogo.getByRole('button', {name: 'Completar sin registrar'}).click();
  await page.waitForSelector(`text=${code} →`, {timeout: 15000});
}
// Causas de regreso activas, leídas de la base y ordenadas como la API (`ORDER BY ordinal NULLS LAST,label`).
const causasActivas = async () => (await q(`SELECT label FROM tech_catalog_items WHERE laboratory_id=$1 AND catalog_key='causas_retorno' AND active ORDER BY ordinal NULLS LAST,label`, [LAB_ID])).map(r => r.label);
async function irAProduccion(page) {
  await abrirModulo(page, 'Producción');
  // La pestaña activa se conserva en la URL al recargar: elegir el tablero
  // antes de buscar columnas evita quedarse en Capacidad u otra vista válida.
  await page.locator('nav[aria-label="Vistas de Producción"] button[data-tab="tablero"]').click();
  await page.waitForSelector('section[aria-label^="Estación"]');
}

test('coordinación: aprobar e incorporar desde la interfaz, avanzar una UP y persistir tras recargar', async () => {
  const {context, page, errores} = await login('coordinador');
  // Una orden en revisión de un cliente activo (la política de estados bloquea aprobar clientes suspendidos).
  const [candidata] = await q(`SELECT oa.folio FROM order_admin oa JOIN orders o ON o.id=oa.order_id JOIN customer_profiles cp ON cp.customer_id=o.customer_id
    WHERE oa.review_status='en_revision' AND cp.status='activo' ORDER BY oa.folio_number DESC LIMIT 1`);
  assert.ok(candidata, 'hay una orden en revisión de un cliente activo');
  const folio = candidata.folio;
  await page.getByPlaceholder(BUSCAR_ORDENES).fill(folio);
  await page.locator('table tbody tr').first().click();
  await page.getByRole('button', {name: 'Revisar'}).click();
  await page.waitForSelector('text=Fecha compromiso');
  await page.getByRole('button', {name: 'Aprobar orden'}).click();
  await page.waitForSelector(`text=${folio} aprobada`, {timeout: 15000});
  const [orden] = await q(`SELECT oa.review_status,oa.incorporation_status,(SELECT count(*)::int FROM production_units pu WHERE pu.order_id=oa.order_id) AS ups,
    (SELECT count(*)::int FROM charges ch WHERE ch.order_id=oa.order_id) AS cargos FROM order_admin oa WHERE oa.folio=$1`, [folio]);
  assert.equal(orden.review_status, 'revisada_conforme');
  assert.equal(orden.incorporation_status, 'incorporada');
  assert.ok(orden.ups >= 1);
  await page.keyboard.press('Escape');
  await irAProduccion(page);
  const [up] = await q(`SELECT pu.code,s.code AS estacion FROM production_units pu JOIN order_admin oa ON oa.order_id=pu.order_id
    JOIN stations s ON s.id=pu.station_id WHERE oa.folio=$1 ORDER BY pu.unit_number LIMIT 1`, [folio]);
  await page.locator(`article[aria-label="Unidad de Producción ${up.code}"]`).getByRole('button', {name: 'Completar estación'}).click();
  await completadaOConConsumo(page, up.code);
  const [despues] = await q(`SELECT s.code AS estacion,pu.node_ordinal,n.label AS nodo,(SELECT count(*)::int FROM route_nodes x
    WHERE (x.laboratory_id,x.route_id,x.version)=(pu.laboratory_id,pu.route_id,pu.route_version)) AS nodos
    FROM production_units pu JOIN stations s ON (s.laboratory_id,s.id)=(pu.laboratory_id,pu.station_id)
    JOIN route_nodes n ON (n.laboratory_id,n.route_id,n.version,n.ordinal)=(pu.laboratory_id,pu.route_id,pu.route_version,pu.node_ordinal) WHERE pu.code=$1`, [up.code]);
  assert.notEqual(despues.estacion, up.estacion);
  await page.reload();
  await page.waitForSelector('[data-testid="aviso-entorno"]');
  await irAProduccion(page);
  const columna = await page.locator(`section[aria-label^="Estación"]:has(article[aria-label="Unidad de Producción ${up.code}"])`).getAttribute('aria-label');
  assert.match(columna, new RegExp(despues.estacion === 'recepcion' ? 'Recepción' : '.'));
  // La tarjeta dice en qué paso de su ruta va (una estación puede repetirse en la ruta).
  const paso = page.locator(`article[aria-label="Unidad de Producción ${up.code}"] [title="Paso ${despues.node_ordinal} de ${despues.nodos}: ${despues.nodo}"]`);
  // El estado de la unidad va al lado, en su propia insignia: se lee solo el texto del paso.
  assert.equal((await paso.locator('span').first().innerText()).replace(/\s+/g, ' ').trim(), `Paso ${despues.node_ordinal} de ${despues.nodos} · ${despues.nodo}`);
  assert.deepEqual(errores, []);
  await context.close();
});

test('calidad: liberar con checklist; la UP pasa a lista para entrega', async () => {
  // Preparación: una UP en Calidad, pendiente y con material surtido o sin demanda.
  let [unidad] = await q(`SELECT pu.code FROM production_units pu JOIN stations s ON s.id=pu.station_id WHERE s.kind='calidad' AND pu.quality_status='pendiente'
    AND NOT EXISTS(SELECT 1 FROM stock_reservations sr WHERE sr.work_id=pu.work_id AND sr.status IN ('reservada','faltante')) ORDER BY pu.unit_number LIMIT 1`);
  if (!unidad) unidad = await llevarACalidad();
  const {context, page, errores} = await login('calidad');
  await irAProduccion(page);
  await page.locator(`article[aria-label="Unidad de Producción ${unidad.code}"]`).getByRole('button', {name: 'Inspeccionar'}).click();
  await page.waitForSelector('text=Checklist de inspección');
  for (const cb of await page.locator('button[role="checkbox"]').all()) await cb.click();
  const justificacion = page.getByPlaceholder('Justificación para liberar con materiales incompletos');
  if (await justificacion.count()) await justificacion.fill('Material surtido fuera del sistema durante el ensayo e2e');
  await page.getByRole('button', {name: 'Liberar calidad'}).click();
  await page.waitForSelector(`text=${unidad.code} liberada`, {timeout: 15000});
  const [r] = await q(`SELECT pu.quality_status,pu.status FROM production_units pu WHERE pu.code=$1`, [unidad.code]);
  assert.equal(r.quality_status, 'aprobada');
  assert.equal(r.status, 'lista');
  assert.deepEqual(errores, []);
  await context.close();
});

test('logística: entregar UP listas registra quién recibe', async () => {
  // Fuera de envíos logísticos vigentes: esas UP se entregan desde Logística (el tablero responde 409).
  const [lista] = await q(`SELECT pu.code,pu.id FROM production_units pu WHERE pu.status='lista' AND NOT EXISTS(SELECT 1 FROM logistics_shipment_units su
    JOIN logistics_shipments s ON (s.laboratory_id,s.id)=(su.laboratory_id,su.shipment_id) WHERE su.unit_id=pu.id AND su.removed_at IS NULL AND s.status IN ('abierta','en_ruta'))
    ORDER BY pu.unit_number LIMIT 1`);
  assert.ok(lista, 'existe una UP lista (la prueba anterior libera una)');
  const {context, page, errores} = await login('logistica');
  await irAProduccion(page);
  await page.locator(`article[aria-label="Unidad de Producción ${lista.code}"]`).getByRole('button', {name: 'Entregar'}).click();
  await page.getByPlaceholder('Nombre de quien recibe').fill('Recepción de la clínica (e2e)');
  await page.getByRole('button', {name: 'Registrar entrega'}).click();
  await page.waitForSelector('text=entregada', {timeout: 15000});
  const [r] = await q(`SELECT pu.status,(SELECT d.received_by FROM order_delivery_units du JOIN order_deliveries d ON d.id=du.delivery_id WHERE du.unit_id=pu.id) AS recibe
    FROM production_units pu WHERE pu.id=$1`, [lista.id]);
  assert.equal(r.status, 'entregada');
  assert.equal(r.recibe, 'Recepción de la clínica (e2e)');
  assert.deepEqual(errores, []);
  await context.close();
});

test('técnico: sin botón de revisión y el servidor rechaza aprobar (403)', async () => {
  const {context, page} = await login('tecnico');
  await page.getByRole('button', {name: /En revisión/}).first().click();
  await page.locator('table tbody tr').first().click();
  await page.waitForTimeout(500);
  assert.equal(await page.getByRole('button', {name: 'Revisar'}).count(), 0);
  const [o] = await q(`SELECT order_id,revision::text FROM order_admin WHERE review_status='en_revision' ORDER BY folio_number LIMIT 1`);
  const r = await comando(page, `/tablero/ordenes/${o.order_id}/aprobacion`, {expected_revision: o.revision, priority: 'normal', committed_due_date: '2099-01-01'});
  assert.equal(r.status, 403);
  await context.close();
});

test('coordinación: notas internas, archivo adjunto y retirado, exportación CSV', async () => {
  const {context, page, errores} = await login('coordinador');
  const [o] = await q(`SELECT folio,order_id FROM order_admin WHERE review_status='revisada_conforme' AND delivered_at IS NULL ORDER BY folio_number LIMIT 1`);
  await page.getByPlaceholder(BUSCAR_ORDENES).fill(o.folio);
  await page.locator('table tbody tr').first().click();
  await page.getByRole('button', {name: 'Detalle completo'}).click();
  await page.getByRole('tab', {name: /Notas internas/}).click();
  await page.getByRole('button', {name: 'Nueva nota'}).click();
  const texto = `Nota e2e ${Date.now()}`;
  await page.getByPlaceholder('Escribe la nota interna…').fill(texto);
  await page.getByRole('button', {name: 'Guardar nota'}).click();
  await page.waitForSelector('text=Nota registrada');
  assert.equal((await q('SELECT status FROM order_notes WHERE order_id=$1 AND body=$2', [o.order_id, texto]))[0].status, 'abierta');
  await page.getByRole('tab', {name: /^Archivos/}).click();
  // PNG de 1×1 válido (generado con sharp): la foto de una orden se reprocesa sin metadatos (procesarFotoCaptura) y una
  // imagen con datos dañados se rechaza con 422, como debe.
  const png = Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010802000000907753de0000000970485973000003e8000003e801b57b526b0000000c49444154089963f8ffff3f0005fe02fe58f26b0e0000000049454e44ae426082', 'hex');
  await page.locator('input[type=file]').setInputFiles({name: 'evidencia-e2e.png', mimeType: 'image/png', buffer: png});
  await page.waitForSelector('text=Archivo adjuntado');
  const [archivo] = await q(`SELECT id FROM attachments WHERE entity='orden' AND entity_id=$1 AND file_name='evidencia-e2e.png' AND withdrawn_at IS NULL ORDER BY uploaded_at DESC LIMIT 1`, [o.order_id]);
  assert.ok(archivo);
  await page.getByRole('button', {name: /^Retirar evidencia-e2e.png/}).first().click();
  await page.getByPlaceholder('Motivo').fill('Prueba e2e');
  await page.getByRole('button', {name: 'Retirar', exact: true}).click();
  await page.waitForSelector('text=Archivo retirado');
  // Desde la Captura, el retiro de una foto de orden se anota en attachment_withdrawals (solo se agrega; ya no en attachments).
  assert.deepEqual((await q("SELECT kind, reason FROM attachment_withdrawals WHERE attachment_id=$1 ORDER BY seq DESC LIMIT 1", [archivo.id]))[0], {kind: 'retiro', reason: 'Prueba e2e'});
  // La página completa de la orden sobrevive a recargar (registro en la dirección): se vuelve a la lista antes de exportar.
  await page.goto(`${BASE}/`);
  await page.waitForSelector('[data-testid="aviso-entorno"]');
  const [descarga] = await Promise.all([page.waitForEvent('download'), (async () => {
    await page.getByRole('button', {name: /Exportar/}).click();
    await page.getByRole('menuitem', {name: /CSV/}).click();
  })()]);
  assert.match(descarga.suggestedFilename(), /^ordenes-\d{4}-\d{2}-\d{2}\.csv$/);
  assert.deepEqual(errores, []);
  await context.close();
});

test('coordinación: iniciar, regresar como retrabajo y adelantar con motivo', async () => {
  const {context, page, errores} = await login('coordinador');
  await irAProduccion(page);
  const [u] = await q(`SELECT pu.code,pu.id FROM production_units pu JOIN stations s ON s.id=pu.station_id WHERE pu.status='en_flujo' AND s.kind='operativa'
    AND pu.started_at IS NULL AND pu.node_ordinal>1 ORDER BY pu.unit_number LIMIT 1`);
  const card = page.locator(`article[aria-label="Unidad de Producción ${u.code}"]`);
  await card.getByRole('button', {name: `Más acciones para ${u.code}`}).click();
  await page.getByRole('menuitem', {name: /Iniciar en/}).click();
  await page.waitForSelector(`text=${u.code} iniciada`);
  // «Regresar a estación…» vive en «⋯» de la tarjeta (SPEC-PRODUCCION RP-13).
  await card.getByRole('button', {name: `Más acciones para ${u.code}`}).click();
  await page.getByRole('menuitem', {name: /Regresar a estación/}).click();
  await page.locator('#ret-station').click(); await page.getByRole('option').first().click();
  await page.locator('#ret-type').click(); await page.getByRole('option', {name: 'Retrabajo'}).click();
  // CA-C07 (D-C6, David 2026-12-04): las causas del regreso son las activas del catálogo «causas_retorno» (mismo orden que la API) más «Otro».
  await page.locator('#ret-cause').click();
  const ofrecidas = await page.getByRole('option').allTextContents();
  assert.deepEqual(ofrecidas, [...(await causasActivas()), 'Otro'], 'la lista de causas = catálogo activo + «Otro»');
  const causaElegida = ofrecidas[0];
  await page.getByRole('option', {name: causaElegida, exact: true}).click();
  await page.getByRole('button', {name: 'Confirmar regreso'}).click();
  await page.waitForSelector(`text=${u.code} regresada`);
  assert.equal((await q(`SELECT origin FROM reworks WHERE unit_id=$1 ORDER BY created_at DESC LIMIT 1`, [u.id]))[0].origin, 'regreso-tablero');
  assert.equal((await q(`SELECT cause FROM production_unit_events WHERE unit_id=$1 AND type='regreso' ORDER BY seq DESC LIMIT 1`, [u.id]))[0].cause, causaElegida, 'la causa elegida queda en el evento del regreso');
  assert.equal((await q(`SELECT reason FROM reworks WHERE unit_id=$1 ORDER BY created_at DESC LIMIT 1`, [u.id]))[0].reason, causaElegida, 'y en el retrabajo');
  const [u2] = await q(`SELECT pu.code,pu.id FROM production_units pu JOIN stations s ON s.id=pu.station_id WHERE pu.status='en_flujo' AND s.kind='operativa'
    AND pu.id<>$1 AND pu.node_ordinal+1<(SELECT min(n.ordinal) FROM route_nodes n JOIN stations s2 ON s2.id=n.station_id WHERE n.route_id=pu.route_id AND n.version=pu.route_version AND s2.kind='calidad')
    ORDER BY pu.unit_number LIMIT 1`, [u.id]);
  const card2 = page.locator(`article[aria-label="Unidad de Producción ${u2.code}"]`);
  await card2.getByRole('button', {name: `Más acciones para ${u2.code}`}).click();
  await page.getByRole('menuitem', {name: 'Adelantar a…'}).hover();
  await page.getByRole('menuitem').filter({hasText: /^\d+\./}).first().click();
  await page.getByPlaceholder('Por qué se omiten los pasos intermedios').fill('Prueba e2e de movimiento excepcional');
  await page.getByRole('button', {name: 'Adelantar', exact: true}).click();
  await page.waitForSelector(`text=${u2.code} adelantada`);
  assert.equal((await q(`SELECT cause FROM production_unit_events WHERE unit_id=$1 AND type='excepcion' ORDER BY seq DESC LIMIT 1`, [u2.id]))[0].cause,
    'Prueba e2e de movimiento excepcional');
  assert.deepEqual(errores, []);
  await context.close();
});

test('CA-C07: una causa desactivada en Configuración deja de ofrecerse al regresar una unidad; al reactivarla vuelve', async () => {
  const adm = await login('admin-lab');
  const [c] = await q(`SELECT id,label,description,ordinal,revision::text AS revision FROM tech_catalog_items WHERE laboratory_id=$1 AND catalog_key='causas_retorno' AND active ORDER BY ordinal NULLS LAST,label LIMIT 1`, [LAB_ID]);
  assert.ok(c, 'hay causas de regreso en el catálogo');
  const cuerpo = (revision, active) => ({expected_revision: revision, label: c.label, description: c.description, ordinal: c.ordinal, active});
  const abrirCausas = async page => {
    await irAProduccion(page);
    const [u] = await q(`SELECT pu.code FROM production_units pu JOIN stations s ON s.id=pu.station_id WHERE pu.status='en_flujo' AND s.kind='operativa' AND pu.node_ordinal>1 ORDER BY pu.unit_number LIMIT 1`);
    const card = page.locator(`article[aria-label="Unidad de Producción ${u.code}"]`);
    await card.getByRole('button', {name: `Más acciones para ${u.code}`}).click();
    await page.getByRole('menuitem', {name: /Regresar a estación/}).click();
    await page.locator('#ret-cause').click();
    const opciones = await page.getByRole('option').allTextContents();
    await page.keyboard.press('Escape'); await page.keyboard.press('Escape');
    return opciones;
  };
  let desactivada = false;
  try {
    const r = await comando(adm.page, `/configuracion/catalogos/causas_retorno/${c.id}`, cuerpo(c.revision, false));
    assert.equal(r.status, 200, JSON.stringify(r.body));
    desactivada = true;
    const coord = await login('coordinador');
    const sin = await abrirCausas(coord.page);
    assert.ok(!sin.includes(c.label), `«${c.label}» desactivada ya no se ofrece`);
    assert.deepEqual(sin, [...(await causasActivas()), 'Otro']);
    assert.deepEqual(coord.errores, []);
    await coord.context.close();
  } finally {
    if (desactivada) {
      const [{revision}] = await q(`SELECT revision::text AS revision FROM tech_catalog_items WHERE laboratory_id=$1 AND id=$2`, [LAB_ID, c.id]);
      const r = await comando(adm.page, `/configuracion/catalogos/causas_retorno/${c.id}`, cuerpo(revision, true));
      assert.equal(r.status, 200, `restaurar la causa: ${JSON.stringify(r.body)}`);
    }
    await adm.context.close();
  }
  assert.equal((await q(`SELECT active FROM tech_catalog_items WHERE laboratory_id=$1 AND id=$2`, [LAB_ID, c.id]))[0].active, true, 'causa restaurada');
  const coord2 = await login('coordinador');
  assert.ok((await abrirCausas(coord2.page)).includes(c.label), 'reactivada, vuelve a ofrecerse');
  await coord2.context.close();
});

test('CA-C07: si el catálogo de causas no carga (500), la ventana avisa y solo ofrece «Otro»', async () => {
  const {context, page, errores} = await login('coordinador');
  await page.route('**/api/v1/catalogos-tecnicos/causas_retorno', route => route.fulfill({status: 500, contentType: 'application/json', body: JSON.stringify({error: 'ERROR_INTERNO'})}));
  await irAProduccion(page);
  const [u] = await q(`SELECT pu.code FROM production_units pu JOIN stations s ON s.id=pu.station_id WHERE pu.status='en_flujo' AND s.kind='operativa' AND pu.node_ordinal>1 ORDER BY pu.unit_number LIMIT 1`);
  const card = page.locator(`article[aria-label="Unidad de Producción ${u.code}"]`);
  await card.getByRole('button', {name: `Más acciones para ${u.code}`}).click();
  await page.getByRole('menuitem', {name: /Regresar a estación/}).click();
  await page.getByText('No se pudieron cargar las causas; elige «Otro» y escribe la causa.').waitFor({timeout: 20000});
  await page.locator('#ret-cause').click();
  assert.deepEqual(await page.getByRole('option').allTextContents(), ['Otro'], 'con el catálogo caído solo se ofrece «Otro»');
  await page.keyboard.press('Escape'); await page.keyboard.press('Escape');
  // Los errores de consola por el 500 forzado no son fallos de la página.
  assert.deepEqual(errores, []);
  await context.close();
});

test('CX-04: sin produccion.supervisar no se ofrece «Regresar a estación…»; quien supervisa sí', async () => {
  const [u] = await q(`SELECT pu.code FROM production_units pu JOIN stations s ON s.id=pu.station_id WHERE pu.status='en_flujo' AND s.kind='operativa'
    AND pu.node_ordinal>1 ORDER BY pu.unit_number LIMIT 1`);
  const tec = await login('tecnico');
  await irAProduccion(tec.page);
  const tarjeta = tec.page.locator(`article[aria-label="Unidad de Producción ${u.code}"]`);
  await tarjeta.waitFor();
  await tarjeta.getByRole('button', {name: `Más acciones para ${u.code}`}).click();
  await tec.page.getByRole('menuitem').first().waitFor();
  assert.equal(await tec.page.getByRole('menuitem', {name: /Regresar a estación/}).count(), 0, 'técnico sin «Regresar a estación…»');
  await tec.page.keyboard.press('Escape');
  assert.deepEqual(tec.errores, []);
  await tec.context.close();
  const coord = await login('coordinador');
  await irAProduccion(coord.page);
  const t2 = coord.page.locator(`article[aria-label="Unidad de Producción ${u.code}"]`);
  await t2.waitFor();
  await t2.getByRole('button', {name: `Más acciones para ${u.code}`}).click();
  await coord.page.getByRole('menuitem', {name: /Regresar a estación/}).waitFor();
  assert.deepEqual(coord.errores, []);
  await coord.context.close();
});

test('CX-04: «Crear retrabajo» sin no conformidad (Retrabajos) solo con produccion.supervisar; Calidad lo crea desde la NC', async () => {
  const cal = await login('calidad');
  await irAProduccion(cal.page);
  await abrirVistaProduccion(cal.page, 'retrabajos');
  await cal.page.getByRole('textbox', {name: 'Buscar retrabajos'}).waitFor();
  assert.equal(await cal.page.getByRole('button', {name: 'Crear retrabajo', exact: true}).count(), 0, 'Calidad sin supervisión no crea retrabajo sin NC');
  await abrirVistaProduccion(cal.page, 'no-conformidades');
  assert.deepEqual(cal.errores, []);
  await cal.context.close();
  const adm = await login('admin-lab');
  await irAProduccion(adm.page);
  await abrirVistaProduccion(adm.page, 'retrabajos');
  await adm.page.getByRole('button', {name: 'Crear retrabajo', exact: true}).waitFor();
  assert.deepEqual(adm.errores, []);
  await adm.context.close();
});

test('calidad: rechazar con no conformidad y crear el retrabajo desde la NC', async () => {
  let [u] = await q(`SELECT pu.code,pu.id FROM production_units pu JOIN stations s ON s.id=pu.station_id WHERE s.kind='calidad' AND pu.quality_status='pendiente' ORDER BY pu.unit_number LIMIT 1`);
  if (!u) u = await llevarACalidad();
  const {context, page, errores} = await login('calidad');
  await irAProduccion(page);
  await page.locator(`article[aria-label="Unidad de Producción ${u.code}"]`).getByRole('button', {name: 'Inspeccionar'}).click();
  await page.getByRole('button', {name: 'Registrar no conformidad'}).click();
  await page.getByPlaceholder('Describe la no conformidad detectada…').fill('Contacto proximal abierto (e2e)');
  await page.getByRole('button', {name: 'Registrar no conformidad'}).last().click();
  await page.waitForSelector('text=registrada');
  const [nc] = await q(`SELECT code FROM nonconformities WHERE unit_id=$1 ORDER BY created_at DESC LIMIT 1`, [u.id]);
  await abrirVistaProduccion(page, 'no-conformidades');
  await page.getByRole('button', {name: `Acciones para ${nc.code}`}).click();
  await page.getByRole('menuitem', {name: 'Crear retrabajo…'}).click();
  // CX-04: Calidad (sin produccion.supervisar) ve «Crear retrabajo…» en la NC, con el origen fijo en «No conformidad».
  const dlg = page.getByRole('dialog').filter({hasText: 'Crear retrabajo'});
  await dlg.waitFor();
  const origen = dlg.getByRole('combobox').nth(1);
  assert.match(await origen.innerText(), /No conformidad/);
  assert.equal(await origen.isDisabled(), true, 'origen bloqueado para quien no supervisa');
  assert.equal(await dlg.getByTestId('retrabajo-lista-sin-nc').count(), 0, 'con su NC no hay aviso');
  await page.getByRole('combobox').filter({hasText: 'Paso anterior de la ruta'}).click();
  await page.getByRole('option').last().click();
  await page.getByRole('button', {name: 'Crear retrabajo'}).last().click();
  await page.waitForSelector('text=creado');
  const [rw] = await q(`SELECT r.origin,x.code AS nc,pu.quality_status FROM reworks r JOIN nonconformities x ON x.id=r.nonconformity_id JOIN production_units pu ON pu.id=r.unit_id
    WHERE r.unit_id=$1 ORDER BY r.created_at DESC LIMIT 1`, [u.id]);
  assert.deepEqual(rw, {origin: 'no-conformidad', nc: nc.code, quality_status: 'pendiente'});
  assert.deepEqual(errores, []);
  await context.close();
});

// Desde el 2026-10-18 «Duplicar» lleva a la Captura de orden en /ordenes (la antigua alta local se retiró). La Captura solo
// duplica órdenes capturadas en ella (captura-v1; su propia prueba es captura-duplicacion.e2e) y las semillas solo traen
// órdenes de demostración sin capture_schema, que la API no duplica (403). La prueba registra antes una orden por la Captura
// con la sesión de recepción y comprueba el paso del tablero a la Captura con el contexto de recepción del laboratorio.
// Registrar exige la ventana de duplicados, que la semilla no trae (falta la decisión del laboratorio): se pone una
// SINTÉTICA de 24 horas solo si no hay ninguna, como en erp-captura-nativa.
async function ventanaDuplicadosSintetica() {
  const c = await db.connect();
  try {
    await c.query('BEGIN');
    const lab = {id: LAB_ID};
    if ((await c.query(`SELECT 1 FROM settings_current WHERE laboratory_id=$1 AND scope='ordenes.duplicados'`, [lab.id])).rowCount === 0) {
      const op = randomUUID(), admin = 'a0000000-0000-4000-8000-000000000001';
      await c.query(`INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash) VALUES($1,$2,$3,'guardarConfiguracion','VENTANA-SINTETICA-DUPLICAR')`, [lab.id, admin, op]);
      await c.query(`INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason)
        VALUES($1,'ordenes.duplicados',(SELECT coalesce(max(revision),0)+1 FROM settings_versions WHERE laboratory_id=$1 AND scope='ordenes.duplicados'),$2,$3,$4,'Ventana SINTÉTICA de navegador')`,
        [lab.id, {valor: 24, unidad: 'horas'}, admin, op]);
      await c.query(`INSERT INTO settings_current(laboratory_id,scope,revision) SELECT $1,'ordenes.duplicados',max(revision) FROM settings_versions WHERE laboratory_id=$1 AND scope='ordenes.duplicados'`, [lab.id]);
      await c.query(`UPDATE operations SET status='confirmed',http_status=200,result='{}' WHERE laboratory_id=$1 AND operation_id=$2`, [lab.id, op]);
    }
    await c.query('COMMIT');
  } catch (e) {await c.query('ROLLBACK'); throw e;} finally {c.release();}
}
async function ordenDeCaptura(page, contexto) {
  await ventanaDuplicadosSintetica();
  const [{id: item}] = await q(`SELECT i.id FROM catalog_items i JOIN catalog_item_versions v ON (v.laboratory_id,v.item_id,v.version)=(i.laboratory_id,i.id,i.current_version)
    WHERE v.display_name='Corona (ejemplo)'`);
  const [{customer_id: cliente, dentista}] = await q(`SELECT cp.customer_id, (SELECT d.id FROM customer_dentists cd JOIN dentists d ON d.id=cd.dentist_id
    WHERE cd.customer_id=cp.customer_id AND cd.active AND d.active ORDER BY d.display_name, d.id LIMIT 1) AS dentista FROM customer_profiles cp WHERE cp.code='CLN-001'`);
  const paciente = `Paciente Duplicar SINTÉTICO ${Date.now()}`;
  return page.evaluate(async ({contexto, item, cliente, dentista, paciente}) => {
    const s = await (await fetch('/api/v1/session')).json();
    const h = {'Content-Type': 'application/json', 'X-CSRF-Token': s.csrf_token, 'X-Order-Context': contexto};
    const llamar = async (method, path, body) => {
      const r = await fetch(`/api/v1${path}`, {method, headers: {...h, 'Idempotency-Key': crypto.randomUUID()}, body: body && JSON.stringify(body)});
      const json = await r.json();
      if (!r.ok) throw new Error(`${method} ${path}: ${r.status} ${JSON.stringify(json)}`);
      return json;
    };
    const {order_id: id} = await llamar('POST', '/captura/ordenes', {contract_version: '2', context_id: contexto, customer_id: cliente,
      header: {patient_reference: paciente, requesting_dentist_id: dentista, dentition: 'adulta', received_at: null, requested_due_date: null, instructions: null},
      tooth_states: [], sent_items: [], works: [{client_work_key: crypto.randomUUID(), catalog_item_id: item, catalog_item_version: '1', quantity: '1',
        description: null, instructions: 'Instrucciones Duplicar SINTÉTICAS', requested_due_date: null,
        lines: [{line_no: 1, line_key: crypto.randomUUID(), catalog_item_id: item, catalog_item_version: '1', restoration_kind: 'definitiva',
          clinical_data: {}, teeth: [{tooth: 11, role: 'unidad'}], connectors: []}]}]});
    await llamar('POST', `/captura/ordenes/${id}/escaneos`, {context_id: contexto, url: 'https://example.com/escaneo-duplicar-sintetico', replaces_link_id: null});
    const leer = () => fetch(`/api/v1/captura/ordenes/${id}`, {headers: h}).then(r => r.json());
    const dto = await leer();
    const archivos = await (await fetch(`/api/v1/archivos?entidad=orden&id=${id}&incluir_retirados=1`, {headers: h})).json();
    const enlaces = await (await fetch(`/api/v1/captura/ordenes/${id}/escaneos`, {headers: h})).json();
    await llamar('POST', `/captura/ordenes/${id}/enviar`, {context_id: contexto, expected_revision: dto.revision,
      attachment_ids: (archivos.items ?? []).filter(a => !a.withdrawn).map(a => a.id), scan_link_ids: (enlaces.items ?? []).filter(l => l.current).map(l => l.id)});
    return {id, paciente};
  }, {contexto, item, cliente, dentista, paciente});
}

test('recepción: «Duplicar» del tablero abre la Captura de orden con su contexto de recepción', async () => {
  const {context, page, errores} = await login('recepcion');
  const [recepcion] = await q(`SELECT c.id FROM order_contexts c WHERE c.user_id=$1
    AND c.kind='lab_staff' AND c.customer_id IS NULL AND c.capture_duty='reception' AND c.active`, [RECEPCION_ID]);
  const o = await ordenDeCaptura(page, recepcion.id);
  const [{folio}] = await q(`SELECT oa.folio FROM order_admin oa JOIN orders o ON o.id=oa.order_id WHERE o.id=$1 AND o.capture_schema='captura-v1'`, [o.id]);
  assert.ok(folio, 'la orden registrada por la Captura tiene folio');
  await page.reload();
  await page.getByPlaceholder(BUSCAR_ORDENES).fill(folio);
  await page.locator('table tbody tr', {hasText: folio}).first().click();
  const propuesta = page.waitForRequest((r) => new URL(r.url()).pathname === `/api/v1/captura/ordenes/${o.id}/duplicacion`, {timeout: 20000});
  await page.getByRole('button', {name: 'Duplicar'}).click();
  const pedida = await propuesta;
  assert.equal(pedida.headers()['x-order-context'], recepcion.id, 'la Captura duplica dentro de la recepción del laboratorio');
  const url = new URL(page.url());
  assert.equal(url.pathname, '/ordenes');
  assert.equal(url.searchParams.get('context'), recepcion.id);
  // Estado final: la copia precargada y sin error de permiso. Con un solo contexto la Captura no muestra el selector
  // «Contexto de captura» (CapturaOrdenPage: solo con varios o sin ninguno elegido); antes se esperaba ese selector, que
  // solo se ve un instante mientras cargan los contextos.
  await page.getByText('Captura nueva precargada', {exact: false}).waitFor();
  await page.getByRole('textbox', {name: /^Nombre o referencia del paciente/}).waitFor();
  assert.equal(await page.getByRole('textbox', {name: /^Nombre o referencia del paciente/}).inputValue(), o.paciente, 'la copia trae el paciente de la orden');
  assert.equal(await page.getByText('No tienes permiso para esta acción').count(), 0, 'la recepción puede duplicar la orden');
  assert.deepEqual(errores, []);
  await context.close();
});

// Solo se ofrece «Duplicar» en órdenes que salieron de la Captura (captura-v1), la misma condición con la que la API acepta
// duplicarlas; en las demás (aquí, las de demostración de la semilla) no aparece ni en el detalle ni en el menú de la tarjeta.
test('recepción: «Duplicar» solo aparece en órdenes de la Captura, en el detalle y en el menú de la tarjeta', async () => {
  const {context, page, errores} = await login('recepcion');
  const [recepcion] = await q(`SELECT c.id FROM order_contexts c WHERE c.user_id=$1
    AND c.kind='lab_staff' AND c.customer_id IS NULL AND c.capture_duty='reception' AND c.active`, [RECEPCION_ID]);
  const captura = await ordenDeCaptura(page, recepcion.id);
  const [{folio: deCaptura}] = await q(`SELECT oa.folio FROM order_admin oa WHERE oa.order_id=$1`, [captura.id]);
  const [{folio: deDemostracion}] = await q(`SELECT oa.folio FROM order_admin oa JOIN orders o ON o.id=oa.order_id JOIN customer_profiles cp ON cp.customer_id=o.customer_id
    WHERE o.contract_version=2 AND o.capture_schema IS NULL AND oa.folio IS NOT NULL AND cp.status='activo' ORDER BY oa.folio_number LIMIT 1`);
  await page.reload();
  const buscar = page.getByPlaceholder(BUSCAR_ORDENES);
  const ofrece = async (folio) => {
    await page.setViewportSize({width: 1500, height: 950});
    await buscar.fill(folio);
    await page.locator('table tbody tr', {hasText: folio}).first().click();
    const detalle = page.getByRole('dialog');
    await detalle.getByText(folio).first().waitFor();
    const enDetalle = await detalle.getByRole('button', {name: 'Duplicar', exact: true}).count();
    await page.keyboard.press('Escape');
    await detalle.waitFor({state: 'hidden'});
    await page.setViewportSize({width: 390, height: 844});
    await page.getByRole('button', {name: 'Acciones de la orden', exact: true}).first().click();
    await page.getByRole('menuitem', {name: 'Ver detalle'}).waitFor();
    const enMenu = await page.getByRole('menuitem', {name: 'Duplicar orden'}).count();
    await page.keyboard.press('Escape');
    return {enDetalle, enMenu};
  };
  assert.deepEqual(await ofrece(deCaptura), {enDetalle: 1, enMenu: 1}, 'la orden de la Captura ofrece «Duplicar»');
  assert.deepEqual(await ofrece(deDemostracion), {enDetalle: 0, enMenu: 0}, 'la orden que no salió de la Captura no lo ofrece');
  assert.deepEqual(errores, []);
  await context.close();
});

test('técnico: completar una estación con material previsto ofrece el consumo; se registra con lote y la UP avanza', async () => {
  // Preparación: una UP en flujo cuya receta prevé material (reservado y pendiente, sin material ya entregado de ese
  // artículo: el consumo es directo de un almacén) en su nodo actual o en uno posterior; coordinación la lleva con comandos
  // reales hasta ese nodo.
  const [u] = await q(`SELECT pu.id,pu.code,pu.work_id,l->>'route_node' AS nodo,(l->>'sku_id')::uuid AS sku_id FROM production_units pu
    JOIN stations s ON s.id=pu.station_id
    JOIN business_events e ON e.order_id=pu.order_id AND e.type='orden_enviada'
    CROSS JOIN LATERAL jsonb_array_elements(e.content->'demand') d
    CROSS JOIN LATERAL jsonb_array_elements(d->'lines') l
    JOIN route_nodes nm ON (nm.laboratory_id,nm.route_id,nm.version)=(pu.laboratory_id,pu.route_id,pu.route_version) AND nm.node_code=l->>'route_node'
    JOIN stock_reservations r ON r.work_id=pu.work_id AND r.sku_id=(l->>'sku_id')::uuid AND r.status='reservada' AND r.quantity>r.fulfilled
    WHERE pu.status='en_flujo' AND s.kind='operativa' AND pu.quality_status<>'rechazada' AND d->>'work_id'=pu.work_id::text AND nm.ordinal>=pu.node_ordinal
      AND NOT EXISTS(SELECT 1 FROM reworks rw WHERE rw.unit_id=pu.id AND rw.status<>'completado')
      AND NOT EXISTS(SELECT 1 FROM inventory_delivery_custody k WHERE k.work_id=pu.work_id AND k.sku_id=(l->>'sku_id')::uuid AND k.assigned>0)
    ORDER BY nm.ordinal-pu.node_ordinal,pu.unit_number LIMIT 1`);
  assert.ok(u, 'hay una UP con material reservado pendiente en su ruta');
  const prep = await login('coordinador');
  for (let i = 0; i < 20; i++) {
    const [x] = await q(`SELECT pu.revision::text AS revision,n.node_code FROM production_units pu JOIN route_nodes n
      ON (n.laboratory_id,n.route_id,n.version,n.ordinal)=(pu.laboratory_id,pu.route_id,pu.route_version,pu.node_ordinal) WHERE pu.id=$1`, [u.id]);
    if (x.node_code === u.nodo) break;
    const r = await comando(prep.page, `/produccion/unidades/${u.id}/avance`, {expected_revision: x.revision});
    assert.equal(r.status, 200, JSON.stringify(r.body));
  }
  await prep.context.close();
  const [antes] = await q(`SELECT count(*)::int AS n FROM stock_movements WHERE work_id=$1 AND movement_type='consumo'`, [u.work_id]);

  const {context, page, errores} = await login('tecnico');
  await irAProduccion(page);
  await page.locator(`article[aria-label="Unidad de Producción ${u.code}"]`).getByRole('button', {name: 'Completar estación'}).click();
  const dialogo = page.getByRole('dialog').filter({hasText: 'Material previsto'});
  await dialogo.waitFor({timeout: 15000});
  // Lo que la receta prevé y aún no se consume (040: entregar no es consumir).
  assert.ok((await dialogo.getByTestId('consumo-al-completar-materiales').innerText()).includes('por consumir'));
  await dialogo.getByRole('button', {name: 'Registrar consumo'}).click();
  // La hoja de Inventarios llega precargada con el material pendiente del nodo; se elige el lote y una cantidad parcial.
  // FEFO: las posiciones elegibles aparecen por vencimiento y una sola se marca como sugerida; se usa esa.
  await page.getByTestId('inv-consumo-lote-0').click();
  const opciones = page.locator('[role="option"]:not([data-disabled])');
  await opciones.first().waitFor();
  const textos = await opciones.allInnerTexts();
  const sugeridas = textos.filter(t => t.includes('sugerido (vence primero)'));
  assert.equal(sugeridas.length, 1, JSON.stringify(textos));
  const lotes = textos.map(t => t.split(' · ')[0]);
  const vence = Object.fromEntries((await q("SELECT code,coalesce(expires_at::text,'9999-12-31') AS e FROM stock_lots WHERE sku_id=$1 AND code=ANY($2::text[])",
    [u.sku_id, lotes])).map(x => [x.code, x.e]));
  assert.deepEqual(lotes.map(c => vence[c]), lotes.map(c => vence[c]).sort(), 'posiciones elegibles ordenadas por vencimiento');
  await opciones.filter({hasText: 'sugerido (vence primero)'}).click();
  await page.getByTestId('inv-consumo-cantidad-0').fill('1');
  await page.getByTestId('inv-consumo-registrar').click();
  await page.waitForSelector(`text=Consumo registrado en ${u.code}`, {timeout: 15000});
  await page.waitForSelector(`text=${u.code} →`, {timeout: 15000});
  const [despues] = await q(`SELECT count(*)::int AS n FROM stock_movements WHERE work_id=$1 AND movement_type='consumo'`, [u.work_id]);
  assert.equal(despues.n, antes.n + 1, 'un movimiento de consumo ligado al trabajo de la UP');
  const [mov] = await q(`SELECT m.quantity::text AS q,m.sku_id,l.code AS lot FROM stock_movements m JOIN stock_lots l ON l.id=m.lot_id
    WHERE m.work_id=$1 AND m.movement_type='consumo' ORDER BY m.created_at DESC LIMIT 1`, [u.work_id]);
  assert.equal(mov.q, '-1.0000');
  assert.equal(mov.sku_id, u.sku_id);
  assert.equal(mov.lot, sugeridas[0].split(' · ')[0], 'se consumió el lote sugerido');
  const [ahora] = await q(`SELECT n.node_code FROM production_units pu JOIN route_nodes n
    ON (n.laboratory_id,n.route_id,n.version,n.ordinal)=(pu.laboratory_id,pu.route_id,pu.route_version,pu.node_ordinal) WHERE pu.id=$1`, [u.id]);
  assert.notEqual(ahora.node_code, u.nodo, 'la UP completó la estación');
  assert.deepEqual(errores, []);
  await context.close();
});

test('almacén: solicitar repuesto desde la ficha del equipo crea la solicitud de compra en Inventarios', async () => {
  const [equipo] = await q(`SELECT code FROM equipment WHERE retired_at IS NULL ORDER BY code LIMIT 1`);
  assert.ok(equipo, 'hay un equipo activo');
  const {context, page, errores} = await login('almacen');
  await abrirModulo(page, 'Equipos');
  await abrirFichaEquipo(page, equipo.code);
  await page.getByRole('button', {name: 'Solicitar repuesto'}).click();
  await page.getByTestId('equipo-repuesto-articulo').click();
  await page.locator('[role="option"]:not([data-disabled])').first().click();
  await page.getByTestId('equipo-repuesto-cantidad').fill('2');
  await page.getByTestId('equipo-repuesto-enviar').click();
  await page.waitForSelector('text=/Solicitud .+ creada en Inventarios/', {timeout: 15000});
  const [sol] = await q(`SELECT quantity::text AS q,origin,status FROM inventory_purchase_requests WHERE reason LIKE $1 ORDER BY created_at DESC LIMIT 1`,
    [`Repuesto para equipo ${equipo.code}%`]);
  assert.deepEqual(sol, {q: '2.0000', origin: 'manual', status: 'abierta'});
  assert.deepEqual(errores, []);
  await context.close();
});

test('acceso directo: sin sesión la raíz va sola a Keycloak; tras dos idas recientes se queda con el botón', async () => {
  const context = await browser.newContext({locale: 'es-MX'});
  const page = await context.newPage();
  await page.goto(`${BASE}/inventario?vista=existencias`);
  await page.waitForURL(u => new URL(u).port === OIDC_PORT, {timeout: 15000});
  await page.locator('#username').waitFor();
  // Freno contra ciclos (LoginGate): con dos idas automáticas en los últimos 20 s no vuelve a saltar.
  const otra = await context.newPage();
  await otra.addInitScript(() => sessionStorage.setItem('inv-acceso-automatico', JSON.stringify([Date.now(), Date.now()])));
  await otra.goto(`${BASE}/`);
  await otra.getByRole('button', {name: 'Iniciar sesión'}).waitFor({timeout: 15000});
  await otra.waitForTimeout(1500);
  assert.equal(new URL(otra.url()).origin, BASE, 'no salta al proveedor');
  await otra.getByRole('button', {name: 'Iniciar sesión'}).click();
  await otra.waitForURL(u => new URL(u).port === OIDC_PORT, {timeout: 15000});
  await context.close();
});

test('cerrar sesión: revoca la sesión local, cierra la de Keycloak y volver a entrar pide credenciales', async () => {
  const {context, page, errores} = await login('coordinador');
  const token = (await context.cookies()).find(c => c.name === 'innovatech_session')?.value;
  assert.ok(token, 'cookie de sesión HttpOnly');
  const hash = createHash('sha256').update(token).digest('hex');
  assert.equal((await q('SELECT revoked FROM sessions WHERE token_hash=$1', [hash]))[0].revoked, false);
  await page.getByRole('button', {name: 'Cuenta'}).click();
  await page.getByRole('menuitem', {name: 'Cerrar sesión'}).click();
  // Keycloak pide confirmar el cierre (no se conserva el id_token) y regresa a la aplicación.
  await page.waitForURL(u => new URL(u).port === OIDC_PORT, {timeout: 15000});
  await page.locator('#kc-logout').click();
  await page.waitForURL(u => u.toString().startsWith(BASE), {timeout: 15000}); // Keycloak regresa a la aplicación…
  await page.locator('#username').waitFor({timeout: 15000}); // …que, sin sesión, lleva directo a la página de acceso
  assert.equal((await q('SELECT revoked FROM sessions WHERE token_hash=$1', [hash]))[0].revoked, true, 'sesión revocada en la base');
  assert.equal((await context.cookies()).some(c => c.name === 'innovatech_session'), false, 'cookie eliminada');
  const r = (await context.request.get(`${BASE}/api/v1/session`)).status();
  assert.equal(r, 401, 'sin sesión el servidor responde 401');
  await page.waitForURL(u => new URL(u).port === OIDC_PORT);
  await page.waitForSelector('#username');
  assert.deepEqual(errores, []);
  await context.close();
});

test('imprimir: la orden y el listado abren una vista imprimible con datos autorizados (importes solo con economía)', async () => {
  const [orden] = await q(`SELECT oa.folio FROM order_admin oa WHERE oa.review_status='revisada_conforme' ORDER BY oa.folio_number LIMIT 1`);
  for (const [usuario, conImportes] of [['coordinador', false], ['finanzas', true]]) {
    const {context, page, errores} = await login(usuario);
    await page.getByPlaceholder(BUSCAR_ORDENES).fill(orden.folio);
    await page.locator('table tbody tr').first().click();
    const [vista] = await Promise.all([page.waitForEvent('popup'), page.getByRole('button', {name: 'Imprimir', exact: true}).click()]);
    await vista.waitForLoadState();
    const texto = await vista.locator('body').innerText();
    assert.match(texto, new RegExp(`Orden de trabajo ${orden.folio}`));
    assert.match(texto, /sin validez fiscal/);
    assert.equal(texto.includes('Importe'), conImportes, `${usuario}: importes ${conImportes ? 'visibles' : 'ocultos'}`);
    await vista.close();
    await page.keyboard.press('Escape');
    await page.getByRole('button', {name: 'Exportar'}).click();
    const [listado] = await Promise.all([page.waitForEvent('popup'), page.getByRole('menuitem', {name: /Imprimir \/ PDF/}).click()]);
    await listado.waitForLoadState();
    const tabla = await listado.locator('body').innerText();
    assert.match(tabla, /Órdenes de trabajo/);
    assert.ok(tabla.includes(orden.folio), 'el listado impreso respeta el filtro actual');
    await listado.close();
    assert.deepEqual(errores, []);
    await context.close();
  }
});

test('producción → inventarios: «Ver en Inventarios» del detalle de la unidad abre el consumo filtrado por esa UP', async () => {
  // El detalle de partida de Rutas se retiró: sus materiales están en el detalle de la unidad (SPEC-PRODUCCION RP-14).
  const {context, page, errores} = await login('admin-lab');
  await irAProduccion(page);
  const [u] = await q(`SELECT pu.code FROM production_units pu WHERE pu.status='en_flujo'
    AND EXISTS(SELECT 1 FROM stock_reservations sr WHERE sr.work_id=pu.work_id) ORDER BY pu.unit_number LIMIT 1`);
  assert.ok(u, 'la semilla tiene una UP en flujo con material');
  const codigo = u.code;
  await page.locator(`article[aria-label="Unidad de Producción ${codigo}"]`).getByTitle('Ver detalle de la unidad').first().click(); // el código (RP-13: el nombre también lo abre)
  const detalle = page.getByRole('dialog');
  await detalle.getByRole('heading', {name: 'Materiales'}).waitFor();
  await detalle.getByRole('button', {name: 'Ver en Inventarios'}).click();
  const busqueda = page.getByPlaceholder('Buscar orden o trabajo…');
  await busqueda.waitFor({timeout: 15000});
  assert.equal(await busqueda.inputValue(), codigo);
  await page.locator('[data-testid="inv-consumo-up-fila"]').first().waitFor({timeout: 15000});
  const filas = await page.locator('[data-testid="inv-consumo-up-fila"]').allInnerTexts();
  assert.ok(filas.length >= 1 && filas.every(f => f.includes(codigo)), 'solo la UP del detalle');
  assert.deepEqual(errores, []);
  await context.close();
});
