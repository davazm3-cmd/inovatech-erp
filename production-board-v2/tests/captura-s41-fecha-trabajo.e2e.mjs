// CA-237 (R-237, DEC-CAP-95): ventana «Fecha deseada por trabajo» en la captura real con base, API, web y OIDC del arnés aislado.
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {chromium} from 'playwright';
import pg from 'pg';
import {dentistaDeCliente,elegirDentista} from './_selector-dentista.mjs';
import {cargarConfig,ownerDb,LAB_ID} from '../apps/api/src/config.js';

const env=process.env;
if(!/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(env.ERP_DB_NAME??'')||!/^302[1-9]$/.test(env.ERP_WEB_PORT??''))throw new Error('CA-237 navegador exige la base y web desechables del arnés.');
const base=`http://127.0.0.1:${env.ERP_WEB_PORT}`;

test('CA-237: la ventana «Fecha deseada por trabajo» solo aparece con varios trabajos y conserva la fecha de cada uno',{timeout:120000},async()=>{
 const db=new pg.Pool(ownerDb(cargarConfig()));
 const dias=await(async()=>{const r=(await db.query("SELECT ((clock_timestamp() AT TIME ZONE $1)::date+10)::text AS orden,((clock_timestamp() AT TIME ZONE $1)::date+14)::text AS nueva,((clock_timestamp() AT TIME ZONE $1)::date+20)::text AS propia,((clock_timestamp() AT TIME ZONE $1)::date+25)::text AS otra",[cargarConfig().laboratoryTimezone])).rows[0];return r;})();
 const selected=(await db.query("SELECT oc.id,cp.customer_id FROM order_contexts oc JOIN customer_profiles cp ON cp.laboratory_id=oc.laboratory_id WHERE oc.laboratory_id=$1 AND oc.user_id='a0000000-0000-4000-8000-000000000009' AND oc.kind='lab_staff' AND oc.capture_duty='reception' AND oc.active AND cp.code='CLN-001'",[LAB_ID])).rows[0],context=selected?.id;
 assert.ok(context);
 const browser=await chromium.launch();
 try{
  const page=await browser.newPage(),errors=[];page.on('pageerror',error=>errors.push(error.message));
  await page.goto(`${base}/captura/ordenes`);await page.getByRole('button',{name:'Iniciar sesión',exact:true}).click();
  await page.waitForURL(url=>url.port===String(env.ERP_OIDC_PORT));
  await page.locator('#username').fill('recepcion');await page.locator('#password').fill('Sintetico-local-123!');await page.locator('#kc-login').click();
  await page.waitForURL(url=>url.toString().startsWith(base));
  const opcionClinica=await dentistaDeCliente(db,selected.customer_id);await page.getByRole('combobox',{name:/Dentista solicitante/}).waitFor();
  const contexts=page.getByRole('combobox',{name:/Contexto de captura/});if(await contexts.count())await contexts.selectOption(context);
  await elegirDentista(page,opcionClinica.nombre,{cliente:opcionClinica.cliente});
  const first=page.getByRole('article',{name:'Trabajo 1',exact:true});
  await first.getByRole('radiogroup',{name:'Tipo del trabajo 1'}).getByRole('radio',{name:'Fija',exact:true}).check();
  const main=first.getByRole('combobox',{name:'Material del trabajo 1'});
  const fecha=page.getByLabel('Fecha deseada',{exact:true}),boton=page.getByRole('button',{name:'Fecha deseada por trabajo'}),ventana=page.getByRole('dialog',{name:'Fecha deseada por trabajo'});
  // Un solo trabajo: ni botón ni ventana; vale la fecha de la orden.
  await main.selectOption({label:'Corona (ejemplo)'});
  await fecha.fill(dias.orden);
  assert.equal(await boton.count(),0);assert.equal(await ventana.count(),0);
  // Dos trabajos: el botón aparece, pero la ventana solo se abre al escribir o cambiar la fecha de la orden.
  await page.getByRole('button',{name:'Agregar trabajo'}).first().click();
  const works=page.locator('article[aria-label^="Trabajo "]');assert.equal(await works.count(),2);
  await boton.waitFor();assert.equal(await ventana.count(),0);
  await fecha.fill(dias.nueva);await ventana.waitFor();
  const t1=ventana.getByLabel('Trabajo 1',{exact:true}),t2=ventana.getByLabel('Trabajo 2',{exact:true});
  assert.equal(await t1.inputValue(),dias.nueva);assert.equal(await t2.inputValue(),dias.nueva);
  // Cambia la fecha del trabajo 1 y cierra; al reabrir, el trabajo 1 conserva la suya y el 2 vale la de la orden.
  await t1.fill(dias.propia);
  await ventana.getByRole('button',{name:'Cerrar'}).click();assert.equal(await ventana.count(),0);
  assert.equal(await fecha.inputValue(),dias.nueva);
  await boton.click();await ventana.waitFor();
  assert.equal(await t1.inputValue(),dias.propia);assert.equal(await t2.inputValue(),dias.nueva);
  await ventana.getByRole('button',{name:'Cerrar'}).click();
  // Cambiar la fecha de la orden la vuelve a abrir: el trabajo sin fecha propia sigue a la orden y el otro conserva la suya.
  await fecha.fill(dias.otra);await ventana.waitFor();
  assert.equal(await t1.inputValue(),dias.propia);assert.equal(await t2.inputValue(),dias.otra);
  await ventana.getByRole('button',{name:'Cerrar'}).click();
  // Agregar un trabajo a una orden con fecha deseada abre la ventana con la fecha de la orden en el trabajo nuevo.
  await page.getByRole('button',{name:'Agregar trabajo'}).first().click();await ventana.waitFor();
  assert.equal(await works.count(),3);
  assert.equal(await ventana.getByLabel('Trabajo 3',{exact:true}).inputValue(),dias.otra);
  assert.equal(await t1.inputValue(),dias.propia);
  assert.deepEqual(errors,[]);
 }finally{await browser.close();await db.end();}
});
