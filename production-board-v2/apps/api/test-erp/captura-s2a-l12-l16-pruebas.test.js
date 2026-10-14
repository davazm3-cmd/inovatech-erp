import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner,config,nuevaApp,cliente,sesion,capturarOrden,aprobarOrden} from './helpers.js';

test('S2-A L13: respuesta presencial solo sin portal activo y con trazabilidad completa',async()=>{
 const app=await nuevaApp({dispatcher:false});
 try{
  const http=cliente(app),reception=await sesion('recepcion'),admin=await sesion('admin');
  const order=await capturarOrden(http,reception,{patient:'L13 respuesta SINTÉTICA'});
  await aprobarOrden(http,admin,order.orderId);
  const dentist=(await owner.query('SELECT requesting_dentist_id FROM order_header_versions WHERE laboratory_id=$1 AND order_id=$2 AND header_revision=1',[config.labId,order.orderId])).rows[0].requesting_dentist_id;
  const code=`l13-${randomUUID().slice(0,8)}`,channel=`ch-${randomUUID().slice(0,8)}`;
  await owner.query("INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,attributes) VALUES($1,$2,'pruebas',$3,'Prueba L13 SINTÉTICA',$4)",[config.labId,randomUUID(),code,JSON.stringify({tipos_trabajo:['fija']})]);
  await owner.query("INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label) VALUES($1,$2,'canales_contacto',$3,'Canal L13 SINTÉTICO')",[config.labId,randomUUID(),channel]);
  const base=`/api/v1/captura/ordenes/${order.orderId}/pruebas`;
  const events=async id=>(await owner.query('SELECT kind,channel_code,actor_id,on_behalf_dentist_id,note,at FROM order_proof_events WHERE laboratory_id=$1 AND proof_id=$2 ORDER BY seq',[config.labId,id])).rows;
  const create=async()=>{const r=await http.post(admin,base,{kind:'catalogo',proof_code:code,work_id:order.workIds[0]});assert.equal(r.status,201,JSON.stringify(r.body));return r.body.proof_id;};
  const first=await create(),firstUrl=`${base}/${first}/eventos`;
  let r=await http.post(reception,firstUrl,{expected_revision:'0',kind:'enviada',channel_code:channel});
  assert.equal(r.status,200,JSON.stringify(r.body));
  const response={expected_revision:'1',kind:'aprobada',channel_code:channel,on_behalf_dentist_id:dentist,note:'Respuesta presencial L13 SINTÉTICA'};
  r=await http.post(reception,firstUrl,response);
  assert.equal(r.status,200,JSON.stringify(r.body));
  let history=await events(first);
  assert.deepEqual(history.map(x=>x.kind),['enviada','aprobada']);
  assert.equal(history[1].channel_code,channel);assert.equal(history[1].actor_id,reception.user);
  assert.equal(history[1].on_behalf_dentist_id,dentist);assert.equal(history[1].note,response.note);assert.ok(history[1].at);
  const portalUser=randomUUID(),portalContext=randomUUID();
  await owner.query("INSERT INTO users(laboratory_id,id,display_name) VALUES($1,$2,'Dentista activo L13 SINTÉTICO')",[config.labId,portalUser]);
  await owner.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,dentist_id) VALUES($1,$2,$3,'clinic_dentist',$4,$5)",[config.labId,portalContext,portalUser,order.customerId,dentist]);
  await owner.query("INSERT INTO order_context_grants(laboratory_id,context_id,permission) VALUES($1,$2,'orders.read')",[config.labId,portalContext]);
  const second=await create(),secondUrl=`${base}/${second}/eventos`;
  r=await http.post(reception,secondUrl,{expected_revision:'0',kind:'enviada',channel_code:channel});
  assert.equal(r.status,200,JSON.stringify(r.body));
  r=await http.post(reception,secondUrl,response);
  assert.deepEqual([r.status,r.body.code],[422,'DENTISTA_CON_PORTAL']);
  assert.ok(!('proof_id' in r.body));
  history=await events(second);assert.deepEqual(history.map(x=>x.kind),['enviada'],'rechazo sin evento');
 }finally{await app.close();await owner.end();}
});
