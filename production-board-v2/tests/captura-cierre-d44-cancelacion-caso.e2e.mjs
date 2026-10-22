// Decisión 44 de CAPTURA-DECISIONES-CIERRE (David, 2026-10-21), aviso V-287: al pedir la cancelación de una orden que es parte de
// un caso, el portal avisa «Esta orden es parte de un caso con N órdenes más»; N cuenta solo las órdenes del caso que esa clínica ve.
// Caso: A y B del dentista de la clínica y C de otro dentista de la misma clínica (invisible para el primero) => N=1.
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
 throw new Error('D44 navegador exige base, web, API y OIDC propios del arnés aislado.');
const MOTOR=env.NAVEGADOR==='firefox'?firefox:chromium;
const base=`http://127.0.0.1:${env.ERP_WEB_PORT}`,run=randomUUID().slice(0,8);
const U={admin:'a0000000-0000-4000-8000-000000000001',dentista:'a0000000-0000-4000-8000-000000000010'};
const f={ctxLab:randomUUID(),item:randomUUID(),dentist2:randomUUID(),reason:'cancel-d44-sintetico'};

async function preparar(db){
 const c=await db.connect();
 try{await c.query('BEGIN');
  const ref=(await c.query("SELECT x.id AS ctx_dentista,x.customer_id,x.dentist_id FROM order_contexts x WHERE x.laboratory_id=$1 AND x.user_id=$2 AND x.kind='clinic_dentist' AND x.dentist_id IS NOT NULL LIMIT 1",[LAB_ID,U.dentista])).rows[0];
  assert.ok(ref,'la semilla trae el contexto de dentista-clinica con su dentista');Object.assign(f,ref);
  await c.query('INSERT INTO dentists(laboratory_id,id,display_name)VALUES($1,$2,$3)',[LAB_ID,f.dentist2,`Dentista D44 SINTÉTICO ${run}`]);
  await c.query('INSERT INTO customer_dentists(laboratory_id,customer_id,dentist_id)VALUES($1,$2,$3)',[LAB_ID,f.customer_id,f.dentist2]);
  await c.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,capture_duty)VALUES($1,$2,$3,'lab_staff',$4,'reception')",[LAB_ID,f.ctxLab,U.admin,f.customer_id]);
  for(const permission of['orders.read','orders.create','orders.economy.read'])await c.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,$3)',[LAB_ID,f.ctxLab,permission]);
  await c.query("INSERT INTO catalog_items(laboratory_id,id,category)VALUES($1,$2,'fija')",[LAB_ID,f.item]);
  await c.query(`INSERT INTO catalog_item_versions(laboratory_id,item_id,version,display_name,unit,details_schema_version,synthetic,enabled,concept_class,search_key,charge_unit,material_mode,restoration_kind,business_days)
   VALUES($1,$2,1,$3,'pieza','sin-detalles-v1',true,true,'principal','corona caso d44 sintetica','pieza','no_aplica','definitiva',0)`,[LAB_ID,f.item,`Corona caso D44 SINTÉTICA ${run}`]);
  await c.query("INSERT INTO catalog_item_version_roles VALUES($1,$2,1,'unidad',true,false,false)",[LAB_ID,f.item]);
  const list=(await c.query('SELECT id FROM price_lists WHERE laboratory_id=$1 AND active AND is_default',[LAB_ID])).rows[0]?.id;assert.ok(list);
  await c.query("INSERT INTO price_list_items(laboratory_id,price_list_id,catalog_item_id,price_key,price)VALUES($1,$2,$3,'unico',900)",[LAB_ID,list,f.item]);
  await c.query(`INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,attributes)VALUES($1,$2,'motivos_cancelacion',$3,'Cancelación D44 SINTÉTICA','{"exige_orden_relacionada":false}')`,[LAB_ID,randomUUID(),f.reason]);
  const op=randomUUID();
  await c.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash)VALUES($1,$2,$3,'guardarConfiguracion','D44-CASO-SINTETICO')",[LAB_ID,U.admin,op]);
  for(const[scope,payload]of[['comercial.precios',{precio_por_segmento:false}],['comercial.descuento_dentista',{activo:false,aplica_sobre_precio_especial:false,tope_pct:'100'}],['ordenes.duplicados',{valor:24,unidad:'horas'}],['finanzas.credito',{bloquear_con_vencido:false,dias_credito_default:30}],['clientes.estados',{activo:{bloquea_aprobacion:false,descripcion:'Estado SINTÉTICO'}}]]){
   const old=(await c.query('SELECT v.payload FROM settings_current s JOIN settings_versions v ON(v.laboratory_id,v.scope,v.revision)=(s.laboratory_id,s.scope,s.revision)WHERE s.laboratory_id=$1 AND s.scope=$2',[LAB_ID,scope])).rows[0]?.payload??{};
   const rev=(await c.query('SELECT(coalesce(max(revision),0)+1)::text AS revision FROM settings_versions WHERE laboratory_id=$1 AND scope=$2',[LAB_ID,scope])).rows[0].revision;
   await c.query('INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason)VALUES($1,$2,$3,$4,$5,$6,$7)',[LAB_ID,scope,rev,JSON.stringify({...old,...payload}),U.admin,op,'Configuración D44 SINTÉTICA']);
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

test('D44 navegador: el portal avisa V-287 al pedir cancelar una orden de un caso, contando solo las órdenes visibles',{timeout:240000},async()=>{
 const db=new pg.Pool(ownerDb(cargarConfig()));let browser,lab,dentista;
 try{
  await instalarCalendarioSintetico(db,LAB_ID,U.admin);await preparar(db);browser=await MOTOR.launch();
  lab=await entrar(browser,'admin-lab');dentista=await entrar(browser,'dentista-clinica');
  const paciente=`Paciente D44 SINTÉTICO ${run}`;
  const a=await ordenEnviada(dentista,f.ctx_dentista,f.dentist_id,paciente,11);
  const b=await ordenEnviada(dentista,f.ctx_dentista,f.dentist_id,paciente,21);
  const c=await ordenEnviada(lab,f.ctxLab,f.dentist2,paciente,31);
  const caso=await lab.api(f.ctxLab).post('/captura/casos',{order_ids:[a,b,c],group_id:null});
  assert.equal(caso.status,200,JSON.stringify(caso.body));
  // Para el dentista, el caso tiene a B como única otra orden visible; C es de otro dentista.
  assert.equal((await dentista.api(f.ctx_dentista).get(`/captura/ordenes/${c}`)).status>=400,true,'C no es visible para el dentista');
  const page=dentista.page;
  await page.goto(`${base}/captura/ordenes?context=${f.ctx_dentista}&orden=${a}`);
  const ctxSel=page.getByRole('combobox',{name:/Contexto de captura/});await ctxSel.locator(`option[value="${f.ctx_dentista}"]`).waitFor({state:'attached'});if(await ctxSel.inputValue()!==f.ctx_dentista)await ctxSel.selectOption(f.ctx_dentista);
  const panel=page.getByRole('region',{name:'Acciones de estado de la orden'});
  await panel.getByRole('combobox',{name:'Acción',exact:true}).waitFor({timeout:20000}).catch(async e=>{await page.screenshot({path:`/private/tmp/captura-cierre/d44-${run}.png`,fullPage:true}).catch(()=>{});const est=await dentista.api(f.ctx_dentista).get(`/captura/ordenes/${a}/estado`);throw new Error(`sin acción cancelar: ${page.url()} estado=${est.status} ${JSON.stringify(est.body?.capabilities?.cancelar)} panel=${await panel.innerText().catch(()=>'sin panel')} ${e.message}`);});
  await panel.getByRole('combobox',{name:'Acción',exact:true}).selectOption('cancelar');
  await panel.getByRole('combobox',{name:'Motivo',exact:true}).selectOption(f.reason);
  await panel.getByRole('textbox',{name:'Explicación',exact:true}).fill('Cancelación D44 SINTÉTICA');
  let posts=0;await page.route(`**/api/v1/captura/ordenes/${a}/cancelacion`,async route=>{posts++;await route.continue();});
  await panel.getByRole('button',{name:'Confirmar cancelar orden',exact:true}).click();
  const aviso='Esta orden es parte de un caso con 1 orden más. Cancelarla no toca las demás.';
  try{await panel.getByText(aviso).waitFor({timeout:15000});}catch(e){await page.screenshot({path:`/private/tmp/captura-cierre/d44-${run}.png`,fullPage:true}).catch(()=>{});throw e;}
  assert.equal(posts,0,'el aviso sale antes de cancelar');
  assert.deepEqual(dentista.errors,[]);assert.deepEqual(lab.errors,[]);
 }finally{await browser?.close();await db.end();}
});

test('D44 navegador: la clínica pide cancelar una orden APROBADA de un caso y ve V-287 antes de enviar la solicitud',{timeout:240000},async()=>{
 const db=new pg.Pool(ownerDb(cargarConfig()));let browser,lab,dentista;
 try{
  await instalarCalendarioSintetico(db,LAB_ID,U.admin);browser=await MOTOR.launch();
  lab=await entrar(browser,'admin-lab');dentista=await entrar(browser,'dentista-clinica');
  const paciente=`Paciente D44 SOLICITUD SINTÉTICO ${run}`;
  const a=await ordenEnviada(dentista,f.ctx_dentista,f.dentist_id,paciente,12);
  const b=await ordenEnviada(dentista,f.ctx_dentista,f.dentist_id,paciente,22);
  const caso=await lab.api(f.ctxLab).post('/captura/casos',{order_ids:[a,b],group_id:null});
  assert.equal(caso.status,200,JSON.stringify(caso.body));
  const labApi=lab.api(f.ctxLab),leerLab=async()=>(await labApi.get(`/captura/ordenes/${a}`)).body;
  const cotLab=await labApi.post(`/captura/ordenes/${a}/cotizacion`,{context_id:f.ctxLab,expected_revision:(await leerLab()).admin_revision,kind:'guardada',reason:null});assert.equal(cotLab.status,201,JSON.stringify(cotLab.body));
  const fecha=new Date(Date.now()+7*86400000).toISOString().slice(0,10),dto=await leerLab(),quote=(await db.query('SELECT max(quote_revision)::text AS q FROM order_quotes WHERE laboratory_id=$1 AND order_id=$2',[LAB_ID,a])).rows[0].q;
  const acepta=await labApi.post(`/captura/ordenes/${a}/aceptacion`,{context_id:f.ctxLab,expected_revision:dto.admin_revision,expected_order_revision:dto.revision,quote_revision:quote,priority:'normal',site_id:null,observations:null,commitments:dto.works.map(w=>({work_id:w.work_id,committed_due_date:fecha,requested_due_date_response:null,reason_code:'otro',reason:'Fecha manual D44 SINTÉTICA'}))});
  assert.equal(acepta.status,200,JSON.stringify(acepta.body));
  const page=dentista.page;
  await page.goto(`${base}/captura/ordenes?context=${f.ctx_dentista}&orden=${a}`);
  const panel=page.locator('[data-capture-id="captura.solicitudes-cambio-orden-panel.pantalla-01"]');
  await panel.getByLabel('Qué solicita').waitFor({timeout:30000});
  await panel.getByLabel('Qué solicita').selectOption('cancelacion');
  await panel.getByRole('textbox',{name:'Motivo',exact:true}).fill('Solicitud de cancelación D44 SINTÉTICA');
  let posts=0;await page.route(`**/api/v1/captura/ordenes/${a}/solicitudes-cambio`,async route=>{if(route.request().method()==='POST')posts++;await route.continue();});
  await panel.getByRole('button',{name:'Registrar solicitud',exact:true}).click();
  const aviso='Esta orden es parte de un caso con 1 orden más. Cancelarla no toca las demás.';
  try{await panel.getByText(aviso).waitFor({timeout:15000});}catch(e){await page.screenshot({path:`/private/tmp/captura-cierre/d44s-${run}.png`,fullPage:true}).catch(()=>{});throw e;}
  assert.equal(posts,0,'el aviso sale antes de enviar la solicitud');
  await panel.getByRole('button',{name:'Sí, solicitar la cancelación',exact:true}).click();
  await panel.getByText('Cancelación solicitada').first().waitFor({timeout:15000});
  assert.equal(posts,1);
  assert.deepEqual(dentista.errors,[]);assert.deepEqual(lab.errors,[]);
 }finally{await browser?.close();await db.end();}
});
