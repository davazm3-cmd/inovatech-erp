import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner, sesion, nuevaApp, cliente, capturarOrden, config, USERS} from './helpers.js';
import {entregarUnidades} from '../src/dominio/flujo.js';
import {operacion} from '../src/semillas/_util.js';
import {instalarCalendarioSintetico} from './captura-configuracion-fixture.js';
import {evaluarAlertasLogistica} from '../src/modulos/logistica/comandos-caja.js';

// El tablero de Órdenes ya rechaza entregar UP que están en un envío logístico vigente (409 UNIDAD_EN_ENVIO_LOGISTICO).
// Para seguir cubriendo la defensa de Logística ante datos inconsistentes (estado heredado o canal externo), la entrega
// «por otro canal» se simula con el dominio directamente, como lo habría hecho el tablero antes de esa regla.
async function entregaPorOtroCanal(orderId) {
  const c = await owner.connect();
  try {
    await c.query('BEGIN');
    const op = await operacion(c, config, {actor: USERS.coordinador, command: 'entregarOrden'});
    await entregarUnidades(c, config, {orderId, auth: {user_id: USERS.coordinador}, operation: op, unitIds: null, recibe: 'Mostrador (prueba)', evidencia: null, origen: 'tablero'});
    await c.query('COMMIT');
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally {
    c.release();
  }
}

// Logística sobre PostgreSQL real (base de prueba migrada y sembrada). Cada prueba crea sus propios datos: órdenes
// capturadas por Recepción, aprobadas e incorporadas por Coordinación, liberadas por Calidad y luego operadas por
// Logística. Verifica autorización 401/403, validaciones 400/409/422, idempotencia, revisión optimista, la entrega
// por entregarUnidades (origen 'logistica', sin duplicar la del tablero), custodia append-only y caja ≠ pago.
let app, http;
const S = {};
const L = '/api/v1/logistica';
// PNG mínimo válido (firma correcta) para la evidencia de entrega.
const PNG = Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010806000000' + '1f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082', 'hex');

before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  for (const u of ['admin', 'coordinador', 'tecnico', 'calidad', 'finanzas', 'recepcion', 'logistica', 'lectura']) S[u] = await sesion(u);
});
after(async () => {await app.close(); await owner.end();});

const ok = (r, status = 200) => {assert.equal(r.status, status, JSON.stringify(r.body)); return r.body;};
const hoy = async () => (await owner.query('SELECT (now() AT TIME ZONE $1)::date::text AS d', [config.laboratoryTimezone])).rows[0].d;

// UPDATE directo como la API (sin pasar por sus comandos), siempre deshecho: la guarda de la base decide.
const TRANSICION = /logistics shipment transition not allowed/;
async function comoApi(sql, args) {
  const c = await owner.connect();
  try {
    await c.query('BEGIN');
    await c.query('SET LOCAL ROLE innovatech_api');
    // RLS (migración 243): como la API, el rol runtime lleva el laboratorio de la instalación; sin él vería cero filas.
    await c.query("SELECT set_config('innovatech.laboratory_id',$1,true)", [config.labId]);
    return await c.query(sql, args);
  } finally {
    await c.query('ROLLBACK').catch(() => {});
    c.release();
  }
}
// Nueva versión del calendario del laboratorio (el de Captura; solo se agregan versiones, nunca se borran).
async function publicarCalendario(payload) {return publicarAjuste('laboratorio.calendario', payload);}
async function publicarAjuste(scope, payload) {
  const op = randomUUID();
  await owner.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash,status,http_status,result) VALUES($1,$2,$3,'guardarConfiguracion',$4,'confirmed',200,'{}')",
    [config.labId, USERS.admin, op, `calendario-resguardo-SINTETICO-${op}`]);
  const rev = (await owner.query(`INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason)
    SELECT $1,$5,coalesce(max(revision),0)+1,$2::jsonb,$3,$4,'Ajuste SINTÉTICO de prueba de resguardo' FROM settings_versions WHERE laboratory_id=$1 AND scope=$5
    RETURNING revision`, [config.labId, JSON.stringify(payload), USERS.admin, op, scope])).rows[0].revision;
  await owner.query("INSERT INTO settings_current(laboratory_id,scope,revision) VALUES($1,$3,$2) ON CONFLICT(laboratory_id,scope) DO UPDATE SET revision=excluded.revision", [config.labId, rev, scope]);
}

// Orden nueva hasta que su UP queda lista (liberada por Calidad, en Entrega).
async function ordenLista(customerCode = 'CLN-003', variant = 'Rebase de prótesis · EJEMPLO') {
  const {orderId, customerId} = await capturarOrden(http, S.recepcion, {customerCode, variant});
  let d = ok(await http.get(S.coordinador, `/api/v1/tablero/ordenes/${orderId}`));
  const q = ok(await http.get(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/cotizacion`));
  ok(await http.post(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/aprobacion`, {expected_revision: d.revision, priority: 'normal',
    committed_due_date: q.suggested_committed_due_date, incorporar: true}));
  d = ok(await http.get(S.coordinador, `/api/v1/tablero/ordenes/${orderId}`));
  const unitId = d.units[0].id;
  let revision = d.units[0].revision, r;
  for (let i = 0; i < 20; i++) {
    r = await http.post(S.tecnico, `/api/v1/produccion/unidades/${unitId}/avance`, {expected_revision: revision});
    if (r.status === 409 && r.body.code === 'CALIDAD_PENDIENTE') break;
    ok(r);
    revision = r.body.revision;
    if (r.body.station === 'calidad') break;
  }
  const checklist = ok(await http.get(S.calidad, '/api/v1/calidad/checklists')).items[0];
  r = ok(await http.post(S.calidad, `/api/v1/calidad/unidades/${unitId}/inspeccion`, {expected_revision: revision, checklist_id: checklist.id,
    checklist_version: checklist.current_version, results: checklist.items.map(i => ({item_id: i.id, ...(i.type === 'check' ? {checked: true} : {value: 'ok'})})),
    outcome: 'aprobada', materials_justification: 'Prueba de logística (sin materiales)'}));
  assert.equal(r.status, 'lista');
  d = ok(await http.get(S.coordinador, `/api/v1/tablero/ordenes/${orderId}`));
  return {orderId, customerId, unitId, folio: d.folio, unitCode: d.units[0].code};
}
async function envio(id, who = S.logistica) {return ok(await http.get(who, `${L}/envios/${id}`));}
async function celdaLibre() {
  const a = ok(await http.get(S.logistica, `${L}/almacen`));
  return a.celdas.find(c => !c.blocked && c.packages.length < c.capacity);
}
// Envío listo para ruta: consolidado, receta completa, sellado, ubicado y con ventana confirmada (hoy 16:00–18:00).
async function envioListo(customerCode = 'CLN-003') {
  const o = await ordenLista(customerCode);
  const today = await hoy();
  const cr = ok(await http.post(S.logistica, `${L}/envios`, {unit_ids: [o.unitId], window_date: today, window_start: '16:00', window_end: '18:00'}), 201);
  let s = await envio(cr.shipment_id);
  let pkg = s.packages[0];
  for (const item of pkg.checklist.filter(i => i.required)) {
    ok(await http.post(S.logistica, `${L}/bultos/${pkg.id}/receta`, {expected_revision: pkg.revision, item_id: item.id, hecho: true}));
    pkg = (await envio(cr.shipment_id)).packages[0];
  }
  ok(await http.post(S.logistica, `${L}/bultos/${pkg.id}/sello`, {expected_revision: pkg.revision, seal_number: `T-${randomUUID().slice(0, 6)}`}));
  pkg = (await envio(cr.shipment_id)).packages[0];
  const cell = await celdaLibre();
  ok(await http.post(S.logistica, `${L}/bultos/${pkg.id}/ubicacion`, {expected_revision: pkg.revision, cell_id: cell.id}));
  s = await envio(cr.shipment_id);
  assert.equal(s.etapa, 'rutear');
  return {...o, shipmentId: cr.shipment_id, code: cr.shipment_code, packageId: pkg.id, cellId: cell.id};
}
async function rutaPublicada(shipmentIds, {capacity} = {}) {
  const today = await hoy();
  const courier = (await owner.query("SELECT id FROM staff_members WHERE laboratory_id=$1 AND employee_code='MEN-02'", [config.labId])).rows[0].id;
  const ru = ok(await http.post(S.logistica, `${L}/rutas`, {route_date: today, courier_staff_id: courier, zone_code: 'sur', ...(capacity ? {capacity_bultos: capacity} : {})}), 201);
  for (const id of shipmentIds) {
    const s = await envio(id);
    ok(await http.post(S.logistica, `${L}/envios/${id}/ruta`, {expected_revision: s.revision, route_id: ru.route_id}));
  }
  const rutas = ok(await http.get(S.logistica, `${L}/rutas`)).rutas;
  const route = rutas.find(x => x.id === ru.route_id);
  ok(await http.post(S.logistica, `${L}/rutas/${ru.route_id}/publicacion`, {expected_revision: route.revision}));
  return {routeId: ru.route_id, code: ru.route_code, courier};
}
async function subirEvidencia(shipmentId, who = S.logistica) {
  const params = new URLSearchParams({entidad: 'envio', id: shipmentId, nombre: 'firma-recibe.png', visibilidad: 'interna', categoria: 'evidencia_entrega'});
  const r = await http.raw(who, {method: 'POST', url: `/api/v1/archivos?${params}`, payload: PNG,
    headers: {'content-type': 'application/octet-stream', 'idempotency-key': randomUUID()}});
  return r;
}

test('permisos: sin logística 403; dirección y finanzas leen sin operar; la caja exige logistica.caja o finanzas.leer', async () => {
  // Sin sesión: 401 antes que cualquier otra comprobación.
  const anon = await app.inject({url: `${L}/centro`});
  assert.equal(anon.statusCode, 401);
  for (const url of ['/centro', '/flujo', '/envios', '/almacen', '/rutas', '/mensajero', '/acuses', '/recolecciones', '/custodia', '/alertas', '/caja', '/resumen', '/opciones']) {
    assert.equal((await http.get(S.tecnico, `${L}${url}`)).status, 403, url);
  }
  assert.equal((await http.post(S.tecnico, `${L}/envios`, {unit_ids: [randomUUID()]})).status, 403);
  assert.equal((await http.post(S.tecnico, `${L}/alertas/evaluacion`, {})).status, 403);
  ok(await http.get(S.lectura, `${L}/centro`));
  ok(await http.get(S.lectura, `${L}/caja`));
  const customer = (await owner.query("SELECT customer_id FROM customer_profiles WHERE laboratory_id=$1 AND code='CLN-001'", [config.labId])).rows[0].customer_id;
  const today = await hoy();
  assert.equal((await http.post(S.lectura, `${L}/recolecciones`, {customer_id: customer, pickup_date: today})).status, 403);
  // Finanzas: abre Logística (logistica.leer de la semilla 065) y la caja, pero no registra ni entrega efectivo.
  ok(await http.get(S.finanzas, `${L}/centro`));
  const caja = ok(await http.get(S.finanzas, `${L}/caja`));
  assert.equal(caja.permisos.recibir, true);
  assert.equal(caja.permisos.entregar, false);
  assert.equal((await http.post(S.finanzas, `${L}/caja`, {customer_id: customer, courier_staff_id: randomUUID(), amount: '10.00'})).status, 403);
  // Recepción y Coordinación leen Logística pero no la caja.
  assert.equal((await http.get(S.recepcion, `${L}/caja`)).status, 403);
  assert.equal((await http.get(S.coordinador, `${L}/caja`)).status, 403);
  ok(await http.get(S.coordinador, `${L}/centro`));
  // Parámetros inválidos: 400 después de autorizar.
  assert.equal((await http.get(S.logistica, `${L}/envios?estado=inventado`)).status, 400);
  assert.equal((await http.get(S.logistica, `${L}/envios/no-es-uuid`)).status, 400);
  assert.equal((await http.get(S.logistica, `${L}/envios/${randomUUID()}`)).status, 404);
});

test('salida completa: consolidar → empacar → sellar → ubicar → rutear → cargar → entregar con evidencia → acuse cerrado', async () => {
  // Inicio del recorrido: el control «el cobro no es un pago» cuenta solo pagos creados desde aquí (otras suites del
  // mismo cliente, como Finanzas, registran pagos legítimos antes).
  const inicioRecorrido = (await owner.query('SELECT clock_timestamp() AS t')).rows[0].t;
  const o = await ordenLista('CLN-003');
  const today = await hoy();
  // La UP lista aparece como candidata a consolidar y en la columna «consolidar» del Centro.
  const env0 = ok(await http.get(S.logistica, `${L}/envios`));
  assert.ok(env0.candidatos.some(g => g.units.some(u => u.unit_id === o.unitId)));
  assert.ok(ok(await http.get(S.logistica, `${L}/centro`)).cards.some(c => c.etapa === 'consolidar' && c.order_ids.includes(o.orderId)));
  // Validación: unidad inexistente y no lista.
  assert.equal((await http.post(S.logistica, `${L}/envios`, {unit_ids: [randomUUID()]})).status, 422);
  assert.equal((await http.post(S.logistica, `${L}/envios`, {unit_ids: []})).status, 400);
  const body = {unit_ids: [o.unitId]};
  const cr = await http.post(S.logistica, `${L}/envios`, body);
  ok(cr, 201);
  assert.match(cr.body.shipment_code, /^CONS-\d{5}$/);
  assert.match(cr.body.package_code, /^BULT-\d{5}$/);
  // Idempotencia: misma clave y cuerpo reproduce el acuse; mismo cuerpo con otra clave no duplica la UP.
  const replay = await http.post(S.logistica, `${L}/envios`, body, {key: cr.key});
  assert.deepEqual(replay.body, cr.body);
  const otra = await http.post(S.logistica, `${L}/envios`, {...body, collect_on_delivery: true}, {key: cr.key});
  assert.equal(otra.body.code, 'OPERACION_REUTILIZADA');
  const dup = await http.post(S.logistica, `${L}/envios`, body);
  assert.equal(dup.status, 409);
  assert.equal(dup.body.code, 'UNIDAD_YA_CONSOLIDADA');
  let s = await envio(cr.body.shipment_id);
  assert.equal(s.etapa, 'empacar');
  assert.equal(s.preparacion.liberacion_tecnica, true);
  let pkg = s.packages[0];
  // Sellar sin la receta completa: 422 (no hay auto-sellado al marcar el último paso).
  let r = await http.post(S.logistica, `${L}/bultos/${pkg.id}/sello`, {expected_revision: pkg.revision});
  assert.equal(r.status, 422);
  assert.equal(r.body.code, 'RECETA_INCOMPLETA');
  for (const item of pkg.checklist) {
    r = ok(await http.post(S.logistica, `${L}/bultos/${pkg.id}/receta`, {expected_revision: pkg.revision, item_id: item.id, hecho: true}));
    pkg = (await envio(s.id)).packages[0];
  }
  assert.equal(pkg.status, 'abierto', 'marcar la receta no sella');
  r = await http.post(S.logistica, `${L}/bultos/${pkg.id}/receta`, {expected_revision: '1', item_id: pkg.checklist[0].id, hecho: false});
  assert.equal(r.body.code, 'REVISION_CAMBIO');
  ok(await http.post(S.logistica, `${L}/bultos/${pkg.id}/sello`, {expected_revision: pkg.revision, seal_number: 'SEL-PRUEBA-1'}));
  pkg = (await envio(s.id)).packages[0];
  assert.equal(pkg.status, 'sellado');
  // Ubicación: celda bloqueada → 409; celda llena → 409; celda libre → 200 (sin movimiento de Inventarios).
  const almacen = ok(await http.get(S.logistica, `${L}/almacen`));
  assert.ok(almacen.pendientes.some(p => p.id === pkg.id));
  const bloqueada = almacen.celdas.find(c => c.blocked);
  r = await http.post(S.logistica, `${L}/bultos/${pkg.id}/ubicacion`, {expected_revision: pkg.revision, cell_id: bloqueada.id});
  assert.equal(r.body.code, 'CELDA_BLOQUEADA');
  const llena = almacen.celdas.find(c => !c.blocked && c.packages.length >= c.capacity);
  if (llena) assert.equal((await http.post(S.logistica, `${L}/bultos/${pkg.id}/ubicacion`, {expected_revision: pkg.revision, cell_id: llena.id})).body.code, 'CELDA_LLENA');
  const movimientos = (await owner.query('SELECT count(*)::int AS n FROM stock_movements WHERE laboratory_id=$1', [config.labId])).rows[0].n;
  const cell = await celdaLibre();
  ok(await http.post(S.logistica, `${L}/bultos/${pkg.id}/ubicacion`, {expected_revision: pkg.revision, cell_id: cell.id}));
  assert.equal((await owner.query('SELECT count(*)::int AS n FROM stock_movements WHERE laboratory_id=$1', [config.labId])).rows[0].n, movimientos);
  s = await envio(s.id);
  assert.equal(s.etapa, 'rutear');
  // Despacho: sin ventana confirmada no se asigna; la ventana debe coincidir con la fecha de la ruta.
  const courier = (await owner.query("SELECT id FROM staff_members WHERE laboratory_id=$1 AND employee_code='MEN-02'", [config.labId])).rows[0].id;
  assert.equal((await http.post(S.logistica, `${L}/rutas`, {route_date: today, courier_staff_id: randomUUID()})).body.code, 'MENSAJERO_INVALIDO');
  const tecnicoStaff = (await owner.query("SELECT id FROM staff_members WHERE laboratory_id=$1 AND employee_code='EMP-01'", [config.labId])).rows[0].id;
  assert.equal((await http.post(S.logistica, `${L}/rutas`, {route_date: today, courier_staff_id: tecnicoStaff})).body.code, 'MENSAJERO_INVALIDO');
  const ru = ok(await http.post(S.logistica, `${L}/rutas`, {route_date: today, courier_staff_id: courier, zone_code: 'sur'}), 201);
  assert.equal(ru.capacity_bultos, '6', 'capacidad por defecto desde logistica.despacho');
  r = await http.post(S.logistica, `${L}/envios/${s.id}/ruta`, {expected_revision: s.revision, route_id: ru.route_id});
  assert.equal(r.body.code, 'VENTANA_PENDIENTE');
  ok(await http.post(S.logistica, `${L}/envios/${s.id}/datos`, {expected_revision: s.revision, window_date: today, window_start: '16:00', window_end: '18:00'}));
  s = await envio(s.id);
  ok(await http.post(S.logistica, `${L}/envios/${s.id}/ruta`, {expected_revision: s.revision, route_id: ru.route_id}));
  s = await envio(s.id);
  // Cargar antes de publicar: 409.
  assert.equal((await http.post(S.logistica, `${L}/envios/${s.id}/carga`, {expected_revision: s.revision})).body.code, 'RUTA_NO_PUBLICADA');
  let route = ok(await http.get(S.logistica, `${L}/rutas`)).rutas.find(x => x.id === ru.route_id);
  assert.equal(route.paradas.length, 1);
  assert.equal(route.carga_bultos, 1);
  ok(await http.post(S.logistica, `${L}/rutas/${ru.route_id}/publicacion`, {expected_revision: route.revision}));
  route = ok(await http.get(S.logistica, `${L}/rutas`)).rutas.find(x => x.id === ru.route_id);
  assert.equal((await http.post(S.logistica, `${L}/rutas/${ru.route_id}/publicacion`, {expected_revision: route.revision})).body.code, 'TRANSICION_INVALIDA');
  // Mensajero: la parada aparece en su vista; cargar = escanear salida del almacén (custodia → mensajero).
  let m = ok(await http.get(S.logistica, `${L}/mensajero?staff_id=${courier}`));
  let parada = m.rutas.flatMap(x => x.paradas).find(p => p.shipment_id === s.id);
  assert.equal(parada.estado, 'pendiente');
  ok(await http.post(S.logistica, `${L}/envios/${s.id}/carga`, {expected_revision: parada.revision}));
  s = await envio(s.id);
  assert.equal(s.status, 'en_ruta');
  assert.equal(s.packages[0].status, 'en_ruta');
  assert.equal(s.packages[0].cell_id, null, 'la celda queda libre al salir');
  assert.equal(s.packages[0].custodian.kind, 'mensajero');
  // Entrega: sin evidencia (configuración exigir_evidencia) → 409; con foto/firma adjunta → entregarUnidades.
  r = await http.post(S.logistica, `${L}/envios/${s.id}/entrega`, {expected_revision: s.revision, received_by: 'Recepción de la clínica (prueba)'});
  assert.equal(r.body.code, 'EVIDENCIA_REQUERIDA');
  assert.equal((await subirEvidencia(s.id, S.lectura)).status, 403, 'subir evidencia exige logistica.operar');
  ok(await subirEvidencia(s.id), 201);
  const ent = ok(await http.post(S.logistica, `${L}/envios/${s.id}/entrega`, {expected_revision: s.revision, received_by: 'Recepción de la clínica (prueba)',
    cobro: {amount: '350.00', receipt_reference: 'RCB-PRUEBA'}}));
  assert.deepEqual(ent.delivered_units, [o.unitCode]);
  assert.deepEqual(ent.orders_delivered, [o.folio]);
  assert.equal(ent.shipment_status, 'entregada');
  assert.equal(ent.dispatch_status, 'entregado');
  assert.match(ent.cash_folio, /^CJ-\d{5}$/);
  const del = (await owner.query(`SELECT d.source,d.received_by,d.evidence,(SELECT count(*)::int FROM logistics_dispatch_deliveries x WHERE x.delivery_id=d.id) AS ligada
    FROM order_deliveries d WHERE d.laboratory_id=$1 AND d.order_id=$2`, [config.labId, o.orderId])).rows;
  assert.equal(del.length, 1);
  assert.equal(del[0].source, 'logistica');
  assert.equal(del[0].ligada, 1);
  assert.match(del[0].evidence, /evidencia/);
  // La orden queda entregada y el tablero ya no puede volver a entregarla (sin duplicados).
  const d = ok(await http.get(S.coordinador, `/api/v1/tablero/ordenes/${o.orderId}`));
  assert.equal(d.estado_general, 'entregada');
  r = await http.post(S.logistica, `/api/v1/tablero/ordenes/${o.orderId}/entrega`, {received_by: 'Duplicado (prueba)'});
  assert.equal(r.status, 409);
  assert.equal(r.body.code, 'SIN_UNIDADES_LISTAS');
  // Acuse (Recepción final) y cierre; la ruta se cierra sin paradas pendientes.
  const ac = ok(await http.get(S.logistica, `${L}/acuses`)).items.find(x => x.shipment_id === s.id);
  assert.equal(ac.status, 'entregado');
  assert.equal(ac.delivered_count, 1);
  assert.equal(ac.evidencias, 1);
  ok(await http.post(S.logistica, `${L}/acuses/${ac.id}/cierre`, {expected_revision: ac.revision}));
  const ac2 = ok(await http.get(S.logistica, `${L}/acuses`)).items.find(x => x.id === ac.id);
  assert.equal(ac2.cierre, 'cerrado');
  assert.equal((await http.post(S.logistica, `${L}/acuses/${ac.id}/cierre`, {expected_revision: ac2.revision})).body.code, 'ACUSE_CERRADO');
  route = ok(await http.get(S.logistica, `${L}/rutas`)).rutas.find(x => x.id === ru.route_id);
  ok(await http.post(S.logistica, `${L}/rutas/${ru.route_id}/cierre`, {expected_revision: route.revision}));
  // Cadena de custodia append-only del bulto, de la creación a la entrega.
  const ev = ok(await http.get(S.lectura, `${L}/custodia/bultos/${pkg.id}/eventos`)).items.map(e => e.type);
  assert.deepEqual(ev, ['creado', 'unidad_agregada', 'sellado', 'ubicado', 'retirado_celda', 'cargado', 'entregado']);
  await assert.rejects(owner.query("UPDATE logistics_custody_events SET detail='x' WHERE laboratory_id=$1 AND package_id=$2", [config.labId, pkg.id]));
  await assert.rejects(owner.query("UPDATE logistics_packages SET status='abierto',sealed_at=NULL,sealed_by=NULL,seal_number=NULL,delivered_at=NULL,revision=revision+1 WHERE laboratory_id=$1 AND id=$2",
    [config.labId, pkg.id]), 'un bulto entregado es final');
  const cadena = ok(await http.get(S.logistica, `${L}/custodia?q=${o.folio}`)).items.find(x => x.order_id === o.orderId);
  assert.deepEqual(cadena.pasos.map(p => p.estado), ['ok', 'ok', 'ok', 'ok', 'ok', 'ok', 'ok']);
  // Bitácora de la orden con los hechos logísticos.
  const act = ok(await http.get(S.coordinador, `/api/v1/tablero/ordenes/${o.orderId}/actividad`)).items.map(e => e.type);
  for (const t of ['logistica_consolidada', 'logistica_en_ruta', 'orden_entregada', 'evidencia_subido']) assert.ok(act.includes(t), t);
  // El cobro quedó como custodia de efectivo (no como pago).
  const pagos = (await owner.query('SELECT count(*)::int AS n FROM payments WHERE laboratory_id=$1 AND customer_id=$2 AND created_at>=$3', [config.labId, o.customerId, inicioRecorrido])).rows[0].n;
  assert.equal(pagos, 0);
  const caja = ok(await http.get(S.logistica, `${L}/caja`)).items.find(x => x.folio === ent.cash_folio);
  assert.equal(caja.status, 'en_custodia');
  assert.equal(caja.amount, '350.00');
});

test('incidencia y devolución desde ruta: el bulto regresa sin entregarse y el acuse cierra balanceado', async () => {
  const e = await envioListo('CLN-003');
  const route = await rutaPublicada([e.shipmentId]);
  let s = await envio(e.shipmentId);
  ok(await http.post(S.logistica, `${L}/envios/${s.id}/carga`, {expected_revision: s.revision}));
  s = await envio(s.id);
  const incidente = {stage: 'entrega', shipment_id: s.id, expected_revision: s.revision, type_code: 'ausencia', description: 'Nadie recibe en la clínica (prueba)'};
  assert.equal((await http.post(S.logistica, `${L}/incidencias`, {...incidente, type_code: 'no-existe'})).status, 422);
  const inc = ok(await http.post(S.logistica, `${L}/incidencias`, incidente), 201);
  assert.match(inc.incident_code, /^INC-\d{5}$/);
  const aviso = (await owner.query("SELECT severity,audience_permission FROM notifications WHERE laboratory_id=$1 AND kind='logistica.incidencia' AND entity_id=$2", [config.labId, inc.incident_id])).rows[0];
  assert.deepEqual(aviso, {severity: 'critica', audience_permission: 'logistica.leer'});
  const m = ok(await http.get(S.logistica, `${L}/mensajero?staff_id=${route.courier}`));
  assert.equal(m.rutas.flatMap(x => x.paradas).find(p => p.shipment_id === s.id).estado, 'incidencia');
  assert.ok(ok(await http.get(S.logistica, `${L}/alertas`)).alertas.some(a => a.id === `incidencia:${inc.incident_id}` && a.severidad === 'critica'));
  assert.ok(ok(await http.get(S.logistica, `${L}/centro`)).cards.some(c => c.shipment_id === s.id && c.etapa === 'resolver'));
  // El acuse no cierra mientras haya bultos con el mensajero.
  let ac = ok(await http.get(S.logistica, `${L}/acuses`)).items.find(x => x.shipment_id === s.id);
  assert.equal(ac.status, 'incidencia');
  assert.equal((await http.post(S.logistica, `${L}/acuses/${ac.id}/cierre`, {expected_revision: ac.revision})).body.code, 'ACUSE_DESBALANCEADO');
  s = await envio(s.id);
  assert.equal((await http.post(S.logistica, `${L}/envios/${s.id}/devolucion`, {expected_revision: s.revision})).status, 400, 'devolver exige motivo');
  // DV-1201-08 (David, 2026-12-01): «no entregado» exige evidencia (foto de la parada), también a Logística.
  const sinFoto = await http.post(S.logistica, `${L}/envios/${s.id}/devolucion`, {expected_revision: s.revision, motivo: 'Clínica cerrada (prueba)'});
  assert.deepEqual([sinFoto.status, sinFoto.body.code], [409, 'EVIDENCIA_REQUERIDA']);
  ok(await subirEvidencia(s.id), 201);
  s = await envio(s.id);
  const dev = ok(await http.post(S.logistica, `${L}/envios/${s.id}/devolucion`, {expected_revision: s.revision, motivo: 'Clínica cerrada (prueba)'}));
  assert.equal(dev.dispatch_status, 'devuelto');
  s = await envio(s.id);
  assert.equal(s.status, 'resguardo', 'DV-1201-07: el paquete que regresa sin entregar queda en «resguardo»');
  assert.equal(s.route_id, null);
  assert.equal(s.packages[0].status, 'sellado');
  assert.equal(s.packages[0].cell_id, null);
  assert.equal(s.incidents.length, 0, 'la devolución resuelve la incidencia');
  // LOG-04 (DV-1130-07): el bulto devuelto abre siempre su pendiente de revisión en Calidad, y Calidad lo revisa una sola vez.
  const pend = ok(await http.get(S.calidad, '/api/v1/calidad/devoluciones?estado=pendiente')).items.filter(x => x.shipment_code === s.code);
  assert.equal(pend.length, 1, 'un bulto devuelto, un pendiente');
  assert.equal(pend[0].package_code, s.packages[0].code);
  assert.equal(pend[0].reason, 'Clínica cerrada (prueba)');
  assert.equal((await http.post(S.logistica, `/api/v1/calidad/devoluciones/${pend[0].id}/revision`, {expected_revision: pend[0].revision, outcome: 'liberar', resolution: 'x'})).status, 403, 'Logística no revisa');
  assert.equal((await http.post(S.calidad, `/api/v1/calidad/devoluciones/${pend[0].id}/revision`, {expected_revision: pend[0].revision, outcome: 'liberar'})).status, 400, 'la revisión exige nota');
  assert.equal((await http.post(S.calidad, `/api/v1/calidad/devoluciones/${pend[0].id}/revision`, {expected_revision: pend[0].revision, resolution: 'sin resultado (prueba)'})).status, 400, 'la revisión exige resultado');
  const rev = ok(await http.post(S.calidad, `/api/v1/calidad/devoluciones/${pend[0].id}/revision`, {expected_revision: pend[0].revision, outcome: 'liberar', resolution: 'Revisado por Calidad (prueba)'}));
  assert.equal(rev.status, 'revisado');
  assert.equal((await http.post(S.calidad, `/api/v1/calidad/devoluciones/${pend[0].id}/revision`, {expected_revision: pend[0].revision, outcome: 'liberar', resolution: 'vieja'})).body.code, 'REVISION_CAMBIO', 'revisión vieja');
  assert.equal((await http.get(S.recepcion, '/api/v1/calidad/devoluciones')).status, 403, 'sin calidad.leer ni produccion.leer');
  assert.equal((await http.get(S.calidad, '/api/v1/calidad/devoluciones?estado=otro')).status, 400, 'estado inválido');
  assert.equal((await http.post(S.calidad, `/api/v1/calidad/devoluciones/${randomUUID()}/revision`, {expected_revision: '1', outcome: 'liberar', resolution: 'x'})).status, 404, 'id inexistente');
  assert.equal((await http.post(S.calidad, `/api/v1/calidad/devoluciones/${pend[0].id}/revision`, {expected_revision: rev.revision, outcome: 'liberar', resolution: 'otra vez'})).body.code, 'DEVOLUCION_REVISADA');
  assert.equal(ok(await http.get(S.calidad, '/api/v1/calidad/devoluciones?estado=pendiente')).items.filter(x => x.shipment_code === s.code).length, 0);
  const up = (await owner.query('SELECT status FROM production_units WHERE laboratory_id=$1 AND id=$2', [config.labId, e.unitId])).rows[0];
  assert.equal(up.status, 'lista', 'la UP no se entregó');
  ac = ok(await http.get(S.logistica, `${L}/acuses`)).items.find(x => x.id === ac.id);
  assert.equal(ac.returned_count, 1);
  ok(await http.post(S.logistica, `${L}/acuses/${ac.id}/cierre`, {expected_revision: ac.revision}));
  const rutaDespues = ok(await http.get(S.logistica, `${L}/rutas`)).rutas.find(x => x.id === route.routeId);
  ok(await http.post(S.logistica, `${L}/rutas/${route.routeId}/cierre`, {expected_revision: rutaDespues.revision}));
  // Reabrir con motivo y cancelar el envío: la UP vuelve a estar disponible para consolidar.
  const pkg = s.packages[0];
  assert.equal((await http.post(S.logistica, `${L}/bultos/${pkg.id}/reapertura`, {expected_revision: pkg.revision})).status, 400);
  ok(await http.post(S.logistica, `${L}/bultos/${pkg.id}/reapertura`, {expected_revision: pkg.revision, motivo: 'Revisar contenido (prueba)'}));
  s = await envio(s.id);
  ok(await http.post(S.logistica, `${L}/envios/${s.id}/cancelacion`, {expected_revision: s.revision, motivo: 'Se reprograma (prueba)'}));
  const cand = ok(await http.get(S.logistica, `${L}/envios`)).candidatos;
  assert.ok(cand.some(g => g.units.some(u => u.unit_id === e.unitId)));
  const ev = ok(await http.get(S.logistica, `${L}/custodia/bultos/${pkg.id}/eventos`)).items.map(x => x.type);
  for (const t of ['cargado', 'incidencia', 'devuelto', 'reabierto', 'cancelado']) assert.ok(ev.includes(t), t);
});

test('despacho: capacidad por ruta, readiness, secuencia y entrega parcial', async () => {
  const a = await envioListo('CLN-003');
  const b = await envioListo('CLN-003');
  const today = await hoy();
  const courier = (await owner.query("SELECT id FROM staff_members WHERE laboratory_id=$1 AND employee_code='MEN-02'", [config.labId])).rows[0].id;
  const ru = ok(await http.post(S.logistica, `${L}/rutas`, {route_date: today, courier_staff_id: courier, capacity_bultos: 1}), 201);
  let sa = await envio(a.shipmentId), sb = await envio(b.shipmentId);
  ok(await http.post(S.logistica, `${L}/envios/${sa.id}/ruta`, {expected_revision: sa.revision, route_id: ru.route_id}));
  const r = await http.post(S.logistica, `${L}/envios/${sb.id}/ruta`, {expected_revision: sb.revision, route_id: ru.route_id});
  assert.equal(r.status, 409);
  assert.equal(r.body.code, 'CAPACIDAD_EXCEDIDA');
  let route = ok(await http.get(S.logistica, `${L}/rutas`)).rutas.find(x => x.id === ru.route_id);
  ok(await http.post(S.logistica, `${L}/rutas/${ru.route_id}/datos`, {expected_revision: route.revision, capacity_bultos: 2}));
  sb = await envio(b.shipmentId);
  ok(await http.post(S.logistica, `${L}/envios/${sb.id}/ruta`, {expected_revision: sb.revision, route_id: ru.route_id}));
  // Secuencia: debe incluir exactamente las paradas; el orden queda persistido.
  route = ok(await http.get(S.logistica, `${L}/rutas`)).rutas.find(x => x.id === ru.route_id);
  assert.deepEqual(route.paradas.map(p => p.shipment_id), [a.shipmentId, b.shipmentId]);
  assert.equal((await http.post(S.logistica, `${L}/rutas/${ru.route_id}/secuencia`, {expected_revision: route.revision, shipment_ids: [b.shipmentId]})).status, 422);
  ok(await http.post(S.logistica, `${L}/rutas/${ru.route_id}/secuencia`, {expected_revision: route.revision, shipment_ids: [b.shipmentId, a.shipmentId]}));
  route = ok(await http.get(S.logistica, `${L}/rutas`)).rutas.find(x => x.id === ru.route_id);
  assert.deepEqual(route.paradas.map(p => p.shipment_id), [b.shipmentId, a.shipmentId]);
  // Retirar una parada y cancelar la ruta en borrador devuelve los envíos a «por rutear».
  sa = await envio(a.shipmentId);
  ok(await http.post(S.logistica, `${L}/envios/${sa.id}/ruta`, {expected_revision: sa.revision, route_id: null}));
  route = ok(await http.get(S.logistica, `${L}/rutas`)).rutas.find(x => x.id === ru.route_id);
  assert.equal((await http.post(S.logistica, `${L}/rutas/${ru.route_id}/cancelacion`, {expected_revision: route.revision})).status, 400);
  ok(await http.post(S.logistica, `${L}/rutas/${ru.route_id}/cancelacion`, {expected_revision: route.revision, motivo: 'Mensajero no disponible (prueba)'}));
  sb = await envio(b.shipmentId);
  assert.equal(sb.route_id, null);
  assert.equal(sb.etapa, 'rutear');
  // Entrega parcial: un envío con dos bultos; se entrega uno y el otro se devuelve.
  const o = await ordenLista('CLN-003');
  const o2 = await ordenLista('CLN-003');
  const cr = ok(await http.post(S.logistica, `${L}/envios`, {unit_ids: [o.unitId, o2.unitId], window_date: today, window_start: '16:00', window_end: '18:00'}), 201);
  let s = await envio(cr.shipment_id);
  const nb = ok(await http.post(S.logistica, `${L}/envios/${s.id}/bultos`, {expected_revision: s.revision, unit_ids: [o2.unitId], description: 'Segundo bulto (prueba)'}), 201);
  s = await envio(s.id);
  assert.equal(s.packages.length, 2);
  for (let pkg of s.packages) {
    for (const item of pkg.checklist.filter(i => i.required)) {
      ok(await http.post(S.logistica, `${L}/bultos/${pkg.id}/receta`, {expected_revision: pkg.revision, item_id: item.id, hecho: true}));
      pkg = (await envio(s.id)).packages.find(p => p.id === pkg.id);
    }
    ok(await http.post(S.logistica, `${L}/bultos/${pkg.id}/sello`, {expected_revision: pkg.revision}));
    pkg = (await envio(s.id)).packages.find(p => p.id === pkg.id);
    ok(await http.post(S.logistica, `${L}/bultos/${pkg.id}/ubicacion`, {expected_revision: pkg.revision, cell_id: (await celdaLibre()).id}));
  }
  const ruta2 = await rutaPublicada([s.id]);
  s = await envio(s.id);
  ok(await http.post(S.logistica, `${L}/envios/${s.id}/carga`, {expected_revision: s.revision}));
  ok(await subirEvidencia(s.id), 201);
  s = await envio(s.id);
  const parcial = ok(await http.post(S.logistica, `${L}/envios/${s.id}/entrega`, {expected_revision: s.revision, received_by: 'Recepción (prueba parcial)',
    package_ids: [s.packages.find(p => p.id !== nb.package_id).id]}));
  assert.equal(parcial.dispatch_status, 'parcial');
  assert.equal(parcial.shipment_status, 'en_ruta');
  assert.deepEqual(parcial.delivered_units, [o.unitCode]);
  s = await envio(s.id);
  ok(await subirEvidencia(s.id), 201);
  s = await envio(s.id);
  ok(await http.post(S.logistica, `${L}/envios/${s.id}/devolucion`, {expected_revision: s.revision, motivo: 'Rechazado por la clínica (prueba)'}));
  const ac = ok(await http.get(S.logistica, `${L}/acuses`)).items.find(x => x.shipment_id === s.id);
  assert.equal(ac.status, 'parcial');
  assert.equal(ac.delivered_count + ac.returned_count, ac.packages_count);
  const ups = (await owner.query('SELECT id,status FROM production_units WHERE laboratory_id=$1 AND id=ANY($2::uuid[])', [config.labId, [o.unitId, o2.unitId]])).rows;
  assert.equal(ups.find(u => u.id === o.unitId).status, 'entregada');
  assert.equal(ups.find(u => u.id === o2.unitId).status, 'lista');
  void ruta2;
  // Limpieza: los envíos de prueba que quedaron ubicados se cancelan y liberan sus celdas.
  for (const id of [a.shipmentId, b.shipmentId]) {
    const x = await envio(id);
    ok(await http.post(S.logistica, `${L}/envios/${id}/cancelacion`, {expected_revision: x.revision, motivo: 'Limpieza de la prueba'}));
  }
});

test('recolecciones: programar, salir, recolectar, recibir con diferencia y vincular a órdenes existentes (nunca crea órdenes)', async () => {
  const today = await hoy();
  const cli = Object.fromEntries((await owner.query("SELECT code,customer_id FROM customer_profiles WHERE laboratory_id=$1 AND code IN ('CLN-001','CLN-002')", [config.labId])).rows
    .map(x => [x.code, x.customer_id]));
  const courier = (await owner.query("SELECT id FROM staff_members WHERE laboratory_id=$1 AND employee_code='MEN-01'", [config.labId])).rows[0].id;
  const ordenesAntes = (await owner.query('SELECT count(*)::int AS n FROM orders WHERE laboratory_id=$1', [config.labId])).rows[0].n;
  assert.equal((await http.post(S.logistica, `${L}/recolecciones`, {customer_id: cli['CLN-001'], pickup_date: '2000-01-01'})).status, 422);
  assert.equal((await http.post(S.logistica, `${L}/recolecciones`, {customer_id: cli['CLN-001'], pickup_date: today, window_start: '12:00'})).status, 400);
  const rc = ok(await http.post(S.logistica, `${L}/recolecciones`, {customer_id: cli['CLN-001'], pickup_date: today, window_start: '11:00', window_end: '12:00',
    expected_cases: 2, notes: 'Impresiones superior e inferior (prueba)'}), 201);
  assert.match(rc.pickup_code, /^RC-\d{5}$/);
  const get = async () => ok(await http.get(S.logistica, `${L}/recolecciones?fecha=${today}`)).items.find(x => x.id === rc.pickup_id);
  let p = await get();
  assert.equal((await http.post(S.logistica, `${L}/recolecciones/${p.id}/estado`, {expected_revision: p.revision, status: 'en_ruta'})).body.code, 'MENSAJERO_REQUERIDO');
  ok(await http.post(S.logistica, `${L}/recolecciones/${p.id}/datos`, {expected_revision: p.revision, courier_staff_id: courier}));
  p = await get();
  assert.equal((await http.post(S.logistica, `${L}/recolecciones/${p.id}/estado`, {expected_revision: p.revision, status: 'recibida', cases: 2})).status, 200,
    'programada → recibida (entregada en mostrador) es válida');
  // Otra recolección para el recorrido completo con diferencia de casos.
  const rc2 = ok(await http.post(S.logistica, `${L}/recolecciones`, {customer_id: cli['CLN-001'], pickup_date: today, courier_staff_id: courier, expected_cases: 3}), 201);
  const get2 = async () => ok(await http.get(S.logistica, `${L}/recolecciones?fecha=${today}`)).items.find(x => x.id === rc2.pickup_id);
  p = await get2();
  ok(await http.post(S.logistica, `${L}/recolecciones/${p.id}/estado`, {expected_revision: p.revision, status: 'en_ruta'}));
  p = await get2();
  assert.equal((await http.post(S.logistica, `${L}/recolecciones/${p.id}/estado`, {expected_revision: p.revision, status: 'recolectada'})).body.code, 'CASOS_REQUERIDOS');
  ok(await http.post(S.logistica, `${L}/recolecciones/${p.id}/estado`, {expected_revision: p.revision, status: 'recolectada', cases: 3}));
  p = await get2();
  assert.equal((await http.post(S.logistica, `${L}/recolecciones/${p.id}/estado`, {expected_revision: p.revision, status: 'recibida', cases: 2})).body.code, 'MOTIVO_REQUERIDO');
  ok(await http.post(S.logistica, `${L}/recolecciones/${p.id}/estado`, {expected_revision: p.revision, status: 'recibida', cases: 2, motivo: 'Un modelo llegó fracturado (prueba)'}));
  p = await get2();
  assert.equal(p.status, 'recibida');
  assert.equal(p.received_cases, 2);
  assert.equal((await http.post(S.logistica, `${L}/recolecciones/${p.id}/estado`, {expected_revision: p.revision, status: 'cancelada', motivo: 'x'})).body.code, 'TRANSICION_INVALIDA');
  // Vincular: solo órdenes ya capturadas del mismo cliente.
  const propia = await capturarOrden(http, S.recepcion, {customerCode: 'CLN-001', variant: 'Rebase de prótesis · EJEMPLO'});
  const ajena = await capturarOrden(http, S.recepcion, {customerCode: 'CLN-002', variant: 'Rebase de prótesis · EJEMPLO'});
  const cands = ok(await http.get(S.logistica, `${L}/recolecciones/${p.id}/ordenes-candidatas`)).items;
  assert.ok(cands.some(x => x.order_id === propia.orderId));
  assert.ok(!cands.some(x => x.order_id === ajena.orderId));
  assert.equal((await http.post(S.logistica, `${L}/recolecciones/${p.id}/ordenes`, {expected_revision: p.revision, order_id: ajena.orderId, accion: 'vincular'})).body.code, 'CLIENTE_DISTINTO');
  ok(await http.post(S.logistica, `${L}/recolecciones/${p.id}/ordenes`, {expected_revision: p.revision, order_id: propia.orderId, accion: 'vincular'}));
  p = await get2();
  assert.deepEqual(p.orders.map(x => x.order_id), [propia.orderId]);
  assert.equal((await http.post(S.logistica, `${L}/recolecciones/${p.id}/ordenes`, {expected_revision: p.revision, order_id: propia.orderId, accion: 'vincular'})).body.code, 'YA_VINCULADA');
  assert.equal((await http.post(S.logistica, `${L}/recolecciones/${p.id}/ordenes`, {expected_revision: p.revision, order_id: propia.orderId, accion: 'desvincular'})).status, 400);
  ok(await http.post(S.logistica, `${L}/recolecciones/${p.id}/ordenes`, {expected_revision: p.revision, order_id: propia.orderId, accion: 'desvincular', motivo: 'Vinculada por error (prueba)'}));
  p = await get2();
  assert.equal(p.orders.length, 0);
  const act = ok(await http.get(S.coordinador, `/api/v1/tablero/ordenes/${propia.orderId}/actividad`)).items.map(e => e.type);
  assert.ok(act.includes('recoleccion_vinculada') && act.includes('recoleccion_desvinculada'));
  // Las únicas órdenes nuevas son las dos capturadas en Órdenes por la prueba.
  assert.equal((await owner.query('SELECT count(*)::int AS n FROM orders WHERE laboratory_id=$1', [config.labId])).rows[0].n, ordenesAntes + 2);
  // Incidencia de recolección y su resolución.
  const rc3 = ok(await http.post(S.logistica, `${L}/recolecciones`, {customer_id: cli['CLN-002'], pickup_date: today}), 201);
  let p3 = ok(await http.get(S.logistica, `${L}/recolecciones?fecha=${today}`)).items.find(x => x.id === rc3.pickup_id);
  const inc = ok(await http.post(S.logistica, `${L}/incidencias`, {stage: 'recoleccion', pickup_id: p3.id, expected_revision: p3.revision, type_code: 'direccion',
    description: 'No se localiza el consultorio (prueba)'}), 201);
  p3 = ok(await http.get(S.logistica, `${L}/recolecciones?fecha=${today}`)).items.find(x => x.id === rc3.pickup_id);
  assert.equal(p3.incidents.length, 1);
  ok(await http.post(S.logistica, `${L}/incidencias/${inc.incident_id}/resolucion`, {expected_revision: p3.incidents[0].revision, resolution: 'Se confirmó la dirección por teléfono (prueba)'}));
  assert.equal((await http.post(S.logistica, `${L}/incidencias/${inc.incident_id}/resolucion`, {expected_revision: '2', resolution: 'otra'})).body.code, 'INCIDENCIA_RESUELTA');
});

test('caja: custodia de efectivo → entrega a Finanzas → recepción con diferencia → conciliación con un pago registrado por Finanzas', async () => {
  const customer = (await owner.query("SELECT customer_id FROM customer_profiles WHERE laboratory_id=$1 AND code='CLN-004'", [config.labId])).rows[0].customer_id;
  const courier = (await owner.query("SELECT id FROM staff_members WHERE laboratory_id=$1 AND employee_code='MEN-01'", [config.labId])).rows[0].id;
  assert.equal((await http.post(S.logistica, `${L}/caja`, {customer_id: customer, courier_staff_id: courier, amount: '0.00'})).status, 400);
  assert.equal((await http.post(S.logistica, `${L}/caja`, {customer_id: customer, courier_staff_id: courier, amount: '12.345'})).status, 400);
  const x = ok(await http.post(S.logistica, `${L}/caja`, {customer_id: customer, courier_staff_id: courier, amount: '1500.00', note: 'Cobro en mostrador (prueba)'}), 201);
  assert.match(x.folio, /^CJ-\d{5}$/);
  const fila = async id => ok(await http.get(S.logistica, `${L}/caja`)).items.find(i => i.id === id);
  let it = await fila(x.custody_id);
  assert.equal((await http.post(S.finanzas, `${L}/caja/${it.id}/entrega`, {expected_revision: it.revision})).status, 403);
  ok(await http.post(S.logistica, `${L}/caja/${it.id}/entrega`, {expected_revision: it.revision, note: 'Sobre cerrado (prueba)'}));
  it = await fila(x.custody_id);
  assert.equal(it.status, 'entregado');
  assert.equal((await owner.query("SELECT audience_permission FROM notifications WHERE laboratory_id=$1 AND kind='logistica.efectivo_por_recibir' AND entity_id=$2",
    [config.labId, it.id])).rows[0].audience_permission, 'finanzas.cobranza');
  // Logística no confirma la recepción (no tiene finanzas.cobranza).
  assert.equal((await http.post(S.logistica, `${L}/caja/${it.id}/recepcion`, {expected_revision: it.revision, counted_amount: '1500.00'})).status, 403);
  assert.equal((await http.post(S.finanzas, `${L}/caja/${it.id}/recepcion`, {expected_revision: it.revision, counted_amount: '1450.00'})).body.code, 'MOTIVO_REQUERIDO');
  const rec = ok(await http.post(S.finanzas, `${L}/caja/${it.id}/recepcion`, {expected_revision: it.revision, counted_amount: '1450.00', difference_reason: 'Faltante en el sobre (prueba)'}));
  assert.equal(rec.status, 'diferencia');
  assert.equal(rec.difference, '-50.00');
  it = await fila(x.custody_id);
  assert.equal(it.counted_amount, '1450.00');
  // Segregación: quien entrega el efectivo no puede confirmar su recepción (aunque tenga ambos permisos).
  const y = ok(await http.post(S.admin, `${L}/caja`, {customer_id: customer, courier_staff_id: courier, amount: '200.00'}), 201);
  let iy = await fila(y.custody_id);
  ok(await http.post(S.admin, `${L}/caja/${iy.id}/entrega`, {expected_revision: iy.revision}));
  iy = await fila(y.custody_id);
  assert.equal((await http.post(S.admin, `${L}/caja/${iy.id}/recepcion`, {expected_revision: iy.revision, counted_amount: '200.00'})).body.code, 'SEGREGACION_FUNCIONES');
  ok(await http.post(S.finanzas, `${L}/caja/${iy.id}/recepcion`, {expected_revision: iy.revision, counted_amount: '200.00'}));
  // Conciliación: el pago lo registra Finanzas con su comando registrarPago (contexto propio con la facultad
  // payments.manual.record); Logística solo lo vincula si coincide cliente, método, fecha e importe contado.
  const ctx = (await owner.query("SELECT id FROM order_contexts WHERE laboratory_id=$1 AND user_id=$2 AND kind='lab_admin'", [config.labId, USERS.finanzas])).rows[0].id;
  const pago = async amount => {
    const cuenta = ok(await http.get(S.finanzas, `/api/v1/finanzas/cuentas/${customer}`));
    return ok(await http.post(S.finanzas, '/api/v1/finanzas/pagos', {context_id: ctx, customer_id: customer, amount, method: 'efectivo',
      received_on: cuenta.hoy, expected_account_revision: cuenta.revision}), 201).payment_id;
  };
  const malo = await pago('1500.00');
  const bueno = await pago('1450.00');
  const cands = ok(await http.get(S.finanzas, `${L}/caja/${it.id}/pagos-candidatos`)).items.map(p => p.id);
  assert.ok(cands.includes(bueno) && cands.includes(malo));
  assert.equal((await http.get(S.logistica, `${L}/caja/${it.id}/pagos-candidatos`)).status, 403);
  assert.equal((await http.post(S.finanzas, `${L}/caja/${it.id}/conciliacion`, {expected_revision: it.revision, payment_id: malo})).body.code, 'IMPORTE_DISTINTO');
  const con = ok(await http.post(S.finanzas, `${L}/caja/${it.id}/conciliacion`, {expected_revision: it.revision, payment_id: bueno}));
  assert.equal(con.status, 'conciliado');
  iy = await fila(y.custody_id);
  assert.equal((await http.post(S.finanzas, `${L}/caja/${iy.id}/conciliacion`, {expected_revision: iy.revision, payment_id: bueno})).body.code, 'PAGO_YA_VINCULADO');
  // Caja ≠ pago: ningún registro de efectivo creó pagos ni aplicaciones.
  const ev = (await owner.query('SELECT type FROM logistics_cash_events WHERE laboratory_id=$1 AND custody_id=$2 ORDER BY seq', [config.labId, it.id])).rows.map(e => e.type);
  assert.deepEqual(ev, ['registrado', 'entregado_finanzas', 'diferencia', 'conciliado']);
  const apps = (await owner.query('SELECT count(*)::int AS n FROM payment_applications WHERE laboratory_id=$1 AND payment_id=$2', [config.labId, bueno])).rows[0].n;
  assert.equal(apps, 0);
  await assert.rejects(owner.query("UPDATE logistics_cash_custody SET amount=1,revision=revision+1 WHERE laboratory_id=$1 AND id=$2", [config.labId, it.id]), 'importe inmutable');
});

test('caja: cada cobro con orden trae el saldo esperado y su diferencia; sin orden, sin saldo; el cobro con diferencia se acepta (DV-1201-06)', async () => {
  const o = await ordenLista('CLN-003');
  const courier = (await owner.query("SELECT id FROM staff_members WHERE laboratory_id=$1 AND employee_code='MEN-01'", [config.labId])).rows[0].id;
  // El cargo de la orden nace al aprobarla; su saldo es el esperado (sin pagos ni notas de crédito aplicados).
  const cargo = (await owner.query("SELECT amount::numeric(14,2)::text AS m FROM charges WHERE laboratory_id=$1 AND order_id=$2", [config.labId, o.orderId])).rows[0].m;
  // El cobro (350.00) puede diferir del saldo: se acepta igual, sin bloquear ni rechazar.
  const con = ok(await http.post(S.logistica, `${L}/caja`, {customer_id: o.customerId, courier_staff_id: courier, order_id: o.orderId, amount: '350.00'}), 201);
  const sin = ok(await http.post(S.logistica, `${L}/caja`, {customer_id: o.customerId, courier_staff_id: courier, amount: '10.00'}), 201);
  for (const quien of [S.logistica, S.finanzas]) {
    const items = ok(await http.get(quien, `${L}/caja`)).items;
    const a = items.find(i => i.id === con.custody_id), b = items.find(i => i.id === sin.custody_id);
    assert.equal(a.amount, '350.00');
    assert.equal(a.saldo_esperado, cargo);
    assert.equal(a.diferencia_saldo, (await owner.query('SELECT (350-$1::numeric)::numeric(14,2)::text AS d', [cargo])).rows[0].d);
    assert.equal(a.status, 'en_custodia');
    assert.equal(b.saldo_esperado, null);
    assert.equal(b.diferencia_saldo, null);
  }
  // DV-1201-12: el saldo esperado se guarda en el cobro al registrarlo y no cambia al entregarlo, recibirlo ni conciliarlo.
  assert.equal((await owner.query('SELECT expected_balance::text AS e FROM logistics_cash_custody WHERE laboratory_id=$1 AND id=$2', [config.labId, con.custody_id])).rows[0].e, cargo);
  assert.equal(ok(await http.get(S.logistica, `${L}/caja`)).permisos.ver_saldo, true);
  let it = (await ok(await http.get(S.logistica, `${L}/caja`)).items).find(i => i.id === con.custody_id);
  ok(await http.post(S.logistica, `${L}/caja/${it.id}/entrega`, {expected_revision: it.revision}));
  it = ok(await http.get(S.finanzas, `${L}/caja`)).items.find(i => i.id === con.custody_id);
  ok(await http.post(S.finanzas, `${L}/caja/${it.id}/recepcion`, {expected_revision: it.revision, counted_amount: '350.00'}));
  const ctx = (await owner.query("SELECT id FROM order_contexts WHERE laboratory_id=$1 AND user_id=$2 AND kind='lab_admin'", [config.labId, USERS.finanzas])).rows[0].id;
  const cuenta = ok(await http.get(S.finanzas, `/api/v1/finanzas/cuentas/${o.customerId}`));
  const pagoId = ok(await http.post(S.finanzas, '/api/v1/finanzas/pagos', {context_id: ctx, customer_id: o.customerId, amount: '350.00', method: 'efectivo',
    received_on: cuenta.hoy, expected_account_revision: cuenta.revision}), 201).payment_id;
  it = ok(await http.get(S.finanzas, `${L}/caja`)).items.find(i => i.id === con.custody_id);
  ok(await http.post(S.finanzas, `${L}/caja/${it.id}/conciliacion`, {expected_revision: it.revision, payment_id: pagoId}));
  const conciliado = ok(await http.get(S.finanzas, `${L}/caja`)).items.find(i => i.id === con.custody_id);
  assert.equal(conciliado.status, 'conciliado');
  assert.equal(conciliado.saldo_esperado, cargo, 'el saldo esperado es el de cuando se cobró, no el de ahora');
  assert.equal(conciliado.diferencia_saldo, (await owner.query('SELECT (350-$1::numeric)::numeric(14,2)::text AS d', [cargo])).rows[0].d);
  // Un cobro anterior a la migración (sin saldo guardado) dice «sin saldo»: no se rellena con el saldo actual.
  const cx = await owner.connect();
  try {
    await cx.query('BEGIN');
    await cx.query("SET LOCAL session_replication_role='replica'"); // solo en esta sesión de prueba: simula la fila previa a la migración 244
    await cx.query('UPDATE logistics_cash_custody SET expected_balance=NULL WHERE laboratory_id=$1 AND id=$2', [config.labId, sin.custody_id]);
    await cx.query('COMMIT');
  } catch (err) {
    await cx.query('ROLLBACK');
    throw err;
  } finally {
    cx.release();
  }
  const viejo = ok(await http.get(S.logistica, `${L}/caja`)).items.find(i => i.id === sin.custody_id);
  assert.deepEqual([viejo.saldo_esperado, viejo.diferencia_saldo], [null, null]);
  // Quien no ve Caja no ve el saldo: ni la lectura ni el conteo de Recepción o Coordinación.
  for (const quien of [S.recepcion, S.coordinador]) {
    const r = await http.get(quien, `${L}/caja`);
    assert.equal(r.status, 403);
    assert.ok(!JSON.stringify(r.body).includes('saldo_esperado'));
  }
});

test('evidencia: solo una imagen cuenta (DV-1201-08, foto obligatoria); un PDF no basta para entregar ni para «no entregado»', async () => {
  const e = await envioListo('CLN-003');
  await rutaPublicada([e.shipmentId]);
  let s = await envio(e.shipmentId);
  ok(await http.post(S.logistica, `${L}/envios/${s.id}/carga`, {expected_revision: s.revision}));
  const PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');
  const params = new URLSearchParams({entidad: 'envio', id: s.id, nombre: 'constancia.pdf', visibilidad: 'interna', categoria: 'evidencia_entrega'});
  const pdf = await http.raw(S.logistica, {method: 'POST', url: `/api/v1/archivos?${params}`, payload: PDF,
    headers: {'content-type': 'application/octet-stream', 'idempotency-key': randomUUID()}});
  assert.equal(pdf.status, 201, JSON.stringify(pdf.body));
  s = await envio(s.id);
  const sinFoto = await http.post(S.logistica, `${L}/envios/${s.id}/devolucion`, {expected_revision: s.revision, motivo: 'Solo PDF (prueba)'});
  assert.deepEqual([sinFoto.status, sinFoto.body.code], [409, 'EVIDENCIA_REQUERIDA'], 'un PDF no es la foto de la parada');
  const entrega = await http.post(S.logistica, `${L}/envios/${s.id}/entrega`, {expected_revision: s.revision, received_by: 'Clínica (prueba)'});
  assert.deepEqual([entrega.status, entrega.body.code], [409, 'EVIDENCIA_REQUERIDA'], 'un PDF no es evidencia de entrega');
  ok(await subirEvidencia(s.id), 201);
  s = await envio(s.id);
  ok(await http.post(S.logistica, `${L}/envios/${s.id}/devolucion`, {expected_revision: s.revision, motivo: 'Con foto (prueba)'}));
});

test('entrega con cobro exige logistica.caja: un operador sin caja recibe 403', async () => {
  // Rol de prueba con logistica.leer + logistica.operar (sin caja) y un usuario sintético con ese rol.
  const role = randomUUID(), user = randomUUID();
  await owner.query('INSERT INTO roles(laboratory_id,id,label) VALUES($1,$2,$3)', [config.labId, role, `Operador logístico sin caja (prueba ${role.slice(0, 6)})`]);
  for (const p of ['logistica.leer', 'logistica.operar']) {
    await owner.query("INSERT INTO role_permissions(id,laboratory_id,role_id,permission,scope,dentist_id) VALUES($1,$2,$3,$4,'laboratorio',NULL)", [randomUUID(), config.labId, role, p]);
  }
  await owner.query('INSERT INTO users(laboratory_id,id,display_name) VALUES($1,$2,$3)', [config.labId, user, 'Operador sin caja · PRUEBA']);
  await owner.query('INSERT INTO user_roles(laboratory_id,user_id,role_id) VALUES($1,$2,$3)', [config.labId, user, role]);
  const op = await sesion(user);
  assert.equal((await http.get(op, `${L}/caja`)).status, 403);
  const e = await envioListo('CLN-003');
  await rutaPublicada([e.shipmentId]);
  let s = await envio(e.shipmentId);
  ok(await http.post(op, `${L}/envios/${s.id}/carga`, {expected_revision: s.revision}));
  ok(await subirEvidencia(s.id, op), 201);
  s = await envio(s.id);
  const r = await http.post(op, `${L}/envios/${s.id}/entrega`, {expected_revision: s.revision, received_by: 'Clínica (prueba)', cobro: {amount: '100.00'}});
  assert.equal(r.status, 403);
  ok(await http.post(op, `${L}/envios/${s.id}/entrega`, {expected_revision: s.revision, received_by: 'Clínica (prueba)'}));
});

test('alertas: evaluación con umbrales configurados notifica una vez por día y entidad', async () => {
  // Un bulto sellado sin ubicar con su último evento de custodia antiguo dispara «sin custodio formal».
  const o = await ordenLista('CLN-003');
  const cr = ok(await http.post(S.logistica, `${L}/envios`, {unit_ids: [o.unitId]}), 201);
  let pkg = (await envio(cr.shipment_id)).packages[0];
  for (const item of pkg.checklist.filter(i => i.required)) {
    ok(await http.post(S.logistica, `${L}/bultos/${pkg.id}/receta`, {expected_revision: pkg.revision, item_id: item.id, hecho: true}));
    pkg = (await envio(cr.shipment_id)).packages[0];
  }
  ok(await http.post(S.logistica, `${L}/bultos/${pkg.id}/sello`, {expected_revision: pkg.revision}));
  // Envejecer el evento (como si el bulto llevara horas sellado): el disparador de inmutabilidad se suspende solo aquí.
  await owner.query('ALTER TABLE logistics_custody_events DISABLE TRIGGER immutable_logistics_custody_event');
  try {
    await owner.query("UPDATE logistics_custody_events SET at=now()-interval '10 hours' WHERE laboratory_id=$1 AND package_id=$2", [config.labId, pkg.id]);
  } finally {
    await owner.query('ALTER TABLE logistics_custody_events ENABLE TRIGGER immutable_logistics_custody_event');
  }
  const al = ok(await http.get(S.logistica, `${L}/alertas`));
  assert.equal(al.configurado, true);
  assert.ok(al.alertas.some(a => a.id === `sin_ubicar:${pkg.id}` && a.notificable));
  const r1 = ok(await http.post(S.logistica, `${L}/alertas/evaluacion`, {}));
  assert.ok(Number(r1.notificadas) >= 1);
  assert.equal((await owner.query("SELECT count(*)::int AS n FROM notifications WHERE laboratory_id=$1 AND kind='logistica.bulto_sin_custodio' AND entity_id=$2",
    [config.labId, pkg.id])).rows[0].n, 1);
  const r2 = ok(await http.post(S.logistica, `${L}/alertas/evaluacion`, {}));
  assert.equal(r2.notificadas, '0', 'sin duplicados en el mismo día');
  // El aviso es visible para quien tiene logistica.leer y no para el técnico.
  const avisos = ok(await http.get(S.logistica, '/api/v1/avisos?tipo=logistica')).items;
  assert.ok(avisos.some(a => a.entity_id === pkg.id));
  const tec = await http.get(S.tecnico, '/api/v1/avisos?tipo=logistica');
  assert.ok(tec.status === 403 || !tec.body.items.some(a => a.entity_id === pkg.id));
});

test('configuración logistica.*: versionada, validada y con permisos', async () => {
  const cur = ok(await http.get(S.logistica, '/api/v1/configuracion/ajustes/logistica.empaque'));
  assert.equal(cur.configurado, true);
  assert.equal((await http.get(S.tecnico, '/api/v1/configuracion/ajustes/logistica.empaque')).status, 403);
  assert.equal((await http.post(S.lectura, '/api/v1/configuracion/ajustes/logistica.empaque', {expected_revision: cur.revision, payload: cur.payload, reason: 'x'})).status, 403);
  const malo = await http.post(S.logistica, '/api/v1/configuracion/ajustes/logistica.empaque', {expected_revision: cur.revision,
    payload: {...cur.payload, receta: []}, reason: 'Receta vacía (prueba)'});
  assert.equal(malo.status, 422);
  const bueno = ok(await http.post(S.logistica, '/api/v1/configuracion/ajustes/logistica.empaque', {expected_revision: cur.revision, payload: cur.payload,
    reason: 'Confirmación de la receta de ejemplo (prueba)'}));
  assert.equal(bueno.revision, String(Number(cur.revision) + 1));
  const desp = ok(await http.get(S.logistica, '/api/v1/configuracion/ajustes/logistica.despacho'));
  const ventanaMala = await http.post(S.logistica, '/api/v1/configuracion/ajustes/logistica.despacho', {expected_revision: desp.revision,
    payload: {...desp.payload, ventanas: [{id: 'x', etiqueta: 'X', inicio: '18:00', fin: '09:00'}]}, reason: 'Ventana inválida (prueba)'});
  assert.equal(ventanaMala.status, 422);
});

test('resumen (panel lateral): conteos de hechos persistidos y caja oculta sin permiso', async () => {
  assert.equal((await http.get(S.tecnico, `${L}/resumen`)).status, 403);
  const r = ok(await http.get(S.logistica, `${L}/resumen`));
  const db = (await owner.query(`SELECT
    (SELECT count(*)::int FROM logistics_shipments WHERE laboratory_id=$1 AND status='en_ruta') AS en_transito,
    (SELECT count(DISTINCT cell_id)::int FROM logistics_packages WHERE laboratory_id=$1 AND cell_id IS NOT NULL) AS celdas,
    (SELECT count(*)::int FROM logistics_cash_custody WHERE laboratory_id=$1 AND status IN ('en_custodia','diferencia')) AS caja,
    (SELECT coalesce(sum(amount),0)::text FROM logistics_cash_custody WHERE laboratory_id=$1 AND status='en_custodia') AS efectivo`, [config.labId])).rows[0];
  assert.equal(r.en_transito, db.en_transito);
  assert.equal(r.almacen, db.celdas);
  assert.equal(r.caja, db.caja);
  assert.equal(r.efectivo_en_custodia, db.efectivo);
  const centro = ok(await http.get(S.logistica, `${L}/centro`));
  assert.equal(r.centro, centro.cards.length);
  for (const etapa of Object.keys(r.por_etapa)) assert.equal(r.por_etapa[etapa], centro.cards.filter(c => c.etapa === etapa).length, etapa);
  const alertas = ok(await http.get(S.logistica, `${L}/alertas`));
  assert.equal(r.alertas, alertas.alertas.filter(a => a.severidad === 'critica').length);
  // Sin permiso de caja (Coordinación): el resumen no expone el efectivo.
  const coord = ok(await http.get(S.coordinador, `${L}/resumen`));
  assert.equal(coord.caja, null);
  assert.equal(coord.efectivo_en_custodia, null);
  assert.equal(coord.en_transito, r.en_transito);
});

test('una UP de un envío no se entrega desde el tablero (409); si llega entregada por otro canal, el envío pasa a «resolver» y Logística nunca duplica la entrega', async () => {
  // a) Envío abierto (listo para rutear): el tablero entrega la UP → resolver, no se rutea ni se carga.
  const a = await envioListo('CLN-003');
  // El tablero rechaza la entrega de una UP dentro de un envío vigente; la entrega por otro canal se simula.
  const rechazo = await http.post(S.coordinador, `/api/v1/tablero/ordenes/${a.orderId}/entrega`, {received_by: 'Mostrador (prueba)'});
  assert.equal(rechazo.status, 409);
  assert.equal(rechazo.body.code, 'UNIDAD_EN_ENVIO_LOGISTICO');
  await entregaPorOtroCanal(a.orderId);
  let s = await envio(a.shipmentId);
  assert.equal(s.etapa, 'resolver');
  assert.deepEqual(s.preparacion.entregadas_por_otro_canal, [a.unitCode]);
  const today = await hoy();
  const courier = (await owner.query("SELECT id FROM staff_members WHERE laboratory_id=$1 AND employee_code='MEN-02'", [config.labId])).rows[0].id;
  const ru = ok(await http.post(S.logistica, `${L}/rutas`, {route_date: today, courier_staff_id: courier}), 201);
  const r = await http.post(S.logistica, `${L}/envios/${s.id}/ruta`, {expected_revision: s.revision, route_id: ru.route_id});
  assert.equal(r.body.code, 'UNIDAD_YA_ENTREGADA');
  assert.ok(ok(await http.get(S.logistica, `${L}/alertas`)).alertas.some(x => x.id === `no_liberada:${s.id}` && x.severidad === 'critica'));
  // Se retira la partida (reabriendo el bulto) y se cancela el envío vacío; la celda queda libre.
  const pkg = s.packages[0];
  ok(await http.post(S.logistica, `${L}/bultos/${pkg.id}/reapertura`, {expected_revision: pkg.revision, motivo: 'Entregada en mostrador (prueba)'}));
  s = await envio(s.id);
  ok(await http.post(S.logistica, `${L}/envios/${s.id}/unidades`, {expected_revision: s.revision, retirar: [a.unitId], motivo: 'Entregada desde el tablero (prueba)'}));
  s = await envio(s.id);
  ok(await http.post(S.logistica, `${L}/envios/${s.id}/cancelacion`, {expected_revision: s.revision, motivo: 'Sin partidas (prueba)'}));
  // b) Envío en ruta: el tablero entrega mientras el bulto está con el mensajero; la entrega logística la omite.
  const b = await envioListo('CLN-003');
  await rutaPublicada([b.shipmentId]);
  s = await envio(b.shipmentId);
  ok(await http.post(S.logistica, `${L}/envios/${s.id}/carga`, {expected_revision: s.revision}));
  const rechazoB = await http.post(S.coordinador, `/api/v1/tablero/ordenes/${b.orderId}/entrega`, {received_by: 'Recepción (prueba, tablero)'});
  assert.equal(rechazoB.status, 409);
  assert.equal(rechazoB.body.code, 'UNIDAD_EN_ENVIO_LOGISTICO');
  await entregaPorOtroCanal(b.orderId);
  ok(await subirEvidencia(s.id), 201);
  s = await envio(s.id);
  const ent = ok(await http.post(S.logistica, `${L}/envios/${s.id}/entrega`, {expected_revision: s.revision, received_by: 'Recepción (prueba, logística)'}));
  assert.deepEqual(ent.delivered_units, []);
  assert.deepEqual(ent.skipped_units, [b.unitCode]);
  assert.deepEqual(ent.orders_delivered, []);
  const dels = (await owner.query('SELECT source FROM order_deliveries WHERE laboratory_id=$1 AND order_id=$2', [config.labId, b.orderId])).rows.map(x => x.source);
  assert.deepEqual(dels, ['tablero'], 'una sola entrega registrada (la del tablero)');
});

test('consolidador y almacén: bultos N:M, excepción que bloquea la ruta, celdas configurables', async () => {
  const today = await hoy();
  const o1 = await ordenLista('CLN-003'), o2 = await ordenLista('CLN-003'), o3 = await ordenLista('CLN-003');
  const cr = ok(await http.post(S.logistica, `${L}/envios`, {unit_ids: [o1.unitId, o2.unitId]}), 201);
  let s = await envio(cr.shipment_id);
  assert.equal(s.packages.length, 1);
  // Datos del envío: ventana debe ser hoy o posterior; dirección corregida solo para el envío.
  assert.equal((await http.post(S.logistica, `${L}/envios/${s.id}/datos`, {expected_revision: s.revision, window_date: '2000-01-01', window_start: '09:00', window_end: '11:00'})).status, 422);
  assert.equal((await http.post(S.logistica, `${L}/envios/${s.id}/datos`, {expected_revision: s.revision, window_date: today, window_start: '11:00', window_end: '09:00'})).status, 422);
  ok(await http.post(S.logistica, `${L}/envios/${s.id}/datos`, {expected_revision: s.revision, window_date: today, window_start: '09:00', window_end: '11:00',
    delivery_address: 'Dirección corregida para el envío (prueba)', collect_on_delivery: true}));
  s = await envio(s.id);
  assert.equal(s.delivery_address, 'Dirección corregida para el envío (prueba)');
  assert.equal(s.collect_on_delivery, true);
  // Bulto nuevo vacío, mover una partida, editar contenido/peso; no se descarta con partidas.
  const nb = ok(await http.post(S.logistica, `${L}/envios/${s.id}/bultos`, {expected_revision: s.revision}), 201);
  s = await envio(s.id);
  let b2 = s.packages.find(p => p.id === nb.package_id);
  ok(await http.post(S.logistica, `${L}/bultos/${b2.id}/unidades`, {expected_revision: b2.revision, unit_ids: [o2.unitId]}));
  s = await envio(s.id);
  b2 = s.packages.find(p => p.id === nb.package_id);
  assert.equal(s.units.find(u => u.unit_id === o2.unitId).package_id, b2.id);
  ok(await http.post(S.logistica, `${L}/bultos/${b2.id}/datos`, {expected_revision: b2.revision, description: 'Estuche 2 (prueba)', weight_kg: '0.350'}));
  assert.equal((await http.post(S.logistica, `${L}/bultos/${b2.id}/datos`, {expected_revision: b2.revision, weight_kg: '0'})).status, 400);
  s = await envio(s.id);
  b2 = s.packages.find(p => p.id === nb.package_id);
  assert.equal(b2.weight_kg, '0.350');
  assert.equal((await http.post(S.logistica, `${L}/bultos/${b2.id}/descarte`, {expected_revision: b2.revision})).body.code, 'BULTO_CON_PARTIDAS');
  const b1 = s.packages.find(p => p.id !== nb.package_id);
  ok(await http.post(S.logistica, `${L}/bultos/${b1.id}/unidades`, {expected_revision: b1.revision, unit_ids: [o2.unitId]}));
  s = await envio(s.id);
  b2 = s.packages.find(p => p.id === nb.package_id);
  ok(await http.post(S.logistica, `${L}/bultos/${b2.id}/descarte`, {expected_revision: b2.revision}));
  s = await envio(s.id);
  assert.equal(s.packages.length, 1);
  // Agregar una tercera partida del mismo cliente al bulto abierto.
  ok(await http.post(S.logistica, `${L}/envios/${s.id}/unidades`, {expected_revision: s.revision, agregar: [o3.unitId]}));
  s = await envio(s.id);
  assert.equal(s.units.length, 3);
  // Excepción de consolidación: bloquea la asignación a ruta hasta resolverse con nota.
  const exc = ok(await http.post(S.logistica, `${L}/incidencias`, {stage: 'consolidacion', shipment_id: s.id, expected_revision: s.revision, type_code: 'direccion',
    description: 'Falta número interior (prueba)'}), 201);
  let pkg = (await envio(s.id)).packages[0];
  for (const item of pkg.checklist.filter(i => i.required)) {
    ok(await http.post(S.logistica, `${L}/bultos/${pkg.id}/receta`, {expected_revision: pkg.revision, item_id: item.id, hecho: true}));
    pkg = (await envio(s.id)).packages[0];
  }
  ok(await http.post(S.logistica, `${L}/bultos/${pkg.id}/sello`, {expected_revision: pkg.revision}));
  pkg = (await envio(s.id)).packages[0];
  ok(await http.post(S.logistica, `${L}/bultos/${pkg.id}/ubicacion`, {expected_revision: pkg.revision, cell_id: (await celdaLibre()).id}));
  s = await envio(s.id);
  assert.equal(s.etapa, 'resolver');
  const courier = (await owner.query("SELECT id FROM staff_members WHERE laboratory_id=$1 AND employee_code='MEN-02'", [config.labId])).rows[0].id;
  const ru = ok(await http.post(S.logistica, `${L}/rutas`, {route_date: today, courier_staff_id: courier}), 201);
  assert.equal((await http.post(S.logistica, `${L}/envios/${s.id}/ruta`, {expected_revision: s.revision, route_id: ru.route_id})).body.code, 'ENVIO_CON_INCIDENCIA');
  const inc = s.incidents.find(i => i.id === exc.incident_id);
  assert.equal((await http.post(S.logistica, `${L}/incidencias/${inc.id}/resolucion`, {expected_revision: inc.revision})).status, 400, 'resolver exige nota');
  ok(await http.post(S.logistica, `${L}/incidencias/${inc.id}/resolucion`, {expected_revision: inc.revision, resolution: 'Clínica confirmó el número interior (prueba)'}));
  s = await envio(s.id);
  assert.equal(s.etapa, 'rutear');
  ok(await http.post(S.logistica, `${L}/envios/${s.id}/ruta`, {expected_revision: s.revision, route_id: ru.route_id}));
  // Celdas: crear (configurar), código duplicado, bloquear ocupada → 409, bloquear libre con motivo, desbloquear.
  const code = `T-${randomUUID().slice(0, 4).toUpperCase()}`;
  assert.equal((await http.post(S.lectura, `${L}/celdas`, {code, capacity: 2})).status, 403);
  const cel = ok(await http.post(S.logistica, `${L}/celdas`, {code, capacity: 2}), 201);
  assert.equal((await http.post(S.logistica, `${L}/celdas`, {code, capacity: 1})).body.code, 'CODIGO_DUPLICADO');
  const ocupada = (await owner.query('SELECT c.id,c.revision::text AS revision FROM logistics_cells c JOIN logistics_packages p ON p.cell_id=c.id WHERE p.id=$1', [pkg.id])).rows[0];
  assert.equal((await http.post(S.logistica, `${L}/celdas/${ocupada.id}/bloqueo`, {expected_revision: ocupada.revision, bloquear: true, motivo: 'x'})).body.code, 'CELDA_OCUPADA');
  assert.equal((await http.post(S.logistica, `${L}/celdas/${cel.cell_id}/bloqueo`, {expected_revision: '1', bloquear: true})).status, 400, 'bloquear exige motivo');
  ok(await http.post(S.logistica, `${L}/celdas/${cel.cell_id}/bloqueo`, {expected_revision: '1', bloquear: true, motivo: 'Prueba de bloqueo'}));
  ok(await http.post(S.logistica, `${L}/celdas/${cel.cell_id}/bloqueo`, {expected_revision: '2', bloquear: false}));
  const fila = (await owner.query('SELECT blocked,block_reason,capacity FROM logistics_cells WHERE id=$1', [cel.cell_id])).rows[0];
  assert.deepEqual(fila, {blocked: false, block_reason: null, capacity: 2});
  // Limpieza: retirar el envío de la ruta y cancelarlo (libera la celda).
  s = await envio(s.id);
  ok(await http.post(S.logistica, `${L}/envios/${s.id}/ruta`, {expected_revision: s.revision, route_id: null}));
  s = await envio(s.id);
  ok(await http.post(S.logistica, `${L}/envios/${s.id}/cancelacion`, {expected_revision: s.revision, motivo: 'Limpieza de la prueba'}));
  const libre = (await owner.query('SELECT cell_id FROM logistics_packages WHERE id=$1', [pkg.id])).rows[0];
  assert.equal(libre.cell_id, null);
});

test('incidencia de entrega resuelta para reintentar, ETA del seguimiento y cancelación de recolección', async () => {
  const e = await envioListo('CLN-003');
  const route = await rutaPublicada([e.shipmentId]);
  let s = await envio(e.shipmentId);
  ok(await http.post(S.logistica, `${L}/envios/${s.id}/carga`, {expected_revision: s.revision}));
  // Seguimiento: ETA = salida registrada + tránsito configurado para la zona del envío (logistica.transito).
  const transito = (await owner.query(`SELECT v.payload FROM settings_current c JOIN settings_versions v ON (v.laboratory_id,v.scope,v.revision)=(c.laboratory_id,c.scope,c.revision)
    WHERE c.laboratory_id=$1 AND c.scope='logistica.transito'`, [config.labId])).rows[0].payload;
  s = await envio(s.id);
  const minutos = transito.minutos_por_zona[s.zone_code] ?? transito.minutos_por_defecto;
  const seg = ok(await http.get(S.logistica, `${L}/flujo`)).seguimiento.find(x => x.shipment_id === s.id);
  assert.equal(seg.estado, 'en_ruta');
  assert.equal(seg.transito_min, minutos);
  assert.equal(Date.parse(seg.eta) - Date.parse(s.dispatch.loaded_at), minutos * 60000);
  // Incidencia en la parada y resolución explícita para reintentar: el acuse vuelve a «en ruta».
  const inc = ok(await http.post(S.logistica, `${L}/incidencias`, {stage: 'entrega', shipment_id: s.id, expected_revision: s.revision, type_code: 'ausencia',
    description: 'Consultorio cerrado a mediodía (prueba)'}), 201);
  let ac = ok(await http.get(S.logistica, `${L}/acuses`)).items.find(x => x.shipment_id === s.id);
  assert.equal(ac.status, 'incidencia');
  s = await envio(s.id);
  const abierta = s.incidents.find(i => i.id === inc.incident_id);
  ok(await http.post(S.logistica, `${L}/incidencias/${abierta.id}/resolucion`, {expected_revision: abierta.revision, resolution: 'Se reintenta por la tarde (prueba)'}));
  ac = ok(await http.get(S.logistica, `${L}/acuses`)).items.find(x => x.shipment_id === s.id);
  assert.equal(ac.status, 'en_ruta');
  const m = ok(await http.get(S.logistica, `${L}/mensajero?staff_id=${route.courier}`));
  assert.equal(m.rutas.flatMap(x => x.paradas).find(p => p.shipment_id === s.id).estado, 'en_ruta');
  ok(await subirEvidencia(s.id), 201);
  s = await envio(s.id);
  const ent = ok(await http.post(S.logistica, `${L}/envios/${s.id}/entrega`, {expected_revision: s.revision, received_by: 'Asistente del consultorio (prueba)'}));
  assert.equal(ent.dispatch_status, 'entregado');
  // Cancelar una recolección programada exige motivo y queda registrada como final.
  const cli = (await owner.query("SELECT customer_id FROM customer_profiles WHERE laboratory_id=$1 AND code='CLN-002'", [config.labId])).rows[0].customer_id;
  const today = await hoy();
  const rc = ok(await http.post(S.logistica, `${L}/recolecciones`, {customer_id: cli, pickup_date: today}), 201);
  let p = ok(await http.get(S.logistica, `${L}/recolecciones?fecha=${today}`)).items.find(x => x.id === rc.pickup_id);
  assert.equal((await http.post(S.logistica, `${L}/recolecciones/${p.id}/estado`, {expected_revision: p.revision, status: 'cancelada'})).body.code, 'MOTIVO_REQUERIDO');
  ok(await http.post(S.logistica, `${L}/recolecciones/${p.id}/estado`, {expected_revision: p.revision, status: 'cancelada', motivo: 'La clínica reprogramó (prueba)'}));
  p = ok(await http.get(S.logistica, `${L}/recolecciones?fecha=${today}`)).items.find(x => x.id === rc.pickup_id);
  assert.equal(p.status, 'cancelada');
  assert.equal(p.cancel_reason, 'La clínica reprogramó (prueba)');
  assert.equal((await http.post(S.logistica, `${L}/recolecciones/${p.id}/datos`, {expected_revision: p.revision, expected_cases: 2})).body.code, 'RECOLECCION_NO_EDITABLE');
});

// Rechazos de los tres comandos que la interfaz ejercita en tests/logistica-cierre-browser.mjs (editar contenido/peso del
// bulto, ordenar paradas, entrega parcial): quien solo lee Logística (dirección, finanzas, coordinación) recibe 403 con un
// cuerpo válido; formato inválido → 400; referencia ajena → 422; revisión vencida o estado que ya no lo permite → 409; la
// entrega parcial depende de la configuración vigente `logistica.entrega` (se restaura al terminar).
test('contenido/peso del bulto, secuencia de paradas y entrega parcial: 403 sin logistica.operar, 400/422, 409 de revisión y de estado, y entrega parcial según la configuración', async () => {
  const lectores = [S.lectura, S.finanzas, S.coordinador];
  const today = await hoy();
  const o1 = await ordenLista('CLN-003'), o2 = await ordenLista('CLN-003');
  const cr = ok(await http.post(S.logistica, `${L}/envios`, {unit_ids: [o1.unitId, o2.unitId], window_date: today, window_start: '16:00', window_end: '18:00'}), 201);
  let s = await envio(cr.shipment_id);
  const nb = ok(await http.post(S.logistica, `${L}/envios/${s.id}/bultos`, {expected_revision: s.revision, unit_ids: [o2.unitId]}), 201);
  const bulto = async (id) => (await envio(cr.shipment_id)).packages.find(p => p.id === id);
  const fila = async (id) => (await owner.query('SELECT description,weight_kg::text AS peso,revision::text AS revision,status FROM logistics_packages WHERE laboratory_id=$1 AND id=$2',
    [config.labId, id])).rows[0];
  // ── Contenido y peso del bulto (POST /bultos/:id/datos).
  let b = await bulto(nb.package_id);
  for (const who of lectores) assert.equal((await http.post(who, `${L}/bultos/${b.id}/datos`, {expected_revision: b.revision, weight_kg: '0.300'})).status, 403);
  assert.deepEqual(await fila(b.id), {description: null, peso: null, revision: b.revision, status: 'abierto'}, 'el 403 no cambia nada');
  assert.equal((await http.post(S.logistica, `${L}/bultos/${b.id}/datos`, {expected_revision: b.revision})).status, 400, 'sin cambios');
  for (const peso of ['0', '0.000', '1.2345', '123456', '-1', '00.5', '.5', '0,5', '1e3', ' 1']) {
    assert.equal((await http.post(S.logistica, `${L}/bultos/${b.id}/datos`, {expected_revision: b.revision, weight_kg: peso})).status, 400, `peso «${peso}»`);
  }
  for (const contenido of ['x'.repeat(301), '   ']) {
    assert.equal((await http.post(S.logistica, `${L}/bultos/${b.id}/datos`, {expected_revision: b.revision, description: contenido})).status, 400, `contenido de ${contenido.length}`);
  }
  ok(await http.post(S.logistica, `${L}/bultos/${b.id}/datos`, {expected_revision: b.revision, description: `  ${'x'.repeat(300)}  `, weight_kg: '99999.999'}));
  assert.deepEqual(await fila(b.id), {description: 'x'.repeat(300), peso: '99999.999', revision: String(Number(b.revision) + 1), status: 'abierto'});
  let r = await http.post(S.logistica, `${L}/bultos/${b.id}/datos`, {expected_revision: b.revision, weight_kg: '1'});
  assert.equal(r.status, 409);
  assert.equal(r.body.code, 'REVISION_CAMBIO');
  b = await bulto(nb.package_id);
  ok(await http.post(S.logistica, `${L}/bultos/${b.id}/datos`, {expected_revision: b.revision, description: null, weight_kg: null}));
  assert.deepEqual(await fila(b.id), {description: null, peso: null, revision: String(Number(b.revision) + 1), status: 'abierto'}, 'null borra');
  // Sellado: el contenido y el peso ya no cambian (409 con la revisión vigente) y la base repite la regla.
  for (const id of [cr.package_id, nb.package_id]) {
    let p = await bulto(id);
    for (const item of p.checklist.filter(i => i.required)) {
      ok(await http.post(S.logistica, `${L}/bultos/${id}/receta`, {expected_revision: p.revision, item_id: item.id, hecho: true}));
      p = await bulto(id);
    }
    ok(await http.post(S.logistica, `${L}/bultos/${id}/sello`, {expected_revision: p.revision}));
  }
  b = await bulto(nb.package_id);
  r = await http.post(S.logistica, `${L}/bultos/${b.id}/datos`, {expected_revision: b.revision, weight_kg: '0.500'});
  assert.equal(r.status, 409);
  assert.equal(r.body.code, 'BULTO_SELLADO');
  await assert.rejects(owner.query('UPDATE logistics_packages SET weight_kg=0.5,revision=revision+1 WHERE laboratory_id=$1 AND id=$2', [config.labId, b.id]),
    /logistics package transition not allowed/, 'el disparador impide cambiar el peso de un bulto sellado');
  for (const id of [cr.package_id, nb.package_id]) {
    const p = await bulto(id);
    ok(await http.post(S.logistica, `${L}/bultos/${id}/ubicacion`, {expected_revision: p.revision, cell_id: (await celdaLibre()).id}));
  }
  // ── Secuencia de paradas (POST /rutas/:id/secuencia) en una ruta con dos envíos.
  const a = await envioListo('CLN-003');
  const courier = (await owner.query("SELECT id FROM staff_members WHERE laboratory_id=$1 AND employee_code='MEN-02'", [config.labId])).rows[0].id;
  const ru = ok(await http.post(S.logistica, `${L}/rutas`, {route_date: today, courier_staff_id: courier}), 201);
  for (const id of [cr.shipment_id, a.shipmentId]) ok(await http.post(S.logistica, `${L}/envios/${id}/ruta`, {expected_revision: (await envio(id)).revision, route_id: ru.route_id}));
  const ruta = async () => ok(await http.get(S.logistica, `${L}/rutas`)).rutas.find(x => x.id === ru.route_id);
  const secuencia = async () => (await owner.query('SELECT id FROM logistics_shipments WHERE laboratory_id=$1 AND route_id=$2 ORDER BY stop_sequence', [config.labId, ru.route_id]))
    .rows.map(x => x.id);
  let route = await ruta();
  assert.deepEqual(await secuencia(), [cr.shipment_id, a.shipmentId]);
  for (const who of lectores) {
    assert.equal((await http.post(who, `${L}/rutas/${ru.route_id}/secuencia`, {expected_revision: route.revision, shipment_ids: [a.shipmentId, cr.shipment_id]})).status, 403);
  }
  assert.deepEqual(await secuencia(), [cr.shipment_id, a.shipmentId], 'el 403 no cambia nada');
  assert.equal((await http.post(S.logistica, `${L}/rutas/${ru.route_id}/secuencia`, {expected_revision: route.revision, shipment_ids: [a.shipmentId, a.shipmentId]})).status, 400);
  r = await http.post(S.logistica, `${L}/rutas/${ru.route_id}/secuencia`, {expected_revision: route.revision, shipment_ids: [a.shipmentId, randomUUID()]});
  assert.equal(r.status, 422, 'una parada ajena a la ruta');
  r = await http.post(S.logistica, `${L}/rutas/${ru.route_id}/secuencia`, {expected_revision: String(Number(route.revision) - 1), shipment_ids: [a.shipmentId, cr.shipment_id]});
  assert.equal(r.body.code, 'REVISION_CAMBIO');
  ok(await http.post(S.logistica, `${L}/rutas/${ru.route_id}/secuencia`, {expected_revision: route.revision, shipment_ids: [a.shipmentId, cr.shipment_id]}));
  assert.deepEqual(await secuencia(), [a.shipmentId, cr.shipment_id]);
  assert.deepEqual((await ruta()).paradas.map(p => [p.shipment_id, p.stop_sequence]), [[a.shipmentId, 1], [cr.shipment_id, 2]]);
  // El envío A deja la ruta y se cancela (libera su celda); la ruta sale con el envío de dos bultos.
  ok(await http.post(S.logistica, `${L}/envios/${a.shipmentId}/ruta`, {expected_revision: (await envio(a.shipmentId)).revision, route_id: null}));
  ok(await http.post(S.logistica, `${L}/envios/${a.shipmentId}/cancelacion`, {expected_revision: (await envio(a.shipmentId)).revision, motivo: 'Limpieza de la prueba'}));
  route = await ruta();
  ok(await http.post(S.logistica, `${L}/rutas/${ru.route_id}/publicacion`, {expected_revision: route.revision}));
  ok(await http.post(S.logistica, `${L}/envios/${cr.shipment_id}/carga`, {expected_revision: (await envio(cr.shipment_id)).revision}));
  ok(await subirEvidencia(cr.shipment_id), 201);
  // ── Entrega parcial (POST /envios/:id/entrega con package_ids).
  s = await envio(cr.shipment_id);
  const cuerpo = (ids, extra = {}) => ({expected_revision: s.revision, received_by: 'Recepción de la clínica (prueba parcial)', package_ids: ids, ...extra});
  for (const who of lectores) assert.equal((await http.post(who, `${L}/envios/${s.id}/entrega`, cuerpo([cr.package_id]))).status, 403);
  assert.equal((await envio(s.id)).revision, s.revision, 'el 403 no cambia nada');
  assert.equal((await http.post(S.logistica, `${L}/envios/${s.id}/entrega`, cuerpo([]))).status, 400);
  assert.equal((await http.post(S.logistica, `${L}/envios/${s.id}/entrega`, cuerpo([cr.package_id, cr.package_id]))).status, 400);
  r = await http.post(S.logistica, `${L}/envios/${s.id}/entrega`, cuerpo([a.packageId]));
  assert.equal(r.status, 422, 'bulto de otro envío');
  // Sin entregas parciales en la configuración: 409 y nada se entrega; la configuración original se restaura.
  const cfg = ok(await http.get(S.logistica, '/api/v1/configuracion/ajustes/logistica.entrega'));
  const sinParcial = ok(await http.post(S.logistica, '/api/v1/configuracion/ajustes/logistica.entrega', {expected_revision: cfg.revision,
    payload: {...cfg.payload, permitir_entrega_parcial: false}, reason: 'Prueba: sin entregas parciales'}));
  try {
    r = await http.post(S.logistica, `${L}/envios/${s.id}/entrega`, cuerpo([cr.package_id]));
    assert.equal(r.status, 409);
    assert.equal(r.body.code, 'ENTREGA_PARCIAL_NO_PERMITIDA');
    assert.deepEqual((await envio(s.id)).packages.map(p => p.status), ['en_ruta', 'en_ruta']);
  } finally {
    ok(await http.post(S.logistica, '/api/v1/configuracion/ajustes/logistica.entrega', {expected_revision: sinParcial.revision, payload: cfg.payload,
      reason: 'Prueba: se restaura la configuración'}));
  }
  const parcial = ok(await http.post(S.logistica, `${L}/envios/${s.id}/entrega`, cuerpo([cr.package_id])));
  assert.deepEqual([parcial.dispatch_status, parcial.shipment_status, parcial.delivered_units], ['parcial', 'en_ruta', [o1.unitCode]]);
  s = await envio(s.id);
  r = await http.post(S.logistica, `${L}/envios/${s.id}/entrega`, cuerpo([cr.package_id]));
  assert.equal(r.status, 422, 'el bulto ya entregado no está en ruta');
  // Una foto no sirve para dos marcas (DV-1202-01): la segunda entrega necesita su propia foto, posterior a la parcial.
  r = await http.post(S.logistica, `${L}/envios/${s.id}/entrega`, {expected_revision: s.revision, received_by: 'Recepción de la clínica (prueba parcial)'});
  assert.deepEqual([r.status, r.body.code], [409, 'EVIDENCIA_REQUERIDA']);
  ok(await subirEvidencia(s.id), 201);
  s = await envio(s.id);
  const resto = ok(await http.post(S.logistica, `${L}/envios/${s.id}/entrega`, {expected_revision: s.revision, received_by: 'Recepción de la clínica (prueba parcial)'}));
  assert.deepEqual([resto.dispatch_status, resto.shipment_status, resto.delivered_units], ['entregado', 'entregada', [o2.unitCode]]);
  const dels = (await owner.query(`SELECT d.order_id,d.source FROM order_deliveries d JOIN logistics_dispatch_deliveries x ON x.laboratory_id=d.laboratory_id AND x.delivery_id=d.id
    WHERE d.laboratory_id=$1 AND d.order_id=ANY($2::uuid[]) ORDER BY d.delivered_at`, [config.labId, [o1.orderId, o2.orderId]])).rows;
  assert.deepEqual(dels, [{order_id: o1.orderId, source: 'logistica'}, {order_id: o2.orderId, source: 'logistica'}]);
  // Ruta en curso sin paradas pendientes → se cierra; ya no admite cambiar la secuencia.
  route = await ruta();
  ok(await http.post(S.logistica, `${L}/rutas/${ru.route_id}/cierre`, {expected_revision: route.revision}));
  route = await ruta();
  assert.equal(route.status, 'cerrada');
  r = await http.post(S.logistica, `${L}/rutas/${ru.route_id}/secuencia`, {expected_revision: route.revision, shipment_ids: [cr.shipment_id]});
  assert.equal(r.status, 409);
  assert.equal(r.body.code, 'RUTA_NO_EDITABLE');
});

// LOG-04 (David, 2026-12-01, DV-1201-01): el envío devuelto no vuelve a salir mientras su revisión esté pendiente o Calidad lo retenga.
test('devolución a Calidad: bloquea ruteo y carga hasta que Calidad libera; retener sigue bloqueando', async () => {
  const devolver = async () => {
    const e = await envioListo('CLN-003');
    await rutaPublicada([e.shipmentId]);
    let s = await envio(e.shipmentId);
    ok(await http.post(S.logistica, `${L}/envios/${s.id}/carga`, {expected_revision: s.revision}));
    s = await envio(s.id);
    ok(await subirEvidencia(s.id), 201);
    s = await envio(s.id);
    ok(await http.post(S.logistica, `${L}/envios/${s.id}/devolucion`, {expected_revision: s.revision, motivo: 'Bloqueo de revisión (prueba)'}));
    s = await envio(s.id);
    const rev = ok(await http.get(S.calidad, '/api/v1/calidad/devoluciones?estado=pendiente')).items.find(x => x.shipment_code === s.code);
    return {s, rev};
  };
  const courier = (await owner.query("SELECT id FROM staff_members WHERE laboratory_id=$1 AND employee_code='MEN-02'", [config.labId])).rows[0].id;
  const nuevaRuta = async () => ok(await http.post(S.logistica, `${L}/rutas`, {route_date: await hoy(), courier_staff_id: courier, zone_code: 'sur'}), 201).route_id;
  const asignar = async (s, routeId) => http.post(S.logistica, `${L}/envios/${s.id}/ruta`, {expected_revision: (await envio(s.id)).revision, route_id: routeId});
  const revisar = (rev, body) => http.post(S.calidad, `/api/v1/calidad/devoluciones/${rev.id}/revision`, {expected_revision: rev.revision, ...body});
  // Limpieza: Calidad libera lo que siga bloqueando antes de cancelar el envío (la cancelación no libera nada).
  const limpiar = async s => {
    s = await envio(s.id);
    const abiertos = ok(await http.get(S.calidad, '/api/v1/calidad/devoluciones?estado=activo')).items.filter(x => x.shipment_code === s.code);
    for (const x of abiertos) {
      if (x.status === 'pendiente') ok(await revisar(x, {outcome: 'liberar', resolution: 'Limpieza (prueba)'}));
      else ok(await http.post(S.calidad, `/api/v1/calidad/devoluciones/${x.id}/liberacion`, {expected_revision: x.revision, note: 'Limpieza (prueba)'}));
    }
    s = await envio(s.id);
    if (s.route_id) ok(await asignar(s, null));
    s = await envio(s.id);
    ok(await http.post(S.logistica, `${L}/envios/${s.id}/cancelacion`, {expected_revision: s.revision, motivo: 'Limpieza (prueba)'}));
  };
  // Ninguna ruta de Logística saca las unidades de un bulto devuelto mientras Calidad no lo libere.
  const sinSalidas = async (s, codigo) => {
    s = await envio(s.id);
    const pkg = s.packages[0], unit = s.units[0].unit_id;
    for (const [nombre, r] of [
      ['reabrir', await http.post(S.logistica, `${L}/bultos/${pkg.id}/reapertura`, {expected_revision: pkg.revision, motivo: 'Intento (prueba)'})],
      ['descartar', await http.post(S.logistica, `${L}/bultos/${pkg.id}/descarte`, {expected_revision: pkg.revision})],
      ['mover a un bulto nuevo', await http.post(S.logistica, `${L}/envios/${s.id}/bultos`, {expected_revision: s.revision, unit_ids: [unit]})],
      ['retirar la unidad', await http.post(S.logistica, `${L}/envios/${s.id}/unidades`, {expected_revision: s.revision, retirar: [unit], motivo: 'Intento (prueba)'})],
      ['cancelar el envío', await http.post(S.logistica, `${L}/envios/${s.id}/cancelacion`, {expected_revision: s.revision, motivo: 'Intento (prueba)'})],
    ]) assert.equal(r.body.code, codigo, nombre);
  };

  // Pendiente: 409 al rutear y al cargar.
  let {s, rev} = await devolver();
  const ruta = await nuevaRuta();
  assert.equal((await asignar(s, ruta)).body.code, 'DEVOLUCION_EN_REVISION');
  assert.equal((await http.post(S.logistica, `${L}/envios/${s.id}/carga`, {expected_revision: s.revision})).body.code, 'DEVOLUCION_EN_REVISION');
  await sinSalidas(s, 'DEVOLUCION_EN_REVISION');
  assert.equal((await revisar(rev, {resolution: 'sin resultado'})).status, 400, 'sin resultado');
  assert.equal((await revisar(rev, {outcome: 'retener'})).status, 400, 'sin nota');
  assert.equal((await revisar(rev, {outcome: 'otro', resolution: 'x'})).status, 400, 'resultado inválido');
  // Retener: sigue bloqueando y queda visible como retenido.
  ok(await revisar(rev, {outcome: 'retener', resolution: 'Se retiene para revisión (prueba)'}));
  assert.equal((await asignar(s, ruta)).body.code, 'DEVOLUCION_RETENIDA');
  await sinSalidas(s, 'DEVOLUCION_RETENIDA');
  // Solo Calidad libera un retenido, una sola vez y con nota.
  const ret = ok(await http.get(S.calidad, '/api/v1/calidad/devoluciones?estado=retenido')).items.find(x => x.id === rev.id);
  assert.equal((await http.post(S.logistica, `/api/v1/calidad/devoluciones/${rev.id}/liberacion`, {expected_revision: ret.revision, note: 'Logística no puede'})).status, 403);
  assert.equal((await http.post(S.calidad, `/api/v1/calidad/devoluciones/${rev.id}/liberacion`, {expected_revision: ret.revision})).status, 400, 'liberar exige nota');
  assert.equal((await http.post(S.calidad, `/api/v1/calidad/devoluciones/${randomUUID()}/liberacion`, {expected_revision: '1', note: 'x'})).status, 404, 'id inexistente');
  assert.ok(ok(await http.get(S.calidad, '/api/v1/calidad/devoluciones?estado=retenido')).items.some(x => x.id === rev.id && x.outcome === 'retener'));
  assert.equal(ok(await http.get(S.logistica, `${L}/centro`)).cards.find(c => c.shipment_id === s.id).readiness.devolucion_estado, 'retenido');
  const pkg0 = (await envio(s.id)).packages[0];
  ok(await http.post(S.calidad, `/api/v1/calidad/devoluciones/${rev.id}/liberacion`, {expected_revision: ret.revision, note: 'Calidad libera el retenido (prueba)'}));
  assert.equal((await http.post(S.calidad, `/api/v1/calidad/devoluciones/${rev.id}/liberacion`, {expected_revision: ret.revision, note: 'otra vez'})).body.code, 'REVISION_CAMBIO');
  ok(await http.post(S.logistica, `${L}/bultos/${pkg0.id}/ubicacion`, {expected_revision: pkg0.revision, cell_id: (await celdaLibre()).id}));
  ok(await asignar(s, ruta)); // un retenido liberado por Calidad vuelve a salir
  await limpiar(s);
  // Liberar: el envío vuelve a poder salir.
  ({s, rev} = await devolver());
  assert.equal((await asignar(s, ruta)).body.code, 'DEVOLUCION_EN_REVISION');
  assert.equal((await http.post(S.calidad, `/api/v1/calidad/devoluciones/${rev.id}/liberacion`, {expected_revision: rev.revision, note: 'x'})).body.code, 'DEVOLUCION_NO_RETENIDA', 'pendiente no se libera');
  ok(await revisar(rev, {outcome: 'liberar', resolution: 'Sin hallazgos (prueba)'}));
  const hecho = ok(await http.get(S.calidad, '/api/v1/calidad/devoluciones?estado=revisado')).items.find(x => x.id === rev.id);
  assert.equal((await http.post(S.calidad, `/api/v1/calidad/devoluciones/${rev.id}/liberacion`, {expected_revision: hecho.revision, note: 'x'})).body.code, 'DEVOLUCION_NO_RETENIDA', 'una revisión con liberar no se libera de nuevo');
  const pkg = s.packages[0];
  ok(await http.post(S.logistica, `${L}/bultos/${pkg.id}/ubicacion`, {expected_revision: pkg.revision, cell_id: (await celdaLibre()).id}));
  ok(await asignar(s, ruta));
  await limpiar(s);
});

// DV-1201-07 (David, 2026-12-01): «Resguardo» guarda la causa, los intentos y desde cuándo; convive con la revisión de Calidad; el aviso de
// 48 horas sin sábados ni domingos (LOG-07, PEND-12-001) se mide sobre ese estado y va a quien tiene logistica.operar.
test('resguardo: causa, intentos que suben con cada devolución, convive con Calidad y se reasigna tras la liberación; aviso de 48 horas hábiles', async () => {
  const e = await envioListo('CLN-003');
  await rutaPublicada([e.shipmentId]);
  const cargar = async () => {
    const s = await envio(e.shipmentId);
    ok(await http.post(S.logistica, `${L}/envios/${s.id}/carga`, {expected_revision: s.revision}));
  };
  const devolucion = async motivo => {
    ok(await subirEvidencia(e.shipmentId), 201);
    const s = await envio(e.shipmentId);
    ok(await http.post(S.logistica, `${L}/envios/${s.id}/devolucion`, {expected_revision: s.revision, motivo}));
    return envio(e.shipmentId);
  };
  const devolver = async motivo => {await cargar(); return devolucion(motivo);};
  const liberar = async code => {
    const rev = ok(await http.get(S.calidad, '/api/v1/calidad/devoluciones?estado=pendiente')).items.find(x => x.shipment_code === code);
    assert.ok(rev, 'la devolución abre su revisión de Calidad');
    ok(await http.post(S.calidad, `/api/v1/calidad/devoluciones/${rev.id}/revision`, {expected_revision: rev.revision, outcome: 'liberar', resolution: 'Sin hallazgos (prueba)'}));
  };
  // Primera devolución: estado propio con causa, un intento y fecha de entrada; sigue bloqueado por la revisión de Calidad a la vez.
  let s = await devolver('Clínica cerrada (prueba)');
  assert.equal(s.status, 'resguardo');
  assert.equal(s.return_attempts, 1);
  assert.equal(s.resguardo_reason, 'Clínica cerrada (prueba)');
  assert.ok(s.resguardo_since);
  const tarjeta = ok(await http.get(S.logistica, `${L}/centro`)).cards.find(c => c.shipment_id === s.id);
  assert.deepEqual({m: tarjeta.resguardo.motivo, i: tarjeta.resguardo.intentos}, {m: 'Clínica cerrada (prueba)', i: 1});
  assert.equal(tarjeta.readiness.devolucion_estado, 'en_revision', 'resguardo y revisión de Calidad a la vez');
  const acuse = ok(await http.get(S.logistica, `${L}/acuses`)).items.find(x => x.shipment_id === s.id);
  assert.equal(acuse.resguardo.intentos, 1);
  const ruta2 = ok(await http.post(S.logistica, `${L}/rutas`, {route_date: await hoy(), courier_staff_id: (await owner.query("SELECT id FROM staff_members WHERE laboratory_id=$1 AND employee_code='MEN-02'", [config.labId])).rows[0].id, zone_code: 'sur'}), 201);
  assert.equal((await http.post(S.logistica, `${L}/envios/${s.id}/ruta`, {expected_revision: s.revision, route_id: ruta2.route_id})).body.code, 'DEVOLUCION_EN_REVISION');
  // Liberado por Calidad, el envío en resguardo se reasigna, se carga y vuelve a salir; los intentos se conservan.
  await liberar(s.code);
  s = await envio(s.id);
  ok(await http.post(S.logistica, `${L}/bultos/${s.packages[0].id}/ubicacion`, {expected_revision: s.packages[0].revision, cell_id: (await celdaLibre()).id}));
  s = await envio(s.id);
  ok(await http.post(S.logistica, `${L}/envios/${s.id}/ruta`, {expected_revision: s.revision, route_id: ruta2.route_id}));
  s = await envio(s.id);
  assert.equal(s.status, 'resguardo', 'asignado a una ruta sigue en resguardo hasta cargarlo');
  const rutaVista = ok(await http.get(S.logistica, `${L}/rutas`)).rutas.find(x => x.id === ruta2.route_id);
  ok(await http.post(S.logistica, `${L}/rutas/${ruta2.route_id}/publicacion`, {expected_revision: rutaVista.revision}));
  // Segunda devolución: los intentos suben a 2 y la causa es la última. La base lo impone aunque el UPDATE no pase por la API:
  // en ruta (con un intento ya contado) solo se regresa a resguardo sumando exactamente uno, y nunca a «abierta».
  await cargar();
  s = await envio(s.id);
  assert.equal(s.status, 'en_ruta');
  const ENTRADA = "status='resguardo',resguardo_reason='Causa (prueba)',resguardo_since=clock_timestamp(),revision=revision+1";
  await assert.rejects(() => comoApi(`UPDATE logistics_shipments SET status='abierta',revision=revision+1 WHERE laboratory_id=$1 AND id=$2`, [config.labId, s.id]), TRANSICION);
  await assert.rejects(() => comoApi(`UPDATE logistics_shipments SET ${ENTRADA} WHERE laboratory_id=$1 AND id=$2`, [config.labId, s.id]), TRANSICION, 'sin sumar el intento');
  await assert.rejects(() => comoApi(`UPDATE logistics_shipments SET ${ENTRADA},return_attempts=return_attempts+2 WHERE laboratory_id=$1 AND id=$2`, [config.labId, s.id]), TRANSICION, 'sumando dos');
  assert.equal((await comoApi(`UPDATE logistics_shipments SET ${ENTRADA},return_attempts=return_attempts+1 WHERE laboratory_id=$1 AND id=$2`, [config.labId, s.id])).rowCount, 1, 'control: sumar uno sí entra');
  s = await devolucion('Rechazado por la clínica (prueba)');
  assert.equal(s.status, 'resguardo');
  assert.equal(s.return_attempts, 2);
  assert.equal(s.resguardo_reason, 'Rechazado por la clínica (prueba)');
  // En resguardo la causa y la fecha de entrada no cambian, no se llega a «entregada» y, con la revisión de Calidad pendiente, no se sale a ruta ni se cancela.
  await assert.rejects(() => comoApi(`UPDATE logistics_shipments SET resguardo_since=clock_timestamp(),revision=revision+1 WHERE laboratory_id=$1 AND id=$2`, [config.labId, s.id]), TRANSICION, 'reiniciar el reloj');
  await assert.rejects(() => comoApi(`UPDATE logistics_shipments SET resguardo_reason='Otra causa',revision=revision+1 WHERE laboratory_id=$1 AND id=$2`, [config.labId, s.id]), TRANSICION, 'reescribir la causa');
  await assert.rejects(() => comoApi(`UPDATE logistics_shipments SET status='entregada',resguardo_reason=NULL,resguardo_since=NULL,delivered_at=clock_timestamp(),revision=revision+1 WHERE laboratory_id=$1 AND id=$2`, [config.labId, s.id]), TRANSICION);
  await assert.rejects(() => comoApi(`UPDATE logistics_shipments SET status='en_ruta',resguardo_reason=NULL,resguardo_since=NULL,loaded_at=clock_timestamp(),revision=revision+1 WHERE laboratory_id=$1 AND id=$2`, [config.labId, s.id]), TRANSICION, 'a ruta con revisión pendiente');
  await assert.rejects(() => comoApi(`UPDATE logistics_shipments SET status='cancelada',resguardo_reason=NULL,resguardo_since=NULL,cancelled_at=clock_timestamp(),cancel_reason='x',revision=revision+1 WHERE laboratory_id=$1 AND id=$2`, [config.labId, s.id]), TRANSICION, 'cancelar con revisión pendiente');
  // Aviso de 48 horas hábiles: uno reciente no avisa; uno viejo avisa una vez por día y llega a quien tiene logistica.operar.
  // La guarda de la base impide mover la fecha de entrada; para envejecerla la prueba la omite solo en esta sesión (replica).
  const fijar = async intervalo => {
    const cx = await owner.connect();
    try {
      await cx.query('BEGIN');
      await cx.query("SET LOCAL session_replication_role='replica'");
      await cx.query(`UPDATE logistics_shipments SET resguardo_since=clock_timestamp()-$3::interval,revision=revision+1 WHERE laboratory_id=$1 AND id=$2`, [config.labId, s.id, intervalo]);
      await cx.query('COMMIT');
    } catch (err) {
      await cx.query('ROLLBACK');
      throw err;
    } finally {
      cx.release();
    }
  };
  await fijar('1 hour');
  assert.ok(!ok(await http.get(S.logistica, `${L}/alertas`)).alertas.some(a => a.id === `resguardo:${s.id}`));
  await fijar('14 days');
  const alertaDe = async who => ok(await http.get(who, `${L}/alertas`)).alertas.find(a => a.id === `resguardo:${s.id}`);
  // Sin calendario vigente el aviso queda en espera (la base no admite un calendario vacío: solo se comprueba mientras el laboratorio no tiene
  // ninguno, como en una base nueva). Después se instala el de lunes a viernes, el de Captura.
  const tieneCalendario = (await owner.query("SELECT 1 FROM settings_versions WHERE laboratory_id=$1 AND scope='laboratorio.calendario'", [config.labId])).rowCount > 0;
  if (!tieneCalendario) {
    assert.equal(await alertaDe(S.logistica), undefined, 'sin calendario vigente el aviso queda en espera');
    assert.equal(ok(await http.post(S.logistica, `${L}/alertas/evaluacion`, {})).notificadas, '0');
  }
  // DV-1201-10: un calendario sin horario sigue valiendo para Captura, pero el aviso de Resguardo queda apagado y Logística lo ve en un recuadro.
  await instalarCalendarioSintetico(owner, config.labId, USERS.admin);
  assert.equal(await alertaDe(S.logistica), undefined, 'calendario sin horario: el aviso no se manda');
  const apagado = ok(await http.get(S.logistica, `${L}/alertas`)).aviso_resguardo;
  assert.deepEqual([apagado.activo, apagado.umbral_horas], [false, 48]);
  assert.equal(apagado.motivo, 'El aviso de Resguardo está apagado: falta capturar el calendario del laboratorio en Configuración');
  assert.equal(ok(await http.post(S.logistica, `${L}/alertas/evaluacion`, {})).notificadas, '0');
  // El laboratorio trabaja de lunes a viernes, de 8:00 a 18:30 (DV-1201-10).
  const HORARIO = {horario_inicio: '08:00', horario_fin: '18:30'};
  await publicarCalendario({dias_laborables: [1, 2, 3, 4, 5], dias_no_laborables: [], dias_abiertos_extraordinarios: [], vigente_desde: '2026-01-01', ...HORARIO});
  const alerta = await alertaDe(S.logistica);
  assert.ok(alerta && alerta.notificable, 'más de 48 horas hábiles en resguardo');
  assert.equal(ok(await http.get(S.logistica, `${L}/alertas`)).aviso_resguardo.activo, true);
  // DV-1201-09: el umbral es un ajuste versionado del laboratorio; con 400 horas, 14 días de resguardo todavía no avisan.
  await publicarAjuste('logistica.resguardo', {umbral_horas: 400});
  assert.equal(await alertaDe(S.logistica), undefined, 'umbral configurado en 400 horas hábiles');
  assert.equal(ok(await http.get(S.logistica, `${L}/alertas`)).aviso_resguardo.umbral_horas, 400);
  await publicarAjuste('logistica.resguardo', {umbral_horas: 48});
  assert.ok(await alertaDe(S.logistica));
  assert.equal(await alertaDe(S.lectura), undefined, 'quien solo tiene logistica.leer no ve el aviso de operación');
  // El aviso cuenta las horas hábiles del calendario vigente del laboratorio (el de Captura), no solo lunes a viernes.
  const dia = n => {const d = new Date(`${hoyTexto}T00:00:00Z`); d.setUTCDate(d.getUTCDate() - n); return d.toISOString().slice(0, 10);};
  const hoyTexto = await hoy();
  const LUNES_A_VIERNES = {dias_laborables: [1, 2, 3, 4, 5], dias_no_laborables: [], dias_abiertos_extraordinarios: [], vigente_desde: '2026-01-01', ...HORARIO};
  await publicarCalendario({...LUNES_A_VIERNES, dias_no_laborables: Array.from({length: 16}, (_, n) => ({fecha: dia(n), descripcion: 'Cierre (prueba)'}))});
  assert.equal(await alertaDe(S.logistica), undefined, 'los días no laborables no cuentan');
  const abiertos = n => ({dias_laborables: [], dias_no_laborables: [], vigente_desde: '2026-01-01', ...HORARIO,
    dias_abiertos_extraordinarios: Array.from({length: n}, (_, i) => ({fecha: dia(3 + i), descripcion: 'Apertura extraordinaria (prueba)'}))});
  await publicarCalendario(abiertos(1));
  assert.equal(await alertaDe(S.logistica), undefined, 'un día abierto extraordinario suma 10,5 horas: no alcanza');
  await publicarCalendario(abiertos(5));
  assert.ok(await alertaDe(S.logistica), 'cinco días abiertos extraordinarios suman 52,5 horas');
  await publicarCalendario(LUNES_A_VIERNES);
  assert.ok(await alertaDe(S.logistica));
  // El planificador no tiene permisos propios y aun así emite el aviso, a quien tiene logistica.operar; la evaluación manual no lo duplica.
  const c = await owner.connect();
  try {
    await c.query('BEGIN');
    const key = await operacion(c, config, {actor: USERS.admin, command: 'evaluarAlertasLogistica'});
    await evaluarAlertasLogistica({client: c, config, auth: {user_id: USERS.admin, grants: []}, key});
    await c.query('COMMIT');
  } catch (err) {
    await c.query('ROLLBACK');
    throw err;
  } finally {
    c.release();
  }
  // DV-1201-09: el aviso llega a Logística (logistica.operar) y a la jefa de producción (produccion.supervisar), cada uno por su tipo de aviso.
  const avisos = (await owner.query("SELECT kind,audience_permission FROM notifications WHERE laboratory_id=$1 AND kind LIKE 'logistica.resguardo_48h%' AND entity_id=$2 ORDER BY kind", [config.labId, s.id])).rows;
  assert.deepEqual(avisos, [{kind: 'logistica.resguardo_48h', audience_permission: 'logistica.operar'}, {kind: 'logistica.resguardo_48h_produccion', audience_permission: 'produccion.supervisar'}]);
  assert.equal(ok(await http.post(S.logistica, `${L}/alertas/evaluacion`, {})).notificadas, '0', 'sin duplicados el mismo día');
  // Limpieza: Calidad libera y el envío en resguardo se cancela (la cancelación borra la causa y la fecha de entrada).
  await liberar(s.code);
  s = await envio(s.id);
  if (s.route_id) ok(await http.post(S.logistica, `${L}/envios/${s.id}/ruta`, {expected_revision: s.revision, route_id: null}));
  s = await envio(s.id);
  ok(await http.post(S.logistica, `${L}/envios/${s.id}/cancelacion`, {expected_revision: s.revision, motivo: 'Limpieza (prueba)'}));
  s = await envio(s.id);
  assert.equal(s.status, 'cancelada');
  assert.equal(s.resguardo_since, null);
  assert.equal(s.return_attempts, 2);
});

// Envío devuelto y en resguardo: la revisión de Calidad queda pendiente (o retenida) hasta que Calidad la revisa.
async function devueltoEnResguardo({piezas = []} = {}) {
  const e = await envioListo('CLN-003');
  if (piezas.length) {
    const rev = (await owner.query('SELECT header_revision FROM orders WHERE laboratory_id=$1 AND id=$2', [config.labId, e.orderId])).rows[0].header_revision;
    for (const [k, t] of piezas.entries()) {
      await owner.query("INSERT INTO order_sent_items(laboratory_id,order_id,header_revision,item_no,kind,label,other_text) VALUES($1,$2,$3,$4,'otro','Otro',$5)", [config.labId, e.orderId, rev, k + 1, t]);
    }
    ok(await http.post(S.logistica, `${L}/envios/${e.shipmentId}/material-regreso`, {expected_revision: (await envio(e.shipmentId)).revision,
      items: piezas.map((_, k) => ({order_id: e.orderId, item_no: k + 1, outcome: 'regresa'}))}));
  }
  await rutaPublicada([e.shipmentId]);
  let s = await envio(e.shipmentId);
  ok(await http.post(S.logistica, `${L}/envios/${s.id}/carga`, {expected_revision: s.revision}));
  s = await envio(s.id);
  ok(await subirEvidencia(s.id), 201);
  s = await envio(s.id);
  ok(await http.post(S.logistica, `${L}/envios/${s.id}/devolucion`, {expected_revision: s.revision, motivo: 'Clínica cerrada (prueba)'}));
  s = await envio(s.id);
  assert.equal(s.status, 'resguardo');
  const rev = ok(await http.get(S.calidad, '/api/v1/calidad/devoluciones?estado=pendiente')).items.find(x => x.shipment_code === s.code);
  return {e, s, rev};
}
const revisarDevolucion = (rev, body) => http.post(S.calidad, `/api/v1/calidad/devoluciones/${rev.id}/revision`, {expected_revision: rev.revision, ...body});

test('resguardo: con la revisión liberada se opera como un envío abierto (datos, partidas, bultos, sello, ubicación, material y excepción de consolidación)', async () => {
  const {e, s: s0, rev} = await devueltoEnResguardo({piezas: ['Modelo SINTÉTICO A']});
  ok(await revisarDevolucion(rev, {outcome: 'liberar', resolution: 'Sin hallazgos (prueba)'}));
  let s = await envio(s0.id);
  const sigue = async () => {s = await envio(s0.id); assert.equal(s.status, 'resguardo', 'el envío sigue en resguardo mientras no se carga'); return s;};
  // Datos y partidas.
  ok(await http.post(S.logistica, `${L}/envios/${s.id}/datos`, {expected_revision: s.revision, notes: 'Nota en resguardo (prueba)'}));
  await sigue();
  const otra = await ordenLista('CLN-003');
  ok(await http.post(S.logistica, `${L}/envios/${s.id}/unidades`, {expected_revision: s.revision, agregar: [otra.unitId]}));
  await sigue();
  ok(await http.post(S.logistica, `${L}/envios/${s.id}/unidades`, {expected_revision: s.revision, retirar: [otra.unitId], motivo: 'Retiro en resguardo (prueba)'}));
  await sigue();
  // Bultos: crear, descartar el vacío, reabrir el sellado, sellarlo otra vez y ubicarlo.
  const nuevo = ok(await http.post(S.logistica, `${L}/envios/${s.id}/bultos`, {expected_revision: s.revision}), 201);
  await sigue();
  const vacio = s.packages.find(p => p.id === nuevo.package_id);
  ok(await http.post(S.logistica, `${L}/bultos/${vacio.id}/descarte`, {expected_revision: vacio.revision}));
  let pkg = (await sigue()).packages.find(p => p.id === e.packageId);
  ok(await http.post(S.logistica, `${L}/bultos/${pkg.id}/reapertura`, {expected_revision: pkg.revision, motivo: 'Corregir el bulto (prueba)'}));
  pkg = (await sigue()).packages.find(p => p.id === e.packageId);
  assert.equal(pkg.status, 'abierto');
  for (const item of pkg.checklist.filter(i => i.required && !i.done)) {
    ok(await http.post(S.logistica, `${L}/bultos/${pkg.id}/receta`, {expected_revision: pkg.revision, item_id: item.id, hecho: true}));
    pkg = (await envio(s.id)).packages.find(p => p.id === e.packageId);
  }
  ok(await http.post(S.logistica, `${L}/bultos/${pkg.id}/sello`, {expected_revision: pkg.revision, seal_number: `T-${randomUUID().slice(0, 6)}`}));
  pkg = (await sigue()).packages.find(p => p.id === e.packageId);
  ok(await http.post(S.logistica, `${L}/bultos/${pkg.id}/ubicacion`, {expected_revision: pkg.revision, cell_id: (await celdaLibre()).id}));
  await sigue();
  // Material del dentista: una pieza nueva se registra y la ya registrada se corrige.
  const revCab = (await owner.query('SELECT header_revision FROM orders WHERE laboratory_id=$1 AND id=$2', [config.labId, e.orderId])).rows[0].header_revision;
  await owner.query("INSERT INTO order_sent_items(laboratory_id,order_id,header_revision,item_no,kind,label,other_text) VALUES($1,$2,$3,2,'otro','Otro','Mordida SINTÉTICA B')", [config.labId, e.orderId, revCab]);
  ok(await http.post(S.logistica, `${L}/envios/${s.id}/material-regreso`, {expected_revision: s.revision, items: [{order_id: e.orderId, item_no: 2, outcome: 'regresa'}]}));
  await sigue();
  ok(await http.post(S.logistica, `${L}/envios/${s.id}/material-regreso/correccion`, {expected_revision: s.revision,
    items: [{order_id: e.orderId, item_no: 1, outcome: 'va_en_trabajo', reason: 'Se corrige en resguardo (prueba)'}]}));
  await sigue();
  // Excepción de consolidación.
  ok(await http.post(S.logistica, `${L}/incidencias`, {stage: 'consolidacion', shipment_id: s.id, expected_revision: s.revision, type_code: 'direccion', description: 'Dirección por confirmar (prueba)'}), 201);
  await sigue();
  // Y se cancela como uno abierto, con la causa y la fecha de entrada borradas.
  ok(await http.post(S.logistica, `${L}/envios/${s.id}/cancelacion`, {expected_revision: s.revision, motivo: 'Limpieza (prueba)'}));
  s = await envio(s0.id);
  assert.equal(s.status, 'cancelada');
  assert.equal(s.resguardo_since, null);
});

test('resguardo retenido por Calidad: ni la carga ni la cancelación pasan hasta que Calidad libera', async () => {
  const {s: s0, rev} = await devueltoEnResguardo();
  ok(await revisarDevolucion(rev, {outcome: 'retener', resolution: 'Se retiene para revisión (prueba)'}));
  let s = await envio(s0.id);
  assert.equal(s.status, 'resguardo');
  assert.equal((await http.post(S.logistica, `${L}/envios/${s.id}/carga`, {expected_revision: s.revision})).body.code, 'DEVOLUCION_RETENIDA');
  assert.equal((await http.post(S.logistica, `${L}/envios/${s.id}/cancelacion`, {expected_revision: s.revision, motivo: 'Intento (prueba)'})).body.code, 'DEVOLUCION_RETENIDA');
  // La base lo repite: el retenido sin liberar no sale a ruta ni se cancela aunque el UPDATE no pase por la API.
  await assert.rejects(() => comoApi(`UPDATE logistics_shipments SET status='en_ruta',resguardo_reason=NULL,resguardo_since=NULL,loaded_at=clock_timestamp(),revision=revision+1 WHERE laboratory_id=$1 AND id=$2`, [config.labId, s.id]), TRANSICION);
  await assert.rejects(() => comoApi(`UPDATE logistics_shipments SET status='cancelada',resguardo_reason=NULL,resguardo_since=NULL,cancelled_at=clock_timestamp(),cancel_reason='x',revision=revision+1 WHERE laboratory_id=$1 AND id=$2`, [config.labId, s.id]), TRANSICION);
  const ret = ok(await http.get(S.calidad, '/api/v1/calidad/devoluciones?estado=retenido')).items.find(x => x.id === rev.id);
  ok(await http.post(S.calidad, `/api/v1/calidad/devoluciones/${rev.id}/liberacion`, {expected_revision: ret.revision, note: 'Calidad libera (prueba)'}));
  s = await envio(s.id);
  ok(await http.post(S.logistica, `${L}/envios/${s.id}/cancelacion`, {expected_revision: s.revision, motivo: 'Limpieza (prueba)'}));
  assert.equal((await envio(s.id)).status, 'cancelada');
});

test('resguardo en la base: un envío abierto no pasa a resguardo ni a entregada; uno en ruta no vuelve a abierta y solo entra a resguardo sumando un intento', async () => {
  const e = await envioListo('CLN-003');
  let s = await envio(e.shipmentId);
  const ENTRADA = "status='resguardo',resguardo_reason='Causa (prueba)',resguardo_since=clock_timestamp(),return_attempts=1,revision=revision+1";
  await assert.rejects(() => comoApi(`UPDATE logistics_shipments SET ${ENTRADA} WHERE laboratory_id=$1 AND id=$2`, [config.labId, s.id]), TRANSICION, 'abierta → resguardo');
  await rutaPublicada([e.shipmentId]);
  s = await envio(s.id);
  ok(await http.post(S.logistica, `${L}/envios/${s.id}/carga`, {expected_revision: s.revision}));
  s = await envio(s.id);
  assert.equal(s.status, 'en_ruta');
  await assert.rejects(() => comoApi(`UPDATE logistics_shipments SET status='abierta',revision=revision+1 WHERE laboratory_id=$1 AND id=$2`, [config.labId, s.id]), TRANSICION, 'en_ruta → abierta');
  await assert.rejects(() => comoApi(`UPDATE logistics_shipments SET ${ENTRADA.replace('return_attempts=1','return_attempts=2')} WHERE laboratory_id=$1 AND id=$2`, [config.labId, s.id]), TRANSICION, 'saltarse un intento');
  assert.equal((await comoApi(`UPDATE logistics_shipments SET ${ENTRADA} WHERE laboratory_id=$1 AND id=$2`, [config.labId, s.id])).rowCount, 1, 'control: en_ruta → resguardo con el primer intento');
  // Limpieza: la ruta se devuelve por la API y el envío se cancela cuando Calidad libera.
  ok(await subirEvidencia(s.id), 201);
  s = await envio(s.id);
  ok(await http.post(S.logistica, `${L}/envios/${s.id}/devolucion`, {expected_revision: s.revision, motivo: 'Limpieza (prueba)'}));
  const rev = ok(await http.get(S.calidad, '/api/v1/calidad/devoluciones?estado=pendiente')).items.find(x => x.shipment_code === s.code);
  ok(await revisarDevolucion(rev, {outcome: 'liberar', resolution: 'Limpieza (prueba)'}));
  s = await envio(s.id);
  if (s.route_id) ok(await http.post(S.logistica, `${L}/envios/${s.id}/ruta`, {expected_revision: s.revision, route_id: null}));
  s = await envio(s.id);
  ok(await http.post(S.logistica, `${L}/envios/${s.id}/cancelacion`, {expected_revision: s.revision, motivo: 'Limpieza (prueba)'}));
});
