import {
  SearchX,
  Loader2,
  AlertTriangle,
  Lock,
  FileWarning,
  GitBranch,
} from 'lucide-react';
import { Button } from '@/components/ui/button';

// Estados visuales compartidos para todas las vistas de Producción · Calidad.
// Cada estado recibe microcopy específica según el contexto.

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

export const LoadingState = ({ label = 'Cargando…' }) => (
  <div className="flex flex-1 flex-col items-center justify-center px-6 py-16 text-center">
    <Loader2 className="h-6 w-6 animate-spin text-primary" />
    <p className="mt-3 text-xs text-muted-foreground">{label}</p>
  </div>
);

export const ErrorState = ({ title = 'No se pudo cargar la información', description, onRetry }) => (
  <div className="flex flex-1 flex-col items-center justify-center px-6 py-16 text-center">
    <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-red-200 bg-red-50 text-red-600">
      <AlertTriangle className="h-5 w-5" />
    </div>
    <p className="mt-4 text-sm font-semibold">{title}</p>
    <p className="mt-1 max-w-sm text-xs leading-relaxed text-muted-foreground">
      {description || 'Ocurrió un error al consultar los datos. Intenta nuevamente.'}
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
    <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-amber-200 bg-amber-50 text-amber-600">
      <Lock className="h-5 w-5" />
    </div>
    <p className="mt-4 text-sm font-semibold">{title}</p>
    <p className="mt-1 max-w-sm text-xs leading-relaxed text-muted-foreground">
      {description ||
        'Tu perfil no tiene permiso para inspeccionar o liberar calidad. Solicita el acceso al responsable del laboratorio.'}
    </p>
  </div>
);

export const IncompleteState = ({ title = 'Datos incompletos', description, action }) => (
  <div className="flex flex-1 flex-col items-center justify-center px-6 py-16 text-center">
    <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-amber-200 bg-amber-50 text-amber-600">
      <FileWarning className="h-5 w-5" />
    </div>
    <p className="mt-4 text-sm font-semibold">{title}</p>
    <p className="mt-1 max-w-sm text-xs leading-relaxed text-muted-foreground">
      {description || 'Falta información para completar esta acción.'}
    </p>
    {action}
  </div>
);

export const ConflictState = ({ title = 'Conflicto de inspección', description, action }) => (
  <div className="flex flex-1 flex-col items-center justify-center px-6 py-16 text-center">
    <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-orange-200 bg-orange-50 text-orange-600">
      <GitBranch className="h-5 w-5" />
    </div>
    <p className="mt-4 text-sm font-semibold">{title}</p>
    <p className="mt-1 max-w-sm text-xs leading-relaxed text-muted-foreground">
      {description || 'Otra persona ya modificó esta partida mientras la revisabas.'}
    </p>
    {action}
  </div>
);

export default {
  EmptyState,
  LoadingState,
  ErrorState,
  RestrictedState,
  IncompleteState,
  ConflictState,
};
