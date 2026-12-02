import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import { ShieldAlert, RotateCcw, CheckCircle2, AlertTriangle, AlertOctagon, Plus, Wrench, Info } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { api, describeError } from '@/lib/api';
import { cn } from '@/lib/utils';
import { BLOQUEO_ESTADO, fechaCorta } from './meta';
import { useEquipos, useComandoEquipos, useConsultaEquipos } from './datos';
import { BloqueoDialog, MotivoDialog, CierreSheet, OrdenDialog } from './dialogos';
import {
  EmptyState,
  EquipoIcon,
  Field,
  toneBadge,
  Badge,
  SoloLectura,
  EstadoConsulta,
} from './shared';

const Bloqueos = () => {
  const { puedeGestionar } = useEquipos();
  const { ejecutar, busy } = useComandoEquipos();
  const q = useConsultaEquipos('/equipos/bloqueos');
  const [estado, setEstado] = useState('all');
  const [nuevo, setNuevo] = useState(false);
  const [liberar, setLiberar] = useState(null);
  const [cerrar, setCerrar] = useState(null);
  const [correctiva, setCorrectiva] = useState(null);
  const items = useMemo(() => q.data?.items ?? [], [q.data]);
  const filtered = useMemo(() => items.filter((b) => estado === 'all' || b.estado === estado), [items, estado]);
  const hasFilters = estado !== 'all';
  const clear = () => setEstado('all');

  // «Registrar reparación»: cierra la orden correctiva ligada (liberando el bloqueo) o abre una nueva si no hay.
  const reparar = async (b) => {
    if (b.work_order_id && ['abierta', 'en_proceso'].includes(b.work_order_status)) {
      try {
        const r = await api(`/equipos/ordenes?equipo_id=${b.equipment_id}&estado=abiertas`);
        const w = r.items.find((x) => x.id === b.work_order_id);
        if (w) { setCerrar(w); return; }
      } catch (error) { toast.error(describeError(error)); return; }
    }
    setCorrectiva(b);
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b bg-card px-4 py-2.5 sm:px-5">
        <Select value={estado} onValueChange={setEstado}>
          <SelectTrigger className="h-8 w-[170px] text-xs" aria-label="Filtrar bloqueos por estado"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Todos los bloqueos</SelectItem>
            {Object.entries(BLOQUEO_ESTADO).map(([k, v]) => <SelectItem key={k} value={k}>{v.label}</SelectItem>)}
          </SelectContent>
        </Select>
        {hasFilters && (
          <Button variant="ghost" size="sm" className="h-8 gap-1.5 px-2 text-xs text-muted-foreground" onClick={clear}>
            <RotateCcw className="h-3 w-3" /> Limpiar
          </Button>
        )}
        {puedeGestionar && <Button size="sm" className="ml-auto h-8 gap-1.5" onClick={() => setNuevo(true)}><Plus className="h-3.5 w-3.5" /> Registrar bloqueo</Button>}
      </div>

      <div className="flex shrink-0 items-center gap-2 border-b bg-muted/20 px-4 py-2 sm:px-5">
        <ShieldAlert className="h-3.5 w-3.5 text-muted-foreground" />
        <p className="text-[11px] text-muted-foreground">
          Bloqueo productivo: el equipo queda fuera de servicio y bloquea su estación durante la vigencia.
          {q.data && ` ${q.data.activos} activo(s) · ${q.data.unidades_afectadas} UP en estaciones bloqueadas.`}
        </p>
      </div>

      <EstadoConsulta query={q} loadingLabel="Cargando bloqueos…">
        {filtered.length === 0 ? (
          <EmptyState icon={ShieldAlert} title={items.length ? 'Ningún bloqueo coincide con los filtros' : 'Sin bloqueos registrados'}
            description="Los bloqueos productivos activos y resueltos aparecen aquí."
            action={hasFilters && <Button variant="outline" size="sm" className="mt-4 gap-1.5 bg-card" onClick={clear}><RotateCcw className="h-3.5 w-3.5" /> Limpiar filtros</Button>} />
        ) : (
          <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-6">
            <div className="space-y-3">
              {filtered.map((b) => {
                const emeta = BLOQUEO_ESTADO[b.estado];
                const vigente = b.estado === 'activo' || b.estado === 'programado';
                return (
                  <div key={b.id} className={cn('rounded-xl border bg-card p-4', b.estado === 'activo' ? 'border-red-200' : b.estado === 'liberado' ? 'border-emerald-200' : 'border-border')}>
                    <div className="flex items-start gap-3">
                      <EquipoIcon tipo={b.type_code} />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-[11px] text-muted-foreground">{b.code} · {b.starts_at?.slice(0, 10)}</span>
                          <span className={cn('inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-[10px] font-medium', toneBadge(emeta.tone))}>
                            {b.estado === 'liberado' ? <CheckCircle2 className="h-3 w-3" /> : <AlertTriangle className="h-3 w-3" />}
                            {emeta.label}
                          </span>
                          {b.work_order_code && <Badge tone="slate">{b.work_order_code}</Badge>}
                        </div>
                        <p className="mt-1.5 text-[13px] font-semibold text-foreground">{b.equipment_code} · {b.equipment_name}</p>
                        <p className="mt-1 text-[12px] text-foreground/80">{b.reason}</p>
                        <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-4">
                          <Field label="Reportado por" value={b.reported_by ?? b.created_by} />
                          <Field label="Estación" value={b.station_label ?? 'Sin estación'} />
                          <Field label="UP afectadas" value={b.unidades_afectadas ?? '—'} />
                          <Field label={b.estado === 'liberado' ? 'Liberación' : 'Vigente hasta'} value={b.estado === 'liberado' ? fechaCorta(b.released_at) : b.ends_at ? fechaCorta(b.ends_at) : 'Hasta liberar'} />
                        </dl>
                        {b.release_note && (
                          <div className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-[12px] text-emerald-800">
                            <span className="font-semibold">Resolución: </span>{b.release_note}{b.released_by && <span className="opacity-70"> · {b.released_by}</span>}
                          </div>
                        )}
                        {vigente && b.station_id && b.station_block_stops == null && (
                          <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-800" data-testid="bloqueo-sin-elegir">
                            Falta elegir si el bloqueo detiene esta estación (Configuración › Estaciones). Mientras tanto no detiene.
                          </p>
                        )}
                        {vigente && b.station_id && (
                          <div className="mt-3 rounded-lg border border-orange-200 bg-orange-50 p-3">
                            <p className="flex items-center gap-1.5 text-[11px] font-semibold text-orange-800">
                              <AlertOctagon className="h-3.5 w-3.5" /> UP en riesgo · estación {b.station_label}
                            </p>
                            <p className="mt-0.5 text-[10px] text-orange-700">
                              {b.unidades_afectadas} unidad(es) no entregadas están hoy en la estación{b.misma_sede !== null && ` (${b.misma_sede} de la misma sede del equipo)`}. Fuente: Producción; no se atribuyen a una máquina concreta.
                            </p>
                            {q.data.detalle_unidades ? (b.unidades.length > 0 && (
                              <div className="mt-2 divide-y rounded-md border bg-card">
                                {b.unidades.map((u) => (
                                  <div key={u.unit_id} className="flex items-center justify-between gap-2 px-2.5 py-1.5 text-[11px]">
                                    <div className="min-w-0">
                                      <span className="font-mono font-medium text-foreground">{u.code}</span>
                                      <span className="ml-2 font-mono text-muted-foreground">{u.folio}</span>
                                      <span className="ml-2 truncate text-muted-foreground">{u.work_name}</span>
                                    </div>
                                    <span className="flex shrink-0 items-center gap-1.5 text-muted-foreground">
                                      {u.customer_name}{u.site_code && <Badge tone={u.misma_sede ? 'orange' : 'slate'}>{u.site_code}</Badge>}{u.committed_due_date && <span>· {u.committed_due_date}</span>}
                                    </span>
                                  </div>
                                ))}
                              </div>
                            )) : <p className="mt-1 text-[10px] text-orange-700">El detalle de las unidades requiere permiso de Producción u Órdenes.</p>}
                          </div>
                        )}
                      </div>
                    </div>
                    {b.estado !== 'liberado' && (
                      <div className="mt-3 flex items-center gap-2 border-t pt-3">
                        {puedeGestionar ? (
                          <>
                            <Button variant="outline" size="sm" className="h-7 gap-1.5 border-emerald-200 text-[11px] text-emerald-700 hover:bg-emerald-50" onClick={() => setLiberar(b)}>
                              <ShieldAlert className="h-3 w-3" /> Liberar bloqueo
                            </Button>
                            <Button variant="outline" size="sm" className="h-7 gap-1.5 text-[11px]" onClick={() => reparar(b)}><Wrench className="h-3 w-3" /> Registrar reparación</Button>
                          </>
                        ) : <SoloLectura />}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
            <p className="mt-4 flex items-center justify-center gap-1.5 text-center text-[11px] text-muted-foreground">
              <Info className="h-3.5 w-3.5" /> Cada estación elige en Configuración si el bloqueo la detiene (un supervisor puede forzar con motivo) o solo avisa.
            </p>
          </div>
        )}
      </EstadoConsulta>
      <BloqueoDialog open={nuevo} onOpenChange={setNuevo} />
      <MotivoDialog open={Boolean(liberar)} onOpenChange={(o) => !o && setLiberar(null)} title={`Liberar bloqueo ${liberar?.code ?? ''}`} busy={busy}
        description={liberar ? `${liberar.equipment_code} · ${liberar.reason}` : ''} label="Resolución" confirmLabel="Liberar"
        onConfirm={(note) => ejecutar(`/equipos/bloqueos/${liberar.id}/liberacion`, { expected_revision: liberar.revision, note }, { success: `Bloqueo ${liberar.code} liberado` })} />
      <CierreSheet open={Boolean(cerrar)} onOpenChange={(o) => !o && setCerrar(null)} orden={cerrar} liberarPorDefecto />
      <OrdenDialog open={Boolean(correctiva)} onOpenChange={(o) => !o && setCorrectiva(null)} equipoId={correctiva?.equipment_id} kind="correctivo" />
    </div>
  );
};

export default Bloqueos;
