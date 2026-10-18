import{before,after,test}from'node:test';import assert from'node:assert/strict';import{randomUUID}from'node:crypto';
import{nuevaApp,cliente,sesion,owner,config,USERS}from'./helpers.js';
import{capturarConfiguracion,restaurarConfiguracion,instalarCalendarioSintetico}from'./captura-configuracion-fixture.js';
import{prepararContextoSondas,lineaSonda,trabajoSonda,cuerpoSonda,crearSonda,cotizarSonda,parcialAcrilicaSonda}from'./captura-paridad-clinica-builder.mjs';
// CA-075 / R-75 / V-155 / V-156: celda deducida inactiva = prótesis sin precio, orden no aceptable; solo quien administra el catálogo la activa.
let app,http,admin,sinPermiso,env,previa;
const ALCANCES=['clientes.estados','finanzas.credito','ordenes.duplicados'];
async function configurarAceptacion(){
 const c=await owner.connect();try{await c.query('BEGIN');
 const status=(await c.query('SELECT status FROM customer_profiles WHERE laboratory_id=$1 AND customer_id=$2',[config.labId,env.customer_id])).rows[0].status,op=randomUUID();
 await c.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash)VALUES($1,$2,$3,'guardarConfiguracion','ca075-SINTETICO')",[config.labId,USERS.admin,op]);
 for(const[scope,patch]of[['ordenes.duplicados',{valor:24,unidad:'horas'}],['finanzas.credito',{bloquear_con_vencido:false,dias_credito_default:30}],['clientes.estados',{[status]:{bloquea_aprobacion:false,descripcion:'Estado SINTÉTICO'}}]]){
  const cur=(await c.query('SELECT v.payload FROM settings_current s JOIN settings_versions v ON(v.laboratory_id,v.scope,v.revision)=(s.laboratory_id,s.scope,s.revision)WHERE s.laboratory_id=$1 AND s.scope=$2',[config.labId,scope])).rows[0]?.payload??{};
  const rev=(await c.query('SELECT(coalesce(max(revision),0)+1)::text AS revision FROM settings_versions WHERE laboratory_id=$1 AND scope=$2',[config.labId,scope])).rows[0].revision;
  await c.query('INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason)VALUES($1,$2,$3,$4,$5,$6,$7)',[config.labId,scope,rev,JSON.stringify({...cur,...patch}),USERS.admin,op,'Ensayo SINTÉTICO CA-075']);
  await c.query('INSERT INTO settings_current(laboratory_id,scope,revision)VALUES($1,$2,$3)ON CONFLICT(laboratory_id,scope)DO UPDATE SET revision=excluded.revision',[config.labId,scope,rev]);
 }
 await c.query("UPDATE operations SET status='confirmed',http_status=200,result='{}'WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3",[config.labId,USERS.admin,op]);await c.query('COMMIT');
 }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
}
before(async()=>{previa=await capturarConfiguracion(owner,config.labId,[...ALCANCES,'laboratorio.calendario']);await instalarCalendarioSintetico(owner,config.labId,USERS.admin);app=await nuevaApp({dispatcher:false});http=cliente(app);admin=await sesion('admin');sinPermiso=await sesion('tecnico');env=await prepararContextoSondas(http,admin);await configurarAceptacion();});
after(async()=>{try{await restaurarConfiguracion(owner,config.labId,USERS.admin,previa??[]);}finally{await app?.close();await owner.end();}});
const base='/api/v1/captura/ordenes';
const rep=teeth=>teeth.map(tooth=>({tooth,role:'diente_repuesto'}));
const ausentes=teeth=>teeth.map(tooth=>({tooth,state:'ausente'}));
const MSG_V155=n=>`La prótesis ${n} no tiene precio: la celda U 4–7 está inactiva.`;
async function ordenSinPrecio(item,teeth=[14,15,16,17]){
 const made=await crearSonda(env,cuerpoSonda(env,[trabajoSonda(item,lineaSonda(item,{arch:'superior',teeth:rep(teeth)}))],{states:ausentes(teeth)}));
 const quote=await cotizarSonda(env,made.order_id);return{id:made.order_id,quote};
}
async function enviar(id){
 const scan=await env.post(`${base}/${id}/escaneos`,{context_id:env.context,url:'https://example.com/ca075-sintetica',replaces_link_id:null});assert.equal(scan.status,201,JSON.stringify(scan.body));
 const state=await env.dto(id),ids=(await owner.query('SELECT id FROM order_scan_links WHERE laboratory_id=$1 AND order_id=$2 AND withdrawn_at IS NULL',[config.labId,id])).rows.map(r=>r.id);
 const sent=await env.post(`${base}/${id}/enviar`,{context_id:env.context,expected_revision:state.revision,attachment_ids:[],scan_link_ids:ids});assert.equal(sent.status,200,JSON.stringify(sent.body));
}
async function aceptar(id,quoteRevision){
 const d=await env.dto(id),day=(await owner.query("SELECT ((clock_timestamp() AT TIME ZONE $1)::date+7)::text d",[config.laboratoryTimezone])).rows[0].d;
 return env.post(`${base}/${id}/aceptacion`,{context_id:env.context,expected_revision:d.admin_revision,expected_order_revision:d.revision,quote_revision:quoteRevision,priority:'normal',site_id:null,observations:null,
  commitments:d.works.map(w=>({work_id:w.work_id,committed_due_date:day,requested_due_date_response:null,reason_code:'otro',reason:'Compromiso SINTÉTICO'}))});
}
const CLAVES=['display_name','unit','details_schema_version','synthetic','enabled','concept_class','charge_unit','material_mode','restoration_kind','business_days','implant_data_policy','retention','odontogram_symbol','odontogram_color','allowed_arches','double_arch','coverages','clinical_fields','removable_clinical_mode','service_group','orthodontic_subgroup_code','size_axis','cut_points','separates_extension','clasp_includable','suggested_proof_codes'];
const conceptoConCelda=async(item,activa)=>{
 const r=await http.raw(admin,{url:`/api/v1/captura/catalogo/${item.id}`});assert.equal(r.status,200,JSON.stringify(r.body));
 const def=r.body.definition,cells=r.body.cells.map(({active,...c})=>({extension:c.extension,from_pieces:c.from_pieces,to_pieces:c.to_pieces,active:c.extension==='unilateral'&&c.from_pieces===4?activa:active,charge_unit:c.charge_unit,business_days:c.business_days,
  included_pieces:c.included_pieces,all_pieces_included:c.all_pieces_included,included_clasps:c.included_clasps,all_clasps_included:c.all_clasps_included,price_key:c.price_key}));
 const{search_key,...rest}=def;const concept={category:r.body.category,...Object.fromEntries(Object.entries(rest).filter(([k])=>CLAVES.includes(k))),roles:r.body.roles.map(({role,admits_normal,admits_ausente,admits_implante})=>({role,admits_normal,admits_ausente,admits_implante})),cells};
 return{concept,revision:r.body.revision};
};

test('CA-075 cadena completa: sin precio, no se acepta, sin permiso no se activa, con permiso se activa y recotiza con precio',async()=>{
 const item=await parcialAcrilicaSonda(env),o=await ordenSinPrecio(item);
 // 1. Cotiza sin precio: nunca $0.
 assert.equal(o.quote.total,null,JSON.stringify(o.quote));assert.equal(o.quote.estado,'sin_cotizar');
 // 2. El reporte clínico avisa V-155 con lo deducido (modal de captura).
 const rep155=(await http.raw(admin,{url:`${base}/${o.id}/reporte-clinico`,headers:{'x-order-context':env.context}})).body.warnings.find(w=>w.code==='V-155');assert.ok(rep155);
 // 3. No se acepta: ACEPTACION_INCOMPLETA › PRECIOS_PENDIENTES con la celda en el detalle (texto literal V-155).
 await enviar(o.id);
 const r=await aceptar(o.id,o.quote.quote_revision);assert.equal(r.status,409,JSON.stringify(r.body));assert.equal(r.body.code,'ACEPTACION_INCOMPLETA');
 const e=r.body.acceptance_errors.find(x=>x.code==='PRECIOS_PENDIENTES');assert.ok(e,JSON.stringify(r.body));assert.equal(e.message,MSG_V155(1));
 assert.equal((await owner.query("SELECT count(*)::int n FROM order_reviews WHERE laboratory_id=$1 AND order_id=$2 AND outcome='conforme'",[config.labId,o.id])).rows[0].n,0);
 // 4. V-156: sin administrar el catálogo no se activa la celda (403 NO_AUTORIZADO) y el catálogo no cambia.
 const{concept,revision}=await conceptoConCelda(item,true);
 const body=(rev)=>({item_id:item.id,expected_revision:rev,reason:'Activar celda U 4–7 SINTÉTICA',concept});
 const denied=await http.post(sinPermiso,'/api/v1/captura/catalogo',body(revision));assert.equal(denied.status,403,JSON.stringify(denied.body));assert.equal(denied.body.code,'NO_AUTORIZADO');
 assert.equal((await owner.query('SELECT current_version::text v FROM catalog_items WHERE laboratory_id=$1 AND id=$2',[config.labId,item.id])).rows[0].v,revision);
 // 5. Con permiso, pero sin precio en la lista: no se activa (la celda exige su precio).
 const sinPrecio=await http.post(admin,'/api/v1/captura/catalogo',body(revision));assert.equal(sinPrecio.status,422,JSON.stringify(sinPrecio.body));assert.equal(sinPrecio.body.code,'PRECIO_CELDA_PENDIENTE');
 // 6. Quien activa pone el precio (SINTÉTICO) y activa: versión nueva del concepto.
 const priced=await http.post(admin,'/api/v1/captura/precios',{price_list_id:env.list,catalog_item_id:item.id,price_key:'unilateral-4',expected_revision:'0',price:'1234.00',zero_declared:false,zero_reason:null,reason:'Precio SINTÉTICO de la celda U 4–7'});
 assert.equal(priced.status,200,JSON.stringify(priced.body));
 const ok=await http.post(admin,'/api/v1/captura/catalogo',body(revision));assert.equal(ok.status,201,JSON.stringify(ok.body));assert.equal(ok.body.revision,String(Number(revision)+1));
 const activa=(await owner.query("SELECT active FROM removable_size_cells WHERE laboratory_id=$1 AND item_id=$2 AND version=$3 AND extension='unilateral' AND from_pieces=4",[config.labId,item.id,ok.body.revision])).rows[0];assert.equal(activa.active,true);
 // 7. Una orden nueva con la versión vigente ya cotiza con precio.
 const nueva=await ordenSinPrecio({...item,revision:ok.body.revision});assert.equal(nueva.quote.total,'1234.00');
});
