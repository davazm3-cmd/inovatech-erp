// Seguimiento de la etapa 5 (decisiones de David del 2026-10-08), en el navegador (perfil erp), con inicio de sesión real en Keycloak:
//  · AUD-103 y AUD-104: Calidad rehace desde su no conformidad una unidad lista que está en un bulto abierto, sin supervisión de
//    producción; el acuse dice de qué envío salió y Logística la ve salir en la cadena de custodia del bulto («Partida retirada», con
//    el motivo). Sin no conformidad, el diálogo de «Crear retrabajo» avisa que la unidad lista se rehace desde su no conformidad y no
//    deja enviar.
//  · AUD-105: «Regresar a revisión» deja el aviso «Orden … regresada a revisión», con el motivo, en el panel de quien revisa órdenes.
//  · AUD-106: la clínica ve «Devuelta» y «Aceptada» (no «Por aceptar») en el detalle de /ordenes y en la vista previa del portal.
// MODIFICA datos: captura, devuelve, aprueba, incorpora, libera, consolida y empaca con los comandos reales (app en proceso sobre la
// misma base); la interfaz crea el retrabajo. Solo con el arnés aislado (desde production-board-v2):
//   env ERP_COMPOSE_PROJECT=labden-erp-dev ERP_DB_PORT=55442 ERP_OIDC_PORT=58092 node dev/erp/entorno-prueba.mjs --caso <c> \
//     --web 3023 --api 3123 -- node --test --test-concurrency=1 tests/erp-seguimiento-etapa5.e2e.mjs
// Con NAVEGADOR=firefox corre en Firefox (el navegador de David). Con ERP_CAPTURAS=<carpeta> deja capturas.
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {chromium, firefox} from 'playwright';
import {abrirModulo} from './_modulos.mjs';
import {abrirVistaProduccion} from './_produccion.mjs';
import {nuevaApp, cliente, sesion, capturarOrden, aprobarOrden, owner, config} from '../apps/api/test-erp/helpers.js';
import {clinicaNueva} from '../apps/api/test-erp/vencidos-comun.js';

if (!/^302[1-9]$/.test(process.env.ERP_WEB_PORT ?? '')) {
  throw new Error('Esta suite escribe datos: exige ERP_WEB_PORT 3021–3029 (la web del arnés aislado); 3020 es la aplicación de trabajo.');
}
const BASE = `http://127.0.0.1:${process.env.ERP_WEB_PORT}`;
const OIDC_PORT = String(process.env.ERP_OIDC_PORT || 58091);
const MOTOR = process.env.NAVEGADOR === 'firefox' ? firefox : chromium;
const CAPTURAS = process.env.ERP_CAPTURAS || null;
const DENTISTA_A = 'dddddddd-0000-4000-8000-000000000001';
const L = '/api/v1/logistica';
const lab = config.labId;
const sufijo = randomUUID().slice(0, 6).toUpperCase();
let app, http, browser;
const S = {};
const O = {};
const uno = async (sql, args = []) => (await owner.query(sql, args)).rows[0];
const ok = (r, status = 200) => {assert.equal(r.status, status, JSON.stringify(r.body)); return r.body;};
const detalle = async orderId => ok(await http.get(S.coordinador, `/api/v1/tablero/ordenes/${orderId}`));
const unidad = async id => uno('SELECT id,code,status,revision::text AS revision FROM production_units WHERE laboratory_id=$1 AND id=$2', [lab, id]);
const devolver = async orderId => ok(await http.post(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/revision`, {expected_revision: (await detalle(orderId)).revision,
  observations: 'Falta el color (recorrido) · SINTÉTICO'}));

// La unidad avanza hasta Calidad y Calidad la libera: queda lista en Entrega.
async function llevarALista(unitId) {
  let revision = (await unidad(unitId)).revision, r;
  for (let i = 0; i < 20; i++) {
    r = await http.post(S.tecnico, `/api/v1/produccion/unidades/${unitId}/avance`, {expected_revision: revision});
    if (r.status === 409 && r.body.code === 'CALIDAD_PENDIENTE') break;
    ok(r);
    revision = r.body.revision;
    if (r.body.station === 'calidad') break;
  }
  const checklist = ok(await http.get(S.calidad, '/api/v1/calidad/checklists')).items[0];
  r = ok(await http.post(S.calidad, `/api/v1/calidad/unidades/${unitId}/inspeccion`, {expected_revision: revision, checklist_id: checklist.id,
    checklist_version: checklist.current_version, results: checklist.items.map(x => ({item_id: x.id, ...(x.type === 'check' ? {checked: true} : {value: 'ok'})})),
    outcome: 'aprobada', materials_justification: 'Recorrido de seguimiento (sin materiales)'}));
  assert.equal(r.status, 'lista');
}
async function ordenConListas(n, etiqueta) {
  const o = await capturarOrden(http, S.recepcion, {customerCode: 'CLN-003', patient: `Paciente ${etiqueta} ${sufijo} · SINTÉTICO`,
    works: Array.from({length: n}, () => ({variant: 'Rebase de prótesis · EJEMPLO'}))});
  await aprobarOrden(http, S.coordinador, o.orderId, {incorporar: true});
  const units = (await owner.query('SELECT id,code FROM production_units WHERE laboratory_id=$1 AND order_id=$2 ORDER BY unit_number', [lab, o.orderId])).rows;
  for (const u of units) await llevarALista(u.id);
  return {orderId: o.orderId, folio: (await detalle(o.orderId)).folio, units};
}

before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  for (const u of ['recepcion', 'coordinador', 'admin', 'tecnico', 'calidad', 'logistica']) S[u] = await sesion(u);
  // AUD-103/104: una orden con dos unidades listas en el mismo envío y bulto abierto; una tiene su no conformidad.
  O.bulto = await ordenConListas(2, 'retrabajo en bulto');
  const cr = ok(await http.post(S.logistica, `${L}/envios`, {unit_ids: O.bulto.units.map(u => u.id)}), 201);
  O.bulto.shipment = cr.shipment_code;
  O.bulto.pkg = (ok(await http.get(S.logistica, `${L}/envios/${cr.shipment_id}`))).packages[0].code;
  O.bulto.nc = ok(await http.post(S.calidad, '/api/v1/calidad/no-conformidades', {unit_id: O.bulto.units[0].id, severity: 'mayor',
    description: `Contacto proximal abierto ${sufijo} (recorrido · SINTÉTICO)`}), 201);
  // AUD-103 (negativo): otra unidad lista, sin no conformidad.
  O.sinNc = await ordenConListas(1, 'lista sin NC');
  // AUD-105: una orden devuelta que Administración regresa a revisión.
  const t = await capturarOrden(http, S.recepcion, {customerCode: 'CLN-001', patient: `Paciente aviso T19 ${sufijo} · SINTÉTICO`});
  O.t19 = {id: t.orderId, folio: (await detalle(t.orderId)).folio};
  await devolver(t.orderId);
  ok(await http.post(S.admin, `/api/v1/tablero/ordenes/${t.orderId}/regreso-revision`, {expected_revision: (await detalle(t.orderId)).revision,
    reason: `Las observaciones eran de otra orden ${sufijo} (recorrido)`}));
  // AUD-106: órdenes del dentista A (devuelta y aceptada) y de una clínica nueva con el portal (devuelta y aceptada).
  const A = await uno("SELECT user_id,id AS context_id,customer_id FROM order_contexts WHERE laboratory_id=$1 AND kind='independent_dentist' AND dentist_id=$2 AND active",
    [lab, DENTISTA_A]);
  S.dA = await sesion(A.user_id);
  const it = await uno(`SELECT i.id,i.category,i.current_version::text AS version,v.unit,v.details_schema_version FROM catalog_items i
    JOIN catalog_item_versions v ON (v.laboratory_id,v.item_id,v.version)=(i.laboratory_id,i.id,i.current_version) WHERE i.laboratory_id=$1 AND v.display_name=$2`,
  [lab, 'Corona de zirconio · EJEMPLO']);
  const altaA = async etiqueta => ok(await http.post(S.dA, '/api/v1/orders', {contract_version: '2', customer_id: A.customer_id, context_id: A.context_id,
    header: {patient_reference: `Paciente ${etiqueta} ${sufijo} · SINTÉTICO`, requesting_dentist_id: DENTISTA_A},
    works: [{client_work_key: randomUUID(), category: it.category, catalog_item_id: it.id, catalog_item_version: it.version, quantity: '1', unit: it.unit,
      details_schema_version: it.details_schema_version, details: {}}]}, {extraHeaders: {'x-order-context': A.context_id}}), 201).order_id;
  O.ctxA = A.context_id;
  O.devueltaA = await altaA('portal devuelta');
  await devolver(O.devueltaA);
  O.aceptadaA = await altaA('portal aceptada');
  await aprobarOrden(http, S.coordinador, O.aceptadaA);
  O.cli = await clinicaNueva(http, S.recepcion, {etiqueta: 'AUD-106 recorrido', visibilidad: ['ordenes', 'historial']});
  const dev = await capturarOrden(http, S.recepcion, {customerCode: O.cli.code, patient: `Paciente clínica devuelta ${sufijo} · SINTÉTICO`});
  await devolver(dev.orderId);
  const ace = await capturarOrden(http, S.recepcion, {customerCode: O.cli.code, patient: `Paciente clínica aceptada ${sufijo} · SINTÉTICO`});
  await aprobarOrden(http, S.coordinador, ace.orderId);
  const rev = await capturarOrden(http, S.recepcion, {customerCode: O.cli.code, patient: `Paciente clínica en revisión ${sufijo} · SINTÉTICO`});
  O.cliOrdenes = {devuelta: (await detalle(dev.orderId)).folio, aceptada: (await detalle(ace.orderId)).folio, en_revision: (await detalle(rev.orderId)).folio};
  browser = await MOTOR.launch();
});
after(async () => {await browser?.close(); await app?.close(); await owner.end();});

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
  return {context, page, errores};
}
const captura = async (page, nombre) => {if (CAPTURAS) {await page.waitForTimeout(500); await page.screenshot({path: `${CAPTURAS}/${process.env.NAVEGADOR ?? 'chromium'}-${nombre}.png`});}};
// `vista`: id de la vista de Producción (SPEC-PRODUCCION RP-01: No conformidades y Retrabajos son pestañas de Calidad).
async function produccion(page, vista) {
  await page.waitForSelector('[data-testid="aviso-entorno"]', {timeout: 30000});
  await abrirModulo(page, 'Producción');
  await page.waitForSelector('section[aria-label^="Estación"]');
  await abrirVistaProduccion(page, vista);
}

test('AUD-103 y AUD-104: Calidad rehace desde su no conformidad una unidad lista en un bulto abierto; sale del envío y Logística la ve salir', async () => {
  const u = O.bulto.units[0];
  const cal = await login('calidad');
  await produccion(cal.page, 'no-conformidades');
  await cal.page.getByPlaceholder('Buscar por NC, orden, UP o descripción…').fill(O.bulto.nc.nc_code);
  await cal.page.getByRole('button', {name: `Acciones para ${O.bulto.nc.nc_code}`}).click();
  await cal.page.getByRole('menuitem', {name: 'Crear retrabajo…'}).click();
  const dialogo = cal.page.getByRole('dialog').filter({hasText: 'Crear retrabajo'});
  await dialogo.waitFor();
  assert.equal(await dialogo.getByTestId('retrabajo-lista-sin-nc').count(), 0, 'con su no conformidad no hay aviso de supervisión');
  await dialogo.getByRole('combobox').nth(2).click();
  await cal.page.getByRole('option').first().click();
  await captura(cal.page, 'aud103-retrabajo-con-nc');
  await dialogo.getByRole('button', {name: 'Crear retrabajo'}).click();
  const toast = cal.page.locator('[data-sonner-toast]').filter({hasText: /Retrabajo .+ creado/}).first();
  await toast.waitFor({timeout: 15000});
  assert.match(await toast.innerText(), new RegExp(`sale del envío ${O.bulto.shipment} \\(bulto ${O.bulto.pkg}\\)`));
  await captura(cal.page, 'aud104-acuse-sale-del-envio');
  assert.equal((await unidad(u.id)).status, 'en_flujo');
  assert.deepEqual(cal.errores, []);
  await cal.context.close();

  // Logística: en la cadena de custodia del folio, el bulto muestra «Partida retirada» con la unidad, a dónde regresó y el motivo.
  const log = await login('logistica');
  await log.page.waitForSelector('[data-testid="aviso-entorno"]', {timeout: 30000});
  await abrirModulo(log.page, 'Logística');
  await log.page.getByTestId('tab-custodia').click();
  await log.page.getByTestId('custodia-buscar').fill(O.bulto.folio);
  const cadena = log.page.getByTestId(`cadena-${O.bulto.folio}`);
  await cadena.waitFor({timeout: 20000});
  await cadena.getByRole('button', {name: new RegExp(`${O.bulto.pkg} · ${O.bulto.shipment}`)}).click();
  const historial = cadena.getByTestId(`historial-${O.bulto.pkg}`);
  const retirada = historial.locator('li').filter({hasText: 'Partida retirada'});
  await retirada.waitFor({timeout: 15000});
  assert.match(await retirada.innerText(), new RegExp(`${u.code} · regresada a .+: Contacto proximal abierto ${sufijo}`));
  await captura(log.page, 'aud104-custodia-partida-retirada');
  assert.deepEqual(log.errores, []);
  await log.context.close();
});

test('AUD-103 (negativo): sin no conformidad, «Crear retrabajo» sobre una unidad lista avisa y no deja enviar a Calidad', async () => {
  const u = O.sinNc.units[0];
  const cal = await login('calidad');
  await produccion(cal.page, 'retrabajos');
  await cal.page.getByRole('button', {name: 'Crear retrabajo'}).first().click();
  const dialogo = cal.page.getByRole('dialog').filter({hasText: 'Crear retrabajo'});
  await dialogo.waitFor();
  await dialogo.getByRole('combobox').first().click();
  await cal.page.getByRole('option').filter({hasText: u.code}).first().click();
  await dialogo.getByRole('combobox').nth(2).click();
  await cal.page.getByRole('option').first().click();
  await dialogo.getByPlaceholder('Qué se debe corregir').fill('Rehacer sin no conformidad (recorrido)');
  const aviso = dialogo.getByTestId('retrabajo-lista-sin-nc');
  await aviso.waitFor({timeout: 10000});
  assert.match(await aviso.innerText(), /se rehace desde su no conformidad \(Producción › No conformidades › Acciones › Crear retrabajo…/);
  assert.equal(await dialogo.getByRole('button', {name: 'Crear retrabajo'}).isDisabled(), true);
  await captura(cal.page, 'aud103-sin-nc-aviso');
  assert.equal((await unidad(u.id)).status, 'lista');
  assert.deepEqual(cal.errores, []);
  await cal.context.close();
});

test('AUD-105: el panel de Coordinación muestra «Orden … regresada a revisión» con el motivo', async () => {
  const c = await login('coordinador');
  await c.page.waitForSelector('[data-testid="aviso-entorno"]', {timeout: 30000});
  await c.page.getByRole('button', {name: 'Notificaciones'}).click();
  const aviso = c.page.getByRole('dialog').getByRole('button').filter({hasText: `Orden ${O.t19.folio} regresada a revisión`});
  await aviso.waitFor({timeout: 15000});
  assert.match(await aviso.innerText(), new RegExp(`Las observaciones eran de otra orden ${sufijo}`));
  await captura(c.page, 'aud105-aviso-panel');
  assert.deepEqual(c.errores, []);
  await c.context.close();
});

test('AUD-106: la clínica ve «Devuelta» y «Aceptada» en el detalle de /ordenes, no «Por aceptar»', async () => {
  const s = await login('dentista-a');
  for (const [id, esperado] of [[O.devueltaA, 'Devuelta'], [O.aceptadaA, 'Aceptada']]) {
    await s.page.goto(`${BASE}/ordenes/orders/${id}?context=${O.ctxA}`);
    const estado = s.page.getByTestId('detalle-estado-orden');
    await estado.waitFor({timeout: 30000});
    await s.page.waitForFunction(([sel, t]) => document.querySelector(sel)?.textContent.trim() === t, ['[data-testid="detalle-estado-orden"]', esperado], {timeout: 15000});
    assert.equal((await estado.innerText()).trim(), esperado);
    // Orden anterior a Captura de orden: no enlaza a Captura, que no la abre; su chat está en este seguimiento.
    await s.page.getByTestId('orden-heredada').waitFor({timeout: 15000});
    assert.equal(await s.page.getByRole('link', {name: 'Abrir en Captura de orden'}).count(), 0);
    await s.page.getByRole('region', {name: 'Chat de la orden'}).waitFor({timeout: 15000});
    await captura(s.page, `aud106-detalle-${esperado.toLowerCase()}`);
  }
  assert.deepEqual(s.errores, []);
  await s.context.close();
});

test('AUD-106: la vista previa del portal en Dentistas separa «Devuelta», «Aceptada» y «Por aceptar»', async () => {
  const s = await login('direccion');
  await s.page.waitForSelector('[data-testid="aviso-entorno"]', {timeout: 30000});
  await abrirModulo(s.page, 'Dentistas');
  await s.page.getByRole('tablist').first().getByRole('tab', {name: /^Clínicas/}).click();
  await s.page.getByLabel('Buscar clínica').fill(O.cli.code);
  const tarjeta = s.page.getByRole('button', {name: `Abrir ficha de ${O.cli.nombre}`});
  await tarjeta.waitFor({timeout: 20000});
  await tarjeta.click();
  await s.page.getByRole('dialog', {name: 'Ficha de clínica'}).getByRole('button', {name: 'Abrir portal de clínica'}).click();
  const vista = s.page.getByRole('dialog', {name: 'Vista previa del portal de la clínica'});
  // Órdenes por estado: un mosaico por cada estado de la clínica, con su conteo.
  for (const [k, etiqueta] of [['en_revision', 'Por aceptar'], ['devuelta', 'Devuelta'], ['aceptada', 'Aceptada']]) {
    const mosaico = vista.getByTestId(`portal-estado-${k}`);
    await mosaico.waitFor({timeout: 20000});
    const texto = await mosaico.innerText();
    assert.ok(texto.includes(etiqueta) && /\b1\b/.test(texto), `${k}: ${texto}`);
  }
  await captura(s.page, 'aud106-portal-mosaicos');
  // Por doctor: cada orden con su estado.
  await vista.getByRole('tab', {name: /Por doctor/}).click();
  for (const [k, etiqueta] of Object.entries({devuelta: 'Devuelta', aceptada: 'Aceptada', en_revision: 'Por aceptar'})) {
    const fila = vista.getByTestId(`portal-orden-${O.cliOrdenes[k]}`);
    await fila.waitFor({timeout: 20000});
    const celda = (await fila.locator('td').nth(4).innerText()).trim();
    assert.equal(celda, etiqueta, `${O.cliOrdenes[k]}`);
  }
  await captura(s.page, 'aud106-portal-por-doctor');
  assert.deepEqual(s.errores, []);
  await s.context.close();
});
