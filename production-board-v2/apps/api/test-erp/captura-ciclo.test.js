import test,{after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner,config,USERS} from './helpers.js';
import {aplicarAccionCiclo} from '../src/dominio/captura-ciclo.js';
after(async()=>{await owner.end();});
// Todas las filas son sintéticas y viven en una transacción propia que se revierte.
async function nuevoBorrador(c){
 const source=(await c.query(`SELECT o.id AS source,o.customer_id,o.capture_context_id,h.requesting_dentist_id FROM orders o JOIN order_header_versions h
  ON(h.laboratory_id,h.order_id,h.header_revision)=(o.laboratory_id,o.id,o.header_revision)
  JOIN order_contexts oc ON(oc.laboratory_id,oc.id)=(o.laboratory_id,o.capture_context_id)
  WHERE o.laboratory_id=$1 AND o.contract_version=2 AND oc.user_id=$2 AND oc.kind='lab_staff' ORDER BY o.id LIMIT 1`,[config.labId,USERS.recepcion])).rows[0];
 assert.ok(source,'La semilla necesita una orden de recepción con contexto y trabajo.');
 const id=randomUUID(),work=randomUUID();
 await c.query(`INSERT INTO orders(laboratory_id,id,captured_by,submitted_by,submitted_at,contract_version,customer_id,capture_context_id,capture_schema)
  VALUES($1,$2,$3,NULL,NULL,2,$4,$5,'captura-v1')`,[config.labId,id,USERS.recepcion,source.customer_id,source.capture_context_id]);
 await c.query(`INSERT INTO order_header_versions(laboratory_id,order_id,header_revision,patient_reference,requesting_dentist_id)
  VALUES($1,$2,1,'Paciente de ciclo SINTÉTICO',$3)`,[config.labId,id,source.requesting_dentist_id]);
 const seed=(await c.query('SELECT id FROM works WHERE laboratory_id=$1 AND order_id=$2 ORDER BY position LIMIT 1',[config.labId,source.source])).rows[0];
 await c.query('INSERT INTO works(laboratory_id,id,order_id,position)VALUES($1,$2,$3,1)',[config.labId,work,id]);
 await c.query(`INSERT INTO work_versions(laboratory_id,work_id,work_revision,catalog_item_id,catalog_item_version,description,quantity,unit,instructions,details_schema_version,details)
  SELECT laboratory_id,$2,1,catalog_item_id,catalog_item_version,description,quantity,unit,instructions,details_schema_version,details FROM work_versions WHERE laboratory_id=$1 AND work_id=$3 AND work_revision=1`,[config.labId,work,seed.id]);
 return {...source,id,work};
}
async function reserva(c,b,command){
 const key=randomUUID();await c.query(`INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash,requesting_dentist_id,order_id,contract_version,customer_id,context_id,capture_schema)
  VALUES($1,$2,$3,$4,'SINTETICO',$5,$6,2,$7,$8,'captura-v1')`,[config.labId,USERS.recepcion,key,command,b.requesting_dentist_id,b.id,b.customer_id,b.capture_context_id]);return key;
}
async function enTransaccion(fn){const c=await owner.connect();try{await c.query('BEGIN');await fn(c);}finally{await c.query('ROLLBACK');c.release();}}
test('CA163/035: borrador nativo sin folio, envío, evento recibido ni consumo de secuencia',async()=>enTransaccion(async c=>{
 const before=(await c.query('SELECT last_value::text,is_called FROM order_capture_folio_seq')).rows[0];
 const b=await nuevoBorrador(c);await c.query('SET CONSTRAINTS ALL IMMEDIATE');
 const row=(await c.query(`SELECT o.submitted_at,o.submitted_by,a.review_status,a.folio,a.folio_number,
  (SELECT count(*)::int FROM order_events WHERE laboratory_id=o.laboratory_id AND order_id=o.id) AS events,
  (SELECT count(*)::int FROM business_events WHERE laboratory_id=o.laboratory_id AND order_id=o.id) AS demand
  FROM orders o JOIN order_admin a ON(a.laboratory_id,a.order_id)=(o.laboratory_id,o.id)WHERE o.laboratory_id=$1 AND o.id=$2`,[config.labId,b.id])).rows[0];
 assert.deepEqual(row,{submitted_at:null,submitted_by:null,review_status:'borrador',folio:null,folio_number:null,events:0,demand:0});
 assert.deepEqual((await c.query('SELECT last_value::text,is_called FROM order_capture_folio_seq')).rows[0],before);
}));
test('CA163/191: descartar y restaurar conserva orden y registra historia inmutable propia',async()=>enTransaccion(async c=>{
 const b=await nuevoBorrador(c),auth={laboratory_id:config.labId,user_id:USERS.recepcion};
 const key=await reserva(c,b,'descartarBorradorCaptura');
 const gone=await aplicarAccionCiclo(c,config,{auth,key,orderId:b.id,expected_revision:'1',action:'descartar',context_id:b.capture_context_id});assert.equal(gone.revision,'2');assert.ok(gone.discarded_at);
 const key2=await reserva(c,b,'restaurarBorradorCaptura');
 const restored=await aplicarAccionCiclo(c,config,{auth,key:key2,orderId:b.id,expected_revision:'2',action:'restaurar',context_id:b.capture_context_id});assert.equal(restored.discarded_at,null);assert.equal(restored.revision,'3');
 await c.query("UPDATE operations SET status='confirmed',http_status=200,result='{}' WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=ANY($3::uuid[])",[config.labId,USERS.recepcion,[key,key2]]);
 await c.query('SET CONSTRAINTS ALL IMMEDIATE');
 const log=(await c.query('SELECT kind FROM order_state_changes WHERE laboratory_id=$1 AND order_id=$2 ORDER BY order_revision',[config.labId,b.id])).rows.map(r=>r.kind);assert.deepEqual(log,['descarte','restauracion']);
 await c.query('SAVEPOINT hist');await assert.rejects(c.query('UPDATE order_state_changes SET kind=kind WHERE laboratory_id=$1 AND order_id=$2',[config.labId,b.id]),e=>/immutable/.test(e.message));await c.query('ROLLBACK TO SAVEPOINT hist');
}));
test('CA163/178: no se permite emitir demanda antes de aceptación',async()=>enTransaccion(async c=>{
 const b=await nuevoBorrador(c),key=await reserva(c,b,'guardarBorradorCaptura');
 await c.query('SAVEPOINT demanda');
 await assert.rejects(c.query(`INSERT INTO business_events(laboratory_id,id,order_id,actor_id,operation_id,type,revision,content)
  VALUES($1,$2,$3,$4,$5,'orden_enviada',1,'{}')`,[config.labId,randomUUID(),b.id,USERS.recepcion,key]),e=>e.constraint==='capture_demand_after_acceptance');
 await c.query('ROLLBACK TO SAVEPOINT demanda');
}));
test('CA181: base rechaza envío parcial, vuelta a borrador e historia sin intención reservada',async()=>enTransaccion(async c=>{
 const b=await nuevoBorrador(c);
 await c.query('SAVEPOINT parcial');
 await assert.rejects(c.query('UPDATE orders SET revision=revision+1,submitted_by=$3 WHERE laboratory_id=$1 AND id=$2',[config.labId,b.id,USERS.recepcion]),e=>/incomplete submission/.test(e.message));await c.query('ROLLBACK TO SAVEPOINT parcial');
 const key=await reserva(c,b,'guardarBorradorCaptura');await c.query('SAVEPOINT historia');
 await assert.rejects(c.query(`INSERT INTO order_state_changes(laboratory_id,id,order_id,order_revision,kind,from_state,to_state,side,actor_id,context_id,operation_id)
  VALUES($1,$2,$3,1,'descarte','borrador','borrador_descartado','laboratorio',$4,$5,$6)`,[config.labId,randomUUID(),b.id,USERS.recepcion,b.capture_context_id,key]),e=>e.constraint==='capture_state_command');
 await c.query('ROLLBACK TO SAVEPOINT historia');
}));
