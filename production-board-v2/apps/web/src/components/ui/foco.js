import { useCallback, useRef } from 'react';

// H-107 (auditoría 2026-10-06, etapa 6): al cerrar un diálogo, cajón o confirmación, el foco del teclado vuelve al botón que
// lo abrió. Radix ya intenta regresar al elemento enfocado al abrir, pero ese elemento a veces ya no existe o no sirve: la
// opción de un menú desplegable (se desmonta al elegirla), o el botón de una fila que se volvió a dibujar tras recargar. Ahí
// el foco caía en <body> y quien usa teclado o lector de pantalla volvía a empezar desde arriba.
// Se recuerda el último elemento enfocado fuera de menús y listas emergentes; al cerrar se regresa a él o, si se volvió a
// dibujar, al elemento equivalente (mismo data-testid o id). Si no queda ninguno, decide Radix como antes.
const EMERGENTE = '[role="menu"],[role="listbox"],[data-radix-popper-content-wrapper]';
let ultimoFueraDeMenu = null;
if (typeof document !== 'undefined') {
  document.addEventListener('focusin', (ev) => {
    const el = ev.target;
    if (el instanceof HTMLElement && el !== document.body && !el.closest(EMERGENTE)) ultimoFueraDeMenu = el;
  }, true);
}

const huella = (el) => (el ? { el, testid: el.getAttribute('data-testid'), id: el.id || null } : null);

// Elemento de origen al abrir: el enfocado si no es el cuerpo ni una opción de menú; si no, el último fuera de menús.
function capturarOrigen() {
  if (typeof document === 'undefined') return null;
  const activo = document.activeElement;
  if (activo instanceof HTMLElement && activo !== document.body && !activo.closest(EMERGENTE)) return huella(activo);
  return huella(ultimoFueraDeMenu);
}

const enfocable = (el) => el instanceof HTMLElement && el.isConnected && !el.matches(':disabled') && !el.closest('[inert]');

function resolverOrigen(origen) {
  if (!origen) return null;
  if (enfocable(origen.el)) return origen.el;
  const css = typeof CSS !== 'undefined' && CSS.escape ? CSS.escape : (s) => s;
  const otro = (origen.testid && document.querySelector(`[data-testid="${css(origen.testid)}"]`))
    || (origen.id && document.getElementById(origen.id));
  return enfocable(otro) ? otro : null;
}

// Manejadores para Content de Radix (Dialog, AlertDialog, Sheet): respeta los que traiga la pantalla y, si ninguno evitó el
// comportamiento por omisión, devuelve el foco al origen.
export function useRetornoFoco({ onOpenAutoFocus, onCloseAutoFocus } = {}) {
  const origen = useRef(null);
  const alAbrir = useCallback((ev) => {
    origen.current = capturarOrigen();
    onOpenAutoFocus?.(ev);
  }, [onOpenAutoFocus]);
  const alCerrar = useCallback((ev) => {
    onCloseAutoFocus?.(ev);
    const destino = ev.defaultPrevented ? null : resolverOrigen(origen.current);
    origen.current = null;
    if (destino) {
      ev.preventDefault();
      destino.focus({ preventScroll: true });
    }
  }, [onCloseAutoFocus]);
  return { onOpenAutoFocus: alAbrir, onCloseAutoFocus: alCerrar };
}
