// Política compartida R147/148; no HTTP ni persistencia. El caller resuelve autoridad fresca.
import {longitudTexto,mensajeMotivoLargo} from './captura-textos.mjs';
export function estadoAdjuntoCaptura(attachment,{lastVisibility=null,lastWithdrawal=null}={}){
 return {visibility:lastVisibility?.visibility??attachment.visibility,withdrawn:lastWithdrawal?lastWithdrawal.kind==='retiro':Boolean(attachment.withdrawn_at),explicitVisibility:Boolean(lastVisibility),side:attachment.uploader_side??null};
}
export function puedeLeerAdjuntoCaptura(state,{portal=false,commercialAccess=false}={}){
 if(!portal)return state.visibility!=='comercial'||commercialAccess;
 // Las filas anteriores a la Captura (sin lado de quien subió ni reclasificación) no salen al portal.
 if(!state.side&&!state.explicitVisibility)return false;
 return state.visibility==='compartida'||state.visibility==='comercial'&&commercialAccess;
}
// Textos literales de la SPEC: V-214 (retirar sin motivo), V-321 (reclasificar sin motivo) y V-315 (pedido aceptado).
// La SPEC no da texto para restaurar sin motivo: usa el genérico existente. {archivo} es el nombre del archivo.
export const mensajeMotivoAdjuntoCaptura=(action,fileName='el archivo')=>action==='retirar'?'Escriba el motivo para retirar el archivo.'
 :action==='reclasificar'?`Escriba el motivo para cambiar la visibilidad de ${fileName} (hasta 500 caracteres).`:'Escriba un motivo de 1 a 500 caracteres.';
export function errorAccionAdjuntoCaptura({actorSide,actorId,uploadedBy,approved,closed,action,reason,fileName='el archivo'}){
 // Decisión 36 (David, 2026-10-21; CA-012): la autoridad se comprueba antes que el estado de la orden.
 if(action==='reclasificar'&&actorSide!=='laboratorio')return {status:403,code:'NO_AUTORIZADO',message:'Sólo el laboratorio puede reclasificar un archivo.'};
 const clinicaRetira=actorSide==='clinica'&&['retirar','restaurar'].includes(action);
 if(clinicaRetira&&uploadedBy!==actorId)return {status:403,code:'NO_AUTORIZADO',message:'La clínica sólo puede retirar o restaurar sus propios archivos.'};
 if(closed)return {status:409,code:'ORDEN_CERRADA',message:'La orden está cerrada: ya no admite cambios ni mensajes.'};
 if(typeof reason!=='string'||!reason.trim())return {status:422,code:'MOTIVO_REQUERIDO',message:mensajeMotivoAdjuntoCaptura(action,fileName)};
 if(longitudTexto(reason)>500)return {status:400,code:'DATOS_INVALIDOS',message:mensajeMotivoLargo(longitudTexto(reason))};
 if(clinicaRetira){
  if(approved)return {status:409,code:'PEDIDO_ACEPTADO',message:`El laboratorio ya aceptó este pedido: ya no puede retirar ni restaurar ${fileName}. Pídalo al laboratorio.`};
 }
 return null;
}
