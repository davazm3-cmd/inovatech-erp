import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { api, setCsrfToken, ApiError, alVencerSesion, renovarSesion } from '@/lib/api';
import { aplicarSesion as aplicarMarca } from '@/lib/marca';
import { fijarZonaLaboratorio } from '@/lib/fechas';
import { Button } from '@/components/ui/button';
import { marcarCierreSesion, cerrarSesionYProveedor } from '@/lib/salidaSesion';
import {
  AlertDialog, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';

// Sesión del tablero. La identidad y los permisos los entrega el servidor (GET /api/v1/session); la interfaz solo
// los usa para presentar. Cada acción vuelve a autorizarse en el servidor.
const SessionContext = createContext(null);

// `initial` (opcional) fija una sesión ya resuelta: solo para renderizado en servidor y pruebas de presentación.
// Marca del laboratorio y zona horaria de las fechas (B1) con cada sesión que llega.
function aplicarSesion(session) {
  aplicarMarca(session);
  fijarZonaLaboratorio(session?.laboratory_timezone);
}

// Inicio de sesión que regresa a la página actual (el servidor solo acepta rutas internas como destino).
export const urlInicioSesion = () => (typeof window === 'undefined' ? '/auth/login'
  : `/auth/login?return_to=${encodeURIComponent(window.location.pathname + window.location.search)}`);

export function SessionProvider({ children, initial = null }) {
  const [state, setState] = useState(() => {
    if (initial?.session?.csrf_token) setCsrfToken(initial.session.csrf_token);
    return initial || { status: 'loading', session: null, error: null };
  });
  const load = useCallback(async () => {
    // El entorno no requiere sesión (lo muestra la pantalla de inicio); la sesión también lo trae.
    const entorno = await api('/entorno').then((r) => r.environment).catch(() => null);
    try {
      const session = await api('/session');
      setCsrfToken(session.csrf_token);
      aplicarSesion(session);
      setState({ status: 'ready', session, error: null, entorno: session.environment ?? entorno });
    } catch (error) {
      setState({ status: error instanceof ApiError && error.status === 401 ? 'anonymous' : 'error', session: null, error, entorno });
    }
  }, []);
  useEffect(() => { if (!initial) load(); }, [load, initial]);
  // H-112: si la sesión vence a mitad del trabajo (un 401 de cualquier consulta o comando), un aviso encima de todo ofrece
  // volver a entrar en OTRA pestaña (con regreso a esta misma ruta): esta pantalla no se recarga y lo capturado en el
  // formulario sigue ahí. «Ya inicié sesión» lee la sesión nueva (y su token) para repetir la acción.
  const [vencida, setVencida] = useState(false);
  const [sinSesionAun, setSinSesionAun] = useState(false);
  const lista = state.status === 'ready';
  useEffect(() => alVencerSesion(() => { if (lista) { setVencida(true); setSinSesionAun(false); } }), [lista]);
  const continuar = useCallback(async () => {
    const session = await renovarSesion();
    if (!session) { setSinSesionAun(true); return; }
    aplicarSesion(session);
    setState((prev) => ({ ...prev, status: 'ready', session, error: null }));
    setVencida(false);
    toast.success('Sesión iniciada de nuevo', { description: 'Lo que capturaste sigue en la pantalla: repite la acción.' });
  }, []);
  const value = useMemo(() => {
    const caps = new Set(state.session?.lab_capabilities ?? []);
    return {
      ...state,
      reload: load,
      can: (...permissions) => permissions.some((p) => caps.has(p)),
      login: () => { window.location.href = urlInicioSesion(); },
      // Cierra la sesión local y después la del proveedor de identidad (para poder entrar con otro usuario).
      logout: async () => {
        let destino;
        try { destino = await cerrarSesionYProveedor(state.session?.csrf_token); }
        catch (failure) { toast.error(failure.message); return; } // la sesión sigue viva: no se da por cerrada
        setState({ status: 'anonymous', session: null, error: null });
        marcarCierreSesion();
        window.location.href = destino;
      },
    };
  }, [state, load]);
  return (
    <SessionContext.Provider value={value}>
      {children}
      <AlertDialog open={vencida} onOpenChange={(o) => { if (!o) setVencida(false); }}>
        <AlertDialogContent className="sm:max-w-md" data-testid="sesion-vencida">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-base">Tu sesión expiró</AlertDialogTitle>
            <AlertDialogDescription className="text-xs leading-relaxed">
              Para seguir, inicia sesión de nuevo en otra pestaña. Esta pantalla no se cierra ni se recarga: lo que capturaste sigue aquí.
              Cuando termines, vuelve y pulsa «Ya inicié sesión»; después repite la acción.
            </AlertDialogDescription>
          </AlertDialogHeader>
          {sinSesionAun && <p className="text-[11px] text-amber-800" role="status">Todavía no hay una sesión abierta. Inicia sesión en la otra pestaña y vuelve a intentarlo.</p>}
          <AlertDialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setVencida(false)}>Cerrar</Button>
            <Button variant="outline" onClick={continuar} data-testid="sesion-continuar">Ya inicié sesión</Button>
            <Button onClick={() => window.open(urlInicioSesion(), '_blank', 'noopener')} data-testid="sesion-iniciar">Iniciar sesión</Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </SessionContext.Provider>
  );
}

export function useSession() {
  const ctx = useContext(SessionContext);
  if (!ctx) throw new Error('useSession requiere SessionProvider');
  return ctx;
}

// Entorno de la instalación: 'desarrollo', 'produccion' o null mientras no se sabe.
export function useEntorno() {
  const { entorno, session } = useSession();
  return session?.environment ?? entorno ?? null;
}

// Permiso con alcance laboratorio (presentación). Sin sesión lista, siempre falso.
export function useCan(...permissions) {
  const { can, status } = useSession();
  return status === 'ready' && can(...permissions);
}
