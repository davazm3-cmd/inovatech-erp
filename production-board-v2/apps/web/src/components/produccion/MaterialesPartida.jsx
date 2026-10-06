import { Boxes, ExternalLink } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useApiQuery } from '@/lib/useApi';
import { describeError } from '@/lib/api';
import { fmtFechaHora } from '@/lib/calidad';
import { EmptyState } from './StateViews';

const ESTADO = { reservada: 'Reservada', faltante: 'Faltante', surtida: 'Surtida', cancelada: 'Cancelada' };
const MOV = { surtido: 'Entregado a producción', consumo: 'Consumo directo', consumo_custodia: 'Consumo de lo entregado', consumo_corregido: 'Consumo corregido',
  devolucion: 'Devolución', merma: 'Merma' };

// Materiales de la orden: demanda congelada al capturarla (reservas por trabajo) y movimientos reales de inventario
// (surtido/consumo por lote) de sus UP. El costo se consulta en Inventarios con permiso de costos.
const MaterialesPartida = ({ detalle: d, onOpenLote }) => {
  const units = d.units || [];
  const movimientos = useApiQuery(units.length ? `/produccion/trazabilidad?q=${encodeURIComponent(d.folio)}` : null);
  const reservas = d.reservations || [];
  const codigoUp = Object.fromEntries(units.map((u) => [u.work_id, u.code]));
  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-5">
      <div className="flex items-center justify-between">
        <h3 className="flex items-center gap-1.5 text-sm font-semibold"><Boxes className="h-4 w-4" /> Demanda de material (receta congelada al capturar)</h3>
        {onOpenLote && <Button variant="ghost" size="sm" className="h-7 gap-1 text-xs" onClick={() => onOpenLote({ q: d.folio })}><ExternalLink className="h-3.5 w-3.5" /> Inventarios</Button>}
      </div>
      {reservas.length === 0 ? (
        <EmptyState icon={Boxes} title="Sin demanda de material" description="Las variantes de esta orden no tienen receta con materiales, o la orden es anterior a las recetas." />
      ) : (
        <table className="mt-2 w-full overflow-hidden rounded-lg border text-left text-xs">
          <thead className="bg-muted/40 text-[10px] uppercase tracking-wide text-muted-foreground">
            <tr><th className="px-3 py-2">UP</th><th className="px-3 py-2">SKU</th><th className="px-3 py-2">Material</th><th className="px-3 py-2">Surtido / requerido</th><th className="px-3 py-2">Estado</th></tr>
          </thead>
          <tbody className="divide-y">
            {reservas.map((r) => (
              <tr key={r.id}>
                <td className="px-3 py-2 font-mono text-[11px]">{codigoUp[r.work_id] || '—'}</td>
                <td className="px-3 py-2 font-mono text-[11px] text-muted-foreground">{r.sku_code}</td>
                <td className="px-3 py-2">{r.sku_name}</td>
                <td className="px-3 py-2 font-mono">{r.fulfilled} / {r.quantity} {r.unit}</td>
                <td className="px-3 py-2">{ESTADO[r.status] || r.status}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <h3 className="mt-5 text-sm font-semibold">Movimientos por lote</h3>
      {movimientos.error && <p className="mt-2 text-xs text-destructive">{describeError(movimientos.error)}</p>}
      {(movimientos.data?.items || []).length === 0 ? (
        <p className="mt-2 text-xs text-muted-foreground">{units.length ? 'Sin surtidos ni consumos registrados todavía.' : 'La orden aún no tiene UP en producción.'}</p>
      ) : (
        <ul className="mt-2 divide-y rounded-lg border">
          {movimientos.data.items.map((m) => (
            <li key={m.id} className="flex flex-wrap items-center gap-x-3 gap-y-0.5 px-3 py-2 text-xs">
              <span className="font-mono font-semibold">{m.unit_code}</span>
              <span>{MOV[m.movement_type] || m.movement_type}</span>
              <span className="text-muted-foreground">{m.sku_name} · lote {m.lot_code}</span>
              <span className="ml-auto font-mono">{m.quantity} {m.unit}</span>
              <span className="w-full text-[10px] text-muted-foreground">{m.actor} · {fmtFechaHora(m.created_at)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

export default MaterialesPartida;
