// Recorrido de navegador de las acciones secundarias de Logística (Playwright + login OIDC real + consultas a PostgreSQL).
// Continúa el estado que deja tests/logistica-browser.mjs; se ejecuta justo después, sobre la misma base:
//   node dev/erp/base-prueba.mjs logistica --recrear     (luego API + web en marcha, como en logistica-browser.mjs)
//   APP_ENV=desarrollo ERP_DB_NAME=innovatech_erp_local_test_logistica … node tests/logistica-browser.mjs
//   APP_ENV=desarrollo ERP_DB_NAME=innovatech_erp_local_test_logistica … node tests/logistica-acciones-browser.mjs [carpeta-capturas]
// Cada acción se hace en la interfaz y se comprueba en la base: navegar (sin mapas), devolución y cierre de acuse, cierre
// de rutas, reapertura de bulto, nuevo bulto / mover / descartar, datos del envío, excepción y resolución, retirar y
// agregar partidas, cancelar envío, consolidar desde el Centro (con búsqueda), nueva celda, editar y cancelar ruta,
// re-despacho del envío reconsolidado (receta, sello, celda nueva, ruta, carga) y devolución desde el Mensajero,
// recolecciones (editar, en ruta, recolectada, desvincular, cancelar; también desde el Mensajero), registrar efectivo,
// navegación desde Alertas y, con Finanzas, recepción con diferencia y conciliación con un pago en efectivo que Finanzas
// registra con su propio comando (registrarPago, contexto con la facultad payments.manual.record).
import assert from 'node:assert/strict';
import {mkdirSync, mkdtempSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {chromium} from 'playwright';
import {abrirModulo} from './_modulos.mjs';
import {abrirVistaProduccion} from './_produccion.mjs';
import {cargarConfig, ownerDb} from '../apps/api/src/config.js';

const config = cargarConfig();
if (!/_test_/.test(config.db.database)) throw new Error('Solo contra una base de prueba innovatech_erp_local_test_<caso>.');
const origin = config.origin;
const shots = process.argv[2] ?? null;
if (shots) mkdirSync(shots, {recursive: true});
const db = new pg.Pool(ownerDb(config));
const q1 = async (sql, args = []) => (await db.query(sql, args)).rows[0];
const log = (...x) => console.log('·', ...x);
const errores = [];
// Rechazos de la API de Logística (4xx/5xx) durante el recorrido: no se espera ninguno; se informan si algo falla.
const rechazos = [];
async function esperarFila(sql, args = [], intentos = 50) {
  for (let i = 0; i < intentos; i++) { const r = await q1(sql, args); if (r) return r; await new Promise((ok) => setTimeout(ok, 100)); }
  throw new Error(`Sin fila tras esperar: ${sql}`);
}
async function login(browser, username) {
  const context = await browser.newContext({viewport: {width: 1440, height: 900}});
  const page = await context.newPage();
  page.setDefaultTimeout(20000);
  page.on('pageerror', (e) => errores.push(`[${username}] pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errores.push(`[${username}] console: ${m.text()}`); });
  page.on('response', async (r) => {
    if (!r.url().includes('/api/v1/logistica/') || r.status() < 400) return;
    let code = '';
    try { code = (await r.json()).code ?? ''; } catch { /* sin cuerpo JSON */ }
    rechazos.push(`[${username}] ${r.status()} ${r.request().method()} ${new URL(r.url()).pathname} ${code}`);
  });
  await page.goto(`${origin}/`);
  await page.getByRole('button', {name: 'Iniciar sesión'}).click();
  await page.locator('#username').fill(username);
  await page.locator('#password').fill('Sintetico-local-123!');
  await page.locator('#kc-login').click();
  await page.waitForURL(`${origin}/`);
  await page.getByRole('navigation', {name: 'Módulos principales'}).waitFor();
  return {context, page};
}
const modulo = (page, name) => abrirModulo(page, name);
const tab = (page, id) => page.getByTestId(`tab-${id}`).click();
const toast = (page, text) => page.locator('[data-sonner-toast]').filter({hasText: text}).first().waitFor();
async function opcion(page, trigger, name) {
  await trigger.click();
  await page.getByRole('option', {name}).first().click();
}
// DV-1201-08: «no entregado» exige la foto de la parada; PNG mínimo válido para adjuntarla desde el diálogo.
const PNG = Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010806000000' + '1f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082', 'hex');
const firma = join(shots ?? mkdtempSync(join(tmpdir(), 'logistica-acciones-')), 'firma-parada.png');
writeFileSync(firma, PNG);
const foto = async (page, name) => { if (shots) await page.screenshot({path: join(shots, `${name}.png`), fullPage: false}); };
const dialogo = (page) => page.getByRole('dialog');
// Control de un campo del formulario por su etiqueta (Campo = etiqueta + control en el mismo contenedor).
const campo = (scope, etiqueta) => scope.getByText(etiqueta, {exact: true}).locator('xpath=..').locator('input:not([type=checkbox]), textarea, button[role=combobox]').first();
async function enviar(page, boton) {
  await dialogo(page).getByRole('button', {name: boton, exact: true}).click();
  try {
    await dialogo(page).waitFor({state: 'hidden', timeout: 10000});
  } catch {
    const avisos = await page.locator('[data-sonner-toast]').allInnerTexts();
    throw new Error(`El diálogo no se cerró tras «${boton}». Avisos visibles: ${avisos.join(' | ') || 'ninguno'} · rechazos: ${rechazos.slice(-3).join(' | ') || 'ninguno'}`);
  }
}
async function apiGet(page, path) { return (await page.request.get(`${origin}/api/v1${path}`)).json(); }
async function apiPost(page, path, data) {
  const s = await apiGet(page, '/session');
  const r = await page.request.post(`${origin}/api/v1${path}`, {data, headers: {Origin: origin, 'X-CSRF-Token': s.csrf_token, 'Idempotency-Key': randomUUID()}});
  return {status: r.status(), body: await r.json()};
}

const pre = await q1("SELECT id,code,status,customer_id FROM logistics_shipments WHERE code='CONS-00001'");
if (pre?.status !== 'en_ruta') throw new Error('Precondición: ejecuta antes tests/logistica-browser.mjs sobre una base recién creada (CONS-00001 debe seguir en ruta).');
const browser = await chromium.launch();
try {
  // ── 1. Logística ────────────────────────────────────────────────────────────────────────────────────────────────
  const L = await login(browser, 'logistica');
  const p = L.page;
  await modulo(p, 'Logística');
  const opciones = await apiGet(p, '/logistica/opciones');
  const mensajero = opciones.couriers.find((c) => c.id === opciones.my_courier_id) ?? opciones.couriers[0];

  // Mensajero · Navegar: dirección y ventana; mapas y GPS declarados fuera de alcance.
  await tab(p, 'mensajero');
  await p.getByTestId(`parada-${pre.code}`).getByRole('button', {name: 'Navegar'}).click();
  await dialogo(p).getByText('Mapas, navegación GPS y rastreo: no disponibles en este entorno').waitFor();
  await foto(p, 'a01-navegar');
  // Cerrar con su botón: un Escape enviado mientras la hoja aún se abre se pierde (fallaba sin carpeta de capturas).
  await dialogo(p).getByRole('button', {name: 'Cerrar', exact: true}).click();
  await dialogo(p).waitFor({state: 'hidden'});
  log('Mensajero: «Navegar» muestra dirección y ventana; mapas y GPS fuera de alcance');

  // Recepción · salida: devolver el envío en ruta y cerrar el acuse balanceado (0 entregados + 1 devuelto = 1).
  const acu = await q1('SELECT id,code FROM logistics_dispatches WHERE shipment_id=$1 AND closed_at IS NULL', [pre.id]);
  await tab(p, 'recepcion');
  await p.getByTestId('recepcion-salida').click();
  const filaAcuse = p.getByTestId(`acuse-${acu.code}`);
  await filaAcuse.getByRole('button', {name: 'Devolver'}).click();
  await dialogo(p).getByTestId('devolucion-evidencia').setInputFiles(firma);
  await dialogo(p).locator('textarea').fill('Consultorio cerrado por remodelación (prueba UI)');
  await enviar(p, 'Registrar devolución');
  const dev = await esperarFila(`SELECT s.status,s.route_id,d.status AS acuse,d.returned_count,b.status AS bulto,b.cell_id FROM logistics_shipments s
    JOIN logistics_dispatches d ON d.shipment_id=s.id JOIN logistics_packages b ON b.shipment_id=s.id WHERE s.id=$1 AND d.id=$2 AND d.status='devuelto'`, [pre.id, acu.id]);
  assert.deepEqual(dev, {status: 'resguardo', route_id: null, acuse: 'devuelto', returned_count: 1, bulto: 'sellado', cell_id: null});
  // DV-1201-07: el acuse de la devolución muestra el «Resguardo» con su causa, sus intentos y desde cuándo.
  const avisoResguardo = filaAcuse.getByTestId('resguardo-aviso');
  await avisoResguardo.waitFor();
  const textoResguardo = await avisoResguardo.innerText();
  assert.match(textoResguardo, /Resguardo/);
  assert.match(textoResguardo, /Consultorio cerrado por remodelación \(prueba UI\)/);
  assert.match(textoResguardo, /regresó sin entregarse 1 vez/);
  assert.match(textoResguardo, /desde /);
  const rg = await q1('SELECT return_attempts,resguardo_reason,resguardo_since IS NOT NULL AS desde FROM logistics_shipments WHERE id=$1', [pre.id]);
  assert.deepEqual(rg, {return_attempts: 1, resguardo_reason: 'Consultorio cerrado por remodelación (prueba UI)', desde: true});
  await filaAcuse.getByTestId(`cerrar-${acu.code}`).click();
  await p.getByTestId('confirmar-si').click(); // H-116: confirmación antes de ejecutar
  await toast(p, `${acu.code} cerrado`);
  assert.ok((await esperarFila('SELECT closed_at FROM logistics_dispatches WHERE id=$1 AND closed_at IS NOT NULL', [acu.id])).closed_at);
  log('BD:', pre.code, 'devuelto desde Recepción · salida (queda en «resguardo», sin ruta, bulto sellado sin celda) y acuse', acu.code, 'cerrado');

  // LOG-04 (DV-1201-01): Calidad retiene el bulto devuelto (el panel lo marca «retenido») y después lo libera con nota; recién entonces
  // Logística puede reabrirlo y cancelar el envío. Mientras estaba retenido, el servidor rechazó cancelarlo.
  const revPre = await esperarFila("SELECT r.id,p.code FROM logistics_return_reviews r JOIN logistics_packages p ON p.id=r.package_id WHERE r.shipment_id=$1 AND r.status='pendiente'", [pre.id]);
  const C = await login(browser, 'calidad');
  await modulo(C.page, 'Producción');
  await abrirVistaProduccion(C.page, 'no-conformidades');
  const filaPre = C.page.getByTestId('devoluciones-por-revisar').locator('li').filter({hasText: revPre.code});
  await filaPre.getByRole('button', {name: 'Marcar revisado'}).click();
  await dialogo(C.page).getByRole('button', {name: 'Retener', exact: true}).click();
  await dialogo(C.page).getByLabel('Nota de la revisión').fill('Se retiene el bulto (prueba UI)');
  await enviar(C.page, 'Marcar revisado');
  await esperarFila("SELECT 1 AS ok FROM logistics_return_reviews WHERE id=$1 AND outcome='retener' AND released_at IS NULL", [revPre.id]);
  await filaPre.getByText('retenido').waitFor();
  const T2 = await login(browser, 'tecnico');
  await modulo(T2.page, 'Producción');
  await abrirVistaProduccion(T2.page, 'no-conformidades');
  const filaT2 = T2.page.getByTestId('devoluciones-por-revisar').locator('li').filter({hasText: revPre.code});
  await filaT2.getByText('retenido').waitFor();
  assert.equal(await filaT2.getByRole('button').count(), 0, 'sin calidad.gestionar no hay «Liberar» en el retenido');
  await T2.context.close();
  const bloqueo = await apiPost(p, `/logistica/envios/${pre.id}/cancelacion`, {expected_revision: (await q1('SELECT revision::text AS r FROM logistics_shipments WHERE id=$1', [pre.id])).r, motivo: 'Intento (prueba UI)'});
  assert.equal(bloqueo.body.code, 'DEVOLUCION_RETENIDA');
  await filaPre.getByRole('button', {name: 'Liberar', exact: true}).click();
  await dialogo(C.page).getByLabel('Nota de la revisión').fill('Calidad libera el retenido (prueba UI)');
  await enviar(C.page, 'Liberar');
  await esperarFila("SELECT 1 AS ok FROM logistics_return_reviews WHERE id=$1 AND released_at IS NOT NULL AND release_note IS NOT NULL", [revPre.id]);
  await filaPre.waitFor({state: 'detached'});
  log('BD y UI: Calidad retuvo', revPre.code, '(el servidor rechazó cancelar el envío) y luego lo liberó con nota');

  // Despacho: cerrar las rutas en curso sin paradas pendientes.
  await tab(p, 'despacho');
  const enCurso = (await db.query("SELECT id,code FROM logistics_routes WHERE status='en_ruta' ORDER BY route_number")).rows;
  assert.ok(enCurso.length >= 1);
  for (const r of enCurso) {
    await opcion(p, p.getByTestId('ruta-selector'), new RegExp(`^${r.code}`));
    await p.getByTestId(`ruta-${r.code}`).getByRole('button', {name: 'Cerrar ruta'}).click();
    await p.getByTestId('confirmar-si').click(); // H-116: confirmación antes de ejecutar
    await toast(p, `Ruta ${r.code} cerrada`);
    await esperarFila("SELECT 1 AS ok FROM logistics_routes WHERE id=$1 AND status='cerrada' AND closed_at IS NOT NULL", [r.id]);
  }
  log('BD: rutas', enCurso.map((r) => r.code).join(', '), 'cerradas desde Despacho');

  // Empaque: reabrir con motivo el bulto devuelto.
  const bulto1 = await q1("SELECT id,code FROM logistics_packages WHERE shipment_id=$1 AND status='sellado'", [pre.id]);
  await tab(p, 'empaque');
  await p.getByTestId(`bulto-${bulto1.code}`).getByRole('button', {name: 'Reabrir'}).click();
  await dialogo(p).locator('textarea').fill('Cambio de estuche tras la devolución (prueba UI)');
  await enviar(p, 'Reabrir');
  await esperarFila("SELECT 1 AS ok FROM logistics_packages WHERE id=$1 AND status='abierto'", [bulto1.id]);
  log('BD:', bulto1.code, 'reabierto con motivo desde Empaque');

  // Consolidador: nuevo bulto con la partida, moverla de regreso y descartar el bulto vacío.
  await tab(p, 'consolidador');
  const tarjeta = p.getByTestId(`envio-${pre.code}`);
  await tarjeta.locator('button').first().click();
  const up = await q1(`SELECT su.unit_id,pu.code FROM logistics_shipment_units su JOIN production_units pu ON (pu.laboratory_id,pu.id)=(su.laboratory_id,su.unit_id)
    WHERE su.shipment_id=$1 AND su.removed_at IS NULL`, [pre.id]);
  await tarjeta.getByRole('button', {name: 'Nuevo bulto'}).click();
  await dialogo(p).getByRole('checkbox').first().click();
  await campo(dialogo(p), 'Contenido').fill('Corona de zirconia en estuche (prueba UI)');
  await campo(dialogo(p), 'Peso (kg)').fill('0.250');
  await enviar(p, 'Crear bulto');
  const nuevo = await esperarFila(`SELECT b.id,b.code,b.description,b.weight_kg::text AS peso FROM logistics_packages b JOIN logistics_shipment_units su ON su.package_id=b.id
    WHERE su.shipment_id=$1 AND su.removed_at IS NULL AND b.id<>$2`, [pre.id, bulto1.id]);
  assert.deepEqual([nuevo.description, nuevo.peso], ['Corona de zirconia en estuche (prueba UI)', '0.250']);
  await opcion(p, tarjeta.getByRole('combobox').first(), bulto1.code);
  await toast(p, `${up.code} → ${bulto1.code}`);
  await esperarFila('SELECT 1 AS ok FROM logistics_shipment_units WHERE shipment_id=$1 AND unit_id=$2 AND removed_at IS NULL AND package_id=$3', [pre.id, up.unit_id, bulto1.id]);
  await tarjeta.getByRole('button', {name: 'Descartar bulto vacío'}).click();
  await p.getByTestId('confirmar-si').click(); // H-116: confirmación antes de ejecutar
  await toast(p, `${nuevo.code} descartado`);
  // El aviso llega antes de que la vista recargue: se espera a que la tarjeta refleje el descarte antes de abrir otro formulario.
  await tarjeta.getByRole('button', {name: 'Descartar bulto vacío'}).waitFor({state: 'detached'});
  await esperarFila("SELECT 1 AS ok FROM logistics_packages WHERE id=$1 AND status='cancelado'", [nuevo.id]);
  log('BD: bulto', nuevo.code, 'creado con la partida', up.code, '(0.250 kg), partida movida a', bulto1.code, 'y', nuevo.code, 'descartado');

  // Consolidador: ventana (franja de la configuración) y dirección del envío.
  await tarjeta.getByTestId(`ventana-${pre.code}`).click();
  await opcion(p, dialogo(p).getByTestId('ventana-franja'), /16:00/);
  await campo(dialogo(p), 'Dirección de entrega del envío').fill('Av. de Ensayo 456, consultorio 2 (prueba UI)');
  await enviar(p, 'Guardar');
  const datos = await esperarFila("SELECT window_start::text AS ini,window_end::text AS fin,delivery_address FROM logistics_shipments WHERE id=$1 AND window_start='16:00'", [pre.id]);
  assert.deepEqual(datos, {ini: '16:00:00', fin: '18:00:00', delivery_address: 'Av. de Ensayo 456, consultorio 2 (prueba UI)'});
  log('BD: ventana 16:00–18:00 y dirección corregida en', pre.code);

  // Consolidador: excepción de consolidación y su resolución.
  await tarjeta.getByRole('button', {name: 'Registrar excepción'}).click();
  await dialogo(p).locator('textarea').fill('Falta confirmar el color del estuche (prueba UI)');
  await enviar(p, 'Registrar');
  const exc = await esperarFila("SELECT id,code FROM logistics_incidents WHERE shipment_id=$1 AND stage='consolidacion' AND status='abierta'", [pre.id]);
  await tarjeta.getByRole('button', {name: 'Resolver', exact: true}).click();
  await dialogo(p).locator('textarea').fill('El cliente confirmó el color por teléfono (prueba UI)');
  await enviar(p, 'Resolver');
  await esperarFila("SELECT 1 AS ok FROM logistics_incidents WHERE id=$1 AND status='resuelta'", [exc.id]);
  log('BD: excepción', exc.code, 'registrada y resuelta desde el Consolidador');

  // Consolidador: retirar la partida (motivo) y agregarla de nuevo desde las candidatas.
  await tarjeta.getByRole('button', {name: 'Retirar', exact: true}).click();
  await dialogo(p).locator('textarea').fill('Se revisará el ajuste antes de enviar (prueba UI)');
  await enviar(p, 'Retirar');
  await esperarFila('SELECT 1 AS ok FROM logistics_shipment_units WHERE shipment_id=$1 AND unit_id=$2 AND removed_at IS NOT NULL AND remove_reason IS NOT NULL', [pre.id, up.unit_id]);
  await tarjeta.getByRole('button', {name: 'Agregar partidas'}).click();
  await dialogo(p).getByRole('checkbox').first().click();
  await enviar(p, 'Guardar');
  await esperarFila('SELECT 1 AS ok FROM logistics_shipment_units WHERE shipment_id=$1 AND unit_id=$2 AND removed_at IS NULL', [pre.id, up.unit_id]);
  log('BD: partida', up.code, 'retirada con motivo y agregada de nuevo a', pre.code);

  // Consolidador: cancelar el envío (las UP quedan libres; los bultos se cancelan).
  await tarjeta.getByRole('button', {name: 'Cancelar envío'}).click();
  await dialogo(p).locator('textarea').fill('Se consolidará de nuevo desde el Centro (prueba UI)');
  await enviar(p, 'Cancelar envío');
  await esperarFila("SELECT 1 AS ok FROM logistics_shipments WHERE id=$1 AND status='cancelada'", [pre.id]);
  const vivos = await q1("SELECT count(*)::int AS n FROM logistics_packages WHERE shipment_id=$1 AND status<>'cancelado'", [pre.id]);
  const libres = await q1('SELECT count(*)::int AS n FROM logistics_shipment_units WHERE shipment_id=$1 AND removed_at IS NULL', [pre.id]);
  assert.deepEqual([vivos.n, libres.n], [0, 0]);
  log('BD:', pre.code, 'cancelado; bultos cancelados y partida liberada');

  // Centro: buscar la orden y consolidarla en un envío nuevo.
  const folio = (await q1('SELECT oa.folio FROM production_units pu JOIN order_admin oa ON oa.order_id=pu.order_id WHERE pu.id=$1', [up.unit_id])).folio;
  await tab(p, 'centro');
  await p.getByPlaceholder('Buscar folio, envío, concepto, destino o sede…').fill(folio);
  const tarjetaCentro = p.getByTestId('centro-col-consolidar').getByTestId(`centro-card-${folio}`);
  await tarjetaCentro.click();
  await p.getByTestId('centro-consolidar').click();
  await toast(p, 'creado');
  await dialogo(p).waitFor({state: 'hidden'});
  const envio3 = await esperarFila(`SELECT s.id,s.code FROM logistics_shipments s JOIN logistics_shipment_units su ON su.shipment_id=s.id
    WHERE su.unit_id=$1 AND su.removed_at IS NULL AND s.status='abierta'`, [up.unit_id]);
  assert.equal(await p.locator('[data-testid^="centro-card-"]').count(), 1);
  await foto(p, 'a02-centro-consolidado');
  log('Centro: búsqueda por', folio, 'deja una tarjeta; «Consolidar en envío» crea', envio3.code);

  // Almacén de salida: nueva celda configurable.
  await tab(p, 'almacen');
  await p.getByRole('button', {name: 'Nueva celda'}).click();
  await campo(dialogo(p), 'Código').fill('c-01');
  await campo(dialogo(p), 'Capacidad (bultos)').fill('2');
  await enviar(p, 'Crear celda');
  const celda = await esperarFila("SELECT code,capacity,blocked FROM logistics_cells WHERE code='C-01'");
  assert.deepEqual(celda, {code: 'C-01', capacity: 2, blocked: false});
  await p.getByTestId('celda-C-01').waitFor();
  log('BD: celda C-01 creada (capacidad 2, código normalizado a mayúsculas)');

  // Despacho: nueva ruta, editarla (capacidad y salida) y cancelarla con motivo.
  await tab(p, 'despacho');
  await p.getByTestId('nueva-ruta').click();
  await enviar(p, 'Crear ruta');
  const ruta = await esperarFila("SELECT id,code FROM logistics_routes WHERE status='borrador' ORDER BY route_number DESC LIMIT 1");
  await opcion(p, p.getByTestId('ruta-selector'), new RegExp(`^${ruta.code}`));
  const tarjetaRuta = p.getByTestId(`ruta-${ruta.code}`);
  await tarjetaRuta.getByRole('button', {name: 'Editar'}).click();
  await campo(dialogo(p), 'Capacidad (bultos)').fill('4');
  await campo(dialogo(p), 'Salida desde').fill('10:00');
  await campo(dialogo(p), 'Hasta').fill('12:00');
  await enviar(p, 'Guardar');
  const editada = await esperarFila("SELECT capacity_bultos,window_start::text AS ini,window_end::text AS fin FROM logistics_routes WHERE id=$1 AND capacity_bultos=4", [ruta.id]);
  assert.deepEqual(editada, {capacity_bultos: 4, ini: '10:00:00', fin: '12:00:00'});
  await tarjetaRuta.getByRole('button', {name: 'Cancelar ruta'}).click();
  await dialogo(p).locator('textarea').fill('Sin envíos listos para esta salida (prueba UI)');
  await enviar(p, 'Cancelar ruta');
  const cancelada = await esperarFila("SELECT status,cancel_reason FROM logistics_routes WHERE id=$1 AND status='cancelada'", [ruta.id]);
  assert.equal(cancelada.cancel_reason, 'Sin envíos listos para esta salida (prueba UI)');
  log('BD: ruta', ruta.code, 'creada, editada (4 bultos, 10:00–12:00) y cancelada con motivo');

  // Re-despacho tras la devolución: el envío reconsolidado se empaca, se ubica en la celda nueva C-01, sale en una ruta
  // nueva y el mensajero lo devuelve desde su vista (vuelve a quedar abierto y sin ruta).
  await tab(p, 'consolidador');
  const tarjeta3 = p.getByTestId(`envio-${envio3.code}`);
  await tarjeta3.locator('button').first().click();
  await tarjeta3.getByTestId(`ventana-${envio3.code}`).click();
  await opcion(p, dialogo(p).getByTestId('ventana-franja'), /16:00/);
  await enviar(p, 'Guardar');
  const b3 = await esperarFila(`SELECT b.id,b.code FROM logistics_packages b JOIN logistics_shipments s ON s.id=b.shipment_id
    WHERE s.id=$1 AND s.window_start='16:00' AND b.status='abierto'`, [envio3.id]);
  await tab(p, 'empaque');
  const tarjetaB3 = p.getByTestId(`bulto-${b3.code}`);
  for (const paso of ['caja-rigida', 'bolsa-sellada', 'etiqueta', 'foto-contenido', 'sello-seguridad']) {
    await tarjetaB3.getByTestId(`receta-${b3.code}-${paso}`).click();
    await tarjetaB3.getByTestId(`receta-${b3.code}-${paso}`).locator('svg.text-emerald-700').waitFor();
  }
  await tarjetaB3.getByTestId(`sello-${b3.code}`).fill('SEL-UI-2');
  await tarjetaB3.getByTestId(`sellar-${b3.code}`).click();
  await toast(p, `${b3.code} sellado`);
  await esperarFila("SELECT 1 AS ok FROM logistics_packages WHERE id=$1 AND status='sellado' AND seal_number='SEL-UI-2'", [b3.id]);
  await tab(p, 'almacen');
  await opcion(p, p.getByTestId('almacen-bulto'), new RegExp(b3.code));
  await opcion(p, p.getByTestId('almacen-celda'), 'Celda C-01');
  await p.getByTestId('almacen-ubicar').click();
  await toast(p, 'celda C-01');
  await esperarFila("SELECT 1 AS ok FROM logistics_packages b JOIN logistics_cells c ON c.id=b.cell_id WHERE b.id=$1 AND c.code='C-01'", [b3.id]);
  await tab(p, 'despacho');
  await p.getByTestId('nueva-ruta').click();
  await enviar(p, 'Crear ruta');
  const ruta2 = await esperarFila("SELECT id,code FROM logistics_routes WHERE status='borrador' ORDER BY route_number DESC LIMIT 1");
  await opcion(p, p.getByTestId(`asignar-${envio3.code}`), new RegExp(ruta2.code));
  await toast(p, `${envio3.code} → ${ruta2.code}`);
  await opcion(p, p.getByTestId('ruta-selector'), new RegExp(`^${ruta2.code}`));
  await p.getByTestId(`ruta-${ruta2.code}`).getByText(`${envio3.code} · por cargar`).waitFor();
  await p.getByTestId('publicar-ruta').click();
  await p.getByTestId('confirmar-si').click(); // H-116: confirmación antes de ejecutar
  await toast(p, `Ruta ${ruta2.code} publicada`);
  await esperarFila("SELECT 1 AS ok FROM logistics_routes WHERE id=$1 AND status='publicada'", [ruta2.id]);
  await tab(p, 'mensajero');
  const parada3 = p.getByTestId(`parada-${envio3.code}`);
  await parada3.getByTestId(`escanear-${envio3.code}`).click();
  await esperarFila("SELECT 1 AS ok FROM logistics_shipments WHERE id=$1 AND status='en_ruta'", [envio3.id]);
  await parada3.getByRole('button', {name: 'Devolver'}).click();
  await dialogo(p).getByTestId('devolucion-evidencia').setInputFiles(firma);
  await dialogo(p).locator('textarea').fill('No hubo acceso a la plaza comercial (prueba UI)');
  await enviar(p, 'Registrar devolución');
  const dev3 = await esperarFila(`SELECT s.status,s.route_id,d.status AS acuse,b.status AS bulto,b.cell_id FROM logistics_shipments s
    JOIN logistics_dispatches d ON d.shipment_id=s.id JOIN logistics_packages b ON b.shipment_id=s.id WHERE s.id=$1 AND b.id=$2 AND d.status='devuelto'`, [envio3.id, b3.id]);
  assert.deepEqual(dev3, {status: 'resguardo', route_id: null, acuse: 'devuelto', bulto: 'sellado', cell_id: null});
  // DV-1201-07: el Centro muestra el «Resguardo» del envío devuelto con su causa y sus intentos.
  await tab(p, 'centro');
  const resguardo3 = p.getByTestId('resguardo-aviso').filter({hasText: 'No hubo acceso a la plaza comercial (prueba UI)'}).first();
  await resguardo3.waitFor();
  assert.match(await resguardo3.innerText(), /regresó sin entregarse 1 vez/);
  log('BD: re-despacho de', envio3.code, `(receta completa, sello SEL-UI-2, celda C-01, ruta ${ruta2.code} publicada, cargado)`,
    'y devolución desde el Mensajero: queda en «resguardo», sin ruta ni celda');

  // LOG-04 (DV-1130-07): el bulto devuelto aparece en Producción › No conformidades › «Devueltos por Logística». Un rol sin
  // calidad.gestionar lo ve pero no tiene el botón; Calidad lo marca revisado con nota y desaparece.
  const pend = await esperarFila("SELECT r.id,p.code FROM logistics_return_reviews r JOIN logistics_packages p ON p.id=r.package_id WHERE r.package_id=$1 AND r.status='pendiente'", [b3.id]);
  const T = await login(browser, 'tecnico');
  await modulo(T.page, 'Producción');
  await abrirVistaProduccion(T.page, 'no-conformidades');
  const panelT = T.page.getByTestId('devoluciones-por-revisar');
  await panelT.getByText(pend.code).waitFor();
  assert.equal(await panelT.getByRole('button', {name: 'Marcar revisado'}).count(), 0, 'sin calidad.gestionar no hay botón');
  await T.context.close();
  await C.page.reload();
  await modulo(C.page, 'Producción');
  await abrirVistaProduccion(C.page, 'no-conformidades');
  const fila = C.page.getByTestId('devoluciones-por-revisar').locator('li').filter({hasText: pend.code});
  await fila.getByRole('button', {name: 'Marcar revisado'}).click();
  await dialogo(C.page).getByRole('button', {name: 'Liberar', exact: true}).click();
  await dialogo(C.page).getByLabel('Nota de la revisión').fill('Revisado por Calidad (prueba UI)');
  await enviar(C.page, 'Marcar revisado');
  await esperarFila("SELECT 1 AS ok FROM logistics_return_reviews WHERE id=$1 AND status='revisado' AND outcome='liberar' AND resolution='Revisado por Calidad (prueba UI)'", [pend.id]);
  await fila.waitFor({state: 'detached'});
  await C.context.close();
  log('BD y UI: el bulto devuelto', pend.code, 'llegó a Calidad, sin botón para quien no gestiona, y desapareció al liberarlo');

  // Recepción · entrada: editar una recolección sin mensajero, salir a ruta y marcarla recolectada.
  const rcSin = await q1("SELECT id,code FROM logistics_pickups WHERE status='programada' AND courier_staff_id IS NULL ORDER BY pickup_number LIMIT 1");
  await tab(p, 'recepcion');
  await p.getByTestId('recepcion-entrada').click();
  const filaSin = p.getByTestId(`rc-${rcSin.code}`);
  await filaSin.getByRole('button', {name: 'Editar'}).click();
  await opcion(p, campo(dialogo(p), 'Mensajero'), mensajero.name);
  await campo(dialogo(p), 'Casos esperados').fill('3');
  await enviar(p, 'Guardar');
  await esperarFila('SELECT 1 AS ok FROM logistics_pickups WHERE id=$1 AND courier_staff_id=$2 AND expected_cases=3', [rcSin.id, mensajero.id]);
  await filaSin.getByRole('button', {name: 'En ruta'}).click();
  await toast(p, `${rcSin.code} en ruta`);
  await esperarFila("SELECT 1 AS ok FROM logistics_pickups WHERE id=$1 AND status='en_ruta'", [rcSin.id]);
  await filaSin.getByRole('button', {name: 'Recolectada'}).click();
  await enviar(p, 'Guardar');
  await esperarFila("SELECT 1 AS ok FROM logistics_pickups WHERE id=$1 AND status='recolectada' AND collected_cases=3", [rcSin.id]);
  log('BD:', rcSin.code, 'con mensajero', mensajero.name, '· en ruta · recolectada (3 casos) desde Recepción');

  // Recepción · entrada: desvincular con motivo una orden vinculada.
  const vinculo = await q1(`SELECT p.id,p.code,oa.folio,po.order_id FROM logistics_pickup_orders po JOIN logistics_pickups p ON p.id=po.pickup_id
    JOIN order_admin oa ON oa.order_id=po.order_id WHERE po.unlinked_at IS NULL AND p.pickup_date=(now() AT TIME ZONE $1)::date ORDER BY p.pickup_number DESC LIMIT 1`, [config.laboratoryTimezone]);
  await p.getByTestId(`rc-${vinculo.code}`).getByTitle('Desvincular').click();
  await dialogo(p).locator('textarea').fill('Orden equivocada: pertenece a otra caja (prueba UI)');
  await enviar(p, 'Desvincular');
  await esperarFila('SELECT 1 AS ok FROM logistics_pickup_orders WHERE pickup_id=$1 AND order_id=$2 AND unlinked_at IS NOT NULL', [vinculo.id, vinculo.order_id]);
  log('BD:', vinculo.folio, 'desvinculada de', vinculo.code, 'con motivo');

  // Recepción · entrada: programar y cancelar con motivo.
  await p.getByTestId('nueva-recoleccion').click();
  await opcion(p, p.getByTestId('recoleccion-cliente'), /Centro Dental Sonrisa Centro/);
  await enviar(p, 'Programar');
  const rcNueva = await esperarFila("SELECT id,code FROM logistics_pickups WHERE status='programada' ORDER BY pickup_number DESC LIMIT 1");
  await p.getByTestId(`rc-${rcNueva.code}`).getByRole('button', {name: 'Cancelar', exact: true}).click();
  await dialogo(p).locator('textarea').fill('La clínica reprogramó la entrega de impresiones (prueba UI)');
  await enviar(p, 'Cancelar recolección');
  await esperarFila("SELECT 1 AS ok FROM logistics_pickups WHERE id=$1 AND status='cancelada' AND cancel_reason IS NOT NULL", [rcNueva.id]);
  log('BD:', rcNueva.code, 'programada y cancelada con motivo');

  // Mensajero: recolección asignada → salir a recolectar → recolectada.
  const rcMen = await q1("SELECT id,code FROM logistics_pickups WHERE status='programada' AND courier_staff_id=$1 ORDER BY pickup_number LIMIT 1", [mensajero.id]);
  await tab(p, 'mensajero');
  const tarjetaRc = p.getByTestId(`recoleccion-${rcMen.code}`);
  await tarjetaRc.getByRole('button', {name: 'Salir a recolectar'}).click();
  await toast(p, `${rcMen.code} en ruta`);
  await esperarFila("SELECT 1 AS ok FROM logistics_pickups WHERE id=$1 AND status='en_ruta'", [rcMen.id]);
  await tarjetaRc.getByRole('button', {name: 'Recolectada'}).click();
  await campo(dialogo(p), 'Casos recogidos').fill('2');
  await enviar(p, 'Guardar');
  await esperarFila("SELECT 1 AS ok FROM logistics_pickups WHERE id=$1 AND status='recolectada' AND collected_cases=2", [rcMen.id]);
  log('BD:', rcMen.code, 'en ruta y recolectada (2 casos) desde el Mensajero');

  // Caja: registrar efectivo recibido sin entrega asociada y entregarlo a Finanzas.
  await tab(p, 'caja');
  await p.getByTestId('registrar-efectivo').click();
  await opcion(p, campo(dialogo(p), 'Cliente'), /Centro Dental Sonrisa Centro/);
  await campo(dialogo(p), 'Monto (MXN, hasta 2 decimales)').fill('80.50');
  await campo(dialogo(p), 'Recibo entregado (ref.)').fill('REC-UI-0001');
  await enviar(p, 'Registrar');
  const cj = await esperarFila("SELECT id,folio,amount::text AS amount,status,receipt_reference FROM logistics_cash_custody WHERE receipt_reference='REC-UI-0001'");
  assert.deepEqual([cj.amount, cj.status], ['80.50', 'en_custodia']);
  await p.getByTestId(`handoff-${cj.folio}`).click();
  await enviar(p, 'Registrar entrega');
  await esperarFila("SELECT 1 AS ok FROM logistics_cash_custody WHERE id=$1 AND status='entregado'", [cj.id]);
  log('BD: efectivo', cj.folio, '80.50 registrado en custodia y entregado a Finanzas');

  // Alertas: el botón de acción de una alerta lleva a la pestaña donde se resuelve.
  const alertas = await apiGet(p, '/logistica/alertas');
  const conAccion = alertas.alertas.find((a) => a.accion?.tab && a.accion.tab !== 'alertas');
  assert.ok(conAccion, 'hay al menos una alerta con acción');
  await tab(p, 'alertas');
  await p.getByTestId(`alerta-${conAccion.kind}`).first().getByRole('button', {name: conAccion.accion.label}).click();
  await p.getByTestId(`tab-${conAccion.accion.tab}`).and(p.locator('[aria-selected="true"]')).waitFor();
  log('Alertas:', conAccion.kind, '→ «' + conAccion.accion.label + '» abre la pestaña', conAccion.accion.tab);
  await L.context.close();

  // ── 2. Finanzas: recepción con diferencia y conciliación con un pago en efectivo ──────────────────────────────────
  const F = await login(browser, 'finanzas');
  const f = F.page;
  await modulo(f, 'Logística');
  await tab(f, 'caja');
  await f.getByTestId(`recibir-${cj.folio}`).click();
  await f.getByTestId('caja-contado').fill('80.00');
  await campo(dialogo(f), 'Motivo de la diferencia (si aplica)').fill('Faltan 50 centavos en el sobre (prueba UI)');
  await enviar(f, 'Confirmar');
  const dif = await esperarFila(`SELECT status,counted_amount::text AS contado,(counted_amount-amount)::text AS diferencia,difference_reason AS motivo
    FROM logistics_cash_custody WHERE id=$1 AND status='diferencia'`, [cj.id]);
  assert.deepEqual(dif, {status: 'diferencia', contado: '80.00', diferencia: '-0.50', motivo: 'Faltan 50 centavos en el sobre (prueba UI)'});
  log('BD:', cj.folio, 'recibido por Finanzas con diferencia -0.50 y motivo');

  const recibido = await q1("SELECT id,folio,customer_id,counted_amount::text AS contado FROM logistics_cash_custody WHERE status='recibido' ORDER BY folio LIMIT 1");
  // Finanzas registra el pago en efectivo con su comando (no lo crea Logística).
  const yo = await apiGet(f, '/session');
  const ctx = await q1("SELECT id FROM order_contexts WHERE user_id=$1 AND kind='lab_admin' AND active", [yo.user_id]);
  const cuenta = await apiGet(f, `/finanzas/cuentas/${recibido.customer_id}`);
  const reg = await apiPost(f, '/finanzas/pagos', {context_id: ctx.id, customer_id: recibido.customer_id, amount: recibido.contado, method: 'efectivo',
    received_on: cuenta.hoy, expected_account_revision: cuenta.revision});
  assert.equal(reg.status, 201, JSON.stringify(reg.body));
  const pagoId = reg.body.payment_id;
  const pago = {folio: reg.body.folio};
  await f.reload();
  await modulo(f, 'Logística');
  await tab(f, 'caja');
  await f.getByTestId(`caja-${recibido.folio}`).getByRole('button', {name: 'Conciliar'}).click();
  await opcion(f, dialogo(f).getByRole('combobox'), new RegExp(pago.folio));
  await enviar(f, 'Vincular pago');
  await esperarFila("SELECT 1 AS ok FROM logistics_cash_custody WHERE id=$1 AND status='conciliado' AND payment_id=$2", [recibido.id, pagoId]);
  await f.reload();
  await modulo(f, 'Logística');
  await tab(f, 'caja');
  await f.getByTestId(`caja-${recibido.folio}`).getByText(pago.folio).waitFor();
  await foto(f, 'a03-caja-conciliada');
  const aplicaciones = await q1('SELECT count(*)::int AS n FROM payment_applications WHERE payment_id=$1', [pagoId]);
  assert.equal(aplicaciones.n, 0);
  log('BD:', recibido.folio, 'conciliado con el pago', pago.folio, `(${recibido.contado}, registrado por Finanzas con registrarPago);`,
    'la conciliación no aplica el pago; tras recargar, la caja muestra el pago vinculado');
  await F.context.close();

  // Cadena de custodia del bulto devuelto y cancelado: hechos append-only en orden.
  const cadena = (await db.query('SELECT type FROM logistics_custody_events WHERE package_id=$1 ORDER BY seq', [bulto1.id])).rows.map((r) => r.type);
  for (const t of ['devuelto', 'reabierto', 'unidad_retirada', 'cancelado']) assert.ok(cadena.includes(t), `falta ${t} en ${cadena.join(',')}`);
  log('BD: custodia de', bulto1.code, '→', cadena.join(' → '));

  if (errores.length) { console.log(errores.join('\n')); throw new Error(`${errores.length} error(es) de página o consola`); }
  if (rechazos.length) { console.log(rechazos.join('\n')); throw new Error(`${rechazos.length} rechazo(s) inesperado(s) del servidor`); }
  console.log('Sin errores de página ni de consola ni rechazos del servidor en las 2 sesiones.');
  console.log('ACCIONES OK');
} finally {
  await browser.close();
  await db.end();
}
