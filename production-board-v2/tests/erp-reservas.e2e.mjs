// Bloque 3 de la fase 17 (decisiones de David del 2026-10-04): recorrido de interfaz con inicio de sesión real en Keycloak.
//  · D1: una orden en revisión muestra «Se reserva al aprobar»: su demanda no compromete existencia.
//  · D2 (a): Coordinación cancela OT-0005 (aprobada, sin incorporar) desde la orden; sus reservas se liberan y Almacén recibe
//    el aviso en el momento.
//  · D2 (b): «Sin avance» lista las órdenes aprobadas con reservas sin avance (plazo de 1 día) y «Evaluar y avisar» envía un
//    aviso por orden a quien puede cancelar.
//  · D3: Almacén revisa las reservas contra la existencia utilizable desde Inventarios → Reservas.
// Cada paso se comprueba en la base.
// MODIFICA datos: solo contra una base de PRUEBA, con el arnés aislado:
//   node dev/erp/entorno-prueba.mjs --caso reservas --web 3027 --api 3127 -- node --test --test-concurrency=1 tests/erp-reservas.e2e.mjs
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import {chromium} from 'playwright';

import {BUSCAR_ORDENES} from './_produccion.mjs';
import {abrirModulo, abrirVistaInventarios} from './_modulos.mjs';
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
let browser;
before(async () => {browser = await chromium.launch();});
after(async () => {await browser?.close(); await db.end();});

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
  return {context, page, errores};
}
// Comando como la sesión del navegador (CSRF e idempotencia), para preparar un ajuste.
const api = (page, method, path, body) => page.evaluate(async ({method, path, body}) => {
  const s = await (await fetch('/api/v1/session')).json();
  const r = await fetch(`/api/v1${path}`, {method, headers: {'Content-Type': 'application/json', 'X-CSRF-Token': s.csrf_token, 'Idempotency-Key': crypto.randomUUID()},
    body: body ? JSON.stringify(body) : undefined});
  return {status: r.status, body: await r.json().catch(() => null)};
}, {method, path, body});
async function abrirOrden(page, folio) {
  await page.getByPlaceholder(BUSCAR_ORDENES).fill(folio);
  await page.locator('table tbody tr').filter({hasText: folio}).first().click();
  await page.getByRole('dialog').filter({hasText: folio}).getByText('Progreso productivo').first().waitFor({timeout: 20000});
}

test('Bloque 3 en pantalla: demanda por reservar, cancelación de una orden, órdenes sin avance y revisión de reservas', async () => {
  const [o5] = await q(`SELECT oa.order_id,oa.approved_at IS NOT NULL AS aprobada,(SELECT count(*)::int FROM production_units pu WHERE pu.order_id=oa.order_id) AS unidades,
    (SELECT count(*)::int FROM stock_reservations r WHERE r.order_id=oa.order_id AND r.status IN ('reservada','faltante')) AS abiertas FROM order_admin oa WHERE oa.folio='OT-0005'`);
  assert.deepEqual([o5.aprobada, o5.unidades], [true, 0], 'la semilla tiene OT-0005 aprobada sin incorporar');
  assert.ok(o5.abiertas > 0, 'OT-0005 tiene reservas abiertas (nacieron al aprobar)');

  // 1. D1: la orden en revisión no compromete existencia.
  let s = await login('coordinador');
  await abrirModulo(s.page, 'Órdenes de trabajo');
  await s.page.getByPlaceholder(BUSCAR_ORDENES).fill('OT-0001');
  await s.page.locator('table tbody tr').filter({hasText: 'OT-0001'}).first().getByText('Se reserva al aprobar').waitFor();
  assert.equal((await q("SELECT count(*)::int AS n FROM stock_reservations r JOIN order_admin oa ON oa.order_id=r.order_id WHERE oa.folio='OT-0001'"))[0].n, 0);

  // 2. D2 (a): Coordinación cancela OT-0005 con motivo.
  await abrirOrden(s.page, 'OT-0005');
  await s.page.getByTestId('cancelar-orden').first().click();
  const dialogo = s.page.getByTestId('cancelar-orden-dialogo');
  await dialogo.getByLabel('Motivo').fill('El dentista no volvió con el caso (recorrido)');
  await dialogo.getByTestId('cancelar-orden-confirmar').click();
  await s.page.locator('[data-sonner-toast]').getByText('OT-0005 cancelada').first().waitFor({timeout: 15000});
  const [c] = await q(`SELECT oa.cancelled_at IS NOT NULL AS cancelada,oa.cancel_reason,(SELECT count(*)::int FROM stock_reservations r WHERE r.order_id=oa.order_id
    AND r.status IN ('reservada','faltante')) AS abiertas,(SELECT count(*)::int FROM notifications n WHERE n.kind='inventario.orden_cancelada' AND n.entity_id=oa.order_id) AS avisos
    FROM order_admin oa WHERE oa.folio='OT-0005'`);
  assert.deepEqual([c.cancelada, c.cancel_reason, c.abiertas, c.avisos], [true, 'El dentista no volvió con el caso (recorrido)', 0, 1]);
  // D28 con P2-1 (David, 2026-12-08): no llegó a producción y su cargo no tenía pagos, pero cancela Coordinación, que no emite
  // notas de crédito: el cargo queda por decidir y la pantalla dice que Finanzas decide la nota.
  const [cg] = await q(`SELECT ch.folio AS cargo,(SELECT count(*)::int FROM charge_credits x WHERE x.charge_id=ch.id) AS notas FROM charges ch
    JOIN order_admin oa ON oa.order_id=ch.order_id WHERE oa.folio='OT-0005' AND ch.kind='orden'`);
  assert.equal(cg.notas, 0, 'sin nota automática');
  assert.match(await s.page.locator('[data-sonner-toast]').filter({hasText: 'OT-0005 cancelada'}).first().innerText(),
    new RegExp(`cargo ${cg.cargo}: Finanzas decide la nota de crédito`));
  for (let i = 0; i < 3 && await s.page.locator('[role="dialog"]').count(); i++) {
    await s.page.keyboard.press('Escape');
    await s.page.waitForTimeout(300);
  }

  // 3. D2 (b): con plazo de 1 día, la lista y la evaluación de avisos.
  const actual = await api(s.page, 'GET', '/configuracion/ajustes/inventario.reservas');
  const aj = await api(s.page, 'POST', '/configuracion/ajustes/inventario.reservas', {expected_revision: actual.body.revision, payload: {dias_sin_avance: 1},
    reason: 'Recorrido del bloque 3 (sintético)'});
  assert.equal(aj.status, 200, JSON.stringify(aj.body));
  await s.page.getByTestId('abrir-sin-avance').click();
  const hoja = s.page.getByTestId('ordenes-sin-avance');
  await hoja.getByTestId('aviso-datos-sin-avance').waitFor();
  await hoja.getByText('Plazo:').waitFor();
  const filas = await hoja.getByTestId('sin-avance-fila').count();
  assert.ok(filas > 0, 'la semilla tiene órdenes aprobadas con reservas sin avance de un día');
  await hoja.getByTestId('sin-avance-evaluar').click();
  await s.page.locator('[data-sonner-toast]').getByText(`${filas} orden(es) sin avance`).first().waitFor({timeout: 15000});
  assert.equal((await q("SELECT count(*)::int AS n FROM notifications WHERE kind='orden.sin_avance' AND audience_permission='ordenes.cancelar'"))[0].n, filas);
  assert.deepEqual(s.errores, []);
  await s.context.close();

  // 4. D3: Almacén revisa las reservas contra la existencia utilizable.
  s = await login('almacen');
  await abrirModulo(s.page, 'Inventarios');
  await abrirVistaInventarios(s.page, 'reservas');
  await s.page.getByTestId('inv-reservas-revisar').click();
  await s.page.locator('[data-sonner-toast]').getByText(/Se revisaron \d+ clave\(s\)|pasaron a faltante/).first().waitFor({timeout: 15000});
  assert.equal((await q("SELECT count(*)::int AS n FROM audit_entries WHERE action='reservas_revisadas'"))[0].n, 1);
  assert.deepEqual(s.errores, []);
  await s.context.close();
});
