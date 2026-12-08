import {ApiError} from '../security.js';
import {labScope} from '../comun.js';
import {autorizarActorCaptura} from '../customer-access.js';
import {guardarOrdenCaptura} from './captura-ordenes.js';
import {vistaPreviaCotizacionCaptura} from './captura-cotizacion-registro.js';
import {toCents,fmtCents,centsDeCargos} from './captura-dinero-centavos.js';
const LAB=['lab_staff','lab_admin','technician'];
const tieneEconomiaLaboratorio=auth=>Boolean(labScope(auth,'ordenes.economia')||labScope(auth,'finanzas.leer'));
// David, 2026-12-07: «desde que se crea la orden aparezca el monto de cada rubro». Autoridad del laboratorio con acceso económico,
// comprobada aquí en el servidor; nunca se confía en lo que el navegador diga de sus permisos.
export async function autoridadMontosLaboratorio(c,config,auth,body,{lock=false}={}){
 if(!tieneEconomiaLaboratorio(auth))throw new ApiError(403,'NO_AUTORIZADO');
 const resolved=await autorizarActorCaptura(c,config,auth,{context_id:body.context_id,customer_id:body.customer_id,requesting_dentist_id:body.header.requesting_dentist_id},{lock});
 if(!LAB.includes(resolved.context.kind))throw new ApiError(403,'NO_AUTORIZADO');
 return resolved;
}
// Forma que ve la pantalla: nombres, cantidad e importe por línea y subtotal por trabajo. Nada se calcula en el navegador.
export function montosDeCotizacion({quote,built}){
 // El cargo manual no es de ningún renglón: importe y subtotal de cada trabajo lo excluyen y `cargos` lo presenta aparte; el total sí lo incluye.
 const sin=(valor,cargos)=>valor==null?null:fmtCents(toCents(valor)-cargos);
 return {total:quote.total,estado:quote.estado,pendientes:(quote.pendientes??[]).filter(p=>p.codigo==='PRECIOS_PENDIENTES').length,
  trabajos:quote.trabajos.map(w=>({subtotal:sin(w.subtotal,w.lineas.reduce((t,l)=>t+centsDeCargos(l.ajustes_aplicados),0n)),lineas:w.lineas.map(l=>({
   nombre:built.metadata.get(l.id)?.display_name??null,clave_precio:l.clave_precio,cantidad:l.cantidad,
   precio_unitario:l.precio_unitario,importe:sin(l.neto,centsDeCargos(l.ajustes_aplicados)),estado:l.estado}))})),
  cargos:(built.cargos??[]).map(g=>({entry_id:g.entry_id,amount:g.amount,reason:g.reason}))};
}
// Pedido sin guardar: se guarda el borrador dentro de un SAVEPOINT, se cotiza y se deshace todo. No deja ninguna fila.
export async function previsualizarMontosNuevoPedido(c,config,{auth,key,body}){
 await autoridadMontosLaboratorio(c,config,auth,body,{lock:true});
 if(body.works.some(w=>w.work_id||(w.cancelled_proofs??[]).length))throw new ApiError(400,'DATOS_INVALIDOS');
 let vista,clinicalReport={};
 await c.query('SAVEPOINT montos_previos');
 try{
  const draft=await guardarOrdenCaptura(c,config,{auth,key,body});clinicalReport={warnings:draft.warnings,suggestions:draft.suggestions};
  await c.query('SET CONSTRAINTS capture_tooth_state_valid,capture_line_valid,capture_line_tooth_valid,capture_connector_valid,capture_geometry_line,capture_geometry_tooth,capture_geometry_connector,capture_mouth_header,capture_mouth_state,check_capture_cycle_order,check_capture_cycle_admin,capture_sent_item_required,capture_clinical_message_bound,capture_clinical_reason_bound IMMEDIATE');
  vista=await vistaPreviaCotizacionCaptura(c,config,draft.order_id,{portal:false});
 }finally{
  await c.query('ROLLBACK TO SAVEPOINT montos_previos');await c.query('RELEASE SAVEPOINT montos_previos');
  // Lo deshecho no debe anunciarse después del COMMIT (versiones de tablero/lectura que se darían por persistidas): se descartan los
  // avisos de confirmación y se ejecutan los de reversión, igual que cuando un comando revierte su savepoint de negocio.
  const t=(c.cliente??c).transaccion;if(t){t.alConfirmar.length=0;for(const f of t.alRevertir.splice(0))try{f();}catch{/* un aviso nunca afecta a la respuesta */}}
 }
 return {...clinicalReport,montos:montosDeCotizacion(vista)};
}
