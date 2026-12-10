// Etapa 6 de la auditoría (2026-10-06) en pantalla, con inicio de sesión real en Keycloak y usuarios sintéticos:
//  · H-50 y H-51: Logística › Caja «Registrar efectivo recibido», Inventarios › «Nuevo artículo» y «Registrar merma»: cada
//    nombre de campo está conectado a su control (getByLabel), los obligatorios llevan aria-required, el botón apagado dice
//    qué falta y un importe con separador de miles («1,500.00») se rechaza junto al campo con un mensaje claro. En Equipos,
//    guardar sin los obligatorios marca cada campo y lleva el foco al primero; el 400 del servidor nombra el campo.
//  · H-107: al cerrar un diálogo con Escape el foco vuelve al botón que lo abrió, y el botón de cierre se llama «Cerrar».
//  · H-52: la ficha de clínica (Dentistas) se cierra con Escape, el foco entra al abrirla y vuelve a la tarjeta; el detalle de
//    un indicador (Inteligencia) ya cerrado no deja nada enfocable.
//  · H-111: si otra persona guarda la ficha de un equipo mientras se edita, el 409 conserva lo tecleado, toma la revisión
//    vigente y marca el campo cambiado; al volver a guardar quedan los dos cambios.
//  · H-112: si la sesión vence a mitad del formulario de Caja, el aviso ofrece iniciar sesión en otra pestaña; sin sesión,
//    «Ya inicié sesión» lo dice; tras entrar, el formulario conserva lo capturado y se registra.
//  · H-112 en Inventarios › Recepción (copia propia de la sesión): tras volver a entrar en otra pestaña, «Reintentar el mismo
//    envío» usa el token de la sesión nueva y la recepción se registra (antes el reintento daba 403 CSRF_INVALIDO).
//  · H-103: en Inventarios › Refacciones de equipos, «Solicitar» una refacción abre la solicitud de compra real con la orden
//    y la refacción en el detalle y la crea; sin inventario.comprar el botón queda apagado y dice qué falta.
//  · H-116: cancelar y archivar una nota interna piden confirmación; «Volver» no ejecuta nada.
// Con NAVEGADOR=firefox corre en Firefox (el navegador de David).
// MODIFICA datos: solo contra una base de PRUEBA, con el arnés aislado:
//   node dev/erp/entorno-prueba.mjs --caso s50_nav --web 3024 --api 3124 -- node --test --test-concurrency=1 tests/erp-formularios-etapa6.e2e.mjs
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {chromium, firefox} from 'playwright';
import {abrirModulo, abrirVistaEquipos, abrirFichaEquipo, abrirVistaLogistica, abrirVistaInventarios, abrirVistaInteligencia} from './_modulos.mjs';

import {BUSCAR_ORDENES} from './_produccion.mjs';
const env = process.env;
const DB = env.ERP_DB_NAME || '';
if (!/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(DB)) {
  throw new Error('Esta suite modifica datos: exige ERP_DB_NAME=innovatech_erp_local_test_<caso> (nunca la base de trabajo).');
}
if (!/^302[1-9]$/.test(env.ERP_WEB_PORT ?? '')) {
  throw new Error('Esta suite escribe datos: exige ERP_WEB_PORT 3021–3029 (la web del arnés aislado). 3020 es la aplicación de trabajo.');
}
const BASE = `http://127.0.0.1:${env.ERP_WEB_PORT}`;
const OIDC_PORT = String(env.ERP_OIDC_PORT || 58091);
const PASSWORD = 'Sintetico-local-123!';
const MOTOR = env.NAVEGADOR === 'firefox' ? firefox : chromium;
const db = new pg.Pool({host: '127.0.0.1', port: Number(env.ERP_DB_PORT || 55441), database: DB, user: 'innovatech_owner', password: 'innovatech_local_owner', max: 2});
const q = async (sql, params = []) => (await db.query(sql, params)).rows;
const tag = randomUUID().slice(0, 6).toUpperCase();
let browser;
before(async () => {browser = await MOTOR.launch();});
after(async () => {await browser?.close(); await db.end();});

async function entrarEn(page, usuario) {
  await page.waitForURL(u => new URL(u).port === OIDC_PORT);
  await page.fill('#username', usuario);
  await page.fill('#password', PASSWORD);
  await page.click('#kc-login');
  await page.waitForURL(u => u.toString().startsWith(BASE));
}
async function login(usuario) {
  const context = await browser.newContext({viewport: {width: 1500, height: 950}, locale: 'es-MX'});
  const page = await context.newPage();
  const errores = [];
  page.on('pageerror', e => errores.push(String(e)));
  await page.goto(`${BASE}/`);
  await page.getByRole('button', {name: 'Iniciar sesión'}).click();
  await entrarEn(page, usuario);
  await page.waitForSelector('[data-testid="aviso-entorno"]', {timeout: 30000});
  return {context, page, errores};
}
const comando = (page, path, body) => page.evaluate(async ({path, body}) => {
  const s = await (await fetch('/api/v1/session')).json();
  const r = await fetch(`/api/v1${path}`, {method: 'POST', headers: {'Content-Type': 'application/json', 'X-CSRF-Token': s.csrf_token,
    'Idempotency-Key': crypto.randomUUID()}, body: JSON.stringify(body)});
  return {status: r.status, body: await r.json().catch(() => null)};
}, {path, body});
const modulo = (page, nombre) => abrirModulo(page, nombre);
const toast = (page, texto) => page.locator('[data-sonner-toast]').filter({hasText: texto}).first().waitFor({timeout: 15000});
// Atributos del elemento enfocado (para comprobar a dónde va el foco).
const enfocado = page => page.evaluate(() => {
  const el = document.activeElement;
  return el ? {testid: el.getAttribute('data-testid'), label: el.getAttribute('aria-label'), invalid: el.getAttribute('aria-invalid'), tag: el.tagName, dentroDialogo: Boolean(el.closest('[role="dialog"],[role="alertdialog"]'))} : null;
});
async function esperar(fn, mensaje, intentos = 60) {
  for (let i = 0; i < intentos; i++) { if (await fn()) return; await new Promise(r => setTimeout(r, 250)); }
  throw new Error(`No se cumplió: ${mensaje}`);
}
// Abre una pestaña de un módulo y espera su contenido. En Firefox, al llegar al módulo la barra de pestañas aún se
// reacomoda (llegan sus contadores) y un clic a veces cae en otra pestaña; se repite el clic hasta ver el contenido.
async function irAPestana(clic, contenido) {
  for (let i = 0; i < 4; i++) {
    await clic();
    try { await contenido.waitFor({timeout: 6000}); return; } catch { /* se repite el clic */ }
  }
  await contenido.waitFor();
}
async function opcion(page, trigger, nombre) {
  await trigger.click();
  await page.getByRole('option', {name: nombre}).first().click();
}

test('H-50, H-51 y H-107 en Caja: etiquetas conectadas, qué falta, separador de miles y foco de regreso', async () => {
  const {context, page, errores} = await login('logistica');
  try {
    await modulo(page, 'Logística');
    const abrir = page.getByTestId('registrar-efectivo');
    await irAPestana(() => abrirVistaLogistica(page, 'caja'), abrir);
    await abrir.click();
    const dialogo = page.getByRole('dialog', {name: 'Registrar efectivo recibido'});
    await dialogo.waitFor();
    // H-107: el botón de cierre se anuncia en español.
    assert.equal(await dialogo.getByRole('button', {name: 'Cerrar', exact: true}).count(), 1);
    assert.equal(await dialogo.getByRole('button', {name: 'Close'}).count(), 0);
    // H-50: cada nombre de campo encuentra su control.
    const cliente = dialogo.getByLabel('Cliente');
    assert.equal(await cliente.getAttribute('role'), 'combobox');
    assert.equal(await cliente.getAttribute('aria-required'), 'true');
    const monto = dialogo.getByLabel('Monto (MXN, hasta 2 decimales)');
    assert.equal(await monto.getAttribute('aria-required'), 'true');
    assert.equal(await dialogo.getByLabel('Recibo entregado (ref.)').getAttribute('aria-required'), null, 'lo opcional no se marca');
    // Clic en el nombre lleva al campo.
    await dialogo.getByText('Recibo entregado (ref.)', {exact: true}).click();
    assert.equal(await dialogo.getByLabel('Recibo entregado (ref.)').evaluate(el => el === document.activeElement), true);
    // H-51: el botón apagado dice qué falta.
    const registrar = dialogo.getByRole('button', {name: 'Registrar', exact: true});
    assert.equal(await registrar.isDisabled(), true);
    assert.match(await dialogo.getByTestId('form-faltan').innerText(), /^Para continuar faltan el cliente.* el monto\.$/);
    // Separador de miles: mensaje claro junto al campo, sin enviar nada.
    await monto.fill('1,500.00');
    const error = dialogo.getByTestId('caja-error-monto');
    assert.match(await error.innerText(), /sin comas ni separadores de miles/);
    assert.equal(await monto.getAttribute('aria-invalid'), 'true');
    assert.match(await dialogo.getByTestId('form-faltan').innerText(), /un monto válido/);
    assert.equal(await registrar.isDisabled(), true);
    // Negativo: un importe correcto quita el error.
    await monto.fill('1500.00');
    assert.equal(await error.count(), 0);
    assert.equal(await monto.getAttribute('aria-invalid'), null);
    await opcion(page, cliente, /./);
    await esperar(async () => (await dialogo.getByTestId('form-faltan').count()) === 0, 'sin faltantes');
    assert.equal(await registrar.isEnabled(), true);
    // H-107: Escape cierra y el foco vuelve al botón que abrió el diálogo.
    await page.keyboard.press('Escape');
    await dialogo.waitFor({state: 'hidden'});
    await esperar(async () => (await enfocado(page))?.testid === 'registrar-efectivo', 'el foco vuelve a «Registrar efectivo recibido»');
    assert.deepEqual(errores, []);
  } finally { await context.close(); }
});

test('H-50 y H-51 en Inventarios: «Nuevo artículo» y «Registrar merma» dicen qué falta y por qué', async () => {
  const {context, page, errores} = await login('admin-lab');
  try {
    await modulo(page, 'Inventarios');
    await irAPestana(() => abrirVistaInventarios(page, 'catalogo'), page.getByTestId('inv-art-nuevo'));
    await page.getByTestId('inv-art-nuevo').click();
    const hoja = page.getByRole('dialog', {name: 'Nuevo artículo'});
    await hoja.waitFor();
    for (const nombre of ['Código', 'Nombre']) assert.equal(await hoja.getByLabel(nombre, {exact: true}).getAttribute('aria-required'), 'true', nombre);
    assert.equal(await hoja.getByLabel('Unidad de existencia', {exact: true}).getAttribute('role'), 'combobox');
    assert.equal(await hoja.getByTestId('inv-art-guardar').isDisabled(), true);
    assert.equal(await hoja.getByTestId('form-faltan').innerText(), 'Para continuar faltan el código, el nombre y la unidad de existencia.');
    const factor = hoja.getByLabel('Factor a unidad de existencia');
    await factor.fill('1,5');
    assert.equal(await factor.getAttribute('aria-invalid'), 'true');
    await hoja.getByText('Escribe un número con punto decimal (hasta 4 decimales, sin separadores de miles).').first().waitFor();
    await factor.fill('5');
    assert.equal(await factor.getAttribute('aria-invalid'), null);
    await page.keyboard.press('Escape');
    await hoja.waitFor({state: 'hidden'});
    await esperar(async () => (await enfocado(page))?.testid === 'inv-art-nuevo', 'el foco vuelve a «Nuevo artículo»');

    await irAPestana(() => abrirVistaInventarios(page, 'merma'), page.getByTestId('inv-merma-nueva'));
    await page.getByTestId('inv-merma-nueva').click();
    const mov = page.getByRole('dialog', {name: 'Registrar movimiento'});
    await mov.waitFor();
    assert.equal(await mov.getByLabel('Artículo').getAttribute('aria-required'), 'true');
    assert.match(await mov.getByTestId('form-faltan').innerText(), /^Para continuar faltan el artículo, la cantidad y el motivo\.$/);
    await mov.getByTestId('inv-mov-cantidad').fill('1,5');
    await mov.getByTestId('inv-mov-cantidad-error').waitFor();
    assert.match(await mov.getByTestId('form-faltan').innerText(), /una cantidad válida/);
    await mov.getByTestId('inv-mov-cantidad').fill('1.5');
    assert.equal(await mov.getByTestId('inv-mov-cantidad-error').count(), 0);
    assert.deepEqual(errores, []);
  } finally { await context.close(); }
});

test('H-51 en Equipos: guardar sin obligatorios marca cada campo y lleva el foco al primero; el 400 nombra el campo', async () => {
  const {context, page, errores} = await login('admin-lab');
  try {
    await modulo(page, 'Equipos');
    await abrirVistaEquipos(page, 'equipos');
    await page.getByRole('button', {name: 'Nuevo equipo'}).click();
    const hoja = page.getByRole('dialog', {name: 'Nuevo equipo'});
    await hoja.waitFor();
    await hoja.getByRole('button', {name: 'Registrar equipo'}).click();
    await hoja.getByText('De 2 a 40 letras, números o guiones; empieza con letra o número.').waitFor();
    await hoja.getByText('Elige el tipo de equipo.').waitFor();
    await hoja.getByText('Escribe el nombre del equipo.').waitFor();
    await esperar(async () => (await enfocado(page))?.invalid === 'true', 'el foco va al primer campo marcado');
    assert.equal(await hoja.getByLabel('Código').evaluate(el => el === document.activeElement), true);
    // Negativo: con código válido, ese campo deja de marcarse.
    await hoja.getByLabel('Código').fill(`EQ-${tag}`);
    await hoja.getByRole('button', {name: 'Registrar equipo'}).click();
    await esperar(async () => (await hoja.getByText('De 2 a 40 letras, números o guiones; empieza con letra o número.').count()) === 0, 'el código ya no se marca');
    assert.equal(await hoja.getByLabel('Código').getAttribute('aria-invalid'), null);
    await page.keyboard.press('Escape');
    // El servidor dice qué campo falla (400 DATOS_INVALIDOS) en lugar del genérico.
    const [{type_code: tipo}] = await q('SELECT type_code FROM equipment ORDER BY code LIMIT 1');
    const r = await comando(page, '/equipos', {code: `EQ-${tag}`, name: 'Equipo · SINTÉTICO', type_code: tipo, site_id: null, station_id: null,
      responsible_staff_id: null, location: null, brand: null, model: null, serial_number: null, supplier: null, purchase_date: 'no-es-fecha',
      installation_date: null, warranty_end: null, useful_life_years: null, notes: null});
    assert.equal(r.status, 400, JSON.stringify(r.body));
    assert.equal(r.body.code, 'DATOS_INVALIDOS');
    assert.match(r.body.message, /^Formato de solicitud inválido: el campo «purchase_date» /);
    assert.ok(!r.body.message.includes('no-es-fecha'), 'no copia el valor');
    assert.deepEqual(errores, []);
  } finally { await context.close(); }
});

test('H-111: un 409 al editar la ficha de un equipo conserva lo tecleado y marca lo que cambió la otra persona', async () => {
  const [eq] = await q('SELECT id,code,name,brand,revision::text AS revision FROM equipment WHERE retired_at IS NULL ORDER BY code LIMIT 1');
  assert.ok(eq, 'la semilla tiene equipos');
  const {context, page, errores} = await login('admin-lab');
  const otra = await login('admin-lab');
  try {
    await modulo(page, 'Equipos');
    await abrirFichaEquipo(page, eq.code);
    await page.getByRole('button', {name: 'Editar ficha'}).click();
    const hoja = page.getByRole('dialog', {name: `Editar ficha · ${eq.code}`});
    await hoja.waitFor();
    const nombre = `${eq.name} · editado ${tag} · SINTÉTICO`;
    await hoja.getByLabel('Nombre').fill(nombre);
    // Mientras tanto otra sesión cambia la marca con el comando real.
    const [actual] = await q('SELECT code,name,type_code,site_id,station_id,responsible_staff_id,location,brand,model,serial_number,supplier,purchase_date::text AS purchase_date,installation_date::text AS installation_date,warranty_end::text AS warranty_end,useful_life_years,notes,revision::text AS revision FROM equipment WHERE id=$1', [eq.id]);
    const marca = `Marca ${tag} · SINTÉTICO`;
    const {revision, ...campos} = actual;
    const cambio = await comando(otra.page, `/equipos/${eq.id}`, {...campos, brand: marca, expected_revision: revision});
    assert.equal(cambio.status, 200, JSON.stringify(cambio.body));
    await hoja.getByRole('button', {name: 'Guardar cambios'}).click();
    await hoja.getByTestId('equipo-conflicto').waitFor();
    assert.equal(await hoja.getByLabel('Nombre').inputValue(), nombre, 'lo tecleado se conserva');
    assert.equal(await hoja.getByLabel('Marca').inputValue(), marca, 'el campo que no se tocó toma el valor de la otra persona');
    await hoja.getByText(`Actualizado con el cambio de otra persona: «${marca}».`).waitFor();
    assert.equal((await q('SELECT name FROM equipment WHERE id=$1', [eq.id]))[0].name, eq.name, 'el 409 no guardó nada');
    await hoja.getByRole('button', {name: 'Guardar cambios'}).click();
    await hoja.waitFor({state: 'hidden'});
    const [final] = await q('SELECT name,brand FROM equipment WHERE id=$1', [eq.id]);
    assert.deepEqual([final.name, final.brand], [nombre, marca], 'quedan los dos cambios');
    assert.deepEqual(errores, []);
  } finally { await context.close(); await otra.context.close(); }
});

test('H-52: la ficha de clínica se cierra con Escape y el foco entra y vuelve; el detalle de Inteligencia cerrado no se enfoca', async () => {
  const {context, page, errores} = await login('admin-lab');
  try {
    await modulo(page, 'Dentistas');
    const tarjeta = page.getByRole('button', {name: /^Abrir ficha de /}).first();
    await irAPestana(() => page.getByTestId('dent-tab-clinicas').click(), tarjeta);
    const etiqueta = await tarjeta.getAttribute('aria-label');
    await tarjeta.focus();
    await page.keyboard.press('Enter');
    const ficha = page.getByRole('dialog', {name: 'Ficha de clínica'});
    await ficha.waitFor();
    await esperar(async () => (await enfocado(page))?.dentroDialogo, 'el foco entra a la ficha');
    // El tabulador no se escapa a lo de atrás.
    for (let i = 0; i < 25; i++) await page.keyboard.press('Tab');
    assert.equal((await enfocado(page)).dentroDialogo, true, 'el foco sigue en la ficha');
    // Un diálogo abierto desde la ficha (vistazo, David 2026-12-09) conserva su foco: el Tab de la ficha no se lo quita.
    await ficha.getByRole('button', {name: 'Editar ficha'}).click();
    const enAnidado = () => page.evaluate(() => { const d = document.activeElement?.closest('[role="dialog"]'); return !!d && !d.querySelector('[data-testid="ficha-clinica-panel"]') && d.getAttribute('data-testid') !== 'ficha-clinica-panel'; });
    await esperar(enAnidado, 'el foco entra al diálogo de editar');
    for (let i = 0; i < 6; i++) { await page.keyboard.press('Tab'); assert.equal(await enAnidado(), true, `el foco sigue en el diálogo de editar (Tab ${i + 1})`); }
    await page.keyboard.press('Escape');
    await esperar(async () => !(await enAnidado()), 'se cierra el diálogo de editar');
    await page.keyboard.press('Escape');
    await ficha.waitFor({state: 'hidden'});
    await esperar(async () => (await enfocado(page))?.label === etiqueta, 'el foco vuelve a la tarjeta de la clínica');

    await abrirModulo(page, 'Inteligencia de Negocios');
    const ver = page.locator('[data-kpi="hoy.ot_en_produccion"]').getByRole('button', {name: /Ver detalle/});
    await irAPestana(() => abrirVistaInteligencia(page, 'hoy'), ver);
    await ver.click();
    const detalle = page.getByRole('dialog', {name: /^Detalle de /});
    await detalle.waitFor();
    await detalle.getByText('Detalle', {exact: true}).waitFor();
    assert.equal(await page.getByText('Drill-down').count(), 0);
    await page.keyboard.press('Escape');
    await detalle.waitFor({state: 'detached'});
    assert.equal(await page.getByRole('button', {name: 'Cerrar', exact: true}).count(), 0, 'el detalle cerrado no deja su botón «Cerrar»');
    await esperar(async () => (await ver.evaluate(el => el === document.activeElement)), 'el foco vuelve a «Ver detalle»');
    assert.deepEqual(errores, []);
  } finally { await context.close(); }
});

test('H-112: con la sesión vencida a mitad del formulario se vuelve a entrar en otra pestaña sin perder lo capturado', async () => {
  const {context, page, errores} = await login('logistica');
  const recibo = `H112-${tag}`;
  try {
    await modulo(page, 'Logística');
    await irAPestana(() => abrirVistaLogistica(page, 'caja'), page.getByTestId('registrar-efectivo'));
    await page.getByTestId('registrar-efectivo').click();
    const dialogo = page.getByRole('dialog', {name: 'Registrar efectivo recibido'});
    await opcion(page, dialogo.getByLabel('Cliente'), /./);
    await dialogo.getByLabel('Monto (MXN, hasta 2 decimales)').fill('42.50');
    await dialogo.getByLabel('Recibo entregado (ref.)').fill(recibo);
    // La sesión vence (se borran las cookies: la del laboratorio y la del proveedor de identidad).
    await context.clearCookies();
    await dialogo.getByRole('button', {name: 'Registrar', exact: true}).click();
    const aviso = page.getByTestId('sesion-vencida');
    await aviso.waitFor();
    assert.match(await aviso.innerText(), /Tu sesión expiró/);
    assert.doesNotMatch(await page.locator('body').innerText(), /SESION_REQUERIDA/, 'sin el código interno');
    // Negativo: sin volver a entrar, «Ya inicié sesión» lo dice y el aviso sigue.
    await aviso.getByTestId('sesion-continuar').click();
    await aviso.getByText('Todavía no hay una sesión abierta.', {exact: false}).waitFor();
    // Reingreso en otra pestaña (regresa a la misma ruta).
    const [pestana] = await Promise.all([context.waitForEvent('page'), aviso.getByTestId('sesion-iniciar').click()]);
    await pestana.waitForLoadState();
    await entrarEn(pestana, 'logistica');
    await pestana.close();
    await aviso.getByTestId('sesion-continuar').click();
    await aviso.waitFor({state: 'hidden'});
    await toast(page, 'Sesión iniciada de nuevo');
    // Lo capturado sigue en el formulario y ahora se registra.
    assert.equal(await dialogo.getByLabel('Recibo entregado (ref.)').inputValue(), recibo);
    assert.equal(await dialogo.getByLabel('Monto (MXN, hasta 2 decimales)').inputValue(), '42.50');
    await dialogo.getByRole('button', {name: 'Registrar', exact: true}).click();
    await toast(page, 'en custodia');
    const [fila] = await q('SELECT amount::text AS amount,status FROM logistics_cash_custody WHERE receipt_reference=$1', [recibo]);
    assert.deepEqual([fila?.amount, fila?.status], ['42.50', 'en_custodia']);
    assert.deepEqual(errores, []);
  } finally { await context.close(); }
});

test('H-112 en Recepción: tras volver a entrar en otra pestaña, el reintento usa la sesión nueva y registra lo capturado', async () => {
  const [{id: L}] = await q('SELECT id FROM laboratory_context');
  const [{id: W}] = await q("SELECT id FROM warehouses WHERE code='ALMACEN-PRINCIPAL'");
  const skuId = randomUUID(), code = `SKU-H112-${tag}`, lote = `LOTE-H112-${tag}`;
  await q("INSERT INTO skus(laboratory_id,id,code,display_name,unit,synthetic) VALUES($1,$2,$3,'Material H-112 · SINTÉTICO','g',true)", [L, skuId, code]);
  const {context, page, errores} = await login('almacen');
  try {
    await modulo(page, 'Inventarios');
    const region = page.getByRole('region', {name: 'Recepción de materiales', exact: true});
    await irAPestana(() => abrirVistaInventarios(page, 'recepcion'), region);
    await page.getByLabel('Almacén de recepción', {exact: true}).selectOption(W);
    // B7 (2026-12-05): buscador con sugerencias.
    const campo = page.getByRole('combobox', {name: 'Buscar material', exact: true});
    await campo.click();
    await campo.fill(code);
    await page.getByRole('listbox', {name: 'Buscar material'}).getByRole('option').filter({hasText: `${code} · `}).first().click();
    await page.getByRole('radio', {name: 'Lote nuevo', exact: true}).check();
    await page.getByLabel('Código del lote nuevo', {exact: true}).fill(lote);
    await page.getByLabel('Vencimiento del lote nuevo', {exact: true}).fill('2099-12-31');
    await page.getByLabel('Cantidad recibida', {exact: true}).fill('3');
    await page.getByRole('button', {name: 'Agregar línea', exact: true}).click();
    await page.getByLabel('Referencia de la recepción', {exact: true}).fill(`REM H112 ${tag}`);
    await page.getByRole('button', {name: 'Revisar resumen', exact: true}).click();
    await page.getByRole('region', {name: 'Resumen de la recepción', exact: true}).waitFor();
    // La sesión vence justo antes de confirmar.
    await context.clearCookies();
    await page.getByRole('button', {name: 'Confirmar recepción', exact: true}).click();
    const aviso = page.getByTestId('sesion-vencida');
    await aviso.waitFor();
    assert.equal((await q('SELECT count(*)::int AS n FROM stock_lots WHERE sku_id=$1', [skuId]))[0].n, 0, 'el 401 no registró nada');
    const [pestana] = await Promise.all([context.waitForEvent('page'), aviso.getByTestId('sesion-iniciar').click()]);
    await pestana.waitForLoadState();
    await entrarEn(pestana, 'almacen');
    await pestana.close();
    await aviso.getByTestId('sesion-continuar').click();
    await aviso.waitFor({state: 'hidden'});
    // La pantalla conserva lo capturado y el reintento lleva el token de la sesión nueva (no el de su copia vencida).
    await page.getByRole('button', {name: 'Reintentar el mismo envío', exact: true}).click();
    await page.getByRole('region', {name: 'Comprobante de recepción', exact: true}).waitFor();
    const [nuevo] = await q('SELECT l.id FROM stock_lots l WHERE l.sku_id=$1 AND l.code=$2', [skuId, lote]);
    assert.ok(nuevo, 'el lote se registró');
    const [saldo] = await q('SELECT on_hand::text AS v FROM stock_balances WHERE lot_id=$1 AND warehouse_id=$2', [nuevo.id, W]);
    assert.equal(saldo?.v, '3.0000');
    assert.deepEqual(errores, []);
  } finally { await context.close(); }
});

test('H-103: «Solicitar» una refacción crea la solicitud de compra real; sin el permiso de compras queda apagado', async () => {
  const [eq] = await q("SELECT id,code FROM equipment WHERE code='FRES-N-01'");
  assert.ok(eq, 'la semilla tiene FRES-N-01 con una refacción registrada');
  const abrirEquipo = async page => {
    await modulo(page, 'Inventarios');
    const boton = page.getByRole('button', {name: new RegExp(`^${eq.code}`)}).first();
    await irAPestana(() => abrirVistaInventarios(page, 'equipos'), boton);
    await boton.click();
    const solicitar = page.locator('[data-testid^="equipo-refaccion-solicitar-"]').first();
    await solicitar.waitFor();
    return solicitar;
  };
  // Negativo: Técnico (lee Inventarios y Equipos, sin inventario.comprar).
  const tec = await login('tecnico');
  try {
    const solicitar = await abrirEquipo(tec.page);
    assert.equal(await solicitar.isDisabled(), true);
    const titulo = await solicitar.getAttribute('title');
    assert.match(titulo, /permiso de compras/);
    assert.doesNotMatch(titulo, /inventario\.comprar/, 'el título no nombra el permiso técnico (RI-40)');
    assert.equal(await tec.page.getByText(/no integrad/).count(), 0, 'sin el falso «no integrado»');
    assert.deepEqual(tec.errores, []);
  } finally { await tec.context.close(); }
  // Positivo: Almacén (tiene inventario.comprar).
  const {context, page, errores} = await login('almacen');
  try {
    const antes = (await q('SELECT count(*)::int AS n FROM inventory_purchase_requests'))[0].n;
    const solicitar = await abrirEquipo(page);
    assert.equal(await solicitar.isEnabled(), true);
    await solicitar.click();
    const dialogo = page.getByRole('dialog', {name: /Solicitar repuesto/});
    await dialogo.waitFor();
    // El detalle llega escrito con la orden de mantenimiento y la refacción.
    const nota = dialogo.locator('textarea');
    await esperar(async () => /^OTM-\d+ · .+\(ejemplo\)/.test(await nota.inputValue()), 'el detalle trae la orden y la refacción');
    const detalle = await nota.inputValue();
    await opcion(page, dialogo.getByTestId('equipo-repuesto-articulo'), /./);
    await dialogo.getByTestId('equipo-repuesto-enviar').click();
    await toast(page, 'creada en Inventarios · Compras');
    const filas = await q('SELECT reason FROM inventory_purchase_requests ORDER BY number DESC LIMIT 1');
    assert.equal((await q('SELECT count(*)::int AS n FROM inventory_purchase_requests'))[0].n, antes + 1);
    assert.equal(filas[0].reason.startsWith(`Repuesto para equipo ${eq.code}`), true, filas[0].reason);
    assert.equal(filas[0].reason.endsWith(` — ${detalle}`), true, filas[0].reason);
    assert.deepEqual(errores, []);
  } finally { await context.close(); }
});

test('H-116: cancelar y archivar una nota interna piden confirmación; «Volver» no ejecuta nada', async () => {
  const {context, page, errores} = await login('coordinador');
  try {
    const [o] = await q(`SELECT folio,order_id FROM order_admin WHERE review_status='revisada_conforme' AND delivered_at IS NULL AND cancelled_at IS NULL ORDER BY folio_number LIMIT 1`);
    assert.ok(o, 'hay una orden abierta');
    const texto = `Nota H-116 ${tag} · SINTÉTICO`;
    const r = await comando(page, `/tablero/ordenes/${o.order_id}/notas`, {body: texto, category: 'operativa', type: 'aviso', priority: 'normal', responsible_user_id: null, due_date: null, mentions: []});
    assert.equal(r.status, 201, JSON.stringify(r.body));
    await page.getByPlaceholder(BUSCAR_ORDENES).fill(o.folio);
    await page.locator('table tbody tr').first().click();
    await page.getByRole('button', {name: 'Detalle completo'}).click();
    await page.getByRole('tab', {name: /Notas internas/}).click();
    const nota = page.locator('li').filter({hasText: texto});
    await nota.waitFor();
    await nota.getByRole('button', {name: 'Cancelar', exact: true}).click();
    const confirmar = page.getByRole('alertdialog', {name: '¿Cancelar esta nota?'});
    await confirmar.waitFor();
    assert.match(await confirmar.innerText(), /ya no se puede editar ni resolver/);
    await confirmar.getByRole('button', {name: 'Volver'}).click();
    await confirmar.waitFor({state: 'hidden'});
    assert.equal((await q('SELECT status FROM order_notes WHERE order_id=$1 AND body=$2', [o.order_id, texto]))[0].status, 'abierta', '«Volver» no cancela');
    await nota.getByRole('button', {name: 'Cancelar', exact: true}).click();
    await confirmar.getByRole('button', {name: 'Cancelar nota'}).click();
    await toast(page, 'Nota cancelada');
    assert.equal((await q('SELECT status FROM order_notes WHERE order_id=$1 AND body=$2', [o.order_id, texto]))[0].status, 'cancelada');
    // La lista muestra por omisión las abiertas: se pasa a «Todas» para archivar la cancelada.
    await opcion(page, page.getByRole('combobox').filter({hasText: /^Abierta$/}).first(), 'Todas');
    await nota.getByRole('button', {name: 'Archivar', exact: true}).click();
    const archivar = page.getByRole('alertdialog', {name: '¿Archivar esta nota?'});
    await archivar.getByRole('button', {name: 'Archivar nota'}).click();
    await toast(page, 'Nota archivada');
    assert.equal((await q('SELECT status FROM order_notes WHERE order_id=$1 AND body=$2', [o.order_id, texto]))[0].status, 'archivada');
    assert.deepEqual(errores, []);
  } finally { await context.close(); }
});
