import { useMemo, useState } from 'react';
import { Activity, CircleDot, Search } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { useApiQuery } from '@/lib/useApi';
import { describeError } from '@/lib/api';
import { fmtFechaHora } from '@/lib/calidad';
import { LoadingState, ErrorState, EmptyState } from '../StateViews';
import { conFechas } from '@/lib/fechas';

const TONO = (type) => {
  if (/rechaz|regres|correccion|nc_|ajustad/.test(type)) return 'border-amber-300 bg-amber-50 text-amber-700';
  if (/aprobad|liberad|entregad|incorporad/.test(type)) return 'border-emerald-300 bg-emerald-50 text-emerald-700';
  return 'border-slate-300 bg-card text-slate-600';
};

// Bitácora de la orden (append-only): captura, revisión, aprobación, incorporación, movimientos relevantes, calidad,
// notas, archivos y entrega. Solo lectura.
const Actividad = ({ ordenId }) => {
  const eventos = useApiQuery(`/tablero/ordenes/${ordenId}/actividad`);
  const [q, setQ] = useState('');
  const lista = useMemo(() => {
    const t = q.trim().toLowerCase();
    return (eventos.data?.items || []).filter((e) => !t || [e.title, e.detail, e.actor, e.station].some((v) => String(v || '').toLowerCase().includes(t)));
  }, [eventos.data, q]);
  if (eventos.loading && !eventos.data) return <LoadingState label="Cargando actividad…" />;
  if (eventos.error) return <ErrorState description={describeError(eventos.error)} onRetry={eventos.reload} />;
  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-5">
      <div className="flex items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground"><Activity className="h-3.5 w-3.5" /> {lista.length} evento(s) · registro de solo lectura</p>
        <div className="relative w-56">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar…" className="h-8 pl-8 text-xs" />
        </div>
      </div>
      {eventos.data?.truncated && <p role="status" className="mt-2 text-xs text-amber-900">Se muestran los 500 eventos más recientes.</p>}
      {lista.length === 0 ? (
        <EmptyState icon={Activity} title="Sin actividad" description="Los eventos de la orden aparecerán aquí." />
      ) : (
        <ol className="relative mt-4 space-y-3 border-l pl-5">
          {lista.map((e) => (
            <li key={e.id} className="relative">
              <span className={cn('absolute -left-[27px] top-0.5 flex h-4 w-4 items-center justify-center rounded-full border', TONO(e.type))}><CircleDot className="h-2.5 w-2.5" /></span>
              <p className="text-[13px] font-medium text-foreground">{conFechas(e.title)}</p>
              {e.detail && <p className="mt-0.5 text-xs text-muted-foreground">{conFechas(e.detail)}</p>}
              <p className="mt-0.5 text-xs text-muted-foreground">{e.actor || 'Sistema'} · {fmtFechaHora(e.at)}{e.station ? ` · ${e.station}` : ''}</p>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
};

export default Actividad;
