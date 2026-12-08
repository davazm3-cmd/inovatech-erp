import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { History, RotateCcw, Search, Paperclip, Loader2 } from 'lucide-react';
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
import { EmptyState, toneBadge, toneDot, EstadoConsulta } from './shared';

import { fecha as fechaLab, conFechas } from '@/lib/fechas';
const ESTADOS = [['abierta', 'Abierta'], ['en_proceso', 'En proceso'], ['resuelta', 'Resuelta'], ['cancelada', 'Cancelada']];

// Todo lo que ha pasado con los equipos. Con `equipoId` se limita a ese equipo (la ficha) y no muestra el filtro «Equipo».
const Historial = ({ equipoId, onOpenFicha }) => {
  const { lista } = useEquipos();
  const [search, setSearch] = useState('');
  const [texto, setTexto] = useState('');
  const [tipo, setTipo] = useState('all');
  const [equipo, setEquipo] = useState('all');
  const [estado, setEstado] = useState('all');
  const [extra, setExtra] = useState({ path: null, items: [], cursor: null });
  const [cargando, setCargando] = useState(false);

  // Búsqueda en el servidor (título, descripción, quién reportó, código o nombre del equipo) con espera breve al teclear.
  useEffect(() => { const t = setTimeout(() => setTexto(search.trim()), 300); return () => clearTimeout(t); }, [search]);
  const equipoActivo = equipoId ?? (equipo !== 'all' ? equipo : null);
  const path = useMemo(() => {
    const p = new URLSearchParams({ limit: '40' });
    if (texto) p.set('q', texto.slice(0, 120));
    if (tipo !== 'all') p.set('tipo', tipo);
    if (estado !== 'all') p.set('estado', estado);
    if (equipoActivo) p.set('equipo_id', equipoActivo);
    return `/equipos/historial?${p}`;
  }, [texto, tipo, estado, equipoActivo]);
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

  const hasFilters = search.trim() !== '' || tipo !== 'all' || estado !== 'all' || (!equipoId && equipo !== 'all');
  const clear = () => { setSearch(''); setTipo('all'); setEstado('all'); setEquipo('all'); };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b bg-card px-4 py-2.5 sm:px-5">
        <div className="relative min-w-[200px] flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Buscar en el historial"
            placeholder="Buscar por equipo, folio o persona…" className="h-9 pl-8 text-xs" />
        </div>
        {!equipoId && (
          <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
            Equipo
            <Select value={equipo} onValueChange={setEquipo}>
              <SelectTrigger className="h-9 w-[150px] text-xs" aria-label="Filtrar por equipo"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todos</SelectItem>
                {lista.map((e) => <SelectItem key={e.id} value={e.id}>{e.code}</SelectItem>)}
              </SelectContent>
            </Select>
          </label>
        )}
        <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
          Evento
          <Select value={tipo} onValueChange={setTipo}>
            <SelectTrigger className="h-9 w-[170px] text-xs" aria-label="Filtrar por evento"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todos</SelectItem>
              {HISTORIAL_TIPO_ORDER.map((t) => <SelectItem key={t} value={t}>{HISTORIAL_TIPO[t].label}</SelectItem>)}
            </SelectContent>
          </Select>
        </label>
        <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
          Estado
          <Select value={estado} onValueChange={setEstado}>
            <SelectTrigger className="h-9 w-[150px] text-xs" aria-label="Filtrar por estado"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todos</SelectItem>
              {ESTADOS.map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}
            </SelectContent>
          </Select>
        </label>
        {hasFilters && (
          <Button variant="ghost" size="sm" className="h-9 gap-1.5 px-2 text-xs text-muted-foreground" onClick={clear}>
            <RotateCcw className="h-3.5 w-3.5" /> Quitar filtros
          </Button>
        )}
        {first.data && <span className="ml-auto text-xs text-muted-foreground">Mostrando {items.length}{nextCursor ? '+' : ''}</span>}
      </div>

      <EstadoConsulta query={first} loadingLabel="Cargando historial…">
        {items.length === 0 ? (
          <EmptyState icon={History} title={hasFilters ? 'Ningún registro coincide con los filtros' : 'Todavía no hay movimientos'}
            description={hasFilters ? 'Cambia la búsqueda o quita los filtros.' : 'Aquí aparecerá lo que pase con los equipos.'}
            action={hasFilters && <Button variant="outline" size="sm" className="mt-4 h-9 gap-1.5 bg-card" onClick={clear}><RotateCcw className="h-3.5 w-3.5" /> Quitar filtros</Button>} />
        ) : (
          <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-6">
            <ol className="relative space-y-3 border-l-2 border-border pl-5">
              {items.map((h) => {
                const tmeta = HISTORIAL_TIPO[h.type] ?? { label: h.type, tone: 'slate' };
                const emeta = h.work_order_status && ['falla', 'incidencia', 'orden_abierta', 'orden_iniciada'].includes(h.type) ? ORDEN_ESTADO[h.work_order_status] : null;
                const quien = [h.reported_by && `Reportó ${h.reported_by}`, h.actor && `Registró ${h.actor}`].filter(Boolean).join(' · ');
                return (
                  <li key={h.id} className="relative">
                    <span className={cn('absolute -left-[27px] top-3 h-3 w-3 rounded-full border-2 border-background', toneDot(tmeta.tone))} />
                    <div className="rounded-xl border bg-card p-4">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className={cn('whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-medium', toneBadge(tmeta.tone))}>{tmeta.label}</span>
                        {emeta && <span className={cn('whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-medium', toneBadge(emeta.tone))}>{emeta.label}</span>}
                        {!equipoId && h.equipment_id && onOpenFicha ? (
                          <button type="button" onClick={() => onOpenFicha(h.equipment_id, 'historial')}
                            className="font-mono text-xs font-medium text-primary hover:underline" title={h.equipment_name}>{h.equipment_code}</button>
                        ) : !equipoId && <span className="font-mono text-xs text-muted-foreground">{h.equipment_code}</span>}
                        {h.work_order_code && <span className="font-mono text-xs text-muted-foreground">· {h.work_order_code}</span>}
                        {h.block_code && <span className="font-mono text-xs text-muted-foreground">· {h.block_code}</span>}
                        <span className="ml-auto text-xs text-muted-foreground" title={fechaCorta(h.at)}>{fechaLab(h.fecha)}</span>
                      </div>
                      <p className="mt-2 text-[13px] font-semibold text-foreground">{conFechas(h.title)}</p>
                      {h.description && <p className="mt-1 text-xs leading-relaxed text-foreground/80">{conFechas(h.description)}</p>}
                      {(quien || h.repuestos?.length > 0) && (
                        <p className="mt-1 text-xs text-muted-foreground">
                          {quien}{quien && h.repuestos?.length > 0 && ' · '}{h.repuestos?.length > 0 && `Repuestos: ${h.repuestos.join(', ')}`}
                        </p>
                      )}
                      {h.evidencias?.length > 0 && (
                        <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1">
                          {h.evidencias.map((ev) => (
                            <button key={ev.id} type="button" onClick={() => window.open(`/api/v1/archivos/${ev.id}/contenido?ver=1`, '_blank', 'noopener')}
                              className="inline-flex items-center gap-1 text-xs text-primary hover:underline">
                              <Paperclip className="h-3 w-3" /> {ev.file_name}
                            </button>
                          ))}
                        </div>
                      )}
                      {h.resolution && ['falla', 'incidencia'].includes(h.type) && h.work_order_status === 'cerrada' && (
                        <div className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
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
                <Button variant="outline" size="sm" className="h-9 gap-1.5" onClick={cargarMas} disabled={cargando}>
                  {cargando && <Loader2 className="h-3.5 w-3.5 animate-spin" />} Mostrar más
                </Button>
              </div>
            )}
          </div>
        )}
      </EstadoConsulta>
    </div>
  );
};

export default Historial;
