import {capturarConfiguracion,restaurarConfiguracion} from './captura-configuracion-fixture.js';
import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner,config,USERS,nuevaApp,cliente,sesion} from './helpers.js';
let app,http,admin,tech;
let configuracionPrevia;
before(async()=>{
 configuracionPrevia=await capturarConfiguracion(owner,config.labId,['comercial.precios','clientes.estados','finanzas.credito']);app=await nuevaApp({dispatcher:false});http=cliente(app);admin=await sesion('admin');tech=await sesion('tecnico');});
after(async()=>{
 await restaurarConfiguracion(owner,config.labId,USERS.admin,configuracionPrevia??[]);if(app)await app.close();await owner.end();});
async function fixture(c){
 const lab=config.labId,order=randomUUID(),work=randomUUID(),item=randomUUID(),line=randomUUID();
 const ctx=(await c.query("SELECT oc.id,cd.customer_id FROM order_contexts oc JOIN customer_dentists cd ON cd.laboratory_id=oc.laboratory_id AND cd.active WHERE oc.laboratory_id=$1 AND oc.user_id=$2 AND oc.kind='lab_staff' AND oc.capture_duty='reception' AND oc.customer_id IS NULL ORDER BY cd.customer_id LIMIT 1",[lab,USERS.recepcion])).rows[0];
 const dentist=(await c.query('SELECT dentist_id FROM customer_dentists WHERE laboratory_id=$1 AND customer_id=$2 AND active LIMIT 1',[lab,ctx.customer_id])).rows[0].dentist_id;
 await c.query("INSERT INTO catalog_items(laboratory_id,id,category) VALUES($1,$2,'fija')",[lab,item]);
 await c.query(`INSERT INTO catalog_item_versions(laboratory_id,item_id,version,display_name,unit,details_schema_version,synthetic,enabled,concept_class,search_key,charge_unit,material_mode,restoration_kind,business_days)
  VALUES($1,$2,1,'Concepto105SINTÉTICO','pieza','sin-detalles-v1',true,true,'principal','concepto105','pieza','no_aplica','definitiva',0)`,[lab,item]);
 await c.query("INSERT INTO catalog_item_version_roles VALUES($1,$2,1,'unidad',true,false,false)",[lab,item]);
 await c.query(`INSERT INTO orders(laboratory_id,id,captured_by,submitted_by,contract_version,customer_id,capture_context_id,submitted_context_id,capture_schema)
  VALUES($1,$2,$3,$3,2,$4,$5,$5,'captura-v1')`,[lab,order,USERS.recepcion,ctx.customer_id,ctx.id]);
 await c.query(`INSERT INTO order_header_versions(laboratory_id,order_id,header_revision,patient_reference,requesting_dentist_id,dentition)
  VALUES($1,$2,1,'Paciente105SINTÉTICO',$3,'adulta')`,[lab,order,dentist]);
 await c.query('INSERT INTO works(laboratory_id,id,order_id,position) VALUES($1,$2,$3,1)',[lab,work,order]);
 await c.query(`INSERT INTO work_versions(laboratory_id,work_id,work_revision,catalog_item_id,catalog_item_version,quantity,unit,details_schema_version,details,urgent)
  VALUES($1,$2,1,$3,1,1,'pieza','sin-detalles-v1','{}',false)`,[lab,work,item]);
 await c.query(`INSERT INTO work_lines(laboratory_id,order_id,header_revision,work_id,work_revision,line_no,line_key,catalog_item_id,catalog_item_version,arch)
  VALUES($1,$2,1,$3,1,1,$4,$5,1,'superior')`,[lab,order,work,line,item]);
 await c.query("INSERT INTO work_line_teeth(laboratory_id,work_id,work_revision,line_no,tooth,role) VALUES($1,$2,1,1,11,'unidad')",[lab,work]);
 await c.query("INSERT INTO order_sent_items(laboratory_id,order_id,header_revision,item_no,kind,label,other_text)VALUES($1,$2,1,1,'otro','Otro','Modelo SINTÉTICO')",[lab,order]);
 const context=randomUUID();
 await c.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id) VALUES($1,$2,$3,'lab_staff',$4)",[lab,context,USERS.admin,ctx.customer_id]);
 const operation=randomUUID();await c.query(`INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash)
  VALUES($1,$2,$3,'guardarCotizacionCaptura','105sintetico')`,[lab,USERS.admin,operation]);
 return{lab,order,work,item,line,dentist,context,operation,customer:ctx.customer_id};
}

async function tx(fn){const c=await owner.connect();try{await c.query('BEGIN');await fn(c);}finally{await c.query('ROLLBACK');c.release();}}
test('L6: verificador sin economía no accede siquiera a body comercial inválido',async()=>{
 const r=await http.post(tech,`/api/v1/captura/ordenes/${randomUUID()}/comercial`,{bad:true});
 assert.equal(r.status,403);assert.equal(r.body.code,'NO_AUTORIZADO');
});
async function op(c,f,command){const id=randomUUID();await c.query('INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash) VALUES($1,$2,$3,$4,$5)',[f.lab,USERS.admin,id,command,'111sintetico']);return id;}
async function save(c,f,operation,expected='0',adjustments=[]){return c.query('SELECT capture_guardar_comercial($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)::text AS revision',
 [f.lab,USERS.admin,operation,f.order,expected,f.line,'concepto','unico',JSON.stringify({id:f.line+':concepto:unico',concepto_id:f.item,material_id:null,celda_id:null}),null,JSON.stringify(adjustments)]);}
test('SECDEF exige operación reservada propia, no basta una fila de operación ajena',()=>tx(async c=>{
 const f=await fixture(c);await assert.rejects(save(c,f,f.operation),/NO_AUTORIZADO/);
}));
test('versionado comercial append-only, CAS y sin permisos runtime para mutar historia',()=>tx(async c=>{
 const f=await fixture(c),operation=await op(c,f,'guardarComercialCaptura');
 const a=await save(c,f,operation,'0',[{monto:'12.00',signo:'mas',motivo:'Ajuste SINTÉTICO',actor_id:USERS.admin}]);assert.equal(a.rows[0].revision,'1');
 assert.equal((await c.query('SELECT revision::text FROM capture_commercial_state WHERE laboratory_id=$1 AND order_id=$2',[f.lab,f.order])).rows[0].revision,'1');
 await c.query('SAVEPOINT outdated');await assert.rejects(save(c,f,operation,'0'),/REVISION_CAMBIO/);await c.query('ROLLBACK TO SAVEPOINT outdated');
 await c.query('SAVEPOINT immutable');await assert.rejects(c.query("UPDATE capture_commercial_versions SET adjustments='[]' WHERE laboratory_id=$1 AND order_id=$2",[f.lab,f.order]),/immutable/i);await c.query('ROLLBACK TO SAVEPOINT immutable');
 assert.equal((await c.query("SELECT has_table_privilege('innovatech_api','capture_commercial_versions','UPDATE') AS allowed")).rows[0].allowed,false);
}));
test('urgencia no acepta trabajo sin marca; 100/0 explícitos permitidos y conserva historia',()=>tx(async c=>{
 const f=await fixture(c),operation=await op(c,f,'guardarUrgenciaCaptura');
 await c.query('SAVEPOINT missing');await assert.rejects(c.query('SELECT capture_guardar_urgencia($1,$2,$3,$4,$5,0,10,$6)',[f.lab,USERS.admin,operation,f.order,f.work,'Ensayo']),/URGENCIA_NO_MARCADA/);await c.query('ROLLBACK TO SAVEPOINT missing');
 await c.query(`INSERT INTO work_versions(laboratory_id,work_id,work_revision,catalog_item_id,catalog_item_version,quantity,unit,details_schema_version,details,urgent)
  VALUES($1,$2,2,$3,1,1,'pieza','sin-detalles-v1','{}',true)`,[f.lab,f.work,f.item]);
 await c.query('UPDATE works SET work_revision=2 WHERE laboratory_id=$1 AND id=$2',[f.lab,f.work]);
 const first=await c.query('SELECT capture_guardar_urgencia($1,$2,$3,$4,$5,0,100,$6)::text AS revision',[f.lab,USERS.admin,operation,f.order,f.work,'Urgencia SINTÉTICA']);
 assert.equal(first.rows[0].revision,'1');
 await c.query('SELECT capture_guardar_urgencia($1,$2,$3,$4,$5,1,0,$6)',[f.lab,USERS.admin,operation,f.order,f.work,'Urgencia sin recargo SINTÉTICA']);
 assert.equal((await c.query('SELECT count(*)::int AS n FROM capture_urgency_changes WHERE laboratory_id=$1 AND work_id=$2',[f.lab,f.work])).rows[0].n,2);
}));
test('API ajuste «+» con motivo explícito, replay y rechazo del descuento retirado sin guardar estado',async()=>{
 const c=await owner.connect();let f;
 try{await c.query('BEGIN');f=await fixture(c);
  for(const permission of['orders.read','orders.economy.read'])await c.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission) VALUES($1,$2,$3)',[f.lab,f.context,permission]);
  const list=(await c.query('SELECT id FROM price_lists WHERE laboratory_id=$1 AND active AND is_default',[f.lab])).rows[0].id;
  await c.query("INSERT INTO price_list_items(laboratory_id,price_list_id,catalog_item_id,price_key,price) VALUES($1,$2,$3,'unico',100)",[f.lab,list,f.item]);
  for(const [scope,payload]of[['comercial.precios',{redondeo:'ninguno',mostrar_iva_incluido:false}]]){
   const rev=(await c.query('SELECT(coalesce(max(revision),0)+1)::text AS revision FROM settings_versions WHERE laboratory_id=$1 AND scope=$2',[f.lab,scope])).rows[0].revision;
   await c.query('INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason) VALUES($1,$2,$3,$4,$5,$6,$7)',[f.lab,scope,rev,JSON.stringify(payload),USERS.admin,f.operation,'Ensayo comercial SINTÉTICO']);
   await c.query('INSERT INTO settings_current(laboratory_id,scope,revision) VALUES($1,$2,$3) ON CONFLICT(laboratory_id,scope) DO UPDATE SET revision=excluded.revision',[f.lab,scope,rev]);
  }
  await c.query("UPDATE operations SET status='confirmed',http_status=201,result='{}' WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3",[f.lab,USERS.admin,f.operation]);
  await c.query('COMMIT');
 }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
 const path=`/api/v1/captura/ordenes/${f.order}/comercial`,key=randomUUID();
 const body={context_id:f.context,expected_revision:'0',work_line_key:f.line,line_kind:'concepto',price_key:'unico',action:'ajuste',sign:'+',amount:'10.00',reason:'Ajuste SINTÉTICO'};
 const saved=await http.post(admin,path,body,{key});assert.equal(saved.status,200,JSON.stringify(saved.body));assert.equal(saved.body.revision,'1');
 const replay=await http.post(admin,path,body,{key});assert.equal(replay.status,200);assert.deepEqual(replay.body,saved.body);
 // C5 (David, 2026-11-10): el descuento por línea ya no existe; la acción retirada da 400 y no guarda nada.
 const retired=await http.post(admin,path,{...body,expected_revision:'1',action:'descuento',pct:null,amount:'10.00',reason_code:'otro'});assert.equal(retired.status,400,JSON.stringify(retired.body));assert.equal(retired.body.code,'DATOS_INVALIDOS');
 assert.equal((await owner.query('SELECT count(*)::int AS n FROM capture_commercial_versions WHERE laboratory_id=$1 AND order_id=$2',[f.lab,f.order])).rows[0].n,1);
 const preview=await http.raw(admin,{method:'GET',url:`/api/v1/captura/ordenes/${f.order}/cotizacion/preview`,headers:{'x-order-context':f.context}});
 assert.equal(preview.status,200,JSON.stringify(preview.body));assert.equal(preview.body.total,'110.00');/* 100 + ajuste «+» de 10 */
});
test('R220/DB: ajuste comercial conserva motivo de 500 emojis y rechaza 501',()=>tx(async c=>{
 const f=await fixture(c),operation=await op(c,f,'guardarComercialCaptura'),adjustment=value=>[{monto:'1.00',signo:'mas',motivo:value,actor_id:USERS.admin}];
 const ok=await save(c,f,operation,'0',adjustment('😀'.repeat(500)));assert.equal(ok.rows[0].revision,'1');
 const stored=(await c.query('SELECT adjustments FROM capture_commercial_versions WHERE laboratory_id=$1 AND order_id=$2',[f.lab,f.order])).rows[0];
 assert.equal(stored.adjustments[0].motivo,'😀'.repeat(500));
 await c.query('SAVEPOINT over_limit');
 await assert.rejects(save(c,f,operation,'1',adjustment('😀'.repeat(501))),/DATOS_INVALIDOS/);
 await c.query('ROLLBACK TO SAVEPOINT over_limit');
}));
test('R220/DB: motivo de urgencia conserva 500 emojis y rechaza 501',()=>tx(async c=>{
 const f=await fixture(c),operation=await op(c,f,'guardarUrgenciaCaptura');
 await c.query(`INSERT INTO work_versions(laboratory_id,work_id,work_revision,catalog_item_id,catalog_item_version,quantity,unit,details_schema_version,details,urgent)
  VALUES($1,$2,2,$3,1,1,'pieza','sin-detalles-v1','{}',true)`,[f.lab,f.work,f.item]);
 await c.query('UPDATE works SET work_revision=2 WHERE laboratory_id=$1 AND id=$2',[f.lab,f.work]);
 const args=[f.lab,USERS.admin,operation,f.order,f.work];
 await c.query('SELECT capture_guardar_urgencia($1,$2,$3,$4,$5,0,10,$6)',[...args,'😀'.repeat(500)]);
 const stored=(await c.query('SELECT reason FROM capture_urgency_changes WHERE laboratory_id=$1 AND work_id=$2',[f.lab,f.work])).rows;
 assert.deepEqual(stored,[{reason:'😀'.repeat(500)}]);
 await c.query('SAVEPOINT over_limit');
 await assert.rejects(c.query('SELECT capture_guardar_urgencia($1,$2,$3,$4,$5,1,10,$6)',[...args,'😀'.repeat(501)]),/DATOS_INVALIDOS/);
 await c.query('ROLLBACK TO SAVEPOINT over_limit');
}));
