import {before,after,test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {config,owner,USERS,nuevaApp,cliente,sesion} from './helpers.js';
let app,http,session,ctx,dentist,item;
const path='/api/v1/captura/ordenes';
const send=(url,body,key=randomUUID())=>http.post(session,url,body,{key,extraHeaders:{'x-order-context':ctx.id}});
const get=url=>http.raw(session,{url,headers:{'x-order-context':ctx.id}});
function body(){return {contract_version:'2',context_id:ctx.id,customer_id:ctx.customer_id,header:{patient_reference:'Paciente API SINTÉTICO',requesting_dentist_id:dentist,dentition:'adulta',received_at:null,requested_due_date:null,instructions:''},tooth_states:[],works:[{client_work_key:randomUUID(),catalog_item_id:item.item_id,catalog_item_version:item.revision,quantity:'1',description:'Descripción SINTÉTICA',instructions:'',urgent:false,requested_due_date:null,lines:[{line_no:1,line_key:randomUUID(),catalog_item_id:item.item_id,catalog_item_version:item.revision,restoration_kind:'definitiva',clinical_data:{},teeth:[{tooth:11,role:'unidad',mouth_order:null}],connectors:[]}]}]};}
before(async()=>{
 await owner.query("INSERT INTO user_grants(id,laboratory_id,user_id,permission,scope)VALUES($1,$2,$3,'catalogo.gestionar','laboratorio')",[randomUUID(),config.labId,USERS.admin]);
 ctx=(await owner.query("SELECT oc.id,cp.customer_id FROM order_contexts oc JOIN customer_profiles cp ON cp.laboratory_id=oc.laboratory_id WHERE oc.laboratory_id=$1 AND oc.user_id=$2 AND oc.kind='lab_staff' AND oc.capture_duty='reception' AND oc.customer_id IS NULL AND cp.code='CLN-001'",[config.labId,USERS.recepcion])).rows[0];assert.ok(ctx);
 dentist=(await owner.query('SELECT dentist_id FROM customer_dentists WHERE laboratory_id=$1 AND customer_id=$2 AND active ORDER BY dentist_id LIMIT 1',[config.labId,ctx.customer_id])).rows[0].dentist_id;
 await owner.query("INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,attributes)VALUES($1,$2,'pruebas','plan-sint','Prueba SINTÉTICA',jsonb_build_object('tipos_trabajo',jsonb_build_array('fija')))",[config.labId,randomUUID()]);
 app=await nuevaApp({dispatcher:false});http=cliente(app);session=await sesion('recepcion');
 const r=await http.post(await sesion('admin'),'/api/v1/captura/catalogo',{item_id:null,expected_revision:null,reason:'Prueba API SINTÉTICA',concept:{category:'fija',display_name:'Corona API SINTÉTICA',unit:'conjunto',details_schema_version:'sin-detalles-v1',synthetic:true,enabled:true,concept_class:'principal',charge_unit:'pieza',material_mode:'incluye_material',restoration_kind:'definitiva',business_days:1,implant_data_policy:null,retention:null,odontogram_symbol:null,odontogram_color:null,allowed_arches:[],double_arch:null,coverages:[],clinical_fields:[],size_axis:null,cut_points:[],separates_extension:null,clasp_includable:null,suggested_proof_codes:[],roles:[{role:'unidad',admits_normal:true,admits_ausente:false,admits_implante:false}],cells:[]}});assert.equal(r.status,201,JSON.stringify(r.body));item=r.body;
});
after(async()=>{if(app)await app.close();await owner.end();});
test('CA137: cancelar y agregar plan guardado es atómico y conserva filas/eventos',async()=>{
 const b=body();b.works[0].planned_proofs=[{kind:'catalogo',proof_code:'plan-sint'}];
 const created=await send(path,b);assert.equal(created.status,201,JSON.stringify(created.body));
 const id=created.body.order_id,loaded=(await get(`${path}/${id}`)).body,proof=loaded.works[0].planned_proofs[0];
 b.works[0].work_id=created.body.works[0].work_id;b.expected_revision=created.body.revision;b.reason='Corregir plan SINTÉTICO';
 b.works[0].cancelled_proofs=[{proof_id:proof.id,expected_revision:proof.revision,reason:'Ya no se requiere SINTÉTICA'}];
 b.sent_items=[{kind:'catalogo',item_code:'NO-EXISTE-SINT'}];
 const rejected=await send(`${path}/${id}`,b);assert.ok([409,422].includes(rejected.status));
 assert.equal((await owner.query('SELECT count(*)::int n FROM order_proofs WHERE laboratory_id=$1 AND order_id=$2',[config.labId,id])).rows[0].n,1);
 assert.equal((await owner.query('SELECT count(*)::int n FROM order_proof_events WHERE laboratory_id=$1 AND proof_id=$2',[config.labId,proof.id])).rows[0].n,0);
 delete b.sent_items;const key=randomUUID(),updated=await send(`${path}/${id}`,b,key);assert.equal(updated.status,200,JSON.stringify(updated.body));
 assert.deepEqual((await send(`${path}/${id}`,b,key)).body,updated.body);
 const after=(await get(`${path}/${id}`)).body.works[0].planned_proofs;
 assert.equal(after.length,2);assert.equal(after.find(p=>p.id===proof.id).state,'cancelada');assert.equal(after.filter(p=>p.state==='creada').length,1);
 b.expected_revision=updated.body.revision;const stale=await send(`${path}/${id}`,b);assert.equal(stale.status,409);assert.equal(stale.body.code,'REVISION_CAMBIO');
});
