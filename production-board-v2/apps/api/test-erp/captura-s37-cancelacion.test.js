// S37-T1: cotejo por API de CA-186, CA-191 (parte API), CA-192, CA-193, CA-196, CA-197 y CA-199. Datos SINTÉTICOS.
// Cobertura ya existente que NO se repite aquí:
//  - captura-cancelacion-integrada: cancelar con motor real conserva cargo/cotización, atomicidad, solicitud clínica antes de UP aplicada, terminada real (ORDEN_TERMINADA), bulto sellado.
//  - captura-cancelacion-500 / captura-cancelacion-avisos: motivo hasta 500, reserva faltante cancelada con ledger, aviso dirigido a la clínica con el motivo (R-193).
//  - captura-s31-cotejo (CA-142): la cancelación cierra las pruebas abiertas con evento.
//  - captura-incorporacion-circuito (CA-197/198): reabrir y anular devolución con compensación; en producción no reabre.
// Al final del archivo: grupo aislado. Cambia temporalmente el catálogo global motivos_correccion_estado (CA-199) y crea un rol temporal; ambos se restauran.
import {capturarConfiguracion,restaurarConfiguracion,instalarCalendarioSintetico} from './captura-configuracion-fixture.js';
import {poolRuntime} from '../src/conexiones.js';
import test,{before,after}from'node:test';import assert from'node:assert/strict';import{randomUUID}from'node:crypto';import{owner,config,USERS,nuevaApp,cliente,sesion,procesarEventos}from'./helpers.js';
let app,http,admin,context,customer,dentist,route,list;
let configuracionPrevia;
before(async()=>{
 configuracionPrevia=await capturarConfiguracion(owner,config.labId,['comercial.precios','clientes.estados','finanzas.credito','laboratorio.calendario']);await instalarCalendarioSintetico(owner,config.labId,USERS.admin);
 app=await nuevaApp({dispatcher:false});http=cliente(app);admin=await sesion('admin');const c=await owner.connect();try{await c.query('BEGIN');
 const source=(await c.query("SELECT cd.customer_id,cd.dentist_id FROM customer_dentists cd JOIN customer_profiles cp ON(cp.laboratory_id,cp.customer_id)=(cd.laboratory_id,cd.customer_id)WHERE cd.laboratory_id=$1 AND cd.active AND cp.code='CLN-001' ORDER BY cd.dentist_id LIMIT 1",[config.labId])).rows[0];assert.ok(source);customer=source.customer_id;dentist=source.dentist_id;context=randomUUID();await c.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,capture_duty)VALUES($1,$2,$3,'lab_staff',$4,'reception')",[config.labId,context,USERS.admin,customer]);for(const permission of['orders.read','orders.create','orders.economy.read'])await c.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,$3)',[config.labId,context,permission]);
 route=(await c.query("SELECT r.id,r.line_id FROM production_routes r JOIN route_versions v ON(v.laboratory_id,v.route_id)=(r.laboratory_id,r.id)JOIN route_nodes n ON(n.laboratory_id,n.route_id,n.version)=(v.laboratory_id,v.route_id,v.version)JOIN stations s ON(s.laboratory_id,s.id)=(n.laboratory_id,n.station_id)WHERE r.laboratory_id=$1 AND r.active AND v.status='publicada'AND s.active ORDER BY r.id,n.ordinal LIMIT 1",[config.labId])).rows[0];assert.ok(route,'Ruta publicada SINTÉTICA requerida');
 list=(await c.query('SELECT coalesce(cp.price_list_id,(SELECT id FROM price_lists WHERE laboratory_id=$1 AND is_default AND active LIMIT 1))AS id FROM customer_profiles cp WHERE laboratory_id=$1 AND customer_id=$2',[config.labId,customer])).rows[0].id;assert.ok(list);
 const operation=randomUUID();await c.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash)VALUES($1,$2,$3,'guardarConfiguracion','incorporacion-circuito-SINTETICO')",[config.labId,USERS.admin,operation]);
 const status=(await c.query('SELECT status FROM customer_profiles WHERE laboratory_id=$1 AND customer_id=$2',[config.labId,customer])).rows[0].status;
 for(const[scope,patch]of[['comercial.precios',{redondeo:'ninguno',mostrar_iva_incluido:false}],['ordenes.duplicados',{valor:24,unidad:'horas'}],['finanzas.credito',{bloquear_con_vencido:false,dias_credito_default:30}],['clientes.estados',{[status]:{bloquea_aprobacion:false,descripcion:'Estado SINTÉTICO'}}]]){const current=(await c.query('SELECT v.payload FROM settings_current s JOIN settings_versions v ON(v.laboratory_id,v.scope,v.revision)=(s.laboratory_id,s.scope,s.revision)WHERE s.laboratory_id=$1 AND s.scope=$2',[config.labId,scope])).rows[0]?.payload??{},revision=(await c.query('SELECT(coalesce(max(revision),0)+1)::text AS revision FROM settings_versions WHERE laboratory_id=$1 AND scope=$2',[config.labId,scope])).rows[0].revision;await c.query('INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason)VALUES($1,$2,$3,$4,$5,$6,$7)',[config.labId,scope,revision,JSON.stringify({...current,...patch}),USERS.admin,operation,'Configuración de prueba SINTÉTICA']);await c.query('INSERT INTO settings_current(laboratory_id,scope,revision)VALUES($1,$2,$3)ON CONFLICT(laboratory_id,scope)DO UPDATE SET revision=excluded.revision',[config.labId,scope,revision]);}
 const rev=(await c.query('SELECT coalesce(max(config_revision),0)+1 AS rev FROM incorporation_config_versions WHERE laboratory_id=$1',[config.labId])).rows[0].rev;await c.query("INSERT INTO incorporation_config_versions(laboratory_id,config_revision,mode,reason)VALUES($1,$2,'por_trabajos','Modo SINTÉTICO para incorporación parcial')",[config.labId,rev]);await c.query('INSERT INTO incorporation_config(laboratory_id,config_revision)VALUES($1,$2)ON CONFLICT(laboratory_id)DO UPDATE SET config_revision=excluded.config_revision',[config.labId,rev]);
 await c.query("INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,attributes)VALUES($1,$2,'motivos_correccion_estado','ensayo-circuito','Corrección SINTÉTICA','{}')ON CONFLICT(laboratory_id,catalog_key,code)DO NOTHING",[config.labId,randomUUID()]);await c.query("UPDATE operations SET status='confirmed',http_status=200,result='{}' WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3",[config.labId,USERS.admin,operation]);await c.query('COMMIT');
 }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
});after(async()=>{
 await restaurarConfiguracion(owner,config.labId,USERS.admin,configuracionPrevia??[]);await app?.close();await owner.end();});
const post=(path,body,options={})=>http.post(admin,path,body,{...options,extraHeaders:{...options.extraHeaders,'x-order-context':context}});
async function dto(id){const r=await http.raw(admin,{url:`/api/v1/captura/ordenes/${id}`,headers:{'x-order-context':context}});assert.equal(r.status,200,JSON.stringify(r.body));return r.body;}
async function create({count=2,price='100.00',routing=true}={}){
 const c=await owner.connect();const items=[];try{await c.query('BEGIN');for(let i=0;i<count;i++){const item=randomUUID();await c.query("INSERT INTO catalog_items(laboratory_id,id,category)VALUES($1,$2,'fija')",[config.labId,item]);await c.query(`INSERT INTO catalog_item_versions(laboratory_id,item_id,version,display_name,unit,details_schema_version,synthetic,enabled,concept_class,search_key,charge_unit,material_mode,restoration_kind,business_days)VALUES($1,$2,1,'Concepto circuito SINTÉTICO','pieza','sin-detalles-v1',true,true,'principal','circuito-sintetico','pieza','no_aplica','definitiva',0)`,[config.labId,item]);await c.query("INSERT INTO catalog_item_version_roles(laboratory_id,item_id,version,role,admits_normal,admits_ausente,admits_implante)VALUES($1,$2,1,'unidad',true,false,false)",[config.labId,item]);await c.query("INSERT INTO price_list_items(laboratory_id,price_list_id,catalog_item_id,price_key,price,zero_declared,zero_reason)VALUES($1,$2,$3,'unico',$4,$5,$6)",[config.labId,list,item,price,price==='0.00',price==='0.00'?'Sin cargo SINTÉTICO declarado':null]);if(routing)await c.query('INSERT INTO catalog_item_routing(laboratory_id,catalog_item_id,line_id,route_id)VALUES($1,$2,$3,$4)',[config.labId,item,route.line_id,route.id]);items.push(item);}await c.query('COMMIT');}catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
 const body={contract_version:'2',context_id:context,customer_id:customer,header:{patient_reference:'Circuito SINTÉTICO '+randomUUID(),requesting_dentist_id:dentist,dentition:'adulta',received_at:null,requested_due_date:null,instructions:null},sent_items:[],tooth_states:[],works:items.map((item,i)=>({client_work_key:randomUUID(),catalog_item_id:item,catalog_item_version:'1',quantity:'1',description:'Trabajo SINTÉTICO '+i,instructions:null,requested_due_date:null,lines:[{line_no:1,line_key:randomUUID(),catalog_item_id:item,catalog_item_version:'1',restoration_kind:'definitiva',arch:'superior',teeth:[{tooth:11+i,role:'unidad'}],connectors:[]}]}))};
 const made=await post('/api/v1/captura/ordenes',body);assert.equal(made.status,201,JSON.stringify(made.body));const id=made.body.order_id;const scan=await post(`/api/v1/captura/ordenes/${id}/escaneos`,{context_id:context,url:'https://example.com/escaneo-circuito-sintetico',replaces_link_id:null});assert.equal(scan.status,201,JSON.stringify(scan.body));
 let state=await dto(id);const quote=await post(`/api/v1/captura/ordenes/${id}/cotizacion`,{context_id:context,expected_revision:state.admin_revision,kind:'guardada',reason:null});assert.equal(quote.status,201,JSON.stringify(quote.body));assert.equal(quote.body.total,price==='0.00'?'0.00':count===2?'200.00':'100.00');
 state=await dto(id);const sent=await post(`/api/v1/captura/ordenes/${id}/enviar`,{context_id:context,expected_revision:state.revision,attachment_ids:[],scan_link_ids:[scan.body.link_id]});assert.equal(sent.status,200,JSON.stringify(sent.body));return{id,items,quoteRevision:quote.body.quote_revision};
}
async function accept(f){const state=await dto(f.id),date=(await owner.query("SELECT((clock_timestamp()AT TIME ZONE $1)::date+7)::text AS date",[config.laboratoryTimezone])).rows[0].date;const r=await post(`/api/v1/captura/ordenes/${f.id}/aceptacion`,{context_id:context,expected_revision:state.admin_revision,expected_order_revision:state.revision,quote_revision:f.quoteRevision,priority:'normal',site_id:null,observations:null,commitments:state.works.map(w=>({work_id:w.work_id,committed_due_date:date,requested_due_date_response:null,reason_code:'otro',reason:'Fecha manual SINTÉTICA sin recepción'}))});assert.equal(r.status,200,JSON.stringify(r.body));return dto(f.id);}
async function incorporation(f,workIds=null){const state=await dto(f.id);return{path:`/api/v1/captura/ordenes/${f.id}/incorporacion`,body:{context_id:context,expected_revision:state.admin_revision,expected_order_revision:state.revision,quote_revision:f.quoteRevision,work_ids:workIds}};}
async function enableClinic(){
 const r=(await owner.query('SELECT revision::text FROM customer_portal_settings WHERE laboratory_id=$1 AND customer_id=$2',[config.labId,customer])).rows[0]?.revision??'0';
 const response=await http.post(admin,`/api/v1/captura/clientes/${customer}/politicas`,{who_creates_orders:'ambos',visibility:['ordenes'],branch_required:false,expected_revision:r,reason:'Política SINTÉTICA cancelación'});assert.equal(response.status,200,JSON.stringify(response.body));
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
test('CA-186/192: entregada → Cancelada da 409 TRANSICION_INVALIDA y terminada → Cancelada da 409 ORDEN_TERMINADA; no mutan',async()=>{
 await reasonFixture();
 const f=await create({count:1}),inc=await incorporate(f);await makeReady(inc.units[0].unit_id);
 let before=await dto(f.id);let r=await cancel(f);assert.equal(r.status,409,JSON.stringify(r.body));assert.equal(codigo(r),'ORDEN_TERMINADA');
 await entregarUnidad(inc.units[0].unit_id);await owner.query('UPDATE order_admin SET delivered_at=clock_timestamp(),revision=revision+1 WHERE laboratory_id=$1 AND order_id=$2',[config.labId,f.id]);// igual que flujo.js:332 al completarse la entrega
 assert.ok((await owner.query('SELECT delivered_at FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',[config.labId,f.id])).rows[0].delivered_at,'La entrega de la única UP debe marcar la orden entregada');
 before=await dto(f.id);r=await cancel(f);assert.equal(r.status,409,JSON.stringify(r.body));assert.equal(codigo(r),'TRANSICION_INVALIDA');
 const after=await dto(f.id);assert.equal(after.admin_revision,before.admin_revision);assert.equal(after.cycle.cancelled_at,null);
 assert.equal((await owner.query("SELECT count(*)::int n FROM order_state_changes WHERE laboratory_id=$1 AND order_id=$2 AND kind='cancelacion'",[config.labId,f.id])).rows[0].n,0);
});
test('R-193 (David, 2026-12-08, ACC-01): Recepción cancela una orden cancelable y no una terminada',async()=>{
 await reasonFixture();
 const recepcion=await sesion('recepcion'),ctx=randomUUID();
 await owner.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,capture_duty)VALUES($1,$2,$3,'lab_staff',$4,'reception')",[config.labId,ctx,USERS.recepcion,customer]);
 for(const p of['orders.read','orders.create'])await owner.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,$3)',[config.labId,ctx,p]);
 const cancelRec=async f=>{const d=await dto(f.id);return http.post(recepcion,`/api/v1/captura/ordenes/${f.id}/cancelacion`,{context_id:ctx,expected_revision:d.admin_revision,reason_code:'cancel-s37',reason_text:'Motivo SINTÉTICO de Recepción'},{extraHeaders:{'x-order-context':ctx}});};
 const cancelaciones=async id=>(await owner.query("SELECT count(*)::int n FROM order_state_changes WHERE laboratory_id=$1 AND order_id=$2 AND kind='cancelacion'",[config.labId,id])).rows[0].n;
 // Una orden enviada (cancelable): Recepción la cancela y el estado lo ofrece.
 const a=await create({count:1});
 const estado=await http.raw(recepcion,{url:`/api/v1/captura/ordenes/${a.id}/estado`,headers:{'x-order-context':ctx}});assert.equal(estado.status,200,JSON.stringify(estado.body));assert.equal(estado.body.capabilities.cancelar.allowed,true);
 for(const accion of['descancelar','reabrir','anular_devolucion'])assert.equal(estado.body.capabilities[accion].allowed,false,accion+': Recepción cancela pero no administra');
 let r=await cancelRec(a);assert.equal(r.status,200,JSON.stringify(r.body));assert.ok((await dto(a.id)).cycle.cancelled_at);assert.equal(await cancelaciones(a.id),1);
 // Una terminada no se cancela, ni siquiera por Recepción (D28): mismo error que para Coordinación y sin cambios.
 const b=await create({count:1}),inc=await incorporate(b);await makeReady(inc.units[0].unit_id);
 const antes=await dto(b.id);r=await cancelRec(b);assert.equal(r.status,409,JSON.stringify(r.body));assert.equal(codigo(r),'ORDEN_TERMINADA');
 const despues=await dto(b.id);assert.equal(despues.admin_revision,antes.admin_revision);assert.equal(despues.cycle.cancelled_at,null);assert.equal(await cancelaciones(b.id),0);
 // Entregada: 409 TRANSICION_INVALIDA, también para Recepción, sin cambios.
 await entregarUnidad(inc.units[0].unit_id);await owner.query('UPDATE order_admin SET delivered_at=clock_timestamp(),revision=revision+1 WHERE laboratory_id=$1 AND order_id=$2',[config.labId,b.id]);
 const antesE=await dto(b.id);r=await cancelRec(b);assert.equal(r.status,409,JSON.stringify(r.body));assert.equal(codigo(r),'TRANSICION_INVALIDA');
 assert.equal((await dto(b.id)).admin_revision,antesE.admin_revision);assert.equal(await cancelaciones(b.id),0);
 // Ya cancelada (la orden `a`): segundo intento de Recepción, 409 ORDEN_CANCELADA y la cancelación sigue siendo una sola.
 const antesC=await dto(a.id);r=await cancelRec(a);assert.equal(r.status,409,JSON.stringify(r.body));assert.equal(codigo(r),'ORDEN_CANCELADA');
 assert.equal((await dto(a.id)).admin_revision,antesC.admin_revision);assert.equal(await cancelaciones(a.id),1);
});
test('CA-186: dos transiciones no listadas más (descancelar una viva, anular devolución de una no devuelta) dan 409 TRANSICION_INVALIDA',async()=>{
 await reasonFixture();const f=await create({count:1});await accept(f);
 for(const suffix of['descancelacion','anular-devolucion']){const r=await post(`${U(f.id)}/${suffix}`,await reasonBody(f));assert.equal(r.status,409,suffix+JSON.stringify(r.body));assert.equal(codigo(r),'TRANSICION_INVALIDA',suffix);}
 const c=await cancel(f);assert.equal(c.status,200,JSON.stringify(c.body));
 const again=await cancel(f);assert.equal(again.status,409,JSON.stringify(again.body));assert.equal(codigo(again),'ORDEN_CANCELADA');
 const reopen=await post(`${U(f.id)}/reabrir-revision`,await reasonBody(f));assert.equal(reopen.status,409,JSON.stringify(reopen.body));assert.equal(codigo(reopen),'TRANSICION_INVALIDA');
});
test('CA-186: cancelar con motivo deja su evento orden_cancelada, historia y efecto en dinero (importe y fuente en NULL)',async()=>{
 await reasonFixture();const f=await create({count:1});await accept(f);
 const r=await cancel(f);assert.equal(r.status,200,JSON.stringify(r.body));
 assert.equal((await eventos(f.id,'orden_cancelada')).length,1);
 const a=(await owner.query('SELECT amount,amount_source FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',[config.labId,f.id])).rows[0];assert.equal(a.amount,null);assert.equal(a.amount_source,null);
 const d=await post(`${U(f.id)}/descancelacion`,await reasonBody(f));assert.equal(d.status,200,JSON.stringify(d.body));assert.equal((await eventos(f.id,'orden_descancelada')).length,1);
 assert.equal((await owner.query("SELECT count(*)::int n FROM order_state_changes WHERE laboratory_id=$1 AND order_id=$2 AND kind='descancelacion'",[config.labId,f.id])).rows[0].n,1);
});
test('CA-192: la solicitud de cancelación de la clínica aplicada deja la cancelación «a petición de la clínica» (change_request_id)',async()=>{
 await reasonFixture();await enableClinic();const f=await create({count:1});await accept(f);
 const portal=await sesion('logistica'),ctx=randomUUID();await owner.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id)VALUES($1,$2,$3,'clinic_admin',$4)",[config.labId,ctx,USERS.logistica,customer]);for(const p of['orders.read','orders.create'])await owner.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,$3)',[config.labId,ctx,p]);
 const before=await dto(f.id),path=`${U(f.id)}/solicitudes-cambio`;
 const ask=await http.post(portal,path,{context_id:ctx,expected_order_revision:before.revision,request_kind:'cancelacion',reason:'Solicitud S37 SINTÉTICA',attachment_ids:[]},{extraHeaders:{'x-order-context':ctx}});assert.equal(ask.status,201,JSON.stringify(ask.body));
 const res=await post(`${path}/${ask.body.request_id}/resolver`,{context_id:context,expected_revision:ask.body.revision,expected_order_revision:before.revision,status:'aplicada',reason:'Decisión S37 SINTÉTICA',cancellation:{reason_code:'cancel-s37',reason_text:'Motivo S37 SINTÉTICO',related_order_id:null}});assert.equal(res.status,200,JSON.stringify(res.body));
 const row=(await owner.query("SELECT change_request_id::text,side FROM order_state_changes WHERE laboratory_id=$1 AND order_id=$2 AND kind='cancelacion'",[config.labId,f.id])).rows[0];assert.equal(row.change_request_id,ask.body.request_id);assert.equal(row.side,'laboratorio');
});
test('CA-192/V-348: la solicitud abierta en producción, ya terminada la orden, no se aplica (409 ORDEN_TERMINADA); sigue terminada y sin cancelar',async()=>{
 await reasonFixture();await enableClinic();const f=await create({count:1});await accept(f);
 const portal=await sesion('logistica'),ctx=randomUUID();await owner.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id)VALUES($1,$2,$3,'clinic_admin',$4)",[config.labId,ctx,USERS.logistica,customer]);for(const p of['orders.read','orders.create'])await owner.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,$3)',[config.labId,ctx,p]);
 const req=await incorporation(f);const inc=await post(req.path,req.body);assert.equal(inc.status,200,JSON.stringify(inc.body));
 const s0=await dto(f.id),path=`${U(f.id)}/solicitudes-cambio`;
 const ask=await http.post(portal,path,{context_id:ctx,expected_order_revision:s0.revision,request_kind:'cancelacion',reason:'Solicitud abierta S37 SINTÉTICA',attachment_ids:[]},{extraHeaders:{'x-order-context':ctx}});assert.equal(ask.status,201,JSON.stringify(ask.body));
 await makeReady(inc.body.units[0].unit_id);
 const s1=await dto(f.id);
 const apply=await post(`${path}/${ask.body.request_id}/resolver`,{context_id:context,expected_revision:ask.body.revision,expected_order_revision:s1.revision,status:'aplicada',reason:'Decisión S37 SINTÉTICA',cancellation:{reason_code:'cancel-s37',reason_text:'Motivo S37 SINTÉTICO',related_order_id:null}});
 assert.equal(apply.status,409,JSON.stringify(apply.body));assert.equal(codigo(apply),'ORDEN_TERMINADA');
 assert.equal((await dto(f.id)).cycle.cancelled_at,null);
 // La clínica tampoco puede pedir una cancelación nueva de la terminada.
 const again=await http.post(portal,path,{context_id:ctx,expected_order_revision:s1.revision,request_kind:'cancelacion',reason:'Otra solicitud S37 SINTÉTICA',attachment_ids:[]},{extraHeaders:{'x-order-context':ctx}});
 assert.equal(again.status,409,JSON.stringify(again.body));assert.equal(codigo(again),'ORDEN_TERMINADA');
});
test('CA-193: aceptada con prueba y material reservado → sin importe ni saldo, reserva cancelada, prueba cerrada con evento, orden cerrada',async()=>{
 await reasonFixture();
 const proofCode='pru-'+randomUUID().slice(0,8);await owner.query("INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,attributes)VALUES($1,$2,'pruebas',$3,'Prueba S37 SINTÉTICA',$4)",[config.labId,randomUUID(),proofCode,JSON.stringify({tipos_trabajo:['fija']})]);
 const f=await create({count:1}),skuId=randomUUID();const c=await owner.connect();
 try{await c.query('BEGIN');await c.query("INSERT INTO skus(laboratory_id,id,code,display_name,unit,synthetic)VALUES($1,$2,$3,'Material S37 SINTÉTICO','unidad',true)",[config.labId,skuId,'s37-'+randomUUID().slice(0,8)]);await c.query("INSERT INTO recipe_versions(laboratory_id,catalog_item_id,catalog_item_version,recipe_version,reason,synthetic,source)VALUES($1,$2,1,1,'Demanda S37 SINTÉTICA',true,'sintetica')",[config.labId,f.items[0]]);await c.query("INSERT INTO recipe_lines(laboratory_id,catalog_item_id,catalog_item_version,recipe_version,line,sku_id,quantity,unit)VALUES($1,$2,1,1,1,$3,1,'unidad')",[config.labId,f.items[0],skuId]);await c.query('INSERT INTO recipes(laboratory_id,catalog_item_id,catalog_item_version,current_recipe_version)VALUES($1,$2,1,1)',[config.labId,f.items[0]]);await c.query('COMMIT');}catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
 await accept(f);const runtime=poolRuntime(config);try{await procesarEventos(runtime,f.id);}finally{await runtime.end();}
 const reserva=(await owner.query('SELECT id,status FROM stock_reservations WHERE laboratory_id=$1 AND order_id=$2 AND sku_id=$3',[config.labId,f.id,skuId])).rows[0];assert.ok(reserva,'Reserva creada por el consumidor real');assert.ok(['faltante','reservada'].includes(reserva.status));
 const s=await dto(f.id);const proof=await post(`${U(f.id)}/pruebas`,{context_id:context,kind:'catalogo',proof_code:proofCode,work_id:s.works[0].work_id});assert.equal(proof.status,201,JSON.stringify(proof.body));
 const sent=await post(`${U(f.id)}/pruebas/${proof.body.proof_id}/eventos`,{context_id:context,kind:'enviada',expected_seq:'0'});
 const r=await cancel(f);assert.equal(r.status,200,JSON.stringify(r.body));
 const a=(await owner.query('SELECT amount,amount_source,cancelled_at FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',[config.labId,f.id])).rows[0];assert.equal(a.amount,null);assert.equal(a.amount_source,null);assert.ok(a.cancelled_at);
 assert.equal((await owner.query("SELECT count(*)::int n FROM charges WHERE laboratory_id=$1 AND order_id=$2",[config.labId,f.id])).rows[0].n,0,'sin saldo: no hay cargo');
 assert.equal((await owner.query('SELECT status FROM stock_reservations WHERE laboratory_id=$1 AND id=$2',[config.labId,reserva.id])).rows[0].status,'cancelada');
 const kinds=(await owner.query('SELECT kind FROM order_proof_events WHERE laboratory_id=$1 AND proof_id=$2 ORDER BY seq',[config.labId,proof.body.proof_id])).rows.map(x=>x.kind);assert.equal(kinds.at(-1),'cerrada_por_cancelacion',JSON.stringify({kinds,sent:sent.status,body:sent.body}));
 assert.equal((await eventos(f.id,'prueba_cerrada_por_cancelacion')).length,1);
 const d=await dto(f.id);assert.ok(d.cycle.cancelled_at);
 // Aviso a la otra parte con el motivo: ver captura-cancelacion-avisos (R193); aquí solo el evento de la orden con el motivo.
 assert.equal((await eventos(f.id,'orden_cancelada'))[0].detail,'Motivo S37 SINTÉTICO');
});
test('CA-196: un motivo que exige orden relacionada se rechaza sin original y con una original de otro cliente',async()=>{
 const code='dup-s37';await owner.query("INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,attributes)VALUES($1,$2,'motivos_cancelacion',$3,'Duplicada S37 SINTÉTICA',$4)ON CONFLICT(laboratory_id,catalog_key,code)DO NOTHING",[config.labId,randomUUID(),code,JSON.stringify({exige_orden_relacionada:true})]);
 const f=await create({count:1});await accept(f);
 const sin=await post(`${U(f.id)}/cancelacion`,await reasonBody(f,{reason_code:code}));assert.equal(sin.status,422,JSON.stringify(sin.body));assert.equal(codigo(sin),'ORDEN_RELACIONADA_REQUERIDA');
 const propia=await post(`${U(f.id)}/cancelacion`,await reasonBody(f,{reason_code:code,related_order_id:f.id}));assert.equal(propia.status,422,JSON.stringify(propia.body));assert.equal(codigo(propia),'ORDEN_RELACIONADA_INVALIDA');
 const otro=(await owner.query('SELECT o.id FROM orders o WHERE o.laboratory_id=$1 AND o.customer_id<>$2 LIMIT 1',[config.labId,customer])).rows[0];
 if(otro){const r=await post(`${U(f.id)}/cancelacion`,await reasonBody(f,{reason_code:code,related_order_id:otro.id}));assert.equal(r.status,422,JSON.stringify(r.body));assert.equal(codigo(r),'ORDEN_RELACIONADA_INVALIDA');}
 assert.equal((await dto(f.id)).cycle.cancelled_at,null);
 const original=await create({count:1});await accept(original);
 const ok=await post(`${U(f.id)}/cancelacion`,await reasonBody(f,{reason_code:code,related_order_id:original.id}));assert.equal(ok.status,200,JSON.stringify(ok.body));
 assert.equal((await owner.query("SELECT related_order_id::text r FROM order_state_changes WHERE laboratory_id=$1 AND order_id=$2 AND kind='cancelacion'",[config.labId,f.id])).rows[0].r,original.id);
});
test('CA-197: descancelar sin ordenes.administrar da 403; con el rol designado y con motivo vuelve al estado previo; sin motivo no',async()=>{
 await reasonFixture();const f=await create({count:1});await accept(f);const c=await cancel(f);assert.equal(c.status,200,JSON.stringify(c.body));
 await conRolAdministrar(async({ctx,asignar})=>{
  const coord=await sesion('coordinador'),path=`${U(f.id)}/descancelacion`;
  const send=async body=>http.post(coord,path,body,{extraHeaders:{'x-order-context':ctx}});
  const body=async extra=>({context_id:ctx,expected_revision:(await dto(f.id)).admin_revision,reason_code:'ensayo-circuito',reason_text:'Motivo S37 SINTÉTICO',...extra});
  let r=await send(await body());assert.equal(r.status,403,JSON.stringify(r.body));assert.equal(codigo(r),'NO_AUTORIZADO');
  await asignar();
  r=await send(await body({reason_text:''}));assert.ok([400,422].includes(r.status),JSON.stringify(r.body));assert.ok((await dto(f.id)).cycle.cancelled_at,'sin motivo no descancela');
  r=await send(await body());assert.equal(r.status,200,JSON.stringify(r.body));
 });
 assert.equal((await dto(f.id)).cycle.cancelled_at,null);
 assert.equal((await owner.query("SELECT actor_id::text a FROM order_state_changes WHERE laboratory_id=$1 AND order_id=$2 AND kind='descancelacion'",[config.labId,f.id])).rows[0].a,USERS.coordinador);
});
test('CA-197 (David, 2026-12-09): descancelar una orden cancelada en producción da 409 ADAPTADOR_CANCELACION_PENDIENTE y no la revive',async()=>{
 await reasonFixture();const f=await create({count:1});await incorporate(f);
 const c=await cancel(f);assert.equal(c.status,200,JSON.stringify(c.body));
 const unidades=async()=>(await owner.query('SELECT id::text,status,revision::text FROM production_units WHERE laboratory_id=$1 AND order_id=$2 ORDER BY id',[config.labId,f.id])).rows;
 const unidadesAntes=await unidades();assert.ok(unidadesAntes.length>0,'la orden tiene unidades de producción');
 const antes=await dto(f.id);assert.ok(antes.cycle.cancelled_at);assert.equal(antes.allowed_actions.includes('descancelar'),false,'la lista de acciones no ofrece descancelar');
 const r=await post(`${U(f.id)}/descancelacion`,await reasonBody(f));assert.equal(r.status,409,JSON.stringify(r.body));assert.equal(codigo(r),'ADAPTADOR_CANCELACION_PENDIENTE');
 const despues=await dto(f.id);assert.ok(despues.cycle.cancelled_at,'sigue cancelada');assert.equal(despues.admin_revision,antes.admin_revision,'no muta');
 assert.equal((await owner.query("SELECT count(*)::int n FROM order_state_changes WHERE laboratory_id=$1 AND order_id=$2 AND kind='descancelacion'",[config.labId,f.id])).rows[0].n,0);
 assert.equal((await eventos(f.id,'orden_descancelada')).length,0);
 assert.deepEqual(await unidades(),unidadesAntes,'las unidades quedan como estaban');
});
// En Captura el cargo nace al pasar a producción (captura-incorporacion.js), así que el cargo solo nunca frena: frena la producción.
test('CA-197 (David, 2026-12-09, decisión 39): una orden aceptada y cancelada antes de producción se descancela; el panel la ofrece',async()=>{
 await reasonFixture();const f=await create({count:1});await accept(f);
 const c=await cancel(f);assert.equal(c.status,200,JSON.stringify(c.body));
 const estado=await http.raw(admin,{url:`${U(f.id)}/estado`,headers:{'x-order-context':context}});assert.equal(estado.status,200,JSON.stringify(estado.body));
 assert.equal(estado.body.capabilities.descancelar.allowed,true,JSON.stringify(estado.body.capabilities.descancelar));assert.ok((await dto(f.id)).allowed_actions.includes('descancelar'));
 const d=await post(`${U(f.id)}/descancelacion`,await reasonBody(f));assert.equal(d.status,200,JSON.stringify(d.body));assert.equal((await dto(f.id)).cycle.cancelled_at,null);
});
test('CA-197: reabrir en producción da 409 TRANSICION_INVALIDA; reabrir/anular/corregir una terminada da 409 ORDEN_TERMINADA; el administrador reabre con motivo y deja orden_reabierta',async()=>{
 await reasonFixture();
 const g=await create({count:1});await accept(g);
 const ok=await post(`${U(g.id)}/reabrir-revision`,await reasonBody(g));assert.equal(ok.status,200,JSON.stringify(ok.body));assert.equal((await eventos(g.id,'orden_reabierta')).length,1);
 const h=await create({count:1}),inc=await incorporate(h);
 let r=await post(`${U(h.id)}/reabrir-revision`,await reasonBody(h));assert.equal(r.status,409,JSON.stringify(r.body));assert.equal(codigo(r),'TRANSICION_INVALIDA');
 await makeReady(inc.units[0].unit_id);
 for(const suffix of['reabrir-revision','anular-devolucion','descancelacion']){r=await post(`${U(h.id)}/${suffix}`,await reasonBody(h));assert.equal(r.status,409,suffix+JSON.stringify(r.body));assert.equal(codigo(r),'ORDEN_TERMINADA',suffix);}
});
test('CA-199: sin motivos_correccion_estado descancelar da 409 CONFIGURACION_PENDIENTE y con motivo configurado funciona (grupo aislado)',async()=>{
 await reasonFixture();const f=await create({count:1});await accept(f);const c=await cancel(f);assert.equal(c.status,200,JSON.stringify(c.body));
 const previos=(await owner.query("SELECT id FROM tech_catalog_items WHERE laboratory_id=$1 AND catalog_key='motivos_correccion_estado' AND active",[config.labId])).rows.map(x=>x.id);
 try{
  await owner.query("UPDATE tech_catalog_items SET active=false,revision=revision+1 WHERE laboratory_id=$1 AND catalog_key='motivos_correccion_estado' AND active",[config.labId]);
  const r=await post(`${U(f.id)}/descancelacion`,await reasonBody(f));assert.equal(r.status,409,JSON.stringify(r.body));assert.equal(codigo(r),'CONFIGURACION_PENDIENTE');assert.ok((await dto(f.id)).cycle.cancelled_at);
 }finally{if(previos.length)await owner.query('UPDATE tech_catalog_items SET active=true,revision=revision+1 WHERE laboratory_id=$1 AND id=ANY($2::uuid[])',[config.labId,previos]);}
 const ok=await post(`${U(f.id)}/descancelacion`,await reasonBody(f));assert.equal(ok.status,200,JSON.stringify(ok.body));
 // Estructura: cada motivo de cancelación declara exige_orden_relacionada (boolean).
 const mot=(await owner.query("SELECT attributes FROM tech_catalog_items WHERE laboratory_id=$1 AND catalog_key='motivos_cancelacion' AND active",[config.labId])).rows;assert.ok(mot.length>0);assert.ok(mot.every(m=>typeof m.attributes?.exige_orden_relacionada==='boolean'));
});
