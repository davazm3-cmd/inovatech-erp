// Datos de la orden de una barra (BAR-11, laboratorio 2026-11-27; propuesta aprobada por David el 2026-12-06).
// En un trabajo de Barras, cada implante que toca debe llevar sistema (marca), conexión, y altura y diámetro del pilar;
// el código de referencia del pilar es opcional. El color del colorímetro también es obligatorio. Se exige al enviar
// (portal), al registrar (laboratorio) y al aceptar; el borrador se guarda incompleto. Las dudas del dentista no bloquean.
// Una sola fuente para el formulario, la API y la aceptación.
export const LIMITE_DUDAS_BARRA=500;
export const LIMITE_REFERENCIA_PILAR=100;
const lleno=v=>typeof v==='string'&&v.trim()!=='';
const lista=xs=>xs.length<2?xs.join(''):`${xs.slice(0,-1).join(', ')} y ${xs.at(-1)}`;
export const esTrabajoBarraCaptura=w=>(w?.category??w?.selected_type)==='barras';
export function colorCompletoCaptura(shade){
 if(!shade)return false;
 if(shade.other!==undefined)return lleno(shade.other);
 return Boolean(shade.guide)&&lleno(shade.tone);
}
// Implantes que toca el trabajo, en orden de diente.
export function implantesTrabajoCaptura(work,toothStates=[]){
 const implantes=new Map(toothStates.filter(s=>s.state==='implante').map(s=>[s.tooth,s]));
 const dientes=[...new Set((work?.lines??[]).flatMap(l=>(l.teeth??[]).map(t=>t.tooth)))].filter(t=>implantes.has(t)).sort((a,b)=>a-b);
 return dientes.map(t=>implantes.get(t));
}
export function faltantesBarraCaptura({works=[],tooth_states=[]}={}){
 const faltan=[];
 works.forEach((w,i)=>{
  if(!esTrabajoBarraCaptura(w))return;
  const n=i+1;
  for(const s of implantesTrabajoCaptura(w,tooth_states)){
   const f=[];
   if(!s.implant_system_code)f.push('el sistema');
   if(!s.implant_connection_code)f.push('la conexión');
   if(!lleno(s.abutment_height))f.push('la altura del pilar del implante');
   if(!lleno(s.abutment_diameter))f.push('el diámetro del pilar del implante');
   if(f.length)faltan.push({codigo:'DATOS_BARRA_INCOMPLETOS',trabajo:n,diente:s.tooth,mensaje:`Trabajo ${n} · implante ${s.tooth}: falta ${lista(f)}.`});
  }
  if(!colorCompletoCaptura(w.shade))faltan.push({codigo:'DATOS_BARRA_INCOMPLETOS',trabajo:n,mensaje:`Trabajo ${n}: elige el color en el colorímetro.`});
 });
 return faltan;
}
