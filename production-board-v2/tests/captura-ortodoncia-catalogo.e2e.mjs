import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {chromium} from 'playwright';
import pg from 'pg';
import {cargarConfig,ownerDb,LAB_ID} from '../apps/api/src/config.js';

const env=process.env;
if(!/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(env.ERP_DB_NAME??'')||!/^302[1-9]$/.test(env.ERP_WEB_PORT??''))throw new Error('Exige base y web propias del arnés.');
const base=`http://127.0.0.1:${env.ERP_WEB_PORT}`;

test('CA-087: buscar Hyrax en Ortodoncia y abrir catálogos desde el estado sin aparatos',{timeout:120000},async()=>{
 const db=new pg.Pool(ownerDb(cargarConfig())),hyrax=randomUUID(),retentor=randomUUID(),adminContext=randomUUID();
 const insert=async(id,name)=>{
  const c=await db.connect();
  try{await c.query('BEGIN');
   await c.query("INSERT INTO catalog_items(laboratory_id,id,category)VALUES($1,$2,'ortodoncia')",[LAB_ID,id]);
   await c.query(`INSERT INTO catalog_item_versions(laboratory_id,item_id,version,display_name,unit,details_schema_version,synthetic,enabled,concept_class,search_key,charge_unit,material_mode,restoration_kind,business_days,orthodontic_subgroup_code)
    VALUES($1,$2,1,$3,'aparato','sin-detalles-v1',true,true,'principal',$4,'aparato','no_aplica','no_aplica',0,'expansores')`,[LAB_ID,id,name,name.toLowerCase()]);
   await c.query('COMMIT');
  }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
 };
 const browser=await chromium.launch();
 try{
  await db.query("INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,attributes)VALUES($1,$2,'ortodoncia_subgrupos','expansores','Expansores SINTÉTICOS','{}'::jsonb)",[LAB_ID,randomUUID()]);
  await insert(hyrax,'Hyrax con 2 bandas');await insert(retentor,'Retenedor de ensayo SINTÉTICO');
  const customer=(await db.query("SELECT id FROM customers WHERE laboratory_id=$1 ORDER BY id LIMIT 1",[LAB_ID])).rows[0].id;
  await db.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,capture_duty)VALUES($1,$2,'a0000000-0000-4000-8000-000000000001','lab_staff',$3,'reception')",[LAB_ID,adminContext,customer]);
  await db.query("INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,'orders.create'),($1,$2,'orders.read')",[LAB_ID,adminContext]);
  const page=await browser.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(`${base}/captura/ordenes`);await page.getByRole('button',{name:'Iniciar sesión',exact:true}).click();
  await page.waitForURL(u=>u.port===String(env.ERP_OIDC_PORT));
  await page.fill('#username','admin-lab');await page.fill('#password','Sintetico-local-123!');await page.click('#kc-login');
  await page.waitForURL(u=>u.toString().startsWith(base));
  const contexto=page.getByRole('combobox',{name:/Contexto de captura/});
  await contexto.waitFor();
  await page.waitForFunction(()=>[...document.querySelectorAll('select')].some(s=>s.closest('label')?.textContent.startsWith('Contexto de captura')&&s.options.length>1));
  await contexto.selectOption(adminContext);
  const tipo=page.getByRole('radiogroup',{name:'Tipo',exact:true}).getByRole('radio',{name:'Ortodoncia',exact:true});await tipo.check();
  const concepto=page.getByRole('combobox',{name:/Concepto principal/});
  await page.waitForFunction(id=>[...document.querySelectorAll('select')].some(s=>s.closest('label')?.textContent.startsWith('Concepto principal')&&[...s.options].some(o=>o.value===id)),hyrax);
  await page.getByRole('searchbox',{name:'Buscar concepto'}).fill('hyrax');
  assert.deepEqual(await concepto.locator('option').allTextContents(),['Seleccione el concepto','Hyrax con 2 bandas']);
  assert.equal(await concepto.locator('optgroup').first().getAttribute('label'),'Expansores SINTÉTICOS');
  await page.getByRole('searchbox',{name:'Buscar concepto'}).fill('inexistente');
  await page.getByText('No hay aparatos de ortodoncia que coincidan con «inexistente».').waitFor();
  // Catálogo sin aparatos: se deshabilitan todos los aparatos activos, no solo los de esta prueba (otra prueba de la misma
  // corrida, CA-248, deja el suyo).
  const activos=(await db.query(`SELECT ci.id,ci.current_version v FROM catalog_items ci JOIN catalog_item_versions cv ON(cv.laboratory_id,cv.item_id,cv.version)=(ci.laboratory_id,ci.id,ci.current_version)
   WHERE ci.laboratory_id=$1 AND ci.category='ortodoncia' AND cv.enabled AND cv.concept_class='principal'`,[LAB_ID])).rows;
  assert.ok(activos.some(r=>r.id===hyrax)&&activos.some(r=>r.id===retentor));
  for(const {id,v} of activos){
   await db.query(`INSERT INTO catalog_item_versions(laboratory_id,item_id,version,display_name,unit,details_schema_version,synthetic,enabled,concept_class,search_key,charge_unit,material_mode,restoration_kind,business_days)
    SELECT laboratory_id,item_id,version+1,display_name,unit,details_schema_version,synthetic,false,concept_class,search_key,charge_unit,material_mode,restoration_kind,business_days
    FROM catalog_item_versions WHERE laboratory_id=$1 AND item_id=$2 AND version=$3`,[LAB_ID,id,v]);
   await db.query('UPDATE catalog_items SET current_version=$3+1 WHERE laboratory_id=$1 AND id=$2',[LAB_ID,id,v]);
  }
  await page.reload();await contexto.waitFor();
  await page.waitForFunction(()=>[...document.querySelectorAll('select')].some(s=>s.closest('label')?.textContent.startsWith('Contexto de captura')&&s.options.length>1));
  await contexto.selectOption(adminContext);
  await tipo.check();
  await page.getByText('Aún no hay aparatos de ortodoncia en el catálogo.').waitFor();
  const link=page.getByRole('link',{name:'Abrir configuración de catálogos'});
  assert.equal(await link.getAttribute('href'),'/?modulo=configuracion&pestana=catalogos');
  await link.click();await page.waitForURL(u=>u.searchParams.get('modulo')==='configuracion'&&u.searchParams.get('pestana')==='catalogos');
  await page.getByText('Catálogos técnicos',{exact:true}).first().waitFor();
  assert.deepEqual(errors,[]);
 }finally{await browser.close();await db.end();}
});
