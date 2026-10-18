import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner,config,USERS,sesion,nuevaApp,cliente} from './helpers.js';
import {autorizarActorCaptura} from '../src/customer-access.js';
import {authFor} from '../src/security.js';

let app,http,admin,reception,receptionAuth,customer,dentist,branch,context,item;
const path='/api/v1/captura/ordenes';
const selected=()=>({context_id:context,customer_id:customer,requesting_dentist_id:dentist});
const order=()=>({contract_version:'2',context_id:context,customer_id:customer,
 header:{patient_reference:'Paciente CA033 SINTÉTICO',requesting_dentist_id:dentist,dentition:'adulta',received_at:null,requested_due_date:null,instructions:''},
 tooth_states:[],works:[{client_work_key:randomUUID(),catalog_item_id:item.item_id,catalog_item_version:item.revision,
  quantity:'1',description:'Trabajo CA033 SINTÉTICO',instructions:'',urgent:false,requested_due_date:null,
  lines:[{line_no:1,line_key:randomUUID(),catalog_item_id:item.item_id,catalog_item_version:item.revision,
   restoration_kind:'definitiva',clinical_data:{},teeth:[{tooth:11,role:'unidad',mouth_order:null}],connectors:[]}]}]});
const send=body=>http.post(reception,path,body,{extraHeaders:{'x-order-context':context}});
const counts=async()=>{
 const rows=(await owner.query('SELECT count(*)::int AS n FROM orders WHERE laboratory_id=$1',[config.labId])).rows;
 return rows[0].n;
};
const policy=async branch_required=>{
 const current=(await owner.query('SELECT revision::text AS revision FROM customer_portal_settings WHERE laboratory_id=$1 AND customer_id=$2',[config.labId,customer])).rows[0];
 const result=await http.post(admin,`/api/v1/captura/clientes/${customer}/politicas`,{
  who_creates_orders:'ambos',clinic_approves_orders:false,visibility:['ordenes'],budget_visibility:'todos',budget_user_id:null,
  branch_required,expected_revision:current?.revision??'0',reason:'Política CA033 SINTÉTICA'});
 assert.equal(result.status,200,JSON.stringify(result.body));
};
const setBranch=async active=>{
 const current=(await owner.query('SELECT revision::text AS revision FROM customer_branches WHERE laboratory_id=$1 AND id=$2',
 [config.labId,branch])).rows[0];
 const result=await http.post(admin,`/api/v1/captura/clientes/${customer}/sucursales`,{
  branch_id:branch,name:'Sucursal CA033 SINTÉTICA',address:null,phone:null,email:null,active,
  expected_revision:current.revision,reason:'Estado sucursal CA033 SINTÉTICA'});
 assert.equal(result.status,200,JSON.stringify(result.body));
};

before(async()=>{
 await owner.query("INSERT INTO user_grants(id,laboratory_id,user_id,permission,scope)VALUES($1,$2,$3,'catalogo.gestionar','laboratorio')",
 [randomUUID(),config.labId,USERS.admin]);
 const source=(await owner.query(`SELECT cd.customer_id,cd.dentist_id FROM customer_dentists cd
 JOIN customer_profiles cp ON(cp.laboratory_id,cp.customer_id)=(cd.laboratory_id,cd.customer_id)
 WHERE cd.laboratory_id=$1 AND cp.code='CLN-001' AND cd.active ORDER BY cd.dentist_id LIMIT 1`,[config.labId])).rows[0];
 assert.ok(source,'clínica y dentista sintéticos');customer=source.customer_id;dentist=source.dentist_id;
 context=(await owner.query(`SELECT id FROM order_contexts WHERE laboratory_id=$1 AND user_id=$2
 AND kind='lab_staff' AND customer_id IS NULL AND capture_duty='reception' AND active ORDER BY id LIMIT 1`,
 [config.labId,USERS.recepcion])).rows[0]?.id;
 assert.ok(context,'recepción sintética explícita');
 app=await nuevaApp({dispatcher:false});http=cliente(app);admin=await sesion('admin');reception=await sesion('recepcion');
 receptionAuth=await authFor(owner,config,reception.token);
 const made=await http.post(admin,`/api/v1/captura/clientes/${customer}/sucursales`,{
  name:'Sucursal CA033 SINTÉTICA',address:null,phone:null,email:null,active:true,expected_revision:'0',reason:'Sucursal CA033 SINTÉTICA'});
 assert.equal(made.status,200,JSON.stringify(made.body));branch=made.body.branch_id;
 await policy(true);
 const concept=await http.post(admin,'/api/v1/captura/catalogo',{item_id:null,expected_revision:null,
  reason:'Concepto CA033 SINTÉTICO',concept:{category:'fija',display_name:'Corona CA033 SINTÉTICA',unit:'conjunto',
   details_schema_version:'sin-detalles-v1',synthetic:true,enabled:true,concept_class:'principal',charge_unit:'pieza',
   material_mode:'incluye_material',restoration_kind:'definitiva',business_days:1,implant_data_policy:null,
   retention:null,odontogram_symbol:null,odontogram_color:null,allowed_arches:[],double_arch:null,coverages:[],
   clinical_fields:[],size_axis:null,cut_points:[],separates_extension:null,clasp_includable:null,
   suggested_proof_codes:[],roles:[{role:'unidad',admits_normal:true,admits_ausente:false,admits_implante:false}],cells:[]}});
 assert.equal(concept.status,201,JSON.stringify(concept.body));item=concept.body;
});
after(async()=>{await app?.close();await owner.end();});

test('CA-033: la política obligatoria rechaza dentista sin sucursal sin crear orden',async()=>{
 const beforeCount=await counts();
 const result=await send(order());
 assert.equal(result.status,409,JSON.stringify(result.body));
 assert.equal(result.body.code,'CONFIGURACION_PENDIENTE');
 assert.equal(result.body.subcode,'SUCURSAL_PENDIENTE');
 assert.equal(await counts(),beforeCount);
});

test('CA-033: la sucursal activa se copia del vínculo y una enviada por navegador se rechaza',async()=>{
 const linked=await http.post(admin,`/api/v1/captura/clientes/${customer}/dentistas/sucursal`,{
  dentist_id:dentist,branch_id:branch,reason:'Vínculo CA033 SINTÉTICO'});
 assert.equal(linked.status,200,JSON.stringify(linked.body));
 const resolved=await autorizarActorCaptura(owner,config,receptionAuth,selected());
 assert.equal(resolved.customer_branch_id,branch);
 const created=await send(order());assert.equal(created.status,201,JSON.stringify(created.body));
 const saved=(await owner.query(`SELECT h.customer_branch_id FROM order_header_versions h
  WHERE h.laboratory_id=$1 AND h.order_id=$2`,[config.labId,created.body.order_id])).rows[0];
 assert.equal(saved.customer_branch_id,branch);
 const beforeCount=await counts(),body=order();body.header.customer_branch_id=branch;
 const denied=await send(body);
 assert.equal(denied.status,400,JSON.stringify(denied.body));
 assert.equal(denied.body.code,'DATOS_INVALIDOS');
 assert.ok(denied.body.field_errors.some(e=>e.campo==='header.customer_branch_id'&&e.codigo==='CAMPO_NO_PERMITIDO'));
 assert.equal(await counts(),beforeCount);
});

test('CA-033: una sucursal desactivada devuelve 422 SUCURSAL_INVALIDA sin crear orden',async()=>{
 await setBranch(false);
 const beforeCount=await counts(),result=await send(order());
 assert.equal(result.status,422,JSON.stringify(result.body));
 assert.equal(result.body.code,'SUCURSAL_INVALIDA');
 assert.equal(await counts(),beforeCount);
});

test('CA-033: una clínica con sucursal y política aún sin decidir devuelve 409 sin crear orden',async()=>{
 await setBranch(true);
 await owner.query('UPDATE customer_dentists SET customer_branch_id=NULL WHERE laboratory_id=$1 AND customer_id=$2 AND dentist_id=$3',
 [config.labId,customer,dentist]);
 await owner.query('UPDATE customer_profiles SET branch_required=NULL,revision=revision+1 WHERE laboratory_id=$1 AND customer_id=$2',[config.labId,customer]);
 const beforeCount=await counts(),result=await send(order());
 assert.equal(result.status,409,JSON.stringify(result.body));
 assert.equal(result.body.code,'CONFIGURACION_PENDIENTE');
 assert.equal(await counts(),beforeCount);
});
