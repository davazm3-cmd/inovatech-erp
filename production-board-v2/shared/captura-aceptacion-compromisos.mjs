export function compromisosActualizacion({works,headerRequestedDate,previousRows,adminRows,provided=[]}){
 const explicit=new Map(provided.map(x=>[x.work_id,x]));
 if(explicit.size!==provided.length||provided.some(x=>!works.some(w=>w.work_id===x.work_id)))throw new Error('COMPROMISOS_INCOMPLETOS');
 return works.map(w=>{
  if(explicit.has(w.work_id))return explicit.get(w.work_id);
  const old=previousRows.find(r=>r.work_id===w.work_id),admin=adminRows.find(r=>r.work_id===w.work_id);
  const requested=w.requested_due_date??headerRequestedDate??null;
  if(!old||old.requested_due_date!==requested||!admin?.committed_due_date||old.committed_due_date!==admin.committed_due_date)throw new Error('COMPROMISOS_INCOMPLETOS');
  return {work_id:w.work_id,committed_due_date:admin.committed_due_date,requested_due_date_response:old.requested_due_date_response,reason_code:admin.reason_code??null,reason:admin.reason??null};
 });
}
