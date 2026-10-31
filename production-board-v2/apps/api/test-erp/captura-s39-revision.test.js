import {habilitarUrgenciaClientesSintetica} from './captura-configuracion-fixture.js';
import test,{before,after}from'node:test';import assert from'node:assert/strict';import{randomUUID}from'node:crypto';
import{owner,config,USERS,nuevaApp,cliente,sesion}from'./helpers.js';
import{capturarConfiguracion,restaurarConfiguracion,instalarCalendarioSintetico}from'./captura-configuracion-fixture.js';
import{prepararContextoSondas,definicionSonda,conceptoSonda,lineaSonda,trabajoSonda,cuerpoSonda,crearSonda,cotizarSonda,parcialAcrilicaSonda}from'./captura-paridad-clinica-builder.mjs';
// S39-T1 (CA-169, CA-171, CA-176, CA-177). Fixtures SINTÉTICO.
// Configuración que toca (el grupo debe correr aislado): settings_current de comercial.precios, comercial.descuento_dentista,
// clientes.estados, finanzas.credito y ordenes.duplicados (se restauran en after); incorporation_config (modo 'por_trabajos',
// y en CA-176 se quita un momento; se restaura); política del portal de una clínica (who_creates_orders:'ambos'); catálogo y
// precios de la lista predeterminada (conceptos nuevos, sin tocar los existentes).
let elemento,app,http,admin,env,previa,incorporacionPrevia,clinica,politicaPrevia;
const ALCANCES=['comercial.precios','comercial.descuento_dentista','clientes.estados','finanzas.credito','ordenes.duplicados','laboratorio.calendario'];
const base='/api/v1/captura/ordenes';
const lab=config.labId;
async function configurarAceptacion(){
 const c=await owner.connect();try{await c.query('BEGIN');
 const status=(await c.query('SELECT status FROM customer_profiles WHERE laboratory_id=$1 AND customer_id=$2',[lab,env.customer_id])).rows[0].status,op=randomUUID();
 await c.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash)VALUES($1,$2,$3,'guardarConfiguracion','s39-SINTETICO')",[lab,USERS.admin,op]);
 for(const[scope,patch]of[['ordenes.duplicados',{valor:24,unidad:'horas'}],['finanzas.credito',{bloquear_con_vencido:false,dias_credito_default:30}],['clientes.estados',{[status]:{bloquea_aprobacion:false,descripcion:'Estado SINTÉTICO'}}]]){
  const cur=(await c.query('SELECT v.payload FROM settings_current s JOIN settings_versions v ON(v.laboratory_id,v.scope,v.revision)=(s.laboratory_id,s.scope,s.revision)WHERE s.laboratory_id=$1 AND s.scope=$2',[lab,scope])).rows[0]?.payload??{};
  const rev=(await c.query('SELECT(coalesce(max(revision),0)+1)::text AS revision FROM settings_versions WHERE laboratory_id=$1 AND scope=$2',[lab,scope])).rows[0].revision;
  await c.query('INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason)VALUES($1,$2,$3,$4,$5,$6,$7)',[lab,scope,rev,JSON.stringify({...cur,...patch}),USERS.admin,op,'Ensayo SINTÉTICO S39']);
  await c.query('INSERT INTO settings_current(laboratory_id,scope,revision)VALUES($1,$2,$3)ON CONFLICT(laboratory_id,scope)DO UPDATE SET revision=excluded.revision',[lab,scope,rev]);
 }
 await c.query("UPDATE operations SET status='confirmed',http_status=200,result='{}'WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3",[lab,USERS.admin,op]);await c.query('COMMIT');
 }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
}
const modoActual=async()=>(await owner.query('SELECT config_revision FROM incorporation_config WHERE laboratory_id=$1',[lab])).rows[0]?.config_revision??null;
async function fijarModo(mode){
 const rev=(await owner.query('SELECT coalesce(max(config_revision),0)+1 AS rev FROM incorporation_config_versions WHERE laboratory_id=$1',[lab])).rows[0].rev;
 await owner.query("INSERT INTO incorporation_config_versions(laboratory_id,config_revision,mode,reason)VALUES($1,$2,$3,'Modo SINTÉTICO S39')",[lab,rev,mode]);
 await owner.query('INSERT INTO incorporation_config(laboratory_id,config_revision)VALUES($1,$2)ON CONFLICT(laboratory_id)DO UPDATE SET config_revision=excluded.config_revision',[lab,rev]);
}
const ruta=async()=>(await owner.query("SELECT r.id,r.line_id FROM production_routes r JOIN route_versions v ON(v.laboratory_id,v.route_id)=(r.laboratory_id,r.id)JOIN route_nodes n ON(n.laboratory_id,n.route_id,n.version)=(v.laboratory_id,v.route_id,v.version)JOIN stations s ON(s.laboratory_id,s.id)=(n.laboratory_id,n.station_id)WHERE r.laboratory_id=$1 AND r.active AND v.status='publicada'AND s.active ORDER BY r.id,n.ordinal LIMIT 1",[lab])).rows[0];
let route;
const conRuta=async item=>{await owner.query('INSERT INTO catalog_item_routing(laboratory_id,catalog_item_id,line_id,route_id)VALUES($1,$2,$3,$4)',[lab,item.id,route.line_id,route.id]);return item;};
before(async()=>{await habilitarUrgenciaClientesSintetica(owner,config.labId,USERS.admin);
 previa=await capturarConfiguracion(owner,lab,ALCANCES);await instalarCalendarioSintetico(owner,lab,USERS.admin);incorporacionPrevia=await modoActual();
 app=await nuevaApp({dispatcher:false});http=cliente(app);admin=await sesion('admin');env=await prepararContextoSondas(http,admin);
 await configurarAceptacion();await fijarModo('por_trabajos');route=await ruta();assert.ok(route,'Ruta publicada SINTÉTICA requerida');
});
after(async()=>{
 try{
  if(incorporacionPrevia===null)await owner.query('DELETE FROM incorporation_config WHERE laboratory_id=$1',[lab]);
  else await owner.query('INSERT INTO incorporation_config(laboratory_id,config_revision)VALUES($1,$2)ON CONFLICT(laboratory_id)DO UPDATE SET config_revision=excluded.config_revision',[lab,incorporacionPrevia]);
  if(clinica&&politicaPrevia)await owner.query('UPDATE customer_portal_settings SET who_creates_orders=$3,clinic_approves_orders=$4,visibility=$5,capture_confirmed_at=$6,budget_visibility=$7,budget_user_id=$8,revision=revision+1 WHERE laboratory_id=$1 AND customer_id=$2',[lab,clinica.customer_id,politicaPrevia.who_creates_orders,politicaPrevia.clinic_approves_orders,politicaPrevia.visibility,politicaPrevia.capture_confirmed_at,politicaPrevia.budget_visibility,politicaPrevia.budget_user_id]);
  await restaurarConfiguracion(owner,lab,USERS.admin,previa??[]);
 }finally{await app?.close();await owner.end();}
});
// ---- ayudas del contexto de laboratorio (env) ----
const conteos=async id=>(await owner.query(`SELECT (SELECT count(*)::int FROM order_reviews WHERE laboratory_id=$1 AND order_id=$2)AS reviews,(SELECT count(*)::int FROM production_units WHERE laboratory_id=$1 AND order_id=$2)AS units,(SELECT count(*)::int FROM charges WHERE laboratory_id=$1 AND order_id=$2)AS charges,(SELECT count(*)::int FROM business_events WHERE laboratory_id=$1 AND order_id=$2 AND type='orden_enviada')AS events,(SELECT frozen_at IS NOT NULL FROM order_admin WHERE laboratory_id=$1 AND order_id=$2)AS frozen`,[lab,id])).rows[0];
const NADA={reviews:0,units:0,charges:0,events:0,frozen:false};
async function enviar(id){
 const scan=await env.post(`${base}/${id}/escaneos`,{context_id:env.context,url:'https://example.com/s39-sintetica',replaces_link_id:null});assert.equal(scan.status,201,JSON.stringify(scan.body));
 const state=await env.dto(id),sent=await env.post(`${base}/${id}/enviar`,{context_id:env.context,expected_revision:state.revision,attachment_ids:[],scan_link_ids:[scan.body.link_id]});assert.equal(sent.status,200,JSON.stringify(sent.body));
}
const dia=async(mas=7)=>(await owner.query("SELECT((clock_timestamp()AT TIME ZONE $1)::date+$2::int)::text d",[config.laboratoryTimezone,mas])).rows[0].d;
async function aceptar(id,quoteRevision,{produce=false,solo=null}={}){
 const d=await env.dto(id),day=await dia(),works=solo?d.works.filter(w=>solo.includes(w.work_id)):d.works;
 return env.post(`${base}/${id}/aceptacion`,{context_id:env.context,expected_revision:d.admin_revision,expected_order_revision:d.revision,quote_revision:quoteRevision,priority:'normal',site_id:null,observations:null,
  commitments:works.map(w=>({work_id:w.work_id,committed_due_date:day,requested_due_date_response:null,reason_code:'otro',reason:'Compromiso SINTÉTICO sin recepción'})),...(produce?{pasar_a_produccion:true,work_ids:works.map(w=>w.work_id)}:{})});
}
const codigos=r=>(r.body.acceptance_errors??[]).map(e=>e.code);
const fija=(prices={unico:'100.00'},patch={})=>conceptoSonda(env,definicionSonda({display_name:'Concepto S39 SINTÉTICO',...patch}),prices?{prices}:{});
const fijaLinea=(item,tooth,extra={})=>lineaSonda(item,{arch:'superior',teeth:[{tooth,role:'unidad'}],...extra});

// ================= CA-177: una UP por trabajo, con los cuatro tipos =================
test('CA-177 prótesis total, concepto por cantidad, implante y otro concepto por cantidad: una unidad de producción por trabajo',async()=>{
 const guarda=await conRuta(await conceptoSonda(env,definicionSonda({category:'removible',display_name:'Prótesis total S39 SINTÉTICA',charge_unit:'arcada',size_axis:'sin_tamano',removable_clinical_mode:'total',material_mode:'incluye_material',restoration_kind:'no_aplica',roles:[]}),{prices:{unico:'300.00'}}));
 const orto=await conRuta(await conceptoSonda(env,definicionSonda({category:'fija',display_name:'Concepto por cantidad S39 SINTÉTICO',charge_unit:'cantidad',restoration_kind:'no_aplica'}),{prices:{unico:'400.00'}}));
 const implante=await conRuta(await conceptoSonda(env,definicionSonda({category:'implante',display_name:'Corona sobre implante S39 SINTÉTICA',implant_data_policy:'aviso',roles:[{role:'unidad',admits_normal:false,admits_ausente:false,admits_implante:true}]}),{prices:{unico:'500.00'}}));
 const servicio=await conRuta(await conceptoSonda(env,definicionSonda({category:'fija',display_name:'Otro concepto por cantidad S39 SINTÉTICO',charge_unit:'cantidad',restoration_kind:'no_aplica'}),{prices:{unico:'50.00'}}));
 const works=[trabajoSonda(guarda,lineaSonda(guarda,{arch:'superior'})),trabajoSonda(orto,lineaSonda(orto,{quantity:'1',teeth:[{tooth:11,role:'unidad'}]})),
  trabajoSonda(implante,lineaSonda(implante,{arch:'inferior',retention:'atornillada_directa',teeth:[{tooth:35,role:'unidad'}]})),trabajoSonda(servicio,lineaSonda(servicio,{quantity:'1',teeth:[{tooth:21,role:'unidad'}]}))];
 const made=await crearSonda(env,cuerpoSonda(env,works,{states:[{tooth:35,state:'implante'}]})),id=made.order_id;
 const quote=await cotizarSonda(env,id);assert.equal(quote.total,'1250.00',JSON.stringify(quote));await enviar(id);
 const r=await aceptar(id,quote.quote_revision,{produce:true});assert.equal(r.status,200,JSON.stringify(r.body));
 const units=(await owner.query('SELECT work_id FROM production_units WHERE laboratory_id=$1 AND order_id=$2',[lab,id])).rows;
 assert.equal(units.length,4);assert.equal(new Set(units.map(u=>u.work_id)).size,4);
 const ids=(await env.dto(id)).works.map(w=>w.work_id).sort();assert.deepEqual(units.map(u=>u.work_id).sort(),ids);
 const after=await conteos(id);assert.equal(after.charges,1);assert.equal(after.frozen,true);
});

// ================= CA-176: rechazos de «pasar a producción» =================
test('CA-176 sin modo de incorporación: CONFIGURACION_PENDIENTE; no congela, no cobra, no crea unidades',async()=>{
 const item=await conRuta(await fija()),made=await crearSonda(env,cuerpoSonda(env,[trabajoSonda(item,fijaLinea(item,11))])),id=made.order_id;
 const quote=await cotizarSonda(env,id);await enviar(id);
 const ok=await aceptar(id,quote.quote_revision);assert.equal(ok.status,200,JSON.stringify(ok.body));
 const actual=await modoActual();assert.ok(actual!==null);
 await owner.query('DELETE FROM incorporation_config WHERE laboratory_id=$1',[lab]);
 try{
  const d=await env.dto(id),r=await env.post(`${base}/${id}/incorporacion`,{context_id:env.context,expected_revision:d.admin_revision,expected_order_revision:d.revision,quote_revision:quote.quote_revision});
  assert.equal(r.status,409,JSON.stringify(r.body));assert.equal(r.body.code,'CONFIGURACION_PENDIENTE');
  const c=await conteos(id);assert.equal(c.units,0);assert.equal(c.charges,0);assert.equal(c.frozen,false);
 }finally{await owner.query('INSERT INTO incorporation_config(laboratory_id,config_revision)VALUES($1,$2)ON CONFLICT(laboratory_id)DO UPDATE SET config_revision=excluded.config_revision',[lab,actual]);}
});
test('CA-176 aceptar y producir sin modo de incorporación: no queda nada (atómico)',async()=>{
 const item=await conRuta(await fija()),made=await crearSonda(env,cuerpoSonda(env,[trabajoSonda(item,fijaLinea(item,11))])),id=made.order_id;
 const quote=await cotizarSonda(env,id);await enviar(id);const actual=await modoActual();
 await owner.query('DELETE FROM incorporation_config WHERE laboratory_id=$1',[lab]);
 try{
  const r=await aceptar(id,quote.quote_revision,{produce:true});assert.equal(r.status,409,JSON.stringify(r.body));assert.equal(r.body.code,'CONFIGURACION_PENDIENTE');
  assert.deepEqual(await conteos(id),NADA);
 }finally{await owner.query('INSERT INTO incorporation_config(laboratory_id,config_revision)VALUES($1,$2)ON CONFLICT(laboratory_id)DO UPDATE SET config_revision=excluded.config_revision',[lab,actual]);}
});

// ================= CA-171: lista completa de faltantes =================
async function pedidoCombinado(){
 const urgente=await conRuta(await fija({unico:'100.00'},{display_name:'Concepto urgente S39 SINTÉTICO'}));
 const sinPrecio=await conRuta(await fija(null,{display_name:'Concepto sin precio S39 SINTÉTICO'}));
 const removible=await conRuta(await parcialAcrilicaSonda(env));
 const w1={...trabajoSonda(urgente,fijaLinea(urgente,11)),urgent:true};
 const w2=trabajoSonda(sinPrecio,fijaLinea(sinPrecio,12));
 const teeth=[14,15,16,17],w3=trabajoSonda(removible,lineaSonda(removible,{arch:'superior',teeth:teeth.map(tooth=>({tooth,role:'diente_repuesto'}))}));
 const made=await crearSonda(env,cuerpoSonda(env,[w1,w2,w3],{states:teeth.map(tooth=>({tooth,state:'ausente'}))})),id=made.order_id;
 const quote=await cotizarSonda(env,id);await enviar(id);
 return{id,quote,urgente,sinPrecio,removible};
}
test('CA-171 pedido con siete faltantes: 409 con lista completa y subcódigos; nada cambia; al resolver cada uno se acepta',async()=>{
 const f=await pedidoCombinado(),state=await env.dto(f.id),first=state.works[0].work_id;
 // solicitud de cambio abierta (el gatillo solo la admite sobre aprobadas: se inserta con los gatillos omitidos)
 const operation=randomUUID();await owner.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash,status,http_status,result)VALUES($1,$2,$3,'solicitarCambioCaptura','s39-SINTETICO','confirmed',201,'{}')",[lab,USERS.admin,operation]);
 const requestId=randomUUID(),cx=await owner.connect();try{await cx.query("SET session_replication_role='replica'");
  await cx.query("INSERT INTO order_change_requests(laboratory_id,id,order_id,request_kind,base_order_revision,reason,requested_by,context_id,operation_id)VALUES($1,$2,$3,'cambio',$4,'Solicitud SINTÉTICA S39',$5,$6,$7)",[lab,requestId,f.id,state.revision,USERS.admin,env.context,operation]);
 }finally{await cx.query("SET session_replication_role='origin'");cx.release();}
 await owner.query('UPDATE dentists SET active=false WHERE laboratory_id=$1 AND id=$2',[lab,env.dentist_id]);
 let dentistaInactivo=true;
 try{
  // el compromiso solo cubre el primer trabajo
  const intento=()=>aceptar(f.id,f.quote.quote_revision,{solo:[first]});
  const r=await intento();assert.equal(r.status,409,JSON.stringify(r.body));assert.equal(r.body.code,'ACEPTACION_INCOMPLETA');
  const esperados=['URGENCIA_SIN_PORCENTAJE','ACEPTACION_INCOMPLETA','PRECIOS_PENDIENTES','COMPROMISOS_INCOMPLETOS','SOLICITUD_ABIERTA','DENTISTA_NO_ACTIVO'];
  for(const code of esperados)assert.ok(codigos(r).includes(code),`falta ${code}: ${JSON.stringify(r.body.acceptance_errors)}`);
  assert.ok(!codigos(r).includes('RECEPCION'),'DEC-CAP-78: la recepción no es un faltante');
  for(const e of r.body.acceptance_errors)assert.ok(typeof e.message==='string'&&e.message.length>0,JSON.stringify(e));
  assert.deepEqual(await conteos(f.id),NADA);
  // se resuelve de a uno: cada resolución quita su código y solo el último deja aceptar
  const resolver=[
   ['SOLICITUD_ABIERTA',async()=>{const c=await owner.connect();try{await c.query("SET session_replication_role='replica'");await c.query('DELETE FROM order_change_requests WHERE laboratory_id=$1 AND id=$2',[lab,requestId]);}finally{await c.query("SET session_replication_role='origin'");c.release();}}],
   ['DENTISTA_NO_ACTIVO',async()=>{await owner.query('UPDATE dentists SET active=true WHERE laboratory_id=$1 AND id=$2',[lab,env.dentist_id]);dentistaInactivo=false;}],
   ['URGENCIA_SIN_PORCENTAJE',async()=>{const u=await env.post(`${base}/${f.id}/urgencia`,{context_id:env.context,expected_revision:'0',work_id:first,pct:'20',reason:'Urgencia SINTÉTICA S39'});assert.equal(u.status,200,JSON.stringify(u.body));}],
   ['PRECIOS_PENDIENTES',async()=>{
    await owner.query("INSERT INTO price_list_items(laboratory_id,price_list_id,catalog_item_id,price_key,price)VALUES($1,$2,$3,'unico','80.00')",[lab,env.list,f.sinPrecio.id]);
    await owner.query("INSERT INTO price_list_items(laboratory_id,price_list_id,catalog_item_id,price_key,price)VALUES($1,$2,$3,'unilateral-4','900.00')ON CONFLICT DO NOTHING",[lab,env.list,f.removible.id]);
    // la orden queda ligada a la versión del concepto con que se creó: la celda se activa en esa versión (gatillos omitidos, solo prueba)
    const c=await owner.connect();try{await c.query("SET session_replication_role='replica'");
     const n=await c.query("UPDATE removable_size_cells SET active=true WHERE laboratory_id=$1 AND item_id=$2 AND extension='unilateral' AND from_pieces=4",[lab,f.removible.id]);assert.ok(n.rowCount>=1);
    }finally{await c.query("SET session_replication_role='origin'");c.release();}
   }],
  ];
  for(const[code,accion]of resolver){
   await accion();
   // los pasos de precio y urgencia cambian la cotización: se recotiza antes de reintentar
   if(['URGENCIA_SIN_PORCENTAJE','PRECIOS_PENDIENTES'].includes(code)){const d=await env.dto(f.id),q=await env.post(`${base}/${f.id}/cotizacion`,{context_id:env.context,expected_revision:d.admin_revision,kind:'guardada',reason:'Recotización S39 SINTÉTICA'});assert.equal(q.status,201,JSON.stringify(q.body));f.quote=q.body;}
   const otra=await aceptar(f.id,f.quote.quote_revision,{solo:[first]});assert.equal(otra.status,409,`tras ${code}: ${JSON.stringify(otra.body)}`);
   assert.ok(!codigos(otra).includes(code),`${code} sigue en la lista: ${JSON.stringify(otra.body.acceptance_errors)}`);
  }
  const final=await aceptar(f.id,f.quote.quote_revision);assert.equal(final.status,200,JSON.stringify(final.body));
  assert.equal((await conteos(f.id)).reviews,1);
 }finally{if(dentistaInactivo)await owner.query('UPDATE dentists SET active=true WHERE laboratory_id=$1 AND id=$2',[lab,env.dentist_id]);}
});

// ================= CA-169: tope de observaciones y motivo de reenvío; devolución señalando un trabajo =================
async function prepararClinica(){
 if(clinica)return clinica;
 const row=(await owner.query(`SELECT cd.customer_id,cd.dentist_id FROM customer_dentists cd JOIN customers cu ON(cu.laboratory_id,cu.id)=(cd.laboratory_id,cd.customer_id)JOIN dentists d ON(d.laboratory_id,d.id)=(cd.laboratory_id,cd.dentist_id)
  WHERE cd.laboratory_id=$1 AND cd.active AND d.active AND cu.kind='clinic' AND (SELECT count(*) FROM customer_dentists x WHERE x.laboratory_id=cd.laboratory_id AND x.dentist_id=cd.dentist_id AND x.active)=1 ORDER BY cd.customer_id,cd.dentist_id LIMIT 1`,[lab])).rows[0];assert.ok(row,'Clínica SINTÉTICA requerida');
 const rev=(await owner.query('SELECT revision::text,who_creates_orders,clinic_approves_orders,visibility,capture_confirmed_at,budget_visibility,budget_user_id FROM customer_portal_settings WHERE laboratory_id=$1 AND customer_id=$2',[lab,row.customer_id])).rows[0];
 politicaPrevia=rev??null;
 const pol=await http.post(admin,`/api/v1/captura/clientes/${row.customer_id}/politicas`,{who_creates_orders:'ambos',clinic_approves_orders:false,visibility:['ordenes'],budget_visibility:'todos',budget_user_id:null,branch_required:false,expected_revision:rev?.revision??'0',reason:'S39 SINTÉTICO'});assert.equal(pol.status,200,JSON.stringify(pol.body));
 await owner.query('UPDATE customer_portal_settings SET capture_confirmed_at=clock_timestamp(),revision=revision+1 WHERE laboratory_id=$1 AND customer_id=$2',[lab,row.customer_id]);
 const ctxClinica=randomUUID(),ctxLab=randomUUID();
 await owner.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id)VALUES($1,$2,$3,'clinic_staff',$4)",[lab,ctxClinica,USERS.admin,row.customer_id]);
 for(const permission of['orders.read','orders.create'])await owner.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,$3)',[lab,ctxClinica,permission]);
 await owner.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,capture_duty)VALUES($1,$2,$3,'lab_staff',$4,'reception')",[lab,ctxLab,USERS.admin,row.customer_id]);
 for(const permission of['orders.read','orders.create','orders.economy.read'])await owner.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,$3)',[lab,ctxLab,permission]);
 return clinica={...row,ctxClinica,ctxLab};
}
const hc=ctx=>({extraHeaders:{'x-order-context':ctx}});
const leer=async(ctx,id)=>{const r=await http.raw(admin,{url:`${base}/${id}`,headers:{'x-order-context':ctx}});assert.equal(r.status,200,JSON.stringify(r.body));return r.body;};
async function pedidoClinica(dos=true){
 const k=await prepararClinica(),item=await fija();
 if(!elemento){elemento=`modelo-s39-${randomUUID().slice(0,8)}`;await owner.query('INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,attributes)VALUES($1,$2,$3,$4,$5,$6)',[lab,randomUUID(),'elementos_enviados',elemento,'Modelo S39 SINTÉTICO',JSON.stringify({tipos_trabajo:['fija'],avisar_si_falta_en:[]})]);}
 const works=[trabajoSonda(item,fijaLinea(item,11)),...(dos?[trabajoSonda(item,fijaLinea(item,12))]:[])];
 const body={...cuerpoSonda(env,works),context_id:k.ctxClinica,customer_id:k.customer_id};body.header={...body.header,requesting_dentist_id:k.dentist_id};body.sent_items=[{kind:'catalogo',item_code:elemento}];
 const saved=await http.post(admin,base,body,hc(k.ctxClinica));assert.equal(saved.status,201,JSON.stringify(saved.body));
 const sent=await http.post(admin,`${base}/${saved.body.order_id}/enviar`,{context_id:k.ctxClinica,expected_revision:saved.body.revision},hc(k.ctxClinica));assert.equal(sent.status,200,JSON.stringify(sent.body));
 return{id:saved.body.order_id,body,saved:saved.body,k};
}
const devolver=async(f,extra={})=>{
 const d=await leer(f.k.ctxLab,f.id);
 return http.post(admin,`${base}/${f.id}/devolucion`,{context_id:f.k.ctxLab,expected_revision:d.admin_revision,expected_order_revision:d.revision,observations:'Corregir S39 SINTÉTICO',flagged_works:[],...extra},hc(f.k.ctxLab));
};
const reviewsDe=async id=>(await owner.query('SELECT count(*)::int n FROM order_reviews WHERE laboratory_id=$1 AND order_id=$2',[lab,id])).rows[0].n;
test('CA-169 observaciones: 4,000 se aceptan (más de 500 también), 4,001 se rechazan con el texto literal y no guardan nada',async()=>{
 const f=await pedidoClinica(false),antes=await reviewsDe(f.id);
 const larga=await devolver(f,{observations:'x'.repeat(4001)});
 assert.ok([400,422].includes(larga.status),JSON.stringify(larga.body));assert.equal(larga.body.subcode,'TEXTO_DEMASIADO_LARGO',JSON.stringify(larga.body));
 assert.equal(larga.body.message,'Las observaciones admiten hasta 4,000 caracteres; llevan 4001.');
 assert.equal(await reviewsDe(f.id),antes);assert.equal((await leer(f.k.ctxLab,f.id)).cycle.review_status,'en_revision');
 const vacia=await devolver(f,{observations:'   '});assert.equal(vacia.status,422,JSON.stringify(vacia.body));assert.equal(vacia.body.code,'CAMPO_OBLIGATORIO');assert.equal(await reviewsDe(f.id),antes);
 const ok=await devolver(f,{observations:'x'.repeat(4000)});assert.equal(ok.status,200,JSON.stringify(ok.body));
 assert.equal((await leer(f.k.ctxLab,f.id)).cycle.review_status,'requiere_correccion');assert.equal(await reviewsDe(f.id),antes+1);
});
test('CA-169 reenvío de la clínica: sin motivo MOTIVO_REQUERIDO; con 501 caracteres se rechaza; con motivo de 500 se reenvía',async()=>{
 const f=await pedidoClinica(false),ret=await devolver(f);assert.equal(ret.status,200,JSON.stringify(ret.body));
 const d=await leer(f.k.ctxClinica,f.id),path=`${base}/${f.id}/edicion`;
 const edit=reason=>({...f.body,expected_revision:d.revision,reason,works:f.body.works.map((w,i)=>({...w,work_id:f.saved.works[i].work_id}))});
 const intento=reason=>http.post(admin,path,{edit:edit(reason),expected_admin_revision:d.admin_revision,reenviar:true,quote_reference:null},hc(f.k.ctxClinica));
 const sin=await intento('');assert.equal(sin.status,422,JSON.stringify(sin.body));assert.equal(sin.body.code,'MOTIVO_REQUERIDO');assert.equal(sin.body.message,'Escriba qué corrigió (hasta 500 caracteres).');
 const largo=await intento('m'.repeat(501));assert.ok([400,422].includes(largo.status),JSON.stringify(largo.body));
 assert.equal((await leer(f.k.ctxClinica,f.id)).cycle.review_status,'requiere_correccion');assert.equal((await leer(f.k.ctxClinica,f.id)).revision,d.revision);
 const ok=await intento('m'.repeat(500));assert.equal(ok.status,200,JSON.stringify(ok.body));
 const final=await leer(f.k.ctxClinica,f.id);assert.equal(final.cycle.review_status,'en_revision');assert.equal(BigInt(final.revision),BigInt(d.revision)+1n);
});
test('CA-169 / CASO-050 devolución señalando solo el segundo trabajo con nota; un trabajo de otra orden es TRABAJO_AJENO',async()=>{
 const f=await pedidoClinica(true),otra=await pedidoClinica(false),antes=await reviewsDe(f.id);
 const d=await leer(f.k.ctxLab,f.id),segundo=d.works[1].work_id,ajeno=(await leer(otra.k.ctxLab,otra.id)).works[0].work_id;
 const mal=await devolver(f,{flagged_works:[{work_id:ajeno,return_note:null}]});assert.equal(mal.status,422,JSON.stringify(mal.body));assert.equal(mal.body.code,'TRABAJO_AJENO');
 assert.equal(await reviewsDe(f.id),antes);assert.equal((await owner.query('SELECT count(*)::int n FROM order_review_works WHERE laboratory_id=$1 AND order_id=$2',[lab,f.id])).rows[0].n,0);
 const ok=await devolver(f,{observations:'Revisar el segundo trabajo SINTÉTICO',flagged_works:[{work_id:segundo,return_note:'Falta color del segundo trabajo SINTÉTICO'}]});assert.equal(ok.status,200,JSON.stringify(ok.body));
 const rows=(await owner.query('SELECT work_id,flagged_in_return,return_note FROM order_review_works WHERE laboratory_id=$1 AND order_id=$2',[lab,f.id])).rows;
 assert.equal(rows.length,1);assert.equal(rows[0].work_id,segundo);assert.equal(rows[0].flagged_in_return,true);assert.equal(rows[0].return_note,'Falta color del segundo trabajo SINTÉTICO');
});
