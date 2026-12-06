import { cn } from '@/lib/utils';
import { conFechas } from '@/lib/fechas';
import {
  Boxes,
  Gem,
  FlaskConical,
  CircleDot,
  Wrench,
  Cog,
  Disc3,
  Palette,
} from 'lucide-react';
import { TONE_BADGE, TONE_DOT, STOCK_STATES, MOVEMENT_KINDS } from './meta';

export const toneBadge = (tone) => TONE_BADGE[tone] || TONE_BADGE.slate;
export const toneDot = (tone) => TONE_DOT[tone] || TONE_DOT.slate;

// Insignia genérica con tono (estados de reservas, conteos, compras…).
export const Pill = ({ meta, children, className }) => (
  <span className={cn('inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2 py-0.5 text-[10px] font-medium', toneBadge(meta?.tone), className)}>
    <span className={cn('h-1.5 w-1.5 rounded-full', toneDot(meta?.tone))} />
    {children ?? meta?.label}
  </span>
);

export const StateBadge = ({ state }) => {
  const meta = STOCK_STATES[state];
  if (!meta) return null;
  return <Pill meta={meta} />;
};

export const MovementBadge = ({ type }) => {
  const meta = MOVEMENT_KINDS[type];
  if (!meta) return <span className="text-[10px] text-muted-foreground">{type}</span>;
  return (
    <span className={cn('inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5 text-[10px] font-medium', toneBadge(meta.tone))}>
      <span className="font-mono font-semibold">{meta.sign}</span>
      {meta.label}
    </span>
  );
};

// Placeholder visual del artículo (no es una foto real; la clave viene del perfil del artículo).
const PHOTO_META = {
  zirconio: { icon: Gem, from: 'from-sky-100', to: 'to-sky-200', text: 'text-sky-700' },
  aleacion: { icon: Boxes, from: 'from-slate-200', to: 'to-slate-300', text: 'text-slate-700' },
  porcelana: { icon: Disc3, from: 'from-rose-100', to: 'to-rose-200', text: 'text-rose-700' },
  resina: { icon: FlaskConical, from: 'from-amber-100', to: 'to-amber-200', text: 'text-amber-700' },
  tornillo: { icon: Cog, from: 'from-violet-100', to: 'to-violet-200', text: 'text-violet-700' },
  disco: { icon: Disc3, from: 'from-emerald-100', to: 'to-emerald-200', text: 'text-emerald-700' },
  colorante: { icon: Palette, from: 'from-fuchsia-100', to: 'to-fuchsia-200', text: 'text-fuchsia-700' },
  fresa: { icon: Wrench, from: 'from-orange-100', to: 'to-orange-200', text: 'text-orange-700' },
  cabezal: { icon: CircleDot, from: 'from-blue-100', to: 'to-blue-200', text: 'text-blue-700' },
  yeso: { icon: Boxes, from: 'from-stone-100', to: 'to-stone-200', text: 'text-stone-700' },
  default: { icon: Boxes, from: 'from-slate-100', to: 'to-slate-200', text: 'text-slate-600' },
};
export const PHOTO_KEYS = Object.keys(PHOTO_META);

export const SkuPhoto = ({ photo, name, size = 'md' }) => {
  const meta = PHOTO_META[photo] || PHOTO_META.default;
  const Icon = meta.icon;
  const dims = size === 'lg' ? 'h-24 w-24' : size === 'sm' ? 'h-10 w-10' : 'h-14 w-14';
  const iconSize = size === 'lg' ? 'h-9 w-9' : size === 'sm' ? 'h-4 w-4' : 'h-6 w-6';
  return (
    <div className={cn('flex shrink-0 items-center justify-center rounded-lg bg-gradient-to-br', dims, meta.from, meta.to)} role="img" aria-label={`Ícono de ${name}`}>
      <Icon className={cn(iconSize, meta.text)} strokeWidth={1.6} />
    </div>
  );
};

export const Field = ({ label, value }) => (
  <div className="min-w-0">
    <dt className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">{label}</dt>
    <dd className="mt-0.5 truncate text-[13px] text-foreground">{typeof value === 'string' ? conFechas(value) : value ?? '—'}</dd>
  </div>
);
