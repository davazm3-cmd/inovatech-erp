import { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { fmtQty, fmtDateTime, isQty } from './meta';
import { QueryState, CampoTexto, CampoNota } from './ui';
import { useInvCommand, useInvQuery } from './useInventario';

// D15 (David, 2026-10-04): corregir una captura después de registrada, con el permiso de ajuste. Nada se borra: un
// contramovimiento ligado deshace la parte equivocada (solo lo que queda) al costo del movimiento original; el dato correcto
// se captura después por la vía normal. La recepción contra OC (051) además regresa esa cantidad a pendiente en su línea de la
// OC; la factura que la ampara no cambia y Finanzas recibe un aviso. Los consumos se corrigen en «Surtido y consumo».
const TIPO = { recepcion: 'Recepción', recepcion_oc: 'Recepción contra OC', carga_inicial: 'Carga inicial', merma: 'Merma', traspaso: 'Traspaso' };
const ESTADO_OC = { enviada: 'enviada (sin recibir)', parcial: 'parcial', recibida: 'recibida', cerrada: 'cerrada' };
const QUE_HACE = {
  recepcion: 'Sale del lote la cantidad recibida de más.',
  recepcion_oc: 'Sale del lote la cantidad recibida de más y vuelve a quedar pendiente en su línea de la OC; después reciba lo correcto contra la misma OC.',
  carga_inicial: 'Sale del lote la cantidad cargada de más.',
  merma: 'Regresa al lote la cantidad registrada como merma de más.',
  traspaso: 'Regresa del destino al origen la cantidad traspasada de más.',
};

export const KINDS_CORREGIBLES = new Set(['recepcion', 'carga_inicial', 'merma', 'transferencia']);

export default function CorregirCaptura({ movementId, onClose }) {
  const q = useInvQuery(`/inventario/movimientos/${movementId}/correccion`);
  const { run, busy } = useInvCommand();
  const [cantidad, setCantidad] = useState('');
  const [motivo, setMotivo] = useState('');
  const enviar = async (d) => {
    const r = await run(`/inventario/movimientos/${movementId}/correccion`, { quantity: cantidad.trim(), reason: motivo.trim() },
      { success: (x) => `${x.folio}: ${TIPO[x.kind] ?? x.kind} corregida en ${fmtQty(x.quantity, x.unit)}${x.purchase_order ? ` · ${x.purchase_order.folio} queda ${ESTADO_OC[x.purchase_order.status] ?? x.purchase_order.status}` : ''}` });
    if (r) onClose();
    void d;
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg" data-testid="inv-corregir">
        <DialogHeader>
          <DialogTitle className="text-base">Corregir captura</DialogTitle>
          <DialogDescription className="text-xs">
            Nada se borra: un contramovimiento ligado deshace la parte equivocada, al costo del movimiento original. Capture después el dato correcto por la vía normal.
          </DialogDescription>
        </DialogHeader>
        <QueryState query={q}>
          {(d) => (
            <div className="grid gap-3 text-xs">
              <p>
                <span className="font-semibold">{TIPO[d.kind] ?? 'Movimiento'}</span>{d.document ? ` ${d.document}` : ''} · {d.sku_code} · lote <span className="font-mono">{d.lot_code}</span>
                {' '}· {d.warehouse_code} · {fmtQty(d.quantity, d.unit)} · {fmtDateTime(d.at)}
              </p>
              {d.purchase_order && (
                <p className="text-muted-foreground" data-testid="inv-corregir-oc">
                  {d.purchase_order.folio} · {d.purchase_order.supplier} · línea {d.purchase_order.po_line}: pedido {fmtQty(d.purchase_order.ordered, d.unit)}, recibido {fmtQty(d.purchase_order.received, d.unit)}
                </p>
              )}
              {d.purchase_order?.invoice && d.correctable && (
                <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-amber-800" data-testid="inv-corregir-factura">
                  La ampara la factura {d.purchase_order.invoice}. La factura no cambia: Finanzas recibe un aviso para revisar su conciliación con lo recibido.
                </p>
              )}
              {!d.correctable ? (
                <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-amber-800" data-testid="inv-corregir-no">{d.reason}</p>
              ) : (
                <>
                  <p className="text-muted-foreground">{QUE_HACE[d.kind]} Ya corregido: {fmtQty(d.corrected, d.unit)}. Se puede corregir hasta {fmtQty(d.max, d.unit)}
                    {d.on_hand !== null && d.on_hand !== undefined ? ` (en la posición quedan ${fmtQty(d.on_hand, d.unit)})` : ''}.</p>
                  <CampoTexto label={`Cantidad a corregir (${d.unit})`} value={cantidad} onChange={setCantidad} placeholder={d.max} data-testid="inv-corregir-cantidad" />
                  <CampoNota label="Motivo" value={motivo} onChange={setMotivo} placeholder="Qué se capturó mal y qué es lo correcto…" />
                </>
              )}
              {d.corrections.length > 0 && (
                <ul className="grid gap-0.5 text-[11px] text-muted-foreground">
                  {d.corrections.map((c) => <li key={c.id}>{c.folio} · {fmtQty(c.quantity, d.unit)} · {c.reason} · {c.created_by}, {fmtDateTime(c.created_at)}</li>)}
                </ul>
              )}
              <DialogFooter>
                <Button variant="outline" size="sm" onClick={onClose}>Cerrar</Button>
                {d.correctable && (
                  <Button size="sm" data-testid="inv-corregir-enviar" disabled={busy || !isQty(cantidad.trim()) || Number(cantidad) <= 0 || Number(cantidad) > Number(d.max) || !motivo.trim()}
                    onClick={() => enviar(d)}>
                    {busy && <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />}Corregir
                  </Button>
                )}
              </DialogFooter>
            </div>
          )}
        </QueryState>
      </DialogContent>
    </Dialog>
  );
}
