import {coincideTrabajoDuplicado} from './captura-casos.mjs';
// R212b: closed new-capture proposal, no history/link/commercial copying.
const lineKeys=['line_no','catalog_item_id','catalog_item_version','material_item_id','material_item_version','restoration_kind','arch','quantity','clinical_data','retention','bilateral_design','declared_extension','major_connector_id'];
const toothKeys=['replacement_material_item_id','replacement_material_item_version','tooth','role','mouth_order','pontic_type','abutment_type','shade_catalog','shade_code','shade_other','tooth_mark','mark_text'];
const stateKeys=['tooth','state','implant_system_catalog','implant_system_code','implant_connection_catalog','implant_connection_code','abutment_height','abutment_diameter','abutment_reference'];
const select=(value,keys)=>Object.fromEntries(keys.filter(k=>value[k]!==undefined).map(k=>[k,structuredClone(value[k])]));
export function propuestaDuplicacionCaptura(source,{uuid=()=>crypto.randomUUID()}={}){
 return {customer_id:source.customer_id,header:{patient_reference:source.header.patient_reference,requesting_dentist_id:source.header.requesting_dentist_id,dentition:source.header.dentition,received_at:null,requested_due_date:null,instructions:source.header.instructions??null},sent_items:[],tooth_states:source.tooth_states.map(s=>select(s,stateKeys)),works:source.works.map(w=>({client_work_key:uuid(),selected_type:w.selected_type??w.category,catalog_item_id:w.catalog_item_id,catalog_item_version:w.catalog_item_version,quantity:w.quantity,description:w.description??null,instructions:w.instructions??null,details:structuredClone(w.details??{}),urgent:false,requested_due_date:null,planned_proofs:[],lines:w.lines.map(l=>({...select(l,lineKeys),line_key:uuid(),teeth:l.teeth.map(t=>select(t,toothKeys)),connectors:l.connectors.map(p=>({tooth_a:p.tooth_a,tooth_b:p.tooth_b}))}))}))};
}
export function formularioDuplicacionCaptura(proposal){return {header:{...proposal.header,origin_channel:'',received_at:'',requested_due_date:''},sent_items:[],tooth_states:structuredClone(proposal.tooth_states),works:proposal.works.map(w=>({...structuredClone(w),id:w.client_work_key,revision:'1',category:w.selected_type,description:w.description??'',instructions:w.instructions??'',requested_due_date:'',plan_edited:false}))};}

const patientKey=value=>String(value??'').normalize('NFD').replace(/\p{M}/gu,'').trim().replace(/\s+/gu,' ').toLowerCase();
export function avisoDuplicacionActual(form,view){
 if(!view?.duplicate_warning||!view.proposal||patientKey(form.header.patient_reference)!==patientKey(view.proposal.header.patient_reference)||form.header.requesting_dentist_id!==view.proposal.header.requesting_dentist_id)return null;
 const original=view.proposal.works.map(w=>({...w,category:w.selected_type}));
 return form.works.some(w=>original.some(other=>coincideTrabajoDuplicado(w,other)))?view.duplicate_warning.message:null;
}
