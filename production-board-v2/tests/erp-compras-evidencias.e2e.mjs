// AUD-86 (decisión de David del 2026-10-08) en pantalla, con inicio de sesión real en Keycloak: quien solo aprueba compras ve y
// descarga las evidencias de la orden de compra en Inventarios › Compras › Órdenes de compra; no tiene «Adjuntar». Almacén crea la
// OC y sube la evidencia con los comandos reales; el rol propio se define y se asigna con los comandos reales (definirRol,
// asignarRol) y, al terminar, Dirección vuelve a su rol de fábrica.
// Con NAVEGADOR=firefox corre en Firefox (el navegador de David).
// MODIFICA datos: solo contra una base de PRUEBA, con el arnés aislado:
//   node dev/erp/entorno-prueba.mjs --caso m85_nav --web 3026 --api 3126 -- node --test --test-concurrency=1 tests/erp-compras-evidencias.e2e.mjs
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import pg from 'pg';
import {chromium, firefox} from 'playwright';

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
const MOTOR = env.NAVEGADOR === 'firefox' ? firefox : chromium;
const db = new pg.Pool({host: '127.0.0.1', port: Number(env.ERP_DB_PORT || 55441), database: DB, user: 'innovatech_owner', password: 'innovatech_local_owner', max: 2});
const q = async (sql, params = []) => (await db.query(sql, params)).rows;
const tag = randomUUID().slice(0, 6).toUpperCase();
const LAB = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const DIRECCION = 'a0000000-0000-4000-8000-000000000008';
const DIRECCION_ROL = 'Dirección (solo lectura)';
const SOLO_APRUEBA = 'Solo aprueba compras · SINTÉTICO';
const PDF = `%PDF-1.4\n% evidencia de prueba SINTETICA AUD-86 ${tag}\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n`;
let browser;
before(async () => {browser = await MOTOR.launch();});
after(async () => {await browser?.close(); await db.end();});

// Sesión del navegador con el registro de errores de página y de toda respuesta de la API con error (4xx/5xx).
async function login(usuario) {
  const context = await browser.newContext({viewport: {width: 1500, height: 950}, locale: 'es-MX', acceptDownloads: true});
  const page = await context.newPage();
  const errores = [], rechazos = [];
  page.on('pageerror', e => errores.push(String(e)));
  page.on('response', r => {
    const u = new URL(r.url());
    if (u.pathname.startsWith('/api/v1/') && r.status() >= 400 && !(r.status() === 401 && u.pathname === '/api/v1/session')) rechazos.push(`${r.status()} ${u.pathname}`);
  });
  await page.goto(`${BASE}/`);
  await page.getByRole('button', {name: 'Iniciar sesión'}).click();
  await page.waitForURL(u => new URL(u).port === OIDC_PORT);
  await page.fill('#username', usuario);
  await page.fill('#password', 'Sintetico-local-123!');
  await page.click('#kc-login');
  await page.waitForURL(u => u.toString().startsWith(BASE));
  await page.waitForSelector('[data-testid="aviso-entorno"]', {timeout: 30000});
  return {context, page, errores, rechazos};
}
// Comando con la sesión del navegador (su cookie, su CSRF y una clave de operación nueva).
const comando = (page, path, body) => page.evaluate(async ({path, body}) => {
  const s = await (await fetch('/api/v1/session')).json();
  const r = await fetch(`/api/v1${path}`, {method: 'POST', headers: {'Content-Type': 'application/json', 'X-CSRF-Token': s.csrf_token,
    'Idempotency-Key': crypto.randomUUID()}, body: JSON.stringify(body)});
  return {status: r.status, body: await r.json().catch(() => null)};
}, {path, body});
// Subida binaria real de /api/v1/archivos con la sesión del navegador.
const subir = (page, id, nombre, contenido) => page.evaluate(async ({id, nombre, contenido}) => {
  const s = await (await fetch('/api/v1/session')).json();
  const r = await fetch(`/api/v1/archivos?entidad=orden_compra&id=${id}&nombre=${encodeURIComponent(nombre)}&visibilidad=interna`, {method: 'POST',
    headers: {'Content-Type': 'application/octet-stream', 'X-CSRF-Token': s.csrf_token, 'Idempotency-Key': crypto.randomUUID()},
    body: new TextEncoder().encode(contenido)});
  return {status: r.status, body: await r.json().catch(() => null)};
}, {id, nombre, contenido});
const ok = (r, status = 200) => {assert.equal(r.status, status, JSON.stringify(r.body)); return r.body;};
const rolId = async label => (await q('SELECT id FROM roles WHERE laboratory_id=$1 AND label=$2', [LAB, label]))[0]?.id ?? null;
const rolesDe = async userId => (await q('SELECT r.label FROM user_roles ur JOIN roles r ON r.id=ur.role_id WHERE ur.user_id=$1', [userId])).map(r => r.label).sort();
// Deja al usuario exactamente con `labels`: agrega los que faltan y quita los demás con asignarRol.
async function fijarRoles(adm, userId, labels) {
  const actuales = await q('SELECT r.id FROM user_roles ur JOIN roles r ON r.id=ur.role_id WHERE ur.user_id=$1', [userId]);
  const deseados = [];
  for (const l of labels) {
    const id = await rolId(l);
    assert.ok(id, `existe el rol ${l}`);
    deseados.push(id);
  }
  for (const id of deseados.filter(id => !actuales.some(a => a.id === id))) ok(await comando(adm.page, `/configuracion/usuarios/${userId}/roles`, {role_id: id, miembro: true}));
  for (const {id} of actuales.filter(a => !deseados.includes(a.id))) ok(await comando(adm.page, `/configuracion/usuarios/${userId}/roles`, {role_id: id, miembro: false}));
  assert.deepEqual(await rolesDe(userId), [...labels].sort());
}

test('AUD-86 · con solo «aprobar compras», el detalle de la OC muestra sus evidencias y las descarga, sin «Adjuntar»', async () => {
  assert.deepEqual(await rolesDe(DIRECCION), [DIRECCION_ROL], 'de fábrica, Dirección solo tiene su rol');
  const adm = await login('admin-lab');
  try {
    if (!(await rolId(SOLO_APRUEBA))) ok(await comando(adm.page, '/configuracion/roles', {label: SOLO_APRUEBA, permisos: ['inventario.aprobar_compras']}), 201);
    // Almacén crea la OC (sin precio) y le adjunta la evidencia.
    const [sku] = await q("SELECT id FROM skus WHERE laboratory_id=$1 AND code='SKU-COLORANTE'", [LAB]);
    const [w] = await q("SELECT id FROM warehouses WHERE laboratory_id=$1 AND code='ALMACEN-PRINCIPAL'", [LAB]);
    const [prov] = await q('SELECT id FROM inventory_suppliers WHERE laboratory_id=$1 AND active ORDER BY code LIMIT 1', [LAB]);
    const alm = await login('almacen');
    const oc = ok(await comando(alm.page, '/inventario/compras/ordenes', {supplier_id: prov.id, warehouse_id: w.id, lines: [{sku_id: sku.id, quantity: '3'}],
      notes: `AUD-86 e2e ${tag}`}), 201);
    const nombre = `cotizacion-${tag}.pdf`;
    ok(await subir(alm.page, oc.purchase_order_id, nombre, PDF), 201);
    await alm.context.close();

    // Dirección con solo «aprobar compras»: abre la OC y ve la evidencia; la descarga con el mismo contenido; no puede adjuntar.
    await fijarRoles(adm, DIRECCION, [SOLO_APRUEBA]);
    const ap = await login('direccion');
    await ap.page.getByRole('heading', {name: 'Inventarios', exact: true, level: 1}).waitFor({timeout: 15000});
    await ap.page.getByTestId('inv-compras-ordenes').click();
    const buscar = ap.page.locator('input[placeholder="Buscar OC o proveedor…"]');
    await buscar.waitFor({timeout: 15000});
    await buscar.fill(oc.folio);
    await ap.page.getByTestId('inv-oc-item').filter({hasText: oc.folio}).first().click();
    const evidencias = ap.page.getByText('Evidencias (1)');
    await evidencias.waitFor({timeout: 15000});
    const caja = ap.page.locator('div.rounded-lg', {has: evidencias}).last();
    await caja.getByText(nombre).waitFor();
    assert.equal(await caja.getByRole('button', {name: 'Adjuntar'}).count(), 0, 'sin «Adjuntar»');
    assert.equal(await caja.getByText('Sin permiso para ver evidencias.').count(), 0);
    const [descarga] = await Promise.all([ap.page.waitForEvent('download'), caja.locator('li', {hasText: nombre}).getByRole('button').click()]);
    assert.equal(descarga.suggestedFilename(), nombre);
    assert.equal(await readFile(await descarga.path(), 'latin1'), PDF);
    // Por la API tampoco sube (403): subir sigue con comprar o recibir.
    const r = await subir(ap.page, oc.purchase_order_id, `otra-${tag}.pdf`, PDF);
    assert.equal(r.status, 403, JSON.stringify(r.body));
    assert.deepEqual(ap.rechazos, ['403 /api/v1/archivos'], 'el único rechazo es la subida de la prueba');
    assert.deepEqual(ap.errores, []);
    await ap.context.close();
  } finally {
    await fijarRoles(adm, DIRECCION, [DIRECCION_ROL]);
    await adm.context.close();
  }
});
