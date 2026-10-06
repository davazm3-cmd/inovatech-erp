import { useState } from 'react';
import { PackageMinus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { api } from '@/lib/api';
import { stationLabel } from '@/lib/flow';
import ConsumoSheet, { porConsumir } from '@/components/inventarios/ConsumoSheet';
import { fmtQty } from '@/components/inventarios/meta';

// Pendiente de un material del trabajo: lo que la receta prevé y aún no se registra como consumido (entregarlo a la
// custodia de producción no es consumirlo, 040).
const pendienteDe = porConsumir;

// Completar una estación NO descuenta material (regla del prototipo). Si la receta congelada en la orden prevé material
// para el nodo actual de la UP y sigue pendiente, se ofrece registrar el consumo real antes de completar. Devuelve null
// si no hay nada que ofrecer o si la consulta no está disponible (el servidor decide; completar sigue siendo posible).
export async function materialesPorConsumir(unit) {
  if (!unit?.uuid) return null;
  try {
    const r = await api(`/inventario/consumo-up/${unit.uuid}`);
    const pendientes = (r?.materials ?? []).filter((m) => m.current_node && pendienteDe(m) > 0);
    return pendientes.length ? pendientes : null;
  } catch {
    return null;
  }
}

// Paso de confirmación humana: registrar el consumo (lote y cantidad, en la hoja de Inventarios), completar sin registrarlo
// (Calidad pedirá justificación si la trazabilidad de materiales queda incompleta) o cancelar.
export default function ConsumoAlCompletar({ objetivo, onCancel, onCompletar }) {
  const [hoja, setHoja] = useState(false);
  if (!objetivo) return null;
  const { unit, materiales } = objetivo;
  const cerrar = () => { setHoja(false); onCancel(); };
  return (
    <>
      <Dialog open={!hoja} onOpenChange={(o) => { if (!o) cerrar(); }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base">
              <PackageMinus className="h-4 w-4 text-primary" /> Material previsto en {stationLabel(unit.station)}
            </DialogTitle>
            <DialogDescription className="text-xs">
              {unit.id} · {unit.orderCode} · {unit.tipo}. Completar la estación no descuenta material: registra el consumo real
              (de lo entregado al trabajo o directo de almacén, con lote y cantidad) o completa sin registrarlo; Calidad pedirá
              justificación si los materiales quedan incompletos.
            </DialogDescription>
          </DialogHeader>
          <ul className="space-y-1 rounded-md border bg-muted/20 p-2" data-testid="consumo-al-completar-materiales">
            {materiales.map((m) => (
              <li key={m.sku_id} className="flex items-center justify-between gap-2 text-xs">
                <span className="min-w-0 truncate">{m.sku_code} · {m.sku_name}</span>
                <span className="shrink-0 font-mono">por consumir {fmtQty(String(pendienteDe(m)), m.unit)}{Number(m.asignado) > 0 ? ` · asignado ${fmtQty(m.asignado, m.unit)}` : ''}</span>
              </li>
            ))}
          </ul>
          <DialogFooter className="gap-2 sm:gap-2">
            <Button variant="ghost" onClick={cerrar}>Cancelar</Button>
            <Button variant="outline" onClick={() => { setHoja(false); onCompletar(unit); }}>Completar sin registrar</Button>
            <Button className="gap-1.5" onClick={() => setHoja(true)}><PackageMinus className="h-4 w-4" /> Registrar consumo</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <ConsumoSheet
        open={hoja}
        onOpenChange={(o) => { if (!o) setHoja(false); }}
        unitId={unit.uuid}
        precargar
        onDone={() => { setHoja(false); onCompletar(unit); }}
      />
    </>
  );
}
