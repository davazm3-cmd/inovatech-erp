// Proyección segura de errores (incremento I, cuarentena). El texto almacenado en
// business_events.last_error o resume_audit.previous_last_error es evidencia histórica sin filtrar:
// puede contener texto de PostgreSQL, valores de la petición o cualquier cosa que lanzó un
// consumidor. Aquí solo se reconoce un código de una lista explícita al INICIO del texto; el
// mensaje visible sale siempre de este catálogo. Nunca se copia el sufijo ni se extrae contexto del
// texto libre. Los datos almacenados no se modifican.
const DISPATCHER_MESSAGES=Object.freeze({
 DEMANDA_CRITICA_VACIA:'Un trabajo crítico no tiene demanda de material; requiere una resolución autorizada.',
 RESOLUCION_INCONSISTENTE:'La resolución seleccionada ya no es válida.',
 SNAPSHOT_INCONSISTENTE:'La demanda registrada en el evento es inconsistente.',
 ALMACEN_INEXISTENTE:'El almacén del evento no existe o está inactivo.',
 TIPO_SIN_CONSUMIDOR:'No hay procesador para este tipo de evento.',
 EVENTO_NO_ADMITIDO:'El procesador no admite este evento.',
 NO_AUTORIZADO:'El procesador rechazó el evento por no pertenecer al laboratorio.',
 POSTCONDICION_RESERVAS:'Las reservas no coincidieron con la demanda y se revirtieron.',
});
export const UNCLASSIFIED=Object.freeze({code:'ERROR_NO_CLASIFICADO',message:'Error técnico no clasificado; requiere intervención técnica.'});
const CODE=new RegExp(`^(${Object.keys(DISPATCHER_MESSAGES).join('|')})(?=:|\\s|$)`);

// Proyección de un error del dispatcher. null si no hay error almacenado.
export function projectDispatcherError(stored) {
 if(stored===null||stored===undefined) return null;
 if(typeof stored!=='string') return {...UNCLASSIFIED};
 const match=CODE.exec(stored);
 return match?{code:match[1],message:DISPATCHER_MESSAGES[match[1]]}:{...UNCLASSIFIED};
}
// Proyección de un código ya estructurado (p. ej. DemandError.code), por la misma lista.
export function projectCode(code) {
 return Object.hasOwn(DISPATCHER_MESSAGES,code)?{code,message:DISPATCHER_MESSAGES[code]}:{...UNCLASSIFIED};
}

// ── Recibos del comando autorizarYReanudar (incremento III-A) ──────────────────────────────
// Una única proyección para la respuesta directa, el replay (commands.js reproyecta el resultado
// almacenado con la misma función) y la consulta de la operación propia. El resultado almacenado en
// operations.result no se reescribe: puede contener previous.last_error o result.message crudos.
const REJECTION_MESSAGES=Object.freeze({
 NO_AUTORIZADO:'No autorizado para esta resolución.',
 EVENTO_INEXISTENTE:'El evento no existe en este laboratorio.',
 EVENTO_PUBLICADO:'El evento ya fue procesado; no admite resoluciones.',
 EVENTO_NO_ADMITIDO:'El tipo de evento no admite resoluciones de demanda.',
 ESTADO_CAMBIADO:'El estado del evento cambió desde la consulta; actualice y prepare una intención nueva.',
 EVENTO_NO_EN_CUARENTENA:'El evento no está en cuarentena.',
 ERROR_NO_RESOLUBLE:'El error del evento no admite una resolución de demanda.',
 TOKEN_INVALIDO:'El token de estado es inválido.',
 SNAPSHOT_INCONSISTENTE:'La demanda registrada en el evento es inconsistente.',
 RESOLUCION_INCONSISTENTE:'La demanda autorizada no es válida para este evento.',
 DEMANDA_CRITICA_VACIA:'Un trabajo crítico quedaría sin demanda de material.',
 RECHAZADO:'La operación fue rechazada.',
});
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const INSTANT=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?Z$/;
const uuidOrNull=v=>typeof v==='string'&&UUID.test(v)?v:null;
const intOrNull=(v,min)=>Number.isInteger(v)&&v>=min&&v<=2147483647?v:null;
const instantOrNull=v=>typeof v==='string'&&INSTANT.test(v)?v:null;
// D2: requested_event_id es el evento SOLICITADO en la petición rechazada (no afirma que exista).
// event_association: 'registrada' si el rechazo lo guardó; 'no_verificable' para rechazos históricos.
export function projectRejection(result) {
 const code=typeof result?.code==='string'&&Object.hasOwn(REJECTION_MESSAGES,result.code)?result.code:'RECHAZADO';
 const requested=uuidOrNull(result?.event_id);
 return {operation_id:uuidOrNull(result?.operation_id),code,message:REJECTION_MESSAGES[code],requested_event_id:requested,event_association:requested?'registrada':'no_verificable'};
}
export function projectResolutionReceipt(result) {
 if(result?.code) return projectRejection(result);
 const p=result?.previous&&typeof result.previous==='object'?result.previous:{};
 return {operation_id:uuidOrNull(result?.operation_id),event_id:uuidOrNull(result?.event_id),resolution_version:intOrNull(result?.resolution_version,1),
  previous:{selected_resolution_version:intOrNull(p.selected_resolution_version,1),attempt_count:intOrNull(p.attempt_count,0),
   quarantined_at:instantOrNull(p.quarantined_at),next_attempt_at:instantOrNull(p.next_attempt_at),error:projectDispatcherError(p.last_error)}};
}
