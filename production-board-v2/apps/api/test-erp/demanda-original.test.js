import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {owner,config,nuevaApp,cliente,sesion,capturarOrden,USERS} from './helpers.js';
import {demandaOriginalValida} from '../src/dominio/demanda-original.js';
import {poolRuntime} from '../src/conexiones.js';

let app,http,admin,reception,runtime;
const lab=config.labId;
before(async()=>{app=await nuevaApp();http=cliente(app);admin=await sesion('admin');reception=await sesion('recepcion');runtime=poolRuntime(config);});
after(async()=>{try{await app.close();}finally{await runtime.end();await owner.end();}});

// Independiente de la nueva función/proyección: último snapshot completo por
// orden/trabajo, ninguna resolución. Igual selección y MAX(TEXT) del SQL anterior.
const LEGACY=`WITH demanda AS(
 SELECT DISTINCT ON(e.order_id,d->>'work_id') e.order_id,d
 FROM business_events e CROSS JOIN LATERAL jsonb_array_elements(
  CASE WHEN jsonb_typeof(e.content->'demand')='array' THEN e.content->'demand' ELSE '[]'::jsonb END)d
 WHERE e.laboratory_id=$1 AND e.type='orden_enviada' AND(e.content->>'origin') IS DISTINCT FROM 'material_adicional'
 ORDER BY e.order_id,d->>'work_id',e.sequence DESC)
 SELECT w.id AS work_id,(l->>'sku_id')::uuid AS sku_id,max(l->>'route_node') AS route_node
 FROM works w JOIN demanda d ON d.order_id=w.order_id AND d.d->>'work_id'=w.id::text
 CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(d.d->'lines')='array' THEN d.d->'lines' ELSE '[]'::jsonb END
  ||CASE WHEN jsonb_typeof(d.d->'material_coverage')='array' THEN d.d->'material_coverage' ELSE '[]'::jsonb END)l
 WHERE w.laboratory_id=$1 AND l->>'sku_id' IS NOT NULL GROUP BY w.id,(l->>'sku_id')::uuid`;
async function equalOracle(c){
 const {rows}=await c.query(`WITH expected AS(${LEGACY}),actual AS(SELECT work_id,sku_id,route_node FROM inventory_demand_original_pairs WHERE laboratory_id=$1)
 SELECT * FROM(SELECT * FROM expected EXCEPT ALL SELECT * FROM actual)x
 UNION ALL SELECT * FROM(SELECT * FROM actual EXCEPT ALL SELECT * FROM expected)y`,[lab]);
 assert.deepEqual(rows,[]);
 assert.equal((await c.query('SELECT inventory_demand_original_valid($1) AS v',[lab])).rows[0].v,true);
}
async function fixture(){
 const order=await capturarOrden(http,reception,{works:[{variant:'Corona de zirconio · EJEMPLO',quantity:'2'}]});
 const event=(await owner.query("SELECT id,content FROM business_events WHERE laboratory_id=$1 AND order_id=$2 AND type='orden_enviada' ORDER BY sequence DESC LIMIT 1",[lab,order.orderId])).rows[0];
 const index=event.content.demand.findIndex(d=>d.work_id===order.workIds[0]&&d.lines?.length);
 assert.ok(index>=0);return {...order,event,index};
}
const copyEvent=(c,f,field,value,origin=null)=>c.query(`INSERT INTO business_events(laboratory_id,id,order_id,actor_id,operation_id,type,revision,schema_version,content)
 SELECT laboratory_id,gen_random_uuid(),order_id,actor_id,operation_id,type,revision,schema_version,
 CASE WHEN $5::text IS NULL THEN jsonb_set(content,$3::text[],to_jsonb($4::text)) ELSE
  jsonb_set(jsonb_set(content,$3::text[],to_jsonb($4::text)),'{origin}',to_jsonb($5::text)) END
 FROM business_events WHERE laboratory_id=$1 AND id=$2 RETURNING id`,[lab,f.event.id,`{demand,${f.index},lines,0,${field}}`,value,origin]);

// LIS-30: `calculado_en` es la hora de la foto de Diferencias, no un dato de la lista.
const sinHora=({calculado_en:_h,...resto})=>resto;
test('099: todas las claves/nodos coinciden con snapshots independientes, misma RR',async()=>{
 const c=await owner.connect();try{await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');await equalOracle(c);}
 finally{await c.query('ROLLBACK');c.release();}
});

test('099: alta/corrección atómica, savepoint y rollback conservan claves originales',async()=>{
 const f=await fixture(),before=(await owner.query('SELECT * FROM inventory_demand_original_pairs WHERE laboratory_id=$1 AND work_id=$2 ORDER BY sku_id',[lab,f.workIds[0]])).rows;
 assert.ok(before.length);
 for(const mode of ['rollback','savepoint','replica']){
  const c=await owner.connect();try{
   await c.query('BEGIN');if(mode==='savepoint')await c.query('SAVEPOINT negocio');
   if(mode==='replica')await c.query('SET LOCAL session_replication_role=replica');
   const id=(await copyEvent(c,f,'route_node','ZZ-SINTETICO-NODO')).rows[0].id;
   const header=(await c.query('SELECT event_id FROM inventory_demand_original_headers WHERE laboratory_id=$1 AND work_id=$2',[lab,f.workIds[0]])).rows[0];
   if(mode==='replica'){
    assert.equal(header.event_id,f.event.id,'081 conserva su modo original; no se impone otra regla de importación');
    assert.equal((await c.query('SELECT inventory_demand_original_valid($1) AS v',[lab])).rows[0].v,false);
    assert.ok((await c.query(LEGACY,[lab])).rows.some(r=>r.work_id===f.workIds[0]&&r.route_node==='ZZ-SINTETICO-NODO'));
   }else{assert.equal(header.event_id,id);await equalOracle(c);}
   assert.deepEqual((await owner.query('SELECT * FROM inventory_demand_original_pairs WHERE laboratory_id=$1 AND work_id=$2 ORDER BY sku_id',[lab,f.workIds[0]])).rows,before);
   if(mode==='savepoint'){await c.query('ROLLBACK TO SAVEPOINT negocio');await equalOracle(c);}
  }finally{await c.query('ROLLBACK');c.release();}
 }
 assert.deepEqual((await owner.query('SELECT * FROM inventory_demand_original_pairs WHERE laboratory_id=$1 AND work_id=$2 ORDER BY sku_id',[lab,f.workIds[0]])).rows,before);
});

test('099: lector RR conserva snapshot anterior tras captura confirmada por otra sesión',async()=>{
 const reader=await runtime.connect();let fresh;
 const allPairs=c=>c.query('SELECT * FROM inventory_demand_original_pairs WHERE laboratory_id=$1 ORDER BY work_id,sku_id',[lab]).then(r=>r.rows);
 try{
  await reader.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  const before=await allPairs(reader);assert.equal(await demandaOriginalValida(reader,lab),true);
  // Otra sesión real evita serialización incidental por la fila de sessions.
  const writer=await sesion('recepcion');
  const order=await capturarOrden(http,writer,{patient:'Snapshot concurrente · SINTETICO',works:[{variant:'Corona de zirconio · EJEMPLO',quantity:'2'}]});
  assert.deepEqual(await allPairs(reader),before,'Una lectura ya abierta no recibe la captura posterior');
  assert.equal(await demandaOriginalValida(reader,lab),true,'La guarda pertenece a la misma instantánea antigua');
  fresh=await runtime.connect();await fresh.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  const after=await allPairs(fresh);
  assert.ok(after.some(r=>order.workIds.includes(r.work_id)),'Un lector nuevo recibe las claves confirmadas');
  assert.deepEqual(after.filter(r=>!order.workIds.includes(r.work_id)),before);
  assert.equal(await demandaOriginalValida(fresh,lab),true);
  await equalOracle(fresh);
 }finally{try{await reader.query('ROLLBACK');}finally{reader.release();if(fresh){try{await fresh.query('ROLLBACK');}finally{fresh.release();}}}}
});

test('099: resolución sustituye demanda tipada pero no SKU/nodo original; adicional no sustituye',async()=>{
 const f=await fixture(),c=await owner.connect();try{
  await c.query('BEGIN');
  const original=f.event.content.demand[f.index].lines[0].sku_id;
  const sku=(await c.query('SELECT id FROM skus WHERE laboratory_id=$1 AND id<>$2 LIMIT 1',[lab,original])).rows[0].id;
  await c.query(`INSERT INTO event_resolutions(laboratory_id,event_id,version,authorized_demand,authorized_by,reason)
   VALUES($1,$2,1,jsonb_set($3::jsonb,$4::text[],to_jsonb($5::text)),$6,'SINTETICO - verificar original')`,[lab,f.event.id,JSON.stringify(f.event.content.demand),`{${f.index},lines,0,sku_id}`,sku,USERS.admin]);
  await c.query('UPDATE business_events SET selected_resolution_version=1 WHERE laboratory_id=$1 AND id=$2',[lab,f.event.id]);
  assert.equal((await c.query('SELECT replaced FROM inventory_work_demand_current WHERE laboratory_id=$1 AND work_id=$2',[lab,f.workIds[0]])).rows[0].replaced,true);
  assert.ok((await c.query('SELECT 1 FROM inventory_work_demand_current_lines WHERE laboratory_id=$1 AND work_id=$2 AND sku_id=$3',[lab,f.workIds[0],sku])).rowCount);
  await equalOracle(c);
  await copyEvent(c,f,'route_node','ADICIONAL-SINTETICO','material_adicional');
  assert.equal((await c.query('SELECT event_id FROM inventory_demand_original_headers WHERE laboratory_id=$1 AND work_id=$2',[lab,f.workIds[0]])).rows[0].event_id,f.event.id);
  await equalOracle(c);
 }finally{await c.query('ROLLBACK');c.release();}
});

test('099: UUID PostgreSQL permisivo y malformado invalida sin bloquear alta ni ocultar error canónico',async()=>{
 const f=await fixture();
 for(const bad of [false,true,'missing','duplicate']){
  const c=await owner.connect();try{
   await c.query('BEGIN');
   const original=f.event.content.demand[f.index].lines[0].sku_id;
   const value=bad?'SINTETICO-UUID-INVALIDO':`{${original.toUpperCase()}}`;
   if(bad==='duplicate')await c.query(`INSERT INTO business_events(laboratory_id,id,order_id,actor_id,operation_id,type,revision,schema_version,content)
    SELECT laboratory_id,gen_random_uuid(),order_id,actor_id,operation_id,type,revision,schema_version,
    jsonb_set(content,'{demand}',(content->'demand')||jsonb_build_array(content->'demand'->$3::int))
    FROM business_events WHERE laboratory_id=$1 AND id=$2`,[lab,f.event.id,f.index]);
   else if(bad==='missing')await c.query(`INSERT INTO business_events(laboratory_id,id,order_id,actor_id,operation_id,type,revision,schema_version,content)
    SELECT laboratory_id,gen_random_uuid(),order_id,actor_id,operation_id,type,revision,schema_version,content#-$3::text[]
    FROM business_events WHERE laboratory_id=$1 AND id=$2`,[lab,f.event.id,`{demand,${f.index},lines,0,sku_id}`]);
   else await copyEvent(c,f,'sku_id',value);
   const valid=(await c.query('SELECT inventory_demand_original_valid($1) AS v',[lab])).rows[0].v;
   if(bad==='missing'||bad==='duplicate'){assert.equal(valid,false);await c.query(LEGACY,[lab]);}
   else if(bad){assert.equal(valid,false);await assert.rejects(c.query(LEGACY,[lab]),e=>e.code==='22P02');}
   else{assert.equal(valid,true);await equalOracle(c);}
  }finally{await c.query('ROLLBACK');c.release();}
 }
});

test('099: cancelación real conserva claves/nodos históricos y la lectura de Diferencias',async()=>{
 const f=await fixture(),before=(await owner.query('SELECT * FROM inventory_demand_original_pairs WHERE laboratory_id=$1 AND work_id=$2 ORDER BY sku_id',[lab,f.workIds[0]])).rows;
 const detail=await http.get(admin,`/api/v1/tablero/ordenes/${f.orderId}`);assert.equal(detail.status,200);
 const cancel=await http.post(admin,`/api/v1/tablero/ordenes/${f.orderId}/cancelacion`,{expected_revision:detail.body.revision,reason:'SINTETICO - comprobar demanda original histórica'});
 assert.equal(cancel.status,200,JSON.stringify(cancel.body));
 assert.deepEqual((await owner.query('SELECT * FROM inventory_demand_original_pairs WHERE laboratory_id=$1 AND work_id=$2 ORDER BY sku_id',[lab,f.workIds[0]])).rows,before);
 await equalOracle(owner);
 const path=`/api/v1/inventario/diferencias?order_id=${f.orderId}&estado=todas&limit=500`,fast=await http.get(admin,path);assert.equal(fast.status,200);
 const c=await owner.connect();try{await c.query('BEGIN');await c.query("SELECT set_config('innovatech.demanda_original','refresco',true)");
  await c.query('DELETE FROM inventory_demand_original_state WHERE laboratory_id=$1',[lab]);await c.query('COMMIT');
  const fallback=await http.get(admin,path);assert.equal(fallback.status,200);assert.deepEqual(sinHora(fallback.body),sinHora(fast.body));
 }finally{c.release();await owner.query('SELECT inventory_demand_original_rebuild()');}
});

test('099: trigger/DDL/truncado/cobertura incompleta invalidan y rollback/rebuild recupera',async()=>{
 const changes=[
  'ALTER TABLE inventory_work_demand_current DISABLE TRIGGER inventory_demand_original_changed',
  'ALTER TABLE inventory_demand_original_pairs ADD COLUMN columna_sintetica text',
  "SELECT set_config('innovatech.demanda_original','refresco',true)",
 ];
 for(const sql of changes.slice(0,2)){
  const c=await owner.connect();try{await c.query('BEGIN');await c.query(sql);assert.equal((await c.query('SELECT inventory_demand_original_valid($1) AS v',[lab])).rows[0].v,false);}
  finally{await c.query('ROLLBACK');c.release();}
 }
 for(const sql of ['TRUNCATE inventory_demand_original_pairs',`DELETE FROM inventory_demand_original_pairs WHERE laboratory_id=$1 AND work_id=(SELECT work_id FROM inventory_demand_original_headers WHERE laboratory_id=$1 ORDER BY work_id LIMIT 1);
 DELETE FROM inventory_demand_original_headers WHERE laboratory_id=$1 AND work_id=(SELECT work_id FROM inventory_demand_original_headers WHERE laboratory_id=$1 ORDER BY work_id LIMIT 1)`]){
  const c=await owner.connect();try{await c.query('BEGIN');await c.query(changes[2]);
   // Dos statements con parámetro se ejecutan separados: node-postgres usa protocolo extendido.
   for(const statement of sql.split(';').filter(Boolean))await c.query(statement,statement.includes('$1')?[lab]:[]);
   assert.equal((await c.query('SELECT inventory_demand_original_valid($1) AS v',[lab])).rows[0].v,false);
  }finally{await c.query('ROLLBACK');c.release();}
 }
 await owner.query('SELECT inventory_demand_original_rebuild()');await equalOracle(owner);
});

test('099: API fallback completo conserva historia/cantidades/permisos; runtime no muta proyección',async()=>{
 const path='/api/v1/inventario/diferencias?limit=500',expected=await http.get(admin,path);assert.equal(expected.status,200);
 const c=await owner.connect();try{
  await c.query('BEGIN');await c.query("SELECT set_config('innovatech.demanda_original','refresco',true)");
  await c.query('DELETE FROM inventory_demand_original_state WHERE laboratory_id=$1',[lab]);await c.query('COMMIT');
  const actual=await http.get(admin,path);assert.equal(actual.status,200);assert.deepEqual(sinHora(actual.body),sinHora(expected.body));
 }finally{c.release();await owner.query('SELECT inventory_demand_original_rebuild()');}
 const rc=await runtime.connect();try{
  assert.equal(await demandaOriginalValida(rc,lab),true);
  for(const table of ['inventory_demand_original_headers','inventory_demand_original_pairs','inventory_demand_original_state']){
   await assert.rejects(rc.query(`DELETE FROM ${table} WHERE laboratory_id=$1`,[lab]),e=>e.code==='42501');
  }
  for(const fn of ['inventory_demand_original_fill(uuid,uuid[])','inventory_demand_original_rebuild()'])assert.equal((await rc.query('SELECT has_function_privilege(current_user,$1,\'EXECUTE\') AS v',[fn])).rows[0].v,false);
 }finally{rc.release();}
});
