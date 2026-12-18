import {exigirEntradaCaptura} from './captura-entrada.js';
import {cotizarAutomaticaCaptura}from './captura-cotizacion-registro.js';
import {edicionSinCambios}from '../../../../shared/captura-edicion-sin-cambios.mjs';
import {resolverCompromisosEdicion}from '../../../../shared/captura-compromisos-identidad.mjs';
import {mismoInstanteRecepcion}from '../../../../shared/captura-instantes.mjs';
import {mismoContenidoCotizable} from '../../../../shared/captura-contenido-cotizable.mjs';
import {ApiError} from '../security.js';
import {TEXTO_ELEMENTOS_RECIBIDOS} from '../../../../shared/captura-textos-elementos.mjs';
import {requireAny,audit} from '../comun.js';
import {autorizarActorCaptura,customerContext} from '../customer-access.js';
import {leerOrdenCaptura,guardarOrdenCaptura,recepcionAjena} from './captura-ordenes.js';
import {exigirDatosBarraCaptura} from './captura-barras.js';
import {eventoOrden} from './ordenes.js';
import {avisarMaterialPorFaltarOrden} from './inventarios.js';
import {comprobarDuplicadosCaptura} from './captura-duplicados.js';
import {errorDientesFueraAlCambiarDenticion} from '../captura-errors.js';
import {dientesDenticion,fdiValido} from '../../../../shared/captura-odontograma.mjs';
import {canonical,elementosComparables} from '../../../../shared/captura-edicion-comparacion.mjs';
const fail=(code,status=409,message)=>{throw new ApiError(status,code,message);};
const historiaClinica=dto=>({
 header:{patient_reference:dto.header.patient_reference,requesting_dentist_id:dto.header.requesting_dentist_id,dentition:dto.header.dentition,received_at:dto.header.received_at,requested_due_date:dto.header.requested_due_date,requested_due_time:dto.header.requested_due_time,instructions:dto.header.instructions,entry_mode:dto.header.entry_mode??null},
 sent_items:dto.sent_items,tooth_states:dto.tooth_states,
 works:dto.works.map(w=>({work_id:w.work_id,work_revision:w.work_revision,description:w.description,quantity:w.quantity,instructions:w.instructions,requested_due_date:w.requested_due_date,requested_due_time:w.requested_due_time,lines:w.lines}))
});
// V-101 (CA-039): si la edición cambia la dentición y la solicitud aún trae dientes que la nueva no tiene, se rechaza con la
// lista antes de validar el odontograma (que diría V-100 diente por diente) y antes del disparador diferido de la base.
export function exigirDientesDentroAlCambiarDenticion(actual,body){
 const nueva=body.header?.dentition;if(!nueva||nueva===actual||!['adulta','infantil','mixta'].includes(nueva))return;
 const validos=new Set(dientesDenticion(nueva)),usados=[...(body.tooth_states??[]).map(s=>s.tooth),...(body.works??[]).flatMap(w=>(w.lines??[]).flatMap(l=>[...(l.teeth??[]).map(t=>t.tooth),...(l.connectors??[]).flatMap(k=>[k.tooth_a,k.tooth_b])]))];
 const fuera=usados.filter(n=>fdiValido(n)&&!validos.has(n));
 if(fuera.length)throw errorDientesFueraAlCambiarDenticion(nueva,fuera);
}
export async function autorizarEdicionNativa(c,config,auth,{orderId,contextId,body=null,lock=false}){
 const {context}=await customerContext(c,auth,contextId,{lock});
 if(!context.permissions.includes('orders.create'))fail('NO_AUTORIZADO',403);
 const dto=await leerOrdenCaptura(c,config,auth,orderId,contextId,{lock});
 const lab=context.kind==='lab_staff';if(lab)requireAny(auth,'ordenes.gestionar');
 // Decisión 36 (David, 2026-10-21): toda comprobación de permiso y autoridad va antes de cualquier 409 de estado (CA-012).
 const sent=(await c.query('SELECT o.submitted_at,ctx.kind FROM orders o LEFT JOIN order_contexts ctx ON(ctx.laboratory_id,ctx.id)=(o.laboratory_id,o.submitted_context_id) WHERE o.laboratory_id=$1 AND o.id=$2',[config.labId,orderId])).rows[0];
 if(sent?.submitted_at&&!lab&&!['independent_dentist','clinic_admin','clinic_staff','clinic_dentist'].includes(sent.kind))fail('NO_AUTORIZADO',403);
 if(body){
  if(dto.customer_id!==body.customer_id)fail('NO_AUTORIZADO',403);
  await autorizarActorCaptura(c,config,auth,{context_id:contextId,customer_id:body.customer_id,requesting_dentist_id:body.header.requesting_dentist_id},{lock});
  if(!lab&&!mismoInstanteRecepcion(body.header.received_at,dto.header.received_at))throw recepcionAjena(body,dto);
  if(!lab&&dto.header.received_at&&body.sent_items!==undefined&&canonical(elementosComparables(body.sent_items))!==canonical(elementosComparables(dto.sent_items)))fail('ELEMENTOS_RECIBIDOS',422,TEXTO_ELEMENTOS_RECIBIDOS);
  // Plan changes use the command-bound109 adapter within the same native transaction.
 }
 if(dto.cycle.cancelled_at||dto.cycle.delivered_at)fail('ORDEN_CERRADA');
 if(dto.cycle.approved_at&&!lab)fail('PEDIDO_ACEPTADO');
 if(!['en_revision','requiere_correccion','revisada_conforme'].includes(dto.cycle.review_status)||dto.cycle.cancelled_at||dto.cycle.delivered_at||dto.cycle.discarded_at)fail('TRANSICION_INVALIDA');
 if((await c.query('SELECT 1 FROM production_units WHERE laboratory_id=$1 AND order_id=$2 LIMIT 1',[config.labId,orderId])).rowCount)fail('PRECIO_CONGELADO');
 // Un borrador sin enviar no se edita por esta vía (estado, no autoridad): conserva su 403 tras los 409.
 if(!sent?.submitted_at||!lab&&!['independent_dentist','clinic_admin','clinic_staff','clinic_dentist'].includes(sent.kind))fail('NO_AUTORIZADO',403);
 return {dto,context,lab};
}
export async function editarOrdenCapturaNativa(c,config,{auth,key,orderId,body,expectedAdminRevision,reenviar=false,quoteReference=null,cotizarEdicion=null,actualizarAceptacion=null,avisarContraparte=null,acceptanceCommitments=[]}){
 const {dto,lab}=await autorizarEdicionNativa(c,config,auth,{orderId,contextId:body.context_id,body,lock:true});
 if(dto.admin_revision!==expectedAdminRevision||dto.revision!==body.expected_revision)fail('REVISION_CAMBIO');
 // R-123: la recepción ya registrada solo se corrige con el ajuste administrativo con motivo; editar el pedido no la cambia ni la borra.
 if(lab&&dto.header.received_at)body={...body,header:{...body.header,received_at:dto.header.received_at}};
 if(reenviar&&dto.cycle.review_status!=='requiere_correccion')fail('TRANSICION_INVALIDA');
 const requiresQuote=dto.header.requesting_dentist_id!==body.header.requesting_dentist_id||body.works.length!==dto.works.length||body.works.some(w=>{const old=dto.works.find(x=>x.work_id===w.work_id);return !old||!mismoContenidoCotizable(old,w);});
 const quoteNeeded=requiresQuote||reenviar&&dto.commercial_access&&!lab;
 if(dto.cycle.approved_at&&typeof actualizarAceptacion!=='function')fail('CONFIGURACION_PENDIENTE');
 if(quoteNeeded&&dto.commercial_access&&typeof cotizarEdicion!=='function')fail('COTIZACION_REQUERIDA');
 if(typeof avisarContraparte!=='function')fail('CONFIGURACION_PENDIENTE');
 exigirDientesDentroAlCambiarDenticion(dto.header.dentition,body);
 const result=await guardarOrdenCaptura(c,config,{auth,key,body,orderId,edicionEnviada:true});
 const currentDto=await leerOrdenCaptura(c,config,auth,orderId,body.context_id,{lock:true});
 if(edicionSinCambios(dto,currentDto,{body,reenviar}))throw new ApiError(422,'SIN_CAMBIOS','No hay cambios que guardar.');
 if(reenviar){exigirDatosBarraCaptura(currentDto);exigirEntradaCaptura(currentDto);}// BAR-11: reenviar tras la devolución vuelve a enviar.
 const rejection=await comprobarDuplicadosCaptura(c,config,auth,{orderId,contextId:body.context_id});
 if(rejection){const e=new ApiError(rejection.status,rejection.code,rejection.message);e.duplicate=rejection.details;e.duplicateRejection=rejection.rejection;throw e;}
 if(quoteNeeded&&dto.commercial_access){await cotizarEdicion(c,config,{auth,key,orderId,contextId:body.context_id,reference:quoteReference,sourceRevision:body.expected_revision,body,mapping:result.works});}
 else await cotizarAutomaticaCaptura(c,config,{orderId,auth,key,contextId:body.context_id});// R-115: quien no ve importes también deja la orden cotizada; sin cambio cotizable no escribe nada.
 if(dto.cycle.approved_at){let resolved;try{resolved=resolverCompromisosEdicion(acceptanceCommitments,result.works);}catch(e){if(e.message==='COMPROMISOS_INCOMPLETOS')throw new ApiError(409,'COMPROMISOS_INCOMPLETOS');throw e;}await actualizarAceptacion(c,config,{auth,key,orderId,dto,result,body,acceptanceCommitments:resolved});}
 if(reenviar)await c.query("UPDATE order_admin SET review_status='en_revision',revision=revision+1 WHERE laboratory_id=$1 AND order_id=$2",[config.labId,orderId]);
 if(!dto.cycle.approved_at)await avisarMaterialPorFaltarOrden(c,config,orderId);// S4: la edición sin aceptar cambia la receta que cuenta.
 const type=reenviar?'orden_corregida':'orden_editada';
 await c.query(`INSERT INTO capture_order_history_edits(laboratory_id,order_id,actor_id,operation_id,before_data,after_data)
  VALUES($1,$2,$3,$4,$5,$6)`,[config.labId,orderId,auth.user_id,key,historiaClinica(dto),historiaClinica(currentDto)]);
 await eventoOrden(c,config,{orderId,actor:auth.user_id,type,title:reenviar?'Pedido corregido y reenviado':'Orden editada',data:{reason:body.reason,previous_revision:dto.revision,revision:result.revision,operation_id:key}});
 await audit(c,config,{actor:auth.user_id,operation:key,module:'ordenes',entity:'orden',entityId:orderId,action:type,data:{reason:body.reason,previous_revision:dto.revision,revision:result.revision}});
 await avisarContraparte(c,config,{auth,key,orderId,side:lab?'laboratorio':'clinica',financial:Boolean(lab&&requiresQuote&&dto.commercial_access),type,reason:body.reason,previousRevision:dto.revision,revision:result.revision});
 const admin=(await c.query('SELECT revision::text,review_status FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',[config.labId,orderId])).rows[0];
 return {...result,admin_revision:admin.revision,review_status:admin.review_status};
}
