// CA-075 (V-155, V-156) y CA-130 (V-320): avisos de la captura vistos en el navegador real, con base, API, web y OIDC del arnés aislado.
import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {chromium} from 'playwright';
import pg from 'pg';
import {cargarConfig,ownerDb,LAB_ID} from '../apps/api/src/config.js';
import {habilitarUrgenciaClientesSintetica} from '../apps/api/test-erp/captura-configuracion-fixture.js';

const env=process.env;
if(!/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(env.ERP_DB_NAME??'')||!/^302[1-9]$/.test(env.ERP_WEB_PORT??''))throw new Error('S45 avisos exige la base y web desechables del arnés.');
const base=`http://127.0.0.1:${env.ERP_WEB_PORT}`,run=randomUUID().slice(0,8);
const USERS={admin:'a0000000-0000-4000-8000-000000000001',recepcion:'a0000000-0000-4000-8000-000000000009'};
const f={ctxAdmin:randomUUID(),ctxRecepcion:randomUUID(),removible:null,fija:randomUUID()};
let db,browser;

before(async()=>{
 db=new pg.Pool(ownerDb(cargarConfig()));browser=await chromium.launch();
 const c=await db.connect();
 try{await c.query('BEGIN');
  // La urgencia está apagada por cliente hasta encenderla en Configuración (Decisión de David, 2026-10-19).
  await habilitarUrgenciaClientesSintetica(c,LAB_ID,USERS.admin);
  const ref=(await c.query('SELECT customer_id,dentist_id FROM customer_dentists WHERE laboratory_id=$1 AND active ORDER BY customer_id,dentist_id LIMIT 1',[LAB_ID])).rows[0];assert.ok(ref);Object.assign(f,ref);
  for(const[id,user,permisos]of[[f.ctxAdmin,USERS.admin,['orders.read','orders.create','orders.economy.read']],[f.ctxRecepcion,USERS.recepcion,['orders.read','orders.create']]]){
   await c.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,capture_duty)VALUES($1,$2,$3,'lab_staff',$4,'reception')",[LAB_ID,id,user,ref.customer_id]);
   for(const permission of permisos)await c.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,$3)',[LAB_ID,id,permission]);
  }
  if(!(await c.query("SELECT 1 FROM user_grants WHERE laboratory_id=$1 AND user_id=$2 AND permission='catalogo.gestionar' AND scope='laboratorio'",[LAB_ID,USERS.admin])).rowCount)await c.query("INSERT INTO user_grants(id,laboratory_id,user_id,permission,scope)VALUES($1,$2,$3,'catalogo.gestionar','laboratorio')",[randomUUID(),LAB_ID,USERS.admin]);
  // Concepto con precio para cotizar el trabajo urgente (V-320).
  await c.query("INSERT INTO catalog_items(laboratory_id,id,category)VALUES($1,$2,'fija')",[LAB_ID,f.fija]);
  await c.query(`INSERT INTO catalog_item_versions(laboratory_id,item_id,version,display_name,unit,details_schema_version,synthetic,enabled,concept_class,search_key,charge_unit,material_mode,restoration_kind,business_days)
   VALUES($1,$2,1,$3,'pieza','sin-detalles-v1',true,true,'principal','corona urgente s45 sintetica','pieza','no_aplica','definitiva',0)`,[LAB_ID,f.fija,`Corona urgente S45 SINTÉTICA ${run}`]);
  await c.query("INSERT INTO catalog_item_version_roles VALUES($1,$2,1,'unidad',true,false,false)",[LAB_ID,f.fija]);
  const list=(await c.query('SELECT id FROM price_lists WHERE laboratory_id=$1 AND active AND is_default',[LAB_ID])).rows[0]?.id;assert.ok(list);
  await c.query("INSERT INTO price_list_items(laboratory_id,price_list_id,catalog_item_id,price_key,price)VALUES($1,$2,$3,'unico',900)",[LAB_ID,list,f.fija]);
  const op=randomUUID();
  await c.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash)VALUES($1,$2,$3,'guardarConfiguracion','S45-AVISOS-SINTETICO')",[LAB_ID,USERS.admin,op]);
  for(const[scope,payload]of[['comercial.precios',{precio_por_segmento:false}],['comercial.descuento_dentista',{activo:false,aplica_sobre_precio_especial:false,tope_pct:'100'}]]){
   const old=(await c.query('SELECT v.payload FROM settings_current s JOIN settings_versions v ON(v.laboratory_id,v.scope,v.revision)=(s.laboratory_id,s.scope,s.revision)WHERE s.laboratory_id=$1 AND s.scope=$2',[LAB_ID,scope])).rows[0]?.payload??{};
   const rev=(await c.query('SELECT(coalesce(max(revision),0)+1)::text AS revision FROM settings_versions WHERE laboratory_id=$1 AND scope=$2',[LAB_ID,scope])).rows[0].revision;
   await c.query('INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason)VALUES($1,$2,$3,$4,$5,$6,$7)',[LAB_ID,scope,rev,JSON.stringify({...old,...payload}),USERS.admin,op,'Configuración S45 SINTÉTICA']);
   await c.query('INSERT INTO settings_current(laboratory_id,scope,revision)VALUES($1,$2,$3)ON CONFLICT(laboratory_id,scope)DO UPDATE SET revision=excluded.revision',[LAB_ID,scope,rev]);
  }
  await c.query("UPDATE operations SET status='confirmed',http_status=200,result='{}'WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3",[LAB_ID,USERS.admin,op]);
  await c.query('COMMIT');
 }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
});
after(async()=>{await browser?.close();await db?.end();});

async function entrar(usuario){
 const page=await browser.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(`${base}/captura/ordenes`);await page.getByRole('button',{name:'Iniciar sesión',exact:true}).click();
 await page.waitForURL(u=>u.port===String(env.ERP_OIDC_PORT));
 await page.locator('#username').fill(usuario);await page.locator('#password').fill('Sintetico-local-123!');await page.locator('#kc-login').click();
 await page.waitForURL(u=>u.toString().startsWith(base));
 const session=await(await page.request.get(`${base}/api/v1/session`)).json();
 const api=ctx=>{const headers={'X-CSRF-Token':session.csrf_token,'X-Order-Context':ctx,Origin:base};
  const send=async(method,path,data)=>{const r=await page.request.fetch(`${base}/api/v1${path}`,{method,headers:{...headers,'Idempotency-Key':randomUUID()},data});return{status:r.status(),body:await r.json().catch(()=>null)};};
  return{post:(p,d)=>send('POST',p,d),get:async p=>{const r=await page.request.get(`${base}/api/v1${p}`,{headers});return{status:r.status(),body:await r.json()};}};};
 return{page,errors,session,api};
}
const unTrabajo=(item,line,urgent=false)=>({client_work_key:randomUUID(),catalog_item_id:item.id,catalog_item_version:item.revision,quantity:'1',description:null,instructions:null,urgent,requested_due_date:null,lines:[line]});
const cuerpo=(ctx,works,states=[])=>({contract_version:'2',context_id:ctx,customer_id:f.customer_id,header:{patient_reference:`Paciente S45 SINTÉTICO ${randomUUID()}`,requesting_dentist_id:f.dentist_id,dentition:'adulta',received_at:null,requested_due_date:null,instructions:null},sent_items:[],tooth_states:states,works});
const rol=(name,normal,ausente)=>({role:name,admits_normal:normal,admits_ausente:ausente,admits_implante:false});

async function conceptoRemovibleSinCeldas(api){
 const rangos=[{from:1,to:3},{from:4,to:7},{from:8,to:null}];
 const cells=['unilateral','bilateral'].flatMap(extension=>rangos.map(r=>({extension,from_pieces:r.from,to_pieces:r.to,active:false,charge_unit:'protesis',business_days:7,included_pieces:null,all_pieces_included:true,included_clasps:null,all_clasps_included:true,price_key:`${extension}-${r.from}`})));
 const concept={category:'removible',display_name:`Parcial acrílica S45 SINTÉTICA ${run}`,unit:'conjunto',details_schema_version:'sin-detalles-v1',synthetic:true,enabled:true,concept_class:'principal',charge_unit:'celda',material_mode:'incluye_material',restoration_kind:'no_aplica',business_days:null,implant_data_policy:null,retention:null,odontogram_symbol:null,odontogram_color:null,allowed_arches:[],double_arch:null,coverages:[],clinical_fields:[],size_axis:'piezas',cut_points:[3,7],separates_extension:true,clasp_includable:null,suggested_proof_codes:[],roles:[rol('diente_repuesto',false,true),rol('pilar_removible',true,false)],cells};
 const r=await api.post('/captura/catalogo',{item_id:null,expected_revision:null,reason:'Concepto removible S45 SINTÉTICO sin celdas activas',concept});
 assert.equal(r.status,201,JSON.stringify(r.body));return{id:r.body.item_id,revision:r.body.revision,nombre:concept.display_name};
}

async function ordenSinCelda(sesion,ctx,item){
 const dientes=[14,15,16,17];
 const linea={line_no:1,line_key:randomUUID(),catalog_item_id:item.id,catalog_item_version:item.revision,arch:'superior',teeth:dientes.map(tooth=>({tooth,role:'diente_repuesto'})),connectors:[]};
 const r=await sesion.api(ctx).post('/captura/ordenes',cuerpo(ctx,[unTrabajo(item,linea)],dientes.map(tooth=>({tooth,state:'ausente'}))));
 assert.equal(r.status,201,JSON.stringify(r.body));return r.body.order_id;
}
const TAIL_ACTIVAR='Puede activar esa celda (solo quien administra el catálogo), marcar «diseño bilateral» si esa celda existe, o cambiar el tipo o la variante. Mientras tanto la prótesis queda sin precio y la orden no se puede aceptar.';
const TAIL_SIN_PERMISO='Marque «diseño bilateral» si esa celda existe, o cambie el tipo o la variante. Mientras tanto la prótesis queda sin precio y la orden no se puede aceptar.';
let removible;

test('CA-075 / V-155: con catalogo.gestionar el editor avisa de la celda sin precio y ofrece activarla',{timeout:180000},async()=>{
 const s=await entrar('admin-lab');
 try{
  assert.ok(s.session.lab_capabilities.includes('catalogo.gestionar'));
  removible=await conceptoRemovibleSinCeldas(s.api(f.ctxAdmin));
  const id=await ordenSinCelda(s,f.ctxAdmin,removible);
  await s.page.goto(`${base}/captura/ordenes/${id}?context=${f.ctxAdmin}`);
  const aviso=s.page.getByRole('alertdialog',{name:'Celda sin precio'});await aviso.waitFor({timeout:15000});
  const texto=(await aviso.locator('p').first().textContent()).replace(/\s+/g,' ').trim();
  assert.equal(texto,`No hay precio para ${removible.nombre}, unilateral, 4 a 7 piezas, deducido de los dientes 17, 16, 15, 14 y los ganchos ninguno. ${TAIL_ACTIVAR}`);
  assert.equal(await aviso.getByText('Avise a quien administra el catálogo.').count(),0);
  // Activar abre el catálogo en otra pestaña (la activación la hace quien administra el catálogo, con el precio).
  const popupPromise=s.page.waitForEvent('popup');await aviso.getByRole('button',{name:'Activar esa celda',exact:true}).click();
  const popup=await popupPromise;assert.match(popup.url(),/modulo=configuracion/);assert.match(popup.url(),/pestana=catalogos/);await popup.close();
  // Cerrar lo oculta; la orden no cambia.
  await aviso.getByRole('button',{name:'Cerrar',exact:true}).click();
  assert.equal(await s.page.getByRole('alertdialog',{name:'Celda sin precio'}).count(),0);
  assert.deepEqual(s.errors,[]);
 }finally{await s.page.close();}
});

test('CA-075 / V-156: sin catalogo.gestionar el aviso no ofrece activar y dice a quién avisar',{timeout:180000},async()=>{
 assert.ok(removible,'depende del concepto creado en la prueba anterior');
 const s=await entrar('recepcion');
 try{
  assert.equal(s.session.lab_capabilities.includes('catalogo.gestionar'),false);
  const id=await ordenSinCelda(s,f.ctxRecepcion,removible);
  await s.page.goto(`${base}/captura/ordenes/${id}?context=${f.ctxRecepcion}`);
  const aviso=s.page.getByRole('alertdialog',{name:'Celda sin precio'});await aviso.waitFor({timeout:15000});
  const texto=(await aviso.locator('p').first().textContent()).replace(/\s+/g,' ').trim();
  assert.equal(texto,`No hay precio para ${removible.nombre}, unilateral, 4 a 7 piezas, deducido de los dientes 17, 16, 15, 14 y los ganchos ninguno. ${TAIL_SIN_PERMISO}`);
  assert.equal((await aviso.getByRole('status').textContent()).trim(),'Avise a quien administra el catálogo.');
  assert.equal(await aviso.getByRole('button',{name:'Activar esa celda'}).count(),0);
  assert.equal(await aviso.getByRole('button',{name:'Cerrar',exact:true}).count(),1);
  assert.deepEqual(s.errors,[]);
 }finally{await s.page.close();}
});

test('CA-130 / V-320: quitar la urgencia de un trabajo con % guardado muestra el aviso antes de guardar',{timeout:180000},async()=>{
 const s=await entrar('admin-lab');
 try{
  const api=s.api(f.ctxAdmin),item={id:f.fija,revision:'1'};
  const linea={line_no:1,line_key:randomUUID(),catalog_item_id:item.id,catalog_item_version:item.revision,teeth:[{tooth:11,role:'unidad'}],connectors:[]};
  const creada=await api.post('/captura/ordenes',cuerpo(f.ctxAdmin,[unTrabajo(item,linea,true)]));assert.equal(creada.status,201,JSON.stringify(creada.body));
  const id=creada.body.order_id;
  let dto=(await api.get(`/captura/ordenes/${id}`)).body;
  const urg=await api.post(`/captura/ordenes/${id}/urgencia`,{context_id:f.ctxAdmin,expected_revision:'0',work_id:dto.works[0].work_id,pct:'30',reason:'Urgencia S45 SINTÉTICA'});assert.equal(urg.status,200,JSON.stringify(urg.body));
  dto=(await api.get(`/captura/ordenes/${id}`)).body;
  const cot=await api.post(`/captura/ordenes/${id}/cotizacion`,{context_id:f.ctxAdmin,expected_revision:dto.admin_revision,kind:'guardada',reason:null});assert.equal(cot.status,201,JSON.stringify(cot.body));
  const cotizacionLeida=s.page.waitForResponse(r=>new URL(r.url()).pathname===`/api/v1/captura/ordenes/${id}/cotizacion`&&r.request().method()==='GET').catch(()=>null);
  await s.page.goto(`${base}/captura/ordenes/${id}?context=${f.ctxAdmin}`);
  const urgente=s.page.getByRole('checkbox',{name:'Urgente'});await urgente.waitFor({timeout:15000});
  // La casilla nace sin marcar y se marca cuando llega la orden guardada.
  for(let i=0;i<60&&!await urgente.isChecked();i++)await s.page.waitForTimeout(250);
  assert.equal(await urgente.isChecked(),true);
  // Esperar a que la cotización guardada llegue a la pantalla: sin quitar la marca no hay aviso.
  const aviso=s.page.getByText('Al quitar la urgencia del trabajo 1 se quita su recargo de 30 %.',{exact:true});
  await cotizacionLeida;
  assert.equal(await aviso.count(),0);
  await urgente.uncheck();
  await aviso.waitFor({timeout:15000});
  assert.equal(await aviso.getAttribute('role'),'status');
  // Volver a marcarla retira el aviso.
  await urgente.check();
  assert.equal(await aviso.count(),0);
  assert.deepEqual(s.errors,[]);
 }finally{await s.page.close();}
});
