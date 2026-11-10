// S30-T3: CA-131 (Destajo trata como urgente solo la UP del trabajo urgente) y CA-128 (puntualidad por trabajo).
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
async function create({count=2,price='100.00',routing=true,urgentFirst=false}={}){
 const c=await owner.connect();const items=[];try{await c.query('BEGIN');for(let i=0;i<count;i++){const item=randomUUID();await c.query("INSERT INTO catalog_items(laboratory_id,id,category)VALUES($1,$2,'fija')",[config.labId,item]);await c.query(`INSERT INTO catalog_item_versions(laboratory_id,item_id,version,display_name,unit,details_schema_version,synthetic,enabled,concept_class,search_key,charge_unit,material_mode,restoration_kind,business_days)VALUES($1,$2,1,'Concepto circuito SINTÉTICO','pieza','sin-detalles-v1',true,true,'principal','circuito-sintetico','pieza','no_aplica','definitiva',0)`,[config.labId,item]);await c.query("INSERT INTO catalog_item_version_roles(laboratory_id,item_id,version,role,admits_normal,admits_ausente,admits_implante)VALUES($1,$2,1,'unidad',true,false,false)",[config.labId,item]);await c.query("INSERT INTO price_list_items(laboratory_id,price_list_id,catalog_item_id,price_key,price,zero_declared,zero_reason)VALUES($1,$2,$3,'unico',$4,$5,$6)",[config.labId,list,item,price,price==='0.00',price==='0.00'?'Sin cargo SINTÉTICO declarado':null]);if(routing)await c.query('INSERT INTO catalog_item_routing(laboratory_id,catalog_item_id,line_id,route_id)VALUES($1,$2,$3,$4)',[config.labId,item,route.line_id,route.id]);items.push(item);}await c.query('COMMIT');}catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
 const body={contract_version:'2',context_id:context,customer_id:customer,header:{patient_reference:'Circuito SINTÉTICO '+randomUUID(),requesting_dentist_id:dentist,dentition:'adulta',received_at:null,requested_due_date:null,instructions:null},sent_items:[],tooth_states:[],works:items.map((item,i)=>({client_work_key:randomUUID(),catalog_item_id:item,catalog_item_version:'1',quantity:'1',description:'Trabajo SINTÉTICO '+i,instructions:null,urgent:i===0&&urgentFirst,requested_due_date:null,lines:[{line_no:1,line_key:randomUUID(),catalog_item_id:item,catalog_item_version:'1',restoration_kind:'definitiva',arch:'superior',teeth:[{tooth:11+i,role:'unidad'}],connectors:[]}]}))};
 const made=await post('/api/v1/captura/ordenes',body);assert.equal(made.status,201,JSON.stringify(made.body));const id=made.body.order_id;const scan=await post(`/api/v1/captura/ordenes/${id}/escaneos`,{context_id:context,url:'https://example.com/escaneo-circuito-sintetico',replaces_link_id:null});assert.equal(scan.status,201,JSON.stringify(scan.body));
 let state=await dto(id);const quote=await post(`/api/v1/captura/ordenes/${id}/cotizacion`,{context_id:context,expected_revision:state.admin_revision,kind:'guardada',reason:null});assert.equal(quote.status,201,JSON.stringify(quote.body));assert.equal(quote.body.total,price==='0.00'?'0.00':count===2?'200.00':'100.00');
 state=await dto(id);const sent=await post(`/api/v1/captura/ordenes/${id}/enviar`,{context_id:context,expected_revision:state.revision,attachment_ids:[],scan_link_ids:[scan.body.link_id]});assert.equal(sent.status,200,JSON.stringify(sent.body));return{id,items,quoteRevision:quote.body.quote_revision};
}
async function accept(f){const state=await dto(f.id),date=(await owner.query("SELECT((clock_timestamp()AT TIME ZONE $1)::date+7)::text AS date",[config.laboratoryTimezone])).rows[0].date;const r=await post(`/api/v1/captura/ordenes/${f.id}/aceptacion`,{context_id:context,expected_revision:state.admin_revision,expected_order_revision:state.revision,quote_revision:f.quoteRevision,priority:'normal',site_id:null,observations:null,commitments:state.works.map(w=>({work_id:w.work_id,committed_due_date:date,requested_due_date_response:null,reason_code:'otro',reason:'Fecha manual SINTÉTICA sin recepción'}))});assert.equal(r.status,200,JSON.stringify(r.body));return dto(f.id);}
async function incorporation(f,workIds=null){const state=await dto(f.id);return{path:`/api/v1/captura/ordenes/${f.id}/incorporacion`,body:{context_id:context,expected_revision:state.admin_revision,expected_order_revision:state.revision,quote_revision:f.quoteRevision,work_ids:workIds}};}
async function frozenOrder(){const f=await create({count:2});await accept(f);const request=await incorporation(f),done=await post(request.path,request.body);assert.equal(done.status,200,JSON.stringify(done.body));return f;}
async function unitOf(f){return (await owner.query('SELECT id,revision::text,node_ordinal,station_id,route_id,route_version FROM production_units WHERE laboratory_id=$1 AND order_id=$2',[config.labId,f.id])).rows[0];}
async function unitsOf(f){return (await owner.query(`SELECT pu.id,pu.revision::text,pu.work_id,wv.urgent FROM production_units pu JOIN works w ON(w.laboratory_id,w.id)=(pu.laboratory_id,pu.work_id)
 JOIN work_versions wv ON(wv.laboratory_id,wv.work_id,wv.work_revision)=(w.laboratory_id,w.id,w.work_revision)WHERE pu.laboratory_id=$1 AND pu.order_id=$2 ORDER BY w.position`,[config.labId,f.id])).rows;}
const staffId=async()=>(await owner.query("SELECT id FROM staff_members WHERE laboratory_id=$1 AND employee_code='EMP-01'",[config.labId])).rows[0].id;

// Datos de ejemplo fijados directamente: las guardas de revisión se omiten solo en esta conexión de prueba.
async function directo(sql,params){const c=await owner.connect();try{await c.query('BEGIN');await c.query("SET LOCAL session_replication_role='replica'");await c.query(sql,params);await c.query('COMMIT');}catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}}

test('CA-131: solo la UP del trabajo urgente es urgente en Destajo; la prioridad de la orden no decide',async()=>{
 const f=await frozenOrder();let units=await unitsOf(f);
 await directo('UPDATE work_versions wv SET urgent=true FROM works w WHERE (wv.laboratory_id,wv.work_id,wv.work_revision)=(w.laboratory_id,w.id,w.work_revision) AND w.laboratory_id=$1 AND w.id=$2',[config.labId,units[0].work_id]);
 units=await unitsOf(f);const coord=await sesion('coordinador'),resp=await staffId();
 assert.deepEqual(units.map(u=>u.urgent),[true,false]);
 // La prioridad de la orden no decide: la dejamos 'normal' y la del trabajo manda.
 await directo("UPDATE order_admin SET priority='normal' WHERE laboratory_id=$1 AND order_id=$2",[config.labId,f.id]);
 for(const u of units){
  const r=await http.post(coord,`/api/v1/produccion/unidades/${u.id}/avance`,{expected_revision:u.revision,participacion:{responsable_staff_id:resp,colaboradores:[],evidencia:true,completitud:'completa',tiempo_min:20}});
  assert.equal(r.status,200,JSON.stringify(r.body));
 }
 const rows=(await owner.query('SELECT unit_id,priority FROM piecework_participations WHERE laboratory_id=$1 AND order_id=$2',[config.labId,f.id])).rows;
 assert.equal(rows.length,2);
 const prio=Object.fromEntries(rows.map(r=>[r.unit_id,r.priority]));
 assert.equal(prio[units[0].id],'urgente');assert.equal(prio[units[1].id],'normal');
 for(const u of units){
  const v=await http.get(coord,`/api/v1/destajo/unidades/${u.id}`);assert.equal(v.status,200,JSON.stringify(v.body));
  assert.equal(v.body.unidad.prioridad,u.urgent?'urgente':'normal');
 }
});

test('CA-128: la puntualidad se mide por trabajo contra su propio compromiso en Inteligencia y Dentistas',async()=>{
 const f=await create({count:2});await accept(f);const request=await incorporation(f),done=await post(request.path,request.body);assert.equal(done.status,200,JSON.stringify(done.body));
 const units=await unitsOf(f),d=await dto(f.id),dentistaId=d.header.requesting_dentist_id;
 const day=async n=>(await owner.query("SELECT((clock_timestamp()AT TIME ZONE $1)::date+$2::int)::text AS d",[config.laboratoryTimezone,n])).rows[0].d;
 const ficha=async()=>{const r=await http.get(admin,`/api/v1/dentistas/doctores/${dentistaId}`);assert.equal(r.status,200,JSON.stringify(r.body));return r.body.estadisticas;};
 const stats=async()=>{const r=await http.get(admin,'/api/v1/dentistas/estadisticas?periodo=anio');assert.equal(r.status,200,JSON.stringify(r.body));return r.body.entrega;};
 const inte=async()=>{const r=await http.get(admin,'/api/v1/inteligencia/logistica?periodo=30d');assert.equal(r.status,200,JSON.stringify(r.body));
  const m=/(\d+) de (\d+) UP entregadas a tiempo/.exec(JSON.stringify(r.body));assert.ok(m,'cobertura de entregas a tiempo');return{ok:+m[1],n:+m[2]};};
 const [f0,s0,i0]=[await ficha(),await stats(),await inte()];
 // Compromiso propio: el primer trabajo venció ayer; el segundo vence en 3 días. La orden lleva la más tardía.
 const [tarde,lejos]=[await day(-1),await day(3)];
 await directo('UPDATE work_admin SET committed_due_date=$3 WHERE laboratory_id=$1 AND work_id=$2',[config.labId,units[0].work_id,tarde]);
 await directo('UPDATE work_admin SET committed_due_date=$3 WHERE laboratory_id=$1 AND work_id=$2',[config.labId,units[1].work_id,lejos]);
 await directo('UPDATE order_admin SET committed_due_date=$3 WHERE laboratory_id=$1 AND order_id=$2',[config.labId,f.id,lejos]);
 await directo("UPDATE production_units SET status='entregada',quality_status='aprobada',delivered_at=clock_timestamp() WHERE laboratory_id=$1 AND order_id=$2",[config.labId,f.id]);
 const [f1,s1,i1]=[await ficha(),await stats(),await inte()];
 assert.equal(f1.entregadas_con_compromiso-f0.entregadas_con_compromiso,2);assert.equal(f1.entregadas_a_tiempo-f0.entregadas_a_tiempo,1);
 assert.equal(s1.con_compromiso-s0.con_compromiso,2);assert.equal(s1.a_tiempo-s0.a_tiempo,1);
 assert.equal(i1.n-i0.n,2);assert.equal(i1.ok-i0.ok,1);
});
