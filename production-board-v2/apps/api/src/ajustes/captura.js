import {z} from 'zod';
import {validarCalendarioCaptura} from '../../../../shared/captura-fechas.mjs';
import {TIPOS_CAPTURA} from '../../../../shared/captura-catalogo.mjs';
// SPEC§5.12: configuración explícita sin valores de negocio de fábrica.
const LEER=['configuracion.leer'],GESTIONAR=['configuracion.gestionar'];
const pct=z.string().regex(/^(?:0|[1-9][0-9]{0,2})(?:\.[0-9]{1,4})?$/).refine(v=>{
 const [whole,fraction='']=v.split('.');return BigInt(whole)<100n||BigInt(whole)===100n&&!/[1-9]/.test(fraction);
},'porcentaje entre 0 y 100');
const day=z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const hora=z.string().regex(/^([01][0-9]|2[0-3]):[0-5][0-9]$/);
const special=z.strictObject({fecha:day,descripcion:z.string().trim().min(1).max(120)});
const calendar=z.strictObject({dias_laborables:z.array(z.number().int().min(1).max(7)).max(7),
 dias_no_laborables:z.array(special),dias_abiertos_extraordinarios:z.array(special),vigente_desde:day,
 horario_inicio:hora.nullable().optional(),horario_fin:hora.nullable().optional()})
 .refine(v=>{try{validarCalendarioCaptura(v);return true;}catch{return false;}},'calendario laboral inválido');
export const AMBITOS={
 'laboratorio.calendario':{modulo:'produccion',titulo:'Calendario laboral',leer:[...LEER,'ordenes.revisar','produccion.leer'],escribir:[...GESTIONAR,'produccion.configurar'],esquema:calendar},
 'ordenes.presupuestos':{modulo:'ordenes',titulo:'Vigencia de presupuestos',leer:[...LEER,'ordenes.economia'],escribir:GESTIONAR,esquema:z.strictObject({vigencia_dias:z.number().int().positive().max(2147483647)})},
 'ordenes.duplicados':{modulo:'ordenes',titulo:'Ventana de duplicados',leer:[...LEER,'ordenes.revisar'],escribir:GESTIONAR,esquema:z.strictObject({valor:z.number().int().positive().max(2147483647),unidad:z.enum(['horas','dias_calendario','dias_habiles'])})},
 'captura.cantidades':{modulo:'ordenes',titulo:'Tope de cantidad por línea',leer:[...LEER,'ordenes.leer'],escribir:GESTIONAR,esquema:z.strictObject({tope_por_linea:z.int().positive().max(2147483647).nullable()})},
 'captura.removible':{modulo:'ordenes',titulo:'Aviso clínico de removible unilateral',leer:[...LEER,'ordenes.leer'],escribir:GESTIONAR,esquema:z.strictObject({mostrar_aviso_unilateral:z.boolean()})},
 // Paso «Terminación cervical» de la captura (David, 2026-12-06): solo aparece si se enciende aquí; de fábrica, apagado.
 'captura.terminacion_cervical':{modulo:'ordenes',titulo:'Terminación cervical en la captura',leer:[...LEER,'ordenes.leer'],escribir:GESTIONAR,esquema:z.strictObject({mostrar:z.boolean()})},
 'captura.pieza_adicional':{modulo:'ordenes',titulo:'Concepto de pieza adicional',leer:[...LEER,'ordenes.leer'],escribir:GESTIONAR,esquema:z.strictObject({concepto_id:z.string().uuid().nullable()})},
 'ordenes.pruebas':{modulo:'ordenes',titulo:'Plan de pruebas',leer:[...LEER,'ordenes.leer'],escribir:GESTIONAR,esquema:z.strictObject({admite_otro:z.boolean(),maximo_por_trabajo:z.number().int().min(2,'El máximo de pruebas por trabajo no puede ser menor que 2: la prueba de resina puede hacerse dos o más veces (CAP-02).').max(2147483647).nullable()})},
 'ordenes.repeticion':{modulo:'ordenes',titulo:'Tratos de repetición',leer:[...LEER,'ordenes.economia','finanzas.leer'],escribir:[...GESTIONAR,'finanzas.configurar'],esquema:z.strictObject({motivos:z.array(z.strictObject({codigo:z.string().regex(/^[a-z0-9][a-z0-9_.-]{0,79}$/),trato:z.enum(['cobro_completo','sin_cargo','descuento']),pct:pct.nullable()}).refine(v=>(v.trato==='descuento')===(v.pct!==null),'solo descuento lleva porcentaje'))}).refine(v=>new Set(v.motivos.map(x=>x.codigo)).size===v.motivos.length,'motivos repetidos')},
 // Respuesta 5 del cuestionario (David 2026-10-22): días hábiles por tipo de trabajo; el concepto sin días propios los hereda. Sin valor de fábrica: cada tipo nace null.
 'captura.dias_habiles_tipo':{modulo:'ordenes',titulo:'Días hábiles por tipo de trabajo',leer:[...LEER,'ordenes.leer','ordenes.revisar'],escribir:GESTIONAR,esquema:z.strictObject(Object.fromEntries(TIPOS_CAPTURA.map(t=>[t,z.int().min(0).max(365).nullable()])))},
 'ordenes.alertas':{modulo:'ordenes',titulo:'Alerta de órdenes por aceptar',leer:[...LEER,'ordenes.leer'],escribir:GESTIONAR,esquema:z.strictObject({dias_por_aceptar:z.int().positive().max(2147483647).nullable()})},
};
