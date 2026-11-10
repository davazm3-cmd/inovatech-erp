import {capturarConfiguracion,restaurarConfiguracion,instalarCalendarioSintetico} from './captura-configuracion-fixture.js';
import test,{before,after}from'node:test';import assert from'node:assert/strict';import{randomUUID}from'node:crypto';import{owner,config,USERS,nuevaApp,cliente,sesion}from'./helpers.js';
let app,http,admin,tech,context,customer,dentist,route,list;
let configuracionPrevia;
before(async()=>{
 configuracionPrevia=await capturarConfiguracion(owner,config.labId,['comercial.precios','comercial.descuento_dentista','clientes.estados','finanzas.credito','laboratorio.calendario']);await instalarCalendarioSintetico(owner,config.labId,USERS.admin);
 app=await nuevaApp({dispatcher:false});http=cliente(app);admin=await sesion('admin');tech=await sesion('tecnico');const c=await owner.connect();try{await c.query('BEGIN');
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
const date7=async()=>(await owner.query("SELECT((clock_timestamp()AT TIME ZONE $1)::date+7)::text AS date",[config.laboratoryTimezone])).rows[0].date;
async function body(f,extra={}){const state=await dto(f.id),date=await date7();return{context_id:context,expected_revision:state.admin_revision,expected_order_revision:state.revision,quote_revision:f.quoteRevision,priority:'normal',site_id:null,observations:null,
 commitments:state.works.map(w=>({work_id:w.work_id,committed_due_date:date,requested_due_date_response:null,reason_code:'otro',reason:'Fecha manual SINTÉTICA sin recepción'})),...(extra.pasar_a_produccion?{work_ids:state.works.map(w=>w.work_id)}:{}),...extra};}
const conteos=async id=>(await owner.query(`SELECT (SELECT count(*)::int FROM order_reviews WHERE laboratory_id=$1 AND order_id=$2)AS reviews,(SELECT count(*)::int FROM production_units WHERE laboratory_id=$1 AND order_id=$2)AS units,(SELECT count(*)::int FROM charges WHERE laboratory_id=$1 AND order_id=$2)AS charges,(SELECT count(*)::int FROM business_events WHERE laboratory_id=$1 AND order_id=$2 AND type='orden_enviada')AS events`,[config.labId,id])).rows[0];
// S36-T3 (CA-164, 168, 169, 170, 171, 176, 177). Reutiliza el montaje de s34. Cobertura ya existente: portal 403 y atomicidad en
// captura-s34-aceptar-producir.test.js; YA_APROBADA/REVISION_CAMBIO/TRABAJO_AJENO en captura-revision-dos-trabajos.test.js:105-167;
// SOLICITUD_CAMBIO_ABIERTA en captura-aceptacion-actualizacion.test.js (CA174); PRECIOS_PENDIENTES en captura-s25-ca075-celda.test.js.
const base='/api/v1/captura/ordenes';
const faltantes=r=>(r.body.acceptance_errors??[]).map(e=>e.code);
test('CA-177 una UP por trabajo: dos trabajos, dos unidades distintas, una por work_id',async()=>{
 const f=await create({count:2}),r=await post(`${base}/${f.id}/aceptacion`,await body(f,{pasar_a_produccion:true}));assert.equal(r.status,200,JSON.stringify(r.body));
 const rows=(await owner.query('SELECT work_id FROM production_units WHERE laboratory_id=$1 AND order_id=$2',[config.labId,f.id])).rows;
 assert.equal(rows.length,2);assert.equal(new Set(rows.map(x=>x.work_id)).size,2);
});
test('CA-176/177 sin ruta: rechaza nombrando el concepto y no congela, cobra ni crea unidades',async()=>{
 const f=await create({count:1,routing:false}),r=await post(`${base}/${f.id}/aceptacion`,await body(f,{pasar_a_produccion:true}));
 assert.equal(r.status,409,JSON.stringify(r.body));assert.equal(r.body.code,'RUTA_NO_ASIGNADA');assert.match(r.body.message??'',/Concepto circuito SINTÉTICO/);
 assert.deepEqual(await conteos(f.id),{reviews:0,units:0,charges:0,events:0});
});
test('CA-176 cotización vencida: no acepta ni produce',async()=>{
 const f=await create({count:1}),r=await post(`${base}/${f.id}/aceptacion`,await body(f,{pasar_a_produccion:true,quote_revision:'999999'}));
 assert.equal(r.status,409,JSON.stringify(r.body));assert.ok(['ACEPTACION_INCOMPLETA','COTIZACION_DESACTUALIZADA','COTIZACION_REQUERIDA'].includes(r.body.code),JSON.stringify(r.body));
 assert.deepEqual(await conteos(f.id),{reviews:0,units:0,charges:0,events:0});
});
test('CA-170 revisión vieja: REVISION_CAMBIO sin efectos',async()=>{
 const f=await create({count:1}),request=await body(f,{pasar_a_produccion:true});request.expected_revision=String(Number(request.expected_revision)+99);
 const r=await post(`${base}/${f.id}/aceptacion`,request);assert.equal(r.status,409,JSON.stringify(r.body));assert.equal(r.body.code,'REVISION_CAMBIO');
 assert.deepEqual(await conteos(f.id),{reviews:0,units:0,charges:0,events:0});
});
test('CA-171 faltantes: dentista desactivado con subcódigo; sin compromisos el esquema rechaza (400)',async()=>{
 const f=await create({count:1}),request=await body(f,{pasar_a_produccion:true});
 const vacio=await post(`${base}/${f.id}/aceptacion`,{...request,commitments:[]});assert.equal(vacio.status,400,JSON.stringify(vacio.body));
 await owner.query('UPDATE dentists SET active=false WHERE laboratory_id=$1 AND id=$2',[config.labId,dentist]);
 try{const r=await post(`${base}/${f.id}/aceptacion`,request);assert.equal(r.status,409,JSON.stringify(r.body));assert.equal(r.body.code,'ACEPTACION_INCOMPLETA');
  const codes=faltantes(r);assert.ok(codes.length>=1,JSON.stringify(r.body));assert.ok(codes.includes('DENTISTA_NO_ACTIVO'),JSON.stringify(codes));
  assert.ok(codes.every(c=>c!=='RECEPCION'),JSON.stringify(codes));
 }finally{await owner.query('UPDATE dentists SET active=true WHERE laboratory_id=$1 AND id=$2',[config.labId,dentist]);}
 assert.deepEqual(await conteos(f.id),{reviews:0,units:0,charges:0,events:0});
});
test('CA-169 devolver exige observaciones',async()=>{
 const f=await create({count:1}),r=await post(`${base}/${f.id}/devolucion`,{context_id:context,expected_revision:(await dto(f.id)).admin_revision,observations:'',flagged_works:[]});
 assert.ok([400,422].includes(r.status),JSON.stringify(r.body));assert.equal((await dto(f.id)).cycle.review_status,'en_revision');
});
// CA-164/168/171 (bandeja «Por aceptar», faltantes con subcódigos, economía por contexto, solicitud abierta en la lista): captura-s36-bandeja.test.js y tests/captura-s36-bandeja-ui.test.mjs.
