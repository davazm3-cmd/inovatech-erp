import { Loader2, LogIn, ShieldAlert } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useSession, useEntorno } from '@/lib/session';

// Puerta de acceso del tablero: sin sesión válida no se muestra ningún dato. El inicio de sesión es OIDC (el proveedor de
// identidad configurado); al volver, el servidor redirige a la misma ruta.
export default function LoginGate({ children }) {
  const { status, login, reload, error } = useSession();
  const entorno = useEntorno();
  if (status === 'ready') return children;
  return (
    <div className="flex min-h-[100dvh] items-center justify-center bg-background p-6">
      <div className="w-full max-w-sm rounded-xl border bg-card p-6 text-center shadow-sm">
        <p className="text-sm font-bold tracking-tight">LAB INOVATECH · LABDEN 2.0</p>
        {entorno === 'desarrollo' && <p className="mt-1 text-xs text-muted-foreground" data-testid="aviso-entorno-inicio">Entorno de desarrollo · datos de ejemplo</p>}
        {status === 'loading' ? (
          <p className="mt-6 inline-flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Verificando sesión…</p>
        ) : status === 'anonymous' ? (
          <>
            <p className="mt-6 text-sm">Inicie sesión con su usuario del laboratorio.</p>
            <Button className="mt-4 w-full gap-2" onClick={login}><LogIn className="h-4 w-4" /> Iniciar sesión</Button>
          </>
        ) : (
          <>
            <p className="mt-6 inline-flex items-center gap-2 text-sm text-destructive"><ShieldAlert className="h-4 w-4" /> No se pudo contactar al servidor.</p>
            <p className="mt-1 text-xs text-muted-foreground">{error?.message}</p>
            <Button variant="outline" className="mt-4 w-full" onClick={reload}>Reintentar</Button>
          </>
        )}
      </div>
    </div>
  );
}
