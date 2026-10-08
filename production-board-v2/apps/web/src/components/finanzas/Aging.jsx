import { Fragment, useEffect, useState } from 'react';
import { Hourglass, ChevronRight, Building2, Lock, CircleHelp, Gavel } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import { useApiQuery } from '@/lib/useApi';
import { money, ApiEstado, toneDot, TONE_BAR, toneTramo, EmptyState, useAlCambiarFinanzas } from './shared';
import { useComando } from './useComando';

// Opción de la decisión (radio nativo con su explicación).
const OpcionDecision = ({ valor, actual, onElegir, titulo, children }) => (
  <label className={cn('flex cursor-pointer items-start gap-2.5 rounded-lg border p-3 text-[12px]', actual === valor ? 'border-primary bg-primary/5' : 'bg-card hover:bg-muted/30')}>
    <input type="radio" name="decision-por-decidir" value={valor} checked={actual === valor} onChange={() => onElegir(valor)} className="mt-0.5 h-4 w-4 accent-primary" />
    <span><span className="block font-semibold text-foreground">{titulo}</span><span className="block text-[11px] text-muted-foreground">{children}</span></span>
  </label>
);

// AUD-69 (David, 2026-10-07): decisión de cobranza sobre el saldo de una orden cancelada «por decidir» (cancelada antes de
// producción con un pago aplicado: la nota automática no se emitió). «Se cobra»: el saldo vuelve a los tramos, a los vencidos y al
// DSO desde hoy, con el mismo vencimiento. «Se acredita»: nota de crédito por todo el saldo. Motivo obligatorio; quién, cuándo y por
// qué quedan en la bitácora. La devolución de dinero no se registra aquí (FIN-04). `cargo`: {id, folio, order_folio, customer_id,
// name, balance, due_date, cancelada_el}. El servidor vuelve a validar todo (finanzas.cobranza, cargo por decidir, revisión de la
// cuenta) y el saldo es el vigente al decidir.
export function DecisionPorDecidirDialog({ cargo, onClose }) {
  const open = Boolean(cargo);
  const [decision, setDecision] = useState('');
  const [reason, setReason] = useState('');
  const [conflicto, setConflicto] = useState(false);
  const { run, busy } = useComando();
  useEffect(() => { if (open) { setDecision(''); setReason(''); setConflicto(false); } }, [open, cargo]);
  const cuenta = useApiQuery(open ? `/finanzas/cuentas/${cargo.customer_id}` : null, { keepPrevious: false });
  const vigente = cuenta.data?.cargos_abiertos.find((x) => x.id === cargo?.id) ?? null;
  const porDecidir = vigente?.estado === 'por_decidir';
  const valido = porDecidir && decision && reason.trim().length > 0;
  const enviar = async () => {
    const res = await run(`/finanzas/cargos/${cargo.id}/decision`, { decision, reason: reason.trim(), expected_account_revision: cuenta.data.revision }, {
      exito: (r) => (r.decision === 'se_cobra' ? `${r.charge_folio}: se cobra ${money(r.amount)}; vuelve a su tramo desde hoy`
        : `${r.charge_folio}: ${r.credit_folio} por ${money(r.amount)}; saldo ${money(r.charge_balance)}`),
      onError: (e) => { if (e.code === 'SALDO_CAMBIO') { setConflicto(true); cuenta.reload(); } },
    });
    if (res.ok) onClose();
  };
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="sm:max-w-lg" data-testid="fin-decision-por-decidir">
        <DialogHeader>
          <DialogTitle>Decisión de cobranza</DialogTitle>
          <DialogDescription className="text-xs">
            {cargo?.order_folio} · {cargo?.name}: orden cancelada el {cargo?.cancelada_el} antes de producción, con un pago aplicado. Su saldo está por decidir.
          </DialogDescription>
        </DialogHeader>
        <div className="grid min-w-0 grid-cols-1 gap-3">
          <p className="rounded-md border bg-muted/30 px-3 py-2 text-[11px] text-muted-foreground">
            Cargo <span className="font-mono text-foreground">{cargo?.folio}</span> · vence {cargo?.due_date} · saldo vigente{' '}
            <span className="font-mono font-semibold text-foreground" data-testid="fin-decision-saldo">{cuenta.loading ? '…' : money(vigente?.balance ?? cargo?.balance)}</span>
          </p>
          {cuenta.data && !porDecidir && <p className="text-[11px] text-amber-700">Este cargo ya no está por decidir (se decidió o su saldo llegó a cero).</p>}
          <div className="grid gap-2" role="radiogroup" aria-label="Decisión sobre el saldo">
            <OpcionDecision valor="se_cobra" actual={decision} onElegir={setDecision} titulo="Se cobra">
              El saldo vuelve a los tramos de la antigüedad, a los vencidos y al DSO desde hoy, con el mismo vencimiento del cargo.
            </OpcionDecision>
            <OpcionDecision valor="se_acredita" actual={decision} onElegir={setDecision} titulo="Se acredita">
              Se emite una nota de crédito por todo el saldo ({money(vigente?.balance ?? cargo?.balance)}) y el cargo queda sin saldo.
            </OpcionDecision>
          </div>
          <div className="grid gap-1.5">
            <Label className="text-xs" htmlFor="decision-motivo">Motivo</Label>
            <Textarea id="decision-motivo" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Por qué se decide así (obligatorio; queda en la bitácora)"
              className="min-h-[60px] text-xs" maxLength={500} />
          </div>
          <p className="text-[11px] text-muted-foreground">El pago que se aplicó a esta orden queda como está: devolver dinero no se registra aquí.</p>
          {conflicto && <p className="rounded-md border border-orange-200 bg-orange-50 px-3 py-2 text-[11px] text-orange-800">La cuenta cambió mientras decidías; se recargó el saldo. Revisa y confirma de nuevo.</p>}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancelar</Button>
          <Button onClick={enviar} disabled={!valido || busy || !cuenta.data}>Registrar decisión</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// Antigüedad de saldos a la fecha del laboratorio: cada cargo con saldo cae en un tramo por sus días vencidos
// (tramos configurados en finanzas.aging). Un cliente aparece en cada tramo donde tiene saldo; el monto por tramo es
// el saldo de sus cargos en ese tramo (no su saldo total). AUD-59: el saldo de una orden cancelada antes de producción
// (cobranza aún no decide) va aparte, en «Orden cancelada · por decidir», y no en los tramos: total = tramos + por decidir.
// AUD-68: tampoco en los vencidos. AUD-69: cobranza registra su decisión desde la línea de cada orden.
const Aging = ({ onConfigurar }) => {
  const q = useApiQuery('/finanzas/aging');
  useAlCambiarFinanzas(q.reload);
  const [open, setOpen] = useState(null);
  const [cliente, setCliente] = useState(null);
  const [decidir, setDecidir] = useState(null);

  return (
    <ApiEstado query={q} loadingLabel="Calculando antigüedad de saldos…" restrictedTitle="Montos restringidos" onConfigurar={onConfigurar}>
      {(a) => {
        const total = Number(a.total);
        const maxMonto = Math.max(1, ...a.tramos.map((t) => Number(t.monto)));
        const n = a.tramos.length;
        const pd = a.por_decidir;
        const conPorDecidir = pd.cargos > 0;
        return (
          <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-6">
            <div className="flex items-center gap-2 rounded-lg border bg-muted/30 px-3 py-2">
              <Lock className="h-3.5 w-3.5 text-muted-foreground" />
              <p className="text-[11px] text-muted-foreground" data-testid="fin-aging-total">
                Corte: <span className="font-medium text-foreground">{a.corte}</span> (fecha del laboratorio) · tramos configurados: {a.limites_dias.join(', ')} días ·
                saldo total por cobrar <span className="font-mono font-medium text-foreground">{money(a.total)}</span>
                {conPorDecidir && <> = tramos + <span className="font-mono font-medium text-foreground">{money(pd.monto)}</span> de órdenes canceladas por decidir</>}.
                Semáforo con texto y días, no solo color.
              </p>
            </div>

            <div className={cn('mt-4 grid gap-3', n <= 5 ? 'lg:grid-cols-5' : 'lg:grid-cols-4')}>
              {a.tramos.map((t) => {
                const tone = toneTramo(t.indice, n);
                const isOpen = open === t.indice;
                const clientes = a.clientes.filter((c) => Number(c.por_tramo[t.indice]) > 0);
                return (
                  <div key={t.indice} className="flex flex-col rounded-xl border bg-card p-4" data-testid={`fin-tramo-${t.indice}`}>
                    <div className="flex items-center gap-2">
                      <span className={cn('h-2.5 w-2.5 rounded-full', toneDot(tone))} />
                      <div>
                        <p className="text-[13px] font-semibold text-foreground">{t.etiqueta}</p>
                        <p className="text-[10px] text-muted-foreground">{t.rango}</p>
                      </div>
                    </div>
                    <div className="mt-3 h-2 overflow-hidden rounded-full bg-muted">
                      <div className={cn('h-full rounded-full', TONE_BAR[tone])} style={{ width: `${Math.round((Number(t.monto) / maxMonto) * 100)}%` }} />
                    </div>
                    <p className="mt-2 font-mono text-lg font-bold tabular-nums text-foreground">{money(t.monto)}</p>
                    <p className="text-[11px] text-muted-foreground">
                      {t.cargos} cargo(s) · {t.clientes} cliente(s) · {total > 0 ? Math.round((Number(t.monto) / total) * 100) : 0}% del total
                    </p>
                    <button onClick={() => setOpen(isOpen ? null : t.indice)} className="mt-3 flex items-center gap-1 text-[11px] font-medium text-primary hover:underline" aria-expanded={isOpen}>
                      <ChevronRight className={cn('h-3 w-3 transition-transform', isOpen && 'rotate-90')} />
                      {clientes.length} cliente(s) en este tramo
                    </button>
                    {isOpen && (
                      <div className="mt-2 space-y-1.5">
                        {clientes.length === 0 && <p className="text-[11px] text-muted-foreground">Sin clientes en este tramo.</p>}
                        {clientes.map((c) => (
                          <div key={c.customer_id} className="rounded-lg border bg-muted/30 px-2.5 py-2">
                            <div className="flex items-center gap-1.5">
                              <Building2 className="h-3 w-3 text-muted-foreground" />
                              <span className="truncate text-[11px] font-medium text-foreground">{c.name}</span>
                            </div>
                            <div className="mt-1 flex items-center justify-between">
                              <span className="font-mono text-[10px] text-muted-foreground">{c.code}</span>
                              <span className="font-mono text-[11px] tabular-nums text-foreground" title="Saldo del cliente en este tramo">{money(c.por_tramo[t.indice])}</span>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* AUD-59: aparte de los tramos, para que cobranza la vea; no entra al DSO mientras tenga saldo. */}
            {conPorDecidir && (
              <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50/60 p-4" data-testid="fin-aging-por-decidir">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <CircleHelp className="h-4 w-4 text-amber-700" />
                    <p className="text-[13px] font-semibold text-foreground">{pd.etiqueta}</p>
                  </div>
                  <p className="font-mono text-lg font-bold tabular-nums text-foreground">{money(pd.monto)}</p>
                </div>
                <p className="mt-1 text-[11px] text-amber-900">
                  {pd.cargos} cargo(s) · {pd.clientes} cliente(s) · {total > 0 ? Math.round((Number(pd.monto) / total) * 100) : 0}% del total
                  {pd.vencido?.cargos > 0 ? ` · ${money(pd.vencido.monto)} con vencimiento pasado` : ''}. Órdenes canceladas antes de producción
                  que conservan saldo porque tenían un pago aplicado: la nota de crédito automática no se emitió y cobranza decide. No están en los tramos ni en los vencidos,
                  no cuentan como venta y no entran al DSO. Salen de aquí cuando cobranza decide (se cobra: vuelve a su tramo y a los vencidos desde ese día; se acredita:
                  nota de crédito por el saldo) o su saldo llega a cero. La devolución de dinero no se registra aquí.
                </p>
                <ul className="mt-2 divide-y rounded-md border border-amber-200 bg-card text-[11px]">
                  {pd.items.map((x) => (
                    <li key={x.id} className="flex items-center justify-between gap-3 px-2.5 py-1.5" data-testid={`fin-por-decidir-${x.order_folio}`}>
                      <span className="min-w-0 truncate">{x.order_folio} · {x.name}
                        <span className="block font-mono text-[10px] text-muted-foreground">{x.folio} · cancelada el {x.cancelada_el} · vence {x.due_date}{x.dias > 0 ? ` · ${x.dias} d vencido` : ''}</span></span>
                      <span className="flex shrink-0 items-center gap-2">
                        <span className="font-mono tabular-nums text-foreground">{money(x.balance)}</span>
                        {a.puede_decidir && (
                          <Button variant="outline" size="sm" className="h-7 gap-1 bg-card px-2 text-[11px]" onClick={() => setDecidir(x)} aria-label={`Decidir el saldo de ${x.order_folio}`}>
                            <Gavel className="h-3.5 w-3.5" /> Decidir
                          </Button>
                        )}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div className="mt-4 overflow-hidden rounded-xl border bg-card">
              <div className="flex items-center gap-2 border-b bg-muted/30 px-4 py-2.5">
                <Hourglass className="h-4 w-4 text-primary" />
                <h2 className="text-sm font-semibold">Antigüedad por cliente y tramo</h2>
              </div>
              {a.clientes.length === 0 ? (
                <EmptyState title="Sin saldos por cobrar" description="No hay cargos con saldo a la fecha del laboratorio." />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-[12px]" data-testid="fin-aging-clientes">
                    <thead className="bg-muted/20 text-[10px] uppercase tracking-wide text-muted-foreground">
                      <tr>
                        <th className="px-3 py-2 text-left font-medium">Cliente</th>
                        {a.tramos.map((t) => <th key={t.indice} className="px-3 py-2 text-right font-medium">{t.etiqueta}</th>)}
                        {conPorDecidir && <th className="px-3 py-2 text-right font-medium">Por decidir</th>}
                        <th className="px-3 py-2 text-right font-medium">Vencido</th>
                        <th className="px-3 py-2 text-right font-medium">Total</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {a.clientes.map((c) => (
                        <Fragment key={c.customer_id}>
                          <tr className="cursor-pointer hover:bg-muted/30" onClick={() => setCliente(cliente === c.customer_id ? null : c.customer_id)}>
                            <td className="px-3 py-2">
                              <span className="inline-flex items-center gap-1.5 font-medium"><ChevronRight className={cn('h-3 w-3 transition-transform', cliente === c.customer_id && 'rotate-90')} />{c.name}</span>
                              <span className="ms-5 block font-mono text-[10px] text-muted-foreground">{c.code}</span>
                            </td>
                            {c.por_tramo.map((m, i) => <td key={i} className={cn('px-3 py-2 text-right font-mono tabular-nums', Number(m) > 0 ? (i > 0 ? 'text-red-700' : 'text-foreground') : 'text-muted-foreground/50')}>{Number(m) > 0 ? money(m) : '—'}</td>)}
                            {conPorDecidir && <td className={cn('px-3 py-2 text-right font-mono tabular-nums', Number(c.por_decidir) > 0 ? 'text-amber-700' : 'text-muted-foreground/50')}>{Number(c.por_decidir) > 0 ? money(c.por_decidir) : '—'}</td>}
                            <td className="px-3 py-2 text-right font-mono tabular-nums text-red-700">{Number(c.vencido) > 0 ? money(c.vencido) : '—'}</td>
                            <td className="px-3 py-2 text-right font-mono font-semibold tabular-nums">{money(c.total)}</td>
                          </tr>
                          {cliente === c.customer_id && (
                            <tr className="bg-muted/10">
                              <td colSpan={n + (conPorDecidir ? 4 : 3)} className="px-6 py-2">
                                <div className="grid gap-1 sm:grid-cols-2">
                                  {c.cargos.map((x) => (
                                    <p key={x.id} className="font-mono text-[11px] text-muted-foreground">
                                      {x.folio}{x.order_folio ? ` (${x.order_folio})` : ''} · vence {x.due_date} · {x.dias > 0 ? `${x.dias} d vencido` : 'corriente'} · {x.por_decidir ? `orden cancelada el ${x.cancelada_el} · por decidir` : a.tramos[x.tramo]?.etiqueta}{x.cobro_decidido_el ? ` · orden cancelada: cobranza decidió cobrarla el ${x.cobro_decidido_el}` : ''} · <span className="text-foreground">{money(x.balance)}</span>
                                    </p>
                                  ))}
                                </div>
                              </td>
                            </tr>
                          )}
                        </Fragment>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
            <p className="mt-4 text-center text-[11px] text-muted-foreground">Aging por vencimiento · tramos de la configuración del laboratorio · datos del servidor</p>
            <DecisionPorDecidirDialog cargo={decidir} onClose={() => setDecidir(null)} />
          </div>
        );
      }}
    </ApiEstado>
  );
};

export default Aging;
