import{reporteClinicoReceiptShape}from'../dominio/captura-motivos-contrato.js';
import {z} from 'zod';
import {ApiError,authFor} from '../security.js';
import {uuid} from '../contracts.js';
import {commandRoute,receiptFrom,readOnly} from '../comun.js';
import {customerContext} from '../customer-access.js';
import {cuerpoEditarBorradorCaptura} from '../dominio/captura-ordenes-contrato.js';
import {conCotizacionSaneada} from '../dominio/captura-cotizacion-registro.js';
import {autorizarEdicionMonetariaPortal,vistaPreviaEdicionPortalCaptura} from '../dominio/captura-edicion-portal.js';
const path='/api/v1/captura/ordenes/:id/edicion/vista-previa';
export async function registrar({app,pool,config}){
 app.addHook('preValidation',async req=>{if(req.routeOptions.url!==path)return;await readOnly(pool,async c=>{
  const auth=await authFor(c,config,req.cookies.innovatech_session),id=req.headers['x-order-context']||req.body?.edit?.context_id;
  if(req.body?.edit?.context_id&&id!==req.body.edit.context_id)throw new ApiError(403,'NO_AUTORIZADO');
  const {context}=await customerContext(c,auth,id);if(!['clinic_admin','independent_dentist'].includes(context.kind)||!['orders.read','orders.create','orders.economy.read'].every(p=>context.permissions.includes(p)))throw new ApiError(403,'NO_AUTORIZADO');
 });});
 commandRoute(app,pool,config)(path,{name:'vistaPreviaEdicionCaptura',isolation:'repeatable-read',params:z.strictObject({id:uuid}),permissions:null,csrfPrimero:true,schema:z.strictObject({edit:cuerpoEditarBorradorCaptura}),
  receipt:receiptFrom({...reporteClinicoReceiptShape,quote_reference:z.string(),quote:z.unknown()}),
  authorize:({client,auth,params,body})=>autorizarEdicionMonetariaPortal(client,config,auth,{orderId:params.id,contextId:body.edit.context_id,body:body.edit}),
  record:async({client,auth,params,body})=>{const {dto}=await autorizarEdicionMonetariaPortal(client,config,auth,{orderId:params.id,contextId:body.edit.context_id});return {contract_version:2,customer_id:dto.customer_id,context_id:body.edit.context_id,requesting_dentist_id:body.edit.header.requesting_dentist_id,capture_schema:'captura-v1',order_id:params.id};},
  execute:async({client,auth,key,params,body})=>({status:200,result:conCotizacionSaneada(await vistaPreviaEdicionPortalCaptura(client,config,{auth,key,orderId:params.id,body:body.edit})),reference:params.id})});
}
