// Cierre de dos filas de Logística desde la interfaz (Playwright + login OIDC real en Keycloak + consultas a PostgreSQL):
//   1. «Editar contenido/peso de un bulto creado; ordenar paradas; entrega parcial».
//   2. «Entrega duplicada tablero ↔ Logística».
//   3. DV-1202-01: tras una parcial con foto, «No entregado» (Entregas) no registra la devolución sin una foto nueva.
// AUTOPREPARADA y repetible: crea sus propias órdenes y UP listas con comandos reales del API (Recepción captura,
// Coordinación aprueba e incorpora, Técnico avanza, Calidad libera) y sus envíos, bultos, rutas y cargas con la sesión de
// Logística; no depende de los hechos de la semilla (solo de su configuración de ejemplo y del catálogo). Solo contra una
// base de PRUEBA. Uso con el arnés (base nueva, API y web propias, limpieza al terminar):
//   ERP_COMPOSE_PROJECT=inovatech-erp-dev ERP_DB_PORT=55442 ERP_OIDC_PORT=58092 \
//   node dev/erp/entorno-prueba.mjs --caso logistica_f3 --web 3024 --api 3124 -- node tests/logistica-cierre-browser.mjs [carpeta-capturas]
// Cada paso: acción en la interfaz → consulta a la base → (recarga) → persistencia. Roles: logistica (opera), coordinador
// (entrega desde Órdenes), finanzas (solo lectura: no ve los controles y el servidor responde 403; Dirección ya tiene
// todos los permisos de Administración desde la respuesta 42, David 2026-10-22).
import assert from 'node:assert/strict';
import {mkdirSync, mkdtempSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {chromium} from 'playwright';
import {abrirModulo, abrirVistaLogistica} from './_modulos.mjs';
import {cargarConfig, ownerDb} from '../apps/api/src/config.js';
import {errorContenido, errorPeso, cambiosBulto} from '../apps/web/src/components/logistica/datosBulto.js';

import {BUSCAR_ORDENES} from './_produccion.mjs';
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
const firma = join(shots ?? mkdtempSync(join(tmpdir(), 'logistica-cierre-')), 'firma-recibe-cierre.png');
writeFileSync(firma, PNG);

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
const modulo = (page, name) => abrirModulo(page, name);
const tab = (page, id) => abrirVistaLogistica(page, id);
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

const browser = await chromium.launch();
try {
  // ── 0. Preparación con comandos reales del API ──────────────────────────────────────────────────────────────────
  paso('0 · Preparación: 7 UP listas (Recepción → Coordinación → Técnico → Calidad) y envíos de Logística por API');
  const R = await login(browser, 'recepcion');
  const C = await login(browser, 'coordinador');
  const T = await login(browser, 'tecnico');
  const Q = await login(browser, 'calidad');
  const L = await login(browser, 'logistica');
  const D = await login(browser, 'finanzas');
  const recepcionId = ok(await R.api.get('/session')).user_id;
  // La recepción es global (DEC-CAP-66, 188): el contexto no lleva cliente; la orden se captura para CLN-003.
  const ctx = await q1(`SELECT oc.id AS context_id,cp.customer_id FROM order_contexts oc JOIN customer_profiles cp ON cp.laboratory_id=oc.laboratory_id
    WHERE oc.user_id=$1 AND oc.kind='lab_staff' AND oc.capture_duty='reception' AND cp.code='CLN-003'`, [recepcionId]);
  const dentista = (await q1('SELECT dentist_id FROM customer_dentists WHERE customer_id=$1 AND active ORDER BY dentist_id LIMIT 1', [ctx.customer_id])).dentist_id;
  const item = await q1(`SELECT i.id,i.category,i.current_version,v.unit,v.details_schema_version FROM catalog_items i
    JOIN catalog_item_versions v ON (v.laboratory_id,v.item_id,v.version)=(i.laboratory_id,i.id,i.current_version) WHERE v.display_name='Rebase de prótesis · EJEMPLO'`);
  const checklist = ok(await Q.api.get('/calidad/checklists')).items[0];
  async function upLista(etiqueta) {
    const alta = ok(await R.api.post('/orders', {contract_version: '2', customer_id: ctx.customer_id, context_id: ctx.context_id,
      header: {patient_reference: `Paciente cierre logística ${etiqueta} · SINTÉTICO`, requesting_dentist_id: dentista},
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
      materials_justification: 'Recorrido de cierre de Logística (sin materiales)'}));
    assert.equal(ins.status, 'lista');
    return {orderId, unitId, folio: d.folio, unitCode: d.units[0].code};
  }
  const up = {};
  for (const k of ['A', 'B', 'E1', 'E2', 'D', 'F1', 'F2']) up[k] = await upLista(k);
  log('UP listas:', Object.entries(up).map(([k, u]) => `${k}=${u.unitCode} (${u.folio})`).join(', '));

  const opciones = ok(await L.api.get('/logistica/opciones'));
  const hoy = opciones.today;
  const mensajero = opciones.couriers.find((c) => c.id === opciones.my_courier_id) ?? opciones.couriers[0];
  const envio = async (id) => ok(await L.api.get(`/logistica/envios/${id}`));
  const crearEnvio = async (unitIds) => ok(await L.api.post('/logistica/envios', {unit_ids: unitIds, window_date: hoy, window_start: '16:00', window_end: '18:00'}), 201);
  async function sellarYUbicar(shipmentId) {
    for (const {id} of (await envio(shipmentId)).packages) {
      let p = (await envio(shipmentId)).packages.find((x) => x.id === id);
      for (const pasoReceta of p.checklist.filter((i) => i.required && !i.done)) {
        ok(await L.api.post(`/logistica/bultos/${id}/receta`, {expected_revision: p.revision, item_id: pasoReceta.id, hecho: true}));
        p = (await envio(shipmentId)).packages.find((x) => x.id === id);
      }
      ok(await L.api.post(`/logistica/bultos/${id}/sello`, {expected_revision: p.revision}));
      p = (await envio(shipmentId)).packages.find((x) => x.id === id);
      const celda = ok(await L.api.get('/logistica/almacen')).celdas.find((c) => !c.blocked && c.packages.length < c.capacity);
      ok(await L.api.post(`/logistica/bultos/${id}/ubicacion`, {expected_revision: p.revision, cell_id: celda.id}));
    }
  }
  async function ruta(shipmentIds, {publicar = false} = {}) {
    const nueva = ok(await L.api.post('/logistica/rutas', {route_date: hoy, courier_staff_id: mensajero.id}), 201);
    for (const id of shipmentIds) ok(await L.api.post(`/logistica/envios/${id}/ruta`, {expected_revision: (await envio(id)).revision, route_id: nueva.route_id}));
    if (publicar) {
      const r = ok(await L.api.get('/logistica/rutas')).rutas.find((x) => x.id === nueva.route_id);
      ok(await L.api.post(`/logistica/rutas/${nueva.route_id}/publicacion`, {expected_revision: r.revision}));
    }
    return {id: nueva.route_id, code: nueva.route_code};
  }
  const cargar = async (id) => ok(await L.api.post(`/logistica/envios/${id}/carga`, {expected_revision: (await envio(id)).revision}));
  const rutaVigente = async (id) => ok(await L.api.get('/logistica/rutas')).rutas.find((x) => x.id === id);

  // Envío E (UP E1 y E2) con un segundo bulto para E2 (N:M), sin contenido ni peso: lo edita la interfaz.
  const crE = await crearEnvio([up.E1.unitId, up.E2.unitId]);
  const b2 = ok(await L.api.post(`/logistica/envios/${crE.shipment_id}/bultos`, {expected_revision: (await envio(crE.shipment_id)).revision, unit_ids: [up.E2.unitId]}), 201);
  const E = {id: crE.shipment_id, code: crE.shipment_code, b1: {id: crE.package_id, code: crE.package_code}, b2: {id: b2.package_id, code: b2.package_code}};
  // Envíos A y B (una UP cada uno) para la ruta de dos paradas; envío D (UP D) para la entrega duplicada.
  const crA = await crearEnvio([up.A.unitId]), crB = await crearEnvio([up.B.unitId]), crD = await crearEnvio([up.D.unitId]);
  const A = {id: crA.shipment_id, code: crA.shipment_code}, B = {id: crB.shipment_id, code: crB.shipment_code};
  const Dv = {id: crD.shipment_id, code: crD.shipment_code, packageId: crD.package_id};
  log('Envíos:', `E=${E.code} (${E.b1.code} con ${up.E1.unitCode}, ${E.b2.code} con ${up.E2.unitCode})`, `A=${A.code}`, `B=${B.code}`, `D=${Dv.code}`,
    '· mensajero', mensajero.name, '· fecha', hoy);

  // ── 1. Editar contenido/peso de un bulto creado (Envíos) ─────────────────────────────────────────────────
  paso('1 · Envíos → «Editar contenido y peso» (logistica)');
  const p = L.page;
  await modulo(p, 'Logística');
  await tab(p, 'envios');
  await p.getByTestId(`fila-envio-${E.code}`).click();
  const tarjetaE = p.getByTestId(`envio-${E.code}`);
  await tarjetaE.waitFor();
  const filaB2 = () => tarjetaE.getByTestId(`bulto-datos-${E.b2.code}`);
  await filaB2().getByText('Sin descripción').waitFor();
  await filaB2().getByTestId(`editar-bulto-${E.b2.code}`).click();
  const dlg = p.getByRole('dialog');
  const guardar = dlg.getByRole('button', {name: 'Guardar'});
  assert.equal(await guardar.isDisabled(), true, 'sin cambios no se envía (el servidor también lo rechaza)');
  assert.equal(ok(await L.api.post(`/logistica/bultos/${E.b2.id}/datos`, {expected_revision: '0'}), 400).code, 'DATOS_INVALIDOS');

  // 1a. Validaciones de la interfaz = esquema del servidor. El servidor valida el esquema ANTES de la revisión: con una
  // revisión vencida a propósito ('0'), 400 = el esquema rechaza y 409 REVISION_CAMBIO = el esquema acepta (sin cambiar nada).
  const veredicto = async (body) => {
    const r = await L.api.post(`/logistica/bultos/${E.b2.id}/datos`, {expected_revision: '0', ...body});
    assert.ok(r.status === 400 || (r.status === 409 && r.body.code === 'REVISION_CAMBIO'), JSON.stringify(r));
    return r.status === 400 ? 'rechaza' : 'acepta';
  };
  const PESOS = ['0.5', '0.001', '99999.999', '12', ' 0.250 ', '10.0', '0', '0.000', '-1', '1.2345', '123456', '1e3', '00.5', '.5', '0,5', 'abc', '5.'];
  const tablaPeso = [];
  for (const v of PESOS) {
    await dlg.getByTestId('bulto-peso').fill(v);
    const cliente = errorPeso(v) ? 'rechaza' : 'acepta';
    const ui = (await dlg.getByTestId('bulto-peso-error').count()) ? 'rechaza' : 'acepta';
    const servidor = await veredicto({weight_kg: v.trim()});
    tablaPeso.push(`«${v}» ui=${ui} servidor=${servidor}`);
    assert.equal(ui, cliente, `la interfaz muestra la regla de datosBulto.js para «${v}»`);
    assert.equal(servidor, cliente, `misma regla que el servidor para «${v}»`);
    if (cliente === 'rechaza') assert.equal(await guardar.isDisabled(), true, `«${v}» no se puede guardar`);
  }
  log('Peso (interfaz = servidor):', tablaPeso.join(' · '));
  const largo = 'x'.repeat(300);
  for (const [v, esperado] of [[largo, 'acepta'], [`${largo}x`, 'rechaza'], [`  ${largo}  `, 'acepta']]) {
    await dlg.getByTestId('bulto-contenido').fill(v);
    const ui = (await dlg.getByTestId('bulto-contenido-error').count()) ? 'rechaza' : 'acepta';
    assert.equal(ui, esperado, `contenido de ${v.length} caracteres`);
    assert.equal(errorContenido(v) ? 'rechaza' : 'acepta', esperado);
    assert.equal(await veredicto({description: v.trim()}), esperado, `servidor: contenido de ${v.trim().length} caracteres`);
  }
  // Vaciar un campo viaja como null (borrar) y el servidor lo admite; '' sin recortar no se envía nunca.
  assert.deepEqual(cambiosBulto({description: 'algo', weight_kg: '0.350'}, {contenido: '   ', peso: ''}), {description: null, weight_kg: null});
  assert.deepEqual(cambiosBulto({description: 'algo', weight_kg: '0.350'}, {contenido: ' algo ', peso: '0.35'}), {}, '0.35 = 0.350: sin cambios');
  assert.equal(await veredicto({description: null, weight_kg: null}), 'acepta');
  assert.equal(await veredicto({description: '   '}), 'rechaza');
  log('Contenido: 300 caracteres se acepta, 301 se rechaza (interfaz y servidor); vacío = null (borrar), aceptado por el servidor');

  // 1b. Guardar contenido y peso → base → recarga → persiste.
  const antes = await q1('SELECT revision::int AS rev FROM logistics_packages WHERE id=$1', [E.b2.id]);
  await dlg.getByTestId('bulto-contenido').fill('Corona de zirconia · estuche 2 (prueba UI)');
  await dlg.getByTestId('bulto-peso').fill('0.350');
  const r1 = respuesta(p, `/logistica/bultos/${E.b2.id}/datos`);
  await guardar.click();
  assert.equal((await r1).status(), 200);
  await toast(p, `${E.b2.code}: contenido y peso guardados`);
  await dlg.waitFor({state: 'hidden'});
  const g1 = await esperarFila(`SELECT description,weight_kg::text AS peso,revision::int AS rev FROM logistics_packages WHERE id=$1 AND weight_kg=0.350`, [E.b2.id]);
  assert.deepEqual(g1, {description: 'Corona de zirconia · estuche 2 (prueba UI)', peso: '0.350', rev: antes.rev + 1});
  const aud = await esperarFila(`SELECT a.action,u.display_name FROM audit_entries a JOIN users u ON u.id=a.actor_id
    WHERE a.entity='bulto' AND a.entity_id=$1 AND a.action='bulto_actualizado' ORDER BY a.occurred_at DESC LIMIT 1`, [E.b2.id]);
  log('BD:', E.b2.code, `contenido «${g1.description}», ${g1.peso} kg, revisión ${antes.rev}→${g1.rev}; auditoría ${aud.action} por ${aud.display_name}`);
  await foto(p, 'c01-bulto-editado');
  await p.reload();
  await modulo(p, 'Logística');
  // Recargar conserva el envío abierto (registro= en la dirección): la página del envío vuelve sola, sin pasar por la lista.
  await p.getByTestId(`envio-${E.code}`).waitFor();
  await filaB2().getByText('Corona de zirconia · estuche 2 (prueba UI) · 0.350 kg').waitFor();
  log('Recarga: el Consolidador muestra el contenido y el peso guardados');

  // 1c. 409 REVISION_CAMBIO: otro canal cambia el bulto con el formulario abierto; el envío vencido se rechaza y se ve.
  await filaB2().getByTestId(`editar-bulto-${E.b2.code}`).click();
  const vigente = (await envio(E.id)).packages.find((x) => x.id === E.b2.id);
  ok(await L.api.post(`/logistica/bultos/${E.b2.id}/datos`, {expected_revision: vigente.revision, weight_kg: '0.400'}));
  await dlg.getByTestId('bulto-peso').fill('0.375');
  const r2 = respuesta(p, `/logistica/bultos/${E.b2.id}/datos`);
  await guardar.click();
  const r409 = await r2;
  assert.equal(r409.status(), 409);
  assert.equal((await r409.json()).code, 'REVISION_CAMBIO');
  await toast(p, 'El registro cambió mientras preparabas la acción');
  await p.locator('[data-sonner-toast]').filter({hasText: 'Se recargó la vista con los datos vigentes'}).first().waitFor();
  await dlg.waitFor({state: 'hidden'});
  await filaB2().getByText('Corona de zirconia · estuche 2 (prueba UI) · 0.400 kg').waitFor();
  const op409 = await q1('SELECT status,http_status,result->>\'code\' AS code FROM operations WHERE operation_id=$1', [r409.request().headers()['idempotency-key']]);
  assert.deepEqual(op409, {status: 'rejected', http_status: 409, code: 'REVISION_CAMBIO'});
  assert.equal((await q1('SELECT weight_kg::text AS peso FROM logistics_packages WHERE id=$1', [E.b2.id])).peso, '0.400', 'el envío vencido no cambió nada');
  log('409 REVISION_CAMBIO visible («El registro cambió mientras preparabas la acción»); el formulario se cierra, la vista muestra 0.400 kg;',
    'BD: operación rechazada 409 y peso 0.400 (no 0.375)');
  await foto(p, 'c02-bulto-conflicto');

  // 1d. Reabrir con el dato vigente y vaciar el peso (null).
  await filaB2().getByTestId(`editar-bulto-${E.b2.code}`).click();
  assert.equal(await dlg.getByTestId('bulto-peso').inputValue(), '0.400');
  await dlg.getByTestId('bulto-peso').fill('');
  const r3 = respuesta(p, `/logistica/bultos/${E.b2.id}/datos`);
  await guardar.click();
  assert.equal((await r3).status(), 200);
  await dlg.waitFor({state: 'hidden'});
  await esperarFila("SELECT 1 AS ok FROM logistics_packages WHERE id=$1 AND weight_kg IS NULL AND description='Corona de zirconia · estuche 2 (prueba UI)'", [E.b2.id]);
  await filaB2().getByText('Corona de zirconia · estuche 2 (prueba UI)', {exact: true}).waitFor();
  log('BD: peso vaciado desde la interfaz → weight_kg NULL (contenido intacto)');

  // Finanzas (sin logistica.operar): ve el bulto pero no la acción; el servidor responde 403 y nada cambia.
  const d = D.page;
  await modulo(d, 'Logística');
  // Solo lectura (sustituye a la insignia «Solo lectura», retirada en el rediseño): «Nueva ruta» queda deshabilitada.
  await tab(d, 'rutas');
  assert.equal(await d.getByTestId('nueva-ruta').isDisabled(), true, 'finanzas no puede crear rutas');
  await tab(d, 'envios');
  await d.getByTestId(`fila-envio-${E.code}`).click();
  const tarjetaEd = d.getByTestId(`envio-${E.code}`);
  await tarjetaEd.waitFor();
  await tarjetaEd.getByTestId(`bulto-datos-${E.b2.code}`).getByText('Corona de zirconia · estuche 2 (prueba UI)', {exact: true}).waitFor();
  assert.equal(await tarjetaEd.locator('[data-testid^="editar-bulto-"]').count(), 0);
  assert.equal(await tarjetaEd.locator('button', {hasText: 'Editar contenido y peso'}).count(), 0);
  const revB2 = (await envio(E.id)).packages.find((x) => x.id === E.b2.id).revision;
  assert.equal((await D.api.post(`/logistica/bultos/${E.b2.id}/datos`, {expected_revision: revB2, weight_kg: '0.300'})).status, 403);
  assert.equal((await q1('SELECT weight_kg FROM logistics_packages WHERE id=$1', [E.b2.id])).weight_kg, null);
  log('Finanzas: Envíos sin «Editar contenido y peso»; POST /logistica/bultos/:id/datos → 403; BD sin cambio');
  await foto(d, 'c03-finanzas-envios');

  // ── 2. Ordenar paradas (Rutas) ──────────────────────────────────────────────────────────────────────────────
  paso('2 · Rutas → ruta con 2 envíos → ordenar paradas (logistica)');
  await sellarYUbicar(A.id);
  await sellarYUbicar(B.id);
  const R1 = await ruta([A.id, B.id]);
  const secuencia = async () => (await qn('SELECT code,stop_sequence FROM logistics_shipments WHERE route_id=$1 ORDER BY stop_sequence', [R1.id])).map((x) => `${x.stop_sequence}:${x.code}`);
  assert.deepEqual(await secuencia(), [`1:${A.code}`, `2:${B.code}`]);
  await tab(p, 'rutas');
  await opcion(p, p.getByTestId('ruta-selector'), new RegExp(`^${R1.code}`));
  const tarjetaR1 = () => p.getByTestId(`ruta-${R1.code}`);
  const ordenUI = async (page, code) => page.getByTestId(`ruta-${code}`).locator('[data-testid^="orden-parada-"]')
    .evaluateAll((els) => els.map((e) => e.dataset.testid.replace('orden-parada-', '')));
  assert.deepEqual(await ordenUI(p, R1.code), [A.code, B.code]);
  const revRuta = (await q1('SELECT revision::int AS rev FROM logistics_routes WHERE id=$1', [R1.id])).rev;
  const r4 = respuesta(p, `/logistica/rutas/${R1.id}/secuencia`);
  await tarjetaR1().getByTestId(`bajar-${A.code}`).click();
  assert.equal((await r4).status(), 200);
  await toast(p, `${A.code} pasa a la parada 2 de ${R1.code}`);
  for (let i = 0; i < 100 && (await secuencia()).join() !== [`1:${B.code}`, `2:${A.code}`].join(); i++) await new Promise((ok2) => setTimeout(ok2, 100));
  assert.deepEqual(await secuencia(), [`1:${B.code}`, `2:${A.code}`]);
  assert.equal((await q1('SELECT revision::int AS rev FROM logistics_routes WHERE id=$1', [R1.id])).rev, revRuta + 1);
  await foto(p, 'c04-paradas-ordenadas');
  await p.reload();
  await modulo(p, 'Logística');
  await tab(p, 'rutas');
  await opcion(p, p.getByTestId('ruta-selector'), new RegExp(`^${R1.code}`));
  await tarjetaR1().getByTestId(`orden-parada-${B.code}`).waitFor();
  assert.deepEqual(await ordenUI(p, R1.code), [B.code, A.code]);
  assert.deepEqual(await secuencia(), [`1:${B.code}`, `2:${A.code}`]);
  log('BD:', R1.code, 'stop_sequence', (await secuencia()).join(', '), `(revisión de la ruta ${revRuta}→${revRuta + 1}); tras recargar, Rutas muestra ${B.code}, ${A.code}`);
  // Finanzas: ve la secuencia sin flechas; el servidor responde 403 y la secuencia no cambia.
  await tab(d, 'rutas');
  await opcion(d, d.getByTestId('ruta-selector'), new RegExp(`^${R1.code}`));
  await d.getByTestId(`ruta-${R1.code}`).getByTestId(`orden-parada-${B.code}`).waitFor();
  assert.deepEqual(await ordenUI(d, R1.code), [B.code, A.code]);
  assert.equal(await d.getByTestId(`ruta-${R1.code}`).locator('[data-testid^="subir-"], [data-testid^="bajar-"], button[aria-label^="Subir"], button[aria-label^="Bajar"]').count(), 0);
  assert.equal((await D.api.post(`/logistica/rutas/${R1.id}/secuencia`, {expected_revision: (await rutaVigente(R1.id)).revision, shipment_ids: [A.id, B.id]})).status, 403);
  assert.deepEqual(await secuencia(), [`1:${B.code}`, `2:${A.code}`]);
  log('Finanzas: Rutas muestra la secuencia sin flechas; POST /logistica/rutas/:id/secuencia → 403; BD sin cambio');
  await foto(d, 'c05-finanzas-rutas');

  // ── 3. Entrega parcial (Entregas) ─────────────────────────────────────────────────────────────────────────────
  paso('3 · Entregas → envío con 2 bultos: entrega parcial y luego completa (logistica)');
  await sellarYUbicar(E.id);
  const R2 = await ruta([E.id], {publicar: true});
  const carga = await cargar(E.id);
  assert.deepEqual([...carga.packages].sort(), [E.b1.code, E.b2.code].sort());
  await tab(p, 'entregas');
  const paradaE = p.getByTestId(`parada-${E.code}`);
  // IMP-08 (bloque G): con la entrega parcial apagada (logistica.entrega), el diálogo no deja desmarcar bultos: van todos
  // marcados y deshabilitados, con el motivo a la vista. Después se restaura la configuración de ejemplo y se sigue igual.
  const entregaCfg = ok(await L.api.get('/configuracion/ajustes/logistica.entrega'));
  ok(await L.api.post('/configuracion/ajustes/logistica.entrega', {expected_revision: entregaCfg.revision,
    payload: {...entregaCfg.payload, permitir_entrega_parcial: false}, reason: 'Recorrido: sin entregas parciales'}));
  await p.reload();
  await modulo(p, 'Logística');
  await tab(p, 'entregas');
  await paradaE.getByTestId(`entregar-${E.code}`).click();
  for (const b of [E.b1, E.b2]) {
    const casilla = p.getByTestId(`entrega-bulto-${b.code}`);
    assert.deepEqual([await casilla.getAttribute('data-state'), await casilla.isDisabled()], ['checked', true], `${b.code} marcado y sin poder desmarcarse`);
  }
  await p.getByText('Se entregan todos los bultos.').waitFor();
  await p.keyboard.press('Escape');
  const entregaSin = ok(await L.api.get('/configuracion/ajustes/logistica.entrega'));
  ok(await L.api.post('/configuracion/ajustes/logistica.entrega', {expected_revision: entregaSin.revision, payload: entregaCfg.payload,
    reason: 'Recorrido: restaurar entregas parciales'}));
  log('Sin entrega parcial: el diálogo deja los bultos marcados y deshabilitados (IMP-08); configuración restaurada');
  await p.reload();
  await modulo(p, 'Logística');
  await tab(p, 'entregas');
  await paradaE.getByTestId(`entregar-${E.code}`).click();
  const confirmar = p.getByTestId('entrega-confirmar');
  assert.equal(await confirmar.isDisabled(), true, 'sin quién recibe no se confirma');
  await p.getByTestId('entrega-recibe').fill('Lic. Marta Díaz (recepción, prueba UI)');
  assert.equal(await confirmar.isDisabled(), true, 'la configuración de ejemplo exige evidencia: sin foto o firma no se confirma');
  await p.getByTestId('entrega-evidencia').setInputFiles(firma);
  await toast(p, `Foto adjunta a ${E.code}`);
  await p.getByTestId(`entrega-bulto-${E.b2.code}`).click();
  assert.equal(await p.getByTestId(`entrega-bulto-${E.b2.code}`).getAttribute('data-state'), 'unchecked');
  assert.equal(await p.getByTestId(`entrega-bulto-${E.b1.code}`).getAttribute('data-state'), 'checked');
  await foto(p, 'c06-entrega-parcial');
  const r5 = respuesta(p, `/logistica/envios/${E.id}/entrega`);
  await confirmar.click();
  const r5b = await r5;
  assert.equal(r5b.status(), 200);
  assert.deepEqual(JSON.parse(r5b.request().postData()).package_ids, [E.b1.id], 'la interfaz envía solo el bulto marcado');
  await toast(p, 'Entrega confirmada');
  const acuse1 = await esperarFila(`SELECT d.id,d.code,d.status,d.packages_count,d.delivered_count,d.returned_count,d.received_by,s.status AS envio
    FROM logistics_dispatches d JOIN logistics_shipments s ON s.id=d.shipment_id WHERE d.shipment_id=$1 AND d.delivered_count=1`, [E.id]);
  const {id: _acuseId, code: _acuseCode, ...estadoAcuse1} = acuse1;
  assert.deepEqual(estadoAcuse1, {status: 'parcial', packages_count: 2, delivered_count: 1, returned_count: 0,
    received_by: 'Lic. Marta Díaz (recepción, prueba UI)', envio: 'en_ruta'});
  const bultosE = async () => Object.fromEntries((await qn('SELECT code,status FROM logistics_packages WHERE shipment_id=$1', [E.id])).map((x) => [x.code, x.status]));
  const upsE = async () => Object.fromEntries((await qn('SELECT code,status FROM production_units WHERE id=ANY($1::uuid[])', [[up.E1.unitId, up.E2.unitId]])).map((x) => [x.code, x.status]));
  assert.deepEqual(await bultosE(), {[E.b1.code]: 'entregado', [E.b2.code]: 'en_ruta'});
  assert.deepEqual(await upsE(), {[up.E1.unitCode]: 'entregada', [up.E2.unitCode]: 'lista'});
  const entregasE = async () => (await qn(`SELECT oa.folio,d.source,d.received_by,(x.dispatch_id IS NOT NULL) AS ligada FROM order_deliveries d
    JOIN order_admin oa ON oa.order_id=d.order_id LEFT JOIN logistics_dispatch_deliveries x ON x.delivery_id=d.id AND x.dispatch_id=$2
    WHERE d.order_id=ANY($1::uuid[]) ORDER BY oa.folio`, [[up.E1.orderId, up.E2.orderId], acuse1.id]));
  assert.deepEqual(await entregasE(), [{folio: up.E1.folio, source: 'logistica', received_by: 'Lic. Marta Díaz (recepción, prueba UI)', ligada: true}]);
  const custB1 = await q1('SELECT type,custodian_kind,received_by FROM logistics_custody_events WHERE package_id=$1 ORDER BY seq DESC LIMIT 1', [E.b1.id]);
  assert.deepEqual(custB1, {type: 'entregado', custodian_kind: 'cliente', received_by: 'Lic. Marta Díaz (recepción, prueba UI)'});
  log('BD: acuse', acuse1.code, 'parcial 1/2;', E.b1.code, 'entregado y', E.b2.code, 'en ruta;', up.E1.unitCode, 'entregada y', up.E2.unitCode, 'lista;',
    `una entrega (${up.E1.folio}, origen logistica) ligada al acuse; custodia de ${E.b1.code}: entregado al cliente; envío sigue en ruta`);
  await p.reload();
  await modulo(p, 'Logística');
  await tab(p, 'entregas');
  await paradaE.getByText('Entrega parcial', {exact: true}).waitFor();
  await paradaE.getByText('2 bultos · 1 entregados').waitFor();
  log('Recarga: la parada', E.code, 'muestra «Entrega parcial» y «2 bultos · 1 entregados»');
  await foto(p, 'c07-parada-parcial');
  // Finanzas: ve la parada sin «Entregar» (ni cargar, incidencia o «No entregado»); el servidor responde 403.
  await tab(d, 'entregas');
  await opcion(d, d.getByTestId('mensajero-selector'), mensajero.name);
  const paradaEd = d.getByTestId(`parada-${E.code}`);
  await paradaEd.getByText('Entrega parcial', {exact: true}).waitFor();
  // Se espera a que la lista del selector se cierre (y la página vuelva a ser accesible) antes de contar botones en el DOM.
  await d.getByRole('listbox').waitFor({state: 'detached'});
  // «Navegar» se retiró del rediseño (SPEC-LOGISTICA D-L7): la dirección y la ventana quedan a la vista.
  await paradaEd.getByText(/\d{2}:\d{2}–\d{2}:\d{2}|sin ventana/).waitFor();
  assert.equal(await paradaEd.getByRole('button', {name: 'Navegar'}).count(), 0, 'sin botón «Navegar»');
  for (const nombre of ['Entregar', 'Cargar', 'Incidencia', 'No entregado']) assert.equal(await paradaEd.locator('button', {hasText: nombre}).count(), 0, nombre);
  assert.equal(await paradaEd.locator(`[data-testid="entregar-${E.code}"], [data-testid="escanear-${E.code}"], [data-testid="devolver-${E.code}"]`).count(), 0);
  const revE = (await envio(E.id)).revision;
  assert.equal((await D.api.post(`/logistica/envios/${E.id}/entrega`, {expected_revision: revE, received_by: 'Finanzas (prueba)', package_ids: [E.b2.id]})).status, 403);
  assert.equal((await envio(E.id)).revision, revE);
  assert.deepEqual(await bultosE(), {[E.b1.code]: 'entregado', [E.b2.code]: 'en_ruta'});
  log('Finanzas: Entregas muestra la parada (sin acciones); POST /logistica/envios/:id/entrega con package_ids → 403; BD sin cambio');
  await foto(d, 'c08-finanzas-entregas');
  // Completar la entrega: solo queda el segundo bulto en ruta; una foto no sirve para dos marcas (DV-1202-01): la parcial ya consumió la suya y la entrega del resto pide otra.
  await paradaE.getByTestId(`entregar-${E.code}`).click();
  assert.deepEqual(await p.locator('[data-testid^="entrega-bulto-"]').evaluateAll((els) => els.map((e) => e.dataset.testid)), [`entrega-bulto-${E.b2.code}`]);
  await p.getByTestId('entrega-recibe').fill('Lic. Marta Díaz (recepción, prueba UI)');
  assert.equal(await p.getByTestId('entrega-confirmar').isDisabled(), true, 'la foto de la parcial ya se usó: sin foto nueva no se confirma el resto');
  await p.getByTestId('entrega-evidencia').setInputFiles(firma);
  await toast(p, `Foto adjunta a ${E.code}`);
  await p.waitForFunction(() => { const b = document.querySelector('[data-testid="entrega-confirmar"]'); return b && !b.disabled; });
  const r6 = respuesta(p, `/logistica/envios/${E.id}/entrega`);
  await confirmar.click();
  assert.equal((await r6).status(), 200);
  const acuse2 = await esperarFila("SELECT status,delivered_count,returned_count,packages_count FROM logistics_dispatches WHERE id=$1 AND delivered_count=2", [acuse1.id]);
  assert.deepEqual(acuse2, {status: 'entregado', delivered_count: 2, returned_count: 0, packages_count: 2});
  assert.deepEqual(await bultosE(), {[E.b1.code]: 'entregado', [E.b2.code]: 'entregado'});
  assert.deepEqual(await upsE(), {[up.E1.unitCode]: 'entregada', [up.E2.unitCode]: 'entregada'});
  assert.equal((await q1('SELECT status FROM logistics_shipments WHERE id=$1', [E.id])).status, 'entregada');
  assert.deepEqual((await entregasE()).map((x) => [x.folio, x.source, x.ligada]), [[up.E1.folio, 'logistica', true], [up.E2.folio, 'logistica', true]].sort());
  log('BD: acuse', acuse1.code, 'entregado 2/2; ambos bultos entregados; ambas UP entregadas; envío entregado; dos entregas de origen logistica ligadas al acuse');
  // Acuses: el acuse cuadra (2 entregados + 0 devueltos = 2 cargados) y se cierra.
  await tab(p, 'acuses');
  await p.getByTestId(`cerrar-${acuse1.code}`).click();
  await p.getByTestId('confirmar-si').click(); // H-116: confirmación antes de ejecutar
  await esperarFila('SELECT 1 AS ok FROM logistics_dispatches WHERE id=$1 AND closed_at IS NOT NULL', [acuse1.id]);
  log('BD: acuse', acuse1.code, 'cerrado desde Acuses («Cerrar acuse»)');
  void R2;

  // ── 3b. Entregas: una foto no sirve para dos marcas (DV-1202-01) ───────────────────────────────────────────────
  paso('3b · Parcial con foto → Entregas · «No entregado»: «Registrar devolución» pide una foto nueva (logistica)');
  const crF = await crearEnvio([up.F1.unitId, up.F2.unitId]);
  const bF2 = ok(await L.api.post(`/logistica/envios/${crF.shipment_id}/bultos`, {expected_revision: (await envio(crF.shipment_id)).revision, unit_ids: [up.F2.unitId]}), 201);
  const F = {id: crF.shipment_id, code: crF.shipment_code, b1: {id: crF.package_id, code: crF.package_code}, b2: {id: bF2.package_id, code: bF2.package_code}};
  await sellarYUbicar(F.id);
  await ruta([F.id], {publicar: true});
  await cargar(F.id);
  await p.reload();
  await modulo(p, 'Logística');
  await tab(p, 'entregas');
  const paradaF = p.getByTestId(`parada-${F.code}`);
  await paradaF.getByTestId(`entregar-${F.code}`).click();
  await p.getByTestId('entrega-recibe').fill('Lic. Marta Díaz (recepción, prueba UI)');
  await p.getByTestId('entrega-evidencia').setInputFiles(firma);
  await toast(p, `Foto adjunta a ${F.code}`);
  await p.getByTestId(`entrega-bulto-${F.b2.code}`).click();
  const rF = respuesta(p, `/logistica/envios/${F.id}/entrega`);
  await p.getByTestId('entrega-confirmar').click();
  assert.equal((await rF).status(), 200);
  await toast(p, 'Entrega confirmada');
  const acuseF = await esperarFila("SELECT id,code FROM logistics_dispatches WHERE shipment_id=$1 AND status='parcial'", [F.id]);
  // La parcial consumió su foto: la insignia de «fotos sin usar» ya no aparece en la parada.
  await paradaF.getByText('2 bultos · 1 entregados').waitFor();
  assert.equal(await paradaF.getByText(/foto\(s\) sin usar/).count(), 0, 'tras la parcial no quedan fotos sin usar');
  // La devolución ya no se hace desde el acuse: «No entregado» vive en la parada de Entregas.
  await paradaF.getByTestId(`devolver-${F.code}`).click();
  const dF = p.getByRole('dialog');
  await dF.locator('textarea').fill('Consultorio sin personal para el segundo bulto (prueba UI)');
  await dF.getByText('0 foto(s) nueva(s) sin usar').waitFor();
  assert.equal(await dF.getByRole('button', {name: 'Registrar devolución', exact: true}).isDisabled(), true, 'con motivo pero sin foto nueva no se registra la devolución');
  await foto(p, 'c11-entregas-sin-foto-nueva');
  await dF.getByTestId('devolucion-evidencia').setInputFiles(firma);
  await toast(p, `Foto adjunta a ${F.code}`);
  await dF.getByText('1 foto(s) nueva(s) sin usar').waitFor();
  await p.waitForFunction(() => { const b = [...document.querySelectorAll('[role="dialog"] button')].find((x) => x.textContent.trim() === 'Registrar devolución'); return b && !b.disabled; });
  await dF.getByRole('button', {name: 'Registrar devolución', exact: true}).click();
  await dF.waitFor({state: 'hidden'});
  const devF = await esperarFila(`SELECT d.delivered_count,d.returned_count FROM logistics_dispatches d WHERE d.id=$1 AND d.returned_count=1`, [acuseF.id]);
  assert.deepEqual(devF, {delivered_count: 1, returned_count: 1});
  log('Entregas · «No entregado»:', acuseF.code, 'tras una parcial con foto, «Registrar devolución» queda apagada («0 foto(s) nueva(s) sin usar») hasta subir una foto nueva; luego registra la devolución');

  // ── 4. Entrega duplicada tablero ↔ Logística ───────────────────────────────────────────────────────────────────
  paso('4 · Entrega duplicada: el tablero rechaza (409) la UP de un envío vigente; Logística entrega una sola vez');
  const sinEntregas = async () => (await q1('SELECT count(*)::int AS n FROM order_deliveries WHERE order_id=$1', [up.D.orderId])).n;
  // 4a. Órdenes (coordinador) con el envío ABIERTO. El tablero relee su modelo cada 60 s: se recarga para verlo ya.
  const c = C.page;
  await c.reload();
  await modulo(c, 'Órdenes de trabajo');
  await c.getByPlaceholder(BUSCAR_ORDENES).fill(up.D.folio);
  await c.locator('table tbody tr').first().click();
  await c.getByRole('dialog').getByRole('button', {name: /^Entregar \(1\)/}).click();
  await c.getByPlaceholder('Nombre de quien recibe').fill('Mostrador (prueba UI)');
  const r7 = respuesta(c, `/tablero/ordenes/${up.D.orderId}/entrega`);
  await c.getByRole('button', {name: 'Registrar entrega'}).click();
  const r7b = await r7;
  assert.equal(r7b.status(), 409);
  assert.equal((await r7b.json()).code, 'UNIDAD_EN_ENVIO_LOGISTICO');
  await toast(c, `${up.D.unitCode} está en ${Dv.code}`); // AUD-123: sin el código a la vista
  await foto(c, 'c09-ordenes-409');
  assert.deepEqual(await q1('SELECT status,result->>\'code\' AS code,http_status FROM operations WHERE operation_id=$1', [r7b.request().headers()['idempotency-key']]),
    {status: 'rejected', code: 'UNIDAD_EN_ENVIO_LOGISTICO', http_status: 409});
  assert.equal((await q1('SELECT status FROM production_units WHERE id=$1', [up.D.unitId])).status, 'lista');
  assert.equal(await sinEntregas(), 0);
  log('Órdenes (coordinador):', `«Entregar» ${up.D.folio} → 409 visible «${up.D.unitCode} está en ${Dv.code}» (código UNIDAD_EN_ENVIO_LOGISTICO en la respuesta);`,
    'BD: operación rechazada, UP lista, 0 entregas');
  // 4b. Producción (logistica) con el envío EN RUTA.
  await sellarYUbicar(Dv.id);
  const R3 = await ruta([Dv.id], {publicar: true});
  await cargar(Dv.id);
  await p.reload();
  await modulo(p, 'Producción');
  await p.locator(`article[aria-label="Unidad de Producción ${up.D.unitCode}"]`).getByRole('button', {name: 'Entregar'}).click();
  await p.getByPlaceholder('Nombre de quien recibe').fill('Mostrador (prueba UI, Producción)');
  const r8 = respuesta(p, `/tablero/ordenes/${up.D.orderId}/entrega`);
  await p.getByRole('button', {name: 'Registrar entrega'}).click();
  const r8b = await r8;
  assert.equal(r8b.status(), 409);
  assert.equal((await r8b.json()).code, 'UNIDAD_EN_ENVIO_LOGISTICO');
  await toast(p, `${up.D.unitCode} está en ${Dv.code}`); // AUD-123: sin el código a la vista
  await foto(p, 'c10-produccion-409');
  assert.equal((await q1('SELECT status FROM production_units WHERE id=$1', [up.D.unitId])).status, 'lista');
  assert.equal(await sinEntregas(), 0);
  log('Producción (logistica):', `«Entregar» ${up.D.unitCode} con el envío en ruta (${R3.code}) → 409 visible; BD: UP lista, 0 entregas`);
  // 4c. Logística entrega (Entregas, con evidencia) → una sola entrega registrada.
  await modulo(p, 'Logística');
  await tab(p, 'entregas');
  const paradaD = p.getByTestId(`parada-${Dv.code}`);
  await paradaD.getByTestId(`entregar-${Dv.code}`).click();
  await p.getByTestId('entrega-recibe').fill('Dra. Laura Ríos (prueba UI)');
  await p.getByTestId('entrega-evidencia').setInputFiles(firma);
  await toast(p, `Foto adjunta a ${Dv.code}`);
  const r9 = respuesta(p, `/logistica/envios/${Dv.id}/entrega`);
  await confirmar.click();
  const r9b = await r9;
  assert.equal(r9b.status(), 200);
  assert.deepEqual((await r9b.json()).skipped_units, []);
  await toast(p, `${up.D.folio} entregada(s)`);
  const unica = await esperarFila(`SELECT count(*)::int AS n,min(d.source) AS source,min(d.received_by) AS recibe,bool_and(x.delivery_id IS NOT NULL) AS ligada
    FROM order_deliveries d LEFT JOIN logistics_dispatch_deliveries x ON x.delivery_id=d.id WHERE d.order_id=$1 HAVING count(*)>0`, [up.D.orderId]);
  assert.deepEqual(unica, {n: 1, source: 'logistica', recibe: 'Dra. Laura Ríos (prueba UI)', ligada: true});
  assert.equal((await q1('SELECT status FROM production_units WHERE id=$1', [up.D.unitId])).status, 'entregada');
  assert.ok((await q1('SELECT delivered_at FROM order_admin WHERE order_id=$1', [up.D.orderId])).delivered_at);
  log('BD:', up.D.folio, 'una sola entrega (origen logistica, recibe Dra. Laura Ríos) ligada al acuse; UP entregada; orden entregada');
  // El tablero ya no ofrece «Entregar» para esa orden (no quedan UP listas).
  await c.reload();
  await modulo(c, 'Órdenes de trabajo');
  await c.getByPlaceholder(BUSCAR_ORDENES).fill(up.D.folio);
  // Recargar conserva el registro de la dirección (Fase 1): el panel de la orden que se abrió antes puede volver abierto solo y su
  // fondo tapa la lista; si no volvió, se abre desde la lista.
  const panelOrden = c.getByRole('dialog').filter({hasText: up.D.folio});
  if (!(await panelOrden.first().waitFor({timeout: 8000}).then(() => true, () => false))) await c.locator('table tbody tr').first().click();
  await c.getByRole('dialog').getByText(up.D.folio).first().waitFor();
  assert.equal(await c.getByRole('dialog').getByRole('button', {name: /^Entregar/}).count(), 0);
  log('Órdenes (coordinador): tras la entrega de Logística la orden ya no ofrece «Entregar»');

  // ── Cierre ─────────────────────────────────────────────────────────────────────────────────────────────────────
  // Limpieza (por API): la ruta borrador de dos paradas se cancela y sus envíos también (liberan sus celdas), así la base
  // puede reutilizarse (--conservar) sin agotar las celdas del almacén de salida.
  ok(await L.api.post(`/logistica/rutas/${R1.id}/cancelacion`, {expected_revision: (await rutaVigente(R1.id)).revision, motivo: 'Limpieza del recorrido de cierre'}));
  for (const id of [A.id, B.id]) ok(await L.api.post(`/logistica/envios/${id}/cancelacion`, {expected_revision: (await envio(id)).revision, motivo: 'Limpieza del recorrido de cierre'}));
  const esperados = [
    {usuario: 'logistica', status: 409, ruta: `/api/v1/logistica/bultos/${E.b2.id}/datos`, code: 'REVISION_CAMBIO'},
    {usuario: 'coordinador', status: 409, ruta: `/api/v1/tablero/ordenes/${up.D.orderId}/entrega`, code: 'UNIDAD_EN_ENVIO_LOGISTICO'},
    {usuario: 'logistica', status: 409, ruta: `/api/v1/tablero/ordenes/${up.D.orderId}/entrega`, code: 'UNIDAD_EN_ENVIO_LOGISTICO'},
  ];
  const clave = (x) => `${x.usuario} ${x.status} ${x.ruta} ${x.code}`;
  const vistos = rechazos.map(clave).sort(), previstos = esperados.map(clave).sort();
  if (errores.length) { console.log(errores.join('\n')); throw new Error(`${errores.length} error(es) de página o consola`); }
  assert.deepEqual(vistos, previstos, 'las páginas solo recibieron los rechazos que la prueba provoca');
  for (const s of [R, C, T, Q, L, D]) await s.context.close();
  console.log('\nSin errores de página ni de consola en las 6 sesiones; las páginas solo recibieron los 3 rechazos provocados',
    '(409 REVISION_CAMBIO y 2 × 409 UNIDAD_EN_ENVIO_LOGISTICO).');
  console.log('CIERRE LOGÍSTICA OK');
} catch (e) {
  // Diagnóstico: captura de cada sesión abierta y los rechazos vistos hasta el fallo.
  const dir = shots ?? mkdtempSync(join(tmpdir(), 'logistica-cierre-fallo-'));
  let i = 0;
  for (const cx of browser.contexts()) for (const pg2 of cx.pages()) await pg2.screenshot({path: join(dir, `fallo-${++i}.png`)}).catch(() => {});
  console.log(`Fallo: ${i} captura(s) en ${dir}; rechazos vistos: ${JSON.stringify(rechazos)}`);
  throw e;
} finally {
  await browser.close();
  await db.end();
}
