import{firmaVistaPortal}from'./portal-cotizacion-ui.mjs';
import{longitudTexto}from'../../../../../shared/captura-textos.mjs';
export function solicitudEdicionPublica(order,edit){return{path:`/captura/ordenes/${order.order_id}/edicion/vista-previa`,body:{edit:structuredClone(edit)}};}
export function prepararEdicionPublica({order,edit,money,view,request,staffConfirmed,reenviar,capabilities}){
 if(!capabilities?.can_edit||capabilities.requires_acceptance||reenviar&&!capabilities.can_resend)return{error:'Esta edición no está disponible para el estado actual.'};
 if(!edit.reason?.trim()||longitudTexto(edit.reason)>500)return{error:'Explique el cambio en 1 a 500 caracteres.'};
 if(money&&(!view?.confirmed||view.signature!==firmaVistaPortal(request)||!view.result?.quote_reference))return{error:'Consulte y acepte el costo de esta propuesta exacta.'};
 if(!money&&!staffConfirmed)return{error:'Confirme la propuesta clínica antes de guardarla.'};
 return{path:`/captura/ordenes/${order.order_id}/edicion`,body:{edit:structuredClone(edit),expected_admin_revision:String(order.admin_revision),reenviar:Boolean(reenviar),quote_reference:money?view.result.quote_reference:null,acceptance_commitments:[]}};
}
