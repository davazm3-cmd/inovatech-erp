import {ApiError} from '../security.js';
export async function exigirSolicitudesCompatiblesActualizacion(c,config,auth,{orderId,contextId,revision,key=null}){
 const marker=key?(await c.query(`SELECT m.request_id FROM capture_change_request_applications m JOIN operations op ON(op.laboratory_id,op.actor_id,op.operation_id)=(m.laboratory_id,m.actor_id,m.operation_id)
 JOIN order_contexts ctx ON(ctx.laboratory_id,ctx.id,ctx.user_id)=(m.laboratory_id,m.context_id,m.actor_id)
 JOIN order_change_requests r ON(r.laboratory_id,r.order_id,r.id)=(m.laboratory_id,m.order_id,m.request_id)
 WHERE m.laboratory_id=$1 AND m.actor_id=$2 AND m.operation_id=$3 AND m.order_id=$4 AND m.context_id=$5 AND m.source_order_revision+1=$6 AND op.command='resolverSolicitudCambioCaptura' AND op.status IS NULL AND ctx.active AND ctx.kind='lab_staff' AND r.status='abierta' AND r.request_kind='cambio'`,[config.labId,auth.user_id,key,orderId,contextId,revision])).rows[0]:null;
 if((await c.query("SELECT 1 FROM order_change_requests WHERE laboratory_id=$1 AND order_id=$2 AND status='abierta' AND($3::uuid IS NULL OR id<>$3) LIMIT 1",[config.labId,orderId,marker?.request_id??null])).rowCount)throw new ApiError(409,'SOLICITUD_CAMBIO_ABIERTA');
 return marker?.request_id??null;
}
