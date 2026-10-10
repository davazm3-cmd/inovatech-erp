import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner, config, nuevaApp, cliente, sesion} from './helpers.js';
import {exigirBaseDePrueba} from '../../../dev/erp/volumen/comun.mjs';

let app, http, admin;
const inserted=Array.from({length:6},()=>randomUUID());
before(async () => {
  await exigirBaseDePrueba(owner,config.db.database);
  app=await nuevaApp();http=cliente(app);admin=await sesion('admin');
  const c=await owner.connect();
  try {
    // Anomalías explícitas para Salud: solamente en la base marcada del arnés.
    await c.query('BEGIN');await c.query('SET LOCAL session_replication_role=replica');
    await c.query(`WITH unidad AS (SELECT pu.id,pu.station_id,pu.node_ordinal,coalesce(max(e.seq),0) AS ultima
      FROM production_units pu LEFT JOIN production_unit_events e ON (e.laboratory_id,e.unit_id)=(pu.laboratory_id,pu.id)
      WHERE pu.laboratory_id=$1 GROUP BY pu.laboratory_id,pu.id ORDER BY pu.id LIMIT 1)
      INSERT INTO production_unit_events(laboratory_id,id,unit_id,seq,type,from_node,from_station_id,actor_id,at)
      SELECT $1,x.id,u.id,u.ultima+x.n,'salida',u.node_ordinal,u.station_id,$3,
        clock_timestamp()+x.n*interval '1 second' FROM unidad u,unnest($2::uuid[]) WITH ORDINALITY x(id,n)`,[config.labId,inserted,admin.user]);
    await c.query('COMMIT');
  }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
});
after(async () => {
  await app?.close();const c=await owner.connect();
  try {
    await c.query('BEGIN');await c.query('SET LOCAL session_replication_role=replica');
    await c.query('DELETE FROM production_unit_events WHERE laboratory_id=$1 AND id=ANY($2::uuid[])',[config.labId,inserted]);
    await c.query('COMMIT');
  }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();await owner.end();}
});

test('Salud cuenta todos los pasos incompletos y muestra como máximo cinco ejemplos válidos', async () => {
  const eventos=(await owner.query(`SELECT e.at,pu.code||' · '||s.label AS ref,e.technician_staff_id,
    public.origen_sin_destajo(e.data) AS origen,pp.id IS NOT NULL AS participacion
    FROM production_unit_events e JOIN production_units pu ON (pu.laboratory_id,pu.id)=(e.laboratory_id,e.unit_id)
    JOIN stations s ON (s.laboratory_id,s.id)=(e.laboratory_id,e.from_station_id)
    LEFT JOIN piecework_participations pp ON (pp.laboratory_id,pp.source_event_id)=(e.laboratory_id,e.id)
    WHERE e.laboratory_id=$1 AND e.type='salida' ORDER BY e.at DESC`,[config.labId])).rows;
  const result=await http.get(admin,'/api/v1/inteligencia/salud');
  assert.equal(result.status,200,JSON.stringify(result.body));
  for(const [id,esperados] of [
    ['salidas_sin_tecnico',eventos.filter(e=>e.technician_staff_id===null)],
    ['salidas_sin_participacion',eventos.filter(e=>e.origen===null&&!e.participacion)],
  ]) {
    assert.ok(esperados.length>5,`${id}: fixture con más de cinco registros`);
    const row=result.body.brechas.find(x=>x.id===id);
    assert.equal(row.conteo,esperados.length);
    assert.equal(row.ejemplos.length,5);
    assert.deepEqual(row.ejemplos,esperados.slice(0,5).map(e=>e.ref));
  }
  assert.ok(!JSON.stringify(result.body).includes('conteoSql'),'la consulta interna no sale en la respuesta');
});
