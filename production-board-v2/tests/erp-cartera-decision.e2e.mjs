// AUD-68 y AUD-69 en el navegador (perfil erp), con las cifras del servidor:
//  · AUD-68: lo «por decidir» (orden cancelada antes de producción con saldo, AUD-59) sale de los vencidos de Finanzas (Resumen,
//    panel lateral, insignia de Aging, Cuentas por cobrar) y de Inteligencia («Saldo vencido»), y se muestra aparte;
//  · AUD-69: cobranza decide desde Finanzas › Aging por vencimiento, con su diálogo y motivo obligatorio: «se cobra» devuelve el
//    saldo a su tramo; «se acredita» emite la nota de crédito por el saldo. Quien no gestiona la cobranza no ve la acción.
// Inicia sesión real en Keycloak. MODIFICA datos: crea órdenes SINTÉTICAS de CLN-008, las aprueba, registra pagos y las cancela con
// los comandos reales (app en proceso sobre la misma base); el cargo de una se lleva 100 días atrás con SQL de dueño. Solo corre con
// el arnés aislado. Uso (desde production-board-v2):
//   env ERP_COMPOSE_PROJECT=inovatech-erp-dev ERP_DB_PORT=55442 ERP_OIDC_PORT=58092 node dev/erp/entorno-prueba.mjs --caso <c> \
//     --web 3026 --api 3126 -- node --test --test-concurrency=1 tests/erp-cartera-decision.e2e.mjs
// Con NAVEGADOR=firefox corre en Firefox (el navegador de David); con CARTERA_CAPTURAS=<carpeta> guarda una captura de cada vista.
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {mkdirSync} from 'node:fs';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {chromium, firefox} from 'playwright';
import {nuevaApp, cliente, sesion, capturarOrden, aprobarOrden, owner, config, USERS} from '../apps/api/test-erp/helpers.js';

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
const lab = config.labId;
const tz = config.laboratoryTimezone;
let app, http, browser;
const S = {};
const vencida = {}, corriente = {};
const uno = async (sql, args = []) => (await owner.query(sql, args)).rows[0];
const ok = (r, status = 200) => {assert.equal(r.status, status, JSON.stringify(r.body)); return r.body;};
const hoy = async () => (await uno('SELECT (clock_timestamp() AT TIME ZONE $1)::date::text AS d', [tz])).d;

// Orden de CLN-008 aprobada (sin producción) con un pago de 100 aplicado y cancelada: por decidir. Con `atrasada`, su cargo es de
// hace 100 días y venció hace 70.
async function porDecidir(atrasada) {
  const {orderId, customerId} = await capturarOrden(http, S.recepcion, {customerCode: 'CLN-008', patient: 'Paciente AUD-68/69 · SINTÉTICO'});
  await aprobarOrden(http, S.coordinador, orderId);
  const cargo = await uno(`SELECT ch.id,ch.folio,ch.amount::text AS importe,oa.folio AS orden FROM charges ch
    JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(ch.laboratory_id,ch.order_id) WHERE ch.laboratory_id=$1 AND ch.order_id=$2 AND ch.kind='orden'`, [lab, orderId]);
  const ctx = ok(await http.get(S.finanzas, '/api/v1/finanzas/contadores')).contextos_pago[0].context_id;
  const cta = ok(await http.get(S.finanzas, `/api/v1/finanzas/cuentas/${customerId}`));
  ok(await http.post(S.finanzas, '/api/v1/finanzas/pagos', {context_id: ctx, customer_id: customerId, amount: '100.00', method: 'efectivo', received_on: await hoy(),
    expected_account_revision: cta.revision, applications: [{charge_id: cargo.id, amount: '100.00'}]}), 201);
  if (atrasada) {
    const c = await owner.connect();
    try {
      await c.query('BEGIN');
      await c.query('SET LOCAL session_replication_role = replica');
      await c.query(`UPDATE charges SET issued_on=$3::date-100,due_date=$3::date-70,created_at=(($3::date-100)::timestamp+time '09:00') AT TIME ZONE $4
        WHERE laboratory_id=$1 AND id=$2`, [lab, cargo.id, await hoy(), tz]);
      await c.query('COMMIT');
    } catch (e) {
      await c.query('ROLLBACK');
      throw e;
    } finally {c.release();}
  }
  const d = ok(await http.get(S.admin, `/api/v1/tablero/ordenes/${orderId}`));
  const can = ok(await http.post(S.admin, `/api/v1/tablero/ordenes/${orderId}/cancelacion`, {expected_revision: d.revision, reason: 'Recorrido AUD-68/69 · SINTÉTICO'}));
  assert.equal(can.credit_note, null, 'con un pago aplicado decide cobranza');
  return {orderId, customerId, ...cargo, saldo: (await uno('SELECT ($1::numeric-100)::numeric(14,2)::text AS s', [cargo.importe])).s};
}

before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  for (const u of ['admin', 'recepcion', 'coordinador', 'finanzas']) S[u] = await sesion(u);
  Object.assign(vencida, await porDecidir(true));
  Object.assign(corriente, await porDecidir(false));
  // Quien lee Finanzas pero no gestiona la cobranza: una cuenta sin permisos de Finanzas (Técnico) con un rol de prueba de solo lectura. Desde la
  // respuesta 42 (2026-10-22) Dirección trae todos los permisos de Administración, también finanzas.cobranza.
  const rolLectura = randomUUID();
  await owner.query('INSERT INTO roles(laboratory_id,id,label) VALUES($1,$2,$3)', [lab, rolLectura, `Finanzas lectura ${rolLectura.slice(0, 6)} · SINTÉTICO`]);
  await owner.query("INSERT INTO role_permissions(id,laboratory_id,role_id,permission,scope,dentist_id) VALUES($1,$2,$3,'finanzas.leer','laboratorio',NULL)", [randomUUID(), lab, rolLectura]);
  await owner.query('INSERT INTO user_roles(laboratory_id,user_id,role_id) VALUES($1,$2,$3)', [lab, USERS.tecnico, rolLectura]);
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

test('Finanzas e Inteligencia: lo por decidir sale de los vencidos y se muestra aparte (AUD-68)', async () => {
  const {context, page, errores} = await login('finanzas');
  const k = await api(page, '/finanzas/contadores');
  const r = await api(page, '/finanzas/resumen');
  assert.deepEqual([k.vencido_por_decidir.monto, k.vencido_por_decidir.cargos], [vencida.saldo, 1], 'el servidor da aparte la por decidir vencida');
  const enVencidos = await api(page, `/finanzas/cargos?estado=vencidos&customer_id=${vencida.customerId}`);
  assert.ok(!enVencidos.items.some(x => x.folio === vencida.folio), 'no está entre los vencidos');
  await irAFinanzas(page);
  // Resumen (ventana): la tarjeta «Saldo vencido» con la cifra del servidor y lo por decidir aparte.
  await abrirVistaFinanzas(page, 'resumen');
  const tarjeta = page.getByTestId('fin-resumen-vencido');
  await tarjeta.waitFor({timeout: 20000});
  const t = await texto(tarjeta);
  assert.ok(t.includes(dinero(r.vencido_total)) && t.includes(`aparte, orden cancelada · por decidir: ${dinero(r.vencido_por_decidir.monto)} vencido`), t);
  await captura(page, '1-resumen-vencido');
  // El panel lateral y la insignia de Aging se retiraron: el vencido de los contadores y las cuentas vencidas (sin la por decidir)
  // se leen en la misma tarjeta del Resumen.
  assert.equal(await page.getByTestId('fin-summary').count(), 0, 'sin panel lateral');
  assert.ok(t.includes(dinero(k.vencido_total)), t);
  if (k.cuentas_vencidas > 0) assert.ok(t.includes(`${k.cuentas_vencidas} cuenta(s)`), t);
  await page.keyboard.press('Escape');
  // Cuentas por cobrar: su propio filtro y el cliente con lo por decidir aparte del vencido.
  await abrirVistaFinanzas(page, 'cxc', 'por-cliente');
  await page.getByLabel('Estado del cargo').click();
  await page.getByRole('option', {name: 'Orden cancelada · por decidir'}).click();
  const fila = page.getByTestId('fin-cuenta-CLN-008');
  await fila.waitFor({timeout: 20000});
  const total = (await uno('SELECT ($1::numeric+$2::numeric)::numeric(14,2)::text AS s', [vencida.saldo, corriente.saldo])).s;
  const f = await texto(fila);
  assert.ok(f.includes(`por decidir ${dinero(total)}`) && !f.includes('vencido'), f);
  await fila.locator('button[aria-expanded]').first().click();
  // El dentista solicitante (los cargos del cliente con el filtro), bajo la fila del cliente.
  await page.locator('[data-testid="fin-cuenta-CLN-008"] ~ div button[aria-expanded="false"]').first().click();
  const cargo = page.getByTestId(`fin-cargo-${vencida.folio}`);
  await cargo.waitFor({timeout: 20000});
  const c = await texto(cargo);
  assert.ok(c.includes('Orden cancelada · por decidir') && !c.includes('días vencido'), c);
  // RF-50: la decisión se toma solo en Antigüedad; el cargo por decidir lleva «Ver en Antigüedad» y ya no «Decidir».
  assert.equal(await cargo.getByRole('button', {name: `Decidir el saldo de ${vencida.orden}`}).count(), 0, 'Cuentas por cobrar ya no decide');
  assert.equal(await cargo.getByRole('button', {name: 'Ver en Antigüedad'}).count(), 1, 'Finanzas gestiona la cobranza: lo lleva a Antigüedad');
  await captura(page, '2-cuentas-por-cobrar');
  // Inteligencia › Finanzas: el KPI «Saldo vencido» del servidor y su cobertura con lo por decidir aparte.
  const def = (await api(page, '/inteligencia/resumen')).periodo_default;
  const fin = await api(page, `/inteligencia/finanzas?periodo=${def}`);
  const kv = fin.kpis.find(x => x.id === 'finanzas.vencido');
  assert.match(kv.cobertura, /por decidir, vencidas \(aparte en la antigüedad\)/);
  await abrirModulo(page, 'Inteligencia de Negocios');
  await abrirVistaInteligencia(page, 'areas');
  await esperarVistaInteligencia(page, 'areas');
  const kpi = page.locator('[data-area="finanzas"] [data-kpi="finanzas.vencido"]');
  await kpi.waitFor({timeout: 20000});
  assert.equal(await kpi.locator('[data-valor]').getAttribute('data-valor'), kv.valor);
  // SPEC-INTELIGENCIA (RB-30): la tarjeta no pinta la cobertura técnica, pero sí una nota llana de lo por decidir, con la cifra y las
  // órdenes que trae el servidor; la lista sigue en Finanzas › Antigüedad (arriba).
  const apartado = /sin (\$[\d.,]+ de \d+ orden\(es\) cancelada\(s\) · por decidir, vencidas)/.exec(kv.cobertura);
  assert.ok(apartado, `el servidor trae lo por decidir vencido: ${kv.cobertura}`);
  assert.ok(apartado[1].startsWith(`$${vencida.saldo} de 1 orden`), `la cifra del servidor es la del caso: ${apartado[1]}`);
  assert.equal((await texto(kpi.locator('[data-por-decidir]'))), `No incluye ${apartado[1]}`, 'la tarjeta lo dice aparte');
  await captura(page, '3-inteligencia-vencido');
  assert.deepEqual(errores, []);
  await context.close();
});

test('Aging: quien no gestiona la cobranza ve lo por decidir sin la acción de decidir (AUD-69)', async () => {
  const {context, page, errores} = await login('tecnico');
  const a = await api(page, '/finanzas/aging');
  assert.equal(a.puede_decidir, false);
  await irAFinanzas(page);
  await abrirVistaFinanzas(page, 'aging');
  const linea = page.getByTestId(`fin-por-decidir-${vencida.orden}`);
  await linea.waitFor({timeout: 20000});
  assert.equal(await linea.getByRole('button', {name: /Decidir/}).count(), 0, 'sin finanzas.cobranza no hay acción');
  assert.deepEqual(errores, []);
  await context.close();
});

test('Aging: cobranza decide «se cobra» y «se acredita» desde la línea por decidir, con motivo obligatorio (AUD-69)', async () => {
  const {context, page, errores} = await login('finanzas');
  await irAFinanzas(page);
  await abrirVistaFinanzas(page, 'aging');
  // «Se cobra» sobre la vencida: el botón espera la decisión y el motivo.
  let linea = page.getByTestId(`fin-por-decidir-${vencida.orden}`);
  await linea.waitFor({timeout: 20000});
  await linea.getByRole('button', {name: `Decidir el saldo de ${vencida.orden}`}).click();
  let dialogo = page.getByTestId('fin-decision-por-decidir');
  await dialogo.waitFor({timeout: 20000});
  // El diálogo muestra «…» hasta leer la cuenta: se espera el saldo vigente del servidor antes de leerlo. Sin .catch: si no
  // llega, la prueba falla aquí con el tiempo agotado y no más abajo con un mensaje que no explica la causa.
  await dialogo.getByTestId('fin-decision-saldo').filter({hasText: dinero(vencida.saldo)}).waitFor({timeout: 20000});
  assert.ok((await texto(dialogo.getByTestId('fin-decision-saldo'))).includes(dinero(vencida.saldo)), 'el saldo vigente del servidor');
  const registrar = dialogo.getByRole('button', {name: 'Registrar decisión'});
  assert.equal(await registrar.isDisabled(), true, 'sin decisión ni motivo');
  await dialogo.getByRole('radio', {name: /^Se cobra/}).check();
  assert.equal(await registrar.isDisabled(), true, 'sin motivo');
  await dialogo.getByLabel('Motivo').fill('Recorrido AUD-69: el cliente paga la cuota de cancelación · SINTÉTICO');
  await captura(page, '4-dialogo-se-cobra');
  await registrar.click();
  // AUD-71: lo decidido también cuenta como venta desde hoy, y el aviso lo dice.
  await page.getByText(`${vencida.folio}: se cobra ${dinero(vencida.saldo)}; vuelve a su tramo y cuenta como venta desde hoy`).waitFor({timeout: 20000});
  await linea.waitFor({state: 'detached', timeout: 20000});
  let a = await api(page, '/finanzas/aging');
  const cg = a.clientes.flatMap(x => x.cargos).find(x => x.folio === vencida.folio);
  assert.deepEqual(cg && [cg.por_decidir, cg.tramo, cg.balance], [false, 3, vencida.saldo], 'en su tramo (61–90 días) con su saldo');
  const dec = await uno('SELECT decision,reason,decided_by FROM collection_decisions WHERE laboratory_id=$1 AND charge_id=$2', [lab, vencida.id]);
  assert.deepEqual([dec.decision, dec.decided_by], ['se_cobra', S.finanzas.user]);
  // Vuelve a los vencidos: la tarjeta del Resumen ya no la dice aparte.
  const k = await api(page, '/finanzas/contadores');
  assert.equal(k.vencido_por_decidir.cargos, 0);
  // «Se acredita» sobre la otra: nota de crédito por el saldo; sin nada por decidir, el recuadro desaparece.
  linea = page.getByTestId(`fin-por-decidir-${corriente.orden}`);
  await linea.getByRole('button', {name: `Decidir el saldo de ${corriente.orden}`}).click();
  dialogo = page.getByTestId('fin-decision-por-decidir');
  await dialogo.waitFor({timeout: 20000});
  await dialogo.getByRole('radio', {name: /^Se acredita/}).check();
  await dialogo.getByLabel('Motivo').fill('Recorrido AUD-69: se acredita el saldo · SINTÉTICO');
  await dialogo.getByRole('button', {name: 'Registrar decisión'}).click();
  await page.getByText(new RegExp(`${corriente.folio}: NCR-\\d+ por ${dinero(corriente.saldo).replace(/[$.]/g, '\\$&')}; saldo \\$0\\.00`)).waitFor({timeout: 20000});
  await page.getByTestId('fin-aging-por-decidir').waitFor({state: 'detached', timeout: 20000});
  a = await api(page, '/finanzas/aging');
  assert.deepEqual([a.por_decidir.cargos, a.por_decidir.monto], [0, '0.00']);
  const nota = await uno('SELECT x.amount::text AS amount FROM charge_credits x WHERE x.laboratory_id=$1 AND x.charge_id=$2', [lab, corriente.id]);
  assert.equal(nota.amount, corriente.saldo, 'la nota de crédito por todo el saldo');
  await captura(page, '5-aging-decidido');
  assert.deepEqual(errores, []);
  await context.close();
});
