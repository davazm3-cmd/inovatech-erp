import { useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import {
  LineChart,
  Line,
  BarChart,
  Bar,
  CartesianGrid,
  XAxis,
  YAxis,
  Tooltip,
  Legend,
  ResponsiveContainer,
  ReferenceLine,
} from 'recharts';
import { Activity, Timer, Gauge, AlertTriangle, Sparkles, FlaskConical, Lightbulb, Play, RotateCcw, CalendarCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Slider } from '@/components/ui/slider';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { cn } from '@/lib/utils';
import { useApiQuery, useCommand } from '@/lib/useApi';
import { describeError } from '@/lib/api';
import { flowTrends, constraintTrend, fmtHours, fmtMXN, fmtDays, scoreTone, stationLabel } from '@/lib/flow';
import { FLOW_COSTS, RESTRICCIONES, STATION_FLOW } from '@/data/flow';
import {
  ESCENARIO_BASE, entradasSimulacion, cuelloDeBotella, simular, recomendaciones, describirPreset, REGLAS_RECOMENDACION, MAX_RECOMENDACIONES,
} from '@/lib/simulacion';
import { textoUtilizacion, sinCapacidad, TEXTO_SIN_CAPACIDAD } from '@/lib/utilizacion';
import { FlowKpi, SectionHeader, FlowNote, ChartTip, ScoreBar, Delta, CHART, TONE, LEYENDA } from '@/components/flow/shared';
import { Section, AvisoSinDatos, fechaCorta, instante, pct } from './shared.jsx';

// ── Inteligencia Operacional ───────────────────────────────────────────────────────────────────────────
// Lee el modelo de flujo REAL del tablero (UP, eventos, capacidad y restricción con la configuración vigente) y la
// lectura /inteligencia/operacional (pronóstico semanal, su precisión con instantáneas guardadas y retrabajos activos).
// Lo que es estimación se rotula y declara su fórmula. BI solo recomienda; nada aquí escribe en Producción.

const round1 = (n) => Math.round(n * 10) / 10;
const AXIS = { fontSize: 11, fill: CHART.muted }; // H-109: ejes a 11 px
const Card = ({ children, className, ...rest }) => <div className={cn('rounded-xl border bg-card p-4', className)} {...rest}>{children}</div>;
const kpiDe = (model, id) => model?.kpis?.find((k) => k.id === id);

// ── (a) Producción ────────────────────────────────────────────────────────────────────────────────────
const ThroughputAnalytics = ({ model, precision }) => {
  const hist = flowTrends();
  const data = useMemo(() => hist.map((d, i) => {
    const w = hist.slice(Math.max(0, i - 6), i + 1);
    return { day: d.day, throughput: d.throughput, ma7: round1(w.reduce((a, x) => a + x.throughput, 0) / w.length) };
  }), [hist]);
  const tp = kpiDe(model, 'throughput'), otd = kpiDe(model, 'otd'), duwot = kpiDe(model, 'duwot');
  return (
    <Section title="Producción" description={`Unidades de Producción entregadas por día (últimos ${hist.length} días) · media móvil de 7 días`}>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <FlowKpi label={tp.label} value={tp.display} sub={tp.hint} delta={tp.delta} good={tp.good} icon={Activity} />
        <FlowKpi label={otd.label} value={otd.display} sub="vs. fecha compromiso · 7 días" delta={otd.delta} good={otd.good} icon={Gauge} />
        <FlowKpi label={duwot.label} value={duwot.display} sub="Trabajo en proceso ÷ producción diaria" icon={Timer} />
        <div className="flex min-w-0" data-precision-pronostico={precision?.estado === 'ok' ? precision.valor : ''} title={precision?.formula}>
          <FlowKpi className="min-w-0 flex-1" label="Precisión del Pronóstico" value={precision?.estado === 'ok' ? pct(precision.valor) : '—'}
            sub={precision?.estado === 'ok' ? precision.cobertura : 'Sin historial: requiere semanas cerradas con pronóstico registrado'} icon={Sparkles} />
        </div>
      </div>
      <Card>
        {!hist.length ? <AvisoSinDatos>Sin historial de flujo disponible (requiere lectura de Producción).</AvisoSinDatos> : (
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={data} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
                <CartesianGrid stroke={CHART.grid} vertical={false} />
                <XAxis dataKey="day" tick={AXIS} tickLine={false} axisLine={false} interval="preserveStartEnd" />
                <YAxis tick={AXIS} tickLine={false} axisLine={false} domain={[0, 'dataMax + 1']} allowDecimals={false} />
                <Tooltip content={<ChartTip formatter={(v) => `${v} UP`} />} cursor={{ stroke: CHART.grid }} />
                <Legend iconType="plainline" {...LEYENDA} />
                <Line type="monotone" dataKey="throughput" name="Producción Diaria" stroke={CHART.s1} strokeWidth={2} dot={false} activeDot={{ r: 4 }} />
                <Line type="monotone" dataKey="ma7" name="Media móvil 7d" stroke={CHART.s2} strokeWidth={2} strokeDasharray="4 3" dot={false} activeDot={{ r: 4 }} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        )}
      </Card>
    </Section>
  );
};

// ── (b) Tiempo de Ciclo ───────────────────────────────────────────────────────────────────────────────
const LeadTimeAnalytics = ({ model }) => {
  // El historial (enlace vivo) cambia de referencia en cada lectura del tablero: se recalcula con él.
  const hist = flowTrends();
  const data = useMemo(() => hist.filter((d) => d.leadTime != null).map((d) => ({ day: d.day, leadTime: d.leadTime })), [hist]);
  const rows = useMemo(() => {
    const list = model.stations.filter((s) => s.wip > 0).map((s) => ({ id: s.id, label: s.label, h: s.waitH + s.processMin / 60, waitH: s.waitH, processMin: s.processMin }));
    const total = list.reduce((a, r) => a + r.h, 0) || 1;
    return list.map((r) => ({ ...r, pct: Math.round((r.h / total) * 100) })).sort((a, b) => b.h - a.h);
  }, [model.stations]);
  const lt = kpiDe(model, 'leadTime');
  return (
    <Section title="Tiempo de Ciclo" description="Ingreso → entrega de las UP entregadas · contribución por estación de las UP en proceso (espera registrada + tiempo estándar)">
      <div className="grid gap-3 lg:grid-cols-5">
        <Card className="lg:col-span-3">
          <div className="flex items-baseline justify-between">
            <p className="text-[11px] font-medium text-muted-foreground">Tiempo de Ciclo promedio (días, 7 días)</p>
            <p className="font-mono text-lg font-semibold tabular-nums">{lt.display} <Delta delta={lt.delta} good={lt.good} suffix="d" /></p>
          </div>
          <div className="mt-2 h-44">
            {!data.length ? <AvisoSinDatos>Sin UP entregadas en el historial.</AvisoSinDatos> : (
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={data} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
                  <CartesianGrid stroke={CHART.grid} vertical={false} />
                  <XAxis dataKey="day" tick={AXIS} tickLine={false} axisLine={false} interval="preserveStartEnd" />
                  <YAxis tick={AXIS} tickLine={false} axisLine={false} domain={['dataMin - 0.5', 'dataMax + 0.5']} tickFormatter={(v) => v.toFixed(1)} />
                  <Tooltip content={<ChartTip formatter={(v) => `${v} d`} />} cursor={{ stroke: CHART.grid }} />
                  <Line type="monotone" dataKey="leadTime" name="Tiempo de Ciclo" stroke={CHART.s4} strokeWidth={2} dot={{ r: 2 }} activeDot={{ r: 4 }} />
                </LineChart>
              </ResponsiveContainer>
            )}
          </div>
        </Card>
        <Card className="p-0 lg:col-span-2">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="text-[11px]">Estación</TableHead>
                <TableHead className="text-right text-[11px]">Espera</TableHead>
                <TableHead className="text-right text-[11px]" title="Minutos estándar del nodo actual (configuración de la ruta): estimación">Estándar</TableHead>
                <TableHead className="text-right text-[11px]">% Ciclo</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {!rows.length && <TableRow><TableCell colSpan={4} className="py-3 text-center text-[11px] text-muted-foreground">Sin UP en proceso</TableCell></TableRow>}
              {rows.map((r) => (
                <TableRow key={r.id}>
                  <TableCell className="py-1.5 text-[12px] font-medium">{r.label}</TableCell>
                  <TableCell className="py-1.5 text-right font-mono text-[11px] tabular-nums">{fmtHours(r.waitH)}</TableCell>
                  <TableCell className="py-1.5 text-right font-mono text-[11px] tabular-nums">{r.processMin}m</TableCell>
                  <TableCell className="py-1.5 text-right">
                    <span className="inline-flex items-center gap-1.5">
                      <span className="h-1.5 w-12 overflow-hidden rounded-full bg-muted"><span className="block h-full rounded-full" style={{ width: `${r.pct}%`, background: CHART.s4 }} /></span>
                      <span className="w-7 font-mono text-[11px] tabular-nums">{r.pct}%</span>
                    </span>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      </div>
    </Section>
  );
};

// ── (c) Capacidad ─────────────────────────────────────────────────────────────────────────────────────
const CapacityAnalytics = ({ model, umbrales }) => {
  const data = model.stations.filter((s) => s.configurada).map((s) => ({ name: s.label, utilizada: s.capacityUsed, total: s.capacityTotal }));
  const cap = model.capacity;
  const minimo = umbrales?.capacidad_libre_minima_up;
  return (
    <Section title="Capacidad" description="Capacidad utilizada (procesadas hoy + en proceso) vs. capacidad diaria configurada, por estación (UP/día)">
      <div className="grid gap-3 lg:grid-cols-4">
        <div className="grid grid-cols-2 gap-3 lg:col-span-1 lg:grid-cols-1">
          <FlowKpi label="Utilización sistema" value={textoUtilizacion(cap.utilization, cap.total)} sub={sinCapacidad(cap.total) ? `Utilizada ${cap.used} UP` : `Utilizada ${cap.used} ÷ Total ${cap.total} UP × 100`} />
          <FlowKpi label="Capacidad libre" value={`${cap.free} UP`} sub={`Disponible ${cap.available} − Reservada ${cap.reserved}${minimo != null ? ` · mínimo ${minimo}` : ''}`}
            tone={minimo == null ? undefined : cap.free < minimo ? 'amber' : 'emerald'} />
        </div>
        <Card className="lg:col-span-3">
          {!data.length ? <AvisoSinDatos>Sin capacidad configurada por estación (produccion.capacidad).</AvisoSinDatos> : (
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data} margin={{ top: 8, right: 12, left: -16, bottom: 0 }} barGap={2}>
                  <CartesianGrid stroke={CHART.grid} vertical={false} />
                  <XAxis dataKey="name" tick={AXIS} tickLine={false} axisLine={false} />
                  <YAxis tick={AXIS} tickLine={false} axisLine={false} allowDecimals={false} />
                  <Tooltip content={<ChartTip formatter={(v) => `${v} UP`} />} cursor={{ fill: 'hsl(214 24% 93% / 0.5)' }} />
                  <Legend iconType="circle" {...LEYENDA} />
                  <Bar dataKey="total" name="Capacidad total" fill={CHART.s3} radius={[4, 4, 0, 0]} />
                  <Bar dataKey="utilizada" name="Utilizada" fill={CHART.s1} radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </Card>
      </div>
    </Section>
  );
};

// ── (d) Restricciones ────────────────────────────────────────────────────────────────────────────────
const BottleneckIntelligence = ({ model }) => {
  const top3 = [...model.stations].filter((s) => s.configurada).sort((a, b) => b.constraintScore - a.constraintScore).slice(0, 3);
  const trend = constraintTrend();
  const dias = flowTrends().length;
  const freq = Object.entries(trend.reduce((acc, d) => ({ ...acc, [d.station]: (acc[d.station] || 0) + 1 }), {}))
    .map(([station, n]) => ({ station, label: trend.find((t) => t.station === station)?.label || station, n, pct: Math.round((n / Math.max(dias, 1)) * 100) }))
    .sort((a, b) => b.n - a.n);
  return (
    <Section title="Restricciones" description={`Top 3 estaciones por Índice de Restricción (pesos configurados) · frecuencia como restricción en los últimos ${dias} días`}>
      {!top3.length ? <AvisoSinDatos>Sin capacidad configurada: el índice de restricción no se calcula.</AvisoSinDatos> : (
        <div className="grid gap-3 lg:grid-cols-3">
          {top3.map((s, i) => (
            <Card key={s.id} className={cn(i === 0 && 'border-red-200')}>
              <div className="flex items-center justify-between">
                <p className="text-[11px] font-medium text-muted-foreground">#{i + 1} · {i === 0 ? 'Restricción activa' : 'Siguiente'}</p>
                {sinCapacidad(s.capacityTotal)
                  ? <span className="font-mono text-[11px] font-semibold text-muted-foreground">{TEXTO_SIN_CAPACIDAD}</span>
                  : <span className={cn('font-mono text-[11px] font-semibold', TONE[s.saturacion.tone].text)} title={`Utilización ${s.capacityUsed} ÷ ${s.capacityTotal} × 100`}>{s.utilization}% · {s.saturacion.label}</span>}
              </div>
              <p className="mt-1 text-base font-bold tracking-tight">{s.label}</p>
              <ScoreBar score={s.constraintScore} tone={scoreTone(s.constraintScore)} className="mt-2" />
              <p className="mt-2 text-[11px] text-muted-foreground">En proceso {s.wip} · espera {fmtHours(s.waitH)} · riesgo de entrega {s.slaRisk}</p>
              {s.accion && (
                <p className="mt-2 rounded-md border bg-muted/40 px-2 py-1.5 text-[11px] leading-snug">
                  <Lightbulb className="mr-1 inline h-3 w-3 text-amber-700" />{s.accion.accion}
                  {s.accion.impacto && s.accion.impacto !== '—' && <span className="font-mono text-emerald-700"> {s.accion.impacto}</span>}
                </p>
              )}
            </Card>
          ))}
        </div>
      )}
      <Card>
        <p className="text-[11px] font-medium text-muted-foreground">Frecuencia como restricción · últimos {dias} días (estación con mayor carga relativa de cada día)</p>
        {!freq.length ? <p className="mt-2 text-[11px] text-muted-foreground">Sin salidas registradas en el historial.</p> : (
          <>
            <div className="mt-2 space-y-1.5">
              {freq.map((f) => (
                <div key={f.station} className="flex items-center gap-2 text-[11px]">
                  <span className="w-24 truncate font-medium">{f.label}</span>
                  <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted"><span className="block h-full rounded-full" style={{ width: `${f.pct}%`, background: CHART.s2 }} /></span>
                  <span className="w-16 text-right font-mono tabular-nums">{f.n}/{dias} d</span>
                </div>
              ))}
            </div>
            <p className="mt-2 text-[11px] text-muted-foreground">Una restricción estable es diseñable: si {freq[0].label} limita el {freq[0].pct}% de los días, el sistema debe subordinarse a ella.</p>
          </>
        )}
      </Card>
    </Section>
  );
};

// ── (d') Retrabajo ───────────────────────────────────────────────────────────────────────────────────
const ReworkAnalytics = ({ model, activos, umbrales }) => {
  const kpi = kpiDe(model, 'rework');
  const hist = flowTrends();
  const data = useMemo(() => hist.map((d) => ({ day: d.day, rework: d.rework })), [hist]);
  const costo = FLOW_COSTS.disponible ? activos.length * FLOW_COSTS.costoRetrabajoPU : null;
  const umbral = umbrales?.retrabajo_wip_pct;
  return (
    <Section title="Retrabajo" description="% del trabajo en proceso con retrabajo activo · tendencia diaria · registros abiertos en Calidad">
      <div className="grid gap-3 lg:grid-cols-5">
        <div className="grid grid-cols-2 gap-3 lg:col-span-2 lg:grid-cols-1">
          <FlowKpi label={kpi.label} value={kpi.display} sub={`${kpi.hint}${umbral != null ? ` · umbral ${umbral}%` : ''}`} icon={RotateCcw}
            tone={umbral != null && kpi.value > umbral ? 'amber' : undefined} />
          <FlowKpi label="Costo de retrabajo (estimación)" value={costo == null ? '—' : fmtMXN(costo)}
            sub={costo == null ? 'Requiere permiso de economía y costo de referencia configurado' : `${activos.length} activo(s) × ${fmtMXN(FLOW_COSTS.costoRetrabajoPU)} (costo de referencia configurado)`}
            tone={costo ? 'amber' : undefined} />
        </div>
        <Card className="lg:col-span-3">
          <p className="text-[11px] font-medium text-muted-foreground">Retrabajos abiertos por día ÷ trabajo en proceso al cierre (%)</p>
          <div className="mt-2 h-40">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
                <CartesianGrid stroke={CHART.grid} vertical={false} />
                <XAxis dataKey="day" tick={AXIS} tickLine={false} axisLine={false} interval="preserveStartEnd" />
                <YAxis tick={AXIS} tickLine={false} axisLine={false} unit="%" />
                <Tooltip content={<ChartTip formatter={(v) => `${v}%`} />} cursor={{ fill: 'hsl(214 24% 93% / 0.5)' }} />
                <Bar dataKey="rework" name="Retrabajo" fill={CHART.s2} radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
      </div>
      <Card className="p-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="text-[11px]">Retrabajo</TableHead>
              <TableHead className="text-[11px]">Orden · UP</TableHead>
              <TableHead className="text-[11px]">Estación</TableHead>
              <TableHead className="text-[11px]">Motivo</TableHead>
              <TableHead className="text-right text-[11px]">Abierto</TableHead>
              <TableHead className="text-right text-[11px]">Estado</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {!activos.length && <TableRow><TableCell colSpan={6} className="py-3 text-center text-[11px] text-muted-foreground">Sin retrabajos activos</TableCell></TableRow>}
            {activos.map((r) => (
              <TableRow key={r.code} data-retrabajo={r.code}>
                <TableCell className="py-2 font-mono text-[12px] font-semibold">{r.code}</TableCell>
                <TableCell className="py-2 font-mono text-[12px]">{r.folio} · {r.unidad}</TableCell>
                <TableCell className="py-2 text-[12px]">{r.estacion_label}</TableCell>
                <TableCell className="py-2 text-[11px] text-muted-foreground">{r.motivo}</TableCell>
                <TableCell className="py-2 text-right text-[11px] tabular-nums">{r.dias} d</TableCell>
                <TableCell className="py-2 text-right text-[11px]">{r.estado === 'en_proceso' ? 'En proceso' : 'Pendiente'}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>
    </Section>
  );
};

// ── (e) Pronóstico ───────────────────────────────────────────────────────────────────────────────────
const Forecasting = ({ model, data, gestionar, onChanged, umbrales }) => {
  const { enviarComando } = useCommand();
  const [busy, setBusy] = useState(false);
  const p = data.pronostico;
  const wip = kpiDe(model, 'wip').value;
  const tono = (v) => {
    const u = umbrales?.precision_pronostico_pct;
    if (v == null || !u) return CHART.muted;
    return Number(v) >= u.buena ? CHART.good : Number(v) >= u.aceptable ? CHART.warn : CHART.bad;
  };
  const registrar = async () => {
    setBusy(true);
    try {
      const r = await enviarComando('/inteligencia/pronosticos', { semana_inicio: p.proxima.inicio });
      toast.success(`Pronóstico registrado para la semana del ${fechaCorta(r.semana_inicio)}: ${r.pronostico} UP`);
      onChanged();
    } catch (e) {
      toast.error(describeError(e));
      onChanged();
    } finally {
      setBusy(false);
    }
  };
  if (!p.configurado) return <Section title="Pronóstico" description="Producción semanal proyectada y precisión histórica"><AvisoSinDatos>{p.detalle}</AvisoSinDatos></Section>;
  const diario = Number(p.promedio) / 7;
  return (
    <Section title="Pronóstico" description="Pronóstico semanal (estimación) e historial de precisión con instantáneas registradas antes de cada semana">
      <div className="grid gap-3 lg:grid-cols-3">
        <Card>
          <p className="text-[11px] font-medium text-muted-foreground">Producción proyectada · semana del {fechaCorta(p.proxima.inicio)} <span className="text-violet-700">(estimación)</span></p>
          <p className="mt-1.5 font-mono text-3xl font-semibold tabular-nums tracking-tight" data-pronostico={p.proyectado}>{p.proyectado} <span className="text-sm font-normal text-muted-foreground">UP</span></p>
          <p className="mt-1 text-[11px] text-muted-foreground">{p.formula} Promedio: {p.promedio} UP/semana.</p>
          <p className="mt-2 text-[10px] text-muted-foreground">Base: {p.base.map((s) => `${fechaCorta(s.inicio)} ${s.entregadas}`).join(' · ')}</p>
          {diario > 0 && (
            <p className="mt-3 text-[11px]">
              Con un trabajo en proceso de <span className="font-mono font-semibold">{wip}</span> UP, el flujo se vaciaría en ≈ <span className="font-mono font-semibold">{round1(wip / diario)}</span> días
              al ritmo del promedio (estimación, sin demanda nueva).
            </p>
          )}
          <div className="mt-3 border-t pt-3 text-[11px]">
            {p.registrado ? (
              <p className="inline-flex items-center gap-1.5 text-emerald-700" data-registrado={p.registrado.inicio}>
                <CalendarCheck className="h-3.5 w-3.5" /> Registrado {instante(p.registrado.registrado_at)} por {p.registrado.registrado_por}: {p.registrado.pronostico} UP
              </p>
            ) : gestionar ? (
              <Button size="sm" variant="outline" className="h-7 gap-1.5 text-xs" onClick={registrar} disabled={busy}>
                <CalendarCheck className="h-3.5 w-3.5" /> {busy ? 'Registrando…' : 'Registrar pronóstico de la semana'}
              </Button>
            ) : (
              <p className="text-muted-foreground">Pronóstico de la próxima semana aún no registrado (requiere gestión de Inteligencia).</p>
            )}
          </div>
        </Card>
        <Card className="p-0 lg:col-span-2">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="text-[11px]">Semana</TableHead>
                <TableHead className="text-right text-[11px]">Pronóstico</TableHead>
                <TableHead className="text-right text-[11px]">Real</TableHead>
                <TableHead className="text-right text-[11px]">Desvío</TableHead>
                <TableHead className="text-right text-[11px]">Precisión</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {!data.precision.historial.length && (
                <TableRow><TableCell colSpan={5} className="py-3 text-center text-[11px] text-muted-foreground">Sin historial: la precisión se mide cuando cierra una semana con pronóstico registrado.</TableCell></TableRow>
              )}
              {data.precision.historial.map((r) => (
                <TableRow key={r.id} data-semana={r.inicio} data-cerrada={r.cerrada ? 'si' : 'no'} data-precision={r.precision ?? ''} data-real={r.real ?? ''}>
                  <TableCell className="py-2 text-[12px] font-medium">{fechaCorta(r.inicio)}</TableCell>
                  <TableCell className="py-2 text-right font-mono text-[12px] tabular-nums">{r.pronostico}</TableCell>
                  <TableCell className="py-2 text-right font-mono text-[12px] tabular-nums">{r.cerrada ? r.real : 'por cerrar'}</TableCell>
                  <TableCell className={cn('py-2 text-right font-mono text-[12px] tabular-nums', r.desvio != null && Number(r.desvio) < 0 ? 'text-red-700' : 'text-emerald-700')}>
                    {r.desvio == null ? '—' : `${Number(r.desvio) > 0 ? '+' : ''}${r.desvio}`}
                  </TableCell>
                  <TableCell className="py-2 text-right">
                    {r.precision == null ? (
                      <span className="text-[11px] text-muted-foreground" title={r.motivo === 'pronostico_cero' ? 'Pronóstico 0: la fórmula divide entre el pronóstico; la semana no cuenta en el promedio' : 'La semana no ha cerrado: no cuenta en el promedio'}>
                        {r.motivo === 'pronostico_cero' ? 'sin precisión (pronóstico 0)' : '—'}
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5">
                        <span className="h-1.5 w-16 overflow-hidden rounded-full bg-muted"><span className="block h-full rounded-full" style={{ width: `${r.precision}%`, background: tono(r.precision) }} /></span>
                        <span className="w-12 font-mono text-[12px] tabular-nums">{pct(r.precision)}</span>
                      </span>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      </div>
      <FlowNote>
        Precisión por semana CERRADA (su último día ya pasó) con pronóstico registrado antes de empezar: máx(0, (1 − |real − pronóstico| ÷ pronóstico) × 100),
        donde real = UP entregadas en la semana (zona del laboratorio). Las semanas abiertas y las de pronóstico 0 (la fórmula divide entre el pronóstico) no
        cuentan. El indicador promedia las semanas con precisión ({data.precision.semanas_cerradas}
        {data.precision.semanas_excluidas ? `; ${data.precision.semanas_excluidas} excluida(s) por pronóstico 0` : ''}) entre las 26 instantáneas más recientes.
      </FlowNote>
    </Section>
  );
};

// ── (g) Simulación: modelo de flujo declarado (Ley de Little) con entradas reales ──────────────────────
// Estimación por diseño. Las fórmulas viven en lib/simulacion.js (funciones puras probadas con node --test); aquí solo
// se toman las entradas reales del modelo de flujo y se muestran el resultado, la fórmula y sus supuestos.
const entradasDelModelo = (model) => entradasSimulacion({
  historia: flowTrends(),
  produccionDiaria: model.periodo?.throughputDia ?? null,
  tep: kpiDe(model, 'wip')?.value ?? 0,
  retrabajoPct: kpiDe(model, 'rework')?.value ?? 0,
  estaciones: model.stations,
  // El resumen paginado del tablero (067d408) llega sin la lista de UP; el conteo global viene en `counts`.
  enRiesgo: model.sla.counts?.atRisk ?? model.sla.atRisk.length,
});
const ScenarioSlider = ({ label, value, display, min, max, step, onChange }) => (
  <div>
    <div className="flex items-center justify-between text-[11px]"><span className="font-medium">{label}</span><span className="font-mono font-semibold tabular-nums">{display}</span></div>
    <Slider className="mt-2" value={[value]} min={min} max={max} step={step} onValueChange={([v]) => onChange(v)} aria-label={label} />
  </div>
);
const CompareTile = ({ id, label, before, after, fmt = (v) => v, good = 'down', suffix = '', sinValor = '—' }) => (
  <div className="rounded-lg border bg-muted/30 p-3" data-sim={id} data-antes={before ?? ''} data-despues={after ?? ''}>
    <p className="text-[10px] uppercase tracking-[0.06em] text-muted-foreground">{label}</p>
    <div className="mt-1 flex items-baseline gap-2">
      <span className="font-mono text-[12px] text-muted-foreground line-through decoration-muted-foreground/50">{before == null ? '—' : fmt(before)}</span>
      <span className={cn('font-mono font-semibold tabular-nums', after == null ? 'text-[11px] text-amber-700' : 'text-lg')}>{after == null ? sinValor : fmt(after)}</span>
    </div>
    {before != null && after != null && <Delta delta={round1(after - before)} good={good} suffix={suffix} />}
  </div>
);
const WhatIf = ({ model, scenario, setScenario, anchorRef }) => {
  const e = useMemo(() => entradasDelModelo(model), [model]);
  const cuello = cuelloDeBotella(e.capacidades);
  const estacion = scenario.estacion ?? cuello?.id ?? null;
  const costos = FLOW_COSTS.disponible ? FLOW_COSTS : null;
  const result = useMemo(() => simular(e, { ...scenario, estacion }, costos), [e, scenario, estacion, costos]);
  const c = model.constraint;
  const etiqueta = (id) => e.capacidades.find((x) => x.id === id)?.label ?? id;
  const capElegida = e.capacidades.find((x) => x.id === estacion);
  return (
    <div ref={anchorRef}>
      <Section
        title="Simulación (estimación)"
        description="Escenarios de capacidad, espera, retrabajo y demanda · modelo de flujo simplificado (Ley de Little, línea en serie) con entradas reales · estimación por diseño, no medición ni pronóstico"
        action={<Button variant="ghost" size="sm" className="h-7 gap-1.5 text-xs text-muted-foreground" onClick={() => setScenario(ESCENARIO_BASE)}><RotateCcw className="h-3.5 w-3.5" /> Restablecer</Button>}
      >
        {!result.disponible ? (
          <AvisoSinDatos>
            <span data-sim-no-disponible={result.motivo}>No se puede simular: {result.detalle}.</span>
          </AvisoSinDatos>
        ) : (
          <div className="grid gap-3 lg:grid-cols-5">
            <Card className="space-y-5 lg:col-span-2">
              <div className="space-y-1.5">
                <p className="text-[11px] font-medium">Capacidad extra en</p>
                <Select value={estacion ?? ''} onValueChange={(v) => setScenario((s) => ({ ...s, estacion: v }))}>
                  <SelectTrigger className="h-8 text-xs" aria-label="Estación de la capacidad extra"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {e.capacidades.map((x) => (
                      <SelectItem key={x.id} value={x.id}>{x.label} · {x.capacidad} UP/día{x.id === cuello?.id ? ' (menor capacidad)' : ''}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {estacion && cuello && estacion !== cuello.id && (
                  <p className="text-[11px] text-amber-800" data-sim-aviso="no-cuello">
                    {etiqueta(estacion)} ({capElegida?.capacidad} UP/día) no es la estación de menor capacidad ({cuello.label}, {cuello.capacidad} UP/día):
                    en una línea en serie, capacidad extra aquí no cambia la producción simulada.
                  </p>
                )}
              </div>
              <ScenarioSlider label={`Capacidad extra en ${etiqueta(estacion)}`} value={scenario.extra} display={`+${scenario.extra} UP/día`} min={0} max={8} step={1}
                onChange={(v) => setScenario((s) => ({ ...s, extra: v }))} />
              <ScenarioSlider label="Reducción de espera" value={scenario.espera} display={`−${scenario.espera}%`} min={0} max={50} step={5} onChange={(v) => setScenario((s) => ({ ...s, espera: v }))} />
              <ScenarioSlider label="% Retrabajo" value={scenario.retrabajo ?? e.retrabajoPct} display={`${round1(scenario.retrabajo ?? e.retrabajoPct)}%`} min={0} max={Math.max(8, Math.ceil(e.retrabajoPct))} step={0.5}
                onChange={(v) => setScenario((s) => ({ ...s, retrabajo: v }))} />
              <ScenarioSlider label="Demanda diaria" value={scenario.demanda} display={`${scenario.demanda > 0 ? '+' : ''}${scenario.demanda}%`} min={-30} max={30} step={5}
                onChange={(v) => setScenario((s) => ({ ...s, demanda: v }))} />
              <FlowNote>
                <span data-sim-entradas={JSON.stringify(e)} data-sim-cuello={cuello?.id ?? ''}>
                  Entradas reales: producción {round1(e.produccion)} UP/día y llegadas {round1(e.llegadas)} UP/día (promedios de los últimos {e.diasVentana} días del
                  historial, incluido hoy), trabajo en proceso {e.tep} UP, retrabajo {round1(e.retrabajoPct)} % del TEP y capacidad configurada por estación
                  (la menor: {cuello?.label} {cuello?.capacidad} UP/día). Restricción activa hoy por índice: {c?.label || '—'}.
                </span>
                <span className="mt-1.5 block">
                  Fórmulas: capacidad efectiva = mín(capacidad de cada estación, con la extra en la elegida) × (1 − % retrabajo); producción = actual × mín(demanda,
                  capacidad efectiva) ÷ mín(demanda base, capacidad efectiva base), nunca mayor que la capacidad efectiva; tiempo de ciclo = TEP ÷ producción (Ley de
                  Little) × (1 − reducción × {Math.round(e.fraccionEspera * 100)} % de espera en el ciclo); TEP esperado = producción × tiempo de ciclo; UP en riesgo
                  escala con el tiempo de ciclo; costo con los costos de referencia configurados.
                </span>
                <span className="mt-1.5 block">
                  Supuestos y límites: todas las UP pasan por todas las estaciones con capacidad configurada; el retrabajo consume capacidad en la misma proporción
                  que ocupa del TEP; la espera se reduce sin cambiar el tiempo estándar; sin régimen estable (demanda ≥ capacidad efectiva) no hay tiempo de ciclo
                  ni TEP esperados: el TEP crece cada día. Estimación por diseño, no pronóstico.
                </span>
              </FlowNote>
            </Card>
            <div className="space-y-3 lg:col-span-3">
              <p className={cn('rounded-md border px-2.5 py-1.5 text-[11px]', result.estable && !result.creceTep ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-amber-200 bg-amber-50 text-amber-900')}
                data-sim-estable={result.estable ? 'si' : 'no'} data-sim-crece={result.creceTep ? 'si' : 'no'}>
                {!result.estable
                  ? `Demanda ${result.lambdaAfter} UP/día ≥ capacidad efectiva ${result.capAfter} UP/día: el trabajo en proceso crece cada día y no hay tiempo de ciclo estable (Ley de Little no aplica).`
                  : result.creceTep
                    ? `La demanda (${result.lambdaAfter} UP/día) cabe en la capacidad efectiva (${result.capAfter} UP/día), pero la producción del escenario (${result.tpAfter} UP/día) es menor que las llegadas: el TEP de la proyección crece ${result.crecimientoDiario} UP/día. Tiempo de ciclo y TEP esperado (Ley de Little) suponen que la producción alcanza a la demanda: léalos como cota optimista.`
                    : `Régimen estable: demanda ${result.lambdaAfter} UP/día < capacidad efectiva ${result.capAfter} UP/día y la producción del escenario (${result.tpAfter} UP/día) alcanza a las llegadas.`}
                {!result.anclada && ' La base no tiene demanda o capacidad efectiva: la producción del escenario no se escala.'}
              </p>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                <CompareTile id="produccion" label="Producción Diaria" before={result.tpBefore} after={result.tpAfter} fmt={(v) => `${v} UP`} good="up" />
                <CompareTile id="ciclo" label="Tiempo de Ciclo" before={result.ltBefore} after={result.ltAfter} fmt={(v) => fmtDays(v)} good="down" suffix="d" sinValor="sin régimen estable" />
                <CompareTile id="tep" label="TEP esperado" before={result.wipBefore} after={result.wipAfter} good="down" sinValor="crece cada día" />
                <CompareTile id="riesgo" label="UP en riesgo" before={result.riskBefore} after={result.riskAfter} good="down" sinValor="sin régimen estable" />
                <CompareTile id="capacidad" label="Capacidad efectiva del sistema" before={result.capBefore} after={result.capAfter} fmt={(v) => `${v} UP/d`} good="up" />
                <CompareTile id="costo" label="Costo de retraso (estimación)" before={result.codBefore} after={result.codAfter} fmt={(v) => fmtMXN(v)} good="down" />
              </div>
              <Card>
                <p className="text-[11px] font-medium text-muted-foreground">Proyección 14 días · trabajo en proceso (llegadas − producción diarias)</p>
                <div className="mt-2 h-44">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={result.series} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
                      <CartesianGrid stroke={CHART.grid} vertical={false} />
                      <XAxis dataKey="day" tick={AXIS} tickLine={false} axisLine={false} interval={1} />
                      <YAxis tick={AXIS} tickLine={false} axisLine={false} />
                      <Tooltip content={<ChartTip formatter={(v) => `${v} UP`} />} cursor={{ stroke: CHART.grid }} />
                      <Legend iconType="plainline" {...LEYENDA} />
                      <ReferenceLine y={result.wipBefore} stroke={CHART.muted} strokeDasharray="3 3" label={{ value: 'Hoy', fontSize: 10, fill: CHART.muted, position: 'insideTopRight' }} />
                      {/* La base (discontinua) se dibuja encima para seguir visible cuando el escenario coincide con ella. */}
                      <Line type="monotone" dataKey="escenario" name="Escenario" stroke={CHART.s3} strokeWidth={2} dot={false} activeDot={{ r: 4 }} />
                      <Line type="monotone" dataKey="base" name="Base" stroke={CHART.s1} strokeWidth={2} strokeDasharray="5 4" dot={false} activeDot={{ r: 4 }} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </Card>
            </div>
          </div>
        )}
      </Section>
    </div>
  );
};

// ── (f) Recomendaciones: reglas sobre hechos y configuración (sin «confianza» inventada) ──────────────
// Las reglas viven en lib/simulacion.js (`recomendaciones`, `REGLAS_RECOMENDACION`) y se prueban con node --test.
const TIPO_CHIP = {
  explotar: 'border-sky-200 bg-sky-50 text-sky-700', subordinar: 'border-violet-200 bg-violet-50 text-violet-700', elevar: 'border-emerald-200 bg-emerald-50 text-emerald-700',
};
const AiRecommendations = ({ model, activos, umbrales, onSimulate }) => {
  const recs = useMemo(() => recomendaciones({
    restriccion: model.constraint,
    estaciones: model.stations,
    esperaBase: Object.fromEntries(Object.entries(STATION_FLOW).map(([id, cfg]) => [id, cfg.waitBaseH])),
    enRiesgo: model.sla.counts?.atRisk ?? model.sla.atRisk.length,
    prediccion: model.sla.prediccion,
    retrabajoPct: kpiDe(model, 'rework')?.value ?? 0,
    umbralRetrabajo: umbrales?.retrabajo_wip_pct ?? null,
    retrabajosActivos: activos.length,
    costoRetrabajoUP: FLOW_COSTS.disponible ? FLOW_COSTS.costoRetrabajoPU : null,
    saturacionAlta: RESTRICCIONES.saturacion?.alta ?? null,
    fmt: { horas: fmtHours, mxn: fmtMXN },
  }), [model, activos, umbrales]);
  return (
    <Section title="Recomendaciones" description="Reglas sobre los hechos del flujo y los umbrales configurados · BI solo recomienda; no ejecuta"
      action={<span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-medium text-amber-800"><AlertTriangle className="h-3 w-3" /> Solo recomendación</span>}>
      {!recs.length ? <AvisoSinDatos>Ninguna regla de recomendación se cumple con los datos actuales.</AvisoSinDatos> : (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {recs.map((r) => (
            <Card key={r.id} className="flex flex-col" data-recomendacion={r.id} data-regla={r.regla} data-preset={JSON.stringify(r.preset)}>
              <span className={cn('inline-flex self-start rounded-full border px-2 py-0.5 text-[10px] font-semibold capitalize', TIPO_CHIP[r.tipo] || 'border-slate-200 bg-slate-50 text-slate-700')}>{r.tipo}</span>
              <p className="mt-2 text-[13px] font-semibold leading-snug">{r.titulo}</p>
              <p className="mt-1 flex-1 text-[11px] leading-relaxed text-muted-foreground">{r.detalle}</p>
              <p className="mt-2 text-[11px]"><span className="text-muted-foreground">Hechos:</span> <span className="font-mono font-semibold text-emerald-700">{r.impacto}</span></p>
              <p className="mt-1 text-[10px] text-muted-foreground">Escenario de partida (editable, no es una estimación del impacto): {describirPreset(r.preset, stationLabel)}</p>
              <Button variant="outline" size="sm" className="mt-3 h-7 gap-1.5 self-start bg-card text-xs" onClick={() => onSimulate(r.preset)}><FlaskConical className="h-3.5 w-3.5" /> Simular</Button>
            </Card>
          ))}
        </div>
      )}
      <details className="rounded-lg border bg-muted/20 px-3 py-2 text-[11px]">
        <summary className="cursor-pointer font-medium">Reglas de recomendación (se evalúan en este orden; máximo {MAX_RECOMENDACIONES})</summary>
        <ol className="mt-2 list-decimal space-y-1 pl-5 text-muted-foreground">
          {REGLAS_RECOMENDACION.map((x) => (
            <li key={x.id} data-regla-doc={x.id}><span className="font-medium text-foreground capitalize">{x.tipo}</span>: {x.regla} Escenario: {x.escenario}</li>
          ))}
        </ol>
      </details>
    </Section>
  );
};

// ── Página ────────────────────────────────────────────────────────────────────────────────────────────
const Operacional = ({ model, gestionar, resumen }) => {
  const [scenario, setScenario] = useState(ESCENARIO_BASE);
  const whatIfRef = useRef(null);
  const op = useApiQuery('/inteligencia/operacional');
  const umbrales = op.data?.umbrales ?? resumen?.umbrales ?? null;
  const activos = op.data?.retrabajos_activos ?? [];
  const handleSimulate = (preset) => {
    setScenario({ ...ESCENARIO_BASE, ...preset });
    whatIfRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  if (!model?.kpis?.length) return <div className="px-4 py-5 sm:px-6"><AvisoSinDatos>El modelo de flujo del tablero aún no está disponible.</AvisoSinDatos></div>;
  // El resumen paginado (067d408) llega sin filas: «sin UP» se decide con el conteo global, no con la lista vacía.
  const sinFlujo = !(model.sla.counts?.live ?? model.units.length) && !model.stations.some((s) => s.configurada);
  return (
    <div className="flex-1 space-y-8 overflow-y-auto px-4 py-4 sm:px-6">
      <SectionHeader
        title="Inteligencia Operacional"
        description="Producción · Tiempo de Ciclo · Capacidad · Retrabajo · Pronóstico · Restricciones · Simulación · Recomendaciones. Lee el modelo de flujo real; no modifica operación."
        action={<span className="inline-flex items-center gap-1 rounded-full border bg-card px-2 py-0.5 text-[10px] font-medium text-muted-foreground"><Play className="h-3 w-3" /> {model.sla.counts?.live ?? model.units.filter((u) => !u.delivered && !u.pendiente).length} UP en flujo</span>}
      />
      {sinFlujo && <AvisoSinDatos>Sin datos de flujo: se requiere lectura de Producción y capacidad configurada.</AvisoSinDatos>}
      <ThroughputAnalytics model={model} precision={op.data?.kpis?.find((k) => k.id === 'operacional.precision_pronostico')} />
      <LeadTimeAnalytics model={model} />
      <CapacityAnalytics model={model} umbrales={umbrales} />
      <ReworkAnalytics model={model} activos={activos} umbrales={umbrales} />
      {op.data ? <Forecasting model={model} data={op.data} gestionar={gestionar} onChanged={op.reload} umbrales={umbrales} />
        : <Section title="Pronóstico" description="Producción semanal proyectada y precisión histórica"><AvisoSinDatos>{op.error ? describeError(op.error) : 'Cargando pronóstico…'}</AvisoSinDatos></Section>}
      <BottleneckIntelligence model={model} />
      <WhatIf model={model} scenario={scenario} setScenario={setScenario} anchorRef={whatIfRef} />
      <AiRecommendations model={model} activos={activos} umbrales={umbrales} onSimulate={handleSimulate} />
      <FlowNote>Datos en línea del laboratorio: historial de {flowTrends().length} días de eventos de las UP y configuración vigente. Las estimaciones se rotulan y declaran su fórmula.</FlowNote>
    </div>
  );
};

export default Operacional;
