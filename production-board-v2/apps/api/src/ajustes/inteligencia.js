import {z} from 'zod';
import {KPI_META, PERIODO_IDS} from '../dominio/inteligencia-kpis.js';

// Ámbitos de configuración de Inteligencia de Negocios. Son políticas del laboratorio (umbrales, ventanas, reglas de
// alerta y metas): el código no fija valores; la semilla del entorno erp carga valores de EJEMPLO tomados del
// prototipo y lo dice. Sin versión vigente, el indicador o la alerta que la necesita se informa como
// «configuración pendiente» (nunca se calcula con un valor supuesto).
const texto = (max = 120) => z.string().trim().min(1).max(max);
const entero = (min, max) => z.number().int().min(min).max(max);
const decimal = (min, max) => z.number().min(min).max(max);
const severidad = z.enum(['critica', 'advertencia', 'info']);
const LEER = ['configuracion.leer', 'inteligencia.leer'];
const ESCRIBIR = ['configuracion.gestionar', 'inteligencia.gestionar'];

// Rangos de días (antigüedad de mora o de inactividad): consecutivos, ascendentes y sin huecos; el último puede ser
// abierto (max null). Ej.: 1–30, 31–60, 61–90, 91+.
const rango = z.strictObject({id: z.string().regex(/^[a-z0-9][a-z0-9_+-]{0,19}$/), etiqueta: texto(40), min: entero(1, 3650), max: entero(1, 3650).nullable()});
const rangos = z.array(rango).min(1).max(8).superRefine((list, ctx) => {
  if (new Set(list.map(r => r.id)).size !== list.length) ctx.addIssue({code: 'custom', message: 'ids de rango repetidos'});
  list.forEach((r, i) => {
    if (r.max !== null && r.max < r.min) ctx.addIssue({code: 'custom', message: `rango ${r.id}: máximo menor que mínimo`});
    if (i < list.length - 1 && (r.max === null || list[i + 1].min !== r.max + 1)) ctx.addIssue({code: 'custom', message: `rango ${r.id}: los rangos deben ser consecutivos`});
  });
});

export const AMBITOS = {
  'inteligencia.tablero': {modulo: 'inteligencia', titulo: 'Parámetros del tablero de Inteligencia', leer: LEER, escribir: ESCRIBIR,
    // CX-01 (David, 2026-11-30): se quitó «Lotes por caducar» y su ajuste `dias_por_caducar`. Una versión guardada antes lo conserva;
    // se descarta al validar (leer no truena y guardar de nuevo no lo rechaza). Sin migración: el histórico queda tal cual.
    esquema: z.preprocess(v => {
      if (v && typeof v === 'object' && !Array.isArray(v) && 'dias_por_caducar' in v) { const {dias_por_caducar, ...resto} = v; return resto; }
      return v;
    }, z.strictObject({
      periodo_default: z.enum(PERIODO_IDS),
      ventana_clientes_activos_dias: entero(7, 730),
      muestra_minima: entero(1, 1000),
      semanas_base_pronostico: entero(1, 26),
      cobertura_minima_pct: decimal(0, 100),
      // Semáforos de presentación: sin valor configurado, el indicador se muestra sin color de estado.
      umbrales: z.strictObject({
        retrabajo_wip_pct: decimal(0, 100),
        tasa_retrabajo_linea_pct: z.strictObject({advertencia: decimal(0, 100), critico: decimal(0, 100)}),
        precision_pronostico_pct: z.strictObject({buena: decimal(0, 100), aceptable: decimal(0, 100)}),
        capacidad_libre_minima_up: entero(0, 100000),
      }),
    }))},
  'inteligencia.alertas': {modulo: 'inteligencia', titulo: 'Alertas ejecutivas de Inteligencia', leer: LEER, escribir: ESCRIBIR,
    esquema: z.strictObject({
      reglas: z.strictObject({
        // Cartera vencida: suma de saldos con mora de al menos `dias_minimos`; alerta si alcanza `monto_minimo` (MXN).
        cartera_vencida: z.strictObject({activa: z.boolean(), severidad, dias_minimos: entero(1, 3650), monto_minimo: decimal(0, 1e12)}),
        clientes_inactivos: z.strictObject({activa: z.boolean(), severidad, rango: z.string().regex(/^[a-z0-9][a-z0-9_+-]{0,19}$/)}),
        clientes_nuevos: z.strictObject({activa: z.boolean(), severidad}),
        ordenes_vencidas: z.strictObject({activa: z.boolean(), severidad}),
        materiales_faltantes: z.strictObject({activa: z.boolean(), severidad}),
        // Fase 2 (opcionales: una versión anterior sin ellas sigue siendo válida y la regla se informa «sin configurar»).
        // Los hechos los calcula el módulo dueño: alertas de Equipos (fallas, bloqueos, mantenimiento) y estado de
        // reorden de Inventarios; aquí solo se decide si se muestran en Hoy y con qué severidad.
        equipos_falla: z.strictObject({activa: z.boolean(), severidad}).optional(),
        mantenimiento_vencido: z.strictObject({activa: z.boolean(), severidad}).optional(),
        skus_reorden: z.strictObject({activa: z.boolean(), severidad}).optional(),
        material_por_faltar: z.strictObject({activa: z.boolean(), severidad}).optional(),
        // Bandeja «Necesita atención» (hoja de ruta, paso 6): órdenes aprobadas cuyo compromiso vence dentro de `dias`
        // naturales (hoy incluido) y pedidos en revisión más antiguos que el umbral de Órdenes (`ordenes.alertas`).
        ordenes_por_vencer: z.strictObject({activa: z.boolean(), severidad, dias: entero(0, 365)}).optional(),
        ordenes_revision_vieja: z.strictObject({activa: z.boolean(), severidad}).optional(),
      }),
      rangos_inactividad: rangos,
      rangos_cartera: rangos,
    }).superRefine((v, ctx) => {
      if (!v.rangos_inactividad.some(r => r.id === v.reglas.clientes_inactivos.rango)) ctx.addIssue({code: 'custom', message: 'el rango de la alerta de inactividad no existe'});
    })},
  // Metas de indicadores. Se escriben desde Inteligencia con su propio comando (que separa las metas económicas) o
  // desde Configuración por quien la administra. La lectura genérica queda para Configuración; Inteligencia las
  // proyecta según los permisos de economía del usuario.
  'inteligencia.metas': {modulo: 'inteligencia', titulo: 'Metas de indicadores de Inteligencia', leer: ['configuracion.leer'], escribir: ['configuracion.gestionar'],
    esquema: z.strictObject({metas: z.partialRecord(z.enum(KPI_META), decimal(-1e12, 1e12))})},
};
