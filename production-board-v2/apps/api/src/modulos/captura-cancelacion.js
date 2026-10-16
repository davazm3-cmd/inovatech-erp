import {cancelarOrdenCapturaIntegrada}from '../dominio/captura-cancelacion-integracion.js';
import {autorizarArchivosCaptura} from '../dominio/captura-archivos.js';
import {leerOrdenCaptura} from '../dominio/captura-ordenes.js';
import {labScope} from '../comun.js';
import {ApiError} from '../security.js';
import{z}from'zod';import{uuid,textoCaptura,motivoCaptura}from'../contracts.js';import{commandRoute,receiptFrom,revision}from'../comun.js';
import{descancelarCaptura,compensarRevisionCaptura}from'../dominio/captura-cancelacion.js';
const params=z.strictObject({id:uuid}),base={context_id:uuid,expected_revision:revision,reason_code:z.string().min(1).max(80),reason_text:motivoCaptura().min(1)},receipt=receiptFrom({operation_id:z.string(),order_id:z.string(),revision:z.string(),admin_revision:z.string()});
export async function registrar({app,pool,config}){
 const command=commandRoute(app,pool,config);
 for(const[suffix,name,action]of[['cancelacion','cancelarOrdenCaptura','cancelar'],['descancelacion','descancelarOrdenCaptura','descancelar'],['reabrir-revision','reabrirRevisionCaptura','reabrir'],['anular-devolucion','anularDevolucionCaptura','anular_devolucion']])command(`/api/v1/captura/ordenes/:id/${suffix}`,{
  name,params,permissions:null,schema:z.strictObject({...base,...(action==='cancelar'?{related_order_id:uuid.nullable().optional().default(null)}:{})}),receipt,
  authorize:async({client:c,auth,params,body})=>{const access=await autorizarArchivosCaptura(c,config,auth,{orderId:params.id,contextId:body.context_id});if(access.portal){if(action!=='cancelar'||!access.resolved.context.permissions.includes('orders.create'))throw new ApiError(403,'NO_AUTORIZADO');}else if(!labScope(auth,action==='cancelar'?'ordenes.cancelar':'ordenes.administrar'))throw new ApiError(403,'NO_AUTORIZADO');},
  record:async({client:c,auth,params,body})=>{const dto=await leerOrdenCaptura(c,config,auth,params.id,body.context_id);return{contract_version:2,customer_id:dto.customer_id,context_id:body.context_id,requesting_dentist_id:dto.header.requesting_dentist_id,capture_schema:'captura-v1',order_id:params.id};},
  execute:async({client:c,auth,key,params,body})=>{
   const args={orderId:params.id,contextId:body.context_id,expectedRevision:body.expected_revision,reasonCode:body.reason_code,reasonText:body.reason_text,relatedOrderId:body.related_order_id,key};
   if(action==='cancelar')return cancelarOrdenCapturaIntegrada(c,config,auth,args);
   if(action==='descancelar')return descancelarCaptura(c,config,auth,args);
   return compensarRevisionCaptura(c,config,auth,{...args,action});
  }
 });
}
