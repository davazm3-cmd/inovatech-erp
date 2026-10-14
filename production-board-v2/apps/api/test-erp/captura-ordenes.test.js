import {before,after,test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {config,owner,USERS,nuevaApp,cliente,sesion} from './helpers.js';
let app,http,session,ctx,dentist,item;
const path='/api/v1/captura/ordenes';
const send=(url,body,key=randomUUID())=>http.post(session,url,body,{key,extraHeaders:{'x-order-context':ctx.id}});
const get=url=>http.raw(session,{url,headers:{'x-order-context':ctx.id}});
function body(){return {contract_version:'2',context_id:ctx.id,customer_id:ctx.customer_id,header:{patient_reference:'Paciente API SINTÉTICO',requesting_dentist_id:dentist,dentition:'adulta',received_at:null,requested_due_date:null,instructions:''},tooth_states:[],works:[{client_work_key:randomUUID(),catalog_item_id:item.item_id,catalog_item_version:item.revision,quantity:'1',description:'Descripción SINTÉTICA',instructions:'',urgent:false,requested_due_date:null,lines:[{line_no:1,line_key:randomUUID(),catalog_item_id:item.item_id,catalog_item_version:item.revision,restoration_kind:'definitiva',clinical_data:{},teeth:[{tooth:11,role:'unidad',mouth_order:null}],connectors:[]}]}]};}
before(async()=>{
 await owner.query("INSERT INTO user_grants(id,laboratory_id,user_id,permission,scope)VALUES($1,$2,$3,'catalogo.gestionar','laboratorio')",[randomUUID(),config.labId,USERS.admin]);
 ctx=(await owner.query("SELECT oc.id,cp.customer_id FROM order_contexts oc JOIN customer_profiles cp ON cp.laboratory_id=oc.laboratory_id WHERE oc.laboratory_id=$1 AND oc.user_id=$2 AND oc.kind='lab_staff' AND oc.capture_duty='reception' AND oc.customer_id IS NULL AND cp.code='CLN-001'",[config.labId,USERS.recepcion])).rows[0];assert.ok(ctx);
 dentist=(await owner.query('SELECT dentist_id FROM customer_dentists WHERE laboratory_id=$1 AND customer_id=$2 AND active ORDER BY dentist_id LIMIT 1',[config.labId,ctx.customer_id])).rows[0].dentist_id;
 app=await nuevaApp({dispatcher:false});http=cliente(app);session=await sesion('recepcion');
 const r=await http.post(await sesion('admin'),'/api/v1/captura/catalogo',{item_id:null,expected_revision:null,reason:'Prueba API SINTÉTICA',concept:{category:'fija',display_name:'Corona API SINTÉTICA',unit:'conjunto',details_schema_version:'sin-detalles-v1',synthetic:true,enabled:true,concept_class:'principal',charge_unit:'pieza',material_mode:'incluye_material',restoration_kind:'definitiva',business_days:1,implant_data_policy:null,retention:null,odontogram_symbol:null,odontogram_color:null,allowed_arches:[],double_arch:null,coverages:[],clinical_fields:[],size_axis:null,cut_points:[],separates_extension:null,clasp_includable:null,suggested_proof_codes:[],roles:[{role:'unidad',admits_normal:true,admits_ausente:false,admits_implante:false}],cells:[]}});assert.equal(r.status,201,JSON.stringify(r.body));item=r.body;
});
after(async()=>{if(app)await app.close();await owner.end();});
test('Borrador nativo: idempotencia, sin envío/folio/demanda y DTO clínico cerrado',async()=>{
 const b=body(),key=randomUUID(),a=await send(path,b,key);assert.equal(a.status,201,JSON.stringify(a.body));
 assert.deepEqual((await send(path,b,key)).body,a.body);
 const row=(await owner.query(`SELECT o.submitted_at,a.folio,a.review_status,(SELECT count(*)::int FROM business_events e WHERE e.laboratory_id=o.laboratory_id AND e.order_id=o.id) AS demand FROM orders o JOIN order_admin a ON(a.laboratory_id,a.order_id)=(o.laboratory_id,o.id)WHERE o.laboratory_id=$1 AND o.id=$2`,[config.labId,a.body.order_id])).rows[0];assert.deepEqual(row,{submitted_at:null,folio:null,review_status:'borrador',demand:0});
 const read=await get(`${path}/${a.body.order_id}`);assert.equal(read.status,200,JSON.stringify(read.body));assert.equal(read.body.header.instructions,'');assert.equal(read.body.works[0].instructions,'');assert.equal(read.body.works[0].lines[0].line_key,b.works[0].lines[0].line_key);assert.equal(read.body.works[0].lines[0].teeth[0].tooth,11);assert.ok(!('price' in read.body));
});
test('Edición crea revisiones, conserva claves clínicas e historial; CAS obsoleto409',async()=>{
 const b=body(),a=await send(path,b);assert.equal(a.status,201,JSON.stringify(a.body));
 b.works[0].work_id=a.body.works[0].work_id;b.expected_revision=a.body.revision;b.reason='Corregir instrucciones SINTÉTICAS';b.header.instructions='Instrucción nueva';
 const edit=await send(`${path}/${a.body.order_id}`,b);assert.equal(edit.status,200,JSON.stringify(edit.body));assert.equal(edit.body.header_revision,'2');assert.equal(edit.body.works[0].work_revision,'2');
 const stale=await send(`${path}/${a.body.order_id}`,b);assert.equal(stale.status,409,JSON.stringify(stale.body));assert.equal(stale.body.code,'REVISION_CAMBIO');
 const history=await owner.query('SELECT header_revision::text,instructions FROM order_header_versions WHERE laboratory_id=$1 AND order_id=$2 ORDER BY header_revision',[config.labId,a.body.order_id]);assert.deepEqual(history.rows,[{header_revision:'1',instructions:''},{header_revision:'2',instructions:'Instrucción nueva'}]);
 const lines=await owner.query('SELECT DISTINCT line_key::text FROM work_lines WHERE laboratory_id=$1 AND work_id=$2',[config.labId,a.body.works[0].work_id]);assert.deepEqual(lines.rows.map(r=>r.line_key),[b.works[0].lines[0].line_key]);
});
test('Envío único registra recepción y folio pero no demanda',async()=>{
 const c=await owner.connect();try{await c.query('BEGIN');const operation=randomUUID();await c.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash)VALUES($1,$2,$3,'guardarConfiguracion','envio-SINTETICO')",[config.labId,USERS.admin,operation]);const rev=(await c.query("SELECT(coalesce(max(revision),0)+1)::text rev FROM settings_versions WHERE laboratory_id=$1 AND scope='ordenes.duplicados'",[config.labId])).rows[0].rev;await c.query("INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason)VALUES($1,'ordenes.duplicados',$2,'{\"valor\":24,\"unidad\":\"horas\"}',$3,$4,'Ventana SINTÉTICA')",[config.labId,rev,USERS.admin,operation]);await c.query("INSERT INTO settings_current VALUES($1,'ordenes.duplicados',$2)ON CONFLICT(laboratory_id,scope)DO UPDATE SET revision=excluded.revision",[config.labId,rev]);await c.query("UPDATE operations SET status='confirmed',http_status=200,result='{}'WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3",[config.labId,USERS.admin,operation]);await c.query('COMMIT');}catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
 const a=await send(path,body());assert.equal(a.status,201,JSON.stringify(a.body));const scan=await send(`${path}/${a.body.order_id}/escaneos`,{context_id:ctx.id,url:'https://example.com/escaneo-sintetico',replaces_link_id:null});assert.equal(scan.status,201,JSON.stringify(scan.body));const payload={context_id:ctx.id,expected_revision:a.body.revision,attachment_ids:[],scan_link_ids:[scan.body.link_id]},key=randomUUID();
 const sent=await send(`${path}/${a.body.order_id}/enviar`,payload,key);assert.equal(sent.status,200,JSON.stringify(sent.body));assert.ok(sent.body.folio);assert.deepEqual((await send(`${path}/${a.body.order_id}/enviar`,payload,key)).body,sent.body);
 const row=(await owner.query(`SELECT o.submitted_at,(SELECT count(*)::int FROM order_events e WHERE e.laboratory_id=o.laboratory_id AND e.order_id=o.id AND e.kind='recibido' AND e.type='orden_enviada')AS received,(SELECT count(*)::int FROM business_events e WHERE e.laboratory_id=o.laboratory_id AND e.order_id=o.id)AS demand FROM orders o WHERE o.laboratory_id=$1 AND o.id=$2`,[config.labId,a.body.order_id])).rows[0];assert.ok(row.submitted_at);assert.equal(row.received,1);assert.equal(row.demand,0);
});
test('Identidad contextual antes DTO; no acepta precios u origen libre',async()=>{
 const mismatch=await send(path,{context_id:randomUUID(),invalid:true});assert.equal(mismatch.status,403);
 for(const field of ['origin_reference','origin_channel']){const b=body();b.header[field]='Inventado';const r=await send(path,b);assert.equal(r.status,400,JSON.stringify(r.body));}
 const b=body();b.works[0].price='1';assert.equal((await send(path,b)).status,400);
 const forbidden=await http.raw(await sesion('tecnico'),{method:'POST',url:path,payload:{invalid:true},headers:{'x-order-context':ctx.id,'idempotency-key':randomUUID()}});assert.equal(forbidden.status,403);
});

test('R163: rutas heredadas no revelan borradores privados de otra persona',async()=>{
 const b=body();b.header.patient_reference='Privado API SINTÉTICO '+randomUUID();
 const created=await send(path,b);assert.equal(created.status,201,JSON.stringify(created.body));
 const otherContext=randomUUID();await owner.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id)VALUES($1,$2,$3,'clinic_admin',$4)",[config.labId,otherContext,USERS.coordinador,ctx.customer_id]);
 await owner.query("INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,'orders.read')",[config.labId,otherContext]);
 const other=await sesion('coordinador');
 const detail=await http.raw(other,{url:`/api/v1/orders/${created.body.order_id}`,headers:{'x-order-context':otherContext}});
 assert.equal(detail.status,404,JSON.stringify(detail.body));
 const list=await http.raw(other,{url:`/api/v1/orders?q=${encodeURIComponent(b.header.patient_reference)}`,headers:{'x-order-context':otherContext}});
 assert.equal(list.status,200,JSON.stringify(list.body));assert.deepEqual(list.body.items,[]);assert.equal(list.body.next_cursor,null);
 const own=await get(`${path}/${created.body.order_id}`);assert.equal(own.status,200);
});

test('R220: «Otro» de elementos acepta 100 emojis y rechaza 101 sin guardar',async()=>{
 await owner.query("INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,attributes)VALUES($1,$2,'elementos_enviados',$3,'Elemento R220 SINTÉTICO',$4)",
  [config.labId,randomUUID(),'r220-'+randomUUID().slice(0,8),JSON.stringify({tipos_trabajo:['fija'],avisar_si_falta_en:[]})]);
 const b=body();b.sent_items=[{kind:'otro',other_text:'😀'.repeat(100)}];
 const ok=await send(path,b);assert.equal(ok.status,201,JSON.stringify(ok.body));
 const stored=(await owner.query('SELECT other_text FROM order_sent_items WHERE laboratory_id=$1 AND order_id=$2',[config.labId,ok.body.order_id])).rows;
 assert.deepEqual(stored,[{other_text:'😀'.repeat(100)}]);
 b.sent_items=[{kind:'otro',other_text:'😀'.repeat(101)}];
 const rejected=await send(path,b);assert.equal(rejected.status,400,JSON.stringify(rejected.body));
 assert.equal(rejected.body.subcode,'TEXTO_DEMASIADO_LARGO',JSON.stringify(rejected.body));
});
