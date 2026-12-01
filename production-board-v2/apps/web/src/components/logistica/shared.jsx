import { createContext, useCallback, useContext, useRef } from 'react';
import { toast } from 'sonner';
import {
  SearchX,
  Loader2,
  AlertTriangle,
  Lock,
  ShieldCheck,
  RotateCcw,
  Ban,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { useControlAsociado, CLASE_OBLIGATORIO, ErrorCampo, Faltan } from '@/components/ui/campo';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { formatCurrency } from '@/lib/format';
import { describeError } from '@/lib/api';
import { useCommand } from '@/lib/useApi';
import { cn } from '@/lib/utils';
import {
  CURRENCY,
  LOCALE,
  TONE_BADGE,
  TONE_DOT,
  ETAPAS,
  ENTREGA_ESTADOS,
  COBRO_ESTADOS,
  PRIORIDADES,
} from './constantes';

// ── Contexto del módulo: opciones del servidor (catálogos, configuración vigente, permisos de presentación),
// navegación entre pestañas y aviso de cambios (recarga de conteos y del resumen lateral).
export const LogisticaContext = createContext(null);
export const useLogistica = () => useContext(LogisticaContext) ?? { opciones: null, permisos: {}, navegar: () => {}, cambio: () => {} };

// Zona horaria del laboratorio (la fija la página al cargar /logistica/opciones; nunca la del navegador para fechas de negocio).
let zonaLaboratorio = 'America/Mexico_City';
export const fijarZona = (tz) => { if (tz) zonaLaboratorio = tz; };

// Importes: llegan como texto del servidor; aquí solo se formatean para mostrarlos.
export const money = (n) => formatCurrency(Number(n ?? 0), { currency: CURRENCY, locale: LOCALE });
export const fechaHora = (iso) => (iso ? new Date(iso).toLocaleString(LOCALE, { timeZone: zonaLaboratorio, day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—');
export const hora = (iso) => (iso ? new Date(iso).toLocaleTimeString(LOCALE, { timeZone: zonaLaboratorio, hour: '2-digit', minute: '2-digit' }) : '—');
export const ventanaTexto = (v) => (v ? `${v.date ?? ''} · ${v.start}–${v.end}`.replace(/^ · /, '') : 'Ventana sin confirmar');

export const toneBadge = (tone) => TONE_BADGE[tone] || TONE_BADGE.slate;
export const toneDot = (tone) => TONE_DOT[tone] || TONE_DOT.slate;

export const Badge = ({ tone = 'slate', children, className }) => (
  <span className={cn('inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10px] font-medium', toneBadge(tone), className)}>
    {children}
  </span>
);

export const DotBadge = ({ tone = 'slate', children }) => (
  <Badge tone={tone}>
    <span className={cn('h-1.5 w-1.5 rounded-full', toneDot(tone))} />
    {children}
  </Badge>
);

export const EtapaBadge = ({ etapa }) => {
  const meta = ETAPAS[etapa];
  if (!meta) return null;
  return <DotBadge tone={meta.tone}>{meta.label}</DotBadge>;
};
export const EntregaBadge = ({ estado }) => {
  const meta = ENTREGA_ESTADOS[estado];
  if (!meta) return null;
  return <DotBadge tone={meta.tone}>{meta.label}</DotBadge>;
};
export const CobroBadge = ({ estado }) => {
  const meta = COBRO_ESTADOS[estado];
  if (!meta) return null;
  return <DotBadge tone={meta.tone}>{meta.label}</DotBadge>;
};
// DV-1201-07: el envío que regresó sin entregar está en «Resguardo»; muestra su causa, cuántas veces regresó y desde cuándo.
export const ResguardoAviso = ({ resguardo, className }) => (resguardo ? (
  <p className={cn('flex items-start gap-1.5 rounded-md border border-orange-200 bg-orange-50 px-2 py-1 text-[10px] text-orange-800', className)} data-testid="resguardo-aviso">
    <span className="font-semibold">Resguardo</span>
    <span>· {resguardo.motivo} · regresó sin entregarse {resguardo.intentos} {resguardo.intentos === 1 ? 'vez' : 'veces'} · desde {fechaHora(resguardo.desde)}</span>
  </p>
) : null);

export const PrioridadBadge = ({ prioridad }) => {
  const meta = PRIORIDADES[prioridad];
  if (!meta) return null;
  return <DotBadge tone={meta.tone}>{meta.label}</DotBadge>;
};

// Función presente en el prototipo que este entorno no ofrece (GPS, mapas, mensajería externa, modo sin conexión).
export const NoDisponible = ({ children, className }) => (
  <span className={cn('inline-flex items-center gap-1 rounded-md border border-dashed border-slate-300 bg-slate-50 px-1.5 py-0.5 text-[10px] text-slate-600', className)}>
    <Ban className="h-3 w-3" /> {children}
  </span>
);

// ── Estados visuales compartidos ────────────────────────────────────────────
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

export const LoadingState = ({ label = 'Cargando información logística…' }) => (
  <div className="flex flex-1 flex-col items-center justify-center px-6 py-16 text-center">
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
      {description || 'Ocurrió un error al consultar los datos logísticos. Intenta nuevamente.'}
    </p>
    {onRetry && (
      <Button variant="outline" size="sm" className="mt-4 gap-1.5 bg-card" onClick={onRetry}>
        <RotateCcw className="h-3.5 w-3.5" />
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
      {description || 'Tu perfil no tiene permiso para esta vista. Solicita el acceso al responsable del laboratorio.'}
    </p>
  </div>
);

// Envoltorio de una consulta real: cargando → error (403 = restringido) → contenido. Sustituye a los simuladores.
export const VistaApi = ({ query, label, restrictedTitle, restrictedDescription, children }) => {
  const { data, loading, error, reload } = query;
  if (loading && !data) return <LoadingState label={label} />;
  if (error && !data) {
    if (error.status === 403) return <RestrictedState title={restrictedTitle} description={restrictedDescription} />;
    return <ErrorState description={describeError(error)} onRetry={reload} />;
  }
  if (!data) return null;
  return children(data);
};

export const Field = ({ label, value }) => (
  <div className="min-w-0">
    <dt className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">{label}</dt>
    <dd className="mt-0.5 truncate text-[13px] text-foreground">{value}</dd>
  </div>
);

// Reglas clave que aparecen como aviso en varias vistas (las aplica el servidor).
export const ReglasAviso = ({ reglas }) => (
  <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-1 border-b bg-muted/20 px-4 py-2 sm:px-5">
    {reglas.map((r) => (
      <span key={r} className="inline-flex items-center gap-1.5 text-[11px] text-muted-foreground">
        <ShieldCheck className="h-3.5 w-3.5 text-primary/70" />
        {r}
      </span>
    ))}
  </div>
);

// H-50 y H-51: la etiqueta queda conectada al control (htmlFor e id, components/ui/campo.jsx); `htmlFor` explícito se respeta.
// `required` marca el campo obligatorio (asterisco y aria-required) y `error` muestra debajo por qué no se puede enviar.
export const Campo = ({ label, hint, children, htmlFor, required, error, errorTestId }) => {
  const { hijos, idControl, idAyuda, idError } = useControlAsociado(children, { htmlFor, required, error, hint });
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={idControl ?? undefined} className={cn('text-[11px] font-medium', required && CLASE_OBLIGATORIO)}>{label}</Label>
      {hijos}
      <ErrorCampo id={idError} testId={errorTestId}>{error}</ErrorCampo>
      {hint && <p id={idAyuda} className="text-[10px] leading-snug text-muted-foreground">{hint}</p>}
    </div>
  );
};

// H-51: motivo por el que un importe en efectivo no se puede enviar, o null si es válido. Repite el formato que acepta el
// servidor (modulos/logistica/base.js: hasta 12 enteros y 2 decimales con punto, sin signo); el servidor lo vuelve a validar.
// El separador de miles («1,500.00») se rechaza con un mensaje claro en lugar del genérico del servidor.
export function motivoImporte(valor, { positivo = true } = {}) {
  const v = (valor ?? '').trim();
  if (!v) return 'Escribe el importe.';
  if (v.includes(',')) return 'Escribe el importe sin comas ni separadores de miles, con punto decimal (por ejemplo 1500.00).';
  if (!/^(0|[1-9][0-9]{0,11})(\.[0-9]{1,2})?$/.test(v)) return 'El importe admite solo números: hasta 12 enteros y 2 decimales con punto (por ejemplo 1500.00).';
  if (positivo && !/[1-9]/.test(v)) return 'El importe debe ser mayor que cero.';
  return null;
}

// Diálogo de formulario con confirmación; el servidor valida todo de nuevo. Mientras se cierra (animación) conserva el
// último contenido abierto para no mostrar el formulario vacío.
export const FormDialog = ({ open, ...props }) => {
  const ultimo = useRef(props);
  if (open) ultimo.current = props;
  return <FormDialogContenido open={open} {...(open ? props : ultimo.current)} onOpenChange={props.onOpenChange} />;
};
// H-51: `faltan` (lista; los valores falsos se ignoran) dice, junto al botón apagado, qué dato falta para poder enviar.
const FormDialogContenido = ({ open, onOpenChange, title, description, children, onSubmit, submitLabel = 'Guardar', busy, disabled, destructive, wide, faltan }) => (
  <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className={cn('max-h-[90vh] overflow-y-auto', wide ? 'sm:max-w-xl' : 'sm:max-w-md')}>
      <DialogHeader>
        <DialogTitle className="text-base">{title}</DialogTitle>
        {description && <DialogDescription className="text-xs">{description}</DialogDescription>}
      </DialogHeader>
      <form
        className="grid gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (!busy && !disabled) onSubmit();
        }}
      >
        {children}
        <Faltan lista={disabled && !busy ? faltan : null} />
        <DialogFooter className="mt-1 gap-2">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancelar</Button>
          <Button type="submit" variant={destructive ? 'destructive' : 'default'} disabled={busy || disabled} className="gap-1.5">
            {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            {submitLabel}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
);

// Ejecuta un comando del API y, si tiene éxito, avisa del cambio (conteos + resumen lateral) y recarga la vista.
// Ante 409 REVISION_CAMBIO (otro usuario cambió el registro) recarga para que el usuario decida de nuevo.
// `onError` (opcional) recibe el rechazo del servidor después del aviso (p. ej. para cerrar un formulario vencido).
export function useAccion(reload) {
  const { run, busy } = useCommand();
  const { cambio } = useLogistica();
  const ejecutar = useCallback(async (path, body, { success, onError } = {}) => {
    let conflicto = false;
    const result = await run(path, body, {
      success,
      onError: (error) => {
        conflicto = error.code === 'REVISION_CAMBIO';
        toast.error(conflicto ? 'El registro cambió mientras preparabas la acción' : describeError(error), {
          // H-110: el aviso no muestra el código interno del rechazo (p. ej. RUTA_SIN_PARADAS); el mensaje ya lo explica.
          description: conflicto ? 'Se recargó la vista con los datos vigentes; revisa y vuelve a intentar.' : undefined,
        });
        onError?.(error);
      },
    });
    if (result || conflicto) {
      if (reload) await reload();
      cambio();
    }
    return result;
  }, [run, reload, cambio]);
  return { ejecutar, busy };
}
