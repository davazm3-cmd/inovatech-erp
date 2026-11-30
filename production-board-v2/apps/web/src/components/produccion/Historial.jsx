import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { History, Search, SearchX, Loader2 } from 'lucide-react';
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
import { SectionHeader } from '@/components/flow/shared';
import { EmptyState, LoadingState, ErrorState } from './StateViews';

// Historial de las unidades de producción (SPEC-PRODUCCION RP-36, absorbe Eventos de flujo, D-P3): cada movimiento con quién,
// cuándo y en qué estación, con buscador y el filtro «Eventos». Lee GET /produccion/eventos con cursor; sin tarjetas de conteo.
const FILTROS = [
  { id: 'all', label: 'Todos los eventos' },
  { id: 'asignacion', label: 'Asignaciones' },
  { id: 'proceso', label: 'Inicios y procesadas' },
  { id: 'inspeccion', label: 'Inspección' },
  { id: 'regreso', label: 'Regresos y retrabajo' },
  { id: 'entrega', label: 'Listas y entregas' },
  { id: 'evidencia', label: 'Evidencias' },
  { id: 'excepcion', label: 'Movimientos excepcionales' },
  { id: 'espera', label: 'Esperas' },
];

const CLASE = {
  decision: { label: 'Decisión', dot: 'bg-amber-500', chip: 'border-amber-200 bg-amber-50 text-amber-800' },
  movimiento: { label: 'Movimiento', dot: 'bg-slate-400', chip: 'border-slate-200 bg-slate-50 text-slate-600' },
  evidencia: { label: 'Evidencia', dot: 'bg-sky-500', chip: 'border-sky-200 bg-sky-50 text-sky-700' },
};
const DECISIONES = new Set(['calidad_aprobada', 'calidad_rechazada', 'regreso', 'retrabajo_iniciado', 'retrabajo_completado', 'lista', 'entregada', 'excepcion', 'cancelada', 'espera_iniciada', 'espera_liberada']);

const Historial = ({ onOpenTimeline }) => {
  const [filtro, setFiltro] = useState('all');
  const [q, setQ] = useState('');
  const [busqueda, setBusqueda] = useState('');
  const [estado, setEstado] = useState({ items: [], next: null, loading: true, error: null });
  useEffect(() => { const t = setTimeout(() => setBusqueda(q.trim()), 350); return () => clearTimeout(t); }, [q]);
  const cargar = async (cursor = null) => {
    setEstado((s) => ({ ...s, loading: true, error: null }));
    try {
      const params = new URLSearchParams({ limit: '50', ...(filtro !== 'all' ? { tipo: filtro } : {}), ...(busqueda ? { q: busqueda } : {}), ...(cursor ? { cursor } : {}) });
      const r = await api(`/produccion/eventos?${params}`);
      setEstado((s) => ({ items: cursor ? [...s.items, ...r.items] : r.items, next: r.next_cursor, loading: false, error: null }));
    } catch (error) {
      setEstado((s) => ({ ...s, loading: false, error }));
    }
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { cargar(); }, [filtro, busqueda]);

  const abrirUnidad = async (uuid) => {
    if (!uuid || !onOpenTimeline) return;
    try { onOpenTimeline((await api(`/produccion/tablero/unidades/${uuid}`)).unit); } catch (error) { toast.error(describeError(error)); }
  };

  if (estado.loading && !estado.items.length && !estado.error) return <LoadingState label="Cargando historial…" />;
  if (estado.error && !estado.items.length) return <ErrorState description={describeError(estado.error)} onRetry={() => cargar()} />;

  const filas = estado.items.map((e) => {
    const clase = e.type === 'evidencia' ? 'evidencia' : DECISIONES.has(e.type) ? 'decision' : 'movimiento';
    const ev = e.type === 'evidencia' ? { label: 'Evidencia adjuntada', detail: e.note, user: e.actor, station: null } : eventoDeUnidad({ ...e, seq: e.id }, e.unit_code);
    const detalle = ev.causa ? `Causa: ${ev.causa}` : ev.detail || [e.work_name, e.patient_reference].filter(Boolean).join(' · ');
    return { id: e.id, clase, unitId: e.unit_id, unidad: e.unit_code, folio: e.folio, accion: ev.label, detalle, actor: ev.user, station: ev.station && ev.station !== '—' ? ev.station : null, at: e.at };
  });
  const filtrado = busqueda || filtro !== 'all';

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 flex-wrap items-end justify-between gap-3 px-4 pt-4 sm:px-6">
        <SectionHeader title="Historial de las unidades de producción" description="Cada movimiento de cada unidad: quién, cuándo y en qué estación" />
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-2 px-4 py-3 sm:px-6">
        <div className="relative w-full sm:w-[420px]">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar por UP, orden, paciente, trabajo o usuario…" className="h-9 bg-card pl-9" />
        </div>
        <span className="text-[12.5px] text-muted-foreground">Eventos:</span>
        <Select value={filtro} onValueChange={setFiltro}>
          <SelectTrigger className="h-9 w-56 bg-card text-[13px]" aria-label="Eventos"><SelectValue /></SelectTrigger>
          <SelectContent>
            {FILTROS.map((f) => <SelectItem key={f.id} value={f.id}>{f.label}</SelectItem>)}
          </SelectContent>
        </Select>
        <span className="ml-auto text-[12px] text-muted-foreground" data-testid="historial-conteo">
          {estado.loading ? 'Cargando…' : `${filas.length}${estado.next ? '+' : ''} eventos`}
        </span>
      </div>

      {filas.length === 0 ? (
        <EmptyState icon={filtrado ? SearchX : History} title={filtrado ? 'Ningún evento coincide con los filtros' : 'Sin eventos en el historial'}
          description="Cada movimiento de las unidades (asignaciones, inicios, inspecciones, regresos, retrabajos, evidencias y entregas) aparece aquí." />
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-4 sm:px-6">
          <ol className="relative max-w-[980px] space-y-2 before:absolute before:left-[6px] before:top-2 before:h-[calc(100%-1rem)] before:w-0.5 before:bg-border">
            {filas.map((h) => {
              const meta = CLASE[h.clase];
              return (
                <li key={h.id} className="relative pl-7" data-evento={h.clase}>
                  <span className={cn('absolute left-0 top-4 h-3.5 w-3.5 rounded-full ring-2 ring-background', meta.dot)} aria-hidden="true" />
                  <div className="rounded-lg border bg-card px-3.5 py-2.5">
                    <div className="flex flex-wrap items-center gap-2 text-[12px]">
                      <span className={cn('inline-flex rounded-full border px-2 py-0.5 text-[10.5px] font-medium', meta.chip)}>{meta.label}</span>
                      <button type="button" onClick={() => abrirUnidad(h.unitId)} className="font-mono font-semibold text-foreground hover:text-primary hover:underline">{h.unidad}</button>
                      <span className="text-muted-foreground">· {h.folio}{h.station ? ` · ${h.station}` : ''}</span>
                      <span className="ml-auto text-muted-foreground">{fmtFechaHora(h.at)}</span>
                    </div>
                    <p className="mt-1.5 text-[13.5px] font-semibold text-foreground">{h.accion}</p>
                    <p className="text-[12.5px] text-muted-foreground">{[h.detalle, h.actor].filter(Boolean).join(' · ')}</p>
                  </div>
                </li>
              );
            })}
          </ol>
          {estado.next && (
            <div className="mt-3">
              <Button variant="outline" size="sm" className="gap-1.5 text-xs" disabled={estado.loading} onClick={() => cargar(estado.next)}>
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
