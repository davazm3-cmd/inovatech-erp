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
 app=await nuevaApp({dispatcher:false});http=cliente(app);session=await sesion('recepcion');
 const r=await http.post(await sesion('admin'),'/api/v1/captura/catalogo',{item_id:null,expected_revision:null,reason:'Prueba API SINTÉTICA',concept:{category:'fija',display_name:'Corona API SINTÉTICA',unit:'conjunto',details_schema_version:'sin-detalles-v1',synthetic:true,enabled:true,concept_class:'principal',charge_unit:'pieza',material_mode:'incluye_material',restoration_kind:'definitiva',business_days:1,implant_data_policy:null,retention:null,odontogram_symbol:null,odontogram_color:null,allowed_arches:[],double_arch:null,coverages:[],clinical_fields:[],size_axis:null,cut_points:[],separates_extension:null,clasp_includable:null,suggested_proof_codes:[],roles:[{role:'unidad',admits_normal:true,admits_ausente:false,admits_implante:false}],cells:[]}});assert.equal(r.status,201,JSON.stringify(r.body));item=r.body;
});
after(async()=>{if(app)await app.close();await owner.end();});

test('R08/R132 conserva elemento histórico inactivo al editar otro campo',async()=>{
 const code='elem-'+randomUUID().slice(0,8),elementId=randomUUID();
 await owner.query("INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,attributes)VALUES($1,$2,'elementos_enviados',$3,'Modelo histórico SINTÉTICO',$4)",[config.labId,elementId,code,JSON.stringify({tipos_trabajo:['fija'],avisar_si_falta_en:[]})]);
 const b=body();b.sent_items=[{kind:'catalogo',item_code:code}];const created=await send(path,b);assert.equal(created.status,201,JSON.stringify(created.body));
 await owner.query('UPDATE tech_catalog_items SET active=false,revision=revision+1 WHERE laboratory_id=$1 AND id=$2',[config.labId,elementId]);
 b.works[0].work_id=created.body.works[0].work_id;b.expected_revision=created.body.revision;b.reason='Cambiar solo instrucción SINTÉTICA';b.header.instructions='Conservar elemento histórico';
 const edit=await send(`${path}/${created.body.order_id}`,b);assert.equal(edit.status,200,JSON.stringify(edit.body));
 const rows=(await owner.query('SELECT header_revision::text,label,item_code FROM order_sent_items WHERE laboratory_id=$1 AND order_id=$2 ORDER BY header_revision',[config.labId,created.body.order_id])).rows;
 assert.deepEqual(rows,[{header_revision:'1',label:'Modelo histórico SINTÉTICO',item_code:code},{header_revision:'2',label:'Modelo histórico SINTÉTICO',item_code:code}]);
 const unrelated=body();unrelated.sent_items=[{kind:'catalogo',item_code:code}];const rejected=await send(path,unrelated);assert.ok([409,422].includes(rejected.status),JSON.stringify(rejected.body));
});
