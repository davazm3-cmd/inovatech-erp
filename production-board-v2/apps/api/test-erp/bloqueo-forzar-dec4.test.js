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
before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  for (const u of ['admin', 'coordinador', 'tecnico', 'recepcion']) S[u] = await sesion(u);
});
after(async () => {
  try {
    // Deja la base como estaba: ningún bloqueo vigente de esta prueba (otras suites comparten la base).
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
async function bloquear(stationId) {
  const code = `DEC4-${randomUUID().slice(0, 6).toUpperCase()}`;
  const e = await http.post(S.admin, '/api/v1/equipos', {code, name: `Equipo de prueba ${code} · SINTÉTICO`, type_code: 'fresadora', station_id: stationId});
  assert.equal(e.status, 201, JSON.stringify(e.body));
  const b = await http.post(S.admin, `/api/v1/equipos/${e.body.equipment_id}/bloqueos`, {reason: 'Falla de prueba DEC-4 (SINTÉTICA)'});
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
  if (siguiente && siguiente.station_id !== destino.station_id) {
    r = await http.post(S.tecnico, url, {expected_revision: rev});
    assert.equal(r.status, 200, JSON.stringify(r.body));
    rev = r.body.revision;
    const reg = `/api/v1/produccion/unidades/${u.id}/regreso`;
    const cuerpo = {expected_revision: rev, to_node: destino.ordinal, tipo: 'retorno-operativo', causa: 'Prueba de regreso DEC-4'};
    r = await http.post(S.coordinador, reg, cuerpo);
    assert.equal(r.status, 409, JSON.stringify(r.body));
    assert.equal(r.body.code, 'ESTACION_BLOQUEADA');
    r = await http.post(S.coordinador, reg, {...cuerpo, forzar_bloqueo: 'Se reprocesa con la otra máquina'});
    assert.equal(r.status, 200, JSON.stringify(r.body));
  }

  // Liberado el bloqueo, la estación vuelve a recibir piezas sin forzar.
  await owner.query(`UPDATE equipment_blocks SET released_at=clock_timestamp(),released_by=created_by,release_note='liberado en la prueba',revision=revision+1 WHERE laboratory_id=$1 AND id=$2`, [lab, bl.blockId]);
  const v = await unidadNueva();
  r = await http.post(S.tecnico, `/api/v1/produccion/unidades/${v.id}/avance`, {expected_revision: (await unidad(v.id)).revision});
  assert.equal(r.status, 200, JSON.stringify(r.body));
});
