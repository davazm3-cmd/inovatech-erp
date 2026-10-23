// 27c (David, 2026-10-22): el administrador de la clínica enciende «Mis dentistas ven los precios» en su portal
// y el dentista de la clínica pasa a ver el importe. Chromium y Firefox; datos SINTÉTICOS.
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {chromium,firefox} from 'playwright';
import {owner,config,USERS,sesion,nuevaApp,cliente} from '../apps/api/test-erp/helpers.js';
import {ordenNativaL20L21} from './captura-s2a-l17-l22-fixture.mjs';

const env=process.env;
if(!/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(env.ERP_DB_NAME??'')||!/^302[1-9]$/.test(env.ERP_WEB_PORT??'')||!env.ERP_OIDC_PORT)
 throw new Error('27c navegador exige arnés aislado.');
const base=`http://127.0.0.1:${env.ERP_WEB_PORT}`;

async function entrar(browser,username,orderId,contextId){
 const context=await browser.newContext(),page=await context.newPage();page.setDefaultTimeout(30000);
 await page.goto(`${base}/captura/ordenes`);
 await page.getByRole('button',{name:'Iniciar sesión',exact:true}).click();
 await page.waitForURL(url=>url.port===String(env.ERP_OIDC_PORT));
 await page.locator('#username').fill(username);
 await page.locator('#password').fill('Sintetico-local-123!');
 await page.locator('#kc-login').click();
 await page.waitForURL(url=>url.toString().startsWith(base));
 await page.goto(`${base}/captura/ordenes/${orderId}?context=${contextId}`);
 return {context,page};
}

test.after(()=>owner.end());
for(const [nombre,tipo] of [['Chromium',chromium],['Firefox',firefox]]){
 test(`27c ${nombre}: el administrador de la clínica enciende la casilla y el dentista ve el importe`,{timeout:180000},async()=>{
  let app,browser,admin;
  try{
   app=await nuevaApp({dispatcher:false});const http=cliente(app);
   const lab=await sesion('admin');
   const order=await ordenNativaL20L21(owner,config,USERS.recepcion,USERS.admin);
   const revision=(await owner.query('SELECT revision::text FROM customer_portal_settings WHERE laboratory_id=$1 AND customer_id=$2',[config.labId,order.customerId])).rows[0].revision;
   const policy=await http.post(lab,`/api/v1/captura/clientes/${order.customerId}/politicas`,{who_creates_orders:'ambos',clinic_approves_orders:false,visibility:['ordenes'],budget_visibility:'todos',budget_user_id:null,branch_required:false,expected_revision:revision,reason:'Política 27c SINTÉTICA'});
   assert.equal(policy.status,200,JSON.stringify(policy.body));
   const dentistId=(await owner.query('SELECT requesting_dentist_id FROM order_header_versions WHERE laboratory_id=$1 AND order_id=$2 AND header_revision=1',[config.labId,order.orderId])).rows[0].requesting_dentist_id;
   const adminCtx=randomUUID(),dentCtx=randomUUID(),dentUser=randomUUID();
   await owner.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id) VALUES($1,$2,$3,'clinic_admin',$4)",[config.labId,adminCtx,USERS.coordinador,order.customerId]);
   for(const p of ['orders.read','orders.create','orders.economy.read'])await owner.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission) VALUES($1,$2,$3)',[config.labId,adminCtx,p]);
   await owner.query('INSERT INTO users(laboratory_id,id,display_name) VALUES($1,$2,$3)',[config.labId,dentUser,'Dentista 27c SINTÉTICO']);
   await owner.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,dentist_id) VALUES($1,$2,$3,'clinic_dentist',$4,$5)",[config.labId,dentCtx,dentUser,order.customerId,dentistId]);
   await owner.query("INSERT INTO order_context_grants(laboratory_id,context_id,permission) VALUES($1,$2,'orders.read')",[config.labId,dentCtx]);
   const dentista=await sesion(dentUser);
   const ve=async()=>{const r=await http.raw(dentista,{url:`/api/v1/orders/${order.orderId}`,headers:{'x-order-context':dentCtx}});assert.equal(r.status,200,JSON.stringify(r.body));return r.body.commercial_access?.authorized??r.body.commercial_access;};
   // Un navegador anterior pudo dejar la casilla encendida en la misma base: se apaga con una versión nueva.
   await owner.query(`INSERT INTO customer_price_visibility_versions(laboratory_id,customer_id,revision,dentists_see_prices,context_id,actor_id,reason)
    SELECT $1,$2,coalesce(max(revision),0)+1,false,$3,$4,'Reinicio SINTÉTICO de la prueba' FROM customer_price_visibility_versions WHERE laboratory_id=$1 AND customer_id=$2
    HAVING coalesce((SELECT dentists_see_prices FROM customer_price_visibility_versions WHERE laboratory_id=$1 AND customer_id=$2 ORDER BY revision DESC LIMIT 1),false)`,[config.labId,order.customerId,adminCtx,USERS.coordinador]);
   assert.equal(Boolean(await ve()),false,'apagada de fábrica');
   browser=await tipo.launch();admin=await entrar(browser,'coordinador',order.orderId,adminCtx);
   const errores=[];admin.page.on('pageerror',e=>errores.push(e.message));
   const seccion=admin.page.getByTestId('captura-precios-dentistas');
   const casilla=seccion.getByLabel('Mis dentistas ven los precios');
   await casilla.waitFor();await admin.page.waitForLoadState('networkidle');assert.equal(await casilla.isChecked(),false);
   const esGuardado=r=>r.request().method()==='POST'&&new URL(r.url()).pathname==='/api/v1/captura/precios-dentistas';
   await casilla.scrollIntoViewIfNeeded();
   const respuestas=[];admin.page.on('response',r=>{if(esGuardado(r))respuestas.push(r);});
   // Clic con duración humana (100 ms): la página cambia el tema de ayuda al enfocar y un clic instantáneo se pierde en ese re-render.
   await Promise.all([admin.page.waitForResponse(esGuardado,{timeout:10000}),casilla.click({delay:100})]);
   assert.equal(respuestas.length,1,'un solo guardado');
   const guardado=respuestas[0];
   assert.equal(guardado.status(),200);
   await seccion.getByText('Sus dentistas y asistentes ya ven los precios.').waitFor();
   assert.equal(Boolean(await ve()),true,'encendida: el dentista ve el importe');
   assert.deepEqual(errores,[]);
  }finally{await admin?.context.close();await browser?.close();await app?.close();}
 });
}
