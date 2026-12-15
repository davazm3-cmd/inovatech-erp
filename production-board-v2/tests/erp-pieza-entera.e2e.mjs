// D5 «pieza entera» (David, 2026-10-30, opción B), recorrido de interfaz con inicio de sesión real en Keycloak:
//  · Almacén (inventario.configurar) abre un artículo del catálogo, lo edita y marca «Pieza entera»; el detalle dice «Sí».
//  · Un movimiento fraccionario de ese artículo (merma y traspaso de 0.5) se rechaza con el mensaje PIEZA_ENTERA y no escribe
//    nada; uno entero (1) sí pasa. Los movimientos se capturan desde Movimientos → «Registrar movimiento».
//  · Al desmarcar, el detalle dice «No» y la fracción vuelve a pasar.
// Cada paso se comprueba en la base. Datos sintéticos de la semilla (SKU-TORNILLO).
// MODIFICA datos: solo contra una base de PRUEBA, con el arnés aislado:
//   node dev/erp/entorno-prueba.mjs --caso d5nav_pe --web 3026 --api 3126 -- node --test --test-concurrency=1 tests/erp-pieza-entera.e2e.mjs
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import {chromium} from 'playwright';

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

const CODE = 'SKU-TORNILLO';
async function login(usuario) {
  const context = await browser.newContext({viewport: {width: 1500, height: 950}, locale: 'es-MX'});
  const page = await context.newPage();
  const errores = [];
  page.on('pageerror', e => errores.push(String(e)));
  await page.goto(`${BASE}/`);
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
const piezaEntera = async () => (await q(`SELECT sp.whole_units AS v FROM inventory_sku_profiles sp JOIN skus s ON (s.laboratory_id,s.id)=(sp.laboratory_id,sp.sku_id) WHERE s.code=$1`, [CODE]))[0]?.v;
const movimientos = async () => Number((await q(`SELECT (SELECT count(*) FROM stock_movements m JOIN skus s ON (s.laboratory_id,s.id)=(m.laboratory_id,m.sku_id) WHERE s.code=$1 AND m.movement_type='merma')
  +(SELECT count(*) FROM inventory_transfers t JOIN skus s ON (s.laboratory_id,s.id)=(t.laboratory_id,t.sku_id) WHERE s.code=$1) AS n`, [CODE]))[0].n);

async function abrirDetalle(page) {
  await abrirVistaInventarios(page, 'catalogo');
  await page.getByTestId('inv-art-tarjeta').filter({hasText: CODE}).first().click();
  await page.getByTestId('inv-art-apartado-datos').click();
}
const campo = (page) => page.locator('dl > div').filter({has: page.locator('dt', {hasText: /^Pieza entera$/})});

async function merma(page, cantidad) {
  await abrirVistaInventarios(page, 'merma');
  await page.getByTestId('inv-merma-nueva').click();
  const hoja = page.getByRole('dialog').filter({hasText: 'Registrar movimiento'});
  await elegir(page, hoja.getByTestId('inv-mov-tipo'), 'Merma');
  await elegir(page, hoja.getByTestId('inv-mov-sku'), new RegExp(CODE));
  await elegir(page, hoja.getByTestId('inv-mov-posicion'), /./);
  await elegir(page, hoja.getByTestId('inv-mov-motivo'), /./);
  await hoja.getByTestId('inv-mov-cantidad').fill(cantidad);
  await hoja.getByTestId('inv-mov-registrar').click();
  return hoja;
}
async function traspaso(page, cantidad) {
  await abrirVistaInventarios(page, 'movimientos');
  await page.getByTestId('inv-mov-nuevo').click();
  const hoja = page.getByRole('dialog').filter({hasText: 'Registrar movimiento'});
  await elegir(page, hoja.getByTestId('inv-mov-tipo'), /Traspaso|Transferencia/i);
  await elegir(page, hoja.getByTestId('inv-mov-sku'), new RegExp(CODE));
  await elegir(page, hoja.getByTestId('inv-mov-posicion'), /./);
  await elegir(page, hoja.getByTestId('inv-mov-destino'), /Producci[oó]n/i);
  await hoja.getByTestId('inv-mov-cantidad').fill(cantidad);
  await hoja.getByTestId('inv-mov-registrar').click();
  return hoja;
}
async function cerrar(page, hoja) {
  await page.keyboard.press('Escape');
  if (!(await hoja.waitFor({state: 'hidden', timeout: 5000}).then(() => true, () => false))) await hoja.getByRole('button', {name: 'Cerrar', exact: true}).click();
  await hoja.waitFor({state: 'hidden'});
}

test('D5 en pantalla: Almacén marca «Pieza entera», la fracción se rechaza y la entera pasa; al desmarcar, la fracción vuelve a pasar', async () => {
  assert.equal(await piezaEntera(), false, 'la semilla deja el artículo sin pieza entera');
  const {context, page, errores} = await login('almacen');

  // 1. Marcar «Pieza entera» desde la edición del artículo.
  await abrirDetalle(page);
  await campo(page).getByText('No', {exact: true}).waitFor();
  await page.getByTestId('inv-art-editar').click();
  const form = page.getByRole('dialog').filter({hasText: `Editar ${CODE}`});
  const casilla = form.getByTestId('inv-art-pieza-entera');
  await form.locator('[data-testid="inv-art-pieza-entera"][aria-checked="false"]').waitFor();
  await casilla.click();
  await form.locator('[data-testid="inv-art-pieza-entera"][aria-checked="true"]').waitFor();
  await form.getByTestId('inv-art-guardar').click();
  await page.getByText(`Artículo ${CODE} actualizado`).first().waitFor();
  await form.waitFor({state: 'hidden'});
  await campo(page).getByText('Sí', {exact: true}).waitFor();
  assert.equal(await piezaEntera(), true);

  // 2. Fracción rechazada (merma y traspaso de 0.5): mensaje PIEZA_ENTERA, el panel sigue abierto y no se escribe nada.
  const antes = await movimientos();
  let hoja = await merma(page, '0.5');
  await page.getByText(/se maneja por pieza entera/).first().waitFor({timeout: 15000});
  assert.equal(await hoja.isVisible(), true, 'el panel de merma sigue abierto tras el rechazo');
  await cerrar(page, hoja);
  hoja = await traspaso(page, '0.5');
  await page.getByText(/se maneja por pieza entera/).first().waitFor({timeout: 15000});
  await cerrar(page, hoja);
  assert.equal(await movimientos(), antes, 'la fracción rechazada no escribió movimientos');

  // 3. Cantidad entera: pasa.
  hoja = await merma(page, '1');
  await page.getByText(new RegExp(`registrada: 1 `)).first().waitFor({timeout: 15000});
  await hoja.waitFor({state: 'hidden'});
  assert.equal(await movimientos(), antes + 1);

  // 4. Desmarcar: el detalle dice «No» y la fracción pasa.
  await abrirDetalle(page);
  await page.getByTestId('inv-art-editar').click();
  const form2 = page.getByRole('dialog').filter({hasText: `Editar ${CODE}`});
  const casilla2 = form2.getByTestId('inv-art-pieza-entera');
  await form2.locator('[data-testid="inv-art-pieza-entera"][aria-checked="true"]').waitFor();
  await casilla2.click();
  await form2.locator('[data-testid="inv-art-pieza-entera"][aria-checked="false"]').waitFor();
  await form2.getByTestId('inv-art-guardar').click();
  await form2.waitFor({state: 'hidden'});
  await campo(page).getByText('No', {exact: true}).waitFor();
  assert.equal(await piezaEntera(), false);
  hoja = await merma(page, '0.5');
  await page.getByText(/registrada: 0[.,]5 /).first().waitFor({timeout: 15000});
  await hoja.waitFor({state: 'hidden'});
  assert.equal(await movimientos(), antes + 2);
  assert.deepEqual(errores, []);
  await context.close();
});
