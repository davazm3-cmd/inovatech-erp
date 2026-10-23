import {before,after,test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner,config,sesion,nuevaApp,cliente,capturarOrden,aprobarOrden} from './helpers.js';

let app,http,lab,portal,foreign,order,context,otherContext,requestId;
const pdf=Buffer.from('%PDF-1.4\nP9 SINTÉTICO\n%%EOF');
const count=async()=>Number((await owner.query('SELECT count(*)::int n FROM order_change_request_attachments WHERE laboratory_id=$1 AND request_id=$2',[config.labId,requestId])).rows[0].n);
const upload=(session,ctx,request=null,name='P9-solicitud.pdf',content=pdf)=>http.raw(session,{method:'POST',url:`/api/v1/archivos?${new URLSearchParams({entidad:'orden',id:order.orderId,nombre:name,visibilidad:'compartida',...(request?{solicitud_cambio:request}:{})})}`,payload:content,headers:{'content-type':'application/octet-stream','idempotency-key':randomUUID(),'x-order-context':ctx}});

before(async()=>{
 app=await nuevaApp({dispatcher:false});http=cliente(app);lab=await sesion('admin');
 order=await capturarOrden(http,await sesion('recepcion'),{patient:`P9 solicitud SINTÉTICA ${randomUUID()}`});
 const policyRevision=(await owner.query('SELECT revision::text FROM customer_portal_settings WHERE laboratory_id=$1 AND customer_id=$2',[config.labId,order.customerId])).rows[0].revision;
 const policy=await http.post(lab,`/api/v1/captura/clientes/${order.customerId}/politicas`,{who_creates_orders:'ambos',clinic_approves_orders:false,visibility:['ordenes'],budget_visibility:'todos',budget_user_id:null,branch_required:false,expected_revision:policyRevision,reason:'P9 solicitud SINTÉTICA'});
 assert.equal(policy.status,200,JSON.stringify(policy.body));
 await aprobarOrden(http,lab,order.orderId);
 const user=randomUUID(),other=randomUUID();context=randomUUID();otherContext=randomUUID();
 for(const [id,label] of [[user,'Solicitante P9'],[other,'Ajeno P9']])await owner.query('INSERT INTO users(laboratory_id,id,display_name) VALUES($1,$2,$3)',[config.labId,id,`${label} SINTÉTICO`]);
 for(const [id,actor] of [[context,user],[otherContext,other]]){
  await owner.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id) VALUES($1,$2,$3,'clinic_admin',$4)",[config.labId,id,actor,order.customerId]);
  for(const permission of ['orders.read','orders.create'])await owner.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission) VALUES($1,$2,$3)',[config.labId,id,permission]);
 }
 portal=await sesion(user);foreign=await sesion(other);
 const revision=(await owner.query('SELECT revision::text FROM orders WHERE laboratory_id=$1 AND id=$2',[config.labId,order.orderId])).rows[0].revision;
 const request=await http.post(portal,`/api/v1/captura/ordenes/${order.orderId}/solicitudes-cambio`,{context_id:context,expected_order_revision:revision,request_kind:'cambio',reason:'Adjunto posterior SINTÉTICO',attachment_ids:[]});
 assert.equal(request.status,201,JSON.stringify(request.body));requestId=request.body.request_id;
});
after(async()=>{await app?.close();await owner.end();});

test('P9: subida posterior solo en solicitud propia abierta, ligada e íntegra',async()=>{
 const direct=await upload(portal,context);assert.equal(direct.status,409,JSON.stringify(direct.body));assert.equal(await count(),0);
 const other=await upload(foreign,otherContext,requestId,'P9-ajeno.pdf');assert.equal(other.status,403,JSON.stringify(other.body));assert.ok(!('attachment_id' in other.body));assert.equal(await count(),0);
 const own=await upload(portal,context,requestId);assert.equal(own.status,201,JSON.stringify(own.body));assert.equal(await count(),1);
 const linked=(await owner.query('SELECT a.file_name,octet_length(c.content) AS bytes FROM order_change_request_attachments l JOIN attachments a ON(a.laboratory_id,a.id)=(l.laboratory_id,l.attachment_id) JOIN attachment_contents c ON(c.laboratory_id,c.attachment_id)=(a.laboratory_id,a.id) WHERE l.laboratory_id=$1 AND l.request_id=$2',[config.labId,requestId])).rows[0];
 assert.equal(linked.file_name,'P9-solicitud.pdf');assert.equal(linked.bytes,pdf.length);
 const list=await http.raw(portal,{url:`/api/v1/captura/ordenes/${order.orderId}/solicitudes-cambio`,headers:{'x-order-context':context}});
 assert.equal(list.status,200,JSON.stringify(list.body));assert.ok(list.body.items.find(r=>r.id===requestId).attached_after_acceptance.some(r=>r.attachment_id===own.body.attachment_id));
});

test('P9: límite configurado rechaza archivo sin vínculo ni contenido',async()=>{
 const current=(await owner.query("SELECT v.payload FROM settings_current s JOIN settings_versions v ON(v.laboratory_id,v.scope,v.revision)=(s.laboratory_id,s.scope,s.revision) WHERE s.laboratory_id=$1 AND s.scope='archivos.politica'",[config.labId])).rows[0].payload;
 const limit=Math.min(60,Number(current.limites_mib.pdf));assert.ok(limit>0&&limit<=60);
 const content=Buffer.alloc(limit*1048576+1,0x20);content.write('%PDF-1.4\n');
 const before=await count(),oversized=await upload(portal,context,requestId,'P9-grande.pdf',content);
 assert.equal(oversized.status,413,JSON.stringify(oversized.body));assert.ok(!('attachment_id' in oversized.body));assert.equal(await count(),before);
});

test('P9: solicitud retirada rechaza nueva subida sin persistencia',async()=>{
 const before=await count(),retire=await http.post(portal,`/api/v1/captura/ordenes/${order.orderId}/solicitudes-cambio/${requestId}/retirar`,{context_id:context,expected_revision:'1'});
 assert.equal(retire.status,200,JSON.stringify(retire.body));
 const denied=await upload(portal,context,requestId,'P9-cerrada.pdf');assert.equal(denied.status,403,JSON.stringify(denied.body));assert.ok(!('attachment_id' in denied.body));assert.equal(await count(),before);
});

test('P9: orden cerrada rechaza archivo ligado aunque la solicitud siga abierta',async()=>{
 const revision=(await owner.query('SELECT revision::text FROM orders WHERE laboratory_id=$1 AND id=$2',[config.labId,order.orderId])).rows[0].revision;
 const created=await http.post(portal,`/api/v1/captura/ordenes/${order.orderId}/solicitudes-cambio`,{context_id:context,expected_order_revision:revision,request_kind:'cambio',reason:'Solicitud para cierre P9 SINTÉTICA',attachment_ids:[]});
 assert.equal(created.status,201,JSON.stringify(created.body));
 // Estado de cierre sintético: esta focal prueba la guarda del archivo, no el comando de cancelación.
 await owner.query('UPDATE order_admin SET delivered_at=clock_timestamp(),revision=revision+1 WHERE laboratory_id=$1 AND order_id=$2',[config.labId,order.orderId]);
 const before=Number((await owner.query('SELECT count(*)::int n FROM attachments WHERE laboratory_id=$1 AND entity=$2 AND entity_id=$3',[config.labId,'orden',order.orderId])).rows[0].n);
 const denied=await upload(portal,context,created.body.request_id,'P9-orden-cerrada.pdf');
 assert.equal(denied.status,409,JSON.stringify(denied.body));assert.ok(!('attachment_id' in denied.body));
 const after=Number((await owner.query('SELECT count(*)::int n FROM attachments WHERE laboratory_id=$1 AND entity=$2 AND entity_id=$3',[config.labId,'orden',order.orderId])).rows[0].n);
 assert.equal(after,before);
 assert.equal(Number((await owner.query('SELECT count(*)::int n FROM order_change_request_attachments WHERE laboratory_id=$1 AND request_id=$2',[config.labId,created.body.request_id])).rows[0].n),0);
});
