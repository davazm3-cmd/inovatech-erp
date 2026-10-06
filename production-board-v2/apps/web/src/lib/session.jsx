import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api, setCsrfToken, ApiError } from '@/lib/api';
import { aplicarSesion } from '@/lib/marca';

// Sesión del tablero. La identidad y los permisos los entrega el servidor (GET /api/v1/session); la interfaz solo
// los usa para presentar. Cada acción vuelve a autorizarse en el servidor.
const SessionContext = createContext(null);

// `initial` (opcional) fija una sesión ya resuelta: solo para renderizado en servidor y pruebas de presentación.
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
  const value = useMemo(() => {
    const caps = new Set(state.session?.lab_capabilities ?? []);
    return {
      ...state,
      reload: load,
      can: (...permissions) => permissions.some((p) => caps.has(p)),
      login: () => { window.location.href = urlInicioSesion(); },
      // Cierra la sesión local y después la del proveedor de identidad (para poder entrar con otro usuario).
      logout: async () => {
        await fetch('/auth/logout', { method: 'POST', credentials: 'same-origin', headers: { 'X-CSRF-Token': state.session?.csrf_token ?? '' } }).catch(() => {});
        setState({ status: 'anonymous', session: null, error: null });
        window.location.href = '/auth/salir';
      },
    };
  }, [state, load]);
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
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
