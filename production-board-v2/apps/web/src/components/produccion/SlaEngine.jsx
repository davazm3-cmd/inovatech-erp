import { useMemo } from 'react';
import { History, ClipboardList, Boxes, Gauge, AlertOctagon, Stethoscope } from 'lucide-react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Cell,
} from 'recharts';
import { STATIONS } from '@/lib/orderConfig';
import { PLAZOS } from '@/data/flow';
import { fmtHours, fmtMin } from '@/lib/flow';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { CHART, SlaChip, FlowKpi, SectionHeader, FlowNote, ChartTip } from '@/components/flow/shared';

const fmtDateTime = (ts) =>
  new Date(ts).toLocaleString('es-MX', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }).replace(',', ' ·');

const BUCKETS = [
  { id: 'neg', label: '< 0 h', test: (h) => h < 0, fill: CHART.bad },
  { id: 'b6', label: '0–6 h', test: (h) => h >= 0 && h < 6, fill: CHART.warn },
  { id: 'b18', label: '6–18 h', test: (h) => h >= 6 && h < 18, fill: CHART.warn },
  { id: 'b48', label: '18–48 h', test: (h) => h >= 18 && h < 48, fill: CHART.s1 },
  { id: 'gt', label: '> 48 h', test: (h) => h >= 48, fill: CHART.s1 },
];

const SlaEngine = ({ model, onOpenTimeline }) => {
  const { sla } = model;
  const { atRisk, ordersAtRisk, committedPct, committedMin, prediccion, live } = sla;

  const buckets = useMemo(
    () => BUCKETS.map((b) => ({ ...b, count: sla.buckets?.[BUCKETS.indexOf(b)] ?? live.filter((u) => b.test(u.bufferH)).length })),
    [live, sla.buckets],
  );

  return (
    <div className="flex-1 space-y-5 overflow-y-auto px-4 py-4 sm:px-6">
      <SectionHeader
        title="Riesgo de Entrega"
        description="Fecha compromiso vs ETA real · buffer disponible por Unidad de Producción · probabilidad de cumplimiento"
      />

      {sla.incompletas > 0 && (
        <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] leading-relaxed text-amber-800" data-testid="aviso-estimacion-incompleta">
          <span className="font-semibold">Estimación incompleta en {sla.incompletas} {sla.incompletas === 1 ? 'unidad' : 'unidades'}:</span> algún paso que les falta no tiene
          tiempo en Configuración → Estaciones y rutas → Tiempos de producción. Su ETA usa el tiempo estándar de la estación.
        </p>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <FlowKpi label="Órdenes en riesgo" value={sla.counts?.ordersAtRisk ?? ordersAtRisk.length} sub="contexto comercial" icon={ClipboardList} tone={ordersAtRisk.length ? 'amber' : 'emerald'} />
        <FlowKpi label="Unidades en riesgo" value={sla.counts?.atRisk ?? atRisk.length} sub={`de ${sla.counts?.live ?? live.length} en flujo`} icon={Boxes} tone={atRisk.length ? 'amber' : 'emerald'} />
        <FlowKpi label="Capacidad comprometida" value={`${committedPct}%`} sub={`${fmtMin(committedMin)} de proceso pendiente`} icon={Gauge} tone={committedPct >= 50 ? 'red' : committedPct >= 25 ? 'amber' : 'sky'} />
        <FlowKpi
          label="Probabilidad de Cumplimiento"
          value={prediccion.probabilidad == null ? '—' : `${Math.max(0, 100 - prediccion.probabilidad)}%`}
          sub={prediccion.predichas == null ? `${prediccion.incumplidas} incumplidas · umbral de incumplimiento sin configurar`
            : `${prediccion.incumplidas} incumplidas · ${prediccion.predichas} probables`}
          icon={AlertOctagon}
          tone={prediccion.total == null ? 'slate' : prediccion.total ? 'red' : 'emerald'}
        />
      </div>

      {/* Distribución de buffer */}
      <section className="rounded-xl border bg-card p-4">
        <SectionHeader title="Distribución de buffer" description="Unidades de Producción por buffer disponible hasta la fecha compromiso" />
        <div className="mt-3 h-40">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={buckets} barCategoryGap="30%">
              <CartesianGrid vertical={false} stroke={CHART.grid} />
              <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: CHART.muted }} />
              <YAxis allowDecimals={false} tickLine={false} axisLine={false} width={28} tick={{ fontSize: 11, fill: CHART.muted }} />
              <Tooltip cursor={{ fill: 'hsl(214 24% 93% / 0.6)' }} content={<ChartTip formatter={(v) => `${v} UP`} />} />
              <Bar dataKey="count" name="Unidades" radius={[4, 4, 0, 0]}>
                {buckets.map((b) => (
                  <Cell key={b.id} fill={b.fill} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      </section>

      {/* Tabla de unidades en riesgo */}
      <section className="rounded-xl border bg-card">
        <div className="border-b px-4 py-3">
          <SectionHeader title="Unidades en riesgo" description="Ordenadas por buffer disponible (menor primero)" />
        </div>
        {atRisk.length === 0 ? (
          <p className="px-4 py-8 text-center text-[12px] text-muted-foreground">Sin unidades en riesgo. Todo el trabajo en proceso tiene buffer suficiente.</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="text-[11px]">Unidad</TableHead>
                <TableHead className="text-[11px]">Tipo</TableHead>
                <TableHead className="text-[11px]">Orden</TableHead>
                <TableHead className="text-[11px]">Dentista</TableHead>
                <TableHead className="text-[11px]">Estación actual</TableHead>
                <TableHead className="text-[11px]">ETA</TableHead>
                <TableHead className="text-[11px]">Fecha compromiso</TableHead>
                <TableHead className="text-right text-[11px]">Buffer Disponible</TableHead>
                <TableHead className="text-[11px]">Estado de Compromiso</TableHead>
                <TableHead className="w-[90px]" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {atRisk.map((u) => {
                const st = STATIONS[u.stationIndex];
                const neg = u.bufferH < 0;
                return (
                  <TableRow key={u.id} className={cn(neg && 'bg-red-50/40')}>
                    <TableCell className="py-2 font-mono text-[12px] font-semibold">{u.id}</TableCell>
                    <TableCell className="py-2 text-[11px]">{u.tipo}{u.detalle ? <span className="text-muted-foreground"> · {u.detalle}</span> : null}</TableCell>
                    <TableCell className="py-2 font-mono text-[11px]">{u.orderCode}</TableCell>
                    <TableCell className="py-2 text-[11px] text-muted-foreground">
                      <span className="inline-flex items-center gap-1"><Stethoscope className="h-3 w-3" />{u.dentista}</span>
                    </TableCell>
                    <TableCell className="py-2 text-[11px]">{st?.label || u.station}</TableCell>
                    <TableCell className={cn('py-2 font-mono text-[11px]', neg && 'text-red-700')}>
                      {fmtDateTime(u.etaTs)}
                      {u.estimacionIncompleta && <span className="block font-sans text-[10px] text-amber-700">estimación incompleta</span>}
                    </TableCell>
                    <TableCell className="py-2 font-mono text-[11px] text-muted-foreground">{fmtDateTime(u.dueTs)}</TableCell>
                    <TableCell className={cn('py-2 text-right font-mono text-[12px] font-semibold tabular-nums', neg ? 'text-red-700' : 'text-amber-700')}>
                      {neg ? '−' : ''}{fmtHours(Math.abs(u.bufferH))}
                    </TableCell>
                    <TableCell className="py-2"><SlaChip sla={u.sla} /></TableCell>
                    <TableCell className="py-2 text-right">
                      <Button variant="outline" size="sm" className="h-7 gap-1 px-2 text-[11px]" onClick={() => onOpenTimeline?.(u)}>
                        <History className="h-3 w-3" /> Línea de tiempo
                      </Button>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </section>

      {/* Órdenes en riesgo */}
      <section className="space-y-3">
        <SectionHeader title="Órdenes en riesgo" description="Agrupación comercial: una orden está en riesgo si cualquiera de sus Unidades de Producción lo está" />
        {ordersAtRisk.length === 0 ? (
          <p className="rounded-xl border bg-card px-4 py-8 text-center text-[12px] text-muted-foreground">Sin órdenes en riesgo.</p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {ordersAtRisk.map((o) => {
              const neg = o.worstBuffer < 0;
              return (
                <div key={o.orderCode} className={cn('rounded-xl border bg-card p-3.5', neg ? 'border-l-[3px] border-l-red-500' : 'border-l-[3px] border-l-amber-500')}>
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-mono text-[13px] font-bold">{o.orderCode}</p>
                      <p className="truncate text-[11px] text-foreground/80">{o.paciente}</p>
                      <p className="inline-flex items-center gap-1 truncate text-[11px] text-muted-foreground"><Stethoscope className="h-3 w-3" />{o.dentista}</p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="text-[10px] uppercase tracking-[0.06em] text-muted-foreground">Peor buffer</p>
                      <p className={cn('font-mono text-[13px] font-semibold tabular-nums', neg ? 'text-red-700' : 'text-amber-700')}>
                        {neg ? '−' : ''}{fmtHours(Math.abs(o.worstBuffer))}
                      </p>
                    </div>
                  </div>
                  <p className="mt-2 text-[10px] text-muted-foreground">
                    {o.units.length} {o.units.length > 1 ? 'unidades' : 'unidad'} en riesgo · fecha compromiso {fmtDateTime(o.dueTs)}
                  </p>
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    {o.units.map((u) => (
                      <button
                        key={u.id}
                        type="button"
                        onClick={() => onOpenTimeline?.(u)}
                        className="rounded-full border bg-muted/40 px-2 py-0.5 font-mono text-[10px] font-medium transition-colors hover:border-primary/40 hover:text-primary"
                        title={`${u.tipo} · abrir línea de tiempo`}
                      >
                        {u.id}
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <FlowNote>
        ETA (estimación) = ahora + Σ (espera base configurada + minutos estándar) de los nodos que faltan, incluido el actual.
        Buffer Disponible = Fecha compromiso − ETA. En riesgo cuando el buffer es menor a {PLAZOS.umbralRiesgoH ?? '—'} h
        (configuración de plazos); incumplido cuando es negativo. UP y fechas registradas en la base.
      </FlowNote>
    </div>
  );
};

export default SlaEngine;
