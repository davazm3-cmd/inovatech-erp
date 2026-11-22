import { Fragment, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import {
  ShoppingCart, FileText, Wallet, Hourglass, Search, RotateCcw, Plus, CheckCircle2, Loader2, Eye, Undo2, Ban, ArrowRight,
  PackageCheck, AlertTriangle, Scale, Banknote, ChevronRight, Paperclip, Download, Lock, Truck,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetFooter } from '@/components/ui/sheet';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { cn } from '@/lib/utils';
import BarraDesplazable from '@/components/ui/barra-desplazable';
import { api, upload, describeError } from '@/lib/api';
import { useApiQuery, useCommand } from '@/lib/useApi';
import {
  money, ApiEstado, EmptyState, ConflictState, DotBadge, Badge, METODO_PAGO, toneDot, TONE_BAR, toneTramo, useAlCambiarFinanzas,
  avisarCambioFinanzas, mensajeServidor,
} from './shared';
import { aCentavos, deCentavos, esMonto, sumaCentavos } from './dinero';
import { useComando } from './useComando';

// Compras y cuentas por pagar (fase 2). Las compras (OC, recepciones con costo, proveedores) son de Inventarios y aquí
// solo se leen; Finanzas captura la factura del proveedor contra la OC o sus recepciones (folio, fecha e importe del
// documento; SIN cálculo fiscal), la paga (efectivo o transferencia con referencia), aplica los pagos y los reversa con
// motivo. Vencimiento por los días de crédito de finanzas.cxp. Facultades del servidor: `puede.cxp` (capturar, pagar,
// aplicar, anular) y `puede.reversar_cxp` (reversar pagos); el servidor las vuelve a evaluar en cada comando.
// AUD-40 (David, 2026-10-07): los precios de compra (costo de cada línea, valor pedido y recibido y la conciliación contra lo
// recibido) llegan solo a quien tiene el permiso de cuentas por pagar o el de costos (`precios_visibles`); a quien solo lee
// Finanzas le llegan vacíos y la pantalla lo explica. Facturas, pagos y saldos siguen a la vista.
// AUD-110 (David, 2026-10-08): una factura vigente ampara las recepciones de su OC que llegaron después («Amparar recepciones») y el
// servidor recalcula su excedente, que puede dejar de pedir autorización. «El excedente lo autoriza otra persona» se apaga en
// Configuración › Finanzas › Cuentas por pagar (`excedente_autoriza_otra_persona` de la lista); apagada, quien registró la factura
// también lo autoriza y la pantalla avisa que quedará como excepción en la bitácora.
// AUD-127 (2026-10-08): una factura ya pagada cuyo excedente subió después lleva la marca «pagada por encima de lo autorizado»
// (`pagada_sobre_autorizado`; no se revierte ningún pago) y, con la regla encendida, pide una autorización posterior
// (`autorizacion_posterior`: pendiente, autorizada o ya_no_se_requiere si el excedente bajó sin autorizarse); con la regla apagada,
// solo la marca.

const ESTADO_FACTURA = {
  abierta: { label: 'Abierta', tone: 'sky' },
  vencida: { label: 'Vencida', tone: 'red' },
  pagada: { label: 'Pagada', tone: 'emerald' },
  anulada: { label: 'Anulada', tone: 'slate' },
};
const CONCILIACION = {
  cuadra: { label: 'Cuadra con lo recibido', tone: 'emerald' },
  diferencia: { label: 'Difiere de lo recibido', tone: 'amber' },
  sin_recepcion: { label: 'Sin recepción amparada', tone: 'slate' },
};
const ESTADO_PAGO_PROV = {
  aplicado: { label: 'Aplicado', tone: 'emerald' },
  parcial: { label: 'Aplicación parcial', tone: 'sky' },
  sin_aplicar: { label: 'Anticipo sin aplicar', tone: 'amber' },
  reversado: { label: 'Reversado', tone: 'red' },
};
const ESTADO_OC = {
  borrador: { label: 'Borrador', tone: 'slate' },
  enviada: { label: 'Enviada', tone: 'sky' },
  parcial: { label: 'Recibida en parte', tone: 'amber' },
  recibida: { label: 'Recibida', tone: 'emerald' },
  cerrada: { label: 'Cerrada', tone: 'violet' },
  cancelada: { label: 'Cancelada', tone: 'red' },
};
const Meta = ({ meta }) => (meta ? <DotBadge tone={meta.tone}>{meta.label}</DotBadge> : null);
const SUBTABS = [
  { id: 'compras', label: 'Compras (OC)', icon: ShoppingCart },
  { id: 'facturas', label: 'Facturas de proveedor', icon: FileText },
  { id: 'pagos', label: 'Pagos a proveedores', icon: Wallet },
  { id: 'antiguedad', label: 'Antigüedad CxP', icon: Hourglass },
];
const masDias = (fecha, dias) => {
  if (!fecha || dias === null || dias === undefined) return null;
  const d = new Date(`${fecha}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + Number(dias));
  return d.toISOString().slice(0, 10);
};
const useBusqueda = () => {
  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');
  useEffect(() => { const t = setTimeout(() => setQ(search.trim()), 300); return () => clearTimeout(t); }, [search]);
  return { search, setSearch, q };
};
const Buscador = ({ value, onChange, placeholder, label }) => (
  <div className="relative min-w-[180px] flex-1">
    <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
    <Input value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} className="h-8 pl-8 text-xs" aria-label={label} />
  </div>
);

// AUD-40: explicación para quien solo lee Finanzas.
const TEXTO_PRECIOS_OCULTOS = 'Los precios de compra (el costo de cada línea, el valor pedido y el recibido, y la conciliación contra lo recibido) los ve quien tiene el permiso de cuentas por pagar o «Pagos y costos». Con tu permiso ves las facturas, los pagos y los saldos de los proveedores.';
const PreciosOcultos = ({ className }) => (
  <p className={cn('flex items-start gap-1.5 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] text-slate-700', className)} data-testid="cxp-precios-ocultos">
    <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" /> {TEXTO_PRECIOS_OCULTOS}
  </p>
);

// ── Indicadores ────────────────────────────────────────────────────────────────────────────────────────────────────
const Kpi = ({ icon: Icon, label, value, sub, tone = 'slate', onClick, testid }) => (
  <button type="button" onClick={onClick} disabled={!onClick} data-testid={testid}
    className={cn('flex min-w-[150px] shrink-0 flex-col rounded-xl border bg-card p-3 text-left transition-colors lg:min-w-0', onClick && 'hover:border-primary/40')}>
    <span className="flex items-center gap-1.5 text-[11px] text-muted-foreground"><Icon className={cn('h-3.5 w-3.5', {
      red: 'text-red-700', amber: 'text-amber-700', blue: 'text-blue-600', emerald: 'text-emerald-700', violet: 'text-violet-600',
    }[tone] || 'text-muted-foreground')} />{label}</span>
    <span className="mt-1 truncate font-mono text-lg font-bold tabular-nums text-foreground">{value}</span>
    {sub && <span className="truncate text-[10px] text-muted-foreground">{sub}</span>}
  </button>
);
function Indicadores({ onSub }) {
  const q = useApiQuery('/finanzas/cxp/resumen');
  useAlCambiarFinanzas(q.reload);
  const r = q.data;
  if (!r) return null;
  return (
    <BarraDesplazable className="flex shrink-0 gap-2 border-b bg-muted/10 px-4 py-3 sm:px-5 lg:grid lg:grid-cols-6 lg:overflow-visible" nombre="indicadores" data-testid="cxp-indicadores">
      <Kpi icon={Wallet} tone="blue" label="Saldo por pagar" value={money(r.saldo)} sub={`${r.facturas_abiertas} factura(s) con saldo`} onClick={() => onSub('facturas')} testid="cxp-saldo" />
      <Kpi icon={AlertTriangle} tone="red" label="Vencido" value={money(r.vencido)} sub={`${r.facturas_vencidas} factura(s) vencida(s)`} onClick={() => onSub('antiguedad')} />
      {/* AUD-40: sin el permiso, el servidor manda nulos lo que sale de los precios de compra (con el permiso nunca lo son). */}
      <Kpi icon={Truck} tone="violet" label="Comprometido en OC" value={r.comprometido === null ? 'Restringido' : money(r.comprometido)} sub={`${r.oc_abiertas} OC por recibir · ${r.solicitudes_sin_oc} solicitud(es) sin OC`} onClick={() => onSub('compras')} testid="cxp-comprometido" />
      <Kpi icon={PackageCheck} tone="amber" label="Recibido sin factura" value={r.recibido_sin_factura === null ? 'Restringido' : money(r.recibido_sin_factura)} sub={`${r.recepciones_sin_factura} recepción(es)`} onClick={() => onSub('compras')} />
      <Kpi icon={Banknote} tone="emerald" label="Anticipos a proveedores" value={money(r.anticipos)} sub="Pagos sin aplicar" onClick={() => onSub('pagos')} />
      <Kpi icon={Scale} label="Por conciliar" value={r.por_conciliar === null ? 'Restringido' : r.por_conciliar} sub={r.por_conciliar === null ? 'Requiere cuentas por pagar o «Pagos y costos»' : 'Con saldo, sin recepción o con diferencia'} onClick={() => onSub('facturas')} />
    </BarraDesplazable>
  );
}

// ── Aplicación de un pago a facturas (centavos enteros; el servidor vuelve a validar) ──────────────────────────────
function useAplicacionesFacturas(facturas, montoTexto) {
  const [apl, setApl] = useState({});
  const porId = useMemo(() => new Map((facturas || []).map((f) => [f.id, f])), [facturas]);
  const errores = {};
  let aplicado = 0;
  for (const [id, texto] of Object.entries(apl)) {
    if (!texto) continue;
    const f = porId.get(id);
    if (!esMonto(texto)) { errores[id] = 'Importe inválido'; continue; }
    const cent = aCentavos(texto);
    if (!f) errores[id] = 'La factura ya no tiene saldo';
    else if (cent > aCentavos(f.balance)) errores[id] = `Excede el saldo (${money(f.balance)})`;
    aplicado += cent;
  }
  const monto = esMonto(montoTexto) ? aCentavos(montoTexto) : 0;
  const lista = Object.entries(apl).filter(([, t]) => t && esMonto(t)).map(([invoice_id, amount]) => ({ invoice_id, amount: amount.trim() }));
  const fifo = () => {
    let resto = monto;
    const out = {};
    for (const f of facturas || []) {
      if (resto <= 0) break;
      const x = Math.min(aCentavos(f.balance) ?? 0, resto);
      if (x > 0) { out[f.id] = deCentavos(x); resto -= x; }
    }
    setApl(out);
  };
  return { apl, setApl, errores, lista, aplicado, remanente: monto - aplicado, excedido: aplicado > monto, fifo, hayErrores: Object.keys(errores).length > 0 };
}
function TablaAplicacionFacturas({ facturas, a, montoTexto, loading, vacioTexto }) {
  return (
    <div className="mt-1 rounded-lg border">
      <div className="flex flex-wrap items-center justify-between gap-1 border-b bg-muted/30 px-3 py-2">
        <span className="flex items-center gap-1.5 text-[11px] font-semibold"><FileText className="h-3.5 w-3.5 text-primary" /> Aplicación a facturas</span>
        <Button variant="ghost" size="sm" className="h-6 px-2 text-[11px] text-primary" onClick={a.fifo} disabled={!esMonto(montoTexto) || !facturas?.length}
          title="Propuesta: primero la factura con el vencimiento más antiguo; puedes ajustar cada importe">Distribuir automáticamente</Button>
      </div>
      {loading ? <p className="px-3 py-3 text-[11px] text-muted-foreground">Consultando facturas con saldo…</p>
        : !facturas?.length ? <p className="px-3 py-3 text-[11px] text-muted-foreground">{vacioTexto}</p> : (
          <div className="max-h-56 divide-y overflow-y-auto">
            {facturas.map((f) => (
              <div key={f.id} className="flex items-center gap-2 px-3 py-2">
                <div className="min-w-0 flex-1">
                  <p className="font-mono text-[11px] font-medium">{f.folio} · {f.supplier_folio}</p>
                  <p className="truncate text-[10px] text-muted-foreground">vence {f.due_date}{f.dias_vencida > 0 ? ` (${f.dias_vencida} d vencida)` : ''} · saldo {money(f.balance)}</p>
                  {a.errores[f.id] && <p className="text-[10px] text-red-700">{a.errores[f.id]}</p>}
                </div>
                <Input value={a.apl[f.id] ?? ''} onChange={(e) => a.setApl((p) => ({ ...p, [f.id]: e.target.value }))} placeholder="0.00" inputMode="decimal"
                  className="h-7 w-28 text-right text-[11px]" aria-label={`Aplicar a ${f.folio}`} />
              </div>
            ))}
          </div>
        )}
      <div className="grid grid-cols-3 divide-x border-t text-center">
        <div className="px-2 py-2"><p className="text-[10px] uppercase tracking-wide text-muted-foreground">Monto</p><p className="font-mono text-[12px] font-semibold tabular-nums">{money(esMonto(montoTexto) ? montoTexto : 0)}</p></div>
        <div className="px-2 py-2"><p className="text-[10px] uppercase tracking-wide text-muted-foreground">Aplicado</p><p className={cn('font-mono text-[12px] font-semibold tabular-nums', a.excedido ? 'text-red-700' : 'text-blue-600')}>{money(deCentavos(a.aplicado))}</p></div>
        <div className="px-2 py-2"><p className="text-[10px] uppercase tracking-wide text-muted-foreground">Anticipo</p><p className={cn('font-mono text-[12px] font-semibold tabular-nums', a.remanente > 0 ? 'text-amber-700' : 'text-emerald-700')}>{money(deCentavos(Math.max(0, a.remanente)))}</p></div>
      </div>
    </div>
  );
}

// ── Registrar factura de proveedor ─────────────────────────────────────────────────────────────────────────────────
function RegistrarFacturaSheet({ open, ocInicial, onClose, hoy }) {
  const [ocId, setOcId] = useState('');
  const [recepciones, setRecepciones] = useState([]);
  const [folio, setFolio] = useState('');
  const [fecha, setFecha] = useState(hoy || '');
  const [importe, setImporte] = useState('');
  const [tocado, setTocado] = useState(false);
  const [notas, setNotas] = useState('');
  const [archivo, setArchivo] = useState(null);
  const [step, setStep] = useState('form');
  const [resultado, setResultado] = useState(null);
  const [subida, setSubida] = useState(null);
  const { run, busy } = useComando();
  useEffect(() => {
    if (!open) return;
    setOcId(ocInicial?.id || ''); setRecepciones([]); setFolio(''); setFecha(hoy || ''); setImporte(''); setTocado(false); setNotas(''); setArchivo(null);
    setStep('form'); setResultado(null); setSubida(null);
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const ocs = useApiQuery(open && !ocInicial ? '/finanzas/cxp/compras' : null);
  const det = useApiQuery(open && ocId ? `/finanzas/cxp/compras/${ocId}` : null, { keepPrevious: false });
  const proveedores = useApiQuery(open ? '/finanzas/cxp/proveedores' : null);
  const o = det.data;
  const libres = useMemo(() => (o?.receipts || []).filter((r) => !r.invoice_folio), [o]);
  // Al cargar la OC se proponen todas sus recepciones sin factura; el importe se propone con su valor hasta que se edite.
  useEffect(() => { setRecepciones(libres.map((r) => r.id)); }, [libres]);
  const valorSel = sumaCentavos(libres.filter((r) => recepciones.includes(r.id)).map((r) => r.value));
  useEffect(() => { if (!tocado) setImporte(recepciones.length ? deCentavos(valorSel) : ''); }, [valorSel, recepciones.length, tocado]);
  const prov = (proveedores.data?.items || []).find((p) => p.supplier_id === o?.supplier_id) || null;
  const dias = prov?.dias_credito ?? null;
  const vence = masDias(fecha, dias);
  const fechaFutura = fecha && hoy && fecha > hoy;
  const diferencia = recepciones.length && esMonto(importe) ? aCentavos(importe) - valorSel : null;
  const valido = o?.facturable && folio.trim() && fecha && !fechaFutura && esMonto(importe);

  const confirmar = async () => {
    const body = { purchase_order_id: ocId, receipt_ids: recepciones, supplier_folio: folio.trim(), invoice_date: fecha, amount: importe.trim(),
      notes: notas.trim() || null, expected_supplier_revision: o.supplier_revision };
    const res = await run('/finanzas/cxp/facturas', body, {
      silencioso: true,
      onError: (e) => {
        if (e.code === 'SALDO_CAMBIO') { setStep('conflicto'); return; }
        toast.error(mensajeServidor(e));
      },
    });
    if (!res.ok) return;
    setResultado(res.r);
    setStep('exito');
    toast.success(`Factura ${res.r.folio} registrada`, { description: `${o.supplier_name} · vence ${res.r.due_date}` });
    if (archivo) {
      setSubida({ estado: 'subiendo' });
      try {
        await upload({ entidad: 'factura_proveedor', id: res.r.invoice_id, file: archivo, visibilidad: 'comercial', categoria: 'factura_proveedor' });
        setSubida({ estado: 'ok' });
        avisarCambioFinanzas();
      } catch (e) {
        setSubida({ estado: 'error', mensaje: describeError(e) });
      }
    }
  };

  return (
    <Sheet open={open} onOpenChange={(v) => { if (!v) onClose(); }}>
      <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-lg">
        {step === 'exito' && resultado ? (
          <div className="flex flex-1 flex-col items-center justify-center px-6 py-16 text-center" data-testid="cxp-factura-exito">
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-emerald-200 bg-emerald-50 text-emerald-700"><CheckCircle2 className="h-7 w-7" /></div>
            <p className="mt-4 text-sm font-semibold">Factura {resultado.folio} registrada</p>
            <p className="mt-1 max-w-sm text-xs leading-relaxed text-muted-foreground">
              {money(resultado.amount)} · {resultado.credit_days} días de crédito · vence {resultado.due_date}.
              {resultado.received_value !== null && resultado.received_value !== undefined
                ? ` Recibido amparado ${money(resultado.received_value)}; diferencia ${money(resultado.difference)} (informativa: puede incluir impuestos que este sistema no calcula).`
                : ' Sin recepción amparada: queda por conciliar cuando llegue la mercancía.'}
            </p>
            {/* AUD-14 (b) (H-96): lo que excede lo recibido o la OC (más la tolerancia) no se paga sin la autorización de otra persona. */}
            {resultado.requires_authorization && (
              <p className="mt-2 max-w-sm rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-left text-[11px] leading-relaxed text-amber-900" data-testid="cxp-factura-excedente">
                Excede lo recibido o la orden de compra en <span className="font-mono font-semibold">{money(resultado.excess)}</span>: ese importe no se paga hasta que
                otra persona con cuentas por pagar lo autorice con motivo (Facturas › Autorizar excedente).
                {resultado.tolerance_pct === null ? ' El laboratorio no ha fijado una tolerancia: toda diferencia pide autorización.' : ` Tolerancia aplicada: ${resultado.tolerance_pct} %.`}
              </p>
            )}
            {subida && (
              <p className={cn('mt-2 text-[11px]', subida.estado === 'error' ? 'text-red-700' : 'text-muted-foreground')}>
                {subida.estado === 'subiendo' ? 'Subiendo documento…' : subida.estado === 'ok' ? 'Documento adjunto a la factura.' : `La factura quedó registrada, pero el documento no se subió: ${subida.mensaje}.`}
              </p>
            )}
            <Button size="sm" className="mt-5" onClick={onClose}>Listo</Button>
          </div>
        ) : step === 'conflicto' ? (
          <div className="flex h-full flex-col">
            <SheetHeader>
              <SheetTitle className="text-base">La cuenta del proveedor cambió</SheetTitle>
              <SheetDescription className="text-xs">El servidor no registró la factura: otro movimiento modificó la cuenta del proveedor.</SheetDescription>
            </SheetHeader>
            <ConflictState title="Vuelve a revisar la OC" description="Se volverán a consultar la orden de compra y sus recepciones; confirma de nuevo."
              action={<Button variant="outline" size="sm" className="mt-4 gap-1.5 bg-card" onClick={() => { det.reload(); setStep('form'); }}><RotateCcw className="h-3.5 w-3.5" /> Volver a la captura</Button>} />
          </div>
        ) : (
          <>
            <SheetHeader>
              <SheetTitle className="text-base">Registrar factura de proveedor</SheetTitle>
              <SheetDescription className="text-xs">Captura el documento tal como lo emitió el proveedor, contra una orden de compra de Inventarios. Sin cálculo fiscal: no se calcula IVA ni se lee CFDI.</SheetDescription>
            </SheetHeader>
            <div className="grid min-w-0 grid-cols-1 gap-3 px-4 py-4">
              <div className="grid gap-1.5">
                <Label className="text-xs">Orden de compra</Label>
                {ocInicial ? (
                  <p className="text-[12px] font-medium">{ocInicial.folio} · {ocInicial.supplier_name}</p>
                ) : (
                  <Select value={ocId} onValueChange={setOcId}>
                    <SelectTrigger className="h-9 w-full min-w-0 text-xs [&>span]:truncate" aria-label="Orden de compra"><SelectValue placeholder={ocs.loading ? 'Cargando órdenes de compra…' : 'Selecciona la OC'} /></SelectTrigger>
                    <SelectContent>
                      {(ocs.data?.items || []).filter((x) => x.facturable).map((x) => (
                        <SelectItem key={x.id} value={x.id}>{x.folio} · {x.supplier_name} · {ESTADO_OC[x.status]?.label || x.status}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
                {o && (
                  <p className="text-[11px] text-muted-foreground">
                    {o.supplier_name} ({o.supplier_code}) · {ESTADO_OC[o.status]?.label || o.status} · pedido {money(deCentavos(sumaCentavos(o.lines.map((l) => l.amount))))}
                    {dias !== null ? ` · crédito ${dias} día(s)` : prov ? ' · días de crédito sin configurar' : ''}
                  </p>
                )}
                {o && !o.facturable && <p className="text-[11px] text-amber-700">Esta OC no se puede facturar en su estado actual ({o.status}).</p>}
              </div>
              {o && (
                <div className="rounded-lg border">
                  <p className="border-b bg-muted/30 px-3 py-2 text-[11px] font-semibold">Recepciones que ampara (valor = cantidad × costo de la OC)</p>
                  {o.receipts.length === 0 ? <p className="px-3 py-3 text-[11px] text-muted-foreground">La OC aún no tiene recepciones: la factura quedará por conciliar.</p> : (
                    <div className="divide-y">
                      {o.receipts.map((r) => (
                        <label key={r.id} className={cn('flex items-center gap-2 px-3 py-2 text-[11px]', r.invoice_folio && 'opacity-60')}>
                          <input type="checkbox" className="h-3.5 w-3.5 accent-primary" disabled={Boolean(r.invoice_folio)} checked={recepciones.includes(r.id)}
                            onChange={(e) => setRecepciones((p) => (e.target.checked ? [...p, r.id] : p.filter((x) => x !== r.id)))} aria-label={`Recepción ${r.reference || r.id.slice(0, 8)}`} />
                          <span className="min-w-0 flex-1 truncate">{new Date(r.created_at).toLocaleDateString('es-MX')} · {r.reference || 'sin referencia'} · {(r.lines || []).map((l) => `${l.sku_code} × ${l.quantity}`).join(', ')}</span>
                          <span className="font-mono tabular-nums">{money(r.value)}</span>
                          {r.invoice_folio && <Badge tone="slate">en {r.invoice_folio}</Badge>}
                        </label>
                      ))}
                    </div>
                  )}
                </div>
              )}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="grid gap-1.5">
                  <Label className="text-xs" htmlFor="fp-folio">Folio del proveedor</Label>
                  <Input id="fp-folio" value={folio} onChange={(e) => setFolio(e.target.value)} maxLength={60} placeholder="Ej.: A-1187" className="h-9 text-xs" />
                </div>
                <div className="grid gap-1.5">
                  <Label className="text-xs" htmlFor="fp-fecha">Fecha de la factura</Label>
                  <Input id="fp-fecha" type="date" value={fecha} max={hoy || undefined} onChange={(e) => setFecha(e.target.value)} className="h-9 text-xs" />
                  {fechaFutura && <p className="text-[11px] text-red-700">No puede ser posterior a hoy ({hoy}).</p>}
                </div>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="grid gap-1.5">
                  <Label className="text-xs" htmlFor="fp-importe">Importe total del documento</Label>
                  <Input id="fp-importe" value={importe} onChange={(e) => { setTocado(true); setImporte(e.target.value); }} placeholder="0.00" inputMode="decimal" className="h-9 text-xs" />
                  {importe && !esMonto(importe) && <p className="text-[11px] text-red-700">Importe positivo con hasta 2 decimales.</p>}
                </div>
                <div className="grid gap-1.5">
                  <Label className="text-xs">Vencimiento (vista previa)</Label>
                  <p className="flex h-9 items-center rounded-md border bg-muted/30 px-3 text-xs" data-testid="cxp-vence">{vence || '—'}</p>
                </div>
              </div>
              {diferencia !== null && (
                <p className={cn('text-[11px]', diferencia === 0 ? 'text-emerald-700' : 'text-amber-700')}>
                  {diferencia === 0 ? 'El importe cuadra con el valor recibido.' : `Diferencia contra lo recibido: ${money(deCentavos(diferencia))} (informativa; p. ej. impuestos o fletes que este sistema no calcula).`}
                </p>
              )}
              <div className="grid gap-1.5">
                <Label className="text-xs" htmlFor="fp-notas">Notas (opcional)</Label>
                <Textarea id="fp-notas" value={notas} onChange={(e) => setNotas(e.target.value)} maxLength={1000} className="min-h-[56px] text-xs" />
              </div>
              <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-dashed bg-muted/30 px-3 py-2.5 text-[11px] text-muted-foreground hover:border-primary/40">
                <Paperclip className="h-4 w-4" />
                {archivo ? <span className="text-foreground">{archivo.name}</span> : 'Adjuntar el documento (PDF o imagen); se sube al confirmar'}
                <input type="file" accept=".pdf,.png,.jpg,.jpeg,.webp" className="hidden" onChange={(e) => setArchivo(e.target.files?.[0] || null)} aria-label="Documento de la factura" />
              </label>
            </div>
            <SheetFooter className="px-4 pb-6">
              <Button className="gap-1.5" onClick={confirmar} disabled={!valido || busy}>
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />} Registrar factura
              </Button>
            </SheetFooter>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}

// ── Pago a proveedor ───────────────────────────────────────────────────────────────────────────────────────────────
function RegistrarPagoProveedorSheet({ open, inicial, onClose, hoy }) {
  const [supplierId, setSupplierId] = useState('');
  const [monto, setMonto] = useState('');
  const [fecha, setFecha] = useState(hoy || '');
  const [metodo, setMetodo] = useState('transferencia');
  const [referencia, setReferencia] = useState('');
  const [notas, setNotas] = useState('');
  const [conflicto, setConflicto] = useState(false);
  const { run, busy } = useComando();
  const proveedores = useApiQuery(open ? '/finanzas/cxp/proveedores' : null);
  const cuenta = useApiQuery(open && supplierId ? `/finanzas/cxp/proveedores/${supplierId}` : null, { keepPrevious: false });
  const a = useAplicacionesFacturas(cuenta.data?.facturas_abiertas, monto);
  useEffect(() => {
    if (!open) return;
    setSupplierId(inicial?.supplier_id || ''); setMonto(inicial?.balance || ''); setFecha(hoy || ''); setMetodo('transferencia'); setReferencia(''); setNotas(''); setConflicto(false);
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  // Con una factura preseleccionada, la propuesta es pagar su saldo completo.
  useEffect(() => {
    if (inicial?.id && cuenta.data?.facturas_abiertas.some((f) => f.id === inicial.id)) a.setApl({ [inicial.id]: inicial.balance });
    else a.setApl({});
  }, [cuenta.data, inicial?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const faltaReferencia = metodo === 'transferencia' && !referencia.trim();
  const fechaFutura = fecha && hoy && fecha > hoy;
  const valido = supplierId && cuenta.data && esMonto(monto) && fecha && !fechaFutura && !faltaReferencia && !a.excedido && !a.hayErrores;
  const confirmar = async () => {
    const body = { supplier_id: supplierId, amount: monto.trim(), method: metodo, reference: referencia.trim() || null, paid_on: fecha, notes: notas.trim() || null,
      expected_supplier_revision: cuenta.data.revision, applications: a.lista };
    const res = await run('/finanzas/cxp/pagos', body, {
      exito: (r) => `Pago ${r.folio} registrado · aplicado ${money(r.applied)}${Number(r.unapplied) > 0 ? ` · anticipo ${money(r.unapplied)}` : ''}`,
      onError: (e) => { if (e.code === 'SALDO_CAMBIO') { setConflicto(true); cuenta.reload(); } },
    });
    if (res.ok) onClose();
  };
  return (
    <Sheet open={open} onOpenChange={(v) => { if (!v) onClose(); }}>
      <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-lg">
        <SheetHeader>
          <SheetTitle className="text-base">Registrar pago a proveedor</SheetTitle>
          <SheetDescription className="text-xs">Transferencia (con referencia) o efectivo. Lo no aplicado queda como anticipo al proveedor. No hay conexión bancaria: el registro es manual.</SheetDescription>
        </SheetHeader>
        <div className="grid min-w-0 grid-cols-1 gap-3 px-4 py-4">
          {conflicto && <p className="rounded-md border border-orange-200 bg-orange-50 px-2.5 py-1.5 text-[11px] text-orange-800">La cuenta del proveedor cambió (409); se volvieron a consultar sus facturas. Revisa la aplicación y confirma de nuevo.</p>}
          <div className="grid gap-1.5">
            <Label className="text-xs">Proveedor</Label>
            <Select value={supplierId} onValueChange={(v) => { setSupplierId(v); setConflicto(false); }}>
              <SelectTrigger className="h-9 w-full min-w-0 text-xs [&>span]:truncate" aria-label="Proveedor del pago"><SelectValue placeholder={proveedores.loading ? 'Cargando proveedores…' : 'Selecciona el proveedor'} /></SelectTrigger>
              <SelectContent>{(proveedores.data?.items || []).map((p) => <SelectItem key={p.supplier_id} value={p.supplier_id}>{p.name} · {p.code}{Number(p.saldo) > 0 ? ` · saldo ${money(p.saldo)}` : ''}</SelectItem>)}</SelectContent>
            </Select>
            {cuenta.data && <p className="text-[11px] text-muted-foreground">Saldo por pagar <span className="font-mono text-foreground">{money(cuenta.data.saldo)}</span>{cuenta.data.dias_credito !== null ? ` · crédito ${cuenta.data.dias_credito} día(s)` : ''}</p>}
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="grid gap-1.5">
              <Label className="text-xs" htmlFor="pp-monto">Monto pagado</Label>
              <Input id="pp-monto" value={monto} onChange={(e) => setMonto(e.target.value)} placeholder="0.00" inputMode="decimal" className="h-9 text-xs" />
              {monto && !esMonto(monto) && <p className="text-[11px] text-red-700">Importe positivo con hasta 2 decimales.</p>}
            </div>
            <div className="grid gap-1.5">
              <Label className="text-xs" htmlFor="pp-fecha">Fecha del pago</Label>
              <Input id="pp-fecha" type="date" value={fecha} max={hoy || undefined} onChange={(e) => setFecha(e.target.value)} className="h-9 text-xs" />
              {fechaFutura && <p className="text-[11px] text-red-700">No puede ser posterior a hoy ({hoy}).</p>}
            </div>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="grid gap-1.5">
              <Label className="text-xs">Método</Label>
              <Select value={metodo} onValueChange={setMetodo}>
                <SelectTrigger className="h-9 w-full min-w-0 text-xs [&>span]:truncate" aria-label="Método del pago a proveedor"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="transferencia">Transferencia (incluye SPEI)</SelectItem>
                  <SelectItem value="efectivo">Efectivo</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-1.5">
              <Label className="text-xs" htmlFor="pp-ref">Referencia{metodo === 'transferencia' ? ' (obligatoria)' : ' (opcional)'}</Label>
              <Input id="pp-ref" value={referencia} onChange={(e) => setReferencia(e.target.value)} maxLength={120} placeholder="Clave de rastreo / recibo" className="h-9 text-xs" />
            </div>
          </div>
          <div className="grid gap-1.5">
            <Label className="text-xs" htmlFor="pp-notas">Notas (opcional)</Label>
            <Textarea id="pp-notas" value={notas} onChange={(e) => setNotas(e.target.value)} maxLength={1000} className="min-h-[48px] text-xs" />
          </div>
          <TablaAplicacionFacturas facturas={cuenta.data?.facturas_abiertas} a={a} montoTexto={monto} loading={cuenta.loading}
            vacioTexto={supplierId ? 'El proveedor no tiene facturas con saldo: el pago quedará como anticipo.' : 'Selecciona el proveedor para ver sus facturas con saldo.'} />
          {a.excedido && <p className="text-[11px] text-red-700">La suma aplicada excede el monto del pago.</p>}
          {faltaReferencia && <p className="text-[11px] text-amber-700">La transferencia requiere su referencia.</p>}
        </div>
        <SheetFooter className="px-4 pb-6">
          <Button className="gap-1.5" onClick={confirmar} disabled={!valido || busy}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />} Confirmar pago</Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}

function AplicarPagoProveedorSheet({ pago, onClose }) {
  const open = Boolean(pago);
  const cuenta = useApiQuery(open ? `/finanzas/cxp/proveedores/${pago.supplier_id}` : null, { keepPrevious: false });
  const actual = cuenta.data?.pagos_con_remanente.find((p) => p.id === pago?.id) || null;
  const a = useAplicacionesFacturas(cuenta.data?.facturas_abiertas, actual?.unapplied || '0');
  const { run, busy } = useComando();
  useEffect(() => { a.setApl({}); }, [pago?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const confirmar = async () => {
    const res = await run(`/finanzas/cxp/pagos/${pago.id}/aplicacion`, { expected_supplier_revision: cuenta.data.revision, applications: a.lista }, {
      exito: (r) => `${r.folio}: aplicado ${money(r.applied)} · anticipo restante ${money(r.unapplied)}`,
      onError: (e) => { if (e.code === 'SALDO_CAMBIO') cuenta.reload(); },
    });
    if (res.ok) onClose();
  };
  return (
    <Sheet open={open} onOpenChange={(v) => { if (!v) onClose(); }}>
      <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-lg">
        <SheetHeader>
          <SheetTitle className="text-base">Aplicar pago {pago?.folio}</SheetTitle>
          <SheetDescription className="text-xs">{pago?.supplier_name} · anticipo disponible {money(actual?.unapplied ?? pago?.unapplied)}</SheetDescription>
        </SheetHeader>
        <div className="grid min-w-0 grid-cols-1 gap-3 px-4 py-4">
          {cuenta.data && !actual && <p className="text-[11px] text-amber-700">Este pago ya no tiene importe disponible.</p>}
          <TablaAplicacionFacturas facturas={cuenta.data?.facturas_abiertas} a={a} montoTexto={actual?.unapplied || '0'} loading={cuenta.loading} vacioTexto="El proveedor no tiene facturas con saldo." />
          {a.excedido && <p className="text-[11px] text-red-700">La suma aplicada excede el disponible del pago.</p>}
        </div>
        <SheetFooter className="px-4 pb-6">
          <Button onClick={confirmar} disabled={!actual || !a.lista.length || a.excedido || a.hayErrores || busy}>Confirmar aplicación</Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}

// AUD-110: amparar en la factura recepciones de su OC que llegaron después de registrarla. Se proponen todas las que no están en
// otra factura vigente; el servidor recalcula el excedente y dice si todavía pide autorización. AUD-117 (David, 2026-10-08): se
// recalcula con lo vigente y puede bajar o subir; lo que suba por encima de lo autorizado vuelve a pedir autorización.
function textoAmparo(r) {
  if (r.excess === null) return ' La factura es anterior a la conciliación a tres vías: no tiene excedente que recalcular.';
  const antes = Number(r.excess_before ?? 0), ahora = Number(r.excess ?? 0);
  const pide = r.requires_authorization ? 'pide autorización' : 'ya no pide autorización';
  if (ahora < antes) return ` El excedente bajó de ${money(r.excess_before)} a ${money(r.excess)}: ${r.requires_authorization ? 'todavía pide autorización' : pide}.`;
  if (ahora > antes) return ` El excedente subió de ${money(r.excess_before)} a ${money(r.excess)}: ${r.requires_authorization ? 'lo nuevo pide autorización' : 'queda cubierto por lo autorizado'}.`;
  return ` Excedente: ${money(r.excess)}${r.requires_authorization ? ' (pide autorización)' : ''}.`;
}
function AmpararRecepcionesSheet({ factura, onClose }) {
  const open = Boolean(factura);
  const det = useApiQuery(open ? `/finanzas/cxp/compras/${factura.purchase_order_id}` : null, { keepPrevious: false });
  const [sel, setSel] = useState([]);
  const [resultado, setResultado] = useState(null);
  const { run, busy } = useComando();
  const libres = useMemo(() => (det.data?.receipts || []).filter((r) => !r.invoice_folio), [det.data]);
  useEffect(() => { setSel(libres.map((r) => r.id)); }, [libres]);
  useEffect(() => { if (open) setResultado(null); }, [open]);
  const confirmar = async () => {
    const res = await run(`/finanzas/cxp/facturas/${factura.id}/recepciones`, { receipt_ids: sel, expected_supplier_revision: det.data.supplier_revision },
      { exito: (r) => `Recepciones amparadas en ${r.folio}` });
    if (res.ok) setResultado(res.r);
    else det.reload();
  };
  return (
    <Sheet open={open} onOpenChange={(v) => { if (!v) onClose(); }}>
      <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-lg">
        <SheetHeader>
          <SheetTitle className="text-base">Amparar recepciones en {factura?.folio}</SheetTitle>
          <SheetDescription className="text-xs">Recepciones de {factura?.purchase_order_folio} que llegaron después de registrar la factura; tú eliges cuáles ampara. Al ampararlas, el excedente se recalcula con lo vigente (lo recibido que ampara y las facturas vigentes de la orden de compra), con la tolerancia guardada al registrarla: puede bajar o subir.</SheetDescription>
        </SheetHeader>
        <div className="grid min-w-0 grid-cols-1 gap-3 px-4 py-4 text-[12px]">
          {resultado ? (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-[11px] leading-relaxed text-emerald-900" data-testid="cxp-amparo-resultado">
              {resultado.receipts} recepción(es) amparadas en {resultado.folio}.
              {textoAmparo(resultado)}
            </div>
          ) : (
            <ApiEstado query={det} loadingLabel="Cargando recepciones…">
              {() => (libres.length === 0 ? <p className="text-[11px] text-muted-foreground">La OC no tiene recepciones sin factura.</p> : (
                <div className="divide-y rounded-lg border">
                  {libres.map((r) => (
                    <label key={r.id} className="flex items-center gap-2 px-3 py-2 text-[11px]">
                      <input type="checkbox" className="h-3.5 w-3.5 accent-primary" checked={sel.includes(r.id)}
                        onChange={(e) => setSel((x) => (e.target.checked ? [...x, r.id] : x.filter((y) => y !== r.id)))} aria-label={`Amparar recepción ${r.reference || r.id.slice(0, 8)}`} />
                      <span className="min-w-0 flex-1 truncate">{new Date(r.created_at).toLocaleDateString('es-MX')} · {r.reference || 'sin referencia'} · {(r.lines || []).map((l) => `${l.sku_code} × ${l.quantity}`).join(', ')}</span>
                      <span className="font-mono tabular-nums">{money(r.value)}</span>
                    </label>
                  ))}
                </div>
              ))}
            </ApiEstado>
          )}
        </div>
        <SheetFooter className="px-4 pb-6">
          {resultado ? <Button size="sm" onClick={onClose}>Listo</Button> : (
            <Button className="gap-1.5" onClick={confirmar} disabled={busy || sel.length === 0 || !det.data} data-testid="cxp-amparar-confirmar">
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <PackageCheck className="h-4 w-4" />} Amparar recepciones
            </Button>
          )}
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}

// Reverso del pago (motivo obligatorio) o anulación de la factura (motivo obligatorio): ambos con la revisión vigente.
function MotivoDialog({ abierto, titulo, descripcion, etiqueta, placeholder, onConfirmar, onClose, busy }) {
  const [motivo, setMotivo] = useState('');
  useEffect(() => { if (abierto) setMotivo(''); }, [abierto]);
  return (
    <Dialog open={abierto} onOpenChange={(v) => { if (!v) onClose(); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{titulo}</DialogTitle>
          <DialogDescription className="text-xs">{descripcion}</DialogDescription>
        </DialogHeader>
        <div className="grid gap-1.5">
          <Label className="text-xs" htmlFor="cxp-motivo">Motivo (obligatorio)</Label>
          <Textarea id="cxp-motivo" value={motivo} onChange={(e) => setMotivo(e.target.value)} maxLength={500} placeholder={placeholder} className="min-h-[70px] text-xs" />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancelar</Button>
          <Button variant="destructive" onClick={() => onConfirmar(motivo.trim())} disabled={!motivo.trim() || busy}>{etiqueta}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
const revisionProveedor = async (supplierId) => (await api(`/finanzas/cxp/proveedores/${supplierId}`)).revision;

function DetallePagoProveedorSheet({ pago, onClose }) {
  const open = Boolean(pago);
  const det = useApiQuery(open ? `/finanzas/cxp/pagos/${pago.id}` : null, { keepPrevious: false });
  return (
    <Sheet open={open} onOpenChange={(v) => { if (!v) onClose(); }}>
      <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-lg">
        <SheetHeader>
          <SheetTitle className="text-base">Pago {pago?.folio}</SheetTitle>
          <SheetDescription className="text-xs">{pago?.supplier_name}</SheetDescription>
        </SheetHeader>
        <div className="grid min-w-0 grid-cols-1 gap-3 px-4 py-4 text-[12px]">
          <ApiEstado query={det} loadingLabel="Cargando pago…">
            {(p) => (
              <>
                <dl className="grid grid-cols-2 gap-x-3 gap-y-2">
                  <div><dt className="text-[10px] uppercase text-muted-foreground">Fecha</dt><dd>{p.paid_on}</dd></div>
                  <div><dt className="text-[10px] uppercase text-muted-foreground">Método</dt><dd>{METODO_PAGO[p.method] || p.method}{p.reference ? ` · ${p.reference}` : ''}</dd></div>
                  <div><dt className="text-[10px] uppercase text-muted-foreground">Monto</dt><dd className="font-mono">{money(p.amount)}</dd></div>
                  <div><dt className="text-[10px] uppercase text-muted-foreground">Estado</dt><dd><Meta meta={ESTADO_PAGO_PROV[p.status]} /></dd></div>
                  <div><dt className="text-[10px] uppercase text-muted-foreground">Aplicado neto</dt><dd className="font-mono">{money(p.applied)}</dd></div>
                  <div><dt className="text-[10px] uppercase text-muted-foreground">Anticipo</dt><dd className="font-mono">{money(p.unapplied)}</dd></div>
                  <div className="col-span-2"><dt className="text-[10px] uppercase text-muted-foreground">Registró</dt><dd>{p.recorded_by} · {new Date(p.created_at).toLocaleString('es-MX')}</dd></div>
                  {p.notes && <div className="col-span-2"><dt className="text-[10px] uppercase text-muted-foreground">Notas</dt><dd className="whitespace-pre-wrap">{p.notes}</dd></div>}
                  {p.reversed_at && <div className="col-span-2 rounded-md border border-red-200 bg-red-50 px-2 py-1.5 text-red-800">Reversado por {p.reversed_by} el {new Date(p.reversed_at).toLocaleString('es-MX')}: {p.reversal_reason}</div>}
                </dl>
                <div>
                  <p className="mb-1 text-[11px] font-semibold">Aplicaciones (con signo; el reverso agrega negativas)</p>
                  {p.aplicaciones.length === 0 ? <p className="text-[11px] text-muted-foreground">Sin aplicaciones: anticipo al proveedor.</p> : (
                    <div className="divide-y rounded-md border">
                      {p.aplicaciones.map((x) => (
                        <div key={x.id} className="flex items-center gap-2 px-2.5 py-1.5 text-[11px]">
                          <span className="font-mono">{x.invoice_folio}</span>
                          <span className="min-w-0 flex-1 truncate text-muted-foreground">{x.supplier_folio} · {x.applied_by}</span>
                          <span className={cn('font-mono tabular-nums', Number(x.amount) < 0 ? 'text-red-700' : 'text-foreground')}>{money(x.amount)}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </>
            )}
          </ApiEstado>
        </div>
      </SheetContent>
    </Sheet>
  );
}

// Documentos de una factura (descarga reautorizada) y alta de uno nuevo.
function DocumentosFacturaSheet({ factura, puede, onClose }) {
  const { subirArchivo } = useCommand();
  const open = Boolean(factura);
  const files = useApiQuery(open ? `/archivos?entidad=factura_proveedor&id=${factura.id}` : null, { keepPrevious: false });
  const [subiendo, setSubiendo] = useState(false);
  const subir = async (file) => {
    if (!file) return;
    setSubiendo(true);
    try {
      await subirArchivo({ entidad: 'factura_proveedor', id: factura.id, file, visibilidad: 'comercial', categoria: 'factura_proveedor' });
      toast.success('Documento adjunto');
      files.reload();
      avisarCambioFinanzas();
    } catch (e) {
      toast.error(describeError(e));
    } finally {
      setSubiendo(false);
    }
  };
  return (
    <Sheet open={open} onOpenChange={(v) => { if (!v) onClose(); }}>
      <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-md">
        <SheetHeader>
          <SheetTitle className="text-base">Factura {factura?.folio}</SheetTitle>
          <SheetDescription className="text-xs">{factura?.supplier_name} · folio del proveedor {factura?.supplier_folio}</SheetDescription>
        </SheetHeader>
        <div className="grid gap-3 px-4 py-4 text-[12px]">
          <dl className="grid grid-cols-2 gap-x-3 gap-y-2">
            <div><dt className="text-[10px] uppercase text-muted-foreground">OC</dt><dd>{factura?.purchase_order_folio}</dd></div>
            <div><dt className="text-[10px] uppercase text-muted-foreground">Fecha · vence</dt><dd>{factura?.invoice_date} · {factura?.due_date}</dd></div>
            <div><dt className="text-[10px] uppercase text-muted-foreground">Importe</dt><dd className="font-mono">{money(factura?.amount)}</dd></div>
            <div><dt className="text-[10px] uppercase text-muted-foreground">Saldo</dt><dd className="font-mono">{money(factura?.balance)}</dd></div>
            <div><dt className="text-[10px] uppercase text-muted-foreground">Recibido amparado</dt><dd className="font-mono">{factura?.conciliacion === null ? 'Restringido' : money(factura?.received_value)}</dd></div>
            <div><dt className="text-[10px] uppercase text-muted-foreground">Capturó</dt><dd>{factura?.created_by}</dd></div>
            {factura?.notes && <div className="col-span-2"><dt className="text-[10px] uppercase text-muted-foreground">Notas</dt><dd className="whitespace-pre-wrap">{factura.notes}</dd></div>}
            {factura?.cancelled_at && <div className="col-span-2 rounded-md border border-slate-200 bg-slate-50 px-2 py-1.5">Anulada el {new Date(factura.cancelled_at).toLocaleString('es-MX')}: {factura.cancel_reason}</div>}
          </dl>
          <div>
            <p className="mb-1 text-[11px] font-semibold">Documentos</p>
            {(files.data?.items || []).length === 0 ? <p className="text-[11px] text-muted-foreground">{files.error ? describeError(files.error) : 'Sin documento adjunto.'}</p> : (
              <ul className="space-y-1">
                {files.data.items.map((f) => (
                  <li key={f.id} className="flex items-center gap-2 text-[11px]">
                    <Paperclip className="h-3 w-3" />
                    <a className="text-primary hover:underline" href={`/api/v1/archivos/${f.id}/contenido?ver=1`} target="_blank" rel="noreferrer">{f.file_name}</a>
                    <a className="ms-auto text-muted-foreground hover:text-foreground" href={`/api/v1/archivos/${f.id}/contenido`} aria-label={`Descargar ${f.file_name}`}><Download className="h-3.5 w-3.5" /></a>
                  </li>
                ))}
              </ul>
            )}
            {puede?.cxp && !factura?.cancelled_at && (
              <label className="mt-2 flex cursor-pointer items-center gap-2 rounded-lg border border-dashed bg-muted/30 px-3 py-2 text-[11px] text-muted-foreground hover:border-primary/40">
                {subiendo ? <Loader2 className="h-4 w-4 animate-spin" /> : <Paperclip className="h-4 w-4" />} Adjuntar documento (PDF o imagen)
                <input type="file" accept=".pdf,.png,.jpg,.jpeg,.webp" className="hidden" disabled={subiendo} onChange={(e) => subir(e.target.files?.[0])} aria-label="Adjuntar documento de la factura" />
              </label>
            )}
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}

// ── Pestañas ───────────────────────────────────────────────────────────────────────────────────────────────────────
function Compras({ puede, onFacturar, onNavigateModule, canNavigate }) {
  const { search, setSearch, q } = useBusqueda();
  const [estado, setEstado] = useState('all');
  const params = new URLSearchParams();
  if (estado !== 'all') params.set('estado', estado);
  if (q) params.set('q', q);
  const compras = useApiQuery(`/finanzas/cxp/compras?${params}`);
  useAlCambiarFinanzas(compras.reload);
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b bg-card px-4 py-2.5 sm:px-5">
        <Buscador value={search} onChange={setSearch} placeholder="Buscar OC o proveedor…" label="Buscar órdenes de compra" />
        <Select value={estado} onValueChange={setEstado}>
          <SelectTrigger className="h-8 w-[180px] text-xs" aria-label="Estado de la OC"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Todos los estados</SelectItem>
            {Object.entries(ESTADO_OC).map(([k, v]) => <SelectItem key={k} value={k}>{v.label}</SelectItem>)}
          </SelectContent>
        </Select>
        {/* AUD-65: solo a quien puede abrir Inventarios › Compras (permiso de compras, de aprobar compras o de costos). */}
        {canNavigate?.('inventarios', 'compras') && (
          <Button variant="outline" size="sm" className="h-8 gap-1.5 bg-card text-xs" onClick={() => onNavigateModule?.('inventarios', 'compras')}>
            Compras en Inventarios <ArrowRight className="h-3.5 w-3.5" />
          </Button>
        )}
      </div>
      <div className="min-h-0 flex-1 overflow-auto">
        <ApiEstado query={compras} loadingLabel="Cargando compras…">
          {(d) => (d.items.length === 0 ? <EmptyState icon={ShoppingCart} title="Sin órdenes de compra" description="Las órdenes de compra se crean en Inventarios; aquí se facturan y se pagan." /> : (
            <>
            {d.precios_visibles === false && <PreciosOcultos className="mx-4 mt-3 sm:mx-5" />}
            <Table>
              <TableHeader className="sticky top-0 bg-card">
                <TableRow>
                  <TableHead className="text-xs">OC</TableHead>
                  <TableHead className="text-xs">Proveedor</TableHead>
                  <TableHead className="text-xs">Estado</TableHead>
                  <TableHead className="text-right text-xs">Pedido</TableHead>
                  <TableHead className="text-right text-xs">Recibido</TableHead>
                  <TableHead className="text-right text-xs">Facturado</TableHead>
                  <TableHead className="text-xs">Recepciones</TableHead>
                  <TableHead className="text-right text-xs">Acciones</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {d.items.map((o) => (
                  <TableRow key={o.id} data-testid={`cxp-oc-${o.folio}`}>
                    <TableCell className="font-mono text-[11px]">{o.folio}{o.requests && <span className="block text-[10px] text-muted-foreground">{o.requests}</span>}</TableCell>
                    <TableCell className="text-[12px] font-medium">{o.supplier_name}<span className="block font-mono text-[10px] font-normal text-muted-foreground">{o.supplier_code} · {o.warehouse_code}</span></TableCell>
                    <TableCell><Meta meta={ESTADO_OC[o.status]} /></TableCell>
                    <TableCell className="text-right font-mono text-[12px] tabular-nums">{d.precios_visibles === false ? 'Restringido' : money(o.ordered_value)}</TableCell>
                    <TableCell className="text-right font-mono text-[12px] tabular-nums">{d.precios_visibles === false ? 'Restringido' : money(o.received_value)}</TableCell>
                    <TableCell className="text-right font-mono text-[12px] tabular-nums">{money(o.invoiced_amount)}</TableCell>
                    <TableCell className="text-[11px]">
                      {o.receipts} recepción(es)
                      {o.receipts_without_invoice > 0 && <span className="block text-[10px] text-amber-700">{o.receipts_without_invoice} sin factura</span>}
                    </TableCell>
                    <TableCell className="text-right">
                      {puede?.cxp && o.facturable && (
                        <Button variant="outline" size="sm" className="h-7 gap-1 bg-card px-2 text-[11px]" onClick={() => onFacturar(o)}>
                          <FileText className="h-3.5 w-3.5" /> Registrar factura
                        </Button>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            </>
          ))}
        </ApiEstado>
      </div>
    </div>
  );
}

function Facturas({ puede, onPagar }) {
  const { search, setSearch, q } = useBusqueda();
  const [estado, setEstado] = useState('con_saldo');
  const [anular, setAnular] = useState(null);
  const [autorizar, setAutorizar] = useState(null);
  const [amparar, setAmparar] = useState(null);
  const [docs, setDocs] = useState(null);
  const { run, busy } = useComando();
  const params = new URLSearchParams({ estado });
  if (q) params.set('q', q);
  const facturas = useApiQuery(`/finanzas/cxp/facturas?${params}`);
  useAlCambiarFinanzas(facturas.reload);
  const confirmarAnulacion = async (motivo) => {
    const rev = await revisionProveedor(anular.supplier_id).catch(() => null);
    if (rev === null) { toast.error('No se pudo consultar la cuenta del proveedor.'); return; }
    const res = await run(`/finanzas/cxp/facturas/${anular.id}/anulacion`, { reason: motivo, expected_supplier_revision: rev }, { exito: (r) => `Factura ${r.folio} anulada` });
    if (res.ok) setAnular(null);
  };
  // AUD-14 (b): otra persona con cuentas por pagar autoriza el pago del excedente, con motivo (el servidor rechaza a quien registró).
  // AUD-110: con «lo autoriza otra persona» apagada, también quien la registró (queda como excepción en la bitácora).
  const otraPersona = facturas.data?.excedente_autoriza_otra_persona !== false;
  const confirmarAutorizacion = async (motivo) => {
    const rev = await revisionProveedor(autorizar.supplier_id).catch(() => null);
    if (rev === null) { toast.error('No se pudo consultar la cuenta del proveedor.'); return; }
    const res = await run(`/finanzas/cxp/facturas/${autorizar.id}/autorizacion-excedente`, { reason: motivo, expected_supplier_revision: rev },
      { exito: (r) => `Excedente de ${r.folio} autorizado` });
    if (res.ok) setAutorizar(null);
  };
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b bg-card px-4 py-2.5 sm:px-5">
        <Buscador value={search} onChange={setSearch} placeholder="Buscar folio, folio del proveedor, proveedor u OC…" label="Buscar facturas de proveedor" />
        <Select value={estado} onValueChange={setEstado}>
          <SelectTrigger className="h-8 w-[170px] text-xs" aria-label="Estado de la factura"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="con_saldo">Con saldo</SelectItem>
            <SelectItem value="todas">Todas</SelectItem>
            {Object.entries(ESTADO_FACTURA).map(([k, v]) => <SelectItem key={k} value={k}>{v.label}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>
      <div className="min-h-0 flex-1 overflow-auto">
        <ApiEstado query={facturas} loadingLabel="Cargando facturas de proveedor…">
          {(d) => (d.items.length === 0 ? <EmptyState icon={FileText} title="Sin facturas en este filtro" description="Registra la factura de un proveedor desde «Compras (OC)»." /> : (
            <>
            {d.precios_visibles === false && <PreciosOcultos className="mx-4 mt-3 sm:mx-5" />}
            <Table>
              <TableHeader className="sticky top-0 bg-card">
                <TableRow>
                  <TableHead className="text-xs">Folio</TableHead>
                  <TableHead className="text-xs">Proveedor</TableHead>
                  <TableHead className="text-xs">Fecha · vence</TableHead>
                  <TableHead className="text-xs">Estado</TableHead>
                  <TableHead className="text-xs">Conciliación</TableHead>
                  <TableHead className="text-right text-xs">Importe</TableHead>
                  <TableHead className="text-right text-xs">Saldo</TableHead>
                  <TableHead className="text-right text-xs">Acciones</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {d.items.map((f) => (
                  <TableRow key={f.id} data-testid={`cxp-factura-${f.folio}`}>
                    <TableCell className="font-mono text-[11px]">{f.folio}<span className="block text-[10px] text-muted-foreground">{f.supplier_folio} · {f.purchase_order_folio}</span></TableCell>
                    <TableCell className="text-[12px] font-medium">{f.supplier_name}<span className="block font-mono text-[10px] font-normal text-muted-foreground">{f.supplier_code} · {f.credit_days} d crédito</span></TableCell>
                    <TableCell className="text-[11px]">{f.invoice_date}<span className={cn('block text-[10px]', f.dias_vencida > 0 ? 'text-red-700' : 'text-muted-foreground')}>vence {f.due_date}{f.dias_vencida > 0 ? ` · ${f.dias_vencida} d vencida` : ''}</span></TableCell>
                    <TableCell>
                      <Meta meta={ESTADO_FACTURA[f.estado]} />
                      {/* AUD-127: el excedente subió después de pagarla. No se revierte ningún pago; con «lo autoriza otra persona» encendida
                          pide una autorización posterior; apagada, solo queda la marca. Sin importes: la ve quien lee Finanzas. */}
                      {f.pagada_sobre_autorizado && (
                        <span className="mt-0.5 block max-w-[220px] text-[10px] font-medium leading-snug text-red-800" data-testid={`cxp-pagada-sobre-autorizado-${f.folio}`}
                          data-autorizacion={f.autorizacion_posterior || 'no_requerida'}>
                          Pagada por encima de lo autorizado
                          {f.autorizacion_posterior === 'pendiente' ? ': pide una autorización posterior de otra persona con cuentas por pagar.'
                            : f.autorizacion_posterior === 'autorizada' ? ': ya se autorizó después.'
                              : f.autorizacion_posterior === 'ya_no_se_requiere' ? ': su excedente bajó después y ya no pide autorización posterior.'
                              : ': «El excedente lo autoriza otra persona» estaba apagada, solo queda la marca.'}
                          <span className="block font-normal text-muted-foreground">No se revirtió ningún pago.</span>
                        </span>
                      )}
                    </TableCell>
                    <TableCell className="text-[11px]">
                      {d.precios_visibles === false ? <span className="text-muted-foreground">Restringido</span> : <Meta meta={CONCILIACION[f.conciliacion]} />}
                      {f.conciliacion === 'diferencia' && <span className="block font-mono text-[10px] text-amber-700">{money(f.difference)} vs {money(f.received_value)}</span>}
                      {f.requiere_autorizacion && (
                        <span className="mt-0.5 block text-[10px] font-medium text-amber-800" data-testid={`cxp-excedente-${f.folio}`}>
                          {f.excess === null ? (f.excess_authorized ? 'El excedente subió por encima de lo autorizado: lo nuevo pide autorización' : 'Excede lo recibido o la OC: pide autorización')
                            : f.excess_authorized ? `El excedente subió a ${money(f.excess)}: ${money(f.excess_pending)} por encima de lo autorizado pide autorización; se pagan hasta ${money(f.pagable)}`
                              : `Excede ${money(f.excess)}: se pagan hasta ${money(f.pagable)} sin autorización`}
                        </span>
                      )}
                      {f.excess_authorized && (
                        <span className="mt-0.5 block text-[10px] text-emerald-700" data-testid={`cxp-excedente-autorizado-${f.folio}`}
                          title={f.excess_reason || undefined}>
                          {f.excess_authorized_amount ? `Excedente de ${money(f.excess_authorized_amount)} autorizado por ${f.excess_authorized_by}` : `Excedente autorizado por ${f.excess_authorized_by}`}
                        </span>
                      )}
                    </TableCell>
                    <TableCell className="text-right font-mono text-[12px] tabular-nums">{money(f.amount)}</TableCell>
                    <TableCell className={cn('text-right font-mono text-[12px] tabular-nums', Number(f.balance) > 0 ? 'text-foreground' : 'text-muted-foreground')}>{money(f.balance)}</TableCell>
                    <TableCell className="text-right">
                      <div className="flex justify-end gap-1">
                        <Button variant="ghost" size="sm" className="h-7 gap-1 px-2 text-[11px]" onClick={() => setDocs(f)} aria-label={`Ver ${f.folio}`}>
                          <Eye className="h-3.5 w-3.5" />{f.documentos > 0 && <span className="inline-flex items-center gap-0.5"><Paperclip className="h-3 w-3" />{f.documentos}</span>}
                        </Button>
                        {puede?.cxp && Number(f.balance) > 0 && <Button variant="outline" size="sm" className="h-7 bg-card px-2 text-[11px]" onClick={() => onPagar(f)}>Pagar</Button>}
                        {puede?.cxp && f.requiere_autorizacion && (
                          <Button variant="outline" size="sm" className="h-7 border-amber-300 bg-amber-50 px-2 text-[11px] text-amber-900" disabled={f.registrada_por_mi && otraPersona}
                            title={f.registrada_por_mi ? (otraPersona ? 'Registraste esta factura: el excedente lo autoriza otra persona' : 'Registraste esta factura: «lo autoriza otra persona» está apagada y tu autorización quedará como excepción') : undefined}
                            onClick={() => setAutorizar(f)} data-testid={`cxp-autorizar-${f.folio}`}>Autorizar excedente</Button>
                        )}
                        {puede?.cxp && f.estado !== 'anulada' && f.recepciones_sin_factura > 0 && (
                          <Button variant="outline" size="sm" className="h-7 gap-1 bg-card px-2 text-[11px]" onClick={() => setAmparar(f)} data-testid={`cxp-amparar-${f.folio}`}>
                            <PackageCheck className="h-3.5 w-3.5" /> Amparar recepciones
                          </Button>
                        )}
                        {puede?.cxp && f.estado !== 'anulada' && Number(f.applied) === 0 && (
                          <Button variant="ghost" size="sm" className="h-7 gap-1 px-2 text-[11px] text-red-700" onClick={() => setAnular(f)}><Ban className="h-3.5 w-3.5" /> Anular</Button>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            </>
          ))}
        </ApiEstado>
      </div>
      <div className="flex shrink-0 items-center gap-2 border-t bg-muted/20 px-4 py-2 sm:px-5">
        <Lock className="h-3.5 w-3.5 text-muted-foreground" />
        <p className="text-[11px] text-muted-foreground">Facturas capturadas tal como las emitió el proveedor (sin IVA ni CFDI calculados aquí). Se anulan con motivo solo si no tienen pagos aplicados; nada se edita ni se borra.</p>
      </div>
      <MotivoDialog abierto={Boolean(anular)} onClose={() => setAnular(null)} busy={busy} onConfirmar={confirmarAnulacion} etiqueta="Anular factura"
        titulo={`Anular factura ${anular?.folio || ''}`} placeholder="Ej.: captura duplicada o importe equivocado"
        descripcion={`${money(anular?.amount)} de ${anular?.supplier_name || ''}. La anulación libera sus recepciones y queda registrada; no se puede deshacer.`} />
      <MotivoDialog abierto={Boolean(autorizar)} onClose={() => setAutorizar(null)} busy={busy} onConfirmar={confirmarAutorizacion} etiqueta="Autorizar excedente"
        titulo={`Autorizar el excedente de ${autorizar?.folio || ''}`} placeholder="Ej.: el proveedor cobró el flete acordado por teléfono"
        descripcion={`${autorizar?.excess_authorized
          ? `El excedente subió${autorizar?.excess ? ` a ${money(autorizar.excess)}` : ''} después de autorizarse${autorizar?.excess_pending ? `: autorizas los ${money(autorizar.excess_pending)} nuevos` : ''}.`
          : `${autorizar?.excess ? `${money(autorizar.excess)} de ` : ''}${money(autorizar?.amount)} excede lo recibido o la orden de compra.`}${autorizar?.autorizacion_posterior === 'pendiente' ? ' La factura ya está pagada por encima de lo autorizado: esta es su autorización posterior (no revierte ni cambia ningún pago).' : ''} Con tu autorización la factura se paga completa mientras su excedente no vuelvas a subir; el motivo queda en la bitácora y no se puede deshacer.${autorizar?.registrada_por_mi ? ' Registraste esta factura: «El excedente lo autoriza otra persona» está apagada en Configuración y tu autorización quedará escrita como excepción.' : ''}`} />
      <AmpararRecepcionesSheet factura={amparar} onClose={() => setAmparar(null)} />
      <DocumentosFacturaSheet factura={docs} puede={puede} onClose={() => setDocs(null)} />
    </div>
  );
}

function PagosProveedor({ puede, onRegistrar }) {
  const { search, setSearch, q } = useBusqueda();
  const [estado, setEstado] = useState('all');
  const [detalle, setDetalle] = useState(null);
  const [aplicar, setAplicar] = useState(null);
  const [reversar, setReversar] = useState(null);
  const { run, busy } = useComando();
  const params = new URLSearchParams();
  if (estado !== 'all') params.set('estado', estado);
  if (q) params.set('q', q);
  const pagos = useApiQuery(`/finanzas/cxp/pagos?${params}`);
  useAlCambiarFinanzas(pagos.reload);
  const confirmarReverso = async (motivo) => {
    const rev = await revisionProveedor(reversar.supplier_id).catch(() => null);
    if (rev === null) { toast.error('No se pudo consultar la cuenta del proveedor.'); return; }
    const res = await run(`/finanzas/cxp/pagos/${reversar.id}/reverso`, { expected_supplier_revision: rev, reason: motivo }, {
      exito: (r) => `${r.folio} reversado · ${r.facturas_restituidas} factura(s) restituida(s)`,
    });
    if (res.ok) setReversar(null);
  };
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b bg-card px-4 py-2.5 sm:px-5">
        <Buscador value={search} onChange={setSearch} placeholder="Buscar folio, proveedor o referencia…" label="Buscar pagos a proveedores" />
        <Select value={estado} onValueChange={setEstado}>
          <SelectTrigger className="h-8 w-[180px] text-xs" aria-label="Estado del pago a proveedor"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Todos los estados</SelectItem>
            {Object.entries(ESTADO_PAGO_PROV).map(([k, v]) => <SelectItem key={k} value={k}>{v.label}</SelectItem>)}
          </SelectContent>
        </Select>
        {puede?.cxp && <Button size="sm" className="h-8 gap-1.5" onClick={() => onRegistrar(null)}><Plus className="h-3.5 w-3.5" /> Registrar pago</Button>}
      </div>
      <div className="min-h-0 flex-1 overflow-auto">
        <ApiEstado query={pagos} loadingLabel="Cargando pagos a proveedores…">
          {(d) => (d.items.length === 0 ? <EmptyState icon={Wallet} title="Sin pagos a proveedores" description="Registra un pago desde aquí o desde una factura con saldo." /> : (
            <Table>
              <TableHeader className="sticky top-0 bg-card">
                <TableRow>
                  <TableHead className="text-xs">Folio</TableHead>
                  <TableHead className="text-xs">Fecha</TableHead>
                  <TableHead className="text-xs">Proveedor</TableHead>
                  <TableHead className="text-xs">Método</TableHead>
                  <TableHead className="text-xs">Estado</TableHead>
                  <TableHead className="text-right text-xs">Monto</TableHead>
                  <TableHead className="text-right text-xs">Anticipo</TableHead>
                  <TableHead className="text-right text-xs">Acciones</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {d.items.map((p) => (
                  <TableRow key={p.id} data-testid={`cxp-pago-${p.folio}`}>
                    <TableCell className="font-mono text-[11px]">{p.folio}</TableCell>
                    <TableCell className="text-[11px]">{p.paid_on}</TableCell>
                    <TableCell className="text-[12px] font-medium">{p.supplier_name}<span className="block text-[10px] font-normal text-muted-foreground">{p.facturas ? `Aplicado a ${p.facturas}` : 'Sin aplicación'}</span></TableCell>
                    <TableCell className="text-[11px]">{METODO_PAGO[p.method] || p.method}{p.reference && <span className="block text-[10px] text-muted-foreground">{p.reference}</span>}</TableCell>
                    <TableCell><Meta meta={ESTADO_PAGO_PROV[p.status]} /></TableCell>
                    <TableCell className="text-right font-mono text-[12px] tabular-nums">{money(p.amount)}</TableCell>
                    <TableCell className={cn('text-right font-mono text-[12px] tabular-nums', Number(p.unapplied) > 0 ? 'text-amber-700' : 'text-muted-foreground')}>{money(p.unapplied)}</TableCell>
                    <TableCell className="text-right">
                      <div className="flex justify-end gap-1">
                        <Button variant="ghost" size="sm" className="h-7 px-2 text-[11px]" onClick={() => setDetalle(p)} aria-label={`Ver ${p.folio}`}><Eye className="h-3.5 w-3.5" /></Button>
                        {puede?.cxp && Number(p.unapplied) > 0 && <Button variant="outline" size="sm" className="h-7 bg-card px-2 text-[11px]" onClick={() => setAplicar(p)}>Aplicar</Button>}
                        {puede?.reversar_cxp && p.status !== 'reversado' && <Button variant="ghost" size="sm" className="h-7 gap-1 px-2 text-[11px] text-red-700" onClick={() => setReversar(p)}><Undo2 className="h-3.5 w-3.5" /> Reversar</Button>}
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ))}
        </ApiEstado>
      </div>
      <DetallePagoProveedorSheet pago={detalle} onClose={() => setDetalle(null)} />
      <AplicarPagoProveedorSheet pago={aplicar} onClose={() => setAplicar(null)} />
      <MotivoDialog abierto={Boolean(reversar)} onClose={() => setReversar(null)} busy={busy} onConfirmar={confirmarReverso} etiqueta="Reversar pago"
        titulo={`Reversar pago ${reversar?.folio || ''}`} placeholder="Ej.: transferencia devuelta por el banco"
        descripcion={`${money(reversar?.amount)} a ${reversar?.supplier_name || ''}. El reverso restituye el saldo de las facturas a las que se aplicó; el pago no se borra ni se reversa dos veces.`} />
    </div>
  );
}

function Antiguedad({ onConfigurar }) {
  const q = useApiQuery('/finanzas/cxp/aging');
  useAlCambiarFinanzas(q.reload);
  const [abierto, setAbierto] = useState(null);
  return (
    <ApiEstado query={q} loadingLabel="Calculando antigüedad de cuentas por pagar…" onConfigurar={onConfigurar}>
      {(a) => {
        const n = a.tramos.length;
        const max = Math.max(1, ...a.tramos.map((t) => Number(t.monto)));
        return (
          <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-6">
            <p className="rounded-lg border bg-muted/30 px-3 py-2 text-[11px] text-muted-foreground">
              Corte {a.corte} (fecha del laboratorio) · tramos de finanzas.aging ({a.limites_dias.join(', ')} días) · saldo por pagar <span className="font-mono font-medium text-foreground">{money(a.total)}</span>.
            </p>
            <div className={cn('mt-4 grid gap-3', n <= 5 ? 'lg:grid-cols-5' : 'lg:grid-cols-4')}>
              {a.tramos.map((t) => {
                const tone = toneTramo(t.indice, n);
                return (
                  <div key={t.indice} className="rounded-xl border bg-card p-4" data-testid={`cxp-tramo-${t.indice}`}>
                    <div className="flex items-center gap-2"><span className={cn('h-2.5 w-2.5 rounded-full', toneDot(tone))} /><p className="text-[13px] font-semibold">{t.etiqueta}</p></div>
                    <p className="text-[10px] text-muted-foreground">{t.rango}</p>
                    <div className="mt-3 h-2 overflow-hidden rounded-full bg-muted"><div className={cn('h-full rounded-full', TONE_BAR[tone])} style={{ width: `${Math.round((Number(t.monto) / max) * 100)}%` }} /></div>
                    <p className="mt-2 font-mono text-lg font-bold tabular-nums">{money(t.monto)}</p>
                    <p className="text-[11px] text-muted-foreground">{t.facturas} factura(s) · {t.proveedores} proveedor(es)</p>
                  </div>
                );
              })}
            </div>
            <div className="mt-4 overflow-hidden rounded-xl border bg-card">
              <div className="flex items-center gap-2 border-b bg-muted/30 px-4 py-2.5"><Hourglass className="h-4 w-4 text-primary" /><h2 className="text-sm font-semibold">Antigüedad por proveedor y tramo</h2></div>
              {a.proveedores.length === 0 ? <EmptyState title="Sin saldos por pagar" description="No hay facturas de proveedor con saldo a la fecha del laboratorio." /> : (
                <div className="overflow-x-auto">
                  <table className="w-full text-[12px]" data-testid="cxp-aging-proveedores">
                    <thead className="bg-muted/20 text-[10px] uppercase tracking-wide text-muted-foreground">
                      <tr>
                        <th className="px-3 py-2 text-left font-medium">Proveedor</th>
                        {a.tramos.map((t) => <th key={t.indice} className="px-3 py-2 text-right font-medium">{t.etiqueta}</th>)}
                        <th className="px-3 py-2 text-right font-medium">Vencido</th>
                        <th className="px-3 py-2 text-right font-medium">Total</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {a.proveedores.map((p) => (
                        <Fragment key={p.supplier_id}>
                          <tr className="cursor-pointer hover:bg-muted/30" onClick={() => setAbierto(abierto === p.supplier_id ? null : p.supplier_id)}>
                            <td className="px-3 py-2"><span className="inline-flex items-center gap-1.5 font-medium"><ChevronRight className={cn('h-3 w-3 transition-transform', abierto === p.supplier_id && 'rotate-90')} />{p.name}</span><span className="ms-5 block font-mono text-[10px] text-muted-foreground">{p.code}</span></td>
                            {p.por_tramo.map((m, i) => <td key={i} className={cn('px-3 py-2 text-right font-mono tabular-nums', Number(m) > 0 ? (i > 0 ? 'text-red-700' : '') : 'text-muted-foreground')}>{Number(m) > 0 ? money(m) : '—'}</td>)}
                            <td className="px-3 py-2 text-right font-mono tabular-nums text-red-700">{Number(p.vencido) > 0 ? money(p.vencido) : '—'}</td>
                            <td className="px-3 py-2 text-right font-mono font-semibold tabular-nums">{money(p.total)}</td>
                          </tr>
                          {abierto === p.supplier_id && (
                            <tr className="bg-muted/10"><td colSpan={n + 3} className="px-6 py-2">
                              {p.facturas.map((f) => <p key={f.id} className="font-mono text-[11px] text-muted-foreground">{f.folio} ({f.supplier_folio}) · vence {f.due_date} · {f.dias > 0 ? `${f.dias} d vencida` : 'corriente'} · <span className="text-foreground">{money(f.balance)}</span></p>)}
                            </td></tr>
                          )}
                        </Fragment>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        );
      }}
    </ApiEstado>
  );
}

// ── Vista ──────────────────────────────────────────────────────────────────────────────────────────────────────────
const ComprasCxP = ({ puede = {}, hoy, onConfigurar, onNavigateModule, canNavigate }) => {
  const [sub, setSub] = useState('facturas');
  const [facturar, setFacturar] = useState(null);
  const [registrarFactura, setRegistrarFactura] = useState(false);
  const [pagar, setPagar] = useState(null);
  const [registrarPago, setRegistrarPago] = useState(false);
  return (
    <div className="flex min-h-0 flex-1 flex-col" data-testid="fin-compras-cxp">
      <Indicadores onSub={setSub} />
      <div className="flex shrink-0 flex-wrap items-center gap-1 border-b bg-card px-3 py-1.5 sm:px-5">
        <div className="flex flex-wrap items-center gap-1" role="tablist" aria-label="Secciones de compras y cuentas por pagar">
          {SUBTABS.map((t) => (
            <button key={t.id} type="button" role="tab" aria-selected={sub === t.id} onClick={() => setSub(t.id)}
              className={cn('flex h-8 items-center gap-1.5 rounded-md px-2.5 text-[12px] font-medium', sub === t.id ? 'bg-accent text-primary' : 'text-muted-foreground hover:text-foreground')}>
              <t.icon className="h-3.5 w-3.5" />{t.label}
            </button>
          ))}
        </div>
        <div className="ms-auto flex items-center gap-2">
          {puede.cxp && <Button variant="outline" size="sm" className="h-8 gap-1.5 bg-card text-xs" onClick={() => { setFacturar(null); setRegistrarFactura(true); }}><FileText className="h-3.5 w-3.5" /> Registrar factura</Button>}
          {puede.cxp && <Button size="sm" className="h-8 gap-1.5 text-xs" onClick={() => { setPagar(null); setRegistrarPago(true); }}><Plus className="h-3.5 w-3.5" /> Pago a proveedor</Button>}
          {!puede.cxp && <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground"><Lock className="h-3.5 w-3.5" /> Solo lectura (requiere finanzas.cxp)</span>}
        </div>
      </div>
      {sub === 'compras' && <Compras puede={puede} onFacturar={(o) => { setFacturar(o); setRegistrarFactura(true); }} onNavigateModule={onNavigateModule} canNavigate={canNavigate} />}
      {sub === 'facturas' && <Facturas puede={puede} onPagar={(f) => { setPagar(f); setRegistrarPago(true); }} />}
      {sub === 'pagos' && <PagosProveedor puede={puede} onRegistrar={() => { setPagar(null); setRegistrarPago(true); }} />}
      {sub === 'antiguedad' && <Antiguedad onConfigurar={onConfigurar} />}
      <RegistrarFacturaSheet open={registrarFactura} ocInicial={facturar} hoy={hoy} onClose={() => { setRegistrarFactura(false); setFacturar(null); }} />
      <RegistrarPagoProveedorSheet open={registrarPago} inicial={pagar} hoy={hoy} onClose={() => { setRegistrarPago(false); setPagar(null); }} />
    </div>
  );
};

export default ComprasCxP;
