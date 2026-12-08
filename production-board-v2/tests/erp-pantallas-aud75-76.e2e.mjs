// AUD-75 y AUD-76 (decisiones de David del 2026-10-08) en pantalla, con inicio de sesión real en Keycloak. Los doctores de prueba
// los registra Administración con el comando real (guardarDentista, vincularDentista) y los roles se asignan con los comandos reales
// (definirRol, asignarRol); al terminar cada usuario vuelve a sus roles de fábrica:
//  · AUD-75: «Estado de cuenta» de la ficha de un doctor abre Finanzas › Estados de cuenta ya filtrado por su clínica (la única
//    consulta de estado de cuenta es la de esa clínica). Si trabaja con varias clínicas (o con clínica y cuenta propia), primero
//    aparece la lista para elegir una; la cuenta propia sin movimientos también se muestra en el selector. Sin permiso para esa
//    pestaña (Recepción: Dentistas sin finanzas.leer) el botón no aparece; tampoco si el doctor no tiene ningún vínculo activo.
//  · AUD-90: el enlace «Ver estado de cuenta» (antes «Ir a Finanzas») del resumen de la ficha hace lo mismo que ese botón.
//  · AUD-76: con un rol propio de solo «aprobar compras», Inventarios aparece con solo la pestaña Compras (ningún otro módulo ni
//    pestaña), sin ninguna consulta rechazada, y desde ahí aprueba una solicitud. Con un rol sin permisos de Compras, Inventarios
//    no aparece.
// Con NAVEGADOR=firefox corre en Firefox (el navegador de David).
// MODIFICA datos: solo contra una base de PRUEBA, con el arnés aislado:
//   node dev/erp/entorno-prueba.mjs --caso n75_nav --web 3026 --api 3126 -- node --test --test-concurrency=1 tests/erp-pantallas-aud75-76.e2e.mjs
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {chromium, firefox} from 'playwright';
import {abrirModulo, barraInventarios, esperarVistaInventarios, modulosVisibles, barraFinanzas, esperarVistaFinanzas, esperarEmergenteListo} from './_modulos.mjs';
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
const tag = randomUUID().slice(0, 6).toUpperCase();
const LAB = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const DIRECCION = 'a0000000-0000-4000-8000-000000000008';
const DIRECCION_ROL = 'Dirección';
let browser;
// Recepción ya no trae «Pagos y costos» de fábrica (David, 2026-12-08): esta prueba se lo da como lo haría el administrador.
before(async () => { await darPagosYCostos(db);browser = await MOTOR.launch();});
after(async () => { await quitarPagosYCostos(db);await browser?.close(); await db.end();});

// Sesión del navegador con el registro de errores de página, de toda respuesta de la API con error (4xx/5xx) y de las consultas
// de estado de cuenta (el cliente de cada una).
async function login(usuario) {
  const context = await browser.newContext({viewport: {width: 1500, height: 950}, locale: 'es-MX'});
  const page = await context.newPage();
  const errores = [], rechazos = [], estados = [];
  page.on('pageerror', e => errores.push(String(e)));
  page.on('response', r => {
    const u = new URL(r.url());
    if (u.pathname.startsWith('/api/v1/') && r.status() >= 400 && !(r.status() === 401 && u.pathname === '/api/v1/session')) rechazos.push(`${r.status()} ${u.pathname}`);
  });
  page.on('request', r => {
    const m = new URL(r.url()).pathname.match(/^\/api\/v1\/finanzas\/estados-cuenta\/([0-9a-f-]{36})$/);
    if (m) estados.push(m[1]);
  });
  await page.goto(`${BASE}/`);
  await page.getByRole('button', {name: 'Iniciar sesión'}).click();
  await page.waitForURL(u => new URL(u).port === OIDC_PORT);
  await page.fill('#username', usuario);
  await page.fill('#password', 'Sintetico-local-123!');
  await page.click('#kc-login');
  await page.waitForURL(u => u.toString().startsWith(BASE));
  await page.waitForSelector('[data-testid="aviso-entorno"]', {timeout: 30000});
  return {context, page, errores, rechazos, estados};
}
// Comando con la sesión del navegador (su cookie, su CSRF y una clave de operación nueva).
const comando = (page, path, body) => page.evaluate(async ({path, body}) => {
  const s = await (await fetch('/api/v1/session')).json();
  const r = await fetch(`/api/v1${path}`, {method: 'POST', headers: {'Content-Type': 'application/json', 'X-CSRF-Token': s.csrf_token,
    'Idempotency-Key': crypto.randomUUID()}, body: JSON.stringify(body)});
  return {status: r.status, body: await r.json().catch(() => null)};
}, {path, body});
const ok = (r, status = 200) => {assert.equal(r.status, status, JSON.stringify(r.body)); return r.body;};
// Finanzas ya no tiene renglón de título (SPEC-FINANZAS RF-03): su barra de vistas es la señal de que el módulo está abierto.
const titulo = (page, nombre) => nombre === 'Finanzas' ? barraFinanzas(page) : page.getByRole('heading', {name: nombre, exact: true, level: 1});
const modulos = page => modulosVisibles(page);
const irModulo = async (page, nombre) => {
  await abrirModulo(page, nombre, {exact: false});
  await titulo(page, nombre).waitFor({timeout: 15000});
};
// La vista de Inventarios abierta (barra: aria-current; subvista: aria-pressed) a partir del testid anterior de su pestaña.
const seleccionada = (page, testId) => esperarVistaInventarios(page, testId.replace(/^inv-tab-/, ''));
// Desde la migración 104 un dentista nuevo solo puede tener un cliente activo (el trigger lo rechaza); los vínculos con varias
// clínicas son el estado heredado que la pantalla debe seguir mostrando. Se reproduce con el propietario, sin disparadores.
const vinculoHeredado = async (dentistaId, clienteId) => {
  const c = await db.connect();
  try {
    await c.query('BEGIN'); await c.query('SET LOCAL session_replication_role=replica');
    await c.query('INSERT INTO customer_dentists(laboratory_id,customer_id,dentist_id,active) VALUES($1,$2,$3,true)', [LAB, clienteId, dentistaId]);
    await c.query('COMMIT');
  } catch (e) {await c.query('ROLLBACK'); throw e;} finally {c.release();}
};
const clienteId = async nombre => (await q('SELECT id FROM customers WHERE laboratory_id=$1 AND display_name=$2', [LAB, nombre]))[0].id;

// ── AUD-75 ──────────────────────────────────────────────────────────────────────────────────────────────────────────────
const literal = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// Dentistas › Doctores › la ficha del doctor (por su nombre). Una ficha abierta cubre la pantalla: primero se cierra.
async function abrirDoctor(page, nombre) {
  // Paneles Fase 4: la ficha completa del doctor es una página (la acción y las secciones viven ahí); una abierta se cierra con «← Doctores».
  const abierta = page.getByTestId('ficha-doctor-pagina');
  if (await abierta.count()) {
    await abierta.getByTestId('ficha-volver').click();
    await abierta.waitFor({state: 'detached'});
  }
  const panel = page.getByRole('dialog', {name: 'Ficha de doctor'});
  if (await panel.count()) {
    await panel.getByRole('button', {name: 'Cerrar ficha'}).click();
    await panel.waitFor({state: 'detached'});
  }
  await irModulo(page, 'Dentistas');
  // La pestaña lleva su contador cuando llega el resumen («Doctores 13»).
  await page.getByRole('tab', {name: /^Doctores/}).click();
  await page.getByLabel('Buscar doctor').fill(nombre);
  await page.getByRole('button', {name: new RegExp(literal(nombre))}).first().click();
  await page.getByRole('dialog', {name: 'Ficha de doctor'}).getByRole('heading', {name: nombre}).waitFor({timeout: 15000});
  await page.getByRole('dialog', {name: 'Ficha de doctor'}).getByTestId('detalle-completo').click();
  const ficha = page.getByTestId('ficha-doctor-pagina');
  await ficha.getByRole('heading', {name: nombre}).waitFor({timeout: 15000});
  return ficha;
}
// Cada sección de la ficha es una pestaña de la página: mapa explícito clave → pestaña (una clave desconocida falla).
const PESTANA_DE_SECCION = {clinicas: /^Clínicas y cuenta propia/, cifras: /^Cifras/, saldo: /^Saldo/};
async function seccion(ficha, clave) {
  const pestana = PESTANA_DE_SECCION[clave];
  if (!pestana) throw new Error(`seccion(): clave desconocida «${clave}» (válidas: ${Object.keys(PESTANA_DE_SECCION).join(', ')})`);
  await ficha.getByRole('tab', {name: pestana}).click();
  return ficha.getByTestId(`ficha-seccion-${clave}`);
}
// SPEC-DENTISTAS: el enlace del resumen se llama «Ver estado de cuenta en Finanzas» y vive en la sección «Saldo» de la ficha.
const verEstado = ficha => ficha.getByRole('button', {name: 'Ver estado de cuenta en Finanzas'});
// Finanzas › Estados de cuenta abierta con ese cliente: la pestaña, el selector y el estado de cuenta (lo dice el servidor).
async function estadoDeCuentaDe(page, nombre) {
  await titulo(page, 'Finanzas').waitFor({timeout: 15000});
  await esperarVistaFinanzas(page, 'estados');
  // El estado de cuenta es el de ese cliente (su nombre lo devuelve el servidor) y el selector lo muestra.
  await page.getByTestId('fin-estado-cuenta').filter({hasText: nombre}).waitFor({timeout: 20000});
  await page.waitForFunction(n => document.querySelector('[aria-label="Cliente del estado de cuenta"]')?.textContent.includes(n), nombre, {timeout: 15000});
}
// La lista de «Estado de cuenta»: cada opción con su nombre y su tipo («Clínica» o «Cuenta propia»).
async function opcionesDelMenu(menu, esperadas) {
  const items = menu.getByRole('menuitem');
  assert.equal(await items.count(), esperadas.length, 'opciones de la lista');
  for (const [nombre, tipo] of esperadas) assert.equal(await items.filter({hasText: nombre}).filter({hasText: tipo}).count(), 1, `${nombre} · ${tipo}`);
}

test('AUD-75 · «Estado de cuenta» de un doctor con una clínica abre Finanzas › Estados de cuenta ya filtrado por esa clínica', async () => {
  const fin = await login('finanzas');
  const ficha = await abrirDoctor(fin.page, 'Dra. María Fernández');
  const boton = ficha.getByRole('button', {name: 'Estado de cuenta', exact: true});
  await boton.waitFor();
  await boton.click();
  // Una sola clínica: sin lista, directo a su estado de cuenta; la única consulta es la de esa clínica.
  assert.equal(await fin.page.getByRole('menu').count(), 0);
  await estadoDeCuentaDe(fin.page, 'Dental Premium Norte');
  const cl01 = await clienteId('Dental Premium Norte');
  assert.deepEqual([...new Set(fin.estados)], [cl01], 'nunca se pidió el estado de cuenta de otro cliente');
  assert.deepEqual(fin.rechazos, []);
  assert.deepEqual(fin.errores, []);
  await fin.context.close();
});

test('AUD-75 · con varias clínicas, o con clínica y cuenta propia, primero aparece la lista para elegir una y se abre la elegida', async () => {
  const adm = await login('admin-lab');
  const cl01 = await clienteId('Dental Premium Norte'), cl02 = await clienteId('Centro Dental Sonrisa Centro');
  const varias = `Dra. Varias Clínicas AUD-75 ${tag} · SINTÉTICO`, mixto = `Dr. Clínica y Cuenta Propia AUD-75 ${tag} · SINTÉTICO`;
  const propia = `Consultorio AUD-75 ${tag} · SINTÉTICO`;
  const dVarias = ok(await comando(adm.page, '/dentistas/doctores', {nombre: varias, clinicas: [cl01]}), 201);
  await vinculoHeredado(dVarias.dentist_id, cl02);
  const conPropia = ok(await comando(adm.page, '/dentistas/doctores', {nombre: mixto, cuenta_independiente: {nombre: propia, estado: 'activo'}}), 201);
  await vinculoHeredado(conPropia.dentist_id, cl02);
  await adm.context.close();

  // 1. Dos clínicas: el botón abre la lista y nada se abre hasta elegir.
  const fin = await login('finanzas');
  let ficha = await abrirDoctor(fin.page, varias);
  await ficha.getByRole('button', {name: 'Estado de cuenta', exact: true}).click();
  const menu = fin.page.getByRole('menu');
  await menu.waitFor();
  assert.match(await menu.innerText(), /Elige la clínica/);
  await opcionesDelMenu(menu, [['Dental Premium Norte', 'Clínica'], ['Centro Dental Sonrisa Centro', 'Clínica']]);
  assert.equal(await titulo(fin.page, 'Finanzas').count(), 0, 'Finanzas no se abre antes de elegir');
  assert.deepEqual(fin.estados, []);
  await menu.getByRole('menuitem').filter({hasText: 'Centro Dental Sonrisa Centro'}).click();
  await estadoDeCuentaDe(fin.page, 'Centro Dental Sonrisa Centro');
  assert.deepEqual([...new Set(fin.estados)], [cl02]);

  // 2. Clínica y cuenta propia (sin movimientos): la lista ofrece las dos y el estado de cuenta de la propia se abre con su nombre
  //    en el selector, aunque no esté entre las cuentas con movimientos.
  fin.estados.length = 0;
  ficha = await abrirDoctor(fin.page, mixto);
  await ficha.getByRole('button', {name: 'Estado de cuenta', exact: true}).click();
  await menu.waitFor();
  assert.match(await menu.innerText(), /Elige la clínica o la cuenta propia/);
  await opcionesDelMenu(menu, [['Centro Dental Sonrisa Centro', 'Clínica'], [propia, 'Cuenta propia']]);
  await menu.getByRole('menuitem').filter({hasText: propia}).click();
  await estadoDeCuentaDe(fin.page, propia);
  await fin.page.getByTestId('fin-estado-cuenta').getByText('Sin movimientos en el periodo.').waitFor();
  assert.deepEqual([...new Set(fin.estados)], [conPropia.customer_id]);
  // El selector la conserva: se elige otra cuenta y se vuelve a ella.
  const selector = fin.page.getByRole('combobox', {name: 'Cliente del estado de cuenta'});
  await selector.click();
  await fin.page.getByRole('option', {name: 'CLN-002 · Centro Dental Sonrisa Centro'}).click();
  await estadoDeCuentaDe(fin.page, 'Centro Dental Sonrisa Centro');
  await selector.click();
  await fin.page.getByRole('option', {name: propia}).click();
  await estadoDeCuentaDe(fin.page, propia);
  assert.deepEqual([...new Set(fin.estados)], [conPropia.customer_id, cl02]);
  assert.deepEqual(fin.rechazos, []);
  assert.deepEqual(fin.errores, []);
  await fin.context.close();
});

test('AUD-75 · sin permiso para Finanzas › Estados de cuenta (Recepción) o sin ningún vínculo activo, el botón no aparece', async () => {
  // 1. Recepción en la semilla de desarrollo ve Dentistas, pero no abre Estados de cuenta (sin finanzas.leer).
  const rec = await login('recepcion');
  const caps = (await rec.page.evaluate(() => fetch('/api/v1/session').then(r => r.json()))).lab_capabilities;
  assert.ok(caps.includes('dentistas.leer') && !caps.includes('finanzas.leer'));
  let ficha = await abrirDoctor(rec.page, 'Dra. María Fernández');
  await ficha.getByText('Clínicas y cuenta propia').waitFor();
  assert.equal(await ficha.getByRole('button', {name: 'Estado de cuenta', exact: true}).count(), 0);
  assert.deepEqual(rec.errores, []);
  await rec.context.close();

  // 2. Un doctor cuyo único vínculo se desactivó: no hay estado de cuenta que abrir.
  const adm = await login('admin-lab');
  const sinVinculo = `Dr. Sin Vínculo AUD-75 ${tag} · SINTÉTICO`;
  const cl01 = await clienteId('Dental Premium Norte');
  const d = ok(await comando(adm.page, '/dentistas/doctores', {nombre: sinVinculo, clinicas: [cl01]}), 201);
  ok(await comando(adm.page, '/dentistas/vinculos', {cliente_id: cl01, dentista_id: d.dentist_id, activo: false}));
  await adm.context.close();
  const fin = await login('finanzas');
  ficha = await abrirDoctor(fin.page, sinVinculo);
  await (await seccion(ficha, 'clinicas')).getByText('vínculo inactivo').waitFor();
  assert.equal(await ficha.getByRole('button', {name: 'Estado de cuenta', exact: true}).count(), 0);
  // Con un vínculo activo, sí (control positivo del mismo perfil).
  ficha = await abrirDoctor(fin.page, 'Dra. María Fernández');
  assert.equal(await ficha.getByRole('button', {name: 'Estado de cuenta', exact: true}).count(), 1);
  assert.deepEqual(fin.errores, []);
  await fin.context.close();
});

// ── AUD-90 ──────────────────────────────────────────────────────────────────────────────────────────────────────────────
// «Ver estado de cuenta» (antes «Ir a Finanzas», que abría el Resumen) de «Estado de cuenta (resumen)» hace lo mismo que el botón
// del pie y con sus reglas (AUD-65, AUD-75): con una cuenta abre Estados de cuenta con ella; con varias, primero la lista; sin
// permiso para esa pestaña o sin ningún vínculo activo, no aparece.
test('AUD-90 · «Ver estado de cuenta» del resumen de la ficha del doctor se comporta como el botón del pie', async () => {
  const adm = await login('admin-lab');
  const cl01 = await clienteId('Dental Premium Norte'), cl02 = await clienteId('Centro Dental Sonrisa Centro');
  const varias = `Dra. Varias Clínicas AUD-90 ${tag} · SINTÉTICO`, sinVinculo = `Dr. Sin Vínculo AUD-90 ${tag} · SINTÉTICO`;
  const dVarias = ok(await comando(adm.page, '/dentistas/doctores', {nombre: varias, clinicas: [cl01]}), 201);
  await vinculoHeredado(dVarias.dentist_id, cl02);
  const d = ok(await comando(adm.page, '/dentistas/doctores', {nombre: sinVinculo, clinicas: [cl01]}), 201);
  ok(await comando(adm.page, '/dentistas/vinculos', {cliente_id: cl01, dentista_id: d.dentist_id, activo: false}));
  await adm.context.close();

  // 1. Una clínica: directo a su estado de cuenta (no al Resumen de Finanzas); la única consulta es la de esa clínica.
  const fin = await login('finanzas');
  let ficha = await abrirDoctor(fin.page, 'Dra. María Fernández');
  assert.equal(await ficha.getByRole('button', {name: 'Ir a Finanzas'}).count(), 0, 'el enlace ya no se llama «Ir a Finanzas»');
  await seccion(ficha, 'saldo');
  await verEstado(ficha).click();
  assert.equal(await fin.page.getByRole('menu').count(), 0);
  await estadoDeCuentaDe(fin.page, 'Dental Premium Norte');
  assert.deepEqual([...new Set(fin.estados)], [cl01]);

  // 2. Varias clínicas: la misma lista que el botón del pie; nada se abre hasta elegir.
  fin.estados.length = 0;
  ficha = await abrirDoctor(fin.page, varias);
  await seccion(ficha, 'saldo');
  await verEstado(ficha).click();
  const menu = fin.page.getByRole('menu');
  await menu.waitFor();
  assert.match(await menu.innerText(), /Elige la clínica/);
  await opcionesDelMenu(menu, [['Dental Premium Norte', 'Clínica'], ['Centro Dental Sonrisa Centro', 'Clínica']]);
  assert.equal(await titulo(fin.page, 'Finanzas').count(), 0, 'Finanzas no se abre antes de elegir');
  await menu.getByRole('menuitem').filter({hasText: 'Centro Dental Sonrisa Centro'}).click();
  await estadoDeCuentaDe(fin.page, 'Centro Dental Sonrisa Centro');
  assert.deepEqual([...new Set(fin.estados)], [cl02]);

  // 3. Sin ningún vínculo activo: ni el enlace ni el botón (control positivo: la ficha sí tiene su resumen).
  ficha = await abrirDoctor(fin.page, sinVinculo);
  await (await seccion(ficha, 'clinicas')).getByText('vínculo inactivo').waitFor();
  // SPEC-DENTISTAS: «Estado de cuenta (resumen)» ahora es la sección plegable «Saldo»; se abre y se lee su importe: el doctor recién
  // creado no tiene órdenes, así que su saldo por cobrar es 0.00 (en el encabezado y en el detalle).
  const saldo = await seccion(ficha, 'saldo');
  const cero = Number(0).toLocaleString('es-MX', {style: 'currency', currency: 'MXN', minimumFractionDigits: 2, maximumFractionDigits: 2});
  assert.ok((await saldo.innerText()).replace(/\s+/g, ' ').includes(`${cero} por cobrar de sus órdenes`), await saldo.innerText());
  assert.equal((await saldo.locator('span', {hasText: 'Saldo de sus órdenes'}).locator('xpath=following-sibling::span[1]').innerText()).trim(), cero);
  assert.equal(await verEstado(ficha).count(), 0);
  assert.equal(await ficha.getByRole('button', {name: 'Estado de cuenta', exact: true}).count(), 0);
  assert.deepEqual(fin.rechazos, []);
  assert.deepEqual(fin.errores, []);
  await fin.context.close();

  // 4. Sin permiso para Finanzas › Estados de cuenta (Recepción): no aparece.
  const rec = await login('recepcion');
  ficha = await abrirDoctor(rec.page, 'Dra. María Fernández');
  // SPEC-DENTISTAS: Recepción no tiene permiso económico, así que la sección «Saldo» (antes «Estado de cuenta (resumen)») no existe en su
  // ficha y no hay importe que leer; su control positivo es «Cifras del doctor», que sí se abre (RD-21).
  await (await seccion(ficha, 'cifras')).waitFor();
  assert.equal(await ficha.getByRole('tab', {name: /^Saldo/}).count(), 0, 'sin permiso económico no hay pestaña «Saldo»');
  assert.equal(await ficha.getByTestId('ficha-seccion-saldo').count(), 0, 'sin permiso económico no hay sección «Saldo»');
  assert.equal(await verEstado(ficha).count(), 0);
  assert.equal(await ficha.getByRole('button', {name: 'Ir a Finanzas'}).count(), 0);
  assert.deepEqual(rec.errores, []);
  await rec.context.close();
});

// SPEC-DENTISTAS CA-D04 y AUD-65: quien ve importes (ordenes.economia) pero no puede abrir Finanzas › Estados de cuenta (sin
// finanzas.leer) ve el saldo en la ficha y en el Resumen, y ningún enlace ni botón hacia el estado de cuenta de Finanzas. Es el caso
// que el caso 4 de AUD-90 ya no distingue: Recepción no ve importes y por eso no tiene sección «Saldo».
test('AUD-65 · con importes pero sin Finanzas › Estados de cuenta: saldo visible y sin enlaces al estado de cuenta', async () => {
  assert.deepEqual(await rolesDe(DIRECCION), [DIRECCION_ROL], 'de fábrica, Dirección solo tiene su rol');
  const CON_IMPORTES = 'Dentistas con importes sin Finanzas · SINTÉTICO';
  const adm = await login('admin-lab');
  try {
    await rolPropio(adm, CON_IMPORTES, ['dentistas.leer', 'ordenes.economia']);
    await fijarRoles(adm, DIRECCION, [CON_IMPORTES]);
    const u = await login('direccion');
    const caps = (await u.page.evaluate(() => fetch('/api/v1/session').then(r => r.json()))).lab_capabilities;
    assert.ok(caps.includes('ordenes.economia') && !caps.includes('finanzas.leer'), 've importes sin Finanzas');

    // Ficha del doctor: la sección «Saldo» existe con su importe, sin «Ver estado de cuenta en Finanzas» ni botón «Estado de cuenta».
    let ficha = await abrirDoctor(u.page, 'Dra. María Fernández');
    const saldo = await seccion(ficha, 'saldo');
    await saldo.getByText(/por cobrar de sus órdenes/).first().waitFor();
    assert.match(await saldo.innerText(), /\$[\d,]+\.\d{2}/, 'la sección «Saldo» muestra un importe');
    assert.equal(await verEstado(ficha).count(), 0, 'sin «Ver estado de cuenta en Finanzas»');
    assert.equal(await ficha.getByTestId('ficha-ver-estado-cuenta').count(), 0);
    assert.equal(await ficha.getByRole('button', {name: 'Estado de cuenta', exact: true}).count(), 0, 'sin el botón del pie');
    await ficha.getByTestId('ficha-volver').click();
    await ficha.waitFor({state: 'detached'});
    // «←» de la página regresa al panel de donde salió: se cierra también.
    await u.page.getByRole('dialog', {name: 'Ficha de doctor'}).getByRole('button', {name: 'Cerrar ficha'}).click();

    // Resumen de Dentistas: el bloque de dinero aparece, sin «Ver estados de cuenta en Finanzas».
    await u.page.getByTestId('abrir-resumen-dentistas').click();
    const resumen = u.page.getByTestId('resumen-dentistas');
    await resumen.getByTestId('dent-resumen-dinero').waitFor({timeout: 15000});
    assert.equal(await resumen.getByTestId('dent-resumen-ir-finanzas').count(), 0, 'sin enlace a Finanzas en el Resumen');
    await esperarEmergenteListo(u.page, 'resumen-dentistas');
    await u.page.keyboard.press('Escape');
    await resumen.waitFor({state: 'detached'});

    // Ficha de una clínica: «Saldo» con importe y sin enlace al estado de cuenta.
    await u.page.getByTestId('dent-tab-clinicas').click();
    await u.page.getByRole('button', {name: /Dental Premium Norte/}).first().click();
    await u.page.getByRole('dialog', {name: 'Ficha de clínica'}).getByTestId('detalle-completo').click();
    const fc = u.page.getByTestId('ficha-clinica-pagina');
    const saldoCl = await seccion(fc, 'saldo');
    assert.match(await saldoCl.innerText(), /\$[\d,]+\.\d{2}/, 'la sección «Saldo» de la clínica muestra un importe');
    assert.equal(await fc.getByTestId('ficha-ver-estado-cuenta').count(), 0, 'sin enlace al estado de cuenta en la clínica');
    assert.deepEqual(u.errores, []);
    await u.context.close();
  } finally {
    await fijarRoles(adm, DIRECCION, [DIRECCION_ROL]);
    await adm.context.close();
  }
});

// ── AUD-76 ──────────────────────────────────────────────────────────────────────────────────────────────────────────────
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

test('AUD-76 · con solo «aprobar compras», Inventarios aparece con solo la pestaña Compras y desde ahí aprueba; sin permisos de Compras, no aparece', async () => {
  assert.deepEqual(await rolesDe(DIRECCION), [DIRECCION_ROL], 'de fábrica, Dirección solo tiene su rol');
  const SOLO_APRUEBA = 'Solo aprueba compras · SINTÉTICO', SOLO_RECIBE = 'Solo recibe material · SINTÉTICO';
  const adm = await login('admin-lab');
  try {
    await rolPropio(adm, SOLO_APRUEBA, ['inventario.aprobar_compras']);
    await rolPropio(adm, SOLO_RECIBE, ['inventario.recibir']);
    // Una solicitud en aprobación: Almacén la pide, «Pagos y costos» (Recepción) registra la cotización y Administración la elige.
    const [sku] = await q("SELECT id FROM skus WHERE laboratory_id=$1 AND code='SKU-COLORANTE'", [LAB]);
    const [w] = await q("SELECT id FROM warehouses WHERE laboratory_id=$1 AND code='ALMACEN-PRINCIPAL'", [LAB]);
    const [prov] = await q('SELECT id FROM inventory_suppliers WHERE laboratory_id=$1 AND active ORDER BY code LIMIT 1', [LAB]);
    const alm = await login('almacen');
    const sol = ok(await comando(alm.page, '/inventario/compras/solicitudes', {sku_id: sku.id, warehouse_id: w.id, quantity: '4', reason: `AUD-76 e2e ${tag}`}), 201);
    await alm.context.close();
    const rec = await login('recepcion');
    const cot = ok(await comando(rec.page, `/inventario/compras/solicitudes/${sol.request_id}/cotizaciones`, {expected_revision: '1', supplier_id: prov.id, unit_cost: '18.40'}), 201);
    await rec.context.close();
    ok(await comando(adm.page, `/inventario/compras/solicitudes/${sol.request_id}/seleccion`, {expected_revision: cot.revision, quote_id: cot.quote_id}));

    // 1. Solo «aprobar compras»: su barra solo tiene Inventarios y abre en Compras, la única pestaña.
    await fijarRoles(adm, DIRECCION, [SOLO_APRUEBA]);
    const ap = await login('direccion');
    const caps = (await ap.page.evaluate(() => fetch('/api/v1/session').then(r => r.json()))).lab_capabilities;
    assert.deepEqual(caps, ['inventario.aprobar_compras']);
    await titulo(ap.page, 'Inventarios').waitFor({timeout: 15000});
    assert.deepEqual(await modulos(ap.page), ['Inventarios'], 'ningún otro módulo');
    await seleccionada(ap.page, 'inv-tab-compras');
    assert.deepEqual(await barraInventarios(ap.page).locator('[data-testid^="inv-tab-"]').evaluateAll(t => t.map(x => x.dataset.testid)), ['inv-tab-compras'], 'solo la vista Compras');
    // CA-I06 (SPEC-INVENTARIOS RI-05): sin inventario.leer, dentro de Compras no hay «Por reordenar» ni «Proveedores».
    assert.equal(await ap.page.getByTestId('inv-tab-reorden').count(), 0, 'sin «Por reordenar» sin inventario.leer');
    assert.equal(await ap.page.getByTestId('inv-tab-proveedores').count(), 0, 'sin «Proveedores» sin inventario.leer');
    // La franja de perfil «Solo Compras: …» se retiró con el rediseño (SPEC-INVENTARIOS): la barra con una sola vista ya lo dice.
    assert.equal(await ap.page.getByTestId('inv-perfil').count(), 0, 'sin franja de perfil');
    assert.equal(await ap.page.getByTestId('modulo-volver').count(), 0, 'es su pantalla de inicio');
    // Aprueba la solicitud viendo el precio (AUD-21) desde su única pestaña.
    await ap.page.getByTestId('inv-sol-item').filter({hasText: sol.folio}).first().click();
    await ap.page.getByTestId('inv-sol-precios-visibilidad').filter({hasText: 'Precios visibles por el permiso de aprobar compras'}).waitFor();
    await ap.page.getByTestId('inv-sol-aprobar').click();
    const dlg = ap.page.getByRole('dialog').filter({hasText: `Aprobar ${sol.folio}`});
    await dlg.getByTestId('inv-sol-aprobar-total').filter({hasText: '$18.40'}).waitFor();
    await dlg.locator('textarea').fill(`Aprobada solo con «aprobar compras» (e2e ${tag})`);
    await dlg.getByRole('button', {name: 'Aprobar', exact: true}).click();
    await ap.page.getByText(`${sol.folio}: Aprobada`).first().waitFor();
    assert.equal((await q('SELECT status FROM inventory_purchase_requests WHERE id=$1', [sol.request_id]))[0].status, 'aprobada');
    // También ve las órdenes de compra.
    await ap.page.getByTestId('inv-compras-ordenes').click();
    await ap.page.locator('input[placeholder="Buscar OC o proveedor…"]').waitFor({timeout: 15000});
    // Nada más se abre: ninguna consulta rechazada (no se pidieron el resumen ni las existencias del inventario).
    assert.deepEqual(ap.rechazos, []);
    assert.deepEqual(ap.errores, []);
    await ap.context.close();

    // 2. Sin ningún permiso de Compras (solo recibe material): Inventarios no aparece.
    await fijarRoles(adm, DIRECCION, [SOLO_RECIBE]);
    const sin = await login('direccion');
    await sin.page.getByRole('heading', {name: 'Mi cuenta', level: 1}).waitFor({timeout: 15000});
    assert.deepEqual(await modulos(sin.page), [], 'sin módulos: abre en Mi cuenta');
    assert.deepEqual(sin.errores, []);
    await sin.context.close();
  } finally {
    await fijarRoles(adm, DIRECCION, [DIRECCION_ROL]);
    await adm.context.close();
  }
});
