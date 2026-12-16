import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { Wallet, Search, RotateCcw, Plus, Paperclip, CheckCircle2, GitBranch, ArrowRight, FileText, Lock, Undo2, Eye, X, Download, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetFooter } from '@/components/ui/sheet';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Faltan } from '@/components/ui/campo';
import { cn } from '@/lib/utils';
import { api, upload, describeError } from '@/lib/api';
import { useApiQuery, useCommand } from '@/lib/useApi';
import { money, Badge, ApiEstado, EstadoPagoBadge, EmptyState, ConflictState, METODO_PAGO, ESTADO_PAGO, useAlCambiarFinanzas, avisarCambioFinanzas, mensajeServidor } from './shared';
import { aCentavos, deCentavos, esMonto, distribuirFifo } from './dinero';
import { useComando } from './useComando';
import { textoAnticipoDeOrden } from '../../../../../shared/pago-anticipado-textos.mjs';
import { fechaHora, fecha as fechaLab } from '@/lib/fechas';

const ETIQUETA_CONTEXTO = { lab_admin: 'Administración del laboratorio', lab_staff: 'Personal del laboratorio', technician: 'Técnico' };
const etiquetaContexto = (c) => `${ETIQUETA_CONTEXTO[c.kind] || c.kind}${c.customer_name ? ` · solo ${c.customer_name}` : ''}`;

// Captura de aplicaciones {chargeId: texto} contra los cargos abiertos, en centavos (sin flotantes).
function useAplicaciones(cargos, montoTexto) {
  const [apl, setApl] = useState({});
  const porId = useMemo(() => new Map((cargos || []).map((c) => [c.id, c])), [cargos]);
  const errores = {};
  let aplicado = 0;
  for (const [id, texto] of Object.entries(apl)) {
    if (!texto) continue;
    const c = porId.get(id);
    if (!esMonto(texto)) { errores[id] = 'Importe inválido'; continue; }
    const cent = aCentavos(texto);
    if (!c) errores[id] = 'El cargo ya no tiene saldo';
    else if (cent > aCentavos(c.balance)) errores[id] = `Excede el saldo (${money(c.balance)})`;
    aplicado += cent;
  }
  const monto = esMonto(montoTexto) ? aCentavos(montoTexto) : 0;
  const lista = Object.entries(apl).filter(([, t]) => t && esMonto(t)).map(([charge_id, amount]) => ({ charge_id, amount: amount.trim() }));
  return {
    apl, setApl, errores, lista,
    aplicado, remanente: monto - aplicado, excedido: aplicado > monto,
    fifo: () => setApl(distribuirFifo(montoTexto, cargos || [])),
    hayErrores: Object.keys(errores).length > 0,
  };
}

// AUD-94 (David, 2026-10-08): el cargo por decidir (marca `por_decidir` del servidor: orden cancelada antes de producción con saldo,
// sin «se cobra» vigente) sigue en la lista, marcado «por decidir»; «Distribuir automáticamente» no le propone importe (distribuirFifo)
// y Finanzas puede aplicarle a mano.
function TablaAplicacion({ cargos, a, montoTexto, loading, vacioTexto }) {
  const hayPorDecidir = (cargos || []).some((o) => o.por_decidir === true);
  return (
    <div className="mt-1 rounded-lg border">
      <div className="flex flex-wrap items-center justify-between gap-1 border-b bg-muted/30 px-3 py-2">
        <span className="flex items-center gap-1.5 text-xs font-semibold text-foreground"><FileText className="h-3.5 w-3.5 text-primary" /> Vista previa de aplicación</span>
        <Button variant="ghost" size="sm" className="h-6 gap-1 px-2 text-xs text-primary" onClick={a.fifo} disabled={!esMonto(montoTexto) || !cargos?.length}
          title="Propuesta: aplica primero al cargo con el vencimiento más antiguo, sin los cargos por decidir; puedes ajustar cada importe">
          Distribuir automáticamente
        </Button>
      </div>
      {hayPorDecidir && (
        <p className="border-b bg-amber-50/60 px-3 py-1.5 text-xs text-amber-900" data-testid="fin-aplicacion-aviso-por-decidir">
          «Distribuir automáticamente» no propone importes para los cargos por decidir (órdenes canceladas antes de producción que cobranza aún no decide); puedes
          aplicarles a mano.
        </p>
      )}
      {loading ? (
        <p className="px-3 py-3 text-xs text-muted-foreground">Consultando cargos abiertos…</p>
      ) : !cargos?.length ? (
        <p className="px-3 py-3 text-xs text-muted-foreground">{vacioTexto}</p>
      ) : (
        <div className="max-h-56 divide-y overflow-y-auto">
          {cargos.map((o) => (
            <div key={o.id} className="flex items-center gap-2 px-3 py-2" data-testid={`fin-aplicacion-${o.folio}`}>
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-1.5 font-mono text-xs font-medium text-foreground">{o.folio}{o.order_folio ? ` · ${o.order_folio}` : ''}
                  {o.por_decidir === true && <Badge tone="amber">por decidir</Badge>}</p>
                <p className="truncate text-xs text-muted-foreground">
                  {o.patient_reference ? `${o.patient_reference} · ` : ''}vence {fechaLab(o.due_date)}{o.dias_vencido > 0 ? ` (${o.dias_vencido} d vencido)` : ''} · saldo {money(o.balance)}
                </p>
                {a.errores[o.id] && <p className="text-xs text-red-700">{a.errores[o.id]}</p>}
              </div>
              <Input value={a.apl[o.id] ?? ''} onChange={(e) => a.setApl((p) => ({ ...p, [o.id]: e.target.value }))} placeholder="0.00" inputMode="decimal"
                className="h-7 w-28 text-right text-xs" aria-label={`Aplicar a ${o.folio}`} />
            </div>
          ))}
        </div>
      )}
      <div className="grid grid-cols-3 divide-x border-t text-center">
        <div className="px-2 py-2">
          <p className="text-xs uppercase tracking-wide text-muted-foreground">Monto</p>
          <p className="font-mono text-[12px] font-semibold tabular-nums">{money(esMonto(montoTexto) ? montoTexto : 0)}</p>
        </div>
        <div className="px-2 py-2">
          <p className="text-xs uppercase tracking-wide text-muted-foreground">Aplicado</p>
          <p className={cn('font-mono text-[12px] font-semibold tabular-nums', a.excedido ? 'text-red-700' : 'text-blue-600')} data-testid="fin-aplicado">{money(deCentavos(a.aplicado))}</p>
        </div>
        <div className="px-2 py-2">
          <p className="text-xs uppercase tracking-wide text-muted-foreground">Remanente</p>
          <p className={cn('font-mono text-[12px] font-semibold tabular-nums', a.remanente > 0 ? 'text-amber-700' : 'text-emerald-700')} data-testid="fin-remanente">{money(deCentavos(Math.max(0, a.remanente)))}</p>
        </div>
      </div>
    </div>
  );
}

// Registrar un pago manual: efectivo o transferencia, con la concesión de pago manual (contexto interno).
function RegistrarPagoSheet({ open, onClose, contextosPago, puede, hoy, clienteInicial }) {
  const [contextId, setContextId] = useState('');
  const [customerId, setCustomerId] = useState('');
  const [monto, setMonto] = useState('');
  const [fecha, setFecha] = useState(hoy || '');
  const [metodo, setMetodo] = useState('transferencia');
  const [referencia, setReferencia] = useState('');
  const [archivo, setArchivo] = useState(null);
  const [step, setStep] = useState('form');
  const [resultado, setResultado] = useState(null);
  const [subida, setSubida] = useState(null);
  const { run, busy } = useComando();
  const contexto = contextosPago.find((c) => c.context_id === contextId) || null;
  // Se reinicia SOLO al abrir: los contadores se vuelven a leer tras el comando y no deben borrar el acuse.
  useEffect(() => {
    if (!open) return;
    const ctx = contextosPago[0] || null;
    setContextId(ctx?.context_id || '');
    setCustomerId(ctx?.customer_id || clienteInicial || '');
    setMonto(''); setFecha(hoy || ''); setMetodo('transferencia'); setReferencia(''); setArchivo(null); setStep('form'); setResultado(null); setSubida(null);
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (contexto?.customer_id) setCustomerId(contexto.customer_id); }, [contexto]);
  const clientes = useApiQuery(open ? '/finanzas/cuentas?todas=1' : null);
  const cuenta = useApiQuery(open && customerId ? `/finanzas/cuentas/${customerId}` : null, { keepPrevious: false });
  const a = useAplicaciones(cuenta.data?.cargos_abiertos, monto);
  useEffect(() => { a.setApl({}); }, [customerId]); // eslint-disable-line react-hooks/exhaustive-deps

  const opcionesCliente = (clientes.data?.items || []).filter((x) => !contexto?.customer_id || x.customer_id === contexto.customer_id);
  const faltaReferencia = metodo === 'transferencia' && !referencia.trim();
  const fechaFutura = fecha && hoy && fecha > hoy;
  const valido = contextId && customerId && esMonto(monto) && fecha && !fechaFutura && !faltaReferencia && !a.excedido && !a.hayErrores && cuenta.data;

  const confirmar = async () => {
    const body = { context_id: contextId, customer_id: customerId, amount: monto.trim(), method: metodo, reference: referencia.trim() || null,
      received_on: fecha, expected_account_revision: cuenta.data.revision, applications: a.lista };
    const res = await run('/finanzas/pagos', body, {
      silencioso: true,
      onError: (e) => {
        if (e.code === 'SALDO_CAMBIO') { setStep('conflicto'); return; }
        toast.error(mensajeServidor(e));
      },
    });
    if (!res.ok) return;
    setResultado(res.r);
    setStep('exito');
    toast.success(`${res.r.folio} registrado`, { description: `${METODO_PAGO[metodo]} · ${cuenta.data.name}` });
    if (archivo && puede?.comprobantes) {
      setSubida({ estado: 'subiendo' });
      try {
        await upload({ entidad: 'pago', id: res.r.payment_id, file: archivo, visibilidad: 'comercial', categoria: 'comprobante' });
        setSubida({ estado: 'ok' });
        avisarCambioFinanzas();
      } catch (e) {
        setSubida({ estado: 'error', mensaje: describeError(e) });
      }
    }
  };

  return (
    <Sheet open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-lg">
        {step === 'exito' && resultado ? (
          <div className="flex flex-1 flex-col items-center justify-center px-6 py-16 text-center" data-testid="fin-pago-exito">
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-emerald-200 bg-emerald-50 text-emerald-700"><CheckCircle2 className="h-7 w-7" /></div>
            <p className="mt-4 text-sm font-semibold">Pago {resultado.folio} registrado</p>
            <p className="mt-1 max-w-sm text-xs leading-relaxed text-muted-foreground">
              {money(resultado.amount)} · {ESTADO_PAGO[resultado.status]?.label || resultado.status}. Aplicado {money(resultado.applied)}
              {Number(resultado.unapplied) > 0 ? `; queda un anticipo de ${money(resultado.unapplied)} que se aplicará al siguiente cargo de orden o desde «Aplicar».` : '.'}
            </p>
            {subida && (
              <p className={cn('mt-2 text-xs', subida.estado === 'error' ? 'text-red-700' : 'text-muted-foreground')}>
                {subida.estado === 'subiendo' ? 'Subiendo comprobante…' : subida.estado === 'ok' ? 'Comprobante adjunto al pago.' : `El pago quedó registrado, pero el comprobante no se subió: ${subida.mensaje}. Puedes adjuntarlo desde el detalle del pago.`}
              </p>
            )}
            <div className="mt-5 flex items-center gap-2">
              <Button variant="outline" size="sm" className="bg-card" onClick={() => { setStep('form'); setMonto(''); setReferencia(''); setArchivo(null); a.setApl({}); setSubida(null); cuenta.reload(); }}>Registrar otro pago</Button>
              <Button size="sm" onClick={onClose}>Listo</Button>
            </div>
          </div>
        ) : step === 'conflicto' ? (
          <div className="flex h-full flex-col">
            <SheetHeader>
              <SheetTitle className="text-base">Conflicto al aplicar el pago</SheetTitle>
              <SheetDescription className="text-xs">El servidor no aplicó el pago: la cuenta cambió mientras capturabas.</SheetDescription>
            </SheetHeader>
            <ConflictState
              title="El saldo ya no coincide"
              description="Otro pago, nota o cargo modificó esta cuenta. Se volverán a consultar los saldos; revisa la aplicación y confirma de nuevo."
              action={<Button variant="outline" size="sm" className="mt-4 gap-1.5 bg-card" onClick={() => { cuenta.reload(); setStep('form'); }}><RotateCcw className="h-3.5 w-3.5" /> Volver a aplicar</Button>}
            />
          </div>
        ) : (
          <>
            <SheetHeader>
              <SheetTitle className="text-base">Registrar pago</SheetTitle>
              <SheetDescription className="text-xs">Pago manual en efectivo o transferencia. Revisa la aplicación antes de confirmar; lo no aplicado queda como anticipo del cliente.</SheetDescription>
            </SheetHeader>
            <div className="grid min-w-0 grid-cols-1 gap-3 px-4 py-4">
              {contextosPago.length > 1 && (
                <div className="grid gap-1.5">
                  <Label className="text-xs">Registrar con la concesión</Label>
                  <Select value={contextId} onValueChange={setContextId}>
                    <SelectTrigger className="h-9 text-xs"><SelectValue /></SelectTrigger>
                    <SelectContent>{contextosPago.map((c) => <SelectItem key={c.context_id} value={c.context_id}>{etiquetaContexto(c)}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
              )}
              <div className="grid gap-1.5">
                <Label className="text-xs">Cliente responsable</Label>
                <Select value={customerId} onValueChange={setCustomerId} disabled={Boolean(contexto?.customer_id)}>
                  <SelectTrigger className="h-9 text-xs" aria-label="Cliente del pago"><SelectValue placeholder={clientes.loading ? 'Cargando clientes…' : 'Selecciona el cliente'} /></SelectTrigger>
                  <SelectContent>{opcionesCliente.map((x) => <SelectItem key={x.customer_id} value={x.customer_id}>{x.name}{x.code ? ` · ${x.code}` : ''}</SelectItem>)}</SelectContent>
                </Select>
                {cuenta.data && (
                  <p className="text-xs text-muted-foreground">
                    Saldo por cobrar: <span className="font-mono font-medium text-foreground">{money(cuenta.data.saldo)}</span>
                    {Number(cuenta.data.vencido) > 0 && <> · vencido <span className="font-mono text-orange-700">{money(cuenta.data.vencido)}</span></>}
                    {Number(cuenta.data.anticipos) > 0 && <> · anticipos sin aplicar {money(cuenta.data.anticipos)}</>}
                  </p>
                )}
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="grid gap-1.5">
                  <Label className="text-xs" htmlFor="pago-monto">Monto del pago</Label>
                  <Input id="pago-monto" value={monto} onChange={(e) => setMonto(e.target.value)} placeholder="0.00" inputMode="decimal" className="h-9 text-xs" />
                  {monto && !esMonto(monto) && <p className="text-xs text-red-700">Importe positivo con hasta 2 decimales.</p>}
                </div>
                <div className="grid gap-1.5">
                  <Label className="text-xs" htmlFor="pago-fecha">Fecha de recepción</Label>
                  <Input id="pago-fecha" value={fecha} onChange={(e) => setFecha(e.target.value)} type="date" max={hoy || undefined} className="h-9 text-xs" />
                  {fechaFutura && <p className="text-xs text-red-700">No puede ser posterior a hoy ({fechaLab(hoy)}).</p>}
                </div>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="grid gap-1.5">
                  <Label className="text-xs">Método</Label>
                  <Select value={metodo} onValueChange={setMetodo}>
                    <SelectTrigger className="h-9 w-full min-w-0 text-xs [&>span]:truncate" aria-label="Método de pago"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="transferencia">Transferencia (incluye SPEI)</SelectItem>
                      <SelectItem value="efectivo">Efectivo</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="grid gap-1.5">
                  <Label className="text-xs" htmlFor="pago-ref">Referencia{metodo === 'transferencia' ? ' (obligatoria)' : ' (opcional)'}</Label>
                  <Input id="pago-ref" value={referencia} onChange={(e) => setReferencia(e.target.value)} maxLength={120} placeholder={metodo === 'transferencia' ? 'Clave de rastreo / folio' : 'Folio de recibo'} className="h-9 text-xs" />
                </div>
              </div>
              <p className="text-xs text-muted-foreground">Solo efectivo o transferencia. Tarjeta, cheque y depósito no están autorizados; no hay pasarela ni conciliación bancaria en este entorno.</p>
              {puede?.comprobantes && (
                <div className="grid gap-1.5">
                  <Label className="text-xs">Comprobante (opcional)</Label>
                  <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-dashed bg-muted/30 px-3 py-2.5 text-xs text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground">
                    <Paperclip className="h-4 w-4" />
                    {archivo ? <span className="text-foreground">{archivo.name}</span> : 'Adjuntar comprobante (PDF o imagen); se sube al confirmar'}
                    <input type="file" accept=".pdf,.png,.jpg,.jpeg,.webp" className="hidden" onChange={(e) => setArchivo(e.target.files?.[0] || null)} aria-label="Comprobante del pago" />
                  </label>
                </div>
              )}
              <TablaAplicacion cargos={cuenta.data?.cargos_abiertos} a={a} montoTexto={monto} loading={cuenta.loading}
                vacioTexto={customerId ? 'Este cliente no tiene cargos con saldo: el pago quedará completo como anticipo.' : 'Selecciona el cliente para ver sus cargos abiertos.'} />
              {a.excedido && <p className="flex items-center gap-1.5 text-xs text-red-700"><GitBranch className="h-3.5 w-3.5" /> La suma aplicada excede el monto del pago.</p>}
              {!a.excedido && esMonto(monto) && a.remanente > 0 && (
                <p className="flex items-center gap-1.5 text-xs text-amber-700"><ArrowRight className="h-3.5 w-3.5" /> Quedará un anticipo de {money(deCentavos(a.remanente))} sin aplicar.</p>
              )}
              {faltaReferencia && <p className="text-xs text-amber-700">La transferencia requiere su referencia.</p>}
            </div>
            <SheetFooter className="px-4 pb-6">
              {/* H-51: con el botón apagado se dice qué falta. */}
              {!valido && !busy && <Faltan lista={[!contextId && 'la concesión de pago', !customerId && 'el cliente', !monto.trim() ? 'el monto' : !esMonto(monto) && 'un monto válido', !fecha && 'la fecha de recepción', fechaFutura && 'una fecha que no sea posterior a hoy', faltaReferencia && 'la referencia', customerId && !cuenta.data && !cuenta.loading && 'la cuenta del cliente', (a.excedido || a.hayErrores) && 'una aplicación válida']} />}
              <Button className="gap-1.5" onClick={confirmar} disabled={!valido || busy}>
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />} Confirmar pago
              </Button>
            </SheetFooter>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}

// Aplicar el remanente de un pago a cargos abiertos del mismo cliente (finanzas.cobranza).
function AplicarPagoSheet({ pago, onClose }) {
  const open = Boolean(pago);
  const cuenta = useApiQuery(open ? `/finanzas/cuentas/${pago.customer_id}` : null, { keepPrevious: false });
  const actual = cuenta.data?.pagos_con_remanente.find((p) => p.id === pago?.id) || null;
  const a = useAplicaciones(cuenta.data?.cargos_abiertos, actual?.unapplied || '0');
  const { run, busy } = useComando();
  useEffect(() => { a.setApl({}); }, [pago?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const confirmar = async () => {
    const res = await run(`/finanzas/pagos/${pago.id}/aplicacion`, { expected_account_revision: cuenta.data.revision, applications: a.lista }, {
      exito: (r) => `${r.folio}: aplicado ${money(r.applied)} · remanente ${money(r.unapplied)}`,
      onError: (e) => { if (e.code === 'SALDO_CAMBIO') cuenta.reload(); },
    });
    if (res.ok) onClose();
  };
  return (
    <Sheet open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-lg">
        <SheetHeader>
          <SheetTitle className="text-base">Aplicar pago {pago?.folio}</SheetTitle>
          <SheetDescription className="text-xs">{pago?.customer_name} · remanente disponible {money(actual?.unapplied ?? pago?.unapplied)}</SheetDescription>
        </SheetHeader>
        <div className="grid min-w-0 grid-cols-1 gap-3 px-4 py-4">
          {cuenta.data && !actual && <p className="text-xs text-amber-700">Este pago ya no tiene remanente disponible.</p>}
          {actual?.anticipo_de && <p className="text-xs text-amber-700" role="status" data-testid="fin-anticipo-de-orden">{textoAnticipoDeOrden({ folio: actual.folio, orden: actual.anticipo_de })}</p>}
          <TablaAplicacion cargos={cuenta.data?.cargos_abiertos} a={a} montoTexto={actual?.unapplied || '0'} loading={cuenta.loading} vacioTexto="El cliente no tiene cargos con saldo." />
          {a.excedido && <p className="text-xs text-red-700">La suma aplicada excede el remanente del pago.</p>}
        </div>
        <SheetFooter className="px-4 pb-6">
          <Button onClick={confirmar} disabled={!actual || Boolean(actual.anticipo_de) || !a.lista.length || a.excedido || a.hayErrores || busy}>Confirmar aplicación</Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}

// Reversar un pago con motivo (finanzas.reversar): contramovimiento; el pago no se borra.
// AUD-02 (David, 2026-10-06): un pago que concilia efectivo de Caja (`efectivo_conciliado`) no se reversa hasta reabrir esa
// conciliación en Logística › Caja; el diálogo lo dice y no envía (el servidor lo rechaza igual con EFECTIVO_CONCILIADO).
function ReversarPagoDialog({ pago, onClose }) {
  const [motivo, setMotivo] = useState('');
  const { run, busy } = useComando();
  useEffect(() => { setMotivo(''); }, [pago?.id]);
  const confirmar = async () => {
    const cta = await api(`/finanzas/cuentas/${pago.customer_id}`).catch(() => null);
    if (!cta) { toast.error('No se pudo consultar la cuenta del cliente.'); return; }
    const res = await run(`/finanzas/pagos/${pago.id}/reverso`, { expected_account_revision: cta.revision, reason: motivo.trim() }, {
      exito: (r) => `${r.folio} reversado · ${r.cargos_restituidos} cargo(s) restituido(s)`,
    });
    if (res.ok) onClose();
  };
  return (
    <Dialog open={Boolean(pago)} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Reversar pago {pago?.folio}</DialogTitle>
          <DialogDescription className="text-xs">
            {money(pago?.amount)} de {pago?.customer_name}. El reverso restituye el saldo de los cargos a los que se aplicó y deja constancia; el pago no se borra ni se puede reversar dos veces.
          </DialogDescription>
        </DialogHeader>
        {pago?.efectivo_conciliado && (
          <p className="rounded-md border border-amber-300 bg-amber-50 px-2.5 py-2 text-xs text-amber-900" role="alert" data-testid="rev-efectivo-conciliado">
            Este pago concilia el efectivo {pago.efectivo_conciliado} de Caja. Primero reabre esa conciliación en Logística › Caja («Reabrir conciliación», con motivo) y después reversa el pago.
          </p>
        )}
        <div className="grid gap-1.5">
          <Label className="text-xs" htmlFor="rev-motivo">Motivo (obligatorio)</Label>
          <Textarea id="rev-motivo" value={motivo} onChange={(e) => setMotivo(e.target.value)} maxLength={500} placeholder="Ej.: transferencia devuelta por el banco" className="min-h-[70px] text-xs" />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancelar</Button>
          <Button variant="destructive" onClick={confirmar} disabled={!motivo.trim() || busy || Boolean(pago?.efectivo_conciliado)}>Reversar pago</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// Detalle: aplicaciones (con signo) y comprobantes adjuntos (descarga reautorizada).
function DetallePagoSheet({ pago, onClose, puede }) {
  const { subirArchivo } = useCommand();
  const open = Boolean(pago);
  const det = useApiQuery(open ? `/finanzas/pagos/${pago.id}` : null, { keepPrevious: false });
  const files = useApiQuery(open ? `/archivos?entidad=pago&id=${pago.id}` : null, { keepPrevious: false });
  const [subiendo, setSubiendo] = useState(false);
  const subir = async (file) => {
    if (!file) return;
    setSubiendo(true);
    try {
      await subirArchivo({ entidad: 'pago', id: pago.id, file, visibilidad: 'comercial', categoria: 'comprobante' });
      toast.success('Comprobante adjunto');
      files.reload();
      avisarCambioFinanzas();
    } catch (e) {
      toast.error(describeError(e));
    } finally {
      setSubiendo(false);
    }
  };
  return (
    <Sheet open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-lg">
        <SheetHeader>
          <SheetTitle className="text-base">Pago {pago?.folio}</SheetTitle>
          <SheetDescription className="text-xs">{pago?.customer_name}</SheetDescription>
        </SheetHeader>
        <div className="grid min-w-0 grid-cols-1 gap-3 px-4 py-4 text-[12px]">
          <ApiEstado query={det} loadingLabel="Cargando pago…">
            {(p) => (
              <>
                <dl className="grid grid-cols-2 gap-x-3 gap-y-2">
                  <div><dt className="text-xs uppercase text-muted-foreground">Recibido</dt><dd>{fechaLab(p.received_on)}</dd></div>
                  <div><dt className="text-xs uppercase text-muted-foreground">Método</dt><dd>{METODO_PAGO[p.method] || p.method}{p.reference ? ` · ${p.reference}` : ''}</dd></div>
                  <div><dt className="text-xs uppercase text-muted-foreground">Monto</dt><dd className="font-mono">{money(p.amount)}</dd></div>
                  <div><dt className="text-xs uppercase text-muted-foreground">Estado</dt><dd><EstadoPagoBadge estado={p.status} /></dd></div>
                  <div><dt className="text-xs uppercase text-muted-foreground">Aplicado neto</dt><dd className="font-mono">{money(p.applied)}</dd></div>
                  <div><dt className="text-xs uppercase text-muted-foreground">Remanente</dt><dd className="font-mono">{money(p.unapplied)}</dd></div>
                  <div className="col-span-2"><dt className="text-xs uppercase text-muted-foreground">Registró</dt><dd>{p.recorded_by} · {fechaHora(p.created_at)}</dd></div>
                  {p.efectivo_conciliado && <div className="col-span-2 rounded-md border border-emerald-200 bg-emerald-50 px-2 py-1.5 text-emerald-900">Concilia el efectivo {p.efectivo_conciliado} de Caja: para reversarlo, primero se reabre la conciliación en Logística › Caja.</div>}
                  {p.reversed_at && <div className="col-span-2 rounded-md border border-orange-200 bg-orange-50 px-2 py-1.5 text-orange-800">Reversado por {p.reversed_by} el {fechaHora(p.reversed_at)}: {p.reversal_reason}</div>}
                </dl>
                <div>
                  <p className="mb-1 text-xs font-semibold">Aplicaciones (con signo; un reverso agrega negativas)</p>
                  {p.aplicaciones.length === 0 ? <p className="text-xs text-muted-foreground">Sin aplicaciones: anticipo.</p> : (
                    <div className="divide-y rounded-md border">
                      {p.aplicaciones.map((x) => (
                        <div key={x.id} className="flex items-center gap-2 px-2.5 py-1.5 text-xs">
                          <span className="font-mono">{x.charge_folio}</span>
                          <span className="min-w-0 flex-1 truncate text-muted-foreground">{x.concept} · {x.applied_by}</span>
                          <span className={cn('font-mono tabular-nums', Number(x.amount) < 0 ? 'text-red-700' : 'text-foreground')}>{money(x.amount)}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </>
            )}
          </ApiEstado>
          <div>
            <p className="mb-1 text-xs font-semibold">Comprobantes</p>
            {(files.data?.items || []).length === 0 ? <p className="text-xs text-muted-foreground">{files.error ? describeError(files.error) : 'Sin comprobante adjunto.'}</p> : (
              <ul className="space-y-1">
                {files.data.items.map((f) => (
                  <li key={f.id} className="flex items-center gap-2 text-xs">
                    <Paperclip className="h-3 w-3" />
                    <a className="text-primary hover:underline" href={`/api/v1/archivos/${f.id}/contenido?ver=1`} target="_blank" rel="noreferrer">{f.file_name}</a>
                    <span className="text-muted-foreground">· {f.uploaded_by}</span>
                    <a className="ms-auto text-muted-foreground hover:text-foreground" href={`/api/v1/archivos/${f.id}/contenido`} aria-label={`Descargar ${f.file_name}`}><Download className="h-3.5 w-3.5" /></a>
                  </li>
                ))}
              </ul>
            )}
            {puede?.comprobantes && det.data && !det.data.reversed_at && (
              <label className="mt-2 flex cursor-pointer items-center gap-2 rounded-lg border border-dashed bg-muted/30 px-3 py-2 text-xs text-muted-foreground hover:border-primary/40">
                {subiendo ? <Loader2 className="h-4 w-4 animate-spin" /> : <Paperclip className="h-4 w-4" />} Adjuntar comprobante (PDF o imagen)
                <input type="file" accept=".pdf,.png,.jpg,.jpeg,.webp" className="hidden" disabled={subiendo} onChange={(e) => subir(e.target.files?.[0])} aria-label="Adjuntar comprobante" />
              </label>
            )}
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}

const Pagos = ({ puede, contextosPago = [], hoy, foco }) => {
  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');
  const [estado, setEstado] = useState('all');
  const [cliente, setCliente] = useState(null);
  const [registrar, setRegistrar] = useState(false);
  const [detalle, setDetalle] = useState(null);
  const [aplicar, setAplicar] = useState(null);
  const [reversar, setReversar] = useState(null);
  const [extra, setExtra] = useState([]);
  const [cursor, setCursor] = useState(null);
  const [cargandoMas, setCargandoMas] = useState(false);
  useEffect(() => { const t = setTimeout(() => setQ(search.trim()), 300); return () => clearTimeout(t); }, [search]);
  useEffect(() => { if (foco?.customerId) setCliente({ id: foco.customerId }); }, [foco]);
  const params = new URLSearchParams();
  if (estado !== 'all') params.set('estado', estado);
  if (q) params.set('q', q);
  if (cliente?.id) params.set('customer_id', cliente.id);
  const pagos = useApiQuery(`/finanzas/pagos?${params}`);
  useAlCambiarFinanzas(pagos.reload);
  useEffect(() => { setExtra([]); setCursor(pagos.data?.next_cursor ?? null); }, [pagos.data]);
  const items = useMemo(() => [...(pagos.data?.items || []), ...extra], [pagos.data, extra]);
  const nombreCliente = cliente?.id ? items.find((p) => p.customer_id === cliente.id)?.customer_name || 'cliente seleccionado' : null;
  const hasFilters = search.trim() !== '' || estado !== 'all' || Boolean(cliente);
  const clear = () => { setSearch(''); setEstado('all'); setCliente(null); };
  const puedeRegistrar = contextosPago.length > 0;

  const cargarMas = async () => {
    if (!cursor) return;
    setCargandoMas(true);
    try {
      const p = new URLSearchParams(params);
      p.set('cursor', cursor);
      const r = await api(`/finanzas/pagos?${p}`);
      setExtra((prev) => [...prev, ...r.items]);
      setCursor(r.next_cursor);
    } catch (e) {
      toast.error(describeError(e));
    } finally {
      setCargandoMas(false);
    }
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b bg-card px-4 py-2.5 sm:px-5">
        <div className="relative min-w-[180px] flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar folio, cliente, referencia o método…" className="h-8 pl-8 text-xs" aria-label="Buscar pagos" />
        </div>
        <span className="text-xs text-muted-foreground">Estado:</span>
        <Select value={estado} onValueChange={setEstado}>
          <SelectTrigger className="h-8 w-[190px] text-xs" aria-label="Estado del pago"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Todos los estados</SelectItem>
            {Object.entries(ESTADO_PAGO).map(([k, v]) => <SelectItem key={k} value={k}>{v.label}</SelectItem>)}
          </SelectContent>
        </Select>
        {cliente && (
          <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-primary/30 bg-accent px-2 py-0.5 text-xs text-primary">
            {nombreCliente}
            <button type="button" onClick={() => setCliente(null)} aria-label="Quitar filtro de cliente"><X className="h-3 w-3" /></button>
          </span>
        )}
        {hasFilters && <Button variant="ghost" size="sm" className="h-8 gap-1.5 px-2 text-xs text-muted-foreground" onClick={clear}><RotateCcw className="h-3 w-3" /> Quitar filtros</Button>}
        <Button size="sm" className="h-8 gap-1.5" onClick={() => setRegistrar(true)} disabled={!puedeRegistrar}
          title={puedeRegistrar ? 'Registrar un pago en efectivo o transferencia' : 'Requiere la concesión «registrar pagos manuales» (la concede Administración en Configuración)'}>
          <Plus className="h-3.5 w-3.5" /> Registrar pago
        </Button>
      </div>

      <div className="flex shrink-0 items-center gap-2 border-b bg-muted/20 px-4 py-2 sm:px-5">
        <Lock className="h-3.5 w-3.5 text-muted-foreground" />
        <p className="text-xs text-muted-foreground">
          {puedeRegistrar
            ? 'Registro manual de pagos en efectivo o transferencia. Un pago no se edita ni se borra: se reversa con motivo.'
            : 'Tu sesión no tiene la concesión de pago manual: puedes consultar pagos, pero no registrarlos.'}
          {pagos.data?.totales && ` · ${pagos.data.totales.con_remanente} pago(s) con remanente (${money(pagos.data.totales.remanente)})`}
        </p>
      </div>

      <div className="min-h-0 flex-1 overflow-auto">
        <ApiEstado query={pagos} loadingLabel="Cargando pagos…" restrictedTitle="Pagos restringidos">
          {() => (items.length === 0 ? (
            <EmptyState icon={Wallet} title={hasFilters ? 'Ningún pago coincide con los filtros' : 'Sin pagos registrados'}
              description="Ajusta la búsqueda o registra un nuevo pago para verlo aquí."
              action={hasFilters ? <Button variant="outline" size="sm" className="mt-4 gap-1.5 bg-card" onClick={clear}><RotateCcw className="h-3.5 w-3.5" /> Quitar filtros</Button> : null} />
          ) : (
            <Table>
              <TableHeader className="sticky top-0 bg-card">
                <TableRow>
                  <TableHead className="text-xs">Folio</TableHead>
                  <TableHead className="text-xs">Fecha</TableHead>
                  <TableHead className="text-xs">Cliente</TableHead>
                  <TableHead className="text-xs">Método</TableHead>
                  <TableHead className="text-xs">Comprobante</TableHead>
                  <TableHead className="text-xs">Estado</TableHead>
                  <TableHead className="text-right text-xs">Monto</TableHead>
                  <TableHead className="text-right text-xs">Remanente</TableHead>
                  <TableHead className="text-right text-xs">Acciones</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.map((p) => (
                  <TableRow key={p.id} data-testid={`fin-pago-${p.folio}`}>
                    <TableCell className="font-mono text-xs text-muted-foreground">{p.folio}</TableCell>
                    <TableCell className="text-xs text-foreground/80">{fechaLab(p.received_on, { tabla: true })}</TableCell>
                    <TableCell className="text-[12px] font-medium text-foreground">{p.customer_name}<p className="text-xs font-normal text-muted-foreground">{p.cargos ? `Aplicado a ${p.cargos}` : 'Sin aplicación'}</p></TableCell>
                    <TableCell className="text-xs text-foreground/80">{METODO_PAGO[p.method] || p.method}{p.reference ? <span className="block text-xs text-muted-foreground">{p.reference}</span> : null}</TableCell>
                    <TableCell>
                      {p.comprobantes > 0
                        ? <button className="inline-flex items-center gap-1 text-xs text-primary hover:underline" onClick={() => setDetalle(p)}><Paperclip className="h-3 w-3" /> {p.comprobantes} archivo(s)</button>
                        : <span className="text-xs text-muted-foreground">Sin comprobante</span>}
                    </TableCell>
                    <TableCell><EstadoPagoBadge estado={p.status} /></TableCell>
                    <TableCell className="text-right font-mono text-[12px] tabular-nums text-emerald-700">{money(p.amount)}</TableCell>
                    <TableCell className={cn('text-right font-mono text-[12px] tabular-nums', Number(p.unapplied) > 0 ? 'text-amber-700' : 'text-muted-foreground')}>{money(p.unapplied)}</TableCell>
                    <TableCell className="text-right">
                      <div className="flex justify-end gap-1">
                        <Button variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={() => setDetalle(p)} aria-label={`Ver ${p.folio}`}><Eye className="h-3.5 w-3.5" /></Button>
                        {puede?.aplicar && Number(p.unapplied) > 0 && <Button variant="outline" size="sm" className="h-7 bg-card px-2 text-xs" onClick={() => setAplicar(p)}>Aplicar</Button>}
                        {puede?.reversar && p.status !== 'reversado' && <Button variant="ghost" size="sm" className="h-7 gap-1 px-2 text-xs text-red-700" onClick={() => setReversar(p)}><Undo2 className="h-3.5 w-3.5" /> Reversar</Button>}
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ))}
        </ApiEstado>
      </div>

      <div className="flex shrink-0 items-center justify-between border-t bg-card px-4 py-2 sm:px-5">
        <p className="text-xs text-muted-foreground">Mostrando {items.length} de {pagos.data?.totales ? pagos.data.totales.total : items.length} pago(s)</p>
        {cursor && <Button variant="outline" size="sm" className="h-7 bg-card text-xs" onClick={cargarMas} disabled={cargandoMas}>Cargar más</Button>}
      </div>

      <RegistrarPagoSheet open={registrar} onClose={() => setRegistrar(false)} contextosPago={contextosPago} puede={puede} hoy={hoy} clienteInicial={cliente?.id} />
      <DetallePagoSheet pago={detalle} onClose={() => setDetalle(null)} puede={puede} />
      <AplicarPagoSheet pago={aplicar} onClose={() => setAplicar(null)} />
      <ReversarPagoDialog pago={reversar} onClose={() => setReversar(null)} />
    </div>
  );
};

export default Pagos;
