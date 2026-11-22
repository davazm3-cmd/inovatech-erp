import {prepararSolicitudOrden} from './cambiosOrdenFormulario.mjs';
import {longitudTexto} from '../../../../../shared/captura-textos.mjs';
export function prepararResultadoSolicitud({orderId,contextId,metadata,kind,text,requestId=null,cancellation=null,requestedChanges=null}){
 const result=prepararSolicitudOrden({orderId,contextId,metadata,kind,text,requestId,requestedChanges});if(result.error||kind!=='aplicar')return result;
 const item=metadata.items.find(r=>r.id===requestId);if(item.request_kind!=='cancelacion')return result;
 const reason=metadata.cancellation?.reasons?.find(r=>r.code===cancellation?.reason_code),reasonText=cancellation?.reason_text?.trim();
 if(!reason||!longitudTexto(reasonText)||longitudTexto(reasonText)>500)return {error:'Selecciona un motivo vigente y escribe de 1 a 500 caracteres.'};
 const related=cancellation?.related_order_id||null;
 if(reason.requires_related&&!related)return {error:'Selecciona la orden relacionada exigida por el motivo.'};
 if(related&&!metadata.cancellation.related_orders.some(o=>o.id===related))return {error:'Selecciona una orden relacionada disponible del mismo cliente.'};
 return {...result,body:{...result.body,cancellation:{reason_code:reason.code,reason_text:reasonText,related_order_id:related}}};
}
