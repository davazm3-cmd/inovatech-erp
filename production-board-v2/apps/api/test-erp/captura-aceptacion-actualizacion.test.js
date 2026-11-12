import {capturarConfiguracion,restaurarConfiguracion,instalarCalendarioSintetico} from './captura-configuracion-fixture.js';
import {before,after,test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {config,owner,USERS,nuevaApp,cliente,sesion} from './helpers.js';
import {exigirSinSolicitudesCambioCaptura} from '../src/dominio/captura-solicitudes-cambio.js';
let app,http,session,ctx,dentist,item,adminSession,adminContext,date;
const path='/api/v1/captura/ordenes';
const send=(url,body,key=randomUUID())=>http.post(session,url,body,{key,extraHeaders:{'x-order-context':ctx.id}});
const get=url=>http.raw(session,{url,headers:{'x-order-context':ctx.id}});
function body(){return {contract_version:'2',context_id:ctx.id,customer_id:ctx.customer_id,header:{patient_reference:'Paciente124SINTÉTICO '+randomUUID(),requesting_dentist_id:dentist,dentition:'adulta',received_at:null,requested_due_date:null,instructions:''},tooth_states:[],works:[{client_work_key:randomUUID(),catalog_item_id:item.item_id,catalog_item_version:item.revision,quantity:'1',description:'Descripción SINTÉTICA',instructions:'',urgent:false,requested_due_date:null,lines:[{line_no:1,line_key:randomUUID(),catalog_item_id:item.item_id,catalog_item_version:item.revision,restoration_kind:'definitiva',clinical_data:{},teeth:[{tooth:11,role:'unidad',mouth_order:null}],connectors:[]}]}]};}
let configuracionPrevia;
before(async()=>{
 // Registrar como laboratorio pone la recepción (Decisión de David, 2026-10-19): aceptar propone fechas y necesita calendario.
 await instalarCalendarioSintetico(owner,config.labId,USERS.admin);
 configuracionPrevia=await capturarConfiguracion(owner,config.labId,['comercial.precios','clientes.estados','finanzas.credito']);
 await owner.query("INSERT INTO user_grants(id,laboratory_id,user_id,permission,scope)VALUES($1,$2,$3,'catalogo.gestionar','laboratorio')",[randomUUID(),config.labId,USERS.admin]);
 ctx=(await owner.query("SELECT oc.id,cp.customer_id FROM order_contexts oc JOIN customer_profiles cp ON cp.laboratory_id=oc.laboratory_id WHERE oc.laboratory_id=$1 AND oc.user_id=$2 AND oc.kind='lab_staff' AND oc.capture_duty='reception' AND oc.customer_id IS NULL AND cp.code='CLN-001'",[config.labId,USERS.recepcion])).rows[0];assert.ok(ctx);
 dentist=(await owner.query('SELECT dentist_id FROM customer_dentists WHERE laboratory_id=$1 AND customer_id=$2 AND active ORDER BY dentist_id LIMIT 1',[config.labId,ctx.customer_id])).rows[0].dentist_id;
 adminContext=randomUUID();await owner.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,capture_duty)VALUES($1,$2,$3,'lab_staff',$4,'reception')",[config.labId,adminContext,USERS.admin,ctx.customer_id]);for(const permission of ['orders.read','orders.create','orders.economy.read'])await owner.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,$3)',[config.labId,adminContext,permission]);
 app=await nuevaApp({dispatcher:false});http=cliente(app);session=await sesion('recepcion');adminSession=await sesion('admin');
 const r=await http.post(await sesion('admin'),'/api/v1/captura/catalogo',{item_id:null,expected_revision:null,reason:'Prueba API SINTÉTICA',concept:{category:'fija',display_name:'Corona API SINTÉTICA',unit:'conjunto',details_schema_version:'sin-detalles-v1',synthetic:true,enabled:true,concept_class:'principal',charge_unit:'pieza',material_mode:'incluye_material',restoration_kind:'definitiva',business_days:1,implant_data_policy:null,retention:null,odontogram_symbol:null,odontogram_color:null,clinical_fields:[],size_axis:null,cut_points:[],separates_extension:null,clasp_includable:null,suggested_proof_codes:[],roles:[{role:'unidad',admits_normal:true,admits_ausente:false,admits_implante:false}],cells:[]}});assert.equal(r.status,201,JSON.stringify(r.body));item=r.body;

 const list=(await owner.query('SELECT coalesce(cp.price_list_id,(SELECT id FROM price_lists WHERE laboratory_id=$1 AND active AND is_default LIMIT 1))id FROM customer_profiles cp WHERE laboratory_id=$1 AND customer_id=$2',[config.labId,ctx.customer_id])).rows[0].id;await owner.query("INSERT INTO price_list_items(laboratory_id,price_list_id,catalog_item_id,price_key,price)VALUES($1,$2,$3,'unico',100)",[config.labId,list,item.item_id]);
 const c=await owner.connect();try{await c.query('BEGIN');const op=randomUUID();await c.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash)VALUES($1,$2,$3,'guardarConfiguracion','124SINTETICO')",[config.labId,USERS.admin,op]);const status=(await c.query('SELECT status FROM customer_profiles WHERE laboratory_id=$1 AND customer_id=$2',[config.labId,ctx.customer_id])).rows[0].status;
 for(const [scope,payload] of [['clientes.estados',{[status]:{bloquea_aprobacion:false}}],['finanzas.credito',{bloquear_con_vencido:false}],['ordenes.duplicados',{valor:24,unidad:'horas'}],['comercial.precios',{redondeo:'ninguno',mostrar_iva_incluido:false}]]){const rev=(await c.query('SELECT(coalesce(max(revision),0)+1)::text rev FROM settings_versions WHERE laboratory_id=$1 AND scope=$2',[config.labId,scope])).rows[0].rev;await c.query('INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason)VALUES($1,$2,$3,$4,$5,$6,$7)',[config.labId,scope,rev,JSON.stringify(payload),USERS.admin,op,'Política SINTÉTICA124']);await c.query('INSERT INTO settings_current VALUES($1,$2,$3)ON CONFLICT(laboratory_id,scope)DO UPDATE SET revision=excluded.revision',[config.labId,scope,rev]);}
 await c.query("UPDATE operations SET status='confirmed',http_status=200,result='{}'WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3",[config.labId,USERS.admin,op]);await c.query('COMMIT');}catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
 for(const key of ['motivos_cancelacion','motivos_correccion_estado'])await owner.query("INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,attributes)VALUES($1,$2,$3,'prueba124','Motivo SINTÉTICO124',$4)ON CONFLICT(laboratory_id,catalog_key,code)DO NOTHING",[config.labId,randomUUID(),key,JSON.stringify(key==='motivos_cancelacion'?{exige_orden_relacionada:false}:{})]);
 await owner.query("INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,attributes)VALUES($1,$2,'elementos_enviados','modelo124','Modelo SINTÉTICO124','{\"tipos_trabajo\":[\"fija\"],\"avisar_si_falta_en\":[]}')",[config.labId,randomUUID()]);
 date=(await owner.query("SELECT((clock_timestamp() AT TIME ZONE $1)::date+7)::text date",[config.laboratoryTimezone])).rows[0].date;
});
after(async()=>{
 await restaurarConfiguracion(owner,config.labId,USERS.admin,configuracionPrevia??[]);if(app)await app.close();await owner.end();});

const adminGet=id=>http.raw(adminSession,{url:`${path}/${id}`,headers:{'x-order-context':adminContext}});
async function accepted({two=false}={}){const b=body();if(two)b.works.push({...structuredClone(b.works[0]),client_work_key:randomUUID(),lines:[{...structuredClone(b.works[0].lines[0]),line_key:randomUUID(),teeth:[{tooth:12,role:"unidad",mouth_order:null}]}]});b.sent_items=[{kind:'otro',other_text:'Modelo SINTÉTICO124'}];const create=await send(path,b);assert.equal(create.status,201,JSON.stringify(create.body));const id=create.body.order_id;assert.equal((await send(`${path}/${id}/enviar`,{context_id:ctx.id,expected_revision:create.body.revision})).status,200);
 let dto=(await adminGet(id)).body;const quoted=await http.post(adminSession,`${path}/${id}/cotizacion`,{context_id:adminContext,expected_revision:dto.admin_revision,kind:'guardada',reason:null});assert.equal(quoted.status,201,JSON.stringify(quoted.body));dto=(await adminGet(id)).body;
 const a=await http.post(adminSession,`${path}/${id}/aceptacion`,{context_id:adminContext,expected_revision:dto.admin_revision,expected_order_revision:dto.revision,quote_revision:quoted.body.quote_revision,priority:'normal',site_id:null,observations:null,commitments:dto.works.map(w=>({work_id:w.work_id,committed_due_date:date,requested_due_date_response:null,reason_code:'otro',reason:'Compromiso manual SINTÉTICO124'}))});assert.equal(a.status,200,JSON.stringify(a.body));return {id,dto:(await adminGet(id)).body,review:a.body.review_id};}
function edit(dto){return {contract_version:'2',context_id:adminContext,customer_id:dto.customer_id,expected_revision:dto.revision,reason:'Cambio SINTÉTICO124',header:{patient_reference:dto.header.patient_reference,requesting_dentist_id:dto.header.requesting_dentist_id,dentition:dto.header.dentition,received_at:dto.header.received_at,requested_due_date:dto.header.requested_due_date,instructions:'Nueva instrucción común'},tooth_states:dto.tooth_states,works:dto.works.map(w=>({client_work_key:w.work_id,work_id:w.work_id,catalog_item_id:w.catalog_item_id,catalog_item_version:w.catalog_item_version,quantity:w.quantity,description:w.description,instructions:w.instructions,urgent:w.urgent,requested_due_date:w.requested_due_date,lines:w.lines}))};}
test('Aceptada edición cabecera: nueva revisión real enlazada sin perder aceptación ni cargo/demanda duplicados',async()=>{const f=await accepted();const before=(await owner.query('SELECT approved_at,approved_by FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',[config.labId,f.id])).rows[0];const r=await http.post(adminSession,`${path}/${f.id}/edicion`,{edit:edit(f.dto),expected_admin_revision:f.dto.admin_revision,reenviar:false,quote_reference:null});assert.equal(r.status,200,JSON.stringify(r.body));const after=(await owner.query('SELECT approved_at,approved_by,review_status FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',[config.labId,f.id])).rows[0];assert.equal(after.review_status,'revisada_conforme');assert.deepEqual({approved_at:after.approved_at,approved_by:after.approved_by},before);const updated=(await owner.query('SELECT updates_review_id,reviewed_order_revision::text,reviewed_header_revision::text FROM order_reviews WHERE laboratory_id=$1 AND order_id=$2 AND updates_review_id IS NOT NULL',[config.labId,f.id])).rows;assert.equal(updated.length,1);assert.equal(updated[0].updates_review_id,f.review);assert.equal(updated[0].reviewed_order_revision,r.body.revision);assert.equal((await owner.query('SELECT count(*)::int n FROM charges WHERE laboratory_id=$1 AND order_id=$2',[config.labId,f.id])).rows[0].n,0);assert.equal((await owner.query("SELECT count(*)::int n FROM business_events WHERE laboratory_id=$1 AND order_id=$2 AND type='orden_enviada'",[config.labId,f.id])).rows[0].n,1);});

test('Retirar/restaurar trabajo aceptado: nueva cobertura comprobada y fechas explícitas al restaurar',async()=>{
 const f=await accepted({two:true}),work=f.dto.works[0],base=`${path}/${f.id}/trabajos/${work.work_id}`;
 const retired=await http.post(adminSession,`${base}/retiro`,{context_id:adminContext,expected_revision:f.dto.admin_revision,expected_order_revision:f.dto.revision,expected_work_revision:work.work_revision,reason_code:'prueba124',reason:'Retiro SINTÉTICO124',acceptance_commitments:[]});assert.equal(retired.status,200,JSON.stringify(retired.body));
 const dto=(await adminGet(f.id)).body;assert.equal(dto.works.length,1);assert.equal(dto.cycle.review_status,'revisada_conforme');
 const restored=await http.post(adminSession,`${base}/restauracion`,{context_id:adminContext,expected_revision:dto.admin_revision,expected_order_revision:dto.revision,expected_work_revision:work.work_revision,reason_code:'prueba124',reason:'Restauración SINTÉTICA124',acceptance_commitments:[{work_id:work.work_id,committed_due_date:date,requested_due_date_response:null,reason_code:'otro',reason:'Compromiso explícito restaurado SINTÉTICO124'}]});assert.equal(restored.status,200,JSON.stringify(restored.body));
 const after=(await adminGet(f.id)).body;assert.equal(after.works.length,2);assert.equal(after.cycle.review_status,'revisada_conforme');const history=(await owner.query('SELECT count(*)::int n FROM order_reviews WHERE laboratory_id=$1 AND order_id=$2 AND updates_review_id IS NOT NULL',[config.labId,f.id])).rows[0].n;assert.equal(history,2);
});


test('CA174 propuesta portal aplicada: nueva versión aceptada enlazada, replay e historia únicos sin cargo ni UP',async()=>{
 const f=await accepted(),clinicContext=randomUUID();
 await owner.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id)VALUES($1,$2,$3,'clinic_staff',$4)",[config.labId,clinicContext,USERS.tecnico,f.dto.customer_id]);
 for(const permission of ['orders.read','orders.create'])await owner.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,$3)',[config.labId,clinicContext,permission]);
 const policyRevision=(await owner.query('SELECT revision::text FROM customer_portal_settings WHERE laboratory_id=$1 AND customer_id=$2',[config.labId,f.dto.customer_id])).rows[0]?.revision??'0';
 const policy=await http.post(adminSession,`${path.replace('/ordenes','/clientes')}/${f.dto.customer_id}/politicas`,{who_creates_orders:'ambos',visibility:['ordenes'],branch_required:false,expected_revision:policyRevision,reason:'Política SINTÉTICA CA174'});assert.equal(policy.status,200,JSON.stringify(policy.body));
 const proposal=edit(f.dto);for(const field of ['context_id','customer_id','expected_revision','reason'])delete proposal[field];proposal.header.instructions='Propuesta clínica SINTÉTICA CA174';
 const clinicSession=await sesion('tecnico'),requestsPath=`${path}/${f.id}/solicitudes-cambio`;
 const direct=await http.post(clinicSession,`${path}/${f.id}/edicion`,{edit:{...edit(f.dto),context_id:clinicContext},expected_admin_revision:f.dto.admin_revision,reenviar:false,quote_reference:null},{extraHeaders:{'x-order-context':clinicContext}});
 // Decisión 36 (David, 2026-10-21): la orden la envió el laboratorio, así que la clínica no tiene autoridad para editarla directamente y
 // recibe 403 antes que el 409 PEDIDO_ACEPTADO; el camino para ella es la solicitud de cambio.
 assert.deepEqual([direct.status,direct.body.code],[403,'NO_AUTORIZADO']);
 const first=await http.post(clinicSession,requestsPath,{context_id:clinicContext,expected_order_revision:f.dto.revision,request_kind:'cambio',reason:'x'.repeat(500),requested_changes:proposal});assert.equal(first.status,201,JSON.stringify(first.body));
 const quoteRevision=(await owner.query('SELECT current_quote_revision::text FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',[config.labId,f.id])).rows[0].current_quote_revision;
 const blocked=await http.post(adminSession,`${path}/${f.id}/incorporacion`,{context_id:adminContext,expected_revision:f.dto.admin_revision,expected_order_revision:f.dto.revision,quote_revision:quoteRevision,work_ids:null});
 assert.deepEqual([blocked.status,blocked.body.code],[409,'SOLICITUD_CAMBIO_ABIERTA']);
 assert.equal((await owner.query('SELECT count(*)::int n FROM production_units WHERE laboratory_id=$1 AND order_id=$2',[config.labId,f.id])).rows[0].n,0);
 const withdrawn=await http.post(clinicSession,`${requestsPath}/${first.body.request_id}/retirar`,{context_id:clinicContext,expected_revision:first.body.revision});assert.equal(withdrawn.status,200,JSON.stringify(withdrawn.body));
 await exigirSinSolicitudesCambioCaptura(owner,config,f.id);
 const created=await http.post(clinicSession,requestsPath,{context_id:clinicContext,expected_order_revision:f.dto.revision,request_kind:'cambio',reason:'Cambio clínico SINTÉTICO',requested_changes:proposal});assert.equal(created.status,201,JSON.stringify(created.body));
 const before=(await adminGet(f.id)).body;assert.equal(before.revision,f.dto.revision);assert.equal(before.header.instructions,f.dto.header.instructions);
 const key=randomUUID(),url=`${path}/${f.id}/solicitudes-cambio/${created.body.request_id}/resolver`,payload={context_id:adminContext,expected_revision:created.body.revision,expected_order_revision:f.dto.revision,status:'aplicada',reason:'Aplicación revisada SINTÉTICA',acceptance_commitments:[]};
 const applied=await http.post(adminSession,url,payload,{key});assert.equal(applied.status,200,JSON.stringify(applied.body));assert.deepEqual((await http.post(adminSession,url,payload,{key})).body,applied.body);
 const after=(await adminGet(f.id)).body;assert.equal(after.header.instructions,proposal.header.instructions);assert.equal(BigInt(after.revision),BigInt(f.dto.revision)+1n);assert.equal(after.cycle.review_status,'revisada_conforme');assert.equal(after.cycle.approved_at,f.dto.cycle.approved_at);
 const rows=(await owner.query('SELECT updates_review_id,update_request_id,reviewed_order_revision::text FROM order_reviews WHERE laboratory_id=$1 AND order_id=$2 AND update_request_id=$3',[config.labId,f.id,created.body.request_id])).rows;assert.equal(rows.length,1);assert.equal(rows[0].updates_review_id,f.review);assert.equal(rows[0].reviewed_order_revision,after.revision);
 const request=(await owner.query('SELECT status,applied_order_revision::text FROM order_change_requests WHERE laboratory_id=$1 AND id=$2',[config.labId,created.body.request_id])).rows[0];assert.deepEqual(request,{status:'aplicada',applied_order_revision:after.revision});
 const third=await http.post(clinicSession,requestsPath,{context_id:clinicContext,expected_order_revision:after.revision,request_kind:'cambio',reason:'Otra propuesta SINTÉTICA'});assert.equal(third.status,201,JSON.stringify(third.body));
 const withoutReason=await http.post(adminSession,`${requestsPath}/${third.body.request_id}/resolver`,{context_id:adminContext,expected_revision:third.body.revision,status:'rechazada',reason:''});assert.equal(withoutReason.status,400,JSON.stringify(withoutReason.body));
 const rejected=await http.post(adminSession,`${requestsPath}/${third.body.request_id}/resolver`,{context_id:adminContext,expected_revision:third.body.revision,status:'rechazada',reason:'No procede SINTÉTICO'});assert.equal(rejected.status,200,JSON.stringify(rejected.body));
 assert.equal((await adminGet(f.id)).body.revision,after.revision,'rechazar no modifica la versión clínica');
 for(const [requestId,kind] of [[first.body.request_id,'captura.solicitud_cambio_retirada'],[created.body.request_id,'captura.solicitud_cambio_aplicada'],[third.body.request_id,'captura.solicitud_cambio_rechazada']]){
  const notices=(await owner.query('SELECT n.kind FROM capture_request_notice_contexts w JOIN notifications n ON(n.laboratory_id,n.id)=(w.laboratory_id,w.notification_id) WHERE w.laboratory_id=$1 AND w.order_id=$2 AND w.request_id=$3',[config.labId,f.id,requestId])).rows;
  assert.deepEqual(notices.map(n=>n.kind),[kind]);
 }
 for(const table of ['charges','production_units'])assert.equal((await owner.query(`SELECT count(*)::int n FROM ${table} WHERE laboratory_id=$1 AND order_id=$2`,[config.labId,f.id])).rows[0].n,0);
 assert.equal((await owner.query('SELECT count(*)::int n FROM order_change_request_events WHERE laboratory_id=$1 AND request_id=$2',[config.labId,created.body.request_id])).rows[0].n,2);
 const visible=await http.raw(clinicSession,{url:`${path}/${f.id}/historia`,headers:{'x-order-context':clinicContext}});
 assert.equal(visible.status,200,JSON.stringify(visible.body));
 const instructionChange=visible.body.items.find(event=>event.changes?.some(change=>change.scope==='Orden'&&change.field==='Instrucciones'&&change.after===proposal.header.instructions));
 assert.ok(instructionChange,'la Historia del portal conserva la versión de la instrucción aplicada');
 assert.equal(instructionChange.actor_id,USERS.admin,'la versión identifica al autor que aplicó el cambio');
 assert.ok(instructionChange.at,'la versión tiene fecha visible');
 for(const kind of ['clinic_admin','clinic_dentist']){
  const context=randomUUID();
  await owner.query('INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,dentist_id) VALUES($1,$2,$3,$4,$5,$6)',
   [config.labId,context,USERS.tecnico,kind,f.dto.customer_id,kind==='clinic_dentist'?f.dto.header.requesting_dentist_id:null]);
  await owner.query("INSERT INTO order_context_grants(laboratory_id,context_id,permission) VALUES($1,$2,'orders.read')",[config.labId,context]);
  const result=await http.raw(clinicSession,{url:`${path}/${f.id}/historia`,headers:{'x-order-context':context}});
  assert.equal(result.status,200,`${kind}: ${JSON.stringify(result.body)}`);
  assert.ok(result.body.items.some(event=>event.actor_id===USERS.admin&&event.changes?.some(change=>change.field==='Instrucciones'&&change.after===proposal.header.instructions)),
   `${kind}: instrucción versionada con autor`);
 }
});
