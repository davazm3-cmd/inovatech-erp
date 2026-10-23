// AUD-73 en el navegador (perfil erp), con las cifras del servidor: Dentistas igual que Finanzas (AUD-68). Lo «por decidir»
// (orden cancelada antes de producción con saldo y sin decisión «se cobra», AUD-59 y AUD-69) sale de los vencidos de Dentistas
// —Resumen, panel lateral, directorio de clínicas, ficha y estado de cuenta— y se muestra aparte. En la vista previa del portal,
// la clínica lo ve dentro de su saldo como «en revisión», sin la alerta «Saldo vencido con el laboratorio»; AUD-89 (David,
// 2026-10-08): con los textos «incluye $Y de saldo en revisión» y, en la orden, «saldo en revisión». Quien no tiene permiso de
// economía no ve ni lo uno ni lo otro. El saldo por doctor está en tests/erp-por-decidir-ordenes.e2e.mjs.
// Inicia sesión real en Keycloak. MODIFICA datos: da de alta una clínica SINTÉTICA con todas las vistas del portal, le crea una
// orden, la aprueba, registra un pago y la cancela con los comandos reales (app en proceso sobre la misma base); su cargo se lleva
// 100 días atrás con SQL de dueño (apps/api/test-erp/vencidos-comun.js). Solo corre con el arnés aislado. Uso (desde
// production-board-v2):
//   env ERP_COMPOSE_PROJECT=labden-erp-dev ERP_DB_PORT=55442 ERP_OIDC_PORT=58092 node dev/erp/entorno-prueba.mjs --caso <c> \
//     --web 3024 --api 3124 -- node --test --test-concurrency=1 tests/erp-vencidos-dentistas.e2e.mjs
// Con NAVEGADOR=firefox corre en Firefox (el navegador de David); con VENCIDOS_CAPTURAS=<carpeta> guarda una captura de cada vista.
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {mkdirSync} from 'node:fs';
import {join} from 'node:path';
import {chromium, firefox} from 'playwright';
import {nuevaApp, cliente, sesion, capturarOrden, aprobarOrden, owner} from '../apps/api/test-erp/helpers.js';
import {clinicaNueva, cargoDe, pagar, cancelar, atrasar} from '../apps/api/test-erp/vencidos-comun.js';

if (!/^302[1-9]$/.test(process.env.ERP_WEB_PORT ?? '')) {
  throw new Error('Esta suite escribe datos: exige ERP_WEB_PORT 3021–3029 (la web del arnés aislado); 3020 es la aplicación de trabajo.');
}
const BASE = `http://127.0.0.1:${process.env.ERP_WEB_PORT}`;
const OIDC_PORT = String(process.env.ERP_OIDC_PORT || 58091);
const MOTOR = process.env.NAVEGADOR === 'firefox' ? firefox : chromium;
const dinero = (v) => Number(v).toLocaleString('es-MX', {style: 'currency', currency: 'MXN', minimumFractionDigits: 2, maximumFractionDigits: 2});
const CAPTURAS = process.env.VENCIDOS_CAPTURAS ?? null;
if (CAPTURAS) mkdirSync(CAPTURAS, {recursive: true});
const captura = async (page, nombre) => {if (CAPTURAS) await page.screenshot({path: join(CAPTURAS, `${nombre}.png`), fullPage: true});};
const VISTAS = ['ordenes', 'estado_cuenta', 'historial', 'tipos_trabajo', 'alertas'];
let app, http, browser, cli;
const S = {};
const pd = {};
const uno = async (sql, args = []) => (await owner.query(sql, args)).rows[0];

before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  for (const u of ['admin', 'recepcion', 'coordinador', 'finanzas']) S[u] = await sesion(u);
  // Clínica nueva (sin cargos ni pagos: ningún otro motivo para «Saldo vencido») con todas las vistas del portal. Orden aprobada
  // (sin producción) con un pago de 100 aplicado; su cargo, de hace 100 días, venció hace 70; cancelada: por decidir.
  cli = await clinicaNueva(http, S.recepcion, {etiqueta: 'AUD-73 recorrido', visibilidad: VISTAS});
  const {orderId} = await capturarOrden(http, S.recepcion, {customerCode: cli.code, patient: 'Paciente AUD-73 · SINTÉTICO'});
  await aprobarOrden(http, S.coordinador, orderId);
  const cargo = await cargoDe(orderId);
  await pagar(http, S.finanzas, cli.id, cargo.id, '100.00');
  await atrasar(cargo.id);
  const can = await cancelar(http, S.admin, orderId, 'Recorrido AUD-73 · SINTÉTICO');
  assert.equal(can.credit_note, null, 'con un pago aplicado decide cobranza');
  Object.assign(pd, cargo, {saldo: (await uno('SELECT ($1::numeric-100)::numeric(14,2)::text AS s', [cargo.importe])).s});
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
  await page.waitForSelector('[data-testid="aviso-entorno"]', {timeout: 20000});
  // Desde aquí, ninguna lectura de la API debe responder con error (antes de iniciar sesión, /session responde 401).
  page.on('response', r => {if (r.url().includes('/api/v1/') && r.status() >= 400) errores.push(`http ${r.status()} ${r.url().replace(BASE, '')}`);});
  return {context, page, errores};
}
const api = (page, url) => page.evaluate(async (u) => (await fetch(`/api/v1${u}`)).json(), url);
const texto = async (locator) => (await locator.innerText()).replace(/\s+/g, ' ');
const pestana = (page, nombre) => page.getByRole('tablist').first().getByRole('tab', {name: new RegExp(`^${nombre}`)}).click();
async function abrirTarjeta(page) {
  await pestana(page, 'Clínicas');
  await page.getByLabel('Buscar clínica').fill(cli.code);
  const tarjeta = page.getByRole('button', {name: `Abrir ficha de ${cli.nombre}`});
  await tarjeta.waitFor({timeout: 20000});
  return tarjeta;
}

test('Dentistas: lo por decidir sale de los vencidos y se muestra aparte; el portal lo muestra «en revisión» dentro del saldo (AUD-73)', async () => {
  const {context, page, errores} = await login('finanzas');
  const res = (await api(page, '/dentistas/resumen')).economia;
  const vpd = res.vencido_por_decidir;
  assert.ok(vpd.cargos >= 1 && Number(vpd.monto) >= Number(pd.saldo), `el servidor da aparte la parte vencida por decidir: ${JSON.stringify(vpd)}`);
  await page.getByRole('button', {name: 'Dentistas'}).first().click();

  // Resumen y panel lateral: el vencido del servidor y, aparte, lo por decidir vencido.
  const tarjeta = page.locator('button', {hasText: 'Saldo por cobrar'}).first();
  await tarjeta.waitFor({timeout: 20000});
  const t = await texto(tarjeta);
  assert.ok(t.includes(`Vencido ${dinero(res.vencido)} · aparte, orden cancelada · por decidir: ${dinero(vpd.monto)} vencido`), t);
  assert.equal(await texto(page.getByTestId('dentistas-summary-por-decidir')), `Aparte, orden cancelada · por decidir: ${dinero(vpd.monto)} vencido`);
  await captura(page, '1-resumen');

  // Directorio: la clínica ya no está «Vencido»; lo por decidir, aparte.
  const fila = (await api(page, `/dentistas/clientes?tipo=todos&q=${encodeURIComponent(cli.code)}`)).items.find(i => i.id === cli.id).economia;
  assert.deepEqual([fila.estado_cobro, fila.vencido, fila.por_decidir], ['pendiente', '0.00', pd.saldo], 'el servidor: pendiente, sin vencido, con lo por decidir');
  const card = await abrirTarjeta(page);
  const c = await texto(card);
  assert.ok(c.includes('Pendiente') && c.includes(`Por decidir ${dinero(pd.saldo)}`) && !c.includes('Vencido'), c);
  await captura(page, '2-directorio');

  // Ficha: sin el aviso «Saldo vencido»; lo por decidir, aparte del vencido.
  await card.click();
  const ficha = page.getByRole('dialog', {name: 'Ficha de clínica'});
  await ficha.getByText('Estado de cuenta (resumen)').waitFor({timeout: 20000});
  const dato = etiqueta => ficha.locator('dt', {hasText: etiqueta}).first().locator('xpath=following-sibling::dd[1]');
  assert.equal((await dato('Orden cancelada · por decidir').innerText()).trim(), `${dinero(pd.saldo)} aparte del vencido`);
  assert.equal((await dato('Vencido').innerText()).trim(), dinero('0'));
  assert.equal(await ficha.getByText('Saldo vencido', {exact: true}).count(), 0, 'sin el aviso de saldo vencido');
  await dato('Orden cancelada · por decidir').scrollIntoViewIfNeeded();
  await captura(page, '3-ficha');

  // Portal: la clínica ve lo por decidir dentro de su saldo como «en revisión», nunca como vencido.
  const portal = await api(page, `/dentistas/clientes/${cli.id}/portal`);
  assert.deepEqual([portal.cuenta.vencido, portal.cuenta.saldo_en_revision], ['0.00', pd.saldo]);
  await ficha.getByRole('button', {name: 'Abrir portal de clínica'}).click();
  const vista = page.getByRole('dialog', {name: 'Vista previa del portal de la clínica'});
  const kpi = vista.getByTestId('portal-kpi-saldo');
  await kpi.waitFor({timeout: 20000});
  assert.ok((await texto(kpi)).includes(`${dinero(portal.cuenta.saldo)} Cargos autorizados por pagar · incluye ${dinero(pd.saldo)} de saldo en revisión`), await texto(kpi));
  assert.ok((await texto(vista.getByTestId('portal-saldo'))).includes(`Incluye ${dinero(pd.saldo)} de saldo en revisión`));
  await captura(page, '4-portal-dashboard');
  await vista.getByRole('tab', {name: /Estado de cuenta/}).click();
  assert.ok((await texto(vista.getByTestId('portal-cuenta-saldo'))).includes(`${dinero(portal.cuenta.saldo)} Incluye ${dinero(pd.saldo)} de saldo en revisión`));
  assert.ok((await texto(vista.getByTestId('portal-cuenta-vencido'))).includes(dinero('0')), 'el vencido no lo cuenta');
  assert.ok((await texto(vista)).includes('Saldo en revisión: saldo de una orden cancelada que el laboratorio está revisando; no cuenta como vencido.'));
  await captura(page, '5-portal-estado-cuenta');
  await vista.getByRole('tab', {name: /Alertas/}).click();
  const alerta = vista.getByTestId('portal-alerta-saldo');
  await alerta.waitFor({timeout: 20000});
  assert.ok((await texto(alerta)).includes(`Saldo pendiente con el laboratorio Cargos autorizados por pagar · ${dinero(portal.cuenta.saldo)} (incluye ${dinero(pd.saldo)} de saldo en revisión)`),
    await texto(alerta));
  assert.equal(await vista.getByTestId('portal-alerta-vencido').count(), 0, 'sin «Saldo vencido con el laboratorio»');
  await captura(page, '6-portal-alertas');
  // CA-002 (6251f9d): la cancelada sale de las listas del portal; su saldo sigue «en revisión» en la cuenta.
  await vista.getByRole('tab', {name: /Historial/}).click();
  await vista.getByLabel('Buscar en el historial').waitFor({timeout: 20000});
  assert.equal(await vista.getByTestId(`portal-orden-${pd.orden}`).count(), 0, 'la cancelada no se lista en el Historial');
  await captura(page, '7-portal-historial');
  await vista.getByRole('button', {name: 'Cerrar portal'}).click();

  // Estado de cuenta de Dentistas: el vencido del laboratorio con lo por decidir aparte; la clínica y su cargo, por decidir.
  const ec = await api(page, '/dentistas/estado-cuenta');
  assert.deepEqual(ec.kpis.vencido_por_decidir, vpd, 'las mismas cifras que el Resumen');
  await pestana(page, 'Estado de cuenta');
  const kv = page.getByTestId('dentistas-cuenta-vencido');
  await kv.waitFor({timeout: 20000});
  assert.ok((await texto(kv)).includes(`${dinero(ec.kpis.vencido)} Saldo vencido ${ec.kpis.clientes_con_vencido} cliente(s) con vencido · aparte, orden cancelada · por decidir: ${dinero(vpd.monto)} vencido`),
    await texto(kv));
  const filaCuenta = page.getByTestId(`dentistas-cuenta-${cli.id}`);
  const fc = await texto(filaCuenta);
  assert.ok(fc.includes(`por decidir ${dinero(pd.saldo)}`) && fc.includes('Pendiente'), fc);
  await filaCuenta.click();
  const detalle = page.getByRole('dialog', {name: 'Estado de cuenta del cliente'});
  const dv = detalle.getByTestId('dentistas-cuenta-detalle-vencido');
  await dv.waitFor({timeout: 20000});
  assert.ok((await texto(dv)).startsWith(`Vencido ${dinero('0')} · orden cancelada · por decidir ${dinero(pd.saldo)} (aparte)`), await texto(dv));
  const cg = await texto(detalle.getByTestId(`dentistas-cargo-${pd.folio}`));
  assert.ok(cg.includes('orden cancelada · por decidir, aparte del vencido') && cg.includes(`Por decidir ${dinero(pd.saldo)}`), cg);
  await captura(page, '8-estado-cuenta');
  assert.deepEqual(errores, []);
  await context.close();
});

test('Sin permiso de economía: ni lo por decidir ni lo «en revisión» aparecen en Dentistas ni en el portal (AUD-73)', async () => {
  const {context, page, errores} = await login('recepcion');
  const portal = await api(page, `/dentistas/clientes/${cli.id}/portal`);
  assert.deepEqual([portal.cuenta_visible, portal.cuenta], [false, null], 'el servidor no manda la cuenta');
  await page.getByRole('button', {name: 'Dentistas'}).first().click();
  const card = await abrirTarjeta(page);
  const c = await texto(card);
  assert.ok(c.includes('Restringido') && !c.includes('Por decidir'), c);
  await card.getByRole('button', {name: 'Abrir portal'}).click();
  const vista = page.getByRole('dialog', {name: 'Vista previa del portal de la clínica'});
  const kpi = vista.getByTestId('portal-kpi-saldo');
  await kpi.waitFor({timeout: 20000});
  assert.ok((await texto(kpi)).includes('No visible') && !(await texto(kpi)).includes('en revisión'), await texto(kpi));
  await vista.getByRole('tab', {name: /Historial/}).click();
  await vista.getByLabel('Buscar en el historial').waitFor({timeout: 20000});
  assert.equal(await vista.getByTestId(`portal-orden-${pd.orden}`).count(), 0, 'la cancelada no se lista (CA-002)');
  assert.equal(await vista.getByText(/en revisión/).count(), 0);
  await vista.getByRole('tab', {name: /Estado de cuenta/}).click();
  await vista.getByText('Sin permiso para esta vista').waitFor({timeout: 20000});
  assert.equal(await vista.getByText(/en revisión/).count(), 0);
  await captura(page, '9-portal-sin-economia');
  assert.deepEqual(errores, []);
  await context.close();
});
