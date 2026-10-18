import {ApiError} from '../security.js';
export const ESPERA_CLINICA_SQL=`EXISTS(SELECT 1 FROM order_clinic_approval_requests cr WHERE cr.laboratory_id=o.laboratory_id AND cr.order_id=o.id AND NOT EXISTS(SELECT 1 FROM order_clinic_approvals ca WHERE ca.laboratory_id=cr.laboratory_id AND ca.request_id=cr.id))`;
export const SOLICITANTE_ESPERA_SQL=`(SELECT cr.requested_by FROM order_clinic_approval_requests cr WHERE cr.laboratory_id=o.laboratory_id AND cr.order_id=o.id AND NOT EXISTS(SELECT 1 FROM order_clinic_approvals ca WHERE ca.laboratory_id=cr.laboratory_id AND ca.request_id=cr.id)ORDER BY cr.requested_at DESC,cr.id DESC LIMIT 1)`;
export async function cargarEsperaClinica(c,config,order){
 const flags=(await c.query(`SELECT ${ESPERA_CLINICA_SQL} AS clinic_approval_pending,${SOLICITANTE_ESPERA_SQL} AS clinic_approval_requested_by FROM orders o WHERE laboratory_id=$1 AND id=$2`,[config.labId,order.id??order.order_id])).rows[0];return{...order,...flags};
}
export function exigirAccesoEsperaClinica(order,context,userId,{write=false}={}){
 if(!order.clinic_approval_pending)return;
 if(!['clinic_admin','clinic_staff','clinic_dentist'].includes(context?.kind)||context.customer_id!==order.customer_id||!context.permissions?.includes('orders.read')||(context.kind!=='clinic_admin'&&order.clinic_approval_requested_by!==userId))throw new ApiError(403,'NO_AUTORIZADO');
 if(write)throw new ApiError(409,'APROBACION_CLINICA_PENDIENTE','El pedido espera la aprobación de la clínica.');
}
