// AUD-87, AUD-88 y AUD-89 en el navegador (perfil erp), con las cifras del servidor. Lo «por decidir» (orden cancelada antes de
// producción con saldo y sin decisión «se cobra», AUD-59 y AUD-69):
//  · AUD-87: en Órdenes tiene su propio estado administrativo, «Por decidir» (ámbar, no rojo), con su propio filtro de cobranza;
//    no entra en el filtro «Vencido» ni en el contador de vencidas del panel lateral; el detalle lo dice. Sin economía, nada.
//  · AUD-88: en la revisión de otra orden del cliente, quien ve importes lee «· saldo por decidir $Y (orden cancelada; no
//    bloquea)» en el recuadro del cliente; sin importes, nada.
//  · AUD-89: en la vista previa del portal, «incluye $Y de saldo en revisión», también en el saldo del doctor que lo incluye
//    (pestaña «Por doctor»); el estado de orden «Por aceptar» no cambia.
//  · AUD-98: con el filtro Cobranza › Por decidir, Órdenes trae también las canceladas por decidir de más de 60 días (G, de otra
//    clínica, cancelada hace 90 días); sin el filtro, la lista sigue con sus 60 días. Sin economía, ni el filtro ni la petición.
//  · AUD-99: «Por decidir» va en ámbar con borde punteado e icono de pausa delante (en la lista, el filtro y el detalle); «Por
//    cobrar» no cambia (punto de color, borde continuo). Se comprueba el estilo calculado, en Chromium y en Firefox; con
//    CAPTURAS=<carpeta> guarda capturas de la lista, el filtro y el detalle.
// Inicia sesión real en Keycloak. MODIFICA datos: da de alta una clínica SINTÉTICA y un doctor, le crea órdenes, las aprueba,
// registra un pago y cancela una con los comandos reales (app en proceso sobre la misma base); los cargos que deben vencer se
// llevan 100 días atrás con SQL de dueño (apps/api/test-erp/vencidos-comun.js). Solo corre con el arnés aislado. Uso (desde
// production-board-v2):
//   env ERP_COMPOSE_PROJECT=inovatech-erp-dev ERP_DB_PORT=55442 ERP_OIDC_PORT=58092 node dev/erp/entorno-prueba.mjs --caso <c> \
//     --web 3024 --api 3124 -- node --test --test-concurrency=1 tests/erp-por-decidir-ordenes.e2e.mjs
// Con NAVEGADOR=firefox corre en Firefox (el navegador de David).
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {chromium, firefox} from 'playwright';
import {nuevaApp, cliente, sesion, capturarOrden, aprobarOrden, owner, config} from '../apps/api/test-erp/helpers.js';
import {clinicaNueva, cargoDe, pagar, cancelar, atrasar} from '../apps/api/test-erp/vencidos-comun.js';
import {join} from 'node:path';

import {BUSCAR_ORDENES} from './_produccion.mjs';
import {abrirModulo} from './_modulos.mjs';
if (!/^302[1-9]$/.test(process.env.ERP_WEB_PORT ?? '')) {
  throw new Error('Esta suite escribe datos: exige ERP_WEB_PORT 3021–3029 (la web del arnés aislado); 3020 es la aplicación de trabajo.');
}
const BASE = `http://127.0.0.1:${process.env.ERP_WEB_PORT}`;
const OIDC_PORT = String(process.env.ERP_OIDC_PORT || 58091);
const MOTOR = process.env.NAVEGADOR === 'firefox' ? firefox : chromium;
const dinero = (v) => Number(v).toLocaleString('es-MX', {style: 'currency', currency: 'MXN', minimumFractionDigits: 2, maximumFractionDigits: 2});
const VISTAS = ['ordenes', 'estado_cuenta', 'historial', 'tipos_trabajo', 'alertas'];
let app, http, browser, cli, cli2;
const S = {};
const O = {};
const uno = async (sql, args = []) => (await owner.query(sql, args)).rows[0];
const ok = (r, status = 200) => {assert.equal(r.status, status, JSON.stringify(r.body)); return r.body;};

before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  for (const u of ['admin', 'recepcion', 'coordinador', 'finanzas']) S[u] = await sesion(u);
  // Clínica nueva con todas las vistas del portal. A (doctor X): aprobada sin producción, con un pago de 100, vencida hace 70 días
  // y cancelada: por decidir. Luego el doctor Y (alta real) queda como único vínculo activo y pide V (aprobada, vencida: un
  // vencido normal) y C (en revisión, para la revisión).
  cli = await clinicaNueva(http, S.recepcion, {etiqueta: 'AUD-87 recorrido', visibilidad: VISTAS});
  O.docX = (await uno('SELECT dentist_id FROM customer_dentists WHERE laboratory_id=$1 AND customer_id=$2 AND active', [config.labId, cli.id])).dentist_id;
  const a = await capturarOrden(http, S.recepcion, {customerCode: cli.code, patient: `Paciente AUD-87 A ${cli.code} · SINTÉTICO`});
  await aprobarOrden(http, S.coordinador, a.orderId);
  O.a = await cargoDe(a.orderId);
  await pagar(http, S.finanzas, cli.id, O.a.id, '100.00');
  await atrasar(O.a.id);
  assert.equal((await cancelar(http, S.admin, a.orderId, 'Recorrido AUD-87 · SINTÉTICO')).credit_note, null, 'con un pago aplicado decide cobranza');
  O.saldoA = (await uno('SELECT ($1::numeric-100)::numeric(14,2)::text AS s', [O.a.importe])).s;
  O.docY = ok(await http.post(S.admin, '/api/v1/dentistas/doctores', {nombre: `Dr. AUD-89 ${cli.code} · SINTÉTICO`, clinicas: [cli.id]}), 201).dentist_id;
  ok(await http.post(S.admin, '/api/v1/dentistas/vinculos', {cliente_id: cli.id, dentista_id: O.docX, activo: false}));
  const v = await capturarOrden(http, S.recepcion, {customerCode: cli.code, patient: `Paciente AUD-87 V ${cli.code} · SINTÉTICO`});
  await aprobarOrden(http, S.coordinador, v.orderId);
  O.v = await cargoDe(v.orderId);
  await atrasar(O.v.id);
  const c = await capturarOrden(http, S.recepcion, {customerCode: cli.code, patient: `Paciente AUD-87 C ${cli.code} · SINTÉTICO`});
  O.c = await uno('SELECT folio FROM order_admin WHERE laboratory_id=$1 AND order_id=$2', [config.labId, c.orderId]);
  // AUD-98 y AUD-99, en otra clínica (no cambia las cifras del portal de la primera): G aprobada sin producción, con un pago de 100
  // y cancelada hace 90 días (por decidir, fuera de la ventana de 60 días); P aprobada sin vencer («Por cobrar»).
  cli2 = await clinicaNueva(http, S.recepcion, {etiqueta: 'AUD-98 recorrido'});
  const g = await capturarOrden(http, S.recepcion, {customerCode: cli2.code, patient: `Paciente AUD-98 G ${cli2.code} · SINTÉTICO`});
  await aprobarOrden(http, S.coordinador, g.orderId);
  O.g = await cargoDe(g.orderId);
  await pagar(http, S.finanzas, cli2.id, O.g.id, '100.00');
  await cancelar(http, S.admin, g.orderId, 'Recorrido AUD-98 · SINTÉTICO');
  await cancelada90(g.orderId);
  O.saldoG = (await uno('SELECT ($1::numeric-100)::numeric(14,2)::text AS s', [O.g.importe])).s;
  const pc = await capturarOrden(http, S.recepcion, {customerCode: cli2.code, patient: `Paciente AUD-98 P ${cli2.code} · SINTÉTICO`});
  await aprobarOrden(http, S.coordinador, pc.orderId);
  O.p = await cargoDe(pc.orderId);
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
  await page.waitForSelector('[data-testid="aviso-entorno"]', {timeout: 30000});
  page.on('response', r => {if (r.url().includes('/api/v1/') && r.status() >= 400) errores.push(`http ${r.status()} ${r.url().replace(BASE, '')}`);});
  return {context, page, errores};
}
const api = (page, url) => page.evaluate(async (u) => (await fetch(`/api/v1${u}`)).json(), url);
const texto = async (locator) => (await locator.innerText()).replace(/\s+/g, ' ').trim();
const filas = page => page.locator('table tbody tr');
const fila = (page, folio) => filas(page).filter({hasText: folio}).first();
async function buscar(page, q) {
  await page.getByPlaceholder(BUSCAR_ORDENES).fill(q);
}
// Filtro de cobranza (popover «Filtros adicionales»): elige la opción y cierra el popover.
async function cobranza(page, opcion) {
  await page.getByRole('button', {name: 'Filtros adicionales'}).click();
  await page.getByRole('combobox', {name: 'Cobranza'}).click();
  await page.getByRole('option', {name: opcion, exact: true}).click();
  await page.keyboard.press('Escape');
}
// La cancelación de la orden se lleva 90 días atrás: SQL de dueño en la base del arnés, solo en esta transacción y con los
// disparadores suspendidos (guard_order_admin no deja cambiar una orden cancelada), como atrasar() en vencidos-comun.js.
async function cancelada90(orderId) {
  const c = await owner.connect();
  try {
    await c.query('BEGIN');
    await c.query('SET LOCAL session_replication_role = replica');
    const r = await c.query("UPDATE order_admin SET cancelled_at=clock_timestamp()-interval '90 days' WHERE laboratory_id=$1 AND order_id=$2 AND cancelled_at IS NOT NULL",
      [config.labId, orderId]);
    assert.equal(r.rowCount, 1);
    await c.query('COMMIT');
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally {c.release();}
}
// AUD-99: estilo calculado del chip (borde e icono), el que el navegador pinta de verdad.
const estiloChip = chip => chip.evaluate((el) => {
  const cs = getComputedStyle(el);
  return {borde: cs.borderTopStyle, ancho: cs.borderTopWidth, icono: Boolean(el.querySelector('svg[data-icono="pausa"]')),
    punto: Boolean(el.querySelector('span.rounded-full')), primero: el.firstElementChild?.tagName.toLowerCase()};
});
const PUNTEADO = {borde: 'dotted', ancho: '2px', icono: true, punto: false, primero: 'svg'};
const captura = async (page, nombre) => {
  if (!process.env.CAPTURAS) return;
  await page.waitForTimeout(600); // que terminen las animaciones de apertura y cierre (solo para la captura)
  await page.screenshot({path: join(process.env.CAPTURAS, `${process.env.NAVEGADOR || 'chromium'}-${nombre}.png`)});
};
const foliosVisibles = async page => (await filas(page).locator('td:first-child').allInnerTexts()).map(t => t.trim()).sort();

test('Órdenes: la cancelada con saldo sin decidir es «Por decidir» (ámbar), con su filtro, fuera de «Vencido» y del contador; la revisión dice su saldo (AUD-87, AUD-88)', async () => {
  const {context, page, errores} = await login('admin-lab');
  // El servidor: A por decidir, V vencida; el contador del panel cuenta solo las vencidas de la lista.
  const l = await api(page, '/tablero/ordenes?dias_historial=60');
  const est = folio => l.items.find(i => i.folio === folio)?.economy.payment_status;
  assert.deepEqual([est(O.a.orden), est(O.v.orden)], ['por-decidir', 'vencido']);
  const vencidas = l.items.filter(i => i.economy.payment_status === 'vencido').length;

  await buscar(page, cli.code);
  const filaA = fila(page, O.a.orden);
  await filaA.waitFor({timeout: 20000});
  assert.equal(await texto(filaA.getByTestId('orden-cobranza')), 'Por decidir');
  assert.match(await filaA.getByTestId('orden-cobranza').getAttribute('class'), /amber/, 'ámbar');
  assert.doesNotMatch(await filaA.innerHTML(), /text-red-(600|700)|bg-red-50/, 'nada en rojo');
  assert.ok((await texto(filaA)).includes(dinero(O.saldoA)), 'el saldo sigue');
  assert.equal(await texto(fila(page, O.v.orden).getByTestId('orden-cobranza')), 'Vencido', 'control: V sigue vencida');
  // Rediseño de Órdenes (2026-11-27): el resumen que iba en el panel lateral se abre con el botón «Resumen».
  await page.getByTestId('abrir-resumen-ordenes').click();
  assert.equal(await texto(page.getByTestId('ordenes-summary-vencidas')), vencidas === 1 ? '1 orden vencida' : `${vencidas} órdenes vencidas`,
    'el contador del resumen cuenta las vencidas del servidor, sin la por decidir');
  await page.getByRole('button', {name: 'Cerrar resumen'}).click();
  await page.getByTestId('ordenes-summary-vencidas').waitFor({state: 'hidden'});

  // Filtros: «Por decidir» muestra A (y no V); «Vencido» muestra V (y no A).
  await cobranza(page, 'Por decidir');
  await page.waitForFunction(() => document.querySelectorAll('table tbody tr').length === 1);
  assert.deepEqual(await foliosVisibles(page), [O.a.orden]);
  await cobranza(page, 'Vencido');
  await fila(page, O.v.orden).waitFor();
  assert.deepEqual(await foliosVisibles(page), [O.v.orden]);
  await cobranza(page, 'Toda cobranza');
  await fila(page, O.c.folio).waitFor();

  // Detalle de A: la cobranza dice «Por decidir» y el saldo no va en rojo.
  await filaA.click();
  const det = page.getByRole('dialog').filter({hasText: O.a.orden});
  await det.getByText('Progreso productivo').first().waitFor({timeout: 20000});
  const dt = await texto(det);
  assert.ok(dt.includes(`Por decidir · ${O.a.folio}`) && !dt.includes('Vencido'), dt);
  assert.doesNotMatch(await det.locator('dl').last().innerHTML(), /text-red-(600|700)/);
  // La revisión se abre desde una página nueva (sin el panel del detalle anterior). El registro abierto vive en la dirección
  // (Paneles fase 1): se cierra antes de recargar, o la recarga lo vuelve a abrir y su capa tapa la tabla.
  await page.keyboard.press('Escape');
  await det.waitFor({state: 'hidden'});
  await page.waitForFunction(() => !/[?&]registro=/.test(location.search));
  await page.reload();
  await page.waitForSelector('[data-testid="aviso-entorno"]', {timeout: 30000});

  // Revisión de C (otra orden del cliente): el recuadro del cliente dice el saldo por decidir, en gris, y que no bloquea.
  const q = await api(page, `/tablero/ordenes/${(l.items.find(i => i.folio === O.c.folio)).order_id}/cotizacion`);
  assert.deepEqual([q.customer.por_decidir, q.customer.overdue_charges], [O.saldoA, 1]);
  await buscar(page, O.c.folio);
  await fila(page, O.c.folio).click();
  await page.getByRole('dialog').filter({hasText: O.c.folio}).getByText('Progreso productivo').first().waitFor({timeout: 20000});
  await page.getByRole('button', {name: 'Revisar'}).click();
  const caja = page.getByTestId('aprobacion-cliente');
  await caja.waitFor({timeout: 20000});
  const pd = caja.getByTestId('aprobacion-cliente-por-decidir');
  assert.equal(await texto(pd), `· saldo por decidir ${dinero(O.saldoA)} (orden cancelada; no bloquea)`);
  assert.match(await pd.getAttribute('class'), /text-muted-foreground/, 'en gris');
  assert.ok((await texto(caja)).includes('· 1 cargo(s) vencido(s)'), 'el vencido normal sigue (V)');
  assert.deepEqual(errores, []);
  await context.close();
});

test('Sin permiso de economía: ni «Por decidir» en Órdenes ni el saldo por decidir en la revisión (AUD-87, AUD-88)', async () => {
  const {context, page, errores} = await login('coordinador');
  const l = await api(page, '/tablero/ordenes?dias_historial=60');
  assert.equal(l.economy_visible, false);
  assert.ok(!JSON.stringify(l).includes('por-decidir') && !JSON.stringify(l).includes('por_decidir'), 'el servidor no lo manda');
  await buscar(page, cli.code);
  const filaA = fila(page, O.a.orden);
  await filaA.waitFor({timeout: 20000});
  assert.equal(await filaA.getByTestId('orden-cobranza').count(), 0, 'sin columna de cobranza');
  assert.ok(!(await texto(filaA)).includes('Por decidir'));
  await page.getByRole('button', {name: 'Filtros adicionales'}).click();
  assert.equal(await page.getByRole('combobox', {name: 'Cobranza'}).count(), 0, 'sin filtro de cobranza');
  await page.keyboard.press('Escape');
  // AUD-98: sin economía, la cancelada por decidir de hace 90 días no llega y el servidor no aplica el filtro.
  const pedidas = [];
  page.on('request', r => {
    const filtros = r.url().endsWith('/tablero/ordenes/consultas') && r.method() === 'POST' ? r.postDataJSON() : null;
    if (r.url().includes('cobranza=') || (filtros?.cobranza && filtros.cobranza !== 'all')) pedidas.push(r.url());
  });
  assert.equal(await page.evaluate(async () => (await fetch('/api/v1/tablero/ordenes?cobranza=por-decidir')).status), 403);
  const i403 = errores.findIndex(x => x.startsWith('http 403 /api/v1/tablero/ordenes?cobranza=por-decidir'));
  assert.ok(i403 >= 0);
  errores.splice(i403, 1);
  pedidas.length = 0;
  await buscar(page, cli2.code);
  await fila(page, O.p.orden).waitFor({timeout: 20000});
  assert.deepEqual(await foliosVisibles(page), [O.p.orden], 'G (cancelada hace 90 días) no aparece');
  assert.equal(pedidas.length, 0, 'la página no pide el conjunto sin ventana');
  await buscar(page, O.c.folio);
  await fila(page, O.c.folio).click();
  await page.getByRole('dialog').filter({hasText: O.c.folio}).getByText('Progreso productivo').first().waitFor({timeout: 20000});
  await page.getByRole('button', {name: 'Revisar'}).click();
  const caja = page.getByTestId('aprobacion-cliente');
  await caja.waitFor({timeout: 20000});
  assert.equal(await caja.getByTestId('aprobacion-cliente-por-decidir').count(), 0);
  assert.ok(!(await texto(caja)).includes('por decidir') && !(await texto(caja)).includes(dinero(O.saldoA)), await texto(caja));
  assert.deepEqual(errores, []);
  await context.close();
});

async function elegirDoctor(vista, id) {
  const nombre = (await uno('SELECT display_name FROM dentists WHERE laboratory_id=$1 AND id=$2', [config.labId, id])).display_name;
  await vista.getByLabel('Doctor', {exact: true}).click();
  await vista.page().getByRole('option', {name: nombre}).click();
}

test('Portal: «incluye $Y de saldo en revisión», también en el saldo del doctor que lo incluye; el estado «Por aceptar» de las órdenes no cambia (AUD-89)', async () => {
  const {context, page, errores} = await login('finanzas');
  const portal = await api(page, `/dentistas/clientes/${cli.id}/portal`);
  assert.deepEqual(portal.saldos_en_revision_por_doctor, {[O.docX]: O.saldoA}, 'el servidor da la parte en revisión solo del doctor X');
  await abrirModulo(page, 'Dentistas');
  await page.getByTestId('dent-tab-clinicas').click();
  await page.getByLabel('Buscar clínica').fill(cli.code);
  const tarjeta = page.getByRole('button', {name: `Abrir ficha de ${cli.nombre}`});
  await tarjeta.waitFor({timeout: 20000});
  await tarjeta.click();
  const ficha = page.getByRole('dialog', {name: 'Ficha de clínica'});
  await ficha.getByRole('button', {name: 'Abrir portal de clínica'}).click();
  const vista = page.getByRole('dialog', {name: 'Vista previa del portal de la clínica'});
  const kpi = vista.getByTestId('portal-kpi-saldo');
  await kpi.waitFor({timeout: 20000});
  assert.ok((await texto(kpi)).includes(`Cargos autorizados por pagar · incluye ${dinero(O.saldoA)} de saldo en revisión`), await texto(kpi));

  // SPEC-DENTISTAS: «Por doctor» ya no es pestaña del portal; el saldo del doctor sale en Órdenes al filtrar por doctor.
  // La orden C sigue «Por aceptar» (estado de orden, sin cambio). A está cancelada: no se lista (CA-002), pero su saldo por
  // decidir sigue en el saldo del doctor X y en el saldo de la clínica.
  await vista.getByTestId('portal-tab-ordenes').click();
  const filaC = vista.getByTestId(`portal-orden-${O.c.folio}`);
  assert.ok((await texto(filaC)).includes('Por aceptar') && !(await texto(filaC)).includes('saldo en revisión'), await texto(filaC));
  assert.equal(await vista.getByTestId(`portal-orden-${O.a.orden}`).count(), 0, 'la cancelada no se lista (CA-002)');
  // El saldo de X lo incluye y lo dice; el de Y (con saldo vencido normal) no.
  await elegirDoctor(vista, O.docX);
  const x = vista.getByTestId(`portal-doctor-saldo-${O.docX}`);
  await x.waitFor({timeout: 20000});
  assert.ok((await texto(x)).includes(dinero(portal.saldos_por_doctor[O.docX])), await texto(x));
  // SPEC-DENTISTAS: el elemento es un span dentro del saldo del doctor y lleva el separador « · » delante (antes era un bloque aparte).
  assert.equal(await texto(vista.getByTestId(`portal-doctor-revision-${O.docX}`)), `· incluye ${dinero(O.saldoA)} de saldo en revisión`);
  await elegirDoctor(vista, O.docY);
  const y = vista.getByTestId(`portal-doctor-saldo-${O.docY}`);
  await y.waitFor({timeout: 20000});
  assert.ok((await texto(y)).includes(dinero(portal.saldos_por_doctor[O.docY])), await texto(y));
  assert.equal(await vista.getByTestId(`portal-doctor-revision-${O.docY}`).count(), 0, 'Y no tiene saldo en revisión');
  assert.deepEqual(errores, []);
  await context.close();
});

test('Portal sin permiso de economía: ni saldos por doctor ni lo «en revisión» (AUD-89)', async () => {
  const {context, page, errores} = await login('recepcion');
  const portal = await api(page, `/dentistas/clientes/${cli.id}/portal`);
  assert.deepEqual([portal.saldos_por_doctor, portal.saldos_en_revision_por_doctor], [null, null]);
  await abrirModulo(page, 'Dentistas');
  await page.getByTestId('dent-tab-clinicas').click();
  await page.getByLabel('Buscar clínica').fill(cli.code);
  const card = page.getByRole('button', {name: `Abrir ficha de ${cli.nombre}`});
  await card.waitFor({timeout: 20000});
  await card.getByRole('button', {name: 'Abrir portal'}).click();
  const vista = page.getByRole('dialog', {name: 'Vista previa del portal de la clínica'});
  await vista.getByTestId('portal-kpi-saldo').waitFor({timeout: 20000});
  // SPEC-DENTISTAS: sin economía no llegan saldos: Y (vínculo activo) está en el filtro de doctor y no muestra saldo; X, cuya única
  // orden está cancelada (CA-002), no sale del filtro. (Antes: tarjeta «Por doctor» con «No visible».)
  await vista.getByTestId('portal-tab-ordenes').click();
  await vista.getByLabel('Doctor', {exact: true}).click();
  const nombreDe = async id => (await uno('SELECT display_name FROM dentists WHERE laboratory_id=$1 AND id=$2', [config.labId, id])).display_name;
  O.nombreX = await nombreDe(O.docX); O.nombreY = await nombreDe(O.docY);
  await page.getByRole('option', {name: O.nombreY}).waitFor({timeout: 20000});
  assert.equal(await page.getByRole('option', {name: O.nombreX}).count(), 0, 'X no sale en el filtro de doctor');
  await page.getByRole('option', {name: O.nombreY}).click();
  // SPEC-DENTISTAS: antes la tarjeta de Y decía «No visible»; ahora no hay tarjeta. Misma intención: sin economía no se ve ningún saldo
  // del doctor Y: ni el elemento de saldo, ni el de revisión, ni un importe «Saldo de …: $».
  assert.equal(await vista.getByTestId(`portal-doctor-saldo-${O.docY}`).count(), 0, 'sin economía no hay saldo del doctor');
  assert.equal(await vista.getByTestId(`portal-doctor-revision-${O.docY}`).count(), 0, 'ni saldo en revisión del doctor');
  assert.equal(await vista.getByText(/Saldo de .*\$/).count(), 0, 'ningún importe de saldo del doctor Y');
  assert.equal(await vista.getByText(/saldo en revisión/).count(), 0);
  assert.deepEqual(errores, []);
  await context.close();
});

test('Órdenes: con el filtro «Por decidir» llega la cancelada por decidir de hace 90 días; sin el filtro, la lista sigue con sus 60 días (AUD-98); «Por decidir» con borde punteado e icono de pausa, «Por cobrar» sin cambios (AUD-99)', async () => {
  const {context, page, errores} = await login('admin-lab');
  const pedidas = [];
  page.on('request', r => {
    if (r.url().endsWith('/tablero/ordenes/consultas') && r.method() === 'POST'
      && r.postDataJSON()?.cobranza === 'por-decidir') pedidas.push(r.url());
  });
  await buscar(page, cli2.code);
  const filaP = fila(page, O.p.orden);
  await filaP.waitFor({timeout: 20000});
  // Sin el filtro: solo P (G se canceló hace 90 días) y no se pide el conjunto sin ventana.
  assert.deepEqual(await foliosVisibles(page), [O.p.orden], 'sin filtro, la ventana de 60 días');
  assert.equal(pedidas.length, 0, 'sin el filtro no se pide');
  assert.equal(await page.getByTestId('por-decidir-sin-ventana').count(), 0);

  // AUD-99, «Por cobrar» sin cambios: punto de color delante, borde continuo de 1 px, sin icono, los colores de siempre.
  const chipP = filaP.getByTestId('orden-cobranza');
  assert.equal(await texto(chipP), 'Por cobrar');
  assert.deepEqual(await estiloChip(chipP), {borde: 'solid', ancho: '1px', icono: false, punto: true, primero: 'span'});
  assert.match(await chipP.getAttribute('class'), /border-amber-200 bg-amber-50 text-amber-700/);

  // El filtro: la opción «Por decidir» lleva el mismo chip (icono de pausa, borde punteado); «Por cobrar», el texto de siempre.
  await page.getByRole('button', {name: 'Filtros adicionales'}).click();
  await page.getByRole('combobox', {name: 'Cobranza'}).click();
  const opcion = page.getByRole('option', {name: 'Por decidir', exact: true});
  assert.deepEqual(await estiloChip(opcion.getByTestId('filtro-cobranza-chip')), PUNTEADO);
  assert.equal(await page.getByRole('option', {name: 'Por cobrar', exact: true}).getByTestId('filtro-cobranza-chip').count(), 0);
  await captura(page, 'filtro');
  await opcion.click();
  // Con el filtro: G llega (pedida al servidor sin ventana) y P no; el encabezado lo dice.
  const filaG = fila(page, O.g.orden);
  await filaG.waitFor({timeout: 20000});
  assert.deepEqual(await foliosVisibles(page), [O.g.orden]);
  assert.equal(pedidas.length, 1, 'una petición del conjunto sin ventana');
  assert.match(await texto(page.getByTestId('por-decidir-sin-ventana')), /también las canceladas hace más de 60 días/);
  // El disparador del filtro muestra el chip elegido.
  assert.deepEqual(await estiloChip(page.getByRole('combobox', {name: 'Cobranza'}).getByTestId('filtro-cobranza-chip')), PUNTEADO);
  await page.keyboard.press('Escape');

  // AUD-99 en la lista: ámbar, borde punteado e icono de pausa delante, sin el punto; el saldo sigue en ámbar.
  const chipG = filaG.getByTestId('orden-cobranza');
  assert.equal(await texto(chipG), 'Por decidir');
  assert.deepEqual(await estiloChip(chipG), PUNTEADO);
  assert.match(await chipG.getAttribute('class'), /amber/);
  assert.ok((await texto(filaG)).includes(dinero(O.saldoG)), 'su saldo');
  await captura(page, 'lista');

  // Lista de teléfono (ancho de móvil): el mismo chip.
  await page.setViewportSize({width: 390, height: 844});
  const chipM = page.getByTestId('movil-cobranza').first();
  await chipM.waitFor({timeout: 20000});
  assert.deepEqual(await estiloChip(chipM), PUNTEADO);
  await captura(page, 'movil');
  await page.setViewportSize({width: 1500, height: 950});

  // Detalle de G: el mismo chip.
  await fila(page, O.g.orden).click();
  const det = page.getByRole('dialog').filter({hasText: O.g.orden});
  await det.getByText('Progreso productivo').first().waitFor({timeout: 20000});
  const chipDet = det.getByTestId('detalle-cobranza');
  assert.equal(await texto(chipDet), 'Por decidir');
  assert.deepEqual(await estiloChip(chipDet), PUNTEADO);
  assert.ok((await texto(det)).includes(`Por decidir · ${O.g.folio}`));
  await captura(page, 'detalle');
  await page.keyboard.press('Escape');
  await det.waitFor({state: 'detached', timeout: 20000});

  // Quitar el filtro: la lista vuelve a sus 60 días (G fuera, P dentro).
  await cobranza(page, 'Toda cobranza');
  await filaP.waitFor({timeout: 20000});
  // Se espera a que la lista se vuelva a dibujar sin G (antes se leía en cuanto P estaba, y a veces G seguía en pantalla).
  await fila(page, O.g.orden).waitFor({state: 'detached', timeout: 20000});
  assert.deepEqual(await foliosVisibles(page), [O.p.orden]);
  assert.equal(await page.getByTestId('por-decidir-sin-ventana').count(), 0);
  assert.deepEqual(errores, []);
  await context.close();
});
