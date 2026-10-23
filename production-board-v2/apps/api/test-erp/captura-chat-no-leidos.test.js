import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner,config,USERS,sesion,nuevaApp,cliente,capturarOrden} from './helpers.js';
import {prepararContextoSondas,conceptoSonda,definicionSonda,lineaSonda,trabajoSonda,cuerpoSonda} from './captura-paridad-clinica-builder.mjs';
import {IDENTIDADES} from '../src/semillas/identidades.js';

// Chat por orden visible (David, 2026-10-20): las listas y la pestaña de Producción muestran cuántos mensajes del otro lado
// no ha leído la persona de la sesión. Consultar el contador nunca marca como leído (R-240) y solo cuenta órdenes cuyo chat
// esa persona puede abrir: sin borradores privados, sin órdenes de otra clínica.
let app,http,recepcion,coordinador,admin,env;
before(async()=>{app=await nuevaApp({dispatcher:false});http=cliente(app);recepcion=await sesion('recepcion');coordinador=await sesion('coordinador');admin=await sesion('admin');env=await prepararContextoSondas(http,admin);});
after(async()=>{await app?.close();await owner.end();});
const noLeidos=(s,ids,ctx=null)=>http.raw(s,{url:`/api/v1/captura/mensajes/no-leidos?order_ids=${ids.join(',')}`,headers:ctx?{'x-order-context':ctx}:{}});
const lecturas=(orderId,userId)=>owner.query('SELECT count(*)::int n FROM order_message_reads WHERE laboratory_id=$1 AND order_id=$2 AND user_id=$3',[config.labId,orderId,userId]).then(r=>r.rows[0].n);

test('Chat no leídos: cuenta por persona lo que escribió otra y la consulta no marca lectura',async()=>{
 const o=await capturarOrden(http,recepcion),path=`/api/v1/captura/ordenes/${o.orderId}/mensajes`;
 const sinMensajes=await noLeidos(coordinador,[o.orderId]);assert.equal(sinMensajes.status,200,JSON.stringify(sinMensajes.body));
 assert.deepEqual(sinMensajes.body.items,[{order_id:o.orderId,unread_count:0,last_seq:0}]);
 for(const text of ['Primero SINTÉTICO','Segundo SINTÉTICO'])assert.equal((await http.post(recepcion,path,{text})).status,201);
 const r=await noLeidos(coordinador,[o.orderId]);assert.equal(r.status,200);
 assert.deepEqual(r.body.items,[{order_id:o.orderId,unread_count:2,last_seq:2}]);
 assert.equal((await noLeidos(coordinador,[o.orderId])).body.items[0].unread_count,2,'consultar dos veces no cambia el conteo');
 assert.equal(await lecturas(o.orderId,USERS.coordinador),0,'el contador no escribe lecturas');
 assert.equal((await noLeidos(recepcion,[o.orderId])).body.items[0].unread_count,0,'lo propio no cuenta como pendiente');
 assert.equal((await http.post(coordinador,path+'/lectura',{last_read_seq:1})).status,200);
 assert.equal((await noLeidos(coordinador,[o.orderId])).body.items[0].unread_count,1);
});

test('Chat no leídos: omite borradores privados, órdenes inexistentes y valida la lista',async()=>{
 const item=await conceptoSonda(env,definicionSonda());
 const borrador=await env.post('/api/v1/captura/ordenes',cuerpoSonda(env,[trabajoSonda(item,lineaSonda(item,{arch:'superior',teeth:[{tooth:11,role:'unidad'}]}))]));
 assert.equal(borrador.status,201,JSON.stringify(borrador.body));
 const o=await capturarOrden(http,recepcion);
 const r=await noLeidos(admin,[borrador.body.order_id,randomUUID(),o.orderId]);assert.equal(r.status,200,JSON.stringify(r.body));
 assert.deepEqual(r.body.items.map(x=>x.order_id),[o.orderId],'solo las órdenes cuyo chat se puede abrir');
 assert.equal((await noLeidos(admin,['no-es-uuid'])).status,400);
 assert.equal((await noLeidos(admin,Array.from({length:101},()=>randomUUID()))).status,400,'hasta 100 órdenes por consulta');
 assert.equal((await app.inject({url:`/api/v1/captura/mensajes/no-leidos?order_ids=${o.orderId}`})).statusCode,401);
});

test('Chat no leídos: el portal sembrado de CL-01 cuenta lo del laboratorio y no ve otra clínica',async()=>{
 const personal=IDENTIDADES.find(x=>x.username==='personal-clinica'),dentista=IDENTIDADES.find(x=>x.username==='dentista-clinica');
 const ctxs=(await owner.query(`SELECT oc.user_id,oc.id,oc.kind,cp.code FROM order_contexts oc JOIN customer_profiles cp ON (cp.laboratory_id,cp.customer_id)=(oc.laboratory_id,oc.customer_id)
  WHERE oc.laboratory_id=$1 AND oc.user_id=ANY($2::uuid[]) AND oc.active`,[config.labId,[personal.userId,dentista.userId]])).rows;
 assert.deepEqual(ctxs.map(x=>[x.user_id,x.kind,x.code]).sort(),[[personal.userId,'clinic_staff','CLN-001'],[dentista.userId,'clinic_dentist','CLN-001']].sort(),'la semilla da portal en CL-01 a ambos');
 const portal=(await owner.query('SELECT capture_confirmed_at,visibility FROM customer_portal_settings ps JOIN customer_profiles cp ON (cp.laboratory_id,cp.customer_id)=(ps.laboratory_id,ps.customer_id) WHERE ps.laboratory_id=$1 AND cp.code=$2',[config.labId,'CLN-001'])).rows[0];
 assert.ok(portal.capture_confirmed_at);assert.ok(portal.visibility.includes('ordenes'));
 const ctx=ctxs.find(x=>x.user_id===personal.userId).id,s=await sesion(personal.userId);
 const propia=await capturarOrden(http,recepcion),ajena=await capturarOrden(http,recepcion,{customerCode:'CLN-002'});
 assert.equal((await http.post(recepcion,`/api/v1/captura/ordenes/${propia.orderId}/mensajes`,{text:'Para la clínica SINTÉTICO'})).status,201);
 const r=await noLeidos(s,[propia.orderId,ajena.orderId],ctx);assert.equal(r.status,200,JSON.stringify(r.body));
 assert.deepEqual(r.body.items,[{order_id:propia.orderId,unread_count:1,last_seq:1}]);
 assert.equal(await lecturas(propia.orderId,personal.userId),0);
});
