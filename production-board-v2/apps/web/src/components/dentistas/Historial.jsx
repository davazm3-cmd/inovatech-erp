import { useEffect, useMemo, useState } from 'react';
import { Search, RotateCcw, History, ExternalLink, ArrowRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { describeError } from '@/lib/api';
import { ESTADO_GENERAL, ESTADO_GENERAL_ORDER } from './catalogos';
import { EmptyState, ErrorState, LoadingState, RestrictedState, Avatar, EstadoGeneralBadge, useDebounced, useListaPaginada, CargarMas } from './shared';
import SelectorDentista from './SelectorDentista';

import { fecha as fechaLab } from '@/lib/fechas';
const ESTADO_FILTERS = [{ id: 'all', label: 'Todos' }, ...ESTADO_GENERAL_ORDER.map((id) => ({ id, label: ESTADO_GENERAL[id].label }))];

// Historial de órdenes por cliente y doctor (proyección operativa, sin importes ni paciente). El detalle operativo vive
// en Órdenes de trabajo y Producción; «Ver en Órdenes» abre Órdenes filtrado por el doctor (y la clínica) de la fila.
const Historial = ({ perms, opciones, version, filtroInicial, onOpenOrdenes }) => {
  const [search, setSearch] = useState('');
  const [estado, setEstado] = useState('all');
  const [dentista, setDentista] = useState(filtroInicial?.dentista ?? 'all');
  const [cliente, setCliente] = useState(filtroInicial?.cliente ?? 'all');
  useEffect(() => {
    if (filtroInicial) { setDentista(filtroInicial.dentista ?? 'all'); setCliente(filtroInicial.cliente ?? 'all'); }
  }, [filtroInicial]);
  const q = useDebounced(search.trim());
  const path = useMemo(() => {
    const p = new URLSearchParams({ limit: '50' });
    if (q) p.set('q', q);
    if (estado !== 'all') p.set('estado', estado);
    if (dentista !== 'all') p.set('dentista', dentista);
    if (cliente !== 'all') p.set('cliente', cliente);
    return `/dentistas/historial?${p}`;
  }, [q, estado, dentista, cliente]);
  const lista = useListaPaginada(path, version);
  const hasFilters = search.trim() !== '' || estado !== 'all' || dentista !== 'all' || cliente !== 'all';
  const clear = () => { setSearch(''); setEstado('all'); setDentista('all'); setCliente('all'); };
  const verEnOrdenes = (h) => onOpenOrdenes?.({ doctorId: h.dentista_id, ...(h.cliente_tipo === 'clinic' ? { clinicaId: h.cliente_id } : {}) });
  const meta = lista.meta;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b bg-card px-4 py-2.5 sm:px-5">
        <div className="relative min-w-[180px] flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input value={search} onChange={(e) => setSearch(e.target.value)} maxLength={100} placeholder="Buscar por folio, trabajo, doctor o cliente…" className="h-8 pl-8 text-xs" aria-label="Buscar en el historial" />
        </div>
        <select value={cliente} onChange={(e) => setCliente(e.target.value)} className="h-8 max-w-[220px] rounded-md border border-input bg-card px-2 text-xs" aria-label="Filtrar por cliente">
          <option value="all">Todas las clínicas y cuentas</option>
          <option value="independientes">Solo doctores independientes</option>
          {(opciones?.clientes ?? []).map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
        </select>
        <SelectorDentista className="w-[200px]" ariaLabel="Filtrar por doctor" vacio="Todos los doctores" value={dentista === 'all' ? '' : dentista} onChange={(id) => setDentista(id || 'all')} />
        {hasFilters && <Button variant="ghost" size="sm" className="h-8 gap-1.5 px-2 text-xs text-muted-foreground" onClick={clear}><RotateCcw className="h-3 w-3" /> Quitar filtros</Button>}
      </div>

      <div className="no-scrollbar flex shrink-0 items-center gap-1.5 overflow-x-auto border-b bg-card px-4 py-2 sm:px-5">
        {ESTADO_FILTERS.map((f) => (
          <button key={f.id} type="button" onClick={() => setEstado(f.id)} aria-pressed={estado === f.id}
            className={cn('inline-flex shrink-0 items-center rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors', estado === f.id ? 'border-primary/30 bg-primary/10 text-primary' : 'border-border bg-card text-muted-foreground hover:text-foreground')}>
            {f.label}
          </button>
        ))}
      </div>

      <div className="flex shrink-0 items-center gap-2 border-b bg-muted/20 px-4 py-2 sm:px-5">
        <History className="h-3.5 w-3.5 text-muted-foreground" />
        <p className="text-[11px] text-muted-foreground">{meta ? `Mostrando ${meta.filtrados} de ${meta.total} órdenes` : 'Órdenes'} · el detalle de cada orden está en Órdenes de trabajo y Producción.</p>
      </div>

      {lista.error && !lista.meta ? (
        lista.error.status === 403 ? <RestrictedState /> : <ErrorState description={describeError(lista.error)} onRetry={lista.reload} />
      ) : !lista.meta ? (
        <LoadingState label="Cargando historial…" />
      ) : lista.items.length === 0 ? (
        <EmptyState icon={History} title={hasFilters ? 'Ninguna orden coincide con los filtros' : 'Sin órdenes registradas'}
          description="Ajusta la búsqueda o limpia los filtros para ver el historial de órdenes."
          action={hasFilters ? <Button variant="outline" size="sm" className="mt-4 gap-1.5 bg-card" onClick={clear}><RotateCcw className="h-3.5 w-3.5" /> Quitar filtros</Button> : null} />
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-6">
          <div className="hidden overflow-hidden rounded-xl border bg-card md:block">
            <table className="w-full text-left text-[12px]">
              <thead className="bg-muted/40 text-[10px] uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th className="px-3 py-2 font-medium">Folio</th><th className="px-3 py-2 font-medium">Doctor</th><th className="px-3 py-2 font-medium">Clínica / cuenta</th>
                  <th className="px-3 py-2 font-medium">Trabajo</th><th className="px-3 py-2 font-medium">Ingreso</th><th className="px-3 py-2 font-medium">Estado</th><th className="px-3 py-2" />
                </tr>
              </thead>
              <tbody className="divide-y">
                {lista.items.map((h) => (
                  <tr key={h.order_id} className="hover:bg-muted/20">
                    <td className="whitespace-nowrap px-3 py-2.5 font-mono text-foreground">{h.folio}</td>
                    <td className="px-3 py-2.5 text-foreground">{h.dentista}</td>
                    <td className="px-3 py-2.5 text-muted-foreground">{h.cliente ?? 'Sin cliente (contrato anterior)'}</td>
                    <td className="max-w-[260px] truncate px-3 py-2.5 text-foreground" title={h.trabajo}>{h.trabajo || '—'}</td>
                    <td className="whitespace-nowrap px-3 py-2.5 font-mono text-muted-foreground">{fechaLab(h.fecha, { tabla: true })}</td>
                    <td className="whitespace-nowrap px-3 py-2.5"><EstadoGeneralBadge estado={h.estado_general} /></td>
                    <td className="px-3 py-2.5 text-right">
                      {perms.ordenes && <Button variant="ghost" size="sm" className="h-7 gap-1 px-2 text-[11px] text-primary" onClick={() => verEnOrdenes(h)}>Ver en Órdenes <ExternalLink className="h-3 w-3" /></Button>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="space-y-2.5 md:hidden">
            {lista.items.map((h) => (
              <div key={h.order_id} className="rounded-xl border bg-card p-3">
                <div className="flex items-center justify-between gap-2"><span className="font-mono text-[11px] text-muted-foreground">{h.folio}</span><EstadoGeneralBadge estado={h.estado_general} /></div>
                <p className="mt-1.5 text-[13px] font-medium text-foreground">{h.trabajo || '—'}</p>
                <div className="mt-2 flex items-center gap-2">
                  <Avatar nombre={h.dentista} size="sm" />
                  <div className="min-w-0"><p className="truncate text-[12px] text-foreground">{h.dentista}</p><p className="truncate text-[11px] text-muted-foreground">{h.cliente ?? '—'} · {fechaLab(h.fecha)}</p></div>
                </div>
                {perms.ordenes && <Button variant="outline" size="sm" className="mt-3 w-full gap-1.5 text-[11px]" onClick={() => verEnOrdenes(h)}>Ver en Órdenes <ArrowRight className="h-3 w-3" /></Button>}
              </div>
            ))}
          </div>
          <CargarMas lista={lista} />
          <p className="mt-4 text-center text-[11px] text-muted-foreground">La creación y el detalle operativo de órdenes se gobiernan en Órdenes de trabajo; el avance productivo en Producción.</p>
        </div>
      )}
    </div>
  );
};

export default Historial;
