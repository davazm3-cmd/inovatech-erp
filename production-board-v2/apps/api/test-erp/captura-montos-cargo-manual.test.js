import {capturarConfiguracion,restaurarConfiguracion,instalarCalendarioSintetico} from './captura-configuracion-fixture.js';
import test,{before,after}from'node:test';import assert from'node:assert/strict';import{randomUUID}from'node:crypto';import{owner,config,USERS,nuevaApp,cliente,sesion}from'./helpers.js';
let app,http,admin,context,customer,dentist,route,list,portal,ctxA,ctxS,sinEco,ctxSin;
let configuracionPrevia;
before(async()=>{
 // Registrar como laboratorio pone la recepción (Decisión de David, 2026-10-19): aceptar propone fechas y necesita calendario.
 await instalarCalendarioSintetico(owner,config.labId,USERS.admin);
 configuracionPrevia=await capturarConfiguracion(owner,config.labId,['comercial.precios','clientes.estados','finanzas.credito']);
 app=await nuevaApp({dispatcher:false});http=cliente(app);admin=await sesion('admin');const c=await owner.connect();try{await c.query('BEGIN');
 const source=(await c.query("SELECT customer_id,dentist_id FROM customer_dentists WHERE laboratory_id=$1 AND active ORDER BY customer_id,dentist_id LIMIT 1",[config.labId])).rows[0];assert.ok(source);customer=source.customer_id;dentist=source.dentist_id;context=randomUUID();await c.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,capture_duty)VALUES($1,$2,$3,'lab_staff',$4,'reception')",[config.labId,context,USERS.admin,customer]);for(const permission of['orders.read','orders.create','orders.economy.read'])await c.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,$3)',[config.labId,context,permission]);
 route=(await c.query("SELECT r.id,r.line_id FROM production_routes r JOIN route_versions v ON(v.laboratory_id,v.route_id)=(r.laboratory_id,r.id)JOIN route_nodes n ON(n.laboratory_id,n.route_id,n.version)=(v.laboratory_id,v.route_id,v.version)JOIN stations s ON(s.laboratory_id,s.id)=(n.laboratory_id,n.station_id)WHERE r.laboratory_id=$1 AND r.active AND v.status='publicada'AND s.active ORDER BY r.id,n.ordinal LIMIT 1",[config.labId])).rows[0];assert.ok(route,'Ruta publicada SINTÉTICA requerida');
 list=(await c.query('SELECT coalesce(cp.price_list_id,(SELECT id FROM price_lists WHERE laboratory_id=$1 AND is_default AND active LIMIT 1))AS id FROM customer_profiles cp WHERE laboratory_id=$1 AND customer_id=$2',[config.labId,customer])).rows[0].id;assert.ok(list);
 const operation=randomUUID();await c.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash)VALUES($1,$2,$3,'guardarConfiguracion','incorporacion-circuito-SINTETICO')",[config.labId,USERS.admin,operation]);
 const status=(await c.query('SELECT status FROM customer_profiles WHERE laboratory_id=$1 AND customer_id=$2',[config.labId,customer])).rows[0].status;
 for(const[scope,patch]of[['comercial.precios',{redondeo:'ninguno',mostrar_iva_incluido:false}],['ordenes.duplicados',{valor:24,unidad:'horas'}],['finanzas.credito',{bloquear_con_vencido:false,dias_credito_default:30}],['clientes.estados',{[status]:{bloquea_aprobacion:false,descripcion:'Estado SINTÉTICO'}}]]){const current=(await c.query('SELECT v.payload FROM settings_current s JOIN settings_versions v ON(v.laboratory_id,v.scope,v.revision)=(s.laboratory_id,s.scope,s.revision)WHERE s.laboratory_id=$1 AND s.scope=$2',[config.labId,scope])).rows[0]?.payload??{},revision=(await c.query('SELECT(coalesce(max(revision),0)+1)::text AS revision FROM settings_versions WHERE laboratory_id=$1 AND scope=$2',[config.labId,scope])).rows[0].revision;await c.query('INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason)VALUES($1,$2,$3,$4,$5,$6,$7)',[config.labId,scope,revision,JSON.stringify({...current,...patch}),USERS.admin,operation,'Configuración de prueba SINTÉTICA']);await c.query('INSERT INTO settings_current(laboratory_id,scope,revision)VALUES($1,$2,$3)ON CONFLICT(laboratory_id,scope)DO UPDATE SET revision=excluded.revision',[config.labId,scope,revision]);}
 const rev=(await c.query('SELECT coalesce(max(config_revision),0)+1 AS rev FROM incorporation_config_versions WHERE laboratory_id=$1',[config.labId])).rows[0].rev;await c.query("INSERT INTO incorporation_config_versions(laboratory_id,config_revision,mode,reason)VALUES($1,$2,'por_trabajos','Modo SINTÉTICO para incorporación parcial')",[config.labId,rev]);await c.query('INSERT INTO incorporation_config(laboratory_id,config_revision)VALUES($1,$2)ON CONFLICT(laboratory_id)DO UPDATE SET config_revision=excluded.config_revision',[config.labId,rev]);
 await c.query("INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,attributes)VALUES($1,$2,'motivos_correccion_estado','ensayo-circuito','Corrección SINTÉTICA','{}')ON CONFLICT(laboratory_id,catalog_key,code)DO NOTHING",[config.labId,randomUUID()]);await c.query("UPDATE operations SET status='confirmed',http_status=200,result='{}' WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3",[config.labId,USERS.admin,operation]);
 // Clínica: administrador con economía y personal sin economía (desde la migración 182 no se concede orders.economy.read a clinic_staff).
 portal=await sesion('logistica');ctxA=randomUUID();ctxS=randomUUID();
 await c.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id)VALUES($1,$2,$3,'clinic_admin',$4),($1,$5,$3,'clinic_staff',$4)",[config.labId,ctxA,USERS.logistica,customer,ctxS]);
 for(const[cx,perms]of[[ctxA,['orders.read','orders.create','orders.economy.read']],[ctxS,['orders.read','orders.create']]])for(const p of perms)await c.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,$3)',[config.labId,cx,p]);
 await c.query("INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,attributes)VALUES($1,$2,'motivos_cancelacion','s36-sintetico','Retiro SINTÉTICO S36',jsonb_build_object('exige_orden_relacionada',false))ON CONFLICT DO NOTHING",[config.labId,randomUUID()]);
 // Laboratorio sin economía: puede capturar y editar, no ve ni pide importes (R-113, David 2026-12-07).
 {const uid=randomUUID(),rid=randomUUID();ctxSin=randomUUID();
  await c.query("INSERT INTO users(laboratory_id,id,display_name)VALUES($1,$2,'Captura sin economía SINTÉTICO')",[config.labId,uid]);
  await c.query("INSERT INTO roles(laboratory_id,id,label)VALUES($1,$2,'Captura sin economía CA113')",[config.labId,rid]);
  for(const p of['ordenes.leer','ordenes.crear','ordenes.revisar','ordenes.gestionar'])await c.query("INSERT INTO role_permissions(id,laboratory_id,role_id,permission,scope,dentist_id)VALUES($1,$2,$3,$4,'laboratorio',NULL)",[randomUUID(),config.labId,rid,p]);
  await c.query('INSERT INTO user_roles(laboratory_id,user_id,role_id)VALUES($1,$2,$3)',[config.labId,uid,rid]);
  await c.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,capture_duty)VALUES($1,$2,$3,'lab_staff',$4,'reception')",[config.labId,ctxSin,uid,customer]);
  for(const p of['orders.read','orders.create'])await c.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,$3)',[config.labId,ctxSin,p]);
  sinEco=uid;}
 await c.query('COMMIT');
 }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
 const rev=(await owner.query('SELECT revision::text FROM customer_portal_settings WHERE laboratory_id=$1 AND customer_id=$2',[config.labId,customer])).rows[0]?.revision??'0';
 const policy=await http.post(admin,`/api/v1/captura/clientes/${customer}/politicas`,{who_creates_orders:'ambos',visibility:['ordenes'],branch_required:false,expected_revision:rev,reason:'Política SINTÉTICA S36'});assert.equal(policy.status,200,JSON.stringify(policy.body));
});
after(async()=>{
 await restaurarConfiguracion(owner,config.labId,USERS.admin,configuracionPrevia??[]);await app?.close();await owner.end();});
const post=(path,body,options={})=>http.post(admin,path,body,{...options,extraHeaders:{...options.extraHeaders,'x-order-context':context}});
const dto=async(id,s=admin,cx=context)=>{const r=await http.raw(s,{url:`/api/v1/captura/ordenes/${id}`,headers:{'x-order-context':cx}});assert.equal(r.status,200,JSON.stringify(r.body));return r.body;};
const API='/api/v1/captura/ordenes';
async function nuevosConceptos(n,{routing=false,incluido=false}={}){
 const c=await owner.connect(),items=[];try{await c.query('BEGIN');
 for(let i=0;i<n;i++){const item=randomUUID();await c.query("INSERT INTO catalog_items(laboratory_id,id,category)VALUES($1,$2,'fija')",[config.labId,item]);
  await c.query(`INSERT INTO catalog_item_versions(laboratory_id,item_id,version,display_name,unit,details_schema_version,synthetic,enabled,concept_class,search_key,charge_unit,material_mode,restoration_kind,business_days)VALUES($1,$2,1,'Concepto S36 SINTÉTICO','pieza','sin-detalles-v1',true,true,'principal','s36-sintetico','${incluido?'incluido':'pieza'}','no_aplica','definitiva',0)`,[config.labId,item]);
  await c.query("INSERT INTO catalog_item_version_roles(laboratory_id,item_id,version,role,admits_normal,admits_ausente,admits_implante)VALUES($1,$2,1,'unidad',true,false,false)",[config.labId,item]);
  if(!incluido)await c.query("INSERT INTO price_list_items(laboratory_id,price_list_id,catalog_item_id,price_key,price)VALUES($1,$2,$3,'unico',100)",[config.labId,list,item]);
  if(routing)await c.query('INSERT INTO catalog_item_routing(laboratory_id,catalog_item_id,line_id,route_id)VALUES($1,$2,$3,$4)',[config.labId,item,route.line_id,route.id]);items.push(item);}
 await c.query("INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,attributes)VALUES($1,$2,'elementos_enviados','modelo-s36','Modelo SINTÉTICO S36','{\"tipos_trabajo\":[\"fija\"],\"avisar_si_falta_en\":[]}')ON CONFLICT(laboratory_id,catalog_key,code)DO NOTHING",[config.labId,randomUUID()]);
 await c.query('COMMIT');}catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}return items;}
const obra=(cx,item,i)=>({client_work_key:randomUUID(),catalog_item_id:item,catalog_item_version:'1',quantity:'1',description:'Trabajo S36 '+i,instructions:null,requested_due_date:null,lines:[{line_no:1,line_key:randomUUID(),catalog_item_id:item,catalog_item_version:'1',restoration_kind:'definitiva',arch:'superior',teeth:[{tooth:11+i,role:'unidad'}],connectors:[]}]});
const cuerpo=(cx,items)=>({contract_version:'2',context_id:cx,customer_id:customer,header:{patient_reference:'Paciente S36 SINTÉTICO '+randomUUID(),requesting_dentist_id:dentist,dentition:'adulta',received_at:null,requested_due_date:null,instructions:null},sent_items:[{kind:'catalogo',item_code:'modelo-s36'}],tooth_states:[],works:items.map((it,i)=>obra(cx,it,i))});
// Orden del laboratorio, enviada y con cotización guardada.
async function ordenLab(count=1,{routing=false}={}){
 const items=await nuevosConceptos(count,{routing}),body=cuerpo(context,items);
 const made=await post(API,body);assert.equal(made.status,201,JSON.stringify(made.body));const id=made.body.order_id;
 let s=await dto(id);const quote=await post(`${API}/${id}/cotizacion`,{context_id:context,expected_revision:s.admin_revision,kind:'guardada',reason:null});assert.equal(quote.status,201,JSON.stringify(quote.body));
 s=await dto(id);const sent=await post(`${API}/${id}/enviar`,{context_id:context,expected_revision:s.revision,attachment_ids:[],scan_link_ids:[]});assert.equal(sent.status,200,JSON.stringify(sent.body));
 return{id,items,body,quoteRevision:quote.body.quote_revision};}
// La recepción la pone el sistema al registrar (Decisión de David, 2026-10-19): la edición conserva la vigente.
const cuerpoEdicion=(f,d,cambios={})=>{const b={...f.body,context_id:d.cx??f.cx??context,expected_revision:d.revision,reason:'Edición SINTÉTICA S36',works:f.body.works.map((w,i)=>({...w,work_id:d.works[i]?.work_id})),...cambios};return{...b,header:{...b.header,received_at:d.header?.received_at??null}};};
const editar=(f,d,edit,{s=admin,cx=context,adminRevision=d.admin_revision,extra={}}={})=>http.post(s,`${API}/${f.id}/edicion`,{edit,expected_admin_revision:adminRevision,reenviar:false,quote_reference:null,...extra},{extraHeaders:{'x-order-context':cx}});

const CODIGO_OTRO_CLIENTE=403;
const sinEconomia=async()=>sesion(sinEco);

// ---- Montos por rubro, cargo manual y precio al aceptar (David, 2026-12-07; migración 261).
const dinero=v=>Number(v);
const cotizacionVigente=async id=>(await owner.query(`SELECT q.quote_revision::text AS rev,q.total::text,q.missing_count,q.kind FROM order_admin a JOIN order_quotes q ON(q.laboratory_id,q.order_id,q.quote_revision)=(a.laboratory_id,a.order_id,a.current_quote_revision) WHERE a.laboratory_id=$1 AND a.order_id=$2`,[config.labId,id])).rows[0];
const cargo=(id,s,cx,body)=>http.post(s,`${API}/${id}/cargo-manual`,{context_id:cx,...body},{extraHeaders:{'x-order-context':cx}});
async function ordenSinPrecio(){
 const items=await nuevosConceptos(1);
 await owner.query('DELETE FROM price_list_items WHERE laboratory_id=$1 AND catalog_item_id=ANY($2)',[config.labId,items]);
 const body=cuerpo(context,items),made=await post(API,body);assert.equal(made.status,201,JSON.stringify(made.body));const id=made.body.order_id;
 const s=await dto(id),sent=await post(`${API}/${id}/enviar`,{context_id:context,expected_revision:s.revision,attachment_ids:[],scan_link_ids:[]});assert.equal(sent.status,200,JSON.stringify(sent.body));
 return{id,items,body};}
const ordenesRevision=async(id,s=admin)=>{const r=await http.raw(s,{url:`${API}/${id}/revision`,headers:{'x-order-context':context}});assert.equal(r.status,200,JSON.stringify(r.body));return r.body;};
const aceptarSimple=async(id,s=admin,cx=context)=>{const d=await dto(id,s,cx),date=(await owner.query("SELECT((clock_timestamp()AT TIME ZONE $1)::date+7)::text AS date",[config.laboratoryTimezone])).rows[0].date;
 return http.post(s,`${API}/${id}/aceptacion`,{context_id:cx,expected_revision:d.admin_revision,expected_order_revision:d.revision,quote_revision:null,priority:'normal',site_id:null,observations:null,
  commitments:d.works.map(w=>({work_id:w.work_id,committed_due_date:date,requested_due_date_response:null,reason_code:'otro',reason:'Fecha manual SINTÉTICA M4'}))},{extraHeaders:{'x-order-context':cx}});};

test('M4 vista previa de montos para un pedido sin guardar: el laboratorio con economía ve cada rubro y el total; no deja filas',async()=>{
 const items=await nuevosConceptos(2),body=cuerpo(context,items);
 const rastro=async()=>(await owner.query(`SELECT (SELECT count(*) FROM orders WHERE laboratory_id=$1) o,(SELECT count(*) FROM order_quotes WHERE laboratory_id=$1) q,
  (SELECT count(*) FROM order_events WHERE laboratory_id=$1) ev,(SELECT count(*) FROM audit_entries WHERE laboratory_id=$1) au,(SELECT count(*) FROM notifications WHERE laboratory_id=$1) no,
  (SELECT count(*) FROM health_changes WHERE laboratory_id=$1) hc,(SELECT count(*) FROM order_admin WHERE laboratory_id=$1) ad`,[config.labId])).rows[0];
 const antes=await rastro();
 const r=await post(`${API}/montos-previos`,body);assert.equal(r.status,200,JSON.stringify(r.body));
 const m=r.body.montos;assert.equal(m.total,'200.00');assert.equal(m.estado,'cotizada');assert.equal(m.pendientes,0);
 assert.equal(m.trabajos.length,2);for(const w of m.trabajos){assert.equal(w.subtotal,'100.00');assert.equal(w.lineas.length,1);assert.equal(w.lineas[0].importe,'100.00');assert.equal(w.lineas[0].nombre,'Concepto S36 SINTÉTICO');}
 assert.deepEqual(await rastro(),antes,'la vista previa se deshace: ni órdenes, cotizaciones, eventos, bitácora, avisos ni marcas de cambio');
 assert.ok((await owner.query("SELECT 1 FROM operations WHERE laboratory_id=$1 AND command='vistaPreviaMontosLaboratorio' AND status='confirmed'",[config.labId])).rowCount>=1,'la operación queda, sin marca de cambio (como las consultas de lectura)');
});
test('M4 la vista previa de montos es solo del laboratorio con economía: sin economía y clínica reciben 403',async()=>{
 const items=await nuevosConceptos(1),body=cuerpo(context,items),s=await sinEconomia();
 const sin=await http.post(s,`${API}/montos-previos`,{...body,context_id:ctxSin},{extraHeaders:{'x-order-context':ctxSin}});assert.equal(sin.status,403,JSON.stringify(sin.body));
 const cl=await http.post(portal,`${API}/montos-previos`,{...body,context_id:ctxA},{extraHeaders:{'x-order-context':ctxA}});assert.equal(cl.status,403,JSON.stringify(cl.body));
 assert.doesNotMatch(JSON.stringify([sin.body,cl.body]),/100\.00|montos/);
});
test('M4 orden guardada: el servidor devuelve los montos por rubro solo con economía',async()=>{
 const f=await ordenLab(1);
 const p=await http.raw(admin,{url:`${API}/${f.id}/cotizacion/preview`,headers:{'x-order-context':context}});assert.equal(p.status,200,JSON.stringify(p.body));
 assert.equal(p.body.montos.total,'100.00');assert.equal(p.body.montos.trabajos[0].lineas[0].importe,'100.00');
 const s=await sinEconomia(),q=await http.raw(s,{url:`${API}/${f.id}/cotizacion/preview`,headers:{'x-order-context':ctxSin}});assert.ok([403,404].includes(q.status),`sin economía: ${q.status} ${JSON.stringify(q.body)}`);
});
test('M4 cargo manual: suma al total, persiste tras recotizar y se quita; sin economía no se puede',async()=>{
 const f=await ordenLab(1),d0=await dto(f.id);
 const base=await cotizacionVigente(f.id);assert.equal(dinero(base.total),100);
 const a=await cargo(f.id,admin,context,{expected_revision:d0.commercialAccess.commercialRevision,action:'agregar',amount:'300',reason:'Flete especial SINTÉTICO'});assert.equal(a.status,200,JSON.stringify(a.body));
 let v=await cotizacionVigente(f.id);assert.equal(v.total,'400.00');assert.equal(v.missing_count,0);
 assert.equal((await owner.query('SELECT amount_source FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',[config.labId,f.id])).rows[0].amount_source,'cotizacion');
 const cot=await http.raw(admin,{url:`${API}/${f.id}/cotizacion`,headers:{'x-order-context':context}});assert.equal(cot.body.manual_charges.length,1);assert.equal(cot.body.manual_charges[0].amount,'300.00');assert.equal(cot.body.manual_charges[0].reason,'Flete especial SINTÉTICO');
 // Sobrevive a la recotización automática: la edición que cambia el contenido cotizable vuelve a cotizar con el cargo.
 const d=await dto(f.id);const e=await editar(f,{...d,cx:context},cuerpoEdicion(f,{...d,cx:context},{works:f.body.works.map((w,i)=>({...w,work_id:d.works[i].work_id,lines:w.lines.map(l=>({...l,teeth:[...l.teeth,{tooth:21,role:'unidad'}]}))}))}));assert.equal(e.status,200,JSON.stringify(e.body));
 v=await cotizacionVigente(f.id);assert.equal(v.total,'500.00','200 por dos piezas + 300 del cargo manual');
 // Preview y cotización guardada coinciden (el cargo es parte del total).
 const p=await http.raw(admin,{url:`${API}/${f.id}/cotizacion/preview`,headers:{'x-order-context':context}});assert.equal(p.body.montos.total,'500.00');assert.equal(p.body.montos.cargos.length,1);
 // Quitar el cargo.
 const d2=await dto(f.id),entry=cot.body.manual_charges[0].entry_id;
 const q=await cargo(f.id,admin,context,{expected_revision:d2.commercialAccess.commercialRevision,action:'quitar',entry_id:entry});assert.equal(q.status,200,JSON.stringify(q.body));
 assert.equal((await cotizacionVigente(f.id)).total,'200.00');
 const otra=await cargo(f.id,admin,context,{expected_revision:(await dto(f.id)).commercialAccess.commercialRevision,action:'quitar',entry_id:entry});assert.equal(otra.status,404,'quitar algo ya quitado');
 // Bitácora.
 assert.deepEqual((await owner.query("SELECT action FROM audit_entries WHERE laboratory_id=$1 AND entity_id=$2 AND action LIKE 'cargo_manual%' ",[config.labId,f.id])).rows.map(x=>x.action).sort(),['cargo_manual_agregado','cargo_manual_quitado']);
});
test('M4 el portal de la clínica con precios no recibe el motivo, las claves ni los asientos del laboratorio',async()=>{
 const f=await ordenLab(1),d=await dto(f.id);
 const a=await cargo(f.id,admin,context,{expected_revision:d.commercialAccess.commercialRevision,action:'agregar',amount:'300',reason:'Motivo interno SINTÉTICO XYZ'});assert.equal(a.status,200,JSON.stringify(a.body));
 const lab=await http.raw(admin,{url:`${API}/${f.id}/cotizacion`,headers:{'x-order-context':context}});assert.match(JSON.stringify(lab.body),/Motivo interno SINTÉTICO XYZ/,'el laboratorio sí lo ve');
 const cl=await http.raw(portal,{url:`${API}/${f.id}/cotizacion`,headers:{'x-order-context':ctxA}});
 assert.equal(cl.status,200,JSON.stringify(cl.body));
 const texto=JSON.stringify(cl.body);
 assert.doesNotMatch(texto,/Motivo interno|XYZ|entry_id|cargo_id/,'sin motivo ni identificadores de asiento del laboratorio');
 const pv=await http.raw(portal,{url:`${API}/${f.id}/cotizacion/preview`,headers:{'x-order-context':ctxA}});
 assert.equal(pv.status,200,JSON.stringify(pv.body));assert.doesNotMatch(JSON.stringify(pv.body),/Motivo interno|XYZ|entry_id|cargo_id|montos/,'la vista previa del portal tampoco lleva motivo ni asientos');
 assert.equal(pv.body.total,'400.00');assert.equal(pv.body.cargos_manuales_total,'300.00');assert.equal(pv.body.trabajos[0].subtotal,'100.00');assert.equal(pv.body.trabajos[0].lineas[0].neto,'100.00');
 const glab=await http.raw(admin,{url:`${API}/${f.id}/cotizacion/preview`,headers:{'x-order-context':context}});assert.equal(glab.body.trabajos[0].lineas[0].importe,'100.00','el importe bruto del renglón no incluye el cargo');
 assert.equal(cl.body.manual_charges,undefined);assert.equal(cl.body.order_prices,undefined);
 assert.equal(cl.body.current.manual_charges_total,'300.00','solo el monto del cargo');
 for(const l of cl.body.current.lines){assert.equal(l.adjustment_reason??null,null);assert.equal(l.adjustment_by??null,null);}
});
test('M4 tope de monto y baja con motivo automático; el asiento se rechaza con la orden en producción',async()=>{
 const f=await ordenLab(1),d=await dto(f.id),base={expected_revision:d.commercialAccess.commercialRevision,action:'agregar',reason:'Tope SINTÉTICO'};
 for(const amount of['100000000','999999999999.99','100000000.00'])assert.equal((await cargo(f.id,admin,context,{...base,amount})).status,400,`monto ${amount}`);
 const ok=await cargo(f.id,admin,context,{...base,amount:'99999999.99'});assert.equal(ok.status,200,JSON.stringify(ok.body));
 const q=await cargo(f.id,admin,context,{expected_revision:(await dto(f.id)).commercialAccess.commercialRevision,action:'quitar',entry_id:ok.body.entry_id});assert.equal(q.status,200,JSON.stringify(q.body));
 assert.equal((await owner.query("SELECT reason FROM capture_order_commercial_entries WHERE laboratory_id=$1 AND order_id=$2 AND removed",[config.labId,f.id])).rows[0].reason,'Cargo quitado');
 // Con unidades de producción la base rechaza el asiento aunque alguien se salte la ruta (R-117).
 const op=randomUUID(),c=await owner.connect();try{await c.query('BEGIN');
  await c.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash)VALUES($1,$2,$3,'guardarCargoManualCaptura','M4-UP-SINTETICO')",[config.labId,USERS.admin,op]);
  const w=(await c.query('SELECT id FROM works WHERE laboratory_id=$1 AND order_id=$2 LIMIT 1',[config.labId,f.id])).rows[0].id;
  assert.equal((await c.query(`INSERT INTO production_units(laboratory_id,id,code,order_id,work_id,line_id,route_id,route_version,node_ordinal,station_id,entered_at,status,quality_status,created_by)
   SELECT laboratory_id,$2,'fixture-m4',$3,$4,line_id,route_id,route_version,node_ordinal,station_id,clock_timestamp(),'en_flujo','pendiente',created_by FROM production_units WHERE laboratory_id=$1 AND status='en_flujo' LIMIT 1`,[config.labId,randomUUID(),f.id,w])).rowCount,1);
  const rev=(await c.query('SELECT revision::text FROM capture_commercial_state WHERE laboratory_id=$1 AND order_id=$2',[config.labId,f.id])).rows[0]?.revision??'0';
  await assert.rejects(c.query('SELECT capture_guardar_asiento_comercial($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)',[config.labId,USERS.admin,op,'guardarCargoManualCaptura',f.id,rev,'cargo_manual',randomUUID(),false,'5','x',null,null,null]),/ORDEN_EN_PRODUCCION/);
 }finally{await c.query('ROLLBACK');c.release();}
});
test('M4 el cargo manual no es de ningún renglón: renglón y subtotal quedan en su precio y el total lo incluye',async()=>{
 const f=await ordenLab(1),d0=await dto(f.id);
 const a=await cargo(f.id,admin,context,{expected_revision:d0.commercialAccess.commercialRevision,action:'agregar',amount:'300',reason:'Flete especial SINTÉTICO'});assert.equal(a.status,200,JSON.stringify(a.body));
 const cot=await http.raw(admin,{url:`${API}/${f.id}/cotizacion`,headers:{'x-order-context':context}}),cur=cot.body.current;
 assert.equal(cur.quote.total,'400.00');assert.equal(cur.manual_charges_total,'300.00');
 assert.equal(cur.works[0].subtotal,'100.00');assert.equal(cur.works[0].total,'100.00');
 assert.equal(cur.lines[0].line_amount,'100.00');assert.equal(cur.lines[0].adjustment_amount,'0.00');
 const p=await http.raw(admin,{url:`${API}/${f.id}/cotizacion/preview`,headers:{'x-order-context':context}}),m=p.body.montos;
 assert.equal(m.total,'400.00');assert.equal(m.trabajos[0].subtotal,'100.00');assert.equal(m.trabajos[0].lineas[0].importe,'100.00');assert.equal(m.cargos[0].amount,'300.00');
 // El cargo es de la orden, también en la base: líneas y trabajos quedan limpios y solo el total (y la columna propia) lo llevan.
 const q=(await owner.query(`SELECT q.total::text total,q.manual_charges_total::text cargos,(SELECT sum(total)::text FROM order_quote_works w WHERE (w.laboratory_id,w.order_id,w.quote_revision)=(q.laboratory_id,q.order_id,q.quote_revision)) trabajos,
  (SELECT sum(gross_amount)::text FROM order_price_lines l WHERE (l.laboratory_id,l.order_id,l.quote_revision)=(q.laboratory_id,q.order_id,q.quote_revision)) bruto,
  (SELECT sum(line_amount)::text FROM order_price_lines l WHERE (l.laboratory_id,l.order_id,l.quote_revision)=(q.laboratory_id,q.order_id,q.quote_revision)) lineas,
  (SELECT amount::text FROM order_admin a WHERE (a.laboratory_id,a.order_id)=(q.laboratory_id,q.order_id)) importe_orden
  FROM order_quotes q WHERE q.laboratory_id=$1 AND q.order_id=$2 AND q.quote_revision=$3`,[config.labId,f.id,cur.quote.quote_revision])).rows[0];
 assert.deepEqual(q,{total:'400.00',cargos:'300.00',trabajos:'100.00',bruto:'100.00',lineas:'100.00',importe_orden:'400.00'});
 // Otras lecturas del laboratorio (tablero, desglose por renglón) tampoco ven el cargo en el renglón; el importe de la orden sí lo incluye.
 const tab=await http.raw(admin,{url:`/api/v1/tablero/ordenes/${f.id}`});assert.equal(tab.status,200,JSON.stringify(tab.body));
 for(const l of tab.body.economy?.price_lines??[])assert.equal(l.line_amount,'100.00');
});
test('M4 dos cargos con trabajos de varios renglones: alta, baja y recotización; la base rechaza cargos que no son los de los asientos',async()=>{
 const f=await ordenLab(2),d=await dto(f.id);
 const a1=await cargo(f.id,admin,context,{expected_revision:d.commercialAccess.commercialRevision,action:'agregar',amount:'30',reason:'Flete SINTÉTICO'});assert.equal(a1.status,200,JSON.stringify(a1.body));
 const a2=await cargo(f.id,admin,context,{expected_revision:(await dto(f.id)).commercialAccess.commercialRevision,action:'agregar',amount:'20.50',reason:'Urgencia de entrega SINTÉTICA'});assert.equal(a2.status,200,JSON.stringify(a2.body));
 const resumen=async()=>(await owner.query(`SELECT q.total::text total,q.manual_charges_total::text cargos,q.quote_revision::text rev,(SELECT sum(total)::text FROM order_quote_works w WHERE (w.laboratory_id,w.order_id,w.quote_revision)=(q.laboratory_id,q.order_id,q.quote_revision)) trabajos
  FROM order_admin a JOIN order_quotes q ON(q.laboratory_id,q.order_id,q.quote_revision)=(a.laboratory_id,a.order_id,a.current_quote_revision) WHERE a.laboratory_id=$1 AND a.order_id=$2`,[config.labId,f.id])).rows[0];
 let r=await resumen();assert.deepEqual({total:r.total,cargos:r.cargos,trabajos:r.trabajos},{total:'250.50',cargos:'50.50',trabajos:'200.00'});
 // Edición que cambia el contenido cotizable (un diente más en cada línea): recotiza con los dos cargos.
 const d2=await dto(f.id);const e=await editar(f,{...d2,cx:context},cuerpoEdicion(f,{...d2,cx:context},{works:f.body.works.map((w,i)=>({...w,work_id:d2.works[i].work_id,lines:w.lines.map(l=>({...l,teeth:[...l.teeth,{tooth:21+i,role:'unidad'}]}))}))}));assert.equal(e.status,200,JSON.stringify(e.body));
 r=await resumen();assert.deepEqual({total:r.total,cargos:r.cargos,trabajos:r.trabajos},{total:'450.50',cargos:'50.50',trabajos:'400.00'});
 // Baja de uno.
 const cot=await http.raw(admin,{url:`${API}/${f.id}/cotizacion`,headers:{'x-order-context':context}}),primero=cot.body.manual_charges.find(g=>g.amount==='30.00');
 const q=await cargo(f.id,admin,context,{expected_revision:(await dto(f.id)).commercialAccess.commercialRevision,action:'quitar',entry_id:primero.entry_id});assert.equal(q.status,200,JSON.stringify(q.body));
 r=await resumen();assert.deepEqual({total:r.total,cargos:r.cargos},{total:'420.50',cargos:'20.50'});
 // La base rechaza una cotización cuya suma de cargos no sea la de los asientos vigentes (COTIZACION_CARGOS_INVALIDOS).
 const c=await owner.connect();try{await c.query('BEGIN');
  // Se vuelve a disparar la comprobación de totales sobre la cotización vigente con una suma de cargos que no es la de los asientos.
  await c.query('ALTER TABLE order_quotes DISABLE TRIGGER immutable_order_quote');
  await c.query('CREATE CONSTRAINT TRIGGER tmp_cargos AFTER UPDATE ON order_quotes DEFERRABLE INITIALLY IMMEDIATE FOR EACH ROW EXECUTE FUNCTION public.capture_check_quote_total()');
  await assert.rejects(c.query('UPDATE order_quotes q SET manual_charges_total=manual_charges_total+1 FROM order_admin a WHERE a.laboratory_id=$1 AND a.order_id=$2 AND (q.laboratory_id,q.order_id,q.quote_revision)=(a.laboratory_id,a.order_id,a.current_quote_revision)',[config.labId,f.id]),/COTIZACION_CARGOS_INVALIDOS/);
 }finally{await c.query('ROLLBACK');c.release();}
});
test('M4 una cotización legado no puede llevar cargos manuales',async()=>{
 const o=(await owner.query("SELECT id FROM orders WHERE laboratory_id=$1 AND capture_schema IS DISTINCT FROM 'captura-v1' ORDER BY id LIMIT 1",[config.labId])).rows[0]?.id;assert.ok(o,'hay una orden del esquema anterior');
 const c=await owner.connect();try{await c.query('BEGIN');
  const q=(await c.query("SELECT (coalesce(max(quote_revision),0)+1)::text rev,(SELECT revision FROM orders WHERE laboratory_id=$1 AND id=$2) orev FROM order_quotes WHERE laboratory_id=$1 AND order_id=$2",[config.labId,o])).rows[0];
  await assert.rejects(c.query("INSERT INTO order_quotes(laboratory_id,order_id,quote_revision,kind,base_order_revision,total,missing_count,manual_charges_total)VALUES($1,$2,$3,'legado',$4,10,0,5)",[config.labId,o,q.rev,q.orev]),/order_quotes_legado_sin_cargos/);
 }finally{await c.query('ROLLBACK');c.release();}
});
test('M4 el cargo manual no necesita renglón: una orden sin renglones cotizables lo suma igual al total',async()=>{
 const items=await nuevosConceptos(1,{incluido:true}),made=await post(API,cuerpo(context,items));assert.equal(made.status,201,JSON.stringify(made.body));
 const id=made.body.order_id,d=await dto(id),r=await cargo(id,admin,context,{expected_revision:d.commercialAccess?.commercialRevision??'0',action:'agregar',amount:'50',reason:'Flete SINTÉTICO'});
 assert.equal(r.status,200,JSON.stringify(r.body));const v=await cotizacionVigente(id);assert.equal(v.total,'50.00');assert.equal(v.missing_count,0);
 const q=await cargo(id,admin,context,{expected_revision:(await dto(id)).commercialAccess.commercialRevision,action:'quitar',entry_id:r.body.entry_id});assert.equal(q.status,200,JSON.stringify(q.body));
 assert.equal((await cotizacionVigente(id)).total,'0.00');
});
test('M4 precio al aceptar: solo para un rubro sin precio de lista (C5); se puede quitar antes de aceptar; después de aceptar es 409',async()=>{
 // Con precio de lista, el servidor rechaza: sería una rebaja por línea.
 const g=await ordenLab(1),dg=await dto(g.id),lg=(await ordenesRevision(g.id)).economy.price_lines[0];
 const cuerpoPrecio=(l,d,extra={})=>({context_id:context,expected_revision:d.commercialAccess.commercialRevision,work_line_key:l.work_line_key,line_kind:l.line_kind,price_key:l.price_key,...extra});
 const rb=await http.post(admin,`${API}/${g.id}/precio-rubro`,cuerpoPrecio(lg,dg,{amount:'10'}),{extraHeaders:{'x-order-context':context}});
 assert.equal(rb.status,422,JSON.stringify(rb.body));assert.equal(rb.body.code??rb.body.error?.code,'PRECIO_DE_LISTA');
 assert.equal((await cotizacionVigente(g.id)).total,'100.00');
 // La base también lo rechaza aunque alguien se salte la ruta.
 const op=randomUUID();
 const c=await owner.connect();try{await c.query('BEGIN');
  await c.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash)VALUES($1,$2,$3,'guardarPrecioRubroCaptura','M4-SQL-SINTETICO')",[config.labId,USERS.admin,op]);
  await assert.rejects(c.query('SELECT capture_guardar_asiento_comercial($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)',[config.labId,USERS.admin,op,'guardarPrecioRubroCaptura',g.id,dg.commercialAccess.commercialRevision,'precio_rubro',randomUUID(),false,'10','x',lg.work_line_key,lg.line_kind,lg.price_key]),/PRECIO_DE_LISTA/);
 }finally{await c.query('ROLLBACK');c.release();}
 // Sin precio de lista: se escribe, se quita y vuelve a quedar sin precio.
 const f=await ordenSinPrecio(),r0=await ordenesRevision(f.id),l=r0.economy.price_lines.find(x=>x.price_status==='sin_precio');
 let d=await dto(f.id);const p=await http.post(admin,`${API}/${f.id}/precio-rubro`,cuerpoPrecio(l,d,{amount:'250'}),{extraHeaders:{'x-order-context':context}});assert.equal(p.status,200,JSON.stringify(p.body));
 assert.equal((await cotizacionVigente(f.id)).total,'250.00');
 d=await dto(f.id);const q=await http.post(admin,`${API}/${f.id}/precio-rubro`,cuerpoPrecio(l,d,{action:'quitar'}),{extraHeaders:{'x-order-context':context}});assert.equal(q.status,200,JSON.stringify(q.body));
 const v=await cotizacionVigente(f.id);assert.equal(v.total,null);assert.ok(v.missing_count>0,'sin el precio de la orden, el rubro vuelve a no tener precio');
 d=await dto(f.id);assert.equal((await http.post(admin,`${API}/${f.id}/precio-rubro`,cuerpoPrecio(l,d,{action:'quitar'}),{extraHeaders:{'x-order-context':context}})).status,404,'ya no hay precio que quitar');
 // Aceptar procede con el precio escrito; con la orden congelada (la deja así el pase a producción) ya no hay cargo ni precio: 409.
 d=await dto(f.id);assert.equal((await http.post(admin,`${API}/${f.id}/precio-rubro`,cuerpoPrecio(l,d,{amount:'250'}),{extraHeaders:{'x-order-context':context}})).status,200);
 assert.equal((await aceptarSimple(f.id)).status,200);
 await owner.query('UPDATE order_admin SET frozen_quote_revision=current_quote_revision,frozen_at=clock_timestamp(),frozen_by=$3,revision=revision+1 WHERE laboratory_id=$1 AND order_id=$2',[config.labId,f.id,USERS.admin]);
 d=await dto(f.id);
 const c1=await cargo(f.id,admin,context,{expected_revision:d.commercialAccess.commercialRevision,action:'agregar',amount:'5',reason:'Tarde SINTÉTICO'});assert.equal(c1.status,409,JSON.stringify(c1.body));assert.equal(c1.body.code??c1.body.error?.code,'PRECIO_CONGELADO');
 const c2=await http.post(admin,`${API}/${f.id}/precio-rubro`,cuerpoPrecio(l,d,{action:'quitar'}),{extraHeaders:{'x-order-context':context}});assert.equal(c2.status,409,JSON.stringify(c2.body));
});
test('M4 quitar un asiento de otro tipo es 404 y la vista previa de montos con el contexto de otro cliente es 403',async()=>{
 const f=await ordenSinPrecio(),r0=await ordenesRevision(f.id),l=r0.economy.price_lines.find(x=>x.price_status==='sin_precio');let d=await dto(f.id);
 const p=await http.post(admin,`${API}/${f.id}/precio-rubro`,{context_id:context,expected_revision:d.commercialAccess.commercialRevision,work_line_key:l.work_line_key,line_kind:l.line_kind,price_key:l.price_key,amount:'250'},{extraHeaders:{'x-order-context':context}});assert.equal(p.status,200,JSON.stringify(p.body));
 d=await dto(f.id);const entry=p.body.entry_id;
 const q=await cargo(f.id,admin,context,{expected_revision:d.commercialAccess.commercialRevision,action:'quitar',entry_id:entry});assert.equal(q.status,404,'un precio escrito no se quita como cargo manual');
 // Contexto de otro cliente: la pantalla manda un cliente que no es el del contexto.
 const otro=(await owner.query('SELECT id FROM customers WHERE laboratory_id=$1 AND id<>$2 ORDER BY id LIMIT 1',[config.labId,customer])).rows[0]?.id;assert.ok(otro,'el laboratorio de ejemplo tiene más de un cliente');
 const items=await nuevosConceptos(1),body={...cuerpo(context,items),customer_id:otro};
 const r=await post(`${API}/montos-previos`,body);assert.equal(r.status,CODIGO_OTRO_CLIENTE,JSON.stringify(r.body));assert.doesNotMatch(JSON.stringify(r.body),/montos|100\.00/);
});
test('M4 cargo manual: validaciones y autoridad',async()=>{
 const f=await ordenLab(1),d=await dto(f.id),base={expected_revision:d.commercialAccess.commercialRevision,action:'agregar'};
 for(const amount of['0','0.00','-5','abc','1.234'])assert.equal((await cargo(f.id,admin,context,{...base,amount,reason:'x SINTÉTICO'})).status,400,`monto ${amount}`);
 assert.equal((await cargo(f.id,admin,context,{...base,amount:'10'})).status,422,'el motivo es obligatorio');
 assert.equal((await cargo(f.id,admin,context,{...base,amount:'10',reason:'  '})).status,422);
 assert.equal((await cargo(f.id,admin,context,{...base,amount:'10',reason:'x',work_line_key:randomUUID()})).status,400,'sin línea ni operación: campo extra rechazado');
 assert.equal((await cargo(f.id,admin,context,{...base,expected_revision:'99',amount:'10',reason:'x SINTÉTICO'})).status,409,'revisión obsoleta');
 const s=await sinEconomia();assert.equal((await cargo(f.id,s,ctxSin,{...base,amount:'10',reason:'x SINTÉTICO'})).status,403);
 assert.equal((await cargo(f.id,portal,ctxA,{...base,amount:'10',reason:'x SINTÉTICO'})).status,403);
 assert.equal((await cotizacionVigente(f.id)).total,'100.00');
});
test('M4 precio al aceptar: se guarda solo en la orden, la lista no cambia y aceptar procede',async()=>{
 const f=await ordenSinPrecio(),r0=await ordenesRevision(f.id);
 assert.ok(r0.economy.price_lines.some(l=>l.price_status==='sin_precio'&&l.work_line_key&&l.price_key),JSON.stringify(r0.economy));
 assert.ok(r0.missing.some(m=>m.code==='ACEPTACION_INCOMPLETA'),'sin precio, aceptar queda bloqueado');
 const bloqueada=await aceptarSimple(f.id);assert.equal(bloqueada.status,409,JSON.stringify(bloqueada.body));
 const linea=r0.economy.price_lines.find(l=>l.price_status==='sin_precio'),d=await dto(f.id);
 const listaAntes=(await owner.query('SELECT count(*)::int n,coalesce(sum(price),0)::text s FROM price_list_items WHERE laboratory_id=$1',[config.labId])).rows[0];
 const p=await http.post(admin,`${API}/${f.id}/precio-rubro`,{context_id:context,expected_revision:d.commercialAccess.commercialRevision,work_line_key:linea.work_line_key,line_kind:linea.line_kind,price_key:linea.price_key,amount:'250'},{extraHeaders:{'x-order-context':context}});
 assert.equal(p.status,200,JSON.stringify(p.body));
 assert.deepEqual((await owner.query('SELECT count(*)::int n,coalesce(sum(price),0)::text s FROM price_list_items WHERE laboratory_id=$1',[config.labId])).rows[0],listaAntes,'la lista de precios no cambia');
 const v=await cotizacionVigente(f.id);assert.equal(v.total,'250.00');assert.equal(v.missing_count,0);
 const linea2=(await owner.query("SELECT unit_price::text u,price_origin,price_status FROM order_price_lines WHERE laboratory_id=$1 AND order_id=$2 AND quote_revision=$3",[config.labId,f.id,v.rev])).rows[0];
 assert.deepEqual(linea2,{u:'250.00',price_origin:'orden',price_status:'con_precio'});
 const motivo=(await owner.query("SELECT reason FROM capture_order_commercial_entries WHERE laboratory_id=$1 AND order_id=$2 AND kind='precio_rubro'",[config.labId,f.id])).rows[0].reason;assert.equal(motivo,'Precio capturado al aceptar');
 const r1=await ordenesRevision(f.id);assert.ok(!r1.missing.some(m=>['ACEPTACION_INCOMPLETA','PRECIOS_PENDIENTES'].includes(m.code)),JSON.stringify(r1.missing));
 const ok=await aceptarSimple(f.id);assert.equal(ok.status,200,JSON.stringify(ok.body));
 assert.ok((await owner.query("SELECT 1 FROM audit_entries WHERE laboratory_id=$1 AND entity_id=$2 AND action='precio_rubro_capturado'",[config.labId,f.id])).rowCount>=1,'queda en la bitácora');
 // Otra orden con el mismo concepto sigue sin precio: el precio es solo de la orden.
 const g=await ordenSinPrecio();const gq=await owner.query('SELECT count(*)::int n FROM capture_order_commercial_entries WHERE laboratory_id=$1 AND order_id=$2',[config.labId,g.id]);assert.equal(gq.rows[0].n,0);
});
test('M4 precio al aceptar: sin economía no se puede y la aceptación sigue bloqueada con mensaje claro; precio cero y línea ajena se rechazan',async()=>{
 const f=await ordenSinPrecio(),r0=await ordenesRevision(f.id),linea=r0.economy.price_lines.find(l=>l.price_status==='sin_precio'),d=await dto(f.id);
 const cuerpoPrecio=extra=>({expected_revision:d.commercialAccess.commercialRevision,work_line_key:linea.work_line_key,line_kind:linea.line_kind,price_key:linea.price_key,amount:'250',...extra});
 const s=await sinEconomia();
 const sin=await http.post(s,`${API}/${f.id}/precio-rubro`,{context_id:ctxSin,...cuerpoPrecio()},{extraHeaders:{'x-order-context':ctxSin}});assert.equal(sin.status,403,JSON.stringify(sin.body));
 const cl=await http.post(portal,`${API}/${f.id}/precio-rubro`,{context_id:ctxA,...cuerpoPrecio()},{extraHeaders:{'x-order-context':ctxA}});assert.equal(cl.status,403);
 for(const amount of['0','0.00','-1','x'])assert.equal((await http.post(admin,`${API}/${f.id}/precio-rubro`,{context_id:context,...cuerpoPrecio({amount})},{extraHeaders:{'x-order-context':context}})).status,400,`precio ${amount}`);
 const ajena=await http.post(admin,`${API}/${f.id}/precio-rubro`,{context_id:context,...cuerpoPrecio({work_line_key:randomUUID()})},{extraHeaders:{'x-order-context':context}});assert.equal(ajena.status,422,JSON.stringify(ajena.body));
 assert.equal((await owner.query('SELECT count(*)::int n FROM capture_order_commercial_entries WHERE laboratory_id=$1 AND order_id=$2',[config.labId,f.id])).rows[0].n,0);
 // Quien acepta sin economía ve el aviso de que falta el precio (R-102) y no se acepta.
 const acept=await aceptarSimple(f.id,await sinEconomia(),ctxSin);assert.equal(acept.status,409,JSON.stringify(acept.body));
 assert.match(JSON.stringify(acept.body),/precio/i);
});
