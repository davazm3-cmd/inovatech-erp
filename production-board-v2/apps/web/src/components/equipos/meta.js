// Metadatos de PRESENTACIÓN del módulo Equipos (etiquetas y tonos). Los datos vienen del API (/api/v1/equipos…);
// el catálogo de tipos es configurable (catálogo técnico `tipos_equipo`): aquí solo hay tonos/íconos por código conocido.
import { formatCurrency } from '@/lib/format';
import { fechaHora } from '@/lib/fechas';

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
  blue: 'bg-blue-500', teal: 'bg-teal-500', amber: 'bg-amber-500', orange: 'bg-orange-500',
  red: 'bg-red-500', emerald: 'bg-emerald-500', slate: 'bg-slate-500', violet: 'bg-violet-500',
};

// Tono por código de tipo conocido (los tipos nuevos del catálogo usan el tono neutro).
export const TIPO_TONE = {
  fresadora: 'blue', escaner: 'violet', impresora3d: 'teal', horno: 'orange', compresor: 'slate',
  sinterizador: 'amber', arenadora: 'slate', pulidora: 'emerald',
};

// Nombres visibles decididos por David el 2026-12-03 (SPEC-EQUIPOS RE-43, §9-1).
// Estado operativo DERIVADO por el servidor (retirado > bloqueado > fallando > mantenimiento > disponible).
export const EQUIPO_STATUS = {
  disponible: { label: 'Disponible', tone: 'emerald' },
  mantenimiento: { label: 'En mantenimiento', tone: 'amber' },
  fallando: { label: 'Con falla', tone: 'orange' },
  bloqueado: { label: 'Bloqueado', tone: 'red' },
  retirado: { label: 'Dado de baja', tone: 'slate' },
};
export const EQUIPO_STATUS_ORDER = ['disponible', 'mantenimiento', 'fallando', 'bloqueado', 'retirado'];

// B3 (David, 2026-12-05): en Equipos solo el bloqueo va en rojo; la falla y la alerta alta van en naranja («Alta», no «Crítica»).
export const ALERT_LEVEL = {
  alta: { label: 'Alta', tone: 'orange' },
  media: { label: 'Advertencia', tone: 'amber' },
  baja: { label: 'Informativa', tone: 'slate' },
};
export const ALERT_ORIGEN = {
  falla: { label: 'Falla', tone: 'orange' },
  uso: { label: 'Por uso', tone: 'amber' },
  calendario: { label: 'Por calendario', tone: 'blue' },
  bloqueo: { label: 'Bloqueo', tone: 'red' },
};
export const LEVEL_ORDER = ['alta', 'media', 'baja'];

// Tipos del historial (eventos append-only del servidor).
export const HISTORIAL_TIPO = {
  falla: { label: 'Falla', tone: 'orange' },
  incidencia: { label: 'Incidencia', tone: 'amber' },
  reparacion: { label: 'Reparación', tone: 'orange' },
  mantenimiento: { label: 'Mantenimiento', tone: 'blue' },
  baja: { label: 'Baja', tone: 'slate' },
  bloqueo: { label: 'Bloqueo', tone: 'red' },
  liberacion: { label: 'Liberación', tone: 'emerald' },
  orden_abierta: { label: 'Orden abierta', tone: 'slate' },
  orden_iniciada: { label: 'Orden en proceso', tone: 'amber' },
  orden_cerrada: { label: 'Orden cerrada', tone: 'emerald' },
  orden_cancelada: { label: 'Orden cancelada', tone: 'slate' },
  plan: { label: 'Plan preventivo', tone: 'blue' },
  reprogramacion: { label: 'Reprogramación', tone: 'violet' },
  vida_util: { label: 'Vida útil', tone: 'violet' },
  alta: { label: 'Alta', tone: 'emerald' },
  edicion: { label: 'Edición de ficha', tone: 'slate' },
  reactivacion: { label: 'Reactivación', tone: 'emerald' },
};
export const HISTORIAL_TIPO_ORDER = ['falla', 'incidencia', 'reparacion', 'mantenimiento', 'baja', 'bloqueo', 'liberacion', 'orden_abierta',
  'orden_iniciada', 'orden_cerrada', 'orden_cancelada', 'plan', 'reprogramacion', 'vida_util', 'alta', 'edicion', 'reactivacion'];
// Estado de la orden ligada a un registro del historial (falla/incidencia → abierta, en proceso o resuelta).
export const ORDEN_ESTADO = {
  abierta: { label: 'Abierta', tone: 'orange' },
  en_proceso: { label: 'En proceso', tone: 'amber' },
  cerrada: { label: 'Resuelta', tone: 'emerald' },
  cancelada: { label: 'Cancelada', tone: 'slate' },
};
export const ORDEN_KIND = { preventivo: 'Preventivo', correctivo: 'Correctivo' };
export const ORDEN_ORIGEN = { plan: 'Plan preventivo', falla: 'Falla', incidencia: 'Incidencia', manual: 'Manual' };

export const BLOQUEO_ESTADO = {
  activo: { label: 'Activo', tone: 'red' },
  programado: { label: 'Programado', tone: 'amber' },
  vencido: { label: 'Vigencia vencida', tone: 'slate' },
  liberado: { label: 'Liberado', tone: 'emerald' },
};

export const RECOMENDACION_META = {
  continuar: { label: 'Continuar operación', tone: 'emerald' },
  evaluar: { label: 'Evaluar reposición', tone: 'amber' },
  reponer: { label: 'Reponer', tone: 'orange' },
};
export const DESGASTE_META = {
  bajo: { label: 'Desgaste bajo', tone: 'emerald' },
  moderado: { label: 'Desgaste moderado', tone: 'amber' },
  alto: { label: 'Desgaste alto', tone: 'orange' },
};

export const FRECUENCIA_UNIDAD = { dias: 'día(s)', semanas: 'semana(s)', meses: 'mes(es)' };
export const frecuenciaTexto = (p) => `Cada ${p.frequency_value} ${FRECUENCIA_UNIDAD[p.frequency_unit] ?? p.frequency_unit}`;

export const CONCEPTO_COSTO = {
  refaccion: 'Refacción',
  mano_obra: 'Mano de obra',
  otro: 'Otro',
};

// Importes: el servidor los envía como texto (numeric); aquí solo se formatean para mostrarlos.
export const money = (text) => (text === null || text === undefined ? '—' : formatCurrency(text, { currency: 'MXN', locale: 'es-MX' }));
export const fechaCorta = (iso) => fechaHora(iso);
export const fecha = (d) => d || '—';
