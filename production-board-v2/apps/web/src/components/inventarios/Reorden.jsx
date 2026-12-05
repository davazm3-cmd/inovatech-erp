import { useEffect, useState } from 'react';
import { Search, RotateCcw, RefreshCw, AlertTriangle, ShoppingCart, Pencil, Plus, Loader2, PackageX } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import { REORDER_STATUS, fmtQty, isQty } from './meta';
import { toneBadge, toneDot } from './shared';
import { AvisoConteoCiego, QueryState, Vacio, CampoSelect, CampoTexto } from './ui';
import { useDebounced, useInvCommand, useInvQuery, usePermisos } from './useInventario';

// Punto de reorden (mínimo/máximo por artículo y almacén). `punto` trae la fila existente o {sku_id} para uno nuevo.
function PuntoDialog({ punto, onOpenChange }) {
  const catalogos = useInvQuery(punto ? '/inventario/catalogos' : null);
  const [warehouse, setWarehouse] = useState('');
  const [min, setMin] = useState('');
  const [max, setMax] = useState('');
  const [activo, setActivo] = useState(true);
  const { run, busy } = useInvCommand();
  useEffect(() => {
    if (!punto) return;
    setWarehouse(punto.warehouse_id ?? '');
    setMin(punto.min ? punto.min.replace(/\.?0+$/, '') : '');
    setMax(punto.max ? punto.max.replace(/\.?0+$/, '') : '');
    setActivo(punto.active ?? true);
  }, [punto]);
  useEffect(() => { if (punto && !punto.warehouse_id && catalogos.data && !warehouse) setWarehouse(catalogos.data.default_warehouse_id ?? ''); }, [punto, catalogos.data, warehouse]);
  const guardar = async () => {
    const r = await run('/inventario/reorden', { sku_id: punto.sku_id, warehouse_id: warehouse, min_qty: min.trim(), max_qty: max.trim(), active: activo, expected_revision: punto.revision ?? '0' },
      { success: () => `Punto de reorden de ${punto.sku_code} guardado` });
    if (r) onOpenChange(false);
  };
  return (
    <Dialog open={!!punto} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="text-base">Punto de reorden · {punto?.sku_code}</DialogTitle>
          <DialogDescription className="text-xs">{punto?.sku_name}. Mínimo y máximo en {punto?.unit}; el estado se calcula con la existencia libre más lo pedido.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <CampoSelect label="Almacén" value={warehouse} onChange={setWarehouse} disabled={!!punto?.warehouse_id}
            options={(catalogos.data?.almacenes ?? []).filter((w) => w.active || w.id === punto?.warehouse_id).map((w) => ({ value: w.id, label: w.name }))} />
          <div className="grid grid-cols-2 gap-3">
            <CampoTexto label="Mínimo" value={min} onChange={setMin} placeholder="0" data-testid="inv-reorden-min" />
            <CampoTexto label="Máximo" value={max} onChange={setMax} placeholder="0" data-testid="inv-reorden-max" />
          </div>
          <label className="flex items-center gap-2 text-xs"><Switch checked={activo} onCheckedChange={setActivo} /> Punto activo</label>
        </div>
        <DialogFooter>
          <Button variant="outline" size="sm" onClick={() => onOpenChange(false)}>Cancelar</Button>
          <Button size="sm" disabled={busy || !warehouse || !isQty(min, { positive: false }) || !isQty(max)} onClick={guardar} data-testid="inv-reorden-guardar">
            {busy && <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />} Guardar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// Material por faltar: necesidad de órdenes enviadas sin aprobar más faltantes frente a lo libre y lo pedido en OC abiertas.
function MaterialPorFaltar({ q, warehouse, onSelectSku }) {
  const params = new URLSearchParams();
  if (q) params.set('q', q);
  if (warehouse !== 'all') params.set('warehouse_id', warehouse);
  const query = useInvQuery(`/inventario/material-por-faltar?${params}`);
  const x = query.data;
  return (
    <section className="border-b" data-testid="inv-mpf">
      <div className="flex items-center gap-2 px-4 pt-3 sm:px-5">
        <PackageX className="h-3.5 w-3.5 text-amber-700" />
        <h3 className="text-[12px] font-semibold text-foreground">Material por faltar</h3>
        {x && <span className="text-[11px] text-muted-foreground" data-testid="inv-mpf-total">{x.items.length} artículo(s)</span>}
      </div>
      <p className="mx-4 mt-2 rounded-md border bg-muted/30 px-2.5 py-1.5 text-[11px] text-muted-foreground sm:mx-5" data-testid="inv-mpf-recuadro">
        Necesidad: material de las órdenes enviadas que aún no se aprueban (su receta) más las reservas en faltante de las ya aprobadas.
        Disponible: existencia libre (vigente, sin retenciones, menos reservas) más lo pendiente de recibir en OC en borrador, enviadas o parciales.
        Los pedidos de Captura en revisión cuentan con la receta vigente de sus trabajos, en el almacén predeterminado. No usa fechas: no dice cuándo se consumirá ni cuándo llegará la compra.
      </p>
      {x?.lineas_sin_dato > 0 && (
        <p className="mx-4 mt-2 rounded-md border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-[11px] text-amber-900 sm:mx-5" data-testid="inv-mpf-sin-dato">
          {x.lineas_sin_dato} línea(s) de receta de órdenes sin aprobar no tienen artículo, cantidad o almacén: no se suman. Revisa sus recetas.
        </p>
      )}
      <div className="pb-2 pt-1">
        <QueryState query={query} loadingLabel="Calculando material por faltar…">
          {(d) => d.items.length === 0 ? (
            <p className="px-4 py-2 text-[11px] text-muted-foreground sm:px-5" data-testid="inv-mpf-vacio">Lo disponible cubre la necesidad de todos los artículos{q || warehouse !== 'all' ? ' filtrados' : ''}.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="text-xs">Artículo</TableHead>
                  <TableHead className="text-xs">Almacén</TableHead>
                  <TableHead className="text-right text-xs">Necesidad</TableHead>
                  <TableHead className="text-right text-xs">Disponible</TableHead>
                  <TableHead className="text-right text-xs">Falta</TableHead>
                  <TableHead className="text-xs">Órdenes</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {d.items.map((r) => (
                  <TableRow key={`${r.sku_id}|${r.warehouse_id}`} data-testid="inv-mpf-fila">
                    <TableCell className="cursor-pointer" onClick={() => onSelectSku && onSelectSku(r.sku_id, r.sku_code)}>
                      <div className="font-mono text-[11px] text-muted-foreground">{r.sku_code}</div>
                      <div className="truncate text-[12px] font-medium text-foreground">{r.sku_name}</div>
                    </TableCell>
                    <TableCell className="text-[11px] text-foreground/80">{r.warehouse_code}</TableCell>
                    <TableCell className="text-right font-mono text-[12px] tabular-nums" title={`Órdenes sin aprobar ${fmtQty(r.demand)}${Number(r.review_demand) > 0 ? ` (pedidos de Captura en revisión ${fmtQty(r.review_demand)})` : ''} + faltantes ${fmtQty(r.shortages)}`}>
                      {fmtQty(r.need)} <span className="text-muted-foreground">{r.unit}</span>
                    </TableCell>
                    <TableCell className="text-right font-mono text-[12px] tabular-nums" title={`Libre ${fmtQty(r.l)} + en OC ${fmtQty(r.on_order)}`}>
                      {fmtQty(r.available)} <span className="text-muted-foreground">{r.unit}</span>
                    </TableCell>
                    <TableCell className="text-right font-mono text-[12px] font-medium tabular-nums text-amber-800" data-testid="inv-mpf-falta">{fmtQty(r.missing, r.unit)}</TableCell>
                    <TableCell className="max-w-[240px] text-[11px] text-foreground/80">{r.folios.join(', ') || '—'}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </QueryState>
      </div>
    </section>
  );
}

// AUD-65: `puedeIr(pestaña)` (InventariosPage) dice si la sesión puede abrir una pestaña: «Ver compras» se ofrece solo si abre Compras.
const Reorden = ({ onSelectSku, onNavigate, puedeIr = () => false }) => {
  const permisos = usePermisos();
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('all');
  const [warehouse, setWarehouse] = useState('all');
  const [inactivos, setInactivos] = useState(false);
  const [punto, setPunto] = useState(null);
  const q = useDebounced(search.trim());
  const params = new URLSearchParams();
  if (q) params.set('q', q);
  if (status !== 'all') params.set('estado', status);
  if (warehouse !== 'all') params.set('warehouse_id', warehouse);
  if (inactivos) params.set('incluir_inactivos', '1');
  const query = useInvQuery(`/inventario/reorden?${params}`);
  const catalogos = useInvQuery('/inventario/catalogos');
  const { run, busy } = useInvCommand();
  const hasFilters = search.trim() !== '' || status !== 'all' || warehouse !== 'all' || inactivos;
  const clear = () => { setSearch(''); setStatus('all'); setWarehouse('all'); setInactivos(false); };
  const d = query.data;

  const sugerir = (r) => run('/inventario/reorden/solicitudes', { sku_id: r.sku_id, warehouse_id: r.warehouse_id },
    { success: (x) => `${x.folio} creada para ${r.sku_code}; continúa en Compras` });

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b bg-card px-4 py-2.5 sm:px-5">
        <div className="relative min-w-[180px] flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar artículo…" className="h-8 pl-8 text-xs" />
        </div>
        <Select value={status} onValueChange={setStatus}>
          <SelectTrigger aria-label="Filtrar por estado" className="h-8 w-[150px] text-xs"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Todos los estados</SelectItem>
            {Object.entries(REORDER_STATUS).map(([k, v]) => <SelectItem key={k} value={k}>{v.label}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={warehouse} onValueChange={setWarehouse}>
          <SelectTrigger aria-label="Filtrar por almacén" className="h-8 w-[170px] text-xs"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Todos los almacenes</SelectItem>
            {(catalogos.data?.almacenes ?? []).map((w) => <SelectItem key={w.id} value={w.id}>{w.name}</SelectItem>)}
          </SelectContent>
        </Select>
        <label className="flex items-center gap-1.5 text-[11px] text-muted-foreground"><Switch checked={inactivos} onCheckedChange={setInactivos} /> Inactivos</label>
        {hasFilters && (
          <Button variant="ghost" size="sm" className="h-8 gap-1.5 px-2 text-xs text-muted-foreground" onClick={clear}><RotateCcw className="h-3 w-3" /> Quitar filtros</Button>
        )}
      </div>

      {d?.counts?.critico > 0 && (
        <div className="flex shrink-0 items-center gap-2 border-b border-red-200 bg-red-50 px-4 py-2 sm:px-5">
          <AlertTriangle className="h-3.5 w-3.5 text-red-700" />
          <p className="text-[11px] text-red-700">{d.counts.critico} artículo(s) con existencia libre crítica. Revisa las sugerencias de compra urgentes.</p>
        </div>
      )}

      <div className="flex shrink-0 items-center gap-2 border-b bg-muted/20 px-4 py-2 sm:px-5">
        <RefreshCw className="h-3.5 w-3.5 text-muted-foreground" />
        <p className="text-[11px] text-muted-foreground">
          {d && !d.configurado
            ? 'Configuración pendiente: sin ella no se clasifica «crítico» ni se calcula la cobertura en días. '
            : d?.settings ? `Crítico: libre ≤ ${d.settings.critico_pct_minimo} % del mínimo · cobertura con el consumo de los últimos ${d.settings.dias_historial_consumo} días. ` : ''}
          Estado con existencia libre (vigente, sin retenciones, menos reservas) más lo pedido en OC enviadas. La cobertura del artículo suma todos los almacenes y se compara con el tiempo de entrega del proveedor habitual (solo informa; no cambia la sugerencia). La compra se gestiona en Compras.
        </p>
      </div>

      <div className="min-h-0 flex-1 overflow-auto">
        <AvisoConteoCiego aviso={query.data?.blind_count} />
        <MaterialPorFaltar q={q} warehouse={warehouse} onSelectSku={onSelectSku} />
        <QueryState query={query}>
          {(x) => (
            <>
              {x.items.length === 0 ? (
                <Vacio icon={RefreshCw} title={hasFilters ? 'Ningún punto de reorden coincide con los filtros' : 'Sin puntos de reorden'}
                  description="Define mínimos y máximos por artículo y almacén para calcular sugerencias de compra."
                  action={hasFilters ? <Button variant="outline" size="sm" className="mt-4 gap-1.5 bg-card" onClick={clear}><RotateCcw className="h-3.5 w-3.5" /> Quitar filtros</Button> : null} />
              ) : (
                <Table>
                  <TableHeader className="sticky top-0 bg-card">
                    <TableRow>
                      <TableHead className="text-xs">Artículo</TableHead>
                      <TableHead className="text-xs">Almacén</TableHead>
                      <TableHead className="text-right text-xs">Libre</TableHead>
                      <TableHead className="text-right text-xs">En pedido</TableHead>
                      <TableHead className="text-right text-xs">Mín.</TableHead>
                      <TableHead className="text-right text-xs">Máx.</TableHead>
                      <TableHead className="text-right text-xs">Cobertura</TableHead>
                      <TableHead className="text-xs">Nivel</TableHead>
                      <TableHead className="text-right text-xs">Sugerencia</TableHead>
                      <TableHead className="text-xs" />
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {x.items.map((r) => {
                      const meta = REORDER_STATUS[r.status] ?? REORDER_STATUS.ok;
                      const pct = Number(r.max) > 0 ? Math.min(100, Math.round((Number(r.l) / Number(r.max)) * 100)) : 0;
                      const puedeSugerir = permisos.comprar && ['critico', 'reorden'].includes(r.status) && Number(r.suggestion) > 0 && r.open_requests === 0;
                      return (
                        <TableRow key={`${r.sku_id}|${r.warehouse_id}`} data-testid="inv-reorden-fila">
                          <TableCell className="cursor-pointer" onClick={() => onSelectSku && onSelectSku(r.sku_id, r.sku_code)}>
                            <div className="font-mono text-[11px] text-muted-foreground">{r.sku_code}</div>
                            <div className="truncate text-[12px] font-medium text-foreground">{r.sku_name}</div>
                            {r.default_supplier && <div className="text-[10px] text-muted-foreground">Proveedor: {r.default_supplier}</div>}
                          </TableCell>
                          <TableCell className="text-[11px] text-foreground/80">{r.warehouse_code}</TableCell>
                          <TableCell className="text-right font-mono text-[12px] tabular-nums" title={`Existencia elegible ${fmtQty(r.e)} − comprometida ${fmtQty(r.c)}`}>
                            {fmtQty(r.l)} <span className="text-muted-foreground">{r.unit}</span>
                          </TableCell>
                          <TableCell className="text-right font-mono text-[11px] tabular-nums text-foreground/80">{Number(r.on_order) > 0 ? fmtQty(r.on_order) : '—'}</TableCell>
                          <TableCell className="text-right font-mono text-[11px] tabular-nums text-muted-foreground">{fmtQty(r.min)}</TableCell>
                          <TableCell className="text-right font-mono text-[11px] tabular-nums text-muted-foreground">{fmtQty(r.max)}</TableCell>
                          <TableCell className="text-right font-mono text-[12px] tabular-nums" data-testid="inv-reorden-cobertura">
                            {r.coverage_days ? <>{fmtQty(r.coverage_days)} <span className="text-muted-foreground">días</span></> : '—'}
                            {r.article_coverage_days && r.article_coverage_days !== r.coverage_days && (
                              <div className="text-[10px] text-muted-foreground" title="Existencia libre y consumo del artículo en todos los almacenes">Artículo: {fmtQty(r.article_coverage_days)} días</div>
                            )}
                            {r.lead_time_days !== null && r.lead_time_days !== undefined && (
                              <div className={cn('text-[10px]', r.coverage_below_lead_time ? 'font-medium text-amber-700' : 'text-muted-foreground')}
                                title={r.coverage_below_lead_time ? 'La existencia libre del artículo cubre menos días que el tiempo de entrega del proveedor habitual' : 'Tiempo de entrega del proveedor habitual'}>
                                Entrega: {r.lead_time_days} días{r.coverage_below_lead_time ? ' · no alcanza' : ''}
                              </div>
                            )}
                          </TableCell>
                          <TableCell>
                            <div className="flex items-center gap-2">
                              <div className="hidden h-2 w-16 overflow-hidden rounded-full bg-muted sm:block">
                                <div className={cn('h-full rounded-full', toneDot(meta.tone))} style={{ width: `${pct}%` }} />
                              </div>
                              <span className={cn('rounded-full border px-1.5 py-0.5 text-[10px] font-medium', toneBadge(meta.tone))}>{meta.label}</span>
                            </div>
                          </TableCell>
                          <TableCell className="text-right font-mono text-[12px] tabular-nums">
                            {Number(r.suggestion) > 0 ? (
                              <span className="text-primary">{fmtQty(r.suggestion, r.unit)}{r.suggestion_purchase_units && r.purchase_unit ? <div className="text-[10px] text-muted-foreground">{r.suggestion_purchase_units} {r.purchase_unit}</div> : null}</span>
                            ) : '—'}
                            {r.open_requests > 0 && <div className="text-[10px] text-amber-700">solicitud en proceso</div>}
                          </TableCell>
                          <TableCell className="whitespace-nowrap text-right">
                            {puedeSugerir && (
                              <Button variant="outline" size="sm" className="h-7 gap-1.5 text-[11px]" disabled={busy} onClick={() => sugerir(r)} data-testid="inv-reorden-sugerir">
                                <ShoppingCart className="h-3 w-3" /> Sugerir compra
                              </Button>
                            )}
                            {r.open_requests > 0 && puedeIr('compras') && onNavigate && (
                              <Button variant="ghost" size="sm" className="h-7 px-2 text-[11px]" onClick={() => onNavigate('compras')}>Ver compras</Button>
                            )}
                            {permisos.planificar && (
                              <Button variant="ghost" size="sm" className="h-7 px-2" title="Editar punto de reorden" onClick={() => setPunto(r)}><Pencil className="h-3 w-3" /></Button>
                            )}
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              )}
              {permisos.planificar && x.skus_sin_punto.length > 0 && (
                <div className="border-t bg-muted/10 px-4 py-3 sm:px-5">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Artículos activos sin punto de reorden</p>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {x.skus_sin_punto.map((s) => (
                      <Button key={s.id} variant="outline" size="sm" className="h-7 gap-1 text-[11px]" onClick={() => setPunto({ sku_id: s.id, sku_code: s.code, sku_name: s.name, unit: s.unit })}>
                        <Plus className="h-3 w-3" /> {s.code}
                      </Button>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </QueryState>
      </div>

      <div className="shrink-0 border-t bg-card px-4 py-2 sm:px-5">
        <p className="text-[11px] text-muted-foreground">{d?.items?.length ?? 0} punto(s) · críticos {d?.counts?.critico ?? 0} · por reordenar {d?.counts?.reorden ?? 0} · cubiertos {d?.counts?.ok ?? 0}</p>
      </div>
      <PuntoDialog punto={punto} onOpenChange={(o) => !o && setPunto(null)} />
    </div>
  );
};

export default Reorden;
