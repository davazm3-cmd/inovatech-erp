import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {chromium} from 'playwright';
import {owner,config,USERS,nuevaApp,cliente,sesion,capturarOrden,aprobarOrden} from './helpers.js';

const lab=config.labId,base='/api/v1/captura/ordenes',names=['admin','staff','dentist','independent'];
const userNames={admin:'logistica',staff:'tecnico',dentist:'calidad',independent:'direccion'};
const kinds={admin:'clinic_admin',staff:'clinic_staff',dentist:'clinic_dentist',independent:'independent_dentist'};
let app,http,laboratory,clinic,independent,code,channel,proofs={},actors={},uiOrders={},uiWorks={},labCtx;
const scope=name=>name==='independent'?'independent':'clinic';
const order=name=>scope(name)==='clinic'?clinic:independent;
const get=(name,suffix)=>http.raw(actors[name].session,{url:`${base}/${order(name).orderId}${suffix}`,headers:{'x-order-context':actors[name].context}});
const post=(name,suffix,body)=>http.post(actors[name].session,`${base}/${order(name).orderId}${suffix}`,{context_id:actors[name].context,...body},{extraHeaders:{'x-order-context':actors[name].context}});
const eventCount=async proofId=>(await owner.query('SELECT count(*)::int n FROM order_proof_events WHERE laboratory_id=$1 AND proof_id=$2',[lab,proofId])).rows[0].n;
async function nativeOrder(name){
 const source=order(name),actor=actors[name],id=randomUUID(),work=randomUUID(),line=randomUUID(),item=randomUUID();
 const row=(await owner.query(`SELECT h.requesting_dentist_id,v.catalog_item_id,v.catalog_item_version,v.quantity,v.unit,v.details_schema_version,v.details
 FROM orders o JOIN order_header_versions h ON(h.laboratory_id,h.order_id,h.header_revision)=(o.laboratory_id,o.id,o.header_revision)
 JOIN works w ON(w.laboratory_id,w.order_id)=(o.laboratory_id,o.id) JOIN work_versions v
 ON(v.laboratory_id,v.work_id,v.work_revision)=(w.laboratory_id,w.id,w.work_revision)
 WHERE o.laboratory_id=$1 AND o.id=$2 LIMIT 1`,[lab,source.orderId])).rows[0];assert.ok(row);
 const c=await owner.connect();try{
  await c.query('BEGIN');
  await c.query(`INSERT INTO orders(laboratory_id,id,captured_by,submitted_by,submitted_at,contract_version,
   customer_id,capture_context_id,submitted_context_id,capture_schema) VALUES($1,$2,$3,$3,clock_timestamp(),2,$4,$5,$5,'captura-v1')`,
   [lab,id,USERS[userNames[name]],source.customerId,actor.context]);
  await c.query(`INSERT INTO order_header_versions(laboratory_id,order_id,header_revision,patient_reference,requesting_dentist_id,dentition)
   VALUES($1,$2,1,$3,$4,'adulta')`,[lab,id,`P7 P8 nativa ${name} SINTÉTICA`,row.requesting_dentist_id]);
  await c.query("INSERT INTO catalog_items(laboratory_id,id,category) VALUES($1,$2,'removible')",[lab,item]);
  await c.query(`INSERT INTO catalog_item_versions(laboratory_id,item_id,version,display_name,unit,details_schema_version,
   synthetic,enabled,concept_class,search_key,charge_unit,material_mode,restoration_kind,business_days,service_group)
   VALUES($1,$2,1,$3,'conjunto','sin-detalles-v1',true,true,'principal',$4,'cantidad','no_aplica','no_aplica',0,'digital')`,
   [lab,item,`P7 P8 ${name} SINTÉTICO`,`p7-p8-${name}-${randomUUID().slice(0,8)}`]);
  const list=(await c.query('SELECT id FROM price_lists WHERE laboratory_id=$1 AND active AND is_default LIMIT 1',[lab])).rows[0];
  assert.ok(list);
  await c.query("INSERT INTO price_list_items(laboratory_id,price_list_id,catalog_item_id,price_key,price) VALUES($1,$2,$3,'unico',100)",[lab,list.id,item]);
  await c.query('INSERT INTO works(laboratory_id,id,order_id,position) VALUES($1,$2,$3,1)',[lab,work,id]);
  await c.query(`INSERT INTO work_versions(laboratory_id,work_id,work_revision,catalog_item_id,catalog_item_version,
   quantity,unit,details_schema_version,details,urgent) VALUES($1,$2,1,$3,1,1,'conjunto','sin-detalles-v1','{}',false)`,
   [lab,work,item]);
  await c.query(`INSERT INTO work_lines(laboratory_id,order_id,header_revision,work_id,work_revision,line_no,line_key,
   catalog_item_id,catalog_item_version,quantity) VALUES($1,$2,1,$3,1,1,$4,$5,1,1)`,
   [lab,id,work,line,item]);
  await c.query("INSERT INTO order_sent_items(laboratory_id,order_id,header_revision,item_no,kind,label,other_text) VALUES($1,$2,1,1,'otro','Otro','P7 P8 nativa SINTÉTICA')",[lab,id]);
  await c.query('COMMIT');
 }catch(error){await c.query('ROLLBACK');throw error;}finally{c.release();}
 uiOrders[name]=id;uiWorks[name]=work;
}

before(async()=>{
 app=await nuevaApp({dispatcher:false});http=cliente(app);laboratory=await sesion('admin');
 const reception=await sesion('recepcion');clinic=await capturarOrden(http,reception,{patient:`P7 P8 clínica SINTÉTICA ${randomUUID()}`});
 const account=(await owner.query(`SELECT cp.code,cp.customer_id,cd.dentist_id FROM customer_profiles cp JOIN customers cu
 ON (cu.laboratory_id,cu.id)=(cp.laboratory_id,cp.customer_id) JOIN customer_dentists cd
 ON (cd.laboratory_id,cd.customer_id)=(cp.laboratory_id,cp.customer_id)
 WHERE cp.laboratory_id=$1 AND cu.kind='independent_dentist' AND cp.code LIKE 'IND-%' AND cd.active LIMIT 1`,[lab])).rows[0];
 assert.ok(account);
 independent=await capturarOrden(http,reception,{customerCode:account.code,patient:`P7 P8 independiente SINTÉTICO ${randomUUID()}`});
 const clinicDentist=(await owner.query('SELECT requesting_dentist_id FROM order_header_versions WHERE laboratory_id=$1 AND order_id=$2 AND header_revision=1',[lab,clinic.orderId])).rows[0].requesting_dentist_id;
 for(const name of names){
  const context=randomUUID(),item=order(name),dentist=name==='dentist'?clinicDentist:name==='independent'?account.dentist_id:null;
  await owner.query('INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,dentist_id) VALUES($1,$2,$3,$4,$5,$6)',
   [lab,context,USERS[userNames[name]],kinds[name],item.customerId,dentist]);
  for(const permission of ['orders.read','orders.create',...(['dentist','independent'].includes(name)?['proofs.approve','proofs.request_adjustments']:[])])await owner.query(
   'INSERT INTO order_context_grants(laboratory_id,context_id,permission) VALUES($1,$2,$3)',[lab,context,permission]);
  actors[name]={context,session:await sesion(userNames[name])};
 }
 labCtx=randomUUID();
 await owner.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,capture_duty) VALUES($1,$2,$3,'lab_staff','reception')",[lab,labCtx,USERS.admin]);
 for(const permission of ['orders.read','orders.create'])await owner.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission) VALUES($1,$2,$3)',[lab,labCtx,permission]);
 const revision=(await owner.query('SELECT revision::text FROM customer_portal_settings WHERE laboratory_id=$1 AND customer_id=$2',[lab,clinic.customerId])).rows[0]?.revision??'0';
 const policy=await http.post(laboratory,`/api/v1/captura/clientes/${clinic.customerId}/politicas`,{
  who_creates_orders:'ambos',clinic_approves_orders:false,visibility:['ordenes'],budget_visibility:'todos',budget_user_id:null,
  branch_required:false,expected_revision:revision,reason:'Política P7 P8 SINTÉTICA'});
 assert.equal(policy.status,200,JSON.stringify(policy.body));
 code=`s2a-p8-${randomUUID().slice(0,8)}`;channel=`s2a-p8-${randomUUID().slice(0,8)}`;
 await owner.query("INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,attributes) VALUES($1,$2,'pruebas',$3,'Prueba P8 SINTÉTICA',$4)",
  [lab,randomUUID(),code,JSON.stringify({tipos_trabajo:['fija','servicios']})]);
 await owner.query("INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label) VALUES($1,$2,'canales_contacto',$3,'Canal P8 SINTÉTICO')",
  [lab,randomUUID(),channel]);
});
after(async()=>{await app?.close();await owner.end();});

test('P7: cuatro actores archivan/restauran su vista antes de aceptar sin alterar otra persona',async()=>{
 for(const name of names){
  const before=await get(name,'/archivo-vista');assert.equal(before.status,200,`${name}: ${JSON.stringify(before.body)}`);
  assert.equal(before.body.capabilities.can_archive,true,name);
  const archived=await post(name,'/archivo-vista/archivar',{});assert.equal(archived.status,200,`${name}: ${JSON.stringify(archived.body)}`);
  assert.equal((await get(name,'/archivo-vista')).body.archived,true,name);
  if(name==='admin')assert.equal((await get('staff','/archivo-vista')).body.archived,false,'otro usuario no hereda archivo');
  const restored=await post(name,'/archivo-vista/restaurar',{});assert.equal(restored.status,200,`${name}: ${JSON.stringify(restored.body)}`);
  assert.equal((await get(name,'/archivo-vista')).body.archived,false,name);
 }
 const labView=await http.get(laboratory,`${base}/${clinic.orderId}/archivo-vista`);
 assert.equal(labView.body.archived,false,'laboratorio conserva su vista');
});

test('P7 navegador: cuatro actores ven archivo personal y ayuda antes de aceptación',
 {skip:process.env.ERP_WEB_PORT!=='3029',timeout:180000},async()=>{
 for(const name of ['admin','independent'])await nativeOrder(name);
 const web=`http://127.0.0.1:${process.env.ERP_WEB_PORT}`,browser=await chromium.launch({headless:true});
 try{for(const name of names){
  const context=await browser.newContext(),page=await context.newPage();page.setDefaultTimeout(30000);
  await page.goto(`${web}/captura/ordenes`);await page.getByRole('button',{name:'Iniciar sesión',exact:true}).click();
  await page.waitForURL(url=>url.port===String(process.env.ERP_OIDC_PORT));
  await page.locator('#username').fill(userNames[name]);await page.locator('#password').fill('Sintetico-local-123!');
  await page.locator('#kc-login').click();await page.waitForURL(url=>url.toString().startsWith(web));
  await page.goto(`${web}/captura/ordenes/${uiOrders[name]??uiOrders.admin}?context=${actors[name].context}`);
  const panel=page.getByRole('region',{name:'Caso y archivo de la orden'});
  await panel.getByRole('button',{name:'Archivar en mi vista'}).waitFor();
  assert.equal(await panel.getAttribute('data-help-id'),'captura.archivo-vista',name);
  if(name==='admin'){
   await page.getByText('Ayuda de captura').click();const help=page.getByRole('navigation',{name:'Temas de captura'});
   await help.getByText('Archivo personal de órdenes').click();
   await help.getByText('Archivar oculta la orden únicamente de la vista de la misma persona',{exact:false}).waitFor();
  }
  await context.close();
 }}finally{await browser.close();}
});

test('P8: solo dentista solicitante de clínica e independiente responden prueba; ajuste exige motivo',async()=>{
 for(const item of [clinic,independent])await aprobarOrden(http,laboratory,item.orderId);
 for(const [scope,item] of [['clinic',clinic],['independent',independent]]){
  const path=`${base}/${item.orderId}/pruebas`,created=await http.post(laboratory,path,{kind:'catalogo',proof_code:code,work_id:item.workIds[0]});
  assert.equal(created.status,201,`${scope}: ${JSON.stringify(created.body)}`);
  const sent=await http.post(laboratory,`${path}/${created.body.proof_id}/eventos`,{expected_revision:'0',kind:'enviada',channel_code:channel});
  assert.equal(sent.status,200,`${scope}: ${JSON.stringify(sent.body)}`);proofs[scope]=created.body.proof_id;
 }
 for(const name of ['admin','staff']){
  const before=await eventCount(proofs.clinic),denied=await post(name,`/pruebas/${proofs.clinic}/eventos`,{expected_revision:'1',kind:'aprobada'});
  assert.equal(denied.status,403,`${name}: ${JSON.stringify(denied.body)}`);
  assert.equal(await eventCount(proofs.clinic),before,`${name}: sin evento`);
 }
 for(const name of ['dentist','independent']){
  const proof=proofs[scope(name)],before=await eventCount(proof);
  const missing=await post(name,`/pruebas/${proof}/eventos`,{expected_revision:'1',kind:'requiere_ajuste'});
  assert.deepEqual([missing.status,missing.body.code],[422,'MOTIVO_REQUERIDO'],name);
  assert.equal(await eventCount(proof),before,name);
  const approved=await post(name,`/pruebas/${proof}/eventos`,{expected_revision:'1',kind:'aprobada'});
  assert.equal(approved.status,200,`${name}: ${JSON.stringify(approved.body)}`);
  assert.equal(approved.body.state,'aprobada');
  const item=order(name),path=`${base}/${item.orderId}/pruebas`;
  const second=await http.post(laboratory,path,{kind:'catalogo',proof_code:code,work_id:item.workIds[0]});
  assert.equal(second.status,201,`${name}: ${JSON.stringify(second.body)}`);
  const sent=await http.post(laboratory,`${path}/${second.body.proof_id}/eventos`,{expected_revision:'0',kind:'enviada',channel_code:channel});
  assert.equal(sent.status,200,`${name}: ${JSON.stringify(sent.body)}`);
  const adjustment=await post(name,`/pruebas/${second.body.proof_id}/eventos`,{expected_revision:'1',kind:'requiere_ajuste',note:'Revisar ajuste P8 SINTÉTICO'});
  assert.equal(adjustment.status,200,`${name}: ${JSON.stringify(adjustment.body)}`);
  assert.equal(adjustment.body.state,'requiere_ajuste');
 }
});

test('P7: después de aceptar, ningún portal archiva ni escribe evento',async()=>{
 for(const name of names){
  const item=order(name),before=(await owner.query('SELECT count(*)::int n FROM order_archive_events WHERE laboratory_id=$1 AND order_id=$2',[lab,item.orderId])).rows[0].n;
  const metadata=await get(name,'/archivo-vista');assert.equal(metadata.status,200,`${name}: ${JSON.stringify(metadata.body)}`);
  assert.equal(metadata.body.capabilities.can_archive,false,name);
  const denied=await post(name,'/archivo-vista/archivar',{});
  assert.deepEqual([denied.status,denied.body.code],[409,'PEDIDO_ACEPTADO'],name);
  assert.equal((await owner.query('SELECT count(*)::int n FROM order_archive_events WHERE laboratory_id=$1 AND order_id=$2',[lab,item.orderId])).rows[0].n,before,name);
 }
});

test('P7/P8 navegador: archivo cerrado tras aceptar y solo dentistas ven acciones de prueba',
 {skip:process.env.ERP_WEB_PORT!=='3029',timeout:180000},async()=>{
 const operation=randomUUID();
 await owner.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash,status,http_status,result) VALUES($1,$2,$3,'guardarConfiguracion','P8-UI-SINTETICO','confirmed',200,'{}')",[lab,USERS.admin,operation]);
 for(const [scope,payload] of [['comercial.precios',{redondeo:'ninguno',mostrar_iva_incluido:false}],['comercial.descuento_dentista',{activo:false,aplica_sobre_precio_especial:false,tope_pct:'100'}],['ordenes.duplicados',{valor:24,unidad:'horas'}]]){
  const revision=(await owner.query('SELECT (coalesce(max(revision),0)+1)::text revision FROM settings_versions WHERE laboratory_id=$1 AND scope=$2',[lab,scope])).rows[0].revision;
  await owner.query('INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason) VALUES($1,$2,$3,$4,$5,$6,$7)',[lab,scope,revision,payload,USERS.admin,operation,'P8 UI SINTÉTICO']);
  await owner.query('INSERT INTO settings_current(laboratory_id,scope,revision) VALUES($1,$2,$3) ON CONFLICT(laboratory_id,scope) DO UPDATE SET revision=excluded.revision',[lab,scope,revision]);
 }
 for(const name of ['admin','independent']){
  const id=uiOrders[name];assert.ok(id);
  const read=()=>http.raw(laboratory,{url:`${base}/${id}`,headers:{'x-order-context':labCtx}});
  let dto=await read();assert.equal(dto.status,200,`${name}: ${JSON.stringify(dto.body)}`);
  const quoted=await http.post(laboratory,`${base}/${id}/cotizacion`,{context_id:labCtx,expected_revision:dto.body.admin_revision,kind:'guardada',reason:null},{extraHeaders:{'x-order-context':labCtx}});
  assert.equal(quoted.status,201,`${name}: ${JSON.stringify(quoted.body)}`);
  dto=await read();assert.equal(dto.status,200,`${name}: ${JSON.stringify(dto.body)}`);
  const date=(await owner.query('SELECT ((clock_timestamp() AT TIME ZONE $1)::date+7)::text date',[config.laboratoryTimezone])).rows[0].date;
  const accepted=await http.post(laboratory,`${base}/${id}/aceptacion`,{context_id:labCtx,expected_revision:dto.body.admin_revision,
   expected_order_revision:dto.body.revision,quote_revision:quoted.body.quote_revision,priority:'normal',site_id:null,observations:null,
   commitments:dto.body.works.map(work=>({work_id:work.work_id,committed_due_date:date,requested_due_date_response:null,reason_code:'otro',reason:'P8 UI SINTÉTICO'}))},
   {extraHeaders:{'x-order-context':labCtx}});
  assert.equal(accepted.status,200,`${name}: ${JSON.stringify(accepted.body)}`);
  const path=`${base}/${id}/pruebas`,created=await http.post(laboratory,path,{kind:'catalogo',proof_code:code,work_id:uiWorks[name]});
  assert.equal(created.status,201,`${name}: ${JSON.stringify(created.body)}`);
  const sent=await http.post(laboratory,`${path}/${created.body.proof_id}/eventos`,{expected_revision:'0',kind:'enviada',channel_code:channel});
  assert.equal(sent.status,200,`${name}: ${JSON.stringify(sent.body)}`);
 }
 const web=`http://127.0.0.1:${process.env.ERP_WEB_PORT}`,browser=await chromium.launch({headless:true});
 try{for(const name of names){
  const context=await browser.newContext(),page=await context.newPage();page.setDefaultTimeout(30000);
  await page.goto(`${web}/captura/ordenes`);await page.getByRole('button',{name:'Iniciar sesión',exact:true}).click();
  await page.waitForURL(url=>url.port===String(process.env.ERP_OIDC_PORT));
  await page.locator('#username').fill(userNames[name]);await page.locator('#password').fill('Sintetico-local-123!');
  await page.locator('#kc-login').click();await page.waitForURL(url=>url.toString().startsWith(web));
  await page.goto(`${web}/captura/ordenes/${uiOrders[name]??uiOrders.admin}?context=${actors[name].context}`);
  const archive=page.getByRole('region',{name:'Caso y archivo de la orden'});
  await archive.getByText('Archivo de mi vista').waitFor();
  assert.equal(await archive.getByRole('button',{name:'Archivar en mi vista'}).count(),0,`${name}: aceptada`);
  const proof=page.locator('.captura-pruebas-operativas');await proof.waitFor();
  const article=proof.locator('article').filter({hasText:'Prueba P8 SINTÉTICA'}).last();
  await article.getByText('Enviada al dentista',{exact:true}).first().waitFor();
  const approve=article.getByRole('button',{name:'Aprobar prueba'}),adjust=article.getByRole('button',{name:'Pedir ajuste'});
  if(['dentist','independent'].includes(name)){
   await approve.waitFor();await adjust.waitFor();
  }else assert.equal(await approve.count()+await adjust.count(),0,`${name}: sin respuesta`);
  if(name==='dentist'){
   await page.getByText('Ayuda de captura').click();const help=page.getByRole('navigation',{name:'Temas de captura'});
   await help.getByText('Pruebas y respuestas').click();
   await help.getByText('Si el dentista tiene portal activo, solo él responde su prueba',{exact:false}).waitFor();
  }
  await context.close();
 }}finally{await browser.close();}
});
