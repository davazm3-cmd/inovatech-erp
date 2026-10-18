import {ApiError} from '../security.js';
import {labToday} from '../comun.js';
import {autorizarPresupuestoCaptura} from './captura-presupuesto-ciclo.js';
import {leerCicloCaptura} from './captura-ciclo.js';
import {guardarOrdenCaptura} from './captura-ordenes.js';
import {vistaPreviaCotizacionCaptura,guardarCotizacionPortalReferenciadaCaptura} from './captura-cotizacion-registro.js';
import {registrarReferenciaCotizacionCaptura} from './captura-cotizacion-referencia.js';
const fail=(code,status=409)=>{throw new ApiError(status,code);};
export async function editarPresupuestoParaConversion(c,config,{auth,key,orderId,body,expectedRevision}){
 if(body.expected_revision!==String(expectedRevision))fail('REVISION_CAMBIO');
 return guardarOrdenCaptura(c,config,{auth,key,orderId,body,conversionPresupuesto:true});
}
export async function previsualizarConversionPresupuesto(c,config,{auth,key,orderId,body}){
 const {context}=await autorizarPresupuestoCaptura(c,config,auth,{orderId,contextId:body.context_id,lock:true});
 if(!['clinic_admin','independent_dentist','clinic_staff','clinic_dentist'].includes(context.kind))fail('NO_AUTORIZADO',403);
 const source=await leerCicloCaptura(c,config,orderId,{lock:true});
 if(String(source.revision)!==body.expected_revision)fail('REVISION_CAMBIO');
 if(source.review_status!=='borrador'||!source.published_at||source.discarded_at||source.cancelled_at||source.delivered_at||source.quote_valid_until<await labToday(c,config))fail('TRANSICION_INVALIDA');
 if(body.edit.context_id!==body.context_id||body.edit.customer_id!==source.customer_id)fail('NO_AUTORIZADO',403);
 const finance=['clinic_admin','independent_dentist'].includes(context.kind)&&context.permissions.includes('orders.economy.read');
 let preview,mapping,clinicalReport={};
 await c.query('SAVEPOINT conversion_quote_preview');
 try{
  const edited=await editarPresupuestoParaConversion(c,config,{auth,key,orderId,body:body.edit,expectedRevision:body.expected_revision});mapping=edited.works;clinicalReport={warnings:edited.warnings,suggestions:edited.suggestions};
  await c.query('SET CONSTRAINTS capture_tooth_state_valid,capture_line_valid,capture_line_tooth_valid,capture_connector_valid,capture_geometry_line,capture_geometry_tooth,capture_geometry_connector,capture_mouth_header,capture_mouth_state,check_capture_cycle_order,check_capture_cycle_admin,capture_clinical_message_bound,capture_clinical_reason_bound IMMEDIATE');
  if(finance)preview=await vistaPreviaCotizacionCaptura(c,config,orderId,{portal:true});
 }finally{await c.query('ROLLBACK TO SAVEPOINT conversion_quote_preview');await c.query('RELEASE SAVEPOINT conversion_quote_preview');}
 // Staff sees clinical validation only. Budget visibility never turns this edited proposal into economic authority.
 if(!finance)return{...clinicalReport,order_id:orderId,revision:body.expected_revision,clinical_valid:true,canReadAmounts:false,quote_reference:null};
 const referenced=await registrarReferenciaCotizacionCaptura(c,config,{auth,key,orderId,contextId:context.id,sourceRevision:body.expected_revision,body:body.edit,mapping,...preview});
 return{...clinicalReport,order_id:orderId,revision:body.expected_revision,clinical_valid:true,canReadAmounts:true,...referenced};
}
export async function aceptarCotizacionConversionPortal(c,config,{auth,key,orderId,contextId,reference,conversion}){
 if(!conversion?.mapping||!conversion.body||!conversion.sourceRevision)fail('COTIZACION_REQUERIDA');
 return guardarCotizacionPortalReferenciadaCaptura(c,config,{auth,key,orderId,contextId,reference,sourceRevision:conversion.sourceRevision,body:conversion.body,mapping:conversion.mapping});
}
