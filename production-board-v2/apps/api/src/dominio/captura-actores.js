import {ApiError} from '../security.js';
// Política de captura-v1. Solo recibe autoridad resuelta por servidor.
export function rechazoCaptura(status,subcode,message){const e=new ApiError(status,status===409?'CONFIGURACION_PENDIENTE':status===403?'NO_AUTORIZADO':'CAPTURA_INVALIDA',message);e.subcode=subcode;throw e;}
export function validarPoliticaActor(context,customer,policy){
 if(customer.kind==='independent_dentist'||context.kind==='lab_staff')return;
 if(!policy?.capture_confirmed_at||typeof policy.clinic_approves_orders!=='boolean'||!['dentistas','solo_clinica','ambos'].includes(policy.who_creates_orders)||!['todos','designada'].includes(policy.budget_visibility))
  rechazoCaptura(409,'POLITICAS_PENDIENTES','El laboratorio aún no termina de configurar esta función. Comuníquese con el laboratorio.');
 const quien=policy.who_creates_orders;
 if(context.kind==='clinic_dentist'&&quien==='solo_clinica'||['clinic_admin','clinic_staff'].includes(context.kind)&&quien==='dentistas')
  rechazoCaptura(403,'ACTOR_NO_PUEDE_PEDIR','Este contexto no puede crear pedidos.');
}
export function dentroAlcancePersonal(context,dentistId,branchId){
 if(context.kind!=='clinic_staff')return true;
 return (!context.dentist_scope_restricted||context.allowed_dentist_ids?.includes(dentistId)===true)
  &&(!context.branch_scope_restricted||!!branchId&&context.allowed_branch_ids?.includes(branchId)===true);
}
