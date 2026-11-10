import {capturarConfiguracion,restaurarConfiguracion} from './captura-configuracion-fixture.js';
import test,{before,after}from'node:test';import assert from'node:assert/strict';import{randomUUID}from'node:crypto';import{owner,config,USERS,nuevaApp,cliente,sesion}from'./helpers.js';
let app,http,admin,context,customer,dentist,route,list,portal,ctxA,ctxS;
let configuracionPrevia;
before(async()=>{
 configuracionPrevia=await capturarConfiguracion(owner,config.labId,['comercial.precios','comercial.descuento_dentista','clientes.estados','finanzas.credito']);
 app=await nuevaApp({dispatcher:false});http=cliente(app);admin=await sesion('admin');const c=await owner.connect();try{await c.query('BEGIN');
 const source=(await c.query("SELECT customer_id,dentist_id FROM customer_dentists WHERE laboratory_id=$1 AND active ORDER BY customer_id,dentist_id LIMIT 1",[config.labId])).rows[0];assert.ok(source);customer=source.customer_id;dentist=source.dentist_id;context=randomUUID();await c.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,capture_duty)VALUES($1,$2,$3,'lab_staff',$4,'reception')",[config.labId,context,USERS.admin,customer]);for(const permission of['orders.read','orders.create','orders.economy.read'])await c.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,$3)',[config.labId,context,permission]);
 route=(await c.query("SELECT r.id,r.line_id FROM production_routes r JOIN route_versions v ON(v.laboratory_id,v.route_id)=(r.laboratory_id,r.id)JOIN route_nodes n ON(n.laboratory_id,n.route_id,n.version)=(v.laboratory_id,v.route_id,v.version)JOIN stations s ON(s.laboratory_id,s.id)=(n.laboratory_id,n.station_id)WHERE r.laboratory_id=$1 AND r.active AND v.status='publicada'AND s.active ORDER BY r.id,n.ordinal LIMIT 1",[config.labId])).rows[0];assert.ok(route,'Ruta publicada SINTÉTICA requerida');
 list=(await c.query('SELECT coalesce(cp.price_list_id,(SELECT id FROM price_lists WHERE laboratory_id=$1 AND is_default AND active LIMIT 1))AS id FROM customer_profiles cp WHERE laboratory_id=$1 AND customer_id=$2',[config.labId,customer])).rows[0].id;assert.ok(list);
 const operation=randomUUID();await c.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash)VALUES($1,$2,$3,'guardarConfiguracion','incorporacion-circuito-SINTETICO')",[config.labId,USERS.admin,operation]);
 const status=(await c.query('SELECT status FROM customer_profiles WHERE laboratory_id=$1 AND customer_id=$2',[config.labId,customer])).rows[0].status;
 for(const[scope,patch]of[['comercial.precios',{redondeo:'ninguno',mostrar_iva_incluido:false}],['comercial.descuento_dentista',{activo:false,aplica_sobre_precio_especial:false,tope_pct:'100'}],['ordenes.duplicados',{valor:24,unidad:'horas'}],['finanzas.credito',{bloquear_con_vencido:false,dias_credito_default:30}],['clientes.estados',{[status]:{bloquea_aprobacion:false,descripcion:'Estado SINTÉTICO'}}]]){const current=(await c.query('SELECT v.payload FROM settings_current s JOIN settings_versions v ON(v.laboratory_id,v.scope,v.revision)=(s.laboratory_id,s.scope,s.revision)WHERE s.laboratory_id=$1 AND s.scope=$2',[config.labId,scope])).rows[0]?.payload??{},revision=(await c.query('SELECT(coalesce(max(revision),0)+1)::text AS revision FROM settings_versions WHERE laboratory_id=$1 AND scope=$2',[config.labId,scope])).rows[0].revision;await c.query('INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason)VALUES($1,$2,$3,$4,$5,$6,$7)',[config.labId,scope,revision,JSON.stringify({...current,...patch}),USERS.admin,operation,'Configuración de prueba SINTÉTICA']);await c.query('INSERT INTO settings_current(laboratory_id,scope,revision)VALUES($1,$2,$3)ON CONFLICT(laboratory_id,scope)DO UPDATE SET revision=excluded.revision',[config.labId,scope,revision]);}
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
 const policy=await http.post(admin,`/api/v1/captura/clientes/${customer}/politicas`,{who_creates_orders:'ambos',clinic_approves_orders:false,visibility:['ordenes'],budget_visibility:'todos',budget_user_id:null,branch_required:false,expected_revision:rev,reason:'Política SINTÉTICA S36'});assert.equal(policy.status,200,JSON.stringify(policy.body));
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
const obra=(cx,item,i)=>({client_work_key:randomUUID(),catalog_item_id:item,catalog_item_version:'1',quantity:'1',description:'Trabajo S36 '+i,instructions:null,urgent:false,requested_due_date:null,lines:[{line_no:1,line_key:randomUUID(),catalog_item_id:item,catalog_item_version:'1',restoration_kind:'definitiva',arch:'superior',teeth:[{tooth:11+i,role:'unidad'}],connectors:[]}]});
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
const cuerpoEdicion=(f,d,cambios={})=>({...f.body,context_id:d.cx??f.cx??context,expected_revision:d.revision,reason:'Edición SINTÉTICA S36',works:f.body.works.map((w,i)=>({...w,work_id:d.works[i]?.work_id})),...cambios});
const editar=(f,d,edit,{s=admin,cx=context,adminRevision=d.admin_revision,extra={}}={})=>http.post(s,`${API}/${f.id}/edicion`,{edit,expected_admin_revision:adminRevision,reenviar:false,quote_reference:null,...extra},{extraHeaders:{'x-order-context':cx}});
const historial=async id=>(await owner.query('SELECT before_data,after_data FROM capture_order_history_edits WHERE laboratory_id=$1 AND order_id=$2 ORDER BY operation_id',[config.labId,id])).rows;
const cuenta=async(tabla,id)=>(await owner.query(`SELECT count(*)::int n FROM ${tabla} WHERE laboratory_id=$1 AND order_id=$2`,[config.labId,id])).rows[0].n;

// CA-214 (R-214). Evento y auditoría en la misma transacción que el cambio; el aviso sale después de confirmar.
// El fallo se inyecta con un disparador temporal BEFORE INSERT en audit_entries, limitado a la orden de la prueba y
// eliminado siempre. Esta prueba crea y elimina un disparador en la base: va en grupo aislado. Datos SINTÉTICOS.
async function conFalloDeAuditoria(orderId,fn){
 const nombre='s38t1_falla_'+orderId.replaceAll('-','_').slice(0,12);
 await owner.query(`CREATE FUNCTION public.${nombre}() RETURNS trigger LANGUAGE plpgsql AS $f$ BEGIN
  IF NEW.entity_id=${"'"+orderId+"'"}::uuid AND NEW.action IN('orden_editada','orden_corregida') THEN RAISE EXCEPTION 'fallo de auditoría inyectado S38'; END IF; RETURN NEW; END $f$`);
 await owner.query(`CREATE TRIGGER ${nombre} BEFORE INSERT ON public.audit_entries FOR EACH ROW EXECUTE FUNCTION public.${nombre}()`);
 try{return await fn();}
 finally{await owner.query(`DROP TRIGGER IF EXISTS ${nombre} ON public.audit_entries`);await owner.query(`DROP FUNCTION IF EXISTS public.${nombre}()`);}
}
const huella=async id=>({
 versiones:await cuenta('order_header_versions',id),historia:await cuenta('capture_order_history_edits',id),
 eventos:(await owner.query("SELECT count(*)::int n FROM order_events WHERE laboratory_id=$1 AND order_id=$2 AND type='orden_editada'",[config.labId,id])).rows[0].n,
 auditoria:(await owner.query("SELECT count(*)::int n FROM audit_entries WHERE laboratory_id=$1 AND entity_id=$2 AND action='orden_editada'",[config.labId,id])).rows[0].n,
 avisos:(await owner.query('SELECT count(*)::int n FROM capture_change_notice_contexts WHERE laboratory_id=$1 AND order_id=$2',[config.labId,id])).rows[0].n,
 notificaciones:(await owner.query("SELECT count(*)::int n FROM notifications n WHERE n.laboratory_id=$1 AND EXISTS(SELECT 1 FROM capture_change_notice_contexts x WHERE (x.laboratory_id,x.notification_id)=(n.laboratory_id,n.id) AND x.order_id=$2)",[config.labId,id])).rows[0].n,
 revision:(await owner.query('SELECT revision::text r FROM orders WHERE laboratory_id=$1 AND id=$2',[config.labId,id])).rows[0].r,
 admin:(await owner.query('SELECT revision::text r FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',[config.labId,id])).rows[0].r});
test('CA-214 si la auditoría falla, la edición no cambia nada ni sale aviso; con éxito todo queda junto',async()=>{
 // Pedido de la clínica editado por el laboratorio: la edición genera evento, auditoría y aviso a la clínica.
 const g=await pedidoClinica(ctxA),e=await dto(g.id,admin,context);
 const items=await nuevosConceptos(1),nuevo=obra(context,items[0],1);
 const ed=()=>cuerpoEdicion(g,e,{context_id:context,reason:'Auditoría SINTÉTICA S38',works:[...g.body.works.map((w,i)=>({...w,work_id:e.works[i].work_id})),nuevo]});
 const antes=await huella(g.id);
 const fallo=await conFalloDeAuditoria(g.id,()=>editar(g,e,ed()));
 assert.equal(fallo.status>=500||fallo.status===409||fallo.status===422,true,JSON.stringify(fallo.body));assert.notEqual(fallo.status,200);
 assert.deepEqual(await huella(g.id),antes,'un fallo de auditoría no debe dejar versión, historia, evento, aviso ni revisión');
 assert.equal((await owner.query('SELECT count(*)::int n FROM pg_trigger WHERE tgname LIKE $1',['s38t1_falla_%'])).rows[0].n,0,'el disparador temporal debe haberse eliminado');
 // Sin el fallo, la misma edición (misma revisión) se aplica completa.
 const ok=await editar(g,e,ed());assert.equal(ok.status,200,JSON.stringify(ok.body));
 const despues=await huella(g.id);
 assert.equal(despues.versiones,antes.versiones+1);assert.equal(despues.historia,antes.historia+1);assert.equal(despues.eventos,antes.eventos+1);
 assert.ok(despues.auditoria>=antes.auditoria+1,'debe quedar auditoría de la edición');assert.ok(despues.avisos>antes.avisos,'debe existir el aviso');assert.ok(despues.notificaciones>antes.notificaciones);
 assert.equal(despues.revision,String(BigInt(e.revision)+1n));
 // Evento y auditoría nacen juntos y comparten la operación que los originó.
 const par=(await owner.query(`SELECT (ev.data->>'operation_id')=au.operation_id::text AS misma_operacion FROM order_events ev
  JOIN audit_entries au ON au.laboratory_id=ev.laboratory_id AND au.entity_id=ev.order_id AND au.action=ev.type AND au.operation_id::text=ev.data->>'operation_id' WHERE ev.laboratory_id=$1 AND ev.order_id=$2 AND ev.type='orden_editada'`,[config.labId,g.id])).rows;
 assert.ok(par.length>=1);assert.ok(par.every(r=>r.misma_operacion));
});
