import {cargarEsperaClinica,exigirAccesoEsperaClinica} from './captura-espera-clinica.js';
import {leerAutoridadPresupuestoCaptura} from './captura-presupuesto-policy.js';
import {randomUUID} from 'node:crypto';
import {ApiError} from '../security.js';
import {customerContext,requireCustomerRead} from '../customer-access.js';
import {labScope,audit,isoText} from '../comun.js';
import {eventoOrden} from './ordenes.js';
import {errorEnlaceEscaneo,elegirReemplazoEscaneo} from '../../../../shared/captura-escaneo.mjs';
const external=new Set(['independent_dentist','clinic_dentist','clinic_admin','clinic_staff']);
const reject=e=>{throw new ApiError(e.status,e.code,e.message);};
export function validarEnlaceEscaneo(value){const e=errorEnlaceEscaneo(value);if(e)reject(e);return value;}
// Seam reutilizable por los futuros adjuntos: no registra otra entidad ni sustituye al consumidor genérico.
export async function autorizarArchivosCaptura(c,config,auth,{orderId,contextId=null,write=false,lock=false,laboratoryPermissions=null,budgetConversion=false,operationId=null,changeRequestId=null}){
 if(auth.laboratory_id!==config.labId)throw new ApiError(403,'NO_AUTORIZADO');
 const resolved=contextId?await customerContext(c,auth,contextId,{lock}):null,portal=external.has(resolved?.context.kind);
 if(portal){if(!resolved.context.permissions.includes('orders.read')||write&&!resolved.context.permissions.includes('orders.create'))throw new ApiError(403,'NO_AUTORIZADO');}
 else if(!(laboratoryPermissions??[write?'ordenes.gestionar':'ordenes.leer']).some(permission=>labScope(auth,permission)))throw new ApiError(403,'NO_AUTORIZADO');
 let row=(await c.query(`SELECT o.id,o.customer_id,o.captured_by,o.submitted_by,o.capture_schema,h.requesting_dentist_id,h.customer_branch_id,cu.kind AS customer_kind,a.review_status,a.published_at,a.discarded_at,a.approved_at,a.cancelled_at,a.delivered_at FROM orders o
 JOIN order_header_versions h ON(h.laboratory_id,h.order_id,h.header_revision)=(o.laboratory_id,o.id,o.header_revision)
 JOIN customers cu ON(cu.laboratory_id,cu.id)=(o.laboratory_id,o.customer_id)
 JOIN order_admin a ON(a.laboratory_id,a.order_id)=(o.laboratory_id,o.id) WHERE o.laboratory_id=$1 AND o.id=$2 ${lock?'FOR SHARE OF o':''}`,[config.labId,orderId])).rows[0];
 if(!row)throw new ApiError(portal?403:404,portal?'NO_AUTORIZADO':'NO_ENCONTRADO');
 row=await cargarEsperaClinica(c,config,row);exigirAccesoEsperaClinica(row,resolved?.context,auth.user_id,{write});
 const order={...row,laboratory_id:config.labId,header:{requesting_dentist_id:row.requesting_dentist_id,customer_branch_id:row.customer_branch_id}};
 if(resolved){try{requireCustomerRead(resolved,order);}catch(e){if(e instanceof ApiError)throw new ApiError(403,'NO_AUTORIZADO');throw e;}}
 if(!row.clinic_approval_pending&&(row.review_status==='borrador'&&!row.published_at&&row.captured_by!==auth.user_id||row.discarded_at&&row.captured_by!==auth.user_id))throw new ApiError(403,'NO_AUTORIZADO');
 if(portal&&row.customer_kind==='clinic'){
  const p=(await c.query(`SELECT capture_confirmed_at,visibility,budget_visibility,budget_user_id FROM customer_portal_settings WHERE laboratory_id=$1 AND customer_id=$2 ${lock?'FOR SHARE':''}`,[config.labId,row.customer_id])).rows[0];
  if(!p?.capture_confirmed_at||!p.visibility?.includes('ordenes'))throw new ApiError(409,'CONFIGURACION_PENDIENTE','El laboratorio aún no termina de configurar esta función. Comuníquese con el laboratorio.');
  const budget=await leerAutoridadPresupuestoCaptura(c,config,{order:row,context:resolved.context,userId:auth.user_id,orderReadAllowed:true,lock});
  if(!row.clinic_approval_pending&&budget.isBudget&&!budget.canViewBudget)throw new ApiError(403,'NO_AUTORIZADO');
 }
 if(write){
  const state=(await c.query(`SELECT cancelled_at,delivered_at,approved_at,discarded_at FROM order_admin WHERE laboratory_id=$1 AND order_id=$2 ${lock?'FOR UPDATE':''}`,[config.labId,orderId])).rows[0];
  if(state.cancelled_at||state.delivered_at)throw new ApiError(409,'ORDEN_CERRADA','La orden está cerrada: ya no admite cambios ni mensajes.');
  if(state.discarded_at)throw new ApiError(409,'BORRADOR_DESCARTADO','Restaure primero el borrador.');
  if(portal&&state.approved_at){
   if(!changeRequestId)throw new ApiError(409,'PEDIDO_ACEPTADO','El pedido ya está aceptado. Pida al laboratorio el cambio mediante una solicitud.');
   const request=(await c.query("SELECT id FROM order_change_requests WHERE laboratory_id=$1 AND order_id=$2 AND id=$3 AND request_kind='cambio' AND status='abierta' AND requested_by=$4 AND context_id=$5",[config.labId,orderId,changeRequestId,auth.user_id,contextId])).rows[0];
   if(!request)throw new ApiError(403,'NO_AUTORIZADO');
  }else if(changeRequestId)throw new ApiError(409,'TRANSICION_INVALIDA','La solicitud de cambio solo admite archivos después de aceptar el pedido.');
  if(budgetConversion){
   const allowed=(await c.query("SELECT 1 FROM operations WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3 AND order_id=$4 AND context_id=$5 AND status IS NULL AND command IN('convertirPresupuestoCaptura','vistaPreviaConversionPresupuesto')",[config.labId,auth.user_id,operationId,orderId,contextId])).rowCount;
   if(!allowed||!row.published_at||row.review_status!=='borrador')throw new ApiError(403,'NO_AUTORIZADO');
  }
  if(portal&&row.review_status==='borrador'&&row.published_at&&!budgetConversion)throw new ApiError(409,'TRANSICION_INVALIDA','Los archivos y enlaces del presupuesto se agregan al convertirlo en pedido.');
 }
 return {order,resolved,portal,side:portal?'clinica':'laboratorio'};
}
export const currentLinksSql=`SELECT l.* FROM order_scan_links l WHERE l.laboratory_id=$1 AND l.order_id=$2 AND l.withdrawn_at IS NULL AND NOT EXISTS(SELECT 1 FROM order_scan_links newer WHERE newer.laboratory_id=l.laboratory_id AND newer.replaces_link_id=l.id) ORDER BY l.added_at,l.id`;
export async function listarEnlacesEscaneo(c,config,auth,{orderId,contextId=null}){
 await autorizarArchivosCaptura(c,config,auth,{orderId,contextId});
 const items=(await c.query(`SELECT l.id,l.url,l.added_by,u.display_name AS added_by_name,${isoText('l.added_at')} AS added_at,l.replaces_link_id,${isoText('l.withdrawn_at')} AS withdrawn_at,l.withdraw_reason,
 (l.withdrawn_at IS NULL AND NOT EXISTS(SELECT 1 FROM order_scan_links newer WHERE newer.laboratory_id=l.laboratory_id AND newer.replaces_link_id=l.id)) AS current
 FROM order_scan_links l JOIN users u ON(u.laboratory_id,u.id)=(l.laboratory_id,l.added_by) WHERE l.laboratory_id=$1 AND l.order_id=$2 ORDER BY l.added_at,l.id`,[config.labId,orderId])).rows;
 // Incluso registros históricos se revalidan antes de ofrecer un enlace navegable. Sin dereferenciar URL.
 return {items:items.map(row=>{const e=errorEnlaceEscaneo(row.url);return e?{...row,url:null,valid:false,validation_message:e.message}:{...row,valid:true};})};
}
export async function agregarEnlaceEscaneo(c,config,auth,{orderId,contextId,url,additional=false,replacesId=null,key}){
 const access=await autorizarArchivosCaptura(c,config,auth,{orderId,contextId,write:true,lock:true});validarEnlaceEscaneo(url);
 const current=(await c.query(currentLinksSql,[config.labId,orderId])).rows,replacement=elegirReemplazoEscaneo(current,{additional,replacesId});if(replacement.error)reject(replacement.error);
 const id=randomUUID();await c.query('INSERT INTO order_scan_links(laboratory_id,id,order_id,url,added_by,context_id,operation_id,replaces_link_id)VALUES($1,$2,$3,$4,$5,$6,$7,$8)',[config.labId,id,orderId,url,auth.user_id,contextId,key,replacement.replacesId]);
 const data={link_id:id,side:access.side,...(replacement.replacesId?{replaces_link_id:replacement.replacesId}:{})};
 await eventoOrden(c,config,{orderId,actor:auth.user_id,type:'enlace_agregado',title:'Enlace de escaneo agregado',data});await audit(c,config,{actor:auth.user_id,operation:key,module:'ordenes',entity:'orden',entityId:orderId,action:'enlace_agregado',data});
 return {status:201,result:{operation_id:key,order_id:orderId,link_id:id,replaces_link_id:replacement.replacesId},reference:orderId};
}
export async function retirarEnlaceEscaneo(c,config,auth,{orderId,contextId,linkId,reason,key}){
 const access=await autorizarArchivosCaptura(c,config,auth,{orderId,contextId,write:true,lock:true});
 const current=(await c.query(currentLinksSql,[config.labId,orderId])).rows;if(!current.some(x=>x.id===linkId))throw new ApiError(409,'ENLACE_NO_VIGENTE','El enlace que quiere retirar ya no está vigente. Revise los enlaces de la orden y vuelva a intentarlo.');
 await c.query('UPDATE order_scan_links SET withdrawn_at=clock_timestamp(),withdrawn_by=$3,withdraw_reason=$4,withdraw_operation_id=$5 WHERE laboratory_id=$1 AND id=$2',[config.labId,linkId,auth.user_id,reason,key]);
 const data={link_id:linkId,side:access.side,reason};await eventoOrden(c,config,{orderId,actor:auth.user_id,type:'enlace_retirado',title:'Enlace de escaneo retirado',data});await audit(c,config,{actor:auth.user_id,operation:key,module:'ordenes',entity:'orden',entityId:orderId,action:'enlace_retirado',data});
 return {status:200,result:{operation_id:key,order_id:orderId,link_id:linkId,withdrawn:true},reference:orderId};
}
