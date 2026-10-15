import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {chromium} from 'playwright';
import {owner,config,USERS,sesion,nuevaApp,cliente} from '../apps/api/test-erp/helpers.js';
import {ordenNativaL20L21} from './captura-s2a-l17-l22-fixture.mjs';

const env=process.env;
if(!/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(env.ERP_DB_NAME??'')||!/^302[1-9]$/.test(env.ERP_WEB_PORT??'')||!env.ERP_OIDC_PORT)
 throw new Error('CA-240 navegador exige arnés aislado.');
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
 await page.getByText(`Referencia: ${orderId}`).waitFor({timeout:8000}).catch(async()=>assert.fail(`Sin orden para ${username}: ${await page.locator('body').innerText()}`));
 return {context,page};
}

test('CA-240 navegador: abrir chat solo marca a la persona actual y el aviso no contiene texto',{timeout:180000},async()=>{
 let app,browser,first,second;
 try{
  app=await nuevaApp({dispatcher:false});const http=cliente(app);
  const reception=await sesion('recepcion'),coordinator=await sesion('coordinador'),admin=await sesion('admin');
  const order=await ordenNativaL20L21(owner,config,USERS.recepcion,USERS.admin);
  const revision=(await owner.query('SELECT revision::text FROM customer_portal_settings WHERE laboratory_id=$1 AND customer_id=$2',[config.labId,order.customerId])).rows[0].revision;
  const policy=await http.post(admin,`/api/v1/captura/clientes/${order.customerId}/politicas`,{who_creates_orders:'ambos',clinic_approves_orders:false,visibility:['ordenes'],budget_visibility:'todos',budget_user_id:null,branch_required:false,expected_revision:revision,reason:'Chat CA240 SINTÉTICO'});
  assert.equal(policy.status,200,JSON.stringify(policy.body));
  const dentist=(await owner.query('SELECT requesting_dentist_id FROM order_header_versions WHERE laboratory_id=$1 AND order_id=$2 AND header_revision=1',[config.labId,order.orderId])).rows[0].requesting_dentist_id;
  const clinicUser=randomUUID(),clinicContext=randomUUID(),coordinatorContext=randomUUID();
  await owner.query('INSERT INTO users(laboratory_id,id,display_name) VALUES($1,$2,$3)',[config.labId,clinicUser,'Dentista CA240 SINTÉTICO']);
  await owner.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,dentist_id) VALUES($1,$2,$3,'clinic_dentist',$4,$5)",[config.labId,clinicContext,clinicUser,order.customerId,dentist]);
  await owner.query("INSERT INTO order_context_grants(laboratory_id,context_id,permission) VALUES($1,$2,'orders.read')",[config.labId,clinicContext]);
  await owner.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,capture_duty) VALUES($1,$2,$3,'lab_staff',$4,'reception')",[config.labId,coordinatorContext,USERS.coordinador,order.customerId]);
  await owner.query("INSERT INTO order_context_grants(laboratory_id,context_id,permission) VALUES($1,$2,'orders.read')",[config.labId,coordinatorContext]);
  await owner.query("INSERT INTO order_context_grants(laboratory_id,context_id,permission) VALUES($1,$2,'orders.create')",[config.labId,coordinatorContext]);
  const clinic=await sesion(clinicUser),messageText=`Texto PRIVADO CA240 ${randomUUID()}`;
  const path=`/api/v1/captura/ordenes/${order.orderId}/mensajes`;
  const sent=await http.post(clinic,path,{context_id:clinicContext,text:messageText},{extraHeaders:{'x-order-context':clinicContext}});
  assert.equal(sent.status,201,JSON.stringify(sent.body));
  const unread=async who=>{const r=await http.get(who,path);assert.equal(r.status,200,JSON.stringify(r.body));return r.body.unread_count;};
  assert.equal(await unread(coordinator),1);assert.equal(await unread(admin),1);
  const notice=await http.get(coordinator,'/api/v1/avisos');assert.equal(notice.status,200);
  const chatNotice=notice.body.items.find(item=>item.entity_id===order.orderId&&item.kind==='captura.mensaje_laboratorio');
  assert.ok(chatNotice);assert.ok(chatNotice.title.includes((await owner.query('SELECT folio FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',[config.labId,order.orderId])).rows[0].folio));
  assert.match(chatNotice.body,/Dentista CA240 SINTÉTICO/);assert.ok(!JSON.stringify(chatNotice).includes(messageText));
  browser=await chromium.launch();first=await entrar(browser,'coordinador',order.orderId,coordinatorContext);
  const errors=[];first.page.on('pageerror',e=>errors.push(e.message));
  assert.equal(await unread(coordinator),1,'la carga inicial no marca lectura');
  const chat=first.page.getByRole('region',{name:'Chat de la orden'});
  const mark=first.page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname===`${path}/lectura`);
  await chat.getByText('Abrir chat de la orden',{exact:true}).click();
  assert.equal((await mark).status(),200);
  await chat.getByText(messageText,{exact:true}).waitFor();
  await chat.getByText('0 mensaje(s) sin leer por esta persona.').waitFor();
  assert.equal(await unread(coordinator),0);assert.equal(await unread(admin),1);
  second=await entrar(browser,'admin-lab',order.orderId,order.adminContext);
  second.page.on('pageerror',e=>errors.push(e.message));
  assert.equal(await unread(admin),1,'entrar a la orden sin abrir chat no marca lectura');
  const otherChat=second.page.getByRole('region',{name:'Chat de la orden'});
  const otherMark=second.page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname===`${path}/lectura`);
  await otherChat.getByText('Abrir chat de la orden',{exact:true}).click();assert.equal((await otherMark).status(),200);
  await otherChat.getByText(messageText,{exact:true}).waitFor();
  assert.equal(await unread(admin),0);
  assert.deepEqual(errors,[]);
 }finally{await first?.context.close();await second?.context.close();await browser?.close();await app?.close();await owner.end();}
});
