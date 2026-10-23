import {ApiError}from '../security.js';
import {cuerpoEditarBorradorCaptura}from './captura-ordenes-contrato.js';
import {editarOrdenCapturaNativa}from './captura-edicion-nativa.js';
import {cotizarEdicionLaboratorio,actualizarAceptacionEdicion}from './captura-edicion-adaptadores.js';
import {avisarCambioCaptura}from './captura-avisos-cambio.js';
export async function aplicarSolicitudCambioCaptura({client:c,config,auth,key,orderId,contextId,request,reason,expectedOrderRevision,inProduction,acceptanceCommitments=[]}){
 if(inProduction)throw new ApiError(409,'PRECIO_CONGELADO');
 if(!request.requested_changes)throw new ApiError(409,'CONFIGURACION_PENDIENTE','La solicitud necesita una propuesta clínica definida para aplicarse.');
 const source=(await c.query('SELECT o.customer_id,a.revision::text admin_revision FROM orders o JOIN order_admin a ON(a.laboratory_id,a.order_id)=(o.laboratory_id,o.id) WHERE o.laboratory_id=$1 AND o.id=$2',[config.labId,orderId])).rows[0];
 const body=cuerpoEditarBorradorCaptura.parse({...request.requested_changes,context_id:contextId,customer_id:source.customer_id,expected_revision:expectedOrderRevision,reason});
 await c.query('SELECT captura_autorizar_aplicacion_cambio($1,$2,$3,$4,$5,$6,$7)',[config.labId,auth.user_id,key,orderId,request.id,contextId,expectedOrderRevision]);
 const result=await editarOrdenCapturaNativa(c,config,{auth,key,orderId,body,expectedAdminRevision:source.admin_revision,acceptanceCommitments,cotizarEdicion:cotizarEdicionLaboratorio,actualizarAceptacion:actualizarAceptacionEdicion,avisarContraparte:avisarCambioCaptura});
 return {accepted_order_revision:result.revision,warnings:result.warnings,suggestions:result.suggestions};
}
