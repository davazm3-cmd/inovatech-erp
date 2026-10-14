// Política compartida R147/148; no HTTP ni persistencia. El caller resuelve autoridad fresca.
import {longitudTexto} from './captura-textos.mjs';
export function estadoAdjuntoCaptura(attachment,{lastVisibility=null,lastWithdrawal=null}={}){
 return {visibility:lastVisibility?.visibility??attachment.visibility,withdrawn:lastWithdrawal?lastWithdrawal.kind==='retiro':Boolean(attachment.withdrawn_at),explicitVisibility:Boolean(lastVisibility),side:attachment.uploader_side??null};
}
export function puedeLeerAdjuntoCaptura(state,{portal=false,commercialAccess=false}={}){
 if(!portal)return state.visibility!=='comercial'||commercialAccess;
 // Las filas históricas no salen al portal sólo por tener la vieja clase operacional.
 if(!state.side&&!state.explicitVisibility)return false;
 return state.visibility==='compartida'||state.visibility==='comercial'&&commercialAccess;
}
export function errorAccionAdjuntoCaptura({actorSide,actorId,uploadedBy,approved,closed,action,reason}){
 if(closed)return {status:409,code:'ORDEN_CERRADA',message:'La orden está cerrada: ya no admite cambios ni mensajes.'};
 if(typeof reason!=='string'||!reason.trim()||longitudTexto(reason)>500)return {status:400,code:'DATOS_INVALIDOS',message:'Escriba un motivo de 1 a 500 caracteres.'};
 if(action==='reclasificar'&&actorSide!=='laboratorio')return {status:403,code:'NO_AUTORIZADO',message:'Sólo el laboratorio puede reclasificar un archivo.'};
 if(actorSide==='clinica'&&['retirar','restaurar'].includes(action)){
  if(uploadedBy!==actorId)return {status:403,code:'NO_AUTORIZADO',message:'La clínica sólo puede retirar o restaurar sus propios archivos.'};
  if(approved)return {status:409,code:'PEDIDO_ACEPTADO',message:'El pedido ya está aceptado. Pida al laboratorio que retire o restaure el archivo.'};
 }
 return null;
}
