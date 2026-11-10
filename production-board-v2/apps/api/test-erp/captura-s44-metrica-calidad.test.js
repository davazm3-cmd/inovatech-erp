// S44-T3 · CA-205: la métrica de Calidad cuenta repeticiones y retrabajos por separado (R-205). HTTP, fixtures SINTÉTICOS.
import {capturarConfiguracion,restaurarConfiguracion,instalarCalendarioSintetico} from './captura-configuracion-fixture.js';
import test,{before,after}from'node:test';import assert from'node:assert/strict';import{randomUUID}from'node:crypto';import{owner,config,USERS,nuevaApp,cliente,sesion}from './helpers.js';
let app,http,admin,context,customer,dentist,dentist2,dentistOther,otherCustomer,route,list;
let configuracionPrevia;
const REASONS={sin_cargo:'s37t6-sin-cargo',completo:'s37t6-completo',descuento:'s37t6-descuento',sin_trato:'s37t6-sin-trato'};
async function setScope(scope,payload){
 const c=await owner.connect();try{await c.query('BEGIN');const operation=randomUUID();
  await c.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash)VALUES($1,$2,$3,'guardarConfiguracion','repeticion-s37t6-SINTETICA')",[config.labId,USERS.admin,operation]);
  const revision=(await c.query('SELECT(coalesce(max(revision),0)+1)::text AS revision FROM settings_versions WHERE laboratory_id=$1 AND scope=$2',[config.labId,scope])).rows[0].revision;
  await c.query('INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason)VALUES($1,$2,$3,$4,$5,$6,$7)',[config.labId,scope,revision,JSON.stringify(payload),USERS.admin,operation,'Configuración de prueba SINTÉTICA S37-T6']);
  await c.query('INSERT INTO settings_current(laboratory_id,scope,revision)VALUES($1,$2,$3)ON CONFLICT(laboratory_id,scope)DO UPDATE SET revision=excluded.revision',[config.labId,scope,revision]);
  await c.query("UPDATE operations SET status='confirmed',http_status=200,result='{}' WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3",[config.labId,USERS.admin,operation]);await c.query('COMMIT');
 }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
}
const tratos=()=>setScope('ordenes.repeticion',{motivos:[
 {codigo:REASONS.sin_cargo,trato:'sin_cargo',pct:null},{codigo:REASONS.completo,trato:'cobro_completo',pct:null},{codigo:REASONS.descuento,trato:'descuento',pct:'50'}]});
before(async()=>{
 configuracionPrevia=await capturarConfiguracion(owner,config.labId,['comercial.precios','comercial.descuento_dentista','clientes.estados','finanzas.credito','ordenes.repeticion','ordenes.duplicados','laboratorio.calendario']);await instalarCalendarioSintetico(owner,config.labId,USERS.admin);
 app=await nuevaApp({dispatcher:false});http=cliente(app);admin=await sesion('admin');const c=await owner.connect();try{await c.query('BEGIN');
 const source=(await c.query("SELECT customer_id,dentist_id FROM customer_dentists WHERE laboratory_id=$1 AND active ORDER BY customer_id,dentist_id LIMIT 1",[config.labId])).rows[0];assert.ok(source);customer=source.customer_id;dentist=source.dentist_id;
 otherCustomer=(await c.query('SELECT customer_id FROM customer_profiles WHERE laboratory_id=$1 AND customer_id<>$2 ORDER BY customer_id LIMIT 1',[config.labId,customer])).rows[0]?.customer_id;assert.ok(otherCustomer,'Se requiere otro cliente SINTÉTICO');
 dentist2=randomUUID();dentistOther=randomUUID();
 for(const[id,cust]of[[dentist2,customer],[dentistOther,otherCustomer]]){await c.query("INSERT INTO dentists(laboratory_id,id,display_name,active)VALUES($1,$2,'S37-T6 Dentista SINTÉTICO',true)",[config.labId,id]);await c.query('INSERT INTO customer_dentists(laboratory_id,customer_id,dentist_id,active)VALUES($1,$2,$3,true)',[config.labId,cust,id]);}
 context=randomUUID();await c.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,capture_duty)VALUES($1,$2,$3,'lab_staff',$4,'reception')",[config.labId,context,USERS.admin,customer]);for(const permission of['orders.read','orders.create','orders.economy.read'])await c.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,$3)',[config.labId,context,permission]);
 route=(await c.query("SELECT r.id,r.line_id FROM production_routes r JOIN route_versions v ON(v.laboratory_id,v.route_id)=(r.laboratory_id,r.id)JOIN route_nodes n ON(n.laboratory_id,n.route_id,n.version)=(v.laboratory_id,v.route_id,v.version)JOIN stations s ON(s.laboratory_id,s.id)=(n.laboratory_id,n.station_id)WHERE r.laboratory_id=$1 AND r.active AND v.status='publicada'AND s.active ORDER BY r.id,n.ordinal LIMIT 1",[config.labId])).rows[0];assert.ok(route,'Ruta publicada SINTÉTICA requerida');
 list=(await c.query('SELECT coalesce(cp.price_list_id,(SELECT id FROM price_lists WHERE laboratory_id=$1 AND is_default AND active LIMIT 1))AS id FROM customer_profiles cp WHERE laboratory_id=$1 AND customer_id=$2',[config.labId,customer])).rows[0].id;assert.ok(list);
 const operation=randomUUID();await c.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash)VALUES($1,$2,$3,'guardarConfiguracion','repeticion-s37t6-base-SINTETICA')",[config.labId,USERS.admin,operation]);
 const status=(await c.query('SELECT status FROM customer_profiles WHERE laboratory_id=$1 AND customer_id=$2',[config.labId,customer])).rows[0].status;
 for(const[scope,patch]of[['comercial.precios',{redondeo:'ninguno',mostrar_iva_incluido:false}],['comercial.descuento_dentista',{activo:false,aplica_sobre_precio_especial:false,tope_pct:'100'}],['ordenes.duplicados',{valor:24,unidad:'horas'}],['finanzas.credito',{bloquear_con_vencido:false,dias_credito_default:30}],['clientes.estados',{[status]:{bloquea_aprobacion:false,descripcion:'Estado SINTÉTICO'}}]]){const current=(await c.query('SELECT v.payload FROM settings_current s JOIN settings_versions v ON(v.laboratory_id,v.scope,v.revision)=(s.laboratory_id,s.scope,s.revision)WHERE s.laboratory_id=$1 AND s.scope=$2',[config.labId,scope])).rows[0]?.payload??{},revision=(await c.query('SELECT(coalesce(max(revision),0)+1)::text AS revision FROM settings_versions WHERE laboratory_id=$1 AND scope=$2',[config.labId,scope])).rows[0].revision;await c.query('INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason)VALUES($1,$2,$3,$4,$5,$6,$7)',[config.labId,scope,revision,JSON.stringify({...current,...patch}),USERS.admin,operation,'Configuración de prueba SINTÉTICA']);await c.query('INSERT INTO settings_current(laboratory_id,scope,revision)VALUES($1,$2,$3)ON CONFLICT(laboratory_id,scope)DO UPDATE SET revision=excluded.revision',[config.labId,scope,revision]);}
 const rev=(await c.query('SELECT coalesce(max(config_revision),0)+1 AS rev FROM incorporation_config_versions WHERE laboratory_id=$1',[config.labId])).rows[0].rev;await c.query("INSERT INTO incorporation_config_versions(laboratory_id,config_revision,mode,reason)VALUES($1,$2,'por_trabajos','Modo SINTÉTICO para incorporación parcial')",[config.labId,rev]);await c.query('INSERT INTO incorporation_config(laboratory_id,config_revision)VALUES($1,$2)ON CONFLICT(laboratory_id)DO UPDATE SET config_revision=excluded.config_revision',[config.labId,rev]);
 for(const code of Object.values(REASONS))await c.query("INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,attributes)VALUES($1,$2,'motivos_repeticion',$3,$4,'{\"causa\":\"laboratorio\"}')ON CONFLICT(laboratory_id,catalog_key,code)DO NOTHING",[config.labId,randomUUID(),code,'Motivo SINTÉTICO '+code]);
 await c.query("INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,attributes)VALUES($1,$2,'motivos_cancelacion','s37t6-cancelacion','Cancelación SINTÉTICA S37-T6','{\"exige_orden_relacionada\":false}')ON CONFLICT(laboratory_id,catalog_key,code)DO NOTHING",[config.labId,randomUUID()]);
 await c.query("UPDATE operations SET status='confirmed',http_status=200,result='{}' WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3",[config.labId,USERS.admin,operation]);await c.query('COMMIT');
 }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
 await tratos();
});after(async()=>{
 await restaurarConfiguracion(owner,config.labId,USERS.admin,configuracionPrevia??[]);await app?.close();await owner.end();});
const post=(path,body,options={})=>http.post(admin,path,body,{...options,extraHeaders:{...options.extraHeaders,'x-order-context':context}});
async function dto(id){const r=await http.raw(admin,{url:`/api/v1/captura/ordenes/${id}`,headers:{'x-order-context':context}});assert.equal(r.status,200,JSON.stringify(r.body));return r.body;}
async function create({count=2,price='100.00',routing=true,urgents=[],deferQuote=false}={}){
 const c=await owner.connect();const items=[];try{await c.query('BEGIN');for(let i=0;i<count;i++){const item=randomUUID();await c.query("INSERT INTO catalog_items(laboratory_id,id,category)VALUES($1,$2,'fija')",[config.labId,item]);await c.query(`INSERT INTO catalog_item_versions(laboratory_id,item_id,version,display_name,unit,details_schema_version,synthetic,enabled,concept_class,search_key,charge_unit,material_mode,restoration_kind,business_days)VALUES($1,$2,1,'Concepto circuito SINTÉTICO','pieza','sin-detalles-v1',true,true,'principal','circuito-sintetico','pieza','no_aplica','definitiva',0)`,[config.labId,item]);await c.query("INSERT INTO catalog_item_version_roles(laboratory_id,item_id,version,role,admits_normal,admits_ausente,admits_implante)VALUES($1,$2,1,'unidad',true,false,false)",[config.labId,item]);await c.query("INSERT INTO price_list_items(laboratory_id,price_list_id,catalog_item_id,price_key,price,zero_declared,zero_reason)VALUES($1,$2,$3,'unico',$4,$5,$6)",[config.labId,list,item,price,price==='0.00',price==='0.00'?'Sin cargo SINTÉTICO declarado':null]);if(routing)await c.query('INSERT INTO catalog_item_routing(laboratory_id,catalog_item_id,line_id,route_id)VALUES($1,$2,$3,$4)',[config.labId,item,route.line_id,route.id]);items.push(item);}await c.query('COMMIT');}catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
 const body={contract_version:'2',context_id:context,customer_id:customer,header:{patient_reference:'Circuito SINTÉTICO '+randomUUID(),requesting_dentist_id:dentist,dentition:'adulta',received_at:null,requested_due_date:null,instructions:null},sent_items:[],tooth_states:[],works:items.map((item,i)=>({client_work_key:randomUUID(),catalog_item_id:item,catalog_item_version:'1',quantity:'1',description:'Trabajo SINTÉTICO '+i,instructions:null,urgent:urgents[i]??false,requested_due_date:null,lines:[{line_no:1,line_key:randomUUID(),catalog_item_id:item,catalog_item_version:'1',restoration_kind:'definitiva',arch:'superior',teeth:[{tooth:11+i,role:'unidad'}],connectors:[]}]}))};
 const made=await post('/api/v1/captura/ordenes',body);assert.equal(made.status,201,JSON.stringify(made.body));const id=made.body.order_id;const scan=await post(`/api/v1/captura/ordenes/${id}/escaneos`,{context_id:context,url:'https://example.com/escaneo-circuito-sintetico',replaces_link_id:null});assert.equal(scan.status,201,JSON.stringify(scan.body));
 if(deferQuote)return{id,items,capture:body,works:made.body.works,scan_link_id:scan.body.link_id};
 let state=await dto(id);const quote=await post(`/api/v1/captura/ordenes/${id}/cotizacion`,{context_id:context,expected_revision:state.admin_revision,kind:'guardada',reason:null});assert.equal(quote.status,201,JSON.stringify(quote.body));const cents=BigInt(price.replace('.',''))*BigInt(count);assert.equal(quote.body.total,`${cents/100n}.${String(cents%100n).padStart(2,'0')}`);
 state=await dto(id);const sent=await post(`/api/v1/captura/ordenes/${id}/enviar`,{context_id:context,expected_revision:state.revision,attachment_ids:[],scan_link_ids:[scan.body.link_id]});assert.equal(sent.status,200,JSON.stringify(sent.body));return{id,items,capture:body,quoteRevision:quote.body.quote_revision};
}
async function accept(f,dates=null){const state=await dto(f.id),date=(await owner.query("SELECT((clock_timestamp()AT TIME ZONE $1)::date+7)::text AS date",[config.laboratoryTimezone])).rows[0].date;const r=await post(`/api/v1/captura/ordenes/${f.id}/aceptacion`,{context_id:context,expected_revision:state.admin_revision,expected_order_revision:state.revision,quote_revision:f.quoteRevision,priority:'normal',site_id:null,observations:null,commitments:state.works.map((w,i)=>({work_id:w.work_id,committed_due_date:dates?.[i]??date,requested_due_date_response:null,reason_code:'otro',reason:'Fecha manual SINTÉTICA sin recepción'}))});assert.equal(r.status,200,JSON.stringify(r.body));return dto(f.id);}
async function incorporation(f,workIds=null){const state=await dto(f.id);return{path:`/api/v1/captura/ordenes/${f.id}/incorporacion`,body:{context_id:context,expected_revision:state.admin_revision,expected_order_revision:state.revision,quote_revision:f.quoteRevision,work_ids:workIds}};}
async function deliverActual(f){
 const technician=await sesion('tecnico'),quality=await sesion('calidad');let unit;
 for(let i=0;i<25;i++){
  unit=(await owner.query(`SELECT pu.id,pu.revision::text,s.kind AS station_kind FROM production_units pu LEFT JOIN stations s ON(s.laboratory_id,s.id)=(pu.laboratory_id,pu.station_id)WHERE pu.laboratory_id=$1 AND pu.order_id=$2`,[config.labId,f.id])).rows[0];assert.ok(unit);
  if(unit.station_kind==='calidad')break;
  const r=await http.post(technician,`/api/v1/produccion/unidades/${unit.id}/avance`,{expected_revision:unit.revision});assert.equal(r.status,200,JSON.stringify(r.body));
 }
 assert.equal(unit.station_kind,'calidad','Ruta publicada debe alcanzar calidad, sin cambiar status porSQL');
 const checklists=await http.get(quality,'/api/v1/calidad/checklists');assert.equal(checklists.status,200);const checklist=checklists.body.items[0];assert.ok(checklist);
 const results=checklist.items.map(i=>({item_id:i.id,...(i.type==='check'?{checked:true}:{value:'ok'})}));
 const inspected=await http.post(quality,`/api/v1/calidad/unidades/${unit.id}/inspeccion`,{expected_revision:unit.revision,checklist_id:checklist.id,checklist_version:checklist.current_version,results,outcome:'aprobada',materials_justification:'Sin materiales pendientes en concepto SINTÉTICO sin material'});assert.equal(inspected.status,200,JSON.stringify(inspected.body));assert.equal(inspected.body.status,'lista');
 const delivered=await http.post(admin,`/api/v1/tablero/ordenes/${f.id}/entrega`,{received_by:'Recepción SINTÉTICA S22'});assert.equal(delivered.status,200,JSON.stringify(delivered.body));
 assert.equal((await owner.query('SELECT status FROM production_units WHERE laboratory_id=$1 AND id=$2',[config.labId,unit.id])).rows[0].status,'entregada');
}

// ---- Apoyos de S37-T6 ----
async function entregada(price='1100.00'){
 const f=await create({count:1,price});await accept(f);const request=await incorporation(f),inc=await post(request.path,request.body);assert.equal(inc.status,200,JSON.stringify(inc.body));await deliverActual(f);
 f.source=await dto(f.id);f.folio=(await owner.query('SELECT folio FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',[config.labId,f.id])).rows[0].folio;assert.ok(f.folio);return f;
}
function cuerpoRepeticion(f,{reason,header={},dentistId=dentist,ctx=context,customerId=customer,reasonText=null,nonconformityId=null}={}){
 const clientWork=randomUUID();
 const capture={...f.capture,context_id:ctx,customer_id:customerId,header:{...f.capture.header,requesting_dentist_id:dentistId,...header},works:f.capture.works.map(w=>({...w,client_work_key:clientWork,lines:w.lines.map(l=>({...l,line_key:randomUUID()}))}))};
 const original=f.source.works[0].work_id;
 return{capture,original_order_revision:f.source.revision,reason_code:reason,reason_text:reasonText,nonconformity_id:nonconformityId,work_mappings:[{original_work_id:original,client_work_key:clientWork}]};
}
const repetir=(f,{ctx=context,session=admin,...options}={})=>http.post(session,`/api/v1/captura/ordenes/${f.id}/repeticiones`,cuerpoRepeticion(f,{ctx,...options}),{extraHeaders:{'x-order-context':ctx}});
const contar=async(sql,params=[])=>(await owner.query(sql,[config.labId,...params])).rows[0].n;
const totalOrdenes=()=>contar('SELECT count(*)::int n FROM orders WHERE laboratory_id=$1');
async function cotizacion(id,ctx=context){const r=await http.raw(admin,{url:`/api/v1/captura/ordenes/${id}/cotizacion`,headers:{'x-order-context':ctx}});assert.equal(r.status,200,JSON.stringify(r.body));return r.body.current;}
async function contexto(kind,customerId,grants=['orders.read','orders.create']){const id=randomUUID();await owner.query('INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id)VALUES($1,$2,$3,$4,$5)',[config.labId,id,USERS.admin,kind,customerId]);for(const permission of grants)await owner.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,$3)',[config.labId,id,permission]);return id;}
const fechaMas=async dias=>(await owner.query("SELECT((clock_timestamp()AT TIME ZONE $1)::date+$2::int)::text AS d",[config.laboratoryTimezone,dias])).rows[0].d;

const resumen=async()=>{const q=await sesion('calidad');const r=await http.post(q,'/api/v1/calidad/retrabajos/consultas',{});assert.equal(r.status,201,JSON.stringify(r.body));
 const p=await http.get(q,`/api/v1/calidad/retrabajos?consulta_id=${r.body.consulta_id}&limit=1`);assert.equal(p.status,200,JSON.stringify(p.body));return p.body;};

test('CA-205: una repetición y un retrabajo cuentan cada uno en su contador y la repetición no suma a retrabajos',async()=>{
 const antes=await resumen();
 assert.ok(antes.retrabajos&&antes.repeticiones,'el resumen trae ambos contadores');
 const f=await entregada(),r=await repetir(f,{reason:REASONS.descuento});assert.equal(r.status,201,JSON.stringify(r.body));
 const trasRepeticion=await resumen();
 assert.equal(trasRepeticion.repeticiones.total,antes.repeticiones.total+1);
 const sinHoras=({horas,...resto})=>resto;
 assert.deepEqual(sinHoras(trasRepeticion.retrabajos),sinHoras(antes.retrabajos),'la repetición no crea ni suma retrabajo');
 const motivo=trasRepeticion.repeticiones.porMotivo.find(m=>m.reason_code===REASONS.descuento);
 const previo=antes.repeticiones.porMotivo.find(m=>m.reason_code===REASONS.descuento);
 assert.equal(motivo.total,(previo?.total??0)+1);
 assert.equal(motivo.reason_label,(await owner.query("SELECT reason_label FROM order_repetitions WHERE laboratory_id=$1 AND order_id=$2",[config.labId,r.body.order_id])).rows[0].reason_label,'rótulo tal como se guardó');
 assert.equal(trasRepeticion.repeticiones.total,trasRepeticion.repeticiones.porMotivo.reduce((a,m)=>a+m.total,0));
 // Decisión 43: por mes y por motivo; el trato de cobro (aquí «descuento») no pesa: cada repetición cuenta 1.
 const mes=(await owner.query("SELECT to_char(date_trunc('month',at AT TIME ZONE $2),'YYYY-MM') AS mes FROM order_repetitions WHERE laboratory_id=$1 AND order_id=$3",[config.labId,config.laboratoryTimezone,r.body.order_id])).rows[0].mes;
 const filaMes=trasRepeticion.repeticiones.porMes.find(m=>m.mes===mes),filaPrevia=antes.repeticiones.porMes.find(m=>m.mes===mes);
 assert.equal(filaMes.total,(filaPrevia?.total??0)+1);assert.equal(filaMes.total,filaMes.porMotivo.reduce((a,m)=>a+m.total,0));
 assert.equal(filaMes.porMotivo.find(m=>m.reason_code===REASONS.descuento).total,((filaPrevia?.porMotivo.find(m=>m.reason_code===REASONS.descuento))?.total??0)+1,'el descuento no pondera el conteo');
 assert.equal(trasRepeticion.repeticiones.total,trasRepeticion.repeticiones.porMes.reduce((a,m)=>a+m.total,0));
 const g=await create({count:1});await accept(g);const request=await incorporation(g),inc=await post(request.path,request.body);assert.equal(inc.status,200,JSON.stringify(inc.body));
 const technician=await sesion('tecnico'),quality=await sesion('calidad');
 const unit=async()=>(await owner.query("SELECT id,revision::text FROM production_units WHERE laboratory_id=$1 AND order_id=$2 AND status<>'entregada' ORDER BY id LIMIT 1",[config.labId,g.id])).rows[0];
 let u=await unit();const av=await http.post(technician,`/api/v1/produccion/unidades/${u.id}/avance`,{expected_revision:u.revision});assert.equal(av.status,200,JSON.stringify(av.body));
 u=await unit();const rw=await http.post(quality,'/api/v1/calidad/retrabajos',{unit_id:u.id,expected_revision:u.revision,origin:'inspeccion',reason:'Rehacer · SINTÉTICO S44-T3',to_node:1});assert.equal(rw.status,201,JSON.stringify(rw.body));
 const despues=await resumen();
 assert.equal(despues.retrabajos.total,trasRepeticion.retrabajos.total+1);
 assert.deepEqual(despues.repeticiones,trasRepeticion.repeticiones,'el retrabajo no crea ni suma repetición');
});
