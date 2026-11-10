// Cierre 5 · remates (G5R, 2026-10-21): decisión 35 (la ruta heredada no emite orden_enviada), repetición sin motivo (20), pago intacto al descancelar (39)
// y confirmaciones 18. Datos SINTÉTICOS. Cambia temporalmente configuración global (como captura-s39-ciclo): correr en grupo aislado.
import {capturarConfiguracion,restaurarConfiguracion,instalarCalendarioSintetico} from './captura-configuracion-fixture.js';
import test,{before,after}from'node:test';import assert from'node:assert/strict';import{randomUUID}from'node:crypto';import pg from'pg';import{owner,config,USERS,nuevaApp,cliente,sesion,procesarEventos}from'./helpers.js';
let app,http,admin,context,customer,dentist,route,list;
let configuracionPrevia;
before(async()=>{
 configuracionPrevia=await capturarConfiguracion(owner,config.labId,['comercial.precios','comercial.descuento_dentista','clientes.estados','finanzas.credito','laboratorio.calendario','ordenes.repeticion']);await instalarCalendarioSintetico(owner,config.labId,USERS.admin);
 app=await nuevaApp({dispatcher:false});http=cliente(app);admin=await sesion('admin');const c=await owner.connect();try{await c.query('BEGIN');
 const source=(await c.query("SELECT cd.customer_id,cd.dentist_id FROM customer_dentists cd JOIN customer_profiles cp ON(cp.laboratory_id,cp.customer_id)=(cd.laboratory_id,cd.customer_id)WHERE cd.laboratory_id=$1 AND cd.active AND cp.code='CLN-001' ORDER BY cd.dentist_id LIMIT 1",[config.labId])).rows[0];assert.ok(source);customer=source.customer_id;dentist=source.dentist_id;context=randomUUID();await c.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,capture_duty)VALUES($1,$2,$3,'lab_staff',$4,'reception')",[config.labId,context,USERS.admin,customer]);for(const permission of['orders.read','orders.create','orders.economy.read'])await c.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,$3)',[config.labId,context,permission]);
 route=(await c.query("SELECT r.id,r.line_id FROM production_routes r JOIN route_versions v ON(v.laboratory_id,v.route_id)=(r.laboratory_id,r.id)JOIN route_nodes n ON(n.laboratory_id,n.route_id,n.version)=(v.laboratory_id,v.route_id,v.version)JOIN stations s ON(s.laboratory_id,s.id)=(n.laboratory_id,n.station_id)WHERE r.laboratory_id=$1 AND r.active AND v.status='publicada'AND s.active ORDER BY r.id,n.ordinal LIMIT 1",[config.labId])).rows[0];assert.ok(route,'Ruta publicada SINTÉTICA requerida');
 list=(await c.query('SELECT coalesce(cp.price_list_id,(SELECT id FROM price_lists WHERE laboratory_id=$1 AND is_default AND active LIMIT 1))AS id FROM customer_profiles cp WHERE laboratory_id=$1 AND customer_id=$2',[config.labId,customer])).rows[0].id;assert.ok(list);
 const operation=randomUUID();await c.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash)VALUES($1,$2,$3,'guardarConfiguracion','incorporacion-circuito-SINTETICO')",[config.labId,USERS.admin,operation]);
 const status=(await c.query('SELECT status FROM customer_profiles WHERE laboratory_id=$1 AND customer_id=$2',[config.labId,customer])).rows[0].status;
 for(const[scope,patch]of[['comercial.precios',{redondeo:'ninguno',mostrar_iva_incluido:false}],['comercial.descuento_dentista',{activo:false,aplica_sobre_precio_especial:false,tope_pct:'100'}],['ordenes.duplicados',{valor:24,unidad:'horas'}],['ordenes.repeticion',{motivos:[{codigo:'cierre5-rep',trato:'descuento',pct:'10'}]}],['finanzas.credito',{bloquear_con_vencido:false,dias_credito_default:30}],['clientes.estados',{[status]:{bloquea_aprobacion:false,descripcion:'Estado SINTÉTICO'}}]]){const current=(await c.query('SELECT v.payload FROM settings_current s JOIN settings_versions v ON(v.laboratory_id,v.scope,v.revision)=(s.laboratory_id,s.scope,s.revision)WHERE s.laboratory_id=$1 AND s.scope=$2',[config.labId,scope])).rows[0]?.payload??{},revision=(await c.query('SELECT(coalesce(max(revision),0)+1)::text AS revision FROM settings_versions WHERE laboratory_id=$1 AND scope=$2',[config.labId,scope])).rows[0].revision;await c.query('INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason)VALUES($1,$2,$3,$4,$5,$6,$7)',[config.labId,scope,revision,JSON.stringify({...current,...patch}),USERS.admin,operation,'Configuración de prueba SINTÉTICA']);await c.query('INSERT INTO settings_current(laboratory_id,scope,revision)VALUES($1,$2,$3)ON CONFLICT(laboratory_id,scope)DO UPDATE SET revision=excluded.revision',[config.labId,scope,revision]);}
 const rev=(await c.query('SELECT coalesce(max(config_revision),0)+1 AS rev FROM incorporation_config_versions WHERE laboratory_id=$1',[config.labId])).rows[0].rev;await c.query("INSERT INTO incorporation_config_versions(laboratory_id,config_revision,mode,reason)VALUES($1,$2,'por_trabajos','Modo SINTÉTICO para incorporación parcial')",[config.labId,rev]);await c.query('INSERT INTO incorporation_config(laboratory_id,config_revision)VALUES($1,$2)ON CONFLICT(laboratory_id)DO UPDATE SET config_revision=excluded.config_revision',[config.labId,rev]);
 await c.query("INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,attributes)VALUES($1,$2,'motivos_correccion_estado','ensayo-circuito','Corrección SINTÉTICA','{}')ON CONFLICT(laboratory_id,catalog_key,code)DO NOTHING",[config.labId,randomUUID()]);await c.query("UPDATE operations SET status='confirmed',http_status=200,result='{}' WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3",[config.labId,USERS.admin,operation]);await c.query('COMMIT');
 }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
});after(async()=>{
 await restaurarConfiguracion(owner,config.labId,USERS.admin,configuracionPrevia??[]);await app?.close();await owner.end();});
const post=(path,body,options={})=>http.post(admin,path,body,{...options,extraHeaders:{...options.extraHeaders,'x-order-context':context}});
async function dto(id){const r=await http.raw(admin,{url:`/api/v1/captura/ordenes/${id}`,headers:{'x-order-context':context}});assert.equal(r.status,200,JSON.stringify(r.body));return r.body;}
async function create({count=2,price='100.00',routing=true}={}){
 const c=await owner.connect();const items=[];try{await c.query('BEGIN');for(let i=0;i<count;i++){const item=randomUUID();await c.query("INSERT INTO catalog_items(laboratory_id,id,category)VALUES($1,$2,'fija')",[config.labId,item]);await c.query(`INSERT INTO catalog_item_versions(laboratory_id,item_id,version,display_name,unit,details_schema_version,synthetic,enabled,concept_class,search_key,charge_unit,material_mode,restoration_kind,business_days)VALUES($1,$2,1,'Concepto circuito SINTÉTICO','pieza','sin-detalles-v1',true,true,'principal','circuito-sintetico','pieza','no_aplica','definitiva',0)`,[config.labId,item]);await c.query("INSERT INTO catalog_item_version_roles(laboratory_id,item_id,version,role,admits_normal,admits_ausente,admits_implante)VALUES($1,$2,1,'unidad',true,false,false)",[config.labId,item]);await c.query("INSERT INTO price_list_items(laboratory_id,price_list_id,catalog_item_id,price_key,price,zero_declared,zero_reason)VALUES($1,$2,$3,'unico',$4,$5,$6)",[config.labId,list,item,price,price==='0.00',price==='0.00'?'Sin cargo SINTÉTICO declarado':null]);if(routing)await c.query('INSERT INTO catalog_item_routing(laboratory_id,catalog_item_id,line_id,route_id)VALUES($1,$2,$3,$4)',[config.labId,item,route.line_id,route.id]);items.push(item);}await c.query('COMMIT');}catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
 const body={contract_version:'2',context_id:context,customer_id:customer,header:{patient_reference:'Circuito SINTÉTICO '+randomUUID(),requesting_dentist_id:dentist,dentition:'adulta',received_at:null,requested_due_date:null,instructions:null},sent_items:[],tooth_states:[],works:items.map((item,i)=>({client_work_key:randomUUID(),catalog_item_id:item,catalog_item_version:'1',quantity:'1',description:'Trabajo SINTÉTICO '+i,instructions:null,urgent:false,requested_due_date:null,lines:[{line_no:1,line_key:randomUUID(),catalog_item_id:item,catalog_item_version:'1',restoration_kind:'definitiva',arch:'superior',teeth:[{tooth:11+i,role:'unidad'}],connectors:[]}]}))};
 const made=await post('/api/v1/captura/ordenes',body);assert.equal(made.status,201,JSON.stringify(made.body));const id=made.body.order_id;const scan=await post(`/api/v1/captura/ordenes/${id}/escaneos`,{context_id:context,url:'https://example.com/escaneo-circuito-sintetico',replaces_link_id:null});assert.equal(scan.status,201,JSON.stringify(scan.body));
 let state=await dto(id);const quote=await post(`/api/v1/captura/ordenes/${id}/cotizacion`,{context_id:context,expected_revision:state.admin_revision,kind:'guardada',reason:null});assert.equal(quote.status,201,JSON.stringify(quote.body));assert.equal(quote.body.total,price==='0.00'?'0.00':count===2?'200.00':'100.00');
 state=await dto(id);const sent=await post(`/api/v1/captura/ordenes/${id}/enviar`,{context_id:context,expected_revision:state.revision,attachment_ids:[],scan_link_ids:[scan.body.link_id]});assert.equal(sent.status,200,JSON.stringify(sent.body));return{id,items,quoteRevision:quote.body.quote_revision};
}
async function accept(f){const state=await dto(f.id),date=(await owner.query("SELECT((clock_timestamp()AT TIME ZONE $1)::date+7)::text AS date",[config.laboratoryTimezone])).rows[0].date;const r=await post(`/api/v1/captura/ordenes/${f.id}/aceptacion`,{context_id:context,expected_revision:state.admin_revision,expected_order_revision:state.revision,expected_order_revision:state.revision,quote_revision:f.quoteRevision,priority:'normal',site_id:null,observations:null,commitments:state.works.map(w=>({work_id:w.work_id,committed_due_date:date,requested_due_date_response:null,reason_code:'otro',reason:'Fecha manual SINTÉTICA sin recepción'}))});assert.equal(r.status,200,JSON.stringify(r.body));return dto(f.id);}
async function incorporation(f,workIds=null){const state=await dto(f.id);return{path:`/api/v1/captura/ordenes/${f.id}/incorporacion`,body:{context_id:context,expected_revision:state.admin_revision,expected_order_revision:state.revision,quote_revision:f.quoteRevision,work_ids:workIds}};}
async function enableClinic(){
 const r=(await owner.query('SELECT revision::text FROM customer_portal_settings WHERE laboratory_id=$1 AND customer_id=$2',[config.labId,customer])).rows[0]?.revision??'0';
 const response=await http.post(admin,`/api/v1/captura/clientes/${customer}/politicas`,{who_creates_orders:'ambos',clinic_approves_orders:false,visibility:['ordenes'],budget_visibility:'todos',budget_user_id:null,branch_required:false,expected_revision:r,reason:'Política SINTÉTICA cancelación'});assert.equal(response.status,200,JSON.stringify(response.body));
}
async function reasonFixture(){await owner.query("INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,attributes)VALUES($1,$2,'motivos_cancelacion','cancel-s37','Cancelación SINTÉTICA',$3)ON CONFLICT(laboratory_id,catalog_key,code)DO NOTHING",[config.labId,randomUUID(),JSON.stringify({exige_orden_relacionada:false})]);}
async function cancel(f,key=randomUUID()){const d=await dto(f.id);return post(`/api/v1/captura/ordenes/${f.id}/cancelacion`,{context_id:context,expected_revision:d.admin_revision,reason_code:'cancel-s37',reason_text:'Motivo S37 SINTÉTICO'},{key});}
async function incorporate(f){await accept(f);const req=await incorporation(f);const r=await post(req.path,req.body);assert.equal(r.status,200,JSON.stringify(r.body));return r.body;}
async function makeReady(unitId){
 let revision=(await owner.query('SELECT revision::text FROM production_units WHERE laboratory_id=$1 AND id=$2',[config.labId,unitId])).rows[0].revision;
 const tech=await sesion('tecnico'),quality=await sesion('calidad');let atQuality=false;
 for(let i=0;i<30;i++){const r=await http.post(tech,`/api/v1/produccion/unidades/${unitId}/avance`,{expected_revision:revision});if(r.status===409&&r.body.code==='CALIDAD_PENDIENTE'){atQuality=true;break;}assert.equal(r.status,200,JSON.stringify(r.body));revision=r.body.revision;if(r.body.station==='calidad'){atQuality=true;break;}}
 assert.equal(atQuality,true,'La ruta sintética debe alcanzar Calidad mediante avances reales');
 const checks=await http.get(quality,'/api/v1/calidad/checklists');assert.equal(checks.status,200,JSON.stringify(checks.body));const check=checks.body.items[0];assert.ok(check);
 const inspected=await http.post(quality,`/api/v1/calidad/unidades/${unitId}/inspeccion`,{expected_revision:revision,checklist_id:check.id,checklist_version:check.current_version,results:check.items.map(i=>({item_id:i.id,...(i.type==='check'?{checked:true}:{value:'ok'})})),outcome:'aprobada',materials_justification:'Ensayo SINTÉTICO sin receta de materiales'});assert.equal(inspected.status,200,JSON.stringify(inspected.body));assert.equal(inspected.body.status,'lista');
}
const U=id=>`/api/v1/captura/ordenes/${id}`;
const reasonBody=async(f,extra={})=>({context_id:context,expected_revision:(await dto(f.id)).admin_revision,reason_code:'ensayo-circuito',reason_text:'Motivo S37 SINTÉTICO',...extra});
const codigo=r=>r.body?.code;
async function entregarUnidad(unitId){await owner.query("UPDATE production_units SET status='entregada',quality_status='aprobada',delivered_at=clock_timestamp(),revision=revision+1 WHERE laboratory_id=$1 AND id=$2",[config.labId,unitId]);}
async function eventos(id,type){return(await owner.query('SELECT id,detail FROM order_events WHERE laboratory_id=$1 AND order_id=$2 AND type=$3',[config.labId,id,type])).rows;}
async function conRolAdministrar(fn){
 const role=randomUUID(),ctx=randomUUID();
 await owner.query('INSERT INTO roles(laboratory_id,id,label)VALUES($1,$2,$3)',[config.labId,role,'Administrador de órdenes S37 SINTÉTICO']);
 await owner.query("INSERT INTO role_permissions(id,laboratory_id,role_id,permission,scope,dentist_id)VALUES($1,$2,$3,'ordenes.administrar','laboratorio',NULL)",[randomUUID(),config.labId,role]);
 await owner.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,capture_duty)VALUES($1,$2,$3,'lab_staff',$4,'reception')",[config.labId,ctx,USERS.coordinador,customer]);
 for(const p of['orders.read','orders.create'])await owner.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,$3)',[config.labId,ctx,p]);
 try{return await fn({role,ctx,asignar:()=>owner.query('INSERT INTO user_roles(laboratory_id,user_id,role_id)VALUES($1,$2,$3)',[config.labId,USERS.coordinador,role])});}
 finally{await owner.query('DELETE FROM user_roles WHERE laboratory_id=$1 AND role_id=$2',[config.labId,role]);await owner.query('DELETE FROM role_permissions WHERE laboratory_id=$1 AND role_id=$2',[config.labId,role]);await owner.query('DELETE FROM roles WHERE laboratory_id=$1 AND id=$2',[config.labId,role]);}
}
async function portalCtx(userKey,kind='clinic_admin'){const ctx=randomUUID();await owner.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id)VALUES($1,$2,$3,$4,$5)",[config.labId,ctx,USERS[userKey],kind,customer]);for(const p of['orders.read','orders.create'])await owner.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,$3)',[config.labId,ctx,p]);return{session:await sesion(userKey),ctx};}

import{capturarOrden as capturarHeredada}from'./helpers.js';
import{errorDientesFueraAlCambiarDenticion}from'../src/captura-errors.js';
import{avisoTemporalesOmitidos}from'../../../shared/captura-exocad-xml.mjs';
const eventosEnviada=id=>owner.query("SELECT count(*)::int AS n FROM business_events WHERE laboratory_id=$1 AND order_id=$2 AND type='orden_enviada'",[config.labId,id]).then(r=>r.rows[0].n);
test('decisión 35: la ruta heredada POST /orders ya no emite orden_enviada al crear (el ayudante de pruebas sí lo registra como fixture)',async()=>{
 const sin=await capturarHeredada(http,await sesion('recepcion'),{emitirEvento:false});
 assert.equal(await eventosEnviada(sin.orderId),0,'la ruta heredada no debe emitir orden_enviada');
 const con=await capturarHeredada(http,await sesion('recepcion'));
 assert.equal(await eventosEnviada(con.orderId),1,'el ayudante registra un solo evento de fixture');
});
test('decisión 20 (repetición): sin motivo responde 422 MOTIVO_REQUERIDO con el texto literal y no crea la orden',async()=>{
 await owner.query("INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,attributes)VALUES($1,$2,'motivos_repeticion','cierre5-rep','Repetición SINTÉTICA','{\"causa\":\"laboratorio\"}')ON CONFLICT(laboratory_id,catalog_key,code)DO NOTHING",[config.labId,randomUUID()]);
 const f=await create({count:1});await incorporate(f);
 const unit=(await owner.query('SELECT id FROM production_units WHERE laboratory_id=$1 AND order_id=$2',[config.labId,f.id])).rows[0].id;await entregarUnidad(unit);
 const nc=await http.post(await sesion('calidad'),'/api/v1/calidad/no-conformidades',{unit_id:unit,severity:'mayor',description:'Defecto posterior a la entrega · SINTÉTICO'});assert.equal(nc.status,201,JSON.stringify(nc.body));
 const d=await dto(f.id),workId=(await owner.query('SELECT id FROM works WHERE laboratory_id=$1 AND order_id=$2',[config.labId,f.id])).rows[0].id,nueva=randomUUID();
 const capture={contract_version:'2',context_id:context,customer_id:customer,header:{patient_reference:'Repetición SINTÉTICA '+randomUUID(),requesting_dentist_id:dentist,dentition:'adulta',received_at:null,requested_due_date:null,instructions:null},tooth_states:[],
  works:[{client_work_key:nueva,catalog_item_id:f.items[0],catalog_item_version:'1',quantity:'1',urgent:false,lines:[{line_no:1,line_key:randomUUID(),catalog_item_id:f.items[0],catalog_item_version:'1',restoration_kind:'definitiva',arch:'superior',teeth:[{tooth:11,role:'unidad'}],connectors:[]}]}]};
 const antes=(await owner.query('SELECT count(*)::int AS n FROM order_repetitions WHERE laboratory_id=$1',[config.labId])).rows[0].n;
 for(const motivo of[{},{reason_code:''}]){
  const r=await post(`${U(f.id)}/repeticiones`,{capture,original_order_revision:d.revision,nonconformity_id:nc.body.nc_id,work_mappings:[{original_work_id:workId,client_work_key:nueva}],...motivo});
  assert.equal(r.status,422,JSON.stringify(r.body));assert.equal(r.body.code,'MOTIVO_REQUERIDO');assert.equal(r.body.message,'Escriba el motivo de la repetición.');
 }
 assert.equal((await owner.query('SELECT count(*)::int AS n FROM order_repetitions WHERE laboratory_id=$1',[config.labId])).rows[0].n,antes);
});
test('decisión 39: descancelar una orden con pago aplicado deja el pago idéntico y amount_source vuelve a cotizacion',async()=>{
 await reasonFixture();const f=await create({count:2});await accept(f);
 const c0=(await owner.query('SELECT customer_id FROM orders WHERE laboratory_id=$1 AND id=$2',[config.labId,f.id])).rows[0].customer_id;
 const cx=await owner.connect();let chargeId;
 try{await cx.query('BEGIN');const{operacion}=await import('../src/semillas/_util.js');
  const opC=await operacion(cx,config,{actor:USERS.finanzas,command:'registrarPago'}),opP=await operacion(cx,config,{actor:USERS.finanzas,command:'registrarPago'}),opA=await operacion(cx,config,{actor:USERS.finanzas,command:'aplicarPago'});
  const ctxF=(await cx.query("SELECT id FROM order_contexts WHERE laboratory_id=$1 AND user_id=$2 AND kind='lab_admin'",[config.labId,USERS.finanzas])).rows[0].id;
  chargeId=randomUUID();const pago=randomUUID();
  await cx.query("INSERT INTO charges(laboratory_id,id,customer_id,order_id,kind,concept,amount,issued_on,due_date,created_by,operation_id)VALUES($1,$2,$3,$4,'orden','Cargo SINTÉTICO cierre5',200,current_date,current_date+30,$5,$6)",[config.labId,chargeId,c0,f.id,USERS.finanzas,opC]);
  await cx.query("INSERT INTO payments(laboratory_id,id,customer_id,amount,method,received_on,context_id,recorded_by,operation_id)VALUES($1,$2,$3,120,'efectivo',current_date,$4,$5,$6)",[config.labId,pago,c0,ctxF,USERS.finanzas,opP]);
  await cx.query('INSERT INTO payment_applications(laboratory_id,id,payment_id,charge_id,amount,applied_by,operation_id)VALUES($1,$2,$3,$4,120,$5,$6)',[config.labId,randomUUID(),pago,chargeId,USERS.finanzas,opA]);
  await cx.query('COMMIT');}catch(e){await cx.query('ROLLBACK');throw e;}finally{cx.release();}
 const pagos=async()=>({p:(await owner.query('SELECT p.id,p.amount::text,p.customer_id FROM payments p JOIN payment_applications a ON(a.laboratory_id,a.payment_id)=(p.laboratory_id,p.id)WHERE a.laboratory_id=$1 AND a.charge_id=$2 ORDER BY p.id',[config.labId,chargeId])).rows,
  a:(await owner.query('SELECT id,payment_id,charge_id,amount::text FROM payment_applications WHERE laboratory_id=$1 AND charge_id=$2 ORDER BY id',[config.labId,chargeId])).rows});
 const antes=await pagos(),src=async()=>(await owner.query('SELECT amount::text,amount_source FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',[config.labId,f.id])).rows[0];
 const base=await src();assert.equal(base.amount_source,'cotizacion');assert.equal(antes.a.length,1);
 const cancelada=await cancel(f);assert.equal(cancelada.status,200,JSON.stringify(cancelada.body));
 const d=await post(`${U(f.id)}/descancelacion`,await reasonBody(f));assert.equal(d.status,200,JSON.stringify(d.body));
 assert.deepEqual(await pagos(),antes,'el pago aplicado sigue igual (mismas filas e importes)');
 assert.deepEqual(await src(),base);
});
test('decisión 18: los dientes de avisos y textos salen en orden de boca (18→28, 38→48)',()=>{
 const e=errorDientesFueraAlCambiarDenticion('infantil',[48,38,21,11,18,28]);
 assert.equal(e.message,'Con la dentición infantil quedan fuera los dientes 18, 11, 21, 28, 38 y 48. Quítelos de sus líneas antes de cambiarla.');
 assert.deepEqual(e.field_errors[0].dientes,[18,11,21,28,38,48]);
 assert.ok(avisoTemporalesOmitidos([{tooth:65},{tooth:55},{tooth:16}]).includes('dientes temporales 16, 55 y 65'));
});

test('decisión 48 (R-236, CA-236): las dos listas de motivos son las confirmadas, cerradas y con «Otro» al final',async()=>{
 const lista=async kind=>(await owner.query("SELECT code,label FROM capture_system_reasons WHERE kind=$1 ORDER BY code='otro',label",[kind])).rows.map(r=>r.label);
 assert.deepEqual(await lista('descuento'),['Cliente frecuente','Cortesía','Otro']);
 assert.deepEqual(await lista('fecha_compromiso'),['Cambio en el trabajo','Falta de material','Llegó el trabajo físico','Petición de la clínica','Urgencia','Otro']);
 await assert.rejects(owner.query("INSERT INTO capture_system_reasons(kind,code,label)VALUES('reembolso','x','X')"),/check/i,'solo las dos listas');
 await assert.rejects(owner.query("UPDATE capture_system_reasons SET label='Cortesía SINTÉTICA' WHERE kind='descuento' AND code='cortesia'"),'la lista no se edita');
});
test('decisión 47 b (V-224): la copia explícita se compara también al editarla como borrador; un borrador común idéntico sigue guardándose (CA-163)',async()=>{
 const f=await create({count:1});
 const prop=await http.raw(admin,{url:`/api/v1/captura/ordenes/${f.id}/duplicacion`,headers:{'x-order-context':context}});assert.equal(prop.status,200,JSON.stringify(prop.body));
 const identico={contract_version:'2',context_id:context,...structuredClone(prop.body.proposal)};
 // Un borrador común (no copia) idéntico a una orden existente se guarda: no cuenta como orden existente para nadie.
 const comun=await post('/api/v1/captura/ordenes',identico);assert.equal(comun.status,201,JSON.stringify(comun.body));
 // La copia explícita guardada con un cambio no choca.
 const cambiado=structuredClone(identico);cambiado.header.patient_reference+=' copia distinta SINTÉTICA';
 const copia=await post('/api/v1/captura/ordenes',{...cambiado,duplicate_source_id:f.id});assert.equal(copia.status,201,JSON.stringify(copia.body));
 const guardada=(await owner.query('SELECT duplicate_source_id FROM orders WHERE laboratory_id=$1 AND id=$2',[config.labId,copia.body.order_id])).rows[0];assert.equal(guardada.duplicate_source_id,f.id);
 assert.equal((await owner.query('SELECT duplicate_source_id FROM orders WHERE laboratory_id=$1 AND id=$2',[config.labId,comun.body.order_id])).rows[0].duplicate_source_id,null);
 // Al editarla para quitar el cambio queda igual a la orden existente: 409 DUPLICADO y la edición no se aplica.
 const estado=await dto(copia.body.order_id),antes=estado.header.patient_reference;
 const editado=structuredClone(identico);editado.expected_revision=estado.revision;editado.reason='Edición SINTÉTICA hacia el duplicado';
 editado.works.forEach((w,i)=>{w.work_id=copia.body.works[i].work_id;});
 const r=await post(`/api/v1/captura/ordenes/${copia.body.order_id}`,editado);assert.equal(r.status,409,JSON.stringify(r.body));assert.equal(r.body.code,'DUPLICADO');
 assert.equal((await dto(copia.body.order_id)).header.patient_reference,antes,'la edición rechazada no se aplicó');
 // El borrador común idéntico también se puede seguir editando sin chocar.
 const sc=await dto(comun.body.order_id),ec=structuredClone(identico);ec.expected_revision=sc.revision;ec.reason='Edición SINTÉTICA de borrador común';ec.works.forEach((w,i)=>{w.work_id=comun.body.works[i].work_id;});
 const ok=await post(`/api/v1/captura/ordenes/${comun.body.order_id}`,ec);assert.equal(ok.status,200,JSON.stringify(ok.body));
});
