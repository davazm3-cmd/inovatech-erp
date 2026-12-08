import {z} from 'zod';
import {ApiError} from './security.js';
import {mensajeLimiteCaptura,longitudTexto} from '../../../shared/captura-textos.mjs';
import {mensajeFechaConHora,traeHoraFechaCaptura} from '../../../shared/captura-fechas.mjs';
import {listaConY,ordenTextoDientes} from '../../../shared/captura-formato.mjs';

// SPEC R218: proyección cerrada para error inmediato, rechazo terminal y replay.
// Nunca copiar cuerpo, issue.input ni mensajes de Zod que puedan incluir valores.
const code=z.string().regex(/^[A-Z][A-Z0-9_]{0,63}$/);
const problem=z.object({campo:z.string().max(300),codigo:code,mensaje:z.string().max(1200),
 maximo:z.number().int().nonnegative().optional(),actual:z.number().int().nonnegative().optional(),dientes:z.array(z.number().int().min(11).max(85)).max(64).optional()});
// V-101 (R-39): cambiar la dentición deja dientes fuera. 422, con el texto literal de la SPEC y la lista de dientes.
export function errorDientesFueraAlCambiarDenticion(nueva,dientes){
 const lista=ordenTextoDientes(new Set(dientes)),mensaje=`Con la dentición ${nueva} quedan fuera los dientes ${listaConY(lista)}. Quítalos de sus líneas antes de cambiarla.`;
 const error=new ApiError(422,'DIENTES_FUERA_AL_CAMBIAR_DENTICION',mensaje);
 Object.assign(error,{field_errors:[{campo:'header.dentition',codigo:'DIENTES_FUERA_AL_CAMBIAR_DENTICION',mensaje,dientes:lista}],work_errors:[]});
 return error;
}
const duplicateWork=z.object({category:z.string(),teeth:z.array(z.number().int()),concepts:z.array(z.string().uuid()),arches:z.array(z.string()),concept_labels:z.array(z.string()).optional()});
const duplicate=z.object({visible:z.array(z.object({order_id:z.string().uuid().optional(),can_repeat:z.boolean().optional(),works:z.array(duplicateWork),folio:z.string().nullable(),date:z.union([z.string(),z.date()]),date_label:z.string().optional(),state:z.string(),captured_by_name:z.string().nullable().optional(),channel:z.string().nullable().optional(),patient_reference:z.string().optional()})),outside_scope:z.boolean(),window:z.object({valor:z.number().int().positive(),unidad:z.enum(['horas','dias_calendario','dias_habiles'])})});
const decimal=z.string().regex(/^-?[0-9]+\.[0-9]{2}$/).nullable();
const quoteChanges=z.object({previous_total:decimal,current_total:decimal,pending_count:z.number().int().nonnegative(),
 lines:z.array(z.object({line_key:z.string().max(300),previous_amount:decimal,current_amount:decimal,previous_unit_price:decimal,current_unit_price:decimal}))});
const quoteChangesAceptacion=z.object({previous_quote_revision:z.string().regex(/^[1-9][0-9]{0,17}$/),current_quote_revision:z.string().regex(/^[1-9][0-9]{0,17}$/),current_total:decimal});
const details=z.object({quote_changes:z.union([quoteChanges,quoteChangesAceptacion]).optional(),duplicate:duplicate.optional(),acceptance_errors:z.array(z.object({code:code,message:z.string().max(1200)})).optional(),subcode:code.optional(),field_errors:z.array(problem).optional(),
 work_errors:z.array(problem.extend({trabajo:z.number().int().positive(),diente:z.number().int().min(11).max(85).optional(),linea:z.number().int().positive().optional(),aviso:z.enum(['V-107','V-108','V-109']).optional(),work_key:z.string().uuid().optional(),line_key:z.string().uuid().optional()})).optional(),
 current_revision:z.string().regex(/^[1-9][0-9]{0,17}$/).optional()});
export function detallesRechazo(value){const r=details.safeParse(value??{});return r.success?r.data:{};}
export function proyectarRechazo(result,{message=true}={}){
 const out={code:String(result.code),operation_id:typeof result.operation_id==='string'?result.operation_id:null};
 if(message)out.message=typeof result.message==='string'?result.message:String(result.code);
 return {...out,...detallesRechazo(result)};
}
const segment=/^[A-Za-z_][A-Za-z0-9_]{0,63}$/;
function pathName(path){return path.map((p,i)=>typeof p==='number'?`[${p}]`:typeof p==='string'&&segment.test(p)?(i?'.':'')+p:(i?'.':'')+'…').join('');}
function valueAt(value,path){for(const p of path){if(value===null||typeof value!=='object')return undefined;value=value[p];}return value;}
export function problemasCaptura(issues,value){
 const fields=[],works=[];
 for(const issue of issues){
  const paths=issue.code==='unrecognized_keys'?(issue.keys??[]).map(k=>[...(issue.path??[]),k]):[issue.path??[]];
  for(const path of paths){
   const campo=pathName(path)||'solicitud',received=valueAt(value,path);
   const limite=issue.code==='too_big'&&issue.origin==='string'
    ? issue.mensaje_limite??mensajeLimiteCaptura(path,received)??(issue.message==='texto demasiado largo'
      ? `El campo «${campo}» admite hasta ${issue.maximum} caracteres; lleva ${longitudTexto(received)}. Acórtalo para guardar.`:null)
    :null;
   let codigo,mensaje;
   if(limite){codigo='TEXTO_DEMASIADO_LARGO';mensaje=limite;}
   else if(issue.code==='unrecognized_keys'){codigo='CAMPO_NO_PERMITIDO';mensaje=`La solicitud trae un dato que este formulario no captura: ${campo}.`;}
   else if(issue.code==='invalid_type'&&received===undefined||issue.code==='too_small'&&issue.origin==='string'){
    codigo='CAMPO_OBLIGATORIO';mensaje=`${campo} es obligatorio.`;
   }else if(traeHoraFechaCaptura(received)&&['requested_due_date','committed_due_date'].includes(path.at(-1))){
    // V-328: la fecha deseada y la fecha compromiso llevan solo el día.
    codigo='FORMATO_INVALIDO';mensaje=mensajeFechaConHora(path.at(-1)==='requested_due_date'?'fecha deseada':'fecha compromiso');
   }else{codigo='FORMATO_INVALIDO';mensaje=`${campo} no tiene un formato válido: revisa el dato indicado.`;}
   const item={campo,codigo,mensaje,...(limite?{maximo:Number(issue.maximum),actual:longitudTexto(received)}:{})};
   if(path[0]==='works'&&Number.isInteger(path[1]))works.push({...item,trabajo:path[1]+1});else fields.push(item);
  }
 }
 return {field_errors:fields,work_errors:works};
}
export function parseCaptura(schema,value){
 const result=schema.safeParse(value);if(result.success)return result.data;
 const problems=problemasCaptura(result.error.issues,value);
 const n=problems.field_errors.length+problems.work_errors.length;
 const error=new ApiError(400,'DATOS_INVALIDOS',`Revisa los datos marcados: hay ${n} problema(s).`);
 Object.assign(error,problems);throw error;
}
