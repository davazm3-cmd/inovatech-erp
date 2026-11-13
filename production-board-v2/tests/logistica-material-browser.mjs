// HR-1 · Material que deja el dentista (Playwright + login OIDC real + consultas a PostgreSQL).
// AUTOPREPARADA: crea una UP lista y un envío empacado con comandos reales del API, deja dos piezas sintéticas en la orden y comprueba que
// Despacho avisa «Falta registrar el material del dentista», que el API no deja cargar, que se marcan las dos piezas y que se habilita la carga.
// Solo contra una base de PRUEBA. NAVEGADOR=firefox para Firefox.
//   ERP_COMPOSE_PROJECT=... ERP_DB_PORT=... ERP_OIDC_PORT=... \
//   node dev/erp/entorno-prueba.mjs --caso hr1_ui_c --web 3028 --api 3128 -- node tests/logistica-material-browser.mjs [carpeta-capturas]
import assert from 'node:assert/strict';
import {mkdirSync, mkdtempSync} from 'node:fs';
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
const log = (...x) => console.log('·', ...x);
const paso = (t) => console.log(`\n── ${t}`);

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
// Captura opcional (solo con carpeta): espera la animación de entrada de los avisos para que queden legibles.
const foto = async (page, name) => {
  if (!shots) return;
  await page.waitForTimeout(500);
  await page.screenshot({path: join(shots, `${name}.png`), fullPage: false});
};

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
    JOIN catalog_item_versions v ON (v.laboratory_id,v.item_id,v.version)=(i.laboratory_id,i.id,i.current_version) WHERE v.display_name='Rebase de prótesis · EJEMPLO'`);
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
      materials_justification: 'Recorrido de manifiesto (sin materiales)'}));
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
  const E = await envioEmpacado('material');
  log('Envío:', E.code);
  // La clínica dejó dos piezas (sintéticas) en la revisión vigente de la orden.
  for (const [n, t] of [[1, 'Modelo SINTÉTICO A'], [2, 'Mordida SINTÉTICA B']]) {
    await db.query("INSERT INTO order_sent_items(laboratory_id,order_id,header_revision,item_no,kind,label,other_text) SELECT laboratory_id,id,header_revision,$2,'otro','Otro',$3 FROM orders WHERE id=$1", [E.orderId, n, t]);
  }
  const courier = (await q1("SELECT id FROM staff_members WHERE employee_code='MEN-02'")).id;
  const ru = ok(await L.api.post('/logistica/rutas', {route_date: hoy, courier_staff_id: courier, zone_code: 'sur'}), 201);
  ok(await L.api.post(`/logistica/envios/${E.id}/ruta`, {expected_revision: (await envio(E.id)).revision, route_id: ru.route_id}));
  const rutas = ok(await L.api.get('/logistica/rutas')).rutas;
  ok(await L.api.post(`/logistica/rutas/${ru.route_id}/publicacion`, {expected_revision: rutas.find((x) => x.id === ru.route_id).revision}));

  const p = L.page;
  await modulo(p, 'Logística').click();
  await tab(p, 'despacho');

  paso('1 · Despacho avisa que falta registrar el material y el API no deja cargar');
  await p.getByPlaceholder('Buscar envío, destino, folio o ruta…').fill(E.code);
  await p.getByTestId(`solicitud-${E.code}`).waitFor();
  await p.getByTestId(`material-aviso-${E.code}`).waitFor();
  assert.match(await p.getByTestId(`material-aviso-${E.code}`).innerText(), /Falta registrar el material del dentista/);
  const rc = await L.api.post(`/logistica/envios/${E.id}/carga`, {expected_revision: (await envio(E.id)).revision});
  assert.equal(rc.status, 409); assert.equal(rc.body.code, 'MATERIAL_REGRESO_PENDIENTE');
  await foto(p, '01-aviso');

  paso('2 · Se marcan las dos piezas y se habilita la carga');
  await p.getByTestId(`material-regresa-${E.code}-${E.folio}-1`).click();
  // Se espera la recarga (el botón ya no existe) para que el segundo clic use la revisión vigente del envío.
  await p.getByTestId(`material-regresa-${E.code}-${E.folio}-1`).waitFor({state: 'detached'});
  await p.getByTestId(`material-va_en_trabajo-${E.code}-${E.folio}-2`).click();
  await p.getByTestId(`material-aviso-${E.code}`).waitFor({state: 'detached'});
  paso('2b · Se corrige la primera pieza con motivo (HR-1b) y Despacho muestra «corregido»');
  await p.getByTestId(`material-corregir-${E.code}-${E.folio}-1`).click();
  const enviar = p.getByRole('button', {name: 'Guardar corrección'});
  assert.equal(await enviar.isDisabled(), true, 'sin motivo no se guarda');
  await p.getByTestId('material-correccion-motivo').fill('Se marcó la pieza equivocada (SINTÉTICO)');
  await enviar.click();
  await p.getByTestId(`material-corregido-${E.code}-${E.folio}-1`).waitFor();
  await foto(p, '02b-corregido');
  const lect = await envio(E.id);
  assert.deepEqual(lect.material[0].material_regreso.map((x) => [x.outcome, x.corregido]), [['va_en_trabajo', true], ['va_en_trabajo', false]]);
  assert.equal(lect.material_pendiente, false);
  ok(await L.api.post(`/logistica/envios/${E.id}/carga`, {expected_revision: lect.revision}));
  assert.equal((await envio(E.id)).status, 'en_ruta');
  log('Carga permitida tras registrar ambas piezas');
  await foto(p, '02-registrado');

  const esperados = []; // el 409 de la carga se provoca por API (context.request), no por la página
  const clave = (x) => `${x.usuario} ${x.status} ${x.ruta} ${x.code}`;
  if (errores.length) { console.log(errores.join('\n')); throw new Error(`${errores.length} error(es) de página o consola`); }
  assert.deepEqual(rechazos.map(clave).sort(), esperados.map(clave).sort(), 'sin rechazos del API');
  for (const s of [R, C, T, Q, L]) await s.context.close();
  console.log('\nMATERIAL OK');
} catch (e) {
  const dir = shots ?? mkdtempSync(join(tmpdir(), 'logistica-material-fallo-'));
  let i = 0;
  for (const cx of browser.contexts()) for (const pg2 of cx.pages()) await pg2.screenshot({path: join(dir, `fallo-${++i}.png`)}).catch(() => {});
  console.log(`Fallo: ${i} captura(s) en ${dir}; rechazos vistos: ${JSON.stringify(rechazos)}`);
  throw e;
} finally {
  await browser.close();
  await db.end();
}
