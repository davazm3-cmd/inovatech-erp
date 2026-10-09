import { useState } from 'react';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { Separator } from '@/components/ui/separator';
import { Button } from '@/components/ui/button';
import {
  Package,
  Coins,
  TrendingDown,
  Users,
  Building2,
  AlertTriangle,
  CalendarClock,
  ShieldAlert,
  Lock,
  FileText,
  ShieldCheck,
  MapPin,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { HOLD_KINDS, fmtQty, fmtMoney, fmtSigned, fmtDateTime, fmtVence } from './meta';
import { StateBadge, MovementBadge, Field, SkuPhoto, toneBadge, Pill } from './shared';
import { QueryState, MotivoDialog, CampoSelect } from './ui';
import { useInvCommand, useInvQuery, usePermisos } from './useInventario';

const SectionTitle = ({ icon: Icon, title, action }) => (
  <div className="mt-5 mb-2 flex items-center gap-1.5">
    <Icon className="h-3.5 w-3.5 text-muted-foreground" />
    <h4 className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{title}</h4>
    <Separator className="ml-2 flex-1" />
    {action}
  </div>
);

const ALERTA = {
  caducado: { tone: 'red', icon: CalendarClock },
  cuarentena: { tone: 'amber', icon: ShieldAlert },
  bloqueado: { tone: 'slate', icon: Lock },
  danado: { tone: 'orange', icon: AlertTriangle },
  por_caducar: { tone: 'amber', icon: CalendarClock },
  sin_cuantificar: { tone: 'orange', icon: AlertTriangle },
  // AUD-36: lote sin costo con el método vigente (no vale $0); el aviso lo da el servidor solo a quien ve costos.
  sin_costo: { tone: 'amber', icon: Coins },
};

// Origen legible del movimiento (documento de negocio).
export function origenTexto(m) {
  const o = m.origin || {};
  if (o.transfer) return `${o.transfer.folio} · ${o.transfer.direction === 'salida' ? `hacia ${o.transfer.counterpart_code}` : `desde ${o.transfer.counterpart_code}`}${o.transfer.purpose === 'apertura_unidad' ? ' · apertura de unidad' : ''}`;
  if (o.count) return `${o.count.folio} · línea ${o.count.line}`;
  if (o.loss) return `${o.loss.folio} · ${o.loss.reason_label}${o.unit ? ` · ${o.unit.code}` : ''}`;
  if (o.purchase_order) return `${o.purchase_order.folio} · ${o.purchase_order.supplier}`;
  if (o.reception) return `Recepción · ${o.reception.reference}`;
  if (o.initial_load) return `${o.initial_load.folio} · carga inicial · ${o.initial_load.reference}`;
  if (o.correction) return `${o.correction.folio} · corrección: ${o.correction.reason}`;
  if (o.order) return `${o.order.folio}${o.unit ? ` · ${o.unit.code}` : ''}${o.station ? ` · ${o.station}` : ''}${o.staff ? ` · ${o.staff}` : ''}`;
  return m.reason || '—';
}

const LoteDetalle = ({ lotId, open, onOpenChange, onSelectSku }) => {
  const query = useInvQuery(lotId ? `/inventario/lotes/${lotId}` : null);
  const catalogos = useInvQuery(lotId ? '/inventario/catalogos' : null);
  const permisos = usePermisos();
  const { run, busy } = useInvCommand();
  const [retener, setRetener] = useState(false);
  const [holdKind, setHoldKind] = useState('cuarentena');
  const [holdScope, setHoldScope] = useState('todos');
  const [liberar, setLiberar] = useState(null);
  const [ubicar, setUbicar] = useState(null);
  const [ubicacion, setUbicacion] = useState('');

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-lg">
        <SheetHeader>
          <SheetTitle className="flex items-center gap-2 text-base">
            <Package className="h-4 w-4 text-primary" />
            Lote {query.data?.lot.code ?? ''}
          </SheetTitle>
          <SheetDescription className="text-xs">
            Trazabilidad: origen, kardex con saldos, retenciones, valor y órdenes donde se usó.
          </SheetDescription>
        </SheetHeader>

        {lotId && (
          <div className="px-4 pb-8">
            <QueryState query={query}>
              {(d) => {
                const conCostos = !!d.costs.method;
                const posicionesConStock = d.positions;
                return (
                  <>
                    <button onClick={() => onSelectSku && onSelectSku(d.lot.sku_id)} className="mt-2 flex w-full gap-3 rounded-xl border bg-card p-3.5 text-left transition-colors hover:border-primary/40">
                      <SkuPhoto photo={d.lot.photo_key} name={d.lot.sku_name} size="lg" />
                      <div className="min-w-0 flex-1">
                        <div className="font-mono text-[11px] text-muted-foreground">{d.lot.sku_code}</div>
                        <h3 className="mt-0.5 text-[13px] font-semibold leading-snug text-foreground">{d.lot.sku_name}</h3>
                        <p className="mt-1 text-[11px] text-muted-foreground">Lote <span className="font-mono">{d.lot.code}</span> · {fmtVence(d.lot.expires_at)} · unidad {d.lot.unit}</p>
                        <p className="mt-0.5 text-[10px] text-primary">Ver detalle de artículo →</p>
                      </div>
                    </button>

                    {d.alerts.length > 0 && (
                      <div className="mt-3 space-y-1.5" data-testid="inv-lote-alertas">
                        {d.alerts.map((a) => {
                          const meta = ALERTA[a.kind] || ALERTA.cuarentena;
                          const Icon = meta.icon;
                          return (
                            <div key={a.kind} className={cn('flex items-center gap-2 rounded-lg border p-2.5 text-[11px]', toneBadge(meta.tone))}>
                              <Icon className="h-3.5 w-3.5 shrink-0" /> {a.text}
                            </div>
                          );
                        })}
                      </div>
                    )}

                    <SectionTitle icon={FileText} title="Origen y recepción" />
                    <div className="space-y-2">
                      {d.origins.length === 0 && <p className="rounded-lg border bg-muted/30 p-3 text-[11px] text-muted-foreground">Existencia inicial o entrada sin recepción registrada.</p>}
                      {d.origins.map((o) => (
                        <div key={o.reception_id} className="rounded-xl border bg-card p-3.5">
                          <dl className="grid grid-cols-2 gap-x-3 gap-y-3">
                            <Field label="Orden de compra" value={o.po_folio ? `${o.po_folio} · ${o.supplier}` : 'Recepción general (sin OC)'} />
                            <Field label="Fecha de recepción" value={fmtDateTime(o.received_at)} />
                            <Field label="Referencia" value={o.reference} />
                            <Field label="Cantidad recibida" value={`${fmtQty(o.quantity)} ${d.lot.unit} en ${o.warehouse_code}${Number(o.corrected) > 0 ? ` · corregido ${fmtQty(o.corrected)} ${d.lot.unit} (error de captura)` : ''}`} />
                            {d.costs.visible && <Field label="Costo de compra" value={o.purchase_unit_cost ? fmtMoney(o.purchase_unit_cost) : 'Sin costo de compra (referencia)'} />}
                          </dl>
                        </div>
                      ))}
                    </div>

                    <SectionTitle icon={Coins} title="Saldo actual" />
                    <div className="flex items-center justify-between rounded-xl border border-primary/30 bg-primary/5 px-4 py-3">
                      <div>
                        <p className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">Saldo del lote</p>
                        <p className="mt-0.5 font-mono text-lg font-bold tabular-nums text-foreground" data-testid="inv-lote-saldo">{fmtQty(d.total)} <span className="text-sm font-normal text-muted-foreground">{d.lot.unit}</span></p>
                      </div>
                      <div className="text-right">
                        <p className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">Valor</p>
                        <p className={cn('mt-0.5 font-mono text-lg font-bold tabular-nums', conCostos && d.value === null && Number(d.total) > 0 ? 'text-amber-700' : 'text-primary')}
                          data-testid="inv-lote-valor">
                          {!conCostos ? '—' : d.value === null && Number(d.total) > 0 ? 'Sin costo' : fmtMoney(d.value ?? '0')}
                        </p>
                      </div>
                    </div>

                    <SectionTitle icon={Package} title="Existencias por almacén / ubicación" />
                    <div className="space-y-2">
                      {posicionesConStock.length === 0 && <p className="rounded-lg border bg-muted/30 p-3 text-[11px] text-muted-foreground">Sin existencia en ningún almacén.</p>}
                      {posicionesConStock.map((e) => (
                        <div key={e.warehouse.id} className="flex items-center justify-between gap-2 rounded-lg border bg-card p-3">
                          <div className="min-w-0">
                            <div className="text-[12px] font-medium text-foreground">{e.warehouse.name}</div>
                            <div className="flex items-center gap-1 font-mono text-[10px] text-muted-foreground">
                              <MapPin className="h-3 w-3" /> {e.location ? `${e.location.code} · ${e.location.label}` : 'Sin ubicación'}
                              {permisos.ubicar && (
                                <button className="ml-1 text-primary hover:underline" onClick={() => { setUbicar(e); setUbicacion(''); }}>cambiar</button>
                              )}
                            </div>
                          </div>
                          <div className="flex items-center gap-3">
                            <StateBadge state={e.state} />
                            <div className="text-right">
                              <div className="font-mono text-[12px] tabular-nums text-foreground">{fmtQty(e.on_hand, d.lot.unit)}</div>
                              {conCostos && (e.value === null
                                ? <div className="text-[10px] font-medium text-amber-700">Sin costo</div>
                                : <div className="font-mono text-[10px] text-muted-foreground">{fmtMoney(e.value)}</div>)}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>

                    {(d.unquantified?.length > 0 || d.in_production?.length > 0) && (
                      <>
                        <SectionTitle icon={FileText} title="Fuera de existencias, a la vista" />
                        <div className="space-y-1.5 text-[11px]" data-testid="inv-lote-fuera">
                          {d.unquantified.map((r) => (
                            <div key={r.id} className="rounded-lg border border-orange-200 bg-orange-50/60 p-2.5" data-testid="inv-lote-sin-cuantificar">
                              <p className="font-medium text-orange-900">{r.folio} · recibida sin cuantificar{r.parent_folio ? ` (resto de ${r.parent_folio})` : ''}</p>
                              <p className="text-muted-foreground">{r.order_folio} · trabajo {r.position} · registrada {fmtQty(r.registered_quantity, r.unit)} · recepción física {fmtDateTime(r.received_at)} por {r.received_by}</p>
                              <p className="text-muted-foreground">En Almacén, sin cantidad medida: no suma existencia ni disponible hasta cuantificarla (Material entregado).</p>
                            </div>
                          ))}
                          {d.in_production.map((k) => (
                            <div key={k.delivery_movement_id} className="rounded-lg border border-violet-200 bg-violet-50/60 p-2.5" data-testid="inv-lote-en-produccion">
                              <p className="font-medium text-violet-900">{k.order_folio} · trabajo {k.position} · en custodia de producción</p>
                              <p className="text-muted-foreground">
                                {[['asignado', k.assigned], ['por evaluar', k.pending], ['en devolución', k.in_return], ['no apto', k.rejected]]
                                  .filter(([, v]) => Number(v) > 0).map(([t, v]) => `${t} ${fmtQty(v, k.unit)}`).join(' · ')}
                              </p>
                            </div>
                          ))}
                        </div>
                      </>
                    )}

                    <SectionTitle icon={ShieldCheck} title="Retenciones del lote" action={permisos.ajustar && (
                      <Button variant="outline" size="sm" className="h-6 px-2 text-[10px]" onClick={() => setRetener(true)} data-testid="inv-lote-retener">Retener</Button>
                    )} />
                    <div className="space-y-2">
                      {d.holds.length === 0 && <p className="text-[11px] text-muted-foreground">Sin retenciones registradas.</p>}
                      {d.holds.map((h) => (
                        <div key={h.id} className="rounded-lg border bg-card p-3 text-[11px]">
                          <div className="flex items-center justify-between gap-2">
                            <span className="flex items-center gap-2"><Pill meta={HOLD_KINDS[h.kind]} /> <span className="font-mono">{h.folio}</span> · {h.warehouse_code ?? 'todos los almacenes'}</span>
                            {!h.released_at && permisos.ajustar && !h.recall_id && (
                              <Button variant="ghost" size="sm" className="h-6 px-2 text-[10px] text-primary" onClick={() => setLiberar(h)} data-testid="inv-lote-liberar">Liberar</Button>
                            )}
                            {h.released_at && <span className="text-emerald-700">Liberada</span>}
                          </div>
                          <p className="mt-1 text-foreground/80">{h.reason}</p>
                          <p className="text-[10px] text-muted-foreground">{fmtDateTime(h.created_at)} · {h.created_by}{h.released_at ? ` · liberada ${fmtDateTime(h.released_at)} por ${h.released_by}: ${h.release_reason}` : ''}{h.recall_id ? ' · ligada a recall (se libera al cerrarlo)' : ''}</p>
                        </div>
                      ))}
                    </div>

                    <SectionTitle icon={TrendingDown} title="Kardex (saldo anterior → movimiento → posterior)" />
                    <div className="overflow-hidden rounded-xl border">
                      {d.kardex.length === 0 ? (
                        <p className="p-3 text-[11px] text-muted-foreground">Sin movimientos registrados.</p>
                      ) : (
                        <ul className="divide-y" data-testid="inv-lote-kardex">
                          {d.kardex.map((m) => (
                            <li key={m.id} className="p-3">
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-mono text-[10px] text-muted-foreground">{fmtDateTime(m.at)} · {m.warehouse_code}</span>
                                <MovementBadge type={m.kind} />
                              </div>
                              <div className="mt-1.5 flex items-center gap-2 font-mono text-[11px] tabular-nums">
                                <span className="text-muted-foreground" title={`Saldo del lote en ${m.warehouse_code}`}>{fmtQty(m.saldo_anterior)}</span>
                                <span className={cn('font-semibold', m.quantity.startsWith('-') ? 'text-red-700' : 'text-emerald-700')}>{fmtSigned(m.quantity, m.unit)}</span>
                                <span className="text-muted-foreground">→</span>
                                <span className="font-semibold text-foreground">{fmtQty(m.saldo_posterior, m.unit)}</span>
                                {conCostos && m.value && <span className="ml-auto text-[10px] text-muted-foreground">{fmtMoney(m.value)}</span>}
                              </div>
                              <p className="mt-1 text-[11px] text-foreground/80">{origenTexto(m)}</p>
                              <p className="text-[10px] text-muted-foreground">{m.actor}</p>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>

                    <SectionTitle icon={Users} title="Órdenes, pacientes y clientes donde se usó" />
                    <div className="overflow-hidden rounded-xl border">
                      {d.uses.length === 0 ? (
                        <p className="p-3 text-[11px] text-muted-foreground">Este lote no tiene surtido ni consumo ligado a órdenes.</p>
                      ) : (
                        <ul className="divide-y">
                          {d.uses.map((u) => (
                            <li key={`${u.order_id}|${u.work_id}`} className="p-3">
                              <div className="flex items-center justify-between gap-2">
                                <div className="font-mono text-[11px] text-foreground">{u.folio}{u.unit_code ? ` · ${u.unit_code}` : ''}</div>
                                <div className="font-mono text-[11px] tabular-nums text-foreground" title="Salido del almacén hacia la orden">{fmtQty(u.neto, u.unit)}</div>
                              </div>
                              <div className="mt-0.5 text-[10px] text-muted-foreground">consumido {fmtQty(u.consumo ?? '0')}{Number(u.en_custodia) > 0 ? ` · en custodia ${fmtQty(u.en_custodia)}` : ''}{Number(u.devuelto) > 0 ? ` · devuelto ${fmtQty(u.devuelto)}` : ''}</div>
                              <div className="mt-0.5 truncate text-[11px] text-muted-foreground">{d.patients_visible ? `${u.patient} — ` : ''}{u.dentist}</div>
                              <div className="mt-0.5 flex items-center gap-1 text-[10px] text-muted-foreground">
                                <Building2 className="h-3 w-3" /> {u.customer ?? 'Sin cliente'}{u.stations ? ` · ${u.stations}` : ''} · {fmtDateTime(u.last_at)}
                              </div>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                    {!d.patients_visible && <p className="mt-1 text-[10px] text-muted-foreground">El paciente solo se muestra a perfiles con lectura de órdenes.</p>}

                    <MotivoDialog open={retener} onOpenChange={setRetener} busy={busy} title={`Retener lote ${d.lot.code}`}
                      description="La retención no mueve existencia: impide surtir y consumir el lote (también desde el surtido de órdenes) hasta liberarlo."
                      confirmLabel="Retener lote"
                      onConfirm={async (motivo) => {
                        const r = await run('/inventario/retenciones', { lot_id: d.lot.id, warehouse_id: holdScope === 'todos' ? null : holdScope, kind: holdKind, reason: motivo },
                          { success: (x) => `${x.folio}: lote retenido (${HOLD_KINDS[x.kind]?.label})` });
                        if (r) setRetener(false);
                        return !!r;
                      }}>
                      <CampoSelect label="Tipo de retención" value={holdKind} onChange={setHoldKind} options={Object.entries(HOLD_KINDS).map(([k, v]) => ({ value: k, label: v.label }))} />
                      <CampoSelect label="Alcance" value={holdScope} onChange={setHoldScope}
                        options={[{ value: 'todos', label: 'Todos los almacenes' }, ...posicionesConStock.map((p) => ({ value: p.warehouse.id, label: p.warehouse.name }))]} />
                    </MotivoDialog>
                    <MotivoDialog open={!!liberar} onOpenChange={(o) => !o && setLiberar(null)} busy={busy} title={`Liberar ${liberar?.folio ?? ''}`}
                      description="El lote vuelve a estar disponible (si no tiene otra retención activa ni está vencido)." confirmLabel="Liberar"
                      onConfirm={async (motivo) => {
                        const r = await run(`/inventario/retenciones/${liberar.id}/liberacion`, { reason: motivo }, { success: (x) => `${x.folio} liberada` });
                        if (r) setLiberar(null);
                        return !!r;
                      }} />
                    <MotivoDialog open={!!ubicar} onOpenChange={(o) => !o && setUbicar(null)} busy={busy} title="Asignar ubicación" sinMotivo
                      description="La ubicación es informativa (estante/celda); no mueve existencia." confirmLabel="Guardar"
                      onConfirm={async () => {
                        const r = await run('/inventario/existencias/ubicacion', { lot_id: d.lot.id, warehouse_id: ubicar.warehouse.id, location_id: ubicacion || null,
                          expected_revision: ubicar.location_revision ?? '0' }, { success: 'Ubicación actualizada' });
                        if (r) setUbicar(null);
                        return !!r;
                      }}>
                      <CampoSelect label="Ubicación" value={ubicacion} onChange={setUbicacion} ninguno="Sin ubicación"
                        options={(catalogos.data?.ubicaciones ?? []).filter((u) => u.warehouse_id === ubicar?.warehouse.id).map((u) => ({ value: u.id, label: `${u.code} · ${u.label}` }))} />
                    </MotivoDialog>
                  </>
                );
              }}
            </QueryState>
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
};

export default LoteDetalle;
