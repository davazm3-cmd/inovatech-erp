import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {chromium} from 'playwright';
import pg from 'pg';
import {cargarConfig,ownerDb,LAB_ID} from '../apps/api/src/config.js';

const env=process.env;
if(!/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(env.ERP_DB_NAME??'')||!/^302[1-9]$/.test(env.ERP_WEB_PORT??'')||!/^312[1-9]$/.test(env.ERP_API_PORT??'')||!env.ERP_OIDC_PORT)throw new Error('S2 navegador exige arnés aislado.');
const base=`http://127.0.0.1:${env.ERP_WEB_PORT}`;
const users={admin:'a0000000-0000-4000-8000-000000000001',coordinador:'a0000000-0000-4000-8000-000000000002',recepcion:'a0000000-0000-4000-8000-000000000009',finanzas:'a0000000-0000-4000-8000-000000000007',direccion:'a0000000-0000-4000-8000-000000000008',portal:'a0000000-0000-4000-8000-000000000006'};

async function fixture(db){
 const c=await db.connect(),orderId=randomUUID(),contexts={};
 try{await c.query('BEGIN');
  const source=(await c.query("SELECT cd.customer_id,cd.dentist_id FROM customer_dentists cd JOIN customer_profiles cp USING(laboratory_id,customer_id) WHERE cd.laboratory_id=$1 AND cp.code='CLN-001' AND cd.active ORDER BY cd.dentist_id LIMIT 1",[LAB_ID])).rows[0];assert.ok(source);
  for(const [role,user] of Object.entries(users)){
   const id=randomUUID();contexts[role]=id;
   await c.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,capture_duty) VALUES($1,$2,$3,$4,$5,$6)",
    [LAB_ID,id,user,role==='portal'?'clinic_admin':'lab_staff',source.customer_id,role==='portal'?null:'reception']);
   await c.query("INSERT INTO order_context_grants(laboratory_id,context_id,permission) VALUES($1,$2,'orders.read')",[LAB_ID,id]);
   if(role==='portal')await c.query("INSERT INTO order_context_grants(laboratory_id,context_id,permission) VALUES($1,$2,'orders.economy.read')",[LAB_ID,id]);
  }
  const item=randomUUID(),work=randomUUID(),line=randomUUID();
  await c.query("INSERT INTO orders(laboratory_id,id,captured_by,submitted_by,submitted_at,contract_version,customer_id,capture_context_id,submitted_context_id,capture_schema) VALUES($1,$2,$3,$3,clock_timestamp(),2,$4,$5,$5,'captura-v1')",[LAB_ID,orderId,users.recepcion,source.customer_id,contexts.recepcion]);
  await c.query("INSERT INTO order_header_versions(laboratory_id,order_id,header_revision,patient_reference,requesting_dentist_id,dentition) VALUES($1,$2,1,'S2 permisos SINTÉTICOS',$3,'adulta')",[LAB_ID,orderId,source.dentist_id]);
  await c.query("INSERT INTO catalog_items(laboratory_id,id,category) VALUES($1,$2,'removible')",[LAB_ID,item]);
  await c.query("INSERT INTO catalog_item_versions(laboratory_id,item_id,version,display_name,unit,details_schema_version,synthetic,enabled,concept_class,search_key,charge_unit,material_mode,restoration_kind,business_days) VALUES($1,$2,1,'Servicio S2 SINTÉTICO','conjunto','sin-detalles-v1',true,true,'principal','servicio-s2-sintetico','cantidad','no_aplica','no_aplica',0)",[LAB_ID,item]);
  const priceList=(await c.query('SELECT id FROM price_lists WHERE laboratory_id=$1 AND active AND is_default LIMIT 1',[LAB_ID])).rows[0]?.id;
  assert.ok(priceList,'lista de precios sintética');
  await c.query("INSERT INTO price_list_items(laboratory_id,price_list_id,catalog_item_id,price_key,price) VALUES($1,$2,$3,'unico',100)",
   [LAB_ID,priceList,item]);
  await c.query('INSERT INTO works(laboratory_id,id,order_id,position) VALUES($1,$2,$3,1)',[LAB_ID,work,orderId]);
  await c.query("INSERT INTO work_versions(laboratory_id,work_id,work_revision,catalog_item_id,catalog_item_version,quantity,unit,details_schema_version,details) VALUES($1,$2,1,$3,1,1,'conjunto','sin-detalles-v1','{}')",[LAB_ID,work,item]);
  await c.query('INSERT INTO work_lines(laboratory_id,order_id,header_revision,work_id,work_revision,line_no,line_key,catalog_item_id,catalog_item_version,quantity) VALUES($1,$2,1,$3,1,1,$4,$5,1,1)',[LAB_ID,orderId,work,line,item]);
  await c.query("INSERT INTO order_sent_items(laboratory_id,order_id,header_revision,item_no,kind,label,other_text) VALUES($1,$2,1,1,'otro','Otro','Modelo S2 SINTÉTICO')",[LAB_ID,orderId]);
  const configurationOperation=randomUUID();
  await c.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash) VALUES($1,$2,$3,'guardarConfiguracion','S2A-COTIZACION-UI')",
   [LAB_ID,users.admin,configurationOperation]);
  for(const [scope,payload] of [
   ['comercial.precios',{redondeo:'ninguno',mostrar_iva_incluido:false}]]){
   const revision=(await c.query('SELECT (coalesce(max(revision),0)+1)::text AS revision FROM settings_versions WHERE laboratory_id=$1 AND scope=$2',
    [LAB_ID,scope])).rows[0].revision;
   await c.query('INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason) VALUES($1,$2,$3,$4,$5,$6,$7)',
    [LAB_ID,scope,revision,JSON.stringify(payload),users.admin,configurationOperation,'Cotización de pantalla S2-A SINTÉTICA']);
   await c.query('INSERT INTO settings_current(laboratory_id,scope,revision) VALUES($1,$2,$3) ON CONFLICT(laboratory_id,scope) DO UPDATE SET revision=excluded.revision',
    [LAB_ID,scope,revision]);
  }
  await c.query("UPDATE operations SET status='confirmed',http_status=200,result='{}' WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3",
   [LAB_ID,users.admin,configurationOperation]);
  const policyRevision=(await c.query('SELECT revision::text FROM customer_portal_settings WHERE laboratory_id=$1 AND customer_id=$2',
   [LAB_ID,source.customer_id])).rows[0]?.revision??'0';
  const policyOperation=randomUUID();
  await c.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash) VALUES($1,$2,$3,'guardarPoliticasCaptura','SINTETICO-S2A-DESGLOSE')",
   [LAB_ID,users.admin,policyOperation]);
  await c.query("SELECT capture_save_policy($1,$2,$3,'ambos',false,ARRAY['ordenes']::text[],'todos',NULL,false,$4,'Cotización portal S2-A SINTÉTICA')",
   [users.admin,policyOperation,source.customer_id,policyRevision]);
  await c.query("UPDATE operations SET status='confirmed',http_status=200,result='{}' WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3",
   [LAB_ID,users.admin,policyOperation]);
  await c.query("INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,attributes) VALUES($1,$2,'motivos_cancelacion','s2-sintetico','Motivo S2 SINTÉTICO','{\"exige_orden_relacionada\":false}'),($1,$3,'motivos_correccion_estado','s2-correccion','Corrección S2 SINTÉTICA','{}') ON CONFLICT(laboratory_id,catalog_key,code) DO NOTHING",[LAB_ID,randomUUID(),randomUUID()]);
  await c.query('COMMIT');return {orderId,contexts,workId:work};
 }catch(error){await c.query('ROLLBACK');throw error;}finally{c.release();}
}

async function login(browser,role){
 const context=await browser.newContext(),page=await context.newPage(),errors=[];page.on('pageerror',error=>errors.push(error.message));
 await page.goto(`${base}/captura/ordenes`);await page.getByRole('button',{name:'Iniciar sesión',exact:true}).click();await page.waitForURL(url=>url.port===String(env.ERP_OIDC_PORT));
 await page.locator('#username').fill(role==='admin'?'admin-lab':role==='portal'?'logistica':role);await page.locator('#password').fill('Sintetico-local-123!');await page.locator('#kc-login').click();await page.waitForURL(url=>url.toString().startsWith(base));
 return {context,page,errors};
}

test('S2 L4/L5/L9/L10 y S2-A VL06: acciones por permiso y notas internas privadas',{timeout:180000},async()=>{
 const db=new pg.Pool(ownerDb(cargarConfig()));let browser,contextosCreados=[];
 try{
  const {orderId,contexts}=await fixture(db);browser=await chromium.launch();let quotedTotal;contextosCreados=Object.values(contexts);
  const quoteActor=await login(browser,'admin');
  try{
   const session=await(await quoteActor.page.request.get(`${base}/api/v1/session`)).json();
   const revision=(await db.query('SELECT revision::text FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',
    [LAB_ID,orderId])).rows[0].revision;
   const quote=await quoteActor.page.request.post(`${base}/api/v1/captura/ordenes/${orderId}/cotizacion`,{
    headers:{'x-csrf-token':session.csrf_token,'x-order-context':contexts.admin,'idempotency-key':randomUUID(),Origin:base},
    data:{context_id:contexts.admin,expected_revision:revision,kind:'guardada',reason:null}});
   assert.equal(quote.status(),201,await quote.text());
   const line=(await db.query('SELECT line_key FROM work_lines WHERE laboratory_id=$1 AND order_id=$2 LIMIT 1',
    [LAB_ID,orderId])).rows[0].line_key;
   const discount=await quoteActor.page.request.post(`${base}/api/v1/captura/ordenes/${orderId}/comercial`,{
    headers:{'x-csrf-token':session.csrf_token,'x-order-context':contexts.admin,'idempotency-key':randomUUID(),Origin:base},
    data:{context_id:contexts.admin,expected_revision:'0',work_line_key:line,line_kind:'concepto',price_key:'unico',
     action:'ajuste',amount:'10.00',sign:'+',reason:'Ajuste S2-A SINTÉTICO'}});
   assert.equal(discount.status(),200,await discount.text());
   const currentRevision=(await db.query('SELECT revision::text FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',
    [LAB_ID,orderId])).rows[0].revision;
   const requote=await quoteActor.page.request.post(`${base}/api/v1/captura/ordenes/${orderId}/cotizacion`,{
    headers:{'x-csrf-token':session.csrf_token,'x-order-context':contexts.admin,'idempotency-key':randomUUID(),Origin:base},
    data:{context_id:contexts.admin,expected_revision:currentRevision,kind:'recotizacion',reason:'Ajuste S2-A SINTÉTICO'}});
   assert.equal(requote.status(),201,await requote.text());
   const quoted=await quoteActor.page.request.get(`${base}/api/v1/captura/ordenes/${orderId}/cotizacion`,
    {headers:{'x-order-context':contexts.admin}});
   assert.equal(quoted.status(),200,await quoted.text());
   const breakdown=await quoted.json();quotedTotal=breakdown.current.quote.total;
   assert.equal(breakdown.current.lines[0].price_origin,'lista');
   assert.equal(breakdown.current.lines[0].adjustment_amount,'10.00'); // C5: el ajuste '+' de 10.00 sustituye al descuento de 10.00
   assert.equal('urgency_amount' in breakdown.current.works[0],false,'la cotización ya no trae recargo de urgencia');
  }finally{await quoteActor.context.close();}
  for(const role of ['recepcion','coordinador','admin']){
   const actor=await login(browser,role);
   try{
    await actor.page.goto(`${base}/captura/ordenes/${orderId}?context=${contexts[role]}`);
    await actor.page.getByRole('heading',{name:'Producción, cancelar o reabrir'}).waitFor();
    const review=actor.page.getByRole('region',{name:'Revisión del laboratorio'}),actions=actor.page.getByRole('region',{name:'Producción, cancelar o reabrir la orden'}).getByRole('combobox',{name:'Acción'});
    if(role==='recepcion')assert.equal(await review.count(),0);
    else{await review.getByRole('button',{name:'Aceptar orden'}).waitFor();await review.getByRole('button',{name:'Devolver para corrección'}).waitFor();}
    const quotation=actor.page.getByRole('region',{name:'Cotización de la orden'});
    if(role==='admin'){
     // David, 2026-12-08: la vista previa no se repite si su total es el de la cotización vigente; el total se lee en la cotización actual.
     await quotation.locator('p',{hasText:new RegExp(`^Total:\\s*${new Intl.NumberFormat('es-MX',{style:'currency',currency:'MXN'}).format(Number(quotedTotal)).replace(/[$.]/g,'\\$&')}$`)}).waitFor();
     assert.equal(await quotation.getByRole('region',{name:'Vista previa'}).count(),0,'sin vista previa repetida');
     await quotation.getByRole('heading',{name:'Cotización actual'}).waitFor();
     const breakdown=quotation.getByRole('table',{name:'Desglose de cotización actual'});
     assert.doesNotMatch(await breakdown.innerText(),/lista|Origen/,'el origen «lista» no se muestra (David, 2026-12-08)');
     assert.match(await breakdown.innerText(),/\$10\.00/);
     assert.doesNotMatch(await quotation.innerText(),/Urgencia/);
    }else assert.equal(await quotation.count(),0,`${role}: sin desglose económico`);
    await actions.locator('option',{hasText:'Cancelar orden'}).waitFor({state:'attached'});
    const labels=await actions.locator('option').allTextContents();
    assert.equal(labels.includes('Cancelar orden'),true,role+': Recepción cancela desde 2026-12-08 (ACC-01)');
    assert.equal(labels.includes('Descancelar orden'),false,'orden aún no cancelada');
    const notes=actor.page.getByRole('region',{name:'Notas internas'});
    await notes.waitFor();
    if(role==='recepcion'){
     await notes.getByRole('button',{name:'Nueva nota'}).click();
     await notes.getByPlaceholder('Escribe la nota interna…').fill('Nota de S2-A visible solo al laboratorio · SINTÉTICA');
     await notes.getByRole('button',{name:'Guardar nota'}).click();
    }
    await notes.getByText('Nota de S2-A visible solo al laboratorio · SINTÉTICA').waitFor();
    if(role==='admin'){
     await actor.page.getByText('Ayuda de captura').click();
     const help=actor.page.getByRole('navigation',{name:'Temas de captura'});
     await help.getByText('Notas internas del laboratorio').click();
     assert.match(await help.getByText('El personal del laboratorio con permiso de lectura',{exact:false}).innerText(),/El portal nunca recibe estas notas/);
     await help.getByText('Cotización y acceso a importes').click();
     assert.match(await help.getByText('En el laboratorio, la vista previa exige permiso',{exact:false}).innerText(),/Coordinación sin economía ve conceptos y faltantes sin precio/);
    }
    assert.deepEqual(actor.errors,[],role);
   }finally{await actor.context.close();}
  }
  for(const role of ['finanzas','direccion']){
  const finance=await login(browser,role);
  try{
   await finance.page.goto(`${base}/captura/ordenes/${orderId}?context=${contexts[role]}`);
   const quotation=finance.page.getByRole('region',{name:'Cotización de la orden'});
   await quotation.getByRole('heading',{name:'Cotización actual'}).waitFor();
   await quotation.getByText(new Intl.NumberFormat('es-MX',{style:'currency',currency:'MXN'}).format(Number(quotedTotal)),{exact:false}).first().waitFor();
   assert.match(await quotation.getByRole('table',{name:'Desglose de cotización actual'}).innerText(),/Ajuste[\s\S]*\$10\.00/);
   assert.doesNotMatch(await quotation.innerText(),/Urgencia/);
   // Respuesta 42 (2026-10-22): Dirección cotiza como Administración y Finanzas solo consulta el importe guardado. David, 2026-12-08: la vista
   // previa solo aparece si dice algo distinto de la cotización vigente; aquí coincide, así que nadie la ve repetida.
   assert.equal(await quotation.getByRole('region',{name:'Vista previa'}).count(),0,`${role}: sin vista previa repetida`);
   // Dirección cotiza como Administración (ve el formulario de cargo manual); Finanzas solo consulta el importe guardado.
   assert.equal(await quotation.getByRole('form',{name:'Cargo manual'}).count(),role==='direccion'?1:0,role==='direccion'?'direccion: edita el cargo manual':`${role}: consulta el importe guardado sin formulario de cargo`);
   assert.equal(await quotation.getByRole('alert').count(),0,'sin error al cargar cotización guardada');
   assert.deepEqual(finance.errors,[]);
  }finally{await finance.context.close();}
  }
  const portal=await login(browser,'portal');
  try{
   await portal.page.goto(`${base}/captura/ordenes/${orderId}?context=${contexts.portal}`);
   await portal.page.getByRole('heading',{name:'Captura de orden'}).waitFor();
   const portalQuote=portal.page.getByRole('region',{name:'Cotización de la orden'});
   await portalQuote.getByRole('heading',{name:'Cotización actual'}).waitFor();
   assert.match(await portalQuote.getByRole('table',{name:'Desglose de cotización actual'}).innerText(),/Ajuste[\s\S]*\$10\.00/);
   assert.doesNotMatch(await portalQuote.innerText(),/Urgencia/);
   await portalQuote.getByText(new Intl.NumberFormat('es-MX',{style:'currency',currency:'MXN'}).format(Number(quotedTotal)),{exact:false}).first().waitFor();
   assert.equal(await portal.page.getByRole('region',{name:'Notas internas'}).count(),0);
   assert.equal(await portal.page.getByText('Nota de S2-A visible solo al laboratorio · SINTÉTICA').count(),0);
   assert.deepEqual(portal.errors,[]);
  }finally{await portal.context.close();}
  const canceller=await login(browser,'admin');
  try{
   const stateResponse=await canceller.page.request.get(`${base}/api/v1/captura/ordenes/${orderId}/estado`,{headers:{'x-order-context':contexts.admin}});assert.equal(stateResponse.status(),200);
   const state=await stateResponse.json(),session=await(await canceller.page.request.get(`${base}/api/v1/session`)).json();
   const response=await canceller.page.request.post(`${base}/api/v1/captura/ordenes/${orderId}/cancelacion`,{headers:{'x-csrf-token':session.csrf_token,'x-order-context':contexts.admin,'idempotency-key':randomUUID(),Origin:base},data:{context_id:contexts.admin,expected_revision:state.admin_revision,reason_code:'s2-sintetico',reason_text:'Permisos S2 SINTÉTICOS'}});
   assert.equal(response.status(),200,await response.text());
  }finally{await canceller.context.close();}
  for(const role of ['coordinador','admin']){
   const actor=await login(browser,role);
   try{
    const loaded=actor.page.waitForResponse(response=>new URL(response.url()).pathname===`/api/v1/captura/ordenes/${orderId}/estado`&&response.status()===200);
    await actor.page.goto(`${base}/captura/ordenes/${orderId}?context=${contexts[role]}`);await loaded;
    const actions=actor.page.getByRole('region',{name:'Producción, cancelar o reabrir la orden'}).getByRole('combobox',{name:'Acción'});await actions.waitFor();
    const labels=await actions.locator('option').allTextContents();
    assert.equal(labels.includes('Descancelar orden'),role==='admin',role);
    assert.deepEqual(actor.errors,[],role);
   }finally{await actor.context.close();}
  }
 }finally{
  await browser?.close();
  // Estado compartido: estos contextos de recepción ligados a Clínica A solo tienen orders.read; si siguen activos,
  // otras pruebas que eligen «Clínica A» en /alta-local los toman y no ven solicitantes. La orden y la auditoría quedan.
  if(contextosCreados.length)await db.query('UPDATE order_contexts SET active=false WHERE laboratory_id=$1 AND id=ANY($2::uuid[])',[LAB_ID,contextosCreados]);
  await db.end();
 }
});
