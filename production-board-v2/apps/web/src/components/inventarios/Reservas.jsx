import { useState } from 'react';
import { Search, RotateCcw, BookmarkCheck, ShieldCheck, ShieldAlert, XCircle, Loader2 } from 'lucide-react';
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
import { RESERVATION_STATUS, fmtQty, fmtDateTime } from './meta';
import { toneBadge } from './shared';
import { QueryState, Vacio, CargarMas, MotivoDialog } from './ui';
import { useDebounced, useInvCommand, useInvQuery, usePaginado, usePermisos } from './useInventario';

const ACCION = { cancelada: 'Cancelada', protegida: 'Protegida (faltante → reservada)', degradada: 'Pasó a faltante (existencia insuficiente)' };

// Reservas de material por orden y trabajo. Nacen de la receta congelada al enviar la orden (núcleo); aquí se consultan,
// se cancelan con motivo y se re-evalúan los faltantes cuando ya hay existencia libre que los cubre.
const Reservas = ({ onSelectSku }) => {
  const permisos = usePermisos();
  const [search, setSearch] = useState('');
  const [estado, setEstado] = useState('all');
  const [warehouse, setWarehouse] = useState('all');
  const [cancelar, setCancelar] = useState(null);
  const q = useDebounced(search.trim());
  const params = new URLSearchParams({ limit: '100' });
  if (q) params.set('q', q);
  if (estado !== 'all') params.set('estado', estado);
  if (warehouse !== 'all') params.set('warehouse_id', warehouse);
  const lista = usePaginado(`/inventario/reservas?${params}`);
  const catalogos = useInvQuery('/inventario/catalogos');
  const { run, busy } = useInvCommand();
  const hasFilters = search.trim() !== '' || estado !== 'all' || warehouse !== 'all';
  const clear = () => { setSearch(''); setEstado('all'); setWarehouse('all'); };
  const d = lista.data;

  const proteger = () => run('/inventario/reservas/proteccion', { warehouse_id: warehouse === 'all' ? null : warehouse },
    { success: (x) => (x.protected ? `${x.protected} de ${x.evaluated} faltante(s) quedaron reservadas` : `Se evaluaron ${x.evaluated} faltante(s); ninguna tiene existencia libre suficiente`) });
  // D3 (David, 2026-10-04): revisa lo protegido contra la existencia utilizable (p. ej. tras una caducidad): donde ya no cabe,
  // las reservas con la fecha compromiso más lejana pasan a faltante y Almacén recibe el aviso.
  const revisar = () => run('/inventario/reservas/revision', {},
    { success: (x) => (x.degraded ? `${x.degraded} reserva(s) pasaron a faltante por existencia insuficiente` : `Se revisaron ${x.evaluated} clave(s): todo lo protegido tiene existencia`) });
  const confirmarCancelacion = async (motivo) => {
    const r = await run(`/inventario/reservas/${cancelar.id}/cancelacion`, { reason: motivo }, { success: () => `Reserva de ${cancelar.sku_code} (${cancelar.folio}) cancelada` });
    if (r) setCancelar(null);
    return !!r;
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b bg-card px-4 py-2.5 sm:px-5">
        <div className="relative min-w-[180px] flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar artículo, orden, trabajo o dentista…" className="h-8 pl-8 text-xs" />
        </div>
        <Select value={estado} onValueChange={setEstado}>
          <SelectTrigger aria-label="Filtrar por estado" className="h-8 w-[150px] text-xs"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Todos los estados</SelectItem>
            {Object.entries(RESERVATION_STATUS).map(([k, v]) => <SelectItem key={k} value={k}>{v.label}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={warehouse} onValueChange={setWarehouse}>
          <SelectTrigger aria-label="Filtrar por almacén" className="h-8 w-[170px] text-xs"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Todos los almacenes</SelectItem>
            {(catalogos.data?.almacenes ?? []).map((w) => <SelectItem key={w.id} value={w.id}>{w.name}</SelectItem>)}
          </SelectContent>
        </Select>
        {hasFilters && (
          <Button variant="ghost" size="sm" className="h-8 gap-1.5 px-2 text-xs text-muted-foreground" onClick={clear}><RotateCcw className="h-3 w-3" /> Quitar filtros</Button>
        )}
      </div>

      <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-1.5 border-b bg-muted/20 px-4 py-2 sm:px-5">
        <BookmarkCheck className="h-3.5 w-3.5 text-muted-foreground" />
        <span className="text-[11px] text-muted-foreground">
          Reservas ligadas a orden y trabajo (nacen al aprobar la orden). Una reserva vigente compromete existencia sin consumirla; el surtido la cumple entregando el material a la custodia de producción del trabajo (todavía no es consumo).
        </span>
        {Object.entries(RESERVATION_STATUS).map(([k, v]) => (
          <span key={k} className={cn('rounded-full border px-1.5 py-0.5 text-[10px] font-medium', toneBadge(v.tone))}>{v.label}: {d?.counts?.[k] ?? 0}</span>
        ))}
      </div>

      <div className="min-h-0 flex-1 overflow-auto">
        <QueryState query={lista}>
          {() => (lista.items.length === 0 ? (
            <Vacio icon={BookmarkCheck} title={hasFilters ? 'Ninguna reserva coincide con los filtros' : 'Sin reservas'}
              description="Las reservas se generan al aprobar una orden con receta de materiales."
              action={hasFilters ? <Button variant="outline" size="sm" className="mt-4 gap-1.5 bg-card" onClick={clear}><RotateCcw className="h-3.5 w-3.5" /> Quitar filtros</Button> : null} />
          ) : (
            <Table>
              <TableHeader className="sticky top-0 bg-card">
                <TableRow>
                  <TableHead className="text-xs">Material</TableHead>
                  <TableHead className="text-xs">Almacén</TableHead>
                  <TableHead className="text-right text-xs">Reservado</TableHead>
                  <TableHead className="text-right text-xs">Surtido</TableHead>
                  <TableHead className="text-right text-xs">Pendiente</TableHead>
                  <TableHead className="text-xs">Orden / trabajo</TableHead>
                  <TableHead className="text-xs">{d.patients_visible ? 'Paciente · dentista' : 'Dentista'}</TableHead>
                  <TableHead className="text-xs">Estado</TableHead>
                  <TableHead className="text-xs">Fecha</TableHead>
                  {permisos.ajustar && <TableHead className="w-10" />}
                </TableRow>
              </TableHeader>
              <TableBody>
                {lista.items.map((r) => {
                  const meta = RESERVATION_STATUS[r.status] ?? { label: r.status, tone: 'slate' };
                  return (
                    <TableRow key={r.id} data-testid="inv-reserva-fila" className="cursor-pointer hover:bg-muted/40" onClick={() => onSelectSku && onSelectSku(r.sku_id, r.sku_code)}>
                      <TableCell>
                        <div className="truncate text-[12px] font-medium text-foreground">{r.sku_name}</div>
                        <div className="font-mono text-[10px] text-muted-foreground">{r.sku_code}</div>
                      </TableCell>
                      <TableCell className="text-[11px] text-foreground/80">{r.warehouse_code}</TableCell>
                      <TableCell className="text-right font-mono text-[12px] tabular-nums text-foreground">{fmtQty(r.quantity)} <span className="text-muted-foreground">{r.unit}</span></TableCell>
                      <TableCell className="text-right font-mono text-[12px] tabular-nums text-foreground/80">{fmtQty(r.fulfilled)}</TableCell>
                      <TableCell className={cn('text-right font-mono text-[12px] tabular-nums', Number(r.pending) > 0 && r.status !== 'cancelada' ? 'text-amber-700' : 'text-muted-foreground')}>{fmtQty(r.pending)}</TableCell>
                      <TableCell>
                        <div className="font-mono text-[11px] text-foreground">{r.folio}</div>
                        <div className="font-mono text-[10px] text-muted-foreground">{r.unit_code ?? `trabajo ${r.work_position}`}</div>
                      </TableCell>
                      <TableCell className="text-[11px] text-foreground/80">{d.patients_visible && r.patient ? <>{r.patient}<div className="text-[10px] text-muted-foreground">{r.dentist}</div></> : r.dentist}</TableCell>
                      <TableCell>
                        <span className={cn('rounded-full border px-1.5 py-0.5 text-[10px] font-medium', toneBadge(meta.tone))}>{meta.label}</span>
                        {r.last_action && <div className="mt-0.5 max-w-[180px] truncate text-[10px] text-muted-foreground" title={r.last_action.reason ?? ''}>{ACCION[r.last_action.action] ?? r.last_action.action} · {r.last_action.actor}</div>}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-[11px] text-muted-foreground">{fmtDateTime(r.created_at)}</TableCell>
                      {permisos.ajustar && (
                        <TableCell onClick={(e) => e.stopPropagation()}>
                          {['reservada', 'faltante'].includes(r.status) && (
                            <Button variant="ghost" size="sm" className="h-7 px-2 text-red-700" title="Cancelar reserva" onClick={() => setCancelar(r)} data-testid="inv-reserva-cancelar"><XCircle className="h-3.5 w-3.5" /></Button>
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
        <p className="text-[11px] text-muted-foreground">{lista.items.length} reserva(s) cargada(s) · una reserva vigente resta disponibilidad sin consumir existencia.</p>
        {(permisos.surtir || permisos.ajustar) && (
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" className="h-8 gap-1.5" disabled={busy} onClick={revisar} data-testid="inv-reservas-revisar"
              title="Pasa a faltante lo protegido que ya no tiene existencia utilizable (p. ej. tras una caducidad)">
              {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ShieldAlert className="h-3.5 w-3.5" />} Revisar reservas
            </Button>
            <Button variant="outline" size="sm" className="h-8 gap-1.5" disabled={busy} onClick={proteger} data-testid="inv-reservas-proteger">
              {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ShieldCheck className="h-3.5 w-3.5" />} Re-evaluar faltantes
            </Button>
          </div>
        )}
      </div>

      <MotivoDialog open={!!cancelar} onOpenChange={(o) => !o && setCancelar(null)} busy={busy} destructive title="Cancelar reserva" confirmLabel="Cancelar reserva"
        description={cancelar ? `${cancelar.sku_code} · ${fmtQty(cancelar.pending, cancelar.unit)} pendiente(s) de ${cancelar.folio}. La existencia comprometida queda libre; la orden no se modifica.` : ''}
        onConfirm={confirmarCancelacion} />
    </div>
  );
};

export default Reservas;
