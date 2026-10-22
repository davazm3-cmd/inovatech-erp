// Decisión 37 de CAPTURA-DECISIONES-CIERRE (David, 2026-10-21): la pantalla de la orden ofrece solo las acciones de
// order.allowed_actions. La misma orden en revisión la ve el revisor del laboratorio con Aceptar y Devolver; quien no puede revisar
// (personal de recepción del laboratorio, dentista de la clínica) no ve esos botones y el servidor tampoco los lista.
// Datos SINTÉTICOS. Corre con el arnés aislado (con servidores); NAVEGADOR=firefox usa Firefox.
import {mediosActuales} from './captura-medios-e2e.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {chromium,firefox} from 'playwright';
import pg from 'pg';
import {cargarConfig,ownerDb,LAB_ID} from '../apps/api/src/config.js';
import {instalarCalendarioSintetico} from '../apps/api/test-erp/captura-configuracion-fixture.js';

const env=process.env;
if(!/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(env.ERP_DB_NAME??'')||!/^302[1-9]$/.test(env.ERP_WEB_PORT??'')||!/^312[1-9]$/.test(env.ERP_API_PORT??'')||!env.ERP_OIDC_PORT)
 throw new Error('D37 navegador exige base, web, API y OIDC propios del arnés aislado.');
const MOTOR=env.NAVEGADOR==='firefox'?firefox:chromium;
const base=`http://127.0.0.1:${env.ERP_WEB_PORT}`,run=randomUUID().slice(0,8);
const U={admin:'a0000000-0000-4000-8000-000000000001',recepcion:'a0000000-0000-4000-8000-000000000009',dentista:'a0000000-0000-4000-8000-000000000010'};
const f={ctxLab:randomUUID(),ctxRecepcion:randomUUID(),item:randomUUID()};

async function preparar(db){
 const c=await db.connect();
 try{await c.query('BEGIN');
  const ref=(await c.query("SELECT x.id AS ctx_dentista,x.customer_id,x.dentist_id FROM order_contexts x WHERE x.laboratory_id=$1 AND x.user_id=$2 AND x.kind='clinic_dentist' AND x.dentist_id IS NOT NULL LIMIT 1",[LAB_ID,U.dentista])).rows[0];
  assert.ok(ref,'la semilla trae el contexto de dentista-clinica con su dentista');Object.assign(f,ref);
  await c.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,capture_duty)VALUES($1,$2,$3,'lab_staff',$4,'reception')",[LAB_ID,f.ctxLab,U.admin,f.customer_id]);
  await c.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,capture_duty)VALUES($1,$2,$3,'lab_staff',$4,'reception')",[LAB_ID,f.ctxRecepcion,U.recepcion,f.customer_id]);
  for(const ctx of[f.ctxLab,f.ctxRecepcion])for(const permission of['orders.read','orders.create','orders.economy.read'])await c.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,$3)',[LAB_ID,ctx,permission]);
  await c.query("INSERT INTO catalog_items(laboratory_id,id,category)VALUES($1,$2,'fija')",[LAB_ID,f.item]);
  await c.query(`INSERT INTO catalog_item_versions(laboratory_id,item_id,version,display_name,unit,details_schema_version,synthetic,enabled,concept_class,search_key,charge_unit,material_mode,restoration_kind,business_days)
   VALUES($1,$2,1,$3,'pieza','sin-detalles-v1',true,true,'principal','corona caso d44 sintetica','pieza','no_aplica','definitiva',0)`,[LAB_ID,f.item,`Corona caso D37 SINTÉTICA ${run}`]);
  await c.query("INSERT INTO catalog_item_version_roles VALUES($1,$2,1,'unidad',true,false,false)",[LAB_ID,f.item]);
  const list=(await c.query('SELECT id FROM price_lists WHERE laboratory_id=$1 AND active AND is_default',[LAB_ID])).rows[0]?.id;assert.ok(list);
  await c.query("INSERT INTO price_list_items(laboratory_id,price_list_id,catalog_item_id,price_key,price)VALUES($1,$2,$3,'unico',900)",[LAB_ID,list,f.item]);
  const op=randomUUID();
  await c.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash)VALUES($1,$2,$3,'guardarConfiguracion','D37-ACC-SINTETICO')",[LAB_ID,U.admin,op]);
  for(const[scope,payload]of[['comercial.precios',{precio_por_segmento:false}],['comercial.descuento_dentista',{activo:false,aplica_sobre_precio_especial:false,tope_pct:'100'}],['ordenes.duplicados',{valor:24,unidad:'horas'}],['finanzas.credito',{bloquear_con_vencido:false,dias_credito_default:30}],['clientes.estados',{activo:{bloquea_aprobacion:false,descripcion:'Estado SINTÉTICO'}}]]){
   const old=(await c.query('SELECT v.payload FROM settings_current s JOIN settings_versions v ON(v.laboratory_id,v.scope,v.revision)=(s.laboratory_id,s.scope,s.revision)WHERE s.laboratory_id=$1 AND s.scope=$2',[LAB_ID,scope])).rows[0]?.payload??{};
   const rev=(await c.query('SELECT(coalesce(max(revision),0)+1)::text AS revision FROM settings_versions WHERE laboratory_id=$1 AND scope=$2',[LAB_ID,scope])).rows[0].revision;
   await c.query('INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason)VALUES($1,$2,$3,$4,$5,$6,$7)',[LAB_ID,scope,rev,JSON.stringify({...old,...payload}),U.admin,op,'Configuración D37 SINTÉTICA']);
   await c.query('INSERT INTO settings_current(laboratory_id,scope,revision)VALUES($1,$2,$3)ON CONFLICT(laboratory_id,scope)DO UPDATE SET revision=excluded.revision',[LAB_ID,scope,rev]);
  }
  await c.query("UPDATE operations SET status='confirmed',http_status=200,result='{}'WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3",[LAB_ID,U.admin,op]);
  await c.query('COMMIT');
 }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
}
async function entrar(browser,usuario){
 const page=await browser.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(30000);
 await page.goto(`${base}/captura/ordenes`);await page.getByRole('button',{name:'Iniciar sesión',exact:true}).click();
 await page.waitForURL(u=>u.port===String(env.ERP_OIDC_PORT));
 await page.locator('#username').fill(usuario);await page.locator('#password').fill('Sintetico-local-123!');await page.locator('#kc-login').click();
 await page.waitForURL(u=>u.toString().startsWith(base));
 const session=await(await page.request.get(`${base}/api/v1/session`)).json();
 const api=ctx=>{const headers={'X-CSRF-Token':session.csrf_token,'X-Order-Context':ctx,Origin:base};
  return{post:async(path,data)=>{const r=await page.request.fetch(`${base}/api/v1${path}`,{method:'POST',headers:{...headers,'Idempotency-Key':randomUUID()},data});return{status:r.status(),body:await r.json().catch(()=>null)};},
   get:async path=>{const r=await page.request.get(`${base}/api/v1${path}`,{headers});return{status:r.status(),body:await r.json().catch(()=>null)};}};};
 return{page,errors,api,csrf:session.csrf_token};
}

async function ordenEnviada(s,ctx,dentistId,paciente,diente){
 const api=s.api(ctx),hdr={'X-CSRF-Token':s.csrf,'X-Order-Context':ctx,Origin:base};
 const linea={line_no:1,line_key:randomUUID(),catalog_item_id:f.item,catalog_item_version:'1',teeth:[{tooth:diente,role:'unidad'}],connectors:[]};
 const trabajo={client_work_key:randomUUID(),catalog_item_id:f.item,catalog_item_version:'1',quantity:'1',description:null,instructions:null,urgent:false,requested_due_date:null,lines:[linea]};
 const creada=await api.post('/captura/ordenes',{contract_version:'2',context_id:ctx,customer_id:f.customer_id,header:{patient_reference:paciente,requesting_dentist_id:dentistId,dentition:'adulta',received_at:null,requested_due_date:null,instructions:null},sent_items:[],tooth_states:[],works:[trabajo]});
 assert.equal(creada.status,201,JSON.stringify(creada.body));
 const id=creada.body.order_id,leer=async()=>(await api.get(`/captura/ordenes/${id}`)).body;
 assert.equal((await api.post(`/captura/ordenes/${id}/escaneos`,{context_id:ctx,url:`https://example.com/d44-sintetico/${id}`,replaces_link_id:null})).status,201);
 const dto0=await leer();
 const cot=await api.post(`/captura/ordenes/${id}/cotizacion`,{context_id:ctx,expected_revision:dto0.admin_revision,kind:'guardada',reason:null});
 if(cot.status!==201&&s===undefined)throw new Error('cotización');
 const envio=await api.post(`/captura/ordenes/${id}/enviar`,{context_id:ctx,expected_revision:(await leer()).revision,...(await mediosActuales(s.page.request,base,hdr,id))});
 assert.equal(envio.status,200,`enviar ${ctx===f.ctxLab?'laboratorio':'portal'}: cot=${cot.status} ${JSON.stringify(cot.body)} envio=${JSON.stringify(envio.body)}`);
 return id;
}

test('D37 navegador: la orden en revisión ofrece Aceptar y Devolver solo a quien puede revisar',{timeout:240000},async()=>{
 const db=new pg.Pool(ownerDb(cargarConfig()));let browser;const sesiones=[];
 try{
  await instalarCalendarioSintetico(db,LAB_ID,U.admin);await preparar(db);browser=await MOTOR.launch();
  const lab=await entrar(browser,'admin-lab');sesiones.push(lab);
  const id=await ordenEnviada(lab,f.ctxLab,f.dentist_id,`Paciente D37 SINTÉTICO ${run}`,11);
  const estado=(await db.query('SELECT review_status FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',[LAB_ID,id])).rows[0]?.review_status;
  assert.equal(estado,'en_revision');
  const vista=async(s,ctx)=>{await s.page.goto(`${base}/captura/ordenes/${id}?context=${ctx}`);
   const sel=s.page.getByRole('combobox',{name:/Contexto de captura/});
   if(await sel.count()){await sel.locator(`option[value="${ctx}"]`).waitFor({state:'attached'});if(await sel.inputValue()!==ctx)await sel.selectOption(ctx);}
   await s.page.getByRole('heading',{name:'Acciones de estado'}).waitFor({timeout:30000}).catch(async e=>{await s.page.screenshot({path:`/private/tmp/captura-cierre/d37-${run}.png`,fullPage:true}).catch(()=>{});throw new Error(`sin pantalla de la orden en ${s.page.url()}: ${e.message}`);});
   return s.page.getByRole('region',{name:'Revisión del laboratorio'});};
  // Revisor: la API lista aceptar y devolver, y la pantalla los ofrece.
  const dtoLab=(await lab.api(f.ctxLab).get(`/captura/ordenes/${id}`)).body;
  assert.ok(dtoLab.allowed_actions.includes('aceptar')&&dtoLab.allowed_actions.includes('devolver'),JSON.stringify(dtoLab.allowed_actions));
  const revLab=await vista(lab,f.ctxLab);
  await revLab.getByRole('button',{name:'Aceptar orden'}).waitFor();await revLab.getByRole('button',{name:'Devolver para corrección'}).waitFor();
  // Recepción del laboratorio (sin ordenes.revisar): ni la API ni la pantalla los ofrecen.
  const rec=await entrar(browser,'recepcion');sesiones.push(rec);
  const dtoRec=(await rec.api(f.ctxRecepcion).get(`/captura/ordenes/${id}`)).body;
  assert.ok(Array.isArray(dtoRec?.allowed_actions),'recepción lee la orden');
  assert.equal(dtoRec.allowed_actions.some(a=>['aceptar','devolver'].includes(a)),false,JSON.stringify(dtoRec.allowed_actions));
  const revRec=await vista(rec,f.ctxRecepcion);
  assert.equal(await revRec.count(),0);assert.equal(await rec.page.getByRole('button',{name:'Aceptar orden'}).count(),0);assert.equal(await rec.page.getByRole('button',{name:'Devolver para corrección'}).count(),0);
  // Clínica (dentista solicitante): tampoco.
  const den=await entrar(browser,'dentista-clinica');sesiones.push(den);
  const dtoDen=(await den.api(f.ctx_dentista).get(`/captura/ordenes/${id}`)).body;
  assert.ok(Array.isArray(dtoDen?.allowed_actions),'la clínica lee la orden');
  assert.equal(dtoDen.allowed_actions.some(a=>['aceptar','devolver'].includes(a)),false,JSON.stringify(dtoDen.allowed_actions));
  await den.page.goto(`${base}/captura/ordenes?context=${f.ctx_dentista}&orden=${id}`);
  const selD=den.page.getByRole('combobox',{name:/Contexto de captura/});await selD.locator(`option[value="${f.ctx_dentista}"]`).waitFor({state:'attached'});if(await selD.inputValue()!==f.ctx_dentista)await selD.selectOption(f.ctx_dentista);
  await den.page.getByRole('region',{name:'Acciones de estado de la orden'}).waitFor({timeout:30000});
  assert.equal(await den.page.getByRole('region',{name:'Revisión del laboratorio'}).count(),0);
  assert.equal(await den.page.getByRole('button',{name:'Aceptar orden'}).count(),0);assert.equal(await den.page.getByRole('button',{name:'Devolver para corrección'}).count(),0);
  for(const x of sesiones)assert.deepEqual(x.errors,[]);
 }finally{await browser?.close();await db.end();}
});
