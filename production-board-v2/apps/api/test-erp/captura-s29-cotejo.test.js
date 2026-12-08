import {capturarConfiguracion,restaurarConfiguracion,instalarCalendarioSintetico} from './captura-configuracion-fixture.js';
import test,{before,after}from'node:test';import assert from'node:assert/strict';import{randomUUID}from'node:crypto';import{owner,config,USERS,nuevaApp,cliente,sesion}from'./helpers.js';
let app,http,admin,context,customer,dentist,route,list;
let configuracionPrevia,modoPrevio;
before(async()=>{
 modoPrevio=(await owner.query('SELECT config_revision FROM incorporation_config WHERE laboratory_id=$1',[config.labId])).rows[0]?.config_revision??null;
 configuracionPrevia=await capturarConfiguracion(owner,config.labId,['comercial.precios','clientes.estados','finanzas.credito','laboratorio.calendario']);await instalarCalendarioSintetico(owner,config.labId,USERS.admin);
 app=await nuevaApp({dispatcher:false});http=cliente(app);admin=await sesion('admin');const c=await owner.connect();try{await c.query('BEGIN');
 const source=(await c.query("SELECT customer_id,dentist_id FROM customer_dentists WHERE laboratory_id=$1 AND active ORDER BY customer_id,dentist_id LIMIT 1",[config.labId])).rows[0];assert.ok(source);customer=source.customer_id;dentist=source.dentist_id;context=randomUUID();await c.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,capture_duty)VALUES($1,$2,$3,'lab_staff',$4,'reception')",[config.labId,context,USERS.admin,customer]);for(const permission of['orders.read','orders.create','orders.economy.read'])await c.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,$3)',[config.labId,context,permission]);
 route=(await c.query("SELECT r.id,r.line_id FROM production_routes r JOIN route_versions v ON(v.laboratory_id,v.route_id)=(r.laboratory_id,r.id)JOIN route_nodes n ON(n.laboratory_id,n.route_id,n.version)=(v.laboratory_id,v.route_id,v.version)JOIN stations s ON(s.laboratory_id,s.id)=(n.laboratory_id,n.station_id)WHERE r.laboratory_id=$1 AND r.active AND v.status='publicada'AND s.active ORDER BY r.id,n.ordinal LIMIT 1",[config.labId])).rows[0];assert.ok(route,'Ruta publicada SINTÉTICA requerida');
 list=(await c.query('SELECT coalesce(cp.price_list_id,(SELECT id FROM price_lists WHERE laboratory_id=$1 AND is_default AND active LIMIT 1))AS id FROM customer_profiles cp WHERE laboratory_id=$1 AND customer_id=$2',[config.labId,customer])).rows[0].id;assert.ok(list);
 const operation=randomUUID();await c.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash)VALUES($1,$2,$3,'guardarConfiguracion','incorporacion-circuito-SINTETICO')",[config.labId,USERS.admin,operation]);
 const status=(await c.query('SELECT status FROM customer_profiles WHERE laboratory_id=$1 AND customer_id=$2',[config.labId,customer])).rows[0].status;
 for(const[scope,patch]of[['comercial.precios',{redondeo:'ninguno',mostrar_iva_incluido:false}],['ordenes.duplicados',{valor:24,unidad:'horas'}],['finanzas.credito',{bloquear_con_vencido:false,dias_credito_default:30}],['clientes.estados',{[status]:{bloquea_aprobacion:false,descripcion:'Estado SINTÉTICO'}}]]){const current=(await c.query('SELECT v.payload FROM settings_current s JOIN settings_versions v ON(v.laboratory_id,v.scope,v.revision)=(s.laboratory_id,s.scope,s.revision)WHERE s.laboratory_id=$1 AND s.scope=$2',[config.labId,scope])).rows[0]?.payload??{},revision=(await c.query('SELECT(coalesce(max(revision),0)+1)::text AS revision FROM settings_versions WHERE laboratory_id=$1 AND scope=$2',[config.labId,scope])).rows[0].revision;await c.query('INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason)VALUES($1,$2,$3,$4,$5,$6,$7)',[config.labId,scope,revision,JSON.stringify({...current,...patch}),USERS.admin,operation,'Configuración de prueba SINTÉTICA']);await c.query('INSERT INTO settings_current(laboratory_id,scope,revision)VALUES($1,$2,$3)ON CONFLICT(laboratory_id,scope)DO UPDATE SET revision=excluded.revision',[config.labId,scope,revision]);}
 const rev=(await c.query('SELECT coalesce(max(config_revision),0)+1 AS rev FROM incorporation_config_versions WHERE laboratory_id=$1',[config.labId])).rows[0].rev;await c.query("INSERT INTO incorporation_config_versions(laboratory_id,config_revision,mode,reason)VALUES($1,$2,'por_trabajos','Modo SINTÉTICO para incorporación parcial')",[config.labId,rev]);await c.query('INSERT INTO incorporation_config(laboratory_id,config_revision)VALUES($1,$2)ON CONFLICT(laboratory_id)DO UPDATE SET config_revision=excluded.config_revision',[config.labId,rev]);
 await c.query("INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,attributes)VALUES($1,$2,'motivos_correccion_estado','ensayo-circuito','Corrección SINTÉTICA','{}')ON CONFLICT(laboratory_id,catalog_key,code)DO NOTHING",[config.labId,randomUUID()]);await c.query("UPDATE operations SET status='confirmed',http_status=200,result='{}' WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3",[config.labId,USERS.admin,operation]);await c.query('COMMIT');
 }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
});
after(async()=>{
 if(modoPrevio!==null)await owner.query('UPDATE incorporation_config SET config_revision=$2 WHERE laboratory_id=$1',[config.labId,modoPrevio]);
 await restaurarConfiguracion(owner,config.labId,USERS.admin,configuracionPrevia??[]);await app?.close();await owner.end();});
// S29-T4: cotejo por API de CA-108, CA-110, CA-112, CA-113, CA-115, CA-117, CA-118 y CA-119. Datos SINTÉTICOS.
// Los importes de CASO-004/005/007/021/049/057 se reproducen con conceptos de un solo precio de igual importe; la cobertura del dominio está en captura-cotizacion.test.js.
// Al final, grupo aislado: cambia el modo de incorporación (se restaura en after).
const post=(path,body,options={})=>http.post(admin,path,body,{...options,extraHeaders:{...options.extraHeaders,'x-order-context':context}});
async function dto(id){const r=await http.raw(admin,{url:`/api/v1/captura/ordenes/${id}`,headers:{'x-order-context':context}});assert.equal(r.status,200,JSON.stringify(r.body));return r.body;}
const OK=(r,s=200)=>{assert.equal(r.status,s,JSON.stringify(r.body));return r.body;};
async function crear({prices=['100.00'],hook=null,quote=true,send=true,routing=true}={}){
 const c=await owner.connect();const items=[];try{await c.query('BEGIN');for(let i=0;i<prices.length;i++){const item=randomUUID();await c.query("INSERT INTO catalog_items(laboratory_id,id,category)VALUES($1,$2,'fija')",[config.labId,item]);await c.query(`INSERT INTO catalog_item_versions(laboratory_id,item_id,version,display_name,unit,details_schema_version,synthetic,enabled,concept_class,search_key,charge_unit,material_mode,restoration_kind,business_days)VALUES($1,$2,1,'Concepto S29 SINTÉTICO','pieza','sin-detalles-v1',true,true,'principal','s29-sintetico','pieza','no_aplica','definitiva',0)`,[config.labId,item]);await c.query("INSERT INTO catalog_item_version_roles(laboratory_id,item_id,version,role,admits_normal,admits_ausente,admits_implante)VALUES($1,$2,1,'unidad',true,false,false)",[config.labId,item]);await c.query("INSERT INTO price_list_items(laboratory_id,price_list_id,catalog_item_id,price_key,price,zero_declared,zero_reason)VALUES($1,$2,$3,'unico',$4,false,NULL)",[config.labId,list,item,prices[i]]);if(routing)await c.query('INSERT INTO catalog_item_routing(laboratory_id,catalog_item_id,line_id,route_id)VALUES($1,$2,$3,$4)',[config.labId,item,route.line_id,route.id]);items.push(item);}await c.query('COMMIT');}catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
 const body={contract_version:'2',context_id:context,customer_id:customer,header:{patient_reference:'S29 SINTÉTICO '+randomUUID(),requesting_dentist_id:dentist,dentition:'adulta',received_at:null,requested_due_date:null,instructions:null},sent_items:[],tooth_states:[],works:items.map((item,i)=>({client_work_key:randomUUID(),catalog_item_id:item,catalog_item_version:'1',quantity:'1',description:'Trabajo S29 '+i,instructions:null,requested_due_date:null,lines:[{line_no:1,line_key:randomUUID(),catalog_item_id:item,catalog_item_version:'1',restoration_kind:'definitiva',arch:'superior',teeth:[{tooth:11+i,role:'unidad'}],connectors:[]}]}))};
 const made=OK(await post('/api/v1/captura/ordenes',body),201),id=made.order_id;const f={id,items,quoteRevision:null};
 if(hook)await hook(f);
 if(quote){f.quote=await cotizar(f);}
 if(send){const scan=OK(await post(`/api/v1/captura/ordenes/${id}/escaneos`,{context_id:context,url:'https://example.com/escaneo-s29-sintetico',replaces_link_id:null}),201);const s=await dto(id);OK(await post(`/api/v1/captura/ordenes/${id}/enviar`,{context_id:context,expected_revision:s.revision,attachment_ids:[],scan_link_ids:[scan.link_id]}));}
 return f;
}
async function cotizar(f,{kind='guardada',reason=null}={}){const s=await dto(f.id),r=await post(`/api/v1/captura/ordenes/${f.id}/cotizacion`,{context_id:context,expected_revision:s.admin_revision,kind,reason});if(r.status===201)f.quoteRevision=r.body.quote_revision;return r;}
async function accept(f,respuestaFecha=null,extra={}){const state=await dto(f.id),date=(await owner.query("SELECT((clock_timestamp()AT TIME ZONE $1)::date+7)::text AS date",[config.laboratoryTimezone])).rows[0].date;return post(`/api/v1/captura/ordenes/${f.id}/aceptacion`,{context_id:context,expected_revision:state.admin_revision,expected_order_revision:state.revision,quote_revision:f.quoteRevision,priority:'normal',site_id:null,observations:null,commitments:state.works.map(w=>({work_id:w.work_id,committed_due_date:date,requested_due_date_response:respuestaFecha,reason_code:'otro',reason:'Fecha manual SINTÉTICA sin recepción'})),...extra});}
async function incorporar(f,workIds=null){const state=await dto(f.id);return post(`/api/v1/captura/ordenes/${f.id}/incorporacion`,{context_id:context,expected_revision:state.admin_revision,expected_order_revision:state.revision,quote_revision:f.quoteRevision,work_ids:workIds});}
const qw=async(id,rev)=>(await owner.query('SELECT work_id,subtotal::text subtotal,total::text total FROM order_quote_works WHERE laboratory_id=$1 AND order_id=$2 AND quote_revision=$3 ORDER BY work_id',[config.labId,id,rev])).rows;
const adm=async id=>(await owner.query("SELECT frozen_at,amount::text amount,approved_at,incorporation_status,current_quote_revision::text cq,(SELECT count(*)::int FROM charges ch WHERE ch.laboratory_id=a.laboratory_id AND ch.order_id=a.order_id AND ch.kind='orden')AS cargos FROM order_admin a WHERE laboratory_id=$1 AND order_id=$2",[config.labId,id])).rows[0];
const subirPrecio=(f,price)=>owner.query("UPDATE price_list_items SET price=$4,revision=revision+1 WHERE laboratory_id=$1 AND price_list_id=$2 AND catalog_item_id=$3 AND price_key='unico'",[config.labId,list,f.items[0],price]);
const cuantasCot=async id=>(await owner.query('SELECT count(*)::int n FROM order_quotes WHERE laboratory_id=$1 AND order_id=$2',[config.labId,id])).rows[0].n;

// ------------------------------------------------------------------ CA-110 (R-110 · S-10)
// C5 (David, 2026-11-10): se quitó el caso de 55 con 7.3 % (redondeo del descuento por línea, que ya no existe).
test('CA-110: 4.35 sin recargo da total 4.35; todo importe viaja como texto con 2 decimales y se guarda numeric(14,2)',async()=>{
 const f=await crear({prices:['4.35'],quote:false});const r=OK(await cotizar(f),201);
 assert.equal(r.total,'4.35');const [w]=await qw(f.id,f.quoteRevision);assert.deepEqual([w.subtotal,w.total],['4.35','4.35']);
 for(const v of [r.total])assert.match(v,/^\d+\.\d{2}$/);
 const g=OK(await http.raw(admin,{url:`/api/v1/captura/ordenes/${f.id}/cotizacion`,headers:{'x-order-context':context}}));
 const importes=[g.current.quote.total,...g.current.lines.map(l=>l.line_amount??l.amount)].filter(x=>x!=null);assert.ok(importes.length>=2);for(const v of importes)assert.equal(typeof v,'string'),assert.match(v,/^\d+\.\d{2}$/);
 for(const [t,c] of [['order_quotes','total'],['order_quote_works','total'],['order_price_lines','line_amount'],['order_admin','amount']]){
  const col=(await owner.query("SELECT data_type,numeric_precision p,numeric_scale s FROM information_schema.columns WHERE table_name=$1 AND column_name=$2",[t,c])).rows[0];assert.deepEqual([col?.data_type,col?.p,col?.s],['numeric',14,2],`${t}.${c}`);}
});

// ------------------------------------------------------------------ CA-112 (R-112 · CASO-021)
test('CA-112 CASO-021: 3,600 más 1,800 dan 5,400.00 en la vista previa del servidor y en la cotización guardada (C5: sin descuento por línea; antes 4,798.80 con 16.7 %)',async()=>{
 const f=await crear({prices:['3600.00','1800.00'],quote:false});
 const prev=OK(await http.raw(admin,{method:'GET',url:`/api/v1/captura/ordenes/${f.id}/cotizacion/preview`,headers:{'x-order-context':context}}));assert.equal(prev.total,'5400.00');
 const r=OK(await cotizar(f),201);assert.equal(r.total,'5400.00');
});
test('CA-112 el pedido con una clave «importe» (cliente) se rechaza con 400 y no guarda orden ni cotización',async()=>{
 const f=await crear({prices:['100.00'],quote:false,send:false}),antes=(await owner.query('SELECT count(*)::int n FROM orders WHERE laboratory_id=$1',[config.labId])).rows[0].n;
 const s=await dto(f.id);
 for(const [path,body] of [[`/api/v1/captura/ordenes/${f.id}/cotizacion`,{context_id:context,expected_revision:s.admin_revision,kind:'guardada',reason:null,importe:'1.00'}],
  ['/api/v1/captura/ordenes/cotizacion-previa',{context_id:context,importe:'1.00'}]]){const r=await post(path,body);assert.equal(r.status,400,path+' '+JSON.stringify(r.body));}
 assert.equal(await cuantasCot(f.id),0);assert.equal((await owner.query('SELECT count(*)::int n FROM orders WHERE laboratory_id=$1',[config.labId])).rows[0].n,antes);
});

// ------------------------------------------------------------------ CA-115 (R-115 · CASO-004)
test('CA-115 CASO-004: cotizado en 1,100 y el precio sube; recotizar sin motivo da MOTIVO_REQUERIDO; con motivo crea versión con el precio vigente (1,150) y conserva la inicial',async()=>{
 const f=await crear({prices:['1100.00']});const inicial=f.quoteRevision;
 await subirPrecio(f,'1150.00');
 const sin=await cotizar(f,{kind:'recotizacion',reason:null});assert.equal(sin.status,422,JSON.stringify(sin.body));assert.equal(sin.body.code,'MOTIVO_REQUERIDO');assert.equal(await cuantasCot(f.id),1);
 const con=OK(await cotizar(f,{kind:'recotizacion',reason:'El precio de la corona subió S29 SINTÉTICO'}),201);assert.equal(con.total,'1150.00');assert.notEqual(con.quote_revision,inicial);
 assert.equal(await cuantasCot(f.id),2);
 const ini=(await owner.query('SELECT total::text t FROM order_quotes WHERE laboratory_id=$1 AND order_id=$2 AND quote_revision=$3',[config.labId,f.id,inicial])).rows[0];assert.equal(ini.t,'1100.00','la inicial se conserva');
 assert.equal((await adm(f.id)).cq,String(con.quote_revision));
});
test('CA-115 la clínica no puede recotizar (403)',async()=>{
 const f=await crear({prices:['100.00']}),s=await dto(f.id);
 const clinica=await sesion('clinica').catch(()=>null);
 const r=await http.post(clinica??await sesion('tecnico'),`/api/v1/captura/ordenes/${f.id}/cotizacion`,{context_id:context,expected_revision:s.admin_revision,kind:'recotizacion',reason:'Intento S29'},{extraHeaders:{'x-order-context':context}});
 assert.ok([403,404].includes(r.status),JSON.stringify(r.body));assert.equal(await cuantasCot(f.id),1);
});

// ------------------------------------------------------------------ CA-113 (R-113)
test('CA-113 un cambio de catálogo/precio no altera la cotización guardada; un cambio de cabecera que sube orders.revision no la desactualiza y se puede aceptar',async()=>{
 const f=await crear({prices:['300.00']});
 await subirPrecio(f,'999.00');
 const g=OK(await http.raw(admin,{url:`/api/v1/captura/ordenes/${f.id}/cotizacion`,headers:{'x-order-context':context}}));assert.equal(g.current.quote.total,'300.00');
 const s=await dto(f.id);const cab=await http.post(await sesion('coordinador'),`/api/v1/tablero/ordenes/${f.id}/cabecera`,{expected_revision:s.revision,requested_due_date:'2099-02-01',reason:'Fecha solicitada corregida S29',coverage:s.works.map(w=>({work_id:w.work_id,affected:false,justification:'La fecha no cambia lo que se fabrica S29'}))});
 const d=await dto(f.id);
 if(cab.status===200){assert.notEqual(d.revision,s.revision,'sube orders.revision');}
 const a=await accept(f,d.header.requested_due_date?'contrapropuesta':null);OK(a);assert.equal((await adm(f.id)).cq,String(f.quoteRevision),'la cotización sigue vigente');
});
test('CA-113 (R-113, David 2026-12-07) cambiar el dentista de la cabecera desactualiza la cotización y aceptar procede con una cotización automática nueva',async()=>{
 const f=await crear({prices:['300.00']});
 let otro=(await owner.query('SELECT dentist_id FROM customer_dentists WHERE laboratory_id=$1 AND customer_id=$2 AND active AND dentist_id<>$3 LIMIT 1',[config.labId,customer,dentist])).rows[0]?.dentist_id;
 if(!otro){otro=randomUUID();await owner.query("INSERT INTO dentists(laboratory_id,id,display_name,active)VALUES($1,$2,'Segundo dentista CA113 SINTÉTICO',true)",[config.labId,otro]);
  await owner.query('INSERT INTO customer_dentists(laboratory_id,customer_id,dentist_id,active)VALUES($1,$2,$3,true)',[config.labId,customer,otro]);}
 const antes=(await owner.query('SELECT count(*)::int n FROM order_quotes WHERE laboratory_id=$1 AND order_id=$2',[config.labId,f.id])).rows[0].n;
 const d=await dto(f.id);
 const edit={contract_version:'2',context_id:context,customer_id:customer,expected_revision:d.revision,reason:'Cambio de dentista SINTÉTICO CA113',
  header:{patient_reference:d.header.patient_reference,requesting_dentist_id:otro,dentition:d.header.dentition,received_at:d.header.received_at,requested_due_date:d.header.requested_due_date,instructions:d.header.instructions},
  sent_items:d.sent_items,tooth_states:d.tooth_states,works:d.works.map(w=>({work_id:w.work_id,client_work_key:w.work_id,catalog_item_id:w.catalog_item_id,catalog_item_version:w.catalog_item_version,quantity:w.quantity,description:w.description,instructions:w.instructions,requested_due_date:w.requested_due_date,lines:w.lines}))};
 const e=await post(`/api/v1/captura/ordenes/${f.id}/edicion`,{edit,expected_admin_revision:d.admin_revision,reenviar:false,quote_reference:null});
 if(e.status!==200)assert.fail('edición de cabecera: '+JSON.stringify(e.body));
 // La edición con economía ya recotizó sola: hay una cotización nueva y vigente.
 assert.equal((await owner.query('SELECT count(*)::int n FROM order_quotes WHERE laboratory_id=$1 AND order_id=$2',[config.labId,f.id])).rows[0].n,antes+1);
 // Cotización desactualizada a mano (cambia la revisión comercial): aceptar ya no responde COTIZACION_DESACTUALIZADA, recotiza solo.
 await owner.query('INSERT INTO capture_commercial_state(laboratory_id,order_id,revision)VALUES($1,$2,1)ON CONFLICT(laboratory_id,order_id)DO UPDATE SET revision=capture_commercial_state.revision+1',[config.labId,f.id]);
 assert.equal((await owner.query('SELECT captura_cotizacion_vigente($1,$2,$3) AS v',[config.labId,f.id,(await adm(f.id)).cq])).rows[0].v,false,'la cotización guardada ya no corresponde a la orden');
 const previas=antes+1;
 // Con economía y la revisión que vio, un precio nuevo no se congela a ciegas: 409 COTIZACION_CAMBIO con el total, sin escribir nada.
 const visto=await accept({...f,quoteRevision:(await adm(f.id)).cq});assert.equal(visto.status,409,JSON.stringify(visto.body));assert.equal(visto.body.code,'COTIZACION_CAMBIO');assert.match(visto.body.message,/\$300\.00/);
 assert.equal((await owner.query('SELECT count(*)::int n FROM order_quotes WHERE laboratory_id=$1 AND order_id=$2',[config.labId,f.id])).rows[0].n,previas);
 assert.match(visto.body.quote_changes?.current_total??'',/^300\.00$/,'el 409 trae el total vigente');assert.ok(visto.body.quote_changes.current_quote_revision&&visto.body.quote_changes.previous_quote_revision,'y las dos revisiones');
 // El segundo aceptar queda atado a lo que mostró el 409: con un total distinto, otro 409; con el visto, procede.
 const otroTotal=await accept({...f,quoteRevision:null},null,{quote_total_visto:'123.45'});assert.equal(otroTotal.status,409,JSON.stringify(otroTotal.body));assert.equal(otroTotal.body.code,'COTIZACION_CAMBIO');
 const a=await accept({...f,quoteRevision:null},null,{quote_total_visto:visto.body.quote_changes.current_total});OK(a);
 const despues=(await owner.query('SELECT count(*)::int n,max(quote_revision)::text rev FROM order_quotes WHERE laboratory_id=$1 AND order_id=$2',[config.labId,f.id])).rows[0];
 assert.equal(despues.n,previas+1,'aceptar dejó una cotización automática nueva');assert.equal((await adm(f.id)).cq,despues.rev);
 assert.equal((await owner.query("SELECT reason FROM order_quotes WHERE laboratory_id=$1 AND order_id=$2 AND quote_revision=$3",[config.labId,f.id,despues.rev])).rows[0].reason,'Cotización automática');
});

// ------------------------------------------------------------------ CA-117 / CA-118 / CA-119 (modo «Por trabajos» del arranque)
test('CA-118 CASO-005: aceptar no congela ni crea cargo (approved_at fijado); recotizar sigue permitido; al incorporar congela y nace el cargo',async()=>{
 const f=await crear({prices:['1700.00']});OK(await accept(f));
 let a=await adm(f.id);assert.ok(a.approved_at);assert.equal(a.frozen_at,null);assert.equal(a.cargos,0);
 assert.equal((await owner.query('SELECT count(*)::int n FROM order_reviews WHERE laboratory_id=$1 AND order_id=$2',[config.labId,f.id])).rows[0].n>=1,true);
 await subirPrecio(f,'1750.00');
 const re=await cotizar(f,{kind:'recotizacion',reason:'Precio actualizado antes de producción S29'});
 assert.equal(re.status,201,JSON.stringify(re.body));assert.equal(re.body.total,'1750.00');
 a=await adm(f.id);assert.equal(a.frozen_at,null,'recotizar no congela');assert.equal(a.cargos,0);
 const inc=await incorporar(f);OK(inc);a=await adm(f.id);assert.ok(a.frozen_at,'al pasar a producción congela');assert.equal(a.cargos,1);assert.equal(a.amount,'1750.00');
});
test('CA-117 CASO-004: con la orden en producción la recotización da 409 PRECIO_CONGELADO y no crea versiones',async()=>{
 const f=await crear({prices:['1100.00']});OK(await accept(f));OK(await incorporar(f));
 const n=await cuantasCot(f.id),r=await cotizar(f,{kind:'recotizacion',reason:'Intento tras congelar S29'});assert.equal(r.status,409,JSON.stringify(r.body));assert.equal(r.body.code,'PRECIO_CONGELADO');assert.equal(await cuantasCot(f.id),n);
});
test('CA-117 dos trabajos «Por trabajos»: el primer paso congela la orden completa; el removible que aún no entra no se recotiza (409 PRECIO_CONGELADO)',async()=>{
 const f=await crear({prices:['100.00','100.00']});OK(await accept(f));const s=await dto(f.id);
 OK(await incorporar(f,[s.works[0].work_id]));const a=await adm(f.id);assert.ok(a.frozen_at);assert.equal(a.amount,'200.00');
 assert.equal((await owner.query('SELECT count(*)::int n FROM work_admin WHERE laboratory_id=$1 AND work_id=ANY($2) AND frozen_at IS NOT NULL',[config.labId,s.works.map(w=>w.work_id)])).rows[0].n,2);
 const r=await cotizar(f,{kind:'recotizacion',reason:'Trabajo aún sin entrar S29'});assert.equal(r.status,409,JSON.stringify(r.body));assert.equal(r.body.code,'PRECIO_CONGELADO');
});
test('CA-119 «Por trabajos»: al pasar el primero nace un solo cargo por toda la orden y al pasar el segundo no nace otro (DEC-CAP-36)',async()=>{
 const f=await crear({prices:['100.00','150.00']});OK(await accept(f));const s=await dto(f.id);
 OK(await incorporar(f,[s.works[0].work_id]));let a=await adm(f.id);assert.equal(a.cargos,1);assert.equal(a.amount,'250.00');
 OK(await incorporar(f,[s.works[1].work_id]));a=await adm(f.id);assert.equal(a.cargos,1);assert.equal(a.amount,'250.00');
 const ch=(await owner.query("SELECT amount::text a FROM charges WHERE laboratory_id=$1 AND order_id=$2 AND kind='orden'",[config.labId,f.id])).rows;assert.equal(ch.length,1);assert.equal(ch[0].a,'250.00');
});

// ------------------------------------------------------------------ Grupo AISLADO: cambia el modo de incorporación a «Orden completa» (se restaura en after)
test('CA-119 CASO-049 «Orden completa»: el pago de 1,100 antes de aceptar queda como anticipo sin aplicar; aceptar no crea cargo; al incorporar nace un solo cargo de 1,100 con su desglose congelado',async()=>{
 const rev=(await owner.query('SELECT coalesce(max(config_revision),0)+1 AS rev FROM incorporation_config_versions WHERE laboratory_id=$1',[config.labId])).rows[0].rev;
 await owner.query("INSERT INTO incorporation_config_versions(laboratory_id,config_revision,mode,reason)VALUES($1,$2,'orden_completa','Modo SINTÉTICO S29')",[config.labId,rev]);await owner.query('UPDATE incorporation_config SET config_revision=$2 WHERE laboratory_id=$1',[config.labId,rev]);
 const f=await crear({prices:['1100.00']}),fin=await sesion('finanzas');
 const ctx=(await owner.query("SELECT id FROM order_contexts WHERE laboratory_id=$1 AND user_id=$2 AND kind='lab_admin'",[config.labId,USERS.finanzas])).rows[0].id;
 const cuenta=OK(await http.get(fin,`/api/v1/finanzas/cuentas/${customer}`)),hoy=cuenta.hoy??(await owner.query("SELECT (clock_timestamp() AT TIME ZONE $1)::date::text d",[config.laboratoryTimezone])).rows[0].d;
 const pago=OK(await http.post(fin,'/api/v1/finanzas/pagos',{context_id:ctx,customer_id:customer,amount:'1100.00',method:'efectivo',received_on:hoy,expected_account_revision:cuenta.revision}),201);
 const aplicado=async()=>(await owner.query('SELECT count(*)::int n FROM payment_applications WHERE laboratory_id=$1 AND payment_id=$2',[config.labId,pago.payment_id])).rows[0].n;
 OK(await accept(f));let a=await adm(f.id);assert.equal(a.cargos,0);assert.equal(a.frozen_at,null);assert.equal(await aplicado(),0,'el pago sigue como anticipo sin aplicar');
 const s=await dto(f.id);OK(await incorporar(f));a=await adm(f.id);assert.equal(a.cargos,1);assert.equal(a.amount,'1100.00');
 const ch=(await owner.query("SELECT amount::text a FROM charges WHERE laboratory_id=$1 AND order_id=$2 AND kind='orden'",[config.labId,f.id])).rows;assert.deepEqual(ch.map(x=>x.a),['1100.00']);
 const lineas=(await owner.query("SELECT coalesce(sum(line_amount),0)::text t,count(*)::int n FROM order_price_lines WHERE laboratory_id=$1 AND order_id=$2 AND quote_revision=$3",[config.labId,f.id,f.quoteRevision])).rows[0];assert.equal(lineas.t,'1100.00');assert.ok(lineas.n>=1);
 assert.equal(s.works.length,1);
});
