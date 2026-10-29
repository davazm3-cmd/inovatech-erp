import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {chromium} from 'playwright';
import pg from 'pg';
import {cargarConfig,ownerDb,LAB_ID} from '../apps/api/src/config.js';

const env=process.env;
if(!/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(env.ERP_DB_NAME??'')||!/^302[1-9]$/.test(env.ERP_WEB_PORT??'')||!/^312[1-9]$/.test(env.ERP_API_PORT??'')||!env.ERP_OIDC_PORT)throw Error('Exige base, web, API y OIDC propios del arnés ERP.');
const base=`http://127.0.0.1:${env.ERP_WEB_PORT}`;

test('CA-161 navegador: archivo listado inexistente marca campo y revierte; reintento registra folio y dos trabajos',{timeout:180000},async()=>{
 const db=new pg.Pool(ownerDb(cargarConfig())),item=randomUUID(),patient=`CA161 navegador SINTÉTICO ${randomUUID()}`;
 let browser;
 try{
  const c=await db.connect();
  try{await c.query('BEGIN');
   await c.query("INSERT INTO catalog_items(laboratory_id,id,category)VALUES($1,$2,'servicios')",[LAB_ID,item]);
   await c.query(`INSERT INTO catalog_item_versions(laboratory_id,item_id,version,display_name,unit,details_schema_version,synthetic,enabled,concept_class,search_key,charge_unit,material_mode,restoration_kind,business_days,service_group)
    VALUES($1,$2,1,'Servicio CA161 SINTÉTICO','conjunto','sin-detalles-v1',true,true,'principal','servicio ca161 sintetico','cantidad','no_aplica','no_aplica',0,'digital')`,[LAB_ID,item]);
   const op=randomUUID(),revision=(await c.query("SELECT (coalesce(max(revision),0)+1)::text AS revision FROM settings_versions WHERE laboratory_id=$1 AND scope='ordenes.duplicados'",[LAB_ID])).rows[0].revision;
   await c.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash)VALUES($1,'a0000000-0000-4000-8000-000000000001',$2,'guardarConfiguracion','CA161-BROWSER-SINTETICO')",[LAB_ID,op]);
   await c.query("INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason)VALUES($1,'ordenes.duplicados',$2,$3,'a0000000-0000-4000-8000-000000000001',$4,'Ventana CA161 SINTÉTICA')",[LAB_ID,revision,{valor:72,unidad:'horas'},op]);
   await c.query("INSERT INTO settings_current(laboratory_id,scope,revision)VALUES($1,'ordenes.duplicados',$2)ON CONFLICT(laboratory_id,scope)DO UPDATE SET revision=excluded.revision",[LAB_ID,revision]);
   await c.query("UPDATE operations SET status='confirmed',http_status=200,result='{}'WHERE laboratory_id=$1 AND operation_id=$2",[LAB_ID,op]);
   await c.query('COMMIT');
  }catch(error){await c.query('ROLLBACK');throw error;}finally{c.release();}
  const selected=(await db.query("SELECT oc.id,cp.customer_id FROM order_contexts oc JOIN customer_profiles cp ON cp.laboratory_id=oc.laboratory_id WHERE oc.laboratory_id=$1 AND oc.user_id='a0000000-0000-4000-8000-000000000009' AND oc.kind='lab_staff' AND oc.capture_duty='reception' AND cp.code='CLN-001' LIMIT 1",[LAB_ID])).rows[0];
  assert.ok(selected);
  browser=await chromium.launch();const page=await browser.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(`${base}/captura/ordenes?context=${selected.id}`);
  await page.getByRole('button',{name:'Iniciar sesión',exact:true}).click();await page.waitForURL(u=>u.port===String(env.ERP_OIDC_PORT));
  await page.fill('#username','recepcion');await page.fill('#password','Sintetico-local-123!');await page.click('#kc-login');await page.waitForURL(u=>u.toString().startsWith(base));
  const context=page.getByRole('combobox',{name:/Contexto de captura/});await context.waitFor();await context.selectOption(selected.id);
  await page.getByRole('combobox',{name:/Cliente responsable/}).selectOption(selected.customer_id);
  const dentist=page.getByRole('combobox',{name:/Dentista solicitante/});await dentist.locator('option[value]:not([value=""])').first().waitFor({state:'attached'});
  await dentist.selectOption(await dentist.locator('option[value]:not([value=""])').first().getAttribute('value'));
  await page.getByRole('textbox',{name:/Nombre o referencia del paciente/}).fill(patient);
  await page.getByRole('group',{name:'Dentición'}).getByRole('button',{name:'Adulta',exact:true}).click();
  const work=number=>page.getByRole('heading',{name:`Trabajo ${number}`,exact:true}).locator('..');
  const odont=page.getByRole('region',{name:'Odontograma de captura'});
  for(const number of [1,2]){
   if(number===2)await page.getByRole('button',{name:'Agregar trabajo',exact:true}).click();
   await work(number).getByRole('radiogroup',{name:'Tipo',exact:true}).getByRole('radio',{name:'Servicios',exact:true}).check();
   await work(number).getByRole('combobox',{name:'Concepto principal'}).selectOption(item);
   await odont.getByRole('group',{name:'Trabajo activo'}).getByRole('button',{name:new RegExp(`^${`Trabajo ${number}`}( ·|$)`)}).click();
   await odont.getByLabel('Cantidad de esta línea',{exact:false}).fill('1');
  }
  const panel=page.getByRole('region',{name:'Archivos y escaneos de la nueva orden'});
  await panel.getByRole('combobox',{name:'Clase de los archivos a agregar'}).selectOption('interna');
  await panel.getByLabel('Elegir archivos').setInputFiles({name:'CA161-navegador.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.4\nCA161 SINTÉTICO\n%%EOF')});
  await panel.getByRole('button',{name:'Subir archivo'}).click();
  await panel.getByText('CA161-navegador.pdf · preparado').waitFor();
  await panel.getByRole('textbox',{name:'Enlace de escaneo'}).fill(`https://example.org/ca161/${randomUUID()}`);
  await panel.getByRole('button',{name:'Agregar enlace de escaneo'}).click();
  await panel.getByText(/enlace preparado/).waitFor();
  const route='**/api/v1/captura/ordenes/alta-directa';
  await page.route(route,async intercepted=>{
   const payload=intercepted.request().postDataJSON();assert.equal(payload.works.length,2);
   await intercepted.continue({postData:JSON.stringify({...payload,attachment_ids:[...payload.attachment_ids,randomUUID()]})});
  },{times:1});
  const rejectedPending=page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname==='/api/v1/captura/ordenes/alta-directa');
  await page.getByTestId('captura-alta-directa-registrar').click();
  const rejected=await rejectedPending;assert.equal(rejected.status(),422,await rejected.text());
  assert.equal((await rejected.json()).code,'ARCHIVOS_DESACTUALIZADOS');
  await panel.locator('[role="alert"][data-field="attachment_ids"]').waitFor();
  assert.equal((await db.query('SELECT count(*)::int AS n FROM order_header_versions WHERE laboratory_id=$1 AND patient_reference=$2',[LAB_ID,patient])).rows[0].n,0);
  const acceptedPending=page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname==='/api/v1/captura/ordenes/alta-directa');
  await page.getByTestId('captura-alta-directa-registrar').click();
  const accepted=await acceptedPending;assert.equal(accepted.status(),201,await accepted.text());
  const receipt=await accepted.json();assert.ok(receipt.folio);assert.equal(receipt.works.length,2);
  const confirmation=page.getByRole('region',{name:'Confirmación de alta'});await confirmation.getByText(`Folio: ${receipt.folio}`).waitFor();
  assert.equal(await confirmation.getByRole('list',{name:'Trabajos registrados'}).getByRole('listitem').count(),2);
  assert.equal((await db.query('SELECT count(*)::int AS n FROM order_header_versions WHERE laboratory_id=$1 AND patient_reference=$2',[LAB_ID,patient])).rows[0].n,1);
  assert.deepEqual(errors,[]);
 }finally{await browser?.close();await db.end();}
});
