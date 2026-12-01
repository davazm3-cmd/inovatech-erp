import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner, sesion, nuevaApp, cliente, capturarOrden, aprobarOrden, config} from './helpers.js';
import {createDispatcher} from '../src/dispatcher.js';
import {stateTokenSql} from '../src/event-queries.js';
import {auditarInventario} from '../src/dominio/consistencia-inventario.js';
import {poolRuntime} from '../src/conexiones.js';

// Etapa 2 de la auditoría técnica del 2026-10-06 («demanda y cuarentena»), sobre PostgreSQL real con los comandos reales:
//  · H-04 (DAT-01, ARQ-01; AUD-01 de David): la cantidad de un trabajo admite como máximo dos decimales y hasta 8 enteros; lo
//    demás se rechaza con 422 en la captura y en la corrección. La demanda congelada se normaliza a escala 4: el evento se
//    publica y la reserva coincide con la demanda.
//  · H-13 (FUN-01, ARQ-04): el recorrido (f) del agente 6. Mientras la demanda sigue en cuarentena, el tablero no dice «sin
//    demanda» y Calidad exige justificación; al resolverla después de entregar, el consumidor no reserva para el trabajo
//    entregado. El estimado D20 aplica la resolución autorizada (definición única de la demanda vigente, migración 055).
//  · H-14 (TRX-06, FUN-22): un error pasajero (lock_timeout real de PostgreSQL) nunca lleva a la cuarentena; un evento en
//    cuarentena por otro error se reintenta desde la API (con motivo y bitácora) y se publica; al entrar en cuarentena se avisa
//    a quien puede resolverla.
// Única escritura del dueño fuera de la base de pruebas habitual: una variante crítica SIN receta (no hay alta de variantes
// por API; mismo fixture que tests/erp-cuarentena-resolucion.e2e.mjs y el recorrido del agente 6).
let app, http, runtime;
const S = {};
const lab = config.labId;
const sufijo = randomUUID().slice(0, 6).toUpperCase();
let seq = 0;
const ZIRCONIO = 'Corona de zirconio · EJEMPLO';

before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  runtime = poolRuntime(config, {max: 4});
  for (const u of ['recepcion', 'coordinador', 'tecnico', 'calidad', 'almacen', 'logistica', 'admin']) S[u] = await sesion(u);
});
after(async () => {await app.close(); await runtime.end(); await owner.end();});

// ── Utilidades ─────────────────────────────────────────────────────────────────────────────────────────────────────
const paciente = p => `${p} ${sufijo}-${++seq} · SINTÉTICO`;
const q1 = async (sql, p = []) => (await owner.query(sql, p)).rows[0];
const qa = async (sql, p = []) => (await owner.query(sql, p)).rows;
const eventosDe = orderId => qa(`SELECT e.id,e.content,e.published_at,e.quarantined_at,e.attempt_count,e.last_error,e.next_attempt_at,d.outcome FROM business_events e
  LEFT JOIN event_deliveries d ON (d.laboratory_id,d.event_id)=(e.laboratory_id,e.id) WHERE e.laboratory_id=$1 AND e.order_id=$2 AND e.type='orden_enviada' ORDER BY e.sequence`,
[lab, orderId]);
const evento = id => q1('SELECT * FROM business_events WHERE laboratory_id=$1 AND id=$2', [lab, id]);
const reservasDe = orderId => qa(`SELECT s.code,r.status,r.quantity::text AS quantity,r.source_event_id,r.work_id FROM stock_reservations r
  JOIN skus s ON (s.laboratory_id,s.id)=(r.laboratory_id,r.sku_id) WHERE r.laboratory_id=$1 AND r.order_id=$2 ORDER BY s.code,r.created_at`, [lab, orderId]);
const lineasDe = ev => Object.fromEntries(ev.content.demand.flatMap(w => w.lines.map(l => [l.sku_code, l.quantity])));
const detalle = async (orderId, who = S.coordinador) => (await http.get(who, `/api/v1/tablero/ordenes/${orderId}`)).body;
const token = async eventId => (await q1(`SELECT ${stateTokenSql('e')} AS t FROM business_events e WHERE e.laboratory_id=$1 AND e.id=$2`, [lab, eventId])).t;
// Despachador dirigido a los eventos indicados, con el pool del runtime.
async function despachar(ids, opciones = {}) {
  const errores = [];
  const s = await createDispatcher(runtime, config, {eventIds: ids, batch: ids.length + 1, onError: e => errores.push(e), ...opciones}).tick();
  return {s, errores};
}
async function procesarOrden(orderId) {
  const ids = (await qa("SELECT id FROM business_events WHERE laboratory_id=$1 AND order_id=$2 AND published_at IS NULL AND quarantined_at IS NULL AND type='orden_enviada'",
    [lab, orderId])).map(r => r.id);
  const {s, errores} = await despachar(ids);
  assert.deepEqual(errores.map(e => e.message), []);
  assert.equal(s.published, ids.length, JSON.stringify(s));
}
async function auditoriaErrores() {
  const c = await owner.connect();
  try {return (await auditarInventario(c, config)).checks.filter(x => x.level === 'error' && x.failures).map(x => `${x.code}: ${JSON.stringify(x.examples)}`);}
  finally {c.release();}
}
const ctxDe = async code => q1(`SELECT oc.id AS context_id,cp.customer_id FROM order_contexts oc
  JOIN customer_profiles cp ON cp.laboratory_id=oc.laboratory_id
  WHERE oc.laboratory_id=$1 AND oc.user_id=$2 AND oc.kind='lab_staff' AND oc.capture_duty='reception' AND oc.customer_id IS NULL AND cp.code=$3`, [lab, S.recepcion.user, code]);
const variante = async name => q1(`SELECT i.id,i.category,i.current_version::text AS version,v.unit,v.details_schema_version FROM catalog_items i
  JOIN catalog_item_versions v ON (v.laboratory_id,v.item_id,v.version)=(i.laboratory_id,i.id,i.current_version) WHERE i.laboratory_id=$1 AND v.display_name=$2`, [lab, name]);
// Alta con el cuerpo real de la captura (contrato 2), para probar cantidades que capturarOrden no deja pasar.
async function alta(quantity, {variant = ZIRCONIO, key = randomUUID(), who = S.recepcion, body = null} = {}) {
  const ctx = await ctxDe('CLN-001'), it = await variante(variant);
  const dentist = (await q1('SELECT dentist_id FROM customer_dentists WHERE laboratory_id=$1 AND customer_id=$2 AND active ORDER BY dentist_id LIMIT 1', [lab, ctx.customer_id])).dentist_id;
  const cuerpo = body ?? {contract_version: '2', customer_id: ctx.customer_id, context_id: ctx.context_id,
    header: {patient_reference: paciente('Paciente H-04'), requesting_dentist_id: dentist},
    works: [{client_work_key: randomUUID(), category: it.category, catalog_item_id: it.id, catalog_item_version: it.version, quantity, unit: it.unit,
      details_schema_version: it.details_schema_version, details: {}}]};
  return {...await http.post(who, '/api/v1/orders', cuerpo, {key, extraHeaders: {'x-order-context': ctx.context_id}}), cuerpo};
}
const operacion = key => q1('SELECT status,http_status,result FROM operations WHERE laboratory_id=$1 AND operation_id=$2', [lab, key]);

// ── H-04 ───────────────────────────────────────────────────────────────────────────────────────────────────────────
test('H-04: 1.5, 0.25 y 1.0 se capturan; la demanda se congela a escala 4, el evento se publica al primer intento y la reserva coincide con la demanda', async () => {
  // Receta de la corona de zirconio: 1.0000 disco y 0.2000 ml de colorante por unidad de trabajo.
  for (const [quantity, esperada] of [['1.5', {'SKU-COLORANTE': '0.3000', 'SKU-ZIR-DISCO': '1.5000'}], ['0.25', {'SKU-COLORANTE': '0.0500', 'SKU-ZIR-DISCO': '0.2500'}],
    ['1.0', {'SKU-COLORANTE': '0.2000', 'SKU-ZIR-DISCO': '1.0000'}]]) {
    const o = await capturarOrden(http, S.recepcion, {variant: ZIRCONIO, quantity, patient: paciente(`Paciente ${quantity}`)});
    assert.equal((await q1(`SELECT v.quantity::text AS q FROM works w JOIN work_versions v ON (v.laboratory_id,v.work_id,v.work_revision)=(w.laboratory_id,w.id,w.work_revision)
      WHERE w.laboratory_id=$1 AND w.order_id=$2`, [lab, o.orderId])).q, quantity, 'la cantidad del trabajo se guarda como se capturó');
    const [antes] = await eventosDe(o.orderId);
    assert.deepEqual(lineasDe(antes), esperada, `demanda congelada de ${quantity}: escala 4 exacta`);
    // D1: la aprobación llega antes de que Inventarios procese el evento; el consumidor reserva al procesarlo.
    const ap = await aprobarOrden(http, S.coordinador, o.orderId);
    assert.deepEqual([ap.reservations.lineas, ap.reservations.en_curso], [0, 1]);
    const {s, errores} = await despachar([antes.id]);
    assert.deepEqual(errores.map(e => e.message), [], `cantidad ${quantity}: el consumidor acepta la demanda`);
    assert.deepEqual([s.published, s.failed, s.quarantined], [1, 0, 0]);
    const [ev] = await eventosDe(o.orderId);
    assert.ok(ev.published_at && ev.attempt_count === 0 && ev.last_error === null, JSON.stringify(ev));
    assert.equal(ev.outcome.status, 'reserved');
    const rs = await reservasDe(o.orderId);
    assert.deepEqual(Object.fromEntries(rs.map(r => [r.code, r.quantity])), esperada, `la reserva de ${quantity} coincide con la demanda`);
    assert.ok(rs.every(r => r.source_event_id === ev.id && ['reservada', 'faltante'].includes(r.status)));
  }
  assert.deepEqual(await auditoriaErrores(), []);
});

test('H-04: más de dos decimales, más de 8 enteros o cero se rechazan con 422 en la captura (rechazo terminal y sin escrituras); el formato inválido, con 400', async () => {
  const ordenes = async () => (await q1('SELECT count(*)::int AS n FROM orders WHERE laboratory_id=$1', [lab])).n;
  const antes = await ordenes();
  for (const quantity of ['1.001', '0.255', '123456789', '123456789.5', '0', '0.00']) {
    const key = randomUUID();
    const r = await alta(quantity, {key});
    assert.equal(r.status, 422, `${quantity}: ${JSON.stringify(r.body)}`);
    assert.equal(r.body.code, 'CANTIDAD_INVALIDA');
    const op = await operacion(key);
    assert.deepEqual([op.status, op.http_status, op.result.code], ['rejected', 422, 'CANTIDAD_INVALIDA'], 'el rechazo es terminal y reproducible');
    assert.match(op.result.message, new RegExp(`cantidad «${quantity.replace('.', '\\.')}» del trabajo 1`));
    const replay = await alta(quantity, {key, body: r.cuerpo});
    assert.deepEqual([replay.status, replay.body.code], [422, 'CANTIDAD_INVALIDA'], 'la misma clave reproduce el rechazo');
  }
  for (const quantity of ['abc', '1e3', '-1', '01', '1.', '.5', '1,5']) {
    const r = await alta(quantity);
    assert.deepEqual([r.status, r.body.code], [400, 'DATOS_INVALIDOS'], quantity);
  }
  assert.equal(await ordenes(), antes, 'ningún rechazo crea una orden');
  // Sin permiso de captura: 403 antes que la cantidad (la autoridad se comprueba primero).
  const sinPermiso = await alta('1.001', {who: S.tecnico});
  assert.equal(sinPermiso.status, 403, JSON.stringify(sinPermiso.body));
  // El tope: 8 enteros y 2 decimales se capturan y su demanda cabe en el formato del inventario.
  const r = await alta('99999999.99');
  assert.equal(r.status, 201, JSON.stringify(r.body));
  // Decisión 35 (David, 2026-10-21): la demanda nace al aprobar. Al crear no hay evento; al aprobar por el tablero se congela.
  assert.deepEqual(await eventosDe(r.body.order_id), [], 'al crear no nace la demanda');
  await aprobarOrden(http, S.coordinador, r.body.order_id);
  const [ev] = await eventosDe(r.body.order_id);
  assert.deepEqual(lineasDe(ev), {'SKU-COLORANTE': '19999999.9980', 'SKU-ZIR-DISCO': '99999999.9900'});
  await procesarOrden(r.body.order_id);
  assert.deepEqual((({status, lines, shortages}) => ({status, lines, shortages}))((await eventosDe(r.body.order_id))[0].outcome), {status: 'reserved', lines: 2, shortages: 2}, 'aprobada, se valida y reserva (sin existencias: dos faltantes)');
  // La orden del tope se cancela (D2 a) para no dejar en revisión una cantidad atípica que otras suites sumarían.
  const c = await http.post(S.coordinador, `/api/v1/tablero/ordenes/${r.body.order_id}/cancelacion`, {expected_revision: (await detalle(r.body.order_id)).revision,
    reason: 'Orden de la prueba del tope de cantidad (sintética)'});
  assert.equal(c.status, 200, JSON.stringify(c.body));
});

test('H-04: la corrección usa el mismo validador (422 y sin escrituras); una corrección a 2.5 congela su demanda a escala 4 y el evento se publica', async () => {
  const o = await capturarOrden(http, S.recepcion, {variant: ZIRCONIO, patient: paciente('Paciente corrección H-04')});
  await procesarOrden(o.orderId);
  let d = await detalle(o.orderId);
  const dev = await http.post(S.coordinador, `/api/v1/tablero/ordenes/${o.orderId}/revision`, {expected_revision: d.revision, observations: 'Cantidad por corregir (prueba H-04)'});
  assert.equal(dev.status, 200, JSON.stringify(dev.body));
  d = await detalle(o.orderId);
  const ctx = await ctxDe('CLN-001'), it = await variante(ZIRCONIO);
  const trabajo = (await q1('SELECT id FROM works WHERE laboratory_id=$1 AND order_id=$2', [lab, o.orderId])).id;
  const cuerpo = (quantity, extra = {}) => ({contract_version: '2', customer_id: ctx.customer_id, context_id: ctx.context_id, expected_revision: d.revision,
    reason: 'Corrección de cantidad (prueba H-04)', works: [{work_id: trabajo, category: it.category, catalog_item_id: it.id, catalog_item_version: it.version, quantity,
      unit: it.unit, details_schema_version: it.details_schema_version}], ...extra});
  const corregir = (body, key = randomUUID()) => http.raw(S.recepcion, {method: 'PATCH', url: `/api/v1/orders/${o.orderId}`, payload: body,
    headers: {'idempotency-key': key, 'x-order-context': ctx.context_id}});
  const huella = async () => q1(`SELECT o.revision::text AS rev,oa.review_status,(SELECT count(*)::int FROM work_versions v WHERE v.laboratory_id=o.laboratory_id AND v.work_id=$3) AS versiones,
    (SELECT count(*)::int FROM business_events e WHERE e.laboratory_id=o.laboratory_id AND e.order_id=o.id) AS eventos FROM orders o
    JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(o.laboratory_id,o.id) WHERE o.laboratory_id=$1 AND o.id=$2`, [lab, o.orderId, trabajo]);
  const h = await huella();
  const agregado = q => ({client_work_key: randomUUID(), category: it.category, catalog_item_id: it.id, catalog_item_version: it.version, quantity: q, unit: it.unit,
    details_schema_version: it.details_schema_version, details: {}});
  for (const [body, donde] of [[cuerpo('1.001'), /trabajo 1/], [cuerpo('123456789'), /trabajo 1/], [cuerpo('0'), /trabajo 1/],
    [cuerpo('2', {added_works: [agregado('2.555')]}), /trabajo agregado 1/]]) {
    const r = await corregir(body);
    assert.equal(r.status, 422, JSON.stringify(r.body));
    assert.equal(r.body.code, 'CANTIDAD_INVALIDA');
    assert.match(r.body.message, donde);
  }
  assert.equal((await corregir(cuerpo('2e1'))).status, 400);
  assert.deepEqual(await huella(), h, 'ningún rechazo de cantidad escribe');
  const r = await corregir(cuerpo('2.5'));
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const evs = await eventosDe(o.orderId);
  assert.deepEqual(lineasDe(evs.at(-1)), {'SKU-COLORANTE': '0.5000', 'SKU-ZIR-DISCO': '2.5000'});
  await procesarOrden(o.orderId);
  assert.ok((await eventosDe(o.orderId)).every(e => e.published_at), 'la demanda corregida se publica');
});

// ── H-13 · recorrido (f) del agente 6 ──────────────────────────────────────────────────────────────────────────────
// Variante crítica (fija) SIN receta, con el ruteo de la corona de zirconio: su demanda cae en cuarentena por
// DEMANDA_CRITICA_VACIA hasta que Almacén la resuelva.
async function varianteSinReceta(nombre) {
  const id = randomUUID();
  const c = await owner.connect();
  try {
    await c.query('BEGIN');
    await c.query("INSERT INTO catalog_items(laboratory_id,id,category) VALUES($1,$2,'fija')", [lab, id]);
    await c.query(`INSERT INTO catalog_item_versions(laboratory_id,item_id,version,display_name,unit,details_schema_version,synthetic)
      SELECT $1,$2,1,$3,v.unit,v.details_schema_version,true FROM catalog_items i JOIN catalog_item_versions v ON (v.laboratory_id,v.item_id,v.version)=(i.laboratory_id,i.id,i.current_version)
      WHERE i.laboratory_id=$1 AND v.display_name=$4`, [lab, id, nombre, ZIRCONIO]);
    const cols = (await c.query(`SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name='catalog_item_routing'
      AND column_name<>'catalog_item_id' ORDER BY ordinal_position`)).rows.map(x => x.column_name);
    await c.query(`INSERT INTO catalog_item_routing(catalog_item_id,${cols.join(',')}) SELECT $2,${cols.map(x => 'r.' + x).join(',')} FROM catalog_item_routing r
      JOIN catalog_items i ON (i.laboratory_id,i.id)=(r.laboratory_id,r.catalog_item_id) JOIN catalog_item_versions v ON (v.laboratory_id,v.item_id,v.version)=(i.laboratory_id,i.id,i.current_version)
      WHERE r.laboratory_id=$1 AND v.display_name=$3`, [lab, id, ZIRCONIO]);
    await c.query('COMMIT');
  } catch (e) {await c.query('ROLLBACK'); throw e;} finally {c.release();}
  return id;
}
async function avanzarHastaCalidad(unitId) {
  for (let i = 0; i < 25; i++) {
    const u = await q1(`SELECT pu.revision::text AS rev,s.kind FROM production_units pu JOIN stations s ON (s.laboratory_id,s.id)=(pu.laboratory_id,pu.station_id)
      WHERE pu.laboratory_id=$1 AND pu.id=$2`, [lab, unitId]);
    if (u.kind === 'calidad') return;
    const r = await http.post(S.tecnico, `/api/v1/produccion/unidades/${unitId}/avance`, {expected_revision: u.rev});
    assert.equal(r.status, 200, JSON.stringify(r.body));
  }
  assert.fail('la unidad no llegó a Calidad');
}
async function inspeccionar(unitId, extra = {}) {
  const rev = (await q1('SELECT revision::text AS r FROM production_units WHERE laboratory_id=$1 AND id=$2', [lab, unitId])).r;
  const checklist = (await http.get(S.calidad, '/api/v1/calidad/checklists')).body.items[0];
  const results = checklist.items.map(i => ({item_id: i.id, ...(i.type === 'check' ? {checked: true} : {value: 'ok'})}));
  return http.post(S.calidad, `/api/v1/calidad/unidades/${unitId}/inspeccion`, {expected_revision: rev, checklist_id: checklist.id, checklist_version: checklist.current_version,
    results, outcome: 'aprobada', ...extra});
}

test('H-13 recorrido (f): con la demanda en cuarentena el tablero no dice «sin demanda» y Calidad exige justificación; resuelta tras entregar, no queda reserva vigente sobre el trabajo entregado', async () => {
  const nombre = `Corona sin receta ${sufijo} · SINTÉTICA`;
  await varianteSinReceta(nombre);
  const o = await capturarOrden(http, S.recepcion, {variant: nombre, patient: paciente('Paciente recorrido f')});
  const [ev0] = await eventosDe(o.orderId);
  // 1-2. El despachador agota los intentos: cuarentena por DEMANDA_CRITICA_VACIA, con aviso a quien puede resolverla.
  const {s} = await despachar([ev0.id], {maxAttempts: 1});
  assert.equal(s.quarantined, 1, JSON.stringify(s));
  assert.match((await evento(ev0.id)).last_error, /^DEMANDA_CRITICA_VACIA/);
  const aviso = await q1("SELECT severity,title,body,audience_permission,entity,entity_id FROM notifications WHERE laboratory_id=$1 AND kind='inventario.evento_cuarentena' AND entity_id=$2",
    [lab, o.orderId]);
  const folio = (await detalle(o.orderId)).folio;
  assert.deepEqual([aviso.audience_permission, aviso.severity, aviso.entity, aviso.title], ['inventario.resolver', 'critica', 'orden', `Evento en cuarentena · orden ${folio}`]);
  assert.match(aviso.body, /resolución autorizada/);
  assert.ok(!aviso.body.includes('DEMANDA_CRITICA_VACIA: trabajo'), 'el aviso no copia el texto crudo del error');
  // 3. Administración aprueba con importe manual e incorpora: 0 reservas, la demanda sigue «en curso».
  const d0 = await detalle(o.orderId, S.admin);
  const cot = (await http.get(S.admin, `/api/v1/tablero/ordenes/${o.orderId}/cotizacion`)).body;
  const ap = await http.post(S.admin, `/api/v1/tablero/ordenes/${o.orderId}/aprobacion`, {expected_revision: d0.revision, priority: 'normal',
    committed_due_date: cot.suggested_committed_due_date, incorporar: true, manual_amount: '500.00', manual_reason: 'Sin precio de lista (prueba H-13)'});
  assert.equal(ap.status, 200, JSON.stringify(ap.body));
  assert.deepEqual([ap.body.reservations.lineas, ap.body.reservations.en_curso], [0, 1]);
  assert.deepEqual(await reservasDe(o.orderId), []);
  // El tablero (lista y detalle) y Producción: «demanda pendiente», nunca «sin demanda».
  assert.equal((await detalle(o.orderId)).materials_status, 'demanda-pendiente');
  const lista = await http.get(S.coordinador, '/api/v1/tablero/ordenes');
  assert.equal(lista.status, 200, JSON.stringify(lista.body));
  const fila = lista.body.items.find(x => x.order_id === o.orderId);
  assert.equal(fila?.materials_status, 'demanda-pendiente', JSON.stringify(fila));
  const unidad = (await q1('SELECT id FROM production_units WHERE laboratory_id=$1 AND order_id=$2', [lab, o.orderId])).id;
  const enProduccion = (await http.get(S.coordinador, '/api/v1/produccion/unidades')).body.items.find(x => x.unit_id === unidad);
  assert.equal(enProduccion.materials_status, 'demanda-pendiente');
  assert.deepEqual((await qa('SELECT work_id,quarantined FROM inventory_pending_demand WHERE laboratory_id=$1 AND order_id=$2', [lab, o.orderId])),
    [{work_id: o.workIds[0], quarantined: true}]);
  // 4. Calidad: sin justificación no libera; con ella, la inspección queda con materiales incompletos.
  await avanzarHastaCalidad(unidad);
  const sinJustificar = await inspeccionar(unidad);
  assert.equal(sinJustificar.status, 422, JSON.stringify(sinJustificar.body));
  assert.equal(sinJustificar.body.code, 'JUSTIFICACION_REQUERIDA');
  assert.match(sinJustificar.body.message, /aún no procesa la demanda de material/);
  const liberada = await inspeccionar(unidad, {materials_justification: 'La demanda de material sigue en cuarentena; se libera con autorización (prueba H-13)'});
  assert.equal(liberada.status, 200, JSON.stringify(liberada.body));
  const qi = await q1('SELECT materials_complete,materials_justification FROM quality_inspections WHERE laboratory_id=$1 AND unit_id=$2 ORDER BY attempt DESC LIMIT 1', [lab, unidad]);
  assert.equal(qi.materials_complete, false);
  assert.match(qi.materials_justification, /cuarentena/);
  // 5. Entrega.
  const ent = await http.post(S.logistica, `/api/v1/tablero/ordenes/${o.orderId}/entrega`, {received_by: 'Clínica (sintético)'});
  assert.equal(ent.status, 200, JSON.stringify(ent.body));
  assert.equal(ent.body.order_delivered, true);
  // Entregado el trabajo, su demanda ya no está pendiente: el consumidor no le reservará.
  assert.deepEqual(await qa('SELECT 1 FROM inventory_pending_demand WHERE laboratory_id=$1 AND order_id=$2', [lab, o.orderId]), []);
  // 6. Almacén resuelve la cuarentena después de entregar y el despachador la procesa: no nace ninguna reserva.
  const disco = await q1("SELECT id,unit FROM skus WHERE laboratory_id=$1 AND code='SKU-ZIR-DISCO'", [lab]);
  const res = await http.post(S.admin, '/api/v1/inventario/resoluciones', {contract_version: '2', event_id: ev0.id, expected_state_token: await token(ev0.id),
    authorized_demand: [{work_id: o.workIds[0], lines: [{sku_id: disco.id, quantity: '1', unit: disco.unit}]}], reason: 'Material autorizado tras la entrega (prueba H-13)'});
  assert.equal(res.status, 200, JSON.stringify(res.body));
  const {s: s2, errores} = await despachar([ev0.id]);
  assert.deepEqual(errores.map(e => e.message), []);
  assert.equal(s2.published, 1);
  const [ev] = await eventosDe(o.orderId);
  assert.deepEqual([ev.outcome.status, ev.outcome.reserved, ev.outcome.omitted_works], ['trabajos_cerrados', 0, [{work_id: o.workIds[0], reason: 'entregado'}]]);
  assert.deepEqual(await qa("SELECT id FROM stock_reservations WHERE laboratory_id=$1 AND order_id=$2 AND status IN ('reservada','faltante')", [lab, o.orderId]), [],
    'ninguna reserva vigente sobre el trabajo entregado');
  // ARQ-04: el estimado D20 de la línea es la cantidad autorizada (la demanda vigente aplica la resolución).
  const linea = await q1('SELECT estimated::text AS e FROM inventory_material_line($1,$2,$3)', [lab, o.workIds[0], disco.id]);
  assert.equal(linea.e, '1.0000');
  assert.deepEqual(await qa('SELECT kind,sku_id,quantity::text AS q,replaced,published FROM inventory_work_demand($1,$2)', [lab, o.workIds[0]]),
    [{kind: 'linea', sku_id: disco.id, q: '1', replaced: true, published: true}]);
  assert.notEqual((await detalle(o.orderId)).materials_status, 'demanda-pendiente');
  const errs = await auditoriaErrores();
  assert.ok(!errs.some(x => x.startsWith('TRABAJO_ENTREGADO')), errs.join('\n'));
  assert.deepEqual(errs, []);
});

test('ARQ-04: aprobar después de resolver reserva la demanda autorizada y el estimado D20 de la línea coincide con lo reservado', async () => {
  const nombre = `Corona sin receta B ${sufijo} · SINTÉTICA`;
  await varianteSinReceta(nombre);
  const o = await capturarOrden(http, S.recepcion, {variant: nombre, patient: paciente('Paciente ARQ-04')});
  const [ev0] = await eventosDe(o.orderId);
  assert.equal((await despachar([ev0.id], {maxAttempts: 1})).s.quarantined, 1);
  const disco = await q1("SELECT id,unit FROM skus WHERE laboratory_id=$1 AND code='SKU-ZIR-DISCO'", [lab]);
  const res = await http.post(S.admin, '/api/v1/inventario/resoluciones', {contract_version: '2', event_id: ev0.id, expected_state_token: await token(ev0.id),
    authorized_demand: [{work_id: o.workIds[0], lines: [{sku_id: disco.id, quantity: '0.75', unit: disco.unit}]}], reason: 'Receta en carga (prueba ARQ-04)'});
  assert.equal(res.status, 200, JSON.stringify(res.body));
  await procesarOrden(o.orderId);
  assert.equal((await eventosDe(o.orderId))[0].outcome.status, 'pendiente_aprobacion');
  const d0 = await detalle(o.orderId, S.admin);
  const cot = (await http.get(S.admin, `/api/v1/tablero/ordenes/${o.orderId}/cotizacion`)).body;
  const ap = await http.post(S.admin, `/api/v1/tablero/ordenes/${o.orderId}/aprobacion`, {expected_revision: d0.revision, priority: 'normal',
    committed_due_date: cot.suggested_committed_due_date, manual_amount: '500.00', manual_reason: 'Sin precio de lista (prueba ARQ-04)'});
  assert.equal(ap.status, 200, JSON.stringify(ap.body));
  assert.deepEqual([ap.body.reservations.lineas, ap.body.reservations.en_curso], [1, 0]);
  assert.deepEqual((await reservasDe(o.orderId)).map(r => [r.code, r.quantity, r.source_event_id]), [['SKU-ZIR-DISCO', '0.7500', ev0.id]]);
  const linea = await q1('SELECT estimated::text AS e,pending::text AS p FROM inventory_material_line($1,$2,$3)', [lab, o.workIds[0], disco.id]);
  assert.deepEqual([linea.e, linea.p], ['0.7500', '0.7500'], 'el estimado D20 es lo autorizado, no cero');
  assert.deepEqual(await auditoriaErrores(), []);
});

// ── H-14 ───────────────────────────────────────────────────────────────────────────────────────────────────────────
test('H-14: un evento que falla 5 veces por lock_timeout (real de PostgreSQL) sigue pendiente; liberado el candado, se publica', async () => {
  const o = await capturarOrden(http, S.recepcion, {variant: ZIRCONIO, patient: paciente('Paciente lock_timeout')});
  await aprobarOrden(http, S.coordinador, o.orderId);
  const [ev0] = await eventosDe(o.orderId);
  const bloqueo = await owner.connect();
  try {
    await bloqueo.query('BEGIN');
    await bloqueo.query('SELECT 1 FROM order_admin WHERE laboratory_id=$1 AND order_id=$2 FOR UPDATE', [lab, o.orderId]);
    // Consumidor de prueba con el MISMO candado que el consumidor real (order_admin FOR SHARE), con un lock_timeout corto para no
    // esperar 5 s por intento: el error es el 55P03 real de PostgreSQL.
    const conTimeout = {orden_enviada: [{name: 'prueba_lock_timeout', handle: async (c, cfg, event) => {
      await c.query("SET LOCAL lock_timeout='50ms'");
      await c.query('SELECT 1 FROM order_admin WHERE laboratory_id=$1 AND order_id=$2 FOR SHARE', [cfg.labId, event.order_id]);
      return {};
    }}]};
    for (let i = 1; i <= 5; i++) {
      const {s, errores} = await despachar([ev0.id], {consumers: conTimeout, maxAttempts: 5});
      assert.deepEqual([s.events, s.failed, s.quarantined], [1, 1, 0], `intento ${i}: ${JSON.stringify(s)}`);
      assert.deepEqual([errores[0].code, errores[0].transient], ['55P03', true]);
      const e = await evento(ev0.id);
      assert.deepEqual([e.attempt_count, e.quarantined_at, e.published_at], [0, null, null], `intento ${i}: el lock_timeout no cuenta`);
      assert.match(e.last_error, /lock timeout/);
      assert.ok(e.next_attempt_at > new Date(), 'espera su retroceso');
      await owner.query("UPDATE business_events SET next_attempt_at=clock_timestamp()-interval '1 second' WHERE id=$1", [ev0.id]);   // fixture: vence el retroceso
    }
    // El consumidor real con el despachador real (lock_timeout de 5 s) tampoco lo pone en cuarentena, ni con un solo intento.
    const {s, errores} = await despachar([ev0.id], {maxAttempts: 1});
    assert.deepEqual([s.failed, s.quarantined, errores[0].code], [1, 0, '55P03']);
    assert.deepEqual([(await evento(ev0.id)).attempt_count, (await evento(ev0.id)).quarantined_at], [0, null]);
  } finally {await bloqueo.query('ROLLBACK'); bloqueo.release();}
  assert.equal((await q1("SELECT count(*)::int AS n FROM notifications WHERE laboratory_id=$1 AND kind='inventario.evento_cuarentena' AND entity_id=$2", [lab, o.orderId])).n, 0);
  await owner.query("UPDATE business_events SET next_attempt_at=clock_timestamp()-interval '1 second' WHERE id=$1", [ev0.id]);
  const {s, errores} = await despachar([ev0.id]);
  assert.deepEqual(errores.map(e => e.message), []);
  assert.equal(s.published, 1);
  const [ev] = await eventosDe(o.orderId);
  assert.deepEqual([ev.outcome.status, ev.attempt_count, ev.last_error], ['reserved', 0, null]);
  assert.deepEqual(Object.fromEntries((await reservasDe(o.orderId)).map(r => [r.code, r.quantity])), lineasDe(ev));
});

test('H-14: un evento en cuarentena por otro error se reintenta desde la API con motivo y bitácora, y se publica', async () => {
  const o = await capturarOrden(http, S.recepcion, {variant: ZIRCONIO, patient: paciente('Paciente reintento')});
  await aprobarOrden(http, S.coordinador, o.orderId);
  const [ev0] = await eventosDe(o.orderId);
  // Cuarentena por un error técnico repetido (no resoluble con una resolución de demanda).
  const falla = {orden_enviada: [{name: 'prueba_falla', handle: async () => {throw new Error('fallo técnico sintético (prueba H-14)');}}]};
  assert.equal((await despachar([ev0.id], {consumers: falla, maxAttempts: 1})).s.quarantined, 1);
  const aviso = await q1("SELECT audience_permission,body FROM notifications WHERE laboratory_id=$1 AND kind='inventario.evento_cuarentena' AND entity_id=$2", [lab, o.orderId]);
  assert.equal(aviso.audience_permission, 'inventario.resolver');
  assert.match(aviso.body, /Error técnico no clasificado/);
  // La bandeja lo ofrece para reintentar (no para resolver) y entrega el token de estado.
  const bandeja = (await http.get(S.almacen, '/api/v1/inventario/eventos/cuarentena?limit=50')).body;
  const fila = bandeja.items.find(x => x.event_id === ev0.id);
  assert.deepEqual([fila.resolution_admitted, fila.retry_admitted, fila.error.code], [false, true, 'ERROR_NO_CLASIFICADO']);
  assert.equal(fila.state_token, await token(ev0.id));
  assert.equal((await http.get(S.almacen, `/api/v1/inventario/eventos/${ev0.id}`)).body.retry_admitted, true);
  const url = `/api/v1/inventario/eventos/${ev0.id}/reintento`;
  const cuerpo = {expected_state_token: fila.state_token, reason: 'Se corrigió la causa técnica (prueba H-14)'};
  // Rechazos: sin permiso (403), sin motivo (400), token viejo (409), sin cuarentena (409), DEMANDA_CRITICA_VACIA (422).
  assert.equal((await http.post(S.tecnico, url, cuerpo)).status, 403);
  assert.equal((await http.post(S.almacen, url, {expected_state_token: fila.state_token, reason: ' '})).status, 400);
  const viejo = await http.post(S.almacen, url, {...cuerpo, expected_state_token: `v1.${'0'.repeat(64)}`});
  assert.deepEqual([viejo.status, viejo.body.code], [409, 'ESTADO_CAMBIADO']);
  const pendiente = await capturarOrden(http, S.recepcion, {variant: ZIRCONIO, patient: paciente('Paciente sin cuarentena')});
  const [evP] = await eventosDe(pendiente.orderId);
  const sinCuarentena = await http.post(S.almacen, `/api/v1/inventario/eventos/${evP.id}/reintento`, {expected_state_token: await token(evP.id), reason: 'Prueba'});
  assert.deepEqual([sinCuarentena.status, sinCuarentena.body.code], [409, 'EVENTO_NO_EN_CUARENTENA']);
  await procesarOrden(pendiente.orderId);
  assert.equal((await q1('SELECT count(*)::int AS n FROM event_retries WHERE laboratory_id=$1 AND event_id=$2', [lab, ev0.id])).n, 0, 'ningún rechazo deja bitácora');
  // Reintento: el evento vuelve a la cola con el contador en cero; la bitácora guarda quién, por qué y el estado previo.
  const r = await http.post(S.almacen, url, cuerpo);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual([r.body.event_id, r.body.order_id, r.body.previous.attempt_count, r.body.previous.error.code], [ev0.id, o.orderId, 1, 'ERROR_NO_CLASIFICADO']);
  assert.ok(r.body.previous.quarantined_at);
  const replay = await http.post(S.almacen, url, cuerpo, {key: r.key});
  assert.deepEqual(replay.body, r.body, 'la misma clave reproduce el acuse');
  const e = await evento(ev0.id);
  assert.deepEqual([e.attempt_count, e.quarantined_at, e.last_error, e.next_attempt_at, e.published_at, e.selected_resolution_version], [0, null, null, null, null, null]);
  const bitacora = await q1('SELECT actor_id,reason,previous_attempt_count,previous_last_error FROM event_retries WHERE laboratory_id=$1 AND event_id=$2', [lab, ev0.id]);
  assert.deepEqual([bitacora.actor_id, bitacora.reason, bitacora.previous_attempt_count], [S.almacen.user, cuerpo.reason, 1]);
  assert.match(bitacora.previous_last_error, /fallo técnico sintético/);
  const auditoria = await q1("SELECT actor_id,action,data FROM audit_entries WHERE laboratory_id=$1 AND entity='evento' AND entity_id=$2", [lab, ev0.id]);
  assert.deepEqual([auditoria.actor_id, auditoria.action, auditoria.data.reason, auditoria.data.previous_error], [S.almacen.user, 'evento_reintentado', cuerpo.reason, 'ERROR_NO_CLASIFICADO']);
  await assert.rejects(owner.query('UPDATE event_retries SET reason=$2 WHERE event_id=$1', [ev0.id, 'x']), /immutable/);
  // La sección de auditoría del evento muestra el reintento.
  const au = (await http.get(S.almacen, `/api/v1/inventario/eventos/${ev0.id}/auditoria`)).body.items;
  assert.deepEqual(au.map(a => [a.kind, a.reason, a.previous_attempt_count, a.previous_error?.code]), [['reintento', cuerpo.reason, 1, 'ERROR_NO_CLASIFICADO']]);
  // El despachador real lo procesa y reserva.
  const {s, errores} = await despachar([ev0.id]);
  assert.deepEqual(errores.map(x => x.message), []);
  assert.equal(s.published, 1);
  const [ev] = await eventosDe(o.orderId);
  assert.equal(ev.outcome.status, 'reserved');
  assert.deepEqual(Object.fromEntries((await reservasDe(o.orderId)).map(x => [x.code, x.quantity])), lineasDe(ev));
  // Ya procesado: otro reintento se rechaza.
  const otra = await http.post(S.almacen, url, {expected_state_token: await token(ev0.id), reason: 'Otra vez (prueba)'});
  assert.deepEqual([otra.status, otra.body.code], [409, 'EVENTO_PUBLICADO']);
});

test('H-14: un evento con DEMANDA_CRITICA_VACIA no se reintenta: se libera con una resolución autorizada (422 REQUIERE_RESOLUCION)', async () => {
  const nombre = `Corona sin receta C ${sufijo} · SINTÉTICA`;
  await varianteSinReceta(nombre);
  const o = await capturarOrden(http, S.recepcion, {variant: nombre, patient: paciente('Paciente requiere resolución')});
  const [ev0] = await eventosDe(o.orderId);
  assert.equal((await despachar([ev0.id], {maxAttempts: 1})).s.quarantined, 1);
  const fila = (await http.get(S.almacen, '/api/v1/inventario/eventos/cuarentena?limit=50')).body.items.find(x => x.event_id === ev0.id);
  assert.deepEqual([fila.resolution_admitted, fila.retry_admitted], [true, false]);
  const r = await http.post(S.almacen, `/api/v1/inventario/eventos/${ev0.id}/reintento`, {expected_state_token: fila.state_token, reason: 'Prueba'});
  assert.deepEqual([r.status, r.body.code], [422, 'REQUIERE_RESOLUCION']);
  const e = await evento(ev0.id);
  assert.ok(e.quarantined_at && e.attempt_count === 1, 'el rechazo no toca el evento');
  // Cierre: se resuelve para no dejar la orden de la prueba en cuarentena (la auditoría global la avisaría).
  const disco = await q1("SELECT id,unit FROM skus WHERE laboratory_id=$1 AND code='SKU-ZIR-DISCO'", [lab]);
  const res = await http.post(S.admin, '/api/v1/inventario/resoluciones', {contract_version: '2', event_id: ev0.id, expected_state_token: await token(ev0.id),
    authorized_demand: [{work_id: o.workIds[0], lines: [{sku_id: disco.id, quantity: '1', unit: disco.unit}]}], reason: 'Cierre de la prueba H-14'});
  assert.equal(res.status, 200, JSON.stringify(res.body));
  await procesarOrden(o.orderId);
});
