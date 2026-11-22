import {ApiError} from '../security.js';
import {notify} from '../comun.js';
import {autorizarSolicitudCambioCaptura} from './captura-solicitudes-cambio.js';
export async function avisarResultadoSolicitudCaptura(c,config,{auth,key,orderId,requestId,status}){
 const kind = status==='aplicada'?'captura.solicitud_cambio_aplicada':status==='rechazada'?'captura.solicitud_cambio_rechazada':status==='retirada'?'captura.solicitud_cambio_retirada':null;
 if(!kind)throw new ApiError(422,'DATOS_INVALIDOS');
 const r=(await c.query('SELECT requested_by,context_id,status FROM order_change_requests WHERE laboratory_id=$1 AND order_id=$2 AND id=$3',[config.labId,orderId,requestId])).rows[0];
 if(!r||r.status!==status)throw new ApiError(409,'REVISION_CAMBIO');
 const active=(await c.query('SELECT 1 FROM users WHERE laboratory_id=$1 AND id=$2 AND active',[config.labId,r.requested_by])).rowCount;if(!active)return {sent:false};
 try{await autorizarSolicitudCambioCaptura(c,config,{laboratory_id:config.labId,user_id:r.requested_by},{orderId,contextId:r.context_id,action:'leer',lock:true});}catch(e){if(e instanceof ApiError&&[403,404,409].includes(e.status))return {sent:false};throw e;}
 const id=await notify(c,config,{kind,module:'orden',title:status==='aplicada'?'Solicitud aplicada':status==='rechazada'?'Solicitud rechazada':'Solicitud retirada',body:'Consulta el resultado en la orden autorizada.',entity:'orden',entityId:orderId,audienceUserId:r.requested_by});
 if(id)await c.query('INSERT INTO capture_request_notice_contexts(laboratory_id,notification_id,order_id,request_id,user_id,context_id,actor_id,operation_id)VALUES($1,$2,$3,$4,$5,$6,$7,$8)',[config.labId,id,orderId,requestId,r.requested_by,r.context_id,auth.user_id,key]);
 return {sent:Boolean(id)};
}
