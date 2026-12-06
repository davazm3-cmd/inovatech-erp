import { Fragment, useMemo, useState } from 'react';
import { AlertTriangle, ChevronDown, ChevronRight, Clock, History, UserRound } from 'lucide-react';
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend } from 'recharts';
import { CAPACITY_HEATMAP, WEEK_DAYS, TODAY_WEEK_INDEX } from '@/data/flow';
import { STATIONS } from '@/lib/orderConfig';
import { constraintTrend, flowTrends, fmtHours, stationLabel } from '@/lib/flow';
import { fecha as fechaLab } from '@/lib/fechas';
import { useApiQuery } from '@/lib/useApi';
import { cn } from '@/lib/utils';
import { textoUtilizacion, sinCapacidad, AJUSTE_CAPACIDAD } from '@/lib/utilizacion';
import { Button } from '@/components/ui/button';
import { FaltaConfigurar } from '@/components/ui/falta-configurar';
import { TONE, CHART, UtilizationBar, FlowKpi, SectionHeader, ChartTip, LEYENDA, SlaChip, InsigniaCuello } from '@/components/flow/shared';

// Capacidad y cuellos de botella (SPEC-PRODUCCION RP-20 a RP-25). Absorbe la antigua vista Restricciones (D-P8) y el aviso de
// tiempo real contra estándar de Supervisión (D-P4). Sin notas de fórmulas ni definiciones en pantalla (D-P7): Utilizada =
// procesadas hoy + en proceso, Disponible = Total − Utilizada (negativa en sobrecapacidad), Libre = Disponible − Reservada;
// la saturación usa los umbrales configurados en produccion.restricciones.

const SEGMENTOS = [
  { id: 'hoy', label: 'Hoy' },
  { id: 'semana', label: 'Próxima semana' },
  { id: 'en-curso', label: 'Semana en curso' },
];

// Escala secuencial de un solo tono (azul) para el mapa de calor; >100% pasa a rojo.
const heatStyle = (pct) => {
  if (pct <= 0) return { background: 'hsl(214 24% 93%)', color: 'hsl(217 13% 45%)' };
  if (pct > 100) return { background: '#e34948', color: '#fff' };
  const l = 94 - Math.min(1, pct / 100) * 50;
  return { background: `hsl(213 80% ${l}%)`, color: l < 65 ? '#fff' : 'hsl(222 39% 13%)' };
};

const signed = (n) => (n < 0 ? `−${Math.abs(n)}` : `${n}`);
const STATION_BAR = Object.fromEntries(STATIONS.map((s) => [s.id, s.bar]));
// Nombres de los factores del pronóstico tal como se leen en pantalla (D-P9: «Cuello de botella»).
const FACTOR_LABEL = { restricciones: 'Cuello de botella', capacidad: 'Falta de capacidad', saturacion: 'Saturación', materiales: 'Materiales', calidad: 'Calidad' };
// Tiempo real por encima del estándar de la estación a partir del cual se avisa (el mismo margen que usaba Supervisión).
const MARGEN_ESTANDAR = 1.1;

const Hoy = ({ model, onOpenTimeline, onConfigurar }) => {
  const { capacity, stations, constraint } = model;
  const [abierta, setAbierta] = useState(null);
  const estaciones = useApiQuery('/produccion/estaciones');
  const estandarPorCodigo = Object.fromEntries((estaciones.data?.stations ?? []).map((s) => [s.code, s.capacity?.minutos_estandar ?? null]));
  const sobreEstandar = stations
    .map((s) => ({ ...s, estandar: estandarPorCodigo[s.id] ?? null }))
    .filter((s) => s.estandar > 0 && s.wip > 0 && s.processMin > s.estandar * MARGEN_ESTANDAR);
  const filas = useMemo(() => [...stations].sort((a, b) => (b.id === constraint?.id) - (a.id === constraint?.id) || b.constraintScore - a.constraintScore),
    [stations, constraint]);
  // B1: la etiqueta «05 dic» del motor no lleva año; el día sale del formato único con la fecha ISO de ese día.
  const isoPorDia = Object.fromEntries(flowTrends().map((d) => [d.day, d.iso]));
  const trend = constraintTrend().map((d) => ({ ...d, fechaTxt: fechaLab(isoPorDia[d.day] ?? null, { tabla: true }) }));
  const trendCounts = trend.reduce((acc, d) => ({ ...acc, [d.station]: (acc[d.station] || 0) + 1 }), {});
  const sinCap = sinCapacidad(capacity.total);

  return (
    <>
      {sinCap && !sinEstacionesConCapacidad(model) && (
        <FaltaConfigurar que={AJUSTE_CAPACIDAD} testId="capacidad-falta-configurar"
          onConfigurar={onConfigurar ? () => onConfigurar('estaciones') : undefined} />
      )}
      <div className={cn('grid grid-cols-2 gap-3', sinCap ? 'sm:grid-cols-2' : 'sm:grid-cols-3 lg:grid-cols-5')}>
        {!sinCap && <FlowKpi label="Capacidad total" value={`${capacity.total} UP`} sub="máximas procesables hoy" />}
        <FlowKpi label="Utilizada" value={`${capacity.used} UP`} sub="consumidas o comprometidas" tone="sky" />
        {!sinCap && (
          <>
            <FlowKpi label="Disponible" value={`${signed(capacity.available)} UP`} sub={`${signed(capacity.free)} libres · ${capacity.reserved} reservadas`} tone={capacity.available < 0 ? 'orange' : undefined} />
            <FlowKpi label="Utilización" value={textoUtilizacion(capacity.utilization, capacity.total)} sub={capacity.saturacion.label} tone={capacity.saturacion.tone} />
          </>
        )}
        <FlowKpi label="Cuello de botella" value={constraint?.label ?? '—'} sub={constraint ? 'limita la producción de hoy' : 'ninguna estación frena hoy'} tone={constraint ? 'orange' : undefined} />
      </div>

      {(constraint || sobreEstandar.length > 0) && (
        <div className="space-y-1 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-[12.5px] text-amber-950" data-testid="capacidad-avisos">
          {constraint && (
            <p className="flex items-start gap-2">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-700" aria-hidden="true" />
              <span>
                {constraint.sobrecapacidad > 0 && constraint.capacityTotal > 0 && <><span className="font-semibold">{constraint.label} está sobre su capacidad (+{constraint.sobrecapacidad} UP).</span>{' '}</>}
                {constraint.label} lleva {fmtHours(constraint.waitH)} de espera promedio y frena al resto del flujo.
              </span>
            </p>
          )}
          {sobreEstandar.map((s) => (
            <p key={s.id} className="flex items-start gap-2">
              <Clock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-700" aria-hidden="true" />
              <span className="flex-1">
                {s.label} tarda en promedio {s.processMin} min por unidad, {Math.round((s.processMin / s.estandar - 1) * 100)} % más que su tiempo estándar ({s.estandar} min).
              </span>
              {onConfigurar && (
                <button type="button" className="shrink-0 font-medium text-primary hover:underline" onClick={() => onConfigurar('estaciones')}>Ver tiempos</button>
              )}
            </p>
          ))}
        </div>
      )}

      <section className="rounded-xl border bg-card">
        <div className="border-b px-4 py-3">
          <SectionHeader title="Por estación" description="El cuello de botella va primero. Abre una estación para ver sus unidades." />
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-[12.5px]">
            <thead className="text-left text-[11px] text-muted-foreground">
              <tr className="border-b">
                <th className="w-8 px-3 py-2" />
                <th className="px-2 py-2 font-medium">Estación</th>
                <th className="px-2 py-2 text-right font-medium">Técnicos</th>
                <th className="px-2 py-2 text-right font-medium">Utilizada / total</th>
                <th className="px-2 py-2 text-right font-medium">Disponible</th>
                <th className="w-[170px] px-2 py-2 font-medium">Utilización</th>
                <th className="px-2 py-2 text-right font-medium">Espera</th>
                <th className="px-3 py-2 font-medium">Acción sugerida</th>
              </tr>
            </thead>
            <tbody>
              {filas.map((s) => {
                const cuello = s.id === constraint?.id;
                const abiertaEsta = abierta === s.id;
                const tone = s.saturacion.tone;
                const sinCapEstacion = sinCapacidad(s.capacityTotal);
                return (
                  <Fragment key={s.id}>
                    <tr className={cn('cursor-pointer border-b hover:bg-muted/40', cuello && 'bg-orange-50/40')} onClick={() => setAbierta(abiertaEsta ? null : s.id)}
                      aria-expanded={abiertaEsta}>
                      <td className="px-3 py-2 text-muted-foreground">{abiertaEsta ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}</td>
                      <td className="px-2 py-2">
                        <span className="flex flex-wrap items-center gap-1.5 font-semibold">{s.label}{cuello && <InsigniaCuello />}</span>
                        <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground"><UserRound className="h-3 w-3" /> {s.responsable || '—'}</span>
                      </td>
                      <td className="px-2 py-2 text-right font-mono tabular-nums">{s.headcount}</td>
                      {sinCapEstacion ? (
                        <>
                          <td className="px-2 py-2 text-right font-mono tabular-nums">{s.capacityUsed}</td>
                          <td className="px-2 py-2" />
                          <td className="whitespace-nowrap px-2 py-2 text-[12px] text-muted-foreground" data-testid={`capacidad-estacion-sin-configurar-${s.id}`}>Sin capacidad configurada</td>
                        </>
                      ) : (
                        <>
                          <td className={cn('px-2 py-2 text-right font-mono tabular-nums', s.sobrecapacidad > 0 && 'text-orange-700')}>{s.capacityUsed} / {s.capacityTotal}</td>
                          <td className={cn('px-2 py-2 text-right font-mono tabular-nums', s.capacityAvailable < 0 && 'text-orange-700')}>{signed(s.capacityAvailable)}</td>
                          <td className="px-2 py-2">
                            <div className="flex items-center gap-2">
                              <UtilizationBar pct={s.utilization} tone={tone} className="flex-1" />
                              <span className={cn('w-11 text-right font-mono font-semibold tabular-nums', TONE[tone].text)}>{s.utilization}%</span>
                            </div>
                          </td>
                        </>
                      )}
                      <td className={cn('px-2 py-2 text-right font-mono tabular-nums', s.waitH >= 3 && 'text-orange-700', s.waitH >= 1.5 && s.waitH < 3 && 'text-amber-700')}>
                        {s.wip ? fmtHours(s.waitH) : '—'}
                      </td>
                      <td className="px-3 py-2">{s.accion?.accion ?? ''}</td>
                    </tr>
                    {abiertaEsta && (
                      <tr className="border-b bg-muted/30">
                        <td colSpan={8} className="px-4 py-3">
                          {s.units.length === 0 ? (
                            <p className="text-[12px] text-muted-foreground">Sin unidades en esta estación.</p>
                          ) : (
                            <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                              {s.units.map((u) => (
                                <li key={u.id} className="flex items-center justify-between gap-2 rounded-lg border bg-card px-3 py-2">
                                  <div className="min-w-0">
                                    <p className="truncate text-[12px]"><span className="font-mono font-semibold">{u.id}</span><span className="ml-1.5 text-muted-foreground">{u.tipo} · espera {fmtHours(u.waitingHours)}</span></p>
                                    <div className="mt-0.5"><SlaChip sla={u.sla} /></div>
                                  </div>
                                  <Button variant="outline" size="sm" className="h-7 shrink-0 gap-1 px-2 text-[11px]" onClick={() => onOpenTimeline?.(u)}>
                                    <History className="h-3 w-3" /> Línea de tiempo
                                  </Button>
                                </li>
                              ))}
                            </ul>
                          )}
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <section className="rounded-xl border bg-card p-4" data-testid="cuello-por-dia">
        <SectionHeader title="Cuello de botella de cada día · últimos 30 días" />
        {trend.length === 0 ? (
          <p className="mt-2 text-[12px] text-muted-foreground">Todavía no hay días registrados.</p>
        ) : (
          <>
            <div className="mt-3 flex flex-wrap gap-1.5">
              {trend.map((d) => (
                <span key={d.day} title={`${d.fechaTxt} · ${d.label}`} className="inline-flex flex-col items-center gap-1 rounded-md border bg-muted/30 px-2 py-1.5 text-[10px]">
                  <span className={cn('h-2 w-8 rounded-full', STATION_BAR[d.station] || 'bg-slate-400')} />
                  <span className="text-muted-foreground">{d.fechaTxt}</span>
                </span>
              ))}
            </div>
            <div className="mt-2.5 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-muted-foreground">
              {STATIONS.filter((s) => trendCounts[s.id]).map((s) => (
                <span key={s.id} className="inline-flex items-center gap-1">
                  <span className={cn('h-1.5 w-1.5 rounded-full', s.bar)} /> {s.label}
                  <span className="font-mono font-semibold text-foreground">{trendCounts[s.id]}</span>
                </span>
              ))}
            </div>
          </>
        )}
      </section>
    </>
  );
};

const ProximaSemana = ({ pron, sinCap, onConfigurar }) => {
  const ir = onConfigurar ? () => onConfigurar('estaciones') : undefined;
  if (pron?.pendiente) return <FaltaConfigurar que="Días hábiles por semana" onConfigurar={ir} testId="capacidad-semana-falta-configurar" />;
  if (!pron?.limitante) return null;
  if (sinCap) return <FaltaConfigurar que={AJUSTE_CAPACIDAD} onConfigurar={ir} testId="capacidad-semana-falta-configurar" />;
  return (
    <>
      <section className="rounded-xl border bg-card p-4">
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
          <div>
            <p className="text-[13px] font-semibold">De la capacidad a la producción esperada</p>
            <ul className="mt-2.5 space-y-2">
              {pron.pasos.map((p) => {
                const width = `${Math.max(2, (Math.abs(p.valor) / Math.max(pron.capacidadSemana, 1)) * 100)}%`;
                const label = p.id === 'capacidad' ? `Capacidad de la semana (${pron.limitante.label})` : p.label;
                return (
                  <li key={p.id} className={cn('text-[12.5px]', p.tipo === 'resta' && p.valor === 0 && 'opacity-60')}>
                    <div className="flex items-baseline justify-between gap-2">
                      <span className={cn(p.tipo === 'resta' ? 'pl-3 text-muted-foreground' : 'font-medium')}>{p.tipo === 'resta' ? '− ' : p.tipo === 'total' ? '= ' : ''}{label}</span>
                      <span className={cn('font-mono font-semibold tabular-nums', p.tipo === 'resta' && p.valor < 0 && 'text-amber-800', p.tipo === 'total' && 'text-sky-700')}>
                        {p.tipo === 'resta' ? Math.abs(p.valor) : p.valor} UP
                      </span>
                    </div>
                    <div className="mt-0.5 h-1.5 w-full rounded-full bg-muted">
                      <div className={cn('h-full rounded-full', p.tipo === 'base' ? 'bg-slate-400' : p.tipo === 'total' ? 'bg-sky-500' : 'bg-amber-400')} style={{ width }} />
                    </div>
                  </li>
                );
              })}
            </ul>
            <p className="mt-3 text-[11.5px] text-muted-foreground">
              Carga prevista en {pron.limitante.label}: <span className="font-mono text-foreground">{pron.cargaLimitante} UP</span> · capacidad efectiva: <span className="font-mono text-foreground">{pron.capacidadEfectiva} UP</span>
              {pron.demandaNoAtendida > 0 && <> · <span className="font-semibold text-orange-700">{pron.demandaNoAtendida} UP no alcanzan capacidad esta semana</span></>}
            </p>
          </div>
          <div>
            <p className="text-[13px] font-semibold">
              {pron.significativa ? <>Por qué hay diferencia <span className="font-normal text-muted-foreground">· brecha {pron.brecha} UP · {pron.brechaPct} %</span></> : 'Factores revisados'}
            </p>
            <ul className="mt-2.5 divide-y rounded-lg border">
              {pron.factores.map((f) => (
                <li key={f.id} className={cn('flex items-center justify-between gap-3 px-3 py-2 text-[12.5px]', !f.activo && 'text-muted-foreground')}>
                  <span className={cn(f.activo && 'font-medium')}>{FACTOR_LABEL[f.id] ?? f.label}</span>
                  <span className={cn('font-mono', f.activo && 'font-semibold text-amber-800')}>{f.valor}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="rounded-xl border bg-card p-4">
          <SectionHeader title={`Próxima semana · ${pron.limitante.label}`} description="Carga contra capacidad por día (UP)" />
          <div className="mt-3 h-52">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={pron.dias} barGap={2} barCategoryGap="26%">
                <CartesianGrid vertical={false} stroke={CHART.grid} />
                <XAxis dataKey="day" tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: CHART.muted }} />
                <YAxis allowDecimals={false} tickLine={false} axisLine={false} width={28} tick={{ fontSize: 11, fill: CHART.muted }} />
                <Tooltip cursor={{ fill: 'hsl(214 24% 93% / 0.6)' }} content={<ChartTip formatter={(v) => `${v} UP`} />} />
                <Legend iconType="circle" iconSize={8} {...LEYENDA} />
                <Bar dataKey="demanda" name="Carga conocida" fill={CHART.s1} radius={[4, 4, 0, 0]} />
                <Bar dataKey="capacidad" name="Capacidad" fill={CHART.s3} radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        <section className="rounded-xl border bg-card p-4">
          <SectionHeader title="Saturación prevista por estación" />
          <table className="mt-3 w-full text-[12.5px]">
            <thead>
              <tr className="text-left text-[11px] text-muted-foreground">
                <th className="pb-1.5 font-medium">Estación</th>
                <th className="pb-1.5 text-right font-medium">Carga</th>
                <th className="pb-1.5 text-right font-medium">Capacidad</th>
                <th className="w-[45%] pb-1.5 pl-3 font-medium">Utilización prevista</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {pron.porEstacion.map((p) => (
                <tr key={p.id}>
                  <td className="py-1.5 font-medium">{p.label}</td>
                  <td className="py-1.5 text-right font-mono tabular-nums">{p.carga}</td>
                  <td className="py-1.5 text-right font-mono tabular-nums">{p.capacidad}</td>
                  <td className="py-1.5 pl-3">
                    <div className="flex items-center gap-2">
                      <UtilizationBar pct={p.utilizacion} tone={p.saturacion.tone} className="flex-1" />
                      <span className={cn('w-11 text-right font-mono font-semibold tabular-nums', TONE[p.saturacion.tone].text)}>{p.utilizacion}%</span>
                      <span className={cn('w-[96px] truncate text-[11px]', TONE[p.saturacion.tone].text)}>{p.saturacion.label}</span>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </div>
    </>
  );
};

const SemanaEnCurso = ({ model, onConfigurar }) => (sinCapacidad(model.capacity?.total) ? (
  // Sin capacidad no hay utilización que pintar, ni la de hoy ni la de días anteriores (A1 de la auditoría de UX).
  sinEstacionesConCapacidad(model) ? null : (
    <FaltaConfigurar que={AJUSTE_CAPACIDAD} testId="capacidad-en-curso-falta-configurar"
      onConfigurar={onConfigurar ? () => onConfigurar('estaciones') : undefined} />
  )
) : (
  <section className="rounded-xl border bg-card p-4">
    <SectionHeader title="Utilización por estación y día" description="Semana en curso" />
    <div className="mt-3 overflow-x-auto">
      <table className="w-full border-separate border-spacing-[2px] text-[12px]">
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
            <tr><td colSpan={8} className="py-3 text-center text-[12px] text-muted-foreground" data-testid="heatmap-pendiente">
              Configuración pendiente: el inicio de semana (Configuración › Parámetros de operación) define los días de la semana en curso.
            </td></tr>
          )}
          {CAPACITY_HEATMAP.map((row) => (
            <tr key={row.station}>
              <td className="pr-2 font-medium">{stationLabel(row.station)}</td>
              {row.values.map((hist, i) => {
                // Hoy se lee del modelo vivo.
                const live = model.stations.find((st) => st.id === row.station);
                // Una estación sin capacidad configurada no tiene porcentaje hoy (A1 de la auditoría de UX): lo dice, sin un 0 % inventado.
                if (i === TODAY_WEEK_INDEX && live && sinCapacidad(live.capacityTotal)) {
                  return (
                    <td key={`${row.station}-${WEEK_DAYS[i]}`} className="h-8 min-w-[40px] rounded-md text-center text-[12px] text-muted-foreground" style={heatStyle(0)}
                      data-testid={`heatmap-sin-capacidad-${row.station}`}>Sin configurar</td>
                  );
                }
                const v = i === TODAY_WEEK_INDEX && live ? live.utilization : hist;
                return (
                  <td key={`${row.station}-${WEEK_DAYS[i]}`} title={`${stationLabel(row.station)} · ${WEEK_DAYS[i]} · ${v}%`}
                    className="h-8 min-w-[40px] rounded-md text-center font-mono font-semibold tabular-nums" style={heatStyle(v)}>
                    {v > 0 ? `${v}%` : '—'}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
    <div className="mt-2 flex items-center gap-2 text-[11px] text-muted-foreground">
      <span className="h-3 w-6 rounded-sm" style={heatStyle(30)} />
      <span className="h-3 w-6 rounded-sm" style={heatStyle(70)} />
      <span className="h-3 w-6 rounded-sm" style={heatStyle(100)} />
      <span>0 a 100 %</span>
      <span className="ml-2 h-3 w-6 rounded-sm" style={heatStyle(110)} />
      <span>sobre su capacidad</span>
    </div>
  </section>
));

// Un laboratorio recién instalado no tiene estaciones con capacidad: se dice aunque además falte otro ajuste (p. ej. días
// hábiles). Con estaciones y sin días hábiles el aviso no sale: lo que falta es el ajuste, que la próxima semana ya dice.
export const sinEstacionesConCapacidad = (model) => Boolean(model?.pronostico) && !model.pronostico.limitante && !(model.stations?.length);

const Capacidad = ({ model, onOpenTimeline, onConfigurar }) => {
  const [segmento, setSegmento] = useState('hoy');
  const pron = model.pronostico;
  const titulo = segmento === 'semana' ? 'Capacidad · próxima semana' : 'Capacidad y cuellos de botella';
  const descripcion = segmento === 'semana'
    ? `Cuánto se espera sacar en los próximos ${pron?.diasHabiles || 5} días hábiles y qué lo impide`
    : segmento === 'en-curso' ? 'Utilización de cada estación en los días de esta semana'
      : 'Cuánto puede sacar hoy cada estación y cuál está frenando al resto';

  return (
    <div className="flex-1 space-y-5 overflow-y-auto px-4 py-4 sm:px-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <SectionHeader title={titulo} description={descripcion} />
        <div className="flex items-center rounded-lg border bg-card p-0.5" role="group" aria-label="Periodo de capacidad">
          {SEGMENTOS.map((s) => (
            <button key={s.id} type="button" aria-pressed={segmento === s.id} onClick={() => setSegmento(s.id)}
              className={cn('h-8 rounded-md px-3 text-[12.5px] font-medium transition-colors',
                segmento === s.id ? 'bg-primary text-primary-foreground shadow-sm' : 'text-muted-foreground hover:bg-muted hover:text-foreground')}>
              {s.label}
            </button>
          ))}
        </div>
      </div>

      {/* Un laboratorio recién instalado aún no tiene estaciones con capacidad. */}
      {sinEstacionesConCapacidad(model) && (
        <FaltaConfigurar que={AJUSTE_CAPACIDAD} testId="capacidad-sin-estaciones"
          onConfigurar={onConfigurar ? () => onConfigurar('estaciones') : undefined} />
      )}

      {segmento === 'hoy' && <Hoy model={model} onOpenTimeline={onOpenTimeline} onConfigurar={onConfigurar} />}
      {segmento === 'semana' && <ProximaSemana pron={pron} sinCap={sinCapacidad(model.capacity?.total)} onConfigurar={onConfigurar} />}
      {segmento === 'en-curso' && <SemanaEnCurso model={model} onConfigurar={onConfigurar} />}
    </div>
  );
};

export default Capacidad;
