import {longitudTexto} from './captura-textos.mjs';
export const MOTIVO_CANCELACION_CAPTURA_MAX=500;
// A reference is never the clinical reason. The complete reason remains in the native
// immutable cancellation ledger, order_admin, events and notification within the same TX.
export function referenciaMotivoCancelacionCaptura(reason,{actorId,operationId}){
 if(typeof reason!=='string'||!longitudTexto(reason)||longitudTexto(reason)>MOTIVO_CANCELACION_CAPTURA_MAX)throw new RangeError('El motivo de cancelación requiere entre 1 y 500 caracteres.');
 const complete=reason.trim();if(longitudTexto(complete)<=400)return complete;
 const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
 if(!uuid.test(actorId)||!uuid.test(operationId))throw new TypeError('La referencia requiere actor y operación inequívocos de la cancelación.');
 return `Motivo íntegro en historia de cancelación; actor ${actorId}; operación ${operationId}.`;
}
