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
async function accepted(patient){const o=await capturarOrden(http,recep,{patient});await aprobarOrden(http,coordinator,o.orderId);return o;}
const leer=(sess,ctx,o)=>http.raw(sess,{url:path(o),headers:{'x-order-context':ctx}});
// El caso visible por el portal (n = 1) lo cubre tests/captura-cierre-d44-cancelacion-caso.e2e.mjs.
// Decisión 44 de cierre (David, 2026-10-21): el metadato de solicitudes trae las otras órdenes del caso para el aviso V-287.
test('D44 el metadato de solicitudes trae case_other_orders: laboratorio cuenta todas, portal solo las visibles, 0 sin caso',async()=>{
 const patient='Caso D44 SINTÉTICO '+randomUUID(),a=await accepted(patient),b=await accepted(patient),solo=await accepted('Sin caso D44 SINTÉTICO '+randomUUID());
 let r=await leer(staff,context,a);assert.equal(r.status,200,JSON.stringify(r.body));assert.equal(r.body.cancellation.case_other_orders,0);
 const caso=await http.post(other,'/api/v1/captura/casos',{order_ids:[a.orderId,b.orderId],group_id:null});assert.equal(caso.status,200,JSON.stringify(caso.body));
 r=await leer(staff,context,a);assert.equal(r.status,200,JSON.stringify(r.body));assert.equal(r.body.cancellation.case_other_orders,0,'portal: la otra orden la capturó el laboratorio y esa clínica no la ve (solo cuenta las visibles)');
 r=await leer(coordinator,labContext,a);assert.equal(r.status,200,JSON.stringify(r.body));assert.equal(r.body.cancellation.case_other_orders,1,'laboratorio: cuenta todas');
 r=await leer(staff,context,solo);assert.equal(r.body.cancellation.case_other_orders,0);
});
