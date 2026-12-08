import {Button} from '@/components/ui/button';
import {AlertDialog,AlertDialogCancel,AlertDialogContent,AlertDialogDescription,AlertDialogFooter,AlertDialogHeader,AlertDialogTitle} from '@/components/ui/alert-dialog';

// Aviso al salir de Captura con cambios sin guardar. Usa el diálogo del ERP (ui/alert-dialog, el mismo de «Cambios sin guardar»):
// centrado, con fondo oscurecido y los botones del sistema (David, 2026-12-07). Escape y «Quedarme aquí» dejan al usuario en la
// pantalla; mientras se guarda no se cierra. Si esta edición no se guarda desde aquí, no se muestra «Guardar borrador y salir»
// deshabilitado: se explica cómo guardarla, y los botones se acomodan sin salirse del diálogo (David, 2026-12-08).
export default function SalidaCapturaDialog({pending,saving,canSave,onSave,onDiscard,onStay}) {
 return <AlertDialog open onOpenChange={abierto=>{if(!abierto&&!saving)onStay();}}>
  <AlertDialogContent className="sm:max-w-lg" data-capture-id="captura.salida-captura-dialog.pantalla-01" data-help-id="captura.editor">
   <AlertDialogHeader>
    <AlertDialogTitle className="text-base">Salir de captura</AlertDialogTitle>
    <AlertDialogDescription className="text-sm leading-relaxed">{pending?'Hay una acción o archivos pendientes. Recupera o completa tu resultado antes de salir.':'Hay cambios sin guardar. Elige cómo continuar.'}</AlertDialogDescription>
    {!canSave&&!pending&&<p className="text-sm text-muted-foreground" data-capture-id="captura.salida-captura-dialog.mensaje-01" data-capture-kind="mensaje">Para conservar tus cambios, quédate aquí y guárdalos con el botón de la pantalla.</p>}
   </AlertDialogHeader>
   <AlertDialogFooter className="flex-wrap gap-2 sm:space-x-0">
    <AlertDialogCancel disabled={saving}>Quedarme aquí</AlertDialogCancel>
    <Button type="button" variant="outline" className="text-destructive hover:text-destructive" disabled={pending||saving} onClick={onDiscard}>Descartar cambios y salir</Button>
    {canSave&&<Button type="button" disabled={pending||saving} onClick={onSave}>Guardar borrador y salir</Button>}
   </AlertDialogFooter>
  </AlertDialogContent>
 </AlertDialog>;
}
