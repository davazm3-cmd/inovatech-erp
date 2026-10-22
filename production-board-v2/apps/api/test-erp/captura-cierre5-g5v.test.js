import {before,after,test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {config,owner,USERS,nuevaApp,cliente,sesion} from './helpers.js';
let app,http,session,ctx,dentist,item;
const path='/api/v1/captura/ordenes';
const send=(url,body,key=randomUUID())=>http.post(session,url,body,{key,extraHeaders:{'x-order-context':ctx.id}});
const get=url=>http.raw(session,{url,headers:{'x-order-context':ctx.id}});
function body(){return {contract_version:'2',context_id:ctx.id,customer_id:ctx.customer_id,header:{patient_reference:'Paciente edición SINTÉTICO '+randomUUID()+'',requesting_dentist_id:dentist,dentition:'adulta',received_at:null,requested_due_date:null,instructions:''},tooth_states:[],works:[{client_work_key:randomUUID(),catalog_item_id:item.item_id,catalog_item_version:item.revision,quantity:'1',description:'Descripción SINTÉTICA',instructions:'',urgent:false,requested_due_date:null,lines:[{line_no:1,line_key:randomUUID(),catalog_item_id:item.item_id,catalog_item_version:item.revision,restoration_kind:'definitiva',clinical_data:{},teeth:[{tooth:11,role:'unidad',mouth_order:null}],connectors:[]}]}]};}
before(async()=>{
 await owner.query("INSERT INTO user_grants(id,laboratory_id,user_id,permission,scope)VALUES($1,$2,$3,'catalogo.gestionar','laboratorio')",[randomUUID(),config.labId,USERS.admin]);
 ctx=(await owner.query("SELECT oc.id,cp.customer_id FROM order_contexts oc JOIN customer_profiles cp ON cp.laboratory_id=oc.laboratory_id WHERE oc.laboratory_id=$1 AND oc.user_id=$2 AND oc.kind='lab_staff' AND oc.capture_duty='reception' AND oc.customer_id IS NULL AND cp.code='CLN-001'",[config.labId,USERS.recepcion])).rows[0];assert.ok(ctx);
 dentist=(await owner.query('SELECT dentist_id FROM customer_dentists WHERE laboratory_id=$1 AND customer_id=$2 AND active ORDER BY dentist_id LIMIT 1',[config.labId,ctx.customer_id])).rows[0].dentist_id;
 app=await nuevaApp({dispatcher:false});http=cliente(app);session=await sesion('recepcion');
 const r=await http.post(await sesion('admin'),'/api/v1/captura/catalogo',{item_id:null,expected_revision:null,reason:'Prueba API SINTÉTICA',concept:{category:'fija',display_name:'Corona API SINTÉTICA',unit:'conjunto',details_schema_version:'sin-detalles-v1',synthetic:true,enabled:true,concept_class:'principal',charge_unit:'pieza',material_mode:'incluye_material',restoration_kind:'definitiva',business_days:1,implant_data_policy:null,retention:null,odontogram_symbol:null,odontogram_color:null,allowed_arches:[],double_arch:null,coverages:[],clinical_fields:[],size_axis:null,cut_points:[],separates_extension:null,clasp_includable:null,suggested_proof_codes:[],roles:[{role:'unidad',admits_normal:true,admits_ausente:false,admits_implante:false}],cells:[]}});assert.equal(r.status,201,JSON.stringify(r.body));item=r.body;
});
after(async()=>{if(app)await app.close();await owner.end();});

function editBody(dto){return {contract_version:'2',context_id:ctx.id,customer_id:dto.customer_id,expected_revision:dto.revision,reason:'Corrección SINTÉTICA122',header:{patient_reference:dto.header.patient_reference,requesting_dentist_id:dto.header.requesting_dentist_id,dentition:dto.header.dentition,received_at:dto.header.received_at,requested_due_date:dto.header.requested_due_date,instructions:dto.header.instructions},tooth_states:dto.tooth_states,works:dto.works.map(w=>({client_work_key:w.work_id,work_id:w.work_id,catalog_item_id:w.catalog_item_id,catalog_item_version:w.catalog_item_version,quantity:w.quantity,description:w.description,instructions:w.instructions,urgent:w.urgent,requested_due_date:w.requested_due_date,lines:w.lines}))};}
async function nativeDraft(){const a=await send(path,body());assert.equal(a.status,201,JSON.stringify(a.body));const dto=await get(`${path}/${a.body.order_id}`);assert.equal(dto.status,200);return dto.body;}
// Decisión 36 (David, 2026-10-21; CA-012): quien no tiene autoridad recibe 403 y nunca se entera del estado; con autoridad, 409 como hoy.
async function cerrar(orderId,columna){ // Fixture: la transición cancelada/entregada la valida un disparador; se salta solo en esta transacción de prueba.
 const c=await owner.connect();try{await c.query('BEGIN');await c.query("SET LOCAL session_replication_role='replica'");
  await c.query(`UPDATE order_admin SET ${columna}=clock_timestamp() WHERE laboratory_id=$1 AND order_id=$2`,[config.labId,orderId]);await c.query('COMMIT');
 }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}}
const otroCliente=async id=>(await owner.query('SELECT id FROM customers WHERE laboratory_id=$1 AND id<>$2 ORDER BY id LIMIT 1',[config.labId,id])).rows[0].id;
for(const columna of ['delivered_at']){
 test(`36 edición de orden ${columna==='cancelled_at'?'cancelada':'entregada'}: sin autoridad 403 (no 409); con autoridad 409 ORDEN_CERRADA`,async()=>{
  const dto=await nativeDraft();await cerrar(dto.order_id,columna);
  const ajeno=editBody(dto);ajeno.customer_id=await otroCliente(dto.customer_id);
  const denied=await send(`${path}/${dto.order_id}/edicion`,{edit:ajeno,expected_admin_revision:dto.admin_revision,reenviar:false,quote_reference:null});
  assert.equal(denied.status,403,JSON.stringify(denied.body));assert.equal(denied.body.code,'NO_AUTORIZADO');assert.doesNotMatch(JSON.stringify(denied.body),/ORDEN_CERRADA|cerrada/i);
  const propio=await send(`${path}/${dto.order_id}/edicion`,{edit:editBody(dto),expected_admin_revision:dto.admin_revision,reenviar:false,quote_reference:null});
  assert.equal(propio.status,409,JSON.stringify(propio.body));assert.equal(propio.body.code,'ORDEN_CERRADA');
 });
}
test('36 ciclo: la autoridad (autor) se comprueba antes que ORDEN_CERRADA/ESTADO_NO_PERMITE',async()=>{
 const {validarAccionCiclo,validarAutoridadCiclo}=await import('../src/dominio/captura-ciclo.js');
 const cerrada={capture_schema:'captura-v1',cancelled_at:'2026-10-20',delivered_at:null,review_status:'borrador',captured_by:'autor',published_at:null,discarded_at:null};
 for(const action of ['descartar','restaurar','publicar','enviar']){
  const ajeno=()=>validarAccionCiclo(cerrada,action,{userId:'otro',side:action==='publicar'?'clinica':'laboratorio',today:'2026-10-21'});
  assert.throws(ajeno,e=>e.status===403&&e.code==='NO_AUTORIZADO',action);
 }
 assert.throws(()=>validarAccionCiclo(cerrada,'descartar',{userId:'autor',side:'laboratorio',today:'2026-10-21'}),e=>e.status===409&&e.code==='ORDEN_CERRADA');
 assert.doesNotThrow(()=>validarAutoridadCiclo(cerrada,'descartar',{userId:'autor',side:'laboratorio'}));
});
// Decisión 36, caso HTTP de archivos: sobre una orden cancelada, quien no tiene autoridad recibe 403 NO_AUTORIZADO y nunca 409 ORDEN_CERRADA.
test('36 archivos de orden cancelada: la clínica que retira un archivo ajeno y el usuario de laboratorio sin permiso de reclasificar reciben 403, no 409',async()=>{
 const dto=await nativeDraft(),admin=await sesion('admin'),pdf=Buffer.from('%PDF-1.4\nArchivo SINTÉTICO 36\n%%EOF');
 const subida=await http.raw(session,{method:'POST',url:`/api/v1/archivos?${new URLSearchParams({entidad:'orden',id:dto.order_id,nombre:'Archivo 36 SINTÉTICO.pdf',visibilidad:'compartida'})}`,payload:pdf,headers:{'content-type':'application/octet-stream','idempotency-key':randomUUID(),'x-order-context':ctx.id}});
 assert.equal(subida.status,201,JSON.stringify(subida.body));const file=subida.body.attachment_id;
 const user=randomUUID(),portalCtx=randomUUID();
 await owner.query('INSERT INTO users(laboratory_id,id,display_name)VALUES($1,$2,$3)',[config.labId,user,'Clínica archivos 36 SINTÉTICA']);
 await owner.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,dentist_id)VALUES($1,$2,$3,'clinic_dentist',$4,$5)",[config.labId,portalCtx,user,dto.customer_id,dto.header.requesting_dentist_id]);
 await owner.query("INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,'orders.read'),($1,$2,'orders.create')",[config.labId,portalCtx]);
 const rev=(await owner.query('SELECT revision::text revision FROM customer_portal_settings WHERE laboratory_id=$1 AND customer_id=$2',[config.labId,dto.customer_id])).rows[0]?.revision??'0';
 const pol=await http.post(admin,`/api/v1/captura/clientes/${dto.customer_id}/politicas`,{who_creates_orders:'ambos',clinic_approves_orders:false,visibility:['ordenes'],budget_visibility:'todos',budget_user_id:null,branch_required:false,expected_revision:rev,reason:'Política SINTÉTICA archivos 36'});assert.equal(pol.status,200,JSON.stringify(pol.body));
 { // Fixture: cancelación completa (autor, motivo y operación) puesta por el dueño de la base; el disparador se salta solo en esta transacción.
  const c=await owner.connect(),op=randomUUID();try{await c.query('BEGIN');await c.query("SET LOCAL session_replication_role='replica'");
   await c.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash,status,http_status,result)VALUES($1,$2,$3,'cancelarOrdenCaptura','fixture-36-archivos','confirmed',200,'{}')",[config.labId,USERS.admin,op]);
   await c.query("UPDATE order_admin SET cancelled_at=clock_timestamp(),cancelled_by=$3,cancel_reason='Cancelación SINTÉTICA 36',cancel_operation_id=$4 WHERE laboratory_id=$1 AND order_id=$2",[config.labId,dto.order_id,USERS.admin,op]);await c.query('COMMIT');
  }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}}
 const url=accion=>`${path}/${dto.order_id}/archivos/${file}/${accion}`;
 const clinica=await http.post(await sesion(user),url('retiro'),{context_id:portalCtx,reason:'Retiro SINTÉTICO de archivo ajeno'},{key:randomUUID(),extraHeaders:{'x-order-context':portalCtx}});
 assert.equal(clinica.status,403,JSON.stringify(clinica.body));assert.equal(clinica.body.code,'NO_AUTORIZADO');assert.doesNotMatch(JSON.stringify(clinica.body),/ORDEN_CERRADA|cerrada/i);
 const lab=await http.post(await sesion('calidad'),url('clase'),{context_id:null,reason:'Reclasificación SINTÉTICA',visibility:'interna'});
 assert.equal(lab.status,403,JSON.stringify(lab.body));assert.equal(lab.body.code,'NO_AUTORIZADO');assert.doesNotMatch(JSON.stringify(lab.body),/ORDEN_CERRADA|cerrada/i);
});
