import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner, sesion, nuevaApp, cliente, capturarOrden, aprobarOrden, config, esperarBloqueadas, afirmarEsperaEn} from './helpers.js';
import {createDispatcher} from '../src/dispatcher.js';
import {reintentosTransitorios} from '../src/commands.js';
import {poolRuntime} from '../src/conexiones.js';

// Etapa 2 de la auditoría técnica del 2026-10-06, hallazgos bajos de concurrencia, con carreras reales (cada petición con su propia
// sesión, TRX-04) y la espera afirmada en el candado de negocio:
//  · TRX-05 (a): aprobar una orden y cancelar otra del mismo cliente y del mismo material se interbloqueaban (cuenta → claves en la
//    aprobación; claves → cuenta en la cancelación con nota de crédito D28) y el reintento de runCommand lo ocultaba. Ahora la
//    cancelación toma la cuenta antes que las claves: la segunda espera la cuenta y no hay ningún reintento por 40P01.
//  · TRX-09 y TRX-05 (d): completar un retrabajo calculaba el seq de la bitácora de la UP sin bloquearla; con un avance simultáneo
//    de la misma UP, uno de los dos chocaba con UNIQUE(unit_id,seq) y respondía 503. Ahora completa con la UP bloqueada (UP →
//    retrabajo, como el avance).
let app, http, runtime;
const lab = config.labId;
const sufijo = randomUUID().slice(0, 6).toUpperCase();
let seq = 0;
const ZIRCONIO = 'Corona de zirconio · EJEMPLO';
const S = {};

before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  runtime = poolRuntime(config, {max: 4});
  for (const u of ['recepcion', 'coordinador', 'tecnico', 'calidad', 'admin']) S[u] = await sesion(u);
});
after(async () => {await app.close(); await runtime.end(); await owner.end();});

const paciente = p => `${p} ${sufijo}-${++seq} · SINTÉTICO`;
const q1 = async (sql, p = []) => (await owner.query(sql, p)).rows[0];
const detalle = async orderId => (await http.get(S.coordinador, `/api/v1/tablero/ordenes/${orderId}`)).body;
const reintentos = () => reintentosTransitorios.get('40P01') ?? 0;
async function procesar(orderId) {
  const ids = (await owner.query("SELECT id FROM business_events WHERE laboratory_id=$1 AND order_id=$2 AND published_at IS NULL AND type='orden_enviada'", [lab, orderId])).rows.map(r => r.id);
  const errores = [];
  const s = await createDispatcher(runtime, config, {eventIds: ids, batch: ids.length + 1, onError: e => errores.push(e)}).tick();
  assert.deepEqual(errores.map(e => e.message), []);
  assert.equal(s.published, ids.length);
}

test('TRX-05 (a): cancelar con nota de crédito y aprobar otra orden del mismo cliente y material no se interbloquean (sin reintentos 40P01)', async () => {
  // B: aprobada, con cargo sin pagos (camino D28) y reservas. A: en revisión, mismo cliente (CLN-001) y mismo material.
  const B = await capturarOrden(http, S.recepcion, {variant: ZIRCONIO, patient: paciente('Paciente TRX-05 B')});
  await procesar(B.orderId);
  await aprobarOrden(http, S.coordinador, B.orderId);
  assert.ok((await q1("SELECT count(*)::int AS n FROM stock_reservations WHERE laboratory_id=$1 AND order_id=$2 AND status IN ('reservada','faltante')", [lab, B.orderId])).n > 0);
  assert.ok(await q1("SELECT 1 FROM charges WHERE laboratory_id=$1 AND order_id=$2 AND kind='orden'", [lab, B.orderId]), 'B tiene cargo');
  const A = await capturarOrden(http, S.recepcion, {variant: ZIRCONIO, patient: paciente('Paciente TRX-05 A')});
  await procesar(A.orderId);
  const revB = (await detalle(B.orderId)).revision;
  const dA = await detalle(A.orderId);
  const cot = (await http.get(S.coordinador, `/api/v1/tablero/ordenes/${A.orderId}/cotizacion`)).body;
  // P2-1 (David, 2026-12-08): solo alguien de Finanzas emite la nota: cancela Administración, que puede acreditar.
  const cancela = await sesion('admin'), aprueba = await sesion('coordinador');
  const antes = reintentos();
  // Barrera real: las reservas de B bloqueadas por el dueño. La cancelación toma la orden, la cuenta y las claves y espera ahí.
  const x = await owner.connect();
  let pc, pa;
  try {
    await x.query('BEGIN');
    await x.query('SELECT id FROM stock_reservations WHERE laboratory_id=$1 AND order_id=$2 FOR UPDATE', [lab, B.orderId]);
    pc = http.post(cancela, `/api/v1/tablero/ordenes/${B.orderId}/cancelacion`, {expected_revision: revB, reason: 'Prueba TRX-05 (sintética)'});
    const [c1] = await esperarBloqueadas(e => /stock_reservations/.test(e.query), {que: 'la cancelación esperando las reservas de B'});
    afirmarEsperaEn(c1, {sentencia: /FROM stock_reservations/}, 'la cancelación');
    pa = http.post(aprueba, `/api/v1/tablero/ordenes/${A.orderId}/aprobacion`, {expected_revision: dA.revision, priority: 'normal', committed_due_date: cot.suggested_committed_due_date});
    // La aprobación espera la cuenta del cliente (que la cancelación ya tiene), no la clave de inventario.
    const [a1] = await esperarBloqueadas(e => /customer_account_state/.test(e.query), {que: 'la aprobación esperando la cuenta del cliente'});
    afirmarEsperaEn(a1, {sentencia: /FROM customer_account_state/, tabla: 'customer_account_state'}, 'la aprobación');
  } finally {await x.query('COMMIT'); x.release();}
  const [c, a] = await Promise.all([pc, pa]);
  assert.equal(c.status, 200, JSON.stringify(c.body));
  assert.equal(a.status, 200, JSON.stringify(a.body));
  assert.ok(c.body.credit_note, 'D28: la cancelación sin producción y sin pagos deja la nota de crédito');
  assert.equal(reintentos() - antes, 0, 'ningún interbloqueo que el reintento ocultaría');
});

async function avanzar(unitId, veces) {
  for (let i = 0; i < veces; i++) {
    const rev = (await q1('SELECT revision::text AS r FROM production_units WHERE laboratory_id=$1 AND id=$2', [lab, unitId])).r;
    const r = await http.post(S.tecnico, `/api/v1/produccion/unidades/${unitId}/avance`, {expected_revision: rev});
    assert.equal(r.status, 200, JSON.stringify(r.body));
  }
}
const unidadDe = async unitId => q1('SELECT revision::text AS rev,node_ordinal FROM production_units WHERE laboratory_id=$1 AND id=$2', [lab, unitId]);

test('TRX-09 y TRX-05 (d): completar un retrabajo y avanzar la misma UP a la vez no chocan en la bitácora de la UP (sin 503)', async () => {
  const o = await capturarOrden(http, S.recepcion, {variant: ZIRCONIO, patient: paciente('Paciente TRX-09')});
  await procesar(o.orderId);
  await aprobarOrden(http, S.coordinador, o.orderId, {incorporar: true});
  const unitId = (await q1('SELECT id FROM production_units WHERE laboratory_id=$1 AND order_id=$2', [lab, o.orderId])).id;
  // Retrabajo en curso en el nodo 2 y la UP regresada al nodo 1 (sin cerrar el retrabajo): avanzar desde el nodo 1 no lo toca.
  await avanzar(unitId, 2);
  let u = await unidadDe(unitId);
  assert.equal(u.node_ordinal, 3);
  // CX-04 (David, 2026-11-30): el retrabajo sin no conformidad y todo regreso exigen produccion.supervisar: Administración y Coordinación.
  let r = await http.post(S.admin, '/api/v1/calidad/retrabajos', {unit_id: unitId, expected_revision: u.rev, origin: 'inspeccion', reason: 'Prueba TRX-09', to_node: 2});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const rework = await q1("SELECT id,revision::text AS rev FROM reworks WHERE laboratory_id=$1 AND unit_id=$2 AND status='en_proceso'", [lab, unitId]);
  u = await unidadDe(unitId);
  r = await http.post(S.coordinador, `/api/v1/produccion/unidades/${unitId}/regreso`, {expected_revision: u.rev, to_node: 1, tipo: 'retorno-operativo', causa: 'Prueba TRX-09'});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  u = await unidadDe(unitId);
  const avanza = await sesion('tecnico'), completa = await sesion('calidad');
  // Barrera real: la UP bloqueada por el dueño. El avance llega primero y espera la UP; después, completar el retrabajo también la
  // espera (antes esperaba solo al insertar su evento, con el seq ya calculado).
  const x = await owner.connect();
  let pa, pc;
  try {
    await x.query('BEGIN');
    await x.query('SELECT 1 FROM production_units WHERE laboratory_id=$1 AND id=$2 FOR UPDATE', [lab, unitId]);
    pa = http.post(avanza, `/api/v1/produccion/unidades/${unitId}/avance`, {expected_revision: u.rev});
    const [delAvance] = await esperarBloqueadas(e => /FROM production_units/.test(e.query), {que: 'el avance esperando la UP'});
    pc = http.post(completa, `/api/v1/calidad/retrabajos/${rework.id}/estado`, {expected_revision: rework.rev, status: 'completado'});
    // Antes de la corrección, completar el retrabajo esperaba al INSERTAR su evento en production_unit_events (con el seq ya
    // calculado) y este filtro no lo encontraría.
    const [delRetrabajo] = await esperarBloqueadas(e => e.pid !== delAvance.pid && /FROM production_units/.test(e.query),
      {que: 'completar el retrabajo esperando la UP antes de calcular su evento'});
    afirmarEsperaEn(delRetrabajo, {sentencia: /SELECT 1 FROM production_units WHERE laboratory_id=\$1 AND id=\$2 FOR UPDATE/, tabla: 'production_units'}, 'completar el retrabajo');
  } finally {await x.query('COMMIT'); x.release();}
  const [ra, rc] = await Promise.all([pa, pc]);
  assert.equal(ra.status, 200, JSON.stringify(ra.body));
  assert.equal(rc.status, 200, JSON.stringify(rc.body));
  const seqs = (await owner.query('SELECT seq FROM production_unit_events WHERE laboratory_id=$1 AND unit_id=$2 ORDER BY seq', [lab, unitId])).rows.map(x => Number(x.seq));
  assert.deepEqual(seqs, seqs.map((_, i) => i + 1), 'la bitácora de la UP queda consecutiva');
  assert.ok(await q1("SELECT 1 FROM production_unit_events WHERE laboratory_id=$1 AND unit_id=$2 AND type='retrabajo_completado'", [lab, unitId]));
});
