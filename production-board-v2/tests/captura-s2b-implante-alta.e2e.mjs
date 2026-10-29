// R9 (respuesta 9 del cuestionario, David 2026-10-22): quien captura agrega sistema y conexión de implante desde la captura.
// Navegador real con datos SINTÉTICOS; solo base y puertos desechables del arnés. NAVEGADOR=firefox usa Firefox.
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {chromium,firefox} from 'playwright';
import pg from 'pg';
import {cargarConfig,ownerDb,LAB_ID} from '../apps/api/src/config.js';

const env=process.env;
if(!/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(env.ERP_DB_NAME??'')||!/^302[1-9]$/.test(env.ERP_WEB_PORT??''))throw Error('Exige base y web propios del arnés ERP.');
const MOTOR=env.NAVEGADOR==='firefox'?firefox:chromium;
const base=`http://127.0.0.1:${env.ERP_WEB_PORT}`,run=randomUUID().slice(0,6);

test('R9 navegador: agregar sistema y conexión de implante desde la captura',{timeout:120000},async()=>{
 const db=new pg.Pool(ownerDb(cargarConfig())),item=randomUUID();
 try{
  const c=await db.connect();
  try{await c.query('BEGIN');
  await c.query("INSERT INTO catalog_items(laboratory_id,id,category)VALUES($1,$2,'fija')",[LAB_ID,item]);
  await c.query(`INSERT INTO catalog_item_versions(laboratory_id,item_id,version,display_name,unit,details_schema_version,synthetic,enabled,concept_class,search_key,charge_unit,material_mode,restoration_kind,business_days,odontogram_symbol,odontogram_color)
   VALUES($1,$2,1,'Corona sobre implante R9 SINTÉTICA','pieza','sin-detalles-v1',true,true,'principal','corona-r9-sintetica','pieza','incluye_material','definitiva',0,'■','#123456')`,[LAB_ID,item]);
  await c.query("INSERT INTO catalog_item_version_roles(laboratory_id,item_id,version,role,admits_normal,admits_ausente,admits_implante)VALUES($1,$2,1,'unidad',true,false,true)",[LAB_ID,item]);
  await c.query('COMMIT');
  }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
  const capture=(await db.query("SELECT oc.id,cp.customer_id FROM order_contexts oc JOIN customer_profiles cp ON cp.laboratory_id=oc.laboratory_id WHERE oc.laboratory_id=$1 AND oc.user_id='a0000000-0000-4000-8000-000000000009' AND oc.kind='lab_staff' AND oc.capture_duty='reception' AND cp.code='CLN-001' LIMIT 1",[LAB_ID])).rows[0];assert.ok(capture);
  const browser=await MOTOR.launch();
  try{
   const page=await browser.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
   await page.goto(`${base}/captura/ordenes`);await page.getByRole('button',{name:'Iniciar sesión',exact:true}).click();
   await page.waitForURL(u=>u.port===String(env.ERP_OIDC_PORT));await page.fill('#username','recepcion');await page.fill('#password','Sintetico-local-123!');await page.click('#kc-login');await page.waitForURL(u=>u.toString().startsWith(base));
   const context=page.getByRole('combobox',{name:/Contexto de captura/});await context.waitFor();await context.selectOption(capture.id);
   await page.getByRole('combobox',{name:/Cliente responsable/}).selectOption(capture.customer_id);
   await page.getByRole('radiogroup',{name:'Tipo',exact:true}).getByRole('radio',{name:'Fija',exact:true}).check();
   await page.getByRole('combobox',{name:/Concepto principal/}).selectOption(item);
   const odont=page.getByRole('region',{name:'Odontograma de captura'});
   await odont.getByRole('button',{name:'Adulta',exact:true}).click();
   await odont.getByRole('group',{name:'Estado de la boca'}).getByRole('button',{name:'Implante',exact:true}).click();
   await odont.getByRole('button',{name:/^Diente 14,/}).waitFor({timeout:8000}).catch(async e=>{await page.screenshot({path:'/private/tmp/captura-respuestas/s2b_e2e.png',fullPage:true});console.log('LABELS',JSON.stringify(await odont.locator('button').evaluateAll(b=>b.map(x=>x.getAttribute('aria-label')||x.textContent).slice(0,60))));throw e;});
   await odont.getByRole('button',{name:/^Diente 14,/}).click();
   const sistema=`Sistema R9 SINTÉTICO ${run}`,conexion=`Conexión R9 SINTÉTICA ${run}`;
   await odont.locator('[data-capture-id="captura.alta-implante-captura.accion-sistema"]').click();
   await odont.locator('[data-capture-id="captura.alta-implante-captura.campo-nombre"]').fill(sistema);
   await odont.locator('[data-capture-id="captura.alta-implante-captura.accion-guardar-sistema"]').click();
   await odont.getByRole('combobox',{name:/Sistema del implante 14/}).locator(`option:has-text("${sistema}")`).waitFor({state:'attached'});
   assert.equal(await odont.getByRole('combobox',{name:/Sistema del implante 14/}).evaluate(s=>s.selectedOptions[0]?.textContent),sistema);
   await odont.locator('[data-capture-id="captura.alta-implante-captura.accion-conexion"]').click();
   await odont.locator('[data-capture-id="captura.alta-implante-captura.campo-nombre"]').fill(conexion);
   await odont.locator('[data-capture-id="captura.alta-implante-captura.accion-guardar-conexion"]').click();
   await odont.getByRole('combobox',{name:/Conexión del implante 14/}).locator(`option:has-text("${conexion}")`).waitFor({state:'attached'});
   const filas=(await db.query("SELECT label FROM tech_catalog_versions WHERE laboratory_id=$1 AND label=ANY($2)",[LAB_ID,[sistema,conexion]])).rows;
   assert.equal(filas.length,2);
   assert.deepEqual(errors,[]);
  }finally{await browser.close();}
 }finally{await db.end();}
});
