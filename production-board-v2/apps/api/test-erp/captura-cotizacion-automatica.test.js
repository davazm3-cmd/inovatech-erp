import {capturarConfiguracion,restaurarConfiguracion,instalarCalendarioSintetico} from './captura-configuracion-fixture.js';
import test,{before,after}from'node:test';import assert from'node:assert/strict';import{randomUUID}from'node:crypto';import{owner,config,USERS,nuevaApp,cliente,sesion}from'./helpers.js';
let app,http,admin,context,customer,dentist,route,list,portal,ctxA,ctxS,sinEco,ctxSin;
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
 // Laboratorio sin economía: puede capturar y editar, no ve ni pide importes (R-113, David 2026-12-07).
 {const uid=randomUUID(),rid=randomUUID();ctxSin=randomUUID();
  await c.query("INSERT INTO users(laboratory_id,id,display_name)VALUES($1,$2,'Captura sin economía SINTÉTICO')",[config.labId,uid]);
  await c.query("INSERT INTO roles(laboratory_id,id,label)VALUES($1,$2,'Captura sin economía CA113')",[config.labId,rid]);
  for(const p of['ordenes.leer','ordenes.crear','ordenes.revisar','ordenes.gestionar'])await c.query("INSERT INTO role_permissions(id,laboratory_id,role_id,permission,scope,dentist_id)VALUES($1,$2,$3,$4,'laboratorio',NULL)",[randomUUID(),config.labId,rid,p]);
  await c.query('INSERT INTO user_roles(laboratory_id,user_id,role_id)VALUES($1,$2,$3)',[config.labId,uid,rid]);
  await c.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,capture_duty)VALUES($1,$2,$3,'lab_staff',$4,'reception')",[config.labId,ctxSin,uid,customer]);
  for(const p of['orders.read','orders.create'])await c.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,$3)',[config.labId,ctxSin,p]);
  sinEco=uid;}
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

const cotizaciones=async id=>(await owner.query('SELECT quote_revision::text AS rev,kind,reason,total::text,created_by FROM order_quotes WHERE laboratory_id=$1 AND order_id=$2 ORDER BY quote_revision',[config.labId,id])).rows;
const sinImportes=cuerpo=>assert.doesNotMatch(JSON.stringify(cuerpo),/"(amount|total|quote_total|unit_price|line_amount)"\s*:\s*"?\d/);
const sinEconomia=async()=>sesion(sinEco);

test('CA-113 la clínica sin precios envía: la orden llega cotizada y no se exponen importes',async()=>{
 const f=await pedidoClinica(ctxS);
 const q=await cotizaciones(f.id);assert.equal(q.length,1,JSON.stringify(q));
 assert.equal(q[0].kind,'guardada');assert.equal(q[0].reason,'Cotización automática');assert.ok(q[0].total!==null);assert.equal(q[0].created_by,USERS.logistica);
 const n=await dto(f.id,portal,ctxS);assert.equal(n.commercial_access,false);sinImportes(n);
 const admin_row=(await owner.query('SELECT current_quote_revision::text AS rev,amount::text FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',[config.labId,f.id])).rows[0];
 assert.equal(admin_row.rev,q[0].rev);assert.equal(admin_row.amount,q[0].total);
 const cot=await http.raw(portal,{url:`${API}/${f.id}/cotizacion`,headers:{'x-order-context':ctxS}});assert.equal(cot.status,403,JSON.stringify(cot.body));
 // Una orden enviada por el laboratorio también nace cotizada (sin pedir «Guardar cotización»).
 const items=await nuevosConceptos(1),body=cuerpo(context,items),made=await post(API,body);assert.equal(made.status,201,JSON.stringify(made.body));
 const s=await dto(made.body.order_id),sent=await post(`${API}/${made.body.order_id}/enviar`,{context_id:context,expected_revision:s.revision,attachment_ids:[],scan_link_ids:[]});assert.equal(sent.status,200,JSON.stringify(sent.body));
 const l=await cotizaciones(made.body.order_id);assert.equal(l.length,1);assert.equal(l[0].reason,'Cotización automática');
});
test('CA-113 la clínica con precios conserva su cotización aceptada_portal vigente al enviar',async()=>{
 const f=await pedidoClinica(ctxA),q=await cotizaciones(f.id);
 assert.ok(q.length>=1,JSON.stringify(q));
 assert.ok(q.every(x=>x.kind==='aceptada_portal'&&x.created_by===USERS.logistica&&x.reason===null),JSON.stringify(q));// ninguna es la automática del laboratorio
 const vigente=(await owner.query('SELECT q.kind FROM order_admin a JOIN order_quotes q ON(q.laboratory_id,q.order_id,q.quote_revision)=(a.laboratory_id,a.order_id,a.current_quote_revision) WHERE a.laboratory_id=$1 AND a.order_id=$2',[config.labId,f.id])).rows[0];assert.equal(vigente.kind,'aceptada_portal');
});
test('CA-115 el laboratorio sin economía edita lo que cotiza: el sistema recotiza solo; sin cambio de contenido no escribe',async()=>{
 const f=await ordenLab(1),antes=await cotizaciones(f.id),s=await sinEconomia();
 const d={...await dto(f.id,s,ctxSin),cx:ctxSin};assert.equal(d.commercial_access,false);
 // Cambio que no cotiza: la cotización vigente sigue siendo válida y no se escribe otra.
 const igual=await editar(f,d,cuerpoEdicion(f,d,{header:{...f.body.header,instructions:'Nota que no cotiza SINTÉTICA'}}),{s,cx:ctxSin});assert.equal(igual.status,200,JSON.stringify(igual.body));
 assert.equal((await cotizaciones(f.id)).length,antes.length);
 // Cambio que cotiza: se agrega un diente al trabajo.
 const d2={...await dto(f.id,s,ctxSin),cx:ctxSin};
 const r=await editar(f,d2,cuerpoEdicion(f,d2,{works:f.body.works.map((w,i)=>({...w,work_id:d2.works[i].work_id,lines:w.lines.map(l=>({...l,teeth:[...l.teeth,{tooth:21,role:'unidad'}]}))}))}),{s,cx:ctxSin});
 assert.equal(r.status,200,JSON.stringify(r.body));sinImportes(r.body);
 const despues=await cotizaciones(f.id);assert.equal(despues.length,antes.length+1);
 const ultima=despues.at(-1);assert.equal(ultima.kind,'guardada');assert.equal(ultima.reason,'Cotización automática');assert.equal(ultima.created_by,sinEco);
 assert.notEqual(ultima.total,antes.at(-1).total);
 const vigente=(await owner.query('SELECT current_quote_revision::text AS rev,amount::text FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',[config.labId,f.id])).rows[0];
 assert.equal(vigente.rev,ultima.rev);assert.equal(vigente.amount,ultima.total);
 // El total cambió: queda el evento de recotización (R-116).
 assert.equal((await owner.query("SELECT count(*)::int n FROM order_events WHERE laboratory_id=$1 AND order_id=$2 AND type='orden_recotizada'",[config.labId,f.id])).rows[0].n,1);
});
test('CA-113 sin aviso ni cotización nueva si el total no cambia (cotización idéntica no genera evento)',async()=>{
 const f=await ordenLab(1);
 assert.equal((await owner.query("SELECT count(*)::int n FROM order_events WHERE laboratory_id=$1 AND order_id=$2 AND type='orden_recotizada'",[config.labId,f.id])).rows[0].n,0);
});
test('CA-113 aceptar una orden enviada sin cotización la crea y acepta, sin COTIZACION_REQUERIDA',async()=>{
 const f=await ordenLab(1);
 // Orden «antigua»: se quita la cotización vigente como si nunca se hubiera cotizado.
 // Se apagan solo los disparadores de usuario de order_admin y se restaura cada uno con su modo original (los de salud son ENABLE ALWAYS).
 const modos=(await owner.query("SELECT tgname,tgenabled FROM pg_trigger WHERE tgrelid='public.order_admin'::regclass AND NOT tgisinternal")).rows;
 await owner.query('ALTER TABLE order_admin DISABLE TRIGGER USER');
 try{await owner.query('UPDATE order_admin SET current_quote_revision=NULL,amount=NULL,amount_source=NULL WHERE laboratory_id=$1 AND order_id=$2',[config.labId,f.id]);}
 finally{for(const t of modos){const modo={O:'ENABLE',A:'ENABLE ALWAYS',R:'ENABLE REPLICA',D:'DISABLE'}[t.tgenabled];await owner.query(`ALTER TABLE order_admin ${modo} TRIGGER ${JSON.stringify(t.tgname)}`);}}
 const s=await dto(f.id),before=await cotizaciones(f.id),date=(await owner.query("SELECT((clock_timestamp()AT TIME ZONE $1)::date+7)::text AS date",[config.laboratoryTimezone])).rows[0].date;
 const r=await post(`${API}/${f.id}/aceptacion`,{context_id:context,expected_revision:s.admin_revision,expected_order_revision:s.revision,quote_revision:null,priority:'normal',site_id:null,observations:null,
  commitments:s.works.map(w=>({work_id:w.work_id,committed_due_date:date,requested_due_date_response:null,reason_code:'otro',reason:'Fecha manual SINTÉTICA CA113'}))});
 assert.equal(r.status,200,JSON.stringify(r.body));
 const after=await cotizaciones(f.id);assert.equal(after.length,before.length+1);assert.equal(after.at(-1).reason,'Cotización automática');
 const review=(await owner.query('SELECT quote_revision::text AS rev FROM order_reviews WHERE laboratory_id=$1 AND order_id=$2 AND outcome=$3',[config.labId,f.id,'conforme'])).rows[0];assert.equal(review.rev,after.at(-1).rev);
});
test('CA-117 la orden congelada no se recotiza ni se toca',async()=>{
 const f=await ordenLab(1,{routing:true}),d=await aceptar(f);
 const inc=await post(`${API}/${f.id}/incorporacion`,{context_id:context,expected_revision:d.admin_revision,expected_order_revision:d.revision,quote_revision:f.quoteRevision,work_ids:null});assert.equal(inc.status,200,JSON.stringify(inc.body));
 const antes=await cotizaciones(f.id),c=await dto(f.id);
 const r=await editar(f,c,cuerpoEdicion(f,c,{header:{...f.body.header,instructions:'Cambio tras producción SINTÉTICO'}}));assert.equal(r.status,409,JSON.stringify(r.body));assert.equal(r.body.code,'PRECIO_CONGELADO');
 assert.deepEqual(await cotizaciones(f.id),antes);
});

// ---- Ronda 1 (revisión): aceptar sin economía, aceptar y producir, historia sin importes y disparador.
const fechaCompromiso=async()=>(await owner.query("SELECT((clock_timestamp()AT TIME ZONE $1)::date+7)::text AS date",[config.laboratoryTimezone])).rows[0].date;
const desactualizar=id=>owner.query('INSERT INTO capture_commercial_state(laboratory_id,order_id,revision)VALUES($1,$2,1)ON CONFLICT(laboratory_id,order_id)DO UPDATE SET revision=capture_commercial_state.revision+1',[config.labId,id]);
const cuerpoAceptar=async(f,s,cambios={})=>({context_id:s.cx??context,expected_revision:s.admin_revision,expected_order_revision:s.revision,quote_revision:null,priority:'normal',site_id:null,observations:null,
 commitments:s.works.map(w=>({work_id:w.work_id,committed_due_date:null,requested_due_date_response:null,reason_code:'otro',reason:'Fecha manual SINTÉTICA CA113'})),...cambios});
test('R-113 quien no ve importes acepta con cotización desactualizada: el sistema recotiza y se acepta la vigente, con la vista y la usada en el evento',async()=>{
 const f=await ordenLab(1),sesionSin=await sinEconomia(),date=await fechaCompromiso(),vista=f.quoteRevision;
 await desactualizar(f.id);
 const s={...await dto(f.id,sesionSin,ctxSin),cx:ctxSin};
 const body=await cuerpoAceptar(f,s,{quote_revision:vista});body.commitments.forEach(c=>{c.committed_due_date=date;});
 const r=await http.post(sesionSin,`${API}/${f.id}/aceptacion`,body,{extraHeaders:{'x-order-context':ctxSin}});assert.equal(r.status,200,JSON.stringify(r.body));
 const q=await cotizaciones(f.id),ultima=q.at(-1);assert.equal(ultima.reason,'Cotización automática');assert.notEqual(ultima.rev,vista);
 const rev=(await owner.query("SELECT quote_revision::text AS rev FROM order_reviews WHERE laboratory_id=$1 AND order_id=$2 AND outcome='conforme'",[config.labId,f.id])).rows[0];assert.equal(rev.rev,ultima.rev);
 const ev=(await owner.query("SELECT data FROM order_events WHERE laboratory_id=$1 AND order_id=$2 AND type='pedido_aceptado'",[config.labId,f.id])).rows[0].data;
 assert.equal(ev.quote_revision,ultima.rev);assert.equal(ev.quote_revision_vista,vista);
});
test('R-117 aceptar y producir con la orden desactualizada congela la revisión validada, no una releída',async()=>{
 const f=await ordenLab(1,{routing:true}),date=await fechaCompromiso();
 await desactualizar(f.id);
 const s=await dto(f.id),body=await cuerpoAceptar(f,s);body.commitments.forEach(c=>{c.committed_due_date=date;});
 const r=await post(`${API}/${f.id}/aceptacion`,{...body,pasar_a_produccion:true,work_ids:null});assert.equal(r.status,200,JSON.stringify(r.body));
 const a=(await owner.query('SELECT frozen_quote_revision::text AS frozen,current_quote_revision::text AS cur FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',[config.labId,f.id])).rows[0];
 const q=await cotizaciones(f.id);assert.equal(a.frozen,q.at(-1).rev);assert.equal(a.cur,q.at(-1).rev);assert.equal(q.at(-1).reason,'Cotización automática');
});
test('R-116 la historia de quien no ve importes no trae el evento de recotización ni la cotización guardada',async()=>{
 const f=await pedidoClinica(ctxS),d=await dto(f.id,portal,ctxS);
 const r=await editar(f,{...d,cx:ctxS},cuerpoEdicion(f,{...d,cx:ctxS},{works:f.body.works.map((w,i)=>({...w,work_id:d.works[i].work_id,lines:w.lines.map(l=>({...l,teeth:[...l.teeth,{tooth:21,role:'unidad'}]}))}))}),{s:portal,cx:ctxS});assert.equal(r.status,200,JSON.stringify(r.body));
 assert.equal((await owner.query("SELECT count(*)::int n FROM order_events WHERE laboratory_id=$1 AND order_id=$2 AND type='orden_recotizada'",[config.labId,f.id])).rows[0].n,1,'el evento existe en la base');
 const h=await http.raw(portal,{url:`${API}/${f.id}/historia`,headers:{'x-order-context':ctxS}});assert.equal(h.status,200,JSON.stringify(h.body));
 const tipos=(h.body.items??h.body.events??[]).map(x=>x.type);assert.ok(tipos.length>0,JSON.stringify(h.body).slice(0,300));
 assert.ok(!tipos.includes('orden_recotizada')&&!tipos.includes('cotizacion_guardada'),tipos.join(','));sinImportes(h.body);
});
test('260 (actor sin economía) el disparador rechaza la cotización automática sin operación pendiente, con otro comando o de otra orden',async()=>{
 const f=await ordenLab(1),g=await ordenLab(1);
 const intento=async(comando,{orden=f.id,operacion=randomUUID(),crear=true,ctxQuote=ctxSin}={})=>{
  const c=await owner.connect();try{await c.query('BEGIN');
   if(crear)await c.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash,order_id,context_id,customer_id,requesting_dentist_id,capture_schema,contract_version)VALUES($1,$2,$3,$4,'disparador-260-SINTETICO',$5,$6,$7,$8,'captura-v1',2)",[config.labId,sinEco,operacion,comando,orden,ctxSin,customer,dentist]);
   const rev=(await c.query('SELECT (coalesce(max(quote_revision),0)+1)::text AS rev FROM order_quotes WHERE laboratory_id=$1 AND order_id=$2',[config.labId,f.id])).rows[0].rev;
   await c.query("INSERT INTO order_quotes(laboratory_id,order_id,quote_revision,kind,reason,created_by,context_id,operation_id)VALUES($1,$2,$3,'guardada','Cotización automática',$4,$5,$6)",[config.labId,f.id,rev,sinEco,ctxQuote,operacion]);
   await c.query('ROLLBACK');return null;
  }catch(e){await c.query('ROLLBACK').catch(()=>{});return e.message;}finally{c.release();}};
 assert.match(await intento('enviarBorradorCaptura',{crear:false})??'ACEPTO',/NO_AUTORIZADO/,'sin operación pendiente');
 assert.match(await intento('guardarBorradorCaptura')??'ACEPTO',/NO_AUTORIZADO/,'comando fuera de la lista');
 assert.match(await intento('editarCapturaOrden',{orden:g.id})??'ACEPTO',/NO_AUTORIZADO/,'operación de otra orden');
 assert.match(await intento('editarCapturaOrden',{ctxQuote:context})??'ACEPTO',/NO_AUTORIZADO/,'operación de otro contexto del mismo actor');
 // Control positivo: con la operación correcta el disparador deja pasar; si el INSERT cae por otra restricción, no es NO_AUTORIZADO.
 assert.doesNotMatch(await intento('editarCapturaOrden')??'',/NO_AUTORIZADO/,'el INSERT válido no se rechaza por autorización');
});
