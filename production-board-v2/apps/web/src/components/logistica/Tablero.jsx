import { useEffect, useMemo, useState } from 'react';
import { ArrowRight, ExternalLink, X, Lock, ShieldCheck, AlertTriangle, Package, MapPin, Clock, Search, RotateCcw, CalendarClock } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Cajon } from '@/components/ui/cajon';
import { PiePanel } from '@/components/ui/pie-panel';
import { cn } from '@/lib/utils';
import { useApiQuery } from '@/lib/useApi';
import { useSession } from '@/lib/session';
import { useDireccion, VISTA_PAGINA } from '@/lib/useRegistro';
import { puedeAbrir } from '@/lib/orderConfig';
import { ETAPAS, ETAPA_ORDER } from './constantes';
import { VistaApi, EtapaBadge, PrioridadBadge, ResguardoAviso, Field, useLogistica, ventanaTexto } from './shared';

import { fecha as fechaLab } from '@/lib/fechas';
const COL_TILE = {
  liberar: 'border-slate-200 bg-slate-50 text-slate-600',
  consolidar: 'border-blue-200 bg-blue-50 text-blue-600',
  empacar: 'border-violet-200 bg-violet-50 text-violet-600',
  ubicar: 'border-amber-200 bg-amber-50 text-amber-700',
  rutear: 'border-sky-200 bg-sky-50 text-sky-700',
  entregar: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  resolver: 'border-red-200 bg-red-50 text-red-700',
};

const ESTADOS = [
  { id: 'all', label: 'Todos' },
  { id: 'atrasado', label: 'Atrasados' },
  { id: 'bloqueado', label: 'Con problema' },
];

// Vista donde se hace cada paso (claves de la barra). Una incidencia en ruta se atiende en Entregas; el envío que
// falta armar, empacar o resolver se abre directo en Envíos.
function destinoDe(item) {
  const etapa = item.etapa;
  if (etapa === 'liberar') return null;
  if (etapa === 'consolidar') return { vista: 'envios', texto: 'Envíos' };
  if (etapa === 'ubicar') return { vista: 'almacen', texto: 'Almacén de salida' };
  if (etapa === 'rutear') return { vista: 'rutas', texto: 'Rutas' };
  if (etapa === 'entregar' || (etapa === 'resolver' && item.status === 'en_ruta')) return { vista: 'entregas', texto: 'Entregas' };
  // empacar y resolver
  return { vista: 'envios', texto: 'Envíos', envioCodigo: item.kind === 'envio' ? item.shipment_code : null };
}

const Indicador = ({ ok }) => (ok ? <ShieldCheck className="h-3.5 w-3.5 text-emerald-700" /> : <Lock className="h-3.5 w-3.5 text-amber-700" />);

const Tarjeta = ({ item, onClick }) => (
  <button
    type="button"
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
    {item.shipment_code && <p className="mt-0.5 font-mono text-xs text-muted-foreground">{item.shipment_code}</p>}
    <p className="mt-1 truncate text-xs text-muted-foreground">{item.concepto}</p>
    <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
      <span className="inline-flex items-center gap-1"><MapPin className="h-3 w-3" /> {item.destino}</span>
      <span className="inline-flex items-center gap-1">
        <Package className="h-3 w-3" /> {item.kind === 'envio' ? `${item.bultos} bulto${item.bultos === 1 ? '' : 's'}` : `${item.units.length} trabajo${item.units.length === 1 ? '' : 's'}`}
      </span>
    </div>
    <div className="mt-2 flex items-center justify-between">
      <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
        <Clock className="h-3 w-3" /> {item.ventana ? `${item.ventana.start}–${item.ventana.end}` : 'Sin ventana'}
      </span>
      <span className="inline-flex items-center gap-1" title="Liberado por Calidad · listo para salir">
        <Indicador ok={item.liberacion_tecnica} />
        <Indicador ok={item.readiness_logistica} />
      </span>
    </div>
    <ResguardoAviso resguardo={item.resguardo} className="mt-2" />
    {item.atrasada && (
      <p className="mt-2 flex items-center gap-1.5 rounded-md border border-red-200 bg-red-50 px-2 py-1 text-xs text-red-700">
        <CalendarClock className="h-3 w-3 shrink-0" /> Fecha compromiso {fechaLab(item.committed_due_date)} vencida
      </p>
    )}
    {item.bloqueo && (
      <p className="mt-2 flex items-center gap-1.5 rounded-md border border-red-200 bg-red-50 px-2 py-1 text-xs text-red-700">
        <AlertTriangle className="h-3 w-3 shrink-0" /> <span className="line-clamp-2">{item.bloqueo}</span>
      </p>
    )}
  </button>
);

// Clave del registro de una tarjeta en la dirección: el código del envío o, sin envío, el identificador de la tarjeta.
const claveDe = (c) => (c.kind === 'envio' && c.shipment_code ? c.shipment_code : c.id);

const Requisito = ({ ok, label, detalle }) => (
  <div className="flex w-full items-center justify-between rounded-md border px-2.5 py-2 text-left text-[12px]">
    <span className="flex items-center gap-2">
      {ok ? <ShieldCheck className="h-4 w-4 text-emerald-700" /> : <Lock className="h-4 w-4 text-amber-700" />}
      <span>
        {label}
        {detalle && <span className="block text-xs text-muted-foreground">{detalle}</span>}
      </span>
    </span>
    <span className={cn('text-xs font-semibold', ok ? 'text-emerald-700' : 'text-amber-700')}>{ok ? 'Hecho' : 'Pendiente'}</span>
  </div>
);

// Tablero: cada trabajo o envío en la columna de su paso. El paso lo calcula el servidor con lo ya registrado; aquí no
// se avanza nada ni se crean envíos: el panel solo lleva a la vista donde se hace el paso.
const Tablero = () => {
  const query = useApiQuery('/logistica/centro');
  const { navegar, registro, abrirRegistro, cerrarRegistro } = useLogistica();
  const { can } = useSession();
  const { escribir } = useDireccion();
  const [search, setSearch] = useState('');
  const [clinica, setClinica] = useState('all');
  const [estado, setEstado] = useState('all');
  const cards = useMemo(() => query.data?.cards ?? [], [query.data]);
  const clinicas = useMemo(() => [...new Set(cards.map((c) => c.destino).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es')), [cards]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return cards.filter((t) => {
      if (clinica !== 'all' && t.destino !== clinica) return false;
      if (estado === 'atrasado' && !t.atrasada) return false;
      if (estado === 'bloqueado' && !t.bloqueo && !t.resguardo) return false;
      if (!q) return true;
      return [t.folios.join(' '), t.shipment_code, t.concepto, t.destino].join(' ').toLowerCase().includes(q);
    });
  }, [cards, search, clinica, estado]);
  const hayFiltros = Boolean(search) || clinica !== 'all' || estado !== 'all';
  const quitar = () => { setSearch(''); setClinica('all'); setEstado('all'); };

  const byEtapa = useMemo(() => {
    const map = Object.fromEntries(ETAPA_ORDER.map((e) => [e, []]));
    filtered.forEach((t) => map[t.etapa]?.push(t));
    return map;
  }, [filtered]);

  // Panel de la tarjeta: su registro va en la dirección (`registro`): el código del envío o, en las tarjetas de trabajos sin envío,
  // el identificador de la tarjeta (sin datos del paciente). Recargar lo conserva; uno que ya no está en el tablero se quita.
  const selected = (registro && cards.find((c) => claveDe(c) === registro)) || null;
  useEffect(() => { if (registro && query.data && !cards.some((c) => claveDe(c) === registro)) cerrarRegistro?.(); }, [registro, query.data, cards, cerrarRegistro]);
  const abrirTarjeta = (x) => abrirRegistro?.(claveDe(x));
  const cerrarPanel = () => cerrarRegistro?.();
  const destino = selected ? destinoDe(selected) : null;

  // «Ver orden»: página completa de la orden relacionada (Órdenes › registro=<folio>&vista=detalle). Cambia de módulo, así que agrega
  // una entrada al historial («Atrás» regresa al tablero con su panel). Solo con acceso a Órdenes.
  const puedeVerOrden = puedeAbrir('ordenes', null, can);
  const verOrden = (folio) => escribir({ modulo: 'ordenes', pestana: null, registro: folio, vista: VISTA_PAGINA }, { nueva: true });

  const ir = () => {
    if (!destino) return;
    if (destino.envioCodigo) navegar(destino.vista, { envioCodigo: destino.envioCodigo });
    else navegar(destino.vista);
  };

  return (
    <VistaApi query={query} label="Cargando el tablero…" restrictedTitle="Coordinación restringida">
      {() => (
        <>
          {/* Con el panel abierto (vistazo), el tablero se recorre a la izquierda para quedar completo junto a él. */}
          <div className={cn('flex min-h-0 flex-1 flex-col', selected && 'lg:pr-[480px]')}>
            <div className="flex shrink-0 items-center gap-3 border-b bg-card px-4 py-2.5 sm:px-5">
              <h2 className="text-sm font-semibold">Tablero</h2>
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2 border-b bg-card px-4 py-2.5 sm:px-5">
              <div className="relative min-w-[200px] flex-1">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar folio, envío, trabajo o clínica…" aria-label="Buscar en el tablero" className="h-8 pl-8 text-xs" />
              </div>
              <label className="flex items-center gap-2 text-xs text-muted-foreground">
                Clínica:
                <Select value={clinica} onValueChange={setClinica}>
                  <SelectTrigger className="h-8 w-[180px] text-xs" aria-label="Filtrar por clínica"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">Todas</SelectItem>
                    {clinicas.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}
                  </SelectContent>
                </Select>
              </label>
              <label className="flex items-center gap-2 text-xs text-muted-foreground">
                Estado:
                <Select value={estado} onValueChange={setEstado}>
                  <SelectTrigger className="h-8 w-[150px] text-xs" aria-label="Filtrar por estado"><SelectValue /></SelectTrigger>
                  <SelectContent>{ESTADOS.map((e) => <SelectItem key={e.id} value={e.id}>{e.label}</SelectItem>)}</SelectContent>
                </Select>
              </label>
              {hayFiltros && (
                <Button variant="ghost" size="sm" className="h-8 gap-1.5 px-2 text-xs text-muted-foreground" onClick={quitar}>
                  <RotateCcw className="h-3 w-3" /> Quitar filtros
                </Button>
              )}
              <span className="ml-auto text-xs text-muted-foreground">Mostrando {filtered.length} de {cards.length}</span>
            </div>

            <div className="kanban-scroll min-h-0 flex-1 overflow-x-auto px-4 py-4 sm:px-6">
              <div className="flex h-full min-w-max gap-3">
                {ETAPA_ORDER.map((etapa) => {
                  const meta = ETAPAS[etapa];
                  const items = byEtapa[etapa] || [];
                  return (
                    <div key={etapa} className="flex w-64 shrink-0 flex-col rounded-xl border bg-muted/20" data-testid={`centro-col-${etapa}`}>
                      <div className="flex shrink-0 items-center justify-between border-b px-3 py-2.5">
                        <div className="flex items-center gap-2">
                          <span className={cn('flex h-6 w-6 items-center justify-center rounded-md border text-xs font-bold', COL_TILE[etapa])}>{meta.paso}</span>
                          <span className="text-[12px] font-semibold text-foreground">{meta.label}</span>
                        </div>
                        <span className="rounded-full bg-card px-1.5 py-0.5 text-xs font-semibold text-muted-foreground">{items.length}</span>
                      </div>
                      <div className="kanban-col-scroll flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto p-2">
                        {items.length === 0 ? (
                          <div className="flex flex-1 items-center justify-center rounded-lg border border-dashed py-6 text-center text-xs text-muted-foreground">Sin trabajo en este paso</div>
                        ) : (
                          items.map((item) => <Tarjeta key={item.id} item={item} onClick={abrirTarjeta} />)
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {selected && (
            <Cajon open onClose={cerrarPanel} tamano="angosto" etiqueta={`Envío ${selected.shipment_code ?? selected.folios.join(', ')}`} testId="centro-panel" vistazo>
              <div className="flex shrink-0 items-start justify-between gap-3 border-b px-4 py-3">
                <div className="min-w-0">
                  <h2 className="break-words font-mono text-base font-semibold">{selected.folios.join(', ')}</h2>
                  <p className="mt-0.5 break-words text-xs text-muted-foreground">{selected.shipment_code ? `${selected.shipment_code} · ` : ''}{selected.concepto}</p>
                </div>
                <Button variant="ghost" size="sm" className="h-8 shrink-0 gap-1 px-2 text-xs text-muted-foreground" onClick={cerrarPanel} data-testid="centro-cerrar">
                  <X className="h-3.5 w-3.5" aria-hidden="true" /> Cerrar
                </Button>
              </div>
              <div className="grid min-h-0 flex-1 content-start gap-3 overflow-y-auto px-4 py-4">
                <div className="flex flex-wrap items-center gap-2">
                  <EtapaBadge etapa={selected.etapa} />
                  <PrioridadBadge prioridad={selected.prioridad} />
                </div>
                <dl className="grid grid-cols-2 gap-3 rounded-lg border bg-card p-3">
                  <Field label="Clínica" value={selected.destino} />
                  <Field label="Ventana" value={ventanaTexto(selected.ventana)} />
                  <Field label="Bultos" value={`${selected.bultos}`} />
                  <Field label="Ubicación" value={selected.ubicacion || 'Sin ubicar'} />
                  <Field label="Fecha compromiso" value={selected.committed_due_date ? fechaLab(selected.committed_due_date) : '—'} />
                  <Field label="Ruta" value={selected.route ? `${selected.route.code} · ${selected.route.courier}` : '—'} />
                </dl>
                <div className="rounded-lg border p-3">
                  <p className="text-xs font-semibold text-foreground">Listo para salir</p>
                  <div className="mt-2 space-y-2">
                    <Requisito ok={selected.liberacion_tecnica} label="Liberado por Calidad" />
                    <Requisito ok={selected.readiness.empacado} label="Empaque sellado" />
                    <Requisito ok={selected.readiness.ubicado} label="Ubicado en almacén de salida" />
                    <Requisito ok={selected.readiness.ventana} label="Ventana de entrega confirmada" />
                    {selected.readiness.devolucion_bloqueada > 0 && (
                      <Requisito ok={false} label={selected.readiness.devolucion_estado === 'retenido' ? 'Devolución retenida por Calidad' : 'Devolución en revisión de Calidad'} />
                    )}
                  </div>
                </div>
                <div className="rounded-lg border p-3">
                  <p className="text-xs font-semibold text-foreground">Trabajos</p>
                  <ul className="mt-1.5 space-y-1.5 text-xs">
                    {selected.units.map((u) => (
                      <li key={u.unit_id} className="flex flex-wrap justify-between gap-x-2 gap-y-0.5"><span className="font-mono">{u.unit_code}</span><span className="min-w-0 break-words text-muted-foreground">{u.work_name} · {u.station_label}</span></li>
                    ))}
                  </ul>
                </div>
                <ResguardoAviso resguardo={selected.resguardo} className="px-2.5 py-2 text-xs" />
                {selected.bloqueo && (
                  <p className="flex items-start gap-1.5 rounded-md border border-red-200 bg-red-50 px-2.5 py-2 text-xs text-red-700">
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" /> <span className="min-w-0 break-words">{selected.bloqueo}</span>
                  </p>
                )}
              </div>
              <PiePanel>
                {puedeVerOrden && selected.folios.map((folio) => (
                  <Button key={folio} type="button" variant="outline" className="h-9 gap-1.5" onClick={() => verOrden(folio)} data-testid="centro-ver-orden" data-folio={folio}>
                    <ExternalLink className="h-4 w-4" aria-hidden="true" /> {selected.folios.length > 1 ? `Ver orden ${folio}` : 'Ver orden'}
                  </Button>
                ))}
                {destino ? (
                  <Button className="h-9 gap-1.5" onClick={ir} data-testid="centro-ir">
                    Ir a {destino.texto} <ArrowRight className="h-4 w-4" />
                  </Button>
                ) : (
                  <Button disabled className="h-9 gap-1.5">Esperando liberación de Calidad</Button>
                )}
              </PiePanel>
            </Cajon>
          )}
        </>
      )}
    </VistaApi>
  );
};

export default Tablero;
