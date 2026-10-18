import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner,config,USERS,sesion,nuevaApp,cliente,capturarOrden} from './helpers.js';

let app,http,order,lab,clinic,other;
const path=()=>`/api/v1/captura/ordenes/${order.orderId}/mensajes`;
const request=(user,contextId,method='GET',body=null)=>http.raw(user,{method,url:path(),payload:body,headers:contextId?{'x-order-context':contextId,'idempotency-key':randomUUID()}:method==='POST'?{'idempotency-key':randomUUID()}:{}});

before(async()=>{
 app=await nuevaApp({dispatcher:false});http=cliente(app);lab=await sesion('recepcion');
 order=await capturarOrden(http,lab,{patient:`Paciente CA238 SINTÉTICO ${randomUUID()}`});
 const admin=await sesion('admin');
 const revision=(await owner.query('SELECT revision::text FROM customer_portal_settings WHERE laboratory_id=$1 AND customer_id=$2',[config.labId,order.customerId])).rows[0].revision;
 const policy=await http.post(admin,`/api/v1/captura/clientes/${order.customerId}/politicas`,{who_creates_orders:'ambos',clinic_approves_orders:false,visibility:['ordenes'],budget_visibility:'todos',budget_user_id:null,branch_required:false,expected_revision:revision,reason:'Hilo CA238 SINTÉTICO'});
 assert.equal(policy.status,200,JSON.stringify(policy.body));
 const dentist=(await owner.query('SELECT requesting_dentist_id FROM order_header_versions WHERE laboratory_id=$1 AND order_id=$2 AND header_revision=1',[config.labId,order.orderId])).rows[0].requesting_dentist_id;
 clinic=[];
 for(const kind of ['clinic_dentist','clinic_staff','clinic_admin']){
  const userId=randomUUID(),contextId=randomUUID();
  await owner.query('INSERT INTO users(laboratory_id,id,display_name) VALUES($1,$2,$3)',[config.labId,userId,`${kind} CA238 SINTÉTICO`]);
  await owner.query('INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,dentist_id) VALUES($1,$2,$3,$4,$5,$6)',[config.labId,contextId,userId,kind,order.customerId,kind==='clinic_dentist'?dentist:null]);
  await owner.query("INSERT INTO order_context_grants(laboratory_id,context_id,permission) VALUES($1,$2,'orders.read')",[config.labId,contextId]);
  clinic.push({kind,user:await sesion(userId),contextId});
 }
 const otherCustomer=(await owner.query("SELECT id FROM customers WHERE laboratory_id=$1 AND kind='clinic' AND active AND id<>$2 LIMIT 1",[config.labId,order.customerId])).rows[0].id;
 const otherId=randomUUID(),otherContext=randomUUID();
 await owner.query('INSERT INTO users(laboratory_id,id,display_name) VALUES($1,$2,$3)',[config.labId,otherId,'Otra clínica CA238 SINTÉTICA']);
 await owner.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id) VALUES($1,$2,$3,'clinic_admin',$4)",[config.labId,otherContext,otherId,otherCustomer]);
 await owner.query("INSERT INTO order_context_grants(laboratory_id,context_id,permission) VALUES($1,$2,'orders.read')",[config.labId,otherContext]);
 other={user:await sesion(otherId),contextId:otherContext};
});
after(async()=>{await app?.close();await owner.end();});

test('CA-238: dentista, personal, administrador y laboratorio comparten exactamente un hilo; otra clínica no lo descubre',async()=>{
 const actors=[...clinic,{kind:'laboratorio',user:lab,contextId:null}];
 for(const [i,actor] of actors.entries()){
  const body={text:`Mensaje ${i+1} CA238 SINTÉTICO`,...(actor.contextId?{context_id:actor.contextId}:{})};
  const sent=await http.post(actor.user,path(),body,{extraHeaders:actor.contextId?{'x-order-context':actor.contextId}:{}});
  assert.equal(sent.status,201,`${actor.kind}: ${JSON.stringify(sent.body)}`);
 }
 const ids=new Set();
 for(const actor of actors){
  const read=await request(actor.user,actor.contextId);assert.equal(read.status,200,`${actor.kind}: ${JSON.stringify(read.body)}`);
  assert.deepEqual(read.body.items.map(item=>item.body),actors.map((_,i)=>`Mensaje ${i+1} CA238 SINTÉTICO`),actor.kind);
  read.body.items.forEach(item=>ids.add(item.id));
 }
 assert.equal(ids.size,4,'un solo hilo de cuatro mensajes');
 const deniedRead=await request(other.user,other.contextId);assert.equal(deniedRead.status,403);
 const deniedWrite=await http.post(other.user,path(),{context_id:other.contextId,text:'Ajeno CA238 SINTÉTICO'},{extraHeaders:{'x-order-context':other.contextId}});assert.equal(deniedWrite.status,403);
 assert.ok(!JSON.stringify(deniedRead.body).includes(order.orderId));assert.ok(!JSON.stringify(deniedWrite.body).includes(order.orderId));
 assert.equal((await owner.query('SELECT count(*)::int n FROM order_messages WHERE laboratory_id=$1 AND order_id=$2',[config.labId,order.orderId])).rows[0].n,4);
});

test('CA-238: borrador privado rechaza chat y orden entregada conserva el hilo solo para lectura',async()=>{
 const draftId=randomUUID(),workId=randomUUID();
 const dentist=(await owner.query('SELECT requesting_dentist_id FROM order_header_versions WHERE laboratory_id=$1 AND order_id=$2 AND header_revision=1',[config.labId,order.orderId])).rows[0].requesting_dentist_id;
 const c=await owner.connect();try{
 await c.query('BEGIN');
 await c.query("INSERT INTO orders(laboratory_id,id,captured_by,submitted_by,submitted_at,contract_version,customer_id,capture_context_id,capture_schema) VALUES($1,$2,$3,NULL,NULL,2,$4,$5,'captura-v1')",[config.labId,draftId,USERS.recepcion,order.customerId,order.contextId]);
 await c.query('INSERT INTO order_header_versions(laboratory_id,order_id,header_revision,patient_reference,requesting_dentist_id) VALUES($1,$2,1,$3,$4)',[config.labId,draftId,`Borrador CA238 SINTÉTICO ${randomUUID()}`,dentist]);
 await c.query('INSERT INTO works(laboratory_id,id,order_id,position) VALUES($1,$2,$3,1)',[config.labId,workId,draftId]);
 await c.query(`INSERT INTO work_versions(laboratory_id,work_id,work_revision,catalog_item_id,catalog_item_version,description,quantity,unit,instructions,details_schema_version,details)
  SELECT laboratory_id,$2,1,catalog_item_id,catalog_item_version,'Borrador CA238 SINTÉTICO',quantity,unit,instructions,details_schema_version,details FROM work_versions WHERE laboratory_id=$1 AND work_id=$3 AND work_revision=1`,[config.labId,workId,order.workIds[0]]);
 await c.query('COMMIT');
 }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
 const draftPost=await http.post(lab,`/api/v1/captura/ordenes/${draftId}/mensajes`,{text:'No debe guardarse'});
 assert.equal(draftPost.status,409,JSON.stringify(draftPost.body));assert.equal(draftPost.body.code,'TRANSICION_INVALIDA');
 await owner.query('UPDATE order_admin SET delivered_at=clock_timestamp(),revision=revision+1 WHERE laboratory_id=$1 AND order_id=$2',[config.labId,order.orderId]);
 const closed=await http.post(lab,path(),{text:'Después de entrega CA238 SINTÉTICO'});assert.equal(closed.status,409,JSON.stringify(closed.body));assert.equal(closed.body.code,'ORDEN_CERRADA');
 for(const actor of [...clinic,{kind:'laboratorio',user:lab,contextId:null}]){
  const read=await request(actor.user,actor.contextId);assert.equal(read.status,200,`${actor.kind}: ${JSON.stringify(read.body)}`);
  assert.equal(read.body.can_write,false);assert.equal(read.body.items.length,4);
 }
 assert.equal((await owner.query('SELECT count(*)::int n FROM order_messages WHERE laboratory_id=$1 AND order_id=$2',[config.labId,order.orderId])).rows[0].n,4);
});
