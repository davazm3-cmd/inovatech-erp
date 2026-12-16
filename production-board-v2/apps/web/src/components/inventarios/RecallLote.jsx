import { useEffect, useState } from 'react';
import { ShieldAlert, Search, Users, Building2, Package, AlertTriangle, Loader2, Lock, Unlock, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { cn } from '@/lib/utils';
import { RECALL_SEVERITY, fmtQty, fmtDateTime, fmtVence } from './meta';
import { SkuPhoto, StateBadge, toneBadge } from './shared';
import { QueryState, MotivoDialog, CampoSelect } from './ui';
import { useDebounced, useInvCommand, useInvQuery, usePermisos } from './useInventario';
import Evidencias from './Evidencias';

const TONE = { red: 'text-red-700', orange: 'text-orange-700', amber: 'text-amber-700', slate: 'text-foreground' };
const Kpi = ({ icon: Icon, label, value, tone }) => (
  <div className="rounded-xl border bg-card p-3.5">
    <Icon className={cn('h-4 w-4', TONE[tone])} />
    <p className={cn('mt-2 text-lg font-bold tabular-nums', TONE[tone])}>{value}</p>
    <p className="text-xs text-muted-foreground">{label}</p>
  </div>
);

// Retiro de lote: rastreo de dónde se usó un lote (órdenes, trabajos, pacientes y clientes, derivados del libro mayor) y
// caso de recall persistido. Abrir el caso bloquea el lote en todos los almacenes; cerrarlo exige liberarlo o darlo de baja.
const RecallLote = ({ onSelectLot }) => {
  const permisos = usePermisos();
  const [search, setSearch] = useState('');
  const [lotId, setLotId] = useState('');
  const [iniciar, setIniciar] = useState(false);
  const [severidad, setSeveridad] = useState('alta');
  const [cerrar, setCerrar] = useState(null);
  const [resolucion, setResolucion] = useState('baja');
  const [motivo, setMotivo] = useState('');
  const q = useDebounced(search.trim());
  const lotes = useInvQuery(`/inventario/lotes?limit=50${q ? `&q=${encodeURIComponent(q)}` : ''}`);
  const recalls = useInvQuery('/inventario/recalls');
  const detalle = useInvQuery(lotId ? `/inventario/lotes/${lotId}` : null);
  const catalogos = useInvQuery(cerrar ? '/inventario/catalogos' : null);
  const { run, busy } = useInvCommand();

  // Si no hay lote elegido, abrir el primer recall abierto (o nada).
  useEffect(() => {
    if (lotId || !recalls.data) return;
    const abierto = recalls.data.items.find((r) => r.status === 'abierto');
    if (abierto) setLotId(abierto.lot_id);
  }, [recalls.data, lotId]);

  const opcionesLote = (lotes.data?.items ?? []);
  const seleccionado = opcionesLote.find((l) => l.id === lotId);
  const d = detalle.data;
  const recallAbierto = d?.recalls?.find((r) => r.status === 'abierto');
  const recallLista = recalls.data?.items ?? [];

  const confirmarInicio = async (reason) => {
    const r = await run('/inventario/recalls', { lot_id: lotId, reason, severity: severidad },
      { success: (x) => `${x.folio} abierto: lote bloqueado en todos los almacenes (${x.affected_orders} orden(es) con uso)` });
    if (r) setIniciar(false);
    return !!r;
  };
  const confirmarCierre = async (note) => {
    const body = { expected_revision: cerrar.revision, resolution: resolucion, note };
    if (resolucion === 'baja') body.reason_code = motivo;
    const r = await run(`/inventario/recalls/${cerrar.id}/cierre`, body,
      { success: (x) => `${x.folio} cerrado (${x.resolution === 'baja' ? `baja: ${x.losses.join(', ') || 'sin existencia'}` : 'lote liberado'})` });
    if (r) setCerrar(null);
    return !!r;
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b bg-card px-4 py-2.5 sm:px-5">
        <ShieldAlert className="h-4 w-4 text-red-700" />
        <h2 className="text-sm font-semibold">Retiro de lote</h2>
        <span className="text-xs text-muted-foreground">· rastrea dónde se usó un lote</span>
        <div className="relative min-w-[160px] flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar lote o artículo…" data-testid="inv-recall-buscar"
            className="h-8 w-full rounded-md border border-input bg-transparent pl-8 pr-2 text-xs outline-none focus:border-primary" />
        </div>
        <Select value={lotId || ''} onValueChange={setLotId}>
          <SelectTrigger aria-label="Lote a rastrear" className="h-8 w-[260px] text-xs" data-testid="inv-recall-lote"><SelectValue placeholder="Selecciona un lote" /></SelectTrigger>
          <SelectContent>
            {lotId && !seleccionado && d && <SelectItem value={lotId}>{d.lot.code} · {d.lot.sku_code}</SelectItem>}
            {opcionesLote.map((l) => <SelectItem key={l.id} value={l.id}>{l.code} · {l.sku_code}{l.recall_open ? ' · retiro de lote' : l.held ? ' · retenido' : ''}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-6">
        {/* Casos de retiro de lote */}
        <QueryState query={recalls}>
          {(rc) => (rc.items.length > 0 && (
            <div className="mb-4 rounded-xl border bg-card p-3">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Casos de retiro de lote</h3>
              <div className="mt-2 divide-y">
                {recallLista.map((r) => (
                  <div key={r.id} className={cn('flex flex-wrap items-center gap-2 py-1.5 text-xs', r.lot_id === lotId && 'bg-muted/30')} data-testid="inv-recall-caso">
                    <button className="font-mono font-semibold text-primary hover:underline" onClick={() => setLotId(r.lot_id)}>{r.folio}</button>
                    <span className={cn('whitespace-nowrap rounded-full border px-1.5 py-0.5 text-xs font-medium', toneBadge(r.status === 'abierto' ? 'red' : 'slate'))}>
                      {r.status === 'abierto' ? 'Abierto' : r.resolution === 'baja' ? 'Cerrado · baja' : 'Cerrado · liberado'}
                    </span>
                    <span className={cn('whitespace-nowrap rounded-full border px-1.5 py-0.5 text-xs font-medium', toneBadge(RECALL_SEVERITY[r.severity]?.tone))}>Severidad {RECALL_SEVERITY[r.severity]?.label}</span>
                    <span className="font-mono">{r.lot_code}</span>
                    <span className="text-muted-foreground">{r.sku_name}</span>
                    <span className="text-muted-foreground">· {r.orders} orden(es) · {r.on_hand === null ? 'existencia oculta mientras cuentas este artículo' : `existencia ${fmtQty(r.on_hand, r.unit)}`}</span>
                    <span className="ml-auto text-muted-foreground">{fmtDateTime(r.opened_at)} · {r.opened_by}</span>
                    {r.status === 'abierto' && permisos.recall && (
                      <Button variant="outline" size="sm" className="h-6 px-2 text-xs" onClick={() => { setResolucion('baja'); setMotivo(''); setCerrar(r); }} data-testid="inv-recall-cerrar">Cerrar caso</Button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          ))}
        </QueryState>

        {!lotId ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-2 px-6 py-16 text-center">
            <ShieldAlert className="h-8 w-8 text-muted-foreground" />
            <p className="text-sm font-medium text-foreground">Selecciona un lote para rastrear su uso</p>
            <p className="text-xs text-muted-foreground">Busca por código de lote o de artículo.</p>
          </div>
        ) : (
          <QueryState query={detalle}>
            {(x) => {
              const s = x.uses_summary;
              return (
                <>
                  <div className="flex gap-3 rounded-xl border bg-card p-3.5">
                    <SkuPhoto photo={x.lot.photo_key} name={x.lot.sku_name} size="lg" />
                    <div className="min-w-0 flex-1">
                      <div className="font-mono text-xs text-muted-foreground">{x.lot.sku_code}</div>
                      <h3 className="mt-0.5 text-[13px] font-semibold leading-snug text-foreground">{x.lot.sku_name}</h3>
                      <button className="mt-1 font-mono text-xs text-primary hover:underline" onClick={() => onSelectLot && onSelectLot(x.lot.id)}>
                        Lote {x.lot.code} · {fmtVence(x.lot.expires_at)}
                      </button>
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {x.positions.length === 0 && <span className="text-xs text-muted-foreground">Sin existencia en almacenes.</span>}
                        {x.positions.map((p) => (
                          <span key={p.warehouse.id} className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                            <StateBadge state={p.state} />
                            <span className="font-mono">{p.warehouse.name}: {fmtQty(p.on_hand, x.lot.unit)}</span>
                          </span>
                        ))}
                      </div>
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1.5">
                      {recallAbierto ? (
                        <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-red-200 bg-red-50 px-2 py-0.5 text-xs font-semibold text-red-700"><Lock className="h-3 w-3" /> {recallAbierto.folio} abierto</span>
                      ) : permisos.recall ? (
                        <Button size="sm" variant="destructive" className="h-8 gap-1.5" onClick={() => setIniciar(true)} data-testid="inv-recall-iniciar"><ShieldAlert className="h-3.5 w-3.5" /> Iniciar recall</Button>
                      ) : null}
                    </div>
                  </div>

                  <div className={cn('mt-3 grid grid-cols-2 gap-3', x.patients_visible ? 'sm:grid-cols-4' : 'sm:grid-cols-3')}>
                    {x.patients_visible && <Kpi icon={Users} label="Pacientes afectados" value={s.pacientes} tone="red" />}
                    <Kpi icon={Building2} label="Clientes afectados" value={s.clientes} tone="orange" />
                    <Kpi icon={Package} label="Órdenes con uso" value={s.ordenes} tone="amber" />
                    <Kpi icon={AlertTriangle} label="Cantidad neta usada" value={fmtQty(s.neto, x.lot.unit)} tone="slate" />
                  </div>

                  {recallAbierto && (
                    <div className="mt-3 space-y-2 rounded-lg border border-red-200 bg-red-50 p-2.5 text-xs text-red-700">
                      <p className="flex items-center gap-1.5"><AlertTriangle className="h-3.5 w-3.5 shrink-0" /> {recallAbierto.folio} · severidad {RECALL_SEVERITY[recallAbierto.severity]?.label}: {recallAbierto.reason}. El lote está bloqueado: no puede surtirse, consumirse ni transferirse.</p>
                      <Evidencias entidad="recall" id={recallAbierto.id} puedeSubir={permisos.recall} />
                    </div>
                  )}

                  {x.uses.length === 0 ? (
                    <div className="mt-4 flex flex-col items-center justify-center gap-2 rounded-xl border bg-muted/20 px-6 py-12 text-center">
                      <ShieldAlert className="h-7 w-7 text-muted-foreground" />
                      <p className="text-sm font-medium text-foreground">Este lote no tiene uso ligado a órdenes</p>
                      <p className="text-xs text-muted-foreground">No hay pacientes ni clientes que rastrear para este lote.</p>
                    </div>
                  ) : (
                    <>
                      <h3 className="mt-4 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Detalle de uso por orden y trabajo</h3>
                      <div className="mt-2 overflow-x-auto rounded-xl border">
                        <table className="w-full text-xs">
                          <thead className="bg-muted/40 text-muted-foreground">
                            <tr>
                              <th className="px-3 py-2 text-left font-medium">Orden / trabajo</th>
                              {x.patients_visible && <th className="px-3 py-2 text-left font-medium">Paciente</th>}
                              <th className="px-3 py-2 text-left font-medium">Dentista</th>
                              <th className="px-3 py-2 text-left font-medium">Cliente</th>
                              <th className="px-3 py-2 text-left font-medium">Estación</th>
                              <th className="px-3 py-2 text-right font-medium">Salido a la orden</th>
                              <th className="px-3 py-2 text-left font-medium">Último uso</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y">
                            {x.uses.map((u) => (
                              <tr key={`${u.order_id}-${u.work_id}`} className="hover:bg-muted/30" data-testid="inv-recall-uso">
                                <td className="px-3 py-2 font-mono text-foreground">{u.folio}<div className="font-mono text-xs text-muted-foreground">{u.unit_code ?? '—'}</div></td>
                                {x.patients_visible && <td className="px-3 py-2 text-foreground/80">{u.patient ?? '—'}</td>}
                                <td className="px-3 py-2 text-foreground/80">{u.dentist}</td>
                                <td className="px-3 py-2 text-foreground/80">{u.customer ?? 'Sin cliente'}</td>
                                <td className="px-3 py-2 text-foreground/80">{u.stations ?? '—'}</td>
                                <td className="px-3 py-2 text-right font-mono tabular-nums text-foreground">
                                  {fmtQty(u.neto, u.unit)}
                                  <div className="text-xs text-muted-foreground">consumido {fmtQty(u.consumo ?? '0')}{Number(u.en_custodia) > 0 ? ` · en custodia ${fmtQty(u.en_custodia)}` : ''}</div>
                                  {(Number(u.devuelto) > 0) && <div className="text-xs text-muted-foreground">devuelto {fmtQty(u.devuelto)}</div>}
                                </td>
                                <td className="px-3 py-2 text-muted-foreground">{fmtDateTime(u.last_at)}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </>
                  )}
                  <p className="mt-4 text-center text-xs text-muted-foreground">
                    Rastreo derivado de los movimientos de surtido, consumo y devolución del lote (sin doble conteo). Avisar a clientes externos no está disponible en este entorno.
                  </p>
                </>
              );
            }}
          </QueryState>
        )}
      </div>

      <MotivoDialog open={iniciar} onOpenChange={setIniciar} busy={busy} destructive title="Iniciar retiro del lote" confirmLabel="Iniciar retiro y bloquear lote"
        description={d ? `Lote ${d.lot.code} (${d.lot.sku_code}). Se bloquea en todos los almacenes y se avisa en el centro de avisos interno.` : ''} onConfirm={confirmarInicio}>
        <CampoSelect label="Severidad" value={severidad} onChange={setSeveridad} options={Object.entries(RECALL_SEVERITY).map(([k, v]) => ({ value: k, label: v.label }))} />
      </MotivoDialog>

      <MotivoDialog open={!!cerrar} onOpenChange={(o) => !o && setCerrar(null)} busy={busy} disabled={resolucion === 'baja' && !motivo} title={`Cerrar ${cerrar?.folio ?? 'retiro de lote'}`}
        label="Nota de cierre" confirmLabel={resolucion === 'baja' ? 'Dar de baja y cerrar' : 'Liberar lote y cerrar'} destructive={resolucion === 'baja'}
        description="Cerrar exige una resolución: liberar el lote (vuelve a estar disponible) o darlo de baja (merma de toda su existencia)." onConfirm={confirmarCierre}>
        <div className="grid grid-cols-2 gap-2">
          <Button type="button" variant={resolucion === 'baja' ? 'default' : 'outline'} size="sm" className="gap-1.5" onClick={() => setResolucion('baja')}><Trash2 className="h-3.5 w-3.5" /> Dar de baja</Button>
          <Button type="button" variant={resolucion === 'liberado' ? 'default' : 'outline'} size="sm" className="gap-1.5" onClick={() => setResolucion('liberado')}><Unlock className="h-3.5 w-3.5" /> Liberar</Button>
        </div>
        {resolucion === 'baja' && (
          catalogos.loading && !catalogos.data ? <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" /> : (
            <CampoSelect label="Motivo de baja (catálogo de merma)" value={motivo} onChange={setMotivo}
              options={(catalogos.data?.motivos_merma ?? []).filter((m) => m.active).map((m) => ({ value: m.code, label: m.label }))} />
          )
        )}
      </MotivoDialog>
    </div>
  );
};

export default RecallLote;
