import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {chromium} from 'playwright';
import {owner,config,USERS,nuevaApp,cliente,sesion} from './helpers.js';

const lab=config.labId, portalUser=USERS.logistica;
let app,http,portal,contexts={},orders={},works={},labContext,reasonCode,clinicInfo,item,pendingOrder,pendingUiOrder;
before(async()=>{
 const clinic=(await owner.query(`SELECT cp.customer_id,cd.dentist_id FROM customer_profiles cp JOIN customer_dentists cd
 ON (cd.laboratory_id,cd.customer_id)=(cp.laboratory_id,cp.customer_id)
 WHERE cp.laboratory_id=$1 AND cp.code='CLN-001' AND cd.active LIMIT 1`,[lab])).rows[0];
 const independent=(await owner.query(`SELECT cu.id customer_id,cd.dentist_id FROM customers cu JOIN customer_dentists cd
 ON (cd.laboratory_id,cd.customer_id)=(cu.laboratory_id,cu.id)
 WHERE cu.laboratory_id=$1 AND cu.kind='independent_dentist' AND cd.active LIMIT 1`,[lab])).rows[0];
 assert.ok(clinic&&independent);
 clinicInfo=clinic;item=randomUUID();const c=await owner.connect();
 try{
  await c.query('BEGIN');
  for(const permission of ['ordenes.exportar','ordenes.revisar'])await c.query(
   "INSERT INTO user_grants(id,laboratory_id,user_id,permission,scope) VALUES($1,$2,$3,$4,'laboratorio')",
   [randomUUID(),lab,portalUser,permission]);
  for(const [name,kind,source] of [['admin','clinic_admin',clinic],['staff','clinic_staff',clinic],
   ['dentist','clinic_dentist',clinic],['independent','independent_dentist',independent]]){
   const id=randomUUID();contexts[name]=id;
   await c.query(`INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,dentist_id)
    VALUES($1,$2,$3,$4,$5,$6)`,[lab,id,portalUser,kind,source.customer_id,
    ['dentist','independent'].includes(name)?source.dentist_id:null]);
   for(const permission of ['orders.read','orders.create',...(['clinic_admin','independent_dentist'].includes(kind)?['orders.economy.read']:[])])await c.query(
    'INSERT INTO order_context_grants(laboratory_id,context_id,permission) VALUES($1,$2,$3)',[lab,id,permission]);
  }
  labContext=randomUUID();reasonCode=`p15-${randomUUID().slice(0,8)}`;
  await c.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,capture_duty) VALUES($1,$2,$3,'lab_staff','reception')",[lab,labContext,USERS.admin]);
  for(const permission of ['orders.read','orders.create'])await c.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission) VALUES($1,$2,$3)',[lab,labContext,permission]);
  await c.query("INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,attributes) VALUES($1,$2,'motivos_cancelacion',$3,'Cierre P15 SINTÉTICO','{\"exige_orden_relacionada\":false}')",[lab,randomUUID(),reasonCode]);
  for(const source of [clinic]){
   const operation=randomUUID(),revision=(await c.query('SELECT revision::text FROM customer_portal_settings WHERE laboratory_id=$1 AND customer_id=$2',[lab,source.customer_id])).rows[0]?.revision??'0';
   await c.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash) VALUES($1,$2,$3,'guardarPoliticasCaptura','P12-P15-SINTETICO')",[lab,USERS.admin,operation]);
   await c.query("SELECT capture_save_policy($1,$2,$3,'ambos',false,ARRAY['ordenes']::text[],'todos',NULL,false,$4,'P12 P15 SINTÉTICO')",[USERS.admin,operation,source.customer_id,revision]);
   await c.query("UPDATE operations SET status='confirmed',http_status=200,result='{}' WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3",[lab,USERS.admin,operation]);
  }
  await c.query("INSERT INTO catalog_items(laboratory_id,id,category) VALUES($1,$2,'removible')",[lab,item]);
  await c.query(`INSERT INTO catalog_item_versions(laboratory_id,item_id,version,display_name,unit,details_schema_version,
   synthetic,enabled,concept_class,search_key,charge_unit,material_mode,restoration_kind,business_days,service_group)
   VALUES($1,$2,1,'P12 P15 SINTÉTICO','conjunto','sin-detalles-v1',true,true,'principal',
   'p12-p15-sintetico','cantidad','no_aplica','no_aplica',0,'digital')`,[lab,item]);
  for(const [scope,source] of [['clinic',clinic],['independent',independent]]){
   const order=randomUUID(),work=randomUUID(),line=randomUUID();orders[scope]=order;works[scope]=work;
   await c.query(`INSERT INTO orders(laboratory_id,id,captured_by,submitted_by,submitted_at,contract_version,
    customer_id,capture_context_id,submitted_context_id,capture_schema)
    VALUES($1,$2,$3,$3,clock_timestamp(),2,$4,$5,$5,'captura-v1')`,
    [lab,order,portalUser,source.customer_id,contexts[scope==='clinic'?'admin':'independent']]);
   await c.query(`INSERT INTO order_header_versions(laboratory_id,order_id,header_revision,patient_reference,
    requesting_dentist_id,dentition) VALUES($1,$2,1,$3,$4,'adulta')`,
    [lab,order,`Paciente ${scope} P12 P15 SINTÉTICO`,source.dentist_id]);
   await c.query('INSERT INTO works(laboratory_id,id,order_id,position) VALUES($1,$2,$3,1)',[lab,work,order]);
   await c.query(`INSERT INTO work_versions(laboratory_id,work_id,work_revision,catalog_item_id,catalog_item_version,
    quantity,unit,details_schema_version,details,urgent) VALUES($1,$2,1,$3,1,1,'conjunto','sin-detalles-v1','{}',false)`,
    [lab,work,item]);
   await c.query(`INSERT INTO work_lines(laboratory_id,order_id,header_revision,work_id,work_revision,line_no,
    line_key,catalog_item_id,catalog_item_version,quantity) VALUES($1,$2,1,$3,1,1,$4,$5,1,1)`,
    [lab,order,work,line,item]);
   await c.query("INSERT INTO order_sent_items(laboratory_id,order_id,header_revision,item_no,kind,label,other_text) VALUES($1,$2,1,1,'otro','Otro','P12 P15 SINTÉTICO')",[lab,order]);
  }
  await c.query('COMMIT');
 }catch(error){await c.query('ROLLBACK');throw error;}finally{c.release();}
 app=await nuevaApp({dispatcher:false});http=cliente(app);portal=await sesion(portalUser);
});
after(async()=>{await app?.close();await owner.end();});
const scope=name=>name==='independent'?'independent':'clinic';
const read=(name,suffix='')=>http.raw(portal,{url:`/api/v1/captura/ordenes/${orders[scope(name)]}${suffix}`,
 headers:{'x-order-context':contexts[name]}});
const post=(name,suffix,body)=>http.post(portal,`/api/v1/captura/ordenes/${orders[scope(name)]}${suffix}`,
 {context_id:contexts[name],...body},{extraHeaders:{'x-order-context':contexts[name]}});
const count=async(table,order)=>Number((await owner.query(`SELECT count(*) n FROM ${table} WHERE laboratory_id=$1 AND order_id=$2`,[lab,order])).rows[0].n);

test('P12/P13: los cuatro contextos portal no aceptan, fijan dinero ni exportan con permisos internos',async()=>{
 for(const name of ['admin','staff','dentist','independent']){
  const detail=await read(name);assert.equal(detail.status,200,`${name}: orden alcanzable`);
  const work=works[scope(name)],revision=detail.body.revision,adminRevision=detail.body.admin_revision;
  const attempts=[
   ['/aceptacion',{expected_revision:adminRevision,expected_order_revision:revision,quote_revision:'0',priority:'normal',site_id:null,observations:null,commitments:[{work_id:work,committed_due_date:'2030-01-01',requested_due_date_response:null,reason_code:null,reason:null}]}],
   ['/urgencia',{expected_revision:'0',work_id:work,pct:'10',reason:'P12 SINTÉTICO'}],
   ['/comercial',{expected_revision:'0',work_line_key:randomUUID(),line_kind:'concepto',price_key:'unico',action:'ajuste',amount:'1',sign:'+',reason:'P12 SINTÉTICO'}],
   ['/exocad/exportar',{expected_revision:revision,work_ids:[work]}]
  ];
  const before=await Promise.all(['order_exports','order_reviews'].map(table=>count(table,orders[scope(name)])));
  for(const [route,body] of attempts){const denied=await post(name,route,body);
   assert.equal(denied.status,403,`${name} ${route}: ${JSON.stringify(denied.body)}`);
   assert.ok(!('order_id' in denied.body)&&!('works' in denied.body)&&!('prices' in denied.body),name);
  }
  const after=await Promise.all(['order_exports','order_reviews'].map(table=>count(table,orders[scope(name)])));
  assert.deepEqual(after,before,`${name}: sin escrituras`);
 }
});

// CAP-12: la prueba P14 (aprobación interna de la clínica, R-230) se retiró junto con la función.
test('P15: cuatro contextos conservan lectura tras cierre, pero no escriben',async()=>{
 const labSession=await sesion('admin');
 for(const order of Object.values(orders)){
  const written=await http.post(labSession,`/api/v1/captura/ordenes/${order}/mensajes`,{text:'Mensaje previo al cierre P15 SINTÉTICO'});
  assert.equal(written.status,201,JSON.stringify(written.body));
  const state=(await owner.query('SELECT revision::text FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',[lab,order])).rows[0];
  const cancelled=await http.post(labSession,`/api/v1/captura/ordenes/${order}/cancelacion`,{context_id:labContext,expected_revision:state.revision,reason_code:reasonCode,reason_text:'Cierre P15 SINTÉTICO',related_order_id:null},{extraHeaders:{'x-order-context':labContext}});
  assert.equal(cancelled.status,200,JSON.stringify(cancelled.body));
 }
 for(const name of ['admin','staff','dentist','independent']){
  const before=await count('order_messages',orders[scope(name)]),thread=await read(name,'/mensajes');
  assert.equal(thread.status,200,`${name}: ${JSON.stringify(thread.body)}`);
  assert.equal(thread.body.can_write,false,name);
  assert.ok(thread.body.items.some(item=>item.body==='Mensaje previo al cierre P15 SINTÉTICO'),name);
  const denied=await post(name,'/mensajes',{text:`Respuesta cerrada ${name} SINTÉTICA`});
  assert.deepEqual([denied.status,denied.body.code],[409,'ORDEN_CERRADA'],`${name}: ${JSON.stringify(denied.body)}`);
  assert.equal(await count('order_messages',orders[scope(name)]),before,`${name}: sin mensaje nuevo`);
 }
});

test('P12/P13/P15 navegador: acciones prohibidas ausentes y chat cerrado de sólo lectura',
 {skip:process.env.ERP_WEB_PORT!=='3029',timeout:180000},async()=>{
 const base=`http://127.0.0.1:${process.env.ERP_WEB_PORT}`;
 const browser=await chromium.launch({headless:true});
 try{
  const actor=await browser.newContext(),page=await actor.newPage();page.setDefaultTimeout(30000);
  await page.goto(`${base}/captura/ordenes`);
  await page.getByRole('button',{name:'Iniciar sesión',exact:true}).click();
  await page.waitForURL(url=>url.port===String(process.env.ERP_OIDC_PORT));
  await page.locator('#username').fill('logistica');
  await page.locator('#password').fill('Sintetico-local-123!');
  await page.locator('#kc-login').click();await page.waitForURL(url=>url.toString().startsWith(base));
  for(const name of ['admin','staff','dentist','independent']){
   await page.goto(`${base}/captura/ordenes/${orders[scope(name)]}?context=${contexts[name]}`);
   const chat=page.getByRole('region',{name:'Chat de la orden'});await chat.waitFor();
   await chat.getByText('Abrir chat de la orden').click();
   await chat.getByText('Mensaje previo al cierre P15 SINTÉTICO').waitFor();
   await chat.getByText('La orden está cerrada. El chat se conserva en solo lectura.').waitFor();
   assert.equal(await chat.getByRole('button',{name:'Enviar mensaje'}).count(),0,`${name}: sin escritura`);
   assert.equal(await page.getByRole('region',{name:'Exportación a exocad'}).count(),0,`${name}: sin exportar`);
   assert.equal(await page.getByRole('button',{name:/Aceptar orden|Aceptar y pasar a producción|Generar archivo exocad|Guardar urgencia|Guardar descuento/}).count(),0,
    `${name}: sin facultades del laboratorio`);
  }
  await page.getByText('Ayuda de captura').click();
  const help=page.getByRole('navigation',{name:'Temas de captura'});
  await help.getByText('Mensajes y lectura').click();
  await help.getByText('una orden cerrada no admite mensajes nuevos',{exact:false}).waitFor();
  await help.getByText('Exportación a exocad').click();
  await help.getByText('el portal nunca exporta',{exact:false}).waitFor();
  await actor.close();
 }finally{await browser.close();}
});
