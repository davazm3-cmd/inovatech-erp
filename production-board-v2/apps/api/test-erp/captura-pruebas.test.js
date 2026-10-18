import {before,after,test} from 'node:test';import assert from 'node:assert/strict';import {randomUUID} from 'node:crypto';
import {config,owner,nuevaApp,cliente,sesion,capturarOrden,aprobarOrden} from './helpers.js';
let app,http,recep,order,code;
before(async()=>{app=await nuevaApp({dispatcher:false});http=cliente(app);recep=await sesion('recepcion');order=await capturarOrden(http,recep,{patient:'Pruebas SINTÉTICAS propias'});code='p-'+randomUUID().slice(0,8);
 await owner.query("INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,attributes)VALUES($1,$2,'pruebas',$3,'Prueba de estructura SINTÉTICA',$4)",[config.labId,randomUUID(),code,JSON.stringify({tipos_trabajo:['fija']})]);});
after(async()=>{if(app)await app.close();await owner.end();});
const path=()=>`/api/v1/captura/ordenes/${order.orderId}/pruebas`;
test('CA136/137: plan por trabajo, nombre congelado, idempotencia, sin versión propia/precio',async()=>{
 const b={context_id:order.contextId,kind:'catalogo',proof_code:code,work_id:order.workIds[0]},key=randomUUID(),a=await http.post(recep,path(),b,{key});assert.equal(a.status,201,JSON.stringify(a.body));assert.deepEqual((await http.post(recep,path(),b,{key})).body,a.body);
 const list=await http.raw(recep,{url:path(),headers:{'x-order-context':order.contextId}});assert.equal(list.status,200,JSON.stringify(list.body));const p=list.body.items.find(p=>p.id===a.body.proof_id);assert.equal(p.name,'Prueba de estructura SINTÉTICA');assert.equal(p.work_id,order.workIds[0]);assert.equal(p.state,'creada');assert.deepEqual(p.events,[]);
 await assert.rejects(owner.query('DELETE FROM order_proofs WHERE laboratory_id=$1 AND id=$2',[config.labId,p.id]),/immutable/);
 const o=(await owner.query('SELECT revision::text FROM orders WHERE laboratory_id=$1 AND id=$2',[config.labId,order.orderId])).rows[0];assert.equal(o.revision,'1');
 const columns=(await owner.query("SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name='order_proofs'")).rows.map(x=>x.column_name);assert.ok(!columns.some(x=>/price|amount|cost|committed|version/.test(x)));
});
test('CA136: Otro sin política explícita no inventa admisión',async()=>{
 assert.equal((await owner.query("SELECT 1 FROM settings_current WHERE laboratory_id=$1 AND scope='ordenes.pruebas'",[config.labId])).rowCount,0,'La prueba exige política ausente, no altera configuración.');
 const r=await http.post(recep,path(),{context_id:order.contextId,kind:'otro',other_text:'Paso SINTÉTICO',work_id:order.workIds[0]});assert.equal(r.status,409,JSON.stringify(r.body));assert.equal(r.body.code,'CONFIGURACION_PENDIENTE');
});
test('CA142: evento operativo antes de aceptación rechazado y cancelar plan conserva fila',async()=>{
 const a=await http.post(recep,path(),{context_id:order.contextId,kind:'catalogo',proof_code:code,work_id:order.workIds[0]});assert.equal(a.status,201,JSON.stringify(a.body));const url=`${path()}/${a.body.proof_id}/eventos`;
 const r=await http.post(recep,url,{context_id:order.contextId,expected_revision:'0',kind:'enviada',channel_code:'prueba'});assert.equal(r.status,409,JSON.stringify(r.body));assert.equal(r.body.code,'ORDEN_NO_ACEPTADA');
 const channel='c-'+randomUUID().slice(0,8);await owner.query("INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label)VALUES($1,$2,'canales_contacto',$3,'Canal SINTÉTICO')",[config.labId,randomUUID(),channel]);
 const gone=await http.post(recep,url,{context_id:order.contextId,expected_revision:'0',kind:'cancelada',channel_code:channel,note:'Cambio del plan SINTÉTICO'});assert.equal(gone.status,200,JSON.stringify(gone.body));assert.equal(gone.body.state,'cancelada');
 const events=(await owner.query('SELECT kind,note,attempt FROM order_proof_events WHERE laboratory_id=$1 AND proof_id=$2',[config.labId,a.body.proof_id])).rows;assert.deepEqual(events,[{kind:'cancelada',note:'Cambio del plan SINTÉTICO',attempt:1}]);
});
test('CA137: cancelar una prueba enviada conserva ambos eventos y la fila',async()=>{
 const own=await capturarOrden(http,recep,{patient:'Prueba enviada SINTÉTICA'});
 const a=await http.post(recep,`/api/v1/captura/ordenes/${own.orderId}/pruebas`,{context_id:own.contextId,kind:'catalogo',proof_code:code,work_id:own.workIds[0]});assert.equal(a.status,201,JSON.stringify(a.body));
 await aprobarOrden(http,await sesion('admin'),own.orderId);
 const channel='c-'+randomUUID().slice(0,8);await owner.query("INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label)VALUES($1,$2,'canales_contacto',$3,'Canal SINTÉTICO')",[config.labId,randomUUID(),channel]);
 const url=`/api/v1/captura/ordenes/${own.orderId}/pruebas/${a.body.proof_id}/eventos`;
 const sent=await http.post(recep,url,{context_id:own.contextId,expected_revision:'0',kind:'enviada',channel_code:channel});assert.equal(sent.status,200,JSON.stringify(sent.body));
 const cancelled=await http.post(recep,url,{context_id:own.contextId,expected_revision:sent.body.revision,kind:'cancelada',channel_code:channel,note:'Paso retirado SINTÉTICO'});assert.equal(cancelled.status,200,JSON.stringify(cancelled.body));assert.equal(cancelled.body.state,'cancelada');
 const events=(await owner.query('SELECT kind,note,attempt FROM order_proof_events WHERE laboratory_id=$1 AND proof_id=$2 ORDER BY seq',[config.labId,a.body.proof_id])).rows;
 assert.deepEqual(events,[{kind:'enviada',note:null,attempt:1},{kind:'cancelada',note:'Paso retirado SINTÉTICO',attempt:1}]);
 const list=await http.raw(recep,{url:`/api/v1/captura/ordenes/${own.orderId}/pruebas`,headers:{'x-order-context':own.contextId}});assert.equal(list.status,200,JSON.stringify(list.body));assert.equal(list.body.items.find(p=>p.id===a.body.proof_id)?.state,'cancelada');
});
