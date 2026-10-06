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
import { STATIONS } from '@/lib/orderConfig';
import { THROUGHPUT_TODAY, RESTRICCIONES } from '@/data/flow';
import { flowTrends, constraintTrend, flowEfficiencyTrend } from '@/lib/flow';
import { cn } from '@/lib/utils';
import { CHART, FlowKpi, SectionHeader, FlowNote, ChartTip } from '@/components/flow/shared';

const KPI_ORDER = ['throughput', 'leadTime', 'flowEff', 'wip', 'rework', 'otd', 'duwot', 'forecast'];
const STATION_BAR = Object.fromEntries(STATIONS.map((s) => [s.id, s.bar]));

const axisTick = { fontSize: 11, fill: CHART.muted };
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
  const cTrend = constraintTrend();
  const kpis = useMemo(
    () => KPI_ORDER.map((id) => model.kpis.find((k) => k.id === id)).filter(Boolean),
    [model.kpis],
  );
  // Eficiencia por día: medida (UP con inicio en todas sus visitas) y estimada (minutos estándar), nunca mezcladas.
  const eficiencia = useMemo(() => flowEfficiencyTrend(model.units), [model.units]);
  const kEf = model.kpis.find((k) => k.id === 'flowEff');
  const wipNow = model.kpis.find((k) => k.id === 'wip')?.value;
  const metaOtd = RESTRICCIONES.metaOtd;
  const counts = cTrend.reduce((acc, d) => ({ ...acc, [d.station]: (acc[d.station] || 0) + 1 }), {});
  const top = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
  const topLabel = top ? STATIONS.find((s) => s.id === top[0])?.label || top[0] : null;

  return (
    <div className="flex-1 space-y-5 overflow-y-auto px-4 py-4 sm:px-6">
      <SectionHeader
        title="Analítica de Flujo"
        description={`Tendencias de ${trends.length} días registrados · producción diaria, tiempo de ciclo, eficiencia de flujo, trabajo en proceso, restricción, retrabajo y entregas a tiempo`}
      />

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
              tone={k.tone === 'danger' ? 'red' : undefined}
            />
          </div>
        ))}
      </div>
      {kEf && (
        <p className="-mt-2 text-[11px] text-muted-foreground" data-cobertura-eficiencia={kEf.fuente ?? 'sin-datos'}>
          <span className="font-medium text-foreground">Eficiencia de Flujo {kEf.fuente === 'medida' ? '(medida)' : kEf.fuente === 'estimada' ? '(estimación, no medición)' : ''}:</span>{' '}
          {kEf.fuente === 'medida'
            ? 'Σ (salida − inicio) de las visitas ÷ Σ tiempo de ciclo (incorporación → entrega), en UP entregadas con «Iniciar» en todas sus visitas.'
            : 'minutos estándar de la ruta ÷ tiempo de ciclo en horas laborables (días desde el ingreso × jornada configurada); se muestra solo porque ninguna UP entregada en 7 días tiene «Iniciar» en todas sus visitas.'}{' '}
          Cobertura: {kEf.cobertura}.
        </p>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <ChartCard title="Producción por día" description="Unidades de Producción entregadas por día">
          <LineChart data={trends}>
            <CartesianGrid vertical={false} stroke={CHART.grid} />
            <XAxis dataKey="day" tickLine={false} axisLine={false} tick={axisTick} interval={1} />
            <YAxis tickLine={false} axisLine={false} width={28} tick={axisTick} />
            <Tooltip content={<ChartTip formatter={(v) => `${v} UP`} />} />
            <Line type="monotone" dataKey="throughput" name="Producción" stroke={CHART.s1} strokeWidth={2} dot={false} activeDot={activeDot} />
          </LineChart>
        </ChartCard>

        <ChartCard title="Producción hoy (acumulado)" description="Unidades entregadas acumuladas por hora del día en curso">
          <LineChart data={THROUGHPUT_TODAY}>
            <CartesianGrid vertical={false} stroke={CHART.grid} />
            <XAxis dataKey="hour" tickLine={false} axisLine={false} tick={axisTick} tickFormatter={(h) => `${h}h`} />
            <YAxis tickLine={false} axisLine={false} width={28} tick={axisTick} allowDecimals={false} />
            <Tooltip content={<ChartTip formatter={(v) => `${v} UP`} />} labelFormatter={(h) => `${h}:00`} />
            <Line type="stepAfter" dataKey="units" name="Acumulado" stroke={CHART.s1} strokeWidth={2} dot={false} activeDot={activeDot} />
          </LineChart>
        </ChartCard>

        <ChartCard title="Tiempo de Ciclo" description="Días promedio ingreso → entrega">
          <LineChart data={trends}>
            <CartesianGrid vertical={false} stroke={CHART.grid} />
            <XAxis dataKey="day" tickLine={false} axisLine={false} tick={axisTick} interval={1} />
            <YAxis tickLine={false} axisLine={false} width={28} tick={axisTick} domain={['dataMin - 0.3', 'dataMax + 0.3']} tickFormatter={(v) => v.toFixed(1)} />
            <Tooltip content={<ChartTip formatter={(v) => `${v} d`} />} />
            <Line type="monotone" dataKey="leadTime" name="Tiempo de Ciclo" stroke={CHART.s4} strokeWidth={2} dot={false} activeDot={activeDot} />
          </LineChart>
        </ChartCard>

        <ChartCard title="Eficiencia de Flujo" description="Medida: Σ (salida − inicio) ÷ Σ tiempo de ciclo, UP con «Iniciar» en todas sus visitas · Estimada (discontinua): minutos estándar ÷ ciclo laboral">
          <AreaChart data={eficiencia}>
            <CartesianGrid vertical={false} stroke={CHART.grid} />
            <XAxis dataKey="day" tickLine={false} axisLine={false} tick={axisTick} interval={1} />
            <YAxis tickLine={false} axisLine={false} width={40} tick={axisTick} domain={[0, 100]} tickFormatter={(v) => `${v}%`} />
            <Tooltip content={<ChartTip formatter={(v) => `${v}%`} />} />
            {/* Sin animación: la medición suele ser dispersa (días aislados) y sus puntos deben verse de inmediato. Sin unir días sin dato. */}
            <Area type="monotone" dataKey="medida" name="Medida" stroke={CHART.s3} strokeWidth={2} fill={CHART.s3} fillOpacity={0.12} dot={{ r: 3 }} activeDot={activeDot} connectNulls={false} isAnimationActive={false} />
            <Area type="monotone" dataKey="estimada" name="Estimada (minutos estándar)" stroke={CHART.muted} strokeWidth={1.5} strokeDasharray="4 3" fill="none" dot={false} activeDot={activeDot} connectNulls={false} isAnimationActive={false} />
          </AreaChart>
        </ChartCard>

        <ChartCard title="Tendencia de Trabajo en Proceso" description="Unidades de Producción en flujo al cierre del día">
          <LineChart data={trends}>
            <CartesianGrid vertical={false} stroke={CHART.grid} />
            <XAxis dataKey="day" tickLine={false} axisLine={false} tick={axisTick} interval={1} />
            <YAxis tickLine={false} axisLine={false} width={28} tick={axisTick} domain={['dataMin - 4', 'dataMax + 4']} />
            <Tooltip content={<ChartTip formatter={(v) => `${v} UP`} />} />
            {wipNow != null && (
              <ReferenceLine y={wipNow} stroke={CHART.s2} strokeDasharray="4 3" label={{ value: `Hoy ${wipNow}`, position: 'insideTopRight', fontSize: 10, fill: CHART.s2 }} />
            )}
            <Line type="monotone" dataKey="wip" name="En proceso" stroke={CHART.s1} strokeWidth={2} dot={false} activeDot={activeDot} />
          </LineChart>
        </ChartCard>

        <section className="rounded-xl border bg-card p-4">
          <SectionHeader
            title="Tendencia de la Restricción"
            description={topLabel ? `${topLabel} fue la restricción ${top[1]}/${cTrend.length} días` : 'Estación restricción por día'}
          />
          <div className="mt-3 flex flex-wrap gap-1.5">
            {cTrend.map((d) => (
              <span key={d.day} title={`${d.day} · ${d.label}`} className="inline-flex flex-col items-center gap-1 rounded-md border bg-muted/30 px-2 py-1.5 text-[10px]">
                <span className={cn('h-2 w-8 rounded-full', STATION_BAR[d.station] || 'bg-slate-400')} />
                <span className="text-muted-foreground">{d.day}</span>
              </span>
            ))}
          </div>
          <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[10px] text-muted-foreground">
            {STATIONS.filter((s) => counts[s.id]).map((s) => (
              <span key={s.id} className="inline-flex items-center gap-1">
                <span className={cn('h-1.5 w-1.5 rounded-full', s.bar)} /> {s.label}
                <span className="font-mono font-semibold text-foreground">{counts[s.id]}</span>
              </span>
            ))}
          </div>
        </section>

        <ChartCard title="Tendencia de Retrabajo" description="% de Unidades de Producción con retrabajo">
          <BarChart data={trends} barCategoryGap="30%">
            <CartesianGrid vertical={false} stroke={CHART.grid} />
            <XAxis dataKey="day" tickLine={false} axisLine={false} tick={axisTick} interval={1} />
            <YAxis tickLine={false} axisLine={false} width={28} tick={axisTick} tickFormatter={(v) => `${v}%`} />
            <Tooltip cursor={{ fill: 'hsl(214 24% 93% / 0.6)' }} content={<ChartTip formatter={(v) => `${v}%`} />} />
            <Bar dataKey="rework" name="Retrabajo" fill={CHART.s2} radius={[4, 4, 0, 0]} />
          </BarChart>
        </ChartCard>

        <ChartCard title="Entregas a Tiempo" description={metaOtd == null ? '% de entregas dentro del compromiso (sin meta configurada)' : `% de entregas dentro del compromiso vs meta configurada (${metaOtd}%)`}>
          <LineChart data={trends}>
            <CartesianGrid vertical={false} stroke={CHART.grid} />
            <XAxis dataKey="day" tickLine={false} axisLine={false} tick={axisTick} interval={1} />
            <YAxis tickLine={false} axisLine={false} width={40} tick={axisTick} domain={[0, 100]} tickFormatter={(v) => `${v}%`} />
            <Tooltip content={<ChartTip formatter={(v) => `${v}%`} />} />
            {metaOtd != null && (
              <ReferenceLine y={metaOtd} stroke={CHART.muted} strokeDasharray="4 3" label={{ value: `Meta ${metaOtd}%`, position: 'insideTopRight', fontSize: 10, fill: CHART.muted }} />
            )}
            <Line type="monotone" dataKey="otd" name="Entregas a Tiempo" stroke={CHART.s3} strokeWidth={2} dot={false} activeDot={activeDot} />
          </LineChart>
        </ChartCard>
      </div>

      <FlowNote>
        Ley de Little: Tiempo de Ciclo ≈ Trabajo en Proceso ÷ Producción Diaria. Reducir el trabajo en proceso sin
        bajar la producción acorta el ciclo; los Días de Trabajo en Proceso son exactamente ese cociente. Series diarias
        registradas de los últimos {trends.length} días (zona del laboratorio). La Eficiencia de Flujo medida solo usa UP con
        «Iniciar en estación» en todas sus visitas; la estimada (minutos estándar) se rotula «est.» y nunca se mezcla con la medida.
      </FlowNote>
    </div>
  );
};

export default FlowAnalytics;
