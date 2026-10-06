import { useState } from 'react';
import { useApiQuery } from '@/lib/useApi';
import { CampoSelect, CampoTexto, MotivoDialog } from './ui';
import { useInvCommand } from './useInventario';
import { fmtQty, isQty } from './meta';

// Consumo inutilizado (040): cuando un trabajo debe rehacerse, Calidad (o la supervisión de Producción) declara qué parte de lo
// consumido ya no satisface su demanda. El consumo conserva su historia y su costo; lo que el trabajo necesita de nuevo se
// reserva por la vía normal. No crea existencias ni borra consumos. El servidor valida permisos y cantidades.
export default function InutilizarConsumo({ unidad, onClose }) {
  const { run, busy } = useInvCommand();
  const materiales = (unidad?.materials ?? []).filter((m) => Number(m.consumo) > 0);
  const [sku, setSku] = useState(materiales[0]?.sku_id ?? '');
  const [cantidad, setCantidad] = useState('');
  const [rework, setRework] = useState('');
  const retrabajos = useApiQuery(unidad ? `/calidad/retrabajos?unit_id=${unidad.id}` : null);
  const m = materiales.find((x) => x.sku_id === sku);
  const enviar = async (motivo) => {
    const r = await run(`/inventario/trabajos/${unidad.work_id}/inutilizacion`, { sku_id: sku, quantity: cantidad.trim(), reason: motivo, rework_id: rework || null }, {
      success: (x) => `${x.folio}: ${fmtQty(x.quantity)} de ${x.sku_code} ya no satisfacen el trabajo${x.additional_reservation ? ` · se reservan ${fmtQty(x.additional_reservation.additional)}` : ''}`,
    });
    if (r) onClose();
    return Boolean(r);
  };
  return (
    <MotivoDialog open={Boolean(unidad)} onOpenChange={(o) => !o && onClose()} title={`Consumo inutilizado · ${unidad?.code ?? ''}`} label="Motivo (por qué se rehace)"
      confirmLabel="Registrar" busy={busy} disabled={!sku || !isQty(cantidad)} destructive onConfirm={enviar}
      description="Lo consumido conserva su historia y su costo, pero deja de satisfacer la demanda del trabajo; lo que necesite de nuevo se reserva por la vía normal.">
      {materiales.length === 0 ? (
        <p className="text-[11px] text-muted-foreground">Esta unidad no tiene consumo registrado.</p>
      ) : (
        <>
          <CampoSelect label="Material consumido" value={sku} onChange={setSku} testId="inv-inutilizar-sku"
            options={materiales.map((x) => ({ value: x.sku_id, label: `${x.sku_name} · consumido ${fmtQty(x.consumo, x.unit)}` }))} />
          <CampoTexto label={`Cantidad que ya no sirve${m ? ` (${m.unit})` : ''}`} value={cantidad} onChange={setCantidad} placeholder="0" data-testid="inv-inutilizar-cantidad" />
          {retrabajos.data?.items?.length > 0 && (
            <CampoSelect label="Retrabajo" value={rework} onChange={setRework} ninguno="Sin retrabajo"
              options={retrabajos.data.items.map((x) => ({ value: x.id, label: `${x.code} · ${x.status}` }))} />
          )}
        </>
      )}
    </MotivoDialog>
  );
}
