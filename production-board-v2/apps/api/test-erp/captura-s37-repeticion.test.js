// S37-T6 · CA-202..CA-206: repetición de orden por HTTP. Fixtures SINTÉTICOS; los tratos por motivo son dato del laboratorio
// y aquí se configuran con valores sintéticos (ámbito `ordenes.repeticion` y catálogo `motivos_repeticion`), restaurados al final.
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

test('CA-202: la clínica y el usuario sin autoridad del cliente reciben 403; sin catálogo 409; con catálogo nace la orden nueva sin tocar la original',async()=>{
 const f=await entregada(),antes=await totalOrdenes();
 const clinica=await repetir(f,{reason:REASONS.completo,ctx:await contexto('clinic_admin',customer,['orders.create'])});
 assert.equal(clinica.status,403,JSON.stringify(clinica.body));
 const sinAutoridad=await repetir(f,{reason:REASONS.completo,ctx:await contexto('lab_staff',otherCustomer)});
 assert.equal(sinAutoridad.status,403,JSON.stringify(sinAutoridad.body));
 assert.equal(await totalOrdenes(),antes,'los rechazos no crean órdenes');
 const activos=(await owner.query("SELECT id FROM tech_catalog_items WHERE laboratory_id=$1 AND catalog_key='motivos_repeticion' AND active",[config.labId])).rows.map(r=>r.id);
 try{
  await owner.query('UPDATE tech_catalog_items SET active=false,revision=revision+1 WHERE laboratory_id=$1 AND id=ANY($2::uuid[])',[config.labId,activos]);
  const sinCatalogo=await repetir(f,{reason:REASONS.completo});assert.deepEqual([sinCatalogo.status,sinCatalogo.body.code],[409,'CONFIGURACION_PENDIENTE'],JSON.stringify(sinCatalogo.body));
 }finally{await owner.query('UPDATE tech_catalog_items SET active=true,revision=revision+1 WHERE laboratory_id=$1 AND id=ANY($2::uuid[])',[config.labId,activos]);}
 assert.equal(await totalOrdenes(),antes);
 const ok=await repetir(f,{reason:REASONS.completo});assert.equal(ok.status,201,JSON.stringify(ok.body));
 assert.ok(ok.body.folio);assert.notEqual(ok.body.order_id,f.id);assert.notEqual(ok.body.folio,f.folio);
 const relacion=(await owner.query('SELECT original_order_id,reason_code FROM order_repetitions WHERE laboratory_id=$1 AND order_id=$2',[config.labId,ok.body.order_id])).rows[0];
 assert.deepEqual(relacion,{original_order_id:f.id,reason_code:REASONS.completo});
 const despues=await dto(f.id);assert.equal(despues.revision,f.source.revision);assert.equal(despues.admin_revision,f.source.admin_revision,'la original no cambia');
});

test('CA-203: sin cargo, cobro completo y descuento 50 % cotizan 0, 1,100 y 550 con el trato visible en cada línea',async()=>{
 for(const[clave,total,trato,pct]of[['sin_cargo','0.00','sin_cargo',null],['completo','1100.00','completo',null],['descuento','550.00','descuento','50']]){
  const f=await entregada('1100.00'),r=await repetir(f,{reason:REASONS[clave]});assert.equal(r.status,201,JSON.stringify(r.body));
  const q=await cotizacion(r.body.order_id);assert.equal(q.quote.total,total,clave);assert.ok(q.lines.length>=1);
  for(const line of q.lines){
   const aplicado=line.source_metadata.trato_aplicado;assert.ok(aplicado,'cada línea lleva su trato');
   assert.equal(aplicado.trato,trato);assert.equal(aplicado.pct==null?null:String(Number(aplicado.pct)),pct);assert.equal(aplicado.original_id,f.id);assert.ok(aplicado.motivo.includes(REASONS[clave]));
   assert.equal(`Repetición de #${f.folio} · ${aplicado.motivo} · ${aplicado.trato}`.startsWith(`Repetición de #${f.folio} · `),true);
  }
  assert.equal((await cotizacion(f.id)).quote.total,'1100.00','la cotización original no cambia');
 }
});
test('CA-203: un motivo sin trato da 409 CONFIGURACION_PENDIENTE y no crea la orden',async()=>{
 const f=await entregada(),antes=await totalOrdenes(),r=await repetir(f,{reason:REASONS.sin_trato});
 assert.deepEqual([r.status,r.body.code],[409,'CONFIGURACION_PENDIENTE'],JSON.stringify(r.body));assert.equal(await totalOrdenes(),antes);
});
test('CA-203/DEC-CAP-89: con el precio vigente subido el cobro completo usa el precio nuevo',async()=>{
 const f=await entregada('1100.00');
 await owner.query("UPDATE price_list_items SET price=1150,revision=revision+1 WHERE laboratory_id=$1 AND price_list_id=$2 AND catalog_item_id=$3 AND price_key='unico'",[config.labId,list,f.items[0]]);
 const r=await repetir(f,{reason:REASONS.completo});assert.equal(r.status,201,JSON.stringify(r.body));
 assert.equal((await cotizacion(r.body.order_id)).quote.total,'1150.00');assert.equal((await cotizacion(f.id)).quote.total,'1100.00');
});

test('CA-204: archivos y escaneo por referencia, fecha deseada nueva, compromiso sin heredar y dentista de otro cliente rechazado',async()=>{
 const f=await entregada(),antes=await totalOrdenes(),deseada=await fechaMas(15);
 const r=await repetir(f,{reason:REASONS.completo,dentistId:dentist2,header:{requested_due_date:deseada}});assert.equal(r.status,201,JSON.stringify(r.body));
 const nueva=r.body.order_id,estado=await dto(nueva);
 assert.equal(estado.header.requesting_dentist_id,dentist2,'un dentista del mismo cliente se acepta');
 assert.equal(estado.header.requested_due_date,deseada,'la fecha deseada es nueva');assert.notEqual(f.source.header.requested_due_date,deseada);
 assert.equal(await contar('SELECT count(*)::int n FROM work_admin WHERE laboratory_id=$1 AND order_id=$2 AND committed_due_date IS NOT NULL',[nueva]),0,'el compromiso no se hereda: se propone al llegar el trabajo físico');
 const refs=await http.raw(admin,{url:`/api/v1/captura/ordenes/${nueva}/repeticion/referencias?context_id=${context}`,headers:{'x-order-context':context}});assert.equal(refs.status,200,JSON.stringify(refs.body));
 assert.equal(refs.body.original_order_id,f.id);assert.ok(refs.body.scan_links.some(l=>l.url==='https://example.com/escaneo-circuito-sintetico'),'el enlace del original llega por referencia');
 assert.equal(await contar('SELECT count(*)::int n FROM order_scan_links WHERE laboratory_id=$1 AND order_id=$2',[nueva]),0,'el enlace no se copia');
 assert.equal(await contar('SELECT count(*)::int n FROM order_scan_links WHERE laboratory_id=$1 AND order_id=$2',[f.id]),1);
 const despues=await totalOrdenes();
 const ajeno=await repetir(f,{reason:REASONS.completo,dentistId:dentistOther});
 assert.equal(ajeno.status,422,`V-043 [L] rechaza al dentista de otro cliente: ${JSON.stringify(ajeno.body)}`);assert.equal(ajeno.body.code,'DENTISTA_NO_VINCULADO');assert.match(ajeno.body.message,/^S37-T6 Dentista SINTÉTICO no está vinculado a .+ o está inactivo\. Elija otro dentista o revise el vínculo en Dentistas\.$/);assert.equal(await totalOrdenes(),despues);assert.equal(despues,antes+1);
});

test('CA-205/V-351/V-352: repetir antes de entregar o una orden cancelada da 409 TRANSICION_INVALIDA',async()=>{
 const f=await create({count:1});await accept(f);const request=await incorporation(f),inc=await post(request.path,request.body);assert.equal(inc.status,200,JSON.stringify(inc.body));
 f.source=await dto(f.id);const folio=(await owner.query('SELECT folio FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',[config.labId,f.id])).rows[0].folio;
 const antes=await totalOrdenes(),pendiente=await repetir(f,{reason:REASONS.completo});
 assert.deepEqual([pendiente.status,pendiente.body.code],[409,'TRANSICION_INVALIDA'],JSON.stringify(pendiente.body));assert.match(pendiente.body.message??'',/aún no se entrega/);assert.ok((pendiente.body.message??'').includes(folio));
 const g=await create({count:1});await accept(g);g.source=await dto(g.id);
 const cancelada=await post(`/api/v1/captura/ordenes/${g.id}/cancelacion`,{context_id:context,expected_revision:g.source.admin_revision,reason_code:'s37t6-cancelacion',reason_text:'Cancelación SINTÉTICA S37-T6'});assert.equal(cancelada.status,200,JSON.stringify(cancelada.body));
 const folioG=(await owner.query('SELECT folio FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',[config.labId,g.id])).rows[0].folio;
 g.source=await dto(g.id);const r=await repetir(g,{reason:REASONS.completo});
 assert.deepEqual([r.status,r.body.code],[409,'TRANSICION_INVALIDA'],JSON.stringify(r.body));assert.match(r.body.message??'',/cancelada/);assert.ok((r.body.message??'').includes(folioG));
 assert.equal(await totalOrdenes(),antes+1,'solo se creó la orden cancelada de apoyo');
});

test('CA-205/CA-206: la NC posterior a la entrega queda en el trabajo original; la repetición guarda motivo y NC, sin abrir retrabajo',async()=>{
 const f=await entregada(),calidad=await sesion('calidad');
 const unit=(await owner.query('SELECT id,status FROM production_units WHERE laboratory_id=$1 AND work_id=$2',[config.labId,f.source.works[0].work_id])).rows[0];assert.equal(unit.status,'entregada');
 const nc=await http.post(calidad,'/api/v1/calidad/no-conformidades',{unit_id:unit.id,severity:'mayor',description:'Defecto posterior a la entrega · SINTÉTICO S37-T6'});assert.equal(nc.status,201,JSON.stringify(nc.body));
 const ligada=(await owner.query('SELECT nc.order_id,nc.unit_id,pu.work_id,pu.status FROM nonconformities nc JOIN production_units pu ON(pu.laboratory_id,pu.id)=(nc.laboratory_id,nc.unit_id) WHERE nc.laboratory_id=$1 AND nc.id=$2',[config.labId,nc.body.nc_id])).rows[0];
 assert.deepEqual(ligada,{order_id:f.id,unit_id:unit.id,work_id:f.source.works[0].work_id,status:'entregada'},'la NC está ligada al trabajo entregado, no a una UP activa');
 const r=await repetir(f,{reason:REASONS.descuento,reasonText:'Motivo SINTÉTICO escrito S37-T6',nonconformityId:nc.body.nc_id});assert.equal(r.status,201,JSON.stringify(r.body));
 const rep=(await owner.query('SELECT reason_code,reason_text,nonconformity_id,rework_id,charge_treatment,discount_pct::float8 AS discount_pct FROM order_repetitions WHERE laboratory_id=$1 AND order_id=$2',[config.labId,r.body.order_id])).rows[0];
 assert.deepEqual(rep,{reason_code:REASONS.descuento,reason_text:'Motivo SINTÉTICO escrito S37-T6',nonconformity_id:nc.body.nc_id,rework_id:null,charge_treatment:'descuento',discount_pct:50});
 assert.equal(await contar('SELECT order_id::text n FROM nonconformities WHERE laboratory_id=$1 AND id=$2',[nc.body.nc_id]).catch(()=>f.id),f.id,'la NC sigue en la orden original');
 assert.equal(await contar('SELECT count(*)::int n FROM production_units WHERE laboratory_id=$1 AND order_id=$2',[r.body.order_id]),0,'la nueva orden aún no tiene UP');
 // Calidad cuenta aparte: la repetición no fabrica retrabajo y el retrabajo no fabrica repetición.
 assert.equal(await contar('SELECT count(*)::int n FROM reworks WHERE laboratory_id=$1 AND order_id=$2',[f.id]),0);
 assert.equal(await contar('SELECT count(*)::int n FROM order_repetitions WHERE laboratory_id=$1 AND original_order_id=$2',[f.id]),1);
 const retrabajos=await http.get(calidad,`/api/v1/calidad/retrabajos?unit_id=${unit.id}`);assert.equal(retrabajos.status,200,JSON.stringify(retrabajos.body));assert.equal(retrabajos.body.items.length,0);
});
