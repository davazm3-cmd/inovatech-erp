import {longitudTexto} from '../../../../../shared/captura-textos.mjs';
export function erroresResolucionClinica(result,reason){
 if(!['aprobada','rechazada'].includes(result))return ['Seleccione aprobar o rechazar el pedido.'];
 const text=typeof reason==='string'?reason.trim():'';
 return result==='rechazada'&&(!text||longitudTexto(text)>500)?['Escriba el motivo del rechazo (1 a 500 caracteres).']:[];
}
export function intentoResolucionClinica(metadata,contextId,result,reason){
 if(!metadata?.awaiting_clinic_approval||metadata.canResolve!==true||!contextId||!metadata.request_id||!metadata.revision)throw new Error('Consulte la aprobación vigente antes de resolver.');
 const errors=erroresResolucionClinica(result,reason);if(errors.length)throw new Error(errors[0]);
 return Object.freeze({path:`/captura/ordenes/${metadata.order_id}/aprobacion-clinica/resolver`,body:Object.freeze({context_id:contextId,expected_revision:String(metadata.revision),request_id:metadata.request_id,result,reason:result==='rechazada'?reason.trim():null}),headers:Object.freeze({'X-Order-Context':contextId})});
}
export function faseResolucionClinica(phase,event){
 if(event==='iniciar'&&phase==='lista')return 'enviando';
 if(event==='incierto'&&phase==='enviando')return 'incierta';
 if(event==='reintentar'&&phase==='incierta')return 'enviando';
 if(event==='confirmado'&&phase==='enviando')return 'confirmada_por_recuperar';
 if(event==='fallo_lectura'&&phase==='confirmada_por_recuperar')return phase;
 if(event==='recuperado'&&['confirmada_por_recuperar','lectura_pendiente'].includes(phase))return 'lista';
 if(event==='rechazo'&&phase==='enviando')return 'lectura_pendiente';
 return phase;
}
