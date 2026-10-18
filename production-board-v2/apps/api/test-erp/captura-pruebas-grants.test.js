import {before,after,test} from 'node:test';import assert from 'node:assert/strict';import {randomUUID} from 'node:crypto';
import {owner,config,nuevaApp,cliente,sesion,capturarOrden,aprobarOrden} from './helpers.js';
let app,http,lab,portal,order,ctx,user,dentist,code,channel;
before(async()=>{
 app=await nuevaApp({dispatcher:false});http=cliente(app);lab=await sesion('admin');const recep=await sesion('recepcion');order=await capturarOrden(http,recep,{patient:'Pruebas P8 SINTÉTICAS'});
 const revision=(await owner.query('SELECT revision::text FROM customer_portal_settings WHERE laboratory_id=$1 AND customer_id=$2',[config.labId,order.customerId])).rows[0].revision;
 const policy=await http.post(lab,`/api/v1/captura/clientes/${order.customerId}/politicas`,{who_creates_orders:'ambos',clinic_approves_orders:false,visibility:['ordenes'],budget_visibility:'todos',budget_user_id:null,branch_required:false,expected_revision:revision,reason:'Política P8 SINTÉTICA'});assert.equal(policy.status,200,JSON.stringify(policy.body));
 await aprobarOrden(http,lab,order.orderId);
 dentist=(await owner.query('SELECT requesting_dentist_id FROM orders o JOIN order_header_versions h ON(h.laboratory_id,h.order_id,h.header_revision)=(o.laboratory_id,o.id,o.header_revision)WHERE o.laboratory_id=$1 AND o.id=$2',[config.labId,order.orderId])).rows[0].requesting_dentist_id;
 user=randomUUID();ctx=randomUUID();await owner.query("INSERT INTO users(laboratory_id,id,display_name)VALUES($1,$2,'Dentista P8 SINTÉTICO')",[config.labId,user]);
 await owner.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,dentist_id)VALUES($1,$2,$3,'clinic_dentist',$4,$5)",[config.labId,ctx,user,order.customerId,dentist]);
 await owner.query("INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,'orders.read')",[config.labId,ctx]);portal=await sesion(user);
 code='p8-'+randomUUID().slice(0,8);channel='ch-'+randomUUID().slice(0,8);
 await owner.query("INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,attributes)VALUES($1,$2,'pruebas',$3,'Prueba P8 SINTÉTICA',$4)",[config.labId,randomUUID(),code,JSON.stringify({tipos_trabajo:['fija']})]);
 await owner.query("INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label)VALUES($1,$2,'canales_contacto',$3,'Canal P8 SINTÉTICO')",[config.labId,randomUUID(),channel]);
});
after(async()=>{await app?.close();await owner.end();});
const path=()=>`/api/v1/captura/ordenes/${order.orderId}/pruebas`;
async function enviada(){const created=await http.post(lab,path(),{kind:'catalogo',proof_code:code,work_id:order.workIds[0]});assert.equal(created.status,201,JSON.stringify(created.body));const sent=await http.post(lab,`${path()}/${created.body.proof_id}/eventos`,{expected_revision:'0',kind:'enviada',channel_code:channel});assert.equal(sent.status,200,JSON.stringify(sent.body));return created.body.proof_id;}
test('P8: leer no concede aprobar; grant approve específico permite y no autoriza pedir ajuste',async()=>{
 const first=await enviada();let r=await http.post(portal,`${path()}/${first}/eventos`,{context_id:ctx,expected_revision:'1',kind:'aprobada'});assert.equal(r.status,403,JSON.stringify(r.body));assert.equal(r.body.code,'NO_AUTORIZADO');
 assert.equal((await owner.query('SELECT count(*)::int AS n FROM order_proof_events WHERE laboratory_id=$1 AND proof_id=$2',[config.labId,first])).rows[0].n,1);
 await owner.query("INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,'proofs.approve')",[config.labId,ctx]);
 r=await http.post(portal,`${path()}/${first}/eventos`,{context_id:ctx,expected_revision:'1',kind:'aprobada'});assert.equal(r.status,200,JSON.stringify(r.body));assert.equal(r.body.state,'aprobada');
 const second=await enviada();r=await http.post(portal,`${path()}/${second}/eventos`,{context_id:ctx,expected_revision:'1',kind:'requiere_ajuste',note:'Ajuste SINTÉTICO'});assert.equal(r.status,403,JSON.stringify(r.body));
 await owner.query("INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,'proofs.request_adjustments')",[config.labId,ctx]);
 r=await http.post(portal,`${path()}/${second}/eventos`,{context_id:ctx,expected_revision:'1',kind:'requiere_ajuste',note:'Ajuste SINTÉTICO'});assert.equal(r.status,200,JSON.stringify(r.body));assert.equal(r.body.state,'requiere_ajuste');
});
