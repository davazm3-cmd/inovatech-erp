import {labScope} from '../comun.js';
import {autorizarSolicitudCambioCaptura} from './captura-solicitudes-cambio.js';
import {contarOtrasOrdenesCasoVisibles}from './captura-caso-visible.js';
import {llegoATerminada} from './ordenes.js';
export async function metadatosCancelacionSolicitud(c,config,auth,{orderId,contextId}){
 const a=await autorizarSolicitudCambioCaptura(c,config,auth,{orderId,contextId});
 const caseOthers=await contarOtrasOrdenesCasoVisibles(c,config,auth,{orderId,contextId,portal:a.portal});
 if(a.portal||a.resolved?.context.kind!=='lab_staff'||!labScope(auth,'ordenes.revisar')||!labScope(auth,'ordenes.cancelar'))return {can_apply:false,reasons:[],related_orders:[],case_other_orders:caseOthers};
 const o=(await c.query('SELECT o.customer_id,a.approved_at,a.cancelled_at,a.delivered_at FROM orders o JOIN order_admin a ON(a.laboratory_id,a.order_id)=(o.laboratory_id,o.id)WHERE o.laboratory_id=$1 AND o.id=$2',[config.labId,orderId])).rows[0];
 const terminated=await llegoATerminada(c,config,orderId);
 const reasons=(await c.query("SELECT code,label,attributes->'exige_orden_relacionada' requires_related FROM tech_catalog_items WHERE laboratory_id=$1 AND catalog_key='motivos_cancelacion' AND active ORDER BY label,code",[config.labId])).rows.filter(r=>typeof r.requires_related==='boolean');
 const related=(await c.query('SELECT o.id,a.folio FROM orders o JOIN order_admin a ON(a.laboratory_id,a.order_id)=(o.laboratory_id,o.id)WHERE o.laboratory_id=$1 AND o.customer_id=$2 AND o.id<>$3 AND a.folio IS NOT NULL ORDER BY o.created_at DESC,o.id LIMIT 100',[config.labId,o.customer_id,orderId])).rows;
 return {can_apply:Boolean(o.approved_at&&!o.cancelled_at&&!o.delivered_at&&!terminated&&reasons.length),reasons,related_orders:related,case_other_orders:caseOthers};
}
