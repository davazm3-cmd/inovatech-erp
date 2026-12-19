// D6 (c) (David, 2026-10-06): conteo ciego real. Mientras un conteo ciego está abierto, quien lo abrió no ve la existencia
// de esos artículos: Existencias no los lista y avisa por qué, y el detalle del lote dice «Conteo ciego en curso». Quien no
// cuenta los sigue viendo; al enviar el conteo vuelven a verse. El ajuste y el conteo se cambian con los comandos reales.
// Quien cuenta no decide su propio conteo (David, 2026-12-18): con cualquier diferencia queda «por aprobar» y lo decide otra
// persona (quien contó no ve «Aprobar» y el servidor le responde 409); sin diferencias, «conciliado automáticamente por el sistema».
// MODIFICA datos: solo contra una base de PRUEBA, con el arnés aislado:
//   node dev/erp/entorno-prueba.mjs --caso conteo_ciego --web 3022 --api 3122 -- node --test --test-concurrency=1 tests/erp-conteo-ciego.e2e.mjs
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import {chromium} from 'playwright';

import {abrirModulo, abrirVistaInventarios, abrirVistaInteligencia} from './_modulos.mjs';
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
before(async () => {browser = await chromium.launch();});
after(async () => {await browser?.close(); await db.end();});

async function login(usuario) {
  const context = await browser.newContext({viewport: {width: 1500, height: 950}, locale: 'es-MX'});
  const page = await context.newPage();
  const errores = [];
  page.on('pageerror', e => errores.push(String(e)));
  await page.goto(`${BASE}/`);
  await page.waitForURL(u => new URL(u).port === OIDC_PORT);
  await page.fill('#username', usuario);
  await page.fill('#password', 'Sintetico-local-123!');
  await page.click('#kc-login');
  await page.waitForURL(u => u.toString().startsWith(BASE));
  await page.waitForSelector('[data-testid="aviso-entorno"]', {timeout: 30000});
  return {context, page, errores};
}
// Comandos reales desde la sesión del usuario (CSRF de su sesión y clave de idempotencia).
const comando = (page, url, body) => page.evaluate(async ([u, b]) => {
  const s = await fetch('/api/v1/session').then(x => x.json());
  const r = await fetch(`/api/v1${u}`, {method: 'POST', headers: {'Content-Type': 'application/json', 'X-CSRF-Token': s.csrf_token, 'Idempotency-Key': crypto.randomUUID()},
    body: JSON.stringify(b)});
  return {status: r.status, body: await r.json().catch(() => null)};
}, [url, body]);
const leer = (page, url) => page.evaluate(u => fetch(`/api/v1${u}`).then(r => r.json()), url);
async function conteoCiego(page, valor) {
  const cur = await leer(page, '/configuracion/ajustes/inventario.conteos');
  const r = await comando(page, '/configuracion/ajustes/inventario.conteos', {expected_revision: cur.revision, payload: {...cur.payload, conteo_ciego: valor},
    reason: 'Prueba de conteo ciego real'});
  assert.equal(r.status, 200, JSON.stringify(r.body));
}
const AVISO = 'Total parcial: no incluye los artículos que estás contando';
// Cuántos avisos de total parcial hay en la página, después de que cargue la vista.
async function avisos(page) {
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(800);
  const n = await page.getByTestId('inv-aviso-total-parcial').count();
  for (let i = 0; i < n; i++) assert.equal((await page.getByTestId('inv-aviso-total-parcial').nth(i).innerText()).trim(), AVISO);
  assert.equal(await page.getByText('Estás contando a ciegas').count(), 0, 'el aviso viejo ya no existe');
  return n;
}
// Recorre las vistas de Inventarios e Inteligencia y dice en cuáles hay aviso de total parcial.
async function recorrido(page) {
  const out = {};
  await abrirModulo(page, 'Inventarios');
  for (const v of ['resumen', 'existencias', 'por-ubicacion', 'valor', 'reorden']) {
    // El Resumen se abre encima del Catálogo ya cargado: en pantalla queda un solo aviso, el del panel (David, 2026-12-18).
    if (v === 'resumen') {await abrirVistaInventarios(page, 'catalogo'); await avisos(page); await abrirVistaInventarios(page, 'resumen');}
    else if (v === 'existencias') await abrirVistaInventarios(page, 'catalogo');
    else if (v === 'valor') {
      // «Valor y reportes»: abre la vista y, si la sesión ve el valor, su subvista.
      await abrirVistaInventarios(page, 'reportes');
      await page.waitForLoadState('networkidle');
      if (await page.getByTestId('inv-tab-valor').count()) await page.getByTestId('inv-tab-valor').click();
    } else await abrirVistaInventarios(page, v);
    out[v] = await avisos(page);
    // Al cerrar el panel, el Catálogo de atrás vuelve a mostrar su aviso.
    if (v === 'resumen') {await page.keyboard.press('Escape'); out['resumen-cerrado'] = await avisos(page);}
  }
  await abrirModulo(page, 'Inteligencia de Negocios');
  await abrirVistaInteligencia(page, 'hoy');
  out.hoy = await avisos(page);
  await abrirVistaInteligencia(page, 'inventario');
  out.areas = await avisos(page);
  return out;
}
async function existencias(page, lote) {
  await abrirModulo(page, 'Inventarios');
  await abrirVistaInventarios(page, 'por-ubicacion');
  await page.getByTestId('inv-existencias-buscar').fill(lote);
  await page.waitForTimeout(1200);
  return page.getByTestId('inv-existencia-fila').filter({hasText: lote}).count();
}

test('con un conteo ciego abierto, quien cuenta no ve la existencia del artículo en Existencias ni en el detalle del lote', async () => {
  // Un lote con existencia en un solo almacén y sin conteo en curso.
  const [p] = await q(`SELECT l.code AS lote,b.lot_id,b.warehouse_id FROM stock_balances b JOIN stock_lots l ON (l.laboratory_id,l.id)=(b.laboratory_id,b.lot_id)
    WHERE b.on_hand>0 AND (SELECT count(*) FROM stock_balances x WHERE x.lot_id=b.lot_id AND x.on_hand>0)=1
      AND NOT EXISTS(SELECT 1 FROM inventory_count_lines cl JOIN inventory_counts k ON (k.laboratory_id,k.id)=(cl.laboratory_id,cl.count_id)
        WHERE cl.sku_id=l.sku_id AND k.status IN ('abierto','en_revision'))
    ORDER BY l.code LIMIT 1`);
  assert.ok(p, 'la semilla tiene un lote con existencia y sin conteo en curso');
  const adm = await login('admin-lab');
  const alm = await login('almacen');
  const coord = await login('coordinador');
  let conteo;
  try {
    assert.equal(await existencias(alm.page, p.lote), 1, 'sin conteo, Almacén ve el lote');
    await conteoCiego(adm.page, true);
    conteo = await comando(alm.page, '/inventario/conteos', {warehouse_id: p.warehouse_id, scope: 'lote', lot_id: p.lot_id, notes: 'Conteo ciego real (prueba)'});
    assert.equal(conteo.status, 201, JSON.stringify(conteo.body));
    await conteoCiego(adm.page, false);

    await alm.page.reload();
    await alm.page.waitForSelector('[data-testid="aviso-entorno"]');
    assert.equal(await existencias(alm.page, p.lote), 0, 'mientras cuenta, Existencias no lo lista');
    // D-9 (David, 2026-12-17): un solo aviso, sin cuántos ni cuáles artículos ni el folio.
    assert.equal((await alm.page.getByTestId('inv-aviso-total-parcial').first().innerText()).trim(), AVISO);
    assert.equal(await alm.page.getByText('Estás contando a ciegas').count(), 0);
    const detalle = await leer(alm.page, `/inventario/lotes/${p.lot_id}`);
    assert.equal(detalle.code, 'CONTEO_CIEGO_EN_CURSO');
    assert.equal(await existencias(coord.page, p.lote), 1, 'quien no cuenta lo sigue viendo');

    // Enviar el conteo (se captura lo que haya) devuelve la vista.
    let det = await leer(alm.page, `/inventario/conteos/${conteo.body.count_id}`);
    const [{sistema}] = await q('SELECT on_hand::text AS sistema FROM stock_balances WHERE lot_id=$1 AND warehouse_id=$2', [p.lot_id, p.warehouse_id]);
    let r = await comando(alm.page, `/inventario/conteos/${conteo.body.count_id}/lineas`, {expected_revision: det.revision, lines: [{line: 1, counted_qty: sistema}]});
    assert.equal(r.status, 200, JSON.stringify(r.body));
    det = await leer(alm.page, `/inventario/conteos/${conteo.body.count_id}`);
    r = await comando(alm.page, `/inventario/conteos/${conteo.body.count_id}/envio`, {expected_revision: det.revision});
    assert.equal(r.status, 200, JSON.stringify(r.body));
    await alm.page.reload();
    await alm.page.waitForSelector('[data-testid="aviso-entorno"]');
    assert.equal(await existencias(alm.page, p.lote), 1, 'enviado el conteo, vuelve a verse');
    assert.deepEqual([...adm.errores, ...alm.errores, ...coord.errores], []);
  } finally {
    await adm.context.close(); await alm.context.close(); await coord.context.close();
  }
});

test('D-9 · quien cuenta a ciegas y ve Inteligencia: un solo aviso de total parcial en Inventarios e Inteligencia; otro usuario y, al enviar, ella misma ven el total completo', async () => {
  const [p] = await q(`SELECT l.code AS lote,l.id AS lot_id,b.warehouse_id,s.code AS sku,w.display_name AS almacen FROM stock_balances b
    JOIN stock_lots l ON (l.laboratory_id,l.id)=(b.laboratory_id,b.lot_id) JOIN skus s ON (s.laboratory_id,s.id)=(l.laboratory_id,l.sku_id)
    JOIN warehouses w ON (w.laboratory_id,w.id)=(b.laboratory_id,b.warehouse_id)
    WHERE b.on_hand>0 AND w.active AND s.active AND (SELECT count(*) FROM stock_balances x WHERE x.lot_id=b.lot_id AND x.on_hand>0)=1
      AND NOT EXISTS(SELECT 1 FROM inventory_count_lines cl JOIN inventory_counts k ON (k.laboratory_id,k.id)=(cl.laboratory_id,cl.count_id)
        WHERE cl.sku_id=l.sku_id AND k.status IN ('abierto','en_revision'))
    ORDER BY l.code LIMIT 1`);
  assert.ok(p, 'la semilla tiene un lote con existencia y sin conteo en curso');
  // Administración cuenta: además de contar, ve Inteligencia (Almacén no la tiene en su menú).
  const adm = await login('admin-lab');
  const coord = await login('coordinador');
  let conteo, enviado = false;
  try {
    assert.deepEqual(Object.values(await recorrido(adm.page)).filter(Boolean), [], 'sin conteo, ningún aviso');
    await conteoCiego(adm.page, true);
    try {
      // Con conteo ciego, la lista de lotes del formulario no muestra la existencia (David, 2026-12-17).
      await abrirModulo(adm.page, 'Inventarios');
      await abrirVistaInventarios(adm.page, 'conteos');
      await adm.page.getByTestId('inv-conteo-nuevo').click();
      await adm.page.getByTestId('inv-conteo-almacen').click();
      await adm.page.getByRole('option', {name: p.almacen, exact: true}).click();
      await adm.page.getByTestId('inv-conteo-alcance').click();
      await adm.page.getByRole('option', {name: 'Por lote'}).click();
      await adm.page.getByTestId('inv-conteo-sku').click();
      await adm.page.getByRole('option').filter({hasText: `${p.sku} ·`}).first().click();
      await adm.page.getByTestId('inv-conteo-lote').click();
      const opciones = await adm.page.getByRole('option').allInnerTexts();
      assert.ok(opciones.map(x => x.trim()).includes(p.lote), JSON.stringify(opciones));
      assert.ok(opciones.every(x => !x.includes('·')), `sin existencia en la lista: ${JSON.stringify(opciones)}`);
      await adm.page.keyboard.press('Escape');
      await adm.page.keyboard.press('Escape');
      conteo = await comando(adm.page, '/inventario/conteos', {warehouse_id: p.warehouse_id, scope: 'lote', lot_id: p.lot_id, notes: 'D-9 total parcial (prueba)'});
      assert.equal(conteo.status, 201, JSON.stringify(conteo.body));
    } finally {await conteoCiego(adm.page, false);}
    await adm.page.reload();
    await adm.page.waitForSelector('[data-testid="aviso-entorno"]');
    const ciego = await recorrido(adm.page);
    // Inventarios: un solo aviso por vista. Inteligencia: el aviso en cada consulta que usó cifras de Inventarios (al menos una).
    assert.deepEqual(Object.entries(ciego).filter(([v, n]) => (['hoy', 'areas'].includes(v) ? n < 1 : n !== 1)), [], `aviso en cada vista: ${JSON.stringify(ciego)}`);
    assert.deepEqual(Object.values(await recorrido(coord.page)).filter(Boolean), [], 'otro usuario: total completo y sin aviso');
    // Mientras cuenta, el formulario de un conteo por lote del mismo artículo no dice «Sin existencias» (sería falso): sale el aviso.
    await abrirModulo(adm.page, 'Inventarios');
    await abrirVistaInventarios(adm.page, 'conteos');
    await adm.page.getByTestId('inv-conteo-nuevo').click();
    await adm.page.getByTestId('inv-conteo-almacen').click();
    await adm.page.getByRole('option', {name: p.almacen, exact: true}).click();
    await adm.page.getByTestId('inv-conteo-alcance').click();
    await adm.page.getByRole('option', {name: 'Por lote'}).click();
    await adm.page.getByTestId('inv-conteo-sku').click();
    await adm.page.getByRole('option').filter({hasText: `${p.sku} ·`}).first().click();
    const hoja = adm.page.getByRole('dialog');
    await hoja.getByTestId('inv-aviso-total-parcial').waitFor();
    assert.equal(await hoja.getByTestId('inv-aviso-total-parcial').innerText(), AVISO);
    const lote = (await adm.page.getByTestId('inv-conteo-lote').innerText()).trim();
    assert.ok(!lote.includes('Sin existencias'), lote);
    await adm.page.keyboard.press('Escape');
    // Captura lo que hay y envía: vuelve el total completo.
    let det = await leer(adm.page, `/inventario/conteos/${conteo.body.count_id}`);
    const [{sistema}] = await q('SELECT on_hand::text AS sistema FROM stock_balances WHERE lot_id=$1 AND warehouse_id=$2', [p.lot_id, p.warehouse_id]);
    let r = await comando(adm.page, `/inventario/conteos/${conteo.body.count_id}/lineas`, {expected_revision: det.revision, lines: [{line: 1, counted_qty: sistema}]});
    assert.equal(r.status, 200, JSON.stringify(r.body));
    det = await leer(adm.page, `/inventario/conteos/${conteo.body.count_id}`);
    r = await comando(adm.page, `/inventario/conteos/${conteo.body.count_id}/envio`, {expected_revision: det.revision});
    assert.equal(r.status, 200, JSON.stringify(r.body));
    enviado = true;
    await adm.page.reload();
    await adm.page.waitForSelector('[data-testid="aviso-entorno"]');
    assert.deepEqual(Object.values(await recorrido(adm.page)).filter(Boolean), [], 'enviado el conteo, total completo y sin aviso');
    assert.deepEqual([...adm.errores, ...coord.errores], []);
  } finally {
    if (conteo?.status === 201 && !enviado) {
      const det = await leer(adm.page, `/inventario/conteos/${conteo.body.count_id}`).catch(() => null);
      if (det?.revision) await comando(adm.page, `/inventario/conteos/${conteo.body.count_id}/cancelacion`, {expected_revision: det.revision, reason: 'limpieza de prueba'}).catch(() => {});
    }
    await adm.context.close(); await coord.context.close();
  }
});

// ── Quien cuenta no decide su propio conteo (David, 2026-12-18) ─────────────────────────────────────────────────────────
// Un lote con existencia entera en un solo almacén, sin conteo en curso.
async function loteEntero() {
  const [p] = await q(`SELECT l.code AS lote,b.lot_id,b.warehouse_id,trunc(b.on_hand)::text AS saldo FROM stock_balances b
    JOIN stock_lots l ON (l.laboratory_id,l.id)=(b.laboratory_id,b.lot_id) JOIN skus s ON (s.laboratory_id,s.id)=(l.laboratory_id,l.sku_id)
    JOIN warehouses w ON (w.laboratory_id,w.id)=(b.laboratory_id,b.warehouse_id)
    WHERE b.on_hand>=2 AND b.on_hand=trunc(b.on_hand) AND w.active AND s.active
      AND (SELECT count(*) FROM stock_balances x WHERE x.lot_id=b.lot_id AND x.on_hand>0)=1
      AND NOT EXISTS(SELECT 1 FROM inventory_count_lines cl JOIN inventory_counts k ON (k.laboratory_id,k.id)=(cl.laboratory_id,cl.count_id)
        WHERE cl.sku_id=l.sku_id AND k.status IN ('abierto','en_revision'))
      AND NOT EXISTS(SELECT 1 FROM inventory_open_units u WHERE u.lot_id=b.lot_id AND u.status='abierta')
    ORDER BY l.code LIMIT 1`);
  assert.ok(p, 'la semilla tiene un lote con existencia y sin conteo en curso');
  return p;
}
// Almacén abre, cuenta y envía un conteo por lote con los comandos reales.
async function contarYEnviar(page, p, contado) {
  const k = await comando(page, '/inventario/conteos', {warehouse_id: p.warehouse_id, scope: 'lote', lot_id: p.lot_id, notes: 'Prueba de aprobación (sintético)'});
  assert.equal(k.status, 201, JSON.stringify(k.body));
  let det = await leer(page, `/inventario/conteos/${k.body.count_id}`);
  let r = await comando(page, `/inventario/conteos/${k.body.count_id}/lineas`, {expected_revision: det.revision, lines: [{line: 1, counted_qty: contado}]});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  det = await leer(page, `/inventario/conteos/${k.body.count_id}`);
  r = await comando(page, `/inventario/conteos/${k.body.count_id}/envio`, {expected_revision: det.revision});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return {...r.body, folio: det.folio};
}
async function abrirConteo(page, folio) {
  await abrirModulo(page, 'Inventarios');
  await abrirVistaInventarios(page, 'conteos');
  await page.getByTestId('inv-conteo-fila').filter({hasText: folio}).first().click();
  const hoja = page.getByRole('dialog').filter({hasText: folio});
  await hoja.waitFor();
  return hoja;
}

test('con diferencia, quien contó no ve «Aprobar» y el servidor le responde 409; otra persona lo aprueba desde la pantalla', async () => {
  const p = await loteEntero();
  const alm = await login('almacen');
  const adm = await login('admin-lab');
  try {
    const env = await contarYEnviar(alm.page, p, String(Number(p.saldo) - 1));
    assert.equal(env.status, 'en_revision');
    // Quien contó: el conteo «por aprobar», sin botones de decisión y con la explicación.
    let hoja = await abrirConteo(alm.page, env.folio);
    await hoja.getByTestId('inv-conteo-decide-otra-persona').waitFor();
    assert.equal(await hoja.getByTestId('inv-conteo-aprobar').count(), 0);
    assert.equal(await hoja.getByTestId('inv-conteo-rechazar').count(), 0);
    const det = await leer(alm.page, `/inventario/conteos/${env.count_id}`);
    const r = await comando(alm.page, `/inventario/conteos/${env.count_id}/decision`, {expected_revision: det.revision, decision: 'aprobar', note: 'Lo conté yo (prueba)'});
    assert.deepEqual([r.status, r.body?.code], [409, 'APROBADOR_DISTINTO'], JSON.stringify(r.body));
    // Otra persona lo aprueba desde la pantalla.
    hoja = await abrirConteo(adm.page, env.folio);
    assert.equal(await hoja.getByTestId('inv-conteo-decide-otra-persona').count(), 0);
    await hoja.getByTestId('inv-conteo-aprobar').click();
    const dlg = adm.page.getByRole('dialog').filter({hasText: `Aprobar ${env.folio}`});
    await dlg.locator('textarea').fill('Diferencia revisada (prueba)');
    await dlg.getByRole('button', {name: 'Aprobar y aplicar ajustes'}).click();
    for (let i = 0; i < 40 && (await q('SELECT status FROM inventory_counts WHERE id=$1', [env.count_id]))[0].status !== 'aprobado'; i++) await adm.page.waitForTimeout(250);
    const [k] = await q('SELECT k.status,u.system_kind FROM inventory_counts k JOIN users u ON (u.laboratory_id,u.id)=(k.laboratory_id,k.decided_by) WHERE k.id=$1', [env.count_id]);
    assert.deepEqual([k.status, k.system_kind], ['aprobado', null], 'lo decidió una persona');
    // La hoja sigue abierta y tapa el menú de módulos: se recarga para abrir el conteo ya decidido.
    await adm.page.reload();
    hoja = await abrirConteo(adm.page, env.folio);
    assert.match(await hoja.innerText(), /decidido por /);
    // Se repone el saldo con otro conteo, aprobado por otra persona.
    const rep = await contarYEnviar(alm.page, p, p.saldo);
    const d2 = await leer(adm.page, `/inventario/conteos/${rep.count_id}`);
    assert.equal((await comando(adm.page, `/inventario/conteos/${rep.count_id}/decision`, {expected_revision: d2.revision, decision: 'aprobar', note: 'Reponer (prueba)'})).status, 200);
    assert.deepEqual([...alm.errores, ...adm.errores], []);
  } finally {
    await alm.context.close(); await adm.context.close();
  }
});

test('sin diferencias, el conteo dice «conciliado automáticamente por el sistema» en la lista y en el detalle, no el nombre de quien contó', async () => {
  const p = await loteEntero();
  const alm = await login('almacen');
  try {
    const env = await contarYEnviar(alm.page, p, p.saldo);
    assert.equal(env.status, 'aprobado');
    await abrirModulo(alm.page, 'Inventarios');
    await abrirVistaInventarios(alm.page, 'conteos');
    const fila = alm.page.getByTestId('inv-conteo-fila').filter({hasText: env.folio}).first();
    await fila.waitFor();
    assert.match(await fila.innerText(), /conciliado automáticamente por el sistema/);
    const hoja = await abrirConteo(alm.page, env.folio);
    const texto = await hoja.innerText();
    assert.match(texto, /conciliado automáticamente por el sistema/);
    assert.doesNotMatch(texto, /decidido por/);
    assert.deepEqual(alm.errores, []);
  } finally {
    await alm.context.close();
  }
});
