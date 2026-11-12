import { X, ShieldCheck, ShieldAlert } from 'lucide-react';
import { cn } from '@/lib/utils';
import { TONE } from '@/components/flow/shared';
import { textoUtilizacion, sinCapacidad } from '@/lib/utilizacion';
import { MetricTile, SectionLabel, todayLabel, EjemploNote } from './shared';

// Panel izquierdo de Producción (LABDEN 2.0). Complementa —no repite— la barra
// ejecutiva superior: allí viven Producción Diaria, Entregas a Tiempo, Tiempo
// de Ciclo, Trabajo en Proceso, Riesgo de Entrega y la Restricción Activa.
// Aquí: flujo, calidad, capacidad (con sus identidades) y pronóstico explicado.
// Cada número es trazable: el título de cada fila muestra su fórmula.
const Row = ({ label, value, tone, onClick, active, hint, strong, indent }) => {
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      title={hint}
      aria-pressed={onClick ? active : undefined}
      className={cn(
        'flex w-full items-center justify-between gap-2 rounded-md px-2 py-1 text-left text-[12px]',
        onClick && 'transition-colors hover:bg-muted',
        active && 'bg-accent ring-1 ring-primary/30',
        indent && 'pl-4',
      )}
    >
      <span className={cn('truncate', strong ? 'font-medium text-foreground' : 'text-muted-foreground')}>{label}</span>
      <span className={cn('shrink-0 font-mono text-[12px] font-semibold tabular-nums', tone && TONE[tone]?.text)}>{value}</span>
    </Tag>
  );
};

const signed = (n) => (n < 0 ? `−${Math.abs(n)}` : `${n}`);

const ProduccionSummary = ({ activeKey, onNav, flowModel }) => {
  const kpi = (id) => flowModel?.kpis?.find((k) => k.id === id);
  const cap = flowModel?.capacity;
  const pron = flowModel?.pronostico;
  const sla = flowModel?.sla;
  const val = flowModel?.validacion;
  const click = (key) => onNav && onNav(key);

  // Calidad: derivada de las Unidades de Producción (fuente única).
  const calidad = {
    retrabajos: flowModel?.calidad?.retrabajosActivos ?? 0,
    nc: flowModel?.calidad?.ncAbiertas ?? 0,
    bloqueos: flowModel?.calidad?.bloqueadas ?? 0,
  };

  const ordenesRiesgo = sla?.counts?.ordersAtRisk ?? sla?.ordersAtRisk?.length ?? 0;
  if (!flowModel) return null;

  return (
    <div className="flex-1 space-y-4 overflow-y-auto px-4 py-4">
      <div className="flex items-center justify-between">
        <SectionLabel>Estado operacional</SectionLabel>
        {activeKey && (
          <button type="button" onClick={() => click(null)} className="inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-[10px] text-muted-foreground transition-colors hover:bg-muted hover:text-foreground">
            <X className="h-3 w-3" /> Limpiar
          </button>
        )}
      </div>
      <p className="-mt-3 text-[11px] capitalize text-muted-foreground">{todayLabel()}</p>

      <div>
        <SectionLabel>Flujo</SectionLabel>
        <div className="mt-2 grid grid-cols-2 gap-2" role="group" aria-label="Flujo">
          <MetricTile value={kpi('flowEff')?.display} label="Eficiencia de Flujo" tone="violet" active={activeKey === 'analitica'} onClick={() => click('analitica')} hint={kpi('flowEff')?.hint} />
          <MetricTile value={kpi('rework')?.display} label="Retrabajo" tone="orange" active={activeKey === 'retrabajos'} onClick={() => click('retrabajos')} hint={kpi('rework')?.hint} />
        </div>
      </div>

      <div>
        <SectionLabel>Calidad y compromiso</SectionLabel>
        <div className="mt-2 grid grid-cols-2 gap-2" role="group" aria-label="Calidad y compromiso">
          <MetricTile value={calidad.retrabajos} label="UP en retrabajo" tone="orange" active={activeKey === 'retrabajos'} onClick={() => click('retrabajos')} hint="UP con estado Retrabajo" />
          <MetricTile value={calidad.nc} label="No conformidades abiertas" tone="red" active={activeKey === 'nc'} onClick={() => click('nc')} hint="UP con incidente de calidad pendiente de resolver (abre los registros)" />
          <MetricTile value={calidad.bloqueos} label="UP bloqueadas" tone="amber" active={activeKey === 'bloqueados'} onClick={() => click('bloqueados')} hint="UP con estado Bloqueada" />
          <MetricTile value={ordenesRiesgo} label="Órdenes en riesgo" tone={ordenesRiesgo > 0 ? 'amber' : 'emerald'} active={activeKey === 'riesgo-sla'} onClick={() => click('riesgo-sla')} hint="Órdenes con al menos una UP en Riesgo de Entrega" />
        </div>
      </div>

      {cap && (
        <div>
          <SectionLabel>Capacidad · hoy</SectionLabel>
          <div className="mt-1.5 rounded-lg border bg-background p-1">
            <Row label="Capacidad Total" value={`${cap.total} UP`} strong onClick={() => click('capacidad')} active={activeKey === 'capacidad'} hint="UP máximas procesables hoy (suma de estaciones)" />
            <Row label="Utilizada" value={`${cap.used} UP`} indent onClick={() => click('capacidad')} hint="UP procesadas hoy + UP en proceso en cada estación" />
            <Row label="Disponible" value={sinCapacidad(cap.total) ? '—' : `${signed(cap.available)} UP`} indent tone={!sinCapacidad(cap.total) && cap.available < 0 ? 'red' : undefined} onClick={() => click('capacidad')} hint={`Total ${cap.total} − Utilizada ${cap.used} = ${cap.available}`} />
            <Row label="Libre" value={sinCapacidad(cap.total) ? '—' : `${signed(cap.free)} UP`} indent tone={sinCapacidad(cap.total) ? undefined : cap.free < 0 ? 'red' : 'emerald'} onClick={() => click('capacidad')} hint="Disponible no reservada" />
            <Row label="Reservada" value={`${cap.reserved} UP`} indent onClick={() => click('capacidad')} hint="Disponible asignada a UP que llegan desde la estación anterior" />
            <Row
              label="Utilización"
              value={textoUtilizacion(cap.utilization, cap.total)}
              strong
              tone={sinCapacidad(cap.total) ? undefined : cap.saturacion?.tone}
              onClick={() => click('capacidad')}
              hint={sinCapacidad(cap.total) ? 'Ninguna estación tiene capacidad diaria configurada' : `Utilizada ${cap.used} ÷ Total ${cap.total} × 100 = ${cap.utilization}%`}
            />
            {!sinCapacidad(cap.total) && cap.sobrecapacidad > 0 && (
              <Row
                label={`Sobrecapacidad · ${cap.estacionesSobrecargadas.map((e) => e.label).join(', ')}`}
                value={`+${cap.sobrecapacidad} UP`}
                tone="red"
                onClick={() => click('capacidad')}
                hint={cap.estacionesSobrecargadas.map((e) => `${e.label}: ${e.motivo}`).join('\n')}
              />
            )}
            <p className="px-2 pb-1 pt-0.5 font-mono text-[10px] text-muted-foreground" title="Identidades verificadas antes de mostrar los valores">
              {cap.total} = {cap.used} + ({cap.available}) · {cap.available} = {cap.free} + {cap.reserved}
            </p>
          </div>
        </div>
      )}

      {pron?.pendiente && <p className="rounded-lg border border-dashed px-3 py-2 text-[11px] text-muted-foreground" data-testid="pronostico-pendiente">{pron.pendiente}</p>}
      {pron && !pron.pendiente && (
        <div>
          <SectionLabel>Pronóstico · próxima semana</SectionLabel>
          <div className="mt-1.5 rounded-lg border bg-background p-1">
            <Row label="Capacidad próxima semana" value={`${pron.capacidadSemana} UP`} strong onClick={() => click('capacidad')} hint={`Capacidad máxima teórica: ${pron.capacidadDiaria} UP/día (estación de menor capacidad) × ${pron.diasHabiles} días hábiles`} />
            <Row label="− Retrabajo" value={`${signed(-pron.perdidaRetrabajo)} UP`} indent tone={pron.perdidaRetrabajo > 0 ? 'amber' : undefined} onClick={() => click('capacidad')} hint={`${pron.enRetrabajo} UP en retrabajo (${Math.round(pron.reworkShare * 1000) / 10} % del Trabajo en Proceso) × ${pron.capacidadSemana} UP`} />
            {pron.cargaInsuficiente > 0 && (
              <Row label="− Carga insuficiente" value={`${signed(-pron.cargaInsuficiente)} UP`} indent tone="amber" onClick={() => click('capacidad')} hint="Llega menos trabajo del que la estación de menor capacidad puede procesar" />
            )}
            <Row label="= Producción esperada" value={`${pron.produccionEsperada} UP`} strong tone="sky" onClick={() => click('capacidad')} hint="mín(carga prevista, capacidad efectiva) · nunca supera la capacidad próxima semana" />
          </div>
          {pron.significativa && (
            <div className="mt-1.5 rounded-lg border border-amber-200 bg-amber-50/60 px-2.5 py-2">
              <p className="text-[10px] font-semibold uppercase tracking-[0.06em] text-amber-800">
                Por qué: brecha {pron.brecha} UP{pron.demandaNoAtendida > 0 ? ` · ${pron.demandaNoAtendida} UP sin capacidad` : ''}
              </p>
              <ul className="mt-1 space-y-0.5">
                {pron.factores.filter((f) => f.activo).map((f) => (
                  <li key={f.id} className="flex items-start justify-between gap-2 text-[10px] text-amber-900" title={f.detalle}>
                    <span>{f.label}</span>
                    <span className="shrink-0 font-mono">{f.valor}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      {val && (
        <button
          type="button"
          onClick={() => click('capacidad')}
          className={cn(
            'flex w-full items-center gap-2 rounded-lg border px-2.5 py-2 text-left text-[11px] transition-colors hover:bg-muted',
            val.ok ? 'border-emerald-200 text-emerald-800' : 'border-red-200 bg-red-50 text-red-800',
          )}
          title={val.ok ? 'Todas las métricas son consistentes entre sí' : val.fallas.map((f) => `${f.regla}: ${f.detalle}`).join('\n')}
        >
          {val.ok ? <ShieldCheck className="h-3.5 w-3.5 shrink-0" /> : <ShieldAlert className="h-3.5 w-3.5 shrink-0" />}
          <span className="flex-1">Validación operacional</span>
          <span className="font-mono font-semibold">{val.checks.length - val.fallas.length}/{val.checks.length}</span>
        </button>
      )}

      <EjemploNote />
    </div>
  );
};

export default ProduccionSummary;
