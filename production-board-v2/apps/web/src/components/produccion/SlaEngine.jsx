import { useMemo, useState } from 'react';
import { History, Stethoscope } from 'lucide-react';
import { STATIONS } from '@/lib/orderConfig';
import { fmtHours, fmtMin } from '@/lib/flow';
import { cn } from '@/lib/utils';
import { sinCapacidad, AJUSTE_CAPACIDAD } from '@/lib/utilizacion';
import { TarjetaFaltaConfigurar } from '@/components/ui/falta-configurar';
import { Button } from '@/components/ui/button';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { CHART, SlaChip, FlowKpi, SectionHeader } from '@/components/flow/shared';

// Riesgo de entrega (SPEC-PRODUCCION RP-30). Sin notas de cálculo en pantalla (D-P7): la entrega estimada suma, desde ahora,
// la espera base y los minutos estándar de los pasos que faltan; el margen es la fecha compromiso menos esa entrega estimada.
// En riesgo cuando el margen es menor al umbral de plazos configurado; incumplido cuando es negativo.

const fmtDateTime = (ts) =>
  new Date(ts).toLocaleString('es-MX', { weekday: 'short', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }).replace(',', ' ·');
const margen = (h) => `${h < 0 ? '−' : ''}${fmtHours(Math.abs(h))}`;

const BUCKETS = [
  { id: 'neg', label: '< 0 h', test: (h) => h < 0, fill: CHART.bad },
  { id: 'b6', label: '0–6 h', test: (h) => h >= 0 && h < 6, fill: CHART.warn },
  { id: 'b18', label: '6–18 h', test: (h) => h >= 6 && h < 18, fill: '#f2c46d' },
  { id: 'b48', label: '18–48 h', test: (h) => h >= 18 && h < 48, fill: CHART.s1 },
  { id: 'gt', label: '> 48 h', test: (h) => h >= 48, fill: CHART.s3 },
];

const SlaEngine = ({ model, onOpenTimeline, onConfigurar }) => {
  const { sla } = model;
  const { atRisk, ordersAtRisk, committedPct, committedMin, prediccion, live } = sla;
  const [vista, setVista] = useState('unidad');
  const sinCap = sinCapacidad(model.capacity?.total);
  const ir = onConfigurar ? () => onConfigurar('estaciones') : undefined;

  const buckets = useMemo(
    () => BUCKETS.map((b, i) => ({ ...b, count: sla.buckets?.[i] ?? live.filter((u) => b.test(u.bufferH)).length })),
    [live, sla.buckets],
  );
  const totalBuckets = buckets.reduce((a, b) => a + b.count, 0);
  const ordenes = useMemo(() => [...ordersAtRisk].sort((a, b) => a.worstBuffer - b.worstBuffer), [ordersAtRisk]);

  return (
    <div className="flex-1 space-y-5 overflow-y-auto px-4 py-4 sm:px-6">
      <SectionHeader title="Riesgo de entrega" description="Fecha compromiso contra entrega estimada · margen por unidad de producción" />

      {sla.incompletas > 0 && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-[12.5px] text-amber-900" data-testid="aviso-estimacion-incompleta">
          <p className="flex-1">
            <span className="font-semibold">Estimación incompleta en {sla.incompletas} {sla.incompletas === 1 ? 'unidad' : 'unidades'}:</span> a algún paso que les falta no le has
            puesto tiempo. Usan el tiempo estándar de la estación.
          </p>
          {onConfigurar && <button type="button" className="font-medium text-primary hover:underline" onClick={() => onConfigurar('estaciones')}>Configurar tiempos</button>}
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <FlowKpi label="Órdenes en riesgo" value={sla.counts?.ordersAtRisk ?? ordersAtRisk.length} sub="contexto comercial" tone={ordersAtRisk.length ? 'amber' : 'emerald'} />
        <FlowKpi label="Unidades en riesgo" value={sla.counts?.atRisk ?? atRisk.length} sub={`de ${sla.counts?.live ?? live.length} en flujo`} tone={atRisk.length ? 'amber' : 'emerald'} />
        {sinCap ? (
          <TarjetaFaltaConfigurar label="Capacidad comprometida" que={AJUSTE_CAPACIDAD} onConfigurar={ir} testId="sla-comprometida-falta-configurar" />
        ) : (
          <FlowKpi label="Capacidad comprometida" value={`${committedPct}%`} sub={`${fmtMin(committedMin)} de proceso pendiente`} tone={committedPct >= 50 ? 'red' : committedPct >= 25 ? 'amber' : 'sky'} />
        )}
        {prediccion.predichas == null ? (
          <TarjetaFaltaConfigurar label="Probabilidad de cumplimiento" que="Umbral de incumplimiento (horas)" onConfigurar={ir} testId="sla-probabilidad-falta-configurar" />
        ) : (
          <FlowKpi
            label="Probabilidad de cumplimiento"
            value={prediccion.probabilidad == null ? '—' : `${Math.max(0, 100 - prediccion.probabilidad)}%`}
            sub={`${prediccion.incumplidas} incumplidas · ${prediccion.predichas} probables`}
            tone={prediccion.total == null ? undefined : prediccion.total ? 'red' : 'emerald'}
          />
        )}
      </div>

      <section className="rounded-xl border bg-card p-4" data-testid="margen-tramos">
        <SectionHeader title="Margen hasta la fecha compromiso" />
        <div className="mt-3 flex h-3 w-full overflow-hidden rounded-full bg-muted" role="img"
          aria-label={buckets.map((b) => `${b.label}: ${b.count}`).join(' · ')}>
          {totalBuckets > 0 && buckets.filter((b) => b.count > 0).map((b) => (
            <span key={b.id} style={{ width: `${(b.count / totalBuckets) * 100}%`, background: b.fill }} />
          ))}
        </div>
        <ul className="mt-2.5 flex flex-wrap gap-x-5 gap-y-1 text-[12px]">
          {buckets.map((b) => (
            <li key={b.id} className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full" style={{ background: b.fill }} aria-hidden="true" />
              <span className="text-muted-foreground">{b.label}</span>
              <span className="font-mono font-semibold">{b.count}</span>
            </li>
          ))}
        </ul>
      </section>

      <section className="rounded-xl border bg-card">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
          <SectionHeader title="Unidades en riesgo" description="menor margen primero" />
          <div className="flex items-center rounded-lg border bg-card p-0.5" role="group" aria-label="Agrupar riesgo">
            {[['unidad', 'Por unidad'], ['orden', 'Por orden']].map(([id, label]) => (
              <button key={id} type="button" aria-pressed={vista === id} onClick={() => setVista(id)}
                className={cn('h-7 rounded-md px-2.5 text-[12px] font-medium', vista === id ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-muted')}>
                {label}
              </button>
            ))}
          </div>
        </div>
        {atRisk.length === 0 ? (
          <p className="px-4 py-8 text-center text-[12.5px] text-muted-foreground">Sin unidades en riesgo. Todo el trabajo en proceso tiene margen suficiente.</p>
        ) : vista === 'unidad' ? (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="text-[11px]">Unidad</TableHead>
                <TableHead className="text-[11px]">Tipo</TableHead>
                <TableHead className="text-[11px]">Orden</TableHead>
                <TableHead className="text-[11px]">Dentista</TableHead>
                <TableHead className="text-[11px]">Estación actual</TableHead>
                <TableHead className="text-[11px]">Entrega estimada</TableHead>
                <TableHead className="text-[11px]">Fecha compromiso</TableHead>
                <TableHead className="text-right text-[11px]">Margen</TableHead>
                <TableHead className="text-[11px]">Estado</TableHead>
                <TableHead className="w-[90px]" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {atRisk.map((u) => {
                const neg = u.bufferH < 0;
                return (
                  <TableRow key={u.id} className={cn(neg && 'bg-red-50/40')}>
                    <TableCell className="py-2 font-mono text-[12px] font-semibold">{u.id}</TableCell>
                    <TableCell className="py-2 text-[12px]">{u.tipo}{u.detalle ? <span className="text-muted-foreground"> · {u.detalle}</span> : null}</TableCell>
                    <TableCell className="py-2 font-mono text-[12px]">{u.orderCode}</TableCell>
                    <TableCell className="py-2 text-[12px] text-muted-foreground"><span className="inline-flex items-center gap-1"><Stethoscope className="h-3 w-3" />{u.dentista}</span></TableCell>
                    <TableCell className="py-2 text-[12px]">{STATIONS[u.stationIndex]?.label || u.station}</TableCell>
                    <TableCell className={cn('py-2 font-mono text-[12px]', neg && 'text-red-700')}>
                      {fmtDateTime(u.etaTs)}
                      {u.estimacionIncompleta && <span className="block font-sans text-[11px] text-amber-700">estimación incompleta</span>}
                    </TableCell>
                    <TableCell className="py-2 font-mono text-[12px] text-muted-foreground">{fmtDateTime(u.dueTs)}</TableCell>
                    <TableCell className={cn('py-2 text-right font-mono text-[12.5px] font-semibold tabular-nums', neg ? 'text-red-700' : 'text-amber-700')}>{margen(u.bufferH)}</TableCell>
                    <TableCell className="py-2"><SlaChip sla={u.sla} /></TableCell>
                    <TableCell className="py-2 text-right">
                      <Button variant="outline" size="sm" className="h-7 gap-1 px-2 text-[11px]" onClick={() => onOpenTimeline?.(u)}><History className="h-3 w-3" /> Línea de tiempo</Button>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="text-[11px]">Orden</TableHead>
                <TableHead className="text-[11px]">Paciente</TableHead>
                <TableHead className="text-[11px]">Dentista</TableHead>
                <TableHead className="text-[11px]">Fecha compromiso</TableHead>
                <TableHead className="text-right text-[11px]">Menor margen</TableHead>
                <TableHead className="text-[11px]">Unidades en riesgo</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {ordenes.map((o) => (
                  <TableRow key={o.orderCode} className={cn(o.worstBuffer < 0 && 'bg-red-50/40')}>
                    <TableCell className="py-2 font-mono text-[12px] font-semibold">{o.orderCode}</TableCell>
                    <TableCell className="py-2 text-[12px]">{o.paciente}</TableCell>
                    <TableCell className="py-2 text-[12px] text-muted-foreground"><span className="inline-flex items-center gap-1"><Stethoscope className="h-3 w-3" />{o.dentista}</span></TableCell>
                    <TableCell className="py-2 font-mono text-[12px] text-muted-foreground">{fmtDateTime(o.dueTs)}</TableCell>
                    <TableCell className={cn('py-2 text-right font-mono text-[12.5px] font-semibold tabular-nums', o.worstBuffer < 0 ? 'text-red-700' : 'text-amber-700')}>{margen(o.worstBuffer)}</TableCell>
                    <TableCell className="py-2">
                      <div className="flex flex-wrap gap-1">
                        {o.units.map((u) => (
                          <button key={u.id} type="button" onClick={() => onOpenTimeline?.(u)} title={`${u.tipo} · ver detalle`}
                            className="rounded-full border bg-muted/40 px-2 py-0.5 font-mono text-[11px] font-medium hover:border-primary/40 hover:text-primary">{u.id}</button>
                        ))}
                      </div>
                    </TableCell>
                  </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </section>
    </div>
  );
};

export default SlaEngine;
