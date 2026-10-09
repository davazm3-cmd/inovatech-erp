// Etiquetas y tonos de Destajo y Nómina productiva (presentación). Producción → Destajo, Finanzas → Nómina productiva y el
// formato de destajo leen el servidor (/api/v1/destajo/*, /api/v1/nomina/*); de aquí solo toman estas etiquetas y tonos.
// H-104 (auditoría 2026-10-06, etapa 6): se retiraron los datos ficticios del prototipo (empleados, tarifas, cortes y pagos de
// ejemplo) que ya nadie importaba.

export const ESTADO_CORTE = {
  pendiente: { label: 'Pendiente', tone: 'amber' },
  'en-revision': { label: 'En revisión', tone: 'blue' },
  aprobado: { label: 'Aprobado', tone: 'sky' },
  pagado: { label: 'Pagado', tone: 'emerald' },
};

export const COMPLETITUD_LABEL = {
  completa: { label: 'Completa', tone: 'emerald' },
  parcial: { label: 'Parcial', tone: 'amber' },
  pendiente: { label: 'Pendiente', tone: 'slate' },
};

export const TONE_BADGE = {
  slate: 'border-slate-200 bg-slate-50 text-slate-700',
  blue: 'border-blue-200 bg-blue-50 text-blue-700',
  sky: 'border-sky-200 bg-sky-50 text-sky-700',
  emerald: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  amber: 'border-amber-200 bg-amber-50 text-amber-700',
  orange: 'border-orange-200 bg-orange-50 text-orange-700',
  red: 'border-red-200 bg-red-50 text-red-700',
  violet: 'border-violet-200 bg-violet-50 text-violet-700',
  teal: 'border-teal-200 bg-teal-50 text-teal-700',
};

export const TONE_DOT = {
  slate: 'bg-slate-400',
  blue: 'bg-blue-500',
  sky: 'bg-sky-500',
  emerald: 'bg-emerald-500',
  amber: 'bg-amber-500',
  orange: 'bg-orange-500',
  red: 'bg-red-500',
  violet: 'bg-violet-500',
  teal: 'bg-teal-500',
};
