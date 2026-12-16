// C2 (David, 2026-11-10): 10 % por pago anticipado. Cliente TEC-01 de la semilla (sin saldo; un dentista más, migración 232), arnés aislado.
import {capturarConfiguracion,restaurarConfiguracion,instalarCalendarioSintetico} from './captura-configuracion-fixture.js';
import test,{before,after}from'node:test';import assert from'node:assert/strict';import{randomUUID}from'node:crypto';import{owner,config,USERS,nuevaApp,cliente,sesion}from'./helpers.js';
let app,http,admin,context,customer,dentist,route,list,pago;
let configuracionPrevia;
before(async()=>{
 configuracionPrevia=await capturarConfiguracion(owner,config.labId,['comercial.precios','comercial.pago_anticipado','clientes.estados','finanzas.credito','laboratorio.calendario']);await instalarCalendarioSintetico(owner,config.labId,USERS.admin);
 app=await nuevaApp({dispatcher:false});http=cliente(app);admin=await sesion('admin');const c=await owner.connect();try{await c.query('BEGIN');
 const source=(await c.query("SELECT cd.customer_id,cd.dentist_id FROM customer_dentists cd JOIN customer_profiles cp ON(cp.laboratory_id,cp.customer_id)=(cd.laboratory_id,cd.customer_id) WHERE cd.laboratory_id=$1 AND cd.active AND cp.code='TEC-01' LIMIT 1",[config.labId])).rows[0];assert.ok(source);customer=source.customer_id;dentist=source.dentist_id;context=randomUUID();await c.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,capture_duty)VALUES($1,$2,$3,'lab_staff',$4,'reception')",[config.labId,context,USERS.admin,customer]);for(const permission of['orders.read','orders.create','orders.economy.read'])await c.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,$3)',[config.labId,context,permission]);
 route=(await c.query("SELECT r.id,r.line_id FROM production_routes r JOIN route_versions v ON(v.laboratory_id,v.route_id)=(r.laboratory_id,r.id)JOIN route_nodes n ON(n.laboratory_id,n.route_id,n.version)=(v.laboratory_id,v.route_id,v.version)JOIN stations s ON(s.laboratory_id,s.id)=(n.laboratory_id,n.station_id)WHERE r.laboratory_id=$1 AND r.active AND v.status='publicada'AND s.active ORDER BY r.id,n.ordinal LIMIT 1",[config.labId])).rows[0];assert.ok(route,'Ruta publicada SINTÉTICA requerida');
 list=(await c.query('SELECT coalesce(cp.price_list_id,(SELECT id FROM price_lists WHERE laboratory_id=$1 AND is_default AND active LIMIT 1))AS id FROM customer_profiles cp WHERE laboratory_id=$1 AND customer_id=$2',[config.labId,customer])).rows[0].id;assert.ok(list);
 const operation=randomUUID();await c.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash)VALUES($1,$2,$3,'guardarConfiguracion','pago-anticipado-SINTETICO')",[config.labId,USERS.admin,operation]);
 const status=(await c.query('SELECT status FROM customer_profiles WHERE laboratory_id=$1 AND customer_id=$2',[config.labId,customer])).rows[0].status;
 for(const[scope,patch]of[['comercial.precios',{redondeo:'ninguno',mostrar_iva_incluido:false}],['comercial.pago_anticipado',{pct:10}],['ordenes.duplicados',{valor:24,unidad:'horas'}],['finanzas.credito',{bloquear_con_vencido:false,dias_credito_default:30}],['clientes.estados',{[status]:{bloquea_aprobacion:false,descripcion:'Estado SINTÉTICO'}}]]){const current=(await c.query('SELECT v.payload FROM settings_current s JOIN settings_versions v ON(v.laboratory_id,v.scope,v.revision)=(s.laboratory_id,s.scope,s.revision)WHERE s.laboratory_id=$1 AND s.scope=$2',[config.labId,scope])).rows[0]?.payload??{},revision=(await c.query('SELECT(coalesce(max(revision),0)+1)::text AS revision FROM settings_versions WHERE laboratory_id=$1 AND scope=$2',[config.labId,scope])).rows[0].revision;await c.query('INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason)VALUES($1,$2,$3,$4,$5,$6,$7)',[config.labId,scope,revision,JSON.stringify({...current,...patch}),USERS.admin,operation,'Configuración de prueba SINTÉTICA']);await c.query('INSERT INTO settings_current(laboratory_id,scope,revision)VALUES($1,$2,$3)ON CONFLICT(laboratory_id,scope)DO UPDATE SET revision=excluded.revision',[config.labId,scope,revision]);}
 const rev=(await c.query('SELECT coalesce(max(config_revision),0)+1 AS rev FROM incorporation_config_versions WHERE laboratory_id=$1',[config.labId])).rows[0].rev;await c.query("INSERT INTO incorporation_config_versions(laboratory_id,config_revision,mode,reason)VALUES($1,$2,'por_trabajos','Modo SINTÉTICO para el pago anticipado')",[config.labId,rev]);await c.query('INSERT INTO incorporation_config(laboratory_id,config_revision)VALUES($1,$2)ON CONFLICT(laboratory_id)DO UPDATE SET config_revision=excluded.config_revision',[config.labId,rev]);
 await c.query("INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,attributes)VALUES($1,$2,'motivos_correccion_estado','ensayo-anticipo','Corrección SINTÉTICA','{}')ON CONFLICT(laboratory_id,catalog_key,code)DO NOTHING",[config.labId,randomUUID()]);await c.query("UPDATE operations SET status='confirmed',http_status=200,result='{}' WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3",[config.labId,USERS.admin,operation]);pago=(await c.query("SELECT oc.id FROM order_contexts oc JOIN order_context_grants g ON(g.laboratory_id,g.context_id)=(oc.laboratory_id,oc.id) WHERE oc.laboratory_id=$1 AND oc.user_id=$2 AND oc.kind='lab_admin' AND oc.active AND g.permission='payments.manual.record' LIMIT 1",[config.labId,USERS.admin])).rows[0]?.id;assert.ok(pago,'contexto de pago manual de Administración (semilla)');await c.query('COMMIT');
 }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
});after(async()=>{
 await restaurarConfiguracion(owner,config.labId,USERS.admin,configuracionPrevia??[]);await app?.close();await owner.end();});
const post=(path,body,options={})=>http.post(admin,path,body,{...options,extraHeaders:{...options.extraHeaders,'x-order-context':context}});
async function dto(id){const r=await http.raw(admin,{url:`/api/v1/captura/ordenes/${id}`,headers:{'x-order-context':context}});assert.equal(r.status,200,JSON.stringify(r.body));return r.body;}
async function create({count=2,price='100.00',routing=true,enviar=true}={}){
 const c=await owner.connect();const items=[];try{await c.query('BEGIN');for(let i=0;i<count;i++){const item=randomUUID();await c.query("INSERT INTO catalog_items(laboratory_id,id,category)VALUES($1,$2,'fija')",[config.labId,item]);await c.query(`INSERT INTO catalog_item_versions(laboratory_id,item_id,version,display_name,unit,details_schema_version,synthetic,enabled,concept_class,search_key,charge_unit,material_mode,restoration_kind,business_days)VALUES($1,$2,1,'Concepto circuito SINTÉTICO','pieza','sin-detalles-v1',true,true,'principal','circuito-sintetico','pieza','no_aplica','definitiva',0)`,[config.labId,item]);await c.query("INSERT INTO catalog_item_version_roles(laboratory_id,item_id,version,role,admits_normal,admits_ausente,admits_implante)VALUES($1,$2,1,'unidad',true,false,false)",[config.labId,item]);await c.query("INSERT INTO price_list_items(laboratory_id,price_list_id,catalog_item_id,price_key,price,zero_declared,zero_reason)VALUES($1,$2,$3,'unico',$4,$5,$6)",[config.labId,list,item,price,price==='0.00',price==='0.00'?'Sin cargo SINTÉTICO declarado':null]);if(routing)await c.query('INSERT INTO catalog_item_routing(laboratory_id,catalog_item_id,line_id,route_id)VALUES($1,$2,$3,$4)',[config.labId,item,route.line_id,route.id]);items.push(item);}pago=(await c.query("SELECT oc.id FROM order_contexts oc JOIN order_context_grants g ON(g.laboratory_id,g.context_id)=(oc.laboratory_id,oc.id) WHERE oc.laboratory_id=$1 AND oc.user_id=$2 AND oc.kind='lab_admin' AND oc.active AND g.permission='payments.manual.record' LIMIT 1",[config.labId,USERS.admin])).rows[0]?.id;assert.ok(pago,'contexto de pago manual de Administración (semilla)');await c.query('COMMIT');}catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
 const body={contract_version:'2',context_id:context,customer_id:customer,header:{patient_reference:'Anticipo SINTÉTICO '+randomUUID(),requesting_dentist_id:dentist,dentition:'adulta',received_at:null,requested_due_date:null,instructions:null},sent_items:[],tooth_states:[],works:items.map((item,i)=>({client_work_key:randomUUID(),catalog_item_id:item,catalog_item_version:'1',quantity:'1',description:'Trabajo SINTÉTICO '+i,instructions:null,requested_due_date:null,lines:[{line_no:1,line_key:randomUUID(),catalog_item_id:item,catalog_item_version:'1',restoration_kind:'definitiva',arch:'superior',teeth:[{tooth:11+i,role:'unidad'}],connectors:[]}]}))};
 const made=await post('/api/v1/captura/ordenes',body);assert.equal(made.status,201,JSON.stringify(made.body));const id=made.body.order_id;const scan=await post(`/api/v1/captura/ordenes/${id}/escaneos`,{context_id:context,url:'https://example.com/escaneo-anticipo-sintetico',replaces_link_id:null});assert.equal(scan.status,201,JSON.stringify(scan.body));
 let state=await dto(id);const quote=await post(`/api/v1/captura/ordenes/${id}/cotizacion`,{context_id:context,expected_revision:state.admin_revision,kind:'guardada',reason:null});assert.equal(quote.status,201,JSON.stringify(quote.body));assert.equal(quote.body.total,price==='0.00'?'0.00':count===2?'200.00':'100.00');
 if(!enviar)return{id,items,quoteRevision:quote.body.quote_revision};
 state=await dto(id);const sent=await post(`/api/v1/captura/ordenes/${id}/enviar`,{context_id:context,expected_revision:state.revision,attachment_ids:[],scan_link_ids:[scan.body.link_id]});assert.equal(sent.status,200,JSON.stringify(sent.body));return{id,items,quoteRevision:quote.body.quote_revision};
}
async function accept(f){const state=await dto(f.id),date=(await owner.query("SELECT((clock_timestamp()AT TIME ZONE $1)::date+7)::text AS date",[config.laboratoryTimezone])).rows[0].date;const r=await post(`/api/v1/captura/ordenes/${f.id}/aceptacion`,{context_id:context,expected_revision:state.admin_revision,expected_order_revision:state.revision,quote_revision:f.quoteRevision,priority:'normal',site_id:null,observations:null,commitments:state.works.map(w=>({work_id:w.work_id,committed_due_date:date,requested_due_date_response:null,reason_code:'otro',reason:'Fecha manual SINTÉTICA sin recepción'}))});assert.equal(r.status,200,JSON.stringify(r.body));return dto(f.id);}
async function incorporation(f,workIds=null){const state=await dto(f.id);return{path:`/api/v1/captura/ordenes/${f.id}/incorporacion`,body:{context_id:context,expected_revision:state.admin_revision,expected_order_revision:state.revision,quote_revision:f.quoteRevision,work_ids:workIds}};}
const hoy=async()=>(await owner.query("SELECT(clock_timestamp()AT TIME ZONE $1)::date::text AS d",[config.laboratoryTimezone])).rows[0].d;
async function estado(id){const r=await http.raw(admin,{url:`/api/v1/captura/ordenes/${id}/pago-anticipado`});assert.equal(r.status,200,JSON.stringify(r.body));return r.body;}
async function anticipo(f,{amount,quote_revision=f.quoteRevision,method='transferencia'}={}){
 return post(`/api/v1/captura/ordenes/${f.id}/anticipo`,{context_id:pago,quote_revision,amount,method,reference:method==='transferencia'?'REF-SINTETICA':null,received_on:await hoy()});}
const caja=(id,decision,reason)=>post(`/api/v1/finanzas/anticipos/${id}/${decision==='validar'?'validacion':'rechazo'}`,decision==='validar'?{}:{reason});
async function incorporar(f){await accept(f);const r=await incorporation(f);const done=await post(r.path,r.body);assert.equal(done.status,200,JSON.stringify(done.body));
 return(await owner.query("SELECT ch.id,ch.amount::text AS amount,x.balance::text AS balance FROM charges ch JOIN LATERAL(SELECT ch.amount-coalesce(sum(a.amount),0) AS balance FROM payment_applications a WHERE a.laboratory_id=ch.laboratory_id AND a.charge_id=ch.id)x ON true WHERE ch.laboratory_id=$1 AND ch.order_id=$2 AND ch.kind='orden'",[config.labId,f.id])).rows[0];}
const aplicado=async paymentId=>(await owner.query('SELECT coalesce(sum(amount),0)::numeric(14,2)::text AS n FROM payment_applications WHERE laboratory_id=$1 AND payment_id=$2',[config.labId,paymentId])).rows[0].n;
async function notaCargo(amount,dias){const op=randomUUID();await owner.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash,status,http_status,result)VALUES($1,$2,$3,'guardarConfiguracion','nota-SINTETICA','confirmed',200,'{}')",[config.labId,USERS.admin,op]);
 await owner.query("INSERT INTO charges(laboratory_id,id,folio,customer_id,kind,concept,amount,issued_on,due_date,created_by,operation_id)VALUES($1,$2,$3,$4,'nota_cargo','Nota SINTÉTICA',$5,(clock_timestamp()AT TIME ZONE $6)::date-30,(clock_timestamp()AT TIME ZONE $6)::date+$7::int,$8,$9)",
  [config.labId,randomUUID(),'NC-SINT-'+randomUUID().slice(0,8),customer,amount,config.laboratoryTimezone,dias,USERS.admin,op]);}

// Liquida un cargo con un pago manual real de Finanzas, para dejar al cliente sin saldo.
async function liquidar(cargo){const rev=(await owner.query('SELECT revision::text FROM customer_account_state WHERE laboratory_id=$1 AND customer_id=$2',[config.labId,customer])).rows[0].revision;
 const p=await post('/api/v1/finanzas/pagos',{context_id:pago,customer_id:customer,amount:cargo.balance,method:'efectivo',reference:null,received_on:await hoy(),expected_account_revision:rev,applications:[{charge_id:cargo.id,amount:cargo.balance}]});
 assert.equal(p.status,201,JSON.stringify(p.body));}

test('cliente técnico sin saldo paga completo: 10 %, cargo con descuento, el anticipo se aplica a su orden y no a otra; Caja valida',async()=>{
 const a=await create({count:2}),b=await create({count:1});
 const e=await estado(a.id);assert.equal(e.aplica,true,JSON.stringify(e));assert.equal(e.etiqueta,'10 % por pago anticipado');assert.equal(e.total_cotizacion,'200.00');assert.equal(e.descuento,'20.00');assert.equal(e.total,'180.00');assert.equal(e.puede_registrar,true);
 const ra=await anticipo(a,{amount:'180.00'});assert.equal(ra.status,201,JSON.stringify(ra.body));assert.equal(ra.body.status,'por_validar');assert.equal(ra.body.total,'180.00');
 const rb=await anticipo(b,{amount:'90.00',method:'efectivo'});assert.equal(rb.status,201,JSON.stringify(rb.body));
 const replay=await post(`/api/v1/captura/ordenes/${a.id}/anticipo`,{context_id:pago,quote_revision:a.quoteRevision,amount:'180.00',method:'transferencia',reference:'REF-SINTETICA',received_on:await hoy()},{key:ra.key});
 assert.equal(replay.status,201);assert.equal(replay.body.payment_id,ra.body.payment_id,'el replay no duplica el pago');
 const otro=await anticipo(a,{amount:'180.00'});assert.equal(otro.status,409);assert.equal(otro.body.code,'ANTICIPO_EXISTENTE');
 assert.equal((await estado(a.id)).anticipo.status,'por_validar');
 // Caja aún no valida al pasar a producción: la orden pasa con el 10 %.
 const cargo=await incorporar(a);assert.equal(cargo.amount,'180.00');assert.equal(cargo.balance,'0.00');
 assert.equal(await aplicado(rb.body.payment_id),'0.00','el anticipo de B no se aplica al cargo de A');
 const v=await caja(ra.body.prepayment_id,'validar');assert.equal(v.status,200,JSON.stringify(v.body));assert.equal(v.body.status,'validado');
 const dos=await caja(ra.body.prepayment_id,'validar');assert.equal(dos.status,409);assert.equal(dos.body.code,'ANTICIPO_YA_REVISADO');
 const cargoB=await incorporar(b);assert.equal(cargoB.amount,'90.00');assert.equal(cargoB.balance,'0.00');
 const despues=await estado(a.id);assert.equal(despues.aplica,true);assert.equal(despues.anticipo.status,'validado');
 const aviso=(await owner.query("SELECT count(*)::int n FROM notifications WHERE laboratory_id=$1 AND kind='finanzas.anticipo_por_validar' AND entity_id=$2",[config.labId,ra.body.payment_id])).rows[0].n;assert.equal(aviso,1);
});

// N2 («El anticipo se aplica a la orden que lo paga») y COB-04 (b): mientras su orden no pasa a producción, el anticipo no se
// gasta en otro cargo; si ya se gastó (dato anterior a esta regla), la orden pasa sin el 10 % porque ya no cubre la orden completa.
test('el anticipo de una orden no se aplica a mano a otro cargo mientras su orden no pasa a producción; cancelada, vuelve a ser aplicable',async()=>{
 const a=await create({count:1}),b=await create({count:1});
 const ra=await anticipo(a,{amount:'90.00'}),rb=await anticipo(b,{amount:'90.00'});assert.equal(ra.status,201,JSON.stringify(ra.body));assert.equal(rb.status,201,JSON.stringify(rb.body));
 await notaCargo('40.00',30);
 const cuenta=async()=>{const r=await http.get(admin,`/api/v1/finanzas/cuentas/${customer}`);assert.equal(r.status,200,JSON.stringify(r.body));return r.body;};
 const nota=(await cuenta()).cargos_abiertos.find(x=>x.kind==='nota_cargo'&&x.balance==='40.00');assert.ok(nota);
 const aplicar=async id=>post(`/api/v1/finanzas/pagos/${id}/aplicacion`,{expected_account_revision:(await cuenta()).revision,applications:[{charge_id:nota.id,amount:'40.00'}]});
 const folio=(await owner.query('SELECT folio FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',[config.labId,a.id])).rows[0].folio;
 assert.equal((await cuenta()).pagos_con_remanente.find(x=>x.id===ra.body.payment_id).anticipo_de,folio,'la cuenta dice de qué orden es');
 const no=await aplicar(ra.body.payment_id);assert.equal(no.status,409,JSON.stringify(no.body));assert.equal(no.body.code,'ANTICIPO_DE_ORDEN');assert.ok(no.body.message.includes(folio));
 assert.equal(await aplicado(ra.body.payment_id),'0.00');
 const cargo=await incorporar(a);assert.equal(cargo.amount,'90.00');assert.equal(cargo.balance,'0.00');
 // Dato anterior a la regla: parte del anticipo de B ya está en otro cargo.
 const op=randomUUID();await owner.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash,status,http_status,result)VALUES($1,$2,$3,'guardarConfiguracion','aplicacion-previa-SINTETICA','confirmed',200,'{}')",[config.labId,USERS.admin,op]);
 await owner.query('INSERT INTO payment_applications(laboratory_id,id,payment_id,charge_id,amount,applied_by,operation_id)VALUES($1,$2,$3,$4,40.00,$5,$6)',[config.labId,randomUUID(),rb.body.payment_id,nota.id,USERS.admin,op]);
 const cargoB=await incorporar(b);assert.equal(cargoB.amount,'100.00','el anticipo ya no cubre la orden completa: sin descuento');assert.equal(cargoB.balance,'50.00');
 await liquidar(cargoB);
 // Orden cancelada antes de producción: el anticipo es saldo a favor y se puede aplicar.
 const d=await create({count:1}),rd=await anticipo(d,{amount:'90.00'});assert.equal(rd.status,201,JSON.stringify(rd.body));
 await notaCargo('40.00',30);
 await owner.query(`INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,attributes)VALUES($1,$2,'motivos_cancelacion','cancela-anticipo','Cancelación SINTÉTICA','{"exige_orden_relacionada":false}')ON CONFLICT DO NOTHING`,[config.labId,randomUUID()]);
 const baja=await post(`/api/v1/captura/ordenes/${d.id}/cancelacion`,{context_id:context,expected_revision:(await dto(d.id)).admin_revision,reason_code:'cancela-anticipo',reason_text:'Cancelación del anticipo SINTÉTICA',related_order_id:null});assert.equal(baja.status,200,JSON.stringify(baja.body));
 const otra=(await cuenta()).cargos_abiertos.find(x=>x.kind==='nota_cargo'&&x.balance==='40.00');assert.ok(otra);
 assert.equal((await cuenta()).pagos_con_remanente.find(x=>x.id===rd.body.payment_id).anticipo_de,null);
 const si=await post(`/api/v1/finanzas/pagos/${rd.body.payment_id}/aplicacion`,{expected_account_revision:(await cuenta()).revision,applications:[{charge_id:otra.id,amount:'40.00'}]});
 assert.equal(si.status,200,JSON.stringify(si.body));
});

// ACC-03: la actividad de la orden la leen Producción y Coordinación; los importes del anticipo, solo quien ve la economía.
test('la actividad de la orden muestra el anticipo sin importes a quien no ve la economía; el CSV no lleva borradores',async()=>{
 const f=await create({count:1}),ra=await anticipo(f,{amount:'90.00'});assert.equal(ra.status,201,JSON.stringify(ra.body));await incorporar(f);
 const leer=async s=>{const r=await http.get(s,`/api/v1/tablero/ordenes/${f.id}/actividad`);assert.equal(r.status,200,JSON.stringify(r.body));return r.body.items.filter(e=>/anticip/.test(e.type));};
 const con=await leer(admin),sin=await leer(await sesion('tecnico'));assert.ok(con.length>=2);assert.equal(sin.length,con.length);
 assert.ok(con.some(e=>e.detail?.includes('$90.00')));assert.doesNotMatch(JSON.stringify(sin),/\$|90\.00|10\.00/);assert.ok(sin.some(e=>/Caja lo valida/.test(e.detail??'')));
 const borrador=await create({count:1,enviar:false});assert.equal((await owner.query('SELECT submitted_at FROM orders WHERE laboratory_id=$1 AND id=$2',[config.labId,borrador.id])).rows[0].submitted_at,null);
 const csv=await app.inject({url:'/api/v1/tablero/ordenes.csv',headers:{cookie:`innovatech_session=${admin.token}`}});assert.equal(csv.statusCode,200);assert.ok(csv.body.length>100);assert.doesNotMatch(csv.body,/1970-01-01|1969-12-31/);
});

test('anticipo parcial, cotización cambiada o fecha futura: se rechaza sin pago',async()=>{
 const f=await create({count:1}),antes=(await owner.query('SELECT count(*)::int n FROM payments WHERE laboratory_id=$1 AND customer_id=$2',[config.labId,customer])).rows[0].n;
 const parcial=await anticipo(f,{amount:'50.00'});assert.equal(parcial.status,422);assert.equal(parcial.body.code,'ANTICIPO_NO_CUBRE');assert.match(parcial.body.message,/\$90\.00/);
 const sinDescuento=await anticipo(f,{amount:'100.00'});assert.equal(sinDescuento.status,422);assert.equal(sinDescuento.body.code,'ANTICIPO_NO_CUBRE');
 const vieja=await anticipo(f,{amount:'90.00',quote_revision:String(Number(f.quoteRevision)+1)});assert.equal(vieja.status,409);assert.equal(vieja.body.code,'COTIZACION_CAMBIO');
 const manana=(await owner.query("SELECT((clock_timestamp()AT TIME ZONE $1)::date+1)::text AS d",[config.laboratoryTimezone])).rows[0].d;
 const futura=await post(`/api/v1/captura/ordenes/${f.id}/anticipo`,{context_id:pago,quote_revision:f.quoteRevision,amount:'90.00',method:'efectivo',reference:null,received_on:manana});assert.equal(futura.status,422);
 const sinContexto=await post(`/api/v1/captura/ordenes/${f.id}/anticipo`,{context_id:context,quote_revision:f.quoteRevision,amount:'90.00',method:'efectivo',reference:null,received_on:await hoy()});
 assert.equal(sinContexto.status,403,'el contexto de captura sin facultad de pago manual no registra');
 assert.equal((await owner.query('SELECT count(*)::int n FROM payments WHERE laboratory_id=$1 AND customer_id=$2',[config.labId,customer])).rows[0].n,antes);
 const cargo=await incorporar(f);assert.equal(cargo.amount,'100.00','sin anticipo no hay descuento');
 const e=await estado(f.id);assert.equal(e.aplica,false);assert.equal(e.motivo_codigo,'EN_PRODUCCION');
 const tarde=await anticipo(f,{amount:'90.00'});assert.equal(tarde.status,409);assert.equal(tarde.body.code,'EN_PRODUCCION');
 await liquidar(cargo);
});

test('Caja rechaza antes de producción: el pago se reversa y la orden pasa sin el 10 %; se puede registrar otro',async()=>{
 const f=await create({count:1}),r=await anticipo(f,{amount:'90.00'});assert.equal(r.status,201,JSON.stringify(r.body));
 const sinMotivo=await caja(r.body.prepayment_id,'rechazar','');assert.equal(sinMotivo.status,400);
 const x=await caja(r.body.prepayment_id,'rechazar','Transferencia no reflejada · SINTÉTICO');assert.equal(x.status,200,JSON.stringify(x.body));assert.equal(x.body.status,'rechazado');
 assert.ok((await owner.query('SELECT reversed_at FROM payments WHERE laboratory_id=$1 AND id=$2',[config.labId,r.body.payment_id])).rows[0].reversed_at);
 assert.equal((await owner.query("SELECT count(*)::int n FROM notifications WHERE laboratory_id=$1 AND kind='finanzas.anticipo_rechazado' AND entity_id=$2",[config.labId,r.body.payment_id])).rows[0].n,1);
 const e=await estado(f.id);assert.equal(e.aplica,true,'sin deuda y antes de producción vuelve a ofrecerse');assert.equal(e.anticipo.status,'rechazado');
 const cargo=await incorporar(f);assert.equal(cargo.amount,'100.00');assert.equal(cargo.balance,'100.00','el pago reversado no se aplica');
 assert.equal((await estado(f.id)).motivo_codigo,'ANTICIPO_RECHAZADO');
 await liquidar(cargo);
 // R-251: tras el rechazo, antes de producción y sin deuda, se registra otro anticipo y ese es el vigente.
 const g=await create({count:1}),g1=await anticipo(g,{amount:'90.00'});assert.equal(g1.status,201,JSON.stringify(g1.body));
 assert.equal((await caja(g1.body.prepayment_id,'rechazar','Efectivo incompleto · SINTÉTICO')).status,200);
 const g2=await anticipo(g,{amount:'90.00'});assert.equal(g2.status,201,JSON.stringify(g2.body));assert.notEqual(g2.body.prepayment_id,g1.body.prepayment_id);
 const cg=await incorporar(g);assert.equal(cg.amount,'90.00');assert.equal(cg.balance,'0.00');
});

test('adeudo: el que aparece entre cotizar y pagar bloquea el registro; vencido o no; Caja rechaza ya en producción y el cargo conserva el 10 %',async()=>{
 const y=await create({count:1}),z=await create({count:1});
 const ry=await anticipo(y,{amount:'90.00'});assert.equal(ry.status,201,JSON.stringify(ry.body));
 assert.equal((await estado(z.id)).aplica,true,'al cotizar Z el cliente no debe nada');
 await notaCargo('40.00',15);// saldo no vencido
 const ez=await estado(z.id);assert.equal(ez.aplica,false);assert.equal(ez.motivo_codigo,'ADEUDO');assert.match(ez.motivo,/\$40\.00/);
 const rz=await anticipo(z,{amount:'90.00'});assert.equal(rz.status,422);assert.equal(rz.body.code,'ADEUDO');
 await notaCargo('15.00',-5);// saldo vencido
 const ev=await estado(z.id);assert.equal(ev.motivo_codigo,'ADEUDO');assert.match(ev.motivo,/\$55\.00/);
 // El anticipo de Y ya estaba registrado antes del adeudo: Y pasa con el 10 % y su pago se aplica a Y, no a las notas.
 const cargo=await incorporar(y);assert.equal(cargo.amount,'90.00');assert.equal(cargo.balance,'0.00');
 const x=await caja(ry.body.prepayment_id,'rechazar','Pago devuelto · SINTÉTICO');assert.equal(x.status,200,JSON.stringify(x.body));
 const despues=(await owner.query("SELECT ch.amount::text AS amount,(ch.amount-coalesce((SELECT sum(a.amount) FROM payment_applications a WHERE a.laboratory_id=ch.laboratory_id AND a.charge_id=ch.id),0))::text AS balance FROM charges ch WHERE ch.laboratory_id=$1 AND ch.id=$2",[config.labId,cargo.id])).rows[0];
 assert.deepEqual(despues,{amount:'90.00',balance:'90.00'},'el cargo conserva el 10 % y queda por cobrar');
});

test('aislamiento y candados: sin porcentaje no aplica; otro laboratorio no liga; el anticipo no se borra ni se reabre',async()=>{
 const e404=await http.raw(admin,{url:`/api/v1/captura/ordenes/${randomUUID()}/pago-anticipado`});assert.equal(e404.status,404);
 const row=(await owner.query('SELECT * FROM order_prepayments WHERE laboratory_id=$1 AND status=$2 LIMIT 1',[config.labId,'validado'])).rows[0];assert.ok(row);
 await assert.rejects(owner.query('INSERT INTO order_prepayments(laboratory_id,id,order_id,customer_id,payment_id,pct,quote_revision,quote_total,discount_amount,total,registered_by,operation_id)VALUES($1,$2,$3,$4,$5,10,1,100,10,90,$6,$7)',
  [randomUUID(),randomUUID(),row.order_id,row.customer_id,row.payment_id,row.registered_by,row.operation_id]),e=>e.code==='23503','otro laboratory_id no liga la orden ni el pago');
 await assert.rejects(owner.query('DELETE FROM order_prepayments WHERE laboratory_id=$1 AND id=$2',[config.labId,row.id]));
 await assert.rejects(owner.query("UPDATE order_prepayments SET status='por_validar',reviewed_by=NULL,reviewed_at=NULL,review_operation_id=NULL WHERE laboratory_id=$1 AND id=$2",[config.labId,row.id]));
 await assert.rejects(owner.query("UPDATE order_prepayments SET total=1 WHERE laboratory_id=$1 AND id=$2",[config.labId,row.id]));
 const f=await create({count:1});const op=randomUUID();
 await owner.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash,status,http_status,result)VALUES($1,$2,$3,'guardarConfiguracion','sin-pct-SINTETICO','confirmed',200,'{}')",[config.labId,USERS.admin,op]);
 // Sin porcentaje: una versión vacía del ajuste (como una instalación que aún no lo captura) y después se vuelve a 10.
 const fijar=async payload=>{const rev=(await owner.query("SELECT(coalesce(max(revision),0)+1)::text AS r FROM settings_versions WHERE laboratory_id=$1 AND scope='comercial.pago_anticipado'",[config.labId])).rows[0].r;
  await owner.query("INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason)VALUES($1,'comercial.pago_anticipado',$2,$3,$4,$5,'Prueba SINTÉTICA')",[config.labId,rev,JSON.stringify(payload),USERS.admin,op]);
  await owner.query("INSERT INTO settings_current(laboratory_id,scope,revision)VALUES($1,'comercial.pago_anticipado',$2)ON CONFLICT(laboratory_id,scope)DO UPDATE SET revision=excluded.revision",[config.labId,rev]);};
 await fijar({});
 try{const e=await estado(f.id);assert.equal(e.aplica,false);assert.equal(e.pct,null);assert.equal(e.motivo_codigo,'SIN_PORCENTAJE');
  const r=await anticipo(f,{amount:'90.00'});assert.equal(r.status,422);assert.equal(r.body.code,'SIN_PORCENTAJE');}
 finally{await fijar({pct:10});}
});
