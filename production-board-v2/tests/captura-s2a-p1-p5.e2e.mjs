import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {chromium} from 'playwright';
import pg from 'pg';
import {cargarConfig,ownerDb,LAB_ID} from '../apps/api/src/config.js';
const env=process.env;
if(!/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(env.ERP_DB_NAME??'')||!/^302[1-9]$/.test(env.ERP_WEB_PORT??'')||!/^312[1-9]$/.test(env.ERP_API_PORT??''))throw new Error('Exige arnés aislado de base y navegador');
const base=`http://127.0.0.1:${env.ERP_WEB_PORT}`,user='a0000000-0000-4000-8000-000000000001';
async function setup(db){const prior=spawnSync(process.execPath,['apps/api/test-erp/captura-s2a-p1-p5.test.js'],
 {cwd:process.cwd(),env:{...process.env,S2A_KEEP_SETTINGS:'1'},encoding:'utf8',timeout:180000});
 assert.equal(prior.status,0,`${prior.stderr}\n${prior.stdout.slice(-2500)}`);
 // Otras pruebas de la misma corrida (CA-174, CA-239, P6–P9) ejecutan la misma siembra: se toman las órdenes más recientes.
 const rows=(await db.query(`SELECT DISTINCT ON (ctx.kind,left(h.patient_reference,5)) o.id,ctx.id AS context_id,ctx.kind,o.customer_id,h.patient_reference,o.revision::text,a.revision::text AS admin_revision
  FROM orders o JOIN order_contexts ctx ON(ctx.laboratory_id,ctx.id)=(o.laboratory_id,o.capture_context_id)
  JOIN order_header_versions h ON(h.laboratory_id,h.order_id,h.header_revision)=(o.laboratory_id,o.id,o.header_revision)
  JOIN order_admin a ON(a.laboratory_id,a.order_id)=(o.laboratory_id,o.id)
  WHERE o.laboratory_id=$1 AND (h.patient_reference LIKE 'P2-P3 % SINTÉTICO' OR h.patient_reference LIKE 'Paciente P1–P5 % SINTÉTICO') ORDER BY ctx.kind,left(h.patient_reference,5),o.created_at DESC`,[LAB_ID])).rows;
 assert.equal(rows.length,8);return rows;
}
async function login(browser){const context=await browser.newContext(),page=await context.newPage(),errors=[];page.on('pageerror',error=>errors.push(error.message));
 await page.goto(`${base}/captura/ordenes`);await page.getByRole('button',{name:'Iniciar sesión',exact:true}).click();await page.waitForURL(url=>url.port===String(env.ERP_OIDC_PORT));
 await page.locator('#username').fill('admin-lab');await page.locator('#password').fill('Sintetico-local-123!');await page.locator('#kc-login').click();await page.waitForURL(url=>url.toString().startsWith(base));return{context,page,errors};}
async function post(page,path,body){const auth=await(await page.request.get(`${base}/api/v1/session`)).json();return page.request.post(`${base}/api/v1${path}`,{
 data:body,headers:{'x-csrf-token':auth.csrf_token,'idempotency-key':randomUUID(),'x-order-context':body.context_id,Origin:base}});}
test('S2-A P1–P5 navegador: cuatro contextos muestran borrador, urgencia, devolución y ayuda sin filtrar orden ajena',{timeout:180000},async()=>{
 const db=new pg.Pool(ownerDb(cargarConfig()));let browser,logged;
 try{const rows=await setup(db);browser=await chromium.launch();logged=await login(browser);const page=logged.page;
  for(const row of rows.filter(row=>row.patient_reference.startsWith('P2-P3'))){
   await page.goto(`${base}/captura/ordenes/${row.id}?context=${row.context_id}`);
   await page.locator(`[data-order-id="${row.id}"]`).waitFor({state:'attached'});
   assert.equal(await page.getByRole('textbox',{name:/Nombre o referencia del paciente/}).inputValue(),row.patient_reference);
   assert.equal(await page.getByRole('checkbox',{name:'Urgente'}).first().isChecked(),true,row.kind);
   const esLab=['lab_staff','lab_admin','technician'].includes(row.kind);
   if(esLab)assert.ok(await page.getByLabel('Fecha deseada',{exact:true}).inputValue(),row.kind);
   else assert.equal(await page.getByLabel('Fecha deseada',{exact:true}).count(),0,row.kind);
   const porTrabajo=page.getByRole('button',{name:'Fecha deseada por trabajo'});
   if(!esLab)assert.equal(await porTrabajo.count(),0,row.kind);
   if(await porTrabajo.count()){await porTrabajo.click();assert.ok(await page.getByRole('dialog',{name:'Fecha deseada por trabajo'}).getByLabel('Trabajo 1',{exact:true}).inputValue(),row.kind);}
   const panel=page.locator('section[data-help-id="captura.solicitudes-cambio"]');
   await panel.getByRole('button',{name:'Registrar solicitud'}).waitFor();
   await page.getByText('Ayuda de captura').click();const orderHelp=page.getByRole('navigation',{name:'Temas de captura'});
   await orderHelp.getByText('Solicitar cambios después de la aceptación').click();assert.match(await orderHelp.innerText(),/solicitud conserva su motivo/);
   await orderHelp.getByText('Las tres fechas y la urgencia').click();assert.match(await orderHelp.innerText(),/urgencia se marca aparte/);
   const before=(await db.query('SELECT count(*)::int AS n FROM order_change_requests WHERE laboratory_id=$1 AND order_id=$2',[LAB_ID,row.id])).rows[0].n;
   await panel.getByRole('textbox',{name:'Motivo'}).fill(`Cambio portal ${row.kind} SINTÉTICO`);
   await panel.getByRole('button',{name:'Registrar solicitud'}).click();
   await panel.getByRole('heading',{name:/Cambio solicitado · Abierta/}).waitFor();
   assert.equal((await db.query('SELECT count(*)::int AS n FROM order_change_requests WHERE laboratory_id=$1 AND order_id=$2',[LAB_ID,row.id])).rows[0].n,before+1);
   const submitted=rows.find(item=>item.kind===row.kind&&item.patient_reference.startsWith('Paciente P1–P5'));assert.ok(submitted);
   await page.goto(`${base}/captura/ordenes/${submitted.id}?context=${submitted.context_id}`);
   await page.locator(`[data-order-id="${submitted.id}"]`).waitFor({state:'attached'});
   const lab=(await db.query("SELECT id FROM order_contexts WHERE laboratory_id=$1 AND user_id=$2 AND kind='lab_staff' AND customer_id=$3 AND capture_duty='reception' ORDER BY id DESC LIMIT 1",[LAB_ID,user,row.customer_id])).rows[0];assert.ok(lab,row.kind);
   const returned=await post(page,`/captura/ordenes/${submitted.id}/devolucion`,{context_id:lab.id,expected_revision:submitted.admin_revision,expected_order_revision:submitted.revision,observations:`Devolución navegador ${row.kind} SINTÉTICA`});
   assert.equal(returned.status(),200,`${row.kind}: ${await returned.text()}`);
   await page.reload();await page.getByRole('heading',{name:'Devuelta para corrección'}).waitFor();
   const editor=page.getByRole('region',{name:'Editar pedido público'});await editor.getByRole('button',{name:'Preparar cambios del pedido'}).waitFor();
   await page.getByText('Ayuda de captura').click();const help=page.getByRole('navigation',{name:'Temas de captura'});
   await help.getByText('Capturar y guardar un borrador').click();assert.match(await help.innerText(),/dentista solicitante|borrador privado/);
   await db.query("DELETE FROM order_context_grants WHERE laboratory_id=$1 AND context_id=$2 AND permission='orders.read'",[LAB_ID,submitted.context_id]);
   await page.reload();await page.getByRole('heading',{name:'Captura de orden'}).waitFor();
   assert.notEqual(await page.getByRole('textbox',{name:/Nombre o referencia del paciente/}).inputValue().catch(()=>''),submitted.patient_reference,`${row.kind}: no debe mostrar datos revocados`);
   await db.query("INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,'orders.read')",[LAB_ID,submitted.context_id]);
  }
  assert.deepEqual(logged.errors,[]);
 }finally{await logged?.context.close();await browser?.close();await db.end();}
});
