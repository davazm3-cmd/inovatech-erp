export const ESTADOS_PRUEBA_OPERATIVA={creada:'Creada',enviada:'Enviada al dentista',de_regreso:'De regreso en el laboratorio',aprobada:'Aprobada',requiere_ajuste:'Requiere ajuste',cancelada:'Cancelada',cerrada_por_cancelacion:'Cerrada por cancelación'};
export const ACCIONES_PRUEBA={enviada:'Enviar al dentista',de_regreso:'Registrar regreso al laboratorio',aprobada:'Aprobar prueba',requiere_ajuste:'Pedir ajuste',cancelada:'Cancelar prueba'};
export function accionesPruebaCaptura(proof,{actor,accepted=false,closed=false}={}){
 if(closed||!actor||['aprobada','cancelada','cerrada_por_cancelacion'].includes(proof.state))return [];
 const lab=actor.side==='laboratorio'&&actor.canManageOrders===true;
 const dentist=actor.side==='clinica'&&['independent_dentist','clinic_dentist'].includes(actor.contextKind)&&actor.dentistId===actor.requestingDentistId&&Boolean(actor.dentistId);
 const reply=proof.state==='enviada'&&accepted&&(dentist||lab&&actor.requestingDentistHasActivePortal===false);
 const actions=[];
 if(accepted&&lab&&['creada','requiere_ajuste'].includes(proof.state))actions.push('enviada');
 if(accepted&&lab&&proof.state==='enviada')actions.push('de_regreso');
 if(reply){if(lab||actor.canApproveProof===true)actions.push('aprobada');if(lab||actor.canRequestAdjustments===true)actions.push('requiere_ajuste');}
 if(lab||!accepted&&actor.side==='clinica'&&actor.canCreateOrders===true)actions.push('cancelada');
 return actions;
}
import {longitudTexto} from '../../../../../shared/captura-textos.mjs';
export function cuerpoEventoPrueba(proof,{action,contextId=null,note='',channelCode='',actor}){
 const body={context_id:contextId,expected_revision:String(proof.revision),kind:action};const text=note.trim();
 if(['requiere_ajuste','cancelada'].includes(action)&&!text)return {error:'Escriba el motivo (1 a 500 caracteres).'};
 if(longitudTexto(text)>500)return {error:`La nota admite hasta 500 caracteres; lleva ${longitudTexto(text)}. Acórtela para continuar.`};
 if(text)body.note=text;
 if(actor.side==='laboratorio'){
  if(!channelCode)return {error:'Seleccione el canal por el que se registra esta acción.'};body.channel_code=channelCode;
  if(['aprobada','requiere_ajuste'].includes(action)){
   if(actor.requestingDentistHasActivePortal!==false)return {error:'Solo el dentista con usuario activo en el portal puede responder su prueba.'};
   if(!actor.requestingDentistId)return {error:'Falta identificar al dentista solicitante.'};body.on_behalf_dentist_id=actor.requestingDentistId;
  }
 }
 return {body};
}
export function mensajeErrorEventoPrueba(error){if(error?.code==='REVISION_CAMBIO'||error?.body?.code==='REVISION_CAMBIO')return 'La prueba cambió en otra sesión. Vuelva a cargarla antes de registrar otra acción.';if(error?.incierto)return 'Aún no se conoce el resultado. Reintente la misma acción; no cree otra intención.';return error?.message??'No fue posible registrar la acción.';}
