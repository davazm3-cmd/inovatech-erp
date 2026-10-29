import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {chromium} from 'playwright';
import pg from 'pg';
import {cargarConfig,ownerDb,LAB_ID} from '../apps/api/src/config.js';

const env=process.env;
if(!/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(env.ERP_DB_NAME??'')||!/^302[1-9]$/.test(env.ERP_WEB_PORT??''))throw Error('Exige base y web propias del arnés.');
const base=`http://127.0.0.1:${env.ERP_WEB_PORT}`;

test('CA-089: captura ajuste externo y vincula otro ajuste a guarda previa sin crear repetición',{timeout:120000},async()=>{
 const db=new pg.Pool(ownerDb(cargarConfig())),guard=randomUUID(),adjust=randomUUID(),c=await db.connect();
 try{await c.query('BEGIN');
  for(const [id,category,display,unit,group] of [[guard,'guardas','Guarda previa SINTÉTICA','arcada',null],[adjust,'servicios','Ajuste de guarda SINTÉTICO','cantidad','trabajo_existente']]){
   await c.query('INSERT INTO catalog_items(laboratory_id,id,category)VALUES($1,$2,$3)',[LAB_ID,id,category]);
   await c.query(`INSERT INTO catalog_item_versions(laboratory_id,item_id,version,display_name,unit,details_schema_version,synthetic,enabled,concept_class,search_key,charge_unit,material_mode,restoration_kind,business_days,allowed_arches,double_arch,service_group)
    VALUES($1,$2,1,$3,'conjunto','sin-detalles-v1',true,true,'principal',$4,$5,'no_aplica','no_aplica',0,$6,$7,$8)`,[LAB_ID,id,display,display.toLowerCase(),unit,category==='guardas'?['superior']:[],category==='guardas'?false:null,group]);
  }
  const operation=randomUUID(),revision=(await c.query("SELECT(coalesce(max(revision),0)+1)::text AS revision FROM settings_versions WHERE laboratory_id=$1 AND scope='ordenes.duplicados'",[LAB_ID])).rows[0].revision;
  await c.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash)VALUES($1,'a0000000-0000-4000-8000-000000000001',$2,'guardarConfiguracion','CA089-BROWSER-SINTETICO')",[LAB_ID,operation]);
  await c.query("INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason)VALUES($1,'ordenes.duplicados',$2,$3,'a0000000-0000-4000-8000-000000000001',$4,'Ventana sintética CA089')",[LAB_ID,revision,{valor:24,unidad:'horas'},operation]);
  await c.query("INSERT INTO settings_current(laboratory_id,scope,revision)VALUES($1,'ordenes.duplicados',$2)ON CONFLICT(laboratory_id,scope)DO UPDATE SET revision=excluded.revision",[LAB_ID,revision]);
  await c.query("UPDATE operations SET status='confirmed',http_status=200,result='{}'WHERE laboratory_id=$1 AND operation_id=$2",[LAB_ID,operation]);
  await c.query('COMMIT');
 }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
 const selected=(await db.query("SELECT oc.id,cp.customer_id FROM order_contexts oc JOIN customer_profiles cp ON cp.laboratory_id=oc.laboratory_id WHERE oc.laboratory_id=$1 AND oc.user_id='a0000000-0000-4000-8000-000000000009' AND oc.kind='lab_staff' AND oc.capture_duty='reception' AND cp.code='CLN-001'",[LAB_ID])).rows[0],ctx=selected.id;
 const browser=await chromium.launch();
 try{const page=await browser.newPage();await page.goto(`${base}/captura/ordenes`);await page.getByRole('button',{name:'Iniciar sesión',exact:true}).click();await page.waitForURL(u=>u.port===String(env.ERP_OIDC_PORT));await page.fill('#username','recepcion');await page.fill('#password','Sintetico-local-123!');await page.click('#kc-login');await page.waitForURL(u=>u.toString().startsWith(base));
  const open=async()=>{await page.goto(`${base}/captura/ordenes?context=${ctx}`);const context=page.getByRole('combobox',{name:/Contexto de captura/});await context.waitFor();await context.selectOption(ctx);await page.getByRole('combobox',{name:/Cliente responsable/}).selectOption(selected.customer_id);const dentist=page.getByRole('combobox',{name:/Dentista solicitante/});await page.waitForFunction(()=>[...document.querySelectorAll('select')].some(s=>s.closest('label')?.textContent.startsWith('Dentista solicitante')&&s.options.length>1));await dentist.selectOption(await dentist.locator('option').evaluateAll(xs=>xs.find(x=>x.value)?.value));await page.getByRole('group',{name:'Dentición'}).getByRole('button',{name:'Adulta',exact:true}).click();};
  const save=async()=>{const response=page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname==='/api/v1/captura/ordenes');await page.locator('.captura-barra').getByRole('button',{name:'Guardar borrador privado',exact:true}).click();const r=await response;assert.equal(r.status(),201,await r.text());return r.json();};
  await open();await page.getByRole('textbox',{name:/Nombre o referencia del paciente/}).fill('Guarda previa SINTÉTICA');await page.getByRole('radiogroup',{name:'Tipo',exact:true}).getByRole('radio',{name:'Guarda',exact:true}).check();await page.getByRole('combobox',{name:/Concepto principal/}).selectOption(guard);await page.getByLabel('Arcada de la línea').selectOption('superior');const original=await save();
  await open();await page.getByRole('textbox',{name:/Nombre o referencia del paciente/}).fill('Ajuste externo SINTÉTICO');await page.getByRole('radiogroup',{name:'Tipo',exact:true}).getByRole('radio',{name:'Servicios',exact:true}).check();await page.getByRole('combobox',{name:/Concepto principal/}).selectOption(adjust);await page.getByLabel('Cantidad de esta línea').fill('1');await page.getByLabel('Origen del trabajo').selectOption('external');await page.getByLabel('Descripción del aparato externo').fill('Guarda de otro laboratorio SINTÉTICA');const external=await save();
  await open();await page.getByRole('textbox',{name:/Nombre o referencia del paciente/}).fill('Ajuste interno SINTÉTICO');await page.getByRole('radiogroup',{name:'Tipo',exact:true}).getByRole('radio',{name:'Servicios',exact:true}).check();await page.getByRole('combobox',{name:/Concepto principal/}).selectOption(adjust);await page.getByLabel('Cantidad de esta línea').fill('1');await page.getByLabel('Origen del trabajo').selectOption('internal');await page.getByLabel('ID de la orden original').fill(original.order_id);const found=page.waitForResponse(r=>r.request().method()==='GET'&&new URL(r.url()).pathname===`/api/v1/captura/ordenes/${original.order_id}`);await page.getByRole('button',{name:'Buscar trabajos originales'}).click();assert.equal((await found).status(),200);await page.getByLabel('Trabajo original').selectOption(original.works[0].work_id);const internal=await save();
  const rows=(await db.query('SELECT order_id,target_order_id,target_work_id,target_description FROM work_lines WHERE laboratory_id=$1 AND order_id=ANY($2::uuid[])ORDER BY order_id',[LAB_ID,[external.order_id,internal.order_id]])).rows;
  assert.equal(rows.length,2);assert.equal(rows.find(r=>r.order_id===external.order_id).target_description,'Guarda de otro laboratorio SINTÉTICA');assert.deepEqual([rows.find(r=>r.order_id===internal.order_id).target_order_id,rows.find(r=>r.order_id===internal.order_id).target_work_id],[original.order_id,original.works[0].work_id]);
  assert.equal((await db.query('SELECT count(*)::int n FROM order_repetitions WHERE laboratory_id=$1 AND order_id=ANY($2::uuid[])',[LAB_ID,[external.order_id,internal.order_id]])).rows[0].n,0);
 }finally{await browser.close();await db.end();}
});
