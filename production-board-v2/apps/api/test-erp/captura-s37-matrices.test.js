import {capturarConfiguracion,restaurarConfiguracion,instalarCalendarioSintetico} from './captura-configuracion-fixture.js';
import test,{before,after}from'node:test';import assert from'node:assert/strict';import{randomUUID}from'node:crypto';import{owner,config,USERS,nuevaApp,cliente,sesion}from'./helpers.js';
let app,http,admin,context,customer,dentist,route,list;
let configuracionPrevia;
before(async()=>{
 configuracionPrevia=await capturarConfiguracion(owner,config.labId,['comercial.precios','ordenes.duplicados','ordenes.presupuestos','finanzas.credito','clientes.estados','laboratorio.calendario','clientes.independientes']);await instalarCalendarioSintetico(owner,config.labId,USERS.admin);
 app=await nuevaApp({dispatcher:false});http=cliente(app);admin=await sesion('admin');const c=await owner.connect();try{await c.query('BEGIN');
 const source=(await c.query("SELECT cd.customer_id,cd.dentist_id FROM customer_dentists cd JOIN customer_profiles cp ON(cp.laboratory_id,cp.customer_id)=(cd.laboratory_id,cd.customer_id)WHERE cd.laboratory_id=$1 AND cd.active AND cp.code='CLN-001' ORDER BY cd.dentist_id LIMIT 1",[config.labId])).rows[0];assert.ok(source);customer=source.customer_id;dentist=source.dentist_id;context=randomUUID();await c.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,capture_duty)VALUES($1,$2,$3,'lab_staff',$4,'reception')",[config.labId,context,USERS.admin,customer]);for(const permission of['orders.read','orders.create','orders.economy.read'])await c.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,$3)',[config.labId,context,permission]);
 route=(await c.query("SELECT r.id,r.line_id FROM production_routes r JOIN route_versions v ON(v.laboratory_id,v.route_id)=(r.laboratory_id,r.id)JOIN route_nodes n ON(n.laboratory_id,n.route_id,n.version)=(v.laboratory_id,v.route_id,v.version)JOIN stations s ON(s.laboratory_id,s.id)=(n.laboratory_id,n.station_id)WHERE r.laboratory_id=$1 AND r.active AND v.status='publicada'AND s.active ORDER BY r.id,n.ordinal LIMIT 1",[config.labId])).rows[0];assert.ok(route,'Ruta publicada SINTÉTICA requerida');
 list=(await c.query('SELECT coalesce(cp.price_list_id,(SELECT id FROM price_lists WHERE laboratory_id=$1 AND is_default AND active LIMIT 1))AS id FROM customer_profiles cp WHERE laboratory_id=$1 AND customer_id=$2',[config.labId,customer])).rows[0].id;assert.ok(list);
 const operation=randomUUID();await c.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash)VALUES($1,$2,$3,'guardarConfiguracion','incorporacion-circuito-SINTETICO')",[config.labId,USERS.admin,operation]);
 const status=(await c.query('SELECT status FROM customer_profiles WHERE laboratory_id=$1 AND customer_id=$2',[config.labId,customer])).rows[0].status;
 for(const[scope,patch]of[['comercial.precios',{redondeo:'ninguno',mostrar_iva_incluido:false}],['ordenes.duplicados',{valor:24,unidad:'horas'}],['ordenes.presupuestos',{vigencia_dias:7}],['finanzas.credito',{bloquear_con_vencido:false,dias_credito_default:30}],['clientes.estados',{[status]:{bloquea_aprobacion:false,descripcion:'Estado SINTÉTICO'}}],['clientes.independientes',{permitir_independientes:true,portal_independientes:true}]]){const current=(await c.query('SELECT v.payload FROM settings_current s JOIN settings_versions v ON(v.laboratory_id,v.scope,v.revision)=(s.laboratory_id,s.scope,s.revision)WHERE s.laboratory_id=$1 AND s.scope=$2',[config.labId,scope])).rows[0]?.payload??{},revision=(await c.query('SELECT(coalesce(max(revision),0)+1)::text AS revision FROM settings_versions WHERE laboratory_id=$1 AND scope=$2',[config.labId,scope])).rows[0].revision;await c.query('INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason)VALUES($1,$2,$3,$4,$5,$6,$7)',[config.labId,scope,revision,JSON.stringify({...current,...patch}),USERS.admin,operation,'Configuración de prueba SINTÉTICA']);await c.query('INSERT INTO settings_current(laboratory_id,scope,revision)VALUES($1,$2,$3)ON CONFLICT(laboratory_id,scope)DO UPDATE SET revision=excluded.revision',[config.labId,scope,revision]);}
 const rev=(await c.query('SELECT coalesce(max(config_revision),0)+1 AS rev FROM incorporation_config_versions WHERE laboratory_id=$1',[config.labId])).rows[0].rev;await c.query("INSERT INTO incorporation_config_versions(laboratory_id,config_revision,mode,reason)VALUES($1,$2,'por_trabajos','Modo SINTÉTICO para incorporación parcial')",[config.labId,rev]);await c.query('INSERT INTO incorporation_config(laboratory_id,config_revision)VALUES($1,$2)ON CONFLICT(laboratory_id)DO UPDATE SET config_revision=excluded.config_revision',[config.labId,rev]);
 await c.query("INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,attributes)VALUES($1,$2,'motivos_correccion_estado','ensayo-circuito','Corrección SINTÉTICA','{}')ON CONFLICT(laboratory_id,catalog_key,code)DO NOTHING",[config.labId,randomUUID()]);await c.query("INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,attributes)VALUES($1,$2,'motivos_cancelacion','s37-matriz','Cancelación S37 SINTÉTICA',$3)ON CONFLICT(laboratory_id,catalog_key,code)DO NOTHING",[config.labId,randomUUID(),JSON.stringify({exige_orden_relacionada:false})]);await c.query("UPDATE operations SET status='confirmed',http_status=200,result='{}' WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3",[config.labId,USERS.admin,operation]);await c.query('COMMIT');
 }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
});after(async()=>{
 try{await restaurarConfiguracion(owner,config.labId,USERS.admin,configuracionPrevia??[]);}
 finally{await app?.close();await owner.end();}
});
const post=(path,body,options={})=>http.post(admin,path,body,{...options,extraHeaders:{...options.extraHeaders,'x-order-context':context}});
async function dto(id){const r=await http.raw(admin,{url:`/api/v1/captura/ordenes/${id}`,headers:{'x-order-context':context}});assert.equal(r.status,200,JSON.stringify(r.body));return r.body;}
async function create({count=2,price='100.00',routing=true,stopAt=null,patient=null,tooth0=11,by=null}={}){
 const c=await owner.connect();const items=[];try{await c.query('BEGIN');for(let i=0;i<count;i++){const item=randomUUID();await c.query("INSERT INTO catalog_items(laboratory_id,id,category)VALUES($1,$2,'fija')",[config.labId,item]);await c.query(`INSERT INTO catalog_item_versions(laboratory_id,item_id,version,display_name,unit,details_schema_version,synthetic,enabled,concept_class,search_key,charge_unit,material_mode,restoration_kind,business_days)VALUES($1,$2,1,'Concepto circuito SINTÉTICO','pieza','sin-detalles-v1',true,true,'principal','circuito-sintetico','pieza','no_aplica','definitiva',0)`,[config.labId,item]);await c.query("INSERT INTO catalog_item_version_roles(laboratory_id,item_id,version,role,admits_normal,admits_ausente,admits_implante)VALUES($1,$2,1,'unidad',true,false,false)",[config.labId,item]);await c.query("INSERT INTO price_list_items(laboratory_id,price_list_id,catalog_item_id,price_key,price,zero_declared,zero_reason)VALUES($1,$2,$3,'unico',$4,$5,$6)",[config.labId,by?.list??list,item,price,price==='0.00',price==='0.00'?'Sin cargo SINTÉTICO declarado':null]);if(routing)await c.query('INSERT INTO catalog_item_routing(laboratory_id,catalog_item_id,line_id,route_id)VALUES($1,$2,$3,$4)',[config.labId,item,route.line_id,route.id]);items.push(item);}await c.query('COMMIT');}catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
 const body={contract_version:'2',context_id:by?.ctx?.id??context,customer_id:by?.customer??customer,header:{patient_reference:patient??'Circuito SINTÉTICO '+randomUUID(),requesting_dentist_id:by?.dentist??dentist,dentition:'adulta',received_at:null,requested_due_date:null,instructions:null},sent_items:[],tooth_states:[],works:items.map((item,i)=>({client_work_key:randomUUID(),catalog_item_id:item,catalog_item_version:'1',quantity:'1',description:'Trabajo SINTÉTICO '+i,instructions:null,requested_due_date:null,lines:[{line_no:1,line_key:randomUUID(),catalog_item_id:item,catalog_item_version:'1',restoration_kind:'definitiva',arch:'superior',teeth:[{tooth:tooth0+i,role:'unidad'}],connectors:[]}]}))};
 const P=by?.ctx?(p,b,o={})=>http.post(by.ctx.session,p,b,{...o,extraHeaders:{...o.extraHeaders,'x-order-context':by.ctx.id}}):post,cx=by?.ctx?.id??context;if(by?.economy){const prev=await P('/api/v1/captura/ordenes/cotizacion-previa',body);assert.equal(prev.status,200,JSON.stringify(prev.body));body.quote_reference=prev.body.quote_reference;}const made=await P('/api/v1/captura/ordenes',body);assert.equal(made.status,201,JSON.stringify(made.body));const id=made.body.order_id;if(stopAt==='borrador')return{id,items,quoteRevision:null};const scan=stopAt==='presupuesto'?null:await P(`/api/v1/captura/ordenes/${id}/escaneos`,{context_id:cx,url:'https://example.com/escaneo-circuito-sintetico',replaces_link_id:null});if(scan)assert.equal(scan.status,201,JSON.stringify(scan.body));
 let state;if(by?.ctx){const st0=(await http.raw(by.ctx.session,{url:`/api/v1/captura/ordenes/${id}`,headers:{'x-order-context':cx}})).body;let qr;if(by.economy){const prev=await P(`/api/v1/captura/ordenes/${id}/cotizacion-portal/preview`,{context_id:cx,expected_revision:st0.revision});assert.equal(prev.status,200,JSON.stringify(prev.body));qr=prev.body.quote_reference;}const sentP=await P(`/api/v1/captura/ordenes/${id}/enviar`,{context_id:cx,expected_revision:st0.revision,attachment_ids:[],scan_link_ids:[scan.body.link_id],...(qr?{quote_reference:qr}:{})});assert.equal(sentP.status,200,JSON.stringify(sentP.body));state=await dto(id);const qP=await post(`/api/v1/captura/ordenes/${id}/cotizacion`,{context_id:context,expected_revision:state.admin_revision,kind:'guardada',reason:'Actualización de precio SINTÉTICA'});assert.equal(qP.status,201,JSON.stringify(qP.body));return{id,items,quoteRevision:qP.body.quote_revision};}if(stopAt==='presupuesto'){const q0=await post(`/api/v1/captura/ordenes/${id}/cotizacion`,{context_id:context,expected_revision:(await dto(id)).admin_revision,kind:'guardada',reason:null});assert.equal(q0.status,201,JSON.stringify(q0.body));const row=(await owner.query('SELECT o.revision::text,a.current_quote_revision::text AS quote FROM orders o JOIN order_admin a ON(a.laboratory_id,a.order_id)=(o.laboratory_id,o.id)WHERE o.laboratory_id=$1 AND o.id=$2',[config.labId,id])).rows[0];const pub=await post(`/api/v1/captura/ordenes/${id}/presupuesto/publicar`,{context_id:context,expected_revision:row.revision,quote_revision:row.quote});assert.equal(pub.status,200,JSON.stringify(pub.body));return{id,items,quoteRevision:row.quote};}state=await dto(id);const quote=await post(`/api/v1/captura/ordenes/${id}/cotizacion`,{context_id:context,expected_revision:state.admin_revision,kind:'guardada',reason:null});assert.equal(quote.status,201,JSON.stringify(quote.body));assert.equal(quote.body.total,price==='0.00'?'0.00':count===2?'200.00':'100.00');
 state=await dto(id);const sent=await post(`/api/v1/captura/ordenes/${id}/enviar`,{context_id:context,expected_revision:state.revision,attachment_ids:[],scan_link_ids:[scan.body.link_id]});assert.equal(sent.status,200,JSON.stringify(sent.body));return{id,items,quoteRevision:quote.body.quote_revision};
}
async function accept(f){const state=await dto(f.id),date=(await owner.query("SELECT((clock_timestamp()AT TIME ZONE $1)::date+7)::text AS date",[config.laboratoryTimezone])).rows[0].date;const r=await post(`/api/v1/captura/ordenes/${f.id}/aceptacion`,{context_id:context,expected_revision:state.admin_revision,expected_order_revision:state.revision,quote_revision:f.quoteRevision,priority:'normal',site_id:null,observations:null,commitments:state.works.map(w=>({work_id:w.work_id,committed_due_date:date,requested_due_date_response:null,reason_code:'otro',reason:'Fecha manual SINTÉTICA sin recepción'}))});assert.equal(r.status,200,JSON.stringify(r.body));return dto(f.id);}
async function incorporation(f,workIds=null){const state=await dto(f.id);return{path:`/api/v1/captura/ordenes/${f.id}/incorporacion`,body:{context_id:context,expected_revision:state.admin_revision,expected_order_revision:state.revision,quote_revision:f.quoteRevision,work_ids:workIds}};}
async function enableClinic(){
 const r=(await owner.query('SELECT revision::text FROM customer_portal_settings WHERE laboratory_id=$1 AND customer_id=$2',[config.labId,customer])).rows[0]?.revision??'0';
 const response=await http.post(admin,`/api/v1/captura/clientes/${customer}/politicas`,{who_creates_orders:'ambos',visibility:['ordenes'],branch_required:false,expected_revision:r,reason:'Política SINTÉTICA cancelación'});assert.equal(response.status,200,JSON.stringify(response.body));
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
  ['editar',()=>post(`${u}/edicion`,{edit:{contract_version:'2',context_id:context,customer_id:d.customer_id,expected_revision:d.revision,reason:'Corrección S37 SINTÉTICA',header:{patient_reference:d.header.patient_reference,requesting_dentist_id:d.header.requesting_dentist_id,dentition:d.header.dentition,received_at:d.header.received_at,requested_due_date:d.header.requested_due_date,instructions:d.header.instructions},tooth_states:d.tooth_states,works:d.works.map(w=>({client_work_key:w.work_id,work_id:w.work_id,catalog_item_id:w.catalog_item_id,catalog_item_version:w.catalog_item_version,quantity:w.quantity,description:w.description,instructions:w.instructions,requested_due_date:w.requested_due_date,lines:w.lines}))},expected_admin_revision:d.admin_revision,reenviar:false,quote_reference:null})],
  ['archivo (escaneo)',()=>post(`${u}/escaneos`,{context_id:context,url:'https://example.com/cerrada-s37',replaces_link_id:null})],
  ['archivo (subida)',()=>http.raw(admin,{method:'POST',url:`/api/v1/archivos?entidad=orden&id=${id}&nombre=cerrada-s37.png&visibilidad=interna`,headers:{'content-type':'image/png','idempotency-key':randomUUID()},payload:PNG})],
  ['nota',()=>http.post(admin,`/api/v1/tablero/ordenes/${id}/notas`,{body:'Nota S37 SINTÉTICA',category:'operativa',type:'aviso',priority:'normal'})],
  ['prueba',()=>post(`${u}/pruebas`,{kind:'catalogo',proof_code:'s37',work_id:d.works[0].work_id})],
  ['fecha (ajuste administrativo)',()=>post(`${u}/ajustes-administrativos`,{context_id:context,expected_revision:d.revision,expected_admin_revision:d.admin_revision,kind:'fechas',received_at:null,requested_due_date:null,reason:'Fecha S37 SINTÉTICA'})],
  ['exportar',()=>post(`${u}/exocad/exportar`,{context_id:context,expected_revision:d.revision,work_ids:d.works.map(w=>w.work_id)})],
  ['mensaje',()=>post(`${u}/mensajes`,{text:'Mensaje S37 SINTÉTICO'})],
  ['cotizar',()=>post(`${u}/cotizacion`,{context_id:context,expected_revision:d.admin_revision,kind:'guardada',reason:'Actualización de precio SINTÉTICA'})],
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
test('CA-187 laboratorio sin ordenes.administrar (Recepción): reabrir, anular devolución y descancelar dan 403 en todos los estados; cancelar da 403 a quien no tiene ordenes.cancelar (Recepción sí lo tiene desde 2026-12-08; la celda se prueba con un técnico)',async()=>{await ready();await actores();
 const caps=(await capacidades(recepcion.session,recepcion.id,fixtures.aceptada.id)).body.capabilities;
 assert.equal(caps.cancelar.allowed,true,'Recepción cancela desde 2026-12-08 (ACC-01)');
 // Un usuario del laboratorio sin ordenes.cancelar ni ordenes.administrar (técnico): las cuatro acciones, incluida cancelar, dan 403 en todos los estados.
 const sinPermiso=await ctxFor('tecnico','lab_staff',['orders.read'],{duty:'reception'}),tecnico=await sesion('tecnico');
 const permisos=new Set((await http.get(tecnico,'/api/v1/session')).body.lab_capabilities);
 assert.ok(!permisos.has('ordenes.cancelar')&&!permisos.has('ordenes.administrar'),'el usuario de la celda no debe tener los permisos');
 for(const[actor,sesionActor,ctx,acciones]of[['recepción',recepcion.session,recepcion.id,Object.entries(ACCIONES).filter(([k])=>k!=='cancelar')],['sin permisos',tecnico,sinPermiso.id,Object.entries(ACCIONES)]])
 for(const[accion,def]of acciones){
  for(const st of ESTADOS){if(st==='borrador')continue;const before=await snapshot(fixtures[st].id),r=await http.post(sesionActor,`${base}/${fixtures[st].id}/${def.ruta}`,await reasonBody(fixtures[st].id,ctx,accion),{extraHeaders:{'x-order-context':ctx}});
   assert.equal(r.status,403,`${actor} ${accion} en ${st}: ${JSON.stringify(r.body)}`);assert.equal(code(r),'NO_AUTORIZADO');assert.deepEqual(await snapshot(fixtures[st].id),before);}}
});
test('CA-187 clínica: solo cancela en Por aceptar y Devuelta; las demás acciones son 403; sus bloqueos dan 409 sin escribir',async()=>{await ready();await actores();
 for(const[nombre,actor]of[['administrador',clinicaAdmin],['personal',clinicaPersonal]]){
  for(const[accion,def]of Object.entries(ACCIONES))for(const st of ESTADOS){if(st==='borrador')continue;
   // R-231 / V-310: sin la casilla «Mis dentistas ven los precios» el personal no ve el presupuesto publicado: 403 antes que cualquier 409.
   if(st==='presupuesto'&&actor===clinicaPersonal){const sin=await capacidades(actor.session,actor.id,fixtures[st].id);assert.equal(sin.status,403,`${nombre} ${accion} en ${st}: ${JSON.stringify(sin.body)}`);assert.equal(code(sin),'NO_AUTORIZADO');
    const before=await snapshot(fixtures[st].id),r=await http.post(actor.session,`${base}/${fixtures[st].id}/${def.ruta}`,await reasonBody(fixtures[st].id,actor.id,accion),{extraHeaders:{'x-order-context':actor.id}});assert.equal(r.status,403,`${nombre} ${accion} en ${st}: ${JSON.stringify(r.body)}`);assert.equal(code(r),'NO_AUTORIZADO');assert.deepEqual(await snapshot(fixtures[st].id),before);continue;}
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
 await snapshot(f.id);const sent=await post(`${base}/${f.id}/hoja-produccion/impresion`,{context_id:context,expected_revision:hoja.body.revision});
 probe('imprimir',cerrada,sent.status,sent.body);assert.equal(sent.status,200,`imprimir ${cerrada}: ${JSON.stringify(sent.body)}`);
});
for(const cerrada of['entregada','cancelada'])test(`CA-185 orden ${cerrada}: agrupar en un caso se permite`,async()=>{await ready();
 const f=fixtures[cerrada],paciente=(await owner.query('SELECT patient_reference FROM order_header_versions WHERE laboratory_id=$1 AND order_id=$2 AND header_revision=1',[config.labId,f.id])).rows[0].patient_reference,otra=await create({count:1,patient:paciente,tooth0:21});const g=await post('/api/v1/captura/casos',{order_ids:[f.id,otra.id],group_id:null});
 assert.equal(g.status,200,`agrupar ${cerrada}: ${JSON.stringify(g.body)}`);
 const rows=(await owner.query('SELECT order_id FROM order_group_members WHERE laboratory_id=$1 AND order_id=ANY($2::uuid[])',[config.labId,[f.id,otra.id]])).rows;assert.equal(rows.length,2);
});
// CA-185 repetir solo desde la entregada: lo prueba captura-s37-repeticion.test.js (CA-202 y CA-205: 409 TRANSICION_INVALIDA antes de
// entregar o desde una cancelada).

// ---------- CA-188 (R-188, §9.7): qué ve cada actor en cada estado ----------
// Importes visibles (cotización y documento de la clínica) y existencia de la orden, por actor y estado. Casilla «Mis dentistas ven los precios» apagada de fábrica: el presupuesto publicado solo lo ve el administrador de la clínica (R-231; V-310).
const CON=new Set(['presupuesto','por_aceptar','devuelta','aceptada','produccion','terminada','entregada']);
const VISIBILIDAD={
 lab_econ:{quien:()=>({session:admin,id:context}),orden:'todas',importes:CON,etiquetas:{por_aceptar:'Por aceptar',entregada:'Entregada',cancelada:'Cancelada',produccion:'En producción'}},
 lab_sin_econ:{quien:()=>recepcion,orden:'sin_borrador_ajeno',importes:new Set(),etiquetas:{por_aceptar:'Por aceptar',entregada:'Entregada'}},
 clinica_admin:{quien:()=>clinicaAdmin,orden:'sin_borrador_ajeno',importes:CON,etiquetas:{por_aceptar:'Enviado · en revisión del laboratorio',aceptada:'Aceptado por el laboratorio',entregada:'Entregada',devuelta:'En corrección del laboratorio'}},
 // Respuesta 27c (David 2026-10-22): con la casilla «Mis dentistas ven los precios» apagada (de fábrica) el dentista y el personal de la
 // clínica no ven importes ni del presupuesto; encendida, los ven como la administración de la clínica.
 clinica_dentista:{quien:()=>clinicaDentista,sinPresupuesto:true,orden:'sin_borrador_ajeno',importes:new Set(),etiquetas:{por_aceptar:'Enviado · en revisión del laboratorio',entregada:'Entregada'}},
 clinica_personal:{quien:()=>clinicaPersonal,sinPresupuesto:true,orden:'sin_borrador_ajeno',importes:new Set(),etiquetas:{por_aceptar:'Enviado · en revisión del laboratorio',entregada:'Entregada'}},
 clinica_dentista_casilla:{quien:()=>clinicaDentista,casilla:true,orden:'sin_borrador_ajeno',importes:CON,etiquetas:{por_aceptar:'Enviado · en revisión del laboratorio',entregada:'Entregada'}},
 clinica_personal_casilla:{quien:()=>clinicaPersonal,casilla:true,orden:'sin_borrador_ajeno',importes:CON,etiquetas:{por_aceptar:'Enviado · en revisión del laboratorio',entregada:'Entregada'}},
};
const casilla=visible=>owner.query(`INSERT INTO customer_price_visibility_versions(laboratory_id,customer_id,revision,dentists_see_prices,context_id,actor_id)
 SELECT $1,$2,COALESCE(MAX(revision),0)+1,$3,$4,$5 FROM customer_price_visibility_versions WHERE laboratory_id=$1 AND customer_id=$2`,[config.labId,customer,visible,clinicaAdmin.id,USERS.admin]);
const hayImportes=body=>/"total"|unit_price|"price"/.test(JSON.stringify(body));
for(const[actor,def]of Object.entries(VISIBILIDAD))test(`CA-188 ${actor}: importes y existencia de la orden en los nueve estados`,async()=>{await ready();await actores();
 const{session,id:ctx}=def.quien();if(def.casilla)await casilla(true);
 try{for(const st of ESTADOS){const get=ruta=>http.raw(session,{url:`${base}/${fixtures[st].id}${ruta}`,headers:{'x-order-context':ctx}});
  const o=await get('');
  if(st==='borrador'&&def.orden==='sin_borrador_ajeno'){assert.equal(o.status,404,`${actor} no ve el borrador ajeno`);continue;}
  if(st==='presupuesto'&&def.sinPresupuesto){assert.equal(o.status,403,`${actor} no ve el presupuesto sin la casilla (V-310): ${JSON.stringify(o.body)}`);assert.equal(code(o),'NO_AUTORIZADO');const imp=await get('/cotizacion'),docu=await get('/documento-clinica');assert.equal(imp.status,403);assert.equal(docu.status,403);continue;}
  assert.equal(o.status,200,`${actor} ${st}`);
  const etiqueta=def.etiquetas[st];if(etiqueta)assert.equal(o.body.cycle.status_label,etiqueta,`${actor} ${st}`);
  const cot=await get('/cotizacion'),doc=await get('/documento-clinica'),con=def.importes.has(st);
  assert.equal(doc.status,200,`${actor} ${st} documento`);
  if(con){assert.equal(cot.status,200,`${actor} ${st} cotización`);assert.equal(hayImportes(cot.body),true,`${actor} ${st} debe ver importes`);assert.equal(hayImportes(doc.body),true,`${actor} ${st} documento con importes`);assert.equal(o.body.commercial_access,true);}
  else{assert.equal(hayImportes(doc.body),false,`${actor} ${st} documento sin importes`);if(actor==='lab_econ'||actor==='clinica_admin'||def.casilla){assert.equal(cot.status,200);assert.equal(hayImportes(cot.body),false,`${actor} ${st} sin importe`);}else{assert.equal(cot.status,403,`${actor} ${st} cotización`);assert.equal(code(cot),'NO_AUTORIZADO');assert.notEqual(o.body.commercial_access,true);}}
  if(!con)assert.equal(/unit_price|"total"|"price"/.test(JSON.stringify(o.body)),false,`${actor} ${st}: la orden no expone importes`);}
 }finally{if(def.casilla)await casilla(false);}
});

// ---------- S43-T3: CA-187 (§9.6) por la API que ejecuta cada acción; CA-188 dentista independiente y R-233 ----------
const diaLab=async n=>(await owner.query("SELECT((clock_timestamp()AT TIME ZONE $1)::date+$2::int)::text AS d",[config.laboratoryTimezone,n])).rows[0].d;

const cuerpoEdicion=(d,actor)=>({contract_version:'2',context_id:actor.id,customer_id:d.customer_id,expected_revision:d.revision,reason:'Edición S43 SINTÉTICA',header:{patient_reference:d.header.patient_reference,requesting_dentist_id:d.header.requesting_dentist_id,dentition:d.header.dentition,received_at:d.header.received_at,requested_due_date:d.header.requested_due_date,instructions:'Instrucción S43 '+randomUUID().slice(0,8)},tooth_states:d.tooth_states,works:d.works.map(w=>({client_work_key:w.work_id,work_id:w.work_id,catalog_item_id:w.catalog_item_id,catalog_item_version:w.catalog_item_version,quantity:w.quantity,description:w.description,instructions:w.instructions,requested_due_date:w.requested_due_date,lines:w.lines}))});
// Enviadas: POST …/edicion. Borrador y presupuesto: POST …/:id (guardar), que es la ruta que los edita.
async function intentoEditar(f,actor,{guardar=false}={}){const d=await dto(f.id),e=cuerpoEdicion(d,actor);
 if(guardar)return http.post(actor.session,`${base}/${f.id}`,e,{extraHeaders:{'x-order-context':actor.id}});
 return http.post(actor.session,`${base}/${f.id}/edicion`,{edit:e,expected_admin_revision:d.admin_revision,reenviar:false,quote_reference:null},{extraHeaders:{'x-order-context':actor.id}});}
async function intentoCompromiso(f,actor,dias=14){const d=await dto(f.id);return http.post(actor.session,`${base}/${f.id}/ajustes-administrativos`,{context_id:actor.id,expected_revision:d.revision,expected_admin_revision:d.admin_revision,kind:'compromiso',work_id:d.works[0].work_id,committed_due_date:await diaLab(dias),reason_code:'otro',reason:'Compromiso S43 SINTÉTICO'},{extraHeaders:{'x-order-context':actor.id}});}
async function intentoFechas(f,actor,dias=20){const d=await dto(f.id);return http.post(actor.session,`${base}/${f.id}/ajustes-administrativos`,{context_id:actor.id,expected_revision:d.revision,expected_admin_revision:d.admin_revision,kind:'fechas',requested_due_date:await diaLab(dias),reason:'Fecha S43 SINTÉTICA'},{extraHeaders:{'x-order-context':actor.id}});}
async function intentoSubir(f,actor,visibilidad='interna',extra=''){return http.raw(actor.session,{method:'POST',url:`/api/v1/archivos?entidad=orden&id=${f.id}&nombre=s43-${randomUUID().slice(0,6)}.png&visibilidad=${visibilidad}${extra}`,headers:{'content-type':'application/octet-stream','idempotency-key':randomUUID(),'x-order-context':actor.id},payload:PNG});}
async function intentoEnlace(f,actor){return http.post(actor.session,`${base}/${f.id}/escaneos`,{context_id:actor.id,url:'https://example.com/s43-'+randomUUID().slice(0,6),replaces_link_id:null},{extraHeaders:{'x-order-context':actor.id}});}

const labActor=()=>({id:context,session:admin});
const T2='TRANSICION_INVALIDA',CERR='ORDEN_CERRADA',ACE='PEDIDO_ACEPTADO',NOA='NO_AUTORIZADO';
async function escritos(id){const s=await snapshot(id);const r=(await owner.query("SELECT (SELECT count(*)::int FROM attachments WHERE laboratory_id=$1 AND entity='orden' AND entity_id=$2) att,(SELECT count(*)::int FROM order_scan_links WHERE laboratory_id=$1 AND order_id=$2) scans",[config.labId,id])).rows[0];return{...s,...r};}
// Ejecuta una acción y comprueba la celda: esperado=null → 2xx; código → 409/403 sin escribir nada.
async function celda(etiqueta,f,run,esperado){const antes=await escritos(f.id),r=await run();
 if(esperado===null){assert.ok(r.status>=200&&r.status<300,`${etiqueta}: esperaba 2xx y dio ${r.status} ${JSON.stringify(r.body)}`);return r;}
 assert.equal(code(r),esperado,`${etiqueta}: ${r.status} ${JSON.stringify(r.body)}`);assert.equal(r.status,esperado===NOA?403:esperado==='NO_ENCONTRADO'?404:409,etiqueta);
 assert.deepEqual(await escritos(f.id),antes,`${etiqueta}: no debe escribir`);return r;}

// §9.6 «Editar el contenido (laboratorio)»: borrador su autor, presupuesto/por aceptar/devuelta sí, aceptada con motivo, entregada y cancelada no.
// En producción y terminada la SPEC dice «solo fechas e instrucciones comunes». /edicion rechaza con PRECIO_CONGELADO (src/dominio/captura-edicion-nativa.js:38);
// en producción, fechas e instrucciones van por /cabecera-productiva (captura-cambio-productivo.test.js). Terminada responde 409 (decisión de David, 2026-10-21).
const EDITAR_LAB={borrador:null,por_aceptar:null,devuelta:null,aceptada:null,entregada:CERR,cancelada:CERR};
test('CA-187 editar el contenido (laboratorio con ordenes.gestionar): permitido o 409 por estado, sin escribir',async()=>{await ready();
 for(const[st,esperado]of Object.entries(EDITAR_LAB)){const guardar=st==='borrador';
  await celda(`editar ${st}`,fixtures[st],()=>intentoEditar(fixtures[st],labActor(),{guardar}),esperado);}
});
// Decisión de David (2026-10-21): el laboratorio edita el presupuesto publicado por POST …/:id; sigue publicado, con su folio, y la clínica lo convierte después.
test('CA-187 editar (laboratorio) en presupuesto publicado: se guarda y sigue publicado con su folio',async()=>{await ready();const f=fixtures.presupuesto,antes=await dto(f.id),cot=async()=>(await owner.query('SELECT current_quote_revision::text q FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',[config.labId,f.id])).rows[0].q,qAntes=await cot();assert.ok(qAntes,'el fixture publica con cotización');
 const r=await celda('editar presupuesto',f,()=>intentoEditar(f,labActor(),{guardar:true}),null);
 const d=await dto(f.id);assert.equal(r.body.folio,antes.cycle.folio);assert.equal(d.cycle.review_status,'borrador');assert.ok(d.cycle.published_at);assert.equal(BigInt(d.revision),BigInt(antes.revision)+1n);
 assert.notEqual(d.header.instructions,antes.header.instructions);
 // Solo cambió la instrucción común: la cotización sigue vigente y se conserva.
 assert.equal(await cot(),qAntes);
 // Cambiar el diente (contenido cotizable) deja la cotización vieja fuera de vigencia: se retira y la clínica ya no ve ese total.
 const d2=await dto(f.id),e=cuerpoEdicion(d2,labActor());const l0=e.works[0].lines[0],t0=l0.teeth[0].tooth;e.works[0].lines=[{...l0,teeth:[{...l0.teeth[0],tooth:t0%10<7?t0+1:t0-1}]},...e.works[0].lines.slice(1)];
 const r2=await http.post(admin,`${base}/${f.id}`,e,{extraHeaders:{'x-order-context':context}});assert.equal(r2.status,200,JSON.stringify(r2.body));
 const d3=await dto(f.id);assert.ok(d3.works[0].work_revision!==d2.works[0].work_revision,'el trabajo cambió de versión');
 assert.equal(await cot(),null);assert.ok(d3.cycle.published_at);
});
// Decisión de David (2026-10-21, D-CAP-62): Terminada no admite cambios de contenido, fechas ni instrucciones; /edicion responde 409 sin escribir.
test('CA-187 editar (laboratorio) en terminada: 409 PRECIO_CONGELADO sin escribir; fechas 409 TRANSICION_INVALIDA',async()=>{await ready();const f=fixtures.terminada;
 await celda('editar terminada',f,()=>intentoEditar(f,labActor()),'PRECIO_CONGELADO');
 await celda('fechas terminada',f,()=>intentoFechas(f,labActor()),T2);
});
// §9.6 «Cambiar la fecha compromiso (laboratorio, con motivo)»: aceptada, producción y terminada sí; el resto no.
test('CA-187 fecha compromiso (laboratorio): aceptada, producción y terminada sí; borrador, presupuesto, por aceptar, devuelta, entregada y cancelada 409',async()=>{await ready();
 for(const st of ESTADOS){await celda(`compromiso ${st}`,fixtures[st],()=>intentoCompromiso(fixtures[st],labActor()),['aceptada','produccion','terminada'].includes(st)?null:T2);}
});
// Decisión de David (2026-10-21): en Terminada solo cambia la fecha compromiso, con motivo y su registro; prioridad, sede y fechas siguen cerradas.
test('CA-187 fecha compromiso en Terminada: se registra con motivo; prioridad, sede y fechas 409',async()=>{await ready();const f=fixtures.terminada,actor=labActor();
 const meta=await http.raw(actor.session,{method:'GET',url:`${base}/${f.id}/ajustes-administrativos`,headers:{'x-order-context':actor.id}});assert.equal(meta.status,200,JSON.stringify(meta.body));
 assert.equal(meta.body.can_change,false);assert.equal(meta.body.can_change_commitment,true);
 const work=meta.body.works[0].work_id,nueva=await diaLab(30),cuenta=async()=>(await owner.query('SELECT count(*)::int n FROM work_commitment_changes WHERE laboratory_id=$1 AND order_id=$2 AND work_id=$3',[config.labId,f.id,work])).rows[0].n,antes=await cuenta();
 await celda('compromiso terminada',f,()=>intentoCompromiso(f,actor,30),null);
 assert.equal(await cuenta(),antes+1);
 const reg=(await owner.query('SELECT new_date::text d,reason FROM work_commitment_changes WHERE laboratory_id=$1 AND order_id=$2 AND work_id=$3 ORDER BY at DESC LIMIT 1',[config.labId,f.id,work])).rows[0];
 assert.equal(reg.d,nueva);assert.equal(reg.reason,'Compromiso S43 SINTÉTICO');
 const d=await dto(f.id);const otro=async(kind,extra)=>http.post(actor.session,`${base}/${f.id}/ajustes-administrativos`,{context_id:actor.id,expected_revision:d.revision,expected_admin_revision:d.admin_revision,kind,reason:'Ajuste S43 SINTÉTICO',...extra},{extraHeaders:{'x-order-context':actor.id}});
 await celda('prioridad terminada',f,()=>otro('prioridad',{priority:'alta'}),T2);
 await celda('sede terminada',f,()=>otro('sede',{site_id:null}),T2);
});
test('CA-187 subir archivo o enlace (laboratorio): sí hasta Terminada; Entregada y Cancelada 409 ORDEN_CERRADA',async()=>{await ready();
 for(const st of ESTADOS){const esperado=['entregada','cancelada'].includes(st)?CERR:null;
  await celda(`subir ${st}`,fixtures[st],()=>intentoSubir(fixtures[st],labActor()),esperado);
  await celda(`enlace ${st}`,fixtures[st],()=>intentoEnlace(fixtures[st],labActor()),esperado);}
});
test('CA-187 trabajos que faltan: solo en Aceptada y En producción con modo «Por trabajos»; el resto 409 sin escribir',async()=>{await ready();
 const g=await create({count:2});await accept(g);
 const parcial=async(f,ids)=>{const req=await incorporation(f,ids);return post(req.path,req.body);};
 const works=(await dto(g.id)).works.map(w=>w.work_id);
 const primero=await celda('incorporar 1 de 2 (aceptada)',g,()=>parcial(g,[works[0]]),null);assert.equal(primero.body.units.length,1);
 const segundo=await celda('incorporar el que falta (en producción)',g,()=>parcial(g,[works[1]]),null);assert.equal(segundo.body.units.length,1);
 for(const st of['borrador','presupuesto','por_aceptar','devuelta','entregada','cancelada']){const f=fixtures[st];
  const antes=await escritos(f.id),d=await dto(f.id),r=await post(`${base}/${f.id}/incorporacion`,{context_id:context,expected_revision:d.admin_revision,expected_order_revision:d.revision,quote_revision:f.quoteRevision??'1',work_ids:null});
  assert.equal(r.status,409,`incorporar ${st}: ${JSON.stringify(r.body)}`);assert.deepEqual(await escritos(f.id),antes,`incorporar ${st} no debe escribir`);}
 await actores();const f=fixtures.aceptada,d=await dto(f.id),antes=await escritos(f.id);
 const r=await http.post(recepcion.session,`${base}/${f.id}/incorporacion`,{context_id:recepcion.id,expected_revision:d.admin_revision,expected_order_revision:d.revision,quote_revision:f.quoteRevision,work_ids:null},{extraHeaders:{'x-order-context':recepcion.id}});
 assert.equal(r.status,403,JSON.stringify(r.body));assert.deepEqual(await escritos(f.id),antes);
});
test('CA-187 Recepción (sin ordenes.gestionar): editar 403 en todos los estados; subir como el laboratorio salvo borrador ajeno (403) y cerradas (409)',async()=>{await ready();await actores();
 for(const st of ESTADOS){const f=fixtures[st];
  await celda(`recepción editar ${st}`,f,()=>intentoEditar(f,recepcion),NOA);
  await celda(`recepción subir ${st}`,f,()=>intentoSubir(f,recepcion),st==='borrador'?NOA:['entregada','cancelada'].includes(st)?CERR:null);}
});
// Clínica (administrador, dentista, personal) sobre órdenes que NO envió: no edita ni cambia compromiso; sube solo en Por aceptar y Devuelta.
// Decisión 36 (David, 2026-10-21; CA-012): sin autoridad sobre la orden (la envió otro contexto) solo hay 403; el estado no se revela.
const CLINICA_EDITAR={borrador:'NO_ENCONTRADO',presupuesto:T2,por_aceptar:NOA,devuelta:NOA,aceptada:NOA,produccion:NOA,terminada:NOA,entregada:NOA,cancelada:NOA};
const CLINICA_SUBIR={borrador:NOA,presupuesto:T2,por_aceptar:null,devuelta:null,aceptada:ACE,produccion:ACE,terminada:ACE,entregada:CERR,cancelada:CERR};
test('CA-187 clínica sobre órdenes de otro autor: editar, compromiso y subir por estado',async()=>{await ready();await actores();
 for(const[nombre,actor]of[['administrador',clinicaAdmin],['dentista',clinicaDentista],['personal',clinicaPersonal]])for(const st of ESTADOS){const f=fixtures[st];
  // V-310: sin la casilla, el dentista y el personal no ven el presupuesto publicado: 403 (decisión 36).
  const sinVer=st==='presupuesto'&&actor!==clinicaAdmin;
  await celda(`${nombre} editar ${st}`,f,()=>intentoEditar(f,actor),sinVer?NOA:CLINICA_EDITAR[st]);
  await celda(`${nombre} compromiso ${st}`,f,()=>intentoCompromiso(f,actor),NOA);
  await celda(`${nombre} subir ${st}`,f,()=>intentoSubir(f,actor,'compartida'),sinVer?NOA:CLINICA_SUBIR[st]);}
});
test('CA-187 clínica que envió la orden: edita en Por aceptar y Devuelta; en Aceptada solo sube dentro de una solicitud de cambio abierta (R-174)',async()=>{await ready();await actores();
 const by={ctx:clinicaPersonal,customer,dentist,list,economy:false};
 const enviada=await create({count:1,by}),devuelta=await create({count:1,by});
 {const o=await dto(devuelta.id);const r=await post(`${base}/${devuelta.id}/devolucion`,{context_id:context,expected_revision:o.admin_revision,expected_order_revision:o.revision,observations:'Devolución SINTÉTICA S43',flagged_works:[]});assert.equal(r.status,200,JSON.stringify(r.body));}
 const aceptada=await create({count:1,by});await accept(aceptada);
 await celda('autor edita Por aceptar',enviada,()=>intentoEditar(enviada,clinicaPersonal),null);
 await celda('autor edita Devuelta',devuelta,()=>intentoEditar(devuelta,clinicaPersonal),null);
 await celda('autor edita Aceptada',aceptada,()=>intentoEditar(aceptada,clinicaPersonal),ACE);
 await celda('autor sube sin solicitud en Aceptada',aceptada,()=>intentoSubir(aceptada,clinicaPersonal,'compartida'),ACE);
 await celda('autor sube en Por aceptar',enviada,()=>intentoSubir(enviada,clinicaPersonal,'compartida'),null);
 const o=await dto(aceptada.id),sol=await http.post(clinicaPersonal.session,`${base}/${aceptada.id}/solicitudes-cambio`,{context_id:clinicaPersonal.id,expected_order_revision:o.revision,request_kind:'cambio',reason:'Cambio clínico S43 SINTÉTICO'},{extraHeaders:{'x-order-context':clinicaPersonal.id}});
 assert.equal(sol.status,201,JSON.stringify(sol.body));
 await celda('autor sube dentro de la solicitud en Aceptada',aceptada,()=>intentoSubir(aceptada,clinicaPersonal,'compartida',`&solicitud_cambio=${sol.body.request_id}`),null);
 await celda('autor sube con solicitud ajena a otra orden',enviada,()=>intentoSubir(enviada,clinicaPersonal,'compartida',`&solicitud_cambio=${sol.body.request_id}`),T2);
});

// ---------- CA-188 §9.7: dentista independiente ----------
// Dentista independiente: cliente kind=independent_dentist de las semillas, con su contexto y concesiones reales.
let indep=null;const fi={};
async function indepSetup(){if(indep)return indep;
 const row=(await owner.query("SELECT cu.id customer_id,cd.dentist_id FROM customers cu JOIN customer_dentists cd ON(cd.laboratory_id,cd.customer_id)=(cu.laboratory_id,cu.id)WHERE cu.laboratory_id=$1 AND cu.kind='independent_dentist' AND cu.active AND cd.active ORDER BY cu.id,cd.dentist_id LIMIT 1",[config.labId])).rows[0];assert.ok(row,'semilla de dentista independiente requerida');
 const lst=(await owner.query("SELECT coalesce((SELECT price_list_id FROM customer_profiles WHERE laboratory_id=$1 AND customer_id=$2),(SELECT id FROM price_lists WHERE laboratory_id=$1 AND is_default AND active LIMIT 1))AS id",[config.labId,row.customer_id])).rows[0].id;assert.ok(lst);
 const id=randomUUID();await owner.query('INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,dentist_id)VALUES($1,$2,$3,$4,$5,$6)',[config.labId,id,USERS.coordinador,'independent_dentist',row.customer_id,row.dentist_id]);
 for(const perm of['orders.read','orders.create','orders.economy.read'])await owner.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,$3)',[config.labId,id,perm]);
 const ctx={id,session:await sesion('coordinador')};return indep={customer:row.customer_id,dentist:row.dentist_id,list:lst,ctx,economy:true,labCtx:null};}
async function buildIndep(){if(fi.cancelada)return;const by=await indepSetup();
 const labCtx=randomUUID();await owner.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,capture_duty)VALUES($1,$2,$3,'lab_staff',$4,'reception')",[config.labId,labCtx,USERS.admin,by.customer]);for(const perm of['orders.read','orders.create','orders.economy.read'])await owner.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,$3)',[config.labId,labCtx,perm]);
 by.labCtx=labCtx;const save={context,customer,dentist,list};context=labCtx;customer=by.customer;dentist=by.dentist;list=by.list;try{await buildIndepLab(by);}finally{({context,customer,dentist,list}=save);}}
async function buildIndepLab(by){
 fi.borrador=await create({count:1,stopAt:'borrador',by});
fi.presupuesto=await create({count:1,stopAt:'presupuesto'});
 fi.por_aceptar=await create({count:1,by});
 fi.devuelta=await create({count:1,by});{const o=await dto(fi.devuelta.id);const r=await post(`${base}/${fi.devuelta.id}/devolucion`,{context_id:context,expected_revision:o.admin_revision,expected_order_revision:o.revision,observations:'Devolución SINTÉTICA S43',flagged_works:[]});assert.equal(r.status,200,JSON.stringify(r.body));}
 fi.aceptada=await create({count:1,by});await accept(fi.aceptada);
 fi.produccion=await create({count:1,by});await accept(fi.produccion);{const req=await incorporation(fi.produccion);const inc=await post(req.path,req.body);assert.equal(inc.status,200,JSON.stringify(inc.body));}
 fi.terminada=await create({count:1,by});await accept(fi.terminada);{const req=await incorporation(fi.terminada);const inc=await post(req.path,req.body);assert.equal(inc.status,200,JSON.stringify(inc.body));await makeReady(inc.body.units[0].unit_id);}
 fi.entregada=await create({count:1,by});await accept(fi.entregada);{const req=await incorporation(fi.entregada);const inc=await post(req.path,req.body);assert.equal(inc.status,200,JSON.stringify(inc.body));await makeReady(inc.body.units[0].unit_id);const d=await http.post(admin,`/api/v1/tablero/ordenes/${fi.entregada.id}/entrega`,{received_by:'Recepción SINTÉTICA S43'});assert.equal(d.status,200,JSON.stringify(d.body));}
 fi.cancelada=await create({count:1,by});{const o=await dto(fi.cancelada.id);const r=await post(`${base}/${fi.cancelada.id}/cancelacion`,{context_id:context,expected_revision:o.admin_revision,reason_code:'s37-matriz',reason_text:'Cancelación S43 SINTÉTICA'});assert.equal(r.status,200,JSON.stringify(r.body));}
}

const ETIQ_INDEP={borrador:'Borrador',por_aceptar:'Enviado',aceptada:'Aceptado',terminada:'lista para entrega',entregada:'Entregada',cancelada:'Cancelada'};
test('CA-188 dentista independiente: ve lo suyo con precio en cada estado, etiquetas de §9.7 y nada en Cancelada',async()=>{await ready();await buildIndep();const by=indep;
 for(const st of ESTADOS){const get=ruta=>http.raw(by.ctx.session,{url:`${base}/${fi[st].id}${ruta}`,headers:{'x-order-context':by.ctx.id}});
  const o=await get('');assert.equal(o.status,200,`independiente ${st}`);
  if(ETIQ_INDEP[st])assert.ok(o.body.cycle.status_label.toLowerCase().includes(ETIQ_INDEP[st].toLowerCase()),`${st}: etiqueta «${o.body.cycle.status_label}»`);
  const cot=await get('/cotizacion'),doc=await get('/documento-clinica'),con=st!=='cancelada';
  assert.equal(cot.status,200,`${st} cotización`);assert.equal(doc.status,200,`${st} documento`);
  assert.equal(hayImportes(cot.body),con,`${st}: importes de la cotización`);assert.equal(hayImportes(doc.body),con,`${st}: importes del documento`);}
 // No ve lo ajeno: una orden de la clínica CLN-001 no existe para él (404) y un borrador de otro autor tampoco.
 const ajena=await http.raw(by.ctx.session,{url:`${base}/${fixtures.por_aceptar.id}`,headers:{'x-order-context':by.ctx.id}});assert.equal(ajena.status,404);
 const sinContexto=await http.raw(by.ctx.session,{url:`${base}/${fi.por_aceptar.id}`,headers:{'x-order-context':clinicaAdmin.id}});assert.notEqual(sinContexto.status,200);
});
test('CA-188 R-233: «Enviado» muestra el precio que el independiente aceptó al enviar aunque la lista cambie; el laboratorio recotiza y el precio aceptado queda',async()=>{await ready();await buildIndep();const by=indep;
 const{id}={id:fi.por_aceptar.id},get=()=>http.raw(by.ctx.session,{url:`${base}/${id}/cotizacion`,headers:{'x-order-context':by.ctx.id}});
 const antes=(await get()).body;assert.equal(antes.initial?.quote?.kind,'aceptada_portal',JSON.stringify(antes.initial?.quote));assert.equal(antes.initial.quote.total,'100.00');
 const item=fi.por_aceptar.items[0];await owner.query('UPDATE price_list_items SET price=150,revision=revision+1 WHERE laboratory_id=$1 AND price_list_id=$2 AND catalog_item_id=$3',[config.labId,by.list,item]);
 const despues=(await get()).body;assert.equal(despues.initial.quote.total,'100.00','el precio aceptado no cambia con la lista');assert.equal(despues.initial.quote.quote_revision,antes.initial.quote.quote_revision);
 const H={extraHeaders:{'x-order-context':by.labCtx}},ld=(await http.raw(admin,{url:`${base}/${id}`,headers:{'x-order-context':by.labCtx}})).body;
 const rq=await http.post(admin,`${base}/${id}/cotizacion`,{context_id:by.labCtx,expected_revision:ld.admin_revision,kind:'guardada',reason:'Actualización de precio SINTÉTICA'},H);assert.equal(rq.status,201,JSON.stringify(rq.body));
 const fin=(await get()).body;assert.equal(fin.current.quote.total,'150.00','luego de que el laboratorio guarda, el independiente ve el precio nuevo');assert.equal(fin.initial.quote.total,'100.00','el precio aceptado al enviar se conserva');assert.equal(fin.initial.quote.kind,'aceptada_portal');
});
// CA-188 R-233 personal sin precios envía: «sin precio hasta que el laboratorio guarde» lo prueba captura-portal-cotizacion.test.js;
// «luego con precio», el recorrido anterior (el laboratorio guarda y el independiente ve el precio).
