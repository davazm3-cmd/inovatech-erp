import { useCallback, useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { Button } from './button';
import {
  AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from './alert-dialog';

// H-116 (auditoría 2026-10-06, etapa 6): confirmación antes de una acción de un clic que no se deshace (publicar o cerrar una
// ruta, cerrar un acuse, descartar un bulto, cancelar o archivar una nota). Dice qué pasará; el servidor vuelve a revisar
// las condiciones al ejecutar. Uso:
//   const { pedir, confirmacion } = useConfirmar();
//   <Button onClick={() => pedir({ titulo, descripcion, confirmar: 'Publicar ruta', accion: () => ejecutar(…) })}>…</Button>
//   {confirmacion}
// `destructiva` pinta el botón en rojo. Mientras la acción corre, el diálogo sigue abierto y no se puede repetir; al terminar
// (bien o con el aviso de error de la pantalla) se cierra y el foco vuelve al botón que la pidió (H-107).
export function useConfirmar() {
  const [pedido, setPedido] = useState(null);
  const [ocupado, setOcupado] = useState(false);
  // Conserva el último contenido mientras el diálogo se cierra (animación) para no mostrarlo vacío.
  const ultimo = useRef(null);
  if (pedido) ultimo.current = pedido;
  const p = pedido ?? ultimo.current;
  const pedir = useCallback((nuevo) => setPedido(nuevo), []);
  const confirmar = async () => {
    if (!pedido || ocupado) return;
    setOcupado(true);
    try { await pedido.accion(); } finally { setOcupado(false); setPedido(null); }
  };
  const confirmacion = (
    <AlertDialog open={Boolean(pedido)} onOpenChange={(abierto) => { if (!abierto && !ocupado) setPedido(null); }}>
      <AlertDialogContent className="sm:max-w-md" data-testid="confirmar-accion">
        <AlertDialogHeader>
          <AlertDialogTitle className="text-base">{p?.titulo}</AlertDialogTitle>
          <AlertDialogDescription className="text-xs leading-relaxed">{p?.descripcion}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter className="gap-2">
          <AlertDialogCancel disabled={ocupado} data-testid="confirmar-volver">Volver</AlertDialogCancel>
          <Button variant={p?.destructiva ? 'destructive' : 'default'} disabled={ocupado} onClick={confirmar} className="gap-1.5" data-testid="confirmar-si">
            {ocupado && <Loader2 className="h-4 w-4 animate-spin" />}{p?.confirmar ?? 'Confirmar'}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
  return { pedir, confirmacion };
}
