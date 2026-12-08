// Inventarios: dos acciones que antes no hacían nada.
//  1. Desde Merma, «Registrar merma» → otro tipo de movimiento → «Ir a Recepción» cerraba el panel sin navegar.
//  2. En el detalle de un lote, «Asignar ubicación» exigía un comentario que se descartaba (la API no lo recibe).
// MODIFICA datos: solo contra una base de PRUEBA, con el arnés aislado:
//   node dev/erp/entorno-prueba.mjs --caso inv_nav --web 3024 --api 3124 -- node --test --test-concurrency=1 tests/erp-inventarios-navegacion.e2e.mjs
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import {chromium} from 'playwright';

import {abrirModulo, abrirVistaInventarios, barraInventarios, esperarVistaInventarios} from './_modulos.mjs';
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
  await abrirModulo(page, 'Inventarios');
  return {context, page, errores};
}
const elegir = async (page, trigger, texto) => {
  await trigger.click();
  await page.locator('[role="option"]').filter({hasText: texto}).first().click();
};

test('Merma: «Ir a Recepción» desde el panel de movimiento abre la pestaña Recepción', async () => {
  const {context, page, errores} = await login('almacen');
  await abrirVistaInventarios(page, 'merma');
  await page.getByTestId('inv-merma-nueva').click();
  await elegir(page, page.getByTestId('inv-mov-tipo'), 'Recepción');
  await page.getByRole('button', {name: /Ir a Recepción/}).click();
  await esperarVistaInventarios(page, 'recepcion', 10000);
  // Merma ya no es la vista marcada: la barra solo marca una (aria-current="page") y es Recepción.
  assert.equal(await barraInventarios(page).locator('[aria-current="page"]').filter({hasText: 'Merma'}).count(), 0);
  assert.deepEqual(errores, []);
  await context.close();
});

test('Lote: «Asignar ubicación» no pide comentario y guarda la ubicación', async () => {
  const [p] = await q(`SELECT b.lot_id,b.warehouse_id,l.code AS lote,(SELECT id FROM inventory_locations x WHERE x.warehouse_id=b.warehouse_id ORDER BY code LIMIT 1) AS ubicacion,
      (SELECT code FROM inventory_locations x WHERE x.warehouse_id=b.warehouse_id ORDER BY code LIMIT 1) AS ubicacion_code
    FROM stock_balances b JOIN stock_lots l ON (l.laboratory_id,l.id)=(b.laboratory_id,b.lot_id)
    WHERE b.on_hand>0 AND EXISTS(SELECT 1 FROM inventory_locations x WHERE x.warehouse_id=b.warehouse_id) ORDER BY l.code LIMIT 1`);
  assert.ok(p, 'la semilla tiene un lote con existencia en un almacén con ubicaciones');
  const {context, page, errores} = await login('almacen');
  await abrirVistaInventarios(page, 'por-ubicacion');
  await page.getByTestId('inv-existencia-fila').filter({hasText: p.lote}).first().click();
  await page.getByRole('button', {name: 'cambiar'}).first().click();
  const dialogo = page.getByRole('dialog').filter({hasText: 'Asignar ubicación'});
  assert.equal(await dialogo.getByRole('textbox').count(), 0, 'sin campo de comentario');
  await elegir(page, dialogo.getByRole('combobox'), p.ubicacion_code);
  await dialogo.getByRole('button', {name: 'Guardar'}).click();
  await page.waitForSelector('text=Ubicación actualizada', {timeout: 15000});
  const [r] = await q('SELECT location_id FROM inventory_lot_locations WHERE lot_id=$1 AND warehouse_id=$2', [p.lot_id, p.warehouse_id]);
  assert.equal(r?.location_id, p.ubicacion);
  assert.deepEqual(errores, []);
  await context.close();
});
