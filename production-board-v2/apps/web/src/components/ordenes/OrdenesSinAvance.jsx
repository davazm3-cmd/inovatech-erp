import { useState } from 'react';
import { toast } from 'sonner';
import { BellRing, Hourglass, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { describeError } from '@/lib/api';
import { useApiQuery, useCommand } from '@/lib/useApi';
import { AvisoDatosLaboratorio } from '@/components/shared/AvisoDatosLaboratorio';

const fecha = (iso) => new Date(iso).toLocaleDateString('es-MX', { day: '2-digit', month: 'short', year: 'numeric' });

// D2 (b) (David, 2026-10-04): órdenes aprobadas con material reservado que llevan los días configurados sin avance
// (Configuración → Inventarios). Nada se libera solo: la lista y el aviso son para que Coordinación decida si cancela.
// No hay planificador: «Evaluar y avisar» envía un aviso por orden y día a quien puede cancelar.
// INV-12 (d) (laboratorio, 2026-11-19; D-1, David, 2026-11-26): con el calendario del laboratorio los días son hábiles.
export function OrdenesSinAvance({ open, onOpenChange, onAbrir }) {
  const { enviarComando } = useCommand();
  const q = useApiQuery(open ? '/tablero/ordenes/sin-avance' : null);
  const [busy, setBusy] = useState(false);
  const d = q.data;
  const evaluar = async () => {
    setBusy(true);
    try {
      const r = await enviarComando('/tablero/ordenes/sin-avance/evaluacion', {});
      toast.success(`${r.evaluadas} orden(es) sin avance`, { description: `${r.notificadas} aviso(s) enviados hoy a quien puede cancelar.` });
      q.reload();
    } catch (e) {
      toast.error(describeError(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-xl" data-testid="ordenes-sin-avance">
        <SheetHeader>
          <SheetTitle className="flex items-center gap-2 text-base"><Hourglass className="h-4 w-4" /> Órdenes sin avance</SheetTitle>
          <SheetDescription className="text-xs">
            Aprobadas, con material reservado y sin avance en el plazo configurado. Nada se libera solo: Coordinación decide si cancela.
          </SheetDescription>
        </SheetHeader>
        <div className="grid gap-3 px-4 pb-4">
          <AvisoDatosLaboratorio testId="aviso-datos-sin-avance"
            mientras="no se detectan órdenes sin avance: la lista queda vacía y no hay avisos.">
            Cuántos días sin avance hacen sospechar que una orden se abandonó lo decide el laboratorio (Configuración → Inventarios → Órdenes sin avance).
          </AvisoDatosLaboratorio>
          {q.loading && !d && <p className="text-xs text-muted-foreground">Cargando…</p>}
          {q.error && !d && <p className="text-xs text-red-700">{describeError(q.error)}</p>}
          {d && !d.configured && <p className="text-xs text-muted-foreground" data-testid="sin-avance-sin-plazo">Sin plazo configurado.</p>}
          {d?.configured && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="text-muted-foreground">Plazo: <b className="text-foreground">{d.dias_sin_avance} {d.dias_habiles ? 'día(s) hábil(es)' : 'día(s)'}</b> sin avance · {d.items.length} orden(es)</span>
                <Button size="sm" variant="outline" className="h-7 gap-1.5 text-xs" disabled={busy} onClick={evaluar} data-testid="sin-avance-evaluar">
                  {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <BellRing className="h-3.5 w-3.5" />} Evaluar y avisar
                </Button>
              </div>
              {!d.items.length && <p className="text-xs text-muted-foreground">Ninguna orden aprobada con reservas lleva ese plazo sin avance.</p>}
              <ul className="grid gap-2">
                {d.items.map((o) => (
                  <li key={o.order_id} className="rounded-lg border p-2.5 text-xs" data-testid="sin-avance-fila">
                    <div className="flex flex-wrap items-center gap-2">
                      <button type="button" className="font-mono font-semibold text-primary hover:underline" onClick={() => onAbrir?.(o.order_id)}>{o.folio}</button>
                      <span className="truncate text-muted-foreground">{o.customer ?? o.dentist}</span>
                      <span className="ml-auto rounded-full border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-800">{o.dias} {o.dias === 1 ? 'día' : 'días'}{o.dias_habiles ? (o.dias === 1 ? ' hábil' : ' hábiles') : ''} sin avance</span>
                    </div>
                    <p className="mt-1 text-[11px] text-muted-foreground">
                      Último avance: {fecha(o.ultimo_avance)}{o.ultimo_evento ? ` · ${o.ultimo_evento}` : ' · movimiento de material'}
                      {o.committed_due_date ? ` · fecha compromiso ${o.committed_due_date}` : ''}
                    </p>
                    <p className="mt-0.5 text-[11px]">
                      {o.abiertas} reserva(s) abierta(s){o.faltantes ? `, ${o.faltantes} faltante(s)` : ''}: <span className="font-mono">{o.articulos}</span>
                    </p>
                    {o.en_produccion && <p className="mt-0.5 text-[11px] text-amber-800">En producción: no se cancela desde aquí (cerrar unidades aún no existe).</p>}
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
