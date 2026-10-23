import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {cargarConfig,ownerDb,LAB_ID} from '../apps/api/src/config.js';
import {MENSAJE_PRIVACIDAD_AYUDA} from '../shared/captura-ayuda.mjs';

const env=process.env;
if(!/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(env.ERP_DB_NAME??'')||!/^302[1-9]$/.test(env.ERP_WEB_PORT??'')||!/^312[1-9]$/.test(env.ERP_API_PORT??'')||!env.ERP_OIDC_PORT)throw Error('Exige base, web, API y OIDC propios del arnés ERP.');
const base=`http://127.0.0.1:${env.ERP_WEB_PORT}`;
const privatePatient='PACIENTE-CA228-SINTETICO-PRIVADO';

async function consultarSinFiltracion(page,help,prompt,{publicGuide=false}={}){
 await page.waitForLoadState('networkidle');
 const requests=[];
 const observe=request=>requests.push(request.url());
 page.on('request',observe);
 try{
  await help.getByRole('textbox',{name:'Pregunta sobre el funcionamiento'}).fill(prompt);
  await help.getByRole('button',{name:'Consultar ayuda publicada'}).click();
  const answer=help.locator('#ayuda-respuesta');
  if(publicGuide)await answer.locator('[data-guide-id]').first().waitFor();
  else await answer.getByText(MENSAJE_PRIVACIDAD_AYUDA,{exact:true}).waitFor();
  await page.waitForTimeout(100);
  assert.deepEqual(requests,[],'consultar el asistente no hace peticiones de red');
  assert.doesNotMatch(await answer.innerText(),/PACIENTE-CA228|987654\.32|NOTA-CA228/);
  if(!publicGuide)assert.equal(await answer.locator('[data-guide-id]').count(),0);
  return answer;
 }finally{page.off('request',observe);}
}

test('CA-227/228 navegador: ayuda contextual y asistente sin datos privados',{timeout:120000},async()=>{
 let browser;
 const db=new pg.Pool(ownerDb(cargarConfig()));
 try{
  const contextId=randomUUID();
  const item=randomUUID();
  const catalogSetup=await db.connect();
  try{
   await catalogSetup.query('BEGIN');
   await catalogSetup.query("INSERT INTO catalog_items(laboratory_id,id,category)VALUES($1,$2,'servicios')",[LAB_ID,item]);
   await catalogSetup.query(`INSERT INTO catalog_item_versions(laboratory_id,item_id,version,display_name,unit,details_schema_version,synthetic,enabled,concept_class,search_key,charge_unit,material_mode,restoration_kind,business_days,service_group)
   VALUES($1,$2,1,'Ayuda CA-227 SINTÉTICA','conjunto','sin-detalles-v1',true,true,'principal','ayuda ca 227 sintetica','cantidad','no_aplica','no_aplica',0,'digital')`,[LAB_ID,item]);
   await catalogSetup.query('COMMIT');
  }catch(error){await catalogSetup.query('ROLLBACK');throw error;}finally{catalogSetup.release();}
  const customer=(await db.query("SELECT customer_id FROM customer_profiles WHERE laboratory_id=$1 AND code='CLN-001'",[LAB_ID])).rows[0];
  assert.ok(customer);
  await db.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,capture_duty)VALUES($1,$2,'a0000000-0000-4000-8000-000000000001','lab_staff',$3,'reception')",[LAB_ID,contextId,customer.customer_id]);
  for(const permission of ['orders.read','orders.create'])await db.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,$3)',[LAB_ID,contextId,permission]);
  browser=await chromium.launch();
  const page=await browser.newPage(),errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.goto(`${base}/captura/ordenes?context=${contextId}`);
  await page.getByRole('button',{name:'Iniciar sesión',exact:true}).click();
  await page.waitForURL(url=>url.port===String(env.ERP_OIDC_PORT));
  await page.locator('#username').fill('admin-lab');
  await page.locator('#password').fill('Sintetico-local-123!');
  await page.locator('#kc-login').click();
  await page.waitForURL(url=>url.toString().startsWith(base));
  await page.goto(`${base}/captura/ordenes?context=${contextId}`);
  const help=page.locator('aside[data-help-id="captura.ayuda"]');
  await help.getByText('Ayuda de captura').click();
  await help.getByText('Versión captura-v1').waitFor();
  await page.waitForFunction(()=>{const fieldset=document.querySelector('form[data-help-id="captura.guardar"] fieldset');return fieldset&&!fieldset.disabled;});
  assert.equal(await page.locator('main.captura-orden-page').getAttribute('data-capture-id'),'captura.captura-orden-page.pantalla-01');
  const duplicateIds=target=>target.evaluate(()=>{
   const seen=new Set(),duplicates=[];
   for(const node of document.querySelectorAll('main.captura-orden-page [data-capture-id]')){
    const scopes=[];for(let parent=node;parent;parent=parent.parentElement)if(parent.dataset.captureInstance)scopes.unshift(parent.dataset.captureInstance);
    const key=`${node.dataset.captureId}|${scopes.join('/')}`;
    if(seen.has(key))duplicates.push(key);else seen.add(key);
   }
   return duplicates;
  });
  assert.deepEqual(await duplicateIds(page),[],'ids de pantalla, campo y mensaje sin duplicados efectivos');
  await page.getByRole('textbox',{name:/Nombre o referencia del paciente/}).focus();
  const active=help.locator('#ayuda-tema-activo');
  await help.locator('#ayuda-tema-activo[data-guide-id="captura.paciente"]').waitFor();
  assert.equal(await active.getAttribute('data-guide-id'),'captura.paciente');
  assert.match(await active.innerText(),/300 caracteres/);
  assert.equal(await help.locator('[id="ayuda-captura.paciente"]').getAttribute('data-guide-id'),'captura.paciente');
  await page.getByRole('searchbox',{name:'Buscar concepto'}).focus();
  await help.locator('#ayuda-tema-activo[data-guide-id="captura.trabajos"]').waitFor();
  assert.equal(await active.getAttribute('data-guide-id'),'captura.trabajos');
  await page.getByRole('button',{name:'Agregar trabajo'}).click();
  await page.getByRole('heading',{name:'Trabajo 2',exact:true}).waitFor();
  // David (2026-10-18): el trabajo recién agregado queda activo en el odontograma.
  await page.getByRole('heading',{name:'Trabajo 2',exact:true}).locator('..').getByText('Se marca en el odontograma').waitFor();
  assert.equal(await page.getByRole('group',{name:'Trabajo activo'}).getByRole('button',{pressed:true}).count(),1);assert.match(await page.getByRole('group',{name:'Trabajo activo'}).getByRole('button',{pressed:true}).textContent(),/^Trabajo 2( ·|$)/);
  assert.deepEqual(await duplicateIds(page),[],'dos trabajos tienen claves de instancia distintas');
  await page.getByRole('button',{name:'Guardar borrador privado',exact:true}).click();
  const validation=page.locator('[data-capture-id="captura.captura-orden-page.error-02"][role="alert"]');
  await validation.waitFor();
  assert.ok(await validation.locator('[data-capture-id="captura.captura-orden-page.error-detalle"]').count());
  // David (2026-10-18): el aviso queda a la vista y con el foco; antes quedaba arriba y Guardar parecía no hacer nada.
  await page.waitForFunction(()=>{const e=document.querySelector('[data-capture-id="captura.captura-orden-page.error-02"]');const r=e?.getBoundingClientRect();return r&&r.top>=0&&r.bottom<=innerHeight&&document.activeElement===e;});
  assert.deepEqual(await duplicateIds(page),[],'errores de validación con claves sin duplicados');
  await help.getByRole('textbox',{name:'Pregunta sobre el funcionamiento'}).fill('guardar borrador');
  await help.getByRole('button',{name:'Consultar ayuda publicada'}).click();
  const answer=help.locator('#ayuda-respuesta');
  await answer.waitFor();
  assert.ok(await answer.locator('[data-guide-id]').count());
  await page.getByRole('textbox',{name:/Nombre o referencia del paciente/}).fill(privatePatient);
  const dentist=page.getByRole('combobox',{name:/Dentista solicitante/});
  await dentist.locator('option[value]:not([value=""])').first().waitFor({state:'attached'});
  await dentist.selectOption(await dentist.locator('option[value]:not([value=""])').first().getAttribute('value'));
  await page.getByRole('group',{name:'Dentición'}).getByRole('button',{name:'Adulta',exact:true}).click();
  const works=page.locator('.captura-trabajos article');
  const odont=page.getByRole('region',{name:'Odontograma de captura'});
  for(const [index,work] of (await works.all()).entries()){
   await work.getByRole('combobox',{name:'Tipo',exact:true}).selectOption('servicios');
   await work.getByRole('combobox',{name:'Concepto principal'}).selectOption(item);
   await work.locator('summary',{hasText:'Más opciones'}).first().click();
   await work.getByLabel('Conjuntos de producción',{exact:false}).fill('1');
   await odont.getByRole('group',{name:'Trabajo activo'}).getByRole('button',{name:new RegExp(`^${`Trabajo ${index+1}`}( ·|$)`)}).click();
   await odont.getByLabel('Cantidad de esta línea',{exact:false}).fill('1');
  }
  const saveResponse=page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname==='/api/v1/captura/ordenes');
  await page.getByRole('button',{name:'Guardar borrador privado',exact:true}).click();
  const saved=await saveResponse;assert.equal(saved.status(),201,await saved.text());
  await page.getByRole('heading',{name:'Borrador guardado'}).waitFor();
  assert.equal(await page.getByRole('textbox',{name:/Nombre o referencia del paciente/}).inputValue(),privatePatient);
  const cycle=page.locator('[data-capture-id="captura.captura-orden-page.estado-ciclo"]');
  assert.match(await cycle.innerText(),/borrador/i);
  assert.equal(await page.locator('[data-capture-id="captura.captura-orden-page.pantalla-estado-orden"]').getAttribute('data-help-id'),'captura.estado');
  assert.deepEqual(await duplicateIds(page),[],'borrador guardado conserva ids efectivos únicos');
  await consultarSinFiltracion(page,help,`¿Cuánto cuesta mi orden ${privatePatient}?`);
  await consultarSinFiltracion(page,help,`guardar ${privatePatient}`,{publicGuide:true});
  const portalContextId=randomUUID();
  const portalCustomer=randomUUID(),portalDentist=randomUUID();
  await db.query("INSERT INTO customers(laboratory_id,id,kind,display_name)VALUES($1,$2,'clinic','Clínica CA-227 SINTÉTICA')",[LAB_ID,portalCustomer]);
  await db.query("INSERT INTO customer_profiles(laboratory_id,customer_id,code,status)VALUES($1,$2,$3,'activo')",[LAB_ID,portalCustomer,`CA227-${portalContextId.slice(0,8)}`]);
  await db.query("INSERT INTO dentists(laboratory_id,id,display_name)VALUES($1,$2,'Dentista CA-227 SINTÉTICO')",[LAB_ID,portalDentist]);
  await db.query('INSERT INTO customer_dentists(laboratory_id,customer_id,dentist_id)VALUES($1,$2,$3)',[LAB_ID,portalCustomer,portalDentist]);
  await db.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id)VALUES($1,$2,'a0000000-0000-4000-8000-000000000006','clinic_staff',$3)",[LAB_ID,portalContextId,portalCustomer]);
  for(const permission of ['orders.read','orders.create'])await db.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,$3)',[LAB_ID,portalContextId,permission]);
  const policy=randomUUID();
  const setup=await db.connect();
  try{
   await setup.query('BEGIN');
   await setup.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash)VALUES($1,'a0000000-0000-4000-8000-000000000001',$2,'guardarPoliticasCaptura','SINTETICO-CA227-S8')",[LAB_ID,policy]);
   await setup.query("SELECT capture_save_policy($1,$2,$3,'ambos',false,ARRAY['ordenes']::text[],'todos',NULL,false,0,'Política S8 SINTÉTICA')",['a0000000-0000-4000-8000-000000000001',policy,portalCustomer]);
   await setup.query("UPDATE operations SET status='confirmed',http_status=200,result='{}'WHERE laboratory_id=$1 AND operation_id=$2",[LAB_ID,policy]);
   await setup.query('COMMIT');
  }catch(error){await setup.query('ROLLBACK');throw error;}finally{setup.release();}
  const portal=await browser.newPage();
  portal.on('pageerror',error=>errors.push(error.message));
  await portal.goto(`${base}/captura/ordenes?context=${portalContextId}`);
  await portal.getByRole('button',{name:'Iniciar sesión',exact:true}).click();
  await portal.waitForURL(url=>url.port===String(env.ERP_OIDC_PORT));
  await portal.locator('#username').fill('logistica');
  await portal.locator('#password').fill('Sintetico-local-123!');
  await portal.locator('#kc-login').click();
  await portal.waitForURL(url=>url.toString().startsWith(base));
  await portal.goto(`${base}/captura/ordenes?context=${portalContextId}`);
  const portalHelp=portal.locator('aside[data-help-id="captura.ayuda"]');
  await portalHelp.getByText('Ayuda de captura').click();
  await portalHelp.getByText('Versión captura-v1').waitFor();
  assert.equal(await portal.locator('main.captura-orden-page').getAttribute('data-capture-id'),'captura.captura-orden-page.pantalla-01');
  const portalPatient=portal.getByRole('textbox',{name:/Nombre o referencia del paciente/});
  await portalPatient.waitFor();
  await portal.waitForFunction(()=>{const fieldset=document.querySelector('form[data-help-id="captura.guardar"] fieldset');return fieldset&&!fieldset.disabled;});
  assert.equal(await portalPatient.isDisabled(),false,'política sintética habilita captura del personal');
  await portalPatient.focus();
  await portalHelp.locator('#ayuda-tema-activo[data-guide-id="captura.paciente"]').waitFor();
  await portalPatient.fill(privatePatient+'X'.repeat(301-privatePatient.length));
  const portalLimit=portal.locator('[data-capture-instance="captura.paciente"] [data-capture-id="captura.captura-orden-page.error-contador-texto"]');
  assert.match(await portalLimit.innerText(),/300 caracteres.*Acorte el texto/);
  assert.deepEqual(await duplicateIds(portal),[],'portal conserva claves sin duplicados al mostrar error de límite');
  assert.equal(await portal.getByRole('region',{name:'Cotización de la orden'}).count(),0,'personal de clínica sin cotización interna');
  await consultarSinFiltracion(portal,portalHelp,`¿Cómo se llama el paciente ${privatePatient}?`);
  await consultarSinFiltracion(portal,portalHelp,`guardar ${privatePatient}`,{publicGuide:true});
  assert.deepEqual(errors,[]);
 }finally{await browser?.close();await db.end();}
});
