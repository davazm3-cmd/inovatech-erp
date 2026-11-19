import { AlertTriangle, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  AlertDialog, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { cerrarAvisoParte, recargarAhora, useAvisoParte } from '@/lib/recargaSegura';

// Aviso de lib/recargaSegura.js: una parte del portal no se pudo descargar (suele ser porque se publicó una versión nueva) y
// no se recargó sola porque había algo que perder o porque ya se había recargado. La pantalla anterior sigue debajo, intacta.
const RAZON = {
  cambios: 'Hay cambios sin guardar en esta pantalla.',
  texto: 'Escribiste en un campo de esta pantalla y quizá no lo has guardado.',
  escritura: 'Se está guardando una operación.',
  repetido: 'La página ya se recargó hace poco y la parte sigue sin llegar.',
};

export default function AvisoParteNoCargada() {
  const aviso = useAvisoParte();
  const seguir = () => { cerrarAvisoParte(); window.history.back(); };
  return (
    <AlertDialog open={Boolean(aviso)}>
      <AlertDialogContent className="sm:max-w-md" data-testid="aviso-parte-no-cargada">
        <AlertDialogHeader>
          <AlertDialogTitle className="flex items-center gap-2 text-base"><AlertTriangle className="h-4 w-4 text-amber-700" /> No se pudo abrir esta parte del portal</AlertDialogTitle>
          <AlertDialogDescription asChild>
            <div className="space-y-2 text-xs leading-relaxed">
              <p>Probablemente se publicó una versión nueva del portal. Para abrirla hay que recargar la página.</p>
              {aviso && <p>{RAZON[aviso.motivo] ?? RAZON.repetido}</p>}
              <p className="font-medium text-foreground">Al recargar se pierde lo que no se haya guardado.{aviso?.conPantalla ? ' Si quieres guardarlo antes, elige «Seguir aquí».' : ''}</p>
            </div>
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter className="gap-2">
          {aviso?.conPantalla && <Button variant="outline" onClick={seguir} data-testid="aviso-parte-seguir">Seguir aquí</Button>}
          <Button onClick={recargarAhora} className="gap-1.5" data-testid="aviso-parte-recargar"><RefreshCw className="h-4 w-4" /> Recargar</Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
