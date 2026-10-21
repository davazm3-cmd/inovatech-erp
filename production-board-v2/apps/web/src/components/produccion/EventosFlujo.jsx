import {toast} from 'sonner';
import { useEffect, useMemo, useState } from 'react';
import { Search, History, ListChecks, Users, Flag, Loader2 } from 'lucide-react';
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
import { FlowKpi, SectionHeader, FlowNote } from '@/components/flow/shared';
import { api, describeError } from '@/lib/api';
import { eventoDeUnidad } from '@/lib/flow';

const fmtFecha = (ts) => new Date(ts).toLocaleDateString('es-MX', { day: '2-digit', month: 'short', year: 'numeric' });
const fmtHora = (ts) => new Date(ts).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' });

const EVENT_TONE = (type) => {
  if (type === 'Delivered' || type === 'QualityReleased') return 'border-emerald-200 bg-emerald-50 text-emerald-700';
  if (type === 'ReworkRequested' || type === 'ReturnedToStation' || type === 'NonConformityRegistered' || type === 'QualityRejected' || type === 'OnHold') return 'border-amber-200 bg-amber-50 text-amber-800';
  if (type.startsWith('Assigned')) return 'border-sky-200 bg-sky-50 text-sky-700';
  if (type.endsWith('Completed')) return 'border-violet-200 bg-violet-50 text-violet-700';
  return 'border-slate-200 bg-slate-50 text-slate-700';
};

const FILTROS = [
  { id: 'all', label: 'Todos los eventos' },
  { id: 'asignacion', label: 'Asignaciones' },
  { id: 'proceso', label: 'Inicios y procesadas' },
  { id: 'calidad', label: 'Inspección, regresos y retrabajo' },
  { id: 'entrega', label: 'Listas y entregas' },
  { id: 'evidencia', label: 'Evidencias' },
  { id: 'excepcion', label: 'Movimientos excepcionales' },
  { id: 'espera', label: 'Esperas' },
];

// Línea de tiempo de eventos de todas las Unidades de Producción: histórico y
// auditoría del flujo (fecha, hora, usuario, estación, evento). Es la misma
// fuente que la línea de tiempo de cada unidad.
const EventosFlujo = ({ model, onOpenTimeline }) => {
  const [q, setQ] = useState('');
  const [busqueda, setBusqueda] = useState('');
  const [filtro, setFiltro] = useState('all');
  const [estado, setEstado] = useState({ items: [], next: null, resumen: null, loading: true, error: null });
  // Búsqueda en el servidor (con pausa al teclear) y paginación por cursor.
  useEffect(() => { const t = setTimeout(() => setBusqueda(q.trim()), 350); return () => clearTimeout(t); }, [q]);
  const cargar = async (cursor = null) => {
    setEstado((s) => ({ ...s, loading: true, error: null }));
    try {
      const params = new URLSearchParams({ limit: '50', ...(filtro !== 'all' ? { tipo: filtro } : {}), ...(busqueda ? { q: busqueda } : {}), ...(cursor ? { cursor } : {}) });
      const r = await api(`/produccion/eventos?${params}`);
      setEstado((s) => ({ items: cursor ? [...s.items, ...r.items] : r.items, next: r.next_cursor, resumen: r.resumen, loading: false, error: null }));
    } catch (error) {
      setEstado((s) => ({ ...s, loading: false, error }));
    }
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { cargar(); }, [filtro, busqueda, model]);

  const porUuid = useMemo(() => Object.fromEntries((model?.units || []).filter((u) => u.uuid).map((u) => [u.uuid, u])), [model]);
  const filtrados = useMemo(() => estado.items.map((e) => {
    const ev = e.type === 'evidencia'
      ? { id: e.id, type: 'EvidenceAttached', label: 'Evidencia adjuntada', ts: new Date(e.at).getTime(), user: e.actor, station: '—', detail: e.note }
      : eventoDeUnidad({ ...e, seq: e.id }, e.unit_code);
    return { ...ev, unit: porUuid[e.unit_id] || { uuid: e.unit_id, id: e.unit_code, orderCode: e.folio, tipo: e.work_name, paciente: e.patient_reference } };
  }), [estado.items, porUuid]);
  const resumen = estado.resumen || { total: 0, unidades: 0, usuarios: 0, ultimas_24h: 0 };

  return (
    <section className="shrink-0 border-b bg-background px-4 py-4 sm:px-6">
      <SectionHeader
        title="Línea de tiempo de eventos"
        description="Histórico y auditoría del flujo · cada movimiento de una Unidad de Producción con fecha, hora, usuario y estación"
      />
      <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        <FlowKpi label="Eventos registrados" value={resumen.total} sub="todas las unidades" icon={History} />
        <FlowKpi label="Unidades con eventos" value={resumen.unidades} sub="UP con línea de tiempo" icon={ListChecks} />
        <FlowKpi label="Usuarios que registran" value={resumen.usuarios} sub="auditoría por persona" icon={Users} />
        <FlowKpi label="Eventos últimas 24 h" value={resumen.ultimas_24h} sub="movimientos recientes" icon={Flag} />
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <div className="relative w-full sm:w-72">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar UP, orden, paciente, usuario…" className="h-9 bg-card pl-9" />
        </div>
        <Select value={filtro} onValueChange={setFiltro}>
          <SelectTrigger className="h-9 w-full bg-card sm:w-52"><SelectValue /></SelectTrigger>
          <SelectContent>
            {FILTROS.map((f) => <SelectItem key={f.id} value={f.id}>{f.label}</SelectItem>)}
          </SelectContent>
        </Select>
        <span className="ml-auto text-[11px] text-muted-foreground">{estado.loading ? 'Cargando…' : `${filtrados.length}${estado.next ? '+' : ''} eventos`}</span>
      </div>

      <div className="mt-3 overflow-x-auto rounded-xl border bg-card">
        <table className="w-full text-xs">
          <thead>
            <tr className="border-b bg-muted/40 text-[10px] uppercase tracking-[0.06em] text-muted-foreground">
              <th className="px-3 py-2 text-left font-medium">Fecha</th>
              <th className="px-3 py-2 text-left font-medium">Hora</th>
              <th className="px-3 py-2 text-left font-medium">Unidad</th>
              <th className="px-3 py-2 text-left font-medium">Evento</th>
              <th className="px-3 py-2 text-left font-medium">Estación</th>
              <th className="px-3 py-2 text-left font-medium">Usuario</th>
              <th className="px-3 py-2 text-left font-medium">Detalle</th>
            </tr>
          </thead>
          <tbody>
            {filtrados.map((ev) => (
              <tr key={ev.id} className="border-b last:border-b-0 hover:bg-muted/30">
                <td className="whitespace-nowrap px-3 py-2 font-mono tabular-nums text-muted-foreground">{fmtFecha(ev.ts)}</td>
                <td className="whitespace-nowrap px-3 py-2 font-mono tabular-nums">{fmtHora(ev.ts)}</td>
                <td className="whitespace-nowrap px-3 py-2">
                  <button type="button" onClick={async () => {try {if (ev.unit.uuid) onOpenTimeline?.((await api(`/produccion/tablero/unidades/${ev.unit.uuid}`)).unit);} catch(error) {toast.error(describeError(error));}}} className="font-mono font-semibold hover:text-primary hover:underline">{ev.unit.id}</button>
                  <span className="ml-1.5 text-muted-foreground">{ev.unit.orderCode}</span>
                </td>
                <td className="px-3 py-2">
                  <span className={cn('inline-flex rounded-full border px-2 py-0.5 text-[10px] font-medium', EVENT_TONE(ev.type))}>{ev.label}</span>
                </td>
                <td className="whitespace-nowrap px-3 py-2">{ev.station}</td>
                <td className="whitespace-nowrap px-3 py-2 text-muted-foreground">{ev.user}</td>
                <td className="px-3 py-2 text-muted-foreground">
                  {ev.causa ? `Causa: ${ev.causa}` : ev.detail || `${ev.unit.tipo} · ${ev.unit.paciente}`}
                </td>
              </tr>
            ))}
            {!estado.loading && !estado.error && filtrados.length === 0 && (
              <tr><td colSpan={7} className="px-3 py-8 text-center text-muted-foreground">Sin eventos para el filtro seleccionado.</td></tr>
            )}
            {estado.error && (
              <tr><td colSpan={7} className="px-3 py-8 text-center text-destructive">{describeError(estado.error)}</td></tr>
            )}
          </tbody>
        </table>
        {estado.next && (
          <div className="flex justify-center border-t p-2">
            <Button variant="ghost" size="sm" className="gap-1.5 text-xs" disabled={estado.loading} onClick={() => cargar(estado.next)}>
              {estado.loading && <Loader2 className="h-3.5 w-3.5 animate-spin" />} Mostrar más
            </Button>
          </div>
        )}
      </div>
      <div className="mt-2">
        <FlowNote>Cada renglón es un evento registrado (asignación, inicio, salida, inspección, regreso, retrabajo, entrega) o una evidencia adjunta. Abajo continúa la trazabilidad de materiales por unidad.</FlowNote>
      </div>
    </section>
  );
};

export default EventosFlujo;
