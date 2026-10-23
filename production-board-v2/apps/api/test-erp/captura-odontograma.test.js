import test,{after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner,config,USERS} from './helpers.js';
import {persistirOdontograma,copiarEstadosOdontograma,copiarLineasOdontograma} from '../src/dominio/captura-odontograma.js';
after(()=>owner.end());
// Exclusivamente la base sintética del arnés; cada caso revierte todas sus filas.
async function fixture(c,dentition='adulta'){
 const lab=config.labId,item=randomUUID(),order=randomUUID(),work=randomUUID(),line=randomUUID();
 const ctx=(await c.query("SELECT oc.id,cd.customer_id FROM order_contexts oc JOIN customer_dentists cd ON cd.laboratory_id=oc.laboratory_id AND cd.active WHERE oc.laboratory_id=$1 AND oc.user_id=$2 AND oc.kind='lab_staff' AND oc.capture_duty='reception' AND oc.customer_id IS NULL ORDER BY cd.customer_id LIMIT 1",[lab,USERS.recepcion])).rows[0];
 const dentist=(await c.query('SELECT dentist_id FROM customer_dentists WHERE laboratory_id=$1 AND customer_id=$2 AND active LIMIT 1',[lab,ctx.customer_id])).rows[0].dentist_id;
 await c.query("INSERT INTO catalog_items(laboratory_id,id,category) VALUES($1,$2,'fija')",[lab,item]);
 await c.query(`INSERT INTO catalog_item_versions(laboratory_id,item_id,version,display_name,unit,details_schema_version,synthetic,enabled,concept_class,search_key,charge_unit,material_mode,restoration_kind,business_days)
  VALUES($1,$2,1,'Corona F2 EJEMPLO','pieza','sin-detalles-v1',true,true,'principal','corona f2 ejemplo','pieza','incluye_material','definitiva',1)`,[lab,item]);
 await c.query("INSERT INTO catalog_item_version_roles VALUES($1,$2,1,'unidad',true,false,true)",[lab,item]);
 await c.query('INSERT INTO orders(laboratory_id,id,captured_by,submitted_by,contract_version,customer_id,capture_context_id) VALUES($1,$2,$3,$3,2,$4,$5)',[lab,order,USERS.recepcion,ctx.customer_id,ctx.id]);
 await c.query("INSERT INTO order_header_versions(laboratory_id,order_id,header_revision,patient_reference,requesting_dentist_id,dentition) VALUES($1,$2,1,'Paciente F2 EJEMPLO',$3,$4)",[lab,order,dentist,dentition]);
 await c.query('INSERT INTO works(laboratory_id,id,order_id,position) VALUES($1,$2,$3,1)',[lab,work,order]);
 await c.query("INSERT INTO work_versions(laboratory_id,work_id,work_revision,catalog_item_id,catalog_item_version,quantity,unit,details_schema_version,details) VALUES($1,$2,1,$3,1,1,'pieza','sin-detalles-v1','{}')",[lab,work,item]);
 return {order,work,item,line,dentist,captura:{dentition,tooth_states:[],works:[{id:work,revision:'1',catalog_item_id:item,catalog_item_version:'1',lines:[{line_no:1,line_key:line,catalog_item_id:item,catalog_item_version:'1',arch:'superior',teeth:[{tooth:11,role:'unidad'}],connectors:[]}]}]}};
}
async function transaction(fn){const c=await owner.connect();try{await c.query('BEGIN');await fn(c);}finally{await c.query('ROLLBACK');c.release();}}
test('F2 normalizado: persiste línea/estado independiente y conserva keys e inmutabilidad',()=>transaction(async c=>{
 const f=await fixture(c);f.captura.tooth_states=[{tooth:12,state:'ausente'}];
 const result=await persistirOdontograma(c,config,{orderId:f.order,headerRevision:'1',captura:f.captura});assert.deepEqual(result.errors,[]);
 await c.query('SET CONSTRAINTS ALL IMMEDIATE');
 assert.equal((await c.query('SELECT line_key FROM work_lines WHERE laboratory_id=$1 AND work_id=$2',[config.labId,f.work])).rows[0].line_key,f.line);
 for(const [table,predicate] of [['work_lines','work_id'],['work_line_teeth','work_id'],['order_tooth_states','order_id']]){
  await c.query('SAVEPOINT immutable');await assert.rejects(c.query(`DELETE FROM ${table} WHERE laboratory_id=$1 AND ${predicate}=$2`,[config.labId,predicate==='order_id'?f.order:f.work]),/immutable|inmutable/i);await c.query('ROLLBACK TO SAVEPOINT immutable');
 }
}));
test('F2 deferred SQL: mixta temporal/permanente no comparten posición',()=>transaction(async c=>{
 const f=await fixture(c,'mixta');await persistirOdontograma(c,config,{orderId:f.order,headerRevision:'1',captura:f.captura});
 await c.query("INSERT INTO order_tooth_states(laboratory_id,order_id,header_revision,tooth,state) VALUES($1,$2,1,51,'ausente')",[config.labId,f.order]);
 await assert.rejects(c.query('SET CONSTRAINTS ALL IMMEDIATE'),/POSICION_DUPLICADA/);
}));
test('F2 copy header: preserves state history without editing source',()=>transaction(async c=>{
 const f=await fixture(c);f.captura.tooth_states=[{tooth:12,state:'ausente'}];await persistirOdontograma(c,config,{orderId:f.order,headerRevision:'1',captura:f.captura});
 await c.query("INSERT INTO order_header_versions(laboratory_id,order_id,header_revision,patient_reference,requesting_dentist_id,dentition) VALUES($1,$2,2,'Paciente F2 EJEMPLO',$3,'adulta')",[config.labId,f.order,f.dentist]);
 await copiarEstadosOdontograma(c,config,{orderId:f.order,fromRevision:'1',toRevision:'2'});await c.query('SET CONSTRAINTS ALL IMMEDIATE');
 assert.deepEqual((await c.query('SELECT header_revision::text,tooth,state FROM order_tooth_states WHERE laboratory_id=$1 AND order_id=$2 ORDER BY header_revision',[config.labId,f.order])).rows,[{header_revision:'1',tooth:12,state:'ausente'},{header_revision:'2',tooth:12,state:'ausente'}]);
}));
test('F2 direct SQL bypass of state/role is rejected deferred',()=>transaction(async c=>{
 const f=await fixture(c);await persistirOdontograma(c,config,{orderId:f.order,headerRevision:'1',captura:f.captura});
 await c.query("INSERT INTO order_tooth_states(laboratory_id,order_id,header_revision,tooth,state) VALUES($1,$2,1,11,'ausente')",[config.labId,f.order]);
 await assert.rejects(c.query('SET CONSTRAINTS ALL IMMEDIATE'),/ESTADO_PAPEL_IMPOSIBLE/);
}));

test('F2 nueva cabecera no pierde dentición moderna; cambiar a infantil no borra dientes adultos',()=>transaction(async c=>{
 const f=await fixture(c);await persistirOdontograma(c,config,{orderId:f.order,headerRevision:'1',captura:f.captura});await c.query('SET CONSTRAINTS ALL IMMEDIATE');
 for(const [dentition,code] of [[null,'DENTICION_REQUERIDA'],['infantil','DIENTES_FUERA_AL_CAMBIAR_DENTICION']]){
  await c.query('SAVEPOINT dentition');await c.query('SET CONSTRAINTS ALL DEFERRED');
  await c.query("INSERT INTO order_header_versions(laboratory_id,order_id,header_revision,patient_reference,requesting_dentist_id,dentition) VALUES($1,$2,2,'Paciente F2 EJEMPLO',$3,$4)",[config.labId,f.order,f.dentist,dentition]);
  await assert.rejects(c.query('SET CONSTRAINTS ALL IMMEDIATE'),new RegExp(code));await c.query('ROLLBACK TO SAVEPOINT dentition');
 }
 assert.equal((await c.query('SELECT count(*)::int AS n FROM work_line_teeth WHERE laboratory_id=$1 AND work_id=$2',[config.labId,f.work])).rows[0].n,1);
}));

// R43: la cabecera2 ya se validó sin líneas; referenciar la1 después no debe
// permitir fabricar una unidad en el diente actualmente ausente. No se cambia historia.
async function nuevaCabeceraAusente(c,f){
 await c.query("INSERT INTO order_header_versions(laboratory_id,order_id,header_revision,patient_reference,requesting_dentist_id,dentition) VALUES($1,$2,2,'Paciente F2 EJEMPLO',$3,'adulta')",[config.labId,f.order,f.dentist]);
 await c.query("INSERT INTO order_tooth_states(laboratory_id,order_id,header_revision,tooth,state)VALUES($1,$2,2,11,'ausente')",[config.labId,f.order]);
 await c.query('UPDATE orders SET revision=revision+1,header_revision=2 WHERE laboratory_id=$1 AND id=$2',[config.labId,f.order]);
 await c.query('SET CONSTRAINTS ALL IMMEDIATE');await c.query('SET CONSTRAINTS ALL DEFERRED');
}
test('R43 regresión SQL: cabecera histórica no evita estado/papel vigente imposible',()=>transaction(async c=>{
 const f=await fixture(c);await nuevaCabeceraAusente(c,f);
 await c.query(`INSERT INTO work_lines(laboratory_id,order_id,header_revision,work_id,work_revision,line_no,line_key,catalog_item_id,catalog_item_version,arch)
  VALUES($1,$2,1,$3,1,1,$4,$5,1,'superior')`,[config.labId,f.order,f.work,f.line,f.item]);
 await c.query("INSERT INTO work_line_teeth(laboratory_id,work_id,work_revision,line_no,tooth,role)VALUES($1,$2,1,1,11,'unidad')",[config.labId,f.work]);
 await assert.rejects(c.query('SET CONSTRAINTS ALL IMMEDIATE'),/ESTADO_PAPEL_IMPOSIBLE/);
}));
test('R43 seam: persistirOdontograma rechaza cabecera antigua antes de insertar hijos',()=>transaction(async c=>{
 const f=await fixture(c);await nuevaCabeceraAusente(c,f);
 await assert.rejects(persistirOdontograma(c,config,{orderId:f.order,headerRevision:'1',captura:f.captura}),e=>e.status===409&&e.code==='REVISION_CAMBIO');
 assert.equal((await c.query('SELECT count(*)::int AS n FROM work_lines WHERE laboratory_id=$1 AND work_id=$2',[config.labId,f.work])).rows[0].n,0);
}));
test('R29/R40: copiar líneas y estados a revisiones nuevas conserva claves y fuentes',()=>transaction(async c=>{
 const f=await fixture(c);f.captura.tooth_states=[{tooth:12,state:'ausente'}];
 await persistirOdontograma(c,config,{orderId:f.order,headerRevision:'1',captura:f.captura});
 await c.query("INSERT INTO order_header_versions(laboratory_id,order_id,header_revision,patient_reference,requesting_dentist_id,dentition) VALUES($1,$2,2,'Paciente F2 EJEMPLO',$3,'adulta')",[config.labId,f.order,f.dentist]);
 await copiarEstadosOdontograma(c,config,{orderId:f.order,fromRevision:'1',toRevision:'2'});
 await c.query(`INSERT INTO work_versions(laboratory_id,work_id,work_revision,catalog_item_id,catalog_item_version,description,quantity,unit,instructions,details_schema_version,details)
  SELECT laboratory_id,work_id,2,catalog_item_id,catalog_item_version,description,quantity,unit,instructions,details_schema_version,details FROM work_versions WHERE laboratory_id=$1 AND work_id=$2 AND work_revision=1`,[config.labId,f.work]);
 await c.query('UPDATE works SET work_revision=2 WHERE laboratory_id=$1 AND id=$2',[config.labId,f.work]);
 await c.query('UPDATE orders SET revision=revision+1,header_revision=2 WHERE laboratory_id=$1 AND id=$2',[config.labId,f.order]);
 await copiarLineasOdontograma(c,config,{workId:f.work,fromRevision:'1',toRevision:'2',headerRevision:'2'});await c.query('SET CONSTRAINTS ALL IMMEDIATE');
 assert.deepEqual((await c.query('SELECT work_revision::text,header_revision::text,line_key FROM work_lines WHERE laboratory_id=$1 AND work_id=$2 ORDER BY work_revision',[config.labId,f.work])).rows,[{work_revision:'1',header_revision:'1',line_key:f.line},{work_revision:'2',header_revision:'2',line_key:f.line}]);
 assert.deepEqual((await c.query('SELECT header_revision::text,tooth,state FROM order_tooth_states WHERE laboratory_id=$1 AND order_id=$2 ORDER BY header_revision',[config.labId,f.order])).rows,[{header_revision:'1',tooth:12,state:'ausente'},{header_revision:'2',tooth:12,state:'ausente'}]);
}));
