import{prepararCompromisoRestauracion}from'./compromisoRestauracion.mjs';
export function prepararCompromisosEdicionAceptada({order,edit,metadata,values}){
 if(!metadata||metadata.order.revision!==order.revision||metadata.order.admin_revision!==order.admin_revision)return{error:'Recupera las revisiones actuales antes de confirmar la aceptación.'};
 if(!edit.works.length||edit.works.some(w=>!w.work_id&&!w.client_work_key)||new Set(edit.works.map(w=>w.work_id??w.client_work_key)).size!==edit.works.length)return{error:'Cada trabajo debe tener una identidad de captura única.'};
 const commitments=[];for(const w of edit.works){const c=prepararCompromisoRestauracion({...metadata,header_requested_due_date:edit.header.requested_due_date,...(!w.work_id?{header_received_at:null}:{})},{...w},values[w.work_id??w.client_work_key]??{});if(c.error)return{error:c.error};if(w.work_id)commitments.push(c.value);else commitments.push({client_work_key:w.client_work_key,committed_due_date:c.value.committed_due_date,requested_due_date_response:c.value.requested_due_date_response,reason_code:c.value.reason_code,reason:c.value.reason});}return{commitments};
}
