import { useState } from 'react';
import { Search, RotateCcw, Lock, PackageSearch, ChevronRight, Plus } from 'lucide-react';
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
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { cn } from '@/lib/utils';
import { STOCK_STATES, STOCK_STATE_ORDER, fmtQty, fmtMoney, fmtCaducidad } from './meta';
import { StateBadge, toneDot } from './shared';
import { AvisoConteoCiego, QueryState, Vacio, CargarMas, ExportarCsv } from './ui';
import { useDebounced, useInvQuery, usePaginado } from './useInventario';

const Existencias = ({ canMove, onSelectLot, onSelectSku, onRegisterMovimiento }) => {
  const [search, setSearch] = useState('');
  const [warehouse, setWarehouse] = useState('all');
  const [state, setState] = useState('all');
  const q = useDebounced(search.trim());
  const params = new URLSearchParams({ limit: '200' });
  if (q) params.set('q', q);
  if (warehouse !== 'all') params.set('warehouse_id', warehouse);
  if (state !== 'all') params.set('estado', state);
  const lista = usePaginado(`/inventario/existencias?${params}`);
  const exportar = new URLSearchParams(params);
  exportar.delete('limit');
  const catalogos = useInvQuery('/inventario/catalogos');
  const almacenes = catalogos.data?.almacenes ?? [];

  const hasFilters = search.trim() !== '' || warehouse !== 'all' || state !== 'all';
  const clear = () => { setSearch(''); setWarehouse('all'); setState('all'); };
  const d = lista.data;
  const conCostos = !!d?.costs?.method;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* Barra de filtros */}
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b bg-card px-4 py-2.5 sm:px-5">
        <div className="relative min-w-[180px] flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar artículo, lote, almacén o ubicación…"
            className="h-8 pl-8 text-xs"
            data-testid="inv-existencias-buscar"
          />
        </div>
        <Select value={warehouse} onValueChange={setWarehouse}>
          <SelectTrigger aria-label="Filtrar por almacén" className="h-8 w-[190px] text-xs"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Todos los almacenes</SelectItem>
            {almacenes.map((w) => <SelectItem key={w.id} value={w.id}>{w.name}{w.active ? '' : ' (inactivo)'}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={state} onValueChange={setState}>
          <SelectTrigger aria-label="Filtrar por estado" className="h-8 w-[150px] text-xs"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Todos los estados</SelectItem>
            {STOCK_STATE_ORDER.map((s) => <SelectItem key={s} value={s}>{STOCK_STATES[s].label}</SelectItem>)}
          </SelectContent>
        </Select>
        {hasFilters && (
          <Button variant="ghost" size="sm" className="h-8 gap-1.5 px-2 text-xs text-muted-foreground" onClick={clear}>
            <RotateCcw className="h-3 w-3" /> Limpiar
          </Button>
        )}
        <ExportarCsv path={`/inventario/existencias.csv?${exportar}`} nombre="existencias.csv" testId="inv-existencias-csv" />
      </div>

      {/* Leyenda de estados */}
      <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-1.5 border-b bg-muted/20 px-4 py-2 sm:px-5">
        {STOCK_STATE_ORDER.map((s) => (
          <span key={s} className="inline-flex items-center gap-1.5 text-[11px] text-muted-foreground">
            <span className={cn('h-2 w-2 rounded-full', toneDot(STOCK_STATES[s].tone))} />
            {STOCK_STATES[s].label}
          </span>
        ))}
        <span className="text-[11px] text-muted-foreground">· «Reservado» = porción comprometida por reservas de órdenes (asignación FEFO informativa).</span>
      </div>

      {!canMove && (
        <div className="flex shrink-0 items-center gap-2 border-b bg-amber-50 px-4 py-2 sm:px-5">
          <Lock className="h-3.5 w-3.5 text-amber-700" />
          <p className="text-[11px] text-amber-700">
            Perfil de solo lectura: puedes consultar existencias y abrir el detalle de lote. Las acciones de movimiento no están disponibles para tu perfil.
          </p>
        </div>
      )}

      {/* Tabla */}
      <div className="min-h-0 flex-1 overflow-auto">
        <AvisoConteoCiego aviso={lista.data?.blind_count} />
        <QueryState query={lista}>
          {() => (lista.items.length === 0 ? (
            <Vacio
              icon={PackageSearch}
              title={hasFilters ? 'Ninguna existencia coincide con los filtros' : 'Sin existencias registradas'}
              description="Las existencias nacen de recepciones y cambian solo por movimientos. Ajusta la búsqueda o limpia los filtros."
              action={hasFilters ? <Button variant="outline" size="sm" className="mt-4 gap-1.5 bg-card" onClick={clear}><RotateCcw className="h-3.5 w-3.5" /> Limpiar filtros</Button> : null}
            />
          ) : (
            <Table>
              <TableHeader className="sticky top-0 bg-card">
                <TableRow>
                  <TableHead className="text-xs">Artículo</TableHead>
                  <TableHead className="text-xs">Almacén</TableHead>
                  <TableHead className="text-xs">Ubicación</TableHead>
                  <TableHead className="text-xs">Lote</TableHead>
                  <TableHead className="text-xs">Estado</TableHead>
                  <TableHead className="text-right text-xs">Cantidad</TableHead>
                  <TableHead className="text-right text-xs">Reservado</TableHead>
                  {conCostos && <TableHead className="text-right text-xs">Valor</TableHead>}
                  <TableHead className="text-xs">Caducidad</TableHead>
                  <TableHead className="w-8" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {lista.items.map((e) => (
                  <TableRow
                    key={`${e.lot.id}|${e.warehouse.id}`}
                    data-testid="inv-existencia-fila"
                    className="cursor-pointer hover:bg-muted/40"
                    onClick={() => onSelectLot && onSelectLot(e.lot.id)}
                  >
                    <TableCell>
                      <button onClick={(ev) => { ev.stopPropagation(); onSelectSku && onSelectSku(e.sku.id); }} className="text-left">
                        <div className="font-mono text-[11px] text-primary hover:underline">{e.sku.code}</div>
                        <div className="truncate text-[12px] font-medium text-foreground hover:text-primary">{e.sku.name}</div>
                      </button>
                    </TableCell>
                    <TableCell className="text-[12px] text-foreground/80">{e.warehouse.name}</TableCell>
                    <TableCell className="font-mono text-[11px] text-foreground/80">{e.location?.code ?? '—'}</TableCell>
                    <TableCell className="font-mono text-[11px] text-foreground/80">{e.lot.code}</TableCell>
                    <TableCell><StateBadge state={e.state} /></TableCell>
                    <TableCell className="text-right font-mono text-[12px] tabular-nums text-foreground">{fmtQty(e.on_hand, e.sku.unit)}</TableCell>
                    <TableCell className="text-right font-mono text-[11px] tabular-nums text-blue-700">{Number(e.reserved) > 0 ? fmtQty(e.reserved) : '—'}</TableCell>
                    {/* AUD-36: una posición sin costo no vale $0: se dice «Sin costo». */}
                    {conCostos && (e.value === null
                      ? <TableCell className="text-right text-[11px] font-medium text-amber-700">Sin costo</TableCell>
                      : <TableCell className="text-right font-mono text-[12px] tabular-nums text-foreground">{fmtMoney(e.value)}</TableCell>)}
                    <TableCell className={cn('text-[11px]', e.lot.days_to_expiry !== null && e.lot.days_to_expiry < 0 ? 'text-red-700' : 'text-muted-foreground')}>{fmtCaducidad(e.lot.expires_at)}</TableCell>
                    <TableCell className="text-muted-foreground"><ChevronRight className="h-4 w-4" /></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ))}
        </QueryState>
        <CargarMas nextCursor={lista.nextCursor} onClick={lista.cargarMas} loading={lista.cargandoMas} />
      </div>

      <div className="flex shrink-0 items-center justify-between border-t bg-card px-4 py-2 sm:px-5">
        <p className="text-[11px] text-muted-foreground" data-testid="inv-existencias-pie">
          {lista.items.length} de {d?.total ?? 0} posiciones{conCostos ? ` · valor filtrado ${fmtMoney(d.value_total)}` : ''}
          {conCostos && d.sin_costo > 0 ? ` (${d.sin_costo === 1 ? 'una posición sin costo no suma' : `${d.sin_costo} posiciones sin costo no suman`})` : ''} · el stock no se edita directamente
        </p>
        <Button variant="outline" size="sm" className="h-8 gap-1.5" disabled={!canMove} onClick={() => canMove && onRegisterMovimiento && onRegisterMovimiento()}>
          {canMove ? <Plus className="h-3.5 w-3.5" /> : <Lock className="h-3.5 w-3.5" />} Registrar movimiento
        </Button>
      </div>
    </div>
  );
};

export default Existencias;
