import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {chromium} from 'playwright';
import {owner,config,nuevaApp,cliente,sesion,USERS} from '../apps/api/test-erp/helpers.js';
import {ordenNativaL20L21} from './captura-s2a-l17-l22-fixture.mjs';

const env=process.env;
if(!/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(env.ERP_DB_NAME??'')||!/^302[1-9]$/.test(env.ERP_WEB_PORT??'')||!env.ERP_OIDC_PORT)
 throw new Error('L21 navegador exige arnés aislado.');
const base=`http://127.0.0.1:${env.ERP_WEB_PORT}`;
test('L21 navegador: Recepción reclasifica con motivo e Historia; cerrada queda en solo lectura',{timeout:120000},async()=>{
 let browser,app;
 try{
  app=await nuevaApp({dispatcher:false});const http=cliente(app),reception=await sesion('recepcion'),admin=await sesion('admin');
  const order=await ordenNativaL20L21(owner,config,USERS.recepcion,USERS.admin),name='Clasificar L21 SINTÉTICO.pdf';
  const capture=await http.raw(reception,{url:`/api/v1/captura/ordenes/${order.orderId}`,headers:{'x-order-context':order.contextId}});
  assert.equal(capture.status,200,JSON.stringify(capture.body));
  const uploaded=await http.raw(reception,{method:'POST',url:`/api/v1/archivos?${new URLSearchParams({entidad:'orden',id:order.orderId,nombre:name,visibilidad:'interna'})}`,payload:Buffer.from('%PDF-1.4\nL21 SINTÉTICO\n%%EOF'),headers:{'content-type':'application/octet-stream','idempotency-key':randomUUID()}});
  assert.equal(uploaded.status,201,JSON.stringify(uploaded.body));
  browser=await chromium.launch();const page=await browser.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(`${base}/captura/ordenes`);await page.getByRole('button',{name:'Iniciar sesión',exact:true}).click();
  await page.waitForURL(u=>u.port===String(env.ERP_OIDC_PORT));await page.locator('#username').fill('recepcion');
  await page.locator('#password').fill('Sintetico-local-123!');await page.locator('#kc-login').click();
  await page.waitForURL(u=>u.toString().startsWith(base));
  const path=`${base}/captura/ordenes/${order.orderId}?context=${order.contextId}`;await page.goto(path);
  const files=page.getByRole('region',{name:'Archivos y escaneos'});await files.getByRole('button',{name:`Reclasificar ${name}`}).waitFor();
  await files.getByRole('button',{name:`Reclasificar ${name}`}).click();
  await files.getByLabel('Nueva clase').selectOption('compartida');
  await files.getByLabel('Motivo').fill('Compartir L21 desde pantalla SINTÉTICO');
  await files.getByRole('button',{name:'Confirmar acción'}).click();
  await files.getByText(/Compartido|Compartida/).first().waitFor();
  const saved=(await owner.query('SELECT visibility,reason FROM attachment_visibility_changes WHERE laboratory_id=$1 AND attachment_id=$2 ORDER BY seq DESC LIMIT 1',[config.labId,uploaded.body.attachment_id])).rows[0];
  assert.equal(saved.visibility,'compartida');assert.equal(saved.reason,'Compartir L21 desde pantalla SINTÉTICO');
  await page.getByText('Ayuda de captura').click();
  const help=page.getByRole('navigation',{name:'Temas de captura'}).locator('details').filter({has:page.getByText('Archivos y privacidad',{exact:true})});
  await help.locator('summary').click();assert.match(await help.innerText(),/Reclasificar exige gestión de órdenes y motivo de 1 a 500 caracteres/i);
  const state=(await owner.query('SELECT revision::text FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',[config.labId,order.orderId])).rows[0];
  const closed=await http.post(admin,`/api/v1/captura/ordenes/${order.orderId}/cancelacion`,{context_id:order.adminContext,expected_revision:state.revision,reason_code:order.reasonCode,reason_text:'Cerrar L21 SINTÉTICO'});
  assert.equal(closed.status,200,JSON.stringify(closed.body));
  await page.goto(path);await files.getByText('La orden está cerrada. Sus archivos y enlaces se conservan en solo lectura.').waitFor();
  assert.equal(await files.getByRole('button',{name:`Reclasificar ${name}`}).count(),0);
  assert.deepEqual(errors,[]);
 }finally{await browser?.close();await app?.close();await owner.end();}
});
