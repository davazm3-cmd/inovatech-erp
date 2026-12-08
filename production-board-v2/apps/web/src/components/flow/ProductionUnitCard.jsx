import { Stethoscope, MoreHorizontal, ArrowRight, ArrowLeft, History, ShieldCheck, Play } from 'lucide-react';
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
import { fmtHours, stationLabel, UP_ESTADOS } from '@/lib/flow';
import { SpecialtyBadge } from '@/components/shared/SpecialtyBadge';
import { MaterialStatusChip } from '@/components/shared/MaterialStatusChip';
import { useSession } from '@/lib/session';
import { cn } from '@/lib/utils';
import { SlaChip, TONE } from './shared';
import { accionPrincipal, movimientosUnidad, puedeIniciar, puedeRegresar } from './accionesUnidad';

// Tarjeta de Unidad de Producción (SPEC-PRODUCCION RP-13): UP, tipo, orden, trabajo, paciente · dentista, «Paso N de M» con
// barra, compromiso con espera y material. Acción visible según el estado; en «⋯», Línea de tiempo, Iniciar, Adelantar a… y
// Regresar a estación…, con los permisos de hoy. Los tiempos y el resto viven en el detalle de la unidad (RP-14).
const ProductionUnitCard = ({ unit, onComplete, onMove, onOpenTimeline, onReturn, onStart, onDeliver, onInspect }) => {
  const { can } = useSession();
  const { posteriores, enCalidad } = movimientosUnidad(unit);
  const principal = accionPrincipal(unit, can, { onComplete, onDeliver, onInspect });
  const paso = !unit.pendiente && !unit.delivered && unit.nodeOrdinal && unit.nodesTotal
    ? { n: unit.nodeOrdinal, total: unit.nodesTotal, label: unit.nodeLabel } : null;
  const alta = unit.priority && unit.priority !== 'normal' ? PRIORITIES[unit.priority] : null;
  const breached = unit.sla === 'incumplido';
  const risk = unit.sla === 'en-riesgo';
  const waitTone = unit.waitingHours >= 4 ? 'text-orange-700' : unit.waitingHours >= 2 ? 'text-amber-700' : 'text-muted-foreground';
  const estado = unit.estadoCodigo ? TONE[UP_ESTADOS[unit.estadoCodigo]?.tone || 'slate'] : null;
  const supervisar = can('produccion.supervisar');
  const inspeccionar = can('calidad.inspeccionar');

  return (
    <article
      className={cn(
        'rounded-xl border bg-card p-3 shadow-[0_1px_2px_rgba(15,23,42,0.05)] transition-colors hover:border-primary/40',
        risk && 'border-l-[3px] border-l-amber-500',
        breached && 'border-l-[3px] border-l-orange-600',
      )}
      aria-label={`Unidad de Producción ${unit.id}`}
    >
      <div className="flex items-center gap-1.5">
        <button type="button" onClick={() => onOpenTimeline?.(unit)} title="Ver detalle de la unidad"
          className="font-mono text-[13px] font-bold tracking-tight text-foreground hover:text-primary hover:underline">
          {unit.id}
        </button>
        {unit.totalInOrder > 1 && <span className="font-mono text-xs text-muted-foreground">{unit.indexInOrder}/{unit.totalInOrder}</span>}
        <SpecialtyBadge category={unit.category} />
        {alta && (
          <span className={cn('inline-flex items-center gap-1 rounded-full border px-1.5 py-px text-xs font-medium', alta.chip)}>
            <span className={cn('h-1.5 w-1.5 rounded-full', alta.dot)} />{alta.label}
          </span>
        )}
        <span className="ml-auto shrink-0 font-mono text-xs text-muted-foreground">Orden {unit.orderCode}</span>
      </div>

      <button type="button" onClick={() => onOpenTimeline?.(unit)} title="Ver detalle de la unidad"
        className="mt-1.5 block w-full truncate text-left text-[13.5px] font-semibold leading-snug hover:text-primary">
        {unit.tipo}{unit.detalle ? <span className="font-normal text-muted-foreground"> · {unit.detalle}</span> : null}
      </button>
      <p className="mt-0.5 flex items-center gap-1 truncate text-[12px] text-muted-foreground">
        <span className="truncate text-foreground/80">{unit.paciente}</span>
        <span aria-hidden="true">·</span>
        <Stethoscope className="h-3 w-3 shrink-0" />
        <span className="truncate">{unit.dentista}</span>
      </p>

      {paso && (
        <div className="mt-2" title={paso.label ? `Paso ${paso.n} de ${paso.total}: ${paso.label}` : undefined}>
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="font-medium text-foreground/80">Paso {paso.n} de {paso.total}{paso.label ? <span className="font-normal text-muted-foreground"> · {paso.label}</span> : null}</span>
            {estado && unit.estado && (
              <span className={cn('shrink-0 rounded-full border px-1.5 py-px text-xs font-semibold', estado.border, estado.bg, estado.text)}>{unit.estado}</span>
            )}
          </div>
          <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden="true">
            <span className="block h-full rounded-full bg-primary/70" style={{ width: `${Math.min(100, (paso.n / paso.total) * 100)}%` }} />
          </div>
        </div>
      )}

      {unit.espera?.motivo && (
        <p className="mt-2 rounded border border-amber-300 bg-amber-50 px-2 py-1 text-xs text-amber-900" data-testid="up-espera-motivo">
          <span className="font-semibold">En espera:</span> {unit.espera.motivo}
        </p>
      )}
      <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1">
        <SlaChip sla={unit.sla} />
        {unit.waitingHours != null && !unit.delivered && (
          <span className={cn('text-xs', waitTone)}>espera {fmtHours(unit.waitingHours)}</span>
        )}
        {unit.calidad?.materialsStatus && unit.calidad.materialsStatus !== 'sin-demanda' && (
          <span className="ml-auto"><MaterialStatusChip estado={unit.calidad.materialsStatus} /></span>
        )}
      </div>

      <div className="mt-2.5 flex items-center gap-2 border-t border-dashed pt-2.5">
        <Button size="sm" variant={principal.variant} className={cn('h-8 flex-1 gap-1.5 text-xs font-medium', principal.className)}
          onClick={principal.run} disabled={principal.disabled} title={principal.title}>
          <principal.icon className="h-3.5 w-3.5" />
          {principal.label}
        </Button>
        {!unit.pendiente && !unit.delivered && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button type="button" aria-label={`Más acciones para ${unit.id}`}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border bg-card text-muted-foreground transition-colors hover:bg-muted hover:text-foreground">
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
              {puedeIniciar(unit, can) && (
                <DropdownMenuItem onSelect={() => onStart?.(unit)}>
                  <Play className="h-4 w-4" /> Iniciar en {stationLabel(unit.station)}
                </DropdownMenuItem>
              )}
              <DropdownMenuSeparator />
              {supervisar && posteriores.length > 0 && !enCalidad && (
                <DropdownMenuSub>
                  <DropdownMenuSubTrigger>
                    <ArrowRight className="h-4 w-4" /> Adelantar a…
                  </DropdownMenuSubTrigger>
                  <DropdownMenuSubContent className="w-56">
                    {posteriores.map((n) => (
                      <DropdownMenuItem key={n.ordinal} onSelect={() => onMove(unit, n)}>
                        {n.ordinal}. {n.label} · {stationLabel(n.station_code)}
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuSubContent>
                </DropdownMenuSub>
              )}
              {puedeRegresar(unit, can) && (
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
    </article>
  );
};

export default ProductionUnitCard;
