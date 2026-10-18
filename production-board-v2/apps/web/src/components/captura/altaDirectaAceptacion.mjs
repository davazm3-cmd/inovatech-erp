import {fechaCivilCaptura,validarCompromisoCaptura} from '../../../../../shared/captura-fechas.mjs';
import {longitudTexto} from '../../../../../shared/captura-textos.mjs';

export function validarAltaDirectaAceptacion({form,preview,priority,siteId,observations,commitments}){
 const errors=[];
 if(!preview?.laboratory_today||!Array.isArray(preview.date_reasons)||!Array.isArray(preview.sites))errors.push('Consulte las fechas, sedes y motivos vigentes antes de aceptar.');
 if(!['normal','alta','urgente'].includes(priority))errors.push('Seleccione la prioridad.');
 if(siteId&&!preview?.sites?.some(site=>site.id===siteId&&site.active!==false))errors.push('La sede seleccionada no está disponible.');
 if(longitudTexto(observations)>4000)errors.push('Las observaciones admiten hasta 4,000 caracteres.');
 if(!form?.works?.length||form.works.length!==Object.keys(commitments).length)errors.push('Fije un compromiso para cada trabajo.');
 for(const [index,work] of (form?.works??[]).entries()){
  const entry=commitments[work.id];
  if(!entry?.committed_due_date){errors.push(`Trabajo ${index+1}: indique la fecha compromiso.`);continue;}
  const proposal=preview?.date_proposals?.find(item=>item.client_work_key===work.id),requested=work.requested_due_date||form.header?.requested_due_date||null;
  if(requested&&entry.requested_due_date_response!==(requested===entry.committed_due_date?'aceptada':'contrapropuesta'))errors.push(`Trabajo ${index+1}: confirme la respuesta a la fecha deseada.`);
  if(!requested&&entry.requested_due_date_response)errors.push(`Trabajo ${index+1}: no declare respuesta sin fecha deseada.`);
  if(entry.reason_code&&!preview?.date_reasons?.some(reason=>reason.code===entry.reason_code))errors.push(`Trabajo ${index+1}: seleccione un motivo vigente.`);
  if(entry.reason_code&&((entry.reason_code==='otro'&&!entry.reason?.trim())||longitudTexto(entry.reason??'')>500))errors.push(`Trabajo ${index+1}: explique el motivo en 1 a 500 caracteres.`);
  if(preview?.laboratory_today&&Array.isArray(preview?.date_reasons)){
   try{
    if(proposal?.proposed_due_date){validarCompromisoCaptura({hoy:preview.laboratory_today,received_date:preview.received_date??null,propuesta:proposal.proposed_due_date,nueva:entry.committed_due_date,
     motivo:entry.reason_code?{code:entry.reason_code,text:entry.reason}:null,motivos:preview.date_reasons.map(reason=>reason.code)});}
    else{fechaCivilCaptura(entry.committed_due_date);if(entry.committed_due_date<preview.laboratory_today){const issue=new Error('FECHA_COMPROMISO_PASADA');issue.code='FECHA_COMPROMISO_PASADA';throw issue;}}
   }
   catch(error){errors.push(`Trabajo ${index+1}: ${error.code==='MOTIVO_REQUERIDO'?'seleccione un motivo para cambiar o fijar la fecha':error.code==='FECHA_COMPROMISO_PASADA'?'la fecha compromiso quedó en el pasado':error.code==='COMPROMISO_ANTES_DE_RECEPCION'?'la fecha compromiso es anterior a la recepción':'revise la fecha compromiso y su motivo'}.`);}
  }
 }
 return errors;
}
