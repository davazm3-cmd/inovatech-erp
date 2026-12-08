// BAR-11 en navegador real (laboratorio 2026-11-27; propuesta aprobada por David el 2026-12-06): la tarjeta de una barra
// pide sistema, conexión y pilar del implante por implante, copia el primer renglón, abre el cuadro de dudas y no deja
// registrar sin esos datos y sin color. Solo base y puertos desechables del arnés ERP.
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
 const barra=randomUUID(),sfx=randomUUID().slice(0,8),sistema='bar11e_sis_'+sfx,conexion='bar11e_con_'+sfx,c=await db.connect();
 try{await c.query('BEGIN');
  await c.query("INSERT INTO catalog_items(laboratory_id,id,category)VALUES($1,$2,'barras')",[LAB_ID,barra]);
  await c.query(`INSERT INTO catalog_item_versions(laboratory_id,item_id,version,display_name,unit,details_schema_version,synthetic,enabled,concept_class,search_key,charge_unit,material_mode,restoration_kind,business_days,size_axis,odontogram_symbol,odontogram_color)
   VALUES($1,$2,1,'Barra BAR-11 SINTÉTICA','arcada','sin-detalles-v1',true,true,'principal','barra-bar11-'||$3,'arcada','incluye_material','definitiva',0,'sin_tamano','■','#123456')`,[LAB_ID,barra,sfx]);
  await c.query('INSERT INTO catalog_item_version_roles(laboratory_id,item_id,version,role,admits_normal,admits_ausente,admits_implante)VALUES($1,$2,1,$3,false,false,true)',[LAB_ID,barra,'anclaje_componente']);
  await c.query("INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,attributes)VALUES($1,$2,'implante_sistemas',$3,'Sistema BAR-11 SINTÉTICO','{}'::jsonb)",[LAB_ID,randomUUID(),sistema]);
  await c.query("INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,attributes)VALUES($1,$2,'implante_conexiones',$3,'Conexión BAR-11 SINTÉTICA',$4::jsonb)",[LAB_ID,randomUUID(),conexion,JSON.stringify({sistema})]);
  await c.query('COMMIT');
 }catch(error){await c.query('ROLLBACK');throw error;}finally{c.release();}
 const capture=(await db.query("SELECT oc.id,cp.customer_id FROM order_contexts oc JOIN customer_profiles cp ON cp.laboratory_id=oc.laboratory_id WHERE oc.laboratory_id=$1 AND oc.user_id='a0000000-0000-4000-8000-000000000009' AND oc.kind='lab_staff' AND oc.capture_duty='reception' AND oc.active AND oc.customer_id IS NULL AND cp.code='CLN-001' ORDER BY oc.id LIMIT 1",[LAB_ID])).rows[0];
 assert.ok(capture);
 return{barra,sistema,conexion,capture};
}

test('BAR-11: la barra pide implante y pilar del implante por implante, copia el primer renglón, abre dudas y no registra incompleta',{timeout:150000},async()=>{
 const db=new pg.Pool(ownerDb(cargarConfig())),browser=await chromium.launch();
 try{
  const {barra,sistema,conexion,capture}=await sembrar(db);
  const page=await browser.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(`${base}/captura/ordenes`);await page.getByRole('button',{name:'Iniciar sesión',exact:true}).click();
  await page.waitForURL(u=>u.port===String(env.ERP_OIDC_PORT));await page.fill('#username','recepcion');await page.fill('#password','Sintetico-local-123!');await page.click('#kc-login');await page.waitForURL(u=>u.toString().startsWith(base));
  const opcion=await dentistaDeCliente(db,capture.customer_id);await page.getByRole('combobox',{name:/Dentista solicitante/}).waitFor();
  const context=page.getByRole('combobox',{name:/Contexto de captura/});if(await context.count())await context.selectOption(capture.id);
  await elegirDentista(page,opcion.nombre,{cliente:opcion.cliente});
  await page.getByRole('textbox',{name:/Nombre o referencia del paciente/}).first().fill('Paciente BAR-11 SINTÉTICO '+randomUUID().slice(0,6));
  const trabajo=page.getByRole('article',{name:'Trabajo 1',exact:true});
  await trabajo.getByRole('radiogroup',{name:'Tipo del trabajo 1'}).getByRole('radio',{name:'Barras',exact:true}).check();
  await page.waitForFunction(i=>[...document.querySelectorAll('select')].some(s=>[...s.options].some(o=>o.value===i)),barra);
  await trabajo.getByRole('combobox',{name:/^Tipo de estructura/}).selectOption(barra);
  await trabajo.getByRole('radiogroup',{name:'Arcada del trabajo 1'}).getByRole('radio',{name:'Superior',exact:true}).check();
  const boca=trabajo.locator('[aria-label="Odontograma del trabajo 1"]');
  for(const d of ['16','13'])await boca.getByRole('button',{name:d,exact:true}).click();
  const tabla=trabajo.getByRole('group',{name:'Implantes del trabajo 1'});
  await tabla.getByRole('combobox',{name:'Sistema del implante 13'}).selectOption(sistema);
  await tabla.getByRole('combobox',{name:'Conexión del implante 13'}).selectOption(conexion);
  await tabla.getByRole('textbox',{name:'Altura del pilar del implante 13 en milímetros'}).fill('2.5');
  await tabla.getByRole('textbox',{name:'Diámetro del pilar del implante 13 en milímetros'}).fill('4.8');
  await tabla.getByRole('button',{name:'Copiar el primer renglón a los demás'}).click();
  assert.equal(await tabla.getByRole('textbox',{name:'Altura del pilar del implante 16 en milímetros'}).inputValue(),'2.5');
  assert.equal(await tabla.getByRole('combobox',{name:'Conexión del implante 16'}).inputValue(),conexion);
  // Sin el pilar del implante 16 y sin color, «Registrar orden» no envía y nombra lo que falta.
  await tabla.getByRole('textbox',{name:'Diámetro del pilar del implante 16 en milímetros'}).fill('');
  await trabajo.getByRole('button',{name:'¿Tienes dudas sobre esta barra?'}).click();
  await trabajo.getByRole('textbox',{name:'Dudas sobre la barra del trabajo 1'}).fill('¿El 16 lleva multiunit?');
  // David, 2026-12-08: con lo anterior sin completar el botón está apagado y dice qué falta (antes se pulsaba y mostraba los errores).
  const registrar=page.getByTestId('captura-alta-directa-registrar');
  await registrar.waitFor();assert.equal(await registrar.isDisabled(),true);assert.match(await registrar.getAttribute('title'),/^Falta: /);
  await page.getByText('Trabajo 1 · implante 16: falta el diámetro del pilar del implante.').waitFor();
  await page.getByText('Trabajo 1: elige el color en el colorímetro.').first().waitFor();
  assert.equal((await db.query("SELECT count(*)::int n FROM work_versions WHERE laboratory_id=$1 AND dentist_questions='¿El 16 lleva multiunit?'",[LAB_ID])).rows[0].n,0,'no se registró nada');
  assert.deepEqual(errors,[]);
 }finally{await browser.close();await db.end();}
});
