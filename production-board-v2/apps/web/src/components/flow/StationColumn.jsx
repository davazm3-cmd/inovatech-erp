import { useState } from 'react';
import { AlertTriangle, ChevronDown, ChevronsLeftRight, ChevronsRightLeft } from 'lucide-react';
import { cn } from '@/lib/utils';
import { fmtHours, fmtMin, scoreTone } from '@/lib/flow';
import ProductionUnitCard from './ProductionUnitCard';
import { TONE, InsigniaCuello } from './shared';
import { sinCapacidad } from '@/lib/utilizacion';

// Columna de estación (SPEC-PRODUCCION RP-12). Encabezado en dos líneas: nombre y total de unidades; espera promedio y
// «Ver indicadores», que despliega Responsable, Técnicos, Capacidad, Proceso estimado, Eficiencia estimada e Índice de
// cuello de botella. La estación sin unidades se pliega. Sin ayudas con fórmulas (D-P7). El encabezado es sticky dentro del
// contenedor que hace scroll (.board-scroll).
const Indicador = ({ label, value, tone }) => (
  <>
    <dt className="truncate text-muted-foreground">{label}</dt>
    <dd className={cn('truncate text-right font-mono font-semibold tabular-nums', tone && TONE[tone]?.text)}>{value}</dd>
  </>
);

const Insignia = InsigniaCuello;

const StationColumn = ({ station, units, isConstraint, plegada = false, onPlegar, onComplete, onMove, onReturn, onOpenTimeline, onOpenStation, onStart, onDeliver, onInspect }) => {
  const [abierta, setAbierta] = useState(false);
  const total = station.unidadesEnEstacion ?? units.length;

  // Plegada por la persona: franja angosta con el nombre en vertical y el total; un clic la despliega.
  if (plegada) {
    return (
      <section aria-label={`Estación ${station.label}`} data-plegada="true"
        className={cn('w-11 shrink-0 self-start rounded-xl border bg-card shadow-sm', isConstraint ? 'border-orange-300 ring-2 ring-orange-200/70' : 'border-border/70')}>
        <button type="button" onClick={onPlegar} aria-label={`Desplegar estación ${station.label}`} title="Desplegar"
          className="flex w-full flex-col items-center gap-2 rounded-xl px-1 py-2.5 text-sm font-semibold hover:bg-muted/60">
          <ChevronsLeftRight className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
          <span className="max-h-[60vh] truncate [writing-mode:vertical-rl]">{station.label}</span>
          {isConstraint && <AlertTriangle className="h-4 w-4 shrink-0 text-orange-700" role="img" aria-label="Cuello de botella" />}
          <span className="rounded-full border bg-card px-1 font-mono text-[11px] font-semibold">{total}</span>
        </button>
      </section>
    );
  }

  const plegar = onPlegar && (
    <button type="button" onClick={onPlegar} aria-label={`Plegar estación ${station.label}`} title="Plegar"
      className="shrink-0 rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground">
      <ChevronsRightLeft className="h-3.5 w-3.5" aria-hidden="true" />
    </button>
  );

  if (units.length === 0) {
    return (
      <section aria-label={`Estación ${station.label}`}
        className={cn('flex h-11 w-[230px] shrink-0 self-start items-center gap-2 rounded-xl border bg-muted/40 px-3 text-[12.5px] text-muted-foreground',
          isConstraint ? 'border-orange-300' : 'border-border/70')}>
        <span className="rounded-full border bg-card px-1.5 font-mono text-[11px] font-semibold">{total}</span>
        <span className="truncate">{station.label} · {total > 0 ? 'ninguna con este filtro' : 'sin unidades'}</span>
        {isConstraint && <Insignia />}
        <span className="ml-auto">{plegar}</span>
      </section>
    );
  }

  const sinCap = sinCapacidad(station.capacityTotal);
  const espera = station.waitH;
  return (
    <section
      className={cn('flex w-[300px] shrink-0 flex-col rounded-xl border bg-muted/50', isConstraint ? 'border-orange-300 ring-2 ring-orange-200/70' : 'border-border/70')}
      aria-label={`Estación ${station.label}`}
    >
      <header className={cn('sticky top-0 z-10 shrink-0 rounded-t-xl border-b bg-card px-3 py-2 shadow-[0_2px_6px_-4px_rgba(15,23,42,0.3)]',
        isConstraint ? 'border-orange-200' : 'border-border/60')}>
        <div className="flex items-center gap-2">
          <button type="button" onClick={() => onOpenStation?.(station)} title={isConstraint ? 'Ver capacidad' : undefined}
            className="flex min-w-0 flex-1 items-center gap-1.5 text-left text-sm font-semibold leading-tight hover:text-primary">
            <span className="truncate">{station.label}</span>
            {isConstraint && <Insignia />}
          </button>
          <span className="shrink-0 rounded-full border bg-card px-2 py-0.5 font-mono text-xs font-semibold" aria-label={`${total} unidades`}>{total}</span>
          {plegar}
        </div>
        <div className="mt-1 flex items-center justify-between gap-2 text-[11.5px] text-muted-foreground">
          <span>Espera promedio <strong className={cn('font-mono font-semibold', espera >= 3 ? 'text-orange-700' : espera >= 1.5 ? 'text-amber-700' : 'text-foreground')}>{fmtHours(espera)}</strong></span>
          <button type="button" onClick={() => setAbierta((a) => !a)} aria-expanded={abierta}
            className="inline-flex items-center gap-0.5 font-medium text-primary hover:underline">
            {abierta ? 'Ocultar indicadores' : 'Ver indicadores'}
            <ChevronDown className={cn('h-3 w-3 transition-transform', abierta && 'rotate-180')} aria-hidden="true" />
          </button>
        </div>
        {abierta && (
          <dl className="mt-2 grid grid-cols-[1fr_auto] gap-x-3 gap-y-1 border-t pt-2 text-[11.5px]">
            <Indicador label="Responsable" value={station.responsable || '—'} />
            <Indicador label="Técnicos" value={station.headcount ?? '—'} />
            <Indicador label="Capacidad" value={sinCap ? 'Sin configurar' : `${station.capacityUsed} / ${station.capacityTotal} UP`} tone={!sinCap && station.sobrecapacidad > 0 ? 'orange' : undefined} />
            <Indicador label="Proceso estimado" value={fmtMin(station.processMin)} />
            <Indicador label="Eficiencia estimada" value={station.flowEff == null ? '—' : `${station.flowEff} %`} />
            <Indicador label="Índice de cuello de botella" value={station.constraintScore ?? '—'} tone={scoreTone(station.constraintScore)} />
          </dl>
        )}
      </header>

      <div className="space-y-2.5 p-2.5">
        {units.map((u) => (
          <ProductionUnitCard key={u.id} unit={u} onComplete={onComplete} onMove={onMove} onReturn={onReturn} onOpenTimeline={onOpenTimeline}
            onStart={onStart} onDeliver={onDeliver} onInspect={onInspect} />
        ))}
      </div>
    </section>
  );
};

export default StationColumn;
