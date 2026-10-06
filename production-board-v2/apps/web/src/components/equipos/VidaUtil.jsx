import { useMemo, useState } from 'react';
import { Hourglass, RotateCcw, TrendingUp, CalendarClock } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { cn } from '@/lib/utils';
import { RECOMENDACION_META, DESGASTE_META, money } from './meta';
import { useEquipos, useConsultaEquipos } from './datos';
import { VidaUtilDialog } from './dialogos';
import {
  EmptyState,
  StatusBadge,
  EquipoIcon,
  Field,
  toneBadge,
  SoloLectura,
  EstadoConsulta,
  IncompleteState,
} from './shared';

const VidaUtil = () => {
  const { puedeGestionar, verEconomia } = useEquipos();
  const q = useConsultaEquipos('/equipos/vida-util');
  const [recomendacion, setRecomendacion] = useState('all');
  const [evaluar, setEvaluar] = useState(null);
  const items = useMemo(() => q.data?.items ?? [], [q.data]);
  const filtered = useMemo(() => items.filter((e) => recomendacion === 'all' || e.recommendation === recomendacion), [items, recomendacion]);
  const hasFilters = recomendacion !== 'all';
  const clear = () => setRecomendacion('all');
  const counts = Object.fromEntries(Object.keys(RECOMENDACION_META).map((k) => [k, items.filter((e) => e.recommendation === k).length]));
  const cfg = q.data?.config;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b bg-card px-4 py-2.5 sm:px-5">
        <Select value={recomendacion} onValueChange={setRecomendacion}>
          <SelectTrigger className="h-8 w-[200px] text-xs" aria-label="Filtrar por recomendación"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Todas las recomendaciones</SelectItem>
            {Object.entries(RECOMENDACION_META).map(([k, v]) => <SelectItem key={k} value={k}>{v.label}</SelectItem>)}
          </SelectContent>
        </Select>
        {hasFilters && (
          <Button variant="ghost" size="sm" className="h-8 gap-1.5 px-2 text-xs text-muted-foreground" onClick={clear}>
            <RotateCcw className="h-3 w-3" /> Limpiar
          </Button>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-2 border-b bg-muted/20 px-4 py-2 sm:px-5">
        <Hourglass className="h-3.5 w-3.5 text-muted-foreground" />
        <p className="text-[11px] text-muted-foreground">
          Vida útil estimada (estimación operativa, sin reglas fiscales) y recomendación · {counts.continuar ?? 0} continuar, {counts.evaluar ?? 0} evaluar, {counts.reponer ?? 0} reponer.
          {cfg && ` Evaluar desde ${cfg.umbral_evaluar_pct} % de vida consumida${cfg.evaluar_con_desgaste_alto ? ' o desgaste alto' : ''}; vida por defecto ${cfg.vida_util_default_anios} años.`}
        </p>
      </div>

      <EstadoConsulta query={q} loadingLabel="Calculando vida útil…">
        {q.data?.configuracion_pendiente && (
          <div className="px-4 pt-3 sm:px-6">
            <IncompleteState description="Falta la configuración «Vida útil y estimación operativa de reposición»: no se calcula la recomendación." />
          </div>
        )}
        {filtered.length === 0 ? (
          <EmptyState icon={Hourglass} title="Ningún equipo coincide con los filtros" description="Ajusta los filtros para ver la vida útil estimada de los equipos."
            action={hasFilters && <Button variant="outline" size="sm" className="mt-4 gap-1.5 bg-card" onClick={clear}><RotateCcw className="h-3.5 w-3.5" /> Limpiar filtros</Button>} />
        ) : (
          <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-6">
            <div className="grid gap-3 lg:grid-cols-2">
              {filtered.map((e) => {
                const rmeta = RECOMENDACION_META[e.recommendation];
                const dmeta = DESGASTE_META[e.wear_level];
                const pct = e.life_pct ?? 0;
                const vidaBar = pct >= 100 ? 'bg-red-400' : cfg && pct >= cfg.umbral_evaluar_pct ? 'bg-amber-400' : 'bg-emerald-400';
                return (
                  <div key={e.id} className="rounded-xl border bg-card p-4">
                    <div className="flex items-start gap-3">
                      <EquipoIcon tipo={e.type_code} />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-[11px] text-muted-foreground">{e.code}</span>
                          <StatusBadge status={e.status} />
                        </div>
                        <p className="mt-1 line-clamp-1 text-[13px] font-semibold text-foreground">{e.name}</p>
                        <p className="text-[11px] text-muted-foreground">{[e.brand, e.model].filter(Boolean).join(' · ') || '—'}</p>
                      </div>
                    </div>

                    <div className="mt-3">
                      <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                        <span>Vida útil consumida{e.life_source === 'configuracion' && ' (vida por defecto configurada)'}</span>
                        <span className="font-mono tabular-nums">{e.years_used ?? '—'} / {e.life_years ?? '—'} años</span>
                      </div>
                      <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={`Vida útil consumida ${e.code}`}>
                        <div className={cn('h-full rounded-full', vidaBar)} style={{ width: `${Math.min(100, pct)}%` }} />
                      </div>
                    </div>

                    <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-3">
                      <Field label="Adquisición" value={e.acquired_on ?? '—'} />
                      <Field label="Años usados" value={e.years_used ?? '—'} />
                      <Field label="Años restantes" value={e.years_remaining ?? '—'} />
                    </dl>

                    <div className="mt-3 flex flex-wrap items-center gap-2 border-t pt-3">
                      <span className={cn('rounded-full border px-2 py-0.5 text-[10px] font-medium', toneBadge(dmeta?.tone))}>{dmeta?.label ?? 'Desgaste sin evaluar'}</span>
                      {rmeta ? (
                        <span className={cn('inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium', toneBadge(rmeta.tone))}>
                          <TrendingUp className="h-3 w-3" /> {rmeta.label}
                        </span>
                      ) : <span className="text-[10px] text-muted-foreground">Sin recomendación</span>}
                    </div>
                    <p className="mt-2 text-[11px] leading-relaxed text-muted-foreground">{e.motivos.join(' ')}{e.wear_note && ` Desgaste: ${e.wear_note}`}</p>
                    {e.replacement_target_date && (
                      <p className="mt-1.5 inline-flex items-center gap-1 text-[11px] text-violet-700">
                        <CalendarClock className="h-3 w-3" /> Reposición planificada para {e.replacement_target_date}{e.replacement_note && ` · ${e.replacement_note}`}
                      </p>
                    )}
                    {verEconomia && e.reserva_mensual_estimada && (
                      <p className="mt-1.5 text-[10px] text-muted-foreground">
                        Estimación operativa (no contable): remanente {money(e.remanente_estimado)} · reserva sugerida {money(e.reserva_mensual_estimada)}/mes
                      </p>
                    )}

                    <div className="mt-3 flex items-center gap-2">
                      {puedeGestionar ? (
                        <Button variant="outline" size="sm" className="h-7 gap-1.5 text-[11px]" onClick={() => setEvaluar(e)}>Planificar reposición</Button>
                      ) : <SoloLectura />}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </EstadoConsulta>
      <VidaUtilDialog open={Boolean(evaluar)} onOpenChange={(o) => !o && setEvaluar(null)} item={evaluar} />
    </div>
  );
};

export default VidaUtil;
