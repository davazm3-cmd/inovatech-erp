import { CATEGORIES, specialtyChip } from '@/lib/orderConfig';
import { cn } from '@/lib/utils';

/**
 * Badge de especialidad / tipo de trabajo con color distintivo y consistente
 * en toda la app (Órdenes, Producción, Calidad, Logística, Finanzas y BI).
 *
 * Sistema de color (sutil, SaaS premium):
 *   - Fija          → azul/slate
 *   - Removible     → morado suave
 *   - Implantología → verde/teal
 *   - Barras        → ámbar
 *   - otra          → gris neutro
 *
 * Reglas UX:
 *   - No depende solo del color: siempre muestra el texto de la especialidad.
 *   - Estos colores son EXCLUSIVOS de especialidad; no se mezclan con los
 *     sistemas visuales de prioridad ni de estado.
 *
 * Props:
 *   - category: id de especialidad (fija | removible | implantologia | barras | otros)
 *   - label:    texto a mostrar (opcional; por defecto CATEGORIES[category].label)
 *   - size:     "sm" (compacto, listados/cards) | "md" (detalle)
 *   - className: clases extra
 */
export const SpecialtyBadge = ({ category, label, size = 'sm', className }) => {
  const meta = CATEGORIES[category] || CATEGORIES.otros;
  const text = label || meta.label || 'Otros';
  const chip = specialtyChip(category);
  const sizing =
    size === 'md'
      ? 'px-2 py-0.5 text-[11px]'
      : 'px-1.5 py-0.5 text-[10px]';
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-md border font-medium',
        chip,
        sizing,
        className,
      )}
    >
      {text}
    </span>
  );
};

export default SpecialtyBadge;
