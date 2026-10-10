import { useEffect, useState } from 'react';
import { Search, RotateCcw, Plus, Lock, ArrowLeftRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table';
import { cn } from '@/lib/utils';
import { MOVEMENT_KINDS, MOVEMENT_KIND_ORDER, fmtSigned, fmtDateTime } from './meta';
import { MovementBadge } from './shared';
import { AvisoConteoCiego, QueryState, Vacio, CargarMas, ExportarCsv } from './ui';
import { useDebounced, useInvQuery, usePaginado, usePermisos } from './useInventario';
import { origenTexto } from './LoteDetalle';
import MovimientoSheet from './MovimientoSheet';
import ConsumoSheet from './ConsumoSheet';
import CorregirCaptura, { KINDS_CORREGIBLES } from './CorregirCaptura';
import CorregirConsumo from './CorregirConsumo';

const Movimientos = ({ onSelectLot, registerSignal = 0, onNavigate }) => {
  const permisos = usePermisos();
  const [corregir, setCorregir] = useState(null);
  const [corregirConsumo, setCorregirConsumo] = useState(null);
  const [search, setSearch] = useState('');
  const [type, setType] = useState('all');
  const [warehouse, setWarehouse] = useState('all');
  const [desde, setDesde] = useState('');
  const [hasta, setHasta] = useState('');
  const [sheetOpen, setSheetOpen] = useState(false);
  const [consumo, setConsumo] = useState(false);
  const q = useDebounced(search.trim());
  const params = new URLSearchParams({ limit: '100' });
  if (q) params.set('q', q);
  if (type !== 'all') params.set('tipo', type);
  if (warehouse !== 'all') params.set('warehouse_id', warehouse);
  // Rango de días (zona del laboratorio); uno invertido no se envía.
  const rangoValido = !desde || !hasta || desde <= hasta;
  if (desde && rangoValido) params.set('dia_desde', desde);
  if (hasta && rangoValido) params.set('dia_hasta', hasta);
  const lista = usePaginado(`/inventario/kardex?${params}`);
  const exportar = new URLSearchParams(params);
  exportar.delete('limit');
  const catalogos = useInvQuery('/inventario/catalogos');
  const puedeRegistrar = permisos.transferir || permisos.ajustar || permisos.consumir || permisos.recibir;

  // Abrir el registro al recibir la señal desde Existencias.
  useEffect(() => {
    if (registerSignal > 0 && puedeRegistrar) setSheetOpen(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [registerSignal]);

  const hasFilters = search.trim() !== '' || type !== 'all' || warehouse !== 'all' || desde !== '' || hasta !== '';
  const clear = () => { setSearch(''); setType('all'); setWarehouse('all'); setDesde(''); setHasta(''); };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b bg-card px-4 py-2.5 sm:px-5">
        <div className="relative min-w-[180px] flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar artículo, lote, orden, UP, responsable…" className="h-8 pl-8 text-xs" />
        </div>
        <Select value={type} onValueChange={setType}>
          <SelectTrigger aria-label="Filtrar por tipo" className="h-8 w-[160px] text-xs"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Todos los tipos</SelectItem>
            {MOVEMENT_KIND_ORDER.map((t) => <SelectItem key={t} value={t}>{MOVEMENT_KINDS[t].label}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={warehouse} onValueChange={setWarehouse}>
          <SelectTrigger aria-label="Filtrar por almacén" className="h-8 w-[170px] text-xs"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Todos los almacenes</SelectItem>
            {(catalogos.data?.almacenes ?? []).map((w) => <SelectItem key={w.id} value={w.id}>{w.name}</SelectItem>)}
          </SelectContent>
        </Select>
        <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
          <span>Del</span>
          <Input type="date" value={desde} onChange={(e) => setDesde(e.target.value)} className="h-8 w-[136px] text-xs" aria-label="Desde el día" data-testid="inv-mov-desde" />
          <span>al</span>
          <Input type="date" value={hasta} onChange={(e) => setHasta(e.target.value)} className={cn('h-8 w-[136px] text-xs', !rangoValido && 'border-red-400')}
            aria-label="Hasta el día" data-testid="inv-mov-hasta" />
        </div>
        {hasFilters && (
          <Button variant="ghost" size="sm" className="h-8 gap-1.5 px-2 text-xs text-muted-foreground" onClick={clear}>
            <RotateCcw className="h-3 w-3" /> Limpiar
          </Button>
        )}
        <ExportarCsv path={`/inventario/kardex.csv?${exportar}`} nombre="kardex.csv" testId="inv-kardex-csv" />
        <Button size="sm" className="h-8 gap-1.5" disabled={!puedeRegistrar} onClick={() => setSheetOpen(true)} data-testid="inv-mov-nuevo">
          {puedeRegistrar ? <Plus className="h-3.5 w-3.5" /> : <Lock className="h-3.5 w-3.5" />} Nuevo movimiento
        </Button>
      </div>

      <div className="flex shrink-0 items-center gap-2 border-b bg-muted/20 px-4 py-2 sm:px-5">
        <Lock className="h-3.5 w-3.5 text-muted-foreground" />
        <p className="text-[11px] text-muted-foreground">
          Registro append-only: los movimientos no se editan ni eliminan. Cada uno muestra su documento de origen (recepción, OC, transferencia, consumo de UP, merma o conteo).
        </p>
      </div>

      <div className="min-h-0 flex-1 overflow-auto">
        <AvisoConteoCiego aviso={lista.data?.blind_count} />
        <QueryState query={lista}>
          {() => (lista.items.length === 0 ? (
            <Vacio icon={ArrowLeftRight} title="Ningún movimiento coincide con los filtros"
              description="Ajusta la búsqueda o limpia los filtros para ver el historial append-only de movimientos."
              action={hasFilters ? <Button variant="outline" size="sm" className="mt-4 gap-1.5 bg-card" onClick={clear}><RotateCcw className="h-3.5 w-3.5" /> Limpiar filtros</Button> : null} />
          ) : (
            <Table>
              <TableHeader className="sticky top-0 bg-card">
                <TableRow>
                  <TableHead className="text-xs">Fecha</TableHead>
                  <TableHead className="text-xs">Tipo</TableHead>
                  <TableHead className="text-xs">Material / Lote</TableHead>
                  <TableHead className="text-xs">Almacén</TableHead>
                  <TableHead className="text-right text-xs">Cantidad</TableHead>
                  <TableHead className="text-xs">Responsable</TableHead>
                  <TableHead className="text-xs">Origen</TableHead>
                  {permisos.ajustar && <TableHead className="text-xs"><span className="sr-only">Corregir</span></TableHead>}
                </TableRow>
              </TableHeader>
              <TableBody>
                {lista.items.map((m) => (
                  <TableRow key={m.id} data-testid="inv-mov-fila" className="cursor-pointer hover:bg-muted/40" onClick={() => onSelectLot && onSelectLot(m.lot_id)}>
                    <TableCell className="whitespace-nowrap text-[11px] text-foreground/80">{fmtDateTime(m.at)}</TableCell>
                    <TableCell><MovementBadge type={m.kind} /></TableCell>
                    <TableCell>
                      <div className="truncate text-[12px] font-medium text-foreground">{m.sku_name}</div>
                      <div className="font-mono text-[10px] text-muted-foreground">{m.lot_code}</div>
                    </TableCell>
                    <TableCell className="text-[11px] text-foreground/80">
                      {m.warehouse_name}
                      {m.origin?.transfer && <div className="text-[10px] text-muted-foreground">{m.origin.transfer.direction === 'salida' ? '→' : '←'} {m.origin.transfer.counterpart_name}</div>}
                    </TableCell>
                    <TableCell className={cn('text-right font-mono text-[12px] tabular-nums', m.quantity.startsWith('-') ? 'text-red-700' : 'text-emerald-700')}>
                      {fmtSigned(m.quantity)} <span className="text-muted-foreground">{m.unit}</span>
                    </TableCell>
                    <TableCell className="text-[11px] text-foreground/80">{m.origin?.staff || m.actor}</TableCell>
                    <TableCell className="max-w-[260px] truncate text-[11px] text-muted-foreground" title={origenTexto(m)}>{origenTexto(m)}</TableCell>
                    {permisos.ajustar && (
                      <TableCell className="text-right">
                        {KINDS_CORREGIBLES.has(m.kind) && (
                          <Button size="sm" variant="ghost" className="h-6 px-2 text-[11px]" data-testid="inv-mov-corregir"
                            onClick={(e) => { e.stopPropagation(); setCorregir(m.id); }}>Corregir</Button>
                        )}
                        {m.kind === 'consumo' && m.origin?.consumption?.id && (
                          <Button size="sm" variant="ghost" className="h-6 px-2 text-[11px]" data-testid="inv-mov-corregir-consumo"
                            onClick={(e) => { e.stopPropagation(); setCorregirConsumo(m.origin.consumption.id); }}>Corregir</Button>
                        )}
                      </TableCell>
                    )}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ))}
        </QueryState>
        <CargarMas nextCursor={lista.nextCursor} onClick={lista.cargarMas} loading={lista.cargandoMas} />
      </div>

      <div className="shrink-0 border-t bg-card px-4 py-2 sm:px-5">
        <p className="text-[11px] text-muted-foreground">{lista.items.length} movimiento(s) cargado(s){lista.nextCursor ? ' · hay más' : ''} · zona horaria {lista.data?.timezone ?? '—'}</p>
      </div>

      <MovimientoSheet open={sheetOpen} onOpenChange={setSheetOpen} onNavigate={onNavigate} onConsumo={() => setConsumo(true)} />
      <ConsumoSheet open={consumo} onOpenChange={setConsumo} />
      {corregir && <CorregirCaptura movementId={corregir} onClose={() => setCorregir(null)} />}
      {corregirConsumo && <CorregirConsumo consumptionId={corregirConsumo} onClose={() => setCorregirConsumo(null)} />}
    </div>
  );
};

export default Movimientos;
