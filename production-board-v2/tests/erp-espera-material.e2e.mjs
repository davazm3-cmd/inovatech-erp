// David (2026-12-07; migración 259): Producción muestra en la tarjeta de la unidad que espera por falta de material
// («En espera: Falta de material»). La retención la pone el sistema; aquí se deja ya puesta en la base de PRUEBA (la lógica de
// retener y liberar la prueban material-espera.test.js) y se comprueba lo que ve Coordinación en el tablero.
// MODIFICA datos: solo contra una base de PRUEBA, con el arnés aislado:
//   node dev/erp/entorno-prueba.mjs --caso m1_espmat --web 3028 --api 3128 -- node --test --test-concurrency=1 tests/erp-espera-material.e2e.mjs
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
  throw new Error('Esta suite escribe datos: exige ERP_WEB_PORT 3021–3029 (la web del arnés aislado).');
}
const BASE = `http://127.0.0.1:${env.ERP_WEB_PORT}`;
const OIDC_PORT = String(env.ERP_OIDC_PORT || 58091);
const db = new pg.Pool({host: '127.0.0.1', port: Number(env.ERP_DB_PORT || 55441), database: DB, user: 'innovatech_owner', password: 'innovatech_local_owner', max: 2});
const q = async (sql, params = []) => (await db.query(sql, params)).rows;
let browser;
before(async () => {browser = await chromium.launch();});
after(async () => {await browser?.close(); await db.end();});

test('Producción muestra «En espera: Falta de material» en la tarjeta de la unidad retenida', async () => {
  const [sis] = await q("SELECT laboratory_id,id FROM users WHERE system_kind='planificador'");
  const [up] = await q("SELECT id FROM production_units WHERE code='UP-11' AND status='en_flujo' AND on_hold_at IS NULL");
  const op = randomUUID();
  await q("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash,status,http_status,result) VALUES($1,$2,$3,'retenerPorMaterial','prueba-espera-material','confirmed',200,'{}'::jsonb)", [sis.laboratory_id, sis.id, op]);
  await q("UPDATE production_units SET on_hold_at=clock_timestamp(),on_hold_by=$2,hold_reason='Falta de material',hold_operation_id=$3,revision=revision+1 WHERE id=$1", [up.id, sis.id, op]);
  const context = await browser.newContext({viewport: {width: 1500, height: 950}, locale: 'es-MX'});
  const page = await context.newPage();
  const errores = [];
  page.on('pageerror', e => errores.push(String(e)));
  await page.goto(`${BASE}/`);
  await page.getByRole('button', {name: 'Iniciar sesión'}).click();
  await page.waitForURL(u => new URL(u).port === OIDC_PORT);
  await page.fill('#username', 'coordinador');
  await page.fill('#password', 'Sintetico-local-123!');
  await page.click('#kc-login');
  await page.waitForURL(u => u.toString().startsWith(BASE));
  await page.waitForSelector('[data-testid="aviso-entorno"]', {timeout: 30000});
  await abrirModulo(page, 'Producción');
  const tarjeta = page.locator('.board-scroll').locator('div').filter({hasText: 'UP-11'}).filter({has: page.getByTestId('up-espera-motivo')}).last();
  await tarjeta.waitFor({timeout: 20000});
  assert.match(await tarjeta.getByTestId('up-espera-motivo').innerText(), /En espera:\s*Falta de material/);
  assert.deepEqual(errores, []);
  await context.close();
});
