import {capturarConfiguracion,restaurarConfiguracion,habilitarUrgenciaClientesSintetica} from './captura-configuracion-fixture.js';
import test,{before,after}from'node:test';import assert from'node:assert/strict';import{randomUUID}from'node:crypto';import{owner,config,USERS,nuevaApp,cliente,sesion}from'./helpers.js';
let app,http,admin,context,customer,dentist,route,list;
let configuracionPrevia,modoPrevio,sinEconomia;
before(async()=>{await habilitarUrgenciaClientesSintetica(owner,config.labId,USERS.admin);
 modoPrevio=(await owner.query('SELECT config_revision FROM incorporation_config WHERE laboratory_id=$1',[config.labId])).rows[0]?.config_revision??null;
 configuracionPrevia=await capturarConfiguracion(owner,config.labId,['comercial.precios','comercial.descuento_dentista','clientes.estados','finanzas.credito','laboratorio.calendario']);
 app=await nuevaApp({dispatcher:false});http=cliente(app);admin=await sesion('admin');const c=await owner.connect();try{await c.query('BEGIN');
 const source=(await c.query("SELECT customer_id,dentist_id FROM customer_dentists WHERE laboratory_id=$1 AND active ORDER BY customer_id,dentist_id LIMIT 1",[config.labId])).rows[0];assert.ok(source);customer=source.customer_id;dentist=source.dentist_id;context=randomUUID();await c.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,capture_duty)VALUES($1,$2,$3,'lab_staff',$4,'reception')",[config.labId,context,USERS.admin,customer]);for(const permission of['orders.read','orders.create','orders.economy.read'])await c.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,$3)',[config.labId,context,permission]);
 route=(await c.query("SELECT r.id,r.line_id FROM production_routes r JOIN route_versions v ON(v.laboratory_id,v.route_id)=(r.laboratory_id,r.id)JOIN route_nodes n ON(n.laboratory_id,n.route_id,n.version)=(v.laboratory_id,v.route_id,v.version)JOIN stations s ON(s.laboratory_id,s.id)=(n.laboratory_id,n.station_id)WHERE r.laboratory_id=$1 AND r.active AND v.status='publicada'AND s.active ORDER BY r.id,n.ordinal LIMIT 1",[config.labId])).rows[0];assert.ok(route,'Ruta publicada SINTÉTICA requerida');
 list=(await c.query('SELECT coalesce(cp.price_list_id,(SELECT id FROM price_lists WHERE laboratory_id=$1 AND is_default AND active LIMIT 1))AS id FROM customer_profiles cp WHERE laboratory_id=$1 AND customer_id=$2',[config.labId,customer])).rows[0].id;assert.ok(list);
 const operation=randomUUID();await c.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash)VALUES($1,$2,$3,'guardarConfiguracion','incorporacion-circuito-SINTETICO')",[config.labId,USERS.admin,operation]);
 const status=(await c.query('SELECT status FROM customer_profiles WHERE laboratory_id=$1 AND customer_id=$2',[config.labId,customer])).rows[0].status;
 for(const[scope,patch]of[['comercial.precios',{redondeo:'ninguno',mostrar_iva_incluido:false}],['comercial.descuento_dentista',{activo:false,aplica_sobre_precio_especial:false,tope_pct:'100'}],['ordenes.duplicados',{valor:24,unidad:'horas'}],['finanzas.credito',{bloquear_con_vencido:false,dias_credito_default:30}],['clientes.estados',{[status]:{bloquea_aprobacion:false,descripcion:'Estado SINTÉTICO'}}]]){const current=(await c.query('SELECT v.payload FROM settings_current s JOIN settings_versions v ON(v.laboratory_id,v.scope,v.revision)=(s.laboratory_id,s.scope,s.revision)WHERE s.laboratory_id=$1 AND s.scope=$2',[config.labId,scope])).rows[0]?.payload??{},revision=(await c.query('SELECT(coalesce(max(revision),0)+1)::text AS revision FROM settings_versions WHERE laboratory_id=$1 AND scope=$2',[config.labId,scope])).rows[0].revision;await c.query('INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason)VALUES($1,$2,$3,$4,$5,$6,$7)',[config.labId,scope,revision,JSON.stringify({...current,...patch}),USERS.admin,operation,'Configuración de prueba SINTÉTICA']);await c.query('INSERT INTO settings_current(laboratory_id,scope,revision)VALUES($1,$2,$3)ON CONFLICT(laboratory_id,scope)DO UPDATE SET revision=excluded.revision',[config.labId,scope,revision]);}
 const rev=(await c.query('SELECT coalesce(max(config_revision),0)+1 AS rev FROM incorporation_config_versions WHERE laboratory_id=$1',[config.labId])).rows[0].rev;await c.query("INSERT INTO incorporation_config_versions(laboratory_id,config_revision,mode,reason)VALUES($1,$2,'por_trabajos','Modo SINTÉTICO para incorporación parcial')",[config.labId,rev]);await c.query('INSERT INTO incorporation_config(laboratory_id,config_revision)VALUES($1,$2)ON CONFLICT(laboratory_id)DO UPDATE SET config_revision=excluded.config_revision',[config.labId,rev]);
 await c.query("INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,attributes)VALUES($1,$2,'motivos_correccion_estado','ensayo-circuito','Corrección SINTÉTICA','{}')ON CONFLICT(laboratory_id,catalog_key,code)DO NOTHING",[config.labId,randomUUID()]);await c.query("UPDATE operations SET status='confirmed',http_status=200,result='{}' WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3",[config.labId,USERS.admin,operation]);await c.query('COMMIT');
 }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
});
after(async()=>{
 if(modoPrevio!==null)await owner.query('UPDATE incorporation_config SET config_revision=$2 WHERE laboratory_id=$1',[config.labId,modoPrevio]);
 await restaurarConfiguracion(owner,config.labId,USERS.admin,configuracionPrevia??[]);await app?.close();await owner.end();});
// S42-T3: CA-113 (V-252: cotización desactualizada, con y sin economía) y CA-126 (aviso de recepción en /revision) por HTTP. Datos SINTÉTICOS.
const post=(path,body,options={})=>http.post(admin,path,body,{...options,extraHeaders:{...options.extraHeaders,'x-order-context':context}});
async function dto(id){const r=await http.raw(admin,{url:`/api/v1/captura/ordenes/${id}`,headers:{'x-order-context':context}});assert.equal(r.status,200,JSON.stringify(r.body));return r.body;}
const OK=(r,s=200)=>{assert.equal(r.status,s,JSON.stringify(r.body));return r.body;};
const comRev=async id=>(await owner.query('SELECT coalesce((SELECT revision FROM capture_commercial_state WHERE laboratory_id=$1 AND order_id=$2),0)::text r',[config.labId,id])).rows[0].r;
async function crear({prices=['100.00'],urgent=[],hook=null,quote=true,send=true,routing=true}={}){
 const c=await owner.connect();const items=[];try{await c.query('BEGIN');for(let i=0;i<prices.length;i++){const item=randomUUID();await c.query("INSERT INTO catalog_items(laboratory_id,id,category)VALUES($1,$2,'fija')",[config.labId,item]);await c.query(`INSERT INTO catalog_item_versions(laboratory_id,item_id,version,display_name,unit,details_schema_version,synthetic,enabled,concept_class,search_key,charge_unit,material_mode,restoration_kind,business_days)VALUES($1,$2,1,'Concepto S29 SINTÉTICO','pieza','sin-detalles-v1',true,true,'principal','s29-sintetico','pieza','no_aplica','definitiva',0)`,[config.labId,item]);await c.query("INSERT INTO catalog_item_version_roles(laboratory_id,item_id,version,role,admits_normal,admits_ausente,admits_implante)VALUES($1,$2,1,'unidad',true,false,false)",[config.labId,item]);await c.query("INSERT INTO price_list_items(laboratory_id,price_list_id,catalog_item_id,price_key,price,zero_declared,zero_reason)VALUES($1,$2,$3,'unico',$4,false,NULL)",[config.labId,list,item,prices[i]]);if(routing)await c.query('INSERT INTO catalog_item_routing(laboratory_id,catalog_item_id,line_id,route_id)VALUES($1,$2,$3,$4)',[config.labId,item,route.line_id,route.id]);items.push(item);}await c.query('COMMIT');}catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
 const body={contract_version:'2',context_id:context,customer_id:customer,header:{patient_reference:'S29 SINTÉTICO '+randomUUID(),requesting_dentist_id:dentist,dentition:'adulta',received_at:null,requested_due_date:null,instructions:null},sent_items:[],tooth_states:[],works:items.map((item,i)=>({client_work_key:randomUUID(),catalog_item_id:item,catalog_item_version:'1',quantity:'1',description:'Trabajo S29 '+i,instructions:null,urgent:Boolean(urgent[i]),requested_due_date:null,lines:[{line_no:1,line_key:randomUUID(),catalog_item_id:item,catalog_item_version:'1',restoration_kind:'definitiva',arch:'superior',teeth:[{tooth:11+i,role:'unidad'}],connectors:[]}]}))};
 const made=OK(await post('/api/v1/captura/ordenes',body),201),id=made.order_id;const f={id,items,body,quoteRevision:null};
 if(hook)await hook(f);
 if(quote){f.quote=await cotizar(f);}
 if(send){const scan=OK(await post(`/api/v1/captura/ordenes/${id}/escaneos`,{context_id:context,url:'https://example.com/escaneo-s29-sintetico',replaces_link_id:null}),201);const s=await dto(id);OK(await post(`/api/v1/captura/ordenes/${id}/enviar`,{context_id:context,expected_revision:s.revision,attachment_ids:[],scan_link_ids:[scan.link_id]}));}
 return f;
}
async function cotizar(f,{kind='guardada',reason=null}={}){const s=await dto(f.id),r=await post(`/api/v1/captura/ordenes/${f.id}/cotizacion`,{context_id:context,expected_revision:s.admin_revision,kind,reason});if(r.status===201)f.quoteRevision=r.body.quote_revision;return r;}
async function accept(f){const state=await dto(f.id),date=(await owner.query("SELECT((clock_timestamp()AT TIME ZONE $1)::date+7)::text AS date",[config.laboratoryTimezone])).rows[0].date;return post(`/api/v1/captura/ordenes/${f.id}/aceptacion`,{context_id:context,expected_revision:state.admin_revision,expected_order_revision:state.revision,quote_revision:f.quoteRevision,priority:'normal',site_id:null,observations:null,commitments:state.works.map(w=>({work_id:w.work_id,committed_due_date:date,requested_due_date_response:null,reason_code:'otro',reason:'Fecha manual SINTÉTICA sin recepción'}))});}
const subirPrecio=(f,price)=>owner.query("UPDATE price_list_items SET price=$4,revision=revision+1 WHERE laboratory_id=$1 AND price_list_id=$2 AND catalog_item_id=$3 AND price_key='unico'",[config.labId,list,f.items[0],price]);
const cuantasCot=async id=>(await owner.query('SELECT count(*)::int n FROM order_quotes WHERE laboratory_id=$1 AND order_id=$2',[config.labId,id])).rows[0].n;
// Usuario que revisa sin ordenes.economia ni finanzas.leer (DEC-CAP-76), con contexto propio.
async function usuarioSinEconomia(){
 const uid=randomUUID(),rid=randomUUID();
 await owner.query('INSERT INTO users(laboratory_id,id,display_name)VALUES($1,$2,$3)',[config.labId,uid,'Revisa sin economía · SINTÉTICO']);
 await owner.query('INSERT INTO roles(laboratory_id,id,label)VALUES($1,$2,$3)',[config.labId,rid,`Revisa sin economía ${rid.slice(0,6)}`]);
 for(const permission of['ordenes.leer','ordenes.revisar'])await owner.query("INSERT INTO role_permissions(id,laboratory_id,role_id,permission,scope,dentist_id)VALUES($1,$2,$3,$4,'laboratorio',NULL)",[randomUUID(),config.labId,rid,permission]);
 await owner.query('INSERT INTO user_roles(laboratory_id,user_id,role_id)VALUES($1,$2,$3)',[config.labId,uid,rid]);
 const who=await sesion(uid),ctx=randomUUID();
 await owner.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,capture_duty)VALUES($1,$2,$3,'lab_staff',$4,'reception')",[config.labId,ctx,uid,customer]);
 await owner.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,$3)',[config.labId,ctx,'orders.read']);
 return {who,ctx};
}
const base='/api/v1/captura/ordenes';
const leer=(who,ctx,path)=>http.raw(who,{url:`${base}/${path}`,headers:{'x-order-context':ctx}});
const cot=async id=>OK(await http.raw(admin,{url:`${base}/${id}/cotizacion`,headers:{'x-order-context':context}}));
const importes=/\d+\.\d{2}/;

// El calendario laboral es global: se instala (y se restaura al terminar) para que /revision no se detenga en CONFIGURACION_PENDIENTE. Grupo aislado de captura-s30-cotejo (que exige base sin calendario).
async function calendario(){if((await owner.query("SELECT 1 FROM settings_current WHERE laboratory_id=$1 AND scope='laboratorio.calendario'",[config.labId])).rowCount)return;
 const op=randomUUID();await owner.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash,status,http_status,result)VALUES($1,$2,$3,'guardarConfiguracion','cotejo-s42-calendario','confirmed',200,'{}')",[config.labId,USERS.admin,op]);
 await owner.query("INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason)VALUES($1,'laboratorio.calendario','1',$2,$3,$4,'Calendario de prueba SINTÉTICO S42')",[config.labId,JSON.stringify({dias_laborables:[1,2,3,4,5],dias_no_laborables:[],dias_abiertos_extraordinarios:[],vigente_desde:'2026-01-01'}),USERS.admin,op]);
 await owner.query("INSERT INTO settings_current(laboratory_id,scope,revision)VALUES($1,'laboratorio.calendario','1')ON CONFLICT(laboratory_id,scope)DO UPDATE SET revision=excluded.revision",[config.labId]);}
const V252_SIN='Pida a quien ve importes que la guarde otra vez.',V252_CON='Guarde la cotización otra vez.';
async function desactualizar(f){const nuevo=await crear({prices:['250.00'],quote:false,send:false}),d=await dto(f.id);
 OK(await post(`${base}/${f.id}/edicion`,{edit:{...f.body,expected_revision:d.revision,reason:'Agregar trabajo SINTÉTICO',works:[{...f.body.works[0],work_id:d.works[0].work_id},{...nuevo.body.works[0],client_work_key:randomUUID(),lines:nuevo.body.works[0].lines.map(l=>({...l,line_key:randomUUID(),teeth:[{tooth:21,role:'unidad'}]}))}]},expected_admin_revision:d.admin_revision,reenviar:false,quote_reference:null}));}
const aceptarCon=async(who,ctx,f)=>{const s=await dto(f.id),day=(await owner.query("SELECT((clock_timestamp()AT TIME ZONE $1)::date+7)::text d",[config.laboratoryTimezone])).rows[0].d;
 return http.post(who,`${base}/${f.id}/aceptacion`,{context_id:ctx,expected_revision:s.admin_revision,expected_order_revision:s.revision,quote_revision:f.quoteRevision,priority:'normal',site_id:null,observations:null,commitments:s.works.map(w=>({work_id:w.work_id,committed_due_date:day,requested_due_date_response:null,reason_code:'otro',reason:'Compromiso SINTÉTICO'}))},{extraHeaders:{'x-order-context':ctx}});};
const errores=r=>r.body.acceptance_errors??[r.body];
test('CA-113 V-252: sin economía y cotización desactualizada, la aceptación da el texto literal y nombra lo que cambió',async()=>{
 const f=await crear({prices:['100.00']});await desactualizar(f);sinEconomia=await usuarioSinEconomia();const{who,ctx}=sinEconomia;
 const r=await aceptarCon(who,ctx,f);assert.ok([409,422].includes(r.status),JSON.stringify(r.body));
 const err=errores(r).find(x=>/Pida a quien ve importes/.test(x.message));assert.ok(err,JSON.stringify(r.body));
 assert.ok(/^.+\. Pida a quien ve importes que la guarde otra vez\.$/.test(err.message)||err.message.endsWith(V252_SIN),err.message);
 assert.match(err.message,/versión de un trabajo/);assert.doesNotMatch(JSON.stringify(r.body),importes);
 assert.equal((await owner.query('SELECT count(*)::int n FROM order_reviews WHERE laboratory_id=$1 AND order_id=$2',[config.labId,f.id])).rows[0].n,0,'no se aceptó');
});
test('CA-113 V-252: la pantalla de revisión (/revision) trae el mismo texto en missing para quien no ve importes',async()=>{
 await calendario();const f=await crear({prices:['100.00'],urgent:[true],quote:false});const d0=await dto(f.id);
 OK(await post(`${base}/${f.id}/urgencia`,{context_id:context,expected_revision:d0.works[0].admin_revision,work_id:d0.works[0].work_id,pct:'30',reason:'Urgencia fijada S42 SINTÉTICA'}));
 OK(await cotizar(f),201);const d1=await dto(f.id);
 OK(await post(`${base}/${f.id}/urgencia`,{context_id:context,expected_revision:d1.works[0].admin_revision,work_id:d1.works[0].work_id,pct:'35',reason:'Cambio de urgencia S42 SINTÉTICO'}));
 sinEconomia=await usuarioSinEconomia();const{who,ctx}=sinEconomia;
 // Decisión 22 de cierre (David, 2026-10-21): fijar o cambiar el % de urgencia guarda una cotización nueva; no la deja desactualizada.
 const fresca=await leer(who,ctx,`${f.id}/revision`);assert.equal(fresca.status,200,JSON.stringify(fresca.body));
 assert.equal(fresca.body.quote.fresh,true);assert.ok(!fresca.body.missing.some(x=>x.message.endsWith(V252_SIN)),JSON.stringify(fresca.body.missing));
 // Lo que sí la desactualiza: retirar un trabajo tras cotizar (la edición del laboratorio recotiza, el retiro de una orden sin aceptar no): sale V-252.
 await owner.query("INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,attributes)VALUES($1,$2,'motivos_cancelacion','retiro-s42','Retiro SINTÉTICO S42',jsonb_build_object('exige_orden_relacionada',false))ON CONFLICT DO NOTHING",[config.labId,randomUUID()]);
 const g=await crear({prices:['100.00','100.00']});const dg=await dto(g.id);
 OK(await post(`${base}/${g.id}/trabajos/${dg.works[1].work_id}/retiro`,{context_id:context,expected_revision:dg.admin_revision,expected_order_revision:dg.revision,expected_work_revision:dg.works[1].work_revision,reason_code:'retiro-s42',reason:'Retiro SINTÉTICO tras cotizar',acceptance_commitments:[]}));
 const r=await leer(who,ctx,`${g.id}/revision`);assert.equal(r.status,200,JSON.stringify(r.body));
 const m=r.body.missing.find(x=>x.message.endsWith(V252_SIN));assert.ok(m,JSON.stringify({m:r.body.missing,q:r.body.quote}));assert.match(m.message,/versión de un trabajo/);
 assert.equal(r.body.quote.fresh,false);assert.equal(r.body.economy,null);assert.doesNotMatch(JSON.stringify(r.body),/"(unit_price|line_amount|gross_amount|total)"/);
});
test('CA-113 V-252: quien sí ve importes recibe «Guarde la cotización otra vez.»',async()=>{
 const f=await crear({prices:['100.00']});await desactualizar(f);
 const r=await accept(f);assert.ok([409,422].includes(r.status),JSON.stringify(r.body));
 const err=errores(r).find(x=>x.message.endsWith(V252_CON));assert.ok(err,JSON.stringify(r.body));assert.doesNotMatch(err.message,/Pida a quien/);
});
test('CA-126: /revision sin recepción entrega «Falta registrar la recepción» por trabajo',async()=>{
 const f=await crear({prices:['100.00'],send:false});const r=OK(await http.raw(admin,{url:`${base}/${f.id}/revision`,headers:{'x-order-context':context}}));
 assert.ok(r.date_proposals.length>=1);for(const p of r.date_proposals){assert.equal(p.proposed_due_date,null);assert.equal(p.aviso,'Falta registrar la recepción');}
});
