import { useEffect, useMemo, useState } from 'react';
import { Search, Package, Coins, Layers, RotateCcw, PackageMinus } from 'lucide-react';
import {
  BarChart,
  Bar,
  CartesianGrid,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
} from 'recharts';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { cn } from '@/lib/utils';
import { FlowKpi, SectionHeader, FlowNote, ChartTip, CHART } from '@/components/flow/shared';
import { MATERIALS_STATUS, fmtMoney, fmtQty } from './meta';
import { Pill } from './shared';
import { QueryState } from './ui';
import { useDebounced, useInvConsultaLista, usePermisos } from './useInventario';
import Paginacion from '@/components/produccion/Paginacion';
import ConsumoSheet from './ConsumoSheet';
import InutilizarConsumo from './InutilizarConsumo';

const AXIS = { fontSize: 11, fill: CHART.muted }; // H-109: ejes a 11 px

// Consumo por Unidad de Producción: SOLO hechos persistidos frente a la demanda congelada de la orden. El surtido
// entrega a la custodia de producción y no es consumo: «cargado» = consumo (directo o desde lo entregado) + pérdidas y bajas
// de lo entregado; «en custodia» = entregado al trabajo y aún sin resolver. Sin estimaciones por categoría ni lotes sintéticos.
// `contexto` (desde Producción: detalle de partida o materiales de la orden) llega con `q` = UP o folio y abre la vista
// filtrada, incluidas las UP ya entregadas.
const ConsumoPU = ({ contexto = null }) => {
  const [q, setQ] = useState(contexto?.q ?? '');
  const [todas, setTodas] = useState(Boolean(contexto?.q));
  useEffect(() => {
    if (contexto?.q) { setQ(contexto.q); setTodas(true); }
  }, [contexto?.nonce, contexto?.q]);
  const [consumirEn, setConsumirEn] = useState(null);
  const [inutilizarEn, setInutilizarEn] = useState(null);
  const permisos = usePermisos();
  const busqueda = useDebounced(q.trim());
  const query = useInvConsultaLista('/inventario/consumo-up/lista', {estado: todas ? 'todas' : 'activas', q: busqueda});

  const porEstacion = useMemo(() => (query.data?.by_station ?? []).map((s) => ({ name: s.label, costo: Number(s.costo ?? 0) })), [query.data]);

  return (
    <div className="flex-1 space-y-5 overflow-y-auto px-4 py-4 sm:px-6">
      <SectionHeader
        title="Consumo por Unidad de Producción"
        description="Material entregado, consumido y devuelto por UP · demanda congelada de la orden · datos del servidor"
        action={permisos.consumir ? (
          <Button size="sm" className="h-8 gap-1.5" onClick={() => setConsumirEn('')} data-testid="inv-consumo-abrir"><PackageMinus className="h-3.5 w-3.5" /> Registrar consumo</Button>
        ) : null}
      />
      <QueryState query={query}>
        {(d) => {
          const costos = !!d.costs.method;
          return (
            <>
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <FlowKpi label="Costo material · en proceso" value={costos ? fmtMoney(d.kpis.costo_en_proceso) : '—'} sub={`${d.kpis.ups_en_flujo} UP en flujo`} icon={Coins} />
                <FlowKpi label="Costo material · total listado" value={costos ? fmtMoney(d.kpis.costo_total) : '—'} sub={`${d.kpis.ups_con_material ?? 0} UP con material`} icon={Package} />
                <FlowKpi label="Lotes consumidos" value={d.kpis.lotes_consumidos} sub="lotes distintos trazados" icon={Layers} />
                <FlowKpi label="Costo de retrabajo" value={costos ? fmtMoney(d.kpis.costo_retrabajo) : '—'} sub={`${d.kpis.retrabajos} retrabajo(s)`} icon={RotateCcw}
                  tone={costos && Number(d.kpis.costo_retrabajo) > 0 ? 'amber' : undefined} />
              </div>
              {!costos && <p className="text-[11px] text-muted-foreground">{d.costs.visible ? 'Sin método de costeo configurado: se muestran cantidades.' : 'Los costos requieren «Pagos y costos»: se muestran cantidades.'}</p>}

              <div className="grid gap-3 lg:grid-cols-3">
                <div className="rounded-xl border bg-card p-4 lg:col-span-1">
                  <p className="text-[11px] font-medium text-muted-foreground">Costo material por estación actual (UP en flujo)</p>
                  <div className="mt-2 h-48">
                    {costos && porEstacion.length ? (
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={porEstacion} layout="vertical" margin={{ top: 4, right: 12, left: 8, bottom: 0 }}>
                          <CartesianGrid stroke={CHART.grid} horizontal={false} />
                          <XAxis type="number" tick={AXIS} tickLine={false} axisLine={false} tickFormatter={(v) => `$${Math.round(v)}`} />
                          <YAxis type="category" dataKey="name" tick={AXIS} tickLine={false} axisLine={false} width={64} />
                          <Tooltip content={<ChartTip formatter={(v) => fmtMoney(v)} />} cursor={{ fill: 'hsl(214 24% 93% / 0.5)' }} />
                          <Bar dataKey="costo" name="Costo material" fill={CHART.s1} radius={[0, 4, 4, 0]} />
                        </BarChart>
                      </ResponsiveContainer>
                    ) : (
                      <p className="pt-16 text-center text-[11px] text-muted-foreground">{costos ? 'Sin consumo en UP en flujo.' : 'Requiere costos visibles.'}</p>
                    )}
                  </div>
                </div>

                <div className="rounded-xl border bg-card lg:col-span-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
                    <p className="text-[12px] font-semibold">Detalle por Unidad de Producción</p>
                    <div className="flex items-center gap-3">
                      <label className="flex items-center gap-1.5 text-[11px] text-muted-foreground"><Switch checked={todas} onCheckedChange={setTodas} /> Incluir entregadas</label>
                      <div className="relative w-full sm:w-56">
                        <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar UP, orden o trabajo…" className="h-8 bg-card pl-8 text-xs" />
                      </div>
                    </div>
                  </div>
                  <div className="max-h-[520px] overflow-auto">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead className="text-[11px]">UP</TableHead>
                          <TableHead className="text-[11px]">Estación</TableHead>
                          <TableHead className="text-[11px]">Material · lotes · cargado / demanda · en custodia</TableHead>
                          <TableHead className="text-right text-[11px]">Costo material</TableHead>
                          <TableHead className="w-10" />
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {d.items.length === 0 && (
                          <TableRow><TableCell colSpan={5} className="py-8 text-center text-xs text-muted-foreground">Sin unidades de producción que coincidan.</TableCell></TableRow>
                        )}
                        {d.items.map((u) => {
                          return (
                            <TableRow key={u.id} className="align-top" data-testid="inv-consumo-up-fila">
                              <TableCell className="py-2.5">
                                <p className="font-mono text-[12px] font-semibold">{u.code}</p>
                                <p className="text-[11px]">{u.work_name}</p>
                                <p className="font-mono text-[10px] text-muted-foreground">{u.folio}</p>
                                <div className="mt-1"><Pill meta={MATERIALS_STATUS[u.materials_status] ?? MATERIALS_STATUS['sin-demanda']} /></div>
                              </TableCell>
                              <TableCell className="py-2.5 text-[12px]">
                                {u.station_label}
                                <span className="mt-1 block text-[10px] text-muted-foreground">{u.status === 'entregada' ? 'Entregada' : u.status === 'lista' ? 'Lista' : 'En flujo'}{u.reworks ? ` · ${u.reworks} retrabajo(s)` : ''}</span>
                              </TableCell>
                              <TableCell className="py-2.5">
                                {u.materials.length === 0 && <p className="text-[11px] text-muted-foreground">Sin demanda ni consumo registrados.</p>}
                                <ul className="space-y-1">
                                  {u.materials.map((m) => (
                                    <li key={m.sku_id} className="flex flex-wrap items-center gap-1.5 text-[11px]">
                                      <span className={cn('rounded-full border px-1.5 py-px text-[10px] font-medium', Number(m.retrabajo) > 0 ? 'border-amber-200 bg-amber-50 text-amber-800' : 'border-slate-200 bg-slate-50 text-slate-700')}>{m.sku_name}</span>
                                      {m.lots?.length > 0 && <span className="font-mono text-[10px] text-muted-foreground">{m.lots.join(', ')}</span>}
                                      <span className="font-mono text-[10px] tabular-nums" title="Cargado al trabajo (consumo, pérdidas y bajas) / demanda vigente">{fmtQty(m.neto, m.unit)}{m.demand ? ` / ${fmtQty(m.demand)}` : ''}</span>
                                      {Number(m.en_custodia) > 0 && <span className="rounded border border-violet-200 bg-violet-50 px-1 font-mono text-[10px] text-violet-700" title="Entregado al trabajo y aún sin consumir ni resolver">en custodia {fmtQty(m.en_custodia, m.unit)}</span>}
                                      {costos && m.costo && <span className="font-mono text-[10px] text-muted-foreground">{fmtMoney(m.costo)}</span>}
                                      {Number(m.retrabajo) > 0 && <span className="text-[10px] font-semibold uppercase text-amber-700">retrabajo</span>}
                                    </li>
                                  ))}
                                </ul>
                              </TableCell>
                              <TableCell className="py-2.5 text-right font-mono text-[12px] font-semibold tabular-nums">{costos ? fmtMoney(u.cost) : '—'}</TableCell>
                              <TableCell className="py-2.5">
                                {permisos.consumir && u.status !== 'entregada' && u.status !== 'cancelada' && (
                                  <Button variant="ghost" size="sm" className="h-7 px-2" title="Registrar consumo" onClick={() => setConsumirEn(u.id)}><PackageMinus className="h-3.5 w-3.5" /></Button>
                                )}
                                {permisos.inutilizar && u.materials.some((m) => Number(m.consumo) > 0) && (
                                  <Button variant="ghost" size="sm" className="h-7 px-2 text-red-700" title="Consumo inutilizado (el trabajo se rehace)" data-testid="inv-inutilizar-abrir"
                                    onClick={() => setInutilizarEn(u)}><RotateCcw className="h-3.5 w-3.5" /></Button>
                                )}
                              </TableCell>
                            </TableRow>
                          );
                        })}
                      </TableBody>
                    </Table>
                  </div>
                  <Paginacion pagina={query} />
                </div>
              </div>
            </>
          );
        }}
      </QueryState>
      <FlowNote>
        Consumo ≠ conciliación de inventario. El surtido entrega el material a la custodia de producción del trabajo (sigue siendo inventario, en proceso); el consumo
        lo descuenta de ella y carga su costo una sola vez. El consumo directo de un almacén también carga. La devolución solo regresa lo entregado y no consumido. El costo
        usa el método de costeo configurado.
      </FlowNote>
      <ConsumoSheet open={consumirEn !== null} onOpenChange={(o) => !o && setConsumirEn(null)} unitId={consumirEn || null} />
      {inutilizarEn && <InutilizarConsumo unidad={inutilizarEn} onClose={() => setInutilizarEn(null)} />}
    </div>
  );
};

export default ConsumoPU;
