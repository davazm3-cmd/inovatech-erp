// Cierre de las filas de la matriz verificadas antes solo por API (fase 3): cada prueba ejecuta la operación DESDE LA
// INTERFAZ con inicio de sesión real en Keycloak, confirma el resultado visible, consulta la base para la persistencia y
// comprueba el rol sin permiso (sin control en la interfaz y 403 del servidor). MODIFICA datos: se ejecuta solo contra
// una base de PRUEBA y conviene correrla con el arnés aislado, que crea la base, levanta API y web y limpia al final:
//   node dev/erp/entorno-prueba.mjs --caso cierre --web 3022 --api 3122 -- node --test --test-concurrency=1 tests/erp-cierre.e2e.mjs
// Cada prueba prepara sus propios datos (con comandos reales de la API o, donde se indica, con preparación mínima en la
// base de prueba) y elige registros que ninguna otra prueba toca, así que la suite se puede repetir.
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdtempSync, writeFileSync, readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import pg from 'pg';
import {chromium} from 'playwright';
import {abrirModulo, tieneModulo, abrirVistaInventarios, abrirVistaInteligencia} from './_modulos.mjs';

import {abrirVistaProduccion, BUSCAR_ORDENES} from './_produccion.mjs';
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
const LAB = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const tag = randomUUID().slice(0, 6);
const carpeta = mkdtempSync(join(tmpdir(), 'erp-cierre-'));
let browser;

before(async () => {
  browser = await chromium.launch();
  const [lab] = await q('SELECT id FROM laboratory_context LIMIT 1');
  assert.equal(lab.id, LAB, 'laboratorio sintético esperado');
});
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
// Comando con la sesión del navegador (CSRF + clave de idempotencia): preparación de datos y comprobación del 403.
async function comando(page, path, body) {
  return page.evaluate(async ({path, body}) => {
    const s = await (await fetch('/api/v1/session')).json();
    const r = await fetch(`/api/v1${path}`, {method: 'POST', headers: {'Content-Type': 'application/json', 'X-CSRF-Token': s.csrf_token,
      'Idempotency-Key': crypto.randomUUID()}, body: JSON.stringify(body)});
    return {status: r.status, body: await r.json().catch(() => null)};
  }, {path, body});
}
const lectura = (page, path) => page.evaluate(async (p) => {
  const r = await fetch(`/api/v1${p}`);
  return {status: r.status, body: await r.json().catch(() => null)};
}, path);
const usuarioId = async (page) => (await lectura(page, '/session')).body.user_id;
// Abre el detalle rápido de la orden y espera a «Progreso productivo», que se dibuja en el mismo paso que las acciones
// permitidas (AccionesOrden): así una comprobación de «sin botón» no se cumple solo porque el panel aún no cargó.
async function abrirOrden(page, folio) {
  await page.getByPlaceholder(BUSCAR_ORDENES).fill(folio);
  await page.locator('table tbody tr').filter({hasText: folio}).first().click();
  await page.getByRole('dialog').filter({hasText: folio}).getByText('Progreso productivo').first().waitFor({timeout: 20000});
}
async function irAProduccion(page) {
  await abrirModulo(page, 'Producción');
  await page.waitForSelector('section[aria-label^="Estación"]');
}
// Órdenes en revisión de clientes activos que ninguna otra prueba usó todavía (se marcan por folio en la propia prueba).
async function ordenEnRevision(excluir = []) {
  const [o] = await q(`SELECT oa.order_id AS id,oa.folio FROM order_admin oa JOIN orders o ON o.id=oa.order_id
    JOIN customer_profiles cp ON cp.customer_id=o.customer_id
    WHERE oa.review_status='en_revision' AND cp.status='activo' AND NOT (oa.folio=ANY($1::text[]))
      AND NOT EXISTS(SELECT 1 FROM order_reviews r WHERE r.order_id=oa.order_id)
    ORDER BY oa.folio_number LIMIT 1`, [excluir]);
  assert.ok(o, 'hay una orden en revisión de un cliente activo sin revisiones previas');
  return o;
}
const usados = [];
// Espera a que una condición sobre la base se cumpla (las escrituras de la interfaz son asíncronas respecto a la prueba).
async function hasta(fn, segundos = 15) {
  for (let i = 0; i < segundos * 4; i++) {
    if (await fn()) return;
    await new Promise(r => setTimeout(r, 250));
  }
  assert.fail('la condición no se cumplió a tiempo');
}
// Si un paso de la interfaz falla, deja una captura para diagnosticarlo.
async function conCaptura(page, nombre, fn) {
  try {
    return await fn();
  } catch (e) {
    const ruta = join(carpeta, `${nombre}.png`);
    await page.screenshot({path: ruta, fullPage: true}).catch(() => {});
    e.message += ` (captura: ${ruta})`;
    throw e;
  }
}

test('avisos (campana): el aviso de una revisión llega a su audiencia, se marca leído y persiste; otra audiencia no lo ve', async () => {
  const orden = await ordenEnRevision(usados);
  usados.push(orden.folio);
  // Preparación: coordinación devuelve la orden con observaciones (genera un aviso para quien lee órdenes).
  const coord = await login('coordinador');
  const [rev] = await q('SELECT revision::text AS r FROM order_admin WHERE order_id=$1', [orden.id]);
  const r = await comando(coord.page, `/tablero/ordenes/${orden.id}/revision`, {expected_revision: rev.r, observations: `Falta la toma de color (aviso e2e ${tag})`});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  await coord.context.close();
  const titulo = `Orden ${orden.folio} requiere corrección`;
  const [aviso] = await q('SELECT id,audience_permission FROM notifications WHERE title=$1 ORDER BY created_at DESC LIMIT 1', [titulo]);
  assert.equal(aviso.audience_permission, 'ordenes.leer');

  const {context, page, errores} = await login('recepcion');
  const yo = await usuarioId(page);
  const noLeidos = async () => Number((await q(`SELECT count(*) FROM notifications n WHERE n.audience_permission IN
      (SELECT permission FROM role_permissions rp JOIN user_roles ur ON (ur.laboratory_id,ur.role_id)=(rp.laboratory_id,rp.role_id) WHERE ur.user_id=$1 AND rp.scope='laboratorio')
    AND NOT EXISTS(SELECT 1 FROM notification_reads x WHERE x.notification_id=n.id AND x.user_id=$1)
    AND NOT EXISTS(SELECT 1 FROM notification_resolutions s WHERE s.notification_id=n.id
      AND NOT EXISTS(SELECT 1 FROM notification_unread_marks u WHERE u.notification_id=n.id AND u.user_id=$1))`, [yo]))[0].count);
  const campana = page.getByRole('button', {name: 'Notificaciones'});
  const antes = await noLeidos();
  assert.ok(antes >= 1);
  // La insignia se dibuja cuando llega /avisos: se espera a que muestre los no leídos de la base (no se lee al instante).
  await campana.getByText(String(antes > 99 ? '99+' : antes), {exact: true}).waitFor({timeout: 15000});
  assert.ok((await campana.innerText()).includes(String(antes > 99 ? '99+' : antes)), 'la insignia muestra los no leídos de la base');
  await campana.click();
  const item = page.locator('li').filter({hasText: titulo}).getByRole('button');
  await item.waitFor();
  assert.equal(await item.getAttribute('title'), 'Marcar como leído');
  await item.click();
  await page.waitForFunction(t => [...document.querySelectorAll('li button')].some(b => b.textContent.includes(t) && b.title === 'Marcar como no leído'), titulo);
  assert.equal((await q('SELECT count(*)::int AS n FROM notification_reads WHERE notification_id=$1 AND user_id=$2', [aviso.id, yo]))[0].n, 1, 'lectura persistida');
  assert.equal(await noLeidos(), antes - 1);
  // Persistencia tras recargar.
  await page.reload();
  await page.waitForSelector('[data-testid="aviso-entorno"]');
  await page.getByRole('button', {name: 'Notificaciones'}).click();
  assert.equal(await page.locator('li').filter({hasText: titulo}).getByRole('button').getAttribute('title'), 'Marcar como no leído');
  // Audiencia: recepción no tiene equipos.leer, así que no ve los avisos de Equipos (la base sí los tiene).
  const [equipos] = await q("SELECT count(*)::int AS n FROM notifications WHERE audience_permission='equipos.leer'");
  assert.ok(equipos.n > 0, 'hay avisos de Equipos en la base');
  const api = await lectura(page, '/avisos?limit=100');
  assert.equal(api.status, 200);
  assert.ok(api.body.items.every(n => n.module !== 'equipos'), 'la API no entrega avisos de otra audiencia');
  // Volver a «no leído» borra la lectura; después «Marcar todas» deja en cero los no leídos de este usuario.
  const persistido = page.locator('li').filter({hasText: titulo}).getByRole('button');
  await persistido.click();
  await page.waitForFunction(t => [...document.querySelectorAll('li button')].some(b => b.textContent.includes(t) && b.title === 'Marcar como leído'), titulo);
  await hasta(async () => (await noLeidos()) === antes);
  assert.equal((await q('SELECT count(*)::int AS n FROM notification_reads WHERE notification_id=$1 AND user_id=$2', [aviso.id, yo]))[0].n, 0);
  await page.getByRole('button', {name: /Marcar todas/}).click();
  await hasta(async () => (await noLeidos()) === 0);
  await page.waitForFunction(t => [...document.querySelectorAll('li button')].some(b => b.textContent.includes(t) && b.title === 'Marcar como no leído'), titulo);
  assert.deepEqual(errores, []);
  await context.close();
});

test('revisión «requiere corrección»: observación obligatoria, la orden queda devuelta sin cargo ni UP; técnico 403', async () => {
  const orden = await ordenEnRevision(usados);
  usados.push(orden.folio);
  const {context, page, errores} = await login('coordinador');
  await abrirOrden(page, orden.folio);
  await page.getByRole('button', {name: 'Revisar'}).click();
  const dialogo = page.getByRole('dialog');
  await dialogo.getByRole('button', {name: 'Requiere corrección'}).click();
  const devolver = dialogo.getByRole('button', {name: 'Devolver con observaciones'});
  assert.equal(await devolver.isDisabled(), true, 'sin observaciones no se puede devolver');
  const texto = `Falta indicar el material del provisional (e2e ${tag})`;
  await dialogo.getByPlaceholder('Qué falta o qué se debe corregir').fill(texto);
  await devolver.click();
  await page.waitForSelector(`text=${orden.folio} devuelta con observaciones`);
  const [r] = await q(`SELECT oa.review_status,(SELECT outcome FROM order_reviews x WHERE x.order_id=oa.order_id ORDER BY at DESC LIMIT 1) AS outcome,
      (SELECT observations FROM order_reviews x WHERE x.order_id=oa.order_id ORDER BY at DESC LIMIT 1) AS obs,
      (SELECT count(*)::int FROM charges c WHERE c.order_id=oa.order_id) AS cargos,(SELECT count(*)::int FROM production_units u WHERE u.order_id=oa.order_id) AS ups
    FROM order_admin oa WHERE oa.order_id=$1`, [orden.id]);
  assert.deepEqual(r, {review_status: 'requiere_correccion', outcome: 'requiere_correccion', obs: texto, cargos: 0, ups: 0});
  // Visible: la bitácora de la orden registra la revisión con su observación.
  const act = await lectura(page, `/tablero/ordenes/${orden.id}/actividad`);
  assert.ok(act.body.items.some(e => e.type === 'revision_con_observaciones' && (e.detail || '').includes(texto)));
  await context.close();
  // Sin permiso de revisión: el técnico no ve «Revisar» y el servidor responde 403.
  const tec = await login('tecnico');
  const otra = await ordenEnRevision(usados);
  await abrirOrden(tec.page, otra.folio);
  assert.equal(await tec.page.getByRole('button', {name: 'Revisar'}).count(), 0);
  const [rev] = await q('SELECT revision::text AS r FROM order_admin WHERE order_id=$1', [otra.id]);
  assert.equal((await comando(tec.page, `/tablero/ordenes/${otra.id}/revision`, {expected_revision: rev.r, observations: 'x'})).status, 403);
  assert.deepEqual([...errores, ...tec.errores], []);
  await tec.context.close();
});

test('incorporar a producción: aprobar sin incorporar y luego «Incorporar» crea una UP por trabajo; recepción 403', async () => {
  const orden = await ordenEnRevision(usados);
  usados.push(orden.folio);
  const {context, page, errores} = await login('coordinador');
  await abrirOrden(page, orden.folio);
  await page.getByRole('button', {name: 'Revisar'}).click();
  const dialogo = page.getByRole('dialog');
  await dialogo.waitFor();
  await page.waitForSelector('text=Fecha compromiso');
  const casilla = dialogo.getByRole('checkbox');
  assert.equal(await casilla.getAttribute('aria-checked'), 'true', 'incorporar al aprobar viene marcado por defecto');
  await casilla.click();
  assert.equal(await casilla.getAttribute('aria-checked'), 'false');
  await dialogo.getByRole('button', {name: 'Aprobar orden'}).click();
  await page.waitForSelector(`text=${orden.folio} aprobada`, {timeout: 15000});
  const estado = async () => (await q(`SELECT oa.review_status,oa.incorporation_status,(SELECT count(*)::int FROM production_units u WHERE u.order_id=oa.order_id) AS ups,
      (SELECT count(*)::int FROM works w WHERE w.order_id=oa.order_id) AS trabajos,(SELECT count(*)::int FROM charges c WHERE c.order_id=oa.order_id) AS cargos
    FROM order_admin oa WHERE oa.order_id=$1`, [orden.id]))[0];
  let e = await estado();
  assert.equal(e.review_status, 'revisada_conforme');
  assert.notEqual(e.incorporation_status, 'incorporada');
  assert.equal(e.ups, 0);
  assert.equal(e.cargos, 1, 'el cargo nace al aprobar');
  // Recepción (sin ordenes.revisar) no puede incorporar: 403 del servidor.
  const rec = await login('recepcion');
  const [rv] = await q('SELECT revision::text AS r FROM order_admin WHERE order_id=$1', [orden.id]);
  assert.equal((await comando(rec.page, `/tablero/ordenes/${orden.id}/incorporacion`, {expected_revision: rv.r})).status, 403);
  await abrirOrden(rec.page, orden.folio);
  assert.equal(await rec.page.getByRole('button', {name: 'Incorporar a producción'}).count(), 0);
  await rec.context.close();
  // Desde la interfaz: tras aprobar, el detalle abierto se actualiza solo y ofrece «Incorporar a producción».
  await page.getByRole('button', {name: 'Incorporar a producción'}).click({timeout: 15000});
  await page.waitForSelector(`text=${orden.folio} incorporada`, {timeout: 15000});
  e = await estado();
  assert.equal(e.incorporation_status, 'incorporada');
  assert.equal(e.ups, e.trabajos, 'una UP por trabajo');
  const ups = await q('SELECT code FROM production_units WHERE order_id=$1 ORDER BY unit_number', [orden.id]);
  await page.keyboard.press('Escape');
  await irAProduccion(page);
  for (const u of ups) await page.locator(`article[aria-label="Unidad de Producción ${u.code}"]`).waitFor();
  assert.deepEqual(errores, []);
  await context.close();
});

test('cambiar datos con motivo: validaciones (sin motivo, fecha pasada 422), cambio persistido con bitácora y auditoría; técnico 403', async () => {
  const [orden] = await q(`SELECT oa.order_id AS id,oa.folio,oa.priority FROM order_admin oa WHERE oa.review_status='revisada_conforme'
    AND oa.delivered_at IS NULL AND oa.priority<>'alta' AND NOT (oa.folio=ANY($1::text[])) ORDER BY oa.folio_number DESC LIMIT 1`, [usados]);
  assert.ok(orden);
  usados.push(orden.folio);
  const {context, page, errores} = await login('coordinador');
  await abrirOrden(page, orden.folio);
  await page.getByRole('button', {name: 'Cambiar datos'}).click();
  const dialogo = page.getByRole('dialog').filter({hasText: `Cambiar datos de ${orden.folio}`});
  const guardar = dialogo.getByRole('button', {name: 'Guardar cambios'});
  await dialogo.getByRole('combobox').first().click();
  await page.getByRole('option', {name: 'Alta'}).click();
  assert.equal(await guardar.isDisabled(), true, 'sin motivo no se guarda');
  // Fecha pasada: el servidor la rechaza (422) y nada cambia.
  await dialogo.locator('input[type="date"]').fill('2000-01-01');
  await dialogo.locator('textarea').fill(`Prueba de fecha pasada (e2e ${tag})`);
  await guardar.click();
  await page.waitForSelector('text=/fecha compromiso no puede ser anterior a hoy/');
  assert.equal((await q('SELECT priority FROM order_admin WHERE order_id=$1', [orden.id]))[0].priority, orden.priority);
  // Fecha válida (dentro de 20 días) con motivo.
  const fecha = (await q("SELECT ((now() AT TIME ZONE 'America/Mexico_City')::date+20)::text AS f"))[0].f;
  await dialogo.locator('input[type="date"]').fill(fecha);
  const motivo = `El cliente adelanta la cita (e2e ${tag})`;
  await dialogo.locator('textarea').fill(motivo);
  await guardar.click();
  await page.waitForSelector(`text=${orden.folio} actualizada`);
  const [a] = await q(`SELECT oa.priority,oa.committed_due_date::text AS f,
      (SELECT detail FROM order_events e WHERE e.order_id=oa.order_id AND e.type='datos_actualizados' ORDER BY at DESC LIMIT 1) AS detalle,
      (SELECT data->>'reason' FROM audit_entries x WHERE x.entity_id=oa.order_id AND x.action='orden_actualizada' ORDER BY occurred_at DESC LIMIT 1) AS auditoria
    FROM order_admin oa WHERE oa.order_id=$1`, [orden.id]);
  assert.deepEqual(a, {priority: 'alta', f: fecha, detalle: motivo, auditoria: motivo});
  await context.close();
  // Sin permiso (técnico): sin botón y 403 del servidor.
  const tec = await login('tecnico');
  await abrirOrden(tec.page, orden.folio);
  assert.equal(await tec.page.getByRole('button', {name: 'Cambiar datos'}).count(), 0);
  const [rv] = await q('SELECT revision::text AS r FROM order_admin WHERE order_id=$1', [orden.id]);
  assert.equal((await comando(tec.page, `/tablero/ordenes/${orden.id}/datos`, {expected_revision: rv.r, priority: 'normal', reason: 'x'})).status, 403);
  assert.deepEqual([...errores, ...tec.errores], []);
  await tec.context.close();
});

test('trazabilidad de materiales por UP: la pestaña muestra los movimientos con lote y la demanda pendiente de la base; lectura con ordenes.leer', async () => {
  // Una UP con movimientos de material registrados (surtido o consumo) y su demanda pendiente.
  const [u] = await q(`SELECT pu.code,pu.work_id FROM production_units pu WHERE EXISTS(SELECT 1 FROM stock_movements m WHERE m.work_id=pu.work_id
    AND m.movement_type IN ('surtido','consumo')) ORDER BY pu.unit_number LIMIT 1`);
  assert.ok(u, 'la semilla tiene UP con material entregado');
  // Movimientos del trabajo (surtido, consumo, devolución y merma) y consumos desde lo entregado (no mueven el almacén).
  const movimientos = await q(`SELECT l.code AS lote FROM stock_movements m JOIN stock_lots l ON l.id=m.lot_id
      WHERE m.work_id=$1 AND m.movement_type IN ('surtido','consumo','devolucion','merma')
    UNION ALL SELECT l.code FROM inventory_consumptions co JOIN stock_lots l ON l.id=co.lot_id WHERE co.work_id=$1 AND co.movement_id IS NULL`, [u.work_id]);
  const {context, page, errores} = await login('coordinador');
  await irAProduccion(page);
  await abrirVistaProduccion(page, 'trazabilidad');
  await page.getByPlaceholder('Buscar por UP, orden, material o lote…').fill(u.code);
  for (const m of movimientos) await page.locator('table tbody tr').filter({hasText: u.code}).filter({hasText: m.lote}).first().waitFor({timeout: 15000});
  // Lo que muestra la interfaz es lo que entrega la API, y la API coincide con la base.
  const api = (await lectura(page, `/produccion/trazabilidad?q=${encodeURIComponent(u.code)}`)).body;
  const delApi = api.items.filter(i => i.unit_code === u.code);
  assert.equal(delApi.length, movimientos.length, 'un renglón por movimiento de la base');
  const pendientesBase = await q(`SELECT sk.display_name AS sku,r.fulfilled,r.quantity FROM stock_reservations r JOIN skus sk ON sk.id=r.sku_id
    JOIN production_units pu ON pu.work_id=r.work_id WHERE r.work_id=$1 AND r.status IN ('reservada','faltante') AND pu.status<>'entregada'`, [u.work_id]);
  assert.equal(api.pendientes.filter(p => p.unit_code === u.code).length, pendientesBase.length);
  // En la interfaz: al elegir la UP, el bloque «Material pendiente de surtir» muestra exactamente su demanda pendiente.
  // (Sin UP elegida, el bloque lista la demanda pendiente de todo el laboratorio: la búsqueda filtra solo los movimientos.)
  await page.getByRole('combobox').filter({hasText: 'Todas las unidades'}).click();
  await Promise.all([
    // La interfaz crea un corte (POST .../materiales/consultas con unit_id) y lo pagina desde /produccion/materiales.
    page.waitForResponse(r => r.url().includes('/api/v1/produccion/materiales/consultas') && (r.request().postData() ?? '').includes('unit_id') && r.status() === 201),
    page.getByRole('option').filter({hasText: new RegExp(`^${u.code} · `)}).click(),
  ]);
  await page.waitForTimeout(300); // la respuesta ya llegó; se deja dibujar el resultado
  if (pendientesBase.length) {
    await page.getByText(new RegExp(`^Material pendiente de surtir · ${pendientesBase.length} ·`)).waitFor({timeout: 15000});
    for (const r of pendientesBase) await page.locator('tr').filter({hasText: u.code}).filter({hasText: r.sku}).first().waitFor();
  } else {
    await page.locator('table tbody tr').filter({hasText: u.code}).first().waitFor();
    assert.equal(await page.getByText(/Material pendiente de surtir/).count(), 0);
  }
  await context.close();
  // Permisos: la lectura exige produccion.leer u ordenes.leer, y los nueve roles sintéticos tienen ordenes.leer, así que
  // ningún rol de la interfaz queda sin acceso; el 403 sin ninguno de los dos se prueba en API:lecturas con un usuario
  // sintético. Recepción (solo ordenes.leer) consulta la misma trazabilidad.
  const rec = await login('recepcion');
  assert.equal((await lectura(rec.page, `/produccion/trazabilidad?q=${encodeURIComponent(u.code)}`)).status, 200);
  assert.deepEqual([...errores, ...rec.errores], []);
  await rec.context.close();
});

test('surtido heredado con lote retenido: la interfaz lo marca no elegible y, si se retiene durante la captura, el servidor rechaza (409) sin mover existencias', async () => {
  // Preparación en la base de prueba: un artículo nuevo con dos lotes vigentes en el almacén por omisión y una reserva de
  // una orden real (como lo haría el consumidor del despachador). Se inserta con el rol propietario porque el alta de
  // existencias por recepción de compra es otro recorrido; aquí solo importa la elegibilidad en el surtido.
  const [orden] = await q(`SELECT o.id,oa.folio,w.id AS work_id FROM orders o JOIN order_admin oa ON oa.order_id=o.id JOIN works w ON w.order_id=o.id
    WHERE oa.review_status='revisada_conforme' AND oa.delivered_at IS NULL ORDER BY oa.folio_number LIMIT 1`);
  const [ev] = await q("SELECT id FROM business_events WHERE order_id=$1 ORDER BY created_at LIMIT 1", [orden.id]);
  const almacen = {id: 'a1a1a1a1-0000-4000-8000-000000000001'}; // almacén por omisión del laboratorio sintético (config.js)
  const sku = randomUUID(), loteA = randomUUID(), loteB = randomUUID(), reserva = randomUUID();
  const actor = (await q("SELECT id FROM users WHERE display_name LIKE 'Ana García%' LIMIT 1"))[0].id;
  await db.query(`INSERT INTO skus(laboratory_id,id,code,display_name,unit,synthetic,active) VALUES($1,$2,$3,$4,'pieza',true,true)`, [LAB, sku, `SKU-E2E-${tag}`.toUpperCase(), `Material e2e ${tag} · SINTÉTICO`]);
  for (const [lote, codigo] of [[loteA, `L-A-${tag}`], [loteB, `L-B-${tag}`]]) {
    await db.query(`INSERT INTO stock_lots(laboratory_id,id,sku_id,code,expires_at) VALUES($1,$2,$3,$4,(now()+interval '1 year')::date)`, [LAB, lote, sku, codigo.toUpperCase()]);
    await db.query(`INSERT INTO stock_movements(laboratory_id,id,sku_id,lot_id,warehouse_id,movement_type,quantity,unit,actor_id,reason)
      VALUES($1,$2,$3,$4,$5,'recepcion',5,'pieza',$6,'preparación e2e')`, [LAB, randomUUID(), sku, lote, almacen.id, actor]);
  }
  await db.query(`INSERT INTO stock_reservations(laboratory_id,id,order_id,work_id,sku_id,warehouse_id,quantity,unit,status,source_event_id)
    VALUES($1,$2,$3,$4,$5,$6,2,'pieza','reservada',$7)`, [LAB, reserva, orden.id, orden.work_id, sku, almacen.id, ev.id]);
  const codigoA = `L-A-${tag}`.toUpperCase(), codigoB = `L-B-${tag}`.toUpperCase();

  const {context, page, errores} = await login('almacen');
  // Retención del lote A (cuarentena) con el comando real de Inventarios.
  let r = await comando(page, '/inventario/retenciones', {lot_id: loteA, warehouse_id: null, kind: 'cuarentena', reason: `Inspección de recepción (e2e ${tag})`});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  await abrirModulo(page, 'Inventarios');
  await abrirVistaInventarios(page, 'surtido');
  await page.getByTestId('inv-surtir-abrir').click();
  await page.getByTestId('inv-surtir-orden').click();
  await page.getByRole('option').filter({hasText: orden.folio}).first().click();
  await page.getByTestId('inv-surtir-retenidos').filter({hasText: codigoA}).waitFor();
  const reservaCasilla = page.getByRole('checkbox', {name: new RegExp(`· SKU-E2E-${tag}`, 'i')});
  await reservaCasilla.check();
  const filaA = page.locator('tr').filter({hasText: codigoA});
  await filaA.filter({hasText: /No elegible: retenido/}).waitFor({timeout: 15000});
  assert.equal(await filaA.locator('input').first().isDisabled(), true, 'el lote retenido no admite cantidad');
  const filaB = page.locator('tr').filter({hasText: codigoB});
  await filaB.filter({hasText: 'Elegible'}).waitFor();
  await filaB.locator('input').first().fill('1');
  await page.getByRole('button', {name: 'Revisar resumen'}).click();
  await page.getByRole('region', {name: 'Resumen del surtido'}).waitFor();
  // Otra sesión retiene el lote B mientras el resumen está abierto: el servidor decide y rechaza.
  r = await comando(page, '/inventario/retenciones', {lot_id: loteB, warehouse_id: null, kind: 'bloqueo', reason: `Bloqueo concurrente (e2e ${tag})`});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  await page.getByRole('button', {name: 'Confirmar surtido'}).click();
  const rechazo = page.locator('[role="alert"][data-code="LOTE_NO_ELEGIBLE"]');
  await rechazo.waitFor({timeout: 15000});
  assert.match(await rechazo.innerText(), /tiene una retención activa/);
  // AUD-123: el detalle del servidor se muestra sin su código técnico («LOTE_NO_ELEGIBLE: lote …» → «Lote …»); el código queda en data-code.
  assert.match(await rechazo.innerText(), new RegExp(`Detalle del servidor: Lote ${loteB} retenido`));
  assert.doesNotMatch(await rechazo.innerText(), /LOTE_NO_ELEGIBLE/);
  assert.match(await rechazo.innerText(), /Lo capturado se conserva sin cambios/);
  const [m] = await q(`SELECT count(*)::int AS n FROM stock_movements WHERE sku_id=$1 AND movement_type='surtido'`, [sku]);
  assert.equal(m.n, 0, 'ninguna salida registrada');
  // D3 (David, 2026-10-04): al retener el lote B ya no queda existencia utilizable; la reserva protegida pasa sola a faltante,
  // con su acción «degradada», y Almacén recibe el aviso.
  const [res] = await q('SELECT fulfilled::text AS f,status FROM stock_reservations WHERE id=$1', [reserva]);
  assert.deepEqual(res, {f: '0.0000', status: 'faltante'});
  const [acc] = await q("SELECT action,previous_status FROM inventory_reservation_actions WHERE reservation_id=$1", [reserva]);
  assert.deepEqual(acc, {action: 'degradada', previous_status: 'reservada'});
  await context.close();
  // Sin permiso de surtir (técnico): sin botón y 403 del servidor.
  const tec = await login('tecnico');
  await abrirModulo(tec.page, 'Inventarios');
  await abrirVistaInventarios(tec.page, 'surtido');
  await tec.page.getByTestId('inv-sc-fila').first().waitFor({timeout: 20000});
  assert.equal(await tec.page.getByTestId('inv-surtir-abrir').count(), 0);
  r = await comando(tec.page, '/inventario/surtidos', {contract_version: '1', order_id: orden.id, warehouse_id: almacen.id, lines: [{reservation_id: reserva, lot_id: loteB, quantity: '1'}]});
  assert.equal(r.status, 403);
  assert.deepEqual([...errores, ...tec.errores], []);
  await tec.context.close();
});

test('devolver a estación sin retrabajo: desde el tablero y desde la inspección, sin crear retrabajo ni NC; calidad sin produccion.operar 403', async () => {
  const {context, page, errores} = await login('coordinador');
  await irAProduccion(page);
  const [u] = await q(`SELECT pu.code,pu.id,pu.node_ordinal FROM production_units pu JOIN stations s ON s.id=pu.station_id WHERE pu.status='en_flujo'
    AND s.kind='operativa' AND pu.node_ordinal>1 AND NOT EXISTS(SELECT 1 FROM reworks r WHERE r.unit_id=pu.id AND r.status<>'completado')
    ORDER BY pu.unit_number DESC LIMIT 1`);
  const retrabajos = async (id) => (await q('SELECT count(*)::int AS n FROM reworks WHERE unit_id=$1', [id]))[0].n;
  const antes = await retrabajos(u.id);
  const card = page.locator(`article[aria-label="Unidad de Producción ${u.code}"]`);
  // «Regresar a estación…» vive en «⋯» de la tarjeta (SPEC-PRODUCCION RP-13).
  await card.getByRole('button', {name: `Más acciones para ${u.code}`}).click();
  await page.getByRole('menuitem', {name: /Regresar a estación/}).click();
  await page.locator('#ret-station').click(); await page.getByRole('option').first().click();
  await page.locator('#ret-type').click(); await page.getByRole('option', {name: 'Retorno operativo'}).click();
  await page.locator('#ret-cause').click(); await page.getByRole('option').first().click();
  await page.getByRole('button', {name: 'Confirmar regreso'}).click();
  await page.waitForSelector(`text=${u.code} regresada`);
  // El regreso deja su evento «regreso» y, después, la «entrada» a la estación de destino.
  const [ev] = await q(`SELECT type,return_type,to_node FROM production_unit_events WHERE unit_id=$1 AND type='regreso' ORDER BY seq DESC LIMIT 1`, [u.id]);
  assert.deepEqual([ev.type, ev.return_type], ['regreso', 'retorno-operativo']);
  assert.ok(ev.to_node < u.node_ordinal);
  assert.equal((await q('SELECT node_ordinal FROM production_units WHERE id=$1', [u.id]))[0].node_ordinal, ev.to_node);
  assert.equal(await retrabajos(u.id), antes, 'un retorno operativo no crea retrabajo');
  await context.close();

  // Desde la inspección: admin-lab (inspecciona y opera) devuelve una UP que está en Calidad.
  const coord = await login('coordinador');
  const [v] = await q(`SELECT pu.code,pu.id FROM production_units pu JOIN stations s ON s.id=pu.station_id WHERE pu.status='en_flujo' AND s.kind='operativa'
    AND pu.quality_status<>'rechazada' AND NOT EXISTS(SELECT 1 FROM reworks r WHERE r.unit_id=pu.id AND r.status<>'completado')
    AND pu.id<>$1 ORDER BY pu.unit_number LIMIT 1`, [u.id]);
  for (let i = 0; i < 20; i++) {
    const [x] = await q('SELECT pu.revision::text AS revision,s.kind FROM production_units pu JOIN stations s ON s.id=pu.station_id WHERE pu.id=$1', [v.id]);
    if (x.kind === 'calidad') break;
    const a = await comando(coord.page, `/produccion/unidades/${v.id}/avance`, {expected_revision: x.revision});
    assert.equal(a.status, 200, JSON.stringify(a.body));
  }
  await coord.context.close();
  const ncAntes = (await q('SELECT count(*)::int AS n FROM nonconformities WHERE unit_id=$1', [v.id]))[0].n;
  const adm = await login('admin-lab');
  await irAProduccion(adm.page);
  await adm.page.locator(`article[aria-label="Unidad de Producción ${v.code}"]`).getByRole('button', {name: 'Inspeccionar'}).click();
  await adm.page.waitForSelector('text=Checklist de inspección');
  await conCaptura(adm.page, 'inspeccion-devolver', async () => {
    await adm.page.getByRole('button', {name: 'Devolver a estación'}).click();
    // El destino viene preseleccionado con el paso inmediato anterior; se elige el primero de la ruta.
    const destino = adm.page.getByRole('combobox').filter({hasText: /^\d+\. /});
    await destino.click();
    const primero = adm.page.getByRole('option').first();
    const pasoDestino = Number((await primero.innerText()).match(/^(\d+)\./)[1]);
    await primero.click();
    await adm.page.getByRole('button', {name: 'Devolver', exact: true}).click();
    v.destino = pasoDestino;
    await adm.page.waitForSelector(`text=${v.code} devuelta a`);
  });
  const [ev2] = await q(`SELECT type,return_type,cause,to_node FROM production_unit_events WHERE unit_id=$1 AND type='regreso' ORDER BY seq DESC LIMIT 1`, [v.id]);
  assert.deepEqual(ev2, {type: 'regreso', return_type: 'retorno-operativo', cause: 'Devuelta desde inspección', to_node: v.destino});
  assert.equal((await q('SELECT node_ordinal FROM production_units WHERE id=$1', [v.id]))[0].node_ordinal, v.destino);
  assert.equal((await q('SELECT count(*)::int AS n FROM nonconformities WHERE unit_id=$1', [v.id]))[0].n, ncAntes, 'sin no conformidad');
  await adm.context.close();

  // Calidad inspecciona pero no opera el flujo: abre la inspección sin «Devolver a estación», la tarjeta no ofrece
  // «Regresar a estación…» (ni en «⋯») y el servidor responde 403.
  const cal = await login('calidad');
  const [enCalidad] = await q(`SELECT pu.code FROM production_units pu JOIN stations s ON s.id=pu.station_id WHERE pu.status='en_flujo' AND s.kind='calidad'
    AND pu.id<>$1 ORDER BY pu.unit_number LIMIT 1`, [v.id]);
  await irAProduccion(cal.page);
  const tarjeta = cal.page.locator(`article[aria-label="Unidad de Producción ${enCalidad.code}"]`);
  await tarjeta.getByRole('button', {name: 'Inspeccionar'}).click();
  await cal.page.waitForSelector('text=Checklist de inspección');
  await cal.page.getByRole('button', {name: 'Liberar calidad'}).waitFor();
  assert.equal(await cal.page.getByRole('button', {name: 'Devolver a estación'}).count(), 0);
  await cal.page.locator('[data-tab="tablero"]').click();
  await cal.page.waitForSelector('section[aria-label^="Estación"]');
  const tarjetaU = cal.page.locator(`article[aria-label="Unidad de Producción ${u.code}"]`);
  await tarjetaU.waitFor();
  await tarjetaU.getByRole('button', {name: `Más acciones para ${u.code}`}).click();
  await cal.page.getByRole('menuitem').first().waitFor();
  assert.equal(await cal.page.getByRole('menuitem', {name: /Regresar a estación/}).count(), 0, '«⋯» sin «Regresar a estación…»');
  await cal.page.keyboard.press('Escape');
  const [w] = await q('SELECT revision::text AS r FROM production_units WHERE id=$1', [v.id]);
  assert.equal((await comando(cal.page, `/produccion/unidades/${v.id}/regreso`, {expected_revision: w.r, to_node: 1, tipo: 'retorno-operativo', causa: 'x'})).status, 403);
  assert.deepEqual([...errores, ...adm.errores, ...cal.errores], []);
  await cal.context.close();
});

test('participación desde el avance del tablero (integración del API): se materializa y se ve en Destajo; la inválida queda en cuarentena con aviso', async () => {
  // El tablero de la interfaz NO envía `participacion` al completar (las participaciones se registran en Destajo, recorrido ya
  // verificado). Este campo del comando de avance es una vía de integración: aquí se ejerce con el comando real y se
  // comprueba que su resultado es visible en la interfaz (Destajo y avisos), sin crear una pantalla nueva.
  const {context, page, errores} = await login('coordinador');
  const personal = (await lectura(page, '/destajo/personal')).body;
  const responsable = (personal.items ?? personal)[0].id;
  const [u] = await q(`SELECT pu.id,pu.code,pu.revision::text AS revision FROM production_units pu JOIN stations s ON s.id=pu.station_id
    WHERE pu.status='en_flujo' AND s.kind='operativa' AND NOT EXISTS(SELECT 1 FROM reworks r WHERE r.unit_id=pu.id AND r.status<>'completado')
    ORDER BY pu.unit_number DESC OFFSET 1 LIMIT 1`);
  let r = await comando(page, `/produccion/unidades/${u.id}/avance`, {expected_revision: u.revision,
    participacion: {staff_id: responsable, evidencia: false, completitud: 'completa'}});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const [p] = await q(`SELECT p.code,v.source FROM piecework_participations p JOIN piecework_participation_versions v ON v.participation_id=p.id AND v.revision=1
    WHERE p.unit_id=$1 ORDER BY p.created_at DESC LIMIT 1`, [u.id]);
  assert.equal(p.source, 'tablero');
  await abrirModulo(page, 'Producción');
  await abrirVistaProduccion(page, 'destajo');
  await page.getByTestId(`unidad-${u.code}`).click();
  await page.getByTestId(`participacion-${p.code}`).waitFor({timeout: 15000});
  // Participación que pasa la validación del comando pero no la del destajo (CX-08: ya no hay colaboradores que la invaliden;
  // se fuerza con una restricción temporal de la base): el avance se registra, la participación queda en cuarentena y el aviso llega a quien registra destajo.
  const [u2] = await q('SELECT revision::text AS revision FROM production_units WHERE id=$1', [u.id]);
  const [x] = await q("SELECT count(*)::int AS n FROM piecework_quarantine WHERE unit_id=$1", [u.id]);
  const ddl = await db.connect();
  await ddl.query("SET lock_timeout='5s'");
  await ddl.query('ALTER TABLE piecework_participation_versions DROP CONSTRAINT IF EXISTS prueba_cuarentena');
  try {
    await ddl.query('ALTER TABLE piecework_participation_versions ADD CONSTRAINT prueba_cuarentena CHECK (work_minutes IS DISTINCT FROM 7777)');
    r = await comando(page, `/produccion/unidades/${u.id}/avance`, {expected_revision: u2.revision,
      participacion: {staff_id: responsable, evidencia: false, completitud: 'completa', tiempo_min: 7777}});
  } finally {
    await ddl.query('ALTER TABLE piecework_participation_versions DROP CONSTRAINT IF EXISTS prueba_cuarentena');
    await ddl.query('RESET lock_timeout');
    ddl.release();
  }
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal((await q("SELECT count(*)::int AS n FROM piecework_quarantine WHERE unit_id=$1", [u.id]))[0].n, x.n + 1);
  await page.reload();
  await page.waitForSelector('[data-testid="aviso-entorno"]');
  await page.getByRole('button', {name: 'Notificaciones'}).click();
  await page.locator('li').filter({hasText: 'Participación del tablero no registrada'}).first().waitFor();
  // Sin destajo.leer (técnico) no hay pestaña Destajo y la lectura responde 403.
  const tec = await login('tecnico');
  assert.equal((await lectura(tec.page, '/destajo/unidades')).status, 403);
  await irAProduccion(tec.page);
  await tec.page.locator('[data-tab="tablero"]').waitFor();
  assert.equal(await tec.page.locator('[data-tab="destajo"]').count(), 0);
  assert.deepEqual([...errores, ...tec.errores], []);
  await tec.context.close();
  await context.close();
});

test('confianza de los datos: cada cobertura de la interfaz es la de la API y una se recalcula contra la base', async () => {
  const {context, page, errores} = await login('direccion');
  await abrirModulo(page, 'Inteligencia de Negocios');
  await abrirVistaInteligencia(page, 'confianza');
  await page.locator('[data-cobertura]').first().waitFor({timeout: 20000});
  const api = (await lectura(page, '/inteligencia/salud')).body;
  for (const c of api.coberturas) {
    const fila = await page.locator(`[data-cobertura="${c.id}"]`).innerText();
    assert.ok(fila.includes(String(c.num)) && fila.includes(String(c.den)), `${c.id}: la interfaz muestra ${c.num}/${c.den}`);
  }
  const salidas = await q(`SELECT count(*) FILTER (WHERE EXISTS(SELECT 1 FROM piecework_participations pp WHERE pp.source_event_id=e.id))::int AS num,
    count(*)::int AS den FROM production_unit_events e WHERE e.type='salida'`);
  const destajo = api.coberturas.find(c => c.id === 'destajo_participacion');
  assert.deepEqual({num: destajo.num, den: destajo.den}, salidas[0], 'cobertura de destajo = consulta independiente a la base');
  assert.deepEqual(errores, []);
  await context.close();
});

// DEC-5 (David, 2026-10-05): en la semilla de desarrollo solo el usuario recepcion tiene el rol «Pagos y costos». Para probar la lectura de Destajo sin registrar,
// el administrador se lo da a Dirección y a Finanzas (como en Configuración → Usuarios) y se los quita al terminar.
const PAGOS_Y_COSTOS_SQL = {
  dar: "INSERT INTO user_roles(laboratory_id,user_id,role_id) SELECT laboratory_id,$1,id FROM roles WHERE label='Pagos y costos' ON CONFLICT DO NOTHING",
  quitar: "DELETE FROM user_roles WHERE user_id=$1 AND role_id=(SELECT id FROM roles WHERE label='Pagos y costos')",
};
// Lectores sin destajo.registrar: Calidad (con «Pagos y costos» y produccion.leer entra a Producción) y Finanzas. Dirección ya no lo es:
// desde la respuesta 42 (2026-10-22) tiene todos los permisos de Administración, también destajo.registrar.
const LECTORES_DESTAJO = ['a0000000-0000-4000-8000-000000000004', 'a0000000-0000-4000-8000-000000000007'];

test('evidencia de destajo: adjuntar, descargar con el mismo contenido y retirar con motivo desde la interfaz; calidad con «Pagos y costos» y finanzas solo leen, dirección también registra', async () => {
  for (const id of LECTORES_DESTAJO) await q(PAGOS_Y_COSTOS_SQL.dar, [id]);
  const [p] = await q(`SELECT p.id,p.code,pu.code AS unit_code FROM piecework_participations p JOIN production_units pu ON pu.id=p.unit_id
    JOIN piecework_participation_versions v ON v.participation_id=p.id AND v.revision=p.revision
    WHERE NOT v.voided AND NOT EXISTS(SELECT 1 FROM payroll_run_items i JOIN payroll_periods per ON per.id=i.period_id
      WHERE i.participation_id=p.id AND per.status IN ('aprobado','pagado')) ORDER BY p.created_at DESC LIMIT 1`);
  assert.ok(p, 'una participación no liquidada');
  const png = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8ffff3f0005fe02fea7d6a4ec0000000049454e44ae426082', 'hex');
  const archivo = join(carpeta, `evidencia-${tag}.png`);
  writeFileSync(archivo, png);
  const {context, page, errores} = await login('coordinador');
  await abrirModulo(page, 'Producción');
  await abrirVistaProduccion(page, 'destajo');
  await page.getByTestId(`unidad-${p.unit_code}`).click();
  const tarjeta = page.getByTestId(`participacion-${p.code}`);
  await tarjeta.getByRole('button', {name: 'Evidencia'}).click();
  const dialogo = page.getByRole('dialog').filter({hasText: 'Evidencia de la participación'});
  await dialogo.locator('input[type="file"]').setInputFiles(archivo);
  await page.waitForSelector('text=Evidencia adjuntada');
  const [adj] = await q(`SELECT id,byte_size::int AS bytes FROM attachments WHERE entity='participacion_destajo' AND entity_id=$1 AND withdrawn_at IS NULL
    ORDER BY uploaded_at DESC LIMIT 1`, [p.id]);
  assert.equal(adj.bytes, png.length);
  // Descarga desde la interfaz: el archivo recibido es idéntico al subido.
  const [descarga] = await Promise.all([page.waitForEvent('download'), dialogo.getByRole('button', {name: `Descargar evidencia-${tag}.png`}).click()]);
  assert.equal(descarga.suggestedFilename(), `evidencia-${tag}.png`);
  const destino = join(carpeta, `bajada-${tag}.png`);
  await descarga.saveAs(destino);
  assert.equal(Buffer.compare(readFileSync(destino), png), 0, 'contenido descargado = contenido subido');
  // Calidad con «Pagos y costos» (destajo.leer sin destajo.registrar): ve y descarga la evidencia, sin «Adjuntar» ni «Retirar»; el servidor le niega el retiro.
  const dir = await login('calidad');
  await abrirModulo(dir.page, 'Producción');
  await abrirVistaProduccion(dir.page, 'destajo');
  await dir.page.getByTestId(`unidad-${p.unit_code}`).click();
  await dir.page.getByTestId(`participacion-${p.code}`).getByRole('button', {name: 'Evidencia'}).click();
  const soloLectura = dir.page.getByRole('dialog').filter({hasText: 'Evidencia de la participación'});
  await soloLectura.getByRole('button', {name: `Descargar evidencia-${tag}.png`}).waitFor();
  assert.equal(await soloLectura.getByRole('button', {name: `Retirar evidencia-${tag}.png`}).count(), 0);
  assert.equal(await soloLectura.getByRole('button', {name: 'Adjuntar evidencia'}).count(), 0);
  assert.equal((await comando(dir.page, `/archivos/${adj.id}/retiro`, {reason: 'x'})).status, 403);
  // Dirección (todos los permisos de Administración, respuesta 42): también registra destajo, así que sí ve «Adjuntar» y «Retirar».
  const dirx = await login('direccion');
  await abrirModulo(dirx.page, 'Producción');
  await abrirVistaProduccion(dirx.page, 'destajo');
  await dirx.page.getByTestId(`unidad-${p.unit_code}`).click();
  await dirx.page.getByTestId(`participacion-${p.code}`).getByRole('button', {name: 'Evidencia'}).click();
  const conEscritura = dirx.page.getByRole('dialog').filter({hasText: 'Evidencia de la participación'});
  await conEscritura.getByRole('button', {name: `Retirar evidencia-${tag}.png`}).waitFor();
  assert.equal(await conEscritura.getByRole('button', {name: 'Adjuntar evidencia'}).count(), 1);
  assert.deepEqual(dirx.errores, []);
  await dirx.context.close();
  // Finanzas lee destajo por su API (no tiene el módulo Producción, que exige produccion.leer o calidad.leer): lista el
  // archivo y no puede retirarlo.
  const fin = await login('finanzas');
  const modulosFin = fin.page.locator('nav[aria-label="Módulos principales"]');
  await modulosFin.getByRole('button').first().waitFor();
  assert.equal(await tieneModulo(fin.page, 'Producción'), false);
  const lista = await lectura(fin.page, `/archivos?entidad=participacion_destajo&id=${p.id}`);
  assert.ok(lista.body.items.some(a => a.id === adj.id));
  assert.equal((await comando(fin.page, `/archivos/${adj.id}/retiro`, {reason: 'x'})).status, 403);
  // Retiro con motivo desde la interfaz (coordinación registra destajo).
  await dialogo.getByRole('button', {name: `Retirar evidencia-${tag}.png`}).click();
  const confirmar = dialogo.getByRole('button', {name: 'Retirar', exact: true});
  assert.equal(await confirmar.isDisabled(), true, 'sin motivo no se retira');
  await dialogo.getByPlaceholder('Motivo del retiro').fill(`Foto de otra UP (e2e ${tag})`);
  await confirmar.click();
  await page.waitForSelector('text=Archivo retirado de la evidencia');
  const [ret] = await q('SELECT withdraw_reason,withdrawn_by FROM attachments WHERE id=$1', [adj.id]);
  assert.deepEqual(ret, {withdraw_reason: `Foto de otra UP (e2e ${tag})`, withdrawn_by: await usuarioId(page)});
  assert.equal(await dialogo.getByRole('button', {name: `Descargar evidencia-${tag}.png`}).count(), 0, 'la lista ya no ofrece el archivo retirado');
  assert.equal((await lectura(page, `/archivos/${adj.id}/contenido`)).status, 410, 'un archivo retirado ya no se descarga');
  assert.equal((await lectura(dir.page, `/archivos/${adj.id}/contenido`)).status, 410);
  assert.deepEqual([...errores, ...dir.errores, ...fin.errores], []);
  await dir.context.close();
  await fin.context.close();
  await context.close();
  for (const id of LECTORES_DESTAJO) await q(PAGOS_Y_COSTOS_SQL.quitar, [id]);
});
