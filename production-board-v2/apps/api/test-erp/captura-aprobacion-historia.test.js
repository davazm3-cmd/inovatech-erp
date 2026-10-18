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
 const draft=await http.post(staff,'/api/v1/captura/ordenes',body,{extraHeaders:{'x-order-context':staffContext}});assert.equal(draft.status,201,JSON.stringify(draft.body));const scan=await http.post(staff,`/api/v1/captura/ordenes/${draft.body.order_id}/escaneos`,{context_id:staffContext,url:'https://example.com/escaneo-sintetico',replaces_link_id:null},{extraHeaders:{'x-order-context':staffContext}});assert.equal(scan.status,201,JSON.stringify(scan.body));return draft.body;
}
async function request(draft){
 const key=randomUUID(),body={context_id:staffContext,expected_revision:draft.revision},path=`/api/v1/captura/ordenes/${draft.order_id}/aprobacion-clinica/solicitar`;
 const r=await http.post(staff,path,body,{key,extraHeaders:{'x-order-context':staffContext}});assert.equal(r.status,200,JSON.stringify(r.body));
 assert.deepEqual((await http.post(staff,path,body,{key,extraHeaders:{'x-order-context':staffContext}})).body,r.body);return r.body;
}

async function history(token,ctx,id){return http.raw(token,{url:`/api/v1/captura/ordenes/${id}/aprobacion-clinica/historia?context_id=${ctx}`,headers:{'x-order-context':ctx}});}
test('117 historia: autor y admin read sin create conservan decisiones privadas reales; otros contextos no',async()=>{
 const d=await createDraft(),p=await request(d);
 for(const [token,ctx] of[[staff,staffContext],[clinicAdmin,adminContext]]){const r=await history(token,ctx,d.order_id);assert.equal(r.status,200,JSON.stringify(r.body));assert.equal(r.body.requests.length,1);assert.equal(r.body.requests[0].request_id,p.request_id);assert.equal(r.body.requests[0].decision,null);assert.ok(!JSON.stringify(r.body).includes('Paciente SINTÉTICO'));assert.ok(!('amount' in r.body));}
 const reject=await http.post(clinicAdmin,`/api/v1/captura/ordenes/${d.order_id}/aprobacion-clinica/resolver`,{context_id:adminContext,expected_revision:p.revision,request_id:p.request_id,result:'rechazada',reason:'Corregir SINTÉTICO historia'},{extraHeaders:{'x-order-context':adminContext}});assert.equal(reject.status,200,JSON.stringify(reject.body));
 for(const [token,ctx] of[[staff,staffContext],[clinicAdmin,adminContext]]){const r=await history(token,ctx,d.order_id);assert.equal(r.status,200,JSON.stringify(r.body));const decision=r.body.requests[0].decision;assert.equal(decision.result,'rechazada');assert.equal(decision.reason,'Corregir SINTÉTICO historia');assert.equal(decision.decided_by,USERS.logistica);assert.ok(decision.decided_at);assert.ok(r.body.requests[0].requested_at);}
 const privateOrder=await http.raw(clinicAdmin,{url:`/api/v1/captura/ordenes/${d.order_id}`,headers:{'x-order-context':adminContext}});assert.equal(privateOrder.status,404,'leer ledger no revela borrador clínico privado');assert.equal(privateOrder.body.code,'NO_ENCONTRADO');assert.ok(!JSON.stringify(privateOrder.body).includes('Paciente SINTÉTICO'));
 const third=randomUUID();await owner.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id)VALUES($1,$2,$3,'clinic_staff',$4)",[config.labId,third,USERS.recepcion,customer]);await owner.query("INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,'orders.read')",[config.labId,third]);assert.equal((await history(await sesion('recepcion'),third,d.order_id)).status,403);
 const other=(await owner.query("SELECT id FROM customers WHERE laboratory_id=$1 AND id<>$2 AND kind='clinic' AND active LIMIT 1",[config.labId,customer])).rows[0];assert.ok(other,'fixture otra clínica explícita');const foreign=randomUUID();await owner.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id)VALUES($1,$2,$3,'clinic_admin',$4)",[config.labId,foreign,USERS.logistica,other.id]);await owner.query("INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,'orders.read')",[config.labId,foreign]);assert.equal((await history(clinicAdmin,foreign,d.order_id)).status,403);
 const lab=(await owner.query("SELECT id FROM order_contexts WHERE laboratory_id=$1 AND user_id=$2 AND kind='lab_staff' LIMIT 1",[config.labId,USERS.recepcion])).rows[0];assert.ok(lab);assert.equal((await history(await sesion('recepcion'),lab.id,d.order_id)).status,403);
});
test('117 historia: revocación actual de lectura y contexto impide recuperar ledger',async()=>{
 const d=await createDraft();await request(d);
 await owner.query("DELETE FROM order_context_grants WHERE laboratory_id=$1 AND context_id=$2 AND permission='orders.read'",[config.labId,staffContext]);assert.equal((await history(staff,staffContext,d.order_id)).status,403);
 await owner.query('UPDATE order_contexts SET active=false WHERE laboratory_id=$1 AND id=$2',[config.labId,adminContext]);assert.equal((await history(clinicAdmin,adminContext,d.order_id)).status,403);
});
