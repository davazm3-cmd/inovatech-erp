import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {cargarConfig,ownerDb,LAB_ID} from '../apps/api/src/config.js';

const env=process.env;
if(!/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(env.ERP_DB_NAME??'')||!/^302[1-9]$/.test(env.ERP_WEB_PORT??'')||!/^312[1-9]$/.test(env.ERP_API_PORT??'')||!env.ERP_OIDC_PORT)throw Error('Exige base, web, API y OIDC propios del arnés ERP.');
const base=`http://127.0.0.1:${env.ERP_WEB_PORT}`;

test('CA-227 navegador: ayuda inicial y tema publicado del campo enfocado',{timeout:120000},async()=>{
 let browser;
 const db=new pg.Pool(ownerDb(cargarConfig()));
 try{
  const contextId=randomUUID();
  const customer=(await db.query("SELECT customer_id FROM customer_profiles WHERE laboratory_id=$1 AND code='CLN-001'",[LAB_ID])).rows[0];
  assert.ok(customer);
  await db.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,capture_duty)VALUES($1,$2,'a0000000-0000-4000-8000-000000000001','lab_staff',$3,'reception')",[LAB_ID,contextId,customer.customer_id]);
  for(const permission of ['orders.read','orders.create'])await db.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,$3)',[LAB_ID,contextId,permission]);
  browser=await chromium.launch();
  const page=await browser.newPage(),errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.goto(`${base}/captura/ordenes?context=${contextId}`);
  await page.getByRole('button',{name:'Iniciar sesión',exact:true}).click();
  await page.waitForURL(url=>url.port===String(env.ERP_OIDC_PORT));
  await page.locator('#username').fill('admin-lab');
  await page.locator('#password').fill('Sintetico-local-123!');
  await page.locator('#kc-login').click();
  await page.waitForURL(url=>url.toString().startsWith(base));
  await page.goto(`${base}/captura/ordenes?context=${contextId}`);
  const help=page.locator('aside[data-help-id="captura.ayuda"]');
  await help.getByText('Ayuda de captura').click();
  await help.getByText('Versión captura-v1').waitFor();
  await page.waitForFunction(()=>{const fieldset=document.querySelector('form[data-help-id="captura.guardar"] fieldset');return fieldset&&!fieldset.disabled;});
  await page.getByRole('textbox',{name:/Nombre o referencia del paciente/}).focus();
  const active=help.locator('#ayuda-tema-activo');
  await help.locator('#ayuda-tema-activo[data-guide-id="captura.paciente"]').waitFor();
  assert.equal(await active.getAttribute('data-guide-id'),'captura.paciente');
  assert.match(await active.innerText(),/300 caracteres/);
  assert.equal(await help.locator('[id="ayuda-captura.paciente"]').getAttribute('data-guide-id'),'captura.paciente');
  await page.getByRole('searchbox',{name:'Buscar conceptos'}).focus();
  await help.locator('#ayuda-tema-activo[data-guide-id="captura.trabajos"]').waitFor();
  assert.equal(await active.getAttribute('data-guide-id'),'captura.trabajos');
  await help.getByRole('textbox',{name:'Pregunta sobre el funcionamiento'}).fill('guardar borrador');
  await help.getByRole('button',{name:'Consultar ayuda publicada'}).click();
  const answer=help.locator('#ayuda-respuesta');
  await answer.waitFor();
  assert.ok(await answer.locator('[data-guide-id]').count());
  assert.deepEqual(errors,[]);
 }finally{await browser?.close();await db.end();}
});
