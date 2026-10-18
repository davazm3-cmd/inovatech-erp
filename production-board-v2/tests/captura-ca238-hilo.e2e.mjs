import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {chromium} from 'playwright';
import {owner,config,USERS,sesion,nuevaApp,cliente} from '../apps/api/test-erp/helpers.js';
import {ordenNativaL20L21} from './captura-s2a-l17-l22-fixture.mjs';

const env=process.env;
if(!/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(env.ERP_DB_NAME??'')||!/^302[1-9]$/.test(env.ERP_WEB_PORT??'')||!env.ERP_OIDC_PORT)
 throw new Error('CA-238 navegador exige arnés aislado.');
const base=`http://127.0.0.1:${env.ERP_WEB_PORT}`;

test('CA-238 navegador: hilo compartido visible y entrega solo lectura',{timeout:180000},async()=>{
 let app,browser;
 try{
  app=await nuevaApp({dispatcher:false});const http=cliente(app),admin=await sesion('admin'),lab=await sesion('recepcion');
  const order=await ordenNativaL20L21(owner,config,USERS.recepcion,USERS.admin);
  const revision=(await owner.query('SELECT revision::text FROM customer_portal_settings WHERE laboratory_id=$1 AND customer_id=$2',[config.labId,order.customerId])).rows[0].revision;
  const policy=await http.post(admin,`/api/v1/captura/clientes/${order.customerId}/politicas`,{who_creates_orders:'ambos',clinic_approves_orders:false,visibility:['ordenes'],budget_visibility:'todos',budget_user_id:null,branch_required:false,expected_revision:revision,reason:'Hilo CA238 SINTÉTICO'});
  assert.equal(policy.status,200,JSON.stringify(policy.body));
  const dentist=(await owner.query('SELECT requesting_dentist_id FROM order_header_versions WHERE laboratory_id=$1 AND order_id=$2 AND header_revision=1',[config.labId,order.orderId])).rows[0].requesting_dentist_id;
  const path=`/api/v1/captura/ordenes/${order.orderId}/mensajes`,texts=[];
  for(const kind of ['clinic_dentist','clinic_staff','clinic_admin']){
   const userId=randomUUID(),contextId=randomUUID(),text=`${kind} CA238 SINTÉTICO ${randomUUID()}`;
   await owner.query('INSERT INTO users(laboratory_id,id,display_name) VALUES($1,$2,$3)',[config.labId,userId,`${kind} CA238 SINTÉTICO`]);
   await owner.query('INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,dentist_id) VALUES($1,$2,$3,$4,$5,$6)',[config.labId,contextId,userId,kind,order.customerId,kind==='clinic_dentist'?dentist:null]);
   await owner.query("INSERT INTO order_context_grants(laboratory_id,context_id,permission) VALUES($1,$2,'orders.read')",[config.labId,contextId]);
   const sent=await http.post(await sesion(userId),path,{context_id:contextId,text},{extraHeaders:{'x-order-context':contextId}});
   assert.equal(sent.status,201,JSON.stringify(sent.body));texts.push(text);
  }
  const labText=`Laboratorio CA238 SINTÉTICO ${randomUUID()}`,sent=await http.post(lab,path,{text:labText});assert.equal(sent.status,201);texts.push(labText);
  browser=await chromium.launch();const page=await browser.newPage(),errors=[];page.setDefaultTimeout(30000);page.on('pageerror',e=>errors.push(e.message));
  await page.goto(`${base}/captura/ordenes`);await page.getByRole('button',{name:'Iniciar sesión',exact:true}).click();
  await page.waitForURL(url=>url.port===String(env.ERP_OIDC_PORT));await page.locator('#username').fill('admin-lab');
  await page.locator('#password').fill('Sintetico-local-123!');await page.locator('#kc-login').click();await page.waitForURL(url=>url.toString().startsWith(base));
  await page.goto(`${base}/captura/ordenes/${order.orderId}?context=${order.adminContext}`);
  await page.getByText(`Referencia: ${order.orderId}`).waitFor();
  let chat=page.getByRole('region',{name:'Chat de la orden'});await chat.getByText('Abrir chat de la orden',{exact:true}).click();
  for(const text of texts)await chat.getByText(text,{exact:true}).waitFor();
  assert.equal(await chat.locator('ol > li').count(),4);
  await owner.query('UPDATE order_admin SET delivered_at=clock_timestamp(),revision=revision+1 WHERE laboratory_id=$1 AND order_id=$2',[config.labId,order.orderId]);
  await page.reload();await page.getByText(`Referencia: ${order.orderId}`).waitFor();
  chat=page.getByRole('region',{name:'Chat de la orden'});await chat.getByText('Abrir chat de la orden',{exact:true}).click();
  for(const text of texts)await chat.getByText(text,{exact:true}).waitFor();
  await chat.getByText('La orden está cerrada. El chat se conserva en sólo lectura.').waitFor();
  assert.equal(await chat.getByRole('button',{name:'Enviar mensaje'}).count(),0);
  assert.deepEqual(errors,[]);
 }finally{await browser?.close();await app?.close();await owner.end();}
});
