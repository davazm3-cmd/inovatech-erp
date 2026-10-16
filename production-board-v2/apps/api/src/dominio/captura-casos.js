import {randomUUID} from 'node:crypto';import {ApiError} from '../security.js';
import {labScope,audit,isoText} from '../comun.js';import {autorizarArchivosCaptura} from './captura-archivos.js';import {eventoOrden} from './ordenes.js';
import {validarCasoCaptura,errorArchivoVistaCaptura} from '../../../../shared/captura-casos.mjs';
const fail=e=>{throw new ApiError(e.status,e.code,e.message);};
export const ARCHIVO_VISTA_SQL=`coalesce((SELECT ar.action='archivar' FROM order_archive_events ar WHERE(ar.laboratory_id,ar.order_id,ar.user_id)=(o.laboratory_id,o.id,$1::uuid)ORDER BY ar.seq DESC LIMIT 1),false)`;
export async function autorizarVistaCaptura(c,config,auth,{orderId,contextId,lock=false}){return autorizarArchivosCaptura(c,config,auth,{orderId,contextId,lock});}
export async function leerArchivoVista(c,config,auth,{orderId,contextId}){
 const access=await autorizarVistaCaptura(c,config,auth,{orderId,contextId});const accepted=Boolean((await c.query('SELECT approved_at FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',[config.labId,orderId])).rows[0]?.approved_at);const row=(await c.query('SELECT action,seq::text FROM order_archive_events WHERE laboratory_id=$1 AND order_id=$2 AND user_id=$3 ORDER BY seq DESC LIMIT 1',[config.labId,orderId,auth.user_id])).rows[0];return {order_id:orderId,archived:row?.action==='archivar',seq:row?.seq??'0',capabilities:{can_archive:!(access.portal&&accepted)&&row?.action!=='archivar',can_restore:row?.action==='archivar',can_read_history:labScope(auth,'ordenes.leer')}};
}
export async function cambiarArchivoVista(c,config,auth,{orderId,contextId,action,key}){
 const access=await autorizarVistaCaptura(c,config,auth,{orderId,contextId,lock:true});
 const state=(await c.query('SELECT approved_at FROM order_admin WHERE laboratory_id=$1 AND order_id=$2 FOR UPDATE',[config.labId,orderId])).rows[0];const e=errorArchivoVistaCaptura({portal:access.portal,accepted:Boolean(state.approved_at),action});if(e)fail(e);
 const last=(await c.query('SELECT action,seq::text FROM order_archive_events WHERE laboratory_id=$1 AND order_id=$2 AND user_id=$3 ORDER BY seq DESC LIMIT 1',[config.labId,orderId,auth.user_id])).rows[0];
 if((last?.action??'restaurar')===action)throw new ApiError(409,'ARCHIVO_VISTA_CAMBIO',action==='archivar'?'La orden ya está archivada en su vista.':'La orden ya está activa en su vista.');
 const seq=String(BigInt(last?.seq??'0')+1n);await c.query('INSERT INTO order_archive_events(laboratory_id,id,order_id,user_id,seq,action,context_id,operation_id)VALUES($1,$2,$3,$4,$5,$6,$7,$8)',[config.labId,randomUUID(),orderId,auth.user_id,seq,action,contextId,key]);
 await audit(c,config,{actor:auth.user_id,operation:key,module:'ordenes',entity:'orden',entityId:orderId,action:action==='archivar'?'orden_archivada_vista':'orden_restaurada_vista',data:{user_id:auth.user_id,seq}});
 return {status:200,result:{operation_id:key,order_id:orderId,archived:action==='archivar',seq},reference:orderId};
}
export async function historiaArchivoVista(c,config,auth,{orderId}){
 if(!labScope(auth,'ordenes.leer'))throw new ApiError(403,'NO_AUTORIZADO');await autorizarVistaCaptura(c,config,auth,{orderId});return {items:(await c.query(`SELECT a.action,a.user_id,u.display_name,${isoText('a.at')} AS at FROM order_archive_events a JOIN users u ON(u.laboratory_id,u.id)=(a.laboratory_id,a.user_id)WHERE a.laboratory_id=$1 AND a.order_id=$2 ORDER BY a.at,a.id`,[config.labId,orderId])).rows};
}
export async function autorizarGrupoCaptura(c,config,auth,orderIds,{lock=false}={}){
 if(!labScope(auth,'ordenes.gestionar')||!labScope(auth,'ordenes.leer'))throw new ApiError(403,'NO_AUTORIZADO');
 const items=[];for(const id of [...new Set(orderIds)].sort()){await autorizarVistaCaptura(c,config,auth,{orderId:id,lock});const item=(await c.query(`SELECT o.id,o.customer_id,h.patient_comparison_key,h.patient_reference,a.folio,a.review_status,a.published_at FROM orders o JOIN order_header_versions h ON(h.laboratory_id,h.order_id,h.header_revision)=(o.laboratory_id,o.id,o.header_revision)JOIN order_admin a ON(a.laboratory_id,a.order_id)=(o.laboratory_id,o.id)WHERE o.laboratory_id=$1 AND o.id=$2 ${lock?'FOR UPDATE OF o,a':''}`,[config.labId,id])).rows[0];if(item.review_status==='borrador'&&!item.published_at)throw new ApiError(409,'ESTADO_NO_PERMITE','Un borrador privado no puede agruparse en un caso.');items.push(item);}return items;
}
export async function agruparOrdenesCaptura(c,config,auth,{orderIds,groupId=null,key}){
 const items=await autorizarGrupoCaptura(c,config,auth,orderIds,{lock:true});let group=groupId?(await c.query('SELECT * FROM order_groups WHERE laboratory_id=$1 AND id=$2',[config.labId,groupId])).rows[0]:null;
 if(groupId&&!group)throw new ApiError(404,'NO_ENCONTRADO');
 if(!group){group={id:randomUUID(),customer_id:items[0].customer_id,patient_match_key:items[0].patient_comparison_key};}
 for(const item of items){const e=validarCasoCaptura(group,item);if(e)fail(e);const last=(await c.query('SELECT action FROM order_group_members WHERE laboratory_id=$1 AND order_id=$2 ORDER BY seq DESC LIMIT 1',[config.labId,item.id])).rows[0];if(last?.action==='agregar')throw new ApiError(409,'CASO_VIGENTE_CAMBIO','La orden ya pertenece a un caso vigente.');}
 if(!groupId)group=(await c.query('INSERT INTO order_groups(laboratory_id,id,customer_id,patient_match_key,created_by,operation_id)VALUES($1,$2,$3,$4,$5,$6)RETURNING id,customer_id,patient_match_key,group_number::text',[config.labId,group.id,group.customer_id,group.patient_match_key,auth.user_id,key])).rows[0];
 for(const item of items){const seq=(await c.query('SELECT(coalesce(max(seq),0)+1)::text seq FROM order_group_members WHERE laboratory_id=$1 AND order_id=$2',[config.labId,item.id])).rows[0].seq;await c.query("INSERT INTO order_group_members(laboratory_id,id,group_id,order_id,seq,action,actor_id,operation_id)VALUES($1,$2,$3,$4,$5,'agregar',$6,$7)",[config.labId,randomUUID(),group.id,item.id,seq,auth.user_id,key]);await eventoOrden(c,config,{orderId:item.id,actor:auth.user_id,type:'orden_agrupada',title:'Orden agregada a un caso',data:{group_id:group.id,group_number:String(group.group_number)}});await audit(c,config,{actor:auth.user_id,operation:key,module:'ordenes',entity:'orden',entityId:item.id,action:'orden_agrupada',data:{group_id:group.id}});}
 return {status:200,result:{operation_id:key,group_id:group.id,group_number:String(group.group_number),order_ids:items.map(i=>i.id)}};
}
export async function quitarOrdenGrupo(c,config,auth,{orderId,groupId,reason,key}){
 await autorizarGrupoCaptura(c,config,auth,[orderId],{lock:true});const last=(await c.query('SELECT group_id,action,seq::text FROM order_group_members WHERE laboratory_id=$1 AND order_id=$2 ORDER BY seq DESC LIMIT 1',[config.labId,orderId])).rows[0];if(last?.group_id!==groupId||last.action!=='agregar')throw new ApiError(409,'CASO_VIGENTE_CAMBIO','La orden ya no pertenece a ese caso.');
 await c.query("INSERT INTO order_group_members(laboratory_id,id,group_id,order_id,seq,action,removed_reason,actor_id,operation_id)VALUES($1,$2,$3,$4,$5,'quitar',$6,$7,$8)",[config.labId,randomUUID(),groupId,orderId,String(BigInt(last.seq)+1n),reason.trim(),auth.user_id,key]);await eventoOrden(c,config,{orderId,actor:auth.user_id,type:'orden_desagrupada',title:'Orden retirada del caso',data:{group_id:groupId,reason:reason.trim()}});await audit(c,config,{actor:auth.user_id,operation:key,module:'ordenes',entity:'orden',entityId:orderId,action:'orden_desagrupada',data:{group_id:groupId,reason:reason.trim()}});return {status:200,result:{operation_id:key,group_id:groupId,order_id:orderId},reference:orderId};
}
export async function leerCasoCaptura(c,config,auth,{groupId,contextId}){
 const group=(await c.query('SELECT id,group_number::text FROM order_groups WHERE laboratory_id=$1 AND id=$2',[config.labId,groupId])).rows[0];if(!group)throw new ApiError(404,'NO_ENCONTRADO');
 const members=(await c.query("SELECT m.order_id FROM order_group_members m WHERE m.laboratory_id=$1 AND m.group_id=$2 AND m.action='agregar'AND NOT EXISTS(SELECT 1 FROM order_group_members newer WHERE newer.laboratory_id=m.laboratory_id AND newer.order_id=m.order_id AND newer.seq>m.seq)ORDER BY m.order_id",[config.labId,groupId])).rows,items=[];
 let total=0n,economy=false;
 for(const m of members){try{const a=await autorizarVistaCaptura(c,config,auth,{orderId:m.order_id,contextId});const state=(await c.query('SELECT folio,review_status,incorporation_status,delivered_at,cancelled_at,(amount*100)::bigint::text AS cents FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',[config.labId,m.order_id])).rows[0];const {cents,...rest}=state;
  // R-208: la suma es un dato derivado, solo para quien ve importes; la cancelada no tiene importe (R-194).
  const sees=a.portal?['clinic_admin','independent_dentist'].includes(a.resolved?.context.kind)&&a.resolved.context.permissions.includes('orders.economy.read'):Boolean(labScope(auth,'ordenes.economia')||labScope(auth,'finanzas.leer'));
  economy=economy||sees;if(sees&&cents!==null)total+=BigInt(cents);
  items.push({order_id:m.order_id,...rest,customer_id:a.order.customer_id});}catch(e){if(e instanceof ApiError&&[403,404].includes(e.status))continue;throw e;}}
 if(!items.length)throw new ApiError(404,'NO_ENCONTRADO');return {group_id:group.id,group_number:group.group_number,items,...(economy?{total:`${total/100n}.${String(total%100n).padStart(2,'0')}`}:{})};
}

export async function leerMetadataCasoCaptura(c,config,auth,{orderId,contextId}){
 const access=await autorizarVistaCaptura(c,config,auth,{orderId,contextId});
 const member=(await c.query('SELECT group_id,action FROM order_group_members WHERE laboratory_id=$1 AND order_id=$2 ORDER BY seq DESC LIMIT 1',[config.labId,orderId])).rows[0];
 const current=member?.action==='agregar'?await leerCasoCaptura(c,config,auth,{groupId:member.group_id,contextId}):null;
 const own=(await c.query('SELECT a.review_status,a.published_at FROM order_admin a WHERE laboratory_id=$1 AND order_id=$2',[config.labId,orderId])).rows[0];
 const manageable=labScope(auth,'ordenes.gestionar')&&labScope(auth,'ordenes.leer')&&!access.portal&&(own.review_status!=='borrador'||Boolean(own.published_at));
 const candidates=[];
 if(manageable){const rows=(await c.query(`SELECT o.id,a.folio FROM orders src JOIN order_header_versions sh ON(sh.laboratory_id,sh.order_id,sh.header_revision)=(src.laboratory_id,src.id,src.header_revision)
  JOIN orders o ON o.laboratory_id=src.laboratory_id AND o.customer_id=src.customer_id AND o.id<>src.id
  JOIN order_header_versions h ON(h.laboratory_id,h.order_id,h.header_revision)=(o.laboratory_id,o.id,o.header_revision)
  JOIN order_admin a ON(a.laboratory_id,a.order_id)=(o.laboratory_id,o.id)
  WHERE src.laboratory_id=$1 AND src.id=$2 AND h.patient_comparison_key=sh.patient_comparison_key AND (a.review_status<>'borrador'OR a.published_at IS NOT NULL)
  AND coalesce((SELECT m.action FROM order_group_members m WHERE(m.laboratory_id,m.order_id)=(o.laboratory_id,o.id)ORDER BY seq DESC LIMIT 1),'quitar')<>'agregar' ORDER BY o.id`,[config.labId,orderId])).rows;
  for(const row of rows){try{await autorizarVistaCaptura(c,config,auth,{orderId:row.id,contextId});candidates.push({order_id:row.id,folio:row.folio});}catch(e){if(e instanceof ApiError&&[403,404].includes(e.status))continue;throw e;}}
 }
 return{current,candidates,capabilities:{can_manage:manageable}};
}
