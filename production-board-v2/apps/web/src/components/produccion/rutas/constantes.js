// Constantes de presentación del módulo Rutas de producción (sin datos: todo lo operativo viene del API).

export const TIPOS_NODO = {
  obligatorio: { label: 'Obligatorio', tone: 'blue' },
  opcional: { label: 'Opcional', tone: 'slate' },
  condicional: { label: 'Condicional', tone: 'amber' },
  paralelo: { label: 'Paralelo', tone: 'violet' },
  decision: { label: 'Decisión', tone: 'orange' },
};

export const TIPOS_ESTACION = {
  operativa: { label: 'Operativa', tone: 'slate' },
  calidad: { label: 'Calidad', tone: 'emerald' },
  entrega: { label: 'Entrega', tone: 'blue' },
};

export const ESTADO_VERSION = {
  publicada: { label: 'Publicada', tone: 'emerald' },
  borrador: { label: 'Borrador', tone: 'amber' },
  archivada: { label: 'Archivada', tone: 'slate' },
};

export const ESTADO_NODO = {
  completado: { label: 'Completado', tone: 'emerald' },
  en_proceso: { label: 'En proceso', tone: 'blue' },
  lista: { label: 'Lista para entrega', tone: 'emerald' },
  pendiente: { label: 'Pendiente', tone: 'slate' },
  omitido: { label: 'Omitido', tone: 'orange' },
  cancelada: { label: 'Cancelada con su orden', tone: 'red' },
};

export const TIPO_REGRESO = {
  'retorno-operativo': 'Retorno operativo',
  retrabajo: 'Retrabajo',
  'correccion-ubicacion': 'Corrección de ubicación',
  'movimiento-excepcional': 'Movimiento excepcional',
};

export const ESTADO_RESERVA = {
  reservada: 'Reservada',
  faltante: 'Faltante',
  surtida: 'Surtida',
  cancelada: 'Cancelada',
};

export const TONE_BADGE = {
  blue: 'border-blue-200 bg-blue-50 text-blue-700',
  teal: 'border-teal-200 bg-teal-50 text-teal-700',
  amber: 'border-amber-200 bg-amber-50 text-amber-700',
  orange: 'border-orange-200 bg-orange-50 text-orange-700',
  red: 'border-red-200 bg-red-50 text-red-700',
  emerald: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  slate: 'border-slate-200 bg-slate-50 text-slate-700',
  violet: 'border-violet-200 bg-violet-50 text-violet-700',
};

export const TONE_DOT = {
  blue: 'bg-blue-500',
  teal: 'bg-teal-500',
  amber: 'bg-amber-500',
  orange: 'bg-orange-500',
  red: 'bg-red-500',
  emerald: 'bg-emerald-500',
  slate: 'bg-slate-400',
  violet: 'bg-violet-500',
};

export const toneBadge = (tone) => TONE_BADGE[tone] || TONE_BADGE.slate;
export const toneDot = (tone) => TONE_DOT[tone] || TONE_DOT.slate;

// Código de línea → categoría del distintivo de especialidad (solo color; el texto es la etiqueta real de la línea).
// «implanto» (línea) y «implantologia» (distintivo) se mapean de forma explícita (SPEC-02 §9.4).
export const categoriaDeLinea = (code) => ({ fija: 'fija', removible: 'removible', implanto: 'implantologia', barras: 'barras' }[code] || 'otros');

// Instantes ISO del servidor presentados en la zona del laboratorio (la sesión la informa; nunca la del navegador).
export const fechaHora = (iso, timeZone) => {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('es-MX', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', ...(timeZone ? { timeZone } : {}) });
};
export const fecha = (iso, timeZone) => {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleDateString('es-MX', { year: 'numeric', month: '2-digit', day: '2-digit', ...(timeZone ? { timeZone } : {}) });
};

// Cantidad decimal que llega como texto (numeric de PostgreSQL): solo se recortan ceros a la derecha para mostrarla.
export const cantidad = (texto) => {
  if (texto === null || texto === undefined) return '—';
  const t = String(texto);
  return t.includes('.') ? t.replace(/0+$/, '').replace(/\.$/, '') : t;
};
