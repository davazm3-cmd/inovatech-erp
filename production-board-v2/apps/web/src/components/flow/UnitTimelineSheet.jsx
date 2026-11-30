import { CircleDot, Clock, Stethoscope, FileText, RotateCcw, Flag, Check, Loader2, ArrowLeft, Play, ExternalLink } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { fmtHours, fmtDays, fmtMin, stationLabel, eventoDeUnidad } from '@/lib/flow';
import { useSession } from '@/lib/session';
import { SpecialtyBadge } from '@/components/shared/SpecialtyBadge';
import { ESTADO_RESERVA, TIPO_REGRESO, cantidad, fechaHora } from '@/components/produccion/rutas/constantes';
import { accionPrincipal, puedeIniciar, puedeRegresar } from './accionesUnidad';
import { eficienciaUPMedida } from '@/lib/eficienciaFlujo';
import { PLAZOS } from '@/data/flow';
import { useApiQuery } from '@/lib/useApi';
import { describeError } from '@/lib/api';
import { cn } from '@/lib/utils';
import { SlaChip, Metric, TONE } from './shared';
import ContenidoProductivoUnidad from './ContenidoProductivoUnidad';

const EVENT_TONE = (type) => {
  if (type === 'Delivered' || type === 'QualityReleased') return 'emerald';
  if (type === 'ReworkRequested') return 'amber';
  if (type === 'ReturnedToStation') return 'amber';
  if (type === 'QualityRejected' || type === 'NonConformityRegistered') return 'red';
  if (type === 'EvidenceAttached' || type === 'QualityReview') return 'violet';
  if (type.startsWith('Assigned')) return 'sky';
  if (type === 'Started') return 'sky';
  if (type.endsWith('Completed') || type === 'ReadyForDelivery') return 'violet';
  return 'slate';
};

const fmtDue = (ts) =>
  ts == null ? '—' : new Date(ts).toLocaleString('es-MX', { weekday: 'short', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });

const ESTADO_RETRABAJO = { pendiente: 'Pendiente', en_proceso: 'En proceso', completado: 'Completado', cancelado: 'Cancelado con su orden' };
const Seccion = ({ titulo, extra, children, className }) => (
  <section className={cn('border-b px-5 py-4', className)}>
    <div className="mb-2.5 flex items-baseline justify-between gap-3">
      <h3 className="text-[13px] font-semibold text-muted-foreground">{titulo}</h3>
      {extra}
    </div>
    {children}
  </section>
);

// Detalle de la Unidad de Producción (SPEC-PRODUCCION RP-14; absorbe Detalle de partida, D-P6): dónde va, lo que pide la orden
// para la estación, tiempos, materiales, regresos y retrabajos y la línea de tiempo, con las acciones de la tarjeta.
// Datos: eventos, contenido y detalle de la unidad (/produccion/unidades/:id/detalle, D-P12 corregida). Sin fórmulas (D-P7).
// `onOpenOrder(unit)`: abre la orden de la unidad (D-P6); sin él, el folio se muestra sin enlace. Las acciones cierran el panel
// y llaman a los mismos manejadores que la tarjeta.
const UnitTimelineSheet = ({ unit, open, onOpenChange, onOpenOrder, onComplete, onStart, onReturn, onDeliver, onInspect, onOpenInventarios }) => {
  const { can, session } = useSession();
  const zona = session?.laboratory_timezone;
  // Eventos reales de la UP (servidor); se vuelven a leer cada vez que se abre.
  const eventos = useApiQuery(open && unit?.uuid ? `/produccion/unidades/${unit.uuid}/eventos` : null, { keepPrevious: false });
  const contenido = useApiQuery(open && unit?.uuid ? `/produccion/unidades/${unit.uuid}/contenido` : null, { keepPrevious: false });
  const detalle = useApiQuery(open && unit?.uuid ? `/produccion/unidades/${unit.uuid}/detalle` : null, { keepPrevious: false });
  if (!unit) return null;
  const route = (unit.nodes || []).map((n) => ({ id: n.ordinal, label: `${n.label} · ${stationLabel(n.station_code)}`, done: n.ordinal < unit.nodeOrdinal || unit.delivered, current: n.ordinal === unit.nodeOrdinal && !unit.delivered }));
  const timeline = (eventos.data?.items || []).map((e) => eventoDeUnidad(e, unit.id));
  // Duración real en estación: de la entrada a la salida siguiente.
  for (let i = 0; i < timeline.length; i += 1) {
    if (timeline[i].type !== 'Completed') continue;
    const entrada = [...timeline.slice(0, i)].reverse().find((e) => e.type === 'Assigned');
    if (entrada) timeline[i].durationMin = Math.round((timeline[i].ts - entrada.ts) / 60000);
  }
  const last = timeline[timeline.length - 1];
  const totalProcess = timeline.filter((e) => e.type === 'Completed').reduce((a, e) => a + (e.durationMin || 0), 0);
  const umbral = PLAZOS.umbralRiesgoH ?? null;
  const d = detalle.data;
  const pasosHechos = (d?.nodes ?? []).filter((n) => n.estado !== 'pendiente');
  const regresos = d?.regresos ?? [];
  const retrabajos = d?.retrabajos ?? [];
  const materiales = d?.materials ?? [];
  const eficiencia = eficienciaUPMedida(unit.eficiencia);
  const principal = accionPrincipal(unit, can, { onComplete, onDeliver, onInspect });
  const cerrarY = (fn) => () => { onOpenChange?.(false); fn?.(unit); };
  const nPasos = unit.nodesTotal ?? route.length;

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="flex w-full flex-col gap-0 p-0 sm:max-w-xl">
        <SheetHeader className="border-b px-5 py-4 text-left">
          <SheetTitle className="flex flex-wrap items-center gap-2 font-mono text-base font-bold">
            {unit.id}
            <SpecialtyBadge category={unit.category} />
            <SlaChip sla={unit.sla} />
          </SheetTitle>
          <p className="mt-1 text-[15px] font-semibold leading-snug">{unit.tipo}{unit.detalle ? <span className="font-normal text-muted-foreground"> · {unit.detalle}</span> : null}</p>
          <SheetDescription className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-[12.5px]">
            <span className="text-foreground/80">{unit.paciente}</span>
            <span aria-hidden="true">·</span>
            <span className="inline-flex items-center gap-1"><Stethoscope className="h-3 w-3" /> {unit.dentista}</span>
            <span aria-hidden="true">·</span>
            {onOpenOrder && unit.orderId ? (
              <button type="button" onClick={() => onOpenOrder(unit)} data-testid="abrir-orden-desde-unidad" className="font-medium text-primary underline-offset-2 hover:underline">
                Orden <span className="font-mono">{unit.orderCode}</span> ›
              </button>
            ) : <span>Orden <span className="font-mono">{unit.orderCode}</span></span>}
          </SheetDescription>
          <button type="button" className="mt-2 self-start text-xs font-medium text-primary underline" onClick={() => { contenido.reload(); eventos.reload(); detalle.reload(); }}>
            Actualizar contenido y eventos
          </button>
        </SheetHeader>

        <div className="min-h-0 flex-1 overflow-y-auto">
          <Seccion titulo="Dónde va">
            <ol className="flex flex-wrap items-center gap-1">
              {route.map((s, i) => (
                <li key={s.id} className="flex items-center gap-1">
                  <span title={s.label}
                    className={cn('flex h-6 w-6 items-center justify-center rounded-full border text-[10px] font-semibold',
                      s.done && 'border-emerald-300 bg-emerald-50 text-emerald-700',
                      s.current && 'border-primary bg-primary text-primary-foreground ring-2 ring-primary/20',
                      !s.done && !s.current && 'border-border bg-card text-muted-foreground')}>
                    {s.done ? <Check className="h-3 w-3" /> : i + 1}
                  </span>
                  {i < route.length - 1 && <span className={cn('h-px w-3 sm:w-4', s.done ? 'bg-emerald-300' : 'bg-border')} />}
                </li>
              ))}
            </ol>
            <dl className="mt-3 grid grid-cols-3 gap-3 text-[12.5px]">
              <div><dt className="text-[11px] text-muted-foreground">Estación actual</dt>
                <dd className="font-medium">{stationLabel(unit.station)}{unit.nodeOrdinal && nPasos ? ` · paso ${unit.nodeOrdinal} de ${nPasos}` : ''}</dd></div>
              <div><dt className="text-[11px] text-muted-foreground">Fecha compromiso</dt><dd className="font-medium">{fmtDue(unit.dueTs)}</dd></div>
              <div><dt className="text-[11px] text-muted-foreground">{unit.delivered ? 'Entregada' : 'Entrega estimada'}</dt>
                <dd className={cn('font-medium', unit.bufferH < 0 && 'text-red-700')}>{fmtDue(unit.etaTs)}</dd></div>
            </dl>
          </Seccion>

          {contenido.loading && <p className="border-b px-5 py-3 text-xs" role="status">Leyendo contenido vigente para la estación…</p>}
          {contenido.error && <p className="border-b px-5 py-3 text-xs text-destructive" role="alert">{describeError(contenido.error)}</p>}
          <ContenidoProductivoUnidad contenido={contenido.data} />

          <Seccion titulo="Tiempos">
            <div className="grid grid-cols-3 gap-3">
              <Metric label="Tiempo de ciclo" value={fmtDays(unit.leadTimeDays)} />
              <Metric label="Espera" value={fmtHours(unit.waitingHours)} tone={unit.waitingHours >= 3 ? 'amber' : undefined} />
              <Metric label="Edad en el flujo" value={fmtDays(unit.flowAgeDays)} />
              {eficiencia != null
                ? <Metric label="Eficiencia" value={`${eficiencia}%`} />
                : <Metric label="Eficiencia (est.)" value={unit.flowEfficiency == null ? '—' : `${unit.flowEfficiency}%`} />}
              <Metric label="Margen para entregar" value={unit.bufferH == null ? '—' : `${unit.bufferH < 0 ? '−' : ''}${fmtHours(Math.abs(unit.bufferH))}`}
                tone={unit.bufferH == null ? undefined : unit.bufferH < 0 ? 'red' : umbral == null ? undefined : unit.bufferH < umbral ? 'amber' : 'emerald'} />
              <Metric label="Retrabajos" value={unit.retrabajos} tone={unit.retrabajos ? 'amber' : undefined} />
            </div>
            {pasosHechos.length > 0 && (
              <ul className="mt-3 divide-y rounded-lg border text-[12px]" aria-label="Tiempo por paso">
                {pasosHechos.map((n) => {
                  const sobre = n.real_minutes != null && n.estimated_minutes != null && n.real_minutes > n.estimated_minutes;
                  return (
                    <li key={n.ordinal} className="flex items-center gap-2 px-3 py-1.5">
                      <span className="w-5 shrink-0 font-mono text-[11px] text-muted-foreground">{n.ordinal}</span>
                      <span className="min-w-0 flex-1 truncate">{n.label} <span className="text-muted-foreground">· {n.station_label}</span></span>
                      {n.estado === 'omitido' ? <span className="text-[11px] text-orange-700">Omitido</span> : (
                        <span className={cn('shrink-0 font-mono text-[11px]', sobre ? 'text-red-700' : 'text-muted-foreground')}>
                          {n.real_minutes == null ? 'en curso' : fmtMin(n.real_minutes)}{n.estimated_minutes != null ? ` / ${fmtMin(n.estimated_minutes)} est.` : ''}
                        </span>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </Seccion>

          <Seccion titulo="Materiales" extra={onOpenInventarios && materiales.length > 0 && (
            <button type="button" className="inline-flex items-center gap-1 text-[12px] font-medium text-primary hover:underline" onClick={() => onOpenInventarios({ q: unit.id })}>
              <ExternalLink className="h-3.5 w-3.5" /> Ver en Inventarios
            </button>
          )}>
            {detalle.loading && !d && <p className="text-xs text-muted-foreground" role="status">Cargando…</p>}
            {detalle.error && <p className="text-xs text-destructive" role="alert">{describeError(detalle.error)}</p>}
            {d && (materiales.length === 0 ? <p className="text-[12.5px] text-muted-foreground">Esta unidad no lleva material de receta ni reservas.</p> : (
              <ul className="divide-y text-[13px]">
                {materiales.map((m) => (
                  <li key={m.sku_code} className="flex items-center gap-3 py-2">
                    <span className="min-w-0 flex-1 truncate">{m.sku_name}</span>
                    <span className="shrink-0 font-mono text-[12px]">{cantidad(m.fulfilled ?? 0)} / {cantidad(m.required ?? m.reserved)} {m.unit}</span>
                    <span className={cn('w-20 shrink-0 text-right text-[12px]', m.reservation_status === 'faltante' ? 'font-medium text-red-700' : 'text-muted-foreground')}>
                      {m.reservation_status ? ESTADO_RESERVA[m.reservation_status] ?? m.reservation_status : 'Sin reserva'}
                    </span>
                  </li>
                ))}
              </ul>
            ))}
          </Seccion>

          <Seccion titulo="Regresos y retrabajos">
            {d && regresos.length === 0 && retrabajos.length === 0 && <p className="text-[12.5px] text-muted-foreground">Sin regresos ni retrabajos.</p>}
            <ul className="space-y-2">
              {regresos.map((rg) => (
                <li key={`r${rg.seq}`} className="rounded-md border border-blue-200 bg-blue-50/50 p-2.5 text-[12px]">
                  <p className="font-medium text-blue-800">Regreso · {rg.from} → {rg.to}</p>
                  <p className="mt-0.5 text-foreground/80">{TIPO_REGRESO[rg.return_type] ?? rg.return_type}{rg.cause ? `: ${rg.cause}` : ''}</p>
                  <p className="mt-0.5 text-[11px] text-muted-foreground">{fechaHora(rg.at, zona)} · {rg.actor}</p>
                </li>
              ))}
              {retrabajos.map((rt) => (
                <li key={rt.code} className="rounded-md border border-orange-200 bg-orange-50/50 p-2.5 text-[12px]">
                  <p className="flex items-center justify-between gap-2 font-medium text-orange-800">
                    <span>Retrabajo {rt.code} · {rt.station_label}</span><span>{ESTADO_RETRABAJO[rt.status] ?? rt.status}</span>
                  </p>
                  <p className="mt-0.5 text-foreground/80">{rt.reason}</p>
                  <p className="mt-0.5 text-[11px] text-muted-foreground">{fechaHora(rt.created_at, zona)}{rt.completed_at ? ` · completado ${fechaHora(rt.completed_at, zona)}` : ''}</p>
                </li>
              ))}
            </ul>
          </Seccion>

          <Seccion className="border-b-0" titulo={`Línea de tiempo · ${timeline.length} eventos`}
            extra={<span className="text-[11px] text-muted-foreground">Tiempo en estaciones: <span className="font-mono text-foreground">{fmtMin(totalProcess)}</span></span>}>
            {eventos.loading && !timeline.length && <p className="flex items-center gap-1.5 text-xs text-muted-foreground"><Loader2 className="h-3.5 w-3.5 animate-spin" /> Cargando eventos…</p>}
            {eventos.error && <p className="text-xs text-destructive">{describeError(eventos.error)}</p>}
            <ol className="relative space-y-0 border-l border-border pl-5">
              {timeline.map((ev) => {
                const tone = EVENT_TONE(ev.type);
                const isLast = ev.id === last?.id;
                const Icon = ev.type === 'ReworkRequested' || ev.type === 'ReturnedToStation' ? RotateCcw : ev.type === 'Delivered' ? Flag : ev.type.startsWith('Order') || ev.type.startsWith('ProductionUnit') ? FileText : CircleDot;
                return (
                  <li key={ev.id} className="relative pb-4 last:pb-0">
                    <span className={cn('absolute -left-[29px] top-0.5 flex h-4 w-4 items-center justify-center rounded-full border bg-card', TONE[tone].border, TONE[tone].text, isLast && 'ring-2 ring-primary/30')}>
                      <Icon className="h-2.5 w-2.5" />
                    </span>
                    <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                      <p className="text-[12px] font-semibold leading-tight">{ev.label}</p>
                      <p className="inline-flex items-center gap-1 font-mono text-[10px] text-muted-foreground"><Clock className="h-3 w-3" /> {ev.hora}</p>
                    </div>
                    <div className="mt-0.5 flex flex-wrap gap-x-3 text-[11px] text-muted-foreground">
                      <span>Usuario: <span className="text-foreground/80">{ev.user}</span></span>
                      <span>Estación: <span className="text-foreground/80">{ev.station}</span></span>
                      {ev.durationMin != null && <span>Duración: <span className="font-mono text-foreground/80">{fmtMin(ev.durationMin)}</span></span>}
                    </div>
                    {ev.causa && <p className="mt-0.5 text-[11px] text-amber-800">Causa: {ev.causa}</p>}
                    {ev.detail && !ev.causa && <p className="mt-0.5 text-[11px] text-muted-foreground">{ev.detail}</p>}
                  </li>
                );
              })}
            </ol>
          </Seccion>
        </div>

        {!unit.pendiente && !unit.delivered && (
          <div className="flex flex-wrap items-center gap-2 border-t bg-card px-5 py-3">
            <Button size="sm" variant={principal.variant} className={cn('h-9 gap-1.5', principal.className)} disabled={principal.disabled}
              title={principal.title} onClick={principal.run ? () => { onOpenChange?.(false); principal.run(); } : undefined}>
              <principal.icon className="h-4 w-4" /> {principal.label}
            </Button>
            {puedeIniciar(unit, can) && onStart && (
              <Button size="sm" variant="outline" className="h-9 gap-1.5" onClick={cerrarY(onStart)}><Play className="h-4 w-4" /> Iniciar</Button>
            )}
            {puedeRegresar(unit, can) && onReturn && (
              <Button size="sm" variant="outline" className="h-9 gap-1.5" onClick={cerrarY(onReturn)}><ArrowLeft className="h-4 w-4" /> Regresar a estación…</Button>
            )}
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
};

export default UnitTimelineSheet;
