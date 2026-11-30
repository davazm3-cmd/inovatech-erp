import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {chromium} from 'playwright';
import {owner,config,USERS,sesion,nuevaApp,cliente,capturarOrden} from '../apps/api/test-erp/helpers.js';

import {BUSCAR_ORDENES} from './_produccion.mjs';
// Chat por orden visible (David, 2026-10-20): la lista de Órdenes del laboratorio y la del portal marcan las órdenes con
// mensajes sin leer, y Producción abre el mismo hilo en su pestaña «Chat». Solo abrir el chat marca lectura (R-240).
const env=process.env;
if(!/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(env.ERP_DB_NAME??'')||!/^302[1-9]$/.test(env.ERP_WEB_PORT??'')||!env.ERP_OIDC_PORT)
 throw new Error('El chat visible en navegador exige arnés aislado.');
const base=`http://127.0.0.1:${env.ERP_WEB_PORT}`;

async function entrar(browser,username,destino){
 const context=await browser.newContext({viewport:{width:1500,height:950},locale:'es-MX'}),page=await context.newPage();page.setDefaultTimeout(30000);
 const errores=[];page.on('pageerror',e=>errores.push(e.message));
 await page.goto(`${base}/`);
 await page.getByRole('button',{name:'Iniciar sesión',exact:true}).click();
 await page.waitForURL(url=>url.port===String(env.ERP_OIDC_PORT));
 await page.locator('#username').fill(username);await page.locator('#password').fill('Sintetico-local-123!');await page.locator('#kc-login').click();
 await page.waitForURL(url=>url.toString().startsWith(base));
 if(destino)await page.goto(`${base}${destino}`);
 return {context,page,errores};
}

test('Chat visible: marca en las listas de Órdenes y del portal; Producción abre el hilo y solo entonces marca lectura',{timeout:240000},async()=>{
 let app,browser,lab,portal;
 try{
  app=await nuevaApp({dispatcher:false});const http=cliente(app);
  const recepcion=await sesion('recepcion'),coordinador=await sesion('coordinador');
  const o=await capturarOrden(http,recepcion,{patient:`Paciente CHAT ${randomUUID().slice(0,8)} SINTÉTICO`});
  const folio=(await owner.query('SELECT folio FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',[config.labId,o.orderId])).rows[0].folio;
  const path=`/api/v1/captura/ordenes/${o.orderId}/mensajes`,texto=`Mensaje CHAT VISIBLE ${randomUUID()}`;
  assert.equal((await http.post(recepcion,path,{text:texto})).status,201);
  const pendientes=async(s,ctx=null)=>(await http.raw(s,{url:`/api/v1/captura/mensajes/no-leidos?order_ids=${o.orderId}`,headers:ctx?{'x-order-context':ctx}:{}})).body.items[0]?.unread_count;
  assert.equal(await pendientes(coordinador),1);

  browser=await chromium.launch();
  lab=await entrar(browser,'coordinador');
  await lab.page.getByPlaceholder(BUSCAR_ORDENES).fill(folio);
  const fila=lab.page.locator('table tbody tr').filter({hasText:folio}).first();
  await fila.getByTestId('orden-chat-pendiente').waitFor();
  assert.equal((await fila.getByTestId('orden-chat-pendiente').innerText()).trim(),'1');
  await fila.click();
  await lab.page.getByRole('button',{name:'Detalle completo'}).click();
  const pestana=lab.page.getByRole('button',{name:'Chat 1',exact:true});
  await pestana.waitFor();
  assert.equal(await pendientes(coordinador),1,'ver la orden y el contador no marca lectura');
  await pestana.click();
  const chat=lab.page.getByRole('region',{name:'Chat de la orden'});
  await chat.getByText('Tienes 1 mensaje sin leer.',{exact:true}).waitFor();
  const marca=lab.page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname===`${path}/lectura`);
  await chat.getByText('Abrir chat de la orden',{exact:true}).click();
  assert.equal((await marca).status(),200);
  await chat.getByText(texto,{exact:true}).waitFor();
  assert.equal(await pendientes(coordinador),0);

  // Lado de la clínica: la identidad «logistica» recibe un contexto de personal de CL-01, como en las pruebas S2-A.
  const ctx=randomUUID();
  await owner.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id) VALUES($1,$2,$3,'clinic_staff',$4)",[config.labId,ctx,USERS.logistica,o.customerId]);
  await owner.query("INSERT INTO order_context_grants(laboratory_id,context_id,permission) VALUES($1,$2,'orders.read')",[config.labId,ctx]);
  assert.equal(await pendientes(await sesion(USERS.logistica),ctx),1);
  portal=await entrar(browser,'logistica',`/captura/ordenes?context=${ctx}`);
  const enlace=portal.page.locator('tr').filter({hasText:folio}).getByTestId('orden-chat-pendiente');
  await enlace.waitFor();assert.equal((await enlace.innerText()).trim(),'1 sin leer');
  assert.equal(await pendientes(await sesion(USERS.logistica),ctx),1,'la lista del portal no marca lectura');
  // Esta orden se registró por la ruta anterior a Captura de orden (capture_schema nulo): Captura no la abre, así que la
  // marca lleva al seguimiento, que muestra su chat y no ofrece «Abrir en Captura de orden».
  await enlace.click();
  await portal.page.waitForURL(u=>u.pathname===`/ordenes/orders/${o.orderId}`);
  await portal.page.getByTestId('orden-heredada').waitFor();
  assert.equal(await portal.page.getByRole('link',{name:'Abrir en Captura de orden'}).count(),0);
  const chatPortal=portal.page.getByRole('region',{name:'Chat de la orden'});
  await chatPortal.getByText('Tienes 1 mensaje sin leer.',{exact:true}).waitFor();
  assert.equal(await pendientes(await sesion(USERS.logistica),ctx),1,'ver el seguimiento no marca lectura');
  const marcaPortal=portal.page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname===`${path}/lectura`);
  await chatPortal.getByText('Abrir chat de la orden',{exact:true}).click();
  assert.equal((await marcaPortal).status(),200);
  await chatPortal.getByText(texto,{exact:true}).waitFor();
  assert.equal(await pendientes(await sesion(USERS.logistica),ctx),0);
  assert.deepEqual([...lab.errores,...portal.errores],[]);
 }finally{await lab?.context.close();await portal?.context.close();await browser?.close();await app?.close();await owner.end();}
});
