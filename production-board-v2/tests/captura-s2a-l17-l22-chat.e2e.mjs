import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {owner,config,nuevaApp,cliente,sesion,USERS} from '../apps/api/test-erp/helpers.js';
import {ordenNativaL20L21} from './captura-s2a-l17-l22-fixture.mjs';

const env=process.env;
if(!/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(env.ERP_DB_NAME??'')||!/^302[1-9]$/.test(env.ERP_WEB_PORT??'')||!env.ERP_OIDC_PORT)
 throw new Error('L20 navegador exige arnés aislado.');
const base=`http://127.0.0.1:${env.ERP_WEB_PORT}`;
test('L20 navegador: orden cerrada conserva hilo y ayuda, sin control de escritura',{timeout:120000},async()=>{
 let browser,app;
 try{
  app=await nuevaApp({dispatcher:false});const http=cliente(app),reception=await sesion('recepcion'),admin=await sesion('admin');
  const order=await ordenNativaL20L21(owner,config,USERS.recepcion,USERS.admin);
  const capture=await http.raw(reception,{url:`/api/v1/captura/ordenes/${order.orderId}`,headers:{'x-order-context':order.contextId}});
  assert.equal(capture.status,200,JSON.stringify(capture.body));
  const path=`/api/v1/captura/ordenes/${order.orderId}/mensajes`;
  const message=await http.post(reception,path,{text:'Mensaje previo al cierre L20 SINTÉTICO'});
  assert.equal(message.status,201,JSON.stringify(message.body));
  const state=(await owner.query('SELECT revision::text FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',[config.labId,order.orderId])).rows[0];
  const closed=await http.post(admin,`/api/v1/captura/ordenes/${order.orderId}/cancelacion`,{context_id:order.adminContext,expected_revision:state.revision,reason_code:order.reasonCode,reason_text:'Cerrar chat L20 SINTÉTICO'});
  assert.equal(closed.status,200,JSON.stringify(closed.body));
  browser=await chromium.launch();const page=await browser.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(`${base}/captura/ordenes`);await page.getByRole('button',{name:'Iniciar sesión',exact:true}).click();
  await page.waitForURL(u=>u.port===String(env.ERP_OIDC_PORT));await page.locator('#username').fill('recepcion');
  await page.locator('#password').fill('Sintetico-local-123!');await page.locator('#kc-login').click();
  await page.waitForURL(u=>u.toString().startsWith(base));
  await page.goto(`${base}/captura/ordenes/${order.orderId}?context=${order.contextId}`);
  const chat=page.getByRole('region',{name:'Chat de la orden'});
  await chat.getByText('Abrir chat de la orden').click({timeout:8000}).catch(async()=>assert.fail(`Sin chat: ${await page.locator('body').innerText()}`));
  await chat.getByText('Mensaje previo al cierre L20 SINTÉTICO').waitFor();
  await chat.getByText('La orden está cerrada. El chat se conserva en sólo lectura.').waitFor();
  assert.equal(await chat.getByRole('button',{name:'Enviar mensaje'}).count(),0);
  assert.deepEqual(errors,[]);
 }finally{await browser?.close();await app?.close();await owner.end();}
});
