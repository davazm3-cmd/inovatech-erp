import { useState } from 'react';
import { BadgeCheck, XCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { useApiQuery } from '@/lib/useApi';
import { useCan } from '@/lib/session';
import { FormDialog, Campo, money, fechaHora, useAccion } from './shared';

// 10 % por pago anticipado (C2, David 2026-11-10): Recepción registra el anticipo ligado a la orden y Caja lo valida después.
// Si Caja aún no valida al pasar a producción, la orden pasa con el descuento; si lo rechaza, el pago se reversa y se avisa a
// Dirección (aviso finanzas.anticipo_rechazado). Solo se muestra a quien puede revisar (logistica.caja o finanzas.cobranza).
const AnticiposCaja = () => {
  const puede = useCan('logistica.caja', 'finanzas.cobranza');
  const query = useApiQuery(puede ? '/finanzas/anticipos?estado=por_validar' : null);
  const { ejecutar, busy } = useAccion(query.reload);
  const [rechazo, setRechazo] = useState(null);
  const [motivo, setMotivo] = useState('');
  const items = query.data?.anticipos ?? [];
  if (!puede || !items.length) return null;
  return (
    <section className="shrink-0 border-b bg-amber-50/40 px-4 py-3 sm:px-6" data-testid="caja-anticipos" aria-label="Anticipos por validar">
      <p className="text-xs font-semibold">Anticipos por validar ({items.length})</p>
      <p className="text-[11px] text-muted-foreground">Pagos completos registrados por Recepción con el descuento por pago anticipado. Al rechazar, el pago se reversa.</p>
      <ul className="mt-2 space-y-1.5">
        {items.map((a) => (
          <li key={a.id} className="flex flex-wrap items-center gap-2 rounded border bg-card px-2 py-1.5 text-[11px]" data-testid="caja-anticipo">
            <span className="font-mono">{a.pago_folio}</span>
            <span>Orden {a.orden_folio} · {a.cliente}</span>
            <span className="font-mono tabular-nums">{money(a.total)} ({a.pct} % sobre {money(a.total_cotizacion)})</span>
            <span className="text-muted-foreground">{a.metodo}{a.referencia ? ` · ${a.referencia}` : ''} · {fechaHora(a.registered_at)}</span>
            <span className="ml-auto flex gap-1">
              <Button size="sm" variant="outline" className="h-7 gap-1 px-2 text-[11px]" disabled={busy}
                onClick={() => ejecutar(`/finanzas/anticipos/${a.id}/validacion`, {}, { success: `Anticipo ${a.pago_folio} validado` })}>
                <BadgeCheck className="h-3.5 w-3.5" /> Validar
              </Button>
              <Button size="sm" variant="outline" className="h-7 gap-1 px-2 text-[11px] text-red-700" disabled={busy} onClick={() => { setRechazo(a); setMotivo(''); }}>
                <XCircle className="h-3.5 w-3.5" /> Rechazar
              </Button>
            </span>
          </li>
        ))}
      </ul>
      <FormDialog open={Boolean(rechazo)} onOpenChange={(o) => !o && setRechazo(null)} title={`Rechazar el anticipo ${rechazo?.pago_folio ?? ''}`} busy={busy}
        submitLabel="Rechazar y reversar el pago" destructive disabled={!motivo.trim()} faltan={[!motivo.trim() && 'el motivo']}
        description="El pago se reversa y se avisa a Dirección. Si la orden ya pasó a producción, su cargo conserva el descuento y queda por cobrar."
        onSubmit={async () => { if (await ejecutar(`/finanzas/anticipos/${rechazo.id}/rechazo`, { reason: motivo.trim() }, { success: 'Anticipo rechazado' })) setRechazo(null); }}>
        <Campo label="Motivo"><Textarea value={motivo} maxLength={500} onChange={(e) => setMotivo(e.target.value)} /></Campo>
      </FormDialog>
    </section>
  );
};
export default AnticiposCaja;
