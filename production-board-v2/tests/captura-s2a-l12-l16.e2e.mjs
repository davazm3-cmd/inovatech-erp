import test from 'node:test';
import {EXOCAD_VISIBLE} from '../apps/web/src/components/captura/exocadUI.mjs';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {chromium} from 'playwright';
import pg from 'pg';
import {cargarConfig,ownerDb,LAB_ID} from '../apps/api/src/config.js';
import {USERS,nuevaApp,cliente,sesion} from '../apps/api/test-erp/helpers.js';

const env=process.env;
if(!/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(env.ERP_DB_NAME??'')||!/^302[1-9]$/.test(env.ERP_WEB_PORT??'')||!/^312[1-9]$/.test(env.ERP_API_PORT??'')||!env.ERP_OIDC_PORT)throw new Error('L12–L16 exige arnés aislado');
const base=`http://127.0.0.1:${env.ERP_WEB_PORT}`;

test('S2-A L12–L16: acciones y ayuda visibles según facultad y contexto',{timeout:120000},async()=>{
 const db=new pg.Pool(ownerDb(cargarConfig()));let browser,app;
 try{
  const ref=(await db.query("SELECT customer_id,dentist_id FROM customer_dentists WHERE laboratory_id=$1 AND active ORDER BY customer_id,dentist_id LIMIT 1",[LAB_ID])).rows[0];
  const order=randomUUID(),item=randomUUID(),work=randomUUID(),line=randomUUID(),proofCode=`l13-${randomUUID().slice(0,8)}`,contexts={};
  const c=await db.connect();
  try{
   await c.query('BEGIN');
   for(const [name,user,kind,create] of [['admin',USERS.admin,'lab_staff',true],['recepcion',USERS.recepcion,'lab_staff',true],['tecnico',USERS.tecnico,'lab_staff',false],['finanzas',USERS.finanzas,'lab_staff',false],['portal',USERS.logistica,'clinic_admin',false]]){
    const ctx=randomUUID();contexts[name]=ctx;
    await c.query('INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,capture_duty) VALUES($1,$2,$3,$4,$5,$6)',[LAB_ID,ctx,user,kind,ref.customer_id,create?'reception':null]);
    for(const permission of ['orders.read',...(create?['orders.create']:[])])await c.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission) VALUES($1,$2,$3)',[LAB_ID,ctx,permission]);
   }
   await c.query("INSERT INTO catalog_items(laboratory_id,id,category) VALUES($1,$2,'fija')",[LAB_ID,item]);
   await c.query("INSERT INTO catalog_item_versions(laboratory_id,item_id,version,display_name,unit,details_schema_version,synthetic,enabled,concept_class,search_key,charge_unit,material_mode,restoration_kind,business_days) VALUES($1,$2,1,'L12–L16 SINTÉTICO','pieza','sin-detalles-v1',true,true,'principal','l12l16 sintetico','pieza','no_aplica','definitiva',0)",[LAB_ID,item]);
   await c.query("INSERT INTO catalog_item_version_roles(laboratory_id,item_id,version,role,admits_normal,admits_ausente,admits_implante) VALUES($1,$2,1,'unidad',true,false,false)",[LAB_ID,item]);
   await c.query("INSERT INTO orders(laboratory_id,id,captured_by,submitted_by,submitted_at,contract_version,customer_id,capture_context_id,submitted_context_id,capture_schema) VALUES($1,$2,$3,$3,clock_timestamp(),2,$4,$5,$5,'captura-v1')",[LAB_ID,order,USERS.admin,ref.customer_id,contexts.admin]);
   await c.query("INSERT INTO order_header_versions(laboratory_id,order_id,header_revision,patient_reference,requesting_dentist_id,dentition) VALUES($1,$2,1,'Paciente acciones L12–L16 SINTÉTICO',$3,'adulta')",[LAB_ID,order,ref.dentist_id]);
   await c.query('INSERT INTO works(laboratory_id,id,order_id,position) VALUES($1,$2,$3,1)',[LAB_ID,work,order]);
   await c.query("INSERT INTO work_versions(laboratory_id,work_id,work_revision,catalog_item_id,catalog_item_version,quantity,unit,details_schema_version,details) VALUES($1,$2,1,$3,1,1,'pieza','sin-detalles-v1','{}')",[LAB_ID,work,item]);
   await c.query("INSERT INTO work_lines(laboratory_id,order_id,header_revision,work_id,work_revision,line_no,line_key,catalog_item_id,catalog_item_version,arch) VALUES($1,$2,1,$3,1,1,$4,$5,1,'superior')",[LAB_ID,order,work,line,item]);
   await c.query("INSERT INTO work_line_teeth(laboratory_id,work_id,work_revision,line_no,tooth,role) VALUES($1,$2,1,1,11,'unidad')",[LAB_ID,work]);
   await c.query("INSERT INTO order_sent_items(laboratory_id,order_id,header_revision,item_no,kind,label,other_text) VALUES($1,$2,1,1,'otro','Otro','Modelo SINTÉTICO')",[LAB_ID,order]);
   await c.query("INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,attributes) VALUES($1,$2,'pruebas',$3,'Ensayo SINTÉTICO',$4)",[LAB_ID,randomUUID(),proofCode,JSON.stringify({tipos_trabajo:['fija']})]);
   await c.query('COMMIT');
  }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
  app=await nuevaApp({dispatcher:false});const http=cliente(app),adminSession=await sesion('admin');
  const policyRevision=(await db.query('SELECT revision::text FROM customer_portal_settings WHERE laboratory_id=$1 AND customer_id=$2',[LAB_ID,ref.customer_id])).rows[0]?.revision??'0';
  const policy=await http.post(adminSession,`/api/v1/captura/clientes/${ref.customer_id}/politicas`,{who_creates_orders:'ambos',visibility:['ordenes'],branch_required:false,expected_revision:policyRevision,reason:'Política L12–L16 SINTÉTICA'});
  assert.equal(policy.status,200,JSON.stringify(policy.body));
  const made=await http.post(adminSession,`/api/v1/captura/ordenes/${order}/pruebas`,{context_id:contexts.admin,kind:'catalogo',proof_code:proofCode,work_id:work});
  assert.equal(made.status,201,JSON.stringify(made.body));
  browser=await chromium.launch();
  for(const [name,username] of [['admin','admin-lab'],['recepcion','recepcion'],['tecnico','tecnico'],['finanzas','finanzas'],['portal','logistica']]){
   const session=await browser.newContext(),page=await session.newPage();page.setDefaultTimeout(15000);const errors=[];page.on('pageerror',e=>errors.push(e.message));
   try{
    await page.goto(`${base}/captura/ordenes`);
    await page.getByRole('button',{name:'Iniciar sesión',exact:true}).click();
    await page.waitForURL(u=>u.port===String(env.ERP_OIDC_PORT));
    await page.locator('#username').fill(username);await page.locator('#password').fill('Sintetico-local-123!');await page.locator('#kc-login').click();
    await page.waitForURL(u=>u.toString().startsWith(base));
    const detailResponse=page.waitForResponse(response=>new URL(response.url()).pathname===`/api/v1/captura/ordenes/${order}`&&response.request().method()==='GET');
    await page.goto(`${base}/captura/ordenes/${order}?context=${contexts[name]}`);
    const detail=await detailResponse;assert.equal(detail.status(),200,`${name}: ${await detail.text()}`);
    await page.waitForFunction(()=>Array.from(document.querySelectorAll('textarea')).some(input=>input.value==='Paciente acciones L12–L16 SINTÉTICO'));
    await page.getByRole('region',{name:'Archivos y escaneos'}).waitFor();
    await page.getByText('Pruebas de los trabajos').waitFor();
    const repeat=page.getByRole('region',{name:'Repetición de la orden'}),exportPanel=page.getByRole('region',{name:'Exportación a exocad'}),notes=page.getByRole('region',{name:'Notas internas'}),files=page.getByRole('region',{name:'Archivos y escaneos'});
    // David, 2026-11-19: «Crear repetición» solo aparece con trabajos entregados que se pueden repetir. Esta orden no tiene
    // ninguno, así que nadie lo ve; la regla de permiso (crear y contexto de captura) la cubre captura-ca015-l12-ui.test.mjs.
    assert.equal(await repeat.count(),0,`${name}: L12`);
    assert.equal(await exportPanel.count(),EXOCAD_VISIBLE&&name==='admin'?1:0,`${name}: L16 (con EXOCAD_VISIBLE=false nadie ve el panel)`);
    assert.equal(await notes.count(),name==='portal'?0:1,`${name}: L15`);
    assert.equal(await files.getByLabel('Elegir archivos').count(),['admin','recepcion','tecnico'].includes(name)?1:0,`${name}: L14 subida`);
    if(name==='admin'){
     await page.getByText('Ayuda de captura').click();const help=page.getByRole('navigation',{name:'Temas de captura'});
     await help.getByText('Repetir trabajos entregados').click();assert.match(await help.innerText(),/contexto de recepción habilitado/);
     await help.getByText('Pruebas y respuestas').click();assert.match(await help.innerText(),/portal activo/);
     await help.getByText('Archivos y privacidad').click();assert.match(await help.innerText(),/retirar y restaurar exigen gestión/);
     await help.getByText('Notas internas del laboratorio').click();assert.match(await help.innerText(),/permiso de gestión, producción o calidad/);
     assert.equal(await help.getByText('Exportación a exocad').count(),EXOCAD_VISIBLE?1:0,'el tema de ayuda de exocad sigue al interruptor');
     if(EXOCAD_VISIBLE){await help.getByText('Exportación a exocad').click();assert.match(await help.innerText(),/permiso de exportación/);}
     // David, 2026-12-08: la impresión es un solo botón. Al pulsarlo se registra la impresión (rastro) y se abre el documento.
     const print=page.getByRole('region',{name:'Impresión clínica'});
     assert.equal(await print.getByRole('button',{name:/Consultar hoja|Registrar impresión|Registrar descarga/}).count(),0,'sin los tres botones anteriores');
     assert.equal(await print.getByRole('button').count(),1);
     const antes=(await db.query("SELECT count(*)::int n FROM order_output_log WHERE laboratory_id=$1 AND order_id=$2 AND kind='impresion'",[LAB_ID,order])).rows[0].n;
     const [popup]=await Promise.all([page.waitForEvent('popup'),print.getByRole('button',{name:'Imprimir orden',exact:true}).click()]);
     await popup.waitForFunction(()=>document.body?.innerText.includes('Hoja de producción'));
     const despues=(await db.query("SELECT count(*)::int n FROM order_output_log WHERE laboratory_id=$1 AND order_id=$2 AND kind='impresion'",[LAB_ID,order])).rows[0].n;
     assert.equal(despues,antes+1,'Imprimir orden registra la impresión');
    }
    assert.deepEqual(errors,[],`${name}: sin error JS`);
   }finally{await session.close();}
  }
 }finally{await browser?.close();await app?.close();await db.end();}
});
