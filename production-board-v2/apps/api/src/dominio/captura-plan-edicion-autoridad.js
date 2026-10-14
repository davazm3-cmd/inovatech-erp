import{ApiError}from'../security.js';
export async function comprobarOperacionPlanPublico(c,config,auth,{orderId,contextId,key}){
 const ok=(await c.query(`SELECT 1 FROM operations op JOIN orders o ON(o.laboratory_id,o.id)=(op.laboratory_id,$4::uuid)
 WHERE op.laboratory_id=$1 AND op.actor_id=$2 AND op.operation_id=$3 AND op.status IS NULL AND o.capture_schema='captura-v1'
 AND((op.command IN('editarCapturaOrden','vistaPreviaEdicionCaptura') AND op.order_id=$4 AND op.context_id=$5)
 OR(op.command='resolverSolicitudCambioCaptura' AND EXISTS(SELECT 1 FROM capture_change_request_applications m WHERE m.laboratory_id=$1 AND m.actor_id=$2 AND m.operation_id=$3 AND m.order_id=$4 AND m.context_id=$5 AND m.source_order_revision+1=o.revision)))`,[config.labId,auth.user_id,key,orderId,contextId])).rowCount;
 if(!ok)throw new ApiError(403,'NO_AUTORIZADO');
}
