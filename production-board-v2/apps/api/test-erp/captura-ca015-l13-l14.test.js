import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner,config,nuevaApp,cliente,sesion,capturarOrden,aprobarOrden} from './helpers.js';

let app,http,admin,recepcion,tecnico,calidad,finanzas,order,proofCode,channel;
before(async()=>{
 app=await nuevaApp({dispatcher:false});http=cliente(app);
 [admin,recepcion,tecnico,calidad,finanzas]=await Promise.all(
  ['admin','recepcion','tecnico','calidad','finanzas'].map(sesion));
 order=await capturarOrden(http,recepcion,{patient:'CA015 L13 L14 SINTÉTICO'});
 await aprobarOrden(http,admin,order.orderId);
 proofCode=`l13-${randomUUID().slice(0,8)}`;channel=`l13-${randomUUID().slice(0,8)}`;
 await owner.query(`INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,attributes)
  VALUES($1,$2,'pruebas',$3,'Prueba L13 SINTÉTICA',$4)`,
  [config.labId,randomUUID(),proofCode,JSON.stringify({tipos_trabajo:['fija']})]);
 await owner.query(`INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label)
  VALUES($1,$2,'canales_contacto',$3,'Canal L13 SINTÉTICO')`,
  [config.labId,randomUUID(),channel]);
});
after(async()=>{await app?.close();await owner.end();});
const proofs=()=>`/api/v1/captura/ordenes/${order.orderId}/pruebas`;
const fileUrl=()=>`/api/v1/archivos?${new URLSearchParams({entidad:'orden',id:order.orderId,nombre:'L14 SINTÉTICO.pdf',visibilidad:'interna'})}`;
const pdf=Buffer.from('%PDF-1.4\nL14 SINTÉTICO\n%%EOF');
const upload=s=>http.raw(s,{method:'POST',url:fileUrl(),payload:pdf,
 headers:{'content-type':'application/octet-stream','idempotency-key':randomUUID()}});
const eventCount=id=>owner.query('SELECT count(*)::int AS n FROM order_proof_events WHERE laboratory_id=$1 AND proof_id=$2',[config.labId,id]).then(r=>r.rows[0].n);
const withdrawalCount=id=>owner.query('SELECT count(*)::int AS n FROM attachment_withdrawals WHERE laboratory_id=$1 AND attachment_id=$2',[config.labId,id]).then(r=>r.rows[0].n);

test('CA-015/016 L13: capacidad y 403 no crean evento; Recepción envía la prueba',async()=>{
 const created=await http.post(admin,proofs(),{kind:'catalogo',proof_code:proofCode,work_id:order.workIds[0]});
 assert.equal(created.status,201,JSON.stringify(created.body));const id=created.body.proof_id;
 const [can,cannot]=await Promise.all([http.get(recepcion,proofs()),http.get(finanzas,proofs())]);
 assert.equal(can.status,200,JSON.stringify(can.body));assert.equal(cannot.status,200,JSON.stringify(cannot.body));
 assert.equal(can.body.actor.canManageOrders,true);assert.equal(cannot.body.actor.canManageOrders,false);
 const url=`${proofs()}/${id}/eventos`,body={expected_revision:'0',kind:'enviada',channel_code:channel};
 const denied=await http.post(finanzas,url,body);assert.equal(denied.status,403,JSON.stringify(denied.body));
 assert.ok(!('proof_id' in denied.body));assert.equal(await eventCount(id),0);
 const allowed=await http.post(recepcion,url,body);assert.equal(allowed.status,200,JSON.stringify(allowed.body));
 assert.equal(await eventCount(id),1);
});

test('CA-015/016 L14: Técnico y Calidad suben; sólo gestión retira/restaura',async()=>{
 const denied=await upload(finanzas);assert.equal(denied.status,403,JSON.stringify(denied.body));
 assert.ok(!('attachment_id' in denied.body));
 const byTech=await upload(tecnico);assert.equal(byTech.status,201,JSON.stringify(byTech.body));
 const byQuality=await upload(calidad);assert.equal(byQuality.status,201,JSON.stringify(byQuality.body));
 const id=byTech.body.attachment_id,url=`/api/v1/captura/ordenes/${order.orderId}/archivos/${id}`;
 const attempt=await http.post(tecnico,`${url}/retiro`,{reason:'Intento L14 SINTÉTICO'});
 assert.equal(attempt.status,403,JSON.stringify(attempt.body));assert.ok(!('attachment_id' in attempt.body));
 assert.equal(await withdrawalCount(id),0);
 const retired=await http.post(recepcion,`${url}/retiro`,{reason:'Retiro L14 SINTÉTICO'});
 assert.equal(retired.status,200,JSON.stringify(retired.body));
 const restoreDenied=await http.post(tecnico,`${url}/restauracion`,{reason:'Intento L14 SINTÉTICO'});
 assert.equal(restoreDenied.status,403,JSON.stringify(restoreDenied.body));
 assert.equal(await withdrawalCount(id),1);
 const restored=await http.post(recepcion,`${url}/restauracion`,{reason:'Restauración L14 SINTÉTICA'});
 assert.equal(restored.status,200,JSON.stringify(restored.body));
 assert.equal(await withdrawalCount(id),2);
});
