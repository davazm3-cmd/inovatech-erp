import {avisarCancelacionCaptura} from './captura-cancelacion-avisos.js';
import {randomUUID} from 'node:crypto';
import {ApiError} from '../security.js';
import {MOTIVO_CANCELACION_CAPTURA_MAX,referenciaMotivoCancelacionCaptura} from '../../../../shared/captura-cancelacion-motivo.mjs';
import {longitudTexto} from '../../../../shared/captura-textos.mjs';
import {cancelarOrdenInventario} from './reservas.js';
import {labScope,notify,audit} from '../comun.js';
import {bloquearEnviosDe,cancelarUnidadesDeOrden} from './flujo.js';
import {SALDOS_CTE,bloquearCuenta,avanzarCuenta,comprobarSaldos,puedeEmitirNota} from './finanzas.js';
import {cancelarAntesProduccionCaptura} from './captura-cancelacion.js';
// D28/AUD07: immutable compensation only for pre-production system allocations.
export async function compensarCargoCancelacionCaptura(c,config,{orderId,auth,key,reason}){
 const cargo=(await c.query("SELECT ch.id,ch.folio,ch.customer_id,ch.created_by,ch.operation_id,a.folio order_folio FROM charges ch JOIN order_admin a ON(a.laboratory_id,a.order_id)=(ch.laboratory_id,ch.order_id) WHERE ch.laboratory_id=$1 AND ch.order_id=$2 AND ch.kind='orden' ORDER BY ch.created_at LIMIT 1",[config.labId,orderId])).rows[0];
 if(!cargo)return null;
 // F1 (pruebas 2026-11-12): el aviso dice qué orden, qué cargo, cuántas unidades y el motivo, como el de la cancelación del tablero.
 const unidades=Number((await c.query('SELECT count(*) n FROM production_units WHERE laboratory_id=$1 AND order_id=$2',[config.labId,orderId])).rows[0].n);
 const motivo=reason?` Motivo: ${reason}`:'';
 if(unidades>0){await notify(c,config,{kind:'finanzas.orden_cancelada',severity:'advertencia',module:'finanzas',title:`Orden ${cargo.order_folio} cancelada en producción con cargo ${cargo.folio}`.slice(0,200),body:`La orden estaba en producción (${unidades} unidad(es)). Cobranza debe resolver los movimientos existentes; no se anularon pagos ni cargos.${motivo}`.slice(0,2000),entity:'orden',entityId:orderId,audience:'finanzas.cobranza'});return {decision_required:true};}
 await bloquearCuenta(c,config,cargo.customer_id);
 const systemApplied=(await c.query(`SELECT a.payment_id,least(sum(a.amount),coalesce(sum(a.amount) FILTER(WHERE a.amount>0 AND a.operation_id=$3 AND a.applied_by=$4),0))::numeric(14,2)::text amount
 FROM payment_applications a WHERE a.laboratory_id=$1 AND a.charge_id=$2 GROUP BY a.payment_id HAVING least(sum(a.amount),coalesce(sum(a.amount) FILTER(WHERE a.amount>0 AND a.operation_id=$3 AND a.applied_by=$4),0))>0 ORDER BY a.payment_id`,[config.labId,cargo.id,cargo.operation_id,cargo.created_by])).rows;
 for(const x of systemApplied)await c.query('INSERT INTO payment_applications(laboratory_id,id,payment_id,charge_id,amount,applied_by,operation_id)VALUES($1,$2,$3,$4,-($5::numeric),$6,$7)',[config.labId,randomUUID(),x.payment_id,cargo.id,x.amount,auth.user_id,key]);
 const balance=(await c.query(`WITH ${SALDOS_CTE} SELECT balance::text,applied=0 no_applied,balance>0 pending FROM saldos WHERE id=$2`,[config.labId,cargo.id])).rows[0];
 let credit=null;
 // P2-1 (David, 2026-12-08): solo alguien de Finanzas emite la nota; sin ese permiso (Recepción, Coordinación, el portal) el saldo
 // queda por decidir y Finanzas lo acredita o lo cobra.
 const sinNotaPorPermiso=!!(balance?.no_applied&&balance.pending)&&!puedeEmitirNota(auth);
 if(balance?.no_applied&&balance.pending&&!sinNotaPorPermiso){credit=(await c.query('INSERT INTO charge_credits(laboratory_id,id,charge_id,amount,reason,created_by,operation_id)VALUES($1,$2,$3,$4,$5,$6,$7)RETURNING folio',[config.labId,randomUUID(),cargo.id,balance.balance,'Orden cancelada antes de producción',auth.user_id,key])).rows[0];}
 if(credit||systemApplied.length){await comprobarSaldos(c);await avanzarCuenta(c,config,cargo.customer_id);}
 await audit(c,config,{actor:auth.user_id,operation:key,module:'finanzas',entity:'orden',entityId:orderId,action:'compensacion_cancelacion',data:{system_allocations_reversed:systemApplied.length,credit_folio:credit?.folio??null,reason}});
 if(!credit&&balance&&!balance.no_applied)await notify(c,config,{kind:'finanzas.orden_cancelada',severity:'advertencia',module:'finanzas',title:`Orden ${cargo.order_folio} cancelada con pagos aplicados al cargo ${cargo.folio}`.slice(0,200),body:`Cobranza debe decidir sobre los pagos aplicados por una persona. No se devolvió dinero.${motivo}`.slice(0,2000),entity:'orden',entityId:orderId,audience:'finanzas.cobranza'});
 if(sinNotaPorPermiso)await notify(c,config,{kind:'finanzas.orden_cancelada',severity:'advertencia',module:'finanzas',title:`Orden ${cargo.order_folio} cancelada antes de producción con cargo ${cargo.folio}`.slice(0,200),body:`${systemApplied.length?'El anticipo que el sistema aplicó al aprobar se desaplicó y vuelve a ser saldo a favor del cliente. ':''}No llegó a producción y no quedaron pagos aplicados: su saldo queda por decidir. Finanzas emite la nota de crédito («se acredita») o decide cobrarlo.${motivo}`.slice(0,2000),entity:'orden',entityId:orderId,audience:'finanzas.cobranza'});
 return {credit,system_allocations_reversed:systemApplied.length};
}
export async function cancelarOrdenCapturaIntegrada(c,config,auth,args){
 if(typeof args.reasonText!=='string'||!longitudTexto(args.reasonText)||longitudTexto(args.reasonText)>MOTIVO_CANCELACION_CAPTURA_MAX)throw new ApiError(422,'MOTIVO_FUERA_RANGO','El motivo debe tener de 1 a 500 caracteres y se conserva íntegro en la historia de la cancelación.');
 // Logistics lock order is mandatory; do not first lock order_admin through prepare.
 const enviosBloqueados=await bloquearEnviosDe(c,config,{orderId:args.orderId});
 const result=await cancelarAntesProduccionCaptura(c,config,auth,{...args,compensarCargo:compensarCargoCancelacionCaptura,
  cancelarInventario:async(client,cfg,scope)=>cancelarOrdenInventario(client,cfg,{...scope,reason:referenciaMotivoCancelacionCaptura(scope.reason,{actorId:auth.user_id,operationId:scope.key})}),
  cancelarUnidades:async(client,cfg,{order,reason,key})=>cancelarUnidadesDeOrden(client,cfg,{orderId:order.id,folio:order.folio,reason:referenciaMotivoCancelacionCaptura(reason,{actorId:auth.user_id,operationId:key}),auth,key,incorporada:order.incorporation_status==='incorporada',enviosBloqueados})});
 await avisarCancelacionCaptura(c,config,{auth,key:args.key,orderId:args.orderId});
 return result;
}
export async function aplicarSolicitudCancelacionCaptura({client:c,config,auth,key,orderId,contextId,request,expectedOrderRevision,cancellation}){
 if(!labScope(auth,'ordenes.cancelar')||request.request_kind!=='cancelacion')throw new ApiError(403,'NO_AUTORIZADO');
 if(!cancellation)throw new ApiError(422,'MOTIVO_REQUERIDO');
 const row=(await c.query('SELECT o.revision::text,a.revision::text admin_revision FROM orders o JOIN order_admin a ON(a.laboratory_id,a.order_id)=(o.laboratory_id,o.id) WHERE o.laboratory_id=$1 AND o.id=$2',[config.labId,orderId])).rows[0];
 if(!row||row.revision!==expectedOrderRevision||String(request.base_order_revision)!==row.revision)throw new ApiError(409,'REVISION_CAMBIO');
 return cancelarOrdenCapturaIntegrada(c,config,auth,{orderId,contextId,key,expectedRevision:row.admin_revision,reasonCode:cancellation.reason_code,reasonText:cancellation.reason_text,relatedOrderId:cancellation.related_order_id??null,cancellationRequestId:request.id});
}
