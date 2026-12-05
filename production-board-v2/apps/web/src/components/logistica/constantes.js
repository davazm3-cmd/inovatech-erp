// Constantes de PRESENTACIÓN del módulo Logística (etiquetas y tonos). No contienen datos ni reglas de negocio:
// los estados, etapas y permisos los decide el servidor (/api/v1/logistica/*). Sustituyen a los enums del mock
// del prototipo (`@/data/logistica`, retirado).
export const CURRENCY = 'MXN';
export const LOCALE = 'es-MX';

// Etapas del Tablero, DERIVADAS en el servidor de hechos (trabajo listo, envío, bultos, celda, ruta, acuse). `tab` es la vista
// donde se hace el paso (SPEC-LOGISTICA RL-20); los nombres son los llanos de D-L9.
export const ETAPAS = {
  liberar: { label: 'Por liberar', tone: 'slate', paso: 1, tab: null },
  consolidar: { label: 'Armar envío', tone: 'blue', paso: 2, tab: 'envios' },
  empacar: { label: 'Empacar', tone: 'violet', paso: 3, tab: 'envios' },
  ubicar: { label: 'Ubicar', tone: 'amber', paso: 4, tab: 'almacen' },
  rutear: { label: 'Asignar a ruta', tone: 'sky', paso: 5, tab: 'rutas' },
  entregar: { label: 'Entregar', tone: 'emerald', paso: 6, tab: 'entregas' },
  resolver: { label: 'Resolver', tone: 'red', paso: 7, tab: 'envios' },
};
export const ETAPA_ORDER = ['liberar', 'consolidar', 'empacar', 'ubicar', 'rutear', 'entregar', 'resolver'];

export const TONE_BADGE = {
  slate: 'border-slate-200 bg-slate-50 text-slate-700',
  blue: 'border-blue-200 bg-blue-50 text-blue-700',
  sky: 'border-sky-200 bg-sky-50 text-sky-700',
  emerald: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  amber: 'border-amber-200 bg-amber-50 text-amber-700',
  orange: 'border-orange-200 bg-orange-50 text-orange-700',
  red: 'border-red-200 bg-red-50 text-red-700',
  violet: 'border-violet-200 bg-violet-50 text-violet-700',
};
export const TONE_DOT = {
  slate: 'bg-slate-400', blue: 'bg-blue-500', sky: 'bg-sky-500', emerald: 'bg-emerald-500', amber: 'bg-amber-500',
  orange: 'bg-orange-500', red: 'bg-red-500', violet: 'bg-violet-500',
};

// Estado de una parada / acuse de entrega (no equivale a pago).
export const ENTREGA_ESTADOS = {
  pendiente: { label: 'Pendiente', tone: 'amber' },
  en_ruta: { label: 'En ruta', tone: 'sky' },
  entregado: { label: 'Entregado', tone: 'emerald' },
  parcial: { label: 'Entrega parcial', tone: 'violet' },
  devuelto: { label: 'Devuelto', tone: 'orange' },
  incidencia: { label: 'Incidencia', tone: 'red' },
};

// Custodia de efectivo (no es conciliación ni pago).
export const COBRO_ESTADOS = {
  en_custodia: { label: 'En custodia', tone: 'amber' },
  entregado: { label: 'Entregado a Finanzas', tone: 'sky' },
  recibido: { label: 'Recibido por Finanzas', tone: 'blue' },
  diferencia: { label: 'Con diferencia', tone: 'red' },
  conciliado: { label: 'Conciliado', tone: 'emerald' },
};

export const PRIORIDADES = {
  alta: { label: 'Alta', tone: 'orange' },
  normal: { label: 'Normal', tone: 'slate' },
};

export const RECOLECCION_ESTADOS = {
  programada: { label: 'Programada', tone: 'slate' },
  en_ruta: { label: 'En ruta', tone: 'blue' },
  recolectada: { label: 'Recolectada', tone: 'violet' },
  recibida: { label: 'Recibida', tone: 'emerald' },
  cancelada: { label: 'Cancelada', tone: 'red' },
};

export const RUTA_ESTADOS = {
  borrador: { label: 'Borrador', tone: 'slate' },
  publicada: { label: 'Publicada', tone: 'emerald' },
  en_ruta: { label: 'En ruta', tone: 'sky' },
  cerrada: { label: 'Cerrada', tone: 'violet' },
  cancelada: { label: 'Cancelada', tone: 'red' },
};

// Aviso entre la página del módulo y el resumen lateral: tras cada comando se vuelve a pedir el resumen.
export const EVENTO_CAMBIO = 'logistica:cambio';
export function avisarCambio() {
  try { window.dispatchEvent(new CustomEvent(EVENTO_CAMBIO)); } catch { /* sin ventana (pruebas) */ }
}

// Nombres de las vistas (SPEC-LOGISTICA RL-01 y D-L9); la lista y el orden de la barra están en LogisticaPage (TABS).
export const NOMBRE_VISTA = {
  tablero: 'Tablero', envios: 'Envíos', rutas: 'Rutas', entregas: 'Entregas', recolecciones: 'Recolecciones', acuses: 'Acuses',
  almacen: 'Almacén de salida', caja: 'Caja', custodia: 'Cadena de custodia', alertas: 'Alertas',
};
