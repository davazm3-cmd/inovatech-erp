import {mismoContenidoCotizable} from '../../../../../shared/captura-contenido-cotizable.mjs';
import {datosClinicosValidos,ordenBoca} from '../../../../../shared/captura-odontograma.mjs';
import {longitudTexto} from '../../../../../shared/captura-textos.mjs';

export function cambiarLineaClinica(lines,lineKey,fn){
 const next=structuredClone(lines);
 const line=next.find(l=>l.line_key===lineKey);
 if(line)fn(line);
 return next;
}
export function cambiarDienteClinico(lines,lineKey,tooth,fn){return cambiarLineaClinica(lines,lineKey,line=>{
 const target=line.teeth.find(t=>t.tooth===tooth);
 if(target)fn(target);
});}
export function paresConectoresClinicos(line){const teeth=ordenBoca(line.teeth.map(t=>t.tooth));return teeth.slice(1).map((tooth,i)=>({tooth_a:teeth[i],tooth_b:tooth}));}
export function erroresLineasCambioProductivo(work,lines,catalog){
 const errors=[];
 if(!mismoContenidoCotizable(work,{...work,lines}))errors.push('El cambio altera concepto, dientes, papel, material, cantidad o arcada cotizada.');
 for(const line of lines){
  const meta=catalog.get(`${line.catalog_item_id}/${line.catalog_item_version}`);
  if(meta&&!datosClinicosValidos(line.clinical_data??{},meta))errors.push(`Línea ${line.line_no}: revise los datos clínicos del concepto.`);
  const pairs=new Set(paresConectoresClinicos(line).map(p=>`${p.tooth_a}/${p.tooth_b}`));
  if((line.connectors??[]).some(p=>!pairs.has(`${p.tooth_a}/${p.tooth_b}`)))errors.push(`Línea ${line.line_no}: un conector debe unir dientes vecinos.`);
  for(const tooth of line.teeth??[]){
   if(tooth.mark_text!=null&&(!tooth.mark_text.trim()||longitudTexto(tooth.mark_text)>500))errors.push(`Diente ${tooth.tooth}: el motivo debe tener de 1 a 500 caracteres.`);
   if(tooth.tooth_mark==='otro'&&!tooth.mark_text?.trim())errors.push(`Diente ${tooth.tooth}: escriba el motivo de la marca Otro.`);
   if(tooth.shade_other!=null&&(!tooth.shade_other.trim()||longitudTexto(tooth.shade_other)>100))errors.push(`Diente ${tooth.tooth}: Otro color debe tener de 1 a 100 caracteres.`);
  }
 }
 return errors;
}
