// CA-081: botón real de Captura con base, API, web y OIDC del arnés aislado.
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {chromium} from 'playwright';
import pg from 'pg';
import {cargarConfig,ownerDb,LAB_ID} from '../apps/api/src/config.js';
import {habilitarUrgenciaClientesSintetica} from '../apps/api/test-erp/captura-configuracion-fixture.js';

const env=process.env;
if(!/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(env.ERP_DB_NAME??'')||!/^302[1-9]$/.test(env.ERP_WEB_PORT??''))throw new Error('CA-081 navegador exige la base y web desechables del arnés.');
const base=`http://127.0.0.1:${env.ERP_WEB_PORT}`;

test('CA-081: el botón Ambas arcadas crea dos trabajos editables y muestra dos cobros',{timeout:120000},async()=>{
 const db=new pg.Pool(ownerDb(cargarConfig())),concept=randomUUID(),single=randomUUID();
 const c=await db.connect();
 try{await c.query('BEGIN');
  // La urgencia está apagada por cliente hasta encenderla en Configuración (Decisión de David, 2026-10-19).
  await habilitarUrgenciaClientesSintetica(c,LAB_ID,'a0000000-0000-4000-8000-000000000001');
  for(const[id,name,arches]of[[concept,'Guarda ambas arcadas SINTÉTICA',['superior','inferior']],[single,'Guarda superior SINTÉTICA',['superior']]]){
   await c.query("INSERT INTO catalog_items(laboratory_id,id,category)VALUES($1,$2,'guardas')",[LAB_ID,id]);
   await c.query(`INSERT INTO catalog_item_versions(laboratory_id,item_id,version,display_name,unit,details_schema_version,synthetic,enabled,concept_class,search_key,charge_unit,material_mode,restoration_kind,business_days,allowed_arches,double_arch,coverages,clinical_fields,suggested_proof_codes)
    VALUES($1,$2,1,$3,'guarda','sin-detalles-v1',true,true,'principal',$4,'arcada','incluye_material','no_aplica',0,$5,false,ARRAY['completa']::text[],ARRAY[]::text[],ARRAY[]::text[])`,[LAB_ID,id,name,name.toLowerCase(),arches]);
  }
  await c.query('COMMIT');
 }catch(error){await c.query('ROLLBACK');throw error;}finally{c.release();}
 const selected=(await db.query("SELECT oc.id,cp.customer_id FROM order_contexts oc JOIN customer_profiles cp ON cp.laboratory_id=oc.laboratory_id WHERE oc.laboratory_id=$1 AND oc.user_id='a0000000-0000-4000-8000-000000000009' AND oc.kind='lab_staff' AND oc.capture_duty='reception' AND cp.code='CLN-001'",[LAB_ID])).rows[0],context=selected?.id;
 assert.ok(context);
 const browser=await chromium.launch();
 try{
  const page=await browser.newPage(),errors=[];page.on('pageerror',error=>errors.push(error.message));
  await page.goto(`${base}/captura/ordenes`);await page.getByRole('button',{name:'Iniciar sesión',exact:true}).click();
  await page.waitForURL(url=>url.port===String(env.ERP_OIDC_PORT));
  await page.locator('#username').fill('recepcion');await page.locator('#password').fill('Sintetico-local-123!');await page.locator('#kc-login').click();
  await page.waitForURL(url=>url.toString().startsWith(base));
  const contexts=page.getByRole('combobox',{name:/Contexto de captura/});await contexts.waitFor();
  await page.waitForFunction(()=>[...document.querySelectorAll('select')].some(select=>select.closest('label')?.textContent.startsWith('Contexto de captura')&&select.options.length>1));
  await contexts.selectOption(context);
  await page.getByRole('combobox',{name:/Cliente responsable/}).selectOption(selected.customer_id);
  const first=page.locator('.captura-trabajos > article').first();
  await first.getByRole('radiogroup',{name:'Tipo',exact:true}).getByRole('radio',{name:'Guarda',exact:true}).check();
  const main=first.getByRole('combobox',{name:/Concepto principal/});
  await page.waitForFunction(id=>[...document.querySelectorAll('select')].some(select=>select.closest('label')?.textContent.startsWith('Concepto principal')&&[...select.options].some(option=>option.value===id)),concept);
  await main.selectOption(single);assert.equal(await first.getByRole('button',{name:'Ambas arcadas: crear dos guardas'}).count(),0);
  await main.selectOption(concept);
  const shortcut=first.getByRole('button',{name:'Ambas arcadas: crear dos guardas'});await shortcut.waitFor();await shortcut.click();
  const works=page.locator('.captura-trabajos > article');assert.equal(await works.count(),2);
  await works.first().getByText('Ambas arcadas son dos guardas, una superior y una inferior. Cada una se cobra.').waitFor();
  const activeSelect=page.getByRole('combobox',{name:'Trabajo activo'}),active=activeSelect.locator('option');
  assert.equal(await active.count(),2);assert.notEqual(await active.nth(0).textContent(),await active.nth(1).textContent());
  await activeSelect.selectOption({index:0});assert.equal(await page.getByRole('combobox',{name:'Arcada de la línea'}).inputValue(),'superior');
  await activeSelect.selectOption({index:1});assert.equal(await page.getByRole('combobox',{name:'Arcada de la línea'}).inputValue(),'inferior');
  // Solo el trabajo activo va abierto (maqueta): se activa cada uno antes de tocar sus campos.
  await activeSelect.selectOption({index:0});await works.nth(0).getByRole('checkbox',{name:'Urgente'}).check();
  await activeSelect.selectOption({index:1});assert.equal(await works.nth(1).getByRole('checkbox',{name:'Urgente'}).isChecked(),false);
  await page.getByRole('button',{name:'Fecha deseada por trabajo'}).click();const ventana=page.getByRole('dialog',{name:'Fecha deseada por trabajo'});
  await ventana.getByLabel('Trabajo 1',{exact:true}).fill('2026-11-20');
  assert.equal(await ventana.getByLabel('Trabajo 2',{exact:true}).inputValue(),'');
  await ventana.getByLabel('Trabajo 2',{exact:true}).fill('2026-11-25');
  assert.equal(await ventana.getByLabel('Trabajo 1',{exact:true}).inputValue(),'2026-11-20');
  assert.deepEqual(errors,[]);
 }finally{await browser.close();await db.end();}
});
