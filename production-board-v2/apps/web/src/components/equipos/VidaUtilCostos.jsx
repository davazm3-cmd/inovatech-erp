import { useMemo, useState } from 'react';
import { Hourglass, RotateCcw, ArrowRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { cn } from '@/lib/utils';
import { useSession } from '@/lib/session';
import { puedeAbrir } from '@/lib/orderConfig';
import { RECOMENDACION_META } from './meta';
import { useEquipos, useConsultaEquipos } from './datos';
import { VidaUtilDialog } from './dialogos';
import { EmptyState, StatusBadge, EquipoIcon, money, toneBadge, EstadoConsulta, IncompleteState } from './shared';

import { fecha as fechaLab } from '@/lib/fechas';
// Qué equipos seguir usando, cuáles revisar y cuáles cambiar. Une la vida útil (todos con permiso de Equipos) con el costo
// de mantenimiento de las órdenes (solo con permiso económico). La reserva, el remanente y la depreciación viven en Finanzas.
const VidaUtilCostos = ({ onOpenFicha, onNavigateModule }) => {
  const { puedeGestionar, verEconomia } = useEquipos();
  const { can } = useSession();
  const q = useConsultaEquipos('/equipos/vida-util');
  const fin = useConsultaEquipos(verEconomia ? '/equipos/financiero' : null);
  const [recomendacion, setRecomendacion] = useState('all');
  const [planificar, setPlanificar] = useState(null);
  const items = useMemo(() => q.data?.items ?? [], [q.data]);
  const filtered = useMemo(() => items.filter((e) => recomendacion === 'all' || e.recommendation === recomendacion), [items, recomendacion]);
  const hasFilters = recomendacion !== 'all';
  const clear = () => setRecomendacion('all');
  const cfg = q.data?.config;
  const costos = useMemo(() => new Map((fin.data?.items ?? []).map((e) => [e.id, e.costo_periodo])), [fin.data]);
  const conCosto = verEconomia && Boolean(fin.data);
  const meses = fin.data?.meses ?? 12;
  const porReponer = items.filter((e) => e.recommendation === 'reponer').length;
  const porEvaluar = items.filter((e) => e.recommendation === 'evaluar').length;
  const irActivos = verEconomia && onNavigateModule && puedeAbrir('finanzas', 'activos', can);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <EstadoConsulta query={q} loadingLabel="Cargando vida útil…">
        <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b bg-card px-4 py-2.5 sm:px-5">
          <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
            Recomendación
            <Select value={recomendacion} onValueChange={setRecomendacion}>
              <SelectTrigger className="h-9 w-[190px] text-xs" aria-label="Filtrar por recomendación"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todas</SelectItem>
                {Object.entries(RECOMENDACION_META).map(([k, v]) => <SelectItem key={k} value={k}>{v.label}</SelectItem>)}
              </SelectContent>
            </Select>
          </label>
          {hasFilters && (
            <Button variant="ghost" size="sm" className="h-9 gap-1.5 px-2 text-xs text-muted-foreground" onClick={clear}>
              <RotateCcw className="h-3.5 w-3.5" /> Quitar filtros
            </Button>
          )}
          <span className="ml-auto text-xs text-muted-foreground">Mostrando {filtered.length} de {items.length}</span>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-6">
          {q.data?.configuracion_pendiente && (
            <div className="mb-4"><IncompleteState description="Falta configurar la vida útil de los equipos: todavía no hay recomendación." /></div>
          )}

          <div className={cn('mb-4 grid gap-3', conCosto ? 'sm:grid-cols-3' : 'sm:grid-cols-2')}>
            <Cifra label="Por reponer" value={porReponer} tone="orange" />
            <Cifra label="Por evaluar" value={porEvaluar} tone="amber" />
            {conCosto && <Cifra label={`Costo de mantenimiento, ${meses} meses`} value={money(fin.data.totales.costo_periodo)} />}
          </div>

          {filtered.length === 0 ? (
            <EmptyState icon={Hourglass} title={hasFilters ? 'Ningún equipo coincide con el filtro' : 'Todavía no hay equipos'}
              description={hasFilters ? 'Cambia la recomendación o quita el filtro.' : 'Aquí verás qué equipos seguir usando y cuáles cambiar.'}
              action={hasFilters && <Button variant="outline" size="sm" className="mt-4 h-9 gap-1.5 bg-card" onClick={clear}><RotateCcw className="h-3.5 w-3.5" /> Quitar filtros</Button>} />
          ) : (
            <div className="overflow-hidden rounded-xl border bg-card">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-muted/40 text-xs text-muted-foreground">
                    <tr>
                      <th scope="col" className="px-3 py-2.5 font-medium">Equipo</th>
                      <th scope="col" className="px-3 py-2.5 font-medium">Años de uso</th>
                      <th scope="col" className="px-3 py-2.5 font-medium">Recomendación</th>
                      {conCosto && <th scope="col" className="px-3 py-2.5 text-right font-medium">Mantenimiento, {meses} meses</th>}
                      <th scope="col" className="px-3 py-2.5"><span className="sr-only">Acciones</span></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {filtered.map((e) => {
                      const rmeta = RECOMENDACION_META[e.recommendation];
                      const pct = e.life_pct ?? 0;
                      const vidaBar = pct >= 100 ? 'bg-orange-400' : cfg && pct >= cfg.umbral_evaluar_pct ? 'bg-amber-400' : 'bg-emerald-400';
                      return (
                        <tr key={e.id}>
                          <td className="px-3 py-3">
                            <div className="flex items-center gap-2.5">
                              <EquipoIcon tipo={e.type_code} size="sm" />
                              <div className="min-w-0">
                                {onOpenFicha ? (
                                  <button type="button" onClick={() => onOpenFicha(e.id)} className="block text-left text-[13px] font-semibold text-foreground hover:underline">{e.name}</button>
                                ) : <p className="text-[13px] font-semibold text-foreground">{e.name}</p>}
                                <p className="flex flex-wrap items-center gap-1.5 font-mono text-xs text-muted-foreground">
                                  {e.code}{e.status === 'retirado' && <StatusBadge status={e.status} />}
                                </p>
                              </div>
                            </div>
                          </td>
                          <td className="px-3 py-3">
                            <div className="flex items-center gap-2">
                              <div className="h-2 w-24 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={`Vida útil consumida ${e.code}`}>
                                <div className={cn('h-full rounded-full', vidaBar)} style={{ width: `${Math.min(100, pct)}%` }} />
                              </div>
                              <span className="whitespace-nowrap tabular-nums text-muted-foreground">{e.years_used ?? '—'} de {e.life_years ?? '—'} años</span>
                            </div>
                          </td>
                          <td className="px-3 py-3">
                            {rmeta
                              ? <span className={cn('whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-medium', toneBadge(rmeta.tone))}>{rmeta.label}</span>
                              : <span className="text-muted-foreground">Sin recomendación</span>}
                            {e.replacement_target_date && <p className="mt-1 text-xs text-muted-foreground">Reposición para {fechaLab(e.replacement_target_date)}</p>}
                          </td>
                          {conCosto && <td className="px-3 py-3 text-right font-mono tabular-nums">{money(costos.get(e.id))}</td>}
                          <td className="px-3 py-3 text-right">
                            {puedeGestionar && (
                              <Button variant="outline" size="sm" className="h-9 text-xs" onClick={() => setPlanificar(e)}>Planificar reposición</Button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {irActivos && (
            <p className="mt-4 text-xs">
              <button type="button" onClick={() => onNavigateModule('finanzas', 'activos')} className="inline-flex items-center gap-1 font-medium text-primary hover:underline">
                Ver en Finanzas › Activos <ArrowRight className="h-3 w-3" />
              </button>
            </p>
          )}
        </div>
      </EstadoConsulta>
      <VidaUtilDialog open={Boolean(planificar)} onOpenChange={(o) => !o && setPlanificar(null)} item={planificar} />
    </div>
  );
};

const Cifra = ({ label, value, tone }) => (
  <div className="rounded-xl border bg-card p-4">
    <p className="text-xs text-muted-foreground">{label}</p>
    <p className={cn('mt-1 text-2xl font-bold tabular-nums', tone === 'orange' && 'text-orange-700', tone === 'amber' && 'text-amber-700')}>{value}</p>
  </div>
);

export default VidaUtilCostos;
