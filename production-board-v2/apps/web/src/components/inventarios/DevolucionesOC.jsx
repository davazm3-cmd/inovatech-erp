import { useState } from 'react';
import { Undo2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { fmtQty, fmtMoney, fmtDateTime, isQty } from './meta';
import { toneBadge } from './shared';
import { MotivoDialog } from './ui';
import { useInvCommand, useInvQuery } from './useInventario';

// D16: Almacén devuelve al proveedor material recibido de una OC (lote y cantidad). Sale del inventario y el sistema genera la
// nota de crédito, que baja el saldo por pagar de la factura de esa OC. Los importes solo los ve quien ya ve precios.
const NOTA = { por_aplicar: ['Por aplicar', 'amber'], parcial: ['Aplicada en parte', 'amber'], aplicada: ['Aplicada', 'green'], reembolsada: ['Reembolsada', 'slate'], anulada: ['Anulada', 'slate'] };

export default function DevolucionesOC({ orden, puedeDevolver }) {
  const query = useInvQuery(`/inventario/compras/ordenes/${orden.id}/devoluciones`);
  const { run, busy } = useInvCommand();
  const [lote, setLote] = useState(null);
  const [cantidad, setCantidad] = useState('');
  const [nota, setNota] = useState('');
  const d = query.data;
  if (!d || (d.lots.length === 0 && d.returns.length === 0)) return null;
  const cierra = () => { setLote(null); setCantidad(''); setNota(''); };
  const valida = lote && isQty(cantidad) && Number(cantidad) <= Number(lote.max);
  return (
    <div className="mt-4" data-testid="inv-oc-devoluciones">
      <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Devoluciones al proveedor</h3>
      {puedeDevolver && d.lots.length > 0 && (
        <ul className="mt-2 space-y-1.5">
          {d.lots.map((l) => (
            <li key={`${l.po_line}-${l.lot_id}-${l.warehouse_id}`} className="flex items-center gap-2 rounded-md border bg-muted/20 px-2.5 py-1.5 text-xs" data-testid="inv-oc-devolvible">
              <span className="min-w-0 flex-1 font-mono">L{l.po_line} {l.sku_code} {l.lot_code} · {l.warehouse_code} · se puede devolver {fmtQty(l.max)} {l.unit}</span>
              {Number(l.max) > 0 && (
                <Button size="sm" variant="outline" className="h-6 gap-1 px-2 text-xs" data-testid="inv-oc-devolver" onClick={() => setLote(l)}>
                  <Undo2 className="h-3 w-3" /> Devolver al proveedor
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {d.returns.length > 0 && (
        <ul className="mt-2 space-y-1.5">
          {d.returns.map((r) => {
            const [etiqueta, tono] = NOTA[r.credit_note_state] ?? [null, 'slate'];
            return (
              <li key={r.id} className="rounded-md border bg-muted/20 px-2.5 py-1.5 text-xs" data-testid="inv-oc-devolucion">
                <span className="font-mono font-medium">{r.folio}</span> · L{r.po_line} {r.sku_code} {r.lot_code} · <span className="font-mono">{fmtQty(r.quantity)} {r.unit}</span>
                {r.credit_note_folio && <span className="font-mono"> · {r.credit_note_folio}</span>}
                {d.prices_visible && r.credit_note_amount && <span> · nota de crédito {fmtMoney(r.credit_note_amount)}</span>}
                {etiqueta && (
                  <span className={cn('ml-1 whitespace-nowrap rounded-full border px-1.5 py-0.5 text-xs font-medium', toneBadge(tono))} data-testid="inv-oc-nota-estado">{etiqueta}</span>
                )}
                {r.voided_at && <div className="text-muted-foreground" data-testid="inv-oc-devolucion-anulada">Anulada por {r.voided_by}, {fmtDateTime(r.voided_at)}: {r.void_reason}</div>}
                <div className="text-muted-foreground">{r.reason}{r.note ? ` · ${r.note}` : ''} · {r.created_by}, {fmtDateTime(r.created_at)}</div>
              </li>
            );
          })}
        </ul>
      )}
      <MotivoDialog open={Boolean(lote)} onOpenChange={(v) => !v && cierra()} busy={busy} disabled={!valida} label="Motivo de la devolución"
        title={lote ? `Devolver ${lote.sku_code} ${lote.lot_code}` : 'Devolver'} confirmLabel="Registrar devolución"
        description="El material sale del inventario y se genera la nota de crédito de esta compra para Finanzas."
        onConfirm={async (motivo) => {
          const r = await run(`/inventario/compras/ordenes/${orden.id}/devoluciones`, {
            po_line: lote.po_line, lot_id: lote.lot_id, warehouse_id: lote.warehouse_id, quantity: cantidad, reason: motivo, ...(nota.trim() ? { note: nota.trim() } : {}),
          }, { success: (x) => `${x.folio}: devolución registrada${x.credit_note_folio ? ` · ${x.credit_note_folio}` : ''}` });
          if (r) { cierra(); query.reload?.(); return true; }
          return false;
        }}>
        <label className="grid gap-1 text-xs font-medium">Cantidad (máximo {lote ? fmtQty(lote.max) : ''})
          <Input value={cantidad} onChange={(e) => setCantidad(e.target.value)} inputMode="decimal" className="h-8 text-xs" data-testid="inv-oc-devolver-cantidad" />
        </label>
        <label className="grid gap-1 text-xs font-medium">Nota (opcional)
          <Input value={nota} onChange={(e) => setNota(e.target.value)} className="h-8 text-xs" data-testid="inv-oc-devolver-nota" />
        </label>
      </MotivoDialog>
    </div>
  );
}
