import test,{before,after} from 'node:test';import assert from 'node:assert/strict';import {randomUUID} from 'node:crypto';
import {owner,config,USERS,sesion,nuevaApp,cliente,capturarOrden} from './helpers.js';
let app,http,admin,recepcion,orden;before(async()=>{app=await nuevaApp({dispatcher:false});http=cliente(app);admin=await sesion('admin');recepcion=await sesion('recepcion');orden=await capturarOrden(http,recepcion);});after(async()=>{await app?.close();await owner.end();});
const path=()=>`/api/v1/captura/ordenes/${orden.orderId}/escaneos`;
const revisions=async()=> (await owner.query('SELECT o.revision::text AS order_revision,o.header_revision::text,a.revision::text AS admin_revision FROM orders o JOIN order_admin a ON(a.laboratory_id,a.order_id)=(o.laboratory_id,o.id) WHERE o.laboratory_id=$1 AND o.id=$2',[config.labId,orden.orderId])).rows[0];
let first,second,third;
test('CA149: enlace exacto,idempotente y sin cambios de revisión ni contenido descargado',async()=>{const before=await revisions(),url='https://Escaneos.ejemplo.test/Archivo?Token=AB%2FCD#Fragmento';const r=await http.post(admin,path(),{url});assert.equal(r.status,201,JSON.stringify(r.body));first=r.body.link_id;const retry=await http.post(admin,path(),{url},{key:r.key});assert.deepEqual(retry.body,r.body);const list=await http.get(admin,path());assert.equal(list.status,200);assert.equal(list.body.items.length,1);assert.equal(list.body.items[0].url,url);assert.equal(list.body.items[0].valid,true);assert.equal(list.body.items[0].current,true);assert.equal(list.body.items[0].added_by,admin.user);assert.ok(list.body.items[0].added_by_name);assert.match(list.body.items[0].added_at,/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d+Z$/);assert.ok(Number.isFinite(Date.parse(list.body.items[0].added_at)));assert.deepEqual(await revisions(),before);});
test('CA246: reemplazo, adicional e histórico conservan autor, fecha, eventos y revisiones',async()=>{
 const before=await revisions();
 const r=await http.post(admin,path(),{url:'https://escaneos.ejemplo.test/2'});
 assert.equal(r.status,201,JSON.stringify(r.body));assert.equal(r.body.replaces_link_id,first);second=r.body.link_id;assert.deepEqual(await revisions(),before);
 const extra=await http.post(admin,path(),{url:'https://escaneos.ejemplo.test/3',additional:true});
 assert.equal(extra.status,201,JSON.stringify(extra.body));assert.equal(extra.body.replaces_link_id,null);third=extra.body.link_id;assert.deepEqual(await revisions(),before);
 const old=await http.post(admin,path(),{url:'https://escaneos.ejemplo.test/4',replaces_link_id:first});
 assert.equal(old.status,409);assert.equal(old.body.code,'ENLACE_NO_VIGENTE');assert.equal(old.body.message,'El enlace que quiere reemplazar ya no está vigente. Revise los enlaces de la orden y vuelva a intentarlo.');
 const missing=await http.post(admin,path(),{url:'https://escaneos.ejemplo.test/4'});assert.equal(missing.status,422);assert.equal(missing.body.code,'ENLACE_REEMPLAZO_REQUERIDO');
 const items=(await http.get(admin,path())).body.items;
 assert.deepEqual(items.filter(x=>x.current).map(x=>x.id).sort(),[second,third].sort());
 for(const id of [first,second,third]){const item=items.find(x=>x.id===id);assert.ok(item);assert.equal(item.added_by,admin.user);assert.ok(item.added_by_name);assert.ok(Number.isFinite(Date.parse(item.added_at)));}
 assert.equal(items.find(x=>x.id===first).current,false);assert.equal(items.find(x=>x.id===first).url,'https://Escaneos.ejemplo.test/Archivo?Token=AB%2FCD#Fragmento');
 assert.equal(items.find(x=>x.id===second).replaces_link_id,first);assert.equal(items.find(x=>x.id===third).replaces_link_id,null);
 const events=(await owner.query("SELECT actor_id,data FROM order_events WHERE laboratory_id=$1 AND order_id=$2 AND type='enlace_agregado' ORDER BY at,id",[config.labId,orden.orderId])).rows;
 assert.equal(events.length,3);assert.deepEqual(events.map(x=>x.data.link_id).sort(),[first,second,third].sort());assert.ok(events.every(x=>x.actor_id===admin.user));assert.ok(!JSON.stringify(events).includes('https://'));
 assert.deepEqual(await revisions(),before);
});
test('CA149: retiro lógico con motivo conserva enlace,historia y revisión',async()=>{const before=await revisions();const bad=await http.post(admin,path()+`/${third}/retiro`,{reason:''});assert.equal(bad.status,400);const r=await http.post(admin,path()+`/${third}/retiro`,{reason:'Motivo SINTÉTICO'});assert.equal(r.status,200,JSON.stringify(r.body));const again=await http.post(admin,path()+`/${third}/retiro`,{reason:'Otro motivo SINTÉTICO'});assert.equal(again.status,409);const item=(await http.get(admin,path())).body.items.find(x=>x.id===third);assert.ok(item.withdrawn_at);assert.equal(item.current,false);assert.equal(item.url,'https://escaneos.ejemplo.test/3');assert.equal(item.added_by,admin.user);assert.ok(item.added_by_name);assert.match(item.added_at,/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d+Z$/);assert.ok(Number.isFinite(Date.parse(item.added_at)));assert.match(item.withdrawn_at,/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d+Z$/);assert.ok(Number.isFinite(Date.parse(item.withdrawn_at)));assert.deepEqual(await revisions(),before);const events=(await owner.query("SELECT type,data,actor_id FROM order_events WHERE laboratory_id=$1 AND order_id=$2 AND type IN('enlace_agregado','enlace_retirado')",[config.labId,orden.orderId])).rows;assert.equal(events.filter(x=>x.type==='enlace_agregado').length,3);assert.equal(events.filter(x=>x.type==='enlace_retirado').length,1);assert.ok(events.every(x=>x.actor_id===admin.user));assert.ok(!JSON.stringify(events).includes('https://'));});
test('CA149: cada URL inválida comunica su causa y no queda guardada',async()=>{
 const count=async()=> (await owner.query('SELECT count(*)::int n FROM order_scan_links WHERE laboratory_id=$1 AND order_id=$2',[config.labId,orden.orderId])).rows[0].n;
 const before=await count(),long='https://ejemplo.test/'+'x'.repeat(2049-'https://ejemplo.test/'.length);
 const generic='El enlace de escaneo debe empezar con https:// y no llevar usuario, contraseña ni puerto.';
 const cases=[
  ['http://ejemplo.test/1',422,'ENLACE_INVALIDO',generic],
  ['https://u:p@ejemplo.test/1',422,'ENLACE_INVALIDO',generic],
  ['https://ejemplo.test:443/1',422,'ENLACE_INVALIDO',generic],
  ['https://ejemplo.test/a\\b',422,'ENLACE_INVALIDO','El enlace de escaneo no puede llevar barras invertidas.'],
  ['https://ejemplo.test/a\u200b',422,'ENLACE_INVALIDO','El enlace de escaneo no puede llevar espacios, caracteres de control ni invisibles.'],
  [long,400,'TEXTO_DEMASIADO_LARGO','El enlace de escaneo admite hasta 2,048 caracteres; lleva 2049.'],
 ];
 for(const [url,status,code,message] of cases){
  const r=await http.post(admin,path(),{url,additional:true});
  assert.equal(r.status,status,JSON.stringify({url,body:r.body}));
  assert.equal(r.body.code,code,url);
  assert.equal(r.body.message,message,url);
  assert.equal(await count(),before,url);
 }
});
test('CA149: el primer enlace aceptado se retira sin borrar autor, fecha ni subir versiones',async()=>{
 const fresh=await capturarOrden(http,recepcion,{patient:`Retiro inicial SINTÉTICO ${randomUUID()}`});
 const freshPath=`/api/v1/captura/ordenes/${fresh.orderId}/escaneos`;
 const rev=async()=> (await owner.query('SELECT o.revision::text AS order_revision,o.header_revision::text,a.revision::text AS admin_revision FROM orders o JOIN order_admin a ON(a.laboratory_id,a.order_id)=(o.laboratory_id,o.id) WHERE o.laboratory_id=$1 AND o.id=$2',[config.labId,fresh.orderId])).rows[0];
 const before=await rev(),url='https://escaneos.laboratorio-vertice.test/1';
 const add=await http.post(admin,freshPath,{url});assert.equal(add.status,201,JSON.stringify(add.body));assert.deepEqual(await rev(),before);
 const remove=await http.post(admin,`${freshPath}/${add.body.link_id}/retiro`,{reason:'Retiro inicial SINTÉTICO'});assert.equal(remove.status,200,JSON.stringify(remove.body));assert.deepEqual(await rev(),before);
 const listed=await http.get(admin,freshPath);assert.equal(listed.status,200,JSON.stringify(listed.body));assert.equal(listed.body.items.length,1);
 const link=listed.body.items[0];assert.equal(link.id,add.body.link_id);assert.equal(link.url,url);assert.equal(link.current,false);assert.equal(link.added_by,admin.user);assert.ok(link.added_by_name);assert.ok(Number.isFinite(Date.parse(link.added_at)));assert.ok(Number.isFinite(Date.parse(link.withdrawn_at)));
 const events=(await owner.query("SELECT type,actor_id,data FROM order_events WHERE laboratory_id=$1 AND order_id=$2 AND type IN('enlace_agregado','enlace_retirado') ORDER BY at,id",[config.labId,fresh.orderId])).rows;
 assert.deepEqual(events.map(x=>x.type),['enlace_agregado','enlace_retirado']);assert.ok(events.every(x=>x.actor_id===admin.user&&x.data.link_id===add.body.link_id));
});
test('CA149: portal revalida contexto y cierre bloquea nueva escritura',async()=>{
 const user=randomUUID(),ctx=randomUUID(),dentist=(await owner.query('SELECT requesting_dentist_id FROM order_header_versions WHERE laboratory_id=$1 AND order_id=$2 AND header_revision=1',[config.labId,orden.orderId])).rows[0].requesting_dentist_id;
 await owner.query('INSERT INTO users(laboratory_id,id,display_name)VALUES($1,$2,$3)',[config.labId,user,'Escaneo portal SINTÉTICO']);await owner.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,dentist_id)VALUES($1,$2,$3,'clinic_dentist',$4,$5)",[config.labId,ctx,user,orden.customerId,dentist]);await owner.query("INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,'orders.read'),($1,$2,'orders.create')",[config.labId,ctx]);
 const rev=(await owner.query('SELECT revision::text revision FROM customer_portal_settings WHERE laboratory_id=$1 AND customer_id=$2',[config.labId,orden.customerId])).rows[0].revision;const policy=await http.post(admin,`/api/v1/captura/clientes/${orden.customerId}/politicas`,{who_creates_orders:'ambos',clinic_approves_orders:false,visibility:['ordenes'],budget_visibility:'todos',budget_user_id:null,branch_required:false,expected_revision:rev,reason:'Política escaneo SINTÉTICA'});assert.equal(policy.status,200,JSON.stringify(policy.body));
 const portal=await sesion(user),r=await http.post(portal,path(),{context_id:ctx,url:'https://escaneos.ejemplo.test/portal',additional:true});assert.equal(r.status,201,JSON.stringify(r.body));
 const reader=await http.raw(portal,{url:path(),headers:{'x-order-context':ctx}});assert.equal(reader.status,200);
 await owner.query('UPDATE order_contexts SET active=false WHERE laboratory_id=$1 AND id=$2',[config.labId,ctx]);assert.equal((await http.raw(portal,{url:path(),headers:{'x-order-context':ctx}})).status,403);
 const revision=(await owner.query('SELECT revision::text revision FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',[config.labId,orden.orderId])).rows[0].revision;const cancelled=await http.post(admin,`/api/v1/tablero/ordenes/${orden.orderId}/cancelacion`,{expected_revision:revision,reason:'Cierre escaneo SINTÉTICO'});assert.equal(cancelled.status,200,JSON.stringify(cancelled.body));const denied=await http.post(admin,path(),{url:'https://escaneos.ejemplo.test/cerrada'});assert.equal(denied.status,409);assert.equal(denied.body.code,'ORDEN_CERRADA');assert.equal((await http.get(admin,path())).status,200);
});
