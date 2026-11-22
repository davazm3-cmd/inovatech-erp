import {z} from 'zod';
import {validateWorkDetails} from './dental-contract.js';
import {ApiError} from './security.js';
import {longitudTexto,mensajeLimiteCaptura,mensajeMotivoLargo} from '../../../shared/captura-textos.mjs';
import {TIPOS_CAPTURA} from '../../../shared/captura-catalogo.mjs';
export const uuid=z.uuid();
const version=z.string().regex(/^[1-9][0-9]*$/).max(18);
const text=z.string().trim().max(10000).nullable().optional().default(null);
// Zod 4.4.3 mide .max() en unidades UTF-16; R-220 exige puntos de código.
// mensaje: texto de la SPEC para ese campo (p. ej. V-033, V-355); sin él se usa el mensaje genérico con la ruta.
export const textoCaptura=(max,mensaje=null)=>z.string().trim().superRefine((value,ctx)=>{
 if(longitudTexto(value)>max)ctx.addIssue({code:'too_big',origin:'string',maximum:max,inclusive:true,message:'texto demasiado largo',...(mensaje?{mensaje_limite:mensaje(longitudTexto(value))}:{})});
});
// V-034: cualquier motivo admite hasta 500 caracteres, con el texto literal de la SPEC.
export const motivoCaptura=()=>textoCaptura(500,mensajeMotivoLargo);
const textoLargoCaptura=textoCaptura(10000).nullable().optional().default(null);
// ── Cantidad de un trabajo (AUD-01, David, 2026-10-06) ─────────────────────────────────────────────────────────────────
// Como máximo dos decimales: es el tope técnico del formato y lo demás se rechaza con 422. Hasta 8 enteros: el tope de la
// columna más estrecha que la recibe (piecework_participation_versions.units, numeric(12,4)); la demanda de material que
// resulta se normaliza a escala 4 (inventory.js, demandSnapshot). Mayor que cero. Un solo validador para la captura
// (orders.js) y la corrección (modulos/correccion-ordenes.js); la web valida igual (apps/web/src/lib/cantidadTrabajo.js).
// El cuerpo solo exige un número decimal sin signo, exponente ni ceros a la izquierda (si no, 400 DATOS_INVALIDOS); la escala
// y el rango se deciden después de autorizar, con validarCantidadTrabajo (422 CANTIDAD_INVALIDA, rechazo terminal).
// La captura nueva de la SPEC pedirá enteros (V-176 y V-181): aún no está construida.
export const workQuantity=z.string().max(100).regex(/^(?:0|[1-9][0-9]*)(?:\.[0-9]+)?$/);
const CANTIDAD_TRABAJO_ENTEROS=8, CANTIDAD_TRABAJO_DECIMALES=2;
// Motivo del rechazo o null si la cantidad es válida (también para mensajes y pruebas).
export function errorCantidadTrabajo(value) {
 if(typeof value!=='string'||!/^(?:0|[1-9][0-9]*)(?:\.[0-9]+)?$/.test(value)) return 'debe ser un número sin signo ni exponente';
 if(!/[1-9]/.test(value)) return 'debe ser mayor que cero';
 const [enteros,decimales='']=value.split('.');
 if(decimales.length>CANTIDAD_TRABAJO_DECIMALES) return `admite como máximo ${CANTIDAD_TRABAJO_DECIMALES} decimales`;
 if(enteros.length>CANTIDAD_TRABAJO_ENTEROS) return `admite como máximo ${CANTIDAD_TRABAJO_ENTEROS} enteros (hasta 99999999.99)`;
 return null;
}
export function validarCantidadTrabajo(value,trabajo) {
 const motivo=errorCantidadTrabajo(value);
 if(motivo) throw new ApiError(422,'CANTIDAD_INVALIDA',`CANTIDAD_INVALIDA: la cantidad «${String(value).slice(0,20)}» del ${trabajo} ${motivo}`);
 return value;
}
export const orderBody=z.strictObject({
 header:z.strictObject({
  patient_reference:textoCaptura(300).min(1),requesting_dentist_id:uuid,
  origin_channel:text,origin_reference:text,received_at:z.iso.datetime({offset:true}).nullable().optional().default(null),
  requested_due_date:z.iso.date().nullable().optional().default(null),instructions:textoLargoCaptura,
 }),
 works:z.array(z.strictObject({
  client_work_key:uuid,category:z.enum(TIPOS_CAPTURA),
  catalog_item_id:uuid,catalog_item_version:version,description:textoLargoCaptura,
  quantity:workQuantity,
  unit:z.string().min(1).max(100),instructions:textoLargoCaptura,details_schema_version:z.string().min(1).max(100),
  // Validate each version explicitly; sin-detalles-v1 (trabajo sin datos dentales) admite solo details vacío.
  details:z.record(z.string(),z.unknown()),
 }).superRefine(validateWorkDetails)).min(1).refine(v=>new Set(v.map(w=>w.client_work_key)).size===v.length),
});
// H-51 (auditoría 2026-10-06, etapa 6): el 400 dice qué campo falla y por qué, en vez de solo «Formato de solicitud inválido».
// Del primer problema que encuentra Zod se toma la ruta (solo nombres de campo con forma de identificador e índices; un
// segmento que no la tenga, p. ej. la clave libre de un registro, se escribe «…») y un motivo propio en español según el tipo
// de problema. Nunca se copia el valor recibido ni el mensaje de Zod (que puede citar valores o claves enviadas).
const SEGMENTO=/^[A-Za-z_][A-Za-z0-9_]{0,63}$/;
function rutaCampo(path) {
 let ruta='';
 for(const p of path??[]) {
  if(typeof p==='number') ruta+=`[${p}]`;
  else if(typeof p==='string'&&SEGMENTO.test(p)) ruta+=ruta?`.${p}`:p;
  else ruta+=ruta?'.…':'…';
 }
 return ruta;
}
// Valor recibido en la ruta del problema: solo para distinguir «falta» de «tipo inválido»; nunca se muestra.
function valorEn(value,path) {
 let v=value;
 for(const p of path??[]) { if(v===null||typeof v!=='object') return undefined; v=v[p]; }
 return v;
}
function motivoCampo(issue,value) {
 switch(issue?.code) {
  case 'invalid_type': return valorEn(value,issue.path)===undefined?'es obligatorio':'tiene un tipo de dato inválido';
  case 'too_small': return issue.origin==='string'?(Number(issue.minimum)<=1?'no puede ir vacío':'es demasiado corto'):issue.origin==='array'?'tiene muy pocos elementos':'es demasiado pequeño';
  case 'too_big': return issue.origin==='string'?'es demasiado largo':issue.origin==='array'?'tiene demasiados elementos':'es demasiado grande';
  case 'invalid_format': return 'no tiene el formato esperado';
  case 'invalid_value': return 'no es una opción válida';
  case 'unrecognized_keys': return 'trae campos que no se admiten';
  case 'invalid_union': return 'no tiene una forma válida';
  case 'not_multiple_of': return 'tiene más decimales de los admitidos';
  default: return 'no es válido';
 }
}
export function mensajeDatosInvalidos(error,value) {
 const issue=error?.issues?.[0];
 if(!issue) return 'Formato de solicitud inválido.';
 // Captura F1, SPEC V-030: informar el límite sin reproducir el nombre ni truncarlo.
 // El esquema ya aplica trim antes de max; contar el mismo valor normalizado.
 if(issue.code==='too_big'&&issue.origin==='string'&&issue.maximum===300
   &&issue.path?.length===2&&issue.path[0]==='header'&&issue.path[1]==='patient_reference') {
  const nombre=valorEn(value,issue.path);
  if(typeof nombre==='string') return `El nombre del paciente admite hasta 300 caracteres; lleva ${longitudTexto(nombre)}. Acórtalo para guardar.`;
 }
 const limite=issue.code==='too_big'&&issue.origin==='string'?mensajeLimiteCaptura(issue.path,valorEn(value,issue.path)):null;
 if(limite) return limite;
 if(issue.mensaje_limite) return issue.mensaje_limite;
 if(issue.code==='too_big'&&issue.origin==='string'&&issue.message==='texto demasiado largo') {
  const ruta=rutaCampo(issue.path), actual=longitudTexto(valorEn(value,issue.path));
  return `El campo «${ruta}» admite hasta ${issue.maximum} caracteres; lleva ${actual}. Acórtalo para guardar.`;
 }
 const ruta=rutaCampo(issue.path), motivo=motivoCampo(issue,value);
 return ruta?`Formato de solicitud inválido: el campo «${ruta}» ${motivo}.`:`Formato de solicitud inválido: la solicitud ${motivo}.`;
}
export function parse(schema,value) {
 const result=schema.safeParse(value);
 if(!result.success) {
  const error=new ApiError(400,'DATOS_INVALIDOS',mensajeDatosInvalidos(result.error,value));
  const issue=result.error.issues[0];
  if(issue?.code==='too_big'&&issue.origin==='string'&&(mensajeLimiteCaptura(issue.path,valorEn(value,issue.path))||issue.message==='texto demasiado largo')) error.subcode='TEXTO_DEMASIADO_LARGO';
  throw error;
 }
 return result.data;
}
export function canonical(value) {
 if(Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
 if(value && typeof value==='object') return `{${Object.keys(value).sort().map(k=>`${JSON.stringify(k)}:${canonical(value[k])}`).join(',')}}`;
 return JSON.stringify(value);
}
export const pageQuery=z.strictObject({vista:z.enum(['activa','archivada','descartada','todas']).optional().default('activa'),q:z.string().max(200).optional().default(''),cursor:uuid.optional(),limit:z.coerce.number().int().min(1).max(100).optional().default(30)});
export const customerOrderBody=orderBody.extend({contract_version:z.literal('2'),customer_id:uuid,context_id:uuid});
