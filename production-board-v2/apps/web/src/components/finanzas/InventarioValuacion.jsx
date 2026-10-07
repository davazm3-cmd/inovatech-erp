import { useMemo, useState } from 'react';
import { Boxes, Warehouse, Tags, ArrowRight, Info, ArrowLeftRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { cn } from '@/lib/utils';
import { useApiQuery } from '@/lib/useApi';
import { useSession } from '@/lib/session';
import { money, ApiEstado, EmptyState, DotBadge, useAlCambiarFinanzas, mensajeServidor } from './shared';
import { aCentavos } from './dinero';

// Inventario · valuación (fase 2). Es la valuación de Inventarios (mismo método de costeo, mismas posiciones y el mismo
// total que «Valor inventario» de Inventarios), desglosada por almacén y categoría para Finanzas. Aquí no se recalcula
// ningún costo. Exige el permiso de costos de inventario (403 sin él).
const ESTADOS = {
  disponible: { label: 'Disponible', tone: 'emerald' },
  reservado: { label: 'Reservado', tone: 'sky' },
  cuarentena: { label: 'Cuarentena', tone: 'amber' },
  caducado: { label: 'Caducado', tone: 'red' },
  danado: { label: 'Dañado', tone: 'orange' },
  bloqueado: { label: 'Bloqueado', tone: 'violet' },
};
const METODOS = { estandar: 'Costo estándar', promedio_ponderado: 'Promedio ponderado', identificado_por_lote: 'Identificado por lote' };
const MOVIMIENTOS = {
  recepcion: 'Recepciones (compras)', surtido: 'Surtido a órdenes', consumo: 'Consumo en producción', devolucion: 'Devoluciones de producción',
  merma: 'Mermas', baja: 'Bajas', ajuste: 'Ajustes de conteo', transferencia: 'Transferencias entre almacenes',
};
const pct = (v, total) => (aCentavos(total) > 0 ? Math.round((aCentavos(v) / aCentavos(total)) * 1000) / 10 : 0);

const InventarioValuacion = ({ onNavigateModule, canNavigate }) => {
  const [desde, setDesde] = useState('');
  const [hasta, setHasta] = useState('');
  const params = new URLSearchParams();
  if (desde) params.set('desde', desde);
  if (hasta) params.set('hasta', hasta);
  const q = useApiQuery(`/finanzas/inventario/valuacion${params.toString() ? `?${params}` : ''}`);
  useAlCambiarFinanzas(q.reload);
  return (
    <ApiEstado query={q} loadingLabel="Leyendo la valuación de Inventarios…" restrictedTitle="Valuación restringida"
      restrictedDescription="La valuación muestra costos de inventario: la ve quien tiene «Pagos y costos» (lo asigna el administrador del laboratorio en Configuración).">
      {(v) => <Contenido v={v} error={q.error} desde={desde} hasta={hasta} setDesde={setDesde} setHasta={setHasta} onNavigateModule={onNavigateModule} canNavigate={canNavigate} />}
    </ApiEstado>
  );
};

function Contenido({ v, error, desde, hasta, setDesde, setHasta, onNavigateModule, canNavigate }) {
  // AUD-21: «Pagos y costos» entra a Inventarios solo por Compras; «Valor inventario» exige además consultar el inventario
  // (sin inventario.leer, el botón llevaría a Compras).
  const { can } = useSession();
  const almacenes = v.by_warehouse;
  const categorias = v.by_category;
  const celda = useMemo(() => new Map(v.cells.map((c) => [`${c.warehouse_id}|${c.category_code}`, c])), [v.cells]);
  const maxEstado = Math.max(1, ...v.by_state.map((s) => aCentavos(s.valor) || 0));
  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-6" data-testid="fin-valuacion">
      <div className="flex flex-wrap items-center gap-2 rounded-lg border bg-muted/30 px-3 py-2">
        <Info className="h-3.5 w-3.5 text-muted-foreground" />
        <p className="min-w-0 flex-1 text-[11px] text-muted-foreground">
          Valuación al {v.lab_date} con el método de Inventarios: <span className="font-medium text-foreground">{METODOS[v.method] || v.method}</span>. Cada posición
          (lote × almacén) vale existencia × costo, a centavos; el total coincide con «Valor inventario» de Inventarios. Finanzas no recalcula costos.
        </p>
        {canNavigate?.('inventarios') && can('inventario.leer') && (
          <Button variant="outline" size="sm" className="h-7 gap-1.5 bg-card text-[11px]" onClick={() => onNavigateModule?.('inventarios', 'valor')}>
            Ver en Inventarios <ArrowRight className="h-3.5 w-3.5" />
          </Button>
        )}
      </div>

      <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-xl border bg-card p-4" data-testid="val-total">
          <p className="text-[11px] text-muted-foreground">Valor total del inventario</p>
          <p className="mt-1 font-mono text-2xl font-bold tabular-nums">{money(v.totals.total)}</p>
          <p className="text-[11px] text-muted-foreground">{v.totals.skus} artículo(s) · {v.totals.posiciones} posición(es)</p>
        </div>
        <div className="rounded-xl border bg-card p-4">
          <p className="text-[11px] text-muted-foreground">Apto (disponible, reservado, cuarentena)</p>
          <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-emerald-700">{money(v.totals.apto)}</p>
          <p className="text-[11px] text-muted-foreground">{pct(v.totals.apto, v.totals.total)}% del valor</p>
        </div>
        <div className="rounded-xl border bg-card p-4">
          <p className="text-[11px] text-muted-foreground">En riesgo de pérdida (caducado, dañado, bloqueado)</p>
          <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-red-700">{money(v.totals.perdida)}</p>
          <p className="text-[11px] text-muted-foreground">{pct(v.totals.perdida, v.totals.total)}% del valor</p>
        </div>
        <div className="rounded-xl border bg-card p-4">
          <p className="text-[11px] text-muted-foreground">Posiciones sin costo conocido</p>
          <p className={cn('mt-1 font-mono text-2xl font-bold tabular-nums', v.totals.posiciones_sin_costo > 0 ? 'text-amber-700' : '')}>{v.totals.posiciones_sin_costo}</p>
          <p className="text-[11px] text-muted-foreground">{v.totals.posiciones_sin_costo > 0 ? 'No suman al valor: «sin costo», nunca supuesto' : 'Todas las posiciones tienen costo'}</p>
        </div>
      </div>
      {v.en_custodia && (
        <div className="mt-3 rounded-xl border border-violet-200 bg-violet-50/50 p-4" data-testid="val-custodia">
          <p className="text-[11px] text-violet-800">En custodia de producción (inventario en proceso)</p>
          <p className="mt-1 font-mono text-xl font-bold tabular-nums text-violet-800">{money(v.en_custodia.valor)}</p>
          <p className="text-[11px] text-muted-foreground">
            Material entregado a trabajos y aún sin consumir ni resolver ({v.en_custodia.entregas ?? 0} entrega(s)), al costo de su entrega. Ya salió de los
            almacenes: no está en el total de arriba y todavía no es costo de ninguna orden.
            {v.en_custodia.sin_costo > 0 ? ` ${v.en_custodia.sin_costo} entrega(s) sin costo conocido no suman.` : ''}
          </p>
        </div>
      )}

      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <div className="rounded-xl border bg-card p-4">
          <h2 className="text-sm font-semibold">Por estado</h2>
          <div className="mt-3 space-y-2">
            {v.by_state.map((s) => (
              <div key={s.state}>
                <div className="flex items-center justify-between text-[11px]">
                  <DotBadge tone={ESTADOS[s.state]?.tone}>{ESTADOS[s.state]?.label || s.state}</DotBadge>
                  <span className="font-mono tabular-nums">{money(s.valor)}</span>
                </div>
                <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-muted">
                  <div className="h-full rounded-full bg-primary/70" style={{ width: `${Math.round(((aCentavos(s.valor) || 0) / maxEstado) * 100)}%` }} />
                </div>
              </div>
            ))}
          </div>
        </div>
        <div className="rounded-xl border bg-card lg:col-span-2">
          <div className="flex items-center gap-2 border-b bg-muted/30 px-4 py-2.5"><Warehouse className="h-4 w-4 text-primary" /><h2 className="text-sm font-semibold">Por almacén</h2></div>
          <table className="w-full text-[12px]" data-testid="val-almacenes">
            <thead className="bg-muted/20 text-[10px] uppercase tracking-wide text-muted-foreground">
              <tr><th className="px-3 py-2 text-left font-medium">Almacén</th><th className="px-3 py-2 text-right font-medium">Artículos</th><th className="px-3 py-2 text-right font-medium">Posiciones</th><th className="px-3 py-2 text-right font-medium">% del total</th><th className="px-3 py-2 text-right font-medium">Valor</th></tr>
            </thead>
            <tbody className="divide-y">
              {almacenes.map((w) => (
                <tr key={w.warehouse_id}>
                  <td className="px-3 py-2 font-medium">{w.warehouse_name}<span className="block font-mono text-[10px] font-normal text-muted-foreground">{w.warehouse_code}{w.warehouse_kind ? ` · ${w.warehouse_kind}` : ''}</span></td>
                  <td className="px-3 py-2 text-right tabular-nums">{w.skus}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{w.posiciones}{w.sin_costo > 0 && <span className="block text-[10px] text-amber-700">{w.sin_costo} sin costo</span>}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{pct(w.valor, v.totals.total)}%</td>
                  <td className="px-3 py-2 text-right font-mono font-semibold tabular-nums">{money(w.valor)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="mt-4 overflow-hidden rounded-xl border bg-card">
        <div className="flex items-center gap-2 border-b bg-muted/30 px-4 py-2.5"><Tags className="h-4 w-4 text-primary" /><h2 className="text-sm font-semibold">Por categoría y almacén</h2></div>
        {categorias.length === 0 ? <EmptyState icon={Boxes} title="Sin existencias valuadas" description="No hay posiciones con existencia." /> : (
          <div className="overflow-x-auto">
            <table className="w-full text-[12px]" data-testid="val-categorias">
              <thead className="bg-muted/20 text-[10px] uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th className="px-3 py-2 text-left font-medium">Categoría</th>
                  {almacenes.map((w) => <th key={w.warehouse_id} className="px-3 py-2 text-right font-medium">{w.warehouse_code}</th>)}
                  <th className="px-3 py-2 text-right font-medium">% del total</th>
                  <th className="px-3 py-2 text-right font-medium">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {categorias.map((c) => (
                  <tr key={c.category_code}>
                    <td className="px-3 py-2 font-medium">{c.category_label}<span className="block text-[10px] font-normal text-muted-foreground">{c.skus} artículo(s){c.sin_costo > 0 ? ` · ${c.sin_costo} posición(es) sin costo` : ''}</span></td>
                    {almacenes.map((w) => {
                      const x = celda.get(`${w.warehouse_id}|${c.category_code}`);
                      return <td key={w.warehouse_id} className={cn('px-3 py-2 text-right font-mono tabular-nums', !x && 'text-muted-foreground/50')}>{x ? money(x.valor) : '—'}</td>;
                    })}
                    <td className="px-3 py-2 text-right tabular-nums">{pct(c.valor, v.totals.total)}%</td>
                    <td className="px-3 py-2 text-right font-mono font-semibold tabular-nums">{money(c.valor)}</td>
                  </tr>
                ))}
                <tr className="bg-muted/20 font-semibold">
                  <td className="px-3 py-2">Total</td>
                  {almacenes.map((w) => <td key={w.warehouse_id} className="px-3 py-2 text-right font-mono tabular-nums">{money(w.valor)}</td>)}
                  <td className="px-3 py-2 text-right">100%</td>
                  <td className="px-3 py-2 text-right font-mono tabular-nums">{money(v.totals.total)}</td>
                </tr>
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="mt-4 overflow-hidden rounded-xl border bg-card">
        <div className="flex flex-wrap items-center gap-2 border-b bg-muted/30 px-4 py-2.5">
          <ArrowLeftRight className="h-4 w-4 text-primary" />
          <h2 className="text-sm font-semibold">Movimientos valorados del periodo</h2>
          <div className="ms-auto flex flex-wrap items-center gap-2">
            <Label className="text-[11px]" htmlFor="val-desde">Desde</Label>
            <Input id="val-desde" type="date" value={desde || v.movimientos.desde} onChange={(e) => setDesde(e.target.value)} className="h-7 w-[140px] text-[11px]" />
            <Label className="text-[11px]" htmlFor="val-hasta">Hasta</Label>
            <Input id="val-hasta" type="date" value={hasta || v.movimientos.hasta} onChange={(e) => setHasta(e.target.value)} className="h-7 w-[140px] text-[11px]" />
          </div>
        </div>
        {v.movimientos.items.length === 0 ? <p className="px-4 py-4 text-[11px] text-muted-foreground">Sin movimientos de inventario en el periodo.</p> : (
          <table className="w-full text-[12px]" data-testid="val-movimientos">
            <thead className="bg-muted/20 text-[10px] uppercase tracking-wide text-muted-foreground">
              <tr><th className="px-3 py-2 text-left font-medium">Tipo</th><th className="px-3 py-2 text-right font-medium">Movimientos</th><th className="px-3 py-2 text-right font-medium">Valor (+ entra · − sale)</th></tr>
            </thead>
            <tbody className="divide-y">
              {v.movimientos.items.map((m) => (
                <tr key={m.kind}>
                  <td className="px-3 py-2">{MOVIMIENTOS[m.kind] || m.kind}{m.sin_costo > 0 && <span className="block text-[10px] text-amber-700">{m.sin_costo} sin costo (no suman)</span>}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{m.movimientos}</td>
                  <td className={cn('px-3 py-2 text-right font-mono tabular-nums', Number(m.valor) < 0 ? 'text-red-700' : 'text-emerald-700')}>{money(m.valor)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {error && <p className="border-t px-4 py-2 text-[11px] text-red-600" role="alert">No se pudo consultar el periodo elegido ({mensajeServidor(error)}); se muestran los datos anteriores.</p>}
        <p className="border-t px-4 py-2 text-[10px] text-muted-foreground">Periodo {v.movimientos.desde} a {v.movimientos.hasta} (fechas del laboratorio) · valorado con el mismo método de costeo.</p>
      </div>
    </div>
  );
}

export default InventarioValuacion;
