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
// BAR-18 a BAR-20 (laboratorio 2026-12-17; David, 2026-12-18: aviso y bloqueo al aceptar): un trabajo de Implante con 4
// implantes o más es barra, aunque haya dientes naturales. Al capturarlo se avisa; la orden no se acepta mientras ese
// trabajo no se cambie por uno de Barras, y al cambiarlo el laboratorio se le avisa al dentista.
export const MINIMO_IMPLANTES_BARRA=4;
export const esTrabajoImplanteCaptura=w=>(w?.category??w?.selected_type)==='implante';
export function implantesQueSonBarraCaptura({works=[],tooth_states=[]}={}){
 return works.flatMap((w,i)=>{const implantes=implantesTrabajoCaptura(w,tooth_states).length;return esTrabajoImplanteCaptura(w)&&implantes>=MINIMO_IMPLANTES_BARRA?[{trabajo:i+1,implantes,work_id:w.work_id??w.id??null}]:[];});
}
export const avisoImplantesBarraCaptura=({trabajo,implantes},{laboratorio=false}={})=>`Trabajo ${trabajo}: lleva ${implantes} implantes. Con 4 implantes o más es barra; ${laboratorio?'cámbialo por un trabajo de Barras antes de aceptar la orden':'el laboratorio lo cambiará por un trabajo de Barras y te avisará'}.`;
export const bloqueoImplantesBarraCaptura=({trabajo,implantes})=>`Trabajo ${trabajo}: lleva ${implantes} implantes. Con 4 implantes o más es barra: agrega el trabajo de Barras y retira este antes de aceptar.`;
// Después de enviar, el tipo de un trabajo no cambia (TIPO_NO_EDITABLE): el laboratorio agrega el trabajo de Barras y retira
// el de Implante. Al retirarlo, si era de 4 implantes o más y la orden ya tiene una barra vigente, se le avisa al dentista.
// Devuelve el número del trabajo retirado o null.
export function implanteRetiradoPorBarraCaptura(order,workId){
 const f=implantesQueSonBarraCaptura(order).find(x=>x.work_id===workId);
 return f&&(order?.works??[]).some(w=>w.work_id!==workId&&esTrabajoBarraCaptura(w))?f.trabajo:null;
}
