// D27, opción 1 (decisión de David del 2026-10-05; migración 052): recorrido de interfaz con inicio de sesión real en Keycloak.
// Coordinación abre una orden en producción (OT-0016 de la semilla, con UP-11 en flujo), ve en el diálogo qué pasa con sus
// unidades, destajo, material y cargo, y la cancela; la unidad sale del tablero de Producción. Una orden terminada (OT-0022,
// con su única unidad lista) no ofrece «Cancelar orden» (R-192; David, 2026-10-05). Cada paso se comprueba en la base. Deja
// capturas en $ERP_CAPTURAS si se indica.
// MODIFICA datos: solo contra una base de PRUEBA, con el arnés aislado:
//   node dev/erp/entorno-prueba.mjs --caso d27web --web 3027 --api 3127 -- node --test --test-concurrency=1 tests/erp-cancelacion-d27.e2e.mjs
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import {chromium} from 'playwright';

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
const CAPTURAS = env.ERP_CAPTURAS || null;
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
const captura = async (page, nombre) => {if (CAPTURAS) {await page.waitForTimeout(600); await page.screenshot({path: `${CAPTURAS}/${nombre}.png`});}};

test('D27 en pantalla: Coordinación cancela una orden en producción; su unidad queda cancelada y sale del tablero', async () => {
  const [antes] = await q(`SELECT pu.id,pu.status,(SELECT count(*)::int FROM piecework_participations pp WHERE pp.unit_id=pu.id) AS destajo
    FROM production_units pu WHERE pu.code='UP-11'`);
  assert.equal(antes.status, 'en_flujo', 'la semilla tiene UP-11 (OT-0016) en flujo');
  const s = await login('coordinador');
  // La unidad está en el tablero antes de cancelar.
  await s.page.getByRole('button', {name: /^\s*Producción\s*$/}).first().click();
  await s.page.locator('.board-scroll').getByText('UP-11').first().waitFor({timeout: 20000});
  // Ficha de la orden → «Cancelar orden»: el diálogo explica qué pasa con la producción.
  await s.page.getByRole('button', {name: 'Órdenes de trabajo'}).first().click();
  await s.page.getByPlaceholder('Buscar orden, paciente o dentista…').fill('OT-0016');
  await s.page.locator('table tbody tr').filter({hasText: 'OT-0016'}).first().click();
  await s.page.getByRole('dialog').filter({hasText: 'OT-0016'}).getByText('Progreso productivo').first().waitFor({timeout: 20000});
  await s.page.getByTestId('cancelar-orden').first().click();
  const dialogo = s.page.getByTestId('cancelar-orden-dialogo');
  const aviso = dialogo.getByTestId('cancelar-orden-produccion');
  await aviso.waitFor();
  const texto = await aviso.innerText();
  assert.match(texto, /La orden está en producción: 1 unidad se cancela/);
  assert.match(texto, /El destajo de los pasos ya hechos se paga normal/);
  assert.match(texto, /Salen del tablero, de Calidad y de Logística/);
  await dialogo.getByLabel('Motivo').fill('El paciente se mudó de ciudad (recorrido D27)');
  await captura(s.page, '01-cancelar-orden-en-produccion');
  await dialogo.getByTestId('cancelar-orden-confirmar').click();
  await s.page.locator('[data-sonner-toast]').getByText('OT-0016 cancelada').first().waitFor({timeout: 15000});
  assert.match(await s.page.locator('[data-sonner-toast]').first().innerText(), /1 unidad\(es\) cancelada\(s\)/);
  // La ficha ya no presenta la orden como avanzada: dice que se canceló y cuántas unidades.
  await s.page.getByTestId('orden-progreso-texto').filter({hasText: 'Orden cancelada: 1 unidad(es) cancelada(s)'}).first().waitFor({timeout: 15000});
  await captura(s.page, '02-orden-cancelada');
  const [despues] = await q(`SELECT pu.status,pu.cancel_reason,oa.cancelled_at IS NOT NULL AS orden,(SELECT count(*)::int FROM piecework_participations pp WHERE pp.unit_id=pu.id) AS destajo
    FROM production_units pu JOIN order_admin oa ON oa.order_id=pu.order_id WHERE pu.code='UP-11'`);
  assert.deepEqual([despues.status, despues.cancel_reason, despues.orden, despues.destajo], ['cancelada', 'El paciente se mudó de ciudad (recorrido D27)', true, antes.destajo]);
  for (let i = 0; i < 3 && await s.page.locator('[role="dialog"]').count(); i++) {
    await s.page.keyboard.press('Escape');
    await s.page.waitForTimeout(300);
  }
  // El tablero ya no la muestra.
  await s.page.getByRole('button', {name: /^\s*Producción\s*$/}).first().click();
  await s.page.locator('.board-scroll').waitFor();
  await s.page.waitForTimeout(1500);
  assert.equal(await s.page.locator('.board-scroll').getByText('UP-11', {exact: true}).count(), 0, 'UP-11 sale del tablero');
  await captura(s.page, '03-tablero-sin-la-unidad');
  // Una orden terminada no se cancela (R-192; David, 2026-10-05: «Una orden terminada NO se cancela»).
  const [terminada] = await q("SELECT pu.status FROM production_units pu JOIN order_admin oa ON oa.order_id=pu.order_id WHERE oa.folio='OT-0022'");
  assert.equal(terminada.status, 'lista', 'la semilla tiene OT-0022 con su única unidad lista');
  await s.page.getByRole('button', {name: 'Órdenes de trabajo'}).first().click();
  await s.page.getByPlaceholder('Buscar orden, paciente o dentista…').fill('OT-0022');
  await s.page.locator('table tbody tr').filter({hasText: 'OT-0022'}).first().click();
  const ficha = s.page.getByRole('dialog').filter({hasText: 'OT-0022'});
  await ficha.getByRole('button', {name: /Cambiar fechas/}).first().waitFor({timeout: 20000});
  assert.equal(await ficha.getByTestId('cancelar-orden').count(), 0, 'una orden terminada no ofrece «Cancelar orden»');
  await captura(s.page, '04-orden-terminada-sin-cancelar');
  assert.deepEqual(s.errores, []);
  await s.context.close();
});
