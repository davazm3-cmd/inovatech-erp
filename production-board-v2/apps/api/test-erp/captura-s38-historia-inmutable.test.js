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

// CA-213 (R-213). Historia append-only y revisión optimista. Datos SINTÉTICOS.
// Tablas con disparador de inmutabilidad: se descubren en el catálogo; las que tienen filas en la base de prueba reciben
// UPDATE y DELETE reales, y las que no, se verifican por la definición del disparador (no hay fila que dispare).
const FAMILIAS=['order_header_versions','work_versions','order_quotes','order_quote_works','order_events','order_state_changes','order_archive_events','order_header_changes','capture_order_history_edits'];
async function disparadores(){
 return (await owner.query(`SELECT c.relname AS tabla,bool_or(t.tgtype&8<>0) AS borra,bool_or(t.tgtype&16<>0) AS actualiza
  FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace JOIN pg_proc p ON p.oid=t.tgfoid
  WHERE NOT t.tgisinternal AND n.nspname='public' AND p.proname IN('immutable_record','guard_header_version_received') AND t.tgenabled<>'D' AND t.tgtype&2<>0 AND t.tgtype&1<>0
  GROUP BY c.relname ORDER BY c.relname`)).rows;
}
test('CA-213 los eventos de negocio (business_events) usan publish_event_only(): DELETE y cambio de contenido rechazados (solo cambia el estado de publicación)',async()=>{
 const f=await ordenLab(1);await aceptar(f);
 const c=await owner.connect();
 try{
  assert.ok((await c.query('SELECT count(*)::int n FROM business_events WHERE laboratory_id=$1 AND order_id=$2',[config.labId,f.id])).rows[0].n>=1,'la aceptación debe dejar evento de negocio');
  await c.query('BEGIN');
  try{
   await c.query('SAVEPOINT u');await assert.rejects(c.query(`UPDATE business_events SET content=content||'{"s38":1}'::jsonb WHERE laboratory_id=$1 AND order_id=$2`,[config.labId,f.id]),e=>/immutable/i.test(e.message));await c.query('ROLLBACK TO SAVEPOINT u');
   await c.query('SAVEPOINT d');await assert.rejects(c.query('DELETE FROM business_events WHERE laboratory_id=$1 AND order_id=$2',[config.labId,f.id]),e=>/immutable/i.test(e.message));await c.query('ROLLBACK TO SAVEPOINT d');
  }finally{await c.query('ROLLBACK');}
 }finally{c.release();}
});
test('CA-213 las familias de historia de captura tienen disparador contra UPDATE y DELETE',async()=>{
 const por=new Map((await disparadores()).map(r=>[r.tabla,r]));
 for(const t of FAMILIAS){const r=por.get(t);assert.ok(r,`${t} sin disparador immutable_record()`);assert.equal(r.actualiza,true,`${t} permite UPDATE`);assert.equal(r.borra,true,`${t} permite DELETE`);}
});
test('CA-213 UPDATE y DELETE directos se rechazan en cada tabla inmutable con filas, tras una orden con edición',async()=>{
 const f=await ordenLab(1),d=await aceptar(f);
 const r=await editar(f,d,cuerpoEdicion(f,d,{reason:'Historia SINTÉTICA S38',header:{...f.body.header,instructions:'Historia inmutable SINTÉTICA S38'}}));assert.equal(r.status,200,JSON.stringify(r.body));
 const c=await owner.connect();const probadas=[],vacias=[];
 try{
  for(const t of await disparadores()){
   const n=(await c.query(`SELECT count(*)::int n FROM public.${t.tabla}`)).rows[0].n;
   const col=(await c.query("SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name=$1 ORDER BY ordinal_position LIMIT 1",[t.tabla])).rows[0].column_name;
   if(!n){vacias.push(t.tabla);continue;}
   // Nunca se confirma: todo corre en una transacción que se revierte y cada intento en su punto de guardado.
   await c.query('BEGIN');
   try{
    if(t.actualiza){await c.query('SAVEPOINT u');await assert.rejects(c.query(`UPDATE public.${t.tabla} SET ${col}=${col}`),e=>/immutable/i.test(e.message),`UPDATE en ${t.tabla}`);await c.query('ROLLBACK TO SAVEPOINT u');}
    if(t.borra){await c.query('SAVEPOINT d');await assert.rejects(c.query(`DELETE FROM public.${t.tabla}`),e=>/immutable/i.test(e.message),`DELETE en ${t.tabla}`);await c.query('ROLLBACK TO SAVEPOINT d');}
   }finally{await c.query('ROLLBACK');}
   probadas.push(t.tabla);
  }
 }finally{c.release();}
 for(const t of FAMILIAS)if(['order_header_versions','work_versions','order_quotes','order_quote_works','order_events','business_events','order_state_changes','capture_order_history_edits'].includes(t))assert.ok(probadas.includes(t),`${t} debía tener filas y probarse de verdad`);
 assert.ok(probadas.length>=8);
});
test('CA-213 revisión vigente sube orders.revision exactamente 1; la vieja da 409 REVISION_CAMBIO sin escribir',async()=>{
 const f=await ordenLab(1),d=await aceptar(f);
 const cuentas=async()=>({h:await cuenta('order_header_versions',f.id),ev:await cuenta('order_events',f.id),hist:await cuenta('capture_order_history_edits',f.id),w:await cuenta('works',f.id)});
 const antes=await cuentas();
 // Revisión de concurrencia vieja (order_admin.revision) y de contenido vieja (orders.revision): ambas dan 409 sin escribir.
 const viejaAdmin=await editar(f,d,cuerpoEdicion(f,d,{header:{...f.body.header,instructions:'No debe escribirse S38'}}),{adminRevision:String(BigInt(d.admin_revision)-1n)});
 assert.equal(viejaAdmin.status,409,JSON.stringify(viejaAdmin.body));assert.equal(viejaAdmin.body.code,'REVISION_CAMBIO');
 const viejaOrden=await editar(f,d,cuerpoEdicion(f,d,{expected_revision:String(BigInt(d.revision)-1n),header:{...f.body.header,instructions:'No debe escribirse S38'}}));
 assert.equal(viejaOrden.status,409,JSON.stringify(viejaOrden.body));assert.equal(viejaOrden.body.code,'REVISION_CAMBIO');
 assert.deepEqual(await cuentas(),antes);assert.equal((await dto(f.id)).revision,d.revision);
 const ok=await editar(f,d,cuerpoEdicion(f,d,{reason:'Vigente SINTÉTICA S38',header:{...f.body.header,instructions:'Cambio vigente S38'}}));assert.equal(ok.status,200,JSON.stringify(ok.body));
 const n=await dto(f.id);assert.equal(n.revision,String(BigInt(d.revision)+1n));
 assert.equal((await owner.query('SELECT revision::text r FROM orders WHERE laboratory_id=$1 AND id=$2',[config.labId,f.id])).rows[0].r,String(BigInt(d.revision)+1n));
 assert.equal((await cuentas()).h,antes.h+1);
 // La misma revisión, ya vieja, ya no se acepta.
 const repetida=await editar(f,d,cuerpoEdicion(f,d,{header:{...f.body.header,instructions:'Segundo intento S38'}}));
 assert.equal(repetida.status,409,JSON.stringify(repetida.body));assert.equal(repetida.body.code,'REVISION_CAMBIO');
 assert.equal((await dto(f.id)).revision,n.revision);
});
