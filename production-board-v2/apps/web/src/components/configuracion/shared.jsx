import { useCallback, useEffect, useRef, useState } from 'react';
import { longitudTexto } from '../../../../../shared/captura-textos.mjs';
import {
  SearchX,
  Loader2,
  AlertTriangle,
  Lock,
  FileWarning,
  ChevronDown,
  Check,
  ExternalLink,
  Info,
  MoreVertical,
  Clock3,
  CircleCheck,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/utils';
import { api, ApiError, describeError } from '@/lib/api';
import { useSession } from '@/lib/session';
import { puedeAbrir } from '@/lib/orderConfig';
import { MODULO_LABELS } from './estructura';
import { AvisoDatosLaboratorio } from '@/components/shared/AvisoDatosLaboratorio';
import { CLASE_OBLIGATORIO, useControlAsociado } from '@/components/ui/campo';

// ── Estados visuales ────────────────────────────────────────────────────────────────────────────────────────────────
export const EmptyState = ({ icon: Icon = SearchX, title, description, action, compact }) => (
  <div className={cn('flex flex-1 flex-col items-center justify-center px-6 text-center', compact ? 'py-6' : 'py-16')}>
    <div className="flex h-10 w-10 items-center justify-center rounded-2xl border bg-card text-muted-foreground">
      <Icon className="h-4 w-4" />
    </div>
    <p className="mt-3 text-sm font-semibold">{title}</p>
    {description && <p className="mt-1 max-w-sm text-xs leading-relaxed text-muted-foreground">{description}</p>}
    {action}
  </div>
);

export const LoadingState = ({ label = 'Cargando configuración…', compact }) => (
  <div role="status" className={cn('flex flex-1 flex-col items-center justify-center px-6 text-center', compact ? 'py-6' : 'py-16')}>
    <Loader2 className="h-5 w-5 animate-spin text-primary" />
    <p className="mt-2 text-xs text-muted-foreground">{label}</p>
  </div>
);

export const ErrorState = ({ title = 'No se pudo cargar la configuración', description, onRetry, compact }) => (
  <div role="alert" className={cn('flex flex-1 flex-col items-center justify-center px-6 text-center', compact ? 'py-6' : 'py-16')}>
    <div className="flex h-10 w-10 items-center justify-center rounded-2xl border border-red-200 bg-red-50 text-red-700">
      <AlertTriangle className="h-4 w-4" />
    </div>
    <p className="mt-3 text-sm font-semibold">{title}</p>
    <p className="mt-1 max-w-sm text-xs leading-relaxed text-muted-foreground">
      {description || 'Ocurrió un error al consultar el servidor. Intenta nuevamente.'}
    </p>
    {onRetry && (
      <Button variant="outline" size="sm" className="mt-3 gap-1.5 bg-card" onClick={onRetry}>
        <AlertTriangle className="h-3.5 w-3.5" />
        Reintentar
      </Button>
    )}
  </div>
);

export const RestrictedState = ({ title = 'Acceso restringido', description, compact }) => (
  <div className={cn('flex flex-1 flex-col items-center justify-center px-6 text-center', compact ? 'py-6' : 'py-16')}>
    <div className="flex h-10 w-10 items-center justify-center rounded-2xl border border-amber-200 bg-amber-50 text-amber-700">
      <Lock className="h-4 w-4" />
    </div>
    <p className="mt-3 text-sm font-semibold">{title}</p>
    <p className="mt-1 max-w-sm text-xs leading-relaxed text-muted-foreground">
      {description || 'Tu perfil no tiene permiso para consultar esta sección. Solicita acceso a quien administra el laboratorio.'}
    </p>
  </div>
);

export const IncompleteState = ({ title = 'Pendiente de configurar', description, action, compact }) => (
  <div className={cn('flex flex-1 flex-col items-center justify-center px-6 text-center', compact ? 'py-6' : 'py-16')}>
    <div className="flex h-10 w-10 items-center justify-center rounded-2xl border border-amber-200 bg-amber-50 text-amber-700">
      <FileWarning className="h-4 w-4" />
    </div>
    <p className="mt-3 text-sm font-semibold">{title}</p>
    <p className="mt-1 max-w-sm text-xs leading-relaxed text-muted-foreground">
      {description || 'Falta información para completar esta configuración.'}
    </p>
    {action}
  </div>
);

// Estados reales de una consulta (carga, 403, error con reintento). Sin datos todavía, no pinta a los hijos.
export const Consulta = ({ query, children, label, restricted, compact = true }) => {
  if (query.error) {
    if (query.error.status === 403) return <RestrictedState compact={compact} description={restricted} />;
    return <ErrorState compact={compact} description={describeError(query.error)} onRetry={query.reload} />;
  }
  if (!query.data) return <LoadingState compact={compact} label={label} />;
  return children(query.data);
};

// Mensaje legible de un rechazo del servidor. AUD-123: ApiError.message ya llega sin el código (lib/mensajesError.js); el código
// se conserva en error.code y en la respuesta para soporte, nunca a la vista.
export function mensajeError(error) {
  if (error instanceof ApiError && error.status >= 400 && error.status < 500 && ![401, 403].includes(error.status)) {
    return error.message || describeError(error);
  }
  if (error instanceof ApiError && error.status === 403 && error.code && error.code !== 'NO_AUTORIZADO') {
    return error.message || describeError(error);
  }
  return describeError(error);
}

// H-111 (auditoría 2026-10-06, como equipos/dialogos.jsx › EquipoFormSheet): si al guardar el servidor responde que el registro
// cambió en otra sesión (409 REVISION_CAMBIO), el diálogo no pide cerrarlo y volver a abrirlo (se perdía lo escrito): vuelve a
// leer el registro (`leer`, que devuelve el registro vigente o null), adopta su revisión y dice qué campos cambió la otra
// persona. `campos`: [{ k, label, fmt?, f?, v? }]: `k` es el campo del registro; `f`, el del formulario (si el diálogo lo edita)
// y `v(registro)`, su valor en el formulario (por omisión registro[k] o ''). Como en Equipos, un campo que la persona no tocó
// toma el valor nuevo (así no se deshace en silencio el cambio de la otra); uno que sí tocó conserva lo escrito. Basta con
// volver a guardar. `registro` es el que se abrió.
const igualValor = (a, b) => String(a ?? '') === String(b ?? '');
export function useVersionVigente(registro, { leer, campos }) {
  const [vigente, setVigente] = useState(null); // { revision, valores, cambiados }
  const revision = vigente?.revision ?? registro?.revision;
  // Devuelve true si el error era el 409 de revisión y se adoptó la versión vigente; false si hay que mostrar el error.
  // `formulario`: { form, setForm } del diálogo, para actualizar los campos que la persona no tocó.
  const resolver = async (error, formulario = null) => {
    if (!registro || !(error instanceof ApiError) || error.status !== 409 || error.code !== 'REVISION_CAMBIO') return false;
    let actual = null;
    try { actual = await leer(); } catch { actual = null; }
    if (!actual) return false;
    const base = vigente?.valores ?? registro;
    const enForm = (c, r) => (c.v ? c.v(r) : r[c.k] ?? '');
    const nuevos = {};
    const cambiados = campos.filter((c) => !igualValor(enForm(c, actual), enForm(c, base))).map((c) => {
      const tocado = Boolean(c.f && formulario) && !igualValor(formulario.form[c.f], enForm(c, base));
      if (c.f && formulario && !tocado) nuevos[c.f] = enForm(c, actual);
      return { label: c.label, valor: c.fmt ? c.fmt(actual[c.k], actual) : actual[c.k], conservado: tocado };
    });
    if (formulario && Object.keys(nuevos).length) formulario.setForm((f) => ({ ...f, ...nuevos }));
    setVigente({ revision: actual.revision, valores: actual, cambiados });
    return true;
  };
  return { revision, cambiados: vigente?.cambiados ?? null, actual: vigente?.valores ?? null, resolver };
}
export const AvisoVersionVigente = ({ cambiados }) => (cambiados ? (
  <Aviso tono="ambar" role="status" className="text-amber-900">
    <span data-testid="conflicto-version-vigente">
      Otra persona guardó este registro mientras lo editabas. Se conservó lo que escribiste y ya se tomó la versión vigente: revisa y vuelve
      a guardar.{' '}
      {cambiados.length
        ? `Cambió: ${cambiados.map((c) => `${c.label} → «${c.valor === null || c.valor === undefined || c.valor === '' ? 'vacío' : c.valor}»${c.conservado ? ' (se conserva lo que escribiste)' : ''}`).join('; ')}.`
        : 'Ninguno de los datos de este formulario cambió.'}
    </span>
  </Aviso>
) : null);
// Registro vigente por id dentro de una lista del API (`{ items: [...] }` u otra `clave`).
export const leerDeLista = (ruta, id, clave = 'items') => async () => (await api(ruta))?.[clave]?.find((x) => x.id === id) ?? null;

// ── Avisos en línea ─────────────────────────────────────────────────────────────────────────────────────────────────
const TONOS = {
  info: 'border-sky-200 bg-sky-50/70 text-sky-800',
  ambar: 'border-amber-200 bg-amber-50/70 text-amber-800',
  rojo: 'border-red-200 bg-red-50/70 text-red-800',
  verde: 'border-emerald-200 bg-emerald-50/70 text-emerald-800',
};
export const Aviso = ({ tono = 'info', icon: Icon = Info, children, className, role }) => (
  <div role={role} className={cn('flex items-start gap-2 rounded-lg border px-3 py-2 text-[11px] leading-relaxed', TONOS[tono], className)}>
    <Icon className="mt-0.5 h-3.5 w-3.5 shrink-0" />
    <div className="min-w-0 flex-1">{children}</div>
  </div>
);

// Insignia de estado (activo / suspendido / baja / pendiente…).
const ESTADOS = {
  activo: ['Activo', 'border-emerald-200 bg-emerald-50 text-emerald-700'],
  activa: ['Activa', 'border-emerald-200 bg-emerald-50 text-emerald-700'],
  suspendido: ['Suspendido', 'border-amber-200 bg-amber-50 text-amber-700'],
  baja: ['Baja', 'border-slate-200 bg-slate-50 text-slate-600'],
  inactivo: ['Inactivo', 'border-slate-200 bg-slate-50 text-slate-600'],
  pendiente: ['Pendiente', 'border-sky-200 bg-sky-50 text-sky-700'],
  cancelada: ['Cancelada', 'border-slate-200 bg-slate-50 text-slate-600'],
  vinculada: ['Vinculada', 'border-emerald-200 bg-emerald-50 text-emerald-700'],
};
export const EstadoPill = ({ estado, label }) => {
  const [texto, cls] = ESTADOS[estado] || [estado, 'border-border bg-muted text-muted-foreground'];
  return (
    <span className={cn('inline-flex items-center whitespace-nowrap rounded-full border px-2 py-0.5 text-[10px] font-medium', cls)}>
      {label || texto}
    </span>
  );
};

// ── Fila de ajuste: etiqueta + microcopy + enlace al módulo afectado + control ──────────────────────────────────────
// AUD-65: el enlace al módulo afectado solo lleva a él si la sesión puede abrirlo; si no, el nombre del módulo queda como
// etiqueta sin enlace (sigue diciendo a qué módulo afecta el ajuste).
export const SettingRow = ({ field, onNavigateModule, error, children }) => {
  const { can } = useSession();
  const isDanger = field.danger;
  const afecta = field.afecta && MODULO_LABELS[field.afecta];
  const irAfectado = afecta && onNavigateModule && puedeAbrir(field.afecta, null, can);
  return (
    <div className={cn(
      'flex flex-col gap-2 border-b py-3.5 last:border-b-0 sm:flex-row sm:items-start sm:justify-between sm:gap-6',
      isDanger && 'bg-red-50/30',
    )}>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <p className={cn('text-[13px] font-medium', isDanger ? 'text-red-800' : 'text-foreground')}>{field.label}</p>
          {irAfectado && (
            <button
              type="button"
              onClick={() => onNavigateModule(field.afecta)}
              className="inline-flex items-center gap-1 rounded-full border border-border bg-muted/40 px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground transition-colors hover:border-primary/40 hover:text-primary"
              title={`Ir a ${afecta}`}
            >
              {afecta}
              <ExternalLink className="h-2.5 w-2.5" />
            </button>
          )}
          {afecta && !irAfectado && (
            <span className="inline-flex items-center rounded-full border border-border bg-muted/40 px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground"
              title={`Afecta a ${afecta}`} data-afecta={field.afecta}>
              {afecta}
            </span>
          )}
          {field.pendiente && (
            <span title={typeof field.pendiente === 'string' ? field.pendiente : undefined} className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-700">
              <Clock3 className="h-2.5 w-2.5" /> Sin efecto todavía
            </span>
          )}
        </div>
        {field.microcopy && (
          <p className={cn('mt-1 max-w-xl text-[11px] leading-relaxed', isDanger ? 'text-red-700' : 'text-muted-foreground')}>
            {field.microcopy}
          </p>
        )}
        {field.pendiente && <p className="mt-0.5 max-w-xl text-[10px] leading-relaxed text-amber-700">{field.pendiente}</p>}
        {field.aplica && (
          <p className="mt-0.5 inline-flex max-w-xl items-center gap-1 text-[10px] leading-relaxed text-emerald-700">
            <CircleCheck className="h-2.5 w-2.5 shrink-0" /> {field.aplica}
          </p>
        )}
        {error && <p role="alert" className="mt-1 text-[11px] font-medium text-red-700">{error}</p>}
      </div>
      {/* Ancho máximo: un control que puede crecer (p. ej., fichas de muchas categorías) salta de línea sin aplastar la etiqueta. */}
      <div className="flex min-w-0 shrink-0 items-start sm:max-w-[60%] sm:justify-end">{children}</div>
    </div>
  );
};

// ── Sección colapsable ──────────────────────────────────────────────────────────────────────────────────────────────
export const ConfigSection = ({ section, children, defaultOpen = true, meta }) => {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section aria-label={section.title} className="overflow-hidden rounded-xl border bg-card">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-muted/30"
        aria-expanded={open}
      >
        <div className="min-w-0">
          <p className="text-[13px] font-semibold text-foreground">{section.title}</p>
          {section.description && (
            <p className="mt-0.5 text-[11px] leading-snug text-muted-foreground">{section.description}</p>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {meta}
          <ChevronDown className={cn('h-4 w-4 text-muted-foreground transition-transform', open && 'rotate-180')} />
        </div>
      </button>
      {open && (
        <div className="border-t px-4 py-1">
          {/* Requisito de David (2026-10-04): la sección que depende de datos del laboratorio lo avisa. */}
          {section.datosLaboratorio && (
            <AvisoDatosLaboratorio className="mt-3" mientras={section.datosLaboratorio.mientras} testId={`aviso-datos-${section.id}`}>
              {section.datosLaboratorio.texto}
            </AvisoDatosLaboratorio>
          )}
          {children}
        </div>
      )}
    </section>
  );
};

// ── Barra de guardado con motivo obligatorio (configuración versionada) ─────────────────────────────────────────────
const FALTA_MOTIVO = 'Escribe el motivo del cambio para guardar';
export const SaveBar = ({ dirtyCount, onSave, onDiscard, saving }) => {
  const [motivo, setMotivo] = useState('');
  const visible = dirtyCount > 0;
  useEffect(() => { if (!visible) setMotivo(''); }, [visible]);
  const motivoValido = longitudTexto(motivo) > 0 && longitudTexto(motivo) <= 500;
  // Sin cambios no se pinta: botones ocultos pero enfocables con el teclado serían una trampa de accesibilidad.
  if (!visible) return null;
  return (
    <div
      role="region"
      aria-label="Cambios sin guardar"
      className="flex shrink-0 flex-col gap-2 border-t bg-card px-4 py-2.5 sm:flex-row sm:items-center sm:justify-between sm:px-6"
    >
      <p className="flex items-center gap-1.5 text-[11px] font-medium text-amber-700">
        <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
        Tienes cambios sin guardar en {dirtyCount} {dirtyCount === 1 ? 'sección' : 'secciones'}
      </p>
      <div className="flex flex-1 flex-wrap items-center justify-end gap-2">
        <Input
          value={motivo}
          onChange={(e) => setMotivo(e.target.value)}
          aria-invalid={longitudTexto(motivo)>500}
          placeholder="Motivo del cambio (obligatorio)"
          aria-label="Motivo del cambio"
          className="h-8 min-w-[220px] max-w-md flex-1 text-xs"
          disabled={saving}
        />
        <small className={longitudTexto(motivo)>500?'text-red-700':'text-muted-foreground'}>{longitudTexto(motivo)} / 500 caracteres{longitudTexto(motivo)>500?' · Acorte el motivo para guardar.':''}</small>
        <Button variant="ghost" size="sm" className="h-8 text-xs" onClick={onDiscard} disabled={saving}>
          Descartar
        </Button>
        {!saving && longitudTexto(motivo) === 0 && <small className="text-amber-700" data-testid="guardar-falta-motivo">{FALTA_MOTIVO}</small>}
        <Button size="sm" className="h-8 gap-1.5 text-xs" onClick={() => onSave(motivo.trim())} disabled={saving || !motivoValido} title={!saving && longitudTexto(motivo) === 0 ? FALTA_MOTIVO : undefined}>
          {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
          {saving ? 'Guardando…' : 'Guardar cambios'}
        </Button>
      </div>
    </div>
  );
};

// ── Tabla compacta reutilizable ─────────────────────────────────────────────────────────────────────────────────────
export const CompactTable = ({ columns, rows, emptyText = 'Sin registros.', rowKey = (r, i) => r.id || i, rowClassName }) => {
  if (!rows || rows.length === 0) {
    return <p className="py-6 text-center text-[11px] text-muted-foreground">{emptyText}</p>;
  }
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-left text-[12px]">
        <thead>
          <tr className="border-b text-[10px] uppercase tracking-wide text-muted-foreground">
            {columns.map((c) => (
              <th key={c.key} className={cn('whitespace-nowrap px-3 py-2 font-semibold', c.className)}>{c.label}</th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y">
          {rows.map((r, i) => (
            <tr key={rowKey(r, i)} className={cn('transition-colors hover:bg-muted/20', rowClassName?.(r))}>
              {columns.map((c) => (
                <td key={c.key} className={cn('px-3 py-2 align-top', c.cellClassName)}>
                  {c.render ? c.render(r) : r[c.key]}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
};

// Menú de acciones por fila. `acciones`: [{label, onSelect, disabled, title, destructive}].
export const RowMenu = ({ acciones, label = 'Más acciones' }) => {
  const visibles = acciones.filter(Boolean);
  const habilitado = visibles.some((a) => !a.disabled);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          disabled={!habilitado}
          className="flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-40"
          aria-label={label}
        >
          <MoreVertical className="h-3.5 w-3.5" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        {visibles.map((a) => (
          <DropdownMenuItem
            key={a.label}
            disabled={a.disabled}
            onSelect={a.onSelect}
            title={a.title}
            className={cn('text-xs', a.destructive && 'text-red-700 focus:text-red-700')}
          >
            {a.label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
};

// Confirmación explícita para acciones con efecto inmediato.
export const Confirmar = ({ abierto, titulo, descripcion, accion = 'Confirmar', destructiva, ocupado, onConfirmar, onCancelar }) => (
  <AlertDialog open={abierto} onOpenChange={(v) => { if (!v && !ocupado) onCancelar(); }}>
    <AlertDialogContent>
      <AlertDialogHeader>
        <AlertDialogTitle>{titulo}</AlertDialogTitle>
        <AlertDialogDescription asChild><div className="space-y-2 text-sm text-muted-foreground">{descripcion}</div></AlertDialogDescription>
      </AlertDialogHeader>
      <AlertDialogFooter>
        <AlertDialogCancel disabled={ocupado}>Cancelar</AlertDialogCancel>
        <AlertDialogAction
          disabled={ocupado}
          className={cn(destructiva && 'bg-destructive text-destructive-foreground hover:bg-destructive/90')}
          onClick={(e) => { e.preventDefault(); onConfirmar(); }}
        >
          {ocupado ? 'Procesando…' : accion}
        </AlertDialogAction>
      </AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>
);

// Campo etiquetado para formularios de diálogo.
// H-51: el control queda vinculado con useControlAsociado (ui/campo.jsx): etiqueta, aria-required, aria-invalid y la ayuda o
// el motivo del error en aria-describedby. Un id propio del control se respeta.
export const Campo = ({ label, hint, error, children, className, htmlFor, required }) => {
  const ayuda = hint && !error ? hint : null;
  const { hijos, idControl, idAyuda, idError } = useControlAsociado(children, { htmlFor, required, error, hint: ayuda });
  return (
    <div className={cn('space-y-1', className)}>
      <label htmlFor={idControl ?? undefined} className={cn('block text-[11px] font-medium text-foreground', required && CLASE_OBLIGATORIO)}>{label}</label>
      {hijos}
      {ayuda && <p id={idAyuda} className="text-[10px] leading-snug text-muted-foreground">{ayuda}</p>}
      {error && <p id={idError} role="alert" className="text-[10px] font-medium leading-snug text-red-700">{error}</p>}
    </div>
  );
};

export const NativeSelect = ({ className, children, ...props }) => (
  <select
    {...props}
    className={cn('h-8 w-full rounded-md border border-input bg-card px-2 text-xs disabled:cursor-not-allowed disabled:opacity-50', className)}
  >
    {children}
  </select>
);

// Selector de varias opciones como fichas (roles operativos, especialidades, roles propuestos…).
export const Fichas = ({ opciones, valor, onChange, disabled, ariaLabel }) => (
  <div role="group" aria-label={ariaLabel} className="flex flex-wrap gap-1.5">
    {opciones.map((o) => {
      const activo = valor.includes(o.value);
      return (
        <button
          key={o.value}
          type="button"
          aria-pressed={activo}
          disabled={disabled || o.disabled}
          title={o.title}
          onClick={() => onChange(activo ? valor.filter((v) => v !== o.value) : [...valor, o.value])}
          className={cn(
            'rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50',
            activo ? 'border-primary bg-primary/10 text-primary' : 'border-border bg-background text-muted-foreground hover:text-foreground',
          )}
        >
          {o.label}
        </button>
      );
    })}
  </div>
);

// ── Paginación por cursor ───────────────────────────────────────────────────────────────────────────────────────────
// `path` ya incluye los filtros; null desactiva. Acumula páginas con `cargarMas()` y se reinicia al cambiar `path`.
export function usePaginado(path) {
  const [estado, setEstado] = useState({ items: [], extra: null, next: null, loading: Boolean(path), error: null, data: null });
  const seq = useRef(0);
  const pedir = useCallback(async (cursor) => {
    if (!path) return;
    const id = ++seq.current;
    setEstado((s) => ({ ...s, loading: true, error: null }));
    try {
      const sep = path.includes('?') ? '&' : '?';
      const body = await api(cursor ? `${path}${sep}cursor=${encodeURIComponent(cursor)}` : path);
      if (id !== seq.current) return;
      setEstado((s) => {
        const { items, next_cursor: next, ...extra } = body;
        return {
          items: cursor ? [...s.items, ...items] : items,
          extra: cursor ? { ...s.extra, ...extra } : extra,
          next, loading: false, error: null, data: body,
        };
      });
    } catch (error) {
      if (id === seq.current) setEstado((s) => ({ ...s, loading: false, error }));
    }
  }, [path]);
  useEffect(() => { setEstado({ items: [], extra: null, next: null, loading: Boolean(path), error: null, data: null }); pedir(null); }, [pedir, path]);
  return { ...estado, recargar: () => pedir(null), cargarMas: () => estado.next && pedir(estado.next) };
}

// ── Aviso de cambios ────────────────────────────────────────────────────────────────────────────────────────────────
// Tras un cambio confirmado por el servidor se avisa al resumen lateral de Configuración para que vuelve a consultar.
export const EVENTO_CAMBIO = 'labden:configuracion-cambio';
export function avisarCambio() {
  try { window.dispatchEvent(new Event(EVENTO_CAMBIO)); } catch { /* sin ventana (SSR): nada que avisar */ }
}
// Vuelve a consultar cuando otra vista confirma un cambio (p. ej. una lista nueva debe aparecer en otro diálogo).
export function useRecargaAlCambiar(recargar) {
  const ref = useRef(recargar);
  ref.current = recargar;
  useEffect(() => {
    const f = () => ref.current?.();
    window.addEventListener(EVENTO_CAMBIO, f);
    return () => window.removeEventListener(EVENTO_CAMBIO, f);
  }, []);
}

// ── Formatos ────────────────────────────────────────────────────────────────────────────────────────────────────────
export function fechaHora(iso, timeZone) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('es-MX', { timeZone: timeZone || undefined, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
}
export function relativo(iso) {
  if (!iso) return 'Sin accesos';
  const min = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (min < 1) return 'Hace un momento';
  if (min < 60) return `Hace ${min} min`;
  const h = Math.round(min / 60);
  if (h < 24) return `Hace ${h} h`;
  const d = Math.round(h / 24);
  if (d < 30) return d === 1 ? 'Ayer' : `Hace ${d} días`;
  return new Date(iso).toLocaleDateString('es-MX', { day: '2-digit', month: 'short', year: 'numeric' });
}
// Importe de texto (numeric del servidor) a pesos legibles, sin aritmética en flotante.
export function pesos(texto) {
  if (texto === null || texto === undefined || texto === '') return '—';
  const [ent, dec = ''] = String(texto).split('.');
  return `$${ent.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}.${(dec + '00').slice(0, 2)}`;
}
