import { useMemo, useState } from 'react';
import { Search, RotateCcw, Wrench, AlertTriangle, Cog, ShieldAlert, Send, Info } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Separator } from '@/components/ui/separator';
import { cn } from '@/lib/utils';
import { EquiposProvider, useEquipos, useComandoEquipos, useConsultaEquipos } from '@/components/equipos/datos';
import { EQUIPO_STATUS, EQUIPO_STATUS_ORDER, ALERT_LEVEL, ORDEN_ESTADO } from '@/components/equipos/meta';
import { FallaDialog, OrdenDialog, MotivoDialog } from '@/components/equipos/dialogos';
import { toneBadge, Field, EmptyState, EstadoConsulta, SoloLectura } from '@/components/equipos/shared';
import SolicitarRepuestoDialog from '@/components/equipos/SolicitarRepuestoDialog';
import { useCan } from '@/lib/session';

// Inventarios → Equipos y mantenimiento. Misma fuente que el módulo Equipos (API /api/v1/equipos…): estado derivado,
// mantenimiento, alertas, fallas y refacciones registradas. Las props heredadas del prototipo (equipos, fallas, canEdit
// de datos de ejemplo) ya no se usan: los datos y los permisos vienen del servidor.
const EquiposMantenimiento = () => (
  <EquiposProvider>
    <Contenido />
  </EquiposProvider>
);

const Contenido = () => {
  const { equipos, lista, puedeGestionar } = useEquipos();
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('all');
  const [selectedId, setSelectedId] = useState(null);
  const [falla, setFalla] = useState(false);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return lista.filter((e) => {
      if (status !== 'all' && e.status !== status) return false;
      if (q) return [e.code, e.name].join(' ').toLowerCase().includes(q);
      return true;
    });
  }, [lista, search, status]);

  const hasFilters = search.trim() !== '' || status !== 'all';
  const clear = () => { setSearch(''); setStatus('all'); };
  const selected = filtered.find((e) => e.id === selectedId) || filtered[0] || null;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b bg-card px-4 py-2.5 sm:px-5">
        <div className="relative min-w-[180px] flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar equipo…" className="h-8 pl-8 text-xs" />
        </div>
        <Select value={status} onValueChange={setStatus}>
          <SelectTrigger className="h-8 w-[170px] text-xs" aria-label="Filtrar por estado"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Todos los estados</SelectItem>
            {EQUIPO_STATUS_ORDER.map((k) => <SelectItem key={k} value={k}>{EQUIPO_STATUS[k].label}</SelectItem>)}
          </SelectContent>
        </Select>
        {hasFilters && (
          <Button variant="ghost" size="sm" className="h-8 gap-1.5 px-2 text-xs text-muted-foreground" onClick={clear}>
            <RotateCcw className="h-3 w-3" /> Limpiar
          </Button>
        )}
        {puedeGestionar && (
          <Button size="sm" className="h-8 gap-1.5" onClick={() => setFalla(true)}>
            <AlertTriangle className="h-3.5 w-3.5" /> Registrar falla
          </Button>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-2 border-b bg-muted/20 px-4 py-2 sm:px-5">
        <Cog className="h-3.5 w-3.5 text-muted-foreground" />
        <p className="text-[11px] text-muted-foreground">
          Equipos, mantenimiento, fallas, refacciones y bloqueo productivo (fuente: módulo Equipos). Un bloqueo productivo marca el equipo fuera de servicio hasta liberarse.
        </p>
      </div>

      <EstadoConsulta query={equipos} restrictedDescription="Tu perfil no tiene permiso para consultar Equipos (equipos.leer).">
        {filtered.length === 0 ? (
          <EmptyState icon={Wrench} title="Ningún equipo coincide con los filtros" description="Ajusta la búsqueda o limpia los filtros para ver los equipos y su mantenimiento."
            action={hasFilters && <Button variant="outline" size="sm" className="mt-4 gap-1.5 bg-card" onClick={clear}><RotateCcw className="h-3.5 w-3.5" /> Limpiar filtros</Button>} />
        ) : (
          <div className="flex min-h-0 flex-1">
            <div className={cn('min-h-0 flex-col gap-2 overflow-y-auto border-r bg-muted/20 p-3 lg:flex', selected ? 'hidden lg:flex' : 'flex', 'w-full lg:w-80')}>
              {filtered.map((e) => {
                const meta = EQUIPO_STATUS[e.status];
                const active = selected?.id === e.id;
                return (
                  <button
                    key={e.id}
                    onClick={() => setSelectedId(e.id)}
                    className={cn('w-full rounded-lg border bg-card p-3 text-left transition-colors', active ? 'border-primary ring-1 ring-primary/30' : 'border-border hover:border-primary/40')}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[11px] text-muted-foreground">{e.code}</span>
                      <span className={cn('rounded-full border px-1.5 py-0.5 text-[10px] font-medium', toneBadge(meta?.tone))}>{meta?.label}</span>
                    </div>
                    <p className="mt-1.5 line-clamp-1 text-[13px] font-medium text-foreground">{e.name}</p>
                    <p className="mt-0.5 text-[11px] text-muted-foreground">{e.site_name ?? 'Sin sede'}{e.station_label ? ` · ${e.station_label}` : ''}</p>
                    {e.open_work_orders > 0 && (
                      <p className="mt-1.5 inline-flex items-center gap-1 text-[11px] text-amber-700"><AlertTriangle className="h-3 w-3" /> {e.open_work_orders} orden(es) abierta(s)</p>
                    )}
                  </button>
                );
              })}
            </div>
            <div className={cn('min-h-0 flex-1', selected ? 'flex' : 'hidden lg:flex')}>
              {selected ? <EquipoDetalle key={selected.id} equipo={selected} /> : (
                <EmptyState icon={Wrench} title="Selecciona un equipo" description="Elige un equipo de la lista para ver su estado, mantenimiento, refacciones, fallas y alertas." />
              )}
            </div>
          </div>
        )}
      </EstadoConsulta>
      <FallaDialog open={falla} onOpenChange={setFalla} equipoId={selected?.id} />
    </div>
  );
};

const EquipoDetalle = ({ equipo }) => {
  const { puedeGestionar } = useEquipos();
  const { ejecutar, busy } = useComandoEquipos();
  const alertas = useConsultaEquipos('/equipos/alertas');
  const ordenes = useConsultaEquipos(`/equipos/ordenes?equipo_id=${equipo.id}&estado=todas`);
  const [programar, setProgramar] = useState(false);
  const [liberar, setLiberar] = useState(false);
  const [repuesto, setRepuesto] = useState(null); // { detalle } de la refacción que se solicita (H-103)
  const puedeComprar = useCan('inventario.comprar');
  const meta = EQUIPO_STATUS[equipo.status];
  const misAlertas = (alertas.data?.items ?? []).filter((a) => a.equipment_id === equipo.id);
  const fallas = (ordenes.data?.items ?? []).filter((w) => w.kind === 'correctivo');
  const refacciones = (ordenes.data?.items ?? []).flatMap((w) => w.lines.filter((l) => l.concept === 'refaccion' && !l.reverses_line_id && !l.reversed).map((l) => ({ ...l, ot: w.code })));
  const retirado = equipo.status === 'retirado';

  return (
    <div className="flex h-full min-h-0 w-full flex-col">
      <div className="shrink-0 border-b bg-card px-4 py-3 sm:px-5">
        <div className="flex items-center gap-2">
          <span className="font-mono text-xs text-muted-foreground">{equipo.code}</span>
          <span className={cn('rounded-full border px-2 py-0.5 text-[10px] font-medium', toneBadge(meta?.tone))}>{meta?.label}</span>
        </div>
        <h2 className="mt-1 text-base font-bold tracking-tight">{equipo.name}</h2>
        <p className="text-[11px] text-muted-foreground">{equipo.location ?? equipo.site_name ?? '—'}</p>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-5">
        {equipo.status === 'bloqueado' && (
          <div className="mb-4 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-red-700">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
            <div>
              <p className="font-semibold">Bloqueo productivo activo · {equipo.active_block?.code}</p>
              <p className="mt-0.5 text-red-700/80">{equipo.active_block?.reason} El equipo no debe usarse en producción hasta liberar el bloqueo.</p>
            </div>
          </div>
        )}

        <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-xs sm:grid-cols-3">
          <Field label="Último mantenimiento" value={equipo.last_done_on ?? '—'} />
          <Field label="Próximo mantenimiento" value={retirado ? '—' : equipo.next_due_on ?? 'Sin plan'} />
          <Field label="Estación" value={equipo.station_label ?? '—'} />
          <Field label="Responsable" value={equipo.responsible_name ?? '—'} />
          <Field label="Órdenes abiertas" value={String(equipo.open_work_orders)} />
          <Field label="Garantía" value={equipo.warranty_status === 'vigente' ? `Vigente hasta ${equipo.warranty_end}` : equipo.warranty_status === 'vencida' ? 'Vencida' : '—'} />
        </dl>

        <Separator className="my-4" />

        <div>
          <h3 className="text-sm font-semibold">Alertas</h3>
          {alertas.error ? <p className="mt-2 text-[11px] text-red-700">No se pudieron cargar las alertas.</p>
            : misAlertas.length === 0 ? <p className="mt-2 text-[11px] text-muted-foreground">{alertas.loading ? 'Cargando…' : 'Sin alertas activas.'}</p> : (
              <div className="mt-2 space-y-2">
                {misAlertas.map((a) => (
                  <div key={a.key} className={cn('flex items-start gap-2 rounded-lg border px-3 py-2 text-xs', toneBadge(ALERT_LEVEL[a.level]?.tone))}>
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    <span>{a.text}</span>
                  </div>
                ))}
              </div>
            )}
        </div>

        <Separator className="my-4" />

        <div>
          <h3 className="text-sm font-semibold">Refacciones registradas</h3>
          <p className="mt-1 flex items-start gap-1.5 text-[11px] text-muted-foreground"><Info className="mt-0.5 h-3 w-3 shrink-0" /> Texto y costo de las órdenes de mantenimiento; Equipos no descuenta existencias.</p>
          {refacciones.length === 0 ? <p className="mt-2 text-[11px] text-muted-foreground">{ordenes.loading ? 'Cargando…' : 'Sin refacciones registradas.'}</p> : (
            <div className="mt-2 divide-y rounded-lg border">
              {refacciones.map((r) => (
                <div key={r.id} className="flex items-center justify-between px-3 py-2">
                  <div>
                    <div className="font-mono text-[11px] text-muted-foreground">{r.ot}</div>
                    <div className="text-[12px] font-medium text-foreground">{r.description}{r.quantity && <span className="text-muted-foreground"> × {Number(r.quantity)}</span>}</div>
                  </div>
                  {/* H-103: la misma solicitud de compra que «Solicitar repuesto» de la ficha técnica (mismo comando y permiso,
                      inventario.comprar); el detalle lleva la orden y la refacción. Sin el permiso, el botón dice cuál falta. */}
                  <Button variant="ghost" size="sm" className="h-7 gap-1 text-[11px] text-primary" disabled={!puedeComprar}
                    title={puedeComprar ? undefined : 'Requiere el permiso de compras de Inventarios (inventario.comprar)'}
                    onClick={() => setRepuesto({ detalle: `${r.ot} · ${r.description}${r.quantity ? ` × ${Number(r.quantity)}` : ''}` })} data-testid={`equipo-refaccion-solicitar-${r.id}`}>
                    <Send className="h-3 w-3" /> Solicitar
                  </Button>
                </div>
              ))}
            </div>
          )}
        </div>

        <Separator className="my-4" />

        <div>
          <h3 className="text-sm font-semibold">Fallas e incidencias</h3>
          {fallas.length === 0 ? <p className="mt-2 text-[11px] text-muted-foreground">{ordenes.loading ? 'Cargando…' : 'Sin fallas registradas para este equipo.'}</p> : (
            <ol className="mt-2 space-y-2.5">
              {fallas.map((f) => {
                const fmeta = ORDEN_ESTADO[f.status];
                return (
                  <li key={f.id} className="rounded-lg border bg-card p-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[11px] text-muted-foreground">{f.code} · {f.created_at?.slice(0, 10)}</span>
                      <span className={cn('rounded-full border px-1.5 py-0.5 text-[10px] font-medium', toneBadge(fmeta?.tone))}>{fmeta?.label}</span>
                    </div>
                    <p className="mt-1.5 text-[12px] text-foreground">{f.title}</p>
                    <p className="mt-1 text-[11px] text-muted-foreground">
                      {f.reported_by_name ? `Reportó ${f.reported_by_name}` : `Registró ${f.opened_by_name}`}{f.severity && ` · severidad ${f.severity}`}{f.resolution && ` · ${f.resolution}`}
                    </p>
                  </li>
                );
              })}
            </ol>
          )}
        </div>
      </div>

      <div className="shrink-0 border-t bg-card px-4 py-3 sm:px-5">
        <div className="flex flex-wrap items-center gap-2">
          {puedeGestionar && !retirado ? (
            <>
              <Button size="sm" className="gap-1.5" onClick={() => setProgramar(true)}><Wrench className="h-3.5 w-3.5" /> Programar mantenimiento</Button>
              {equipo.active_block && (
                <Button variant="outline" size="sm" className="gap-1.5 border-emerald-200 text-emerald-700 hover:bg-emerald-50" onClick={() => setLiberar(true)}>
                  <ShieldAlert className="h-3.5 w-3.5" /> Liberar bloqueo
                </Button>
              )}
            </>
          ) : <SoloLectura />}
        </div>
      </div>
      <OrdenDialog open={programar} onOpenChange={setProgramar} equipoId={equipo.id} />
      <SolicitarRepuestoDialog open={Boolean(repuesto)} onOpenChange={(o) => !o && setRepuesto(null)} equipo={equipo} detalleInicial={repuesto?.detalle} />
      <MotivoDialog open={liberar} onOpenChange={setLiberar} title={`Liberar bloqueo ${equipo.active_block?.code ?? ''}`} label="Resolución" confirmLabel="Liberar" busy={busy}
        onConfirm={(note) => ejecutar(`/equipos/bloqueos/${equipo.active_block.id}/liberacion`, { expected_revision: equipo.active_block.revision, note }, { success: 'Bloqueo liberado' })} />
    </div>
  );
};

export default EquiposMantenimiento;
