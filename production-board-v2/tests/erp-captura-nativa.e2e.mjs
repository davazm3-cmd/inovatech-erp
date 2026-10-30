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
test('Captura nativa: OIDC, borrador privado, recarga, edición de la misma orden y envío único',{timeout:120000},async()=>{
 const db=new pg.Pool(ownerDb(cargarConfig())),item=randomUUID();
 const c=await db.connect();
 try{await c.query('BEGIN');
  await c.query("INSERT INTO catalog_items(laboratory_id,id,category)VALUES($1,$2,'servicios')",[LAB_ID,item]);
  await c.query(`INSERT INTO catalog_item_versions(laboratory_id,item_id,version,display_name,unit,details_schema_version,synthetic,enabled,concept_class,search_key,charge_unit,material_mode,restoration_kind,business_days,service_group)
   VALUES($1,$2,1,'Servicio navegador SINTÉTICO','conjunto','sin-detalles-v1',true,true,'principal','servicio navegador sintetico','cantidad','no_aplica','no_aplica',0,'digital')`,[LAB_ID,item]);
  const operation=randomUUID(),revision=(await c.query("SELECT (coalesce(max(revision),0)+1)::text AS revision FROM settings_versions WHERE laboratory_id=$1 AND scope='ordenes.duplicados'",[LAB_ID])).rows[0].revision;
  await c.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash)VALUES($1,'a0000000-0000-4000-8000-000000000001',$2,'guardarConfiguracion','VENTANA-SINTETICA-NAVEGADOR')",[LAB_ID,operation]);
  await c.query("INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason)VALUES($1,'ordenes.duplicados',$2,$3,'a0000000-0000-4000-8000-000000000001',$4,'Ventana SINTÉTICA de navegador')",[LAB_ID,revision,{valor:24,unidad:'horas'},operation]);
  await c.query("INSERT INTO settings_current(laboratory_id,scope,revision)VALUES($1,'ordenes.duplicados',$2)ON CONFLICT(laboratory_id,scope)DO UPDATE SET revision=excluded.revision",[LAB_ID,revision]);
  await c.query("UPDATE operations SET status='confirmed',http_status=200,result='{}' WHERE laboratory_id=$1 AND operation_id=$2",[LAB_ID,operation]);
  await c.query('COMMIT');
 }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
 const captureCtx=(await db.query("SELECT oc.id,cp.customer_id FROM order_contexts oc JOIN customer_profiles cp ON cp.laboratory_id=oc.laboratory_id WHERE oc.laboratory_id=$1 AND oc.user_id='a0000000-0000-4000-8000-000000000009' AND oc.kind='lab_staff' AND oc.capture_duty='reception' AND cp.code='CLN-001'",[LAB_ID])).rows[0];assert.ok(captureCtx);
 const browser=await chromium.launch();
 try{
  const page=await browser.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(`${base}/captura/ordenes`);await page.getByRole('button',{name:'Iniciar sesión',exact:true}).click();
  await page.waitForURL(u=>u.port===String(env.ERP_OIDC_PORT));
  await page.fill('#username','recepcion');await page.fill('#password','Sintetico-local-123!');await page.click('#kc-login');
  await page.waitForURL(u=>u.toString().startsWith(base));
  const context=page.getByRole('combobox',{name:/Contexto de captura/});await context.waitFor({timeout:5000}).catch(async e=>{console.error(JSON.stringify({path:new URL(page.url()).pathname,errors,body:(await page.locator('body').innerText()).slice(0,3000)}));throw e;});
  await page.waitForFunction(()=>[...document.querySelectorAll('select')].some(s=>s.closest('label')?.textContent.startsWith('Contexto de captura')&&s.options.length>1));
  const contextId=captureCtx.id;
  assert.ok(contextId,'contexto de Clínica A sembrada');await context.selectOption(contextId);
  await page.getByRole('combobox',{name:/Cliente responsable/}).selectOption(captureCtx.customer_id);
  const dentist=page.getByRole('combobox',{name:/Dentista solicitante/});
  await page.waitForFunction(()=>[...document.querySelectorAll('select')].some(s=>s.closest('label')?.textContent.startsWith('Dentista solicitante')&&s.options.length>1));
  await dentist.selectOption(await dentist.locator('option').evaluateAll(xs=>xs.find(x=>x.value)?.value));
  await page.getByRole('textbox',{name:/Nombre o referencia del paciente/}).fill('Paciente navegador SINTÉTICO');
  await page.getByRole('radiogroup',{name:'Tipo',exact:true}).getByRole('radio',{name:'Servicios',exact:true}).check();
  await page.getByRole('combobox',{name:/Concepto principal/}).selectOption(item);
  await page.getByRole('group',{name:'Dentición'}).getByRole('button',{name:'Adulta',exact:true}).click();
  await page.getByLabel('Cantidad de esta línea',{exact:false}).fill('3');
  await page.getByLabel('Instrucciones generales',{exact:false}).fill('  Instrucciones  íntegras  ');
  const savedPromise=page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname==='/api/v1/captura/ordenes');
  await page.locator('.captura-barra').getByRole('button',{name:'Guardar borrador privado',exact:true}).click();
  const saved=await savedPromise;assert.equal(saved.status(),201,await saved.text());const receipt=await saved.json();
  assert.ok(receipt.order_id);await page.waitForURL(u=>u.searchParams.get('orden')===receipt.order_id);
  await page.locator('.captura-barra').getByRole('button',{name:'Guardar cambios del borrador',exact:true}).waitFor();
  let row=(await db.query('SELECT o.submitted_at,a.folio,a.review_status FROM orders o JOIN order_admin a ON(a.laboratory_id,a.order_id)=(o.laboratory_id,o.id)WHERE o.laboratory_id=$1 AND o.id=$2',[LAB_ID,receipt.order_id])).rows[0];
  assert.deepEqual(row,{submitted_at:null,folio:null,review_status:'borrador'});
  await page.reload();await page.locator('.captura-barra').getByRole('button',{name:'Guardar cambios del borrador',exact:true}).waitFor();
  assert.equal(await page.getByRole('textbox',{name:/Nombre o referencia del paciente/}).inputValue(),'Paciente navegador SINTÉTICO');
  assert.equal(await page.getByLabel('Cantidad de esta línea',{exact:false}).inputValue(),'3');
  await page.getByLabel('Instrucciones generales',{exact:false}).fill('');
  await page.getByLabel('Motivo del cambio',{exact:false}).fill('Vaciar instrucciones SINTÉTICAS');
  // El borrador guardado se registra desde el encabezado y el resumen; con cambios sin guardar, se avisa.
  const registrarBarra=page.locator('.captura-barra').getByRole('button',{name:'Registrar orden',exact:true});
  assert.equal(await page.locator('.captura-encabezado').getByRole('button',{name:'Registrar orden',exact:true}).count(),1);
  assert.equal(await registrarBarra.isDisabled(),true);
  await page.locator('.captura-barra').getByText('Guarde los cambios del borrador para registrarla.',{exact:true}).waitFor();
  assert.equal(await page.getByRole('button',{name:'Enviar esta orden para revisión del laboratorio',exact:true}).count(),0);
  const editPromise=page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname===`/api/v1/captura/ordenes/${receipt.order_id}`);
  await page.locator('.captura-barra').getByRole('button',{name:'Guardar cambios del borrador',exact:true}).click();
  const edit=await editPromise;assert.equal(edit.status(),200,await edit.text());const editReceipt=await edit.json();
  assert.equal(editReceipt.order_id,receipt.order_id);assert.equal(editReceipt.works[0].work_id,receipt.works[0].work_id);
  const filesPanel=page.getByRole('region',{name:'Archivos y escaneos'});
  await filesPanel.getByRole('combobox',{name:/Clase de los archivos a agregar/}).selectOption('compartida');
  const pdf=Buffer.from('%PDF-1.4\nDocumento navegador SINTÉTICO\n%%EOF');
  await filesPanel.getByLabel('Elegir archivos').setInputFiles({name:'Documento navegador SINTÉTICO.pdf',mimeType:'application/pdf',buffer:pdf});
  await page.waitForFunction(()=>[...document.querySelectorAll('.captura-barra button')].find(b=>b.textContent==='Registrar orden')?.disabled===true);
  const uploadPromise=page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname==='/api/v1/archivos');
  await filesPanel.getByRole('button',{name:'Subir archivo',exact:true}).click();
  const upload=await uploadPromise;assert.equal(upload.status(),201,await upload.text());const uploadReceipt=await upload.json();
  const content=(await db.query('SELECT x.content,a.context_id,a.uploader_side FROM attachments a JOIN attachment_contents x ON(x.laboratory_id,x.attachment_id)=(a.laboratory_id,a.id)WHERE a.laboratory_id=$1 AND a.id=$2',[LAB_ID,uploadReceipt.attachment_id])).rows[0];
  assert.ok(content.content.equals(pdf));assert.equal(content.context_id,contextId);assert.equal(content.uploader_side,'laboratorio');
  await filesPanel.getByRole('textbox',{name:/Enlace de escaneo/}).fill('https://example.com/escaneo-publico-sintetico');
  const scanPromise=page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname===`/api/v1/captura/ordenes/${receipt.order_id}/escaneos`);
  await filesPanel.getByRole('button',{name:'Agregar enlace de escaneo',exact:true}).click();
  const scan=await scanPromise;assert.equal(scan.status(),201,await scan.text());
  const firstUrl='https://example.com/escaneo-publico-sintetico';
  await filesPanel.getByRole('link',{name:firstUrl,exact:true}).waitFor();
  await filesPanel.getByText(/El nuevo lo reemplazará y el anterior quedará en el historial/).waitFor();
  const secondUrl='https://example.com/escaneo-publico-sintetico-2';
  await filesPanel.getByRole('textbox',{name:/Enlace de escaneo/}).fill(secondUrl);
  const secondPromise=page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname===`/api/v1/captura/ordenes/${receipt.order_id}/escaneos`);
  await filesPanel.getByRole('button',{name:'Agregar enlace de escaneo',exact:true}).click();
  const second=await secondPromise;assert.equal(second.status(),201,await second.text());
  const firstRow=filesPanel.getByRole('link',{name:firstUrl,exact:true}).locator('..');
  await filesPanel.getByRole('link',{name:secondUrl,exact:true}).waitFor();
  assert.match(await firstRow.innerText(),/Histórico/);assert.match(await firstRow.innerText(),/Paola Ríos/);assert.equal(await firstRow.locator('time[datetime]').count(),1);
  const thirdUrl='https://example.com/escaneo-publico-sintetico-3';
  await filesPanel.getByRole('checkbox',{name:'Agregar como enlace adicional'}).check();
  await filesPanel.getByRole('textbox',{name:/Enlace de escaneo/}).fill(thirdUrl);
  const thirdPromise=page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname===`/api/v1/captura/ordenes/${receipt.order_id}/escaneos`);
  await filesPanel.getByRole('button',{name:'Agregar enlace de escaneo',exact:true}).click();
  const third=await thirdPromise;assert.equal(third.status(),201,await third.text());
  for(const url of [secondUrl,thirdUrl]){const row=filesPanel.getByRole('link',{name:url,exact:true}).locator('..');await row.waitFor();assert.match(await row.innerText(),/Vigente/);assert.match(await row.innerText(),/Paola Ríos/);assert.equal(await row.locator('time[datetime]').count(),1);}
  const sentPromise=page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname===`/api/v1/captura/ordenes/${receipt.order_id}/enviar`);
  await page.locator('.captura-barra').getByRole('button',{name:'Registrar orden',exact:true}).click();
  const sent=await sentPromise;assert.equal(sent.status(),200,await sent.text());assert.ok((await sent.json()).folio);
  row=(await db.query(`SELECT o.submitted_at,a.review_status,h.instructions,
   (SELECT count(*)::int FROM order_events e WHERE e.laboratory_id=o.laboratory_id AND e.order_id=o.id AND e.kind='recibido')received,
   (SELECT count(*)::int FROM business_events e WHERE e.laboratory_id=o.laboratory_id AND e.order_id=o.id)demand
   FROM orders o JOIN order_admin a ON(a.laboratory_id,a.order_id)=(o.laboratory_id,o.id)
   JOIN order_header_versions h ON(h.laboratory_id,h.order_id,h.header_revision)=(o.laboratory_id,o.id,o.header_revision)
   WHERE o.laboratory_id=$1 AND o.id=$2`,[LAB_ID,receipt.order_id])).rows[0];
  assert.ok(row.submitted_at);assert.equal(row.review_status,'en_revision');assert.equal(row.instructions,'');assert.equal(row.received,1);assert.equal(row.demand,0);
  const chat=page.getByRole('region',{name:'Chat de la orden'});
  await chat.getByText('Abrir chat de la orden',{exact:true}).click();
  await chat.getByRole('textbox',{name:/Mensaje/}).fill('Mensaje navegador SINTÉTICO <texto íntegro>');
  const chatPromise=page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname===`/api/v1/captura/ordenes/${receipt.order_id}/mensajes`);
  await chat.getByRole('button',{name:'Enviar mensaje',exact:true}).click();const chatResponse=await chatPromise;assert.equal(chatResponse.status(),201,await chatResponse.text());
  await chat.getByText('Mensaje navegador SINTÉTICO <texto íntegro>',{exact:true}).waitFor();
  await chat.getByText('Abrir chat de la orden',{exact:true}).click();
  const readPromise=page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname===`/api/v1/captura/ordenes/${receipt.order_id}/mensajes/lectura`);
  await chat.getByText('Abrir chat de la orden',{exact:true}).click();
  const readResponse=await readPromise;assert.equal(readResponse.status(),200,await readResponse.text());
  const messages=(await db.query('SELECT body,author_id FROM order_messages WHERE laboratory_id=$1 AND order_id=$2',[LAB_ID,receipt.order_id])).rows;
  assert.equal(messages.length,1);assert.equal(messages[0].body,'Mensaje navegador SINTÉTICO <texto íntegro>');
  const read=(await db.query('SELECT last_read_seq FROM order_message_reads WHERE laboratory_id=$1 AND order_id=$2 AND user_id=$3',[LAB_ID,receipt.order_id,messages[0].author_id])).rows[0];
  assert.equal(Number(read.last_read_seq),1);
  assert.deepEqual(errors,[]);
  await page.screenshot({path:'/Users/dav/Documents/APPS IA/inovatech-captura-evidencia/editor-nativo.png',fullPage:true});
 }finally{await browser.close();await db.end();}
});
