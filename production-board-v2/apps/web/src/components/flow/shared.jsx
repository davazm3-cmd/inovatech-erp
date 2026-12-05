import { TrendingUp, TrendingDown, Minus, Info, AlertTriangle } from 'lucide-react';
import { cn } from '@/lib/utils';
import { SLA_META } from '@/lib/flow';

// ── Tonos compartidos del lenguaje de flujo ─────────────────────────────────
export const TONE = {
  red: { text: 'text-red-700', bg: 'bg-red-50', border: 'border-red-200', bar: 'bg-red-500', dot: 'bg-red-500' },
  orange: { text: 'text-orange-700', bg: 'bg-orange-50', border: 'border-orange-200', bar: 'bg-orange-500', dot: 'bg-orange-500' },
  amber: { text: 'text-amber-800', bg: 'bg-amber-50', border: 'border-amber-200', bar: 'bg-amber-500', dot: 'bg-amber-500' },
  emerald: { text: 'text-emerald-700', bg: 'bg-emerald-50', border: 'border-emerald-200', bar: 'bg-emerald-500', dot: 'bg-emerald-500' },
  sky: { text: 'text-sky-700', bg: 'bg-sky-50', border: 'border-sky-200', bar: 'bg-sky-500', dot: 'bg-sky-500' },
  slate: { text: 'text-slate-700', bg: 'bg-slate-50', border: 'border-slate-200', bar: 'bg-slate-400', dot: 'bg-slate-400' },
  violet: { text: 'text-violet-700', bg: 'bg-violet-50', border: 'border-violet-200', bar: 'bg-violet-500', dot: 'bg-violet-500' },
};

// Paleta categórica para gráficos (referencia validada CVD · ver skill dataviz).
export const CHART = {
  s1: '#2a78d6', // azul
  s2: '#eb6834', // naranja
  s3: '#1baf7a', // aguamarina
  s4: '#4a3aa7', // violeta
  grid: 'hsl(216 20% 88%)',
  muted: 'hsl(217 13% 38%)', // H-109: el mismo gris que --muted-foreground (4.5:1 o más sobre la tarjeta)
  good: '#1baf7a',
  warn: '#eda100',
  bad: '#e34948',
};

// H-109: leyendas de Recharts con el texto en el color del texto (Recharts las pinta del color de cada serie, y el naranja o el
// aguamarina sobre blanco quedan por debajo de 4.5:1); el icono conserva el color de la serie.
export const LEYENDA = { wrapperStyle: { fontSize: 11 }, formatter: (valor) => <span className="text-foreground">{valor}</span> };

export const SlaChip = ({ sla, className }) => {
  const m = SLA_META[sla] || SLA_META.ok;
  return (
    <span className={cn('inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10px] font-semibold', m.chip, className)}>
      <span className={cn('h-1.5 w-1.5 rounded-full', m.dot)} />
      {m.label}
    </span>
  );
};

export const PriorityChip = ({ prioridad }) => {
  const map = {
    critica: 'border-red-200 bg-red-50 text-red-700',
    alta: 'border-amber-200 bg-amber-50 text-amber-800',
    media: 'border-sky-200 bg-sky-50 text-sky-700',
    baja: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  };
  const label = { critica: 'Crítica', alta: 'Alta', media: 'Media', baja: 'Baja' }[prioridad] || prioridad;
  return (
    <span className={cn('inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold', map[prioridad] || map.baja)}>
      {label}
    </span>
  );
};

// Índice 0–100 con barra y color por umbral.
export const ScoreBar = ({ score, tone = 'sky', className, showValue = true }) => {
  const t = TONE[tone] || TONE.sky;
  return (
    <div className={cn('flex items-center gap-2', className)}>
      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
        <div className={cn('h-full rounded-full transition-all duration-500', t.bar)} style={{ width: `${Math.min(100, score ?? 0)}%` }} />
      </div>
      {showValue && <span className={cn('w-8 shrink-0 text-right font-mono text-[11px] font-semibold', t.text)} title={score == null ? 'Pesos del cuello de botella sin configurar' : undefined}>{score ?? '—'}</span>}
    </div>
  );
};

// Barra de utilización: permite >100% (saturación) con marcador de desborde.
export const UtilizationBar = ({ pct, tone = 'emerald', className }) => {
  const t = TONE[tone] || TONE.emerald;
  const over = pct > 100;
  return (
    <div className={cn('relative h-1.5 w-full overflow-hidden rounded-full bg-muted', className)}>
      <div className={cn('h-full rounded-full', t.bar)} style={{ width: `${Math.min(100, pct)}%` }} />
      {over && <span className="absolute right-0 top-0 h-full w-1 bg-orange-600" aria-hidden="true" />}
    </div>
  );
};

// Métrica compacta "label / value" para columnas y tarjetas.
export const Metric = ({ label, value, tone, mono = true, className, title }) => (
  <div className={cn('min-w-0', className)} title={title}>
    <p className="truncate text-[10px] uppercase tracking-[0.06em] text-muted-foreground">{label}</p>
    <p className={cn('truncate text-[12px] font-semibold leading-tight', mono && 'font-mono tabular-nums', tone && TONE[tone]?.text)}>{value}</p>
  </div>
);

// Delta con dirección y semáforo según "lo bueno".
export const Delta = ({ delta, good = 'up', suffix = '' }) => {
  if (delta == null || Number.isNaN(delta)) return null;
  const flat = Math.abs(delta) < 0.05;
  const up = delta > 0;
  const favorable = good === 'flat' ? null : (up ? good === 'up' : good === 'down');
  const Icon = flat ? Minus : up ? TrendingUp : TrendingDown;
  const tone = flat || favorable == null ? 'text-muted-foreground' : favorable ? 'text-emerald-700' : 'text-orange-700';
  return (
    <span className={cn('inline-flex items-center gap-0.5 text-[10px] font-medium tabular-nums', tone)}>
      <Icon className="h-3 w-3" />
      {flat ? '=' : `${up ? '+' : '−'}${Math.abs(delta)}${suffix}`}
    </span>
  );
};

// Tarjeta de indicador de flujo (más densa que la KpiCard de BI; sin fórmula larga).
// Insignia de la estación que frena la producción (SPEC-PRODUCCION D-P9): la usan el tablero y Capacidad.
export const InsigniaCuello = () => (
  <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full border border-orange-200 bg-orange-50 px-1.5 py-px text-[10px] font-bold uppercase tracking-wide text-orange-700">
    <AlertTriangle className="h-2.5 w-2.5" aria-hidden="true" /> Cuello de botella
  </span>
);

export const FlowKpi = ({ label, value, sub, delta, good, tone, icon: Icon, onClick, className }) => {
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      className={cn(
        'flex flex-col rounded-xl border bg-card p-3.5 text-left',
        onClick && 'transition-all hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-sm',
        className,
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <p className="text-[11px] font-medium text-muted-foreground">{label}</p>
        {Icon && <Icon className="h-3.5 w-3.5 text-muted-foreground" />}
      </div>
      <p className={cn('mt-1.5 font-mono text-2xl font-semibold tabular-nums tracking-tight', tone && TONE[tone]?.text)}>{value}</p>
      <div className="mt-1 flex items-center gap-2">
        {delta != null && <Delta delta={delta} good={good} />}
        {sub && <span className="truncate text-[10px] text-muted-foreground">{sub}</span>}
      </div>
    </Tag>
  );
};

export const SectionHeader = ({ title, description, action, className }) => (
  <div className={cn('flex flex-wrap items-end justify-between gap-2', className)}>
    <div>
      <h2 className="text-sm font-semibold tracking-tight">{title}</h2>
      {description && <p className="mt-0.5 text-[11px] text-muted-foreground">{description}</p>}
    </div>
    {action}
  </div>
);

export const FlowNote = ({ children }) => (
  <p className="flex items-start gap-1.5 text-[10px] leading-relaxed text-muted-foreground">
    <Info className="mt-0.5 h-3 w-3 shrink-0" />
    <span>{children}</span>
  </p>
);

// Minigráfico SVG (sin librería) para la barra ejecutiva.
export const Sparkline = ({ data = [], width = 56, height = 18, stroke = CHART.s1 }) => {
  if (!data.length) return null;
  const min = Math.min(...data);
  const max = Math.max(...data);
  const span = max - min || 1;
  const step = width / Math.max(data.length - 1, 1);
  const pts = data.map((v, i) => `${(i * step).toFixed(1)},${(height - 2 - ((v - min) / span) * (height - 4)).toFixed(1)}`);
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true" className="shrink-0">
      <polyline points={pts.join(' ')} fill="none" stroke={stroke} strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
};

// Tooltip de gráficos (recharts) consistente con el sistema visual.
export const ChartTip = ({ active, payload, label, formatter }) => {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-lg border bg-popover px-2.5 py-2 text-[11px] shadow-md">
      <p className="mb-1 font-medium text-foreground">{label}</p>
      {payload.map((p) => (
        <p key={p.dataKey} className="flex items-center gap-1.5 text-muted-foreground">
          <span className="h-2 w-2 rounded-full" style={{ background: p.color || p.fill }} />
          <span>{p.name}:</span>
          <span className="font-mono font-semibold text-foreground">{formatter ? formatter(p.value, p.dataKey) : p.value}</span>
        </p>
      ))}
    </div>
  );
};
