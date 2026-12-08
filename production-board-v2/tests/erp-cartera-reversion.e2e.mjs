// AUD-71, AUD-74 y AUD-81 en el navegador (perfil erp), con las cifras del servidor:
//  · AUD-74: quien gestiona la cobranza sin el permiso de facturar ve «Se acredita» deshabilitada, con la explicación, en el diálogo
//    de la decisión (Finanzas › Aging por vencimiento y Cuentas por cobrar); «Se cobra» sigue disponible;
//  · AUD-81: «Revertir decisión», con motivo obligatorio, desde la línea de la orden decidida «se cobra» (Aging y Cuentas por
//    cobrar): el saldo vuelve a «por decidir» y la línea lo dice;
//  · AUD-71: Inteligencia › Rentabilidad muestra aparte lo decidido «se cobra» («cancelada · se cobra (decisión de cobranza)»), en
//    su recuadro y en su propio renglón por sede.
// Inicia sesión real en Keycloak. MODIFICA datos: crea órdenes SINTÉTICAS de CLN-008, las aprueba, registra pagos, las cancela y
// decide su saldo con los comandos reales (app en proceso sobre la misma base); a la cuenta de Técnico le asigna, con SQL de dueño
// en la base del arnés, un rol de prueba con el permiso de cobranza (sin facturar). Solo corre con el arnés aislado. Uso (desde
// production-board-v2):
//   env ERP_COMPOSE_PROJECT=inovatech-erp-dev ERP_DB_PORT=55442 ERP_OIDC_PORT=58092 node dev/erp/entorno-prueba.mjs --caso <c> \
//     --web 3023 --api 3123 -- node --test --test-concurrency=1 tests/erp-cartera-reversion.e2e.mjs
// Con NAVEGADOR=firefox corre en Firefox (el navegador de David); con CARTERA_CAPTURAS=<carpeta> guarda una captura de cada vista.
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {mkdirSync} from 'node:fs';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {chromium, firefox} from 'playwright';
import {nuevaApp, cliente, sesion, capturarOrden, aprobarOrden, owner, config, USERS} from '../apps/api/test-erp/helpers.js';

import {abrirModulo, abrirVistaFinanzas, barraFinanzas, esperarVistaFinanzas, abrirVistaInteligencia, esperarVistaInteligencia} from './_modulos.mjs';
// B1 (David, 2026-12-05): las fechas se ven con el formato único del ERP.
import {fecha} from '../apps/web/src/lib/fechas.js';
if (!/^302[1-9]$/.test(process.env.ERP_WEB_PORT ?? '')) {
  throw new Error('Esta suite escribe datos: exige ERP_WEB_PORT 3021–3029 (la web del arnés aislado); 3020 es la aplicación de trabajo.');
}
const BASE = `http://127.0.0.1:${process.env.ERP_WEB_PORT}`;
const OIDC_PORT = String(process.env.ERP_OIDC_PORT || 58091);
const MOTOR = process.env.NAVEGADOR === 'firefox' ? firefox : chromium;
const dinero = (v) => Number(v).toLocaleString('es-MX', {style: 'currency', currency: 'MXN', minimumFractionDigits: 2, maximumFractionDigits: 2});
const CAPTURAS = process.env.CARTERA_CAPTURAS ?? null;
if (CAPTURAS) mkdirSync(CAPTURAS, {recursive: true});
const captura = async (page, nombre) => {if (CAPTURAS) await page.screenshot({path: join(CAPTURAS, `${nombre}.png`), fullPage: true});};
const lab = config.labId;
const tz = config.laboratoryTimezone;
let app, http, browser;
const S = {};
const enAging = {}, enCuentas = {}, porDecidir = {};
const uno = async (sql, args = []) => (await owner.query(sql, args)).rows[0];
const ok = (r, status = 200) => {assert.equal(r.status, status, JSON.stringify(r.body)); return r.body;};
const hoy = async () => (await uno('SELECT (clock_timestamp() AT TIME ZONE $1)::date::text AS d', [tz])).d;
const cuentaDe = async id => ok(await http.get(S.finanzas, `/api/v1/finanzas/cuentas/${id}`));

// Orden de CLN-008 aprobada (sin producción) con un pago de 100 aplicado y cancelada: por decidir. Con `seCobra`, Finanzas decide
// cobrar su saldo (comando real).
async function cancelada(seCobra) {
  const {orderId, customerId} = await capturarOrden(http, S.recepcion, {customerCode: 'CLN-008', patient: 'Paciente AUD-71/74/81 · SINTÉTICO'});
  await aprobarOrden(http, S.coordinador, orderId);
  const cargo = await uno(`SELECT ch.id,ch.folio,ch.amount::text AS importe,oa.folio AS orden FROM charges ch
    JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(ch.laboratory_id,ch.order_id) WHERE ch.laboratory_id=$1 AND ch.order_id=$2 AND ch.kind='orden'`, [lab, orderId]);
  const ctx = ok(await http.get(S.finanzas, '/api/v1/finanzas/contadores')).contextos_pago[0].context_id;
  ok(await http.post(S.finanzas, '/api/v1/finanzas/pagos', {context_id: ctx, customer_id: customerId, amount: '100.00', method: 'efectivo', received_on: await hoy(),
    expected_account_revision: (await cuentaDe(customerId)).revision, applications: [{charge_id: cargo.id, amount: '100.00'}]}), 201);
  const d = ok(await http.get(S.admin, `/api/v1/tablero/ordenes/${orderId}`));
  const can = ok(await http.post(S.admin, `/api/v1/tablero/ordenes/${orderId}/cancelacion`, {expected_revision: d.revision, reason: 'Recorrido AUD-81 · SINTÉTICO'}));
  assert.equal(can.credit_note, null, 'con un pago aplicado decide cobranza');
  const saldo = (await uno('SELECT ($1::numeric-100)::numeric(14,2)::text AS s', [cargo.importe])).s;
  let decision = null;
  if (seCobra) {
    decision = ok(await http.post(S.finanzas, `/api/v1/finanzas/cargos/${cargo.id}/decision`, {decision: 'se_cobra', reason: 'Recorrido AUD-81: se cobra · SINTÉTICO',
      expected_account_revision: (await cuentaDe(customerId)).revision}), 201);
  }
  return {orderId, customerId, ...cargo, saldo, decision};
}

before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  for (const u of ['admin', 'recepcion', 'coordinador', 'finanzas']) S[u] = await sesion(u);
  Object.assign(enAging, await cancelada(true));
  Object.assign(enCuentas, await cancelada(true));
  Object.assign(porDecidir, await cancelada(false));
  // AUD-74: una cuenta sin permisos de Finanzas (Técnico) recibe un rol de prueba que lee Finanzas y tiene cobranza sin facturar, como lo
  // asignaría el administrador. Desde la respuesta 42 (2026-10-22) Dirección trae todos los permisos de Administración (también facturar).
  const rol = randomUUID();
  await owner.query('INSERT INTO roles(laboratory_id,id,label) VALUES($1,$2,$3)', [lab, rol, `Cobranza sin facturar ${rol.slice(0, 6)} · SINTÉTICO`]);
  for (const p of ['finanzas.leer', 'finanzas.cobranza']) {
    await owner.query("INSERT INTO role_permissions(id,laboratory_id,role_id,permission,scope,dentist_id) VALUES($1,$2,$3,$4,'laboratorio',NULL)", [randomUUID(), lab, rol, p]);
  }
  await owner.query('INSERT INTO user_roles(laboratory_id,user_id,role_id) VALUES($1,$2,$3)', [lab, USERS.tecnico, rol]);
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
  page.on('response', r => {if (r.url().includes('/api/v1/') && r.status() >= 400) errores.push(`http ${r.status()} ${r.url().replace(BASE, '')}`);});
  return {context, page, errores};
}
const api = (page, url) => page.evaluate(async (u) => (await fetch(`/api/v1${u}`)).json(), url);
const texto = async (locator) => (await locator.innerText()).replace(/\s+/g, ' ');
async function irAFinanzas(page) {
  await abrirModulo(page, 'Finanzas');
  await barraFinanzas(page).waitFor({timeout: 15000});
}
// Cuentas por cobrar con el filtro de estado, buscando el folio del cargo, y el cargo de CLN-008 a la vista (cliente → dentista →
// cargo).
async function cargoEnCuentas(page, folio, estado) {
  await abrirVistaFinanzas(page, 'cxc', 'por-cliente');
  await page.getByLabel('Estado del cargo').click();
  await page.getByRole('option', {name: estado, exact: true}).click();
  await page.getByLabel('Buscar en cuentas por cobrar').fill(folio);
  await page.waitForResponse(r => r.url().includes('/api/v1/finanzas/cargos') && r.url().includes(encodeURIComponent(folio)), {timeout: 20000});
  const fila = page.getByTestId('fin-cuenta-CLN-008');
  await fila.waitFor({timeout: 20000});
  await fila.locator('button[aria-expanded]').first().click();
  await page.locator('[data-testid="fin-cuenta-CLN-008"] ~ div button[aria-expanded="false"]').first().click();
  const cargo = page.getByTestId(`fin-cargo-${folio}`);
  await cargo.waitFor({timeout: 20000});
  return cargo;
}

test('AUD-74: cobranza sin facturar ve «Se acredita» deshabilitada, con la explicación; «Se cobra» sigue disponible (Aging y Cuentas por cobrar)', async () => {
  const {context, page, errores} = await login('tecnico');
  const a = await api(page, '/finanzas/aging');
  assert.deepEqual([a.puede_decidir, a.puede_acreditar], [true, false], 'el servidor: decide, no acredita');
  await irAFinanzas(page);
  await abrirVistaFinanzas(page, 'aging');
  const linea = page.getByTestId(`fin-por-decidir-${porDecidir.orden}`);
  await linea.waitFor({timeout: 20000});
  await linea.getByRole('button', {name: `Decidir el saldo de ${porDecidir.orden}`}).click();
  let dialogo = page.getByTestId('fin-decision-por-decidir');
  await dialogo.waitFor({timeout: 20000});
  await dialogo.getByTestId('fin-decision-saldo').filter({hasText: dinero(porDecidir.saldo)}).waitFor({timeout: 20000});
  assert.equal(await dialogo.getByRole('radio', {name: /^Se acredita/}).isDisabled(), true, '«Se acredita» deshabilitada');
  assert.equal(await dialogo.getByRole('radio', {name: /^Se cobra/}).isDisabled(), false, '«Se cobra» disponible');
  const t = await texto(dialogo);
  assert.ok(t.includes('No disponible para tu sesión: «se acredita» emite una nota de crédito y pide también el permiso de facturar'), t);
  await captura(page, '1-aging-se-acredita-deshabilitada');
  await dialogo.getByRole('button', {name: 'Cancelar'}).click();
  await dialogo.waitFor({state: 'detached', timeout: 20000});
  // Cuentas por cobrar ya no decide (RF-50): el cargo por decidir solo lleva a Antigüedad, donde vive el diálogo.
  const cargo = await cargoEnCuentas(page, porDecidir.folio, 'Orden cancelada · por decidir');
  assert.equal(await cargo.getByRole('button', {name: `Decidir el saldo de ${porDecidir.orden}`}).count(), 0, 'Cuentas por cobrar ya no ofrece «Decidir»');
  await cargo.getByRole('button', {name: 'Ver en Antigüedad'}).click();
  await esperarVistaFinanzas(page, 'aging');
  assert.deepEqual(errores, []);
  await context.close();
});

test('AUD-81: «Revertir decisión» desde la línea de la orden decidida en Aging, con motivo obligatorio: vuelve a «por decidir»', async () => {
  const {context, page, errores} = await login('finanzas');
  await irAFinanzas(page);
  await abrirVistaFinanzas(page, 'aging');
  const linea = page.getByTestId(`fin-se-cobra-${enAging.orden}`);
  await linea.waitFor({timeout: 20000});
  const t = await texto(linea);
  assert.ok(t.includes(`cobranza decidió cobrarla el ${fecha(await hoy())} por ${dinero(enAging.saldo)}`) && t.includes(dinero(enAging.saldo)), t);
  await captura(page, '2-aging-se-cobra');
  await linea.getByRole('button', {name: `Revertir la decisión de ${enAging.orden}`}).click();
  const dialogo = page.getByTestId('fin-revertir-decision');
  await dialogo.waitFor({timeout: 20000});
  assert.ok((await texto(dialogo.getByTestId('fin-revertir-importe'))).includes(dinero(enAging.saldo)), 'lo decidido');
  // El saldo vigente sale de la cuenta leída del servidor: antes de leerla muestra «…», no el saldo de la línea.
  await dialogo.getByTestId('fin-revertir-saldo').filter({hasText: dinero(enAging.saldo)}).waitFor({timeout: 20000});
  const revertir = dialogo.getByRole('button', {name: 'Revertir decisión'});
  assert.equal(await revertir.isDisabled(), true, 'sin motivo no se revierte');
  await dialogo.getByLabel('Motivo').fill('Recorrido AUD-81: se decidió cobrar por error · SINTÉTICO');
  await captura(page, '3-dialogo-revertir');
  await revertir.click();
  await page.getByText(`${enAging.folio}: decisión «se cobra» revertida; su saldo (${dinero(enAging.saldo)}) vuelve a por decidir y la venta de ${dinero(enAging.saldo)} deja de contar desde hoy`)
    .waitFor({timeout: 20000});
  await linea.waitFor({state: 'detached', timeout: 20000});
  const pd = page.getByTestId(`fin-por-decidir-${enAging.orden}`);
  await pd.waitFor({timeout: 20000});
  assert.ok((await texto(pd)).includes(`«se cobra» revertida el ${fecha(await hoy())}`), 'otra vez por decidir, y lo dice');
  const rv = await uno(`SELECT r.reason,r.reversed_by FROM collection_decision_reversals r WHERE r.laboratory_id=$1 AND r.decision_id=$2`, [lab, enAging.decision.decision_id]);
  assert.deepEqual(rv, {reason: 'Recorrido AUD-81: se decidió cobrar por error · SINTÉTICO', reversed_by: USERS.finanzas});
  await captura(page, '4-aging-revertida');
  assert.deepEqual(errores, []);
  await context.close();
});

test('AUD-81: en Cuentas por cobrar el cargo decidido lo dice; «Revertir decisión» solo se ofrece en Antigüedad', async () => {
  const {context, page, errores} = await login('finanzas');
  await irAFinanzas(page);
  let cargo = await cargoEnCuentas(page, enCuentas.folio, 'Con saldo (abiertos)');
  assert.ok((await texto(cargo)).includes(`Cancelada · se cobra (decisión de cobranza) · decidido el ${fecha(await hoy())}`), await texto(cargo));
  assert.equal(await cargo.getByRole('button', {name: `Revertir la decisión de ${enCuentas.orden}`}).count(), 0, 'Cuentas por cobrar ya no ofrece «Revertir»');
  await abrirVistaFinanzas(page, 'aging');
  const lineaAging = page.getByTestId(`fin-se-cobra-${enCuentas.orden}`);
  await lineaAging.waitFor({timeout: 20000});
  await lineaAging.getByRole('button', {name: `Revertir la decisión de ${enCuentas.orden}`}).click();
  const dialogo = page.getByTestId('fin-revertir-decision');
  await dialogo.waitFor({timeout: 20000});
  await dialogo.getByLabel('Motivo').fill('Recorrido AUD-81: la decisión era «se acredita» · SINTÉTICO');
  await dialogo.getByRole('button', {name: 'Revertir decisión'}).click();
  await dialogo.waitFor({state: 'detached', timeout: 20000});
  cargo = await cargoEnCuentas(page, enCuentas.folio, 'Con saldo (abiertos)');
  await cargo.filter({hasText: 'Orden cancelada · por decidir'}).waitFor({timeout: 20000});
  const t = await texto(cargo);
  assert.ok(t.includes(`«se cobra» revertida el ${fecha(await hoy())}`) && !t.includes('decidido el'), t);
  assert.equal(await cargo.getByRole('button', {name: 'Ver en Antigüedad'}).count(), 1, 'cobranza decide otra vez, desde Antigüedad');
  await abrirVistaFinanzas(page, 'aging');
  const decidirOtraVez = page.getByTestId(`fin-por-decidir-${enCuentas.orden}`).getByRole('button', {name: `Decidir el saldo de ${enCuentas.orden}`});
  await decidirOtraVez.waitFor({timeout: 20000});
  assert.equal(await decidirOtraVez.count(), 1, 'cobranza decide otra vez');
  await captura(page, '5-cuentas-revertida');
  assert.deepEqual(errores, []);
  await context.close();
});

test('AUD-71: Inteligencia › Rentabilidad muestra aparte lo decidido «se cobra», con las cifras del servidor', async () => {
  ok(await http.post(S.finanzas, `/api/v1/finanzas/cargos/${porDecidir.id}/decision`, {decision: 'se_cobra', reason: 'Recorrido AUD-71: se cobra · SINTÉTICO',
    expected_account_revision: (await cuentaDe(porDecidir.customerId)).revision}), 201);
  const {context, page, errores} = await login('finanzas');
  const def = (await api(page, '/inteligencia/resumen')).periodo_default;
  const bi = await api(page, `/inteligencia/rentabilidad?periodo=${def}`);
  const sc = bi.canceladas_se_cobra;
  assert.deepEqual([sc.decisiones >= 3, sc.reversiones >= 2], [true, true], 'las decisiones y reversiones del recorrido');
  await abrirModulo(page, 'Inteligencia de Negocios');
  await abrirVistaInteligencia(page, 'rentabilidad');
  await esperarVistaInteligencia(page, 'rentabilidad');
  const recuadro = page.locator('[data-seccion="canceladas-se-cobra"]');
  await recuadro.waitFor({timeout: 20000});
  const t = await texto(recuadro);
  assert.ok(t.includes(`Cancelada · se cobra (decisión de cobranza) en el periodo: ${dinero(sc.importe)} · ${sc.decisiones} decisión(es) · ${sc.reversiones} reversión(es)`), t);
  const sede = bi.por_linea.find(f => f.id === 'cancelada_se_cobra');
  assert.ok(sede, 'por línea, en su propio renglón');
  assert.equal(await page.getByText('Ingreso cargado por sede').count(), 0, 'sedes apagadas: no hay desglose por sede');
  assert.equal(await page.getByText('va en su propio renglón').count(), 0, 'B5: sin nota explicativa en los títulos de ingreso');
  const renglon = page.locator('[data-dimension="cancelada_se_cobra"]').first();
  assert.ok((await texto(renglon)).includes(dinero(sede.ingreso)) && (await texto(renglon)).includes('Aparte de las ventas normales'), await texto(renglon));
  const k = bi.kpis.find(x => x.id === 'rentabilidad.ingreso_cargado');
  assert.match(k.cobertura, /cancelada · se cobra \(decisión de cobranza\)/);
  await recuadro.scrollIntoViewIfNeeded();
  await captura(page, '6-inteligencia-se-cobra');
  // Finanzas › Rentabilidad por orden: la línea del ingreso neto y el recuadro aparte; las líneas suman el ingreso neto.
  const rent = await api(page, '/finanzas/rentabilidad/ordenes');
  await abrirModulo(page, 'Finanzas');
  await abrirVistaFinanzas(page, 'rentabilidad', 'por-orden');
  const linea = page.getByTestId('rent-se-cobra');
  await linea.waitFor({timeout: 20000});
  assert.ok((await texto(linea)).includes(dinero(rent.ajustes.se_cobra.importe)), await texto(linea));
  const neto = await uno('SELECT ($1::numeric+$2::numeric+$3::numeric+$4::numeric)::numeric(14,2)::text AS s',
    [rent.totales.ingreso, rent.ajustes.notas_ordenes_anteriores.importe, rent.ajustes.notas_cargo.importe, rent.ajustes.se_cobra.importe]);
  assert.equal(neto.s, rent.ingreso_neto, 'órdenes + ajustes = ingreso neto');
  assert.ok((await texto(page.getByTestId('rent-canceladas-se-cobra'))).includes(dinero(rent.canceladas_se_cobra.importe)));
  await captura(page, '7-finanzas-rentabilidad-se-cobra');
  assert.deepEqual(errores, []);
  await context.close();
});
