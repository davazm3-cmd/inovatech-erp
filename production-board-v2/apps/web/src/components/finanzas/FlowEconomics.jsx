import { useEffect, useMemo, useState } from 'react';
import { ArrowUpDown, TrendingUp, RotateCcw, Hourglass, AlertTriangle, Coins, Settings2 } from 'lucide-react';
import { BarChart, Bar, CartesianGrid, XAxis, YAxis, Tooltip, ResponsiveContainer } from 'recharts';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { useApiQuery } from '@/lib/useApi';
import { api, command } from '@/lib/api';
import { FLOW_COSTS } from '@/data/flow';
import { fmtMXN, fmtHours } from '@/lib/flow';
import { FlowKpi, SectionHeader, FlowNote, ChartTip, CHART, SlaChip } from '@/components/flow/shared';
import { filaEconomia } from './economiaFlujo';

// ── Economía de Flujo · Rentabilidad por Unidad de Producción ────────────────────────────────────────────────────
// Lee el flujo REAL (UP del servidor: ingreso = importe congelado de su trabajo, retrabajos registrados, riesgo de
// entrega) con los costos de referencia configurados (produccion.costos). Material y mano de obra son REALES a la fecha
// cuando la UP ya los tiene (consumos valorados por Inventarios con todos sus costos; participaciones de destajo
// calculadas, GET /finanzas/rentabilidad/unidades); si no, se estiman con finanzas.estimaciones_flujo y se rotulan
// «est.». Sin permiso o sin configuración, el valor se muestra como «—» (nunca un supuesto).

const AXIS = { fontSize: 11, fill: CHART.muted }; // H-109: ejes a 11 px
const v = (n) => (n === null || n === undefined || Number.isNaN(n) ? '—' : fmtMXN(n));
const Origen = ({ real }) => (
  <span className={cn('ms-1 rounded px-1 text-[10px] font-sans font-medium', real ? 'bg-emerald-50 text-emerald-700' : 'bg-muted text-muted-foreground')}
    title={real ? 'Costo real registrado a la fecha' : 'Estimación configurada (finanzas.estimaciones_flujo)'}>{real ? 'real' : 'est.'}</span>
);

// El modelo del tablero ya no trae las UP (paginación de Producción, 067d408): se pide el corte del tablero completo,
// página por página, con los mismos filtros de fábrica (sin entregadas).
function useUnidadesTablero() {
  const [unidades, setUnidades] = useState(null);
  useEffect(() => {
    const abort = new AbortController();
    (async () => {
      try {
        const cut = await command('/produccion/tablero/consultas', {}, { signal: abort.signal });
        const items = [];
        let cursor = null;
        do {
          const p = await api(`/produccion/tablero?consulta_id=${cut.consulta_id}&limit=50${cursor ? `&cursor=${cursor}` : ''}`, { signal: abort.signal });
          items.push(...(p.items ?? []));
          cursor = p.next_cursor;
        } while (cursor);
        if (!abort.signal.aborted) setUnidades(items);
      } catch {
        if (!abort.signal.aborted) setUnidades([]);
      }
    })();
    return () => abort.abort();
  }, []);
  return unidades;
}

const FlowEconomics = ({ model, onConfigurar }) => {
  const unidades = useUnidadesTablero();
  const [sortDir, setSortDir] = useState('desc');
  const est = useApiQuery('/configuracion/ajustes/finanzas.estimaciones_flujo');
  const estimaciones = est.data?.configurado ? est.data.payload : null;
  const costos = FLOW_COSTS.disponible ? FLOW_COSTS : null;
  // Costos reales a la fecha por UP (Inventarios y Destajo); sin permiso, la consulta falla y todo queda estimado.
  const reales = useApiQuery('/finanzas/rentabilidad/unidades');
  const realPorUp = useMemo(() => new Map((reales.data?.items || []).map((x) => [x.unit_id, x])), [reales.data]);

  // Cálculo de cada fila en economiaFlujo.js (probado sin navegador). Retraso: solo días de atraso real × costo de demora;
  // una UP en riesgo no suma un costo supuesto (DEF-05, H-72).
  const rows = useMemo(() => (unidades || []).filter((u) => u.uuid && !u.delivered)
    .map((u) => filaEconomia(u, { estimaciones, costos, real: realPorUp.get(u.uuid) || null })), [unidades, estimaciones, costos, realPorUp]);

  const sorted = useMemo(() => [...rows].sort((a, b) => {
    const x = a.margen ?? -Infinity, y = b.margen ?? -Infinity;
    return sortDir === 'desc' ? y - x : x - y;
  }), [rows, sortDir]);

  const totals = useMemo(() => {
    const conMargen = rows.filter((r) => r.margen !== null);
    const ingreso = conMargen.reduce((a, r) => a + r.ingreso, 0);
    return {
      // Margen = suma de los márgenes estimados de la tabla (no un factor fijo).
      margen: conMargen.length ? conMargen.reduce((a, r) => a + r.margen, 0) : null,
      margenPct: ingreso ? Math.round((conMargen.reduce((a, r) => a + r.margen, 0) / ingreso) * 100) : null,
      conMargen: conMargen.length,
      retrabajo: costos ? rows.reduce((a, r) => a + r.retrabajo, 0) : null,
      demora: costos ? rows.reduce((a, r) => a + r.demora, 0) : null,
      restriccion: model?.constraint?.costoEstimado ?? null,
      cod: costos && model?.stations?.length ? model.stations.reduce((a, s) => a + (s.costOfDelay || 0), 0) : null,
    };
  }, [rows, costos, model]);

  const porDentista = useMemo(() => {
    const acc = {};
    for (const r of rows) {
      const k = r.u.doctorId || r.u.dentista;
      if (!acc[k]) acc[k] = { key: k, dentista: r.u.dentista, pus: 0, ingreso: 0, margen: 0, completo: true, retrabajos: 0, riesgo: 0 };
      acc[k].pus += 1;
      acc[k].ingreso += r.ingreso ?? 0;
      if (r.margen === null) acc[k].completo = false; else acc[k].margen += r.margen;
      acc[k].retrabajos += r.u.retrabajos;
      if (r.u.sla !== 'ok') acc[k].riesgo += 1;
    }
    return Object.values(acc)
      .map((d) => ({ ...d, margen: d.completo ? d.margen : null, margenPct: d.completo && d.ingreso ? Math.round((d.margen / d.ingreso) * 100) : null }))
      .sort((a, b) => (b.margenPct ?? -Infinity) - (a.margenPct ?? -Infinity));
  }, [rows]);
  const minPct = Math.min(0, ...porDentista.map((d) => d.margenPct ?? 0));

  const c = model?.constraint;
  const perdidaDia = c && costos ? Math.abs(c.impactoUnidadesDia) * costos.margenPromedioPU : null;
  const sinIngreso = rows.length > 0 && rows.every((r) => r.ingreso == null);

  return (
    <div className="flex-1 space-y-5 overflow-y-auto px-4 py-4 sm:px-6">
      <SectionHeader
        title="Economía de Flujo"
        description="Rentabilidad por Unidad de Producción en proceso · ingreso real de la orden, material y mano de obra reales donde ya existen (el resto estimado y rotulado), retrabajos y riesgo del flujo real · no es contabilidad"
      />

      {(!estimaciones || !costos || sinIngreso) && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-900" data-testid="fin-flujo-aviso">
          <Settings2 className="h-3.5 w-3.5" />
          {!estimaciones && <span>{est.error?.status === 403 ? 'Sin permiso para leer las estimaciones de material y mano de obra.' : 'Estimaciones de material y mano de obra sin configurar (finanzas.estimaciones_flujo).'}</span>}
          {!costos && <span>Costos de referencia del flujo no disponibles (produccion.costos sin permiso o sin configurar).</span>}
          {sinIngreso && <span>Sin permiso de economía: el ingreso por UP no se muestra.</span>}
          <span>Los valores que dependen de ellos se muestran como «—».</span>
          {!estimaciones && est.data?.puede_editar && <Button size="sm" variant="outline" className="h-6 bg-card text-[11px]" onClick={onConfigurar}>Configurar</Button>}
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <FlowKpi label="Margen en proceso (real + est.)" value={v(totals.margen)} sub={totals.margen !== null ? `${totals.conMargen} UP · ${totals.margenPct ?? '—'}% del ingreso` : `${rows.length} UP · sin estimación`} icon={TrendingUp} tone="emerald" />
        <FlowKpi label="Costo del retrabajo" value={v(totals.retrabajo)} sub={costos ? `${fmtMXN(costos.costoRetrabajoPU)} por retrabajo` : 'Sin costos de referencia'} icon={RotateCcw} tone={totals.retrabajo > 0 ? 'amber' : undefined} />
        <FlowKpi label="Costo de retraso" value={v(totals.demora)} sub="UP con atraso · días × costo de demora" icon={Hourglass} tone={totals.demora > 0 ? 'red' : undefined} />
        <FlowKpi label="Costo de restricción" value={v(totals.restriccion)} sub={c ? `${c.label} · ${c.impactoUnidadesDia} UP/día` : '—'} icon={AlertTriangle} tone="red" />
        <FlowKpi label="Costo de Retraso total" value={v(totals.cod)} sub="Σ estaciones · por día" icon={Coins} />
      </div>

      <div className="rounded-xl border bg-card">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
          <div>
            <p className="text-[12px] font-semibold">Rentabilidad por Unidad de Producción</p>
            <p className="text-[11px] text-muted-foreground">Ingreso − material − mano de obra − retrabajo − retraso · «real» = costo registrado a la fecha; «est.» = estimación configurada</p>
          </div>
          <button type="button" onClick={() => setSortDir((d) => (d === 'desc' ? 'asc' : 'desc'))}
            className="inline-flex items-center gap-1.5 rounded-md border bg-card px-2 py-1 text-[11px] font-medium text-muted-foreground hover:text-foreground">
            <ArrowUpDown className="h-3 w-3" /> Margen {sortDir === 'desc' ? 'mayor → menor' : 'menor → mayor'}
          </button>
        </div>
        <div className="max-h-[480px] overflow-auto">
          {sorted.length === 0 ? (
            <p className="px-4 py-8 text-center text-xs text-muted-foreground">Sin Unidades de Producción en proceso.</p>
          ) : (
            <Table data-testid="fin-flujo-tabla">
              <TableHeader>
                <TableRow>
                  <TableHead className="text-[11px]">UP · Tipo</TableHead>
                  <TableHead className="text-[11px]">Orden · Dentista</TableHead>
                  <TableHead className="text-right text-[11px]">Ingreso</TableHead>
                  <TableHead className="text-right text-[11px]">Material</TableHead>
                  <TableHead className="text-right text-[11px]">Mano de obra</TableHead>
                  <TableHead className="text-right text-[11px]">Retrabajo</TableHead>
                  <TableHead className="text-right text-[11px]">Retraso</TableHead>
                  <TableHead className="text-right text-[11px]">Margen</TableHead>
                  <TableHead className="text-right text-[11px]">Margen %</TableHead>
                  <TableHead className="text-[11px]">Estado de Compromiso</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {sorted.map((r) => (
                  <TableRow key={r.u.uuid} className={cn(r.margen !== null && r.margen < 0 && 'bg-red-50/40')}>
                    <TableCell className="py-2">
                      <p className="font-mono text-[12px] font-semibold">{r.u.id}</p>
                      <p className="text-[11px] leading-tight">{r.u.tipo}</p>
                    </TableCell>
                    <TableCell className="py-2">
                      <p className="font-mono text-[11px]">{r.u.orderCode}</p>
                      <p className="text-[11px] text-muted-foreground">{r.u.dentista}</p>
                    </TableCell>
                    <TableCell className="py-2 text-right font-mono text-[12px] tabular-nums">{v(r.ingreso)}</TableCell>
                    <TableCell className={cn('py-2 text-right font-mono text-[11px] tabular-nums', r.materialReal ? 'text-foreground' : 'text-muted-foreground')}>
                      {v(r.material)}{r.material !== null && <Origen real={r.materialReal} />}
                    </TableCell>
                    <TableCell className={cn('py-2 text-right font-mono text-[11px] tabular-nums', r.manoReal ? 'text-foreground' : 'text-muted-foreground')}>
                      {v(r.mano)}{r.mano !== null && <Origen real={r.manoReal} />}
                    </TableCell>
                    <TableCell className={cn('py-2 text-right font-mono text-[11px] tabular-nums', r.retrabajo > 0 ? 'text-amber-700' : 'text-muted-foreground')}>{v(r.retrabajo)}</TableCell>
                    <TableCell className={cn('py-2 text-right font-mono text-[11px] tabular-nums', r.demora > 0 ? 'text-red-700' : 'text-muted-foreground')}>{v(r.demora)}</TableCell>
                    <TableCell className={cn('py-2 text-right font-mono text-[12px] font-semibold tabular-nums', r.margen === null ? 'text-muted-foreground' : r.margen < 0 ? 'text-red-700' : 'text-emerald-700')}>{v(r.margen)}</TableCell>
                    <TableCell className="py-2 text-right">
                      {r.margenPct === null ? <span className="font-mono text-[11px] text-muted-foreground">—</span> : (
                        <span className="inline-flex items-center gap-1.5">
                          <span className="h-1.5 w-12 overflow-hidden rounded-full bg-muted">
                            <span className="block h-full rounded-full" style={{ width: `${Math.max(0, Math.min(100, r.margenPct))}%`, background: r.margenPct >= 40 ? CHART.good : r.margenPct >= 20 ? CHART.warn : CHART.bad }} />
                          </span>
                          <span className="w-9 font-mono text-[11px] tabular-nums">{r.margenPct}%</span>
                        </span>
                      )}
                    </TableCell>
                    <TableCell className="py-2"><SlaChip sla={r.u.sla} /></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </div>
      </div>

      <div className="grid gap-3 xl:grid-cols-5">
        <div className="rounded-xl border bg-card xl:col-span-3">
          <div className="border-b px-4 py-3">
            <p className="text-[12px] font-semibold">Rentabilidad por Dentista</p>
            <p className="text-[11px] text-muted-foreground">Agregado de las Unidades de Producción en flujo (por dentista solicitante)</p>
          </div>
          <div className="grid gap-3 p-4 lg:grid-cols-5">
            <div className="lg:col-span-3">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="text-[11px]">Dentista</TableHead>
                    <TableHead className="text-right text-[11px]">UP</TableHead>
                    <TableHead className="text-right text-[11px]">Ingreso</TableHead>
                    <TableHead className="text-right text-[11px]">Margen</TableHead>
                    <TableHead className="text-right text-[11px]">%</TableHead>
                    <TableHead className="text-right text-[11px]">Retrab.</TableHead>
                    <TableHead className="text-right text-[11px]">Riesgo</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {porDentista.map((d) => (
                    <TableRow key={d.key}>
                      <TableCell className="py-1.5 text-[12px] font-medium">{d.dentista}</TableCell>
                      <TableCell className="py-1.5 text-right font-mono text-[11px] tabular-nums">{d.pus}</TableCell>
                      <TableCell className="py-1.5 text-right font-mono text-[11px] tabular-nums">{sinIngreso ? '—' : fmtMXN(d.ingreso)}</TableCell>
                      <TableCell className={cn('py-1.5 text-right font-mono text-[11px] font-semibold tabular-nums', d.margen === null ? 'text-muted-foreground' : d.margen < 0 ? 'text-red-700' : 'text-emerald-700')}>{v(d.margen)}</TableCell>
                      <TableCell className="py-1.5 text-right font-mono text-[11px] tabular-nums">{d.margenPct === null ? '—' : `${d.margenPct}%`}</TableCell>
                      <TableCell className={cn('py-1.5 text-right font-mono text-[11px] tabular-nums', d.retrabajos > 0 && 'text-amber-700')}>{d.retrabajos}</TableCell>
                      <TableCell className={cn('py-1.5 text-right font-mono text-[11px] tabular-nums', d.riesgo > 0 && 'text-red-700')}>{d.riesgo}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            <div className="lg:col-span-2">
              <p className="text-[11px] font-medium text-muted-foreground">Margen % por dentista</p>
              <div className="mt-2 h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={porDentista.filter((d) => d.margenPct !== null)} layout="vertical" margin={{ top: 4, right: 12, left: 4, bottom: 0 }}>
                    <CartesianGrid stroke={CHART.grid} horizontal={false} />
                    <XAxis type="number" tick={AXIS} tickLine={false} axisLine={false} domain={[minPct, 100]} tickFormatter={(x) => `${x}%`} />
                    <YAxis type="category" dataKey="dentista" tick={AXIS} tickLine={false} axisLine={false} width={110} tickFormatter={(x) => String(x).replace(/^Dr[a]?\.\s/, '')} />
                    <Tooltip content={<ChartTip formatter={(x) => `${x}%`} />} cursor={{ fill: 'hsl(214 24% 93% / 0.5)' }} />
                    <Bar dataKey="margenPct" name="Margen %" fill={CHART.s3} radius={[0, 4, 4, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>
        </div>

        <div className="rounded-xl border border-red-200 bg-card xl:col-span-2">
          <div className="border-b px-4 py-3">
            <p className="text-[12px] font-semibold">Costo de restricción</p>
            <p className="text-[11px] text-muted-foreground">Producción perdida en la restricción = producción perdida del sistema</p>
          </div>
          {c ? (
            <div className="space-y-3 p-4">
              <div className="flex items-baseline justify-between">
                <p className="text-[11px] text-muted-foreground">Restricción activa</p>
                <p className="text-sm font-bold">{c.label} <span className="font-mono text-[11px] font-normal text-muted-foreground">score {c.constraintScore}</span></p>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div className="rounded-lg border bg-muted/30 p-2.5">
                  <p className="text-[10px] uppercase tracking-[0.06em] text-muted-foreground">Producción perdida</p>
                  <p className="font-mono text-base font-semibold text-red-700">{c.impactoUnidadesDia} UP/día</p>
                </div>
                <div className="rounded-lg border bg-muted/30 p-2.5">
                  <p className="text-[10px] uppercase tracking-[0.06em] text-muted-foreground">Margen promedio por UP</p>
                  <p className="font-mono text-base font-semibold">{v(costos?.margenPromedioPU)}</p>
                </div>
                <div className="rounded-lg border bg-muted/30 p-2.5">
                  <p className="text-[10px] uppercase tracking-[0.06em] text-muted-foreground">Margen perdido / día</p>
                  <p className="font-mono text-base font-semibold text-red-700">{v(perdidaDia)}</p>
                </div>
                <div className="rounded-lg border bg-muted/30 p-2.5">
                  <p className="text-[10px] uppercase tracking-[0.06em] text-muted-foreground">Costo total estimado / día</p>
                  <p className="font-mono text-base font-semibold text-red-700">{v(c.costoEstimado)}</p>
                </div>
              </div>
              {c.costoEstimado != null && (
                <div>
                  <p className="text-[11px] font-medium text-muted-foreground">Proyección lineal 5 días hábiles</p>
                  <div className="mt-1.5 space-y-1">
                    {[1, 2, 3, 4, 5].map((d) => (
                      <div key={d} className="flex items-center gap-2 text-[11px]">
                        <span className="w-10 text-muted-foreground">D+{d}</span>
                        <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted"><span className="block h-full rounded-full" style={{ width: `${d * 20}%`, background: CHART.bad }} /></span>
                        <span className="w-24 text-right font-mono tabular-nums">{fmtMXN(c.costoEstimado * d)}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              <p className="text-[11px] leading-relaxed text-muted-foreground">
                Espera promedio en {c.label}: <span className="font-mono text-foreground">{fmtHours(c.waitH)}</span>.
                {costos ? ` Una hora de la restricción cuesta ${fmtMXN(costos.costoHoraRestriccion)} (costo de referencia configurado).` : ''}
              </p>
            </div>
          ) : (
            <p className="px-4 py-8 text-center text-xs text-muted-foreground">Sin restricción activa.</p>
          )}
        </div>
      </div>

      <FlowNote>
        Material «real» = consumos de la UP valorados con el método de Inventarios (todos con costo); mano de obra «real» = líneas de nómina de destajo de sus participaciones
        (todas calculadas). Ambos son a la fecha: la UP sigue en proceso. Donde aún no hay costo registrado se estima («est.»): material = % del ingreso por línea y mano de
        obra = minutos de proceso × costo por minuto (finanzas.estimaciones_flujo); retrabajo, retraso y restricción con los costos de referencia de produccion.costos.
        Retraso = días de atraso × costo de demora por UP y día; una UP en riesgo sin atraso no suma, porque el costo esperado de su retraso no está configurado.
        No es conciliación contable; el margen con costos reales de órdenes completas está en «Rentabilidad por orden».
      </FlowNote>
    </div>
  );
};

export default FlowEconomics;
