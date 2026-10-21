import {exigirSolicitudesCompatiblesActualizacion} from './captura-aceptacion-gate.js';
import {randomUUID} from 'node:crypto';
import {ApiError} from '../security.js';
import {requireAny,audit} from '../comun.js';
import {customerContext} from '../customer-access.js';
import {leerOrdenCaptura} from './captura-ordenes.js';
import {comprobarAceptacionCaptura} from './captura-revision.js';
import {compromisosActualizacion} from '../../../../shared/captura-aceptacion-compromisos.mjs';
import {fechaCompromisoOrdenCaptura} from '../../../../shared/captura-fechas.mjs';
import {longitudTexto} from '../../../../shared/captura-textos.mjs';
import {demandSnapshot} from '../inventory.js';
import {almacenPredeterminado} from '../almacen.js';
import {liberarDemanda,materialAfectado,demandaPorReservar,avisarMaterialPendiente} from './demanda-reemplazo.js';
// D-CAP-79 (decisión de David del 2026-10-21): cambiar cantidad, concepto o versión de un trabajo de una orden aceptada, o
// retirarlo o restaurarlo, reemplaza su demanda de material con el mismo mecanismo que la corrección de órdenes devueltas.
// Las reservas pendientes del trabajo afectado se cancelan; lo ya entregado queda por resolver; la demanda nueva sale en un
// evento orden_enviada. Un trabajo sin demanda (agregado después de aceptar, o restaurado en esta operación) solo la recibe.
async function reemplazarDemanda(c,config,{auth,key,orderId,contextId,dto,reviewId,reason}){
 const works=(await c.query(`SELECT w.id,w.position,w.work_revision::text AS work_revision,w.retired_at IS NOT NULL AS retirado,ev.event_id IS NOT NULL AS con_demanda,
  ev.work_demand->>'catalog_item_id' AS item,ev.work_demand->>'catalog_item_version' AS version,ev.work_demand->>'work_quantity' AS cantidad,
  EXISTS(SELECT 1 FROM stock_reservations r WHERE r.laboratory_id=w.laboratory_id AND r.work_id=w.id AND r.status IN('reservada','faltante'))
   OR EXISTS(SELECT 1 FROM inventory_delivery_custody k WHERE k.laboratory_id=w.laboratory_id AND k.work_id=w.id AND k.assigned>0) AS con_material,
  EXISTS(SELECT 1 FROM order_state_changes s WHERE s.laboratory_id=w.laboratory_id AND s.work_id=w.id AND s.kind='restauracion_trabajo' AND s.operation_id=$3) AS restaurado
  FROM works w LEFT JOIN LATERAL inventory_work_demand_event(w.laboratory_id,w.id) ev ON true WHERE w.laboratory_id=$1 AND w.order_id=$2 ORDER BY w.position`,[config.labId,orderId,key])).rows;
 const afectados=[],nuevos=[];
 for(const t of works){
  if(t.retirado){if(t.con_material)afectados.push({id:t.id,motivo:'trabajo retirado',position:t.position,work_revision:t.work_revision,retirado:true});continue;}
  const w=dto.works.find(x=>x.work_id===t.id);if(!w)continue;
  if(!t.con_demanda||t.restaurado&&!t.con_material){nuevos.push(w);continue;}
  if(t.item===w.catalog_item_id&&t.version===w.catalog_item_version&&Number(t.cantidad)===Number(w.quantity))continue;
  afectados.push({id:t.id,motivo:'demanda reemplazada',position:t.position,work_revision:w.work_revision,retirado:false});nuevos.push(w);
 }
 if(!afectados.length&&!nuevos.length)return {reservations_cancelled:0,material_pending:[]};
 const folio=(await c.query('SELECT folio FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',[config.labId,orderId])).rows[0].folio;
 const {canceladas,custodia}=await liberarDemanda(c,config,auth,key,{orderId,folio,accion:'Actualización de la aceptación',afectados});
 const demand=await demandSnapshot(c,config,nuevos.map(w=>({work_id:w.work_id,client_work_key:w.work_id,category:w.category,catalog_item_id:w.catalog_item_id,catalog_item_version:w.catalog_item_version,quantity:w.quantity})));
 const material=await materialAfectado(c,config,auth,key,{afectados,demand,custodia,folio,reason});
 const reservar=demandaPorReservar(demand,material);
 if(reservar.length){
  const eventRev=(await c.query('SELECT(coalesce(max(revision),0)+1)::text AS revision FROM business_events WHERE laboratory_id=$1 AND order_id=$2',[config.labId,orderId])).rows[0].revision;
  await c.query(`INSERT INTO business_events(laboratory_id,id,order_id,actor_id,operation_id,type,revision,schema_version,content) VALUES($1,$2,$3,$4,$5,'orden_enviada',$6,'2',$7)`,[config.labId,randomUUID(),orderId,auth.user_id,key,eventRev,{work_ids:reservar.map(w=>w.work_id),demand:reservar,warehouse_id:await almacenPredeterminado(c,config,{requerido:true}),contract_version:'2',customer_id:dto.customer_id,context_id:contextId,accepted_review_id:reviewId}]);
 }
 await avisarMaterialPendiente(c,config,{orderId,folio,pendiente:material.pendiente});
 return {reservations_cancelled:canceladas,material_pending:material.pendiente};
}
export async function actualizarAceptacionCaptura(c,config,{auth,key,orderId,contextId,reason,quoteRevision,commitments=[]}){
 requireAny(auth,'ordenes.revisar');const {context}=await customerContext(c,auth,contextId,{lock:true});
 if(context.kind!=='lab_staff')throw new ApiError(403,'NO_AUTORIZADO');
 const dto=await leerOrdenCaptura(c,config,auth,orderId,contextId,{lock:true});
 if(dto.cycle.cancelled_at||dto.cycle.delivered_at)throw new ApiError(409,'ORDEN_CERRADA');
 if(!dto.cycle.approved_at||dto.cycle.review_status!=='revisada_conforme'||dto.cycle.frozen_at||(await c.query('SELECT 1 FROM production_units WHERE laboratory_id=$1 AND order_id=$2 LIMIT 1',[config.labId,orderId])).rowCount)throw new ApiError(409,'TRANSICION_INVALIDA');
 if(typeof reason!=='string'||!reason.trim()||longitudTexto(reason)>500)throw new ApiError(422,'MOTIVO_REQUERIDO');
 const previous=(await c.query(`SELECT r.id,r.priority FROM order_reviews r WHERE r.laboratory_id=$1 AND r.order_id=$2 AND r.outcome='conforme' AND NOT EXISTS(SELECT 1 FROM order_reviews a WHERE a.laboratory_id=r.laboratory_id AND a.compensates_review_id=r.id) ORDER BY r.at DESC,r.id DESC LIMIT 1`,[config.labId,orderId])).rows[0];
 if(!previous)throw new ApiError(409,'CONFIGURACION_PENDIENTE','Falta el registro comprobable de la aceptación vigente.');
 const rows=(await c.query('SELECT work_id,work_revision::text,committed_due_date::text,requested_due_date::text,requested_due_date_response FROM order_review_works WHERE laboratory_id=$1 AND review_id=$2',[config.labId,previous.id])).rows;
 const admin=(await c.query(`SELECT wa.work_id,wa.committed_due_date::text,last.reason_code,last.reason FROM work_admin wa LEFT JOIN LATERAL(SELECT ch.reason_code,ch.reason FROM work_commitment_changes ch WHERE ch.laboratory_id=wa.laboratory_id AND ch.work_id=wa.work_id AND ch.new_date=wa.committed_due_date ORDER BY ch.at DESC,ch.id DESC LIMIT 1)last ON true WHERE wa.laboratory_id=$1 AND wa.order_id=$2`,[config.labId,orderId])).rows;
 let entries;try{entries=compromisosActualizacion({works:dto.works,headerRequestedDate:dto.header.requested_due_date,previousRows:rows,adminRows:admin,provided:commitments});}catch(e){if(e.message==='COMPROMISOS_INCOMPLETOS')throw new ApiError(409,'COMPROMISOS_INCOMPLETOS','Confirme la fecha compromiso y la respuesta a la fecha deseada de los trabajos modificados o restaurados.');throw e;}
 const updateRequestId=await exigirSolicitudesCompatiblesActualizacion(c,config,auth,{orderId,contextId,revision:dto.revision,key});
 const {dates}=await comprobarAceptacionCaptura(c,config,auth,{dto,contextId,quoteRevision,commitments:entries,reconciliationKey:key});
 const id=randomUUID(),due=fechaCompromisoOrdenCaptura(dates.map(d=>({committed_due_date:d.fecha})));
 await c.query(`INSERT INTO order_reviews(laboratory_id,id,order_id,outcome,priority,committed_due_date,actor_id,operation_id,reviewed_order_revision,reviewed_header_revision,quote_revision,updates_review_id,update_reason,update_request_id)
 VALUES($1,$2,$3,'conforme',$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,[config.labId,id,orderId,previous.priority,due,auth.user_id,key,dto.revision,dto.header_revision,quoteRevision,previous.id,reason.trim(),updateRequestId]);
 for(const date of dates){
  await c.query(`INSERT INTO order_review_works(laboratory_id,review_id,order_id,work_id,work_revision,committed_due_date,requested_due_date,requested_due_date_response) VALUES($1,$2,$3,$4,$5,$6,$7,$8)`,[config.labId,id,orderId,date.work_id,date.work_revision,date.fecha,date.requested_due_date,date.requested_due_date_response]);
  await c.query('SELECT captura_compromiso_aceptado($1,$2,$3,$4,$5,$6,$7,$8)',[config.labId,id,date.work_id,auth.user_id,key,JSON.stringify(date),date.motivo?.code??null,date.motivo?.text??null]);
 }
 const material=await reemplazarDemanda(c,config,{auth,key,orderId,contextId,dto,reviewId:id,reason:reason.trim()});
 await c.query('UPDATE order_admin SET committed_due_date=$3,revision=revision+1 WHERE laboratory_id=$1 AND order_id=$2',[config.labId,orderId,due]);
 await audit(c,config,{actor:auth.user_id,operation:key,module:'ordenes',entity:'orden',entityId:orderId,action:'aceptacion_actualizada',data:{previous_review_id:previous.id,review_id:id,reviewed_order_revision:dto.revision,quote_revision:quoteRevision,reason:reason.trim(),...material}});
 return {review_id:id,previous_review_id:previous.id,quote_revision:quoteRevision};
}
