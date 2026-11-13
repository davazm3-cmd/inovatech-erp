import {leerOrdenCaptura} from '../dominio/captura-ordenes.js';
import {customerContext} from '../customer-access.js';
import {ApiError} from '../security.js';
import{z}from'zod';import{uuid,motivoCaptura}from'../contracts.js';import{commandRoute,receiptFrom,revision}from'../comun.js';import{incorporarOrdenCaptura}from'../dominio/captura-incorporacion.js';
export async function registrar({app,pool,config}){
 const command=commandRoute(app,pool,config);command('/api/v1/captura/ordenes/:id/incorporacion',{
 name:'incorporarOrdenCaptura',params:z.strictObject({id:uuid}),permissions:['ordenes.revisar'],schema:z.strictObject({context_id:uuid,expected_revision:revision,expected_order_revision:revision,quote_revision:revision,work_ids:z.array(uuid).min(1).max(50).refine(ids=>new Set(ids).size===ids.length).nullable().optional().default(null),
  // Ruta alterna elegida por quien revisa (decisión de David, 2026-11-12, hallazgo 10): motivo obligatorio si cambia la ruta.
  rutas:z.array(z.strictObject({work_id:uuid,route_id:uuid,reason:motivoCaptura().min(1).optional()})).max(50).refine(r=>new Set(r.map(x=>x.work_id)).size===r.length).optional()}),
 receipt:receiptFrom({operation_id:uuid,order_id:uuid,revision,admin_revision:revision,units:z.array(z.strictObject({unit_id:uuid,unit_code:z.string(),work_id:uuid,station:z.string()}))}),
 authorize:async({client:c,auth,params,body})=>{const r=await customerContext(c,auth,body.context_id);if(r.context.kind!=='lab_staff')throw new ApiError(403,'NO_AUTORIZADO');await leerOrdenCaptura(c,config,auth,params.id,body.context_id);},
 record:async({client:c,auth,params,body})=>{const dto=await leerOrdenCaptura(c,config,auth,params.id,body.context_id);return{contract_version:2,customer_id:dto.customer_id,context_id:body.context_id,requesting_dentist_id:dto.header.requesting_dentist_id,capture_schema:'captura-v1',order_id:params.id};},
 execute:({client:c,auth,key,params,body})=>incorporarOrdenCaptura(c,config,auth,{orderId:params.id,contextId:body.context_id,expectedRevision:body.expected_revision,expectedOrderRevision:body.expected_order_revision,quoteRevision:body.quote_revision,workIds:body.work_ids,rutas:body.rutas,key})
 });
}
