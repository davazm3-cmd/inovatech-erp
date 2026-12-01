import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner, sesion, nuevaApp, cliente, capturarOrden, config, emitirDemandaLegada} from './helpers.js';
import {createDispatcher} from '../src/dispatcher.js';
import {poolRuntime} from '../src/conexiones.js';

// Bloque B (docs/ERP-PENDIENTES.md, IMP-01): corregir y reenviar una orden devuelta, PATCH /api/v1/orders/:id (`corregirOrden`,
// SPEC-03), sobre PostgreSQL real. Autoridad de captura por contexto (ACC-01). Cada corrección de trabajo crea una versión
// nueva sin tocar la anterior. Si cambian producto o cantidad, la demanda de material se reemplaza. La orden vuelve a revisión.
let app, http, runtime;
const S = {};
const lab = config.labId;
const sufijo = randomUUID().slice(0, 6).toUpperCase();
before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  runtime = poolRuntime(config);
  for (const u of ['recepcion', 'coordinador', 'tecnico', 'almacen', 'admin']) S[u] = await sesion(u);
});
after(async () => {await app.close(); await runtime.end(); await owner.end();});

const ctxDe = async code => (await owner.query(`SELECT oc.id AS context_id,cp.customer_id FROM order_contexts oc
  JOIN customer_profiles cp ON cp.laboratory_id=oc.laboratory_id
  WHERE oc.laboratory_id=$1 AND oc.user_id=$2 AND oc.kind='lab_staff' AND oc.capture_duty='reception' AND oc.customer_id IS NULL AND cp.code=$3`, [lab, S.recepcion.user, code])).rows[0];
const item = async name => (await owner.query(`SELECT i.id,i.category,i.current_version::text AS version,v.unit,v.details_schema_version FROM catalog_items i
  JOIN catalog_item_versions v ON (v.laboratory_id,v.item_id,v.version)=(i.laboratory_id,i.id,i.current_version) WHERE i.laboratory_id=$1 AND v.display_name=$2`,
[lab, name])).rows[0];
const trabajoDe = async orderId => (await owner.query(`SELECT w.id,w.work_revision::text AS work_revision,v.catalog_item_id,v.quantity::text AS quantity,
  v.description,v.instructions,v.details FROM works w JOIN work_versions v ON (v.laboratory_id,v.work_id,v.work_revision)=(w.laboratory_id,w.id,w.work_revision)
  WHERE w.laboratory_id=$1 AND w.order_id=$2 ORDER BY w.position LIMIT 1`, [lab, orderId])).rows[0];
const detalle = async id => (await http.get(S.coordinador, `/api/v1/tablero/ordenes/${id}`)).body;
const operaciones = async key => (await owner.query('SELECT count(*)::int AS n FROM operations WHERE laboratory_id=$1 AND operation_id=$2', [lab, key])).rows[0].n;
// Todo lo que la corrección escribe: si un rechazo deja la huella igual, no hubo escrituras de negocio.
const huella = async orderId => (await owner.query(`SELECT o.revision::text AS rev,o.header_revision::text AS hrev,oa.review_status,oa.revision::text AS admin_rev,
  (SELECT json_agg(json_build_object('w',w.id,'r',w.work_revision) ORDER BY w.position) FROM works w WHERE w.laboratory_id=o.laboratory_id AND w.order_id=o.id) AS trabajos,
  (SELECT count(*)::int FROM work_versions v JOIN works w ON (w.laboratory_id,w.id)=(v.laboratory_id,v.work_id) WHERE w.order_id=o.id) AS versiones,
  (SELECT count(*)::int FROM order_header_versions h WHERE h.laboratory_id=o.laboratory_id AND h.order_id=o.id) AS cabeceras,
  (SELECT coalesce(json_agg(json_build_object('id',r.id,'s',r.status,'q',r.quantity) ORDER BY r.id),'[]') FROM stock_reservations r WHERE r.laboratory_id=o.laboratory_id AND r.order_id=o.id) AS reservas,
  (SELECT count(*)::int FROM inventory_reservation_actions a JOIN stock_reservations r ON (r.laboratory_id,r.id)=(a.laboratory_id,a.reservation_id) WHERE r.order_id=o.id) AS acciones,
  (SELECT count(*)::int FROM business_events e WHERE e.laboratory_id=o.laboratory_id AND e.order_id=o.id) AS eventos,
  (SELECT count(*)::int FROM order_events e WHERE e.laboratory_id=o.laboratory_id AND e.order_id=o.id) AS bitacora,
  (SELECT count(*)::int FROM audit_entries a WHERE a.laboratory_id=o.laboratory_id AND a.entity_id=o.id) AS auditoria,
  (SELECT count(*)::int FROM notifications n WHERE n.laboratory_id=o.laboratory_id AND n.entity_id=o.id) AS avisos
  FROM orders o JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(o.laboratory_id,o.id) WHERE o.laboratory_id=$1 AND o.id=$2`, [lab, orderId])).rows[0];
// D1 (David, 2026-10-04): la reserva nace al aprobar y una orden aprobada ya no vuelve a corrección, así que el material
// surtido a una orden que después se corrige solo existe en datos previos a D1 (o en futuras correcciones después de aprobar).
// La lógica de esa corrección se conserva; estas pruebas recrean ese estado procesando la demanda con el consumidor sin el
// corte de D1 (como antes de D1: reserva al capturar). La reserva al aprobar se prueba en reservas-aprobacion.test.js.
const PREVIO_D1 = {...config, reservarAlCapturar: true};
async function procesar(orderId) {
  const ids = (await owner.query('SELECT id FROM business_events WHERE laboratory_id=$1 AND order_id=$2 AND published_at IS NULL', [lab, orderId])).rows.map(r => r.id);
  const errores = [];
  const s = await createDispatcher(runtime, PREVIO_D1, {eventIds: ids, batch: ids.length + 1, onError: e => errores.push(e)}).tick();
  assert.deepEqual(errores.map(e => e.message), []);
  assert.equal(s.published, ids.length, JSON.stringify(s));
}
async function devolver(orderId) {
  const d = await detalle(orderId);
  const r = await http.post(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/revision`, {expected_revision: d.revision, observations: 'Cantidad y paciente por corregir (prueba)'});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return detalle(orderId);
}
const corregir = (who, orderId, body, {key = randomUUID(), context = body.context_id} = {}) => http.raw(who, {method: 'PATCH', url: `/api/v1/orders/${orderId}`,
  payload: body, headers: {'idempotency-key': key, ...(context ? {'x-order-context': context} : {})}}).then(r => ({...r, key}));
async function cuerpo(orderId, ctx, d, cambios = {}) {
  const w = await trabajoDe(orderId);
  const it = await item(cambios.variant ?? 'Corona de zirconio · EJEMPLO');
  return {contract_version: '2', customer_id: ctx.customer_id, context_id: ctx.context_id, expected_revision: d.revision, reason: 'Corrección según observaciones (prueba)',
    ...(cambios.header ? {header: cambios.header} : {}),
    works: cambios.sinTrabajos ? [] : [{work_id: w.id, category: it.category, catalog_item_id: it.id, catalog_item_version: it.version, quantity: cambios.quantity ?? '1', unit: it.unit,
      details_schema_version: it.details_schema_version, ...(cambios.description !== undefined ? {description: cambios.description} : {})}]};
}

test('corregir y reenviar: solo una orden devuelta y con autoridad de captura; el rechazo no escribe; la corrección versiona, reemplaza la demanda y vuelve a revisión', async () => {
  const {orderId} = await capturarOrden(http, S.recepcion, {customerCode: 'CLN-001', patient: `Paciente ${sufijo} · SINTÉTICO`});
  await procesar(orderId);
  const ctx = await ctxDe('CLN-001');
  let d = await detalle(orderId);
  const original = await trabajoDe(orderId);
  const reservasAntes = (await owner.query("SELECT id,quantity::text AS q FROM stock_reservations WHERE laboratory_id=$1 AND work_id=$2 AND status<>'cancelada' ORDER BY id",
    [lab, original.id])).rows;
  assert.equal(reservasAntes.length, 2, 'la captura reservó la receta (disco y colorante)');

  // Sin devolver, no se corrige (rechazo terminal sin efectos de negocio).
  let h = await huella(orderId);
  let r = await corregir(S.recepcion, orderId, await cuerpo(orderId, ctx, d, {quantity: '2'}));
  assert.equal(r.status, 409, JSON.stringify(r.body));
  assert.equal(r.body.code, 'ORDEN_NO_DEVUELTA');
  assert.deepEqual(await huella(orderId), h);

  d = await devolver(orderId);
  assert.equal(d.review_status, 'requiere_correccion');
  h = await huella(orderId);
  const valido = await cuerpo(orderId, ctx, d, {quantity: '2', header: {patient_reference: `Paciente ${sufijo} corregido · SINTÉTICO`}});

  // Denegados: sin facultad de captura, contexto inexistente, orden de otro cliente, solicitante ajeno al cliente.
  const otro = await ctxDe('CLN-002');
  const ajeno = (await owner.query(`SELECT d.id FROM dentists d WHERE d.laboratory_id=$1 AND d.active AND NOT EXISTS(SELECT 1 FROM customer_dentists cd
    WHERE cd.laboratory_id=d.laboratory_id AND cd.customer_id=$2 AND cd.dentist_id=d.id) LIMIT 1`, [lab, ctx.customer_id])).rows[0].id;
  for (const [quien, body, esperado] of [
    [S.tecnico, valido, 403], [S.coordinador, valido, 403],
    [S.recepcion, {...valido, context_id: randomUUID()}, 403],
    [S.recepcion, {...valido, context_id: otro.context_id, customer_id: otro.customer_id}, 404],
    [S.recepcion, {...valido, header: {requesting_dentist_id: ajeno}}, 403],
  ]) {
    const x = await corregir(quien, orderId, body);
    assert.equal(x.status, esperado, JSON.stringify(x.body));
    assert.equal(await operaciones(x.key), 0, 'la autoridad se comprueba antes de reservar la operación');
  }
  assert.deepEqual(await huella(orderId), h, 'ningún rechazo de autoridad escribe');
  // Revisión vencida y corrección sin cambios: rechazos de negocio, sin efectos.
  r = await corregir(S.recepcion, orderId, {...valido, expected_revision: '1'});
  assert.equal(r.body.code, 'REVISION_CAMBIO');
  r = await corregir(S.recepcion, orderId, await cuerpo(orderId, ctx, d, {quantity: '1.0'}));
  assert.equal(r.status, 422);
  assert.equal(r.body.code, 'SIN_CAMBIOS');
  assert.deepEqual(await huella(orderId), h);

  // Permitido: Recepción corrige cantidad y paciente y reenvía.
  r = await corregir(S.recepcion, orderId, valido);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.review_status, 'en_revision');
  assert.deepEqual(r.body.works, [{work_id: original.id, position: 1, work_revision: '2'}]);
  assert.equal(r.body.reservations_cancelled, 2);
  const tras = await huella(orderId);
  assert.deepEqual([tras.rev, tras.hrev, tras.review_status, tras.versiones, tras.cabeceras], ['2', '2', 'en_revision', 2, 2]);
  assert.equal(Number(tras.admin_rev), Number(h.admin_rev) + 1);
  const v = await trabajoDe(orderId);
  assert.deepEqual([v.id, v.work_revision, v.quantity], [original.id, '2', '2'], 'misma identidad, versión nueva');
  assert.deepEqual([v.description, v.instructions, v.details], [original.description, original.instructions, original.details], 'lo omitido se conserva');
  const v1 = (await owner.query('SELECT quantity::text AS q FROM work_versions WHERE laboratory_id=$1 AND work_id=$2 AND work_revision=1', [lab, original.id])).rows[0];
  assert.equal(v1.q, '1', 'la versión anterior queda intacta');
  const cab = (await owner.query('SELECT header_revision::text AS r,patient_reference,requesting_dentist_id,requested_due_date FROM order_header_versions WHERE laboratory_id=$1 AND order_id=$2 ORDER BY header_revision',
    [lab, orderId])).rows;
  assert.deepEqual(cab.map(c => c.patient_reference), [`Paciente ${sufijo} · SINTÉTICO`, `Paciente ${sufijo} corregido · SINTÉTICO`]);
  assert.equal(cab[1].requesting_dentist_id, cab[0].requesting_dentist_id);
  // Demanda: las reservas anteriores quedan canceladas con su acción; el evento nuevo congela la cantidad corregida.
  const canceladas = (await owner.query(`SELECT r.status,a.action,a.reason FROM stock_reservations r JOIN inventory_reservation_actions a ON (a.laboratory_id,a.reservation_id)=(r.laboratory_id,r.id)
    WHERE r.laboratory_id=$1 AND r.id=ANY($2::uuid[])`, [lab, reservasAntes.map(x => x.id)])).rows;
  assert.deepEqual(canceladas.map(x => [x.status, x.action]), [['cancelada', 'cancelada'], ['cancelada', 'cancelada']]);
  assert.match(canceladas[0].reason, /demanda reemplazada/);
  const ev = (await owner.query(`SELECT e.revision::text AS revision,e.content->'work_ids' AS works,e.published_at FROM business_events e
    WHERE e.laboratory_id=$1 AND e.order_id=$2 ORDER BY e.sequence DESC LIMIT 1`, [lab, orderId])).rows[0];
  assert.deepEqual([ev.revision, ev.works, ev.published_at], ['2', [original.id], null]);
  await procesar(orderId);
  const nuevas = (await owner.query("SELECT quantity::text AS q FROM stock_reservations WHERE laboratory_id=$1 AND work_id=$2 AND status<>'cancelada' ORDER BY quantity",
    [lab, original.id])).rows.map(x => x.q);
  assert.deepEqual(nuevas, ['0.4000', '2.0000'], 'colorante 0.2 × 2 y disco 1 × 2');
  // Bitácora, auditoría y aviso a quien revisa.
  const evento = (await owner.query("SELECT title,detail,data FROM order_events WHERE laboratory_id=$1 AND order_id=$2 AND type='orden_corregida'", [lab, orderId])).rows[0];
  assert.equal(evento.detail, 'Corrección según observaciones (prueba)');
  assert.deepEqual(evento.data.header, ['patient_reference']);
  assert.equal((await owner.query("SELECT count(*)::int AS n FROM audit_entries WHERE laboratory_id=$1 AND entity_id=$2 AND action='orden_corregida'", [lab, orderId])).rows[0].n, 1);
  const aviso = (await owner.query("SELECT audience_permission FROM notifications WHERE laboratory_id=$1 AND entity_id=$2 AND kind='orden.corregida'", [lab, orderId])).rows[0];
  assert.equal(aviso.audience_permission, 'ordenes.revisar');

  // Reintento con la misma clave: mismo resultado, sin efectos dobles.
  const despues = await huella(orderId);
  const otra = await corregir(S.recepcion, orderId, valido, {key: r.key});
  assert.equal(otra.status, 200);
  assert.deepEqual(otra.body, r.body);
  assert.deepEqual(await huella(orderId), despues);

  // La revisión siguiente ve el contenido corregido y lo aprueba con ese contenido.
  d = await detalle(orderId);
  assert.equal(d.patient_reference, `Paciente ${sufijo} corregido · SINTÉTICO`);
  assert.equal(d.works[0].quantity, '2');
  const q = (await http.get(S.admin, `/api/v1/tablero/ordenes/${orderId}/cotizacion`)).body;
  const ap = await http.post(S.admin, `/api/v1/tablero/ordenes/${orderId}/aprobacion`, {expected_revision: d.revision, priority: 'normal',
    committed_due_date: q.suggested_committed_due_date, incorporar: true});
  assert.equal(ap.status, 200, JSON.stringify(ap.body));
  const linea = (await owner.query('SELECT quantity::text AS q FROM order_price_lines WHERE laboratory_id=$1 AND order_id=$2', [lab, orderId])).rows[0];
  assert.equal(linea.q, '2');
  // Un trabajo incorporado ya no admite otra versión, ni por la base.
  await assert.rejects(runtime.query('UPDATE works SET work_revision=work_revision+1 WHERE laboratory_id=$1 AND id=$2', [lab, original.id]), /incorporated work content is immutable/);
});

test('corregir sin cambiar producto ni cantidad conserva la demanda; con la demanda anterior sin procesar no se cambia nada (409); con material surtido, queda por resolver', async () => {
  const {orderId} = await capturarOrden(http, S.recepcion, {customerCode: 'CLN-001', patient: `Paciente ${sufijo} B · SINTÉTICO`});
  const ctx = await ctxDe('CLN-001');
  let d = await devolver(orderId);
  // El evento de la captura sigue sin procesar: cambiar la cantidad se rechaza; cambiar solo la descripción, no.
  let h = await huella(orderId);
  let r = await corregir(S.recepcion, orderId, await cuerpo(orderId, ctx, d, {quantity: '3'}));
  assert.equal(r.status, 409, JSON.stringify(r.body));
  assert.equal(r.body.code, 'DEMANDA_PENDIENTE');
  assert.deepEqual(await huella(orderId), h);
  r = await corregir(S.recepcion, orderId, await cuerpo(orderId, ctx, d, {description: 'Color A2 (prueba)'}));
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.reservations_cancelled, 0);
  const tras = await huella(orderId);
  assert.equal(tras.eventos, h.eventos, 'sin evento de demanda nuevo');
  assert.equal((await trabajoDe(orderId)).description, 'Color A2 (prueba)');
  await procesar(orderId);

  // Con material surtido (surtido heredado real), cambiar la cantidad ya no se bloquea (política del 2026-10-04, migración 040):
  // lo entregado queda por resolver y la demanda corregida solo reserva lo que ese material no cubre.
  d = await devolver(orderId);
  const w = await trabajoDe(orderId);
  const res = (await owner.query(`SELECT r.id,r.warehouse_id,r.sku_id FROM stock_reservations r JOIN skus s ON (s.laboratory_id,s.id)=(r.laboratory_id,r.sku_id)
    WHERE r.laboratory_id=$1 AND r.work_id=$2 AND s.code='SKU-ZIR-DISCO' AND r.status<>'cancelada'`, [lab, w.id])).rows[0];
  const fecha = (await owner.query("SELECT ((clock_timestamp() AT TIME ZONE 'America/Mexico_City')::date+365)::text AS d")).rows[0].d;
  const rec = await http.post(S.almacen, '/api/v1/inventario/recepciones', {contract_version: '1', warehouse_id: res.warehouse_id, reference: `PRUEBA ${sufijo}`,
    lines: [{sku_id: res.sku_id, new_lot: {code: `L-${sufijo}-B`, expires_at: fecha}, quantity: '2'}]});
  assert.equal(rec.status, 201, JSON.stringify(rec.body));
  const s = await http.post(S.almacen, '/api/v1/inventario/surtidos', {contract_version: '1', order_id: orderId, warehouse_id: res.warehouse_id,
    lines: [{reservation_id: res.id, lot_id: rec.body.lines[0].lot_id, quantity: '1'}]});
  assert.equal(s.status, 201, JSON.stringify(s.body));
  r = await corregir(S.recepcion, orderId, await cuerpo(orderId, ctx, d, {quantity: '2'}));
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.material_pending.map(m => [m.sku_code, m.quantity, m.covered]), [['SKU-ZIR-DISCO', '1.0000', '1.0000']]);
  const custodia = (await owner.query(`SELECT pending::text AS pending,assigned::text AS assigned FROM inventory_delivery_custody WHERE laboratory_id=$1 AND work_id=$2`,
    [lab, w.id])).rows;
  assert.deepEqual(custodia, [{pending: '1.0000', assigned: '0.0000'}]);
});

test('la demanda corregida sustituye entera a la anterior en los materiales de la UP (también el artículo que ya no lleva)', async () => {
  const {orderId} = await capturarOrden(http, S.recepcion, {customerCode: 'CLN-001', patient: `Paciente ${sufijo} C · SINTÉTICO`});
  await procesar(orderId);
  const ctx = await ctxDe('CLN-001');
  let d = await devolver(orderId);
  const r = await corregir(S.recepcion, orderId, await cuerpo(orderId, ctx, d, {variant: 'Puente de zirconio · EJEMPLO'}));
  assert.equal(r.status, 200, JSON.stringify(r.body));
  await procesar(orderId);
  d = await detalle(orderId);
  const q = (await http.get(S.admin, `/api/v1/tablero/ordenes/${orderId}/cotizacion`)).body;
  const ap = await http.post(S.admin, `/api/v1/tablero/ordenes/${orderId}/aprobacion`, {expected_revision: d.revision, priority: 'normal',
    committed_due_date: q.suggested_committed_due_date, incorporar: true});
  assert.equal(ap.status, 200, JSON.stringify(ap.body));
  const up = (await owner.query('SELECT id FROM production_units WHERE laboratory_id=$1 AND order_id=$2', [lab, orderId])).rows[0];
  const m = await http.get(S.almacen, `/api/v1/inventario/consumo-up/${up.id}`);
  assert.equal(m.status, 200, JSON.stringify(m.body));
  assert.equal(m.body.unit.work_name, 'Puente de zirconio · EJEMPLO');
  assert.deepEqual(m.body.materials.map(x => [x.sku_code, x.snapshot_qty, x.reservation_status]), [['SKU-ZIR-DISCO', '1.0000', 'reservada']],
    'sin el colorante de la corona: su reserva quedó cancelada y su demanda ya no aplica');
});

// Orden real de Recepción con varios trabajos (contrato 2), para probar altas y retiros.
async function capturarVarios(variantes, patient) {
  const ctx = await ctxDe('CLN-001');
  const [{dentist_id}] = (await owner.query('SELECT dentist_id FROM customer_dentists WHERE laboratory_id=$1 AND customer_id=$2 AND active ORDER BY dentist_id LIMIT 1',
    [lab, ctx.customer_id])).rows;
  const works = [];
  for (const v of variantes) {
    const it = await item(v);
    works.push({client_work_key: randomUUID(), category: it.category, catalog_item_id: it.id, catalog_item_version: it.version, quantity: '1', unit: it.unit,
      details_schema_version: it.details_schema_version, details: {}});
  }
  const r = await http.post(S.recepcion, '/api/v1/orders', {contract_version: '2', customer_id: ctx.customer_id, context_id: ctx.context_id,
    header: {patient_reference: patient, requesting_dentist_id: dentist_id}, works}, {extraHeaders: {'x-order-context': ctx.context_id}});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  // Decisión 35 (David, 2026-10-21): la demanda nace al aprobar. Estas pruebas parten del estado previo (demanda emitida al capturar).
  await emitirDemandaLegada(r.body.order_id, r.key);
  return r.body.order_id;
}
const vigentes = async orderId => (await owner.query(`SELECT id,position,work_revision::text AS rev FROM works WHERE laboratory_id=$1 AND order_id=$2 AND retired_at IS NULL
  ORDER BY position`, [lab, orderId])).rows;
async function alta(variant, quantity = '1') {
  const it = await item(variant);
  return {client_work_key: randomUUID(), category: it.category, catalog_item_id: it.id, catalog_item_version: it.version, quantity, unit: it.unit,
    details_schema_version: it.details_schema_version, details: {}};
}

test('agregar y retirar trabajos al corregir: el retiro conserva la historia y cancela reservas, el alta reserva su demanda; la orden no queda vacía; un retirado no vuelve ni se incorpora', async () => {
  const orderId = await capturarVarios(['Corona de zirconio · EJEMPLO', 'Puente de zirconio · EJEMPLO'], `Paciente ${sufijo} D · SINTÉTICO`);
  await procesar(orderId);
  const ctx = await ctxDe('CLN-001');
  let d = await devolver(orderId);
  const [w1, w2] = await vigentes(orderId);
  const reservasW2 = (await owner.query("SELECT id FROM stock_reservations WHERE laboratory_id=$1 AND work_id=$2 AND status<>'cancelada'", [lab, w2.id])).rows;
  assert.equal(reservasW2.length, 1, 'el puente reservó su disco');
  const base = {contract_version: '2', customer_id: ctx.customer_id, context_id: ctx.context_id, expected_revision: d.revision, reason: 'Sobra el puente; falta una carilla (prueba)'};

  // Rechazos sin efectos: dejar la orden sin trabajos vigentes, corregir y retirar el mismo trabajo, retirar uno ajeno,
  // agregar una variante inexistente.
  const h = await huella(orderId);
  let r = await corregir(S.recepcion, orderId, {...base, withdrawn_work_ids: [w1.id, w2.id]});
  assert.equal(r.status, 422, JSON.stringify(r.body));
  assert.equal(r.body.code, 'ORDEN_SIN_TRABAJOS');
  const corregido = (await cuerpo(orderId, ctx, d, {quantity: '2'})).works[0];
  r = await corregir(S.recepcion, orderId, {...base, works: [corregido], withdrawn_work_ids: [corregido.work_id]});
  assert.equal(r.status, 400, 'corregir y retirar a la vez: formato inválido');
  r = await corregir(S.recepcion, orderId, {...base, withdrawn_work_ids: [randomUUID()]});
  assert.equal(r.body.code, 'DATOS_INVALIDOS');
  r = await corregir(S.recepcion, orderId, {...base, added_works: [{...(await alta('Carilla de porcelana · EJEMPLO')), catalog_item_id: randomUUID()}]});
  assert.equal(r.body.code, 'DATOS_INVALIDOS');
  assert.deepEqual(await huella(orderId), h);

  // Permitido: retirar el puente y agregar dos carillas.
  const nueva = await alta('Carilla de porcelana · EJEMPLO', '2');
  r = await corregir(S.recepcion, orderId, {...base, withdrawn_work_ids: [w2.id], added_works: [nueva]});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.withdrawn_works, [{work_id: w2.id, position: 2}]);
  assert.equal(r.body.added_works.length, 1);
  const agregado = r.body.added_works[0];
  assert.deepEqual([agregado.client_work_key, agregado.position, agregado.work_revision], [nueva.client_work_key, 3, '1'], 'posición nueva; la 2 no se reutiliza');
  assert.equal(r.body.reservations_cancelled, 1);
  const opCorreccion = r.key;
  // El retirado conserva su fila y su versión, con quién, cuándo, por qué y con qué operación.
  const [ret] = (await owner.query(`SELECT retired_at IS NOT NULL AS retirado,retired_by,retire_reason,retire_operation_id,work_revision::text AS rev,
    (SELECT count(*)::int FROM work_versions v WHERE v.work_id=w.id) AS versiones FROM works w WHERE id=$1`, [w2.id])).rows;
  assert.deepEqual(ret, {retirado: true, retired_by: S.recepcion.user, retire_reason: base.reason, retire_operation_id: r.key, rev: '1', versiones: 1});
  const [cancelada] = (await owner.query(`SELECT r.status,a.reason FROM stock_reservations r JOIN inventory_reservation_actions a ON a.reservation_id=r.id WHERE r.id=$1`,
    [reservasW2[0].id])).rows;
  assert.equal(cancelada.status, 'cancelada');
  assert.match(cancelada.reason, /trabajo retirado/);
  // El agregado: versión 1 y su demanda en un evento nuevo, que el despachador reserva (porcelana 2 g × 2).
  const ev = (await owner.query(`SELECT content->'work_ids' AS works FROM business_events WHERE laboratory_id=$1 AND order_id=$2 ORDER BY sequence DESC LIMIT 1`,
    [lab, orderId])).rows[0];
  assert.deepEqual(ev.works, [agregado.work_id]);
  await procesar(orderId);
  const resNueva = (await owner.query(`SELECT s.code,r.quantity::text AS q FROM stock_reservations r JOIN skus s ON s.id=r.sku_id WHERE r.work_id=$1 AND r.status<>'cancelada'`,
    [agregado.work_id])).rows;
  assert.deepEqual(resNueva, [{code: 'SKU-PORC-OPACA', q: '4.0000'}]);
  assert.deepEqual((await vigentes(orderId)).map(w => w.position), [1, 3]);

  // Las vistas y los cálculos solo ven los vigentes.
  d = await detalle(orderId);
  assert.deepEqual(d.works.map(w => w.position), [1, 3]);
  const cot = (await http.get(S.admin, `/api/v1/tablero/ordenes/${orderId}/cotizacion`)).body;
  assert.deepEqual(cot.routes.map(x => x.position), [1, 3]);
  assert.deepEqual(cot.pricing.lines.map(l => l.work_id).sort(), [w1.id, agregado.work_id].sort());
  const leida = await http.raw(S.recepcion, {method: 'GET', url: `/api/v1/orders/${orderId}`, headers: {'x-order-context': ctx.context_id}});
  assert.deepEqual(leida.body.works.map(w => w.position), [1, 3]);
  // Un cambio de cabecera cubre solo los vigentes (039): el retirado ni se exige ni se admite.
  const cobertura = ids => ids.map(work_id => ({work_id, affected: false, justification: 'No cambia la fabricación (prueba)'}));
  r = await http.post(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/cabecera`, {expected_revision: d.revision, requested_due_date: '2099-05-01',
    reason: 'Prueba de cobertura', coverage: cobertura([w1.id, agregado.work_id, w2.id])});
  assert.equal(r.body.code, 'COBERTURA_INCOMPLETA');
  r = await http.post(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/cabecera`, {expected_revision: d.revision, requested_due_date: '2099-05-01',
    reason: 'Prueba de cobertura', coverage: cobertura([w1.id, agregado.work_id])});
  assert.equal(r.status, 200, JSON.stringify(r.body));

  // R192/DEC-CAP-74: restaurar exige comando/contexto/historia autorizados; SQL directo no basta.
  // La base también impide dejar una orden sin trabajos vigentes.
  await assert.rejects(runtime.query('UPDATE works SET retired_at=NULL,retired_by=NULL,retire_reason=NULL,retire_operation_id=NULL WHERE laboratory_id=$1 AND id=$2', [lab, w2.id]),
    e=>e.code==='23514'&&e.constraint==='NO_AUTORIZADO');
  assert.equal((await owner.query('SELECT retired_at IS NOT NULL AS retired FROM works WHERE laboratory_id=$1 AND id=$2',[lab,w2.id])).rows[0].retired,true);
  const cx = await runtime.connect();
  try {
    await cx.query('BEGIN');
    for (const w of await vigentes(orderId)) {
      await cx.query(`UPDATE works SET retired_at=clock_timestamp(),retired_by=$3,retire_reason='prueba',retire_operation_id=$4 WHERE laboratory_id=$1 AND id=$2`,
        [lab, w.id, S.recepcion.user, opCorreccion]);
    }
    await assert.rejects(cx.query('COMMIT'), /order requires a current work/);
  } finally {await cx.query('ROLLBACK').catch(() => {}); cx.release();}

  // Devuelta otra vez: el retirado no se corrige ni se vuelve a retirar.
  d = await devolver(orderId);
  const otro = {...base, expected_revision: d.revision};
  r = await corregir(S.recepcion, orderId, {...otro, withdrawn_work_ids: [w2.id]});
  assert.equal(r.body.code, 'TRABAJO_RETIRADO');
  r = await corregir(S.recepcion, orderId, {...otro, works: [{...corregido, work_id: w2.id}]});
  assert.equal(r.body.code, 'TRABAJO_RETIRADO');

  // Aprobada e incorporada: UP solo para los vigentes; la base no incorpora un retirado. AUD-06 (David, 2026-10-06): una orden
  // devuelta no se aprueba sin corregir; esta segunda devolución no pedía nada, así que Administración la regresa a revisión (T19).
  d = await detalle(orderId);
  r = await http.post(S.admin, `/api/v1/tablero/ordenes/${orderId}/regreso-revision`, {expected_revision: d.revision, reason: 'Devuelta solo para la prueba de retirados'});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  d = await detalle(orderId);
  const q = (await http.get(S.admin, `/api/v1/tablero/ordenes/${orderId}/cotizacion`)).body;
  const ap = await http.post(S.admin, `/api/v1/tablero/ordenes/${orderId}/aprobacion`, {expected_revision: d.revision, priority: 'normal',
    committed_due_date: q.suggested_committed_due_date, incorporar: true});
  assert.equal(ap.status, 200, JSON.stringify(ap.body));
  const ups = (await owner.query('SELECT work_id FROM production_units WHERE laboratory_id=$1 AND order_id=$2 ORDER BY unit_number', [lab, orderId])).rows.map(x => x.work_id);
  assert.deepEqual(ups.sort(), [w1.id, agregado.work_id].sort());
  await assert.rejects(runtime.query(`INSERT INTO production_units(laboratory_id,id,order_id,work_id,line_id,route_id,route_version,node_ordinal,station_id,entered_at,created_by)
    SELECT laboratory_id,gen_random_uuid(),order_id,$2,line_id,route_id,route_version,node_ordinal,station_id,entered_at,created_by FROM production_units
    WHERE laboratory_id=$1 AND order_id=$3 LIMIT 1`, [lab, w2.id, orderId]), /retired work cannot be incorporated/);
});

test('retirar al corregir: con la demanda sin procesar no se cambia nada (409); con material surtido, el retiro procede y lo entregado queda por resolver', async () => {
  const orderId = await capturarVarios(['Corona de zirconio · EJEMPLO', 'Puente de zirconio · EJEMPLO'], `Paciente ${sufijo} E · SINTÉTICO`);
  const ctx = await ctxDe('CLN-001');
  let d = await devolver(orderId);
  const [, w2] = await vigentes(orderId);
  const base = {contract_version: '2', customer_id: ctx.customer_id, context_id: ctx.context_id, reason: 'Retirar el puente (prueba)', withdrawn_work_ids: [w2.id]};
  let h = await huella(orderId);
  let r = await corregir(S.recepcion, orderId, {...base, expected_revision: d.revision});
  assert.equal(r.body.code, 'DEMANDA_PENDIENTE');
  assert.deepEqual(await huella(orderId), h);
  await procesar(orderId);
  // Material surtido del puente (surtido heredado real): el retiro procede y el material queda por resolver (040).
  const res = (await owner.query("SELECT id,warehouse_id,sku_id FROM stock_reservations WHERE laboratory_id=$1 AND work_id=$2 AND status<>'cancelada'", [lab, w2.id])).rows[0];
  const fecha = (await owner.query("SELECT ((clock_timestamp() AT TIME ZONE 'America/Mexico_City')::date+365)::text AS d")).rows[0].d;
  const rec = await http.post(S.almacen, '/api/v1/inventario/recepciones', {contract_version: '1', warehouse_id: res.warehouse_id, reference: `PRUEBA ${sufijo} E`,
    lines: [{sku_id: res.sku_id, new_lot: {code: `L-${sufijo}-E`, expires_at: fecha}, quantity: '2'}]});
  assert.equal(rec.status, 201, JSON.stringify(rec.body));
  const s = await http.post(S.almacen, '/api/v1/inventario/surtidos', {contract_version: '1', order_id: orderId, warehouse_id: res.warehouse_id,
    lines: [{reservation_id: res.id, lot_id: rec.body.lines[0].lot_id, quantity: '1'}]});
  assert.equal(s.status, 201, JSON.stringify(s.body));
  d = await detalle(orderId);
  r = await corregir(S.recepcion, orderId, {...base, expected_revision: d.revision});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.material_pending.map(m => [m.position, m.quantity, m.covered]), [[2, '1.0000', '0.0000']]);
  assert.equal((await vigentes(orderId)).length, 1);
  const pendiente = (await owner.query('SELECT pending::text AS q FROM inventory_delivery_custody WHERE laboratory_id=$1 AND work_id=$2', [lab, w2.id])).rows;
  assert.deepEqual(pendiente, [{q: '1.0000'}], 'el trabajo retirado conserva su obligación de material');
});
