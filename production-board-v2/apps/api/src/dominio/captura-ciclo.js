import {exigirEntradaAlEnviarCaptura,grabarEntradaAlEnviarCaptura} from './captura-entrada.js';
import {cotizarAutomaticaCaptura}from './captura-cotizacion-registro.js';
import {registrarRecepcionDigital,registrarRecepcionLaboratorio} from './captura-recepcion-digital.js';
import {randomUUID} from 'node:crypto';
import {ApiError} from '../security.js';
import {fechaLargaCaptura} from '../../../../shared/captura-formato.mjs';
import {customerContext,autorizarActorCaptura} from '../customer-access.js';
import {requireAny,labToday,currentSettings} from '../comun.js';
import {eventoOrden} from './ordenes.js';
import {avisarMaterialPorFaltarOrden} from './inventarios.js';
import {confirmarArchivosCaptura} from './captura-archivos-confirmacion.js';
const ACCIONES=new Set(['publicar','enviar','descartar','restaurar']);
const accionesHistoria={publicar:'publicacion',enviar:'envio',descartar:'descarte',restaurar:'restauracion'};
export const ERRORES_CICLO_CAPTURA={capture_folio_configuration:[409,'CONFIGURACION_PENDIENTE','Falta configurar el folio del laboratorio.'],capture_state_command:[403,'NO_AUTORIZADO','La operación no corresponde a esta intención.']};
// V-311 · 409 TRANSICION_INVALIDA. [C] clínica, [L] laboratorio.
export const textoPresupuestoVencido=({side,folio,fecha})=>side==='laboratorio'?`El presupuesto ${folio} venció el ${fechaLargaCaptura(fecha)}: ya no se convierte.`:`Este presupuesto venció el ${fechaLargaCaptura(fecha)}. Pide al laboratorio uno nuevo.`;
// Decisión 36 (David, 2026-10-21): la autoridad sobre la orden se comprueba antes que cualquier 409 de estado (CA-012).
export function validarAutoridadCiclo(item,action,{userId,side}){
 if(['descartar','restaurar'].includes(action)&&item.captured_by!==userId)throw new ApiError(403,'NO_AUTORIZADO','Solo el autor administra su papelera.');
 if(action==='publicar'&&(side!=='laboratorio'||item.captured_by!==userId))throw new ApiError(403,'NO_AUTORIZADO','Solo el autor del laboratorio publica su borrador.');
 if(action==='enviar'&&!item.published_at&&item.captured_by!==userId)throw new ApiError(403,'NO_AUTORIZADO','El borrador es privado de su autor.');
}
export function validarAccionCiclo(item,action,{userId,side,today}){
 if(!ACCIONES.has(action))throw new ApiError(400,'DATOS_INVALIDOS','Acción de captura desconocida.');
 validarAutoridadCiclo(item,action,{userId,side});
 if(item.capture_schema!=='captura-v1')throw new ApiError(409,'ORDEN_NO_COMPATIBLE','Esta acción corresponde a la captura nueva.');
 if(item.cancelled_at||item.delivered_at)throw new ApiError(409,'ORDEN_CERRADA');
 if(item.review_status!=='borrador')throw new ApiError(409,'ESTADO_NO_PERMITE','La orden ya no está en borrador.');
 if(action==='restaurar'&&!item.discarded_at)throw new ApiError(409,'ESTADO_NO_PERMITE','El borrador no está descartado.');
 if(action!=='restaurar'&&item.discarded_at)throw new ApiError(409,'BORRADOR_DESCARTADO','Restaura primero el borrador.');
 if(action==='publicar'&&item.published_at)throw new ApiError(409,'ESTADO_NO_PERMITE','El presupuesto ya está publicado.');
 if(action==='enviar'&&item.published_at&&item.quote_valid_until<today)throw new ApiError(409,'TRANSICION_INVALIDA',textoPresupuestoVencido({side,folio:item.folio,fecha:item.quote_valid_until}));
}
export function validarVisibilidadPresupuesto(context,item,policy){
 if(!item.published_at||context.kind==='lab_staff'||context.kind==='independent_dentist'||context.kind==='clinic_admin')return;
 if(!policy?.capture_confirmed_at||context.prices_visible!==true)
  throw new ApiError(403,'NO_AUTORIZADO','Este contexto no puede convertir el presupuesto.');
}
export async function leerCicloCaptura(c,config,orderId,{lock=false}={}){
 return (await c.query(`SELECT o.*,a.review_status,a.published_at,a.published_by,a.quote_valid_until::text AS quote_valid_until,
  a.folio,a.discarded_at,a.discarded_by,a.cancelled_at,a.delivered_at,a.revision::text AS admin_revision,h.requesting_dentist_id
  FROM orders o JOIN order_admin a ON(a.laboratory_id,a.order_id)=(o.laboratory_id,o.id)
  JOIN order_header_versions h ON(h.laboratory_id,h.order_id,h.header_revision)=(o.laboratory_id,o.id,o.header_revision)
  WHERE o.laboratory_id=$1 AND o.id=$2 ${lock?'FOR UPDATE OF o,a':''}`,[config.labId,orderId])).rows[0];
}
export async function registrarHistoriaCiclo(c,config,{auth,key,item,context,kind,from,to}){
 await c.query(`INSERT INTO order_state_changes(laboratory_id,id,order_id,order_revision,kind,from_state,to_state,side,actor_id,context_id,operation_id)
  VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,[config.labId,randomUUID(),item.id,String(item.revision),kind,from,to,['lab_staff','lab_admin','technician'].includes(context.kind)?'laboratorio':'clinica',auth.user_id,context.id,key]);
}
// Se ejecuta dentro de commandRoute, con operación reservada, CSRF e idempotencia.
// No cotiza, no emite demanda, no crea cargo, ni escribe producción/inventario.
export async function aplicarAccionCiclo(c,config,{auth,key,orderId,expected_revision,action,context_id,validarCotizacion,attachment_ids=[],scan_link_ids=[]}){
 const resolved=await customerContext(c,auth,context_id,{lock:true});const context=resolved.context;
 if(!context?.permissions.includes('orders.create'))throw new ApiError(403,'NO_AUTORIZADO');
 if(action==='publicar')requireAny(auth,'ordenes.economia','finanzas.leer');
 const item=await leerCicloCaptura(c,config,orderId,{lock:true});
 if(!item||context.customer_id&&context.customer_id!==item.customer_id||!context.customer_id&&!(context.kind==='lab_staff'&&context.capture_all_customers))throw new ApiError(404,'NO_ENCONTRADO','Orden no encontrada.');
 // Decisión 36 (David, 2026-10-21): permiso y autoridad antes de cualquier 409 de estado; sin permiso solo 403.
 validarAutoridadCiclo(item,action,{userId:auth.user_id,side:['lab_staff','lab_admin','technician'].includes(context.kind)?'laboratorio':'clinica'});
 let authority=null;
 if(['publicar','enviar'].includes(action))authority=await autorizarActorCaptura(c,config,auth,{context_id,customer_id:item.customer_id,requesting_dentist_id:item.requesting_dentist_id},{lock:true});
 if(action==='enviar')validarVisibilidadPresupuesto(context,item,authority.policy);
 if(item.cancelled_at||item.delivered_at)throw new ApiError(409,'ORDEN_CERRADA');
 if(String(item.revision)!==String(expected_revision))throw new ApiError(409,'REVISION_CAMBIO','La orden cambió; vuelve a consultarla.');
 const today=await labToday(c,config),side=['lab_staff','lab_admin','technician'].includes(context.kind)?'laboratorio':'clinica';
 validarAccionCiclo(item,action,{userId:auth.user_id,side,today});
 if(['publicar','enviar'].includes(action))await confirmarArchivosCaptura(c,config,{orderId,auth,context,attachment_ids,scan_link_ids});
 if(action==='enviar')await exigirEntradaAlEnviarCaptura(c,config,orderId);// PRO-19 c: con los archivos del envío ya confirmados.
 if(action==='publicar'){
  // Adaptador105 verifica la cotización guardada y vigente sin volver a calcularla.
  // Es dependencia del servidor, nunca un dato del cuerpo HTTP.
  if(typeof validarCotizacion!=='function')throw new ApiError(409,'CONFIGURACION_PENDIENTE','La publicación necesita el verificador de cotización.');
  const quote=await validarCotizacion(c,config,{orderId,item,auth,context});
  if(!quote?.quote_revision)throw new ApiError(409,'COTIZACION_PENDIENTE','Guarda primero la cotización del presupuesto.');
  // V-312 · publicar es del laboratorio: texto [L] literal de la SPEC, sin valor de fábrica.
  const days=(await currentSettings(c,config,'ordenes.presupuestos'))?.payload.vigencia_dias;
  if(!Number.isSafeInteger(days)||days<=0)throw new ApiError(409,'CONFIGURACION_PENDIENTE','Falta configurar la vigencia de los presupuestos.');
  await c.query(`UPDATE order_admin SET published_at=clock_timestamp(),published_by=$3,quote_valid_until=$4::date+$5::integer,revision=revision+1 WHERE laboratory_id=$1 AND order_id=$2`,[config.labId,orderId,auth.user_id,today,days]);
 }else if(action==='enviar'){
  // R-113: la orden llega ya cotizada, aunque quien la envía no vea importes; se guarda antes del envío para ser la cotización inicial.
  await cotizarAutomaticaCaptura(c,config,{orderId,auth,key,contextId:context_id});
  await c.query("UPDATE order_admin SET review_status='en_revision',revision=revision+1 WHERE laboratory_id=$1 AND order_id=$2",[config.labId,orderId]);
  await avisarMaterialPorFaltarOrden(c,config,orderId);// S4: la receta del pedido en revisión ya cuenta en la necesidad.
 }else{
  await c.query(`UPDATE order_admin SET discarded_at=${action==='descartar'?'clock_timestamp()':'NULL'},discarded_by=$3,revision=revision+1 WHERE laboratory_id=$1 AND order_id=$2`,[config.labId,orderId,action==='descartar'?auth.user_id:null]);
 }
 const updated=(await c.query(`UPDATE orders SET revision=revision+1${action==='enviar'?',submitted_by=$3,submitted_at=clock_timestamp(),submitted_context_id=$4':''} WHERE laboratory_id=$1 AND id=$2 RETURNING *`,action==='enviar'?[config.labId,orderId,auth.user_id,context_id]:[config.labId,orderId])).rows[0];
 await registrarHistoriaCiclo(c,config,{auth,key,item:updated,context,kind:accionesHistoria[action],from:item.published_at?'presupuesto':'borrador',to:action==='enviar'?'en_revision':action==='publicar'?'presupuesto':action==='descartar'?'borrador_descartado':item.published_at?'presupuesto':'borrador'});
 if(action==='enviar'){const digital=await (side==='laboratorio'?registrarRecepcionLaboratorio:registrarRecepcionDigital)(c,config,{orderId,actor:auth.user_id});if(digital){if(digital.revision)updated.revision=digital.revision;updated.header_revision=digital.header_revision;}await grabarEntradaAlEnviarCaptura(c,config,orderId);}
 const event=action==='enviar'?side==='laboratorio'?['orden_registrada','Orden registrada']:['pedido_enviado','Pedido enviado']:
  action==='publicar'?['presupuesto_publicado','Presupuesto publicado']:
  action==='descartar'?['borrador_descartado','Borrador descartado']:['borrador_restaurado','Borrador restaurado'];
 await eventoOrden(c,config,{orderId,actor:auth.user_id,type:event[0],title:event[1],data:{operation_id:key,revision:String(updated.revision)}});
 const current=(await c.query('SELECT folio,review_status,published_at,quote_valid_until::text AS quote_valid_until,discarded_at FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',[config.labId,orderId])).rows[0];
 return {operation_id:key,order_id:orderId,revision:String(updated.revision),...current};
}
