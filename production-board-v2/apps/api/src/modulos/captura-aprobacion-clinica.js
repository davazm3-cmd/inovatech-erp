import {z} from 'zod';
import {uuid,parse,textoCaptura,motivoCaptura} from '../contracts.js';
import {ApiError,authFor} from '../security.js';
import {commandRoute,readRoute,receiptFrom,readOnly} from '../comun.js';
import {customerContext} from '../customer-access.js';
import {autorizarArchivosCaptura} from '../dominio/captura-archivos.js';
import {leerSolicitudAprobacionClinica,registrarPendienteAprobacionClinica,resolverAprobacionClinica} from '../dominio/captura-aprobacion-clinica.js';
import {bloquearClaveDuplicadoCaptura,registrarRechazoDuplicadoCaptura} from '../dominio/captura-duplicados.js';
const version=z.string().regex(/^[1-9][0-9]*$/).max(18),params=z.strictObject({id:uuid});
const requestBody=z.strictObject({context_id:uuid,expected_revision:version});
const decisionBody=requestBody.extend({request_id:uuid,result:z.enum(['aprobada','rechazada']),reason:motivoCaptura().nullable().default(null)});
const receipt=receiptFrom({operation_id:z.string(),order_id:z.string(),revision:z.string(),request_id:z.string(),decision_id:z.string(),result:z.string(),awaiting_clinic_approval:z.boolean(),review_status:z.string(),folio:z.string().nullable()});
export async function registrar({app,pool,config}){
 const routes=new Map([['/api/v1/captura/ordenes/:id/aprobacion-clinica/solicitar',false],['/api/v1/captura/ordenes/:id/aprobacion-clinica/resolver',true]]);
 app.addHook('preValidation',async req=>{
  if(!routes.has(req.routeOptions.url))return;
  await readOnly(pool,async c=>{
   const auth=await authFor(c,config,req.cookies.innovatech_session),contextId=parse(uuid,req.headers['x-order-context']??req.body?.context_id);
   if(req.body?.context_id&&req.body.context_id!==contextId)throw new ApiError(403,'NO_AUTORIZADO');
   const{context}=await customerContext(c,auth,contextId);
   if(routes.get(req.routeOptions.url)?context.kind!=='clinic_admin':!['clinic_staff','clinic_dentist'].includes(context.kind))throw new ApiError(403,'NO_AUTORIZADO');
  });
 });
 readRoute(app,pool,config)('/api/v1/captura/ordenes/:id/aprobacion-clinica',null,async(c,req,auth)=>{
  const p=parse(params,req.params),q=parse(z.strictObject({context_id:uuid}),req.query);
  if(req.headers['x-order-context']&&req.headers['x-order-context']!==q.context_id)throw new ApiError(403,'NO_AUTORIZADO');
  const{order,request,context}=await leerSolicitudAprobacionClinica(c,config,auth,{orderId:p.id,contextId:q.context_id});
  return{order_id:order.id,revision:String(order.revision),request_id:request.id,requested_by:request.requested_by,requested_at:request.requested_at,awaiting_clinic_approval:true,
   canResolve:context.kind==='clinic_admin',folio:null};
 });
 const command=commandRoute(app,pool,config);
 for(const[path,resolving]of routes)command(path,{name:resolving?'resolverAprobacionClinica':'solicitarAprobacionClinica',params,schema:resolving?decisionBody:requestBody,permissions:null,receipt,csrfPrimero:true,
  authorize:async({client:c,auth,params:p,body,lock})=>{
   let order;
   if(resolving){const scope=await leerSolicitudAprobacionClinica(c,config,auth,{orderId:p.id,contextId:body.context_id,lock,requestId:body.request_id});if(scope.context.kind!=='clinic_admin')throw new ApiError(403,'NO_AUTORIZADO');order=scope.order;}
   else order=(await autorizarArchivosCaptura(c,config,auth,{orderId:p.id,contextId:body.context_id,lock})).order;
   if(lock&&resolving&&body.result==='aprobada'){
    const header=(await c.query('SELECT h.patient_reference,h.requesting_dentist_id FROM orders o JOIN order_header_versions h ON(h.laboratory_id,h.order_id,h.header_revision)=(o.laboratory_id,o.id,o.header_revision)WHERE o.laboratory_id=$1 AND o.id=$2',[config.labId,order.id])).rows[0];
    await bloquearClaveDuplicadoCaptura(c,config,{dentistId:header.requesting_dentist_id,patientReference:header.patient_reference});
   }
  },
  record:async({client:c,params:p,body})=>{
   const o=(await c.query('SELECT o.customer_id,h.requesting_dentist_id FROM orders o JOIN order_header_versions h ON(h.laboratory_id,h.order_id,h.header_revision)=(o.laboratory_id,o.id,o.header_revision)WHERE o.laboratory_id=$1 AND o.id=$2',[config.labId,p.id])).rows[0];
   return{contract_version:2,customer_id:o.customer_id,context_id:body.context_id,requesting_dentist_id:o.requesting_dentist_id,capture_schema:'captura-v1',order_id:p.id};
  },
  execute:async({client:c,auth,key,params:p,body})=>{
   try{
    const result=resolving?await resolverAprobacionClinica(c,config,{auth,key,orderId:p.id,body}):await registrarPendienteAprobacionClinica(c,config,{auth,key,orderId:p.id,contextId:body.context_id,expectedRevision:body.expected_revision});
    await c.query('SET CONSTRAINTS capture_clinic_request_complete IMMEDIATE');
    return{status:200,result,reference:p.id};
   }catch(e){
    const codes={NO_AUTORIZADO:403,REVISION_CAMBIO:409,TRANSICION_INVALIDA:409,CONFIGURACION_PENDIENTE:409,APROBACION_CLINICA_PENDIENTE:409,SOLICITUD_CLINICA_INCOMPLETA:422};
    if(e.code==='23514'&&Object.hasOwn(codes,e.constraint))throw new ApiError(codes[e.constraint],e.constraint);
    throw e;
   }
  },
  onRejected:async({client:c,auth,key,error})=>{if(error instanceof ApiError&&error.duplicateRejection)await registrarRechazoDuplicadoCaptura(c,config,auth,{key,rejection:error.duplicateRejection});},
 });
}
