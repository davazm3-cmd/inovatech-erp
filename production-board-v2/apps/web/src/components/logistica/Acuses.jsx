import { useMemo, useState } from 'react';
import { ClipboardCheck, Search, RotateCcw, CheckCircle2, Camera } from 'lucide-react';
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
import { useApiQuery } from '@/lib/useApi';
import { useConfirmar } from '@/components/ui/confirmar';
import { cn } from '@/lib/utils';
import { VistaApi, EntregaBadge, ResguardoAviso, DotBadge, EmptyState, money, fechaHora, useLogistica, useAccion } from './shared';

const CIERRE = {
  cerrado: { label: 'Cerrado', tone: 'emerald' },
  pendiente: { label: 'Pendiente', tone: 'amber' },
};

// Acuses (SPEC-LOGISTICA RL-31): un acuse por salida a ruta; se cierra al entregar o devolver todos sus bultos.
// La devolución («No entregado») se registra en Entregas (RL-43); aquí solo se cierra.
const Acuses = () => {
  const { permisos } = useLogistica();
  const query = useApiQuery('/logistica/acuses');
  const { ejecutar, busy } = useAccion(query.reload);
  // H-116: cerrar un acuse pide confirmación (no se deshace); el servidor exige entregados + devueltos = cargados.
  const { pedir, confirmacion } = useConfirmar();
  const [search, setSearch] = useState('');
  const [estadoFiltro, setEstadoFiltro] = useState('all');
  const [verCerrados, setVerCerrados] = useState(false);
  const operar = Boolean(permisos.operar);

  const items = useMemo(() => query.data?.items ?? [], [query.data]);
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((r) => {
      if (!verCerrados && r.cierre === 'cerrado') return false;
      if (estadoFiltro !== 'all' && r.status !== estadoFiltro) return false;
      if (q) return [r.code, r.shipment_code, ...(r.folios ?? []), r.destino, r.route_code].join(' ').toLowerCase().includes(q);
      return true;
    });
  }, [items, search, estadoFiltro, verCerrados]);
  const total = verCerrados ? items.length : items.filter((r) => r.cierre !== 'cerrado').length;
  const cerrados = items.filter((r) => r.cierre === 'cerrado').length;
  const hasFilters = search.trim() !== '' || estadoFiltro !== 'all';
  const clear = () => { setSearch(''); setEstadoFiltro('all'); };

  return (
    <>
    <VistaApi query={query} label="Cargando acuses de entrega…" restrictedTitle="Acuses restringidos">
      {(d) => (
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b bg-card px-4 py-2.5 sm:px-5">
            <h2 className="text-[15px] font-semibold text-foreground">Acuses</h2>
            <Button variant={verCerrados ? 'default' : 'outline'} size="sm" className="ml-auto h-9 text-xs" onClick={() => setVerCerrados((x) => !x)}>
              {verCerrados ? 'Ocultar cerrados' : `Ver cerrados (${cerrados})`}
            </Button>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2 border-b bg-muted/20 px-4 py-2 sm:px-5">
            <div className="relative min-w-[200px] flex-1">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar acuse, envío, folio o ruta…" className="h-9 pl-8 text-xs" aria-label="Buscar acuses" />
            </div>
            <label className="flex items-center gap-1.5 text-[12px] text-muted-foreground">
              Estado:
              <Select value={estadoFiltro} onValueChange={setEstadoFiltro}>
                <SelectTrigger aria-label="Filtrar por estado" className="h-9 w-[180px] text-xs"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Todos los estados</SelectItem>
                  <SelectItem value="en_ruta">En ruta (pendiente)</SelectItem>
                  <SelectItem value="entregado">Entregado</SelectItem>
                  <SelectItem value="parcial">Parcial</SelectItem>
                  <SelectItem value="devuelto">Devuelto</SelectItem>
                  <SelectItem value="incidencia">Incidencia</SelectItem>
                </SelectContent>
              </Select>
            </label>
            {hasFilters && (
              <Button variant="ghost" size="sm" className="h-9 gap-1.5 px-2 text-xs text-muted-foreground" onClick={clear}>
                <RotateCcw className="h-3 w-3" /> Quitar filtros
              </Button>
            )}
            <span className="ml-auto text-[11px] text-muted-foreground">
              Mostrando {filtered.length} de {total}{d.caja_visible ? '' : ' · importes de cobro solo con permiso de caja'}
            </span>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto">
            {filtered.length === 0 ? (
              <EmptyState icon={ClipboardCheck} title={hasFilters ? 'Ningún acuse coincide con los filtros' : 'Sin acuses abiertos'}
                description="Cada salida a ruta (Cargar en Entregas) genera un acuse que se cierra al entregar o devolver todos sus bultos." />
            ) : (
              <Table>
                <TableHeader className="sticky top-0 bg-card">
                  <TableRow>
                    <TableHead className="text-xs">Acuse · folio</TableHead>
                    <TableHead className="text-xs">Destino</TableHead>
                    <TableHead className="text-xs">Ruta</TableHead>
                    <TableHead className="text-center text-xs">Bultos / Recibidos</TableHead>
                    <TableHead className="text-xs">Estado</TableHead>
                    <TableHead className="text-right text-xs">Cobro</TableHead>
                    <TableHead className="text-xs">Evidencia</TableHead>
                    <TableHead className="text-xs">Cierre</TableHead>
                    <TableHead className="text-right text-xs">Acciones</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filtered.map((r) => (
                    <TableRow key={r.id} data-testid={`acuse-${r.code}`}>
                      <TableCell className="font-mono text-[11px] text-muted-foreground">{r.code}<p className="text-foreground">{(r.folios ?? []).join(', ')}</p><p>{r.shipment_code}</p></TableCell>
                      <TableCell className="text-[12px] font-medium text-foreground">{r.destino}<p className="text-[10px] font-normal text-muted-foreground">Recibe: {r.received_by ?? '—'}</p><ResguardoAviso resguardo={r.resguardo} className="mt-1 font-normal" /></TableCell>
                      <TableCell className="font-mono text-[11px] text-foreground/80">{r.route_code}<p className="font-sans text-[10px] text-muted-foreground">{r.courier}</p></TableCell>
                      <TableCell className="text-center font-mono text-[11px] tabular-nums">
                        <span className={cn(r.delivered_count < r.packages_count && r.delivered_count > 0 ? 'text-violet-600' : 'text-foreground')}>{r.delivered_count}/{r.packages_count}</span>
                        {r.returned_count > 0 && <p className="text-[10px] text-orange-700">{r.returned_count} devuelto(s)</p>}
                      </TableCell>
                      <TableCell><EntregaBadge estado={r.status} /></TableCell>
                      <TableCell className="text-right font-mono text-[12px] tabular-nums">
                        {!r.efectivo ? <span className="text-muted-foreground">—</span> : r.efectivo.map((x) => (
                          <p key={x.folio} className="text-amber-700">{x.amount ? money(x.amount) : x.folio}</p>
                        ))}
                      </TableCell>
                      <TableCell>
                        {r.evidencias > 0 ? <span className="inline-flex items-center gap-1 text-[11px] text-foreground/80"><Camera className="h-3 w-3" /> {r.evidencias} archivo(s)</span>
                          : <span className="text-[11px] text-muted-foreground">Sin evidencia</span>}
                        {r.return_reason && <p className="text-[10px] text-orange-700">Devolución: {r.return_reason}</p>}
                      </TableCell>
                      <TableCell>
                        <DotBadge tone={CIERRE[r.cierre].tone}>{CIERRE[r.cierre].label}</DotBadge>
                        {r.closed_at && <p className="text-[10px] text-muted-foreground">{fechaHora(r.closed_at)}</p>}
                      </TableCell>
                      <TableCell className="text-right">
                        <Button variant="ghost" size="sm" className="h-9 gap-1 px-2 text-[11px] text-emerald-700 hover:bg-emerald-50" data-testid={`cerrar-${r.code}`}
                          disabled={r.cierre === 'cerrado' || r.pendientes > 0 || !operar || busy}
                          title={r.pendientes > 0 ? 'Quedan bultos con el mensajero' : undefined}
                          onClick={() => pedir({
                            titulo: `¿Cerrar el acuse ${r.code}?`,
                            descripcion: `Queda cerrado con ${r.delivered_count} de ${r.packages_count} bulto(s) entregado(s)${r.returned_count > 0 ? ` y ${r.returned_count} devuelto(s)` : ''}, y ya no admite cambios.`,
                            confirmar: 'Cerrar acuse',
                            accion: () => ejecutar(`/logistica/acuses/${r.id}/cierre`, { expected_revision: r.revision }, { success: `${r.code} cerrado` }),
                          })}>
                          <CheckCircle2 className="h-3 w-3" /> Cerrar acuse
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </div>
        </div>
      )}
    </VistaApi>
    {confirmacion}
    </>
  );
};

export default Acuses;
