import {z} from 'zod';

// Ámbitos de configuración del módulo Inventarios. Son políticas del laboratorio NO confirmadas: el código no contiene
// valores; la semilla del entorno erp carga valores de EJEMPLO SINTÉTICOS y lo declara en el motivo de la versión.
// Sin versión vigente, el comando que la necesita responde 409 CONFIGURACION_PENDIENTE y la consulta informa el
// indicador como no disponible.
const entero = (min, max) => z.number().int().min(min).max(max);
const decimal = (min, max) => z.number().min(min).max(max);
const LEER = ['inventario.leer', 'configuracion.leer'];
const ESCRIBIR = ['inventario.configurar', 'configuracion.gestionar'];

export const AMBITOS = {
  // Método de valuación del inventario. D11 (David, 2026-10-04): el laboratorio lo elige aquí; el valor inicial es promedio
  // ponderado y Configuración explica cada método antes de capturar. Solo lo leen quienes ven costos.
  'inventario.costeo': {modulo: 'inventarios', titulo: 'Método de costeo del inventario',
    leer: ['inventario.costos', 'configuracion.leer', 'finanzas.leer'], escribir: [...ESCRIBIR, 'finanzas.configurar'],
    esquema: z.strictObject({metodo: z.enum(['estandar', 'promedio_ponderado', 'identificado_por_lote']), moneda: z.literal('MXN')})},
  // CX-01 (David, 2026-11-28; INV-12 inciso a): el material no caduca, así que no hay ventana de «por caducar» ni umbral crítico.
  // D18 (David, 2026-10-04): categorías de artículos que no caducan. Sus lotes pueden recibirse sin fecha y quedan «no
  // caduca» (dominio/caducidad.js), distinto de «sin dato». Las demás categorías siguen exigiendo la fecha.
  'inventario.caducidad': {modulo: 'inventarios', titulo: 'Caducidad de lotes', leer: LEER, escribir: ESCRIBIR,
    esquema: z.strictObject({categorias_sin_caducidad: z.array(z.string().trim().min(1).max(40)).max(100).default([])})
      .refine(v => new Set(v.categorias_sin_caducidad).size === v.categorias_sin_caducidad.length, 'hay categorías repetidas')},
  // Clasificación de reorden: consumo promedio diario sobre N días (cobertura) y umbral crítico como % del mínimo.
  'inventario.reorden': {modulo: 'inventarios', titulo: 'Reorden', leer: LEER, escribir: [...ESCRIBIR, 'inventario.comprar'],
    esquema: z.strictObject({dias_historial_consumo: entero(1, 365), critico_pct_minimo: decimal(0, 100)})},
  // Conteos cíclicos: aprobación de ajustes, segregación de funciones, tolerancia (%) y conteo ciego.
  // AUD-09 (David, 2026-10-06; H-42): la política lleva un permiso propio fuera de Almacén, «Política de conteos»
  // (`inventario.politica_conteos`, migración 074), como la de compras: contar ni configurar el inventario dan acceso a ella. De
  // fábrica lo tiene solo Administración. Desde el 2026-12-18 (David) solo configura el conteo ciego: toda diferencia la aprueba
  // otra persona, sin interruptor (modulos/inventarios/conteos.js).
  'inventario.conteos': {modulo: 'inventarios', titulo: 'Conteos cíclicos', leer: [...LEER, 'inventario.politica_conteos'],
    escribir: ['inventario.politica_conteos'],
    // David, 2026-12-18: toda diferencia de conteo la aprueba otra persona, sin interruptor; requiere_aprobacion,
    // aprobador_distinto y tolerancia_pct ya no aplican. Se aceptan para leer versiones guardadas antes y se descartan al
    // validar, así que una versión nueva nunca las guarda (no dejan en la bitácora una regla que parezca apagada).
    esquema: z.strictObject({requiere_aprobacion: z.boolean().optional(), aprobador_distinto: z.boolean().optional(), tolerancia_pct: decimal(0, 100).optional(),
      conteo_ciego: z.boolean()}).transform(({conteo_ciego}) => ({conteo_ciego}))},
  // Reutilización del material entregado al corregir una orden o devuelto (política aprobada por David el 2026-10-04): cada
  // criterio aplica a una categoría (familia) o a un artículo; el del artículo manda. Indica qué verifica Calidad, si lo
  // devuelto entra retenido a evaluación y cómo se mide (conteo, pesaje o volumen en la unidad de existencia o en su
  // presentación de compra; «no_soportado» = el material necesita un método que el sistema aún no tiene y su recepción queda
  // «sin cuantificar»). Sin criterio aplicable, Calidad evalúa manualmente (resultado y justificación obligatorios) y lo
  // devuelto entra a cuarentena. El código no trae criterios: los define el laboratorio.
  'inventario.reutilizacion': {modulo: 'inventarios', titulo: 'Reutilización de material entregado o devuelto', leer: [...LEER, 'calidad.leer'],
    escribir: [...ESCRIBIR, 'calidad.configurar'],
    esquema: z.strictObject({criterios: z.array(z.strictObject({
      categoria: z.string().trim().min(1).max(40).nullable(), articulo: z.string().trim().min(1).max(40).nullable(),
      criterio: z.string().trim().min(1).max(500), requiere_evaluacion: z.boolean(), metodo_medicion: z.enum(['conteo', 'pesaje', 'volumen', 'no_soportado']),
    }).refine(x => (x.categoria === null) !== (x.articulo === null), 'cada criterio aplica a una categoría o a un artículo')).max(200)})
      .refine(v => new Set(v.criterios.map(x => x.articulo ? `a:${x.articulo}` : `c:${x.categoria}`)).size === v.criterios.length,
        'hay dos criterios para la misma categoría o el mismo artículo')},
  // D2 (b) (David, 2026-10-04): días sin avance para detectar las órdenes aprobadas con material reservado que nadie cancela.
  // Pasado el plazo, la orden aparece en «Órdenes sin avance» y la evaluación avisa a quien puede cancelarla. Nada se libera
  // solo: cancelar es decisión de Coordinación (D2 a). El plazo lo define el laboratorio.
  'inventario.reservas': {modulo: 'inventarios', titulo: 'Órdenes sin avance con material reservado', leer: [...LEER, 'ordenes.revisar', 'ordenes.cancelar'],
    escribir: [...ESCRIBIR, 'produccion.configurar'],
    esquema: z.strictObject({dias_sin_avance: entero(1, 365)})},
  // Compras: aprobación de solicitudes y órdenes de compra, segregación y tolerancia de sobre-recepción contra la OC (%). La
  // administra solo `inventario.politica_compras` (decisión del 2026-10-04, migración 043): comprar ni configurar el
  // inventario dan acceso a la política de aprobación.
  'inventario.compras': {modulo: 'inventarios', titulo: 'Compras', leer: ['inventario.comprar', 'inventario.costos', 'inventario.aprobar_compras',
    'inventario.politica_compras', 'configuracion.leer'],
    escribir: ['inventario.politica_compras'],
    esquema: z.strictObject({requiere_aprobacion: z.boolean(), aprobador_distinto: z.boolean(), tolerancia_recepcion_pct: decimal(0, 100)})},
};
