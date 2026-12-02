import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner, sesion, nuevaApp, cliente, procesarEventos, config, USERS, esperarBloqueadas} from './helpers.js';
import {ESTADO_EXTERNO} from '../src/dominio/crm.js';
import {poolRuntime} from '../src/conexiones.js';

// Etapa 5 de la auditoría técnica del 2026-10-06 · estados de la orden, sobre PostgreSQL real con los comandos reales:
//  · H-34: la captura y el detalle que lee la clínica muestran el estado real de la orden (el del tablero), no «en_revision» fijo.
//  · H-35 (AUD-04): una orden que llegó a Terminada no se cancela aunque vuelva a producción (y la base lo repite); regresar una
//    unidad (lista o en flujo, CX-04) exige produccion.supervisar.
//  · H-36 (AUD-05): no se regresa una unidad que está en un bulto sellado o en un envío en ruta; de un bulto abierto sale (AUD-104).
//  · H-37 (AUD-06): aprobar y devolver solo desde «En revisión» y «Regresar a revisión» (T19); lo prueba flujo.test.js.
//  · H-43: cancelar decide con las partidas, los envíos y los bultos leídos después de bloquear (carreras reales, TRX-04).
//  · H-55 (R-185): en una orden cerrada no se escriben notas ni se suben o retiran archivos.
//  · H-92 (V-050, V-051, R-123): fechas de la cabecera contra hoy del laboratorio; la recepción la pone solo el laboratorio.
//  · H-93 (R-59): la corrección no revalida contra el catálogo vigente un trabajo que conserva su variante y su versión.
//  · H-105/R-220: el motivo de una cancelación se guarda completo (tope 500 puntos de código) y lo que excede se rechaza.
let app, http, runtime;
const S = {};
const lab = config.labId;
const L = '/api/v1/logistica';
const sufijo = randomUUID().slice(0, 6).toUpperCase();
let seq = 0;
const paciente = p => `${p} ${sufijo}-${++seq} · SINTÉTICO`;
const DA = 'dddddddd-0000-4000-8000-000000000001';
// PNG sintético decodificable: la preparación de fotos comprueba contenido, no solo firma.
const PNG = Buffer.from('89504e470d0a1a0a0000000d4948445200000002000000020802000000fdd49a730000000970485973000003e8000003e801b57b526b0000000e49444154089963f80f060c100a0053ba0bf56fec20310000000049454e44ae426082', 'hex');

before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  runtime = poolRuntime(config, {max: 2});
  for (const u of ['admin', 'coordinador', 'tecnico', 'calidad', 'logistica', 'recepcion']) S[u] = await sesion(u);
});
after(async () => {await app.close(); await runtime.end(); await owner.end();});

const ok = (r, status = 200) => {assert.equal(r.status, status, JSON.stringify(r.body)); return r.body;};
const uno = async (sql, params = []) => (await owner.query(sql, params)).rows[0];
const detalle = async (orderId, who = S.coordinador) => ok(await http.get(who, `/api/v1/tablero/ordenes/${orderId}`));
const hoyMas = async dias => (await uno('SELECT ((clock_timestamp() AT TIME ZONE $1)::date+$2::int)::text AS d', [config.laboratoryTimezone, dias])).d;
const unidad = async id => uno('SELECT id,code,status,node_ordinal,revision::text AS revision FROM production_units WHERE laboratory_id=$1 AND id=$2', [lab, id]);
const ctxRecepcion = async code => uno(`SELECT oc.id AS context_id,cp.customer_id FROM order_contexts oc JOIN customer_profiles cp ON cp.laboratory_id=oc.laboratory_id
  WHERE oc.laboratory_id=$1 AND oc.user_id=$2 AND oc.kind='lab_staff' AND oc.capture_duty='reception' AND oc.customer_id IS NULL AND cp.code=$3`, [lab, USERS.recepcion, code]);
const variante = async name => uno(`SELECT i.id,i.category,i.current_version::text AS version,v.unit,v.details_schema_version FROM catalog_items i
  JOIN catalog_item_versions v ON (v.laboratory_id,v.item_id,v.version)=(i.laboratory_id,i.id,i.current_version) WHERE i.laboratory_id=$1 AND v.display_name=$2`, [lab, name]);
// Alta real (contrato 2) con la cabecera que pida la prueba; devuelve la respuesta tal cual.
async function alta(who, ctx, dentistId, {header = {}, variant = 'Corona de zirconio · EJEMPLO', trabajos = 1} = {}) {
  const it = await variante(variant);
  const works = Array.from({length: trabajos}, () => ({client_work_key: randomUUID(), category: it.category, catalog_item_id: it.id, catalog_item_version: it.version,
    quantity: '1', unit: it.unit, details_schema_version: it.details_schema_version, details: {}}));
  return http.post(who, '/api/v1/orders', {contract_version: '2', customer_id: ctx.customer_id, context_id: ctx.context_id,
    header: {patient_reference: paciente('Paciente estados'), requesting_dentist_id: dentistId, ...header}, works}, {extraHeaders: {'x-order-context': ctx.context_id}});
}
const dentistaDe = async customerId => (await uno('SELECT dentist_id FROM customer_dentists WHERE laboratory_id=$1 AND customer_id=$2 AND active ORDER BY dentist_id LIMIT 1',
  [lab, customerId])).dentist_id;
async function aprobar(orderId, {incorporar = true} = {}) {
  const d = await detalle(orderId);
  const q = ok(await http.get(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/cotizacion`));
  return ok(await http.post(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/aprobacion`, {expected_revision: d.revision, priority: 'normal',
    committed_due_date: q.suggested_committed_due_date, incorporar}));
}
// La unidad avanza hasta Calidad y Calidad la libera: queda lista en Entrega.
async function llevarALista(unitId) {
  let revision = (await unidad(unitId)).revision, r;
  for (let i = 0; i < 20; i++) {
    r = await http.post(S.tecnico, `/api/v1/produccion/unidades/${unitId}/avance`, {expected_revision: revision});
    if (r.status === 409 && r.body.code === 'CALIDAD_PENDIENTE') break;
    ok(r);
    revision = r.body.revision;
    if (r.body.station === 'calidad') break;
  }
  const checklist = ok(await http.get(S.calidad, '/api/v1/calidad/checklists')).items[0];
  r = ok(await http.post(S.calidad, `/api/v1/calidad/unidades/${unitId}/inspeccion`, {expected_revision: revision, checklist_id: checklist.id,
    checklist_version: checklist.current_version, results: checklist.items.map(x => ({item_id: x.id, ...(x.type === 'check' ? {checked: true} : {value: 'ok'})})),
    outcome: 'aprobada', materials_justification: 'Prueba de estados (sin materiales)'}));
  assert.equal(r.status, 'lista');
}
// Orden capturada por Recepción, aprobada e incorporada, con `listas` de sus unidades listas y las demás en flujo.
async function ordenEnProduccion({trabajos = 1, listas = 0, customerCode = 'CLN-003', variant = 'Rebase de prótesis · EJEMPLO', procesar = false} = {}) {
  const ctx = await ctxRecepcion(customerCode);
  const r = ok(await alta(S.recepcion, ctx, await dentistaDe(ctx.customer_id), {variant, trabajos}), 201);
  await aprobar(r.order_id);
  // Decisión 35 (David, 2026-10-21; CA-178): la demanda nace al aprobar; Inventarios la procesa (y reserva) después.
  if (procesar) await procesarEventos(runtime, r.order_id);
  const units = (await owner.query('SELECT id,code FROM production_units WHERE laboratory_id=$1 AND order_id=$2 ORDER BY unit_number', [lab, r.order_id])).rows;
  for (const u of units.slice(0, listas)) await llevarALista(u.id);
  return {orderId: r.order_id, units};
}
const envio = async id => ok(await http.get(S.logistica, `${L}/envios/${id}`));
// Envío con la unidad y su bulto con la receta completa (listo para sellar).
async function enBultoAbierto(unitId) {
  const cr = ok(await http.post(S.logistica, `${L}/envios`, {unit_ids: [unitId]}), 201);
  let pkg = (await envio(cr.shipment_id)).packages[0];
  for (const item of pkg.checklist.filter(x => x.required)) {
    ok(await http.post(S.logistica, `${L}/bultos/${pkg.id}/receta`, {expected_revision: pkg.revision, item_id: item.id, hecho: true}));
    pkg = (await envio(cr.shipment_id)).packages[0];
  }
  return {shipmentId: cr.shipment_id, shipmentCode: cr.shipment_code, pkg};
}
async function sellar(e) {
  ok(await http.post(S.logistica, `${L}/bultos/${e.pkg.id}/sello`, {expected_revision: e.pkg.revision, seal_number: `Q34-${randomUUID().slice(0, 6)}`}));
  return (await envio(e.shipmentId)).packages[0];
}
const partidaActiva = async unitId => uno(`SELECT su.id,su.removed_at IS NOT NULL AS fuera,su.remove_reason FROM logistics_shipment_units su
  WHERE su.laboratory_id=$1 AND su.unit_id=$2 ORDER BY su.added_at DESC LIMIT 1`, [lab, unitId]);
const regresar = (who, unitId, revision, extra = {}) => http.post(who, `/api/v1/produccion/unidades/${unitId}/regreso`,
  {expected_revision: revision, to_node: 1, tipo: 'retorno-operativo', causa: 'Ajuste de oclusión (prueba)', ...extra});
const cancelar = async (orderId, reason = 'El dentista canceló el caso (prueba)', who = S.coordinador) =>
  http.post(who, `/api/v1/tablero/ordenes/${orderId}/cancelacion`, {expected_revision: (await detalle(orderId)).revision, reason});

// ── H-34 ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
test('H-34: la clínica y la captura leen el estado real de la orden, el mismo del tablero, en cada etapa', async () => {
  const A = await uno("SELECT user_id,id AS context_id,customer_id FROM order_contexts WHERE laboratory_id=$1 AND kind='independent_dentist' AND dentist_id=$2 AND active",
    [lab, DA]);
  S.dA = await sesion(A.user_id);
  const rec = await uno("SELECT id AS context_id,$3::uuid AS customer_id FROM order_contexts WHERE laboratory_id=$1 AND user_id=$2 AND kind='lab_staff' AND customer_id IS NULL AND capture_duty='reception'",
    [lab, USERS.recepcion, A.customer_id]);
  const portal = async (orderId, who = S.dA, ctx = A.context_id) => ok(await http.raw(who, {url: `/api/v1/orders/${orderId}`, headers: {'x-order-context': ctx}}));
  const lista = async (orderId, who = S.dA, ctx = A.context_id) => {
    let cursor = null, item;
    do {
      const b = ok(await http.raw(who, {url: `/api/v1/orders?limit=100${cursor ? `&cursor=${cursor}` : ''}`, headers: {'x-order-context': ctx}}));
      item = b.items.find(x => x.order_id === orderId); cursor = b.next_cursor;
    } while (!item && cursor);
    return item;
  };
  // Lo que ve la clínica es el estado del tablero con su nombre externo (ESTADO_EXTERNO), en el detalle y en la lista, y lo mismo
  // para Recepción en su contexto de captura.
  const comparar = async (orderId, esperado, tablero) => {
    const d = await detalle(orderId);
    assert.equal(d.estado_general, tablero);
    assert.equal(ESTADO_EXTERNO[d.estado_general], esperado);
    assert.equal((await portal(orderId)).aggregate_state, esperado, `detalle de la clínica (${tablero})`);
    assert.equal((await lista(orderId)).aggregate_state, esperado, `lista de la clínica (${tablero})`);
    assert.equal((await portal(orderId, S.recepcion, rec.context_id)).aggregate_state, esperado, `captura de Recepción (${tablero})`);
  };
  const o = ok(await alta(S.dA, A, DA), 201);
  await comparar(o.order_id, 'en_revision', 'en-revision');
  // La lista de la clínica trae el folio y el nombre del dentista para mostrarlos sin identificadores internos (David, 2026-10-19).
  const fila = await lista(o.order_id), real = await uno('SELECT oa.folio,d.display_name FROM order_admin oa JOIN dentists d ON (d.laboratory_id,d.id)=($1,$3) WHERE oa.laboratory_id=$1 AND oa.order_id=$2', [lab, o.order_id, DA]);
  assert.ok(real.folio);
  assert.equal(fila.folio, real.folio);
  assert.equal(fila.dentist_name, real.display_name);
  await aprobar(o.order_id);
  await comparar(o.order_id, 'en_produccion', 'en-proceso');
  const unitId = (await uno('SELECT id FROM production_units WHERE laboratory_id=$1 AND order_id=$2', [lab, o.order_id])).id;
  await llevarALista(unitId);
  await comparar(o.order_id, 'terminada', 'terminada');
  ok(await http.post(S.logistica, `/api/v1/tablero/ordenes/${o.order_id}/entrega`, {received_by: 'Recepción del consultorio (prueba)'}));
  await comparar(o.order_id, 'entregada', 'entregada');
  // Aprobada sin incorporar: para la clínica es «Aceptada» (AUD-106, R-188), ya no «en revisión»; lo demás de AUD-106 (la devuelta)
  // lo prueba ordenes-seguimiento-etapa5.test.js.
  const b = ok(await alta(S.dA, A, DA), 201);
  await aprobar(b.order_id, {incorporar: false});
  await comparar(b.order_id, 'aceptada', 'aprobada');
  ok(await cancelar(b.order_id));
  await comparar(b.order_id, 'cancelada', 'cancelada');
});

// ── H-35 · AUD-04 ────────────────────────────────────────────────────────────────────────────────────────────────────────
test('AUD-04: regresar una unidad (lista o en flujo, CX-04) exige produccion.supervisar; la orden que llegó a Terminada ya no se cancela aunque vuelva a producción', async () => {
  const o = await ordenEnProduccion({listas: 1});
  const u = o.units[0];
  let d = await detalle(o.orderId);
  assert.deepEqual([d.estado_general, d.puede.cancelar], ['terminada', false]);
  assert.ok(d.terminated_at, 'la base marcó que la orden llegó a terminada');
  const marca = await uno('SELECT unit_id FROM order_terminations WHERE laboratory_id=$1 AND order_id=$2', [lab, o.orderId]);
  assert.equal(marca.unit_id, u.id);
  // Sin supervisión (técnico): 403 y la unidad no se mueve.
  const antes = await unidad(u.id);
  let r = await regresar(S.tecnico, u.id, antes.revision);
  assert.deepEqual([r.status, r.body.code], [403, 'NO_AUTORIZADO'], JSON.stringify(r.body));
  assert.deepEqual(await unidad(u.id), antes);
  // Tampoco con el retrabajo de Calidad sin supervisión y sin no conformidad (el retrabajo regresa la unidad). Con su no conformidad
  // Calidad sí la rehace sin supervisión (AUD-103, ordenes-seguimiento-etapa5.test.js).
  r = await http.post(S.calidad, '/api/v1/calidad/retrabajos', {unit_id: u.id, expected_revision: antes.revision, origin: 'inspeccion', reason: 'Rehacer (prueba)', to_node: 1});
  assert.deepEqual([r.status, r.body.code], [403, 'NO_AUTORIZADO'], JSON.stringify(r.body));
  // CX-04: lo mismo con la unidad en flujo (no lista): sin no conformidad, Calidad tampoco la rehace sin supervisar.
  const viva = await ordenEnProduccion({trabajos: 2, listas: 1});
  const vivaU = await unidad(viva.units[1].id);
  r = await http.post(S.calidad, '/api/v1/calidad/retrabajos', {unit_id: vivaU.id, expected_revision: vivaU.revision, origin: 'inspeccion', reason: 'Rehacer (prueba)', to_node: 1});
  assert.deepEqual([r.status, r.body.code], [403, 'NO_AUTORIZADO'], JSON.stringify(r.body));
  assert.deepEqual(await unidad(vivaU.id), vivaU);
  // Sin motivo: 400.
  r = await regresar(S.coordinador, u.id, antes.revision, {causa: ''});
  assert.equal(r.status, 400);
  assert.deepEqual(await unidad(u.id), antes);
  // Con supervisión (Coordinación) y motivo: vuelve a producción; la orden ya no se ve terminada pero no se cancela.
  ok(await regresar(S.coordinador, u.id, antes.revision));
  d = await detalle(o.orderId);
  assert.deepEqual([d.estado_general, d.puede.cancelar], ['en-proceso', false]);
  assert.ok(d.terminated_at);
  r = await cancelar(o.orderId);
  assert.deepEqual([r.status, r.body.code], [409, 'ORDEN_TERMINADA'], JSON.stringify(r.body));
  assert.equal((await unidad(u.id)).status, 'en_flujo');
  assert.equal((await detalle(o.orderId)).cancelled_at, null);
  // Rehacerla es un retrabajo de Calidad: con el permiso de supervisión (Administración) se crea sobre la unidad lista de otra orden.
  const otra = await ordenEnProduccion({listas: 1});
  const rev = (await unidad(otra.units[0].id)).revision;
  r = await http.post(S.admin, '/api/v1/calidad/retrabajos', {unit_id: otra.units[0].id, expected_revision: rev, origin: 'inspeccion', reason: 'Rehacer (prueba)', to_node: 1});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal((await cancelar(otra.orderId)).body.code, 'ORDEN_TERMINADA');
});

test('CX-04: una unidad en flujo también exige produccion.supervisar para regresarla (técnico 403, Coordinación y Administración 200), y una orden que nunca llegó a Terminada se cancela', async () => {
  // David, 2026-11-30: «retorno solo con supervisor» abarca todo regreso de unidad, en cualquier estado; antes solo lo pedía la unidad lista.
  const o = await ordenEnProduccion({trabajos: 2, listas: 1});
  const enFlujo = o.units[1];
  let u = await unidad(enFlujo.id);
  ok(await http.post(S.tecnico, `/api/v1/produccion/unidades/${enFlujo.id}/avance`, {expected_revision: u.revision}));
  u = await unidad(enFlujo.id);
  const sin = await regresar(S.tecnico, enFlujo.id, u.revision);
  assert.deepEqual([sin.status, sin.body.code], [403, 'NO_AUTORIZADO'], JSON.stringify(sin.body));
  assert.match(sin.body.message, /produccion\.supervisar/);
  assert.deepEqual(await unidad(enFlujo.id), u, 'el 403 no mueve la unidad');
  ok(await regresar(S.coordinador, enFlujo.id, u.revision));
  // Administración (todos los permisos) también regresa: se avanza otra vez y se regresa con ella.
  u = await unidad(enFlujo.id);
  ok(await http.post(S.tecnico, `/api/v1/produccion/unidades/${enFlujo.id}/avance`, {expected_revision: u.revision}));
  u = await unidad(enFlujo.id);
  ok(await regresar(S.admin, enFlujo.id, u.revision));
  const d = await detalle(o.orderId);
  assert.deepEqual([d.estado_general, d.terminated_at, d.puede.cancelar], ['en-proceso', null, true]);
  ok(await cancelar(o.orderId));
});

test('AUD-04: la base rechaza cancelar una orden que llegó a Terminada aunque el comando no lo revisara', async () => {
  // Se reproduce lo que haría una cancelación sin la comprobación del comando: las unidades canceladas con la orden en la misma
  // transacción (guard_order_admin, 052) y después la orden. Con la marca de la 072 la base lo rechaza; sin ella, lo admite.
  const intentar = async orderId => {
    // Cualquier operación de Coordinación sirve de referencia (la llave foránea de la cancelación); todo se deshace al final.
    const op = await uno('SELECT operation_id FROM operations WHERE laboratory_id=$1 AND actor_id=$2 LIMIT 1', [lab, USERS.coordinador]);
    const x = await owner.connect();
    try {
      await x.query('BEGIN');
      await x.query(`UPDATE production_units SET status='cancelada',cancelled_at=clock_timestamp(),cancelled_by=$3,cancel_reason='Prueba de la guarda',cancel_operation_id=$4,
        revision=revision+1 WHERE laboratory_id=$1 AND order_id=$2 AND status IN ('en_flujo','lista')`, [lab, orderId, USERS.coordinador, op.operation_id]);
      await x.query(`UPDATE order_admin SET cancelled_at=clock_timestamp(),cancelled_by=$3,cancel_reason='Prueba de la guarda',cancel_operation_id=$4,revision=revision+1
        WHERE laboratory_id=$1 AND order_id=$2`, [lab, orderId, USERS.coordinador, op.operation_id]);
      return null;
    } catch (e) {
      return e.message;
    } finally {await x.query('ROLLBACK'); x.release();}
  };
  const terminada = await ordenEnProduccion({listas: 1});
  assert.match(await intentar(terminada.orderId) ?? '', /ORDEN_TERMINADA/);
  const enProceso = await ordenEnProduccion({listas: 0});
  assert.equal(await intentar(enProceso.orderId), null, 'sin la marca, la misma escritura pasa (se deshace al terminar)');
  assert.equal((await detalle(terminada.orderId)).cancelled_at, null);
});

// ── H-36 · AUD-05 ────────────────────────────────────────────────────────────────────────────────────────────────────────
test('AUD-05: no se regresa una unidad en un bulto sellado ni en un envío en ruta; en un bulto abierto, sí', async () => {
  // Bulto sellado: 409 BULTO_SELLADO desde Producción y desde el retrabajo de Calidad, y nada cambia. Logística reabre el bulto y
  // entonces sí se regresa.
  const a = await ordenEnProduccion({trabajos: 2, listas: 1});
  const e = await enBultoAbierto(a.units[0].id);
  const pkg = await sellar(e);
  const antes = await unidad(a.units[0].id);
  let r = await regresar(S.coordinador, a.units[0].id, antes.revision);
  assert.deepEqual([r.status, r.body.code], [409, 'BULTO_SELLADO'], JSON.stringify(r.body));
  assert.match(r.body.message, new RegExp(`${antes.code} está en el bulto sellado ${pkg.code}`));
  r = await http.post(S.admin, '/api/v1/calidad/retrabajos', {unit_id: antes.id, expected_revision: antes.revision, origin: 'inspeccion', reason: 'Rehacer (prueba)', to_node: 1});
  assert.deepEqual([r.status, r.body.code], [409, 'BULTO_SELLADO'], JSON.stringify(r.body));
  assert.deepEqual(await unidad(antes.id), antes);
  assert.equal((await partidaActiva(antes.id)).fuera, false);
  ok(await http.post(S.logistica, `${L}/bultos/${pkg.id}/reapertura`, {expected_revision: pkg.revision, motivo: 'Producción la rehace (prueba)'}));
  ok(await regresar(S.coordinador, antes.id, antes.revision));
  assert.equal((await unidad(antes.id)).status, 'en_flujo');

  // Envío en ruta: 409 UNIDAD_EN_RUTA.
  const b = await ordenEnProduccion({trabajos: 2, listas: 1});
  const eb = await enBultoAbierto(b.units[0].id);
  const pb = await sellar(eb);
  const hoy = await hoyMas(0);
  ok(await http.post(S.logistica, `${L}/envios/${eb.shipmentId}/datos`, {expected_revision: (await envio(eb.shipmentId)).revision, window_date: hoy,
    window_start: '16:00', window_end: '18:00'}));
  const celda = ok(await http.get(S.logistica, `${L}/almacen`)).celdas.find(c => !c.blocked && c.packages.length < c.capacity);
  ok(await http.post(S.logistica, `${L}/bultos/${pb.id}/ubicacion`, {expected_revision: pb.revision, cell_id: celda.id}));
  const courier = (await uno("SELECT id FROM staff_members WHERE laboratory_id=$1 AND employee_code='MEN-02'", [lab])).id;
  const ru = ok(await http.post(S.logistica, `${L}/rutas`, {route_date: hoy, courier_staff_id: courier, zone_code: 'sur'}), 201);
  ok(await http.post(S.logistica, `${L}/envios/${eb.shipmentId}/ruta`, {expected_revision: (await envio(eb.shipmentId)).revision, route_id: ru.route_id}));
  const ruta = ok(await http.get(S.logistica, `${L}/rutas`)).rutas.find(x => x.id === ru.route_id);
  ok(await http.post(S.logistica, `${L}/rutas/${ru.route_id}/publicacion`, {expected_revision: ruta.revision}));
  ok(await http.post(S.logistica, `${L}/envios/${eb.shipmentId}/carga`, {expected_revision: (await envio(eb.shipmentId)).revision}));
  assert.equal((await envio(eb.shipmentId)).status, 'en_ruta');
  const ub = await unidad(b.units[0].id);
  r = await regresar(S.coordinador, ub.id, ub.revision);
  assert.deepEqual([r.status, r.body.code], [409, 'UNIDAD_EN_RUTA'], JSON.stringify(r.body));
  assert.match(r.body.message, new RegExp(`${ub.code} va en ${eb.shipmentCode}`));
  assert.deepEqual(await unidad(ub.id), ub);

  // Bulto abierto (aún no empacado): manda Producción. AUD-104 (David, 2026-10-08): la unidad sale del bulto y del envío con el motivo
  // del regreso (el detalle lo prueba ordenes-seguimiento-etapa5.test.js).
  const c = await ordenEnProduccion({trabajos: 2, listas: 1});
  await enBultoAbierto(c.units[0].id);
  ok(await regresar(S.coordinador, c.units[0].id, (await unidad(c.units[0].id)).revision));
  const pc = await partidaActiva(c.units[0].id);
  assert.deepEqual([pc.fuera, pc.remove_reason], [true, 'Ajuste de oclusión (prueba)']);
});

test('AUD-05 · carrera: un regreso que espera a que Logística selle el bulto decide con el bulto ya sellado (409, sin cambios)', async () => {
  const a = await ordenEnProduccion({trabajos: 2, listas: 1});
  const e = await enBultoAbierto(a.units[0].id);
  const antes = await unidad(a.units[0].id);
  const sella = await sesion('logistica'), regresa = await sesion('coordinador');
  const x = await owner.connect();
  let ps, pr;
  try {
    await x.query('BEGIN');
    await x.query('SELECT 1 FROM logistics_shipments WHERE laboratory_id=$1 AND id=$2 FOR UPDATE', [lab, e.shipmentId]);
    ps = http.post(sella, `${L}/bultos/${e.pkg.id}/sello`, {expected_revision: e.pkg.revision, seal_number: `Q34-${randomUUID().slice(0, 6)}`});
    const [s1] = await esperarBloqueadas(w => /FROM logistics_shipments/.test(w.query), {que: 'el sellado esperando el envío'});
    pr = regresar(regresa, antes.id, antes.revision);
    await esperarBloqueadas(w => w.pid !== s1.pid && /FROM logistics_shipments/.test(w.query), {que: 'el regreso esperando el envío antes que la unidad'});
  } finally {await x.query('COMMIT'); x.release();}
  const [rs, rr] = await Promise.all([ps, pr]);
  assert.equal(rs.status, 200, JSON.stringify(rs.body));
  assert.deepEqual([rr.status, rr.body.code], [409, 'BULTO_SELLADO'], JSON.stringify(rr.body));
  assert.deepEqual(await unidad(antes.id), antes);
});

// ── H-43 ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
test('H-43 · carrera: una cancelación que espera a que Logística selle el bulto lo ve sellado y se rechaza sin tocar nada', async () => {
  const a = await ordenEnProduccion({trabajos: 2, listas: 1});
  const e = await enBultoAbierto(a.units[0].id);
  const revision = (await detalle(a.orderId)).revision;
  const sella = await sesion('logistica'), cancela = await sesion('coordinador');
  const x = await owner.connect();
  let ps, pc;
  try {
    await x.query('BEGIN');
    await x.query('SELECT 1 FROM logistics_shipments WHERE laboratory_id=$1 AND id=$2 FOR UPDATE', [lab, e.shipmentId]);
    ps = http.post(sella, `${L}/bultos/${e.pkg.id}/sello`, {expected_revision: e.pkg.revision, seal_number: `Q34-${randomUUID().slice(0, 6)}`});
    const [s1] = await esperarBloqueadas(w => /FROM logistics_shipments/.test(w.query), {que: 'el sellado esperando el envío'});
    pc = http.post(cancela, `/api/v1/tablero/ordenes/${a.orderId}/cancelacion`, {expected_revision: revision, reason: 'Carrera con el sellado (prueba)'});
    await esperarBloqueadas(w => w.pid !== s1.pid && /FROM logistics_shipments/.test(w.query), {que: 'la cancelación esperando el envío'});
  } finally {await x.query('COMMIT'); x.release();}
  const [rs, rc] = await Promise.all([ps, pc]);
  assert.equal(rs.status, 200, JSON.stringify(rs.body));
  assert.deepEqual([rc.status, rc.body.code], [409, 'BULTO_SELLADO'], JSON.stringify(rc.body));
  assert.deepEqual([(await unidad(a.units[0].id)).status, (await unidad(a.units[1].id)).status], ['lista', 'en_flujo']);
  assert.equal((await partidaActiva(a.units[0].id)).fuera, false, 'la partida sigue en el bulto sellado');
  assert.equal((await detalle(a.orderId)).cancelled_at, null);
});

test('H-43 · carrera: una cancelación que espera a que Logística consolide la unidad retira la partida nueva del envío', async () => {
  const a = await ordenEnProduccion({trabajos: 2, listas: 1});
  const revision = (await detalle(a.orderId)).revision;
  const consolida = await sesion('logistica'), cancela = await sesion('coordinador');
  const x = await owner.connect();
  let pe, pc;
  try {
    await x.query('BEGIN');
    await x.query('SELECT 1 FROM production_units WHERE laboratory_id=$1 AND id=$2 FOR UPDATE', [lab, a.units[0].id]);
    pe = http.post(consolida, `${L}/envios`, {unit_ids: [a.units[0].id]});
    const [e1] = await esperarBloqueadas(w => /FROM production_units/.test(w.query), {que: 'la consolidación esperando la unidad'});
    pc = http.post(cancela, `/api/v1/tablero/ordenes/${a.orderId}/cancelacion`, {expected_revision: revision, reason: 'Carrera con la consolidación (prueba)'});
    await esperarBloqueadas(w => w.pid !== e1.pid && /FROM production_units/.test(w.query), {que: 'la cancelación esperando las unidades'});
  } finally {await x.query('COMMIT'); x.release();}
  const [re, rc] = await Promise.all([pe, pc]);
  assert.equal(re.status, 201, JSON.stringify(re.body));
  assert.equal(rc.status, 200, JSON.stringify(rc.body));
  assert.deepEqual(rc.body.shipments, [{unit: a.units[0].code, shipment: re.body.shipment_code}], 'la partida recién creada sale del envío');
  const p = await partidaActiva(a.units[0].id);
  assert.equal(p.fuera, true);
  assert.equal(p.remove_reason, 'Carrera con la consolidación (prueba)');
  assert.equal((await unidad(a.units[0].id)).status, 'cancelada');
});

// ── H-55 ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
test('H-55 (R-185): en una orden entregada o cancelada no se crean, editan ni cambian notas, ni se suben o retiran archivos', async () => {
  const nota = {body: 'Revisar color con la clínica (prueba)', category: 'operativa', type: 'aviso', priority: 'normal'};
  const subir = (orderId, who = S.coordinador) => http.raw(who, {method: 'POST',
    url: `/api/v1/archivos?entidad=orden&id=${orderId}&nombre=foto-${randomUUID().slice(0, 6)}.png&visibilidad=interna`, payload: PNG,
    headers: {'content-type': 'application/octet-stream', 'idempotency-key': randomUUID()}});
  // Mientras está abierta: nota, edición, archivo y retiro funcionan (y dejan lo que se usará después de cerrarla).
  const preparar = async orderId => {
    const n = ok(await http.post(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/notas`, nota), 201);
    const n2 = ok(await http.post(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/notas/${n.note_id}`, {...nota, body: 'Editada (prueba)', expected_revision: n.revision}));
    const f1 = ok(await subir(orderId), 201);
    const f2 = ok(await subir(orderId), 201);
    ok(await http.post(S.coordinador, `/api/v1/archivos/${f1.attachment_id}/retiro`, {reason: 'Duplicado (prueba)'}));
    return {noteId: n.note_id, noteRevision: n2.revision, fileId: f2.attachment_id};
  };
  const comprobarCerrada = async (orderId, prep, como) => {
    const huella = async () => uno(`SELECT (SELECT json_agg(json_build_object('r',revision,'s',status,'b',body) ORDER BY id) FROM order_notes WHERE laboratory_id=$1 AND order_id=$2) AS notas,
      (SELECT json_agg(json_build_object('id',id,'w',withdrawn_at) ORDER BY id) FROM attachments WHERE laboratory_id=$1 AND entity='orden' AND entity_id=$2) AS archivos`, [lab, orderId]);
    const antes = await huella();
    const rechazo = r => assert.deepEqual([r.status, r.body.code], [409, 'ORDEN_CERRADA'], `${como}: ${JSON.stringify(r.body)}`);
    rechazo(await http.post(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/notas`, nota));
    rechazo(await http.post(S.tecnico, `/api/v1/tablero/ordenes/${orderId}/notas`, nota));
    rechazo(await http.post(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/notas/${prep.noteId}`, {...nota, expected_revision: prep.noteRevision}));
    rechazo(await http.post(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/notas/${prep.noteId}/estado`, {expected_revision: prep.noteRevision, status: 'resuelta'}));
    rechazo(await subir(orderId));
    rechazo(await http.post(S.coordinador, `/api/v1/archivos/${prep.fileId}/retiro`, {reason: 'Ya no aplica (prueba)'}));
    assert.deepEqual(await huella(), antes, `${como}: nada cambia`);
    // Leer sigue: notas y archivos.
    ok(await http.get(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/notas`));
    ok(await http.get(S.coordinador, `/api/v1/archivos?entidad=orden&id=${orderId}`));
  };
  // Entregada.
  const a = await ordenEnProduccion({listas: 1});
  const pa = await preparar(a.orderId);
  ok(await http.post(S.logistica, `/api/v1/tablero/ordenes/${a.orderId}/entrega`, {received_by: 'Recepción de la clínica (prueba)'}));
  await comprobarCerrada(a.orderId, pa, 'entregada');
  // Cancelada (en revisión, sin producción).
  const ctx = await ctxRecepcion('CLN-003');
  const b = ok(await alta(S.recepcion, ctx, await dentistaDe(ctx.customer_id), {variant: 'Rebase de prótesis · EJEMPLO'}), 201);
  const pb = await preparar(b.order_id);
  ok(await cancelar(b.order_id));
  await comprobarCerrada(b.order_id, pb, 'cancelada');
});

// ── H-92 ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
test('H-92: fecha deseada no anterior a hoy, recepción no posterior a hoy (alta y cambio de cabecera); el dentista no fija la recepción', async () => {
  const ctx = await ctxRecepcion('CLN-001');
  const dentista = await dentistaDe(ctx.customer_id);
  const ayer = await hoyMas(-1), hoy = await hoyMas(0), manana = await hoyMas(1);
  const enLaZona = async (dia, hora) => (await uno(`SELECT to_char((($1::date+$2::time) AT TIME ZONE $3) AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"') AS t`,
    [dia, hora, config.laboratoryTimezone])).t;
  const ordenes = async () => (await uno('SELECT count(*)::int AS n FROM orders WHERE laboratory_id=$1', [lab])).n;
  const n0 = await ordenes();
  let r = await alta(S.recepcion, ctx, dentista, {header: {requested_due_date: ayer}});
  assert.deepEqual([r.status, r.body.code], [422, 'FECHA_DESEADA_PASADA'], JSON.stringify(r.body));
  r = await alta(S.recepcion, ctx, dentista, {header: {received_at: await enLaZona(manana, '09:00')}});
  assert.deepEqual([r.status, r.body.code], [422, 'FECHA_FUTURA'], JSON.stringify(r.body));
  assert.equal(await ordenes(), n0, 'los rechazos no crean órdenes');
  const o = ok(await alta(S.recepcion, ctx, dentista, {header: {requested_due_date: hoy, received_at: await enLaZona(hoy, '00:05')}}), 201);
  // Un dentista no manda la fecha de recepción (la registra el laboratorio; R-123); sin ella, su alta pasa.
  const A = await uno("SELECT user_id,id AS context_id,customer_id FROM order_contexts WHERE laboratory_id=$1 AND kind='independent_dentist' AND dentist_id=$2 AND active",
    [lab, DA]);
  const dA = await sesion(A.user_id);
  r = await alta(dA, A, DA, {header: {received_at: await enLaZona(hoy, '00:05')}});
  assert.deepEqual([r.status, r.body.code], [422, 'CAMPO_NO_PERMITIDO'], JSON.stringify(r.body));
  ok(await alta(dA, A, DA, {header: {requested_due_date: manana}}), 201);

  // Cambio de cabecera (Coordinación): mismas reglas sobre la fecha que cambia; retirarla siempre se admite.
  const cabecera = async (cambios) => {
    const d = await detalle(o.order_id);
    return http.post(S.coordinador, `/api/v1/tablero/ordenes/${o.order_id}/cabecera`, {expected_revision: d.revision, reason: 'Ajuste de fechas (prueba)',
      coverage: d.works.map(w => ({work_id: w.work_id, affected: false, justification: 'Solo la fecha (prueba)'})), ...cambios});
  };
  r = await cabecera({requested_due_date: ayer});
  assert.deepEqual([r.status, r.body.code], [422, 'FECHA_DESEADA_PASADA'], JSON.stringify(r.body));
  r = await cabecera({received_at: await enLaZona(manana, '00:01')});
  assert.deepEqual([r.status, r.body.code], [422, 'FECHA_FUTURA'], JSON.stringify(r.body));
  assert.equal((await detalle(o.order_id)).requested_due_date, hoy, 'nada cambió');
  ok(await cabecera({requested_due_date: manana, received_at: await enLaZona(ayer, '17:30')}));
  let d = await detalle(o.order_id);
  assert.equal(d.requested_due_date, manana);
  ok(await cabecera({requested_due_date: null, received_at: null}));
  d = await detalle(o.order_id);
  assert.deepEqual([d.requested_due_date, d.received_at], [null, null]);
});

// ── H-93 ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
test('H-93 (R-59): corregir un trabajo que conserva su variante y su versión no lo revalida contra el catálogo vigente', async () => {
  const NOMBRE = 'Prótesis parcial flexible · EJEMPLO';
  const it = await variante(NOMBRE);
  const original = it.version;
  const ctx = await ctxRecepcion('CLN-002');
  const o = ok(await alta(S.recepcion, ctx, await dentistaDe(ctx.customer_id), {variant: NOMBRE}), 201);
  const devolver = async () => {
    const d = await detalle(o.order_id);
    ok(await http.post(S.coordinador, `/api/v1/tablero/ordenes/${o.order_id}/revision`, {expected_revision: d.revision, observations: 'Describir el diseño (prueba)'}));
    return detalle(o.order_id);
  };
  const workId = (await uno('SELECT id FROM works WHERE laboratory_id=$1 AND order_id=$2', [lab, o.order_id])).id;
  const corregir = async (d, trabajo, extra = {}) => http.raw(S.recepcion, {method: 'PATCH', url: `/api/v1/orders/${o.order_id}`,
    payload: {contract_version: '2', customer_id: ctx.customer_id, context_id: ctx.context_id, expected_revision: d.revision, reason: 'Corrección (prueba)',
      works: [{work_id: workId, category: it.category, catalog_item_id: it.id, catalog_item_version: original, quantity: '1', unit: it.unit,
        details_schema_version: it.details_schema_version, ...trabajo}], ...extra},
    headers: {'idempotency-key': randomUUID(), 'x-order-context': ctx.context_id}});
  // El catálogo cambia después de la captura: versión nueva vigente y, después, la variante desactivada (versión nueva sin `enabled`).
  const nueva = async enabled => {
    const v = (await uno('SELECT max(version)+1 AS v FROM catalog_item_versions WHERE laboratory_id=$1 AND item_id=$2', [lab, it.id])).v;
    await owner.query(`INSERT INTO catalog_item_versions(laboratory_id,item_id,version,display_name,unit,details_schema_version,synthetic,enabled)
      SELECT laboratory_id,item_id,$3,display_name,unit,details_schema_version,true,$4 FROM catalog_item_versions WHERE laboratory_id=$1 AND item_id=$2 AND version=$5`,
    [lab, it.id, v, enabled, original]);
    await owner.query('UPDATE catalog_items SET current_version=$3 WHERE laboratory_id=$1 AND id=$2', [lab, it.id, v]);
    return String(v);
  };
  try {
    await nueva(true);
    let d = await devolver();
    // Solo la descripción, con la versión con que se capturó: se acepta (antes, 409 CATALOGO_CAMBIO).
    let r = await corregir(d, {description: 'Diseño con retenedores estéticos (prueba)'});
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const v = await uno(`SELECT v.catalog_item_version::text AS version,v.description FROM works w JOIN work_versions v ON (v.laboratory_id,v.work_id,v.work_revision)=(w.laboratory_id,w.id,w.work_revision)
      WHERE w.laboratory_id=$1 AND w.id=$2`, [lab, workId]);
    assert.deepEqual(v, {version: original, description: 'Diseño con retenedores estéticos (prueba)'}, 'conserva la versión con que se capturó');
    // Variante desactivada: corregir la descripción del trabajo existente sigue (antes, 422).
    const desactivada = await nueva(false);
    d = await devolver();
    r = await corregir(d, {description: 'Diseño revisado (prueba)'});
    assert.equal(r.status, 200, JSON.stringify(r.body));
    // Negativos: lo que no se conserva sí pasa por el catálogo vigente o por la versión guardada.
    d = await devolver();
    r = await corregir(d, {description: 'Otra unidad (prueba)', unit: 'otra-unidad'});
    assert.deepEqual([r.status, r.body.code], [422, 'DATOS_INVALIDOS'], 'unidad distinta de la versión guardada');
    r = await corregir(d, {description: 'Otra versión (prueba)', catalog_item_version: desactivada});
    assert.deepEqual([r.status, r.body.code], [422, 'DATOS_INVALIDOS'], 'pasar a la versión vigente desactivada');
    const rebase = await variante('Rebase de prótesis · EJEMPLO');
    r = await corregir(d, {catalog_item_id: rebase.id, catalog_item_version: String(Number(rebase.version) + 1), category: rebase.category, unit: rebase.unit,
      details_schema_version: rebase.details_schema_version});
    assert.deepEqual([r.status, r.body.code], [409, 'CATALOGO_CAMBIO'], 'otra variante con una versión que no es la vigente');
    r = await corregir(d, {description: 'Agrega otro (prueba)'}, {added_works: [{client_work_key: randomUUID(), category: it.category, catalog_item_id: it.id,
      catalog_item_version: desactivada, quantity: '1', unit: it.unit, details_schema_version: it.details_schema_version, details: {}}]});
    assert.deepEqual([r.status, r.body.code], [422, 'DATOS_INVALIDOS'], 'un trabajo agregado con la variante desactivada');
  } finally {
    await owner.query('UPDATE catalog_items SET current_version=$3 WHERE laboratory_id=$1 AND id=$2', [lab, it.id, original]);
  }
});

// ── H-105 ────────────────────────────────────────────────────────────────────────────────────────────────────────────
test('R-220: el motivo de cancelación admite 500 emoji y se guarda completo en cada registro; 501 se rechaza', async () => {
  const a = await ordenEnProduccion({trabajos: 2, listas: 1, customerCode: 'CLN-001', variant: 'Corona de zirconio · EJEMPLO', procesar: true});
  assert.ok((await uno("SELECT count(*)::int AS n FROM stock_reservations WHERE laboratory_id=$1 AND order_id=$2 AND status IN ('reservada','faltante')", [lab, a.orderId])).n > 0,
    'la orden tiene reservas pendientes');
  const e = await enBultoAbierto(a.units[0].id);
  // Retrabajo abierto de la unidad en flujo (su motivo de cancelación también lleva el motivo).
  const enFlujo = await unidad(a.units[1].id);
  ok(await http.post(S.tecnico, `/api/v1/produccion/unidades/${enFlujo.id}/avance`, {expected_revision: enFlujo.revision}));
  ok(await http.post(S.admin, '/api/v1/calidad/retrabajos', {unit_id: enFlujo.id, expected_revision: (await unidad(enFlujo.id)).revision, origin: 'inspeccion',
    reason: 'Rehacer (prueba)', to_node: 1}), 201);
  const motivo = '😀'.repeat(500);
  assert.equal([...motivo].length, 500);
  let r = await cancelar(a.orderId, `${motivo}😀`);
  assert.equal(r.status, 400, '501 puntos de código');
  assert.equal((await detalle(a.orderId)).cancelled_at, null);
  r = ok(await cancelar(a.orderId, motivo));
  const fila = await uno('SELECT cancel_reason FROM order_admin WHERE laboratory_id=$1 AND order_id=$2', [lab, a.orderId]);
  assert.equal(fila.cancel_reason, motivo);
  const unidades = (await owner.query('SELECT cancel_reason FROM production_units WHERE laboratory_id=$1 AND order_id=$2', [lab, a.orderId])).rows;
  assert.ok(unidades.length === 2 && unidades.every(u => u.cancel_reason === motivo));
  const causas = (await owner.query(`SELECT e.cause FROM production_unit_events e JOIN production_units pu ON (pu.laboratory_id,pu.id)=(e.laboratory_id,e.unit_id)
    WHERE pu.laboratory_id=$1 AND pu.order_id=$2 AND e.type='cancelada'`, [lab, a.orderId])).rows;
  assert.ok(causas.length === 2 && causas.every(x => x.cause === motivo), 'la causa del evento de cada unidad, completa');
  assert.equal((await partidaActiva(a.units[0].id)).remove_reason, motivo);
  const custodia = await uno("SELECT detail FROM logistics_custody_events WHERE laboratory_id=$1 AND package_id=$2 AND type='unidad_retirada'", [lab, e.pkg.id]);
  assert.equal(custodia.detail, motivo);
  const rw = await uno("SELECT cancel_reason FROM reworks WHERE laboratory_id=$1 AND unit_id=$2 AND status='cancelado'", [lab, enFlujo.id]);
  assert.equal(rw.cancel_reason, motivo);
  const acciones = (await owner.query(`SELECT a.reason FROM inventory_reservation_actions a JOIN stock_reservations s ON (s.laboratory_id,s.id)=(a.laboratory_id,a.reservation_id)
    WHERE s.laboratory_id=$1 AND s.order_id=$2 AND a.action='cancelada'`, [lab, a.orderId])).rows;
  assert.ok(acciones.length > 0 && acciones.every(x => x.reason === motivo), 'la acción de cada reserva conserva el motivo completo');
});
