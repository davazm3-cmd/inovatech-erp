import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner,config,USERS,nuevaApp,cliente,sesion,capturarOrden} from './helpers.js';

test('S2-A L14: tres permisos de subida, uno de retiro/restauración y cero escritura denegada',async()=>{
 const app=await nuevaApp({dispatcher:false});
 try{
  const http=cliente(app),reception=await sesion('recepcion');
  const order=await capturarOrden(http,reception,{patient:'L14 facultades SINTÉTICO'});
  const rights=['ordenes.gestionar','produccion.operar','calidad.inspeccionar'];
  await owner.query(`DELETE FROM role_permissions rp USING user_roles ur WHERE rp.laboratory_id=$1
   AND ur.laboratory_id=rp.laboratory_id AND ur.role_id=rp.role_id AND ur.user_id=$2
   AND rp.permission=ANY($3::text[])`,[config.labId,USERS.recepcion,rights]);
  await owner.query('DELETE FROM user_grants WHERE laboratory_id=$1 AND user_id=$2 AND permission=ANY($3::text[])',[config.labId,USERS.recepcion,rights]);
  const files=async()=>(await owner.query("SELECT count(*)::int n FROM attachments WHERE laboratory_id=$1 AND entity='orden' AND entity_id=$2",[config.labId,order.orderId])).rows[0].n;
  const withdrawals=async id=>(await owner.query('SELECT count(*)::int n FROM attachment_withdrawals WHERE laboratory_id=$1 AND attachment_id=$2',[config.labId,id])).rows[0].n;
  const pdf=Buffer.from('%PDF-1.4\nL14 SINTÉTICO\n%%EOF');
  const upload=()=>http.raw(reception,{method:'POST',url:`/api/v1/archivos?${new URLSearchParams({entidad:'orden',id:order.orderId,nombre:`L14-${randomUUID()}.pdf`,visibilidad:'interna'})}`,payload:pdf,headers:{'content-type':'application/octet-stream','idempotency-key':randomUUID()}});
  let r=await upload();assert.equal(r.status,403,JSON.stringify(r.body));assert.equal(await files(),0);
  for(const permission of rights){
   const grant=randomUUID();
   await owner.query("INSERT INTO user_grants(id,laboratory_id,user_id,permission,scope) VALUES($1,$2,$3,$4,'laboratorio')",[grant,config.labId,USERS.recepcion,permission]);
   r=await upload();assert.equal(r.status,201,`${permission}: ${JSON.stringify(r.body)}`);
   const id=r.body.attachment_id,url=`/api/v1/captura/ordenes/${order.orderId}/archivos/${id}`;
   assert.ok(id);assert.equal(await files(),rights.indexOf(permission)+1);
   if(permission==='ordenes.gestionar'){
    let event=await http.post(reception,`${url}/retiro`,{reason:'Retiro L14 SINTÉTICO'});
    assert.equal(event.status,200,JSON.stringify(event.body));assert.equal(await withdrawals(id),1);
    event=await http.post(reception,`${url}/restauracion`,{reason:'Restauración L14 SINTÉTICA'});
    assert.equal(event.status,200,JSON.stringify(event.body));assert.equal(await withdrawals(id),2);
   }else{
    for(const operation of ['retiro','restauracion']){
     const event=await http.post(reception,`${url}/${operation}`,{reason:'Intento L14 SINTÉTICO'});
     assert.equal(event.status,403,`${permission}/${operation}: ${JSON.stringify(event.body)}`);
     assert.ok(!('attachment_id' in event.body));assert.equal(await withdrawals(id),0);
    }
   }
   await owner.query('DELETE FROM user_grants WHERE id=$1',[grant]);
   r=await upload();assert.equal(r.status,403,`${permission} revocado: ${JSON.stringify(r.body)}`);
   assert.ok(!('attachment_id' in r.body));assert.equal(await files(),rights.indexOf(permission)+1);
  }
 }finally{await app.close();await owner.end();}
});
