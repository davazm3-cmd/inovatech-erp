import { useState } from 'react';
import { Search, RotateCcw, HandPlatter, PackageMinus, Undo2, ClipboardCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table';
import {
  Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle,
} from '@/components/ui/sheet';
import { cn } from '@/lib/utils';
import { useSession } from '@/lib/session';
import { pendingIntents } from '@/lib/operations';
import SurtidoPanel from '@/components/surtido/SurtidoPanel';
import { MOVEMENT_KINDS, HOLD_KINDS, fmtQty, fmtMoney, fmtDateTime, fmtDate } from './meta';
import { toneBadge } from './shared';
import { QueryState, Vacio, CargarMas, CampoSelect } from './ui';
import { useDebounced, useInvQuery, usePaginado, usePermisos } from './useInventario';
import { useInventarios } from './InventariosContext';
import ConsumoSheet from './ConsumoSheet';
import MovimientoSheet from './MovimientoSheet';
import CorregirConsumo from './CorregirConsumo';

// Surtido de reservas (flujo HEREDADO SurtidoPanel, por orden), consumo por UP y devolución. El surtido entrega el
// material a la custodia de producción del trabajo (no es consumo) y el consumo puede salir de esa custodia sin movimiento
// de almacén. La lista muestra ambos con su orden, UP, estación y responsable. Con el permiso de ajuste, cada consumo se puede
// corregir (D15): la corrección aparece como su propia fila y el costo consumido del pie ya la descuenta.
const SurtidoConsumo = ({ onSelectLot, onNavigate }) => {
  const permisos = usePermisos();
  const { session } = useSession();
  const { invalidate } = useInventarios();
  const [search, setSearch] = useState('');
  const [kind, setKind] = useState('all');
  const [station, setStation] = useState('all');
  const [consumo, setConsumo] = useState(false);
  const [devolucion, setDevolucion] = useState(false);
  const [surtir, setSurtir] = useState(false);
  const [orden, setOrden] = useState('');
  const [corregir, setCorregir] = useState(null);
  const q = useDebounced(search.trim());
  const params = new URLSearchParams({ limit: '100' });
  if (q) params.set('q', q);
  if (kind !== 'all') params.set('tipo', kind);
  if (station !== 'all') params.set('station_id', station);
  const lista = usePaginado(`/inventario/surtido-consumo?${params}`);
  const catalogos = useInvQuery('/inventario/catalogos');
  const ordenes = useInvQuery(surtir ? '/inventario/ordenes-surtido' : null);
  // Los lotes retenidos de los artículos de la orden se avisan aquí además de marcarse «No elegible» en el panel; el servidor
  // los rechaza de todos modos.
  const reservasOrden = useInvQuery(surtir && orden ? `/inventario/reservas?order_id=${orden}&limit=200` : null);
  const retenciones = useInvQuery(surtir && orden ? '/inventario/retenciones?estado=activas' : null);
  const skusOrden = new Set((reservasOrden.data?.items ?? []).filter((r) => ['reservada', 'faltante'].includes(r.status)).map((r) => r.sku_code));
  const retenidos = (retenciones.data?.items ?? []).filter((h) => skusOrden.has(h.sku_code));
  const hasFilters = search.trim() !== '' || kind !== 'all' || station !== 'all';
  const clear = () => { setSearch(''); setKind('all'); setStation('all'); };
  const d = lista.data;
  const conCostos = !!d?.costs?.method;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b bg-card px-4 py-2.5 sm:px-5">
        <div className="relative min-w-[180px] flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar por orden, trabajo, artículo, lote o responsable…" className="h-8 pl-8 text-xs" />
        </div>
        <Select value={kind} onValueChange={setKind}>
          <SelectTrigger aria-label="Filtrar por tipo de movimiento" className="h-8 w-[150px] text-xs"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Surtido, consumo y devolución</SelectItem>
            <SelectItem value="surtido">Surtido</SelectItem>
            <SelectItem value="consumo">Consumo</SelectItem>
            <SelectItem value="devolucion">Devolución</SelectItem>
          </SelectContent>
        </Select>
        <Select value={station} onValueChange={setStation}>
          <SelectTrigger aria-label="Filtrar por estación" className="h-8 w-[150px] text-xs"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Todas las estaciones</SelectItem>
            {(catalogos.data?.estaciones ?? []).map((s) => <SelectItem key={s.id} value={s.id}>{s.label}</SelectItem>)}
          </SelectContent>
        </Select>
        {hasFilters && (
          <Button variant="ghost" size="sm" className="h-8 gap-1.5 px-2 text-xs text-muted-foreground" onClick={clear}><RotateCcw className="h-3 w-3" /> Quitar filtros</Button>
        )}
        {permisos.surtir && <Button size="sm" variant="outline" className="h-8 gap-1.5" onClick={() => setSurtir(true)} data-testid="inv-surtir-abrir"><ClipboardCheck className="h-3.5 w-3.5" /> Surtir reservas</Button>}
        {permisos.consumir && <Button size="sm" className="h-8 gap-1.5" onClick={() => setConsumo(true)} data-testid="inv-consumo-abrir"><PackageMinus className="h-3.5 w-3.5" /> Registrar consumo</Button>}
        {permisos.surtir && <Button size="sm" variant="outline" className="h-8 gap-1.5" onClick={() => setDevolucion(true)}><Undo2 className="h-3.5 w-3.5" /> Devolución</Button>}
      </div>

      <div className="flex shrink-0 items-center gap-2 border-b bg-muted/20 px-4 py-2 sm:px-5">
        <HandPlatter className="h-3.5 w-3.5 text-muted-foreground" />
        <p className="text-[11px] text-muted-foreground">
          Surtir entrega material reservado a la orden (sale del almacén); consumir registra material adicional usado por un trabajo (primero cubre su reserva); devolver regresa solo lo entregado. Todo con lote y responsable.
        </p>
      </div>

      <div className="min-h-0 flex-1 overflow-auto">
        <QueryState query={lista}>
          {() => (lista.items.length === 0 ? (
            <Vacio icon={HandPlatter} title={hasFilters ? 'Ningún registro coincide con los filtros' : 'Sin surtido ni consumo registrados'}
              description="Los surtidos y consumos aparecen aquí ligados a su orden y trabajo."
              action={hasFilters ? <Button variant="outline" size="sm" className="mt-4 gap-1.5 bg-card" onClick={clear}><RotateCcw className="h-3.5 w-3.5" /> Quitar filtros</Button> : null} />
          ) : (
            <Table>
              <TableHeader className="sticky top-0 bg-card">
                <TableRow>
                  <TableHead className="text-xs">Fecha</TableHead>
                  <TableHead className="text-xs">Tipo</TableHead>
                  <TableHead className="text-xs">Material / Lote</TableHead>
                  <TableHead className="text-right text-xs">Cantidad</TableHead>
                  {conCostos && <TableHead className="text-right text-xs">Costo</TableHead>}
                  <TableHead className="text-xs">Orden / trabajo</TableHead>
                  <TableHead className="text-xs">Estación</TableHead>
                  <TableHead className="text-xs">Responsable</TableHead>
                  <TableHead className="text-xs">Almacén</TableHead>
                  {permisos.ajustar && <TableHead className="text-xs"><span className="sr-only">Corregir</span></TableHead>}
                </TableRow>
              </TableHeader>
              <TableBody>
                {lista.items.map((r) => {
                  const meta = r.kind === 'correccion' ? { label: 'Consumo corregido', tone: 'amber' } : (MOVEMENT_KINDS[r.kind] || { label: r.kind, tone: 'slate' });
                  return (
                    <TableRow key={r.id} data-testid="inv-sc-fila" className="cursor-pointer hover:bg-muted/40" onClick={() => onSelectLot && onSelectLot(r.lot_id)}>
                      <TableCell className="whitespace-nowrap text-[11px] text-foreground/80">{fmtDateTime(r.at)}</TableCell>
                      <TableCell>
                        <span className={cn('rounded-full border px-1.5 py-0.5 text-[10px] font-medium', toneBadge(r.rework_code ? 'red' : meta.tone))}>{r.rework_code ? 'Consumo por retrabajo' : meta.label}</span>
                        {r.kind === 'surtido' && <div className="mt-0.5 text-[10px] font-semibold uppercase text-violet-700" title="Entregado a la custodia de producción del trabajo: sigue siendo inventario hasta consumirse">a custodia</div>}
                        {r.source === 'custodia' && <div className="mt-0.5 text-[10px] font-semibold uppercase text-violet-700" title="Consumido de lo entregado al trabajo: no mueve el almacén">de lo entregado</div>}
                        {r.open_unit_folio && <div className="mt-0.5 font-mono text-[10px] text-muted-foreground">{r.open_unit_folio}{r.pieces ? ` · ${fmtQty(r.pieces)} pza` : ''}</div>}
                        {r.kind === 'correccion' && <div className="mt-0.5 font-mono text-[10px] text-muted-foreground" title={r.correction_reason ?? ''}>{r.correction_folio} · de {r.folio}</div>}
                      </TableCell>
                      <TableCell>
                        <div className="truncate text-[12px] font-medium text-foreground">{r.sku_name}</div>
                        <div className="font-mono text-[10px] text-muted-foreground">{r.lot_code}</div>
                      </TableCell>
                      <TableCell className={cn('text-right font-mono text-[12px] tabular-nums', r.quantity.startsWith('-') ? 'text-red-700' : 'text-emerald-700')}>
                        {fmtQty(r.quantity)} <span className="text-muted-foreground">{r.unit}</span>
                        {r.kind === 'consumo' && Number(r.corrected) > 0 && (
                          <div className="whitespace-nowrap text-[10px] text-amber-700" data-testid="inv-sc-corregido">corregido {fmtQty(r.corrected)}</div>
                        )}
                      </TableCell>
                      {conCostos && <TableCell className="text-right font-mono text-[12px] tabular-nums text-foreground">{fmtMoney(r.cost)}</TableCell>}
                      <TableCell>
                        <div className="font-mono text-[11px] text-foreground">{r.order_folio}</div>
                        <div className="font-mono text-[10px] text-muted-foreground">{r.unit_code ?? '—'}{r.rework_code ? ` · ${r.rework_code}` : ''}</div>
                      </TableCell>
                      <TableCell className="text-[11px] text-foreground/80">{r.station ?? '—'}</TableCell>
                      <TableCell className="text-[11px] text-foreground/80">{r.responsible}</TableCell>
                      <TableCell className="text-[11px] text-muted-foreground">{r.source === 'custodia' ? `Custodia (de ${r.warehouse_code})` : r.warehouse_code}</TableCell>
                      {permisos.ajustar && (
                        <TableCell className="text-right">
                          {r.kind === 'consumo' && r.consumption_id && (
                            <Button size="sm" variant="ghost" className="h-6 px-2 text-[11px]" data-testid="inv-sc-corregir"
                              onClick={(e) => { e.stopPropagation(); setCorregir(r.consumption_id); }}>Corregir</Button>
                          )}
                        </TableCell>
                      )}
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          ))}
        </QueryState>
        <CargarMas nextCursor={lista.nextCursor} onClick={lista.cargarMas} loading={lista.cargandoMas} />
      </div>

      <div className="flex shrink-0 items-center justify-between border-t bg-card px-4 py-2 sm:px-5">
        <p className="text-[11px] text-muted-foreground">
          {d?.total?.registros ?? 0} registro(s){conCostos ? ` · consumido (filtrado): ${fmtMoney(d.total.costo_consumido ?? '0')} · entregado a custodia: ${fmtMoney(d.total.costo_entregado ?? '0')} · devuelto: ${fmtMoney(d.total.costo_devuelto ?? '0')}` : ''}
        </p>
      </div>

      <ConsumoSheet open={consumo} onOpenChange={setConsumo} />
      {corregir && <CorregirConsumo consumptionId={corregir} onClose={() => setCorregir(null)} />}
      <MovimientoSheet open={devolucion} onOpenChange={setDevolucion} tipoInicial="devolucion" onNavigate={onNavigate} onConsumo={() => setConsumo(true)} />

      {/* Surtido de reservas por orden: flujo heredado (SurtidoPanel) tal cual, con su protocolo de intención/recuperación. */}
      <Sheet open={surtir} onOpenChange={(o) => { setSurtir(o); if (!o) { setOrden(''); invalidate(); } }}>
        <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-2xl">
          <SheetHeader>
            <SheetTitle className="text-base">Surtir reservas de una orden</SheetTitle>
            <SheetDescription className="text-xs">Las reservas nacen al aprobar la orden, con la demanda que se congeló al enviarla (D1). Elige la orden y surte por lote; el servidor valida existencia, vencimiento, retenciones y cobertura.</SheetDescription>
          </SheetHeader>
          <div className="grid gap-3 px-4 py-4">
            <QueryState query={ordenes}>
              {(o) => (o.items.length === 0 ? (
                <p className="text-[11px] text-muted-foreground">No hay órdenes con reservas abiertas.</p>
              ) : (
                <CampoSelect label="Orden con reservas abiertas" value={orden} onChange={setOrden} testId="inv-surtir-orden"
                  options={o.items.map((x) => ({ value: x.order_id, label: `${x.folio} · ${x.patient ?? x.dentist}${x.customer ? ` · ${x.customer}` : ''} · ${x.open_reservations} abierta(s)${x.shortages ? ` · ${x.shortages} faltante(s)` : ''}${x.committed_due_date ? ` · compromiso ${fmtDate(x.committed_due_date)}` : ''}` }))} />
              ))}
            </QueryState>
            {(() => {
              // Surtidos de este navegador sin resultado confirmado en órdenes que ya no tienen reservas abiertas (el surtido
              // pudo completarlas): se revisan aquí para consultar o cerrar la clave.
              const abiertas = new Set((ordenes.data?.items ?? []).map((x) => x.order_id));
              const huerfanas = surtir && session && ordenes.data ? pendingIntents('surtido', session.user_id).filter((r) => !abiertas.has(r.order_id)) : [];
              return huerfanas.length > 0 && (
                <div className="rounded-md border border-amber-300 bg-amber-50 p-2.5 text-[11px] text-amber-800" data-testid="inv-surtir-pendientes">
                  <p className="font-semibold">Surtidos sin resultado confirmado en órdenes que ya no tienen reservas abiertas</p>
                  <ul className="mt-1 space-y-1">
                    {huerfanas.map((r) => (
                      <li key={r.order_id} className="flex items-center justify-between gap-2">
                        <span className="font-mono text-[10px]">{r.order_folio ?? r.order_id}</span>
                        <Button size="sm" variant="outline" className="h-6 text-[10px]" onClick={() => setOrden(r.order_id)} data-testid="inv-surtir-pendiente-revisar">Revisar</Button>
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })()}
            {orden && retenidos.length > 0 && (
              <div className="rounded-md border border-amber-300 bg-amber-50 p-2.5 text-[11px] text-amber-800" data-testid="inv-surtir-retenidos">
                <p className="font-semibold">Lotes retenidos de estos artículos: no los elijas.</p>
                <ul className="mt-1 space-y-0.5 font-mono text-[10px]">
                  {retenidos.map((h) => <li key={h.id}>{h.sku_code} · {h.lot_code} · {HOLD_KINDS[h.kind]?.label ?? h.kind}{h.recall_folio ? ` · ${h.recall_folio}` : ''} · {h.warehouse_code ?? 'todos los almacenes'}</li>)}
                </ul>
                <p className="mt-1">En el panel aparecen como «No elegible» y no admiten cantidad; si se retienen mientras capturas, el servidor rechaza el surtido.</p>
              </div>
            )}
            {orden && <SurtidoPanel key={orden} orderId={orden} session={session} />}
          </div>
        </SheetContent>
      </Sheet>
    </div>
  );
};

export default SurtidoConsumo;
