import { Fragment, useEffect, useState } from 'react';
import { Hourglass, ChevronRight, Building2, Lock, CircleHelp, Gavel, Undo2, BadgeDollarSign } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import { useApiQuery } from '@/lib/useApi';
import { money, ApiEstado, toneDot, TONE_BAR, toneTramo, EmptyState, useAlCambiarFinanzas } from './shared';
import { useComando } from './useComando';

// AUD-71: rótulo con que se muestra aparte lo que cobranza decide cobrar de una cancelada (el mismo del servidor).
export const ETIQUETA_SE_COBRA = 'Cancelada · se cobra (decisión de cobranza)';
// AUD-84 (David, 2026-10-08): por qué «Revertir decisión» está deshabilitado cuando el servidor dice que la decisión ya no se puede
// revertir (`revertible: false`: hay pagos aplicados, reversos o notas de crédito sobre el cargo después de la decisión).
export const TEXTO_NO_REVERTIBLE = 'Ya tiene pagos o notas después de la decisión; corrígelos primero';

// AUD-84: «Revertir decisión» de la línea de una orden decidida «se cobra» (Aging y Cuentas por cobrar). Con `revertible` false del
// servidor, el botón se ve deshabilitado y el texto lo dice a la vista (no solo en un globo: un botón deshabilitado no lo muestra en
// todos los navegadores). El servidor vuelve a comprobarlo (409 MOVIMIENTOS_POSTERIORES).
export function BotonRevertirDecision({ cargo, onRevertir }) {
  const bloqueada = cargo.revertible === false;
  return (
    <span className="flex shrink-0 flex-col items-end gap-0.5">
      <Button variant="outline" size="sm" className="h-7 gap-1 bg-card px-2 text-[11px]" disabled={bloqueada} onClick={() => onRevertir(cargo)}
        aria-label={`Revertir la decisión de ${cargo.order_folio}`} title={bloqueada ? TEXTO_NO_REVERTIBLE : undefined}>
        <Undo2 className="h-3.5 w-3.5" /> Revertir decisión
      </Button>
      {bloqueada && <span className="max-w-[16rem] text-right text-[10px] text-amber-800" data-testid="fin-revertir-bloqueada">{TEXTO_NO_REVERTIBLE}</span>}
    </span>
  );
}

// Opción de la decisión (radio nativo con su explicación). Deshabilitada (AUD-74), dice por qué en `aviso`.
const OpcionDecision = ({ valor, actual, onElegir, titulo, children, disabled = false, aviso = null }) => (
  <label className={cn('flex items-start gap-2.5 rounded-lg border p-3 text-[12px]', disabled ? 'cursor-not-allowed bg-muted/40 opacity-80'
    : cn('cursor-pointer', actual === valor ? 'border-primary bg-primary/5' : 'bg-card hover:bg-muted/30'))}>
    <input type="radio" name="decision-por-decidir" value={valor} checked={actual === valor} disabled={disabled} onChange={() => onElegir(valor)}
      className="mt-0.5 h-4 w-4 accent-primary" />
    <span>
      <span className="block font-semibold text-foreground">{titulo}</span>
      <span className="block text-[11px] text-muted-foreground">{children}</span>
      {aviso && <span className="mt-1 block text-[11px] font-medium text-amber-800">{aviso}</span>}
    </span>
  </label>
);

// AUD-69 (David, 2026-10-07): decisión de cobranza sobre el saldo de una orden cancelada «por decidir» (cancelada antes de
// producción con un pago aplicado: la nota automática no se emitió). «Se cobra»: el saldo vuelve a los tramos, a los vencidos y al
// DSO desde hoy, con el mismo vencimiento, y lo decidido cuenta como venta desde hoy (AUD-71). «Se acredita»: nota de crédito por
// todo el saldo; AUD-74: pide también el permiso de facturar, y sin él la opción se deshabilita y lo dice (`puedeAcreditar`, que da
// el servidor). Motivo obligatorio; quién, cuándo y por qué quedan en la bitácora. La devolución de dinero no se registra aquí
// (FIN-04). `cargo`: {id, folio, order_folio, customer_id, name, balance, due_date, cancelada_el}. El servidor vuelve a validar todo
// (permisos, cargo por decidir, revisión de la cuenta) y el saldo es el vigente al decidir.
export function DecisionPorDecidirDialog({ cargo, onClose, puedeAcreditar = false }) {
  const open = Boolean(cargo);
  const [decision, setDecision] = useState('');
  const [reason, setReason] = useState('');
  const [conflicto, setConflicto] = useState(false);
  const { run, busy } = useComando();
  useEffect(() => { if (open) { setDecision(''); setReason(''); setConflicto(false); } }, [open, cargo]);
  const cuenta = useApiQuery(open ? `/finanzas/cuentas/${cargo.customer_id}` : null, { keepPrevious: false });
  const vigente = cuenta.data?.cargos_abiertos.find((x) => x.id === cargo?.id) ?? null;
  const porDecidir = vigente?.estado === 'por_decidir';
  const valido = porDecidir && decision && (decision !== 'se_acredita' || puedeAcreditar) && reason.trim().length > 0;
  const enviar = async () => {
    const res = await run(`/finanzas/cargos/${cargo.id}/decision`, { decision, reason: reason.trim(), expected_account_revision: cuenta.data.revision }, {
      exito: (r) => (r.decision === 'se_cobra' ? `${r.charge_folio}: se cobra ${money(r.amount)}; vuelve a su tramo y cuenta como venta desde hoy`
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
            <span className="font-mono font-semibold text-foreground" data-testid="fin-decision-saldo">
              {/* Hasta leer la cuenta no hay saldo vigente que mostrar: el de la línea puede estar viejo (en el primer dibujo
                  `loading` aún es false porque la consulta arranca en el efecto). Si la lectura falla, no se inventa uno. */}
              {cuenta.error ? '—' : (cuenta.loading || !cuenta.data) ? '…' : money(vigente?.balance ?? cargo?.balance)}
            </span>
          </p>
          {cuenta.data && !porDecidir && <p className="text-[11px] text-amber-700">Este cargo ya no está por decidir (se decidió o su saldo llegó a cero).</p>}
          <div className="grid gap-2" role="radiogroup" aria-label="Decisión sobre el saldo">
            <OpcionDecision valor="se_cobra" actual={decision} onElegir={setDecision} titulo="Se cobra">
              El saldo vuelve a los tramos de la antigüedad, a los vencidos y al DSO desde hoy, con el mismo vencimiento del cargo, y lo que se decide cobrar cuenta como
              venta desde hoy, aparte («{ETIQUETA_SE_COBRA.toLowerCase()}»).
            </OpcionDecision>
            <OpcionDecision valor="se_acredita" actual={decision} onElegir={setDecision} titulo="Se acredita" disabled={!puedeAcreditar}
              aviso={puedeAcreditar ? null : 'No disponible para tu sesión: «se acredita» emite una nota de crédito y pide también el permiso de facturar (lo asigna el administrador del laboratorio).'}>
              Se emite una nota de crédito por todo el saldo ({cuenta.error ? '—' : (cuenta.loading || !cuenta.data) ? '…' : money(vigente?.balance ?? cargo?.balance)}) y el cargo queda sin saldo.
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

// AUD-81 (David, 2026-10-08): «Revertir decisión» de una «se cobra» equivocada, con motivo obligatorio. El saldo vuelve a «por
// decidir» (sale otra vez de los tramos, de los vencidos y del DSO) y la venta de la decisión deja de contar desde hoy, sin cambiar el
// periodo de la decisión; la decisión original y la reversión quedan en la bitácora. Una «se acredita» no se revierte (no tiene esta
// acción). `cargo`: {id, folio, order_folio, customer_id, name, balance, decision_id, cobro_decidido_el, decision_amount, revertible}.
// El servidor vuelve a validar todo (finanzas.cobranza, decisión «se cobra» vigente, AUD-84: sin pagos ni notas después de la
// decisión, revisión de la cuenta).
export function RevertirDecisionDialog({ cargo, onClose }) {
  const open = Boolean(cargo);
  const [reason, setReason] = useState('');
  const [conflicto, setConflicto] = useState(false);
  const [posteriores, setPosteriores] = useState(false);
  const { run, busy } = useComando();
  useEffect(() => { if (open) { setReason(''); setConflicto(false); setPosteriores(false); } }, [open, cargo]);
  const cuenta = useApiQuery(open ? `/finanzas/cuentas/${cargo.customer_id}` : null, { keepPrevious: false });
  // Con saldo, la cuenta trae el cargo y su decisión vigente; sin saldo no está entre los abiertos y se usa lo de la línea.
  const abierto = cuenta.data?.cargos_abiertos.find((x) => x.id === cargo?.id) ?? null;
  const yaNoVigente = Boolean(abierto) && abierto.decision_id !== cargo?.decision_id;
  // AUD-84: con pagos o notas después de la decisión ya no se revierte (lo dice el servidor, al leer la cuenta o al rechazar).
  const bloqueada = posteriores || (abierto ? abierto.revertible === false : cargo?.revertible === false);
  const valido = !yaNoVigente && !bloqueada && reason.trim().length > 0;
  const enviar = async () => {
    const res = await run(`/finanzas/decisiones-cobranza/${cargo.decision_id}/reversion`, { reason: reason.trim(), expected_account_revision: cuenta.data.revision }, {
      exito: (r) => `${r.charge_folio}: decisión «se cobra» revertida; ${r.por_decidir ? `su saldo (${money(r.charge_balance)}) vuelve a por decidir` : 'sin saldo por decidir'} y la venta de ${money(r.amount)} deja de contar desde hoy`,
      onError: (e) => {
        if (e.code === 'SALDO_CAMBIO') { setConflicto(true); cuenta.reload(); }
        if (e.code === 'MOVIMIENTOS_POSTERIORES') { setPosteriores(true); cuenta.reload(); }
      },
    });
    if (res.ok) onClose();
  };
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="sm:max-w-lg" data-testid="fin-revertir-decision">
        <DialogHeader>
          <DialogTitle>Revertir decisión de cobranza</DialogTitle>
          <DialogDescription className="text-xs">
            {cargo?.order_folio} · {cargo?.name}: orden cancelada antes de producción. Cobranza decidió cobrar su saldo el {cargo?.cobro_decidido_el}.
          </DialogDescription>
        </DialogHeader>
        <div className="grid min-w-0 grid-cols-1 gap-3">
          <p className="rounded-md border bg-muted/30 px-3 py-2 text-[11px] text-muted-foreground">
            Cargo <span className="font-mono text-foreground">{cargo?.folio}</span> · decidido «se cobra» por{' '}
            <span className="font-mono font-semibold text-foreground" data-testid="fin-revertir-importe">{money(cargo?.decision_amount)}</span> · saldo vigente{' '}
            {/* Como en la decisión: «…» hasta leer la cuenta (en el primer dibujo `loading` aún es falso y no hay datos) y «—» si falla;
                el saldo de la línea solo se usa ya leída la cuenta, cuando el cargo no está entre los abiertos. */}
            <span className="font-mono text-foreground" data-testid="fin-revertir-saldo">
              {cuenta.error ? '—' : (cuenta.loading || !cuenta.data) ? '…' : money(abierto?.balance ?? cargo?.balance)}
            </span>
          </p>
          {yaNoVigente && <p className="text-[11px] text-amber-700">Esa decisión ya no está vigente (se revirtió o el cargo se decidió otra vez).</p>}
          {!yaNoVigente && bloqueada && <p className="text-[11px] font-medium text-amber-800" data-testid="fin-revertir-dialogo-bloqueada">{TEXTO_NO_REVERTIBLE}</p>}
          <ul className="list-disc space-y-1 pl-4 text-[11px] text-muted-foreground">
            <li>El saldo vuelve a «por decidir»: sale de los tramos, de los vencidos y del DSO desde hoy, y cobranza decide otra vez.</li>
            <li>La venta de la decisión ({money(cargo?.decision_amount)}) deja de contar desde hoy; el periodo de la decisión no cambia.</li>
            <li>La decisión original y esta reversión quedan en la bitácora, con quién, cuándo y por qué.</li>
          </ul>
          <div className="grid gap-1.5">
            <Label className="text-xs" htmlFor="reversion-motivo">Motivo</Label>
            <Textarea id="reversion-motivo" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Por qué la decisión fue equivocada (obligatorio; queda en la bitácora)"
              className="min-h-[60px] text-xs" maxLength={500} />
          </div>
          {conflicto && <p className="rounded-md border border-orange-200 bg-orange-50 px-3 py-2 text-[11px] text-orange-800">La cuenta cambió mientras revertías; se recargó. Revisa y confirma de nuevo.</p>}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancelar</Button>
          <Button onClick={enviar} disabled={!valido || busy || !cuenta.data}>Revertir decisión</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// Antigüedad de saldos a la fecha del laboratorio: cada cargo con saldo cae en un tramo por sus días vencidos
// (tramos configurados en finanzas.aging). Un cliente aparece en cada tramo donde tiene saldo; el monto por tramo es
// el saldo de sus cargos en ese tramo (no su saldo total). AUD-59: el saldo de una orden cancelada antes de producción
// (cobranza aún no decide) va aparte, en «Orden cancelada · por decidir», y no en los tramos: total = tramos + por decidir.
// AUD-68: tampoco en los vencidos. AUD-69: cobranza registra su decisión desde la línea de cada orden. AUD-81: las decididas «se
// cobra» con saldo se listan aparte (su saldo ya está en los tramos) con «Revertir decisión» en su línea.
const Aging = ({ onConfigurar }) => {
  const q = useApiQuery('/finanzas/aging');
  useAlCambiarFinanzas(q.reload);
  const [open, setOpen] = useState(null);
  const [cliente, setCliente] = useState(null);
  const [decidir, setDecidir] = useState(null);
  const [revertir, setRevertir] = useState(null);

  return (
    <ApiEstado query={q} loadingLabel="Calculando antigüedad de saldos…" restrictedTitle="Montos restringidos" onConfigurar={onConfigurar}>
      {(a) => {
        const total = Number(a.total);
        const maxMonto = Math.max(1, ...a.tramos.map((t) => Number(t.monto)));
        const n = a.tramos.length;
        const pd = a.por_decidir;
        const conPorDecidir = pd.cargos > 0;
        const decididas = a.se_cobra?.items ?? [];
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
                  no cuentan como venta y no entran al DSO. Salen de aquí cuando cobranza decide (se cobra: vuelve a su tramo y a los vencidos, y lo decidido cuenta como venta,
                  desde ese día; se acredita: nota de crédito por el saldo) o su saldo llega a cero. Una decisión «se cobra» revertida las regresa aquí. La devolución de dinero
                  no se registra aquí.
                </p>
                <ul className="mt-2 divide-y rounded-md border border-amber-200 bg-card text-[11px]">
                  {pd.items.map((x) => (
                    <li key={x.id} className="flex items-center justify-between gap-3 px-2.5 py-1.5" data-testid={`fin-por-decidir-${x.order_folio}`}>
                      <span className="min-w-0 truncate">{x.order_folio} · {x.name}
                        <span className="block font-mono text-[10px] text-muted-foreground">{x.folio} · cancelada el {x.cancelada_el} · vence {x.due_date}{x.dias > 0 ? ` · ${x.dias} d vencido` : ''}
                          {x.revertida_el ? ` · «se cobra» revertida el ${x.revertida_el}` : ''}</span></span>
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

            {/* AUD-71 y AUD-81: canceladas cuyo saldo cobranza decidió cobrar. Su saldo ya está en los tramos (no se suma otra vez); la
                lista es para revertir la decisión desde su línea si fue equivocada. */}
            {decididas.length > 0 && (
              <div className="mt-4 rounded-xl border border-sky-200 bg-sky-50/50 p-4" data-testid="fin-aging-se-cobra">
                <div className="flex items-center gap-2">
                  <BadgeDollarSign className="h-4 w-4 text-sky-700" />
                  <p className="text-[13px] font-semibold text-foreground">{a.se_cobra.etiqueta}</p>
                </div>
                <p className="mt-1 text-[11px] text-sky-900">
                  {decididas.length} orden(es) cancelada(s) antes de producción cuyo saldo cobranza decidió cobrar. Su saldo ya está en los tramos y en los vencidos, por su
                  vencimiento, y lo decidido cuenta como venta desde el día de la decisión. Si la decisión fue equivocada, «Revertir decisión» (con motivo) regresa el saldo a
                  «por decidir»: sale otra vez de los tramos, de los vencidos y del DSO, y la venta deja de contar desde hoy, sin cambiar el periodo de la decisión. Solo
                  procede si después de la decisión no hubo pagos ni notas de crédito sobre el cargo; si los hubo, hay que corregirlos primero.
                </p>
                <ul className="mt-2 divide-y rounded-md border border-sky-200 bg-card text-[11px]">
                  {decididas.map((x) => (
                    <li key={x.id} className="flex items-center justify-between gap-3 px-2.5 py-1.5" data-testid={`fin-se-cobra-${x.order_folio}`}>
                      <span className="min-w-0 truncate">{x.order_folio} · {x.name}
                        <span className="block font-mono text-[10px] text-muted-foreground">{x.folio} · cobranza decidió cobrarla el {x.cobro_decidido_el} por {money(x.decision_amount)} ·
                          {' '}{a.tramos[x.tramo]?.etiqueta ?? ''}{x.dias > 0 ? ` · ${x.dias} d vencido` : ''}</span></span>
                      <span className="flex shrink-0 items-center gap-2">
                        <span className="font-mono tabular-nums text-foreground">{money(x.balance)}</span>
                        {a.puede_decidir && <BotonRevertirDecision cargo={x} onRevertir={setRevertir} />}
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
                            {c.por_tramo.map((m, i) => <td key={i} className={cn('px-3 py-2 text-right font-mono tabular-nums', Number(m) > 0 ? (i > 0 ? 'text-red-700' : 'text-foreground') : 'text-muted-foreground')}>{Number(m) > 0 ? money(m) : '—'}</td>)}
                            {conPorDecidir && <td className={cn('px-3 py-2 text-right font-mono tabular-nums', Number(c.por_decidir) > 0 ? 'text-amber-700' : 'text-muted-foreground')}>{Number(c.por_decidir) > 0 ? money(c.por_decidir) : '—'}</td>}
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
            <p className="mt-4 text-center text-[11px] text-muted-foreground">Antigüedad de saldos · tramos de la configuración del laboratorio · datos del servidor</p>
            <DecisionPorDecidirDialog cargo={decidir} onClose={() => setDecidir(null)} puedeAcreditar={Boolean(a.puede_acreditar)} />
            <RevertirDecisionDialog cargo={revertir} onClose={() => setRevertir(null)} />
          </div>
        );
      }}
    </ApiEstado>
  );
};

export default Aging;
