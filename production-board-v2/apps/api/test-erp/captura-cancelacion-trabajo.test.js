import {capturarConfiguracion,restaurarConfiguracion,instalarCalendarioSintetico} from './captura-configuracion-fixture.js';
import pg from 'pg';
import test,{before,after}from'node:test';import assert from'node:assert/strict';import{randomUUID}from'node:crypto';import{owner,config,USERS,ALMACEN_PRINCIPAL,nuevaApp,cliente,sesion,procesarEventos}from'./helpers.js';
let app,http,admin,context,customer,dentist,route,list;
let configuracionPrevia;
before(async()=>{
 configuracionPrevia=await capturarConfiguracion(owner,config.labId,['comercial.precios','comercial.descuento_dentista','clientes.estados','finanzas.credito','laboratorio.calendario']);await instalarCalendarioSintetico(owner,config.labId,USERS.admin);
 app=await nuevaApp({dispatcher:false});http=cliente(app);admin=await sesion('admin');const c=await owner.connect();try{await c.query('BEGIN');
 const source=(await c.query("SELECT cd.customer_id,cd.dentist_id FROM customer_dentists cd JOIN customer_profiles cp USING(laboratory_id,customer_id)WHERE cd.laboratory_id=$1 AND cd.active AND cp.code='CLN-001' ORDER BY cd.dentist_id LIMIT 1",[config.labId])).rows[0];assert.ok(source);customer=source.customer_id;dentist=source.dentist_id;context=randomUUID();await c.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,capture_duty)VALUES($1,$2,$3,'lab_staff',$4,'reception')",[config.labId,context,USERS.admin,customer]);for(const permission of['orders.read','orders.create','orders.economy.read'])await c.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,$3)',[config.labId,context,permission]);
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
async function create({count=2,price='100.00',routing=true,withProof=false}={}){
 const c=await owner.connect();const items=[];try{await c.query('BEGIN');for(let i=0;i<count;i++){const item=randomUUID();await c.query("INSERT INTO catalog_items(laboratory_id,id,category)VALUES($1,$2,'fija')",[config.labId,item]);await c.query(`INSERT INTO catalog_item_versions(laboratory_id,item_id,version,display_name,unit,details_schema_version,synthetic,enabled,concept_class,search_key,charge_unit,material_mode,restoration_kind,business_days)VALUES($1,$2,1,'Concepto circuito SINTÉTICO','pieza','sin-detalles-v1',true,true,'principal','circuito-sintetico','pieza','no_aplica','definitiva',0)`,[config.labId,item]);await c.query("INSERT INTO catalog_item_version_roles(laboratory_id,item_id,version,role,admits_normal,admits_ausente,admits_implante)VALUES($1,$2,1,'unidad',true,false,false)",[config.labId,item]);await c.query("INSERT INTO price_list_items(laboratory_id,price_list_id,catalog_item_id,price_key,price,zero_declared,zero_reason)VALUES($1,$2,$3,'unico',$4,$5,$6)",[config.labId,list,item,price,price==='0.00',price==='0.00'?'Sin cargo SINTÉTICO declarado':null]);if(routing)await c.query('INSERT INTO catalog_item_routing(laboratory_id,catalog_item_id,line_id,route_id)VALUES($1,$2,$3,$4)',[config.labId,item,route.line_id,route.id]);items.push(item);}await c.query('COMMIT');}catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
 const body={contract_version:'2',context_id:context,customer_id:customer,header:{patient_reference:'Circuito SINTÉTICO '+randomUUID(),requesting_dentist_id:dentist,dentition:'adulta',received_at:null,requested_due_date:null,instructions:null},sent_items:[],tooth_states:[],works:items.map((item,i)=>({client_work_key:randomUUID(),catalog_item_id:item,catalog_item_version:'1',quantity:'1',description:'Trabajo SINTÉTICO '+i,instructions:null,urgent:false,requested_due_date:null,lines:[{line_no:1,line_key:randomUUID(),catalog_item_id:item,catalog_item_version:'1',restoration_kind:'definitiva',arch:'superior',teeth:[{tooth:11+i,role:'unidad'}],connectors:[]}]}))};
 const made=await post('/api/v1/captura/ordenes',body);assert.equal(made.status,201,JSON.stringify(made.body));const id=made.body.order_id;
 let proofId=null;if(withProof){const code='p-'+randomUUID().slice(0,8);await owner.query("INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,attributes)VALUES($1,$2,'pruebas',$3,'Prueba SINTÉTICA',$4)",[config.labId,randomUUID(),code,JSON.stringify({tipos_trabajo:['fija']})]);const p=await post(`/api/v1/captura/ordenes/${id}/pruebas`,{context_id:context,kind:'catalogo',proof_code:code,work_id:made.body.works[0].work_id});assert.equal(p.status,201,JSON.stringify(p.body));proofId=p.body.proof_id;}
 const scan=await post(`/api/v1/captura/ordenes/${id}/escaneos`,{context_id:context,url:'https://example.com/escaneo-circuito-sintetico',replaces_link_id:null});assert.equal(scan.status,201,JSON.stringify(scan.body));
 let state=await dto(id);const quote=await post(`/api/v1/captura/ordenes/${id}/cotizacion`,{context_id:context,expected_revision:state.admin_revision,kind:'guardada',reason:null});assert.equal(quote.status,201,JSON.stringify(quote.body));assert.equal(quote.body.total,price==='0.00'?'0.00':count===2?'200.00':'100.00');
 state=await dto(id);const sent=await post(`/api/v1/captura/ordenes/${id}/enviar`,{context_id:context,expected_revision:state.revision,attachment_ids:[],scan_link_ids:[scan.body.link_id]});assert.equal(sent.status,200,JSON.stringify(sent.body));return{id,items,quoteRevision:quote.body.quote_revision,proofId};
}
async function accept(f){const state=await dto(f.id),date=(await owner.query("SELECT((clock_timestamp()AT TIME ZONE $1)::date+7)::text AS date",[config.laboratoryTimezone])).rows[0].date;const r=await post(`/api/v1/captura/ordenes/${f.id}/aceptacion`,{context_id:context,expected_revision:state.admin_revision,expected_order_revision:state.revision,expected_order_revision:state.revision,quote_revision:f.quoteRevision,priority:'normal',site_id:null,observations:null,commitments:state.works.map(w=>({work_id:w.work_id,committed_due_date:date,requested_due_date_response:null,reason_code:'otro',reason:'Fecha manual SINTÉTICA sin recepción'}))});assert.equal(r.status,200,JSON.stringify(r.body));return dto(f.id);}
async function incorporation(f,workIds=null){const state=await dto(f.id);return{path:`/api/v1/captura/ordenes/${f.id}/incorporacion`,body:{context_id:context,expected_revision:state.admin_revision,expected_order_revision:state.revision,quote_revision:f.quoteRevision,work_ids:workIds}};}
async function materialDemand(f){
 const sku={id:randomUUID(),unit:'unidad'},c=await owner.connect();try{await c.query('BEGIN');
  await c.query("INSERT INTO skus(laboratory_id,id,code,display_name,unit,synthetic)VALUES($1,$2,$3,'Material R195 SINTÉTICO','unidad',true)",[config.labId,sku.id,'r195-'+randomUUID().slice(0,8)]);
  for(const item of f.items){await c.query("INSERT INTO recipe_versions(laboratory_id,catalog_item_id,catalog_item_version,recipe_version,reason,synthetic,source)VALUES($1,$2,1,1,'Demanda R195 SINTÉTICA',true,'sintetica')",[config.labId,item]);
   await c.query("INSERT INTO recipe_lines(laboratory_id,catalog_item_id,catalog_item_version,recipe_version,line,sku_id,quantity,unit)VALUES($1,$2,1,1,1,$3,1,'unidad')",[config.labId,item,sku.id]);
   await c.query('INSERT INTO recipes(laboratory_id,catalog_item_id,catalog_item_version,current_recipe_version)VALUES($1,$2,1,1)',[config.labId,item]);}
  await c.query('COMMIT');}catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
 return sku;
}
async function reservationsFromDemand(f,sku,workIds){
 const runtime=new pg.Pool(config.db);try{await procesarEventos(runtime,f.id);}finally{await runtime.end();}
 const rows=(await owner.query(`SELECT r.id,r.work_id,r.status,r.quantity::text,e.published_at,
  EXISTS(SELECT 1 FROM event_deliveries d WHERE(d.laboratory_id,d.event_id)=(e.laboratory_id,e.id)AND d.consumer='inventory_reservation_consumer') AS consumer_recorded
  FROM stock_reservations r JOIN business_events e ON(e.laboratory_id,e.id)=(r.laboratory_id,r.source_event_id)
  WHERE r.laboratory_id=$1 AND r.order_id=$2 AND r.sku_id=$3`,[config.labId,f.id,sku.id])).rows;
 assert.equal(rows.length,workIds.length,'una reserva real por trabajo');
 return workIds.map(workId=>{const row=rows.find(r=>r.work_id===workId);assert.ok(row,'reserva del trabajo');assert.equal(row.status,'faltante');assert.equal(row.quantity,'1.0000');assert.ok(row.published_at);assert.equal(row.consumer_recorded,true);return row.id;});
}

const cancellation=(f,work,state)=>({context_id:context,expected_revision:state.admin_revision,expected_order_revision:state.revision,
 expected_work_revision:work.work_revision,reason_code:'cancelacion-up',reason_text:'Cancelación individual SINTÉTICA',related_order_id:null});
async function setupReason(){await owner.query("INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,attributes)VALUES($1,$2,'motivos_cancelacion','cancelacion-up','Cancelación SINTÉTICA',jsonb_build_object('exige_orden_relacionada',false)) ON CONFLICT(laboratory_id,catalog_key,code)DO NOTHING",[config.labId,randomUUID()]);}
test('R195 cancela una UP sin tocar el trabajo vecino, cotización ni cargo congelados',async()=>{
 await setupReason();const clinicContext=randomUUID();await owner.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id)VALUES($1,$2,$3,'clinic_admin',$4)",[config.labId,clinicContext,USERS.logistica,customer]);
 await owner.query("INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,'orders.read')",[config.labId,clinicContext]);
 const rev=(await owner.query('SELECT revision::text FROM customer_portal_settings WHERE laboratory_id=$1 AND customer_id=$2',[config.labId,customer])).rows[0]?.revision??'0';
 const policy=await http.post(admin,`/api/v1/captura/clientes/${customer}/politicas`,{who_creates_orders:'ambos',clinic_approves_orders:false,visibility:['ordenes'],budget_visibility:'todos',budget_user_id:null,branch_required:false,expected_revision:rev,reason:'Aviso R195 SINTÉTICO'});assert.equal(policy.status,200,JSON.stringify(policy.body));
 const f=await create({withProof:true}),sku=await materialDemand(f),accepted=await accept(f);
 for(const w of accepted.works){const inc=await incorporation(f,[w.work_id]);const r=await post(inc.path,inc.body);assert.equal(r.status,200,JSON.stringify(r.body));}
 const before=await dto(f.id),target=accepted.works[0],neighbor=accepted.works[1],base=`/api/v1/captura/ordenes/${f.id}/trabajos/${target.work_id}/cancelacion`;
 const reservationIds=await reservationsFromDemand(f,sku,[target.work_id,neighbor.work_id]);
 const charge=(await owner.query('SELECT id,amount::text FROM charges WHERE laboratory_id=$1 AND order_id=$2',[config.labId,f.id])).rows[0];
 const n=(await owner.query('SELECT count(*)::int n FROM order_quotes WHERE laboratory_id=$1 AND order_id=$2',[config.labId,f.id])).rows[0].n;
 const key=randomUUID(),body=cancellation(f,target,before),r=await post(base,body,{key});assert.equal(r.status,200,JSON.stringify(r.body));
 const replay=await post(base,body,{key});assert.equal(replay.status,200);assert.deepEqual(replay.body,r.body);
 const units=(await owner.query('SELECT work_id,status FROM production_units WHERE laboratory_id=$1 AND order_id=$2 ORDER BY unit_number',[config.labId,f.id])).rows;
 assert.deepEqual(units.map(u=>u.status),['cancelada','en_flujo']);assert.equal(units[0].work_id,target.work_id);assert.equal(units[1].work_id,neighbor.work_id);
 const work=(await owner.query('SELECT retired_at,retire_operation_id FROM works WHERE laboratory_id=$1 AND id=$2',[config.labId,target.work_id])).rows[0];assert.ok(work.retired_at);assert.equal(work.retire_operation_id,key);
 const after=await dto(f.id);assert.deepEqual(after.works.map(w=>w.work_id),[neighbor.work_id]);assert.ok(after.cycle.approved_at);assert.equal(after.cycle.cancelled_at,null);
 assert.deepEqual((await owner.query('SELECT id,amount::text FROM charges WHERE laboratory_id=$1 AND order_id=$2',[config.labId,f.id])).rows[0],charge);
 assert.equal((await owner.query('SELECT count(*)::int n FROM order_quotes WHERE laboratory_id=$1 AND order_id=$2',[config.labId,f.id])).rows[0].n,n);
 assert.equal((await owner.query('SELECT public.captura_cotizacion_vigente($1,$2,$3) valid',[config.labId,f.id,f.quoteRevision])).rows[0].valid,true);
 assert.equal((await owner.query("SELECT count(*)::int n FROM order_state_changes WHERE laboratory_id=$1 AND order_id=$2 AND work_id=$3 AND kind='cancelacion_trabajo'",[config.labId,f.id,target.work_id])).rows[0].n,1);
 assert.equal((await owner.query("SELECT count(*)::int n FROM production_unit_events e JOIN production_units u ON(u.laboratory_id,u.id)=(e.laboratory_id,e.unit_id)WHERE e.laboratory_id=$1 AND u.work_id=$2 AND e.type='cancelada'",[config.labId,target.work_id])).rows[0].n,1);
 assert.equal((await owner.query('SELECT kind FROM order_proof_events WHERE laboratory_id=$1 AND proof_id=$2 ORDER BY seq DESC LIMIT 1',[config.labId,f.proofId])).rows[0].kind,'cerrada_por_cancelacion');
 assert.deepEqual((await owner.query('SELECT status FROM stock_reservations WHERE laboratory_id=$1 AND id=ANY($2::uuid[]) ORDER BY id',[config.labId,reservationIds])).rows.map(r=>r.status).sort(),['cancelada','faltante']);
 assert.equal((await owner.query('SELECT count(*)::int n FROM inventory_reservation_actions WHERE laboratory_id=$1 AND reservation_id=$2 AND action=$3',[config.labId,reservationIds[0],'cancelada'])).rows[0].n,1);
 // El aviso es único por persona; si tiene dos contextos autorizados, puede quedar ligado a cualquiera de ellos.
 const notice=(await owner.query("SELECT n.body,n.title FROM notifications n JOIN capture_change_notice_contexts ctx ON(ctx.laboratory_id,ctx.notification_id)=(n.laboratory_id,n.id)WHERE n.laboratory_id=$1 AND ctx.order_id=$2 AND ctx.user_id=$3 AND n.kind='captura.cambio_clinica' ORDER BY n.created_at DESC LIMIT 1",[config.labId,f.id,USERS.logistica])).rows[0];
 assert.ok(notice,'aviso dirigido a la clínica');assert.equal(notice.body,'Cancelación individual SINTÉTICA');assert.match(notice.title,/Trabajo cancelado/);
 const last=await post(`/api/v1/captura/ordenes/${f.id}/trabajos/${neighbor.work_id}/cancelacion`,cancellation(f,neighbor,after));assert.equal(last.status,409);assert.equal(last.body.code,'TRANSICION_INVALIDA');
 assert.equal((await owner.query('SELECT status FROM production_units WHERE laboratory_id=$1 AND work_id=$2',[config.labId,neighbor.work_id])).rows[0].status,'en_flujo');
 const api=new pg.Pool(config.db);try{
  await assert.rejects(api.query('SELECT public.captura_cancelar_trabajo_vigencia($1,$2,$3,$4,$5,$6)',[config.labId,USERS.admin,randomUUID(),f.id,neighbor.work_id,'Escritura no autorizada']),/NO_AUTORIZADO/);
  await assert.rejects(api.query('UPDATE works SET retired_at=clock_timestamp(),retired_by=$3,retire_reason=$4,retire_operation_id=$5 WHERE laboratory_id=$1 AND id=$2',
   [config.labId,neighbor.work_id,USERS.admin,'Escritura no autorizada',randomUUID()]),/incorporated work content is immutable/);
 }finally{await api.end();}
 assert.equal((await owner.query('SELECT retired_at FROM works WHERE laboratory_id=$1 AND id=$2',[config.labId,neighbor.work_id])).rows[0].retired_at,null);
});

test('R195 conserva material entregado al cancelar solo un trabajo: su custodia queda por resolver',async()=>{
 await setupReason();const f=await create(),sku=await materialDemand(f),accepted=await accept(f);
 for(const w of accepted.works){const inc=await incorporation(f,[w.work_id]);const r=await post(inc.path,inc.body);assert.equal(r.status,200,JSON.stringify(r.body));}
 const [target,neighbor]=accepted.works,almacen=await sesion('almacen');
 const reservations=await reservationsFromDemand(f,sku,[target.work_id,neighbor.work_id]);
 const date=(await owner.query("SELECT ((clock_timestamp() AT TIME ZONE $1)::date+365)::text AS d",[config.laboratoryTimezone])).rows[0].d;
 const receipt=await http.post(almacen,'/api/v1/inventario/recepciones',{contract_version:'1',warehouse_id:ALMACEN_PRINCIPAL,
  reference:`R195 custodia SINTÉTICA ${randomUUID()}`,lines:[{sku_id:sku.id,new_lot:{code:`R195-${randomUUID().slice(0,8)}`,expires_at:date},quantity:'2'}]});
 assert.equal(receipt.status,201,JSON.stringify(receipt.body));const lot=receipt.body.lines[0].lot_id;
 for(const reservation of reservations){const supplied=await http.post(almacen,'/api/v1/inventario/surtidos',{contract_version:'1',order_id:f.id,
  warehouse_id:ALMACEN_PRINCIPAL,lines:[{reservation_id:reservation,lot_id:lot,quantity:'1'}]});assert.equal(supplied.status,201,JSON.stringify(supplied.body));}
 const custody=async()=> (await owner.query(`SELECT work_id,delivery_movement_id,assigned::text,pending::text,consumed::text,revision::text
   FROM inventory_delivery_custody WHERE laboratory_id=$1 AND order_id=$2 ORDER BY work_id`,[config.labId,f.id])).rows;
 const before=await custody();assert.equal(before.length,2);assert.ok(before.every(k=>k.assigned==='1.0000'&&k.pending==='0.0000'));
 const original=await dto(f.id),url=`/api/v1/captura/ordenes/${f.id}/trabajos/${target.work_id}/cancelacion`;
 const stale=await post(url,{...cancellation(f,target,original),expected_revision:'0'});assert.equal(stale.status,409);assert.deepEqual(await custody(),before,'la revisión vencida revierte toda la transacción');
 const charge=(await owner.query("SELECT id,amount::text FROM charges WHERE laboratory_id=$1 AND order_id=$2 AND kind='orden'",[config.labId,f.id])).rows[0];assert.ok(charge);
 const key=randomUUID(),body=cancellation(f,target,original),result=await post(url,body,{key});assert.equal(result.status,200,JSON.stringify(result.body));
 const replay=await post(url,body,{key});assert.equal(replay.status,200);assert.deepEqual(replay.body,result.body);
 const after=await custody(),t=after.find(k=>k.work_id===target.work_id),n=after.find(k=>k.work_id===neighbor.work_id);
 assert.deepEqual([t.assigned,t.pending,t.consumed],['0.0000','1.0000','0.0000']);
 assert.deepEqual(n,before.find(k=>k.work_id===neighbor.work_id),'la custodia del vecino permanece idéntica');
 assert.equal((await owner.query(`SELECT count(*)::int n FROM inventory_custody_entries WHERE laboratory_id=$1 AND delivery_movement_id=$2
  AND kind='por_resolver' AND cause='cancelacion' AND operation_id=$3`,[config.labId,t.delivery_movement_id,key])).rows[0].n,1);
 assert.deepEqual((await owner.query('SELECT status FROM stock_reservations WHERE laboratory_id=$1 AND id=ANY($2::uuid[]) ORDER BY id',[config.labId,reservations])).rows.map(r=>r.status),['surtida','surtida']);
 assert.deepEqual((await owner.query("SELECT id,amount::text FROM charges WHERE laboratory_id=$1 AND order_id=$2 AND kind='orden'",[config.labId,f.id])).rows[0],charge);
});

async function makeReady(unitId){
 let revision=(await owner.query('SELECT revision::text FROM production_units WHERE laboratory_id=$1 AND id=$2',[config.labId,unitId])).rows[0].revision;
 const tech=await sesion('tecnico'),quality=await sesion('calidad');let atQuality=false;
 for(let i=0;i<30;i++){const r=await http.post(tech,`/api/v1/produccion/unidades/${unitId}/avance`,{expected_revision:revision});
  if(r.status===409&&r.body.code==='CALIDAD_PENDIENTE'){atQuality=true;break;}
  assert.equal(r.status,200,JSON.stringify(r.body));revision=r.body.revision;if(r.body.station==='calidad'){atQuality=true;break;}}
 assert.equal(atQuality,true);
 const checks=await http.get(quality,'/api/v1/calidad/checklists');assert.equal(checks.status,200);
 const check=checks.body.items[0];assert.ok(check);
 const inspected=await http.post(quality,`/api/v1/calidad/unidades/${unitId}/inspeccion`,{expected_revision:revision,checklist_id:check.id,
  checklist_version:check.current_version,results:check.items.map(i=>({item_id:i.id,...(i.type==='check'?{checked:true}:{value:'ok'})})),
  outcome:'aprobada',materials_justification:'Ensayo SINTÉTICO sin receta de materiales'});
 assert.equal(inspected.status,200,JSON.stringify(inspected.body));
}
test('R195 respeta bulto sellado y revierte todos los cambios de la cancelación granular',async()=>{
 await setupReason();const f=await create(),accepted=await accept(f),units=[];
 for(const w of accepted.works){const inc=await incorporation(f,[w.work_id]);const r=await post(inc.path,inc.body);assert.equal(r.status,200,JSON.stringify(r.body));units.push(...r.body.units);}
 await makeReady(units[0].unit_id);const logistics=await sesion('logistica');
 const day=(await owner.query('SELECT(clock_timestamp()AT TIME ZONE $1)::date::text d',[config.laboratoryTimezone])).rows[0].d;
 const shipment=await http.post(logistics,'/api/v1/logistica/envios',{unit_ids:[units[0].unit_id],window_date:day,window_start:'16:00',window_end:'18:00'});
 assert.equal(shipment.status,201,JSON.stringify(shipment.body));
 const getShipment=async()=>{const r=await http.get(logistics,`/api/v1/logistica/envios/${shipment.body.shipment_id}`);assert.equal(r.status,200);return r.body;};
 let pack=(await getShipment()).packages[0];for(const item of pack.checklist.filter(i=>i.required)){
  const r=await http.post(logistics,`/api/v1/logistica/bultos/${pack.id}/receta`,{expected_revision:pack.revision,item_id:item.id,hecho:true});assert.equal(r.status,200,JSON.stringify(r.body));pack=(await getShipment()).packages[0];}
 const sealed=await http.post(logistics,`/api/v1/logistica/bultos/${pack.id}/sello`,{expected_revision:pack.revision,seal_number:'SINTETICO-'+randomUUID().slice(0,6)});
 assert.equal(sealed.status,200,JSON.stringify(sealed.body));const before=await dto(f.id);
 const r=await post(`/api/v1/captura/ordenes/${f.id}/trabajos/${accepted.works[0].work_id}/cancelacion`,cancellation(f,accepted.works[0],before));
 assert.equal(r.status,409,JSON.stringify(r.body));assert.equal(r.body.code,'BULTO_SELLADO');
 const after=await dto(f.id);assert.equal(after.revision,before.revision);assert.equal(after.admin_revision,before.admin_revision);
 assert.deepEqual((await owner.query('SELECT status FROM production_units WHERE laboratory_id=$1 AND order_id=$2 ORDER BY unit_number',[config.labId,f.id])).rows.map(x=>x.status),['lista','en_flujo']);
 assert.equal((await owner.query("SELECT count(*)::int n FROM order_state_changes WHERE laboratory_id=$1 AND order_id=$2 AND kind='cancelacion_trabajo'",[config.labId,f.id])).rows[0].n,0);
});
