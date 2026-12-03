import { useCallback, useEffect, useState } from 'react';
import { Search, RotateCcw, ShoppingCart, Scale, ChevronRight, Plus, Loader2, CheckCircle2, XCircle, Undo2, FileText, Check } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle,
} from '@/components/ui/sheet';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { Separator } from '@/components/ui/separator';
import { cn } from '@/lib/utils';
import { PURCHASE_STAGES, STAGE_ORDER, REQUEST_STATUS, fmtQty, fmtMoney, fmtDate, fmtDateTime, isQty } from './meta';
import { toneBadge, Field } from './shared';
import { QueryState, Vacio, CampoSelect, CampoTexto, CampoNota, MotivoDialog } from './ui';
import { useDebounced, useInvCommand, useInvQuery, usePermisos } from './useInventario';
import OrdenesCompra from './OrdenesCompra';
import CostosReferencia from './CostoReferencia';
import Reorden from './Reorden';
import Proveedores from './Proveedores';

// AUD-33: con «aprobador distinto», no aprueba quien pidió la solicitud ni quien eligió la cotización.
const reglas = (s) => (s
  ? `${s.requiere_aprobacion ? 'La selección de cotización requiere aprobación' : 'Seleccionar una cotización aprueba la solicitud'}${s.aprobador_distinto ? ' (aprueba alguien distinto de quien solicitó y de quien eligió la cotización)' : ''} · tolerancia de recepción ${s.tolerancia_recepcion_pct} %.`
  : 'Configuración pendiente: sin ella no se puede seleccionar cotización ni aprobar.');
// AUD-33: por qué quien consulta no aprueba esta solicitud (lo calcula el servidor: approval_blocked).
const BLOQUEO_APROBACION = {
  eligio_cotizacion: 'Elegiste la cotización: con «aprobador distinto», la aprueba otra persona con «Aprobar compras», así el precio que se compromete lo ven dos personas.',
  solicitante: 'Pediste esta solicitud: con «aprobador distinto», la aprueba otra persona con «Aprobar compras».',
};

// Opciones de los formularios de Compras (AUD-21): las lee quien entra a Compras, también «Pagos y costos» sin inventario.leer.
const CATALOGOS_COMPRAS = '/inventario/compras/catalogos';

function NuevaSolicitud({ open, onOpenChange, onCreada }) {
  const catalogos = useInvQuery(open ? CATALOGOS_COMPRAS : null);
  const cat = catalogos.data;
  const [sku, setSku] = useState('');
  const [warehouse, setWarehouse] = useState('');
  const [cantidad, setCantidad] = useState('');
  const [motivo, setMotivo] = useState('');
  const { run, busy } = useInvCommand();
  useEffect(() => { if (open) { setSku(''); setCantidad(''); setMotivo(''); } }, [open]);
  useEffect(() => { if (cat && !warehouse) setWarehouse(cat.default_warehouse_id ?? ''); }, [cat, warehouse]);
  const articulo = (cat?.articulos ?? []).find((a) => a.id === sku);
  const enviar = async () => {
    const r = await run('/inventario/compras/solicitudes', { sku_id: sku, warehouse_id: warehouse, quantity: cantidad.trim(), reason: motivo.trim() || null },
      { success: (x) => `${x.folio} creada` });
    if (r) { onOpenChange(false); onCreada(r.request_id); }
  };
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-md">
        <SheetHeader>
          <SheetTitle className="text-base">Nueva solicitud de compra</SheetTitle>
          <SheetDescription className="text-xs">Después, quien tiene el permiso de costos registra las cotizaciones de proveedores (con su precio); quien ve los precios (costos o aprobar compras) elige una y, según la configuración, se aprueba antes de generar la OC.</SheetDescription>
        </SheetHeader>
        <div className="grid gap-3 px-4 py-4">
          <CampoSelect label="Artículo" value={sku} onChange={setSku} testId="inv-sol-sku"
            options={(cat?.articulos ?? []).filter((a) => a.active).map((a) => ({ value: a.id, label: `${a.code} · ${a.name}` }))} />
          <CampoSelect label="Almacén destino" value={warehouse} onChange={setWarehouse} options={(cat?.almacenes ?? []).filter((w) => w.active).map((w) => ({ value: w.id, label: w.name }))} />
          <CampoTexto label={`Cantidad${articulo ? ` (${articulo.unit})` : ''}`} value={cantidad} onChange={setCantidad} placeholder="0"
            hint={articulo?.purchase_unit ? `Presentación de compra: ${articulo.purchase_unit} = ${fmtQty(articulo.purchase_factor)} ${articulo.unit}` : undefined} data-testid="inv-sol-cantidad" />
          <CampoNota label="Motivo" value={motivo} onChange={setMotivo} placeholder="Reposición, proyecto, faltante…" />
        </div>
        <SheetFooter className="px-4 pb-6">
          <Button className="gap-1.5" disabled={!sku || !warehouse || !isQty(cantidad) || busy} onClick={enviar} data-testid="inv-sol-crear">
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />} Crear solicitud
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}

function CotizacionDialog({ solicitud, onOpenChange }) {
  const open = !!solicitud;
  const catalogos = useInvQuery(open ? CATALOGOS_COMPRAS : null);
  const [supplier, setSupplier] = useState('');
  const [costo, setCosto] = useState('');
  const [plazo, setPlazo] = useState('');
  const [vigencia, setVigencia] = useState('');
  const [nota, setNota] = useState('');
  const { run, busy } = useInvCommand();
  useEffect(() => { if (open) { setSupplier(''); setCosto(''); setPlazo(''); setVigencia(''); setNota(''); } }, [open]);
  const yaCotizaron = new Set((solicitud?.quotes ?? []).map((q) => q.supplier_id));
  const enviar = async () => {
    const r = await run(`/inventario/compras/solicitudes/${solicitud.id}/cotizaciones`, {
      expected_revision: solicitud.revision, supplier_id: supplier, unit_cost: costo.trim(), lead_time_days: plazo === '' ? null : Number(plazo),
      valid_until: vigencia || null, note: nota.trim() || null,
    }, { success: () => `Cotización registrada en ${solicitud.folio}` });
    if (r) onOpenChange(false);
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="text-base">Registrar cotización · {solicitud?.folio}</DialogTitle>
          <DialogDescription className="text-xs">{solicitud?.sku_name} · {fmtQty(solicitud?.quantity, solicitud?.unit)}. Costo unitario por {solicitud?.unit} en MXN.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <CampoSelect label="Proveedor" value={supplier} onChange={setSupplier} testId="inv-cot-proveedor"
            options={(catalogos.data?.proveedores ?? []).filter((p) => p.active).map((p) => ({ value: p.id, label: `${p.code} · ${p.name}`, disabled: yaCotizaron.has(p.id) }))} />
          <div className="grid grid-cols-2 gap-3">
            <CampoTexto label="Costo unitario" value={costo} onChange={setCosto} placeholder="0.00" data-testid="inv-cot-costo" />
            <CampoTexto label="Plazo (días)" value={plazo} onChange={setPlazo} placeholder="7" />
          </div>
          <CampoTexto label="Vigente hasta" type="date" value={vigencia} onChange={setVigencia} />
          <CampoNota value={nota} onChange={setNota} placeholder="Condiciones, presentación…" />
        </div>
        <DialogFooter>
          <Button variant="outline" size="sm" onClick={() => onOpenChange(false)}>Cancelar</Button>
          <Button size="sm" disabled={!supplier || !isQty(costo, { positive: false }) || (plazo !== '' && !/^\d{1,3}$/.test(plazo)) || busy} onClick={enviar} data-testid="inv-cot-guardar">
            {busy && <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />} Registrar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// AUD-03: los precios de las cotizaciones llegan solo a quien tiene el permiso de costos (`prices_visible`); sin él, la tabla
// muestra proveedor, plazo y vigencia, en el orden en que se registraron. AUD-21: también los ve quien aprueba compras, y la
// cotización la eligen ellos (costos o aprobar compras), no Almacén; el diálogo de aprobación muestra el precio y el total.
const SolicitudDetalle = ({ s, settings, preciosVisibles, onVerOC }) => {
  const permisos = usePermisos();
  const eligeCotizacion = permisos.costos || permisos.aprobarCompras;
  const elegida = s.quotes.find((q) => q.selected) ?? null;
  const [cotizar, setCotizar] = useState(false);
  const [dialogo, setDialogo] = useState(null); // aprobar | rechazar | devolver | cancelar
  const { run, busy } = useInvCommand();
  const terminal = ['rechazada', 'cancelada'].includes(s.stage);
  const currentIdx = STAGE_ORDER.indexOf(s.stage);
  const seleccionar = (q) => run(`/inventario/compras/solicitudes/${s.id}/seleccion`, { expected_revision: s.revision, quote_id: q.id },
    { success: (x) => `${x.folio}: ${REQUEST_STATUS[x.status]?.label}` });
  const generarOC = async () => {
    const r = await run('/inventario/compras/ordenes', { request_ids: [s.id] }, { success: (x) => `${x.folio} creada en borrador desde ${s.folio}` });
    if (r) onVerOC(r.purchase_order_id);
  };
  const decidir = async (motivo) => {
    const r = dialogo === 'cancelar'
      ? await run(`/inventario/compras/solicitudes/${s.id}/cancelacion`, { expected_revision: s.revision, reason: motivo }, { success: (x) => `${x.folio} cancelada` })
      : await run(`/inventario/compras/solicitudes/${s.id}/decision`, { expected_revision: s.revision, decision: dialogo, note: motivo }, { success: (x) => `${x.folio}: ${REQUEST_STATUS[x.status]?.label}` });
    if (r) setDialogo(null);
    return !!r;
  };
  return (
    <div className="flex h-full min-h-0 w-full flex-col">
      <div className="shrink-0 border-b bg-card px-4 py-3 sm:px-5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-base font-bold text-foreground">{s.folio}</span>
          <span className={cn('rounded-full border px-1.5 py-0.5 text-[10px] font-medium', toneBadge(REQUEST_STATUS[s.status]?.tone))}>{REQUEST_STATUS[s.status]?.label}</span>
          {s.po_folio && <button className="font-mono text-xs text-primary hover:underline" onClick={() => onVerOC(s.purchase_order_id)}>· {s.po_folio}</button>}
        </div>
        <p className="mt-0.5 text-xs text-muted-foreground">{s.sku_name} · {fmtQty(s.quantity, s.unit)} → {s.warehouse_code}</p>
        <div className="mt-3 flex items-stretch gap-1.5">
          {STAGE_ORDER.map((st, i) => {
            const meta = PURCHASE_STAGES[st];
            const done = !terminal && i < currentIdx;
            const current = !terminal && i === currentIdx;
            return (
              <div key={st} className="flex flex-1 items-stretch gap-1.5">
                <div className={cn('flex flex-1 flex-col rounded-lg border px-2.5 py-1.5', current ? 'border-primary bg-primary/5' : done ? 'border-emerald-200 bg-emerald-50' : 'border-border bg-muted/40')}>
                  <span className={cn('text-[10px] font-semibold uppercase tracking-wide', current ? 'text-primary' : done ? 'text-emerald-700' : 'text-muted-foreground')}>{meta.label}</span>
                </div>
                {i < STAGE_ORDER.length - 1 && <ChevronRight className="my-auto h-3.5 w-3.5 shrink-0 text-muted-foreground" />}
              </div>
            );
          })}
        </div>
        {terminal && <p className="mt-2 text-[11px] text-red-700">Solicitud {REQUEST_STATUS[s.status]?.label.toLowerCase()}{s.decision_note ? `: ${s.decision_note}` : ''}</p>}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-5">
        <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-xs sm:grid-cols-3">
          <Field label="Solicitante" value={s.requested_by} />
          <Field label="Fecha" value={fmtDateTime(s.created_at)} />
          <Field label="Origen" value={s.origin === 'reorden' ? 'Sugerida por reorden' : 'Manual'} />
          <Field label="Cantidad" value={fmtQty(s.quantity, s.unit)} />
          {s.selected_by && <Field label="Cotización elegida por" value={s.selected_by} />}
          {s.decided_by && <Field label="Decisión" value={`${s.decided_by} · ${fmtDateTime(s.decided_at)}`} />}
          {s.decision_note && !terminal && <Field label="Nota" value={s.decision_note} />}
        </dl>
        {s.reason && <p className="mt-2 text-[11px] text-muted-foreground">Motivo: {s.reason}</p>}
        <Separator className="my-4" />
        <div className="flex items-center gap-2">
          <Scale className="h-4 w-4 text-primary" />
          <h3 className="text-sm font-semibold">Cotizaciones y comparación</h3>
          {s.status === 'abierta' && permisos.costos && (
            <Button size="sm" variant="outline" className="ml-auto h-7 gap-1.5 text-[11px]" onClick={() => setCotizar(true)} data-testid="inv-cot-nueva"><Plus className="h-3 w-3" /> Cotización</Button>
          )}
        </div>
        <p className="mt-0.5 text-[11px] text-muted-foreground" data-testid="inv-cot-precios-nota">
          {preciosVisibles ? 'Ordenadas por costo unitario. El total es costo × cantidad solicitada.'
            : 'Los precios de compra solo los ve quien tiene el permiso de costos («Pagos y costos») o el de aprobar compras, y es quien elige la cotización; las cotizaciones las registra quien tiene el permiso de costos.'}
        </p>
        <div className="mt-3 overflow-x-auto rounded-lg border">
          <table className="w-full text-xs">
            <thead className="bg-muted/40 text-[10px] uppercase tracking-wide text-muted-foreground">
              <tr>
                <th className="px-3 py-2 text-left font-medium">Proveedor</th>
                {preciosVisibles && <th className="px-3 py-2 text-right font-medium">Costo unit.</th>}
                {preciosVisibles && <th className="px-3 py-2 text-right font-medium">Total</th>}
                <th className="px-3 py-2 text-left font-medium">Plazo</th>
                <th className="px-3 py-2 text-left font-medium">Vigencia</th>
                <th className="px-3 py-2 text-left font-medium">Nota</th>
                <th className="px-3 py-2" />
              </tr>
            </thead>
            <tbody className="divide-y">
              {s.quotes.length === 0 && <tr><td colSpan={preciosVisibles ? 7 : 5} className="px-3 py-3 text-[11px] text-muted-foreground">Sin cotizaciones registradas.</td></tr>}
              {s.quotes.map((q) => (
                <tr key={q.id} className={cn(q.selected && 'bg-emerald-50/60')} data-testid="inv-cot-fila">
                  <td className="px-3 py-2 font-medium text-foreground">{q.supplier}</td>
                  {preciosVisibles && <td className="px-3 py-2 text-right font-mono tabular-nums">{fmtMoney(q.unit_cost)}</td>}
                  {preciosVisibles && <td className="px-3 py-2 text-right font-mono tabular-nums">{fmtMoney(q.total)}</td>}
                  <td className="px-3 py-2 text-foreground/80">{q.lead_time_days === null ? '—' : `${q.lead_time_days} día(s)`}</td>
                  <td className="px-3 py-2 text-foreground/80">{fmtDate(q.valid_until)}</td>
                  <td className="px-3 py-2 text-muted-foreground">{q.note ?? ''}</td>
                  <td className="px-3 py-2 text-right">
                    {q.selected ? <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-700"><Check className="h-3 w-3" /> Seleccionada</span>
                      : s.status === 'abierta' && eligeCotizacion && settings ? (
                        <Button size="sm" variant="outline" className="h-6 px-2 text-[10px]" disabled={busy} onClick={() => seleccionar(q)} data-testid="inv-cot-seleccionar">Seleccionar</Button>
                      ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="mt-4 rounded-lg border bg-muted/30 p-3">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Reglas vigentes</p>
          <p className="mt-1 text-xs text-foreground/80">{reglas(settings)}</p>
        </div>
      </div>

      <div className="shrink-0 border-t bg-card px-4 py-3 sm:px-5">
        <div className="flex flex-wrap items-center gap-2">
          {s.status === 'en_aprobacion' && !permisos.aprobarCompras && (
            <span className="text-[11px] text-amber-700" data-testid="inv-sol-espera-aprobacion">Pendiente de quien tenga el permiso «Aprobar compras».</span>
          )}
          {s.status === 'en_aprobacion' && permisos.aprobarCompras && (
            <>
              <Button size="sm" className="gap-1.5" disabled={Boolean(s.approval_blocked)} title={BLOQUEO_APROBACION[s.approval_blocked]}
                onClick={() => setDialogo('aprobar')} data-testid="inv-sol-aprobar"><CheckCircle2 className="h-3.5 w-3.5" /> Aprobar</Button>
              <Button size="sm" variant="outline" className="gap-1.5" onClick={() => setDialogo('devolver')}><Undo2 className="h-3.5 w-3.5" /> Devolver</Button>
              <Button size="sm" variant="ghost" className="gap-1.5 text-red-700" onClick={() => setDialogo('rechazar')}><XCircle className="h-3.5 w-3.5" /> Rechazar</Button>
            </>
          )}
          {s.status === 'aprobada' && permisos.comprar && (
            <Button size="sm" className="gap-1.5" disabled={busy} onClick={generarOC} data-testid="inv-sol-generar-oc"><FileText className="h-3.5 w-3.5" /> Generar OC</Button>
          )}
          {['abierta', 'en_aprobacion', 'aprobada'].includes(s.status) && permisos.comprar && (
            <Button size="sm" variant="ghost" className="gap-1.5 text-red-700" onClick={() => setDialogo('cancelar')}><XCircle className="h-3.5 w-3.5" /> Cancelar solicitud</Button>
          )}
          <span className="ml-auto text-[11px] text-muted-foreground" data-testid="inv-sol-precios-visibilidad">
            {!preciosVisibles ? 'Precios ocultos: requieren el permiso de costos o el de aprobar compras'
              : permisos.costos ? 'Precios visibles por el permiso de costos' : 'Precios visibles por el permiso de aprobar compras'}
          </span>
        </div>
        {s.status === 'en_aprobacion' && permisos.aprobarCompras && s.approval_blocked && (
          <p className="mt-2 rounded-md border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[11px] text-amber-800" data-testid="inv-sol-aprobar-bloqueado">
            {BLOQUEO_APROBACION[s.approval_blocked] ?? 'Con «aprobador distinto», la aprueba otra persona con «Aprobar compras».'}
          </p>
        )}
      </div>
      <CotizacionDialog solicitud={cotizar ? s : null} onOpenChange={(o) => !o && setCotizar(false)} />
      <MotivoDialog open={!!dialogo} onOpenChange={(o) => !o && setDialogo(null)} busy={busy} destructive={['rechazar', 'cancelar'].includes(dialogo)}
        title={{ aprobar: `Aprobar ${s.folio}`, rechazar: `Rechazar ${s.folio}`, devolver: `Devolver ${s.folio} a cotización`, cancelar: `Cancelar ${s.folio}` }[dialogo] ?? ''}
        label={dialogo === 'cancelar' ? 'Motivo' : 'Nota de la decisión'}
        confirmLabel={{ aprobar: 'Aprobar', rechazar: 'Rechazar', devolver: 'Devolver', cancelar: 'Cancelar solicitud' }[dialogo] ?? 'Confirmar'}
        description={dialogo === 'devolver' ? 'La solicitud vuelve a «abierta» y se borra la selección de cotización.' : undefined}
        onConfirm={decidir}>
        {dialogo === 'aprobar' && elegida && (
          <p className="rounded-md border bg-muted/30 px-2.5 py-1.5 text-[11px]" data-testid="inv-sol-aprobar-total">
            Cotización seleccionada: {elegida.supplier}
            {preciosVisibles ? ` · ${fmtMoney(elegida.unit_cost)} por ${s.unit} · total ${fmtMoney(elegida.total)}` : ''}
          </p>
        )}
      </MotivoDialog>
    </div>
  );
};

function Solicitudes({ onVerOC }) {
  const permisos = usePermisos();
  const [search, setSearch] = useState('');
  const [stage, setStage] = useState('all');
  const [selectedId, setSelectedId] = useState(null);
  const [nueva, setNueva] = useState(false);
  const q = useDebounced(search.trim());
  const params = new URLSearchParams();
  if (q) params.set('q', q);
  if (stage !== 'all') params.set('etapa', stage);
  const query = useInvQuery(`/inventario/compras/solicitudes?${params}`);
  const hasFilters = search.trim() !== '' || stage !== 'all';
  const clear = () => { setSearch(''); setStage('all'); };
  const items = query.data?.items ?? [];
  const selected = items.find((c) => c.id === selectedId) || items[0] || null;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b bg-card px-4 py-2.5 sm:px-5">
        <div className="relative min-w-[180px] flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar solicitud, artículo, OC o solicitante…" className="h-8 pl-8 text-xs" />
        </div>
        <Select value={stage} onValueChange={setStage}>
          <SelectTrigger aria-label="Filtrar por etapa" className="h-8 w-[170px] text-xs"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Todas las etapas</SelectItem>
            {[...STAGE_ORDER, 'rechazada', 'cancelada'].map((st) => <SelectItem key={st} value={st}>{PURCHASE_STAGES[st].label}</SelectItem>)}
          </SelectContent>
        </Select>
        {hasFilters && <Button variant="ghost" size="sm" className="h-8 gap-1.5 px-2 text-xs text-muted-foreground" onClick={clear}><RotateCcw className="h-3 w-3" /> Quitar filtros</Button>}
        {permisos.comprar && <Button size="sm" className="h-8 gap-1.5" onClick={() => setNueva(true)} data-testid="inv-sol-nueva"><Plus className="h-3.5 w-3.5" /> Nueva solicitud</Button>}
      </div>
      <div className="flex shrink-0 items-center gap-2 border-b bg-muted/20 px-4 py-2 sm:px-5">
        <Scale className="h-3.5 w-3.5 text-muted-foreground" />
        <p className="text-[11px] text-muted-foreground">Flujo: solicitud → cotización → comparación → aprobación → orden de compra → recepción. {query.data ? reglas(query.data.settings) : ''}</p>
      </div>
      <QueryState query={query} restrictedTitle="Acceso restringido a compras" restrictedText="Los costos y proveedores no se muestran a perfiles sin permiso de compras o «Pagos y costos».">
        {() => (items.length === 0 ? (
          <Vacio icon={ShoppingCart} title={hasFilters ? 'Ninguna solicitud coincide con los filtros' : 'Sin solicitudes de compra'}
            description="Crea una solicitud o usa «Sugerir compra» en Reorden."
            action={hasFilters ? <Button variant="outline" size="sm" className="mt-4 gap-1.5 bg-card" onClick={clear}><RotateCcw className="h-3.5 w-3.5" /> Quitar filtros</Button> : null} />
        ) : (
          <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
            <div className="shrink-0 border-b bg-muted/20 p-2 lg:hidden">
              <Select value={selected?.id ?? ''} onValueChange={setSelectedId}>
                <SelectTrigger aria-label="Solicitud de compra seleccionada" className="h-8 text-xs"><SelectValue /></SelectTrigger>
                <SelectContent>{items.map((c) => <SelectItem key={c.id} value={c.id}>{c.folio} · {c.sku_code} · {PURCHASE_STAGES[c.stage]?.label}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="hidden min-h-0 w-96 flex-col gap-2 overflow-y-auto border-r bg-muted/20 p-3 lg:flex">
              {items.map((c) => {
                const meta = PURCHASE_STAGES[c.stage];
                const active = selected?.id === c.id;
                return (
                  <button key={c.id} onClick={() => setSelectedId(c.id)} data-testid="inv-sol-item"
                    className={cn('w-full rounded-lg border bg-card p-3 text-left transition-colors', active ? 'border-primary ring-1 ring-primary/30' : 'border-border hover:border-primary/40')}>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-semibold text-foreground">{c.folio}</span>
                      <span className={cn('rounded-full border px-1.5 py-0.5 text-[10px] font-medium', toneBadge(meta.tone))}>{meta.label}</span>
                    </div>
                    <p className="mt-1.5 line-clamp-1 text-[13px] font-medium text-foreground">{c.sku_name}</p>
                    <p className="mt-0.5 text-[11px] text-muted-foreground">{fmtQty(c.quantity, c.unit)} · solicitado por {c.requested_by}</p>
                    {c.po_folio && <p className="mt-1 font-mono text-[10px] text-primary">{c.po_folio}</p>}
                  </button>
                );
              })}
            </div>
            <div className="flex min-h-0 flex-1">
              {selected && <SolicitudDetalle key={selected.id} s={selected} settings={query.data.settings} preciosVisibles={Boolean(query.data.prices_visible)} onVerOC={onVerOC} />}
            </div>
          </div>
        ))}
      </QueryState>
      <NuevaSolicitud open={nueva} onOpenChange={setNueva} onCreada={setSelectedId} />
    </div>
  );
}

// AUD-35: «Costos de referencia» es la vista de Compras donde quien tiene el permiso de costos captura la referencia de cada
// artículo; así «Pagos y costos», que solo ve Compras, no necesita el catálogo de Inventarios.
const Compras = ({ sub, onSub, onSelectSku, onNavigate, puedeIr, conCompras = true }) => {
  const permisos = usePermisos();
  const [propia, setPropia] = useState('solicitudes');
  const vista = sub ?? propia;
  const setVista = useCallback((v) => { setPropia(v); onSub?.(v); }, [onSub]);
  const [abrirOC, setAbrirOC] = useState(null);
  const verOC = useCallback((id) => { setAbrirOC(id); setVista('ordenes'); }, [setVista]);
  const limpiar = useCallback(() => setAbrirOC(null), []);
  // Por reordenar y Proveedores (antes pestañas del módulo) solo con consulta de inventario; el testid conserva el de la pestaña.
  // `conCompras`: la sesión puede abrir Compras (comprar, costos o aprobar compras). Quien solo consulta el inventario entra por Por
  // reordenar y Proveedores, que antes eran pestañas suyas, sin ver solicitudes ni órdenes de compra.
  const vistas = [...(conCompras ? [['solicitudes', 'Solicitudes y cotizaciones', 'inv-compras-solicitudes'], ['ordenes', 'Órdenes de compra', 'inv-compras-ordenes']] : []),
    ...(permisos.leer ? [['reorden', 'Por reordenar', 'inv-tab-reorden'], ['proveedores', 'Proveedores', 'inv-tab-proveedores']] : []),
    ...(permisos.costos ? [['costos', 'Costos de referencia', 'inv-compras-costos']] : [])];
  const actual = vistas.some(([id]) => id === vista) ? vista : vistas[0]?.[0];
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div role="group" aria-label="Vistas de Compras" className="flex shrink-0 items-center gap-1 overflow-x-auto border-b bg-muted/30 px-4 py-1.5 sm:px-5">
        {vistas.map(([id, label, testId]) => (
          <button key={id} onClick={() => setVista(id)} data-testid={testId} aria-pressed={actual === id}
            className={cn('shrink-0 rounded-md px-2.5 py-1 text-[12px] font-medium', actual === id ? 'bg-card text-primary shadow-sm' : 'text-muted-foreground hover:text-foreground')}>{label}</button>
        ))}
      </div>
      {actual === 'solicitudes' && <Solicitudes onVerOC={verOC} />}
      {actual === 'ordenes' && <OrdenesCompra abrirId={abrirOC} onAbierto={limpiar} />}
      {actual === 'reorden' && <Reorden onSelectSku={onSelectSku} onNavigate={(k) => (k === 'compras' ? (conCompras && setVista('solicitudes')) : onNavigate?.(k))} puedeIr={puedeIr} />}
      {actual === 'proveedores' && <Proveedores />}
      {actual === 'costos' && <CostosReferencia />}
    </div>
  );
};

export default Compras;
