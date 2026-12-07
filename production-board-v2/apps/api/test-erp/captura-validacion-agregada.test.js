import {before,after,test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {config,owner,USERS,nuevaApp,cliente,sesion} from './helpers.js';
let app,http,admin,staff,clinicAdmin,staffContext,adminContext,customer,dentist,item;
before(async()=>{
 app=await nuevaApp({dispatcher:false});http=cliente(app);admin=await sesion('admin');staff=await sesion('tecnico');clinicAdmin=await sesion('logistica');
 const source=(await owner.query("SELECT cd.customer_id,cd.dentist_id FROM customer_dentists cd JOIN customer_profiles cp USING(laboratory_id,customer_id)WHERE cd.laboratory_id=$1 AND cp.code='CLN-001' AND cd.active LIMIT 1",[config.labId])).rows[0];customer=source.customer_id;dentist=source.dentist_id;
 staffContext=randomUUID();adminContext=randomUUID();item=randomUUID();
 await owner.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id)VALUES($1,$2,$3,'clinic_staff',$4),($1,$5,$6,'clinic_admin',$4)",[config.labId,staffContext,USERS.tecnico,customer,adminContext,USERS.logistica]);
 for(const ctx of[staffContext,adminContext])for(const p of(ctx===adminContext?['orders.read']:['orders.read','orders.create']))await owner.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,$3)',[config.labId,ctx,p]);
 const revision=(await owner.query('SELECT revision::text FROM customer_portal_settings WHERE laboratory_id=$1 AND customer_id=$2',[config.labId,customer])).rows[0]?.revision??'0';
 const policy=await http.post(admin,`/api/v1/captura/clientes/${customer}/politicas`,{who_creates_orders:'ambos',visibility:['ordenes'],branch_required:false,expected_revision:revision,reason:'Política SINTÉTICA de CA218'});
 assert.equal(policy.status,200,JSON.stringify(policy.body));
 await owner.query("INSERT INTO user_grants(id,laboratory_id,user_id,permission,scope)VALUES($1,$2,$3,'catalogo.gestionar','laboratorio')",[randomUUID(),config.labId,USERS.admin]);
 const r=await http.post(await sesion('admin'),'/api/v1/captura/catalogo',{item_id:null,expected_revision:null,reason:'Prueba API SINTÉTICA',concept:{category:'removible',display_name:'Prótesis total API SINTÉTICA CA218',unit:'conjunto',details_schema_version:'sin-detalles-v1',synthetic:true,enabled:true,concept_class:'principal',charge_unit:'arcada',material_mode:'incluye_material',restoration_kind:'no_aplica',business_days:1,implant_data_policy:null,retention:null,odontogram_symbol:null,odontogram_color:null,clinical_fields:[],size_axis:'sin_tamano',removable_clinical_mode:'total',cut_points:[],separates_extension:null,clasp_includable:null,suggested_proof_codes:[],roles:[],cells:[]}});assert.equal(r.status,201,JSON.stringify(r.body));item=r.body.item_id;
});
after(async()=>{if(app)await app.close();await owner.end();});
function body(){return {contract_version:'2',context_id:staffContext,customer_id:customer,header:{patient_reference:'Paciente SINTÉTICO CA218',requesting_dentist_id:dentist,dentition:'adulta',received_at:null,requested_due_date:null,instructions:null},sent_items:[],tooth_states:[],works:[{client_work_key:randomUUID(),catalog_item_id:item,catalog_item_version:'1',quantity:'1',urgent:false,lines:[{line_no:1,line_key:randomUUID(),catalog_item_id:item,catalog_item_version:'1',arch:'superior',teeth:[],connectors:[]}]}]};}
async function counts(){return (await owner.query('SELECT (SELECT count(*) FROM orders WHERE laboratory_id=$1)::text orders,(SELECT count(*) FROM order_header_versions WHERE laboratory_id=$1)::text headers,(SELECT count(*) FROM work_versions WHERE laboratory_id=$1)::text works,(SELECT count(*) FROM audit_entries WHERE laboratory_id=$1)::text audit',[config.labId])).rows[0];}
test('CA218 API: paciente vacío,dientes de dos arcadas en una prótesis y recargo portal regresan juntos sin eco ni escritura/replay',async()=>{
 const b=body();b.header.patient_reference='   ';b.works[0].lines[0].teeth=[{tooth:16,role:'diente_repuesto'},{tooth:36,role:'diente_repuesto'}];b.works[0].urgencia_pct='30';const before=await counts(),key=randomUUID();const r=await http.post(staff,'/api/v1/captura/ordenes',b,{key,extraHeaders:{'x-order-context':staffContext}});assert.equal(r.status,400,JSON.stringify(r.body));assert.equal(r.body.code,'DATOS_INVALIDOS');assert.equal(r.body.field_errors.length+r.body.work_errors.length,3);assert.ok(r.body.field_errors.some(x=>x.campo==='header.patient_reference'&&x.codigo==='CAMPO_OBLIGATORIO'));assert.ok(r.body.work_errors.some(x=>x.campo==='works[0].urgencia_pct'&&x.codigo==='CAMPO_NO_PERMITIDO'&&x.trabajo===1));assert.ok(r.body.work_errors.some(x=>x.codigo==='DIENTE_DE_OTRA_ARCADA'&&x.trabajo===1));assert.ok(!r.body.message.startsWith('DATOS_INVALIDOS'));assert.ok(!JSON.stringify(r.body).includes('Paciente SINTÉTICO'));assert.deepEqual(await counts(),before);assert.deepEqual((await http.post(staff,'/api/v1/captura/ordenes',b,{key,extraHeaders:{'x-order-context':staffContext}})).body,r.body);
});
test('CA218 prioridad403 contexto sin create sobre cuerpo inválido; datos clínicos malformados nunca se evalúan ni guardan',async()=>{
 const b=body();b.context_id=adminContext;b.header.patient_reference='';b.works[0].lines='NO ES GRAFO';const before=await counts();const denied=await http.post(clinicAdmin,'/api/v1/captura/ordenes',b,{extraHeaders:{'x-order-context':adminContext}});assert.equal(denied.status,403,JSON.stringify(denied.body));assert.ok(!denied.body.field_errors);assert.deepEqual(await counts(),before);
 b.context_id=staffContext;const invalid=await http.post(staff,'/api/v1/captura/ordenes',b,{extraHeaders:{'x-order-context':staffContext}});assert.equal(invalid.status,400,JSON.stringify(invalid.body));assert.equal(invalid.body.code,'DATOS_INVALIDOS');assert.deepEqual(await counts(),before);
});
test('CA218 solicitud válida conserva contrato cerrado/defaults y guarda guarda sin inventar recargo',async()=>{
 const b=body(),r=await http.post(staff,'/api/v1/captura/ordenes',b,{extraHeaders:{'x-order-context':staffContext}});assert.equal(r.status,201,JSON.stringify(r.body));const d=await http.raw(staff,{url:`/api/v1/captura/ordenes/${r.body.order_id}`,headers:{'x-order-context':staffContext}});assert.equal(d.status,200,JSON.stringify(d.body));assert.equal(d.body.header.patient_reference,b.header.patient_reference);assert.equal(d.body.works[0].urgent,false);
});
test('CA221: solo espacios es obligatorio; bordes se quitan sin colapsar espacios interiores',async()=>{
 const blank=body();blank.header.patient_reference='   ';
 const before=await counts(),rejected=await http.post(staff,'/api/v1/captura/ordenes',blank,{extraHeaders:{'x-order-context':staffContext}});
 assert.equal(rejected.status,400,JSON.stringify(rejected.body));
 assert.ok(rejected.body.field_errors.some(e=>e.campo==='header.patient_reference'&&e.codigo==='CAMPO_OBLIGATORIO'));
 assert.deepEqual(await counts(),before,'un paciente vacío no escribe orden ni versiones');
 const valid=body();valid.header.patient_reference='  Ana  López  ';
 const created=await http.post(staff,'/api/v1/captura/ordenes',valid,{extraHeaders:{'x-order-context':staffContext}});assert.equal(created.status,201,JSON.stringify(created.body));
 const read=await http.raw(staff,{url:`/api/v1/captura/ordenes/${created.body.order_id}`,headers:{'x-order-context':staffContext}});
 assert.equal(read.status,200,JSON.stringify(read.body));assert.equal(read.body.header.patient_reference,'Ana  López');
 const persisted=(await owner.query('SELECT patient_reference FROM order_header_versions WHERE laboratory_id=$1 AND order_id=$2 AND header_revision=1',[config.labId,created.body.order_id])).rows[0];
 assert.equal(persisted.patient_reference,'Ana  López');
});
test('Alta 2026-12-06: el portal no manda prioridad ni nota interna (403 sin escribir) y no ve la prioridad de la orden',async()=>{
 for(const extra of[{priority:'alta'},{internal_note:'Nota del portal SINTÉTICA'}]){
  const before=await counts(),r=await http.post(staff,'/api/v1/captura/ordenes',{...body(),...extra},{extraHeaders:{'x-order-context':staffContext}});
  assert.equal(r.status,403,JSON.stringify(r.body));assert.deepEqual(await counts(),before);
 }
 const r=await http.post(staff,'/api/v1/captura/ordenes',body(),{extraHeaders:{'x-order-context':staffContext}});assert.equal(r.status,201,JSON.stringify(r.body));
 const d=await http.raw(staff,{url:`/api/v1/captura/ordenes/${r.body.order_id}`,headers:{'x-order-context':staffContext}});
 assert.equal(d.status,200,JSON.stringify(d.body));assert.equal(Object.hasOwn(d.body.cycle,'priority'),false);
});
