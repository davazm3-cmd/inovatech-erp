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
// DV-1201-01 (David, 2026-12-01): mientras esté pendiente, o retenido, el envío no vuelve a salir. Calidad lo revisa con un
// resultado (liberar o retener) y una nota; la no conformidad de lo retenido se abre aparte, a mano. Sin casos no ocupa lugar.
const DevolucionesPorRevisar = ({ canManage }) => {
  const { enviarComando } = useCommand();
  const lista = useApiQuery('/calidad/devoluciones?estado=activo');
  const [revisar, setRevisar] = useState(null);
  const [nota, setNota] = useState('');
  const [resultado, setResultado] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const items = lista.data?.items ?? [];
  if (!items.length) return null;

  const enviar = async () => {
    setOcupado(true);
    try {
      if (revisar.status === 'pendiente') await enviarComando(`/calidad/devoluciones/${revisar.id}/revision`, { expected_revision: revisar.revision, outcome: resultado, resolution: nota.trim() });
      else await enviarComando(`/calidad/devoluciones/${revisar.id}/liberacion`, { expected_revision: revisar.revision, note: nota.trim() });
      toast.success(`${revisar.package_code}: ${resultado === 'liberar' ? 'liberado' : 'retenido'}`);
      setRevisar(null);
      setNota('');
      setResultado('');
    } catch (e) {
      toast.error(describeError(e));
    } finally {
      setOcupado(false);
      lista.reload();
    }
  };

  return (
    <section className="mb-3 rounded-md border border-amber-300/60 bg-amber-50/40 p-3 dark:bg-amber-950/10" data-testid="devoluciones-por-revisar">
      <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold"><Undo2 className="h-4 w-4" />Devueltos por Logística ({items.length}) · no vuelven a salir hasta que Calidad los libere</h3>
      <ul className="space-y-1.5">
        {items.map((d) => (
          <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span><strong>{d.package_code}</strong> · {d.shipment_code} · {d.reason} · {fmtFechaHora(d.created_at)} · {d.status === 'pendiente' ? 'por revisar' : 'retenido'}</span>
            {canManage && d.status === 'pendiente' && <Button size="sm" variant="outline" onClick={() => { setRevisar(d); setNota(''); setResultado(''); }}>Marcar revisado</Button>}
            {canManage && d.status !== 'pendiente' && <Button size="sm" variant="outline" onClick={() => { setRevisar(d); setNota(''); setResultado('liberar'); }}>Liberar</Button>}
          </li>
        ))}
      </ul>
      <Dialog open={!!revisar} onOpenChange={(o) => !o && setRevisar(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{revisar?.status === 'pendiente' ? 'Revisar' : 'Liberar retenido'} {revisar?.package_code}</DialogTitle>
            <DialogDescription>{revisar?.status === 'pendiente' ? 'Elige si el paquete vuelve a salir o se retiene, y escribe la nota. Si lo retienes, la no conformidad se registra aparte.' : 'El paquete retenido vuelve a poder salir; deja una nota de por qué.'}</DialogDescription>
          </DialogHeader>
          {revisar?.status === 'pendiente' && <div className="flex gap-2" role="radiogroup" aria-label="Resultado">
            <Button type="button" size="sm" variant={resultado === 'liberar' ? 'default' : 'outline'} aria-pressed={resultado === 'liberar'} onClick={() => setResultado('liberar')}>Liberar</Button>
            <Button type="button" size="sm" variant={resultado === 'retener' ? 'default' : 'outline'} aria-pressed={resultado === 'retener'} onClick={() => setResultado('retener')}>Retener</Button>
          </div>}
          <Textarea value={nota} onChange={(e) => setNota(e.target.value)} className="min-h-[80px] text-xs" aria-label="Nota de la revisión" />
          <DialogFooter>
            <Button variant="outline" onClick={() => setRevisar(null)}>Cancelar</Button>
            <Button disabled={!resultado || !nota.trim() || ocupado} onClick={enviar}>{revisar?.status === 'pendiente' ? 'Marcar revisado' : 'Liberar'}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
};

export default DevolucionesPorRevisar;
