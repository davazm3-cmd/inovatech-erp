import { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { fmtQty, fmtDateTime, isQty } from './meta';
import { QueryState, CampoTexto, CampoNota } from './ui';
import { useInvCommand, useInvQuery } from './useInventario';

// D15 (David, 2026-10-04; migración 051): corregir un consumo capturado de más, con el permiso de ajuste. Nada se borra: el
// consumo queda como se capturó y la corrección dice cuánto dejó de ser consumo. Lo corregido regresa a su almacén (consumo
// directo) o a la custodia del trabajo; si el trabajo ya no lo usará, queda por resolver para Almacén. El consumo real de la
// línea, los cargos de material de la orden y lo usado de una unidad abierta cuentan solo lo neto.
const DESTINO = {
  almacen: (d) => `Regresa a ${d.warehouse_code}, lote ${d.lot_code}, como existencia libre. Si el trabajo sigue en curso y le falta material, se reserva por la vía normal.`,
  asignado: () => 'Vuelve a la custodia del trabajo (lo entregado sin consumir): se puede consumir después o devolver al almacén.',
  pendiente: () => 'El trabajo ya no lo usará (entregado, retirado, cancelado o en otra versión): queda por resolver para Almacén en «Material entregado».',
};
const DESTINO_CORTO = { almacen: 'al almacén', asignado: 'a la custodia del trabajo', pendiente: 'por resolver' };

export default function CorregirConsumo({ consumptionId, onClose }) {
  const q = useInvQuery(`/inventario/consumos/${consumptionId}/correccion`);
  const { run, busy } = useInvCommand();
  const [cantidad, setCantidad] = useState('');
  const [motivo, setMotivo] = useState('');
  const enviar = async (d) => {
    const valor = d.full_only ? d.net : cantidad.trim();
    const r = await run(`/inventario/consumos/${consumptionId}/correccion`, { quantity: valor, reason: motivo.trim() },
      { success: (x) => `${x.folio}: ${x.consumption_folio} corregido en ${fmtQty(x.quantity, x.unit)} (${DESTINO_CORTO[x.destination] ?? x.destination})${x.additional_reservation ? ` · se reservan ${fmtQty(x.additional_reservation.quantity)} por la vía normal` : ''}` });
    if (r) onClose();
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg" data-testid="inv-corregir-consumo">
        <DialogHeader>
          <DialogTitle className="text-base">Corregir consumo</DialogTitle>
          <DialogDescription className="text-xs">
            Para un consumo capturado de más. Nada se borra: el consumo queda como se capturó y la corrección dice cuánto dejó de ser consumo. Si faltó registrar consumo, regístralo por la vía normal.
          </DialogDescription>
        </DialogHeader>
        <QueryState query={q}>
          {(d) => {
            const valor = d.full_only ? d.net : cantidad.trim();
            const valido = isQty(valor) && Number(valor) > 0 && Number(valor) <= Number(d.max);
            return (
              <div className="grid gap-3 text-xs">
                <p>
                  <span className="font-semibold">{d.folio}</span> · {d.sku_code} · lote <span className="font-mono">{d.lot_code}</span>
                  {' '}· {d.order_folio ?? 'sin orden'} · trabajo {d.work_position}{d.unit_code ? ` · ${d.unit_code}` : ''}
                  {' '}· {d.source === 'custodia' ? 'de lo entregado' : `directo de ${d.warehouse_code}`} · {fmtDateTime(d.at)}
                </p>
                <p className="text-muted-foreground">
                  Capturado {fmtQty(d.quantity, d.unit)}{Number(d.corrected) > 0 ? ` · ya corregido ${fmtQty(d.corrected, d.unit)}` : ''} · sigue siendo consumo {fmtQty(d.net, d.unit)}
                  {d.open_unit_folio ? ` · atribución de ${d.open_unit_folio}${d.pieces ? ` (${fmtQty(d.pieces)} pza)` : ''}` : ''}
                </p>
                {!d.correctable ? (
                  <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-amber-800" data-testid="inv-corregir-consumo-no">{d.reason}</p>
                ) : (
                  <>
                    <p className="rounded-md border bg-muted/30 px-3 py-2" data-testid="inv-corregir-consumo-destino">{DESTINO[d.destination]?.(d)}</p>
                    {d.full_only ? (
                      <p className="text-muted-foreground" data-testid="inv-corregir-consumo-completa">
                        Una atribución de unidad abierta se corrige completa ({fmtQty(d.net, d.unit)}): la fracción vuelve a la unidad {d.open_unit_folio} y después se atribuye lo correcto.
                      </p>
                    ) : (
                      <CampoTexto label={`Cantidad que no se consumió (${d.unit}) · hasta ${fmtQty(d.max, d.unit)}`} value={cantidad} onChange={setCantidad} placeholder={d.max}
                        data-testid="inv-corregir-consumo-cantidad" />
                    )}
                    {d.substitution && (
                      <p className="text-amber-700">{d.folio} es el consumo real de la sustitución {d.substitution}: se puede corregir en parte, no completo.</p>
                    )}
                    {Number(d.inutilized) > 0 && (
                      <p className="text-muted-foreground">Hay {fmtQty(d.inutilized, d.unit)} inutilizados por retrabajo en esta versión del trabajo: siguen cubiertos por consumo.</p>
                    )}
                    {d.unit_delivered && !d.line?.open_unit && (
                      <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-amber-800" data-testid="inv-corregir-consumo-entregado">
                        La unidad ya se entregó. Si la línea queda por debajo de lo estimado ({fmtQty(d.line.estimated, d.unit)}; hoy lleva {fmtQty(d.line.real, d.unit)}), Coordinación recibe un aviso para aceptar la diferencia (menor consumo) o registrar el consumo correcto.
                      </p>
                    )}
                    <CampoNota label="Motivo" value={motivo} onChange={setMotivo} placeholder="Qué se capturó mal y qué es lo correcto…" />
                  </>
                )}
                {d.corrections.length > 0 && (
                  <ul className="grid gap-0.5 text-[11px] text-muted-foreground">
                    {d.corrections.map((c) => (
                      <li key={c.id}>{c.folio} · {fmtQty(c.quantity, d.unit)}{c.target ? ` · ${DESTINO_CORTO[c.target === 'asignado' ? 'asignado' : 'pendiente']}` : ''} · {c.reason} · {c.created_by}, {fmtDateTime(c.created_at)}</li>
                    ))}
                  </ul>
                )}
                <DialogFooter>
                  <Button variant="outline" size="sm" onClick={onClose}>Cerrar</Button>
                  {d.correctable && (
                    <Button size="sm" data-testid="inv-corregir-consumo-enviar" disabled={busy || !valido || !motivo.trim()} onClick={() => enviar(d)}>
                      {busy && <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />}Corregir
                    </Button>
                  )}
                </DialogFooter>
              </div>
            );
          }}
        </QueryState>
      </DialogContent>
    </Dialog>
  );
}
