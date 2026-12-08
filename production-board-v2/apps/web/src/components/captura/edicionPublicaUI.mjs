import{firmaVistaPortal}from'./portal-cotizacion-ui.mjs';
import{longitudTexto}from'../../../../../shared/captura-textos.mjs';
export function solicitudEdicionPublica(order,edit){return{path:`/captura/ordenes/${order.order_id}/edicion/vista-previa`,body:{edit:structuredClone(edit)}};}
export function prepararEdicionPublica({order,edit,money,view,request,staffConfirmed,laboratory=false,reenviar,capabilities}){
 if(!capabilities?.can_edit||capabilities.requires_acceptance||reenviar&&!capabilities.can_resend)return{error:'Esta edición no está disponible para el estado actual.'};
 // Motivo opcional para el laboratorio (David, 2026-12-07); la clínica sigue explicando qué cambia.
 if(laboratory?longitudTexto(edit.reason??'')>500:!edit.reason?.trim()||longitudTexto(edit.reason)>500)return{error:laboratory?'El motivo admite hasta 500 caracteres.':'Explica el cambio en 1 a 500 caracteres.'};
 if(money&&(!view?.confirmed||view.signature!==firmaVistaPortal(request)||!view.result?.quote_reference))return{error:'Consulta y acepta el costo de esta propuesta exacta.'};
 if(!money&&!laboratory&&!staffConfirmed)return{error:'Confirma la propuesta clínica antes de guardarla.'};
 return{path:`/captura/ordenes/${order.order_id}/edicion`,body:{edit:structuredClone(edit),expected_admin_revision:String(order.admin_revision),reenviar:Boolean(reenviar),quote_reference:money?view.result.quote_reference:null,acceptance_commitments:[]}};
}
