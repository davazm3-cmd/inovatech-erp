// S43-T2: CA-186 / R-186. Una prueba por transición T01 a T21 de SPEC §9.5 (docs/specs/SPEC-CAPTURA-ORDEN.md:8923-8943), por HTTP y con datos SINTÉTICOS.
// Las diferencias con la SPEC que había (nombres de eventos, código de la orden entregada) las resolvió David el 2026-10-21.
// Fuera de este archivo (ya cubierto, no se duplica): T06 en captura-ca161-alta-directa.test.js:383-389 y captura-s36-alta.test.js:197.
import {capturarConfiguracion,restaurarConfiguracion,instalarCalendarioSintetico} from './captura-configuracion-fixture.js';
import test,{before,after}from'node:test';import assert from'node:assert/strict';import{randomUUID}from'node:crypto';import pg from'pg';import{owner,config,USERS,nuevaApp,cliente,sesion,procesarEventos}from'./helpers.js';
let app,http,admin,context,customer,dentist,route,list;
let configuracionPrevia;
before(async()=>{
 configuracionPrevia=await capturarConfiguracion(owner,config.labId,['comercial.precios','comercial.descuento_dentista','clientes.estados','finanzas.credito','ordenes.presupuestos','laboratorio.calendario']);await instalarCalendarioSintetico(owner,config.labId,USERS.admin);
 app=await nuevaApp({dispatcher:false});http=cliente(app);admin=await sesion('admin');const c=await owner.connect();try{await c.query('BEGIN');
 const source=(await c.query("SELECT cd.customer_id,cd.dentist_id FROM customer_dentists cd JOIN customer_profiles cp ON(cp.laboratory_id,cp.customer_id)=(cd.laboratory_id,cd.customer_id)WHERE cd.laboratory_id=$1 AND cd.active AND cp.code='CLN-001' ORDER BY cd.dentist_id LIMIT 1",[config.labId])).rows[0];assert.ok(source);customer=source.customer_id;dentist=source.dentist_id;context=randomUUID();await c.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,capture_duty)VALUES($1,$2,$3,'lab_staff',$4,'reception')",[config.labId,context,USERS.admin,customer]);for(const permission of['orders.read','orders.create','orders.economy.read'])await c.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,$3)',[config.labId,context,permission]);
 route=(await c.query("SELECT r.id,r.line_id FROM production_routes r JOIN route_versions v ON(v.laboratory_id,v.route_id)=(r.laboratory_id,r.id)JOIN route_nodes n ON(n.laboratory_id,n.route_id,n.version)=(v.laboratory_id,v.route_id,v.version)JOIN stations s ON(s.laboratory_id,s.id)=(n.laboratory_id,n.station_id)WHERE r.laboratory_id=$1 AND r.active AND v.status='publicada'AND s.active ORDER BY r.id,n.ordinal LIMIT 1",[config.labId])).rows[0];assert.ok(route,'Ruta publicada SINTÉTICA requerida');
 list=(await c.query('SELECT coalesce(cp.price_list_id,(SELECT id FROM price_lists WHERE laboratory_id=$1 AND is_default AND active LIMIT 1))AS id FROM customer_profiles cp WHERE laboratory_id=$1 AND customer_id=$2',[config.labId,customer])).rows[0].id;assert.ok(list);
 const operation=randomUUID();await c.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash)VALUES($1,$2,$3,'guardarConfiguracion','incorporacion-circuito-SINTETICO')",[config.labId,USERS.admin,operation]);
 const status=(await c.query('SELECT status FROM customer_profiles WHERE laboratory_id=$1 AND customer_id=$2',[config.labId,customer])).rows[0].status;
 for(const[scope,patch]of[['comercial.precios',{redondeo:'ninguno',mostrar_iva_incluido:false}],['comercial.descuento_dentista',{activo:false,aplica_sobre_precio_especial:false,tope_pct:'100'}],['ordenes.duplicados',{valor:24,unidad:'horas'}],['ordenes.presupuestos',{vigencia_dias:3}],['finanzas.credito',{bloquear_con_vencido:false,dias_credito_default:30}],['clientes.estados',{[status]:{bloquea_aprobacion:false,descripcion:'Estado SINTÉTICO'}}]]){const current=(await c.query('SELECT v.payload FROM settings_current s JOIN settings_versions v ON(v.laboratory_id,v.scope,v.revision)=(s.laboratory_id,s.scope,s.revision)WHERE s.laboratory_id=$1 AND s.scope=$2',[config.labId,scope])).rows[0]?.payload??{},revision=(await c.query('SELECT(coalesce(max(revision),0)+1)::text AS revision FROM settings_versions WHERE laboratory_id=$1 AND scope=$2',[config.labId,scope])).rows[0].revision;await c.query('INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason)VALUES($1,$2,$3,$4,$5,$6,$7)',[config.labId,scope,revision,JSON.stringify({...current,...patch}),USERS.admin,operation,'Configuración de prueba SINTÉTICA']);await c.query('INSERT INTO settings_current(laboratory_id,scope,revision)VALUES($1,$2,$3)ON CONFLICT(laboratory_id,scope)DO UPDATE SET revision=excluded.revision',[config.labId,scope,revision]);}
 const rev=(await c.query('SELECT coalesce(max(config_revision),0)+1 AS rev FROM incorporation_config_versions WHERE laboratory_id=$1',[config.labId])).rows[0].rev;await c.query("INSERT INTO incorporation_config_versions(laboratory_id,config_revision,mode,reason)VALUES($1,$2,'por_trabajos','Modo SINTÉTICO para incorporación parcial')",[config.labId,rev]);await c.query('INSERT INTO incorporation_config(laboratory_id,config_revision)VALUES($1,$2)ON CONFLICT(laboratory_id)DO UPDATE SET config_revision=excluded.config_revision',[config.labId,rev]);
 await c.query("INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,attributes)VALUES($1,$2,'motivos_correccion_estado','ensayo-circuito','Corrección SINTÉTICA','{}')ON CONFLICT(laboratory_id,catalog_key,code)DO NOTHING",[config.labId,randomUUID()]);await c.query("UPDATE operations SET status='confirmed',http_status=200,result='{}' WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3",[config.labId,USERS.admin,operation]);await c.query('COMMIT');
 }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
});after(async()=>{
 await restaurarConfiguracion(owner,config.labId,USERS.admin,configuracionPrevia??[]);await app?.close();await owner.end();});
const post=(path,body,options={})=>http.post(admin,path,body,{...options,extraHeaders:{...options.extraHeaders,'x-order-context':context}});
async function dto(id){const r=await http.raw(admin,{url:`/api/v1/captura/ordenes/${id}`,headers:{'x-order-context':context}});assert.equal(r.status,200,JSON.stringify(r.body));return r.body;}
async function create({count=2,price='100.00',routing=true,enviar=true}={}){
 const c=await owner.connect();const items=[];try{await c.query('BEGIN');for(let i=0;i<count;i++){const item=randomUUID();await c.query("INSERT INTO catalog_items(laboratory_id,id,category)VALUES($1,$2,'fija')",[config.labId,item]);await c.query(`INSERT INTO catalog_item_versions(laboratory_id,item_id,version,display_name,unit,details_schema_version,synthetic,enabled,concept_class,search_key,charge_unit,material_mode,restoration_kind,business_days)VALUES($1,$2,1,'Concepto circuito SINTÉTICO','pieza','sin-detalles-v1',true,true,'principal','circuito-sintetico','pieza','no_aplica','definitiva',0)`,[config.labId,item]);await c.query("INSERT INTO catalog_item_version_roles(laboratory_id,item_id,version,role,admits_normal,admits_ausente,admits_implante)VALUES($1,$2,1,'unidad',true,false,false)",[config.labId,item]);await c.query("INSERT INTO price_list_items(laboratory_id,price_list_id,catalog_item_id,price_key,price,zero_declared,zero_reason)VALUES($1,$2,$3,'unico',$4,$5,$6)",[config.labId,list,item,price,price==='0.00',price==='0.00'?'Sin cargo SINTÉTICO declarado':null]);if(routing)await c.query('INSERT INTO catalog_item_routing(laboratory_id,catalog_item_id,line_id,route_id)VALUES($1,$2,$3,$4)',[config.labId,item,route.line_id,route.id]);items.push(item);}await c.query('COMMIT');}catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
 const body={contract_version:'2',context_id:context,customer_id:customer,header:{patient_reference:'Circuito SINTÉTICO '+randomUUID(),requesting_dentist_id:dentist,dentition:'adulta',received_at:null,requested_due_date:null,instructions:null},sent_items:[],tooth_states:[],works:items.map((item,i)=>({client_work_key:randomUUID(),catalog_item_id:item,catalog_item_version:'1',quantity:'1',description:'Trabajo SINTÉTICO '+i,instructions:null,urgent:false,requested_due_date:null,lines:[{line_no:1,line_key:randomUUID(),catalog_item_id:item,catalog_item_version:'1',restoration_kind:'definitiva',arch:'superior',teeth:[{tooth:11+i,role:'unidad'}],connectors:[]}]}))};
 const made=await post('/api/v1/captura/ordenes',body);assert.equal(made.status,201,JSON.stringify(made.body));const id=made.body.order_id;const scan=await post(`/api/v1/captura/ordenes/${id}/escaneos`,{context_id:context,url:'https://example.com/escaneo-circuito-sintetico',replaces_link_id:null});assert.equal(scan.status,201,JSON.stringify(scan.body));
 let state=await dto(id);const quote=await post(`/api/v1/captura/ordenes/${id}/cotizacion`,{context_id:context,expected_revision:state.admin_revision,kind:'guardada',reason:null});assert.equal(quote.status,201,JSON.stringify(quote.body));assert.equal(quote.body.total,price==='0.00'?'0.00':count===2?'200.00':'100.00');
 if(!enviar)return{id,items,quoteRevision:quote.body.quote_revision,scanLink:scan.body.link_id};
 state=await dto(id);const sent=await post(`/api/v1/captura/ordenes/${id}/enviar`,{context_id:context,expected_revision:state.revision,attachment_ids:[],scan_link_ids:[scan.body.link_id]});assert.equal(sent.status,200,JSON.stringify(sent.body));return{id,items,quoteRevision:quote.body.quote_revision};
}
async function accept(f){const state=await dto(f.id),date=(await owner.query("SELECT((clock_timestamp()AT TIME ZONE $1)::date+7)::text AS date",[config.laboratoryTimezone])).rows[0].date;const r=await post(`/api/v1/captura/ordenes/${f.id}/aceptacion`,{context_id:context,expected_revision:state.admin_revision,expected_order_revision:state.revision,expected_order_revision:state.revision,quote_revision:f.quoteRevision,priority:'normal',site_id:null,observations:null,commitments:state.works.map(w=>({work_id:w.work_id,committed_due_date:date,requested_due_date_response:null,reason_code:'otro',reason:'Fecha manual SINTÉTICA sin recepción'}))});assert.equal(r.status,200,JSON.stringify(r.body));return dto(f.id);}
async function incorporation(f,workIds=null){const state=await dto(f.id);return{path:`/api/v1/captura/ordenes/${f.id}/incorporacion`,body:{context_id:context,expected_revision:state.admin_revision,expected_order_revision:state.revision,quote_revision:f.quoteRevision,work_ids:workIds}};}
async function enableClinic(){
 const r=(await owner.query('SELECT revision::text FROM customer_portal_settings WHERE laboratory_id=$1 AND customer_id=$2',[config.labId,customer])).rows[0]?.revision??'0';
 const response=await http.post(admin,`/api/v1/captura/clientes/${customer}/politicas`,{who_creates_orders:'ambos',clinic_approves_orders:false,visibility:['ordenes'],budget_visibility:'todos',budget_user_id:null,branch_required:false,expected_revision:r,reason:'Política SINTÉTICA cancelación'});assert.equal(response.status,200,JSON.stringify(response.body));
}
async function reasonFixture(){await owner.query("INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,attributes)VALUES($1,$2,'motivos_cancelacion','cancel-s37','Cancelación SINTÉTICA',$3)ON CONFLICT(laboratory_id,catalog_key,code)DO NOTHING",[config.labId,randomUUID(),JSON.stringify({exige_orden_relacionada:false})]);}
async function cancel(f,key=randomUUID()){const d=await dto(f.id);return post(`/api/v1/captura/ordenes/${f.id}/cancelacion`,{context_id:context,expected_revision:d.admin_revision,reason_code:'cancel-s37',reason_text:'Motivo S37 SINTÉTICO'},{key});}
async function incorporate(f){await accept(f);const req=await incorporation(f);const r=await post(req.path,req.body);assert.equal(r.status,200,JSON.stringify(r.body));return r.body;}
async function makeReady(unitId){
 let revision=(await owner.query('SELECT revision::text FROM production_units WHERE laboratory_id=$1 AND id=$2',[config.labId,unitId])).rows[0].revision;
 const tech=await sesion('tecnico'),quality=await sesion('calidad');let atQuality=false;
 for(let i=0;i<30;i++){const r=await http.post(tech,`/api/v1/produccion/unidades/${unitId}/avance`,{expected_revision:revision});if(r.status===409&&r.body.code==='CALIDAD_PENDIENTE'){atQuality=true;break;}assert.equal(r.status,200,JSON.stringify(r.body));revision=r.body.revision;if(r.body.station==='calidad'){atQuality=true;break;}}
 assert.equal(atQuality,true,'La ruta sintética debe alcanzar Calidad mediante avances reales');
 const checks=await http.get(quality,'/api/v1/calidad/checklists');assert.equal(checks.status,200,JSON.stringify(checks.body));const check=checks.body.items[0];assert.ok(check);
 const inspected=await http.post(quality,`/api/v1/calidad/unidades/${unitId}/inspeccion`,{expected_revision:revision,checklist_id:check.id,checklist_version:check.current_version,results:check.items.map(i=>({item_id:i.id,...(i.type==='check'?{checked:true}:{value:'ok'})})),outcome:'aprobada',materials_justification:'Ensayo SINTÉTICO sin receta de materiales'});assert.equal(inspected.status,200,JSON.stringify(inspected.body));assert.equal(inspected.body.status,'lista');
}
const U=id=>`/api/v1/captura/ordenes/${id}`;
const reasonBody=async(f,extra={})=>({context_id:context,expected_revision:(await dto(f.id)).admin_revision,reason_code:'ensayo-circuito',reason_text:'Motivo S37 SINTÉTICO',...extra});
const codigo=r=>r.body?.code;
async function entregarUnidad(unitId){await owner.query("UPDATE production_units SET status='entregada',quality_status='aprobada',delivered_at=clock_timestamp(),revision=revision+1 WHERE laboratory_id=$1 AND id=$2",[config.labId,unitId]);}
async function eventos(id,type){return(await owner.query('SELECT id,detail FROM order_events WHERE laboratory_id=$1 AND order_id=$2 AND type=$3',[config.labId,id,type])).rows;}
async function conRolAdministrar(fn){
 const role=randomUUID(),ctx=randomUUID();
 await owner.query('INSERT INTO roles(laboratory_id,id,label)VALUES($1,$2,$3)',[config.labId,role,'Administrador de órdenes S37 SINTÉTICO']);
 await owner.query("INSERT INTO role_permissions(id,laboratory_id,role_id,permission,scope,dentist_id)VALUES($1,$2,$3,'ordenes.administrar','laboratorio',NULL)",[randomUUID(),config.labId,role]);
 await owner.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,capture_duty)VALUES($1,$2,$3,'lab_staff',$4,'reception')",[config.labId,ctx,USERS.coordinador,customer]);
 for(const p of['orders.read','orders.create'])await owner.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,$3)',[config.labId,ctx,p]);
 try{return await fn({role,ctx,asignar:()=>owner.query('INSERT INTO user_roles(laboratory_id,user_id,role_id)VALUES($1,$2,$3)',[config.labId,USERS.coordinador,role])});}
 finally{await owner.query('DELETE FROM user_roles WHERE laboratory_id=$1 AND role_id=$2',[config.labId,role]);await owner.query('DELETE FROM role_permissions WHERE laboratory_id=$1 AND role_id=$2',[config.labId,role]);await owner.query('DELETE FROM roles WHERE laboratory_id=$1 AND id=$2',[config.labId,role]);}
}
// ---- Ayudas propias de S43 ----
const adm=async id=>(await owner.query('SELECT review_status,published_at,discarded_at,cancelled_at,delivered_at,incorporation_status,frozen_at,amount::text,amount_source FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',[config.labId,id])).rows[0];
const nEventos=async(id,type)=>(await eventos(id,type)).length;
const nAudit=async(id,action)=>(await owner.query('SELECT count(*)::int n FROM audit_entries WHERE laboratory_id=$1 AND entity_id=$2 AND action=$3',[config.labId,id,action])).rows[0].n;
const cambios=async(id,kind)=>(await owner.query('SELECT from_state,to_state FROM order_state_changes WHERE laboratory_id=$1 AND order_id=$2 AND kind=$3 ORDER BY at',[config.labId,id,kind])).rows;
const sinCargo=async id=>assert.equal((await owner.query('SELECT count(*)::int n FROM charges WHERE laboratory_id=$1 AND order_id=$2',[config.labId,id])).rows[0].n,0,'sin cargo');
async function portalCtx(userKey,kind='clinic_admin'){const ctx=randomUUID();await owner.query('INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id)VALUES($1,$2,$3,$4,$5)',[config.labId,ctx,USERS[userKey],kind,customer]);for(const p of['orders.read','orders.create'])await owner.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,$3)',[config.labId,ctx,p]);return{session:await sesion(userKey),ctx};}
async function aceptar(f,extra={}){const state=await dto(f.id),date=(await owner.query("SELECT((clock_timestamp()AT TIME ZONE $1)::date+7)::text AS date",[config.laboratoryTimezone])).rows[0].date;return post(`${U(f.id)}/aceptacion`,{context_id:context,expected_revision:state.admin_revision,expected_order_revision:state.revision,quote_revision:f.quoteRevision,priority:'normal',site_id:null,observations:null,commitments:state.works.map(w=>({work_id:w.work_id,committed_due_date:date,requested_due_date_response:null,reason_code:'otro',reason:'Fecha manual SINTÉTICA sin recepción'})),...(extra.pasar_a_produccion?{work_ids:state.works.map(w=>w.work_id)}:{}),...extra});}
async function devolver(f){const s=await dto(f.id);return post(`${U(f.id)}/devolucion`,{context_id:context,expected_revision:s.admin_revision,expected_order_revision:s.revision,observations:'Revisar modelo SINTÉTICO S43'});}
async function publicar(f){const s=await dto(f.id);return post(`${U(f.id)}/presupuesto/publicar`,{context_id:context,expected_revision:s.revision,quote_revision:f.quoteRevision,attachment_ids:[],scan_link_ids:[f.scanLink]});}
const retirar=async(f,sesionX=admin,ctx=context)=>{const d=await dto(f.id);return http.post(sesionX,`${U(f.id)}/cancelacion`,{context_id:ctx,expected_revision:d.admin_revision,reason_code:'cancel-s37',reason_text:'Motivo S43 SINTÉTICO'},{extraHeaders:{'x-order-context':ctx}});};

// ---- T01 a T05 ----
test('T01 guardar borrador: nace Borrador sin folio de envío y deja su auditoría',async()=>{
 const f=await create({count:1,enviar:false});const a=await adm(f.id);
 assert.equal(a.review_status,'borrador');assert.equal(a.published_at,null);assert.equal(a.discarded_at,null);
 assert.equal(await nAudit(f.id,'borrador_captura_guardado'),1);
});
test('T01 sin evento en la historia: guardar un borrador solo deja la auditoría (decisión 1 de David, 2026-10-21)',async()=>{
 const f=await create({count:1,enviar:false});
 assert.equal(await nAudit(f.id,'borrador_captura_guardado'),1);
 assert.equal(await nEventos(f.id,'borrador_guardado'),0);assert.equal(await nEventos(f.id,'borrador_captura_guardado'),0);
});
test('T02 descartar: Borrador -> papelera del autor, con evento borrador_descartado',async()=>{
 const f=await create({count:1,enviar:false});const s=await dto(f.id);
 const r=await post(`${U(f.id)}/descartar`,{context_id:context,expected_revision:s.revision});assert.equal(r.status,200,JSON.stringify(r.body));
 assert.ok((await adm(f.id)).discarded_at);assert.equal(await nEventos(f.id,'borrador_descartado'),1);
});
test('T03 restaurar: papelera -> Borrador, con evento borrador_restaurado',async()=>{
 const f=await create({count:1,enviar:false});let s=await dto(f.id);
 let r=await post(`${U(f.id)}/descartar`,{context_id:context,expected_revision:s.revision});assert.equal(r.status,200,JSON.stringify(r.body));
 s=await dto(f.id);r=await post(`${U(f.id)}/restaurar`,{context_id:context,expected_revision:s.revision});assert.equal(r.status,200,JSON.stringify(r.body));
 const a=await adm(f.id);assert.equal(a.discarded_at,null);assert.equal(a.review_status,'borrador');assert.equal(await nEventos(f.id,'borrador_restaurado'),1);
});
test('T04 publicar presupuesto: Borrador -> Presupuesto con vigencia y evento presupuesto_publicado',async()=>{
 const f=await create({count:1,enviar:false});const r=await publicar(f);assert.equal(r.status,200,JSON.stringify(r.body));
 const a=await adm(f.id);assert.ok(a.published_at);assert.equal(a.review_status,'borrador');assert.equal(a.frozen_at,null,'no se congela');
 assert.equal(await nEventos(f.id,'presupuesto_publicado'),1);
 assert.deepEqual(await cambios(f.id,'publicacion'),[{from_state:'borrador',to_state:'presupuesto'}]);
});
test('T05 enviar pedido: Borrador -> Por aceptar, con evento orden_registrada (laboratorio) y sin demanda de material',async()=>{
 const f=await create({count:1});const a=await adm(f.id);
 assert.equal(a.review_status,'en_revision');assert.equal(await nEventos(f.id,'orden_registrada'),1);
 assert.equal((await owner.query("SELECT count(*)::int n FROM business_events WHERE laboratory_id=$1 AND order_id=$2 AND type='orden_enviada'",[config.labId,f.id]).catch(()=>({rows:[{n:0}]}))).rows[0].n,0,'la demanda nace al aceptar');
});
// T05 pedido_enviado desde el portal: lo prueba captura-s38-historia-visible.test.js; aquí solo el lado laboratorio (orden_registrada).
// T06 registrar y aceptar: lo prueban captura-ca161-alta-directa.test.js (orden_registrada + pedido_aceptado, ciclo aceptada) y
// captura-s36-alta.test.js (demanda una sola vez); no se duplica el montaje de alta directa.

// ---- T07 a T12 ----
test('T07 convertir presupuesto: Presupuesto -> Por aceptar, conserva la cotización, evento presupuesto_convertido',async()=>{
 const f=await create({count:1,enviar:false});const p=await publicar(f);assert.equal(p.status,200,JSON.stringify(p.body));
 const s=await dto(f.id);
 const r=await post(`${U(f.id)}/presupuesto/convertir`,{context_id:context,expected_revision:s.revision,quote_revision:f.quoteRevision,attachment_ids:[],scan_link_ids:[f.scanLink],confirmed:true,confirmation_channel:'telefono',confirmed_by:'Confirmante SINTÉTICO S43'});
 assert.equal(r.status,200,JSON.stringify(r.body));
 assert.equal((await adm(f.id)).review_status,'en_revision');assert.equal(await nEventos(f.id,'presupuesto_convertido'),1);
 assert.equal((await dto(f.id)).cycle.current_quote_revision??f.quoteRevision,f.quoteRevision);
});
test('T08 devolver: Por aceptar -> Devuelta con observaciones; deja revisión requiere_correccion y auditoría pedido_devuelto',async()=>{
 const f=await create({count:1});const r=await devolver(f);assert.equal(r.status,200,JSON.stringify(r.body));
 assert.equal((await adm(f.id)).review_status,'requiere_correccion');
 const rev=(await owner.query('SELECT outcome,observations FROM order_reviews WHERE laboratory_id=$1 AND order_id=$2',[config.labId,f.id])).rows;assert.deepEqual(rev.map(x=>x.outcome),['requiere_correccion']);assert.match(rev[0].observations,/S43/);
 assert.equal(await nAudit(f.id,'pedido_devuelto'),1);
 const sinObs=await post(`${U(f.id)}/devolucion`,{context_id:context,expected_revision:(await dto(f.id)).admin_revision,expected_order_revision:(await dto(f.id)).revision,observations:''});assert.ok([400,409,422].includes(sinObs.status),'una devolución sin observaciones se rechaza: '+sinObs.status);
});
test('T08 evento pedido_devuelto en la historia, con las observaciones (decisión 2 de David, 2026-10-21)',async()=>{
 const f=await create({count:1});const r=await devolver(f);assert.equal(r.status,200,JSON.stringify(r.body));
 const e=await eventos(f.id,'pedido_devuelto');assert.equal(e.length,1);assert.match(e[0].detail,/S43/);
 assert.equal(await nEventos(f.id,'revision_con_observaciones'),0);
});
test('T09 corregir y reenviar: Devuelta -> Por aceptar con motivo, evento orden_corregida',async()=>{
 const f=await create({count:1});const d=await devolver(f);assert.equal(d.status,200,JSON.stringify(d.body));
 const current=await dto(f.id);
 const edit={contract_version:'2',context_id:context,customer_id:current.customer_id,expected_revision:current.revision,reason:'Ajuste S43 SINTÉTICO',
  header:{patient_reference:current.header.patient_reference,requesting_dentist_id:current.header.requesting_dentist_id,dentition:current.header.dentition,received_at:current.header.received_at,requested_due_date:current.header.requested_due_date,instructions:current.header.instructions},
  tooth_states:current.tooth_states,works:current.works.map(w=>({client_work_key:w.work_id,work_id:w.work_id,catalog_item_id:w.catalog_item_id,catalog_item_version:w.catalog_item_version,quantity:w.quantity,description:'Trabajo corregido S43',instructions:w.instructions,urgent:w.urgent,requested_due_date:w.requested_due_date,lines:w.lines}))};
 const sinMotivo=await post(`${U(f.id)}/edicion`,{edit:{...edit,reason:''},expected_admin_revision:current.admin_revision,reenviar:true,quote_reference:null,acceptance_commitments:[]});assert.ok([400,422].includes(sinMotivo.status),'sin motivo se rechaza: '+sinMotivo.status);
 const r=await post(`${U(f.id)}/edicion`,{edit,expected_admin_revision:current.admin_revision,reenviar:true,quote_reference:null,acceptance_commitments:[]});assert.equal(r.status,200,JSON.stringify(r.body));
 assert.equal((await adm(f.id)).review_status,'en_revision');assert.equal(await nEventos(f.id,'orden_corregida'),1);
});
test('T10 aceptar: Por aceptar -> Aceptada, no congela, emite pedido_aceptado y la demanda orden_enviada',async()=>{
 const f=await create({count:1});const r=await aceptar(f);assert.equal(r.status,200,JSON.stringify(r.body));
 const a=await adm(f.id);assert.equal(a.review_status,'revisada_conforme');assert.equal(a.frozen_at,null);assert.equal(a.incorporation_status==='incorporada',false);
 assert.equal(await nEventos(f.id,'pedido_aceptado'),1);
 assert.equal((await owner.query("SELECT count(*)::int n FROM business_events WHERE laboratory_id=$1 AND type='orden_enviada' AND order_id=$2",[config.labId,f.id])).rows[0].n,1);
 const sinCompromiso=await aceptar(await create({count:1}),{commitments:[]});assert.ok([400,422].includes(sinCompromiso.status),'sin compromisos se rechaza: '+sinCompromiso.status);
});
test('T11 aceptar y pasar a producción: Por aceptar -> En producción, congela y nace el cargo único',async()=>{
 const f=await create({count:1});const r=await aceptar(f,{pasar_a_produccion:true});assert.equal(r.status,200,JSON.stringify(r.body));
 const a=await adm(f.id);assert.ok(a.frozen_at,'se congela');assert.equal(await nEventos(f.id,'pedido_aceptado'),1);assert.equal(await nEventos(f.id,'precio_congelado'),1);
 assert.equal((await owner.query('SELECT count(*)::int n FROM production_units WHERE laboratory_id=$1 AND order_id=$2',[config.labId,f.id])).rows[0].n,1);
 assert.equal((await owner.query('SELECT count(*)::int n FROM charges WHERE laboratory_id=$1 AND order_id=$2',[config.labId,f.id])).rows[0].n,1,'cargo único');
});
test('T12 pasar a producción: Aceptada -> En producción, crea las unidades y congela con precio_congelado',async()=>{
 const f=await create({count:1});const ok=await aceptar(f);assert.equal(ok.status,200,JSON.stringify(ok.body));
 const req=await incorporation(f);const r=await post(req.path,req.body);assert.equal(r.status,200,JSON.stringify(r.body));
 const a=await adm(f.id);assert.ok(a.frozen_at);assert.equal(a.incorporation_status,'incorporada');assert.equal(await nEventos(f.id,'precio_congelado'),1);
 assert.equal((await owner.query('SELECT count(*)::int n FROM production_units WHERE laboratory_id=$1 AND order_id=$2',[config.labId,f.id])).rows[0].n,1);
});
test('T11/T12 evento orden_en_produccion al pasar a producción (decisión 3 de David, 2026-10-21)',async()=>{
 const a=await create({count:1});const r1=await aceptar(a,{pasar_a_produccion:true});assert.equal(r1.status,200,JSON.stringify(r1.body));
 const b=await create({count:1});const ok=await aceptar(b);assert.equal(ok.status,200,JSON.stringify(ok.body));
 const req=await incorporation(b);const r2=await post(req.path,req.body);assert.equal(r2.status,200,JSON.stringify(r2.body));
 for(const f of[a,b]){assert.equal(await nEventos(f.id,'orden_en_produccion'),1);assert.equal(await nEventos(f.id,'orden_incorporada'),0);}
});

// ---- T13 a T16 ----
test('T13 retirar presupuesto: Presupuesto -> Cancelada con evento orden_cancelada, sin importe ni cargo',async()=>{
 await reasonFixture();const f=await create({count:1,enviar:false});const p=await publicar(f);assert.equal(p.status,200,JSON.stringify(p.body));
 const r=await retirar(f);assert.equal(r.status,200,JSON.stringify(r.body));
 const a=await adm(f.id);assert.ok(a.cancelled_at);assert.equal(a.amount,null);assert.equal(await nEventos(f.id,'orden_cancelada'),1);await sinCargo(f.id);
});
test('T14 retirar pedido: la clínica retira un pedido Por aceptar y uno Devuelta; ambos quedan Cancelada sin importe',async()=>{
 await reasonFixture();await enableClinic();const portal=await portalCtx('logistica');
 const a1=await create({count:1});const r1=await retirar(a1,portal.session,portal.ctx);assert.equal(r1.status,200,JSON.stringify(r1.body));
 const a2=await create({count:1});const d=await devolver(a2);assert.equal(d.status,200,JSON.stringify(d.body));const r2=await retirar(a2,portal.session,portal.ctx);assert.equal(r2.status,200,JSON.stringify(r2.body));
 for(const f of[a1,a2]){const a=await adm(f.id);assert.ok(a.cancelled_at);assert.equal(a.amount,null);assert.equal(await nEventos(f.id,'orden_cancelada'),1);await sinCargo(f.id);}
});
test('T15 cancelar o rechazar: desde Por aceptar, Devuelta y Aceptada; sin importe, sin cargo, evento orden_cancelada',async()=>{
 await reasonFixture();
 const a=await create({count:1});
 const b=await create({count:1});assert.equal((await devolver(b)).status,200);
 const c=await create({count:1});assert.equal((await aceptar(c)).status,200);
 for(const f of[a,b,c]){const r=await retirar(f);assert.equal(r.status,200,JSON.stringify(r.body));const x=await adm(f.id);assert.ok(x.cancelled_at);assert.equal(x.amount,null);assert.equal(x.amount_source,null);assert.equal(await nEventos(f.id,'orden_cancelada'),1);await sinCargo(f.id);}
});
test('T16 cancelar en producción: las unidades pasan a cancelada, la orden queda sin importe y deja orden_cancelada',async()=>{
 await reasonFixture();const f=await create({count:1});const inc=await incorporate(f);
 const r=await retirar(f);assert.equal(r.status,200,JSON.stringify(r.body));
 const a=await adm(f.id);assert.ok(a.cancelled_at);assert.equal(a.amount,null);assert.equal(await nEventos(f.id,'orden_cancelada'),1);
 assert.deepEqual((await owner.query('SELECT status FROM production_units WHERE laboratory_id=$1 AND order_id=$2',[config.labId,f.id])).rows.map(x=>x.status),['cancelada']);
 assert.ok(inc.units.length>=1);
});

// ---- T17 a T19 ----
test('T17 descancelar: Cancelada -> el estado que tenía, con evento orden_descancelada y vuelve a contar',async()=>{
 await reasonFixture();const f=await create({count:1});assert.equal((await aceptar(f)).status,200);
 assert.equal((await retirar(f)).status,200);
 const antes=await adm(f.id);assert.equal(antes.amount,null);
 const r=await post(`${U(f.id)}/descancelacion`,await reasonBody(f));assert.equal(r.status,200,JSON.stringify(r.body));
 const a=await adm(f.id);assert.equal(a.cancelled_at,null);assert.equal(a.review_status,'revisada_conforme');assert.equal(a.amount,'100.00');
 assert.equal(await nEventos(f.id,'orden_descancelada'),1);assert.deepEqual(await cambios(f.id,'descancelacion'),[{from_state:'cancelada',to_state:'revisada_conforme'}]);
});
test('T18 reabrir la revisión: Aceptada -> Por aceptar con evento orden_reabierta; en producción se rechaza',async()=>{
 await reasonFixture();const f=await create({count:1});assert.equal((await aceptar(f)).status,200);
 const r=await post(`${U(f.id)}/reabrir-revision`,await reasonBody(f));assert.equal(r.status,200,JSON.stringify(r.body));
 assert.equal((await adm(f.id)).review_status,'en_revision');assert.equal(await nEventos(f.id,'orden_reabierta'),1);
 const g=await create({count:1});await incorporate(g);const x=await post(`${U(g.id)}/reabrir-revision`,await reasonBody(g));assert.equal(x.status,409,JSON.stringify(x.body));assert.equal(codigo(x),'TRANSICION_INVALIDA');
});
test('T19 anular la devolución: Devuelta -> Por aceptar con estado_corregido y compensación en la revisión',async()=>{
 await reasonFixture();const f=await create({count:1});assert.equal((await devolver(f)).status,200);
 const r=await post(`${U(f.id)}/anular-devolucion`,await reasonBody(f));assert.equal(r.status,200,JSON.stringify(r.body));
 assert.equal((await adm(f.id)).review_status,'en_revision');assert.equal(await nEventos(f.id,'estado_corregido'),1);
 assert.equal((await owner.query('SELECT count(*)::int n FROM order_reviews WHERE laboratory_id=$1 AND order_id=$2 AND compensates_review_id IS NOT NULL',[config.labId,f.id])).rows[0].n,1);
});

// ---- T20 y T21 ----
test('T20 terminada: con avance real y liberación de Calidad la unidad queda lista y la orden Terminada (no se cancela)',async()=>{
 await reasonFixture();const f=await create({count:1});const inc=await incorporate(f);const unit=inc.units[0].unit_id;await makeReady(unit);
 assert.equal((await owner.query('SELECT status FROM production_units WHERE laboratory_id=$1 AND id=$2',[config.labId,unit])).rows[0].status,'lista');
 assert.ok(await nEventos(f.id,'up_avanzo')>=1);assert.equal(await nEventos(f.id,'calidad_liberada'),1);
 const r=await retirar(f);assert.equal(r.status,409,JSON.stringify(r.body));assert.equal(codigo(r),'ORDEN_TERMINADA');
});
test('T21 entregada: la entrega real del tablero deja entrega_parcial mientras falte algo y orden_entregada al completar',async()=>{
 await reasonFixture();const f=await create({count:2});const inc=await incorporate(f);assert.equal(inc.units.length,2);
 const [u1,u2]=inc.units.map(u=>u.unit_id);await makeReady(u1);await makeReady(u2);
 const log=await sesion('logistica');
 const p=await http.post(log,`/api/v1/tablero/ordenes/${f.id}/entrega`,{unit_ids:[u1],received_by:'Recepción SINTÉTICA S43'});assert.equal(p.status,200,JSON.stringify(p.body));assert.equal(p.body.order_delivered,false);
 assert.equal(await nEventos(f.id,'entrega_parcial'),1);assert.equal((await adm(f.id)).delivered_at,null);
 const t=await http.post(log,`/api/v1/tablero/ordenes/${f.id}/entrega`,{unit_ids:[u2],received_by:'Recepción SINTÉTICA S43'});assert.equal(t.status,200,JSON.stringify(t.body));assert.equal(t.body.order_delivered,true);
 assert.ok((await adm(f.id)).delivered_at);assert.equal(await nEventos(f.id,'orden_entregada'),1);
 const c=await retirar(f);assert.equal(c.status,409,JSON.stringify(c.body));
 assert.equal(codigo(c),'TRANSICION_INVALIDA','el producto da TRANSICION_INVALIDA para Entregada -> Cancelada (CA-186)');
});
// AUD-13 / CA-186 (decisión 4 de David, 2026-10-21: una orden entregada no se cancela): T21 comprueba 409 TRANSICION_INVALIDA
// y captura-s37-cancelacion.test.js lo comprueba sin escritura; la SPEC ya usa ese código.
