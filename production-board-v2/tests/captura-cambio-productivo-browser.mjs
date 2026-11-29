// ORD-02: Captura → Producción con API/web del arnés y datos sintéticos propios.
import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {chromium} from 'playwright';
import {cargarConfig,ownerDb,LAB_ID} from '../apps/api/src/config.js';
import {capturarConfiguracion,restaurarConfiguracion,instalarCalendarioSintetico} from '../apps/api/test-erp/captura-configuracion-fixture.js';

import {BUSCAR_TABLERO} from './_produccion.mjs';
const env=process.env,DB=env.ERP_DB_NAME??'';
if(!/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(DB)||!/^302[1-9]$/.test(env.ERP_WEB_PORT??''))
 throw new Error('ORD-02 navegador exige base y web del arnés aislado.');
const base=`http://127.0.0.1:${env.ERP_WEB_PORT}`,config={...cargarConfig(),labId:LAB_ID};
const owner=new pg.Pool(ownerDb(config));
const ADMIN='a0000000-0000-4000-8000-000000000001';
let browser,browserContext,page,order,savedSettings=[];
const q=async(sql,params=[])=> (await owner.query(sql,params)).rows;
const command=async(path,body)=>page.evaluate(async({path,body})=>{
 const session=await(await fetch('/api/v1/session')).json();
 const response=await fetch(`/api/v1${path}`,{method:'POST',headers:{'Content-Type':'application/json',
  'X-CSRF-Token':session.csrf_token,'Idempotency-Key':crypto.randomUUID(),'X-Order-Context':body.context_id},body:JSON.stringify(body)});
 return {status:response.status,body:await response.json()};
},{path,body});
const getOrder=async(id,contextId)=>page.evaluate(async({id,contextId})=>{
 const r=await fetch(`/api/v1/captura/ordenes/${id}`,{headers:{'X-Order-Context':contextId}});
 return {status:r.status,body:await r.json()};
},{id,contextId});
const ok=(result,status=200)=>{assert.equal(result.status,status,JSON.stringify(result.body));return result.body;};

async function prepareOrder(){
 savedSettings=await capturarConfiguracion(owner,config.labId,['comercial.precios','clientes.estados','finanzas.credito','ordenes.duplicados']);
 // Aceptar propone la fecha compromiso y exige calendario laboral, que no trae valor de fábrica (S42, DEC-CAP-53).
 await instalarCalendarioSintetico(owner,config.labId,ADMIN);
 const source=(await q(`SELECT cd.customer_id,cd.dentist_id,cp.status FROM customer_dentists cd
  JOIN customer_profiles cp ON(cp.laboratory_id,cp.customer_id)=(cd.laboratory_id,cd.customer_id)
  WHERE cd.laboratory_id=$1 AND cd.active AND cp.status='activo' ORDER BY cd.customer_id LIMIT 1`,[config.labId]))[0];
 assert.ok(source,'cliente y dentista sintéticos activos');
 const route=(await q(`SELECT r.id,r.line_id FROM production_routes r JOIN route_versions v
  ON(v.laboratory_id,v.route_id)=(r.laboratory_id,r.id) JOIN route_nodes n
  ON(n.laboratory_id,n.route_id,n.version)=(v.laboratory_id,v.route_id,v.version)
  JOIN stations s ON(s.laboratory_id,s.id)=(n.laboratory_id,n.station_id)
  WHERE r.laboratory_id=$1 AND r.active AND v.status='publicada' AND s.active
  ORDER BY r.id,n.ordinal LIMIT 1`,[config.labId]))[0];
 assert.ok(route,'ruta sintética publicada');
 const list=(await q(`SELECT coalesce(cp.price_list_id,(SELECT id FROM price_lists WHERE laboratory_id=$1 AND is_default AND active LIMIT 1)) AS id
  FROM customer_profiles cp WHERE cp.laboratory_id=$1 AND cp.customer_id=$2`,[config.labId,source.customer_id]))[0]?.id;
 assert.ok(list,'lista de precios sintética');
 const contextId=randomUUID(),item=randomUUID(),op=randomUUID();
 const c=await owner.connect();
 try{await c.query('BEGIN');
  await c.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,capture_duty)VALUES($1,$2,$3,'lab_staff',$4,'reception')",[config.labId,contextId,ADMIN,source.customer_id]);
  for(const permission of ['orders.read','orders.create','orders.economy.read'])await c.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,$3)',[config.labId,contextId,permission]);
  await c.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash)VALUES($1,$2,$3,'guardarConfiguracion','ord02-browser-SINTETICO')",[config.labId,ADMIN,op]);
  for(const [scope,patch] of [['comercial.precios',{precio_por_segmento:false}],
   ['ordenes.duplicados',{valor:24,unidad:'horas'}],
   ['finanzas.credito',{bloquear_con_vencido:false,dias_credito_default:30}],['clientes.estados',{[source.status]:{bloquea_aprobacion:false,descripcion:'Estado SINTÉTICO'}}]]){
   const current=(await c.query('SELECT s.revision::text,v.payload FROM settings_current s JOIN settings_versions v USING(laboratory_id,scope,revision) WHERE s.laboratory_id=$1 AND s.scope=$2 FOR UPDATE OF s',[config.labId,scope])).rows[0];
   const revision=current?(BigInt(current.revision)+1n).toString():'1';
   await c.query('INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason)VALUES($1,$2,$3,$4,$5,$6,$7)',
    [config.labId,scope,revision,JSON.stringify({...current?.payload,...patch}),ADMIN,op,'Configuración ORD-02 SINTÉTICA']);
   await c.query('INSERT INTO settings_current(laboratory_id,scope,revision)VALUES($1,$2,$3)ON CONFLICT(laboratory_id,scope)DO UPDATE SET revision=excluded.revision',[config.labId,scope,revision]);
  }
  await c.query("INSERT INTO catalog_items(laboratory_id,id,category)VALUES($1,$2,'fija')",[config.labId,item]);
  await c.query(`INSERT INTO catalog_item_versions(laboratory_id,item_id,version,display_name,unit,details_schema_version,synthetic,enabled,concept_class,search_key,charge_unit,material_mode,restoration_kind,business_days)
   VALUES($1,$2,1,'Concepto ORD-02 SINTÉTICO','pieza','sin-detalles-v1',true,true,'principal','ord02-browser-sintetico','pieza','no_aplica','definitiva',0)`,[config.labId,item]);
  await c.query("INSERT INTO catalog_item_version_roles(laboratory_id,item_id,version,role,admits_normal,admits_ausente,admits_implante)VALUES($1,$2,1,'unidad',true,false,false)",[config.labId,item]);
  await c.query("INSERT INTO price_list_items(laboratory_id,price_list_id,catalog_item_id,price_key,price,zero_declared)VALUES($1,$2,$3,'unico','100.00',false)",[config.labId,list,item]);
  await c.query('INSERT INTO catalog_item_routing(laboratory_id,catalog_item_id,line_id,route_id)VALUES($1,$2,$3,$4)',[config.labId,item,route.line_id,route.id]);
  await c.query("UPDATE operations SET status='confirmed',http_status=200,result='{}'WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3",[config.labId,ADMIN,op]);
  await c.query('COMMIT');
 }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
 const workKey=randomUUID(),lineKey=randomUUID();
 const made=ok(await command('/captura/ordenes',{contract_version:'2',context_id:contextId,customer_id:source.customer_id,
  header:{patient_reference:`ORD-02 E2E SINTÉTICO ${randomUUID()}`,requesting_dentist_id:source.dentist_id,dentition:'adulta',received_at:null,requested_due_date:null,instructions:null},
  sent_items:[],tooth_states:[],works:[{client_work_key:workKey,catalog_item_id:item,catalog_item_version:'1',quantity:'1',description:'Trabajo ORD-02 E2E SINTÉTICO',instructions:null,urgent:false,requested_due_date:null,
   lines:[{line_no:1,line_key:lineKey,catalog_item_id:item,catalog_item_version:'1',restoration_kind:'definitiva',arch:'superior',teeth:[{tooth:11,role:'unidad'}],connectors:[]}]}]}),201);
 const id=made.order_id;
 const scan=ok(await command(`/captura/ordenes/${id}/escaneos`,{context_id:contextId,url:'https://example.com/ord02-e2e-sintetico',replaces_link_id:null}),201);
 let state=ok(await getOrder(id,contextId));
 const quote=ok(await command(`/captura/ordenes/${id}/cotizacion`,{context_id:contextId,expected_revision:state.admin_revision,kind:'guardada',reason:null}),201);
 state=ok(await getOrder(id,contextId));
 // Enviar declara los archivos y enlaces que se vieron (V-ARCHIVOS_DESACTUALIZADOS): aquí, el enlace recién agregado.
 ok(await command(`/captura/ordenes/${id}/enviar`,{context_id:contextId,expected_revision:state.revision,attachment_ids:[],scan_link_ids:[scan.link_id]}));
 state=ok(await getOrder(id,contextId));
 const date=(await q("SELECT((clock_timestamp()AT TIME ZONE $1)::date+7)::text AS date",[config.laboratoryTimezone]))[0].date;
 ok(await command(`/captura/ordenes/${id}/aceptacion`,{context_id:contextId,expected_revision:state.admin_revision,expected_order_revision:state.revision,
  quote_revision:quote.quote_revision,priority:'normal',site_id:null,observations:null,
  commitments:state.works.map(w=>({work_id:w.work_id,committed_due_date:date,requested_due_date_response:null,reason_code:'otro',reason:'Fecha manual ORD-02 SINTÉTICA'}))}));
 state=ok(await getOrder(id,contextId));
 ok(await command(`/captura/ordenes/${id}/incorporacion`,{context_id:contextId,expected_revision:state.admin_revision,expected_order_revision:state.revision,
  quote_revision:quote.quote_revision,work_ids:null}));
 const unit=(await q('SELECT id,code FROM production_units WHERE laboratory_id=$1 AND order_id=$2',[config.labId,id]))[0];
 assert.ok(unit,'UP incorporada SINTÉTICA');
 const folio=(await q('SELECT folio FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',[config.labId,id]))[0].folio;
 return {id,contextId,unitId:unit.id,unitCode:unit.code,workId:state.works[0].work_id,folio};
}

before(async()=>{
 browser=await chromium.launch();browserContext=await browser.newContext({viewport:{width:1500,height:950},locale:'es-MX'});page=await browserContext.newPage();
 await page.goto(base);await page.getByRole('button',{name:'Iniciar sesión'}).click();
 await page.locator('#username').fill('admin-lab');await page.locator('#password').fill('Sintetico-local-123!');
 await page.locator('#kc-login').click();await page.waitForURL(u=>u.origin===base);
 order=await prepareOrder();
});
after(async()=>{await restaurarConfiguracion(owner,config.labId,ADMIN,savedSettings);await browserContext?.close();await browser?.close();await owner.end();});

test('laboratorio aprueba cambio en Captura y estación lee contenido nuevo',async()=>{
 const pageErrors=[];page.on('pageerror',e=>pageErrors.push(e.message));
 await page.goto(`${base}/captura/ordenes/${order.id}?context=${order.contextId}`);
 const panel=page.getByRole('region',{name:'Cambio de fabricación'});
 await panel.getByRole('heading',{name:'Cambio de fabricación'}).waitFor();
 const preview=await page.request.get(`${base}/api/v1/captura/ordenes/${order.id}/cambio-productivo/impacto`,{headers:{'X-Order-Context':order.contextId}});
 assert.equal(preview.status(),200,JSON.stringify(await preview.json()));
 await panel.locator(`select option[value="${order.workId}"]`).waitFor({state:'attached'});
 await panel.locator('select').first().selectOption(order.workId);
 await panel.getByLabel('Motivo del cambio').fill('Ajuste aprobado en navegador SINTÉTICO');
 await panel.getByLabel('Instrucciones',{exact:true}).fill('Fabricar con instrucción E2E SINTÉTICA');
 await panel.getByRole('button',{name:'Aprobar cambio de trabajo'}).click();
 let updated=false;
 for(let i=0;i<40;i++){
  const row=(await q('SELECT count(*)::int n FROM production_work_changes WHERE laboratory_id=$1 AND order_id=$2',[config.labId,order.id]))[0];
  if(row.n===1){updated=true;break;}await new Promise(r=>setTimeout(r,250));
 }
 assert.ok(updated,'el panel registró el cambio real');
 await page.goto(base);
 await page.getByRole('button',{name:'Producción',exact:true}).first().click();
 await page.getByPlaceholder(BUSCAR_TABLERO).fill(order.folio);
 const card=page.locator(`article[aria-label="Unidad de Producción ${order.unitCode}"]`);
 await card.waitFor();await card.getByRole('button',{name:order.unitCode,exact:true}).click();
 const sheet=page.getByRole('dialog');
 await sheet.getByRole('heading',{name:'Contenido para esta estación'}).waitFor();
 await sheet.getByText('Fabricar con instrucción E2E SINTÉTICA').waitFor();
 await sheet.getByRole('button',{name:'Actualizar contenido y eventos'}).click();
 await sheet.getByText('Fabricar con instrucción E2E SINTÉTICA').waitFor();
 await page.goto(`${base}/captura/ordenes/${order.id}?context=${order.contextId}`);
 const clinical=page.getByRole('region',{name:'Cambio de fabricación'});
 await clinical.locator(`select option[value="${order.workId}"]`).waitFor({state:'attached'});
 await clinical.locator('select').first().selectOption(order.workId);
 await clinical.getByLabel('Motivo del cambio').fill('Marca clínica aprobada en navegador SINTÉTICO');
 await clinical.getByLabel('Dato del trabajo').selectOption('lines');
 const tooth=clinical.getByRole('group',{name:'Diente 11 · Unidad'});
 await tooth.getByLabel('Marca clínica').selectOption('otro');
 await tooth.getByLabel('Motivo o indicación').fill('Ajustar contacto SINTÉTICO');
 await clinical.getByRole('button',{name:'Aprobar cambio de trabajo'}).click();
 let clinicalUpdated=false;
 for(let i=0;i<40;i++){
  const row=(await q('SELECT count(*)::int n FROM production_work_changes WHERE laboratory_id=$1 AND order_id=$2',[config.labId,order.id]))[0];
  if(row.n===2){clinicalUpdated=true;break;}await new Promise(r=>setTimeout(r,250));
 }
 assert.ok(clinicalUpdated,'el panel registró el cambio clínico real');
 await page.goto(base);
 await page.getByRole('button',{name:'Producción',exact:true}).first().click();
 await page.getByPlaceholder(BUSCAR_TABLERO).fill(order.folio);
 const updatedCard=page.locator(`article[aria-label="Unidad de Producción ${order.unitCode}"]`);
 await updatedCard.waitFor();await updatedCard.getByRole('button',{name:order.unitCode,exact:true}).click();
 await page.getByRole('dialog').getByText('Ajustar contacto SINTÉTICO').waitFor();
 assert.deepEqual(pageErrors,[]);
});
