import {mediosActuales} from './captura-medios-e2e.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {chromium} from 'playwright';
import pg from 'pg';
import {cargarConfig,ownerDb,LAB_ID} from '../apps/api/src/config.js';

const env=process.env;
if(!/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(env.ERP_DB_NAME??'')||!/^302[1-9]$/.test(env.ERP_WEB_PORT??'')||!env.ERP_OIDC_PORT)throw Error('R195 navegador exige base, web y OIDC desechables del arnés.');
const base=`http://127.0.0.1:${env.ERP_WEB_PORT}`;
const ADMIN='a0000000-0000-4000-8000-000000000001';

test('R195: cancela un trabajo con UP desde la pantalla y conserva el vecino',{timeout:180000},async()=>{
 const db=new pg.Pool(ownerDb(cargarConfig()));let browser;
 try{
  const c=await db.connect();let customer,dentist,context,items=[],list;
  try{await c.query('BEGIN');
   ({customer_id:customer,dentist_id:dentist}=(await c.query("SELECT cd.customer_id,cd.dentist_id FROM customer_dentists cd JOIN customer_profiles cp USING(laboratory_id,customer_id) WHERE cd.laboratory_id=$1 AND cd.active AND cp.code='CLN-001' ORDER BY cd.dentist_id LIMIT 1",[LAB_ID])).rows[0]);
   context=randomUUID();await c.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,capture_duty)VALUES($1,$2,$3,'lab_staff',$4,'reception')",[LAB_ID,context,ADMIN,customer]);
   for(const permission of ['orders.read','orders.create','orders.economy.read'])await c.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,$3)',[LAB_ID,context,permission]);
   const route=(await c.query("SELECT r.id,r.line_id FROM production_routes r JOIN route_versions v ON(v.laboratory_id,v.route_id)=(r.laboratory_id,r.id) JOIN route_nodes n ON(n.laboratory_id,n.route_id,n.version)=(v.laboratory_id,v.route_id,v.version) JOIN stations s ON(s.laboratory_id,s.id)=(n.laboratory_id,n.station_id) WHERE r.laboratory_id=$1 AND r.active AND v.status='publicada' AND s.active ORDER BY r.id,n.ordinal LIMIT 1",[LAB_ID])).rows[0];assert.ok(route);
   list=(await c.query('SELECT coalesce(price_list_id,(SELECT id FROM price_lists WHERE laboratory_id=$1 AND is_default AND active LIMIT 1)) id FROM customer_profiles WHERE laboratory_id=$1 AND customer_id=$2',[LAB_ID,customer])).rows[0].id;
   const op=randomUUID();await c.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash)VALUES($1,$2,$3,'guardarConfiguracion','R195-BROWSER-SINTETICO')",[LAB_ID,ADMIN,op]);
   for(const [scope,patch] of [['comercial.precios',{redondeo:'ninguno',mostrar_iva_incluido:false}],['comercial.descuento_dentista',{activo:false,aplica_sobre_precio_especial:false,tope_pct:'100'}],['ordenes.duplicados',{valor:24,unidad:'horas'}],['laboratorio.calendario',{vigente_desde:'2020-01-01',dias_laborables:[1,2,3,4,5],dias_no_laborables:[],dias_abiertos_extraordinarios:[]}],['finanzas.credito',{bloquear_con_vencido:false,dias_credito_default:30}],['clientes.estados',{activo:{bloquea_aprobacion:false,descripcion:'Estado SINTÉTICO'}}]]){
    const prior=(await c.query('SELECT v.payload FROM settings_current s JOIN settings_versions v ON(v.laboratory_id,v.scope,v.revision)=(s.laboratory_id,s.scope,s.revision) WHERE s.laboratory_id=$1 AND s.scope=$2',[LAB_ID,scope])).rows[0]?.payload??{};
    const revision=(await c.query('SELECT coalesce(max(revision),0)+1 AS revision FROM settings_versions WHERE laboratory_id=$1 AND scope=$2',[LAB_ID,scope])).rows[0].revision;
    await c.query('INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason)VALUES($1,$2,$3,$4,$5,$6,$7)',[LAB_ID,scope,revision,{...prior,...patch},ADMIN,op,'Configuración navegador R195 SINTÉTICA']);
    await c.query('INSERT INTO settings_current(laboratory_id,scope,revision)VALUES($1,$2,$3) ON CONFLICT(laboratory_id,scope) DO UPDATE SET revision=excluded.revision',[LAB_ID,scope,revision]);
   }
   const revision=(await c.query('SELECT coalesce(max(config_revision),0)+1 rev FROM incorporation_config_versions WHERE laboratory_id=$1',[LAB_ID])).rows[0].rev;
   await c.query("INSERT INTO incorporation_config_versions(laboratory_id,config_revision,mode,reason)VALUES($1,$2,'por_trabajos','R195 navegador SINTÉTICO')",[LAB_ID,revision]);
   await c.query('INSERT INTO incorporation_config(laboratory_id,config_revision)VALUES($1,$2) ON CONFLICT(laboratory_id) DO UPDATE SET config_revision=excluded.config_revision',[LAB_ID,revision]);
   await c.query("INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,attributes)VALUES($1,$2,'motivos_cancelacion','r195-browser','Cancelación navegador SINTÉTICA',jsonb_build_object('exige_orden_relacionada',false))",[LAB_ID,randomUUID()]);
   for(let i=0;i<2;i++){const item=randomUUID();items.push(item);await c.query("INSERT INTO catalog_items(laboratory_id,id,category)VALUES($1,$2,'fija')",[LAB_ID,item]);
    await c.query("INSERT INTO catalog_item_versions(laboratory_id,item_id,version,display_name,unit,details_schema_version,synthetic,enabled,concept_class,search_key,charge_unit,material_mode,restoration_kind,business_days)VALUES($1,$2,1,$3,'pieza','sin-detalles-v1',true,true,'principal',$4,'pieza','no_aplica','definitiva',0)",[LAB_ID,item,`Trabajo R195 ${i+1} SINTÉTICO`,`trabajo-r195-${i+1}`]);
    await c.query("INSERT INTO catalog_item_version_roles(laboratory_id,item_id,version,role,admits_normal,admits_ausente,admits_implante)VALUES($1,$2,1,'unidad',true,false,false)",[LAB_ID,item]);
    await c.query("INSERT INTO price_list_items(laboratory_id,price_list_id,catalog_item_id,price_key,price)VALUES($1,$2,$3,'unico',100)",[LAB_ID,list,item]);
    await c.query('INSERT INTO catalog_item_routing(laboratory_id,catalog_item_id,line_id,route_id)VALUES($1,$2,$3,$4)',[LAB_ID,item,route.line_id,route.id]);
   }
   await c.query("UPDATE operations SET status='confirmed',http_status=200,result='{}' WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3",[LAB_ID,ADMIN,op]);await c.query('COMMIT');
  }catch(error){await c.query('ROLLBACK');throw error;}finally{c.release();}
  browser=await chromium.launch();const page=await browser.newPage(),errors=[];page.on('pageerror',error=>errors.push(error.message));
  await page.goto(`${base}/captura/ordenes`);await page.getByRole('button',{name:'Iniciar sesión',exact:true}).click();await page.waitForURL(url=>url.port===String(env.ERP_OIDC_PORT));await page.locator('#username').fill('admin-lab');await page.locator('#password').fill('Sintetico-local-123!');await page.locator('#kc-login').click();await page.waitForURL(url=>url.toString().startsWith(base));
  const session=await(await page.request.get(`${base}/api/v1/session`)).json(),headers={'X-CSRF-Token':session.csrf_token,'X-Order-Context':context,Origin:base};
  const post=async(path,body)=>{const response=await page.request.post(`${base}/api/v1${path}`,{headers:{...headers,'Idempotency-Key':randomUUID()},data:body});assert.ok(response.ok(),`${response.status()} ${await response.text()}`);return response.json();};
  const work=(item,i)=>({client_work_key:randomUUID(),catalog_item_id:item,catalog_item_version:'1',quantity:'1',description:`Trabajo R195 ${i+1} SINTÉTICO`,instructions:null,urgent:false,requested_due_date:null,lines:[{line_no:1,line_key:randomUUID(),catalog_item_id:item,catalog_item_version:'1',restoration_kind:'definitiva',arch:'superior',teeth:[{tooth:11+i,role:'unidad'}],connectors:[]}]});
  const made=await post('/captura/ordenes',{contract_version:'2',context_id:context,customer_id:customer,header:{patient_reference:`Paciente R195 SINTÉTICO ${randomUUID()}`,requesting_dentist_id:dentist,dentition:'adulta',received_at:null,requested_due_date:null,instructions:null},sent_items:[],tooth_states:[],works:items.map(work)}),id=made.order_id;
  const read=async()=>{const r=await page.request.get(`${base}/api/v1/captura/ordenes/${id}`,{headers});assert.equal(r.status(),200,await r.text());return r.json();};
  await post(`/captura/ordenes/${id}/escaneos`,{context_id:context,url:'https://example.com/r195-browser-sintetico',replaces_link_id:null});
  const quote=await post(`/captura/ordenes/${id}/cotizacion`,{context_id:context,expected_revision:(await read()).admin_revision,kind:'guardada',reason:null});
  await post(`/captura/ordenes/${id}/enviar`,{context_id:context,expected_revision:(await read()).revision,...(await mediosActuales(page.request,base,headers,id))});
  const accepted=await read(),date=new Date(Date.now()+7*86400000).toISOString().slice(0,10);
  await post(`/captura/ordenes/${id}/aceptacion`,{context_id:context,expected_revision:accepted.admin_revision,expected_order_revision:accepted.revision,quote_revision:quote.quote_revision,priority:'normal',site_id:null,observations:null,commitments:accepted.works.map(w=>({work_id:w.work_id,committed_due_date:date,requested_due_date_response:null,reason_code:'otro',reason:'Fecha manual R195 SINTÉTICA'}))});
  const ready=await read();await post(`/captura/ordenes/${id}/incorporacion`,{context_id:context,expected_revision:ready.admin_revision,expected_order_revision:ready.revision,quote_revision:quote.quote_revision,work_ids:ready.works.map(w=>w.work_id)});
  await page.goto(`${base}/captura/ordenes/${id}?context=${context}`);
  const panel=page.getByRole('region',{name:'Cancelar un trabajo en producción'});await panel.getByRole('button',{name:'Confirmar cancelación del trabajo'}).waitFor();
  await panel.getByRole('combobox',{name:'Trabajo vigente'}).selectOption(ready.works[0].work_id);
  await panel.getByRole('combobox',{name:'Motivo'}).selectOption('r195-browser');await panel.getByRole('textbox',{name:'Explicación'}).fill('Cancelación individual desde navegador SINTÉTICO');
  const response=page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname===`/api/v1/captura/ordenes/${id}/trabajos/${ready.works[0].work_id}/cancelacion`);
  await panel.getByRole('button',{name:'Confirmar cancelación del trabajo'}).click();assert.equal((await response).status(),200);
  const after=await read();assert.deepEqual(after.works.map(w=>w.work_id),[ready.works[1].work_id]);
  const units=(await db.query('SELECT work_id,status FROM production_units WHERE laboratory_id=$1 AND order_id=$2 ORDER BY unit_number',[LAB_ID,id])).rows;
  assert.deepEqual(units.map(u=>u.status),['cancelada','en_flujo']);assert.deepEqual(units.map(u=>u.work_id),ready.works.map(w=>w.work_id));assert.deepEqual(errors,[]);
 }finally{await browser?.close();await db.end();}
});
