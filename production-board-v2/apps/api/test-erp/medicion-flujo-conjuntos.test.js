import {test, after} from 'node:test';
import assert from 'node:assert/strict';
import {owner, config,USERS} from './helpers.js';
import {listaUnidades, MEDICION_FLUJO_SQL} from '../src/modulos/produccion.js';
after(async () => {await owner.end();});

test('las ventanas de eventos conservan la medición canónica por visita y por UP', async () => {
  const c = await owner.connect();
  try {
    await c.query('BEGIN READ ONLY');
    const actual = (await listaUnidades(c, config, 3650)).rows;
    assert.ok(actual.length > 0);
    const expected = new Map((await c.query(`SELECT pu.id,${MEDICION_FLUJO_SQL} AS medicion FROM production_units pu
      WHERE pu.laboratory_id=$1 AND pu.status IN ('en_flujo','lista','entregada')`, [config.labId])).rows.map(r => [r.id, r.medicion]));
    for (const u of actual) assert.deepEqual(u.flow_measure, expected.get(u.unit_id), u.code);
    await c.query('ROLLBACK');
  } finally {c.release();}
});

test('la medición elige el último inicio por secuencia, con fechas fuera de orden y entradas posteriores',async()=>{
 const c=await owner.connect();
 try{
  await c.query('BEGIN');
  const unit=(await c.query("SELECT id FROM production_units WHERE laboratory_id=$1 AND status='en_flujo' ORDER BY unit_number LIMIT 1",[config.labId])).rows[0];assert.ok(unit);
  const before=(await c.query(`SELECT ${MEDICION_FLUJO_SQL} AS m FROM production_units pu WHERE laboratory_id=$1 AND id=$2`,[config.labId,unit.id])).rows[0].m;
  await c.query(`INSERT INTO production_unit_events(laboratory_id,id,unit_id,seq,type,at,actor_id)
   SELECT $1,gen_random_uuid(),$2,b.seq+v.n,v.type,('2026-10-01T00:00:00Z'::timestamptz+v.hour*interval '1 hour'),$3
   FROM (SELECT coalesce(max(seq),0) AS seq FROM production_unit_events WHERE laboratory_id=$1 AND unit_id=$2) b
   CROSS JOIN (VALUES (1,'entrada',10),(2,'inicio',12),(3,'inicio',11),(4,'salida',13),
     (5,'entrada',14),(6,'salida',16),(7,'inicio',17),(8,'entrada',18),(9,'salida',19),
     (10,'entrada',20),(11,'inicio',21),(12,'salida',22)) v(n,type,hour) ORDER BY v.n`,[config.labId,unit.id,USERS.admin]);
  const expected=(await c.query(`SELECT ${MEDICION_FLUJO_SQL} AS m FROM production_units pu WHERE laboratory_id=$1 AND id=$2`,[config.labId,unit.id])).rows[0].m;
  assert.equal(expected.visits,before.visits+4);assert.equal(expected.visits_started,before.visits_started+2);
  assert.equal(Number(expected.process_seconds)-Number(before.process_seconds),10800);
  for(const days of [0,30,3650]){
   const actual=(await listaUnidades(c,config,days)).rows.find(r=>r.unit_id===unit.id);
   assert.deepEqual(actual.flow_measure,expected);
  }
 }finally{await c.query('ROLLBACK');c.release();}
});

test('las líneas D20 se usan solo con validez y privilegios; de otro modo se conserva el cálculo directo',async()=>{
 const c=await owner.connect();
 try{
  await c.query('BEGIN');
  assert.equal((await c.query('SELECT health_material_valid($1) AS v',[config.labId])).rows[0].v,true);
  const baseline=(await listaUnidades(c,config,3650)).rows;
  await c.query('SAVEPOINT permisos');await c.query('REVOKE SELECT ON health_material_facts FROM innovatech_api');
  await c.query("SELECT set_config('innovatech.laboratory_id',$1,true)",[config.labId]);
  await c.query('SET LOCAL ROLE innovatech_api');
  assert.deepEqual((await listaUnidades(c,config,3650)).rows,baseline);
  await c.query('ROLLBACK TO SAVEPOINT permisos');
  await c.query('ALTER TABLE stock_reservations DISABLE TRIGGER health_material_changed');
  assert.equal((await c.query('SELECT health_material_valid($1) AS v',[config.labId])).rows[0].v,false);
  await c.query('DELETE FROM health_material_facts WHERE laboratory_id=$1',[config.labId]);
  assert.deepEqual((await listaUnidades(c,config,3650)).rows,baseline);
 }finally{await c.query('ROLLBACK');c.release();}
});
