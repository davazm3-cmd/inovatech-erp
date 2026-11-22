import {variants,upper,lower,guides,components} from './dental-catalog.mjs';
export const dentalVariant = schema => /^dental-v1\/(bridge|total|mixed)$/.exec(schema||'')?.[1] || null;
export const dentalCategory = variant => variant==='total'?'removible':'fija';
export function emptyDental(variant) {
 return {variant,arch:variant==='total'?'upper':'lower',colors:{work:{guide:'',tone:''},substrate:{guide:'',tone:''},gum:{guide:'',tone:''}},positions:[]};
}
export function newPosition(tooth,variant) {
 const removable=variant==='total';
 return {tooth,absent:null,support:removable?'none':'natural',role:removable?'removable':variant==='bridge'?'abutment':'crown',treatments:[],material:'',component:'',confirmed:false};
}
export function dentalErrors(d) {
 const v=variants[d?.variant]; if(!v)return ['Variante dental desconocida.'];
 const errors=[]; const arc=d.arch==='upper'?upper:d.arch==='lower'?lower:[];
 if(!arc.length || d.variant==='total'&&d.arch!=='upper')errors.push('Arcada incompatible con la variante.');
 if(!Array.isArray(d.positions)||d.positions.length>16)return [...errors,'Posiciones inválidas.'];
 if(new Set(d.positions.map(p=>p.tooth)).size!==d.positions.length)errors.push('No repitas una posición dentro del trabajo.');
 for(const p of d.positions){
  if(!arc.includes(p.tooth))errors.push(`Posición ${p.tooth} fuera de la arcada.`);
  const roleSupport=['crown','abutment'].includes(p.role)?['natural','implant'].includes(p.support):p.support==='none';
  if(!v.supports.includes(p.support)||!v.functions.includes(p.role)||!roleSupport||p.absent===true&&p.support==='natural')errors.push(`Posición ${p.tooth}: soporte, función o ausencia incompatibles.`);
  if(p.material&&!v.materials.includes(p.material))errors.push(`Posición ${p.tooth}: material incompatible.`);
  if(!Array.isArray(p.treatments)||new Set(p.treatments).size!==p.treatments.length||p.treatments.some(id=>!v.treatments.some(t=>t.id===id&&t.functions.includes(p.role))))errors.push(`Posición ${p.tooth}: tratamiento incompatible.`);
  if(p.component&&!components.some(c=>c.id===p.component))errors.push(`Posición ${p.tooth}: componente desconocido.`);
 }
 for(const use of ['work','substrate','gum']){
  const c=d.colors?.[use];if(!c){errors.push(`Color ${use} inválido.`);continue;}
  if(!c.guide&&!c.tone)continue;
  const g=guides.find(g=>g.id===c.guide&&g.use===use&&(!g.family||g.family===v.family));
  if(!g||c.tone&&!g.tones.includes(c.tone))errors.push(`Selecciona una guía y tono compatibles para ${use}.`);
  if(use==='gum'&&d.variant!=='total')errors.push('La encía de este ensayo se define solo en la variante total.');
 }
 return errors;
}
