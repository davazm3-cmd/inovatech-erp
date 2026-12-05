import { useState } from 'react';
import { Coins, TrendingUp, TrendingDown, ArrowUpDown, Settings2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { useApiQuery } from '@/lib/useApi';
import { STOCK_STATES, STOCK_STATE_ORDER, TONE_BAR, WAREHOUSE_KINDS, fmtMoney, fmtQty } from './meta';
import { SkuPhoto, toneDot } from './shared';
import { AvisoConteoCiego, QueryState, MotivoDialog, CampoSelect, ExportarCsv } from './ui';
import ValorPorCategoria from './ValorPorCategoria';
import { useInvCommand, useInvQuery, usePermisos } from './useInventario';

const METODOS = {
  estandar: 'Costo estándar (costo de referencia vigente del artículo)',
  promedio_ponderado: 'Promedio ponderado móvil (compras actualizan el promedio)',
  identificado_por_lote: 'Identificado por lote (costo de compra de cada lote)',
};

// Valor de inventario: requiere inventario.costos (el servidor responde 403 sin él) y un método de costeo configurado
// (inventario.costeo; sin él, 409 CONFIGURACION_PENDIENTE). El método es configuración versionada con motivo.
const ValorInventario = ({ onSelectSku }) => {
  const [sort, setSort] = useState('valor');
  const permisos = usePermisos();
  const query = useInvQuery(`/inventario/valor?orden=${sort}`);
  const ajuste = useApiQuery(permisos.costos ? '/configuracion/ajustes/inventario.costeo' : null);
  const [cambiar, setCambiar] = useState(false);
  const [metodo, setMetodo] = useState('');
  const { run, busy } = useInvCommand();

  const guardarMetodo = async (motivo) => {
    const a = ajuste.data;
    const r = await run('/configuracion/ajustes/inventario.costeo', { expected_revision: a?.revision ?? '0', payload: { metodo, moneda: 'MXN' }, reason: motivo },
      { success: (x) => `Método de costeo actualizado (revisión ${x.revision})` });
    if (r) { setCambiar(false); ajuste.reload(); }
    return !!r;
  };

  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Coins className="h-4 w-4 text-primary" />
          <h2 className="text-sm font-semibold">Valor de inventario</h2>
        </div>
        {ajuste.data?.puede_editar && (
          <Button variant="outline" size="sm" className="h-7 gap-1.5 text-[11px]" onClick={() => { setMetodo(ajuste.data.payload?.metodo ?? 'estandar'); setCambiar(true); }} data-testid="inv-valor-metodo">
            <Settings2 className="h-3.5 w-3.5" /> Método de costeo
          </Button>
        )}
      </div>
      <AvisoConteoCiego aviso={query.data?.blind_count} />
      <QueryState query={query} restrictedText="El valor de inventario solo lo ve quien tiene «Pagos y costos» (lo asigna el administrador del laboratorio en Configuración).">
        {(d) => {
          const total = Number(d.totals.total) || 0;
          const maxEstado = Math.max(1, ...d.by_state.map((r) => Number(r.valor)));
          const maxAlmacen = Math.max(1, ...d.by_warehouse.map((r) => Number(r.valor ?? 0)));
          const maxSku = Math.max(1, ...d.by_article.map((r) => Number(r.valor ?? 0)));
          return (
            <>
              <div className="mt-0.5 flex flex-wrap items-start justify-between gap-2">
                <p className="min-w-0 flex-1 text-[11px] text-muted-foreground">
                  Método: <b>{METODOS[d.method] ?? d.method}</b>. Cada posición se valora a centavos; los totales suman posiciones. No se suman unidades incompatibles.
                  {d.totals.posiciones_sin_costo > 0 && <span className="text-amber-700"> {d.totals.posiciones_sin_costo} posición(es) sin costo conocido no suman valor.</span>}
                </p>
                <ExportarCsv path="/inventario/valor.csv" nombre="valor-inventario.csv" label="Exportar valor por artículo (CSV)" testId="inv-valor-csv" />
              </div>
              <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
                <div className="rounded-xl border bg-card p-4">
                  <div className="flex items-center gap-2 text-emerald-700"><TrendingUp className="h-4 w-4" /><span className="text-[11px] font-medium">Valor apto</span></div>
                  <p className="mt-2 text-xl font-bold tabular-nums text-foreground" data-testid="inv-valor-apto">{fmtMoney(d.totals.apto)}</p>
                  <p className="text-[11px] text-muted-foreground">Existencia utilizable y en revisión</p>
                </div>
                <div className="rounded-xl border bg-card p-4">
                  <div className="flex items-center gap-2 text-amber-700"><TrendingDown className="h-4 w-4" /><span className="text-[11px] font-medium">Pérdida potencial</span></div>
                  <p className="mt-2 text-xl font-bold tabular-nums text-foreground">{fmtMoney(d.totals.perdida)}</p>
                  <p className="text-[11px] text-muted-foreground">Caducado + dañado + bloqueado</p>
                </div>
                <div className="rounded-xl border bg-card p-4">
                  <div className="flex items-center gap-2 text-blue-700"><Coins className="h-4 w-4" /><span className="text-[11px] font-medium">Valor total</span></div>
                  <p className="mt-2 text-xl font-bold tabular-nums text-foreground" data-testid="inv-valor-total">{fmtMoney(d.totals.total)}</p>
                  <p className="text-[11px] text-muted-foreground">Apto + pérdida potencial · fecha {d.lab_date}</p>
                </div>
                <div className="rounded-xl border bg-card p-4" data-testid="inv-valor-custodia">
                  <div className="flex items-center gap-2 text-violet-700"><Coins className="h-4 w-4" /><span className="text-[11px] font-medium">En custodia de producción</span></div>
                  <p className="mt-2 text-xl font-bold tabular-nums text-foreground">{fmtMoney(d.totals.en_custodia?.valor ?? '0')}</p>
                  <p className="text-[11px] text-muted-foreground">
                    Entregado a trabajos y aún sin consumir ni resolver ({d.totals.en_custodia?.entregas ?? 0} entrega(s)); fuera de los almacenes y del total de arriba.
                    {d.totals.en_custodia?.sin_costo > 0 && <span className="text-amber-700"> {d.totals.en_custodia.sin_costo} sin costo conocido no suman.</span>}
                  </p>
                </div>
              </div>

              <div className="mt-4 grid gap-4 lg:grid-cols-2">
                <div className="rounded-xl border bg-card p-4">
                  <h3 className="text-sm font-semibold">Valor por estado</h3>
                  <div className="mt-3 space-y-2.5">
                    {STOCK_STATE_ORDER.map((state) => {
                      const r = d.by_state.find((x) => x.state === state) ?? { valor: '0' };
                      const meta = STOCK_STATES[state];
                      const pct = Math.round((Number(r.valor) / maxEstado) * 100);
                      return (
                        <div key={state} className="flex items-center gap-3">
                          <span className="flex w-32 shrink-0 items-center gap-1.5 text-[11px] text-muted-foreground">
                            <span className={cn('h-2 w-2 rounded-full', toneDot(meta.tone))} />{meta.label}
                          </span>
                          <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-muted">
                            <div className={cn('h-full rounded-full', TONE_BAR[meta.tone])} style={{ width: `${pct}%` }} />
                          </div>
                          <span className="w-28 shrink-0 text-right font-mono text-xs tabular-nums text-foreground">{fmtMoney(r.valor)}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>
                <div className="rounded-xl border bg-card p-4">
                  <h3 className="text-sm font-semibold">Valor por almacén</h3>
                  <div className="mt-3 space-y-2.5">
                    {d.by_warehouse.map((r, i) => {
                      const pct = Math.round((Number(r.valor ?? 0) / maxAlmacen) * 100);
                      const tone = ['blue', 'teal', 'amber', 'violet'][i % 4];
                      return (
                        <div key={r.warehouse_id} className="flex items-center gap-3">
                          <span className="w-40 shrink-0 truncate text-[11px] text-muted-foreground" title={WAREHOUSE_KINDS[r.warehouse_kind] ?? ''}>{r.warehouse_name}</span>
                          <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-muted">
                            <div className={cn('h-full rounded-full', TONE_BAR[tone])} style={{ width: `${pct}%` }} />
                          </div>
                          <span className="w-28 shrink-0 text-right font-mono text-xs tabular-nums text-foreground">{fmtMoney(r.valor ?? '0')}</span>
                          <span className="hidden w-14 shrink-0 text-right text-[10px] text-muted-foreground sm:inline">{r.skus} art.</span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div className="mt-4 rounded-xl border bg-card p-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-semibold">Valor por artículo</h3>
                  <div className="flex items-center gap-1">
                    <ArrowUpDown className="h-3.5 w-3.5 text-muted-foreground" />
                    <button onClick={() => setSort('valor')} className={cn('rounded px-1.5 py-0.5 text-[11px]', sort === 'valor' ? 'bg-primary/10 text-primary' : 'text-muted-foreground')}>Valor</button>
                    <button onClick={() => setSort('codigo')} className={cn('rounded px-1.5 py-0.5 text-[11px]', sort === 'codigo' ? 'bg-primary/10 text-primary' : 'text-muted-foreground')}>Código</button>
                  </div>
                </div>
                <div className="mt-3 overflow-hidden rounded-lg border">
                  <table className="w-full text-xs">
                    <thead className="bg-muted/40 text-muted-foreground">
                      <tr>
                        <th className="px-3 py-2 text-left font-medium">Artículo</th>
                        <th className="px-3 py-2 text-right font-medium">Disponible</th>
                        <th className="px-3 py-2 text-right font-medium">Existencia</th>
                        <th className="px-3 py-2 text-right font-medium">Posiciones</th>
                        <th className="px-3 py-2 text-right font-medium">Valor</th>
                        <th className="px-3 py-2 text-right font-medium">% del total</th>
                        <th className="px-3 py-2 text-left font-medium">Distribución</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {d.by_article.map((r) => {
                        const v = Number(r.valor ?? 0);
                        const pct = Math.round((v / maxSku) * 100);
                        const pctTotal = total > 0 ? Math.round((v / total) * 1000) / 10 : 0;
                        return (
                          <tr key={r.id} className="cursor-pointer hover:bg-muted/30" onClick={() => onSelectSku && onSelectSku(r.id, r.code)}>
                            <td className="px-3 py-2">
                              <div className="flex items-center gap-2">
                                <SkuPhoto photo={r.photo_key} name={r.name} size="sm" />
                                <div className="min-w-0">
                                  <div className="font-mono text-[10px] text-muted-foreground">{r.code}</div>
                                  <div className="truncate text-[12px] font-medium text-foreground">{r.name}</div>
                                </div>
                              </div>
                            </td>
                            <td className="px-3 py-2 text-right font-mono tabular-nums text-foreground">{fmtQty(r.disponible, r.unit)}</td>
                            <td className="px-3 py-2 text-right font-mono tabular-nums text-foreground">{fmtQty(r.existencia, r.unit)}</td>
                            <td className="px-3 py-2 text-right font-mono tabular-nums text-foreground">{r.posiciones}</td>
                            <td className="px-3 py-2 text-right font-mono font-semibold tabular-nums text-foreground">{r.valor === null ? (r.posiciones ? 'sin costo' : '—') : fmtMoney(r.valor)}</td>
                            <td className="px-3 py-2 text-right font-mono tabular-nums text-muted-foreground">{pctTotal}%</td>
                            <td className="px-3 py-2"><div className="h-2 w-full overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-primary" style={{ width: `${pct}%` }} /></div></td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
              {permisos.costos && <ValorPorCategoria />}
              <ProcedenciaCostos />
              <p className="mt-4 text-center text-[11px] text-muted-foreground">Valuación de gestión; no es costo contable ni fiscal.</p>
            </>
          );
        }}
      </QueryState>
      <MotivoDialog open={cambiar} onOpenChange={setCambiar} busy={busy} title="Método de costeo del inventario" confirmLabel="Guardar método"
        description="Decisión del laboratorio. Cambiarlo revalúa la existencia y los consumos con el nuevo método." onConfirm={guardarMetodo}>
        <CampoSelect label="Método" value={metodo} onChange={setMetodo} options={Object.entries(METODOS).map(([k, v]) => ({ value: k, label: v }))} />
      </MotivoDialog>
    </div>
  );
};

// Procedencia de los costos: base congelada de cada movimiento al registrarse (042), clasificada sin recalcularla, y fuente
// del costo con que se valora la existencia actual. Lo desconocido nunca se toma como cero.
const CLASE_COSTO = {
  documento: { label: 'Documento de compra', hint: 'Respaldado por la compra que lo originó', tone: 'text-emerald-700' },
  referencia: { label: 'Referencia congelada', hint: 'Costo de referencia vigente al registrar, congelado entonces', tone: 'text-sky-700' },
  derivado: { label: 'Promedio al registrar', hint: 'Promedio ponderado del artículo en ese momento', tone: 'text-slate-700' },
  heredado: { label: 'Heredado de la entrega', hint: 'La devolución toma el costo de su entrega', tone: 'text-violet-700' },
  desconocido: { label: 'Desconocido', hint: 'Sin costo: no suma valor y nunca se toma como cero', tone: 'text-red-700' },
};
const FUENTE_EXISTENCIA = { compra: 'Compra del lote', carga_inicial: 'Carga inicial', referencia: 'Referencia', promedio: 'Promedio vigente', estandar: 'Estándar', sin_costo: 'Sin costo' };
function ProcedenciaCostos() {
  const q = useInvQuery('/inventario/costos/procedencia');
  const d = q.data;
  if (!d || !d.method) return null;
  return (
    <div className="mt-4 rounded-xl border bg-card p-4" data-testid="inv-procedencia-costos">
      <h3 className="text-sm font-semibold">Procedencia de los costos</h3>
      <p className="mt-0.5 text-[11px] text-muted-foreground">
        Cada movimiento conserva el costo con que se registró; cambiar el costo de referencia no altera movimientos anteriores. Las correcciones de valor
        posteriores no se aplican desde aquí: su política está pendiente de decisión.
      </p>
      <div className="mt-3 grid gap-4 lg:grid-cols-2">
        <table className="w-full text-[11px]">
          <thead className="text-left text-muted-foreground"><tr><th className="py-1 font-medium">Base del movimiento</th><th className="py-1 text-right font-medium">Movimientos</th><th className="py-1 text-right font-medium">Valor movido</th></tr></thead>
          <tbody className="divide-y">
            {d.classes.map((c) => (
              <tr key={c.clase} data-clase={c.clase}>
                <td className="py-1.5"><span className={cn('font-medium', CLASE_COSTO[c.clase]?.tone)} title={CLASE_COSTO[c.clase]?.hint}>{CLASE_COSTO[c.clase]?.label ?? c.clase}</span></td>
                <td className="py-1.5 text-right font-mono tabular-nums">{c.movimientos}</td>
                <td className="py-1.5 text-right font-mono tabular-nums">{c.valor_movido === null ? 'sin costo' : fmtMoney(c.valor_movido)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <table className="w-full text-[11px]">
          <thead className="text-left text-muted-foreground"><tr><th className="py-1 font-medium">Existencia valorada con</th><th className="py-1 text-right font-medium">Posiciones</th><th className="py-1 text-right font-medium">Valor</th></tr></thead>
          <tbody className="divide-y">
            {d.stock.map((x) => (
              <tr key={x.source}>
                <td className="py-1.5">{FUENTE_EXISTENCIA[x.source] ?? x.source}</td>
                <td className="py-1.5 text-right font-mono tabular-nums">{x.posiciones}</td>
                <td className="py-1.5 text-right font-mono tabular-nums">{x.valor === null ? 'sin costo' : fmtMoney(x.valor)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {d.unknown.length > 0 && (
        <details className="mt-3 text-[11px]">
          <summary className="cursor-pointer text-red-700">{d.unknown.length} movimiento(s) recientes sin costo conocido</summary>
          <ul className="mt-1 space-y-0.5 font-mono text-[10px] text-muted-foreground">
            {d.unknown.map((m) => <li key={m.movement_id}>{m.at?.slice(0, 10)} · {m.movement_type} · {m.sku_code} · {m.lot_code} · {m.quantity}</li>)}
          </ul>
        </details>
      )}
    </div>
  );
}

export default ValorInventario;
