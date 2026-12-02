import {ambito} from './ajustes/index.js';
import {UMBRAL_RESGUARDO_HORAS} from './modulos/logistica/horas-habiles.js';

// CAP-04 (David, 2026-11-27): valores iniciales de tres ajustes (y el de Calidad, PRO-02 B) de Configuración que el sistema necesita para operar el
// alta y la baja de clientes y el crédito. Son los mismos de la semilla de desarrollo; el laboratorio los edita en
// Configuración (cada edición es una versión nueva con su motivo). `npm run instalar` los carga con la revisión 1 de cada
// ámbito; la semilla de desarrollo reutiliza estos mismos contenidos. La clave interna «inactivo» se muestra como «Baja».
export const MOTIVO_AJUSTES_FABRICA = 'Valores iniciales CAP-04 (David, 2026-11-27); editables en Configuración';
// Motivo propio de los ámbitos que no vienen de CAP-04: Calidad nace estricta por PRO-02 opción B (David, 2026-10-30).
export const MOTIVOS_AJUSTES_FABRICA = Object.freeze({
  'calidad.no_conformidades': 'Valores iniciales PRO-02 B (David, 2026-10-30); editables en Configuración',
  'laboratorio.calendario': 'Calendario del laboratorio (David, 2026-12-01): lunes a viernes, de 8:00 a 18:30; editable en Configuración',
  'logistica.resguardo': 'Valor de fábrica DV-1201-09 (David, 2026-12-01): 48 horas hábiles; editable en Configuración',
});
export const motivoDeFabrica = scope => MOTIVOS_AJUSTES_FABRICA[scope] ?? MOTIVO_AJUSTES_FABRICA;

export const AJUSTES_DE_FABRICA = Object.freeze({
  'clientes.estados': {
    prospecto: {descripcion: 'Sin órdenes aún', bloquea_aprobacion: false},
    activo: {descripcion: 'Operación normal', bloquea_aprobacion: false},
    suspendido: {descripcion: 'Pausa temporal de servicio y facturación', bloquea_aprobacion: true},
    inactivo: {descripcion: 'No recibe nuevas órdenes', bloquea_aprobacion: true},
  },
  'clientes.transiciones': {
    estados_iniciales: ['prospecto', 'activo'],
    transiciones: {
      prospecto: ['activo', 'inactivo'],
      activo: ['suspendido', 'inactivo'],
      suspendido: ['activo', 'inactivo'],
      inactivo: ['activo'],
    },
  },
  'finanzas.credito': {dias_credito_default: 30, avisar_tope_credito: true, bloquear_con_vencido: false},
  // PRO-02 opción B (David, 2026-10-30; CX-04): Calidad nace estricta. El material incompleto bloquea la inspección, la
  // no conformidad exige causa y el retrabajo regresa la unidad a su estación; el laboratorio puede aflojarlo en Configuración.
  // Todo regreso de unidad exige produccion.supervisar, salvo el retrabajo de Calidad con no conformidad (AUD-103; David, 2026-11-30:
  // dominio/flujo.js, regresarUnidad).
  'calidad.no_conformidades': {exigir_causa: true, retrabajo_regresa_a_estacion: true, materiales_incompletos: 'bloquear'},
  // DV-1201-10 (David, 2026-12-01): dato del laboratorio, no de la migración. Trabaja de lunes a viernes (1 a 5), de 8:00 a 18:30, sin feriados
  // capturados todavía (se agregan en Configuración › Calendario laboral). Lo usan Captura (días) y el aviso de Resguardo (días y horario).
  'laboratorio.calendario': {vigente_desde: '2026-12-01', dias_laborables: [1, 2, 3, 4, 5], dias_no_laborables: [], dias_abiertos_extraordinarios: [],
    horario_inicio: '08:00', horario_fin: '18:30'},
  // DV-1201-09 (David, 2026-12-01): el umbral del aviso de Resguardo viene de fábrica en 48 horas hábiles; el laboratorio lo ajusta.
  // Una sola fuente: la constante de horas-habiles.js, que también es el respaldo del código si el ajuste no existe.
  'logistica.resguardo': {umbral_horas: UMBRAL_RESGUARDO_HORAS},
});

// Valida cada contenido con el esquema zod del ámbito (el mismo que usa Configuración al guardar).
export function validarAjustesDeFabrica() {
  for (const [scope, payload] of Object.entries(AJUSTES_DE_FABRICA)) {
    const def = ambito(scope);
    if (!def) throw new Error(`Ámbito desconocido: ${scope}`);
    def.esquema.parse(payload);
  }
}
