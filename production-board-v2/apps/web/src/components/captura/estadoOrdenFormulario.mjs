import {longitudTexto} from '../../../../../shared/captura-textos.mjs';
import {textoCasoCancelacion} from '../../../../../shared/captura-casos.mjs';
export const RUTAS_ESTADO_CAPTURA={cancelar:'cancelacion',descancelar:'descancelacion',reabrir:'reabrir-revision',anular_devolucion:'anular-devolucion',incorporar:'incorporacion'};
export function prepararAccionEstadoCaptura({metadata,action,reasonCode='',reasonText='',relatedOrderId='',selectedWorkIds=[],rutas}){
 if(!metadata?.capabilities?.[action]?.allowed)return{error:'La acción no está disponible en el estado actual.'};
 const body={context_id:metadata.context_id,expected_revision:metadata.admin_revision};
 if(action==='incorporar'){
  if(rutas===false)return{error:'Cada ruta alterna elegida lleva su motivo (hasta 500 caracteres).'};
  const inc=metadata.incorporation;if(!inc?.quote_revision||!metadata.revision)return{error:'Falta el número de revisión actual de cotización o de orden.'};
  if(inc.mode==='por_trabajos'&&(!selectedWorkIds.length||new Set(selectedWorkIds).size!==selectedWorkIds.length||selectedWorkIds.some(id=>!inc.pending_works.some(w=>w.work_id===id))))return{error:'Selecciona los trabajos pendientes que entrarán a producción.'};
  return{path:`/captura/ordenes/${metadata.order_id}/incorporacion`,body:{...body,expected_order_revision:metadata.revision,quote_revision:inc.quote_revision,work_ids:inc.mode==='orden_completa'?null:selectedWorkIds,...(rutas?.length?{rutas}:{})}};
 }
 const reason=(action==='cancelar'?metadata.cancellation_reasons:metadata.correction_reasons)?.find(r=>r.code===reasonCode);
 if(!reason)return{error:'Selecciona un motivo disponible.'};const text=reasonText.trim();if(!longitudTexto(text)||longitudTexto(text)>500)return{error:'Explica el motivo en 1 a 500 caracteres.'};
 if(action==='cancelar'&&reason.requires_related_order&&!metadata.related_orders?.some(o=>o.order_id===relatedOrderId))return{error:'Selecciona la orden relacionada que puede consultar.'};
 return{path:`/captura/ordenes/${metadata.order_id}/${RUTAS_ESTADO_CAPTURA[action]}`,body:{...body,reason_code:reason.code,reason_text:text,...(action==='cancelar'?{related_order_id:reason.requires_related_order?relatedOrderId:null}:{})}};
}
// R-191 / SPEC §10.22 «Cancelar»: texto exacto de la confirmación. Sin «no se puede deshacer».
export function textoConfirmacionCancelacion(metadata){
 // David, 2026-12-09: con unidades de producción la orden cancelada ya no se descancela (R-195, R-197).
 const folio=metadata?.folio||'sin folio',partes=[`Cancelar la orden ${folio}. Dejará de contar para finanzas y su desglose quedará en la historia.${metadata?.in_production?'':' Un administrador puede descancelarla mientras no esté terminada.'}`];
 if(metadata?.case_other_orders>0)partes.push(textoCasoCancelacion(metadata.case_other_orders));
 if(metadata?.in_production)partes.push('Sus unidades de producción se cerrarán sin marcarse entregadas y la orden ya no se podrá descancelar.');
 return partes.join(' ');
}
