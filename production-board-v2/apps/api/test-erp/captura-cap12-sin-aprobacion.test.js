import {before,after,test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {config,owner,USERS,nuevaApp,cliente,sesion} from './helpers.js';
let sucursales=[],app,http,admin,staff,clinicAdmin,staffContext,adminContext,customer,dentist,item;
before(async()=>{
 app=await nuevaApp({dispatcher:false});http=cliente(app);admin=await sesion('admin');staff=await sesion('tecnico');clinicAdmin=await sesion('logistica');
 const source=(await owner.query("SELECT cd.customer_id,cd.dentist_id FROM customer_dentists cd JOIN customer_profiles cp USING(laboratory_id,customer_id)WHERE cd.laboratory_id=$1 AND cp.code='CLN-001' AND cd.active LIMIT 1",[config.labId])).rows[0];customer=source.customer_id;dentist=source.dentist_id;
 await owner.query("INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,attributes)VALUES($1,$2,'elementos_enviados','modelo-cap12','Modelo SINTÉTICO CAP12','{\"tipos_trabajo\":[\"fija\"],\"avisar_si_falta_en\":[]}')ON CONFLICT(laboratory_id,catalog_key,code)DO NOTHING",[config.labId,randomUUID()]);
 // Sin la aprobación de la clínica, el envío del personal pasa por la revisión de duplicados: necesita su ventana configurada.
 if(!(await owner.query("SELECT 1 FROM settings_current WHERE laboratory_id=$1 AND scope='ordenes.duplicados'",[config.labId])).rowCount){const rev=(await owner.query("SELECT (coalesce(max(revision),0)+1)::text r FROM settings_versions WHERE laboratory_id=$1 AND scope='ordenes.duplicados'",[config.labId])).rows[0].r,op=randomUUID();
  await owner.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash,status,http_status,result)VALUES($1,$2,$3,'guardarConfiguracion','CAP12-SINTETICO','confirmed',200,'{}')",[config.labId,USERS.admin,op]);
  await owner.query("INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason)VALUES($1,'ordenes.duplicados',$2,$3,$4,$5,'Ventana CAP12 SINTÉTICA')",[config.labId,rev,{valor:72,unidad:'horas'},USERS.admin,op]);
  await owner.query("INSERT INTO settings_current(laboratory_id,scope,revision)VALUES($1,'ordenes.duplicados',$2)",[config.labId,rev]);}
 staffContext=randomUUID();adminContext=randomUUID();item=randomUUID();
 // Otros archivos pueden dejar sucursales activas en la clínica compartida; este solo prueba el envío sin sucursal y las devuelve al terminar.
 sucursales=(await owner.query('UPDATE customer_branches SET active=false,revision=revision+1 WHERE laboratory_id=$1 AND customer_id=$2 AND active RETURNING id',[config.labId,customer])).rows.map(r=>r.id);
 await owner.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id)VALUES($1,$2,$3,'clinic_staff',$4),($1,$5,$6,'clinic_admin',$4)",[config.labId,staffContext,USERS.tecnico,customer,adminContext,USERS.logistica]);
 for(const ctx of[staffContext,adminContext])for(const p of(ctx===adminContext?['orders.read']:['orders.read','orders.create']))await owner.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,$3)',[config.labId,ctx,p]);
 const revision=(await owner.query('SELECT revision::text FROM customer_portal_settings WHERE laboratory_id=$1 AND customer_id=$2',[config.labId,customer])).rows[0]?.revision??'0';
 const policy=await http.post(admin,`/api/v1/captura/clientes/${customer}/politicas`,{who_creates_orders:'ambos',visibility:['ordenes'],branch_required:false,expected_revision:revision,reason:'Política SINTÉTICA de CAP12'});
 assert.equal(policy.status,200,JSON.stringify(policy.body));
 await owner.query("INSERT INTO user_grants(id,laboratory_id,user_id,permission,scope)VALUES($1,$2,$3,'catalogo.gestionar','laboratorio')",[randomUUID(),config.labId,USERS.admin]);
 const r=await http.post(await sesion('admin'),'/api/v1/captura/catalogo',{item_id:null,expected_revision:null,reason:'Prueba API SINTÉTICA',concept:{category:'fija',display_name:'Corona API SINTÉTICA CAP12',unit:'conjunto',details_schema_version:'sin-detalles-v1',synthetic:true,enabled:true,concept_class:'principal',charge_unit:'pieza',material_mode:'incluye_material',restoration_kind:'definitiva',business_days:1,implant_data_policy:null,retention:null,odontogram_symbol:null,odontogram_color:null,clinical_fields:[],size_axis:null,cut_points:[],separates_extension:null,clasp_includable:null,suggested_proof_codes:[],roles:[{role:'unidad',admits_normal:true,admits_ausente:false,admits_implante:false}],cells:[]}});assert.equal(r.status,201,JSON.stringify(r.body));item=r.body.item_id;
});
after(async()=>{if(sucursales.length)await owner.query('UPDATE customer_branches SET active=true,revision=revision+1 WHERE laboratory_id=$1 AND id=ANY($2)',[config.labId,sucursales]);if(app)await app.close();await owner.end();});
function body(){return {contract_version:'2',context_id:staffContext,customer_id:customer,header:{patient_reference:'Paciente SINTÉTICO CAP12',requesting_dentist_id:dentist,dentition:'adulta',received_at:null,requested_due_date:null,instructions:null},sent_items:[],tooth_states:[],works:[{client_work_key:randomUUID(),catalog_item_id:item,catalog_item_version:'1',quantity:'1',urgent:false,lines:[{line_no:1,line_key:randomUUID(),catalog_item_id:item,catalog_item_version:'1',restoration_kind:'definitiva',teeth:[{tooth:11,role:'unidad'}],connectors:[]}]}]};}
async function counts(){return (await owner.query('SELECT (SELECT count(*) FROM orders WHERE laboratory_id=$1)::text orders,(SELECT count(*) FROM order_header_versions WHERE laboratory_id=$1)::text headers,(SELECT count(*) FROM work_versions WHERE laboratory_id=$1)::text works,(SELECT count(*) FROM audit_entries WHERE laboratory_id=$1)::text audit',[config.labId])).rows[0];}
test('CAP-12: el borrador del personal de la clínica enviado va directo a «Por aceptar», sin espera de aprobación',async()=>{
 const created=await http.post(staff,'/api/v1/captura/ordenes',body(),{extraHeaders:{'x-order-context':staffContext}});
 assert.equal(created.status,201,JSON.stringify(created.body));
 const scan=await http.post(staff,`/api/v1/captura/ordenes/${created.body.order_id}/escaneos`,{context_id:staffContext,url:'https://example.com/escaneo-sintetico',replaces_link_id:null},{extraHeaders:{'x-order-context':staffContext}});
 assert.equal(scan.status,201,JSON.stringify(scan.body));
 const sent=await http.post(staff,`/api/v1/captura/ordenes/${created.body.order_id}/enviar`,{context_id:staffContext,expected_revision:created.body.revision,attachment_ids:[],scan_link_ids:[scan.body.link_id]},{extraHeaders:{'x-order-context':staffContext}});
 assert.equal(sent.status,200,JSON.stringify(sent.body));
 assert.ok(!('awaiting_clinic_approval' in sent.body));
 const state=(await owner.query('SELECT review_status FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',[config.labId,created.body.order_id])).rows[0];
 assert.equal(state.review_status,'en_revision');
 const old=await http.post(staff,`/api/v1/captura/ordenes/${created.body.order_id}/aprobacion-clinica/solicitar`,{context_id:staffContext,expected_revision:'1'},{extraHeaders:{'x-order-context':staffContext}});
 assert.equal(old.status,404,'la ruta de aprobación ya no existe');
});
test('CAP-12: guardar la política con los campos retirados responde 400 y no escribe',async()=>{
 const path=`/api/v1/captura/clientes/${customer}/politicas`;
 const rev=async()=>(await owner.query('SELECT revision::text FROM customer_portal_settings WHERE laboratory_id=$1 AND customer_id=$2',[config.labId,customer])).rows[0]?.revision??'0';
 const base={who_creates_orders:'ambos',visibility:['ordenes'],branch_required:false,reason:'Política CAP12 SINTÉTICA'};
 for(const extra of[{clinic_approves_orders:false},{clinic_approves_orders:true},{budget_visibility:'todos'},{budget_visibility:'designada',budget_user_id:USERS.admin},{budget_user_id:null}]){
  const before=await rev();
  const r=await http.post(admin,path,{...base,...extra,expected_revision:before});
  assert.equal(r.status,400,JSON.stringify(extra)+JSON.stringify(r.body));
  assert.equal(await rev(),before);
 }
 const ok=await http.post(admin,path,{...base,expected_revision:await rev()});
 assert.equal(ok.status,200,JSON.stringify(ok.body));
});
