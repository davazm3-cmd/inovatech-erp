import {capturarConfiguracion,restaurarConfiguracion,instalarCalendarioSintetico} from './captura-configuracion-fixture.js';
import test,{before,after}from'node:test';import assert from'node:assert/strict';import{randomUUID}from'node:crypto';import{owner,config,USERS,nuevaApp,cliente,sesion}from'./helpers.js';
let app,http,admin,context,customer,dentist,route,list;
let configuracionPrevia,modoPrevio,fin;
before(async()=>{
 modoPrevio=(await owner.query('SELECT config_revision FROM incorporation_config WHERE laboratory_id=$1',[config.labId])).rows[0]?.config_revision??null;
 configuracionPrevia=await capturarConfiguracion(owner,config.labId,['comercial.precios','comercial.descuento_dentista','clientes.estados','finanzas.credito','ordenes.presupuestos','laboratorio.calendario']);await instalarCalendarioSintetico(owner,config.labId,USERS.admin);
 app=await nuevaApp({dispatcher:false});http=cliente(app);admin=await sesion('admin');const c=await owner.connect();try{await c.query('BEGIN');
 const source=(await c.query("SELECT customer_id,dentist_id FROM customer_dentists WHERE laboratory_id=$1 AND active ORDER BY customer_id,dentist_id LIMIT 1",[config.labId])).rows[0];assert.ok(source);customer=source.customer_id;dentist=source.dentist_id;context=randomUUID();await c.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,capture_duty)VALUES($1,$2,$3,'lab_staff',$4,'reception')",[config.labId,context,USERS.admin,customer]);for(const permission of['orders.read','orders.create','orders.economy.read'])await c.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,$3)',[config.labId,context,permission]);
 route=(await c.query("SELECT r.id,r.line_id FROM production_routes r JOIN route_versions v ON(v.laboratory_id,v.route_id)=(r.laboratory_id,r.id)JOIN route_nodes n ON(n.laboratory_id,n.route_id,n.version)=(v.laboratory_id,v.route_id,v.version)JOIN stations s ON(s.laboratory_id,s.id)=(n.laboratory_id,n.station_id)WHERE r.laboratory_id=$1 AND r.active AND v.status='publicada'AND s.active ORDER BY r.id,n.ordinal LIMIT 1",[config.labId])).rows[0];assert.ok(route,'Ruta publicada SINTÉTICA requerida');
 list=(await c.query('SELECT coalesce(cp.price_list_id,(SELECT id FROM price_lists WHERE laboratory_id=$1 AND is_default AND active LIMIT 1))AS id FROM customer_profiles cp WHERE laboratory_id=$1 AND customer_id=$2',[config.labId,customer])).rows[0].id;assert.ok(list);
 const operation=randomUUID();await c.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash)VALUES($1,$2,$3,'guardarConfiguracion','incorporacion-circuito-SINTETICO')",[config.labId,USERS.admin,operation]);
 const status=(await c.query('SELECT status FROM customer_profiles WHERE laboratory_id=$1 AND customer_id=$2',[config.labId,customer])).rows[0].status;
 for(const[scope,patch]of[['ordenes.presupuestos',{vigencia_dias:3}],['comercial.precios',{redondeo:'ninguno',mostrar_iva_incluido:false}],['comercial.descuento_dentista',{activo:false,aplica_sobre_precio_especial:false,tope_pct:'100'}],['ordenes.duplicados',{valor:24,unidad:'horas'}],['finanzas.credito',{bloquear_con_vencido:false,dias_credito_default:30}],['clientes.estados',{[status]:{bloquea_aprobacion:false,descripcion:'Estado SINTÉTICO'}}]]){const current=(await c.query('SELECT v.payload FROM settings_current s JOIN settings_versions v ON(v.laboratory_id,v.scope,v.revision)=(s.laboratory_id,s.scope,s.revision)WHERE s.laboratory_id=$1 AND s.scope=$2',[config.labId,scope])).rows[0]?.payload??{},revision=(await c.query('SELECT(coalesce(max(revision),0)+1)::text AS revision FROM settings_versions WHERE laboratory_id=$1 AND scope=$2',[config.labId,scope])).rows[0].revision;await c.query('INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason)VALUES($1,$2,$3,$4,$5,$6,$7)',[config.labId,scope,revision,JSON.stringify({...current,...patch}),USERS.admin,operation,'Configuración de prueba SINTÉTICA']);await c.query('INSERT INTO settings_current(laboratory_id,scope,revision)VALUES($1,$2,$3)ON CONFLICT(laboratory_id,scope)DO UPDATE SET revision=excluded.revision',[config.labId,scope,revision]);}
 const rev=(await c.query('SELECT coalesce(max(config_revision),0)+1 AS rev FROM incorporation_config_versions WHERE laboratory_id=$1',[config.labId])).rows[0].rev;await c.query("INSERT INTO incorporation_config_versions(laboratory_id,config_revision,mode,reason)VALUES($1,$2,'por_trabajos','Modo SINTÉTICO para incorporación parcial')",[config.labId,rev]);await c.query('INSERT INTO incorporation_config(laboratory_id,config_revision)VALUES($1,$2)ON CONFLICT(laboratory_id)DO UPDATE SET config_revision=excluded.config_revision',[config.labId,rev]);
 await c.query("INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,attributes)VALUES($1,$2,'motivos_correccion_estado','ensayo-circuito','Corrección SINTÉTICA','{}')ON CONFLICT(laboratory_id,catalog_key,code)DO NOTHING",[config.labId,randomUUID()]);await c.query("UPDATE operations SET status='confirmed',http_status=200,result='{}' WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3",[config.labId,USERS.admin,operation]);await c.query('COMMIT');
 }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
});
after(async()=>{
 if(modoPrevio!==null)await owner.query('UPDATE incorporation_config SET config_revision=$2 WHERE laboratory_id=$1',[config.labId,modoPrevio]);
 await restaurarConfiguracion(owner,config.labId,USERS.admin,configuracionPrevia??[]);await app?.close();await owner.end();});
// S31-T4: cotejo por API de CA-133, CA-134, CA-137, CA-138, CA-141 y CA-142. Datos SINTÉTICOS.
// Los importes de CASO-004/005/007/021/049/057 se reproducen con conceptos de un solo precio de igual importe; la cobertura del dominio está en captura-cotizacion.test.js.
// Al final, grupo aislado: cambia el modo de incorporación (se restaura en after).
const post=(path,body,options={})=>http.post(admin,path,body,{...options,extraHeaders:{...options.extraHeaders,'x-order-context':context}});
async function dto(id){const r=await http.raw(admin,{url:`/api/v1/captura/ordenes/${id}`,headers:{'x-order-context':context}});assert.equal(r.status,200,JSON.stringify(r.body));return r.body;}
const OK=(r,s=200)=>{assert.equal(r.status,s,JSON.stringify(r.body));return r.body;};
const comRev=async id=>(await owner.query('SELECT coalesce((SELECT revision FROM capture_commercial_state WHERE laboratory_id=$1 AND order_id=$2),0)::text r',[config.labId,id])).rows[0].r;
async function crear({prices=["100.00"],urgent=[],hook=null,quote=true,send=true,routing=true,sentItems=[],plans=null}={}){
 const c=await owner.connect();const items=[];try{await c.query('BEGIN');for(let i=0;i<prices.length;i++){const item=randomUUID();await c.query("INSERT INTO catalog_items(laboratory_id,id,category)VALUES($1,$2,'fija')",[config.labId,item]);await c.query(`INSERT INTO catalog_item_versions(laboratory_id,item_id,version,display_name,unit,details_schema_version,synthetic,enabled,concept_class,search_key,charge_unit,material_mode,restoration_kind,business_days)VALUES($1,$2,1,'Concepto S29 SINTÉTICO','pieza','sin-detalles-v1',true,true,'principal','s29-sintetico','pieza','no_aplica','definitiva',0)`,[config.labId,item]);await c.query("INSERT INTO catalog_item_version_roles(laboratory_id,item_id,version,role,admits_normal,admits_ausente,admits_implante)VALUES($1,$2,1,'unidad',true,false,false)",[config.labId,item]);await c.query("INSERT INTO price_list_items(laboratory_id,price_list_id,catalog_item_id,price_key,price,zero_declared,zero_reason)VALUES($1,$2,$3,'unico',$4,false,NULL)",[config.labId,list,item,prices[i]]);if(routing)await c.query('INSERT INTO catalog_item_routing(laboratory_id,catalog_item_id,line_id,route_id)VALUES($1,$2,$3,$4)',[config.labId,item,route.line_id,route.id]);items.push(item);}await c.query('COMMIT');}catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
 const body={contract_version:'2',context_id:context,customer_id:customer,header:{patient_reference:'S29 SINTÉTICO '+randomUUID(),requesting_dentist_id:dentist,dentition:'adulta',received_at:null,requested_due_date:null,instructions:null},sent_items:sentItems,tooth_states:[],works:items.map((item,i)=>({client_work_key:randomUUID(),catalog_item_id:item,catalog_item_version:'1',quantity:'1',description:'Trabajo S29 '+i,instructions:null,urgent:Boolean(urgent[i]),...(plans?{planned_proofs:plans(i)}:{}),requested_due_date:null,lines:[{line_no:1,line_key:randomUUID(),catalog_item_id:item,catalog_item_version:'1',restoration_kind:'definitiva',arch:'superior',teeth:[{tooth:11+i,role:'unidad'}],connectors:[]}]}))};
 const made=OK(await post('/api/v1/captura/ordenes',body),201),id=made.order_id;const f={id,items,quoteRevision:null};
 if(hook)await hook(f);
 if(quote){f.quote=await cotizar(f);}
 if(send){const scan=OK(await post(`/api/v1/captura/ordenes/${id}/escaneos`,{context_id:context,url:'https://example.com/escaneo-s29-sintetico',replaces_link_id:null}),201);const s=await dto(id);OK(await post(`/api/v1/captura/ordenes/${id}/enviar`,{context_id:context,expected_revision:s.revision,attachment_ids:[],scan_link_ids:[scan.link_id]}));}
 return f;
}
async function cotizar(f,{kind='guardada',reason=null}={}){const s=await dto(f.id),r=await post(`/api/v1/captura/ordenes/${f.id}/cotizacion`,{context_id:context,expected_revision:s.admin_revision,kind,reason});if(r.status===201)f.quoteRevision=r.body.quote_revision;return r;}
async function urgencia(f,pct,w=0){const s=await dto(f.id);return post(`/api/v1/captura/ordenes/${f.id}/urgencia`,{context_id:context,expected_revision:s.works[w].admin_revision,work_id:s.works[w].work_id,pct,reason:'Urgencia fijada por el laboratorio S29 SINTÉTICA'});}
async function descuento(f,pct){const s=await dto(f.id);return post(`/api/v1/captura/ordenes/${f.id}/comercial`,{context_id:context,expected_revision:await comRev(f.id),work_line_key:s.works[0].lines[0].line_key,line_kind:'concepto',price_key:'unico',action:'descuento',pct,amount:null,reason_code:'otro',reason:'Descuento S29 SINTÉTICO'});}
async function accept(f){const state=await dto(f.id),date=(await owner.query("SELECT((clock_timestamp()AT TIME ZONE $1)::date+7)::text AS date",[config.laboratoryTimezone])).rows[0].date;return post(`/api/v1/captura/ordenes/${f.id}/aceptacion`,{context_id:context,expected_revision:state.admin_revision,expected_order_revision:state.revision,quote_revision:f.quoteRevision,priority:'normal',site_id:null,observations:null,commitments:state.works.map(w=>({work_id:w.work_id,committed_due_date:date,requested_due_date_response:null,reason_code:'otro',reason:'Fecha manual SINTÉTICA sin recepción'}))});}
async function incorporar(f,workIds=null){const state=await dto(f.id);return post(`/api/v1/captura/ordenes/${f.id}/incorporacion`,{context_id:context,expected_revision:state.admin_revision,expected_order_revision:state.revision,quote_revision:f.quoteRevision,work_ids:workIds});}
const qw=async(id,rev)=>(await owner.query('SELECT work_id,subtotal::text subtotal,dentist_discount_pct::text dpct,dentist_discount_base::text dbase,dentist_discount_amount::text damount,urgency_pct::text upct,urgency_base::text ubase,urgency_amount::text uamount,urgency_set_by,total::text total FROM order_quote_works WHERE laboratory_id=$1 AND order_id=$2 AND quote_revision=$3 ORDER BY work_id',[config.labId,id,rev])).rows;
const adm=async id=>(await owner.query("SELECT frozen_at,amount::text amount,approved_at,incorporation_status,current_quote_revision::text cq,(SELECT count(*)::int FROM charges ch WHERE ch.laboratory_id=a.laboratory_id AND ch.order_id=a.order_id AND ch.kind='orden')AS cargos FROM order_admin a WHERE laboratory_id=$1 AND order_id=$2",[config.labId,id])).rows[0];
const subirPrecio=(f,price)=>owner.query("UPDATE price_list_items SET price=$4,revision=revision+1 WHERE laboratory_id=$1 AND price_list_id=$2 AND catalog_item_id=$3 AND price_key='unico'",[config.labId,list,f.items[0],price]);
const cuantasCot=async id=>(await owner.query('SELECT count(*)::int n FROM order_quotes WHERE laboratory_id=$1 AND order_id=$2',[config.labId,id])).rows[0].n;

// Cobertura previa citada (no se duplica): CA-094/CA-134 total 1,550 y dos líneas de cobro en captura-s28-cotejo.test.js:91 y captura-paridad-clinica.test.js:25;
// CA-134 sin columnas de dinero en captura-elementos.test.js:16; CA-137 plan propuesto por el servidor en captura-plan-publico.test.js:40-47 y alta atómica de plan en captura-plan-guardado.test.js:19;
// CA-137 paso enviado se cancela con evento en captura-pruebas.test.js (CA137: cancelar una prueba enviada); CA-142 AVISO_SIN_MOTIVO y prueba_abierta_confirmada en captura-paridad-siete-circuito.test.js:85-97.
const U=id=>`/api/v1/captura/ordenes/${id}`;
async function catalogo(key,label,attributes=null){const code=key.slice(0,3)+'-'+randomUUID().slice(0,8);await owner.query('INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,attributes)VALUES($1,$2,$3,$4,$5,$6)',[config.labId,randomUUID(),key,code,label,attributes?JSON.stringify(attributes):'{}']);return code;}
let canal,pruebaA,pruebaB,motivoCancel;
async function preparar(){if(canal)return;canal=await catalogo('canales_contacto','Canal S31 SINTÉTICO');pruebaA=await catalogo('pruebas','Prueba de estructura S31 SINTÉTICA',{tipos_trabajo:['fija']});pruebaB=await catalogo('pruebas','Prueba de bizcocho S31 SINTÉTICA',{tipos_trabajo:['fija']});
 await owner.query(`INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,attributes)VALUES($1,$2,'motivos_cancelacion','cancel-sintetico','Cancelación SINTÉTICA','{"exige_orden_relacionada":false}')ON CONFLICT(laboratory_id,catalog_key,code)DO NOTHING`,[config.labId,randomUUID()]);motivoCancel='cancel-sintetico';}
async function agregarPrueba(f,code,w=0){const s=await dto(f.id);return post(`${U(f.id)}/pruebas`,{context_id:context,kind:'catalogo',proof_code:code,work_id:s.works[w].work_id});}
async function evento(f,proof,kind,rev,extra={},session=null){const body={context_id:context,expected_revision:rev,kind,channel_code:canal,...extra};return post(`${U(f.id)}/pruebas/${proof}/eventos`,body);}
async function aceptada(opts={}){await preparar();const f=await crear(opts);OK(await accept(f));return f;}
const eventosOrden=async(id,type)=>(await owner.query('SELECT detail,data FROM order_events WHERE laboratory_id=$1 AND order_id=$2 AND type=$3 ORDER BY id',[config.labId,id,type])).rows;

// ------------------------------------------------------------------ CA-133 (R-133 · DEC-CAP-82 · DEC-CAP-94)
test('CA-133 por API: el borrador sin elementos se guarda y no se envía; el pedido sin elementos da ELEMENTO_REQUERIDO y no cambia',async()=>{
 const f=await crear({send:false,quote:false});const s=await dto(f.id);assert.equal(s.review_status??s.cycle?.review_status??'borrador','borrador');assert.deepEqual(s.sent_items,[]);
 const r=await post(`${U(f.id)}/enviar`,{context_id:context,expected_revision:s.revision,attachment_ids:[],scan_link_ids:[]});
 assert.equal(r.status,422,JSON.stringify(r.body));assert.equal(r.body.code,'ELEMENTO_REQUERIDO');
 assert.equal((await owner.query("SELECT count(*)::int n FROM business_events WHERE laboratory_id=$1 AND order_id=$2 AND type='orden_enviada'",[config.labId,f.id])).rows[0].n,0);
});
test('CA-133 DEC-CAP-94: con solo un enlace de escaneo el pedido se envía',async()=>{
 const f=await crear({send:false,quote:false});const s=await dto(f.id);
 const scan=OK(await post(`${U(f.id)}/escaneos`,{context_id:context,url:'https://example.com/escaneo-s31-sintetico',replaces_link_id:null}),201);
 OK(await post(`${U(f.id)}/enviar`,{context_id:context,expected_revision:(await dto(f.id)).revision,attachment_ids:[],scan_link_ids:[scan.link_id]}));
 assert.deepEqual((await dto(f.id)).sent_items,[]);
});
test('CA-133 DEC-CAP-94: con solo un archivo de escaneo el pedido se envía',async()=>{
 const f=await crear({send:false,quote:false});
 const up=await http.raw(admin,{method:'POST',url:`/api/v1/archivos?${new URLSearchParams({entidad:'orden',id:f.id,nombre:'Escaneo S31 SINTÉTICO.stl',visibilidad:'interna',categoria:'escaneo'})}`,payload:Buffer.from('solid s31\nendsolid s31\n'),headers:{'content-type':'application/octet-stream','idempotency-key':randomUUID(),'x-order-context':context}});
 assert.equal(up.status,201,JSON.stringify(up.body));
 OK(await post(`${U(f.id)}/enviar`,{context_id:context,expected_revision:(await dto(f.id)).revision,attachment_ids:[up.body.attachment_id],scan_link_ids:[]}));
});
test('CA-133 DEC-CAP-82: el presupuesto sin elementos se publica y su conversión pide completar los elementos',async()=>{
 const f=await crear({send:false,quote:true});const s=await dto(f.id);
 const pub=OK(await post(`${U(f.id)}/presupuesto/publicar`,{context_id:context,expected_revision:s.revision,quote_revision:f.quoteRevision}));
 const conv=body=>post(`${U(f.id)}/presupuesto/convertir`,{context_id:context,expected_revision:pub.revision,quote_revision:f.quoteRevision,confirmed:true,confirmation_channel:'telefono',confirmed_by:'Contacto S31 SINTÉTICO',edit:null,quote_reference:null,attachment_ids:[],scan_link_ids:[],...body});
 const r=await conv({});assert.equal(r.status,422,JSON.stringify(r.body));assert.equal(r.body.code,'DATOS_INVALIDOS');assert.equal(r.body.subcode,'ELEMENTO_REQUERIDO');assert.equal(r.body.field_errors[0].codigo,'ELEMENTO_REQUERIDO');
 const scan=OK(await post(`${U(f.id)}/escaneos`,{context_id:context,url:'https://example.com/escaneo-s31-conv',replaces_link_id:null}),201);
 const ok=await conv({scan_link_ids:[scan.link_id]});assert.equal(ok.status,200,JSON.stringify(ok.body));
});
test('CA-133 pedido: con un elemento del catálogo y un enlace el pedido se envía y conserva el elemento',async()=>{
 const code=await catalogo('elementos_enviados','Modelo S31 SINTÉTICO',{tipos_trabajo:['fija'],avisar_si_falta_en:[]});
 const f=await crear({send:false,quote:false,sentItems:[{kind:'catalogo',item_code:code}]});OK(await post(`${U(f.id)}/escaneos`,{context_id:context,url:'https://example.com/e',replaces_link_id:null}),201);
 const s=await dto(f.id);assert.equal(s.sent_items.length,1);
 OK(await post(`${U(f.id)}/enviar`,{context_id:context,expected_revision:s.revision,attachment_ids:[],scan_link_ids:[(await owner.query('SELECT id FROM order_scan_links WHERE laboratory_id=$1 AND order_id=$2',[config.labId,f.id])).rows[0].id]}));
});

// ------------------------------------------------------------------ CA-134 (CASO-001 · CASO-002 · S-25)
test('CA-134: los elementos enviados no suman demanda de material, no crean registros en Inventarios y no cambian el total',async()=>{
 await preparar();const code=await catalogo('elementos_enviados','Modelo S31 SINTÉTICO',{tipos_trabajo:['fija'],avisar_si_falta_en:[]});
 const sin=await crear({prices:['1550.00']}),con=await crear({prices:['1550.00'],sentItems:[{kind:'catalogo',item_code:code},{kind:'otro',other_text:'Otro S31 SINTÉTICO'}]});
 for(const f of[sin,con])OK(await accept(f));
 const total=async f=>(await owner.query('SELECT amount::text a FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',[config.labId,f.id])).rows[0].a;
 assert.equal(await total(sin),await total(con));assert.equal(Number(await total(con)),1550);
 const ev=async f=>(await owner.query("SELECT content FROM business_events WHERE laboratory_id=$1 AND order_id=$2 AND type='orden_enviada'",[config.labId,f.id])).rows;
 const [a]=await ev(sin),[b]=await ev(con);assert.ok(a&&b,'orden_enviada emitido');const sinIds=d=>d.map(({work_id,client_work_key,catalog_item_id,...r})=>r);assert.deepEqual(sinIds(b.content.demand),sinIds(a.content.demand),'la demanda congelada es la misma con y sin elementos');
 assert.ok(!JSON.stringify(b.content).includes(code),'el elemento no viaja en el evento');
 const inv=async f=>(await owner.query(`SELECT (SELECT count(*) FROM stock_reservations WHERE laboratory_id=$1 AND order_id=$2)::int r,(SELECT count(*) FROM inventory_work_demand_current d JOIN works w ON(w.laboratory_id,w.id)=(d.laboratory_id,d.work_id)WHERE d.laboratory_id=$1 AND w.order_id=$2)::int d`,[config.labId,f.id])).rows[0];
 assert.deepEqual(await inv(con),await inv(sin));
 const lines=(await owner.query('SELECT count(*)::int n FROM order_price_lines WHERE laboratory_id=$1 AND order_id=$2',[config.labId,con.id])).rows[0].n;
 assert.equal(lines,(await owner.query('SELECT count(*)::int n FROM order_price_lines WHERE laboratory_id=$1 AND order_id=$2',[config.labId,sin.id])).rows[0].n,'los elementos no abren líneas de cobro');
});

// ------------------------------------------------------------------ CA-137 (DEC-CAP-98)
test('CA-137: el plan es por trabajo; una orden con dos trabajos no tiene plan propio y la prueba exige un trabajo',async()=>{
 await preparar();const f=await crear({prices:['100.00','200.00'],plans:i=>i===0?[{kind:'catalogo',proof_code:pruebaA}]:[]});
 const s=await dto(f.id);assert.equal(s.works[0].planned_proofs.length,1);assert.equal(s.works[1].planned_proofs.length,0);
 const rows=(await owner.query('SELECT work_id FROM order_proofs WHERE laboratory_id=$1 AND order_id=$2',[config.labId,f.id])).rows;assert.deepEqual(rows.map(x=>x.work_id),[s.works[0].work_id]);
 const sinTrabajo=await post(`${U(f.id)}/pruebas`,{context_id:context,kind:'catalogo',proof_code:pruebaB});assert.ok(sinTrabajo.status>=400&&sinTrabajo.status<500,JSON.stringify(sinTrabajo.body));
 assert.equal((await owner.query('SELECT count(*)::int n FROM order_proofs WHERE laboratory_id=$1 AND order_id=$2',[config.labId,f.id])).rows[0].n,1);
});
test('CA-137: un alta con plan y un elemento inválido falla completa',async()=>{
 await preparar();const antes=async()=>(await owner.query('SELECT (SELECT count(*) FROM orders WHERE laboratory_id=$1)::int o,(SELECT count(*) FROM order_proofs WHERE laboratory_id=$1)::int p,(SELECT count(*) FROM order_sent_items WHERE laboratory_id=$1)::int s',[config.labId])).rows[0];
 const base=await antes();
 let r;try{await crear({plans:()=>[{kind:'catalogo',proof_code:pruebaA}],sentItems:[{kind:'catalogo',item_code:'no-existe-s31'}]});}catch(e){r=e;}
 assert.ok(r,'el alta debe rechazarse');assert.deepEqual(await antes(),base);
});

// ------------------------------------------------------------------ CA-138 (CASO-029 · DEC-CAP-107)
test('CA-138 CASO-029: prueba de estructura y de bizcocho se envían a la vez sin espera obligatoria',async()=>{
 const f=await aceptada();const a=OK(await agregarPrueba(f,pruebaA),201),b=OK(await agregarPrueba(f,pruebaB),201);
 const [x,y]=await Promise.all([evento(f,a.proof_id,'enviada','0'),evento(f,b.proof_id,'enviada','0')]);
 assert.equal(x.status,200,JSON.stringify(x.body));assert.equal(y.status,200,JSON.stringify(y.body));
 const st=(await owner.query("SELECT proof_id,kind FROM order_proof_events WHERE laboratory_id=$1 AND proof_id=ANY($2::uuid[]) ORDER BY proof_id",[config.labId,[a.proof_id,b.proof_id]])).rows;
 assert.deepEqual(st.map(r=>r.kind),['enviada','enviada']);
});

// ------------------------------------------------------------------ CA-141 (avisos)
test('CA-141: enviar una prueba avisa al dentista con nombre e intento; la respuesta avisa a ordenes.gestionar con la nota',async()=>{
 const f=await aceptada();const s=await dto(f.id);
 const user=randomUUID(),ctx=randomUUID();await owner.query("INSERT INTO users(laboratory_id,id,display_name)VALUES($1,$2,'Dentista S31 SINTÉTICO')",[config.labId,user]);
 await owner.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,dentist_id)VALUES($1,$2,$3,'clinic_dentist',$4,$5)",[config.labId,ctx,user,customer,dentist]);
 for(const p of['orders.read','proofs.approve','proofs.request_adjustments'])await owner.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,$3)',[config.labId,ctx,p]);
 const rev=(await owner.query('SELECT revision::text FROM customer_portal_settings WHERE laboratory_id=$1 AND customer_id=$2',[config.labId,customer])).rows[0].revision;
 OK(await http.post(admin,`/api/v1/captura/clientes/${customer}/politicas`,{who_creates_orders:'ambos',clinic_approves_orders:false,visibility:['ordenes'],budget_visibility:'todos',budget_user_id:null,branch_required:false,expected_revision:rev,reason:'Política S31 SINTÉTICA'}));
 const portal=await sesion(user);const p=OK(await agregarPrueba(f,pruebaA),201);
 OK(await evento(f,p.proof_id,'enviada','0'));
 const avisos=async kind=>(await owner.query('SELECT body,audience_user_id,audience_permission FROM notifications WHERE laboratory_id=$1 AND kind=$2 AND entity_id=$3',[config.labId,kind,f.id])).rows;
 const enviados=await avisos('captura.prueba_enviada');assert.ok(enviados.some(n=>n.audience_user_id===user),'aviso dirigido al usuario del dentista');
 assert.ok(enviados.find(n=>n.audience_user_id===user).body.includes('Prueba de estructura S31 SINTÉTICA')&&enviados.find(n=>n.audience_user_id===user).body.includes('intento 1'));
 const r=await http.post(portal,`${U(f.id)}/pruebas/${p.proof_id}/eventos`,{context_id:ctx,expected_revision:'1',kind:'requiere_ajuste',note:'Ajuste S31 SINTÉTICO'});assert.equal(r.status,200,JSON.stringify(r.body));
 const resp=await avisos('captura.prueba_respuesta');assert.equal(resp.length,1);assert.equal(resp[0].audience_permission,'ordenes.gestionar');assert.equal(resp[0].body,'Ajuste S31 SINTÉTICO');
});

// ------------------------------------------------------------------ CA-142
test('CA-142: en una orden cerrada el evento de prueba da ORDEN_CERRADA (409) y la cancelación cierra las pruebas abiertas con evento',async()=>{
 const f=await aceptada();const p=OK(await agregarPrueba(f,pruebaA),201);OK(await evento(f,p.proof_id,'enviada','0'));
 const s=await dto(f.id);
 OK(await post(`${U(f.id)}/cancelacion`,{context_id:context,expected_revision:s.admin_revision,reason_code:motivoCancel,reason_text:'Motivo S31 SINTÉTICO'}));
 const kinds=(await owner.query('SELECT kind FROM order_proof_events WHERE laboratory_id=$1 AND proof_id=$2 ORDER BY seq',[config.labId,p.proof_id])).rows.map(x=>x.kind);assert.deepEqual(kinds,['enviada','cerrada_por_cancelacion']);
 assert.equal((await eventosOrden(f.id,'prueba_cerrada_por_cancelacion')).length,1);
 const r=await evento(f,p.proof_id,'aprobada','2',{on_behalf_dentist_id:dentist});assert.equal(r.status,409,JSON.stringify(r.body));assert.equal(r.body.code,'ORDEN_CERRADA');
});
test('CA-142: los eventos de prueba no cambian el estado de la orden ni su compromiso',async()=>{
 const f=await aceptada();const p=OK(await agregarPrueba(f,pruebaA),201);
 const foto=async()=>{const s=await dto(f.id);return{rev:s.revision,adm:s.admin_revision,due:s.works.map(w=>w.committed_due_date),c:(await owner.query('SELECT incorporation_status,approved_at,current_quote_revision::text q FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',[config.labId,f.id])).rows[0]};};
 const antes=await foto();OK(await evento(f,p.proof_id,'enviada','0'));assert.deepEqual(await foto(),antes);
});
