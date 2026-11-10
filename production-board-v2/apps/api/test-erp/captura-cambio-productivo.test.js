import {capturarConfiguracion,restaurarConfiguracion,instalarCalendarioSintetico} from './captura-configuracion-fixture.js';
import test,{before,after}from'node:test';import assert from'node:assert/strict';import{randomUUID}from'node:crypto';import{owner,config,USERS,nuevaApp,cliente,sesion}from'./helpers.js';
let app,http,admin,context,customer,dentist,route,list;
let configuracionPrevia;
before(async()=>{
 configuracionPrevia=await capturarConfiguracion(owner,config.labId,['comercial.precios','comercial.descuento_dentista','clientes.estados','finanzas.credito','laboratorio.calendario']);await instalarCalendarioSintetico(owner,config.labId,USERS.admin);
 app=await nuevaApp({dispatcher:false});http=cliente(app);admin=await sesion('admin');const c=await owner.connect();try{await c.query('BEGIN');
 const source=(await c.query("SELECT customer_id,dentist_id FROM customer_dentists WHERE laboratory_id=$1 AND active ORDER BY customer_id,dentist_id LIMIT 1",[config.labId])).rows[0];assert.ok(source);customer=source.customer_id;dentist=source.dentist_id;context=randomUUID();await c.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,capture_duty)VALUES($1,$2,$3,'lab_staff',$4,'reception')",[config.labId,context,USERS.admin,customer]);for(const permission of['orders.read','orders.create','orders.economy.read'])await c.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,$3)',[config.labId,context,permission]);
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
async function accept(f){const state=await dto(f.id),date=(await owner.query("SELECT((clock_timestamp()AT TIME ZONE $1)::date+7)::text AS date",[config.laboratoryTimezone])).rows[0].date;const r=await post(`/api/v1/captura/ordenes/${f.id}/aceptacion`,{context_id:context,expected_revision:state.admin_revision,expected_order_revision:state.revision,quote_revision:f.quoteRevision,priority:'normal',site_id:null,observations:null,commitments:state.works.map(w=>({work_id:w.work_id,committed_due_date:date,requested_due_date_response:null,reason_code:'otro',reason:'Fecha manual SINTÉTICA sin recepción'}))});assert.equal(r.status,200,JSON.stringify(r.body));return dto(f.id);}
async function incorporation(f,workIds=null){const state=await dto(f.id);return{path:`/api/v1/captura/ordenes/${f.id}/incorporacion`,body:{context_id:context,expected_revision:state.admin_revision,expected_order_revision:state.revision,quote_revision:f.quoteRevision,work_ids:workIds}};}

async function frozenOrder(){const f=await create({count:1});await accept(f);const request=await incorporation(f),done=await post(request.path,request.body);assert.equal(done.status,200,JSON.stringify(done.body));return f;}
async function unitOf(f){return (await owner.query('SELECT id,revision::text,node_ordinal,station_id,route_id,route_version FROM production_units WHERE laboratory_id=$1 AND order_id=$2',[config.labId,f.id])).rows[0];}
// R-175/ORD-02: la estación recibe un aviso dirigido a quien lee Producción (sin regla propia, notify usa produccion.leer).
const avisosEstacion=async unit=>(await owner.query(`SELECT title,body,audience_permission FROM notifications
 WHERE laboratory_id=$1 AND kind='produccion.contenido_cambiado' AND entity='unidad' AND entity_id=$2`,[config.labId,unit.id])).rows;
const snapshot=async f=>(await owner.query(`SELECT a.amount::text,a.frozen_quote_revision::text,
 (SELECT count(*)::int FROM charges ch WHERE ch.laboratory_id=a.laboratory_id AND ch.order_id=a.order_id) AS charges,
 (SELECT count(*)::int FROM order_quotes q WHERE q.laboratory_id=a.laboratory_id AND q.order_id=a.order_id) AS quotes
 FROM order_admin a WHERE a.laboratory_id=$1 AND a.order_id=$2`,[config.labId,f.id])).rows[0];

test('ORD-02: cambio clínico aprobado entra en paso no iniciado, conserva precio y no crea visita',async()=>{
 const f=await frozenOrder(),before=await snapshot(f),d=await dto(f.id),unit=await unitOf(f),work=d.works[0];
 const preview=await http.raw(admin,{url:`/api/v1/captura/ordenes/${f.id}/cambio-productivo/impacto`,headers:{'x-order-context':context}});
 assert.equal(preview.status,200,JSON.stringify(preview.body));assert.equal(preview.body.works[0].effective_node,unit.node_ordinal);
 const withoutContext=await http.raw(admin,{url:`/api/v1/captura/ordenes/${f.id}/cambio-productivo/impacto`});
 assert.notEqual(withoutContext.status,200,'la vista previa exige contexto de orden');
 const payload={context_id:context,expected_order_revision:d.revision,expected_admin_revision:d.admin_revision,
  expected_work_revision:work.work_revision,expected_unit_revision:unit.revision,reason:'Cambio clínico SINTÉTICO autorizado',
  description:'Descripción actualizada SINTÉTICA',instructions:'Nueva instrucción SINTÉTICA'};
 const key=randomUUID(),changed=await post(`/api/v1/captura/ordenes/${f.id}/trabajos/${work.work_id}/cambio-productivo`,payload,{key});
 assert.equal(changed.status,200,JSON.stringify(changed.body));assert.equal(changed.body.work_revision,String(BigInt(work.work_revision)+1n));
 assert.equal(changed.body.unit_revision,String(BigInt(unit.revision)+1n));
 assert.equal((await unitOf(f)).revision,changed.body.unit_revision);
 assert.deepEqual(await snapshot(f),before);
 const internal=await http.raw(admin,{url:`/api/v1/produccion/unidades/${unit.id}/contenido`});
 assert.equal(internal.status,200,JSON.stringify(internal.body));assert.equal(internal.body.work.instructions,'Nueva instrucción SINTÉTICA');
 assert.equal(internal.body.effective_work_revision,changed.body.work_revision);
 const events=(await owner.query("SELECT type,to_station_id FROM production_unit_events WHERE laboratory_id=$1 AND unit_id=$2 AND type IN('contenido_cambiado','salida')",[config.labId,unit.id])).rows;
 assert.deepEqual(events,[{type:'contenido_cambiado',to_station_id:changed.body.station_id}]);
 const avisos=await avisosEstacion(unit);
 assert.equal(avisos.length,1,JSON.stringify(avisos));assert.equal(avisos[0].audience_permission,'produccion.leer');
 assert.match(avisos[0].body,/Cambio clínico SINTÉTICO autorizado/);
 assert.deepEqual((await post(`/api/v1/captura/ordenes/${f.id}/trabajos/${work.work_id}/cambio-productivo`,payload,{key})).body,changed.body);
 const stale=await post(`/api/v1/captura/ordenes/${f.id}/trabajos/${work.work_id}/cambio-productivo`,payload);
 assert.equal(stale.status,409,JSON.stringify(stale.body));assert.equal(stale.body.code,'REVISION_CAMBIO');
 const staleAdvance=await http.post(admin,`/api/v1/produccion/unidades/${unit.id}/inicio`,{expected_revision:unit.revision});
 assert.equal(staleAdvance.status,409,JSON.stringify(staleAdvance.body));
});

test('ORD-02: paso iniciado real conserva contenido hasta entrar al siguiente paso',async()=>{
 const f=await frozenOrder(),unit=await unitOf(f),d=await dto(f.id),work=d.works[0];
 const start=await http.post(admin,`/api/v1/produccion/unidades/${unit.id}/inicio`,{expected_revision:unit.revision});
 assert.equal(start.status,200,JSON.stringify(start.body));
 const started=await unitOf(f);
 const impact=await http.raw(admin,{url:`/api/v1/captura/ordenes/${f.id}/cambio-productivo/impacto`,headers:{'x-order-context':context}});
 assert.equal(impact.status,200,JSON.stringify(impact.body));
 assert.equal(impact.body.works[0].effective_node,unit.node_ordinal+1);
 const changed=await post(`/api/v1/captura/ordenes/${f.id}/trabajos/${work.work_id}/cambio-productivo`,{
  context_id:context,expected_order_revision:d.revision,expected_admin_revision:d.admin_revision,
  expected_work_revision:work.work_revision,expected_unit_revision:started.revision,
  reason:'Corrección para siguiente paso SINTÉTICA',instructions:'Instrucción futura SINTÉTICA'});
 assert.equal(changed.status,200,JSON.stringify(changed.body));
 const current=await http.raw(admin,{url:`/api/v1/produccion/unidades/${unit.id}/contenido`});
 assert.equal(current.status,200,JSON.stringify(current.body));
 assert.equal(current.body.effective_work_revision,work.work_revision);
 assert.equal(current.body.pending_change,true);
 const advance=await http.post(admin,`/api/v1/produccion/unidades/${unit.id}/avance`,{expected_revision:changed.body.unit_revision,technician_staff_id:null});
 assert.equal(advance.status,200,JSON.stringify(advance.body));
 const next=await http.raw(admin,{url:`/api/v1/produccion/unidades/${unit.id}/contenido`});
 assert.equal(next.status,200,JSON.stringify(next.body));
 assert.equal(next.body.effective_work_revision,changed.body.work_revision);
 assert.equal(next.body.work.instructions,'Instrucción futura SINTÉTICA');
});

test('ORD-02: último paso iniciado rechaza sin revisar versión ni cargo',async()=>{
 const f=await frozenOrder(),d=await dto(f.id),work=d.works[0],unit=await unitOf(f),before=await snapshot(f);
 const last=(await owner.query('SELECT ordinal,station_id FROM route_nodes WHERE laboratory_id=$1 AND route_id=$2 AND version=$3 ORDER BY ordinal DESC LIMIT 1',
  [config.labId,unit.route_id,unit.route_version])).rows[0];
 await owner.query('UPDATE production_units SET node_ordinal=$3,station_id=$4,started_at=clock_timestamp(),revision=revision+1 WHERE laboratory_id=$1 AND id=$2',
  [config.labId,unit.id,last.ordinal,last.station_id]);
 const revision=(await unitOf(f)).revision;
 const result=await post(`/api/v1/captura/ordenes/${f.id}/trabajos/${work.work_id}/cambio-productivo`,{
  context_id:context,expected_order_revision:d.revision,expected_admin_revision:d.admin_revision,
  expected_work_revision:work.work_revision,expected_unit_revision:revision,reason:'Cambio tardío SINTÉTICO',instructions:'Demasiado tarde'});
 assert.equal(result.status,409,JSON.stringify(result.body));assert.equal(result.body.code,'CAMBIO_PRODUCTIVO_PENDIENTE');
 assert.equal((await dto(f.id)).works[0].work_revision,work.work_revision);assert.deepEqual(await snapshot(f),before);
});

test('ORD-02: instrucciones comunes se versionan con cobertura de la UP',async()=>{
 const f=await frozenOrder(),d=await dto(f.id),unit=await unitOf(f),before=await snapshot(f);
 const changed=await post(`/api/v1/captura/ordenes/${f.id}/cabecera-productiva`,{
  context_id:context,expected_order_revision:d.revision,expected_admin_revision:d.admin_revision,
  instructions:'Instrucciones comunes nuevas SINTÉTICAS',reason:'Revisión del laboratorio SINTÉTICA'});
 assert.equal(changed.status,200,JSON.stringify(changed.body));assert.equal(changed.body.units.length,1);
 assert.equal(changed.body.units[0].unit_revision,String(BigInt(unit.revision)+1n));
 assert.equal((await unitOf(f)).revision,changed.body.units[0].unit_revision);
 const internal=await http.raw(admin,{url:`/api/v1/produccion/unidades/${unit.id}/contenido`});
 assert.equal(internal.status,200,JSON.stringify(internal.body));assert.equal(internal.body.order_instructions,'Instrucciones comunes nuevas SINTÉTICAS');
 assert.deepEqual(await snapshot(f),before);
 assert.equal((await owner.query('SELECT count(*)::int n FROM production_header_change_units WHERE laboratory_id=$1 AND unit_id=$2',[config.labId,unit.id])).rows[0].n,1);
 const avisos=await avisosEstacion(unit);
 assert.equal(avisos.length,1,JSON.stringify(avisos));assert.equal(avisos[0].audience_permission,'produccion.leer');
 assert.match(avisos[0].body,/Revisión del laboratorio SINTÉTICA/);
});

test('ORD-02: cabecera común futura queda pendiente y visible en historia de estación',async()=>{
 const f=await frozenOrder(),unit=await unitOf(f),d=await dto(f.id);
 const started=await http.post(admin,`/api/v1/produccion/unidades/${unit.id}/inicio`,{expected_revision:unit.revision});
 assert.equal(started.status,200,JSON.stringify(started.body));
 const changed=await post(`/api/v1/captura/ordenes/${f.id}/cabecera-productiva`,{
  context_id:context,expected_order_revision:d.revision,expected_admin_revision:d.admin_revision,
  instructions:'Instrucción general futura SINTÉTICA',reason:'Revisión común futura SINTÉTICA'});
 assert.equal(changed.status,200,JSON.stringify(changed.body));
 const current=await http.raw(admin,{url:`/api/v1/produccion/unidades/${unit.id}/contenido`});
 assert.equal(current.status,200,JSON.stringify(current.body));
 assert.equal(current.body.order_instructions,d.header.instructions);
 assert.equal(current.body.pending_header_change,true);
 assert.equal(current.body.pending_change,true);
 assert.equal(current.body.header_changes[0].reason,'Revisión común futura SINTÉTICA');
 assert.equal(current.body.header_changes[0].effective_node,unit.node_ordinal+1);
 const advance=await http.post(admin,`/api/v1/produccion/unidades/${unit.id}/avance`,{
  expected_revision:changed.body.units[0].unit_revision,technician_staff_id:null});
 assert.equal(advance.status,200,JSON.stringify(advance.body));
 const next=await http.raw(admin,{url:`/api/v1/produccion/unidades/${unit.id}/contenido`});
 assert.equal(next.status,200,JSON.stringify(next.body));
 assert.equal(next.body.pending_header_change,false);
 assert.equal(next.body.order_instructions,'Instrucción general futura SINTÉTICA');
});

test('ORD-02: cambiar una línea cotizable rechaza PRECIO_CONGELADO sin versión nueva',async()=>{
 const f=await frozenOrder(),d=await dto(f.id),unit=await unitOf(f),work=d.works[0],before=await snapshot(f);
 const lines=structuredClone(work.lines);lines[0].line_key=randomUUID();
 const result=await post(`/api/v1/captura/ordenes/${f.id}/trabajos/${work.work_id}/cambio-productivo`,{
  context_id:context,expected_order_revision:d.revision,expected_admin_revision:d.admin_revision,
  expected_work_revision:work.work_revision,expected_unit_revision:unit.revision,
  reason:'Intento de cambiar precio SINTÉTICO',lines});
 assert.equal(result.status,409,JSON.stringify(result.body));assert.equal(result.body.code,'PRECIO_CONGELADO');
 assert.equal((await dto(f.id)).works[0].work_revision,work.work_revision);assert.deepEqual(await snapshot(f),before);
});

test('ORD-02: dato clínico del diente cambia por versión sin mover la cotización',async()=>{
 const f=await frozenOrder(),d=await dto(f.id),unit=await unitOf(f),work=d.works[0],before=await snapshot(f);
 const lines=structuredClone(work.lines);lines[0].teeth[0].tooth_mark='otro';lines[0].teeth[0].mark_text='Marca SINTÉTICA';
 const changed=await post(`/api/v1/captura/ordenes/${f.id}/trabajos/${work.work_id}/cambio-productivo`,{
  context_id:context,expected_order_revision:d.revision,expected_admin_revision:d.admin_revision,
  expected_work_revision:work.work_revision,expected_unit_revision:unit.revision,
  reason:'Marca clínica SINTÉTICA',lines});
 assert.equal(changed.status,200,JSON.stringify(changed.body));
 const internal=await http.raw(admin,{url:`/api/v1/produccion/unidades/${unit.id}/contenido`});
 assert.equal(internal.status,200,JSON.stringify(internal.body));
 assert.equal(internal.body.work.lines[0].teeth[0].mark_text,'Marca SINTÉTICA');assert.deepEqual(await snapshot(f),before);
});
