import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {capturarConfiguracion,restaurarConfiguracion,instalarCalendarioSintetico} from './captura-configuracion-fixture.js';
import {config,owner,USERS,nuevaApp,cliente,sesion} from './helpers.js';

let app,http,admin,portal,recepcion,coordinacion,context,clinicContext,receptionContext,coordContext,customer,dentist,list,item,configuracionPrevia,portalPrevia;
const base='/api/v1/captura/ordenes';
const post=(path,body)=>http.post(admin,path,body,{extraHeaders:{'x-order-context':context}});
const read=async id=>{const r=await http.raw(admin,{url:`${base}/${id}`,headers:{'x-order-context':context}});assert.equal(r.status,200,JSON.stringify(r.body));return r.body;};
const count=async(table,id,where='')=>(await owner.query(`SELECT count(*)::int AS n FROM ${table} WHERE laboratory_id=$1 AND order_id=$2 ${where}`,[config.labId,id])).rows[0].n;

before(async()=>{
 configuracionPrevia=await capturarConfiguracion(owner,config.labId,['comercial.precios','comercial.descuento_dentista','clientes.estados','finanzas.credito','ordenes.duplicados','laboratorio.calendario']);await instalarCalendarioSintetico(owner,config.labId,USERS.admin);
 app=await nuevaApp({dispatcher:false});http=cliente(app);admin=await sesion('admin');portal=await sesion('logistica');recepcion=await sesion('recepcion');coordinacion=await sesion('coordinador');
 const c=await owner.connect();try{await c.query('BEGIN');
  const source=(await c.query("SELECT cd.customer_id,cd.dentist_id,cp.status FROM customer_dentists cd JOIN customer_profiles cp USING(laboratory_id,customer_id) WHERE cd.laboratory_id=$1 AND cp.code='CLN-001' AND cd.active ORDER BY cd.dentist_id LIMIT 1",[config.labId])).rows[0];assert.ok(source);({customer_id:customer,dentist_id:dentist}=source);
  context=randomUUID();clinicContext=randomUUID();receptionContext=randomUUID();coordContext=randomUUID();await c.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,capture_duty)VALUES($1,$2,$3,'lab_staff',$4,'reception')",[config.labId,context,USERS.admin,customer]);
  await c.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,capture_duty)VALUES($1,$2,$3,'lab_staff',$4,'reception')",[config.labId,coordContext,USERS.coordinador,customer]);
  await c.query("INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,'orders.read')",[config.labId,coordContext]);
  await c.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,capture_duty)VALUES($1,$2,$3,'lab_staff',$4,'reception')",[config.labId,receptionContext,USERS.recepcion,customer]);
  await c.query("INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,'orders.read')",[config.labId,receptionContext]);
  await c.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id)VALUES($1,$2,$3,'clinic_admin',$4)",[config.labId,clinicContext,USERS.logistica,customer]);
  for(const permission of ['orders.read','orders.create','orders.economy.read'])await c.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,$3)',[config.labId,context,permission]);
  await c.query("INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,'orders.read')",[config.labId,clinicContext]);
  list=(await c.query('SELECT coalesce(cp.price_list_id,(SELECT id FROM price_lists WHERE laboratory_id=$1 AND is_default AND active LIMIT 1)) AS id FROM customer_profiles cp WHERE laboratory_id=$1 AND customer_id=$2',[config.labId,customer])).rows[0]?.id;assert.ok(list);
  item=randomUUID();await c.query("INSERT INTO catalog_items(laboratory_id,id,category)VALUES($1,$2,'fija')",[config.labId,item]);
  await c.query("INSERT INTO catalog_item_versions(laboratory_id,item_id,version,display_name,unit,details_schema_version,synthetic,enabled,concept_class,search_key,charge_unit,material_mode,restoration_kind,business_days)VALUES($1,$2,1,'Corona revisión SINTÉTICA','pieza','sin-detalles-v1',true,true,'principal','corona-revision-sintetica','pieza','no_aplica','definitiva',0)",[config.labId,item]);
  await c.query("INSERT INTO catalog_item_version_roles(laboratory_id,item_id,version,role,admits_normal,admits_ausente,admits_implante)VALUES($1,$2,1,'unidad',true,false,false)",[config.labId,item]);
  await c.query("INSERT INTO price_list_items(laboratory_id,price_list_id,catalog_item_id,price_key,price)VALUES($1,$2,$3,'unico',100)",[config.labId,list,item]);
  const op=randomUUID();await c.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash)VALUES($1,$2,$3,'guardarConfiguracion','revision-dos-trabajos-SINTETICO')",[config.labId,USERS.admin,op]);
  for(const [scope,patch] of [['comercial.precios',{redondeo:'ninguno',mostrar_iva_incluido:false}],['comercial.descuento_dentista',{activo:false,aplica_sobre_precio_especial:false,tope_pct:'100'}],['ordenes.duplicados',{valor:24,unidad:'horas'}],['finanzas.credito',{bloquear_con_vencido:false,dias_credito_default:30}],['clientes.estados',{[source.status]:{bloquea_aprobacion:false,descripcion:'Estado SINTÉTICO'}}]]){
   const current=(await c.query('SELECT v.payload FROM settings_current s JOIN settings_versions v ON(v.laboratory_id,v.scope,v.revision)=(s.laboratory_id,s.scope,s.revision)WHERE s.laboratory_id=$1 AND s.scope=$2',[config.labId,scope])).rows[0]?.payload??{};
   const rev=(await c.query('SELECT(coalesce(max(revision),0)+1)::text AS revision FROM settings_versions WHERE laboratory_id=$1 AND scope=$2',[config.labId,scope])).rows[0].revision;
   await c.query('INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason)VALUES($1,$2,$3,$4,$5,$6,$7)',[config.labId,scope,rev,JSON.stringify({...current,...patch}),USERS.admin,op,'Ensayo SINTÉTICO de revisión']);
   await c.query('INSERT INTO settings_current(laboratory_id,scope,revision)VALUES($1,$2,$3)ON CONFLICT(laboratory_id,scope)DO UPDATE SET revision=excluded.revision',[config.labId,scope,rev]);
  }
  await c.query("UPDATE operations SET status='confirmed',http_status=200,result='{}' WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3",[config.labId,USERS.admin,op]);await c.query('COMMIT');
 }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
 portalPrevia=(await owner.query('SELECT who_creates_orders,who_approves_charges,visibility,capture_confirmed_at,clinic_approves_orders,budget_visibility,budget_user_id FROM customer_portal_settings WHERE laboratory_id=$1 AND customer_id=$2',[config.labId,customer])).rows[0];
 const revision=(await owner.query('SELECT revision::text FROM customer_portal_settings WHERE laboratory_id=$1 AND customer_id=$2',[config.labId,customer])).rows[0]?.revision??'0';
 const policy=await http.post(admin,`/api/v1/captura/clientes/${customer}/politicas`,{who_creates_orders:'ambos',clinic_approves_orders:false,visibility:['ordenes'],budget_visibility:'todos',budget_user_id:null,branch_required:false,expected_revision:revision,reason:'Portal de revisión doble SINTÉTICO'});
 assert.equal(policy.status,200,JSON.stringify(policy.body));
});
after(async()=>{try{
 if(portalPrevia)await owner.query(`UPDATE customer_portal_settings SET who_creates_orders=$3,who_approves_charges=$4,visibility=$5,capture_confirmed_at=$6,clinic_approves_orders=$7,budget_visibility=$8,budget_user_id=$9,revision=revision+1 WHERE laboratory_id=$1 AND customer_id=$2`,[config.labId,customer,portalPrevia.who_creates_orders,portalPrevia.who_approves_charges,portalPrevia.visibility,portalPrevia.capture_confirmed_at,portalPrevia.clinic_approves_orders,portalPrevia.budget_visibility,portalPrevia.budget_user_id]);
 if(clinicContext)await owner.query('UPDATE order_contexts SET active=false WHERE laboratory_id=$1 AND id=$2',[config.labId,clinicContext]);
 await restaurarConfiguracion(owner,config.labId,USERS.admin,configuracionPrevia??[]);
}finally{await app?.close();await owner.end();}});

async function fixture(){
 const dates=(await owner.query("SELECT ((clock_timestamp() AT TIME ZONE $1)::date+7)::text AS first,((clock_timestamp() AT TIME ZONE $1)::date+8)::text AS second",[config.laboratoryTimezone])).rows[0];
 const body={contract_version:'2',context_id:context,customer_id:customer,header:{patient_reference:'Revisión doble SINTÉTICA '+randomUUID(),requesting_dentist_id:dentist,dentition:'adulta',received_at:null,requested_due_date:dates.first,instructions:null},sent_items:[],tooth_states:[],works:[11,12].map((tooth,i)=>({client_work_key:randomUUID(),catalog_item_id:item,catalog_item_version:'1',quantity:'1',description:`Trabajo SINTÉTICO ${i+1}`,instructions:null,urgent:false,requested_due_date:i?dates.second:null,lines:[{line_no:1,line_key:randomUUID(),catalog_item_id:item,catalog_item_version:'1',restoration_kind:'definitiva',arch:'superior',teeth:[{tooth,role:'unidad'}],connectors:[]}]}))};
 const created=await post(base,body);assert.equal(created.status,201,JSON.stringify(created.body));const id=created.body.order_id;
 const scan=await post(`${base}/${id}/escaneos`,{context_id:context,url:'https://example.com/revision-doble-sintetica',replaces_link_id:null});assert.equal(scan.status,201,JSON.stringify(scan.body));
 let state=await read(id);const quoted=await post(`${base}/${id}/cotizacion`,{context_id:context,expected_revision:state.admin_revision,kind:'guardada',reason:null});assert.equal(quoted.status,201,JSON.stringify(quoted.body));assert.equal(quoted.body.total,'200.00');
 state=await read(id);const scanIds=(await owner.query('SELECT id FROM order_scan_links WHERE laboratory_id=$1 AND order_id=$2 AND withdrawn_at IS NULL',[config.labId,id])).rows.map(row=>row.id);
 const sent=await post(`${base}/${id}/enviar`,{context_id:context,expected_revision:state.revision,attachment_ids:[],scan_link_ids:scanIds});assert.equal(sent.status,200,JSON.stringify(sent.body));
 return {id,dates,quote:quoted.body.quote_revision,state:await read(id)};
}
const acceptance=(f,works=f.state.works)=>({context_id:context,expected_revision:f.state.admin_revision,expected_order_revision:f.state.revision,quote_revision:f.quote,priority:'normal',site_id:null,observations:null,commitments:works.map((w,i)=>({work_id:w.work_id,committed_due_date:i?f.dates.second:f.dates.first,requested_due_date_response:'aceptada',reason_code:'otro',reason:'Compromiso SINTÉTICO sin recepción'}))});

test('CA-015/016 L4/L5: Coordinación acepta y devuelve con su propio permiso de revisión',async()=>{
 const first=await fixture(),accepted=await http.post(coordinacion,`${base}/${first.id}/aceptacion`,
  {...acceptance(first),context_id:coordContext},{extraHeaders:{'x-order-context':coordContext}});
 assert.equal(accepted.status,200,JSON.stringify(accepted.body));
 const acceptedReview=(await owner.query('SELECT actor_id,outcome FROM order_reviews WHERE laboratory_id=$1 AND id=$2',
  [config.labId,accepted.body.review_id])).rows[0];
 assert.deepEqual(acceptedReview,{actor_id:USERS.coordinador,outcome:'conforme'});
 const second=await fixture(),returned=await http.post(coordinacion,`${base}/${second.id}/devolucion`,{
  context_id:coordContext,expected_revision:second.state.admin_revision,expected_order_revision:second.state.revision,
  observations:'Corrección solicitada por Coordinación SINTÉTICA'},
  {extraHeaders:{'x-order-context':coordContext}});
 assert.equal(returned.status,200,JSON.stringify(returned.body));
 const returnedReview=(await owner.query('SELECT actor_id,outcome FROM order_reviews WHERE laboratory_id=$1 AND id=$2',
  [config.labId,returned.body.review_id])).rows[0];
 assert.deepEqual(returnedReview,{actor_id:USERS.coordinador,outcome:'requiere_correccion'});
});

test('CA170/207: dos trabajos conservan fechas deseadas, compromisos y revisiones; aceptación emite un evento',async()=>{
 const f=await fixture(),payload=acceptance(f);
 const receptionView=await http.raw(recepcion,{url:`${base}/${f.id}`,headers:{'x-order-context':receptionContext}});assert.equal(receptionView.status,200,JSON.stringify(receptionView.body));
 const deniedReception=await http.post(recepcion,`${base}/${f.id}/aceptacion`,{...payload,context_id:receptionContext},{extraHeaders:{'x-order-context':receptionContext}});
 assert.equal(deniedReception.status,403,JSON.stringify(deniedReception.body));assert.equal(deniedReception.body.code,'NO_AUTORIZADO');assert.ok(!('order_id' in deniedReception.body));assert.equal(await count('order_reviews',f.id),0);
 const denied=await http.post(portal,`${base}/${f.id}/aceptacion`,{...payload,context_id:clinicContext},{extraHeaders:{'x-order-context':clinicContext}});assert.equal(denied.status,403);
 const accepted=await post(`${base}/${f.id}/aceptacion`,payload);assert.equal(accepted.status,200,JSON.stringify(accepted.body));
 const review=(await owner.query("SELECT outcome,actor_id,reviewed_order_revision::text,reviewed_header_revision::text,quote_revision::text FROM order_reviews WHERE laboratory_id=$1 AND id=$2",[config.labId,accepted.body.review_id])).rows[0];assert.deepEqual([review.outcome,review.actor_id,review.reviewed_order_revision,review.reviewed_header_revision,review.quote_revision],['conforme',USERS.admin,f.state.revision,f.state.header_revision,f.quote]);
 const rows=(await owner.query('SELECT work_id,work_revision::text,committed_due_date::text,requested_due_date::text,requested_due_date_response FROM order_review_works WHERE laboratory_id=$1 AND review_id=$2 ORDER BY work_id',[config.labId,accepted.body.review_id])).rows;assert.equal(rows.length,2);
 for(let i=0;i<2;i++){const row=rows.find(x=>x.work_id===f.state.works[i].work_id);assert.ok(row);assert.equal(row.work_revision,f.state.works[i].work_revision);assert.equal(row.committed_due_date,i?f.dates.second:f.dates.first);assert.equal(row.requested_due_date,row.committed_due_date);assert.equal(row.requested_due_date_response,'aceptada');}
 assert.equal(await count('order_events',f.id,"AND type='pedido_aceptado'"),1);
 assert.equal(await count('business_events',f.id,"AND type='orden_enviada'"),1);
 const notices=(await owner.query("SELECT id,kind,body FROM notifications WHERE laboratory_id=$1 AND entity='orden' AND entity_id=$2 AND audience_user_id=$3",[config.labId,f.id,USERS.logistica])).rows;
 assert.equal(notices.length,1,'CA170 exige un solo aviso a la clínica para los dos trabajos');
 assert.equal(notices[0].kind,'captura.pedido_aceptado');
 assert.match(notices[0].body,/Trabajo 1: Trabajo SINTÉTICO 1/);
 assert.match(notices[0].body,/Trabajo 2: Trabajo SINTÉTICO 2/);
 const visible=await http.get(portal,'/api/v1/avisos');
 assert.equal(visible.status,200,JSON.stringify(visible.body));
 assert.ok(visible.body.items.some(n=>n.id===notices[0].id));
 const history=await http.raw(portal,{url:`${base}/${f.id}/historia`,headers:{'x-order-context':clinicContext}});
 assert.equal(history.status,200,JSON.stringify(history.body));
 const acceptedEvent=history.body.items.find(x=>x.type==='pedido_aceptado');assert.ok(acceptedEvent,JSON.stringify(history.body));
 assert.equal(acceptedEvent.commitments.length,2);
 assert.equal(await count('production_units',f.id),0);
 const again=await post(`${base}/${f.id}/aceptacion`,{...payload,expected_revision:accepted.body.revision});assert.equal(again.status,409);assert.equal(again.body.code,'YA_APROBADA');
 const old=await post(`${base}/${f.id}/aceptacion`,payload);assert.equal(old.status,409);assert.equal(old.body.code,'REVISION_CAMBIO');
});

test('CA215: Historia filtra eventos internos e importes del personal; el laboratorio ve títulos viejos',async()=>{
 const f=await fixture(),user=randomUUID(),staffContext=randomUUID();
 await owner.query('INSERT INTO users(laboratory_id,id,display_name)VALUES($1,$2,$3)',[config.labId,user,'Personal Historia SINTÉTICA']);
 await owner.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id)VALUES($1,$2,$3,'clinic_staff',$4)",[config.labId,staffContext,user,customer]);
 await owner.query("INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,'orders.read')",[config.labId,staffContext]);
 const staff=await sesion(user),events=[
  ['nota_creada','Nota interna SINTÉTICA'],['exportacion_exocad','Exportación interna SINTÉTICA'],
  ['duplicado_bloqueado','Duplicado interno SINTÉTICO'],['cotizacion_guardada','Cotización privada SINTÉTICA'],
  ['orden_enviada','Orden recibida para revisión'],['trabajo_cancelado','Trabajo cancelado SINTÉTICO']];
 for(const [type,title]of events)await owner.query('INSERT INTO order_events(laboratory_id,id,order_id,actor_id,type,title,detail,data)VALUES($1,$2,$3,$4,$5,$6,$7,$8)',[config.labId,randomUUID(),f.id,USERS.admin,type,title,type==='trabajo_cancelado'?'Motivo clínico SINTÉTICO':null,{internal_note:'Secreto SINTÉTICO'}]);
 const url=`${base}/${f.id}/historia`,readFor=(session,selected)=>http.raw(session,{url,headers:{'x-order-context':selected}});
 const hidden=await readFor(staff,staffContext);assert.equal(hidden.status,200,JSON.stringify(hidden.body));
 assert.ok(hidden.body.items.some(e=>e.type==='orden_registrada'),'el envío del laboratorio debe aparecer en la historia clínica');
 assert.ok(hidden.body.items.every(e=>!['nota_creada','exportacion_exocad','duplicado_bloqueado','cotizacion_guardada','orden_enviada'].includes(e.type)));
 assert.ok(hidden.body.items.every(e=>e.data===undefined));
 const cancelled=hidden.body.items.find(e=>e.type==='trabajo_cancelado');assert.ok(cancelled,JSON.stringify(hidden.body));
 assert.equal(cancelled.title,'Trabajo cancelado');assert.equal(cancelled.detail,'Motivo clínico SINTÉTICO');
 assert.ok(!JSON.stringify(cancelled).includes('Secreto SINTÉTICO'));
 const lab=await readFor(admin,context);assert.equal(lab.status,200,JSON.stringify(lab.body));
 for(const [type,title]of events)assert.ok(lab.body.items.some(e=>e.type===type&&e.title===title),type);
 await owner.query('UPDATE order_contexts SET active=false WHERE laboratory_id=$1 AND id=$2',[config.labId,staffContext]);
 const revoked=await readFor(staff,staffContext);assert.equal(revoked.status,403);
});

test('CA216: el laboratorio apaga solo el aviso de aceptación; la aceptación persiste',async()=>{
 const f=await fixture(),rule=(await owner.query("SELECT panel,email FROM notification_rules WHERE laboratory_id=$1 AND kind='captura.pedido_aceptado'",[config.labId])).rows[0];
 assert.ok(rule);assert.equal(rule.email,false);
 await owner.query("UPDATE notification_rules SET panel=false,revision=revision+1 WHERE laboratory_id=$1 AND kind='captura.pedido_aceptado'",[config.labId]);
 try{
  const accepted=await post(`${base}/${f.id}/aceptacion`,acceptance(f));assert.equal(accepted.status,200,JSON.stringify(accepted.body));
  assert.equal(await count('order_events',f.id,"AND type='pedido_aceptado'"),1);
  const notices=(await owner.query("SELECT id FROM notifications WHERE laboratory_id=$1 AND entity_id=$2 AND kind='captura.pedido_aceptado'",[config.labId,f.id])).rows;
  assert.equal(notices.length,0);
 }finally{await owner.query("UPDATE notification_rules SET panel=$2,revision=revision+1 WHERE laboratory_id=$1 AND kind='captura.pedido_aceptado'",[config.labId,rule.panel]);}
});

test('CA171: faltantes de los dos trabajos se informan juntos y no se escribe aceptación parcial',async()=>{
 const f=await fixture(),payload=acceptance(f,[f.state.works[0]]),before=await read(f.id);
 const incomplete=await post(`${base}/${f.id}/aceptacion`,payload);assert.equal(incomplete.status,409,JSON.stringify(incomplete.body));assert.equal(incomplete.body.code,'ACEPTACION_INCOMPLETA');assert.ok(incomplete.body.acceptance_errors?.some(x=>x.code==='COMPROMISOS_INCOMPLETOS'),JSON.stringify(incomplete.body));
 const afterState=await read(f.id);assert.equal(afterState.admin_revision,before.admin_revision);assert.equal(afterState.cycle.review_status,'en_revision');assert.equal(await count('order_reviews',f.id,"AND outcome='conforme'"),0);assert.equal(await count('business_events',f.id,"AND type='orden_enviada'"),0);
});

test('CA169: devolución general requiere observaciones y conserva la revisión de dos trabajos',async()=>{
 const f=await fixture(),baseBody={context_id:context,expected_revision:f.state.admin_revision,expected_order_revision:f.state.revision};
 const denied=await http.post(recepcion,`${base}/${f.id}/devolucion`,{...baseBody,context_id:receptionContext,observations:'Devolver SINTÉTICO'},{extraHeaders:{'x-order-context':receptionContext}});
 assert.equal(denied.status,403,JSON.stringify(denied.body));assert.equal(denied.body.code,'NO_AUTORIZADO');assert.ok(!('order_id' in denied.body));assert.equal(await count('order_reviews',f.id),0);
 const invalid=await post(`${base}/${f.id}/devolucion`,{...baseBody,observations:''});assert.equal(invalid.status,422,JSON.stringify(invalid.body));assert.equal(invalid.body.code,'CAMPO_OBLIGATORIO');
 assert.equal(await count('order_reviews',f.id),0);
 const returned=await post(`${base}/${f.id}/devolucion`,{...baseBody,observations:'Corregir segundo trabajo SINTÉTICO'});assert.equal(returned.status,200,JSON.stringify(returned.body));
 const review=(await owner.query('SELECT outcome,observations,reviewed_order_revision::text FROM order_reviews WHERE laboratory_id=$1 AND id=$2',[config.labId,returned.body.review_id])).rows[0];assert.deepEqual([review.outcome,review.observations,review.reviewed_order_revision],['requiere_correccion','Corregir segundo trabajo SINTÉTICO',f.state.revision]);
 assert.equal((await read(f.id)).cycle.review_status,'requiere_correccion');
});

test('CA169: devolución marca solo el trabajo pedido, rechaza uno ajeno y permite corregir sin tocar el otro',async()=>{
 const f=await fixture(),foreign=await fixture(),second=f.state.works[1],first=f.state.works[0];
 const body={context_id:context,expected_revision:f.state.admin_revision,expected_order_revision:f.state.revision,
  observations:'Corregir únicamente el segundo trabajo SINTÉTICO',flagged_works:[{work_id:second.work_id,return_note:'Ajustar descripción del segundo trabajo SINTÉTICO'}]};
 const alien=await post(`${base}/${f.id}/devolucion`,{...body,flagged_works:[{work_id:foreign.state.works[0].work_id,return_note:null}]});
 assert.equal(alien.status,422,JSON.stringify(alien.body));assert.equal(alien.body.code,'TRABAJO_AJENO');
 assert.equal(await count('order_reviews',f.id),0);assert.equal((await read(f.id)).cycle.review_status,'en_revision');
 const returned=await post(`${base}/${f.id}/devolucion`,body);assert.equal(returned.status,200,JSON.stringify(returned.body));
 const rows=(await owner.query('SELECT work_id,work_revision::text,committed_due_date,flagged_in_return,return_note FROM order_review_works WHERE laboratory_id=$1 AND review_id=$2',[config.labId,returned.body.review_id])).rows;
 assert.deepEqual(rows,[{work_id:second.work_id,work_revision:second.work_revision,committed_due_date:null,flagged_in_return:true,return_note:'Ajustar descripción del segundo trabajo SINTÉTICO'}]);
 const current=await read(f.id);assert.equal(current.return_review.observations,body.observations);assert.deepEqual(current.return_review.flagged_works,[{work_id:second.work_id,return_note:body.flagged_works[0].return_note}]);
 const portalView=await http.raw(portal,{url:`${base}/${f.id}`,headers:{'x-order-context':clinicContext}});assert.equal(portalView.status,200,JSON.stringify(portalView.body));assert.equal(portalView.body.return_review.flagged_works[0].work_id,second.work_id);
 const edit={contract_version:'2',context_id:context,customer_id:current.customer_id,expected_revision:current.revision,reason:'Se ajustó el segundo trabajo SINTÉTICO',
  header:{patient_reference:current.header.patient_reference,requesting_dentist_id:current.header.requesting_dentist_id,dentition:current.header.dentition,received_at:current.header.received_at,requested_due_date:current.header.requested_due_date,instructions:current.header.instructions},
  tooth_states:current.tooth_states,works:current.works.map(w=>({client_work_key:w.work_id,work_id:w.work_id,catalog_item_id:w.catalog_item_id,catalog_item_version:w.catalog_item_version,quantity:w.quantity,
   description:w.work_id===second.work_id?'Trabajo segundo corregido SINTÉTICO':w.description,instructions:w.instructions,urgent:w.urgent,requested_due_date:w.requested_due_date,lines:w.lines}))};
 const corrected=await post(`${base}/${f.id}/edicion`,{edit,expected_admin_revision:current.admin_revision,reenviar:true,quote_reference:null,acceptance_commitments:[]});assert.equal(corrected.status,200,JSON.stringify(corrected.body));
 const afterState=await read(f.id);assert.equal(afterState.cycle.review_status,'en_revision');assert.equal(afterState.works.find(w=>w.work_id===first.work_id).work_revision,first.work_revision);assert.equal(afterState.works.find(w=>w.work_id===second.work_id).work_revision,String(BigInt(second.work_revision)+1n));
 assert.equal(afterState.return_review,null);
 const history=await http.raw(portal,{url:`${base}/${f.id}/historia`,headers:{'x-order-context':clinicContext}});assert.equal(history.status,200,JSON.stringify(history.body));
 const editEvent=history.body.items.find(e=>e.type==='orden_corregida');assert.ok(editEvent,JSON.stringify(history.body));
 assert.ok(editEvent.changes.some(change=>change.field==='Descripción'&&change.before==='Trabajo SINTÉTICO 2'&&change.after==='Trabajo segundo corregido SINTÉTICO'));
 assert.ok(!editEvent.changes.some(change=>change.before==='Trabajo SINTÉTICO 1'));
});
