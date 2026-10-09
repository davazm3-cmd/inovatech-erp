import { useEffect, useState } from 'react';
import { ArrowRight, Check, Loader2 } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Checkbox } from '@/components/ui/checkbox';
import { stationLabel } from '@/lib/flow';

// Adelantar una UP a un paso posterior (supervisión): exige motivo y queda como movimiento excepcional auditado.
export function AdelantarDialog({ target, onOpenChange, onConfirm }) {
  const [motivo, setMotivo] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (target) setMotivo(''); }, [target]);
  if (!target) return null;
  const { unit, node } = target;
  return (
    <Dialog open={!!target} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><ArrowRight className="h-4 w-4 text-primary" /> Adelantar {unit.id}</DialogTitle>
          <DialogDescription>
            De {stationLabel(unit.station)} al paso {node.ordinal} ({node.label} · {stationLabel(node.station_code)}). Es un movimiento excepcional: se registra
            con tu usuario y el motivo. Nunca salta la inspección de Calidad.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-1.5">
          <Label className="text-xs">Motivo</Label>
          <Textarea value={motivo} maxLength={500} onChange={(e) => setMotivo(e.target.value)} className="min-h-[80px] text-sm" placeholder="Por qué se omiten los pasos intermedios" />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>Cancelar</Button>
          <Button disabled={busy || !motivo.trim()} className="gap-1.5" onClick={async () => { setBusy(true); await onConfirm(unit, node.ordinal, motivo.trim()); setBusy(false); onOpenChange(false); }}>
            {busy && <Loader2 className="h-4 w-4 animate-spin" />} Adelantar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// Entrega al cliente de las UP listas de una orden: quién recibe y evidencia. Si quedan UP de la orden en flujo,
// la entrega es parcial y la orden sigue abierta.
export function EntregaDialog({ target, onOpenChange, onConfirm }) {
  const [recibe, setRecibe] = useState('');
  const [evidencia, setEvidencia] = useState('');
  const [sel, setSel] = useState({});
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!target) return;
    setRecibe('');
    setEvidencia('');
    setSel(Object.fromEntries(target.listas.map((u) => [u.uuid, true])));
  }, [target]);
  if (!target) return null;
  const elegidas = target.listas.filter((u) => sel[u.uuid]);
  return (
    <Dialog open={!!target} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><Check className="h-4 w-4 text-emerald-700" /> Entregar · {target.orderCode}</DialogTitle>
          <DialogDescription>Registra la entrega al cliente. Solo se entregan UP liberadas por Calidad y en Entrega.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <div className="rounded-lg border">
            {target.listas.map((u) => (
              <label key={u.uuid} className="flex items-center gap-2 border-b px-3 py-2 text-xs last:border-b-0">
                <Checkbox checked={!!sel[u.uuid]} onCheckedChange={(v) => setSel((p) => ({ ...p, [u.uuid]: !!v }))} />
                <span className="font-mono font-semibold">{u.id}</span><span className="text-muted-foreground">{u.tipo}</span>
              </label>
            ))}
          </div>
          {target.pendientes > 0 && <p className="text-[11px] text-amber-700">{target.pendientes} UP de esta orden siguen en flujo: la entrega será parcial.</p>}
          <div className="grid gap-1.5"><Label className="text-xs">Recibe</Label>
            <Input value={recibe} maxLength={160} onChange={(e) => setRecibe(e.target.value)} placeholder="Nombre de quien recibe" /></div>
          <div className="grid gap-1.5"><Label className="text-xs">Evidencia (opcional)</Label>
            <Input value={evidencia} maxLength={500} onChange={(e) => setEvidencia(e.target.value)} placeholder="Firma, folio de acuse, foto…" /></div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>Cancelar</Button>
          <Button disabled={busy || !recibe.trim() || !elegidas.length} className="gap-1.5 bg-emerald-600 hover:bg-emerald-700"
            onClick={async () => { setBusy(true); await onConfirm(target.orderId, { unitIds: elegidas.map((u) => u.uuid), receivedBy: recibe.trim(), evidence: evidencia.trim() }); setBusy(false); onOpenChange(false); }}>
            {busy && <Loader2 className="h-4 w-4 animate-spin" />} Registrar entrega
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
