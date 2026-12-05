// INV-11 (David, 2026-10-06): el conteo desde Almacén móvil sigue el ajuste «Conteo ciego». Con el ajuste encendido, quien
// cuenta no ve la existencia del sistema (ni su valor ni la diferencia) antes de enviar, y el conteo se guarda como ciego;
// con el ajuste apagado, la pantalla muestra la cifra como siempre. El ajuste se cambia con el comando real de
// Configuración (como Administración) y se repone al terminar.
// MODIFICA datos: solo contra una base de PRUEBA, con el arnés aislado:
//   node dev/erp/entorno-prueba.mjs --caso conteo_movil --web 3022 --api 3122 -- node --test --test-concurrency=1 tests/erp-conteo-movil.e2e.mjs
// Con NAVEGADOR=firefox corre en Firefox (H-117).
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import {chromium, firefox} from 'playwright';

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
const MOTOR = env.NAVEGADOR === 'firefox' ? firefox : chromium;
before(async () => {browser = await MOTOR.launch();});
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
// Cambia el ajuste con el comando de Configuración, desde la sesión de Administración (CSRF de su propia sesión).
async function conteoCiego(page, valor) {
  const r = await page.evaluate(async v => {
    const s = await fetch('/api/v1/session').then(x => x.json());
    const cur = await fetch('/api/v1/configuracion/ajustes/inventario.conteos').then(x => x.json());
    const res = await fetch('/api/v1/configuracion/ajustes/inventario.conteos', {method: 'POST', headers: {'Content-Type': 'application/json', 'X-CSRF-Token': s.csrf_token, 'Idempotency-Key': crypto.randomUUID()},
      body: JSON.stringify({expected_revision: cur.revision, payload: {...cur.payload, conteo_ciego: v}, reason: 'Prueba de conteo ciego en el móvil'})});
    return {status: res.status, body: await res.text()};
  }, valor);
  assert.equal(r.status, 200, r.body);
}
async function abrirLote(page, codigo) {
  await abrirModulo(page, 'Inventarios');
  await abrirVistaInventarios(page, 'movil');
  await page.getByTestId('inv-movil-codigo').fill(codigo);
  await page.getByTestId('inv-movil-codigo').press('Enter');
  const lote = page.getByTestId('inv-movil-lote').first();
  if (await lote.isVisible({timeout: 3000}).catch(() => false)) await lote.click();
  await page.getByTestId('inv-movil-posicion').waitFor();
}

test('con «Conteo ciego» quien cuenta en el móvil no ve la existencia antes de enviar y el conteo se guarda ciego', async () => {
  // Un lote con existencia en un solo almacén y sin conteo en curso.
  const [p] = await q(`SELECT l.code AS lote,b.on_hand::text AS saldo,b.lot_id FROM stock_balances b JOIN stock_lots l ON (l.laboratory_id,l.id)=(b.laboratory_id,b.lot_id)
    WHERE b.on_hand>0 AND (SELECT count(*) FROM stock_balances x WHERE x.lot_id=b.lot_id AND x.on_hand>0)=1
      AND NOT EXISTS(SELECT 1 FROM inventory_count_lines cl JOIN inventory_counts k ON (k.laboratory_id,k.id)=(cl.laboratory_id,cl.count_id)
        WHERE cl.lot_id=b.lot_id AND k.status IN ('abierto','en_revision'))
    ORDER BY l.code LIMIT 1`);
  assert.ok(p, 'la semilla tiene un lote con existencia en un solo almacén');
  const adm = await login('admin-lab');
  const alm = await login('almacen');
  try {
    // Ajuste apagado: la cifra del sistema se ve, como hasta ahora.
    await conteoCiego(adm.page, false);
    await abrirLote(alm.page, p.lote);
    assert.notEqual((await alm.page.getByTestId('inv-movil-sistema').innerText()).trim(), '—');
    assert.equal(await alm.page.getByTestId('inv-movil-ciego').count(), 0);

    // Ajuste encendido: ni la cifra, ni el aviso de diferencia antes de enviar.
    await conteoCiego(adm.page, true);
    await alm.page.reload();
    await alm.page.waitForSelector('[data-testid="aviso-entorno"]');
    await abrirLote(alm.page, p.lote);
    assert.equal((await alm.page.getByTestId('inv-movil-sistema').innerText()).trim(), '—');
    await alm.page.getByTestId('inv-movil-ciego').waitFor();
    await alm.page.getByTestId('inv-movil-contado').fill(String(Number(p.saldo) + 1));
    assert.equal(await alm.page.getByText(/Diferencia aproximada/).count(), 0, 'sin diferencia previa');
    await alm.page.getByTestId('inv-movil-confirmar').click();
    // Al registrarse, la tarjeta del lote se cierra (la pantalla queda lista para el siguiente).
    await alm.page.getByTestId('inv-movil-posicion').waitFor({state: 'detached', timeout: 15000});
    const [k] = await q(`SELECT k.blind,k.scope FROM inventory_counts k JOIN inventory_count_lines cl ON (cl.laboratory_id,cl.count_id)=(k.laboratory_id,k.id)
      WHERE cl.lot_id=$1 ORDER BY k.created_at DESC LIMIT 1`, [p.lot_id]);
    assert.deepEqual(k, {blind: true, scope: 'movil'});
    assert.deepEqual([...adm.errores, ...alm.errores], []);
  } finally {
    await conteoCiego(adm.page, false);
    await adm.context.close(); await alm.context.close();
  }
});
