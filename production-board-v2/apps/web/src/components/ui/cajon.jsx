import * as DialogPrimitive from '@radix-ui/react-dialog';
import { cn } from '@/lib/utils';
import { useRetornoFoco } from './foco';
import { clasePanel } from './panel';

// H-52 (auditoría 2026-10-06, etapa 6): cajón lateral (o pantalla completa) con el comportamiento de un diálogo modal de Radix,
// para los paneles propios que eran un <div role="dialog"> sin teclado: Escape lo cierra (solo el de encima, si hay otro
// diálogo abierto dentro), el foco entra al abrir y no se escapa con el tabulador a lo de atrás, y al cerrar vuelve al botón
// que lo abrió (H-107, ./foco.js). Cerrado no queda montado: nada de él recibe el foco.
// El contenido conserva su propia cabecera y su botón «Cerrar»; aquí no se agrega otro. `etiqueta` nombra el diálogo para el
// lector de pantalla (título oculto). `variante`: 'lateral' (derecha) o 'completa'. `tamano`: 'angosto' o 'amplio' (./panel.js).
// `vistazo` (David, 2026-12-09, «como Notion»): panel lateral que no bloquea lo de atrás. Sin sombra ni bloqueo, la lista sigue
// activa: un clic en otro registro cambia el panel sin cerrarlo. Se cierra con su botón o con Escape, no con un clic afuera.
const ENFOCABLES = 'a[href],button:not([disabled]),input:not([disabled]):not([type="hidden"]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';
function cicloTab(ev) {
  // Solo el Tab nacido en el propio panel: un diálogo anidado (otro portal, mismo árbol de React) maneja su propio foco.
  if (!ev.currentTarget.contains(ev.target)) return;
  const items = [...ev.currentTarget.querySelectorAll(ENFOCABLES)].filter((el) => el.getClientRects().length > 0);
  if (!items.length) { ev.preventDefault(); return; }
  const [primero, ultimo] = [items[0], items.at(-1)];
  const actual = document.activeElement;
  if (ev.shiftKey && (actual === primero || actual === ev.currentTarget)) { ev.preventDefault(); ultimo.focus(); }
  else if (!ev.shiftKey && actual === ultimo) { ev.preventDefault(); primero.focus(); }
}

export function Cajon({ open = true, onClose, etiqueta, variante = 'lateral', tamano, className, overlayClassName, children, testId, vistazo = false }) {
  const retorno = useRetornoFoco();
  const noModal = vistazo && variante === 'lateral';
  return (
    <DialogPrimitive.Root open={open} modal={!noModal} onOpenChange={(abierto) => { if (!abierto) onClose?.(); }}>
      <DialogPrimitive.Portal>
        {variante === 'lateral' && !noModal && (
          <DialogPrimitive.Overlay className={cn('fixed inset-0 z-50 bg-black/30 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0', overlayClassName)} />
        )}
        <DialogPrimitive.Content
          {...retorno}
          // Radix arma su manejador de Escape una o dos tareas después de montar la capa (ver ui/dropdown-menu.jsx): un Escape en
          // esa ventana se ignoraba y el cajón seguía abierto. Si Radix no lo atendió (sin preventDefault) y la tecla nació
          // dentro de este cajón (no en un diálogo anidado, que vive en otro portal), se cierra aquí.
          onKeyDown={(ev) => {
            if (ev.key === 'Escape' && !ev.defaultPrevented && ev.currentTarget.contains(ev.target)) { ev.preventDefault(); onClose?.(); }
            // H-52 también en vistazo: el tabulador da la vuelta dentro del panel y no se escapa a la lista (el ratón sí llega a ella).
            if (noModal && ev.key === 'Tab' && !ev.defaultPrevented) cicloTab(ev);
          }}
          onInteractOutside={noModal ? (ev) => ev.preventDefault() : undefined}
          aria-describedby={undefined}
          data-testid={testId}
          className={cn(
            'fixed z-50 flex flex-col bg-card focus:outline-none',
            variante === 'lateral'
              ? 'inset-y-0 right-0 h-full w-full max-w-lg border-l shadow-xl data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:slide-out-to-right data-[state=open]:slide-in-from-right'
              : 'inset-0',
            variante === 'lateral' && clasePanel(tamano),
            className,
          )}
        >
          <DialogPrimitive.Title className="sr-only">{etiqueta}</DialogPrimitive.Title>
          {children}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
