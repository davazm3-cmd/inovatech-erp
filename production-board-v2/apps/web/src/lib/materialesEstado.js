// Presentación del estado de materiales de una orden o UP (el estado lo calcula el servidor: `materials_status`).
// Solo etiquetas y tonos; sin datos.

// ── Etiquetas / tonos para chips de estado de materiales ──
export const MATERIAL_ESTADO_CHIP = {
  'sin-demanda': { label: 'Sin material', tone: 'slate', dot: 'bg-slate-400' },
  // D1 (David, 2026-10-04): la reserva nace al aprobar; antes, la demanda queda congelada sin comprometer existencia.
  'por-reservar': { label: 'Se reserva al aprobar', tone: 'teal', dot: 'bg-teal-400' },
  // H-13 (auditoría del 2026-10-06): Inventarios aún no procesa la demanda congelada (en curso, en reintento o en cuarentena).
  // No es «sin material»: lo reservado todavía no es toda la demanda.
  'demanda-pendiente': { label: 'Demanda en proceso', tone: 'amber', dot: 'bg-amber-500',
    hint: 'Inventarios aún no procesa la demanda de material (en curso, en reintento o en cuarentena)' },
  pendiente: { label: 'Material pendiente', tone: 'amber', dot: 'bg-amber-500' },
  reservado: { label: 'Material reservado', tone: 'blue', dot: 'bg-blue-500' },
  // «surtido»: todo lo reservado se entregó a la custodia de producción, pero el consumo registrado no cubre la demanda
  // o queda material entregado por resolver.
  surtido: { label: 'Material entregado', tone: 'violet', dot: 'bg-violet-500' },
  consumido: { label: 'Material consumido', tone: 'emerald', dot: 'bg-emerald-500' },
  'sin-trazabilidad': { label: 'Sin trazabilidad', tone: 'red', dot: 'bg-red-500' },
  'lote-alerta': { label: 'Lote por caducar', tone: 'orange', dot: 'bg-orange-500' },
  incompleto: { label: 'Material incompleto', tone: 'amber', dot: 'bg-amber-500' },
};

// ── Indicadores visuales compactos para listado / cards ──
export const MATERIAL_FLAGS_CHIP = {
  reservado: { label: 'Reservado', tone: 'blue' },
  incompleto: { label: 'Incompleto', tone: 'amber' },
  'sin-trazabilidad': { label: 'Sin trazabilidad', tone: 'red' },
  'lote-alerta': { label: 'Lote por caducar', tone: 'orange' },
  pendiente: { label: 'Consumo pendiente', tone: 'amber' },
  consumido: { label: 'Consumido', tone: 'emerald' },
  surtido: { label: 'Entregado', tone: 'violet' },
};

// Mapa de tono → clases Tailwind para badges (coherente con el resto del app).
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

export const toneBadge = (tone) => TONE_BADGE[tone] || TONE_BADGE.slate;

// Tono → clase de texto (para valores numéricos coloreados). Estático para
// que Tailwind JIT no lo purgue.
export const TONE_TEXT = {
  blue: 'text-blue-700',
  teal: 'text-teal-700',
  amber: 'text-amber-700',
  orange: 'text-orange-700',
  red: 'text-red-700',
  emerald: 'text-emerald-700',
  slate: 'text-slate-700',
  violet: 'text-violet-700',
};

export const toneText = (tone) => TONE_TEXT[tone] || '';
