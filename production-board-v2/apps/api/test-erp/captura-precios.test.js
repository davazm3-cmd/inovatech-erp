import {before,after,test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {config,owner,nuevaApp,cliente,sesion} from './helpers.js';
let app,http,admin,tech,list,item,bridge;
const route='/api/v1/captura/precios';
const payload=(overrides={})=>({price_list_id:list,catalog_item_id:item,price_key:'unico',expected_revision:'0',price:'125.25',zero_declared:false,zero_reason:null,reason:'Precio SINTÉTICO de ensayo',...overrides});
before(async()=>{
 app=await nuevaApp({dispatcher:false});http=cliente(app);admin=await sesion('admin');tech=await sesion('tecnico');
 list=randomUUID();item=randomUUID();bridge=randomUUID();
 const c=await owner.connect();
 try {await c.query('BEGIN');
 await c.query('INSERT INTO price_lists(laboratory_id,id,code,name) VALUES($1,$2,$3,$4)',[config.labId,list,'ensayo_'+list.slice(0,8),'Lista SINTÉTICA']);
 for(const [id,unit]of[[item,'pieza'],[bridge,'papel_puente']]){
  await c.query('INSERT INTO catalog_items(laboratory_id,id,category,current_version) VALUES($1,$2,\'fija\',1)',[config.labId,id]);
  await c.query(`INSERT INTO catalog_item_versions(laboratory_id,item_id,version,display_name,unit,details_schema_version,synthetic,enabled,charge_unit)
   VALUES($1,$2,1,'Concepto SINTÉTICO','conjunto','sin-detalles-v1',true,true,$3)`,[config.labId,id,unit]);
 }
 await c.query('COMMIT');}catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
});
after(async()=>{if(app)await app.close();await owner.end();});
test('permisos preceden body inválido y no crean operación',async()=>{
 const r=await http.post(tech,route,{invalid:true});assert.equal(r.status,403);assert.equal(r.body.code,'NO_AUTORIZADO');
});
test('precio por clave se guarda con CAS y revisión obsoleta no cambia importe',async()=>{
 const a=await http.post(admin,route,payload());assert.equal(a.status,200,JSON.stringify(a.body));assert.equal(a.body.revision,'1');
 const b=await http.post(admin,route,payload({price:'180.00'}));assert.equal(b.status,409);assert.equal(b.body.code,'REVISION_CAMBIO');
 const row=(await owner.query('SELECT price::text FROM price_list_items WHERE laboratory_id=$1 AND price_list_id=$2 AND catalog_item_id=$3 AND price_key=\'unico\'',[config.labId,list,item])).rows[0];assert.equal(row.price,'125.25');
});
test('cero requiere declaración y motivo; retiro conserva importe y auditoría',async()=>{
 const invalid=await http.post(admin,route,payload({expected_revision:'1',price:'0'}));assert.equal(invalid.status,422);
 const a=await http.post(admin,route,payload({expected_revision:'1',price:'0',zero_declared:true,zero_reason:'Sin cargo SINTÉTICO'}));assert.equal(a.status,200,JSON.stringify(a.body));
 const r=await http.post(admin,route+'/retirar',{price_list_id:list,catalog_item_id:item,price_key:'unico',expected_revision:a.body.revision,reason:'Retiro SINTÉTICO'});assert.equal(r.status,200,JSON.stringify(r.body));
 const row=(await owner.query('SELECT price::text,retired_at,retired_by,retire_operation_id FROM price_list_items WHERE laboratory_id=$1 AND price_list_id=$2 AND catalog_item_id=$3',[config.labId,list,item])).rows[0];assert.equal(row.price,'0.00');assert.ok(row.retired_at);assert.ok(row.retired_by);assert.equal(row.retire_operation_id,r.body.operation_id);
});
test('claves pilar y póntico independientes; actualizar una no cambia la otra',async()=>{
 for(const price_key of['pilar_puente','pontico']){
  const r=await http.post(admin,route,payload({catalog_item_id:bridge,price_key}));assert.equal(r.status,200,JSON.stringify(r.body));
 }
 const r=await http.post(admin,route,payload({catalog_item_id:bridge,price_key:'pontico',expected_revision:'1',price:'210.00'}));assert.equal(r.status,200,JSON.stringify(r.body));
 const rows=(await owner.query('SELECT price_key,price::text FROM price_list_items WHERE laboratory_id=$1 AND price_list_id=$2 AND catalog_item_id=$3 ORDER BY price_key',[config.labId,list,bridge])).rows;
 assert.deepEqual(rows,[{price_key:'pilar_puente',price:'125.25'},{price_key:'pontico',price:'210.00'}]);
 const bad=await http.post(admin,route,payload({catalog_item_id:bridge,price_key:'unico'}));assert.equal(bad.status,422);
});
test('otras claves no se admiten en concepto sin celda ni papel puente',async()=>{
 const r=await http.post(admin,route,payload({price_key:'clave_falsa'}));assert.equal(r.status,422);
 assert.equal((await owner.query('SELECT count(*)::int AS n FROM price_list_items WHERE laboratory_id=$1 AND catalog_item_id=$2 AND price_key=\'clave_falsa\'',[config.labId,item])).rows[0].n,0);
});
test('replay idempotente no duplica revisión; dos sesiones con misma revisión tienen un ganador',async()=>{
 const body=payload({catalog_item_id:bridge,price_key:'pilar_puente',expected_revision:'1',price:'155.50'}),key=randomUUID();
 const a=await http.post(admin,route,body,{key});assert.equal(a.status,200,JSON.stringify(a.body));
 const replay=await http.post(admin,route,body,{key});assert.equal(replay.status,200);assert.deepEqual(replay.body,a.body);
 const admin2=await sesion('admin');
 const results=await Promise.all([http.post(admin,route,{...body,expected_revision:a.body.revision,price:'166.00'}),http.post(admin2,route,{...body,expected_revision:a.body.revision,price:'177.00'})]);
 assert.deepEqual(results.map(x=>x.status).sort(),[200,409]);
});
