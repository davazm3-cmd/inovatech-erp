import {z} from 'zod';

// Ámbitos de configuración de Logística. Son políticas del laboratorio (no constantes de código): la semilla del
// entorno erp carga valores de EJEMPLO SINTÉTICOS tomados del prototipo y los rotula como tales. Sin versión vigente,
// el comando que necesita el ámbito responde 409 CONFIGURACION_PENDIENTE. Configuración (otra persona) puede editar
// estos ámbitos con el endpoint genérico /api/v1/configuracion/ajustes/:scope; no debe redefinirlos.
const texto = (max = 200) => z.string().trim().min(1).max(max);
const entero = (min, max) => z.number().int().min(min).max(max);
const decimal = (min, max) => z.number().min(min).max(max);
const codigo = z.string().regex(/^[a-z0-9][a-z0-9_-]{0,39}$/);
const hora = z.string().regex(/^([01][0-9]|2[0-3]):[0-5][0-9]$/);
const unicos = arr => new Set(arr.map(x => x.id)).size === arr.length;
const LEER = ['configuracion.leer', 'logistica.leer'];
const ESCRIBIR = ['configuracion.gestionar', 'logistica.configurar'];

export const AMBITOS = {
  'logistica.empaque': {modulo: 'logistica', titulo: 'Receta de empaque', leer: LEER, escribir: ESCRIBIR,
    // Pasos que se copian a cada bulto nuevo; sellar exige los obligatorios. El número de sello es opcional salvo que
    // se exija aquí. Los pasos del prototipo (caja rígida, bolsa anti-humedad, etiqueta, foto, sello) son de ejemplo.
    esquema: z.strictObject({
      receta: z.array(z.strictObject({id: codigo, etiqueta: texto(120), obligatorio: z.boolean()})).min(1).max(20).refine(unicos, 'pasos repetidos'),
      exigir_numero_sello: z.boolean(),
    })},
  'logistica.despacho': {modulo: 'logistica', titulo: 'Despacho, rutas y ventanas', leer: LEER, escribir: ESCRIBIR,
    // consolidar_por_ruta = «Consolidar entregas por ruta» (Configuración del prototipo): si es falso, un envío solo
    // agrupa unidades de una misma orden. ventana_preferida = «Ventana de entrega» (am | pm | flex), solo sugerencia.
    esquema: z.strictObject({
      consolidar_por_ruta: z.boolean(),
      capacidad_bultos_ruta: entero(1, 500),
      exceder_capacidad: z.enum(['bloquear', 'advertir']),
      exigir_ubicacion_antes_de_ruta: z.boolean(),
      ventana_preferida: z.enum(['am', 'pm', 'flex']),
      ventanas: z.array(z.strictObject({id: codigo, etiqueta: texto(60), inicio: hora, fin: hora}).refine(v => v.inicio < v.fin, 'ventana inválida'))
        .min(1).max(12).refine(unicos, 'ventanas repetidas'),
    })},
  'logistica.entrega': {modulo: 'logistica', titulo: 'Confirmación de entrega', leer: LEER, escribir: ESCRIBIR,
    // exigir_evidencia = «Confirmar recepción en clínica» (prototipo): además del nombre de quien recibe (siempre
    // obligatorio), exige al menos una foto o firma adjunta al envío después de cargarlo.
    esquema: z.strictObject({exigir_evidencia: z.boolean(), permitir_entrega_parcial: z.boolean()})},
  'logistica.alertas': {modulo: 'logistica', titulo: 'Umbrales de alertas logísticas', leer: LEER, escribir: ESCRIBIR,
    esquema: z.strictObject({
      horas_bulto_sin_ubicar: decimal(0.5, 720), horas_en_ruta_sin_acuse: decimal(0.5, 720),
      horas_efectivo_en_custodia: decimal(0.5, 720), horas_riesgo_entrega: decimal(0, 240),
      dias_recoleccion_sin_vincular: entero(1, 60),
    })},
  'logistica.transito': {modulo: 'logistica', titulo: 'Tránsito estimado por zona', leer: LEER, escribir: ESCRIBIR,
    // Estimación para la ETA del seguimiento (no hay GPS en este entorno). Zona = código del catálogo técnico `zonas`.
    esquema: z.strictObject({minutos_por_zona: z.record(codigo, entero(1, 1440)), minutos_por_defecto: entero(1, 1440).nullable()})},
  'logistica.paqueterias': {modulo: 'logistica', titulo: 'Paqueterías', leer: LEER, escribir: ESCRIBIR,
    // Paqueterías con las que el laboratorio envía bultos (método «paqueteria» del envío). SIN valor de fábrica: cuáles usa y su
    // enlace de rastreo los da el laboratorio. url_rastreo es opcional; si existe, debe ser https y llevar «{guia}», que se
    // sustituye por el número de guía del envío.
    esquema: z.strictObject({
      paqueterias: z.array(z.strictObject({
        id: codigo, nombre: texto(80),
        url_rastreo: z.string().trim().max(300).regex(/^https:\/\/[^\s{}]+\{guia\}[^\s{}]*$/, 'Debe ser una URL https que contenga {guia}').nullable(),
      })).max(30).refine(unicos, 'paqueterías repetidas'),
    })},
};
