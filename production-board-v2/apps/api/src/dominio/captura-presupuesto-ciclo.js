import {ApiError} from '../security.js';
import {customerContext,autorizarActorCaptura} from '../customer-access.js';
import {requireAny,labScope,labToday,audit} from '../comun.js';
import {leerCicloCaptura,aplicarAccionCiclo,textoPresupuestoVencido} from './captura-ciclo.js';
import {autorizarArchivosCaptura} from './captura-archivos.js';
import {leerAutoridadPresupuestoCaptura} from './captura-presupuesto-policy.js';
import {comprobarVigenciaCotizacionCaptura} from './captura-cotizacion-registro.js';
import {exigirElementoCaptura} from './captura-elementos.js';
import {comprobarDuplicadosCaptura} from './captura-duplicados.js';
import {eventoOrden} from './ordenes.js';
import {confirmarArchivosCaptura} from './captura-archivos-confirmacion.js';
import {longitudTexto} from '../../../../shared/captura-textos.mjs';
const lab=ctx=>['lab_staff','lab_admin','technician'].includes(ctx.kind);
const fail=(code,status=409,message=code)=>{throw new ApiError(status,code,message);};
export async function leerAccionesPresupuestoCaptura(c,config,auth,{orderId,contextId}){
 const access=await autorizarArchivosCaptura(c,config,auth,{orderId,contextId}),context=access.resolved.context;
 const item=await leerCicloCaptura(c,config,orderId),today=await labToday(c,config);
 const editable=item.review_status==='borrador'&&!item.discarded_at&&!item.cancelled_at&&!item.delivered_at;
 const create=context.permissions.includes('orders.create')&&(lab(context)?Boolean(labScope(auth,'ordenes.crear')):true);
 const economy=Boolean(labScope(auth,'ordenes.economia')||labScope(auth,'finanzas.leer'));
 const budget=await leerAutoridadPresupuestoCaptura(c,config,{order:access.order,context,userId:auth.user_id,orderReadAllowed:true});
 const state=(await c.query('SELECT current_quote_revision::text,folio FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',[config.labId,orderId])).rows[0];
 const canConvert=editable&&Boolean(item.published_at)&&create&&(lab(context)||budget.canViewBudget);
 return {order:{context_id:context.id,revision:String(item.revision),folio:state.folio,published_at:item.published_at,quote_valid_until:item.quote_valid_until,quote_revision:state.current_quote_revision},
  capabilities:{canPublish:editable&&!item.published_at&&item.captured_by===auth.user_id&&lab(context)&&create&&economy,
   canConvert,canEditOnConversion:canConvert&&!lab(context),
   requiresExternalConfirmation:lab(context),expired:Boolean(item.published_at&&item.quote_valid_until<today)}};
}
export function validarConversionPresupuesto(item,{expectedRevision,today,confirmed,side,channel,confirmedBy}){
 if(String(item.revision)!==String(expectedRevision))fail('REVISION_CAMBIO');
 if(item.capture_schema!=='captura-v1'||item.review_status!=='borrador'||!item.published_at||item.discarded_at||item.cancelled_at||item.delivered_at)
  fail('TRANSICION_INVALIDA',409,'Este presupuesto ya no se puede convertir en pedido.');
 if(!item.quote_valid_until||item.quote_valid_until<today)fail('TRANSICION_INVALIDA',409,textoPresupuestoVencido({side,folio:item.folio,fecha:item.quote_valid_until}));
 if(confirmed!==true)fail('CONFIRMACION_REQUERIDA',422);
 if(side==='laboratorio'){
  if(!['telefono','presencial'].includes(channel)||typeof confirmedBy!=='string'||!confirmedBy.trim())
   fail('CONFIRMACION_REQUERIDA',422,'Registre el canal y quién confirmó el pedido.');
  const actual=longitudTexto(confirmedBy);
  if(actual>500)fail('TEXTO_DEMASIADO_LARGO',400,`Quién confirmó admite hasta 500 caracteres; lleva ${actual}.`);
 }
 if(side==='clinica'&&(channel!==null||confirmedBy!==null))fail('DATOS_INVALIDOS',400,'El portal no registra una confirmación externa.');
}
export async function autorizarPresupuestoCaptura(c,config,auth,{orderId,contextId,publication=false,lock=false}){
 const access=await autorizarArchivosCaptura(c,config,auth,{orderId,contextId,lock,laboratoryPermissions:['ordenes.crear']});
 const context=access.resolved?.context??(await customerContext(c,auth,contextId,{lock})).context;
 if(!context?.permissions.includes('orders.create'))fail('NO_AUTORIZADO',403);
 const authority=await autorizarActorCaptura(c,config,auth,{context_id:contextId,customer_id:access.order.customer_id,requesting_dentist_id:access.order.requesting_dentist_id},{lock});
 if(publication){if(!lab(context))fail('NO_AUTORIZADO',403);requireAny(auth,'ordenes.economia','finanzas.leer');}
 else if(!lab(context)){
  const budget=await leerAutoridadPresupuestoCaptura(c,config,{order:access.order,context,userId:auth.user_id,orderReadAllowed:true,lock});
  if(!budget.canViewBudget)fail('NO_AUTORIZADO',403);
 }
 return {context,authority};
}
export async function publicarPresupuestoCaptura(c,config,{auth,key,orderId,body}){
 await autorizarPresupuestoCaptura(c,config,auth,{orderId,contextId:body.context_id,publication:true,lock:true});
 const admin=(await c.query('SELECT current_quote_revision FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',[config.labId,orderId])).rows[0];
 if(!admin.current_quote_revision)fail('COTIZACION_REQUERIDA');
 if(String(admin.current_quote_revision)!==body.quote_revision)fail('REVISION_CAMBIO');
 const duplicate=await comprobarDuplicadosCaptura(c,config,auth,{orderId,contextId:body.context_id});
 if(duplicate){const error=new ApiError(duplicate.status,duplicate.code);error.duplicate=duplicate.details;error.duplicateRejection=duplicate.rejection;throw error;}
 const result=await aplicarAccionCiclo(c,config,{auth,key,orderId,action:'publicar',context_id:body.context_id,expected_revision:body.expected_revision,
  attachment_ids:body.attachment_ids,scan_link_ids:body.scan_link_ids,
  validarCotizacion:async()=>comprobarVigenciaCotizacionCaptura(c,config,{orderId,quoteRevision:body.quote_revision,complete:false})});
 await audit(c,config,{actor:auth.user_id,operation:key,module:'ordenes',entity:'orden',entityId:orderId,action:'presupuesto_publicado',data:{quote_revision:body.quote_revision,quote_valid_until:result.quote_valid_until}});
 return result;
}
// Optional edit/portal-accept dependencies are injected by the server, never by HTTP.
// They must reuse the native editor and R233 reference validator; no parallel clinical persistence.
export async function convertirPresupuestoCaptura(c,config,{auth,key,orderId,body,editarPresupuesto,aceptarCotizacionPortal,registrarPendienteAprobacion}){
 const {context,authority}=await autorizarPresupuestoCaptura(c,config,auth,{orderId,contextId:body.context_id,lock:true});
 const item=await leerCicloCaptura(c,config,orderId,{lock:true}),side=lab(context)?'laboratorio':'clinica';
 validarConversionPresupuesto(item,{expectedRevision:body.expected_revision,today:await labToday(c,config),confirmed:body.confirmed,side,channel:body.confirmation_channel,confirmedBy:body.confirmed_by});
 await confirmarArchivosCaptura(c,config,{orderId,auth,context,attachment_ids:body.attachment_ids,scan_link_ids:body.scan_link_ids});
 let revision=body.expected_revision,clinicalReport={};
 const admin=(await c.query('SELECT current_quote_revision FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',[config.labId,orderId])).rows[0];
 let quoteRevision=admin.current_quote_revision==null?null:String(admin.current_quote_revision);
 if(body.edit!==null){
  if(typeof editarPresupuesto!=='function')fail('CONFIGURACION_PENDIENTE',409,'La conversión con cambios requiere el editor nativo de presupuestos.');
  if(body.edit.context_id!==body.context_id||body.edit.customer_id!==item.customer_id)fail('NO_AUTORIZADO',403);
  const result=await editarPresupuesto(c,config,{auth,key,orderId,body:body.edit,expectedRevision:revision});revision=result.revision;clinicalReport={warnings:result.warnings,suggestions:result.suggestions};
  if(side==='clinica'&&['independent_dentist','clinic_admin'].includes(context.kind)){
   if(typeof aceptarCotizacionPortal!=='function'||body.quote_reference===null)fail('COTIZACION_REQUERIDA');
   const accepted=await aceptarCotizacionPortal(c,config,{auth,key,orderId,contextId:body.context_id,reference:body.quote_reference,conversion:{sourceRevision:body.expected_revision,body:body.edit,mapping:result.works}});quoteRevision=accepted.quote_revision;
  }else if(side==='laboratorio'){
   fail('COTIZACION_REQUERIDA',409,'Guarde la cotización de los cambios antes de convertir el presupuesto.');
  }else{
   quoteRevision=null; // R167: retain historical quotes, never present an invalid prior total as current.
   await c.query('UPDATE order_admin SET current_quote_revision=NULL,amount=NULL,amount_source=NULL,revision=revision+1 WHERE laboratory_id=$1 AND order_id=$2',[config.labId,orderId]);
  }
 }else{
  if(!quoteRevision||quoteRevision!==body.quote_revision)fail('REVISION_CAMBIO');
  await comprobarVigenciaCotizacionCaptura(c,config,{orderId,quoteRevision,complete:false});
 }
 // (decisión de David, 2026-10-21) V-292: sin elementos, 422 DATOS_INVALIDOS con subcódigo ELEMENTO_REQUERIDO en el campo.
 try{await exigirElementoCaptura(c,config,{orderId,auth,contextId:body.context_id});}catch(e){
  if(e instanceof ApiError&&e.code==='ELEMENTO_REQUERIDO'){const error=new ApiError(422,'DATOS_INVALIDOS',e.message);Object.assign(error,{subcode:'ELEMENTO_REQUERIDO',field_errors:[{campo:'sent_items',codigo:'ELEMENTO_REQUERIDO',mensaje:e.message}],work_errors:[]});throw error;}
  throw e;
 }
 const duplicate=await comprobarDuplicadosCaptura(c,config,auth,{orderId,contextId:body.context_id});
 if(duplicate){const error=new ApiError(duplicate.status,duplicate.code);error.duplicate=duplicate.details;error.duplicateRejection=duplicate.rejection;throw error;}
 const awaitingClinic=authority.policy?.clinic_approves_orders===true&&['clinic_staff','clinic_dentist'].includes(context.kind);
 if(awaitingClinic&&typeof registrarPendienteAprobacion!=='function')fail('CONFIGURACION_PENDIENTE',409,'El pedido requiere el circuito de aprobación de la clínica.');
 const result=awaitingClinic?await registrarPendienteAprobacion(c,config,{auth,key,orderId,contextId:body.context_id,expectedRevision:revision,quoteRevision}):
  await aplicarAccionCiclo(c,config,{auth,key,orderId,expected_revision:revision,action:'enviar',context_id:body.context_id,attachment_ids:body.attachment_ids,scan_link_ids:body.scan_link_ids});
 const data={source_order_revision:body.expected_revision,initial_quote_revision:quoteRevision,confirmation_channel:side==='laboratorio'?body.confirmation_channel:'portal',confirmed_by:side==='laboratorio'?body.confirmed_by:null,edited:body.edit!==null};
 await audit(c,config,{actor:auth.user_id,operation:key,module:'ordenes',entity:'orden',entityId:orderId,action:'presupuesto_convertido',data});
 await eventoOrden(c,config,{orderId,actor:auth.user_id,type:'presupuesto_convertido',title:'Presupuesto convertido en pedido',data});
 return {...result,...clinicalReport,initial_quote_revision:quoteRevision};
}
