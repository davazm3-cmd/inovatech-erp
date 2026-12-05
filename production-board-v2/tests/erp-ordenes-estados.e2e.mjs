// Etapa 5 de la auditoría técnica del 2026-10-06 · estados de la orden, en el navegador (perfil erp), con inicio de sesión real en
// Keycloak:
//  · H-34: el detalle de la orden en /ordenes (captura y portal) muestra el estado real con su nombre («En producción»), no
//    «en_revision» fijo.
//  · AUD-06 (T19): una orden devuelta ya no ofrece «Revisar» (aprobar o devolver solo desde «En revisión»); Administración la regresa
//    a revisión con motivo desde la ficha («Regresar a revisión») y Coordinación no ve esa acción.
//  · H-105/R-220: el motivo de la cancelación admite 500 puntos de código; el campo cuenta y bloquea el exceso sin cortarlo, y se guarda
//    completo.
// MODIFICA datos: captura, devuelve, aprueba e incorpora órdenes con los comandos reales (app en proceso sobre la misma base) y la
// interfaz regresa a revisión y cancela. Solo con el arnés aislado (desde production-board-v2):
//   env ERP_COMPOSE_PROJECT=inovatech-erp-dev ERP_DB_PORT=55442 ERP_OIDC_PORT=58092 node dev/erp/entorno-prueba.mjs --caso <c> \
//     --web 3023 --api 3123 -- node --test --test-concurrency=1 tests/erp-ordenes-estados.e2e.mjs
// Con NAVEGADOR=firefox corre en Firefox (el navegador de David). Con ERP_CAPTURAS=<carpeta> deja capturas.
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {chromium, firefox} from 'playwright';
import {nuevaApp, cliente, sesion, capturarOrden, aprobarOrden, owner, config} from '../apps/api/test-erp/helpers.js';

import {BUSCAR_ORDENES} from './_produccion.mjs';
import {abrirModulo} from './_modulos.mjs';
if (!/^302[1-9]$/.test(process.env.ERP_WEB_PORT ?? '')) {
  throw new Error('Esta suite escribe datos: exige ERP_WEB_PORT 3021–3029 (la web del arnés aislado); 3020 es la aplicación de trabajo.');
}
const BASE = `http://127.0.0.1:${process.env.ERP_WEB_PORT}`;
const OIDC_PORT = String(process.env.ERP_OIDC_PORT || 58091);
const MOTOR = process.env.NAVEGADOR === 'firefox' ? firefox : chromium;
const CAPTURAS = process.env.ERP_CAPTURAS || null;
const DENTISTA_A = 'dddddddd-0000-4000-8000-000000000001';
const sufijo = randomUUID().slice(0, 6).toUpperCase();
let app, http, browser;
const S = {};
const O = {};
const uno = async (sql, args = []) => (await owner.query(sql, args)).rows[0];
const ok = (r, status = 200) => {assert.equal(r.status, status, JSON.stringify(r.body)); return r.body;};
const folio = async orderId => (await uno('SELECT folio FROM order_admin WHERE laboratory_id=$1 AND order_id=$2', [config.labId, orderId])).folio;

before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  for (const u of ['recepcion', 'coordinador', 'admin']) S[u] = await sesion(u);
  // Dos órdenes devueltas (una para Administración, otra para ver lo que Coordinación ve) y una en revisión para cancelar.
  for (const k of ['devuelta', 'devuelta2', 'cancelar']) {
    const o = await capturarOrden(http, S.recepcion, {customerCode: 'CLN-001', patient: `Paciente estados ${k} ${sufijo} · SINTÉTICO`});
    O[k] = {id: o.orderId, folio: await folio(o.orderId)};
    if (k !== 'cancelar') {
      const d = ok(await http.get(S.coordinador, `/api/v1/tablero/ordenes/${o.orderId}`));
      ok(await http.post(S.coordinador, `/api/v1/tablero/ordenes/${o.orderId}/revision`, {expected_revision: d.revision, observations: 'Devuelta para la prueba · SINTÉTICO'}));
    }
  }
  // Orden del dentista A, capturada en su propio contexto, aprobada e incorporada: en producción.
  const A = await uno("SELECT user_id,id AS context_id,customer_id FROM order_contexts WHERE laboratory_id=$1 AND kind='independent_dentist' AND dentist_id=$2 AND active",
    [config.labId, DENTISTA_A]);
  S.dA = await sesion(A.user_id);
  const it = await uno(`SELECT i.id,i.category,i.current_version::text AS version,v.unit,v.details_schema_version FROM catalog_items i
    JOIN catalog_item_versions v ON (v.laboratory_id,v.item_id,v.version)=(i.laboratory_id,i.id,i.current_version) WHERE i.laboratory_id=$1 AND v.display_name=$2`,
  [config.labId, 'Corona de zirconio · EJEMPLO']);
  const alta = ok(await http.post(S.dA, '/api/v1/orders', {contract_version: '2', customer_id: A.customer_id, context_id: A.context_id,
    header: {patient_reference: `Paciente portal ${sufijo} · SINTÉTICO`, requesting_dentist_id: DENTISTA_A},
    works: [{client_work_key: randomUUID(), category: it.category, catalog_item_id: it.id, catalog_item_version: it.version, quantity: '1', unit: it.unit,
      details_schema_version: it.details_schema_version, details: {}}]}, {extraHeaders: {'x-order-context': A.context_id}}), 201);
  await aprobarOrden(http, S.coordinador, alta.order_id, {incorporar: true});
  O.portal = {id: alta.order_id, ctx: A.context_id};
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
async function ficha(page, numero) {
  await page.waitForSelector('[data-testid="aviso-entorno"]', {timeout: 30000});
  await abrirModulo(page, 'Órdenes de trabajo');
  await page.getByPlaceholder(BUSCAR_ORDENES).fill(numero);
  await page.locator('table tbody tr').filter({hasText: numero}).first().click();
  const dialogo = page.getByRole('dialog').filter({hasText: numero});
  await dialogo.getByRole('button', {name: /Cambiar fechas|Cancelar orden|Regresar a revisión|Corregir y reenviar|Revisar/}).first().waitFor({timeout: 20000});
  return dialogo;
}

test('H-34: el detalle de la orden en /ordenes muestra el estado real con su nombre («En producción»)', async () => {
  const s = await login('dentista-a');
  await s.page.goto(`${BASE}/ordenes/orders/${O.portal.id}?context=${O.portal.ctx}`);
  const estado = s.page.getByTestId('detalle-estado-orden');
  await estado.waitFor({timeout: 30000});
  assert.equal((await estado.innerText()).trim(), 'En producción');
  await captura(s.page, 'h34-detalle-en-produccion');
  assert.deepEqual(s.errores, []);
  await s.context.close();
});

test('AUD-06: una orden devuelta no ofrece «Revisar»; Administración la regresa a revisión con motivo y Coordinación no ve esa acción', async () => {
  // Coordinación: la devuelta no se revisa otra vez ni se regresa a revisión desde su sesión.
  const c = await login('coordinador');
  let f = await ficha(c.page, O.devuelta2.folio);
  assert.equal(await f.getByRole('button', {name: 'Revisar', exact: true}).count(), 0, 'sin «Revisar» en una orden devuelta');
  assert.equal(await f.getByTestId('regresar-revision').count(), 0, 'Coordinación no tiene ordenes.administrar');
  assert.deepEqual(c.errores, []);
  await c.context.close();
  // Administración: «Regresar a revisión» con motivo; después la orden vuelve a ofrecer «Revisar».
  const a = await login('admin-lab');
  f = await ficha(a.page, O.devuelta.folio);
  assert.equal(await f.getByRole('button', {name: 'Revisar', exact: true}).count(), 0);
  await f.getByTestId('regresar-revision').click();
  const dialogo = a.page.getByTestId('regresar-revision-dialogo');
  await dialogo.waitFor();
  assert.equal(await dialogo.getByTestId('regresar-revision-confirmar').isDisabled(), true, 'sin motivo no se confirma');
  await dialogo.getByLabel('Motivo').fill('Se devolvió por error (recorrido AUD-06)');
  await captura(a.page, 'aud06-regresar-revision');
  await dialogo.getByTestId('regresar-revision-confirmar').click();
  await a.page.locator('[data-sonner-toast]').getByText(`${O.devuelta.folio} regresó a revisión`).first().waitFor({timeout: 15000});
  const fila = await uno('SELECT review_status FROM order_admin WHERE laboratory_id=$1 AND order_id=$2', [config.labId, O.devuelta.id]);
  assert.equal(fila.review_status, 'en_revision');
  const ev = await uno("SELECT detail FROM order_events WHERE laboratory_id=$1 AND order_id=$2 AND type='estado_corregido'", [config.labId, O.devuelta.id]);
  assert.equal(ev.detail, 'Se devolvió por error (recorrido AUD-06)');
  await f.getByRole('button', {name: 'Revisar', exact: true}).first().waitFor({timeout: 15000});
  assert.equal(await f.getByTestId('regresar-revision').count(), 0);
  await captura(a.page, 'aud06-de-nuevo-en-revision');
  // Revisión de aud8/ordenes5: si mientras el diálogo está abierto otra persona ya la regresó a revisión, el rechazo
  // (409 TRANSICION_INVALIDA) dice que la orden ya no está devuelta, cierra el diálogo y recarga; no habla de «ya no está en revisión».
  await a.page.keyboard.press('Escape');
  f = await ficha(a.page, O.devuelta2.folio);
  await f.getByTestId('regresar-revision').click();
  const dialogo2 = a.page.getByTestId('regresar-revision-dialogo');
  await dialogo2.waitFor();
  await dialogo2.getByLabel('Motivo').fill('Se devolvió por error (recorrido AUD-06, carrera)');
  const d2 = ok(await http.get(S.admin, `/api/v1/tablero/ordenes/${O.devuelta2.id}`));
  ok(await http.post(S.admin, `/api/v1/tablero/ordenes/${O.devuelta2.id}/regreso-revision`, {expected_revision: d2.revision, reason: 'Otra sesión la regresó (prueba)'}));
  // Primero la revisión vigente cambió (409 REVISION_CAMBIO): la orden se recarga y el diálogo sigue abierto con el motivo. Al
  // confirmar otra vez, con la revisión ya recargada, la orden está en revisión: 409 TRANSICION_INVALIDA.
  await dialogo2.getByTestId('regresar-revision-confirmar').click();
  await a.page.locator('[data-sonner-toast]').getByText('La orden cambió mientras la revisabas; se recargó.').first().waitFor({timeout: 15000});
  await a.page.waitForTimeout(1500);
  await dialogo2.getByTestId('regresar-revision-confirmar').click();
  await a.page.locator('[data-sonner-toast]').getByText('La orden ya no está devuelta: se recargó con su estado actual.').first().waitFor({timeout: 15000});
  assert.equal(await a.page.locator('[data-sonner-toast]').getByText(/ya no está en revisión/).count(), 0);
  await dialogo2.waitFor({state: 'detached', timeout: 15000});
  assert.equal((await uno("SELECT count(*)::int AS n FROM order_events WHERE laboratory_id=$1 AND order_id=$2 AND type='estado_corregido'", [config.labId, O.devuelta2.id])).n, 1,
    'solo el regreso de la otra sesión');
  assert.deepEqual(a.errores, []);
  await a.context.close();
});

test('R-220: el motivo de cancelación cuenta 500 emoji, bloquea 501 sin cortarlos y guarda 500 completos', async () => {
  const a = await login('admin-lab');
  const f = await ficha(a.page, O.cancelar.folio);
  await f.getByTestId('cancelar-orden').click();
  const dialogo = a.page.getByTestId('cancelar-orden-dialogo');
  await dialogo.waitFor();
  const motivo = '😀'.repeat(500);
  await dialogo.getByLabel('Motivo').fill(`${motivo}😀`);
  assert.equal(await dialogo.getByLabel('Motivo').inputValue(), `${motivo}😀`, 'el pegado no se corta');
  assert.match((await dialogo.getByTestId('motivo-cancelacion-contador').innerText()).trim(), /501 \/ 500/);
  assert.equal(await dialogo.getByTestId('cancelar-orden-confirmar').isDisabled(), true);
  await dialogo.getByLabel('Motivo').fill(motivo);
  const escrito = await dialogo.getByLabel('Motivo').inputValue();
  assert.equal([...escrito].length, 500);
  assert.match((await dialogo.getByTestId('motivo-cancelacion-contador').innerText()).trim(), /500 \/ 500/);
  await captura(a.page, 'r220-motivo-500');
  await dialogo.getByTestId('cancelar-orden-confirmar').click();
  await a.page.locator('[data-sonner-toast]').getByText(`${O.cancelar.folio} cancelada`).first().waitFor({timeout: 15000});
  const fila = await uno('SELECT cancel_reason FROM order_admin WHERE laboratory_id=$1 AND order_id=$2', [config.labId, O.cancelar.id]);
  assert.equal(fila.cancel_reason, escrito, 'se guarda completo');
  assert.deepEqual(a.errores, []);
  await a.context.close();
});
