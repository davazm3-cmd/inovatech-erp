import {longitudTexto} from '../../../../../shared/captura-textos.mjs';
const civil=v=>{if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v)||v.startsWith('0000'))return false;const date=new Date(v+'T00:00:00Z');return Number.isFinite(date.getTime())&&date.toISOString().slice(0,10)===v;};
export function validarRevisionOrdenFormulario({order,contextId,quoteRevision,laboratoryToday,commitments,dateReasons,dateProposals,priority,siteId,sites}){
 const errors=[];if(!order?.order_id||!contextId||!order.admin_revision||!order.revision)errors.push('Falta el estado actual de la orden o su contexto.');
 if(!quoteRevision)errors.push('Falta el número de revisión de cotización guardada.');if(!civil(laboratoryToday))errors.push('Falta la fecha actual del laboratorio.');
 if(!['normal','alta','urgente'].includes(priority))errors.push('Seleccione la prioridad.');if(siteId&&!sites.some(s=>s.id===siteId&&s.active!==false))errors.push('La sede seleccionada no está disponible.');
 if(!Array.isArray(dateReasons)||!dateReasons.length)errors.push('Faltan los motivos de fecha compromiso definidos por el sistema.');
 if(!order?.works?.length||commitments.length!==order.works.length||new Set(commitments.map(c=>c.work_id)).size!==commitments.length)errors.push('Fije un compromiso para cada trabajo vigente.');
 for(const w of order?.works??[]){const entry=commitments.find(c=>c.work_id===w.work_id);if(!entry||!civil(entry.committed_due_date)){errors.push('Falta una fecha compromiso válida para '+(w.description||'un trabajo')+'.');continue;}
  if(civil(laboratoryToday)&&entry.committed_due_date<laboratoryToday)errors.push('La fecha compromiso no puede quedar en el pasado.');
  const requested=w.requested_due_date??order.header?.requested_due_date??null;
  if(requested&&entry.requested_due_date_response!==(requested===entry.committed_due_date?'aceptada':'contrapropuesta'))errors.push('Confirme si acepta o contrapropone la fecha deseada.');
  if(dateProposals&&entry.committed_due_date!==dateProposals.find(proposal=>proposal.work_id===w.work_id)?.proposed_due_date&&!entry.reason_code)errors.push('Cambiar la fecha propuesta requiere motivo.');
  if(entry.reason_code&&!dateReasons?.some(r=>r.code===entry.reason_code))errors.push('Seleccione un motivo de fecha válido.');
  if(entry.reason_code&&(!entry.reason?.trim()||longitudTexto(entry.reason)>500))errors.push('El motivo requiere texto de 1 a 500 caracteres.');
 }return errors;
}
export function cuerpoAceptacionRevision({order,contextId,quoteRevision,priority,siteId,observations,commitments}){return{context_id:contextId,expected_revision:order.admin_revision,expected_order_revision:order.revision,quote_revision:quoteRevision,priority,site_id:siteId||null,observations:observations.trim()||null,commitments:commitments.map(c=>({work_id:c.work_id,committed_due_date:c.committed_due_date,requested_due_date_response:c.requested_due_date_response||null,reason_code:c.reason_code||null,reason:c.reason_code?c.reason.trim():null}))};}

// CA-126: avisos (sin repetir) de los trabajos sin fecha propuesta, p. ej. «Falta registrar la recepción».
export const avisosSinFechaPropuesta=(dateProposals=[])=>[...new Set(dateProposals.filter(p=>!p.proposed_due_date&&p.aviso).map(p=>p.aviso))];
