import { useState } from 'react';
import { Separator } from '@/components/ui/separator';
import { Button } from '@/components/ui/button';
import {
  Package,
  Boxes,
  TrendingDown,
  Users,
  Coins,
  Layers,
  ArrowLeft,
  AlertTriangle,
  Pencil,
  Power,
  ShoppingCart,
  RefreshCw,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { STOCK_STATES, STOCK_STATE_ORDER, REORDER_STATUS, PO_STATUS, fmtQty, fmtMoney, fmtSigned, fmtDateTime, fmtVence } from './meta';
import { StateBadge, MovementBadge, Field, SkuPhoto, toneDot, Pill } from './shared';
import { QueryState, MotivoDialog } from './ui';
import { useInvCommand, useInvQuery, usePermisos } from './useInventario';
import Evidencias from './Evidencias';
import ArticuloForm from './ArticuloForm';
import { CambiarCostoReferencia, sinReferencia, textoReferencia } from './CostoReferencia';

const SectionTitle = ({ icon: Icon, title }) => (
  <div className="mt-5 mb-2 flex items-center gap-1.5">
    <Icon className="h-3.5 w-3.5 text-muted-foreground" />
    <h4 className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{title}</h4>
    <Separator className="ml-2 flex-1" />
  </div>
);

const APARTADOS = [['datos', 'Datos'], ['existencias', 'Existencias'], ['movimientos', 'Movimientos']];

// Ficha del artículo como página dentro de Existencias (SPEC-INVENTARIOS RI-20): Datos, Existencias y Movimientos.
const ArticuloDetalle = ({ skuId, onVolver, onSelectLot }) => {
  const query = useInvQuery(skuId ? `/inventario/articulos/${skuId}` : null);
  const permisos = usePermisos();
  const [editar, setEditar] = useState(false);
  const [estado, setEstado] = useState(false);
  const [apartado, setApartado] = useState('existencias');
  const { run, busy } = useInvCommand();

  return (
    <div className="flex min-h-0 flex-1 flex-col" data-testid="inv-art-pagina">
      <QueryState query={query}>
        {(d) => {
          const sku = d.sku;
          const conCostos = !!d.costs.method;
          const lotes = [...new Map(d.positions.map((p) => [p.lot.id, p.lot])).values()];
          return (
            <>
                    <div className="shrink-0 border-b bg-card px-4 py-3 sm:px-5">
                      <button type="button" onClick={onVolver} data-testid="inv-art-volver"
                        className="mb-2 inline-flex items-center gap-1 text-[12px] font-medium text-muted-foreground hover:text-foreground">
                        <ArrowLeft className="h-3.5 w-3.5" /> Existencias
                      </button>
                      <div className="flex flex-wrap items-start gap-3">
                        <SkuPhoto photo={sku.photo_key} name={sku.name} size="lg" />
                        <div className="min-w-0 flex-1">
                          <div className="font-mono text-[11px] text-muted-foreground">{sku.code}</div>
                          <h2 className="mt-0.5 text-base font-bold leading-snug tracking-tight text-foreground">{sku.name}</h2>
                          <div className="mt-1 flex flex-wrap gap-1.5">
                            <span className="inline-flex rounded-full border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
                              {sku.category_label || 'Sin categoría'}
                            </span>
                            {!sku.active && <Pill meta={{ label: 'Inactivo', tone: 'slate' }} />}
                            {sku.in_recipe && <Pill meta={{ label: 'En receta vigente', tone: 'blue' }} />}
                          </div>
                        </div>
                        {permisos.configurar && (
                          <div className="flex gap-2">
                            <Button variant="outline" size="sm" className="h-8 gap-1 text-[12px]" onClick={() => setEditar(true)} data-testid="inv-art-editar">
                              <Pencil className="h-3 w-3" /> Editar datos
                            </Button>
                            <Button variant="outline" size="sm" className="h-8 gap-1 text-[12px]" onClick={() => setEstado(true)}>
                              <Power className="h-3 w-3" /> {sku.active ? 'Desactivar' : 'Reactivar'}
                            </Button>
                          </div>
                        )}
                      </div>
                      <div role="tablist" aria-label="Apartados del artículo" className="mt-3 flex gap-1">
                        {APARTADOS.map(([id, label]) => (
                          <button key={id} type="button" role="tab" aria-selected={apartado === id} onClick={() => setApartado(id)} data-testid={`inv-art-apartado-${id}`}
                            className={cn('rounded-md px-3 py-1.5 text-[12px] font-medium', apartado === id ? 'bg-primary/10 text-primary' : 'text-muted-foreground hover:text-foreground')}>
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-8 sm:px-5">
                      {apartado === 'datos' && (<>
                    {/* Ficha técnica */}
                    <SectionTitle icon={Layers} title="Ficha técnica" />
                    <div className="rounded-xl border bg-card p-3.5">
                      <dl className="grid grid-cols-2 gap-x-3 gap-y-3">
                        <Field label="Código" value={sku.code} />
                        <Field label="Unidad de existencia" value={sku.unit} />
                        <Field label="Presentación" value={sku.presentation} />
                        <Field label="Compra" value={sku.purchase_unit ? `${sku.purchase_unit} = ${fmtQty(sku.purchase_factor)} ${sku.unit}` : '—'} />
                        <Field label="Almacenamiento" value={sku.storage} />
                        <Field label="Rendimiento" value={sku.yield_per_unit ? `${fmtQty(sku.yield_per_unit)} ${sku.yield_label} por ${sku.unit}` : '—'} />
                        {/* AUD-35: quien tiene el permiso de costos cambia aquí solo el costo de referencia, sin editar el artículo. */}
                        {sku.costs_visible && (
                          <div className="min-w-0" data-testid="inv-art-costo-referencia">
                            <dt className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">Costo de referencia</dt>
                            <dd className={cn('mt-0.5 flex items-center gap-1 truncate text-[13px]', sinReferencia(sku.reference_cost) ? 'text-amber-700' : 'text-foreground')}>
                              {textoReferencia(sku.reference_cost)}
                              <CambiarCostoReferencia articulo={{ id: sku.id, code: sku.code, name: sku.name, unit: sku.unit, reference_cost: sku.reference_cost, revision: sku.profile_revision }} />
                            </dd>
                          </div>
                        )}
                        <Field label="Proveedor habitual" value={sku.default_supplier} />
                        <Field label="Lotes con existencia" value={d.totals.lots} />
                      </dl>
                      {/* AUD-16 (H-91): en el rendimiento manda la receta; el de la ficha es solo el valor sugerido al crear recetas.
                          Aviso sin bloqueo cuando una receta vigente declara otro rendimiento para este artículo. */}
                      {sku.yield_mismatches?.length > 0 && (
                        <div role="note" data-testid="inv-art-rendimiento-difiere"
                          className="mt-3 flex gap-2 rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-[12px] text-amber-900">
                          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                          <div>
                            <p className="font-medium">El rendimiento de la ficha ({fmtQty(sku.yield_per_unit)} {sku.yield_label} por {sku.unit}) difiere del de {sku.yield_mismatches.length === 1 ? 'una receta vigente' : `${sku.yield_mismatches.length} recetas vigentes`}.</p>
                            <ul className="mt-1 list-disc pl-4">
                              {sku.yield_mismatches.map((m) => (
                                <li key={`${m.catalog_item_id}-${m.yield_pieces}`}>{m.product}: {fmtQty(m.yield_pieces)} por {sku.unit}</li>
                              ))}
                            </ul>
                            <p className="mt-1">Para apartar material manda la receta; el de la ficha solo se sugiere al crear recetas. Revisa cuál es el correcto en Producción › Recetas.</p>
                          </div>
                        </div>
                      )}
                      {/* Hojas de seguridad, instructivos y otros documentos del artículo */}
                      <div className="mt-3"><Evidencias entidad="articulo" id={sku.id} puedeSubir={permisos.configurar} /></div>
                    </div>

                    {/* Reorden */}
                    {d.reorder.length > 0 && (
                      <>
                        <SectionTitle icon={RefreshCw} title="Punto de reorden" />
                        <div className="space-y-2">
                          {d.reorder.map((p) => (
                            <div key={p.warehouse_id} className="flex items-center justify-between rounded-lg border bg-card p-3 text-[11px]">
                              <div>
                                <div className="font-medium text-foreground">{p.warehouse_name}</div>
                                <div className="text-muted-foreground">Mín. {fmtQty(p.min)} · Máx. {fmtQty(p.max)} · libre {fmtQty(p.l)} · en pedido {fmtQty(p.on_order)}</div>
                              </div>
                              <Pill meta={REORDER_STATUS[p.status]} />
                            </div>
                          ))}
                        </div>
                      </>
                    )}

                    {d.purchases && d.purchases.length > 0 && (
                      <>
                        <SectionTitle icon={ShoppingCart} title="Compras abiertas" />
                        <div className="space-y-2">
                          {d.purchases.map((p) => (
                            <div key={p.id} className="flex items-center justify-between rounded-lg border bg-card p-3 text-[11px]">
                              <span className="font-mono text-foreground">{p.folio} · {p.supplier}</span>
                              <span className="flex items-center gap-2">{fmtQty(p.received)} / {fmtQty(p.quantity)} <Pill meta={PO_STATUS[p.status]} /></span>
                            </div>
                          ))}
                        </div>
                      </>
                    )}

                      </>)}
                      {apartado === 'existencias' && (<>
                    {/* Totales */}
                    <SectionTitle icon={Coins} title="Existencia y valor" />
                    <div className="grid grid-cols-2 gap-3">
                      <div className="rounded-xl border bg-card p-3.5">
                        <p className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">Cantidad total</p>
                        <p className="mt-1 text-xl font-bold tabular-nums text-foreground">{fmtQty(d.totals.on_hand)} <span className="text-sm font-normal text-muted-foreground">{sku.unit}</span></p>
                        <p className="text-[11px] text-muted-foreground">Todas las posiciones (mismo artículo)</p>
                      </div>
                      {/* AUD-36: lo que no tiene costo no suma ni vale $0: si ninguna posición tiene costo, el valor es «Sin costo». */}
                      <div className="rounded-xl border bg-card p-3.5" data-testid="inv-art-valor">
                        <p className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">Valor total</p>
                        <p className={cn('mt-1 text-xl font-bold tabular-nums', conCostos && d.totals.value === null ? 'text-amber-700' : 'text-foreground')}>
                          {!conCostos ? '—' : d.totals.value === null ? 'Sin costo' : fmtMoney(d.totals.value)}
                        </p>
                        <p className="text-[11px] text-muted-foreground">{conCostos ? `Método ${d.costs.method.replace(/_/g, ' ')}` : d.costs.visible ? 'Método de costeo sin configurar' : 'Requiere «Pagos y costos»'}</p>
                        {conCostos && d.totals.sin_costo > 0 && (
                          <p className="mt-1 text-[11px] text-amber-700" data-testid="inv-art-sin-costo">
                            {d.totals.sin_costo === 1 ? 'Una posición sin costo no suma' : `${d.totals.sin_costo} posiciones sin costo no suman`}: el artículo no tiene costo de referencia (o lo tiene en cero) y nunca se toma como cero.
                          </p>
                        )}
                      </div>
                    </div>

                    {/* Por estado */}
                    <SectionTitle icon={Boxes} title="Existencias por estado" />
                    <div className="rounded-xl border bg-card p-3.5">
                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                        {STOCK_STATE_ORDER.map((s) => {
                          const meta = STOCK_STATES[s];
                          const row = d.by_state.find((x) => x.state === s);
                          const qty = row?.qty ?? '0';
                          return (
                            <div key={s} className={cn('rounded-lg border p-2', Number(qty) > 0 ? 'bg-muted/30' : 'bg-transparent opacity-60')}>
                              <div className="flex items-center gap-1.5">
                                <span className={cn('h-2 w-2 rounded-full', toneDot(meta.tone))} />
                                <span className="text-[10px] text-muted-foreground">{meta.label}</span>
                              </div>
                              <p className="mt-0.5 font-mono text-[13px] font-semibold tabular-nums text-foreground">
                                {fmtQty(qty)} <span className="text-[10px] font-normal text-muted-foreground">{sku.unit}</span>
                              </p>
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    {/* Posiciones */}
                    <SectionTitle icon={Package} title="Existencias por almacén / ubicación / lote" />
                    <div className="space-y-2">
                      {d.positions.length === 0 && <p className="rounded-lg border bg-muted/30 p-3 text-[11px] text-muted-foreground">Sin existencias registradas.</p>}
                      {d.positions.map((e) => (
                        <button key={`${e.lot.id}|${e.warehouse.id}`} onClick={() => onSelectLot && onSelectLot(e.lot.id)}
                          className="flex w-full items-center justify-between gap-2 rounded-lg border bg-card p-3 text-left transition-colors hover:border-primary/40">
                          <div className="min-w-0">
                            <div className="text-[12px] font-medium text-foreground">{e.warehouse.name}</div>
                            <div className="font-mono text-[10px] text-muted-foreground">{e.location?.code ?? '—'} · {e.lot.code} · {fmtVence(e.lot.expires_at)}</div>
                          </div>
                          <div className="flex items-center gap-3">
                            <StateBadge state={e.state} />
                            <div className="text-right">
                              <div className="font-mono text-[12px] tabular-nums text-foreground">{fmtQty(e.on_hand, sku.unit)}</div>
                              {conCostos && (e.value === null
                                ? <div className="text-[10px] font-medium text-amber-700">Sin costo</div>
                                : <div className="font-mono text-[10px] text-muted-foreground">{fmtMoney(e.value)}</div>)}
                            </div>
                          </div>
                        </button>
                      ))}
                    </div>

                    <SectionTitle icon={Layers} title="Lotes asociados" />
                    <div className="flex flex-wrap gap-2">
                      {lotes.length === 0 && <p className="text-[11px] text-muted-foreground">Sin lotes con existencia.</p>}
                      {lotes.map((l) => (
                        <button key={l.id} onClick={() => onSelectLot && onSelectLot(l.id)}
                          className="rounded-full border border-primary/30 bg-primary/5 px-2.5 py-1 font-mono text-[11px] font-medium text-primary transition-colors hover:bg-primary/10">
                          {l.code}
                        </button>
                      ))}
                    </div>

                      </>)}
                      {apartado === 'movimientos' && (<>
                    <SectionTitle icon={TrendingDown} title="Movimientos recientes" />
                    <div className="overflow-hidden rounded-xl border">
                      {d.movements.length === 0 ? (
                        <p className="p-3 text-[11px] text-muted-foreground">Sin movimientos registrados.</p>
                      ) : (
                        <ul className="divide-y">
                          {d.movements.map((m) => (
                            <li key={m.id} className="flex items-center gap-3 p-3">
                              <span className="font-mono text-[10px] text-muted-foreground">{fmtDateTime(m.at)}</span>
                              <MovementBadge type={m.kind} />
                              <span className="min-w-0 flex-1 truncate text-[11px] text-muted-foreground">{m.lot_code} · {m.warehouse_code}</span>
                              <span className={cn('font-mono text-[12px] tabular-nums', m.quantity.startsWith('-') ? 'text-red-700' : 'text-emerald-700')}>{fmtSigned(m.quantity, m.unit)}</span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>

                    <SectionTitle icon={Users} title="Órdenes donde se usó" />
                    <div className="overflow-hidden rounded-xl border">
                      {d.orders.length === 0 ? (
                        <p className="p-3 text-[11px] text-muted-foreground">Este artículo no tiene surtido ni consumo ligado a órdenes.</p>
                      ) : (
                        <ul className="divide-y">
                          {d.orders.map((u) => (
                            <li key={u.order_id} className="flex items-center justify-between gap-2 p-3">
                              <div className="min-w-0">
                                <div className="font-mono text-[11px] text-foreground">{u.folio}{u.units ? ` · ${u.units}` : ''}</div>
                                <div className="truncate text-[11px] text-muted-foreground">{d.patients_visible ? `${u.patient} — ` : ''}{u.dentist}{u.customer ? ` · ${u.customer}` : ''}</div>
                                <div className="text-[10px] text-muted-foreground">{fmtDateTime(u.last_at)}</div>
                              </div>
                              <div className="text-right font-mono text-[11px] tabular-nums text-foreground">{fmtQty(u.net_quantity, sku.unit)}</div>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>

                    {d.orders.length === 0 && d.positions.length > 0 && (
                      <div className="mt-4 flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-[11px] text-amber-700">
                        <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                        Sin uso en órdenes todavía: el artículo tiene existencia pero ningún surtido o consumo registrado.
                      </div>
                    )}

                      </>)}
                    </div>
                    <ArticuloForm open={editar} onOpenChange={setEditar} articulo={sku} />
                    <MotivoDialog open={estado} onOpenChange={setEstado} busy={busy} destructive={sku.active}
                      title={sku.active ? `Desactivar ${sku.code}` : `Reactivar ${sku.code}`}
                      description={sku.active ? 'Un artículo con existencia, reservas, receta vigente u OC abierta no se desactiva (lo valida el servidor).' : 'El artículo volverá a estar disponible para recepciones y compras.'}
                      confirmLabel={sku.active ? 'Desactivar' : 'Reactivar'}
                      onConfirm={async (motivo) => {
                        const r = await run(`/inventario/articulos/${sku.id}/estado`, { expected_revision: sku.profile_revision, active: !sku.active, reason: motivo },
                          { success: (x) => `Artículo ${x.sku_code} ${x.active ? 'reactivado' : 'desactivado'}` });
                        if (r) setEstado(false);
                        return !!r;
                      }} />
            </>
          );
        }}
      </QueryState>
    </div>
  );
};

export default ArticuloDetalle;
