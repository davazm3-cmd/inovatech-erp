import{fdiValido}from'./captura-odontograma.mjs';
import {longitudTexto,mensajeMotivoLargo} from './captura-textos.mjs';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const key=(aviso,o)=>JSON.stringify([aviso,o.work_key,o.line_key,o.tooth]);
const text=s=>typeof s==='string'?s.trim():'';
export function avisosConMotivoCaptura(body){
 const states=new Map(body.tooth_states.map(s=>[s.tooth,s.state])),out=[];
 for(const[wi,w]of body.works.entries())for(const[li,l]of w.lines.entries())for(const t of l.teeth){
  if(!fdiValido(t.tooth)||body.header?.dentition==='adulta'&&t.tooth>50||body.header?.dentition==='infantil'&&t.tooth<50)continue;
  const state=states.get(t.tooth)??'normal';let aviso,mensaje;
  if(state==='normal'&&t.role==='pontico'){aviso='V-107';mensaje=`El diente ${t.tooth} está presente y lo marcó como póntico. ¿Se extraerá? Escriba el motivo.`;}
  if(state==='normal'&&t.role==='diente_repuesto'){aviso='V-108';mensaje=`El diente ${t.tooth} está presente y lo marcó para reponer. ¿Se extraerá o es una sobredentadura sobre raíz? Escriba el motivo.`;}
  if(state==='implante'&&t.role==='pontico'){aviso='V-109';mensaje=`El diente ${t.tooth} tiene implante y lo marcó como póntico. ¿Es un implante dormido o en cicatrización? Escriba el motivo.`;}
  if(aviso)out.push({aviso,objetivo:{work_key:w.client_work_key,line_key:l.line_key,tooth:t.tooth},mensaje,trabajo:wi+1,linea:l.line_no,line_index:li,mark_text:t.mark_text??null});
 }return out;
}
export function resolverMotivosCaptura(body){
 const normalized=structuredClone(body),anomalies=avisosConMotivoCaptura(normalized),known=new Map(anomalies.map(a=>[key(a.aviso,a.objetivo),a])),supplied=new Map(),field_errors=[],work_errors=[],motivos=[];
 for(const[i,m]of(normalized.motivos??[]).entries()){
  const valid=m&&['V-107','V-108','V-109'].includes(m.aviso)&&m.objetivo&&uuid.test(m.objetivo.work_key)&&uuid.test(m.objetivo.line_key)&&Number.isInteger(m.objetivo.tooth);
  const k=valid?key(m.aviso,m.objetivo):null;
  if(!k||!known.has(k)){field_errors.push({campo:`motivos[${i}].objetivo`,codigo:'MOTIVO_NO_APLICA',mensaje:'El motivo no corresponde a un aviso con motivo vigente en esta captura.'});continue;}
  if(supplied.has(k)){field_errors.push({campo:`motivos[${i}].objetivo`,codigo:'MOTIVO_DUPLICADO',mensaje:'El mismo aviso y objetivo no puede tener dos motivos.'});continue;}
  supplied.set(k,m);
 }
 for(const a of anomalies){const k=key(a.aviso,a.objetivo),provided=supplied.get(k),legacy=text(a.mark_text),reason=provided?text(provided.motivo):legacy;
  const base={campo:`works[${a.trabajo-1}].lines[${a.line_index}].teeth`,trabajo:a.trabajo,linea:a.linea,diente:a.objetivo.tooth,aviso:a.aviso,work_key:a.objetivo.work_key,line_key:a.objetivo.line_key};
  if(!reason){work_errors.push({...base,codigo:'AVISO_SIN_MOTIVO',mensaje:a.mensaje});continue;}
  if(longitudTexto(reason)>500){work_errors.push({...base,codigo:'TEXTO_DEMASIADO_LARGO',mensaje:mensajeMotivoLargo(longitudTexto(reason)),maximo:500,actual:longitudTexto(reason)});continue;}
  if(provided&&legacy&&legacy!==reason){work_errors.push({...base,codigo:'MOTIVO_CONFLICTO',mensaje:'El motivo del aviso y la marca del diente deben coincidir; revise ambos antes de guardar.'});continue;}
  const w=normalized.works.find(w=>w.client_work_key===a.objetivo.work_key),line=w.lines.find(l=>l.line_key===a.objetivo.line_key),tooth=line.teeth.find(t=>t.tooth===a.objetivo.tooth);tooth.mark_text=reason;
  motivos.push({aviso:a.aviso,objetivo:a.objetivo,motivo:reason,trabajo:a.trabajo,linea:a.linea,mensaje:a.mensaje});
 }
 return{body:normalized,field_errors,work_errors,motivos,warnings:motivos.map(m=>({code:m.aviso,tipo:'aviso_con_motivo',mensaje:m.mensaje,trabajo:m.trabajo,linea:m.linea,diente:m.objetivo.tooth}))};
}
