// Sprint 1 de la orden en navegador real (David, 2026-12-18). Datos SINTÉTICOS; solo base y puertos desechables del arnés ERP.
// PRO-19 c: «Entrada de la orden» sale sin valor, se propone Analógica al marcar lo que envía el dentista y se puede cambiar.
// BAR-18 a BAR-20: un trabajo de Implante con 4 implantes avisa que es barra, sin impedir registrar.
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {chromium,firefox} from 'playwright';
import pg from 'pg';
import {dentistaDeCliente,elegirDentista} from './_selector-dentista.mjs';
import {cargarConfig,ownerDb,LAB_ID} from '../apps/api/src/config.js';

const env=process.env;
if(!/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(env.ERP_DB_NAME??'')||!/^302[1-9]$/.test(env.ERP_WEB_PORT??'')||!env.ERP_OIDC_PORT)throw Error('Exige base, web y OIDC propios del arnés ERP.');
const MOTOR=env.NAVEGADOR==='firefox'?firefox:chromium;
const base=`http://127.0.0.1:${env.ERP_WEB_PORT}`;

test('Entrada de la orden propuesta y editable; aviso de barra con 4 implantes',{timeout:180000},async()=>{
 const db=new pg.Pool(ownerDb(cargarConfig())),item=randomUUID(),sfx=item.slice(0,6),nombre=`Corona sobre implante S1 SINTÉTICA ${sfx}`,elemento=`Modelo S1 SINTÉTICO ${sfx}`;
 let browser;
 try{
  const recepcion='a0000000-0000-4000-8000-000000000009';
  const ctx=(await db.query("SELECT oc.id,cp.customer_id FROM order_contexts oc JOIN customer_profiles cp ON cp.laboratory_id=oc.laboratory_id WHERE oc.laboratory_id=$1 AND oc.user_id=$2 AND oc.kind='lab_staff' AND oc.capture_duty='reception' AND cp.code='CLN-001' LIMIT 1",[LAB_ID,recepcion])).rows[0];
  assert.ok(ctx,'contexto de recepción sembrado');
  const c=await db.connect();
  try{await c.query('BEGIN');
   await c.query("INSERT INTO catalog_items(laboratory_id,id,category)VALUES($1,$2,'implante')",[LAB_ID,item]);
   await c.query(`INSERT INTO catalog_item_versions(laboratory_id,item_id,version,display_name,unit,details_schema_version,synthetic,enabled,concept_class,search_key,charge_unit,material_mode,restoration_kind,business_days)
    VALUES($1,$2,1,$3,'pieza','sin-detalles-v1',true,true,'principal','corona implante s1 sintetica '||$4,'pieza','no_aplica','definitiva',0)`,[LAB_ID,item,nombre,sfx]);
   await c.query("INSERT INTO catalog_item_version_roles VALUES($1,$2,1,'unidad',false,false,true)",[LAB_ID,item]);
   await c.query("INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,attributes)VALUES($1,$2,'elementos_enviados',$3,$4,$5)",[LAB_ID,randomUUID(),`s1_el_${sfx}`,elemento,JSON.stringify({tipos_trabajo:['implante'],avisar_si_falta_en:[]})]);
   await c.query('COMMIT');
  }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
  browser=await MOTOR.launch();
  const page=await browser.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(30000);
  await page.goto(`${base}/captura/ordenes?context=${ctx.id}`);
  await page.waitForURL(u=>u.port===String(env.ERP_OIDC_PORT));await page.fill('#username','recepcion');await page.fill('#password','Sintetico-local-123!');await page.click('#kc-login');await page.waitForURL(u=>u.toString().startsWith(base));
  const opcion=await dentistaDeCliente(db,ctx.customer_id);await page.getByRole('combobox',{name:/Dentista solicitante/}).waitFor();
  const context=page.getByRole('combobox',{name:/Contexto de captura/});if(await context.count())await context.selectOption(ctx.id);
  await elegirDentista(page,opcion.nombre,{cliente:opcion.cliente});
  await page.getByRole('textbox',{name:/Nombre o referencia del paciente/}).fill(`Paciente S1 SINTÉTICO ${sfx}`);
  const entrada=page.getByRole('group',{name:'Entrada de la orden'});
  const analogica=entrada.getByRole('radio',{name:/Analógica/}),digital=entrada.getByRole('radio',{name:/Digital/});
  assert.equal(await analogica.isChecked(),false);assert.equal(await digital.isChecked(),false);
  await entrada.getByText('Elige una antes de enviar o registrar.').waitFor();
  await page.getByRole('radiogroup',{name:'Tipo del trabajo 1'}).getByRole('radio',{name:'Implante',exact:true}).check();
  await page.getByRole('combobox',{name:'Material del trabajo 1'}).selectOption(item);
  const trabajo=page.getByRole('article',{name:'Trabajo 1',exact:true});
  for(const d of ['13','15','23'])await trabajo.getByRole('button',{name:d,exact:true}).click();
  assert.equal(await page.getByText(/Con 4 implantes o más es barra/).count(),0,'con 3 implantes no avisa');
  await trabajo.getByRole('button',{name:'25',exact:true}).click();
  await page.getByText('Trabajo 1: lleva 4 implantes. Con 4 implantes o más es barra; cámbialo por un trabajo de Barras antes de aceptar la orden.').waitFor();
  // Marcar lo que envía el dentista propone Analógica; la persona la cambia a Digital y se queda así.
  await page.getByRole('checkbox',{name:elemento}).check();
  await page.waitForFunction(()=>document.querySelector('input[name="captura-entrada"][value="analogica"]')?.checked===true);
  await entrada.getByText('Propuesta por lo que envía el dentista; puedes cambiarla.').waitFor();
  await digital.check();
  assert.equal(await digital.isChecked(),true);assert.equal(await analogica.isChecked(),false);
  assert.equal(await entrada.getByText('Propuesta por lo que envía el dentista; puedes cambiarla.').count(),0);
  assert.deepEqual(errors,[]);
 }finally{await browser?.close();await db.end();}
});
