import {z} from 'zod';
import {validateWorkDetails} from './dental-contract.js';
import {ApiError} from './security.js';
export const uuid=z.uuid();
const version=z.string().regex(/^[1-9][0-9]*$/).max(18);
const text=z.string().max(10000).nullable().optional().default(null);
export const orderBody=z.strictObject({
 header:z.strictObject({
  patient_reference:z.string().trim().min(1).max(300),requesting_dentist_id:uuid,
  origin_channel:text,origin_reference:text,received_at:z.iso.datetime({offset:true}).nullable().optional().default(null),
  requested_due_date:z.iso.date().nullable().optional().default(null),instructions:text,
 }),
 works:z.array(z.strictObject({
  client_work_key:uuid,category:z.enum(['fija','removible','implante','ortodoncia','guardas','servicios']),
  catalog_item_id:uuid,catalog_item_version:version,description:text,
  quantity:z.string().regex(/^(?:0|[1-9][0-9]*)(?:\.[0-9]+)?$/).max(100).refine(v=>/[1-9]/.test(v)),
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
