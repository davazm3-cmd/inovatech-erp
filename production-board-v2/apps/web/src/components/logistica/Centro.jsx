import { useMemo, useState } from 'react';
import {
  ArrowRight,
  Lock,
  ShieldCheck,
  AlertTriangle,
  Package,
  MapPin,
  Clock,
  Search,
  RotateCcw,
  CalendarClock,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetFooter,
} from '@/components/ui/sheet';
import { cn } from '@/lib/utils';
import { useApiQuery } from '@/lib/useApi';
import { ETAPAS, ETAPA_ORDER } from './constantes';
import { VistaApi, EtapaBadge, PrioridadBadge, ResguardoAviso, Field, ReglasAviso, useLogistica, useAccion, ventanaTexto } from './shared';

const COL_TILE = {
  liberar: 'border-slate-200 bg-slate-50 text-slate-600',
  consolidar: 'border-blue-200 bg-blue-50 text-blue-600',
  empacar: 'border-violet-200 bg-violet-50 text-violet-600',
  ubicar: 'border-amber-200 bg-amber-50 text-amber-700',
  rutear: 'border-sky-200 bg-sky-50 text-sky-700',
  entregar: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  resolver: 'border-red-200 bg-red-50 text-red-700',
};

// Pestaña donde se resuelve la etapa (una incidencia en ruta se atiende desde el Mensajero).
const destinoDe = (item) => (item.etapa === 'resolver' && item.status === 'en_ruta' ? 'mensajero' : ETAPAS[item.etapa]?.tab);

const Indicador = ({ ok }) => (ok ? <ShieldCheck className="h-3.5 w-3.5 text-emerald-700" /> : <Lock className="h-3.5 w-3.5 text-amber-700" />);

const WorkCard = ({ item, onClick }) => (
  <button
    onClick={() => onClick(item)}
    data-testid={`centro-card-${item.folio}`}
    className="w-full rounded-lg border bg-card p-3 text-left transition-colors hover:border-primary/40"
  >
    <div className="flex items-center justify-between gap-2">
      <span className="font-mono text-[12px] font-semibold text-foreground">
        {item.folio}{item.folios.length > 1 ? ` +${item.folios.length - 1}` : ''}
      </span>
      <PrioridadBadge prioridad={item.prioridad} />
    </div>
    {item.shipment_code && <p className="mt-0.5 font-mono text-[10px] text-muted-foreground">{item.shipment_code}</p>}
    <p className="mt-1 truncate text-[11px] text-muted-foreground">{item.concepto}</p>
    <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-muted-foreground">
      <span className="inline-flex items-center gap-1"><MapPin className="h-3 w-3" /> {item.destino}</span>
      <span className="inline-flex items-center gap-1"><Package className="h-3 w-3" /> {item.kind === 'envio' ? `${item.bultos} bulto${item.bultos === 1 ? '' : 's'}` : `${item.units.length} UP`}</span>
    </div>
    <div className="mt-2 flex items-center justify-between">
      <span className="inline-flex items-center gap-1 text-[10px] text-muted-foreground">
        <Clock className="h-3 w-3" /> {item.ventana ? `${item.ventana.start}–${item.ventana.end}` : 'Sin ventana'}
      </span>
      <span className="inline-flex items-center gap-1" title="Liberación técnica · readiness logística">
        <Indicador ok={item.liberacion_tecnica} />
        <Indicador ok={item.readiness_logistica} />
      </span>
    </div>
    <ResguardoAviso resguardo={item.resguardo} className="mt-2" />
    {item.atrasada && (
      <p className="mt-2 flex items-center gap-1.5 rounded-md border border-red-200 bg-red-50 px-2 py-1 text-[10px] text-red-700">
        <CalendarClock className="h-3 w-3 shrink-0" /> Fecha compromiso {item.committed_due_date} vencido
      </p>
    )}
    {item.bloqueo && (
      <p className="mt-2 flex items-center gap-1.5 rounded-md border border-red-200 bg-red-50 px-2 py-1 text-[10px] text-red-700">
        <AlertTriangle className="h-3 w-3 shrink-0" /> <span className="line-clamp-2">{item.bloqueo}</span>
      </p>
    )}
  </button>
);

const Requisito = ({ ok, label, detalle }) => (
  <div className="flex w-full items-center justify-between rounded-md border px-2.5 py-2 text-left text-[12px]">
    <span className="flex items-center gap-2">
      {ok ? <ShieldCheck className="h-4 w-4 text-emerald-700" /> : <Lock className="h-4 w-4 text-amber-700" />}
      <span>
        {label}
        {detalle && <span className="block text-[10px] text-muted-foreground">{detalle}</span>}
      </span>
    </span>
    <span className={cn('text-[10px] font-semibold', ok ? 'text-emerald-700' : 'text-amber-700')}>{ok ? 'Lista' : 'Pendiente'}</span>
  </div>
);

// Centro de Logística: tablero por etapa DERIVADA en el servidor (no se avanza a mano). La liberación técnica la da
// Calidad al liberar la UP; la preparación logística = bultos sellados + ubicados + ventana confirmada.
const Centro = () => {
  const query = useApiQuery('/logistica/centro');
  const { permisos, navegar } = useLogistica();
  const { ejecutar, busy } = useAccion(query.reload);
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState(null);
  const cards = useMemo(() => query.data?.cards ?? [], [query.data]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return cards;
    return cards.filter((t) => [t.folios.join(' '), t.shipment_code, t.concepto, t.destino, t.sede].join(' ').toLowerCase().includes(q));
  }, [cards, search]);

  const byEtapa = useMemo(() => {
    const map = Object.fromEntries(ETAPA_ORDER.map((e) => [e, []]));
    filtered.forEach((t) => map[t.etapa]?.push(t));
    return map;
  }, [filtered]);

  const selected = cards.find((c) => c.id === selectedId) ?? null;

  const consolidar = async (item) => {
    const r = await ejecutar('/logistica/envios', { unit_ids: item.units.map((u) => u.unit_id) }, {
      success: (x) => `${x.shipment_code} creado · ${x.units.join(', ')}`,
    });
    if (r) setSelectedId(null);
  };

  return (
    <VistaApi query={query} label="Cargando el centro de logística…" restrictedTitle="Coordinación restringida">
      {() => (
        <>
          <div className="flex min-h-0 flex-1 flex-col">
            <div className="flex shrink-0 flex-wrap items-center gap-2 border-b bg-card px-4 py-2.5 sm:px-5">
              <div className="relative min-w-[200px] flex-1">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar folio, envío, concepto, destino o sede…" className="h-8 pl-8 text-xs" />
              </div>
              {search && (
                <Button variant="ghost" size="sm" className="h-8 gap-1.5 px-2 text-xs text-muted-foreground" onClick={() => setSearch('')}>
                  <RotateCcw className="h-3 w-3" /> Limpiar
                </Button>
              )}
            </div>

            <ReglasAviso reglas={['Nada sale sin liberación técnica (Calidad) y readiness logística', 'La etapa se deriva de los hechos registrados', 'Entregado no significa pagado']} />

            <div className="kanban-scroll min-h-0 flex-1 overflow-x-auto px-4 py-4 sm:px-6">
              <div className="flex h-full min-w-max gap-3">
                {ETAPA_ORDER.map((etapa) => {
                  const meta = ETAPAS[etapa];
                  const items = byEtapa[etapa] || [];
                  return (
                    <div key={etapa} className="flex w-64 shrink-0 flex-col rounded-xl border bg-muted/20" data-testid={`centro-col-${etapa}`}>
                      <div className="flex shrink-0 items-center justify-between border-b px-3 py-2.5">
                        <div className="flex items-center gap-2">
                          <span className={cn('flex h-6 w-6 items-center justify-center rounded-md border text-[10px] font-bold', COL_TILE[etapa])}>{meta.paso}</span>
                          <span className="text-[12px] font-semibold text-foreground">{meta.label}</span>
                        </div>
                        <span className="rounded-full bg-card px-1.5 py-0.5 text-[10px] font-semibold text-muted-foreground">{items.length}</span>
                      </div>
                      <div className="kanban-col-scroll flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto p-2">
                        {items.length === 0 ? (
                          <div className="flex flex-1 items-center justify-center rounded-lg border border-dashed py-6 text-center text-[10px] text-muted-foreground">Sin trabajo en esta etapa</div>
                        ) : (
                          items.map((item) => <WorkCard key={item.id} item={item} onClick={(x) => setSelectedId(x.id)} />)
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="shrink-0 border-t bg-card px-4 py-2 sm:px-5">
              <p className="text-[11px] text-muted-foreground">{filtered.length} de {cards.length} unidades de trabajo logístico · fecha del laboratorio {query.data.today}</p>
            </div>
          </div>

          <Sheet open={!!selected} onOpenChange={(o) => !o && setSelectedId(null)}>
            <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-md">
              {selected && (
                <>
                  <SheetHeader>
                    <SheetTitle className="font-mono text-base">{selected.folios.join(', ')}</SheetTitle>
                    <SheetDescription className="text-xs">{selected.shipment_code ? `${selected.shipment_code} · ` : ''}{selected.concepto}</SheetDescription>
                  </SheetHeader>
                  <div className="grid gap-3 px-4 py-4">
                    <div className="flex flex-wrap items-center gap-2">
                      <EtapaBadge etapa={selected.etapa} />
                      <PrioridadBadge prioridad={selected.prioridad} />
                    </div>
                    <dl className="grid grid-cols-2 gap-3 rounded-lg border bg-card p-3">
                      <Field label="Destino" value={selected.destino} />
                      <Field label="Sede" value={selected.sede || '—'} />
                      <Field label="Ventana" value={ventanaTexto(selected.ventana)} />
                      <Field label="Bultos" value={`${selected.bultos}`} />
                      <Field label="Custodio" value={selected.custodio || 'Sin asignar'} />
                      <Field label="Ubicación" value={selected.ubicacion || 'Sin ubicar'} />
                      <Field label="Fecha compromiso" value={selected.committed_due_date || '—'} />
                      <Field label="Ruta" value={selected.route ? `${selected.route.code} · ${selected.route.courier}` : '—'} />
                    </dl>
                    <div className="rounded-lg border p-3">
                      <p className="text-[11px] font-semibold text-foreground">Readiness (derivada, no se marca a mano)</p>
                      <div className="mt-2 space-y-2">
                        <Requisito ok={selected.liberacion_tecnica} label="Liberación técnica (Calidad)" detalle="La UP queda lista al liberarse en inspección" />
                        <Requisito ok={selected.readiness.empacado} label="Empaque sellado" />
                        <Requisito ok={selected.readiness.ubicado} label="Ubicado en almacén de salida" />
                        <Requisito ok={selected.readiness.ventana} label="Ventana de entrega confirmada" />
                        {selected.readiness.devolucion_bloqueada > 0 && (
                          <Requisito ok={false} label={selected.readiness.devolucion_estado === 'retenido' ? 'Devolución retenida por Calidad' : 'Devolución en revisión de Calidad'}
                            detalle="No se puede rutear ni cargar hasta que Calidad la libere" />
                        )}
                      </div>
                    </div>
                    <div className="rounded-lg border p-3">
                      <p className="text-[11px] font-semibold text-foreground">Unidades de producción</p>
                      <ul className="mt-1.5 space-y-1 text-[11px]">
                        {selected.units.map((u) => (
                          <li key={u.unit_id} className="flex justify-between gap-2"><span className="font-mono">{u.unit_code}</span><span className="truncate text-muted-foreground">{u.work_name} · {u.station_label}</span></li>
                        ))}
                      </ul>
                    </div>
                    <ResguardoAviso resguardo={selected.resguardo} className="text-[11px] px-2.5 py-2" />
                    {selected.bloqueo && (
                      <p className="flex items-center gap-1.5 rounded-md border border-red-200 bg-red-50 px-2.5 py-2 text-[11px] text-red-700">
                        <AlertTriangle className="h-3.5 w-3.5 shrink-0" /> {selected.bloqueo}
                      </p>
                    )}
                    <div className="rounded-lg border bg-muted/30 px-3 py-2.5">
                      <p className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">Siguiente acción</p>
                      <p className="mt-0.5 text-[12px] text-foreground">{selected.siguiente_accion}</p>
                    </div>
                  </div>
                  <SheetFooter className="px-4 pb-6">
                    {selected.etapa === 'consolidar' ? (
                      <Button className="gap-1.5" onClick={() => consolidar(selected)} disabled={busy || !permisos.operar || !selected.customer_id}
                        title={permisos.operar ? undefined : 'Requiere logistica.operar'} data-testid="centro-consolidar">
                        Consolidar en envío <ArrowRight className="h-4 w-4" />
                      </Button>
                    ) : ETAPAS[selected.etapa]?.tab ? (
                      <Button className="gap-1.5" onClick={() => { setSelectedId(null); navegar(destinoDe(selected)); }}>
                        Ir a {ETAPAS[selected.etapa].label.toLowerCase()} <ArrowRight className="h-4 w-4" />
                      </Button>
                    ) : (
                      <Button disabled className="gap-1.5">Esperando liberación de Calidad</Button>
                    )}
                  </SheetFooter>
                </>
              )}
            </SheetContent>
          </Sheet>
        </>
      )}
    </VistaApi>
  );
};

export default Centro;
