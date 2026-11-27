import {ambito} from './ajustes/index.js';

// CAP-04 (David, 2026-11-27): valores iniciales de tres ajustes de Configuración que el sistema necesita para operar el
// alta y la baja de clientes y el crédito. Son los mismos de la semilla de desarrollo; el laboratorio los edita en
// Configuración (cada edición es una versión nueva con su motivo). `npm run instalar` los carga con la revisión 1 de cada
// ámbito; la semilla de desarrollo reutiliza estos mismos contenidos. La clave interna «inactivo» se muestra como «Baja».
export const MOTIVO_AJUSTES_FABRICA = 'Valores iniciales CAP-04 (David, 2026-11-27); editables en Configuración';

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
});

// Valida cada contenido con el esquema zod del ámbito (el mismo que usa Configuración al guardar).
export function validarAjustesDeFabrica() {
  for (const [scope, payload] of Object.entries(AJUSTES_DE_FABRICA)) {
    const def = ambito(scope);
    if (!def) throw new Error(`Ámbito desconocido: ${scope}`);
    def.esquema.parse(payload);
  }
}
