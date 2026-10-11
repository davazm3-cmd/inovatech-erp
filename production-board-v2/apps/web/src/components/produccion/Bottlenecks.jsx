import { useState } from 'react';
import { ChevronDown, ChevronRight, History, UserRound, Search, Zap, Link2, TrendingUp, Repeat } from 'lucide-react';
import { STATIONS } from '@/lib/orderConfig';
import { fmtHours, fmtMXN, scoreTone, constraintTrend } from '@/lib/flow';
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
import {
  TONE,
  SlaChip,
  PriorityChip,
  ScoreBar,
  UtilizationBar,
  SectionHeader,
  FlowNote,
} from '@/components/flow/shared';

// Los 5 pasos de enfoque (Teoría de Restricciones).
const TOC_STEPS = [
  { id: 'identificar', label: '1 · Identificar', icon: Search, descripcion: 'La estación con mayor Índice de Restricción limita la producción diaria del sistema.' },
  { id: 'explotar', label: '2 · Explotar', icon: Zap, descripcion: 'Sacar el máximo de la restricción sin invertir: secuencia, prioridad, cero esperas.' },
  { id: 'subordinar', label: '3 · Subordinar', icon: Link2, descripcion: 'El resto del sistema trabaja al ritmo de la restricción; no sobreproducir hacia ella.' },
  { id: 'elevar', label: '4 · Elevar', icon: TrendingUp, descripcion: 'Aumentar capacidad de la restricción: personas, turnos, tecnología.' },
  { id: 'repetir', label: '5 · Repetir', icon: Repeat, descripcion: 'Si la restricción se mueve, volver al paso 1. No dejar que la inercia sea la restricción.' },
];

const ESFUERZO_CHIP = {
  bajo: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  medio: 'border-amber-200 bg-amber-50 text-amber-800',
  alto: 'border-red-200 bg-red-50 text-red-700',
};

const STATION_BAR = Object.fromEntries(STATIONS.map((s) => [s.id, s.bar]));

const Bottlenecks = ({ model, onOpenTimeline }) => {
  const { stations, constraint } = model;
  const [expanded, setExpanded] = useState(null);
  const sorted = [...stations].sort((a, b) => b.constraintScore - a.constraintScore);
  const trend = constraintTrend();
  const trendCounts = trend.reduce((acc, d) => ({ ...acc, [d.station]: (acc[d.station] || 0) + 1 }), {});
  const topTrend = Object.entries(trendCounts).sort((a, b) => b[1] - a[1])[0];

  const acciones = constraint?.acciones || [];
  const byTipo = TOC_STEPS.map((step) => ({
    ...step,
    acciones: step.id === 'identificar' || step.id === 'repetir' ? [] : acciones.filter((a) => a.tipo === step.id),
  }));

  return (
    <div className="flex-1 space-y-5 overflow-y-auto px-4 py-4 sm:px-6">
      <SectionHeader
        title="Motor de Restricciones"
        description="Ranking de estaciones por Índice de Restricción · Costo de Retraso · acción sugerida (Teoría de Restricciones)"
      />


      {/* Tabla de restricciones */}
      <section className="rounded-xl border bg-card">
        <div className="border-b px-4 py-3">
          <SectionHeader title="Ranking de restricciones" description="Haz clic en una estación para ver sus Unidades de Producción" />
        </div>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-8" />
              <TableHead className="text-[11px]">Estación</TableHead>
              <TableHead className="text-right text-[11px]">En proceso</TableHead>
              <TableHead className="text-right text-[11px]">Espera</TableHead>
              <TableHead className="w-[150px] text-[11px]">Utilización</TableHead>
              <TableHead className="w-[150px] text-[11px]">Índice de Restricción</TableHead>
              <TableHead className="text-right text-[11px]">Costo de Retraso</TableHead>
              <TableHead className="text-[11px]">Prioridad</TableHead>
              <TableHead className="text-[11px]">Acción sugerida</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {sorted.map((s) => {
              const Icon = s.icon;
              const isConstraint = s.id === constraint?.id;
              const isOpen = expanded === s.id;
              const cTone = scoreTone(s.constraintScore);
              const uTone = s.saturacion.tone;
              return [
                <TableRow
                  key={s.id}
                  onClick={() => setExpanded(isOpen ? null : s.id)}
                  className={cn('cursor-pointer', isConstraint && 'border-l-[3px] border-l-red-500 bg-red-50/40')}
                >
                  <TableCell className="py-2 pr-0 text-muted-foreground">
                    {isOpen ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
                  </TableCell>
                  <TableCell className="py-2">
                    <div className="flex items-center gap-2">
                      <span className={cn('flex h-7 w-7 items-center justify-center rounded-md border', s.tile)}>
                        <Icon className="h-3.5 w-3.5" strokeWidth={1.8} />
                      </span>
                      <div className="min-w-0">
                        <p className="text-[12px] font-semibold leading-tight">{s.label}</p>
                        <p className="inline-flex items-center gap-1 text-[10px] text-muted-foreground">
                          <UserRound className="h-2.5 w-2.5" /> {s.responsable || '—'}
                        </p>
                      </div>
                    </div>
                  </TableCell>
                  <TableCell className="py-2 text-right font-mono text-[12px] font-semibold tabular-nums">{s.wip}</TableCell>
                  <TableCell className={cn('py-2 text-right font-mono text-[12px] tabular-nums', s.waitH >= 3 && 'text-red-700', s.waitH >= 1.5 && s.waitH < 3 && 'text-amber-700')}>
                    {fmtHours(s.waitH)}
                  </TableCell>
                  <TableCell className="py-2">
                    <div className="flex items-center gap-2">
                      <UtilizationBar pct={s.utilization} tone={uTone} className="flex-1" />
                      <span className={cn('w-10 text-right font-mono text-[11px] font-semibold tabular-nums', TONE[uTone].text)} title={`${s.capacityUsed} ÷ ${s.capacityTotal} × 100 · ${s.saturacion.label}`}>{s.utilization}%</span>
                    </div>
                  </TableCell>
                  <TableCell className="py-2">
                    <ScoreBar score={s.constraintScore} tone={cTone} />
                  </TableCell>
                  <TableCell className="py-2 text-right font-mono text-[12px] tabular-nums">{fmtMXN(s.costOfDelay)}</TableCell>
                  <TableCell className="py-2"><PriorityChip prioridad={s.prioridad} /></TableCell>
                  <TableCell className="py-2 text-[11px]">
                    {s.accion ? (
                      <span>
                        {s.accion.accion}
                        <span className="ml-1.5 font-mono text-[10px] text-emerald-700">{s.accion.impacto}</span>
                      </span>
                    ) : (
                      <span className="text-muted-foreground">Sin acción pendiente</span>
                    )}
                  </TableCell>
                </TableRow>,
                isOpen && (
                  <TableRow key={`${s.id}-units`} className="bg-muted/30 hover:bg-muted/30">
                    <TableCell colSpan={9} className="px-4 py-3">
                      {s.units.length === 0 ? (
                        <p className="text-[11px] text-muted-foreground">Sin Unidades de Producción de esta estación en esta página.</p>
                      ) : (
                        <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                          {s.units.map((u) => (
                            <li key={u.id} className="flex items-center justify-between gap-2 rounded-lg border bg-card px-3 py-2">
                              <div className="min-w-0">
                                <p className="truncate text-[12px]">
                                  <span className="font-mono font-semibold">{u.id}</span>
                                  <span className="ml-1.5 text-muted-foreground">{u.tipo}</span>
                                </p>
                                <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[10px] text-muted-foreground">
                                  <span className="font-mono">{u.orderCode}</span>
                                  <span>Espera <span className="font-mono text-foreground">{fmtHours(u.waitingHours)}</span></span>
                                  <SlaChip sla={u.sla} />
                                </p>
                              </div>
                              <Button variant="outline" size="sm" className="h-7 shrink-0 gap-1 px-2 text-[11px]" onClick={() => onOpenTimeline?.(u)}>
                                <History className="h-3 w-3" /> Línea de tiempo
                              </Button>
                            </li>
                          ))}
                        </ul>
                      )}
                    </TableCell>
                  </TableRow>
                ),
              ];
            })}
          </TableBody>
        </Table>
      </section>

      {/* Plan de Teoría de Restricciones */}
      {constraint && (
        <section className="space-y-3">
          <SectionHeader
            title={`Plan de restricciones — 5 pasos · ${constraint.label}`}
            description="Acciones recomendadas agrupadas por paso de enfoque"
          />
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-5">
            {byTipo.map((step) => {
              const Icon = step.icon;
              const active = step.acciones.length > 0 || step.id === 'identificar';
              return (
                <div key={step.id} className={cn('flex flex-col rounded-xl border bg-card p-3.5', !active && 'opacity-70')}>
                  <div className="flex items-center gap-2">
                    <span className="flex h-7 w-7 items-center justify-center rounded-md border bg-muted/50 text-primary">
                      <Icon className="h-3.5 w-3.5" />
                    </span>
                    <p className="text-[12px] font-semibold">{step.label}</p>
                  </div>
                  <p className="mt-2 text-[11px] leading-snug text-muted-foreground">{step.descripcion}</p>
                  {step.id === 'identificar' && (
                    <p className="mt-2 rounded-md border border-red-200 bg-red-50 px-2 py-1.5 text-[11px] text-red-800">
                      <span className="font-semibold">{constraint.label}</span> · índice {constraint.constraintScore} · utilización {constraint.utilization}% ({constraint.capacityUsed} ÷ {constraint.capacityTotal} UP)
                      {constraint.sobrecapacidad > 0 && <span className="mt-1 block">Sobrecapacidad +{constraint.sobrecapacidad} UP: {constraint.motivoSobrecapacidad}.</span>}
                      <span className="mt-1 block">Espera {fmtHours(constraint.waitH)} · costo estimado {fmtMXN(constraint.costoEstimado)}</span>
                    </p>
                  )}
                  {step.id === 'repetir' && constraint.siguiente && (
                    <p className="mt-2 rounded-md border bg-muted/40 px-2 py-1.5 text-[11px]">
                      Siguiente probable: <span className="font-semibold">{constraint.siguiente.label}</span>
                      <span className="ml-1 font-mono text-muted-foreground">índice {constraint.siguiente.constraintScore}</span>
                    </p>
                  )}
                  {step.acciones.length > 0 && (
                    <ul className="mt-2 space-y-2">
                      {step.acciones.map((a) => (
                        <li key={a.id} className="rounded-md border bg-muted/30 px-2.5 py-2">
                          <p className="text-[11px] font-medium leading-snug">{a.accion}</p>
                          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                            <span className="rounded-full border border-emerald-200 bg-emerald-50 px-1.5 py-px font-mono text-[10px] font-semibold text-emerald-700">{a.impacto}</span>
                            <span className={cn('rounded-full border px-1.5 py-px text-[10px] font-medium capitalize', ESFUERZO_CHIP[a.esfuerzo] || ESFUERZO_CHIP.medio)}>
                              esfuerzo {a.esfuerzo}
                            </span>
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Tendencia de la restricción */}
      <section className="rounded-xl border bg-card p-4">
        <SectionHeader
          title="Tendencia de la Restricción · 14 días"
          description={topTrend ? `${STATIONS.find((s) => s.id === topTrend[0])?.label || topTrend[0]} fue la restricción ${topTrend[1]}/${trend.length} días` : undefined}
        />
        <div className="mt-3 flex flex-wrap gap-1.5">
          {trend.map((d) => (
            <span
              key={d.day}
              title={`${d.day} · ${d.label}`}
              className="inline-flex flex-col items-center gap-1 rounded-md border bg-muted/30 px-2 py-1.5 text-[10px]"
            >
              <span className={cn('h-2 w-8 rounded-full', STATION_BAR[d.station] || 'bg-slate-400')} />
              <span className="text-muted-foreground">{d.day}</span>
            </span>
          ))}
        </div>
        <div className="mt-2.5 flex flex-wrap gap-x-4 gap-y-1 text-[10px] text-muted-foreground">
          {STATIONS.filter((s) => trendCounts[s.id]).map((s) => (
            <span key={s.id} className="inline-flex items-center gap-1">
              <span className={cn('h-1.5 w-1.5 rounded-full', s.bar)} /> {s.label}
              <span className="font-mono font-semibold text-foreground">{trendCounts[s.id]}</span>
            </span>
          ))}
        </div>
      </section>

      <FlowNote>
        El Índice de Restricción combina utilización, espera, participación del trabajo en proceso y riesgo de entrega (0–100)
        con los pesos configurados. El Costo de Retraso es una estimación en MXN con los costos de referencia configurados
        (UP excedentes × costo de demora por día + UP en proceso × horas de espera × costo de espera; las UP en riesgo no suman
        porque el costo esperado de su retraso no está configurado); sin permiso o sin costos configurados se muestra «—». Hechos registrados en la base.
      </FlowNote>
    </div>
  );
};

export default Bottlenecks;
