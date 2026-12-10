import{ApiError}from'../security.js';import{labScope}from'../comun.js';import{autorizarArchivosCaptura}from'./captura-archivos.js';import{llegoATerminada}from'./ordenes.js';import{errorCancelacionCaptura,validarRelacionCancelacionCaptura}from'../../../../shared/captura-cancelacion.mjs';
import{longitudTexto}from'../../../../shared/captura-textos.mjs';
const fail=e=>{throw new ApiError(e.status,e.code);};
export async function prepararCancelacionCaptura(c,config,auth,{orderId,contextId,action,expectedRevision,reasonCode,reasonText,relatedOrderId=null}){
 const access=await autorizarArchivosCaptura(c,config,auth,{orderId,contextId,lock:true});
 if(access.portal){if(action!=='cancelar'||!access.resolved.context.permissions.includes('orders.create'))throw new ApiError(403,'NO_AUTORIZADO');}
 else if(!labScope(auth,action==='cancelar'?'ordenes.cancelar':'ordenes.administrar'))throw new ApiError(403,'NO_AUTORIZADO');
 const order=(await c.query(`SELECT o.*,a.revision::text AS admin_revision,a.folio,a.review_status,a.published_at,a.cancelled_at,a.delivered_at,a.approved_at,a.incorporation_status,a.amount::text,a.amount_source,a.current_quote_revision,EXISTS(SELECT 1 FROM production_units pu WHERE pu.laboratory_id=o.laboratory_id AND pu.order_id=o.id)AS in_production FROM orders o JOIN order_admin a ON(a.laboratory_id,a.order_id)=(o.laboratory_id,o.id)WHERE o.laboratory_id=$1 AND o.id=$2 FOR UPDATE OF o,a`,[config.labId,orderId])).rows[0];
 if(order.admin_revision!==expectedRevision)throw new ApiError(409,'REVISION_CAMBIO');
 order.ever_terminated=await llegoATerminada(c,config,orderId);const problem=errorCancelacionCaptura({action,order,portal:access.portal,canAdminister:labScope(auth,'ordenes.administrar')});if(problem)fail(problem);
 const catalog=action==='cancelar'?'motivos_cancelacion':'motivos_correccion_estado';
 const rows=(await c.query('SELECT code,label,attributes FROM tech_catalog_items WHERE laboratory_id=$1 AND catalog_key=$2 AND active ORDER BY code',[config.labId,catalog])).rows;
 if(!rows.length)throw new ApiError(409,'CONFIGURACION_PENDIENTE');const reason=rows.find(r=>r.code===reasonCode);if(!reason)throw new ApiError(422,'MOTIVO_INVALIDO');
 if(typeof reasonText!=='string'||!longitudTexto(reasonText)||longitudTexto(reasonText)>500)throw new ApiError(422,'MOTIVO_REQUERIDO');
 if(action==='cancelar'&&typeof reason.attributes?.exige_orden_relacionada!=='boolean')throw new ApiError(409,'CONFIGURACION_PENDIENTE');
 const related=relatedOrderId?(await c.query('SELECT id,laboratory_id,customer_id FROM orders WHERE laboratory_id=$1 AND id=$2',[config.labId,relatedOrderId])).rows[0]:null;
 if(relatedOrderId&&!related)throw new ApiError(422,'ORDEN_RELACIONADA_INVALIDA');const relation=validarRelacionCancelacionCaptura({order,related,requiresRelated:reason.attributes?.exige_orden_relacionada===true});if(relation)fail(relation);
 return{order,access,reason:{catalog,code:reason.code,label:reason.label,text:reasonText.trim()},relatedOrderId};
}
// Native pre-production mutation. Financial compensation is an explicit server-only seam:
// callers with charges must supply the existing D28/AUD07 adapter in the SAME transaction.
export async function cancelarAntesProduccionCaptura(c,config,auth,{orderId,contextId,expectedRevision,reasonCode,reasonText,relatedOrderId=null,key,compensarCargo=null,cancelarUnidades=null,cancelarInventario=null,cancellationRequestId=null}){
 const prepared=await prepararCancelacionCaptura(c,config,auth,{orderId,contextId,action:'cancelar',expectedRevision,reasonCode,reasonText,relatedOrderId});const{order,access,reason}=prepared;
 if(order.in_production&&!cancelarUnidades)throw new ApiError(409,'CANCELACION_PRODUCCION_REQUIERE_ADAPTADOR');
 if(order.in_production)await cancelarUnidades(c,config,{order,reason:reason.text,key});
 const cargo=(await c.query("SELECT id FROM charges WHERE laboratory_id=$1 AND order_id=$2 AND kind='orden'",[config.labId,orderId])).rows[0];if(cargo&&!compensarCargo)throw new ApiError(409,'CANCELACION_FINANCIERA_REQUIERE_ADAPTADOR');
 if(cargo)await compensarCargo(c,config,{orderId,auth,key,reason:reason.text});
 const {cancelarOrdenInventario}=await import('./reservas.js');const inventory=await(cancelarInventario??cancelarOrdenInventario)(c,config,{orderId,folio:order.folio,reason:reason.text,auth,key});
 const revision=(await c.query('UPDATE orders SET revision=revision+1 WHERE laboratory_id=$1 AND id=$2 RETURNING revision::text',[config.labId,orderId])).rows[0].revision;
 const adminRevision=(await c.query('UPDATE order_admin SET cancelled_at=clock_timestamp(),cancelled_by=$3,cancel_reason=$4,cancel_operation_id=$5,amount=NULL,amount_source=NULL,revision=revision+1 WHERE laboratory_id=$1 AND order_id=$2 RETURNING revision::text',[config.labId,orderId,auth.user_id,reason.text,key])).rows[0].revision;
 await c.query(`INSERT INTO order_state_changes(laboratory_id,id,order_id,order_revision,admin_revision,kind,from_state,to_state,side,reason_catalog,reason_code,reason_label,reason_text,related_order_id,actor_id,context_id,operation_id,change_request_id)VALUES($1,gen_random_uuid(),$2,$3,$4,'cancelacion',$5,'cancelada',$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,[config.labId,orderId,revision,adminRevision,order.review_status,access.portal?'clinica':'laboratorio',reason.catalog,reason.code,reason.label,reason.text,relatedOrderId,auth.user_id,contextId,key,cancellationRequestId]);
 const{cerrarPruebasPorCancelacion}=await import('./captura-pruebas.js');await cerrarPruebasPorCancelacion(c,config,{orderId,auth,key,contextId,reason:reason.text});
 const{eventoOrden}=await import('./ordenes.js');const{audit}=await import('../comun.js');await eventoOrden(c,config,{orderId,actor:auth.user_id,type:'orden_cancelada',title:'Orden cancelada',detail:reason.text,data:{side:access.portal?'clinica':'laboratorio',reason_code:reason.code,related_order_id:relatedOrderId}});await audit(c,config,{actor:auth.user_id,operation:key,module:'ordenes',entity:'orden',entityId:orderId,action:'orden_cancelada',data:{reason_code:reason.code,related_order_id:relatedOrderId}});
 return{status:200,result:{operation_id:key,order_id:orderId,revision,admin_revision:adminRevision},reference:orderId,notification:{orderId,side:access.portal?'clinica':'laboratorio',reason:reason.text,inventory}};
}
export async function compensarRevisionCaptura(c,config,auth,{orderId,contextId,action,expectedRevision,reasonCode,reasonText,key}){
 if(!['reabrir','anular_devolucion'].includes(action))throw new ApiError(422,'TRANSICION_INVALIDA');
 const{order,reason}=await prepararCancelacionCaptura(c,config,auth,{orderId,contextId,action,expectedRevision,reasonCode,reasonText});
 const original=(await c.query("SELECT id FROM order_reviews WHERE laboratory_id=$1 AND order_id=$2 AND outcome=$3 ORDER BY at DESC,id DESC LIMIT 1",[config.labId,orderId,action==='reabrir'?'conforme':'requiere_correccion'])).rows[0];if(!original)throw new ApiError(409,'REVISION_CAMBIO');
 const revision=(await c.query('UPDATE orders SET revision=revision+1 WHERE laboratory_id=$1 AND id=$2 RETURNING revision::text',[config.labId,orderId])).rows[0].revision,adminRevision=String(BigInt(order.admin_revision)+1n);
 await c.query(`INSERT INTO order_reviews(laboratory_id,id,order_id,outcome,observations,actor_id,operation_id,compensates_review_id,reason_catalog,reason_code,reason_label,reason_text,admin_revision)VALUES($1,gen_random_uuid(),$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,[config.labId,orderId,action==='reabrir'?'aceptacion_anulada':'devolucion_anulada',reason.text,auth.user_id,key,original.id,reason.catalog,reason.code,reason.label,reason.text,adminRevision]);
 await c.query("UPDATE order_admin SET review_status='en_revision',approved_at=NULL,approved_by=NULL,revision=revision+1 WHERE laboratory_id=$1 AND order_id=$2",[config.labId,orderId]);
 const{eventoOrden}=await import('./ordenes.js');const{audit,notify}=await import('../comun.js');const type=action==='reabrir'?'orden_reabierta':'estado_corregido';await eventoOrden(c,config,{orderId,actor:auth.user_id,type,title:action==='reabrir'?'Revisión del laboratorio reabierta':'Devolución anulada',detail:reason.text,data:{review_id:original.id,reason_code:reason.code}});await audit(c,config,{actor:auth.user_id,operation:key,module:'ordenes',entity:'orden',entityId:orderId,action:type,data:{review_id:original.id,reason_code:reason.code}});
 if(action==='reabrir')await notify(c,config,{kind:'inventario.orden_reabierta',severity:'advertencia',module:'inventarios',title:'Demanda de orden invalidada',body:'La revisión del laboratorio se reabrió. Inventarios debe resolver las reservas existentes; la nueva aceptación emitirá demanda nueva.',entity:'orden',entityId:orderId,audience:'inventario.surtir'});
 return{status:200,result:{operation_id:key,order_id:orderId,revision,admin_revision:adminRevision},reference:orderId};
}
export async function descancelarCaptura(c,config,auth,{orderId,contextId,expectedRevision,reasonCode,reasonText,key}){
 const{order,reason}=await prepararCancelacionCaptura(c,config,auth,{orderId,contextId,action:'descancelar',expectedRevision,reasonCode,reasonText});
 // David, 2026-12-09: el servidor aplica el mismo freno que la pantalla (captura-estado-ui). Al cancelar, las unidades de
 // producción se cancelan y descancelar no las restaura: sin el circuito de Producción, la orden quedaría «En producción»
 // con unidades muertas. Igual que cancelar en producción sin adaptador (CANCELACION_PRODUCCION_REQUIERE_ADAPTADOR).
 if(order.in_production)throw new ApiError(409,'ADAPTADOR_CANCELACION_PENDIENTE');
 const previous=(await c.query("SELECT from_state FROM order_state_changes WHERE laboratory_id=$1 AND order_id=$2 AND kind='cancelacion' ORDER BY order_revision DESC LIMIT 1",[config.labId,orderId])).rows[0];if(!previous)throw new ApiError(409,'HISTORIA_CANCELACION_REQUERIDA');
 const quote=order.current_quote_revision?(await c.query('SELECT total::text AS total FROM order_quotes WHERE laboratory_id=$1 AND order_id=$2 AND quote_revision=$3',[config.labId,orderId,order.current_quote_revision])).rows[0]:null;
 const revision=(await c.query('UPDATE orders SET revision=revision+1 WHERE laboratory_id=$1 AND id=$2 RETURNING revision::text',[config.labId,orderId])).rows[0].revision;
 // El pago aplicado no se toca ni se revierte el cargo/NC (D28); amount_source vuelve al origen de la última cotización (decisión de David, 2026-10-21).
 const adminRevision=(await c.query('UPDATE order_admin SET cancelled_at=NULL,cancelled_by=NULL,cancel_reason=NULL,cancel_operation_id=NULL,amount=$3,amount_source=CASE WHEN $3::numeric IS NULL THEN NULL WHEN $4::boolean THEN \'cotizacion\' ELSE \'lista\' END,revision=revision+1 WHERE laboratory_id=$1 AND order_id=$2 RETURNING revision::text',[config.labId,orderId,quote?.total??null,Boolean(quote)])).rows[0].revision;
 await c.query(`INSERT INTO order_state_changes(laboratory_id,id,order_id,order_revision,admin_revision,kind,from_state,to_state,side,reason_catalog,reason_code,reason_label,reason_text,actor_id,context_id,operation_id)VALUES($1,gen_random_uuid(),$2,$3,$4,'descancelacion','cancelada',$5,'laboratorio',$6,$7,$8,$9,$10,$11,$12)`,[config.labId,orderId,revision,adminRevision,previous.from_state,reason.catalog,reason.code,reason.label,reason.text,auth.user_id,contextId,key]);
 const{eventoOrden}=await import('./ordenes.js');const{audit,notify}=await import('../comun.js');await eventoOrden(c,config,{orderId,actor:auth.user_id,type:'orden_descancelada',title:'Orden descancelada',detail:reason.text});await audit(c,config,{actor:auth.user_id,operation:key,module:'ordenes',entity:'orden',entityId:orderId,action:'orden_descancelada',data:{reason_code:reason.code}});
 await notify(c,config,{kind:'finanzas.orden_descancelada',severity:'advertencia',module:'finanzas',title:'Orden descancelada',body:'La orden vuelve al estado previo y a su cotización guardada. Los movimientos de dinero existentes no se revierten; Cobranza decide los ajustes.',entity:'orden',entityId:orderId,audience:'finanzas.cobranza'});
 return{status:200,result:{operation_id:key,order_id:orderId,revision,admin_revision:adminRevision},reference:orderId};
}
