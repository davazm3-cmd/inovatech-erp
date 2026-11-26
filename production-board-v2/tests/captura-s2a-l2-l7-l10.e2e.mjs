import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {chromium} from 'playwright';
import pg from 'pg';
import {cargarConfig,ownerDb,LAB_ID} from '../apps/api/src/config.js';

const env=process.env;
if(!/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(env.ERP_DB_NAME??'')||!/^302[1-9]$/.test(env.ERP_WEB_PORT??'')||!/^312[1-9]$/.test(env.ERP_API_PORT??''))throw new Error('S2-A L7/L8 navegador exige arnés aislado');
const base=`http://127.0.0.1:${env.ERP_WEB_PORT}`;
const users={admin:'a0000000-0000-4000-8000-000000000001',coordinador:'a0000000-0000-4000-8000-000000000002',recepcion:'a0000000-0000-4000-8000-000000000009',tecnico:'a0000000-0000-4000-8000-000000000003'};
async function setup(db){
 const prior=spawnSync(process.execPath,['apps/api/test-erp/captura-incorporacion-circuito.test.js'],{cwd:process.cwd(),env:process.env,encoding:'utf8',timeout:180000});
 assert.equal(prior.status,0,`${prior.stderr}\n${prior.stdout.slice(-2000)}`);
 const order=(await db.query(`SELECT o.id,o.customer_id,w.id AS work_id FROM orders o JOIN order_admin a ON(a.laboratory_id,a.order_id)=(o.laboratory_id,o.id)
  JOIN order_header_versions h ON(h.laboratory_id,h.order_id,h.header_revision)=(o.laboratory_id,o.id,o.header_revision)
  JOIN works w ON(w.laboratory_id,w.order_id)=(o.laboratory_id,o.id)
  WHERE o.laboratory_id=$1 AND h.patient_reference LIKE 'Circuito SINTÉTICO %' AND a.approved_at IS NOT NULL AND a.frozen_at IS NULL
  AND a.cancelled_at IS NULL AND a.delivered_at IS NULL AND w.retired_at IS NULL ORDER BY o.created_at DESC LIMIT 1`,[LAB_ID])).rows[0];assert.ok(order);
 const frozen=(await db.query(`SELECT o.id FROM orders o JOIN order_admin a ON(a.laboratory_id,a.order_id)=(o.laboratory_id,o.id)
  JOIN production_units u ON(u.laboratory_id,u.order_id)=(o.laboratory_id,o.id)
  WHERE o.laboratory_id=$1 AND o.customer_id=$2 AND a.frozen_at IS NOT NULL AND a.cancelled_at IS NULL
  AND a.delivered_at IS NULL AND u.status='en_flujo' ORDER BY o.created_at DESC LIMIT 1`,[LAB_ID,order.customer_id])).rows[0];assert.ok(frozen);
 const contexts={},c=await db.connect();try{await c.query('BEGIN');for(const [role,user] of Object.entries(users)){
  const id=randomUUID();contexts[role]=id;
  await c.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,capture_duty)VALUES($1,$2,$3,'lab_staff',$4,'reception')",[LAB_ID,id,user,order.customer_id]);
  await c.query("INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,'orders.read')",[LAB_ID,id]);
 }await c.query('COMMIT');}catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
 return {orderId:order.id,frozenId:frozen.id,workId:order.work_id,contexts};
}
async function login(browser,role){
 const context=await browser.newContext(),page=await context.newPage(),errors=[];page.on('pageerror',error=>errors.push(error.message));
 await page.goto(`${base}/captura/ordenes`);await page.getByRole('button',{name:'Iniciar sesión',exact:true}).click();await page.waitForURL(url=>url.port===String(env.ERP_OIDC_PORT));
 await page.locator('#username').fill(role==='admin'?'admin-lab':role);await page.locator('#password').fill('Sintetico-local-123!');await page.locator('#kc-login').click();await page.waitForURL(url=>url.toString().startsWith(base));
 return {context,page,errors};
}
test('S2-A L7/L8: acciones y ayuda visibles solo con permiso; cambios por pantalla persisten',{timeout:180000},async()=>{
 const db=new pg.Pool(ownerDb(cargarConfig()));let browser;
 try{
  const {orderId,frozenId,contexts,workId}=await setup(db);browser=await chromium.launch();
  for(const role of ['recepcion','coordinador','admin','tecnico']){
   const actor=await login(browser,role);
   try{
    await actor.page.goto(`${base}/captura/ordenes/${orderId}?context=${contexts[role]}`);
    await actor.page.getByRole('heading',{name:'Producción, cancelar o reabrir'}).waitFor();
    const panel=actor.page.getByRole('region',{name:'Ajustes administrativos de la orden'});
    if(role==='tecnico'){assert.equal(await panel.count(),0);continue;}
    await panel.waitFor();
    const selector=panel.getByRole('combobox',{name:'Dato'});
    // Un solo laboratorio: el ajuste de sede no se ofrece (David, 2026-11-13).
    for(const label of ['Fecha compromiso','Prioridad','Recepción o fecha deseada'])assert.ok((await selector.locator('option').allTextContents()).includes(label),`${role}: ${label}`);
    assert.ok(!(await selector.locator('option').allTextContents()).includes('Sede'),`${role}: sin sede`);
    if(role==='recepcion'){
     await selector.selectOption('compromiso');await panel.getByRole('combobox',{name:'Trabajo'}).selectOption(workId);
     const current=(await db.query('SELECT committed_due_date::text FROM work_admin WHERE laboratory_id=$1 AND work_id=$2',[LAB_ID,workId])).rows[0].committed_due_date;
     const next=(await db.query('SELECT ($1::date+1)::text AS date',[current])).rows[0].date;
     await panel.getByRole('textbox',{name:'Nueva fecha compromiso'}).fill(next);
     await panel.getByRole('combobox',{name:'Motivo del sistema'}).selectOption('otro');
     await panel.getByRole('textbox',{name:'Explicación'}).fill('Cambio por pantalla SINTÉTICO');
     await panel.getByRole('button',{name:'Guardar ajuste administrativo'}).click();
     await actor.page.waitForFunction(()=>document.querySelector('section[aria-label="Ajustes administrativos de la orden"] select')?.value==='');
     const actual=(await db.query('SELECT committed_due_date::text FROM work_admin WHERE laboratory_id=$1 AND work_id=$2',[LAB_ID,workId])).rows[0].committed_due_date;
     assert.equal(actual,next,JSON.stringify(await panel.getByRole('alert').allTextContents()));
    }
    if(role==='coordinador'){
     await selector.selectOption('fechas');await panel.getByRole('textbox',{name:'Fecha deseada'}).fill('2030-01-01');
     await panel.getByRole('textbox',{name:'Explicación'}).fill('Fecha por pantalla SINTÉTICA');
     const before=(await db.query('SELECT header_revision FROM orders WHERE laboratory_id=$1 AND id=$2',[LAB_ID,orderId])).rows[0].header_revision;
     await panel.getByRole('button',{name:'Guardar ajuste administrativo'}).click();
     await actor.page.waitForFunction(()=>document.querySelector('section[aria-label="Ajustes administrativos de la orden"] select')?.value==='');
     const after=(await db.query('SELECT header_revision FROM orders WHERE laboratory_id=$1 AND id=$2',[LAB_ID,orderId])).rows[0].header_revision;
     assert.equal(BigInt(after),BigInt(before)+1n,JSON.stringify(await panel.getByRole('alert').allTextContents()));
     await actor.page.goto(`${base}/captura/ordenes/${frozenId}?context=${contexts[role]}`);
     const productive=actor.page.getByRole('region',{name:'Ajustes administrativos de la orden'});await productive.waitFor();
     await productive.getByRole('combobox',{name:'Dato'}).selectOption('fechas');
     await productive.getByRole('textbox',{name:'Fecha deseada'}).fill('2030-01-02');
     await productive.getByRole('textbox',{name:'Explicación'}).fill('Fecha productiva por pantalla SINTÉTICA');
     const frozenBefore=(await db.query('SELECT header_revision FROM orders WHERE laboratory_id=$1 AND id=$2',[LAB_ID,frozenId])).rows[0].header_revision;
     await productive.getByRole('button',{name:'Guardar ajuste administrativo'}).click();
     await actor.page.waitForFunction(()=>document.querySelector('section[aria-label="Ajustes administrativos de la orden"] select')?.value==='');
     const frozenAfter=(await db.query('SELECT header_revision FROM orders WHERE laboratory_id=$1 AND id=$2',[LAB_ID,frozenId])).rows[0].header_revision;
     assert.equal(BigInt(frozenAfter),BigInt(frozenBefore)+1n,JSON.stringify(await productive.getByRole('alert').allTextContents()));
    }
    if(role==='admin'){
     await actor.page.getByText('Ayuda de captura').click();
     const help=actor.page.getByRole('navigation',{name:'Temas de captura'});
     await help.getByText('Ajustes después de aceptar').click();
     assert.match(await help.getByText('El laboratorio cambia la fecha compromiso',{exact:false}).innerText(),/gestionar o revisar órdenes/);
    }
    assert.deepEqual(actor.errors,[],`${role}: errores JavaScript`);
   }finally{await actor.context.close();}
  }
 }finally{await browser?.close();await db.end();}
});
