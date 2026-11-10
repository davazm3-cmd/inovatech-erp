import {textoConfiguracionPendiente} from '../../../shared/captura-textos-configuracion.mjs';
import {capturarConfiguracion,restaurarConfiguracion,instalarCalendarioSintetico} from './captura-configuracion-fixture.js';
import{execFileSync}from'node:child_process';
import test,{before,after}from'node:test';import assert from'node:assert/strict';import{randomUUID,createHash}from'node:crypto';import{owner,config,sesion,nuevaApp,cliente,USERS}from'./helpers.js';
const lab=config.labId,run=randomUUID().slice(0,8),users={admin:USERS.admin,portal:USERS.logistica},f=Object.fromEntries(['customer','dentist','item','money','staff','laboratory'].map(k=>[k,randomUUID()]));let app,http,portal,admin;const sourceConcept=randomUUID();
async function fixture(db){const c=await db.connect();try{await c.query('BEGIN');
 await c.query("INSERT INTO customers(laboratory_id,id,kind,display_name)VALUES($1,$2,'clinic',$3)",[lab,f.customer,`Clínica exportación SINTÉTICA ${run}`]);
 await c.query("INSERT INTO customer_profiles(laboratory_id,customer_id,code,status)VALUES($1,$2,$3,'activo')",[lab,f.customer,`UI-${run}`]);
 await c.query('INSERT INTO dentists(laboratory_id,id,display_name)VALUES($1,$2,$3)',[lab,f.dentist,`Dentista exportación SINTÉTICO ${run}`]);
 await c.query('INSERT INTO customer_dentists(laboratory_id,customer_id,dentist_id)VALUES($1,$2,$3)',[lab,f.customer,f.dentist]);
 for(const[k,user,kind]of[['money',users.portal,'clinic_admin'],['staff',users.portal,'clinic_staff'],['laboratory',users.admin,'lab_staff']]){
  await c.query('INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,capture_duty)VALUES($1,$2,$3,$4,$5,$6)',[lab,f[k],user,kind,f.customer,k==='laboratory'?'reception':null]);
  for(const permission of ['orders.read','orders.create',...(k==='staff'?[]:['orders.economy.read'])])await c.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,$3)',[lab,f[k],permission]);
 }
 const policy=randomUUID();await c.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash)VALUES($1,$2,$3,'guardarPoliticasCaptura','SINTETICO-EXOCAD-POLICY')",[lab,users.admin,policy]);
 await c.query("SELECT capture_save_policy($1,$2,$3,'ambos',false,ARRAY['ordenes']::text[],'todos',NULL,false,0,'Política exportación SINTÉTICA')",[users.admin,policy,f.customer]);
 await c.query("UPDATE operations SET status='confirmed',http_status=200,result='{}'WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3",[lab,users.admin,policy]);
 await c.query("INSERT INTO catalog_items(laboratory_id,id,category)VALUES($1,$2,'removible')",[lab,f.item]);
 await c.query("INSERT INTO catalog_item_versions(laboratory_id,item_id,version,display_name,unit,details_schema_version,synthetic,enabled,concept_class,search_key,charge_unit,material_mode,restoration_kind,business_days,service_group)VALUES($1,$2,1,$3,'conjunto','sin-detalles-v1',true,true,'principal','servicio portal exportación sintetico','cantidad','no_aplica','no_aplica',0,'digital')",[lab,f.item,`Servicio portal SINTÉTICO ${run}`]);
 f.list=(await c.query('SELECT id FROM price_lists WHERE laboratory_id=$1 AND active AND is_default',[lab])).rows[0]?.id;assert.ok(f.list);
 await c.query("INSERT INTO price_list_items(laboratory_id,price_list_id,catalog_item_id,price_key,price)VALUES($1,$2,$3,'unico',1100)",[lab,f.list,f.item]);
 const operation=randomUUID();await c.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash)VALUES($1,$2,$3,'guardarConfiguracion','SINTETICO-EXOCAD-CONFIG')",[lab,users.admin,operation]);
 for(const[scope,payload]of[['comercial.precios',{redondeo:'ninguno',mostrar_iva_incluido:false}],['comercial.descuento_dentista',{activo:false,aplica_sobre_precio_especial:false,tope_pct:'100'}],['ordenes.duplicados',{valor:24,unidad:'horas'}],['ordenes.presupuestos',{vigencia_dias:3}],['ordenes.pruebas',{admite_otro:false,maximo_por_trabajo:4}],['clientes.estados',{activo:{bloquea_aprobacion:false}}],['finanzas.credito',{bloquear_con_vencido:false}]]){
  const revision=(await c.query('SELECT(coalesce(max(revision),0)+1)::text revision FROM settings_versions WHERE laboratory_id=$1 AND scope=$2',[lab,scope])).rows[0].revision;
  await c.query('INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason)VALUES($1,$2,$3,$4,$5,$6,$7)',[lab,scope,revision,JSON.stringify(payload),users.admin,operation,'Configuración exportación SINTÉTICA']);
  await c.query('INSERT INTO settings_current VALUES($1,$2,$3)ON CONFLICT(laboratory_id,scope)DO UPDATE SET revision=excluded.revision',[lab,scope,revision]);
 }
 await c.query("UPDATE operations SET status='confirmed',http_status=200,result='{}'WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3",[lab,users.admin,operation]);await c.query('COMMIT');
 }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}}

let configuracionPrevia;
before(async()=>{
 configuracionPrevia=await capturarConfiguracion(owner,config.labId,['comercial.precios','comercial.descuento_dentista','clientes.estados','finanzas.credito','exocad.exportacion','laboratorio.calendario']);await instalarCalendarioSintetico(owner,config.labId,USERS.admin);await fixture(owner);const c=await owner.connect();try{await c.query('BEGIN');await c.query("INSERT INTO user_grants(id,laboratory_id,user_id,permission,scope)VALUES($1,$2,$3,'ordenes.exportar','laboratorio'),($4,$2,$3,'catalogo.gestionar','laboratorio')",[randomUUID(),lab,USERS.admin,randomUUID()]);await c.query("INSERT INTO user_grants(id,laboratory_id,user_id,permission,scope)VALUES($1,$2,$3,'ordenes.exportar','laboratorio')",[randomUUID(),lab,USERS.logistica]);await c.query("INSERT INTO catalog_items(laboratory_id,id,category)VALUES($1,$2,'fija')",[lab,sourceConcept]);await c.query("INSERT INTO catalog_item_versions(laboratory_id,item_id,version,display_name,unit,details_schema_version,synthetic,enabled,concept_class,search_key,charge_unit,material_mode,restoration_kind,business_days)VALUES($1,$2,1,'Corona exocad SINTÉTICA','conjunto','sin-detalles-v1',true,true,'principal','corona exocad sintetica','pieza','incluye_material','definitiva',0)",[lab,sourceConcept]);await c.query("INSERT INTO catalog_item_version_roles(laboratory_id,item_id,version,role,admits_normal,admits_ausente,admits_implante)VALUES($1,$2,1,'unidad',true,false,true)",[lab,sourceConcept]);await c.query("INSERT INTO price_list_items(laboratory_id,price_list_id,catalog_item_id,price_key,price)VALUES($1,$2,$3,'unico',1100)",[lab,f.list,sourceConcept]);await c.query('COMMIT');}catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}app=await nuevaApp({dispatcher:false});http=cliente(app);portal=await sesion('logistica');admin=await sesion('admin');});after(async()=>{
 await restaurarConfiguracion(owner,config.labId,USERS.admin,configuracionPrevia??[]);await app?.close();await owner.end();});
const post=(s,path,body,key=randomUUID())=>http.post(s,path,body,{key,extraHeaders:{'x-order-context':body.context_id??body.edit?.context_id??f.laboratory}}),get=(s,path,ctx=f.staff)=>http.raw(s,{url:path,headers:{'x-order-context':ctx}});
const draft=()=>({contract_version:'2',context_id:f.staff,customer_id:f.customer,header:{patient_reference:`Paciente vista SINTÉTICO ${run} ${randomUUID()}`,requesting_dentist_id:f.dentist,dentition:'adulta',received_at:null,requested_due_date:null,instructions:null},tooth_states:[],sent_items:[],works:[{client_work_key:randomUUID(),catalog_item_id:f.item,catalog_item_version:'1',quantity:'1',description:null,instructions:null,urgent:false,requested_due_date:null,lines:[{line_no:1,line_key:randomUUID(),catalog_item_id:f.item,catalog_item_version:'1',quantity:'1',restoration_kind:null,clinical_data:{},teeth:[],connectors:[]}]}]});
async function read(id,session=portal,ctx=f.staff){const r=await get(session,`/api/v1/captura/ordenes/${id}`,ctx);assert.equal(r.status,200,JSON.stringify(r.body));return r.body;}
const configuration={patient_label:'folio',dental_db_build_date:'2026-01-01',dental_db_product_name:'DentalDB SINTÉTICO',database_guid:'f0000000-0000-4000-8000-000000000004',work_params_required:false,work_params_attachment_id:null,work_params_sha:null,antagonist_material_name:'Antagonista SINTÉTICO',implant_types:{atornillada_directa:'WithoutAbutment'},color_codes:{}};
async function configure(payload){const c=await owner.connect();try{await c.query('BEGIN');const key=randomUUID();await c.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash)VALUES($1,$2,$3,'guardarConfiguracion','EXOCAD-CONFIG-SINTETICA')",[lab,USERS.admin,key]);const rev=(await c.query("SELECT(coalesce(max(revision),0)+1)::text rev FROM settings_versions WHERE laboratory_id=$1 AND scope='exocad.exportacion'",[lab])).rows[0].rev;await c.query("INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason)VALUES($1,'exocad.exportacion',$2,$3,$4,$5,'Configuración CAD SINTÉTICA')",[lab,rev,JSON.stringify(payload),USERS.admin,key]);await c.query("INSERT INTO settings_current VALUES($1,'exocad.exportacion',$2)ON CONFLICT(laboratory_id,scope)DO UPDATE SET revision=excluded.revision",[lab,rev]);await c.query("UPDATE operations SET status='confirmed',http_status=200,result='{}'WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3",[lab,USERS.admin,key]);await c.query('COMMIT');}catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}}
async function exportable(){const body=draft();body.header.patient_reference='Paciente CAD SINTÉTICO '+randomUUID();body.works[0].catalog_item_id=sourceConcept;body.works[0].lines[0]={line_no:1,line_key:randomUUID(),catalog_item_id:sourceConcept,catalog_item_version:'1',restoration_kind:'definitiva',clinical_data:{},teeth:[{tooth:11,role:'unidad'}],connectors:[]};const created=await post(portal,'/api/v1/captura/ordenes',body);assert.equal(created.status,201,JSON.stringify(created.body));const id=created.body.order_id;const scan=await post(portal,`/api/v1/captura/ordenes/${id}/escaneos`,{context_id:f.staff,url:'https://example.com/escaneo-CAD-sintetico'});assert.equal(scan.status,201,JSON.stringify(scan.body));let dto=await read(id);assert.equal((await post(portal,`/api/v1/captura/ordenes/${id}/enviar`,{context_id:f.staff,expected_revision:dto.revision,attachment_ids:[],scan_link_ids:[scan.body.link_id]})).status,200);dto=await read(id,admin,f.laboratory);const quote=await post(admin,`/api/v1/captura/ordenes/${id}/cotizacion`,{context_id:f.laboratory,expected_revision:dto.admin_revision,kind:'guardada',reason:null});assert.equal(quote.status,201,JSON.stringify(quote.body));dto=await read(id,admin,f.laboratory);const date=(await owner.query('SELECT((clock_timestamp()AT TIME ZONE $1)::date+7)::text date',[config.laboratoryTimezone])).rows[0].date;assert.equal((await post(admin,`/api/v1/captura/ordenes/${id}/aceptacion`,{context_id:f.laboratory,expected_revision:dto.admin_revision,expected_order_revision:dto.revision,quote_revision:quote.body.quote_revision,priority:'normal',site_id:null,observations:null,commitments:dto.works.map(w=>({work_id:w.work_id,committed_due_date:date,requested_due_date_response:null,reason_code:'otro',reason:'Compromiso CAD SINTÉTICO'}))})).status,200);return{id,dto:await read(id,admin,f.laboratory)};}
const path=id=>`/api/v1/captura/ordenes/${id}/exocad`,exportBody=dto=>({context_id:f.laboratory,expected_revision:dto.revision,work_ids:dto.works.map(w=>w.work_id)});
const mapping={roles:[{role:'unidad',pontic_type:null,abutment_type:null,restoration_kind:'definitiva',reconstruction_type:'AnatomicCrown',preparation_type:'Crown',status:'verificado',evidence:'Configuración declarada SINTÉTICA; sin acreditar apertura DentalDB'}],material:{code:'MATERIAL_SINTETICO',name:'Material CAD SINTÉTICO'}};

async function exportar(fcase,session=admin,key=randomUUID()){const r=await post(session,path(fcase.id)+'/exportar',exportBody(await read(fcase.id,admin,f.laboratory)),key);return r;}
async function xmlDe(result){const row=(await owner.query('SELECT x.content FROM attachment_contents x WHERE x.laboratory_id=$1 AND x.attachment_id=$2',[lab,result.body.attachment_id])).rows[0];return row.content.toString('utf8');}
async function mapear(){const r=await http.post(admin,`/api/v1/captura/catalogo/${sourceConcept}/exocad`,{version:'1',expected_revision:'0',mapping,reason:'Equivalencia CA-158 SINTÉTICA'});assert.ok([201,409].includes(r.status),JSON.stringify(r.body));}
test('CA-158 [API]: sin configurar exocad.exportacion rechaza con la configuración pendiente (V-007 [L])',async t=>{
 const fcase=await exportable();
 const actual=(await owner.query("SELECT revision::text FROM settings_current WHERE laboratory_id=$1 AND scope='exocad.exportacion'",[lab])).rows[0];
 let quitado=false;
 try{
  if(actual){try{await owner.query("DELETE FROM settings_current WHERE laboratory_id=$1 AND scope='exocad.exportacion'",[lab]);quitado=true;}catch(e){return t.skip('no se puede retirar el puntero de configuración en esta base: '+e.message);}}
  const r=await post(admin,path(fcase.id)+'/exportar',exportBody(fcase.dto));
  assert.equal(r.status,409);assert.equal(r.body.code,'CONFIGURACION_PENDIENTE');
  assert.equal(r.body.message,textoConfiguracionPendiente({que:'la exportación a exocad',laboratorio:true}));
 }finally{if(quitado)await owner.query("INSERT INTO settings_current VALUES($1,'exocad.exportacion',$2)ON CONFLICT(laboratory_id,scope)DO UPDATE SET revision=excluded.revision",[lab,actual.revision]);}
});
test('CA-158 [API]: patient_label=folio no lleva el nombre; nombre sí lo lleva; consultorio siempre',async()=>{
 const fcase=await exportable();await mapear();
 const nombre=(await read(fcase.id,admin,f.laboratory)).header.patient_reference,folio=(await read(fcase.id,admin,f.laboratory)).cycle.folio;
 assert.ok(nombre&&folio);
 try{
  await configure({...configuration,patient_label:'folio'});
  const a=await exportar(fcase);assert.equal(a.status,201,JSON.stringify(a.body));const xa=await xmlDe(a);
  assert.ok(!xa.includes(nombre));assert.ok(xa.includes(`Clínica exportación SINTÉTICA ${run}`));assert.ok(xa.includes(String(folio)));
  await configure({...configuration,patient_label:'nombre'});
  const b=await exportar(fcase);assert.equal(b.status,201,JSON.stringify(b.body));const xb=await xmlDe(b);
  assert.ok(xb.includes(nombre));assert.ok(xb.includes(`Clínica exportación SINTÉTICA ${run}`));
  await configure({...configuration,patient_label:undefined});
  const c=await exportar(fcase);assert.equal(c.status,409,JSON.stringify(c.body));assert.equal(c.body.code,'CONFIGURACION_PENDIENTE');
 }finally{await restaurarConfiguracion(owner,lab,USERS.admin,configuracionPrevia.filter(s=>s.scope==='exocad.exportacion'));}
});
test('CA-158 [API]: los cuatro contextos del portal no exportan (403/404); el evento exportacion_exocad ya lo prueba captura-s34-cotejo',async()=>{
 const fcase=await exportable();await mapear();await configure({...configuration,patient_label:'folio'});
 try{
  const ctx={};
  for(const kind of ['clinic_admin','clinic_staff','clinic_dentist','independent_dentist']){
   const id=randomUUID();ctx[kind]=id;const dentist=kind.endsWith('dentist');
   await owner.query('INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,dentist_id)VALUES($1,$2,$3,$4,$5,$6)',[lab,id,users.portal,kind,f.customer,dentist?f.dentist:null]);
   for(const p of ['orders.read','orders.create',...(['clinic_admin','independent_dentist'].includes(kind)?['orders.economy.read']:[])])await owner.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,$3)',[lab,id,p]);
  }
  const antes=(await owner.query('SELECT count(*)::int n FROM order_exports WHERE laboratory_id=$1 AND order_id=$2',[lab,fcase.id])).rows[0].n;
  for(const[kind,id]of Object.entries(ctx)){
   const r=await post(portal,path(fcase.id)+'/exportar',{...exportBody(fcase.dto),context_id:id});
   assert.ok([403,404].includes(r.status),`${kind}: ${r.status} ${JSON.stringify(r.body)}`);
   const g=await get(portal,path(fcase.id)+'/'+randomUUID()+'/contenido',id);
   assert.ok([403,404].includes(g.status),`${kind} descarga: ${g.status}`);
  }
  assert.equal((await owner.query('SELECT count(*)::int n FROM order_exports WHERE laboratory_id=$1 AND order_id=$2',[lab,fcase.id])).rows[0].n,antes);
 }finally{await restaurarConfiguracion(owner,lab,USERS.admin,configuracionPrevia.filter(s=>s.scope==='exocad.exportacion'));}
});
