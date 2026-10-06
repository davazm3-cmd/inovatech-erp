import {z} from 'zod';

// Ámbitos del módulo Dentistas. Las transiciones del estado comercial y los estados permitidos en el alta NO están
// confirmados por el negocio: se configuran aquí (versionados, con motivo) y la semilla carga valores de EJEMPLO.
// La base repite la regla de transición para el runtime (030_crm.sql, guard_customer_status).
const ESTADOS = ['prospecto', 'activo', 'suspendido', 'inactivo'];
const destinos = z.array(z.enum(ESTADOS)).max(3).refine(v => new Set(v).size === v.length, 'estados repetidos');

export const AMBITOS = {
  'clientes.transiciones': {modulo: 'dentistas', titulo: 'Estados de clínica: alta y transiciones',
    leer: ['configuracion.leer', 'dentistas.leer'], escribir: ['configuracion.gestionar'],
    esquema: z.strictObject({
      estados_iniciales: z.array(z.enum(ESTADOS)).min(1).max(4).refine(v => new Set(v).size === v.length, 'estados repetidos'),
      transiciones: z.strictObject(Object.fromEntries(ESTADOS.map(e => [e, destinos]))),
    }).refine(v => ESTADOS.every(e => !v.transiciones[e].includes(e)), 'un estado no transita a sí mismo')},
};
