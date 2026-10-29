import {mediosActuales} from './captura-medios-e2e.mjs';
// REAL OIDC/API/DB; ejecutar únicamente con el arnés propietario. Sin respuestas de producto simuladas.
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {chromium} from 'playwright';
import pg from 'pg';
import {cargarConfig,ownerDb,LAB_ID} from '../apps/api/src/config.js';
const env=process.env;
if(!/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(env.ERP_DB_NAME??'')||!/^302[1-9]$/.test(env.ERP_WEB_PORT??'')||!/^312[1-9]$/.test(env.ERP_API_PORT??'')||!env.ERP_OIDC_PORT)throw new Error('Exige base/web/API/OIDC propios del arnés.');
const base=`http://127.0.0.1:${env.ERP_WEB_PORT}`,run=randomUUID().slice(0,8),lab=LAB_ID;
const users={admin:'a0000000-0000-4000-8000-000000000001',portal:'a0000000-0000-4000-8000-000000000006'};
const f=Object.fromEntries(['customer','dentist','item','money','staff','laboratory'].map(k=>[k,randomUUID()]));
const evidence=join(env.ERP_CAPTURA_EVIDENCIA_DIR??'/private/tmp/captura-portal-browser-evidencia',run);
const patient=()=>`Paciente navegador PORTAL SINTÉTICO ${randomUUID()}`;
async function fixture(db){const c=await db.connect();try{await c.query('BEGIN');
 await c.query("INSERT INTO customers(laboratory_id,id,kind,display_name)VALUES($1,$2,'clinic',$3)",[lab,f.customer,`Clínica navegador SINTÉTICA ${run}`]);
 await c.query("INSERT INTO customer_profiles(laboratory_id,customer_id,code,status)VALUES($1,$2,$3,'activo')",[lab,f.customer,`UI-${run}`]);
 await c.query('INSERT INTO dentists(laboratory_id,id,display_name)VALUES($1,$2,$3)',[lab,f.dentist,`Dentista navegador SINTÉTICO ${run}`]);
 await c.query('INSERT INTO customer_dentists(laboratory_id,customer_id,dentist_id)VALUES($1,$2,$3)',[lab,f.customer,f.dentist]);
 for(const[k,user,kind]of[['money',users.portal,'clinic_admin'],['staff',users.portal,'clinic_staff'],['laboratory',users.admin,'lab_staff']]){
  await c.query('INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,capture_duty)VALUES($1,$2,$3,$4,$5,$6)',[lab,f[k],user,kind,f.customer,kind==='lab_staff'?'reception':null]);
  for(const permission of ['orders.read','orders.create',...(k==='staff'?[]:['orders.economy.read'])])await c.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,$3)',[lab,f[k],permission]);
 }
 const policy=randomUUID();await c.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash)VALUES($1,$2,$3,'guardarPoliticasCaptura','SINTETICO-BROWSER-POLICY')",[lab,users.admin,policy]);
 await c.query("SELECT capture_save_policy($1,$2,$3,'ambos',false,ARRAY['ordenes']::text[],'todos',NULL,false,0,'Política navegador SINTÉTICA')",[users.admin,policy,f.customer]);
 await c.query("UPDATE operations SET status='confirmed',http_status=200,result='{}'WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3",[lab,users.admin,policy]);
 await c.query("INSERT INTO catalog_items(laboratory_id,id,category)VALUES($1,$2,'servicios')",[lab,f.item]);
 await c.query("INSERT INTO catalog_item_versions(laboratory_id,item_id,version,display_name,unit,details_schema_version,synthetic,enabled,concept_class,search_key,charge_unit,material_mode,restoration_kind,business_days,service_group)VALUES($1,$2,1,$3,'conjunto','sin-detalles-v1',true,true,'principal','servicio portal navegador sintetico','cantidad','no_aplica','no_aplica',0,'digital')",[lab,f.item,`Servicio portal SINTÉTICO ${run}`]);
 f.list=(await c.query('SELECT id FROM price_lists WHERE laboratory_id=$1 AND active AND is_default',[lab])).rows[0]?.id;assert.ok(f.list);
 await c.query("INSERT INTO price_list_items(laboratory_id,price_list_id,catalog_item_id,price_key,price)VALUES($1,$2,$3,'unico',1100)",[lab,f.list,f.item]);
 const operation=randomUUID();await c.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash)VALUES($1,$2,$3,'guardarConfiguracion','SINTETICO-BROWSER-CONFIG')",[lab,users.admin,operation]);
 for(const[scope,payload]of[['comercial.precios',{precio_por_segmento:false}],['comercial.descuento_dentista',{activo:false,aplica_sobre_precio_especial:false,tope_pct:'100'}],['ordenes.duplicados',{valor:24,unidad:'horas'}],['ordenes.presupuestos',{vigencia_dias:3}],['clientes.estados',{activo:{bloquea_aprobacion:false}}],['finanzas.credito',{bloquear_con_vencido:false}],['laboratorio.calendario',{vigente_desde:'2020-01-01',dias_laborables:[1,2,3,4,5],dias_no_laborables:[],dias_abiertos_extraordinarios:[]}]]){
  const revision=(await c.query('SELECT(coalesce(max(revision),0)+1)::text revision FROM settings_versions WHERE laboratory_id=$1 AND scope=$2',[lab,scope])).rows[0].revision;
  await c.query('INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason)VALUES($1,$2,$3,$4,$5,$6,$7)',[lab,scope,revision,JSON.stringify(payload),users.admin,operation,'Configuración navegador SINTÉTICA']);
  await c.query('INSERT INTO settings_current VALUES($1,$2,$3)ON CONFLICT(laboratory_id,scope)DO UPDATE SET revision=excluded.revision',[lab,scope,revision]);
 }
 await c.query("UPDATE operations SET status='confirmed',http_status=200,result='{}'WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3",[lab,users.admin,operation]);await c.query('COMMIT');
 }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}}
async function login(browser,username){const context=await browser.newContext(),page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(30000);
 await page.goto(`${base}/captura/ordenes`);await page.getByRole('button',{name:'Iniciar sesión',exact:true}).click();await page.waitForURL(u=>u.port===String(env.ERP_OIDC_PORT));await page.fill('#username',username);await page.fill('#password','Sintetico-local-123!');await page.click('#kc-login');await page.waitForURL(u=>u.toString().startsWith(base));return{context,page,errors};}
async function post(page,path,body){const session=await(await page.request.get(`${base}/api/v1/session`)).json();const response=await page.request.post(`${base}/api/v1${path}`,{data:body,headers:{'x-csrf-token':session.csrf_token,'idempotency-key':randomUUID(),'x-order-context':body.context_id,Origin:base}});assert.ok(response.ok(),`${response.status()} ${await response.text()}`);return response.json();}
async function action(page,pathname,label,status=200,scope=page){const pending=page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname===`/api/v1${pathname}`);await scope.getByRole('button',{name:label,exact:true}).click();const response=await pending;assert.equal(response.status(),status,await response.text());return response.json();}
async function open(page,ctx,id,published=false){await page.goto(`${base}/captura/ordenes?context=${ctx}${id?`&orden=${id}`:''}`);const select=page.getByRole('combobox',{name:/Contexto de captura/});await select.locator(`option[value="${ctx}"]`).waitFor({state:'attached'});if(await select.inputValue()!==ctx)await select.selectOption(ctx);if(id)await(published?page.getByRole('region',{name:'Propuesta clínica para convertir presupuesto'}):page.locator('.captura-barra').getByRole('button',{name:'Guardar cambios del borrador',exact:true})).waitFor();}
async function scan(page,id){const panel=page.getByRole('region',{name:'Archivos y escaneos'});await panel.getByRole('textbox',{name:/Enlace de escaneo/}).fill(`https://example.com/escaneo-sintetico/${id}`);await action(page,`/captura/ordenes/${id}/escaneos`,'Agregar enlace de escaneo',201,panel);}
async function budget(adminPage){const name=patient(),received=new Date(Date.now()-1800000).toISOString(),desired=new Date(Date.now()+10*86400000).toISOString().slice(0,10);const b={contract_version:'2',context_id:f.laboratory,customer_id:f.customer,header:{patient_reference:name,requesting_dentist_id:f.dentist,dentition:'adulta',received_at:received,requested_due_date:desired,instructions:null},tooth_states:[],sent_items:[],works:[{client_work_key:randomUUID(),catalog_item_id:f.item,catalog_item_version:'1',quantity:'1',description:null,instructions:null,urgent:false,requested_due_date:null,lines:[{line_no:1,line_key:randomUUID(),catalog_item_id:f.item,catalog_item_version:'1',quantity:'1',restoration_kind:null,clinical_data:{},teeth:[],connectors:[]}]}]};
 const created=await post(adminPage,'/captura/ordenes',b),id=created.order_id;
 await post(adminPage,`/captura/ordenes/${id}/escaneos`,{context_id:f.laboratory,url:`https://example.com/presupuesto-sintetico/${id}`});
 const dto=await(await adminPage.request.get(`${base}/api/v1/captura/ordenes/${id}`,{headers:{'x-order-context':f.laboratory}})).json();
 const quote=await post(adminPage,`/captura/ordenes/${id}/cotizacion`,{context_id:f.laboratory,expected_revision:dto.admin_revision,kind:'guardada',reason:null});
 const published=await post(adminPage,`/captura/ordenes/${id}/presupuesto/publicar`,{context_id:f.laboratory,expected_revision:dto.revision,quote_revision:quote.quote_revision,...(await mediosActuales(adminPage.request,base,{'x-order-context':f.laboratory},id))});return{id,received,folio:published.folio};}
const orderSQL=`SELECT o.submitted_at,o.header_revision::text,a.folio,a.review_status,h.received_at,h.patient_reference,(SELECT count(*)::int FROM order_events e WHERE(e.laboratory_id,e.order_id)=(o.laboratory_id,o.id)AND kind='recibido') received,(SELECT count(*)::int FROM production_units p WHERE(p.laboratory_id,p.order_id)=(o.laboratory_id,o.id)) units FROM orders o JOIN order_admin a ON(a.laboratory_id,a.order_id)=(o.laboratory_id,o.id)JOIN order_header_versions h ON(h.laboratory_id,h.order_id,h.header_revision)=(o.laboratory_id,o.id,o.header_revision)WHERE o.laboratory_id=$1 AND o.id=$2`;

test('CA-015/016 P9 navegador: presupuesto convertido admite adjunto hasta aceptación',{timeout:180000},async()=>{
 const db=new pg.Pool(ownerDb(cargarConfig()));let browser;
 try{
  await fixture(db);browser=await chromium.launch();
  const portal=await login(browser,'logistica'),admin=await login(browser,'admin-lab'),page=portal.page;
  const source=await budget(admin.page);await open(page,f.money,source.id,true);
  const files=page.getByRole('region',{name:'Archivos y escaneos',exact:true});
  assert.equal(await files.getByLabel('Elegir archivos').count(),0,'el presupuesto publicado no recibe archivos del portal');
  const conversion=page.getByRole('region',{name:'Propuesta clínica para convertir presupuesto'});
  await conversion.getByRole('button',{name:'Editar propuesta y convertir presupuesto'}).click();
  await page.getByLabel('Cantidad de esta línea',{exact:false}).fill('2');
  await page.getByLabel('Motivo del cambio',{exact:false}).fill('Propuesta P9 navegador SINTÉTICA');
  await action(page,`/captura/ordenes/${source.id}/presupuesto/conversion-preview`,'Consultar el costo actual',200,conversion);
  await conversion.getByRole('checkbox').check();
  await action(page,`/captura/ordenes/${source.id}/presupuesto/convertir`,'Convertir aceptando el costo visto',200,conversion);
  await files.getByLabel('Elegir archivos').waitFor();
  assert.equal(await files.getByLabel('Elegir archivos').isVisible(),true,'pedido convertido en revisión admite P9');
  const state=(await db.query('SELECT review_status,published_at,approved_at,current_quote_revision::text AS quote_revision FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',[lab,source.id])).rows[0];
  assert.equal(state.review_status,'en_revision');assert.ok(state.published_at);assert.equal(state.approved_at,null);
  const session=await(await admin.page.request.get(`${base}/api/v1/session`)).json();
  const read=await admin.page.request.get(`${base}/api/v1/captura/ordenes/${source.id}`,{headers:{'x-order-context':f.laboratory}});
  assert.equal(read.status(),200,await read.text());const dto=await read.json();
  const date=(await db.query('SELECT((clock_timestamp()AT TIME ZONE $1)::date+7)::text date',[cargarConfig().laboratoryTimezone])).rows[0].date;
  await post(admin.page,`/captura/ordenes/${source.id}/aceptacion`,{context_id:f.laboratory,expected_revision:dto.admin_revision,expected_order_revision:dto.revision,quote_revision:state.quote_revision,priority:'normal',site_id:null,observations:null,commitments:dto.works.map(work=>({work_id:work.work_id,committed_due_date:date,requested_due_date_response:'contrapropuesta',reason_code:'otro',reason:'Aceptación P9 navegador SINTÉTICA'}))});
  await page.reload();await files.getByRole('heading',{name:'Archivos y escaneos'}).waitFor();
  assert.equal(await files.getByLabel('Elegir archivos').count(),0,'aceptada no permite subida directa');
  assert.deepEqual(portal.errors,[]);assert.deepEqual(admin.errors,[]);
 }finally{await browser?.close();await db.end();}
});
