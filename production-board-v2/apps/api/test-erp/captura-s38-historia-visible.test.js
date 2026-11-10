// S38-T2 · CA-215: la historia de la orden se ve por audiencia. La tabla EXPECTED se deriva literalmente de la columna
// «La clínica lo ve» de SPEC-CAPTURA-ORDEN.md §9.8 (DEC-CAP-70). Todo con datos SINTÉTICOS.
import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {capturarConfiguracion,restaurarConfiguracion,instalarCalendarioSintetico} from './captura-configuracion-fixture.js';
import {config,owner,USERS,nuevaApp,cliente,sesion} from './helpers.js';

// 'S' = «sí» (personal y administrador de la clínica); 'I' = «solo los roles con importes»; 'N' = «no».
const EXPECTED={
 // pedido_por_aprobar: «sí; mientras espera, solo la clínica» (el laboratorio siempre ve todo).
 pedido_por_aprobar:'S',pedido_aprobado_clinica:'S',pedido_rechazado_clinica:'S',
 presupuesto_publicado:'I',presupuesto_convertido:'I',
 pedido_enviado:'S',orden_registrada:'S',orden_editada:'S',
 cotizacion_guardada:'I',orden_recotizada:'I',costo_aceptado:'I',
 revision_con_observaciones:'S',orden_corregida:'S',pedido_aceptado:'S',
 cambio_solicitado:'S',cambio_retirado:'S',cambio_aplicado:'S',cambio_rechazado:'S',
 datos_actualizados:'S',cabecera_actualizada:'S',orden_incorporada:'S',precio_congelado:'I',
 orden_cancelada:'S',orden_descancelada:'S',orden_reabierta:'S',estado_corregido:'S',
 trabajo_retirado:'S',trabajo_cancelado:'S',trabajo_restaurado:'S',prueba_cerrada_por_cancelacion:'S',
 enlace_agregado:'S',enlace_retirado:'S',repeticion_creada:'S',orden_agrupada:'S',orden_desagrupada:'S',
 orden_entregada:'S',entrega_parcial:'S',
 duplicado_bloqueado:'N',exportacion_exocad:'N',nota_creada:'N',nota_estado:'N',
 up_avanzo:'N',calidad_liberada:'N',nc_registrada:'N',
 urgencia_fijada:'I',compromiso_fijado:'S',
 prueba_planeada:'S',prueba_enviada:'S',prueba_de_regreso:'S',prueba_aprobada:'S',prueba_requiere_ajuste:'S',prueba_cancelada:'S',
 mensaje_enviado:'N',
 // Fuera del catálogo literal: la captura nueva escribe `pedido_devuelto` para lo que §9.8 llama `revision_con_observaciones`.
 pedido_devuelto:'S',
 // Tipos viejos (R-215): conservan su tipo, solo el laboratorio los ve, con su título.
 orden_enviada:'N',orden_aprobada:'N'};
// Condicionales de §9.8 que no son una audiencia por tipo: borrador_* («solo si el borrador es de la clínica») y
// archivo_* («si el archivo es visible para la clínica»; los cubre captura-ca215-historia.test.js).
const base='/api/v1/captura/ordenes';
let configuracionPrevia,portalPrevia,app,http,admin,portal,staffSession,coordinacion,labContext,adminCtx,staffCtx,coordCtx,customer,dentist,item,list;
const call=(session,ctx,id,query='')=>http.raw(session,{url:`${base}/${id}/historia${query}`,headers:{'x-order-context':ctx}});
async function todo(session,ctx,id){const items=[];let cursor='';for(;;){const r=await call(session,ctx,id,`?limit=200${cursor}`);assert.equal(r.status,200,JSON.stringify(r.body));items.push(...r.body.items);if(!r.body.has_more)return items;cursor=`&before_at=${encodeURIComponent(r.body.next_cursor.at)}&before_id=${r.body.next_cursor.id}`;}}
const post=(path,body)=>http.post(admin,path,body,{extraHeaders:{'x-order-context':labContext}});
const read=async id=>{const r=await http.raw(admin,{url:`${base}/${id}`,headers:{'x-order-context':labContext}});assert.equal(r.status,200,JSON.stringify(r.body));return r.body;};

before(async()=>{
 configuracionPrevia=await capturarConfiguracion(owner,config.labId,['comercial.precios','comercial.descuento_dentista','clientes.estados','finanzas.credito','ordenes.duplicados','laboratorio.calendario']);await instalarCalendarioSintetico(owner,config.labId,USERS.admin);
 app=await nuevaApp({dispatcher:false});http=cliente(app);
 admin=await sesion('admin');portal=await sesion('logistica');coordinacion=await sesion('coordinador');
 const staffUser=randomUUID();
 const c=await owner.connect();try{await c.query('BEGIN');
  const src=(await c.query("SELECT cd.customer_id,cd.dentist_id FROM customer_dentists cd JOIN customer_profiles cp USING(laboratory_id,customer_id) WHERE cd.laboratory_id=$1 AND cp.code='CLN-001' AND cd.active ORDER BY cd.dentist_id LIMIT 1",[config.labId])).rows[0];assert.ok(src);
  customer=src.customer_id;dentist=src.dentist_id;
  await c.query('INSERT INTO users(laboratory_id,id,display_name)VALUES($1,$2,$3)',[config.labId,staffUser,'Personal S38 SINTÉTICO']);
  labContext=randomUUID();adminCtx=randomUUID();staffCtx=randomUUID();coordCtx=randomUUID();
  await c.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,capture_duty)VALUES($1,$2,$3,'lab_staff',$4,'reception')",[config.labId,labContext,USERS.admin,customer]);
  await c.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,capture_duty)VALUES($1,$2,$3,'lab_staff',$4,'reception')",[config.labId,coordCtx,USERS.coordinador,customer]);
  await c.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id)VALUES($1,$2,$3,'clinic_admin',$4),($1,$5,$6,'clinic_staff',$4)",[config.labId,adminCtx,USERS.logistica,customer,staffCtx,staffUser]);
  for(const [ctx,p] of [[labContext,'orders.read'],[labContext,'orders.create'],[labContext,'orders.economy.read'],[coordCtx,'orders.read'],[adminCtx,'orders.read'],[adminCtx,'orders.economy.read'],[staffCtx,'orders.read']])
   await c.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,$3)',[config.labId,ctx,p]);
  list=(await c.query('SELECT coalesce(cp.price_list_id,(SELECT id FROM price_lists WHERE laboratory_id=$1 AND is_default AND active LIMIT 1)) AS id FROM customer_profiles cp WHERE laboratory_id=$1 AND customer_id=$2',[config.labId,customer])).rows[0]?.id;assert.ok(list);
  item=randomUUID();await c.query("INSERT INTO catalog_items(laboratory_id,id,category)VALUES($1,$2,'fija')",[config.labId,item]);
  await c.query("INSERT INTO catalog_item_versions(laboratory_id,item_id,version,display_name,unit,details_schema_version,synthetic,enabled,concept_class,search_key,charge_unit,material_mode,restoration_kind,business_days)VALUES($1,$2,1,'Corona S38 SINTÉTICA','pieza','sin-detalles-v1',true,true,'principal','corona-s38-sintetica','pieza','no_aplica','definitiva',0)",[config.labId,item]);
  await c.query("INSERT INTO catalog_item_version_roles(laboratory_id,item_id,version,role,admits_normal,admits_ausente,admits_implante)VALUES($1,$2,1,'unidad',true,false,false)",[config.labId,item]);
  await c.query("INSERT INTO price_list_items(laboratory_id,price_list_id,catalog_item_id,price_key,price)VALUES($1,$2,$3,'unico',100)",[config.labId,list,item]);
  const op=randomUUID();await c.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash)VALUES($1,$2,$3,'guardarConfiguracion','historia-s38-SINTETICO')",[config.labId,USERS.admin,op]);
  const status=(await c.query("SELECT status FROM customer_profiles WHERE laboratory_id=$1 AND customer_id=$2",[config.labId,customer])).rows[0].status;
  for(const [scope,patch] of [['comercial.precios',{redondeo:'ninguno',mostrar_iva_incluido:false}],['comercial.descuento_dentista',{activo:false,aplica_sobre_precio_especial:false,tope_pct:'100'}],['ordenes.duplicados',{valor:24,unidad:'horas'}],['finanzas.credito',{bloquear_con_vencido:false,dias_credito_default:30}],['clientes.estados',{[status]:{bloquea_aprobacion:false,descripcion:'Estado SINTÉTICO'}}]]){
   const current=(await c.query('SELECT v.payload FROM settings_current s JOIN settings_versions v ON(v.laboratory_id,v.scope,v.revision)=(s.laboratory_id,s.scope,s.revision)WHERE s.laboratory_id=$1 AND s.scope=$2',[config.labId,scope])).rows[0]?.payload??{};
   const rev=(await c.query('SELECT(coalesce(max(revision),0)+1)::text AS revision FROM settings_versions WHERE laboratory_id=$1 AND scope=$2',[config.labId,scope])).rows[0].revision;
   await c.query('INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason)VALUES($1,$2,$3,$4,$5,$6,$7)',[config.labId,scope,rev,JSON.stringify({...current,...patch}),USERS.admin,op,'Ensayo SINTÉTICO de historia S38']);
   await c.query('INSERT INTO settings_current(laboratory_id,scope,revision)VALUES($1,$2,$3)ON CONFLICT(laboratory_id,scope)DO UPDATE SET revision=excluded.revision',[config.labId,scope,rev]);
  }
  await c.query("UPDATE operations SET status='confirmed',http_status=200,result='{}' WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3",[config.labId,USERS.admin,op]);
  await c.query('COMMIT');
 }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
 staffSession=await sesion(staffUser);
 portalPrevia=(await owner.query('SELECT who_creates_orders,who_approves_charges,visibility,capture_confirmed_at,clinic_approves_orders,budget_visibility,budget_user_id FROM customer_portal_settings WHERE laboratory_id=$1 AND customer_id=$2',[config.labId,customer])).rows[0];
 const revision=(await owner.query('SELECT revision::text FROM customer_portal_settings WHERE laboratory_id=$1 AND customer_id=$2',[config.labId,customer])).rows[0]?.revision??'0';
 const policy=await http.post(admin,`/api/v1/captura/clientes/${customer}/politicas`,{who_creates_orders:'ambos',clinic_approves_orders:false,visibility:['ordenes'],budget_visibility:'todos',budget_user_id:null,branch_required:false,expected_revision:revision,reason:'Historia S38 SINTÉTICA'});
 assert.equal(policy.status,200,JSON.stringify(policy.body));
});
after(async()=>{try{
 if(portalPrevia)await owner.query('UPDATE customer_portal_settings SET who_creates_orders=$3,who_approves_charges=$4,visibility=$5,capture_confirmed_at=$6,clinic_approves_orders=$7,budget_visibility=$8,budget_user_id=$9,revision=revision+1 WHERE laboratory_id=$1 AND customer_id=$2',[config.labId,customer,portalPrevia.who_creates_orders,portalPrevia.who_approves_charges,portalPrevia.visibility,portalPrevia.capture_confirmed_at,portalPrevia.clinic_approves_orders,portalPrevia.budget_visibility,portalPrevia.budget_user_id]);
 await owner.query('UPDATE order_contexts SET active=false WHERE laboratory_id=$1 AND id=ANY($2)',[config.labId,[adminCtx,staffCtx].filter(Boolean)]);
 await restaurarConfiguracion(owner,config.labId,USERS.admin,configuracionPrevia??[]);
}finally{await app?.close();await owner.end();}});

async function fixture(){
 const d=(await owner.query("SELECT ((clock_timestamp() AT TIME ZONE $1)::date+7)::text AS first,((clock_timestamp() AT TIME ZONE $1)::date+8)::text AS second",[config.laboratoryTimezone])).rows[0];
 const body={contract_version:'2',context_id:labContext,customer_id:customer,header:{patient_reference:'Historia S38 SINTÉTICA '+randomUUID(),requesting_dentist_id:dentist,dentition:'adulta',received_at:null,requested_due_date:d.first,instructions:null},sent_items:[],tooth_states:[],
  works:[11,12].map((tooth,i)=>({client_work_key:randomUUID(),catalog_item_id:item,catalog_item_version:'1',quantity:'1',description:`Trabajo S38 SINTÉTICO ${i+1}`,instructions:null,urgent:false,requested_due_date:i?d.second:null,lines:[{line_no:1,line_key:randomUUID(),catalog_item_id:item,catalog_item_version:'1',restoration_kind:'definitiva',arch:'superior',teeth:[{tooth,role:'unidad'}],connectors:[]}]}))};
 const created=await post(base,body);assert.equal(created.status,201,JSON.stringify(created.body));const id=created.body.order_id;
 const scan=await post(`${base}/${id}/escaneos`,{context_id:labContext,url:'https://example.com/historia-s38-sintetica',replaces_link_id:null});assert.equal(scan.status,201,JSON.stringify(scan.body));
 let state=await read(id);
 const quoted=await post(`${base}/${id}/cotizacion`,{context_id:labContext,expected_revision:state.admin_revision,kind:'guardada',reason:null});assert.equal(quoted.status,201,JSON.stringify(quoted.body));
 state=await read(id);
 const sent=await post(`${base}/${id}/enviar`,{context_id:labContext,expected_revision:state.revision,attachment_ids:[],scan_link_ids:(await owner.query('SELECT id FROM order_scan_links WHERE laboratory_id=$1 AND order_id=$2 AND withdrawn_at IS NULL',[config.labId,id])).rows.map(r=>r.id)});assert.equal(sent.status,200,JSON.stringify(sent.body));
 return {id,d,quote:quoted.body.quote_revision,state:await read(id)};
}

test('CA215 §9.8: cada tipo de evento se ve según su columna «La clínica lo ve»',async()=>{
 const f=await fixture(),id=f.id;
 // El orden de inserción fija la comprobación; el título lleva el tipo para encontrarlo sin ambigüedad.
 for(const type of Object.keys(EXPECTED))await owner.query('INSERT INTO order_events(laboratory_id,id,order_id,actor_id,type,title,data)VALUES($1,$2,$3,$4,$5,$6,$7)',[config.labId,randomUUID(),id,USERS.admin,type,`Título interno ${type}`,{secreto:'SINTÉTICO'}]);
 const lab=await todo(admin,labContext,id),mgr=await todo(portal,adminCtx,id),staff=await todo(staffSession,staffCtx,id);
 const types=items=>new Set(items.map(e=>e.type));
 for(const type of Object.keys(EXPECTED))assert.ok(lab.some(e=>e.type===type&&e.title===`Título interno ${type}`&&e.data?.secreto==='SINTÉTICO'),`laboratorio ve ${type} con su título`);
 for(const [type,mark] of Object.entries(EXPECTED)){
  assert.equal(types(mgr).has(type),mark!=='N',`administrador de clínica, ${type}`);
  assert.equal(types(staff).has(type),mark==='S',`personal de clínica, ${type}`);
 }
 for(const items of [mgr,staff]){
  assert.ok(items.every(e=>e.data===undefined&&e.title!==`Título interno ${e.type}`),'la clínica no recibe datos internos ni títulos del laboratorio');
  assert.doesNotMatch(JSON.stringify(items),/SINTÉTICO"?\}|Título interno/);
 }
 for(const e of mgr.filter(x=>EXPECTED[x.type]==='I'))assert.equal(e.audience,'clinica_importes');
 for(const e of staff)assert.equal(e.audience,'clinica');
 // Los eventos de Producción y Calidad no se enumeran uno a uno en §9.8 («los demás»): ninguno de la clínica.
 for(const type of ['calidad_rechazada','up_iniciada']){
  await owner.query("INSERT INTO order_events(laboratory_id,id,order_id,actor_id,type,title)VALUES($1,$2,$3,$4,$5,'Fabricación')",[config.labId,randomUUID(),id,USERS.admin,type]);
 }
 for(const items of [await todo(portal,adminCtx,id),await todo(staffSession,staffCtx,id)])assert.ok(items.every(e=>!['calidad_rechazada','up_iniciada'].includes(e.type)));
 // Los importes retirados no existen como escritura: ningún código los emite.
 assert.equal((await owner.query("SELECT count(*)::int AS n FROM order_events WHERE laboratory_id=$1 AND order_id=$2 AND type IN('importe_aprobado_clinica','importe_rechazado_clinica')",[config.labId,id])).rows[0].n,0);
});

test('CA215: archivar no aparece en la historia de nadie',async()=>{
 const f=await fixture(),id=f.id;
 const before=[(await todo(admin,labContext,id)).length,(await todo(portal,adminCtx,id)).length,(await todo(staffSession,staffCtx,id)).length];
 const archived=await http.post(admin,`${base}/${id}/archivo-vista/archivar`,{context_id:labContext});assert.equal(archived.status,200,JSON.stringify(archived.body));
 const restored=await http.post(admin,`${base}/${id}/archivo-vista/restaurar`,{context_id:labContext});assert.equal(restored.status,200,JSON.stringify(restored.body));
 const after=[await todo(admin,labContext,id),await todo(portal,adminCtx,id),await todo(staffSession,staffCtx,id)];
 assert.deepEqual(after.map(x=>x.length),before,'archivar y restaurar no agregan eventos a la historia');
 for(const items of after)assert.ok(items.every(e=>!/archiv|restaur/i.test(e.type)||e.type.startsWith('archivo_')));
 assert.equal((await owner.query("SELECT count(*)::int AS n FROM order_events WHERE laboratory_id=$1 AND order_id=$2 AND type ~ '^orden_(archivada|restaurada)'",[config.labId,id])).rows[0].n,0);
 // El archivado sí queda en su propia bitácora del laboratorio, no en la de la clínica.
 const own=await http.get(admin,`${base}/${id}/archivo-vista/historia`);assert.equal(own.status,200,JSON.stringify(own.body));assert.equal(own.body.items.length,2);
});

test('CA215: envío, devolución, edición con diferencias y aceptación con fechas, por audiencia',async()=>{
 const f=await fixture(),id=f.id,works=f.state.works;
 const returned=await post(`${base}/${id}/devolucion`,{context_id:labContext,expected_revision:f.state.admin_revision,expected_order_revision:f.state.revision,observations:'Corregir segundo trabajo S38 SINTÉTICO',flagged_works:[{work_id:works[1].work_id,return_note:'Ajustar S38 SINTÉTICO'}]});
 assert.equal(returned.status,200,JSON.stringify(returned.body));
 const current=await read(id);
 const edit={contract_version:'2',context_id:labContext,customer_id:current.customer_id,expected_revision:current.revision,reason:'Ajuste S38 SINTÉTICO',
  header:{patient_reference:current.header.patient_reference,requesting_dentist_id:current.header.requesting_dentist_id,dentition:current.header.dentition,received_at:current.header.received_at,requested_due_date:current.header.requested_due_date,instructions:current.header.instructions},
  tooth_states:current.tooth_states,works:current.works.map(w=>({client_work_key:w.work_id,work_id:w.work_id,catalog_item_id:w.catalog_item_id,catalog_item_version:w.catalog_item_version,quantity:w.quantity,description:w.work_id===works[1].work_id?'Segundo trabajo S38 corregido':w.description,instructions:w.instructions,urgent:w.urgent,requested_due_date:w.requested_due_date,lines:w.lines}))};
 const corrected=await post(`${base}/${id}/edicion`,{edit,expected_admin_revision:current.admin_revision,reenviar:true,quote_reference:null,acceptance_commitments:[]});assert.equal(corrected.status,200,JSON.stringify(corrected.body));
 const lab=await todo(admin,labContext,id),mgr=await todo(portal,adminCtx,id),staff=await todo(staffSession,staffCtx,id);
 for(const [name,items] of [['administrador',mgr],['personal',staff]]){
  const ret=items.find(e=>['pedido_devuelto','revision_con_observaciones'].includes(e.type));assert.ok(ret,`${name} ve la devolución`);assert.match(ret.detail,/Corregir segundo trabajo S38/);
  const ed=items.find(e=>e.type==='orden_corregida');assert.ok(ed,`${name} ve la edición`);
  assert.ok(ed.changes.some(x=>x.field==='Descripción'&&x.before==='Trabajo S38 SINTÉTICO 2'&&x.after==='Segundo trabajo S38 corregido'),`${name} ve antes y después`);
  assert.ok(items.some(e=>['orden_registrada','pedido_enviado'].includes(e.type)),`${name} ve el envío`);
  assert.ok(items.every(e=>typeof e.at==='string'&&e.at.length>10),'cada evento trae fecha y hora');
 }
 assert.ok(!staff.some(e=>e.type==='cotizacion_guardada'),'el personal no ve la cotización');
 // Decisión 45 (David, 2026-10-21): cotizacion_guardada no es evento; «Historia» la lee de la bitácora y solo la ve quien ve importes.
 assert.ok(staff.every(e=>EXPECTED[e.type]!=='I'));
 const labEd=lab.find(e=>e.type==='orden_corregida');assert.ok(labEd.changes.length>0&&labEd.actor);
 // Aceptación con fechas de compromiso, en otra orden.
 const g=await fixture(),payload={context_id:labContext,expected_revision:g.state.admin_revision,expected_order_revision:g.state.revision,quote_revision:g.quote,priority:'normal',site_id:null,observations:null,
  commitments:g.state.works.map((w,i)=>({work_id:w.work_id,committed_due_date:i?g.d.second:g.d.first,requested_due_date_response:'aceptada',reason_code:'otro',reason:'Compromiso S38 SINTÉTICO'}))};
 const accepted=await post(`${base}/${g.id}/aceptacion`,payload);assert.equal(accepted.status,200,JSON.stringify(accepted.body));
 for(const [session,ctx] of [[portal,adminCtx],[staffSession,staffCtx]]){
  const ev=(await todo(session,ctx,g.id)).find(e=>e.type==='pedido_aceptado');assert.ok(ev);
  assert.deepEqual(ev.commitments.map(x=>x.committed_due_date),[g.d.first,g.d.second]);
 }
});

// Decisiones 19, 45 y 46 (David, 2026-10-21).
test('CA215 D19/D45: descuento, ajuste y cotización guardada salen de la bitácora solo para el laboratorio y quien ve importes',async()=>{
 const f=await fixture(),id=f.id,line=f.state.works[0].lines?.[0]?.line_key;
 const ids=(await owner.query("SELECT 1 FROM audit_entries WHERE laboratory_id=$1 AND entity_id=$2 AND action='cotizacion_guardada'",[config.labId,id])).rowCount;assert.ok(ids>=1);
 await owner.query("INSERT INTO audit_entries(laboratory_id,id,actor_id,module,entity,entity_id,action,data)VALUES($1,$2,$3,'ordenes','orden',$4,'comercial_modificado',$5)",
  [config.labId,randomUUID(),USERS.admin,id,{revision:'1',action:'descuento',discount:{pct:'10',motivo:'Descuento S38 SINTÉTICO'},adjustments:[]}]);
 await owner.query("INSERT INTO audit_entries(laboratory_id,id,actor_id,module,entity,entity_id,action,data)VALUES($1,$2,$3,'ordenes','orden',$4,'comercial_modificado',$5)",
  [config.labId,randomUUID(),USERS.admin,id,{revision:'2',action:'ajuste',discount:null,adjustments:[{monto:'5.00',signo:'mas',motivo:'Ajuste S38 SINTÉTICO'}]}]);
 const comercial=['comercial_modificado','cotizacion_guardada'];
 const lab=await todo(admin,labContext,id),mgr=await todo(portal,adminCtx,id),staff=await todo(staffSession,staffCtx,id);
 for(const [name,items] of [['laboratorio',lab],['clínica con importes',mgr]]){
  assert.equal(items.filter(e=>e.type==='comercial_modificado').length,2,`${name} ve descuento y ajuste`);
  assert.equal(items.filter(e=>e.type==='cotizacion_guardada').length,1,`${name} ve la cotización guardada`);
  assert.ok(items.some(e=>/Descuento aplicado · 10 %.*Descuento S38 SINTÉTICO/.test(e.detail)));
  assert.ok(items.some(e=>/Ajuste aplicado · \+5\.00.*Ajuste S38 SINTÉTICO/.test(e.detail)));
  assert.ok(items.every(e=>typeof e.at==='string'&&e.actor));
 }
 assert.ok(staff.every(e=>!comercial.includes(e.type)),'la clínica sin importes no los ve');
 assert.doesNotMatch(JSON.stringify(staff),/Descuento S38|Ajuste S38/);
 assert.equal((await owner.query("SELECT count(*)::int n FROM order_events WHERE laboratory_id=$1 AND order_id=$2 AND type='cotizacion_guardada'",[config.labId,id])).rows[0].n,0);
 void line;
});
test('CA215 D46: la clínica ve los eventos de sus borradores y no los de los borradores del laboratorio',async()=>{
 const mk=async(session,ctx)=>{
  const d=(await owner.query("SELECT ((clock_timestamp() AT TIME ZONE $1)::date+7)::text AS first",[config.laboratoryTimezone])).rows[0];
  const body={contract_version:'2',context_id:ctx,customer_id:customer,header:{patient_reference:'Borrador S38 SINTÉTICO '+randomUUID(),requesting_dentist_id:dentist,dentition:'adulta',received_at:null,requested_due_date:d.first,instructions:null},sent_items:[],tooth_states:[],
   works:[{client_work_key:randomUUID(),catalog_item_id:item,catalog_item_version:'1',quantity:'1',description:'Trabajo borrador S38 SINTÉTICO',instructions:null,urgent:false,requested_due_date:null,lines:[{line_no:1,line_key:randomUUID(),catalog_item_id:item,catalog_item_version:'1',restoration_kind:'definitiva',arch:'superior',teeth:[{tooth:11,role:'unidad'}],connectors:[]}]}]};
  if(ctx===labContext)return http.post(session,base,body,{extraHeaders:{'x-order-context':ctx}});
  // La clínica crea con la referencia de su cotización previa (CA-218).
  const previa=await http.post(session,`${base}/cotizacion-previa`,body,{extraHeaders:{'x-order-context':ctx}});assert.equal(previa.status,200,JSON.stringify(previa.body));
  return http.post(session,base,{...body,quote_reference:previa.body.quote_reference},{extraHeaders:{'x-order-context':ctx}});
 };
 const rd=async(session,ctx,id)=>(await http.raw(session,{url:`${base}/${id}`,headers:{'x-order-context':ctx}})).body;
 const ciclo=async(session,ctx,id,action)=>{const dto=await rd(session,ctx,id);const r=await http.post(session,`${base}/${id}/${action}`,{context_id:ctx,expected_revision:dto.revision},{extraHeaders:{'x-order-context':ctx}});assert.equal(r.status,200,JSON.stringify(r.body));};
 // Borrador del laboratorio: se descarta y restaura; los eventos existen para el laboratorio pero no para la clínica.
 const delLab=await mk(admin,labContext);assert.equal(delLab.status,201,JSON.stringify(delLab.body));
 await ciclo(admin,labContext,delLab.body.order_id,'descartar');await ciclo(admin,labContext,delLab.body.order_id,'restaurar');
 const labItems=await todo(admin,labContext,delLab.body.order_id);
 assert.ok(labItems.some(e=>e.type==='borrador_descartado')&&labItems.some(e=>e.type==='borrador_restaurado'),'el laboratorio ve sus eventos de borrador');
 await owner.query("INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,'orders.create') ON CONFLICT DO NOTHING",[config.labId,adminCtx]);
 // Para que la clínica pueda leer la orden del laboratorio basta que ya no sea un borrador privado: se envía.
 const scan=await post(`${base}/${delLab.body.order_id}/escaneos`,{context_id:labContext,url:'https://example.com/borrador-s38-sintetico',replaces_link_id:null});assert.equal(scan.status,201,JSON.stringify(scan.body));
 const sentLab=await http.post(admin,`${base}/${delLab.body.order_id}/enviar`,{context_id:labContext,expected_revision:(await rd(admin,labContext,delLab.body.order_id)).revision,attachment_ids:[],scan_link_ids:(await owner.query('SELECT id FROM order_scan_links WHERE laboratory_id=$1 AND order_id=$2 AND withdrawn_at IS NULL',[config.labId,delLab.body.order_id])).rows.map(r=>r.id)},{extraHeaders:{'x-order-context':labContext}});
 assert.equal(sentLab.status,200,JSON.stringify(sentLab.body));
 {
  const visto=await todo(portal,adminCtx,delLab.body.order_id);
  assert.ok(visto.every(e=>!e.type.startsWith('borrador_')),'la clínica no ve eventos de borradores del laboratorio');
 }
 // Borrador de la clínica: ve los suyos.
 const own=await mk(portal,adminCtx);assert.equal(own.status,201,JSON.stringify(own.body));
 await ciclo(portal,adminCtx,own.body.order_id,'descartar');await ciclo(portal,adminCtx,own.body.order_id,'restaurar');
 const propios=await todo(portal,adminCtx,own.body.order_id);
 assert.ok(propios.some(e=>e.type==='borrador_descartado')&&propios.some(e=>e.type==='borrador_restaurado'),'la clínica ve los eventos de sus propios borradores');
});
