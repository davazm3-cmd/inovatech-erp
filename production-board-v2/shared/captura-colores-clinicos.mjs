import {longitudTexto} from './captura-textos.mjs';
// R47, R58: vocabulario colors/work/substrate/gum y guide/tone ya existente en dental-contract.js.
// Versión nueva explícita del concepto; ningún catálogo ni tono se elige por fábrica.
export const ESQUEMA_COLORES_CAPTURA='captura-colores-v1';
const uses=['work','substrate','gum'];
const object=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
export function validarDetallesColoresCaptura(details={}){
 const errors=[];if(!object(details))return['El detalle clínico debe ser un objeto.'];
 if(Object.keys(details).some(k=>k!=='colors'))errors.push('El detalle clínico no admite campos desconocidos.');
 if(details.colors!==undefined){if(!object(details.colors))errors.push('Los colores deben ser un objeto.');else{
  if(Object.keys(details.colors).some(k=>!uses.includes(k)))errors.push('Uso de color desconocido.');
  for(const use of uses){const v=details.colors[use];if(v===undefined)continue;
   if(!object(v)||(v.other!==undefined?Object.keys(v).some(k=>k!=='other')||typeof v.other!=='string'||!v.other.trim()||longitudTexto(v.other)>100:Object.keys(v).some(k=>!['guide','tone','guide_revision'].includes(k))||typeof v.guide!=='string'||typeof v.tone!=='string'||!v.guide.trim()||!v.tone.trim()||v.guide.trim().length>80||v.tone.trim().length>40||v.guide_revision!==undefined&&(typeof v.guide_revision!=='string'||!(/^[1-9][0-9]*$/).test(v.guide_revision))))errors.push(`Color ${use} inválido.`);
  }
 }}return errors;
}
export function proyectarDetallesColoresCaptura(details={}){
 if(validarDetallesColoresCaptura(details).length)return{};
 if(details.colors===undefined)return{};
 return{colors:Object.fromEntries(uses.filter(k=>details.colors[k]!==undefined).map(k=>[k,details.colors[k].other!==undefined?{other:details.colors[k].other.trim()}:{guide:details.colors[k].guide.trim(),tone:details.colors[k].tone.trim(),...(details.colors[k].guide_revision?{guide_revision:details.colors[k].guide_revision}:{})}]))};
}
export function validarDetallesPorEsquemaCaptura(schema,details={}){
 const errors=validarDetallesColoresCaptura(details);if(errors.length)return errors;
 if(schema!==ESQUEMA_COLORES_CAPTURA&&Object.keys(details).length)return['El concepto no declara el esquema de colores clínicos de captura.'];return[];
}
export const etiquetasColoresCaptura={work:'Color del trabajo',substrate:'Color del sustrato',gum:'Color de la encía'};
export function coloresClinicosTexto(details={}){const d=proyectarDetallesColoresCaptura(details);return uses.filter(k=>d.colors?.[k]).map(k=>({label:etiquetasColoresCaptura[k],value:d.colors[k].other??([d.colors[k].guide,d.colors[k].tone].filter(Boolean).join(' · ')||'Sin especificar')}));}
