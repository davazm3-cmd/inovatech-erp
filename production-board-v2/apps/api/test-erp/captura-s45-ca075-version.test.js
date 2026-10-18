import{before,after,test}from'node:test';import assert from'node:assert/strict';import{randomUUID}from'node:crypto';
import{nuevaApp,cliente,sesion,owner,config,USERS}from'./helpers.js';
import{capturarConfiguracion,restaurarConfiguracion,instalarCalendarioSintetico}from'./captura-configuracion-fixture.js';
import{prepararContextoSondas,lineaSonda,trabajoSonda,cuerpoSonda,crearSonda,cotizarSonda,parcialAcrilicaSonda}from'./captura-paridad-clinica-builder.mjs';
// CA-075 / R-75 (S45): activar la celda crea una versión nueva del concepto; la orden ya creada conserva su versión anterior y sigue cotizando con ella.
let app,http,admin,sinPermiso,env,previa;
before(async()=>{previa=await capturarConfiguracion(owner,config.labId,['laboratorio.calendario']);await instalarCalendarioSintetico(owner,config.labId,USERS.admin);app=await nuevaApp({dispatcher:false});http=cliente(app);admin=await sesion('admin');sinPermiso=await sesion('tecnico');env=await prepararContextoSondas(http,admin);});
after(async()=>{try{await restaurarConfiguracion(owner,config.labId,USERS.admin,previa??[]);}finally{await app?.close();await owner.end();}});
const base='/api/v1/captura/ordenes';
const rep=teeth=>teeth.map(tooth=>({tooth,role:'diente_repuesto'}));
const ausentes=teeth=>teeth.map(tooth=>({tooth,state:'ausente'}));
async function ordenSinPrecio(item,teeth=[14,15,16,17]){
 const made=await crearSonda(env,cuerpoSonda(env,[trabajoSonda(item,lineaSonda(item,{arch:'superior',teeth:rep(teeth)}))],{states:ausentes(teeth)}));
 const quote=await cotizarSonda(env,made.order_id);return{id:made.order_id,quote};
}
const CLAVES=['display_name','unit','details_schema_version','synthetic','enabled','concept_class','charge_unit','material_mode','restoration_kind','business_days','implant_data_policy','retention','odontogram_symbol','odontogram_color','allowed_arches','double_arch','coverages','clinical_fields','removable_clinical_mode','service_group','orthodontic_subgroup_code','size_axis','cut_points','separates_extension','clasp_includable','suggested_proof_codes'];
const conceptoConCelda=async(item,activa)=>{
 const r=await http.raw(admin,{url:`/api/v1/captura/catalogo/${item.id}`});assert.equal(r.status,200,JSON.stringify(r.body));
 const def=r.body.definition,cells=r.body.cells.map(({active,...c})=>({extension:c.extension,from_pieces:c.from_pieces,to_pieces:c.to_pieces,active:c.extension==='unilateral'&&c.from_pieces===4?activa:active,charge_unit:c.charge_unit,business_days:c.business_days,
  included_pieces:c.included_pieces,all_pieces_included:c.all_pieces_included,included_clasps:c.included_clasps,all_clasps_included:c.all_clasps_included,price_key:c.price_key}));
 const{search_key,...rest}=def;const concept={category:r.body.category,...Object.fromEntries(Object.entries(rest).filter(([k])=>CLAVES.includes(k))),roles:r.body.roles.map(({role,admits_normal,admits_ausente,admits_implante})=>({role,admits_normal,admits_ausente,admits_implante})),cells};
 return{concept,revision:r.body.revision};
};


test('CA-075: la orden creada antes de activar la celda conserva su versión del concepto y su cotización; la orden nueva usa la versión nueva',async()=>{
 const item=await parcialAcrilicaSonda(env),vieja=await ordenSinPrecio(item);
 assert.equal(vieja.quote.total,null,JSON.stringify(vieja.quote));assert.equal(vieja.quote.estado,'sin_cotizar');
 const antes=await env.dto(vieja.id);assert.equal(antes.works[0].catalog_item_version,item.revision);
 // Precio de la celda y activación: versión nueva del concepto.
 const{concept,revision}=await conceptoConCelda(item,true);assert.equal(revision,item.revision);
 const priced=await http.post(admin,'/api/v1/captura/precios',{price_list_id:env.list,catalog_item_id:item.id,price_key:'unilateral-4',expected_revision:'0',price:'1234.00',zero_declared:false,zero_reason:null,reason:'Precio SINTÉTICO de la celda U 4–7'});
 assert.equal(priced.status,200,JSON.stringify(priced.body));
 const ok=await http.post(admin,'/api/v1/captura/catalogo',{item_id:item.id,expected_revision:revision,reason:'Activar celda U 4–7 SINTÉTICA',concept});
 assert.equal(ok.status,201,JSON.stringify(ok.body));const nuevaRev=ok.body.revision;assert.notEqual(nuevaRev,item.revision);
 // La versión anterior conserva su celda inactiva; la nueva la tiene activa.
 const celda=async v=>(await owner.query("SELECT active FROM removable_size_cells WHERE laboratory_id=$1 AND item_id=$2 AND version=$3 AND extension='unilateral' AND from_pieces=4",[config.labId,item.id,v])).rows[0].active;
 assert.equal(await celda(item.revision),false);assert.equal(await celda(nuevaRev),true);
 // La orden ya creada sigue fijada a la versión anterior y, al cotizar de nuevo, sigue sin precio (no hereda la celda nueva).
 const despues=await env.dto(vieja.id);assert.equal(despues.works[0].catalog_item_version,item.revision);
 const otra=await cotizarSonda(env,vieja.id);assert.equal(otra.total,null,JSON.stringify(otra));assert.equal(otra.estado,'sin_cotizar');
 const rep=(await http.raw(admin,{url:`${base}/${vieja.id}/reporte-clinico`,headers:{'x-order-context':env.context}})).body.warnings.find(w=>w.code==='V-155');assert.ok(rep);
 // Una orden nueva con la versión vigente cotiza con el precio nuevo.
 const nueva=await ordenSinPrecio({...item,revision:nuevaRev});assert.equal(nueva.quote.total,'1234.00');
 assert.equal((await env.dto(nueva.id)).works[0].catalog_item_version,nuevaRev);
});
