// REAL OIDC/API/DB; ejecutar únicamente con el arnés propietario. Sin respuestas de producto simuladas.
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {chromium} from 'playwright';
import pg from 'pg';
import {cargarConfig,ownerDb,LAB_ID} from '../apps/api/src/config.js';
const env=process.env;
if(!/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(env.ERP_DB_NAME??'')||!/^302[1-9]$/.test(env.ERP_WEB_PORT??'')||!/^312[1-9]$/.test(env.ERP_API_PORT??'')||!env.ERP_OIDC_PORT)throw new Error('Exige base/web/API/OIDC propios del arnés.');
const base=`http://127.0.0.1:${env.ERP_WEB_PORT}`,run=randomUUID().slice(0,8),lab=LAB_ID;
const users={admin:'a0000000-0000-4000-8000-000000000001',portal:'a0000000-0000-4000-8000-000000000006'};
const f=Object.fromEntries(['customer','dentist','item','money','staff','laboratory'].map(k=>[k,randomUUID()]));
const patient=()=>`Paciente navegador PORTAL SINTÉTICO ${randomUUID()}`;
async function fixture(db){const c=await db.connect();try{await c.query('BEGIN');
 await c.query("INSERT INTO customers(laboratory_id,id,kind,display_name)VALUES($1,$2,'clinic',$3)",[lab,f.customer,`Clínica navegador SINTÉTICA ${run}`]);
 await c.query("INSERT INTO customer_profiles(laboratory_id,customer_id,code,status)VALUES($1,$2,$3,'activo')",[lab,f.customer,`UI-${run}`]);
 await c.query('INSERT INTO dentists(laboratory_id,id,display_name)VALUES($1,$2,$3)',[lab,f.dentist,`Dentista navegador SINTÉTICO ${run}`]);
 await c.query('INSERT INTO customer_dentists(laboratory_id,customer_id,dentist_id)VALUES($1,$2,$3)',[lab,f.customer,f.dentist]);
 for(const[k,user,kind]of[['money',users.portal,'clinic_admin'],['staff',users.portal,'clinic_staff'],['laboratory',users.admin,'lab_staff']]){
  await c.query('INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id)VALUES($1,$2,$3,$4,$5)',[lab,f[k],user,kind,f.customer]);
  for(const permission of ['orders.read','orders.create',...(k==='staff'?[]:['orders.economy.read'])])await c.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,$3)',[lab,f[k],permission]);
 }
 const policy=randomUUID();await c.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash)VALUES($1,$2,$3,'guardarPoliticasCaptura','SINTETICO-BROWSER-POLICY')",[lab,users.admin,policy]);
 await c.query("SELECT capture_save_policy($1,$2,$3,'ambos',false,ARRAY['ordenes']::text[],'todos',NULL,false,0,'Política navegador SINTÉTICA')",[users.admin,policy,f.customer]);
 await c.query("UPDATE operations SET status='confirmed',http_status=200,result='{}'WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3",[lab,users.admin,policy]);
 await c.query("INSERT INTO catalog_items(laboratory_id,id,category)VALUES($1,$2,'removible')",[lab,f.item]);
 await c.query("INSERT INTO catalog_item_versions(laboratory_id,item_id,version,display_name,unit,details_schema_version,synthetic,enabled,concept_class,search_key,charge_unit,material_mode,restoration_kind,business_days,service_group)VALUES($1,$2,1,$3,'conjunto','sin-detalles-v1',true,true,'principal','servicio portal navegador sintetico','cantidad','no_aplica','no_aplica',0,'digital')",[lab,f.item,`Servicio portal SINTÉTICO ${run}`]);
 f.list=(await c.query('SELECT id FROM price_lists WHERE laboratory_id=$1 AND active AND is_default',[lab])).rows[0]?.id;assert.ok(f.list);
 await c.query("INSERT INTO price_list_items(laboratory_id,price_list_id,catalog_item_id,price_key,price)VALUES($1,$2,$3,'unico',1100)",[lab,f.list,f.item]);
 const operation=randomUUID();await c.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash)VALUES($1,$2,$3,'guardarConfiguracion','SINTETICO-BROWSER-CONFIG')",[lab,users.admin,operation]);
 for(const[scope,payload]of[['comercial.precios',{redondeo:'ninguno',mostrar_iva_incluido:false}],['comercial.descuento_dentista',{activo:false,aplica_sobre_precio_especial:false,tope_pct:'100'}],['ordenes.duplicados',{valor:24,unidad:'horas'}],['ordenes.presupuestos',{vigencia_dias:3}]]){
  const revision=(await c.query('SELECT(coalesce(max(revision),0)+1)::text revision FROM settings_versions WHERE laboratory_id=$1 AND scope=$2',[lab,scope])).rows[0].revision;
  await c.query('INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason)VALUES($1,$2,$3,$4,$5,$6,$7)',[lab,scope,revision,JSON.stringify(payload),users.admin,operation,'Configuración navegador SINTÉTICA']);
  await c.query('INSERT INTO settings_current VALUES($1,$2,$3)ON CONFLICT(laboratory_id,scope)DO UPDATE SET revision=excluded.revision',[lab,scope,revision]);
 }
 await c.query("UPDATE operations SET status='confirmed',http_status=200,result='{}'WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3",[lab,users.admin,operation]);await c.query('COMMIT');
 }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}}
async function login(browser,username){const context=await browser.newContext(),page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(30000);
 await page.goto(`${base}/captura/ordenes`);await page.getByRole('button',{name:'Iniciar sesión',exact:true}).click();await page.waitForURL(u=>u.port===String(env.ERP_OIDC_PORT));await page.fill('#username',username);await page.fill('#password','Sintetico-local-123!');await page.click('#kc-login');await page.waitForURL(u=>u.toString().startsWith(base));return{context,page,errors};}
async function post(page,path,body){const session=await(await page.request.get(`${base}/api/v1/session`)).json();const response=await page.request.post(`${base}/api/v1${path}`,{data:body,headers:{'x-csrf-token':session.csrf_token,'idempotency-key':randomUUID(),'x-order-context':body.context_id,Origin:base}});assert.ok(response.ok(),`${response.status()} ${await response.text()}`);return response.json();}

test('CA226 portal: archivo incierto impide enviar; recuperación confirmada muestra acuse sin reenviar',{timeout:180000},async()=>{
 const db=new pg.Pool(ownerDb(cargarConfig()));let browser;
 try{await fixture(db);browser=await chromium.launch();const{page,errors}=await login(browser,'logistica');
 const draft={contract_version:'2',context_id:f.staff,customer_id:f.customer,header:{patient_reference:patient(),requesting_dentist_id:f.dentist,dentition:'adulta',received_at:null,requested_due_date:null,instructions:null},tooth_states:[],sent_items:[],works:[{client_work_key:randomUUID(),catalog_item_id:f.item,catalog_item_version:'1',quantity:'1',description:null,instructions:null,urgent:false,requested_due_date:null,lines:[{line_no:1,line_key:randomUUID(),catalog_item_id:f.item,catalog_item_version:'1',quantity:'1',restoration_kind:null,clinical_data:{},teeth:[],connectors:[]}]}]};
 const created=await post(page,'/captura/ordenes',draft),id=created.order_id;
 await page.goto(base+'/captura/ordenes/'+id+'?context='+f.staff);await page.locator('.captura-barra').getByRole('button',{name:'Guardar cambios del borrador',exact:true}).waitFor();
 const panel=page.getByRole('region',{name:'Archivos y escaneos'}),send=page.getByRole('button',{name:'Enviar esta orden para revisión del laboratorio',exact:true});
 await panel.getByRole('combobox',{name:/Clase de los archivos a agregar/}).selectOption('compartida');const filename='Documento cierre PORTAL SINTÉTICO.pdf';
 await panel.getByLabel('Elegir archivos').setInputFiles({name:filename,mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.4\nDocumento cierre SINTÉTICO\n%%EOF')});
 let failUpload=true,uploadKeys=[],sendCount=0,failRead=false;
 await page.route('**/api/v1/archivos**',async route=>{if(route.request().method()!=='POST')return route.continue();uploadKeys.push(route.request().headers()['idempotency-key']);if(failUpload){failUpload=false;await route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({code:'FALLO_SINTETICO',message:'Fallo controlado de subida'})});}else await route.continue();});
 const upload1=page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname==='/api/v1/archivos');await panel.getByRole('button',{name:'Subir archivo',exact:true}).click();assert.equal((await upload1).status(),503);await panel.getByRole('button',{name:'Comprobar la misma subida',exact:true}).waitFor();assert.equal(await send.isDisabled(),true);assert.equal(await page.getByText('Esperando la aceptación del laboratorio',{exact:true}).count(),0);assert.match(await panel.getByRole('list',{name:'Estado de las subidas'}).innerText(),/Documento cierre PORTAL SINTÉTICO.pdf/);assert.equal((await db.query("SELECT count(*)::int n FROM attachments WHERE laboratory_id=$1 AND entity='orden'AND entity_id=$2",[lab,id])).rows[0].n,0);
 const upload2=page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname==='/api/v1/archivos');await panel.getByRole('button',{name:'Comprobar la misma subida',exact:true}).click();assert.equal((await upload2).status(),201);assert.equal(uploadKeys.length,2);assert.ok(uploadKeys[0]);assert.equal(uploadKeys[1],uploadKeys[0]);await page.waitForFunction(()=>[...document.querySelectorAll('button')].find(b=>b.textContent==='Enviar esta orden para revisión del laboratorio')?.disabled===false);
 await post(page,`/captura/ordenes/${id}/escaneos`,{context_id:f.staff,url:'https://example.com/acuse-portal-sintetico',replaces_link_id:null});
 await page.route('**/api/v1/captura/ordenes/'+id+'/enviar',async route=>{sendCount++;const response=await route.fetch();assert.equal(response.status(),200,await response.text());failRead=true;await route.fulfill({response});});
 await page.route('**/api/v1/captura/ordenes/'+id,async route=>{if(route.request().method()==='GET'&&failRead){failRead=false;await route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({code:'FALLO_SINTETICO',message:'Fallo controlado de recuperación'})});}else await route.continue();});
 await send.click();await page.getByRole('button',{name:'Recuperar la orden registrada',exact:true}).waitFor();assert.equal(sendCount,1);assert.equal(await page.getByText('Esperando la aceptación del laboratorio',{exact:true}).count(),0);
 await page.getByRole('button',{name:'Recuperar la orden registrada',exact:true}).click();const acuse=page.getByRole('region',{name:'Resultado del envío',exact:true});await acuse.getByText('Esperando la aceptación del laboratorio',{exact:true}).waitFor();assert.equal(sendCount,1);
 const current=await(await page.request.get(base+'/api/v1/captura/ordenes/'+id,{headers:{'X-Order-Context':f.staff}})).json();assert.ok(current.cycle.folio);assert.match(await acuse.innerText(),new RegExp(current.cycle.folio));assert.match(await acuse.getByRole('list',{name:'Trabajos registrados'}).innerText(),new RegExp(current.works[0].display_name));assert.equal(current.cycle.review_status,'en_revision');
 const report=await(await page.request.get(base+'/api/v1/captura/ordenes/'+id+'/reporte-clinico',{headers:{'X-Order-Context':f.staff}})).json();if(report.warnings.length){for(const warning of report.warnings)await acuse.getByText(warning.mensaje,{exact:false}).waitFor();}else await acuse.getByText('Sin avisos clínicos vigentes.',{exact:true}).waitFor();assert.doesNotMatch(await acuse.innerText(),/1100|precio|importe/i);assert.deepEqual(errors,[]);
 if(env.ERP_EVIDENCE_DIR)await page.screenshot({path:env.ERP_EVIDENCE_DIR+'/captura-acuse-envio-portal.png',fullPage:true});
 }finally{await browser?.close();await db.end();}
});
