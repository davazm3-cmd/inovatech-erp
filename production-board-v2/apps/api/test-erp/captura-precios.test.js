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
// R-100 y R-103 desde la pantalla de listas de precios (Configuración): una fila por papel o por celda, y el cero solo declarado.
test('matriz de Configuración: puente por papel y removible por celda se leen, se capturan y se retiran por su clave',async()=>{
 const matriz=async id=>(await http.get(admin,'/api/v1/configuracion/precios')).body.variantes.filter(v=>v.catalog_item_id===id);
 const puente=randomUUID(),removible=randomUUID(),c=await owner.connect();
 try{await c.query('BEGIN');
  for(const [id,unit,cat]of[[puente,'papel_puente','fija'],[removible,'celda','removible']]){
   await c.query('INSERT INTO catalog_items(laboratory_id,id,category,current_version) VALUES($1,$2,$3,1)',[config.labId,id,cat]);
   await c.query(`INSERT INTO catalog_item_versions(laboratory_id,item_id,version,display_name,unit,details_schema_version,synthetic,enabled,charge_unit)
    VALUES($1,$2,1,'Concepto SINTÉTICO','conjunto','sin-detalles-v1',true,true,$3)`,[config.labId,id,unit]);
  }
  for(const [from,to,key]of[[1,3,'u-1'],[4,null,'u-4']])await c.query(`INSERT INTO removable_size_cells(laboratory_id,item_id,version,extension,from_pieces,to_pieces,active,all_pieces_included,all_clasps_included,price_key)
   VALUES($1,$2,1,'unilateral',$3,$4,false,true,true,$5)`,[config.labId,removible,from,to,key]);
  await c.query('COMMIT');}catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
 assert.deepEqual((await matriz(puente)).map(v=>[v.price_key,v.detalle]),[['pilar_puente','Pilar de puente'],['pontico','Póntico']]);
 assert.deepEqual((await matriz(removible)).map(v=>[v.price_key,v.detalle]),[['u-1','Unilateral · 1 a 3 piezas · inactiva'],['u-4','Unilateral · 4 o más piezas · inactiva']]);
 const cambio=(id,price_key,price,x={})=>({price_list_id:list,catalog_item_id:id,price_key,expected_revision:'0',price,...x});
 const guardar=cambios=>http.post(admin,'/api/v1/configuracion/precios',{reason:'Precio SINTÉTICO',cambios});
 const ok=await guardar([cambio(puente,'pilar_puente','100'),cambio(puente,'pontico','80.50'),cambio(removible,'u-1','300'),cambio(removible,'u-4','450')]);
 assert.deepEqual([ok.status,ok.body.aplicados],[200,'4'],JSON.stringify(ok.body));
 assert.deepEqual([...await matriz(puente),...await matriz(removible)].map(v=>v.precios[list]?.price),['100.00','80.50','300.00','450.00']);
 const mala=await guardar([cambio(puente,'unico','10')]);assert.deepEqual([mala.status,mala.body.code],[422,'CLAVE_PRECIO_INVALIDA'],JSON.stringify(mala.body));
 const retiro=await http.post(admin,'/api/v1/configuracion/precios/retiro',{reason:'Retiro SINTÉTICO',retiros:[{price_list_id:list,catalog_item_id:puente,price_key:'pontico',expected_revision:'1'}]});
 assert.equal(retiro.status,200,JSON.stringify(retiro.body));
 const [pilar,pontico]=await matriz(puente);assert.equal(pilar.precios[list].price,'100.00');assert.equal(pontico.precios[list],undefined);assert.equal(pontico.retirados[list].reason,'Retiro SINTÉTICO');
 // Cero: en un alta y en un cambio se rechaza con su motivo; declarado «sin cargo», se guarda.
 for(const x of[cambio(puente,'pontico','0',{expected_revision:'2'}),cambio(puente,'pilar_puente','0.00',{expected_revision:'1'}),cambio(puente,'pilar_puente','5',{expected_revision:'1',sin_cargo:true})]){
  const r=await guardar([x]);assert.deepEqual([r.status,r.body.code],[422,'DECLARACION_CERO_INVALIDA'],JSON.stringify(r.body));
 }
 const cero=await guardar([cambio(puente,'pilar_puente','0',{expected_revision:'1',sin_cargo:true})]);assert.equal(cero.status,200,JSON.stringify(cero.body));
 assert.deepEqual((await matriz(puente))[0].precios[list],{price:'0.00',revision:'2',sin_cargo:true});
 const vuelta=await guardar([cambio(puente,'pilar_puente','90',{expected_revision:'2'})]);assert.equal(vuelta.status,200,JSON.stringify(vuelta.body));
 assert.equal((await matriz(puente))[0].precios[list].sin_cargo,false);
});
