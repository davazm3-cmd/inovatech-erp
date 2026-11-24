import {randomUUID}from'node:crypto';import assert from'node:assert/strict';import{readFileSync}from'node:fs';
import{owner,config,USERS}from'./helpers.js';
const source=JSON.parse(readFileSync(new URL('../../../tests/oraculo/vertice/1_laboratorio_y_catalogo.json',import.meta.url),'utf8'));
// INPUTS come only from original catalog/clinical facts, never casos.esperado or results-spec.
export const fuenteCatalogo=code=>{const row=source.catalogo.find(x=>x.codigo===code);assert.ok(row,`Fuente catálogo ${code}`);return row;};
export const fuenteElementos=source.elementos_enviados;
const role=(name,normal=false,ausente=false)=>({role:name,admits_normal:normal,admits_ausente:ausente,admits_implante:false});
export const definicionSonda=(patch={})=>({category:'fija',display_name:'Concepto clínico SINTÉTICO',unit:'conjunto',details_schema_version:'sin-detalles-v1',synthetic:true,enabled:true,concept_class:'principal',charge_unit:'pieza',material_mode:'no_aplica',restoration_kind:'definitiva',business_days:0,implant_data_policy:null,retention:null,odontogram_symbol:null,odontogram_color:null,clinical_fields:[],size_axis:null,cut_points:[],separates_extension:null,clasp_includable:null,suggested_proof_codes:[],roles:[role('unidad',true)],cells:[],...patch});
export async function prepararContextoSondas(http,admin){
 const lab=config.labId,context=randomUUID(),c=await owner.connect();try{await c.query('BEGIN');
 const ref=(await c.query('SELECT customer_id,dentist_id FROM customer_dentists WHERE laboratory_id=$1 AND active ORDER BY customer_id,dentist_id LIMIT 1',[lab])).rows[0];assert.ok(ref);
 // Respuesta 26 (David 2026-10-22): con sucursales activas la sucursal del dentista es obligatoria. Otra prueba de la base común
 // (captura-usuarios-portal CA-028) puede haber dado de alta una sucursal en este cliente: se vincula al dentista con una vigente
 // solo si le falta, como capturarOrden en helpers.js (intermitente de ruta-metal-220, 2026-11-23). Sin sucursales no toca nada.
 await c.query('UPDATE customer_dentists SET customer_branch_id=(SELECT id FROM customer_branches WHERE laboratory_id=$1 AND customer_id=$2 AND active ORDER BY id LIMIT 1) WHERE laboratory_id=$1 AND customer_id=$2 AND dentist_id=$3 AND customer_branch_id IS NULL AND EXISTS(SELECT 1 FROM customer_branches WHERE laboratory_id=$1 AND customer_id=$2 AND active)',[lab,ref.customer_id,ref.dentist_id]);
 await c.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,capture_duty)VALUES($1,$2,$3,'lab_staff',$4,'reception')",[lab,context,USERS.admin,ref.customer_id]);for(const permission of['orders.read','orders.create','orders.economy.read'])await c.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,$3)',[lab,context,permission]);
 if(!(await c.query("SELECT 1 FROM user_grants WHERE laboratory_id=$1 AND user_id=$2 AND permission='catalogo.gestionar'AND scope='laboratorio'",[lab,USERS.admin])).rowCount)await c.query("INSERT INTO user_grants(id,laboratory_id,user_id,permission,scope)VALUES($1,$2,$3,'catalogo.gestionar','laboratorio')",[randomUUID(),lab,USERS.admin]);
 await c.query("INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,attributes)VALUES($1,$2,'ortodoncia_subgrupos','ensayo_sondas','Aparatos de ensayo SINTÉTICOS','{}'::jsonb)ON CONFLICT(laboratory_id,catalog_key,code)DO NOTHING",[lab,randomUUID()]);
 const op=randomUUID();await c.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash)VALUES($1,$2,$3,'guardarConfiguracion','sondas-clinicas-SINTETICAS')",[lab,USERS.admin,op]);
 for(const[scope,payload]of[['comercial.precios',{redondeo:'ninguno',mostrar_iva_incluido:false}]]){const old=(await c.query('SELECT v.payload FROM settings_current s JOIN settings_versions v ON(v.laboratory_id,v.scope,v.revision)=(s.laboratory_id,s.scope,s.revision)WHERE s.laboratory_id=$1 AND s.scope=$2',[lab,scope])).rows[0]?.payload??{},rev=(await c.query('SELECT(coalesce(max(revision),0)+1)::text AS revision FROM settings_versions WHERE laboratory_id=$1 AND scope=$2',[lab,scope])).rows[0].revision;await c.query('INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason)VALUES($1,$2,$3,$4,$5,$6,$7)',[lab,scope,rev,JSON.stringify({...old,...payload}),USERS.admin,op,'Política explícita SINTÉTICA de sondas, sin segmento ni descuento']);await c.query('INSERT INTO settings_current(laboratory_id,scope,revision)VALUES($1,$2,$3)ON CONFLICT(laboratory_id,scope)DO UPDATE SET revision=excluded.revision',[lab,scope,rev]);}
 await c.query("UPDATE operations SET status='confirmed',http_status=200,result='{}'WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3",[lab,USERS.admin,op]);
 const list=(await c.query('SELECT id FROM price_lists WHERE laboratory_id=$1 AND is_default AND active LIMIT 1',[lab])).rows[0]?.id;assert.ok(list);await c.query('COMMIT');
 const post=(path,body,options={})=>http.post(admin,path,body,{...options,extraHeaders:{'x-order-context':context,...options.extraHeaders}});
 const dto=async id=>{const r=await http.raw(admin,{url:`/api/v1/captura/ordenes/${id}`,headers:{'x-order-context':context}});assert.equal(r.status,200,JSON.stringify(r.body));return r.body;};
 return {...ref,context,list,post,dto};
 }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
}
export async function conceptoSonda(env,definition,{id=null,revision=null,priceSource=null,prices=null}={}){
 if(definition.category==='ortodoncia'&&['principal','extra'].includes(definition.concept_class)&&!definition.orthodontic_subgroup_code)definition={...definition,orthodontic_subgroup_code:'ensayo_sondas'};
 const response=await env.post('/api/v1/captura/catalogo',{item_id:id,expected_revision:revision,reason:'Binding de sonda SINTÉTICO',concept:definition});assert.equal(response.status,201,JSON.stringify(response.body));const result={id:response.body.item_id,revision:response.body.revision,definition};
 if(priceSource!==null){const p=fuenteCatalogo(priceSource).precio;assert.ok(Number.isInteger(p)&&p>=0);prices={unico:`${p}.00`};}
 if(prices)for(const[key,price]of Object.entries(prices)){assert.equal(typeof price,'string');await owner.query('INSERT INTO price_list_items(laboratory_id,price_list_id,catalog_item_id,price_key,price,zero_declared,zero_reason)VALUES($1,$2,$3,$4,$5,false,NULL)',[config.labId,env.list,result.id,key,price]);}
 return result;
}
export const lineaSonda=(item,patch={})=>({line_no:1,line_key:randomUUID(),catalog_item_id:item.id,catalog_item_version:item.revision,teeth:[],connectors:[],...patch});
export const trabajoSonda=(item,line)=>({client_work_key:randomUUID(),catalog_item_id:item.id,catalog_item_version:item.revision,quantity:'1',description:null,instructions:null,urgent:false,requested_due_date:null,lines:[line]});
export const cuerpoSonda=(env,works,{states=[],items=[]}={})=>({contract_version:'2',context_id:env.context,customer_id:env.customer_id,header:{patient_reference:'Sonda clínica SINTÉTICA '+randomUUID(),requesting_dentist_id:env.dentist_id,dentition:'adulta',received_at:null,requested_due_date:null,instructions:null},sent_items:items,tooth_states:states,works});
export async function crearSonda(env,body){const r=await env.post('/api/v1/captura/ordenes',body);assert.equal(r.status,201,JSON.stringify(r.body));return r.body;}
export async function cotizarSonda(env,id){const d=await env.dto(id),r=await env.post(`/api/v1/captura/ordenes/${id}/cotizacion`,{context_id:env.context,expected_revision:d.admin_revision,kind:'guardada',reason:null});assert.equal(r.status,201,JSON.stringify(r.body));return r.body;}
export async function parcialAcrilicaSonda(env){
 // SPEC R72: selected type/base represented by configured catalog concept, not patient/price JSON.
 const range=[{from:1,to:3},{from:4,to:7},{from:8,to:null}],sources={'unilateral:1':'pa_uni_1_3','bilateral:1':'pa_bi_hasta_3','bilateral:4':'pa_bi_4_7','bilateral:8':'pa_bi_8_mas'};
 const cells=['unilateral','bilateral'].flatMap(extension=>range.map(r=>({extension,from_pieces:r.from,to_pieces:r.to,active:false,charge_unit:'protesis',business_days:7,included_pieces:null,all_pieces_included:true,included_clasps:null,all_clasps_included:true,price_key:`${extension}-${r.from}`})));
 const def=definicionSonda({category:'removible',display_name:'Parcial acrílica termocurable SINTÉTICA',charge_unit:'celda',material_mode:'incluye_material',restoration_kind:'no_aplica',business_days:null,size_axis:'piezas',cut_points:[3,7],separates_extension:true,roles:[role('diente_repuesto',false,true),role('pilar_removible',true)],cells});
 const item=await conceptoSonda(env,def);
 for(const cell of cells){const sourceCode=sources[`${cell.extension}:${cell.from_pieces}`];if(!sourceCode)continue;const p=fuenteCatalogo(sourceCode).precio;await owner.query('INSERT INTO price_list_items(laboratory_id,price_list_id,catalog_item_id,price_key,price,zero_declared)VALUES($1,$2,$3,$4,$5,false)',[config.labId,env.list,item.id,cell.price_key,`${p}.00`]);}
 const activeDef={...def,cells:cells.map(cell=>({...cell,active:Boolean(sources[`${cell.extension}:${cell.from_pieces}`])}))};
 return conceptoSonda(env,activeDef,{id:item.id,revision:item.revision});
}
