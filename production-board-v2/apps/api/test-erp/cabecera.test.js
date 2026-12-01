import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner, sesion, nuevaApp, cliente, capturarOrden, config} from './helpers.js';
import {poolRuntime} from '../src/conexiones.js';

// Bloque C (docs/ERP-PENDIENTES.md, IMP-02): cambio administrativo de la fecha de recepción y de la fecha solicitada
// (POST /api/v1/tablero/ordenes/:id/cabecera, `registrarCambioCabecera`) sobre PostgreSQL real. Exige motivo y cobertura
// por trabajo. Crea una versión nueva de cabecera y registra el cambio. Lo que afecta la fabricación no se aplica.
let app, http, runtime;
const S = {};
const lab = config.labId;
const sufijo = randomUUID().slice(0, 6).toUpperCase();
before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  runtime = poolRuntime(config);
  for (const u of ['recepcion', 'coordinador', 'tecnico', 'finanzas', 'admin']) S[u] = await sesion(u);
});
after(async () => {await app.close(); await runtime.end(); await owner.end();});

const detalle = async id => (await http.get(S.coordinador, `/api/v1/tablero/ordenes/${id}`)).body;
const operaciones = async key => (await owner.query('SELECT count(*)::int AS n FROM operations WHERE laboratory_id=$1 AND operation_id=$2', [lab, key])).rows[0].n;
const huella = async id => (await owner.query(`SELECT o.revision::text AS rev,o.header_revision::text AS hrev,oa.revision::text AS admin_rev,oa.review_status,
  (SELECT count(*)::int FROM order_header_versions h WHERE h.order_id=o.id) AS cabeceras,(SELECT count(*)::int FROM order_header_changes x WHERE x.order_id=o.id) AS cambios,
  (SELECT count(*)::int FROM order_events e WHERE e.order_id=o.id) AS bitacora,(SELECT count(*)::int FROM audit_entries a WHERE a.entity_id=o.id) AS auditoria
  FROM orders o JOIN order_admin oa ON oa.order_id=o.id WHERE o.laboratory_id=$1 AND o.id=$2`, [lab, id])).rows[0];
const trabajos = async id => (await owner.query('SELECT id FROM works WHERE laboratory_id=$1 AND order_id=$2 ORDER BY position', [lab, id])).rows.map(r => r.id);
const cobertura = (ids, affected = false) => ids.map(work_id => ({work_id, affected, justification: 'La fecha no cambia qué se fabrica ni cómo (prueba)'}));

test('cambio administrativo de fechas: permiso, motivo y cobertura por trabajo; versión nueva de cabecera con su registro; lo productivo no se aplica', async () => {
  const {orderId} = await capturarOrden(http, S.recepcion, {customerCode: 'CLN-001', patient: `Paciente ${sufijo} · SINTÉTICO`});
  let d = await detalle(orderId);
  const ws = await trabajos(orderId);
  const valido = {expected_revision: d.revision, requested_due_date: '2099-02-01', received_at: '2026-10-01T09:30:00-06:00',
    reason: 'El cliente corrigió la fecha que solicitó y la recepción física (prueba)', coverage: cobertura(ws)};
  const h = await huella(orderId);

  // Sin permiso: 403 antes de reservar la operación.
  for (const quien of [S.tecnico, S.finanzas]) {
    const r = await http.post(quien, `/api/v1/tablero/ordenes/${orderId}/cabecera`, valido);
    assert.equal(r.status, 403, JSON.stringify(r.body));
    assert.equal(await operaciones(r.key), 0);
  }
  // Rechazos de negocio sin efectos: cobertura incompleta o ajena, trabajo declarado afectado, sin cambios, revisión vencida.
  for (const [body, status, code] of [
    [{...valido, coverage: cobertura([randomUUID()])}, 422, 'COBERTURA_INCOMPLETA'],
    [{...valido, coverage: cobertura(ws, true)}, 409, 'CAMBIO_PRODUCTIVO_PENDIENTE'],
    [{...valido, requested_due_date: null, received_at: null}, 422, 'SIN_CAMBIOS'],
    [{...valido, expected_revision: '999'}, 409, 'REVISION_CAMBIO'],
  ]) {
    const r = await http.post(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/cabecera`, body);
    assert.equal(r.status, status, JSON.stringify(r.body));
    assert.equal(r.body.code, code);
  }
  let r = await http.post(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/cabecera`, {...valido, coverage: []});
  assert.equal(r.status, 400, 'cobertura vacía: formato inválido');
  r = await http.post(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/cabecera`, {expected_revision: d.revision, reason: 'x', coverage: cobertura(ws)});
  assert.equal(r.status, 400, 'sin campos de fecha: formato inválido');
  const justificacionMaxima = '😀'.repeat(1000);
  r = await http.post(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/cabecera`, {
    ...valido, coverage: ws.map(work_id => ({work_id, affected: false, justification: `${justificacionMaxima}x`}))});
  assert.equal(r.status, 400, '1001 puntos de código se rechazan sin guardar');
  assert.deepEqual(await huella(orderId), h);

  // Permitido.
  valido.coverage = ws.map(work_id => ({work_id, affected: false, justification: justificacionMaxima}));
  r = await http.post(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/cabecera`, valido);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.header_revision, '2');
  const tras = await huella(orderId);
  assert.deepEqual([tras.rev, tras.hrev, tras.cabeceras, tras.cambios, tras.review_status], ['2', '2', 2, 1, 'en_revision'], 'la conformidad/estado de revisión no cambia');
  assert.equal(Number(tras.admin_rev), Number(h.admin_rev) + 1);
  const [cambio] = (await owner.query('SELECT * FROM order_header_changes WHERE laboratory_id=$1 AND order_id=$2', [lab, orderId])).rows;
  assert.deepEqual(cambio.changes, {received_at: [null, '2026-10-01T15:30:00.000000Z'], requested_due_date: [null, '2099-02-01']}, 'valores anteriores y nuevos exactos');
  assert.deepEqual([cambio.classification, String(cambio.base_header_revision), String(cambio.header_revision), String(cambio.expected_revision), cambio.actor_id, cambio.operation_id],
    ['administrativa', '1', '2', d.revision, S.coordinador.user, r.key]);
  const cob = (await owner.query('SELECT work_id,work_revision::text AS rev,affected,justification FROM order_header_change_works WHERE change_id=$1', [cambio.id])).rows;
  assert.deepEqual(cob.map(x => [x.work_id, x.rev, x.affected]), ws.map(w => [w, '1', false]));
  assert.ok(cob.every(x => x.justification === justificacionMaxima), '1000 puntos de código llegan íntegros a PostgreSQL');
  const versiones = (await owner.query(`SELECT header_revision::text AS r,patient_reference,requesting_dentist_id,requested_due_date::text AS f,
    to_char(received_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI') AS rec FROM order_header_versions WHERE order_id=$1 ORDER BY header_revision`, [orderId])).rows;
  assert.deepEqual(versiones.map(v => [v.r, v.f, v.rec]), [['1', null, null], ['2', '2099-02-01', '2026-10-01T15:30']], 'la versión anterior queda intacta');
  assert.equal(versiones[1].patient_reference, versiones[0].patient_reference);
  assert.equal(versiones[1].requesting_dentist_id, versiones[0].requesting_dentist_id);
  d = await detalle(orderId);
  assert.deepEqual([d.requested_due_date, d.received_at], ['2099-02-01', '2026-10-01T15:30:00.000000Z']);
  const ev = (await owner.query("SELECT detail,data FROM order_events WHERE order_id=$1 AND type='cabecera_actualizada'", [orderId])).rows[0];
  assert.equal(ev.detail, valido.reason);
  assert.equal(ev.data.change_id, cambio.id);

  // Retirada explícita de la fecha solicitada (a nulo), también registrada.
  r = await http.post(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/cabecera`, {expected_revision: d.revision, requested_due_date: null,
    reason: 'El cliente ya no pide fecha (prueba)', coverage: cobertura(ws)});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const [retiro] = (await owner.query('SELECT changes FROM order_header_changes WHERE order_id=$1 AND header_revision=3', [orderId])).rows;
  assert.deepEqual(retiro.changes, {requested_due_date: ['2099-02-01', null]});

  // La base exige la cobertura completa aunque el runtime la omita.
  const c = await runtime.connect();
  try {
    await c.query('BEGIN');
    await c.query(`INSERT INTO order_header_versions(laboratory_id,order_id,header_revision,patient_reference,requesting_dentist_id)
      SELECT laboratory_id,order_id,4,patient_reference,requesting_dentist_id FROM order_header_versions WHERE order_id=$1 AND header_revision=3`, [orderId]);
    await c.query(`INSERT INTO order_header_changes(laboratory_id,id,order_id,base_header_revision,header_revision,classification,changes,reason,expected_revision,actor_id,operation_id)
      VALUES($1,$2,$3,3,4,'administrativa','{"requested_due_date":[null,"2099-01-01"]}',$4,1,$5,$6)`, [lab, randomUUID(), orderId, 'Sin cobertura', S.coordinador.user, r.key]);
    await assert.rejects(c.query('COMMIT'), /header change coverage incomplete/);
  } finally {await c.query('ROLLBACK').catch(() => {}); c.release();}

  // Tras aprobar e incorporar también se admite; sin cambiar la revisión conforme ni las UP.
  d = await detalle(orderId);
  const q = (await http.get(S.admin, `/api/v1/tablero/ordenes/${orderId}/cotizacion`)).body;
  const ap = await http.post(S.admin, `/api/v1/tablero/ordenes/${orderId}/aprobacion`, {expected_revision: d.revision, priority: 'normal',
    committed_due_date: q.suggested_committed_due_date, incorporar: true});
  assert.equal(ap.status, 200, JSON.stringify(ap.body));
  d = await detalle(orderId);
  const ups = (await owner.query('SELECT id,revision::text AS r FROM production_units WHERE order_id=$1', [orderId])).rows;
  r = await http.post(S.recepcion, `/api/v1/tablero/ordenes/${orderId}/cabecera`, {expected_revision: d.revision, requested_due_date: '2099-03-01',
    reason: 'Aclaración del cliente (prueba)', coverage: cobertura(ws)});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal((await huella(orderId)).review_status, 'revisada_conforme');
  assert.deepEqual((await owner.query('SELECT id,revision::text AS r FROM production_units WHERE order_id=$1', [orderId])).rows, ups);

  // Orden entregada: no se cambia (misma regla que «Cambiar datos»).
  const [entregada] = (await owner.query('SELECT order_id,revision::text AS revision FROM order_admin WHERE laboratory_id=$1 AND delivered_at IS NOT NULL LIMIT 1', [lab])).rows;
  const wsE = await trabajos(entregada.order_id);
  r = await http.post(S.coordinador, `/api/v1/tablero/ordenes/${entregada.order_id}/cabecera`, {expected_revision: entregada.revision, requested_due_date: '2099-01-01',
    reason: 'No aplica (prueba)', coverage: cobertura(wsE)});
  assert.equal(r.status, 409);
  assert.equal(r.body.code, 'ORDEN_ENTREGADA');
});
