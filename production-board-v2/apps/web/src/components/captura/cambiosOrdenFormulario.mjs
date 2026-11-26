import {longitudTexto} from '../../../../../shared/captura-textos.mjs';
const positive=x=>typeof x==='string'&&/^[1-9][0-9]*$/.test(x);
const reason=value=>typeof value==='string'?value.trim():'';
const validReason=value=>longitudTexto(value)>0&&longitudTexto(value)<=500;
const error=message=>({error:message});
export function prepararSolicitudOrden({orderId,contextId,metadata,kind,text,requestId=null,requestedChanges=null}){
 if(!orderId||!contextId||!metadata)return error('Consulta la orden y su contexto actual.');
 const base=`/captura/ordenes/${orderId}/solicitudes-cambio`;
 if(kind==='cambio'||kind==='cancelacion'){
  if(!metadata.actor?.can_request)return error('No puedes solicitar cambios en este contexto.');
  if(kind==='cancelacion'&&metadata.terminated)return error('Una orden terminada no admite solicitud de cancelación.');
  if(!positive(metadata.order_revision)||!validReason(text))return error('Escribe un motivo de 1 a 500 caracteres.');
  return {path:base,body:{context_id:contextId,expected_order_revision:metadata.order_revision,request_kind:kind,reason:reason(text),...(kind==='cambio'&&requestedChanges?{requested_changes:requestedChanges}:{})}};
 }
 const item=metadata.items.find(r=>r.id===requestId);
 if(!item||item.status!=='abierta'||!positive(item.revision))return error('La solicitud ya no está abierta. Actualiza su estado.');
 if(kind==='retirar'){
  if(!metadata.actor?.can_request||item.requested_by!==metadata.actor.user_id)return error('Solo el autor puede retirar esta solicitud.');
  return {path:`${base}/${item.id}/retirar`,body:{context_id:contextId,expected_revision:item.revision}};
 }
 if(kind==='rechazar'||kind==='aplicar'){
  if(!metadata.actor?.can_resolve||!validReason(text))return error('El revisor autorizado debe explicar el resultado, de 1 a 500 caracteres.');
  if(kind==='aplicar'){
   const cap=metadata.actor.can_apply;
   const allowed=cap===true||cap?.[item.request_kind]===true;
   if(!allowed||item.can_apply===false||item.request_kind==='cancelacion'&&metadata.terminated||item.request_kind==='cambio'&&!item.requested_changes)return error('La aplicación controlada de esta solicitud no está disponible.');
   if(metadata.order_revision!==item.base_order_revision)return error('La orden cambió: debes revisar la solicitud y sus datos actuales.');
  }
  return {path:`${base}/${item.id}/resolver`,body:{context_id:contextId,expected_revision:item.revision,status:kind==='aplicar'?'aplicada':'rechazada',reason:reason(text),...(kind==='aplicar'?{expected_order_revision:metadata.order_revision}:{})}};
 }
 return error('Selecciona una acción disponible.');
}
export function prepararVigenciaTrabajo({orderId,contextId,metadata,workId,restore,reasonCode,text}){
 const item=metadata?.items?.find(w=>w.work_id===workId);
 if(!item||(restore?item.can_restore:item.can_retire)!==true)return error('Esta acción no está disponible para el trabajo actual.');
 if(![metadata.order_revision,metadata.admin_revision,item.work_revision].every(positive))return error('Actualiza las revisiones de la orden.');
 const reasons=restore?metadata.restore_reasons:metadata.retire_reasons;
 if(!reasons.some(r=>r.code===reasonCode)||!validReason(text))return error('Selecciona un motivo vigente y explica de 1 a 500 caracteres.');
 return {path:`/captura/ordenes/${orderId}/trabajos/${workId}/${restore?'restauracion':'retiro'}`,body:{context_id:contextId,expected_revision:metadata.admin_revision,expected_order_revision:metadata.order_revision,expected_work_revision:item.work_revision,reason_code:reasonCode,reason:reason(text)}};
}
