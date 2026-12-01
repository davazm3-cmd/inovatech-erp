import { useState } from 'react';
import { toast } from 'sonner';
import { Undo2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useApiQuery, useCommand } from '@/lib/useApi';
import { describeError } from '@/lib/api';
import { fmtFechaHora } from '@/lib/calidad';

// LOG-04 (David, 2026-11-30, DV-1130-07): todo paquete que Logística devuelve desde ruta llega aquí para su revisión.
// Sin pendientes no ocupa lugar. Calidad lo marca revisado con una nota.
const DevolucionesPorRevisar = ({ canManage }) => {
  const { enviarComando } = useCommand();
  const lista = useApiQuery('/calidad/devoluciones?estado=pendiente');
  const [revisar, setRevisar] = useState(null);
  const [nota, setNota] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const items = lista.data?.items ?? [];
  if (!items.length) return null;

  const enviar = async () => {
    setOcupado(true);
    try {
      await enviarComando(`/calidad/devoluciones/${revisar.id}/revision`, { expected_revision: revisar.revision, resolution: nota.trim() });
      toast.success(`${revisar.package_code}: revisado`);
      setRevisar(null);
      setNota('');
    } catch (e) {
      toast.error(describeError(e));
    } finally {
      setOcupado(false);
      lista.reload();
    }
  };

  return (
    <section className="mb-3 rounded-md border border-amber-300/60 bg-amber-50/40 p-3 dark:bg-amber-950/10" data-testid="devoluciones-por-revisar">
      <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold"><Undo2 className="h-4 w-4" />Devueltos por Logística, por revisar ({items.length})</h3>
      <ul className="space-y-1.5">
        {items.map((d) => (
          <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span><strong>{d.package_code}</strong> · {d.shipment_code} · {d.reason} · {fmtFechaHora(d.created_at)}</span>
            {canManage && <Button size="sm" variant="outline" onClick={() => { setRevisar(d); setNota(''); }}>Marcar revisado</Button>}
          </li>
        ))}
      </ul>
      <Dialog open={!!revisar} onOpenChange={(o) => !o && setRevisar(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Revisar {revisar?.package_code}</DialogTitle>
            <DialogDescription>Escribe el resultado de la revisión de Calidad del paquete devuelto.</DialogDescription>
          </DialogHeader>
          <Textarea value={nota} onChange={(e) => setNota(e.target.value)} className="min-h-[80px] text-xs" aria-label="Resultado de la revisión" />
          <DialogFooter>
            <Button variant="outline" onClick={() => setRevisar(null)}>Cancelar</Button>
            <Button disabled={!nota.trim() || ocupado} onClick={enviar}>Marcar revisado</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
};

export default DevolucionesPorRevisar;
