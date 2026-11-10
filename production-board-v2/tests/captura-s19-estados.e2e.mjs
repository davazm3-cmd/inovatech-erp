import {capturarConfiguracion,restaurarConfiguracion,habilitarUrgenciaClientesSintetica,instalarCalendarioSintetico} from '../apps/api/test-erp/captura-configuracion-fixture.js';
import test,{before,after}from'node:test';import{chromium}from'playwright';import assert from'node:assert/strict';import{randomUUID}from'node:crypto';import{owner,config,USERS,nuevaApp,cliente,sesion}from'../apps/api/test-erp/helpers.js';
const env=process.env;
if(!/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(env.ERP_DB_NAME??'')||!/^302[1-9]$/.test(env.ERP_WEB_PORT??'')||!env.ERP_OIDC_PORT)
 throw new Error('S19 estados en navegador exige arnés aislado.');
const base=`http://127.0.0.1:${env.ERP_WEB_PORT}`;
let app,http,admin,context,customer,dentist,route,list;
let configuracionPrevia,incorporationConfigBefore;
before(async()=>{
 // Aceptar propone fechas y necesita calendario (decisión de David, 2026-10-19).
 await instalarCalendarioSintetico(owner,config.labId,USERS.admin);
 // La urgencia está apagada por cliente hasta encenderla en Configuración (Decisión de David, 2026-10-19).
 await habilitarUrgenciaClientesSintetica(owner,config.labId,USERS.admin);
 configuracionPrevia=await capturarConfiguracion(owner,config.labId,['comercial.precios','comercial.descuento_dentista','clientes.estados','finanzas.credito','ordenes.duplicados']);
 incorporationConfigBefore=(await owner.query('SELECT config_revision::text FROM incorporation_config WHERE laboratory_id=$1',[config.labId])).rows[0]?.config_revision??null;
 app=await nuevaApp({dispatcher:false});http=cliente(app);admin=await sesion('admin');const c=await owner.connect();try{await c.query('BEGIN');
 const source=(await c.query("SELECT cd.customer_id,cd.dentist_id FROM customer_dentists cd JOIN customers cu ON(cu.laboratory_id,cu.id)=(cd.laboratory_id,cd.customer_id) WHERE cd.laboratory_id=$1 AND cd.active AND cu.kind='clinic' ORDER BY cd.customer_id,cd.dentist_id LIMIT 1",[config.labId])).rows[0];assert.ok(source);customer=source.customer_id;dentist=source.dentist_id;context=randomUUID();await c.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,capture_duty)VALUES($1,$2,$3,'lab_staff',$4,'reception')",[config.labId,context,USERS.admin,customer]);for(const permission of['orders.read','orders.create','orders.economy.read'])await c.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,$3)',[config.labId,context,permission]);
 route=(await c.query("SELECT r.id,r.line_id FROM production_routes r JOIN route_versions v ON(v.laboratory_id,v.route_id)=(r.laboratory_id,r.id)JOIN route_nodes n ON(n.laboratory_id,n.route_id,n.version)=(v.laboratory_id,v.route_id,v.version)JOIN stations s ON(s.laboratory_id,s.id)=(n.laboratory_id,n.station_id)WHERE r.laboratory_id=$1 AND r.active AND v.status='publicada'AND s.active ORDER BY r.id,n.ordinal LIMIT 1",[config.labId])).rows[0];assert.ok(route,'Ruta publicada SINTÉTICA requerida');
 list=(await c.query('SELECT coalesce(cp.price_list_id,(SELECT id FROM price_lists WHERE laboratory_id=$1 AND is_default AND active LIMIT 1))AS id FROM customer_profiles cp WHERE laboratory_id=$1 AND customer_id=$2',[config.labId,customer])).rows[0].id;assert.ok(list);
 const operation=randomUUID();await c.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash)VALUES($1,$2,$3,'guardarConfiguracion','estados-circuito-SINTETICO')",[config.labId,USERS.admin,operation]);
 const status=(await c.query('SELECT status FROM customer_profiles WHERE laboratory_id=$1 AND customer_id=$2',[config.labId,customer])).rows[0].status;
 for(const[scope,patch]of[['comercial.precios',{redondeo:'ninguno',mostrar_iva_incluido:false}],['comercial.descuento_dentista',{activo:false,aplica_sobre_precio_especial:false,tope_pct:'100'}],['ordenes.duplicados',{valor:24,unidad:'horas'}],['finanzas.credito',{bloquear_con_vencido:false,dias_credito_default:30}],['clientes.estados',{[status]:{bloquea_aprobacion:false,descripcion:'Estado SINTÉTICO'}}]]){const current=(await c.query('SELECT v.payload FROM settings_current s JOIN settings_versions v ON(v.laboratory_id,v.scope,v.revision)=(s.laboratory_id,s.scope,s.revision)WHERE s.laboratory_id=$1 AND s.scope=$2',[config.labId,scope])).rows[0]?.payload??{},revision=(await c.query('SELECT(coalesce(max(revision),0)+1)::text AS revision FROM settings_versions WHERE laboratory_id=$1 AND scope=$2',[config.labId,scope])).rows[0].revision;await c.query('INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason)VALUES($1,$2,$3,$4,$5,$6,$7)',[config.labId,scope,revision,JSON.stringify({...current,...patch}),USERS.admin,operation,'Configuración de prueba SINTÉTICA']);await c.query('INSERT INTO settings_current(laboratory_id,scope,revision)VALUES($1,$2,$3)ON CONFLICT(laboratory_id,scope)DO UPDATE SET revision=excluded.revision',[config.labId,scope,revision]);}
 const rev=(await c.query('SELECT coalesce(max(config_revision),0)+1 AS rev FROM incorporation_config_versions WHERE laboratory_id=$1',[config.labId])).rows[0].rev;await c.query("INSERT INTO incorporation_config_versions(laboratory_id,config_revision,mode,reason)VALUES($1,$2,'por_trabajos','Modo SINTÉTICO para incorporación parcial')",[config.labId,rev]);await c.query('INSERT INTO incorporation_config(laboratory_id,config_revision)VALUES($1,$2)ON CONFLICT(laboratory_id)DO UPDATE SET config_revision=excluded.config_revision',[config.labId,rev]);
 await c.query("INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,attributes)VALUES($1,$2,'motivos_correccion_estado','ensayo-circuito','Corrección SINTÉTICA','{}')ON CONFLICT(laboratory_id,catalog_key,code)DO NOTHING",[config.labId,randomUUID()]);await c.query("UPDATE operations SET status='confirmed',http_status=200,result='{}' WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3",[config.labId,USERS.admin,operation]);await c.query('COMMIT');
 }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
});after(async()=>{
 try{
  if(incorporationConfigBefore===null)await owner.query('DELETE FROM incorporation_config WHERE laboratory_id=$1',[config.labId]);
  else await owner.query('UPDATE incorporation_config SET config_revision=$2 WHERE laboratory_id=$1',[config.labId,incorporationConfigBefore]);
  await restaurarConfiguracion(owner,config.labId,USERS.admin,configuracionPrevia??[]);
 }finally{await app?.close();await owner.end();}
});
const post=(path,body,options={})=>http.post(admin,path,body,{...options,extraHeaders:{...options.extraHeaders,'x-order-context':context}});
async function dto(id){const r=await http.raw(admin,{url:`/api/v1/captura/ordenes/${id}`,headers:{'x-order-context':context}});assert.equal(r.status,200,JSON.stringify(r.body));return r.body;}
async function create({categories=['fija','fija'],price='100.00',routing=true,urgent=[]}={}){const count=categories.length;
 const c=await owner.connect();const items=[];try{await c.query('BEGIN');for(let i=0;i<count;i++){const item=randomUUID();await c.query("INSERT INTO catalog_items(laboratory_id,id,category)VALUES($1,$2,$3)",[config.labId,item,categories[i]]);await c.query(`INSERT INTO catalog_item_versions(laboratory_id,item_id,version,display_name,unit,details_schema_version,synthetic,enabled,concept_class,search_key,charge_unit,material_mode,restoration_kind,business_days)VALUES($1,$2,1,'Concepto circuito SINTÉTICO','pieza','sin-detalles-v1',true,true,'principal','circuito-sintetico','pieza','no_aplica','definitiva',0)`,[config.labId,item]);await c.query("INSERT INTO catalog_item_version_roles(laboratory_id,item_id,version,role,admits_normal,admits_ausente,admits_implante)VALUES($1,$2,1,'unidad',true,false,false)",[config.labId,item]);await c.query("INSERT INTO price_list_items(laboratory_id,price_list_id,catalog_item_id,price_key,price,zero_declared,zero_reason)VALUES($1,$2,$3,'unico',$4,$5,$6)",[config.labId,list,item,price,price==='0.00',price==='0.00'?'Sin cargo SINTÉTICO declarado':null]);if(routing)await c.query('INSERT INTO catalog_item_routing(laboratory_id,catalog_item_id,line_id,route_id)VALUES($1,$2,$3,$4)',[config.labId,item,route.line_id,route.id]);items.push(item);}await c.query('COMMIT');}catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
 const body={contract_version:'2',context_id:context,customer_id:customer,header:{patient_reference:'Circuito SINTÉTICO '+randomUUID(),requesting_dentist_id:dentist,dentition:'adulta',received_at:null,requested_due_date:null,instructions:null},sent_items:[],tooth_states:[],works:items.map((item,i)=>({client_work_key:randomUUID(),catalog_item_id:item,catalog_item_version:'1',quantity:'1',description:'Trabajo SINTÉTICO '+i,instructions:null,urgent:urgent.includes(i),requested_due_date:null,lines:[{line_no:1,line_key:randomUUID(),catalog_item_id:item,catalog_item_version:'1',restoration_kind:'definitiva',arch:'superior',teeth:[{tooth:11+i,role:'unidad'}],connectors:[]}]}))};
 const made=await post('/api/v1/captura/ordenes',body);assert.equal(made.status,201,JSON.stringify(made.body));const id=made.body.order_id;const scan=await post(`/api/v1/captura/ordenes/${id}/escaneos`,{context_id:context,url:'https://example.com/escaneo-circuito-sintetico',replaces_link_id:null});assert.equal(scan.status,201,JSON.stringify(scan.body));
 let state=await dto(id);for(const i of urgent){const marked=await post(`/api/v1/captura/ordenes/${id}/urgencia`,{context_id:context,expected_revision:(await owner.query('SELECT coalesce((SELECT revision FROM capture_commercial_state WHERE laboratory_id=$1 AND order_id=$2),0)::text revision',[config.labId,id])).rows[0].revision,work_id:state.works[i].work_id,pct:'20',reason:'Urgencia SINTÉTICA S19'});assert.equal(marked.status,200,JSON.stringify(marked.body));state=await dto(id);}
 const quote=await post(`/api/v1/captura/ordenes/${id}/cotizacion`,{context_id:context,expected_revision:state.admin_revision,kind:'guardada',reason:null});assert.equal(quote.status,201,JSON.stringify(quote.body));if(!urgent.length)assert.equal(quote.body.total,price==='0.00'?'0.00':count===2?'200.00':'100.00');
 state=await dto(id);const sent=await post(`/api/v1/captura/ordenes/${id}/enviar`,{context_id:context,expected_revision:state.revision,attachment_ids:[],scan_link_ids:[scan.body.link_id]});assert.equal(sent.status,200,JSON.stringify(sent.body));return{id,items,quoteRevision:quote.body.quote_revision};
}
async function accept(f){const state=await dto(f.id),date=(await owner.query("SELECT((clock_timestamp()AT TIME ZONE $1)::date+7)::text AS date",[config.laboratoryTimezone])).rows[0].date;const r=await post(`/api/v1/captura/ordenes/${f.id}/aceptacion`,{context_id:context,expected_revision:state.admin_revision,expected_order_revision:state.revision,quote_revision:f.quoteRevision,priority:'normal',site_id:null,observations:null,commitments:state.works.map(w=>({work_id:w.work_id,committed_due_date:date,requested_due_date_response:null,reason_code:'otro',reason:'Fecha manual SINTÉTICA sin recepción'}))});assert.equal(r.status,200,JSON.stringify(r.body));return dto(f.id);}
async function incorporation(f,workIds=null){const state=await dto(f.id);return{path:`/api/v1/captura/ordenes/${f.id}/incorporacion`,body:{context_id:context,expected_revision:state.admin_revision,expected_order_revision:state.revision,quote_revision:f.quoteRevision,work_ids:workIds}};}
test('S19 CA183/CA184 navegador: indicadores sin cambio de estado y estado, urgencia y compromiso por trabajo',{timeout:240000},async()=>{
 let browser;
 try{
  const f=await create({categories:['fija','removible'],urgent:[1]});
  // Prueba de catálogo SINTÉTICA ligada al trabajo removible (el que seguirá aceptado).
  const initial=await dto(f.id),removable=initial.works[1],code='p-'+randomUUID().slice(0,8),channel='c-'+randomUUID().slice(0,8);
  await owner.query("INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,attributes)VALUES($1,$2,'pruebas',$3,'Prueba S19 SINTÉTICA',$4)",[config.labId,randomUUID(),code,{tipos_trabajo:['removible']}]);
  await owner.query("INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label)VALUES($1,$2,'canales_contacto',$3,'Canal S19 SINTÉTICO')",[config.labId,randomUUID(),channel]);
  const added=await post(`/api/v1/captura/ordenes/${f.id}/pruebas`,{context_id:context,kind:'catalogo',proof_code:code,work_id:removable.work_id});assert.equal(added.status,201,JSON.stringify(added.body));
  const accepted=await accept(f),fixed=accepted.works[0].work_id;
  const request=await incorporation(f,[fixed]),inc=await post(request.path,request.body);assert.equal(inc.status,200,JSON.stringify(inc.body));
  const unit=inc.body.units[0].unit_id;
  const end=(await owner.query(`SELECT n.ordinal,n.station_id FROM production_units pu JOIN route_nodes n ON(n.laboratory_id,n.route_id,n.version)=(pu.laboratory_id,pu.route_id,pu.route_version)JOIN stations s ON(s.laboratory_id,s.id)=(n.laboratory_id,n.station_id)WHERE pu.laboratory_id=$1 AND pu.id=$2 AND s.kind='entrega' ORDER BY n.ordinal DESC LIMIT 1`,[config.labId,unit])).rows[0];assert.ok(end);
  // Atajo de lectura (mismo que captura-indicadores.test.js): avanza solo la UP real creada por la incorporación nativa.
  await owner.query("UPDATE production_units SET node_ordinal=$3,station_id=$4,status='lista',quality_status='aprobada',revision=revision+1 WHERE laboratory_id=$1 AND id=$2",[config.labId,unit,end.ordinal,end.station_id]);
  await owner.query("UPDATE production_units SET status='entregada',quality_status='aprobada',delivered_at=clock_timestamp(),revision=revision+1 WHERE laboratory_id=$1 AND id=$2",[config.labId,unit]);
  const before=await dto(f.id);
  const sent=await post(`/api/v1/captura/ordenes/${f.id}/pruebas/${added.body.proof_id}/eventos`,{context_id:context,expected_revision:'0',kind:'enviada',channel_code:channel});assert.equal(sent.status,200,JSON.stringify(sent.body));
  const state=await dto(f.id);
  assert.equal(state.cycle.status,'en_produccion');assert.equal(state.cycle.status,before.cycle.status,'la prueba enviada no cambia el estado');
  assert.deepEqual(state.cycle.indicators.map(i=>i.label).sort(),['Entregada en parte, 1 de 2','Prueba enviada al dentista','Urgente']);
  browser=await chromium.launch();const page=await (await browser.newContext()).newPage();page.setDefaultTimeout(30000);
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(`${base}/captura/ordenes`);
  await page.getByRole('button',{name:'Iniciar sesión',exact:true}).click();
  await page.waitForURL(url=>url.port===String(env.ERP_OIDC_PORT));
  await page.locator('#username').fill('admin-lab');await page.locator('#password').fill('Sintetico-local-123!');await page.locator('#kc-login').click();
  await page.waitForURL(url=>url.toString().startsWith(base));
  await page.goto(`${base}/captura/ordenes/${f.id}?context=${context}`);
  await page.getByText(`Referencia: ${f.id}`).waitFor({timeout:15000}).catch(async()=>assert.fail('Sin orden: '+await page.locator('body').innerText()));
  const section=page.locator('[data-capture-id="captura.captura-orden-page.pantalla-estado-orden"]');
  assert.match(await section.locator('[data-capture-id="captura.captura-orden-page.estado-ciclo"]').innerText(),new RegExp(state.cycle.status_label.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')));
  const indicators=section.getByRole('list',{name:'Indicadores de la orden'});
  await indicators.getByText('Prueba enviada al dentista',{exact:true}).waitFor();await indicators.getByText('Entregada en parte, 1 de 2',{exact:true}).waitFor();
  await indicators.getByText('Urgente',{exact:true}).waitFor();assert.equal(await indicators.locator('li').count(),3,'los dos indicadores de CA-183 más el de urgencia del trabajo removible');
  const works=section.getByRole('list',{name:'Estado de cada trabajo'});assert.equal(await works.locator('li').count(),2,'ningún trabajo queda oculto');
  const rows=await works.locator('li').allInnerTexts(),a=state.works[0],b=state.works[1];
  assert.match(rows[0],/^Trabajo 1: /);assert.ok(rows[0].includes('Entregado'),rows[0]);assert.ok(rows[0].includes('Normal'),rows[0]);assert.ok(rows[0].includes(`Fecha compromiso: ${a.committed_due_date}`),rows[0]);
  assert.match(rows[1],/^Trabajo 2: /);assert.ok(rows[1].includes('Aceptado'),rows[1]);assert.ok(rows[1].includes('Urgente'),rows[1]);assert.ok(rows[1].includes(`Fecha compromiso: ${b.committed_due_date}`),rows[1]);
  assert.equal(a.status,'entregado');assert.equal(b.status,'aceptado');assert.deepEqual(errors,[]);
 }finally{await browser?.close();}
});
