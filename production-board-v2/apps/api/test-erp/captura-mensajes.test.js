import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner,config,USERS,sesion,nuevaApp,cliente,capturarOrden} from './helpers.js';
import {validarTextoMensaje,autorizarChat,leerChat} from '../src/dominio/captura-mensajes.js';
let app,http,recepcion,coordinador,tecnico,orden;
before(async()=>{app=await nuevaApp({dispatcher:false});http=cliente(app);recepcion=await sesion('recepcion');coordinador=await sesion('coordinador');const sinPermisos=randomUUID();await owner.query('INSERT INTO users(laboratory_id,id,display_name) VALUES($1,$2,$3)',[config.labId,sinPermisos,'Chat sin permisos · SINTÉTICO']);tecnico=await sesion(sinPermisos);orden=await capturarOrden(http,recepcion);});
after(async()=>{await app?.close();await owner.end();});
const url=()=>`/api/v1/captura/ordenes/${orden.orderId}/mensajes`;
test('F8: texto íntegro, límites en puntos de código y espacios sólo de bordes',()=>{
 assert.equal(validarTextoMensaje(' \u00a0Hola  mundo\n '),'Hola  mundo');
 assert.equal(validarTextoMensaje('😀'.repeat(2000)),'😀'.repeat(2000));
 assert.throws(()=>validarTextoMensaje('😀'.repeat(2000)+'x'),e=>e.status===400&&e.code==='TEXTO_DEMASIADO_LARGO'&&e.message==='El mensaje admite hasta 2,000 caracteres; lleva 2001. Acórtelo para enviarlo.');
 assert.throws(()=>validarTextoMensaje(' \n\ufeff '),e=>e.status===422&&e.code==='CAMPO_OBLIGATORIO');
});
test('F8: 401, CSRF y autoridad antes del contrato de cuerpo',async()=>{
 const noSesion=await app.inject({method:'POST',url:url(),payload:{}});assert.equal(noSesion.statusCode,401);
 const csrf=await http.raw(recepcion,{method:'POST',url:url(),payload:{text:'Hola'},headers:{'x-csrf-token':'incorrecto','idempotency-key':randomUUID()}});assert.equal(csrf.status,403);
 // Usuario propio sin permisos: no descubre el esquema aunque el cuerpo sea inválido.
 const denegado=await http.post(tecnico,url(),{});assert.equal(denegado.status,403,JSON.stringify(denegado.body));
 const autorizado=await http.post(recepcion,url(),{});assert.equal(autorizado.status,400,JSON.stringify(autorizado.body));
});
test('F8: mensaje idempotente, autor congelado y GET no marca lectura',async()=>{
 const key=randomUUID(),body={text:'  Mensaje SINTÉTICO  ',work_id:orden.workIds[0]};
 const r=await http.post(recepcion,url(),body,{key});assert.equal(r.status,201,JSON.stringify(r.body));
 const retry=await http.post(recepcion,url(),body,{key});assert.equal(retry.status,201);assert.deepEqual(retry.body,r.body);
 const hilo=await http.get(coordinador,url());assert.equal(hilo.status,200,JSON.stringify(hilo.body));
 assert.equal(hilo.body.items.length,1);assert.equal(hilo.body.items[0].body,'Mensaje SINTÉTICO');assert.equal(hilo.body.unread_count,1);
 const row=(await owner.query('SELECT author_name,author_role FROM order_messages WHERE laboratory_id=$1 AND id=$2',[config.labId,r.body.message_id])).rows[0];
 assert.ok(row.author_name);assert.ok(row.author_role);
 const lectura=(await owner.query('SELECT * FROM order_message_reads WHERE laboratory_id=$1 AND order_id=$2 AND user_id=$3',[config.labId,orden.orderId,USERS.coordinador])).rows;assert.equal(lectura.length,0);
 const events=(await owner.query("SELECT data FROM order_events WHERE laboratory_id=$1 AND order_id=$2 AND type='mensaje_enviado'",[config.labId,orden.orderId])).rows;
 assert.equal(events.length,1);assert.ok(!JSON.stringify(events).includes('Mensaje SINTÉTICO'));
});
test('F8: marca por persona, idempotente y nunca retrocede ni lee futuro',async()=>{
 const r=await http.post(coordinador,url()+'/lectura',{last_read_seq:1});assert.equal(r.status,200,JSON.stringify(r.body));
 const retry=await http.post(coordinador,url()+'/lectura',{last_read_seq:1},{key:r.key});assert.deepEqual(retry.body,r.body);
 assert.equal((await http.get(coordinador,url())).body.unread_count,0);
 assert.equal((await http.get(recepcion,url())).body.last_read_seq,0);
 const atras=await http.post(coordinador,url()+'/lectura',{last_read_seq:0});assert.equal(atras.status,200);assert.equal(atras.body.last_read_seq,'1');assert.equal(atras.body.revision,r.body.revision);
 const futuro=await http.post(coordinador,url()+'/lectura',{last_read_seq:2});assert.equal(futuro.status,422);assert.equal(futuro.body.code,'LECTURA_FUTURA');
});
test('F8: rechazo sin truncar, ni mensaje, ni evento adicional',async()=>{
 const antes=(await owner.query('SELECT count(*)::int n FROM order_messages WHERE laboratory_id=$1 AND order_id=$2',[config.labId,orden.orderId])).rows[0].n;
 for(const text of ['X'.repeat(2001),' \n ']){const r=await http.post(recepcion,url(),{text});assert.ok([400,422].includes(r.status),JSON.stringify(r.body));}
 assert.equal((await owner.query('SELECT count(*)::int n FROM order_messages WHERE laboratory_id=$1 AND order_id=$2',[config.labId,orden.orderId])).rows[0].n,antes);
 const ajeno=await http.post(recepcion,url(),{text:'Hola',work_id:randomUUID()});assert.equal(ajeno.status,422);assert.equal(ajeno.body.code,'TRABAJO_INCOMPATIBLE');
});
test('F8: portal contextual y avisos revalidan permisos al listar, contar y marcar',async()=>{
 const admin=await sesion('admin'),user=randomUUID(),ctx=randomUUID();
 const dentist=(await owner.query('SELECT requesting_dentist_id FROM order_header_versions WHERE laboratory_id=$1 AND order_id=$2 AND header_revision=1',[config.labId,orden.orderId])).rows[0].requesting_dentist_id;
 await owner.query('INSERT INTO users(laboratory_id,id,display_name) VALUES($1,$2,$3)',[config.labId,user,'Dentista Chat · SINTÉTICO']);
 await owner.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,dentist_id) VALUES($1,$2,$3,'clinic_dentist',$4,$5)",[config.labId,ctx,user,orden.customerId,dentist]);
 await owner.query("INSERT INTO order_context_grants(laboratory_id,context_id,permission) VALUES($1,$2,'orders.read')",[config.labId,ctx]);
 const portal=await sesion(user),revision=(await owner.query('SELECT revision::text revision FROM customer_portal_settings WHERE laboratory_id=$1 AND customer_id=$2',[config.labId,orden.customerId])).rows[0].revision;
 const policy=await http.post(admin,`/api/v1/captura/clientes/${orden.customerId}/politicas`,{who_creates_orders:'ambos',clinic_approves_orders:false,visibility:['ordenes'],budget_visibility:'todos',budget_user_id:null,branch_required:false,expected_revision:revision,reason:'Política Chat SINTÉTICA'});assert.equal(policy.status,200,JSON.stringify(policy.body));
 const sent=await http.post(recepcion,url(),{text:'Mensaje para dentista SINTÉTICO'});assert.equal(sent.status,201,JSON.stringify(sent.body));
 const avisos=await http.get(portal,'/api/v1/avisos');assert.equal(avisos.status,200,JSON.stringify(avisos.body));
 const notice=avisos.body.items.find(x=>x.kind==='captura.mensaje_clinica'&&x.entity_id===orden.orderId);assert.ok(notice,JSON.stringify(avisos.body));assert.equal(avisos.body.counts.total,'1');
 const get=await http.raw(portal,{url:url(),headers:{'x-order-context':ctx}});assert.equal(get.status,200);
 const mensaje=await http.post(portal,url(),{context_id:ctx,text:'Respuesta de clínica SINTÉTICA'});assert.equal(mensaje.status,201,JSON.stringify(mensaje.body));
 // Revocación del contexto específico: desaparece incluso el folio de un aviso previamente enviado.
 await owner.query('UPDATE order_contexts SET active=false WHERE laboratory_id=$1 AND id=$2',[config.labId,ctx]);
 const denied=await http.raw(portal,{url:url(),headers:{'x-order-context':ctx}});assert.equal(denied.status,403);
 const otherContext=randomUUID(),otherCustomer=(await owner.query("SELECT id FROM customers WHERE laboratory_id=$1 AND kind='clinic' AND id<>$2 AND active LIMIT 1",[config.labId,orden.customerId])).rows[0].id;
 await owner.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id) VALUES($1,$2,$3,'clinic_admin',$4)",[config.labId,otherContext,user,otherCustomer]);
 await owner.query("INSERT INTO order_context_grants(laboratory_id,context_id,permission) VALUES($1,$2,'orders.read')",[config.labId,otherContext]);
 const hidden=await http.get(portal,'/api/v1/avisos');assert.equal(hidden.status,200);assert.equal(hidden.body.counts.total,'0');assert.equal(hidden.body.items.length,0);
 const marked=await http.post(portal,'/api/v1/avisos/lectura',{ids:[notice.id],leido:true});assert.equal(marked.status,200);assert.equal(marked.body.changed,'0');
 assert.equal((await owner.query('SELECT count(*)::int n FROM notification_reads WHERE laboratory_id=$1 AND notification_id=$2 AND user_id=$3',[config.labId,notice.id,user])).rows[0].n,0);
});

test('F8: orden cerrada conserva lectura y rechaza nuevos mensajes',async()=>{
 const o=await capturarOrden(http,recepcion),path=`/api/v1/captura/ordenes/${o.orderId}/mensajes`;
 const sent=await http.post(recepcion,path,{text:'Antes de cerrar'});assert.equal(sent.status,201,JSON.stringify(sent.body));
 const admin=await sesion('admin'),state=(await owner.query('SELECT revision::text revision FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',[config.labId,o.orderId])).rows[0];
 const cancelled=await http.post(admin,`/api/v1/tablero/ordenes/${o.orderId}/cancelacion`,{expected_revision:state.revision,reason:'Cierre Chat SINTÉTICO'});assert.equal(cancelled.status,200,JSON.stringify(cancelled.body));
 const reading=await http.get(coordinador,path);assert.equal(reading.status,200);assert.equal(reading.body.can_write,false);assert.equal(reading.body.items[0].body,'Antes de cerrar');
 const denied=await http.post(recepcion,path,{text:'Después'});assert.equal(denied.status,409,JSON.stringify(denied.body));assert.equal(denied.body.code,'ORDEN_CERRADA');
 const mark=await http.post(coordinador,path+'/lectura',{last_read_seq:1});assert.equal(mark.status,200);
});
test('F8: borrador nativo privado y presupuesto publicado respetan dueño y política vigente',async()=>{
 const c=await owner.connect();try{
 await c.query('BEGIN');
 const id=randomUUID();
 const source=(await c.query('SELECT h.requesting_dentist_id FROM order_header_versions h WHERE laboratory_id=$1 AND order_id=$2 AND header_revision=1',[config.labId,orden.orderId])).rows[0];
 await c.query(`INSERT INTO orders(laboratory_id,id,captured_by,submitted_by,submitted_at,contract_version,customer_id,capture_context_id,capture_schema) VALUES($1,$2,$3,NULL,NULL,2,$4,$5,'captura-v1')`,[config.labId,id,USERS.recepcion,orden.customerId,orden.contextId]);
 await c.query(`INSERT INTO order_header_versions(laboratory_id,order_id,header_revision,patient_reference,requesting_dentist_id) VALUES($1,$2,1,'Presupuesto Chat SINTÉTICO',$3)`,[config.labId,id,source.requesting_dentist_id]);
 const work=randomUUID();
 await c.query('INSERT INTO works(laboratory_id,id,order_id,position)VALUES($1,$2,$3,1)',[config.labId,work,id]);
 await c.query(`INSERT INTO work_versions(laboratory_id,work_id,work_revision,catalog_item_id,catalog_item_version,description,quantity,unit,instructions,details_schema_version,details)
  SELECT laboratory_id,$2,1,catalog_item_id,catalog_item_version,'Presupuesto Chat trabajo SINTÉTICO',quantity,unit,instructions,details_schema_version,details FROM work_versions WHERE laboratory_id=$1 AND work_id=$3 AND work_revision=1`,[config.labId,work,orden.workIds[0]]);
 const auth={laboratory_id:config.labId,user_id:USERS.recepcion,grants:[{permission:'ordenes.leer',scope:'laboratorio'}]};
 await assert.rejects(autorizarChat(c,config,auth,{orderId:id}),e=>e.status===409&&e.code==='TRANSICION_INVALIDA');
 await assert.rejects(autorizarChat(c,config,{...auth,user_id:USERS.coordinador},{orderId:id}),e=>e.status===403);
 // Estado nativo real de publicación, con operación e historia100; no se fabrica cotización105.
 const key=randomUUID();await c.query(`INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash,requesting_dentist_id,order_id,contract_version,customer_id,context_id,capture_schema) VALUES($1,$2,$3,'publicarPresupuestoCaptura','SINTETICO',$4,$5,2,$6,$7,'captura-v1')`,[config.labId,USERS.recepcion,key,source.requesting_dentist_id,id,orden.customerId,orden.contextId]);
 await c.query('UPDATE orders SET revision=revision+1 WHERE laboratory_id=$1 AND id=$2',[config.labId,id]);
 await c.query('UPDATE order_admin SET published_at=clock_timestamp(),published_by=$3,quote_valid_until=current_date+1,revision=revision+1 WHERE laboratory_id=$1 AND order_id=$2',[config.labId,id,USERS.recepcion]);
 await c.query(`INSERT INTO order_state_changes(laboratory_id,id,order_id,order_revision,kind,from_state,to_state,side,actor_id,context_id,operation_id) VALUES($1,$2,$3,2,'publicacion','borrador','presupuesto','laboratorio',$4,$5,$6)`,[config.labId,randomUUID(),id,USERS.recepcion,orden.contextId,key]);
 await c.query("UPDATE operations SET status='confirmed',http_status=200,result='{}' WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3",[config.labId,USERS.recepcion,key]);
 await c.query('SET CONSTRAINTS ALL IMMEDIATE');
 assert.equal((await leerChat(c,config,auth,{orderId:id})).can_write,true);
 const user=randomUUID(),ctx=randomUUID();await c.query('INSERT INTO users(laboratory_id,id,display_name)VALUES($1,$2,$3)',[config.labId,user,'Presupuesto Chat · SINTÉTICO']);
 await c.query(`INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id)VALUES($1,$2,$3,'clinic_admin',$4)`,[config.labId,ctx,user,orden.customerId]);
 await c.query(`INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,'orders.read')`,[config.labId,ctx]);
 const portalAuth={laboratory_id:config.labId,user_id:user};
 await c.query("UPDATE customer_portal_settings SET capture_confirmed_at=clock_timestamp(),budget_visibility='designada',budget_user_id=$3,revision=revision+1 WHERE laboratory_id=$1 AND customer_id=$2",[config.labId,orden.customerId,USERS.recepcion]);
 assert.equal((await autorizarChat(c,config,portalAuth,{orderId:id,contextId:ctx})).side,'clinica','R231 administrador siempre ve presupuesto');
 await c.query("UPDATE customer_portal_settings SET capture_confirmed_at=clock_timestamp(),budget_visibility='todos',budget_user_id=NULL,revision=revision+1 WHERE laboratory_id=$1 AND customer_id=$2",[config.labId,orden.customerId]);
 assert.equal((await autorizarChat(c,config,portalAuth,{orderId:id,contextId:ctx})).side,'clinica');
 }finally{await c.query('ROLLBACK');c.release();}
});
