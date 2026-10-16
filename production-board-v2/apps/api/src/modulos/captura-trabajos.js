import {reconciliarVigenciaAceptada}from '../dominio/captura-edicion-adaptadores.js';
import {avisarCambioCaptura}from '../dominio/captura-avisos-cambio.js';
import {compromisoAceptacionCaptura}from './captura-revision.js';
import {z} from 'zod';
import {uuid,textoCaptura,motivoCaptura} from '../contracts.js';
import {commandRoute,receiptFrom,revision,guarded} from '../comun.js';
import {leerOrdenCaptura} from '../dominio/captura-ordenes.js';
import {cambiarVigenciaTrabajoCaptura} from '../dominio/captura-trabajos.js';
import {cancelarTrabajoConUpCaptura} from '../dominio/captura-cancelacion-trabajo.js';
const errors=Object.fromEntries(['NO_AUTORIZADO','TRANSICION_INVALIDA','REVISION_CAMBIO','ORDEN_TERMINADA','ORDEN_ENTREGADA'].map(code=>[code,[code==='NO_AUTORIZADO'?403:409,code,code]]));
export async function registrar({app,pool,config,reconciliarAceptacion=reconciliarVigenciaAceptada,avisarClinica=avisarCambioCaptura}){
 const command=commandRoute(app,pool,config),schema=z.strictObject({context_id:uuid,expected_revision:revision,expected_order_revision:revision,expected_work_revision:revision,reason_code:z.string().regex(/^[a-z0-9][a-z0-9_.-]{0,39}$/),reason:motivoCaptura().min(1),acceptance_commitments:z.array(compromisoAceptacionCaptura).default([])});
 for(const restore of [false,true])command(`/api/v1/captura/ordenes/:id/trabajos/:workId/${restore?'restauracion':'retiro'}`,{
  name:restore?'restaurarTrabajoCaptura':'retirarTrabajoCaptura',permissions:['ordenes.gestionar'],params:z.strictObject({id:uuid,workId:uuid}),schema,
  receipt:receiptFrom({operation_id:uuid,order_id:uuid,work_id:uuid,revision,retired:z.boolean()}),
  authorize:async({client,auth,params,body})=>{await leerOrdenCaptura(client,config,auth,params.id,body.context_id);},
  record:async({client,auth,params,body})=>{const dto=await leerOrdenCaptura(client,config,auth,params.id,body.context_id);return {contract_version:2,customer_id:dto.customer_id,context_id:body.context_id,requesting_dentist_id:dto.header.requesting_dentist_id,capture_schema:'captura-v1',order_id:params.id};},
  execute:async({client,auth,key,params,body})=>({status:200,result:await guarded(errors,()=>cambiarVigenciaTrabajoCaptura(client,config,{auth,key,orderId:params.id,workId:params.workId,body,restore,reconciliarAceptacion,avisarClinica})),reference:params.id})});
 command('/api/v1/captura/ordenes/:id/trabajos/:workId/cancelacion',{
  name:'cancelarTrabajoCaptura',permissions:['ordenes.cancelar'],params:z.strictObject({id:uuid,workId:uuid}),
  schema:z.strictObject({context_id:uuid,expected_revision:revision,expected_order_revision:revision,expected_work_revision:revision,
   reason_code:z.string().regex(/^[a-z0-9][a-z0-9_.-]{0,39}$/),reason_text:motivoCaptura().min(1),related_order_id:uuid.nullable().optional().default(null)}),
  receipt:receiptFrom({operation_id:uuid,order_id:uuid,work_id:uuid,revision,admin_revision:revision,units:z.array(z.string())}),
  authorize:async({client,auth,params,body})=>{await leerOrdenCaptura(client,config,auth,params.id,body.context_id);},
  record:async({client,auth,params,body})=>{const dto=await leerOrdenCaptura(client,config,auth,params.id,body.context_id);return{contract_version:2,customer_id:dto.customer_id,context_id:body.context_id,requesting_dentist_id:dto.header.requesting_dentist_id,capture_schema:'captura-v1',order_id:params.id};},
  execute:async({client,auth,key,params,body})=>cancelarTrabajoConUpCaptura(client,config,{auth,key,orderId:params.id,workId:params.workId,body})});
}
