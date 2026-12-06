import { CircleDot, Clock, FileText, RotateCcw, Flag, Check, Loader2, ArrowLeft, ArrowRight, Play, ExternalLink, MoreHorizontal } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { fmtHours, fmtDays, fmtMin, stationLabel, eventoDeUnidad } from '@/lib/flow';
import { useSession } from '@/lib/session';
import { ESTADO_RESERVA, TIPO_REGRESO, cantidad, fechaHora } from '@/components/produccion/rutas/constantes';
import { accionPrincipal, movimientosUnidad, puedeIniciar, puedeRegresar } from './accionesUnidad';
import { eficienciaUPMedida } from '@/lib/eficienciaFlujo';
import { PLAZOS } from '@/data/flow';
import { useApiQuery } from '@/lib/useApi';
import { describeError } from '@/lib/api';
import { cn } from '@/lib/utils';
import { Metric, TONE } from './shared';
import ContenidoProductivoUnidad from './ContenidoProductivoUnidad';
import { fechaHora as fechaHoraLab } from '@/lib/fechas';

// Contenido del detalle de una Unidad de Producción (SPEC-PRODUCCION RP-14), compartido por el panel amplio (UnitTimelineSheet) y
// la página completa de la UP (PaginaUnidad, Paneles Fase 5, David 2026-12-05): mismas secciones, mismos datos y mismas acciones.
// Datos: eventos, contenido y detalle de la unidad (/produccion/unidades/:id/…). Sin fórmulas (D-P7).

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

const fmtDue = (ts) => (ts == null ? '—' : fechaHoraLab(ts, { tabla: true }));

const ESTADO_RETRABAJO = { pendiente: 'Pendiente', en_proceso: 'En proceso', completado: 'Completado', cancelado: 'Cancelado con su orden' };

export const Seccion = ({ titulo, extra, children, className }) => (
  <section className={cn('border-b px-5 py-4', className)}>
    <div className="mb-2.5 flex items-baseline justify-between gap-3">
      <h3 className="text-[13px] font-semibold text-muted-foreground">{titulo}</h3>
      {extra}
    </div>
    {children}
  </section>
);

// Lee del servidor lo que muestra el detalle (solo mientras `activo`) y deriva la ruta, la línea de tiempo y los tiempos.
export function useDatosUnidad(unit, activo) {
  const eventos = useApiQuery(activo && unit?.uuid ? `/produccion/unidades/${unit.uuid}/eventos` : null, { keepPrevious: false });
  const contenido = useApiQuery(activo && unit?.uuid ? `/produccion/unidades/${unit.uuid}/contenido` : null, { keepPrevious: false });
  const detalle = useApiQuery(activo && unit?.uuid ? `/produccion/unidades/${unit.uuid}/detalle` : null, { keepPrevious: false });
  if (!unit) return { eventos, contenido, detalle, recargar: () => {}, route: [], timeline: [], totalProcess: 0, last: undefined, nPasos: 0 };
  const route = (unit.nodes || []).map((n) => ({ id: n.ordinal, label: `${n.label} · ${stationLabel(n.station_code)}`, done: n.ordinal < unit.nodeOrdinal || unit.delivered, current: n.ordinal === unit.nodeOrdinal && !unit.delivered }));
  const timeline = (eventos.data?.items || []).map((e) => eventoDeUnidad(e, unit.id));
  // Duración real en estación: de la entrada a la salida siguiente.
  for (let i = 0; i < timeline.length; i += 1) {
    if (timeline[i].type !== 'Completed') continue;
    const entrada = [...timeline.slice(0, i)].reverse().find((e) => e.type === 'Assigned');
    if (entrada) timeline[i].durationMin = Math.round((timeline[i].ts - entrada.ts) / 60000);
  }
  const totalProcess = timeline.filter((e) => e.type === 'Completed').reduce((a, e) => a + (e.durationMin || 0), 0);
  const recargar = () => { contenido.reload(); eventos.reload(); detalle.reload(); };
  return { eventos, contenido, detalle, recargar, route, timeline, totalProcess, last: timeline[timeline.length - 1], nPasos: unit.nodesTotal ?? route.length };
}

export const SeccionDondeVa = ({ unit, datos }) => {
  const { route, nPasos } = datos;
  return (
    <Seccion titulo="Dónde va">
      <ol className="flex flex-wrap items-center gap-1">
        {route.map((s, i) => (
          <li key={s.id} className="flex items-center gap-1">
            <span title={s.label}
              className={cn('flex h-6 w-6 items-center justify-center rounded-full border text-xs font-semibold',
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
        <div><dt className="text-xs text-muted-foreground">Estación actual</dt>
          <dd className="font-medium">{stationLabel(unit.station)}{unit.nodeOrdinal && nPasos ? ` · paso ${unit.nodeOrdinal} de ${nPasos}` : ''}</dd></div>
        <div><dt className="text-xs text-muted-foreground">Fecha compromiso</dt><dd className="font-medium">{fmtDue(unit.dueTs)}</dd></div>
        <div><dt className="text-xs text-muted-foreground">{unit.delivered ? 'Entregada' : 'Entrega estimada'}</dt>
          <dd className={cn('font-medium', unit.bufferH < 0 && 'text-orange-700')}>{fmtDue(unit.etaTs)}</dd></div>
      </dl>
    </Seccion>
  );
};

// Lo que pide la orden para la estación actual (con su estado de lectura).
export const SeccionContenido = ({ datos }) => {
  const { contenido } = datos;
  return (
    <>
      {contenido.loading && <p className="border-b px-5 py-3 text-xs" role="status">Leyendo contenido vigente para la estación…</p>}
      {contenido.error && <p className="border-b px-5 py-3 text-xs text-destructive" role="alert">{describeError(contenido.error)}</p>}
      <ContenidoProductivoUnidad contenido={contenido.data} />
    </>
  );
};

export const SeccionTiempos = ({ unit, datos }) => {
  const d = datos.detalle.data;
  const pasosHechos = (d?.nodes ?? []).filter((n) => n.estado !== 'pendiente');
  const eficiencia = eficienciaUPMedida(unit.eficiencia);
  const umbral = PLAZOS.umbralRiesgoH ?? null;
  return (
    <Seccion titulo="Tiempos">
      <div className="grid grid-cols-3 gap-3">
        <Metric label="Tiempo de ciclo" value={fmtDays(unit.leadTimeDays)} />
        <Metric label="Espera" value={fmtHours(unit.waitingHours)} tone={unit.waitingHours >= 3 ? 'amber' : undefined} />
        <Metric label="Edad en el flujo" value={fmtDays(unit.flowAgeDays)} />
        {eficiencia != null
          ? <Metric label="Eficiencia" value={`${eficiencia}%`} />
          : <Metric label="Eficiencia (est.)" value={unit.flowEfficiency == null ? '—' : `${unit.flowEfficiency}%`} />}
        <Metric label="Margen para entregar" value={unit.bufferH == null ? '—' : `${unit.bufferH < 0 ? '−' : ''}${fmtHours(Math.abs(unit.bufferH))}`}
          tone={unit.bufferH == null ? undefined : unit.bufferH < 0 ? 'orange' : umbral == null ? undefined : unit.bufferH < umbral ? 'amber' : 'emerald'} />
        <Metric label="Retrabajos" value={unit.retrabajos} tone={unit.retrabajos ? 'amber' : undefined} />
      </div>
      {pasosHechos.length > 0 && (
        <ul className="mt-3 divide-y rounded-lg border text-[12px]" aria-label="Tiempo por paso">
          {pasosHechos.map((n) => {
            const sobre = n.real_minutes != null && n.estimated_minutes != null && n.real_minutes > n.estimated_minutes;
            return (
              <li key={n.ordinal} className="flex items-center gap-2 px-3 py-1.5">
                <span className="w-5 shrink-0 font-mono text-xs text-muted-foreground">{n.ordinal}</span>
                <span className="min-w-0 flex-1 truncate">{n.label} <span className="text-muted-foreground">· {n.station_label}</span></span>
                {n.estado === 'omitido' ? <span className="text-xs text-orange-700">Omitido</span> : (
                  <span className={cn('shrink-0 font-mono text-xs', sobre ? 'text-orange-700' : 'text-muted-foreground')}>
                    {n.real_minutes == null ? 'en curso' : fmtMin(n.real_minutes)}{n.estimated_minutes != null ? ` / ${fmtMin(n.estimated_minutes)} est.` : ''}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Seccion>
  );
};

export const SeccionMateriales = ({ unit, datos, onOpenInventarios }) => {
  const { detalle } = datos;
  const d = detalle.data;
  const materiales = d?.materials ?? [];
  return (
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
  );
};

export const SeccionRegresos = ({ datos }) => {
  const { session } = useSession();
  const zona = session?.laboratory_timezone;
  const d = datos.detalle.data;
  const regresos = d?.regresos ?? [];
  const retrabajos = d?.retrabajos ?? [];
  return (
    <Seccion titulo="Regresos y retrabajos">
      {d && regresos.length === 0 && retrabajos.length === 0 && <p className="text-[12.5px] text-muted-foreground">Sin regresos ni retrabajos.</p>}
      <ul className="space-y-2">
        {regresos.map((rg) => (
          <li key={`r${rg.seq}`} className="rounded-md border border-blue-200 bg-blue-50/50 p-2.5 text-[12px]">
            <p className="font-medium text-blue-800">Regreso · {rg.from} → {rg.to}</p>
            <p className="mt-0.5 text-foreground/80">{TIPO_REGRESO[rg.return_type] ?? rg.return_type}{rg.cause ? `: ${rg.cause}` : ''}</p>
            <p className="mt-0.5 text-xs text-muted-foreground">{fechaHora(rg.at, zona)} · {rg.actor}</p>
          </li>
        ))}
        {retrabajos.map((rt) => (
          <li key={rt.code} className="rounded-md border border-orange-200 bg-orange-50/50 p-2.5 text-[12px]">
            <p className="flex items-center justify-between gap-2 font-medium text-orange-800">
              <span>Retrabajo {rt.code} · {rt.station_label}</span><span>{ESTADO_RETRABAJO[rt.status] ?? rt.status}</span>
            </p>
            <p className="mt-0.5 text-foreground/80">{rt.reason}</p>
            <p className="mt-0.5 text-xs text-muted-foreground">{fechaHora(rt.created_at, zona)}{rt.completed_at ? ` · completado ${fechaHora(rt.completed_at, zona)}` : ''}</p>
          </li>
        ))}
      </ul>
    </Seccion>
  );
};

export const SeccionLineaTiempo = ({ datos, className = 'border-b-0' }) => {
  const { eventos, timeline, totalProcess, last } = datos;
  return (
    <Seccion className={className} titulo={`Línea de tiempo · ${timeline.length} eventos`}
      extra={<span className="text-xs text-muted-foreground">Tiempo en estaciones: <span className="font-mono text-foreground">{fmtMin(totalProcess)}</span></span>}>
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
                <p className="inline-flex items-center gap-1 font-mono text-xs text-muted-foreground"><Clock className="h-3 w-3" /> {ev.hora}</p>
              </div>
              <div className="mt-0.5 flex flex-wrap gap-x-3 text-xs text-muted-foreground">
                <span>Usuario: <span className="text-foreground/80">{ev.user}</span></span>
                <span>Estación: <span className="text-foreground/80">{ev.station}</span></span>
                {ev.durationMin != null && <span>Duración: <span className="font-mono text-foreground/80">{fmtMin(ev.durationMin)}</span></span>}
              </div>
              {ev.causa && <p className="mt-0.5 text-xs text-amber-800">Causa: {ev.causa}</p>}
              {ev.detail && !ev.causa && <p className="mt-0.5 text-xs text-muted-foreground">{ev.detail}</p>}
            </li>
          );
        })}
      </ol>
    </Seccion>
  );
};

// Acciones de la unidad, con las mismas reglas y permisos que la tarjeta del tablero (accionesUnidad.js): la principal (Completar
// estación, Entregar o Inspeccionar), Iniciar, Regresar y, en «⋯», Adelantar a… y Abrir inspección. `antes`: se llama justo antes de
// cada acción (el panel se cierra primero; la página no). Sin acciones para una unidad por incorporar o entregada.
export const AccionesUnidad = ({ unit, onComplete, onStart, onReturn, onMove, onDeliver, onInspect, antes, testIdPrefijo = 'up-accion' }) => {
  const { can } = useSession();
  if (!unit || unit.pendiente || unit.delivered) return null;
  const principal = accionPrincipal(unit, can, { onComplete, onDeliver, onInspect });
  const { posteriores, enCalidad } = movimientosUnidad(unit);
  const ejecutar = (fn) => () => { antes?.(); fn?.(unit); };
  const adelantar = can('produccion.supervisar') && posteriores.length > 0 && !enCalidad && !!onMove;
  const inspeccionar = can('calidad.inspeccionar') && enCalidad && !!onInspect;
  return (
    <>
      <Button size="sm" variant={principal.variant} className={cn('h-9 gap-1.5', principal.className)} disabled={principal.disabled}
        title={principal.title} data-testid={`${testIdPrefijo}-principal`} onClick={principal.run ? () => { antes?.(); principal.run(); } : undefined}>
        <principal.icon className="h-4 w-4" /> {principal.label}
      </Button>
      {puedeIniciar(unit, can) && onStart && (
        <Button size="sm" variant="outline" className="h-9 gap-1.5" data-testid={`${testIdPrefijo}-iniciar`} onClick={ejecutar(onStart)}><Play className="h-4 w-4" /> Iniciar</Button>
      )}
      {puedeRegresar(unit, can) && onReturn && (
        <Button size="sm" variant="outline" className="h-9 gap-1.5" data-testid={`${testIdPrefijo}-regresar`} onClick={ejecutar(onReturn)}><ArrowLeft className="h-4 w-4" /> Regresar a estación…</Button>
      )}
      {(adelantar || inspeccionar) && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button size="icon" variant="outline" className="h-9 w-9" aria-label={`Más acciones para ${unit.id}`} data-testid={`${testIdPrefijo}-mas`}><MoreHorizontal className="h-4 w-4" /></Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-60">
            <DropdownMenuLabel className="text-xs font-medium text-muted-foreground">{unit.id} · paso {unit.nodeOrdinal}/{unit.nodesTotal}</DropdownMenuLabel>
            {adelantar && (
              <DropdownMenuSub>
                <DropdownMenuSubTrigger><ArrowRight className="h-4 w-4" /> Adelantar a…</DropdownMenuSubTrigger>
                <DropdownMenuSubContent className="w-56">
                  {posteriores.map((n) => (
                    <DropdownMenuItem key={n.ordinal} onSelect={() => { antes?.(); onMove(unit, n); }}>
                      {n.ordinal}. {n.label} · {stationLabel(n.station_code)}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuSubContent>
              </DropdownMenuSub>
            )}
            {inspeccionar && <DropdownMenuItem onSelect={ejecutar(onInspect)}>Abrir inspección</DropdownMenuItem>}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </>
  );
};
