// Etapa 6 de la auditoría técnica del 2026-10-06 · navegación, inicio y barra ejecutiva, en el navegador (perfil erp) con inicio de
// sesión real en Keycloak:
//  · H-45: el módulo y la pestaña viven en la dirección; «Recargar» conserva el lugar, «Atrás» regresa al módulo anterior (no a la
//    pantalla de inicio de sesión), un enlace abre la pantalla también tras iniciar sesión, y lo que la sesión no puede abrir cae en
//    su pantalla de inicio;
//  · H-47: un dentista que entra por la raíz llega a su captura (/ordenes) sin el 403 de los avisos; una cuenta sin permisos ni
//    contexto se queda en «Mi cuenta», sin avisos ni rótulo «Usuario del laboratorio»;
//  · H-49: el aviso de configuración pendiente nombra los ajustes como Configuración y lleva a su categoría a quien puede guardarlos;
//    a quien no, la línea corta;
//  · H-108: «Saltar al contenido» es lo primero con Tab y lleva el foco a <main id="contenido">; el módulo activo lleva
//    aria-current="page"; Órdenes tiene su h1;
//  · H-113: Órdenes sin órdenes muestra el recuadro de «datos que da el laboratorio», no «Ninguna orden coincide con los filtros»;
//  · H-44: a 1366×768 las barras de pestañas avisan lo que queda fuera de vista, la rueda las desplaza y la pestaña activa se ve;
//  · AUD-101: a 1366×768, barra completa en Producción y Órdenes; compacta y plegable en los demás, con la preferencia recordada;
//    flechas cuando hay indicadores fuera de vista.
// Solo lectura (no cambia datos: los casos de H-49 y H-113 simulan la respuesta del servidor). Con el arnés aislado:
//   env ERP_COMPOSE_PROJECT=inovatech-erp-dev ERP_DB_PORT=55442 ERP_OIDC_PORT=58092 node dev/erp/entorno-prueba.mjs --caso <c> \
//     --web 3023 --api 3123 -- node --test --test-concurrency=1 tests/erp-navegacion-etapa6.e2e.mjs
// Con NAVEGADOR=firefox corre en Firefox (el navegador de David).
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {chromium, firefox} from 'playwright';
import {abrirModulo, tieneModulo, barraInventarios, esperarVistaInventarios, barraInteligencia, esperarVistaInteligencia} from './_modulos.mjs';

import {BUSCAR_ORDENES} from './_produccion.mjs';
if (!/^302[1-9]$/.test(process.env.ERP_WEB_PORT ?? '')) {
  throw new Error('Exige ERP_WEB_PORT 3021–3029 (la web del arnés aislado); 3020 es la aplicación de trabajo.');
}
const BASE = `http://127.0.0.1:${process.env.ERP_WEB_PORT}`;
const OIDC_PORT = String(process.env.ERP_OIDC_PORT || 58091);
const MOTOR = process.env.NAVEGADOR === 'firefox' ? firefox : chromium;
const LAPTOP = {width: 1366, height: 768};
let browser;
before(async () => {browser = await MOTOR.launch();});
after(async () => {await browser?.close();});

async function login(usuario, {viewport = {width: 1500, height: 950}, ruta = '/', esperar = true} = {}) {
  const context = await browser.newContext({viewport, locale: 'es-MX'});
  const page = await context.newPage();
  const errores = [], prohibidas = [];
  page.on('pageerror', e => errores.push(String(e)));
  page.on('response', r => {if (r.status() === 403 && new URL(r.url()).pathname.startsWith('/api/v1/')) prohibidas.push(new URL(r.url()).pathname);});
  await page.goto(`${BASE}${ruta}`);
  await page.getByRole('button', {name: 'Iniciar sesión'}).click();
  await page.waitForURL(u => new URL(u).port === OIDC_PORT);
  await page.fill('#username', usuario);
  await page.fill('#password', 'Sintetico-local-123!');
  await page.click('#kc-login');
  await page.waitForURL(u => u.toString().startsWith(BASE));
  if (esperar) await page.waitForSelector('[data-testid="aviso-entorno"]', {timeout: 30000});
  return {context, page, errores, prohibidas};
}
const modulos = page => page.locator('nav[aria-label="Módulos principales"]');
const irModulo = (page, nombre) => abrirModulo(page, nombre);
const consulta = page => Object.fromEntries(new URL(page.url()).searchParams);
const ordenesListas = page => page.getByPlaceholder(BUSCAR_ORDENES).waitFor({timeout: 30000});
const pestanaActiva = page => barraInventarios(page).locator('[aria-current="page"]').first().getAttribute('data-testid');

// ── H-45 ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────

test('H-45 · positivo: el módulo y la pestaña quedan en la dirección; Recargar los conserva y Atrás regresa al módulo anterior', async () => {
  const s = await login('coordinador');
  await ordenesListas(s.page);
  assert.deepEqual(consulta(s.page), {}, 'la pantalla de inicio no necesita consulta');
  await irModulo(s.page, 'Inventarios');
  await s.page.getByTestId('inv-tab-existencias').waitFor();
  assert.equal(consulta(s.page).modulo, 'inventarios', 'cambiar de módulo escribe la dirección');
  const largo = await s.page.evaluate(() => history.length);
  await s.page.getByTestId('inv-tab-existencias').click();
  await s.page.waitForFunction(() => new URL(location.href).searchParams.get('pestana') === 'existencias');
  assert.equal(await s.page.evaluate(() => history.length), largo, 'cambiar de pestaña reemplaza la entrada (no agrega)');

  await s.page.reload();
  await s.page.waitForSelector('[data-testid="aviso-entorno"]', {timeout: 30000});
  await esperarVistaInventarios(s.page, 'existencias', 20000);
  assert.equal(await pestanaActiva(s.page), 'inv-tab-existencias', 'Recargar vuelve a Inventarios › Existencias');
  assert.equal(await modulos(s.page).locator('[aria-current="page"]').innerText().then(t => t.trim()), 'Inventarios');

  await s.page.goBack();
  await ordenesListas(s.page);
  assert.equal(new URL(s.page.url()).origin, BASE, 'Atrás no sale del sistema');
  assert.equal(await s.page.getByRole('button', {name: 'Iniciar sesión'}).count(), 0, 'ni lleva a la pantalla de inicio de sesión');
  assert.equal(consulta(s.page).modulo, undefined);
  await s.page.goForward();
  await esperarVistaInventarios(s.page, 'existencias', 20000);
  assert.deepEqual(s.errores, []);
  await s.context.close();
});

test('H-45 · positivo: un enlace a una pantalla la abre después de iniciar sesión (vuelta de OIDC)', async () => {
  const s = await login('almacen', {ruta: '/?modulo=inventarios&pestana=merma'});
  await esperarVistaInventarios(s.page, 'merma', 30000);
  assert.deepEqual(consulta(s.page), {modulo: 'inventarios', pestana: 'merma'});
  assert.deepEqual(s.errores, []);
  await s.context.close();
});

test('H-45 · negativo: un módulo o una pestaña que la sesión no puede abrir cae en su pantalla de inicio o en la primera pestaña', async () => {
  const s = await login('coordinador', {ruta: '/?modulo=finanzas&pestana=cxc'});
  await ordenesListas(s.page);
  await s.page.waitForFunction(() => !new URL(location.href).searchParams.has('modulo') || new URL(location.href).searchParams.get('modulo') === 'ordenes');
  assert.equal(await tieneModulo(s.page, 'Finanzas'), false, 'Coordinación no ve Finanzas');
  assert.deepEqual(s.prohibidas.filter(p => p.startsWith('/api/v1/finanzas')), [], 'no se pidió nada de Finanzas');
  await s.context.close();
  // AUD-03: Almacén no abre Inventarios › Valor aunque la dirección lo pida.
  const a = await login('almacen', {ruta: '/?modulo=inventarios&pestana=valor'});
  await a.page.getByTestId('barra-pestanas-inventarios').waitFor({timeout: 30000});
  await a.page.waitForTimeout(800);
  assert.equal(await a.page.getByTestId('inv-tab-valor').count(), 0);
  assert.notEqual(consulta(a.page).pestana, 'valor');
  assert.deepEqual(a.prohibidas, []);
  await a.context.close();
});

// ── H-47 ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────

test('H-47 · positivo: un dentista que entra por la raíz llega a su captura de órdenes, sin el 403 de los avisos', async () => {
  const s = await login('dentista-a', {esperar: false});
  await s.page.waitForURL(u => new URL(u).pathname === '/ordenes', {timeout: 30000});
  await s.page.getByRole('heading', {name: /Órdenes/}).first().waitFor({timeout: 30000});
  await s.page.waitForTimeout(800);
  assert.deepEqual(s.prohibidas.filter(p => p === '/api/v1/avisos'), [], 'no pide los avisos del laboratorio');
  // El rótulo de la barra del tablero, exacto: la ayuda de la Captura (plegada) dice «Todo usuario del laboratorio con acceso…».
  assert.equal(await s.page.getByText('Usuario del laboratorio', {exact: true}).count(), 0);
  assert.deepEqual(s.errores, []);
  await s.context.close();
});

test('H-47 · positivo: en su captura, el dentista tiene el enlace «Mi cuenta» (que la abre) y no el de «Tablero del laboratorio»', async () => {
  // La captura (/ordenes) ofrece «Iniciar sesión» como enlace, no como el botón del tablero: se entra por la raíz, que lleva al
  // dentista a su captura.
  const s = await login('dentista-a', {esperar: false});
  await s.page.waitForURL(u => new URL(u).pathname === '/ordenes', {timeout: 30000});
  const encabezado = s.page.locator('header').filter({has: s.page.getByRole('heading', {name: 'Mancilla InovvaTech · Órdenes'})});
  await encabezado.getByRole('link', {name: 'Mi cuenta', exact: true}).waitFor({timeout: 30000});
  assert.equal(await s.page.getByRole('link', {name: 'Tablero del laboratorio'}).count(), 0, 'sin enlace al tablero que lo rebota');
  await encabezado.getByRole('link', {name: 'Mi cuenta', exact: true}).click();
  await s.page.getByRole('heading', {name: 'Mi cuenta'}).waitFor({timeout: 30000});
  await s.page.waitForTimeout(800);
  assert.equal(new URL(s.page.url()).pathname, '/', 'se queda en Mi cuenta: no se desvía a /ordenes');
  assert.equal(consulta(s.page).modulo, 'cuenta');
  assert.deepEqual(s.prohibidas.filter(p => p === '/api/v1/avisos'), []);
  assert.deepEqual(s.errores, []);
  await s.context.close();
});

test('H-47 · negativo y B7: en la captura, una persona del laboratorio ve la barra común del ERP con Órdenes activo, no la cabecera del dentista', async () => {
  // B7 (David, 2026-12-05, «Barra del ERP solo al lab»): sustituye al enlace «Tablero del laboratorio».
  const s = await login('coordinador');
  await s.page.goto(`${BASE}/ordenes`);
  const barra = s.page.getByRole('navigation', {name: 'Módulos principales'});
  await barra.waitFor({timeout: 30000});
  // Órdenes de trabajo queda marcado como activo (en la fila o, si no cabe, en «Más» con su nombre).
  assert.match(await barra.locator('[aria-current="page"]').innerText(), /Órdenes de trabajo/);
  assert.equal(await s.page.getByRole('heading', {name: 'Mancilla InovvaTech · Órdenes'}).count(), 0, 'sin la cabecera del dentista');
  assert.equal(await s.page.getByRole('link', {name: 'Tablero del laboratorio', exact: true}).count(), 0);
  // M-4 (revisor F4): con cambios sin guardar, cambiar de módulo desde la barra pregunta antes de salir de la captura.
  const paciente = s.page.getByRole('textbox', {name: /^Nombre o referencia del paciente/});
  await paciente.fill('Paciente B7 SINTÉTICO');
  const irAProduccion = () => barra.getByRole('button', {name: 'Producción', exact: true}).click();
  const salida = s.page.getByRole('alertdialog', {name: 'Salir de captura', exact: true});
  await irAProduccion();
  await salida.waitFor();
  await salida.getByRole('button', {name: 'Quedarme aquí', exact: true}).click();
  assert.equal(new URL(s.page.url()).pathname, '/ordenes', 'se queda en la captura');
  assert.equal(await paciente.inputValue(), 'Paciente B7 SINTÉTICO', 'conserva lo capturado');
  await irAProduccion();
  await salida.getByRole('button', {name: 'Descartar cambios y salir', exact: true}).click();
  await s.page.waitForURL(u => new URL(u).pathname === '/' && new URL(u).searchParams.get('modulo') === 'produccion', {timeout: 30000});
  await s.page.goto(`${BASE}/ordenes`);
  await barra.waitFor({timeout: 30000});
  await s.page.getByTestId('logo-inicio').click();
  await s.page.waitForSelector('[data-testid="aviso-entorno"]', {timeout: 30000});
  assert.equal(new URL(s.page.url()).pathname, '/');
  assert.deepEqual(s.errores, []);
  await s.context.close();
});

test('H-47 · positivo: un dentista con un enlace a un módulo del laboratorio también termina en su captura', async () => {
  const s = await login('dentista-a', {ruta: '/?modulo=produccion&pestana=capacidad', esperar: false});
  await s.page.waitForURL(u => new URL(u).pathname === '/ordenes', {timeout: 30000});
  assert.deepEqual(s.prohibidas.filter(p => p === '/api/v1/avisos'), []);
  assert.deepEqual(s.errores, []);
  await s.context.close();
});

test('H-47 · negativo: un dentista que pide «Mi cuenta» por la dirección la ve (no se le desvía) y «Volver» lo lleva a su captura', async () => {
  const s = await login('dentista-a', {ruta: '/?modulo=cuenta', esperar: false});
  await s.page.getByRole('heading', {name: 'Mi cuenta'}).waitFor({timeout: 30000});
  await s.page.waitForTimeout(800);
  assert.equal(new URL(s.page.url()).pathname, '/', 'se queda en Mi cuenta: no se desvía a /ordenes');
  // El rótulo de la cuenta va en el menú «Cuenta» de la barra de arriba (sin panel lateral desde el rediseño de Órdenes).
  await s.page.getByRole('button', {name: 'Cuenta'}).click();
  assert.equal(await s.page.getByRole('menu').getByText('Dentista', {exact: true}).first().isVisible(), true, 'rotulado como dentista');
  await s.page.keyboard.press('Escape');
  assert.deepEqual(s.prohibidas.filter(p => p === '/api/v1/avisos'), []);
  await s.page.getByRole('button', {name: 'Volver'}).click();
  await s.page.waitForURL(u => new URL(u).pathname === '/ordenes', {timeout: 30000});
  assert.deepEqual(s.errores, []);
  await s.context.close();
});

test('H-47 · negativo: una cuenta sin permisos ni contexto de captura se queda en «Mi cuenta», sin avisos ni rótulo del laboratorio', async () => {
  const s = await login('sin-vinculo', {esperar: false});
  const avisos = [];
  s.page.on('request', r => {if (new URL(r.url()).pathname === '/api/v1/avisos') avisos.push(r.url());});
  await s.page.getByRole('heading', {name: 'Mi cuenta'}).waitFor({timeout: 30000});
  await s.page.waitForTimeout(800);
  assert.equal(new URL(s.page.url()).pathname, '/', 'no se desvía a /ordenes sin contexto de captura');
  await s.page.getByRole('button', {name: 'Cuenta'}).click();
  assert.equal(await s.page.getByRole('menu').getByText('Sin permisos del laboratorio').first().isVisible(), true);
  assert.equal(await s.page.getByText('Usuario del laboratorio').count(), 0);
  await s.page.keyboard.press('Escape');
  assert.equal(await s.page.getByRole('button', {name: 'Notificaciones'}).count(), 0);
  assert.deepEqual([...avisos, ...s.prohibidas.filter(p => p === '/api/v1/avisos')], []);
  assert.deepEqual(s.errores, []);
  await s.context.close();
});

// ── H-49 ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────

// Un laboratorio sin capacidad, plazos ni inicio de semana, simulado sobre la respuesta real del resumen de Producción, que
// trae la estructura desde 067d408 (la base no cambia).
async function sinAjustes(page) {
  await page.route(u => new URL(u).pathname === '/api/v1/produccion/resumen', async (route) => {
    const r = await route.fetch();
    const body = await r.json();
    const settings = body.estructura.settings;
    settings['produccion.capacidad'] = null;
    settings['produccion.plazos'] = null;
    settings['laboratorio.operacion'] = {moneda: 'MXN'};
    await route.fulfill({response: r, json: body});
  });
  await page.reload();
  await page.waitForSelector('[data-testid="aviso-configuracion"]', {timeout: 30000});
}

test('H-49 · positivo: quien configura Producción ve los nombres de Configuración y el enlace a su categoría', async () => {
  // El aviso solo va en Producción: compacto en la barra ejecutiva (SPEC-PRODUCCION RP-10), con los nombres en «Configurar».
  const s = await login('coordinador', {ruta: '/?modulo=produccion&pestana=tablero'});
  await sinAjustes(s.page);
  const aviso = s.page.getByTestId('aviso-configuracion');
  assert.match(await aviso.innerText(), /Faltan \d+ ajustes? para calcular los «—»/);
  await aviso.getByTestId('aviso-configuracion-abrir').click();
  const texto = await s.page.getByRole('dialog').innerText();
  assert.match(texto, /Capacidad y estándares por estación, Plazos sugeridos de compromiso/);
  assert.doesNotMatch(texto, /produccion\.|laboratorio\.operacion/, 'sin claves técnicas');
  assert.match(texto, /Otros ajustes los configura la administración/, 'el inicio de semana lo guarda Administración');
  await s.page.getByTestId('aviso-configuracion-ir-estaciones').click();
  await s.page.getByRole('heading', {name: 'Estaciones y rutas'}).waitFor({timeout: 20000});
  assert.equal(consulta(s.page).modulo, 'configuracion');
  assert.deepEqual(s.errores, []);
  await s.context.close();
});

test('H-49 · negativo: quien no puede configurar ve la línea corta, sin nombres técnicos ni enlace', async () => {
  const s = await login('tecnico', {ruta: '/?modulo=produccion&pestana=tablero'});
  await sinAjustes(s.page);
  const texto = await s.page.getByTestId('aviso-configuracion').innerText();
  // Compacto en la barra ejecutiva («Pídalos a la administración.») o en franja si la sesión no ve los indicadores.
  assert.match(texto, /Faltan (\d+ )?ajustes/, 'dice que faltan ajustes');
  assert.match(texto, /pídalos a la administración/i);
  assert.equal(await s.page.getByTestId('aviso-configuracion-abrir').count(), 0, 'sin «Configurar»');
  assert.doesNotMatch(texto, /produccion\.|Capacidad y estándares/);
  assert.equal(await s.page.locator('[data-testid^="aviso-configuracion-ir-"]').count(), 0);
  await s.context.close();
});

// ── H-108 ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────

test('H-108 · «Saltar al contenido» es lo primero con Tab y lleva el foco a la región principal; el módulo activo se anuncia', async () => {
  const s = await login('coordinador');
  await ordenesListas(s.page);
  assert.equal(await s.page.locator('main').count(), 1, 'una sola región principal');
  assert.equal(await s.page.locator('main#contenido h1').innerText(), 'Órdenes de trabajo');
  assert.equal(await modulos(s.page).locator('[aria-current="page"]').count(), 1);
  await s.page.evaluate(() => { document.activeElement?.blur(); window.scrollTo(0, 0); });
  await s.page.keyboard.press('Tab');
  const enfocado = await s.page.evaluate(() => ({texto: document.activeElement?.textContent?.trim(), visible: document.activeElement?.getBoundingClientRect().width > 1}));
  assert.deepEqual(enfocado, {texto: 'Saltar al contenido', visible: true}, 'visible al recibir el foco');
  await s.page.keyboard.press('Enter');
  assert.equal(await s.page.evaluate(() => document.activeElement?.id), 'contenido');
  assert.equal(new URL(s.page.url()).hash, '', 'sin ancla en la dirección');
  await irModulo(s.page, 'Inventarios');
  await s.page.getByTestId('barra-pestanas-inventarios').waitFor();
  assert.equal(await modulos(s.page).locator('[aria-current="page"]').innerText().then(t => t.trim()), 'Inventarios');
  assert.deepEqual(s.errores, []);
  await s.context.close();
});

// ── H-113 ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────

test('H-113 · Órdenes: sin órdenes, el recuadro de datos del laboratorio; con filtros sin resultado, «Limpiar filtros»', async () => {
  const s = await login('coordinador');
  await ordenesListas(s.page);
  // Filtros sin coincidencias (con órdenes de la semilla).
  await s.page.getByPlaceholder(BUSCAR_ORDENES).fill('zzz-sin-coincidencias · SINTÉTICO');
  await s.page.getByTestId('ordenes-vacio-filtros').waitFor();
  assert.equal(await s.page.getByTestId('aviso-datos-ordenes').count(), 0);
  // Restos de la etapa 6: lista vacía pero el laboratorio sí tiene órdenes (todas cerradas antes de los 60 días; el servidor lo
  // dice con hay_ordenes, que con la semilla es true): no se dice «Todavía no hay órdenes».
  await s.page.route('**/api/v1/tablero/ordenes?*', async (route) => {
    const r = await route.fetch();
    const body = await r.json();
    assert.equal(body.hay_ordenes, true, 'la semilla tiene órdenes');
    await route.fulfill({response: r, json: {...body, items: [], total: 0, counts: {all: 0, historial: 0}}});
  });
  await s.page.reload();
  await s.page.getByTestId('ordenes-vacio-sin-recientes').waitFor({timeout: 30000});
  const reciente = await s.page.getByTestId('ordenes-vacio-sin-recientes').innerText();
  assert.match(reciente, /60 días/);
  assert.doesNotMatch(reciente, /Todavía no hay órdenes|Ninguna orden coincide/);
  await s.page.unrouteAll({behavior: 'wait'});
  // Laboratorio sin órdenes (respuesta simulada: lista vacía y hay_ordenes falso).
  await s.page.route('**/api/v1/tablero/ordenes?*', async (route) => {
    const r = await route.fetch();
    const body = await r.json();
    await route.fulfill({response: r, json: {...body, items: [], total: 0, counts: {all: 0, historial: 0}, hay_ordenes: false}});
  });
  // El tablero toma `hay_ordenes` de su resumen; en un laboratorio sin órdenes el servidor también lo da falso ahí.
  await s.page.route(u => new URL(u).pathname === '/api/v1/tablero/ordenes/resumen', async (route) => {
    const r = await route.fetch();
    await route.fulfill({response: r, json: {...(await r.json()), hay_ordenes: false}});
  });
  await s.page.reload();
  await s.page.getByTestId('ordenes-vacio-sin-ordenes').waitFor({timeout: 30000});
  const texto = await s.page.getByTestId('ordenes-vacio-sin-ordenes').innerText();
  assert.match(texto, /Todavía no hay órdenes/);
  assert.match(texto, /No vienen precargados/);
  assert.doesNotMatch(texto, /Ninguna orden coincide|Limpiar filtros/);
  assert.equal(await s.page.getByTestId('ordenes-vacio-configuracion').count(), 1, 'Coordinación ve Configuración: se ofrece ir');
  assert.deepEqual(s.errores, []);
  await s.context.close();
});

// ── H-44 ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────

const medirBarra = (page, selector) => page.evaluate((sel) => {
  const el = document.querySelector(sel);
  return {desborda: el.scrollWidth > el.clientWidth + 1, x: Math.round(el.scrollLeft)};
}, selector);

test('H-44 · 1366×768: la barra de Inventarios cabe sin desplazarse y la vista activa se ve', async () => {
  // La barra nueva (Existencias · Recepción · Consumo · Compras · Conteos · Más) ya no usa BarraDesplazable: se comprueba que cabe
  // sin flechas y que la vista activa (aria-current) está a la vista. Las flechas y la rueda siguen cubiertas en la prueba de abajo.
  const s = await login('almacen', {viewport: LAPTOP, ruta: '/?modulo=inventarios&pestana=consumo'});
  const barra = barraInventarios(s.page);
  await barra.waitFor({timeout: 30000});
  await esperarVistaInventarios(s.page, 'consumo', 20000);
  await s.page.waitForTimeout(500);
  const {desborda} = await barra.evaluate((el) => ({desborda: el.scrollWidth > el.clientWidth + 1}));
  assert.equal(desborda, false, 'la barra de Inventarios cabe a 1366×768');
  assert.equal(await barra.locator('[data-barra-flecha]').count(), 0, 'sin flechas: no hay nada fuera de vista');
  const vista = await s.page.evaluate(() => {
    const b = document.querySelector('[data-testid="barra-pestanas-inventarios"]').getBoundingClientRect();
    const t = document.querySelector('[data-testid="barra-pestanas-inventarios"] [aria-current="page"]').getBoundingClientRect();
    return t.left >= b.left - 1 && t.right <= b.right + 1;
  });
  assert.equal(vista, true, 'la vista activa queda a la vista');
  assert.deepEqual(s.errores, []);
  await s.context.close();
});

test('H-44 · 1366×768: la barra de Inteligencia cabe, «Más» se ve y la vista activa queda a la vista', async () => {
  // La barra nueva (Hoy · Producción · Calidad · Ventas y clientes · Metas y estrategias · Más) ya no usa BarraDesplazable: se
  // comprueba que cabe sin flechas, que «Más» está visible y que la vista activa (aria-current) está a la vista.
  const s = await login('admin-lab', {viewport: LAPTOP});
  await irModulo(s.page, 'Inteligencia de Negocios');
  const barra = barraInteligencia(s.page);
  await barra.waitFor({timeout: 30000});
  await esperarVistaInteligencia(s.page, 'hoy', undefined, 20000);
  await s.page.waitForTimeout(500);
  const {desborda} = await barra.evaluate((el) => ({desborda: el.scrollWidth > el.clientWidth + 1}));
  assert.equal(desborda, false, 'la barra de Inteligencia cabe a 1366×768');
  assert.equal(await barra.locator('[data-barra-flecha]').count(), 0, 'sin flechas: no hay nada fuera de vista');
  assert.equal(await s.page.getByTestId('inteligencia-mas').isVisible(), true, '«Más» queda visible');
  const vista = await s.page.evaluate(() => {
    const b = document.querySelector('[data-testid="barra-pestanas-inteligencia"]').getBoundingClientRect();
    const t = document.querySelector('[data-testid="barra-pestanas-inteligencia"] [aria-current="page"]').getBoundingClientRect();
    const m = document.querySelector('[data-testid="inteligencia-mas"]').getBoundingClientRect();
    return t.left >= b.left - 1 && t.right <= b.right + 1 && m.right <= b.right + 1;
  });
  assert.equal(vista, true, 'la vista activa y «Más» quedan dentro de la barra');
  assert.deepEqual(s.errores, []);
  await s.context.close();
});

test('H-44 · 1366×768: Dentistas muestra la flecha siempre que su barra no cabe', async () => {
  const s = await login('admin-lab', {viewport: LAPTOP});
  await irModulo(s.page, 'Dentistas');
  const envoltura = s.page.getByTestId('barra-pestanas-dentistas');
  await envoltura.waitFor({timeout: 30000});
  await s.page.waitForTimeout(700);
  const {desborda} = await envoltura.evaluate((el) => { const b = el.firstElementChild; return {desborda: b.scrollWidth > b.clientWidth + 1}; });
  const flechas = await envoltura.locator('[data-barra-flecha]').count();
  assert.equal(flechas > 0, desborda, `Dentistas: flecha solo si no cabe (desborda=${desborda})`);
  assert.deepEqual(s.errores, []);
  await s.context.close();
});

// ── AUD-101 ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────

const barraEj = page => page.getByTestId('barra-ejecutiva');

test('AUD-101 y D-P14 · 1366×768: la barra ejecutiva va completa solo en Producción, sin botón Desplegar / Compactar', async () => {
  // SPEC-PRODUCCION D-P14: se retiró el botón y la preferencia guardada. Desde el rediseño de Órdenes (6d9eb77) la barra
  // ejecutiva va solo en Producción (RP-10); los demás módulos no la muestran.
  const s = await login('coordinador', {viewport: LAPTOP});
  await ordenesListas(s.page);
  await s.page.waitForTimeout(500);
  assert.equal(await barraEj(s.page).count(), 0, 'Órdenes: sin barra ejecutiva');
  await irModulo(s.page, 'Producción');
  await s.page.waitForSelector('section[aria-label^="Estación"]', {timeout: 30000});
  await barraEj(s.page).waitFor({timeout: 30000});
  assert.equal(await barraEj(s.page).getAttribute('data-modo'), 'completa');
  assert.equal(await s.page.getByTestId('barra-ejecutiva-alternar').count(), 0, 'sin botón Desplegar / Compactar');
  // Indicadores fuera de vista: flecha si y solo si no caben.
  const desp = s.page.getByTestId('barra-ejecutiva-desplazable');
  const {desborda} = await desp.evaluate((el) => { const b = el.firstElementChild; return {desborda: b.scrollWidth > b.clientWidth + 1}; });
  assert.equal((await desp.locator('[data-barra-flecha]').count()) > 0, desborda, `flecha solo si no caben (desborda=${desborda})`);


  for (const [modulo, listo] of [['Inventarios', (p) => p.getByTestId('barra-pestanas-inventarios').waitFor()],
    ['Equipos', (p) => p.getByRole('heading', {name: 'Equipos'}).waitFor()]]) {
    await irModulo(s.page, modulo);
    await listo(s.page);
    assert.equal(await barraEj(s.page).count(), 0, `${modulo}: sin barra ejecutiva`);
    assert.equal(await s.page.getByTestId('barra-ejecutiva-alternar').count(), 0, `${modulo}: sin botón`);
  }
  assert.deepEqual(s.errores, []);
  await s.context.close();
});

test('AUD-101 · pantalla angosta: con indicadores fuera de vista hay flecha y degradado, y la flecha los trae', async () => {
  const s = await login('coordinador', {viewport: {width: 1024, height: 768}, ruta: '/?modulo=produccion&pestana=tablero'});
  const desp = s.page.getByTestId('barra-ejecutiva-desplazable');
  await desp.waitFor({timeout: 30000});
  await s.page.waitForTimeout(600);
  const derecha = desp.locator('[data-barra-flecha="derecha"]');
  await derecha.waitFor({timeout: 10000});
  assert.match(await derecha.getAttribute('class'), /bg-gradient-to-l/, 'degradado en el borde');
  await derecha.locator('button').click();
  await desp.locator('[data-barra-flecha="izquierda"]').waitFor({timeout: 5000});
  assert.ok(await desp.evaluate((el) => el.firstElementChild.scrollLeft) > 0);
  assert.deepEqual(s.errores, []);
  await s.context.close();
});
