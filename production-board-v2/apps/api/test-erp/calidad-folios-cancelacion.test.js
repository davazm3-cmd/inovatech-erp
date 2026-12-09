import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner, sesion, nuevaApp, cliente, capturarOrden, config} from './helpers.js';
import {createDispatcher} from '../src/dispatcher.js';
import {auditarInventario} from '../src/dominio/consistencia-inventario.js';
import {poolRuntime} from '../src/conexiones.js';

// AUD-15 (folios, H-90) y AUD-10 (H-98) de David (2026-10-06), migración 074, sobre PostgreSQL real con los comandos reales:
//  · los folios de Calidad toman el año en la hora del laboratorio y la numeración reinicia cada año; las notas de crédito de
//    CxC llevan su propio prefijo («NCR-»);
//  · al cancelar una orden, sus no conformidades abiertas o en revisión se cierran solas con «Orden cancelada», sin borrarse;
//    Calidad reabre una cerrada con motivo.
let app, http, runtime;
const S = {};
const lab = config.labId;
const TZ = config.laboratoryTimezone;
const uno = async (sql, params = []) => (await owner.query(sql, params)).rows[0];
const ok = (r, status = 200) => {assert.equal(r.status, status, JSON.stringify(r.body)); return r.body;};
before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  runtime = poolRuntime(config);
  for (const u of ['recepcion', 'coordinador', 'calidad', 'tecnico', 'finanzas', 'admin']) S[u] = await sesion(u);
});
after(async () => {await app.close(); await runtime.end(); await owner.end();});

const detalle = async orderId => (await http.get(S.coordinador, `/api/v1/tablero/ordenes/${orderId}`)).body;
const PREVIO_D1 = {...config, reservarAlCapturar: true};
async function procesar(orderId) {
  const ids = (await owner.query("SELECT id FROM business_events WHERE laboratory_id=$1 AND order_id=$2 AND published_at IS NULL AND type='orden_enviada'",
    [lab, orderId])).rows.map(r => r.id);
  if (!ids.length) return;
  const s = await createDispatcher(runtime, PREVIO_D1, {eventIds: ids, batch: ids.length + 1}).tick();
  assert.equal(s.published, ids.length, JSON.stringify(s));
}
async function ordenAprobada({incorporar}) {
  const {orderId} = await capturarOrden(http, S.recepcion, {customerCode: 'CLN-001', variant: 'Corona de zirconio · EJEMPLO', quantity: '1'});
  const d = await detalle(orderId);
  const q = (await http.get(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/cotizacion`)).body;
  ok(await http.post(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/aprobacion`, {expected_revision: d.revision, priority: 'normal',
    committed_due_date: q.suggested_committed_due_date, incorporar}));
  await procesar(orderId);
  const u = await uno('SELECT id,code FROM production_units WHERE laboratory_id=$1 AND order_id=$2', [lab, orderId]);
  return {orderId, unitId: u?.id, unitCode: u?.code};
}
const cancelar = async (orderId, reason, quien = S.coordinador) => http.post(quien, `/api/v1/tablero/ordenes/${orderId}/cancelacion`, {expected_revision: (await detalle(orderId)).revision, reason});
const registrarNc = (unitId, description) => http.post(S.calidad, '/api/v1/calidad/no-conformidades', {unit_id: unitId, severity: 'menor', description});
const nc = async id => uno(`SELECT code,status,resolution,closed_by,closed_at,reopened_by,reopen_reason,revision::text AS revision FROM nonconformities
  WHERE laboratory_id=$1 AND id=$2`, [lab, id]);
const listaNc = async id => (await http.get(S.calidad, '/api/v1/calidad/no-conformidades')).body.items.find(x => x.id === id);

// Alta directa (como dueño, dentro de una transacción que se revierte) con un instante controlado: comprueba el disparador.
async function folioEn(tabla, instante, {zona = TZ} = {}) {
  const c = await owner.connect();
  try {
    await c.query('BEGIN');
    if (zona) await c.query("SELECT set_config('innovatech.zona_laboratorio',$1,true)", [zona]);
    else await c.query("SET LOCAL TIME ZONE 'UTC'");
    const codes = [];
    for (const at of [].concat(instante)) {
      if (tabla === 'nonconformities') {
        const x = await c.query(`SELECT unit_id,order_id,station_id,detected_by,operation_id FROM nonconformities WHERE laboratory_id=$1 LIMIT 1`, [lab]);
        const b = x.rows[0];
        codes.push((await c.query(`INSERT INTO nonconformities(laboratory_id,id,unit_id,order_id,severity,description,station_id,detected_by,operation_id,created_at)
          VALUES($1,$2,$3,$4,'menor','Folio por año (prueba · SINTÉTICO)',$5,$6,$7,$8) RETURNING code`, [lab, randomUUID(), b.unit_id, b.order_id, b.station_id, b.detected_by,
          b.operation_id, at])).rows[0].code);
      } else {
        const b = (await c.query(`SELECT unit_id,order_id,station_id,created_by,operation_id FROM reworks WHERE laboratory_id=$1 LIMIT 1`, [lab])).rows[0];
        codes.push((await c.query(`INSERT INTO reworks(laboratory_id,id,unit_id,order_id,origin,reason,station_id,status,created_by,operation_id,created_at)
          VALUES($1,$2,$3,$4,'inspeccion','Folio por año (prueba · SINTÉTICO)',$5,'pendiente',$6,$7,$8) RETURNING code`, [lab, randomUUID(), b.unit_id, b.order_id, b.station_id,
          b.created_by, b.operation_id, at])).rows[0].code);
      }
    }
    return codes;
  } finally {await c.query('ROLLBACK'); c.release();}
}

test('AUD-15: el folio de una no conformidad toma el año en la hora del laboratorio (31 de diciembre a las 19:30 es del año que termina) y reinicia en 001 cada año', async () => {
  // Años sin folios en la semilla: el contador de cada uno empieza en 1.
  assert.deepEqual(await folioEn('nonconformities', ['2041-12-31 19:30:00-06', '2042-01-01 00:10:00-06', '2042-01-01 08:00:00-06', '2041-12-31 23:59:00-06']),
    ['NC-2041-001', 'NC-2042-001', 'NC-2042-002', 'NC-2041-002']);
  assert.deepEqual(await folioEn('reworks', ['2041-12-31 19:30:00-06', '2042-01-01 00:10:00-06']), ['RT-2041-001', 'RT-2042-001']);
  // Sin la zona del laboratorio (sesión en UTC), el mismo instante cae en el año siguiente: por eso la API fija la zona.
  assert.deepEqual(await folioEn('nonconformities', '2041-12-31 19:30:00-06', {zona: null}), ['NC-2042-001']);
});

test('AUD-15: la API fija la zona del laboratorio; el folio sigue después del mayor ya emitido ese año (sin repetir los de antes de la 074)', async () => {
  const o = await ordenAprobada({incorporar: true});
  const anio = (await uno('SELECT extract(year FROM clock_timestamp() AT TIME ZONE $1)::int AS y', [TZ])).y;
  const previo = (await uno(`SELECT coalesce(max(split_part(code,'-',3)::int),0) AS n FROM nonconformities WHERE laboratory_id=$1 AND code LIKE $2`, [lab, `NC-${anio}-%`])).n;
  const r = ok(await registrarNc(o.unitId, 'Margen abierto (prueba · SINTÉTICO)'), 201);
  assert.equal(r.nc_code, `NC-${anio}-${String(previo + 1).padStart(3, '0')}`);
  const contador = await uno("SELECT last_number::int AS n FROM quality_folio_counters WHERE laboratory_id=$1 AND kind='NC' AND year=$2", [lab, anio]);
  assert.equal(contador.n, previo + 1);
  // El runtime no escribe el contador: solo los disparadores de folio (como dueño).
  await assert.rejects(runtime.query("UPDATE quality_folio_counters SET last_number=1 WHERE laboratory_id=$1", [lab]), /permission denied/);
});

test('AUD-15: las notas de crédito de CxC llevan su propio prefijo, «NCR-», distinto de las no conformidades', async () => {
  // D28 (opción 3): una orden aprobada que no llegó a producción y se cancela recibe su nota de crédito por todo el saldo.
  const o = await ordenAprobada({incorporar: false});
  // P2-1 (David, 2026-12-08): solo alguien de Finanzas emite la nota: cancela Administración, que puede acreditar.
  const r = ok(await cancelar(o.orderId, 'El paciente desistió (prueba · SINTÉTICO)', S.admin));
  assert.match(r.credit_note?.folio ?? '', /^NCR-\d{5}$/, JSON.stringify(r.credit_note));
  const folios = (await owner.query('SELECT x.folio FROM charge_credits x JOIN charges ch ON (ch.laboratory_id,ch.id)=(x.laboratory_id,x.charge_id) WHERE ch.laboratory_id=$1 AND ch.order_id=$2',
    [lab, o.orderId])).rows.map(f => f.folio);
  assert.deepEqual(folios, [r.credit_note.folio]);
  assert.ok(!r.credit_note.folio.startsWith('NC-'), 'ya no comparte «NC-» con las no conformidades');
});

test('AUD-10: al cancelar la orden, sus no conformidades abiertas y en revisión se cierran solas con «Orden cancelada» (sin borrarse), con evento y bitácora; una ya cerrada no cambia', async () => {
  const o = await ordenAprobada({incorporar: true});
  const abierta = ok(await registrarNc(o.unitId, 'Contacto proximal abierto (prueba · SINTÉTICO)'), 201);
  const revision = ok(await registrarNc(o.unitId, 'Color fuera de guía (prueba · SINTÉTICO)'), 201);
  const cerrada = ok(await registrarNc(o.unitId, 'Fisura menor (prueba · SINTÉTICO)'), 201);
  let x = await nc(revision.nc_id);
  ok(await http.post(S.calidad, `/api/v1/calidad/no-conformidades/${revision.nc_id}/estado`, {expected_revision: x.revision, status: 'en_revision'}));
  x = await nc(cerrada.nc_id);
  ok(await http.post(S.calidad, `/api/v1/calidad/no-conformidades/${cerrada.nc_id}/estado`, {expected_revision: x.revision, status: 'cerrada', resolution: 'Pulida (prueba)'}));
  // Antes de cancelar: siguen pendientes en Calidad.
  assert.deepEqual([(await listaNc(abierta.nc_id)).status, (await listaNc(revision.nc_id)).order_cancelled], ['abierta', false]);
  const motivo = 'El dentista canceló el caso (prueba AUD-10 · SINTÉTICO)';
  ok(await cancelar(o.orderId, motivo));
  const oa = await uno('SELECT folio,cancelled_by,cancelled_at,cancel_operation_id FROM order_admin WHERE laboratory_id=$1 AND order_id=$2', [lab, o.orderId]);
  for (const id of [abierta.nc_id, revision.nc_id]) {
    const n = await uno(`SELECT n.status,n.resolution,n.closed_by,n.closed_at=oa.cancelled_at AS mismo_instante FROM nonconformities n
      JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(n.laboratory_id,n.order_id) WHERE n.laboratory_id=$1 AND n.id=$2`, [lab, id]);
    assert.deepEqual(n, {status: 'cerrada', resolution: 'Orden cancelada', closed_by: oa.cancelled_by, mismo_instante: true});
    const a = await uno(`SELECT actor_id,operation_id,data FROM audit_entries WHERE laboratory_id=$1 AND entity_id=$2 AND action='nc_cerrada_por_cancelacion'`, [lab, id]);
    assert.deepEqual([a.actor_id, a.operation_id, a.data.order_folio, a.data.cancel_reason], [oa.cancelled_by, oa.cancel_operation_id, oa.folio, motivo]);
  }
  assert.equal((await nc(revision.nc_id)) && (await uno(`SELECT data->>'previous_status' AS s FROM audit_entries WHERE laboratory_id=$1 AND entity_id=$2
    AND action='nc_cerrada_por_cancelacion'`, [lab, revision.nc_id])).s, 'en_revision');
  // La cerrada antes conserva su resolución y no tiene entrada de cierre por cancelación.
  assert.deepEqual([(await nc(cerrada.nc_id)).resolution, (await uno(`SELECT count(*)::int AS n FROM audit_entries WHERE laboratory_id=$1 AND entity_id=$2
    AND action='nc_cerrada_por_cancelacion'`, [lab, cerrada.nc_id])).n], ['Pulida (prueba)', 0]);
  const ev = await uno(`SELECT title,detail,data FROM order_events WHERE laboratory_id=$1 AND order_id=$2 AND type='nc_cerradas_por_cancelacion'`, [lab, o.orderId]);
  assert.deepEqual(ev.data.nonconformities.sort(), [abierta.nc_code, revision.nc_code].sort());
  assert.equal(ev.title, 'No conformidades cerradas: orden cancelada');
  // Calidad las ve cerradas, con la orden cancelada; nada se borró.
  const vista = await listaNc(abierta.nc_id);
  assert.deepEqual([vista.status, vista.resolution, vista.order_cancelled], ['cerrada', 'Orden cancelada', true]);
  assert.equal((await uno('SELECT count(*)::int AS n FROM nonconformities WHERE laboratory_id=$1 AND order_id=$2', [lab, o.orderId])).n, 3);
  // La auditoría de Inventarios sigue consistente.
  const c = await owner.connect();
  try {assert.deepEqual((await auditarInventario(c, config)).checks.filter(k => k.level === 'error' && k.failures).map(k => k.code), []);}
  finally {c.release();}
});

test('AUD-10: Calidad reabre una no conformidad cerrada con motivo (también la cerrada por cancelación); sin motivo, sin permiso o sin estar cerrada, no', async () => {
  const o = await ordenAprobada({incorporar: true});
  const r = ok(await registrarNc(o.unitId, 'Ajuste oclusal alto (prueba · SINTÉTICO)'), 201);
  let x = await nc(r.nc_id);
  // No cerrada: no se reabre.
  let res = await http.post(S.calidad, `/api/v1/calidad/no-conformidades/${r.nc_id}/reapertura`, {expected_revision: x.revision, reason: 'Revisar (prueba)'});
  assert.deepEqual([res.status, res.body.code], [409, 'TRANSICION_INVALIDA']);
  ok(await cancelar(o.orderId, 'Cancelada para la prueba de reapertura (SINTÉTICO)'));
  x = await nc(r.nc_id);
  assert.equal(x.status, 'cerrada');
  // Sin motivo: 400. Sin calidad.gestionar (técnico): 403. Revisión vieja: 409.
  assert.equal((await http.post(S.calidad, `/api/v1/calidad/no-conformidades/${r.nc_id}/reapertura`, {expected_revision: x.revision, reason: ' '})).status, 400);
  assert.equal((await http.post(S.tecnico, `/api/v1/calidad/no-conformidades/${r.nc_id}/reapertura`, {expected_revision: x.revision, reason: 'x'})).status, 403);
  res = await http.post(S.calidad, `/api/v1/calidad/no-conformidades/${r.nc_id}/reapertura`, {expected_revision: '1', reason: 'x'});
  assert.deepEqual([res.status, res.body.code], [409, 'REVISION_CAMBIO']);
  // El cambio de estado común no reabre una cerrada.
  res = await http.post(S.calidad, `/api/v1/calidad/no-conformidades/${r.nc_id}/estado`, {expected_revision: x.revision, status: 'abierta'});
  assert.deepEqual([res.status, res.body.code], [409, 'TRANSICION_INVALIDA']);
  const motivo = 'El defecto afecta otra orden del mismo paciente (prueba · SINTÉTICO)';
  res = ok(await http.post(S.calidad, `/api/v1/calidad/no-conformidades/${r.nc_id}/reapertura`, {expected_revision: x.revision, reason: motivo}));
  assert.equal(res.status, 'abierta');
  const y = await nc(r.nc_id);
  assert.deepEqual([y.status, y.resolution, y.closed_by, y.closed_at, y.reopen_reason], ['abierta', null, null, null, motivo]);
  const a = await uno(`SELECT data FROM audit_entries WHERE laboratory_id=$1 AND entity_id=$2 AND action='nc_reabierta'`, [lab, r.nc_id]);
  assert.deepEqual([a.data.previous_resolution, a.data.reason], ['Orden cancelada', motivo]);
  const vista = await listaNc(r.nc_id);
  assert.ok(vista.reopened_at && vista.reopened_by && vista.reopen_reason === motivo, JSON.stringify(vista));
  // Se puede volver a cerrar con su resolución.
  ok(await http.post(S.calidad, `/api/v1/calidad/no-conformidades/${r.nc_id}/estado`, {expected_revision: y.revision, status: 'cerrada', resolution: 'Se atendió en la otra orden (prueba)'}));
  // La base no deja reabrir sin registrar la reapertura (cerrada → abierta a secas).
  await assert.rejects(owner.query(`UPDATE nonconformities SET status='abierta',resolution=NULL,closed_by=NULL,closed_at=NULL,revision=revision+1
    WHERE laboratory_id=$1 AND id=$2`, [lab, r.nc_id]), /nonconformity transition not allowed/);
});
