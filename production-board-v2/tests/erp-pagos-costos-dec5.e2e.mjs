// DEC-5 (decisión de David del 2026-10-05; docs/ERP-PENDIENTES.md §11.23): recorrido de interfaz con inicio de sesión real en
// Keycloak. De fábrica, Recepción ve Finanzas solo con la nómina y la valuación del inventario, y Coordinación registra el
// destajo sin ver montos. Después el administrador, desde Configuración → Usuarios, le quita «Pagos y costos» a Recepción y se
// lo da a Coordinación: las sesiones abiertas lo reflejan al recargar. Cada paso se comprueba en la base. Deja capturas en
// $ERP_CAPTURAS si se indica.
// MODIFICA datos: solo contra una base de PRUEBA, con el arnés aislado:
//   node dev/erp/entorno-prueba.mjs --caso dec5web --web 3027 --api 3127 -- node --test --test-concurrency=1 tests/erp-pagos-costos-dec5.e2e.mjs
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import {chromium} from 'playwright';
import {abrirModulo, modulosVisibles, abrirVistaInventarios} from './_modulos.mjs';

import {abrirVistaProduccion} from './_produccion.mjs';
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
const RECEPCION = {id: 'a0000000-0000-4000-8000-000000000009', nombre: 'Paola Ríos · Recepción SINTÉTICA'};
const COORDINACION = {id: 'a0000000-0000-4000-8000-000000000002', nombre: 'Luis Torres · Coordinación SINTÉTICO'};
const rolesDe = async id => (await q(`SELECT string_agg(r.label, ', ' ORDER BY r.label) AS r FROM user_roles ur JOIN roles r ON r.id=ur.role_id
  WHERE ur.user_id=$1`, [id]))[0].r;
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
// Comando con la sesión del navegador (su cookie, su CSRF y una clave de operación nueva).
const comando = (page, path, body) => page.evaluate(async ({path, body}) => {
  const s = await (await fetch('/api/v1/session')).json();
  const r = await fetch(`/api/v1${path}`, {method: 'POST', headers: {'Content-Type': 'application/json', 'X-CSRF-Token': s.csrf_token,
    'Idempotency-Key': crypto.randomUUID()}, body: JSON.stringify(body)});
  return {status: r.status, body: await r.json().catch(() => null)};
}, {path, body});
const lectura = (page, path) => page.evaluate(async path => {
  const r = await fetch(`/api/v1${path}`);
  return {status: r.status, body: await r.json().catch(() => null)};
}, path);
// Espera a que terminen las animaciones de los diálogos antes de capturar.
const captura = async (page, nombre) => {if (CAPTURAS) {await page.waitForTimeout(600); await page.screenshot({path: `${CAPTURAS}/${nombre}.png`});}};
const modulos = page => modulosVisibles(page);
async function abrirDestajo(page, unidad) {
  await abrirModulo(page, 'Producción');
  await abrirVistaProduccion(page, 'destajo');
  await page.getByTestId(`unidad-${unidad}`).click();
}
async function hasta(condicion, mensaje) {
  for (let i = 0; i < 50; i++) {
    if (await condicion()) return;
    await new Promise(r => setTimeout(r, 200));
  }
  assert.fail(mensaje);
}

test('DEC-5 en pantalla: quien tiene «Pagos y costos» ve la nómina, Coordinación registra sin montos y el administrador reasigna el rol', async () => {
  // De fábrica nadie lo tiene (David, 2026-12-08): Recepción ve solo Órdenes de trabajo, Logística y Dentistas.
  assert.equal(await rolesDe(RECEPCION.id), 'Atención a clientes', 'de fábrica, Recepción no tiene «Pagos y costos»');
  assert.equal(await rolesDe(COORDINACION.id), 'Coordinación de producción');
  const [{id: PAGOS_ROL}] = await q("SELECT id FROM roles WHERE label='Pagos y costos'");

  // 0. Recepción de fábrica: el menú trae solo Órdenes de trabajo, Logística y Dentistas.
  const rec = await login('recepcion');
  assert.deepEqual((await modulos(rec.page)).filter(m => ['Órdenes de trabajo', 'Producción', 'Logística', 'Inventarios', 'Equipos', 'Finanzas', 'Inteligencia de Negocios', 'Dentistas', 'Configuración'].includes(m)),
    ['Órdenes de trabajo', 'Logística', 'Dentistas'], 'Recepción de fábrica');
  await captura(rec.page, '00-recepcion-de-fabrica');
  // El administrador le da «Pagos y costos» (aquí directo en la base; el cambio por pantalla se prueba en el paso 3).
  await q('INSERT INTO user_roles(laboratory_id,user_id,role_id) SELECT laboratory_id,$1,$2 FROM users WHERE id=$1', [RECEPCION.id, PAGOS_ROL]);
  await rec.page.reload();
  await rec.page.waitForSelector('[data-testid="aviso-entorno"]', {timeout: 30000});

  // 1. Con «Pagos y costos», Recepción: Finanzas solo con la nómina; la valuación del inventario pasó a Inventarios › Valor y reportes (SPEC-FINANZAS D-F5).
  assert.ok((await modulos(rec.page)).includes('Finanzas'), 'con el rol, Recepción ve el módulo Finanzas');
  await abrirModulo(rec.page, 'Finanzas');
  await rec.page.getByRole('heading', {name: 'Nómina productiva'}).waitFor({timeout: 15000});
  await rec.page.getByRole('tab', {name: /Nómina productiva/}).first().waitFor();
  for (const t of ['Cuentas por cobrar', 'Pagos', 'Estados de cuenta', 'Rentabilidad', 'Compras y pagos a proveedores', 'Inventario · valuación', 'Configuración']) {
    assert.equal(await rec.page.getByRole('tab', {name: new RegExp(`^${t}`)}).count(), 0, t);
  }
  assert.equal(await rec.page.getByTestId('finanzas-mas').count(), 0, 'sin «Más»: solo ve la nómina');
  // RF-10: su Resumen trae la nómina por pagar (la cifra que le daba el panel lateral) y ninguna cifra de cobranza.
  await rec.page.getByTestId('abrir-resumen-finanzas').click();
  const resumen = rec.page.getByTestId('finanzas-resumen');
  await resumen.getByText('Nómina por pagar').waitFor({timeout: 15000});
  assert.equal(await resumen.getByText('Saldo por cobrar').count(), 0, 'sin cifras de cuentas por cobrar');
  await rec.page.keyboard.press('Escape');
  await captura(rec.page, '01-recepcion-nomina');
  await abrirModulo(rec.page, 'Inventarios');
  await abrirVistaInventarios(rec.page, 'valor');
  await rec.page.getByTestId('inv-valor-total').waitFor({timeout: 15000});
  await rec.page.getByTestId('val-categorias').waitFor({timeout: 15000});
  await captura(rec.page, '02-recepcion-valuacion');

  // 2. Coordinación: registra el destajo, pero no ve montos (aviso y «Genera pago» sin importes).
  const coord = await login('coordinador');
  const lista = (await lectura(coord.page, '/destajo/unidades')).body;
  assert.equal(lista.montos_visibles, false);
  const unidad = lista.items.find(x => x.destajo.pagables > 0)?.unit_code;
  assert.ok(unidad, 'hay una unidad con destajo pagable');
  await abrirDestajo(coord.page, unidad);
  await coord.page.getByTestId('destajo-sin-montos').waitFor({timeout: 15000});
  await coord.page.locator('[data-testid^="participacion-"]').filter({hasText: 'Genera pago:'}).first().waitFor({timeout: 15000});
  const tarjetas = (await coord.page.locator('[data-testid^="participacion-"]').allInnerTexts()).join('\n');
  assert.doesNotMatch(tarjetas, /\$\s?\d/, 'sin importes en las participaciones');
  await captura(coord.page, '03-coordinacion-destajo-sin-montos');

  // 3. Administración, en Configuración → Usuarios: le quita «Pagos y costos» a Recepción y se lo da a Coordinación.
  const adm = await login('admin-lab');
  await abrirModulo(adm.page, 'Configuración');
  await adm.page.getByRole('complementary').filter({has: adm.page.getByPlaceholder('Buscar configuración…')})
    .getByRole('button', {name: 'Usuarios, roles y permisos', exact: true}).click();
  const usuarios = adm.page.getByRole('region', {name: 'Usuarios del laboratorio'});
  await usuarios.getByText(RECEPCION.nombre).first().waitFor({timeout: 15000});
  const cambiar = async (persona, marcar, nombreCaptura) => {
    await usuarios.getByRole('button', {name: `Acciones de ${persona.nombre}`}).click();
    await adm.page.getByRole('menuitem', {name: 'Gestionar roles…'}).click();
    const dialogo = adm.page.getByRole('dialog');
    const casilla = dialogo.getByRole('checkbox', {name: 'Pagos y costos'});
    assert.equal(await casilla.isChecked(), !marcar);
    await casilla.click();
    await captura(adm.page, nombreCaptura);
    await dialogo.getByRole('button', {name: /Aplicar 1 cambio/}).click();
    await adm.page.waitForFunction(() => !document.querySelector('[role="dialog"]'));
  };
  await cambiar(RECEPCION, false, '04-admin-quita-a-recepcion');
  await hasta(async () => (await rolesDe(RECEPCION.id)) === 'Atención a clientes', 'Recepción sin «Pagos y costos» en la base');
  await cambiar(COORDINACION, true, '05-admin-da-a-coordinacion');
  await hasta(async () => (await rolesDe(COORDINACION.id)) === 'Coordinación de producción, Pagos y costos', 'Coordinación con «Pagos y costos» en la base');
  const [op] = await q("SELECT count(*)::int AS n FROM operations WHERE command='asignarRol' AND actor_id='a0000000-0000-4000-8000-000000000001'");
  assert.ok(op.n >= 2, 'los dos cambios quedan registrados como operaciones del administrador');

  // 4. Coordinación, sin volver a iniciar sesión: al recargar ve los montos.
  await coord.page.reload();
  await coord.page.waitForSelector('[data-testid="aviso-entorno"]', {timeout: 30000});
  await abrirDestajo(coord.page, unidad);
  await coord.page.locator('[data-testid^="participacion-"]').filter({hasText: 'Estimado:'}).first().waitFor({timeout: 15000});
  assert.equal(await coord.page.getByTestId('destajo-sin-montos').count(), 0);
  await captura(coord.page, '06-coordinacion-con-montos');

  // 5. Recepción, sin volver a iniciar sesión: al recargar ya no tiene Finanzas y el servidor le niega la nómina.
  await rec.page.reload();
  await rec.page.waitForSelector('[data-testid="aviso-entorno"]', {timeout: 30000});
  assert.ok(!(await modulos(rec.page)).includes('Finanzas'), 'Recepción ya no ve Finanzas');
  assert.equal((await lectura(rec.page, '/nomina/periodos')).status, 403);
  await captura(rec.page, '07-recepcion-sin-finanzas');

  assert.deepEqual([...rec.errores, ...coord.errores, ...adm.errores], []);
  // Deja los valores de fábrica (nadie con «Pagos y costos») con el comando real del administrador.
  const PAGOS = PAGOS_ROL;
  for (const [u, miembro] of [[RECEPCION.id, false], [COORDINACION.id, false]]) {
    const r = await comando(adm.page, `/configuracion/usuarios/${u}/roles`, {role_id: PAGOS, miembro});
    assert.equal(r.status, 200, JSON.stringify(r.body));
  }
  for (const s of [rec, coord, adm]) await s.context.close();
});
