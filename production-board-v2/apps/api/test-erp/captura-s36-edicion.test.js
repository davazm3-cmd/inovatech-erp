import {capturarConfiguracion,restaurarConfiguracion,instalarCalendarioSintetico} from './captura-configuracion-fixture.js';
import test,{before,after}from'node:test';import assert from'node:assert/strict';import{randomUUID}from'node:crypto';import{owner,config,USERS,nuevaApp,cliente,sesion}from'./helpers.js';
let app,http,admin,context,customer,dentist,route,list,portal,ctxA,ctxS;
let configuracionPrevia;
before(async()=>{
 // Registrar como laboratorio pone la recepción (Decisión de David, 2026-10-19): aceptar propone fechas y necesita calendario.
 await instalarCalendarioSintetico(owner,config.labId,USERS.admin);
 configuracionPrevia=await capturarConfiguracion(owner,config.labId,['comercial.precios','clientes.estados','finanzas.credito']);
 app=await nuevaApp({dispatcher:false});http=cliente(app);admin=await sesion('admin');const c=await owner.connect();try{await c.query('BEGIN');
 const source=(await c.query("SELECT customer_id,dentist_id FROM customer_dentists WHERE laboratory_id=$1 AND active ORDER BY customer_id,dentist_id LIMIT 1",[config.labId])).rows[0];assert.ok(source);customer=source.customer_id;dentist=source.dentist_id;context=randomUUID();await c.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,capture_duty)VALUES($1,$2,$3,'lab_staff',$4,'reception')",[config.labId,context,USERS.admin,customer]);for(const permission of['orders.read','orders.create','orders.economy.read'])await c.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,$3)',[config.labId,context,permission]);
 route=(await c.query("SELECT r.id,r.line_id FROM production_routes r JOIN route_versions v ON(v.laboratory_id,v.route_id)=(r.laboratory_id,r.id)JOIN route_nodes n ON(n.laboratory_id,n.route_id,n.version)=(v.laboratory_id,v.route_id,v.version)JOIN stations s ON(s.laboratory_id,s.id)=(n.laboratory_id,n.station_id)WHERE r.laboratory_id=$1 AND r.active AND v.status='publicada'AND s.active ORDER BY r.id,n.ordinal LIMIT 1",[config.labId])).rows[0];assert.ok(route,'Ruta publicada SINTÉTICA requerida');
 list=(await c.query('SELECT coalesce(cp.price_list_id,(SELECT id FROM price_lists WHERE laboratory_id=$1 AND is_default AND active LIMIT 1))AS id FROM customer_profiles cp WHERE laboratory_id=$1 AND customer_id=$2',[config.labId,customer])).rows[0].id;assert.ok(list);
 const operation=randomUUID();await c.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash)VALUES($1,$2,$3,'guardarConfiguracion','incorporacion-circuito-SINTETICO')",[config.labId,USERS.admin,operation]);
 const status=(await c.query('SELECT status FROM customer_profiles WHERE laboratory_id=$1 AND customer_id=$2',[config.labId,customer])).rows[0].status;
 for(const[scope,patch]of[['comercial.precios',{redondeo:'ninguno',mostrar_iva_incluido:false}],['ordenes.duplicados',{valor:24,unidad:'horas'}],['finanzas.credito',{bloquear_con_vencido:false,dias_credito_default:30}],['clientes.estados',{[status]:{bloquea_aprobacion:false,descripcion:'Estado SINTÉTICO'}}]]){const current=(await c.query('SELECT v.payload FROM settings_current s JOIN settings_versions v ON(v.laboratory_id,v.scope,v.revision)=(s.laboratory_id,s.scope,s.revision)WHERE s.laboratory_id=$1 AND s.scope=$2',[config.labId,scope])).rows[0]?.payload??{},revision=(await c.query('SELECT(coalesce(max(revision),0)+1)::text AS revision FROM settings_versions WHERE laboratory_id=$1 AND scope=$2',[config.labId,scope])).rows[0].revision;await c.query('INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason)VALUES($1,$2,$3,$4,$5,$6,$7)',[config.labId,scope,revision,JSON.stringify({...current,...patch}),USERS.admin,operation,'Configuración de prueba SINTÉTICA']);await c.query('INSERT INTO settings_current(laboratory_id,scope,revision)VALUES($1,$2,$3)ON CONFLICT(laboratory_id,scope)DO UPDATE SET revision=excluded.revision',[config.labId,scope,revision]);}
 const rev=(await c.query('SELECT coalesce(max(config_revision),0)+1 AS rev FROM incorporation_config_versions WHERE laboratory_id=$1',[config.labId])).rows[0].rev;await c.query("INSERT INTO incorporation_config_versions(laboratory_id,config_revision,mode,reason)VALUES($1,$2,'por_trabajos','Modo SINTÉTICO para incorporación parcial')",[config.labId,rev]);await c.query('INSERT INTO incorporation_config(laboratory_id,config_revision)VALUES($1,$2)ON CONFLICT(laboratory_id)DO UPDATE SET config_revision=excluded.config_revision',[config.labId,rev]);
 await c.query("INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,attributes)VALUES($1,$2,'motivos_correccion_estado','ensayo-circuito','Corrección SINTÉTICA','{}')ON CONFLICT(laboratory_id,catalog_key,code)DO NOTHING",[config.labId,randomUUID()]);await c.query("UPDATE operations SET status='confirmed',http_status=200,result='{}' WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3",[config.labId,USERS.admin,operation]);
 // Clínica: administrador con economía y personal sin economía (desde la migración 182 no se concede orders.economy.read a clinic_staff).
 portal=await sesion('logistica');ctxA=randomUUID();ctxS=randomUUID();
 await c.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id)VALUES($1,$2,$3,'clinic_admin',$4),($1,$5,$3,'clinic_staff',$4)",[config.labId,ctxA,USERS.logistica,customer,ctxS]);
 for(const[cx,perms]of[[ctxA,['orders.read','orders.create','orders.economy.read']],[ctxS,['orders.read','orders.create']]])for(const p of perms)await c.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,$3)',[config.labId,cx,p]);
 await c.query("INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,attributes)VALUES($1,$2,'motivos_cancelacion','s36-sintetico','Retiro SINTÉTICO S36',jsonb_build_object('exige_orden_relacionada',false))ON CONFLICT DO NOTHING",[config.labId,randomUUID()]);
 await c.query('COMMIT');
 }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
 const rev=(await owner.query('SELECT revision::text FROM customer_portal_settings WHERE laboratory_id=$1 AND customer_id=$2',[config.labId,customer])).rows[0]?.revision??'0';
 const policy=await http.post(admin,`/api/v1/captura/clientes/${customer}/politicas`,{who_creates_orders:'ambos',visibility:['ordenes'],branch_required:false,expected_revision:rev,reason:'Política SINTÉTICA S36'});assert.equal(policy.status,200,JSON.stringify(policy.body));
});
after(async()=>{
 await restaurarConfiguracion(owner,config.labId,USERS.admin,configuracionPrevia??[]);await app?.close();await owner.end();});
const post=(path,body,options={})=>http.post(admin,path,body,{...options,extraHeaders:{...options.extraHeaders,'x-order-context':context}});
const dto=async(id,s=admin,cx=context)=>{const r=await http.raw(s,{url:`/api/v1/captura/ordenes/${id}`,headers:{'x-order-context':cx}});assert.equal(r.status,200,JSON.stringify(r.body));return r.body;};
const API='/api/v1/captura/ordenes';
async function nuevosConceptos(n,{routing=false}={}){
 const c=await owner.connect(),items=[];try{await c.query('BEGIN');
 for(let i=0;i<n;i++){const item=randomUUID();await c.query("INSERT INTO catalog_items(laboratory_id,id,category)VALUES($1,$2,'fija')",[config.labId,item]);
  await c.query(`INSERT INTO catalog_item_versions(laboratory_id,item_id,version,display_name,unit,details_schema_version,synthetic,enabled,concept_class,search_key,charge_unit,material_mode,restoration_kind,business_days)VALUES($1,$2,1,'Concepto S36 SINTÉTICO','pieza','sin-detalles-v1',true,true,'principal','s36-sintetico','pieza','no_aplica','definitiva',0)`,[config.labId,item]);
  await c.query("INSERT INTO catalog_item_version_roles(laboratory_id,item_id,version,role,admits_normal,admits_ausente,admits_implante)VALUES($1,$2,1,'unidad',true,false,false)",[config.labId,item]);
  await c.query("INSERT INTO price_list_items(laboratory_id,price_list_id,catalog_item_id,price_key,price)VALUES($1,$2,$3,'unico',100)",[config.labId,list,item]);
  if(routing)await c.query('INSERT INTO catalog_item_routing(laboratory_id,catalog_item_id,line_id,route_id)VALUES($1,$2,$3,$4)',[config.labId,item,route.line_id,route.id]);items.push(item);}
 await c.query("INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,attributes)VALUES($1,$2,'elementos_enviados','modelo-s36','Modelo SINTÉTICO S36','{\"tipos_trabajo\":[\"fija\"],\"avisar_si_falta_en\":[]}')ON CONFLICT(laboratory_id,catalog_key,code)DO NOTHING",[config.labId,randomUUID()]);
 await c.query('COMMIT');}catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}return items;}
const obra=(cx,item,i)=>({client_work_key:randomUUID(),catalog_item_id:item,catalog_item_version:'1',quantity:'1',description:'Trabajo S36 '+i,instructions:null,requested_due_date:null,lines:[{line_no:1,line_key:randomUUID(),catalog_item_id:item,catalog_item_version:'1',restoration_kind:'definitiva',arch:'superior',teeth:[{tooth:11+i,role:'unidad'}],connectors:[]}]});
const cuerpo=(cx,items)=>({contract_version:'2',context_id:cx,customer_id:customer,header:{patient_reference:'Paciente S36 SINTÉTICO '+randomUUID(),requesting_dentist_id:dentist,dentition:'adulta',received_at:null,requested_due_date:null,instructions:null},sent_items:[{kind:'catalogo',item_code:'modelo-s36'}],tooth_states:[],works:items.map((it,i)=>obra(cx,it,i))});
// Orden del laboratorio, enviada y con cotización guardada.
async function ordenLab(count=1,{routing=false}={}){
 const items=await nuevosConceptos(count,{routing}),body=cuerpo(context,items);
 const made=await post(API,body);assert.equal(made.status,201,JSON.stringify(made.body));const id=made.body.order_id;
 let s=await dto(id);const quote=await post(`${API}/${id}/cotizacion`,{context_id:context,expected_revision:s.admin_revision,kind:'guardada',reason:null});assert.equal(quote.status,201,JSON.stringify(quote.body));
 s=await dto(id);const sent=await post(`${API}/${id}/enviar`,{context_id:context,expected_revision:s.revision,attachment_ids:[],scan_link_ids:[]});assert.equal(sent.status,200,JSON.stringify(sent.body));
 return{id,items,body,quoteRevision:quote.body.quote_revision};}
async function aceptar(f){const s=await dto(f.id),date=(await owner.query("SELECT((clock_timestamp()AT TIME ZONE $1)::date+7)::text AS date",[config.laboratoryTimezone])).rows[0].date;const r=await post(`${API}/${f.id}/aceptacion`,{context_id:context,expected_revision:s.admin_revision,expected_order_revision:s.revision,quote_revision:f.quoteRevision,priority:'normal',site_id:null,observations:null,commitments:s.works.map(w=>({work_id:w.work_id,committed_due_date:date,requested_due_date_response:null,reason_code:'otro',reason:'Fecha manual SINTÉTICA S36'}))});assert.equal(r.status,200,JSON.stringify(r.body));return dto(f.id);}
// Pedido de la clínica: con el administrador (ve precios) o con el personal (no los ve).
async function pedidoClinica(cx,count=1){
 const items=await nuevosConceptos(count),body=cuerpo(cx,items),h={extraHeaders:{'x-order-context':cx}};
 let ref=null;if(cx===ctxA){const p=await http.post(portal,`${API}/cotizacion-previa`,body,h);assert.equal(p.status,200,JSON.stringify(p.body));ref=p.body.quote_reference;}
 const made=await http.post(portal,API,ref?{...body,quote_reference:ref}:body,h);assert.equal(made.status,201,JSON.stringify(made.body));
 const sent=await http.post(portal,`${API}/${made.body.order_id}/enviar`,{context_id:cx,expected_revision:made.body.revision},h);assert.equal(sent.status,200,JSON.stringify(sent.body));
 return{id:made.body.order_id,items,body,cx};}
// La recepción la pone el sistema al registrar (Decisión de David, 2026-10-19): la edición conserva la vigente.
const cuerpoEdicion=(f,d,cambios={})=>{const b={...f.body,context_id:d.cx??f.cx??context,expected_revision:d.revision,reason:'Edición SINTÉTICA S36',works:f.body.works.map((w,i)=>({...w,work_id:d.works[i]?.work_id})),...cambios};return{...b,header:{...b.header,received_at:d.header?.received_at??null}};};
const editar=(f,d,edit,{s=admin,cx=context,adminRevision=d.admin_revision,extra={}}={})=>http.post(s,`${API}/${f.id}/edicion`,{edit,expected_admin_revision:adminRevision,reenviar:false,quote_reference:null,...extra},{extraHeaders:{'x-order-context':cx}});
const historial=async id=>(await owner.query('SELECT before_data,after_data FROM capture_order_history_edits WHERE laboratory_id=$1 AND order_id=$2 ORDER BY operation_id',[config.labId,id])).rows;
const cuenta=async(tabla,id)=>(await owner.query(`SELECT count(*)::int n FROM ${tabla} WHERE laboratory_id=$1 AND order_id=$2`,[config.labId,id])).rows[0].n;

// CA-172 (V-257 a V-262). Cobertura previa que no se repite: REVISION_CAMBIO y PRECIO_CONGELADO del cambio productivo,
// y el dato de fabricación (ORD-02) en captura-cambio-productivo.test.js; SIN_CAMBIOS antes de aceptar en
// captura-edicion-noop-position.test.js:34. Aquí se cubre la orden ACEPTADA por /edicion.
test('CA-172 aceptada: versión vieja, sin cambios y campo vaciado se rechazan sin escribir',async()=>{
 const f=await ordenLab(1),d=await aceptar(f),antes={h:await cuenta('order_header_versions',f.id),ev:await cuenta('capture_order_history_edits',f.id)};
 const vieja=await editar(f,d,cuerpoEdicion(f,d,{expected_revision:String(BigInt(d.revision)-1n)}));
 assert.equal(vieja.status,409,JSON.stringify(vieja.body));assert.equal(vieja.body.code,'REVISION_CAMBIO');
 const iguales=await editar(f,d,cuerpoEdicion(f,d));assert.equal(iguales.status,422,JSON.stringify(iguales.body));assert.equal(iguales.body.code,'SIN_CAMBIOS');assert.equal(iguales.body.message,'No hay cambios que guardar.');
 const vacio=await editar(f,d,cuerpoEdicion(f,d,{header:{...f.body.header,patient_reference:''}}));
 assert.equal(vacio.status,422,JSON.stringify(vacio.body));assert.equal(vacio.body.code,'CAMPO_OBLIGATORIO');
 const despues=await dto(f.id);assert.equal(despues.revision,d.revision);assert.equal(despues.admin_revision,d.admin_revision);
 assert.equal(await cuenta('order_header_versions',f.id),antes.h);assert.equal(await cuenta('capture_order_history_edits',f.id),antes.ev);
});
// David, 2026-12-07 («Terminar orden para aprobar», motivo opcional): el laboratorio guarda sin motivo y queda el texto automático.
test('CA-172 el laboratorio guarda sin motivo con el texto automático y avisa a la clínica; la clínica sin motivo sigue en 422',async()=>{
 const g=await pedidoClinica(ctxA),e=await dto(g.id,admin,context),antes=await cuenta('order_header_versions',g.id);
 const sin=await editar(g,e,cuerpoEdicion(g,e,{context_id:context,reason:'',header:{...g.body.header,instructions:'Cambio sin motivo SINTÉTICO'}}));
 assert.equal(sin.status,200,JSON.stringify(sin.body));
 assert.equal(await cuenta('order_header_versions',g.id),antes+1);
 const ev=(await owner.query("SELECT data FROM order_events WHERE laboratory_id=$1 AND order_id=$2 AND type='orden_editada'",[config.labId,g.id])).rows;
 assert.equal(ev.length,1);assert.equal(ev[0].data.reason,'Completada por el laboratorio al revisar');
 const avisos=(await owner.query("SELECT n.title FROM capture_change_notice_contexts x JOIN notifications n ON(n.laboratory_id,n.id)=(x.laboratory_id,x.notification_id) WHERE x.laboratory_id=$1 AND x.order_id=$2 AND x.user_id=$3",[config.labId,g.id,USERS.logistica])).rows;
 assert.ok(avisos.length>=1,'la clínica debe recibir aviso aunque no haya motivo escrito');
 // Con el motivo escrito se conserva tal cual.
 const f=await dto(g.id,admin,context),con=await editar(g,f,cuerpoEdicion(g,f,{context_id:context,reason:'Motivo escrito SINTÉTICO',header:{...g.body.header,instructions:'Otro cambio SINTÉTICO'}}));
 assert.equal(con.status,200,JSON.stringify(con.body));
 const ev2=(await owner.query("SELECT data FROM order_events WHERE laboratory_id=$1 AND order_id=$2 AND type='orden_editada' ORDER BY at",[config.labId,g.id])).rows;assert.equal(ev2.at(-1).data.reason,'Motivo escrito SINTÉTICO');
});
test('CA-172 la clínica sin motivo en su propia edición se rechaza con 422 MOTIVO_REQUERIDO',async()=>{
 const f=await pedidoClinica(ctxS),d=await dto(f.id,portal,ctxS),antes=await cuenta('order_header_versions',f.id);
 const r=await editar(f,{...d,cx:ctxS},cuerpoEdicion(f,{...d,cx:ctxS},{reason:'',header:{...f.body.header,instructions:'Cambio clínico sin motivo SINTÉTICO'}}),{s:portal,cx:ctxS});
 assert.equal(r.status,422,JSON.stringify(r.body));assert.equal(r.body.code,'MOTIVO_REQUERIDO');assert.equal(r.body.message,'Escribe el motivo del cambio.');
 assert.equal(await cuenta('order_header_versions',f.id),antes);
});
test('CA-172 aceptada: con motivo crea versión nueva, orders.revision + 1 y deja las diferencias',async()=>{
 const f=await ordenLab(1),d=await aceptar(f),versiones=await cuenta('order_header_versions',f.id);
 const r=await editar(f,d,cuerpoEdicion(f,d,{reason:'Instrucción corregida SINTÉTICA S36',header:{...f.body.header,instructions:'Instrucción nueva SINTÉTICA S36'}}));
 assert.equal(r.status,200,JSON.stringify(r.body));assert.equal(r.body.revision,String(BigInt(d.revision)+1n));
 const n=await dto(f.id);assert.equal(n.revision,String(BigInt(d.revision)+1n));assert.equal(n.header.instructions,'Instrucción nueva SINTÉTICA S36');
 const h=await historial(f.id);assert.equal(h.length,1);assert.equal(h[0].before_data.header.instructions,null);assert.equal(h[0].after_data.header.instructions,'Instrucción nueva SINTÉTICA S36');
 const ev=(await owner.query("SELECT data FROM order_events WHERE laboratory_id=$1 AND order_id=$2 AND type='orden_editada'",[config.labId,f.id])).rows;assert.equal(ev.length,1);assert.equal(ev[0].data.reason,'Instrucción corregida SINTÉTICA S36');
 assert.equal((await owner.query('SELECT count(*)::int n FROM order_header_versions WHERE laboratory_id=$1 AND order_id=$2',[config.labId,f.id])).rows[0].n,versiones+1);
});
test('CA-172 en producción: /edicion rechaza PRECIO_CONGELADO sin versión nueva',async()=>{
 const f=await ordenLab(1,{routing:true}),d=await aceptar(f);
 const inc=await post(`${API}/${f.id}/incorporacion`,{context_id:context,expected_revision:d.admin_revision,expected_order_revision:d.revision,quote_revision:f.quoteRevision,work_ids:null});assert.equal(inc.status,200,JSON.stringify(inc.body));
 const c=await dto(f.id),antes=await cuenta('order_header_versions',f.id);
 const r=await editar(f,c,cuerpoEdicion(f,c,{header:{...f.body.header,instructions:'Cambio tras producción SINTÉTICO'}}));
 assert.equal(r.status,409,JSON.stringify(r.body));assert.equal(r.body.code,'PRECIO_CONGELADO');assert.equal(await cuenta('order_header_versions',f.id),antes);
});

// CA-173 (R-173, R-233). R173/233 (vista previa, cotización final exacta, personal sin vista previa) ya está en
// captura-edicion-portal.test.js:39 y :51.
test('CA-173 personal de la clínica edita: la cotización automática queda guardada y no ve precios',async()=>{
 const f=await pedidoClinica(ctxS),d=await dto(f.id,portal,ctxS);
 assert.equal(d.commercial_access,false);
 const r=await editar(f,{...d,cx:ctxS},cuerpoEdicion(f,{...d,cx:ctxS},{works:f.body.works.map((w,i)=>({...w,work_id:d.works[i].work_id,lines:w.lines.map(l=>({...l,teeth:[...l.teeth,{tooth:21,role:'unidad'}]}))}))}),{s:portal,cx:ctxS});
 assert.equal(r.status,200,JSON.stringify(r.body));
 const n=await dto(f.id,portal,ctxS);assert.equal(n.commercial_access,false);
 assert.doesNotMatch(JSON.stringify(n),/"(amount|total|quote_total|current_quote_revision|unit_price)"\s*:\s*"?\d/);
 // R-113 (David, 2026-12-07): la edición del personal deja guardada la cotización automática, que esa clínica no ve ni recibe en el recibo.
 const admin_row=(await owner.query('SELECT a.current_quote_revision::text AS rev,a.amount,q.kind,q.reason,q.created_by FROM order_admin a JOIN order_quotes q ON(q.laboratory_id,q.order_id,q.quote_revision)=(a.laboratory_id,a.order_id,a.current_quote_revision) WHERE a.laboratory_id=$1 AND a.order_id=$2',[config.labId,f.id])).rows[0];
 assert.ok(admin_row.rev&&admin_row.amount!==null);assert.equal(admin_row.kind,'guardada');assert.equal(admin_row.reason,'Cotización automática');
 assert.doesNotMatch(JSON.stringify(r.body),/"(amount|total|quote_total|unit_price)"\s*:\s*"?\d/);
 const sin=await http.post(portal,`${API}/${f.id}/edicion/vista-previa`,{edit:cuerpoEdicion(f,{...d,cx:ctxS})},{extraHeaders:{'x-order-context':ctxS}});assert.equal(sin.status,403,JSON.stringify(sin.body));
});
test('CA-173 administrador de la clínica recibe el recálculo y vuelve a aceptar al guardar',async()=>{
 const f=await pedidoClinica(ctxA),d=await dto(f.id,portal,ctxA);
 const edit=cuerpoEdicion(f,{...d,cx:ctxA},{works:f.body.works.map((w,i)=>({...w,work_id:d.works[i].work_id,lines:w.lines.map(l=>({...l,teeth:[...l.teeth,{tooth:21,role:'unidad'}]}))}))});
 const sinRef=await editar(f,{...d,cx:ctxA},edit,{s:portal,cx:ctxA});assert.equal(sinRef.status,409,JSON.stringify(sinRef.body));assert.equal(sinRef.body.code,'COTIZACION_REQUERIDA');
 const p=await http.post(portal,`${API}/${f.id}/edicion/vista-previa`,{edit},{extraHeaders:{'x-order-context':ctxA}});assert.equal(p.status,200,JSON.stringify(p.body));
 const r=await editar(f,{...d,cx:ctxA},edit,{s:portal,cx:ctxA,extra:{quote_reference:p.body.quote_reference}});assert.equal(r.status,200,JSON.stringify(r.body));
 const q=(await owner.query('SELECT total::text,kind,accepted_by FROM order_quotes WHERE laboratory_id=$1 AND order_id=$2 ORDER BY quote_revision DESC LIMIT 1',[config.labId,f.id])).rows[0];
 assert.equal(q.total,p.body.quote.total);assert.equal(q.kind,'aceptada_portal');assert.equal(q.accepted_by,USERS.logistica);
});
test('CA-173 la clínica no edita la orden del laboratorio; el laboratorio que edita avisa con las diferencias',async()=>{
 const f=await ordenLab(1),d=await dto(f.id);
 for(const cx of[ctxA,ctxS]){const r=await editar(f,{...d,cx},cuerpoEdicion(f,{...d,cx},{customer_id:customer}),{s:portal,cx});
  assert.equal(r.status,403,JSON.stringify(r.body));assert.equal(r.body.code,'NO_AUTORIZADO');}
 assert.equal((await dto(f.id)).revision,d.revision);
 // El laboratorio cambia una orden de la clínica: la clínica recibe el aviso con la cotización anterior y la nueva.
 const g=await pedidoClinica(ctxA),e=await dto(g.id,admin,context);
 const items=await nuevosConceptos(1),nuevo=obra(context,items[0],1);
 const ed=cuerpoEdicion(g,e,{context_id:context,works:[...g.body.works.map((w,i)=>({...w,work_id:e.works[i].work_id})),nuevo]});
 const r=await editar(g,e,ed);assert.equal(r.status,200,JSON.stringify(r.body));
 const avisos=(await owner.query("SELECT n.title,n.body FROM capture_change_notice_contexts x JOIN notifications n ON(n.laboratory_id,n.id)=(x.laboratory_id,x.notification_id) WHERE x.laboratory_id=$1 AND x.order_id=$2 AND x.user_id=$3",[config.labId,g.id,USERS.logistica])).rows;
 assert.ok(avisos.length>=1,'la clínica debe recibir aviso');assert.match(avisos.at(-1).body??'',/Cotización anterior y nueva: .* → .*/);
});
test('CA-173 tipo equivocado: retirar exige motivo del catálogo y el correcto se agrega en la misma orden',async()=>{
 const f=await ordenLab(2),d=await dto(f.id),malo=d.works[1];
 const retiro=body=>post(`${API}/${f.id}/trabajos/${malo.work_id}/retiro`,{context_id:context,expected_revision:d.admin_revision,expected_order_revision:d.revision,expected_work_revision:malo.work_revision,reason_code:'s36-sintetico',reason:'Tipo equivocado SINTÉTICO S36',acceptance_commitments:[],...body});
 const sin=await retiro({reason_code:'no-existe'});assert.equal(sin.status,422,JSON.stringify(sin.body));assert.equal(sin.body.code,'MOTIVO_REQUERIDO');
 assert.equal((await dto(f.id)).revision,d.revision);
 const ok=await retiro({});assert.equal(ok.status,200,JSON.stringify(ok.body));
 const c=await dto(f.id),correcto=(await nuevosConceptos(1))[0];
 const ed=cuerpoEdicion(f,c,{works:[{...f.body.works[0],work_id:c.works[0].work_id},obra(context,correcto,1)]});
 const r=await editar(f,c,ed);assert.equal(r.status,200,JSON.stringify(r.body));
 const w=(await owner.query('SELECT id,position,retired_at FROM works WHERE laboratory_id=$1 AND order_id=$2 ORDER BY position',[config.labId,f.id])).rows;
 assert.equal(w.length,3);assert.ok(w[1].retired_at);assert.equal(w[1].id,malo.work_id);assert.equal(w[2].retired_at,null);
});
