import {before,after,test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner,config,nuevaApp,cliente,sesion,capturarOrden} from './helpers.js';

let app,http,admin,recepcion,coordinador,tecnico,order,file;
const lab=config.labId;
const entries=async()=> (await owner.query('SELECT seq,previous_visibility,visibility,reason,actor_id,at FROM attachment_visibility_changes WHERE laboratory_id=$1 AND attachment_id=$2 ORDER BY seq',[lab,file])).rows;
const url=()=>`/api/v1/captura/ordenes/${order.orderId}/archivos/${file}/clase`;
before(async()=>{
 app=await nuevaApp({dispatcher:false});http=cliente(app);
 admin=await sesion('admin');recepcion=await sesion('recepcion');coordinador=await sesion('coordinador');tecnico=await sesion('tecnico');
 order=await capturarOrden(http,recepcion);
 const uploaded=await http.raw(recepcion,{method:'POST',url:`/api/v1/archivos?${new URLSearchParams({entidad:'orden',id:order.orderId,nombre:'L21 SINTÉTICO.pdf',visibilidad:'interna'})}`,payload:Buffer.from('%PDF-1.4\nL21 SINTÉTICO\n%%EOF'),headers:{'content-type':'application/octet-stream','idempotency-key':randomUUID()}});
 assert.equal(uploaded.status,201,JSON.stringify(uploaded.body));file=uploaded.body.attachment_id;
});
after(async()=>{await app?.close();await owner.end();});

test('L21: Recepción y Coordinación reclasifican; Técnico 403 sin registro y el historial es inmutable',async()=>{
 const denied=await http.post(tecnico,url(),{visibility:'compartida',reason:'Intento L21 SINTÉTICO'});
 assert.equal(denied.status,403,JSON.stringify(denied.body));assert.equal(denied.body.code,'NO_AUTORIZADO');assert.deepEqual(await entries(),[]);
 const first=await http.post(recepcion,url(),{visibility:'compartida',reason:'Compartir L21 SINTÉTICO'});
 assert.equal(first.status,200,JSON.stringify(first.body));
 const second=await http.post(coordinador,url(),{visibility:'interna',reason:'Restringir L21 SINTÉTICO'});
 assert.equal(second.status,200,JSON.stringify(second.body));
 const rows=await entries();assert.deepEqual(rows.map(x=>[x.seq,x.previous_visibility,x.visibility,x.reason,x.actor_id]),[
  [1,'interna','compartida','Compartir L21 SINTÉTICO',recepcion.user],[2,'compartida','interna','Restringir L21 SINTÉTICO',coordinador.user]]);
 assert.ok(rows.every(x=>x.at));
 assert.equal((await owner.query('SELECT visibility FROM attachments WHERE laboratory_id=$1 AND id=$2',[lab,file])).rows[0].visibility,'interna');
 await assert.rejects(owner.query('UPDATE attachment_visibility_changes SET reason=reason WHERE laboratory_id=$1 AND attachment_id=$2',[lab,file]),/immutable|INMUTABLE|solo|permiso/i);
});

test('L21: motivo obligatorio y orden cerrada impiden la escritura',async()=>{
 const before=await entries();
 const blank=await http.post(admin,url(),{visibility:'compartida',reason:''});assert.equal(blank.status,422,JSON.stringify(blank.body));assert.equal(blank.body.code,'MOTIVO_REQUERIDO');assert.equal((await entries()).length,before.length);
 const over=await http.post(admin,url(),{visibility:'compartida',reason:'X'.repeat(501)});assert.equal(over.status,400);assert.equal((await entries()).length,before.length);
 const state=(await owner.query('SELECT revision::text FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',[lab,order.orderId])).rows[0];
 const closed=await http.post(admin,`/api/v1/tablero/ordenes/${order.orderId}/cancelacion`,{expected_revision:state.revision,reason:'Cierre L21 SINTÉTICO'});
 assert.equal(closed.status,200,JSON.stringify(closed.body));
 const denied=await http.post(admin,url(),{visibility:'compartida',reason:'Cerrada L21 SINTÉTICO'});
 assert.equal(denied.status,409,JSON.stringify(denied.body));assert.equal((await entries()).length,before.length);
});
