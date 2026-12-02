import { useEffect, useState } from 'react';
import { ShieldAlert } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';

// DEC-4 (David, 2026-11-30): la estación a la que entra la UP tiene un equipo bloqueado. Quien tiene `produccion.supervisar` puede
// forzar la entrada con un motivo, que queda en la bitácora de la UP. El servidor vuelve a exigir permiso y motivo.
export default function ForzarBloqueoDialog({ pedido, onResolver }) {
  const [motivo, setMotivo] = useState('');
  useEffect(() => { if (pedido) setMotivo(''); }, [pedido]);
  const limpio = motivo.trim();
  const cerrar = () => onResolver(null);
  return (
    <Dialog open={Boolean(pedido)} onOpenChange={(o) => { if (!o) cerrar(); }}>
      <DialogContent className="sm:max-w-md" data-testid="forzar-bloqueo-dialogo">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><ShieldAlert className="h-4 w-4 text-orange-700" />Estación bloqueada</DialogTitle>
          <DialogDescription data-testid="forzar-bloqueo-detalle">{pedido?.detalle}</DialogDescription>
        </DialogHeader>
        <div className="space-y-1.5">
          <Label htmlFor="forzar-motivo" className="text-xs">Motivo para forzar la entrada (obligatorio):</Label>
          <Textarea id="forzar-motivo" data-testid="forzar-bloqueo-motivo" value={motivo} maxLength={500} rows={3}
            onChange={(e) => setMotivo(e.target.value)} placeholder="Por qué se permite entrar a pesar del bloqueo" className="bg-card text-sm" />
          <p className="text-[11px] text-muted-foreground">Queda en la bitácora de la UP con tu nombre y la fecha.</p>
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={cerrar}>Cancelar</Button>
          <Button type="button" data-testid="forzar-bloqueo-confirmar" disabled={!limpio} onClick={() => onResolver(limpio)}>Forzar entrada</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
