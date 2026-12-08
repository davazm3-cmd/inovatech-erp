import {secret,digest,ApiError} from '../security.js';
import {sanearCotizacionParaPortal} from './captura-cotizacion-registro.js';
import {hashCanonical,snapshotFinancieroCotizacion,diferenciasCotizacionVista} from '../../../../shared/captura-cotizacion-referencia-codec.mjs';
export async function registrarReferenciaCotizacionCaptura(c,config,{auth,key,orderId,contextId,sourceRevision,body,mapping,built,quote}){
 const reference=secret(),snapshot=snapshotFinancieroCotizacion({built,quote,mapping});
 await c.query(`INSERT INTO capture_quote_previews(laboratory_id,reference_hash,order_id,source_order_revision,actor_id,context_id,session_hash,
  clinical_hash,financial_hash,financial_snapshot,operation_id,expires_at)
 VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,[config.labId,digest(reference),orderId,sourceRevision,auth.user_id,contextId,auth.token_hash,
  hashCanonical(body),hashCanonical(snapshot),JSON.stringify(snapshot),key,auth.expires_at]);
 return{quote_reference:reference,quote:sanearCotizacionParaPortal(snapshot.quote)};
}
export async function comprobarReferenciaCotizacionCaptura(c,config,{auth,orderId,contextId,reference,sourceRevision,body,mapping,built,quote}){
 if(typeof reference!=='string'||!reference)throw new ApiError(409,'COTIZACION_REQUERIDA');
 const preview=(await c.query(`SELECT source_order_revision::text,clinical_hash,financial_hash,financial_snapshot FROM capture_quote_previews
 WHERE laboratory_id=$1 AND reference_hash=$2 AND order_id=$3 AND actor_id=$4 AND context_id=$5 AND session_hash=$6 AND expires_at>clock_timestamp()`,
 [config.labId,digest(reference),orderId,auth.user_id,contextId,auth.token_hash])).rows[0];
 if(!preview)throw new ApiError(409,'COTIZACION_REQUERIDA','Vuelve a consultar la cotización.');
 const current=snapshotFinancieroCotizacion({built,quote,mapping});
 if(preview.source_order_revision!==String(sourceRevision)||preview.clinical_hash!==hashCanonical(body)||preview.financial_hash!==hashCanonical(current)){
  const error=new ApiError(409,'COTIZACION_CAMBIO','La cotización cambió. Revísala y vuelve a aceptarla.');
  const diff=diferenciasCotizacionVista(preview.financial_snapshot,current);
  error.quote_changes={previous_total:diff.total_anterior,current_total:diff.total_actual,
   lines:diff.lineas.map(l=>({line_key:l.linea_id,previous_amount:l.anterior?.neto??null,current_amount:l.actual?.neto??null,
    previous_unit_price:l.anterior?.precio_unitario??null,current_unit_price:l.actual?.precio_unitario??null})),pending_count:current.quote.pendientes.length};throw error;
 }
 return current;
}
