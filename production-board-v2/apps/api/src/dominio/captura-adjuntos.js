import {randomUUID} from 'node:crypto';
import {ApiError} from '../security.js';
import {labScope,audit} from '../comun.js';
import {autorizarArchivosCaptura} from './captura-archivos.js';
import {eventoOrden} from './ordenes.js';
import {estadoAdjuntoCaptura,errorAccionAdjuntoCaptura} from '../../../../shared/captura-adjuntos.mjs';
export async function leerEstadoAdjuntoCaptura(c,config,{orderId,attachmentId,lock=false}){
 const row=(await c.query(`SELECT * FROM attachments WHERE laboratory_id=$1 AND id=$2 AND entity='orden' AND entity_id=$3 ${lock?'FOR UPDATE':''}`,[config.labId,attachmentId,orderId])).rows[0];if(!row)throw new ApiError(404,'NO_ENCONTRADO');
 const cls=(await c.query('SELECT seq,visibility FROM attachment_visibility_changes WHERE laboratory_id=$1 AND attachment_id=$2 ORDER BY seq DESC LIMIT 1',[config.labId,attachmentId])).rows[0];
 const withdrawal=(await c.query('SELECT seq,kind FROM attachment_withdrawals WHERE laboratory_id=$1 AND attachment_id=$2 ORDER BY seq DESC LIMIT 1',[config.labId,attachmentId])).rows[0];
 return {attachment:row,state:estadoAdjuntoCaptura(row,{lastVisibility:cls,lastWithdrawal:withdrawal}),classSeq:cls?.seq??0,withdrawalSeq:withdrawal?.seq??0};
}
export async function autorizarAccionAdjuntoCaptura(c,config,auth,{orderId,attachmentId,contextId,action,lock=false}){
 const access=await autorizarArchivosCaptura(c,config,auth,{orderId,contextId,lock});
 if(access.portal&&!access.resolved.context.permissions.includes('orders.create'))throw new ApiError(403,'NO_AUTORIZADO');
 if(!access.portal&&!labScope(auth,'ordenes.gestionar')||action==='reclasificar'&&access.portal)throw new ApiError(403,'NO_AUTORIZADO');
 const ord=(await c.query(`SELECT approved_at,cancelled_at,delivered_at,discarded_at FROM order_admin WHERE laboratory_id=$1 AND order_id=$2 ${lock?'FOR UPDATE':''}`,[config.labId,orderId])).rows[0];
 const item=await leerEstadoAdjuntoCaptura(c,config,{orderId,attachmentId,lock});
 const e=errorAccionAdjuntoCaptura({actorSide:access.side,actorId:auth.user_id,uploadedBy:item.attachment.uploaded_by,approved:Boolean(ord.approved_at),closed:Boolean(ord.cancelled_at||ord.delivered_at),action,reason:'Autoridad comprobada',fileName:item.attachment.file_name});if(e)throw new ApiError(e.status,e.code,e.message);
 if(ord.discarded_at)throw new ApiError(409,'BORRADOR_DESCARTADO','Restaura primero el borrador.');
 if(access.portal&&access.order.review_status==='borrador'&&access.order.published_at)throw new ApiError(409,'TRANSICION_INVALIDA','Los archivos del presupuesto los administra el laboratorio.');
 return {...access,...item};
}
export async function aplicarAccionAdjuntoCaptura(c,config,auth,{orderId,attachmentId,contextId,action,reason,visibility=null,key}){
 const access=await autorizarAccionAdjuntoCaptura(c,config,auth,{orderId,attachmentId,contextId,action,lock:true}),id=randomUUID();
 const e=errorAccionAdjuntoCaptura({actorSide:access.side,actorId:auth.user_id,uploadedBy:access.attachment.uploaded_by,approved:Boolean(access.order.approved_at),closed:false,action,reason,fileName:access.attachment.file_name});if(e)throw new ApiError(e.status,e.code,e.message);
 if(action==='reclasificar'){
  if(!['compartida','comercial','interna'].includes(visibility))throw new ApiError(400,'DATOS_INVALIDOS','Selecciona la clase del archivo.');
  if(visibility===access.state.visibility)throw new ApiError(409,'CLASE_ARCHIVO_CAMBIO','El archivo ya tiene esa clase.');
  await c.query('INSERT INTO attachment_visibility_changes(laboratory_id,id,attachment_id,seq,previous_visibility,visibility,reason,actor_id,context_id,operation_id)VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',[config.labId,id,attachmentId,access.classSeq+1,access.state.visibility,visibility,reason.trim(),auth.user_id,contextId,key]);
 }else{
  if(!['retirar','restaurar'].includes(action))throw new ApiError(400,'DATOS_INVALIDOS');
  if((action==='retirar')===access.state.withdrawn)throw new ApiError(409,'RETIRO_ARCHIVO_CAMBIO',action==='retirar'?'El archivo ya está retirado.':'El archivo ya está activo.');
  await c.query('INSERT INTO attachment_withdrawals(laboratory_id,id,attachment_id,seq,kind,reason,actor_id,context_id,operation_id)VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)',[config.labId,id,attachmentId,access.withdrawalSeq+1,action==='retirar'?'retiro':'restauracion',reason.trim(),auth.user_id,contextId,key]);
 }
 const type=action==='reclasificar'?'archivo_reclasificado':action==='retirar'?'archivo_retirado':'archivo_restaurado',data={attachment_id:attachmentId,reason:reason.trim(),side:access.side,...(action==='reclasificar'?{previous_visibility:access.state.visibility,visibility}:{})};
 await eventoOrden(c,config,{orderId,actor:auth.user_id,type,title:action==='reclasificar'?'Archivo reclasificado':action==='retirar'?'Archivo retirado':'Archivo restaurado',data});await audit(c,config,{actor:auth.user_id,operation:key,module:'ordenes',entity:'orden',entityId:orderId,action:type,data});
 return {status:200,result:{operation_id:key,order_id:orderId,attachment_id:attachmentId,history_id:id},reference:orderId};
}
