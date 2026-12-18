import {mismoTrabajo,canonical,elementosComparables} from './captura-edicion-comparacion.mjs';
import {mismoInstanteRecepcion} from './captura-instantes.mjs';
const fields=['patient_reference','requesting_dentist_id','dentition','requested_due_date','requested_due_time','instructions','customer_branch_id'];
export function edicionSinCambios(old,current,{body,reenviar=false}={}){
 if(reenviar||body?.works?.some(w=>w.planned_proofs?.length||w.cancelled_proofs?.length))return false;
 if(!mismoInstanteRecepcion(old.header.received_at,current.header.received_at)||fields.some(k=>(old.header[k]??null)!==(current.header[k]??null))
  ||(current.header.entry_mode!=null&&current.header.entry_mode!==(old.header.entry_mode??null)))return false;
 if(canonical(old.tooth_states)!==canonical(current.tooth_states)||canonical(elementosComparables(old.sent_items))!==canonical(elementosComparables(current.sent_items)))return false;
 return old.works.length===current.works.length&&old.works.every((w,i)=>w.work_id===current.works[i].work_id&&mismoTrabajo(w,current.works[i]));
}
