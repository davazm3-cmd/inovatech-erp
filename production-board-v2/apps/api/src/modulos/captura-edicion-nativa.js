import{reporteClinicoReceiptShape}from'../dominio/captura-motivos-contrato.js';
import {autorizarEdicionMonetariaPortal}from '../dominio/captura-edicion-portal.js';
import {compromisoActualizacionCaptura}from './captura-revision.js';
import {cotizarEdicionLaboratorio,actualizarAceptacionEdicion}from '../dominio/captura-edicion-adaptadores.js';
import {avisarCambioCaptura}from '../dominio/captura-avisos-cambio.js';
import {z} from 'zod';
import {ApiError,authFor} from '../security.js';
import {uuid} from '../contracts.js';
import {commandRoute,receiptFrom,revision,readOnly,guarded} from '../comun.js';
import {customerContext} from '../customer-access.js';
import {cuerpoEditarBorradorCaptura} from '../dominio/captura-ordenes-contrato.js';
import {autorizarEdicionNativa,editarOrdenCapturaNativa} from '../dominio/captura-edicion-nativa.js';
import {bloquearClaveDuplicadoCaptura,registrarRechazoDuplicadoCaptura} from '../dominio/captura-duplicados.js';
export const MOTIVO_AUTOMATICO_LABORATORIO='Completada por el laboratorio al revisar';
const route='/api/v1/captura/ordenes/:id/edicion',params=z.strictObject({id:uuid});
export async function registrar({app,pool,config,cotizarEdicion=cotizarEdicionLaboratorio,actualizarAceptacion=actualizarAceptacionEdicion,avisarContraparte=avisarCambioCaptura}){
 app.addHook('preValidation',async req=>{if(req.routeOptions.url!==route)return;await readOnly(pool,async c=>{
  const auth=await authFor(c,config,req.cookies.innovatech_session),id=req.headers['x-order-context']||req.body?.edit?.context_id;
  if(req.body?.edit?.context_id&&id!==req.body.edit.context_id)throw new ApiError(403,'NO_AUTORIZADO');
  const {context}=await customerContext(c,auth,id);if(!context.permissions.includes('orders.create'))throw new ApiError(403,'NO_AUTORIZADO');
  // V-259 y V-260 (CA-172): vaciar un campo obligatorio o guardar sin motivo se rechaza con 422 y el texto de la SPEC.
  const edit=req.body?.edit,vacio=v=>typeof v==='string'&&!v.trim();
  if(vacio(edit?.header?.patient_reference))throw new ApiError(422,'CAMPO_OBLIGATORIO','El nombre del paciente es obligatorio: no se puede dejar vacío.');
  // Motivo opcional para el laboratorio (David, 2026-12-07): «Terminar orden para aprobar» guarda sin motivo y queda el texto automático.
  // La clínica sigue obligada a decir qué corrigió o por qué cambia el pedido.
  if(context.kind==='lab_staff'&&edit&&typeof edit==='object'&&(edit.reason===undefined||edit.reason===null||vacio(edit.reason)))edit.reason=MOTIVO_AUTOMATICO_LABORATORIO;
  if(vacio(edit?.reason)&&!(req.body?.reenviar===true&&context.kind!=='lab_staff'))throw new ApiError(422,'MOTIVO_REQUERIDO','Escribe el motivo del cambio.');
  if(req.body?.reenviar===true&&context.kind!=='lab_staff'&&
   (typeof req.body?.edit?.reason!=='string'||!req.body.edit.reason.trim()))
   throw new ApiError(422,'MOTIVO_REQUERIDO','Escribe qué corrigió (hasta 500 caracteres).');
 });});
 const errors=Object.fromEntries(['NO_AUTORIZADO','REVISION_CAMBIO','PEDIDO_ACEPTADO','PRECIO_CONGELADO','TRANSICION_INVALIDA'].map(code=>[code,[code==='NO_AUTORIZADO'?403:409,code,code]]));
 commandRoute(app,pool,config)(route,{name:'editarCapturaOrden',isolation:'repeatable-read',permissions:null,params,
  schema:z.strictObject({edit:cuerpoEditarBorradorCaptura,expected_admin_revision:revision,reenviar:z.boolean().default(false),quote_reference:z.string().min(1).max(4096).nullable().default(null),acceptance_commitments:z.array(compromisoActualizacionCaptura).default([])}),
  receipt:receiptFrom({...reporteClinicoReceiptShape,operation_id:uuid,order_id:uuid,revision,header_revision:revision,admin_revision:revision,works:z.array(z.object({client_work_key:uuid,work_id:uuid,work_revision:revision})),review_status:z.string(),folio:z.string().nullable()}),
  authorize:async({client,auth,params,body,lock})=>{
   const {dto}=await autorizarEdicionNativa(client,config,auth,{orderId:params.id,contextId:body.edit.context_id,body:body.edit});
   if(body.quote_reference)await autorizarEdicionMonetariaPortal(client,config,auth,{orderId:params.id,contextId:body.edit.context_id,body:body.edit});
   if(lock){await bloquearClaveDuplicadoCaptura(client,config,{dentistId:dto.header.requesting_dentist_id,patientReference:dto.header.patient_reference});await bloquearClaveDuplicadoCaptura(client,config,{dentistId:body.edit.header.requesting_dentist_id,patientReference:body.edit.header.patient_reference});}
  },
  record:async({client,auth,params,body})=>{const {dto}=await autorizarEdicionNativa(client,config,auth,{orderId:params.id,contextId:body.edit.context_id});return {contract_version:2,customer_id:dto.customer_id,context_id:body.edit.context_id,requesting_dentist_id:body.edit.header.requesting_dentist_id,capture_schema:'captura-v1',order_id:params.id};},
  onRejected:async({client,auth,key,error})=>{if(error.duplicateRejection)await registrarRechazoDuplicadoCaptura(client,config,auth,{key,rejection:error.duplicateRejection});},
  execute:async({client,auth,key,params,body})=>({status:200,result:await guarded(errors,()=>editarOrdenCapturaNativa(client,config,{auth,key,orderId:params.id,body:body.edit,expectedAdminRevision:body.expected_admin_revision,reenviar:body.reenviar,quoteReference:body.quote_reference,acceptanceCommitments:body.acceptance_commitments,cotizarEdicion,actualizarAceptacion,avisarContraparte})),reference:params.id})});
}
