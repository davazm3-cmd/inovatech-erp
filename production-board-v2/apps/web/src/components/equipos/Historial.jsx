import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { History, RotateCcw, Search, Paperclip, AlertTriangle, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { api, describeError } from '@/lib/api';
import { cn } from '@/lib/utils';
import { HISTORIAL_TIPO, HISTORIAL_TIPO_ORDER, ORDEN_ESTADO, fechaCorta } from './meta';
import { useEquipos, useConsultaEquipos } from './datos';
import { FallaDialog } from './dialogos';
import {
  EmptyState,
  EquipoIcon,
  Field,
  toneBadge,
  toneDot,
  EstadoConsulta,
} from './shared';

const ESTADOS = [['abierta', 'Abierta'], ['en_proceso', 'En proceso'], ['resuelta', 'Resuelta'], ['cancelada', 'Cancelada']];

const Historial = () => {
  const { lista, puedeGestionar } = useEquipos();
  const [search, setSearch] = useState('');
  const [texto, setTexto] = useState('');
  const [tipo, setTipo] = useState('all');
  const [estado, setEstado] = useState('all');
  const [equipo, setEquipo] = useState('all');
  const [falla, setFalla] = useState(false);
  const [extra, setExtra] = useState({ path: null, items: [], cursor: null });
  const [cargando, setCargando] = useState(false);

  // Búsqueda en el servidor (título, descripción, quién reportó, código o nombre del equipo) con espera breve al teclear.
  useEffect(() => { const t = setTimeout(() => setTexto(search.trim()), 300); return () => clearTimeout(t); }, [search]);
  const path = useMemo(() => {
    const p = new URLSearchParams({ limit: '40' });
    if (texto) p.set('q', texto.slice(0, 120));
    if (tipo !== 'all') p.set('tipo', tipo);
    if (estado !== 'all') p.set('estado', estado);
    if (equipo !== 'all') p.set('equipo_id', equipo);
    return `/equipos/historial?${p}`;
  }, [texto, tipo, estado, equipo]);
  const first = useConsultaEquipos(path);
  useEffect(() => { setExtra({ path: null, items: [], cursor: null }); }, [first.data]);
  const items = [...(first.data?.items ?? []), ...(extra.path === path ? extra.items : [])];
  const nextCursor = extra.path === path ? extra.cursor : first.data?.next_cursor;

  const cargarMas = async () => {
    setCargando(true);
    try {
      const r = await api(`${path}&cursor=${encodeURIComponent(nextCursor)}`);
      setExtra((prev) => ({ path, items: [...(prev.path === path ? prev.items : []), ...r.items], cursor: r.next_cursor }));
    } catch (error) { toast.error(describeError(error)); } finally { setCargando(false); }
  };

  const hasFilters = search.trim() !== '' || tipo !== 'all' || estado !== 'all' || equipo !== 'all';
  const clear = () => { setSearch(''); setTipo('all'); setEstado('all'); setEquipo('all'); };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b bg-card px-4 py-2.5 sm:px-5">
        <div className="relative min-w-[180px] flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar por título, descripción o reportado por…" className="h-8 pl-8 text-xs" />
        </div>
        <Select value={equipo} onValueChange={setEquipo}>
          <SelectTrigger className="h-8 w-[170px] text-xs" aria-label="Filtrar por equipo"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Todos los equipos</SelectItem>
            {lista.map((e) => <SelectItem key={e.id} value={e.id}>{e.code}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={tipo} onValueChange={setTipo}>
          <SelectTrigger className="h-8 w-[150px] text-xs" aria-label="Filtrar por tipo"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Todos los tipos</SelectItem>
            {HISTORIAL_TIPO_ORDER.map((t) => <SelectItem key={t} value={t}>{HISTORIAL_TIPO[t].label}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={estado} onValueChange={setEstado}>
          <SelectTrigger className="h-8 w-[150px] text-xs" aria-label="Filtrar por estado"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Todos los estados</SelectItem>
            {ESTADOS.map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}
          </SelectContent>
        </Select>
        {hasFilters && (
          <Button variant="ghost" size="sm" className="h-8 gap-1.5 px-2 text-xs text-muted-foreground" onClick={clear}>
            <RotateCcw className="h-3 w-3" /> Limpiar
          </Button>
        )}
        {puedeGestionar && (
          <Button size="sm" className="h-8 gap-1.5" onClick={() => setFalla(true)}>
            <AlertTriangle className="h-3.5 w-3.5" /> Registrar falla
          </Button>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-2 border-b bg-muted/20 px-4 py-2 sm:px-5">
        <History className="h-3.5 w-3.5 text-muted-foreground" />
        <p className="text-[11px] text-muted-foreground">
          Historial inmutable de fallas, incidencias, reparaciones, mantenimientos, bloqueos y cambios de ficha, con refacciones y evidencias de cada orden.
        </p>
      </div>

      <EstadoConsulta query={first} loadingLabel="Cargando historial…">
        {items.length === 0 ? (
          <EmptyState icon={History} title={hasFilters ? 'Ningún registro coincide con los filtros' : 'Sin registros en el historial'}
            description="Ajusta la búsqueda para ver el historial de equipos."
            action={hasFilters && <Button variant="outline" size="sm" className="mt-4 gap-1.5 bg-card" onClick={clear}><RotateCcw className="h-3.5 w-3.5" /> Limpiar filtros</Button>} />
        ) : (
          <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-6">
            <ol className="relative space-y-3 border-l-2 border-border pl-5">
              {items.map((h) => {
                const tmeta = HISTORIAL_TIPO[h.type] ?? { label: h.type, tone: 'slate' };
                const emeta = h.work_order_status && ['falla', 'incidencia', 'orden_abierta', 'orden_iniciada'].includes(h.type) ? ORDEN_ESTADO[h.work_order_status] : null;
                return (
                  <li key={h.id} className="relative">
                    <span className={cn('absolute -left-[27px] top-1 h-3 w-3 rounded-full border-2 border-background', toneDot(tmeta.tone))} />
                    <div className="rounded-xl border bg-card p-4">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-[11px] text-muted-foreground" title={fechaCorta(h.at)}>{h.folio} · {h.fecha}</span>
                        <span className={cn('rounded-full border px-1.5 py-0.5 text-[10px] font-medium', toneBadge(tmeta.tone))}>{tmeta.label}</span>
                        {emeta && <span className={cn('rounded-full border px-1.5 py-0.5 text-[10px] font-medium', toneBadge(emeta.tone))}>{emeta.label}</span>}
                        {h.work_order_code && <span className="font-mono text-[10px] text-muted-foreground">{h.work_order_code}</span>}
                        {h.block_code && <span className="font-mono text-[10px] text-muted-foreground">{h.block_code}</span>}
                      </div>
                      <div className="mt-2 flex items-center gap-2.5">
                        <EquipoIcon tipo={h.type_code} size="sm" />
                        <div className="min-w-0">
                          <p className="text-[13px] font-semibold text-foreground">{h.title}</p>
                          <p className="text-[11px] text-muted-foreground">{h.equipment_code} · {h.equipment_name}</p>
                        </div>
                      </div>
                      {h.description && <p className="mt-2 text-[12px] leading-relaxed text-foreground/80">{h.description}</p>}
                      <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-4">
                        <Field label="Reportado por" value={h.reported_by ?? '—'} />
                        <Field label="Registró" value={h.actor} />
                        <Field label="Repuestos" value={h.repuestos?.length ? h.repuestos.join(', ') : '—'} />
                        <Field label="Evidencias" value={h.evidencias?.length ? `${h.evidencias.length} archivo(s)` : '—'} />
                      </dl>
                      {h.evidencias?.length > 0 && (
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {h.evidencias.map((ev) => (
                            <button key={ev.id} type="button" onClick={() => window.open(`/api/v1/archivos/${ev.id}/contenido?ver=1`, '_blank', 'noopener')}
                              className="inline-flex items-center gap-1 rounded-md border bg-muted/40 px-2 py-0.5 font-mono text-[10px] text-muted-foreground hover:text-foreground">
                              <Paperclip className="h-3 w-3" /> {ev.file_name}
                            </button>
                          ))}
                        </div>
                      )}
                      {h.resolution && ['falla', 'incidencia'].includes(h.type) && h.work_order_status === 'cerrada' && (
                        <div className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-[12px] text-emerald-800">
                          <span className="font-semibold">Resolución: </span>{h.resolution}
                        </div>
                      )}
                    </div>
                  </li>
                );
              })}
            </ol>
            {nextCursor && (
              <div className="mt-4 flex justify-center">
                <Button variant="outline" size="sm" className="gap-1.5" onClick={cargarMas} disabled={cargando}>
                  {cargando && <Loader2 className="h-3.5 w-3.5 animate-spin" />} Cargar más
                </Button>
              </div>
            )}
          </div>
        )}
      </EstadoConsulta>
      <FallaDialog open={falla} onOpenChange={setFalla} />
    </div>
  );
};

export default Historial;
