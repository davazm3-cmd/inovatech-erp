import {longitudTexto} from '../../../../../shared/captura-textos.mjs';

export function prepararCancelacionTrabajo({order,metadata,workId,reasonCode,reasonText,relatedOrderId=''}) {
 if (!order?.cycle?.frozen_at || order.cycle.cancelled_at || order.cycle.delivered_at || order.awaiting_clinic_approval || !metadata?.capabilities?.cancelar?.allowed) return {error:'La cancelación individual no está disponible en este estado.'};
 if ((order.works?.length??0)<2) return {error:'El último trabajo vigente requiere cancelar la orden completa.'};
 const work=order.works.find(w=>w.work_id===workId);
 if (!work) return {error:'Seleccione un trabajo vigente de esta orden.'};
 const reason=metadata.cancellation_reasons?.find(r=>r.code===reasonCode);
 if (!reason) return {error:'Seleccione un motivo disponible.'};
 const text=reasonText.trim();
 if (!longitudTexto(text)||longitudTexto(text)>500) return {error:'Explique el motivo en 1 a 500 caracteres.'};
 if (reason.requires_related_order && !metadata.related_orders?.some(o=>o.order_id===relatedOrderId)) return {error:'Seleccione la orden relacionada que puede consultar.'};
 if (!order.revision||!order.admin_revision||!work.work_revision||metadata.revision!==order.revision||metadata.admin_revision!==order.admin_revision) return {error:'La orden cambió. Actualice las acciones antes de continuar.'};
 return {path:`/captura/ordenes/${order.order_id}/trabajos/${workId}/cancelacion`,body:{context_id:metadata.context_id,expected_revision:order.admin_revision,expected_order_revision:order.revision,expected_work_revision:work.work_revision,reason_code:reason.code,reason_text:text,related_order_id:reason.requires_related_order?relatedOrderId:null}};
}
