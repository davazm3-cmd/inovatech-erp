import {ApiError} from '../security.js';
import {currentSettings} from '../comun.js';
// Decisión de David (2026-10-19): la urgencia se habilita por cliente (la clínica cubre a sus dentistas; el dentista
// independiente lleva la suya) y está apagada hasta que el laboratorio la encienda en Configuración.
export const TEXTO_URGENCIA_NO_HABILITADA='El laboratorio no ha habilitado la urgencia para este cliente. Pídalo al laboratorio o quite la marca «Urgente».';
// Respuesta 33 (David 2026-10-22): el cliente puede pedir urgencia si su segmento está en el ajuste captura.urgencia
// (lista vacía de fábrica) o si tiene la versión por cliente encendida; a los demás solo el laboratorio la marca al aceptar.
export async function urgenciaPorSegmento(c,config,customerId){
 const ids=(await currentSettings(c,config,'captura.urgencia'))?.payload?.segmentos_permiten??[];
 if(!ids.length)return false;
 return (await c.query('SELECT 1 FROM customer_profiles cp JOIN customer_segments s ON(s.laboratory_id,s.id)=(cp.laboratory_id,cp.segment_id) WHERE cp.laboratory_id=$1 AND cp.customer_id=$2 AND s.active AND s.id=ANY($3::uuid[])',[config.labId,customerId,ids])).rowCount>0;
}
export async function urgenciaHabilitadaCliente(c,config,customerId){
 const row=(await c.query('SELECT urgent_allowed FROM customer_urgency_versions WHERE laboratory_id=$1 AND customer_id=$2 ORDER BY revision DESC LIMIT 1',[config.labId,customerId])).rows[0];
 return row?.urgent_allowed===true||await urgenciaPorSegmento(c,config,customerId);
}
// Solo rechaza la urgencia nueva: un trabajo que ya era urgente la conserva aunque el laboratorio la apague después.
export async function exigirUrgenciaHabilitada(c,config,{customerId,works,previas}){
 const nuevas=works.map((w,i)=>({w,i})).filter(({w,i})=>w.urgent===true&&previas[i]!==true);
 if(!nuevas.length||await urgenciaHabilitadaCliente(c,config,customerId))return;
 throw Object.assign(new ApiError(422,'URGENCIA_NO_HABILITADA',TEXTO_URGENCIA_NO_HABILITADA),{field_errors:[],
  work_errors:nuevas.map(({i})=>({campo:`works[${i}].urgent`,codigo:'URGENCIA_NO_HABILITADA',mensaje:TEXTO_URGENCIA_NO_HABILITADA,trabajo:i+1}))});
}
