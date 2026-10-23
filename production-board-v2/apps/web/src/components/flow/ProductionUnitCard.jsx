import {
  Stethoscope,
  MoreHorizontal,
  ArrowRight,
  ArrowLeft,
  Check,
  History,
  RotateCcw,
  ShieldCheck,
  Play,
  FileClock,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { PRIORITIES } from '@/lib/orderConfig';
import { fmtHours, fmtDays, fmtMin, stationLabel, UP_ESTADOS } from '@/lib/flow';
import { getWorkIcon } from '@/components/icons/WorkTypeIcons';
import { SpecialtyBadge } from '@/components/shared/SpecialtyBadge';
import { MaterialStatusChip } from '@/components/shared/MaterialStatusChip';
import { useSession } from '@/lib/session';
import { cn } from '@/lib/utils';
import { SlaChip, Metric, TONE } from './shared';

// Tarjeta de Unidad de Producción — la unidad que fluye. La Orden, el
// Paciente y el Dentista siguen visibles, pero como contexto; el centro es la
// UP y su comportamiento en el flujo (edad, espera, riesgo de entrega, retrabajo, evento).
const ProductionUnitCard = ({ unit, onComplete, onMove, onOpenTimeline, onReturn, onStart, onDeliver, onInspect }) => {
  const { can } = useSession();
  const operar = can('produccion.operar');
  const supervisar = can('produccion.supervisar');
  const inspeccionar = can('calidad.inspeccionar');
  // Movimientos posibles según la RUTA de la UP (no según todas las estaciones del tablero).
  const nodos = unit.nodes || [];
  const laterNodes = nodos.filter((n) => n.ordinal > (unit.nodeOrdinal ?? 0) + 1);
  const earlierNodes = nodos.filter((n) => n.ordinal < (unit.nodeOrdinal ?? 0));
  const enCalidad = unit.stationKind === 'calidad';
  const lista = unit.status === 'lista';
  // Paso de la ruta a la vista: una estación puede repetirse en la ruta (p. ej. cuatro «Ajuste»), y la columna sola no
  // dice en cuál va la UP. Las pendientes de incorporar aún no tienen paso; las entregadas ya terminaron la ruta.
  const paso = !unit.pendiente && !unit.delivered && unit.nodeOrdinal && unit.nodesTotal && unit.nodeLabel
    ? { n: unit.nodeOrdinal, total: unit.nodesTotal, label: unit.nodeLabel } : null;
  const priority = PRIORITIES[unit.priority] || PRIORITIES.normal;
  const WorkIcon = getWorkIcon(unit.order || { category: unit.category });
  const risk = unit.sla === 'en-riesgo';
  const breached = unit.sla === 'incumplido';
  const waitTone = unit.waitingHours >= 4 ? 'red' : unit.waitingHours >= 2 ? 'amber' : undefined;
  const principal = unit.delivered
    ? { label: 'Entregada', icon: Check, disabled: true, title: 'Unidad entregada: el tablero la muestra solo para consulta (Configuración › Reglas del tablero).' }
    : unit.pendiente
    ? { label: 'Por incorporar', icon: FileClock, disabled: true, title: 'La orden aún no se aprueba o incorpora a producción (Órdenes de trabajo).' }
    : lista
      ? { label: 'Entregar', icon: Check, run: () => onDeliver?.(unit), disabled: !(can('ordenes.gestionar', 'logistica.operar')), className: 'bg-emerald-600 hover:bg-emerald-700' }
      : enCalidad
        ? { label: unit.calidad?.paso === 'RECHAZADO' ? 'Rechazada · ver calidad' : inspeccionar ? 'Inspeccionar' : 'Ver inspección', icon: ShieldCheck, run: () => onInspect?.(unit), disabled: !can('calidad.leer', 'calidad.inspeccionar'), variant: inspeccionar ? undefined : 'secondary' }
        : { label: 'Completar estación', icon: ArrowRight, run: () => onComplete(unit), disabled: !operar };
  return (
    <article
      className={cn(
        'group rounded-xl border bg-card p-3 shadow-[0_1px_2px_rgba(15,23,42,0.05)] transition-all duration-200 hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-md',
        risk && 'border-l-[3px] border-l-amber-500',
        breached && 'border-l-[3px] border-l-red-600 bg-red-50/30',
      )}
      aria-label={`Unidad de Producción ${unit.id}`}
    >
      {/* Identidad operacional */}
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => onOpenTimeline?.(unit)}
              className="font-mono text-[13px] font-bold tracking-tight text-foreground hover:text-primary hover:underline"
              title="Abrir línea de tiempo"
            >
              {unit.id}
            </button>
            {unit.totalInOrder > 1 && (
              <span className="font-mono text-[10px] text-muted-foreground">{unit.indexInOrder}/{unit.totalInOrder}</span>
            )}
            <SpecialtyBadge category={unit.category} />
          </div>
          {/* Contexto comercial bajo el código de la UP (David, 2026-10-18): Paciente · Dentista · Orden */}
          <div className="mb-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-muted-foreground">
            <span className="truncate font-medium text-foreground/80">{unit.paciente}</span>
            <span className="inline-flex w-full items-center gap-1 truncate">
              <Stethoscope className="h-3 w-3 shrink-0" />
              <span className="truncate">{unit.dentista}</span>
              <span aria-hidden="true" className="mx-1">·</span>
              <span className="font-mono">{unit.orderCode}</span>
            </span>
          </div>
          <p className="flex items-center gap-1.5 text-[10px] uppercase tracking-[0.08em] text-muted-foreground">
            Unidad de Producción
            {unit.estadoCodigo && (
              <span className={cn('inline-flex items-center gap-1 rounded-full border px-1.5 py-px text-[10px] font-semibold normal-case tracking-normal', TONE[UP_ESTADOS[unit.estadoCodigo]?.tone || 'slate'].border, TONE[UP_ESTADOS[unit.estadoCodigo]?.tone || 'slate'].bg, TONE[UP_ESTADOS[unit.estadoCodigo]?.tone || 'slate'].text)}>
                {unit.estado}
              </span>
            )}
          </p>
          <h3 className="mt-1 truncate text-[13px] font-semibold leading-snug">{unit.tipo}</h3>
          {unit.detalle && <p className="truncate text-[11px] text-muted-foreground">{unit.detalle}</p>}
          {paso && (
            <p className="mt-1 flex items-center gap-1.5 text-[11px] text-foreground/80" title={`Paso ${paso.n} de ${paso.total} de su ruta: ${paso.label}`}>
              <span className="shrink-0 rounded border bg-muted/60 px-1 font-mono text-[10px] font-semibold">Paso {paso.n}/{paso.total}</span>
              <span className="truncate">{paso.label}</span>
            </p>
          )}
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1.5">
          <WorkIcon className="h-9 w-9 drop-shadow-sm" />
          <span className={cn('inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-[10px] font-medium', priority.chip)}>
            <span className={cn('h-1.5 w-1.5 rounded-full', priority.dot)} />
            {priority.label}
          </span>
        </div>
      </div>

      {/* Métricas de flujo */}
      <div className="mt-2.5 grid grid-cols-3 gap-x-2 gap-y-2 rounded-lg border bg-muted/40 px-2.5 py-2">
        <Metric label="T. Ciclo" value={fmtDays(unit.leadTimeDays)} title="Tiempo de ciclo · días desde el ingreso" />
        <Metric label="Espera" value={fmtHours(unit.waitingHours)} tone={waitTone} title="Tiempo de espera en la estación actual" />
        <Metric label="Edad flujo" value={fmtDays(unit.flowAgeDays)} title="Edad del flujo · tiempo total en el sistema" />
        <Metric label="Retrabajos" value={unit.retrabajos} tone={unit.reworkActivos > 0 ? 'amber' : undefined} title="Retrabajos registrados (activos y cerrados)" />
        <Metric label="Calidad" value={unit.calidad?.paso === 'APROBADO' ? 'Aprobada' : unit.calidad?.paso === 'RECHAZADO' ? 'Rechazada' : 'Pendiente'} mono={false} tone={unit.calidad?.paso === 'RECHAZADO' ? 'red' : unit.calidad?.paso === 'APROBADO' ? 'emerald' : undefined} title="Paso de calidad" />
        <Metric label="Capacidad" value={fmtMin(unit.capacidadConsumidaMin)} title="Capacidad consumida · minutos productivos acumulados" />
      </div>

      {/* Estado de compromiso + último evento */}
      <div className="mt-2 flex items-center justify-between gap-2">
        <SlaChip sla={unit.sla} />
        {unit.calidad?.materialsStatus && unit.calidad.materialsStatus !== 'sin-demanda' && <MaterialStatusChip estado={unit.calidad.materialsStatus} />}
      </div>
      {unit.ultimoEvento && (
        <button
          type="button"
          onClick={() => onOpenTimeline?.(unit)}
          className="mt-2 flex w-full items-center gap-1.5 rounded-md px-1 py-0.5 text-left text-[11px] text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        >
          <History className="h-3 w-3 shrink-0" />
          <span className="truncate">
            <span className="font-medium text-foreground/80">{unit.ultimoEvento.label}</span>
            <span className="ml-1">· {unit.ultimoEvento.hora}</span>
          </span>
        </button>
      )}


      {/* Acciones (el servidor vuelve a validar permiso, revisión y compuertas) */}
      <div className="mt-2.5 flex items-center gap-2 border-t border-dashed pt-2.5">
        <Button
          size="sm"
          variant={principal.variant}
          className={cn('h-8 flex-1 gap-1.5 text-xs font-medium', principal.className)}
          onClick={principal.run}
          disabled={principal.disabled}
          title={principal.title}
        >
          <principal.icon className="h-3.5 w-3.5" />
          {principal.label}
        </Button>

        {!unit.pendiente && !unit.delivered && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border bg-card text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                aria-label={`Más acciones para ${unit.id}`}
              >
                <MoreHorizontal className="h-4 w-4" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-60">
              <DropdownMenuLabel className="text-xs font-medium text-muted-foreground">
                {unit.id} · {unit.orderCode} · paso {unit.nodeOrdinal}/{unit.nodesTotal}
              </DropdownMenuLabel>
              <DropdownMenuItem onSelect={() => onOpenTimeline?.(unit)}>
                <History className="h-4 w-4" /> Línea de tiempo
              </DropdownMenuItem>
              {operar && !unit.started && !lista && (
                <DropdownMenuItem onSelect={() => onStart?.(unit)}>
                  <Play className="h-4 w-4" /> Iniciar en {stationLabel(unit.station)}
                </DropdownMenuItem>
              )}
              <DropdownMenuSeparator />
              {supervisar && laterNodes.length > 0 && !enCalidad && (
                <DropdownMenuSub>
                  <DropdownMenuSubTrigger>
                    <ArrowRight className="h-4 w-4" /> Adelantar a…
                  </DropdownMenuSubTrigger>
                  <DropdownMenuSubContent className="w-56">
                    {laterNodes.map((n) => (
                      <DropdownMenuItem key={n.ordinal} onSelect={() => onMove(unit, n)}>
                        {n.ordinal}. {n.label} · {stationLabel(n.station_code)}
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuSubContent>
                </DropdownMenuSub>
              )}
              {operar && earlierNodes.length > 0 && (
                <DropdownMenuItem onSelect={() => onReturn?.(unit)}>
                  <ArrowLeft className="h-4 w-4" /> Regresar a estación…
                </DropdownMenuItem>
              )}
              {inspeccionar && enCalidad && (
                <DropdownMenuItem onSelect={() => onInspect?.(unit)}>
                  <ShieldCheck className="h-4 w-4" /> Abrir inspección
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
      {operar && !unit.pendiente && earlierNodes.length > 0 && !lista && (
        <Button
          variant="outline"
          size="sm"
          className="mt-2 h-8 w-full gap-1.5 border-orange-200 bg-orange-50/60 text-xs font-medium text-orange-800 hover:bg-orange-100 hover:text-orange-900"
          onClick={() => onReturn?.(unit)}
        >
          <RotateCcw className="h-3.5 w-3.5" /> Regresar a estación
        </Button>
      )}
    </article>
  );
};

export default ProductionUnitCard;
