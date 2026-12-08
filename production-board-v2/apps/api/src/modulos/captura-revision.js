import {leerOrdenCaptura} from '../dominio/captura-ordenes.js';
import {bloquearClaveDuplicadoCaptura,registrarRechazoDuplicadoCaptura} from '../dominio/captura-duplicados.js';
import {mensajeObservacionesLargas} from '../../../../shared/captura-textos.mjs';
import {z} from 'zod';import {uuid,textoCaptura,motivoCaptura} from '../contracts.js';
import {commandRoute,receiptFrom,revision,isoDate,guarded} from '../comun.js';
import {aceptarPedidoCaptura,devolverPedidoCaptura} from '../dominio/captura-revision.js';
import {aceptarYProducirCaptura} from '../dominio/captura-incorporacion.js';
const observaciones=textoCaptura(4000,mensajeObservacionesLargas).min(1);
const trabajoDevuelto=z.strictObject({work_id:uuid,return_note:textoCaptura(4000,mensajeObservacionesLargas).min(1).nullable().optional().default(null)});
const base={context_id:uuid,expected_revision:revision,expected_order_revision:revision};
const commitment=z.strictObject({work_id:uuid,committed_due_date:isoDate,requested_due_date_response:z.enum(['aceptada','contrapropuesta']).nullable(),
 reason_code:z.string().regex(/^[a-z0-9][a-z0-9_.-]{0,39}$/).nullable(),reason:motivoCaptura().min(1).nullable()});
export {commitment as compromisoAceptacionCaptura};
export const compromisoActualizacionCaptura=z.union([commitment,commitment.omit({work_id:true}).extend({client_work_key:uuid})]);
const errors=Object.fromEntries(['NO_AUTORIZADO','TRANSICION_INVALIDA','REVISION_CAMBIO','ACEPTACION_INCOMPLETA'].map(code=>[code,[code==='NO_AUTORIZADO'?403:409,code,code]]));
export async function registrar({app,pool,config}){
 const command=commandRoute(app,pool,config),common={params:z.strictObject({id:uuid}),permissions:['ordenes.revisar'],
  receipt:receiptFrom({operation_id:uuid,order_id:uuid,revision,review_id:uuid,admin_revision:revision,units:z.array(z.strictObject({unit_id:uuid,unit_code:z.string(),work_id:uuid,station:z.string()}))}),
  record:async({client,auth,params,body})=>{const dto=await leerOrdenCaptura(client,config,auth,params.id,body.context_id);return {contract_version:2,customer_id:dto.customer_id,context_id:body.context_id,requesting_dentist_id:dto.header.requesting_dentist_id,capture_schema:'captura-v1',order_id:params.id};},
  authorize:async({client,auth,params,body,lock})=>{const dto=await leerOrdenCaptura(client,config,auth,params.id,body.context_id);if(lock)await bloquearClaveDuplicadoCaptura(client,config,{dentistId:dto.header.requesting_dentist_id,patientReference:dto.header.patient_reference});},
  onRejected:async({client,auth,key,error})=>{if(error.duplicateRejection)await registrarRechazoDuplicadoCaptura(client,config,auth,{key,rejection:error.duplicateRejection});}};
 command('/api/v1/captura/ordenes/:id/aceptacion',{...common,name:'aceptarPedidoCaptura',
  schema:z.strictObject({...base,quote_revision:revision.nullable().optional().default(null),quote_total_visto:z.string().regex(/^-?[0-9]+\.[0-9]{2}$/).nullable().optional().default(null),priority:z.enum(['normal','alta']),site_id:uuid.nullable(),
   observations:observaciones.nullable(),commitments:z.array(commitment).min(1),pasar_a_produccion:z.boolean().optional().default(false),
   work_ids:z.array(uuid).min(1).max(50).refine(ids=>new Set(ids).size===ids.length).nullable().optional().default(null),
   // Ruta alterna por trabajo al pasar a producción (decisión de David, 2026-11-12, hallazgo 10); motivo obligatorio si cambia la ruta.
   rutas:z.array(z.strictObject({work_id:uuid,route_id:uuid,reason:motivoCaptura().min(1).optional()})).max(50).refine(r=>new Set(r.map(x=>x.work_id)).size===r.length).optional()}).refine(b=>!b.rutas?.length||b.pasar_a_produccion,'rutas exige pasar_a_produccion'),
  execute:async({client,auth,key,params,body})=>{const run=body.pasar_a_produccion?aceptarYProducirCaptura:aceptarPedidoCaptura;
   return{status:200,result:await guarded(errors,()=>run(client,config,{auth,key,orderId:params.id,body})),reference:params.id};}});
 command('/api/v1/captura/ordenes/:id/devolucion',{...common,name:'devolverPedidoCaptura',schema:z.strictObject({...base,observations:textoCaptura(4000,mensajeObservacionesLargas),flagged_works:z.array(trabajoDevuelto).default([])}),
  execute:async({client,auth,key,params,body})=>({status:200,result:await guarded(errors,()=>devolverPedidoCaptura(client,config,{auth,key,orderId:params.id,body})),reference:params.id})});
}
