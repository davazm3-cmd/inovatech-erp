// AUD-87, AUD-88 y AUD-89 en el navegador (perfil erp), con las cifras del servidor. Lo «por decidir» (orden cancelada antes de
// producción con saldo y sin decisión «se cobra», AUD-59 y AUD-69):
//  · AUD-87: en Órdenes tiene su propio estado administrativo, «Por decidir» (ámbar, no rojo), con su propio filtro de cobranza;
//    no entra en el filtro «Vencido» ni en el contador de vencidas del panel lateral; el detalle lo dice. Sin economía, nada.
//  · AUD-88: en la revisión de otra orden del cliente, quien ve importes lee «· saldo por decidir $Y (orden cancelada; no
//    bloquea)» en el recuadro del cliente; sin importes, nada.
//  · AUD-89: en la vista previa del portal, «incluye $Y de saldo en revisión», también en el saldo del doctor que lo incluye
//    (pestaña «Por doctor»); el estado de orden «En revisión» no cambia.
// Inicia sesión real en Keycloak. MODIFICA datos: da de alta una clínica SINTÉTICA y un doctor, le crea órdenes, las aprueba,
// registra un pago y cancela una con los comandos reales (app en proceso sobre la misma base); los cargos que deben vencer se
// llevan 100 días atrás con SQL de dueño (apps/api/test-erp/vencidos-comun.js). Solo corre con el arnés aislado. Uso (desde
// production-board-v2):
//   env ERP_COMPOSE_PROJECT=labden-erp-dev ERP_DB_PORT=55442 ERP_OIDC_PORT=58092 node dev/erp/entorno-prueba.mjs --caso <c> \
//     --web 3024 --api 3124 -- node --test --test-concurrency=1 tests/erp-por-decidir-ordenes.e2e.mjs
// Con NAVEGADOR=firefox corre en Firefox (el navegador de David).
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {chromium, firefox} from 'playwright';
import {nuevaApp, cliente, sesion, capturarOrden, aprobarOrden, owner, config} from '../apps/api/test-erp/helpers.js';
import {clinicaNueva, cargoDe, pagar, cancelar, atrasar} from '../apps/api/test-erp/vencidos-comun.js';

if (!/^302[1-9]$/.test(process.env.ERP_WEB_PORT ?? '')) {
  throw new Error('Esta suite escribe datos: exige ERP_WEB_PORT 3021–3029 (la web del arnés aislado); 3020 es la aplicación de trabajo.');
}
const BASE = `http://127.0.0.1:${process.env.ERP_WEB_PORT}`;
const OIDC_PORT = String(process.env.ERP_OIDC_PORT || 58091);
const MOTOR = process.env.NAVEGADOR === 'firefox' ? firefox : chromium;
const dinero = (v) => Number(v).toLocaleString('es-MX', {style: 'currency', currency: 'MXN', minimumFractionDigits: 2, maximumFractionDigits: 2});
const VISTAS = ['ordenes', 'estado_cuenta', 'historial', 'tipos_trabajo', 'alertas'];
let app, http, browser, cli;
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
  await page.getByPlaceholder('Buscar orden, paciente o dentista…').fill(q);
}
// Filtro de cobranza (popover «Filtros adicionales»): elige la opción y cierra el popover.
async function cobranza(page, opcion) {
  await page.getByRole('button', {name: 'Filtros adicionales'}).click();
  await page.getByRole('combobox', {name: 'Cobranza'}).click();
  await page.getByRole('option', {name: opcion, exact: true}).click();
  await page.keyboard.press('Escape');
}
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
  assert.doesNotMatch(await filaA.innerHTML(), /text-red-600|bg-red-50/, 'nada en rojo');
  assert.ok((await texto(filaA)).includes(dinero(O.saldoA)), 'el saldo sigue');
  assert.equal(await texto(fila(page, O.v.orden).getByTestId('orden-cobranza')), 'Vencido', 'control: V sigue vencida');
  assert.equal(await texto(page.getByTestId('ordenes-summary-vencidas')), vencidas === 1 ? '1 orden vencida' : `${vencidas} órdenes vencidas`,
    'el contador del panel cuenta las vencidas del servidor, sin la por decidir');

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
  assert.doesNotMatch(await det.locator('dl').last().innerHTML(), /text-red-600/);
  // La revisión se abre desde una página nueva (sin el panel del detalle anterior).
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

test('Portal: «incluye $Y de saldo en revisión», también en el saldo del doctor que lo incluye; el estado «En revisión» de las órdenes no cambia (AUD-89)', async () => {
  const {context, page, errores} = await login('finanzas');
  const portal = await api(page, `/dentistas/clientes/${cli.id}/portal`);
  assert.deepEqual(portal.saldos_en_revision_por_doctor, {[O.docX]: O.saldoA}, 'el servidor da la parte en revisión solo del doctor X');
  await page.getByRole('button', {name: 'Dentistas'}).first().click();
  await page.getByRole('tablist').first().getByRole('tab', {name: /^Clínicas/}).click();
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

  // Por doctor: el saldo de X lo incluye y lo dice; el de Y (con saldo vencido normal) no.
  await vista.getByRole('tab', {name: /Por doctor/}).click();
  const x = vista.getByTestId(`portal-doctor-${O.docX}`);
  await x.waitFor({timeout: 20000});
  assert.ok((await texto(x)).includes(dinero(portal.saldos_por_doctor[O.docX])), await texto(x));
  assert.equal(await texto(vista.getByTestId(`portal-doctor-revision-${O.docX}`)), `incluye ${dinero(O.saldoA)} de saldo en revisión`);
  const y = vista.getByTestId(`portal-doctor-${O.docY}`);
  assert.ok((await texto(y)).includes(dinero(portal.saldos_por_doctor[O.docY])), await texto(y));
  assert.equal(await vista.getByTestId(`portal-doctor-revision-${O.docY}`).count(), 0, 'Y no tiene saldo en revisión');
  // La orden C sigue «En revisión» (estado de orden, sin cambio); A dice «saldo en revisión».
  const filaC = vista.getByTestId(`portal-orden-${O.c.folio}`);
  assert.ok((await texto(filaC)).includes('En revisión') && !(await texto(filaC)).includes('saldo en revisión'), await texto(filaC));
  const filaA = vista.getByTestId(`portal-orden-${O.a.orden}`);
  assert.ok((await texto(filaA)).includes(`${dinero(O.saldoA)} saldo en revisión`), await texto(filaA));
  assert.deepEqual(errores, []);
  await context.close();
});

test('Portal sin permiso de economía: ni saldos por doctor ni lo «en revisión» (AUD-89)', async () => {
  const {context, page, errores} = await login('recepcion');
  const portal = await api(page, `/dentistas/clientes/${cli.id}/portal`);
  assert.deepEqual([portal.saldos_por_doctor, portal.saldos_en_revision_por_doctor], [null, null]);
  await page.getByRole('button', {name: 'Dentistas'}).first().click();
  await page.getByRole('tablist').first().getByRole('tab', {name: /^Clínicas/}).click();
  await page.getByLabel('Buscar clínica').fill(cli.code);
  const card = page.getByRole('button', {name: `Abrir ficha de ${cli.nombre}`});
  await card.waitFor({timeout: 20000});
  await card.getByRole('button', {name: 'Abrir portal'}).click();
  const vista = page.getByRole('dialog', {name: 'Vista previa del portal de la clínica'});
  await vista.getByTestId('portal-kpi-saldo').waitFor({timeout: 20000});
  await vista.getByRole('tab', {name: /Por doctor/}).click();
  const x = vista.getByTestId(`portal-doctor-${O.docX}`);
  await x.waitFor({timeout: 20000});
  assert.ok((await texto(x)).includes('No visible'), await texto(x));
  assert.equal(await vista.getByText(/saldo en revisión/).count(), 0);
  assert.deepEqual(errores, []);
  await context.close();
});
