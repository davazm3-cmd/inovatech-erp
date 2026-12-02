import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {owner, sesion, nuevaApp, cliente, capturarOrden, config, USERS} from './helpers.js';
import {createDispatcher} from '../src/dispatcher.js';
import {capturarConfiguracion, restaurarConfiguracion} from './captura-configuracion-fixture.js';
import {poolRuntime} from '../src/conexiones.js';

// Recorrido de punta a punta del núcleo (API + PostgreSQL real): alta v2 → revisión → aprobación con cargo congelado
// → incorporación → avance por la ruta → compuerta de Calidad → rechazo con NC → retrabajo → reinspección → entrega.
let app, http;
const S = {};
let configuracionPrevia;
before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  for (const u of ['admin', 'coordinador', 'tecnico', 'calidad', 'finanzas', 'recepcion', 'logistica', 'direccion']) S[u] = await sesion(u);
  // Esta suite comparte base con otras pruebas que configuran reglas sintéticas distintas. El recorrido legado
  // ejercita explícitamente las reglas de la semilla: lista Premium, suspensión y aviso de tope de crédito.
  const scopes = ['comercial.precios', 'clientes.estados', 'finanzas.credito'];
  configuracionPrevia = await capturarConfiguracion(owner, config.labId, scopes);
  assert.equal(configuracionPrevia.length, scopes.length, 'los tres ámbitos pertenecen a la semilla sintética');
  for (const [scope, payload] of [
    ['comercial.precios', {redondeo: 'ninguno', mostrar_iva_incluido: false}],
    ['clientes.estados', {
      prospecto: {descripcion: 'Sin órdenes aún', bloquea_aprobacion: false},
      activo: {descripcion: 'Operación normal', bloquea_aprobacion: false},
      suspendido: {descripcion: 'Pausa temporal de servicio y facturación', bloquea_aprobacion: true},
      inactivo: {descripcion: 'No recibe nuevas órdenes', bloquea_aprobacion: true},
    }],
    ['finanzas.credito', {dias_credito_default: 30, avisar_tope_credito: true, bloquear_con_vencido: false}],
  ]) {
    const ruta = `/api/v1/configuracion/ajustes/${scope}`;
    const actual = await http.get(S.admin, ruta);
    assert.equal(actual.status, 200, JSON.stringify(actual.body));
    const guardado = await http.post(S.admin, ruta, {expected_revision: actual.body.revision,
      payload, reason: 'Política de ejemplo SINTÉTICA para flujo de prueba'});
    assert.equal(guardado.status, 200, JSON.stringify(guardado.body));
  }
});
after(async () => {
  try {await restaurarConfiguracion(owner, config.labId, USERS.admin, configuracionPrevia ?? []);}
  finally {if (app) await app.close(); await owner.end();}
});

// La app de prueba no arranca el despachador: los eventos de la orden (reservas de material) se procesan aquí de forma
// explícita, solo los de esa orden, para que la compuerta de materiales no dependa de otro proceso sobre la misma base.
async function procesarEventosDeOrden(orderId) {
  const ids = (await owner.query('SELECT id FROM business_events WHERE laboratory_id=$1 AND order_id=$2 AND published_at IS NULL',
    [config.labId, orderId])).rows.map(r => r.id);
  const runtime = poolRuntime(config, {max: 1});
  const errores = [];
  try {
    await createDispatcher(runtime, config, {eventIds: ids, batch: ids.length + 1, onError: e => errores.push(e)}).tick();
  } finally {
    await runtime.end();
  }
  assert.deepEqual(errores.map(e => e.message), [], 'los eventos de la orden se publican sin error');
}

async function detalle(id, who = S.coordinador) {
  const r = await http.get(who, `/api/v1/tablero/ordenes/${id}`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body;
}

test('orden de punta a punta con compuertas del servidor', async () => {
  const {orderId, customerId} = await capturarOrden(http, S.recepcion, {customerCode: 'CLN-001', variant: 'Corona de zirconio · EJEMPLO'});
  let d = await detalle(orderId, S.finanzas);
  assert.equal(d.estado_general, 'en-revision');
  assert.equal(d.economy.payment_status, 'sin-cargo');
  assert.match(d.folio, /^OT-\d{4,}$/);

  // Sin permiso de revisión: 403 aunque el cuerpo sea válido.
  let r = await http.post(S.tecnico, `/api/v1/tablero/ordenes/${orderId}/aprobacion`, {expected_revision: d.revision, priority: 'alta', committed_due_date: '2099-01-01'});
  assert.equal(r.status, 403);

  const q = await http.get(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/cotizacion`);
  assert.equal(q.status, 200);
  assert.ok(q.body.suggested_committed_due_date, 'sugerencia de fecha compromiso desde produccion.plazos');
  assert.equal(q.body.pricing.visible, false, 'el coordinador no tiene permiso de economía');

  r = await http.post(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/aprobacion`, {expected_revision: d.revision, priority: 'alta', committed_due_date: '2000-01-01'});
  assert.equal(r.status, 422, 'fecha compromiso anterior a hoy');
  r = await http.post(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/aprobacion`, {expected_revision: '999', priority: 'alta', committed_due_date: q.body.suggested_committed_due_date});
  assert.equal(r.status, 409);
  assert.equal(r.body.code, 'REVISION_CAMBIO');

  const body = {expected_revision: d.revision, priority: 'alta', committed_due_date: q.body.suggested_committed_due_date, incorporar: true};
  r = await http.post(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/aprobacion`, body);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.charge_folio, /^CAR-\d{5}$/);
  assert.equal(r.body.units.length, 1);
  // Lista especial del cliente CLN-001: 2400.00 (C1, David 2026-11-09: sin segmentos no hay descuento; precio de la lista propia del cliente), congelado en la orden y en el cargo (se comprueba abajo).
  // Coordinación no ve la economía de las órdenes: el acuse no trae el importe (SPEC §3.3.1; H-07).
  assert.equal(r.body.amount, null);
  const replay = await http.post(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/aprobacion`, body, {key: r.key});
  assert.deepEqual(replay.body, r.body, 'el reintento con la misma clave reproduce el acuse');
  const otra = await http.post(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/aprobacion`, {...body, priority: 'normal'}, {key: r.key});
  assert.equal(otra.status, 409);
  assert.equal(otra.body.code, 'OPERACION_REUTILIZADA');
  const charge = (await owner.query('SELECT amount::text,customer_id FROM charges WHERE laboratory_id=$1 AND order_id=$2', [config.labId, orderId])).rows[0];
  assert.deepEqual(charge, {amount: '2400.00', customer_id: customerId});
  // Receta de la corona (disco de zirconio y colorante): el consumidor crea reservas que nadie surte en esta prueba.
  await procesarEventosDeOrden(orderId);
  const reservas = (await owner.query(`SELECT count(*)::int AS n,count(*) FILTER (WHERE status='surtida')::int AS surtidas FROM stock_reservations
    WHERE laboratory_id=$1 AND order_id=$2 AND status<>'cancelada'`, [config.labId, orderId])).rows[0];
  assert.ok(reservas.n > 0 && reservas.surtidas < reservas.n, JSON.stringify(reservas));

  d = await detalle(orderId, S.finanzas);
  assert.equal(d.estado_general, 'en-proceso');
  assert.equal(d.economy.payment_status, 'pendiente');
  assert.equal(d.economy.balance, '2400.00');
  let unit = d.units[0];
  const unitId = unit.id;
  let revision = unit.revision;

  // Calidad no opera el flujo (no tiene produccion.operar).
  r = await http.post(S.calidad, `/api/v1/produccion/unidades/${unitId}/avance`, {expected_revision: revision});
  assert.equal(r.status, 403);

  // El técnico avanza nodo a nodo hasta Calidad.
  for (let i = 0; i < 20; i++) {
    r = await http.post(S.tecnico, `/api/v1/produccion/unidades/${unitId}/avance`, {expected_revision: revision});
    if (r.status === 409 && r.body.code === 'CALIDAD_PENDIENTE') break;
    assert.equal(r.status, 200, JSON.stringify(r.body));
    revision = r.body.revision;
    if (r.body.station === 'calidad') {
      // Salir de Calidad sin inspección aprobada está prohibido.
      const blocked = await http.post(S.tecnico, `/api/v1/produccion/unidades/${unitId}/avance`, {expected_revision: revision});
      assert.equal(blocked.status, 409);
      assert.equal(blocked.body.code, 'CALIDAD_PENDIENTE');
      break;
    }
  }
  assert.equal(r.body.station ?? 'calidad', 'calidad');
  const stale = await http.post(S.tecnico, `/api/v1/produccion/unidades/${unitId}/avance`, {expected_revision: String(Number(revision) - 1)});
  assert.equal(stale.status, 409);
  assert.equal(stale.body.code, 'REVISION_CAMBIO');

  // «Adelantar» (supervisión, con motivo): sin produccion.supervisar → 403; ni con ese permiso se omite Calidad sin
  // inspección aprobada (409 NO_SE_PUEDE_OMITIR_CALIDAD) y la UP no se mueve ni deja eventos.
  const posicion = async () => (await owner.query('SELECT node_ordinal,revision::text AS revision,(SELECT count(*)::int FROM production_unit_events e WHERE e.unit_id=pu.id) AS eventos FROM production_units pu WHERE id=$1', [unitId])).rows[0];
  const enCalidad = await posicion();
  r = await http.post(S.tecnico, `/api/v1/produccion/unidades/${unitId}/adelanto`, {expected_revision: revision, to_node: enCalidad.node_ordinal + 1, motivo: 'Sin permiso (prueba)'});
  assert.equal(r.status, 403);
  r = await http.post(S.coordinador, `/api/v1/produccion/unidades/${unitId}/adelanto`, {expected_revision: revision, to_node: enCalidad.node_ordinal + 1, motivo: 'Omitir la inspección (prueba)'});
  assert.equal(r.status, 409, JSON.stringify(r.body));
  assert.equal(r.body.code, 'NO_SE_PUEDE_OMITIR_CALIDAD');
  assert.deepEqual(await posicion(), enCalidad, 'la UP sigue en Calidad, con la misma revisión y sin eventos nuevos');

  // «Corrección de ubicación» (David, 2026-11-30): también exige produccion.supervisar. El técnico (produccion.operar) recibe 403 y la UP no se mueve;
  // el coordinador la regresa un nodo (200) y el técnico la vuelve a avanzar hasta Calidad.
  const correccion = {expected_revision: revision, to_node: enCalidad.node_ordinal - 1, tipo: 'correccion-ubicacion', causa: 'La unidad seguía un nodo atrás (prueba)'};
  r = await http.post(S.tecnico, `/api/v1/produccion/unidades/${unitId}/regreso`, correccion);
  assert.equal(r.status, 403, JSON.stringify(r.body));
  assert.deepEqual(await posicion(), enCalidad, 'el 403 no mueve la UP');
  r = await http.post(S.coordinador, `/api/v1/produccion/unidades/${unitId}/regreso`, correccion);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal((await posicion()).node_ordinal, enCalidad.node_ordinal - 1);
  r = await http.post(S.tecnico, `/api/v1/produccion/unidades/${unitId}/avance`, {expected_revision: r.body.revision});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  revision = r.body.revision;
  assert.equal((await posicion()).node_ordinal, enCalidad.node_ordinal);

  // Rechazo: exige NC; la UP queda rechazada en Calidad.
  const checklist = (await http.get(S.calidad, '/api/v1/calidad/checklists')).body.items[0];
  const todos = checklist.items.map(i => ({item_id: i.id, ...(i.type === 'check' ? {checked: true} : {value: 'ok'})}));
  r = await http.post(S.calidad, `/api/v1/calidad/unidades/${unitId}/inspeccion`, {expected_revision: revision, checklist_id: checklist.id,
    checklist_version: checklist.current_version, results: todos, outcome: 'rechazada'});
  assert.equal(r.status, 400, 'rechazar sin NC es inválido');
  r = await http.post(S.calidad, `/api/v1/calidad/unidades/${unitId}/inspeccion`, {expected_revision: revision, checklist_id: checklist.id,
    checklist_version: checklist.current_version, results: todos, outcome: 'rechazada', nc: {severity: 'mayor', category_code: 'ajuste', description: 'Ajuste insuficiente (prueba)'}});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.nc_code, /^NC-\d{4}-\d{3,}$/);
  d = await detalle(orderId);
  unit = d.units[0];
  assert.equal(unit.quality_status, 'rechazada');

  // Retrabajo vinculado a la NC: la UP regresa al nodo indicado (Acabado) y la inspección se reinicia.
  const nodes = (await http.get(S.coordinador, '/api/v1/produccion/estructura')).body.routes.find(x => x.code === unit.route_code).nodes;
  const acabado = [...nodes].reverse().find(n => n.station_code === 'acabado' && n.ordinal < unit.node_ordinal);
  const nc = (await http.get(S.calidad, `/api/v1/calidad/no-conformidades?unit_id=${unitId}`)).body.items[0];
  r = await http.post(S.calidad, '/api/v1/calidad/retrabajos', {unit_id: unitId, expected_revision: unit.revision, nonconformity_id: nc.id, origin: 'no-conformidad',
    reason: 'Rebajar contacto proximal (prueba)', to_node: acabado.ordinal});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(r.body.station, 'acabado');
  d = await detalle(orderId);
  unit = d.units[0];
  assert.equal(unit.quality_status, 'pendiente');

  // Avanza de nuevo hasta Calidad; al salir de la estación del retrabajo, éste se completa.
  revision = unit.revision;
  for (let i = 0; i < 10; i++) {
    r = await http.post(S.tecnico, `/api/v1/produccion/unidades/${unitId}/avance`, {expected_revision: revision});
    assert.equal(r.status, 200, JSON.stringify(r.body));
    revision = r.body.revision;
    if (r.body.station === 'calidad') break;
  }
  const rw = (await http.get(S.calidad, `/api/v1/calidad/retrabajos?unit_id=${unitId}`)).body.items[0];
  assert.equal(rw.status, 'completado');

  // Liberar: criterios obligatorios incompletos → 422; completos → aprobada y avance automático a Entrega (lista).
  const sinUno = todos.map(x => (x.item_id === 'ajuste' ? {...x, checked: false} : x));
  r = await http.post(S.calidad, `/api/v1/calidad/unidades/${unitId}/inspeccion`, {expected_revision: revision, checklist_id: checklist.id,
    checklist_version: checklist.current_version, results: sinUno, outcome: 'aprobada'});
  assert.equal(r.status, 422);
  assert.equal(r.body.code, 'CRITERIOS_INCOMPLETOS');
  // Materiales sin surtir: aprobar exige justificación (política de ejemplo «advertir», no «bloquear»).
  r = await http.post(S.calidad, `/api/v1/calidad/unidades/${unitId}/inspeccion`, {expected_revision: revision, checklist_id: checklist.id,
    checklist_version: checklist.current_version, results: todos, outcome: 'aprobada'});
  assert.equal(r.status, 422);
  assert.equal(r.body.code, 'JUSTIFICACION_REQUERIDA');
  r = await http.post(S.calidad, `/api/v1/calidad/unidades/${unitId}/inspeccion`, {expected_revision: revision, checklist_id: checklist.id,
    checklist_version: checklist.current_version, results: todos, outcome: 'aprobada', materials_justification: 'Material surtido fuera del sistema (prueba)'});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.attempt, '2');
  const inspeccion = (await owner.query('SELECT materials_complete,materials_justification FROM quality_inspections WHERE laboratory_id=$1 AND unit_id=$2 AND attempt=2',
    [config.labId, unitId])).rows[0];
  assert.deepEqual(inspeccion, {materials_complete: false, materials_justification: 'Material surtido fuera del sistema (prueba)'});
  assert.equal(r.body.station, 'entrega');
  assert.equal(r.body.status, 'lista');
  d = await detalle(orderId);
  assert.equal(d.estado_general, 'terminada');

  // Entrega explícita (Logística): la orden queda entregada y la UP cerrada.
  r = await http.post(S.tecnico, `/api/v1/tablero/ordenes/${orderId}/entrega`, {received_by: 'Recepción de la clínica (prueba)'});
  assert.equal(r.status, 403);
  r = await http.post(S.logistica, `/api/v1/tablero/ordenes/${orderId}/entrega`, {received_by: 'Recepción de la clínica (prueba)', evidence: 'Firma (prueba)'});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.order_delivered, true);
  d = await detalle(orderId);
  assert.equal(d.estado_general, 'entregada');
  assert.equal(d.deliveries.length, 1);
  r = await http.post(S.tecnico, `/api/v1/produccion/unidades/${unitId}/avance`, {expected_revision: revision});
  assert.equal(r.status, 409);

  // Bitácora: los hechos quedaron registrados en orden.
  const act = (await http.get(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/actividad`)).body.items.map(e => e.type);
  for (const t of ['orden_enviada', 'orden_aprobada', 'orden_incorporada', 'calidad_rechazada', 'up_regresada', 'calidad_liberada', 'orden_entregada']) assert.ok(act.includes(t), t);
  const ev = (await http.get(S.coordinador, `/api/v1/produccion/unidades/${unitId}/eventos`)).body.items.map(e => e.type);
  for (const t of ['creada', 'entrada', 'salida', 'calidad_rechazada', 'regreso', 'retrabajo_iniciado', 'retrabajo_completado', 'calidad_aprobada', 'lista', 'entregada']) assert.ok(ev.includes(t), t);
});

test('revisión con observaciones y cambios controlados con motivo', async () => {
  const {orderId} = await capturarOrden(http, S.recepcion, {customerCode: 'CLN-002', variant: 'Prótesis total · EJEMPLO'});
  let d = await detalle(orderId);
  let r = await http.post(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/revision`, {expected_revision: d.revision, observations: 'Falta registro de mordida (prueba)'});
  assert.equal(r.status, 200);
  d = await detalle(orderId);
  assert.equal(d.review_status, 'requiere_correccion');
  assert.equal(d.estado_general, 'en-revision');
  const q = await http.get(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/cotizacion`);
  // AUD-06 (David, 2026-10-06): aprobar y devolver solo desde «En revisión». Una orden devuelta no se aprueba sin corregir ni se
  // devuelve otra vez (409 TRANSICION_INVALIDA), y nada cambia.
  const aprobar = rev => http.post(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/aprobacion`, {expected_revision: rev, priority: 'normal',
    committed_due_date: q.body.suggested_committed_due_date});
  r = await aprobar(d.revision);
  assert.deepEqual([r.status, r.body.code], [409, 'TRANSICION_INVALIDA'], JSON.stringify(r.body));
  r = await http.post(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/revision`, {expected_revision: d.revision, observations: 'Otra vez (prueba)'});
  assert.deepEqual([r.status, r.body.code], [409, 'TRANSICION_INVALIDA'], JSON.stringify(r.body));
  assert.equal((await detalle(orderId)).revision, d.revision, 'los rechazos no cambian la orden');
  assert.equal((await owner.query("SELECT count(*)::int AS n FROM order_reviews WHERE laboratory_id=$1 AND order_id=$2", [config.labId, orderId])).rows[0].n, 1,
    'una sola devolución');
  // T19: la regresa a revisión Administración (ordenes.administrar, 072) con motivo; Coordinación no puede.
  r = await http.post(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/regreso-revision`, {expected_revision: d.revision, reason: 'Se devolvió por error (prueba)'});
  assert.equal(r.status, 403, JSON.stringify(r.body));
  r = await http.post(S.admin, `/api/v1/tablero/ordenes/${orderId}/regreso-revision`, {expected_revision: d.revision, reason: '  '});
  assert.equal(r.status, 400, 'sin motivo');
  assert.equal((await detalle(orderId, S.admin)).puede.regresar_revision, true);
  r = await http.post(S.admin, `/api/v1/tablero/ordenes/${orderId}/regreso-revision`, {expected_revision: d.revision, reason: 'Se devolvió por error (prueba)'});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.review_status, 'en_revision');
  d = await detalle(orderId, S.admin);
  assert.deepEqual([d.review_status, d.estado_general, d.puede.regresar_revision], ['en_revision', 'en-revision', false]);
  const ev = (await http.get(S.admin, `/api/v1/tablero/ordenes/${orderId}/actividad`)).body.items.find(e => e.type === 'estado_corregido');
  assert.equal(ev?.detail, 'Se devolvió por error (prueba)');
  const bit = (await owner.query("SELECT data->>'reason' AS reason FROM audit_entries WHERE laboratory_id=$1 AND entity_id=$2 AND action='orden_regresada_a_revision'",
    [config.labId, orderId])).rows;
  assert.deepEqual(bit, [{reason: 'Se devolvió por error (prueba)'}]);
  // Ya en revisión, no se regresa otra vez.
  r = await http.post(S.admin, `/api/v1/tablero/ordenes/${orderId}/regreso-revision`, {expected_revision: d.revision, reason: 'Otra vez (prueba)'});
  assert.deepEqual([r.status, r.body.code], [409, 'TRANSICION_INVALIDA'], JSON.stringify(r.body));
  r = await aprobar(d.revision);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.units.length, 0, 'aprobada sin incorporar');
  d = await detalle(orderId);
  assert.equal(d.estado_general, 'aprobada');
  // Misma regla que al aprobar: la fecha compromiso nueva no puede quedar en el pasado (nada cambia).
  r = await http.post(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/datos`, {expected_revision: d.revision, committed_due_date: '2000-01-01', reason: 'Fecha pasada (prueba)'});
  assert.equal(r.status, 422);
  assert.equal(r.body.code, 'DATOS_INVALIDOS');
  // David, 2026-11-18: la prioridad solo es normal o alta; 'urgente' ya no existe y la API lo rechaza.
  r = await http.post(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/datos`, {expected_revision: d.revision, priority: 'urgente', reason: 'Valor retirado (prueba)'});
  assert.ok([400, 422].includes(r.status), JSON.stringify(r.body));
  r = await http.post(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/datos`, {expected_revision: d.revision, priority: 'alta', reason: 'El cliente adelanta la cita (prueba)'});
  assert.equal(r.status, 200);
  d = await detalle(orderId);
  assert.equal(d.priority, 'alta');
  r = await http.post(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/incorporacion`, {expected_revision: d.revision});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.units.length, 1);
  r = await http.post(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/incorporacion`, {expected_revision: r.body.revision ?? (await detalle(orderId)).revision});
  assert.equal(r.status, 409);
});

test('cliente suspendido: la política configurada bloquea la aprobación', async () => {
  const {orderId} = await capturarOrden(http, S.recepcion, {customerCode: 'CLN-006', variant: 'Rebase de prótesis · EJEMPLO'});
  const d = await detalle(orderId);
  const r = await http.post(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/aprobacion`, {expected_revision: d.revision, priority: 'normal', committed_due_date: '2099-01-01'});
  assert.equal(r.status, 409);
  assert.equal(r.body.code, 'CLIENTE_BLOQUEADO');
});

test('economía: solo con permiso; el CSV omite importes sin él', async () => {
  const sin = await http.get(S.tecnico, '/api/v1/tablero/ordenes');
  assert.equal(sin.body.economy_visible, false);
  assert.ok(sin.body.items.length > 0 && sin.body.items.every(i => i.economy.visible === false && !('amount' in i.economy)));
  const con = await http.get(S.direccion, '/api/v1/tablero/ordenes');
  assert.equal(con.body.economy_visible, true);
  // H-113: hay_ordenes dice si el laboratorio tiene alguna orden, aunque la lista venga vacía.
  assert.equal(con.body.hay_ordenes, true, 'con órdenes en la semilla');
  assert.equal(sin.body.hay_ordenes, true, 'también sin economía');
  const pd = await http.get(S.direccion, '/api/v1/tablero/ordenes?cobranza=por-decidir');
  if (pd.body.items.length === 0) assert.equal(pd.body.hay_ordenes, true, 'lista vacía, pero el laboratorio sí tiene órdenes (EXISTS)');
  const csvSin = await http.get(S.tecnico, '/api/v1/tablero/ordenes.csv');
  assert.ok(!String(csvSin.body).split('\n')[0].includes('Importe'));
  const csvCon = await http.get(S.finanzas, '/api/v1/tablero/ordenes.csv');
  assert.ok(String(csvCon.body).split('\n')[0].includes('Importe'));
});

test('revisión: saldo, límite e importes solo con permiso de economía; el tope de crédito informa sin bloquear la aprobación', async () => {
  const {orderId, customerId} = await capturarOrden(http, S.recepcion, {customerCode: 'CLN-001', variant: 'Corona de zirconio · EJEMPLO'});
  const url = `/api/v1/tablero/ordenes/${orderId}/cotizacion`;
  // Coordinación revisa, pero sin economía: ni saldo ni límite ni importes en la respuesta; sí la política (configuración).
  const sin = await http.get(S.coordinador, url);
  assert.equal(sin.status, 200, JSON.stringify(sin.body));
  assert.ok(!('balance' in sin.body.customer) && !('credit_limit' in sin.body.customer), 'sin economía no llegan saldo ni límite');
  assert.deepEqual(Object.keys(sin.body.pricing).sort(), ['missing_prices', 'visible']);
  assert.equal(sin.body.credit_policy.avisar_tope_credito, true);
  // Administración (con economía) recibe saldo, límite e importe: con ellos la interfaz evalúa el aviso.
  const limitePrevio = (await owner.query('SELECT credit_limit FROM customer_profiles WHERE laboratory_id=$1 AND customer_id=$2', [config.labId, customerId])).rows[0].credit_limit;
  // Preparación en la base de prueba: un límite por debajo del saldo más esta orden.
  await owner.query('UPDATE customer_profiles SET credit_limit=1,revision=revision+1 WHERE laboratory_id=$1 AND customer_id=$2', [config.labId, customerId]);
  try {
    const con = await http.get(S.admin, url);
    assert.equal(Number(con.body.customer.credit_limit), 1);
    assert.ok(con.body.customer.balance !== undefined && con.body.pricing.total, JSON.stringify(con.body.customer));
    // El aviso es informativo: la aprobación procede y el cargo usa el mismo importe de la cotización.
    const d = await detalle(orderId, S.admin);
    const ap = await http.post(S.admin, `/api/v1/tablero/ordenes/${orderId}/aprobacion`, {expected_revision: d.revision, priority: 'normal',
      committed_due_date: con.body.suggested_committed_due_date});
    assert.equal(ap.status, 200, JSON.stringify(ap.body));
    assert.equal(ap.body.amount, con.body.pricing.total);
  } finally {
    await owner.query('UPDATE customer_profiles SET credit_limit=$3,revision=revision+1 WHERE laboratory_id=$1 AND customer_id=$2', [config.labId, customerId, limitePrevio]);
  }
});
