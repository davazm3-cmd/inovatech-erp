import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {chromium} from 'playwright';
import pg from 'pg';
import {cargarConfig,ownerDb,LAB_ID} from '../apps/api/src/config.js';

const env=process.env;
if(!/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(env.ERP_DB_NAME??'')||!/^302[1-9]$/.test(env.ERP_WEB_PORT??'')||!/^312[1-9]$/.test(env.ERP_API_PORT??''))throw new Error('Exige arnés aislado');
const base=`http://127.0.0.1:${env.ERP_WEB_PORT}`;
const query=(db,sql,args)=>db.query(sql,args).then(r=>r.rows);

async function seed(db){
 const run=spawnSync(process.execPath,['apps/api/test-erp/captura-s2a-p1-p5.test.js'],{cwd:process.cwd(),env:{...process.env,S2A_KEEP_SETTINGS:'1'},encoding:'utf8',timeout:180000});
 assert.equal(run.status,0,`${run.stderr}\n${run.stdout.slice(-3500)}`);
 await db.query("INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,attributes)VALUES($1,$2,'motivos_cancelacion','s2a-p6-browser','Retiro P6 SINTÉTICO',$3)ON CONFLICT(laboratory_id,catalog_key,code)DO NOTHING",[LAB_ID,randomUUID(),JSON.stringify({exige_orden_relacionada:false})]);
 // Otras pruebas de la misma corrida (CA-174, CA-239, P1–P5) ejecutan la misma siembra: se toman las órdenes de esta.
 const rows=await query(db,`SELECT DISTINCT ON (left(h.patient_reference,5)) o.id,ctx.id AS context_id,h.patient_reference
  FROM orders o JOIN order_contexts ctx ON(ctx.laboratory_id,ctx.id)=(o.laboratory_id,o.capture_context_id)
  JOIN order_header_versions h ON(h.laboratory_id,h.order_id,h.header_revision)=(o.laboratory_id,o.id,o.header_revision)
  WHERE o.laboratory_id=$1 AND ctx.kind='clinic_admin' AND
  (h.patient_reference LIKE 'Paciente P1–P5 clinic_admin SINTÉTICO' OR h.patient_reference LIKE 'P2-P3 clinic_admin % SINTÉTICO')
  ORDER BY left(h.patient_reference,5),o.created_at DESC`,[LAB_ID]);
 assert.equal(rows.length,2);return{sent:rows.find(r=>r.patient_reference.startsWith('Paciente')),accepted:rows.find(r=>r.patient_reference.startsWith('P2-P3'))};
}
async function login(browser){const context=await browser.newContext(),page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(`${base}/captura/ordenes`);await page.getByRole('button',{name:'Iniciar sesión',exact:true}).click();await page.waitForURL(url=>url.port===String(env.ERP_OIDC_PORT));
 await page.locator('#username').fill('admin-lab');await page.locator('#password').fill('Sintetico-local-123!');await page.locator('#kc-login').click();await page.waitForURL(url=>url.toString().startsWith(base));return{context,page,errors};}

test('S2-A P6/P9: retiro enviado y adjunto ligado a solicitud aceptada en navegador y guía',{timeout:240000},async()=>{
 const db=new pg.Pool(ownerDb(cargarConfig()));let browser,logged;
 try{
  const {sent,accepted}=await seed(db);browser=await chromium.launch();logged=await login(browser);const page=logged.page;
  await page.goto(`${base}/captura/ordenes/${sent.id}?context=${sent.context_id}`);
  await page.locator(`[data-order-id="${sent.id}"]`).waitFor({state:'attached'});
  const state=page.getByRole('region',{name:'Producción, cancelar o reabrir la orden'});
  await state.getByLabel('Acción').selectOption('cancelar');
  await state.getByLabel('Motivo').selectOption('s2a-p6-browser');
  await state.getByLabel('Explicación').fill('Retiro P6 desde navegador SINTÉTICO');
  await state.getByRole('button',{name:'Confirmar cancelar orden'}).click();
  await state.getByText(/^Cancelar la orden .+ Dejará de contar para finanzas y su desglose quedará en la historia\. Un administrador puede descancelarla mientras no esté terminada\./).waitFor();
  assert.ok(!/no se puede deshacer/i.test(await state.innerText()));
  await state.getByRole('button',{name:'Sí, cancelar la orden'}).click();
  let cancelled=null;for(let i=0;i<30;i++){cancelled=(await query(db,'SELECT cancelled_at FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',[LAB_ID,sent.id]))[0].cancelled_at;if(cancelled)break;await page.waitForTimeout(200);}
  assert.ok(cancelled,await state.innerText());
  await page.goto(`${base}/captura/ordenes/${accepted.id}?context=${accepted.context_id}`);
  await page.locator(`[data-order-id="${accepted.id}"]`).waitFor({state:'attached'});
  const panel=page.locator('section[data-help-id="captura.solicitudes-cambio"]');
  await panel.getByRole('textbox',{name:'Motivo'}).fill('Archivo posterior P9 SINTÉTICO');
  await panel.getByRole('button',{name:'Registrar solicitud'}).click();
  await panel.getByRole('heading',{name:/Cambio solicitado · Abierta/}).waitFor();
  const request=(await query(db,"SELECT id FROM order_change_requests WHERE laboratory_id=$1 AND order_id=$2 AND reason='Archivo posterior P9 SINTÉTICO'",[LAB_ID,accepted.id]))[0];assert.ok(request);
  const upload=panel.getByRole('group',{name:'Archivos de la solicitud de cambio'});
  await upload.getByLabel('Archivo para esta solicitud').setInputFiles({name:'P9-navegador.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.4\nSINTÉTICO\n%%EOF')});
  await upload.getByRole('button',{name:'Adjuntar a esta solicitud'}).click();
  await upload.getByText(/P9-navegador.pdf/).waitFor();
  const linked=await query(db,'SELECT a.file_name FROM order_change_request_attachments l JOIN attachments a ON(a.laboratory_id,a.id)=(l.laboratory_id,l.attachment_id) WHERE l.laboratory_id=$1 AND l.request_id=$2',[LAB_ID,request.id]);assert.equal(linked.length,1);assert.equal(linked[0].file_name,'P9-navegador.pdf');
  await page.getByText('Ayuda de captura').click();const help=page.getByRole('navigation',{name:'Temas de captura'});
  await help.getByText('Solicitar cambios después de la aceptación').click();assert.match(await help.innerText(),/archivos compartidos únicamente dentro de una solicitud de cambio abierta/);
  await help.getByText('Archivos y privacidad').click();assert.match(await help.innerText(),/70 MiB o el límite menor configurado/);
  await help.getByText('Cancelación, corrección y producción').click();assert.match(await help.innerText(),/portal retira su pedido enviado con motivo/);
  assert.deepEqual(logged.errors,[]);
 }finally{await logged?.context.close();await browser?.close();await db.end();}
});
