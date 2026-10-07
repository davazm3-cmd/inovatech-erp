import { cn } from '@/lib/utils';
import { useEntorno } from '@/lib/session';

// Colores tonales para las métricas del sidebar contextual.
// Cada métrica es navegación rápida: filtra o abre la vista correspondiente.
export const TILE_TONE = {
  neutral: { base: 'border-border bg-background', value: 'text-foreground', label: 'text-muted-foreground', active: 'border-primary/50 bg-accent ring-1 ring-primary/30' },
  blue: { base: 'border-blue-200 bg-blue-50/60', value: 'text-blue-700', label: 'text-blue-600/80', active: 'border-blue-400 bg-blue-50 ring-1 ring-blue-300' },
  amber: { base: 'border-amber-200 bg-amber-50/60', value: 'text-amber-700', label: 'text-amber-700/80', active: 'border-amber-400 bg-amber-50 ring-1 ring-amber-300' },
  revision: { base: 'border-[#a8dcff] bg-[#f0faff]', value: 'text-[#17426c]', label: 'text-[#45677f]', active: 'border-[#70bfff] bg-[#e2f4ff] ring-1 ring-[#a8dcff]' },
  aprobada: { base: 'border-[#7bb5ff] bg-[#c3dbff]', value: 'text-[#17488a]', label: 'text-[#285a96]', active: 'border-[#5d9ff0] bg-[#b5d3ff] ring-1 ring-[#7bb5ff]' },
  proceso: { base: 'border-[#ffe17a] bg-[#fffbe0]', value: 'text-[#786000]', label: 'text-[#8a721c]', active: 'border-[#f4d24d] bg-[#fff8c9] ring-1 ring-[#ffe17a]' },
  terminada: { base: 'border-[#9eeec0] bg-[#f2fff7]', value: 'text-[#187044]', label: 'text-[#287b50]', active: 'border-[#70dfa0] bg-[#e5fff0] ring-1 ring-[#9eeec0]' },
  entregada: { base: 'border-[#50dda0] bg-[#c1f5da]', value: 'text-[#12663d]', label: 'text-[#187044]', active: 'border-[#36ce88] bg-[#b2f0d0] ring-1 ring-[#50dda0]' },
  orange: { base: 'border-orange-200 bg-orange-50/60', value: 'text-orange-700', label: 'text-orange-700/80', active: 'border-orange-400 bg-orange-50 ring-1 ring-orange-300' },
  red: { base: 'border-red-200 bg-red-50/60', value: 'text-red-700', label: 'text-red-600/80', active: 'border-red-400 bg-red-50 ring-1 ring-red-300' },
  teal: { base: 'border-teal-200 bg-teal-50/60', value: 'text-teal-700', label: 'text-teal-700/80', active: 'border-teal-400 bg-teal-50 ring-1 ring-teal-300' },
  emerald: { base: 'border-emerald-200 bg-emerald-50/60', value: 'text-emerald-700', label: 'text-emerald-700/80', active: 'border-emerald-400 bg-emerald-50 ring-1 ring-emerald-300' },
  slate: { base: 'border-slate-200 bg-slate-50/60', value: 'text-slate-700', label: 'text-slate-600/80', active: 'border-slate-400 bg-slate-50 ring-1 ring-slate-300' },
  violet: { base: 'border-violet-200 bg-violet-50/60', value: 'text-violet-700', label: 'text-violet-700/80', active: 'border-violet-400 bg-violet-50 ring-1 ring-violet-300' },
};

export function MetricTile({ value, label, tone = 'neutral', active, onClick, hint }) {
  const t = TILE_TONE[tone] || TILE_TONE.neutral;
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      title={hint || `Filtrar: ${label}`}
      className={cn(
        'rounded-lg border p-2.5 text-left transition-all',
        'hover:border-primary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
        'active:scale-[0.98]',
        t.base,
        active && t.active,
      )}
    >
      <p className={cn('font-mono text-lg font-semibold leading-none', t.value)}>{value}</p>
      <p className={cn('mt-1.5 text-[10px] leading-tight', t.label)}>{label}</p>
    </button>
  );
}

export function SectionLabel({ children, action }) {
  return (
    <div className="flex items-center justify-between">
      <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
        {children}
      </p>
      {action}
    </div>
  );
}

export function LoadBar({ label, count, max, bar = 'bg-primary' }) {
  const pct = Math.max(count > 0 ? 8 : 0, Math.round((count / max) * 100));
  return (
    <div className="flex items-center gap-2.5">
      <span className="w-20 shrink-0 truncate text-[11px] text-muted-foreground">{label}</span>
      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
        <div className={cn('h-full rounded-full transition-all duration-500', bar)} style={{ width: `${pct}%` }} />
      </div>
      <span className="w-5 shrink-0 text-right font-mono text-[11px] font-semibold">{count}</span>
    </div>
  );
}

export function InfoCard({ icon: Icon, title, children }) {
  return (
    <div className="rounded-lg border bg-background p-3">
      <div className="flex items-center gap-2 text-xs font-semibold">
        {Icon && <Icon className="h-3.5 w-3.5 text-primary" />}
        {title}
      </div>
      {children && <div className="mt-1.5 text-[11px] text-muted-foreground">{children}</div>}
    </div>
  );
}

export function todayLabel() {
  return new Intl.DateTimeFormat('es-ES', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date());
}

// Rótulo de datos de ejemplo: solo en el entorno de desarrollo (FUN-11, UX-17). En producción las cifras son reales y no
// se rotulan; el entorno lo informa la API (sesión), como el aviso superior (AvisoEntorno).
export function EjemploNote() {
  const entorno = useEntorno();
  if (entorno !== 'desarrollo') return null;
  return <p className="pt-1 text-[10px] text-muted-foreground/60" data-testid="nota-datos-ejemplo">Datos de ejemplo · LAB INOVATECH</p>;
}
