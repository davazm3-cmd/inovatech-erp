import { useState } from 'react';
import { TrendingDown, Filter, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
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
import { fmtQty, fmtMoney, fmtDateTime } from './meta';
import { toneBadge } from './shared';
import { QueryState, Vacio, CargarMas } from './ui';
import { useInvQuery, usePaginado, usePermisos } from './useInventario';
import MovimientoSheet from './MovimientoSheet';
import Evidencias from './Evidencias';

const MOTIVO_TONE = { manipulacion: 'amber', caducidad: 'red', contaminacion: 'orange', mezclado: 'violet', equipo: 'slate', rechazo_calidad: 'red', remanente: 'teal' };

const GroupCard = ({ title, rows, costos }) => {
  const max = Math.max(1, ...rows.map((r) => Number(costos ? r.valor ?? 0 : r.registros)));
  return (
    <div className="rounded-xl border bg-card p-3">
      <h4 className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{title}</h4>
      <div className="mt-2 space-y-2">
        {rows.length === 0 && <p className="text-[11px] text-muted-foreground">Sin datos.</p>}
        {rows.map((r) => {
          const pct = Math.round((Number(costos ? r.valor ?? 0 : r.registros) / max) * 100);
          return (
            <div key={r.key} className="flex items-center gap-2">
              <span className="w-28 shrink-0 truncate text-[11px] text-foreground/80">{r.label}</span>
              <div className="h-2 flex-1 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-amber-400" style={{ width: `${pct}%` }} /></div>
              <span className="w-20 shrink-0 text-right font-mono text-[11px] tabular-nums text-foreground">{costos ? fmtMoney(r.valor ?? '0') : `${r.registros}`}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
};

const Merma = ({ onSelectLot, onNavigate }) => {
  const permisos = usePermisos();
  const [motivo, setMotivo] = useState('all');
  const [etapa, setEtapa] = useState('all');
  const [tecnico, setTecnico] = useState('all');
  const [kind, setKind] = useState('all');
  const [registrar, setRegistrar] = useState(false);
  const [abierta, setAbierta] = useState(null);
  const catalogos = useInvQuery('/inventario/catalogos');
  const cat = catalogos.data;
  const params = new URLSearchParams({ limit: '200' });
  if (motivo !== 'all') params.set('motivo', motivo);
  if (etapa !== 'all') params.set('station_id', etapa);
  if (tecnico !== 'all') params.set('staff_id', tecnico);
  if (kind !== 'all') params.set('kind', kind);
  const lista = usePaginado(`/inventario/mermas?${params}`);
  const hasFilters = motivo !== 'all' || etapa !== 'all' || tecnico !== 'all' || kind !== 'all';
  const clear = () => { setMotivo('all'); setEtapa('all'); setTecnico('all'); setKind('all'); };
  const d = lista.data;
  const costos = !!d?.costs?.method;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b bg-card px-4 py-2.5 sm:px-5">
        <Filter className="h-3.5 w-3.5 text-muted-foreground" />
        <Select value={motivo} onValueChange={setMotivo}>
          <SelectTrigger aria-label="Filtrar por motivo" className="h-8 w-[160px] text-xs"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Todos los motivos</SelectItem>
            {(cat?.motivos_merma ?? []).map((m) => <SelectItem key={m.code} value={m.code}>{m.label}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={etapa} onValueChange={setEtapa}>
          <SelectTrigger aria-label="Filtrar por etapa" className="h-8 w-[140px] text-xs"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Todas las etapas</SelectItem>
            {(cat?.estaciones ?? []).map((s) => <SelectItem key={s.id} value={s.id}>{s.label}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={tecnico} onValueChange={setTecnico}>
          <SelectTrigger aria-label="Filtrar por responsable" className="h-8 w-[170px] text-xs"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Todos los responsables</SelectItem>
            {(cat?.personal ?? []).map((p) => <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={kind} onValueChange={setKind}>
          <SelectTrigger aria-label="Filtrar merma o baja" className="h-8 w-[120px] text-xs"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Merma y baja</SelectItem>
            <SelectItem value="merma">Merma</SelectItem>
            <SelectItem value="baja">Baja</SelectItem>
          </SelectContent>
        </Select>
        {hasFilters && <button onClick={clear} className="text-[11px] font-medium text-primary hover:underline">Quitar filtros</button>}
        {permisos.ajustar && (
          <Button size="sm" className="ml-auto h-8 gap-1.5" onClick={() => setRegistrar(true)} data-testid="inv-merma-nueva"><Plus className="h-3.5 w-3.5" /> Registrar merma</Button>
        )}
      </div>

      <QueryState query={lista}>
        {() => (
          <>
            <div className="shrink-0 space-y-3 border-b bg-muted/20 px-4 py-3 sm:px-5">
              <div className="flex items-center gap-2">
                <TrendingDown className="h-4 w-4 text-amber-700" />
                <span className="text-sm font-semibold text-foreground">{costos ? 'Merma valorizada (filtro)' : 'Registros de merma (filtro)'}</span>
                <span className="ml-auto font-mono text-base font-bold tabular-nums text-amber-700" data-testid="inv-merma-total">{costos ? fmtMoney(d.total.valor ?? '0') : d.total.registros}</span>
              </div>
              <div className="grid gap-3 lg:grid-cols-3">
                <GroupCard title="Por motivo" rows={d.by_reason} costos={costos} />
                <GroupCard title="Por etapa" rows={d.by_station} costos={costos} />
                <GroupCard title="Por responsable" rows={d.by_staff} costos={costos} />
              </div>
            </div>
            <div className="min-h-0 flex-1 overflow-auto">
              {lista.items.length === 0 ? (
                <Vacio icon={TrendingDown} title="Sin mermas registradas con estos filtros" description="Cada merma resta existencia con un motivo del catálogo técnico y queda ligada a su lote, etapa y responsable." />
              ) : (
                <Table>
                  <TableHeader className="sticky top-0 bg-card">
                    <TableRow>
                      <TableHead className="text-xs">Folio</TableHead>
                      <TableHead className="text-xs">Fecha</TableHead>
                      <TableHead className="text-xs">Material / Lote</TableHead>
                      <TableHead className="text-xs">Motivo</TableHead>
                      <TableHead className="text-xs">Etapa</TableHead>
                      <TableHead className="text-xs">Responsable</TableHead>
                      <TableHead className="text-right text-xs">Cantidad</TableHead>
                      {costos && <TableHead className="text-right text-xs">Valor</TableHead>}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {lista.items.map((m) => (
                      <TableRow key={m.id} data-testid="inv-merma-fila" className={cn('cursor-pointer hover:bg-muted/40', abierta === m.id && 'bg-muted/40')} onClick={() => setAbierta(abierta === m.id ? null : m.id)}>
                        <TableCell className="font-mono text-[11px] text-muted-foreground">
                          {m.folio}
                          {m.kind === 'baja' && <div className="text-[10px] uppercase text-red-700">baja</div>}
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-[11px] text-foreground/80">{fmtDateTime(m.at)}</TableCell>
                        <TableCell>
                          <div className="truncate text-[12px] font-medium text-foreground">{m.sku_name}</div>
                          <button className="font-mono text-[10px] text-primary hover:underline" onClick={(e) => { e.stopPropagation(); onSelectLot && onSelectLot(m.lot_id); }}>{m.lot_code} · {m.warehouse_code}</button>
                          {abierta === m.id && (
                            <div className="mt-2 space-y-1.5" onClick={(e) => e.stopPropagation()}>
                              {m.note && <p className="text-[11px] text-foreground/80">{m.note}</p>}
                              <p className="text-[10px] text-muted-foreground">Registró {m.created_by}{m.order_folio ? ` · ${m.order_folio}` : ''}{m.unit_code ? ` · ${m.unit_code}` : ''}{m.recall_folio ? ` · ${m.recall_folio}` : ''}{m.open_unit_folio ? ` · ${m.open_unit_folio}` : ''}</p>
                              <Evidencias entidad="merma" id={m.id} puedeSubir={permisos.ajustar} />
                            </div>
                          )}
                        </TableCell>
                        <TableCell><span className={cn('rounded-full border px-1.5 py-0.5 text-[10px] font-medium', toneBadge(MOTIVO_TONE[m.reason_code] || 'slate'))}>{m.reason_label}</span></TableCell>
                        <TableCell className="text-[11px] text-foreground/80">{m.station ?? '—'}</TableCell>
                        <TableCell className="text-[11px] text-foreground/80">{m.staff ?? '—'}</TableCell>
                        <TableCell className="text-right font-mono text-[12px] tabular-nums text-red-700">−{fmtQty(m.quantity)} <span className="text-muted-foreground">{m.unit}</span></TableCell>
                        {costos && <TableCell className="text-right font-mono text-[12px] font-semibold tabular-nums text-amber-700">{fmtMoney(m.value)}</TableCell>}
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
              <CargarMas nextCursor={lista.nextCursor} onClick={lista.cargarMas} loading={lista.cargandoMas} />
            </div>
          </>
        )}
      </QueryState>

      <div className="flex shrink-0 items-center justify-between border-t bg-card px-4 py-2 sm:px-5">
        <p className="text-[11px] text-muted-foreground">{d?.total?.registros ?? 0} merma(s) · la merma resta existencia; abre un registro para ver o adjuntar evidencia.</p>
      </div>
      <MovimientoSheet open={registrar} onOpenChange={setRegistrar} tipoInicial="merma" onNavigate={onNavigate} onConsumo={() => onNavigate('surtido')} />
    </div>
  );
};

export default Merma;
