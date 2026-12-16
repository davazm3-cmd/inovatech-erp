// Decisiones del 2026-10-08 (AUD-123, AUD-125), contraste (H-109) y restos de la etapa 6 de la auditoría del 2026-10-06, en el
// navegador (perfil erp) con inicio de sesión real en Keycloak y usuarios sintéticos:
//  · AUD-125: a 1366×768 la tabla de Órdenes muestra Folio, Trabajo, Clínica, Estado, Fecha compromiso, Ingreso y (con economía)
//    Cobranza; «Columnas» muestra las demás y la elección se recuerda; sin economía no hay columnas de dinero; a 1500 px, todas.
//  · AUD-123: un rechazo del servidor se lee sin el código técnico (el código sigue en la respuesta).
//  · H-109: el texto gris de Órdenes, Inventarios y Finanzas llega a 4.5:1 y no hay letra de menos de 10 px.
//  · H-111: Configuración › Estaciones (antes Almacenes, que se quitó con la bodega única del 2026-12-15): un 409 conserva lo
//    escrito, adopta la versión vigente y dice qué cambió; al volver a guardar quedan los dos cambios.
//  · H-45: Producción restaura desde la dirección también Inspección, No conformidades, Historial y Detalle de orden.
//  · H-113: el Tablero de Flujo vacío dice por qué (filtros, sin órdenes, sin unidades).
//  · H-114: en el teléfono la barra ejecutiva no ocupa Inventarios; Mensajero y Despacho caben sin cortes.
//  · Firefox: si entre apretar y soltar la pestaña bajo el puntero cambia, vale la que se apretó (BarraDesplazable).
// Con NAVEGADOR=firefox corre en Firefox (el navegador de David).
// MODIFICA datos (un almacén sintético): solo contra una base de PRUEBA, con el arnés aislado:
//   env ERP_COMPOSE_PROJECT=inovatech-erp-dev ERP_DB_PORT=55442 ERP_OIDC_PORT=58092 node dev/erp/entorno-prueba.mjs --caso <c> \
//     --web 3026 --api 3126 -- node --test --test-concurrency=1 tests/erp-uxresto-etapa6.e2e.mjs
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {chromium, firefox} from 'playwright';

import {BUSCAR_ORDENES, BUSCAR_TABLERO} from './_produccion.mjs';
import {darPagosYCostos, quitarPagosYCostos} from './_pagos-costos.mjs';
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
const FOTOS = env.FOTOS || null;
const LAPTOP = {width: 1366, height: 768};
const TELEFONO = {width: 390, height: 844};
const db = new pg.Pool({host: '127.0.0.1', port: Number(env.ERP_DB_PORT || 55441), database: DB, user: 'innovatech_owner', password: 'innovatech_local_owner', max: 2});
const q = async (sql, params = []) => (await db.query(sql, params)).rows;
const tag = randomUUID().slice(0, 6).toLowerCase();
let browser;
// Recepción ya no trae «Pagos y costos» de fábrica (David, 2026-12-08): esta prueba se lo da como lo haría el administrador.
before(async () => {await darPagosYCostos(db); browser = await MOTOR.launch();});
after(async () => {await quitarPagosYCostos(db); await browser?.close(); await db.end();});

async function login(usuario, {viewport = {width: 1500, height: 950}, ruta = '/', telefono = false} = {}) {
  const context = await browser.newContext({viewport, locale: 'es-MX', ...(telefono && MOTOR === chromium ? {isMobile: true, hasTouch: true} : {})});
  const page = await context.newPage();
  const errores = [];
  page.on('pageerror', e => errores.push(String(e)));
  await page.goto(`${BASE}${ruta}`);
  await page.waitForURL(u => new URL(u).port === OIDC_PORT);
  await page.fill('#username', usuario);
  await page.fill('#password', PASSWORD);
  await page.click('#kc-login');
  await page.waitForURL(u => u.toString().startsWith(BASE));
  await page.waitForSelector('[data-testid="aviso-entorno"]', {timeout: 30000});
  return {context, page, errores};
}
const foto = async (page, nombre) => { if (FOTOS) await page.screenshot({path: `${FOTOS}/${env.NAVEGADOR || 'chromium'}-${nombre}.png`}); };
const lectura = (page, path) => page.evaluate(async (p) => { const r = await fetch(`/api/v1${p}`); return {status: r.status, body: await r.json().catch(() => null)}; }, path);
const comando = (page, path, body) => page.evaluate(async ({path, body}) => {
  const s = await (await fetch('/api/v1/session')).json();
  const r = await fetch(`/api/v1${path}`, {method: 'POST', headers: {'Content-Type': 'application/json', 'X-CSRF-Token': s.csrf_token,
    'Idempotency-Key': crypto.randomUUID()}, body: JSON.stringify(body)});
  return {status: r.status, body: await r.json().catch(() => null)};
}, {path, body});
async function esperar(fn, mensaje, intentos = 80) {
  for (let i = 0; i < intentos; i++) { if (await fn()) return; await new Promise(r => setTimeout(r, 250)); }
  throw new Error(`No se cumplió: ${mensaje}`);
}
const ordenesListas = page => page.getByPlaceholder(BUSCAR_ORDENES).first().waitFor({timeout: 30000});
const encabezado = (page, id) => page.locator(`th[data-columna="${id}"]`);

// ── AUD-125 ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────

test('AUD-125 · 1366×768: columnas fijas, «Columnas» muestra las demás y la elección se recuerda; a 1500 px, todas', async () => {
  const s = await login('admin-lab', {viewport: LAPTOP});
  await ordenesListas(s.page);
  await encabezado(s.page, 'folio').waitFor();
  for (const id of ['folio', 'trabajo', 'clinica', 'estado', 'compromiso', 'ingreso', 'cobranza']) {
    assert.equal(await encabezado(s.page, id).isVisible(), true, `${id}: siempre visible debajo de 1440 px`);
  }
  for (const id of ['paciente', 'up', 'dentista', 'tipo', 'materiales', 'monto', 'saldo']) {
    assert.equal(await encabezado(s.page, id).isVisible(), false, `${id}: oculta hasta elegirla`);
  }
  // Sin desplazamiento horizontal de la tabla a 1366 px: Ingreso queda a la vista.
  const desborda = await s.page.locator('th[data-columna="ingreso"]').evaluate((th) => th.getBoundingClientRect().right > window.innerWidth);
  assert.equal(desborda, false, 'Ingreso dentro de la pantalla');
  await foto(s.page, 'aud125-1366');
  const boton = s.page.getByTestId('ordenes-columnas');
  assert.equal(await boton.isVisible(), true);
  await boton.click();
  await s.page.getByTestId('ordenes-columna-paciente').click();
  await s.page.getByTestId('ordenes-columna-monto').click();
  await s.page.keyboard.press('Escape');
  await esperar(() => encabezado(s.page, 'paciente').isVisible(), 'Paciente aparece al elegirla');
  assert.equal(await encabezado(s.page, 'monto').isVisible(), true);
  assert.match(await boton.innerText(), /\+2/);
  await s.page.reload();
  await ordenesListas(s.page);
  await encabezado(s.page, 'folio').waitFor();
  await esperar(() => encabezado(s.page, 'paciente').isVisible(), 'la elección se recuerda al recargar');
  assert.equal(await encabezado(s.page, 'dentista').isVisible(), false, 'las no elegidas siguen ocultas');
  // A 1500 px: todas como antes y sin botón.
  await s.page.setViewportSize({width: 1500, height: 900});
  for (const id of ['paciente', 'up', 'dentista', 'tipo', 'materiales', 'monto', 'saldo']) {
    await esperar(() => encabezado(s.page, id).isVisible(), `${id}: visible a 1500 px`);
  }
  assert.equal(await boton.isVisible(), false, '«Columnas» no se ofrece a 1440 px o más');
  assert.deepEqual(s.errores, []);
  await s.context.close();
});

test('AUD-125 · negativo (DEC-5): sin economía no hay Cobranza, Monto ni Saldo, tampoco en «Columnas»', async () => {
  const s = await login('coordinador', {viewport: LAPTOP});
  await ordenesListas(s.page);
  // Una elección de dinero recordada (p. ej. de cuando tenía el permiso) no aparece ni suma en el botón.
  await s.page.evaluate(async () => {
    const {user_id: id} = await (await fetch('/api/v1/session')).json();
    localStorage.setItem(`inovvatech.ordenes.columnas.${id}`, JSON.stringify(['monto', 'saldo']));
  });
  await s.page.reload();
  await ordenesListas(s.page);
  await encabezado(s.page, 'folio').waitFor();
  for (const id of ['cobranza', 'monto', 'saldo']) assert.equal(await encabezado(s.page, id).count(), 0, `${id}: no existe sin economía`);
  assert.doesNotMatch(await s.page.getByTestId('ordenes-columnas').innerText(), /\+\d/, 'las de dinero recordadas no cuentan');
  await s.page.getByTestId('ordenes-columnas').click();
  assert.equal(await s.page.getByTestId('ordenes-columna-paciente').count(), 1);
  assert.equal(await s.page.getByTestId('ordenes-columna-monto').count(), 0);
  assert.equal(await s.page.getByTestId('ordenes-columna-saldo').count(), 0);
  await s.page.keyboard.press('Escape');
  assert.deepEqual(s.errores, []);
  await s.context.close();
});

// ── H-109 ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────

// Texto visible con su contraste contra el fondo que se ve detrás (los fondos translúcidos se componen) y la letra más pequeña.
const medirTexto = (page) => page.evaluate(() => {
  const rgb = (c) => { const v = (c.match(/[\d.]+/g) || []).map(Number); return v.length === 3 ? [...v, 1] : v; };
  const sobre = ([r, g, b, a], base) => [r * a + base[0] * (1 - a), g * a + base[1] * (1 - a), b * a + base[2] * (1 - a)];
  const lum = ([r, g, b]) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  const fondo = (el) => {
    const cadena = [];
    for (let n = el; n; n = n.parentElement) cadena.unshift(rgb(getComputedStyle(n).backgroundColor));
    return cadena.reduce((base, c) => (c.length === 4 && c[3] > 0 ? sobre(c, base) : base), [255, 255, 255]);
  };
  // El color primario de la marca lo elige el laboratorio (Configuración › Identidad visual avisa si no llega a 4.5:1 como fondo
  // de botón o como enlace): el texto en ese color o sobre él no se mide aquí.
  const marca = document.getElementById('marca-laboratorio') ? (() => {
    const d = document.createElement('div'); d.style.background = 'hsl(var(--primary))'; document.body.appendChild(d);
    const c = rgb(getComputedStyle(d).backgroundColor).slice(0, 3).map(Math.round).join(','); d.remove(); return c;
  })() : null;
  const bajos = [], chicos = [];
  for (const el of document.querySelectorAll('main *')) {
    if (![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) continue;
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height || r.bottom < 0 || r.top > innerHeight) continue;
    const cs = getComputedStyle(el);
    if (cs.visibility === 'hidden' || Number(cs.opacity) < 1 || el.closest('[aria-hidden="true"],:disabled,[data-disabled],.opacity-60,.opacity-50,.opacity-40')) continue;
    const f = fondo(el);
    const c = rgb(cs.color);
    const texto = sobre(c, f);
    if (marca && (f.map(Math.round).join(',') === marca || c.slice(0, 3).join(',') === marca)) continue;
    const [a, b] = [lum(texto), lum(f)].sort((x, y) => y - x);
    const ratio = (a + 0.05) / (b + 0.05);
    if (ratio < 4.5) bajos.push(`${el.tagName} «${el.textContent.trim().slice(0, 30)}» ${ratio.toFixed(2)}`);
    if (parseFloat(cs.fontSize) < 10) chicos.push(`${el.tagName} «${el.textContent.trim().slice(0, 30)}» ${cs.fontSize}`);
  }
  return {bajos, chicos};
});

test('H-109 · Órdenes, Inventarios y Finanzas: texto con 4.5:1 o más y sin letra de menos de 10 px', async () => {
  const s = await login('admin-lab', {viewport: LAPTOP});
  await ordenesListas(s.page);
  await encabezado(s.page, 'folio').waitFor();
  const pantallas = [['ordenes', null], ['inventarios', '?modulo=inventarios&pestana=existencias'], ['finanzas', '?modulo=finanzas&pestana=cxc']];
  for (const [nombre, ruta] of pantallas) {
    if (ruta) { await s.page.goto(`${BASE}/${ruta}`); await s.page.waitForSelector('[data-testid="aviso-entorno"]', {timeout: 30000}); }
    await s.page.waitForTimeout(2500);
    await foto(s.page, `h109-${nombre}`);
    const {bajos, chicos} = await medirTexto(s.page);
    assert.deepEqual(chicos, [], `${nombre}: letra de menos de 10 px`);
    assert.deepEqual(bajos, [], `${nombre}: contraste menor a 4.5:1`);
  }
  assert.deepEqual(s.errores, []);
  await s.context.close();
});

// ── AUD-123, H-51 y H-111 en Configuración ──────────────────────────────────────────────────────────────────────────────────

// Bodega única (David, 2026-12-15): la pantalla Almacenes se quitó; H-111 se comprueba en Estaciones, que usa el mismo aviso.
test('H-111 · Estaciones: un 409 conserva lo escrito, adopta la versión vigente y al volver a guardar quedan los dos cambios', async () => {
  const s = await login('admin-lab');
  const otra = await login('admin-lab');
  try {
    const est = (await lectura(s.page, '/produccion/estaciones')).body.stations.find((x) => x.active && x.kind === 'operativa');
    assert.ok(est, 'la semilla tiene estaciones operativas activas');
    await s.page.goto(`${BASE}/?modulo=configuracion&pestana=estaciones`);
    await s.page.getByRole('button', {name: `Acciones de ${est.label}`}).click();
    await s.page.getByRole('menuitem', {name: 'Editar…'}).click();
    const dialogo = s.page.getByRole('dialog', {name: `Editar estación ${est.code}`});
    await dialogo.waitFor();
    const nombre = `${est.label.replace(/ · ed\..*$/, '')} · ed. ${tag}`.slice(0, 80);
    await dialogo.getByLabel('Nombre').fill(nombre);
    // Negativo: sin conflicto no hay aviso.
    assert.equal(await dialogo.getByTestId('conflicto-version-vigente').count(), 0);
    // Otra persona cambia la descripción de la misma estación (comando real).
    const descripcion = `Descripción de la otra persona ${tag} · SINTÉTICO`;
    const r = await comando(otra.page, `/produccion/estaciones/${est.id}`, {expected_revision: est.revision, description: descripcion});
    assert.equal(r.status, 200, JSON.stringify(r.body));
    await dialogo.getByRole('button', {name: 'Guardar estación'}).click();
    const aviso = dialogo.getByTestId('conflicto-version-vigente');
    await aviso.waitFor({timeout: 15000});
    assert.match(await aviso.innerText(), /Descripción → «Descripción de la otra persona/);
    assert.doesNotMatch(await aviso.innerText(), /Cierra y vuelve a abrir|REVISION_CAMBIO/);
    assert.equal(await dialogo.getByLabel('Nombre').inputValue(), nombre, 'lo escrito se conserva');
    assert.equal(await dialogo.getByLabel('Descripción (opcional)').inputValue(), descripcion, 'el campo no tocado toma el valor vigente');
    await dialogo.getByRole('button', {name: 'Guardar estación'}).click();
    await dialogo.waitFor({state: 'detached', timeout: 15000});
    const [fila] = await q('SELECT label AS name, description FROM stations WHERE id=$1', [est.id]);
    assert.deepEqual(fila, {name: nombre, description: descripcion}, 'quedan los dos cambios');
    assert.deepEqual(s.errores, []);
    // Deja la estación como estaba para las demás pruebas.
    const [{revision}] = await q('SELECT revision::text FROM stations WHERE id=$1', [est.id]);
    assert.equal((await comando(otra.page, `/produccion/estaciones/${est.id}`, {expected_revision: revision, label: est.label, description: est.description ?? null})).status, 200);
  } finally { await s.context.close(); await otra.context.close(); }
});

// ── H-45 y H-113 en Producción ──────────────────────────────────────────────────────────────────────────────────────────────

// Vista abierta según la barra de Producción (SPEC-PRODUCCION RP-01 y RP-02): Inspección y No conformidades viven en Calidad (su
// pestaña interna seleccionada); Historial, en «Más» (la barra muestra su nombre); las principales, por su data-tab.
const vistaAbierta = (page) => page.evaluate(() => {
  const sub = document.querySelector('[role="tablist"][aria-label="Calidad"] [aria-selected="true"]');
  if (sub) return sub.getAttribute('data-subtab');
  const act = document.querySelector('nav[aria-label="Vistas de Producción"] [aria-current="page"]');
  return act?.getAttribute('data-tab') ?? (act?.textContent.trim() === 'Historial' ? 'historial' : null);
});

test('H-45 · Producción restaura desde la dirección Inspección, No conformidades e Historial', async () => {
  // «Detalle de orden» dejó de ser pestaña de Producción (SPEC-PRODUCCION D-P2): la orden se abre desde el detalle de la unidad.
  const s = await login('coordinador');
  for (const pestana of ['no-conformidades', 'inspeccion', 'historial']) {
    await s.page.goto(`${BASE}/?modulo=produccion&pestana=${pestana}`);
    await s.page.waitForSelector('[data-testid="aviso-entorno"]', {timeout: 30000});
    await esperar(async () => (await vistaAbierta(s.page)) === pestana,
      `${pestana}: se abre la pestaña de la dirección`);
    assert.equal(new URL(s.page.url()).searchParams.get('pestana'), pestana, 'la dirección se conserva');
  }
  // Negativo: una clave que no es pestaña cae en el tablero.
  await s.page.goto(`${BASE}/?modulo=produccion&pestana=nc`);
  await s.page.waitForSelector('[data-testid="aviso-entorno"]', {timeout: 30000});
  await esperar(async () => (await vistaAbierta(s.page)) === 'tablero', 'tablero');
  // «orden» ya no es pestaña: también cae en el tablero.
  await s.page.goto(`${BASE}/?modulo=produccion&pestana=orden`);
  await s.page.waitForSelector('[data-testid="aviso-entorno"]', {timeout: 30000});
  await esperar(async () => (await vistaAbierta(s.page)) === 'tablero', 'orden → tablero');
  assert.deepEqual(s.errores, []);
  await s.context.close();
});

test('H-113 · Tablero de Flujo vacío: filtros sin resultado, laboratorio sin órdenes o sin unidades', async () => {
  // Servidor real: hay_ordenes también con la lista vacía. «Por decidir» (solo con economía) suele venir vacío con la semilla: ahí
  // responde la consulta EXISTS y debe decir que el laboratorio sí tiene órdenes.
  const adm = await login('admin-lab');
  const [{n}] = await q('SELECT count(*)::int AS n FROM orders');
  assert.ok(n > 0, 'la semilla tiene órdenes');
  const pd = await lectura(adm.page, '/tablero/ordenes?cobranza=por-decidir');
  assert.equal(pd.status, 200);
  assert.equal(pd.body.hay_ordenes, true, `hay_ordenes con ${pd.body.items.length} órdenes por decidir`);
  const normal = await lectura(adm.page, '/tablero/ordenes');
  assert.equal(normal.body.hay_ordenes, true);
  await adm.context.close();
  const s = await login('coordinador', {ruta: '/?modulo=produccion&pestana=tablero'});
  const buscar = s.page.getByPlaceholder(BUSCAR_TABLERO).first();
  await buscar.waitFor({timeout: 30000});
  await buscar.fill(`zzz-${tag}-sin-coincidencias`);
  const filtros = s.page.getByTestId('tablero-vacio-sin-coincidencias');
  await filtros.waitFor();
  await filtros.getByRole('button', {name: 'Limpiar filtros'}).click();
  await esperar(async () => (await s.page.getByTestId('tablero-vacio-sin-coincidencias').count()) === 0, 'al limpiar vuelve el tablero');
  assert.equal(await buscar.inputValue(), '');
  // Respuestas simuladas: sin unidades y con órdenes, y sin ninguna orden.
  for (const [hay, testid, texto] of [[true, 'tablero-vacio-sin-unidades', /Ninguna orden está aprobada e incorporada/], [false, 'tablero-vacio-sin-ordenes', /Todavía no hay órdenes/]]) {
    await s.page.unrouteAll({behavior: 'wait'});
    // El tablero pagina desde un corte (067d408): su página llega vacía.
    await s.page.route('**/api/v1/produccion/tablero?*', async (route) => {
      const r = await route.fetch();
      await route.fulfill({response: r, json: {...(await r.json()), items: [], total: 0, next_cursor: null}});
    });
    // La pantalla toma hay_ordenes del resumen de Órdenes (foto compartida, 05a2d22).
    await s.page.route('**/api/v1/tablero/ordenes/resumen*', async (route) => {
      const r = await route.fetch();
      await route.fulfill({response: r, json: {...(await r.json()), hay_ordenes: hay}});
    });
    await s.page.reload();
    const vacio = s.page.getByTestId(testid);
    await vacio.waitFor({timeout: 30000});
    assert.match(await vacio.innerText(), texto);
  }
  assert.deepEqual(s.errores, []);
  await s.context.close();
});

// ── H-114 (teléfono) ────────────────────────────────────────────────────────────────────────────────────────────────────────

const desbordes = (page) => page.evaluate(() => {
  const fuera = [];
  for (const el of document.querySelectorAll('main button, main input, main [role="combobox"], main [data-testid^="solicitud-"], main [data-testid^="parada-"]')) {
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) continue;
    // Lo que vive en una barra desplazable (pestañas) no está cortado: se alcanza desplazándola.
    let enDesplazable = false;
    for (let n = el.parentElement; n && n !== document.body; n = n.parentElement) {
      const ox = getComputedStyle(n).overflowX;
      if ((ox === 'auto' || ox === 'scroll') && n.scrollWidth > n.clientWidth) { enDesplazable = true; break; }
    }
    if (enDesplazable) continue;
    if (r.right > innerWidth + 1 || r.left < -1) fuera.push(`${el.tagName} «${(el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 30)}» ${Math.round(r.left)}–${Math.round(r.right)}`);
  }
  return {fuera, pagina: document.scrollingElement.scrollWidth > innerWidth + 1};
});

test('H-114 · teléfono: sin barra ejecutiva en Inventarios (sí en Producción); Mensajero y Despacho caben', async () => {
  const s = await login('almacen', {viewport: TELEFONO, telefono: true, ruta: '/?modulo=inventarios'});
  await s.page.getByTestId('barra-pestanas-inventarios').waitFor({timeout: 30000}).catch(() => {});
  assert.equal(await s.page.getByTestId('barra-ejecutiva').isVisible(), false, 'Inventarios: la barra no ocupa la pantalla del teléfono');
  await foto(s.page, 'h114-inventarios-telefono');
  await s.page.goto(`${BASE}/?modulo=produccion`);
  await s.page.waitForSelector('[data-testid="aviso-entorno"]', {timeout: 30000});
  await s.page.getByTestId('barra-ejecutiva').waitFor({timeout: 30000});
  assert.equal(await s.page.getByTestId('barra-ejecutiva').isVisible(), true, 'Producción conserva su barra');
  await s.context.close();

  const l = await login('logistica', {viewport: TELEFONO, telefono: true, ruta: '/?modulo=logistica&pestana=mensajero'});
  await l.page.getByTestId('mensajero-selector').waitFor({timeout: 30000});
  await l.page.waitForTimeout(1000);
  await foto(l.page, 'h114-mensajero');
  let m = await desbordes(l.page);
  assert.deepEqual(m.fuera, [], 'Mensajero: nada cortado a los lados');
  assert.equal(m.pagina, false);
  const alto = await l.page.getByTestId('mensajero-selector').evaluate((el) => el.getBoundingClientRect().height);
  assert.ok(alto >= 36, `selector de mensajero de ${alto} px`);
  await l.page.goto(`${BASE}/?modulo=logistica&pestana=despacho`);
  await l.page.waitForSelector('[data-testid="aviso-entorno"]', {timeout: 30000});
  await l.page.getByTestId('nueva-ruta').waitFor({timeout: 30000});
  await l.page.waitForTimeout(1000);
  await foto(l.page, 'h114-despacho');
  m = await desbordes(l.page);
  assert.deepEqual(m.fuera, [], 'Despacho: tarjetas y «Nueva ruta» dentro de la pantalla');
  assert.equal(m.pagina, false);
  assert.ok((await l.page.getByTestId('nueva-ruta').evaluate((el) => el.getBoundingClientRect().height)) >= 36, '«Nueva ruta» de 36 px o más');
  assert.deepEqual(l.errores, []);
  await l.context.close();
});

// ── Firefox: clic en las pestañas mientras se reacomoda la barra ───────────────────────────────────────────────────────────

test('BarraDesplazable · si entre apretar y soltar cambia la pestaña bajo el puntero, vale la que se apretó', async () => {
  // «recepcion» (Pagos y costos sin Finanzas, DEC-5) ve Nómina productiva como única vista de Finanzas.
  const s = await login('recepcion', {viewport: LAPTOP, ruta: '/?modulo=finanzas'});
  await s.page.getByTestId('barra-pestanas-nomina').waitFor({timeout: 30000});
  // SPEC-DENTISTAS: la barra de Dentistas ya no es una BarraDesplazable (tres vistas y «Más»); el comportamiento se prueba en la otra
  // barra que la conserva, Finanzas › Nómina productiva (vistas «Cortes por empleado» e «Historial de pagos»).
  const pestana = nombre => s.page.locator('[aria-label="Vistas de Nómina productiva"] button').filter({hasText: nombre});
  await pestana('Historial de pagos').waitFor({timeout: 30000});
  const activa = async () => ((await s.page.locator('[aria-label="Vistas de Nómina productiva"] [data-activa="true"]').textContent()) ?? '').trim();
  // Positivo, con el ratón real: se aprieta «Historial de pagos» y, antes de soltar, la pestaña anterior se ensancha (como cuando llegan
  // los contadores) y la deja bajo el puntero. Chromium y Firefox mandan entonces el clic a la barra (ancestro común), no a una
  // pestaña: sin la corrección no se abría ninguna, o la de al lado.
  const caja = await pestana('Historial de pagos').boundingBox();
  await s.page.mouse.move(caja.x + caja.width / 2, caja.y + caja.height / 2);
  await s.page.mouse.down();
  await s.page.evaluate(() => {
    const a = [...document.querySelectorAll('[aria-label="Vistas de Nómina productiva"] button')].find(t => t.textContent.includes('Historial de pagos'));
    const previa = a.previousElementSibling;
    previa.dataset.anchoPrueba = '1';
    previa.style.minWidth = `${previa.getBoundingClientRect().width + a.getBoundingClientRect().width + 40}px`;
  });
  const bajoPuntero = await s.page.evaluate(({x, y}) => document.elementFromPoint(x, y)?.closest('button')?.textContent ?? '',
    {x: caja.x + caja.width / 2, y: caja.y + caja.height / 2});
  assert.ok(!bajoPuntero.includes('Historial de pagos'), 'al soltar, «Historial de pagos» ya no está bajo el puntero');
  await s.page.mouse.up();
  await esperar(async () => (await activa()).includes('Historial de pagos'), 'vale la pestaña que se apretó');
  await s.page.evaluate(() => { const p = document.querySelector('[data-ancho-prueba]'); p.style.minWidth = ''; delete p.dataset.anchoPrueba; });
  // Negativo: un clic normal en otra pestaña la abre.
  await pestana('Cortes por empleado').click();
  await esperar(async () => (await activa()).includes('Cortes por empleado'), 'un clic normal abre su pestaña');
  assert.deepEqual(s.errores, []);
  await s.context.close();
});

test('H-109 · Identidad visual avisa si el color de la marca no llega a 4.5:1 (sin impedir guardar)', async () => {
  const s = await login('admin-lab');
  const [marca] = await q("SELECT v.payload FROM settings_current c JOIN settings_versions v USING (laboratory_id,scope,revision) WHERE c.scope='identidad.marca'");
  assert.equal(marca?.payload?.color_primario, '#1a73e8', 'la semilla usa el azul de ejemplo');
  await s.page.goto(`${BASE}/?modulo=configuracion&pestana=identidad`);
  await s.page.waitForSelector('[data-testid="aviso-entorno"]', {timeout: 30000});
  // Positivo: el azul de las semillas no llega como enlace sobre el gris de las filas.
  const primario = s.page.getByTestId('contraste-color_primario');
  await primario.waitFor({timeout: 20000});
  assert.match(await primario.innerText(), /hace falta 4\.5:1 o más/);
  assert.match(await primario.innerText(), /Se puede guardar igual/);
  // Negativo: el secundario de las semillas (#0f4c81) se lee bien; no lleva aviso.
  assert.equal(await s.page.getByTestId('contraste-color_secundario').count(), 0);
  await foto(s.page, 'h109-identidad');
  assert.deepEqual(s.errores, []);
  await s.context.close();
});
