import {before,after,test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {config,owner,USERS,nuevaApp,cliente,sesion} from './helpers.js';
let app,http,session,ctx,dentist,item,otherSession,otherCtx;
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
 const r=await http.post(await sesion('admin'),'/api/v1/captura/catalogo',{item_id:null,expected_revision:null,reason:'Prueba API SINTÉTICA',concept:{category:'fija',display_name:'Corona API SINTÉTICA',unit:'conjunto',details_schema_version:'sin-detalles-v1',synthetic:true,enabled:true,concept_class:'principal',charge_unit:'pieza',material_mode:'incluye_material',restoration_kind:'definitiva',business_days:1,implant_data_policy:null,retention:null,odontogram_symbol:null,odontogram_color:null,allowed_arches:[],double_arch:null,coverages:[],clinical_fields:[],size_axis:null,cut_points:[],separates_extension:null,clasp_includable:null,suggested_proof_codes:[],roles:[{role:'unidad',admits_normal:true,admits_ausente:false,admits_implante:false}],cells:[]}});assert.equal(r.status,201,JSON.stringify(r.body));item=r.body;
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
 const scan=await request(s,c,`${path}/${r.body.order_id}/escaneos`,{context_id:c.id,url:'https://example.com/escaneo-sintetico',replaces_link_id:null});assert.equal(scan.status,201,JSON.stringify(scan.body));return r.body;
}
const submit=async(s,c,d,key=randomUUID())=>{
 const links=(await owner.query(`SELECT l.id FROM order_scan_links l WHERE l.laboratory_id=$1 AND l.order_id=$2 AND l.withdrawn_at IS NULL
  AND NOT EXISTS(SELECT 1 FROM order_scan_links newer WHERE newer.laboratory_id=l.laboratory_id AND newer.replaces_link_id=l.id)`,[config.labId,d.order_id])).rows.map(row=>row.id);
 return request(s,c,`${path}/${d.order_id}/enviar`,{context_id:c.id,expected_revision:d.revision,attachment_ids:[],scan_link_ids:links},key);
};
async function events(id){return(await owner.query("SELECT count(*)::int n FROM order_events WHERE laboratory_id=$1 AND order_id=$2 AND type='duplicado_bloqueado'",[config.labId,id])).rows[0].n;}
test('CA211: sin versión vigente ventana responde409 y no envía',async()=>{
 const d=await draft(session,ctx,'Sin política SINTÉTICA '+randomUUID());
 assert.equal((await owner.query("SELECT revision FROM settings_current WHERE laboratory_id=$1 AND scope='ordenes.duplicados'",[config.labId])).rowCount,0);
 const r=await submit(session,ctx,d);assert.equal(r.status,409,JSON.stringify(r.body));assert.equal(r.body.code,'CONFIGURACION_PENDIENTE');
 assert.equal((await owner.query('SELECT submitted_at FROM orders WHERE laboratory_id=$1 AND id=$2',[config.labId,d.order_id])).rows[0].submitted_at,null);
});
test('CA209/212: actores y sesiones distintos, envío concurrente devuelve uno200 otro409; replay no añade eventos',async()=>{
 await policy();const patient='Duplicado SINTÉTICO '+randomUUID();const a=await draft(session,ctx,patient),b=await draft(otherSession,otherCtx,'  '+patient.toUpperCase().replace('SINTÉTICO','SINTETICO')+'  ');
 assert.notEqual(session.token,otherSession.token);assert.notEqual(session.user,otherSession.user);
 const keys=[randomUUID(),randomUUID()],results=await Promise.all([submit(session,ctx,a,keys[0]),submit(otherSession,otherCtx,b,keys[1])]);
 assert.deepEqual(results.map(r=>r.status).sort(),[200,409],JSON.stringify(results.map(r=>r.body)));const winner=results[0].status===200?0:1,loser=1-winner,ds=[a,b],ss=[session,otherSession],cs=[ctx,otherCtx];
 assert.equal(results[loser].body.code,'DUPLICADO');const winningFolio=(await owner.query('SELECT folio FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',[config.labId,ds[winner].order_id])).rows[0].folio;
 assert.match(results[loser].body.message,/^No se puede guardar: ya existe la orden /);assert.ok(results[loser].body.message.includes(winningFolio));assert.match(results[loser].body.message,/capturada por .+ \(.+\)/);
 const count=await events(ds[winner].order_id);assert.equal(count,1);
 assert.deepEqual((await submit(ss[loser],cs[loser],ds[loser],keys[loser])).body,results[loser].body);assert.equal(await events(ds[winner].order_id),count);
 assert.deepEqual((await submit(ss[winner],cs[winner],ds[winner],keys[winner])).body,results[winner].body);
 const state=(await owner.query('SELECT submitted_at FROM orders WHERE laboratory_id=$1 AND id=$2',[config.labId,ds[loser].order_id])).rows[0];assert.equal(state.submitted_at,null);
});
test('CA209: dientes diferentes no son duplicados',async()=>{
 const patient='Dientes SINTÉTICOS '+randomUUID(),a=await draft(session,ctx,patient,11),b=await draft(otherSession,otherCtx,patient,12);
 assert.equal((await submit(session,ctx,a)).status,200);assert.equal((await submit(otherSession,otherCtx,b)).status,200);
});
test('CA210/223: portal fuera del alcance no recibe identidad; actividad legacy sigue solo laboratorio',async()=>{
 const patient='Privacidad SINTÉTICA '+randomUUID(),original=await draft(session,ctx,patient);assert.equal((await submit(session,ctx,original)).status,200);
 // Antecedente legítimo: cambia vínculo vigente de clínica; orden histórica conserva cliente original.
 const target=(await owner.query("SELECT cp.customer_id,cps.revision::text FROM customer_profiles cp JOIN customer_portal_settings cps USING(laboratory_id,customer_id)WHERE cp.laboratory_id=$1 AND cp.customer_id<>$2 AND EXISTS(SELECT 1 FROM customers cu WHERE cu.laboratory_id=cp.laboratory_id AND cu.id=cp.customer_id AND cu.kind='clinic' AND cu.active) LIMIT 1",[config.labId,ctx.customer_id])).rows[0];assert.ok(target,'Se requiere otra clínica sintética');
 const previousLink=(await owner.query('SELECT active FROM customer_dentists WHERE laboratory_id=$1 AND customer_id=$2 AND dentist_id=$3',[config.labId,target.customer_id,dentist])).rows[0];
 try {
 await owner.query('UPDATE customer_dentists SET active=false WHERE laboratory_id=$1 AND customer_id=$2 AND dentist_id=$3',[config.labId,ctx.customer_id,dentist]);
 await owner.query('INSERT INTO customer_dentists(laboratory_id,customer_id,dentist_id)VALUES($1,$2,$3)ON CONFLICT(laboratory_id,customer_id,dentist_id)DO UPDATE SET active=true',[config.labId,target.customer_id,dentist]);
 const u=randomUUID(),portalCtx={id:randomUUID(),customer_id:target.customer_id};await owner.query("INSERT INTO users(laboratory_id,id,display_name)VALUES($1,$2,'Portal duplicados SINTÉTICO')",[config.labId,u]);
 await owner.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id)VALUES($1,$2,$3,'clinic_staff',$4)",[config.labId,portalCtx.id,u,target.customer_id]);
 for(const permission of ['orders.read','orders.create'])await owner.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,$3)',[config.labId,portalCtx.id,permission]);
 const pol=await http.post(otherSession,`/api/v1/captura/clientes/${target.customer_id}/politicas`,{who_creates_orders:'ambos',clinic_approves_orders:false,visibility:['ordenes'],budget_visibility:'todos',budget_user_id:null,branch_required:false,expected_revision:target.revision,reason:'Portal SINTÉTICO duplicados'});assert.equal(pol.status,200,JSON.stringify(pol.body));
 const ps=await sesion(u),d=await draft(ps,portalCtx,patient),r=await submit(ps,portalCtx,d);assert.equal(r.status,409,JSON.stringify(r.body));assert.equal(r.body.code,'DUPLICADO');assert.equal(r.body.duplicate.outside_scope,true);assert.deepEqual(r.body.duplicate.visible,[]);
 const hiddenFolio=(await owner.query('SELECT folio FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',[config.labId,original.order_id])).rows[0].folio;
 for(const secret of [original.order_id,hiddenFolio,ctx.customer_id,dentist,patient])assert.ok(!JSON.stringify(r.body).includes(secret),`filtración de dato ${secret}`);
 const activity=`/api/v1/tablero/ordenes/${original.order_id}/actividad`;const lab=await http.get(otherSession,activity);assert.equal(lab.status,200,JSON.stringify(lab.body));assert.ok(JSON.stringify(lab.body).includes('duplicado_bloqueado'));
 const portal=await http.get(ps,activity);assert.equal(portal.status,403);assert.ok(!JSON.stringify(portal.body).includes(patient));
 } finally {
  if(previousLink)await owner.query('UPDATE customer_dentists SET active=$4 WHERE laboratory_id=$1 AND customer_id=$2 AND dentist_id=$3',[config.labId,target.customer_id,dentist,previousLink.active]);
  else await owner.query('DELETE FROM customer_dentists WHERE laboratory_id=$1 AND customer_id=$2 AND dentist_id=$3',[config.labId,target.customer_id,dentist]);
  await owner.query('UPDATE customer_dentists SET active=true WHERE laboratory_id=$1 AND customer_id=$2 AND dentist_id=$3',[config.labId,ctx.customer_id,dentist]);
 }
});
