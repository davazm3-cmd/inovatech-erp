import { useEffect, useState } from 'react';
import { History, SearchX, Filter, GitCommit, Eye, Paperclip, Loader2 } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { cn } from '@/lib/utils';
import { api, describeError } from '@/lib/api';
import { eventoDeUnidad } from '@/lib/flow';
import { fmtFechaHora } from '@/lib/calidad';
import { EmptyState, LoadingState, ErrorState } from './StateViews';

const TYPE_META = {
  decisión: { label: 'Decisión', icon: GitCommit, dot: 'bg-primary', chip: 'border-blue-200 bg-blue-50 text-blue-700', tipo: 'calidad,entrega,excepcion' },
  revisión: { label: 'Movimiento', icon: Eye, dot: 'bg-slate-400', chip: 'border-slate-200 bg-slate-50 text-slate-600', tipo: 'asignacion,proceso' },
  evidencia: { label: 'Evidencia', icon: Paperclip, dot: 'bg-violet-500', chip: 'border-violet-200 bg-violet-50 text-violet-700', tipo: 'evidencia' },
};
const DECISIONES = new Set(['calidad_aprobada', 'calidad_rechazada', 'regreso', 'retrabajo_iniciado', 'retrabajo_completado', 'lista', 'entregada', 'excepcion', 'cancelada', 'espera_iniciada', 'espera_liberada']);

// Historial de las UP: decisiones de calidad y de flujo, movimientos y evidencias, leídos del registro de eventos.
const Historial = () => {
  const [type, setType] = useState('all');
  const [q, setQ] = useState('');
  const [busqueda, setBusqueda] = useState('');
  const [estado, setEstado] = useState({ items: [], next: null, loading: true, error: null });
  useEffect(() => { const t = setTimeout(() => setBusqueda(q.trim()), 350); return () => clearTimeout(t); }, [q]);
  const cargar = async (cursor = null) => {
    setEstado((s) => ({ ...s, loading: true, error: null }));
    try {
      const params = new URLSearchParams({ limit: '50', ...(type !== 'all' ? { tipo: TYPE_META[type].tipo } : {}), ...(busqueda ? { q: busqueda } : {}), ...(cursor ? { cursor } : {}) });
      const r = await api(`/produccion/eventos?${params}`);
      setEstado((s) => ({ items: cursor ? [...s.items, ...r.items] : r.items, next: r.next_cursor, loading: false, error: null }));
    } catch (error) {
      setEstado((s) => ({ ...s, loading: false, error }));
    }
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { cargar(); }, [type, busqueda]);

  if (estado.loading && !estado.items.length && !estado.error) return <LoadingState label="Cargando historial…" />;
  if (estado.error && !estado.items.length) return <ErrorState description={describeError(estado.error)} onRetry={() => cargar()} />;

  const filas = estado.items.map((e) => {
    const tipo = e.type === 'evidencia' ? 'evidencia' : DECISIONES.has(e.type) ? 'decisión' : 'revisión';
    const ev = e.type === 'evidencia' ? { label: 'Evidencia adjuntada', detail: e.note, user: e.actor, station: null } : eventoDeUnidad({ ...e, seq: e.id }, e.unit_code);
    return { id: e.id, tipo, unidad: e.unit_code, folio: e.folio, accion: ev.label, detalle: ev.causa ? `Causa: ${ev.causa}` : ev.detail || `${e.work_name} · ${e.patient_reference}`, actor: ev.user, station: ev.station, at: e.at };
  });

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b bg-card px-4 py-2.5 sm:px-5">
        <div className="flex items-center gap-2">
          <History className="h-4 w-4 text-primary" />
          <h2 className="text-sm font-semibold">Historial de las Unidades de Producción · decisiones, movimientos y evidencias</h2>
          <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">{filas.length}{estado.next ? '+' : ''}</span>
        </div>
      </div>

      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b bg-muted/20 px-4 py-2.5 sm:px-5">
        <Filter className="h-3.5 w-3.5 text-muted-foreground" />
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar por UP, orden, paciente, trabajo o usuario…" className="h-8 w-full max-w-xs text-xs" />
        <Select value={type} onValueChange={setType}>
          <SelectTrigger className="h-8 w-[150px] text-xs"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Todos los tipos</SelectItem>
            {Object.entries(TYPE_META).map(([k, v]) => <SelectItem key={k} value={k}>{v.label}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>

      {filas.length === 0 ? (
        <EmptyState icon={busqueda || type !== 'all' ? SearchX : History} title={busqueda || type !== 'all' ? 'Ningún evento coincide con los filtros' : 'Sin eventos en el historial'}
          description="Cada evento de las Unidades de Producción (asignaciones, decisiones de calidad, evidencias, retrabajos y entregas) aparece aquí en orden cronológico." />
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:px-5">
          <ol className="relative space-y-3 before:absolute before:left-[7px] before:top-1.5 before:h-[calc(100%-1rem)] before:w-px before:bg-border">
            {filas.map((h) => {
              const meta = TYPE_META[h.tipo];
              const Icon = meta.icon;
              return (
                <li key={h.id} className="relative pl-7">
                  <span className={cn('absolute left-0 top-1 flex h-3.5 w-3.5 items-center justify-center rounded-full ring-2 ring-card', meta.dot)} />
                  <div className="rounded-lg border bg-card px-3 py-2.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={cn('inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium', meta.chip)}><Icon className="h-3 w-3" /> {meta.label}</span>
                      <span className="font-mono text-[11px] font-semibold text-foreground">{h.unidad}</span>
                      <span className="font-mono text-[10px] text-muted-foreground">{h.folio}</span>
                      {h.station && <span className="text-[10px] text-muted-foreground">{h.station}</span>}
                      <span className="ml-auto text-[10px] text-muted-foreground">{fmtFechaHora(h.at)}</span>
                    </div>
                    <p className="mt-1.5 text-[13px] font-medium text-foreground">{h.accion}</p>
                    {h.detalle && <p className="mt-0.5 text-xs text-muted-foreground">{h.detalle}</p>}
                    <p className="mt-1 text-[10px] text-muted-foreground">{h.actor}</p>
                  </div>
                </li>
              );
            })}
          </ol>
          {estado.next && (
            <div className="mt-3 flex justify-center">
              <Button variant="ghost" size="sm" className="gap-1.5 text-xs" disabled={estado.loading} onClick={() => cargar(estado.next)}>
                {estado.loading && <Loader2 className="h-3.5 w-3.5 animate-spin" />} Mostrar más
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default Historial;
