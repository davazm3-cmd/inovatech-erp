import {reconciliarRetiroCongelado}from './captura-retiro-congelado.js';
import {guardarCotizacionEdicionPortalCaptura,guardarCotizacionCaptura}from './captura-cotizacion-registro.js';
import {actualizarAceptacionCaptura}from './captura-aceptacion-actualizacion.js';
export async function cotizarEdicionLaboratorio(c,config,args){
 const ctx=(await c.query('SELECT kind FROM order_contexts WHERE laboratory_id=$1 AND id=$2 AND user_id=$3 AND active',[config.labId,args.contextId,args.auth.user_id])).rows[0];
 if(ctx?.kind!=='lab_staff')return guardarCotizacionEdicionPortalCaptura(c,config,args);
 const admin=(await c.query('SELECT revision::text FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',[config.labId,args.orderId])).rows[0];
 return guardarCotizacionCaptura(c,config,{auth:args.auth,key:args.key,orderId:args.orderId,contextId:args.contextId,expectedRevision:admin.revision,reason:args.body.reason});
}
export async function actualizarAceptacionEdicion(c,config,args){
 const q=(await c.query('SELECT current_quote_revision::text FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',[config.labId,args.orderId])).rows[0];
 return actualizarAceptacionCaptura(c,config,{auth:args.auth,key:args.key,orderId:args.orderId,contextId:args.body.context_id,reason:args.body.reason,quoteRevision:q.current_quote_revision,commitments:args.acceptanceCommitments??[]});
}
export async function reconciliarVigenciaAceptada(c,config,args){
 if(args.frozen)return reconciliarRetiroCongelado(c,config,args);
 const contextId=args.body.context_id;
 await cotizarEdicionLaboratorio(c,config,{...args,contextId});
 return actualizarAceptacionEdicion(c,config,{...args,acceptanceCommitments:args.body.acceptance_commitments??[]});
}
