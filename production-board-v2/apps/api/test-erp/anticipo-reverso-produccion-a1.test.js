// A1 (David, 2026-11-27), a1_ant6: anticipo VALIDADO con la orden ya en producción (el cargo salió con el descuento) y luego reverso del pago.
// Reutiliza el fixture de captura-c2-pago-anticipado.test.js (copiado: sus before/after no se pueden importar).
import {capturarConfiguracion,restaurarConfiguracion,instalarCalendarioSintetico} from './captura-configuracion-fixture.js';
import test,{before,after}from'node:test';import assert from'node:assert/strict';import{randomUUID}from'node:crypto';import{owner,config,USERS,nuevaApp,cliente,sesion}from'./helpers.js';import{textoMotivoRechazoPorReverso,textoCargoConservaDescuento}from"../../../shared/pago-anticipado-textos.mjs";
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
async function create({count=2,price='100.00',routing=true}={}){
 const c=await owner.connect();const items=[];try{await c.query('BEGIN');for(let i=0;i<count;i++){const item=randomUUID();await c.query("INSERT INTO catalog_items(laboratory_id,id,category)VALUES($1,$2,'fija')",[config.labId,item]);await c.query(`INSERT INTO catalog_item_versions(laboratory_id,item_id,version,display_name,unit,details_schema_version,synthetic,enabled,concept_class,search_key,charge_unit,material_mode,restoration_kind,business_days)VALUES($1,$2,1,'Concepto circuito SINTÉTICO','pieza','sin-detalles-v1',true,true,'principal','circuito-sintetico','pieza','no_aplica','definitiva',0)`,[config.labId,item]);await c.query("INSERT INTO catalog_item_version_roles(laboratory_id,item_id,version,role,admits_normal,admits_ausente,admits_implante)VALUES($1,$2,1,'unidad',true,false,false)",[config.labId,item]);await c.query("INSERT INTO price_list_items(laboratory_id,price_list_id,catalog_item_id,price_key,price,zero_declared,zero_reason)VALUES($1,$2,$3,'unico',$4,$5,$6)",[config.labId,list,item,price,price==='0.00',price==='0.00'?'Sin cargo SINTÉTICO declarado':null]);if(routing)await c.query('INSERT INTO catalog_item_routing(laboratory_id,catalog_item_id,line_id,route_id)VALUES($1,$2,$3,$4)',[config.labId,item,route.line_id,route.id]);items.push(item);}pago=(await c.query("SELECT oc.id FROM order_contexts oc JOIN order_context_grants g ON(g.laboratory_id,g.context_id)=(oc.laboratory_id,oc.id) WHERE oc.laboratory_id=$1 AND oc.user_id=$2 AND oc.kind='lab_admin' AND oc.active AND g.permission='payments.manual.record' LIMIT 1",[config.labId,USERS.admin])).rows[0]?.id;assert.ok(pago,'contexto de pago manual de Administración (semilla)');await c.query('COMMIT');}catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
 const body={contract_version:'2',context_id:context,customer_id:customer,header:{patient_reference:'Anticipo SINTÉTICO '+randomUUID(),requesting_dentist_id:dentist,dentition:'adulta',received_at:null,requested_due_date:null,instructions:null},sent_items:[],tooth_states:[],works:items.map((item,i)=>({client_work_key:randomUUID(),catalog_item_id:item,catalog_item_version:'1',quantity:'1',description:'Trabajo SINTÉTICO '+i,instructions:null,urgent:false,requested_due_date:null,lines:[{line_no:1,line_key:randomUUID(),catalog_item_id:item,catalog_item_version:'1',restoration_kind:'definitiva',arch:'superior',teeth:[{tooth:11+i,role:'unidad'}],connectors:[]}]}))};
 const made=await post('/api/v1/captura/ordenes',body);assert.equal(made.status,201,JSON.stringify(made.body));const id=made.body.order_id;const scan=await post(`/api/v1/captura/ordenes/${id}/escaneos`,{context_id:context,url:'https://example.com/escaneo-anticipo-sintetico',replaces_link_id:null});assert.equal(scan.status,201,JSON.stringify(scan.body));
 let state=await dto(id);const quote=await post(`/api/v1/captura/ordenes/${id}/cotizacion`,{context_id:context,expected_revision:state.admin_revision,kind:'guardada',reason:null});assert.equal(quote.status,201,JSON.stringify(quote.body));assert.equal(quote.body.total,price==='0.00'?'0.00':count===2?'200.00':'100.00');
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

test('a1_ant6: anticipo validado con el cargo ya emitido con el 10 %: el reverso lo rechaza, el cargo conserva el mismo importe y el aviso lo dice',async()=>{
 const f=await create({count:1}),r=await anticipo(f,{amount:'90.00'});assert.equal(r.status,201,JSON.stringify(r.body));
 const v=await caja(r.body.prepayment_id,'validar');assert.equal(v.status,200,JSON.stringify(v.body));assert.equal(v.body.status,'validado');
 const cargo=await incorporar(f);assert.equal(cargo.amount,'90.00','el cargo sale con el descuento');assert.equal(cargo.balance,'0.00');
 const antes=(await owner.query('SELECT to_jsonb(ch)AS fila,amount::text FROM charges ch WHERE laboratory_id=$1 AND id=$2',[config.labId,cargo.id])).rows[0];
 assert.equal((await owner.query("SELECT count(*)::int n FROM order_events WHERE laboratory_id=$1 AND order_id=$2 AND type='pago_anticipado_aplicado'",[config.labId,f.id])).rows[0].n,1);
 const rev=(await owner.query('SELECT revision::text FROM customer_account_state WHERE laboratory_id=$1 AND customer_id=$2',[config.labId,customer])).rows[0].revision;
 const motivo='Transferencia devuelta por el banco · SINTÉTICO';
 const x=await post(`/api/v1/finanzas/pagos/${r.body.payment_id}/reverso`,{expected_account_revision:rev,reason:motivo},{extraHeaders:{'x-order-context':pago}});
 assert.equal(x.status,200,JSON.stringify(x.body));assert.equal(x.body.anticipo,'rechazado');
 const a=(await owner.query('SELECT status,review_reason FROM order_prepayments WHERE laboratory_id=$1 AND id=$2',[config.labId,r.body.prepayment_id])).rows[0];
 assert.equal(a.status,'rechazado');assert.equal(a.review_reason,textoMotivoRechazoPorReverso(motivo));
 const despues=(await owner.query('SELECT to_jsonb(ch)AS fila,amount::text FROM charges ch WHERE laboratory_id=$1 AND id=$2',[config.labId,cargo.id])).rows[0];
 assert.deepEqual(despues.fila,antes.fila,'el cargo con descuento no se toca');assert.equal(despues.amount,'90.00');
 assert.equal((await owner.query("SELECT count(*)::int n FROM charges WHERE laboratory_id=$1 AND customer_id=$2 AND kind='orden' AND order_id=$3",[config.labId,customer,f.id])).rows[0].n,1,'sigue un solo cargo de la orden, sin ajustes por cuenta propia');
 const ev=(await owner.query("SELECT data FROM order_events WHERE laboratory_id=$1 AND order_id=$2 AND type='anticipo_rechazado'",[config.labId,f.id])).rows;
 assert.equal(ev.length,1);assert.equal(ev[0].data.estado_previo,'validado');assert.equal(ev[0].data.cargo_con_descuento,true);
 const au=(await owner.query("SELECT data FROM audit_entries WHERE laboratory_id=$1 AND entity_id=$2 AND action='anticipo_rechazado'",[config.labId,r.body.payment_id])).rows[0];
 assert.equal(au.data.estado_previo,'validado');assert.equal(au.data.cargo_con_descuento,true);
 const aviso=(await owner.query("SELECT body FROM notifications WHERE laboratory_id=$1 AND kind='finanzas.anticipo_rechazado' AND entity_id=$2",[config.labId,r.body.payment_id])).rows[0];
 assert.equal(aviso.body,textoCargoConservaDescuento({pct:10,motivo}));
 assert.match(aviso.body,/conserva el 10 % por pago anticipado/);
 const e=await estado(f.id);assert.equal(e.anticipo.status,'rechazado');assert.equal(e.aplica,false);assert.equal(e.motivo_codigo,'ANTICIPO_RECHAZADO');});

// Deja al cliente técnico sin saldo (los cargos que dejan otras pruebas, p. ej. el que conserva el descuento tras un reverso), con pagos reales de Finanzas.
async function sinSaldo(){const abiertos=(await owner.query("SELECT ch.id,(ch.amount-coalesce((SELECT sum(a.amount) FROM payment_applications a WHERE a.laboratory_id=ch.laboratory_id AND a.charge_id=ch.id),0))::text AS balance FROM charges ch WHERE ch.laboratory_id=$1 AND ch.customer_id=$2",[config.labId,customer])).rows.filter(x=>Number(x.balance)>0);
 for(const c of abiertos){const rev=(await owner.query('SELECT revision::text FROM customer_account_state WHERE laboratory_id=$1 AND customer_id=$2',[config.labId,customer])).rows[0].revision;
  const p=await post('/api/v1/finanzas/pagos',{context_id:pago,customer_id:customer,amount:c.balance,method:'efectivo',reference:null,received_on:await hoy(),expected_account_revision:rev,applications:[{charge_id:c.id,amount:c.balance}]});assert.equal(p.status,201,JSON.stringify(p.body));}}

// Orden de 2 trabajos con anticipo; incorpora solo el primero (el cargo sale con el 10 %), hace «entre» y luego incorpora el segundo.
async function enDosTandas(entre){
 await sinSaldo();const f=await create({count:2}),r=await anticipo(f,{amount:'180.00'});assert.equal(r.status,201,JSON.stringify(r.body));
 const[w1,w2]=(await owner.query('SELECT id FROM works WHERE laboratory_id=$1 AND order_id=$2 ORDER BY id',[config.labId,f.id])).rows.map(x=>x.id);assert.ok(w1&&w2,'la orden tiene 2 trabajos');
 await entre.antes?.(f,r);
 await accept(f);
 const a=await incorporation(f,[w1]);const p=await post(a.path,a.body);assert.equal(p.status,200,JSON.stringify(p.body));
 const cargos=async()=>(await owner.query("SELECT id,amount::text AS amount,to_jsonb(ch)AS fila FROM charges ch WHERE laboratory_id=$1 AND order_id=$2 AND kind='orden'",[config.labId,f.id])).rows;
 const c1=await cargos();assert.equal(c1.length,1);assert.equal(c1[0].amount,'180.00','el cargo sale con el 10 %');
 await entre.despues(f,r);
 const b=await incorporation(f,[w2]);const s=await post(b.path,b.body);assert.equal(s.status,200,'la segunda incorporación pasa: '+JSON.stringify(s.body));
 const c2=await cargos();assert.equal(c2.length,1,'un solo cargo de la orden');assert.deepEqual(c2[0].fila,c1[0].fila,'cargo idéntico');assert.equal(c2[0].amount,'180.00');
 const enProd=(await owner.query("SELECT count(*)::int n FROM works w WHERE w.laboratory_id=$1 AND w.order_id=$2 AND EXISTS(SELECT 1 FROM production_units u WHERE u.laboratory_id=w.laboratory_id AND u.work_id=w.id)",[config.labId,f.id])).rows[0].n;
 assert.equal(enProd,2,'los dos trabajos incorporados');
 return{f,r};
}

test('a1_ant8: incorporación parcial con anticipo validado, reverso del pago y segunda incorporación: pasa con el mismo cargo',async()=>{
 const{r}=await enDosTandas({antes:async(f,r)=>{const v=await caja(r.body.prepayment_id,'validar');assert.equal(v.status,200,JSON.stringify(v.body));},
  despues:async(f,r)=>{const rev=(await owner.query('SELECT revision::text FROM customer_account_state WHERE laboratory_id=$1 AND customer_id=$2',[config.labId,customer])).rows[0].revision;
   const x=await post(`/api/v1/finanzas/pagos/${r.body.payment_id}/reverso`,{expected_account_revision:rev,reason:'Reverso entre incorporaciones · SINTÉTICO'});assert.equal(x.status,200,JSON.stringify(x.body));assert.equal(x.body.anticipo,'rechazado');}});
 assert.equal((await owner.query('SELECT status FROM order_prepayments WHERE laboratory_id=$1 AND id=$2',[config.labId,r.body.prepayment_id])).rows[0].status,'rechazado');
 // El aviso del reverso dice que el cargo conserva el descuento.
 const aviso=(await owner.query("SELECT body FROM notifications WHERE laboratory_id=$1 AND kind='finanzas.anticipo_rechazado' AND entity_id=$2",[config.labId,r.body.payment_id])).rows[0];
 assert.equal(aviso.body,textoCargoConservaDescuento({pct:10,motivo:'Reverso entre incorporaciones · SINTÉTICO'}));
});

test('a1_ant9: incorporación parcial con anticipo por validar, rechazo de Caja y segunda incorporación: pasa con el mismo cargo',async()=>{
 const{r}=await enDosTandas({antes:async()=>{},despues:async(f,r)=>{const x=await caja(r.body.prepayment_id,'rechazar','Transferencia no reflejada · SINTÉTICO');assert.equal(x.status,200,JSON.stringify(x.body));assert.equal(x.body.status,'rechazado');}});
 assert.equal((await owner.query('SELECT status FROM order_prepayments WHERE laboratory_id=$1 AND id=$2',[config.labId,r.body.prepayment_id])).rows[0].status,'rechazado');
 // David, 2026-11-27: el aviso del rechazo de Caja también dice que el cargo conserva el descuento.
 const aviso=(await owner.query("SELECT body FROM notifications WHERE laboratory_id=$1 AND kind='finanzas.anticipo_rechazado' AND entity_id=$2",[config.labId,r.body.payment_id])).rows[0];
 assert.equal(aviso.body,textoCargoConservaDescuento({pct:10,motivo:'Transferencia no reflejada · SINTÉTICO'}));
});
