import { useMemo, useState } from 'react';
import {
  Gauge,
  Layers,
  Lock,
  Unlock,
  Activity,
  PackageX,
  ShieldAlert,
  ShieldCheck,
  CheckCircle2,
  XCircle,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  Cell,
} from 'recharts';
import { CAPACITY_HEATMAP, WEEK_DAYS, TODAY_WEEK_INDEX } from '@/data/flow';
import { stationLabel } from '@/lib/flow';
import { cn } from '@/lib/utils';
import { textoUtilizacion, sinCapacidad } from '@/lib/utilizacion';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  TONE,
  CHART,
  UtilizationBar,
  FlowKpi,
  SectionHeader,
  FlowNote,
  ChartTip,
  LEYENDA,
} from '@/components/flow/shared';

// Escala secuencial de un solo tono (azul) para el mapa de calor; >100% pasa a rojo.
const heatStyle = (pct) => {
  if (pct <= 0) return { background: 'hsl(214 24% 93%)', color: 'hsl(217 13% 45%)' };
  if (pct > 100) return { background: '#e34948', color: '#fff' };
  const t = Math.min(1, pct / 100);
  const l = 94 - t * 50; // 94% → 44%
  return { background: `hsl(213 80% ${l}%)`, color: l < 65 ? '#fff' : 'hsl(222 39% 13%)' };
};

const signed = (n) => (n < 0 ? `−${Math.abs(n)}` : `${n}`);

const FACTOR_ICON = { restricciones: Activity, capacidad: Layers, saturacion: Gauge, materiales: PackageX, calidad: ShieldAlert };

const Capacidad = ({ model }) => {
  const { capacity, stations, constraint, pronostico: pron, validacion } = model;
  const [verReglas, setVerReglas] = useState(false);

  const stationRows = useMemo(
    () =>
      stations.map((s) => ({
        id: s.id,
        label: s.label,
        utilizada: s.capacityUsed,
        total: s.capacityTotal,
        utilization: s.utilization,
        saturacion: s.saturacion,
      })),
    [stations],
  );
  const grupos = useMemo(() => {
    const out = {};
    for (const c of validacion?.checks || []) {
      if (!out[c.grupo]) out[c.grupo] = [];
      out[c.grupo].push(c);
    }
    return Object.entries(out);
  }, [validacion]);

  return (
    <div className="flex-1 space-y-5 overflow-y-auto px-4 py-4 sm:px-6">
      <SectionHeader
        title="Motor de Capacidad"
        description="Horizonte: hoy · Total = Utilizada + Disponible · Disponible = Libre + Reservada · Utilización = Utilizada ÷ Total × 100"
      />

      {/* Tiles (definiciones oficiales) */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <FlowKpi label="Capacidad Total" value={`${capacity.total} UP`} sub="UP máximas procesables hoy" icon={Layers} />
        <FlowKpi label="Capacidad Utilizada" value={`${capacity.used} UP`} sub="consumidas o comprometidas" icon={Activity} tone="sky" />
        <FlowKpi label="Capacidad Disponible" value={`${signed(capacity.available)} UP`} sub={`${capacity.total} − ${capacity.used}`} icon={Unlock} tone={capacity.available < 0 ? 'red' : undefined} />
        <FlowKpi label="Capacidad Libre" value={`${signed(capacity.free)} UP`} sub="Disponible no reservada" icon={Unlock} tone={capacity.free < 0 ? 'red' : 'emerald'} />
        <FlowKpi label="Capacidad Reservada" value={`${capacity.reserved} UP`} sub="asignada a UP entrantes" icon={Lock} tone="amber" />
        <FlowKpi
          label="Utilización"
          value={textoUtilizacion(capacity.utilization, capacity.total)}
          sub={sinCapacidad(capacity.total) ? `Utilizada ${capacity.used} UP` : `${capacity.used} ÷ ${capacity.total} × 100 · ${capacity.saturacion.label}`}
          icon={Gauge}
          tone={sinCapacidad(capacity.total) ? undefined : capacity.saturacion.tone}
        />
      </div>

      {!sinCapacidad(capacity.total) && capacity.sobrecapacidad > 0 && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[11px] text-red-800">
          <p className="font-semibold">Sobrecapacidad: +{capacity.sobrecapacidad} UP por encima de la capacidad de {capacity.estacionesSobrecargadas.map((e) => e.label).join(', ')}</p>
          {capacity.estacionesSobrecargadas.map((e) => (
            <p key={e.id} className="mt-0.5">
              <span className="font-medium">{e.label} · Utilización {e.utilization}%:</span> {e.motivo}. Su Capacidad Disponible es negativa ({signed(-e.exceso)} UP); por eso la Disponible del sistema ya descuenta ese exceso.
            </p>
          ))}
        </div>
      )}

      {/* Validación operacional: todas las reglas, con su detalle numérico */}
      <section className={cn('rounded-lg border text-[11px]', validacion?.ok ? 'border-emerald-200 bg-emerald-50/50' : 'border-red-200 bg-red-50')}>
        <button type="button" onClick={() => setVerReglas((v) => !v)} className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-left">
          {validacion?.ok ? <ShieldCheck className="h-3.5 w-3.5 text-emerald-700" /> : <ShieldAlert className="h-3.5 w-3.5 text-red-700" />}
          <span className={cn('font-semibold', validacion?.ok ? 'text-emerald-800' : 'text-red-800')}>
            {validacion?.ok ? 'Validación operacional: todas las métricas son consistentes' : `Validación operacional: ${validacion?.fallas.length} inconsistencia(s)`}
          </span>
          <span className="text-muted-foreground">{validacion?.checks.length - (validacion?.fallas.length || 0)}/{validacion?.checks.length} reglas verificadas antes de renderizar</span>
          <span className="ml-auto inline-flex items-center gap-1 font-medium text-primary">
            {verReglas ? 'Ocultar reglas' : 'Ver reglas'} {verReglas ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
          </span>
        </button>
        {verReglas && (
          <div className="grid gap-3 border-t border-inherit px-3 py-2.5 md:grid-cols-2 xl:grid-cols-3">
            {grupos.map(([grupo, reglas]) => (
              <div key={grupo}>
                <p className="mb-1 text-[10px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">{grupo}</p>
                <ul className="space-y-0.5">
                  {reglas.map((r) => (
                    <li key={r.regla} className="flex items-start gap-1.5">
                      {r.ok ? <CheckCircle2 className="mt-px h-3 w-3 shrink-0 text-emerald-700" /> : <XCircle className="mt-px h-3 w-3 shrink-0 text-red-700" />}
                      <span className="flex-1 text-foreground/90">{r.regla}</span>
                      <span className="shrink-0 font-mono text-muted-foreground">{r.detalle}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Pronóstico oficial: producción esperada vs capacidad próxima semana. Necesita una estación limitante: un laboratorio
          recién instalado aún no tiene estaciones con capacidad. */}
      {pron && !pron.limitante && (
        <section className="rounded-xl border bg-card p-4" data-testid="capacidad-sin-estaciones">
          <SectionHeader title="Pronóstico · próxima semana" description="Sin estaciones con capacidad configurada: el pronóstico se calcula con la estación de menor capacidad. Configúralas en Configuración › Estaciones." />
        </section>
      )}
      {pron?.limitante && (
        <section className="rounded-xl border bg-card p-4">
          <SectionHeader
            title="Pronóstico · próxima semana"
            description={`Horizonte: ${pron.diasHabiles} días hábiles · Capacidad Próxima Semana = capacidad máxima teórica (${pron.limitante.label}, estación de menor capacidad: ${pron.capacidadDiaria} UP/día × ${pron.diasHabiles}) · Producción Esperada = UP estimadas a completar, nunca mayor que la capacidad`}
          />
          <div className="mt-3 grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)]">
            {/* Puente Capacidad → Producción Esperada */}
            <div className="rounded-lg border bg-background p-3">
              <p className="text-[11px] font-semibold">De la capacidad a la producción esperada</p>
              <ul className="mt-2 space-y-1.5">
                {pron.pasos.map((p) => {
                  const width = `${Math.max(2, (Math.abs(p.valor) / Math.max(pron.capacidadSemana, 1)) * 100)}%`;
                  return (
                    <li key={p.id} className={cn('text-[11px]', p.tipo === 'resta' && p.valor === 0 && 'opacity-60')}>
                      <div className="flex items-baseline justify-between gap-2">
                        <span className={cn(p.tipo === 'resta' ? 'pl-3 text-muted-foreground' : 'font-medium')}>
                          {p.tipo === 'resta' ? '− ' : p.tipo === 'total' ? '= ' : ''}{p.label}
                        </span>
                        <span className={cn('font-mono font-semibold tabular-nums', p.tipo === 'resta' && p.valor < 0 && 'text-amber-800', p.tipo === 'total' && 'text-sky-700')}>
                          {p.tipo === 'resta' ? signed(p.valor) : p.valor} UP
                        </span>
                      </div>
                      <div className="mt-0.5 h-1.5 w-full rounded-full bg-muted">
                        <div className={cn('h-full rounded-full', p.tipo === 'base' ? 'bg-slate-400' : p.tipo === 'total' ? 'bg-sky-500' : 'bg-amber-400')} style={{ width }} />
                      </div>
                    </li>
                  );
                })}
              </ul>
              <p className="mt-2.5 text-[10px] leading-snug text-muted-foreground">
                Carga prevista en {pron.limitante.label}: <span className="font-mono text-foreground">{pron.cargaLimitante} UP</span> · capacidad efectiva: <span className="font-mono text-foreground">{pron.capacidadEfectiva} UP</span>
                {pron.demandaNoAtendida > 0 && <> · <span className="font-semibold text-red-700">{pron.demandaNoAtendida} UP no alcanzan capacidad esta semana</span></>}
              </p>
            </div>

            {/* Factores que explican la diferencia */}
            <div>
              <p className="text-[11px] font-semibold">
                {pron.significativa ? `Por qué hay diferencia (brecha ${pron.brecha} UP · ${pron.brechaPct} %)` : 'Factores revisados'}
              </p>
              <ul className="mt-2 grid gap-1.5 sm:grid-cols-2">
                {pron.factores.map((f) => {
                  const Icon = FACTOR_ICON[f.id] || Activity;
                  return (
                    <li
                      key={f.id}
                      className={cn(
                        'rounded-md border px-2.5 py-1.5 text-[11px]',
                        f.activo ? 'border-amber-200 bg-amber-50/70 text-amber-950' : 'border-border bg-muted/30 text-muted-foreground',
                      )}
                    >
                      <div className="flex items-center gap-1.5">
                        <Icon className={cn('h-3.5 w-3.5 shrink-0', f.activo ? 'text-amber-700' : 'text-muted-foreground')} />
                        <span className="flex-1 font-semibold">{f.label}</span>
                        <span className="font-mono font-semibold">{f.valor}</span>
                      </div>
                      <p className="mt-0.5 leading-snug">{f.detalle}</p>
                    </li>
                  );
                })}
              </ul>
            </div>
          </div>
        </section>
      )}

      {/* Próxima semana: carga vs capacidad */}
      {pron?.limitante && (
        <div className="grid gap-4 lg:grid-cols-2">
          <section className="rounded-xl border bg-card p-4">
            <SectionHeader
              title={`Próxima semana · ${pron.limitante.label}`}
              description={`Demanda prevista vs capacidad diaria (UP) · Σ capacidad = ${pron.capacidadSemana} UP = Capacidad Próxima Semana`}
            />
            <div className="mt-3 h-52">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={pron.dias} barGap={2} barCategoryGap="26%">
                  <CartesianGrid vertical={false} stroke={CHART.grid} />
                  <XAxis dataKey="day" tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: CHART.muted }} />
                  <YAxis allowDecimals={false} tickLine={false} axisLine={false} width={28} tick={{ fontSize: 11, fill: CHART.muted }} />
                  <Tooltip cursor={{ fill: 'hsl(214 24% 93% / 0.6)' }} content={<ChartTip formatter={(v) => `${v} UP`} />} />
                  <Legend iconType="circle" iconSize={8} {...LEYENDA} />
                  <Bar dataKey="demanda" name="Demanda prevista" fill={CHART.s1} radius={[4, 4, 0, 0]} />
                  <Bar dataKey="capacidad" name="Capacidad" fill={CHART.s3} radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
            <p className="mt-1 text-[10px] text-muted-foreground">
              Demanda nueva {pron.dias.reduce((a, d) => a + d.demanda, 0)} UP + Trabajo en Proceso actual {pron.porEstacion.find((p) => p.id === pron.limitante.id)?.tep} UP = carga {pron.cargaLimitante} UP frente a {pron.capacidadSemana} UP de capacidad.
            </p>
          </section>

          <section className="rounded-xl border bg-card p-4">
            <SectionHeader title="Saturación prevista por estación" description="Utilización prevista = (Trabajo en Proceso + demanda prevista) ÷ capacidad semanal × 100" />
            <table className="mt-3 w-full text-[11px]">
              <thead>
                <tr className="text-left text-[10px] uppercase tracking-[0.06em] text-muted-foreground">
                  <th className="pb-1.5 font-medium">Estación</th>
                  <th className="pb-1.5 text-right font-medium">Carga</th>
                  <th className="pb-1.5 text-right font-medium">Capacidad</th>
                  <th className="w-[38%] pb-1.5 pl-3 font-medium">Utilización · Saturación</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {pron.porEstacion.map((p) => (
                  <tr key={p.id}>
                    <td className="py-1.5 font-medium">{p.label}</td>
                    <td className="py-1.5 text-right font-mono tabular-nums" title={`${p.tep} en proceso + ${p.demanda} previstas`}>{p.carga}</td>
                    <td className="py-1.5 text-right font-mono tabular-nums">{p.capacidad}</td>
                    <td className="py-1.5 pl-3">
                      <div className="flex items-center gap-2">
                        <UtilizationBar pct={p.utilizacion} tone={p.saturacion.tone} className="flex-1" />
                        <span className={cn('w-10 text-right font-mono font-semibold tabular-nums', TONE[p.saturacion.tone].text)}>{p.utilizacion}%</span>
                        <span className={cn('w-[92px] truncate text-[10px]', TONE[p.saturacion.tone].text)}>{p.saturacion.label}</span>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </div>
      )}

      {/* Mapa de calor */}
      <section className="rounded-xl border bg-card p-4">
        <SectionHeader title="Mapa de calor semanal" description="Utilización % por estación × día · semana en curso (hoy = modelo vivo)" />
        <div className="mt-3 overflow-x-auto">
          <table className="w-full border-separate border-spacing-[2px] text-[11px]">
            <thead>
              <tr>
                <th className="pb-1 text-left font-medium text-muted-foreground">Estación</th>
                {WEEK_DAYS.map((d, i) => (
                  <th key={d} data-testid={`heatmap-dia-${i}`} className={cn('pb-1 text-center font-medium text-muted-foreground', i === TODAY_WEEK_INDEX && 'text-primary')}>
                    {d}{i === TODAY_WEEK_INDEX ? ' · hoy' : ''}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {CAPACITY_HEATMAP.length === 0 && (
                <tr><td colSpan={8} className="py-3 text-center text-[11px] text-muted-foreground" data-testid="heatmap-pendiente">
                  Configuración pendiente: el inicio de semana (Configuración › Parámetros de operación) define los días de la semana en curso.
                </td></tr>
              )}
              {CAPACITY_HEATMAP.map((row) => (
                <tr key={row.station}>
                  <td className="pr-2 font-medium">{stationLabel(row.station)}</td>
                  {row.values.map((hist, i) => {
                    // Hoy se lee del modelo vivo; el resto de la semana es serie de referencia.
                    const live = model.stations.find((st) => st.id === row.station);
                    const v = i === TODAY_WEEK_INDEX && live ? live.utilization : hist;
                    return (
                    <td
                      key={`${row.station}-${WEEK_DAYS[i]}`}
                      title={`${stationLabel(row.station)} · ${WEEK_DAYS[i]} · ${v}%`}
                      className="h-8 min-w-[40px] rounded-md text-center font-mono font-semibold tabular-nums"
                      style={heatStyle(v)}
                    >
                      {v > 0 ? `${v}%` : '—'}
                    </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="mt-2 flex items-center gap-2 text-[10px] text-muted-foreground">
          <span className="h-3 w-6 rounded-sm" style={heatStyle(30)} />
          <span className="h-3 w-6 rounded-sm" style={heatStyle(70)} />
          <span className="h-3 w-6 rounded-sm" style={heatStyle(100)} />
          <span>0 → 100%</span>
          <span className="ml-2 h-3 w-6 rounded-sm" style={heatStyle(110)} />
          <span>&gt;100% (sobrecapacidad)</span>
        </div>
      </section>

      {/* Utilización por estación */}
      <section className="rounded-xl border bg-card p-4">
        <SectionHeader
          title="Utilización por estación"
          description="Capacidad utilizada vs total (UP/día) · la restricción activa se resalta"
        />
        <div className="mt-3" style={{ height: 36 * stationRows.length + 24 }}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={stationRows} layout="vertical" barGap={2} barCategoryGap="28%">
              <CartesianGrid horizontal={false} stroke={CHART.grid} />
              <XAxis type="number" tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: CHART.muted }} />
              <YAxis
                type="category"
                dataKey="label"
                width={88}
                tickLine={false}
                axisLine={false}
                tick={{ fontSize: 11, fill: CHART.muted }}
              />
              <Tooltip
                cursor={{ fill: 'hsl(214 24% 93% / 0.6)' }}
                content={<ChartTip formatter={(v) => `${v} UP`} />}
              />
              <Legend iconType="circle" iconSize={8} {...LEYENDA} />
              <Bar dataKey="total" name="Capacidad" fill={CHART.grid} radius={[0, 4, 4, 0]} />
              <Bar dataKey="utilizada" name="Utilizada" radius={[0, 4, 4, 0]}>
                {stationRows.map((r) => (
                  <Cell key={r.id} fill={r.id === constraint?.id ? CHART.bad : CHART.s1} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
        <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[10px] text-muted-foreground">
          {stationRows.map((r) => (
            <span key={r.id} className="inline-flex items-center gap-1">
              <span className={cn('h-1.5 w-1.5 rounded-full', TONE[r.saturacion.tone].dot)} />
              {r.label}: <span className="font-mono font-semibold text-foreground">{r.utilizada}/{r.total} = {r.utilization}%</span> · {r.saturacion.label}
            </span>
          ))}
        </div>
      </section>

      {/* Tabla */}
      <section className="rounded-xl border bg-card">
        <div className="border-b px-4 py-3">
          <SectionHeader title="Capacidad por estación" description="Técnicos, turno y balance de capacidad en UP/día" />
        </div>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="text-[11px]">Estación</TableHead>
              <TableHead className="text-[11px]">Responsable</TableHead>
              <TableHead className="text-right text-[11px]">Técnicos</TableHead>
              <TableHead className="text-[11px]">Turno</TableHead>
              <TableHead className="text-right text-[11px]">Total</TableHead>
              <TableHead className="text-right text-[11px]">Utilizada</TableHead>
              <TableHead className="text-right text-[11px]">Disponible</TableHead>
              <TableHead className="text-right text-[11px]">Libre</TableHead>
              <TableHead className="text-right text-[11px]">Reservada</TableHead>
              <TableHead className="w-[170px] text-[11px]">Utilización</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {stations.map((s) => {
              const Icon = s.icon;
              const tone = s.saturacion.tone;
              const isConstraint = s.id === constraint?.id;
              return (
                <TableRow key={s.id} className={cn(isConstraint && 'bg-red-50/40')}>
                  <TableCell className="py-2">
                    <span className="inline-flex items-center gap-2 text-[12px] font-medium">
                      <span className={cn('flex h-6 w-6 items-center justify-center rounded-md border', s.tile)}>
                        <Icon className="h-3.5 w-3.5" strokeWidth={1.8} />
                      </span>
                      {s.label}
                      {isConstraint && (
                        <span className="rounded-full border border-red-200 bg-red-50 px-1.5 py-px text-[10px] font-bold uppercase text-red-700">
                          Restricción
                        </span>
                      )}
                    </span>
                  </TableCell>
                  <TableCell className="py-2 text-[11px] text-muted-foreground">{s.responsable || '—'}</TableCell>
                  <TableCell className="py-2 text-right font-mono text-[11px] tabular-nums">{s.headcount}</TableCell>
                  <TableCell className="py-2 font-mono text-[11px] text-muted-foreground">{s.turno}</TableCell>
                  <TableCell className="py-2 text-right font-mono text-[11px] tabular-nums">{s.capacityTotal}</TableCell>
                  <TableCell className={cn('py-2 text-right font-mono text-[11px] tabular-nums', s.sobrecapacidad > 0 && 'text-red-700')} title={`${s.processedToday} procesadas hoy + ${s.wip} en proceso`}>{s.capacityUsed}</TableCell>
                  <TableCell className={cn('py-2 text-right font-mono text-[11px] tabular-nums', s.capacityAvailable < 0 && 'text-red-700')} title={`${s.capacityTotal} − ${s.capacityUsed}`}>{signed(s.capacityAvailable)}</TableCell>
                  <TableCell className={cn('py-2 text-right font-mono text-[11px] tabular-nums', s.capacityFree < 0 && 'text-red-700')}>{signed(s.capacityFree)}</TableCell>
                  <TableCell className="py-2 text-right font-mono text-[11px] tabular-nums">{s.capacityReserved}</TableCell>
                  <TableCell className="py-2">
                    <div className="flex items-center gap-2">
                      <UtilizationBar pct={s.utilization} tone={tone} className="flex-1" />
                      <span className={cn('w-10 text-right font-mono text-[11px] font-semibold tabular-nums', TONE[tone].text)}>
                        {s.utilization}%
                      </span>
                      {s.sobrecapacidad > 0 && (
                        <span className="rounded-full border border-red-200 bg-red-50 px-1.5 py-px text-[10px] font-bold uppercase text-red-700" title={s.motivoSobrecapacidad}>
                          Sobrecapacidad +{s.sobrecapacidad}
                        </span>
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </section>

      <FlowNote>
        Definiciones oficiales. Capacidad Total: UP máximas procesables hoy por estación. Utilizada: UP ya procesadas hoy +
        UP en proceso en la estación. Disponible = Total − Utilizada (negativa cuando hay Sobrecapacidad). Reservada: parte de
        la Disponible asignada a las UP que llegarán desde la estación anterior. Libre = Disponible − Reservada. Utilización =
        Utilizada ÷ Total × 100; por encima de 100 % la estación está en Sobrecapacidad. Saturación es el nivel de la
        Utilización: Baja (&lt; 60 %), Normal (60–84 %), Alta (85–99 %), Saturada (100 %) y Sobrecapacidad (&gt; 100 %). El mapa de
        calor es una serie de referencia salvo la columna de hoy.
      </FlowNote>
    </div>
  );
};

export default Capacidad;
