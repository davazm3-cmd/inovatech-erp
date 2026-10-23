import {before,after,test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {config,owner,USERS,nuevaApp,cliente,sesion} from './helpers.js';
let app,http,session,ctx,dentist,item;
const path='/api/v1/captura/ordenes';
const send=(url,body,key=randomUUID())=>http.post(session,url,body,{key,extraHeaders:{'x-order-context':ctx.id}});
const get=url=>http.raw(session,{url,headers:{'x-order-context':ctx.id}});
function body(){return {contract_version:'2',context_id:ctx.id,customer_id:ctx.customer_id,header:{patient_reference:'Paciente edición SINTÉTICO '+randomUUID()+'',requesting_dentist_id:dentist,dentition:'adulta',received_at:null,requested_due_date:null,instructions:''},tooth_states:[],works:[{client_work_key:randomUUID(),catalog_item_id:item.item_id,catalog_item_version:item.revision,quantity:'1',description:'Descripción SINTÉTICA',instructions:'',urgent:false,requested_due_date:null,lines:[{line_no:1,line_key:randomUUID(),catalog_item_id:item.item_id,catalog_item_version:item.revision,restoration_kind:'definitiva',clinical_data:{},teeth:[{tooth:11,role:'unidad',mouth_order:null}],connectors:[]}]}]};}
before(async()=>{
 await owner.query("INSERT INTO user_grants(id,laboratory_id,user_id,permission,scope)VALUES($1,$2,$3,'catalogo.gestionar','laboratorio')",[randomUUID(),config.labId,USERS.admin]);
 ctx=(await owner.query("SELECT oc.id,cp.customer_id FROM order_contexts oc JOIN customer_profiles cp ON cp.laboratory_id=oc.laboratory_id WHERE oc.laboratory_id=$1 AND oc.user_id=$2 AND oc.kind='lab_staff' AND oc.capture_duty='reception' AND oc.customer_id IS NULL AND cp.code='CLN-001'",[config.labId,USERS.recepcion])).rows[0];assert.ok(ctx);
 dentist=(await owner.query('SELECT dentist_id FROM customer_dentists WHERE laboratory_id=$1 AND customer_id=$2 AND active ORDER BY dentist_id LIMIT 1',[config.labId,ctx.customer_id])).rows[0].dentist_id;
 app=await nuevaApp({dispatcher:false});http=cliente(app);session=await sesion('recepcion');
 const r=await http.post(await sesion('admin'),'/api/v1/captura/catalogo',{item_id:null,expected_revision:null,reason:'Prueba API SINTÉTICA',concept:{category:'fija',display_name:'Corona API SINTÉTICA',unit:'conjunto',details_schema_version:'sin-detalles-v1',synthetic:true,enabled:true,concept_class:'principal',charge_unit:'pieza',material_mode:'incluye_material',restoration_kind:'definitiva',business_days:1,implant_data_policy:null,retention:null,odontogram_symbol:null,odontogram_color:null,allowed_arches:[],double_arch:null,coverages:[],clinical_fields:[],size_axis:null,cut_points:[],separates_extension:null,clasp_includable:null,suggested_proof_codes:[],roles:[{role:'unidad',admits_normal:true,admits_ausente:false,admits_implante:false}],cells:[]}});assert.equal(r.status,201,JSON.stringify(r.body));item=r.body;
});
after(async()=>{if(app)await app.close();await owner.end();});

function editBody(dto){return {contract_version:'2',context_id:ctx.id,customer_id:dto.customer_id,expected_revision:dto.revision,reason:'Corrección SINTÉTICA122',header:{patient_reference:dto.header.patient_reference,requesting_dentist_id:dto.header.requesting_dentist_id,dentition:dto.header.dentition,received_at:dto.header.received_at,requested_due_date:dto.header.requested_due_date,instructions:dto.header.instructions},tooth_states:dto.tooth_states,works:dto.works.map(w=>({client_work_key:w.work_id,work_id:w.work_id,catalog_item_id:w.catalog_item_id,catalog_item_version:w.catalog_item_version,quantity:w.quantity,description:w.description,instructions:w.instructions,urgent:w.urgent,requested_due_date:w.requested_due_date,lines:w.lines}))};}
async function nativeDraft(){const a=await send(path,body());assert.equal(a.status,201,JSON.stringify(a.body));const dto=await get(`${path}/${a.body.order_id}`);assert.equal(dto.status,200);return dto.body;}
test('122 no convierte un borrador privado en edición enviada por rol administrativo',async()=>{
 const dto=await nativeDraft();const r=await send(`${path}/${dto.order_id}/edicion`,{edit:editBody(dto),expected_admin_revision:dto.admin_revision,reenviar:false,quote_reference:null});assert.equal(r.status,409,JSON.stringify(r.body));assert.equal(r.body.code,'TRANSICION_INVALIDA');
 const row=(await owner.query('SELECT revision::text,submitted_at FROM orders WHERE laboratory_id=$1 AND id=$2',[config.labId,dto.order_id])).rows[0];assert.deepEqual(row,{revision:'1',submitted_at:null});
});
test('122 autorización contextual precede DTO inválido y body no contiene importes',async()=>{
 const dto=await nativeDraft(),url=`${path}/${dto.order_id}/edicion`;
 const denied=await http.raw(await sesion('tecnico'),{method:'POST',url,payload:{invalid:true},headers:{'x-order-context':ctx.id,'idempotency-key':randomUUID()}});assert.equal(denied.status,403);
 const e=editBody(dto);e.price='10.00';const r=await send(url,{edit:e,expected_admin_revision:dto.admin_revision});assert.equal(r.status,400);
});
