import {metadatosCancelacionSolicitud}from './captura-solicitudes-metadatos.js';
import {avisarResultadoSolicitudCaptura}from './captura-solicitudes-avisos.js';
import {randomUUID} from 'node:crypto';
import {ApiError} from '../security.js';
import {labScope,audit,notify} from '../comun.js';
import {autorizarArchivosCaptura} from './captura-archivos.js';
import {eventoOrden} from './ordenes.js';
export async function exigirSinSolicitudesCambioCaptura(c,config,orderId){
 if((await c.query("SELECT 1 FROM order_change_requests WHERE laboratory_id=$1 AND order_id=$2 AND status='abierta'LIMIT 1",[config.labId,orderId])).rowCount)throw new ApiError(409,'SOLICITUD_CAMBIO_ABIERTA','Resuelve o retira la solicitud de cambio antes de aceptar o incorporar la orden.');
}
export async function autorizarSolicitudCambioCaptura(c,config,auth,{orderId,contextId,action='leer',lock=false}){
 const access=await autorizarArchivosCaptura(c,config,auth,{orderId,contextId,lock,laboratoryPermissions:action==='resolver'?['ordenes.revisar']:['ordenes.leer','ordenes.revisar']});
 if(action==='resolver'){if(access.portal||!labScope(auth,'ordenes.revisar')||access.resolved?.context.kind!=='lab_staff')throw new ApiError(403,'NO_AUTORIZADO');}
 else if(action!=='leer'&&(!access.portal||!access.resolved.context.permissions.includes('orders.create')))throw new ApiError(403,'NO_AUTORIZADO');
 return access;
}
async function estado(c,config,orderId,{lock=true}={}){
 const row=(await c.query(`SELECT o.revision::text,o.capture_schema,a.frozen_at,EXISTS(SELECT 1 FROM production_units u WHERE u.laboratory_id=o.laboratory_id AND u.order_id=o.id)AS has_units,a.approved_at,a.cancelled_at,a.delivered_at,a.incorporation_status,
 (SELECT a.incorporation_status='incorporada' AND count(*)>0 AND bool_and(status IN('lista','entregada'))FROM production_units WHERE laboratory_id=o.laboratory_id AND order_id=o.id)AS terminated
 FROM orders o JOIN order_admin a ON(a.laboratory_id,a.order_id)=(o.laboratory_id,o.id)WHERE o.laboratory_id=$1 AND o.id=$2 ${lock?'FOR UPDATE OF o,a':''}`,[config.labId,orderId])).rows[0];
 if(!row)throw new ApiError(404,'NO_ENCONTRADO');return row;
}
export async function listarSolicitudesCambioCaptura(c,config,auth,{orderId,contextId}){
 const access=await autorizarSolicitudCambioCaptura(c,config,auth,{orderId,contextId}),s=await estado(c,config,orderId,{lock:false});
 const items=(await c.query('SELECT id,request_kind,base_order_revision::text,requested_changes,reason,attachment_ids,status,decision_reason,applied_order_revision::text,requested_by,requested_at,decided_by,decided_at,revision::text FROM order_change_requests WHERE laboratory_id=$1 AND order_id=$2 ORDER BY requested_at,id',[config.labId,orderId])).rows;
 for(const r of items){
  r.history=(await c.query('SELECT revision::text,status,actor_id,context_id,reason,applied_order_revision::text,at FROM order_change_request_events WHERE laboratory_id=$1 AND request_id=$2 ORDER BY revision',[config.labId,r.id])).rows;
  r.attached_after_acceptance=(await c.query('SELECT l.attachment_id,a.file_name,a.byte_size::text,a.visibility FROM order_change_request_attachments l JOIN attachments a ON (a.laboratory_id,a.id)=(l.laboratory_id,l.attachment_id) WHERE l.laboratory_id=$1 AND l.request_id=$2 ORDER BY l.linked_at,l.attachment_id',[config.labId,r.id])).rows;
 }
 const cancellation=await metadatosCancelacionSolicitud(c,config,auth,{orderId,contextId});
 return {cancellation,order_revision:s.revision,items,actor:{user_id:auth.user_id,can_request:access.portal&&access.resolved.context.permissions.includes('orders.create')&&Boolean(s.approved_at)&&!s.cancelled_at&&!s.delivered_at,can_resolve:!access.portal&&labScope(auth,'ordenes.revisar')&&access.resolved?.context.kind==='lab_staff'&&!s.cancelled_at&&!s.delivered_at,can_apply:{cambio:!access.portal&&labScope(auth,'ordenes.revisar')&&labScope(auth,'ordenes.gestionar')&&access.resolved?.context.kind==='lab_staff'&&access.resolved.context.permissions.includes('orders.create')&&Boolean(s.approved_at)&&!s.cancelled_at&&!s.delivered_at&&!s.frozen_at&&s.capture_schema==='captura-v1'&&!s.has_units,cancelacion:cancellation.can_apply}},terminated:Boolean(s.terminated)};
}
async function anunciar(c,config,auth,key,orderId,request,kind){
 await eventoOrden(c,config,{orderId,actor:auth.user_id,type:`solicitud_cambio_${kind}`,title:`Solicitud ${request.request_kind}: ${kind}`,detail:request.decision_reason??request.reason,data:{request_id:request.id,base_order_revision:request.base_order_revision,applied_order_revision:request.applied_order_revision??null}});
 await audit(c,config,{actor:auth.user_id,operation:key,module:'ordenes',entity:'orden',entityId:orderId,action:`solicitud_cambio_${kind}`,data:{request_id:request.id}});
 if(kind==='abierta')await notify(c,config,{kind:'captura.solicitud_cambio_abierta',module:'orden',title:'Solicitud de cambio abierta',body:'Consulta la solicitud autorizada en la orden.',entity:'orden',entityId:orderId,audience:'ordenes.revisar'});
 else if(['aplicada','rechazada','retirada'].includes(kind))await avisarResultadoSolicitudCaptura(c,config,{auth,key,orderId,requestId:request.id,status:kind});
}
export async function solicitarCambioCaptura(c,config,auth,{orderId,key,body}){
 await autorizarSolicitudCambioCaptura(c,config,auth,{orderId,contextId:body.context_id,action:'solicitar',lock:true});const s=await estado(c,config,orderId);
 if(s.cancelled_at||s.delivered_at)throw new ApiError(409,'ORDEN_CERRADA');
 if(s.revision!==body.expected_order_revision)throw new ApiError(409,'REVISION_CAMBIO');
 if(!s.approved_at)throw new ApiError(409,'TRANSICION_INVALIDA');
 if(body.request_kind==='cancelacion'&&s.terminated)throw new ApiError(409,'ORDEN_TERMINADA');
 const request={id:randomUUID(),request_kind:body.request_kind,reason:body.reason,requested_by:auth.user_id,base_order_revision:s.revision};
 await c.query('INSERT INTO order_change_requests(laboratory_id,id,order_id,request_kind,base_order_revision,requested_changes,reason,attachment_ids,requested_by,context_id,operation_id)VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)',[config.labId,request.id,orderId,body.request_kind,s.revision,body.requested_changes??null,body.reason,body.attachment_ids??[],auth.user_id,body.context_id,key]);
 await anunciar(c,config,auth,key,orderId,request,'abierta');return {status:201,result:{operation_id:key,order_id:orderId,request_id:request.id,revision:'1',status:'abierta'},reference:orderId};
}
export async function decidirSolicitudCambioCaptura(c,config,auth,{orderId,requestId,key,body,applyChange,applyCancellation}){
 const action=body.status==='retirada'?'retirar':'resolver';await autorizarSolicitudCambioCaptura(c,config,auth,{orderId,contextId:body.context_id,action,lock:true});
 const s=await estado(c,config,orderId),r=(await c.query('SELECT *,revision::text,base_order_revision::text FROM order_change_requests WHERE laboratory_id=$1 AND order_id=$2 AND id=$3 FOR UPDATE',[config.labId,orderId,requestId])).rows[0];
 if(s.cancelled_at||s.delivered_at)throw new ApiError(409,'ORDEN_CERRADA');
 if(!r)throw new ApiError(404,'NO_ENCONTRADO');if(r.revision!==body.expected_revision)throw new ApiError(409,'REVISION_CAMBIO');if(r.status!=='abierta')throw new ApiError(409,'TRANSICION_INVALIDA');
 if(action==='retirar'&&r.requested_by!==auth.user_id)throw new ApiError(403,'NO_AUTORIZADO');
 let applied=null,clinicalReport={};
 if(body.status==='aplicada'){
  if(s.revision!==body.expected_order_revision||s.revision!==r.base_order_revision)throw new ApiError(409,'REVISION_CAMBIO');
  if(r.request_kind==='cancelacion'&&s.terminated)throw new ApiError(409,'ORDEN_TERMINADA');
  const adapter=r.request_kind==='cambio'?applyChange:applyCancellation;
  if(typeof adapter!=='function')throw new ApiError(409,'CONFIGURACION_PENDIENTE','Falta integrar la aplicación controlada de esta solicitud.');
  // Adaptador en la MISMA transacción: debe usar edición/estado real, con motivo,
  // referencia, revisión aceptada y evaluación por trabajo si ya existe producción.
  const result=await adapter({client:c,config,auth,key,orderId,contextId:body.context_id,request:r,reason:body.reason,expectedOrderRevision:s.revision,inProduction:s.incorporation_status==='incorporada',acceptanceCommitments:body.acceptance_commitments??[],cancellation:body.cancellation??null});
  if(r.request_kind==='cambio'){clinicalReport={warnings:result?.warnings,suggestions:result?.suggestions};applied=result?.accepted_order_revision;if(!applied||BigInt(applied)<=BigInt(s.revision))throw new ApiError(409,'CAMBIO_NO_ACEPTADO');}
 }
 const revision=String(BigInt(r.revision)+1n);
 await c.query('UPDATE order_change_requests SET status=$4,decision_reason=$5,applied_order_revision=$6,decided_by=$7,decided_context_id=$8,decision_operation_id=$9,decided_at=clock_timestamp(),revision=$10 WHERE laboratory_id=$1 AND order_id=$2 AND id=$3',[config.labId,orderId,requestId,body.status,body.reason??null,applied,auth.user_id,body.context_id,key,revision]);
 await anunciar(c,config,auth,key,orderId,{...r,decision_reason:body.reason,applied_order_revision:applied},body.status);
 return {status:200,result:{...clinicalReport,operation_id:key,order_id:orderId,request_id:requestId,revision,status:body.status},reference:orderId};
}
