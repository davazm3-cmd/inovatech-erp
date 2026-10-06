import { useMemo, useState } from 'react';
import {
  Search,
  RotateCcw,
  Wrench,
  CheckCircle2,
  Circle,
  CalendarClock,
  Gauge,
  AlertTriangle,
  Plus,
  Pencil,
  Play,
  XCircle,
  Coins,
  Activity,
  Paperclip,
  Loader2,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Separator } from '@/components/ui/separator';
import { cn } from '@/lib/utils';
import { EQUIPO_STATUS, ORDEN_ESTADO, ORDEN_KIND, ORDEN_ORIGEN, frecuenciaTexto, money } from './meta';
import { useEquipos, useComandoEquipos, useConsultaEquipos } from './datos';
import { PlanSheet, ReprogramarDialog, OrdenDialog, CierreSheet, CostoDialog, MotivoDialog, UsoDialog, LineaCosto } from './dialogos';
import {
  EmptyState,
  StatusBadge,
  EquipoIcon,
  Field,
  toneBadge,
  Badge,
  SoloLectura,
  EstadoConsulta,
} from './shared';

const Mantenimiento = ({ selectedId, setSelectedId }) => {
  const { lista } = useEquipos();
  const planes = useConsultaEquipos('/equipos/planes');
  const [search, setSearch] = useState('');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return lista;
    return lista.filter((e) => [e.code, e.name].join(' ').toLowerCase().includes(q));
  }, [lista, search]);
  const avisoPct = planes.data?.aviso_pct ?? null;
  const usoCercano = (id) => avisoPct !== null && (planes.data?.items ?? [])
    .some((p) => p.equipment_id === id && p.active && ((p.hours_pct ?? 0) >= avisoPct || (p.cycles_pct ?? 0) >= avisoPct));

  const selected = lista.find((e) => e.id === selectedId) || filtered[0] || null;
  const hasFilters = search.trim() !== '';
  const clear = () => setSearch('');

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b bg-card px-4 py-2.5 sm:px-5">
        <div className="relative min-w-[180px] flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar equipo…" className="h-8 pl-8 text-xs" />
        </div>
        {hasFilters && (
          <Button variant="ghost" size="sm" className="h-8 gap-1.5 px-2 text-xs text-muted-foreground" onClick={clear}>
            <RotateCcw className="h-3 w-3" /> Limpiar
          </Button>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-2 border-b bg-muted/20 px-4 py-2 sm:px-5">
        <Wrench className="h-3.5 w-3.5 text-muted-foreground" />
        <p className="text-[11px] text-muted-foreground">
          Mantenimiento preventivo: periodicidad, horas/ciclos de uso, checklist, órdenes de trabajo y próximos servicios.
        </p>
      </div>

      {filtered.length === 0 ? (
        <EmptyState icon={Wrench} title="Ningún equipo coincide con la búsqueda" description="Ajusta la búsqueda para ver el plan de mantenimiento de un equipo."
          action={hasFilters && <Button variant="outline" size="sm" className="mt-4 gap-1.5 bg-card" onClick={clear}><RotateCcw className="h-3.5 w-3.5" /> Limpiar</Button>} />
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
                  <p className="mt-0.5 text-[11px] text-muted-foreground">Próximo: {e.status === 'retirado' ? '—' : e.next_due_on ?? 'sin plan'}</p>
                  {usoCercano(e.id) && (
                    <p className="mt-1.5 inline-flex items-center gap-1 text-[11px] text-amber-700"><AlertTriangle className="h-3 w-3" /> Uso próximo al umbral</p>
                  )}
                  {e.open_work_orders > 0 && <p className="mt-1 text-[11px] text-muted-foreground">{e.open_work_orders} orden(es) abierta(s)</p>}
                </button>
              );
            })}
          </div>

          <div className={cn('min-h-0 flex-1', selected ? 'flex' : 'hidden lg:flex')}>
            {selected ? (
              <MantenimientoDetalle key={selected.id} equipo={selected} planes={planes} />
            ) : (
              <EmptyState icon={Wrench} title="Selecciona un equipo" description="Elige un equipo para ver su plan de mantenimiento preventivo, checklist y próximos servicios." />
            )}
          </div>
        </div>
      )}
    </div>
  );
};

const MantenimientoDetalle = ({ equipo, planes }) => {
  const { puedeGestionar, puedeValorar, verEconomia } = useEquipos();
  const { ejecutar, busy } = useComandoEquipos();
  const ordenes = useConsultaEquipos(`/equipos/ordenes?equipo_id=${equipo.id}&estado=todas`);
  const [planSheet, setPlanSheet] = useState(null); // {plan|null}
  const [reprogramar, setReprogramar] = useState(null);
  const [programar, setProgramar] = useState(null); // {planId}
  const [cerrar, setCerrar] = useState(null);
  const [cancelar, setCancelar] = useState(null);
  const [costo, setCosto] = useState(null);
  const [anular, setAnular] = useState(null);
  const [uso, setUso] = useState(false);
  const [registrando, setRegistrando] = useState(null);
  const misPlanes = (planes.data?.items ?? []).filter((p) => p.equipment_id === equipo.id);
  const avisoPct = planes.data?.aviso_pct ?? null;
  const items = ordenes.data?.items ?? [];
  const abiertas = items.filter((w) => w.status === 'abierta' || w.status === 'en_proceso');
  const recientes = items.filter((w) => w.status === 'cerrada' || w.status === 'cancelada').slice(0, 8);
  const retirado = equipo.status === 'retirado';

  // «Registrar servicio»: abre (o reutiliza) la orden preventiva del plan y pasa directo al cierre con evidencia.
  const registrarServicio = async (plan) => {
    if (plan.open_work_order) {
      const w = items.find((x) => x.id === plan.open_work_order.id);
      if (w) { setCerrar(w); return; }
    }
    setRegistrando(plan.id);
    const r = await ejecutar(`/equipos/${equipo.id}/ordenes`, { kind: 'preventivo', plan_id: plan.id, title: plan.name, description: null, scheduled_for: null, assigned_staff_id: null },
      { success: (x) => `Orden ${x.work_order_code} abierta: registra la evidencia y ciérrala` });
    setRegistrando(null);
    if (r) setCerrar({ id: r.work_order_id, code: r.work_order_code, revision: r.revision, equipment_code: equipo.code, title: plan.name, checklist: plan.checklist, evidence_count: 0, open_blocks: [] });
  };
  const iniciar = (w) => ejecutar(`/equipos/ordenes/${w.id}/inicio`, { expected_revision: w.revision }, { success: `Orden ${w.code} en proceso` });

  return (
    <div className="flex h-full min-h-0 w-full flex-col">
      <div className="shrink-0 border-b bg-card px-4 py-3 sm:px-5">
        <div className="flex items-start gap-3">
          <EquipoIcon tipo={equipo.type_code} />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <span className="font-mono text-xs text-muted-foreground">{equipo.code}</span>
              <StatusBadge status={equipo.status} />
            </div>
            <h2 className="mt-1 text-base font-bold tracking-tight">{equipo.name}</h2>
            <p className="text-[11px] text-muted-foreground">Plan de mantenimiento preventivo y órdenes de trabajo</p>
          </div>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-5">
        <EstadoConsulta query={planes} loadingLabel="Cargando planes…">
          {misPlanes.length === 0 ? (
            <div className="rounded-lg border border-dashed p-4 text-center text-[12px] text-muted-foreground">
              Este equipo no tiene planes preventivos.{puedeGestionar && !retirado && ' Crea uno con «Nuevo plan».'}
            </div>
          ) : misPlanes.map((p, idx) => (
            <div key={p.id}>
              {idx > 0 && <Separator className="my-4" />}
              <section>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold">{p.name} {!p.active && <Badge tone="slate">Inactivo</Badge>}</h3>
                  {p.calendar_status === 'vencido' && <Badge tone="red">Vencido hace {-p.days_to_due} día(s)</Badge>}
                  {p.calendar_status === 'proximo' && <Badge tone="amber">Próximo en {p.days_to_due} día(s)</Badge>}
                </div>
                <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-3">
                  <Field label="Frecuencia" value={frecuenciaTexto(p)} />
                  <Field label="Último servicio" value={p.last_done_on ?? 'Sin registro'} />
                  <Field label="Próximo servicio" value={p.next_due_on} />
                </dl>
                <div className="mt-3 space-y-3">
                  {p.cycles_threshold && <UsoBar icon={Gauge} label="Ciclos desde el último servicio" actual={p.cycles_since} umbral={p.cycles_threshold} pct={p.cycles_pct} aviso={avisoPct} />}
                  {p.hours_threshold && <UsoBar icon={CalendarClock} label="Horas activas desde el último servicio" actual={p.hours_since} umbral={p.hours_threshold} pct={p.hours_pct} aviso={avisoPct} suffix=" h" />}
                  {!p.cycles_threshold && !p.hours_threshold && <p className="text-[11px] text-muted-foreground">Sin umbrales de uso definidos.</p>}
                </div>
                {p.checklist.length > 0 && (
                  <ul className="mt-3 space-y-1.5">
                    {p.checklist.map((item) => (
                      <li key={item.id} className="flex items-center gap-2.5 rounded-lg border bg-card px-3 py-1.5 text-[12px] text-foreground">
                        <Circle className="h-3.5 w-3.5 shrink-0 text-muted-foreground/50" /> {item.label}
                      </li>
                    ))}
                  </ul>
                )}
                {puedeGestionar && !retirado && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {p.active && (
                      <Button size="sm" className="h-7 gap-1.5 text-[11px]" disabled={registrando === p.id} onClick={() => registrarServicio(p)}>
                        {registrando === p.id ? <Loader2 className="h-3 w-3 animate-spin" /> : <CheckCircle2 className="h-3 w-3" />} Registrar servicio
                      </Button>
                    )}
                    {p.active && <Button variant="outline" size="sm" className="h-7 gap-1.5 text-[11px]" onClick={() => setReprogramar(p)}><CalendarClock className="h-3 w-3" /> Reprogramar</Button>}
                    <Button variant="ghost" size="sm" className="h-7 gap-1.5 text-[11px]" onClick={() => setPlanSheet({ plan: p })}><Pencil className="h-3 w-3" /> Editar plan</Button>
                  </div>
                )}
              </section>
            </div>
          ))}
        </EstadoConsulta>

        <Separator className="my-4" />

        <section>
          <h3 className="text-sm font-semibold">Órdenes de trabajo</h3>
          <EstadoConsulta query={ordenes} loadingLabel="Cargando órdenes…">
            {abiertas.length === 0 && recientes.length === 0 && <p className="mt-2 text-[11px] text-muted-foreground">Sin órdenes de mantenimiento registradas.</p>}
            <div className="mt-3 space-y-2">
              {[...abiertas, ...recientes].map((w) => {
                const st = ORDEN_ESTADO[w.status];
                const abierta = w.status === 'abierta' || w.status === 'en_proceso';
                return (
                  <div key={w.id} className={cn('rounded-lg border bg-card p-3', abierta && 'border-amber-200')}>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-[11px] font-medium">{w.code}</span>
                      <Badge tone={st.tone}>{st.label}</Badge>
                      <Badge tone={w.kind === 'preventivo' ? 'blue' : 'orange'}>{ORDEN_KIND[w.kind]} · {ORDEN_ORIGEN[w.origin]}</Badge>
                      {w.severity && <Badge tone={w.severity === 'alta' ? 'red' : w.severity === 'media' ? 'amber' : 'slate'}>Severidad {w.severity}</Badge>}
                      <span className="ml-auto inline-flex items-center gap-1 text-[10px] text-muted-foreground"><Paperclip className="h-3 w-3" /> {w.evidence_count}</span>
                    </div>
                    <p className="mt-1.5 text-[12px] font-medium text-foreground">{w.title}</p>
                    {w.description && <p className="mt-0.5 text-[11px] text-muted-foreground">{w.description}</p>}
                    <p className="mt-1 text-[10px] text-muted-foreground">
                      Abierta {w.created_at?.slice(0, 10)} por {w.opened_by_name}{w.scheduled_for && ` · programada ${w.scheduled_for}`}{w.assigned_name && ` · asignada a ${w.assigned_name}`}
                      {w.closed_on && ` · cerrada ${w.closed_on} por ${w.closed_by_name}`}{w.cancel_reason && ` · cancelada: ${w.cancel_reason}`}
                    </p>
                    {w.resolution && <p className="mt-1.5 rounded-md bg-emerald-50 px-2 py-1 text-[11px] text-emerald-800"><span className="font-semibold">Resolución: </span>{w.resolution}</p>}
                    {w.lines.length > 0 && (
                      <div className="mt-2 divide-y rounded-md border">
                        {w.lines.map((l) => <LineaCosto key={l.id} l={l} verEconomia={verEconomia} puedeAnular={(puedeGestionar && (!l.has_amount || verEconomia)) || (puedeValorar && l.has_amount)} onAnular={(x) => setAnular({ orden: w, linea: x })} />)}
                        {verEconomia && <div className="flex justify-between px-2.5 py-1.5 text-[11px] font-semibold"><span>Total registrado</span><span className="font-mono">{money(w.total_cost ?? '0')}</span></div>}
                      </div>
                    )}
                    {(puedeGestionar || puedeValorar) && w.status !== 'cancelada' && (
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {puedeGestionar && w.status === 'abierta' && <Button variant="outline" size="sm" className="h-7 gap-1 text-[11px]" onClick={() => iniciar(w)} disabled={busy}><Play className="h-3 w-3" /> Iniciar</Button>}
                        {puedeGestionar && abierta && <Button size="sm" className="h-7 gap-1 text-[11px]" onClick={() => setCerrar(w)}><CheckCircle2 className="h-3 w-3" /> Cerrar orden</Button>}
                        <Button variant="outline" size="sm" className="h-7 gap-1 text-[11px]" onClick={() => setCosto(w)}><Coins className="h-3 w-3" /> Refacciones y costos</Button>
                        {puedeGestionar && abierta && <Button variant="ghost" size="sm" className="h-7 gap-1 text-[11px] text-muted-foreground" onClick={() => setCancelar(w)}><XCircle className="h-3 w-3" /> Cancelar</Button>}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </EstadoConsulta>
        </section>
      </div>

      <div className="shrink-0 border-t bg-card px-4 py-3 sm:px-5">
        <div className="flex flex-wrap items-center gap-2">
          {puedeGestionar && !retirado ? (
            <>
              <Button size="sm" className="gap-1.5" onClick={() => setProgramar({ planId: null })}><Wrench className="h-3.5 w-3.5" /> Programar mantenimiento</Button>
              <Button variant="outline" size="sm" className="gap-1.5" onClick={() => setPlanSheet({ plan: null })}><Plus className="h-3.5 w-3.5" /> Nuevo plan</Button>
              <Button variant="outline" size="sm" className="gap-1.5" onClick={() => setUso(true)}><Activity className="h-3.5 w-3.5" /> Registrar uso</Button>
            </>
          ) : <SoloLectura />}
        </div>
      </div>

      <PlanSheet open={Boolean(planSheet)} onOpenChange={(o) => !o && setPlanSheet(null)} equipo={equipo} plan={planSheet?.plan ?? null} />
      <ReprogramarDialog open={Boolean(reprogramar)} onOpenChange={(o) => !o && setReprogramar(null)} plan={reprogramar} />
      <OrdenDialog open={Boolean(programar)} onOpenChange={(o) => !o && setProgramar(null)} equipoId={equipo.id} planId={programar?.planId} />
      <CierreSheet open={Boolean(cerrar)} onOpenChange={(o) => !o && setCerrar(null)} orden={cerrar} />
      <CostoDialog open={Boolean(costo)} onOpenChange={(o) => !o && setCosto(null)} orden={costo} />
      <UsoDialog open={uso} onOpenChange={setUso} equipoId={equipo.id} />
      <MotivoDialog open={Boolean(cancelar)} onOpenChange={(o) => !o && setCancelar(null)} title={`Cancelar orden ${cancelar?.code ?? ''}`} destructive busy={busy}
        description="La orden queda cancelada (terminal) y se registra en el historial." confirmLabel="Cancelar orden"
        onConfirm={(reason) => ejecutar(`/equipos/ordenes/${cancelar.id}/cancelacion`, { expected_revision: cancelar.revision, reason }, { success: `Orden ${cancelar.code} cancelada` })} />
      <MotivoDialog open={Boolean(anular)} onOpenChange={(o) => !o && setAnular(null)} title="Anular línea de costo" busy={busy}
        description={anular ? `${anular.linea.description} · se registra un contramovimiento; la línea original se conserva.` : ''} confirmLabel="Anular"
        onConfirm={(reason) => ejecutar(`/equipos/ordenes/${anular.orden.id}/costos/${anular.linea.id}/anulacion`, { reason }, { success: 'Línea anulada' })} />
    </div>
  );
};

const UsoBar = ({ icon: Icon, label, actual, umbral, pct, aviso, suffix = '' }) => {
  const nivel = pct >= 100 ? 'umbral' : aviso !== null && pct >= aviso ? 'aviso' : 'ok';
  const bar = nivel === 'umbral' ? 'bg-red-400' : nivel === 'aviso' ? 'bg-amber-400' : 'bg-emerald-400';
  return (
    <div className="rounded-lg border bg-card p-3">
      <div className="flex items-center justify-between">
        <span className="inline-flex items-center gap-1.5 text-[12px] font-medium text-foreground"><Icon className="h-3.5 w-3.5 text-muted-foreground" /> {label}</span>
        <span className="font-mono text-[11px] tabular-nums text-muted-foreground">{actual}{suffix} / {umbral}{suffix}</span>
      </div>
      <div className="mt-2 h-2 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={label}>
        <div className={cn('h-full rounded-full', bar)} style={{ width: `${Math.min(100, pct ?? 0)}%` }} />
      </div>
      <p className={cn('mt-1.5 text-[11px]', nivel === 'umbral' ? 'text-red-700' : nivel === 'aviso' ? 'text-amber-700' : 'text-emerald-700')}>
        {nivel === 'umbral' ? 'Umbral alcanzado — programar servicio' : nivel === 'aviso' ? `Próximo al umbral (aviso configurado: ${aviso} %) — planificar servicio` : 'Dentro del periodo de uso'}
      </p>
    </div>
  );
};

export default Mantenimiento;
