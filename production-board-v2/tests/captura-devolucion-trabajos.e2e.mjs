import {mediosActuales} from './captura-medios-e2e.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {chromium} from 'playwright';
import pg from 'pg';
import {cargarConfig,ownerDb,LAB_ID} from '../apps/api/src/config.js';

const env=process.env;
if(!/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(env.ERP_DB_NAME??'')||!/^302[1-9]$/.test(env.ERP_WEB_PORT??'')||!env.ERP_OIDC_PORT)throw Error('CA-169 navegador exige base, web y OIDC desechables del arnés.');
const base=`http://127.0.0.1:${env.ERP_WEB_PORT}`,lab=LAB_ID,run=randomUUID().slice(0,8);
const users={admin:'a0000000-0000-4000-8000-000000000001',clinic:'a0000000-0000-4000-8000-000000000006'};
const f=Object.fromEntries(['customer','dentist','item','labContext','clinicContext'].map(key=>[key,randomUUID()]));

async function fixture(db){const c=await db.connect();try{await c.query('BEGIN');
 await c.query("INSERT INTO customers(laboratory_id,id,kind,display_name)VALUES($1,$2,'clinic',$3)",[lab,f.customer,`Clínica devolución SINTÉTICA ${run}`]);
 await c.query("INSERT INTO customer_profiles(laboratory_id,customer_id,code,status)VALUES($1,$2,$3,'activo')",[lab,f.customer,`CA169-${run}`]);
 await c.query('INSERT INTO dentists(laboratory_id,id,display_name)VALUES($1,$2,$3)',[lab,f.dentist,`Dentista devolución SINTÉTICO ${run}`]);
 await c.query('INSERT INTO customer_dentists(laboratory_id,customer_id,dentist_id)VALUES($1,$2,$3)',[lab,f.customer,f.dentist]);
 for(const[id,user,kind]of[[f.labContext,users.admin,'lab_staff'],[f.clinicContext,users.clinic,'clinic_admin']]){
  await c.query('INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,capture_duty)VALUES($1,$2,$3,$4,$5,$6)',[lab,id,user,kind,f.customer,kind==='lab_staff'?'reception':null]);
  for(const permission of ['orders.read','orders.create'])await c.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,$3)',[lab,id,permission]);
 }
 const policy=randomUUID();await c.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash)VALUES($1,$2,$3,'guardarPoliticasCaptura','CA169-BROWSER-SINTETICO')",[lab,users.admin,policy]);
 await c.query("SELECT capture_save_policy($1,$2,$3,'ambos',false,ARRAY['ordenes']::text[],'todos',NULL,false,0,'Política CA169 SINTÉTICA')",[users.admin,policy,f.customer]);
 await c.query("UPDATE operations SET status='confirmed',http_status=200,result='{}'WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3",[lab,users.admin,policy]);
 await c.query("INSERT INTO catalog_items(laboratory_id,id,category)VALUES($1,$2,'servicios')",[lab,f.item]);
 await c.query("INSERT INTO catalog_item_versions(laboratory_id,item_id,version,display_name,unit,details_schema_version,synthetic,enabled,concept_class,search_key,charge_unit,material_mode,restoration_kind,business_days,service_group)VALUES($1,$2,1,'Servicio devolución SINTÉTICO','conjunto','sin-detalles-v1',true,true,'principal',$3,'cantidad','no_aplica','no_aplica',0,'digital')",[lab,f.item,`servicio-devolucion-${run}`]);
 const operation=randomUUID();await c.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash)VALUES($1,$2,$3,'guardarConfiguracion','CA169-BROWSER-CONFIG')",[lab,users.admin,operation]);
 const revision=(await c.query("SELECT(coalesce(max(revision),0)+1)::text revision FROM settings_versions WHERE laboratory_id=$1 AND scope='ordenes.duplicados'",[lab])).rows[0].revision;
 await c.query("INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason)VALUES($1,'ordenes.duplicados',$2,$3,$4,$5,'Ventana CA169 SINTÉTICA')",[lab,revision,{valor:24,unidad:'horas'},users.admin,operation]);
 await c.query("INSERT INTO settings_current VALUES($1,'ordenes.duplicados',$2)ON CONFLICT(laboratory_id,scope)DO UPDATE SET revision=excluded.revision",[lab,revision]);
 await c.query("UPDATE operations SET status='confirmed',http_status=200,result='{}'WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3",[lab,users.admin,operation]);
 await c.query('COMMIT');
}catch(error){await c.query('ROLLBACK');throw error;}finally{c.release();}}

async function login(browser,user){const page=await browser.newPage(),errors=[];page.on('pageerror',error=>errors.push(error.message));
 await page.goto(`${base}/captura/ordenes`);await page.getByRole('button',{name:'Iniciar sesión',exact:true}).click();await page.waitForURL(url=>url.port===String(env.ERP_OIDC_PORT));
 await page.locator('#username').fill(user);await page.locator('#password').fill('Sintetico-local-123!');await page.locator('#kc-login').click();await page.waitForURL(url=>url.toString().startsWith(base));return {page,errors};}

test('CA-169: revisor señala un trabajo y la clínica ve la nota en su contexto',{timeout:180000},async()=>{
 const db=new pg.Pool(ownerDb(cargarConfig()));let browser;try{await fixture(db);browser=await chromium.launch();
  const admin=await login(browser,'admin-lab'),session=await(await admin.page.request.get(`${base}/api/v1/session`)).json();
  const headers={'X-CSRF-Token':session.csrf_token,'X-Order-Context':f.labContext,Origin:base};
  const post=async(path,body)=>{const response=await admin.page.request.post(`${base}/api/v1${path}`,{headers:{...headers,'Idempotency-Key':randomUUID()},data:body});assert.ok(response.ok(),`${response.status()} ${await response.text()}`);return response.json();};
  const work=(number)=>({client_work_key:randomUUID(),catalog_item_id:f.item,catalog_item_version:'1',quantity:'1',description:`Trabajo ${number} SINTÉTICO`,instructions:null,urgent:false,requested_due_date:null,
   lines:[{line_no:1,line_key:randomUUID(),catalog_item_id:f.item,catalog_item_version:'1',quantity:'1',clinical_data:{},teeth:[],connectors:[]}]});
  const draft={contract_version:'2',context_id:f.labContext,customer_id:f.customer,header:{patient_reference:`Paciente CA169 SINTÉTICO ${run}`,requesting_dentist_id:f.dentist,dentition:'adulta',received_at:null,requested_due_date:null,instructions:null},sent_items:[],tooth_states:[],works:[work(1),work(2)]};
  const created=await post('/captura/ordenes',draft),id=created.order_id;
  await post(`/captura/ordenes/${id}/escaneos`,{context_id:f.labContext,url:`https://example.com/ca169/${run}`,replaces_link_id:null});
  const read=async()=>{const response=await admin.page.request.get(`${base}/api/v1/captura/ordenes/${id}`,{headers});assert.equal(response.status(),200);return response.json();};
  await post(`/captura/ordenes/${id}/enviar`,{context_id:f.labContext,expected_revision:(await read()).revision,...(await mediosActuales(admin.page.request,base,headers,id))});
  await admin.page.goto(`${base}/captura/ordenes/${id}?context=${f.labContext}`);
  const review=admin.page.getByRole('region',{name:'Revisión del laboratorio'});await review.getByRole('button',{name:'Devolver con observaciones'}).waitFor();
  assert.equal(await review.getByRole('checkbox',{name:/Señalar trabajo/}).count(),2);
  await review.getByRole('checkbox',{name:/Señalar trabajo 2/}).check();
  await review.getByRole('textbox',{name:/Nota del trabajo 2/}).fill('Ajustar solo el segundo trabajo SINTÉTICO');
  await review.getByRole('textbox',{name:'Observaciones'}).fill('Corregir el segundo trabajo SINTÉTICO');
  admin.page.once('dialog',dialog=>dialog.accept());
  const response=admin.page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname===`/api/v1/captura/ordenes/${id}/devolucion`);
  await review.getByRole('button',{name:'Devolver con observaciones'}).click();assert.equal((await response).status(),200);
  const rows=(await db.query('SELECT work_id,flagged_in_return,return_note FROM order_review_works WHERE laboratory_id=$1 AND order_id=$2',[lab,id])).rows;
  assert.deepEqual(rows,[{work_id:created.works[1].work_id,flagged_in_return:true,return_note:'Ajustar solo el segundo trabajo SINTÉTICO'}]);
  const clinic=await login(browser,'logistica');await clinic.page.goto(`${base}/captura/ordenes/${id}?context=${f.clinicContext}`);
  const observations=clinic.page.getByRole('region',{name:'Observaciones de la devolución'});await observations.waitFor();
  await observations.getByText('Corregir el segundo trabajo SINTÉTICO').waitFor();await observations.getByText('Ajustar solo el segundo trabajo SINTÉTICO').waitFor();
  const history=clinic.page.getByRole('region',{name:'Historia de la orden'});await history.getByText('Historia',{exact:true}).click();
  await history.getByText('Pedido devuelto para corrección').waitFor();
  await history.getByText('Corregir el segundo trabajo SINTÉTICO').waitFor();
  assert.deepEqual(admin.errors,[]);assert.deepEqual(clinic.errors,[]);
 }finally{await browser?.close();await db.end();}
});
