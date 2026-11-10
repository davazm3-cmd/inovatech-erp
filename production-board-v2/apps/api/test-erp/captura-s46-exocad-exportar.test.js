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
 configuracionPrevia=await capturarConfiguracion(owner,config.labId,['comercial.precios','comercial.descuento_dentista','clientes.estados','finanzas.credito','laboratorio.calendario']);await instalarCalendarioSintetico(owner,config.labId,USERS.admin);await fixture(owner);const c=await owner.connect();try{await c.query('BEGIN');await c.query("INSERT INTO user_grants(id,laboratory_id,user_id,permission,scope)VALUES($1,$2,$3,'ordenes.exportar','laboratorio'),($4,$2,$3,'catalogo.gestionar','laboratorio')",[randomUUID(),lab,USERS.admin,randomUUID()]);await c.query("INSERT INTO user_grants(id,laboratory_id,user_id,permission,scope)VALUES($1,$2,$3,'ordenes.exportar','laboratorio')",[randomUUID(),lab,USERS.logistica]);await c.query("INSERT INTO catalog_items(laboratory_id,id,category)VALUES($1,$2,'fija')",[lab,sourceConcept]);await c.query("INSERT INTO catalog_item_versions(laboratory_id,item_id,version,display_name,unit,details_schema_version,synthetic,enabled,concept_class,search_key,charge_unit,material_mode,restoration_kind,business_days)VALUES($1,$2,1,'Corona exocad SINTÉTICA','conjunto','sin-detalles-v1',true,true,'principal','corona exocad sintetica','pieza','incluye_material','definitiva',0)",[lab,sourceConcept]);await c.query("INSERT INTO catalog_item_version_roles(laboratory_id,item_id,version,role,admits_normal,admits_ausente,admits_implante)VALUES($1,$2,1,'unidad',true,false,true)",[lab,sourceConcept]);await c.query("INSERT INTO price_list_items(laboratory_id,price_list_id,catalog_item_id,price_key,price)VALUES($1,$2,$3,'unico',1100)",[lab,f.list,sourceConcept]);await c.query('COMMIT');}catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}app=await nuevaApp({dispatcher:false});http=cliente(app);portal=await sesion('logistica');admin=await sesion('admin');});after(async()=>{
 await restaurarConfiguracion(owner,config.labId,USERS.admin,configuracionPrevia??[]);await app?.close();await owner.end();});
const post=(s,path,body,key=randomUUID())=>http.post(s,path,body,{key,extraHeaders:{'x-order-context':body.context_id??body.edit?.context_id??f.laboratory}}),get=(s,path,ctx=f.staff)=>http.raw(s,{url:path,headers:{'x-order-context':ctx}});
const draft=()=>({contract_version:'2',context_id:f.staff,customer_id:f.customer,header:{patient_reference:`Paciente vista SINTÉTICO ${run} ${randomUUID()}`,requesting_dentist_id:f.dentist,dentition:'adulta',received_at:null,requested_due_date:null,instructions:null},tooth_states:[],sent_items:[],works:[{client_work_key:randomUUID(),catalog_item_id:f.item,catalog_item_version:'1',quantity:'1',description:null,instructions:null,urgent:false,requested_due_date:null,lines:[{line_no:1,line_key:randomUUID(),catalog_item_id:f.item,catalog_item_version:'1',quantity:'1',restoration_kind:null,clinical_data:{},teeth:[],connectors:[]}]}]});
async function read(id,session=portal,ctx=f.staff){const r=await get(session,`/api/v1/captura/ordenes/${id}`,ctx);assert.equal(r.status,200,JSON.stringify(r.body));return r.body;}
const configuration={patient_label:'folio',dental_db_build_date:'2026-01-01',dental_db_product_name:'DentalDB SINTÉTICO',database_guid:'f0000000-0000-4000-8000-000000000004',work_params_required:false,work_params_attachment_id:null,work_params_sha:null,antagonist_material_name:'Antagonista SINTÉTICO',implant_types:{atornillada_directa:'WithoutAbutment'},color_codes:{}};
async function configure(payload){const c=await owner.connect();try{await c.query('BEGIN');const key=randomUUID();await c.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash)VALUES($1,$2,$3,'guardarConfiguracion','EXOCAD-CONFIG-SINTETICA')",[lab,USERS.admin,key]);const rev=(await c.query("SELECT(coalesce(max(revision),0)+1)::text rev FROM settings_versions WHERE laboratory_id=$1 AND scope='exocad.exportacion'",[lab])).rows[0].rev;await c.query("INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason)VALUES($1,'exocad.exportacion',$2,$3,$4,$5,'Configuración CAD SINTÉTICA')",[lab,rev,JSON.stringify(payload),USERS.admin,key]);await c.query("INSERT INTO settings_current VALUES($1,'exocad.exportacion',$2)ON CONFLICT(laboratory_id,scope)DO UPDATE SET revision=excluded.revision",[lab,rev]);await c.query("UPDATE operations SET status='confirmed',http_status=200,result='{}'WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3",[lab,USERS.admin,key]);await c.query('COMMIT');}catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}}
async function exportable(teeth=[{tooth:11,role:'unidad'}]){const body=draft();body.header.patient_reference='Paciente CAD SINTÉTICO '+randomUUID();body.works[0].catalog_item_id=sourceConcept;body.works[0].lines[0]={line_no:1,line_key:randomUUID(),catalog_item_id:sourceConcept,catalog_item_version:'1',restoration_kind:'definitiva',clinical_data:{},teeth,connectors:[]};const created=await post(portal,'/api/v1/captura/ordenes',body);assert.equal(created.status,201,JSON.stringify(created.body));const id=created.body.order_id;const scan=await post(portal,`/api/v1/captura/ordenes/${id}/escaneos`,{context_id:f.staff,url:'https://example.com/escaneo-CAD-sintetico'});assert.equal(scan.status,201,JSON.stringify(scan.body));let dto=await read(id);assert.equal((await post(portal,`/api/v1/captura/ordenes/${id}/enviar`,{context_id:f.staff,expected_revision:dto.revision,attachment_ids:[],scan_link_ids:[scan.body.link_id]})).status,200);dto=await read(id,admin,f.laboratory);const quote=await post(admin,`/api/v1/captura/ordenes/${id}/cotizacion`,{context_id:f.laboratory,expected_revision:dto.admin_revision,kind:'guardada',reason:null});assert.equal(quote.status,201,JSON.stringify(quote.body));dto=await read(id,admin,f.laboratory);const date=(await owner.query('SELECT((clock_timestamp()AT TIME ZONE $1)::date+7)::text date',[config.laboratoryTimezone])).rows[0].date;assert.equal((await post(admin,`/api/v1/captura/ordenes/${id}/aceptacion`,{context_id:f.laboratory,expected_revision:dto.admin_revision,expected_order_revision:dto.revision,quote_revision:quote.body.quote_revision,priority:'normal',site_id:null,observations:null,commitments:dto.works.map(w=>({work_id:w.work_id,committed_due_date:date,requested_due_date_response:null,reason_code:'otro',reason:'Compromiso CAD SINTÉTICO'}))})).status,200);return{id,dto:await read(id,admin,f.laboratory)};}
const path=id=>`/api/v1/captura/ordenes/${id}/exocad`,exportBody=dto=>({context_id:f.laboratory,expected_revision:dto.revision,work_ids:dto.works.map(w=>w.work_id)});
const mapping={roles:[{role:'unidad',pontic_type:null,abutment_type:null,restoration_kind:'definitiva',reconstruction_type:'AnatomicCrown',preparation_type:'Crown',status:'verificado',evidence:'Configuración declarada SINTÉTICA; sin acreditar apertura DentalDB'}],material:{code:'MATERIAL_SINTETICO',name:'Material CAD SINTÉTICO'}};
function editBody(dto){return{contract_version:'2',context_id:f.laboratory,customer_id:dto.customer_id,expected_revision:dto.revision,reason:'Cambio de instrucciones CAD SINTÉTICO',header:{patient_reference:dto.header.patient_reference,requesting_dentist_id:dto.header.requesting_dentist_id,dentition:dto.header.dentition,received_at:dto.header.received_at,requested_due_date:dto.header.requested_due_date,instructions:'Instrucción revisada CAD SINTÉTICA'},tooth_states:dto.tooth_states,works:dto.works.map(w=>({client_work_key:w.work_id,work_id:w.work_id,catalog_item_id:w.catalog_item_id,catalog_item_version:w.catalog_item_version,quantity:w.quantity,description:w.description,instructions:w.instructions,urgent:w.urgent,requested_due_date:w.requested_due_date,lines:w.lines}))};}

// S46-T1 · CA-150, CA-151 y CA-156 (R-150, R-151, R-156). Todo SINTÉTICO. Lo que exige DentalDB (R-157) no se simula aquí.
const T=[13,14,15,16,17],sueltas=T.map(tooth=>({tooth,role:'unidad'})),ANT=T.map(t=>t+30);
const lineas=xml=>xml.replace(/^﻿/,'').split('\r\n');
const hijos=xml=>lineas(xml).filter(l=>/^ {2}<[A-Za-z]/.test(l)).map(l=>l.match(/^ {2}<([A-Za-z]+)/)[1]);
const numeros=xml=>[...xml.matchAll(/<Number>(\d+)<\/Number>/g)].map(m=>Number(m[1]));
async function contenido(attachmentId){return(await owner.query('SELECT content FROM attachment_contents WHERE laboratory_id=$1 AND attachment_id=$2',[lab,attachmentId])).rows[0].content;}
const exportaciones=id=>owner.query('SELECT count(*)::int n FROM order_exports WHERE laboratory_id=$1 AND order_id=$2',[lab,id]).then(r=>r.rows[0].n);
const sesionRecepcion=async()=>{const reception=await sesion('recepcion'),context=randomUUID();await owner.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id)VALUES($1,$2,$3,'lab_staff',$4)",[lab,context,USERS.recepcion,f.customer]);await owner.query("INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,'orders.read')",[lab,context]);return{reception,context};};

test('CA-156 (R-156): sin configuración exocad vigente, exportar responde 409 CONFIGURACION_PENDIENTE y no registra nada',async()=>{
 assert.equal((await owner.query("SELECT 1 FROM settings_current WHERE laboratory_id=$1 AND scope='exocad.exportacion'",[lab])).rowCount,0,'la prueba exige una base sin configuración exocad');
 const o=await exportable(sueltas),r=await post(admin,path(o.id)+'/exportar',exportBody(o.dto));
 assert.equal(r.status,409,JSON.stringify(r.body));assert.equal(r.body.code,'CONFIGURACION_PENDIENTE');
 assert.equal(await exportaciones(o.id),0);
});

test('CA-150 (R-150/R-152/R-155): coronas sueltas 13 a 17 en producción; un Tooth por restauración y su antagonista, adjunto interno con huella, evento con la versión y order_exports',async()=>{
 await configure(configuration);
 const m=await http.post(admin,`/api/v1/captura/catalogo/${sourceConcept}/exocad`,{version:'1',expected_revision:'0',mapping,reason:'Equivalencia S46 SINTÉTICA'});assert.equal(m.status,201,JSON.stringify(m.body));
 const o=await exportable(sueltas);assert.ok(o.dto.cycle.approved_at&&!o.dto.cycle.cancelled_at&&!o.dto.cycle.delivered_at,'orden aceptada, en producción');
 const key=randomUUID(),r=await post(admin,path(o.id)+'/exportar',exportBody(o.dto),key);assert.equal(r.status,201,JSON.stringify(r.body));
 const buf=await contenido(r.body.attachment_id),xml=buf.toString('utf8');
 // un <Tooth> por restauración, seguido de su antagonista, sin números repetidos
 assert.deepEqual(numeros(xml),[13,43,14,44,15,45,16,46,17,47]);assert.equal((xml.match(/<Tooth>/g)||[]).length,10);
 const bloques=[...xml.matchAll(/<Tooth>([\s\S]*?)<\/Tooth>/g)].map(b=>b[1]);
 for(const[i,b]of bloques.entries()){const ant=i%2===1;assert.match(b,new RegExp(`<ReconstructionType>${ant?'Antagonist':'AnatomicCrown'}</ReconstructionType>`));assert.match(b,new RegExp(`<PreparationType>${ant?'Antagonist':'Crown'}</PreparationType>`));if(ant){assert.match(b,/<Material>Healthy<\/Material>/);assert.ok(!/<Color>|<ImplantType>/.test(b));}}
 // adjunto interno con huella
 const a=(await owner.query('SELECT visibility,category,entity,entity_id,sha256,byte_size FROM attachments WHERE laboratory_id=$1 AND id=$2',[lab,r.body.attachment_id])).rows[0];
 assert.deepEqual([a.visibility,a.entity,a.entity_id],['interna','orden',o.id]);assert.equal(a.sha256,createHash('sha256').update(buf).digest('hex'));assert.equal(a.sha256,r.body.sha256);assert.equal(Number(a.byte_size),buf.length);
 // order_exports con versión y trabajos; no en el registro de impresiones y descargas
 const e=(await owner.query('SELECT order_revision::text,attachment_id,sha256,actor_id,operation_id,pending_verification FROM order_exports WHERE laboratory_id=$1 AND id=$2',[lab,r.body.export_id])).rows[0];
 assert.equal(e.order_revision,o.dto.revision);assert.equal(e.attachment_id,r.body.attachment_id);assert.equal(e.sha256,a.sha256);assert.equal(e.actor_id,USERS.admin);assert.equal(e.operation_id,key);
 assert.deepEqual((await owner.query('SELECT work_id FROM order_export_works WHERE laboratory_id=$1 AND export_id=$2 ORDER BY work_id',[lab,r.body.export_id])).rows.map(w=>w.work_id),o.dto.works.map(w=>w.work_id).sort());
 assert.equal((await owner.query('SELECT count(*)::int n FROM order_output_log WHERE laboratory_id=$1 AND order_id=$2',[lab,o.id])).rows[0].n,0);
 // evento con la versión
 const ev=(await owner.query("SELECT data FROM order_events WHERE laboratory_id=$1 AND order_id=$2 AND type='exportacion_exocad'",[lab,o.id])).rows;assert.equal(ev.length,1);
 assert.equal(ev[0].data.export_id,r.body.export_id);assert.equal(String(ev[0].data.order_revision),o.dto.revision);assert.equal(ev[0].data.sha256,a.sha256);
 // exportar no cambia la orden y el detalle no avisa de archivo viejo
 const despues=await read(o.id,admin,f.laboratory);assert.equal(despues.revision,o.dto.revision);assert.equal(despues.header_revision,o.dto.header_revision);
 let est=await get(admin,path(o.id),f.laboratory);assert.equal(est.status,200);assert.equal(est.body.last_export.outdated,false);
 // tras editar, el detalle avisa que el archivo quedó viejo
 const commitments=(await owner.query('SELECT work_id,committed_due_date::text FROM work_admin WHERE laboratory_id=$1 AND order_id=$2',[lab,o.id])).rows.map(w=>({...w,requested_due_date_response:null,reason_code:'otro',reason:'Fecha conservada S46 SINTÉTICA'}));
 const ed=await post(admin,`/api/v1/captura/ordenes/${o.id}/edicion`,{edit:editBody(despues),expected_admin_revision:despues.admin_revision,reenviar:false,quote_reference:null,acceptance_commitments:commitments});assert.equal(ed.status,200,JSON.stringify(ed.body));
 est=await get(admin,path(o.id),f.laboratory);assert.equal(est.body.last_export.outdated,true);assert.equal(est.body.last_export.id,r.body.export_id);assert.equal(await exportaciones(o.id),1);
});

test('CA-150 (R-150): presupuesto y orden cancelada responden 409 y no dejan archivo ni registro',async()=>{
 await configure(configuration);
 const body=draft();body.context_id=f.laboratory;body.header.patient_reference='Presupuesto S46 SINTÉTICO '+randomUUID();
 const created=await post(admin,'/api/v1/captura/ordenes',body);assert.equal(created.status,201,JSON.stringify(created.body));const id=created.body.order_id;let d=await read(id,admin,f.laboratory);
 const quote=await post(admin,`/api/v1/captura/ordenes/${id}/cotizacion`,{context_id:f.laboratory,expected_revision:d.admin_revision,kind:'guardada',reason:null});assert.equal(quote.status,201,JSON.stringify(quote.body));d=await read(id,admin,f.laboratory);
 const pub=await post(admin,`/api/v1/captura/ordenes/${id}/presupuesto/publicar`,{context_id:f.laboratory,expected_revision:d.revision,quote_revision:quote.body.quote_revision});assert.equal(pub.status,200,JSON.stringify(pub.body));d=await read(id,admin,f.laboratory);
 const rp=await post(admin,path(id)+'/exportar',exportBody(d));assert.equal(rp.status,409,JSON.stringify(rp.body));
 const acc=await exportable(sueltas),code='s46-'+run;
 await owner.query("INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,attributes)VALUES($1,$2,'motivos_cancelacion',$3,'Cancelación S46 SINTÉTICA','{\"exige_orden_relacionada\":false}')ON CONFLICT DO NOTHING",[lab,randomUUID(),code]);
 const c=await post(admin,`/api/v1/captura/ordenes/${acc.id}/cancelacion`,{context_id:f.laboratory,expected_revision:acc.dto.admin_revision,reason_code:code,reason_text:'Cancelación S46 SINTÉTICA',related_order_id:null});assert.equal(c.status,200,JSON.stringify(c.body));
 const dc=await read(acc.id,admin,f.laboratory),rc=await post(admin,path(acc.id)+'/exportar',exportBody(dc));assert.equal(rc.status,409,JSON.stringify(rc.body));assert.equal(rc.body.code,'ORDEN_CERRADA');
 for(const x of[id,acc.id])assert.equal(await exportaciones(x),0);
 assert.equal((await owner.query("SELECT count(*)::int n FROM attachments WHERE laboratory_id=$1 AND category='exocad' AND entity_id=ANY($2::uuid[])",[lab,[id,acc.id]])).rows[0].n,0);
});

test('CA-150 / V-302 (A10): el portal no tiene la acción aun con el permiso; el laboratorio sin ordenes.exportar recibe 403 NO_AUTORIZADO y con el permiso exporta',async()=>{
 await configure(configuration);const o=await exportable(sueltas);
 // portal: ni exportar, ni leer el estado de exportación, ni descargar (DEC-CAP-101)
 const pe=await post(portal,path(o.id)+'/exportar',{...exportBody(o.dto),context_id:f.staff});assert.equal(pe.status,403,JSON.stringify(pe.body));assert.equal(pe.body.code,'NO_AUTORIZADO');
 assert.equal((await get(portal,path(o.id),f.staff)).status,403);
 // laboratorio con lectura pero sin el permiso de exportación
 const{reception,context}=await sesionRecepcion();
 const sin=await post(reception,path(o.id)+'/exportar',{...exportBody(o.dto),context_id:context});assert.equal(sin.status,403,JSON.stringify(sin.body));assert.equal(sin.body.code,'NO_AUTORIZADO');assert.equal(await exportaciones(o.id),0);
 await owner.query("INSERT INTO user_grants(id,laboratory_id,user_id,permission,scope)VALUES($1,$2,$3,'ordenes.leer','laboratorio'),($4,$2,$3,'ordenes.exportar','laboratorio')ON CONFLICT DO NOTHING",[randomUUID(),lab,USERS.recepcion,randomUUID()]);
 const con=await post(reception,path(o.id)+'/exportar',{...exportBody(o.dto),context_id:context});
 assert.equal(con.status,201,'con ordenes.leer y ordenes.exportar el mismo usuario exporta: '+JSON.stringify(con.body));
});

test('CA-151 (R-151): UTF-8 con BOM, CRLF, sangría de 2, raíz Treatment con hijos en orden, PatientName vacío, ToothColor común o «---», WorkParams solo si la configuración lo trae',async()=>{
 await configure({...configuration,patient_label:'nombre'});
 const nombre=`Paciente S46 SINTÉTICO ${randomUUID()}`,mk=async(shades)=>{const o=await exportable(sueltas.map((t,i)=>({...t,shade_other:shades[i]})));return o;};
 const comun=await mk(Array(5).fill('Color S46 SINTÉTICO')),r=await post(admin,path(comun.id)+'/exportar',exportBody(comun.dto));assert.equal(r.status,201,JSON.stringify(r.body));
 const buf=await contenido(r.body.attachment_id),xml=buf.toString('utf8');
 assert.equal(buf.subarray(0,3).toString('hex'),'efbbbf');assert.ok(!xml.slice(1).includes('﻿'));
 assert.ok(xml.slice(1).startsWith('<?xml version="1.0" encoding="utf-8"?>\r\n<Treatment>\r\n'));assert.ok(xml.endsWith('</Treatment>\r\n'));
 assert.ok(!/(?<!\r)\n/.test(xml),'solo CRLF');assert.ok(!/\t/.test(xml));
 const ls=lineas(xml).slice(0,-1);for(const l of ls){const sp=l.match(/^ */)[0].length;assert.equal(sp%2,0,`sangría de 2: «${l}»`);}
 assert.equal(ls[1],'<Treatment>');assert.equal(ls[0],'<?xml version="1.0" encoding="utf-8"?>');
 assert.ok(ls.includes('  <Teeth>')&&ls.includes('    <Tooth>')&&ls.some(l=>l==='      <Number>13</Number>'),'Teeth a 2, Tooth a 4, campos a 6');
 assert.deepEqual(hijos(xml),['DateTime','TrayNo','Notes','WorkParamsSHA','WorkParamsSignature','ProjectGUID','ProjectUniqueId','Teeth','Practice','Patient','DentalDBBuildDate','DentalDBProductName','DatabaseGUID','ToothColor','AntagonistType']);
 // PatientName vacío y nombre en PatientFirstName
 assert.ok(ls.includes('    <PatientName />'));const dto=await read(comun.id,admin,f.laboratory);assert.ok(xml.includes(`<PatientFirstName>${dto.header.patient_reference}</PatientFirstName>`));
 // TrayNo y firma vacíos; sin WorkParams en la configuración, ni huella ni bloque con contenido
 for(const t of['TrayNo','WorkParamsSignature','WorkParamsSHA'])assert.ok(ls.includes(`  <${t} />`),t+' vacío');
 // Sin WorkParams el bloque se omite, no sale vacío (decisión 29 de David, 2026-10-21).
 assert.ok(!/<WorkParams[ >]/.test(xml),'WorkParams omitido');
 // GUID y base32
 assert.ok(xml.includes(`<ProjectGUID>${comun.id}</ProjectGUID>`));assert.match(xml,/<ProjectUniqueId>[A-Z2-7]{26}<\/ProjectUniqueId>/);assert.match(xml,/<DatabaseGUID>f0000000-0000-4000-8000-000000000004<\/DatabaseGUID>/);assert.match(xml,/<AntagonistType>RegisteredJaws<\/AntagonistType>/);
 // ToothColor: común si todos los dientes lo comparten, «---» si no
 assert.ok(xml.includes('<ToothColor>Color S46 SINTÉTICO</ToothColor>'));assert.equal((xml.match(/<Color>Color S46 SINTÉTICO<\/Color>/g)||[]).length,5);
 const mixto=await mk(['Color A SINTÉTICO','Color A SINTÉTICO','Color B SINTÉTICO','Color A SINTÉTICO','Color A SINTÉTICO']),rm=await post(admin,path(mixto.id)+'/exportar',exportBody(mixto.dto));assert.equal(rm.status,201,JSON.stringify(rm.body));
 const xm=(await contenido(rm.body.attachment_id)).toString('utf8');assert.ok(xm.includes('<ToothColor>---</ToothColor>'));assert.ok(xm.includes('<Color>Color B SINTÉTICO</Color>'));
 // con folio configurado, el nombre no aparece
 await configure({...configuration,patient_label:'folio'});const fo=await exportable(sueltas),rf=await post(admin,path(fo.id)+'/exportar',exportBody(fo.dto));assert.equal(rf.status,201,JSON.stringify(rf.body));
 const xf=(await contenido(rf.body.attachment_id)).toString('utf8'),dfo=await read(fo.id,admin,f.laboratory);assert.ok(xf.includes(`<PatientFirstName>${dfo.cycle.folio}</PatientFirstName>`));assert.ok(!xf.includes(dfo.header.patient_reference));assert.ok(lineas(xf).includes('    <PatientName />'));
});

test('CA-156 (R-156): WorkParamsSHA que no coincide se rechaza sin archivo; el SHA recalculado se copia; WorkParamsSignature va vacío',async()=>{
 const xmlWp=Buffer.from('<WorkParameterDB><Name>SINTÉTICO S46</Name></WorkParameterDB>'),lzma=execFileSync('xz',['--compress','--stdout','--format=lzma'],{input:xmlWp,maxBuffer:2097152}),up=await http.post(admin,'/api/v1/captura/exocad/workparams',{content_base64:lzma.toString('base64')});
 assert.equal(up.status,201,JSON.stringify(up.body));const sha=createHash('sha1').update(xmlWp).digest('base64');assert.equal(up.body.work_params_sha,sha);
 const o=await exportable(sueltas),wp={...configuration,work_params_required:true,work_params_attachment_id:up.body.attachment_id};
 await configure({...wp,work_params_sha:createHash('sha1').update(Buffer.from('OTRO S46 SINTÉTICO')).digest('base64')});
 const bad=await post(admin,path(o.id)+'/exportar',exportBody(o.dto));assert.equal(bad.status,409,JSON.stringify(bad.body));assert.equal(bad.body.code,'CONFIGURACION_PENDIENTE');assert.match(bad.body.message,/WorkParamsSHA/);assert.equal(await exportaciones(o.id),0);
 await configure({...wp,work_params_sha:sha});const ok=await post(admin,path(o.id)+'/exportar',exportBody(o.dto));assert.equal(ok.status,201,JSON.stringify(ok.body));
 const x=(await contenido(ok.body.attachment_id)).toString('utf8'),ls=lineas(x);
 assert.ok(ls.includes(`  <WorkParamsSHA>${sha}</WorkParamsSHA>`));assert.ok(ls.includes(`  <WorkParams>${lzma.toString('base64')}</WorkParams>`));assert.ok(ls.includes('  <WorkParamsSignature />'));
 assert.deepEqual(hijos(x).slice(3,6),['WorkParamsSHA','WorkParamsSignature','WorkParams']);
 await configure(configuration);
});
