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
 await owner.query("INSERT INTO user_grants(id,laboratory_id,user_id,permission,scope)VALUES($1,$2,$3,'ordenes.gestionar','laboratorio')ON CONFLICT DO NOTHING",[randomUUID(),config.labId,USERS.recepcion]);
 for(const key of ['motivos_cancelacion','motivos_correccion_estado'])await owner.query("INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,attributes)VALUES($1,$2,$3,'prueba119','Motivo SINTÉTICO119',$4)ON CONFLICT(laboratory_id,catalog_key,code)DO NOTHING",[config.labId,randomUUID(),key,JSON.stringify(key==='motivos_cancelacion'?{exige_orden_relacionada:false}:{})]);
 ctx=(await owner.query("SELECT oc.id,cp.customer_id FROM order_contexts oc JOIN customer_profiles cp ON cp.laboratory_id=oc.laboratory_id WHERE oc.laboratory_id=$1 AND oc.user_id=$2 AND oc.kind='lab_staff' AND oc.capture_duty='reception' AND oc.customer_id IS NULL AND cp.code='CLN-001'",[config.labId,USERS.recepcion])).rows[0];assert.ok(ctx);
 dentist=(await owner.query('SELECT dentist_id FROM customer_dentists WHERE laboratory_id=$1 AND customer_id=$2 AND active ORDER BY dentist_id LIMIT 1',[config.labId,ctx.customer_id])).rows[0].dentist_id;
 app=await nuevaApp({dispatcher:false});http=cliente(app);session=await sesion('recepcion');
 const r=await http.post(await sesion('admin'),'/api/v1/captura/catalogo',{item_id:null,expected_revision:null,reason:'Prueba API SINTÉTICA',concept:{category:'fija',display_name:'Corona API SINTÉTICA',unit:'conjunto',details_schema_version:'sin-detalles-v1',synthetic:true,enabled:true,concept_class:'principal',charge_unit:'pieza',material_mode:'incluye_material',restoration_kind:'definitiva',business_days:1,implant_data_policy:null,retention:null,odontogram_symbol:null,odontogram_color:null,allowed_arches:[],double_arch:null,coverages:[],clinical_fields:[],size_axis:null,cut_points:[],separates_extension:null,clasp_includable:null,suggested_proof_codes:[],roles:[{role:'unidad',admits_normal:true,admits_ausente:false,admits_implante:false}],cells:[]}});assert.equal(r.status,201,JSON.stringify(r.body));item=r.body;
});
after(async()=>{if(app)await app.close();await owner.end();});

async function draft(){const b=body();b.works.push({...structuredClone(b.works[0]),client_work_key:randomUUID(),lines:[{...structuredClone(b.works[0].lines[0]),line_key:randomUUID(),teeth:[{tooth:12,role:'unidad',mouth_order:null}]}]});const r=await send(path,b);assert.equal(r.status,201,JSON.stringify(r.body));return r.body;}
function command(a,revision=a.revision){return {context_id:ctx.id,expected_revision:'1',expected_order_revision:revision,expected_work_revision:'1',reason_code:'prueba119',reason:'Motivo de ensayo SINTÉTICO'};}
test('R192/R198: retiro y restauración conservan versiones, historia, replay y CAS',async()=>{
 const a=await draft(),work=a.works[0].work_id,url=`${path}/${a.order_id}/trabajos/${work}`,key=randomUUID();
 const retired=await send(`${url}/retiro`,command(a),key);assert.equal(retired.status,200,JSON.stringify(retired.body));assert.equal(retired.body.revision,'2');assert.deepEqual((await send(`${url}/retiro`,command(a),key)).body,retired.body);
 const row=(await owner.query('SELECT retired_at,work_revision::text FROM works WHERE laboratory_id=$1 AND id=$2',[config.labId,work])).rows[0];assert.ok(row.retired_at);assert.equal(row.work_revision,'1');
 const restored=await send(`${url}/restauracion`,command(a,'2'));assert.equal(restored.status,200,JSON.stringify(restored.body));assert.equal(restored.body.revision,'3');
 const records=(await owner.query('SELECT kind FROM order_state_changes WHERE laboratory_id=$1 AND order_id=$2 AND work_id=$3 ORDER BY at,id',[config.labId,a.order_id,work])).rows.map(x=>x.kind);assert.deepEqual(records,['retiro_trabajo','restauracion_trabajo']);
 const versions=(await owner.query('SELECT count(*)::int n FROM work_versions WHERE laboratory_id=$1 AND work_id=$2',[config.labId,work])).rows[0].n;assert.equal(versions,1);
 const stale=await send(`${url}/retiro`,command(a,'2'));assert.equal(stale.status,409);assert.equal(stale.body.code,'REVISION_CAMBIO');
});
test('No retirar el último trabajo ni restaurar uno vigente; rechazo atómico',async()=>{
 const a=await draft(),w=a.works;assert.equal((await send(`${path}/${a.order_id}/trabajos/${w[0].work_id}/restauracion`,command(a))).status,409);
 assert.equal((await send(`${path}/${a.order_id}/trabajos/${w[0].work_id}/retiro`,command(a))).status,200);
 const last=await send(`${path}/${a.order_id}/trabajos/${w[1].work_id}/retiro`,command(a,'2'));assert.equal(last.status,409);assert.equal(last.body.code,'TRANSICION_INVALIDA');
 const row=(await owner.query('SELECT revision::text FROM orders WHERE laboratory_id=$1 AND id=$2',[config.labId,a.order_id])).rows[0];assert.equal(row.revision,'2');
});
test('Motivo obligatorio, permiso antes DTO y trabajo de otra orden',async()=>{
 const a=await draft(),b=await draft(),url=`${path}/${a.order_id}/trabajos/${a.works[0].work_id}/retiro`,payload=command(a);
 assert.equal((await send(url,{...payload,reason:''})).status,400);
 assert.equal((await send(`${path}/${a.order_id}/trabajos/${b.works[0].work_id}/retiro`,payload)).status,404);
 const r=await http.raw(await sesion('tecnico'),{method:'POST',url,payload:{invalid:true},headers:{'x-order-context':ctx.id,'idempotency-key':randomUUID()}});assert.equal(r.status,403);
});
