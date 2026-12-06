import { useCallback, useState } from 'react';
import { toast } from 'sonner';
import { Lock } from 'lucide-react';
import { ApiError, describeError } from '@/lib/api';
import { useCommand } from '@/lib/useApi';
import { useSession } from '@/lib/session';
import { cn } from '@/lib/utils';
import { conFechas } from '@/lib/fechas';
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
import { LoadingState, ErrorState, RestrictedState } from '../StateViews';
import { toneBadge } from './constantes';

// Permisos de presentación (el servidor vuelve a autorizar cada lectura y cada comando).
export function usePermisosRutas() {
  const { can, session } = useSession();
  return {
    puedeEditar: can('produccion.configurar'),
    puedeVerPartidas: can('produccion.leer'),
    zona: session?.laboratory_timezone,
  };
}

// Mensaje legible de un error del API: sin el prefijo «CODIGO: » que agrega el servidor a los rechazos de negocio (AUD-123: ya lo
// quita ApiError, lib/mensajesError.js).
export function mensajeError(error) {
  if (error instanceof ApiError && [400, 404, 409, 422].includes(error.status)) {
    return conFechas(error.message) || describeError(error);
  }
  return describeError(error);
}

// Ejecuta un comando: aviso de éxito, aviso de error con el motivo del servidor y recarga si otra persona cambió el dato.
export function useAccion() {
  const { run, busy } = useCommand();
  const ejecutar = useCallback(async (path, body, { success, onConflict, onError } = {}) => run(path, body, {
    success,
    onError: (error) => {
      const conflicto = error instanceof ApiError && error.code === 'REVISION_CAMBIO';
      // Resultado incierto (red o 5xx): no se afirma que falló; el aviso dice que pudo quedar hecho y que reintentar no duplica.
      toast.error(conflicto ? 'Otra persona modificó este dato' : error.incierto ? describeError(error) : 'No se pudo completar la acción', {
        description: conflicto ? `${mensajeError(error)}. Se recargaron los datos vigentes.` : error.incierto ? undefined : mensajeError(error),
      });
      if (conflicto) onConflict?.(error);
      onError?.(error);
    },
  }), [run]);
  return { ejecutar, busy };
}

// Estados reales de una consulta (cargando, error, sin permiso). Devuelve null si hay datos que mostrar.
export function estadoConsulta(query, { cargando = 'Cargando…', restringido, error = 'No se pudo consultar la información.' } = {}) {
  if (query.error instanceof ApiError && query.error.status === 403) {
    return <RestrictedState description={restringido || 'Tu perfil no tiene permiso para consultar esta información. Solicita el acceso al responsable del laboratorio.'} />;
  }
  if (query.error && !query.data) return <ErrorState description={`${error} ${mensajeError(query.error)}`} onRetry={query.reload} />;
  if (query.loading && !query.data) return <LoadingState label={cargando} />;
  return null;
}

export const Chip = ({ tone = 'slate', className, children, title }) => (
  <span title={title} className={cn('inline-flex shrink-0 items-center gap-1 rounded-full border px-1.5 py-0.5 text-[10px] font-medium', toneBadge(tone), className)}>
    {children}
  </span>
);

export const AvisoSoloLectura = ({ children }) => (
  <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-2 text-[11px] text-amber-800">
    <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" />
    <p>{children || 'Solo lectura: editar rutas, estaciones y líneas requiere el permiso «produccion.configurar».'}</p>
  </div>
);

// Confirmación explícita antes de un comando con efectos (publicar, archivar, descartar, desactivar).
export function useConfirmacion() {
  const [estado, setEstado] = useState(null);
  const confirmar = useCallback((opciones) => new Promise((resolve) => setEstado({ ...opciones, resolve })), []);
  const cerrar = (valor) => { estado?.resolve(valor); setEstado(null); };
  const dialogo = (
    <AlertDialog open={!!estado} onOpenChange={(open) => { if (!open) cerrar(false); }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{estado?.titulo}</AlertDialogTitle>
          <AlertDialogDescription asChild>
            <div className="space-y-2 text-sm text-muted-foreground">{estado?.descripcion}</div>
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel onClick={() => cerrar(false)}>Cancelar</AlertDialogCancel>
          <AlertDialogAction
            className={estado?.peligro ? 'bg-red-600 text-white hover:bg-red-700' : undefined}
            onClick={() => cerrar(true)}
          >
            {estado?.accion || 'Confirmar'}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
  return { confirmar, dialogo };
}

export const SubHeader = ({ icon: Icon, title, count, children }) => (
  <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b bg-card px-4 py-2.5 sm:px-5">
    <div className="flex min-w-0 items-center gap-2">
      {Icon && <Icon className="h-4 w-4 shrink-0 text-primary" />}
      <h2 className="truncate text-sm font-semibold">{title}</h2>
      {count !== undefined && <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">{count}</span>}
    </div>
    {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
  </div>
);
