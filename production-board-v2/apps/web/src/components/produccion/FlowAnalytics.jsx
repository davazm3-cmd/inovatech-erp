import { useMemo } from 'react';
import {
  ResponsiveContainer,
  LineChart,
  Line,
  AreaChart,
  Area,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine,
} from 'recharts';
import { THROUGHPUT_TODAY, RESTRICCIONES } from '@/data/flow';
import { flowTrends } from '@/lib/flow';
import { cn } from '@/lib/utils';
import { CHART, FlowKpi, SectionHeader, ChartTip } from '@/components/flow/shared';

const KPI_ORDER = ['throughput', 'leadTime', 'flowEff', 'wip', 'rework', 'otd', 'duwot', 'forecast'];

const axisTick = { fontSize: 12, fill: CHART.muted };
const activeDot = { r: 4, strokeWidth: 2, stroke: '#fff' };

const ChartCard = ({ title, description, children, className }) => (
  <section className={cn('rounded-xl border bg-card p-4', className)}>
    <SectionHeader title={title} description={description} />
    <div className="mt-3 h-48">
      <ResponsiveContainer width="100%" height="100%">{children}</ResponsiveContainer>
    </div>
  </section>
);

const FlowAnalytics = ({ model }) => {
  const trends = flowTrends();
  const kpis = useMemo(
    () => KPI_ORDER.map((id) => model.kpis.find((k) => k.id === id)).filter(Boolean),
    [model.kpis],
  );
  // Eficiencia por día: medida (UP con inicio en todas sus visitas) y estimada (minutos estándar), nunca mezcladas.
  const eficiencia = useMemo(() => model.eficienciaSerie ?? [], [model.eficienciaSerie]);
  const kEf = model.kpis.find((k) => k.id === 'flowEff');
  const wipNow = model.kpis.find((k) => k.id === 'wip')?.value;
  const metaOtd = RESTRICCIONES.metaOtd;

  return (
    <div className="flex-1 space-y-5 overflow-y-auto px-4 py-4 sm:px-6">
      <SectionHeader title="Analítica de flujo" description="Cómo ha ido el flujo en los últimos días" />

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 xl:grid-cols-8">
        {kpis.map((k) => (
          <div key={k.id} title={k.hint} data-kpi-flujo={k.id} data-valor={k.value ?? ''} data-fuente={k.fuente ?? undefined} className="flex min-w-0">
            <FlowKpi
              className="min-w-0 flex-1"
              label={k.label}
              value={k.display}
              delta={k.delta}
              good={k.good}
              sub={k.sub ?? k.unit}
              tone={k.tone === 'danger' ? 'orange' : undefined}
            />
          </div>
        ))}
      </div>
      {kEf && (
        <p className="-mt-2 text-xs text-muted-foreground" data-cobertura-eficiencia={kEf.fuente ?? 'sin-datos'}>
          <span className="font-medium text-foreground">Eficiencia de flujo{kEf.fuente === 'medida' ? ' medida' : kEf.fuente === 'estimada' ? ' (estimación, no medición)' : ''}</span>
          {kEf.cobertura ? <> · Cobertura: {kEf.cobertura}.</> : null}
        </p>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <ChartCard title="Producción por día" description="UP entregadas por día">
          <LineChart data={trends}>
            <CartesianGrid vertical={false} stroke={CHART.grid} />
            <XAxis dataKey="day" tickLine={false} axisLine={false} tick={axisTick} interval="preserveStartEnd" minTickGap={16} />
            <YAxis tickLine={false} axisLine={false} width={28} tick={axisTick} />
            <Tooltip content={<ChartTip formatter={(v) => `${v} UP`} />} />
            <Line type="monotone" dataKey="throughput" name="Producción" stroke={CHART.s1} strokeWidth={2} dot={false} activeDot={activeDot} />
          </LineChart>
        </ChartCard>

        <ChartCard title="Tiempo de ciclo" description="Días promedio de ingreso a entrega">
          <LineChart data={trends}>
            <CartesianGrid vertical={false} stroke={CHART.grid} />
            <XAxis dataKey="day" tickLine={false} axisLine={false} tick={axisTick} interval="preserveStartEnd" minTickGap={16} />
            <YAxis tickLine={false} axisLine={false} width={28} tick={axisTick} domain={['dataMin - 0.3', 'dataMax + 0.3']} tickFormatter={(v) => v.toFixed(1)} />
            <Tooltip content={<ChartTip formatter={(v) => `${v} d`} />} />
            <Line type="monotone" dataKey="leadTime" name="Tiempo de Ciclo" stroke={CHART.s4} strokeWidth={2} dot={false} activeDot={activeDot} />
          </LineChart>
        </ChartCard>

        <ChartCard title="Eficiencia de flujo" description="Medida o estimada (línea punteada)">
          <AreaChart data={eficiencia}>
            <CartesianGrid vertical={false} stroke={CHART.grid} />
            <XAxis dataKey="day" tickLine={false} axisLine={false} tick={axisTick} interval="preserveStartEnd" minTickGap={16} />
            <YAxis tickLine={false} axisLine={false} width={40} tick={axisTick} domain={[0, 100]} tickFormatter={(v) => `${v}%`} />
            <Tooltip content={<ChartTip formatter={(v) => `${v}%`} />} />
            {/* Sin animación: la medición suele ser dispersa (días aislados) y sus puntos deben verse de inmediato. Sin unir días sin dato. */}
            <Area type="monotone" dataKey="medida" name="Medida" stroke={CHART.s3} strokeWidth={2} fill={CHART.s3} fillOpacity={0.12} dot={{ r: 3 }} activeDot={activeDot} connectNulls={false} isAnimationActive={false} />
            <Area type="monotone" dataKey="estimada" name="Estimada (minutos estándar)" stroke={CHART.muted} strokeWidth={1.5} strokeDasharray="4 3" fill="none" dot={false} activeDot={activeDot} connectNulls={false} isAnimationActive={false} />
          </AreaChart>
        </ChartCard>

        <ChartCard title="Trabajo en proceso" description="UP en flujo al cierre del día">
          <LineChart data={trends}>
            <CartesianGrid vertical={false} stroke={CHART.grid} />
            <XAxis dataKey="day" tickLine={false} axisLine={false} tick={axisTick} interval="preserveStartEnd" minTickGap={16} />
            <YAxis tickLine={false} axisLine={false} width={28} tick={axisTick} domain={['dataMin - 4', 'dataMax + 4']} />
            <Tooltip content={<ChartTip formatter={(v) => `${v} UP`} />} />
            {wipNow != null && (
              <ReferenceLine y={wipNow} stroke={CHART.s2} strokeDasharray="4 3" label={{ value: `Hoy ${wipNow}`, position: 'insideTopRight', fontSize: 12, fill: CHART.s2 }} />
            )}
            <Line type="monotone" dataKey="wip" name="En proceso" stroke={CHART.s1} strokeWidth={2} dot={false} activeDot={activeDot} />
          </LineChart>
        </ChartCard>

        <ChartCard title="Retrabajo" description="% de UP con retrabajo">
          <BarChart data={trends} barCategoryGap="30%">
            <CartesianGrid vertical={false} stroke={CHART.grid} />
            <XAxis dataKey="day" tickLine={false} axisLine={false} tick={axisTick} interval="preserveStartEnd" minTickGap={16} />
            <YAxis tickLine={false} axisLine={false} width={28} tick={axisTick} tickFormatter={(v) => `${v}%`} />
            <Tooltip cursor={{ fill: 'hsl(214 24% 93% / 0.6)' }} content={<ChartTip formatter={(v) => `${v}%`} />} />
            <Bar dataKey="rework" name="Retrabajo" fill={CHART.s2} radius={[4, 4, 0, 0]} />
          </BarChart>
        </ChartCard>

        <ChartCard title="Entregas a tiempo" description={metaOtd == null ? '% dentro del compromiso · sin meta configurada' : `% dentro del compromiso · meta ${metaOtd} %`}>
          <LineChart data={trends}>
            <CartesianGrid vertical={false} stroke={CHART.grid} />
            <XAxis dataKey="day" tickLine={false} axisLine={false} tick={axisTick} interval="preserveStartEnd" minTickGap={16} />
            <YAxis tickLine={false} axisLine={false} width={40} tick={axisTick} domain={[0, 100]} tickFormatter={(v) => `${v}%`} />
            <Tooltip content={<ChartTip formatter={(v) => `${v}%`} />} />
            {metaOtd != null && (
              <ReferenceLine y={metaOtd} stroke={CHART.muted} strokeDasharray="4 3" label={{ value: `Meta ${metaOtd}%`, position: 'insideTopRight', fontSize: 12, fill: CHART.muted }} />
            )}
            <Line type="monotone" dataKey="otd" name="Entregas a Tiempo" stroke={CHART.s3} strokeWidth={2} dot={false} activeDot={activeDot} />
          </LineChart>
        </ChartCard>
      </div>

      <details className="group rounded-xl border bg-card" data-testid="produccion-hoy-por-hora">
        <summary className="cursor-pointer list-none px-4 py-3 text-[13px] font-semibold marker:hidden">
          Producción de hoy por hora <span className="font-normal text-muted-foreground group-open:hidden">· mostrar</span>
        </summary>
        <div className="h-48 px-4 pb-4">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={THROUGHPUT_TODAY}>
              <CartesianGrid vertical={false} stroke={CHART.grid} />
              <XAxis dataKey="hour" tickLine={false} axisLine={false} tick={axisTick} tickFormatter={(h) => `${h}h`} />
              <YAxis tickLine={false} axisLine={false} width={28} tick={axisTick} allowDecimals={false} />
              <Tooltip content={<ChartTip formatter={(v) => `${v} UP`} />} labelFormatter={(h) => `${h}:00`} />
              <Line type="stepAfter" dataKey="units" name="Acumulado" stroke={CHART.s1} strokeWidth={2} dot={false} activeDot={activeDot} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </details>
    </div>
  );
};

export default FlowAnalytics;
