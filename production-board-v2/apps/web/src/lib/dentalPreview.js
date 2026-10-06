import {guides,variants,upper,lower,components,supports,functions} from '@/data/dentalPreview';

export function compatiblePosition(position,variant) {
 const roleOk=variants[variant].functions.includes(position.role);
 const supportOk=['crown','abutment'].includes(position.role)?['natural','implant'].includes(position.support):position.support==='none';
 return roleOk&&supportOk&&variants[variant].supports.includes(position.support)&&!(position.absent===true&&position.support==='natural');
}
export const hasSubstrate = p => p.support==='natural'&&['crown','abutment'].includes(p.role);
// Guía y tono se presentan por separado (H-O2-1): una guía guardada se muestra aunque falte el tono, sin completarlo.
// Referencias desconocidas (guía o tono que el catálogo vigente no reconoce) se señalan explícitamente.
export function colorLabel(color) {
 const guide=guides.find(g=>g.id===color?.guide);
 if(!guide&&color?.guide) return 'Sin indicar · catálogo anterior: requiere reselección';
 if(!guide) return 'Sin indicar';
 if(!color.tone) return `${guide.name} · Tono sin indicar`;
 return guide.tones.includes(color.tone)?`${guide.name} · ${color.tone}`:`${guide.name} · tono no reconocido: requiere reselección`;
}
export const absenceLabel = value => value===true?'Sí':value===false?'No':'Sin indicar';
// Closed projection shared with the one-off sample document; no persistence or print flow.
export function dentalSheet(order) {
 return {...order,works:order.works.map(w=>({...w,
  baseWork:colorLabel(w.colors.work),baseSubstrate:w.positions.some(hasSubstrate)?colorLabel(w.colors.substrate):'No aplica',
  gum:w.variant==='total'?`${colorLabel(w.colors.gum)} · trabajo / arcada superior`:'No aplica',
  positions:w.positions.map(p=>{const component=components.find(c=>c.id===p.component);return {
   tooth:p.tooth,absent:absenceLabel(p.absent),support:supports[p.support]||'Sin indicar',role:functions[p.role]||'Sin indicar',
   treatments:p.treatments.map(id=>variants[w.variant].treatments.find(t=>t.id===id)?.name||id).join(', ')||'Sin indicar',
   restoration:p.material||'Sin indicar',workColor:colorLabel(w.colors.work)+' · heredado del trabajo',
   substrate:hasSubstrate(p)?colorLabel(w.colors.substrate)+' · heredado del trabajo':'No aplica',
   gum:w.variant==='total'?colorLabel(w.colors.gum)+' · trabajo / arcada superior':'No aplica',
   component:p.support==='implant'?component?.name||'Sin indicar':'No aplica',
   supportMaterial:p.support==='implant'?component?.material||'Sin indicar':'No aplica',
  };}),
 }))};
}
export function bridgeSuggestion(work) {
 const sequence=work.arch==='upper'?upper:lower;
 const sorted=[...work.positions].sort((a,b)=>sequence.indexOf(a.tooth)-sequence.indexOf(b.tooth));
 return sorted.map((p,i)=>p.confirmed||p.support==='implant'?{...p,locked:true}:{...p,support:i===0||i===sorted.length-1?'natural':'none',role:i===0||i===sorted.length-1?'abutment':'pontic',locked:false});
}
