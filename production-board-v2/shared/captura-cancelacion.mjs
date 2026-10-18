export function errorCancelacionCaptura({action,order,portal,canAdminister=false}){
 const e=(status,code)=>({status,code});
 if(action!=='cancelar'&&(portal||!canAdminister))return e(403,'NO_AUTORIZADO');
 if(order.delivered_at)return e(409,action==='cancelar'?'TRANSICION_INVALIDA':'ORDEN_TERMINADA');
 if(order.ever_terminated)return e(409,'ORDEN_TERMINADA');
 if(action==='cancelar'){
  if(order.cancelled_at)return e(409,'ORDEN_CANCELADA');
  if(order.review_status==='borrador'&&!order.published_at)return e(409,'TRANSICION_INVALIDA');
  if(portal&&(order.published_at&&order.review_status==='borrador'||order.approved_at||order.in_production))return e(409,'TRANSICION_INVALIDA');
 }else if(action==='descancelar'){
  if(!order.cancelled_at)return e(409,'TRANSICION_INVALIDA');
 }else if(action==='reabrir'){
  if(order.cancelled_at||!order.approved_at||order.in_production)return e(409,'TRANSICION_INVALIDA');
 }else if(action==='anular_devolucion'){
  if(order.cancelled_at||order.review_status!=='requiere_correccion'||order.in_production)return e(409,'TRANSICION_INVALIDA');
 }else return e(422,'TRANSICION_INVALIDA');return null;
}
export function validarRelacionCancelacionCaptura({order,related,requiresRelated}){
 if(requiresRelated&&!related)return{status:422,code:'ORDEN_RELACIONADA_REQUERIDA'};
 if(related&&(related.id===order.id||related.laboratory_id!==order.laboratory_id||related.customer_id!==order.customer_id))return{status:422,code:'ORDEN_RELACIONADA_INVALIDA'};return null;
}
