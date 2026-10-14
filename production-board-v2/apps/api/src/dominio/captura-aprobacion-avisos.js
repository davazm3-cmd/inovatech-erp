import {ApiError} from '../security.js';
import {notify} from '../comun.js';
import {leerSolicitudAprobacionClinica} from './captura-aprobacion-clinica.js';
import {autorizarArchivosCaptura} from './captura-archivos.js';
async function guardarWitness(c,config,{notificationId,orderId,requestId,userId,contextId,auth,key,purpose}){if(notificationId)await c.query('INSERT INTO capture_clinic_approval_notice_contexts(laboratory_id,notification_id,order_id,request_id,user_id,context_id,actor_id,operation_id,purpose)VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)',[config.labId,notificationId,orderId,requestId,userId,contextId,auth.user_id,key,purpose]);}
export async function avisarPendienteClinica(c,config,{auth,key,orderId,requestId}){
 const r=(await c.query('SELECT customer_id FROM order_clinic_approval_requests WHERE laboratory_id=$1 AND order_id=$2 AND id=$3',[config.labId,orderId,requestId])).rows[0];if(!r)throw new ApiError(404,'NO_ENCONTRADO');
 const candidates=(await c.query("SELECT ctx.id,ctx.user_id FROM order_contexts ctx JOIN users u ON(u.laboratory_id,u.id)=(ctx.laboratory_id,ctx.user_id)WHERE ctx.laboratory_id=$1 AND ctx.customer_id=$2 AND ctx.active AND u.active AND ctx.kind='clinic_admin'ORDER BY ctx.user_id,ctx.id",[config.labId,r.customer_id])).rows;const sent=new Set();
 for(const p of candidates){if(sent.has(p.user_id))continue;try{const a=await leerSolicitudAprobacionClinica(c,config,{laboratory_id:config.labId,user_id:p.user_id},{orderId,contextId:p.id,lock:true});if(a.request.id!==requestId||!a.context.permissions.includes('orders.read'))continue;}catch(e){if(e instanceof ApiError&&[403,404,409].includes(e.status))continue;throw e;}
 const id=await notify(c,config,{kind:'captura.pedido_por_aprobar',module:'orden',title:'Pedido por aprobar en la clínica',body:'Consulte el pedido autorizado para decidir.',entity:'orden',entityId:orderId,audienceUserId:p.user_id});await guardarWitness(c,config,{notificationId:id,orderId,requestId,userId:p.user_id,contextId:p.id,auth,key,purpose:'pendiente'});sent.add(p.user_id);}
 return {recipients:sent.size};
}
export async function avisarRechazoClinica(c,config,{auth,key,orderId,requestId}){
 const o=(await c.query('SELECT captured_by,capture_context_id FROM orders WHERE laboratory_id=$1 AND id=$2',[config.labId,orderId])).rows[0];if(!o)return {recipients:0};
 if(!(await c.query('SELECT 1 FROM users WHERE laboratory_id=$1 AND id=$2 AND active',[config.labId,o.captured_by])).rowCount)return {recipients:0};
 try{await autorizarArchivosCaptura(c,config,{laboratory_id:config.labId,user_id:o.captured_by},{orderId,contextId:o.capture_context_id,lock:true});}catch(e){if(e instanceof ApiError&&[403,404,409].includes(e.status))return {recipients:0};throw e;}
 const id=await notify(c,config,{kind:'captura.pedido_rechazado_clinica',module:'orden',title:'La clínica rechazó su pedido',body:'Consulte el resultado en su captura autorizada.',entity:'orden',entityId:orderId,audienceUserId:o.captured_by});await guardarWitness(c,config,{notificationId:id,orderId,requestId,userId:o.captured_by,contextId:o.capture_context_id,auth,key,purpose:'rechazada'});return {recipients:id?1:0};
}
