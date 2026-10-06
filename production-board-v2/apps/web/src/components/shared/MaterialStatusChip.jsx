import { cn } from '@/lib/utils';
import {
  MATERIAL_ESTADO_CHIP,
  MATERIAL_FLAGS_CHIP,
  toneBadge,
} from '@/lib/materialesEstado';

// Chip compacto de estado principal de materiales para listado / cards / Kanban.
export const MaterialStatusChip = ({ estado, size = 'sm' }) => {
  const chip = MATERIAL_ESTADO_CHIP[estado] || MATERIAL_ESTADO_CHIP['sin-demanda'];
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full border font-medium',
        toneBadge(chip.tone),
        size === 'sm' ? 'px-1.5 py-0.5 text-[10px]' : 'px-2 py-0.5 text-[11px]',
      )}
      title={chip.hint ?? chip.label}
    >
      <span className={cn('h-1.5 w-1.5 rounded-full', chip.dot)} />
      {chip.label}
    </span>
  );
};

// Conjunto de indicadores visuales (flags) para cards / tarjetas móviles.
export const MaterialFlags = ({ flags, max = 4 }) => {
  if (!flags || flags.length === 0) return null;
  const shown = flags.slice(0, max);
  return (
    <div className="flex flex-wrap items-center gap-1">
      {shown.map((f) => {
        const c = MATERIAL_FLAGS_CHIP[f];
        if (!c) return null;
        return (
          <span
            key={f}
            className={cn(
              'inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-[10px] font-medium',
              toneBadge(c.tone),
            )}
          >
            {c.label}
          </span>
        );
      })}
      {flags.length > max && (
        <span className="text-[10px] text-muted-foreground">+{flags.length - max}</span>
      )}
    </div>
  );
};

export default MaterialStatusChip;
