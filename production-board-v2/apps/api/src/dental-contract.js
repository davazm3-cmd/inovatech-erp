import {z} from 'zod';
import {dentalErrors,dentalVariant,dentalCategory} from '../../../shared/dental-model.mjs';
import {ApiError} from './security.js';
const color=z.strictObject({guide:z.string().max(80),tone:z.string().max(30)});
export const dentalDetails=z.strictObject({
 variant:z.enum(['bridge','total','mixed']),arch:z.enum(['upper','lower']),
 colors:z.strictObject({work:color,substrate:color,gum:color}),
 positions:z.array(z.strictObject({tooth:z.number().int(),absent:z.boolean().nullable(),support:z.enum(['natural','implant','none']),role:z.enum(['abutment','pontic','crown','removable']),treatments:z.array(z.string().max(50)).max(10),material:z.string().max(100),component:z.string().max(80),confirmed:z.boolean()})).max(16),
}).superRefine((value,ctx)=>{for(const message of dentalErrors(value))ctx.addIssue({code:'custom',message});});
export function validateWorkDetails(work,ctx){
 if(work.details_schema_version==='sin-detalles-v1'){
  if(Object.keys(work.details).length)ctx.addIssue({code:'custom',message:'sin-detalles-v1 solo admite details vacío.'});return;
 }
 const variant=dentalVariant(work.details_schema_version);const parsed=dentalDetails.safeParse(work.details);
 if(!variant||!parsed.success||work.details.variant!==variant||work.category!==dentalCategory(variant))ctx.addIssue({code:'custom',message:'Detalles dentales incompatibles con la variante.'});
}
// Strict parsing is also the read projection. Never spread arbitrary stored JSON.
export function projectDental(work){
 const variant=dentalVariant(work.details_schema_version);const parsed=dentalDetails.safeParse(work.details);
 return variant&&parsed.success&&parsed.data.variant===variant?{details_schema_version:work.details_schema_version,details:parsed.data}:null;
}
// O-2 (D4): proyección de LECTURA con los campos aprobados, construida campo a campo. Excluye confirmed y cualquier
// campo desconocido (el análisis estricto rechaza el documento entero: sin contenido parcial). Conserva los valores sin
// indicar tal como están (absent null, material vacío).
const colorRead=c=>({guide:c.guide,tone:c.tone});
export function projectDentalRead(work){
 const projected=projectDental(work);if(!projected) return null;const d=projected.details;
 return {details_schema_version:projected.details_schema_version,details:{variant:d.variant,arch:d.arch,
  colors:{work:colorRead(d.colors.work),substrate:colorRead(d.colors.substrate),gum:colorRead(d.colors.gum)},
  positions:d.positions.map(p=>({tooth:p.tooth,absent:p.absent,support:p.support,role:p.role,treatments:[...p.treatments],material:p.material,component:p.component}))}};
}
// FUN-12 (H-23): las variantes «dental-v1/*» se validan contra el catálogo SINTÉTICO de diseño (shared/dental-catalog.mjs:
// «Cerámica demo», «Pilar implantario demo»…), que no es un catálogo aprobado por el laboratorio. Solo el entorno de
// desarrollo lo ofrece: en otra instalación una orden no se captura ni se corrige con esos datos dentales (su reemplazo es la
// captura de la SPEC, R-08 y R-45). Se decide con la configuración del servidor, nunca con un dato del navegador.
export const catalogoDentalDePrueba=schema=>dentalVariant(schema)!==null;
export function exigirCatalogoDentalPermitido(config,works){
 if(config.environment==='desarrollo') return;
 const index=works.findIndex(w=>catalogoDentalDePrueba(w.details_schema_version));
 if(index>=0) throw new ApiError(422,'CATALOGO_DENTAL_DE_PRUEBA',
  `CATALOGO_DENTAL_DE_PRUEBA: el trabajo ${index+1} usa el catálogo dental de prueba (no aprobado); en esta instalación no se ofrece.`);
}
