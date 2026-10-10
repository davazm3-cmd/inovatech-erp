import { useState } from 'react';
import { BarChart3, Coins, CalendarRange } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { STOCK_STATES, STOCK_STATE_ORDER, MOVEMENT_KINDS, TONE_BAR, fmtQty, fmtMoney, fmtDate } from './meta';
import { toneDot } from './shared';
import { QueryState } from './ui';
import { useInvQuery } from './useInventario';
import SaldosFecha from './SaldosFecha';

const BarRow = ({ label, value, max, tone, text }) => {
  const pct = max > 0 ? Math.round((Number(value) / max) * 100) : 0;
  return (
    <div className="flex items-center gap-3">
      <span className="w-36 shrink-0 truncate text-[11px] text-muted-foreground" title={label}>{label}</span>
      <div className="h-3 flex-1 overflow-hidden rounded-full bg-muted">
        <div className={cn('h-full rounded-full', TONE_BAR[tone] || 'bg-slate-400')} style={{ width: `${Math.max(0, pct)}%` }} />
      </div>
      <span className="w-28 shrink-0 text-right font-mono text-xs tabular-nums text-foreground">{text}</span>
    </div>
  );
};
const maximo = (rows, campo) => Math.max(1, ...rows.map((r) => Number(r[campo] ?? 0)));
const CAUSAS = { menor_consumo: 'Menor consumo', no_necesario: 'No fue necesario', sustitucion: 'Sustitución' };
const ESTADOS_DIF = { en_revision: 'en revisión', aceptada: 'aceptada', no_confirmada: 'no confirmada' };
const RE_DIA = /^\d{4}-\d{2}-\d{2}$/;

// Reportes del periodo (zona horaria del laboratorio). Cantidades en su unidad (no se suman unidades distintas); valores
// solo con permiso de costos y método configurado; margen solo con permiso de economía de órdenes.
const Reportes = () => {
  const [desde, setDesde] = useState('');
  const [hasta, setHasta] = useState('');
  const params = new URLSearchParams();
  if (RE_DIA.test(desde)) params.set('dia_desde', desde);
  if (RE_DIA.test(hasta)) params.set('dia_hasta', hasta);
  const query = useInvQuery(`/inventario/reportes?${params}`);

  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <BarChart3 className="h-4 w-4 text-primary" />
          <h2 className="text-sm font-semibold">Reportes de inventario</h2>
        </div>
        <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
          <CalendarRange className="h-3.5 w-3.5" />
          <Input type="date" value={desde} onChange={(e) => setDesde(e.target.value)} className="h-8 w-[140px] text-xs" aria-label="Desde" data-testid="inv-rep-desde" />
          <span>a</span>
          <Input type="date" value={hasta} onChange={(e) => setHasta(e.target.value)} className="h-8 w-[140px] text-xs" aria-label="Hasta" />
        </div>
      </div>
      <QueryState query={query}>
        {(d) => {
          const costos = !!d.costs.method;
          return (
            <>
              <p className="mt-0.5 text-[11px] text-muted-foreground">
                Periodo {fmtDate(d.periodo.desde)} – {fmtDate(d.periodo.hasta)} ({d.periodo.timezone}). No se suman unidades incompatibles. No sustituye a Inteligencia de Negocios.
                {!costos && (d.costs.visible ? ' Sin método de costeo configurado: se muestran cantidades.' : ' Los valores en pesos requieren «Pagos y costos».')}
              </p>

              {d.valor && (
                <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-3">
                  <div className="rounded-xl border bg-card p-4">
                    <div className="flex items-center gap-2 text-emerald-700"><Coins className="h-4 w-4" /><span className="text-[11px] font-medium">Valor apto (hoy)</span></div>
                    <p className="mt-2 text-xl font-bold tabular-nums text-foreground">{fmtMoney(d.valor.apto)}</p>
                    <p className="text-[11px] text-muted-foreground">Disponible + reservado + cuarentena</p>
                  </div>
                  <div className="rounded-xl border bg-card p-4">
                    <div className="flex items-center gap-2 text-amber-700"><Coins className="h-4 w-4" /><span className="text-[11px] font-medium">Pérdida potencial</span></div>
                    <p className="mt-2 text-xl font-bold tabular-nums text-foreground">{fmtMoney(d.valor.perdida)}</p>
                    <p className="text-[11px] text-muted-foreground">Caducado + dañado + bloqueado</p>
                  </div>
                  <div className="rounded-xl border bg-card p-4">
                    <div className="flex items-center gap-2 text-blue-700"><BarChart3 className="h-4 w-4" /><span className="text-[11px] font-medium">Valor total</span></div>
                    <p className="mt-2 text-xl font-bold tabular-nums text-foreground">{fmtMoney(d.valor.total)}</p>
                    <p className="text-[11px] text-muted-foreground">Apto + pérdida potencial · {d.costs.method} · existencia al {fmtDate(d.valor.al)}, no del periodo</p>
                  </div>
                </div>
              )}

              <div className="mt-4 grid gap-4 lg:grid-cols-2">
                {d.valor && (
                  <div className="rounded-xl border bg-card p-4">
                    <h3 className="text-sm font-semibold">Valor por estado</h3>
                    <div className="mt-4 space-y-2.5">
                      {d.valor.by_state.map((r) => (
                        <BarRow key={r.state} label={STOCK_STATES[r.state]?.label ?? r.state} value={r.valor} max={maximo(d.valor.by_state, 'valor')} tone={STOCK_STATES[r.state]?.tone} text={fmtMoney(r.valor)} />
                      ))}
                    </div>
                  </div>
                )}
                {d.valor && (
                  <div className="rounded-xl border bg-card p-4">
                    <h3 className="text-sm font-semibold">Valor por almacén</h3>
                    <div className="mt-4 space-y-2.5">
                      {d.valor.by_warehouse.map((r, i) => (
                        <BarRow key={r.warehouse_code} label={r.warehouse_name} value={r.valor ?? 0} max={maximo(d.valor.by_warehouse, 'valor')} tone={['blue', 'teal', 'amber', 'violet'][i % 4]} text={fmtMoney(r.valor ?? '0')} />
                      ))}
                    </div>
                  </div>
                )}
                <div className="rounded-xl border bg-card p-4">
                  <h3 className="text-sm font-semibold">Movimientos por tipo</h3>
                  <p className="text-[11px] text-muted-foreground">Cantidad de movimientos del libro mayor en el periodo.</p>
                  <div className="mt-4 space-y-2.5">
                    {d.movimientos_por_tipo.length === 0 && <p className="text-[11px] text-muted-foreground">Sin movimientos en el periodo.</p>}
                    {d.movimientos_por_tipo.map((r) => (
                      <BarRow key={r.kind} label={MOVEMENT_KINDS[r.kind]?.label ?? r.kind} value={r.movimientos} max={maximo(d.movimientos_por_tipo, 'movimientos')} tone={MOVEMENT_KINDS[r.kind]?.tone} text={r.movimientos} />
                    ))}
                  </div>
                </div>
                <div className="rounded-xl border bg-card p-4">
                  <h3 className="text-sm font-semibold">{costos ? 'Top consumo por valor' : 'Consumo neto por artículo'}</h3>
                  <p className="text-[11px] text-muted-foreground">Material cargado a órdenes: consumo (directo o de lo entregado), pérdidas y bajas de lo entregado; lo entregado sin consumir queda en custodia{costos ? ', valorizado' : ', en la unidad de cada artículo'}.</p>
                  <div className="mt-4 space-y-2.5">
                    {d.consumo_por_articulo.length === 0 && <p className="text-[11px] text-muted-foreground">Sin consumo en el periodo.</p>}
                    {d.consumo_por_articulo.slice(0, 12).map((r) => (costos ? (
                      <BarRow key={r.sku_id} label={r.name} value={r.valor ?? 0} max={maximo(d.consumo_por_articulo, 'valor')} tone="orange" text={fmtMoney(r.valor ?? '0')} />
                    ) : (
                      <div key={r.sku_id} className="flex items-center justify-between gap-2 text-[11px]">
                        <span className="truncate text-muted-foreground">{r.code} · {r.name}</span>
                        <span className="font-mono tabular-nums">{fmtQty(r.net_quantity, r.unit)} · {r.orders} orden(es)</span>
                      </div>
                    )))}
                  </div>
                </div>
                <div className="rounded-xl border bg-card p-4">
                  <h3 className="text-sm font-semibold">Merma por motivo</h3>
                  <div className="mt-4 space-y-2.5">
                    {d.merma_por_motivo.length === 0 && <p className="text-[11px] text-muted-foreground">Sin merma en el periodo.</p>}
                    {d.merma_por_motivo.map((r) => (
                      <BarRow key={r.reason_code} label={r.label} value={costos ? r.valor ?? 0 : r.registros} max={maximo(d.merma_por_motivo, costos ? 'valor' : 'registros')} tone="amber"
                        text={costos ? fmtMoney(r.valor ?? '0') : `${r.registros} reg.`} />
                    ))}
                  </div>
                </div>
              </div>

              {d.diferencias && (
                <div className="mt-4 rounded-xl border bg-card p-4" data-testid="inv-rep-diferencias">
                  <h3 className="text-sm font-semibold">Diferencias entre lo estimado y lo consumido</h3>
                  <p className="mt-0.5 text-[11px] text-muted-foreground">
                    Solicitudes del periodo por causa y estado (una aceptación cierra la planificación, no crea consumo ni cargos) y consumo superior a lo estimado por motivo.
                    El detalle está en la pestaña «Diferencias de consumo».
                  </p>
                  <div className="mt-3 grid gap-4 lg:grid-cols-2">
                    <div className="space-y-1 text-[11px]">
                      {d.diferencias.por_causa.length === 0 && <p className="text-muted-foreground">Sin diferencias registradas en el periodo.</p>}
                      {d.diferencias.por_causa.map((r) => (
                        <div key={`${r.cause}|${r.status}`} className="flex items-center justify-between gap-2">
                          <span className="text-muted-foreground">{CAUSAS[r.cause] ?? r.cause} · {ESTADOS_DIF[r.status] ?? r.status}</span>
                          <span className="font-mono tabular-nums">{r.registros} reg. · {r.orders} orden(es)</span>
                        </div>
                      ))}
                    </div>
                    <div className="space-y-1 text-[11px]">
                      {d.diferencias.consumo_superior.length === 0 && <p className="text-muted-foreground">Sin consumo superior a lo estimado en el periodo.</p>}
                      {d.diferencias.consumo_superior.map((r) => (
                        <div key={`${r.reason_code}|${r.sku_code}`} className="flex items-center justify-between gap-2">
                          <span className="truncate text-muted-foreground">{r.label} · {r.sku_code}</span>
                          <span className="font-mono tabular-nums">{fmtQty(r.quantity, r.unit)} · {r.registros} reg.</span>
                        </div>
                      ))}
                    </div>
                  </div>
                  {(d.diferencias.cobertura_duplicada ?? []).length > 0 && (
                    <div className="mt-3 rounded-md border border-orange-200 bg-orange-50 p-2 text-[11px] text-orange-900" data-testid="inv-rep-cobertura-duplicada">
                      <p className="font-medium">Cobertura duplicada vigente (la decide D25): lo aceptado como no consumido que un consumo posterior sí usó</p>
                      {d.diferencias.cobertura_duplicada.map((r) => (
                        <div key={`${r.folio}|${r.position}|${r.sku_code}`} className="flex items-center justify-between gap-2">
                          <span>{r.folio} · trabajo {r.position} · {r.sku_code}</span>
                          <span className="font-mono tabular-nums">aceptado {fmtQty(r.accepted, r.unit)} · vigente {fmtQty(r.accepted_effective, r.unit)} · duplicada {fmtQty(r.duplicated, r.unit)}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {d.costo_por_orden && (
                <div className="mt-4 rounded-xl border bg-card p-4">
                  <div className="flex items-center gap-2">
                    <Coins className="h-4 w-4 text-primary" />
                    <h3 className="text-sm font-semibold">Costo material{d.economy_visible ? ' y margen' : ''} por orden</h3>
                  </div>
                  <p className="mt-0.5 text-[11px] text-muted-foreground">
                    {d.economy_visible ? 'Margen ilustrativo = importe congelado de la orden − costo material del periodo. No incluye mano de obra, destajo ni indirectos.' : 'El margen requiere permiso de economía de órdenes.'}
                  </p>
                  <div className="mt-3 overflow-x-auto rounded-lg border">
                    <table className="w-full text-xs">
                      <thead className="bg-muted/40 text-muted-foreground">
                        <tr>
                          <th className="px-3 py-2 text-left font-medium">Orden</th>
                          <th className="px-3 py-2 text-right font-medium">Trabajos</th>
                          <th className="px-3 py-2 text-right font-medium">Costo material</th>
                          {d.economy_visible && <th className="px-3 py-2 text-right font-medium">Importe</th>}
                          {d.economy_visible && <th className="px-3 py-2 text-right font-medium">Margen</th>}
                          {d.economy_visible && <th className="px-3 py-2 text-right font-medium">%</th>}
                        </tr>
                      </thead>
                      <tbody className="divide-y">
                        {d.costo_por_orden.length === 0 && <tr><td colSpan={6} className="px-3 py-3 text-[11px] text-muted-foreground">Sin consumo ligado a órdenes en el periodo.</td></tr>}
                        {d.costo_por_orden.map((o) => (
                          <tr key={o.order_id} className="hover:bg-muted/30" data-testid="inv-rep-orden">
                            <td className="px-3 py-2 font-mono font-medium text-foreground">{o.folio}{o.costo_incompleto && <span className="ml-1.5 text-[10px] text-amber-700">costo incompleto</span>}</td>
                            <td className="px-3 py-2 text-right font-mono tabular-nums">{o.trabajos}</td>
                            <td className="px-3 py-2 text-right font-mono tabular-nums text-foreground">{fmtMoney(o.costo_material)}</td>
                            {d.economy_visible && <td className="px-3 py-2 text-right font-mono tabular-nums text-foreground">{fmtMoney(o.importe)}</td>}
                            {d.economy_visible && <td className={cn('px-3 py-2 text-right font-mono font-semibold tabular-nums', o.margen?.startsWith('-') ? 'text-red-700' : 'text-emerald-700')}>{fmtMoney(o.margen)}</td>}
                            {d.economy_visible && <td className={cn('px-3 py-2 text-right font-mono tabular-nums', o.margen_pct?.startsWith('-') ? 'text-red-700' : 'text-emerald-700')}>{o.margen_pct === null ? '—' : `${o.margen_pct}%`}</td>}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              <div className="mt-4 rounded-xl border bg-card p-4">
                <h3 className="text-sm font-semibold">Leyenda de estados de existencia</h3>
                <div className="mt-3 flex flex-wrap gap-x-4 gap-y-2">
                  {STOCK_STATE_ORDER.map((s) => (
                    <span key={s} className="inline-flex items-center gap-1.5 text-[11px] text-muted-foreground">
                      <span className={cn('h-2 w-2 rounded-full', toneDot(STOCK_STATES[s].tone))} />{STOCK_STATES[s].label}
                    </span>
                  ))}
                </div>
              </div>
            </>
          );
        }}
      </QueryState>
      <SaldosFecha />
    </div>
  );
};

export default Reportes;
