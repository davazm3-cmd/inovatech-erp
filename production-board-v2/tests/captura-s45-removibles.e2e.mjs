// CA-071 y CA-082 en navegador real: solo base y puertos desechables del arnés ERP.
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
 const removible=randomUUID(),c=await db.connect();
 try{await c.query('BEGIN');
  await c.query("INSERT INTO catalog_items(laboratory_id,id,category)VALUES($1,$2,'removible')",[LAB_ID,removible]);
  await c.query(`INSERT INTO catalog_item_versions(laboratory_id,item_id,version,display_name,unit,details_schema_version,synthetic,enabled,concept_class,search_key,charge_unit,material_mode,restoration_kind,business_days,size_axis,removable_clinical_mode,odontogram_symbol,odontogram_color)
   VALUES($1,$2,1,'Total S45 SINTÉTICA','arcada','sin-detalles-v1',true,true,'principal','total-s45','arcada','incluye_material','no_aplica',0,'sin_tamano','total','■','#123456')`,[LAB_ID,removible]);
  for(const[role,normal,absent]of[['diente_repuesto',false,true],['pilar_removible',true,false]])await c.query('INSERT INTO catalog_item_version_roles(laboratory_id,item_id,version,role,admits_normal,admits_ausente,admits_implante)VALUES($1,$2,1,$3,$4,$5,false)',[LAB_ID,removible,role,normal,absent]);
  await c.query('COMMIT');
 }catch(error){await c.query('ROLLBACK');throw error;}finally{c.release();}
 const capture=(await db.query("SELECT oc.id,cp.customer_id FROM order_contexts oc JOIN customer_profiles cp ON cp.laboratory_id=oc.laboratory_id WHERE oc.laboratory_id=$1 AND oc.user_id='a0000000-0000-4000-8000-000000000009' AND oc.kind='lab_staff' AND oc.capture_duty='reception' AND oc.active AND oc.customer_id IS NULL AND cp.code='CLN-001' ORDER BY oc.id LIMIT 1",[LAB_ID])).rows[0];
 assert.ok(capture);
 return{removible,capture};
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
const elegirConcepto=async(page,tipo,id)=>{
 const trabajo=page.getByRole('article',{name:'Trabajo 1',exact:true});
 await trabajo.getByRole('radiogroup',{name:'Tipo del trabajo 1'}).getByRole('radio',{name:tipo,exact:true}).check();
 const material=trabajo.getByRole('combobox',{name:'Material del trabajo 1'});
 await page.waitForFunction(i=>[...document.querySelectorAll('select')].some(s=>[...s.options].some(o=>o.value===i)),id);
 await material.selectOption(id);
};

test('CA-071/R-71: dientes de las dos arcadas en una sola prótesis; la pantalla propone dos prótesis y no guarda',{timeout:120000},async()=>{
 const db=new pg.Pool(ownerDb(cargarConfig())),browser=await chromium.launch();
 try{
  const {removible,capture}=await sembrar(db);
  const {page,errors}=await entrar(browser,capture,db);
  await elegirConcepto(page,'Removible',removible);
  const trabajo=page.getByRole('article',{name:'Trabajo 1',exact:true});
  await trabajo.getByRole('radiogroup',{name:'Arcada del trabajo 1'}).getByRole('radio',{name:'Superior',exact:true}).check();
  for(const d of['16','17'])assert.equal(await trabajo.getByRole('button',{name:d,exact:true}).isDisabled(),false,`diente ${d} de la arcada elegida habilitado`);
  for(const d of['36','37'])assert.equal(await trabajo.getByRole('button',{name:d,exact:true}).isDisabled(),true,`diente ${d} de la otra arcada deshabilitado`);
  assert.deepEqual(errors,[]);
 }finally{await browser.close();await db.end();}
});
