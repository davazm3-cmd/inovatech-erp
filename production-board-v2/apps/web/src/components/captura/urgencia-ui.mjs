import {textoQuitarUrgencia} from '../../../../../shared/captura-textos-cotizacion.mjs';
import {numeroCaptura} from './cotizacion-ui.mjs';
// V-320 (R-130, CA-130): antes de guardar, avisa que quitar la urgencia de un trabajo quita su recargo ya guardado.
// La pantalla no calcula dinero: el % sale de la cotización guardada (urgency_pct) y el texto es el literal de la SPEC.
// `trabajos` son los del formulario ({id|work_id, urgent}); `cotizacion` es el desglose guardado ({works:[{work_id,urgency_pct}]}).
export function avisosQuitarUrgenciaCaptura({trabajos,cotizacion}={}){
 const guardados=new Map((cotizacion?.works??[]).map(w=>[w.work_id,w.urgency_pct]));
 return (Array.isArray(trabajos)?trabajos:[]).flatMap((t,i)=>{
  if(t?.urgent!==false)return [];
  const pct=guardados.get(t.work_id??t.id);
  if(pct==null||pct==='')return [];
  const texto=numeroCaptura(pct);
  return texto===''?[]:[{trabajo:i+1,work_id:t.work_id??t.id,mensaje:textoQuitarUrgencia({n:i+1,pct:texto})}];
 });
}
