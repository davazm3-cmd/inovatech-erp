// CA-081 · V-175 en navegador real (R-81, David 2026-12-05): «Ambas» en Barras avisa que son dos barras y que cada una se cobra.
// Solo base y puertos desechables del arnés ERP.
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {chromium} from 'playwright';
import pg from 'pg';
import {dentistaDeCliente,elegirDentista} from './_selector-dentista.mjs';
import {cargarConfig,ownerDb,LAB_ID} from '../apps/api/src/config.js';

const env=process.env;
if(!/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(env.ERP_DB_NAME??'')||!/^302[1-9]$/.test(env.ERP_WEB_PORT??''))throw Error('Exige base y web propios del arnés ERP.');
const base=`http://127.0.0.1:${env.ERP_WEB_PORT}`;

async function sembrar(db){
 const barra=randomUUID(),c=await db.connect();
 try{await c.query('BEGIN');
  await c.query("INSERT INTO catalog_items(laboratory_id,id,category)VALUES($1,$2,'barras')",[LAB_ID,barra]);
  await c.query(`INSERT INTO catalog_item_versions(laboratory_id,item_id,version,display_name,unit,details_schema_version,synthetic,enabled,concept_class,search_key,charge_unit,material_mode,restoration_kind,business_days,size_axis,odontogram_symbol,odontogram_color)
   VALUES($1,$2,1,'Barra V175 SINTÉTICA','arcada','sin-detalles-v1',true,true,'principal','barra-v175','arcada','incluye_material','definitiva',0,'sin_tamano','■','#123456')`,[LAB_ID,barra]);
  await c.query('INSERT INTO catalog_item_version_roles(laboratory_id,item_id,version,role,admits_normal,admits_ausente,admits_implante)VALUES($1,$2,1,$3,false,false,true)',[LAB_ID,barra,'anclaje_componente']);
  await c.query('COMMIT');
 }catch(error){await c.query('ROLLBACK');throw error;}finally{c.release();}
 const capture=(await db.query("SELECT oc.id,cp.customer_id FROM order_contexts oc JOIN customer_profiles cp ON cp.laboratory_id=oc.laboratory_id WHERE oc.laboratory_id=$1 AND oc.user_id='a0000000-0000-4000-8000-000000000009' AND oc.kind='lab_staff' AND oc.capture_duty='reception' AND oc.active AND oc.customer_id IS NULL AND cp.code='CLN-001' ORDER BY oc.id LIMIT 1",[LAB_ID])).rows[0];
 assert.ok(capture);
 return{barra,capture};
}

async function entrar(browser,capture,db){
 const page=await browser.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(`${base}/captura/ordenes`);await page.getByRole('button',{name:'Iniciar sesión',exact:true}).click();
 await page.waitForURL(u=>u.port===String(env.ERP_OIDC_PORT));await page.fill('#username','recepcion');await page.fill('#password','Sintetico-local-123!');await page.click('#kc-login');await page.waitForURL(u=>u.toString().startsWith(base));
 const opcion=await dentistaDeCliente(db,capture.customer_id);await page.getByRole('combobox',{name:/Dentista solicitante/}).waitFor();
 const context=page.getByRole('combobox',{name:/Contexto de captura/});if(await context.count())await context.selectOption(capture.id);
 await elegirDentista(page,opcion.nombre,{cliente:opcion.cliente});
 return{page,errors};
}
test('CA-081/V-175: «Ambas» en una barra muestra el aviso de dos barras; con «Superior» desaparece',{timeout:120000},async()=>{
 const db=new pg.Pool(ownerDb(cargarConfig())),browser=await chromium.launch();
 try{
  const {barra,capture}=await sembrar(db);
  const {page,errors}=await entrar(browser,capture,db);
  const trabajo=page.getByRole('article',{name:'Trabajo 1',exact:true});
  await trabajo.getByRole('radiogroup',{name:'Tipo del trabajo 1'}).getByRole('radio',{name:'Barras',exact:true}).check();
  await page.waitForFunction(i=>[...document.querySelectorAll('select')].some(s=>[...s.options].some(o=>o.value===i)),barra);
  await trabajo.getByRole('combobox',{name:/^Tipo de estructura/}).selectOption(barra);
  const arcadas=trabajo.getByRole('radiogroup',{name:'Arcada del trabajo 1'}),aviso=trabajo.getByRole('note');
  assert.equal(await aviso.count(),0,'sin arcada no hay aviso');
  await arcadas.getByRole('radio',{name:'Ambas',exact:true}).check();
  await aviso.waitFor();
  assert.equal((await aviso.textContent()).trim(),'Ambas arcadas son dos barras, una superior y una inferior. Cada una se cobra.');
  await arcadas.getByRole('radio',{name:'Superior',exact:true}).check();
  assert.equal(await aviso.count(),0,'con una sola arcada no hay aviso');
  assert.deepEqual(errors,[]);
 }finally{await browser.close();await db.end();}
});
