// El portal sobre un laboratorio RECIÉN INSTALADO (npm run instalar: sin catálogo, clientes, ajustes ni datos de ejemplo),
// como lo verá el laboratorio real el primer día. El primer administrador entra con su cuenta del proveedor OIDC, ve los 9
// roles propuestos y recorre todos los módulos y sus pestañas sin errores de página ni de la API. La única respuesta de
// error admitida es 409 CONFIGURACION_PENDIENTE, que la pantalla informa (falta un ajuste que solo da el laboratorio).
// AUD-47 (David, 2026-10-07): en Configuración › Notificaciones ve una regla por cada tipo de aviso que emite el código, con su
// nombre, y las ajusta (canal, correo y destinatario); los avisos dirigidos y el que emite la base muestran su destinatario fijo.
// AUD-61: «Compra por aprobar» y «OC aprobada» son dos filas, cada una con su destinatario.
// Solo con el arnés en modo instalación:
//   node dev/erp/entorno-prueba.mjs --caso instalacion --web 3022 --api 3122 --instalar -- node --test tests/instalacion.e2e.mjs
// Con NAVEGADOR=firefox corre en Firefox (H-117).
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import {chromium, firefox} from 'playwright';
import {abrirModulo, modulosVisibles} from './_modulos.mjs';
import {CATALOGO_AVISOS} from '../apps/api/src/avisos-catalogo.js';

const env = process.env;
const DB = env.ERP_DB_NAME || '';
if (!/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(DB)) throw new Error('Exige ERP_DB_NAME=innovatech_erp_local_test_<caso> (nunca la base de trabajo).');
if (!/^302[1-9]$/.test(env.ERP_WEB_PORT ?? '')) throw new Error('Exige ERP_WEB_PORT 3021–3029 (la web del arnés aislado).');
const BASE = `http://127.0.0.1:${env.ERP_WEB_PORT}`;
const OIDC_PORT = String(env.ERP_OIDC_PORT || 58091);
const db = new pg.Pool({host: '127.0.0.1', port: Number(env.ERP_DB_PORT || 55441), database: DB, user: 'innovatech_owner', password: 'innovatech_local_owner', max: 2});
const q = async (sql, params = []) => (await db.query(sql, params)).rows;
const PESTANAS = '[role="tab"], [data-tab], [data-testid="barra-pestanas-inventarios"] [data-testid^="inv-tab-"], nav[aria-label="Categorías de configuración"] button';
let browser;
before(async () => {
  const [{usuarios, catalogo}] = await q('SELECT (SELECT count(*) FROM users WHERE system_kind IS NULL)::int AS usuarios,(SELECT count(*) FROM catalog_items)::int AS catalogo');
  if (usuarios !== 1 || catalogo !== 0) throw new Error('Esta suite exige un laboratorio recién instalado: arnés con --instalar.');
  browser = await (env.NAVEGADOR === 'firefox' ? firefox : chromium).launch();
});
after(async () => {await browser?.close(); await db.end();});

// Cada módulo carga su código y sus datos al abrirlo: en el CI, más lento que en local, una espera fija contaba las pestañas antes
// de que el módulo terminara de pintarse (11 o 29 en lugar de más de 50). Se espera a que el número de pestañas deje de cambiar
// durante 1,5 s (máximo 20 s); un módulo sin pestañas devuelve 0 tras esos 20 s.
async function pestanasEstables(page, tabs) {
  const fin = Date.now() + 20000;
  let previo = -1, desde = Date.now();
  for (;;) {
    const n = await tabs.count();
    if (n !== previo) { previo = n; desde = Date.now(); }
    else if (n > 0 && Date.now() - desde >= 1500) return n;
    if (Date.now() > fin) return n;
    await page.waitForTimeout(250);
  }
}

test('primer administrador: entra, ve los roles propuestos y recorre todo el portal sin errores', {timeout: 600000}, async () => {
  const context = await browser.newContext({viewport: {width: 1500, height: 950}, locale: 'es-MX'});
  const page = await context.newPage();
  const problemas = [], pendientes = [];
  let lugar = 'inicio de sesión';
  page.on('pageerror', e => problemas.push(`${lugar} · ${e.message}`));
  page.on('response', r => {
    const u = new URL(r.url());
    if (!u.pathname.startsWith('/api/v1/') || r.status() < 400) return;
    if (r.status() === 401 && u.pathname === '/api/v1/session' && lugar === 'inicio de sesión') return;
    const donde = lugar;
    pendientes.push(r.json().catch(() => ({})).then(b => {
      if (r.status() !== 409 || b.code !== 'CONFIGURACION_PENDIENTE') problemas.push(`${donde} · ${r.status()} ${u.pathname} ${b.code ?? ''}`);
    }));
  });

  await page.goto(`${BASE}/`);
  await page.getByTestId('aviso-entorno-inicio').waitFor();
  await page.getByRole('button', {name: 'Iniciar sesión'}).click();
  await page.waitForURL(u => new URL(u).port === OIDC_PORT);
  await page.fill('#username', 'admin-lab');
  await page.fill('#password', 'Sintetico-local-123!');
  await page.click('#kc-login');
  await page.waitForURL(u => u.toString().startsWith(BASE));
  await page.getByTestId('aviso-entorno').waitFor({timeout: 30000});
  const sesion = await page.evaluate(() => fetch('/api/v1/session').then(r => r.json()));
  assert.equal(sesion.display_name, 'Administración de prueba');
  assert.deepEqual(sesion.roles, ['Administración del laboratorio']);
  assert.equal(sesion.environment, 'desarrollo');
  const roles = await page.evaluate(() => fetch('/api/v1/configuracion/roles').then(r => r.json()));
  assert.equal(roles.items.length, 11);
  assert.equal(roles.items.filter(r => r.label.endsWith(' · propuesta')).length, 10, 'los 10 roles propuestos, rotulados');

  const nav = page.locator('nav[aria-label="Módulos principales"]');
  await nav.getByRole('button').first().waitFor({timeout: 20000});
  const modulos = await modulosVisibles(page);
  assert.equal(modulos.length, 9, `los 9 módulos: ${modulos.join(', ')}`);
  let recorridas = 0;
  for (const modulo of modulos) {
    lugar = modulo;
    await abrirModulo(page, modulo);
    const tabs = page.locator(PESTANAS);
    const n = await pestanasEstables(page, tabs);
    for (let i = 0; i < n; i++) {
      const nombre = (await tabs.nth(i).innerText()).replace(/\s+/g, ' ').trim();
      lugar = `${modulo} › ${nombre}`;
      // Producción, Equipos, Logística e Inventarios guardan sus vistas secundarias en «Más» (SPEC-PRODUCCION RP-01, SPEC-EQUIPOS,
      // SPEC-LOGISTICA, SPEC-INVENTARIOS RI-01; también Finanzas, Inteligencia y Dentistas): se abre el menú del módulo antes de elegirlas.
      if (!(await tabs.nth(i).isVisible())) {
        const mas = page.getByTestId('produccion-mas').or(page.getByTestId('equipos-mas')).or(page.getByTestId('logistica-mas')).or(page.getByTestId('inventarios-mas')).or(page.getByTestId('finanzas-mas')).or(page.getByTestId('inteligencia-mas')).or(page.getByTestId('dentistas-mas'));
        if (await mas.first().isVisible().catch(() => false)) await mas.first().click();
      }
      await tabs.nth(i).click();
      await page.waitForTimeout(700);
      assert.equal(await nav.count(), 1, `${lugar}: el tablero sigue en pie`);
      recorridas += 1;
    }
  }
  await Promise.all(pendientes);
  assert.ok(recorridas > 50, `pestañas recorridas: ${recorridas}`);
  assert.deepEqual(problemas, []);
  // Producción › Capacidad sin estaciones: explica qué configurar en lugar de caerse.
  await abrirModulo(page, 'Producción');
  await page.locator('[data-tab="capacidad"], [role="tab"]').filter({hasText: 'Capacidad'}).first().click();
  await page.getByTestId('capacidad-sin-estaciones').waitFor();
  await context.close();
});

test('AUD-47: Configuración › Notificaciones lista una regla por cada tipo de aviso que emite el código y deja ajustarlas', {timeout: 300000}, async () => {
  const context = await browser.newContext({viewport: {width: 1500, height: 950}, locale: 'es-MX'});
  const page = await context.newPage();
  const problemas = [];
  page.on('pageerror', e => problemas.push(e.message));
  await page.goto(`${BASE}/`);
  await page.getByRole('button', {name: 'Iniciar sesión'}).click();
  await page.waitForURL(u => new URL(u).port === OIDC_PORT);
  await page.fill('#username', 'admin-lab');
  await page.fill('#password', 'Sintetico-local-123!');
  await page.click('#kc-login');
  await page.waitForURL(u => u.toString().startsWith(BASE));
  await page.getByTestId('aviso-entorno').waitFor({timeout: 30000});
  const regla = async kind => (await q('SELECT panel,email,audience_permission FROM notification_rules WHERE kind=$1', [kind]))[0];

  await abrirModulo(page, 'Configuración');
  await page.getByRole('complementary').filter({has: page.getByPlaceholder('Buscar configuración…')}).getByRole('button', {name: 'Notificaciones', exact: true}).click();
  const eventos = page.getByRole('region', {name: 'Eventos que generan aviso'});
  const filas = eventos.locator('tbody tr');
  await filas.first().waitFor({timeout: 15000});
  const tipos = Object.keys(CATALOGO_AVISOS);
  assert.equal(await filas.count(), tipos.length, 'una fila por tipo de aviso del catálogo');
  // Cada fila: el código del tipo y un nombre legible; panel encendido y correo apagado (lo de hoy).
  for (const kind of tipos) {
    const fila = eventos.locator('tbody tr', {has: page.getByText(kind, {exact: true})});
    assert.equal(await fila.count(), 1, kind);
    const nombre = (await fila.locator('td').first().innerText()).replace(kind, '').trim();
    assert.ok(nombre.length > 3, `${kind}: con nombre («${nombre}»)`);
    const [panel, correo] = await fila.getByRole('switch').all();
    assert.deepEqual([await panel.getAttribute('aria-checked'), await correo.getAttribute('aria-checked')], ['true', 'false'], kind);
    // Destinatario: fijo para los dirigidos y el de la base; selector con la audiencia de fábrica para los demás.
    const t = CATALOGO_AVISOS[kind];
    if (t.dirigido || t.base) {
      assert.equal(await fila.locator(`[data-destinatario-fijo="${kind}"]`).count(), 1, `${kind}: destinatario fijo`);
      assert.equal(await fila.locator('select').count(), 0, `${kind}: sin selector`);
    } else {
      assert.equal(await fila.locator('select').inputValue(), t.audiencia ?? '', `${kind}: audiencia de fábrica`);
    }
  }
  // AUD-61: «Compra por aprobar» y «OC aprobada» son dos filas, cada una con su nombre y su destinatario de fábrica (comprobado arriba),
  // y ya no hay nota de dos audiencias.
  for (const [kind, nombre] of [['inventario.compra', 'Compra por aprobar (solicitud u orden de compra)'], ['inventario.oc_aprobada', 'OC aprobada, lista para enviarse al proveedor']]) {
    const fila = eventos.locator('tbody tr', {has: page.getByText(kind, {exact: true})});
    assert.equal((await fila.locator('td').first().innerText()).replace(kind, '').trim(), nombre, kind);
  }
  assert.equal(await eventos.locator('[data-nota-aviso]').count(), 0, 'sin notas de varias audiencias');
  assert.match(await eventos.locator('[data-destinatario-fijo="destajo.cuarentena"]').innerText(), /Destajo · Registrar \(lo genera el sistema al registrar una salida/);
  await eventos.locator('[data-destinatario-fijo="destajo.cuarentena"]').scrollIntoViewIfNeeded();
  if (process.env.ERP_CAPTURAS) await page.screenshot({path: `${process.env.ERP_CAPTURAS}/instalacion-avisos.png`});

  // Se ajustan como cualquier regla: correo de «Orden aprobada» y destinatario de «Saldo vencido», con revisión, y se dejan como estaban.
  await eventos.getByRole('switch', {name: 'Correo: Orden aprobada', exact: true}).click();
  await page.locator('[data-sonner-toast]').getByText('Regla de aviso actualizada').first().waitFor();
  assert.deepEqual(await regla('orden.aprobada'), {panel: true, email: true, audience_permission: 'produccion.leer'});
  await eventos.getByLabel('Destinatario de Saldo vencido', {exact: true}).selectOption('finanzas.cobranza');
  await page.waitForFunction(() => document.querySelectorAll('[data-sonner-toast]').length > 0);
  for (let i = 0; i < 50 && (await regla('finanzas.vencido')).audience_permission !== 'finanzas.cobranza'; i++) await page.waitForTimeout(200);
  assert.equal((await regla('finanzas.vencido')).audience_permission, 'finanzas.cobranza');
  await eventos.getByRole('switch', {name: 'Correo: Orden aprobada', exact: true}).click();
  for (let i = 0; i < 50 && (await regla('orden.aprobada')).email; i++) await page.waitForTimeout(200);
  await eventos.getByLabel('Destinatario de Saldo vencido', {exact: true}).selectOption('finanzas.leer');
  for (let i = 0; i < 50 && (await regla('finanzas.vencido')).audience_permission !== 'finanzas.leer'; i++) await page.waitForTimeout(200);
  assert.deepEqual([await regla('orden.aprobada'), await regla('finanzas.vencido')],
    [{panel: true, email: false, audience_permission: 'produccion.leer'}, {panel: true, email: false, audience_permission: 'finanzas.leer'}]);
  assert.deepEqual((await q("SELECT count(*)::int AS n FROM audit_entries WHERE action='regla_aviso_actualizada'"))[0].n, 4, 'cada cambio en la bitácora');
  assert.deepEqual(problemas, []);
  await context.close();
});
