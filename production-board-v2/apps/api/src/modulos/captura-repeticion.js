import{reporteClinicoReceiptShape}from'../dominio/captura-motivos-contrato.js';
import {z} from 'zod';
import {uuid,textoCaptura,motivoCaptura} from '../contracts.js';
import {ApiError} from '../security.js';
import {commandRoute,readRoute,receiptFrom} from '../comun.js';
import {autorizarActorCaptura} from '../customer-access.js';
import {cuerpoBorradorCaptura} from '../dominio/captura-ordenes-contrato.js';
import {leerOriginalRepeticion,crearRepeticionCaptura,listarReferenciasRepeticion} from '../dominio/captura-repeticion.js';
import {bloquearClaveDuplicadoCaptura,registrarRechazoDuplicadoCaptura} from '../dominio/captura-duplicados.js';
const schema=z.strictObject({capture:cuerpoBorradorCaptura,original_order_revision:z.string().regex(/^[1-9][0-9]*$/).max(18),
 reason_code:z.string().max(40).refine(v=>v===''||/^[a-z0-9][a-z0-9_.-]*$/.test(v)).nullable().default(null),reason_text:motivoCaptura().nullable().default(null),
 nonconformity_id:uuid.nullable().default(null),rework_id:uuid.nullable().default(null),
 work_mappings:z.array(z.strictObject({original_work_id:uuid,client_work_key:uuid})).min(1)});
const receipt=receiptFrom({...reporteClinicoReceiptShape,operation_id:z.string(),order_id:z.string(),revision:z.string(),header_revision:z.string(),admin_revision:z.string(),
 folio:z.string().nullable(),quote_revision:z.string(),works:z.array(z.object({client_work_key:z.string(),work_id:z.string(),work_revision:z.string()}))});
const actorInput=capture=>({context_id:capture.context_id,customer_id:capture.customer_id,requesting_dentist_id:capture.header.requesting_dentist_id});
export async function registrar({app,pool,config}){
 readRoute(app,pool,config)('/api/v1/captura/ordenes/:id/repeticion/referencias',null,async(c,req,auth)=>{
  const params=z.strictObject({id:uuid}).parse(req.params),query=z.strictObject({context_id:uuid}).parse(req.query);
  if(req.headers['x-order-context']&&req.headers['x-order-context']!==query.context_id)throw new ApiError(403,'NO_AUTORIZADO');
  return listarReferenciasRepeticion(c,config,auth,{orderId:params.id,contextId:query.context_id});
 });
 commandRoute(app,pool,config)('/api/v1/captura/ordenes/:id/repeticiones',{
  name:'crearRepeticionCaptura',schema,params:z.strictObject({id:uuid}),permissions:['ordenes.crear'],receipt,
  authorize:async({client:c,auth,params,body,lock})=>{
   await leerOriginalRepeticion(c,config,auth,{originalOrderId:params.id,contextId:body.capture.context_id});
   await autorizarActorCaptura(c,config,auth,actorInput(body.capture),{lock});
   if(lock)await bloquearClaveDuplicadoCaptura(c,config,{dentistId:body.capture.header.requesting_dentist_id,patientReference:body.capture.header.patient_reference});
  },
  record:async({client:c,auth,body})=>{
   const authority=await autorizarActorCaptura(c,config,auth,actorInput(body.capture),{lock:false});
   return {contract_version:2,customer_id:authority.customer.id,context_id:authority.context.id,requesting_dentist_id:authority.dentist.id,capture_schema:'captura-v1',order_id:null};
  },
  execute:async({client:c,auth,key,params,body})=>{
   const result=await crearRepeticionCaptura(c,config,{auth,key,originalOrderId:params.id,body});
   return {status:201,result,reference:result.order_id};
  },
  onRejected:async({client:c,auth,key,error})=>{
   if(error instanceof ApiError&&error.duplicateRejection)await registrarRechazoDuplicadoCaptura(c,config,auth,{key,rejection:error.duplicateRejection});
  },
 });
}
