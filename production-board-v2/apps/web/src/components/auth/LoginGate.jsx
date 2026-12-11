import { useEffect, useRef, useState } from 'react';
import { ArrowRight, ShieldAlert } from 'lucide-react';
import { useSession, useEntorno } from '@/lib/session';
import { cerrandoSesion } from '@/lib/salidaSesion';
import escaner from '@/assets/acceso/escaner.jpg';
import logo from '@/assets/acceso/logo.png';
import jakarta from '@/assets/acceso/plus-jakarta-sans.woff2';

// Puerta de acceso del tablero: sin sesión válida no se muestra ningún dato. El inicio de sesión es OIDC (el proveedor de
// identidad configurado); al volver, el servidor redirige a la misma ruta. Diseño «E · Fondo blanco» (David, 2026-12-10),
// el mismo del tema de acceso de Keycloak (deploy/keycloak-tema).
const TITULOS = "'Plus Jakarta Sans', 'Inter', ui-sans-serif, system-ui, sans-serif";
const FUENTE = `@font-face{font-family:'Plus Jakarta Sans';font-style:normal;font-weight:200 800;font-display:swap;src:url(${jakarta}) format('woff2')}`;
const IMAGEN = {
  backgroundImage: `url(${escaner})`,
  backgroundSize: 'cover',
  backgroundPosition: 'center 40%',
  WebkitMaskImage: 'radial-gradient(ellipse 50% 50% at 50% 50%, #000 55%, transparent 100%)',
  maskImage: 'radial-gradient(ellipse 50% 50% at 50% 50%, #000 55%, transparent 100%)',
};

// Sin sesión se va directo a la página de acceso del proveedor (David, 2026-12-10: «es totalmente innecesario que me
// pida Iniciar sesión»). Freno contra ciclos: si en VENTANA_MS ya hubo MAX_AUTOMATICOS idas automáticas sin llegar a una
// sesión (cookies bloqueadas, cuenta sin vincular…), se queda aquí con el botón. Al tener sesión se borra la cuenta.
const CLAVE = 'inv-acceso-automatico';
const VENTANA_MS = 20000;
const MAX_AUTOMATICOS = 2;
function idasRecientes() {
  try {
    const ahora = Date.now();
    return JSON.parse(sessionStorage.getItem(CLAVE) || '[]').filter((t) => typeof t === 'number' && ahora - t < VENTANA_MS);
  } catch { return []; }
}
function puedeIrSolo() {
  const idas = idasRecientes();
  if (idas.length >= MAX_AUTOMATICOS) return false;
  try { sessionStorage.setItem(CLAVE, JSON.stringify([...idas, Date.now()])); } catch { return false; } // sin almacenamiento no hay freno: botón
  return true;
}

export default function LoginGate({ children }) {
  const { status, login, reload, error } = useSession();
  const entorno = useEntorno();
  // La puerta con el botón solo se dibuja si el freno detuvo la ida automática; mientras se verifica la sesión o se va al
  // proveedor, la pantalla queda en blanco para que no parpadee antes de la página de acceso (David, 2026-12-10).
  const [conBoton, setConBoton] = useState(false);
  const intentado = useRef(false);
  useEffect(() => {
    if (status === 'ready') { try { sessionStorage.removeItem(CLAVE); } catch { /* nada */ } return; }
    if (status !== 'anonymous' || intentado.current || cerrandoSesion()) return;
    intentado.current = true; // una sola ida por carga de la página
    if (puedeIrSolo()) login(); else setConBoton(true);
  }, [status, login]);
  // Atrás desde la página de acceso puede restaurar esta página de la caché del navegador con el estado ya «intentado»:
  // se recarga para pasar de nuevo por la ida automática o por el freno, y no quedar en blanco.
  useEffect(() => {
    const alVolver = (e) => { if (e.persisted && status !== 'ready') window.location.reload(); };
    window.addEventListener('pageshow', alVolver);
    return () => window.removeEventListener('pageshow', alVolver);
  }, [status]);
  if (status === 'ready') return children;
  if (status === 'loading' || (status === 'anonymous' && !conBoton)) {
    return (
      <div className="min-h-[100dvh] bg-white" aria-busy="true">
        <p role="status" className="sr-only">Mancilla InovvaTech · Verificando sesión…</p>
      </div>
    );
  }
  return (
    <div className="flex min-h-[100dvh] flex-col gap-6 bg-white px-6 py-6 text-[#0B1220] lg:gap-10 lg:px-12 lg:py-9">
      <style>{FUENTE}</style>
      <header className="flex items-center gap-3.5">
        <img src={logo} alt="" width="48" height="48" className="h-12 w-12 rounded-lg border border-blue-400/40 object-cover" />
        <span className="text-[17px] font-bold" style={{ fontFamily: TITULOS }}>Mancilla InovvaTech</span>
      </header>
      <div className="mx-auto flex w-full max-w-[1344px] flex-1 flex-col items-stretch justify-between gap-8 lg:flex-row lg:items-center lg:gap-14">
        <section aria-label="Mancilla InovvaTech" className="flex flex-col items-center gap-2 text-center lg:max-w-[640px] lg:flex-[1_1_520px]">
          <p className="m-0 text-[34px] font-extrabold leading-[1.06] tracking-[-0.03em] lg:text-5xl" style={{ fontFamily: TITULOS }}>Del escáner al resultado final.</p>
          <div role="img" aria-label="Corona dental digital rodeada de partículas de luz azul" className="aspect-[1.25/1] w-full max-w-[480px] lg:max-w-none" style={IMAGEN} />
          <p className="m-0 text-lg font-semibold leading-[1.35] tracking-[-0.01em] text-slate-700 lg:text-[22px]" style={{ fontFamily: TITULOS }}>
            Tecnología y arte en sinergia: <span className="text-blue-700">trabajamos cada caso como si fuera propio.</span>
          </p>
        </section>
        <div className="flex flex-col gap-6 border-t border-blue-600/25 pt-7 lg:flex-[0_1_440px] lg:border-l lg:border-t-0 lg:py-2 lg:pl-12">
          <div className="flex flex-col gap-1.5">
            <h1 className="m-0 text-[28px] font-bold text-[#0B1220]" style={{ fontFamily: TITULOS }}>Inicia sesión</h1>
            {entorno === 'desarrollo' && <p className="m-0 text-xs text-slate-600" data-testid="aviso-entorno-inicio">Entorno de desarrollo · datos de ejemplo</p>}
          </div>
          {status === 'anonymous' ? (
            <>
              <p className="m-0 text-sm text-slate-600">Usa la cuenta que te dio el laboratorio.</p>
              <button type="button" onClick={login} className="flex min-h-[52px] items-center justify-between bg-blue-600 px-5 text-left text-[15px] font-semibold text-white transition-colors hover:bg-blue-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600">
                Iniciar sesión
                <ArrowRight className="h-5 w-5" aria-hidden="true" />
              </button>
            </>
          ) : (
            <>
              <p className="inline-flex items-center gap-2 text-sm text-destructive"><ShieldAlert className="h-4 w-4" /> No se pudo contactar al servidor.</p>
              <p className="-mt-4 text-xs text-slate-600">{error?.message}</p>
              <button type="button" onClick={reload} className="min-h-[48px] border border-slate-300 px-5 text-left text-[15px] font-semibold text-[#0B1220] transition-colors hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600">Reintentar</button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
