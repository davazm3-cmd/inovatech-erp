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
 const policy=await http.post(admin,`/api/v1/captura/clientes/${customer}/politicas`,{who_creates_orders:'ambos',clinic_approves_orders:true,visibility:['ordenes'],budget_visibility:'todos',budget_user_id:null,branch_required:false,expected_revision:revision,reason:'Política SINTÉTICA de aprobación clínica117'});
 assert.equal(policy.status,200,JSON.stringify(policy.body));
 await owner.query("INSERT INTO user_grants(id,laboratory_id,user_id,permission,scope)VALUES($1,$2,$3,'catalogo.gestionar','laboratorio')",[randomUUID(),config.labId,USERS.admin]);
 const r=await http.post(await sesion('admin'),'/api/v1/captura/catalogo',{item_id:null,expected_revision:null,reason:'Prueba API SINTÉTICA',concept:{category:'fija',display_name:'Corona API SINTÉTICA',unit:'conjunto',details_schema_version:'sin-detalles-v1',synthetic:true,enabled:true,concept_class:'principal',charge_unit:'pieza',material_mode:'incluye_material',restoration_kind:'definitiva',business_days:1,implant_data_policy:null,retention:null,odontogram_symbol:null,odontogram_color:null,allowed_arches:[],double_arch:null,coverages:[],clinical_fields:[],size_axis:null,cut_points:[],separates_extension:null,clasp_includable:null,suggested_proof_codes:[],roles:[{role:'unidad',admits_normal:true,admits_ausente:false,admits_implante:false}],cells:[]}});assert.equal(r.status,201,JSON.stringify(r.body));item=r.body.item_id;
});
after(async()=>{if(app)await app.close();await owner.end();});
async function createDraft(){
 const body={contract_version:'2',context_id:staffContext,customer_id:customer,
  header:{patient_reference:'Paciente SINTÉTICO117 '+randomUUID(),requesting_dentist_id:dentist,dentition:'adulta',received_at:null,requested_due_date:null,instructions:null},sent_items:[],tooth_states:[],
  works:[{client_work_key:randomUUID(),catalog_item_id:item,catalog_item_version:'1',quantity:'1',urgent:false,lines:[{line_no:1,line_key:randomUUID(),catalog_item_id:item,catalog_item_version:'1',restoration_kind:'definitiva',teeth:[{tooth:11,role:'unidad'}],connectors:[]}]}]};
 const draft=await http.post(staff,'/api/v1/captura/ordenes',body,{extraHeaders:{'x-order-context':staffContext}});assert.equal(draft.status,201,JSON.stringify(draft.body));const scan=await http.post(staff,`/api/v1/captura/ordenes/${draft.body.order_id}/escaneos`,{context_id:staffContext,url:'https://example.com/escaneo-sintetico',replaces_link_id:null},{extraHeaders:{'x-order-context':staffContext}});assert.equal(scan.status,201,JSON.stringify(scan.body));return {...draft.body,scan_link_ids:[scan.body.link_id]};
}
async function request(draft){
 const key=randomUUID(),body={context_id:staffContext,expected_revision:draft.revision},path=`/api/v1/captura/ordenes/${draft.order_id}/aprobacion-clinica/solicitar`;
 const r=await http.post(staff,path,body,{key,extraHeaders:{'x-order-context':staffContext}});assert.equal(r.status,200,JSON.stringify(r.body));
 assert.deepEqual((await http.post(staff,path,body,{key,extraHeaders:{'x-order-context':staffContext}})).body,r.body);return r.body;
}

test('117 integrado: envío ordinario espera; admin P14 con read sin create lee; laboratorio no ve ni modifica',async()=>{
 const d=await createDraft(),url=`/api/v1/captura/ordenes/${d.order_id}`;
 const pending=await http.post(staff,url+'/enviar',{context_id:staffContext,expected_revision:d.revision,attachment_ids:[],scan_link_ids:d.scan_link_ids},{extraHeaders:{'x-order-context':staffContext}});assert.equal(pending.status,200,JSON.stringify(pending.body));assert.equal(pending.body.awaiting_clinic_approval,true);assert.equal(pending.body.folio,null);
 const headers={'x-order-context':adminContext},visible=await http.raw(clinicAdmin,{url,headers});assert.equal(visible.status,200,JSON.stringify(visible.body));assert.equal(visible.body.awaiting_clinic_approval,true);assert.equal(visible.body.cycle.folio,null);
 const labCtx=(await owner.query("SELECT id FROM order_contexts WHERE laboratory_id=$1 AND user_id=$2 AND kind='lab_staff' LIMIT 1",[config.labId,USERS.recepcion])).rows[0].id;
 for(const route of[url,url+'/escaneos']){const r=await http.raw(await sesion('recepcion'),{url:route,headers:{'x-order-context':labCtx}});assert.ok([403,404].includes(r.status),JSON.stringify(r.body));}
 const add=await http.post(staff,url+'/escaneos',{context_id:staffContext,url:'https://example.com/otro-escaneo',replaces_link_id:null},{extraHeaders:{'x-order-context':staffContext}});assert.equal(add.status,409);assert.equal(add.body.code,'APROBACION_CLINICA_PENDIENTE');
 const specialized=await http.raw(clinicAdmin,{url:url+'/aprobacion-clinica?context_id='+adminContext,headers});assert.equal(specialized.status,200,JSON.stringify(specialized.body));assert.equal(specialized.body.canResolve,true);
 const key=randomUUID(),body={context_id:adminContext,expected_revision:pending.body.revision,request_id:specialized.body.request_id,result:'rechazada',reason:'Corregir plan SINTÉTICO'},decision=await http.post(clinicAdmin,url+'/aprobacion-clinica/resolver',body,{key,extraHeaders:headers});assert.equal(decision.status,200,JSON.stringify(decision.body));
 assert.deepEqual((await http.post(clinicAdmin,url+'/aprobacion-clinica/resolver',body,{key,extraHeaders:headers})).body,decision.body,'replay autoridad P14 histórica no exige crear');
});


test('CA230/P14: rechazo requiere motivo, reenvío y aprobación clínica no aceptan ni generan dinero',async()=>{
 const d=await createDraft(),pending=await request(d),url=`/api/v1/captura/ordenes/${d.order_id}/aprobacion-clinica/resolver`,headers={'x-order-context':adminContext};
 const body={context_id:adminContext,expected_revision:pending.revision,request_id:pending.request_id,result:'rechazada',reason:null};
 const missing=await http.post(clinicAdmin,url,body,{extraHeaders:headers});assert.equal(missing.status,422,JSON.stringify(missing.body));assert.equal(missing.body.code,'MOTIVO_REQUERIDO');
 const denied=await http.post(staff,url,{...body,context_id:staffContext,reason:'No es administrador'},{extraHeaders:{'x-order-context':staffContext}});assert.equal(denied.status,403);
 const rejected=await http.post(clinicAdmin,url,{...body,reason:'Corregir SINTÉTICO'},{extraHeaders:headers});assert.equal(rejected.status,200,JSON.stringify(rejected.body));
 const dto=await http.raw(staff,{url:`/api/v1/captura/ordenes/${d.order_id}`,headers:{'x-order-context':staffContext}});assert.equal(dto.status,200);assert.equal(dto.body.awaiting_clinic_approval,false);assert.equal(dto.body.cycle.folio,null);
 const resend=await http.post(staff,`/api/v1/captura/ordenes/${d.order_id}/enviar`,{context_id:staffContext,expected_revision:rejected.body.revision,attachment_ids:[],scan_link_ids:d.scan_link_ids},{extraHeaders:{'x-order-context':staffContext}});assert.equal(resend.status,200,JSON.stringify(resend.body));assert.equal(resend.body.awaiting_clinic_approval,true);
 const operation=randomUUID(),revision=(await owner.query("SELECT(coalesce(max(revision),0)+1)::text revision FROM settings_versions WHERE laboratory_id=$1 AND scope='ordenes.duplicados'",[config.labId])).rows[0].revision;
 await owner.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash,status,http_status,result)VALUES($1,$2,$3,'guardarConfiguracion','SINTETICO117','confirmed',200,'{}')",[config.labId,USERS.admin,operation]);
 await owner.query("INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason)VALUES($1,'ordenes.duplicados',$2,$3,$4,$5,'Ventana SINTÉTICA117')",[config.labId,revision,{valor:24,unidad:'horas'},USERS.admin,operation]);
 await owner.query("INSERT INTO settings_current(laboratory_id,scope,revision)VALUES($1,'ordenes.duplicados',$2)ON CONFLICT(laboratory_id,scope)DO UPDATE SET revision=excluded.revision",[config.labId,revision]);
 const approval={context_id:adminContext,expected_revision:resend.body.revision,request_id:resend.body.request_id,result:'aprobada',reason:null},key=randomUUID();
 const approved=await http.post(clinicAdmin,url,approval,{key,extraHeaders:headers});assert.equal(approved.status,200,JSON.stringify(approved.body));assert.equal(approved.body.review_status,'en_revision');assert.ok(approved.body.folio);assert.equal(approved.body.awaiting_clinic_approval,false);
 assert.deepEqual((await http.post(clinicAdmin,url,approval,{key,extraHeaders:headers})).body,approved.body);
 const state=(await owner.query('SELECT approved_at,frozen_at FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',[config.labId,d.order_id])).rows[0];assert.deepEqual(state,{approved_at:null,frozen_at:null});
 for(const table of ['charges','production_units','business_events'])assert.equal((await owner.query(`SELECT count(*)::int n FROM ${table} WHERE laboratory_id=$1 AND order_id=$2`,[config.labId,d.order_id])).rows[0].n,0);
 const decisions=(await owner.query('SELECT result,reason FROM order_clinic_approvals WHERE laboratory_id=$1 AND order_id=$2 ORDER BY decided_at,id',[config.labId,d.order_id])).rows;assert.deepEqual(decisions.map(a=>a.result),['rechazada','aprobada']);assert.equal(decisions[0].reason,'Corregir SINTÉTICO');
});
