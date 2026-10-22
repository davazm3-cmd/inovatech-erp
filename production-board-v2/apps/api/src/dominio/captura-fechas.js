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
// Respuesta 18 (David 2026-10-22): calendario vigente para contar el atraso en días hábiles. No lanza: sin calendario válido
// devuelve null y el llamador conserva los días naturales.
export async function leerCalendarioPlazos(c,config,hoy=null) {
  hoy??=await labToday(c,config);
  const calendar=(await c.query(`SELECT payload FROM settings_versions
    WHERE laboratory_id=$1 AND scope='laboratorio.calendario' AND payload->>'vigente_desde'<=$2
    ORDER BY revision DESC LIMIT 1`,[config.labId,hoy])).rows[0];
  if(!calendar)return null;
  try{validarCalendarioCaptura(calendar.payload);return calendar.payload;}catch{return null;}
}
export async function proponerFechasCaptura(c,config,{received_at,trabajos}) {
  const calendar=await leerCalendarioCaptura(c,config);
  const receivedDate=received_at==null?null:(await c.query('SELECT ($1::timestamptz AT TIME ZONE $2)::date::text AS fecha',[received_at,config.laboratoryTimezone])).rows[0].fecha;
  if(!Array.isArray(trabajos)||!trabajos.length)throw new ApiError(422,'ORDEN_SIN_TRABAJOS');
  const tiposDias=trabajos.some(w=>w.tipo&&w.conceptos?.some(i=>i.business_days==null))?(await c.query("SELECT v.payload FROM settings_current s JOIN settings_versions v ON(v.laboratory_id,v.scope,v.revision)=(s.laboratory_id,s.scope,s.revision) WHERE s.laboratory_id=$1 AND s.scope='captura.dias_habiles_tipo'",[config.labId])).rows[0]?.payload??null:null;
  const proposals=[];
  for(const work of trabajos){
    if(!Array.isArray(work.conceptos)||!work.conceptos.length)throw new ApiError(409,'CONFIGURACION_PENDIENTE','Faltan los conceptos del trabajo.');
    let slowest=null;
    for(let item of work.conceptos){
      // Respuesta 5 del cuestionario (David 2026-10-22): días del concepto; si no los tiene, los de su tipo; si ninguno, configuración pendiente.
      if(item.business_days==null&&work.tipo&&tiposDias)item={...item,business_days:tiposDias[work.tipo]??null};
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
