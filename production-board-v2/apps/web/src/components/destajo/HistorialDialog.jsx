import { History, Loader2, AlertCircle } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useApiQuery } from '@/lib/useApi';
import { describeError } from '@/lib/api';
import { COMPLETITUD_LABEL } from '@/data/nomina';
import { COMPLEJIDAD_LABEL, MARCA_LABEL, ORIGEN_VERSION, ESTADO_PERIODO, cantidad, porcentaje, fechaHora } from './formato';

// Historial append-only de una participación: cada versión con su origen, motivo, autor y contenido, y los periodos
// de nómina en cuyo cálculo se consideró.
export default function HistorialDialog({ open, onOpenChange, participacionId }) {
  const { data, loading, error } = useApiQuery(open && participacionId ? `/destajo/participaciones/${participacionId}` : null, { keepPrevious: false });
  const p = data?.participacion;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base"><History className="h-4 w-4 text-primary" /> Historial de la participación</DialogTitle>
          <DialogDescription className="text-xs">
            {p ? `${p.participation_code} · ${p.unit_code} · ${p.estacion.label} · ${p.nodo.label}` : 'Versiones inmutables con motivo'}
          </DialogDescription>
        </DialogHeader>
        {loading && <p className="flex items-center gap-2 text-xs text-muted-foreground"><Loader2 className="h-3.5 w-3.5 animate-spin" /> Cargando…</p>}
        {error && <p className="flex items-center gap-1.5 text-xs text-red-600"><AlertCircle className="h-3.5 w-3.5" /> {describeError(error)}</p>}
        {data && (
          <>
            <ol className="space-y-2">
              {data.versiones.map((v) => (
                <li key={v.revision} className="rounded-lg border bg-card p-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold">Versión {v.revision} · {ORIGEN_VERSION[v.origen] ?? v.origen}</span>
                    <span className="text-[10px] text-muted-foreground">{fechaHora(v.en)} · {v.actor}</span>
                  </div>
                  {v.motivo && <p className="mt-1 text-[11px] text-foreground/80">Motivo: {v.motivo}</p>}
                  <p className="mt-1 text-[11px] text-muted-foreground">
                    Responsable {v.responsable.nombre}
                    {v.colaboradores.length > 0 && ` · colaboradores ${v.colaboradores.map((c) => `${c.nombre} ${porcentaje(c.porcentaje)}`).join(', ')}`}
                    {` · ${cantidad(v.unidades)} ud(s) · ${v.tiempo_min ?? '—'} min · ${COMPLETITUD_LABEL[v.completitud]?.label ?? v.completitud}`}
                    {` · evidencia ${v.evidencia ? 'sí' : 'no'}`}
                    {v.complejidad ? ` · complejidad ${COMPLEJIDAD_LABEL[v.complejidad].toLowerCase()}` : ''}
                    {v.marcas.length > 0 && ` · ${v.marcas.map((m) => MARCA_LABEL[m]).join(', ')}`}
                    {v.anulada && ' · ANULADA'}
                  </p>
                </li>
              ))}
            </ol>
            <div>
              <p className="mb-1 text-xs font-semibold">Cálculos de nómina que la consideraron</p>
              {data.calculos.length === 0 ? (
                <p className="text-[11px] text-muted-foreground">Aún no entra en ningún cálculo de nómina.</p>
              ) : (
                <ul className="space-y-1 text-[11px] text-muted-foreground">
                  {data.calculos.map((c, i) => (
                    <li key={i}>
                      {c.periodo} ({c.etiqueta}) · {ESTADO_PERIODO[c.estado]?.label ?? c.estado} · cálculo {c.corrida}{c.vigente ? ' (vigente)' : ''} · versión {c.version} · {c.resultado}{c.motivo ? ` (${c.motivo})` : ''}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
