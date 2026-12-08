// AUD-53, AUD-54 y AUD-55 (decisiones de David del 2026-10-07) en pantalla, con inicio de sesión real en Keycloak. Los roles se
// asignan con los comandos reales del administrador (asignarRol; definirRol para los roles propios de la prueba) y al terminar
// cada usuario vuelve a sus roles de fábrica:
//  · AUD-53: quien solo tiene «Pagos y costos» abre en Finanzas › Nómina productiva y la barra conserva su orden (Inventarios
//    antes que Finanzas). Los demás entran donde entraban: Recepción en la semilla de desarrollo (con «Pagos y costos») por Órdenes; con un
//    módulo antes de Inventarios (Logística, desde el orden de la barra del 2026-12-03), por ese módulo; con el permiso de costos sin Nómina, por Inventarios › Compras.
//  · AUD-54: sin inventario.leer no se ofrecen los botones de otros módulos hacia pestañas de Inventarios distintas de Compras.
//    «Inventarios» en los materiales del detalle de una orden: Recepción en la semilla de desarrollo no lo ve; Almacén y Coordinación sí, y lleva
//    a Consumo por UP con la orden buscada. «Ver kardex y lotes en Inventarios» del detalle de partida: Logística no; Coordinación
//    sí. Inteligencia: quien solo la lee no ve «Ver en Inventarios», «Ver reorden», «Ver proveedores» ni «Ir a Inventarios» en la
//    alerta de materiales faltantes; Coordinación ve «Ver reorden», «Ver proveedores» e «Ir a Inventarios». Desde AUD-65 (regla
//    general), «Ver compras» y «Ver en Inventarios» (Valor) exigen además poder abrir esas pestañas: ni quien solo lee Inteligencia ni
//    Coordinación (sin permiso de compras ni «Pagos y costos») los ven; los positivos están en erp-pantallas-aud65-66.
//  · AUD-55: con un precio faltante, Coordinación (sin la economía de las órdenes) ve «Aprobar orden» deshabilitado con «Falta
//    el precio de <concepto>: lo aprueba quien ve la economía (importe manual) o se agrega a la lista» a la vista, y el rechazo
//    del servidor dice lo mismo. Administración (con la economía) sigue como antes.
// MODIFICA datos: solo contra una base de PRUEBA, con el arnés aislado:
//   node dev/erp/entorno-prueba.mjs --caso g53_nav --web 3024 --api 3124 -- node --test --test-concurrency=1 tests/erp-pantallas-aud53-55.e2e.mjs
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import {chromium} from 'playwright';
import {abrirModulo, barraInventarios, esperarVistaInventarios, modulosVisibles, barraFinanzas, abrirVistaInteligencia} from './_modulos.mjs';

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
const db = new pg.Pool({host: '127.0.0.1', port: Number(env.ERP_DB_PORT || 55441), database: DB, user: 'innovatech_owner', password: 'innovatech_local_owner', max: 2});
const q = async (sql, params = []) => (await db.query(sql, params)).rows;
const LAB = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const RECEPCION = 'a0000000-0000-4000-8000-000000000009', TECNICO = 'a0000000-0000-4000-8000-000000000003';
const PAGOS_Y_COSTOS = 'Pagos y costos';
let browser;
// Recepción ya no trae «Pagos y costos» de fábrica (David, 2026-12-08): esta prueba se lo da como lo haría el administrador.
before(async () => { await darPagosYCostos(db);browser = await chromium.launch();});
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
// Comando y lectura con la sesión del navegador (su cookie, su CSRF y una clave de operación nueva).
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
const modulos = page => modulosVisibles(page);
// Finanzas ya no tiene renglón de título (SPEC-FINANZAS RF-03): su barra de vistas es la señal de que el módulo está abierto.
const titulo = (page, nombre) => nombre === 'Finanzas' ? barraFinanzas(page) : page.getByRole('heading', {name: nombre, exact: true, level: 1});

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

// ── Órdenes ─────────────────────────────────────────────────────────────────────────────────────────────────────────
async function abrirOrden(page, folio) {
  await page.getByPlaceholder(BUSCAR_ORDENES).fill(folio);
  await page.locator('table tbody tr').filter({hasText: folio}).first().click();
  await page.getByRole('dialog').filter({hasText: folio}).getByText('Progreso productivo').first().waitFor({timeout: 20000});
}
// Detalle completo de la orden › Materiales (Órdenes de trabajo).
async function materialesDeOrden(page, folio) {
  await abrirOrden(page, folio);
  await page.getByRole('button', {name: 'Detalle completo'}).click();
  // Es una página completa (Fase 3 de paneles), ya no un diálogo.
  const detalle = page.getByTestId('orden-pagina');
  await detalle.getByRole('tab', {name: 'Materiales', exact: true}).click();
  await detalle.getByText('Demanda de material (receta congelada al capturar)').waitFor({timeout: 15000});
  return detalle;
}
// Producción › detalle de una unidad con material (el detalle de partida de Rutas pasó aquí, SPEC-PRODUCCION RP-14).
async function detalleUnidadConMaterial(page) {
  await abrirModulo(page, 'Producción');
  await page.waitForSelector('section[aria-label^="Estación"]');
  const [u] = await q(`SELECT pu.code FROM production_units pu WHERE pu.status='en_flujo'
    AND EXISTS(SELECT 1 FROM stock_reservations sr WHERE sr.work_id=pu.work_id) ORDER BY pu.unit_number LIMIT 1`);
  assert.ok(u, 'la semilla tiene una UP en flujo con material');
  await page.locator(`article[aria-label="Unidad de Producción ${u.code}"]`).getByTitle('Ver detalle de la unidad').first().click(); // el código (RP-13: el nombre también lo abre)
  const detalle = page.getByRole('dialog');
  await detalle.getByRole('heading', {name: 'Materiales'}).waitFor({timeout: 20000});
  // Espera a que lleguen las filas de material: sin ellas el enlace a Inventarios no se muestra para nadie.
  await detalle.locator('section', {has: page.getByRole('heading', {name: 'Materiales'})}).locator('li').first().waitFor();
  return detalle;
}

test('AUD-53 · quien solo tiene «Pagos y costos» abre en Finanzas › Nómina productiva con la barra en su orden; los demás perfiles entran donde entraban', async () => {
  assert.deepEqual(await rolesDe(RECEPCION), ['Atención a clientes', PAGOS_Y_COSTOS], 'de fábrica, Recepción tiene «Pagos y costos»');
  const adm = await login('admin-lab');
  try {
    // 1. Solo «Pagos y costos»: Administración le quita «Atención a clientes» a Recepción con el comando real.
    await fijarRoles(adm, RECEPCION, [PAGOS_Y_COSTOS]);
    const pc = await login('recepcion');
    const caps = ok(await lectura(pc.page, '/session')).lab_capabilities;
    assert.deepEqual([...caps].sort(), ['destajo.leer', 'inventario.costos', 'nomina.aprobar', 'nomina.leer', 'nomina.pagar']);
    assert.deepEqual(await modulos(pc.page), ['Inventarios', 'Finanzas'], 'la barra no cambia de orden: Inventarios sigue antes que Finanzas');
    await titulo(pc.page, 'Finanzas').waitFor({timeout: 15000});
    await pc.page.getByRole('heading', {name: 'Nómina productiva'}).waitFor({timeout: 15000});
    assert.equal(await pc.page.getByRole('tab', {name: /Nómina productiva/}).getAttribute('aria-selected'), 'true');
    assert.equal(await titulo(pc.page, 'Inventarios').count(), 0, 'no entra por Inventarios › Compras');
    // Inventarios sigue en la barra con Compras (AUD-21) y, desde SPEC-FINANZAS D-F5, «Valor y reportes» (la valuación salió de Finanzas).
    await abrirModulo(pc.page, 'Inventarios');
    await pc.page.getByTestId('inv-tab-compras').waitFor();
    assert.deepEqual(await barraInventarios(pc.page).locator('[data-testid^="inv-tab-"]').evaluateAll(t => t.map(x => x.dataset.testid)), ['inv-tab-compras', 'inv-tab-reportes']);
    assert.equal(await pc.page.getByTestId('inv-perfil').count(), 0, 'sin la franja de perfil (AUD-76: la SPEC de Inventarios la retiró)');
    assert.deepEqual(pc.rechazos, [], 'ninguna lectura rechazada');
    assert.deepEqual(pc.errores, []);
    await pc.context.close();

    // 2. Recepción en la semilla de desarrollo («Atención a clientes» y «Pagos y costos»): entra por Órdenes, como antes.
    await fijarRoles(adm, RECEPCION, ['Atención a clientes', PAGOS_Y_COSTOS]);
    const rec = await login('recepcion');
    assert.equal((await modulos(rec.page))[0], 'Órdenes de trabajo');
    await rec.page.getByPlaceholder(BUSCAR_ORDENES).waitFor({timeout: 15000});
    assert.equal(await titulo(rec.page, 'Finanzas').count(), 0);
    assert.deepEqual(rec.errores, []);
    await rec.context.close();

    // 3. «Pagos y costos» con un módulo antes de Inventarios (Logística; orden de la barra de David, 2026-12-03): entra por
    //    Logística, el primero de su barra.
    await rolPropio(adm, 'Lee logística · SINTÉTICO', ['logistica.leer']);
    await fijarRoles(adm, RECEPCION, [PAGOS_Y_COSTOS, 'Lee logística · SINTÉTICO']);
    const eq = await login('recepcion');
    assert.deepEqual(await modulos(eq.page), ['Logística', 'Inventarios', 'Finanzas']);
    await titulo(eq.page, 'Logística').waitFor({timeout: 15000});
    assert.equal(await titulo(eq.page, 'Finanzas').count(), 0);
    assert.deepEqual(eq.errores, []);
    await eq.context.close();

    // 4. Solo el permiso de costos, sin Nómina productiva: entra por Inventarios › Compras, como antes de AUD-53.
    await rolPropio(adm, 'Solo costos · SINTÉTICO', ['inventario.costos']);
    await fijarRoles(adm, RECEPCION, ['Solo costos · SINTÉTICO']);
    const costos = await login('recepcion');
    // SPEC-FINANZAS D-F5: la valuación salió de Finanzas; con solo el permiso de costos no le queda nada ahí y ya no ve el módulo.
    assert.deepEqual(await modulos(costos.page), ['Inventarios']);
    await titulo(costos.page, 'Inventarios').waitFor({timeout: 15000});
    await costos.page.getByTestId('inv-tab-compras').waitFor();
    assert.equal(await costos.page.getByTestId('inv-tab-compras').getAttribute('aria-current'), 'page');
    assert.deepEqual(costos.errores, []);
    await costos.context.close();
  } finally {
    await fijarRoles(adm, RECEPCION, ['Atención a clientes', PAGOS_Y_COSTOS]);
    await adm.context.close();
  }
});

test('AUD-54 · «Inventarios» de los materiales de una orden y «Ver kardex y lotes» del detalle de partida: solo con inventario.leer', async () => {
  // Una orden aprobada con demanda de material (semilla).
  const [orden] = await q(`SELECT oa.folio FROM order_admin oa WHERE oa.review_status='revisada_conforme' AND oa.cancelled_at IS NULL AND oa.delivered_at IS NULL
    AND EXISTS(SELECT 1 FROM stock_reservations sr WHERE sr.order_id=oa.order_id) ORDER BY oa.folio_number LIMIT 1`);
  assert.ok(orden, 'una orden aprobada con reservas de material en la semilla');

  // Recepción en la semilla de desarrollo: tiene «Pagos y costos» (abre Inventarios solo por Compras) y no consulta el inventario.
  const rec = await login('recepcion');
  const caps = ok(await lectura(rec.page, '/session')).lab_capabilities;
  assert.ok(caps.includes('inventario.costos') && !caps.includes('inventario.leer'));
  const sinBoton = await materialesDeOrden(rec.page, orden.folio);
  assert.equal(await sinBoton.getByRole('button', {name: 'Inventarios', exact: true}).count(), 0, 'Recepción no ve el botón hacia Consumo por UP');
  assert.deepEqual(rec.errores, []);
  await rec.context.close();

  // Coordinación lo ve en el mismo lugar.
  const coord = await login('coordinador');
  const conBoton = await materialesDeOrden(coord.page, orden.folio);
  await conBoton.getByRole('button', {name: 'Inventarios', exact: true}).waitFor();
  await coord.page.keyboard.press('Escape');

  // Almacén lo ve y lleva a Inventarios › Consumo por UP con la orden buscada.
  const alm = await login('almacen');
  const detalle = await materialesDeOrden(alm.page, orden.folio);
  // El botón «Inventarios» de los materiales del detalle de la orden (no el módulo de la barra).
  await detalle.getByRole('button', {name: 'Inventarios', exact: true}).click();
  await esperarVistaInventarios(alm.page, 'consumo-pu');
  const busqueda = alm.page.getByPlaceholder('Buscar orden o trabajo…');
  await busqueda.waitFor({timeout: 15000});
  assert.equal(await busqueda.inputValue(), orden.folio);
  assert.deepEqual(alm.errores, []);
  await alm.context.close();

  // Detalle de la unidad: Logística (lee Producción, no el inventario) no ve «Ver en Inventarios»; Coordinación sí.
  const log = await login('logistica');
  const capsLog = ok(await lectura(log.page, '/session')).lab_capabilities;
  assert.ok(capsLog.includes('produccion.leer') && !capsLog.some(p => p.startsWith('inventario.')));
  const detLog = await detalleUnidadConMaterial(log.page);
  assert.equal(await detLog.getByRole('button', {name: 'Ver en Inventarios'}).count(), 0);
  assert.deepEqual(log.errores, []);
  await log.context.close();
  const detCoord = await detalleUnidadConMaterial(coord.page);
  await detCoord.getByRole('button', {name: 'Ver en Inventarios'}).waitFor();
  assert.deepEqual(coord.errores, []);
  await coord.context.close();
});

test('AUD-54 y AUD-65 · Inteligencia: quien no puede abrir Inventarios no ve «Ir a Inventarios» en Áreas ni en la hoja de alertas; Coordinación sí', async () => {
  const [faltantes] = await q(`SELECT count(*)::int AS n FROM stock_reservations sr JOIN order_admin oa ON oa.order_id=sr.order_id
    WHERE sr.status='faltante' AND oa.delivered_at IS NULL`);
  assert.ok(faltantes.n > 0, 'la semilla tiene materiales faltantes (alerta de Inteligencia › Hoy)');
  // Los enlaces por sección (Ver reorden, Ver compras...) se retiraron (SPEC-INTELIGENCIA): Áreas › Inventario trae un solo «Ir a Inventarios».
  const enlaces = ['Ir a Inventarios'];
  const verEnlaces = async page => {
    await abrirVistaInteligencia(page, 'areas');
    const tarjeta = page.locator('[data-area="inventario"]');
    await tarjeta.waitFor({timeout: 20000});
    await tarjeta.locator('[data-kpi]').first().waitFor({timeout: 20000});
    const r = {};
    for (const e of enlaces) r[e] = await tarjeta.getByRole('button', {name: e, exact: true}).count();
    return r;
  };
  // Hoy › «Materiales faltantes» › una fila: el recuadro «Gestión en Inventarios» y, si procede, «Ir a Inventarios».
  const irAInventarios = async page => {
    await abrirVistaInteligencia(page, 'hoy');
    await page.locator('[data-alerta-id="materiales_faltantes"]').click();
    const hoja = page.getByRole('dialog').filter({hasText: 'Materiales faltantes'});
    await hoja.locator('table[data-alerta="materiales_faltantes"] tbody tr').first().click();
    await hoja.getByText('Gestión en Inventarios').waitFor();
    return hoja;
  };
  const adm = await login('admin-lab');
  try {
    // Un perfil que solo lee Inteligencia (rol propio asignado a Técnico con los comandos reales).
    await rolPropio(adm, 'Solo Inteligencia · SINTÉTICO', ['inteligencia.leer']);
    await fijarRoles(adm, TECNICO, ['Solo Inteligencia · SINTÉTICO']);
    const bi = await login('tecnico');
    assert.deepEqual(await modulos(bi.page), ['Inteligencia de Negocios']);
    await titulo(bi.page, 'Inteligencia de Negocios').waitFor({timeout: 15000});
    // AUD-65: sin Inventarios, Áreas no ofrece «Ir a Inventarios».
    assert.deepEqual(await verEnlaces(bi.page), {'Ir a Inventarios': 0});
    const hojaBi = await irAInventarios(bi.page);
    assert.equal(await hojaBi.getByRole('button', {name: /Ir a Inventarios/}).count(), 0);
    assert.deepEqual(bi.errores, []);
    await bi.context.close();

    // Coordinación (lee el inventario): «Ver reorden», «Ver proveedores» e «Ir a Inventarios», que abre Reservas. AUD-65: no abre
    // Compras (sin permiso de compras ni de costos) ni Valor (sin costos), así que esos dos enlaces no se ofrecen.
    const coord = await login('coordinador');
    await abrirModulo(coord.page, 'Inteligencia de Negocios');
    await titulo(coord.page, 'Inteligencia de Negocios').waitFor({timeout: 15000});
    assert.deepEqual(await verEnlaces(coord.page), {'Ir a Inventarios': 1});
    const hoja = await irAInventarios(coord.page);
    await hoja.getByRole('button', {name: /Ir a Inventarios/}).click();
    await esperarVistaInventarios(coord.page, 'reservas');
    assert.deepEqual(coord.errores, []);
    await coord.context.close();
  } finally {
    await fijarRoles(adm, TECNICO, ['Técnico de producción']);
    await adm.context.close();
  }
});

test('AUD-55 · con un precio faltante, Coordinación (sin la economía) ve «Aprobar orden» deshabilitado con la explicación a la vista y el servidor rechaza con el mismo texto; Administración sigue como antes', async () => {
  // Una orden en revisión, de un cliente activo y con un solo trabajo vigente (semilla).
  const [orden] = await q(`SELECT oa.order_id AS id,oa.folio FROM order_admin oa JOIN orders o ON o.id=oa.order_id
    JOIN customer_profiles cp ON cp.customer_id=o.customer_id WHERE oa.review_status='en_revision' AND cp.status='activo'
    AND (SELECT count(*) FROM works w WHERE w.order_id=o.id AND w.retired_at IS NULL)=1 ORDER BY oa.folio_number LIMIT 1`);
  assert.ok(orden, 'una orden en revisión en la semilla');
  const adm = await login('admin-lab');
  const coord = await login('coordinador');
  const cot = ok(await lectura(adm.page, `/tablero/ordenes/${orden.id}/cotizacion`));
  assert.deepEqual([cot.manual_amount_allowed, cot.pending_settings], [false, []], 'todos los precios y la configuración, antes de retirar uno');
  const [linea] = cot.pricing.lines;
  const concepto = `${linea.display_name} (trabajo ${linea.position})`;
  const esperado = `No se puede aceptar: falta el precio de ${concepto}. Avisa a quien administra los precios.`;
  const fila = async () => (await q('SELECT price::text AS price,revision::text AS revision FROM price_list_items WHERE price_list_id=$1 AND catalog_item_id=$2',
    [cot.pricing.price_list_id, linea.catalog_item_id]))[0];
  const antes = await fila();
  // «Revisar» en el detalle de la orden (ya abierto) y el diálogo «Revisión de <folio>» con su cotización cargada.
  const revisar = async page => {
    await page.getByRole('button', {name: 'Revisar'}).click();
    const dialogo = page.getByRole('dialog', {name: `Revisión de ${orden.folio}`});
    // B1 (2026-12-05): la fecha sugerida sale con el formato del laboratorio (lib/fechas), no ISO; «—» sería sin cotización.
    await dialogo.getByText(/Sugerida: \d/).waitFor({timeout: 15000});
    return dialogo;
  };
  const hasta = async (condicion, mensaje) => {
    for (let i = 0; i < 50; i++) {
      if (await condicion()) return;
      await new Promise(r => setTimeout(r, 200));
    }
    assert.fail(mensaje);
  };
  try {
    // 1. Coordinación abre la revisión con todos los precios: «Aprobar orden» habilitado y sin la explicación.
    await abrirOrden(coord.page, orden.folio);
    let dialogo = await revisar(coord.page);
    const aprobar = dialogo.getByRole('button', {name: 'Aprobar orden'});
    await hasta(() => aprobar.isEnabled(), 'con todos los precios, «Aprobar orden» se habilita');
    assert.equal(await dialogo.getByTestId('aprobacion-sin-precio').count(), 0);

    // 2. Mientras la revisa, Administración retira ese precio (comando real retirarPrecio). Al aprobar, el rechazo del servidor
    //    dice quién la aprueba y el aviso ya no sugiere el importe manual.
    ok(await comando(adm.page, '/configuracion/precios/retiro', {reason: 'Faltante para probar AUD-55 (e2e)',
      retiros: [{price_list_id: cot.pricing.price_list_id, catalog_item_id: linea.catalog_item_id, expected_revision: antes.revision}]}));
    await aprobar.click();
    // AUD-123: el aviso muestra el texto sin el código técnico (el código sigue en la respuesta, abajo).
    const aviso = coord.page.locator('[data-sonner-toast]').filter({hasText: esperado}).first();
    await aviso.waitFor({timeout: 15000});
    const textoAviso = await aviso.innerText();
    assert.ok(textoAviso.includes(esperado), textoAviso);
    assert.ok(!textoAviso.includes('PRECIOS_PENDIENTES'), `sin el código a la vista: ${textoAviso}`);
    assert.ok(!textoAviso.includes('indica un importe manual con motivo'), textoAviso);
    //    Sin cerrar el diálogo, la revisión vuelve a leer la cotización: «Aprobar orden» queda deshabilitado con la explicación a la
    //    vista, sin que haga falta cerrarla y abrirla de nuevo (revisión de aud3/pantallas).
    const notaTrasRechazo = dialogo.getByTestId('aprobacion-sin-precio');
    await notaTrasRechazo.waitFor({timeout: 15000});
    assert.equal((await notaTrasRechazo.innerText()).trim(), esperado);
    assert.equal(await aprobar.isDisabled(), true, 'tras el rechazo, «Aprobar orden» queda deshabilitado en el mismo diálogo');
    await coord.page.keyboard.press('Escape');
    await dialogo.waitFor({state: 'detached'});

    // 3. Al volver a abrirla: «Aprobar orden» deshabilitado y la explicación a la vista junto al botón (y en aria-describedby),
    //    sin importes ni la opción de importe manual. «Requiere corrección» sigue disponible.
    dialogo = await revisar(coord.page);
    const nota = dialogo.getByTestId('aprobacion-sin-precio');
    await nota.waitFor();
    assert.equal(await nota.isVisible(), true);
    assert.equal((await nota.innerText()).trim(), esperado);
    const boton = dialogo.getByRole('button', {name: 'Aprobar orden'});
    assert.equal(await boton.isDisabled(), true);
    const describe = await boton.getAttribute('aria-describedby');
    assert.equal((await coord.page.locator(`[id="${describe}"]`).innerText()).trim(), esperado);
    assert.equal(await dialogo.getByTestId('aprobacion-importe-manual').count(), 0, 'sin economía no fija importes');
    assert.ok(!(await dialogo.innerText()).includes('$'), 'sin importes');
    await dialogo.getByRole('button', {name: 'Requiere corrección'}).click();
    await dialogo.locator('textarea').fill('Revisar el precio (e2e AUD-55)');
    assert.equal(await dialogo.getByRole('button', {name: 'Devolver con observaciones'}).isEnabled(), true);
    // El servidor dice lo mismo a Coordinación (su sesión, comando real).
    const d = ok(await lectura(coord.page, `/tablero/ordenes/${orden.id}`));
    const r = await comando(coord.page, `/tablero/ordenes/${orden.id}/aprobacion`, {expected_revision: d.revision, priority: 'normal',
      committed_due_date: cot.suggested_committed_due_date});
    assert.deepEqual([r.status, r.body.code, r.body.message], [409, 'PRECIOS_PENDIENTES', `PRECIOS_PENDIENTES: ${esperado}`]);
    assert.deepEqual(coord.errores, []);

    // 4. Administración (con la economía): como antes. «Sin precio» junto al importe manual, botón habilitado y, sin importe
    //    manual, el rechazo de siempre con la sugerencia del importe manual.
    await abrirOrden(adm.page, orden.folio);
    dialogo = await revisar(adm.page);
    const caja = dialogo.getByTestId('aprobacion-sin-precio');
    await caja.getByText(`Sin precio: ${concepto}`, {exact: true}).waitFor();
    await caja.getByTestId('aprobacion-importe-manual').waitFor();
    assert.ok(!(await dialogo.innerText()).includes('lo aprueba quien ve la economía'));
    const aprobarAdm = dialogo.getByRole('button', {name: 'Aprobar orden'});
    await hasta(() => aprobarAdm.isEnabled(), 'con la economía, «Aprobar orden» sigue habilitado aunque falte un precio');
    await aprobarAdm.click();
    const avisoAdm = adm.page.locator('[data-sonner-toast]').filter({hasText: `no tienen precio: ${concepto}`}).first();
    await avisoAdm.waitFor({timeout: 15000});
    const textoAdm = await avisoAdm.innerText();
    assert.ok(textoAdm.includes(`no tienen precio: ${concepto}`), textoAdm);
    assert.ok(!textoAdm.includes('PRECIOS_PENDIENTES'), `sin el código a la vista: ${textoAdm}`);
    assert.ok(textoAdm.includes('captúralos o indica un importe manual con motivo'), textoAdm);
    assert.deepEqual(adm.errores, []);
    const [despues] = await q('SELECT review_status FROM order_admin WHERE order_id=$1', [orden.id]);
    assert.equal(despues.review_status, 'en_revision', 'nada se aprobó');
  } finally {
    // Restituye el precio (capturarlo de nuevo lo reactiva) con el comando real.
    ok(await comando(adm.page, '/configuracion/precios', {reason: 'Restituye el precio (e2e AUD-55)',
      cambios: [{price_list_id: cot.pricing.price_list_id, catalog_item_id: linea.catalog_item_id, expected_revision: (await fila()).revision, price: antes.price}]}));
    await coord.context.close();
    await adm.context.close();
  }
});
