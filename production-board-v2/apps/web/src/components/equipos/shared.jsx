import { TONE_BADGE, TONE_DOT, TIPO_TONE, EQUIPO_STATUS } from './meta';
import { describeError } from '@/lib/api';
import { cn } from '@/lib/utils';
import { conFechas } from '@/lib/fechas';
import {
  SearchX,
  Loader2,
  AlertTriangle,
  Lock,
  FileWarning,
  Cog,
  Disc3,
  Printer,
  Flame,
  Wind,
  Gem,
  Sparkles,
  Boxes,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useEquipos } from './datos';

export const toneBadge = (tone) => TONE_BADGE[tone] || TONE_BADGE.slate;
export const toneDot = (tone) => TONE_DOT[tone] || TONE_DOT.slate;
export { money } from './meta';

export const Badge = ({ tone = 'slate', children, className }) => (
  <span
    className={cn(
      'inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2 py-0.5 text-[10px] font-medium',
      toneBadge(tone),
      className,
    )}
  >
    {children}
  </span>
);

export const DotBadge = ({ tone = 'slate', children }) => (
  <Badge tone={tone}>
    <span className={cn('h-1.5 w-1.5 rounded-full', toneDot(tone))} />
    {children}
  </Badge>
);

export const StatusBadge = ({ status }) => {
  const meta = EQUIPO_STATUS[status];
  if (!meta) return null;
  return <DotBadge tone={meta.tone}>{meta.label}</DotBadge>;
};

// Etiqueta del tipo desde el catálogo técnico configurable (`tipos_equipo`).
export const TipoBadge = ({ tipo }) => {
  const { tipoLabel } = useEquipos();
  if (!tipo) return null;
  return <Badge tone={TIPO_TONE[tipo] ?? 'slate'}>{tipoLabel(tipo)}</Badge>;
};

export const Field = ({ label, value }) => (
  <div className="min-w-0">
    <dt className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">{label}</dt>
    <dd className="mt-0.5 truncate text-[13px] text-foreground" title={typeof value === 'string' ? value : undefined}>{typeof value === 'string' ? conFechas(value) : value ?? '—'}</dd>
  </div>
);

// Icono por tipo de equipo (placeholder visual, no foto real)
const TIPO_ICON = {
  fresadora: Cog,
  escaner: Disc3,
  impresora3d: Printer,
  horno: Flame,
  sinterizador: Flame,
  compresor: Wind,
  arenadora: Boxes,
  pulidora: Sparkles,
};

const TIPO_GRADIENT = {
  fresadora: { from: 'from-blue-100', to: 'to-blue-200', text: 'text-blue-700' },
  escaner: { from: 'from-violet-100', to: 'to-violet-200', text: 'text-violet-700' },
  impresora3d: { from: 'from-teal-100', to: 'to-teal-200', text: 'text-teal-700' },
  horno: { from: 'from-orange-100', to: 'to-orange-200', text: 'text-orange-700' },
  sinterizador: { from: 'from-amber-100', to: 'to-amber-200', text: 'text-amber-700' },
  compresor: { from: 'from-slate-100', to: 'to-slate-200', text: 'text-slate-700' },
  arenadora: { from: 'from-slate-100', to: 'to-slate-200', text: 'text-slate-700' },
  pulidora: { from: 'from-emerald-100', to: 'to-emerald-200', text: 'text-emerald-700' },
};

export const EquipoIcon = ({ tipo, size = 'md' }) => {
  const Icon = TIPO_ICON[tipo] || Gem;
  const grad = TIPO_GRADIENT[tipo] || { from: 'from-slate-100', to: 'to-slate-200', text: 'text-slate-700' };
  const dims = size === 'lg' ? 'h-16 w-16' : size === 'sm' ? 'h-9 w-9' : 'h-12 w-12';
  const iconSize = size === 'lg' ? 'h-7 w-7' : size === 'sm' ? 'h-4 w-4' : 'h-5 w-5';
  return (
    <div
      className={cn('flex shrink-0 items-center justify-center rounded-lg bg-gradient-to-br', dims, grad.from, grad.to)}
      role="img"
      aria-label="Icono de tipo de equipo"
    >
      <Icon className={cn(iconSize, grad.text)} strokeWidth={1.6} />
    </div>
  );
};

// ── Estados visuales compartidos ──
export const EmptyState = ({ icon: Icon = SearchX, title, description, action }) => (
  <div className="flex flex-1 flex-col items-center justify-center px-6 py-16 text-center">
    <div className="flex h-12 w-12 items-center justify-center rounded-2xl border bg-card text-muted-foreground">
      <Icon className="h-5 w-5" />
    </div>
    <p className="mt-4 text-sm font-semibold">{title}</p>
    <p className="mt-1 max-w-sm text-xs leading-relaxed text-muted-foreground">{description}</p>
    {action}
  </div>
);

export const LoadingState = ({ label = 'Cargando equipos…' }) => (
  <div className="flex flex-1 flex-col items-center justify-center px-6 py-16 text-center" role="status">
    <Loader2 className="h-6 w-6 animate-spin text-primary" />
    <p className="mt-3 text-xs text-muted-foreground">{label}</p>
  </div>
);

export const ErrorState = ({ title = 'No se pudo cargar la información', description, onRetry }) => (
  <div className="flex flex-1 flex-col items-center justify-center px-6 py-16 text-center">
    <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-red-200 bg-red-50 text-red-700">
      <AlertTriangle className="h-5 w-5" />
    </div>
    <p className="mt-4 text-sm font-semibold">{title}</p>
    <p className="mt-1 max-w-sm text-xs leading-relaxed text-muted-foreground">
      {description || 'Ocurrió un error al consultar los equipos. Intenta nuevamente.'}
    </p>
    {onRetry && (
      <Button variant="outline" size="sm" className="mt-4 gap-1.5 bg-card" onClick={onRetry}>
        <AlertTriangle className="h-3.5 w-3.5" />
        Reintentar
      </Button>
    )}
  </div>
);

export const RestrictedState = ({ title = 'Acceso restringido', description }) => (
  <div className="flex flex-1 flex-col items-center justify-center px-6 py-16 text-center">
    <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-amber-200 bg-amber-50 text-amber-700">
      <Lock className="h-5 w-5" />
    </div>
    <p className="mt-4 text-sm font-semibold">{title}</p>
    <p className="mt-1 max-w-sm text-xs leading-relaxed text-muted-foreground">
      {description ||
        'Tu perfil no tiene permiso para consultar esta información. Solicita el acceso al responsable del laboratorio.'}
    </p>
  </div>
);

export const IncompleteState = ({ title = 'Configuración pendiente', description, action }) => (
  <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs text-amber-800">
    <FileWarning className="mt-0.5 h-4 w-4 shrink-0" />
    <div>
      <p className="font-semibold">{title}</p>
      <p className="mt-0.5 opacity-80">{description || 'Falta configuración del laboratorio para calcular esta información.'}</p>
      {action}
    </div>
  </div>
);

// Estados reales de una consulta (sustituyen al simulador de estados del prototipo): cargando, error con reintento,
// sin permiso (403 del servidor) y contenido. Mientras se recarga se conserva el contenido previo.
export const EstadoConsulta = ({ query, loadingLabel, restrictedDescription, children }) => {
  if (query.error && !query.data) {
    if (query.error.status === 403) return <RestrictedState description={restrictedDescription} />;
    return <ErrorState description={describeError(query.error)} onRetry={query.reload} />;
  }
  if (!query.data) return <LoadingState label={loadingLabel} />;
  return children;
};

export const SoloLectura = () => (
  <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
    <Lock className="h-3 w-3" /> Solo lectura
  </span>
);
