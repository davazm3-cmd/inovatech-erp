import { useState } from 'react';
import { Loader2, Download } from 'lucide-react';
import { toast } from 'sonner';
import { download } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useControlAsociado, CLASE_OBLIGATORIO, ErrorCampo } from '@/components/ui/campo';
import { Checkbox } from '@/components/ui/checkbox';
import { Textarea } from '@/components/ui/textarea';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';
import { EmptyState, ErrorState, LoadingState, RestrictedState, IncompleteState } from '@/components/produccion/StateViews';
import { cn } from '@/lib/utils';
import { mensajeError } from './useInventario';
import { TONE_TEXT } from './meta';

// Estados reales de una consulta: cargando, sin permiso (403), configuración pendiente (409), error con reintento.
export function QueryState({ query, children, restrictedTitle, restrictedText, loadingLabel = 'Cargando datos del servidor…' }) {
  const { data, error, loading, reload } = query;
  if (error && !data) {
    if (error.status === 403) {
      return <RestrictedState title={restrictedTitle || 'Acceso restringido'} description={restrictedText || 'Tu perfil no tiene permiso para esta vista del inventario. El servidor rechazó la consulta.'} />;
    }
    if (error.status === 409 && error.code === 'CONTEO_CIEGO_EN_CURSO') {
      return <IncompleteState title="Conteo ciego en curso" description={`${mensajeError(error)}.`} />;
    }
    if (error.status === 409 && error.code === 'CONFIGURACION_PENDIENTE') {
      return <IncompleteState title="Configuración pendiente" description={`${mensajeError(error)}. Un responsable debe definirla en Configuración.`} />;
    }
    return <ErrorState description={mensajeError(error)} onRetry={reload} />;
  }
  if (!data && loading) return <LoadingState label={loadingLabel} />;
  if (!data) return <LoadingState label={loadingLabel} />;
  return children(data);
}

export const Vacio = (props) => <EmptyState {...props} />;

// D6 (c): mientras cuentas a ciegas, las consultas no muestran la existencia de esos artículos hasta que envíes el conteo.
export function AvisoConteoCiego({ aviso }) {
  if (!aviso?.hidden_skus) return null;
  return (
    <p className="rounded-md border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-xs text-amber-900" data-testid="inv-aviso-conteo-ciego">
      Estás contando a ciegas ({aviso.counts.join(', ')}): {aviso.hidden_skus === 1 ? 'un artículo no muestra' : `${aviso.hidden_skus} artículos no muestran`} su
      existencia hasta que envíes el conteo.
    </p>
  );
}

// D-9 (David, 2026-12-16): mientras la sesión cuenta artículos a ciegas, los totales que ve los dejan fuera. El aviso no dice
// cuántos ni cuáles faltan, ni su valor.
export function AvisoTotalParcial({ parcial }) {
  if (!parcial) return null;
  return (
    <p className="rounded-md border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-xs text-amber-900" data-testid="inv-aviso-total-parcial">
      Total parcial: no incluye los artículos que estás contando
    </p>
  );
}

export const Kpi = ({ label, value, tone = 'slate', sub }) => (
  <div className="rounded-lg border bg-card p-3">
    <p className={cn('text-lg font-bold tabular-nums', TONE_TEXT[tone] || 'text-foreground')}>{value}</p>
    <p className="text-xs text-muted-foreground">{label}</p>
    {sub && <p className="mt-0.5 text-xs text-muted-foreground">{sub}</p>}
  </div>
);

// H-50 y H-51: la etiqueta queda conectada al control (htmlFor e id, components/ui/campo.jsx). `required` marca el campo
// obligatorio (asterisco y aria-required); `error` muestra debajo del control por qué el formulario no se puede enviar.
export const Campo = ({ label, hint, children, className, required, error, errorTestId }) => {
  const { hijos, idControl, idAyuda, idError } = useControlAsociado(children, { required, error, hint });
  return (
    <div className={cn('grid gap-1.5', className)}>
      <Label className={cn('text-xs', required && CLASE_OBLIGATORIO)} htmlFor={idControl ?? undefined}>{label}</Label>
      {hijos}
      <ErrorCampo id={idError} testId={errorTestId}>{error}</ErrorCampo>
      {hint && <p id={idAyuda} className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
};

export const CampoTexto = ({ label, hint, value, onChange, placeholder, type = 'text', className, required, error, errorTestId, ...rest }) => (
  <Campo label={label} hint={hint} className={className} required={required} error={error} errorTestId={errorTestId}>
    <Input value={value ?? ''} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} type={type} className="h-9 text-xs" {...rest} />
  </Campo>
);

// Caducidad de un lote nuevo (D18). Si la categoría del artículo está configurada como «no caduca», se puede marcar así en
// lugar de capturar una fecha; si no, la fecha es obligatoria.
export const CampoCaducidad = ({ value, onChange, noCaduca, onNoCaduca, permitido, testId = 'inv-caducidad', label = 'Vence', required, error }) => (
  <Campo label={label} required={required && !noCaduca} error={error}>
    <Input type="date" value={noCaduca ? '' : value ?? ''} onChange={(e) => onChange(e.target.value)} disabled={noCaduca} className="h-9 text-xs" data-testid={testId} />
    {permitido && (
      <label className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
        <Checkbox checked={noCaduca} onCheckedChange={(on) => onNoCaduca(on === true)} data-testid={`${testId}-no-caduca`} />
        No caduca (su categoría está configurada así)
      </label>
    )}
  </Campo>
);

// `ninguno`: etiqueta de una opción que deja el campo vacío (campos opcionales).
const NINGUNO = '__ninguno__';
export const CampoSelect = ({ label, hint, value, onChange, options, placeholder = 'Selecciona…', className, disabled, testId, ninguno, required, error, errorTestId }) => (
  <Campo label={label} hint={hint} className={className} required={required} error={error} errorTestId={errorTestId}>
    <Select value={value || ''} onValueChange={(v) => onChange(v === NINGUNO ? '' : v)} disabled={disabled}>
      {/* min-w-0: una etiqueta larga (lote, almacén) se recorta en el selector en lugar de ensanchar el formulario. */}
      <SelectTrigger className="h-9 min-w-0 text-xs" data-testid={testId}><SelectValue placeholder={placeholder} /></SelectTrigger>
      <SelectContent>
        {ninguno && <SelectItem value={NINGUNO}>{ninguno}</SelectItem>}
        {options.map((o) => <SelectItem key={o.value} value={o.value} disabled={o.disabled}>{o.label}</SelectItem>)}
      </SelectContent>
    </Select>
  </Campo>
);

// Exportación CSV del servidor con los filtros vigentes de la vista (Excel la abre directamente).
export function ExportarCsv({ path, nombre, testId, label = 'Exportar CSV' }) {
  const [busy, setBusy] = useState(false);
  const exportar = async () => {
    setBusy(true);
    try { await download(path, nombre); } catch (e) { toast.error(mensajeError(e)); } finally { setBusy(false); }
  };
  return (
    <Button variant="outline" size="sm" className="h-8 gap-1.5 bg-card text-xs" disabled={busy} onClick={exportar} data-testid={testId}>
      {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />} {label}
    </Button>
  );
}

export const CampoNota = ({ label = 'Nota', value, onChange, placeholder, required, error }) => (
  <Campo label={label} required={required} error={error}>
    <Textarea value={value ?? ''} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} className="min-h-[56px] text-xs" />
  </Campo>
);

// Confirmación que exige un motivo (queda en la auditoría y en el registro del servidor).
// sinMotivo: para acciones que no registran motivo (p. ej. asignar ubicación); no muestra ni exige el texto.
export function MotivoDialog({ open, onOpenChange, title, description, label = 'Motivo', confirmLabel = 'Confirmar', busy, disabled, onConfirm, children, destructive, sinMotivo = false }) {
  const [motivo, setMotivo] = useState('');
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) setMotivo(''); onOpenChange(o); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="text-base">{title}</DialogTitle>
          {description && <DialogDescription className="text-xs">{description}</DialogDescription>}
        </DialogHeader>
        <div className="grid gap-3">
          {children}
          {!sinMotivo && (
            <Campo label={label} required>
              <Textarea value={motivo} onChange={(e) => setMotivo(e.target.value)} className="min-h-[70px] text-xs" placeholder="Describe el motivo…" />
            </Campo>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" size="sm" onClick={() => onOpenChange(false)}>Cancelar</Button>
          <Button size="sm" variant={destructive ? 'destructive' : 'default'} disabled={busy || disabled || (!sinMotivo && !motivo.trim())}
            onClick={async () => { const ok = await onConfirm(motivo.trim()); if (ok !== false) setMotivo(''); }}>
            {busy && <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />} {confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// «Cargar más» para listas con cursor opaco.
export const CargarMas = ({ nextCursor, onClick, loading }) => (nextCursor ? (
  <div className="flex justify-center border-t bg-card py-2">
    <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={onClick} disabled={loading}>
      {loading && <Loader2 className="mr-1 h-3 w-3 animate-spin" />} Cargar más
    </Button>
  </div>
) : null);

// Aviso de que una función del prototipo no está disponible en este entorno (sin servicios externos).
export const NoDisponible = ({ children }) => (
  <p className="rounded-md border border-dashed border-slate-300 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-600">{children}</p>
);
