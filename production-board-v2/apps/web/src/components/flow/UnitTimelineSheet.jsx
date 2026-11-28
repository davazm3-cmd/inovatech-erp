import { CircleDot, Clock, Stethoscope, FileText, RotateCcw, Flag, Check, Loader2 } from 'lucide-react';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { fmtHours, fmtDays, fmtMin, fmtMXN, stationLabel, eventoDeUnidad } from '@/lib/flow';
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

// Línea de tiempo de una Unidad de Producción: cada evento con fecha/hora,
// usuario, estación y duración. Es la bitácora de eventos del dominio.
// `onOpenOrder(unit)`: abre la orden de la unidad (D-P6, SPEC-PRODUCCION RP-14); sin él, el folio se muestra sin enlace.
const UnitTimelineSheet = ({ unit, open, onOpenChange, onOpenOrder }) => {
  // Eventos reales de la UP (servidor); se vuelven a leer cada vez que se abre.
  const eventos = useApiQuery(open && unit?.uuid ? `/produccion/unidades/${unit.uuid}/eventos` : null, { keepPrevious: false });
  const contenido = useApiQuery(open && unit?.uuid ? `/produccion/unidades/${unit.uuid}/contenido` : null, { keepPrevious: false });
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

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="flex w-full flex-col gap-0 p-0 sm:max-w-xl">
        <SheetHeader className="border-b px-5 py-4 text-left">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <SheetTitle className="flex items-center gap-2 font-mono text-base font-bold">
                {unit.id}
                <SlaChip sla={unit.sla} />
              </SheetTitle>
              <SheetDescription className="mt-0.5 text-[12px]">
                {unit.tipo}{unit.detalle ? ` · ${unit.detalle}` : ''} · {onOpenOrder && unit.orderId ? (
                  <button type="button" onClick={() => onOpenOrder(unit)} data-testid="abrir-orden-desde-unidad" className="font-medium text-primary underline-offset-2 hover:underline">
                    Orden <span className="font-mono">{unit.orderCode}</span> ›
                  </button>
                ) : <>Orden <span className="font-mono">{unit.orderCode}</span></>}
              </SheetDescription>
            </div>
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
            <span className="inline-flex items-center gap-1"><Stethoscope className="h-3 w-3" /> {unit.dentista}</span>
            <span>Paciente: <span className="text-foreground">{unit.paciente}</span></span>
            {unit.monto != null && <span>Monto UP: <span className="font-mono text-foreground">{fmtMXN(unit.monto)}</span></span>}
          </div>
          <button type="button" className="mt-2 self-start text-xs font-medium text-primary underline" onClick={()=>{contenido.reload();eventos.reload();}}>
            Actualizar contenido y eventos
          </button>
        </SheetHeader>

        <div className="min-h-0 flex-1 overflow-y-auto">
          {/* Ruta */}
          <div className="border-b px-5 py-3">
            <p className="text-[10px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">Ruta</p>
            <ol className="mt-2 flex items-center gap-1">
              {route.map((s, i) => (
                <li key={s.id} className="flex items-center gap-1">
                  <span
                    title={s.label}
                    className={cn(
                      'flex h-6 w-6 items-center justify-center rounded-full border text-[10px] font-semibold',
                      s.done && 'border-emerald-300 bg-emerald-50 text-emerald-700',
                      s.current && 'border-primary bg-primary text-primary-foreground ring-2 ring-primary/20',
                      !s.done && !s.current && 'border-border bg-card text-muted-foreground',
                    )}
                  >
                    {s.done ? <Check className="h-3 w-3" /> : i + 1}
                  </span>
                  {i < route.length - 1 && <span className={cn('h-px w-3 sm:w-5', s.done ? 'bg-emerald-300' : 'bg-border')} />}
                </li>
              ))}
            </ol>
            <p className="mt-1.5 text-[11px] text-muted-foreground">
              Estación actual: <span className="font-medium text-foreground">{stationLabel(unit.station)}</span> · {unit.routeCode ? `ruta ${unit.routeCode} v${unit.routeVersion}` : 'ruta por asignar'}
              {' · '}Fecha compromiso: <span className="font-medium text-foreground">{fmtDue(unit.dueTs)}</span>
              {' · '}{unit.delivered ? 'Entregada' : 'ETA estimada'}: <span className={cn('font-medium', unit.bufferH < 0 ? 'text-red-700' : 'text-foreground')}>{fmtDue(unit.etaTs)}</span>
            </p>
          </div>

          {contenido.loading&&<p className="border-b px-5 py-3 text-xs" role="status">Leyendo contenido vigente para la estación…</p>}
          {contenido.error&&<p className="border-b px-5 py-3 text-xs text-destructive" role="alert">{describeError(contenido.error)}</p>}
          <ContenidoProductivoUnidad contenido={contenido.data}/>

          {/* Métricas de flujo */}
          <div className="grid grid-cols-3 gap-3 border-b px-5 py-3 sm:grid-cols-6">
            <Metric label="T. Ciclo" value={fmtDays(unit.leadTimeDays)} />
            <Metric label="Espera" value={fmtHours(unit.waitingHours)} tone={unit.waitingHours >= 3 ? 'amber' : undefined} />
            <Metric label="Edad flujo" value={fmtDays(unit.flowAgeDays)} />
            {eficienciaUPMedida(unit.eficiencia) != null ? (
              <Metric label="Eficiencia (medida)" value={`${eficienciaUPMedida(unit.eficiencia)}%`}
                title="Medida con sus eventos: Σ (salida − inicio) de sus visitas ÷ ciclo (entrega − incorporación)" />
            ) : (
              <Metric label="Eficiencia (est.)" value={unit.flowEfficiency == null ? '— (sin jornada configurada)' : `${unit.flowEfficiency}% est.`}
                title="Estimación, no medición: minutos estándar de los pasos hechos ÷ tiempo de ciclo en horas laborables (jornada configurada). Se mide cuando la UP se entrega con «Iniciar» en todas sus visitas." />
            )}
            <Metric label="Buffer Disponible" value={unit.bufferH == null ? '—' : `${unit.bufferH < 0 ? '−' : ''}${fmtHours(Math.abs(unit.bufferH))}`} tone={unit.bufferH == null ? undefined : unit.bufferH < 0 ? 'red' : umbral == null ? undefined : unit.bufferH < umbral ? 'amber' : 'emerald'} />
            <Metric label="Retrabajos" value={unit.retrabajos} tone={unit.retrabajos ? 'amber' : undefined} />
          </div>

          {/* Línea de tiempo */}
          <div className="px-5 py-4">
            <div className="flex items-center justify-between">
              <p className="text-[10px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">Línea de tiempo · {timeline.length} eventos</p>
              <p className="text-[10px] text-muted-foreground">Tiempo en estaciones (entrada → salida): <span className="font-mono text-foreground">{fmtMin(totalProcess)}</span></p>
            </div>
            {eventos.loading && !timeline.length && <p className="mt-3 flex items-center gap-1.5 text-xs text-muted-foreground"><Loader2 className="h-3.5 w-3.5 animate-spin" /> Cargando eventos…</p>}
            {eventos.error && <p className="mt-3 text-xs text-destructive">{describeError(eventos.error)}</p>}
            <ol className="relative mt-3 space-y-0 border-l border-border pl-5">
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
                      <p className="inline-flex items-center gap-1 font-mono text-[10px] text-muted-foreground" title="Fecha y hora"><Clock className="h-3 w-3" /> {ev.hora}</p>
                    </div>
                    <div className="mt-0.5 flex flex-wrap gap-x-3 text-[11px] text-muted-foreground">
                      <span>Usuario: <span className="text-foreground/80">{ev.user}</span></span>
                      <span>Estación: <span className="text-foreground/80">{ev.station}</span></span>
                      {ev.durationMin != null && <span>Duración: <span className="font-mono text-foreground/80">{fmtMin(ev.durationMin)}</span></span>}
                    </div>
                    {ev.causa && (
                      <p className="mt-0.5 text-[11px] text-amber-800">Causa: {ev.causa}</p>
                    )}
                    {ev.detail && !ev.causa && (
                      <p className="mt-0.5 text-[11px] text-muted-foreground">{ev.detail}</p>
                    )}
                  </li>
                );
              })}
            </ol>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
};

export default UnitTimelineSheet;
