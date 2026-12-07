// CA-237 (R-237, DEC-CAP-95) retirado de la pantalla del alta (David, 2026-12-06): la captura real ya no muestra fechas ni la
// ventana «Fecha deseada por trabajo», con uno o varios trabajos. Base, API, web y OIDC del arnés aislado.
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

test('CA-237 (David, 2026-12-06): el alta no muestra fechas ni la ventana «Fecha deseada por trabajo»',{timeout:120000},async()=>{
 const db=new pg.Pool(ownerDb(cargarConfig()));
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
  // David (2026-12-06): el alta ya no pide fechas; ni la fecha deseada, ni su hora, ni la ventana por trabajo, con uno o varios trabajos.
  const ausentes=async()=>{for(const l of [page.getByLabel('Fecha deseada',{exact:true}),page.getByLabel('Hora deseada (opcional)',{exact:true}),page.getByRole('button',{name:'Fecha deseada por trabajo'}),page.getByRole('dialog',{name:'Fecha deseada por trabajo'}),page.getByText('Fecha de recepción',{exact:true})])assert.equal(await l.count(),0);};
  await main.selectOption({label:'Corona (ejemplo)'});
  await ausentes();
  await page.getByRole('button',{name:'Agregar trabajo'}).first().click();
  const works=page.locator('article[aria-label^="Trabajo "]');assert.equal(await works.count(),2);
  await ausentes();
  assert.deepEqual(errors,[]);
 }finally{await browser.close();await db.end();}
});
