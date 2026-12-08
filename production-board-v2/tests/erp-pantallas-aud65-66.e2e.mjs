// AUD-65 y AUD-66 (decisiones de David del 2026-10-07) en pantalla, con inicio de sesión real en Keycloak. Los roles se asignan con
// los comandos reales del administrador (asignarRol; definirRol para los roles propios de la prueba) y al terminar cada usuario
// vuelve a sus roles de fábrica:
//  · AUD-65: un botón que lleva a otra pestaña o módulo solo se muestra si la persona puede abrirla. Dirección (lee el inventario,
//    sin permiso de compras ni «Pagos y costos») no ve «Ver compras» ni «Ver en Inventarios» (Valor) en Inteligencia › Inventario/
//    Compras, ni «Compras en Inventarios» en Finanzas › Compras y CxP; sí «Ver reorden» y «Ver proveedores». Con «Pagos y costos»
//    los ve y cada uno abre su pestaña (Valor, Compras). Atención a clientes (lee Órdenes, no Producción) no ve «Ver tablero de
//    producción» ni «Ver en producción», y los indicadores de la barra ejecutiva no son enlaces; Coordinación sí. En Inteligencia ›
//    Hoy › Cartera vencida, «Ir a Finanzas» abre el Resumen de Finanzas a Dirección; a quien ve la cartera con la economía de
//    órdenes y entra a Finanzas solo por «Pagos y costos» (caería en Nómina productiva) no se le ofrece.
//  · AUD-66: quien solo tiene «Pagos y costos» abre en Finanzas › Nómina productiva sin botón de volver; en otra pestaña o en otro
//    módulo el botón dice «Inicio» y la regresa a Nómina productiva; «Mi cuenta › Volver», también. Con un módulo antes de
//    Inventarios (Logística, orden de la barra del 2026-12-03), su inicio es Logística. Quien ve Órdenes sigue viendo «Órdenes».
// Con NAVEGADOR=firefox corre en Firefox (el navegador de David).
// MODIFICA datos: solo contra una base de PRUEBA, con el arnés aislado:
//   node dev/erp/entorno-prueba.mjs --caso j65_nav --web 3024 --api 3124 -- node --test --test-concurrency=1 tests/erp-pantallas-aud65-66.e2e.mjs
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {chromium, firefox} from 'playwright';
import {abrirModulo, esperarVistaInventarios, tieneModulo, abrirVistaFinanzas, abrirVistaInventarios, barraFinanzas, esperarVistaFinanzas, abrirVistaInteligencia} from './_modulos.mjs';

import {BUSCAR_ORDENES} from './_produccion.mjs';
import {darPagosYCostos, quitarPagosYCostos} from './_pagos-costos.mjs';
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
const LAB = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const RECEPCION = 'a0000000-0000-4000-8000-000000000009', DIRECCION = 'a0000000-0000-4000-8000-000000000008';
const PAGOS_Y_COSTOS = 'Pagos y costos', DIRECCION_ROL = 'Dirección', ATENCION = 'Atención a clientes';
let browser;
// Recepción ya no trae «Pagos y costos» de fábrica (David, 2026-12-08): esta prueba se lo da como lo haría el administrador.
before(async () => { await darPagosYCostos(db);browser = await MOTOR.launch();});
after(async () => { await quitarPagosYCostos(db);await browser?.close(); await db.end();});

// Sesión del navegador con el registro de errores de página y de toda respuesta de la API con error (4xx/5xx).
async function login(usuario) {
  const context = await browser.newContext({viewport: {width: 1500, height: 950}, locale: 'es-MX'});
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
const lectura = (page, path) => page.evaluate(async p => {
  const r = await fetch(`/api/v1${p}`);
  return {status: r.status, body: await r.json().catch(() => null)};
}, path);
const ok = (r, status = 200) => {assert.equal(r.status, status, JSON.stringify(r.body)); return r.body;};
// Finanzas ya no tiene renglón de título (SPEC-FINANZAS RF-03): su barra de vistas es la señal de que el módulo está abierto.
const titulo = (page, nombre) => nombre === 'Finanzas' ? barraFinanzas(page) : page.getByRole('heading', {name: nombre, exact: true, level: 1});
const irModulo = async (page, nombre) => {
  await abrirModulo(page, nombre, {exact: false});
  await titulo(page, nombre).waitFor({timeout: 15000});
};
// AUD-66 quedó anulada (David, 2026-12-05, A5): ya no hay botón «← Inicio/Órdenes»; el logo lleva a la pantalla de inicio del perfil.
const botonVolver = page => page.getByTestId('modulo-volver');
const logo = page => page.locator('[data-testid^="logo-inicio"]:visible').first();
// La vista de Inventarios abierta (barra: aria-current; subvista: aria-pressed) a partir del testid anterior de su pestaña.
const seleccionada = (page, testId) => esperarVistaInventarios(page, testId.replace(/^inv-tab-/, ''));
// Clic que se repite hasta que la pantalla responde: el encabezado de Finanzas cambia de alto al llegar sus contadores y un clic
// en ese instante puede caer fuera de la pestaña (pasó en Firefox).
async function hastaQue(page, accion, condicion, mensaje) {
  for (let i = 0; i < 5; i++) {
    await accion();
    try {
      await page.waitForFunction(condicion.fn, condicion.arg, {timeout: 3000});
      return;
    } catch {}
  }
  assert.fail(mensaje);
}

// ── Roles con los comandos reales de Administración ─────────────────────────────────────────────────────────────────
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
// Rol propio de la prueba (definirRol); si ya existe, se reutiliza.
async function rolPropio(adm, label, permisos) {
  if (await rolId(label)) return;
  ok(await comando(adm.page, '/configuracion/roles', {label, permisos}), 201);
}

// Inteligencia › Áreas › Inventario: cuántos botones «Ir a Inventarios» hay (los enlaces por sección Ver reorden, Ver compras, etc. se retiraron con SPEC-INTELIGENCIA).
const ENLACES = ['Ir a Inventarios'];
async function enlacesInventario(page) {
  await abrirVistaInteligencia(page, 'areas');
  const tarjeta = page.locator('[data-area="inventario"]');
  await tarjeta.waitFor({timeout: 20000});
  await tarjeta.locator('[data-kpi]').first().waitFor({timeout: 20000});
  const r = {};
  for (const e of ENLACES) r[e] = await tarjeta.getByRole('button', {name: e, exact: true}).count();
  return r;
}
// Finanzas › Compras y pagos a proveedores › Órdenes de compra, con su barra de búsqueda cargada.
async function comprasFinanzas(page) {
  await irModulo(page, 'Finanzas');
  await abrirVistaFinanzas(page, 'compras');
  await hastaQue(page, () => page.getByRole('tab', {name: 'Órdenes de compra', exact: true}).click(),
    {fn: () => Boolean(document.querySelector('input[placeholder="Buscar orden de compra o proveedor…"]')), arg: null}, 'Órdenes de compra muestra su barra de búsqueda');
}

// Rol de prueba sin costos, compras ni cuentas por pagar: desde la respuesta 42 (2026-10-22) Administración y Dirección traen todo, así que
// el actor «solo lee» es Calidad con este rol, que el administrador asignaría por usuario; se retira al terminar.
async function conRolSoloLectura(permisos, fn) {
  const rol = randomUUID(), usuario = 'a0000000-0000-4000-8000-000000000004';
  await q('INSERT INTO roles(laboratory_id,id,label) VALUES($1,$2,$3)', [LAB, rol, `Solo lectura ${rol.slice(0, 6)} · SINTÉTICO`]);
  for (const p of permisos) await q("INSERT INTO role_permissions(id,laboratory_id,role_id,permission,scope,dentist_id) VALUES($1,$2,$3,$4,'laboratorio',NULL)", [randomUUID(), LAB, rol, p]);
  await q('INSERT INTO user_roles(laboratory_id,user_id,role_id) VALUES($1,$2,$3)', [LAB, usuario, rol]);
  try {return await fn();} finally {
    await q('DELETE FROM user_roles WHERE laboratory_id=$1 AND role_id=$2', [LAB, rol]);
    await q('DELETE FROM role_permissions WHERE laboratory_id=$1 AND role_id=$2', [LAB, rol]);
    await q('DELETE FROM roles WHERE laboratory_id=$1 AND id=$2', [LAB, rol]);
  }
}

test('AUD-65 · Administración no ve «Ir a Inventarios» (Áreas) ni «Compras en Inventarios» si no puede abrir esas pestañas; Dirección, que trae «Pagos y costos» (respuesta 42, 2026-10-22), los ve y cada uno abre la suya', async () => {
  assert.deepEqual(await rolesDe(DIRECCION), [DIRECCION_ROL], 'de fábrica, Dirección solo tiene su rol');
  const adm = await login('admin-lab');
  try {
    // 1. Rol de prueba: lee el inventario, pero no ve costos (Administración ya trae todo).
    await conRolSoloLectura(['inventario.leer', 'inteligencia.leer', 'finanzas.leer'], async () => {
    const dir = await login('calidad');
    const caps = ok(await lectura(dir.page, '/session')).lab_capabilities;
    assert.ok(caps.includes('inventario.leer') && !caps.some(p => ['inventario.comprar', 'inventario.costos', 'inventario.aprobar_compras'].includes(p)));
    await irModulo(dir.page, 'Inteligencia de Negocios');
    assert.deepEqual(await enlacesInventario(dir.page), {'Ir a Inventarios': 1});
    // «Ir a Inventarios» abre el módulo.
    await dir.page.locator('[data-area="inventario"]').getByRole('button', {name: 'Ir a Inventarios', exact: true}).click();
    await titulo(dir.page, 'Inventarios').waitFor({timeout: 15000});
    // En Inventarios ve la vista Compras, pero solo con «Por reordenar» y «Proveedores» (SPEC-INVENTARIOS RI-05); no ve solicitudes,
    // órdenes de compra ni Valor: por eso los enlaces «Ver compras» y «Ver en Inventarios» no se ofrecían.
    assert.equal(await dir.page.getByTestId('inv-tab-compras').count(), 1);
    await abrirVistaInventarios(dir.page, 'compras');
    await esperarVistaInventarios(dir.page, 'compras');
    assert.equal(await dir.page.getByTestId('inv-compras-solicitudes').count(), 0);
    assert.equal(await dir.page.getByTestId('inv-compras-ordenes').count(), 0);
    assert.equal(await dir.page.getByTestId('inv-tab-reorden').count(), 1);
    assert.equal(await dir.page.getByTestId('inv-tab-proveedores').count(), 1);
    assert.equal(await dir.page.getByTestId('inv-tab-valor').count(), 0);
    await comprasFinanzas(dir.page);
    assert.equal(await dir.page.getByRole('button', {name: /Compras en Inventarios/}).count(), 0, 'Finanzas › Compras y pagos a proveedores sin «Compras en Inventarios»');
    assert.deepEqual(dir.errores, []);
    await dir.context.close();
    });

    // 2. Dirección ya trae «Pagos y costos» con su rol: abre Compras y Valor, y ve los tres enlaces.
    const con = await login('direccion');
    await irModulo(con.page, 'Inteligencia de Negocios');
    assert.deepEqual(await enlacesInventario(con.page), {'Ir a Inventarios': 1});
    await con.page.locator('[data-area="inventario"]').getByRole('button', {name: 'Ir a Inventarios', exact: true}).click();
    await titulo(con.page, 'Inventarios').waitFor({timeout: 15000});
    await abrirVistaInventarios(con.page, 'compras');
    await esperarVistaInventarios(con.page, 'compras');
    await comprasFinanzas(con.page);
    await con.page.getByRole('button', {name: /Compras en Inventarios/}).click();
    await titulo(con.page, 'Inventarios').waitFor({timeout: 15000});
    await seleccionada(con.page, 'inv-tab-compras');
    assert.deepEqual(con.errores, []);
    await con.context.close();
  } finally {
    await fijarRoles(adm, DIRECCION, [DIRECCION_ROL]);
    await adm.context.close();
  }
});

test('AUD-65 · sin Producción no hay «Ver tablero de producción» ni «Ver en producción»; Coordinación sí, y en Producción la barra ejecutiva enlaza', async () => {
  const barra = page => page.locator('[role="region"][aria-label="Barra ejecutiva de flujo"]');
  const revisar = async (page) => {
    await page.getByPlaceholder(BUSCAR_ORDENES).waitFor({timeout: 20000});
    const tablero = await page.getByRole('button', {name: 'Ver tablero de producción'}).count();
    // La barra ejecutiva va solo en Producción (SPEC-PRODUCCION D-P14, rediseño de Órdenes 6d9eb77): en Órdenes no está.
    const barras = await barra(page).count();
    // El menú de tres puntos de cada orden vive en las tarjetas del listado a ancho de teléfono.
    await page.setViewportSize({width: 390, height: 844});
    await page.getByRole('button', {name: 'Acciones de la orden', exact: true}).first().click();
    await page.getByRole('menuitem', {name: 'Ver detalle'}).waitFor();
    const enProduccion = await page.getByRole('menuitem', {name: 'Ver en producción'}).count();
    await page.keyboard.press('Escape');
    await page.setViewportSize({width: 1500, height: 950});
    return {tablero, enProduccion, barras};
  };
  // Recepción en la semilla de desarrollo («Atención a clientes» y «Pagos y costos»): lee Órdenes, no Producción.
  assert.deepEqual(await rolesDe(RECEPCION), [ATENCION, PAGOS_Y_COSTOS]);
  const rec = await login('recepcion');
  const caps = ok(await lectura(rec.page, '/session')).lab_capabilities;
  assert.ok(caps.includes('ordenes.leer') && !caps.includes('produccion.leer') && !caps.includes('calidad.leer'));
  const sin = await revisar(rec.page);
  assert.deepEqual([sin.tablero, sin.enProduccion], [0, 0], 'sin botones hacia Producción');
  assert.equal(sin.barras, 0, 'sin barra ejecutiva en Órdenes');
  assert.equal(await tieneModulo(rec.page, 'Producción'), false, 'tampoco puede abrir Producción, donde va la barra');
  assert.deepEqual(rec.errores, []);
  await rec.context.close();

  const coord = await login('coordinador');
  const con = await revisar(coord.page);
  assert.equal(con.tablero, 1);
  assert.equal(con.enProduccion, 1);
  assert.equal(con.barras, 0, 'sin barra ejecutiva en Órdenes');
  await coord.page.getByRole('button', {name: 'Ver tablero de producción'}).click();
  await coord.page.waitForSelector('section[aria-label^="Estación"]', {timeout: 20000});
  await barra(coord.page).waitFor({timeout: 20000});
  assert.match(await barra(coord.page).innerText(), /Trabajo en Proceso/i, 'en Producción la barra muestra sus indicadores');
  const enlaces = await barra(coord.page).getByRole('button').count();
  assert.ok(enlaces >= 3, `los indicadores llevan a las vistas de Producción (${enlaces})`);
  assert.deepEqual(coord.errores, []);
  await coord.context.close();
});

test('AUD-65 · Hoy › Cartera vencida: «Ir a Finanzas» abre el Resumen de Finanzas a quien lo consulta; con la economía de órdenes y «Pagos y costos», sin finanzas.leer, no se ofrece', async () => {
  // Inteligencia › Hoy › «Cartera vencida» › una fila: el recuadro «Gestión en Finanzas» y, si procede, «Ir a Finanzas».
  const carteraVencida = async (page) => {
    await irModulo(page, 'Inteligencia de Negocios');
    await page.getByRole('tab', {name: 'Hoy', exact: true}).click();
    await page.locator('[data-alerta-id="cartera_vencida"]').click();
    const hoja = page.getByRole('dialog').filter({hasText: 'Cartera vencida'});
    await hoja.locator('table[data-alerta="cartera_vencida"] tbody tr').first().click();
    await hoja.getByText('Gestión en Finanzas').waitFor();
    return hoja;
  };
  // 1. Dirección (consulta Finanzas): el botón sigue y abre Finanzas en su Resumen.
  const dir = await login('direccion');
  const hojaDir = await carteraVencida(dir.page);
  await hojaDir.getByRole('button', {name: /Ir a Finanzas/}).click();
  await titulo(dir.page, 'Finanzas').waitFor({timeout: 15000});
  // El Resumen ya no es una pestaña (SPEC-FINANZAS): la clave anterior `resumen` abre la vista de entrada, Cuentas por cobrar.
  await esperarVistaFinanzas(dir.page, 'cxc');
  assert.deepEqual(dir.errores, []);
  await dir.context.close();

  // 2. Economía de órdenes e Inteligencia (rol propio) con «Pagos y costos», sin finanzas.leer: ve la cartera vencida, pero en Finanzas
  //    solo abre Nómina productiva (la valuación pasó a Inventarios › Valor y reportes); el botón la habría dejado en Nómina productiva y no se ofrece.
  const adm = await login('admin-lab');
  try {
    await rolPropio(adm, 'Economía e Inteligencia · SINTÉTICO', ['ordenes.economia', 'inteligencia.leer']);
    await fijarRoles(adm, RECEPCION, [PAGOS_Y_COSTOS, 'Economía e Inteligencia · SINTÉTICO']);
    const eco = await login('recepcion');
    const caps = ok(await lectura(eco.page, '/session')).lab_capabilities;
    assert.ok(caps.includes('ordenes.economia') && caps.includes('nomina.leer') && !caps.includes('finanzas.leer'));
    const hojaEco = await carteraVencida(eco.page);
    assert.equal(await hojaEco.getByRole('button', {name: /Ir a Finanzas/}).count(), 0, 'sin finanzas.leer no se ofrece «Ir a Finanzas»');
    assert.deepEqual(eco.errores, []);
    await eco.context.close();
  } finally {
    await fijarRoles(adm, RECEPCION, [ATENCION, PAGOS_Y_COSTOS]);
    await adm.context.close();
  }
});

test('AUD-66 · solo «Pagos y costos»: sin botón de volver; el logo la regresa a Nómina productiva desde otro módulo; quien ve Órdenes va a Órdenes; Mi cuenta › Volver sigue igual', async () => {
  const nominaSeleccionada = page => page.waitForFunction(() => [...document.querySelectorAll('[role="tab"][data-tab="nomina"]')].some(t => t.getAttribute('aria-selected') === 'true'),
    null, {timeout: 15000});
  const adm = await login('admin-lab');
  try {
    // 1. Solo «Pagos y costos» (Administración le quita «Atención a clientes» a Recepción con el comando real).
    await fijarRoles(adm, RECEPCION, [PAGOS_Y_COSTOS]);
    const pc = await login('recepcion');
    await titulo(pc.page, 'Finanzas').waitFor({timeout: 15000});
    await nominaSeleccionada(pc.page);
    assert.equal(await botonVolver(pc.page).count(), 0, 'el botón de volver ya no existe');
    assert.equal(await pc.page.getByRole('button', {name: 'Órdenes', exact: true}).count(), 0, 'ni «Órdenes», que no ve');
    // La valuación ya no es pestaña de Finanzas: su nueva casa es Inventarios › Valor y reportes; ahí «← Inicio» la regresa a
    // Nómina productiva y desaparece.
    await irModulo(pc.page, 'Inventarios');
    await abrirVistaInventarios(pc.page, 'valor');
    assert.equal(await botonVolver(pc.page).count(), 0);
    await logo(pc.page).click();
    await nominaSeleccionada(pc.page);
    // Otro módulo (Inventarios › Compras): «← Inicio» la lleva a Finanzas › Nómina productiva.
    await irModulo(pc.page, 'Inventarios');
    await seleccionada(pc.page, 'inv-tab-compras');
    await logo(pc.page).click();
    await titulo(pc.page, 'Finanzas').waitFor({timeout: 15000});
    await nominaSeleccionada(pc.page);
    // Mi cuenta › Volver: también a su pantalla de inicio.
    await pc.page.getByRole('button', {name: 'Cuenta'}).click();
    await pc.page.getByRole('menuitem', {name: 'Mi cuenta'}).click();
    await pc.page.getByRole('heading', {name: 'Mi cuenta', level: 1}).waitFor({timeout: 15000});
    await pc.page.getByRole('button', {name: 'Volver', exact: true}).click();
    await titulo(pc.page, 'Finanzas').waitFor({timeout: 15000});
    await nominaSeleccionada(pc.page);
    assert.deepEqual(pc.rechazos, [], 'ninguna lectura rechazada');
    assert.deepEqual(pc.errores, []);
    await pc.context.close();

    // 2. «Pagos y costos» con un módulo antes de Inventarios (Logística; orden de la barra de David, 2026-12-03): su inicio es
    //    Logística (AUD-53); ahí no hay botón y desde Finanzas › Nómina productiva «← Inicio» lleva a Logística.
    await rolPropio(adm, 'Lee logística · SINTÉTICO', ['logistica.leer']);
    await fijarRoles(adm, RECEPCION, [PAGOS_Y_COSTOS, 'Lee logística · SINTÉTICO']);
    const eq = await login('recepcion');
    await titulo(eq.page, 'Logística').waitFor({timeout: 15000});
    assert.equal(await botonVolver(eq.page).count(), 0);
    await irModulo(eq.page, 'Finanzas');
    await nominaSeleccionada(eq.page);
    await logo(eq.page).click();
    await titulo(eq.page, 'Logística').waitFor({timeout: 15000});
    assert.deepEqual(eq.errores, []);
    await eq.context.close();

    // 3. Recepción en la semilla de desarrollo (ve Órdenes): en Finanzas el botón sigue diciendo «Órdenes» y lleva a Órdenes, como antes.
    await fijarRoles(adm, RECEPCION, [ATENCION, PAGOS_Y_COSTOS]);
    const rec = await login('recepcion');
    await rec.page.getByPlaceholder(BUSCAR_ORDENES).waitFor({timeout: 15000});
    await irModulo(rec.page, 'Finanzas');
    await nominaSeleccionada(rec.page);
    assert.equal(await botonVolver(rec.page).count(), 0);
    await logo(rec.page).click();
    await rec.page.getByPlaceholder(BUSCAR_ORDENES).waitFor({timeout: 15000});
    assert.equal(await titulo(rec.page, 'Finanzas').count(), 0);
    assert.deepEqual(rec.errores, []);
    await rec.context.close();
  } finally {
    await fijarRoles(adm, RECEPCION, [ATENCION, PAGOS_Y_COSTOS]);
    await adm.context.close();
  }
});
