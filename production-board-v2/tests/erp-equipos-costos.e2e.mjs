// Refacciones y costos de una orden de mantenimiento: un reintento no duplica líneas. El diálogo manda un comando por
// línea, cada uno con su clave de idempotencia desde que la línea se crea; la registrada sale de la lista. Se simula la
// peor falla: el servidor registra la segunda línea pero su respuesta se pierde; al reintentar, la base debe tener
// exactamente las dos líneas.
// MODIFICA datos: solo contra una base de PRUEBA, con el arnés aislado:
//   node dev/erp/entorno-prueba.mjs --caso equipos --web 3026 --api 3126 -- node --test --test-concurrency=1 tests/erp-equipos-costos.e2e.mjs
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {chromium} from 'playwright';

import {abrirModulo} from './_modulos.mjs';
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
const tag = randomUUID().slice(0, 6).toUpperCase();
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

test('costos de mantenimiento: si la respuesta de una línea se pierde, reintentar no duplica ninguna línea', async () => {
  const [orden] = await q(`SELECT w.id,w.code,e.code AS equipo FROM equipment_work_orders w JOIN equipment e ON (e.laboratory_id,e.id)=(w.laboratory_id,w.equipment_id)
    WHERE w.status IN ('abierta','en_proceso') ORDER BY w.created_at LIMIT 1`);
  assert.ok(orden, 'la semilla tiene una orden de mantenimiento abierta');
  const {context, page, errores} = await login('admin-lab');
  await abrirModulo(page, 'Equipos');
  await page.getByRole('tab', {name: /Mantenimiento/}).click();
  await page.getByPlaceholder('Buscar equipo…').fill(orden.equipo);
  await page.getByRole('button', {name: new RegExp(orden.equipo)}).first().click();
  const tarjeta = page.locator('div').filter({hasText: orden.code}).filter({has: page.getByRole('button', {name: 'Refacciones y costos'})}).last();
  await tarjeta.getByRole('button', {name: 'Refacciones y costos'}).click();
  const dialogo = page.getByRole('dialog');
  await dialogo.getByLabel('Descripción').first().fill(`Correa ${tag}`);
  await dialogo.getByLabel('Cantidad').first().fill('1');
  await dialogo.getByLabel('Importe').first().fill('100');
  await dialogo.getByRole('button', {name: 'Agregar refacción o costo'}).click();
  await dialogo.getByLabel('Descripción').nth(1).fill(`Rodamiento ${tag}`);
  await dialogo.getByLabel('Cantidad').nth(1).fill('2');
  await dialogo.getByLabel('Importe').nth(1).fill('200');

  // La segunda línea llega al servidor y se registra, pero su respuesta se pierde.
  let n = 0;
  await page.route('**/api/v1/equipos/ordenes/*/costos', async route => {
    n += 1;
    if (n === 2) {await route.fetch(); return route.abort('failed');}
    return route.continue();
  });
  await dialogo.getByRole('button', {name: 'Registrar'}).click();
  await page.waitForSelector(`text=Registrado: Correa ${tag}`, {timeout: 15000});
  await assert.rejects(dialogo.getByLabel('Descripción').nth(1).waitFor({timeout: 1500}), 'la línea registrada salió del diálogo');
  assert.equal(await dialogo.getByLabel('Descripción').first().inputValue(), `Rodamiento ${tag}`, 'queda solo la pendiente');
  await page.unroute('**/api/v1/equipos/ordenes/*/costos');

  // Reintento: el servidor reconoce la clave de la línea pendiente y no la vuelve a registrar.
  await dialogo.getByRole('button', {name: 'Registrar'}).click();
  await dialogo.waitFor({state: 'hidden', timeout: 15000});
  const lineas = await q(`SELECT description,quantity::text AS q,amount::text AS a FROM equipment_work_order_lines WHERE work_order_id=$1 AND description LIKE $2
    ORDER BY description`, [orden.id, `%${tag}`]);
  assert.deepEqual(lineas, [{description: `Correa ${tag}`, q: '1.0000', a: '100.00'}, {description: `Rodamiento ${tag}`, q: '2.0000', a: '200.00'}]);
  assert.deepEqual(errores, []);
  await context.close();
});
