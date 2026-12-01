import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner, sesion, nuevaApp, cliente, capturarOrden, config} from './helpers.js';

// DEC-4 (David, 2026-11-30, DV-1130-08): un equipo bloqueado impide que entren piezas a su estación; quien tiene
// `produccion.supervisar` puede forzar la entrada con un motivo que queda en la bitácora. PostgreSQL real.
let app, http;
const S = {};
const lab = config.labId;
const bloqueos = [];
const ajustes = new Map(); // estación → valor original de block_stops, para dejar la base como estaba
before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  for (const u of ['admin', 'coordinador', 'tecnico', 'recepcion', 'calidad']) S[u] = await sesion(u);
});
after(async () => {
  try {
    // Deja la base como estaba: ningún bloqueo vigente ni ajuste de estación de esta prueba (otras suites comparten la base).
    for (const [id, valor] of ajustes) await owner.query('UPDATE stations SET block_stops=$3,revision=revision+1 WHERE laboratory_id=$1 AND id=$2', [lab, id, valor]);
    for (const id of bloqueos) {
      await owner.query(`UPDATE equipment_blocks SET released_at=clock_timestamp(),released_by=created_by,release_note='fin de la prueba',revision=revision+1
        WHERE laboratory_id=$1 AND id=$2 AND released_at IS NULL`, [lab, id]);
    }
  } finally {if (app) await app.close(); await owner.end();}
});

async function unidadNueva() {
  const {orderId} = await capturarOrden(http, S.recepcion, {customerCode: 'CLN-001', variant: 'Corona de zirconio · EJEMPLO'});
  const d = (await http.get(S.coordinador, `/api/v1/tablero/ordenes/${orderId}`)).body;
  const q = await http.get(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/cotizacion`);
  const a = await http.post(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/aprobacion`,
    {expected_revision: d.revision, priority: 'alta', committed_due_date: q.body.suggested_committed_due_date, incorporar: true});
  assert.equal(a.status, 200, JSON.stringify(a.body));
  const u = (await owner.query('SELECT id,revision::text AS revision,route_id,route_version,node_ordinal FROM production_units WHERE laboratory_id=$1 AND order_id=$2',
    [lab, orderId])).rows[0];
  return u;
}
async function nodos(u) {
  return (await owner.query(`SELECT n.ordinal,n.station_id,s.code FROM route_nodes n JOIN stations s ON (s.laboratory_id,s.id)=(n.laboratory_id,n.station_id)
    WHERE n.laboratory_id=$1 AND n.route_id=$2 AND n.version=$3 ORDER BY n.ordinal`, [lab, u.route_id, u.route_version])).rows;
}
// DEC-4 (D, 2026-12-01): el bloqueo solo detiene a la estación configurada «Detiene» (true); NULL y «Solo avisa» (false) no.
async function fijar(stationId, valor) {
  if (!ajustes.has(stationId)) ajustes.set(stationId, (await owner.query('SELECT block_stops FROM stations WHERE laboratory_id=$1 AND id=$2', [lab, stationId])).rows[0].block_stops);
  await owner.query('UPDATE stations SET block_stops=$3,revision=revision+1 WHERE laboratory_id=$1 AND id=$2', [lab, stationId, valor]);
}
async function bloquear(stationId, {detiene = true, extra = {}} = {}) {
  // Cada caso parte sin bloqueos vigentes de esta prueba.
  for (const id of bloqueos) {
    await owner.query(`UPDATE equipment_blocks SET released_at=clock_timestamp(),released_by=created_by,release_note='fin del caso',revision=revision+1
      WHERE laboratory_id=$1 AND id=$2 AND released_at IS NULL`, [lab, id]);
  }
  if (detiene !== undefined) await fijar(stationId, detiene);
  const code = `DEC4-${randomUUID().slice(0, 6).toUpperCase()}`;
  const e = await http.post(S.admin, '/api/v1/equipos', {code, name: `Equipo de prueba ${code} · SINTÉTICO`, type_code: 'fresadora', station_id: stationId});
  assert.equal(e.status, 201, JSON.stringify(e.body));
  const b = await http.post(S.admin, `/api/v1/equipos/${e.body.equipment_id}/bloqueos`, {reason: 'Falla de prueba DEC-4 (SINTÉTICA)', ...extra});
  assert.equal(b.status, 201, JSON.stringify(b.body));
  bloqueos.push(b.body.block_id);
  return {blockId: b.body.block_id, blockCode: b.body.block_code, equipo: code};
}
const unidad = async (id) => (await owner.query('SELECT revision::text AS revision,node_ordinal,station_id FROM production_units WHERE laboratory_id=$1 AND id=$2', [lab, id])).rows[0];

test('DEC-4: la estación con equipo bloqueado rechaza la entrada; sin permiso 403, sin motivo 422, con ambos avanza y queda en la bitácora', async () => {
  const u = await unidadNueva();
  const ruta = await nodos(u);
  const destino = ruta.find(n => n.ordinal > u.node_ordinal);
  const bl = await bloquear(destino.station_id);
  const url = `/api/v1/produccion/unidades/${u.id}/avance`;
  let rev = (await unidad(u.id)).revision;

  // Sin forzar: 409 y la UP no se mueve.
  let r = await http.post(S.tecnico, url, {expected_revision: rev});
  assert.equal(r.status, 409, JSON.stringify(r.body));
  assert.equal(r.body.code, 'ESTACION_BLOQUEADA');
  assert.equal((await unidad(u.id)).node_ordinal, u.node_ordinal);

  // Sin produccion.supervisar: 403 aunque traiga motivo.
  r = await http.post(S.tecnico, url, {expected_revision: rev, forzar_bloqueo: 'Lo necesito ya'});
  assert.equal(r.status, 403, JSON.stringify(r.body));
  assert.equal((await unidad(u.id)).node_ordinal, u.node_ordinal);

  // Con permiso pero sin motivo (vacío o solo espacios): 422.
  for (const motivo of ['', '   ']) {
    r = await http.post(S.coordinador, url, {expected_revision: rev, forzar_bloqueo: motivo});
    assert.equal(r.status, 422, JSON.stringify(r.body));
  }
  assert.equal((await unidad(u.id)).node_ordinal, u.node_ordinal);
  assert.equal((await owner.query(`SELECT count(*)::int AS n FROM production_unit_events WHERE laboratory_id=$1 AND unit_id=$2 AND data->>'origen'='bloqueo_forzado'`, [lab, u.id])).rows[0].n, 0);

  // Con permiso y motivo: avanza y deja constancia (evento de la UP, historial de la orden y auditoría).
  r = await http.post(S.coordinador, url, {expected_revision: rev, forzar_bloqueo: '  Pieza urgente; se trabaja con otra máquina  '});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const despues = await unidad(u.id);
  assert.equal(despues.node_ordinal, destino.ordinal);
  const ev = (await owner.query(`SELECT type,cause,actor_id,at,data,to_station_id FROM production_unit_events WHERE laboratory_id=$1 AND unit_id=$2 AND data->>'origen'='bloqueo_forzado'`, [lab, u.id])).rows;
  assert.equal(ev.length, 1);
  assert.equal(ev[0].type, 'excepcion');
  assert.equal(ev[0].cause, 'Pieza urgente; se trabaja con otra máquina');
  assert.equal(ev[0].actor_id, 'a0000000-0000-4000-8000-000000000002');
  assert.equal(ev[0].data.bloqueo, bl.blockCode);
  assert.equal(ev[0].data.equipo, bl.equipo);
  assert.ok(ev[0].at);
  const aud = (await owner.query(`SELECT actor_id,data FROM audit_entries WHERE laboratory_id=$1 AND entity_id=$2 AND action='bloqueo_forzado'`, [lab, u.id])).rows;
  assert.equal(aud.length, 1);
  assert.equal(aud[0].data.motivo, 'Pieza urgente; se trabaja con otra máquina');
  assert.equal((await owner.query(`SELECT count(*)::int AS n FROM order_events WHERE laboratory_id=$1 AND unit_id=$2 AND type='up_bloqueo_forzado'`, [lab, u.id])).rows[0].n, 1);

  // La UP que ya está dentro sigue su camino sin forzar; regresar a la estación bloqueada exige forzar otra vez (supervisor).
  rev = despues.revision;
  const siguiente = ruta.find(n => n.ordinal > destino.ordinal);
  assert.ok(siguiente && siguiente.station_id !== destino.station_id, 'la ruta tiene una estación distinta después de la bloqueada');
  r = await http.post(S.tecnico, url, {expected_revision: rev});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  rev = r.body.revision;
  const reg = `/api/v1/produccion/unidades/${u.id}/regreso`;
  const cuerpo = {expected_revision: rev, to_node: destino.ordinal, tipo: 'retorno-operativo', causa: 'Prueba de regreso DEC-4'};
  r = await http.post(S.coordinador, reg, cuerpo);
  assert.equal(r.status, 409, JSON.stringify(r.body));
  assert.equal(r.body.code, 'ESTACION_BLOQUEADA');
  // Regreso con forzar_bloqueo y sin produccion.supervisar: 403 (el técnico opera, no supervisa).
  r = await http.post(S.tecnico, reg, {...cuerpo, forzar_bloqueo: 'Lo necesito ya'});
  assert.equal(r.status, 403, JSON.stringify(r.body));
  r = await http.post(S.coordinador, reg, {...cuerpo, forzar_bloqueo: 'Se reprocesa con la otra máquina'});
  assert.equal(r.status, 200, JSON.stringify(r.body));

  // Liberado el bloqueo, la estación vuelve a recibir piezas sin forzar.
  await owner.query(`UPDATE equipment_blocks SET released_at=clock_timestamp(),released_by=created_by,release_note='liberado en la prueba',revision=revision+1 WHERE laboratory_id=$1 AND id=$2`, [lab, bl.blockId]);
  const v = await unidadNueva();
  r = await http.post(S.tecnico, `/api/v1/produccion/unidades/${v.id}/avance`, {expected_revision: (await unidad(v.id)).revision});
  assert.equal(r.status, 200, JSON.stringify(r.body));
});

test('DEC-4: el adelanto a una estación bloqueada da 409 sin forzar, 422 sin motivo y avanza con motivo', async () => {
  const u = await unidadNueva();
  const ruta = await nodos(u);
  const destino = ruta.find(n => n.ordinal > u.node_ordinal + 1 && n.station_id !== u.station_id);
  assert.ok(destino, 'la ruta tiene un destino para adelantar');
  const bl = await bloquear(destino.station_id);
  const url = `/api/v1/produccion/unidades/${u.id}/adelanto`;
  const rev = (await unidad(u.id)).revision;
  const cuerpo = {expected_revision: rev, to_node: destino.ordinal, motivo: 'Adelanto de prueba DEC-4'};
  let r = await http.post(S.coordinador, url, cuerpo);
  assert.equal(r.status, 409, JSON.stringify(r.body));
  assert.equal(r.body.code, 'ESTACION_BLOQUEADA');
  r = await http.post(S.coordinador, url, {...cuerpo, forzar_bloqueo: '   '});
  assert.equal(r.status, 422, JSON.stringify(r.body));
  assert.equal((await unidad(u.id)).node_ordinal, u.node_ordinal);
  r = await http.post(S.coordinador, url, {...cuerpo, forzar_bloqueo: 'Se adelanta con la otra máquina'});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal((await unidad(u.id)).node_ordinal, destino.ordinal);
  const ev = (await owner.query(`SELECT cause,data FROM production_unit_events WHERE laboratory_id=$1 AND unit_id=$2 AND data->>'origen'='bloqueo_forzado'`, [lab, u.id])).rows;
  assert.equal(ev.length, 1);
  assert.equal(ev[0].cause, 'Se adelanta con la otra máquina');
  assert.equal(ev[0].data.bloqueo, bl.blockCode);
});

test('DEC-4: un bloqueo programado a futuro o ya vencido no detiene la estación', async () => {
  const hora = h => new Date(Date.now() + h * 3600e3).toISOString();
  for (const [nombre, extra] of [['programado', {starts_at: hora(24)}], ['vencido', {ends_at: new Date(Date.now() + 1500).toISOString()}]]) {
    const u = await unidadNueva();
    const destino = (await nodos(u)).find(n => n.ordinal > u.node_ordinal);
    await bloquear(destino.station_id, {extra});
    if (nombre === 'vencido') await new Promise(r => setTimeout(r, 1800)); // la API solo registra vigencias futuras: se espera a que venza
    const r = await http.post(S.tecnico, `/api/v1/produccion/unidades/${u.id}/avance`, {expected_revision: (await unidad(u.id)).revision});
    assert.equal(r.status, 200, `${nombre}: ${JSON.stringify(r.body)}`);
    assert.equal((await unidad(u.id)).node_ordinal, destino.ordinal, nombre);
  }
});

test('DEC-4 (D): solo detiene la estación configurada «Detiene»; «Solo avisa» y sin elegir (NULL) dejan pasar, y el ajuste se edita con la API', async () => {
  for (const [valor, detiene] of [[false, false], [null, false], [true, true]]) {
    const u = await unidadNueva();
    const destino = (await nodos(u)).find(n => n.ordinal > u.node_ordinal);
    await bloquear(destino.station_id, {detiene: valor});
    const r = await http.post(S.tecnico, `/api/v1/produccion/unidades/${u.id}/avance`, {expected_revision: (await unidad(u.id)).revision});
    if (detiene) { assert.equal(r.status, 409, JSON.stringify(r.body)); assert.equal(r.body.code, 'ESTACION_BLOQUEADA'); }
    else { assert.equal(r.status, 200, `${valor}: ${JSON.stringify(r.body)}`); assert.equal((await unidad(u.id)).node_ordinal, destino.ordinal); }
  }
  // Configuración elige el valor por la API de estaciones y la lectura lo devuelve (NULL = sin elegir).
  const est = (await http.get(S.admin, '/api/v1/produccion/estaciones')).body.stations.find(x => x.block_stops === null);
  assert.ok(est, 'hay una estación sin elegir (la semilla deja las demás en NULL)');
  await fijar(est.id, null);
  const filaEst = async () => (await owner.query('SELECT block_stops,revision::text AS r FROM stations WHERE laboratory_id=$1 AND id=$2', [lab, est.id])).rows[0];
  const ruta = `/api/v1/produccion/estaciones/${est.id}`;
  // Sin permiso de configuración (tecnico): 403 y la columna no cambia.
  let r = await http.post(S.tecnico, ruta, {expected_revision: (await filaEst()).r, block_stops: true});
  assert.equal(r.status, 403, JSON.stringify(r.body));
  assert.equal((await filaEst()).block_stops, null);
  // Un valor que no es booleano es inválido: el esquema estricto responde 400 DATOS_INVALIDOS (formato de solicitud) y no toca la columna.
  r = await http.post(S.admin, ruta, {expected_revision: (await filaEst()).r, block_stops: 'si'});
  assert.equal(r.status, 400, JSON.stringify(r.body));
  assert.equal((await filaEst()).block_stops, null);
  r = await http.post(S.admin, ruta, {expected_revision: (await filaEst()).r, block_stops: false});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal((await filaEst()).block_stops, false);
});

// Calidad: la UP llega a la estación de Calidad y de ahí a la siguiente (Entrega).
async function ordenEnCalidad(etiqueta) {
  const {orderId} = await capturarOrden(http, S.recepcion, {customerCode: 'CLN-003', variant: 'Rebase de prótesis · EJEMPLO', patient: `${etiqueta} · SINTÉTICO`});
  const detalle = async () => (await http.get(S.coordinador, `/api/v1/tablero/ordenes/${orderId}`)).body;
  const d = await detalle();
  const q = (await http.get(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/cotizacion`)).body;
  const ap = await http.post(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/aprobacion`, {expected_revision: d.revision, priority: 'normal', committed_due_date: q.suggested_committed_due_date, incorporar: true});
  assert.equal(ap.status, 200, JSON.stringify(ap.body));
  let unit = (await detalle()).units[0];
  for (let i = 0; i < 20 && unit.station_kind !== 'calidad'; i++) {
    const r = await http.post(S.tecnico, `/api/v1/produccion/unidades/${unit.id}/avance`, {expected_revision: unit.revision});
    assert.equal(r.status, 200, JSON.stringify(r.body));
    unit = (await detalle()).units[0];
  }
  assert.equal(unit.station_kind, 'calidad');
  return {orderId, unit, detalle};
}
async function inspeccionar(unit, outcome) {
  const checklist = (await http.get(S.calidad, '/api/v1/calidad/checklists')).body.items[0];
  const results = checklist.items.map(i => ({item_id: i.id, ...(i.type === 'check' ? {checked: true} : {value: 'ok'})}));
  const cuerpo = {expected_revision: unit.revision, checklist_id: checklist.id, checklist_version: checklist.current_version, results, outcome};
  if (outcome === 'aprobada') cuerpo.materials_justification = 'Sin material pendiente (prueba)';
  else cuerpo.nc = {severity: 'mayor', category_code: 'ajuste', description: 'Ajuste insuficiente (prueba)'};
  return http.post(S.calidad, `/api/v1/calidad/unidades/${unit.id}/inspeccion`, cuerpo);
}

test('DEC-4 (C): Calidad aprueba y la estación siguiente está bloqueada: la inspección queda aprobada, la UP no se mueve y no hay 503', async () => {
  const {unit, detalle} = await ordenEnCalidad('DEC4 calidad aprueba');
  const siguiente = (await nodos({route_id: (await owner.query('SELECT route_id,route_version FROM production_units WHERE laboratory_id=$1 AND id=$2', [lab, unit.id])).rows[0].route_id,
    route_version: (await owner.query('SELECT route_version FROM production_units WHERE laboratory_id=$1 AND id=$2', [lab, unit.id])).rows[0].route_version})).find(n => n.ordinal > unit.node_ordinal);
  await bloquear(siguiente.station_id);
  const r = await inspeccionar(unit, 'aprobada');
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const f = (await owner.query('SELECT quality_status,node_ordinal FROM production_units WHERE laboratory_id=$1 AND id=$2', [lab, unit.id])).rows[0];
  assert.equal(f.quality_status, 'aprobada');
  assert.equal(f.node_ordinal, unit.node_ordinal, 'la UP no se movió');
  assert.equal(r.body.station, 'calidad');
  assert.equal((await detalle()).units[0].quality_status, 'aprobada');
});

test('DEC-4 (A): el retrabajo de Calidad a una estación bloqueada exige forzar (produccion.supervisar) y con motivo regresa la UP', async () => {
  const {unit, detalle} = await ordenEnCalidad('DEC4 retrabajo');
  const rt = (await owner.query('SELECT route_id,route_version FROM production_units WHERE laboratory_id=$1 AND id=$2', [lab, unit.id])).rows[0];
  const destino = (await nodos(rt)).find(n => n.ordinal < unit.node_ordinal && n.ordinal > 1);
  assert.ok(destino, 'hay un paso anterior para el retrabajo');
  const bl = await bloquear(destino.station_id);
  let r = await inspeccionar(unit, 'rechazada');
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const u2 = (await detalle()).units[0];
  const nc = (await http.get(S.calidad, `/api/v1/calidad/no-conformidades?unit_id=${unit.id}`)).body.items[0];
  const cuerpo = {unit_id: unit.id, expected_revision: u2.revision, nonconformity_id: nc.id, origin: 'no-conformidad', reason: 'Retrabajo de prueba DEC-4', to_node: destino.ordinal};
  r = await http.post(S.calidad, '/api/v1/calidad/retrabajos', cuerpo);
  assert.equal(r.status, 409, JSON.stringify(r.body));
  assert.equal(r.body.code, 'ESTACION_BLOQUEADA');
  r = await http.post(S.calidad, '/api/v1/calidad/retrabajos', {...cuerpo, forzar_bloqueo: 'Lo necesito ya'});
  assert.equal(r.status, 403, JSON.stringify(r.body));
  r = await http.post(S.admin, '/api/v1/calidad/retrabajos', {...cuerpo, forzar_bloqueo: '  '});
  assert.equal(r.status, 422, JSON.stringify(r.body));
  r = await http.post(S.admin, '/api/v1/calidad/retrabajos', {...cuerpo, forzar_bloqueo: 'Se rehace con la otra máquina'});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal((await unidad(unit.id)).node_ordinal, destino.ordinal);
  assert.equal((await owner.query(`SELECT count(*)::int AS n FROM production_unit_events WHERE laboratory_id=$1 AND unit_id=$2 AND data->>'bloqueo'=$3`, [lab, unit.id, bl.blockCode])).rows[0].n, 1);
});
