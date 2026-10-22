// Envío por paquetería o recogida desde la interfaz (Paso 7; Playwright + login OIDC real + consultas a PostgreSQL).
// AUTOPREPARADA: crea sus propias UP listas y envíos empacados con comandos reales del API; el recorrido se hace en
// Logística › Despacho: elegir paquetería, registrar la guía, ver el enlace de rastreo, confirmar la entrega (con evidencia),
// entregar a quien recoge y descargar el manifiesto del día. Solo contra una base de PRUEBA. NAVEGADOR=firefox para Firefox.
//   ERP_COMPOSE_PROJECT=... ERP_DB_PORT=... ERP_OIDC_PORT=... \
//   node dev/erp/entorno-prueba.mjs --caso log7_ui_c --web 3029 --api 3129 -- node tests/logistica-externo-browser.mjs [carpeta-capturas]
import assert from 'node:assert/strict';
import {mkdirSync, mkdtempSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {chromium, firefox} from 'playwright';
import {cargarConfig, ownerDb} from '../apps/api/src/config.js';

const config = cargarConfig();
if (!/_test_/.test(config.db.database)) throw new Error('Solo contra una base de prueba innovatech_erp_local_test_<caso>.');
const origin = config.origin;
const shots = process.argv[2] ?? null;
if (shots) mkdirSync(shots, {recursive: true});
const db = new pg.Pool(ownerDb(config));
const q1 = async (sql, args = []) => (await db.query(sql, args)).rows[0];
const qn = async (sql, args = []) => (await db.query(sql, args)).rows;
const log = (...x) => console.log('·', ...x);
const paso = (t) => console.log(`\n── ${t}`);
const PNG = Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010806000000' + '1f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082', 'hex');

// Errores de página y de consola, y respuestas de error del API vistas por las páginas (los rechazos ESPERADOS se declaran).
const errores = [];
const rechazos = [];
async function login(browser, username) {
  const context = await browser.newContext({viewport: {width: 1440, height: 900}});
  const page = await context.newPage();
  page.setDefaultTimeout(20000);
  page.on('pageerror', (e) => errores.push(`[${username}] pageerror: ${e.message}`));
  // Las respuestas 4xx que la prueba provoca también aparecen en consola como «Failed to load resource»: se omiten aquí y
  // se contabilizan con su código en `rechazos`.
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errores.push(`[${username}] console: ${m.text()}`); });
  // Antes de iniciar sesión la aplicación recibe 401 en /session (esperado): se registra a partir de la sesión iniciada.
  let conSesion = false;
  page.on('response', async (r) => {
    const u = new URL(r.url());
    if (!conSesion || !u.pathname.startsWith('/api/v1/') || r.status() < 400) return;
    let code = '';
    try { code = (await r.json()).code ?? ''; } catch { /* sin cuerpo JSON */ }
    rechazos.push({usuario: username, status: r.status(), metodo: r.request().method(), ruta: u.pathname, code});
  });
  await page.goto(`${origin}/`);
  await page.getByRole('button', {name: 'Iniciar sesión'}).click();
  await page.locator('#username').fill(username);
  await page.locator('#password').fill('Sintetico-local-123!');
  await page.locator('#kc-login').click();
  await page.waitForURL(`${origin}/`);
  await page.getByRole('navigation', {name: 'Módulos principales'}).waitFor();
  conSesion = true;
  return {context, page, api: clienteApi(context), usuario: username};
}
// Comandos y lecturas reales del API con la sesión OIDC del contexto (cookie + CSRF + Origin + clave de idempotencia).
function clienteApi(context) {
  let csrf = null;
  const cuerpo = async (r) => { try { return await r.json(); } catch { return null; } };
  return {
    async get(path) { const r = await context.request.get(`${origin}/api/v1${path}`); return {status: r.status(), body: await cuerpo(r)}; },
    async post(path, data, headers = {}) {
      csrf ??= (await (await context.request.get(`${origin}/api/v1/session`)).json()).csrf_token;
      const r = await context.request.post(`${origin}/api/v1${path}`, {data,
        headers: {Origin: origin, 'X-CSRF-Token': csrf, 'Idempotency-Key': randomUUID(), ...headers}});
      return {status: r.status(), body: await cuerpo(r)};
    },
  };
}
const ok = (r, status = 200) => { assert.equal(r.status, status, JSON.stringify(r.body)); return r.body; };
const modulo = (page, name) => page.getByRole('navigation', {name: 'Módulos principales'}).getByRole('button', {name, exact: true});
const tab = (page, id) => page.getByTestId(`tab-${id}`).click();
const toast = (page, text) => page.locator('[data-sonner-toast]').filter({hasText: text}).first().waitFor();
async function opcion(page, trigger, name) {
  await trigger.click();
  await page.getByRole('option', {name}).first().click();
}
// Captura opcional (solo con carpeta): espera la animación de entrada de los avisos para que queden legibles.
const foto = async (page, name) => {
  if (!shots) return;
  await page.waitForTimeout(500);
  await page.screenshot({path: join(shots, `${name}.png`), fullPage: false});
};
async function esperarFila(sql, args = [], intentos = 100) {
  for (let i = 0; i < intentos; i++) { const r = await q1(sql, args); if (r) return r; await new Promise((ok2) => setTimeout(ok2, 100)); }
  throw new Error(`Sin fila tras esperar: ${sql} ${JSON.stringify(args)}`);
}
// Respuesta del API a una acción de la interfaz (para leer su estado, código y clave de idempotencia).
const respuesta = (page, fin) => page.waitForResponse((r) => r.request().method() === 'POST' && new URL(r.url()).pathname.endsWith(fin));


const MOTOR = process.env.NAVEGADOR === 'firefox' ? firefox : chromium;
const browser = await MOTOR.launch();
try {
  paso('0 · Preparación: 2 UP listas y 2 envíos empacados por API');
  const R = await login(browser, 'recepcion');
  const C = await login(browser, 'coordinador');
  const T = await login(browser, 'tecnico');
  const Q = await login(browser, 'calidad');
  const L = await login(browser, 'logistica');
  const recepcionId = ok(await R.api.get('/session')).user_id;
  const ctx = await q1(`SELECT oc.id AS context_id,cp.customer_id FROM order_contexts oc JOIN customer_profiles cp ON cp.laboratory_id=oc.laboratory_id
    WHERE oc.user_id=$1 AND oc.kind='lab_staff' AND oc.capture_duty='reception' AND cp.code='CLN-003'`, [recepcionId]);
  const dentista = (await q1('SELECT dentist_id FROM customer_dentists WHERE customer_id=$1 AND active ORDER BY dentist_id LIMIT 1', [ctx.customer_id])).dentist_id;
  const item = await q1(`SELECT i.id,i.category,i.current_version,v.unit,v.details_schema_version FROM catalog_items i
    JOIN catalog_item_versions v ON (v.laboratory_id,v.item_id,v.version)=(i.laboratory_id,i.id,i.current_version) WHERE v.display_name='Modelo de trabajo · EJEMPLO'`);
  const checklist = ok(await Q.api.get('/calidad/checklists')).items[0];
  async function upLista(etiqueta) {
    const alta = ok(await R.api.post('/orders', {contract_version: '2', customer_id: ctx.customer_id, context_id: ctx.context_id,
      header: {patient_reference: `Paciente externo ${etiqueta} · SINTÉTICO`, requesting_dentist_id: dentista},
      works: [{client_work_key: randomUUID(), category: item.category, catalog_item_id: item.id, catalog_item_version: String(item.current_version), quantity: '1',
        unit: item.unit, details_schema_version: item.details_schema_version, details: {}}]}, {'x-order-context': ctx.context_id}), 201);
    const orderId = alta.order_id;
    let d = ok(await C.api.get(`/tablero/ordenes/${orderId}`));
    const cot = ok(await C.api.get(`/tablero/ordenes/${orderId}/cotizacion`));
    ok(await C.api.post(`/tablero/ordenes/${orderId}/aprobacion`, {expected_revision: d.revision, priority: 'normal', committed_due_date: cot.suggested_committed_due_date, incorporar: true}));
    d = ok(await C.api.get(`/tablero/ordenes/${orderId}`));
    const unitId = d.units[0].id;
    let revision = d.units[0].revision;
    for (let i = 0; i < 20; i++) {
      const r = await T.api.post(`/produccion/unidades/${unitId}/avance`, {expected_revision: revision});
      if (r.status === 409 && r.body.code === 'CALIDAD_PENDIENTE') break;
      ok(r);
      revision = r.body.revision;
      if (r.body.station === 'calidad') break;
    }
    const ins = ok(await Q.api.post(`/calidad/unidades/${unitId}/inspeccion`, {expected_revision: revision, checklist_id: checklist.id, checklist_version: checklist.current_version,
      results: checklist.items.map((i) => ({item_id: i.id, ...(i.type === 'check' ? {checked: true} : {value: 'ok'})})), outcome: 'aprobada',
      materials_justification: 'Recorrido de envío externo (sin materiales)'}));
    assert.equal(ins.status, 'lista');
    return {orderId, unitId, folio: d.folio, unitCode: d.units[0].code};
  }
  const hoy = ok(await L.api.get('/logistica/opciones')).today;
  const envio = async (id) => ok(await L.api.get(`/logistica/envios/${id}`));
  async function envioEmpacado(etiqueta) {
    const up = await upLista(etiqueta);
    const cr = ok(await L.api.post('/logistica/envios', {unit_ids: [up.unitId], window_date: hoy, window_start: '16:00', window_end: '18:00'}), 201);
    let p = (await envio(cr.shipment_id)).packages[0];
    for (const paso1 of p.checklist.filter((i) => i.required && !i.done)) {
      ok(await L.api.post(`/logistica/bultos/${p.id}/receta`, {expected_revision: p.revision, item_id: paso1.id, hecho: true}));
      p = (await envio(cr.shipment_id)).packages[0];
    }
    ok(await L.api.post(`/logistica/bultos/${p.id}/sello`, {expected_revision: p.revision}));
    p = (await envio(cr.shipment_id)).packages[0];
    const celda = ok(await L.api.get('/logistica/almacen')).celdas.find((c) => !c.blocked && c.packages.length < c.capacity);
    ok(await L.api.post(`/logistica/bultos/${p.id}/ubicacion`, {expected_revision: p.revision, cell_id: celda.id}));
    return {...up, id: cr.shipment_id, code: cr.shipment_code};
  }
  const P = await envioEmpacado('paquetería'), K = await envioEmpacado('recogida');
  log('Envíos:', `paquetería=${P.code}`, `recogida=${K.code}`);
  async function evidencia(id) {
    const params = new URLSearchParams({entidad: 'envio', id, nombre: 'firma-recibe.png', visibilidad: 'operacional', categoria: 'evidencia_entrega'});
    const csrf = (await (await L.context.request.get(`${origin}/api/v1/session`)).json()).csrf_token;
    const r = await L.context.request.post(`${origin}/api/v1/archivos?${params}`, {data: PNG,
      headers: {Origin: origin, 'X-CSRF-Token': csrf, 'Idempotency-Key': randomUUID(), 'Content-Type': 'application/octet-stream'}});
    assert.equal(r.status(), 201);
  }

  const p = L.page;
  await modulo(p, 'Logística').click();
  await tab(p, 'despacho');
  const buscar = async (code) => { await p.getByPlaceholder('Buscar envío, destino, folio o ruta…').fill(code); await p.getByTestId(`solicitud-${code}`).waitFor(); };

  paso('1 · Paquetería: elegir paquetería, registrar guía, ver el enlace de rastreo');
  await buscar(P.code);
  await opcion(p, p.getByTestId(`metodo-${P.code}`), 'Paquetería');
  await opcion(p, p.getByTestId(`paqueteria-${P.code}`), 'Paquetería de ejemplo · SINTÉTICA');
  await esperarFila("SELECT 1 AS x FROM logistics_shipments WHERE id=$1 AND delivery_method='paqueteria' AND carrier_code='paqueteria-ejemplo'", [P.id]);
  const guia = `GUIA-UI-${randomUUID().slice(0, 6)}`;
  await p.getByTestId(`guia-${P.code}`).fill(guia);
  await p.getByTestId(`salida-${P.code}`).click();
  await p.getByTestId(`guia-registrada-${P.code}`).waitFor();
  const fila = await esperarFila('SELECT tracking_number,handed_over_at FROM logistics_shipments WHERE id=$1 AND handed_over_at IS NOT NULL', [P.id]);
  assert.equal(fila.tracking_number, guia);
  const enlace = p.getByTestId(`rastreo-${P.code}`);
  assert.equal(await enlace.getAttribute('href'), `https://paqueteria.ejemplo.invalid/rastreo?guia=${guia}`);
  assert.equal((await q1('SELECT status FROM logistics_packages WHERE shipment_id=$1', [P.id])).status, 'en_ruta');
  log('Guía', guia, 'registrada; enlace de rastreo visible; bulto en_ruta; BD con handed_over_at');
  await foto(p, '01-paqueteria');

  paso('2 · Confirmar entrega: sin evidencia el servidor rechaza; con evidencia entrega');
  await p.getByTestId(`recibe-${P.code}`).fill('Recepción de la clínica (prueba UI)');
  await p.getByTestId(`entrega-externa-${P.code}`).click();
  await toast(p, 'adjunte la foto');
  assert.equal((await q1('SELECT status FROM logistics_shipments WHERE id=$1', [P.id])).status, 'abierta');
  await evidencia(P.id);
  await p.getByTestId(`entrega-externa-${P.code}`).click();
  await toast(p, 'entregado');
  const ent = await esperarFila("SELECT received_by FROM logistics_shipments WHERE id=$1 AND status='entregada'", [P.id]);
  assert.equal(ent.received_by, 'Recepción de la clínica (prueba UI)');
  assert.equal((await q1('SELECT status FROM production_units WHERE id=$1', [P.unitId])).status, 'entregada');
  log('Envío', P.code, 'entregado con received_by; UP entregada');

  paso('3 · Recoge la clínica: entregar directo');
  await buscar(K.code);
  await opcion(p, p.getByTestId(`metodo-${K.code}`), 'Recoge la clínica');
  await esperarFila("SELECT 1 AS x FROM logistics_shipments WHERE id=$1 AND delivery_method='recoge_cliente'", [K.id]);
  await evidencia(K.id);
  await p.getByTestId(`recibe-${K.code}`).fill('Dra. Ejemplo (prueba UI)');
  await p.getByTestId(`entrega-externa-${K.code}`).click();
  const ent2 = await esperarFila("SELECT received_by FROM logistics_shipments WHERE id=$1 AND status='entregada'", [K.id]);
  assert.equal(ent2.received_by, 'Dra. Ejemplo (prueba UI)');
  assert.equal((await q1('SELECT status FROM production_units WHERE id=$1', [K.unitId])).status, 'entregada');
  log('Envío', K.code, 'entregado a quien recoge');

  paso('4 · Manifiesto del día (CSV)');
  const href = await p.getByTestId('manifiesto-descarga').getAttribute('href');
  assert.match(href, /formato=csv/);
  const csv = await L.context.request.get(`${origin}${href}`);
  assert.equal(csv.status(), 200);
  const texto = await csv.text();
  assert.ok(texto.includes(guia) && texto.includes('Guía'), 'el CSV incluye la guía');
  log('Manifiesto CSV con la guía', guia);

  const esperados = [{usuario: 'logistica', status: 409, ruta: `/api/v1/logistica/envios/${P.id}/entrega-externa`, code: 'EVIDENCIA_REQUERIDA'}];
  const clave = (x) => `${x.usuario} ${x.status} ${x.ruta} ${x.code}`;
  if (errores.length) { console.log(errores.join('\n')); throw new Error(`${errores.length} error(es) de página o consola`); }
  assert.deepEqual(rechazos.map(clave).sort(), esperados.map(clave).sort(), 'solo el rechazo provocado');
  for (const s of [R, C, T, Q, L]) await s.context.close();
  console.log('\nENVÍO EXTERNO OK');
} catch (e) {
  const dir = shots ?? mkdtempSync(join(tmpdir(), 'logistica-externo-fallo-'));
  let i = 0;
  for (const cx of browser.contexts()) for (const pg2 of cx.pages()) await pg2.screenshot({path: join(dir, `fallo-${++i}.png`)}).catch(() => {});
  console.log(`Fallo: ${i} captura(s) en ${dir}; rechazos vistos: ${JSON.stringify(rechazos)}`);
  throw e;
} finally {
  await browser.close();
  await db.end();
}
