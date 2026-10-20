import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {chromium} from 'playwright';
import sharp from 'sharp';
import pg from 'pg';
import {cargarConfig,ownerDb,LAB_ID} from '../apps/api/src/config.js';

const env=process.env;
if(!/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(env.ERP_DB_NAME??'')||!/^302[1-9]$/.test(env.ERP_WEB_PORT??''))throw new Error('Exige base y web propias del arnés.');
const base=`http://127.0.0.1:${env.ERP_WEB_PORT}`;

test('CA-146: Orientation=6 queda derecha en miniatura, visor, impresión y descarga', {timeout:180000}, async()=>{
 const db=new pg.Pool(ownerDb(cargarConfig())),browser=await chromium.launch();
 try{
  const item=randomUUID(),contextId=randomUUID(),c=await db.connect();
  try{
   await c.query('BEGIN');
   await c.query("INSERT INTO catalog_items(laboratory_id,id,category)VALUES($1,$2,'servicios')",[LAB_ID,item]);
   await c.query(`INSERT INTO catalog_item_versions(laboratory_id,item_id,version,display_name,unit,details_schema_version,synthetic,enabled,concept_class,search_key,charge_unit,material_mode,restoration_kind,business_days,service_group)
    VALUES($1,$2,1,'Foto SINTÉTICA','conjunto','sin-detalles-v1',true,true,'principal','foto sintetica','cantidad','no_aplica','no_aplica',0,'digital')`,[LAB_ID,item]);
   const customer=(await c.query("SELECT customer_id FROM customer_profiles WHERE laboratory_id=$1 AND code='CLN-001'",[LAB_ID])).rows[0].customer_id;
   // CA-027 (S34): el personal del laboratorio captura con la función de recepción.
   await c.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,capture_duty)VALUES($1,$2,'a0000000-0000-4000-8000-000000000002','lab_staff',$3,'reception')",[LAB_ID,contextId,customer]);
   for(const permission of ['orders.read','orders.create'])await c.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,$3)',[LAB_ID,contextId,permission]);
   await c.query('COMMIT');
  }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
  const context=await browser.newContext({acceptDownloads:true});
  await context.addInitScript(()=>{window.print=()=>{window.__printed=true;};});
  const page=await context.newPage();
  await page.goto(`${base}/captura/ordenes`);
  await page.getByRole('button',{name:'Iniciar sesión',exact:true}).click();
  await page.waitForURL(u=>u.port===String(env.ERP_OIDC_PORT));
  await page.fill('#username','coordinador');await page.fill('#password','Sintetico-local-123!');await page.click('#kc-login');
  await page.waitForURL(u=>u.toString().startsWith(base));
  const captureContext=page.getByRole('combobox',{name:/Contexto de captura/});await captureContext.waitFor();
  await page.waitForFunction(()=>[...document.querySelectorAll('select')].some(s=>s.closest('label')?.textContent.startsWith('Contexto de captura')&&s.options.length>1));
  await captureContext.selectOption(contextId);
  const dentist=page.getByRole('combobox',{name:/Dentista solicitante/});await page.waitForFunction(()=>[...document.querySelectorAll('select')].some(s=>s.closest('label')?.textContent.startsWith('Dentista solicitante')&&s.options.length>1));
  await dentist.selectOption(await dentist.locator('option').evaluateAll(xs=>xs.find(x=>x.value)?.value));
  await page.getByRole('textbox',{name:/Nombre o referencia del paciente/}).fill('Foto paciente SINTÉTICO '+randomUUID());
  await page.getByRole('combobox',{name:/^Tipo/}).selectOption('servicios');
  await page.getByRole('combobox',{name:/Concepto principal/}).selectOption(item);
  await page.getByRole('group',{name:'Dentición'}).getByRole('button',{name:'Adulta',exact:true}).click();
  await page.getByLabel('Cantidad de esta línea',{exact:false}).fill('1');
  await page.locator('summary',{hasText:'Más opciones'}).first().click();
  await page.getByLabel('Conjuntos de producción',{exact:false}).fill('1');
  const saveResponse=page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname==='/api/v1/captura/ordenes');
  await page.getByRole('button',{name:'Guardar borrador privado',exact:true}).click();
  const saved=await saveResponse;assert.equal(saved.status(),201,await saved.text());const orderId=(await saved.json()).order_id;
  const pixels=Buffer.alloc(64*32*3);for(let y=0;y<32;y++)for(let x=0;x<64;x++){const i=(y*64+x)*3;pixels[i]=x<32?255:0;pixels[i+2]=x<32?0:255;}
  const original=await sharp(pixels,{raw:{width:64,height:32,channels:3}}).jpeg({quality:100,chromaSubsampling:'4:4:4'}).withMetadata({orientation:6}).toBuffer();
  const panel=page.getByRole('region',{name:'Archivos y escaneos'}),name='Foto orientación SINTÉTICA.jpg',photoReads=[];
  page.on('request',request=>{if(request.method()==='GET'&&new URL(request.url()).pathname.startsWith('/api/v1/archivos/')&&new URL(request.url()).pathname.endsWith('/contenido'))photoReads.push(request);});
  await panel.getByRole('combobox',{name:/Clase de los archivos a agregar/}).selectOption('compartida');
  await panel.getByLabel('Elegir archivos').setInputFiles({name,mimeType:'image/jpeg',buffer:original});
  const uploadResponse=page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname==='/api/v1/archivos');
  await panel.getByRole('button',{name:'Subir archivo',exact:true}).click();
  const upload=await uploadResponse;assert.equal(upload.status(),201,await upload.text());const fileId=(await upload.json()).attachment_id;
  const stored=(await db.query('SELECT content FROM attachment_contents WHERE laboratory_id=$1 AND attachment_id=$2',[LAB_ID,fileId])).rows[0].content;
  const meta=await sharp(stored).metadata();assert.deepEqual([meta.width,meta.height,meta.orientation,meta.exif],[32,64,undefined,undefined]);
  const miniature=panel.getByRole('img',{name:`Miniatura de ${name}`});await miniature.waitFor();
  assert.deepEqual(await miniature.evaluate(i=>[i.naturalWidth,i.naturalHeight]),[32,64]);
  assert.ok((await miniature.getAttribute('src')).startsWith('blob:'),'la miniatura usa un URL temporal en memoria');
  assert.ok(photoReads.some(request=>request.headers()['x-order-context']===contextId),'la lectura revalida el contexto actual');
  await panel.getByRole('button',{name:`Ver foto ${name}`}).click();
  const viewer=panel.getByRole('dialog',{name:`Visor de ${name}`});await viewer.waitFor();
  assert.deepEqual(await viewer.getByRole('img',{name}).evaluate(i=>[i.naturalWidth,i.naturalHeight]),[32,64]);
  const popupPromise=context.waitForEvent('page');await viewer.getByRole('button',{name:'Imprimir foto'}).click();
  const printPage=await popupPromise;await printPage.getByRole('img',{name}).waitFor();
  assert.deepEqual(await printPage.getByRole('img',{name}).evaluate(i=>[i.naturalWidth,i.naturalHeight]),[32,64]);
  await printPage.waitForFunction(()=>window.__printed===true);await printPage.close();
  await viewer.getByRole('button',{name:'Cerrar visor'}).click();
  const downloadPromise=page.waitForEvent('download');await panel.getByRole('button',{name:`Descargar ${name}`}).click();
  const downloaded=await downloadPromise;assert.equal(downloaded.suggestedFilename(),name);
  assert.deepEqual(await readFile(await downloaded.path()),stored);
  const clean=await sharp(await readFile(await downloaded.path())).metadata();assert.equal(clean.orientation,undefined);assert.equal(clean.exif,undefined);
  await context.close();
 }finally{await browser.close();await db.end();}
});
