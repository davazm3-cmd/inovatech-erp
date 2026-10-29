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
 const priceList=(await c.query('SELECT id FROM price_lists WHERE laboratory_id=$1 AND active AND is_default LIMIT 1',[LAB_ID])).rows[0]?.id;
 assert.ok(priceList,'lista de precios sintética');
 await c.query("INSERT INTO price_list_items(laboratory_id,price_list_id,catalog_item_id,price_key,price)VALUES($1,$2,$3,'unico',900)",[LAB_ID,priceList,item]);
 await c.query('COMMIT');}catch(error){await c.query('ROLLBACK');throw error;}finally{c.release();}
 await db.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,capture_duty)VALUES($1,$2,$3,'lab_staff',$4,'reception')",[LAB_ID,context,admin,customer.customer_id]);
 for(const permission of ['orders.read','orders.create'])await db.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,$3)',[LAB_ID,context,permission]);
 const operation=randomUUID();
 await db.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash,status,http_status,result)VALUES($1,$2,$3,'guardarConfiguracion','CA086-PRECIOS-SINTETICOS','confirmed',200,'{}')",[LAB_ID,admin,operation]);
 for(const [scope,payload] of [['comercial.precios',{precio_por_segmento:false}],['comercial.descuento_dentista',{activo:false,aplica_sobre_precio_especial:false,tope_pct:'100'}]]){
  const revision=(await db.query('SELECT (coalesce(max(revision),0)+1)::text AS revision FROM settings_versions WHERE laboratory_id=$1 AND scope=$2',[LAB_ID,scope])).rows[0].revision;
  await db.query('INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason)VALUES($1,$2,$3,$4,$5,$6,$7)',[LAB_ID,scope,revision,payload,admin,operation,'Precio de prueba S3 SINTÉTICO']);
  await db.query('INSERT INTO settings_current(laboratory_id,scope,revision)VALUES($1,$2,$3)ON CONFLICT(laboratory_id,scope)DO UPDATE SET revision=excluded.revision',[LAB_ID,scope,revision]);
 }
 await configure(db,50);
 return{context,item,...customer};
}

async function fill(page,f,quantity,{withApparatus=true}={}){
 await page.goto(`${base}/captura/ordenes?context=${f.context}`);
 const select=page.getByRole('combobox',{name:/Contexto de captura/});await select.locator(`option[value="${f.context}"]`).waitFor({state:'attached'});if(await select.inputValue()!==f.context)await select.selectOption(f.context);
 const dentist=page.getByRole('combobox',{name:/Dentista solicitante/});await dentist.locator(`option[value="${f.dentist_id}"]`).waitFor({state:'attached'});await dentist.selectOption(f.dentist_id);
 await page.getByRole('textbox',{name:/Nombre o referencia del paciente/}).fill(`CA248 paciente SINTÉTICO ${randomUUID()}`);
 await page.getByRole('group',{name:'Dentición'}).getByRole('button',{name:'Adulta',exact:true}).click();
 const work=page.getByRole('heading',{name:'Trabajo 1',exact:true}).locator('..');await work.getByRole('radiogroup',{name:'Tipo',exact:true}).getByRole('radio',{name:'Ortodoncia',exact:true}).check();
 if(withApparatus){await work.getByRole('combobox',{name:'Concepto principal'}).selectOption(f.item);
 await page.getByRole('region',{name:'Odontograma de captura'}).getByLabel('Cantidad de esta línea',{exact:false}).fill(quantity);}
}

test('CA-086/248 navegador: aparato obligatorio, tope visible, edición y cantidad sin tope',{timeout:180000},async()=>{
 const db=new pg.Pool(ownerDb(cargarConfig()));let browser;
 try{
  const f=await setup(db);browser=await chromium.launch();const page=await browser.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(`${base}/captura/ordenes`);await page.getByRole('button',{name:'Iniciar sesión',exact:true}).click();await page.waitForURL(u=>u.port===String(env.ERP_OIDC_PORT));
  await page.fill('#username','admin-lab');await page.fill('#password','Sintetico-local-123!');await page.click('#kc-login');await page.waitForURL(u=>u.toString().startsWith(base));
  const before=(await db.query('SELECT count(*)::int AS n FROM orders WHERE laboratory_id=$1',[LAB_ID])).rows[0].n;
  await fill(page,f,null,{withApparatus:false});await page.locator('.captura-barra').getByRole('button',{name:'Guardar borrador privado'}).click();
  await page.getByRole('region',{name:'Odontograma de captura'}).getByText('El trabajo 1 de ortodoncia necesita al menos un aparato.',{exact:true}).waitFor();
  const work=page.getByRole('heading',{name:'Trabajo 1',exact:true}).locator('..');await work.getByRole('combobox',{name:'Concepto principal'}).selectOption(f.item);
  const quantity=page.getByRole('region',{name:'Odontograma de captura'}).getByLabel('Cantidad de esta línea',{exact:false});
  await quantity.fill('51');assert.match(await page.getByRole('region',{name:'Odontograma de captura'}).innerText(),/La cantidad máxima es 50\./);
  await page.locator('.captura-barra').getByRole('button',{name:'Guardar borrador privado'}).click();
  await page.getByRole('region',{name:'Odontograma de captura'}).getByRole('alert').getByText('La cantidad máxima es 50.',{exact:true}).waitFor();
  assert.equal((await db.query('SELECT count(*)::int AS n FROM orders WHERE laboratory_id=$1',[LAB_ID])).rows[0].n,before);
  await page.getByRole('region',{name:'Odontograma de captura'}).getByLabel('Cantidad de esta línea',{exact:false}).fill('50');
  const firstResponse=page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname==='/api/v1/captura/ordenes');
  await page.locator('.captura-barra').getByRole('button',{name:'Guardar borrador privado'}).click();const first=await firstResponse;assert.equal(first.status(),201,await first.text());
  const firstId=(await first.json()).order_id;assert.equal((await db.query('SELECT quantity::text FROM work_lines WHERE laboratory_id=$1 AND order_id=$2',[LAB_ID,firstId])).rows[0].quantity,'50');
  await page.locator('.captura-barra').getByRole('button',{name:'Guardar cambios del borrador',exact:true}).waitFor();
  assert.equal(await page.getByRole('region',{name:'Odontograma de captura'}).getByLabel('Cantidad de esta línea',{exact:false}).inputValue(),'50');
  await page.getByRole('region',{name:'Odontograma de captura'}).getByLabel('Cantidad de esta línea',{exact:false}).fill('2');
  await page.getByLabel('Motivo del cambio',{exact:false}).fill('Edición de aparato CA-086 SINTÉTICA');
  const editResponse=page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname===`/api/v1/captura/ordenes/${firstId}`);
  await page.locator('.captura-barra').getByRole('button',{name:'Guardar cambios del borrador',exact:true}).click();assert.equal((await editResponse).status(),200);
  await page.getByText('Borrador privado guardado. Aún no está enviado.',{exact:true}).waitFor();
  assert.equal((await db.query('SELECT quantity::text FROM work_lines WHERE laboratory_id=$1 AND order_id=$2 ORDER BY work_revision DESC LIMIT 1',[LAB_ID,firstId])).rows[0].quantity,'2');
  await page.goto(`${base}/captura/ordenes/${firstId}?context=${f.context}`);
  await page.getByRole('region',{name:'Odontograma de captura'}).getByLabel('Cantidad de esta línea',{exact:false}).waitFor();
  assert.equal(await page.getByRole('region',{name:'Odontograma de captura'}).getByLabel('Cantidad de esta línea',{exact:false}).inputValue(),'2');
  const quotation=page.getByRole('region',{name:'Cotización de la orden'});
  await quotation.waitFor();
  // La vista previa llega después de que aparece la región: esperarla en lugar de leer de inmediato.
  await quotation.getByText(/Total: \$1,800\.00/).first().waitFor();
  await quotation.getByRole('button',{name:'Guardar cotización'}).click();
  await quotation.getByRole('heading',{name:'Cotización actual'}).waitFor();
  const breakdown=quotation.getByRole('table',{name:'Desglose de cotización actual'});
  await breakdown.getByText('Aparato CA248 SINTÉTICO · versión 1',{exact:true}).waitFor();
  assert.match(await breakdown.innerText(),/Aparato CA248 SINTÉTICO[\s\S]*2[\s\S]*\$900\.00[\s\S]*\$1,800\.00/);
  await configure(db,null);await fill(page,f,'120');
  const secondResponse=page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname==='/api/v1/captura/ordenes');
  await page.locator('.captura-barra').getByRole('button',{name:'Guardar borrador privado'}).click();const second=await secondResponse;assert.equal(second.status(),201,await second.text());
  const secondId=(await second.json()).order_id;assert.equal((await db.query('SELECT quantity::text FROM work_lines WHERE laboratory_id=$1 AND order_id=$2',[LAB_ID,secondId])).rows[0].quantity,'120');
  assert.deepEqual(errors,[]);
 }finally{await browser?.close();await db.end();}
});
