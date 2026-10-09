import { useState } from 'react';
import { History } from 'lucide-react';
import { Input } from '@/components/ui/input';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table';
import { fmtQty, fmtDate, fmtDateTime } from './meta';
import { AvisoConteoCiego, QueryState, Vacio, CargarMas, ExportarCsv } from './ui';
import { useInvQuery, usePaginado } from './useInventario';

const RE_DIA = /^\d{4}-\d{2}-\d{2}$/;

// Saldo por posición (artículo × lote × almacén) al cierre de un día del laboratorio: la suma de los movimientos del libro
// mayor hasta ese momento. Solo cantidades: el valor a una fecha depende del método de costeo y del cierre de periodos
// (decisiones abiertas D11 y D12).
export default function SaldosFecha() {
  const [fecha, setFecha] = useState('');
  const [warehouse, setWarehouse] = useState('all');
  const catalogos = useInvQuery('/inventario/catalogos');
  const params = new URLSearchParams({ limit: '200' });
  if (RE_DIA.test(fecha)) params.set('fecha', fecha);
  if (warehouse !== 'all') params.set('warehouse_id', warehouse);
  const lista = usePaginado(RE_DIA.test(fecha) ? `/inventario/saldos?${params}` : null);
  const exportar = new URLSearchParams(params);
  exportar.delete('limit');

  return (
    <div className="mt-6 rounded-xl border bg-card p-4" data-testid="inv-saldos-fecha">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="flex items-center gap-2"><History className="h-4 w-4 text-primary" /><h3 className="text-sm font-semibold">Saldo a una fecha</h3></div>
          <p className="mt-0.5 text-[11px] text-muted-foreground">
            Existencia de cada lote y almacén al cierre del día, reconstruida desde el libro mayor. Solo cantidades: el valor a una fecha está pendiente de decidir el método de costeo y el cierre de periodos.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Input type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} className="h-8 w-[150px] text-xs" aria-label="Saldo al cierre del día" data-testid="inv-saldos-fecha-dia" />
          <Select value={warehouse} onValueChange={setWarehouse}>
            <SelectTrigger aria-label="Filtrar por almacén" className="h-8 w-[180px] text-xs"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todos los almacenes</SelectItem>
              {(catalogos.data?.almacenes ?? []).map((w) => <SelectItem key={w.id} value={w.id}>{w.name}</SelectItem>)}
            </SelectContent>
          </Select>
          {RE_DIA.test(fecha) && <ExportarCsv path={`/inventario/saldos.csv?${exportar}`} nombre={`saldos-al-${fecha}.csv`} testId="inv-saldos-csv" />}
        </div>
      </div>
      {!RE_DIA.test(fecha) ? (
        <p className="mt-3 text-[11px] text-muted-foreground">Elige un día para consultar el saldo al cierre de ese día.</p>
      ) : (
        <div className="mt-3">
          <AvisoConteoCiego aviso={lista.data?.blind_count} />
          <QueryState query={lista}>
            {(d) => (lista.items.length === 0 ? (
              <Vacio icon={History} title="Sin existencias a esa fecha" description="Ningún lote tenía saldo al cierre de ese día con los filtros elegidos." />
            ) : (
              <>
                <p className="mb-2 text-[11px] text-muted-foreground" data-testid="inv-saldos-resumen">
                  {d.total} posición(es) al cierre del {fmtDate(d.fecha)} ({d.timezone}).
                </p>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="text-xs">Artículo</TableHead>
                      <TableHead className="text-xs">Lote</TableHead>
                      <TableHead className="text-xs">Almacén</TableHead>
                      <TableHead className="text-right text-xs">Existencia</TableHead>
                      <TableHead className="text-xs">Último movimiento</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {lista.items.map((s) => (
                      <TableRow key={`${s.lot.id}|${s.warehouse.id}`} data-testid="inv-saldo-fila">
                        <TableCell>
                          <div className="font-mono text-[11px] text-primary">{s.sku.code}</div>
                          <div className="truncate text-[12px] text-foreground">{s.sku.name}</div>
                        </TableCell>
                        <TableCell className="font-mono text-[11px] text-foreground/80">{s.lot.code}</TableCell>
                        <TableCell className="text-[12px] text-foreground/80">{s.warehouse.name}</TableCell>
                        <TableCell className="text-right font-mono text-[12px] tabular-nums text-foreground">{fmtQty(s.on_hand, s.sku.unit)}</TableCell>
                        <TableCell className="text-[11px] text-muted-foreground">{fmtDateTime(s.last_movement_at)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
                <CargarMas nextCursor={lista.nextCursor} onClick={lista.cargarMas} loading={lista.cargandoMas} />
              </>
            ))}
          </QueryState>
        </div>
      )}
    </div>
  );
}
