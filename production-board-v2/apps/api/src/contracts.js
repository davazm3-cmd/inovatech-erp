import {z} from 'zod';
import {validateWorkDetails} from './dental-contract.js';
import {ApiError} from './security.js';
export const uuid=z.uuid();
const version=z.string().regex(/^[1-9][0-9]*$/).max(18);
const text=z.string().max(10000).nullable().optional().default(null);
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
  patient_reference:z.string().trim().min(1).max(300),requesting_dentist_id:uuid,
  origin_channel:text,origin_reference:text,received_at:z.iso.datetime({offset:true}).nullable().optional().default(null),
  requested_due_date:z.iso.date().nullable().optional().default(null),instructions:text,
 }),
 works:z.array(z.strictObject({
  client_work_key:uuid,category:z.enum(['fija','removible','implante','ortodoncia','guardas','servicios']),
  catalog_item_id:uuid,catalog_item_version:version,description:text,
  quantity:workQuantity,
  unit:z.string().min(1).max(100),instructions:text,details_schema_version:z.string().min(1).max(100),
  // Validate each version explicitly; sin-detalles-v1 (trabajo sin datos dentales) admite solo details vacío.
  details:z.record(z.string(),z.unknown()),
 }).superRefine(validateWorkDetails)).min(1).refine(v=>new Set(v.map(w=>w.client_work_key)).size===v.length),
});
export function parse(schema,value) {
 const result=schema.safeParse(value);
 if(!result.success) throw new ApiError(400,'DATOS_INVALIDOS','Formato de solicitud inválido.');
 return result.data;
}
export function canonical(value) {
 if(Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
 if(value && typeof value==='object') return `{${Object.keys(value).sort().map(k=>`${JSON.stringify(k)}:${canonical(value[k])}`).join(',')}}`;
 return JSON.stringify(value);
}
export const pageQuery=z.strictObject({q:z.string().max(200).optional().default(''),cursor:uuid.optional(),limit:z.coerce.number().int().min(1).max(100).optional().default(30)});
export const customerOrderBody=orderBody.extend({contract_version:z.literal('2'),customer_id:uuid,context_id:uuid});
