import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner,config,USERS,sesion,nuevaApp,cliente,capturarOrden} from './helpers.js';

let app,http,order,labA,labB,clinicA,clinicB,ctxA,ctxB;
const messagePath=()=>`/api/v1/captura/ordenes/${order.orderId}/mensajes`;
const getChat=(session,contextId=null)=>http.raw(session,{url:messagePath(),headers:contextId?{'x-order-context':contextId}:{}});
const messages=async session=>{
 const r=await http.get(session,'/api/v1/avisos');assert.equal(r.status,200,JSON.stringify(r.body));
 return r.body.items.filter(n=>n.entity_id===order.orderId&&n.kind.startsWith('captura.mensaje_'));
};

before(async()=>{
 app=await nuevaApp({dispatcher:false});http=cliente(app);
 labA=await sesion('coordinador');labB=await sesion('admin');
 order=await capturarOrden(http,await sesion('recepcion'),{patient:`Paciente chat CA240 SINTÉTICO ${randomUUID()}`});
 const dentist=(await owner.query('SELECT requesting_dentist_id FROM order_header_versions WHERE laboratory_id=$1 AND order_id=$2 AND header_revision=1',[config.labId,order.orderId])).rows[0].requesting_dentist_id;
 const revision=(await owner.query('SELECT revision::text FROM customer_portal_settings WHERE laboratory_id=$1 AND customer_id=$2',[config.labId,order.customerId])).rows[0].revision;
 const policy=await http.post(labB,`/api/v1/captura/clientes/${order.customerId}/politicas`,{who_creates_orders:'ambos',clinic_approves_orders:false,visibility:['ordenes'],budget_visibility:'todos',budget_user_id:null,branch_required:false,expected_revision:revision,reason:'Portal chat CA240 SINTÉTICO'});
 assert.equal(policy.status,200,JSON.stringify(policy.body));
 const users=[];
 for(const label of ['Dentista A CA240 SINTÉTICO','Dentista B CA240 SINTÉTICO']){
  const userId=randomUUID(),contextId=randomUUID();users.push({userId,contextId});
  await owner.query('INSERT INTO users(laboratory_id,id,display_name) VALUES($1,$2,$3)',[config.labId,userId,label]);
  await owner.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,dentist_id) VALUES($1,$2,$3,'clinic_dentist',$4,$5)",[config.labId,contextId,userId,order.customerId,dentist]);
  await owner.query("INSERT INTO order_context_grants(laboratory_id,context_id,permission) VALUES($1,$2,'orders.read')",[config.labId,contextId]);
 }
 [{user:clinicA,context:ctxA},{user:clinicB,context:ctxB}]=await Promise.all(users.map(async u=>({user:await sesion(u.userId),context:u.contextId})));
});
after(async()=>{await app?.close();await owner.end();});

test('CA240: cuatro personas, aviso al otro lado sin texto, lectura individual y revocación',async()=>{
 const folio=(await owner.query('SELECT folio FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',[config.labId,order.orderId])).rows[0].folio;
 const labName=(await owner.query('SELECT display_name FROM users WHERE laboratory_id=$1 AND id=$2',[config.labId,USERS.coordinador])).rows[0].display_name;
 const textLab=`Texto PRIVADO laboratorio ${randomUUID()}`;
 const sent=await http.post(labA,messagePath(),{text:textLab});assert.equal(sent.status,201,JSON.stringify(sent.body));
 const [noticeA,noticeB]=await Promise.all([messages(clinicA),messages(clinicB)]);
 assert.equal(noticeA.length,1);assert.equal(noticeB.length,1);
 assert.equal(noticeA[0].kind,'captura.mensaje_clinica');assert.equal(noticeB[0].kind,'captura.mensaje_clinica');
 for(const n of [...noticeA,...noticeB]){assert.equal(n.entity_id,order.orderId);assert.ok(n.title.includes(folio));assert.ok(n.body.includes(labName));assert.ok(!JSON.stringify(n).includes(textLab));}
 assert.notEqual(noticeA[0].id,noticeB[0].id,'cada destinatario tiene aviso dirigido');
 assert.equal((await messages(labA)).length,0);assert.equal((await messages(labB)).length,0,'el lado autor no recibe su aviso');
 const beforeA=await getChat(clinicA,ctxA),beforeB=await getChat(clinicB,ctxB);
 assert.equal(beforeA.status,200);assert.equal(beforeB.status,200);
 assert.equal(beforeA.body.unread_count,1);assert.equal(beforeB.body.unread_count,1);
 assert.equal(beforeA.body.last_read_seq,0,'GET de fondo no marca lectura');
 const opened=await http.post(clinicA,messagePath()+'/lectura',{context_id:ctxA,last_read_seq:Number(beforeA.body.last_seq)},{extraHeaders:{'x-order-context':ctxA}});
 assert.equal(opened.status,200,JSON.stringify(opened.body));
 assert.equal((await getChat(clinicA,ctxA)).body.unread_count,0);
 assert.equal((await getChat(clinicB,ctxB)).body.unread_count,1,'otra persona de clínica sigue sin leer');
 const textClinic=`Texto PRIVADO clínica ${randomUUID()}`;
 const replied=await http.post(clinicB,messagePath(),{context_id:ctxB,text:textClinic},{extraHeaders:{'x-order-context':ctxB}});
 assert.equal(replied.status,201,JSON.stringify(replied.body));
 const [labNoticeA,labNoticeB]=await Promise.all([messages(labA),messages(labB)]);
 assert.equal(labNoticeA.length,1);assert.equal(labNoticeB.length,1);
 for(const n of [...labNoticeA,...labNoticeB]){assert.equal(n.kind,'captura.mensaje_laboratorio');assert.equal(n.entity_id,order.orderId);assert.ok(n.title.includes(folio));assert.ok(n.body.includes('Dentista B CA240 SINTÉTICO'));assert.ok(!JSON.stringify(n).includes(textClinic));}
 const events=(await owner.query("SELECT type,title,detail,data FROM order_events WHERE laboratory_id=$1 AND order_id=$2 AND type='mensaje_enviado' ORDER BY at,id",[config.labId,order.orderId])).rows;
 assert.equal(events.length,2);assert.ok(events.every(e=>e.title==='Mensaje enviado'));
 for(const e of events){assert.ok(!JSON.stringify(e).includes(textLab));assert.ok(!JSON.stringify(e).includes(textClinic));}
 assert.equal((await getChat(labA)).body.unread_count,1,'el autor no cuenta su mensaje');
 assert.equal((await getChat(labB)).body.unread_count,2,'el segundo usuario del laboratorio no ha abierto el chat');
 const labOpened=await http.post(labA,messagePath()+'/lectura',{last_read_seq:2});
 assert.equal(labOpened.status,200,JSON.stringify(labOpened.body));
 assert.equal((await getChat(labA)).body.unread_count,0,'abrir el laboratorio marca solo a esta persona');
 assert.equal((await getChat(labB)).body.unread_count,2,'la segunda persona del laboratorio conserva su pendiente');
 await owner.query('UPDATE order_contexts SET active=false WHERE laboratory_id=$1 AND id=$2',[config.labId,ctxA]);
 assert.equal((await getChat(clinicA,ctxA)).status,403);
 const unrelated=(await owner.query("SELECT id FROM customers WHERE laboratory_id=$1 AND kind='clinic' AND id<>$2 AND active LIMIT 1",[config.labId,order.customerId])).rows[0].id,otherContext=randomUUID();
 await owner.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id) VALUES($1,$2,$3,'clinic_admin',$4)",[config.labId,otherContext,clinicA.user,unrelated]);
 await owner.query("INSERT INTO order_context_grants(laboratory_id,context_id,permission) VALUES($1,$2,'orders.read')",[config.labId,otherContext]);
 assert.equal((await messages(clinicA)).length,0,'el aviso dirigido se oculta al revocar');
 assert.equal((await messages(clinicB)).length,1,'el otro destinatario conserva su aviso');
 const mark=await http.post(clinicA,'/api/v1/avisos/lectura',{ids:[noticeA[0].id],leido:true});
 assert.equal(mark.status,200);assert.equal(mark.body.changed,'0','el aviso revocado no se puede marcar');
});
