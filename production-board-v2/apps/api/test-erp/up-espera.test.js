import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner, sesion, nuevaApp, cliente, capturarOrden, aprobarOrden, procesarEventos, config, USERS} from './helpers.js';
import {poolRuntime} from '../src/conexiones.js';

// UP en espera (migración 194), sobre PostgreSQL real con los comandos reales: poner en espera con motivo y liberar no mueven
// la UP; mientras espera no avanza, no regresa, no se inicia, no se inspecciona, no se entrega y el escáner la rechaza; una no
// conformidad sí se registra; la orden se cancela con la espera intacta (D27).
let app, http, runtime;
const S = {};
const lab = config.labId;
const sufijo = randomUUID().slice(0, 6).toUpperCase();
let seq = 0;

before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  runtime = poolRuntime(config, {max: 2});
  for (const u of ['admin', 'recepcion', 'coordinador', 'tecnico', 'calidad']) S[u] = await sesion(u);
});
after(async () => {await app.close(); await runtime.end(); await owner.end();});

const ok = (r, status = 200) => {assert.equal(r.status, status, JSON.stringify(r.body)); return r.body;};
const conflicto = (r, code) => {assert.equal(r.status, 409, JSON.stringify(r.body)); assert.equal(r.body.code, code, JSON.stringify(r.body));};
const unidad = async id => (await owner.query(`SELECT pu.id, pu.order_id, pu.code, pu.status, pu.station_id, pu.node_ordinal, pu.started_at, pu.quality_status,
  pu.on_hold_at, pu.on_hold_by, pu.hold_reason, pu.hold_operation_id, pu.revision::text AS revision, s.code AS station_code
  FROM production_units pu JOIN stations s ON s.laboratory_id=pu.laboratory_id AND s.id=pu.station_id WHERE pu.laboratory_id=$1 AND pu.id=$2`, [lab, id])).rows[0];
const eventos = async id => (await owner.query(`SELECT type, cause, note, from_node, to_node, actor_id FROM production_unit_events
  WHERE laboratory_id=$1 AND unit_id=$2 ORDER BY seq`, [lab, id])).rows;
const auditoria = async (id, action) => (await owner.query(`SELECT data FROM audit_entries WHERE laboratory_id=$1 AND entity_id=$2 AND action=$3`,
  [lab, id, action])).rows;

async function unidadNueva() {
  const o = await capturarOrden(http, S.recepcion, {patient: `Paciente espera ${sufijo}-${++seq} · SINTÉTICO`});
  await aprobarOrden(http, S.coordinador, o.orderId, {incorporar: true});
  await procesarEventos(runtime, o.orderId);
  const u = (await owner.query('SELECT id FROM production_units WHERE laboratory_id=$1 AND order_id=$2 ORDER BY unit_number LIMIT 1', [lab, o.orderId])).rows[0];
  return unidad(u.id);
}
const esperar = (u, motivo = 'Falta confirmar el color con el dentista · SINTÉTICO', s = S.tecnico) =>
  http.post(s, `/api/v1/produccion/unidades/${u.id}/espera`, {expected_revision: u.revision, motivo});
const liberar = (u, nota, s = S.tecnico) =>
  http.post(s, `/api/v1/produccion/unidades/${u.id}/liberar-espera`, {expected_revision: u.revision, ...(nota === undefined ? {} : {nota})});

test('espera: poner en espera fija quién, cuándo y por qué sin mover la UP; una segunda espera no reemplaza la primera', async () => {
  const u = await unidadNueva();
  const motivo = 'Falta confirmar el color con el dentista · SINTÉTICO';
  ok(await esperar(u, motivo));
  const e = await unidad(u.id);
  assert.ok(e.on_hold_at, 'queda la hora de la espera');
  assert.equal(e.on_hold_by, USERS.tecnico, 'queda quién la puso');
  assert.equal(e.hold_reason, motivo);
  assert.ok(e.hold_operation_id);
  assert.equal(BigInt(e.revision), BigInt(u.revision) + 1n);
  for (const k of ['status', 'station_id', 'node_ordinal', 'started_at', 'quality_status']) assert.deepEqual(e[k], u[k], `la espera no cambia ${k}`);
  const ev = (await eventos(u.id)).at(-1);
  assert.equal(ev.type, 'espera_iniciada');
  assert.equal(ev.cause, motivo);
  assert.equal(ev.from_node, u.node_ordinal);
  assert.equal(ev.to_node, null);
  assert.equal((await auditoria(u.id, 'unidad_en_espera')).length, 1);

  conflicto(await esperar(e, 'Otro motivo · SINTÉTICO'), 'YA_EN_ESPERA');
  assert.equal((await unidad(u.id)).hold_reason, motivo, 'la espera vigente no se reemplaza');
  const vacio = await esperar(e, '   ');
  assert.equal(vacio.status, 400, 'el motivo es obligatorio');
});

test('espera: la UP en espera no se inicia, no avanza ni regresa, y el escáner responde «Libera la espera primero»', async () => {
  const u = await unidadNueva();
  ok(await esperar(u));
  const e = await unidad(u.id);
  conflicto(await http.post(S.tecnico, `/api/v1/produccion/unidades/${u.id}/inicio`, {expected_revision: e.revision}), 'UNIDAD_EN_ESPERA');
  conflicto(await http.post(S.tecnico, `/api/v1/produccion/unidades/${u.id}/avance`, {expected_revision: e.revision}), 'UNIDAD_EN_ESPERA');
  conflicto(await http.post(S.coordinador, `/api/v1/produccion/unidades/${u.id}/adelanto`, {expected_revision: e.revision, to_node: e.node_ordinal + 1,
    motivo: 'Prueba de espera · SINTÉTICO'}), 'UNIDAD_EN_ESPERA');
  const sinMover = await unidad(u.id);
  assert.equal(sinMover.revision, e.revision);
  assert.equal(sinMover.started_at, null);

  // Escáner: tablet de la estación, gafete y la UP.
  const r = await http.raw(S.admin, {method: 'POST', url: `/api/v1/produccion/estaciones/${u.station_id}/dispositivos`,
    payload: {etiqueta: `Tablet espera ${sufijo}-${++seq}`}, headers: {'idempotency-key': randomUUID()}});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const token = [r.headers['set-cookie']].flat().find(x => x?.startsWith('innovatech_estacion=')).split(';')[0].split('=')[1];
  const escanear = codigo => http.post(S.tecnico, '/api/v1/produccion/escaneo', {codigo, origen: 'lector'},
    {extraHeaders: {cookie: `innovatech_session=${S.tecnico.token}; innovatech_estacion=${token}`}});
  assert.equal(ok(await escanear('GAF-EMP-01')).result, 'gafete');
  const lectura = ok(await escanear(u.code));
  assert.equal(lectura.result, 'rechazo');
  assert.equal(lectura.reason, 'Libera la espera primero.');
  assert.equal((await unidad(u.id)).started_at, null, 'el escáner no la inicia');
  const fila = (await owner.query(`SELECT result, reason, unit_id FROM production_scans WHERE laboratory_id=$1 AND device_id=$2 ORDER BY at DESC LIMIT 1`,
    [lab, r.body.device_id])).rows[0];
  assert.deepEqual(fila, {result: 'rechazo', reason: 'Libera la espera primero.', unit_id: u.id});
});

test('espera: la inspección se rechaza y la no conformidad se registra sin tocar la espera', async () => {
  const u = await unidadNueva();
  ok(await esperar(u));
  const e = await unidad(u.id);
  conflicto(await http.post(S.calidad, `/api/v1/calidad/unidades/${u.id}/inspeccion`, {expected_revision: e.revision, checklist_id: randomUUID(),
    checklist_version: 1, results: [], outcome: 'aprobada'}), 'UNIDAD_EN_ESPERA');
  const nc = ok(await http.post(S.calidad, '/api/v1/calidad/no-conformidades', {unit_id: u.id, severity: 'menor',
    description: 'Defecto visto durante la espera · SINTÉTICO'}), 201);
  assert.match(nc.nc_code, /^NC-/);
  const despues = await unidad(u.id);
  assert.equal(despues.revision, e.revision, 'la NC no cambia la UP');
  assert.ok(despues.on_hold_at);
});

test('espera: liberar limpia la espera, deja historia con el motivo y la UP sigue igual; liberar sin espera es 409', async () => {
  const u = await unidadNueva();
  const motivo = 'Esperando el modelo antagonista · SINTÉTICO';
  ok(await esperar(u, motivo));
  const e = await unidad(u.id);
  ok(await liberar(e, 'Llegó el modelo · SINTÉTICO'));
  const l = await unidad(u.id);
  for (const k of ['on_hold_at', 'on_hold_by', 'hold_reason', 'hold_operation_id']) assert.equal(l[k], null, `${k} vuelve a nulo`);
  assert.equal(BigInt(l.revision), BigInt(e.revision) + 1n);
  for (const k of ['status', 'station_id', 'node_ordinal', 'started_at', 'quality_status']) assert.deepEqual(l[k], u[k]);
  const ev = (await eventos(u.id)).at(-1);
  assert.deepEqual({type: ev.type, cause: ev.cause, note: ev.note}, {type: 'espera_liberada', cause: motivo, note: 'Llegó el modelo · SINTÉTICO'});
  assert.equal((await auditoria(u.id, 'espera_liberada')).length, 1);
  conflicto(await liberar(l), 'SIN_ESPERA');
  // Liberada, se inicia normal.
  ok(await http.post(S.tecnico, `/api/v1/produccion/unidades/${u.id}/inicio`, {expected_revision: l.revision}));
  assert.ok((await unidad(u.id)).started_at);
});

test('espera: la orden se cancela con la UP en espera y la espera queda como estaba (D27)', async () => {
  const u = await unidadNueva();
  const motivo = 'Dentista pidió detener el caso · SINTÉTICO';
  ok(await esperar(u, motivo));
  const e = await unidad(u.id);
  const det = ok(await http.get(S.coordinador, `/api/v1/tablero/ordenes/${u.order_id}`));
  ok(await http.post(S.coordinador, `/api/v1/tablero/ordenes/${u.order_id}/cancelacion`, {expected_revision: det.revision,
    reason: 'El dentista canceló el caso (prueba espera)'}));
  const c = await unidad(u.id);
  assert.equal(c.status, 'cancelada');
  assert.equal(c.hold_reason, motivo);
  assert.equal(c.station_id, e.station_id);
  conflicto(await liberar(c), 'UNIDAD_CANCELADA');
});

test('espera: la guarda de la base impide mover, inspeccionar o entregar una UP en espera y cambiar la espera junto con la posición', async () => {
  const u = await unidadNueva();
  ok(await esperar(u));
  const intento = async (sql, params) => {
    const c = await owner.connect();
    try {
      await c.query('BEGIN');
      await assert.rejects(c.query(sql, params), /on hold does not move/);
    } finally {await c.query('ROLLBACK'); c.release();}
  };
  const where = 'WHERE laboratory_id=$1 AND id=$2';
  await intento(`UPDATE production_units SET started_at=clock_timestamp(),revision=revision+1 ${where}`, [lab, u.id]);
  await intento(`UPDATE production_units SET quality_status='aprobada',revision=revision+1 ${where}`, [lab, u.id]);
  await intento(`UPDATE production_units SET status='entregada',delivered_at=clock_timestamp(),revision=revision+1 ${where}`, [lab, u.id]);
  await intento(`UPDATE production_units SET hold_reason='Otro · SINTÉTICO',revision=revision+1 ${where}`, [lab, u.id]);
  await intento(`UPDATE production_units SET on_hold_at=NULL,on_hold_by=NULL,hold_reason=NULL,hold_operation_id=NULL,started_at=clock_timestamp(),
    revision=revision+1 ${where}`, [lab, u.id]);
  // La regla del CHECK: las cuatro columnas van juntas (quitar solo la hora pasa la guarda y la detiene el CHECK).
  const c = await owner.connect();
  try {
    await c.query('BEGIN');
    await assert.rejects(c.query(`UPDATE production_units SET on_hold_at=NULL,revision=revision+1 ${where}`, [lab, u.id]), /production_units_espera/);
  } finally {await c.query('ROLLBACK'); c.release();}
});

test('espera: sin produccion.operar no se pone ni se libera', async () => {
  const u = await unidadNueva();
  const r = await esperar(u, 'Sin permiso · SINTÉTICO', S.recepcion);
  assert.equal(r.status, 403, JSON.stringify(r.body));
  assert.equal((await unidad(u.id)).on_hold_at, null);
  ok(await esperar(u));
  const e = await unidad(u.id);
  assert.equal((await liberar(e, undefined, S.recepcion)).status, 403);
  assert.ok((await unidad(u.id)).on_hold_at);
});
