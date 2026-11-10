import {capturarConfiguracion,restaurarConfiguracion,instalarCalendarioSintetico} from './captura-configuracion-fixture.js';
import test,{before,after}from'node:test';import assert from'node:assert/strict';import{randomUUID}from'node:crypto';import{owner,config,USERS,nuevaApp,cliente,sesion}from'./helpers.js';
let app,http,admin,tech,context,customer,dentist,route,list;
let configuracionPrevia;
before(async()=>{
 configuracionPrevia=await capturarConfiguracion(owner,config.labId,['comercial.precios','comercial.descuento_dentista','clientes.estados','finanzas.credito','laboratorio.calendario']);await instalarCalendarioSintetico(owner,config.labId,USERS.admin);
 app=await nuevaApp({dispatcher:false});http=cliente(app);admin=await sesion('admin');tech=await sesion('tecnico');const c=await owner.connect();try{await c.query('BEGIN');
 const source=(await c.query("SELECT customer_id,dentist_id FROM customer_dentists WHERE laboratory_id=$1 AND active ORDER BY customer_id,dentist_id LIMIT 1",[config.labId])).rows[0];assert.ok(source);customer=source.customer_id;dentist=source.dentist_id;context=randomUUID();await c.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,capture_duty)VALUES($1,$2,$3,'lab_staff',$4,'reception')",[config.labId,context,USERS.admin,customer]);for(const permission of['orders.read','orders.create','orders.economy.read'])await c.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,$3)',[config.labId,context,permission]);
 route=(await c.query("SELECT r.id,r.line_id FROM production_routes r JOIN route_versions v ON(v.laboratory_id,v.route_id)=(r.laboratory_id,r.id)JOIN route_nodes n ON(n.laboratory_id,n.route_id,n.version)=(v.laboratory_id,v.route_id,v.version)JOIN stations s ON(s.laboratory_id,s.id)=(n.laboratory_id,n.station_id)WHERE r.laboratory_id=$1 AND r.active AND v.status='publicada'AND s.active ORDER BY r.id,n.ordinal LIMIT 1",[config.labId])).rows[0];assert.ok(route,'Ruta publicada SINTÉTICA requerida');
 list=(await c.query('SELECT coalesce(cp.price_list_id,(SELECT id FROM price_lists WHERE laboratory_id=$1 AND is_default AND active LIMIT 1))AS id FROM customer_profiles cp WHERE laboratory_id=$1 AND customer_id=$2',[config.labId,customer])).rows[0].id;assert.ok(list);
 const operation=randomUUID();await c.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash)VALUES($1,$2,$3,'guardarConfiguracion','incorporacion-circuito-SINTETICO')",[config.labId,USERS.admin,operation]);
 const status=(await c.query('SELECT status FROM customer_profiles WHERE laboratory_id=$1 AND customer_id=$2',[config.labId,customer])).rows[0].status;
 for(const[scope,patch]of[['comercial.precios',{redondeo:'ninguno',mostrar_iva_incluido:false}],['comercial.descuento_dentista',{activo:false,aplica_sobre_precio_especial:false,tope_pct:'100'}],['ordenes.duplicados',{valor:24,unidad:'horas'}],['finanzas.credito',{bloquear_con_vencido:false,dias_credito_default:30}],['clientes.estados',{[status]:{bloquea_aprobacion:false,descripcion:'Estado SINTÉTICO'}}]]){const current=(await c.query('SELECT v.payload FROM settings_current s JOIN settings_versions v ON(v.laboratory_id,v.scope,v.revision)=(s.laboratory_id,s.scope,s.revision)WHERE s.laboratory_id=$1 AND s.scope=$2',[config.labId,scope])).rows[0]?.payload??{},revision=(await c.query('SELECT(coalesce(max(revision),0)+1)::text AS revision FROM settings_versions WHERE laboratory_id=$1 AND scope=$2',[config.labId,scope])).rows[0].revision;await c.query('INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason)VALUES($1,$2,$3,$4,$5,$6,$7)',[config.labId,scope,revision,JSON.stringify({...current,...patch}),USERS.admin,operation,'Configuración de prueba SINTÉTICA']);await c.query('INSERT INTO settings_current(laboratory_id,scope,revision)VALUES($1,$2,$3)ON CONFLICT(laboratory_id,scope)DO UPDATE SET revision=excluded.revision',[config.labId,scope,revision]);}
 const rev=(await c.query('SELECT coalesce(max(config_revision),0)+1 AS rev FROM incorporation_config_versions WHERE laboratory_id=$1',[config.labId])).rows[0].rev;await c.query("INSERT INTO incorporation_config_versions(laboratory_id,config_revision,mode,reason)VALUES($1,$2,'por_trabajos','Modo SINTÉTICO para incorporación parcial')",[config.labId,rev]);await c.query('INSERT INTO incorporation_config(laboratory_id,config_revision)VALUES($1,$2)ON CONFLICT(laboratory_id)DO UPDATE SET config_revision=excluded.config_revision',[config.labId,rev]);
 await c.query("INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,attributes)VALUES($1,$2,'motivos_correccion_estado','ensayo-circuito','Corrección SINTÉTICA','{}')ON CONFLICT(laboratory_id,catalog_key,code)DO NOTHING",[config.labId,randomUUID()]);await c.query("UPDATE operations SET status='confirmed',http_status=200,result='{}' WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3",[config.labId,USERS.admin,operation]);await c.query('COMMIT');
 }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
});after(async()=>{
 await restaurarConfiguracion(owner,config.labId,USERS.admin,configuracionPrevia??[]);await app?.close();await owner.end();});
const post=(path,body,options={})=>http.post(admin,path,body,{...options,extraHeaders:{...options.extraHeaders,'x-order-context':context}});
async function dto(id){const r=await http.raw(admin,{url:`/api/v1/captura/ordenes/${id}`,headers:{'x-order-context':context}});assert.equal(r.status,200,JSON.stringify(r.body));return r.body;}
async function create({count=2,price='100.00',routing=true,send=true,patient=null,urgent=false,headerDue=null,workDue=null}={}){
 const c=await owner.connect();const items=[];try{await c.query('BEGIN');for(let i=0;i<count;i++){const item=randomUUID();await c.query("INSERT INTO catalog_items(laboratory_id,id,category)VALUES($1,$2,'fija')",[config.labId,item]);await c.query(`INSERT INTO catalog_item_versions(laboratory_id,item_id,version,display_name,unit,details_schema_version,synthetic,enabled,concept_class,search_key,charge_unit,material_mode,restoration_kind,business_days)VALUES($1,$2,1,'Concepto circuito SINTÉTICO','pieza','sin-detalles-v1',true,true,'principal','circuito-sintetico','pieza','no_aplica','definitiva',0)`,[config.labId,item]);await c.query("INSERT INTO catalog_item_version_roles(laboratory_id,item_id,version,role,admits_normal,admits_ausente,admits_implante)VALUES($1,$2,1,'unidad',true,false,false)",[config.labId,item]);await c.query("INSERT INTO price_list_items(laboratory_id,price_list_id,catalog_item_id,price_key,price,zero_declared,zero_reason)VALUES($1,$2,$3,'unico',$4,$5,$6)",[config.labId,list,item,price,price==='0.00',price==='0.00'?'Sin cargo SINTÉTICO declarado':null]);if(routing)await c.query('INSERT INTO catalog_item_routing(laboratory_id,catalog_item_id,line_id,route_id)VALUES($1,$2,$3,$4)',[config.labId,item,route.line_id,route.id]);items.push(item);}await c.query('COMMIT');}catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
 const body={contract_version:'2',context_id:context,customer_id:customer,header:{patient_reference:patient??'Circuito SINTÉTICO '+randomUUID(),requesting_dentist_id:dentist,dentition:'adulta',received_at:null,requested_due_date:headerDue,instructions:null},sent_items:[],tooth_states:[],works:items.map((item,i)=>({client_work_key:randomUUID(),catalog_item_id:item,catalog_item_version:'1',quantity:'1',description:'Trabajo SINTÉTICO '+i,instructions:null,urgent,requested_due_date:workDue,lines:[{line_no:1,line_key:randomUUID(),catalog_item_id:item,catalog_item_version:'1',restoration_kind:'definitiva',arch:'superior',teeth:[{tooth:11+i,role:'unidad'}],connectors:[]}]}))};
 const made=await post('/api/v1/captura/ordenes',body);assert.equal(made.status,201,JSON.stringify(made.body));const id=made.body.order_id;const scan=await post(`/api/v1/captura/ordenes/${id}/escaneos`,{context_id:context,url:'https://example.com/escaneo-circuito-sintetico',replaces_link_id:null});assert.equal(scan.status,201,JSON.stringify(scan.body));
 if(!send)return{id,items};
 let state=await dto(id);const quote=await post(`/api/v1/captura/ordenes/${id}/cotizacion`,{context_id:context,expected_revision:state.admin_revision,kind:'guardada',reason:null});assert.equal(quote.status,201,JSON.stringify(quote.body));if(!urgent)assert.equal(quote.body.total,price==='0.00'?'0.00':count===2?'200.00':'100.00');
 state=await dto(id);const sent=await post(`/api/v1/captura/ordenes/${id}/enviar`,{context_id:context,expected_revision:state.revision,attachment_ids:[],scan_link_ids:[scan.body.link_id]});assert.equal(sent.status,200,JSON.stringify(sent.body));return{id,items,quoteRevision:quote.body.quote_revision};
}
const date7=async()=>(await owner.query("SELECT((clock_timestamp()AT TIME ZONE $1)::date+7)::text AS date",[config.laboratoryTimezone])).rows[0].date;
async function body(f,extra={}){const state=await dto(f.id),date=await date7();return{context_id:context,expected_revision:state.admin_revision,expected_order_revision:state.revision,quote_revision:f.quoteRevision,priority:'normal',site_id:null,observations:null,
 commitments:state.works.map(w=>({work_id:w.work_id,committed_due_date:date,requested_due_date_response:null,reason_code:'otro',reason:'Fecha manual SINTÉTICA sin recepción'})),...extra};}
const conteos=async id=>(await owner.query(`SELECT (SELECT count(*)::int FROM order_reviews WHERE laboratory_id=$1 AND order_id=$2)AS reviews,(SELECT count(*)::int FROM production_units WHERE laboratory_id=$1 AND order_id=$2)AS units,(SELECT count(*)::int FROM charges WHERE laboratory_id=$1 AND order_id=$2)AS charges,(SELECT count(*)::int FROM business_events WHERE laboratory_id=$1 AND order_id=$2 AND type='orden_enviada')AS events`,[config.labId,id])).rows[0];

// S36-T6 (CA-164, CA-168, CA-171; R-164, R-168, R-171; §10.21). Fixtures copiadas de captura-s36-revision.test.js.
const bandeja='/api/v1/captura/bandeja/por-aceptar',base='/api/v1/captura/ordenes',faltantes=r=>(r.body.acceptance_errors??[]).map(e=>e.code);
const getBandeja=(session=admin,ctx=context,query='')=>http.raw(session,{url:bandeja+query,headers:{'x-order-context':ctx}});
const getRevision=(id,session=admin,ctx=context)=>http.raw(session,{url:`${base}/${id}/revision`,headers:{'x-order-context':ctx}});
test('CA-164 la bandeja lista los pedidos enviados con canal, remitente, fecha, dentista y bandera de faltantes; sin borradores',async()=>{
 const f=await create({count:1});
 const borrador=await create({count:1,send:false});
 const r=await getBandeja(admin,context,'?limit=50');assert.equal(r.status,200,JSON.stringify(r.body));
 const fila=r.body.items.find(x=>x.order_id===f.id);assert.ok(fila,JSON.stringify(r.body.items.map(x=>x.order_id)));
 for(const k of['folio','customer_name','dentist_name','origin_channel','submitted_by_name','sent_at','has_missing','missing_count'])assert.ok(k in fila,k);
 assert.equal(typeof fila.has_missing,'boolean');assert.ok(fila.sent_at);
 const draftIds=(await owner.query("SELECT o.id FROM orders o JOIN order_admin a ON(a.laboratory_id,a.order_id)=(o.laboratory_id,o.id) WHERE o.laboratory_id=$1 AND a.review_status='borrador'",[config.labId])).rows.map(x=>x.id);
 assert.ok(draftIds.includes(borrador.id));
 for(const id of draftIds)assert.ok(!r.body.items.some(x=>x.order_id===id),'un borrador apareció en la bandeja');
});
test('CA-164 la bandeja pagina con cursor y no repite filas',async()=>{
 await create({count:1});await create({count:1});
 const a=await getBandeja(admin,context,'?limit=1');assert.equal(a.status,200,JSON.stringify(a.body));assert.equal(a.body.items.length,1);assert.ok(a.body.next_cursor);
 const b=await getBandeja(admin,context,`?limit=1&cursor=${a.body.next_cursor}`);assert.equal(b.status,200,JSON.stringify(b.body));
 assert.notEqual(b.body.items[0].order_id,a.body.items[0].order_id);
});
test('CA-164 una orden aceptada sale de la bandeja',async()=>{
 const f=await create({count:1});const ok=await post(`${base}/${f.id}/aceptacion`,await body(f));assert.equal(ok.status,200,JSON.stringify(ok.body));
 const r=await getBandeja(admin,context,'?limit=50');assert.ok(!r.body.items.some(x=>x.order_id===f.id));
});
test('CA-164 sin permiso de revisión, sin contexto del laboratorio o con contexto ajeno: 403',async()=>{
 const sinContexto=await http.raw(admin,{url:bandeja});assert.ok([400,403].includes(sinContexto.status),JSON.stringify(sinContexto.body));
 const ajeno=await getBandeja(tech,context);assert.equal(ajeno.status,403,JSON.stringify(ajeno.body));
 const clinica=randomUUID();await owner.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id)VALUES($1,$2,$3,'clinic_staff',$4)",[config.labId,clinica,USERS.tecnico,customer]);
 try{const r=await getBandeja(tech,clinica);assert.equal(r.status,403,JSON.stringify(r.body));}finally{await owner.query('DELETE FROM order_contexts WHERE laboratory_id=$1 AND id=$2',[config.labId,clinica]);}
});
test('CA-168 la vista de revisión trae la lista de faltantes con subcódigos (dentista desactivado) y se vacía al corregir',async()=>{
 const f=await create({count:1});
 const limpia=await getRevision(f.id);assert.equal(limpia.status,200,JSON.stringify(limpia.body));assert.ok(Array.isArray(limpia.body.missing));assert.ok(!limpia.body.missing.some(m=>m.code==='DENTISTA_NO_ACTIVO'));
 await owner.query('UPDATE dentists SET active=false WHERE laboratory_id=$1 AND id=$2',[config.labId,dentist]);
 try{const r=await getRevision(f.id);assert.equal(r.status,200,JSON.stringify(r.body));
  const codes=r.body.missing.map(m=>m.code);assert.ok(codes.includes('DENTISTA_NO_ACTIVO'),JSON.stringify(codes));
  assert.ok(r.body.missing.every(m=>m.code&&m.message));assert.ok(!codes.includes('COMPROMISOS_INCOMPLETOS'));
  const lista=await getBandeja(admin,context,'?limit=50');assert.equal(lista.body.items.find(x=>x.order_id===f.id).has_missing,true);
  // Misma fuente que aceptar: los mismos subcódigos que devuelve el 409.
  const aceptar=await post(`${base}/${f.id}/aceptacion`,await body(f));assert.equal(aceptar.status,409);
  for(const code of codes.filter(c=>c!=='DUPLICADO'))assert.ok(faltantes(aceptar).includes(code),code);
 }finally{await owner.query('UPDATE dentists SET active=true WHERE laboratory_id=$1 AND id=$2',[config.labId,dentist]);}
});
test('CA-168 la economía de la vista (precio por línea y situación comercial) solo viaja con economía del laboratorio',async()=>{
 const f=await create({count:1});
 const r=await getRevision(f.id);assert.equal(r.status,200,JSON.stringify(r.body));
 const caps=(await http.raw(admin,{url:'/api/v1/session'})).body.lab_capabilities??[],conEconomia=caps.includes('ordenes.economia')||caps.includes('finanzas.leer');
 assert.equal(r.body.economy!==null,conEconomia,JSON.stringify(caps));
 if(conEconomia){assert.ok(r.body.economy.price_lines.length>=1);for(const l of r.body.economy.price_lines)assert.ok(['lista','especial','segmento','segmento_excepcion'].includes(l.price_origin)&&l.price_status);assert.ok('commercial_status'in r.body.economy);}
 else assert.ok(!JSON.stringify(r.body).includes('price_origin'));
});
test('CA-171 una solicitud de cambio abierta aparece en la lista de faltantes (no como 409 aparte)',async()=>{
 const f=await create({count:1});
 const operation=randomUUID();await owner.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash,status,http_status,result)VALUES($1,$2,$3,'solicitarCambioCaptura','s36t6-SINTETICO','confirmed',201,'{}')",[config.labId,USERS.admin,operation]);
 const state=await dto(f.id);
 // El gatillo de guarda solo admite solicitudes sobre órdenes ya aprobadas; aquí se inserta una abierta sobre una orden en revisión, en una conexión con los gatillos omitidos.
 const cx=await owner.connect();try{await cx.query("SET session_replication_role='replica'");
 await cx.query("INSERT INTO order_change_requests(laboratory_id,id,order_id,request_kind,base_order_revision,reason,requested_by,context_id,operation_id)VALUES($1,$2,$3,'cambio',$4,'Solicitud SINTÉTICA S36-T6',$5,$6,$7)",[config.labId,randomUUID(),f.id,state.revision,USERS.admin,context,operation]);
 }finally{await cx.query("SET session_replication_role='origin'");cx.release();}
 const r=await getRevision(f.id);assert.equal(r.status,200,JSON.stringify(r.body));
 const item=r.body.missing.find(m=>m.code==='SOLICITUD_ABIERTA');assert.ok(item,JSON.stringify(r.body.missing));assert.match(item.message,/solicitud de cambio abierta/i);
 const aceptar=await post(`${base}/${f.id}/aceptacion`,await body(f));assert.equal(aceptar.status,409,JSON.stringify(aceptar.body));assert.equal(aceptar.body.code,'ACEPTACION_INCOMPLETA');assert.ok(faltantes(aceptar).includes('SOLICITUD_ABIERTA'));
 assert.deepEqual(await conteos(f.id),{reviews:0,units:0,charges:0,events:0});
});

// La urgencia se habilita por cliente (versión nueva, con motivo); el test la enciende y la deja como estaba.
async function urgenciaCliente(valor){
 const l=await http.get(admin,'/api/v1/captura/urgencia-clientes');assert.equal(l.status,200,JSON.stringify(l.body));const e=l.body.items.find(x=>x.id===customer);
 if(e.urgent_allowed===valor)return e.urgent_allowed;
 const r=await http.post(admin,`/api/v1/captura/clientes/${customer}/urgencia`,{urgent_allowed:valor,expected_revision:e.revision,reason:'Prueba SINTÉTICA de la bandeja'});assert.equal(r.status,200,JSON.stringify(r.body));return e.urgent_allowed;
}
// Decisión 33 (David, 2026-10-21): §10.21 agrega paciente, trabajos, urgentes y fecha deseada, con filtros; se conserva el filtro por cliente del contexto.
test('CA-164 §10.21 cada fila trae paciente, trabajos (tipo y cuántos), urgentes y fecha deseada',async()=>{
 const previa=await urgenciaCliente(true);
 try{
 const patient='Paciente SINTÉTICO '+randomUUID(),f=await create({count:2,patient,headerDue:'2031-03-20',workDue:null});
 const g=await create({count:2,urgent:true,workDue:'2031-03-05'});
 const r=await getBandeja(admin,context,'?limit=50');assert.equal(r.status,200,JSON.stringify(r.body));
 const a=r.body.items.find(x=>x.order_id===f.id),b=r.body.items.find(x=>x.order_id===g.id);assert.ok(a&&b);
 assert.equal(a.patient_name,patient);assert.equal(a.works_count,2);assert.equal(a.urgent_count,0);assert.deepEqual(a.work_types,[{type:'fija',count:2}]);assert.equal(a.desired_date,'2031-03-20');
 assert.equal(b.works_count,2);assert.equal(b.urgent_count,2);assert.equal(b.desired_date,'2031-03-05');// la del trabajo manda sobre la de la orden
 }finally{await urgenciaCliente(previa);}
});
test('CA-164 §10.21 filtros de cliente, dentista, canal, urgencia y fechas, combinados con el cliente del contexto',async()=>{
 const previa=await urgenciaCliente(true);
 try{
 const a=await create({count:1,urgent:true,headerDue:'2032-01-10'}),b=await create({count:1,headerDue:'2032-02-10'});
 // Todas las pruebas se acotan al año 2032 (fecha deseada) para aislarlas de otras órdenes de la base de pruebas.
 const aislar='deseada_desde=2032-01-01&deseada_hasta=2032-12-31';
 const ids=async q=>{const p=new URLSearchParams({limit:'50',deseada_desde:'2032-01-01',deseada_hasta:'2032-12-31'});for(const[k,v]of new URLSearchParams(q))p.set(k,v);const r=await getBandeja(admin,context,'?'+p);assert.equal(r.status,200,JSON.stringify(r.body));return r.body.items.map(x=>x.order_id);};
 const nombreCliente=(await owner.query('SELECT display_name FROM customers WHERE laboratory_id=$1 AND id=$2',[config.labId,customer])).rows[0].display_name;
 const nombreDentista=(await owner.query('SELECT display_name FROM dentists WHERE laboratory_id=$1 AND id=$2',[config.labId,dentist])).rows[0].display_name;
 const canal=(await getBandeja(admin,context,`?limit=50&${aislar}`)).body.items.find(x=>x.order_id===a.id).origin_channel;assert.ok(canal);
 let l=await ids('');assert.deepEqual(l.sort(),[a.id,b.id].sort());
 l=await ids(`canal=${encodeURIComponent(canal.toUpperCase())}`);assert.deepEqual(l.sort(),[a.id,b.id].sort());
 l=await ids('canal=canal-que-no-existe');assert.equal(l.length,0);
 l=await ids('urgentes=si');assert.deepEqual(l,[a.id]);
 l=await ids('urgentes=no');assert.deepEqual(l,[b.id]);
 l=await ids('deseada_desde=2032-02-01&deseada_hasta=2032-12-31');assert.deepEqual(l,[b.id]);
 l=await ids('deseada_hasta=2032-01-31');assert.deepEqual(l,[a.id]);
 const hoy=await date7();l=await ids(`enviado_desde=${hoy}`);assert.equal(l.length,0);
 l=await ids(`enviado_hasta=${hoy}&enviado_desde=2000-01-01`);assert.equal(l.length,2);
 l=await ids(`cliente=${encodeURIComponent(nombreCliente.toUpperCase())}&dentista=${encodeURIComponent(nombreDentista)}`);assert.equal(l.length,2);
 l=await ids(`cliente=${encodeURIComponent('inexistente-'+randomUUID())}`);assert.equal(l.length,0);
 l=await ids(`dentista=${encodeURIComponent('inexistente-'+randomUUID())}`);assert.equal(l.length,0);
 // Filtra antes de paginar: con limit=1 el filtro deja una sola fila y ningún cursor.
 const p=await getBandeja(admin,context,`?limit=1&${aislar}&urgentes=si`);assert.equal(p.body.items.length,1);assert.equal(p.body.next_cursor??null,null);
 // El cliente del contexto se conserva: un contexto de otro cliente no ve esas órdenes.
 const otro=(await owner.query('SELECT id FROM customers WHERE laboratory_id=$1 AND id<>$2 LIMIT 1',[config.labId,customer])).rows[0];
 if(otro){const ctx=randomUUID();await owner.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id)VALUES($1,$2,$3,'lab_staff',$4)",[config.labId,ctx,USERS.admin,otro.id]);
  try{const r=await getBandeja(admin,ctx,`?limit=50&${aislar}`);if(r.status===200)assert.equal(r.body.items.length,0,'el contexto de otro cliente vio órdenes ajenas');}finally{await owner.query('DELETE FROM order_contexts WHERE laboratory_id=$1 AND id=$2',[config.labId,ctx]);}}
 }finally{await urgenciaCliente(previa);}
});
test('CA-164 §10.21 un filtro inválido da 400 sin datos y sin permiso o contexto ajeno da 403',async()=>{
 for(const q of['urgentes=quiza','enviado_desde=ayer','deseada_hasta=2032-13-45','deseada_desde=2032-02-01&deseada_hasta=2032-01-01','cliente=','canal='+'x'.repeat(81),'filtro_raro=1']){
  const r=await getBandeja(admin,context,'?'+q);assert.equal(r.status,400,q+' '+JSON.stringify(r.body));assert.equal(r.body.items,undefined,q);}
 const r=await getBandeja(tech,context,'?urgentes=si');assert.equal(r.status,403,JSON.stringify(r.body));assert.equal(r.body.items,undefined);
});
