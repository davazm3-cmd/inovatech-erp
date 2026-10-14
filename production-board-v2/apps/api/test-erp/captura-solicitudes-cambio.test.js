import {before,after,test}from 'node:test';import assert from 'node:assert/strict';import {randomUUID}from 'node:crypto';
import {config,owner,USERS,nuevaApp,cliente,sesion,capturarOrden,aprobarOrden}from './helpers.js';
let app,http,recep,coordinator,staff,other,context,otherContext,labContext,customer;
before(async()=>{
 app=await nuevaApp({dispatcher:false});http=cliente(app);recep=await sesion('recepcion');coordinator=await sesion('coordinador');staff=await sesion('tecnico');other=await sesion('admin');
 customer=(await owner.query("SELECT customer_id FROM customer_profiles WHERE laboratory_id=$1 AND code='CLN-001'",[config.labId])).rows[0].customer_id;
 context=randomUUID();await owner.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id)VALUES($1,$2,$3,'clinic_staff',$4)",[config.labId,context,USERS.tecnico,customer]);
 for(const permission of['orders.create','orders.read'])await owner.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,$3)',[config.labId,context,permission]);
 otherContext=randomUUID();await owner.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id)VALUES($1,$2,$3,'clinic_staff',$4)",[config.labId,otherContext,USERS.admin,customer]);
 for(const permission of['orders.create','orders.read'])await owner.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,$3)',[config.labId,otherContext,permission]);
 labContext=(await owner.query("SELECT id FROM order_contexts WHERE laboratory_id=$1 AND user_id=$2 AND kind='lab_staff'AND customer_id=$3 LIMIT 1",[config.labId,USERS.coordinador,customer])).rows[0]?.id;
 if(!labContext){labContext=randomUUID();await owner.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id)VALUES($1,$2,$3,'lab_staff',$4)",[config.labId,labContext,USERS.coordinador,customer]);for(const p of['orders.read','orders.create'])await owner.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,$3)',[config.labId,labContext,p]);}
 const revision=(await owner.query('SELECT revision::text FROM customer_portal_settings WHERE laboratory_id=$1 AND customer_id=$2',[config.labId,customer])).rows[0]?.revision??'0';
 const policy=await http.post(await sesion('admin'),`/api/v1/captura/clientes/${customer}/politicas`,{who_creates_orders:'ambos',clinic_approves_orders:false,visibility:['ordenes'],budget_visibility:'todos',budget_user_id:null,branch_required:false,expected_revision:revision,reason:'Política SINTÉTICA solicitudes120'});assert.equal(policy.status,200,JSON.stringify(policy.body));
});
after(async()=>{if(app)await app.close();await owner.end();});
const path=o=>`/api/v1/captura/ordenes/${o.orderId}/solicitudes-cambio`;
async function accepted(){const o=await capturarOrden(http,recep,{patient:'Solicitud SINTÉTICA120 '+randomUUID()});await aprobarOrden(http,coordinator,o.orderId);return o;}
async function snapshot(o){return(await owner.query('SELECT revision::text,header_revision::text FROM orders WHERE laboratory_id=$1 AND id=$2',[config.labId,o.orderId])).rows[0];}
async function request(o,kind='cambio'){const b={context_id:context,expected_order_revision:(await snapshot(o)).revision,request_kind:kind,reason:'x'.repeat(500)},key=randomUUID(),r=await http.post(staff,path(o),b,{key});assert.equal(r.status,201,JSON.stringify(r.body));assert.deepEqual((await http.post(staff,path(o),b,{key})).body,r.body);return r.body;}
test('R174 solicitud no altera versión, replay no duplica, retiro propio CAS e historia inmutable',async()=>{
 const o=await accepted(),before=await snapshot(o),r=await request(o);assert.deepEqual(await snapshot(o),before);
 assert.equal((await owner.query('SELECT count(*)::int n FROM order_change_requests WHERE laboratory_id=$1 AND order_id=$2',[config.labId,o.orderId])).rows[0].n,1);
 const foreign=await http.post(other,`${path(o)}/${r.request_id}/retirar`,{context_id:otherContext,expected_revision:r.revision});assert.equal(foreign.status,403,JSON.stringify(foreign.body));assert.equal((await snapshot(o)).revision,before.revision);
 const b={context_id:context,expected_revision:r.revision},key=randomUUID(),withdraw=await http.post(staff,`${path(o)}/${r.request_id}/retirar`,b,{key});assert.equal(withdraw.status,200,JSON.stringify(withdraw.body));assert.deepEqual((await http.post(staff,`${path(o)}/${r.request_id}/retirar`,b,{key})).body,withdraw.body);
 assert.equal((await http.post(staff,`${path(o)}/${r.request_id}/retirar`,b)).status,409);
 const history=(await owner.query('SELECT revision::text,status FROM order_change_request_events WHERE laboratory_id=$1 AND request_id=$2 ORDER BY revision',[config.labId,r.request_id])).rows;assert.deepEqual(history,[{revision:'1',status:'abierta'},{revision:'2',status:'retirada'}]);
 await assert.rejects(owner.query('DELETE FROM order_change_request_events WHERE laboratory_id=$1 AND request_id=$2',[config.labId,r.request_id]),/immutable|inmutable/i);
});
test('R174 rechazo exige motivo y avisa; aplicar sin adaptador no finge versión aceptada',async()=>{
 const o=await accepted(),r=await request(o),b={context_id:labContext,expected_revision:r.revision,status:'aplicada',expected_order_revision:(await snapshot(o)).revision,reason:'Aplicar SINTÉTICO'};
 const result=await http.post(coordinator,`${path(o)}/${r.request_id}/resolver`,b);assert.equal(result.status,409,JSON.stringify(result.body));assert.equal(result.body.code,'CONFIGURACION_PENDIENTE');
 const reject=await http.post(coordinator,`${path(o)}/${r.request_id}/resolver`,{context_id:labContext,expected_revision:r.revision,status:'rechazada',reason:'No fabricar todavía SINTÉTICO'});assert.equal(reject.status,200,JSON.stringify(reject.body));
 assert.equal((await owner.query('SELECT status,decision_reason FROM order_change_requests WHERE laboratory_id=$1 AND id=$2',[config.labId,r.request_id])).rows[0].status,'rechazada');
});
test('R174 límites y esquema estricto; laboratorio no solicita como clínica',async()=>{
 const o=await accepted(),b={context_id:context,expected_order_revision:(await snapshot(o)).revision,request_kind:'cambio',reason:'x'.repeat(501)};
 assert.equal((await http.post(staff,path(o),b)).status,400);b.reason='Cambio SINTÉTICO';b.requested_changes={price:'1'};assert.equal((await http.post(staff,path(o),b)).status,400);
 delete b.requested_changes;b.context_id=labContext;assert.equal((await http.post(coordinator,path(o),b)).status,403);
});
