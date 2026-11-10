import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {capturarConfiguracion,restaurarConfiguracion,instalarCalendarioSintetico} from './captura-configuracion-fixture.js';
import {config,owner,USERS,nuevaApp,cliente,sesion} from './helpers.js';

let app,http,admin,portal,sender,dentistUser,outsider,context,clinicContext,senderContext,dentistContext,outsiderContext,customer,dentist,list,item,configuracionPrevia,portalPrevia;
const base='/api/v1/captura/ordenes';
const post=(path,body)=>http.post(admin,path,body,{extraHeaders:{'x-order-context':context}});
const read=async id=>{const r=await http.raw(admin,{url:`${base}/${id}`,headers:{'x-order-context':context}});assert.equal(r.status,200,JSON.stringify(r.body));return r.body;};
const count=async(table,id,where='')=>(await owner.query(`SELECT count(*)::int AS n FROM ${table} WHERE laboratory_id=$1 AND order_id=$2 ${where}`,[config.labId,id])).rows[0].n;

before(async()=>{
 configuracionPrevia=await capturarConfiguracion(owner,config.labId,['comercial.precios','comercial.descuento_dentista','clientes.estados','finanzas.credito','ordenes.duplicados','laboratorio.calendario']);await instalarCalendarioSintetico(owner,config.labId,USERS.admin);
 app=await nuevaApp({dispatcher:false});http=cliente(app);admin=await sesion('admin');portal=await sesion('logistica');
 const c=await owner.connect();try{await c.query('BEGIN');
  const source=(await c.query("SELECT cd.customer_id,cd.dentist_id,cp.status FROM customer_dentists cd JOIN customer_profiles cp USING(laboratory_id,customer_id) WHERE cd.laboratory_id=$1 AND cp.code='CLN-001' AND cd.active ORDER BY cd.dentist_id LIMIT 1",[config.labId])).rows[0];assert.ok(source);({customer_id:customer,dentist_id:dentist}=source);
  context=randomUUID();clinicContext=randomUUID();await c.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,capture_duty)VALUES($1,$2,$3,'lab_staff',$4,'reception')",[config.labId,context,USERS.admin,customer]);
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
 const created=[];
 for(const [label,kind] of [['Capturista CA216 SINTÉTICA','clinic_staff'],['Dentista CA216 SINTÉTICO','clinic_dentist'],['Ajena CA216 SINTÉTICA','clinic_staff']]){
  const userId=randomUUID(),ctxId=randomUUID();
  await owner.query('INSERT INTO users(laboratory_id,id,display_name)VALUES($1,$2,$3)',[config.labId,userId,label]);
  await owner.query('INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,dentist_id)VALUES($1,$2,$3,$4,$5,$6)',[config.labId,ctxId,userId,kind,customer,kind==='clinic_dentist'?dentist:null]);
  for(const permission of kind==='clinic_dentist'?['orders.read']:['orders.read','orders.create'])await owner.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,$3)',[config.labId,ctxId,permission]);
  created.push({user:await sesion(userId),context:ctxId});
 }
 [{user:sender,context:senderContext},{user:dentistUser,context:dentistContext},{user:outsider,context:outsiderContext}]=created;
});
after(async()=>{try{
 if(portalPrevia)await owner.query(`UPDATE customer_portal_settings SET who_creates_orders=$3,who_approves_charges=$4,visibility=$5,capture_confirmed_at=$6,clinic_approves_orders=$7,budget_visibility=$8,budget_user_id=$9,revision=revision+1 WHERE laboratory_id=$1 AND customer_id=$2`,[config.labId,customer,portalPrevia.who_creates_orders,portalPrevia.who_approves_charges,portalPrevia.visibility,portalPrevia.capture_confirmed_at,portalPrevia.clinic_approves_orders,portalPrevia.budget_visibility,portalPrevia.budget_user_id]);
 if(clinicContext)await owner.query('UPDATE order_contexts SET active=false WHERE laboratory_id=$1 AND id=$2',[config.labId,clinicContext]);
 await restaurarConfiguracion(owner,config.labId,USERS.admin,configuracionPrevia??[]);
}finally{await app?.close();await owner.end();}});

async function fixture(){
 const dates=(await owner.query("SELECT ((clock_timestamp() AT TIME ZONE $1)::date+7)::text AS first,((clock_timestamp() AT TIME ZONE $1)::date+8)::text AS second",[config.laboratoryTimezone])).rows[0];
 const body={contract_version:'2',context_id:context,customer_id:customer,header:{patient_reference:'Revisión doble SINTÉTICA '+randomUUID(),requesting_dentist_id:dentist,dentition:'adulta',received_at:null,requested_due_date:dates.first,instructions:null},sent_items:[],tooth_states:[],works:[11,12].map((tooth,i)=>({client_work_key:randomUUID(),catalog_item_id:item,catalog_item_version:'1',quantity:'1',description:`Trabajo SINTÉTICO ${i+1}`,instructions:null,urgent:false,requested_due_date:i?dates.second:null,lines:[{line_no:1,line_key:randomUUID(),catalog_item_id:item,catalog_item_version:'1',restoration_kind:'definitiva',arch:'superior',teeth:[{tooth,role:'unidad'}],connectors:[]}]}))};
 const created=await http.post(sender,base,{...body,context_id:senderContext},{extraHeaders:{'x-order-context':senderContext}});assert.equal(created.status,201,JSON.stringify(created.body));const id=created.body.order_id;
 const scan=await http.post(sender,`${base}/${id}/escaneos`,{context_id:senderContext,url:'https://example.com/revision-doble-sintetica',replaces_link_id:null},{extraHeaders:{'x-order-context':senderContext}});assert.equal(scan.status,201,JSON.stringify(scan.body));
 const own=await http.raw(sender,{url:`${base}/${id}`,headers:{'x-order-context':senderContext}});assert.equal(own.status,200,JSON.stringify(own.body));
 const sent=await http.post(sender,`${base}/${id}/enviar`,{context_id:senderContext,expected_revision:own.body.revision,attachment_ids:[],scan_link_ids:[scan.body.link_id]},{extraHeaders:{'x-order-context':senderContext}});assert.equal(sent.status,200,JSON.stringify(sent.body));
 const state=await read(id),quoted=await post(`${base}/${id}/cotizacion`,{context_id:context,expected_revision:state.admin_revision,kind:'guardada',reason:null});assert.equal(quoted.status,201,JSON.stringify(quoted.body));assert.equal(quoted.body.total,'200.00');
 return {id,dates,quote:quoted.body.quote_revision,state:await read(id)};
}
const acceptance=(f,works=f.state.works)=>({context_id:context,expected_revision:f.state.admin_revision,expected_order_revision:f.state.revision,quote_revision:f.quote,priority:'normal',site_id:null,observations:null,commitments:works.map((w,i)=>({work_id:w.work_id,committed_due_date:i?f.dates.second:f.dates.first,requested_due_date_response:'aceptada',reason_code:'otro',reason:'Compromiso SINTÉTICO sin recepción'}))});

const noticeKind='captura.pedido_aceptado';
async function notices(user,orderId){
 const response=await http.get(user,'/api/v1/avisos?limit=100');assert.equal(response.status,200,JSON.stringify(response.body));
 return response.body.items.filter(n=>n.kind===noticeKind&&n.entity_id===orderId);
}

test('CA216: remitente, dentista y administrador reciben un aviso por dos trabajos; persona ajena no y revocación lo oculta',async()=>{
 const f=await fixture();
 assert.equal((await owner.query('SELECT submitted_by FROM orders WHERE laboratory_id=$1 AND id=$2',[config.labId,f.id])).rows[0].submitted_by,sender.user);
 const acceptancePath=`${base}/${f.id}/aceptacion`,body=acceptance(f),key=randomUUID();
 const accepted=await http.post(admin,acceptancePath,body,{key,extraHeaders:{'x-order-context':context}});assert.equal(accepted.status,200,JSON.stringify(accepted.body));
 const replay=await http.post(admin,acceptancePath,body,{key,extraHeaders:{'x-order-context':context}});assert.equal(replay.status,200,JSON.stringify(replay.body));assert.deepEqual(replay.body,accepted.body);
 assert.equal(await count('order_events',f.id,"AND type='pedido_aceptado'"),1,'una aceptación escribe un evento');
 const rows=(await owner.query('SELECT id,audience_user_id,body FROM notifications WHERE laboratory_id=$1 AND entity_id=$2 AND kind=$3 ORDER BY audience_user_id',[config.labId,f.id,noticeKind])).rows;
 assert.deepEqual(rows.map(r=>r.audience_user_id).sort(),[sender.user,dentistUser.user,portal.user].sort());
 assert.equal(new Set(rows.map(r=>r.id)).size,3);
 for(const row of rows){assert.match(row.body,/Trabajo 1: Trabajo SINTÉTICO 1/);assert.match(row.body,/Trabajo 2: Trabajo SINTÉTICO 2/);}
 for(const user of [sender,dentistUser,portal])assert.equal((await notices(user,f.id)).length,1,`destinatario ${user.user} debe ver su aviso`);
 assert.equal((await notices(outsider,f.id)).length,0);
 await owner.query('UPDATE order_contexts SET active=false WHERE laboratory_id=$1 AND id=$2',[config.labId,dentistContext]);
 assert.equal((await http.get(dentistUser,'/api/v1/avisos?limit=100')).status,403,'revocar su único contexto cierra el panel de avisos');
 assert.equal((await notices(sender,f.id)).length,1);assert.equal((await notices(portal,f.id)).length,1);
 const denied=await http.post(dentistUser,'/api/v1/avisos/lectura',{ids:[rows.find(r=>r.audience_user_id===dentistUser.user).id],leido:true});
 assert.ok([403,404].includes(denied.status),JSON.stringify(denied.body));
 await owner.query('UPDATE order_contexts SET active=true WHERE laboratory_id=$1 AND id=$2',[config.labId,dentistContext]);
});

test('CA216: apagar por API solo el panel de aceptación conserva la aceptación y los demás tipos',async()=>{
 const rulePath=`/api/v1/configuracion/avisos/reglas/${noticeKind}`;
 const listed=await http.get(admin,'/api/v1/configuracion/avisos/reglas');assert.equal(listed.status,200,JSON.stringify(listed.body));
 const current=listed.body.items.find(r=>r.kind===noticeKind);assert.ok(current);assert.equal(current.email,false);
 const other=listed.body.items.find(r=>r.kind==='captura.cambio_clinica');assert.ok(other);
 const switched=await http.post(admin,rulePath,{expected_revision:current.revision,panel:false,email:false,audience_permission:null});assert.equal(switched.status,200,JSON.stringify(switched.body));
 try{
  const f=await fixture(),accepted=await post(`${base}/${f.id}/aceptacion`,acceptance(f));assert.equal(accepted.status,200,JSON.stringify(accepted.body));
  assert.equal(await count('order_events',f.id,"AND type='pedido_aceptado'"),1);
  assert.equal((await owner.query('SELECT count(*)::int AS n FROM notifications WHERE laboratory_id=$1 AND entity_id=$2 AND kind=$3',[config.labId,f.id,noticeKind])).rows[0].n,0);
  for(const user of [sender,dentistUser,portal])assert.equal((await notices(user,f.id)).length,0);
  const afterRules=await http.get(admin,'/api/v1/configuracion/avisos/reglas');assert.equal(afterRules.status,200);
  assert.equal(afterRules.body.items.find(r=>r.kind==='captura.cambio_clinica').revision,other.revision);
 }finally{
  const latest=(await http.get(admin,'/api/v1/configuracion/avisos/reglas')).body.items.find(r=>r.kind===noticeKind);
  const restored=await http.post(admin,rulePath,{expected_revision:latest.revision,panel:current.panel,email:current.email,audience_permission:current.audience_permission});assert.equal(restored.status,200,JSON.stringify(restored.body));
 }
});
