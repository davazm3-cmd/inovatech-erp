export function resolverCompromisosEdicion(entries,mapping){
 const seen=new Set();return entries.map(x=>{
  if(Boolean(x.work_id)===Boolean(x.client_work_key))throw new Error('COMPROMISOS_INCOMPLETOS');
  const matches=mapping.filter(w=>x.work_id?w.work_id===x.work_id:w.client_work_key===x.client_work_key);
  if(matches.length!==1||seen.has(matches[0].work_id))throw new Error('COMPROMISOS_INCOMPLETOS');const id=matches[0].work_id;seen.add(id);
  return {work_id:id,committed_due_date:x.committed_due_date,requested_due_date_response:x.requested_due_date_response,reason_code:x.reason_code,reason:x.reason};
 });
}
