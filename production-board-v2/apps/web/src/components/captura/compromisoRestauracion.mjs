import {longitudTexto} from '../../../../../shared/captura-textos.mjs';
const civil=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&!s.startsWith('0000')&&Number.isFinite(new Date(s+'T00:00:00Z').getTime())&&new Date(s+'T00:00:00Z').toISOString().slice(0,10)===s;
export function prepararCompromisoRestauracion(metadata,work,value){
 const date=value.committed_due_date,requested=work.requested_due_date??metadata.header_requested_due_date??null;
 if(!civil(metadata.laboratory_today)||!civil(date)||date<metadata.laboratory_today)return{error:'Fije una fecha compromiso válida, actual o futura según el laboratorio.'};
 const response=value.requested_due_date_response||null;
 if(requested&&response!==(date===requested?'aceptada':'contrapropuesta'))return{error:'Confirme si acepta o contrapropone la fecha deseada.'};
 if(!requested&&response)return{error:'No hay fecha deseada que responder.'};
 const reason=value.reason_code||null,text=value.reason?.trim()||null;
 const proposal=metadata.date_proposals?.find(p=>p.work_id===work.work_id);
 const manual=metadata.header_received_at===null||metadata.order?.header?.received_at===null||proposal&&proposal.proposed_due_date!==date;
 if(manual&&!reason)return{error:'Seleccione y explique un motivo para el compromiso manual.'};
 if(reason&&!metadata.date_reasons?.some(r=>r.code===reason))return{error:'Seleccione un motivo de fecha vigente.'};
 if(reason&&(!text||longitudTexto(text)>500))return{error:'Explique el motivo en 1 a 500 caracteres.'};
 return{value:{work_id:work.work_id,committed_due_date:date,requested_due_date_response:response,reason_code:reason,reason:reason?text:null}};
}
