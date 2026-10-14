// Clinical declarations and explicit written reasons only. Never computes a billable size or manufactures a reason.
export function motivosClinicosCaptura(form){const states=new Map((form.tooth_states??[]).map(s=>[s.tooth,s.state]));const result=[];
 for(const work of form.works??[])for(const line of work.lines??[])for(const tooth of line.teeth??[]){const state=states.get(tooth.tooth)??'normal';const aviso=state==='normal'&&tooth.role==='pontico'?'V-107':state==='normal'&&tooth.role==='diente_repuesto'?'V-108':state==='implante'&&tooth.role==='pontico'?'V-109':null;const motivo=tooth.mark_text?.trim();if(aviso&&motivo)result.push({aviso,objetivo:{work_key:work.id,line_key:line.line_key,tooth:tooth.tooth},motivo});}return result;
}
export function tipoDeclaradoCaptura(work){return work.category;}
