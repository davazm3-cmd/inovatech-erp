import { useMemo, useState } from 'react';
import { Boxes, Tags, ArrowLeftRight } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { cn } from '@/lib/utils';
import { useApiQuery } from '@/lib/useApi';
import { mensajeServidor } from '@/components/finanzas/shared';
import { fmtMoney } from './meta';
import { fecha as fechaLab } from '@/lib/fechas';

// Valor del inventario · por categoría y almacén, y movimientos valorados del periodo. Son los dos apartados de la antigua
// valuación de Finanzas que no existían aquí (D-F5). Los totales, la custodia y el valor por almacén ya los muestra
// «Valor del inventario»; esta sección no los repite. Se muestra solo donde ya se ven cifras en pesos.
const MOVIMIENTOS = {
  recepcion: 'Recepciones (compras)', surtido: 'Surtido a órdenes', consumo: 'Consumo en producción', devolucion: 'Devoluciones de producción',
  merma: 'Mermas', baja: 'Bajas', ajuste: 'Ajustes de conteo', transferencia: 'Transferencias entre almacenes',
};
const centavos = (t) => Math.round(Number(t) * 100) || 0;
const pct = (v, total) => (centavos(total) > 0 ? Math.round((centavos(v) / centavos(total)) * 1000) / 10 : 0);

const ValorPorCategoria = () => {
  const [desde, setDesde] = useState('');
  const [hasta, setHasta] = useState('');
  const params = new URLSearchParams();
  if (desde) params.set('desde', desde);
  if (hasta) params.set('hasta', hasta);
  const q = useApiQuery(`/finanzas/inventario/valuacion${params.toString() ? `?${params}` : ''}`);
  const v = q.data;
  const celda = useMemo(() => new Map((v?.cells ?? []).map((c) => [`${c.warehouse_id}|${c.category_code}`, c])), [v]);
  if (!v) {
    if (q.loading) return <p className="mt-4 text-xs text-muted-foreground">Leyendo el valor por categoría y los movimientos…</p>;
    return q.error ? <p className="mt-4 text-xs text-red-700" role="alert">No se pudo leer el valor por categoría ({mensajeServidor(q.error)}).</p> : null;
  }
  const almacenes = v.by_warehouse;
  const categorias = v.by_category;
  return (
    <div data-testid="inv-valor-categorias">
      {/* D-9 «Uno solo en pantalla» (David, 2026-12-18): esta sección va dentro de Valor, que ya muestra el aviso de total parcial. */}
      <div className="mt-4 overflow-hidden rounded-xl border bg-card">
        <div className="flex items-center gap-2 border-b bg-muted/30 px-4 py-2.5"><Tags className="h-4 w-4 text-primary" /><h3 className="text-sm font-semibold">Valor por categoría y almacén</h3></div>
        {categorias.length === 0 ? (
          <div className="flex items-center gap-2 px-4 py-4 text-xs text-muted-foreground"><Boxes className="h-4 w-4" />Sin existencias valoradas: no hay posiciones con existencia.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-[12px]" data-testid="val-categorias">
              <thead className="bg-muted/20 text-xs uppercase tracking-wide text-muted-foreground">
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
                    <td className="px-3 py-2 font-medium">{c.category_label}<span className="block text-xs font-normal text-muted-foreground">{c.skus} artículo(s){c.sin_costo > 0 ? ` · ${c.sin_costo} posición(es) sin costo` : ''}</span></td>
                    {almacenes.map((w) => {
                      const x = celda.get(`${w.warehouse_id}|${c.category_code}`);
                      return <td key={w.warehouse_id} className={cn('px-3 py-2 text-right font-mono tabular-nums', !x && 'text-muted-foreground')}>{x ? fmtMoney(x.valor) : '—'}</td>;
                    })}
                    <td className="px-3 py-2 text-right tabular-nums">{pct(c.valor, v.totals.total)}%</td>
                    <td className="px-3 py-2 text-right font-mono font-semibold tabular-nums">{fmtMoney(c.valor)}</td>
                  </tr>
                ))}
                <tr className="bg-muted/20 font-semibold">
                  <td className="px-3 py-2">Total</td>
                  {almacenes.map((w) => <td key={w.warehouse_id} className="px-3 py-2 text-right font-mono tabular-nums">{fmtMoney(w.valor)}</td>)}
                  <td className="px-3 py-2 text-right">100%</td>
                  <td className="px-3 py-2 text-right font-mono tabular-nums">{fmtMoney(v.totals.total)}</td>
                </tr>
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="mt-4 overflow-hidden rounded-xl border bg-card">
        <div className="flex flex-wrap items-center gap-2 border-b bg-muted/30 px-4 py-2.5">
          <ArrowLeftRight className="h-4 w-4 text-primary" />
          <h3 className="text-sm font-semibold">Movimientos valorados del periodo</h3>
          <div className="ms-auto flex flex-wrap items-center gap-2">
            <Label className="text-xs" htmlFor="val-desde">Desde</Label>
            <Input id="val-desde" type="date" value={desde || v.movimientos.desde} onChange={(e) => setDesde(e.target.value)} className="h-7 w-[140px] text-xs" />
            <Label className="text-xs" htmlFor="val-hasta">Hasta</Label>
            <Input id="val-hasta" type="date" value={hasta || v.movimientos.hasta} onChange={(e) => setHasta(e.target.value)} className="h-7 w-[140px] text-xs" />
          </div>
        </div>
        {v.movimientos.items.length === 0 ? <p className="px-4 py-4 text-xs text-muted-foreground">Sin movimientos de inventario en el periodo.</p> : (
          <table className="w-full text-[12px]" data-testid="val-movimientos">
            <thead className="bg-muted/20 text-xs uppercase tracking-wide text-muted-foreground">
              <tr><th className="px-3 py-2 text-left font-medium">Tipo</th><th className="px-3 py-2 text-right font-medium">Movimientos</th><th className="px-3 py-2 text-right font-medium">Valor</th></tr>
            </thead>
            <tbody className="divide-y">
              {v.movimientos.items.map((m) => (
                <tr key={m.kind}>
                  <td className="px-3 py-2">{MOVIMIENTOS[m.kind] || m.kind}{m.sin_costo > 0 && <span className="block text-xs text-amber-700">{m.sin_costo} sin costo (no suman)</span>}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{m.movimientos}</td>
                  <td className={cn('px-3 py-2 text-right font-mono tabular-nums', Number(m.valor) < 0 ? 'text-red-700' : 'text-emerald-700')}>{fmtMoney(m.valor)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {q.error && <p className="border-t px-4 py-2 text-xs text-red-700" role="alert">No se pudo consultar el periodo elegido ({mensajeServidor(q.error)}); se muestran los datos anteriores.</p>}
        <p className="border-t px-4 py-2 text-xs text-muted-foreground">Periodo del {fechaLab(v.movimientos.desde)} al {fechaLab(v.movimientos.hasta)}.</p>
      </div>
    </div>
  );
};

export default ValorPorCategoria;
