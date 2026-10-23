import {avisarPendienteClinica,avisarRechazoClinica}from './captura-aprobacion-avisos.js';
import {registrarRecepcionDigital} from './captura-recepcion-digital.js';
import {cargarEsperaClinica,exigirAccesoEsperaClinica} from './captura-espera-clinica.js';
import {randomUUID} from 'node:crypto';
import {ApiError} from '../security.js';
import {customerContext,autorizarActorCaptura,requireCustomerRead} from '../customer-access.js';
import {audit} from '../comun.js';
import {autorizarArchivosCaptura} from './captura-archivos.js';
import {registrarHistoriaCiclo} from './captura-ciclo.js';
import {exigirElementoCaptura} from './captura-elementos.js';
import {comprobarDuplicadosCaptura} from './captura-duplicados.js';
import {eventoOrden} from './ordenes.js';
import {avisarMaterialPorFaltarOrden} from './inventarios.js';
const fail=(code,status=409,message=code)=>{throw new ApiError(status,code,message);};
export const pendingClinicSQL=`SELECT r.* FROM order_clinic_approval_requests r WHERE r.laboratory_id=$1 AND r.order_id=$2
 AND NOT EXISTS(SELECT 1 FROM order_clinic_approvals a WHERE a.laboratory_id=r.laboratory_id AND a.request_id=r.id) ORDER BY r.requested_at DESC,r.id DESC LIMIT 1`;
export async function leerSolicitudAprobacionClinica(c,config,auth,{orderId,contextId,lock=false,requestId=null}){
 const resolved=await customerContext(c,auth,contextId,{lock}),ctx=resolved.context;
 if(!['clinic_admin','clinic_staff','clinic_dentist'].includes(ctx?.kind))fail('NO_AUTORIZADO',403);
 let order=(await c.query(`SELECT o.*,h.requesting_dentist_id,cu.kind AS customer_kind,a.review_status,a.published_at,a.cancelled_at,a.delivered_at,a.discarded_at
 FROM orders o JOIN order_header_versions h ON(h.laboratory_id,h.order_id,h.header_revision)=(o.laboratory_id,o.id,o.header_revision)
 JOIN customers cu ON(cu.laboratory_id,cu.id)=(o.laboratory_id,o.customer_id) JOIN order_admin a ON(a.laboratory_id,a.order_id)=(o.laboratory_id,o.id)
 WHERE o.laboratory_id=$1 AND o.id=$2 ${lock?'FOR UPDATE OF o,a':''}`,[config.labId,orderId])).rows[0];
 if(!order)fail('NO_AUTORIZADO',403);order=await cargarEsperaClinica(c,config,order);
 // Historic request replay below uses ordinary current customer/role checks, not mutable pending-only action scope.
 if(!requestId)exigirAccesoEsperaClinica(order,ctx,auth.user_id);
 if(requestId){if(ctx.kind!=='clinic_admin'||ctx.customer_id!==order.customer_id||!ctx.permissions.includes('orders.read'))fail('NO_AUTORIZADO',403);}else requireCustomerRead(resolved,order);
 const request=(await c.query(requestId?'SELECT * FROM order_clinic_approval_requests WHERE laboratory_id=$1 AND order_id=$2 AND id=$3':pendingClinicSQL,requestId?[config.labId,orderId,requestId]:[config.labId,orderId])).rows[0];
 if(!request)fail('TRANSICION_INVALIDA');
 if(ctx.kind!=='clinic_admin'&&request.requested_by!==auth.user_id)fail('NO_AUTORIZADO',403);
 return{order,request,context:ctx};
}
export async function registrarPendienteAprobacionClinica(c,config,{auth,key,orderId,contextId,expectedRevision}){
 const access=await autorizarArchivosCaptura(c,config,auth,{orderId,contextId,lock:true});
 const context=access.resolved.context;
 if(!['clinic_staff','clinic_dentist'].includes(context.kind))fail('NO_AUTORIZADO',403);
 const authority=await autorizarActorCaptura(c,config,auth,{context_id:contextId,customer_id:access.order.customer_id,requesting_dentist_id:access.order.requesting_dentist_id},{lock:true});
 if(authority.policy?.clinic_approves_orders!==true)fail('TRANSICION_INVALIDA');
 const order=(await c.query('SELECT * FROM orders WHERE laboratory_id=$1 AND id=$2 FOR UPDATE',[config.labId,orderId])).rows[0];
 if(String(order.revision)!==String(expectedRevision))fail('REVISION_CAMBIO');
 if(order.submitted_at||access.order.review_status!=='borrador'||access.order.cancelled_at||access.order.delivered_at||access.order.discarded_at)fail('TRANSICION_INVALIDA');
 if((await c.query(pendingClinicSQL,[config.labId,orderId])).rows.length)fail('APROBACION_CLINICA_PENDIENTE');
 await exigirElementoCaptura(c,config,{orderId});
 const updated=(await c.query('UPDATE orders SET revision=revision+1 WHERE laboratory_id=$1 AND id=$2 RETURNING revision::text,header_revision::text',[config.labId,orderId])).rows[0],id=randomUUID();
 await c.query(`INSERT INTO order_clinic_approval_requests(laboratory_id,id,order_id,customer_id,order_revision,header_revision,policy_revision,requested_by,requested_context_id,operation_id)
 VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,[config.labId,id,orderId,order.customer_id,updated.revision,updated.header_revision,authority.policy.revision,auth.user_id,contextId,key]);
 await c.query(`INSERT INTO order_clinic_approval_request_works(laboratory_id,request_id,work_id,work_revision)
 SELECT laboratory_id,$3,id,work_revision FROM works WHERE laboratory_id=$1 AND order_id=$2 AND retired_at IS NULL`,[config.labId,orderId,id]);
 await audit(c,config,{actor:auth.user_id,operation:key,module:'captura',entity:'orden',entityId:orderId,action:'pedido_por_aprobar',data:{request_id:id,order_revision:updated.revision,policy_revision:String(authority.policy.revision)}});
 await eventoOrden(c,config,{orderId,actor:auth.user_id,type:'pedido_por_aprobar',title:'Esperando la aprobación de la clínica',data:{request_id:id}});
 await avisarPendienteClinica(c,config,{auth,key,orderId,requestId:id});
 return{operation_id:key,order_id:orderId,revision:updated.revision,request_id:id,awaiting_clinic_approval:true,review_status:'borrador',folio:null};
}
export async function resolverAprobacionClinica(c,config,{auth,key,orderId,body}){
 const{order,request,context}=await leerSolicitudAprobacionClinica(c,config,auth,{orderId,contextId:body.context_id,lock:true});
 if(context.kind!=='clinic_admin')fail('NO_AUTORIZADO',403);
 if(body.result==='rechazada'&&(typeof body.reason!=='string'||!body.reason.trim()))fail('MOTIVO_REQUERIDO',422,'Escriba el motivo del rechazo.');
 if(body.result==='aprobada'&&body.reason!==null)fail('DATOS_INVALIDOS',400);
 if(body.request_id!==request.id||String(order.revision)!==body.expected_revision)fail('REVISION_CAMBIO');
 if(order.submitted_at||order.review_status!=='borrador'||order.cancelled_at||order.delivered_at||order.discarded_at)fail('TRANSICION_INVALIDA');
 if(body.result==='aprobada'){
  await exigirElementoCaptura(c,config,{orderId});
  const duplicate=await comprobarDuplicadosCaptura(c,config,auth,{orderId,contextId:body.context_id});
  if(duplicate){const e=new ApiError(duplicate.status,duplicate.code);e.duplicate=duplicate.details;e.duplicateRejection=duplicate.rejection;throw e;}
 }
 const decision=randomUUID();
 await c.query(`INSERT INTO order_clinic_approvals(laboratory_id,id,request_id,order_id,order_revision,result,reason,decided_by,decided_context_id,operation_id)
 VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,[config.labId,decision,request.id,orderId,request.order_revision,body.result,body.reason,auth.user_id,context.id,key]);
 let updated;
 if(body.result==='aprobada'){
  await c.query("UPDATE order_admin SET review_status='en_revision',revision=revision+1 WHERE laboratory_id=$1 AND order_id=$2",[config.labId,orderId]);
  await avisarMaterialPorFaltarOrden(c,config,orderId);// S4: entra a revisión con su receta.
  updated=(await c.query('UPDATE orders SET revision=revision+1,submitted_by=$3,submitted_at=clock_timestamp(),submitted_context_id=$4 WHERE laboratory_id=$1 AND id=$2 RETURNING *',[config.labId,orderId,auth.user_id,context.id])).rows[0];
  await registrarHistoriaCiclo(c,config,{auth,key,item:updated,context,kind:'envio',from:'borrador',to:'en_revision'});
  const digital=await registrarRecepcionDigital(c,config,{orderId,actor:auth.user_id});if(digital){if(digital.revision)updated.revision=digital.revision;updated.header_revision=digital.header_revision;}
 }else updated=(await c.query('UPDATE orders SET revision=revision+1 WHERE laboratory_id=$1 AND id=$2 RETURNING *',[config.labId,orderId])).rows[0];
 const data={request_id:request.id,decision_id:decision,requested_by:request.requested_by,result:body.result,reason:body.reason};
 await audit(c,config,{actor:auth.user_id,operation:key,module:'captura',entity:'orden',entityId:orderId,action:body.result==='aprobada'?'pedido_aprobado_clinica':'pedido_rechazado_clinica',data});
 await eventoOrden(c,config,{orderId,actor:auth.user_id,type:body.result==='aprobada'?'pedido_aprobado_clinica':'pedido_rechazado_clinica',title:body.result==='aprobada'?'Pedido aprobado por la clínica':'Pedido rechazado por la clínica',data});
 if(body.result==='rechazada')await avisarRechazoClinica(c,config,{auth,key,orderId,requestId:request.id});
 const state=(await c.query('SELECT folio,review_status FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',[config.labId,orderId])).rows[0];
 return{operation_id:key,order_id:orderId,revision:String(updated.revision),request_id:request.id,decision_id:decision,result:body.result,awaiting_clinic_approval:false,...state};
}
