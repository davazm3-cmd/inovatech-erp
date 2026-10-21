import {randomUUID} from 'node:crypto';
import {ApiError} from '../security.js';
import {requireAny,audit} from '../comun.js';
import {customerContext} from '../customer-access.js';
import {liberarDemanda,materialAfectado,avisarMaterialPendiente} from './demanda-reemplazo.js';
export async function reconciliarRetiroCongelado(c,config,{auth,key,orderId,workId,restore,body,cancel=false}){
 requireAny(auth,cancel?'ordenes.cancelar':'ordenes.revisar');if(restore)throw new ApiError(409,'TRANSICION_INVALIDA');
 const {context}=await customerContext(c,auth,body.context_id,{lock:true});if(context.kind!=='lab_staff')throw new ApiError(403,'NO_AUTORIZADO');
 const current=(await c.query(`SELECT o.revision::text,o.header_revision::text,a.approved_at,a.review_status,a.frozen_at,a.current_quote_revision::text,a.frozen_quote_revision::text,a.cancelled_at,a.delivered_at
 FROM orders o JOIN order_admin a ON(a.laboratory_id,a.order_id)=(o.laboratory_id,o.id)WHERE o.laboratory_id=$1 AND o.id=$2 FOR UPDATE OF o,a`,[config.labId,orderId])).rows[0];
 if(!current?.frozen_at||!current.approved_at||current.review_status!=='revisada_conforme'||current.cancelled_at||current.delivered_at||current.current_quote_revision!==current.frozen_quote_revision)throw new ApiError(409,'TRANSICION_INVALIDA');
 // Retiro sin UP propia: reservas pendientes canceladas y material entregado «por resolver» (causa retiro), con el mismo
 // mecanismo que la corrección y la actualización de la aceptación (decisión de David del 2026-10-21). La cancelación
 // de un trabajo resuelve su material en su propio adaptador.
 let material={reservations_cancelled:0,material_pending:[]};
 if(!cancel){
  const w=(await c.query('SELECT w.position,w.work_revision::text,a.folio FROM works w JOIN order_admin a ON(a.laboratory_id,a.order_id)=(w.laboratory_id,w.order_id)WHERE w.laboratory_id=$1 AND w.id=$2',[config.labId,workId])).rows[0];
  const afectados=[{id:workId,motivo:'trabajo retirado',position:w.position,work_revision:w.work_revision,retirado:true}];
  const {canceladas,custodia}=await liberarDemanda(c,config,auth,key,{orderId,folio:w.folio,accion:'Retiro de trabajo',afectados,reemplaza:false});
  const m=await materialAfectado(c,config,auth,key,{afectados,demand:[],custodia,folio:w.folio,reason:body.reason});
  await avisarMaterialPendiente(c,config,{orderId,folio:w.folio,pendiente:m.pendiente});
  material={reservations_cancelled:canceladas,material_pending:m.pendiente};
 }
 const h=(await c.query('SELECT id FROM order_state_changes WHERE laboratory_id=$1 AND order_id=$2 AND work_id=$3 AND operation_id=$4 AND actor_id=$5 AND context_id=$6 AND kind=$8 AND order_revision=$7',[config.labId,orderId,workId,key,auth.user_id,body.context_id,current.revision,cancel?'cancelacion_trabajo':'retiro_trabajo'])).rows[0];if(!h)throw new ApiError(403,'NO_AUTORIZADO');
 const previous=(await c.query("SELECT id,priority,quote_revision::text,reviewed_header_revision::text FROM order_reviews r WHERE laboratory_id=$1 AND order_id=$2 AND outcome='conforme' AND NOT EXISTS(SELECT 1 FROM order_reviews annul WHERE annul.laboratory_id=r.laboratory_id AND annul.compensates_review_id=r.id)ORDER BY at DESC,id DESC LIMIT 1",[config.labId,orderId])).rows[0];
 if(!previous||previous.quote_revision!==current.frozen_quote_revision||previous.reviewed_header_revision!==current.header_revision)throw new ApiError(409,'ACEPTACION_INCOMPLETA');
 // Retained work snapshots come solely from the real preceding acceptance.
 const rows=(await c.query(`SELECT rw.work_id,rw.work_revision::text,rw.committed_due_date::text,rw.requested_due_date::text,rw.requested_due_date_response FROM works w JOIN order_review_works rw ON(rw.laboratory_id,rw.work_id)=(w.laboratory_id,w.id)AND rw.review_id=$3 WHERE w.laboratory_id=$1 AND w.order_id=$2 AND w.retired_at IS NULL ORDER BY w.position`,[config.labId,orderId,previous.id])).rows;
 if(!rows.length||rows.some(r=>!r.committed_due_date))throw new ApiError(409,'ACEPTACION_INCOMPLETA');
 const due=rows.map(r=>r.committed_due_date).sort()[0],id=randomUUID();
 await c.query(`INSERT INTO order_reviews(laboratory_id,id,order_id,outcome,priority,committed_due_date,actor_id,operation_id,reviewed_order_revision,reviewed_header_revision,quote_revision,updates_review_id,update_reason,frozen_retirement_change_id)VALUES($1,$2,$3,'conforme',$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,[config.labId,id,orderId,previous.priority,due,auth.user_id,key,current.revision,current.header_revision,current.frozen_quote_revision,previous.id,body.reason,h.id]);
 for(const r of rows)await c.query('INSERT INTO order_review_works(laboratory_id,review_id,order_id,work_id,work_revision,committed_due_date,requested_due_date,requested_due_date_response)VALUES($1,$2,$3,$4,$5,$6,$7,$8)',[config.labId,id,orderId,r.work_id,r.work_revision,r.committed_due_date,r.requested_due_date,r.requested_due_date_response]);
 await c.query('UPDATE order_admin SET committed_due_date=$3,revision=revision+1 WHERE laboratory_id=$1 AND order_id=$2',[config.labId,orderId,due]);
 await audit(c,config,{actor:auth.user_id,operation:key,module:'ordenes',entity:'orden',entityId:orderId,action:'aceptacion_retiro_congelado',data:{previous_review_id:previous.id,review_id:id,retirement_history_id:h.id,quote_revision:current.frozen_quote_revision,work_ids:rows.map(r=>r.work_id),...material}});
 return {review_id:id,quote_revision:current.frozen_quote_revision};
}
