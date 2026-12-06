import { useMemo, useState } from 'react';
import {
  RotateCcw,
  Wrench,
  CheckCircle2,
  Circle,
  CalendarClock,
  Gauge,
  Plus,
  Pencil,
  Play,
  XCircle,
  Coins,
  Paperclip,
  Loader2,
  MoreHorizontal,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { cn } from '@/lib/utils';
import { ORDEN_ESTADO, ORDEN_KIND, ORDEN_ORIGEN, frecuenciaTexto, money, fechaCorta } from './meta';
import { useEquipos, useComandoEquipos, useConsultaEquipos } from './datos';
import { PlanSheet, ReprogramarDialog, OrdenDialog, CierreSheet, CostoDialog, MotivoDialog, LineaCosto, EquipoSelect } from './dialogos';
import { EmptyState, StatusBadge, Field, Badge, SoloLectura, EstadoConsulta } from './shared';
import { fecha, conFechas } from '@/lib/fechas';

const abierta = (w) => w.status === 'abierta' || w.status === 'en_proceso';

// Diálogos que comparten la agenda del laboratorio y el apartado de un equipo (cerrar, cancelar, costos, anular línea).
const useAccionesOrden = () => {
  const { ejecutar, busy } = useComandoEquipos();
  const [cerrar, setCerrar] = useState(null);
  const [cancelar, setCancelar] = useState(null);
  const [costo, setCosto] = useState(null);
  const [anular, setAnular] = useState(null);
  const iniciar = (w) => ejecutar(`/equipos/ordenes/${w.id}/inicio`, { expected_revision: w.revision }, { success: `Orden ${w.code} en proceso` });
  const dialogos = (
    <>
      <CierreSheet open={Boolean(cerrar)} onOpenChange={(o) => !o && setCerrar(null)} orden={cerrar} />
      <CostoDialog open={Boolean(costo)} onOpenChange={(o) => !o && setCosto(null)} orden={costo} />
      <MotivoDialog open={Boolean(cancelar)} onOpenChange={(o) => !o && setCancelar(null)} title={`Cancelar orden ${cancelar?.code ?? ''}`} destructive busy={busy}
        description="La orden se cancela y queda en el historial." confirmLabel="Cancelar orden"
        onConfirm={(reason) => ejecutar(`/equipos/ordenes/${cancelar.id}/cancelacion`, { expected_revision: cancelar.revision, reason }, { success: `Orden ${cancelar.code} cancelada` })} />
      <MotivoDialog open={Boolean(anular)} onOpenChange={(o) => !o && setAnular(null)} title="Anular línea de costo" busy={busy}
        description={anular ? `${anular.linea.description} · se anula esta línea de costo.` : ''} confirmLabel="Anular"
        onConfirm={(reason) => ejecutar(`/equipos/ordenes/${anular.orden.id}/costos/${anular.linea.id}/anulacion`, { reason }, { success: 'Línea anulada' })} />
    </>
  );
  return { busy, iniciar, setCerrar, setCancelar, setCosto, setAnular, dialogos };
};

// ── Agenda del laboratorio ───────────────────────────────────────────────────────────────────────────
const Mantenimiento = ({ onOpenFicha }) => {
  const { lista, puedeGestionar, puedeValorar, verEconomia } = useEquipos();
  const abiertas = useConsultaEquipos('/equipos/ordenes?estado=abiertas');
  const planes = useConsultaEquipos('/equipos/planes');
  const [seg, setSeg] = useState('abiertas');
  const cerradas = useConsultaEquipos(seg === 'cerradas' ? '/equipos/ordenes?estado=cerradas' : null);
  const [equipoF, setEquipoF] = useState('all');
  const [tipoF, setTipoF] = useState('all');
  const [nuevoPlan, setNuevoPlan] = useState(null); // {equipoId|null, paso:'elegir'|'plan'}
  const [programar, setProgramar] = useState(null); // {equipoId, planId}
  const acc = useAccionesOrden();

  const planesItems = useMemo(() => planes.data?.items ?? [], [planes.data]);
  const planesActivos = planesItems.filter((p) => p.active);
  const avisoPct = planes.data?.aviso_pct ?? null;
  const hasFilters = equipoF !== 'all' || tipoF !== 'all';
  const clear = () => { setEquipoF('all'); setTipoF('all'); };

  const ordenes = seg === 'cerradas' ? cerradas : abiertas;
  const filtradas = useMemo(() => (ordenes.data?.items ?? []).filter((w) =>
    (equipoF === 'all' || w.equipment_id === equipoF) && (tipoF === 'all' || w.kind === tipoF)), [ordenes.data, equipoF, tipoF]);
  const planesFiltrados = useMemo(() => planesItems.filter((p) => equipoF === 'all' || p.equipment_id === equipoF), [planesItems, equipoF]);
  const equipoDe = (id) => lista.find((e) => e.id === id);

  const SEGS = [
    { id: 'abiertas', label: 'Órdenes abiertas', n: abiertas.data?.items?.length },
    { id: 'planes', label: 'Planes', n: planesActivos.length },
    { id: 'cerradas', label: 'Cerradas' },
  ];

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b bg-card px-4 py-2.5 sm:px-5">
        <div role="tablist" aria-label="Qué mostrar" className="inline-flex rounded-lg border bg-muted/40 p-0.5">
          {SEGS.map((s) => (
            <button key={s.id} type="button" role="tab" aria-selected={seg === s.id} onClick={() => setSeg(s.id)}
              className={cn('h-8 rounded-md px-3 text-xs font-medium transition-colors', seg === s.id ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground')}>
              {s.label}{s.n !== undefined && <span className="ml-1.5 tabular-nums">{s.n}</span>}
            </button>
          ))}
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <Select value={equipoF} onValueChange={setEquipoF}>
            <SelectTrigger className="h-9 w-[200px] text-xs" aria-label="Equipo"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Equipo: Todos</SelectItem>
              {lista.map((e) => <SelectItem key={e.id} value={e.id}>{e.code} · {e.name}</SelectItem>)}
            </SelectContent>
          </Select>
          {seg !== 'planes' && (
            <Select value={tipoF} onValueChange={setTipoF}>
              <SelectTrigger className="h-9 w-[170px] text-xs" aria-label="Tipo"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Tipo: Todos</SelectItem>
                <SelectItem value="preventivo">Preventiva</SelectItem>
                <SelectItem value="correctivo">Correctiva</SelectItem>
              </SelectContent>
            </Select>
          )}
          {hasFilters && (
            <Button variant="ghost" size="sm" className="h-9 gap-1.5 px-2 text-xs text-muted-foreground" onClick={clear}>
              <RotateCcw className="h-3 w-3" /> Quitar filtros
            </Button>
          )}
          {/* B8 (David, 2026-12-05): «Nuevo plan» solo en la pestaña Planes. */}
          {puedeGestionar && seg === 'planes' && <Button size="sm" className="h-9 gap-1.5" onClick={() => setNuevoPlan({ equipoId: null, paso: 'elegir' })}><Plus className="h-3.5 w-3.5" /> Nuevo plan</Button>}
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-6">
        {seg === 'planes' ? (
          <EstadoConsulta query={planes} loadingLabel="Cargando planes…">
            <ProximosLista planes={planesFiltrados} aviso={avisoPct} equipoDe={equipoDe} onOpenFicha={onOpenFicha}
              puedeProgramar={puedeGestionar} onProgramar={(p) => setProgramar({ equipoId: p.equipment_id, planId: p.id })}
              vacio="No hay planes de mantenimiento." />
          </EstadoConsulta>
        ) : (
          <>
            <EstadoConsulta query={ordenes} loadingLabel="Cargando órdenes…">
              {filtradas.length === 0 ? (
                <EmptyState icon={Wrench} title={hasFilters ? 'Ninguna orden coincide con los filtros' : seg === 'cerradas' ? 'Todavía no hay órdenes cerradas' : 'No hay órdenes abiertas'}
                  description={hasFilters ? 'Quita los filtros para ver todas.' : undefined}
                  action={hasFilters && <Button variant="outline" size="sm" className="mt-4 gap-1.5 bg-card" onClick={clear}><RotateCcw className="h-3.5 w-3.5" /> Quitar filtros</Button>} />
              ) : (
                <>
                  <p className="mb-2 text-[11px] text-muted-foreground">Mostrando {filtradas.length} de {ordenes.data?.items?.length ?? 0}</p>
                  <div className="overflow-hidden rounded-xl border">
                    <table className="w-full text-left text-[12px]">
                      <thead className="bg-muted/40 text-[10px] uppercase tracking-wide text-muted-foreground">
                        <tr>
                          <th className="px-3 py-2 font-medium">Folio</th>
                          <th className="px-3 py-2 font-medium">Equipo</th>
                          <th className="hidden px-3 py-2 font-medium sm:table-cell">Tipo</th>
                          <th className="px-3 py-2 font-medium">Qué se hace</th>
                          <th className="hidden px-3 py-2 font-medium md:table-cell">Desde</th>
                          <th className="hidden px-3 py-2 font-medium lg:table-cell">Quién</th>
                          <th className="px-3 py-2 font-medium">Estado</th>
                          {seg === 'cerradas' && verEconomia && <th className="px-3 py-2 text-right font-medium">Costo</th>}
                          <th className="px-3 py-2"><span className="sr-only">Acciones</span></th>
                        </tr>
                      </thead>
                      <tbody className="divide-y bg-card">
                        {filtradas.map((w) => {
                          const st = ORDEN_ESTADO[w.status];
                          const q = equipoDe(w.equipment_id);
                          return (
                            <tr key={w.id}>
                              <td className="whitespace-nowrap px-3 py-2.5 font-mono text-[11px] font-medium">{w.code}</td>
                              <td className="px-3 py-2.5">
                                <button type="button" className="text-left hover:underline" onClick={() => onOpenFicha?.(w.equipment_id, 'mantenimiento')} aria-label={`Abrir ${w.equipment_code}`}>
                                  <span className="font-mono text-[11px] text-muted-foreground">{w.equipment_code}</span>
                                  <span className="block max-w-[180px] truncate font-medium text-foreground">{w.equipment_name}</span>
                                </button>
                                {q && q.status === 'retirado' && <StatusBadge status="retirado" />}
                              </td>
                              <td className="hidden px-3 py-2.5 sm:table-cell"><Badge tone={w.kind === 'preventivo' ? 'blue' : 'orange'}>{ORDEN_KIND[w.kind]}</Badge></td>
                              <td className="px-3 py-2.5">
                                <p className="font-medium text-foreground">{w.title}</p>
                                {w.severity && <p className="text-[10px] text-muted-foreground">Severidad {w.severity}</p>}
                              </td>
                              <td className="hidden px-3 py-2.5 text-[11px] text-muted-foreground md:table-cell">{seg === 'cerradas' ? (w.closed_on ?? '—') : fechaCorta(w.started_at ?? w.created_at)}</td>
                              <td className="hidden px-3 py-2.5 text-muted-foreground lg:table-cell">{w.assigned_name ?? w.opened_by_name ?? '—'}</td>
                              <td className="whitespace-nowrap px-3 py-2.5"><Badge tone={st.tone}>{st.label}</Badge></td>
                              {seg === 'cerradas' && verEconomia && <td className="px-3 py-2.5 text-right font-mono tabular-nums">{money(w.total_cost ?? '0')}</td>}
                              <td className="px-3 py-2.5">
                                <div className="flex items-center justify-end gap-1">
                                  {puedeGestionar && w.status === 'abierta' && (
                                    <Button variant="outline" size="sm" className="h-9 gap-1 text-xs" onClick={() => acc.iniciar(w)} disabled={acc.busy}><Play className="h-3 w-3" /> Iniciar</Button>
                                  )}
                                  {puedeGestionar && w.status === 'en_proceso' && (
                                    <Button size="sm" className="h-9 gap-1 text-xs" onClick={() => acc.setCerrar(w)}><CheckCircle2 className="h-3 w-3" /> Cerrar</Button>
                                  )}
                                  {w.status !== 'cancelada' && (puedeGestionar || puedeValorar) && (
                                    <DropdownMenu>
                                      <DropdownMenuTrigger asChild>
                                        <Button variant="ghost" size="icon" className="h-9 w-9" aria-label={`Más acciones de ${w.code}`}><MoreHorizontal className="h-4 w-4" /></Button>
                                      </DropdownMenuTrigger>
                                      <DropdownMenuContent align="end">
                                        {/* Una orden abierta también se puede cerrar sin iniciarla (misma regla que la ficha). */}
                                        {puedeGestionar && w.status === 'abierta' && <DropdownMenuItem onSelect={() => acc.setCerrar(w)}><CheckCircle2 className="mr-2 h-3.5 w-3.5" /> Cerrar orden</DropdownMenuItem>}
                                        {(puedeGestionar || puedeValorar) && <DropdownMenuItem onSelect={() => acc.setCosto(w)}><Coins className="mr-2 h-3.5 w-3.5" /> Agregar refacción o costo</DropdownMenuItem>}
                                        {puedeGestionar && abierta(w) && <DropdownMenuItem onSelect={() => acc.setCancelar(w)}><XCircle className="mr-2 h-3.5 w-3.5" /> Cancelar orden</DropdownMenuItem>}
                                      </DropdownMenuContent>
                                    </DropdownMenu>
                                  )}
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </EstadoConsulta>

            <section className="mt-6">
              <h2 className="text-sm font-semibold">Próximos mantenimientos</h2>
              <div className="mt-3">
                <EstadoConsulta query={planes} loadingLabel="Cargando planes…">
                  <ProximosLista planes={planesFiltrados.filter((p) => p.active).slice(0, 5)} aviso={avisoPct} equipoDe={equipoDe} onOpenFicha={onOpenFicha}
                    puedeProgramar={puedeGestionar} onProgramar={(p) => setProgramar({ equipoId: p.equipment_id, planId: p.id })}
                    vacio="No hay mantenimientos próximos." compacto />
                </EstadoConsulta>
              </div>
            </section>
          </>
        )}
        {!puedeGestionar && <div className="mt-4"><SoloLectura /></div>}
      </div>

      <Dialog open={nuevoPlan?.paso === 'elegir'} onOpenChange={(o) => !o && setNuevoPlan(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="text-base">Nuevo plan de mantenimiento</DialogTitle>
            <DialogDescription className="text-xs">Elige el equipo al que pertenece el plan.</DialogDescription>
          </DialogHeader>
          <EquipoSelect value={nuevoPlan?.equipoId ?? undefined} onChange={(v) => setNuevoPlan((s) => ({ ...s, equipoId: v }))} />
          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" onClick={() => setNuevoPlan(null)}>Cancelar</Button>
            <Button type="button" disabled={!nuevoPlan?.equipoId} onClick={() => setNuevoPlan((s) => ({ ...s, paso: 'plan' }))}>Continuar</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <PlanSheet open={nuevoPlan?.paso === 'plan'} onOpenChange={(o) => !o && setNuevoPlan(null)} equipo={equipoDe(nuevoPlan?.equipoId) ?? null} plan={null} />
      <OrdenDialog open={Boolean(programar)} onOpenChange={(o) => !o && setProgramar(null)} equipoId={programar?.equipoId} planId={programar?.planId} />
      {acc.dialogos}
    </div>
  );
};

// Planes en orden de urgencia: primero lo vencido y lo que ya está cerca de su límite de uso, luego por fecha.
const urgencia = (p, aviso) => {
  const pct = Math.max(p.hours_pct ?? 0, p.cycles_pct ?? 0);
  const porUso = pct >= (aviso ?? 100);
  return porUso ? Math.min(p.days_to_due, 0) : p.days_to_due;
};

const ProximosLista = ({ planes, aviso, equipoDe, onOpenFicha, puedeProgramar, onProgramar, vacio, compacto }) => {
  const orden = useMemo(() => [...planes].sort((a, b) => urgencia(a, aviso) - urgencia(b, aviso)), [planes, aviso]);
  if (orden.length === 0) return <p className="rounded-lg border border-dashed p-4 text-center text-[12px] text-muted-foreground">{vacio}</p>;
  return (
    <div className="divide-y overflow-hidden rounded-xl border bg-card">
      {orden.map((p) => {
        const eq = equipoDe(p.equipment_id);
        const horas = p.hours_threshold ? `${p.hours_since} de ${p.hours_threshold} h` : null;
        const ciclos = p.cycles_threshold ? `${p.cycles_since} de ${p.cycles_threshold} ciclos` : null;
        const pct = Math.max(p.hours_pct ?? 0, p.cycles_pct ?? 0);
        const cerca = aviso !== null && pct >= aviso;
        return (
          <div key={p.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-3 py-2.5 text-[12px]">
            <button type="button" className="min-w-[160px] text-left hover:underline" onClick={() => onOpenFicha?.(p.equipment_id, 'mantenimiento')} aria-label={`Abrir ${p.equipment_code}`}>
              <span className="font-mono text-[11px] text-muted-foreground">{p.equipment_code}</span>
              <span className="block truncate font-medium text-foreground">{eq?.name ?? ''}</span>
            </button>
            <div className="min-w-[180px] flex-1">
              <p className="font-medium text-foreground">{p.name}</p>
              {!compacto && <p className="text-[11px] text-muted-foreground">{frecuenciaTexto(p)} · último: {p.last_done_on ? fecha(p.last_done_on) : 'sin registro'}</p>}
            </div>
            <div className="text-[11px] text-muted-foreground">
              {p.open_work_order ? <Badge tone="blue">En curso · {p.open_work_order.code}</Badge>
                : !p.active ? <Badge tone="slate">Inactivo</Badge>
                  : p.days_to_due < 0 ? <Badge tone="orange">Vencido hace {-p.days_to_due} día(s)</Badge>
                    : <span>Próximo: {fecha(p.next_due_on)}</span>}
              {(horas || ciclos) && <span className={cn('ml-2 font-mono tabular-nums', cerca && 'font-semibold text-amber-700')}>{[horas, ciclos].filter(Boolean).join(' · ')}</span>}
            </div>
            {puedeProgramar && p.active && !p.open_work_order && eq?.status !== 'retirado' && (
              <Button variant="outline" size="sm" className="h-9 gap-1 text-xs" onClick={() => onProgramar(p)}><CalendarClock className="h-3 w-3" /> Programar</Button>
            )}
          </div>
        );
      })}
    </div>
  );
};

// ── Mantenimiento de un equipo (apartado de la ficha) ────────────────────────────────────────────────
export const MantenimientoEquipo = ({ equipo }) => {
  const { puedeGestionar, puedeValorar, verEconomia } = useEquipos();
  const { ejecutar } = useComandoEquipos();
  const planes = useConsultaEquipos(`/equipos/planes?equipo_id=${equipo.id}`);
  const ordenes = useConsultaEquipos(`/equipos/ordenes?equipo_id=${equipo.id}&estado=todas`);
  const [planSheet, setPlanSheet] = useState(null); // {plan|null}
  const [reprogramar, setReprogramar] = useState(null);
  const [programar, setProgramar] = useState(false);
  const [registrando, setRegistrando] = useState(null);
  const acc = useAccionesOrden();
  const misPlanes = planes.data?.items ?? [];
  const avisoPct = planes.data?.aviso_pct ?? null;
  const items = ordenes.data?.items ?? [];
  const pendientes = items.filter(abierta);
  const recientes = items.filter((w) => w.status === 'cerrada' || w.status === 'cancelada').slice(0, 8);
  const retirado = equipo.status === 'retirado';

  // «Registrar servicio»: abre (o reutiliza) la orden preventiva del plan y pasa directo al cierre con evidencia.
  const registrarServicio = async (plan) => {
    if (plan.open_work_order) {
      const w = items.find((x) => x.id === plan.open_work_order.id);
      if (w) { acc.setCerrar(w); return; }
    }
    setRegistrando(plan.id);
    const r = await ejecutar(`/equipos/${equipo.id}/ordenes`, { kind: 'preventivo', plan_id: plan.id, title: plan.name, description: null, scheduled_for: null, assigned_staff_id: null },
      { success: (x) => `Orden ${x.work_order_code} abierta: registra la evidencia y ciérrala` });
    setRegistrando(null);
    if (r) acc.setCerrar({ id: r.work_order_id, code: r.work_order_code, revision: r.revision, equipment_code: equipo.code, title: plan.name, checklist: plan.checklist, evidence_count: 0, open_blocks: [] });
  };

  return (
    <div className="space-y-5 px-4 py-4 sm:px-5">
      <div className="flex flex-wrap items-center gap-2">
        {puedeGestionar && !retirado ? (
          <>
            <Button size="sm" className="h-9 gap-1.5" onClick={() => setProgramar(true)}><Wrench className="h-3.5 w-3.5" /> Programar mantenimiento</Button>
            <Button variant="outline" size="sm" className="h-9 gap-1.5" onClick={() => setPlanSheet({ plan: null })}><Plus className="h-3.5 w-3.5" /> Nuevo plan</Button>
          </>
        ) : <SoloLectura />}
      </div>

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
                {p.calendar_status === 'vencido' && <Badge tone="orange">Vencido hace {-p.days_to_due} día(s)</Badge>}
                {p.calendar_status === 'proximo' && <Badge tone="amber">Próximo en {p.days_to_due} día(s)</Badge>}
              </div>
              <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-3">
                <Field label="Frecuencia" value={frecuenciaTexto(p)} />
                <Field label="Último servicio" value={p.last_done_on ? fecha(p.last_done_on) : 'Sin registro'} />
                <Field label="Próximo servicio" value={fecha(p.next_due_on)} />
              </dl>
              <div className="mt-3 space-y-3">
                {p.cycles_threshold && <UsoBar icon={Gauge} label="Ciclos desde el último servicio" actual={p.cycles_since} umbral={p.cycles_threshold} pct={p.cycles_pct} aviso={avisoPct} suffix=" ciclos" />}
                {p.hours_threshold && <UsoBar icon={CalendarClock} label="Horas desde el último servicio" actual={p.hours_since} umbral={p.hours_threshold} pct={p.hours_pct} aviso={avisoPct} suffix=" h" />}
              </div>
              {p.checklist.length > 0 && (
                <ul className="mt-3 space-y-1.5">
                  {p.checklist.map((item) => (
                    <li key={item.id} className="flex items-center gap-2.5 rounded-lg border bg-card px-3 py-1.5 text-[12px] text-foreground">
                      <Circle className="h-3.5 w-3.5 shrink-0 text-muted-foreground" /> {item.label}
                    </li>
                  ))}
                </ul>
              )}
              {puedeGestionar && !retirado && (
                <div className="mt-3 flex flex-wrap gap-2">
                  {p.active && (
                    <Button size="sm" className="h-9 gap-1.5 text-xs" disabled={registrando === p.id} onClick={() => registrarServicio(p)}>
                      {registrando === p.id ? <Loader2 className="h-3 w-3 animate-spin" /> : <CheckCircle2 className="h-3 w-3" />} Registrar servicio
                    </Button>
                  )}
                  {p.active && <Button variant="outline" size="sm" className="h-9 gap-1.5 text-xs" onClick={() => setReprogramar(p)}><CalendarClock className="h-3 w-3" /> Reprogramar</Button>}
                  <Button variant="ghost" size="sm" className="h-9 gap-1.5 text-xs" onClick={() => setPlanSheet({ plan: p })}><Pencil className="h-3 w-3" /> Editar plan</Button>
                </div>
              )}
            </section>
          </div>
        ))}
      </EstadoConsulta>

      <Separator />

      <section>
        <h3 className="text-sm font-semibold">Órdenes de trabajo</h3>
        <EstadoConsulta query={ordenes} loadingLabel="Cargando órdenes…">
          {pendientes.length === 0 && recientes.length === 0 && <p className="mt-2 text-[11px] text-muted-foreground">Sin órdenes de mantenimiento registradas.</p>}
          <div className="mt-3 space-y-2">
            {[...pendientes, ...recientes].map((w) => {
              const st = ORDEN_ESTADO[w.status];
              const viva = abierta(w);
              return (
                <div key={w.id} className={cn('rounded-lg border bg-card p-3', viva && 'border-amber-200')}>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-[11px] font-medium">{w.code}</span>
                    <Badge tone={st.tone}>{st.label}</Badge>
                    <Badge tone={w.kind === 'preventivo' ? 'blue' : 'orange'}>{ORDEN_KIND[w.kind]} · {ORDEN_ORIGEN[w.origin]}</Badge>
                    {w.severity && <Badge tone={w.severity === 'alta' ? 'orange' : w.severity === 'media' ? 'amber' : 'slate'}>Severidad {w.severity}</Badge>}
                    <span className="ml-auto inline-flex items-center gap-1 text-[10px] text-muted-foreground"><Paperclip className="h-3 w-3" /> {w.evidence_count}</span>
                  </div>
                  <p className="mt-1.5 text-[12px] font-medium text-foreground">{w.title}</p>
                  {w.description && <p className="mt-0.5 text-[11px] text-muted-foreground">{conFechas(w.description)}</p>}
                  <p className="mt-1 text-[10px] text-muted-foreground">
                    Abierta {fecha(w.created_at)} por {w.opened_by_name}{w.scheduled_for && ` · programada ${fecha(w.scheduled_for)}`}{w.assigned_name && ` · asignada a ${w.assigned_name}`}
                    {w.closed_on && ` · cerrada ${fecha(w.closed_on)} por ${w.closed_by_name}`}{w.cancel_reason && ` · cancelada: ${w.cancel_reason}`}
                  </p>
                  {w.resolution && <p className="mt-1.5 rounded-md bg-emerald-50 px-2 py-1 text-[11px] text-emerald-800"><span className="font-semibold">Resolución: </span>{w.resolution}</p>}
                  {w.lines.length > 0 && (
                    <div className="mt-2 divide-y rounded-md border">
                      {w.lines.map((l) => <LineaCosto key={l.id} l={l} verEconomia={verEconomia} puedeAnular={(puedeGestionar && (!l.has_amount || verEconomia)) || (puedeValorar && l.has_amount)} onAnular={(x) => acc.setAnular({ orden: w, linea: x })} />)}
                      {verEconomia && <div className="flex justify-between px-2.5 py-1.5 text-[11px] font-semibold"><span>Total registrado</span><span className="font-mono">{money(w.total_cost ?? '0')}</span></div>}
                    </div>
                  )}
                  {(puedeGestionar || puedeValorar) && w.status !== 'cancelada' && (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {puedeGestionar && w.status === 'abierta' && <Button variant="outline" size="sm" className="h-9 gap-1 text-xs" onClick={() => acc.iniciar(w)} disabled={acc.busy}><Play className="h-3 w-3" /> Iniciar</Button>}
                      {puedeGestionar && viva && <Button size="sm" className="h-9 gap-1 text-xs" onClick={() => acc.setCerrar(w)}><CheckCircle2 className="h-3 w-3" /> Cerrar orden</Button>}
                      <Button variant="outline" size="sm" className="h-9 gap-1 text-xs" onClick={() => acc.setCosto(w)}><Coins className="h-3 w-3" /> Refacciones y costos</Button>
                      {puedeGestionar && viva && <Button variant="ghost" size="sm" className="h-9 gap-1 text-xs text-muted-foreground" onClick={() => acc.setCancelar(w)}><XCircle className="h-3 w-3" /> Cancelar</Button>}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </EstadoConsulta>
      </section>

      <PlanSheet open={Boolean(planSheet)} onOpenChange={(o) => !o && setPlanSheet(null)} equipo={equipo} plan={planSheet?.plan ?? null} />
      <ReprogramarDialog open={Boolean(reprogramar)} onOpenChange={(o) => !o && setReprogramar(null)} plan={reprogramar} />
      <OrdenDialog open={programar} onOpenChange={setProgramar} equipoId={equipo.id} planId={null} />
      {acc.dialogos}
    </div>
  );
};

// Barra de uso: «460 de 500 h»; el color avisa (verde, ámbar cerca del límite, rojo al llegar).
const UsoBar = ({ icon: Icon, label, actual, umbral, pct, aviso, suffix = '' }) => {
  const nivel = pct >= 100 ? 'umbral' : aviso !== null && pct >= aviso ? 'aviso' : 'ok';
  const bar = nivel === 'umbral' ? 'bg-orange-400' : nivel === 'aviso' ? 'bg-amber-400' : 'bg-emerald-400';
  return (
    <div className="rounded-lg border bg-card p-3">
      <div className="flex items-center justify-between">
        <span className="inline-flex items-center gap-1.5 text-[12px] font-medium text-foreground"><Icon className="h-3.5 w-3.5 text-muted-foreground" /> {label}</span>
        <span className="font-mono text-[11px] tabular-nums text-muted-foreground">{actual} de {umbral}{suffix}</span>
      </div>
      <div className="mt-2 h-2 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={label}>
        <div className={cn('h-full rounded-full', bar)} style={{ width: `${Math.min(100, pct ?? 0)}%` }} />
      </div>
    </div>
  );
};

export default Mantenimiento;
