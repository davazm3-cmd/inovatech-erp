import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {owner,config,USERS,nuevaApp,cliente,sesion} from './helpers.js';

let app,http,orderId,workId,customerId,dentistId,itemId,contexts={},sessions={};
before(async()=>{
 const prior=spawnSync(process.execPath,['apps/api/test-erp/captura-incorporacion-circuito.test.js'],{cwd:process.cwd(),env:process.env,encoding:'utf8',timeout:180000});
 assert.equal(prior.status,0,`Fixture de aceptación aislado: ${prior.stderr}\n${prior.stdout.slice(-3000)}`);
 const order=(await owner.query(`SELECT o.id,o.customer_id,h.requesting_dentist_id,w.id AS work_id,v.catalog_item_id FROM orders o JOIN order_admin a ON(a.laboratory_id,a.order_id)=(o.laboratory_id,o.id)
  JOIN order_header_versions h ON(h.laboratory_id,h.order_id,h.header_revision)=(o.laboratory_id,o.id,o.header_revision)
  JOIN works w ON(w.laboratory_id,w.order_id)=(o.laboratory_id,o.id)
  JOIN work_versions v ON(v.laboratory_id,v.work_id,v.work_revision)=(w.laboratory_id,w.id,w.work_revision)
  WHERE o.laboratory_id=$1 AND h.patient_reference LIKE 'Circuito SINTÉTICO %' AND a.approved_at IS NOT NULL
  AND a.frozen_at IS NULL AND a.cancelled_at IS NULL AND a.delivered_at IS NULL AND w.retired_at IS NULL ORDER BY o.created_at DESC LIMIT 1`,[config.labId])).rows[0];
 assert.ok(order,'Se requiere una orden real aceptada antes de producción');orderId=order.id;workId=order.work_id;customerId=order.customer_id;dentistId=order.requesting_dentist_id;itemId=order.catalog_item_id;
 const c=await owner.connect();try{await c.query('BEGIN');
  for(const [role,user] of [['administracion',USERS.admin],['recepcion',USERS.recepcion],['coordinacion',USERS.coordinador],['tecnico',USERS.tecnico]]){
   contexts[role]=randomUUID();
   await c.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,capture_duty)VALUES($1,$2,$3,'lab_staff',$4,'reception')",[config.labId,contexts[role],user,order.customer_id]);
   await c.query("INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,'orders.read')",[config.labId,contexts[role]]);
   if(role==='recepcion')await c.query("INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,'orders.create')",[config.labId,contexts[role]]);
  }
  await c.query('COMMIT');
 }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
 app=await nuevaApp({dispatcher:false});http=cliente(app);
 [sessions.administracion,sessions.recepcion,sessions.coordinacion,sessions.tecnico]=await Promise.all([sesion('admin'),sesion('recepcion'),sesion('coordinador'),sesion('tecnico')]);
});
after(async()=>{await app?.close();await owner.end();});
const path=()=>`/api/v1/captura/ordenes/${orderId}/ajustes-administrativos`;
const metadata=role=>http.raw(sessions[role],{url:path(),headers:{'x-order-context':contexts[role]}});
const post=(role,body)=>http.post(sessions[role],path(),{context_id:contexts[role],...body},{extraHeaders:{'x-order-context':contexts[role]}});
const snapshot=async()=>{
 const a=(await owner.query('SELECT revision::text,priority,site_id,committed_due_date::text FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',[config.labId,orderId])).rows[0];
 const o=(await owner.query('SELECT revision::text,header_revision::text FROM orders WHERE laboratory_id=$1 AND id=$2',[config.labId,orderId])).rows[0];
 const w=(await owner.query('SELECT revision::text,committed_due_date::text FROM work_admin WHERE laboratory_id=$1 AND work_id=$2',[config.labId,workId])).rows[0];
 return {a,o,w};
};

test('S2-A L2: Recepción crea borrador privado para cliente explícito; Técnico y cliente ajeno 403 sin orden',async()=>{
 const body={contract_version:'2',context_id:contexts.recepcion,customer_id:customerId,
  header:{patient_reference:`L2 SINTÉTICO ${randomUUID()}`,requesting_dentist_id:dentistId,dentition:'adulta',received_at:null,requested_due_date:null,instructions:null},
  sent_items:[],tooth_states:[],works:[{client_work_key:randomUUID(),catalog_item_id:itemId,catalog_item_version:'1',quantity:'1',description:'Trabajo L2 SINTÉTICO',instructions:null,urgent:false,requested_due_date:null,
   lines:[{line_no:1,line_key:randomUUID(),catalog_item_id:itemId,catalog_item_version:'1',restoration_kind:'definitiva',arch:'superior',teeth:[{tooth:11,role:'unidad'}],connectors:[]}]}]};
 const count=async()=>Number((await owner.query("SELECT count(*)::int n FROM orders WHERE laboratory_id=$1 AND capture_schema='captura-v1' AND captured_by=$2",[config.labId,USERS.recepcion])).rows[0].n);
 const initial=await count();
 const denied=await http.post(sessions.tecnico,'/api/v1/captura/ordenes',{...body,context_id:contexts.tecnico},{extraHeaders:{'x-order-context':contexts.tecnico}});
 assert.equal(denied.status,403,JSON.stringify(denied.body));assert.ok(!('order_id' in denied.body));assert.equal(await count(),initial);
 const foreign=(await owner.query('SELECT id FROM customers WHERE laboratory_id=$1 AND id<>$2 AND active LIMIT 1',[config.labId,customerId])).rows[0].id;
 const mismatched=await http.post(sessions.recepcion,'/api/v1/captura/ordenes',{...body,customer_id:foreign},{extraHeaders:{'x-order-context':contexts.recepcion}});
 assert.equal(mismatched.status,403,JSON.stringify(mismatched.body));assert.ok(!('order_id' in mismatched.body));assert.equal(await count(),initial);
 const saved=await http.post(sessions.recepcion,'/api/v1/captura/ordenes',body,{extraHeaders:{'x-order-context':contexts.recepcion}});
 assert.equal(saved.status,201,JSON.stringify(saved.body));assert.equal(await count(),initial+1);
 const own=await http.raw(sessions.recepcion,{url:`/api/v1/captura/ordenes/${saved.body.order_id}`,headers:{'x-order-context':contexts.recepcion}});
 assert.equal(own.status,200);assert.equal(own.body.cycle.review_status,'borrador');assert.equal(own.body.header.requesting_dentist_id,dentistId);
 const hidden=await http.raw(sessions.administracion,{url:`/api/v1/captura/ordenes/${saved.body.order_id}`,headers:{'x-order-context':contexts.administracion}});
 assert.equal(hidden.status,404);assert.ok(!('header' in hidden.body));
});

test('S2-A L7: gestionar O revisar cambia compromiso, prioridad y sede con motivo; Técnico 403 sin escritura',async()=>{
 for(const [user,remove] of [[USERS.coordinador,'ordenes.gestionar'],[USERS.recepcion,'ordenes.revisar']]){
  await owner.query('DELETE FROM user_grants WHERE laboratory_id=$1 AND user_id=$2 AND permission=$3',[config.labId,user,remove]);
  await owner.query(`DELETE FROM role_permissions p USING user_roles r WHERE (p.laboratory_id,p.role_id)=(r.laboratory_id,r.role_id)
   AND r.laboratory_id=$1 AND r.user_id=$2 AND p.permission=$3`,[config.labId,user,remove]);
 }
 const beforeState=await snapshot(),tech=await metadata('tecnico');assert.equal(tech.status,403);assert.ok(!('works' in tech.body));
 const coord=await metadata('coordinacion'),reception=await metadata('recepcion');assert.equal(coord.status,200,JSON.stringify(coord.body));assert.equal(reception.status,200,JSON.stringify(reception.body));
 const nextDate=(await owner.query('SELECT ($1::date+1)::text AS date',[beforeState.w.committed_due_date])).rows[0].date;
 const denied=await post('tecnico',{kind:'compromiso',expected_revision:coord.body.revision,expected_admin_revision:coord.body.admin_revision,work_id:workId,committed_due_date:nextDate,reason_code:'otro',reason:'Cambio sintético'});
 assert.equal(denied.status,403,JSON.stringify(denied.body));assert.ok(!('order_id' in denied.body));assert.deepEqual(await snapshot(),beforeState);
 const changed=await post('recepcion',{kind:'compromiso',expected_revision:reception.body.revision,expected_admin_revision:reception.body.admin_revision,work_id:workId,committed_due_date:nextDate,reason_code:'otro',reason:'Compromiso SINTÉTICO'});
 assert.equal(changed.status,200,JSON.stringify(changed.body));assert.equal((await snapshot()).w.committed_due_date,nextDate);
 const evidence=(await owner.query('SELECT previous_date::text,new_date::text,reason_code,reason,actor_id FROM work_commitment_changes WHERE laboratory_id=$1 AND order_id=$2 AND work_id=$3 ORDER BY at DESC LIMIT 1',[config.labId,orderId,workId])).rows[0];
 assert.equal(evidence.previous_date,beforeState.w.committed_due_date);assert.equal(evidence.new_date,nextDate);assert.equal(evidence.reason_code,'otro');assert.equal(evidence.reason,'Compromiso SINTÉTICO');assert.equal(evidence.actor_id,USERS.recepcion);
 let view=await metadata('coordinacion');const priority=await post('coordinacion',{kind:'prioridad',expected_revision:view.body.revision,expected_admin_revision:view.body.admin_revision,priority:'alta',reason:'Prioridad SINTÉTICA'});
 assert.equal(priority.status,200,JSON.stringify(priority.body));assert.equal((await snapshot()).a.priority,'alta');
 const site=view.body.sites.find(s=>s.id!==view.body.site_id);if(site){view=await metadata('administracion');const placed=await post('administracion',{kind:'sede',expected_revision:view.body.revision,expected_admin_revision:view.body.admin_revision,site_id:site.id,reason:'Sede SINTÉTICA'});assert.equal(placed.status,200,JSON.stringify(placed.body));assert.equal((await snapshot()).a.site_id,site.id);}
});
test('S2-A L8: fecha administrativa crea versión de cabecera; sin permiso 403 y CAS sin escritura',async()=>{
 const view=await metadata('coordinacion');assert.equal(view.status,200);
 const beforeState=await snapshot(),today=view.body.laboratory_today;
 const stale=await post('recepcion',{kind:'fechas',expected_revision:'999999',expected_admin_revision:view.body.admin_revision,received_at:null,requested_due_date:today,reason:'Fecha SINTÉTICA'});
 assert.equal(stale.status,409);assert.deepEqual(await snapshot(),beforeState);
 const denied=await post('tecnico',{kind:'fechas',expected_revision:view.body.revision,expected_admin_revision:view.body.admin_revision,received_at:null,requested_due_date:today,reason:'Fecha SINTÉTICA'});
 assert.equal(denied.status,403);assert.deepEqual(await snapshot(),beforeState);
 const changed=await post('coordinacion',{kind:'fechas',expected_revision:view.body.revision,expected_admin_revision:view.body.admin_revision,received_at:new Date().toISOString(),requested_due_date:today,reason:'Fecha administrativa SINTÉTICA'});
 assert.equal(changed.status,200,JSON.stringify(changed.body));const afterState=await snapshot();assert.equal(BigInt(afterState.o.header_revision),BigInt(beforeState.o.header_revision)+1n);
 const header=(await owner.query('SELECT received_at,requested_due_date::text FROM order_header_versions WHERE laboratory_id=$1 AND order_id=$2 AND header_revision=$3',[config.labId,orderId,afterState.o.header_revision])).rows[0];
 assert.ok(header.received_at);assert.equal(header.requested_due_date,today);
 const history=(await owner.query("SELECT count(*)::int AS n FROM order_events WHERE laboratory_id=$1 AND order_id=$2 AND type='cabecera_actualizada'",[config.labId,orderId])).rows[0];assert.ok(history.n>=1);
});
test('S2-A L8: fechas en producción aplican al siguiente paso con gestionar O revisar; Técnico 403 sin escritura',async()=>{
 const frozen=(await owner.query(`SELECT o.id FROM orders o JOIN order_admin a ON(a.laboratory_id,a.order_id)=(o.laboratory_id,o.id)
  JOIN order_header_versions h ON(h.laboratory_id,h.order_id,h.header_revision)=(o.laboratory_id,o.id,o.header_revision)
  JOIN production_units u ON(u.laboratory_id,u.order_id)=(o.laboratory_id,o.id)
  WHERE o.laboratory_id=$1 AND o.customer_id=$2 AND h.patient_reference LIKE 'Circuito SINTÉTICO %'
   AND a.frozen_at IS NOT NULL AND a.cancelled_at IS NULL AND a.delivered_at IS NULL AND u.status='en_flujo'
  GROUP BY o.id ORDER BY o.id LIMIT 1`,[config.labId,customerId])).rows[0];assert.ok(frozen,'Se requiere UP SINTÉTICA en flujo');
 const route=`/api/v1/captura/ordenes/${frozen.id}/cabecera-productiva`;
 const state=async role=>http.raw(sessions[role],{url:`/api/v1/captura/ordenes/${frozen.id}`,headers:{'x-order-context':contexts[role]}});
 const put=async(role,due)=>{const view=await state(role);assert.equal(view.status,200,JSON.stringify(view.body));return http.post(sessions[role],route,{context_id:contexts[role],expected_order_revision:view.body.revision,
  expected_admin_revision:view.body.admin_revision,requested_due_date:due,reason:'Fecha productiva SINTÉTICA'},
  {extraHeaders:{'x-order-context':contexts[role]}});};
 const before=(await state('coordinacion')).body;const due=(await owner.query("SELECT (current_date+30)::text AS d,(current_date+31)::text AS next")).rows[0];
 const instructions=await http.post(sessions.coordinacion,route,{context_id:contexts.coordinacion,expected_order_revision:before.revision,
  expected_admin_revision:before.admin_revision,instructions:'Instrucciones SINTÉTICAS sin doble permiso',reason:'Solo revisión'},
  {extraHeaders:{'x-order-context':contexts.coordinacion}});
 assert.equal(instructions.status,403,JSON.stringify(instructions.body));
 const denied=await put('tecnico',due.d);assert.equal(denied.status,403,JSON.stringify(denied.body));
 assert.equal((await state('coordinacion')).body.header_revision,before.header_revision);
 const reviewed=await put('coordinacion',due.d);assert.equal(reviewed.status,200,JSON.stringify(reviewed.body));assert.ok(reviewed.body.units.length);
 const managed=await put('recepcion',due.next);assert.equal(managed.status,200,JSON.stringify(managed.body));assert.ok(managed.body.units.length);
 const afterState=(await state('coordinacion')).body;assert.equal(afterState.header.requested_due_date,due.next);
 assert.equal(BigInt(afterState.header_revision),BigInt(before.header_revision)+2n);
 const changes=(await owner.query('SELECT reason FROM production_header_changes WHERE laboratory_id=$1 AND order_id=$2 ORDER BY created_at DESC LIMIT 2',[config.labId,frozen.id])).rows;
 assert.equal(changes.length,2);assert.ok(changes.every(change=>change.reason==='Fecha productiva SINTÉTICA'));
});
