import {ApiError} from '../security.js';
import {problemasCaptura} from '../captura-errors.js';
import {proyeccionClinicaCaptura} from './captura-ordenes-contrato.js';
import {cargarCatalogoOdontograma,validarCapturaOdontograma} from './captura-odontograma.js';
import {normalizarDeduccionesCaptura,leerAvisoUnilateral} from './captura-deducciones.js';
import {exigirTiposConConceptosActivos} from './captura-declaraciones.js';
// Caller must authorize real context/customer/dentist before this read-only collector.
// Return only the FULL strict schema result. A clinical projection is never writable.
export async function validarSolicitudCaptura(c,config,schema,raw){
 await exigirTiposConConceptosActivos(c,config,raw); // V-078
 const parsed=schema.safeParse(raw),syntax=parsed.success?{field_errors:[],work_errors:[]}:problemasCaptura(parsed.error.issues,raw);
 // Valid strict requests keep the existing dedicated R219 / motive pipeline.
 if(parsed.success)return parsed.data;
 const projected=proyeccionClinicaCaptura.safeParse(raw);const clinical=[];
 if(projected.success){
  const v=projected.data,graph={dentition:v.header.dentition,tooth_states:v.tooth_states,works:v.works.map(w=>({id:w.client_work_key,revision:'1',...(w.selected_type?{selected_type:w.selected_type}:{}),catalog_item_id:w.catalog_item_id,catalog_item_version:w.catalog_item_version,lines:w.lines}))};
  const catalog=await cargarCatalogoOdontograma(c,config,graph),deductions=await normalizarDeduccionesCaptura(c,config,graph,catalog,{avisoUnilateral:await leerAvisoUnilateral(c,config)});
  clinical.push(...deductions.errors);
  if(!deductions.errors.length)clinical.push(...validarCapturaOdontograma(deductions.captura,catalog).errors);
 }
 const problems={field_errors:[...syntax.field_errors],work_errors:[...syntax.work_errors]};
 for(const e of clinical){
  const lineIndex=e.trabajo&&e.linea?raw.works?.[e.trabajo-1]?.lines?.findIndex(l=>l.line_no===e.linea):-1;
  const campo=e.trabajo?`works[${e.trabajo-1}].lines${lineIndex>=0?`[${lineIndex}]`:''}`:'tooth_states';
  const p={campo,codigo:e.codigo,mensaje:e.mensaje};
  if(e.trabajo)problems.work_errors.push({...p,trabajo:e.trabajo,...(e.linea?{linea:e.linea}:{}),...(e.diente?{diente:e.diente}:{})});else problems.field_errors.push({...p});
 }
 const n=problems.field_errors.length+problems.work_errors.length;
 if(n){
  const first=clinical[0],status=parsed.success?(first?.codigo==='CONFIGURACION_PENDIENTE'?409:422):400;
  const error=new ApiError(status,parsed.success?first.codigo:'DATOS_INVALIDOS',`Revise los datos marcados: hay ${n} problema(s).`);
  Object.assign(error,problems);if(!parsed.success&&[...syntax.field_errors,...syntax.work_errors].some(x=>x.codigo==='TEXTO_DEMASIADO_LARGO'))error.subcode='TEXTO_DEMASIADO_LARGO';throw error;
 }
 return parsed.data;
}

export function rechazarProblemasClinicosCaptura(errors){
 if(!errors.length)return;const first=errors[0],error=new ApiError(first.codigo==='CONFIGURACION_PENDIENTE'?409:422,first.codigo,first.mensaje),field_errors=[],work_errors=[];
 for(const e of errors){const p={campo:e.trabajo?`works[${e.trabajo-1}].lines`:'tooth_states',codigo:e.codigo,mensaje:e.mensaje};if(e.trabajo)work_errors.push({...p,trabajo:e.trabajo,...(e.linea?{linea:e.linea}:{}),...(e.diente?{diente:e.diente}:{})});else field_errors.push(p);}
 Object.assign(error,{field_errors,work_errors});throw error;
}
