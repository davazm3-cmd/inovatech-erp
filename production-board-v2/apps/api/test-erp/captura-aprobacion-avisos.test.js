import {before,after,test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {config,owner,USERS,nuevaApp,cliente,sesion} from './helpers.js';
const recipientUser=randomUUID();
let app,http,admin,staff,clinicAdmin,staffContext,adminContext,customer,dentist,item;
before(async()=>{
 app=await nuevaApp({dispatcher:false});http=cliente(app);admin=await sesion('admin');staff=await sesion('tecnico');await owner.query("INSERT INTO users(laboratory_id,id,display_name)VALUES($1,$2,'Aprobación clínica avisos SINTÉTICO')",[config.labId,recipientUser]);clinicAdmin=await sesion(recipientUser);
 const source=(await owner.query("SELECT cd.customer_id,cd.dentist_id FROM customer_dentists cd JOIN customer_profiles cp USING(laboratory_id,customer_id)WHERE cd.laboratory_id=$1 AND cp.code='CLN-001' AND cd.active LIMIT 1",[config.labId])).rows[0];customer=source.customer_id;dentist=source.dentist_id;
 staffContext=randomUUID();adminContext=randomUUID();item=randomUUID();
 await owner.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id)VALUES($1,$2,$3,'clinic_staff',$4),($1,$5,$6,'clinic_admin',$4)",[config.labId,staffContext,USERS.tecnico,customer,adminContext,recipientUser]);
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

test('136 pendiente antesfolio: admin sóloread sincreate recibe; revocación anteslista/count/mark',async()=>{
 // Context-only recipient: no global laboratory role can accidentally authorize this notice.
 // El destinatario es exclusivo de esta prueba y no tiene grants/roles globales. No se muta el usuario sembrado.
 const draft=await createDraft(),pending=await request(draft);assert.equal(pending.folio,null);
 const rows=(await owner.query("SELECT n.id,n.body,n.title,m.context_id FROM notifications n JOIN capture_clinic_approval_notice_contexts m ON(m.laboratory_id,m.notification_id)=(n.laboratory_id,n.id)WHERE m.laboratory_id=$1 AND m.request_id=$2 AND m.purpose='pendiente' AND m.user_id=$3",[config.labId,pending.request_id,recipientUser])).rows;assert.equal(rows.length,1);const notice=rows[0];assert.equal(notice.context_id,adminContext);assert.ok(!notice.body.includes('Paciente'));assert.ok(!notice.body.includes('importe'));
 const before=await http.get(clinicAdmin,'/api/v1/avisos?limit=100');assert.equal(before.status,200,JSON.stringify(before.body));assert.ok(before.body.items.some(n=>n.id===notice.id));
 await owner.query("DELETE FROM order_context_grants WHERE laboratory_id=$1 AND context_id=$2 AND permission='orders.read'",[config.labId,adminContext]);
 const hidden=await http.get(clinicAdmin,'/api/v1/avisos?limit=100');if(hidden.status===200){assert.ok(!hidden.body.items.some(n=>n.id===notice.id));assert.equal(BigInt(hidden.body.counts.total),BigInt(before.body.counts.total)-1n);}else assert.equal(hidden.status,403,JSON.stringify(hidden.body));
 const mark=await http.post(clinicAdmin,'/api/v1/avisos/lectura',{ids:[notice.id],leido:true});if(mark.status===200)assert.equal(mark.body.changed,'0');else assert.equal(mark.status,403,JSON.stringify(mark.body));assert.equal((await owner.query('SELECT count(*)::int n FROM notification_reads WHERE laboratory_id=$1 AND notification_id=$2 AND user_id=$3',[config.labId,notice.id,recipientUser])).rows[0].n,0);
 await owner.query("INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,'orders.read')",[config.labId,adminContext]);
});
test('136 rechazo avisa únicamente capturó/sourcectx; rechazo posterior a revocación no emite',async()=>{
 const d=await createDraft(),p=await request(d),path=`/api/v1/captura/ordenes/${d.order_id}/aprobacion-clinica/resolver`;
 const r=await http.post(clinicAdmin,path,{context_id:adminContext,expected_revision:p.revision,request_id:p.request_id,result:'rechazada',reason:'Rechazo SINTÉTICO136'},{extraHeaders:{'x-order-context':adminContext}});assert.equal(r.status,200,JSON.stringify(r.body));
 const notices=(await owner.query("SELECT n.id,n.audience_user_id,n.body,m.context_id FROM notifications n JOIN capture_clinic_approval_notice_contexts m ON(m.laboratory_id,m.notification_id)=(n.laboratory_id,n.id)WHERE m.laboratory_id=$1 AND m.request_id=$2 AND m.purpose='rechazada'",[config.labId,p.request_id])).rows;assert.equal(notices.length,1);assert.equal(notices[0].audience_user_id,USERS.tecnico);assert.equal(notices[0].context_id,staffContext);assert.ok(!notices[0].body.includes('Rechazo SINTÉTICO136'));
 const second=await createDraft(),sp=await request(second);await owner.query('UPDATE order_contexts SET active=false WHERE laboratory_id=$1 AND id=$2',[config.labId,staffContext]);
 const rejected=await http.post(clinicAdmin,`/api/v1/captura/ordenes/${second.order_id}/aprobacion-clinica/resolver`,{context_id:adminContext,expected_revision:sp.revision,request_id:sp.request_id,result:'rechazada',reason:'Rechazo SINTÉTICO136 tras revocación'},{extraHeaders:{'x-order-context':adminContext}});assert.equal(rejected.status,200,JSON.stringify(rejected.body));
 assert.equal((await owner.query("SELECT count(*)::int n FROM capture_clinic_approval_notice_contexts WHERE laboratory_id=$1 AND request_id=$2 AND purpose='rechazada'",[config.labId,sp.request_id])).rows[0].n,0);
});
