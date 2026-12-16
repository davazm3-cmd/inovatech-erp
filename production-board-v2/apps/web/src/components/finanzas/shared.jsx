import { useEffect } from 'react';
import {
  SearchX,
  Loader2,
  AlertTriangle,
  Lock,
  GitBranch,
  Settings2,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { formatCurrency } from '@/lib/format';
import { describeError } from '@/lib/api';
import { cn } from '@/lib/utils';
import { conFechas } from '@/lib/fechas';

// Piezas visuales compartidas del módulo Finanzas. Los datos vienen del servidor (importes como texto decimal); aquí
// solo se presentan. Los catálogos de etiquetas y tonos son de presentación, no reglas de negocio.

export const TONE_BADGE = {
  slate: 'border-slate-200 bg-slate-50 text-slate-700',
  blue: 'border-blue-200 bg-blue-50 text-blue-700',
  sky: 'border-sky-200 bg-sky-50 text-sky-700',
  emerald: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  amber: 'border-amber-200 bg-amber-50 text-amber-700',
  orange: 'border-orange-200 bg-orange-50 text-orange-700',
  red: 'border-red-200 bg-red-50 text-red-700',
  violet: 'border-violet-200 bg-violet-50 text-violet-700',
};
export const TONE_DOT = {
  slate: 'bg-slate-400', blue: 'bg-blue-500', sky: 'bg-sky-500', emerald: 'bg-emerald-500',
  amber: 'bg-amber-500', orange: 'bg-orange-500', red: 'bg-red-500', violet: 'bg-violet-500',
};
export const TONE_BAR = TONE_DOT;

export const ESTADO_CARGO = {
  corriente: { label: 'Corriente', tone: 'emerald' },
  vencido: { label: 'Vencido', tone: 'orange' },
  pagado: { label: 'Pagado', tone: 'slate' },
};
export const ESTADO_PAGO = {
  aplicado: { label: 'Aplicado', tone: 'emerald' },
  parcial: { label: 'Aplicación parcial', tone: 'sky' },
  sin_aplicar: { label: 'Remanente sin aplicar', tone: 'amber' },
  reversado: { label: 'Reversado', tone: 'orange' },
};
export const METODO_PAGO = { efectivo: 'Efectivo', transferencia: 'Transferencia' };
export const PRIORIDAD = {
  alta: { label: 'Alta', tone: 'orange' },
  media: { label: 'Media', tone: 'amber' },
  baja: { label: 'Baja', tone: 'slate' },
};
// Estado de cobranza de una cuenta (derivado en el servidor).
export const ESTADO_COBRANZA = {
  pendiente: { label: 'Pendiente', tone: 'amber' },
  promesa: { label: 'Promesa de pago', tone: 'sky' },
  pagado: { label: 'Pagado (saldo cero)', tone: 'emerald' },
  incobrable: { label: 'Marcada incobrable', tone: 'orange' },
};
// Resultado que se captura en una gestión. «Pagado» no se captura: resulta de los pagos aplicados.
export const RESULTADO_GESTION = {
  pendiente: { label: 'Pendiente (sin compromiso)', tone: 'amber' },
  promesa: { label: 'Promesa de pago', tone: 'sky' },
  incobrable: { label: 'Marcar incobrable (solo gestión, sin efecto contable)', tone: 'orange' },
};
export const ESTADO_PROMESA = {
  vigente: { label: 'Compromiso vigente', tone: 'sky' },
  cumplida: { label: 'Compromiso cumplido', tone: 'emerald' },
  incumplida: { label: 'Compromiso incumplido', tone: 'orange' },
};
export const MOV_TIPOS = {
  cargo: { label: 'Cargo', sign: '+', tone: 'blue' },
  nota_cargo: { label: 'Nota de cargo', sign: '+', tone: 'violet' },
  nota_credito: { label: 'Nota de crédito', sign: '−', tone: 'violet' },
  pago: { label: 'Pago', sign: '−', tone: 'emerald' },
  reverso_pago: { label: 'Reverso de pago', sign: '+', tone: 'orange' },
};
// Tono por tramo de antigüedad (posición): corriente verde, el último rojo.
export const toneTramo = (indice, total) => {
  if (indice === 0) return 'emerald';
  if (indice === total - 1) return 'orange';
  return ['sky', 'amber', 'orange'][Math.min(indice - 1, 2)];
};

// Importe del servidor (texto) o número → moneda. Sin valor: «—» (p. ej. sin permiso o sin configuración).
export const money = (n) => (n === null || n === undefined || n === '' ? '—' : formatCurrency(Number(n), { currency: 'MXN', locale: 'es-MX' }));
export const toneBadge = (tone) => TONE_BADGE[tone] || TONE_BADGE.slate;
export const toneDot = (tone) => TONE_DOT[tone] || TONE_DOT.slate;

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
const MetaBadge = ({ meta }) => (meta ? <DotBadge tone={meta.tone}>{meta.label}</DotBadge> : null);
export const EstadoCargoBadge = ({ estado }) => <MetaBadge meta={ESTADO_CARGO[estado]} />;
export const EstadoPagoBadge = ({ estado }) => <MetaBadge meta={ESTADO_PAGO[estado]} />;
export const PrioridadBadge = ({ prioridad }) => <MetaBadge meta={PRIORIDAD[prioridad]} />;
export const EstadoCobranzaBadge = ({ estado }) => <MetaBadge meta={ESTADO_COBRANZA[estado]} />;
export const EstadoPromesaBadge = ({ estado }) => <MetaBadge meta={ESTADO_PROMESA[estado]} />;
export const MovTipoBadge = ({ tipo }) => {
  const meta = MOV_TIPOS[tipo];
  if (!meta) return null;
  return (
    <Badge tone={meta.tone}>
      <span className="font-mono font-semibold">{meta.sign}</span>
      {meta.label}
    </Badge>
  );
};

// Semáforo de vencimiento con texto y días (no solo color).
export const VencimientoSemaforo = ({ dias }) => {
  const d = Number(dias) || 0;
  let tone = 'emerald';
  if (d > 90) tone = 'orange';
  else if (d > 60) tone = 'orange';
  else if (d > 30) tone = 'amber';
  else if (d > 0) tone = 'sky';
  return <DotBadge tone={tone}>{d > 0 ? `Vencido ${d} ${d === 1 ? 'día' : 'días'}` : 'Sin vencido'}</DotBadge>;
};

// ── Estados visuales ────────────────────────────────────────────────────────────────────────────────────────────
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
export const LoadingState = ({ label = 'Cargando información financiera…' }) => (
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
      {description || 'Ocurrió un error al consultar los datos financieros. Intenta nuevamente.'}
    </p>
    {onRetry && (
      <Button variant="outline" size="sm" className="mt-4 gap-1.5 bg-card" onClick={onRetry}>Reintentar</Button>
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
      {description || 'Tu perfil no tiene permiso para ver esta información. El servidor respondió 403; solicita el acceso al responsable del laboratorio.'}
    </p>
  </div>
);
export const ConflictState = ({ title = 'El saldo de la cuenta cambió', description, action }) => (
  <div className="flex flex-1 flex-col items-center justify-center px-6 py-16 text-center">
    <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-orange-200 bg-orange-50 text-orange-700">
      <GitBranch className="h-5 w-5" />
    </div>
    <p className="mt-4 text-sm font-semibold">{title}</p>
    <p className="mt-1 max-w-sm text-xs leading-relaxed text-muted-foreground">
      {description || 'Otro movimiento modificó la cuenta mientras preparabas la operación. Vuelve a consultar los saldos y confirma de nuevo.'}
    </p>
    {action}
  </div>
);
const AMBITO_LLANO = {
  'finanzas.credito': 'las condiciones de crédito', 'finanzas.aging': 'los tramos de antigüedad', 'finanzas.cxp': 'el crédito de proveedores',
  'finanzas.depreciacion': 'la depreciación de activos', 'finanzas.estimaciones_flujo': 'las estimaciones de rentabilidad', 'inventario.costeo': 'el costeo de inventario',
};
export const ConfigPendienteState = ({ ambito, onConfigurar }) => (
  <div className="flex flex-1 flex-col items-center justify-center px-6 py-16 text-center">
    <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-amber-200 bg-amber-50 text-amber-700">
      <Settings2 className="h-5 w-5" />
    </div>
    <p className="mt-4 text-sm font-semibold">Configuración pendiente</p>
    <p className="mt-1 max-w-sm text-xs leading-relaxed text-muted-foreground">
      El laboratorio no ha configurado {AMBITO_LLANO[ambito] || 'esta política'}. Esta vista no se calcula con valores supuestos.
    </p>
    {onConfigurar && <Button variant="outline" size="sm" className="mt-4 bg-card" onClick={onConfigurar}>Ir a Configuración financiera</Button>}
  </div>
);
// Aviso de una lectura fallida que no tapa la vista, con su reintento.
export const AvisoLectura = ({ query, children }) => (
  <div className="m-3 flex shrink-0 flex-wrap items-center gap-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900" role="alert">
    <AlertTriangle className="h-3.5 w-3.5 shrink-0" /> <span>{children}</span>
    <Button variant="outline" size="sm" className="h-7 bg-card text-xs" onClick={query.reload} disabled={query.loading}>Reintentar</Button>
  </div>
);
// Envoltorio de una consulta: carga, error (con reintento), 403 restringido y 409 de configuración pendiente.
// `children(data)` se llama solo con datos. Si la lectura falla con datos en pantalla, se avisa encima de ellos; si esos datos son de
// otra consulta (el filtro anterior) o ya no hay permiso, no se muestran.
export function ApiEstado({ query, loadingLabel, restrictedTitle, restrictedDescription, onConfigurar, children }) {
  if (query.loading && !query.data) return <LoadingState label={loadingLabel} />;
  if (query.error && (!query.data || query.deOtraConsulta || query.error.status === 403)) {
    if (query.error.status === 403) return <RestrictedState title={restrictedTitle} description={restrictedDescription} />;
    if (query.error.code === 'CONFIGURACION_PENDIENTE') {
      const ambito = /configurado ([a-z0-9_.]+)/.exec(query.error.message || '')?.[1] || 'esta política';
      return <ConfigPendienteState ambito={ambito} onConfigurar={onConfigurar} />;
    }
    return <ErrorState description={describeError(query.error)} onRetry={query.reload} />;
  }
  if (!query.data) return null;
  if (query.error) {
    return (
      <>
        <AvisoLectura query={query}>No se pudo actualizar: lo que ves es la última lectura.</AvisoLectura>
        {children(query.data)}
      </>
    );
  }
  return children(query.data);
}

// Compatibilidad con vistas de otros módulos que aún reciben el antiguo simulador (`sim`). Ya no hay estados simulados:
// la vista se muestra tal cual y sus estados reales salen de sus propias consultas.
export const EstadoVista = ({ sim, onRetry, restrictedDescription, children }) => {
  if (sim === 'cargando') return <LoadingState />;
  if (sim === 'error') return <ErrorState onRetry={onRetry} />;
  if (sim === 'restringido') return <RestrictedState description={restrictedDescription} />;
  return children;
};

export const Field = ({ label, value }) => (
  <div className="min-w-0">
    <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</dt>
    <dd className="mt-0.5 truncate text-[13px] text-foreground">{typeof value === 'string' ? conFechas(value) : value}</dd>
  </div>
);

// Aviso entre vistas del módulo (y su panel lateral) para volver a leer después de un comando.
export const CAMBIO_FINANZAS = 'finanzas:cambio';
export const avisarCambioFinanzas = () => window.dispatchEvent(new Event(CAMBIO_FINANZAS));
export function useAlCambiarFinanzas(fn) {
  useEffect(() => {
    const h = () => fn();
    window.addEventListener(CAMBIO_FINANZAS, h);
    return () => window.removeEventListener(CAMBIO_FINANZAS, h);
  }, [fn]);
}

// Mensaje del rechazo del servidor sin el prefijo del código («SALDO_CAMBIO: …» → «…»; AUD-123: ApiError.message ya llega sin él).
// Se usa el detalle del servidor cuando lo trae (también en un 403 con motivo); si no, el de describeError. Un resultado incierto
// (red o 5xx) lleva el aviso de describeError: pudo quedar registrado y reintentar con los mismos datos no lo duplica.
export const mensajeServidor = (e) => {
  const original = String(e?.body?.message || '');
  return !e?.incierto && e?.code && original.startsWith(`${e.code}: `) ? conFechas(e.message) : describeError(e);
};
