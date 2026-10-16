import {capturarConfiguracion,restaurarConfiguracion,instalarCalendarioSintetico} from './captura-configuracion-fixture.js';
import test,{before,after}from'node:test';import assert from'node:assert/strict';import{randomUUID}from'node:crypto';import{owner,config,USERS,nuevaApp,cliente,sesion}from'./helpers.js';
let app,http,admin,context,customer,dentist,route,list;
let configuracionPrevia;
before(async()=>{
 configuracionPrevia=await capturarConfiguracion(owner,config.labId,['comercial.precios','comercial.descuento_dentista','ordenes.duplicados','ordenes.presupuestos','finanzas.credito','clientes.estados','laboratorio.calendario']);await instalarCalendarioSintetico(owner,config.labId,USERS.admin);
 app=await nuevaApp({dispatcher:false});http=cliente(app);admin=await sesion('admin');const c=await owner.connect();try{await c.query('BEGIN');
 const source=(await c.query("SELECT cd.customer_id,cd.dentist_id FROM customer_dentists cd JOIN customer_profiles cp ON(cp.laboratory_id,cp.customer_id)=(cd.laboratory_id,cd.customer_id)WHERE cd.laboratory_id=$1 AND cd.active AND cp.code='CLN-001' ORDER BY cd.dentist_id LIMIT 1",[config.labId])).rows[0];assert.ok(source);customer=source.customer_id;dentist=source.dentist_id;context=randomUUID();await c.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,capture_duty)VALUES($1,$2,$3,'lab_staff',$4,'reception')",[config.labId,context,USERS.admin,customer]);for(const permission of['orders.read','orders.create','orders.economy.read'])await c.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,$3)',[config.labId,context,permission]);
 route=(await c.query("SELECT r.id,r.line_id FROM production_routes r JOIN route_versions v ON(v.laboratory_id,v.route_id)=(r.laboratory_id,r.id)JOIN route_nodes n ON(n.laboratory_id,n.route_id,n.version)=(v.laboratory_id,v.route_id,v.version)JOIN stations s ON(s.laboratory_id,s.id)=(n.laboratory_id,n.station_id)WHERE r.laboratory_id=$1 AND r.active AND v.status='publicada'AND s.active ORDER BY r.id,n.ordinal LIMIT 1",[config.labId])).rows[0];assert.ok(route,'Ruta publicada SINTÉTICA requerida');
 list=(await c.query('SELECT coalesce(cp.price_list_id,(SELECT id FROM price_lists WHERE laboratory_id=$1 AND is_default AND active LIMIT 1))AS id FROM customer_profiles cp WHERE laboratory_id=$1 AND customer_id=$2',[config.labId,customer])).rows[0].id;assert.ok(list);
 const operation=randomUUID();await c.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash)VALUES($1,$2,$3,'guardarConfiguracion','incorporacion-circuito-SINTETICO')",[config.labId,USERS.admin,operation]);
 const status=(await c.query('SELECT status FROM customer_profiles WHERE laboratory_id=$1 AND customer_id=$2',[config.labId,customer])).rows[0].status;
 for(const[scope,patch]of[['comercial.precios',{precio_por_segmento:false}],['comercial.descuento_dentista',{activo:false,aplica_sobre_precio_especial:false,tope_pct:'100'}],['ordenes.duplicados',{valor:24,unidad:'horas'}],['ordenes.presupuestos',{vigencia_dias:7}],['finanzas.credito',{bloquear_con_vencido:false,dias_credito_default:30}],['clientes.estados',{[status]:{bloquea_aprobacion:false,descripcion:'Estado SINTÉTICO'}}]]){const current=(await c.query('SELECT v.payload FROM settings_current s JOIN settings_versions v ON(v.laboratory_id,v.scope,v.revision)=(s.laboratory_id,s.scope,s.revision)WHERE s.laboratory_id=$1 AND s.scope=$2',[config.labId,scope])).rows[0]?.payload??{},revision=(await c.query('SELECT(coalesce(max(revision),0)+1)::text AS revision FROM settings_versions WHERE laboratory_id=$1 AND scope=$2',[config.labId,scope])).rows[0].revision;await c.query('INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason)VALUES($1,$2,$3,$4,$5,$6,$7)',[config.labId,scope,revision,JSON.stringify({...current,...patch}),USERS.admin,operation,'Configuración de prueba SINTÉTICA']);await c.query('INSERT INTO settings_current(laboratory_id,scope,revision)VALUES($1,$2,$3)ON CONFLICT(laboratory_id,scope)DO UPDATE SET revision=excluded.revision',[config.labId,scope,revision]);}
 const rev=(await c.query('SELECT coalesce(max(config_revision),0)+1 AS rev FROM incorporation_config_versions WHERE laboratory_id=$1',[config.labId])).rows[0].rev;await c.query("INSERT INTO incorporation_config_versions(laboratory_id,config_revision,mode,reason)VALUES($1,$2,'por_trabajos','Modo SINTÉTICO para incorporación parcial')",[config.labId,rev]);await c.query('INSERT INTO incorporation_config(laboratory_id,config_revision)VALUES($1,$2)ON CONFLICT(laboratory_id)DO UPDATE SET config_revision=excluded.config_revision',[config.labId,rev]);
 await c.query("INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,attributes)VALUES($1,$2,'motivos_correccion_estado','ensayo-circuito','Corrección SINTÉTICA','{}')ON CONFLICT(laboratory_id,catalog_key,code)DO NOTHING",[config.labId,randomUUID()]);await c.query("INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,attributes)VALUES($1,$2,'motivos_cancelacion','s37-matriz','Cancelación S37 SINTÉTICA',$3)ON CONFLICT(laboratory_id,catalog_key,code)DO NOTHING",[config.labId,randomUUID(),JSON.stringify({exige_orden_relacionada:false})]);await c.query("UPDATE operations SET status='confirmed',http_status=200,result='{}' WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3",[config.labId,USERS.admin,operation]);await c.query('COMMIT');
 }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
});after(async()=>{
 try{await restaurarConfiguracion(owner,config.labId,USERS.admin,configuracionPrevia??[]);}
 finally{await app?.close();await owner.end();}
});
const post=(path,body,options={})=>http.post(admin,path,body,{...options,extraHeaders:{...options.extraHeaders,'x-order-context':context}});
async function dto(id){const r=await http.raw(admin,{url:`/api/v1/captura/ordenes/${id}`,headers:{'x-order-context':context}});assert.equal(r.status,200,JSON.stringify(r.body));return r.body;}
async function create({count=2,price='100.00',routing=true,stopAt=null,patient=null,tooth0=11}={}){
 const c=await owner.connect();const items=[];try{await c.query('BEGIN');for(let i=0;i<count;i++){const item=randomUUID();await c.query("INSERT INTO catalog_items(laboratory_id,id,category)VALUES($1,$2,'fija')",[config.labId,item]);await c.query(`INSERT INTO catalog_item_versions(laboratory_id,item_id,version,display_name,unit,details_schema_version,synthetic,enabled,concept_class,search_key,charge_unit,material_mode,restoration_kind,business_days)VALUES($1,$2,1,'Concepto circuito SINTÉTICO','pieza','sin-detalles-v1',true,true,'principal','circuito-sintetico','pieza','no_aplica','definitiva',0)`,[config.labId,item]);await c.query("INSERT INTO catalog_item_version_roles(laboratory_id,item_id,version,role,admits_normal,admits_ausente,admits_implante)VALUES($1,$2,1,'unidad',true,false,false)",[config.labId,item]);await c.query("INSERT INTO price_list_items(laboratory_id,price_list_id,catalog_item_id,price_key,price,zero_declared,zero_reason)VALUES($1,$2,$3,'unico',$4,$5,$6)",[config.labId,list,item,price,price==='0.00',price==='0.00'?'Sin cargo SINTÉTICO declarado':null]);if(routing)await c.query('INSERT INTO catalog_item_routing(laboratory_id,catalog_item_id,line_id,route_id)VALUES($1,$2,$3,$4)',[config.labId,item,route.line_id,route.id]);items.push(item);}await c.query('COMMIT');}catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
 const body={contract_version:'2',context_id:context,customer_id:customer,header:{patient_reference:patient??'Circuito SINTÉTICO '+randomUUID(),requesting_dentist_id:dentist,dentition:'adulta',received_at:null,requested_due_date:null,instructions:null},sent_items:[],tooth_states:[],works:items.map((item,i)=>({client_work_key:randomUUID(),catalog_item_id:item,catalog_item_version:'1',quantity:'1',description:'Trabajo SINTÉTICO '+i,instructions:null,urgent:false,requested_due_date:null,lines:[{line_no:1,line_key:randomUUID(),catalog_item_id:item,catalog_item_version:'1',restoration_kind:'definitiva',arch:'superior',teeth:[{tooth:tooth0+i,role:'unidad'}],connectors:[]}]}))};
 const made=await post('/api/v1/captura/ordenes',body);assert.equal(made.status,201,JSON.stringify(made.body));const id=made.body.order_id;if(stopAt==='borrador')return{id,items,quoteRevision:null};const scan=stopAt==='presupuesto'?null:await post(`/api/v1/captura/ordenes/${id}/escaneos`,{context_id:context,url:'https://example.com/escaneo-circuito-sintetico',replaces_link_id:null});if(scan)assert.equal(scan.status,201,JSON.stringify(scan.body));
 let state;if(stopAt==='presupuesto'){const q0=await post(`/api/v1/captura/ordenes/${id}/cotizacion`,{context_id:context,expected_revision:(await dto(id)).admin_revision,kind:'guardada',reason:null});assert.equal(q0.status,201,JSON.stringify(q0.body));const row=(await owner.query('SELECT o.revision::text,a.current_quote_revision::text AS quote FROM orders o JOIN order_admin a ON(a.laboratory_id,a.order_id)=(o.laboratory_id,o.id)WHERE o.laboratory_id=$1 AND o.id=$2',[config.labId,id])).rows[0];const pub=await post(`/api/v1/captura/ordenes/${id}/presupuesto/publicar`,{context_id:context,expected_revision:row.revision,quote_revision:row.quote});assert.equal(pub.status,200,JSON.stringify(pub.body));return{id,items,quoteRevision:row.quote};}state=await dto(id);const quote=await post(`/api/v1/captura/ordenes/${id}/cotizacion`,{context_id:context,expected_revision:state.admin_revision,kind:'guardada',reason:null});assert.equal(quote.status,201,JSON.stringify(quote.body));assert.equal(quote.body.total,price==='0.00'?'0.00':count===2?'200.00':'100.00');
 state=await dto(id);const sent=await post(`/api/v1/captura/ordenes/${id}/enviar`,{context_id:context,expected_revision:state.revision,attachment_ids:[],scan_link_ids:[scan.body.link_id]});assert.equal(sent.status,200,JSON.stringify(sent.body));return{id,items,quoteRevision:quote.body.quote_revision};
}
async function accept(f){const state=await dto(f.id),date=(await owner.query("SELECT((clock_timestamp()AT TIME ZONE $1)::date+7)::text AS date",[config.laboratoryTimezone])).rows[0].date;const r=await post(`/api/v1/captura/ordenes/${f.id}/aceptacion`,{context_id:context,expected_revision:state.admin_revision,expected_order_revision:state.revision,quote_revision:f.quoteRevision,priority:'normal',site_id:null,observations:null,commitments:state.works.map(w=>({work_id:w.work_id,committed_due_date:date,requested_due_date_response:null,reason_code:'otro',reason:'Fecha manual SINTÉTICA sin recepción'}))});assert.equal(r.status,200,JSON.stringify(r.body));return dto(f.id);}
async function incorporation(f,workIds=null){const state=await dto(f.id);return{path:`/api/v1/captura/ordenes/${f.id}/incorporacion`,body:{context_id:context,expected_revision:state.admin_revision,expected_order_revision:state.revision,quote_revision:f.quoteRevision,work_ids:workIds}};}
async function enableClinic(){
 const r=(await owner.query('SELECT revision::text FROM customer_portal_settings WHERE laboratory_id=$1 AND customer_id=$2',[config.labId,customer])).rows[0]?.revision??'0';
 const response=await http.post(admin,`/api/v1/captura/clientes/${customer}/politicas`,{who_creates_orders:'ambos',clinic_approves_orders:false,visibility:['ordenes'],budget_visibility:'todos',budget_user_id:null,branch_required:false,expected_revision:r,reason:'Política SINTÉTICA cancelación'});assert.equal(response.status,200,JSON.stringify(response.body));
}

async function makeReady(unitId){
 let revision=(await owner.query('SELECT revision::text FROM production_units WHERE laboratory_id=$1 AND id=$2',[config.labId,unitId])).rows[0].revision;
 const tech=await sesion('tecnico'),quality=await sesion('calidad');let atQuality=false;
 for(let i=0;i<30;i++){const r=await http.post(tech,`/api/v1/produccion/unidades/${unitId}/avance`,{expected_revision:revision});if(r.status===409&&r.body.code==='CALIDAD_PENDIENTE'){atQuality=true;break;}assert.equal(r.status,200,JSON.stringify(r.body));revision=r.body.revision;if(r.body.station==='calidad'){atQuality=true;break;}}
 assert.equal(atQuality,true,'La ruta sintética debe alcanzar Calidad mediante avances reales');
 const checks=await http.get(quality,'/api/v1/calidad/checklists');assert.equal(checks.status,200,JSON.stringify(checks.body));const check=checks.body.items[0];assert.ok(check);
 const inspected=await http.post(quality,`/api/v1/calidad/unidades/${unitId}/inspeccion`,{expected_revision:revision,checklist_id:check.id,checklist_version:check.current_version,results:check.items.map(i=>({item_id:i.id,...(i.type==='check'?{checked:true}:{value:'ok'})})),outcome:'aprobada',materials_justification:'Ensayo SINTÉTICO sin receta de materiales'});assert.equal(inspected.status,200,JSON.stringify(inspected.body));assert.equal(inspected.body.status,'lista');
}

// ---- S37-T5: matrices §9.6 (R-187), orden cerrada (R-185) y visibilidad §9.7 (R-188). Fixtures SINTÉTICOS.
const base='/api/v1/captura/ordenes';
const ESTADOS=['borrador','presupuesto','por_aceptar','devuelta','aceptada','produccion','terminada','entregada','cancelada'];
const PROBE=process.env.S37_PROBE==='1';
const probe=(...a)=>{if(PROBE)console.log('PROBE',...a);};
async function ctxFor(userKey,kind,perms,extra={}){const user=USERS[userKey],id=randomUUID();await owner.query('INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,dentist_id,capture_duty)VALUES($1,$2,$3,$4,$5,$6,$7)',[config.labId,id,user,kind,customer,extra.dentist??null,extra.duty??null]);for(const p of perms)await owner.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,$3)',[config.labId,id,p]);return{id,session:await sesion(userKey)};}
const fixtures={};
async function buildStates(){
 fixtures.borrador=await create({count:1,stopAt:'borrador'});fixtures.presupuesto=await create({count:1,stopAt:'presupuesto'});
 fixtures.por_aceptar=await create({count:1});
 fixtures.devuelta=await create({count:1});{const o=await dto(fixtures.devuelta.id);const r=await post(`${base}/${fixtures.devuelta.id}/devolucion`,{context_id:context,expected_revision:o.admin_revision,expected_order_revision:o.revision,observations:'Devolución SINTÉTICA S37',flagged_works:[]});assert.equal(r.status,200,JSON.stringify(r.body));}
 fixtures.aceptada=await create({count:1});await accept(fixtures.aceptada);
 fixtures.produccion=await create({count:1});await accept(fixtures.produccion);{const req=await incorporation(fixtures.produccion);const inc=await post(req.path,req.body);assert.equal(inc.status,200,JSON.stringify(inc.body));}
 fixtures.terminada=await create({count:1});await accept(fixtures.terminada);{const req=await incorporation(fixtures.terminada);const inc=await post(req.path,req.body);assert.equal(inc.status,200,JSON.stringify(inc.body));await makeReady(inc.body.units[0].unit_id);}
 fixtures.entregada=await create({count:1});await accept(fixtures.entregada);{const req=await incorporation(fixtures.entregada);const inc=await post(req.path,req.body);assert.equal(inc.status,200,JSON.stringify(inc.body));await makeReady(inc.body.units[0].unit_id);const d=await http.post(admin,`/api/v1/tablero/ordenes/${fixtures.entregada.id}/entrega`,{received_by:'Recepción SINTÉTICA S37'});assert.equal(d.status,200,JSON.stringify(d.body));}
 fixtures.cancelada=await create({count:1});{const o=await dto(fixtures.cancelada.id);const r=await post(`${base}/${fixtures.cancelada.id}/cancelacion`,{context_id:context,expected_revision:o.admin_revision,reason_code:'s37-matriz',reason_text:'Cancelación S37 SINTÉTICA'});assert.equal(r.status,200,JSON.stringify(r.body));}
}

let readyP=null;const ready=()=>readyP??=(async()=>{await enableClinic();await buildStates();})();
const PNG=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==','base64');
const code=r=>r.body?.code??r.body?.error?.code??null;
async function snapshot(id){const r=await owner.query("SELECT (SELECT revision::text FROM orders WHERE laboratory_id=$1 AND id=$2) rev,(SELECT current_quote_revision::text FROM order_admin WHERE laboratory_id=$1 AND order_id=$2) adm,(SELECT count(*)::int FROM order_notes WHERE laboratory_id=$1 AND order_id=$2) notes,(SELECT count(*)::int FROM order_events WHERE laboratory_id=$1 AND order_id=$2) ev",[config.labId,id]);return r.rows[0];}
function cerradaCommands(f,d){
 const id=f.id,u=`${base}/${id}`;
 return[
  ['editar',()=>post(`${u}/edicion`,{edit:{contract_version:'2',context_id:context,customer_id:d.customer_id,expected_revision:d.revision,reason:'Corrección S37 SINTÉTICA',header:{patient_reference:d.header.patient_reference,requesting_dentist_id:d.header.requesting_dentist_id,dentition:d.header.dentition,received_at:d.header.received_at,requested_due_date:d.header.requested_due_date,instructions:d.header.instructions},tooth_states:d.tooth_states,works:d.works.map(w=>({client_work_key:w.work_id,work_id:w.work_id,catalog_item_id:w.catalog_item_id,catalog_item_version:w.catalog_item_version,quantity:w.quantity,description:w.description,instructions:w.instructions,urgent:w.urgent,requested_due_date:w.requested_due_date,lines:w.lines}))},expected_admin_revision:d.admin_revision,reenviar:false,quote_reference:null})],
  ['archivo (escaneo)',()=>post(`${u}/escaneos`,{context_id:context,url:'https://example.com/cerrada-s37',replaces_link_id:null})],
  ['archivo (subida)',()=>http.raw(admin,{method:'POST',url:`/api/v1/archivos?entidad=orden&id=${id}&nombre=cerrada-s37.png&visibilidad=operacional`,headers:{'content-type':'image/png','idempotency-key':randomUUID()},payload:PNG})],
  ['nota',()=>http.post(admin,`/api/v1/tablero/ordenes/${id}/notas`,{body:'Nota S37 SINTÉTICA',category:'operativa',type:'aviso',priority:'normal'})],
  ['prueba',()=>post(`${u}/pruebas`,{kind:'catalogo',proof_code:'s37',work_id:d.works[0].work_id})],
  ['fecha (ajuste administrativo)',()=>post(`${u}/ajustes-administrativos`,{context_id:context,expected_revision:d.revision,expected_admin_revision:d.admin_revision,kind:'fechas',received_at:null,requested_due_date:null,reason:'Fecha S37 SINTÉTICA'})],
  ['exportar',()=>post(`${u}/exocad/exportar`,{context_id:context,expected_revision:d.revision,work_ids:d.works.map(w=>w.work_id)})],
  ['mensaje',()=>post(`${u}/mensajes`,{text:'Mensaje S37 SINTÉTICO'})],
  ['cotizar',()=>post(`${u}/cotizacion`,{context_id:context,expected_revision:d.admin_revision,kind:'guardada',reason:null})],
  ['devolver',()=>post(`${u}/devolucion`,{context_id:context,expected_revision:d.admin_revision,expected_order_revision:d.revision,observations:'S37',flagged_works:[]})],
 ];
}

// ---------- Tablas literales de la SPEC ----------
// §9.6 filas Cancelar (laboratorio), Descancelar, Reabrir revisión y Anular devolución: código de rechazo por estado (null = permitido).
const BLOQUEO_TERMINADA='ORDEN_TERMINADA',T='TRANSICION_INVALIDA';
const CANCELAR_LAB={borrador:T,presupuesto:null,por_aceptar:null,devuelta:null,aceptada:null,produccion:null,terminada:BLOQUEO_TERMINADA,entregada:T,cancelada:'ORDEN_CANCELADA'};
// §9.6 Cancelar (clínica): solo Por aceptar y Devuelta; el resto «descarta» (borrador) o «solicita» (aceptada, producción): no es cancelación directa.
const CANCELAR_CLINICA={presupuesto:T,por_aceptar:null,devuelta:null,aceptada:T,produccion:T,terminada:BLOQUEO_TERMINADA,entregada:T,cancelada:'ORDEN_CANCELADA'};
const soloEn=(estado)=>Object.fromEntries(ESTADOS.map(s=>[s,s===estado?null:(['terminada','entregada'].includes(s)?BLOQUEO_TERMINADA:T)]));
const ACCIONES={
 cancelar:{ruta:'cancelacion',cap:'cancelar',tabla:CANCELAR_LAB,motivo:'s37-matriz'},
 descancelar:{ruta:'descancelacion',cap:'descancelar',tabla:soloEn('cancelada'),motivo:'ensayo-circuito'},
 reabrir:{ruta:'reabrir-revision',cap:'reabrir',tabla:soloEn('aceptada'),motivo:'ensayo-circuito'},
 anular_devolucion:{ruta:'anular-devolucion',cap:'anular_devolucion',tabla:soloEn('devuelta'),motivo:'ensayo-circuito'},
};
async function reasonBody(id,ctx,accion){const d=await http.raw(admin,{url:`${base}/${id}`,headers:{'x-order-context':context}});return{context_id:ctx,expected_revision:d.body.admin_revision,reason_code:ACCIONES[accion].motivo,reason_text:'Motivo S37 SINTÉTICO'};}
async function capacidades(ses,ctx,id){const r=await http.raw(ses,{url:`${base}/${id}/estado`,headers:{'x-order-context':ctx}});return r;}
let recepcion,clinicaPersonal,clinicaAdmin,clinicaDentista;
async function actores(){if(recepcion)return;
 recepcion=await ctxFor('recepcion','lab_staff',['orders.read'],{duty:'reception'});
 clinicaAdmin=await ctxFor('coordinador','clinic_admin',['orders.read','orders.create','orders.economy.read']);
 clinicaDentista=await ctxFor('calidad','clinic_dentist',['orders.read','orders.create'],{dentist});
 clinicaPersonal=await ctxFor('logistica','clinic_staff',['orders.read','orders.create']);
}

// ---------- CA-187 (R-187, §9.6): comandos por estado y actor ----------
test('CA-187 capacidades del laboratorio con administración: una celda por acción y estado (/estado)',async()=>{await ready();
 for(const[accion,def]of Object.entries(ACCIONES))for(const st of ESTADOS){const r=await capacidades(admin,context,fixtures[st].id);assert.equal(r.status,200,`${accion}/${st} ${JSON.stringify(r.body)}`);const cap=r.body.capabilities[def.cap];const esperado=def.tabla[st];
  assert.equal(cap.allowed,esperado===null,`${accion} en ${st}: ${JSON.stringify(cap)}`);if(esperado!==null)assert.equal(cap.reason,esperado,`${accion} en ${st}`);}
});
test('CA-187 comandos rechazados por estado dan 409 con su código y no escriben (laboratorio con administración)',async()=>{await ready();
 for(const[accion,def]of Object.entries(ACCIONES))for(const st of ESTADOS){const esperado=def.tabla[st];if(esperado===null)continue;
  const before=await snapshot(fixtures[st].id),r=await post(`${base}/${fixtures[st].id}/${def.ruta}`,await reasonBody(fixtures[st].id,context,accion));
  assert.equal(r.status,409,`${accion} en ${st}: ${JSON.stringify(r.body)}`);assert.equal(code(r),esperado,`${accion} en ${st}`);assert.deepEqual(await snapshot(fixtures[st].id),before,`${accion} en ${st} no debe escribir`);}
});
test('CA-187 laboratorio sin ordenes.administrar (Recepción): reabrir, anular devolución y descancelar dan 403 en todos los estados; cancelar sin ordenes.cancelar también',async()=>{await ready();await actores();
 const caps=(await capacidades(recepcion.session,recepcion.id,fixtures.aceptada.id)).body.capabilities;
 for(const[accion,def]of Object.entries(ACCIONES)){if(accion==='cancelar'&&caps.cancelar.allowed)continue;
  for(const st of ESTADOS){if(st==='borrador')continue;const before=await snapshot(fixtures[st].id),r=await http.post(recepcion.session,`${base}/${fixtures[st].id}/${def.ruta}`,await reasonBody(fixtures[st].id,recepcion.id,accion),{extraHeaders:{'x-order-context':recepcion.id}});
   assert.equal(r.status,403,`${accion} en ${st}: ${JSON.stringify(r.body)}`);assert.equal(code(r),'NO_AUTORIZADO');assert.deepEqual(await snapshot(fixtures[st].id),before);}}
});
test('CA-187 clínica: solo cancela en Por aceptar y Devuelta; las demás acciones son 403; sus bloqueos dan 409 sin escribir',async()=>{await ready();await actores();
 for(const[nombre,actor]of[['administrador',clinicaAdmin],['personal',clinicaPersonal]]){
  for(const[accion,def]of Object.entries(ACCIONES))for(const st of ESTADOS){if(st==='borrador')continue;
   const cap=(await capacidades(actor.session,actor.id,fixtures[st].id)).body.capabilities[def.cap];
   if(accion==='cancelar'){assert.equal(cap.allowed,CANCELAR_CLINICA[st]===null,`${nombre} cancelar en ${st}: ${JSON.stringify(cap)}`);
    if(CANCELAR_CLINICA[st]!==null){assert.equal(cap.reason,CANCELAR_CLINICA[st],`${nombre} cancelar en ${st}`);const before=await snapshot(fixtures[st].id),r=await http.post(actor.session,`${base}/${fixtures[st].id}/cancelacion`,await reasonBody(fixtures[st].id,actor.id,'cancelar'),{extraHeaders:{'x-order-context':actor.id}});
     assert.equal(r.status,409,`${nombre} cancelar en ${st}: ${JSON.stringify(r.body)}`);assert.equal(code(r),CANCELAR_CLINICA[st]);assert.deepEqual(await snapshot(fixtures[st].id),before);}}
   else{assert.equal(cap.allowed,false,`${nombre} ${accion} en ${st}`);const before=await snapshot(fixtures[st].id),r=await http.post(actor.session,`${base}/${fixtures[st].id}/${def.ruta}`,await reasonBody(fixtures[st].id,actor.id,accion),{extraHeaders:{'x-order-context':actor.id}});
    assert.equal(r.status,403,`${nombre} ${accion} en ${st}: ${JSON.stringify(r.body)}`);assert.deepEqual(await snapshot(fixtures[st].id),before);}}}
});

// ---------- CA-185 (R-185): orden cerrada ----------
for(const cerrada of['entregada','cancelada'])test(`CA-185 orden ${cerrada}: editar, archivo, nota, prueba, fecha, exportar y mensaje se rechazan sin escribir; leer se permite`,async()=>{await ready();
 const f=fixtures[cerrada],d=await dto(f.id);
 for(const[nombre,run]of cerradaCommands(f,d)){const before=await snapshot(f.id),r=await run();
  assert.equal(r.status,409,`${nombre}: ${JSON.stringify(r.body)}`);
  // La fecha administrativa y la cotización de una entregada se rechazan antes por su regla propia (TRANSICION_INVALIDA / PRECIO_CONGELADO): siguen siendo 409 sin escribir.
  const permitidos=['ORDEN_CERRADA'];if(nombre.startsWith('fecha'))permitidos.push('TRANSICION_INVALIDA');if(nombre==='cotizar'&&cerrada==='entregada')permitidos.push('PRECIO_CONGELADO');
  assert.ok(permitidos.includes(code(r)),`${nombre}: ${code(r)}`);assert.deepEqual(await snapshot(f.id),before,`${nombre} no debe escribir`);}
 for(const ruta of['','/historia','/hoja-produccion','/caso','/archivo-vista']){const r=await http.raw(admin,{url:`${base}/${f.id}${ruta}`,headers:{'x-order-context':context}});assert.equal(r.status,200,`leer ${ruta}`);}
});
for(const cerrada of['entregada','cancelada'])test(`CA-185 orden ${cerrada}: archivar y restaurar en la vista se permiten`,async()=>{await ready();
 const f=fixtures[cerrada],url=`${base}/${f.id}/archivo-vista`,get=()=>http.raw(admin,{url,headers:{'x-order-context':context}});
 let v=await get();assert.equal(v.status,200);assert.equal(v.body.capabilities.can_archive,true,JSON.stringify(v.body.capabilities));
 const a=await post(`${url}/archivar`,{});assert.equal(a.status,200,JSON.stringify(a.body));
 v=await get();assert.equal(v.body.capabilities.can_restore,true,JSON.stringify(v.body.capabilities));
 const r=await post(`${url}/restaurar`,{});assert.equal(r.status,200,JSON.stringify(r.body));
});
// Cubiertos por otras tareas de S37 o sin superficie en el producto (ver informe de la tarea):
for(const cerrada of['entregada','cancelada'])test(`CA-185 orden ${cerrada}: imprimir la hoja de producción y el documento se permite`,async()=>{await ready();
 const f=fixtures[cerrada],hoja=await http.raw(admin,{url:`${base}/${f.id}/hoja-produccion`,headers:{'x-order-context':context}});assert.equal(hoja.status,200,JSON.stringify(hoja.body));
 const doc=await http.raw(admin,{url:`${base}/${f.id}/documento-clinica`,headers:{'x-order-context':context}});assert.equal(doc.status,200,JSON.stringify(doc.body));
 const before=await snapshot(f.id),sent=await post(`${base}/${f.id}/hoja-produccion/impresion`,{context_id:context,expected_revision:hoja.body.revision});
 probe('imprimir',cerrada,sent.status,sent.body);assert.equal(sent.status,200,`imprimir ${cerrada}: ${JSON.stringify(sent.body)}`);
});
for(const cerrada of['entregada','cancelada'])test(`CA-185 orden ${cerrada}: agrupar en un caso se permite`,async()=>{await ready();
 const f=fixtures[cerrada],paciente=(await owner.query('SELECT patient_reference FROM order_header_versions WHERE laboratory_id=$1 AND order_id=$2 AND header_revision=1',[config.labId,f.id])).rows[0].patient_reference,otra=await create({count:1,patient:paciente,tooth0:21});const g=await post('/api/v1/captura/casos',{order_ids:[f.id,otra.id],group_id:null});
 assert.equal(g.status,200,`agrupar ${cerrada}: ${JSON.stringify(g.body)}`);
 const rows=(await owner.query('SELECT order_id FROM order_group_members WHERE laboratory_id=$1 AND order_id=ANY($2::uuid[])',[config.labId,[f.id,otra.id]])).rows;assert.equal(rows.length,2);
});
test.todo('CA-185 repetir solo desde la entregada (CASO-004 sí, CASO-037 y CASO-039 no): lo cubre la tarea de repetición (T6)');

// ---------- CA-188 (R-188, §9.7): qué ve cada actor en cada estado ----------
// Importes visibles (cotización y documento de la clínica) y existencia de la orden, por actor y estado. Política del fixture: presupuesto visible a todos (R-231).
const CON=new Set(['presupuesto','por_aceptar','devuelta','aceptada','produccion','terminada','entregada']);
const VISIBILIDAD={
 lab_econ:{quien:()=>({session:admin,id:context}),orden:'todas',importes:CON,etiquetas:{por_aceptar:'Por aceptar',entregada:'Entregada',cancelada:'Cancelada',produccion:'En producción'}},
 lab_sin_econ:{quien:()=>recepcion,orden:'sin_borrador_ajeno',importes:new Set(),etiquetas:{por_aceptar:'Por aceptar',entregada:'Entregada'}},
 clinica_admin:{quien:()=>clinicaAdmin,orden:'sin_borrador_ajeno',importes:CON,etiquetas:{por_aceptar:'Enviado · en revisión del laboratorio',aceptada:'Aceptado por el laboratorio',entregada:'Entregada',devuelta:'En corrección del laboratorio'}},
 clinica_dentista:{quien:()=>clinicaDentista,orden:'sin_borrador_ajeno',importes:new Set(['presupuesto']),etiquetas:{por_aceptar:'Enviado · en revisión del laboratorio',entregada:'Entregada'}},
 clinica_personal:{quien:()=>clinicaPersonal,orden:'sin_borrador_ajeno',importes:new Set(['presupuesto']),etiquetas:{por_aceptar:'Enviado · en revisión del laboratorio',entregada:'Entregada'}},
};
const hayImportes=body=>/"total"|unit_price|"price"/.test(JSON.stringify(body));
for(const[actor,def]of Object.entries(VISIBILIDAD))test(`CA-188 ${actor}: importes y existencia de la orden en los nueve estados`,async()=>{await ready();await actores();
 const{session,id:ctx}=def.quien();
 for(const st of ESTADOS){const get=ruta=>http.raw(session,{url:`${base}/${fixtures[st].id}${ruta}`,headers:{'x-order-context':ctx}});
  const o=await get('');
  if(st==='borrador'&&def.orden==='sin_borrador_ajeno'){assert.equal(o.status,404,`${actor} no ve el borrador ajeno`);continue;}
  assert.equal(o.status,200,`${actor} ${st}`);
  const etiqueta=def.etiquetas[st];if(etiqueta)assert.equal(o.body.cycle.status_label,etiqueta,`${actor} ${st}`);
  const cot=await get('/cotizacion'),doc=await get('/documento-clinica'),con=def.importes.has(st);
  assert.equal(doc.status,200,`${actor} ${st} documento`);
  if(con){assert.equal(cot.status,200,`${actor} ${st} cotización`);assert.equal(hayImportes(cot.body),true,`${actor} ${st} debe ver importes`);assert.equal(hayImportes(doc.body),true,`${actor} ${st} documento con importes`);assert.equal(o.body.commercial_access,true);}
  else{assert.equal(hayImportes(doc.body),false,`${actor} ${st} documento sin importes`);if(actor==='lab_econ'||actor==='clinica_admin'){assert.equal(cot.status,200);assert.equal(hayImportes(cot.body),false,`${actor} ${st} sin importe`);}else{assert.equal(cot.status,403,`${actor} ${st} cotización`);assert.equal(code(cot),'NO_AUTORIZADO');assert.notEqual(o.body.commercial_access,true);}}
  if(!con)assert.equal(/unit_price|"total"|"price"/.test(JSON.stringify(o.body)),false,`${actor} ${st}: la orden no expone importes`);}
});
test.todo('CA-188 dentista independiente (misma fila que el administrador de la clínica): requiere cliente independiente con grant orders.economy.read; no cubierto en S37-T5');
test.todo('CA-188 R-233: lo cubre captura-portal-cotizacion.test.js (precio aceptado al enviar, replay, personal sin dinero sin cotización)');
test.todo('CA-187 filas de la tabla §9.6 sin función pura ni lista de acciones permitidas en el DTO (R-14): editar, fecha compromiso, trabajos que faltan, subir archivos tras la aceptación');
