import {longitudTexto} from '../../../../../shared/captura-textos.mjs';
import {faltantesBarraCaptura} from '../../../../../shared/captura-barras.mjs';
// Tipo del trabajo original que repite cada trabajo de la propuesta.
export function categoriaRepeticionCaptura(metadata,proposal,clientWorkKey){const id=proposal?.work_mappings?.find(m=>m.client_work_key===clientWorkKey)?.original_work_id;return metadata?.source?.works?.find(w=>w.work_id===id)?.category??null;}
export function propuestaRepeticionOrden({metadata,selectedWorkIds,uuid=()=>crypto.randomUUID()}){
 if(!metadata?.can_create||!selectedWorkIds.length||new Set(selectedWorkIds).size!==selectedWorkIds.length||selectedWorkIds.some(id=>!metadata.eligible_work_ids.includes(id)))return{error:'Selecciona trabajos entregados que estén disponibles para repetir.'};
 const source=metadata.source,mappings=[],works=[];
 for(const id of selectedWorkIds){const original=source.works.find(w=>w.work_id===id);if(!original)return{error:'El trabajo original ya no está disponible.'};const key=uuid();mappings.push({original_work_id:id,client_work_key:key});works.push({client_work_key:key,catalog_item_id:original.catalog_item_id,catalog_item_version:original.catalog_item_version,quantity:original.quantity,description:original.description,instructions:original.instructions,urgent:false,...(original.category==='barras'&&original.shade?{shade:structuredClone(original.shade)}:{}),planned_proofs:(original.planned_proofs??[]).filter(p=>!['cancelada','cerrada_por_cancelacion'].includes(p.state)).map(p=>p.kind==='catalogo'?{kind:'catalogo',proof_code:p.proof_code,plan_order:p.plan_order}:{kind:'otro',other_text:p.other_text,plan_order:p.plan_order}),requested_due_date:null,lines:structuredClone(original.lines).map(line=>({...line,line_key:uuid()}))});}
 return{capture:{contract_version:'2',context_id:metadata.context_id,customer_id:source.customer_id,header:{patient_reference:source.header.patient_reference,requesting_dentist_id:source.header.requesting_dentist_id,dentition:source.header.dentition,received_at:null,requested_due_date:null,instructions:source.header.instructions},sent_items:(source.sent_items??[]).map(s=>s.kind==='catalogo'?{kind:'catalogo',item_code:s.item_code}:{kind:'otro',other_text:s.other_text}),tooth_states:structuredClone(source.tooth_states),works},work_mappings:mappings};
}
export function cuerpoRepeticionOrden({metadata,proposal,reasonCode,reasonText=''}){
 const reason=metadata.reasons.find(r=>r.code===reasonCode&&r.configured);if(!reason)return{error:'Selecciona un motivo con trato de cobro configurado.'};
 const text=reasonText.trim();if(longitudTexto(text)>500)return{error:'El texto del motivo admite hasta 500 caracteres.'};
 if(!proposal?.capture?.works?.length)return{error:'Prepara los trabajos que quiere repetir.'};
 const patient=proposal.capture.header.patient_reference.trim();if(!patient||longitudTexto(patient)>300)return{error:'La referencia del paciente admite de 1 a 300 caracteres.'};
 for(const work of proposal.capture.works)if(!/^(?:0|[1-9][0-9]*)(?:\.[0-9]+)?$/.test(work.quantity)||!/[1-9]/.test(work.quantity))return{error:'La cantidad de conjuntos debe ser un decimal positivo.'};
 // BAR-11: la barra repetida sale con sistema, conexión y pilar del implante de cada implante, y con color.
 const faltan=faltantesBarraCaptura({works:proposal.capture.works.map(w=>({...w,category:categoriaRepeticionCaptura(metadata,proposal,w.client_work_key)})),tooth_states:proposal.capture.tooth_states??[]});
 if(faltan.length)return{error:faltan.map(f=>f.mensaje).join(' ')};
 const capture={...proposal.capture,sent_items:proposal.capture.sent_items.map(s=>s.kind==='catalogo'?{kind:'catalogo',item_code:s.item_code}:{kind:'otro',other_text:s.other_text}),works:proposal.capture.works.map(w=>({...w,planned_proofs:(w.planned_proofs??[]).map((p,i)=>p.kind==='catalogo'?{kind:'catalogo',proof_code:p.proof_code,plan_order:i+1}:{kind:'otro',other_text:p.other_text,plan_order:i+1})}))};
 return{capture,original_order_revision:metadata.source.revision,reason_code:reason.code,reason_text:text||null,nonconformity_id:null,rework_id:null,work_mappings:proposal.work_mappings};
}

export function diferenciasRepeticionOrden({metadata,proposal}){
 if(!proposal)return[];const changes=[],source=metadata.source;
 for(const[field,label]of[['patient_reference','Referencia del paciente'],['requesting_dentist_id','Dentista solicitante'],['instructions','Instrucciones de la orden'],['dentition','Dentición']])if(proposal.capture.header[field]!==source.header[field])changes.push(label);
 if(proposal.capture.header.requested_due_date)changes.push('Fecha deseada nueva');
 if(JSON.stringify(proposal.capture.tooth_states)!==JSON.stringify(source.tooth_states))changes.push('Estado de la boca');
 for(const map of proposal.work_mappings){const old=source.works.find(w=>w.work_id===map.original_work_id),next=proposal.capture.works.find(w=>w.client_work_key===map.client_work_key);if(!old||!next)continue;for(const[field,label]of[['quantity','Conjuntos de producción'],['description','Descripción'],['instructions','Instrucciones del trabajo']])if(next[field]!==old[field])changes.push(label+' · '+(old.description||old.category));const strip=lines=>lines.map(({line_key,...line})=>line);if(JSON.stringify(strip(old.lines))!==JSON.stringify(strip(next.lines)))changes.push('Líneas clínicas · '+(old.description||old.category));}const elements=items=>items.map(s=>s.kind==='catalogo'?{kind:'catalogo',item_code:s.item_code}:{kind:'otro',other_text:s.other_text});if(JSON.stringify(elements(proposal.capture.sent_items??[]))!==JSON.stringify(elements(source.sent_items??[])))changes.push('Elementos enviados');for(const map of proposal.work_mappings){const old=source.works.find(w=>w.work_id===map.original_work_id),next=proposal.capture.works.find(w=>w.client_work_key===map.client_work_key);const plans=ps=>(ps??[]).filter(p=>!['cancelada','cerrada_por_cancelacion'].includes(p.state)).map(p=>p.kind==='catalogo'?{kind:p.kind,proof_code:p.proof_code}:{kind:p.kind,other_text:p.other_text});if(JSON.stringify(plans(old?.planned_proofs))!==JSON.stringify(plans(next?.planned_proofs)))changes.push('Plan de pruebas · '+(old?.description||old?.category));}return changes;
}

// R-204 / DEC-CAP-48: claves de los campos editables que difieren de la original, para marcarlos junto al campo.
// Encabezado: 'header:{campo}'; trabajo: '{client_work_key}:{campo}'. Compara contra la propuesta ya editada.
export function camposDifierenRepeticionOrden({metadata,proposal}){
 const keys=new Set();if(!proposal)return keys;const source=metadata.source;
 for(const field of['patient_reference','requesting_dentist_id','instructions'])if(proposal.capture.header[field]!==source.header[field])keys.add('header:'+field);
 if(proposal.capture.header.requested_due_date)keys.add('header:requested_due_date');
 if(proposal.capture.header.received_at)keys.add('header:received_at');
 for(const map of proposal.work_mappings){const old=source.works.find(w=>w.work_id===map.original_work_id),next=proposal.capture.works.find(w=>w.client_work_key===map.client_work_key);if(!old||!next)continue;
  for(const field of['quantity','description','instructions'])if(next[field]!==old[field])keys.add(map.client_work_key+':'+field);}
 return keys;
}
export const MARCA_DIFIERE_REPETICION='Difiere de la original';
