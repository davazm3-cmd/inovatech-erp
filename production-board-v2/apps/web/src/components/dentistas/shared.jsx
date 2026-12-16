import { useCallback, useEffect, useId, useRef, useState } from 'react';
import {
  TONE_BADGE,
  TONE_DOT,
  CLINICA_ESTADO,
  DOCTOR_SEGMENTO,
  CANALES,
  ESPECIALIDADES,
  ESTADO_GENERAL,
  ESTADO_COBRO,
} from './catalogos';
import { formatCurrency } from '@/lib/format';
import { api, describeError } from '@/lib/api';
import { cn } from '@/lib/utils';
import {
  SearchX,
  Loader2,
  AlertTriangle,
  Lock,
  Building2,
  Stethoscope,
  UserRound,
  ChevronDown,
  ChevronRight,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { fechaHora as fechaHoraLab, conFechas } from '@/lib/fechas';

export const toneBadge = (tone) => TONE_BADGE[tone] || TONE_BADGE.slate;
export const toneDot = (tone) => TONE_DOT[tone] || TONE_DOT.slate;

// Los importes llegan como texto decimal del servidor; aquí solo se formatean para mostrarse.
export const money = (n) => (n === null || n === undefined || n === '' ? '—' : formatCurrency(n, { currency: 'MXN', locale: 'es-MX' }));

// Instante ISO (UTC) mostrado en la zona del laboratorio que informa la sesión.
export const fechaHora = (iso) => fechaHoraLab(iso);

export const Badge = ({ tone = 'slate', children, className }) => (
  <span className={cn('inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-medium', toneBadge(tone), className)}>
    {children}
  </span>
);

export const DotBadge = ({ tone = 'slate', children }) => (
  <Badge tone={tone}>
    <span className={cn('h-1.5 w-1.5 rounded-full', toneDot(tone))} />
    {children}
  </Badge>
);

export const ClinicaEstadoBadge = ({ estado }) => {
  const meta = CLINICA_ESTADO[estado];
  if (!meta) return estado ? <DotBadge tone="slate">{estado}</DotBadge> : null;
  return <DotBadge tone={meta.tone}>{meta.label}</DotBadge>;
};

export const SegmentoBadge = ({ segmento }) => {
  const meta = DOCTOR_SEGMENTO[segmento];
  if (!meta) return null;
  return <DotBadge tone={meta.tone}>{meta.label}</DotBadge>;
};

export const CanalBadge = ({ canal }) => {
  const meta = CANALES[canal];
  if (!meta) return null;
  return <Badge tone={meta.tone}>{meta.label}</Badge>;
};

export const EspecialidadBadge = ({ especialidad }) => {
  const label = ESPECIALIDADES[especialidad];
  if (!label) return null;
  return <Badge tone="violet">{label}</Badge>;
};

export const EstadoGeneralBadge = ({ estado }) => {
  const meta = ESTADO_GENERAL[estado];
  if (!meta) return <span className="text-xs text-muted-foreground">{estado || '—'}</span>;
  return <span className={cn('whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-medium', meta.cls)}>{meta.label}</span>;
};

export const EstadoCobroBadge = ({ estado }) => {
  const meta = ESTADO_COBRO[estado];
  if (!meta) return null;
  return <DotBadge tone={meta.tone}>{meta.label}</DotBadge>;
};

export const Field = ({ label, value }) => (
  <div className="min-w-0">
    <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</dt>
    <dd className="mt-0.5 break-words text-[13px] text-foreground">{value === 0 ? '0' : (typeof value === 'string' ? conFechas(value) : value) || '—'}</dd>
  </div>
);

// Importe restringido: el servidor no lo envía sin permiso de economía.
export const Restringido = ({ className }) => (
  <span className={cn('inline-flex items-center gap-1 text-xs text-muted-foreground', className)} title="Tu sesión no puede ver importes">
    <Lock className="h-3 w-3" /> Restringido
  </span>
);

// Avatar circular con iniciales (no hay fotos en el sistema).
export const Avatar = ({ nombre, size = 'md', tone = 'blue' }) => {
  const iniciales = (nombre || '')
    .replace(/^(Dra?\.|Dr\.)\s*/i, '')
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0])
    .join('')
    .toUpperCase();
  const dims = size === 'lg' ? 'h-14 w-14 text-base' : size === 'sm' ? 'h-8 w-8 text-xs' : 'h-10 w-10 text-[13px]';
  const grad = {
    blue: 'from-blue-100 to-blue-200 text-blue-700',
    violet: 'from-violet-100 to-violet-200 text-violet-700',
    teal: 'from-teal-100 to-teal-200 text-teal-700',
    emerald: 'from-emerald-100 to-emerald-200 text-emerald-700',
    amber: 'from-amber-100 to-amber-200 text-amber-700',
    slate: 'from-slate-100 to-slate-200 text-slate-700',
  }[tone] || 'from-blue-100 to-blue-200 text-blue-700';
  return (
    <div className={cn('flex shrink-0 items-center justify-center rounded-full bg-gradient-to-br font-semibold', dims, grad)} role="img" aria-label={`Iniciales de ${nombre}`}>
      {iniciales}
    </div>
  );
};

export const ClinicaIcon = ({ size = 'md' }) => {
  const dims = size === 'lg' ? 'h-14 w-14' : size === 'sm' ? 'h-8 w-8' : 'h-10 w-10';
  const iconSize = size === 'lg' ? 'h-6 w-6' : size === 'sm' ? 'h-4 w-4' : 'h-5 w-5';
  return (
    <div className={cn('flex shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-sky-100 to-sky-200', dims)} role="img" aria-label="Icono de clínica">
      <Building2 className={cn(iconSize, 'text-sky-700')} strokeWidth={1.7} />
    </div>
  );
};

export const DoctorIcon = ({ size = 'md' }) => {
  const dims = size === 'lg' ? 'h-14 w-14' : size === 'sm' ? 'h-8 w-8' : 'h-10 w-10';
  const iconSize = size === 'lg' ? 'h-6 w-6' : size === 'sm' ? 'h-4 w-4' : 'h-5 w-5';
  return (
    <div className={cn('flex shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-violet-100 to-violet-200', dims)} role="img" aria-label="Icono de doctor(a)">
      <Stethoscope className={cn(iconSize, 'text-violet-700')} strokeWidth={1.7} />
    </div>
  );
};

// ── Estados visuales (reales: carga, error, vacío y sin permiso) ──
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

export const LoadingState = ({ label = 'Cargando dentistas…' }) => (
  <div className="flex flex-1 flex-col items-center justify-center px-6 py-16 text-center" role="status">
    <Loader2 className="h-6 w-6 animate-spin text-primary" />
    <p className="mt-3 text-xs text-muted-foreground">{label}</p>
  </div>
);

export const ErrorState = ({ title = 'No se pudo cargar la información', description, onRetry }) => (
  <div className="flex flex-1 flex-col items-center justify-center px-6 py-16 text-center" role="alert">
    <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-red-200 bg-red-50 text-red-700">
      <AlertTriangle className="h-5 w-5" />
    </div>
    <p className="mt-4 text-sm font-semibold">{title}</p>
    <p className="mt-1 max-w-sm text-xs leading-relaxed text-muted-foreground">
      {description || 'Ocurrió un error al consultar dentistas y clínicas. Intenta nuevamente.'}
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
      {description || 'Tu perfil no puede ver esta vista. Pide el acceso al responsable del laboratorio.'}
    </p>
  </div>
);

// Envoltorio de una consulta real: carga → error (403 = sin permiso) → contenido.
export const QueryState = ({ query, loadingLabel, restrictedTitle, restrictedDescription, children }) => {
  if (query.error && !query.data) {
    if (query.error.status === 403) return <RestrictedState title={restrictedTitle} description={restrictedDescription} />;
    return <ErrorState description={describeError(query.error)} onRetry={query.reload} />;
  }
  if (!query.data) return <LoadingState label={loadingLabel} />;
  return children(query.data);
};

// Texto con espera: la búsqueda se envía al servidor cuando el usuario deja de escribir.
export function useDebounced(value, delay = 300) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), delay);
    return () => clearTimeout(t);
  }, [value, delay]);
  return v;
}

// Lista paginada por cursor opaco del servidor. `path` null desactiva la consulta; `version` > 0 fuerza releer.
export function useListaPaginada(path, version = 0) {
  const [state, setState] = useState({ items: [], next: null, meta: null, loading: Boolean(path), loadingMore: false, error: null });
  const seq = useRef(0), mostrada = useRef(null);
  const load = useCallback(async () => {
    if (!path) { setState({ items: [], next: null, meta: null, loading: false, loadingMore: false, error: null }); return; }
    const id = ++seq.current;
    setState((s) => ({ ...s, loading: true, error: null }));
    try {
      const data = await api(path);
      if (id === seq.current) { mostrada.current = path; setState({ items: data.items, next: data.next_cursor, meta: data, loading: false, loadingMore: false, error: null }); }
    } catch (error) {
      // Con otro filtro, la lista anterior no responde a lo pedido: se quita y la pantalla muestra el error.
      const otra = mostrada.current !== path;
      if (id === seq.current) setState((s) => ({ ...s, ...(otra ? { items: [], next: null, meta: null } : {}), loading: false, loadingMore: false, error }));
    }
  }, [path]);
  useEffect(() => { load(); }, [load, version]);
  const more = useCallback(async () => {
    if (!state.next || !path) return;
    const id = seq.current;
    setState((s) => ({ ...s, loadingMore: true }));
    try {
      const data = await api(`${path}${path.includes('?') ? '&' : '?'}cursor=${encodeURIComponent(state.next)}`);
      if (id === seq.current) setState((s) => ({ ...s, items: [...s.items, ...data.items], next: data.next_cursor, loadingMore: false }));
    } catch (error) {
      if (id === seq.current) setState((s) => ({ ...s, loadingMore: false, error }));
    }
  }, [path, state.next]);
  return { ...state, data: state.meta, reload: load, more };
}

export const CargarMas = ({ lista }) => (lista.next || lista.error ? (
  <div className="flex flex-col items-center gap-2 py-4">
    {lista.error && <p role="alert" className="text-xs text-red-700">{describeError(lista.error)}</p>}
    <Button variant="outline" size="sm" className="gap-1.5 bg-card" disabled={lista.loadingMore || lista.loading} onClick={lista.next ? lista.more : lista.reload}>
      {lista.loadingMore ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ChevronDown className="h-3.5 w-3.5" />} {lista.next ? 'Cargar más' : 'Reintentar'}
    </Button>
  </div>
) : null);

// Nombre del vínculo principal de un doctor (para tarjetas y listados).
export const vinculoPrincipal = (vinculos = []) => {
  const activos = vinculos.filter((v) => v.activo);
  const clinicas = activos.filter((v) => v.tipo === 'clinic');
  if (clinicas.length) return clinicas.length > 1 ? `${clinicas[0].nombre} +${clinicas.length - 1}` : clinicas[0].nombre;
  if (activos.some((v) => v.tipo === 'independent_dentist')) return 'Doctor independiente';
  if (activos.some((v) => v.tipo === 'laboratorio')) return 'Laboratorio';
  return 'Sin vínculo activo';
};

// Sección plegable de las fichas (SPEC-DENTISTAS RD-20, D-D4): cerrada al abrir la ficha, con su título y un resumen de una
// línea. El contenido se monta aunque esté cerrada (sus lecturas siguen igual) y solo se oculta. Las acciones de la sección
// (p. ej. «Agregar contacto») quedan a la vista en el encabezado.
export function Plegable({ titulo, icono: Icono, resumen, acciones, children, testId, abiertoInicial = false, plano = false }) {
  const [abierto, setAbierto] = useState(abiertoInicial);
  const id = useId();
  // `plano`: la sección de una pestaña de la página completa; siempre abierta y con su resumen a la vista, sin cortarse.
  if (plano) {
    return (
      <section className="rounded-lg border bg-card" data-testid={testId} data-abierto="si">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2">
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2">
            {Icono && <Icono className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />}
            <h3 className="text-sm font-semibold">{titulo}</h3>
            {resumen && <span className="text-xs text-muted-foreground">· {resumen}</span>}
          </div>
          {acciones && <div className="flex flex-wrap items-center justify-end gap-2">{acciones}</div>}
        </div>
        <div id={id} className="border-t px-3 py-3">{children}</div>
      </section>
    );
  }
  return (
    <section className="rounded-lg border bg-card" data-testid={testId} data-abierto={abierto ? 'si' : 'no'}>
      <div className="flex items-center gap-2 px-3 py-2">
        <button type="button" aria-expanded={abierto} aria-controls={id} onClick={() => setAbierto((a) => !a)}
          className="flex min-h-9 min-w-0 flex-1 items-center gap-2 text-left">
          <ChevronRight className={cn('h-4 w-4 shrink-0 text-muted-foreground transition-transform', abierto && 'rotate-90')} aria-hidden="true" />
          {Icono && <Icono className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />}
          <span className="shrink-0 text-sm font-semibold">{titulo}</span>
          {resumen && <span className="min-w-0 truncate text-xs text-muted-foreground">· {resumen}</span>}
        </button>
        {acciones && <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">{acciones}</div>}
      </div>
      <div id={id} hidden={!abierto} className="border-t px-3 py-3">{children}</div>
    </section>
  );
}

export { UserRound };
