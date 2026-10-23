import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner,config,USERS,nuevaApp,cliente,sesion,capturarOrden} from './helpers.js';

test('S2-A L15: cada permiso alternativo habilita notas y su revocación cierra la escritura',async()=>{
 const app=await nuevaApp({dispatcher:false});
 try{
  const http=cliente(app),reception=await sesion('recepcion');
  const order=await capturarOrden(http,reception,{patient:'L15 permisos alternativos SINTÉTICO'});
  const url=`/api/v1/tablero/ordenes/${order.orderId}/notas`;
  const body={body:'Nota L15 SINTÉTICA',category:'operativa',type:'aviso',priority:'normal'};
  const count=async()=>(await owner.query('SELECT count(*)::int n FROM order_notes WHERE laboratory_id=$1 AND order_id=$2',[config.labId,order.orderId])).rows[0].n;
  const user=USERS.recepcion;
  const rights=['ordenes.gestionar','produccion.operar','calidad.inspeccionar'];
  await owner.query(`DELETE FROM role_permissions rp USING user_roles ur WHERE rp.laboratory_id=$1
   AND ur.laboratory_id=rp.laboratory_id AND ur.role_id=rp.role_id AND ur.user_id=$2
   AND rp.permission=ANY($3::text[])`,[config.labId,user,rights]);
  await owner.query('DELETE FROM user_grants WHERE laboratory_id=$1 AND user_id=$2 AND permission=ANY($3::text[])',[config.labId,user,rights]);
  let expected=0;
  const denied=async(label)=>{
   const r=await http.post(reception,url,body);
   assert.equal(r.status,403,`${label}: ${JSON.stringify(r.body)}`);
   assert.ok(!('note_id' in r.body),`${label}: sin identificador privado`);
   assert.equal(await count(),expected,`${label}: sin escritura`);
  };
  await denied('sin los tres permisos');
  for(const permission of rights){
   const grant=randomUUID();
   await owner.query('INSERT INTO user_grants(id,laboratory_id,user_id,permission,scope) VALUES($1,$2,$3,$4,\'laboratorio\')',[grant,config.labId,user,permission]);
   const r=await http.post(reception,url,{...body,body:`Nota L15 ${permission} SINTÉTICA`});
   assert.equal(r.status,201,`${permission}: ${JSON.stringify(r.body)}`);
   expected++;
   assert.equal(await count(),expected,`${permission}: nota persistida`);
   await owner.query('DELETE FROM user_grants WHERE id=$1',[grant]);
   await denied(`${permission} revocado`);
  }
 }finally{await app.close();await owner.end();}
});
