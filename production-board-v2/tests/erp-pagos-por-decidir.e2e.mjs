// AUD-94, AUD-84 y AUD-83 en el navegador (perfil erp), con las cifras del servidor:
//  · AUD-94: en Finanzas › Pagos › Pagos › Registrar pago, el cargo por decidir sigue en la lista, marcado «por decidir»;
//    «Distribuir automáticamente» no le propone importe (lo propone al siguiente por vencimiento), se le puede aplicar a mano y,
//    tras «se cobra», entra a la propuesta normal por su vencimiento;
//  · AUD-84: con un pago después de la decisión, «Revertir decisión» se ve deshabilitado con «Ya tiene pagos o notas después de la
//    decisión; corrígelos primero», en Aging por vencimiento y en Cuentas por cobrar;
//  · AUD-83: una nota de crédito posterior a la decisión se ve dentro de «cancelada · se cobra» en Finanzas › Rentabilidad por orden
//    (línea del ingreso neto y su lista aparte) y en Inteligencia › Rentabilidad.
// Inicia sesión real en Keycloak. MODIFICA datos: crea órdenes SINTÉTICAS de CLN-008, las aprueba, registra pagos, las cancela,
// decide su saldo y registra notas con los comandos reales (app en proceso sobre la misma base); con SQL de dueño en la base del
// arnés lleva el cargo de la orden por decidir a un vencimiento antiguo (el primero de la lista). Solo corre con el arnés aislado. Uso
// (desde production-board-v2):
//   env ERP_COMPOSE_PROJECT=inovatech-erp-dev ERP_DB_PORT=55442 ERP_OIDC_PORT=58092 node dev/erp/entorno-prueba.mjs --caso <c> \
//     --web 3023 --api 3123 -- node --test --test-concurrency=1 tests/erp-pagos-por-decidir.e2e.mjs
// Con NAVEGADOR=firefox corre en Firefox (el navegador de David); con CARTERA_CAPTURAS=<carpeta> guarda una captura de cada vista.
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {mkdirSync} from 'node:fs';
import {join} from 'node:path';
import {chromium, firefox} from 'playwright';
import {nuevaApp, cliente, sesion, capturarOrden, aprobarOrden, owner, config} from '../apps/api/test-erp/helpers.js';

import {abrirModulo, abrirVistaFinanzas, barraFinanzas, abrirVistaInteligencia, esperarVistaInteligencia} from './_modulos.mjs';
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
const TEXTO_NO_REVERTIBLE = 'Ya tiene pagos o notas después de la decisión; corrígelos primero';
const lab = config.labId;
const tz = config.laboratoryTimezone;
let app, http, browser;
const S = {};
const porDecidir = {}, conPago = {}, conNota = {};
const uno = async (sql, args = []) => (await owner.query(sql, args)).rows[0];
const ok = (r, status = 200) => {assert.equal(r.status, status, JSON.stringify(r.body)); return r.body;};
const hoy = async () => (await uno('SELECT (clock_timestamp() AT TIME ZONE $1)::date::text AS d', [tz])).d;
const cuentaDe = async id => ok(await http.get(S.finanzas, `/api/v1/finanzas/cuentas/${id}`));
const pagar = async (o, monto) => ok(await http.post(S.finanzas, '/api/v1/finanzas/pagos', {
  context_id: ok(await http.get(S.finanzas, '/api/v1/finanzas/contadores')).contextos_pago[0].context_id, customer_id: o.customerId, amount: monto,
  method: 'efectivo', received_on: await hoy(), expected_account_revision: (await cuentaDe(o.customerId)).revision, applications: [{charge_id: o.id, amount: monto}]}), 201);
const decidir = async o => ok(await http.post(S.finanzas, `/api/v1/finanzas/cargos/${o.id}/decision`, {decision: 'se_cobra', reason: 'Recorrido AUD-94/84/83: se cobra · SINTÉTICO',
  expected_account_revision: (await cuentaDe(o.customerId)).revision}), 201);

// Orden de CLN-008 aprobada (sin producción) con un pago de 100 aplicado y cancelada: por decidir. Con `seCobra`, Finanzas decide
// cobrar su saldo (comando real).
async function cancelada(seCobra) {
  const {orderId, customerId} = await capturarOrden(http, S.recepcion, {customerCode: 'CLN-008', patient: 'Paciente AUD-94/84/83 · SINTÉTICO'});
  await aprobarOrden(http, S.coordinador, orderId);
  const cargo = await uno(`SELECT ch.id,ch.folio,ch.amount::text AS importe,oa.folio AS orden FROM charges ch
    JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(ch.laboratory_id,ch.order_id) WHERE ch.laboratory_id=$1 AND ch.order_id=$2 AND ch.kind='orden'`, [lab, orderId]);
  const o = {orderId, customerId, ...cargo};
  await pagar(o, '100.00');
  const d = ok(await http.get(S.admin, `/api/v1/tablero/ordenes/${orderId}`));
  const can = ok(await http.post(S.admin, `/api/v1/tablero/ordenes/${orderId}/cancelacion`, {expected_revision: d.revision, reason: 'Recorrido AUD-94/84/83 · SINTÉTICO'}));
  assert.equal(can.credit_note, null, 'con un pago aplicado decide cobranza');
  o.saldo = (await uno('SELECT ($1::numeric-100)::numeric(14,2)::text AS s', [cargo.importe])).s;
  o.decision = seCobra ? await decidir(o) : null;
  return o;
}

before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  for (const u of ['admin', 'recepcion', 'coordinador', 'finanzas']) S[u] = await sesion(u);
  Object.assign(porDecidir, await cancelada(false));
  // El cargo por decidir pasa a tener el vencimiento más antiguo de la cuenta: sin AUD-94 sería el primero de la propuesta FIFO.
  const c = await owner.connect();
  try {
    await c.query('BEGIN');
    await c.query('SET LOCAL session_replication_role = replica');
    await c.query("UPDATE charges SET issued_on=issued_on-3000,due_date=due_date-3000 WHERE laboratory_id=$1 AND id=$2", [lab, porDecidir.id]);
    await c.query('COMMIT');
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally {c.release();}
  // AUD-84: decidida y con un pago de 50 aplicado después de la decisión.
  Object.assign(conPago, await cancelada(true));
  await pagar(conPago, '50.00');
  // AUD-83: decidida y con una nota de crédito de 20 después de la decisión.
  Object.assign(conNota, await cancelada(true));
  conNota.nota = ok(await http.post(S.finanzas, '/api/v1/finanzas/notas-credito', {charge_id: conNota.id, amount: '20.00', reason: 'Recorrido AUD-83: nota posterior · SINTÉTICO',
    expected_account_revision: (await cuentaDe(conNota.customerId)).revision}), 201);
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
// «Registrar pago» para CLN-008 con un monto: la vista previa de aplicación con sus cargos abiertos.
async function registrarPago(page, monto) {
  await abrirVistaFinanzas(page, 'pagos', 'pagos');
  await page.getByRole('button', {name: 'Registrar pago'}).click();
  await page.getByRole('combobox', {name: 'Cliente del pago'}).click();
  await page.getByRole('option', {name: /CLN-008/}).first().click();
  await page.getByTestId(`fin-aplicacion-${porDecidir.folio}`).waitFor({timeout: 20000});
  await page.fill('#pago-monto', monto);
  await page.getByRole('combobox', {name: 'Método de pago'}).click();
  await page.getByRole('option', {name: 'Efectivo'}).first().click();
}
const aplicarA = (page, folio) => page.locator(`input[aria-label="Aplicar a ${folio}"]`);
// Cargos abiertos de la cuenta, en el orden del servidor (vencimiento), y el primero que la propuesta debe tomar.
async function primeroDeLaPropuesta(page, customerId) {
  const cargos = (await api(page, `/finanzas/cuentas/${customerId}`)).cargos_abiertos;
  return {cargos, primero: cargos.find(x => !x.por_decidir)};
}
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

test('AUD-94: «Distribuir automáticamente» no propone importe al cargo por decidir (marcado en la lista); se le aplica a mano y tras «se cobra» entra a la propuesta', async () => {
  const {context, page, errores} = await login('finanzas');
  await irAFinanzas(page);
  const {cargos, primero} = await primeroDeLaPropuesta(page, porDecidir.customerId);
  assert.equal(cargos[0].id, porDecidir.id, 'el por decidir tiene el vencimiento más antiguo de la cuenta');
  assert.equal(cargos[0].por_decidir, true, 'el servidor lo marca');
  assert.ok(primero, 'la cuenta tiene otro cargo normal');
  const monto = Number(primero.balance) >= 10 ? '10.00' : primero.balance;
  await registrarPago(page, monto);
  const fila = page.getByTestId(`fin-aplicacion-${porDecidir.folio}`);
  assert.ok((await texto(fila)).includes('por decidir'), 'la fila lo marca «por decidir»');
  assert.ok((await texto(page.getByTestId('fin-aplicacion-aviso-por-decidir'))).includes('no propone importes para los cargos por decidir'));
  await page.getByRole('button', {name: /Distribuir automáticamente/}).click();
  await page.waitForFunction(([sel, v]) => document.querySelector(sel)?.value === v, [`input[aria-label="Aplicar a ${primero.folio}"]`, monto], {timeout: 10000});
  assert.equal(await aplicarA(page, porDecidir.folio).inputValue(), '', 'sin importe propuesto para el por decidir');
  assert.equal(await page.getByTestId('fin-aplicado').innerText(), dinero(monto));
  await captura(page, '1-pagos-propuesta-sin-por-decidir');
  // A mano sí: 5.00 al por decidir.
  await aplicarA(page, porDecidir.folio).fill('5.00');
  assert.equal(await page.getByTestId('fin-aplicado').innerText(), dinero(Number(monto) + 5));
  await aplicarA(page, primero.folio).fill('');
  await page.fill('#pago-monto', '5.00');
  await page.getByRole('button', {name: 'Confirmar pago'}).click();
  await page.getByTestId('fin-pago-exito').waitFor({timeout: 15000});
  const apl = await uno(`SELECT sum(a.amount)::text AS s FROM payment_applications a JOIN payments p ON (p.laboratory_id,p.id)=(a.laboratory_id,a.payment_id)
    WHERE a.laboratory_id=$1 AND a.charge_id=$2 AND p.reversed_at IS NULL AND p.amount=5.00`, [lab, porDecidir.id]);
  assert.equal(apl.s, '5.00', 'el pago a mano quedó aplicado al cargo por decidir');
  await page.getByRole('button', {name: 'Listo'}).click();

  // Tras «se cobra» ya no está marcado y la propuesta lo toma primero (su vencimiento es el más antiguo).
  await decidir(porDecidir);
  const despues = await primeroDeLaPropuesta(page, porDecidir.customerId);
  assert.equal(despues.primero.id, porDecidir.id, 'el servidor ya no lo marca: es el primero de la propuesta');
  await registrarPago(page, '10.00');
  assert.ok(!(await texto(page.getByTestId(`fin-aplicacion-${porDecidir.folio}`))).includes('por decidir'), 'sin la marca');
  await page.getByRole('button', {name: /Distribuir automáticamente/}).click();
  await page.waitForFunction((sel) => document.querySelector(sel)?.value === '10.00', `input[aria-label="Aplicar a ${porDecidir.folio}"]`, {timeout: 10000});
  await captura(page, '2-pagos-propuesta-tras-se-cobra');
  assert.deepEqual(errores, []);
  await context.close();
});

test('AUD-84: con un pago después de la decisión, «Revertir decisión» se ve deshabilitado y lo dice (solo en Antigüedad)', async () => {
  const {context, page, errores} = await login('finanzas');
  const a = await api(page, '/finanzas/aging');
  assert.equal(a.se_cobra.items.find(x => x.id === conPago.id)?.revertible, false, 'el servidor: no revertible');
  assert.equal(a.se_cobra.items.find(x => x.id === conNota.id)?.revertible, false);
  await irAFinanzas(page);
  await abrirVistaFinanzas(page, 'aging');
  const linea = page.getByTestId(`fin-se-cobra-${conPago.orden}`);
  await linea.waitFor({timeout: 20000});
  const boton = linea.getByRole('button', {name: `Revertir la decisión de ${conPago.orden}`});
  assert.equal(await boton.isDisabled(), true, 'deshabilitado en Aging');
  assert.ok((await texto(linea)).includes(TEXTO_NO_REVERTIBLE), await texto(linea));
  await captura(page, '3-aging-revertir-deshabilitado');
  const cargo = await cargoEnCuentas(page, conPago.folio, 'Con saldo (abiertos)');
  // RF-50: Cuentas por cobrar ya no ofrece «Revertir»; la regla vive solo en Antigüedad (arriba).
  assert.equal(await cargo.getByRole('button', {name: `Revertir la decisión de ${conPago.orden}`}).count(), 0, 'sin «Revertir» en Cuentas por cobrar');
  await captura(page, '4-cuentas-revertir-deshabilitado');
  // El servidor también lo rechaza (409), sin escribir.
  const r = await page.evaluate(async ({id, rev}) => {
    const s = await (await fetch('/api/v1/session')).json();
    const res = await fetch(`/api/v1/finanzas/decisiones-cobranza/${id}/reversion`, {method: 'POST', headers: {'Content-Type': 'application/json', 'X-CSRF-Token': s.csrf_token,
      'Idempotency-Key': crypto.randomUUID()}, body: JSON.stringify({reason: 'Recorrido AUD-84 · SINTÉTICO', expected_account_revision: rev})});
    return {status: res.status, body: await res.json()};
  }, {id: conPago.decision.decision_id, rev: (await cuentaDe(conPago.customerId)).revision});
  assert.deepEqual([r.status, r.body.code], [409, 'MOVIMIENTOS_POSTERIORES']);
  assert.deepEqual(errores.filter(e => !e.includes('/reversion')), []);
  await context.close();
});

test('AUD-83: la nota de crédito posterior a la decisión se ve dentro de «cancelada · se cobra» (Finanzas › Rentabilidad e Inteligencia)', async () => {
  const {context, page, errores} = await login('finanzas');
  const rent = await api(page, '/finanzas/rentabilidad/ordenes');
  const sc = rent.canceladas_se_cobra;
  assert.ok(sc.notas_credito >= 1, 'el servidor cuenta la nota posterior');
  await irAFinanzas(page);
  await abrirVistaFinanzas(page, 'rentabilidad', 'por-orden');
  const linea = page.getByTestId('rent-se-cobra');
  await linea.waitFor({timeout: 20000});
  const t = await texto(linea);
  assert.ok(t.includes(`${sc.notas_credito} nota(s) de crédito posteriores`) && t.includes(dinero(rent.ajustes.se_cobra.importe)), t);
  const item = page.getByTestId(`rent-se-cobra-${conNota.orden}-nota_credito`);
  await item.waitFor({timeout: 20000});
  const ti = await texto(item);
  assert.ok(ti.includes('nota de crédito posterior a la decisión') && ti.includes(dinero('-20.00')), ti);
  await captura(page, '5-finanzas-rentabilidad-nota-posterior');
  const def = (await api(page, '/inteligencia/resumen')).periodo_default;
  const bi = await api(page, `/inteligencia/rentabilidad?periodo=${def}`);
  await abrirModulo(page, 'Inteligencia de Negocios');
  await abrirVistaInteligencia(page, 'rentabilidad');
  await esperarVistaInteligencia(page, 'rentabilidad');
  const recuadro = page.locator('[data-seccion="canceladas-se-cobra"]');
  await recuadro.waitFor({timeout: 20000});
  const tr = await texto(recuadro);
  assert.ok(tr.includes(`${bi.canceladas_se_cobra.notas_credito} nota(s) de crédito posteriores`) && tr.includes(dinero(bi.canceladas_se_cobra.importe)), tr);
  // El renglón «cancelada · se cobra» por línea dice que también lleva lo acreditado y los pagos revertidos después de la decisión.
  const sede = bi.por_linea.find(f => f.id === 'cancelada_se_cobra');
  assert.ok(Number.isInteger(sede.decisiones) && sede.decisiones > 0, 'por_linea: el renglón «cancelada · se cobra» trae el conteo de movimientos');
  const renglon = page.locator('[data-dimension="cancelada_se_cobra"]').first();
  const tsede = await texto(renglon);
  assert.ok(tsede.includes(`${sede.decisiones} movimiento(s)`) && tsede.includes('lo acreditado después de la decisión, más los pagos revertidos después')
    && tsede.includes(dinero(sede.ingreso)), tsede);
  await recuadro.scrollIntoViewIfNeeded();
  await captura(page, '6-inteligencia-nota-posterior');
  assert.deepEqual(errores, []);
  await context.close();
});
