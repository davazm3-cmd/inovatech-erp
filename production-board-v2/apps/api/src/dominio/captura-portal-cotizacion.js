import {leerOrdenCaptura}from './captura-ordenes.js';
import {secret,digest,ApiError}from '../security.js';
import {autorizarActorCaptura}from '../customer-access.js';
import {guardarOrdenCaptura}from './captura-ordenes.js';
import {vistaPreviaCotizacionCaptura,guardarCotizacionNuevoPedidoPortalCaptura}from './captura-cotizacion-registro.js';
import {hashCanonical,snapshotFinancieroCotizacion,diferenciasCotizacionVista}from '../../../../shared/captura-cotizacion-referencia-codec.mjs';
export async function autoridadCostoNuevoPortal(c,config,auth,body,{lock=false}={}){
 const resolved=await autorizarActorCaptura(c,config,auth,{context_id:body.context_id,customer_id:body.customer_id,requesting_dentist_id:body.header.requesting_dentist_id},{lock});
 const monetary=['clinic_admin','independent_dentist'].includes(resolved.context.kind)&&resolved.context.permissions.includes('orders.economy.read');return {...resolved,monetary};
}
export async function previsualizarNuevoPedidoPortal(c,config,{auth,key,body}){
 const allowed=await autoridadCostoNuevoPortal(c,config,auth,body,{lock:true});
 if(!allowed.monetary)throw new ApiError(403,'NO_AUTORIZADO');
 // El DTO se analiza antes: no importes, IDs generados, work_id o cancelaciones ajenas.
 if(body.works.some(w=>w.work_id||(w.cancelled_proofs??[]).length))throw new ApiError(400,'DATOS_INVALIDOS');
 let preview,mapping,clinicalReport={};
 await c.query('SAVEPOINT new_order_quote_preview');
 try{
  const draft=await guardarOrdenCaptura(c,config,{auth,key,body});mapping=draft.works;clinicalReport={warnings:draft.warnings,suggestions:draft.suggestions};
  await c.query('SET CONSTRAINTS capture_tooth_state_valid,capture_line_valid,capture_line_tooth_valid,capture_connector_valid,capture_geometry_line,capture_geometry_tooth,capture_geometry_connector,capture_mouth_header,capture_mouth_state,check_capture_cycle_order,check_capture_cycle_admin,capture_sent_item_required,capture_clinical_message_bound,capture_clinical_reason_bound IMMEDIATE');
  preview=await vistaPreviaCotizacionCaptura(c,config,draft.order_id,{portal:true});
 }finally{await c.query('ROLLBACK TO SAVEPOINT new_order_quote_preview');await c.query('RELEASE SAVEPOINT new_order_quote_preview');}
 const reference=secret(),snapshot=snapshotFinancieroCotizacion({...preview,mapping});
 await c.query(`INSERT INTO capture_new_order_quote_previews(laboratory_id,reference_hash,order_id,customer_id,requesting_dentist_id,actor_id,context_id,session_hash,clinical_hash,financial_hash,financial_snapshot,operation_id,expires_at)
 VALUES($1,$2,NULL,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,[config.labId,digest(reference),body.customer_id,body.header.requesting_dentist_id,auth.user_id,body.context_id,auth.token_hash,hashCanonical(body),hashCanonical(snapshot),JSON.stringify(snapshot),key,auth.expires_at]);
 return {...clinicalReport,quote_reference:reference,quote:snapshot.quote};
}
// V-318 (SPEC): texto literal; la SPEC no define el formato de {lista}: aqui, cada linea con importe anterior → actual.
const dinero=v=>v==null?'sin precio':Number(v).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
export function mensajeCotizacionCambio(d){
 const items=d.lineas.map(l=>`${(l.actual??l.anterior).clave_precio} ${dinero(l.anterior?.neto)} → ${dinero(l.actual?.neto)}`);
 if(d.total_anterior!==d.total_actual)items.push(`total ${dinero(d.total_anterior)} → ${dinero(d.total_actual)}`);
 return `Los precios cambiaron desde que los vio: ${items.join('; ')}. Revíselos; al guardar, acepta los nuevos.`;
}
export async function comprobarReferenciaNuevoPedidoPortal(c,config,{auth,contextId,reference,body,mapping,built,quote,acceptedReferenceHash=null}){
 if(!acceptedReferenceHash&&(typeof reference!=='string'||!reference))throw new ApiError(409,'COTIZACION_REQUERIDA');
 const old=(await c.query(`SELECT clinical_hash,financial_hash,financial_snapshot FROM capture_new_order_quote_previews WHERE laboratory_id=$1 AND reference_hash=$2 AND actor_id=$3 AND context_id=$4 AND session_hash=$5 AND customer_id=$6 AND requesting_dentist_id=$7 AND expires_at>clock_timestamp()`,[config.labId,acceptedReferenceHash??digest(reference),auth.user_id,contextId,auth.token_hash,body.customer_id,body.header.requesting_dentist_id])).rows[0];
 if(!old)throw new ApiError(409,'COTIZACION_REQUERIDA','Vuelva a consultar la cotización.');
 const current=snapshotFinancieroCotizacion({built,quote,mapping});
 if(old.clinical_hash!==hashCanonical(body)||old.financial_hash!==hashCanonical(current)){
  const d=diferenciasCotizacionVista(old.financial_snapshot,current),e=new ApiError(409,'COTIZACION_CAMBIO',mensajeCotizacionCambio(d));
  e.quote_changes={previous_total:d.total_anterior,current_total:d.total_actual,lines:d.lineas.map(l=>({line_key:l.linea_id,previous_amount:l.anterior?.neto??null,current_amount:l.actual?.neto??null,previous_unit_price:l.anterior?.precio_unitario??null,current_unit_price:l.actual?.precio_unitario??null})),pending_count:current.quote.pendientes.length};throw e;
 }
 return current;
}
export async function guardarNuevoPedidoPortal(c,config,{auth,key,body,quoteReference,duplicateSourceId=null}){
 const allowed=await autoridadCostoNuevoPortal(c,config,auth,body,{lock:true});
 if(!['clinic_admin','clinic_staff','clinic_dentist','independent_dentist'].includes(allowed.context.kind))throw new ApiError(403,'NO_AUTORIZADO');
 if(!allowed.monetary&&quoteReference!=null)throw new ApiError(403,'NO_AUTORIZADO');
 if(allowed.monetary&&!quoteReference)throw new ApiError(409,'COTIZACION_REQUERIDA');
 const draft=await guardarOrdenCaptura(c,config,{auth,key,body,duplicateSourceId});
 if(allowed.monetary){
  const accepted=await guardarCotizacionNuevoPedidoPortalCaptura(c,config,{auth,key,orderId:draft.order_id,contextId:body.context_id,reference:quoteReference,body,mapping:draft.works});
  await c.query(`INSERT INTO capture_new_order_quote_acceptances(laboratory_id,order_id,quote_revision,reference_hash,body_snapshot,mapping,actor_id,operation_id)VALUES($1,$2,$3,$4,$5,$6,$7,$8)`,[config.labId,draft.order_id,accepted.quote_revision,digest(quoteReference),JSON.stringify(body),JSON.stringify(draft.works),auth.user_id,key]);
 }
 return draft; // No money in command receipt. Staff has no quote acceptance.
}
// Enviar una orden guardada: current native revision must match the accepted snapshot.
// Called BEFORE aplicarAccionCiclo/117 in the same RR transaction, never approves order.
export async function aceptarCostoAlEnviarNuevoPortal(c,config,{auth,key,orderId,contextId,reference=null}){
 const source=(await c.query(`SELECT a.body_snapshot,a.mapping,q.base_order_revision::text,p.reference_hash FROM capture_new_order_quote_acceptances a JOIN order_quotes q ON(q.laboratory_id,q.order_id,q.quote_revision)=(a.laboratory_id,a.order_id,a.quote_revision)JOIN capture_new_order_quote_previews p ON(p.laboratory_id,p.reference_hash)=(a.laboratory_id,a.reference_hash)WHERE a.laboratory_id=$1 AND a.order_id=$2 ORDER BY a.quote_revision DESC LIMIT 1`,[config.labId,orderId])).rows[0];
 if(!source)throw new ApiError(409,'COTIZACION_REQUERIDA');
 const body={...source.body_snapshot,context_id:contextId},allowed=await autoridadCostoNuevoPortal(c,config,auth,body,{lock:true});
 if(!allowed.monetary)throw new ApiError(403,'NO_AUTORIZADO');
 const current=(await c.query('SELECT revision::text FROM orders WHERE laboratory_id=$1 AND id=$2',[config.labId,orderId])).rows[0];
 if(current?.revision!==source.base_order_revision)throw new ApiError(409,'COTIZACION_CAMBIO','Vuelva a consultar la cotización del pedido actualizado.');
 // Opaque reference isn't stored raw. An unchanged send can compare against stored hash
 // with a closed server checker; a renewed preview may be supplied after price change.
 const preparedQuote=await vistaPreviaCotizacionCaptura(c,config,orderId,{portal:true});
 await comprobarReferenciaNuevoPedidoPortal(c,config,{auth,contextId,reference,acceptedReferenceHash:reference?null:source.reference_hash,body,mapping:source.mapping,...preparedQuote});
 return {persist:()=>guardarCotizacionNuevoPedidoPortalCaptura(c,config,{auth,key,orderId,contextId,reference,body,mapping:source.mapping,acceptedReferenceHash:reference?null:source.reference_hash,preparedQuote})};
}

// Renew the saved proposal's price without reconstructing or modifying clinical content.
export async function previsualizarCostoEnvioPortal(c,config,{auth,key,orderId,body}){
 const dto=await leerOrdenCaptura(c,config,auth,orderId,body.context_id,{lock:true});
 const allowed=await autoridadCostoNuevoPortal(c,config,auth,{context_id:body.context_id,customer_id:dto.customer_id,header:dto.header},{lock:true});
 if(!allowed.monetary)throw new ApiError(403,'NO_AUTORIZADO');
 if(dto.revision!==body.expected_revision)throw new ApiError(409,'REVISION_CAMBIO');
 if(dto.cycle.review_status!=='borrador'||dto.cycle.published_at||dto.cycle.discarded_at||dto.awaiting_clinic_approval)throw new ApiError(409,'TRANSICION_INVALIDA');
 const source=(await c.query(`SELECT a.body_snapshot,a.mapping,q.base_order_revision::text FROM capture_new_order_quote_acceptances a JOIN order_quotes q ON(q.laboratory_id,q.order_id,q.quote_revision)=(a.laboratory_id,a.order_id,a.quote_revision)WHERE a.laboratory_id=$1 AND a.order_id=$2 ORDER BY a.quote_revision DESC LIMIT 1`,[config.labId,orderId])).rows[0];
 if(!source||source.base_order_revision!==dto.revision)throw new ApiError(409,'COTIZACION_REQUERIDA');
 const proposal={...source.body_snapshot,context_id:body.context_id},preview=await vistaPreviaCotizacionCaptura(c,config,orderId,{portal:true}),snapshot=snapshotFinancieroCotizacion({...preview,mapping:source.mapping}),reference=secret();
 await c.query(`INSERT INTO capture_new_order_quote_previews(laboratory_id,reference_hash,order_id,customer_id,requesting_dentist_id,actor_id,context_id,session_hash,clinical_hash,financial_hash,financial_snapshot,operation_id,expires_at)VALUES($1,$2,NULL,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,[config.labId,digest(reference),dto.customer_id,dto.header.requesting_dentist_id,auth.user_id,body.context_id,auth.token_hash,hashCanonical(proposal),hashCanonical(snapshot),JSON.stringify(snapshot),key,auth.expires_at]);
 return{quote_reference:reference,quote:snapshot.quote};
}
