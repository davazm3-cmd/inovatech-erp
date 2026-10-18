import {ApiError} from '../security.js';
import {customerContext} from '../customer-access.js';
import {leerSolicitudAprobacionClinica} from './captura-aprobacion-clinica.js';
import {autorizarArchivosCaptura} from './captura-archivos.js';
export async function leerHistoriaAprobacionClinica(c,config,auth,{orderId,contextId}){
 const {context}=await customerContext(c,auth,contextId);if(!['clinic_admin','clinic_staff','clinic_dentist'].includes(context.kind)||!context.permissions.includes('orders.read'))throw new ApiError(403,'NO_AUTORIZADO');
 const o=(await c.query('SELECT o.id,o.customer_id,o.captured_by,cu.active FROM orders o JOIN customers cu ON(cu.laboratory_id,cu.id)=(o.laboratory_id,o.customer_id)WHERE o.laboratory_id=$1 AND o.id=$2',[config.labId,orderId])).rows[0];if(!o?.active||context.customer_id!==o.customer_id)throw new ApiError(403,'NO_AUTORIZADO');
 if(!(await c.query("SELECT 1 FROM customer_portal_settings WHERE laboratory_id=$1 AND customer_id=$2 AND capture_confirmed_at IS NOT NULL AND 'ordenes'=ANY(visibility)",[config.labId,o.customer_id])).rowCount)throw new ApiError(403,'NO_AUTORIZADO');
 const first=(await c.query('SELECT id FROM order_clinic_approval_requests WHERE laboratory_id=$1 AND order_id=$2 ORDER BY requested_at,id LIMIT 1',[config.labId,orderId])).rows[0];
 if(context.kind==='clinic_admin'){
  // Existing117 historic intent read explicitly permits current clinic admin read,
  // without orders.create or granting access to all private clinical order data.
  if(first)await leerSolicitudAprobacionClinica(c,config,auth,{orderId,contextId,requestId:first.id});
 }else{
  if(o.captured_by!==auth.user_id)throw new ApiError(403,'NO_AUTORIZADO');
  await autorizarArchivosCaptura(c,config,auth,{orderId,contextId});
 }
 const requests=(await c.query(`SELECT r.id,r.order_revision::text,r.header_revision::text,r.policy_revision::text,r.requested_by,u.display_name AS requested_by_name,r.requested_at,
 d.id AS decision_id,d.result,d.reason,d.decided_by,du.display_name AS decided_by_name,d.decided_at
 FROM order_clinic_approval_requests r JOIN users u ON(u.laboratory_id,u.id)=(r.laboratory_id,r.requested_by)
 LEFT JOIN order_clinic_approvals d ON(d.laboratory_id,d.request_id)=(r.laboratory_id,r.id)
 LEFT JOIN users du ON(du.laboratory_id,du.id)=(d.laboratory_id,d.decided_by)
 WHERE r.laboratory_id=$1 AND r.order_id=$2 ORDER BY r.requested_at,r.id`,[config.labId,orderId])).rows;
 return {order_id:orderId,requests:requests.map(r=>({request_id:r.id,order_revision:r.order_revision,header_revision:r.header_revision,policy_revision:r.policy_revision,requested_by:r.requested_by,requested_by_name:r.requested_by_name,requested_at:r.requested_at,decision:r.decision_id?{decision_id:r.decision_id,result:r.result,reason:r.reason,decided_by:r.decided_by,decided_by_name:r.decided_by_name,decided_at:r.decided_at}:null}))};
}
