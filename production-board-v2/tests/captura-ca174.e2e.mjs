import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {chromium} from 'playwright';
import pg from 'pg';
import {cargarConfig,ownerDb,LAB_ID} from '../apps/api/src/config.js';

const env=process.env;
if(!/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(env.ERP_DB_NAME??'')||!/^302[1-9]$/.test(env.ERP_WEB_PORT??'')||!/^312[1-9]$/.test(env.ERP_API_PORT??''))throw new Error('Exige arnés aislado de base y navegador');
const base=`http://127.0.0.1:${env.ERP_WEB_PORT}`,adminUser='a0000000-0000-4000-8000-000000000001';

async function fixture(db){
 const run=spawnSync(process.execPath,['apps/api/test-erp/captura-s2a-p1-p5.test.js'],{cwd:process.cwd(),env:{...process.env,S2A_KEEP_SETTINGS:'1'},encoding:'utf8',timeout:180000});
 assert.equal(run.status,0,`${run.stderr}\n${run.stdout.slice(-3500)}`);
 const order=(await db.query(`SELECT o.id,o.customer_id,o.revision::text,ctx.id AS clinic_context
  FROM orders o JOIN order_contexts ctx ON(ctx.laboratory_id,ctx.id)=(o.laboratory_id,o.capture_context_id)
  JOIN order_header_versions h ON(h.laboratory_id,h.order_id,h.header_revision)=(o.laboratory_id,o.id,o.header_revision)
  WHERE o.laboratory_id=$1 AND h.patient_reference LIKE 'P2-P3 clinic_admin % SINTÉTICO'`,[LAB_ID])).rows[0];assert.ok(order);
 const lab=(await db.query("SELECT id FROM order_contexts WHERE laboratory_id=$1 AND user_id=$2 AND kind='lab_staff' AND customer_id=$3 AND capture_duty='reception' LIMIT 1",[LAB_ID,adminUser,order.customer_id])).rows[0];assert.ok(lab);
 return {...order,lab_context:lab.id};
}
async function login(browser){const context=await browser.newContext(),page=await context.newPage(),errors=[];page.on('pageerror',error=>errors.push(error.message));page.setDefaultTimeout(30000);
 await page.goto(`${base}/captura/ordenes`);await page.getByRole('button',{name:'Iniciar sesión',exact:true}).click();await page.waitForURL(url=>url.port===String(env.ERP_OIDC_PORT));await page.locator('#username').fill('admin-lab');await page.locator('#password').fill('Sintetico-local-123!');await page.locator('#kc-login').click();await page.waitForURL(url=>url.toString().startsWith(base));return{context,page,errors};}
async function post(page,path,body){const auth=await(await page.request.get(`${base}/api/v1/session`)).json();return page.request.post(`${base}/api/v1${path}`,{data:body,headers:{'x-csrf-token':auth.csrf_token,'idempotency-key':randomUUID(),'x-order-context':body.context_id,Origin:base}});}
const requestRows=(db,id)=>db.query('SELECT id,status,reason,requested_changes,applied_order_revision::text FROM order_change_requests WHERE laboratory_id=$1 AND order_id=$2 ORDER BY requested_at,id',[LAB_ID,id]).then(r=>r.rows);

test('CA-174 navegador: propuesta, bloqueo, retiro, aplicación y rechazo con historia',{timeout:240000},async()=>{
 const db=new pg.Pool(ownerDb(cargarConfig()));let browser,logged;
 try{const f=await fixture(db);browser=await chromium.launch();logged=await login(browser);const page=logged.page;
  const clinic=()=>page.goto(`${base}/captura/ordenes/${f.id}?context=${f.clinic_context}`),laboratory=()=>page.goto(`${base}/captura/ordenes/${f.id}?context=${f.lab_context}`);
  await clinic();await page.locator(`[data-order-id="${f.id}"]`).waitFor({state:'attached'});let panel=page.locator('section[data-help-id="captura.solicitudes-cambio"]');
  const proposalButton=panel.getByRole('button',{name:'Preparar propuesta clínica'});
  await proposalButton.waitFor().catch(async()=>{assert.fail(`No apareció la propuesta: ${await panel.textContent()}`);});
  await proposalButton.click();
  await page.getByRole('textbox',{name:/Instrucciones del trabajo 1/}).fill('Primer cambio propuesto SINTÉTICO CA174');
  assert.equal(await page.locator('.captura-barra').getByRole('button',{name:'Guardar cambios del borrador'}).isDisabled(),true);
  await panel.getByRole('textbox',{name:'Motivo',exact:true}).fill('x'.repeat(500));await panel.getByRole('button',{name:'Registrar solicitud'}).click();
  await panel.getByRole('heading',{name:'Cambio solicitado · Abierta'}).waitFor();let requests=await requestRows(db,f.id);assert.equal(requests.length,1);assert.equal(requests[0].reason.length,500);assert.equal(requests[0].requested_changes.works[0].instructions,'Primer cambio propuesto SINTÉTICO CA174');
  assert.equal((await db.query('SELECT revision::text FROM orders WHERE laboratory_id=$1 AND id=$2',[LAB_ID,f.id])).rows[0].revision,f.revision);
  const admin=(await db.query('SELECT revision::text,current_quote_revision::text FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',[LAB_ID,f.id])).rows[0];
  const blocked=await post(page,`/captura/ordenes/${f.id}/incorporacion`,{context_id:f.lab_context,expected_revision:admin.revision,expected_order_revision:f.revision,quote_revision:admin.current_quote_revision,work_ids:null});assert.equal(blocked.status(),409);assert.equal((await blocked.json()).code,'SOLICITUD_CAMBIO_ABIERTA');
  await panel.getByRole('button',{name:'Retirar mi solicitud'}).click();await panel.getByRole('heading',{name:'Cambio solicitado · Retirada'}).waitFor();
  await panel.getByRole('button',{name:'Preparar propuesta clínica'}).click();await page.getByRole('textbox',{name:/Instrucciones del trabajo 1/}).fill('Cambio aplicado SINTÉTICO CA174');
  await panel.getByRole('textbox',{name:'Motivo',exact:true}).fill('Aplicar propuesta SINTÉTICA');await panel.getByRole('button',{name:'Registrar solicitud'}).click();
  await panel.getByRole('heading',{name:'Cambio solicitado · Abierta'}).waitFor();requests=await requestRows(db,f.id);assert.equal(requests.length,2);
  await laboratory();panel=page.locator('section[data-help-id="captura.solicitudes-cambio"]');await panel.getByRole('heading',{name:'Cambio solicitado · Abierta'}).waitFor();
  const open=panel.getByRole('heading',{name:'Cambio solicitado · Abierta'}).locator('..');
  await open.getByText('Ver propuesta clínica enviada').click();await open.getByText('Cambio aplicado SINTÉTICO CA174').waitFor();
  await open.getByRole('textbox',{name:'Motivo del resultado'}).fill('Aplicación revisada SINTÉTICA');await open.getByRole('button',{name:'Aplicar mediante el circuito autorizado'}).click();
  await panel.getByRole('heading',{name:'Cambio solicitado · Aplicada'}).waitFor();requests=await requestRows(db,f.id);assert.equal(requests[1].status,'aplicada');
  const revised=(await db.query('SELECT revision::text FROM orders WHERE laboratory_id=$1 AND id=$2',[LAB_ID,f.id])).rows[0].revision;assert.equal(BigInt(revised),BigInt(f.revision)+1n);assert.equal(requests[1].applied_order_revision,revised);
  await clinic();panel=page.locator('section[data-help-id="captura.solicitudes-cambio"]');await panel.getByRole('button',{name:'Registrar solicitud'}).waitFor();await page.getByRole('textbox',{name:/Instrucciones del trabajo 1/}).inputValue().then(value=>assert.equal(value,'Cambio aplicado SINTÉTICO CA174'));
  await panel.getByRole('textbox',{name:'Motivo',exact:true}).fill('Tercer cambio SINTÉTICO');await panel.getByRole('button',{name:'Registrar solicitud'}).click();await panel.getByRole('heading',{name:'Cambio solicitado · Abierta'}).waitFor();
  await laboratory();panel=page.locator('section[data-help-id="captura.solicitudes-cambio"]');const third=panel.getByRole('heading',{name:'Cambio solicitado · Abierta'}).locator('..');await third.getByRole('textbox',{name:'Motivo del resultado'}).fill('No procede SINTÉTICO');await third.getByRole('button',{name:'Rechazar con motivo'}).click();await panel.getByRole('heading',{name:'Cambio solicitado · Rechazada'}).waitFor();
  assert.equal((await db.query('SELECT revision::text FROM orders WHERE laboratory_id=$1 AND id=$2',[LAB_ID,f.id])).rows[0].revision,revised);
  requests=await requestRows(db,f.id);assert.deepEqual(requests.map(r=>r.status),['retirada','aplicada','rechazada']);
  const notices=(await db.query('SELECT n.kind FROM capture_request_notice_contexts w JOIN notifications n ON(n.laboratory_id,n.id)=(w.laboratory_id,w.notification_id) WHERE w.laboratory_id=$1 AND w.order_id=$2 ORDER BY n.created_at,n.id',[LAB_ID,f.id])).rows.map(r=>r.kind);
  assert.deepEqual(notices,['captura.solicitud_cambio_retirada','captura.solicitud_cambio_aplicada','captura.solicitud_cambio_rechazada']);assert.deepEqual(logged.errors,[]);
 }finally{await logged?.context.close();await browser?.close();await db.end();}
});
