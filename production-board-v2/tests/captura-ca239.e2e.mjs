import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {chromium} from 'playwright';
import pg from 'pg';
import {cargarConfig,ownerDb,LAB_ID} from '../apps/api/src/config.js';

const env=process.env;
if(!/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(env.ERP_DB_NAME??'')||!/^302[1-9]$/.test(env.ERP_WEB_PORT??'')||!/^312[1-9]$/.test(env.ERP_API_PORT??''))throw new Error('Exige arnés aislado de base y navegador');
const base=`http://127.0.0.1:${env.ERP_WEB_PORT}`,adminUser='a0000000-0000-4000-8000-000000000001';

async function acceptedFixture(db){
 const run=spawnSync(process.execPath,['apps/api/test-erp/captura-s2a-p1-p5.test.js'],{cwd:process.cwd(),env:{...process.env,S2A_KEEP_SETTINGS:'1'},encoding:'utf8',timeout:180000});
 assert.equal(run.status,0,`${run.stderr}\n${run.stdout.slice(-3500)}`);
 const row=(await db.query(`SELECT o.id,ctx.id AS context_id FROM orders o
  JOIN order_contexts ctx ON(ctx.laboratory_id,ctx.customer_id)=(o.laboratory_id,o.customer_id)
  JOIN order_admin a ON(a.laboratory_id,a.order_id)=(o.laboratory_id,o.id)
  JOIN order_header_versions h ON(h.laboratory_id,h.order_id,h.header_revision)=(o.laboratory_id,o.id,o.header_revision)
  WHERE o.laboratory_id=$1 AND h.patient_reference LIKE 'P2-P3 clinic_admin % SINTÉTICO'
   AND a.approved_at IS NOT NULL AND ctx.user_id=$2 AND ctx.kind='lab_staff' AND ctx.capture_duty='reception'
  ORDER BY ctx.id LIMIT 1`,[LAB_ID,adminUser])).rows[0];assert.ok(row);
 return row;
}

test('CA-239 navegador: contador, límite visible, mensaje íntegro y solo alta',{timeout:180000},async()=>{
 const db=new pg.Pool(ownerDb(cargarConfig()));let browser,context;
 try{
  const fixture=await acceptedFixture(db);browser=await chromium.launch();context=await browser.newContext();const page=await context.newPage(),errors=[];
  page.on('pageerror',error=>errors.push(error.message));page.setDefaultTimeout(30000);
  await page.goto(`${base}/captura/ordenes`);await page.getByRole('button',{name:'Iniciar sesión',exact:true}).click();
  await page.waitForURL(url=>url.port===String(env.ERP_OIDC_PORT));await page.locator('#username').fill('admin-lab');
  await page.locator('#password').fill('Sintetico-local-123!');await page.locator('#kc-login').click();
  await page.waitForURL(url=>url.toString().startsWith(base));
  await page.goto(`${base}/captura/ordenes/${fixture.id}?context=${fixture.context_id}`);
  await page.locator(`[data-order-id="${fixture.id}"]`).waitFor({state:'attached'});
  const chat=page.getByRole('region',{name:'Chat de la orden'});await chat.getByText('Abrir chat de la orden',{exact:true}).click();
  const box=chat.getByRole('textbox',{name:/Mensaje/});await box.waitFor();
  assert.match(await chat.innerText(),/0 \/ 2,000 caracteres/);
  await box.fill('😀'.repeat(2001));assert.match(await chat.innerText(),/2,001 \/ 2,000 caracteres/);
  await chat.getByRole('alert').getByText('El mensaje admite hasta 2,000 caracteres; lleva 2001. Acórtalo para enviarlo.').waitFor();
  assert.equal(await chat.getByRole('button',{name:'Enviar mensaje'}).isDisabled(),true);
  const body='😀'.repeat(2000);await box.fill(body);assert.match(await chat.innerText(),/2,000 \/ 2,000 caracteres/);
  const response=page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname===`/api/v1/captura/ordenes/${fixture.id}/mensajes`);
  await chat.getByRole('button',{name:'Enviar mensaje'}).click();const sent=await response;assert.equal(sent.status(),201,await sent.text());
  const message=(await db.query('SELECT id,body,side,author_name,author_role,at FROM order_messages WHERE laboratory_id=$1 AND order_id=$2 ORDER BY seq DESC LIMIT 1',[LAB_ID,fixture.id])).rows[0];
  assert.equal(message.body,body);assert.equal(message.side,'laboratorio');
  const visible=chat.locator('li').filter({hasText:body});await visible.waitFor();
  const visibleText=await visible.innerText();assert.ok(visibleText.includes(message.author_name));
  assert.ok(visibleText.includes(message.author_role));assert.match(visibleText,/Laboratorio/);
  assert.equal(await visible.locator('time[datetime]').count(),1);
  assert.equal(await chat.getByRole('button',{name:/editar|borrar|eliminar/i}).count(),0);
  assert.deepEqual(errors,[]);
 }finally{await context?.close();await browser?.close();await db.end();}
});
