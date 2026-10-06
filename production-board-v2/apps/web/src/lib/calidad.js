// Vocabulario de Calidad alineado con los valores del API (estados y severidades tal como se guardan).
export const PRODUCTION_STATUS = {
  'en-produccion': { label: 'En producción', tone: 'blue' },
  completada: { label: 'Producción completada', tone: 'teal' },
};

export const QUALITY_STATUS = {
  pendiente: { label: 'Pendiente de inspección', tone: 'amber' },
  'en-inspeccion': { label: 'En inspección', tone: 'blue' },
  liberada: { label: 'Calidad liberada', tone: 'emerald' },
  rechazada: { label: 'No conforme', tone: 'red' },
};

export const DELIVERY_STATUS = {
  pendiente: { label: 'Entrega pendiente', tone: 'slate' },
  entregada: { label: 'Entregada', tone: 'emerald' },
};

// Tonos → clases Tailwind para badges y puntos (coherente con el resto de la interfaz).
export const TONE_BADGE = {
  blue: 'border-blue-200 bg-blue-50 text-blue-700',
  teal: 'border-teal-200 bg-teal-50 text-teal-700',
  amber: 'border-amber-200 bg-amber-50 text-amber-700',
  orange: 'border-orange-200 bg-orange-50 text-orange-700',
  red: 'border-red-200 bg-red-50 text-red-700',
  emerald: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  slate: 'border-slate-200 bg-slate-50 text-slate-700',
};

export const TONE_DOT = {
  blue: 'bg-blue-500',
  teal: 'bg-teal-500',
  amber: 'bg-amber-500',
  orange: 'bg-orange-500',
  red: 'bg-red-500',
  emerald: 'bg-emerald-500',
  slate: 'bg-slate-400',
};

export const SEVERIDAD_NC = {
  menor: { label: 'Menor', tone: 'amber' },
  mayor: { label: 'Mayor', tone: 'orange' },
  critica: { label: 'Crítica', tone: 'red' },
};

export const ESTADO_NC = {
  abierta: { label: 'Abierta', tone: 'red' },
  en_revision: { label: 'En revisión', tone: 'amber' },
  cerrada: { label: 'Cerrada', tone: 'emerald' },
};

export const ESTADO_RETRABAJO = {
  pendiente: { label: 'Pendiente', tone: 'amber' },
  en_proceso: { label: 'En proceso', tone: 'blue' },
  completado: { label: 'Completado', tone: 'emerald' },
  cancelado: { label: 'Cancelado con su orden', tone: 'slate' },
};

export const ORIGEN_RETRABAJO = {
  'no-conformidad': 'No conformidad',
  inspeccion: 'Inspección',
  'solicitud-clinica': 'Solicitud clínica',
  'regreso-tablero': 'Regreso desde el tablero',
};

export const fmtFechaHora = (iso) =>
  iso ? new Date(iso).toLocaleString('es-MX', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—';
export const fmtFecha = (iso) => (iso ? new Date(iso).toLocaleDateString('es-MX', { day: '2-digit', month: 'short', year: 'numeric' }) : '—');
