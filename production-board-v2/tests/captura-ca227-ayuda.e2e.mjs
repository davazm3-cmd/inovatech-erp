import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {elegirPrimerDentista} from './_selector-dentista.mjs';
import {cargarConfig,ownerDb,LAB_ID} from '../apps/api/src/config.js';
import {MENSAJE_PRIVACIDAD_AYUDA} from '../shared/captura-ayuda.mjs';

const env=process.env;
if(!/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(env.ERP_DB_NAME??'')||!/^302[1-9]$/.test(env.ERP_WEB_PORT??'')||!/^312[1-9]$/.test(env.ERP_API_PORT??'')||!env.ERP_OIDC_PORT)throw Error('Exige base, web, API y OIDC propios del arnés ERP.');
const base=`http://127.0.0.1:${env.ERP_WEB_PORT}`;
const privatePatient='PACIENTE-CA228-SINTETICO-PRIVADO';

async function redQuieta(page,silencioMs=1000,maximoMs=15000){let ultimo=Date.now();const alVer=()=>{ultimo=Date.now();};page.on('request',alVer);try{const limite=Date.now()+maximoMs;while(Date.now()-ultimo<silencioMs){if(Date.now()>=limite)throw Error(`la red no quedó quieta en ${maximoMs} ms`);await page.waitForTimeout(100);}}finally{page.off('request',alVer);}}
async function consultarSinFiltracion(page,help,prompt,{publicGuide=false}={}){
 // waitForLoadState('networkidle') se resuelve al instante si la página ya lo alcanzó una vez; tras guardar, los paneles de la orden
 // piden sus lecturas después. Se espera a que no haya peticiones nuevas durante un rato antes de medir la consulta.
 await redQuieta(page);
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

// Con la ayuda abierta, enfocar el radio cambia el tema activo y el panel crece: se espera a que el radio deje de moverse
// (misma caja en dos lecturas seguidas) antes de marcarlo, en lugar de una espera fija.
// El tema activo de la ayuda sigue al foco. Si la pantalla aún se está montando, el campo puede rehacerse y perder el foco antes
// de que la ayuda lo registre: se vuelve a enfocar hasta que el tema sea el esperado (máximo 5 intentos de 3 s).
async function enfocarConTema(campo,help,guia){for(let i=0;;i++){await campo.blur().catch(()=>{});await campo.focus();try{await help.locator(`#ayuda-tema-activo[data-guide-id="${guia}"]`).waitFor({timeout:3000});return;}catch(e){if(i>=4)throw e;}}}
async function elegirFija(grupo){const radio=grupo.getByRole('radio',{name:'Fija',exact:true});await radio.focus();const page=radio.page();let antes=null;const limite=Date.now()+5000;for(;;){const caja=JSON.stringify(await radio.boundingBox());if(caja===antes)break;if(Date.now()>=limite)throw Error('el radio «Fija» no dejó de moverse');antes=caja;await page.waitForTimeout(80);}await radio.check();}
test('CA-227/228 navegador: ayuda contextual y asistente sin datos privados',{timeout:120000},async()=>{
 let browser;
 const db=new pg.Pool(ownerDb(cargarConfig()));
 try{
  const contextId=randomUUID();
  let item;
  const catalogSetup=await db.connect();
  try{
   await catalogSetup.query('BEGIN');
   item=(await catalogSetup.query("SELECT i.id FROM catalog_items i JOIN catalog_item_versions v ON(v.laboratory_id,v.item_id,v.version)=(i.laboratory_id,i.id,i.current_version) WHERE i.laboratory_id=$1 AND v.display_name='Corona (ejemplo)'",[LAB_ID])).rows[0].id;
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
  const active=help.locator('#ayuda-tema-activo');
  await enfocarConTema(page.getByRole('textbox',{name:/Nombre o referencia del paciente/}),help,'captura.paciente');
  assert.equal(await active.getAttribute('data-guide-id'),'captura.paciente');
  assert.match(await active.innerText(),/300 caracteres/);
  assert.equal(await help.locator('[id="ayuda-captura.paciente"]').getAttribute('data-guide-id'),'captura.paciente');
  // Con la ayuda abierta, enfocar el radio cambia el tema activo y la ayuda crece una línea (el texto de «Tipo del trabajo» es más largo
  // desde 2026-12-06): el contenido baja entre el mousedown y el mouseup y el clic no marca. Se enfoca primero, se espera a que la ayuda
  // se asiente y luego se marca.
  await elegirFija(page.getByRole('radiogroup',{name:'Tipo del trabajo 1'}));
  await enfocarConTema(page.getByRole('combobox',{name:'Material del trabajo 1'}),help,'captura.trabajos');
  assert.equal(await active.getAttribute('data-guide-id'),'captura.trabajos');
  await page.getByRole('button',{name:'Agregar trabajo'}).first().click();
  await page.getByRole('heading',{name:'Trabajo 2',exact:true}).waitFor();
  assert.deepEqual(await duplicateIds(page),[],'dos trabajos tienen claves de instancia distintas');
  await page.locator('.captura-barra').getByRole('button',{name:'Guardar borrador privado',exact:true}).click();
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
  await elegirPrimerDentista(page);
  const works=page.locator('article[aria-label^="Trabajo "]');
  for(const [index,work] of (await works.all()).entries()){
   await elegirFija(work.getByRole('radiogroup',{name:`Tipo del trabajo ${index+1}`}));
   await work.getByRole('combobox',{name:`Material del trabajo ${index+1}`}).selectOption(item);
   await work.getByRole('button',{name:index===0?'11':'21',exact:true}).click();
  }
  const saveResponse=page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname==='/api/v1/captura/ordenes');
  await page.locator('.captura-barra').getByRole('button',{name:'Guardar borrador privado',exact:true}).click();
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
  await enfocarConTema(portalPatient,portalHelp,'captura.paciente');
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
