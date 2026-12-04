import { SEDES_ACTIVAS } from '@/lib/sedes';
import { useMemo, useState } from 'react';
import { Search, RotateCcw, Wrench, Send, Info, ExternalLink } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Separator } from '@/components/ui/separator';
import { cn } from '@/lib/utils';
import { EquiposProvider, useEquipos, useConsultaEquipos } from '@/components/equipos/datos';
import { EQUIPO_STATUS } from '@/components/equipos/meta';
import { toneBadge, EmptyState, EstadoConsulta } from '@/components/equipos/shared';
import SolicitarRepuestoDialog from '@/components/equipos/SolicitarRepuestoDialog';
import { useCan, useSession } from '@/lib/session';
import { puedeAbrir } from '@/lib/orderConfig';

// Inventarios → Refacciones de equipos (SPEC-INVENTARIOS RI-32): solo la lista de equipos y las refacciones que ya registró
// Equipos en sus órdenes de mantenimiento, con «Solicitar repuesto» (la misma solicitud de compra de la ficha técnica).
// Alertas, fallas, mantenimiento y bloqueos se atienden en el módulo Equipos, al que lleva «Ver en Equipos».
const RefaccionesEquipos = ({ onNavigateModule }) => (
  <EquiposProvider>
    <Contenido onNavigateModule={onNavigateModule} />
  </EquiposProvider>
);

const Contenido = ({ onNavigateModule }) => {
  const { equipos, lista } = useEquipos();
  const { can } = useSession();
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return lista.filter((e) => !q || [e.code, e.name].join(' ').toLowerCase().includes(q));
  }, [lista, search]);

  const hasFilters = search.trim() !== '';
  const selected = filtered.find((e) => e.id === selectedId) || filtered[0] || null;
  const verEnEquipos = puedeAbrir('equipos', 'equipos', can) && onNavigateModule;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b bg-card px-4 py-2.5 sm:px-5">
        <div className="relative min-w-[180px] flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar equipo…" className="h-8 pl-8 text-xs" />
        </div>
        {hasFilters && (
          <Button variant="ghost" size="sm" className="h-8 gap-1.5 px-2 text-xs text-muted-foreground" onClick={() => setSearch('')}>
            <RotateCcw className="h-3 w-3" /> Quitar filtros
          </Button>
        )}
        {verEnEquipos && (
          <Button variant="outline" size="sm" className="h-8 gap-1.5 bg-card" onClick={() => onNavigateModule('equipos', 'equipos')} data-testid="inv-refacciones-ver-equipos">
            <ExternalLink className="h-3.5 w-3.5" /> Ver en Equipos
          </Button>
        )}
      </div>

      <EstadoConsulta query={equipos} restrictedDescription="Tu perfil no tiene permiso para consultar Equipos.">
        {filtered.length === 0 ? (
          <EmptyState icon={Wrench} title="Ningún equipo coincide con la búsqueda" description="Ajusta la búsqueda o quita los filtros para ver los equipos."
            action={hasFilters && <Button variant="outline" size="sm" className="mt-4 gap-1.5 bg-card" onClick={() => setSearch('')}><RotateCcw className="h-3.5 w-3.5" /> Quitar filtros</Button>} />
        ) : (
          <div className="flex min-h-0 flex-1">
            <div className={cn('min-h-0 flex-col gap-2 overflow-y-auto border-r bg-muted/20 p-3 lg:flex', selected ? 'hidden lg:flex' : 'flex', 'w-full lg:w-80')}>
              {filtered.map((e) => {
                const meta = EQUIPO_STATUS[e.status];
                const active = selected?.id === e.id;
                return (
                  <button key={e.id} onClick={() => setSelectedId(e.id)}
                    className={cn('w-full rounded-lg border bg-card p-3 text-left transition-colors', active ? 'border-primary ring-1 ring-primary/30' : 'border-border hover:border-primary/40')}>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[11px] text-muted-foreground">{e.code}</span>
                      <span className={cn('rounded-full border px-1.5 py-0.5 text-[10px] font-medium', toneBadge(meta?.tone))}>{meta?.label}</span>
                    </div>
                    <p className="mt-1.5 line-clamp-1 text-[13px] font-medium text-foreground">{e.name}</p>
                    <p className="mt-0.5 text-[11px] text-muted-foreground">{[SEDES_ACTIVAS ? (e.site_name ?? 'Sin sede') : null, e.station_label].filter(Boolean).join(' · ')}</p>
                  </button>
                );
              })}
            </div>
            <div className={cn('min-h-0 flex-1', selected ? 'flex' : 'hidden lg:flex')}>
              {selected ? <RefaccionesDe key={selected.id} equipo={selected} /> : (
                <EmptyState icon={Wrench} title="Selecciona un equipo" description="Elige un equipo de la lista para ver sus refacciones registradas." />
              )}
            </div>
          </div>
        )}
      </EstadoConsulta>
    </div>
  );
};

const RefaccionesDe = ({ equipo }) => {
  const ordenes = useConsultaEquipos(`/equipos/ordenes?equipo_id=${equipo.id}&estado=todas`);
  const [repuesto, setRepuesto] = useState(null); // { detalle } de la refacción que se solicita (H-103)
  const puedeComprar = useCan('inventario.comprar');
  const meta = EQUIPO_STATUS[equipo.status];
  const refacciones = (ordenes.data?.items ?? []).flatMap((w) => w.lines.filter((l) => l.concept === 'refaccion' && !l.reverses_line_id && !l.reversed).map((l) => ({ ...l, ot: w.code })));

  return (
    <div className="flex h-full min-h-0 w-full flex-col">
      <div className="shrink-0 border-b bg-card px-4 py-3 sm:px-5">
        <div className="flex items-center gap-2">
          <span className="font-mono text-xs text-muted-foreground">{equipo.code}</span>
          <span className={cn('rounded-full border px-2 py-0.5 text-[10px] font-medium', toneBadge(meta?.tone))}>{meta?.label}</span>
        </div>
        <h2 className="mt-1 text-base font-bold tracking-tight">{equipo.name}</h2>
        <p className="text-[11px] text-muted-foreground">{equipo.location ?? (SEDES_ACTIVAS ? equipo.site_name : null) ?? '—'}</p>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-5">
        <h3 className="text-sm font-semibold">Refacciones registradas</h3>
        <p className="mt-1 flex items-start gap-1.5 text-[11px] text-muted-foreground"><Info className="mt-0.5 h-3 w-3 shrink-0" /> Texto y costo de las órdenes de mantenimiento; Equipos no descuenta existencias.</p>
        <Separator className="my-3" />
        {refacciones.length === 0 ? <p className="text-[11px] text-muted-foreground">{ordenes.loading ? 'Cargando…' : 'Sin refacciones registradas.'}</p> : (
          <div className="divide-y rounded-lg border">
            {refacciones.map((r) => (
              <div key={r.id} className="flex items-center justify-between px-3 py-2">
                <div>
                  <div className="font-mono text-[11px] text-muted-foreground">{r.ot}</div>
                  <div className="text-[12px] font-medium text-foreground">{r.description}{r.quantity && <span className="text-muted-foreground"> × {Number(r.quantity)}</span>}</div>
                </div>
                {/* H-103: la misma solicitud de compra que «Solicitar repuesto» de la ficha técnica (mismo comando y permiso). */}
                <Button variant="ghost" size="sm" className="h-7 gap-1 text-[11px] text-primary" disabled={!puedeComprar}
                  title={puedeComprar ? undefined : 'Requiere el permiso de compras de Inventarios'}
                  onClick={() => setRepuesto({ detalle: `${r.ot} · ${r.description}${r.quantity ? ` × ${Number(r.quantity)}` : ''}` })} data-testid={`equipo-refaccion-solicitar-${r.id}`}>
                  <Send className="h-3 w-3" /> Solicitar
                </Button>
              </div>
            ))}
          </div>
        )}
      </div>
      <SolicitarRepuestoDialog open={Boolean(repuesto)} onOpenChange={(o) => !o && setRepuesto(null)} equipo={equipo} detalleInicial={repuesto?.detalle} />
    </div>
  );
};

export default RefaccionesEquipos;
