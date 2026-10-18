import {ApiError} from '../security.js';
import {labToday} from '../comun.js';
import {proponerFechaCaptura,validarCalendarioCaptura,MENSAJE_SIN_CALENDARIO} from '../../../../shared/captura-fechas.mjs';

import {TEXTO_CONFIGURACION_PENDIENTE_C} from '../../../../shared/captura-textos-configuracion.mjs';

// Dominio de lectura: calcula propuestas, nunca cambia compromisos ya confirmados.
export async function leerCalendarioCaptura(c,config,{laboratorio=true}={}) {
  const hoy=await labToday(c,config);
  const calendar=(await c.query(`SELECT revision::text,payload FROM settings_versions
    WHERE laboratory_id=$1 AND scope='laboratorio.calendario' AND payload->>'vigente_desde'<=$2
    ORDER BY revision DESC LIMIT 1`,[config.labId,hoy])).rows[0];
  if(!calendar)throw new ApiError(409,'CONFIGURACION_PENDIENTE',laboratorio?MENSAJE_SIN_CALENDARIO:TEXTO_CONFIGURACION_PENDIENTE_C);
  try{validarCalendarioCaptura(calendar.payload);}catch(e){throw new ApiError(e.status??422,e.code,e.message);}
  return calendar;
}
export async function proponerFechasCaptura(c,config,{received_at,trabajos}) {
  const calendar=await leerCalendarioCaptura(c,config);
  const receivedDate=received_at==null?null:(await c.query('SELECT ($1::timestamptz AT TIME ZONE $2)::date::text AS fecha',[received_at,config.laboratoryTimezone])).rows[0].fecha;
  if(!Array.isArray(trabajos)||!trabajos.length)throw new ApiError(422,'ORDEN_SIN_TRABAJOS');
  const proposals=[];
  for(const work of trabajos){
    if(!Array.isArray(work.conceptos)||!work.conceptos.length)throw new ApiError(409,'CONFIGURACION_PENDIENTE','Faltan los conceptos del trabajo.');
    let slowest=null;
    for(const item of work.conceptos){
      if(!Number.isInteger(item.business_days)||item.business_days<0||!item.item_id||!item.item_version)throw new ApiError(409,'CONFIGURACION_PENDIENTE','Faltan días hábiles o referencia de versión.');
      if(slowest==null||item.business_days>slowest.business_days)slowest=item;
    }
    const proposed=proponerFechaCaptura({received_date:receivedDate,business_days:slowest.business_days,calendar:calendar.payload});
    proposals.push({work_id:work.id,proposed_due_date:proposed,proposal_base_date:receivedDate,
      proposal_business_days:slowest.business_days,proposal_item_id:slowest.item_id,proposal_item_name:slowest.item_name??null,
      proposal_item_version:slowest.item_version,proposal_calendar_revision:calendar.revision,
      aviso:receivedDate==null?'Falta registrar la recepción':null});
  }
  return proposals;
}
