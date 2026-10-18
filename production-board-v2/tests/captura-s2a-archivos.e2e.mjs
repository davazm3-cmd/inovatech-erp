import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {chromium} from 'playwright';
import pg from 'pg';
import {cargarConfig,ownerDb,LAB_ID} from '../apps/api/src/config.js';
import {nuevaApp,cliente,sesion,owner,USERS} from '../apps/api/test-erp/helpers.js';

const env=process.env;
if(!/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(env.ERP_DB_NAME??'')||
 !/^302[1-9]$/.test(env.ERP_WEB_PORT??'')||!/^312[1-9]$/.test(env.ERP_API_PORT??'')||!env.ERP_OIDC_PORT)
 throw new Error('Archivos S2-A navegador exige arnés aislado.');
const base=`http://127.0.0.1:${env.ERP_WEB_PORT}`;
const portalUser='a0000000-0000-4000-8000-000000000006',adminUser='a0000000-0000-4000-8000-000000000001';

async function fixture(db){
 const c=await db.connect(),contexts={},orders={},workIds={},branches={};
 try{
  await c.query('BEGIN');
  const clinic=(await c.query(`SELECT cp.customer_id,cd.dentist_id FROM customer_profiles cp
   JOIN customer_dentists cd ON (cd.laboratory_id,cd.customer_id)=(cp.laboratory_id,cp.customer_id)
   WHERE cp.laboratory_id=$1 AND cp.code='CLN-001' AND cd.active ORDER BY cd.dentist_id LIMIT 1`,[LAB_ID])).rows[0];
  const independent=(await c.query(`SELECT cp.customer_id,cd.dentist_id FROM customer_profiles cp
   JOIN customers cu ON (cu.laboratory_id,cu.id)=(cp.laboratory_id,cp.customer_id)
   JOIN customer_dentists cd ON (cd.laboratory_id,cd.customer_id)=(cp.laboratory_id,cp.customer_id)
   WHERE cp.laboratory_id=$1 AND cu.kind='independent_dentist' AND cp.code IS NOT NULL AND cd.active
   ORDER BY cp.code LIMIT 1`,[LAB_ID])).rows[0];
  assert.ok(clinic&&independent,'clientes y dentistas sintéticos');
  branches.own=randomUUID();branches.other=randomUUID();
  for(const [id,label] of [[branches.own,'Propia'],[branches.other,'Otra']])await c.query(
   'INSERT INTO customer_branches(laboratory_id,id,customer_id,name,active,revision) VALUES($1,$2,$3,$4,true,1)',
   [LAB_ID,id,clinic.customer_id,`Sucursal ${label} S2-A SINTÉTICA`]);
  await c.query('UPDATE customer_dentists SET customer_branch_id=$4 WHERE laboratory_id=$1 AND customer_id=$2 AND dentist_id=$3',
   [LAB_ID,clinic.customer_id,clinic.dentist_id,branches.own]);
  const labContext=randomUUID();contexts.lab=labContext;
  await c.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,capture_duty) VALUES($1,$2,$3,'lab_staff','reception')",
   [LAB_ID,labContext,adminUser]);
  for(const permission of ['orders.read','orders.create'])await c.query(
   'INSERT INTO order_context_grants(laboratory_id,context_id,permission) VALUES($1,$2,$3)',[LAB_ID,labContext,permission]);
  for(const [name,kind,source,dentistId] of [
   ['admin','clinic_admin',clinic,null],['staff','clinic_staff',clinic,null],
   ['dentist','clinic_dentist',clinic,clinic.dentist_id],
   ['independent','independent_dentist',independent,independent.dentist_id]]){
   const context=randomUUID();contexts[name]=context;
   await c.query('INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,dentist_id) VALUES($1,$2,$3,$4,$5,$6)',
    [LAB_ID,context,portalUser,kind,source.customer_id,dentistId]);
   for(const permission of ['orders.read','orders.create',...(['clinic_staff','clinic_dentist'].includes(kind)?[]:['orders.economy.read'])])await c.query(
    'INSERT INTO order_context_grants(laboratory_id,context_id,permission) VALUES($1,$2,$3)',[LAB_ID,context,permission]);
  }
  const item=randomUUID();
  await c.query("INSERT INTO catalog_items(laboratory_id,id,category) VALUES($1,$2,'servicios')",[LAB_ID,item]);
  await c.query(`INSERT INTO catalog_item_versions(laboratory_id,item_id,version,display_name,unit,details_schema_version,
   synthetic,enabled,concept_class,search_key,charge_unit,material_mode,restoration_kind,business_days,service_group)
   VALUES($1,$2,1,'Archivos S2-A SINTÉTICO','conjunto','captura-colores-v1',true,true,'principal',
   'archivos-s2a-sintetico','cantidad','no_aplica','no_aplica',0,'digital')`,[LAB_ID,item]);
  for(const [name,source] of [['clinic',clinic],['independent',independent]]){
   const order=randomUUID(),work=randomUUID(),line=randomUUID();orders[name]=order;workIds[name]=work;
   await c.query(`INSERT INTO orders(laboratory_id,id,captured_by,submitted_by,submitted_at,contract_version,
    customer_id,capture_context_id,submitted_context_id,capture_schema)
    VALUES($1,$2,$3,$3,clock_timestamp(),2,$4,$5,$5,'captura-v1')`,
    [LAB_ID,order,adminUser,source.customer_id,labContext]);
   await c.query(`INSERT INTO order_header_versions(laboratory_id,order_id,header_revision,patient_reference,
    requesting_dentist_id,dentition,instructions,customer_branch_id,received_at,requested_due_date)
    VALUES($1,$2,1,$3,$4,'adulta','Archivos S2-A SINTÉTICOS',$5,clock_timestamp(),'2030-01-01')`,
    [LAB_ID,order,`Orden ${name} SINTÉTICA`,source.dentist_id,name==='clinic'?branches.own:null]);
   await c.query("INSERT INTO order_tooth_states(laboratory_id,order_id,header_revision,tooth,state) VALUES($1,$2,1,12,'ausente'),($1,$2,1,13,'implante')",
    [LAB_ID,order]);
   await c.query('INSERT INTO works(laboratory_id,id,order_id,position) VALUES($1,$2,$3,1)',[LAB_ID,work,order]);
   await c.query(`INSERT INTO work_versions(laboratory_id,work_id,work_revision,catalog_item_id,catalog_item_version,
    quantity,unit,details_schema_version,details,urgent,description,instructions,requested_due_date)
    VALUES($1,$2,1,$3,1,1,'conjunto','captura-colores-v1',$4::jsonb,true,$5,$6,NULL)`,
    [LAB_ID,work,item,JSON.stringify({colors:{work:{other:'A2'}}}),
     `Descripción ${name} SINTÉTICA`,`Instrucción del trabajo ${name} SINTÉTICA`]);
   await c.query(`INSERT INTO work_lines(laboratory_id,order_id,header_revision,work_id,work_revision,line_no,
    line_key,catalog_item_id,catalog_item_version,quantity) VALUES($1,$2,1,$3,1,1,$4,$5,1,1)`,
    [LAB_ID,order,work,line,item]);
   await c.query("INSERT INTO order_sent_items(laboratory_id,order_id,header_revision,item_no,kind,label,other_text) VALUES($1,$2,1,1,'otro','Otro','Archivo S2-A SINTÉTICO')",[LAB_ID,order]);
  }
  orders.privateDraft=randomUUID();
  await c.query(`INSERT INTO orders(laboratory_id,id,captured_by,submitted_by,submitted_at,submitted_context_id,
   contract_version,customer_id,capture_context_id,capture_schema)
   VALUES($1,$2,$3,NULL,NULL,NULL,2,$4,$5,'captura-v1')`,[LAB_ID,orders.privateDraft,adminUser,clinic.customer_id,labContext]);
  await c.query(`INSERT INTO order_header_versions(laboratory_id,order_id,header_revision,patient_reference,
   requesting_dentist_id,dentition,instructions) VALUES($1,$2,1,'Borrador privado S2-A SINTÉTICO',$3,'adulta','Privado S2-A SINTÉTICO')`,
   [LAB_ID,orders.privateDraft,clinic.dentist_id]);
  await c.query("INSERT INTO order_sent_items(laboratory_id,order_id,header_revision,item_no,kind,label,other_text) VALUES($1,$2,1,1,'otro','Otro','Borrador S2-A SINTÉTICO')",
   [LAB_ID,orders.privateDraft]);
  const draftWork=randomUUID(),draftLine=randomUUID();
  await c.query('INSERT INTO works(laboratory_id,id,order_id,position) VALUES($1,$2,$3,1)',
   [LAB_ID,draftWork,orders.privateDraft]);
  await c.query(`INSERT INTO work_versions(laboratory_id,work_id,work_revision,catalog_item_id,catalog_item_version,
   quantity,unit,details_schema_version,details,urgent)
   VALUES($1,$2,1,$3,1,1,'conjunto','captura-colores-v1',$4::jsonb,false)`,
   [LAB_ID,draftWork,item,JSON.stringify({colors:{work:{other:'A2'}}})]);
  await c.query(`INSERT INTO work_lines(laboratory_id,order_id,header_revision,work_id,work_revision,line_no,
   line_key,catalog_item_id,catalog_item_version,quantity) VALUES($1,$2,1,$3,1,1,$4,$5,1,1)`,
   [LAB_ID,orders.privateDraft,draftWork,draftLine,item]);
  const revision=(await c.query('SELECT revision::text FROM customer_portal_settings WHERE laboratory_id=$1 AND customer_id=$2',
   [LAB_ID,clinic.customer_id])).rows[0]?.revision??'0';
  const operation=randomUUID();
  await c.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash) VALUES($1,$2,$3,'guardarPoliticasCaptura','SINTETICO-S2A-ARCHIVOS')",
   [LAB_ID,adminUser,operation]);
  await c.query("SELECT capture_save_policy($1,$2,$3,'ambos',false,ARRAY['ordenes']::text[],'todos',NULL,false,$4,'Archivos S2-A SINTÉTICOS')",
   [adminUser,operation,clinic.customer_id,revision]);
  await c.query("UPDATE operations SET status='confirmed',http_status=200,result='{}' WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3",
   [LAB_ID,adminUser,operation]);
  const configOperation=randomUUID();
  await c.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash) VALUES($1,$2,$3,'guardarConfiguracion','SINTETICO-S2A-VERSIONES')",
   [LAB_ID,adminUser,configOperation]);
  const duplicateRevision=(await c.query("SELECT (coalesce(max(revision),0)+1)::text AS revision FROM settings_versions WHERE laboratory_id=$1 AND scope='ordenes.duplicados'",[LAB_ID])).rows[0].revision;
  await c.query("INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason) VALUES($1,'ordenes.duplicados',$2,$3,$4,$5,'Historia S2-A SINTÉTICA')",
   [LAB_ID,duplicateRevision,JSON.stringify({valor:24,unidad:'horas'}),adminUser,configOperation]);
  await c.query("INSERT INTO settings_current(laboratory_id,scope,revision) VALUES($1,'ordenes.duplicados',$2) ON CONFLICT(laboratory_id,scope) DO UPDATE SET revision=excluded.revision",
   [LAB_ID,duplicateRevision]);
  await c.query("UPDATE operations SET status='confirmed',http_status=200,result='{}' WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3",
   [LAB_ID,adminUser,configOperation]);
  await c.query('COMMIT');
  return {contexts,orders,workIds,branches,dentists:{clinic:clinic.dentist_id,independent:independent.dentist_id}};
 }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
}

async function login(browser,name){
 const context=await browser.newContext(),page=await context.newPage(),errors=[];
 page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(30000);
 await page.goto(`${base}/captura/ordenes`);
 await page.getByRole('button',{name:'Iniciar sesión',exact:true}).click();
 await page.waitForURL(u=>u.port===String(env.ERP_OIDC_PORT));
 await page.locator('#username').fill(name==='lab'||name==='lab_admin'?'admin-lab':name.startsWith('lab_')?name.slice(4):'logistica');
 await page.locator('#password').fill('Sintetico-local-123!');
 await page.locator('#kc-login').click();await page.waitForURL(u=>u.toString().startsWith(base));
 return {context,page,errors};
}

test('S2-A datos clínicos, archivos, notas, historia y chat: cada audiencia ve solo sus datos',{timeout:180000},async()=>{
 const db=new pg.Pool(ownerDb(cargarConfig()));let browser,app;const contextosEfimeros=[];
 try{
  const {contexts,orders,workIds,branches,dentists}=await fixture(db);
  app=await nuevaApp({dispatcher:false});const http=cliente(app),lab=await sesion('admin');
  for(const scope of ['clinic','independent']){
   const path=`/api/v1/captura/ordenes/${orders[scope]}`;
   const before=await http.raw(lab,{url:path,headers:{'x-order-context':contexts.lab}});
   assert.equal(before.status,200,`${scope}: orden previa a edición`);
   const dto=before.body;
   const edit={contract_version:'2',context_id:contexts.lab,customer_id:dto.customer_id,
    expected_revision:dto.revision,reason:'Edición de instrucciones S2-A SINTÉTICA',
    header:{patient_reference:dto.header.patient_reference,requesting_dentist_id:dto.header.requesting_dentist_id,
     dentition:dto.header.dentition,received_at:dto.header.received_at,requested_due_date:dto.header.requested_due_date,
     instructions:`Instrucciones versionadas ${scope} SINTÉTICAS`},tooth_states:dto.tooth_states,
    works:dto.works.map(w=>({client_work_key:w.work_id,work_id:w.work_id,catalog_item_id:w.catalog_item_id,
     catalog_item_version:w.catalog_item_version,quantity:w.quantity,description:w.description,
     instructions:w.instructions,urgent:w.urgent,requested_due_date:w.requested_due_date,details:w.details,lines:w.lines}))};
   const changed=await http.post(lab,`${path}/edicion`,{edit,expected_admin_revision:dto.admin_revision,reenviar:false,quote_reference:null},
    {extraHeaders:{'x-order-context':contexts.lab}});
   assert.equal(changed.status,200,`${scope}: edición real ${JSON.stringify(changed.body)}`);
  }
  const proofCode=`s2a-${randomUUID().slice(0,8)}`;
  await owner.query("INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,attributes) VALUES($1,$2,'pruebas',$3,'Prueba S2-A SINTÉTICA',$4)",
   [LAB_ID,randomUUID(),proofCode,JSON.stringify({tipos_trabajo:['servicios']})]);
  for(const scope of ['clinic','independent']){
   const proof=await http.post(lab,`/api/v1/captura/ordenes/${orders[scope]}/pruebas`,
    {context_id:contexts.lab,kind:'catalogo',proof_code:proofCode,work_id:workIds[scope]});
   assert.equal(proof.status,201,`${scope}: prueba creada ${JSON.stringify(proof.body)}`);
  }
  const body=Buffer.from('%PDF-1.4\nArchivo S2-A SINTÉTICO\n%%EOF');
  for(const [scope,orderId] of Object.entries(orders).filter(([scope])=>scope!=='privateDraft'))for(const visibility of ['compartida','comercial','interna']){
   const name=`${scope}-${visibility}-S2A.pdf`;
   const r=await http.raw(lab,{method:'POST',url:`/api/v1/archivos?${new URLSearchParams({entidad:'orden',id:orderId,nombre:name,visibilidad:visibility})}`,
    payload:body,headers:{'content-type':'application/octet-stream','idempotency-key':randomUUID()}});
   assert.equal(r.status,201,`${name}: ${JSON.stringify(r.body)}`);
  }
  for(const orderId of [orders.clinic,orders.independent]){
   const note=await http.post(lab,`/api/v1/tablero/ordenes/${orderId}/notas`,{
    body:'Nota privada de archivos S2-A SINTÉTICA',category:'operativa',type:'aviso',priority:'normal'});
   assert.equal(note.status,201,JSON.stringify(note.body));
   const message=await http.post(lab,`/api/v1/captura/ordenes/${orderId}/mensajes`,{
    text:'Mensaje compartido S2-A SINTÉTICO'});
   assert.equal(message.status,201,JSON.stringify(message.body));
  }
  const portalSession=await sesion(portalUser);
  for(const name of ['admin','staff','dentist','independent']){
   const scope=name==='independent'?'independent':'clinic';
   const detail=await http.raw(portalSession,{url:`/api/v1/captura/ordenes/${orders[scope]}`,
    headers:{'x-order-context':contexts[name]}});
   assert.equal(detail.status,200,`${name}: detalle propio`);
   assert.equal(detail.body.order_id,orders[scope],`${name}: identidad de orden`);
   assert.match(detail.body.customer_id,/^[0-9a-f-]{36}$/i,`${name}: cliente`);
   assert.equal(detail.body.header.patient_reference,`Orden ${scope} SINTÉTICA`,`${name}: paciente`);
   assert.equal(detail.body.header.requesting_dentist_id,dentists[scope],`${name}: solicitante`);
   assert.equal(detail.body.header.customer_branch_id,scope==='clinic'?branches.own:null,`${name}: sucursal`);
   assert.equal(detail.body.header.requested_due_date,'2030-01-01',`${name}: fecha`);
   assert.equal(detail.body.header_revision,'2',`${name}: versión de cabecera`);
   assert.equal(detail.body.works[0].work_revision,'1',`${name}: versión de trabajo sin cambios`);
   assert.equal(detail.body.works[0].catalog_item_version,'1',`${name}: versión de concepto`);
   assert.equal(detail.body.works[0].lines.length,1,`${name}: renglón`);
   assert.equal(detail.body.works[0].urgent,true,`${name}: urgencia`);
   assert.equal(detail.body.works[0].planned_proofs[0].name,'Prueba S2-A SINTÉTICA',`${name}: prueba planificada`);
   assert.equal(detail.body.sent_items[0].other_text,'Archivo S2-A SINTÉTICO',`${name}: elemento enviado`);
   assert.equal(detail.body.cycle.review_status,'en_revision',`${name}: estado de revisión`);
   assert.doesNotMatch(JSON.stringify(detail.body),/"(?:internal_cost|remuneration)"\s*:/,name);
   const history=await http.raw(portalSession,{url:`/api/v1/captura/ordenes/${orders[scope]}/historia`,
    headers:{'x-order-context':contexts[name]}});
   assert.equal(history.status,200,`${name}: ${JSON.stringify(history.body)}`);
   const instruction=history.body.items.find(event=>event.changes?.some(change=>change.field==='Instrucciones'&&change.after===`Instrucciones versionadas ${scope} SINTÉTICAS`));
   assert.ok(instruction,`${name}: instrucciones con versión`);
   assert.equal(instruction.actor_id,adminUser,`${name}: autor de instrucción`);
   assert.ok(instruction.at,`${name}: fecha de instrucción`);
   assert.equal(history.body.items.filter(item=>item.type==='archivo_subido').length,
    name==='admin'||name==='independent'?2:1,`${name}: solo archivos permitidos en historia`);
   assert.ok(!history.body.items.some(item=>item.type==='nota_creada'),`${name}: sin evento de nota interna`);
   assert.doesNotMatch(JSON.stringify(history.body),/Nota privada de archivos S2-A SINTÉTICA/);
   assert.doesNotMatch(JSON.stringify(history.body),/"(?:internal_cost|remuneration)"\s*:/,name);
   assert.equal('outputs' in history.body,false,`${name}: sin bitácora interna de salidas`);
   const other=scope==='clinic'?'independent':'clinic';
   const outside=await http.raw(portalSession,{url:`/api/v1/captura/ordenes/${orders[other]}/historia`,
    headers:{'x-order-context':contexts[name]}});
   assert.equal(outside.status,404,`${name}: historia fuera de cliente`);
   assert.ok(!('items' in outside.body),name);
   const chatPath=`/api/v1/captura/ordenes/${orders[scope]}/mensajes`;
   const chat=await http.raw(portalSession,{url:chatPath,headers:{'x-order-context':contexts[name]}});
   assert.equal(chat.status,200,`${name}: ${JSON.stringify(chat.body)}`);
   assert.ok(chat.body.items.some(item=>item.body==='Mensaje compartido S2-A SINTÉTICO'),name);
   assert.doesNotMatch(JSON.stringify(chat.body),/Nota privada de archivos|internal_cost|remuneration/);
   const reply=await http.post(portalSession,chatPath,{context_id:contexts[name],text:`Respuesta ${name} S2-A SINTÉTICA`},
    {extraHeaders:{'x-order-context':contexts[name]}});
   assert.equal(reply.status,201,`${name}: ${JSON.stringify(reply.body)}`);
   const repeated=await http.raw(portalSession,{url:chatPath,headers:{'x-order-context':contexts[name]}});
   assert.ok(repeated.body.items.some(item=>item.body===`Respuesta ${name} S2-A SINTÉTICA`),name);
   const outsideChat=await http.raw(portalSession,{url:`/api/v1/captura/ordenes/${orders[other]}/mensajes`,
    headers:{'x-order-context':contexts[name]}});
   assert.equal(outsideChat.status,403,`${name}: chat fuera de cliente`);
   assert.ok(!('items' in outsideChat.body),name);
  }
  await owner.query('UPDATE order_contexts SET branch_scope_restricted=true WHERE laboratory_id=$1 AND id=$2',
   [LAB_ID,contexts.staff]);
  await owner.query(`INSERT INTO order_context_branch_scope(laboratory_id,context_id,customer_id,branch_id)
   SELECT $1,$2,customer_id,$3 FROM order_contexts WHERE laboratory_id=$1 AND id=$2`,
   [LAB_ID,contexts.staff,branches.other]);
  const wrongBranch=await http.raw(portalSession,{url:`/api/v1/captura/ordenes/${orders.clinic}`,
   headers:{'x-order-context':contexts.staff}});
  assert.equal(wrongBranch.status,404,'personal fuera de sucursal no recibe orden');
  assert.ok(!('header' in wrongBranch.body)&&!('works' in wrongBranch.body));
  await owner.query('UPDATE order_context_branch_scope SET branch_id=$3 WHERE laboratory_id=$1 AND context_id=$2',
   [LAB_ID,contexts.staff,branches.own]);
  const ownBranch=await http.raw(portalSession,{url:`/api/v1/captura/ordenes/${orders.clinic}`,
   headers:{'x-order-context':contexts.staff}});
  assert.equal(ownBranch.status,200,'personal en sucursal propia recupera la orden');
  const labContexts={admin:contexts.lab};
  const clinicCustomer=(await owner.query('SELECT customer_id FROM orders WHERE laboratory_id=$1 AND id=$2',
   [LAB_ID,orders.clinic])).rows[0].customer_id;
  for(const name of ['admin','recepcion','coordinador','tecnico','calidad','finanzas','logistica','direccion']){
   const labSession=await sesion(name),context=name==='admin'?contexts.lab:randomUUID();
   labContexts[name]=context;
   if(name!=='admin'){
    await owner.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,capture_duty) VALUES($1,$2,$3,'lab_staff',$4,'reception')",
     [LAB_ID,context,USERS[name],clinicCustomer]);
    contextosEfimeros.push(context);
    await owner.query("INSERT INTO order_context_grants(laboratory_id,context_id,permission) VALUES($1,$2,'orders.read')",
     [LAB_ID,context]);
   }
   const history=await http.raw(labSession,{url:`/api/v1/captura/ordenes/${orders.clinic}/historia`,
    headers:{'x-order-context':context}});
   assert.equal(history.status,200,`${name}: historia nativa del laboratorio`);
   assert.doesNotMatch(JSON.stringify(history.body),/"(?:internal_cost|remuneration)"\s*:/,name);
   assert.ok(history.body.items.some(item=>item.type==='archivo_subido'),name);
   assert.ok(history.body.items.some(item=>item.type==='nota_creada'),`${name}: nota en historia interna`);
   const chat=await http.raw(labSession,{url:`/api/v1/captura/ordenes/${orders.clinic}/mensajes`,
    headers:{'x-order-context':context}});
   assert.equal(chat.status,200,`${name}: chat nativo del laboratorio`);
   assert.doesNotMatch(JSON.stringify(chat.body),/"(?:internal_cost|remuneration)"\s*:/,name);
   assert.ok(chat.body.items.some(item=>item.body==='Mensaje compartido S2-A SINTÉTICO'),name);
   const detail=await http.raw(labSession,{url:`/api/v1/captura/ordenes/${orders.clinic}`,
    headers:{'x-order-context':context}});
   assert.equal(detail.status,200,`${name}: detalle nativo del laboratorio`);
   assert.equal(detail.body.header.patient_reference,'Orden clinic SINTÉTICA',`${name}: paciente`);
   assert.equal(detail.body.header.requesting_dentist_id,dentists.clinic,`${name}: solicitante`);
   assert.equal(detail.body.header.customer_branch_id,branches.own,`${name}: sucursal`);
   assert.equal(detail.body.header.requested_due_date,'2030-01-01',`${name}: fecha`);
   assert.equal(detail.body.header_revision,'2',`${name}: versión de cabecera`);
   assert.equal(detail.body.works[0].work_revision,'1',`${name}: versión de trabajo sin cambios`);
   assert.equal(detail.body.works[0].catalog_item_version,'1',`${name}: versión de concepto`);
   assert.equal(detail.body.works[0].lines.length,1,`${name}: renglón`);
   assert.equal(detail.body.works[0].urgent,true,`${name}: urgencia`);
   assert.equal(detail.body.works[0].planned_proofs[0].name,'Prueba S2-A SINTÉTICA',`${name}: prueba planificada`);
   assert.equal(detail.body.sent_items[0].other_text,'Archivo S2-A SINTÉTICO',`${name}: elemento enviado`);
   assert.equal(detail.body.cycle.review_status,'en_revision',`${name}: estado de revisión`);
   assert.doesNotMatch(JSON.stringify(detail.body),/"(?:internal_cost|remuneration)"\s*:/,name);
   const archivePath=`/api/v1/captura/ordenes/${orders.clinic}/archivo-vista`;
   const archived=await http.post(labSession,`${archivePath}/archivar`,{context_id:context});
   assert.equal(archived.status,200,`${name}: archivar su vista`);
   const personal=await http.raw(labSession,{url:archivePath,headers:{'x-order-context':context}});
   assert.equal(personal.body.archived,true,`${name}: archivo propio`);
   const clinicView=await http.raw(portalSession,{url:archivePath,headers:{'x-order-context':contexts.admin}});
   assert.equal(clinicView.body.archived,name==='logistica',`${name}: archivo personal compartido por actor, no por contexto`);
   const restored=await http.post(labSession,`${archivePath}/restaurar`,{context_id:context});
   assert.equal(restored.status,200,`${name}: restaurar su vista`);
   assert.equal((await http.raw(labSession,{url:archivePath,headers:{'x-order-context':context}})).body.archived,false,name);
   const written=await http.post(labSession,`/api/v1/captura/ordenes/${orders.clinic}/mensajes`,
    {context_id:context,text:`Respuesta laboratorio ${name} S2-A SINTÉTICA`});
   assert.equal(written.status,201,`${name}: escribe chat nativo`);
   const privateRead=await http.raw(labSession,{url:`/api/v1/captura/ordenes/${orders.privateDraft}/mensajes`,
    headers:{'x-order-context':context}});
   assert.equal(privateRead.status,name==='admin'?409:403,`${name}: borrador privado`);
   assert.ok(!('items' in privateRead.body),name);
  }
  const allLabChat=await http.raw(lab,{url:`/api/v1/captura/ordenes/${orders.clinic}/mensajes`,
   headers:{'x-order-context':contexts.lab}});
  assert.equal(allLabChat.status,200);
  assert.equal(allLabChat.body.items.filter(item=>item.body?.startsWith('Respuesta laboratorio')).length,8);
  assert.equal((await http.get(lab,'/api/v1/configuracion/auditoria')).status,200);
  assert.equal((await http.get(await sesion('logistica'),'/api/v1/configuracion/auditoria')).status,403,
   'Logística lee historia de su orden, no auditoría general');
  browser=await chromium.launch();
  for(const name of ['lab','admin','staff','dentist','independent']){
   const actor=await login(browser,name);
   try{
    const scope=name==='independent'?'independent':'clinic';
   if(name!=='lab'){
    const other=scope==='clinic'?'independent':'clinic';
    const deniedResponse=actor.page.waitForResponse(response=>response.url().includes(`/api/v1/captura/ordenes/${orders[other]}`)
     &&response.request().method()==='GET');
    await actor.page.goto(`${base}/captura/ordenes/${orders[other]}?context=${contexts[name]}`);
    assert.equal((await deniedResponse).status(),404,`${name}: detalle ajeno rechazado`);
    assert.equal(await actor.page.getByText(`Orden ${other} SINTÉTICA`).count(),0,
     `${name}: orden ajena ausente de la pantalla`);
   }
    await actor.page.goto(`${base}/captura/ordenes/${orders[scope]}?context=${contexts[name]}`);
    const panel=actor.page.getByRole('region',{name:'Archivos y escaneos'});
    await panel.waitFor();
    await panel.getByText(`${scope}-compartida-S2A.pdf`,{exact:true}).waitFor();
    const patient=actor.page.getByRole('textbox',{name:/Nombre o referencia del paciente/});
    assert.equal(await patient.inputValue(),`Orden ${scope} SINTÉTICA`,`${name}: cabecera operativa`);
    assert.equal(await actor.page.getByRole('textbox',{name:/Instrucciones generales/}).inputValue(),
     `Instrucciones versionadas ${scope} SINTÉTICAS`,`${name}: instrucciones clínicas`);
    assert.equal(await actor.page.getByRole('textbox',{name:/Descripción del trabajo 1/}).inputValue(),
     `Descripción ${scope} SINTÉTICA`,`${name}: descripción del trabajo`);
    assert.equal(await actor.page.getByRole('textbox',{name:/Instrucciones del trabajo 1/}).inputValue(),
     `Instrucción del trabajo ${scope} SINTÉTICA`,`${name}: instrucción del trabajo`);
    const dentist=actor.page.getByRole('combobox',{name:/Dentista solicitante/});
    await dentist.locator(`option[value="${dentists[scope]}"]`).waitFor({state:'attached'});
    assert.equal(await dentist.inputValue(),dentists[scope],`${name}: dentista solicitante`);
    assert.equal(await actor.page.getByLabel('Fecha deseada',{exact:true}).inputValue(),'2030-01-01',
     `${name}: fecha deseada`);
    assert.equal(await actor.page.getByRole('checkbox',{name:'Urgente'}).first().isChecked(),true,`${name}: urgencia`);
    await actor.page.getByText('Prueba S2-A SINTÉTICA').first().waitFor();
    await actor.page.getByText('Estado de la orden',{exact:true}).waitFor();
    await actor.page.getByRole('button',{name:'Diente 13, implante'}).waitFor();
    await actor.page.getByRole('button',{name:'Diente 12, ausente'}).waitFor();
    assert.equal(await actor.page.getByRole('textbox',{name:'Color del trabajo: Otro'}).inputValue(),'A2',
     `${name}: color clínico`);
    const names=await panel.locator('li > strong').allTextContents();
    const expected=(name==='lab'?['compartida','comercial','interna']:
     name==='admin'||name==='independent'?['compartida','comercial']:['compartida'])
     .map(kind=>`${scope}-${kind}-S2A.pdf`).sort();
    assert.deepEqual(names.sort(),expected,name);
    const notes=actor.page.getByRole('region',{name:'Notas internas'});
    if(name==='lab'){
     await notes.waitFor();
     await notes.getByText('Nota privada de archivos S2-A SINTÉTICA').waitFor();
    }else{
     assert.equal(await notes.count(),0,`${name}: panel privado ausente`);
     assert.equal(await actor.page.getByText('Nota privada de archivos S2-A SINTÉTICA').count(),0,name);
    }
    const history=actor.page.getByRole('region',{name:'Historia de la orden'});
    const archive=actor.page.getByRole('region',{name:'Caso y archivo de la orden'});
    await archive.getByRole('button',{name:'Archivar en mi vista'}).waitFor();
    await history.locator('summary',{hasText:'Historia'}).first().click();
    await history.locator('ol > li').first().waitFor();
    assert.match(await history.innerText(),/Archivo subido|Archivo agregado|Archivo adjunto/i,`${name}: archivo en historia`);
    const editEvent=history.locator('ol > li').filter({hasText:'Orden editada'}).first();
    await editEvent.getByText('Diferencias (1)').click();
    assert.match(await editEvent.innerText(),new RegExp(`Después: Instrucciones versionadas ${scope} SINTÉTICAS`),`${name}: Historia de instrucción`);
    assert.match(await editEvent.innerText(),/Ana García · Admin SINTÉTICA/,`${name}: autor en pantalla`);
    assert.equal(await editEvent.locator('time').count(),1,`${name}: fecha en pantalla`);
    if(name==='lab')assert.match(await history.innerText(),/Nota privada de archivos S2-A SINTÉTICA/);
    else assert.doesNotMatch(await history.innerText(),/Nota privada de archivos S2-A SINTÉTICA/,name);
    const chat=actor.page.getByRole('region',{name:'Chat de la orden'});
    await chat.getByText('Abrir chat de la orden').click();
    await chat.getByText('Mensaje compartido S2-A SINTÉTICO').waitFor();
    assert.doesNotMatch(await chat.innerText(),/Nota privada de archivos S2-A SINTÉTICA/,name);
    assert.doesNotMatch(await actor.page.locator('body').innerText(),/Costo interno|Remuneración/i,
     `${name}: sin costos o remuneración en Captura`);
    if(name==='admin'){
     await actor.page.getByText('Ayuda de captura').click();
     const help=actor.page.getByRole('navigation',{name:'Temas de captura'});
     await help.getByText('Archivos y privacidad').click();
     assert.match(await help.getByText('Elija la clasificación permitida',{exact:false}).innerText(),/el portal no recibe archivos internos/i);
     await help.getByText('Historia de la orden').click();
     await help.getByText('Abra Historia para consultar versiones',{exact:false}).waitFor();
     await help.getByText('Mensajes y lectura').click();
     await help.getByText('Un borrador privado no admite mensajes',{exact:false}).waitFor();
     await help.getByText('Archivo personal de órdenes').click();
     await help.getByText('Archivar oculta la orden únicamente de la vista de la misma persona',{exact:false}).waitFor();
     await help.getByText('Capturar y guardar un borrador').click();
     await help.getByText('El administrador de clínica ve las órdenes de su clínica',{exact:false}).waitFor();
    }
    if(name==='lab'){
     await actor.page.goto(`${base}/`);
     const directory=actor.page.getByRole('navigation',{name:'Módulos principales'}).getByRole('button',{name:/Dentistas/});
     await directory.click();
     await actor.page.getByRole('heading',{name:'Dentistas'}).waitFor();
     const options=await actor.page.request.get(`${base}/api/v1/dentistas/opciones`);
     assert.equal(options.status(),200,'Administración abre el directorio del laboratorio');
    }
    assert.deepEqual(actor.errors,[],name);
   }finally{await actor.context.close();}
  }
  for(const name of ['lab_recepcion','lab_coordinador','lab_tecnico','lab_calidad','lab_finanzas','lab_logistica','lab_direccion']){
   const role=name.slice(4),actor=await login(browser,name);
   try{
    const detailResponse=role==='recepcion'?actor.page.waitForResponse(response=>
     new URL(response.url()).pathname===`/api/v1/captura/ordenes/${orders.clinic}`&&response.request().method()==='GET'):null;
    await actor.page.goto(`${base}/captura/ordenes/${orders.clinic}?context=${labContexts[role]}`);
    if(detailResponse){
     const response=await detailResponse;
     assert.equal(response.status(),200,`Recepción UI: ${await response.text()}`);
    }
    await actor.page.waitForFunction(()=>Array.from(document.querySelectorAll('textarea')).some(input=>input.value==='Orden clinic SINTÉTICA'));
    assert.equal(await actor.page.getByRole('textbox',{name:/Nombre o referencia del paciente/}).inputValue(),
     'Orden clinic SINTÉTICA',`${role}: paciente operativo`);
    assert.equal(await actor.page.getByRole('textbox',{name:/Instrucciones generales/}).inputValue(),
     'Instrucciones versionadas clinic SINTÉTICAS',`${role}: instrucciones generales`);
    assert.equal(await actor.page.getByRole('textbox',{name:/Descripción del trabajo 1/}).inputValue(),
     'Descripción clinic SINTÉTICA',`${role}: descripción del trabajo`);
    assert.equal(await actor.page.getByRole('combobox',{name:/Dentista solicitante/}).inputValue(),dentists.clinic,
     `${role}: solicitante`);
    assert.equal(await actor.page.getByLabel('Fecha deseada',{exact:true}).inputValue(),'2030-01-01',
     `${role}: fecha deseada`);
    assert.equal(await actor.page.getByRole('checkbox',{name:'Urgente'}).first().isChecked(),true,`${role}: urgencia`);
    await actor.page.getByText('Prueba S2-A SINTÉTICA').first().waitFor();
    await actor.page.getByText('Estado de la orden',{exact:true}).waitFor();
    await actor.page.getByRole('button',{name:'Diente 13, implante'}).waitFor();
    assert.equal(await actor.page.getByRole('textbox',{name:'Color del trabajo: Otro'}).inputValue(),'A2',
     `${role}: color clínico aun sin facultad de captura`);
    const history=actor.page.getByRole('region',{name:'Historia de la orden'});
    const archive=actor.page.getByRole('region',{name:'Caso y archivo de la orden'});
    await archive.getByRole('button',{name:'Archivar en mi vista'}).waitFor();
    assert.equal(await archive.getAttribute('data-help-id'),'captura.archivo-vista');
    await history.locator('summary',{hasText:'Historia'}).first().click();
    await history.getByText('Nota privada de archivos S2-A SINTÉTICA').waitFor();
    const chat=actor.page.getByRole('region',{name:'Chat de la orden'});
    await chat.getByText('Abrir chat de la orden').click();
    await chat.getByText('Mensaje compartido S2-A SINTÉTICO').waitFor();
    assert.doesNotMatch(await actor.page.locator('body').innerText(),/Costo interno|Remuneración/i,
     `${role}: sin costos o remuneración en Captura`);
    await actor.page.goto(`${base}/`);
    const directory=actor.page.getByRole('navigation',{name:'Módulos principales'}).getByRole('button',{name:/Dentistas/});
    if(['tecnico','calidad'].includes(role))assert.equal(await directory.count(),0,`${role}: directorio oculto`);
    else{
     await directory.click();
     await actor.page.getByRole('heading',{name:'Dentistas'}).waitFor();
     const options=await actor.page.request.get(`${base}/api/v1/dentistas/opciones`);
     assert.equal(options.status(),200,`${role}: directorio permitido`);
    }
    assert.deepEqual(actor.errors,[],name);
   }finally{await actor.context.close();}
  }
  for(const name of ['admin','staff','dentist','independent']){
   await owner.query("DELETE FROM order_context_grants WHERE laboratory_id=$1 AND context_id=$2 AND permission='orders.read'",
    [LAB_ID,contexts[name]]);
   const scope=name==='independent'?'independent':'clinic';
   const denied=await http.raw(portalSession,{url:`/api/v1/captura/ordenes/${orders[scope]}/historia`,
    headers:{'x-order-context':contexts[name]}});
   assert.equal(denied.status,403,`${name}: historia tras revocación`);
   assert.ok(!('items' in denied.body),name);
   const deniedChat=await http.raw(portalSession,{url:`/api/v1/captura/ordenes/${orders[scope]}/mensajes`,
    headers:{'x-order-context':contexts[name]}});
   assert.equal(deniedChat.status,403,`${name}: chat tras revocación`);
   assert.ok(!('items' in deniedChat.body),name);
  }
  await owner.query(`DELETE FROM role_permissions rp USING user_roles ur WHERE rp.laboratory_id=$1
   AND ur.laboratory_id=rp.laboratory_id AND ur.role_id=rp.role_id AND ur.user_id=$2
   AND rp.permission='ordenes.leer'`,[LAB_ID,USERS.logistica]);
  const revokedLab=await sesion('logistica');
  const deniedHistory=await http.raw(revokedLab,{url:`/api/v1/captura/ordenes/${orders.clinic}/historia`,
   headers:{'x-order-context':labContexts.logistica}});
  assert.equal(deniedHistory.status,403,'sin ordenes.leer no hay historia del laboratorio');
  assert.ok(!('items' in deniedHistory.body));
  const deniedChat=await http.raw(revokedLab,{url:`/api/v1/captura/ordenes/${orders.clinic}/mensajes`,
   headers:{'x-order-context':labContexts.logistica}});
  assert.equal(deniedChat.status,403,'sin ordenes.leer no hay chat del laboratorio');
  assert.ok(!('items' in deniedChat.body));
  const archiveBefore=(await owner.query('SELECT count(*)::int AS n FROM order_archive_events WHERE laboratory_id=$1 AND order_id=$2 AND user_id=$3',
   [LAB_ID,orders.clinic,USERS.logistica])).rows[0].n;
  const deniedArchive=await http.post(revokedLab,`/api/v1/captura/ordenes/${orders.clinic}/archivo-vista/archivar`,
   {context_id:labContexts.logistica});
  assert.equal(deniedArchive.status,403,'sin ordenes.leer no archiva');
  assert.ok(!('archived' in deniedArchive.body));
  assert.equal((await owner.query('SELECT count(*)::int AS n FROM order_archive_events WHERE laboratory_id=$1 AND order_id=$2 AND user_id=$3',
   [LAB_ID,orders.clinic,USERS.logistica])).rows[0].n,archiveBefore,'403 sin evento');
 }finally{
  await browser?.close();await app?.close();
  // Estado compartido: estos contextos de personal ligados a Clínica A solo leen; si siguen activos, otras pruebas
  // que eligen «Clínica A» en /alta-local los toman y no ven solicitantes. Las órdenes y la auditoría quedan.
  if(contextosEfimeros.length)await owner.query('UPDATE order_contexts SET active=false WHERE laboratory_id=$1 AND id=ANY($2::uuid[])',[LAB_ID,contextosEfimeros]);
  await owner.end();await db.end();
 }
});
