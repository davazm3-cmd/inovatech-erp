// Prueba navegador real: únicamente base y puertos propios del arnés.
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {chromium} from 'playwright';
import pg from 'pg';
import {cargarConfig,ownerDb,LAB_ID} from '../apps/api/src/config.js';
const env=process.env;
if(!/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(env.ERP_DB_NAME??'')||!/^302[1-9]$/.test(env.ERP_WEB_PORT??''))throw new Error('Exige base y web propias del arnés.');
const base=`http://127.0.0.1:${env.ERP_WEB_PORT}`;
test('Estado nativo: acción confirmada y fallo GET requiere recuperación sin duplicar cancelación',{timeout:120000},async()=>{
 const db=new pg.Pool(ownerDb(cargarConfig())),item=randomUUID(),contextFixture=randomUUID();
 const c=await db.connect();
 try{await c.query('BEGIN');
  await c.query("INSERT INTO catalog_items(laboratory_id,id,category)VALUES($1,$2,'servicios')",[LAB_ID,item]);
  await c.query(`INSERT INTO catalog_item_versions(laboratory_id,item_id,version,display_name,unit,details_schema_version,synthetic,enabled,concept_class,search_key,charge_unit,material_mode,restoration_kind,business_days,service_group)
   VALUES($1,$2,1,'Servicio navegador SINTÉTICO','conjunto','sin-detalles-v1',true,true,'principal','servicio navegador sintetico','cantidad','no_aplica','no_aplica',0,'digital')`,[LAB_ID,item]);
  const customer=(await c.query("SELECT customer_id FROM customer_profiles WHERE laboratory_id=$1 AND code='CLN-001'",[LAB_ID])).rows[0].customer_id;
  await c.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,capture_duty)VALUES($1,$2,'a0000000-0000-4000-8000-000000000002','lab_staff',$3,'reception')",[LAB_ID,contextFixture,customer]);
  for(const permission of ['orders.read','orders.create'])await c.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,$3)',[LAB_ID,contextFixture,permission]);
  await c.query(`INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,attributes)VALUES($1,$2,'motivos_cancelacion','cancel-browser-sintetico','Cancelación navegador SINTÉTICA','{"exige_orden_relacionada":false}')`,[LAB_ID,randomUUID()]);
  const operation=randomUUID(),settingsRevision=(await c.query("SELECT (coalesce(max(revision),0)+1)::text revision FROM settings_versions WHERE laboratory_id=$1 AND scope='ordenes.duplicados'",[LAB_ID])).rows[0].revision;
  await c.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash,status,http_status,result)VALUES($1,'a0000000-0000-4000-8000-000000000001',$2,'guardarConfiguracion','SINTETICO-BROWSER','confirmed',200,'{}')",[LAB_ID,operation]);
  await c.query("INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason)VALUES($1,'ordenes.duplicados',$2,$3,'a0000000-0000-4000-8000-000000000001',$4,'Ventana navegador SINTÉTICA')",[LAB_ID,settingsRevision,{valor:24,unidad:'horas'},operation]);
  await c.query("INSERT INTO settings_current(laboratory_id,scope,revision)VALUES($1,'ordenes.duplicados',$2)ON CONFLICT(laboratory_id,scope)DO UPDATE SET revision=excluded.revision",[LAB_ID,settingsRevision]);
  await c.query('COMMIT');
 }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}

 const browser=await chromium.launch();
 try{
  const page=await browser.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(`${base}/captura/ordenes`);await page.getByRole('button',{name:'Iniciar sesión',exact:true}).click();
  await page.waitForURL(u=>u.port===String(env.ERP_OIDC_PORT));
  await page.fill('#username','coordinador');await page.fill('#password','Sintetico-local-123!');await page.click('#kc-login');
  await page.waitForURL(u=>u.toString().startsWith(base));
  const context=page.getByRole('combobox',{name:/Contexto de captura/});await context.waitFor({timeout:5000}).catch(async e=>{console.error(JSON.stringify({path:new URL(page.url()).pathname,errors,body:(await page.locator('body').innerText()).slice(0,3000)}));throw e;});
  await page.waitForFunction(()=>[...document.querySelectorAll('select')].some(s=>s.closest('label')?.textContent.startsWith('Contexto de captura')&&s.options.length>1));
  const contextId=contextFixture;
  assert.ok(contextId,'contexto de Clínica A sembrada');await context.selectOption(contextId);
  const dentist=page.getByRole('combobox',{name:/Dentista solicitante/});
  await page.waitForFunction(()=>[...document.querySelectorAll('select')].some(s=>s.closest('label')?.textContent.startsWith('Dentista solicitante')&&s.options.length>1));
  await dentist.selectOption(await dentist.locator('option').evaluateAll(xs=>xs.find(x=>x.value)?.value));
  await page.getByRole('textbox',{name:/Nombre o referencia del paciente/}).fill('Paciente navegador SINTÉTICO');
  await page.getByRole('combobox',{name:/^Tipo/}).selectOption('servicios');
  await page.getByRole('combobox',{name:/Concepto principal/}).selectOption(item);
  await page.getByRole('group',{name:'Dentición'}).getByRole('button',{name:'Adulta',exact:true}).click();
  await page.getByLabel('Cantidad de esta línea',{exact:false}).fill('3');
  await page.locator('summary',{hasText:'Más opciones'}).first().click();
  await page.getByLabel('Conjuntos de producción',{exact:false}).fill('2');
  await page.getByLabel('Instrucciones generales',{exact:false}).fill('  Instrucciones  íntegras  ');
  const savedPromise=page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname==='/api/v1/captura/ordenes');
  await page.getByRole('button',{name:'Guardar borrador privado',exact:true}).click();
  const saved=await savedPromise;assert.equal(saved.status(),201,await saved.text());const receipt=await saved.json();
  assert.ok(receipt.order_id);await page.waitForURL(u=>u.searchParams.get('orden')===receipt.order_id);
  await page.getByRole('button',{name:'Guardar cambios del borrador',exact:true}).waitFor();
  let row=(await db.query('SELECT o.submitted_at,a.folio,a.review_status FROM orders o JOIN order_admin a ON(a.laboratory_id,a.order_id)=(o.laboratory_id,o.id)WHERE o.laboratory_id=$1 AND o.id=$2',[LAB_ID,receipt.order_id])).rows[0];
  assert.deepEqual(row,{submitted_at:null,folio:null,review_status:'borrador'});
  await page.reload();await page.getByRole('button',{name:'Guardar cambios del borrador',exact:true}).waitFor();
  assert.equal(await page.getByRole('textbox',{name:/Nombre o referencia del paciente/}).inputValue(),'Paciente navegador SINTÉTICO');
  assert.equal(await page.getByLabel('Cantidad de esta línea',{exact:false}).inputValue(),'3');
  assert.equal(await page.getByLabel('Conjuntos de producción',{exact:false}).inputValue(),'2');
  await page.getByLabel('Instrucciones generales',{exact:false}).fill('');
  await page.getByLabel('Motivo del cambio',{exact:false}).fill('Vaciar instrucciones SINTÉTICAS');
  const editPromise=page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname===`/api/v1/captura/ordenes/${receipt.order_id}`);
  await page.getByRole('button',{name:'Guardar cambios del borrador',exact:true}).click();
  const edit=await editPromise;assert.equal(edit.status(),200,await edit.text());const editReceipt=await edit.json();
  assert.equal(editReceipt.order_id,receipt.order_id);assert.equal(editReceipt.works[0].work_id,receipt.works[0].work_id);
  const filesPanel=page.getByRole('region',{name:'Archivos y escaneos'});
  await filesPanel.getByRole('combobox',{name:/Clase de los archivos a agregar/}).selectOption('compartida');
  const pdf=Buffer.from('%PDF-1.4\nDocumento navegador SINTÉTICO\n%%EOF');
  await filesPanel.getByLabel('Elegir archivos').setInputFiles({name:'Documento navegador SINTÉTICO.pdf',mimeType:'application/pdf',buffer:pdf});
  await page.waitForFunction(()=>[...document.querySelectorAll('button')].find(b=>b.textContent==='Enviar esta orden para revisión del laboratorio')?.disabled===true);
  const uploadPromise=page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname==='/api/v1/archivos');
  await filesPanel.getByRole('button',{name:'Subir archivo',exact:true}).click();
  const upload=await uploadPromise;assert.equal(upload.status(),201,await upload.text());const uploadReceipt=await upload.json();
  const content=(await db.query('SELECT x.content,a.context_id,a.uploader_side FROM attachments a JOIN attachment_contents x ON(x.laboratory_id,x.attachment_id)=(a.laboratory_id,a.id)WHERE a.laboratory_id=$1 AND a.id=$2',[LAB_ID,uploadReceipt.attachment_id])).rows[0];
  assert.ok(content.content.equals(pdf));assert.equal(content.context_id,contextId);assert.equal(content.uploader_side,'laboratorio');
  await filesPanel.getByRole('textbox',{name:/Enlace de escaneo/}).fill('https://example.com/escaneo-publico-sintetico');
  const scanPromise=page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname===`/api/v1/captura/ordenes/${receipt.order_id}/escaneos`);
  await filesPanel.getByRole('button',{name:'Agregar enlace de escaneo',exact:true}).click();
  const scan=await scanPromise;assert.equal(scan.status(),201,await scan.text());
  const sentPromise=page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname===`/api/v1/captura/ordenes/${receipt.order_id}/enviar`);
  await page.getByRole('button',{name:'Enviar esta orden para revisión del laboratorio',exact:true}).click();
  const sent=await sentPromise;assert.equal(sent.status(),200,await sent.text());assert.ok((await sent.json()).folio);
  row=(await db.query(`SELECT o.submitted_at,a.review_status,h.instructions,
   (SELECT count(*)::int FROM order_events e WHERE e.laboratory_id=o.laboratory_id AND e.order_id=o.id AND e.kind='recibido')received,
   (SELECT count(*)::int FROM business_events e WHERE e.laboratory_id=o.laboratory_id AND e.order_id=o.id)demand
   FROM orders o JOIN order_admin a ON(a.laboratory_id,a.order_id)=(o.laboratory_id,o.id)
   JOIN order_header_versions h ON(h.laboratory_id,h.order_id,h.header_revision)=(o.laboratory_id,o.id,o.header_revision)
   WHERE o.laboratory_id=$1 AND o.id=$2`,[LAB_ID,receipt.order_id])).rows[0];
  assert.ok(row.submitted_at);assert.equal(row.review_status,'en_revision');assert.equal(row.instructions,'');assert.equal(row.received,1);assert.equal(row.demand,0);
  const statePanel=page.getByRole('region',{name:'Acciones de estado de la orden'});
  await statePanel.getByRole('combobox',{name:'Acción',exact:true}).selectOption('cancelar');
  await statePanel.getByRole('combobox',{name:'Motivo',exact:true}).selectOption('cancel-browser-sintetico');
  await statePanel.getByRole('textbox',{name:'Explicación',exact:true}).fill('Cancelación navegador SINTÉTICA');
  let failNextRead=false,posts=0;
  await page.route(`**/api/v1/captura/ordenes/${receipt.order_id}/estado`,async route=>{if(failNextRead){failNextRead=false;await route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({code:'FALLO_SINTETICO',message:'Fallo controlado de lectura de prueba'})});}else await route.continue();});
  await page.route(`**/api/v1/captura/ordenes/${receipt.order_id}/cancelacion`,async route=>{posts++;const response=await route.fetch();assert.equal(response.status(),200,await response.text());failNextRead=true;await route.fulfill({response});});
  await statePanel.getByRole('button',{name:'Confirmar cancelar orden',exact:true}).click();
  await statePanel.getByText(/^Cancelar la orden .+ Dejará de contar para finanzas y su desglose quedará en la historia\. Un administrador puede descancelarla mientras no esté terminada\./).waitFor();
  assert.ok(!/no se puede deshacer/i.test(await statePanel.innerText()));
  await statePanel.getByRole('button',{name:'Sí, cancelar la orden'}).click();
  const recovery=statePanel.getByRole('button',{name:'Recuperar el estado de la orden',exact:true});await recovery.waitFor();
  assert.equal(posts,1);assert.equal(await statePanel.getByRole('combobox',{name:'Acción',exact:true}).count(),0,'Sin metadatos vigentes no se ofrecen acciones; sólo recuperación');
  const history=async()=>(await db.query("SELECT count(*)::int n FROM order_state_changes WHERE laboratory_id=$1 AND order_id=$2 AND kind='cancelacion'",[LAB_ID,receipt.order_id])).rows[0].n;
  assert.equal(await history(),1);await recovery.click();await recovery.waitFor({state:'hidden'});assert.equal(posts,1);assert.equal(await history(),1);
  assert.ok((await db.query('SELECT cancelled_at FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',[LAB_ID,receipt.order_id])).rows[0].cancelled_at);
  assert.deepEqual(errors,[]);
  await page.screenshot({path:'/Users/dav/Documents/APPS IA/inovatech-captura-evidencia/estado-recuperacion-a47.png',fullPage:true});
 }finally{await browser.close();await db.end();}
});
