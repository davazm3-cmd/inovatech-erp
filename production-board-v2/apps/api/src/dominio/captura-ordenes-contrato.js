import {z} from 'zod';
import {uuid,workQuantity,textoCaptura,motivoCaptura} from '../contracts.js';
import {textoLimiteOtro} from '../../../../shared/captura-textos-elementos.mjs';
import {PAPELES,RETENCIONES} from '../../../../shared/captura-odontograma.mjs';
import {CLAVES_FORMATO_IMPLANTE} from '../../../../shared/captura-formato-implante.mjs';
import {TIPOS_CAPTURA} from '../../../../shared/captura-catalogo.mjs';
const version=z.string().regex(/^[1-9][0-9]*$/).max(18),txt=n=>textoCaptura(n).nullable().optional().default(null);
const code=z.string().min(1).max(100);
// Hora opcional de la fecha deseada (Decisión de David, 2026-10-19): HH:MM de 24 h; sin fecha no hay hora.
const horaDeseada=z.string().regex(/^(?:[01][0-9]|2[0-3]):[0-5][0-9]$/).nullable().optional().default(null);
// Entrada de la orden (PRO-19 c, 274): analógica (impresión o modelos) o digital (STL o escaneo). Sin valor, la versión
// nueva de la cabecera conserva el de la anterior.
const entradaOrden=z.enum(['analogica','digital']).nullable().optional().default(null);
const horaConFecha=[v=>v.requested_due_time==null||v.requested_due_date!=null,{message:'La hora deseada necesita su fecha deseada.',path:['requested_due_time']}];
// R-84: una opción del laboratorio no lleva `other`; el disparador de 147 rechaza el null de JSON.
const technical=z.strictObject({catalog_key:code,code,other:txt(100)}).transform(({other,...rest})=>other==null?rest:{...rest,other});
const clinical=z.strictObject({grosor:z.string().regex(/^(?:0|[1-9][0-9]*)(?:\.[0-9]+)?$/).optional(),color:technical.optional(),espacio_interoclusal:textoCaptura(10000).optional(),
 // Formato de prótesis sobre implante (respuesta 4 del cuestionario, David 2026-10-22): el contrato solo admite las claves;
 // el valor lo valida el dominio (422 DETALLE_CLINICO_INVALIDO) y el disparador 203 vuelve a validarlo.
 ...Object.fromEntries(CLAVES_FORMATO_IMPLANTE.map(k=>[k,z.unknown().optional()]))});
const tooth=z.strictObject({replacement_material_item_id:uuid.nullable().optional(),replacement_material_item_version:version.nullable().optional(),tooth:z.number().int(),role:z.enum(PAPELES).nullable().optional(),mouth_order:z.number().int().positive().nullable().optional(),pontic_type:z.enum(['anatomico','reducido','prensado']).nullable().optional(),abutment_type:z.enum(['corona_completa','cofia']).nullable().optional(),shade_catalog:txt(100),shade_code:txt(100),shade_other:txt(100),tooth_mark:z.enum(['se_extraera','erupcion_o_brackets','reservorio','otro']).nullable().optional(),mark_text:txt(500)});
const line=z.strictObject({line_no:z.number().int().positive().max(32767),line_key:uuid,catalog_item_id:uuid,catalog_item_version:version,material_item_id:uuid.nullable().optional(),material_item_version:version.nullable().optional(),restoration_kind:z.enum(['definitiva','provisional']).nullable().optional(),arch:z.enum(['superior','inferior','ambas']).nullable().optional(),quantity:z.string().regex(/^-?[0-9]+(?:\.[0-9]+)?$/).max(18).nullable().optional(),clinical_data:clinical.optional().default({}),retention:z.enum(RETENCIONES).nullable().optional(),cell_extension:z.enum(['unilateral','bilateral','sin_separar']).nullable().optional(),cell_from_pieces:z.number().int().min(1).nullable().optional(),deduced_arch:z.enum(['superior','inferior']).nullable().optional(),deduced_extension:z.enum(['unilateral','bilateral']).nullable().optional(),deduced_pieces:z.number().int().min(0).nullable().optional(),bilateral_design:z.boolean().nullable().optional(),declared_extension:z.enum(['unilateral','bilateral']).nullable().optional(),major_connector_id:uuid.nullable().optional(),teeth:z.array(tooth).max(52).default([]),connectors:z.array(z.strictObject({tooth_a:z.number().int(),tooth_b:z.number().int()})).max(52).default([])});
const sentItem=z.discriminatedUnion('kind',[z.strictObject({kind:z.literal('catalogo'),item_code:code}),z.strictObject({kind:z.literal('otro'),other_text:textoCaptura(100,textoLimiteOtro)})]);
const plannedProof=z.discriminatedUnion('kind',[z.strictObject({kind:z.literal('catalogo'),proof_code:code,plan_order:z.number().int().positive().max(32767).optional()}),z.strictObject({kind:z.literal('otro'),other_text:textoCaptura(100).min(1),plan_order:z.number().int().positive().max(32767).optional()})]);
const motivo=z.strictObject({aviso:z.enum(['V-107','V-108','V-109']),objetivo:z.strictObject({work_key:uuid,line_key:uuid,tooth:z.number().int()}),motivo:motivoCaptura().nullable().optional()});
const colorTrabajo=z.union([z.strictObject({guide:uuid,tone:z.string().regex(/^[a-z0-9][a-z0-9_.-]{0,39}$/),guide_revision:version.optional()}),z.strictObject({other:textoCaptura(100).min(1)})]);
const detailsTrabajo=z.strictObject({colors:z.strictObject({work:colorTrabajo.optional(),substrate:colorTrabajo.optional(),gum:colorTrabajo.optional()}).optional()});
// Pasos 4 a 6 del trabajo (219, David 2026-10-30): colorímetro con las guías de Configuración, terminación cervical del
// catálogo técnico y si el doctor pide diseño antes de hacer el trabajo. Sin enviarlos, el trabajo conserva lo guardado.
const pasosTrabajo={shade:colorTrabajo.nullable().optional(),cervical_finish_code:z.string().regex(/^[a-z0-9][a-z0-9_.-]{0,39}$/).nullable().optional(),
 // «Otra» terminación (254, David 2026-12-06): texto libre en lugar del código del catálogo.
 cervical_finish_other:textoCaptura(100,n=>`Describe la terminación en hasta 100 caracteres; lleva ${n}.`).nullable().optional(),
 requires_design:z.boolean().nullable().optional(),design_note:textoCaptura(2000).nullable().optional(),
 // Metal del trabajo (220, PRO-57): solo en conceptos cuya ruta depende del metal.
 metal_process:z.enum(['impreso','colado_ceramico','colado_npg']).nullable().optional(),
 // Dudas del dentista (256, BAR-11): texto libre opcional; no bloquea enviar ni aceptar.
 dentist_questions:textoCaptura(500).nullable().optional()};
const state=z.strictObject({tooth:z.number().int(),state:z.enum(['ausente','implante']),implant_system_catalog:txt(100),implant_system_code:txt(100),implant_connection_catalog:txt(100),implant_connection_code:txt(100),
 // Pilar por implante (256, BAR-11): el valor lo valida validarCapturaOdontograma (PILAR_INVALIDO) y la base.
 abutment_height:txt(10),abutment_diameter:txt(10),abutment_reference:txt(100)});
export const cuerpoBorradorCaptura=z.strictObject({contract_version:z.literal('2'),context_id:uuid,customer_id:uuid,
 motivos:z.array(motivo).max(5200).optional().default([]),
 header:z.strictObject({patient_reference:textoCaptura(300).min(1),requesting_dentist_id:uuid,dentition:z.enum(['adulta','infantil','mixta']),received_at:z.iso.datetime({offset:true}).nullable().optional().default(null),requested_due_date:z.iso.date().nullable().optional().default(null),requested_due_time:horaDeseada,instructions:textoCaptura(10000).nullable().optional().default(null),entry_mode:entradaOrden}).refine(...horaConFecha),
 sent_items:z.array(sentItem).max(32767).optional(),tooth_states:z.array(state).max(52),works:z.array(z.strictObject({client_work_key:uuid,work_id:uuid.optional(),sent_items:z.array(sentItem).max(32767).optional(),planned_proofs:z.array(plannedProof).max(32767).optional(),cancelled_proofs:z.array(z.strictObject({proof_id:uuid,expected_revision:z.string().regex(/^(0|[1-9][0-9]*)$/).max(18),reason:motivoCaptura().min(1)})).max(32767).optional(),details:detailsTrabajo.optional(),...pasosTrabajo,selected_type:z.enum(TIPOS_CAPTURA).optional(),catalog_item_id:uuid.nullable().optional(),catalog_item_version:version.nullable().optional(),quantity:workQuantity,description:textoCaptura(10000).nullable().optional().default(null),instructions:textoCaptura(10000).nullable().optional().default(null),requested_due_date:z.iso.date().nullable().optional().default(null),requested_due_time:horaDeseada,lines:z.array(line).max(100)}).refine(...horaConFecha)).min(1).max(100).refine(ws=>new Set(ws.map(w=>w.client_work_key)).size===ws.length)});
// Nota interna opcional al crear la orden en el laboratorio (David, 2026-12-06); la guarda guardarOrdenCaptura.
export const notaInternaAltaCaptura={internal_note:textoCaptura(4000,n=>`La nota interna admite hasta 4,000 caracteres; lleva ${n}.`).nullable().optional()};
// Prioridad de la orden al crearla o mientras es borrador (David, 2026-12-06): Normal o Alta.
export const prioridadAltaCaptura={priority:z.enum(['normal','alta']).optional()};
export const cuerpoEditarBorradorCaptura=cuerpoBorradorCaptura.extend({expected_revision:version,reason:motivoCaptura().min(1)});
export const archivosDeclaradosCaptura={attachment_ids:z.array(uuid).max(32767).optional().default([]),scan_link_ids:z.array(uuid).max(32767).optional().default([])};
export const cuerpoAccionBorradorCaptura=z.strictObject({context_id:uuid,expected_revision:version});

// Validation-only projection: stripping forbidden top/work keys permits collecting
// independent clinical problems; this schema NEVER authorizes persistence.
export const proyeccionClinicaCaptura=z.object({
 header:z.object({dentition:z.enum(['adulta','infantil','mixta'])}),
 tooth_states:z.array(state).max(52),
 works:z.array(z.object({client_work_key:uuid,selected_type:z.enum(TIPOS_CAPTURA).optional(),catalog_item_id:uuid.nullable().optional(),catalog_item_version:version.nullable().optional(),lines:z.array(line).min(1).max(100)})).min(1).max(100),
});
