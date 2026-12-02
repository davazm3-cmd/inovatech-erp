import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner, sesion, nuevaApp, cliente, capturarOrden, aprobarOrden, procesarEventos, config} from './helpers.js';
import {digest} from '../src/security.js';
import {codigoCortoUnidad} from '../../../shared/produccion-codigo.mjs';
import {poolRuntime} from '../src/conexiones.js';

// Escáner de estación (hoja de ruta, paso 2), sobre PostgreSQL real con los comandos reales: la tablet se liga a una estación,
// la estación sale de su cookie y el técnico del último gafete leído; cada lectura queda en production_scans.
let app, http, runtime;
const S = {};
const lab = config.labId;
const sufijo = randomUUID().slice(0, 6).toUpperCase();
let seq = 0;

before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  runtime = poolRuntime(config, {max: 2});
  for (const u of ['admin', 'recepcion', 'coordinador', 'tecnico']) S[u] = await sesion(u);
});
after(async () => {await app.close(); await runtime.end(); await owner.end();});

const ok = (r, status = 200) => {assert.equal(r.status, status, JSON.stringify(r.body)); return r.body;};
const unidad = async id => (await owner.query(`SELECT pu.id, pu.unit_number::text AS numero, pu.code, pu.station_id, pu.started_at, s.code AS station_code
  FROM production_units pu JOIN stations s ON s.laboratory_id=pu.laboratory_id AND s.id=pu.station_id WHERE pu.laboratory_id=$1 AND pu.id=$2`, [lab, id])).rows[0];
const empleado = async code => (await owner.query('SELECT id FROM staff_members WHERE laboratory_id=$1 AND employee_code=$2', [lab, code])).rows[0].id;
const lecturas = async deviceId => (await owner.query(`SELECT source, raw_code, result, reason, unit_id, technician_staff_id, actor_id
  FROM production_scans WHERE laboratory_id=$1 AND device_id=$2 ORDER BY at`, [lab, deviceId])).rows;

// Orden aprobada e incorporada: su UP queda en la primera estación de la ruta, sin iniciar.
async function unidadNueva() {
  const o = await capturarOrden(http, S.recepcion, {patient: `Paciente escaneo ${sufijo}-${++seq} · SINTÉTICO`});
  await aprobarOrden(http, S.coordinador, o.orderId, {incorporar: true});
  await procesarEventos(runtime, o.orderId);
  const u = (await owner.query('SELECT id FROM production_units WHERE laboratory_id=$1 AND order_id=$2 ORDER BY unit_number LIMIT 1', [lab, o.orderId])).rows[0];
  return unidad(u.id);
}
// Registra una tablet en la estación y devuelve el token que el servidor puso en la cookie.
async function tablet(stationId, etiqueta = `Tablet ${sufijo}-${++seq}`) {
  const r = await http.raw(S.admin, {method: 'POST', url: `/api/v1/produccion/estaciones/${stationId}/dispositivos`, payload: {etiqueta},
    headers: {'idempotency-key': randomUUID()}});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const galleta = [r.headers['set-cookie']].flat().find(x => x?.startsWith('innovatech_estacion='));
  assert.ok(galleta, 'la respuesta fija la cookie de la tablet');
  assert.match(galleta, /HttpOnly/i);
  return {deviceId: r.body.device_id, token: galleta.split(';')[0].split('=')[1]};
}
const escanear = (t, codigo, {origen = 'lector', pin, s = S.tecnico, key} = {}) => http.post(s, '/api/v1/produccion/escaneo',
  {codigo, origen, ...(pin === undefined ? {} : {pin})},
  {key, extraHeaders: t ? {cookie: `innovatech_session=${s.token}; innovatech_estacion=${t.token}`} : {}});
const esperar = ms => new Promise(r => setTimeout(r, ms));

test('escaneo: sin tablet registrada no hay estación y no se asienta nada', async () => {
  const r = await escanear(null, 'GAF-EMP-01');
  assert.equal(r.status, 409, JSON.stringify(r.body));
  assert.equal(r.body.code, 'DISPOSITIVO_NO_REGISTRADO');
  const t = {token: 'x'.repeat(43)};
  assert.equal((await escanear(t, 'GAF-EMP-01')).body.code, 'DISPOSITIVO_NO_REGISTRADO', 'un token desconocido tampoco vale');
});

test('escaneo: la base guarda solo el hash del token y la tablet queda ligada a su estación', async () => {
  const u = await unidadNueva();
  const t = await tablet(u.station_id);
  const fila = (await owner.query('SELECT station_id, token_hash, active FROM station_devices WHERE laboratory_id=$1 AND id=$2', [lab, t.deviceId])).rows[0];
  assert.equal(fila.station_id, u.station_id);
  assert.equal(fila.token_hash, digest(t.token));
  assert.notEqual(fila.token_hash, t.token);
  assert.equal(fila.active, true);
  const lista = ok(await http.get(S.admin, `/api/v1/produccion/estaciones/${u.station_id}/dispositivos`)).items;
  assert.ok(lista.some(x => x.id === t.deviceId && x.active));
  assert.ok(lista.every(x => !('token_hash' in x)), 'la lista no expone el hash');
  const r = await http.post(S.tecnico, `/api/v1/produccion/estaciones/${u.station_id}/dispositivos`, {etiqueta: 'Sin permiso'});
  assert.equal(r.status, 403, 'registrar una tablet exige configurar producción');
});

test('escaneo: gafete y UP inician y sacan la UP; la lectura repetida en menos de 1 s es duplicada', async () => {
  const u = await unidadNueva();
  const t = await tablet(u.station_id);
  const emp = await empleado('EMP-01');

  let r = ok(await escanear(t, u.code));
  assert.equal(r.result, 'rechazo');
  assert.match(r.reason, /gafete/);
  assert.equal((await unidad(u.id)).started_at, null, 'sin gafete la UP no se mueve');

  r = ok(await escanear(t, 'GAF-EMP-01'));
  assert.equal(r.result, 'gafete');
  assert.equal(r.station, u.station_code);

  r = ok(await escanear(t, u.code));
  assert.equal(r.result, 'inicio');
  assert.equal(r.unit_code, u.code);
  assert.ok((await unidad(u.id)).started_at, 'la UP quedó iniciada');

  r = ok(await escanear(t, u.code));
  assert.equal(r.result, 'duplicada', 'la segunda lectura inmediata no mueve la UP');
  assert.equal((await unidad(u.id)).station_id, u.station_id);

  await esperar(1100);
  r = ok(await escanear(t, u.code));
  assert.equal(r.result, 'salida');
  const despues = await unidad(u.id);
  assert.notEqual(despues.station_id, u.station_id, 'la UP pasó a la estación siguiente');
  const evento = (await owner.query(`SELECT technician_staff_id FROM production_unit_events WHERE laboratory_id=$1 AND unit_id=$2 AND type='salida'
    ORDER BY seq DESC LIMIT 1`, [lab, u.id])).rows[0];
  assert.equal(evento.technician_staff_id, emp, 'el avance queda a nombre del gafete leído');

  await esperar(1100);
  r = ok(await escanear(t, u.code));
  assert.equal(r.result, 'rechazo');
  assert.equal(r.reason, `Está en ${despues.station_code}, no en ${u.station_code}.`);

  const filas = await lecturas(t.deviceId);
  assert.deepEqual(filas.map(f => f.result), ['rechazo', 'gafete', 'inicio', 'duplicada', 'salida', 'rechazo']);
  assert.ok(filas.every(f => f.source === 'lector' && f.actor_id === S.tecnico.user));
  assert.ok(filas.slice(2, 5).every(f => f.unit_id === u.id && f.technician_staff_id === emp));
  assert.ok(r.scans.length <= 5 && r.scans[0].result === 'rechazo', 'la respuesta trae las últimas lecturas de la tablet');
});

test('escaneo: al teclear se exige el código corto con dígito y el gafete con su PIN', async () => {
  const u = await unidadNueva();
  const t = await tablet(u.station_id);
  const emp = await empleado('EMP-02');

  let r = ok(await escanear(t, 'GAF-EMP-02', {origen: 'manual'}));
  assert.deepEqual([r.result, r.reason], ['rechazo', 'Gafete o PIN incorrecto.'], 'sin PIN guardado no entra');

  const pin = ok(await http.post(S.admin, `/api/v1/personal/${emp}/pin`, {pin: '4821', expected_revision: null}));
  assert.equal(pin.revision, '1');
  const guardado = (await owner.query('SELECT pin_hash FROM staff_badge_pins WHERE laboratory_id=$1 AND staff_id=$2', [lab, emp])).rows[0].pin_hash;
  assert.match(guardado, /^scrypt\$/);
  assert.ok(!guardado.includes('4821'));
  assert.equal((await http.post(S.admin, `/api/v1/personal/${emp}/pin`, {pin: '1111', expected_revision: null})).status, 409, 'la revisión vieja no reemplaza');
  assert.equal((await http.post(S.tecnico, `/api/v1/personal/${emp}/pin`, {pin: '1111', expected_revision: '1'})).status, 403);

  r = ok(await escanear(t, 'GAF-EMP-02', {origen: 'manual', pin: '0000'}));
  assert.deepEqual([r.result, r.reason], ['rechazo', 'Gafete o PIN incorrecto.']);
  r = ok(await escanear(t, 'GAF-EMP-02', {origen: 'manual', pin: '4821'}));
  assert.equal(r.result, 'gafete');
  assert.equal(r.technician, (await owner.query('SELECT display_name FROM staff_members WHERE laboratory_id=$1 AND id=$2', [lab, emp])).rows[0].display_name);

  r = ok(await escanear(t, u.code, {origen: 'manual'}));
  assert.equal(r.result, 'rechazo', 'al teclear no basta el código de barras');
  const corto = codigoCortoUnidad(u.numero);
  const malo = `${u.numero}-${(Number(corto.split('-')[1]) + 1) % 10}`;
  r = ok(await escanear(t, malo, {origen: 'manual'}));
  assert.deepEqual([r.result, r.reason], ['rechazo', 'El dígito verificador no coincide.']);
  r = ok(await escanear(t, corto, {origen: 'manual'}));
  assert.equal(r.result, 'inicio');

  r = ok(await escanear(t, 'UP-999999999999'));
  assert.deepEqual([r.result, r.reason], ['rechazo', 'No existe en este laboratorio.']);
  r = ok(await escanear(t, 'hola'));
  assert.deepEqual([r.result, r.reason], ['rechazo', 'Código no reconocido.']);
  assert.ok((await lecturas(t.deviceId)).some(f => f.source === 'manual' && f.result === 'inicio' && f.technician_staff_id === emp));
});

test('escaneo: el reintento con la misma clave no asienta otra lectura y la tablet revocada deja de valer', async () => {
  const u = await unidadNueva();
  const t = await tablet(u.station_id);
  const key = randomUUID();
  const a = ok(await escanear(t, 'GAF-EMP-01', {key}));
  const b = ok(await escanear(t, 'GAF-EMP-01', {key}));
  assert.deepEqual(b, a);
  assert.equal((await lecturas(t.deviceId)).length, 1);

  assert.equal((await http.post(S.tecnico, `/api/v1/produccion/dispositivos/${t.deviceId}/revocacion`, {motivo: 'Sin permiso'})).status, 403);
  ok(await http.post(S.admin, `/api/v1/produccion/dispositivos/${t.deviceId}/revocacion`, {motivo: 'Tablet extraviada (prueba)'}));
  const r = await escanear(t, u.code);
  assert.equal(r.status, 409);
  assert.equal(r.body.code, 'DISPOSITIVO_NO_REGISTRADO');
  assert.equal((await http.post(S.admin, `/api/v1/produccion/dispositivos/${t.deviceId}/revocacion`, {motivo: 'Otra vez'})).status, 404, 'revocar dos veces no aplica');
  await assert.rejects(owner.query('UPDATE station_devices SET active=true, revoked_at=NULL, revoked_by=NULL, revoke_reason=NULL WHERE laboratory_id=$1 AND id=$2',
    [lab, t.deviceId]), /TRANSICION_INVALIDA/, 'una tablet revocada no se reactiva');
  await assert.rejects(owner.query('DELETE FROM production_scans WHERE laboratory_id=$1 AND device_id=$2', [lab, t.deviceId]), 'la bitácora es de solo alta');
});

test('escaneo: la pantalla de la tablet lee su estado y el PIN se consulta sin exponerlo', async () => {
  const estado = (t, s = S.tecnico) => http.raw(s, {method: 'GET', url: '/api/v1/produccion/escaneo/estado',
    headers: t ? {cookie: `innovatech_session=${s.token}; innovatech_estacion=${t.token}`} : {}});
  let r = await estado(null);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body, {registered: false}, 'sin tablet registrada no es un error');
  assert.deepEqual((await estado({token: 'x'.repeat(43)})).body, {registered: false});

  const u = await unidadNueva();
  const t = await tablet(u.station_id, `Tablet estado ${sufijo}`);
  r = ok(await estado(t));
  assert.equal(r.registered, true);
  assert.equal(r.device, `Tablet estado ${sufijo}`);
  assert.equal(r.station.code, u.station_code);
  assert.equal(r.technician, null);
  assert.deepEqual(r.scans, []);

  ok(await escanear(t, 'GAF-EMP-01'));
  ok(await escanear(t, u.code));
  r = ok(await estado(t));
  const nombre = (await owner.query('SELECT display_name FROM staff_members WHERE laboratory_id=$1 AND id=$2', [lab, await empleado('EMP-01')])).rows[0].display_name;
  assert.equal(r.technician, nombre, 'el técnico activo es el del último gafete');
  assert.deepEqual(r.scans.map(x => x.result), ['inicio', 'gafete']);
  assert.equal(r.scans[0].unit_code, u.code);
  assert.equal((await http.get(S.admin, '/api/v1/produccion/escaneo/estado')).status, 200, 'cualquiera con produccion.operar lo consulta');

  ok(await http.post(S.admin, `/api/v1/produccion/dispositivos/${t.deviceId}/revocacion`, {motivo: 'Fin de la prueba de estado'}));
  assert.deepEqual(ok(await estado(t)), {registered: false}, 'la tablet revocada vuelve a la pantalla de registro');

  const emp = await empleado('EMP-03');
  let pin = ok(await http.get(S.admin, `/api/v1/personal/${emp}/pin`));
  assert.deepEqual(pin, {staff_id: emp, has_pin: false, revision: null});
  ok(await http.post(S.admin, `/api/v1/personal/${emp}/pin`, {pin: '730215', expected_revision: null}));
  pin = ok(await http.get(S.admin, `/api/v1/personal/${emp}/pin`));
  assert.deepEqual(pin, {staff_id: emp, has_pin: true, revision: '1'});
  assert.ok(!JSON.stringify(pin).includes('730215') && !JSON.stringify(pin).includes('scrypt'), 'ni el PIN ni su hash salen del servidor');
  assert.equal((await http.get(S.tecnico, `/api/v1/personal/${emp}/pin`)).status, 403);
  assert.equal((await http.get(S.admin, `/api/v1/personal/${randomUUID()}/pin`)).status, 404);
});

test('escaneo: si la estación siguiente está bloqueada por un equipo que la detiene, el escáner no fuerza y pide al supervisor (DEC-4)', async () => {
  const u = await unidadNueva();
  const t = await tablet(u.station_id);
  ok(await escanear(t, 'GAF-EMP-01'));
  assert.equal(ok(await escanear(t, u.code)).result, 'inicio');
  const sig = (await owner.query(`SELECT n.station_id FROM production_units pu JOIN route_nodes n ON (n.laboratory_id,n.route_id,n.version)=(pu.laboratory_id,pu.route_id,pu.route_version)
    WHERE pu.laboratory_id=$1 AND pu.id=$2 AND n.ordinal>pu.node_ordinal ORDER BY n.ordinal LIMIT 1`, [lab, u.id])).rows[0].station_id;
  const antes = (await owner.query('SELECT block_stops FROM stations WHERE laboratory_id=$1 AND id=$2', [lab, sig])).rows[0].block_stops;
  await owner.query('UPDATE stations SET block_stops=true,revision=revision+1 WHERE laboratory_id=$1 AND id=$2', [lab, sig]);
  const code = `ESC-${sufijo}-${++seq}`;
  const e = await http.post(S.admin, '/api/v1/equipos', {code, name: `Equipo escáner ${code} · SINTÉTICO`, type_code: 'fresadora', station_id: sig});
  assert.equal(e.status, 201, JSON.stringify(e.body));
  const b = await http.post(S.admin, `/api/v1/equipos/${e.body.equipment_id}/bloqueos`, {reason: 'Falla de prueba del escáner (SINTÉTICA)'});
  assert.equal(b.status, 201, JSON.stringify(b.body));
  try {
    await esperar(1100);
    const r = ok(await escanear(t, u.code));
    assert.equal(r.result, 'rechazo');
    assert.equal(r.reason, 'Estación bloqueada por equipo: pide a tu supervisor que la fuerce.');
    assert.equal((await unidad(u.id)).station_id, u.station_id, 'la UP no se movió');
  } finally {
    await owner.query(`UPDATE equipment_blocks SET released_at=clock_timestamp(),released_by=created_by,release_note='fin de la prueba',revision=revision+1 WHERE laboratory_id=$1 AND id=$2`, [lab, b.body.block_id]);
    await owner.query('UPDATE stations SET block_stops=$3,revision=revision+1 WHERE laboratory_id=$1 AND id=$2', [lab, sig, antes]);
  }
});
