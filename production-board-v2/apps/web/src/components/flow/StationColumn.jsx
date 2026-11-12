import { UserRound, AlertTriangle, Flame } from 'lucide-react';
import { cn } from '@/lib/utils';
import { fmtHours, fmtMin, scoreTone } from '@/lib/flow';
import ProductionUnitCard from './ProductionUnitCard';
import { UtilizationBar, TONE } from './shared';
import { PLAZOS } from '@/data/flow';
import { sinCapacidad, TEXTO_SIN_CAPACIDAD } from '@/lib/utilizacion';

// Columna de estación del Motor de Flujo. El encabezado es sticky dentro del
// contenedor que hace scroll (.board-scroll): al bajar por las tarjetas nunca se
// pierde de vista en qué estación se está ni su Trabajo en Proceso, Capacidad,
// Utilización y Saturación. El detalle (espera, eficiencia, libre/reservada,
// índice) se desplaza con el contenido para no robar altura.
const Cell = ({ label, value, tone, title }) => (
  <div className="min-w-0" title={title}>
    <p className="truncate text-[10px] leading-tight text-muted-foreground">{label}</p>
    <p className={cn('truncate font-mono text-[12px] font-semibold leading-tight tabular-nums', tone && TONE[tone]?.text)}>{value}</p>
  </div>
);

const StationColumn = ({ station, units, isConstraint, onComplete, onMove, onReturn, onOpenTimeline, onOpenStation, onStart, onDeliver, onInspect }) => {
  const Icon = station.icon;
  // Con capacidad 0 o sin configurar no hay porcentaje ni sobrecapacidad que mostrar («Utilización 400%» con capacidad 0).
  const sinCap = sinCapacidad(station.capacityTotal);
  const sat = sinCap ? { tone: 'slate', label: TEXTO_SIN_CAPACIDAD } : station.saturacion;
  const uTone = sat.tone;
  const cTone = scoreTone(station.constraintScore);
  const urgent = units.filter((u) => u.priority !== 'normal').length;
  const over = !sinCap && station.sobrecapacidad > 0;
  const capTitle = `Capacidad Utilizada ${station.capacityUsed} UP (${station.processedToday} procesadas hoy + ${station.wip} en proceso) de Capacidad Total ${station.capacityTotal} UP/día`;
  const utilTitle = sinCap ? `${TEXTO_SIN_CAPACIDAD}: la capacidad diaria de la estación se configura en Configuración` : `Utilización = Utilizada ÷ Total × 100 = ${station.capacityUsed} ÷ ${station.capacityTotal} × 100 = ${station.utilization}%${over ? `\nSobrecapacidad: ${station.motivoSobrecapacidad}` : ''}`;

  return (
    <section
      className={cn(
        'flex w-[300px] shrink-0 flex-col rounded-xl border bg-muted/50',
        isConstraint ? 'border-red-300 ring-2 ring-red-200/70' : 'border-border/70',
      )}
      aria-label={`Estación ${station.label}`}
    >
      <header
        className={cn(
          'sticky top-0 z-10 shrink-0 rounded-t-xl border-b bg-card px-3 pb-2 pt-2 shadow-[0_2px_6px_-4px_rgba(15,23,42,0.3)]',
          isConstraint ? 'border-red-200' : 'border-border/60',
        )}
      >
        <div className="flex items-center gap-2">
          <span className={cn('flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border', station.tile)}>
            <Icon className="h-3.5 w-3.5" strokeWidth={1.8} />
          </span>
          <button
            type="button"
            onClick={() => onOpenStation?.(station)}
            className="flex min-w-0 flex-1 items-center gap-1.5 truncate text-left text-sm font-semibold leading-tight hover:text-primary"
            title={`Estación ${station.index} · ${station.label} · ver análisis de restricciones`}
          >
            <span className="truncate">{station.label}</span>
            {isConstraint && (
              <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full border border-red-200 bg-red-50 px-1.5 py-px text-[10px] font-bold uppercase tracking-wide text-red-700" title="Restricción activa del sistema">
                <AlertTriangle className="h-2.5 w-2.5" /> Restricción
              </span>
            )}
          </button>
          {urgent > 0 && (
            <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-red-200 bg-red-50 px-1.5 py-0.5 text-[10px] font-semibold text-red-700" title="Unidades con prioridad alta o urgente">
              <Flame className="h-3 w-3" /> {urgent}
            </span>
          )}
          <span className="shrink-0 rounded-full border bg-card px-2 py-0.5 font-mono text-xs font-semibold" title={`${station.unidadesEnEstacion} UP en la estación · ${station.wip} cuentan como Trabajo en Proceso`}>
            {station.unidadesEnEstacion}
          </span>
        </div>

        {/* Indicadores fijos de la estación */}
        <div className="mt-2 grid grid-cols-[1.25fr_1fr_0.9fr] gap-x-2">
          <Cell label="Trabajo en Proceso" value={`${station.wip} UP`} title="UP en cola, asignadas, en proceso, inspección, retrabajo o bloqueadas" />
          <Cell label="Capacidad" value={`${station.capacityUsed} / ${station.capacityTotal}`} tone={over ? 'red' : undefined} title={capTitle} />
          <Cell label="Utilización" value={sinCap ? '—' : `${station.utilization}%`} tone={uTone} title={utilTitle} />
        </div>
        <div className="mt-1.5 flex items-center gap-2" title={utilTitle}>
          <span className="shrink-0 text-[10px] text-muted-foreground">Saturación</span>
          <UtilizationBar pct={sinCap ? 0 : station.utilization} tone={uTone} className="flex-1" />
          <span className={cn('shrink-0 rounded-full border px-1.5 py-px text-[10px] font-semibold', TONE[uTone].border, TONE[uTone].bg, TONE[uTone].text)}>
            {over ? `${sat.label} +${station.sobrecapacidad}` : sat.label}
          </span>
        </div>
      </header>

      {/* Detalle de la estación (se desplaza con las tarjetas) */}
      <div className="border-b border-border/60 bg-card/70 px-3 py-2">
        <p className="flex items-center gap-1 truncate text-[11px] leading-tight text-muted-foreground">
          <UserRound className="h-3 w-3 shrink-0" strokeWidth={1.8} />
          {station.responsable || `Estación ${station.index}`}
          <span className="text-muted-foreground">· {station.headcount ?? '—'} téc. · {station.turno ?? 'sin turno configurado'}</span>
        </p>
        <div className="mt-1.5 grid grid-cols-3 gap-x-2 gap-y-1.5">
          <Cell label="Espera" value={fmtHours(station.waitH)} tone={station.waitH >= 3 ? 'red' : station.waitH >= 1.5 ? 'amber' : undefined} title="Tiempo promedio de espera en cola" />
          <Cell label="Proceso est." value={fmtMin(station.processMin)} title="Estimación: minutos estándar configurados del paso actual (promedio de las UP en la estación); no es tiempo medido" />
          <Cell label="Eficiencia est." value={station.flowEff == null ? '—' : `${station.flowEff}%`} title="Estimación: minutos estándar ÷ (espera medida + minutos estándar) de las UP en la estación" />
          <Cell
            label="Disponible"
            value={sinCap ? '—' : `${station.capacityAvailable} UP`}
            tone={sinCap ? undefined : station.capacityAvailable < 0 ? 'red' : station.capacityAvailable === 0 ? 'amber' : undefined}
            title={`Disponible = Total − Utilizada = ${station.capacityTotal} − ${station.capacityUsed} = ${station.capacityAvailable}${over ? ' (negativa: sobrecapacidad)' : ''}`}
          />
          <Cell label="Libre / Reserv." value={sinCap ? '—' : `${station.capacityFree} / ${station.capacityReserved}`} tone={!sinCap && station.capacityFree < 0 ? 'red' : undefined} title={`Disponible ${station.capacityAvailable} = Libre ${station.capacityFree} + Reservada ${station.capacityReserved} (UP que llegan de la estación anterior)`} />
          <Cell label="Riesgo de Entrega" value={PLAZOS.umbralRiesgoH == null ? '—' : `${station.slaRisk} UP`} tone={station.slaRisk > 0 ? 'amber' : undefined} title="UP en la estación con buffer menor al umbral configurado o fecha compromiso incumplida" />
        </div>
        <p className="mt-1.5 flex items-center justify-between text-[10px] text-muted-foreground">
          <span>Índice de Restricción <span className={cn('font-mono font-semibold', TONE[cTone].text)}>{station.constraintScore ?? '—'}</span></span>
          {over && <span className="truncate pl-2 text-red-700" title={station.motivoSobrecapacidad}>{station.processedToday} hechas + {station.wip} en proceso &gt; {station.capacityTotal}</span>}
        </p>
      </div>

      <div className="space-y-2.5 p-2.5">
        {units.length === 0 ? (
          <div className="flex min-h-[150px] flex-col items-center justify-center rounded-lg border border-dashed bg-card/60 px-4 py-8 text-center">
            <Icon className="h-5 w-5 text-muted-foreground" strokeWidth={1.6} />
            <p className="mt-2.5 text-xs font-medium text-muted-foreground">Sin Unidades de Producción</p>
            <p className="mt-0.5 text-[11px] text-muted-foreground">Capacidad libre: {station.capacityFree} UP hoy</p>
          </div>
        ) : (
          units.map((u) => (
            <ProductionUnitCard key={u.id} unit={u} onComplete={onComplete} onMove={onMove} onReturn={onReturn} onOpenTimeline={onOpenTimeline}
              onStart={onStart} onDeliver={onDeliver} onInspect={onInspect} />
          ))
        )}
      </div>
    </section>
  );
};

export default StationColumn;
