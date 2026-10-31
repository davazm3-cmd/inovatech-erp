import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {chromium} from 'playwright';
import {cargarConfig,ownerDb,LAB_ID} from '../apps/api/src/config.js';

// Paso 9 · Subir archivo (217, David 2026-10-30): el panel de archivos se mueve al trabajo donde se pide y llega con ese
// trabajo elegido; el archivo queda ligado a ese trabajo (order_attachment_works).
const env=process.env;
if(!/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(env.ERP_DB_NAME??'')||!/^302[1-9]$/.test(env.ERP_WEB_PORT??'')||!/^312[1-9]$/.test(env.ERP_API_PORT??'')||!env.ERP_OIDC_PORT)
 throw new Error('Exige arnés aislado con base y web propias.');
const config=cargarConfig(),lab=LAB_ID,run=randomUUID().slice(0,8),admin='a0000000-0000-4000-8000-000000000001',base=`http://127.0.0.1:${env.ERP_WEB_PORT}`;
const f=Object.fromEntries(['customer','dentist','item','laboratory'].map(k=>[k,randomUUID()]));

async function fixture(db){
 const c=await db.connect();
 try{
  await c.query('BEGIN');
  await c.query("INSERT INTO customers(laboratory_id,id,kind,display_name) VALUES($1,$2,'clinic',$3)",[lab,f.customer,`Clínica archivos por trabajo SINTÉTICA ${run}`]);
  await c.query("INSERT INTO customer_profiles(laboratory_id,customer_id,code,status) VALUES($1,$2,$3,'activo')",[lab,f.customer,`APT-${run}`]);
  await c.query('INSERT INTO dentists(laboratory_id,id,display_name) VALUES($1,$2,$3)',[lab,f.dentist,`Dentista archivos por trabajo SINTÉTICO ${run}`]);
  await c.query('INSERT INTO customer_dentists(laboratory_id,customer_id,dentist_id) VALUES($1,$2,$3)',[lab,f.customer,f.dentist]);
  await c.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,capture_duty) VALUES($1,$2,$3,'lab_staff',$4,'reception')",[lab,f.laboratory,admin,f.customer]);
  for(const permission of ['orders.read','orders.create','orders.economy.read'])
   await c.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission) VALUES($1,$2,$3)',[lab,f.laboratory,permission]);
  const policy=randomUUID();
  await c.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash) VALUES($1,$2,$3,'guardarPoliticasCaptura','SINTETICO-ARCHIVOS-TRABAJO')",[lab,admin,policy]);
  await c.query("SELECT capture_save_policy($1,$2,$3,'ambos',false,ARRAY['ordenes']::text[],'todos',NULL,false,0,'Política archivos por trabajo SINTÉTICA')",[admin,policy,f.customer]);
  await c.query("UPDATE operations SET status='confirmed',http_status=200,result='{}' WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3",[lab,admin,policy]);
  await c.query("INSERT INTO catalog_items(laboratory_id,id,category) VALUES($1,$2,'fija')",[lab,f.item]);
  await c.query(`INSERT INTO catalog_item_versions(laboratory_id,item_id,version,display_name,unit,details_schema_version,synthetic,enabled,concept_class,
   search_key,charge_unit,material_mode,restoration_kind,business_days) VALUES($1,$2,1,$3,'conjunto','sin-detalles-v1',true,true,'principal',
   'corona archivos por trabajo sintetica','pieza','incluye_material','definitiva',0)`,[lab,f.item,`Corona archivos por trabajo SINTÉTICA ${run}`]);
  await c.query("INSERT INTO catalog_item_version_roles(laboratory_id,item_id,version,role,admits_normal,admits_ausente,admits_implante) VALUES($1,$2,1,'unidad',true,false,true)",[lab,f.item]);
  const list=(await c.query('SELECT id FROM price_lists WHERE laboratory_id=$1 AND active AND is_default',[lab])).rows[0]?.id;
  assert.ok(list,'lista de precios por omisión');
  await c.query("INSERT INTO price_list_items(laboratory_id,price_list_id,catalog_item_id,price_key,price) VALUES($1,$2,$3,'unico',1100)",[lab,list,f.item]);
  await c.query('COMMIT');
 }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
}

test('paso 9: cada trabajo sube sus archivos y el panel llega con ese trabajo elegido',{timeout:180000},async()=>{
 const db=new pg.Pool(ownerDb(config));let browser;
 try{
  await fixture(db);
  browser=await chromium.launch();
  const page=await browser.newPage(),pageErrors=[];page.on('pageerror',e=>pageErrors.push(e.message));page.setDefaultTimeout(30000);
  await page.goto(`${base}/captura/ordenes`);
  await page.getByRole('button',{name:'Iniciar sesión',exact:true}).click();
  await page.waitForURL(u=>u.port===String(env.ERP_OIDC_PORT));
  await page.fill('#username','admin-lab');await page.fill('#password','Sintetico-local-123!');await page.click('#kc-login');
  await page.waitForURL(u=>u.toString().startsWith(base));
  const session=await (await page.request.get(`${base}/api/v1/session`)).json();
  const headers={'X-CSRF-Token':session.csrf_token,'X-Order-Context':f.laboratory,Origin:base};
  const trabajo=tooth=>({client_work_key:randomUUID(),catalog_item_id:f.item,catalog_item_version:'1',quantity:'1',description:null,
   instructions:`Trabajo ${tooth} SINTÉTICO`,urgent:false,requested_due_date:null,lines:[{line_no:1,line_key:randomUUID(),catalog_item_id:f.item,
   catalog_item_version:'1',restoration_kind:'definitiva',clinical_data:{},teeth:[{tooth,role:'unidad'}],connectors:[]}]});
  const draft={contract_version:'2',context_id:f.laboratory,customer_id:f.customer,header:{patient_reference:`Paciente archivos por trabajo SINTÉTICO ${run}`,
   requesting_dentist_id:f.dentist,dentition:'adulta',received_at:new Date().toISOString(),requested_due_date:null,instructions:null},
   tooth_states:[],sent_items:[],works:[trabajo(11),trabajo(21)]};
  const created=await page.request.post(`${base}/api/v1/captura/ordenes`,{headers:{...headers,'Idempotency-Key':randomUUID()},data:draft});
  const body=await created.json();assert.ok(created.ok(),JSON.stringify(body));
  const works=(await db.query('SELECT id FROM works WHERE laboratory_id=$1 AND order_id=$2 ORDER BY position',[lab,body.order_id])).rows.map(r=>r.id);
  assert.equal(works.length,2);

  await page.goto(`${base}/captura/ordenes/${body.order_id}?context=${f.laboratory}`);
  const pasos=page.locator('[data-capture-id="captura.trabajo-simple.archivos"]');
  const panel=page.getByRole('region',{name:'Archivos y escaneos',exact:true});
  await panel.waitFor();
  assert.equal(await pasos.nth(0).getByRole('region',{name:'Archivos y escaneos',exact:true}).count(),1,'al abrir, el panel está en el trabajo 1');
  const elegido=page.locator('[data-capture-id="captura.captura-archivos-panel.trabajo"]');
  assert.equal(await elegido.inputValue(),'','al abrir, sin trabajo elegido: toda la orden');

  await pasos.nth(1).getByRole('button',{name:'Subir archivos de este trabajo',exact:true}).click();
  await pasos.nth(1).getByRole('region',{name:'Archivos y escaneos',exact:true}).waitFor();
  assert.equal(await page.getByRole('region',{name:'Archivos y escaneos',exact:true}).count(),1,'un solo panel');
  assert.equal(await pasos.nth(0).getByRole('button',{name:'Subir archivos de este trabajo',exact:true}).count(),1,'el trabajo 1 ofrece traerlo de vuelta');
  assert.equal(await elegido.inputValue(),works[1],'llega con el trabajo 2 elegido');

  await panel.getByLabel('Clase de los archivos a agregar').selectOption({index:1});
  await panel.getByLabel('Elegir archivos').setInputFiles({name:`trabajo-2-${run}.pdf`,mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.4\nArchivo por trabajo SINTÉTICO\n%%EOF')});
  await panel.getByRole('button',{name:'Subir archivo',exact:true}).click();
  await panel.getByText(`trabajo-2-${run}.pdf · Listo`).waitFor();
  await panel.getByText(/· Trabajo 2 ·/).waitFor();
  const ligados=(await db.query(`SELECT aw.work_id FROM order_attachment_works aw JOIN attachments a ON (a.laboratory_id,a.id)=(aw.laboratory_id,aw.attachment_id)
   WHERE aw.laboratory_id=$1 AND aw.order_id=$2 AND a.file_name=$3`,[lab,body.order_id,`trabajo-2-${run}.pdf`])).rows;
  assert.deepEqual(ligados.map(r=>r.work_id),[works[1]],'el archivo queda ligado al trabajo 2');

  await pasos.nth(0).getByRole('button',{name:'Subir archivos de este trabajo',exact:true}).click();
  await pasos.nth(0).getByRole('region',{name:'Archivos y escaneos',exact:true}).waitFor();
  assert.equal(await elegido.inputValue(),works[0],'de vuelta en el trabajo 1, con el trabajo 1 elegido');
  assert.deepEqual(pageErrors,[]);
 }finally{await browser?.close();await db.end();}
});
