import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {chromium} from 'playwright';
import pg from 'pg';
import {cargarConfig,ownerDb,LAB_ID} from '../apps/api/src/config.js';

const env=process.env;
if(!/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(env.ERP_DB_NAME??'')||!/^302[1-9]$/.test(env.ERP_WEB_PORT??'')||!/^312[1-9]$/.test(env.ERP_API_PORT??'')||!env.ERP_OIDC_PORT)throw Error('Exige base, web, API y OIDC propios del arnés ERP.');
const base=`http://127.0.0.1:${env.ERP_WEB_PORT}`,admin='a0000000-0000-4000-8000-000000000001';

async function configure(db,value){
 const operation=randomUUID(),revision=(await db.query("SELECT (coalesce(max(revision),0)+1)::text AS revision FROM settings_versions WHERE laboratory_id=$1 AND scope='captura.cantidades'",[LAB_ID])).rows[0].revision;
 await db.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash,status,http_status,result)VALUES($1,$2,$3,'guardarConfiguracion','CA248-BROWSER-SINTETICO','confirmed',200,'{}')",[LAB_ID,admin,operation]);
 await db.query("INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason)VALUES($1,'captura.cantidades',$2,$3,$4,$5,'Tope CA248 SINTÉTICO')",[LAB_ID,revision,{tope_por_linea:value},admin,operation]);
 await db.query("INSERT INTO settings_current(laboratory_id,scope,revision)VALUES($1,'captura.cantidades',$2)ON CONFLICT(laboratory_id,scope)DO UPDATE SET revision=excluded.revision",[LAB_ID,revision]);
}

async function setup(db){
 const context=randomUUID(),item=randomUUID(),subgroup='ca248-'+randomUUID().slice(0,8);
 const customer=(await db.query("SELECT cp.customer_id,cd.dentist_id FROM customer_profiles cp JOIN customer_dentists cd ON(cd.laboratory_id,cd.customer_id)=(cp.laboratory_id,cp.customer_id) WHERE cp.laboratory_id=$1 AND cp.code='CLN-001' AND cd.active LIMIT 1",[LAB_ID])).rows[0];assert.ok(customer);
 const c=await db.connect();try{await c.query('BEGIN');
 await c.query("INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,attributes)VALUES($1,$2,'ortodoncia_subgrupos',$3,'CA248 SINTÉTICO','{}'::jsonb)",[LAB_ID,randomUUID(),subgroup]);
 await c.query("INSERT INTO catalog_items(laboratory_id,id,category)VALUES($1,$2,'ortodoncia')",[LAB_ID,item]);
 await c.query("INSERT INTO catalog_item_versions(laboratory_id,item_id,version,display_name,unit,details_schema_version,synthetic,enabled,concept_class,search_key,charge_unit,material_mode,restoration_kind,business_days,orthodontic_subgroup_code)VALUES($1,$2,1,'Aparato CA248 SINTÉTICO','aparato','sin-detalles-v1',true,true,'principal','aparato ca248 sintetico','aparato','no_aplica','no_aplica',0,$3)",[LAB_ID,item,subgroup]);
 await c.query('COMMIT');}catch(error){await c.query('ROLLBACK');throw error;}finally{c.release();}
 await db.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,capture_duty)VALUES($1,$2,$3,'lab_staff',$4,'reception')",[LAB_ID,context,admin,customer.customer_id]);
 for(const permission of ['orders.read','orders.create'])await db.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,$3)',[LAB_ID,context,permission]);
 await configure(db,50);
 return{context,item,...customer};
}

async function fill(page,f,quantity){
 await page.goto(`${base}/captura/ordenes?context=${f.context}`);
 const select=page.getByRole('combobox',{name:/Contexto de captura/});await select.locator(`option[value="${f.context}"]`).waitFor({state:'attached'});if(await select.inputValue()!==f.context)await select.selectOption(f.context);
 const dentist=page.getByRole('combobox',{name:/Dentista solicitante/});await dentist.locator(`option[value="${f.dentist_id}"]`).waitFor({state:'attached'});await dentist.selectOption(f.dentist_id);
 await page.getByRole('textbox',{name:/Nombre o referencia del paciente/}).fill(`CA248 paciente SINTÉTICO ${randomUUID()}`);
 await page.getByRole('combobox',{name:/Dentición/}).first().selectOption('adulta');
 const work=page.getByRole('heading',{name:'Trabajo 1',exact:true}).locator('..');await work.getByRole('combobox',{name:'Tipo',exact:true}).selectOption('ortodoncia');
 await work.getByRole('combobox',{name:'Concepto principal'}).selectOption(f.item);
 await page.getByRole('region',{name:'Odontograma de captura'}).getByLabel('Cantidad de esta línea',{exact:false}).fill(quantity);
}

test('CA-248 navegador: 51 se rechaza, 50 se guarda y sin tope se guarda 120',{timeout:180000},async()=>{
 const db=new pg.Pool(ownerDb(cargarConfig()));let browser;
 try{
  const f=await setup(db);browser=await chromium.launch();const page=await browser.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(`${base}/captura/ordenes`);await page.getByRole('button',{name:'Iniciar sesión',exact:true}).click();await page.waitForURL(u=>u.port===String(env.ERP_OIDC_PORT));
  await page.fill('#username','admin-lab');await page.fill('#password','Sintetico-local-123!');await page.click('#kc-login');await page.waitForURL(u=>u.toString().startsWith(base));
  const before=(await db.query('SELECT count(*)::int AS n FROM orders WHERE laboratory_id=$1',[LAB_ID])).rows[0].n;
  await fill(page,f,'51');await page.getByRole('button',{name:'Guardar borrador privado'}).click();
  await page.getByRole('region',{name:'Odontograma de captura'}).getByRole('alert').getByText('La cantidad máxima es 50.',{exact:true}).waitFor();
  assert.equal((await db.query('SELECT count(*)::int AS n FROM orders WHERE laboratory_id=$1',[LAB_ID])).rows[0].n,before);
  await page.getByRole('region',{name:'Odontograma de captura'}).getByLabel('Cantidad de esta línea',{exact:false}).fill('50');
  const firstResponse=page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname==='/api/v1/captura/ordenes');
  await page.getByRole('button',{name:'Guardar borrador privado'}).click();const first=await firstResponse;assert.equal(first.status(),201,await first.text());
  const firstId=(await first.json()).order_id;assert.equal((await db.query('SELECT quantity::text FROM work_lines WHERE laboratory_id=$1 AND order_id=$2',[LAB_ID,firstId])).rows[0].quantity,'50');
  await configure(db,null);await fill(page,f,'120');
  const secondResponse=page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname==='/api/v1/captura/ordenes');
  await page.getByRole('button',{name:'Guardar borrador privado'}).click();const second=await secondResponse;assert.equal(second.status(),201,await second.text());
  const secondId=(await second.json()).order_id;assert.equal((await db.query('SELECT quantity::text FROM work_lines WHERE laboratory_id=$1 AND order_id=$2',[LAB_ID,secondId])).rows[0].quantity,'120');
  assert.deepEqual(errors,[]);
 }finally{await browser?.close();await db.end();}
});
