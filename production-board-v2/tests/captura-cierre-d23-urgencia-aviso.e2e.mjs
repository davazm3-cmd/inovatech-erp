// Decisión 23 de CAPTURA-DECISIONES-CIERRE (David, 2026-10-21): al fijar el % de urgencia de un trabajo, quien ve los importes
// de la orden recibe «Urgencia fijada · {folio}» con cuerpo «{n} % en {trabajo}»; quien no ve importes no recibe nada.
// Datos SINTÉTICOS. Corre con el arnés aislado (con servidores); NAVEGADOR=firefox usa Firefox.
import {mediosActuales} from './captura-medios-e2e.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {chromium,firefox} from 'playwright';
import pg from 'pg';
import {cargarConfig,ownerDb,LAB_ID} from '../apps/api/src/config.js';
import {habilitarUrgenciaClientesSintetica,instalarCalendarioSintetico} from '../apps/api/test-erp/captura-configuracion-fixture.js';

const env=process.env;
if(!/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(env.ERP_DB_NAME??'')||!/^302[1-9]$/.test(env.ERP_WEB_PORT??'')||!/^312[1-9]$/.test(env.ERP_API_PORT??'')||!env.ERP_OIDC_PORT)
 throw new Error('D23 navegador exige base, web, API y OIDC propios del arnés aislado.');
const MOTOR=env.NAVEGADOR==='firefox'?firefox:chromium;
const base=`http://127.0.0.1:${env.ERP_WEB_PORT}`,run=randomUUID().slice(0,8);
const U={admin:'a0000000-0000-4000-8000-000000000001',importes:'a0000000-0000-4000-8000-000000000006',sinImportes:'a0000000-0000-4000-8000-000000000011'};
const f={ctxLab:randomUUID(),ctxImportes:randomUUID(),item:randomUUID()};

async function preparar(db){
 const c=await db.connect();
 try{await c.query('BEGIN');
  await habilitarUrgenciaClientesSintetica(c,LAB_ID,U.admin);
  const ref=(await c.query("SELECT x.customer_id,cd.dentist_id FROM order_contexts x JOIN customer_dentists cd ON(cd.laboratory_id,cd.customer_id)=(x.laboratory_id,x.customer_id) WHERE x.laboratory_id=$1 AND x.user_id=$2 AND x.kind='clinic_staff' AND cd.active ORDER BY cd.dentist_id LIMIT 1",[LAB_ID,U.sinImportes])).rows[0];
  assert.ok(ref,'la semilla trae el contexto de personal-clinica con dentista');Object.assign(f,ref);
  // «sin importes» (personal-clinica) ya tiene su contexto de portal sin orders.economy.read; se verifica que sea así.
  const sin=(await c.query("SELECT 1 FROM order_contexts x JOIN order_context_grants g ON(g.laboratory_id,g.context_id)=(x.laboratory_id,x.id) WHERE x.laboratory_id=$1 AND x.user_id=$2 AND x.customer_id=$3 AND g.permission='orders.economy.read'",[LAB_ID,U.sinImportes,f.customer_id])).rowCount;
  assert.equal(sin,0);
  for(const[id,user,kind,duty,perms]of[[f.ctxLab,U.admin,'lab_staff','reception',['orders.read','orders.create','orders.economy.read']],[f.ctxImportes,U.importes,'clinic_admin',null,['orders.read','orders.create','orders.economy.read']]]){
   await c.query('INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,capture_duty)VALUES($1,$2,$3,$4,$5,$6)',[LAB_ID,id,user,kind,f.customer_id,duty]);
   for(const permission of perms)await c.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,$3)',[LAB_ID,id,permission]);
  }
  await c.query("INSERT INTO catalog_items(laboratory_id,id,category)VALUES($1,$2,'fija')",[LAB_ID,f.item]);
  await c.query(`INSERT INTO catalog_item_versions(laboratory_id,item_id,version,display_name,unit,details_schema_version,synthetic,enabled,concept_class,search_key,charge_unit,material_mode,restoration_kind,business_days)
   VALUES($1,$2,1,$3,'pieza','sin-detalles-v1',true,true,'principal','corona urgente d23 sintetica','pieza','no_aplica','definitiva',0)`,[LAB_ID,f.item,`Corona urgente D23 SINTÉTICA ${run}`]);
  await c.query("INSERT INTO catalog_item_version_roles VALUES($1,$2,1,'unidad',true,false,false)",[LAB_ID,f.item]);
  const list=(await c.query('SELECT id FROM price_lists WHERE laboratory_id=$1 AND active AND is_default',[LAB_ID])).rows[0]?.id;assert.ok(list);
  await c.query("INSERT INTO price_list_items(laboratory_id,price_list_id,catalog_item_id,price_key,price)VALUES($1,$2,$3,'unico',900)",[LAB_ID,list,f.item]);
  const op=randomUUID();
  await c.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash)VALUES($1,$2,$3,'guardarConfiguracion','D23-AVISO-SINTETICO')",[LAB_ID,U.admin,op]);
  for(const[scope,payload]of[['comercial.precios',{redondeo:'ninguno',mostrar_iva_incluido:false}],['comercial.descuento_dentista',{activo:false,aplica_sobre_precio_especial:false,tope_pct:'100'}],['ordenes.duplicados',{valor:24,unidad:'horas'}],['finanzas.credito',{bloquear_con_vencido:false,dias_credito_default:30}],['clientes.estados',{activo:{bloquea_aprobacion:false,descripcion:'Estado SINTÉTICO'}}]]){
   const old=(await c.query('SELECT v.payload FROM settings_current s JOIN settings_versions v ON(v.laboratory_id,v.scope,v.revision)=(s.laboratory_id,s.scope,s.revision)WHERE s.laboratory_id=$1 AND s.scope=$2',[LAB_ID,scope])).rows[0]?.payload??{};
   const rev=(await c.query('SELECT(coalesce(max(revision),0)+1)::text AS revision FROM settings_versions WHERE laboratory_id=$1 AND scope=$2',[LAB_ID,scope])).rows[0].revision;
   await c.query('INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason)VALUES($1,$2,$3,$4,$5,$6,$7)',[LAB_ID,scope,rev,JSON.stringify({...old,...payload}),U.admin,op,'Configuración D23 SINTÉTICA']);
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
async function avisosVisibles(s){
 // Interfaz de avisos: la campana abre el panel y lista título y cuerpo de cada aviso.
 await s.page.goto(`${base}/`);
 const campana=s.page.getByRole('button',{name:'Notificaciones',exact:true});
 await campana.waitFor({timeout:15000}).catch(async e=>{await s.page.screenshot({path:`/private/tmp/captura-cierre/d23-${run}.png`,fullPage:true}).catch(()=>{});throw new Error(`sin campana en ${s.page.url()}: ${e.message}`);});
 await campana.click();
 await s.page.getByText(/Estás al día|Marcar todas/).first().waitFor();
}

test('D23 navegador: «Urgencia fijada · folio» llega a quien ve importes y no a quien no los ve',{timeout:240000},async()=>{
 const db=new pg.Pool(ownerDb(cargarConfig()));let browser,lab,importes,sinImportes;
 try{
  await instalarCalendarioSintetico(db,LAB_ID,U.admin);await preparar(db);browser=await MOTOR.launch();
  lab=await entrar(browser,'admin-lab');
  const api=lab.api(f.ctxLab),item={id:f.item,revision:'1'};
  const linea={line_no:1,line_key:randomUUID(),catalog_item_id:item.id,catalog_item_version:item.revision,teeth:[{tooth:11,role:'unidad'}],connectors:[]};
  const trabajo={client_work_key:randomUUID(),catalog_item_id:item.id,catalog_item_version:item.revision,quantity:'1',description:null,instructions:null,urgent:true,requested_due_date:null,lines:[linea]};
  const creada=await api.post('/captura/ordenes',{contract_version:'2',context_id:f.ctxLab,customer_id:f.customer_id,header:{patient_reference:`Paciente D23 SINTÉTICO ${run}`,requesting_dentist_id:f.dentist_id,dentition:'adulta',received_at:null,requested_due_date:null,instructions:null},sent_items:[],tooth_states:[],works:[trabajo]});
  assert.equal(creada.status,201,JSON.stringify(creada.body));
  const id=creada.body.order_id;
  // La orden se envía antes de fijar el %: el folio se asigna al enviar y el aviso lo lleva en el título.
  const leer=async()=>(await api.get(`/captura/ordenes/${id}`)).body;
  const hdr={'X-CSRF-Token':lab.csrf,'X-Order-Context':f.ctxLab,Origin:base};
  assert.equal((await api.post(`/captura/ordenes/${id}/escaneos`,{context_id:f.ctxLab,url:`https://example.com/d23-sintetico/${id}`,replaces_link_id:null})).status,201);
  assert.equal((await api.post(`/captura/ordenes/${id}/cotizacion`,{context_id:f.ctxLab,expected_revision:(await leer()).admin_revision,kind:'guardada',reason:null})).status,201);
  const envio=await api.post(`/captura/ordenes/${id}/enviar`,{context_id:f.ctxLab,expected_revision:(await leer()).revision,...(await mediosActuales(lab.page.request,base,hdr,id))});
  assert.equal(envio.status,200,JSON.stringify(envio.body));
  const dto=await leer();
  const urg=await api.post(`/captura/ordenes/${id}/urgencia`,{context_id:f.ctxLab,expected_revision:'0',work_id:dto.works[0].work_id,pct:'30',reason:`Urgencia D23 SINTÉTICA ${run}`});
  assert.equal(urg.status,200,JSON.stringify(urg.body));
  const folio=(await db.query('SELECT folio FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',[LAB_ID,id])).rows[0]?.folio;
  assert.ok(folio,'la orden tiene folio');
  const titulo=`Urgencia fijada · ${folio}`,cuerpo='30 % en Trabajo 1';
  // En la base: un solo aviso, dirigido a quien ve importes.
  const filas=(await db.query("SELECT audience_user_id FROM notifications WHERE laboratory_id=$1 AND entity_id=$2 AND title=$3",[LAB_ID,id,titulo])).rows;
  assert.deepEqual(filas.map(r=>r.audience_user_id),[U.importes]);
  // Interfaz: quien ve importes lo lee en la campana.
  importes=await entrar(browser,'logistica');
  await avisosVisibles(importes);
  await importes.page.getByText(titulo,{exact:true}).waitFor();
  await importes.page.getByText(cuerpo,{exact:true}).waitFor();
  assert.deepEqual(importes.errors,[]);
  // Quien no ve importes (personal de la misma clínica) no lo ve, ni en la interfaz ni en la API de avisos.
  sinImportes=await entrar(browser,'personal-clinica');
  // Su pantalla no ofrece la campana de avisos (sin permisos del laboratorio) y nada del aviso aparece en ella.
  await sinImportes.page.goto(`${base}/`);await sinImportes.page.getByText('Sin permisos del laboratorio').first().waitFor();
  assert.equal(await sinImportes.page.getByRole('button',{name:'Notificaciones',exact:true}).count(),0);
  assert.equal(await sinImportes.page.getByText(titulo).count(),0);
  assert.equal(await sinImportes.page.getByText(cuerpo).count(),0);
  const lista=await sinImportes.page.request.get(`${base}/api/v1/avisos?limit=50`);
  const items=lista.ok()?(await lista.json()).items:[];// 403 sin permisos: tampoco hay lista que lo contenga
  assert.equal(items.some(n=>n.title===titulo),false);
  assert.deepEqual(sinImportes.errors,[]);assert.deepEqual(lab.errors,[]);
 }finally{await browser?.close();await db.end();}
});
