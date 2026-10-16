import {before,after,test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {config,owner,USERS,nuevaApp,cliente,sesion} from './helpers.js';
let app,http,session,ctx,dentist,item,otherSession,otherCtx,ownDentist;
const path='/api/v1/captura/ordenes';
const send=(url,body,key=randomUUID())=>http.post(session,url,body,{key,extraHeaders:{'x-order-context':ctx.id}});
function body(){return {contract_version:'2',context_id:ctx.id,customer_id:ctx.customer_id,header:{patient_reference:'Paciente API SINTÉTICO',requesting_dentist_id:dentist,dentition:'adulta',received_at:null,requested_due_date:null,instructions:''},tooth_states:[],works:[{client_work_key:randomUUID(),catalog_item_id:item.item_id,catalog_item_version:item.revision,quantity:'1',description:'Descripción SINTÉTICA',instructions:'',urgent:false,requested_due_date:null,lines:[{line_no:1,line_key:randomUUID(),catalog_item_id:item.item_id,catalog_item_version:item.revision,restoration_kind:'definitiva',clinical_data:{},teeth:[{tooth:11,role:'unidad',mouth_order:null}],connectors:[]}]}]};}
before(async()=>{
 await owner.query("INSERT INTO user_grants(id,laboratory_id,user_id,permission,scope)VALUES($1,$2,$3,'catalogo.gestionar','laboratorio')",[randomUUID(),config.labId,USERS.admin]);
 ctx=(await owner.query("SELECT oc.id,cp.customer_id FROM order_contexts oc JOIN customer_profiles cp ON cp.laboratory_id=oc.laboratory_id WHERE oc.laboratory_id=$1 AND oc.user_id=$2 AND oc.kind='lab_staff' AND oc.capture_duty='reception' AND oc.customer_id IS NULL AND cp.code='CLN-001'",[config.labId,USERS.recepcion])).rows[0];assert.ok(ctx);
 dentist=(await owner.query('SELECT dentist_id FROM customer_dentists WHERE laboratory_id=$1 AND customer_id=$2 AND active ORDER BY dentist_id LIMIT 1',[config.labId,ctx.customer_id])).rows[0].dentist_id;
 otherCtx={id:randomUUID(),customer_id:ctx.customer_id};
 await owner.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,capture_duty)VALUES($1,$2,$3,'lab_staff',$4,'reception')",[config.labId,otherCtx.id,USERS.admin,ctx.customer_id]);
 for(const permission of ['orders.read','orders.create'])await owner.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,$3)',[config.labId,otherCtx.id,permission]);
 otherSession=await sesion('admin');
 app=await nuevaApp({dispatcher:false});http=cliente(app);session=await sesion('recepcion');
 const r=await http.post(await sesion('admin'),'/api/v1/captura/catalogo',{item_id:null,expected_revision:null,reason:'Prueba API SINTÉTICA',concept:{category:'fija',display_name:'Corona MIXTO SINTÉTICA126',unit:'conjunto',details_schema_version:'sin-detalles-v1',synthetic:true,enabled:true,concept_class:'principal',charge_unit:'pieza',material_mode:'incluye_material',restoration_kind:'definitiva',business_days:1,implant_data_policy:null,retention:null,odontogram_symbol:null,odontogram_color:null,allowed_arches:[],double_arch:null,coverages:[],clinical_fields:[],size_axis:null,cut_points:[],separates_extension:null,clasp_includable:null,suggested_proof_codes:[],roles:[{role:'unidad',admits_normal:true,admits_ausente:false,admits_implante:false}],cells:[]}});assert.equal(r.status,201,JSON.stringify(r.body));item=r.body;
 ownDentist=randomUUID();await owner.query("INSERT INTO dentists(laboratory_id,id,display_name)VALUES($1,$2,'Dentista duplicados MIXTO SINTÉTICO126')",[config.labId,ownDentist]);await owner.query('INSERT INTO customer_dentists(laboratory_id,customer_id,dentist_id)VALUES($1,$2,$3)',[config.labId,ctx.customer_id,ownDentist]);
});
after(async()=>{if(app)await app.close();await owner.end();});

const request=(s,c,url,b,key=randomUUID())=>http.post(s,url,b,{key,extraHeaders:{'x-order-context':c.id}});
async function policy(){
 const revision=BigInt((await owner.query("SELECT max(revision)::text rev FROM settings_versions WHERE laboratory_id=$1 AND scope='ordenes.duplicados'",[config.labId])).rows[0].rev??'0')+1n,key=randomUUID();
 await owner.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash,status,http_status,result)VALUES($1,$2,$3,'guardarConfiguracion','SINTETICO','confirmed',200,'{}')",[config.labId,USERS.admin,key]);
 await owner.query("INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason)VALUES($1,'ordenes.duplicados',$2,$3,$4,$5,'Ventana SINTÉTICA para prueba')",[config.labId,revision,{valor:72,unidad:'horas'},USERS.admin,key]);
 await owner.query("INSERT INTO settings_current(laboratory_id,scope,revision)VALUES($1,'ordenes.duplicados',$2)ON CONFLICT(laboratory_id,scope)DO UPDATE SET revision=excluded.revision",[config.labId,revision.toString()]);
}
async function draft(s,c,patient,tooth=11){const b=body();b.context_id=c.id;b.customer_id=c.customer_id;b.header.patient_reference=patient;b.works[0].lines[0].teeth[0].tooth=tooth;
 const r=await request(s,c,path,b);assert.equal(r.status,201,JSON.stringify(r.body));
 const scan=await request(s,c,`${path}/${r.body.order_id}/escaneos`,{context_id:c.id,url:'https://example.com/escaneo-sintetico',replaces_link_id:null});assert.equal(scan.status,201,JSON.stringify(scan.body));return {...r.body,scan_link_ids:[scan.body.link_id]};
}
const submit=(s,c,d,key=randomUUID())=>request(s,c,`${path}/${d.order_id}/enviar`,{context_id:c.id,expected_revision:d.revision,attachment_ids:[],scan_link_ids:d.scan_link_ids},key);
async function events(id){return(await owner.query("SELECT count(*)::int n FROM order_events WHERE laboratory_id=$1 AND order_id=$2 AND type='duplicado_bloqueado'",[config.labId,id])).rows[0].n;}

async function ownDraft(s,c,patient){const b=body();b.context_id=c.id;b.customer_id=c.customer_id;b.header.requesting_dentist_id=ownDentist;b.header.patient_reference=patient;const r=await request(s,c,path,b);assert.equal(r.status,201,JSON.stringify(r.body));const scan=await request(s,c,`${path}/${r.body.order_id}/escaneos`,{context_id:c.id,url:'https://example.com/rr-sintetico',replaces_link_id:null});assert.equal(scan.status,201,JSON.stringify(scan.body));return {...r.body,scan_link_ids:[scan.body.link_id]};}
async function portalContextFor(customerId){const c={id:randomUUID(),customer_id:customerId};await owner.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id)VALUES($1,$2,$3,'clinic_staff',$4)",[config.labId,c.id,USERS.admin,customerId]);for(const p of['orders.read','orders.create'])await owner.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,$3)',[config.labId,c.id,p]);const rev=(await owner.query('SELECT revision::text FROM customer_portal_settings WHERE laboratory_id=$1 AND customer_id=$2',[config.labId,customerId])).rows[0]?.revision??'0';const configured=await http.post(otherSession,`/api/v1/captura/clientes/${customerId}/politicas`,{who_creates_orders:'ambos',clinic_approves_orders:false,visibility:['ordenes'],budget_visibility:'todos',budget_user_id:null,branch_required:false,expected_revision:rev,reason:'Portal MIXTO SINTÉTICO126'});assert.equal(configured.status,200,JSON.stringify(configured.body));return c;}
test('CA223: portal sin ventana configurada recibe un rechazo genérico sin identidad ajena',async()=>{
 const pc=await portalContextFor(ctx.customer_id),d=await ownDraft(otherSession,pc,'Sin ventana SINTÉTICO '+randomUUID()),r=await submit(otherSession,pc,d);
 assert.equal(r.status,409,JSON.stringify(r.body));assert.equal(r.body.code,'CONFIGURACION_PENDIENTE');assert.equal(r.body.message,'El laboratorio aún no termina de configurar esta función. Comuníquese con el laboratorio.');
 for(const secret of [config.labId,ctx.customer_id,ownDentist])assert.ok(!JSON.stringify(r.body).includes(secret));
 assert.equal((await owner.query('SELECT submitted_at FROM orders WHERE laboratory_id=$1 AND id=$2',[config.labId,d.order_id])).rows[0].submitted_at,null);
});
test('V221 contexto portal vence rol laboratorio heredado en proyección duplicado visible',async()=>{
 await policy();const patient='Mixto V221 SINTÉTICO '+randomUUID(),original=await ownDraft(session,ctx,patient);assert.equal((await submit(session,ctx,original)).status,200);
 const pc=await portalContextFor(ctx.customer_id),d=await ownDraft(otherSession,pc,patient),key=randomUUID(),r=await submit(otherSession,pc,d,key);assert.equal(r.status,409,JSON.stringify(r.body));assert.equal(r.body.code,'DUPLICADO');assert.match(r.body.message,/No se puede enviar: ya tiene el pedido/);assert.equal(r.body.duplicate.outside_scope,false);assert.equal(r.body.duplicate.visible.length,1);const projection=r.body.duplicate.visible[0];assert.equal(projection.order_id,original.order_id);assert.equal(projection.patient_reference,patient);assert.ok(!('captured_by_name'in projection));assert.ok(!('channel'in projection));assert.equal(projection.can_repeat,false);assert.deepEqual((await submit(otherSession,pc,d,key)).body,r.body);
});
test('V222 contexto portal de actor con rol lab no revela candidato fuera de clínica',async()=>{
 await policy();const patient='Mixto fuera SINTÉTICO '+randomUUID(),original=await ownDraft(session,ctx,patient);assert.equal((await submit(session,ctx,original)).status,200);
 const target=(await owner.query("SELECT cp.customer_id FROM customer_profiles cp JOIN customers c ON(c.laboratory_id,c.id)=(cp.laboratory_id,cp.customer_id)WHERE cp.laboratory_id=$1 AND cp.customer_id<>$2 AND c.kind='clinic'AND c.active LIMIT 1",[config.labId,ctx.customer_id])).rows[0];assert.ok(target);
 await owner.query('UPDATE customer_dentists SET active=false WHERE laboratory_id=$1 AND customer_id=$2 AND dentist_id=$3',[config.labId,ctx.customer_id,ownDentist]);await owner.query('INSERT INTO customer_dentists(laboratory_id,customer_id,dentist_id)VALUES($1,$2,$3)',[config.labId,target.customer_id,ownDentist]);
 try{const pc=await portalContextFor(target.customer_id),d=await ownDraft(otherSession,pc,patient),r=await submit(otherSession,pc,d);assert.equal(r.status,409,JSON.stringify(r.body));assert.equal(r.body.code,'DUPLICADO');assert.equal(r.body.duplicate.outside_scope,true);assert.deepEqual(r.body.duplicate.visible,[]);for(const secret of[original.order_id,ctx.customer_id,ownDentist,patient])assert.ok(!JSON.stringify(r.body).includes(secret));assert.ok(!('captured_by_name'in r.body));assert.ok(!('channel'in r.body));}
 finally{await owner.query('UPDATE customer_dentists SET active=false WHERE laboratory_id=$1 AND customer_id=$2 AND dentist_id=$3',[config.labId,target.customer_id,ownDentist]);await owner.query('UPDATE customer_dentists SET active=true WHERE laboratory_id=$1 AND customer_id=$2 AND dentist_id=$3',[config.labId,ctx.customer_id,ownDentist]);}
});
