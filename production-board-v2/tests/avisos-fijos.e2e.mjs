// 276 (David, 2026-12-18): un aviso fijo («Se solicita aprobación por parte de Coordinación») se queda arriba a la derecha hasta
// que quien lo recibe lo marca leído o lo deja sin leer. «Dejar sin leer» quita el recuadro y el aviso sigue no leído en la campana;
// «Marcar leído» lo quita y lo marca leído. Lo ve Coordinación (produccion.supervisar) y no Recepción. Cada paso se comprueba en la base.
// MODIFICA datos: solo contra una base de PRUEBA, con el arnés aislado:
//   node dev/erp/entorno-prueba.mjs --caso avisos_fijos --web 3024 --api 3124 -- node --test --test-concurrency=1 tests/avisos-fijos.e2e.mjs
import {test, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {chromium} from 'playwright';

const env = process.env;
const DB = env.ERP_DB_NAME || '';
if (!/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(DB)) throw new Error('Esta suite modifica datos: exige ERP_DB_NAME=innovatech_erp_local_test_<caso>.');
if (!/^302[1-9]$/.test(env.ERP_WEB_PORT ?? '')) throw new Error('Esta suite escribe datos: exige ERP_WEB_PORT 3021–3029 (la web del arnés aislado).');
const BASE = `http://127.0.0.1:${env.ERP_WEB_PORT}`;
const OIDC_PORT = String(env.ERP_OIDC_PORT || 58091);
const db = new pg.Pool({host: '127.0.0.1', port: Number(env.ERP_DB_PORT || 55441), database: DB, user: 'innovatech_owner', password: 'innovatech_local_owner', max: 2});
const q = async (sql, params = []) => (await db.query(sql, params)).rows;
const COORDINADOR = 'a0000000-0000-4000-8000-000000000002';
let browser;
after(async () => { await browser?.close(); await db.end(); });

async function login(usuario) {
  const context = await browser.newContext({viewport: {width: 1400, height: 900}, locale: 'es-MX'});
  const page = await context.newPage();
  const errores = [];
  page.on('pageerror', e => errores.push(String(e)));
  await page.goto(`${BASE}/`);
  await page.waitForURL(u => new URL(u).port === OIDC_PORT);
  await page.fill('#username', usuario);
  await page.fill('#password', 'Sintetico-local-123!');
  await page.click('#kc-login');
  await page.waitForURL(u => u.toString().startsWith(BASE));
  return {page, errores};
}

async function aviso(titulo) {
  const [{lab}] = await q('SELECT id AS lab FROM laboratory_context');
  const [{orden}] = await q('SELECT id AS orden FROM orders WHERE laboratory_id=$1 ORDER BY id LIMIT 1', [lab]);
  const id = randomUUID();
  await q(`INSERT INTO notifications(laboratory_id,id,kind,severity,module,title,body,entity,entity_id,audience_permission)
    VALUES($1,$2,'captura.aprobacion_solicitada','advertencia','orden',$3,'Duda con el color SINTÉTICA','orden',$4,'produccion.supervisar')`, [lab, id, titulo, orden]);
  return id;
}

test('avisos fijos: Coordinación los ve arriba a la derecha hasta leerlos o dejarlos sin leer; Recepción no', {timeout: 180000}, async () => {
  browser = await chromium.launch();
  const sinLeer = await aviso(`Se solicita aprobación SINTÉTICA ${randomUUID().slice(0, 8)}`);
  const leer = await aviso(`Se solicita aprobación SINTÉTICA ${randomUUID().slice(0, 8)}`);
  const coord = await login('coordinador');
  const fijos = coord.page.getByTestId('aviso-fijo');
  await fijos.first().waitFor();
  assert.equal(await fijos.count(), 2);

  const recuadro = id => coord.page.getByTestId('aviso-fijo').filter({hasText: id});
  const tituloDe = async id => (await q('SELECT title FROM notifications WHERE id=$1', [id]))[0].title;
  await recuadro(await tituloDe(sinLeer)).getByTestId('aviso-fijo-sin-leer').click();
  await coord.page.waitForFunction(() => document.querySelectorAll('[data-testid="aviso-fijo"]').length === 1);
  assert.equal((await q('SELECT count(*)::int AS n FROM notification_pin_dismissals WHERE notification_id=$1 AND user_id=$2', [sinLeer, COORDINADOR]))[0].n, 1);
  assert.equal((await q('SELECT count(*)::int AS n FROM notification_reads WHERE notification_id=$1 AND user_id=$2', [sinLeer, COORDINADOR]))[0].n, 0, 'sigue no leído en la campana');

  await recuadro(await tituloDe(leer)).getByTestId('aviso-fijo-leido').click();
  await coord.page.getByTestId('avisos-fijos').waitFor({state: 'detached'});
  assert.equal((await q('SELECT count(*)::int AS n FROM notification_reads WHERE notification_id=$1 AND user_id=$2', [leer, COORDINADOR]))[0].n, 1);

  // Recargar no lo trae de vuelta.
  await coord.page.reload();
  await coord.page.getByRole('button', {name: 'Notificaciones'}).waitFor();
  assert.equal(await coord.page.getByTestId('aviso-fijo').count(), 0);

  const rec = await login('recepcion');
  await rec.page.getByRole('button', {name: 'Notificaciones'}).waitFor();
  const r = await rec.page.evaluate(async () => (await fetch('/api/v1/avisos/fijos')).json());
  assert.equal(r.items.filter(n => n.kind === 'captura.aprobacion_solicitada').length, 0, 'Recepción no tiene produccion.supervisar');
  assert.deepEqual(coord.errores, []);
  assert.deepEqual(rec.errores, []);
});
