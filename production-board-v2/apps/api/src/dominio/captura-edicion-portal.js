import {secret,digest,ApiError} from '../security.js';
import {customerContext} from '../customer-access.js';
import {autorizarEdicionNativa} from './captura-edicion-nativa.js';
import {guardarOrdenCaptura} from './captura-ordenes.js';
import {vistaPreviaCotizacionCaptura} from './captura-cotizacion-registro.js';
import {hashCanonical,snapshotFinancieroCotizacion,diferenciasCotizacionVista} from '../../../../shared/captura-cotizacion-referencia-codec.mjs';
export async function autorizarEdicionMonetariaPortal(c,config,auth,{orderId,contextId,body=null,lock=false}){
 const {context}=await customerContext(c,auth,contextId,{lock});
 if(!['clinic_admin','independent_dentist'].includes(context.kind)||!['orders.read','orders.create','orders.economy.read'].every(p=>context.permissions.includes(p)))throw new ApiError(403,'NO_AUTORIZADO');
 return autorizarEdicionNativa(c,config,auth,{orderId,contextId,body,lock});
}
export async function vistaPreviaEdicionPortalCaptura(c,config,{auth,key,orderId,body}){
 const {dto}=await autorizarEdicionMonetariaPortal(c,config,auth,{orderId,contextId:body.context_id,body,lock:true});
 if(dto.revision!==body.expected_revision)throw new ApiError(409,'REVISION_CAMBIO');
 let preview,mapping,clinicalReport={};await c.query('SAVEPOINT edit_portal_quote_preview');
 try{
  const edited=await guardarOrdenCaptura(c,config,{auth,key,orderId,body,edicionEnviada:true,edicionPrevia:true});mapping=edited.works;clinicalReport={warnings:edited.warnings,suggestions:edited.suggestions};
  await c.query('SET CONSTRAINTS capture_tooth_state_valid,capture_line_valid,capture_line_tooth_valid,capture_connector_valid,capture_geometry_line,capture_geometry_tooth,capture_geometry_connector,capture_mouth_header,capture_mouth_state,check_capture_cycle_order,check_capture_cycle_admin,capture_sent_item_required,capture_clinical_message_bound,capture_clinical_reason_bound IMMEDIATE');preview=await vistaPreviaCotizacionCaptura(c,config,orderId,{portal:true});
 }finally{await c.query('ROLLBACK TO SAVEPOINT edit_portal_quote_preview');await c.query('RELEASE SAVEPOINT edit_portal_quote_preview');}
 const reference=secret(),snapshot=snapshotFinancieroCotizacion({...preview,mapping});
 await c.query(`INSERT INTO capture_edit_order_quote_previews(laboratory_id,reference_hash,purpose,order_id,source_order_revision,actor_id,context_id,session_hash,clinical_hash,financial_hash,financial_snapshot,operation_id,expires_at)
 VALUES($1,$2,'edicion_orden',$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,[config.labId,digest(reference),orderId,dto.revision,auth.user_id,body.context_id,auth.token_hash,hashCanonical(body),hashCanonical(snapshot),JSON.stringify(snapshot),key,auth.expires_at]);
 return {...clinicalReport,quote_reference:reference,quote:snapshot.quote};
}
export async function comprobarReferenciaEdicionPortalCaptura(c,config,{auth,orderId,contextId,reference,sourceRevision,body,mapping,built,quote}){
 await autorizarEdicionMonetariaPortal(c,config,auth,{orderId,contextId});
 if(typeof reference!=='string'||!reference)throw new ApiError(409,'COTIZACION_REQUERIDA');
 const old=(await c.query(`SELECT source_order_revision::text,clinical_hash,financial_hash,financial_snapshot FROM capture_edit_order_quote_previews
 WHERE laboratory_id=$1 AND reference_hash=$2 AND purpose='edicion_orden' AND order_id=$3 AND actor_id=$4 AND context_id=$5 AND session_hash=$6 AND expires_at>clock_timestamp()`,[config.labId,digest(reference),orderId,auth.user_id,contextId,auth.token_hash])).rows[0];
 if(!old)throw new ApiError(409,'COTIZACION_REQUERIDA','Vuelve a consultar la cotización de esta edición.');
 const current=snapshotFinancieroCotizacion({built,quote,mapping});
 if(old.source_order_revision!==String(sourceRevision)||old.clinical_hash!==hashCanonical(body)||old.financial_hash!==hashCanonical(current)){
  const error=new ApiError(409,'COTIZACION_CAMBIO','La cotización cambió. Revísala y vuelve a aceptarla.'),diff=diferenciasCotizacionVista(old.financial_snapshot,current);
  error.quote_changes={previous_total:diff.total_anterior,current_total:diff.total_actual,lines:diff.lineas.map(l=>({line_key:l.linea_id,previous_amount:l.anterior?.neto??null,current_amount:l.actual?.neto??null,previous_unit_price:l.anterior?.precio_unitario??null,current_unit_price:l.actual?.precio_unitario??null})),pending_count:current.quote.pendientes.length};throw error;
 }
 return current;
}
export async function registrarAceptacionEdicionPortalCaptura(c,config,{auth,key,orderId,contextId,reference,sourceRevision,body,mapping,quoteRevision}){
 await c.query(`INSERT INTO capture_edit_order_quote_acceptances(laboratory_id,order_id,quote_revision,reference_hash,source_order_revision,body_snapshot,mapping,actor_id,context_id,operation_id)
 VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,[config.labId,orderId,quoteRevision,digest(reference),sourceRevision,JSON.stringify(body),JSON.stringify(mapping),auth.user_id,contextId,key]);
}
