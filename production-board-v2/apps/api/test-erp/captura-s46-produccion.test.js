// S46-T3: cotejo por API de CA-175 (orden en producción: solo cambios controlados) y CA-195 (cancelar con trabajo en UP). Datos SINTÉTICOS.
// Montaje tomado de captura-s37-cancelacion (misma estructura de orden, aceptación e incorporación a producción).
import {capturarConfiguracion,restaurarConfiguracion,instalarCalendarioSintetico} from './captura-configuracion-fixture.js';
import test,{before,after}from'node:test';import assert from'node:assert/strict';import{randomUUID}from'node:crypto';import pg from'pg';import{owner,config,USERS,nuevaApp,cliente,sesion,procesarEventos,ALMACEN_PRINCIPAL}from'./helpers.js';
let app,http,admin,context,customer,dentist,route,list;
let configuracionPrevia;
before(async()=>{
 configuracionPrevia=await capturarConfiguracion(owner,config.labId,['comercial.precios','comercial.descuento_dentista','clientes.estados','finanzas.credito','laboratorio.calendario']);await instalarCalendarioSintetico(owner,config.labId,USERS.admin);
 app=await nuevaApp({dispatcher:false});http=cliente(app);admin=await sesion('admin');const c=await owner.connect();try{await c.query('BEGIN');
 const source=(await c.query("SELECT cd.customer_id,cd.dentist_id FROM customer_dentists cd JOIN customer_profiles cp ON(cp.laboratory_id,cp.customer_id)=(cd.laboratory_id,cd.customer_id)WHERE cd.laboratory_id=$1 AND cd.active AND cp.code='CLN-001' ORDER BY cd.dentist_id LIMIT 1",[config.labId])).rows[0];assert.ok(source);customer=source.customer_id;dentist=source.dentist_id;context=randomUUID();await c.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,capture_duty)VALUES($1,$2,$3,'lab_staff',$4,'reception')",[config.labId,context,USERS.admin,customer]);for(const permission of['orders.read','orders.create','orders.economy.read'])await c.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,$3)',[config.labId,context,permission]);
 route=(await c.query("SELECT r.id,r.line_id FROM production_routes r JOIN route_versions v ON(v.laboratory_id,v.route_id)=(r.laboratory_id,r.id)JOIN route_nodes n ON(n.laboratory_id,n.route_id,n.version)=(v.laboratory_id,v.route_id,v.version)JOIN stations s ON(s.laboratory_id,s.id)=(n.laboratory_id,n.station_id)WHERE r.laboratory_id=$1 AND r.active AND v.status='publicada'AND s.active ORDER BY r.id,n.ordinal LIMIT 1",[config.labId])).rows[0];assert.ok(route,'Ruta publicada SINTÉTICA requerida');
 list=(await c.query('SELECT coalesce(cp.price_list_id,(SELECT id FROM price_lists WHERE laboratory_id=$1 AND is_default AND active LIMIT 1))AS id FROM customer_profiles cp WHERE laboratory_id=$1 AND customer_id=$2',[config.labId,customer])).rows[0].id;assert.ok(list);
 const operation=randomUUID();await c.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash)VALUES($1,$2,$3,'guardarConfiguracion','incorporacion-circuito-SINTETICO')",[config.labId,USERS.admin,operation]);
 const status=(await c.query('SELECT status FROM customer_profiles WHERE laboratory_id=$1 AND customer_id=$2',[config.labId,customer])).rows[0].status;
 for(const[scope,patch]of[['comercial.precios',{redondeo:'ninguno',mostrar_iva_incluido:false}],['comercial.descuento_dentista',{activo:false,aplica_sobre_precio_especial:false,tope_pct:'100'}],['ordenes.duplicados',{valor:24,unidad:'horas'}],['finanzas.credito',{bloquear_con_vencido:false,dias_credito_default:30}],['clientes.estados',{[status]:{bloquea_aprobacion:false,descripcion:'Estado SINTÉTICO'}}]]){const current=(await c.query('SELECT v.payload FROM settings_current s JOIN settings_versions v ON(v.laboratory_id,v.scope,v.revision)=(s.laboratory_id,s.scope,s.revision)WHERE s.laboratory_id=$1 AND s.scope=$2',[config.labId,scope])).rows[0]?.payload??{},revision=(await c.query('SELECT(coalesce(max(revision),0)+1)::text AS revision FROM settings_versions WHERE laboratory_id=$1 AND scope=$2',[config.labId,scope])).rows[0].revision;await c.query('INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason)VALUES($1,$2,$3,$4,$5,$6,$7)',[config.labId,scope,revision,JSON.stringify({...current,...patch}),USERS.admin,operation,'Configuración de prueba SINTÉTICA']);await c.query('INSERT INTO settings_current(laboratory_id,scope,revision)VALUES($1,$2,$3)ON CONFLICT(laboratory_id,scope)DO UPDATE SET revision=excluded.revision',[config.labId,scope,revision]);}
 const rev=(await c.query('SELECT coalesce(max(config_revision),0)+1 AS rev FROM incorporation_config_versions WHERE laboratory_id=$1',[config.labId])).rows[0].rev;await c.query("INSERT INTO incorporation_config_versions(laboratory_id,config_revision,mode,reason)VALUES($1,$2,'por_trabajos','Modo SINTÉTICO para incorporación parcial')",[config.labId,rev]);await c.query('INSERT INTO incorporation_config(laboratory_id,config_revision)VALUES($1,$2)ON CONFLICT(laboratory_id)DO UPDATE SET config_revision=excluded.config_revision',[config.labId,rev]);
 await c.query("INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,attributes)VALUES($1,$2,'motivos_correccion_estado','ensayo-circuito','Corrección SINTÉTICA','{}')ON CONFLICT(laboratory_id,catalog_key,code)DO NOTHING",[config.labId,randomUUID()]);await c.query("UPDATE operations SET status='confirmed',http_status=200,result='{}' WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3",[config.labId,USERS.admin,operation]);await c.query('COMMIT');
 }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
});after(async()=>{
 await restaurarConfiguracion(owner,config.labId,USERS.admin,configuracionPrevia??[]);await app?.close();await owner.end();});
const post=(path,body,options={})=>http.post(admin,path,body,{...options,extraHeaders:{...options.extraHeaders,'x-order-context':context}});
async function dto(id){const r=await http.raw(admin,{url:`/api/v1/captura/ordenes/${id}`,headers:{'x-order-context':context}});assert.equal(r.status,200,JSON.stringify(r.body));return r.body;}
async function create({count=2,price='100.00',routing=true}={}){
 const c=await owner.connect();const items=[];try{await c.query('BEGIN');for(let i=0;i<count;i++){const item=randomUUID();await c.query("INSERT INTO catalog_items(laboratory_id,id,category)VALUES($1,$2,'fija')",[config.labId,item]);await c.query(`INSERT INTO catalog_item_versions(laboratory_id,item_id,version,display_name,unit,details_schema_version,synthetic,enabled,concept_class,search_key,charge_unit,material_mode,restoration_kind,business_days)VALUES($1,$2,1,'Concepto circuito SINTÉTICO','pieza','sin-detalles-v1',true,true,'principal','circuito-sintetico','pieza','no_aplica','definitiva',0)`,[config.labId,item]);await c.query("INSERT INTO catalog_item_version_roles(laboratory_id,item_id,version,role,admits_normal,admits_ausente,admits_implante)VALUES($1,$2,1,'unidad',true,false,false)",[config.labId,item]);await c.query("INSERT INTO price_list_items(laboratory_id,price_list_id,catalog_item_id,price_key,price,zero_declared,zero_reason)VALUES($1,$2,$3,'unico',$4,$5,$6)",[config.labId,list,item,price,price==='0.00',price==='0.00'?'Sin cargo SINTÉTICO declarado':null]);if(routing)await c.query('INSERT INTO catalog_item_routing(laboratory_id,catalog_item_id,line_id,route_id)VALUES($1,$2,$3,$4)',[config.labId,item,route.line_id,route.id]);items.push(item);}await c.query('COMMIT');}catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
 const body={contract_version:'2',context_id:context,customer_id:customer,header:{patient_reference:'Circuito SINTÉTICO '+randomUUID(),requesting_dentist_id:dentist,dentition:'adulta',received_at:null,requested_due_date:null,instructions:null},sent_items:[],tooth_states:[],works:items.map((item,i)=>({client_work_key:randomUUID(),catalog_item_id:item,catalog_item_version:'1',quantity:'1',description:'Trabajo SINTÉTICO '+i,instructions:null,urgent:false,requested_due_date:null,lines:[{line_no:1,line_key:randomUUID(),catalog_item_id:item,catalog_item_version:'1',restoration_kind:'definitiva',arch:'superior',teeth:[{tooth:11+i,role:'unidad'}],connectors:[]}]}))};
 const made=await post('/api/v1/captura/ordenes',body);assert.equal(made.status,201,JSON.stringify(made.body));const id=made.body.order_id;const scan=await post(`/api/v1/captura/ordenes/${id}/escaneos`,{context_id:context,url:'https://example.com/escaneo-circuito-sintetico',replaces_link_id:null});assert.equal(scan.status,201,JSON.stringify(scan.body));
 let state=await dto(id);const quote=await post(`/api/v1/captura/ordenes/${id}/cotizacion`,{context_id:context,expected_revision:state.admin_revision,kind:'guardada',reason:null});assert.equal(quote.status,201,JSON.stringify(quote.body));assert.equal(quote.body.total,price==='0.00'?'0.00':count===2?'200.00':'100.00');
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
const U=id=>`/api/v1/captura/ordenes/${id}`;
const reasonBody=async(f,extra={})=>({context_id:context,expected_revision:(await dto(f.id)).admin_revision,reason_code:'ensayo-circuito',reason_text:'Motivo S37 SINTÉTICO',...extra});
const codigo=r=>r.body?.code;
async function eventos(id,type){return(await owner.query('SELECT id,detail FROM order_events WHERE laboratory_id=$1 AND order_id=$2 AND type=$3',[config.labId,id,type])).rows;}
async function enProduccion(){const f=await create({count:1});const inc=await incorporate(f);return{f,inc,unit:inc.units[0].unit_id};}
const editar=(f,d,edit)=>http_post(`${U(f.id)}/edicion`,{edit,expected_admin_revision:d.admin_revision,reenviar:false,quote_reference:null});
function http_post(path,body){return post(path,body);}
async function cuerpoOrden(f,d,cambios={}){const w=d.works;return{contract_version:'2',context_id:context,customer_id:customer,header:{patient_reference:d.header.patient_reference,requesting_dentist_id:d.header.requesting_dentist_id,dentition:d.header.dentition,received_at:d.header.received_at,requested_due_date:d.header.requested_due_date,instructions:d.header.instructions},sent_items:d.sent_items,tooth_states:d.tooth_states,works:w.map(x=>({work_id:x.work_id,client_work_key:randomUUID(),catalog_item_id:x.catalog_item_id,catalog_item_version:String(x.catalog_item_version),quantity:x.quantity,description:x.description,instructions:x.instructions,urgent:x.urgent,requested_due_date:x.requested_due_date,lines:x.lines})),expected_revision:d.revision,reason:'Edición SINTÉTICA S46',...cambios};}
const historiaEdiciones=async id=>(await owner.query('SELECT count(*)::int n FROM capture_order_history_edits WHERE laboratory_id=$1 AND order_id=$2',[config.labId,id])).rows[0].n;
async function intentarEdicion(cambiar){
 const{f}=await enProduccion();const d=await dto(f.id);const antes=await historiaEdiciones(f.id);
 const body=await cuerpoOrden(f,d);cambiar(body,d);
 const r=await editar(f,d,body);
 assert.equal(r.status,409,JSON.stringify(r.body));assert.equal(codigo(r),'PRECIO_CONGELADO');
 const despues=await dto(f.id);assert.equal(despues.revision,d.revision);assert.equal(despues.header.patient_reference,d.header.patient_reference);assert.equal(despues.header.requesting_dentist_id,d.header.requesting_dentist_id);
 assert.equal(await historiaEdiciones(f.id),antes);return{f,d,despues};
}
test('CA-175/V-263: en producción, cambiar el paciente se rechaza sin tocar la orden',async()=>{
 await intentarEdicion(b=>{b.header.patient_reference='Otro paciente SINTÉTICO S46';});
});
test('CA-175/V-263: en producción, cambiar el dentista se rechaza sin tocar la orden',async()=>{
 // Decisión 36 (David, 2026-10-21): la autorización del actor va antes del 409 de producción. Para que siga probándose el 409 PRECIO_CONGELADO el nuevo dentista es uno vinculado a la clínica.
 const otro=randomUUID();
 await owner.query("INSERT INTO dentists(laboratory_id,id,display_name,active)VALUES($1,$2,'S46 Dentista vinculado SINTÉTICO',true)",[config.labId,otro]);
 await owner.query('INSERT INTO customer_dentists(laboratory_id,customer_id,dentist_id,active)VALUES($1,$2,$3,true)',[config.labId,customer,otro]);
 await intentarEdicion(b=>{b.header.requesting_dentist_id=otro;});
});
test('CA-175/V-263: en producción, un dentista no vinculado a la clínica da 422 DENTISTA_NO_VINCULADO antes que el 409 y no toca la orden',async()=>{
 // Decisión 36 (David, 2026-10-21): permiso y autoridad del actor antes de cualquier 409 de estado.
 const noVinculado=randomUUID();
 await owner.query("INSERT INTO dentists(laboratory_id,id,display_name,active)VALUES($1,$2,'S46 Dentista no vinculado SINTÉTICO',true)",[config.labId,noVinculado]);
 const{f}=await enProduccion();const d=await dto(f.id);const antes=await historiaEdiciones(f.id);
 const body=await cuerpoOrden(f,d);body.header.requesting_dentist_id=noVinculado;
 const r=await editar(f,d,body);
 assert.equal(r.status,422,JSON.stringify(r.body));assert.equal(codigo(r),'DENTISTA_NO_VINCULADO');
 const despues=await dto(f.id);assert.equal(despues.revision,d.revision);assert.equal(despues.header.requesting_dentist_id,d.header.requesting_dentist_id);assert.equal(await historiaEdiciones(f.id),antes);
});
test('CA-175/V-262: en producción, cambiar el concepto da 409 PRECIO_CONGELADO y el precio del trabajo no cambia',async()=>{
 const{f}=await enProduccion();const d=await dto(f.id);const nuevo=(await create({count:1})).items[0];
 const precio=async()=>(await owner.query('SELECT amount::text a FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',[config.labId,f.id])).rows[0].a;
 const antes=await precio();const body=await cuerpoOrden(f,d);body.works[0].catalog_item_id=nuevo;body.works[0].lines=body.works[0].lines.map(l=>({...l,catalog_item_id:nuevo}));
 const r=await editar(f,d,body);assert.equal(r.status,409,JSON.stringify(r.body));assert.equal(codigo(r),'PRECIO_CONGELADO');
 assert.equal(await precio(),antes);assert.equal((await dto(f.id)).works[0].catalog_item_id,d.works[0].catalog_item_id);
});
test('CA-175/R-175: en producción, la fecha compromiso con motivo se guarda con motivo, evento y aviso con el impacto (fechas anterior y nueva)',async()=>{
 await enableClinic();const target=await recipientClinica();
 const{f}=await enProduccion();const v=await post_get(f.id);
 const code=(await owner.query("SELECT code FROM capture_system_reasons WHERE kind='fecha_compromiso' AND code<>'otro' ORDER BY (code='urgencia') DESC,code LIMIT 1")).rows[0].code;
 const w=v.works[0],antes=(await owner.query('SELECT committed_due_date::text d FROM work_admin WHERE laboratory_id=$1 AND work_id=$2',[config.labId,w.work_id])).rows[0].d;
 const nueva=(await owner.query('SELECT($1::date+2)::text d',[antes])).rows[0].d;
 const r=await post(`${U(f.id)}/ajustes-administrativos`,{context_id:context,kind:'compromiso',expected_revision:v.revision,expected_admin_revision:v.admin_revision,work_id:w.work_id,committed_due_date:nueva,reason_code:code,reason:'Motivo S46 SINTÉTICO'});
 assert.equal(r.status,200,JSON.stringify(r.body));
 assert.equal((await owner.query('SELECT committed_due_date::text d FROM work_admin WHERE laboratory_id=$1 AND work_id=$2',[config.labId,w.work_id])).rows[0].d,nueva);
 const ev=(await owner.query("SELECT * FROM order_events WHERE laboratory_id=$1 AND order_id=$2 AND type='compromiso_fijado' LIMIT 1",[config.labId,f.id])).rows[0];assert.ok(ev,'evento compromiso_fijado');assert.ok(JSON.stringify(ev).includes('Motivo S46 SINTÉTICO'),JSON.stringify(ev));
 const avisos=(await owner.query("SELECT n.title,n.body FROM notifications n JOIN capture_change_notice_contexts m ON(m.laboratory_id,m.notification_id)=(n.laboratory_id,n.id)WHERE m.laboratory_id=$1 AND m.order_id=$2 AND m.user_id=$3",[config.labId,f.id,target.user])).rows;
 assert.equal(avisos.length,1);assert.equal(avisos[0].title,'Fecha compromiso actualizada por el laboratorio');
 assert.ok(avisos[0].body.includes(antes)&&avisos[0].body.includes(nueva)&&avisos[0].body.includes('Motivo S46 SINTÉTICO'),avisos[0].body);
 const sin=await post(`${U(f.id)}/ajustes-administrativos`,{context_id:context,kind:'compromiso',expected_revision:v.revision,expected_admin_revision:(await post_get(f.id)).admin_revision,work_id:w.work_id,committed_due_date:antes,reason_code:'otro',reason:null});
 assert.equal(sin.status>=400,true,'sin motivo escrito no se guarda: '+JSON.stringify(sin.body));
});
async function post_get(id){const r=await http.raw(admin,{url:`${U(id)}/ajustes-administrativos`,headers:{'x-order-context':context}});assert.equal(r.status,200,JSON.stringify(r.body));return r.body;}
async function recipientClinica(){const user=randomUUID(),ctx=randomUUID();const c=await owner.connect();try{await c.query('BEGIN');await c.query("INSERT INTO users(laboratory_id,id,display_name)VALUES($1,$2,'Aviso S46 SINTÉTICO')",[config.labId,user]);await c.query("INSERT INTO user_grants(id,laboratory_id,user_id,permission,scope)VALUES($1,$2,$3,'logistica.operar','laboratorio')",[randomUUID(),config.labId,user]);await c.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,dentist_scope_restricted)VALUES($1,$2,$3,'clinic_staff',$4,true)",[config.labId,ctx,user,customer]);await c.query("INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,'orders.read')",[config.labId,ctx]);await c.query('INSERT INTO order_context_dentist_scope(laboratory_id,context_id,customer_id,dentist_id)VALUES($1,$2,$3,$4)',[config.labId,ctx,customer,dentist]);await c.query('COMMIT');}catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}return{user,ctx};}
async function clinicaAdmin(){const portal=await sesion('logistica'),ctx=randomUUID();await owner.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id)VALUES($1,$2,$3,'clinic_admin',$4)",[config.labId,ctx,USERS.logistica,customer]);for(const p of['orders.read','orders.create'])await owner.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,$3)',[config.labId,ctx,p]);return{portal,ctx};}
test('CA-195/R-192: la clínica no cancela una orden con trabajo en UP (409 TRANSICION_INVALIDA) y solo puede solicitar la cancelación',async()=>{
 await reasonFixture();await enableClinic();const{f}=await enProduccion();const{portal,ctx}=await clinicaAdmin();const d=await dto(f.id);
 const dir=await http.post(portal,`${U(f.id)}/cancelacion`,{context_id:ctx,expected_revision:d.admin_revision,reason_code:'cancel-s37',reason_text:'La clínica intenta cancelar S46'},{extraHeaders:{'x-order-context':ctx}});
 assert.equal(dir.status,409,JSON.stringify(dir.body));assert.equal(codigo(dir),'TRANSICION_INVALIDA');
 const after=await dto(f.id);assert.equal(after.cycle.cancelled_at,null);
 assert.equal((await owner.query("SELECT count(*)::int n FROM production_units WHERE laboratory_id=$1 AND order_id=$2 AND status='cancelada'",[config.labId,f.id])).rows[0].n,0);
 const ask=await http.post(portal,`${U(f.id)}/solicitudes-cambio`,{context_id:ctx,expected_order_revision:after.revision,request_kind:'cancelacion',reason:'Solicitud S46 SINTÉTICA',attachment_ids:[]},{extraHeaders:{'x-order-context':ctx}});
 assert.equal(ask.status,201,JSON.stringify(ask.body));
});
test('CA-195/V-265: el laboratorio cancela a petición de la clínica: UP cancelada con evento propio (no entregada), reservas liberadas, bitácora y aviso con el motivo',async()=>{
 await reasonFixture();await enableClinic();
 const target=await recipientClinica(),f=await create({count:1}),skuId=randomUUID();const c=await owner.connect();
 try{await c.query('BEGIN');await c.query("INSERT INTO skus(laboratory_id,id,code,display_name,unit,synthetic)VALUES($1,$2,$3,'Material S46 SINTÉTICO','unidad',true)",[config.labId,skuId,'s46-'+randomUUID().slice(0,8)]);await c.query("INSERT INTO recipe_versions(laboratory_id,catalog_item_id,catalog_item_version,recipe_version,reason,synthetic,source)VALUES($1,$2,1,1,'Demanda S46 SINTÉTICA',true,'sintetica')",[config.labId,f.items[0]]);await c.query("INSERT INTO recipe_lines(laboratory_id,catalog_item_id,catalog_item_version,recipe_version,line,sku_id,quantity,unit)VALUES($1,$2,1,1,1,$3,1,'unidad')",[config.labId,f.items[0],skuId]);await c.query('INSERT INTO recipes(laboratory_id,catalog_item_id,catalog_item_version,current_recipe_version)VALUES($1,$2,1,1)',[config.labId,f.items[0]]);await c.query('COMMIT');}catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
 const inc=await incorporate(f);const unit=inc.units[0].unit_id;
 const runtime=new pg.Pool(config.db);try{await procesarEventos(runtime,f.id);}finally{await runtime.end();}
 const reserva=(await owner.query('SELECT id,status FROM stock_reservations WHERE laboratory_id=$1 AND order_id=$2 AND sku_id=$3',[config.labId,f.id,skuId])).rows[0];assert.ok(reserva,'Reserva creada por el consumidor real');assert.ok(['faltante','reservada'].includes(reserva.status));
 const{portal,ctx}=await clinicaAdmin();const s0=await dto(f.id);
 const ask=await http.post(portal,`${U(f.id)}/solicitudes-cambio`,{context_id:ctx,expected_order_revision:s0.revision,request_kind:'cancelacion',reason:'Solicitud S46 SINTÉTICA',attachment_ids:[]},{extraHeaders:{'x-order-context':ctx}});assert.equal(ask.status,201,JSON.stringify(ask.body));
 const motivo='Motivo S46 SINTÉTICO a petición de la clínica';
 const res=await post(`${U(f.id)}/solicitudes-cambio/${ask.body.request_id}/resolver`,{context_id:context,expected_revision:ask.body.revision,expected_order_revision:s0.revision,status:'aplicada',reason:'Decisión S46 SINTÉTICA',cancellation:{reason_code:'cancel-s37',reason_text:motivo,related_order_id:null}});
 assert.equal(res.status,200,JSON.stringify(res.body));
 const u=(await owner.query('SELECT status,delivered_at,cancel_reason FROM production_units WHERE laboratory_id=$1 AND id=$2',[config.labId,unit])).rows[0];
 assert.equal(u.status,'cancelada');assert.equal(u.delivered_at,null,'la UP cancelada no se marca entregada');assert.equal(u.cancel_reason,motivo);
 const evUp=(await owner.query('SELECT type,cause FROM production_unit_events WHERE laboratory_id=$1 AND unit_id=$2 ORDER BY seq DESC LIMIT 1',[config.labId,unit])).rows[0];assert.equal(evUp.type,'cancelada');assert.ok(!['entregada','entrega'].includes(evUp.type));assert.ok(String(evUp.cause).includes(motivo));
 assert.equal((await owner.query('SELECT status FROM stock_reservations WHERE laboratory_id=$1 AND id=$2',[config.labId,reserva.id])).rows[0].status,'cancelada');
 assert.ok((await owner.query('SELECT count(*)::int n FROM inventory_reservation_actions WHERE laboratory_id=$1 AND reservation_id=$2',[config.labId,reserva.id])).rows[0].n>=1,'la liberación deja su acción de inventario');
 const st=(await owner.query("SELECT side,change_request_id::text cr FROM order_state_changes WHERE laboratory_id=$1 AND order_id=$2 AND kind='cancelacion'",[config.labId,f.id])).rows;assert.equal(st.length,1);assert.equal(st[0].cr,ask.body.request_id);
 assert.equal((await eventos(f.id,'orden_cancelada')).length,1);assert.equal((await eventos(f.id,'orden_cancelada'))[0].detail,motivo);
 const avisos=(await owner.query("SELECT n.title,n.body FROM notifications n JOIN capture_change_notice_contexts m ON(m.laboratory_id,m.notification_id)=(n.laboratory_id,n.id)WHERE m.laboratory_id=$1 AND m.order_id=$2 AND m.user_id=$3",[config.labId,f.id,target.user])).rows;
 assert.equal(avisos.length,1);assert.equal(avisos[0].title,'Orden cancelada por el laboratorio');assert.equal(avisos[0].body,motivo);
 const d=await dto(f.id);assert.ok(d.cycle.cancelled_at);assert.equal(d.cycle.delivered_at??null,null);
});
// CA-175/ORD-02 dato de fabricación (siguiente paso no iniciado, aviso a la estación) e instrucciones comunes con motivo e
// impacto: los prueba captura-cambio-productivo.test.js (rutas /trabajos/:workId/cambio-productivo y /cabecera-productiva).
// /edicion conserva 409 PRECIO_CONGELADO con UP; esas dos rutas son la vía de producción.
test('CA-195/INV-10: al cancelar desde Captura, lo consumido sigue cargado y lo entregado sin consumir queda por resolver con causa cancelacion',async()=>{
 await reasonFixture();
 const f=await create({count:1}),skuId=randomUUID();const c=await owner.connect();
 try{await c.query('BEGIN');await c.query("INSERT INTO skus(laboratory_id,id,code,display_name,unit,synthetic)VALUES($1,$2,$3,'Material INV-10 SINTÉTICO','unidad',true)",[config.labId,skuId,'inv10-'+randomUUID().slice(0,8)]);await c.query("INSERT INTO recipe_versions(laboratory_id,catalog_item_id,catalog_item_version,recipe_version,reason,synthetic,source)VALUES($1,$2,1,1,'Demanda INV-10 SINTÉTICA',true,'sintetica')",[config.labId,f.items[0]]);await c.query("INSERT INTO recipe_lines(laboratory_id,catalog_item_id,catalog_item_version,recipe_version,line,sku_id,quantity,unit)VALUES($1,$2,1,1,1,$3,1,'unidad')",[config.labId,f.items[0],skuId]);await c.query('INSERT INTO recipes(laboratory_id,catalog_item_id,catalog_item_version,current_recipe_version)VALUES($1,$2,1,1)',[config.labId,f.items[0]]);await c.query('COMMIT');}catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
 const inc=await incorporate(f);const unit=inc.units[0].unit_id;
 const runtime=new pg.Pool(config.db);try{await procesarEventos(runtime,f.id);}finally{await runtime.end();}
 const almacen=await sesion('almacen'),tecnico=await sesion('tecnico');
 let r=await http.post(almacen,'/api/v1/inventario/recepciones',{contract_version:'1',warehouse_id:ALMACEN_PRINCIPAL,reference:'INV-10 '+randomUUID().slice(0,8),lines:[{sku_id:skuId,new_lot:{code:'INV10-'+randomUUID().slice(0,8),expires_at:(await owner.query("SELECT((clock_timestamp()AT TIME ZONE $1)::date+400)::text AS d",[config.laboratoryTimezone])).rows[0].d},quantity:'5'}]});
 assert.equal(r.status,201,JSON.stringify(r.body));const lote=r.body.lines[0].lot_id;
 const reserva=(await owner.query("SELECT id,warehouse_id,quantity::text q,status FROM stock_reservations WHERE laboratory_id=$1 AND order_id=$2 AND sku_id=$3 AND status IN('reservada','faltante')",[config.labId,f.id,skuId])).rows[0];assert.ok(reserva,'Reserva creada por el consumidor real');
 r=await http.post(almacen,'/api/v1/inventario/surtidos',{contract_version:'1',order_id:f.id,warehouse_id:reserva.warehouse_id,lines:[{reservation_id:reserva.id,lot_id:lote,quantity:reserva.q}]});assert.equal(r.status,201,JSON.stringify(r.body));
 r=await http.post(tecnico,'/api/v1/inventario/consumos',{unit_id:unit,warehouse_id:null,lines:[{lot_id:lote,quantity:'0.1'}]});assert.equal(r.status,201,JSON.stringify(r.body));
 const work=(await owner.query('SELECT work_id FROM production_units WHERE laboratory_id=$1 AND id=$2',[config.labId,unit])).rows[0].work_id;
 const custodia=async()=>(await owner.query('SELECT assigned::text a,pending::text p,consumed::text c FROM inventory_delivery_custody WHERE laboratory_id=$1 AND work_id=$2 AND sku_id=$3',[config.labId,work,skuId])).rows;
 const antes=await custodia();assert.equal(antes.length,1);assert.equal(antes[0].c,'0.1000');
 const sinConsumir=(await owner.query('SELECT($1::numeric-0.1)::numeric(14,4)::text q',[reserva.q])).rows[0].q;assert.equal(antes[0].a,sinConsumir);
 const res=await cancel(f);assert.equal(res.status,200,JSON.stringify(res.body));
 const k=await custodia();assert.deepEqual([k[0].a,k[0].p,k[0].c],['0.0000',sinConsumir,'0.1000'],'lo consumido no cambia; lo asignado pasa a pendiente por resolver');
 const pr=(await owner.query("SELECT e.cause,e.quantity::text q FROM inventory_custody_entries e JOIN inventory_delivery_custody k ON(k.laboratory_id,k.delivery_movement_id)=(e.laboratory_id,e.delivery_movement_id)WHERE e.laboratory_id=$1 AND k.work_id=$2 AND e.kind='por_resolver'",[config.labId,work])).rows;
 assert.deepEqual(pr.map(x=>[x.cause,x.q]),[['cancelacion',sinConsumir]]);
 assert.equal((await owner.query('SELECT status FROM production_units WHERE laboratory_id=$1 AND id=$2',[config.labId,unit])).rows[0].status,'cancelada');
 r=await http.post(tecnico,'/api/v1/inventario/consumos',{unit_id:unit,warehouse_id:null,lines:[{lot_id:lote,quantity:'0.1'}]});assert.deepEqual([r.status,r.body.code],[409,'UNIDAD_CANCELADA'],JSON.stringify(r.body));
});
