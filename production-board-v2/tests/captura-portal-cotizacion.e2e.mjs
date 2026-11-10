import {mediosActuales} from './captura-medios-e2e.mjs';
// REAL OIDC/API/DB; ejecutar únicamente con el arnés propietario. Sin respuestas de producto simuladas.
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {chromium} from 'playwright';
import pg from 'pg';
import {elegirDentista} from './_selector-dentista.mjs';
import {cargarConfig,ownerDb,LAB_ID} from '../apps/api/src/config.js';
const env=process.env;
if(!/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(env.ERP_DB_NAME??'')||!/^302[1-9]$/.test(env.ERP_WEB_PORT??'')||!/^312[1-9]$/.test(env.ERP_API_PORT??'')||!env.ERP_OIDC_PORT)throw new Error('Exige base/web/API/OIDC propios del arnés.');
const base=`http://127.0.0.1:${env.ERP_WEB_PORT}`,run=randomUUID().slice(0,8),lab=LAB_ID;
const users={admin:'a0000000-0000-4000-8000-000000000001',portal:'a0000000-0000-4000-8000-000000000006'};
const f=Object.fromEntries(['customer','dentist','item','money','staff','laboratory','laboratoryIndependent','clinicDentistContext','independentContext'].map(k=>[k,randomUUID()]));
const evidence=join(env.ERP_CAPTURA_EVIDENCIA_DIR??'/private/tmp/captura-portal-browser-evidencia',run);
const patient=()=>`Paciente navegador PORTAL SINTÉTICO ${randomUUID()}`;
async function fixture(db){const c=await db.connect();try{await c.query('BEGIN');
 await c.query("INSERT INTO customers(laboratory_id,id,kind,display_name)VALUES($1,$2,'clinic',$3)",[lab,f.customer,`Clínica navegador SINTÉTICA ${run}`]);
 await c.query("INSERT INTO customer_profiles(laboratory_id,customer_id,code,status)VALUES($1,$2,$3,'activo')",[lab,f.customer,`UI-${run}`]);
 await c.query('INSERT INTO dentists(laboratory_id,id,display_name)VALUES($1,$2,$3)',[lab,f.dentist,`Dentista navegador SINTÉTICO ${run}`]);f.dentistName=`Dentista navegador SINTÉTICO ${run}`;
 await c.query('INSERT INTO customer_dentists(laboratory_id,customer_id,dentist_id)VALUES($1,$2,$3)',[lab,f.customer,f.dentist]);
 const independent=(await c.query(`SELECT cu.id AS customer_id,cd.dentist_id FROM customers cu
  JOIN customer_dentists cd ON(cd.laboratory_id,cd.customer_id)=(cu.laboratory_id,cu.id)
  WHERE cu.laboratory_id=$1 AND cu.kind='independent_dentist' AND cu.active AND cd.active
  ORDER BY cu.id LIMIT 1`,[lab])).rows[0];assert.ok(independent);
 f.independentCustomer=independent.customer_id;f.independentDentist=independent.dentist_id;f.independentDentistName=(await c.query('SELECT display_name FROM dentists WHERE laboratory_id=$1 AND id=$2',[lab,independent.dentist_id])).rows[0].display_name;
 await c.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,capture_duty) VALUES($1,$2,$3,'lab_staff',$4,'reception')",
  [lab,f.laboratoryIndependent,users.admin,f.independentCustomer]);
 for(const permission of ['orders.read','orders.create','orders.economy.read'])await c.query(
  'INSERT INTO order_context_grants(laboratory_id,context_id,permission) VALUES($1,$2,$3)',[lab,f.laboratoryIndependent,permission]);
 for(const[k,user,kind]of[['money',users.portal,'clinic_admin'],['staff',users.portal,'clinic_staff'],['laboratory',users.admin,'lab_staff']]){
  await c.query('INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,capture_duty)VALUES($1,$2,$3,$4,$5,$6)',
   [lab,f[k],user,kind,f.customer,k==='laboratory'?'reception':null]);
  for(const permission of ['orders.read','orders.create',...(k==='staff'?[]:['orders.economy.read'])])await c.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,$3)',[lab,f[k],permission]);
 }
 for(const [key,kind,customer,dentist] of [
  ['clinicDentistContext','clinic_dentist',f.customer,f.dentist],
  ['independentContext','independent_dentist',f.independentCustomer,f.independentDentist]]){
  await c.query('INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,dentist_id)VALUES($1,$2,$3,$4,$5,$6)',
   [lab,f[key],users.portal,kind,customer,dentist]);
  // R-25 (migración 182): la base no concede economía a un contexto de dentista de clínica.
  for(const permission of ['orders.read','orders.create',...(kind==='clinic_dentist'?[]:['orders.economy.read'])])await c.query(
   'INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,$3)',[lab,f[key],permission]);
 }
 const policy=randomUUID();await c.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash)VALUES($1,$2,$3,'guardarPoliticasCaptura','SINTETICO-BROWSER-POLICY')",[lab,users.admin,policy]);
 await c.query("SELECT capture_save_policy($1,$2,$3,'ambos',false,ARRAY['ordenes']::text[],'todos',NULL,false,0,'Política navegador SINTÉTICA')",[users.admin,policy,f.customer]);
 await c.query("UPDATE operations SET status='confirmed',http_status=200,result='{}'WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3",[lab,users.admin,policy]);
 await c.query("INSERT INTO catalog_items(laboratory_id,id,category)VALUES($1,$2,'fija')",[lab,f.item]);
 await c.query("INSERT INTO catalog_item_versions(laboratory_id,item_id,version,display_name,unit,details_schema_version,synthetic,enabled,concept_class,search_key,charge_unit,material_mode,restoration_kind,business_days)VALUES($1,$2,1,$3,'pieza','sin-detalles-v1',true,true,'principal','corona portal navegador sintetico','pieza','no_aplica','definitiva',0)",[lab,f.item,`Corona portal SINTÉTICA ${run}`]);
 await c.query("INSERT INTO catalog_item_version_roles(laboratory_id,item_id,version,role,admits_normal,admits_ausente,admits_implante)VALUES($1,$2,1,'unidad',true,false,false)",[lab,f.item]);
 f.list=(await c.query('SELECT id FROM price_lists WHERE laboratory_id=$1 AND active AND is_default',[lab])).rows[0]?.id;assert.ok(f.list);
 await c.query("INSERT INTO price_list_items(laboratory_id,price_list_id,catalog_item_id,price_key,price)VALUES($1,$2,$3,'unico',1100)",[lab,f.list,f.item]);
 const operation=randomUUID();await c.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash)VALUES($1,$2,$3,'guardarConfiguracion','SINTETICO-BROWSER-CONFIG')",[lab,users.admin,operation]);
 for(const[scope,payload]of[['comercial.precios',{redondeo:'ninguno',mostrar_iva_incluido:false}],['comercial.descuento_dentista',{activo:false,aplica_sobre_precio_especial:false,tope_pct:'100'}],['ordenes.duplicados',{valor:24,unidad:'horas'}],['ordenes.presupuestos',{vigencia_dias:3}],['clientes.independientes',{permitir_independientes:true,portal_independientes:true}],['clientes.estados',{activo:{bloquea_aprobacion:false}}],['finanzas.credito',{bloquear_con_vencido:false}],['laboratorio.calendario',{vigente_desde:'2020-01-01',dias_laborables:[1,2,3,4,5],dias_no_laborables:[],dias_abiertos_extraordinarios:[]}]]){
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
// R-231 (CAP-12): el personal de la clínica solo ve el presupuesto con «Mis dentistas ven los precios» encendida.
const casilla=(db,visible)=>db.query(`INSERT INTO customer_price_visibility_versions(laboratory_id,customer_id,revision,dentists_see_prices,context_id,actor_id)
 SELECT $1,$2,COALESCE(MAX(revision),0)+1,$3,$4,$5 FROM customer_price_visibility_versions WHERE laboratory_id=$1 AND customer_id=$2`,[lab,f.customer,visible,f.staff,users.admin]);
async function open(page,ctx,id,published=false){await page.goto(`${base}/captura/ordenes?context=${ctx}${id?`&orden=${id}`:''}`);const select=page.getByRole('combobox',{name:/Contexto de captura/});await select.locator(`option[value="${ctx}"]`).waitFor({state:'attached'});if(await select.inputValue()!==ctx)await select.selectOption(ctx);if(id)await(published?page.getByRole('region',{name:'Propuesta clínica para convertir presupuesto'}):page.locator('.captura-barra').getByRole('button',{name:'Guardar cambios del borrador',exact:true})).waitFor();}
async function scan(page,id){const panel=page.getByRole('region',{name:'Archivos y escaneos'});await panel.getByRole('textbox',{name:/Enlace de escaneo/}).fill(`https://example.com/escaneo-sintetico/${id}`);await action(page,`/captura/ordenes/${id}/escaneos`,'Agregar enlace de escaneo',201,panel);}
async function budget(adminPage){const name=patient(),received=new Date(Date.now()-1800000).toISOString(),desired=new Date(Date.now()+10*86400000).toISOString().slice(0,10);const b={contract_version:'2',context_id:f.laboratory,customer_id:f.customer,header:{patient_reference:name,requesting_dentist_id:f.dentist,dentition:'adulta',received_at:received,requested_due_date:desired,instructions:null},tooth_states:[],sent_items:[],works:[{client_work_key:randomUUID(),catalog_item_id:f.item,catalog_item_version:'1',quantity:'1',description:null,instructions:null,urgent:false,requested_due_date:null,lines:[{line_no:1,line_key:randomUUID(),catalog_item_id:f.item,catalog_item_version:'1',restoration_kind:'definitiva',arch:'superior',clinical_data:{},teeth:[{tooth:21,role:'unidad'}],connectors:[]}]}]};
 const created=await post(adminPage,'/captura/ordenes',b),id=created.order_id;
 await post(adminPage,`/captura/ordenes/${id}/escaneos`,{context_id:f.laboratory,url:`https://example.com/presupuesto-sintetico/${id}`});
 const dto=await(await adminPage.request.get(`${base}/api/v1/captura/ordenes/${id}`,{headers:{'x-order-context':f.laboratory}})).json();
 const quote=await post(adminPage,`/captura/ordenes/${id}/cotizacion`,{context_id:f.laboratory,expected_revision:dto.admin_revision,kind:'guardada',reason:null});
 const published=await post(adminPage,`/captura/ordenes/${id}/presupuesto/publicar`,{context_id:f.laboratory,expected_revision:dto.revision,quote_revision:quote.quote_revision,...(await mediosActuales(adminPage.request,base,{'x-order-context':f.laboratory},id))});return{id,received,folio:published.folio};}
const orderSQL=`SELECT o.submitted_at,o.header_revision::text,a.folio,a.review_status,h.received_at,h.patient_reference,(SELECT count(*)::int FROM order_events e WHERE(e.laboratory_id,e.order_id)=(o.laboratory_id,o.id)AND kind='recibido') received,(SELECT count(*)::int FROM production_units p WHERE(p.laboratory_id,p.order_id)=(o.laboratory_id,o.id)) units FROM orders o JOIN order_admin a ON(a.laboratory_id,a.order_id)=(o.laboratory_id,o.id)JOIN order_header_versions h ON(h.laboratory_id,h.order_id,h.header_revision)=(o.laboratory_id,o.id,o.header_revision)WHERE o.laboratory_id=$1 AND o.id=$2`;
test('Portal123/118 real: costo explícito, cambio de precio, conversión clínica y recuperación sólo GET',{timeout:300000},async()=>{const db=new pg.Pool(ownerDb(cargarConfig()));let browser;try{await fixture(db);await mkdir(evidence,{recursive:true});browser=await chromium.launch();const portal=await login(browser,'logistica'),admin=await login(browser,'admin-lab'),page=portal.page;
 const unchanged=await budget(admin.page);await open(page,f.money,unchanged.id,true);
 const unchangedPanel=page.getByRole('region',{name:'Propuesta clínica para convertir presupuesto'});
 await page.getByRole('region',{name:'Cotización de la orden'}).getByText('$1,100.00',{exact:false}).first().waitFor();
 await unchangedPanel.getByRole('button',{name:'Convertir presupuesto sin cambios'}).click();
 const unchangedResult=await action(page,`/captura/ordenes/${unchanged.id}/presupuesto/convertir`,'Confirmar pedido sin cambios',200,unchangedPanel);
 assert.equal(unchangedResult.order_id,unchanged.id);assert.equal(unchangedResult.folio,unchanged.folio);
 assert.equal(unchangedResult.initial_quote_revision,'1');
 assert.deepEqual((await db.query('SELECT quote_revision::text,total::text FROM order_quotes WHERE laboratory_id=$1 AND order_id=$2',[lab,unchanged.id])).rows,[{quote_revision:'1',total:'1100.00'}]);
 for(const money of[true,false]){
  await casilla(db,!money);const source=await budget(admin.page),ctx=money?f.money:f.staff;await open(page,ctx,source.id,true);
  const panel=page.getByRole('region',{name:'Propuesta clínica para convertir presupuesto'});
  await panel.getByRole('button',{name:'Editar propuesta y convertir presupuesto'}).click();
  await page.getByRole('button',{name:'Agregar trabajo'}).first().click();
  const added=page.getByRole('article',{name:'Trabajo 2',exact:true});
  await added.getByRole('radiogroup',{name:'Tipo del trabajo 2'}).getByRole('radio',{name:'Fija',exact:true}).check();
  await added.getByRole('combobox',{name:'Material del trabajo 2'}).selectOption(f.item);
  await added.getByRole('button',{name:'11',exact:true}).click();
  await page.getByLabel('Motivo del cambio',{exact:false}).fill('Trabajo adicional CA-167 SINTÉTICO');
  const pendingPreview=page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname===`/api/v1/captura/ordenes/${source.id}/presupuesto/conversion-preview`,{timeout:5000}).catch(()=>null);
  await panel.getByRole('button',{name:money?'Consultar el costo actual':'Validar propuesta clínica'}).click();
  const previewResponse=await pendingPreview;assert.ok(previewResponse,await panel.innerText());assert.equal(previewResponse.status(),200,await previewResponse.text());
  const preview=await previewResponse.json();
  if(money){assert.equal(preview.quote.total,'2200.00');assert.match(await panel.innerText(),/\$2,200\.00/,'importe recalculado visible antes de aceptar');}
  else{assert.equal(preview.canReadAmounts,false);assert.equal(preview.quote_reference,null);assert.equal(await panel.getByRole('table').count(),0);}
  await panel.getByRole('checkbox').check();
  const converted=await action(page,`/captura/ordenes/${source.id}/presupuesto/convertir`,money?'Convertir aceptando el costo visto':'Confirmar propuesta clínica y convertir',200,panel);
  assert.equal(converted.order_id,source.id);assert.equal(converted.initial_quote_revision,money?'2':null);
  assert.equal((await db.query('SELECT count(*)::int AS n FROM works WHERE laboratory_id=$1 AND order_id=$2',[lab,source.id])).rows[0].n,2);
  await page.goto(`${base}/captura/ordenes/${source.id}?context=${ctx}`);
  const current=page.getByRole('region',{name:'Cotización de la orden'});
  if(money){await current.getByRole('heading',{name:'Cotización actual'}).waitFor();await current.getByText('$2,200.00',{exact:false}).first().waitFor();}
  else{
   assert.equal(await current.count(),0,'personal: pedido convertido sin importes');
   await admin.page.goto(`${base}/captura/ordenes/${source.id}?context=${f.laboratory}`);
   const labQuote=admin.page.getByRole('region',{name:'Cotización de la orden'});
   // La cotización del presupuesto sigue siendo la actual: el laboratorio recotiza cuando ya cargó (no durante la carga).
   await labQuote.getByRole('button',{name:'Recotizar orden'}).waitFor();
   await labQuote.getByLabel('Motivo de la cotización').fill('Nueva cotización CA-167 SINTÉTICA');
   await action(admin.page,`/captura/ordenes/${source.id}/cotizacion`,'Recotizar orden',201,labQuote);
   await labQuote.getByText('$2,200.00',{exact:false}).first().waitFor();
   await page.reload();
   assert.equal(await page.getByRole('region',{name:'Cotización de la orden'}).count(),0,'personal sin importes tras nueva cotización del laboratorio');
  }
 }
 await casilla(db,false);
 await open(page,f.money);await elegirDentista(page,f.dentistName);const name=patient();await page.getByRole('textbox',{name:/Nombre o referencia del paciente/}).fill(name);await page.getByRole('radiogroup',{name:'Tipo del trabajo 1'}).getByRole('radio',{name:'Fija',exact:true}).check();await page.getByRole('combobox',{name:'Material del trabajo 1'}).selectOption(f.item);await page.getByRole('article',{name:'Trabajo 1',exact:true}).getByRole('button',{name:'11',exact:true}).click();
 const cost=page.getByRole('region',{name:'Costo antes de guardar o enviar'});assert.ok(await page.locator('.captura-barra').getByRole('button',{name:'Guardar borrador privado',exact:true}).isDisabled());const viewed=await action(page,'/captura/ordenes/cotizacion-previa','Consultar el costo actual',200,cost);assert.equal(Number(viewed.quote.total),1100);await cost.getByRole('checkbox').check();const saved=await action(page,'/captura/ordenes','Guardar borrador privado',201,page.locator('.captura-barra'));await page.waitForURL(u=>u.searchParams.get('orden')===saved.order_id);await page.locator('.captura-barra').getByRole('button',{name:'Guardar cambios del borrador',exact:true}).waitFor();await scan(page,saved.order_id);
 await action(page,`/captura/ordenes/${saved.order_id}/cotizacion-portal/preview`,'Consultar el costo actual',200,cost);await cost.getByRole('checkbox').check();await db.query("UPDATE price_list_items SET price=1150,revision=revision+1 WHERE laboratory_id=$1 AND price_list_id=$2 AND catalog_item_id=$3 AND price_key='unico'",[lab,f.list,f.item]);const rejected=await action(page,`/captura/ordenes/${saved.order_id}/enviar`,'Enviar esta orden para revisión del laboratorio',409);assert.equal(rejected.code,'COTIZACION_CAMBIO');let row=(await db.query(orderSQL,[lab,saved.order_id])).rows[0];assert.equal(row.folio,null);assert.equal(row.submitted_at,null);
 const fresh=await action(page,`/captura/ordenes/${saved.order_id}/cotizacion-portal/preview`,'Consultar el costo actual',200,cost);assert.equal(Number(fresh.quote.total),1150);await cost.getByRole('checkbox').check();const sent=await action(page,`/captura/ordenes/${saved.order_id}/enviar`,'Enviar esta orden para revisión del laboratorio');assert.ok(sent.folio);row=(await db.query(orderSQL,[lab,saved.order_id])).rows[0];assert.equal(row.folio,sent.folio);assert.ok(row.submitted_at);assert.equal(row.received,1);assert.equal(row.units,0);assert.equal((await db.query('SELECT count(*)::int n FROM orders o JOIN order_header_versions h ON(h.laboratory_id,h.order_id,h.header_revision)=(o.laboratory_id,o.id,o.header_revision)WHERE o.laboratory_id=$1 AND h.patient_reference=$2',[lab,name])).rows[0].n,1);const quotes=(await db.query('SELECT kind,total::text,accepted_context_id FROM order_quotes WHERE laboratory_id=$1 AND order_id=$2 ORDER BY quote_revision',[lab,saved.order_id])).rows;assert.deepEqual(quotes.map(q=>Number(q.total)),[1100,1150]);assert.ok(quotes.every(q=>q.kind==='aceptada_portal'&&q.accepted_context_id===f.money));await page.screenshot({path:join(evidence,'123-costo-envio.png'),fullPage:true});
 await page.goto(`${base}/captura/ordenes/${saved.order_id}?context=${f.money}`);
 const savedQuote=page.getByRole('region',{name:'Cotización de la orden'});
 await savedQuote.getByRole('heading',{name:'Cotización actual'}).waitFor();
 await savedQuote.getByText('$1,150.00',{exact:false}).first().waitFor();
 for(const contextId of [f.staff,f.clinicDentistContext]){
  await page.goto(`${base}/captura/ordenes/${saved.order_id}?context=${contextId}`);
  await page.getByText(`Referencia: ${saved.order_id}`).waitFor();
  assert.equal(await page.getByRole('region',{name:'Cotización de la orden'}).count(),0,
   `${contextId}: sin importe guardado en pantalla`);
 }
 for(const money of[true,false]){await casilla(db,!money);const source=await budget(admin.page),ctx=money?f.money:f.staff;await open(page,ctx,source.id,true);const panel=page.getByRole('region',{name:'Propuesta clínica para convertir presupuesto'});await panel.getByRole('button',{name:'Editar propuesta y convertir presupuesto',exact:true}).click();await page.getByRole('article',{name:'Trabajo 1',exact:true}).getByRole('button',{name:'12',exact:true}).click();await page.getByLabel('Motivo del cambio',{exact:false}).fill('Propuesta clínica navegador SINTÉTICA');const preview=await action(page,`/captura/ordenes/${source.id}/presupuesto/conversion-preview`,money?'Consultar el costo actual':'Validar propuesta clínica',200,panel);if(money)assert.equal(Number(preview.quote.total),2300);else{assert.equal(preview.canReadAmounts,false);assert.equal(preview.quote_reference,null);assert.equal(await panel.getByRole('table').count(),0);assert.doesNotMatch(await panel.innerText(),/Total visto|Precio unitario/);}await panel.getByRole('checkbox').check();
  let confirmed=false,failedGet=false,posts=0;const convertURL=`${base}/api/v1/captura/ordenes/${source.id}/presupuesto/convertir`,readURL=`${base}/api/v1/captura/ordenes/${source.id}`;
  const postHandler=async route=>{posts++;const response=await route.fetch();if(response.status()===200)confirmed=true;await route.fulfill({response});};const getHandler=async route=>{if(money&&confirmed&&!failedGet){failedGet=true;await route.abort('failed');}else await route.continue();};await page.route(convertURL,postHandler);await page.route(readURL,getHandler);
  await action(page,`/captura/ordenes/${source.id}/presupuesto/convertir`,money?'Convertir aceptando el costo visto':'Confirmar propuesta clínica y convertir',200,panel);
  if(money){const recovery=panel.getByRole('button',{name:'Recuperar únicamente la orden convertida',exact:true});await recovery.waitFor();assert.equal(posts,1);const saveButton=page.locator('.captura-barra').getByRole('button',{name:'Guardar cambios del borrador',exact:true});assert.ok(await saveButton.count()===0||await saveButton.isDisabled());const get=page.waitForResponse(r=>r.request().method()==='GET'&&r.url()===readURL);await recovery.click();assert.equal((await get).status(),200);assert.ok(failedGet);}await page.unroute(convertURL,postHandler);await page.unroute(readURL,getHandler);assert.equal(posts,1);
  row=(await db.query(orderSQL,[lab,source.id])).rows[0];assert.equal(row.folio,source.folio);assert.equal(row.received_at.toISOString(),source.received);assert.ok(row.submitted_at);assert.equal(row.review_status,'en_revision');assert.equal(row.header_revision,'2');assert.equal(row.units,0);const line=(await db.query('SELECT count(*)::int AS n FROM work_line_teeth t WHERE t.laboratory_id=$1 AND (t.work_id,t.work_revision)=(SELECT l.work_id,l.work_revision FROM work_lines l WHERE l.laboratory_id=$1 AND l.order_id=$2 ORDER BY l.work_revision DESC LIMIT 1)',[lab,source.id])).rows[0];assert.equal(line.n,2,'dientes de la última revisión: 21 del presupuesto y 12 marcado');const accepted=(await db.query("SELECT total::text,accepted_context_id FROM order_quotes WHERE laboratory_id=$1 AND order_id=$2 AND kind='aceptada_portal'",[lab,source.id])).rows;if(money)assert.equal(accepted.length,1),assert.equal(Number(accepted[0].total),2300),assert.equal(accepted[0].accepted_context_id,f.money);else assert.equal(accepted.length,0);await page.screenshot({path:join(evidence,money?'118-conversion-recuperada.png':'118-personal-sin-importes.png'),fullPage:true});
 }
 await open(page,f.clinicDentistContext);
 assert.equal(await page.getByRole('region',{name:'Costo antes de guardar o enviar'}).count(),0,
  'dentista de clínica sin precio previo');
 await open(page,f.independentContext);
 await elegirDentista(page,f.independentDentistName);
 await page.getByRole('textbox',{name:/Nombre o referencia del paciente/}).fill(patient());
 await page.getByRole('radiogroup',{name:'Tipo del trabajo 1'}).getByRole('radio',{name:'Fija',exact:true}).check();
 await page.getByRole('combobox',{name:'Material del trabajo 1'}).selectOption(f.item);await page.getByRole('article',{name:'Trabajo 1',exact:true}).getByRole('button',{name:'11',exact:true}).click();
 const independentCost=page.getByRole('region',{name:'Costo antes de guardar o enviar'});
 const independentPreview=await action(page,'/captura/ordenes/cotizacion-previa','Consultar el costo actual',200,independentCost);
 assert.equal(Number(independentPreview.quote.total),1150,'independiente ve el precio vigente por renglón');
 assert.match(await independentCost.innerText(),/1,150\.00/,'importe visible en pantalla');
 await page.getByText('Ayuda de captura').click();
 const help=page.getByRole('navigation',{name:'Temas de captura'});
 await help.getByText('Cotización y acceso a importes').click();
 assert.match(await help.getByText('En el portal, el administrador de clínica',{exact:false}).innerText(),
  /el personal y el dentista de clínica no reciben ese precio/);
 await independentCost.getByRole('checkbox').check();
 const independentDraft=await action(page,'/captura/ordenes','Guardar borrador privado',201,page.locator('.captura-barra'));
 await page.waitForURL(u=>u.searchParams.get('orden')===independentDraft.order_id);
 await scan(page,independentDraft.order_id);
 await action(page,`/captura/ordenes/${independentDraft.order_id}/cotizacion-portal/preview`,
  'Consultar el costo actual',200,independentCost);
 await independentCost.getByRole('checkbox').check();
 await action(page,`/captura/ordenes/${independentDraft.order_id}/enviar`,
  'Enviar esta orden para revisión del laboratorio');
 const independentOrderPath=`/captura/ordenes/${independentDraft.order_id}`;
 const independentLabDto=await(await admin.page.request.get(`${base}/api/v1${independentOrderPath}`,
  {headers:{'x-order-context':f.laboratoryIndependent}})).json();
 const independentLine=independentLabDto.works[0].lines[0];
 const discountReceipt=await post(admin.page,`${independentOrderPath}/comercial`,{
  context_id:f.laboratoryIndependent,expected_revision:'0',work_line_key:independentLine.line_key,
  line_kind:'concepto',price_key:'unico',action:'descuento',pct:null,amount:'10.00',
  reason_code:'otro',reason:'Descuento independiente S2-A SINTÉTICO'});
 assert.ok(discountReceipt);
 const discountedDto=await(await admin.page.request.get(`${base}/api/v1${independentOrderPath}`,
  {headers:{'x-order-context':f.laboratoryIndependent}})).json();
 await post(admin.page,`${independentOrderPath}/cotizacion`,{
  context_id:f.laboratoryIndependent,expected_revision:discountedDto.admin_revision,
  kind:'recotizacion',reason:'Descuento independiente S2-A SINTÉTICO'});
 await page.goto(`${base}/captura/ordenes/${independentDraft.order_id}?context=${f.independentContext}`);
 const independentSaved=page.getByRole('region',{name:'Cotización de la orden'});
 await independentSaved.getByRole('heading',{name:'Cotización actual'}).waitFor();
 await independentSaved.getByText('$1,140.00',{exact:false}).first().waitFor();
 assert.match(await independentSaved.getByRole('table',{name:'Desglose de cotización actual'}).innerText(),/\$10\.00/);
 assert.deepEqual(portal.errors,[]);assert.deepEqual(admin.errors,[]);
 }finally{if(browser)await browser.close();await db.end();}});
