import { SEDES_ACTIVAS } from '@/lib/sedes';
import { useMemo, useState } from 'react';
import {
  ArrowLeft, ShieldAlert, FileText, Wrench, CheckCircle2, XCircle, Send, AlertTriangle, Archive, Undo2,
  MoreHorizontal, Lock, ArrowRight, Cog,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/utils';
import { money } from './meta';
import { useEquipos, useComandoEquipos, useConsultaEquipos } from './datos';
import { EquipoFormSheet, OrdenDialog, FallaDialog, MotivoDialog, BloqueoDialog, Adjuntos } from './dialogos';
import SolicitarRepuestoDialog from './SolicitarRepuestoDialog';
import { MantenimientoEquipo } from './Mantenimiento';
import { UsoEquipo } from './UsoReal';
import Bloqueos from './Bloqueos';
import Historial from './Historial';
import { useSession } from '@/lib/session';
import {
  EmptyState, LoadingState, StatusBadge, TipoBadge, EquipoIcon, Field, SoloLectura,
} from './shared';

const SECCIONES = [
  { id: 'datos', label: 'Datos' },
  { id: 'mantenimiento', label: 'Mantenimiento' },
  { id: 'uso', label: 'Uso' },
  { id: 'bloqueos', label: 'Bloqueos' },
  { id: 'historial', label: 'Historial' },
];

const FichaEquipo = ({ equipoId, seccion = 'datos', onSeccion, onVolver, onIrVista }) => {
  const { lista, equipos } = useEquipos();
  const equipo = lista.find((e) => e.id === equipoId) ?? null;
  const volver = (
    <Button variant="ghost" size="sm" className="h-9 gap-1.5 px-2 text-xs" onClick={onVolver}>
      <ArrowLeft className="h-3.5 w-3.5" /> Equipos
    </Button>
  );
  if (!equipo) {
    return (
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="shrink-0 border-b bg-card px-4 py-2 sm:px-5">{volver}</div>
        {equipos.data ? <EmptyState icon={Cog} title="No se encontró el equipo" description="Vuelve a la lista y elige otro equipo." /> : <LoadingState />}
      </div>
    );
  }
  return <FichaDetalle key={equipo.id} equipo={equipo} seccion={SECCIONES.some((s) => s.id === seccion) ? seccion : 'datos'}
    onSeccion={onSeccion} volver={volver} onIrVista={onIrVista} />;
};

const FichaDetalle = ({ equipo, seccion, onSeccion, volver, onIrVista }) => {
  const { puedeGestionar, verEconomia } = useEquipos();
  const { ejecutar, busy } = useComandoEquipos();
  const [editar, setEditar] = useState(false);
  const [programar, setProgramar] = useState(false);
  const [falla, setFalla] = useState(false);
  const [bloqueo, setBloqueo] = useState(false);
  const [liberar, setLiberar] = useState(false);
  const [baja, setBaja] = useState(false);
  const [repuesto, setRepuesto] = useState(false);
  // Presentación: la solicitud de compra exige `inventario.comprar` (el servidor vuelve a autorizar).
  const { can } = useSession();
  const puedeComprar = can('inventario.comprar');
  const retirado = equipo.status === 'retirado';

  return (
    <div className="flex h-full min-h-0 w-full flex-1 flex-col">
      <div className="shrink-0 border-b bg-card px-4 py-3 sm:px-5">
        {volver}
        <div className="mt-2 flex flex-wrap items-start gap-3">
          <EquipoIcon tipo={equipo.type_code} size="lg" />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-xs text-muted-foreground">{equipo.code}</span>
              <TipoBadge tipo={equipo.type_code} />
              <StatusBadge status={equipo.status} />
            </div>
            <h2 className="mt-1 text-base font-bold tracking-tight">{equipo.name}</h2>
            <p className="text-[11px] text-muted-foreground">{equipo.location ?? 'Sin ubicación registrada'}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {puedeGestionar ? (
              <>
                {!retirado && <Button size="sm" className="h-9 gap-1.5" onClick={() => setFalla(true)}><AlertTriangle className="h-3.5 w-3.5" /> Registrar falla</Button>}
                {!retirado && <Button variant="outline" size="sm" className="h-9 gap-1.5" onClick={() => setProgramar(true)}><Wrench className="h-3.5 w-3.5" /> Programar mantenimiento</Button>}
                <Button variant="outline" size="sm" className="h-9 gap-1.5" onClick={() => setEditar(true)}><FileText className="h-3.5 w-3.5" /> Editar ficha</Button>
              </>
            ) : <SoloLectura />}
            {puedeComprar ? (
              <Button variant="outline" size="sm" className="h-9 gap-1.5" onClick={() => setRepuesto(true)}><Send className="h-3.5 w-3.5" /> Solicitar repuesto</Button>
            ) : (
              <Button variant="outline" size="sm" className="h-9 gap-1.5" disabled title="Requiere el permiso de compras de Inventarios"><Send className="h-3.5 w-3.5" /> Solicitar repuesto</Button>
            )}
            {puedeGestionar && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="outline" size="icon" className="h-9 w-9" aria-label="Más acciones del equipo"><MoreHorizontal className="h-4 w-4" /></Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  {!retirado && !equipo.active_block && (
                    <DropdownMenuItem onSelect={() => setBloqueo(true)}><Lock className="mr-2 h-3.5 w-3.5" /> Registrar bloqueo</DropdownMenuItem>
                  )}
                  <DropdownMenuItem onSelect={() => setBaja(true)}>
                    {retirado ? <><Undo2 className="mr-2 h-3.5 w-3.5" /> Reactivar</> : <><Archive className="mr-2 h-3.5 w-3.5" /> Dar de baja</>}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>
        </div>
        <div role="tablist" aria-label="Apartados de la ficha" className="-mb-3 mt-3 flex gap-1 overflow-x-auto">
          {SECCIONES.map((s) => (
            <button
              key={s.id}
              type="button"
              role="tab"
              id={`ficha-tab-${s.id}`}
              aria-selected={seccion === s.id}
              aria-controls="ficha-panel"
              onClick={() => onSeccion?.(s.id)}
              className={cn('h-9 shrink-0 border-b-2 px-3 text-xs font-medium transition-colors',
                seccion === s.id ? 'border-primary text-primary' : 'border-transparent text-muted-foreground hover:text-foreground')}
            >
              {s.label}
            </button>
          ))}
        </div>
      </div>

      {equipo.active_block && (
        <div className="flex shrink-0 flex-wrap items-center gap-3 border-b border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-800 sm:px-5" role="alert">
          <ShieldAlert className="h-4 w-4 shrink-0" />
          <div className="min-w-0 flex-1">
            <p className="font-semibold">Bloqueado · {equipo.active_block.code}</p>
            {equipo.active_block.reason && <p className="mt-0.5">{equipo.active_block.reason}</p>}
          </div>
          {puedeGestionar && (
            <Button variant="outline" size="sm" className="h-9 gap-1.5 border-red-300 bg-white text-red-800 hover:bg-red-100" onClick={() => setLiberar(true)}>
              Liberar bloqueo
            </Button>
          )}
        </div>
      )}

      {!equipo.active_block && equipo.status === 'fallando' && (
        <div className="flex shrink-0 flex-wrap items-center gap-3 border-b border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-800 sm:px-5" role="status" data-testid="ficha-aviso-falla">
          <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <p className="min-w-0 flex-1 font-semibold">Con falla · tiene una orden correctiva abierta</p>
          {seccion !== 'mantenimiento' && (
            <Button variant="outline" size="sm" className="h-9 border-red-300 bg-white text-red-800 hover:bg-red-100" onClick={() => onSeccion?.('mantenimiento')}>
              Ver la orden
            </Button>
          )}
        </div>
      )}

      <div role="tabpanel" id="ficha-panel" aria-labelledby={`ficha-tab-${seccion}`} className="flex min-h-0 flex-1 flex-col overflow-y-auto">
        {seccion === 'datos' && <DatosEquipo equipo={equipo} onIrVista={onIrVista} puedeGestionar={puedeGestionar} verEconomia={verEconomia} />}
        {seccion === 'mantenimiento' && <MantenimientoEquipo equipo={equipo} />}
        {seccion === 'uso' && <UsoEquipo equipo={equipo} />}
        {seccion === 'bloqueos' && <Bloqueos equipoId={equipo.id} />}
        {seccion === 'historial' && <Historial equipoId={equipo.id} />}
      </div>

      <EquipoFormSheet open={editar} onOpenChange={setEditar} equipo={equipo} />
      <SolicitarRepuestoDialog open={repuesto} onOpenChange={setRepuesto} equipo={equipo} />
      <OrdenDialog open={programar} onOpenChange={setProgramar} equipoId={equipo.id} />
      <FallaDialog open={falla} onOpenChange={setFalla} equipoId={equipo.id} />
      <BloqueoDialog open={bloqueo} onOpenChange={setBloqueo} equipoId={equipo.id} />
      <MotivoDialog open={liberar} onOpenChange={setLiberar} title={`Liberar bloqueo ${equipo.active_block?.code ?? ''}`}
        description="El equipo y su estación vuelven a quedar disponibles. Indica la resolución." label="Resolución" confirmLabel="Liberar" busy={busy}
        onConfirm={(note) => ejecutar(`/equipos/bloqueos/${equipo.active_block.id}/liberacion`, { expected_revision: equipo.active_block.revision, note }, { success: 'Bloqueo liberado' })} />
      <MotivoDialog open={baja} onOpenChange={setBaja} title={retirado ? `Reactivar ${equipo.code}` : `Dar de baja ${equipo.code}`}
        description={retirado ? 'El equipo vuelve al catálogo operativo.' : 'El equipo y su historial se conservan. Antes hay que cerrar sus órdenes y liberar sus bloqueos.'}
        confirmLabel={retirado ? 'Reactivar' : 'Dar de baja'} destructive={!retirado} busy={busy}
        onConfirm={(reason) => ejecutar(`/equipos/${equipo.id}/${retirado ? 'reactivacion' : 'baja'}`, { expected_revision: equipo.revision, reason },
          { success: retirado ? 'Equipo reactivado' : 'Equipo dado de baja' })} />
    </div>
  );
};

const DatosEquipo = ({ equipo, onIrVista, puedeGestionar, verEconomia }) => {
  const ordenes = useConsultaEquipos(`/equipos/ordenes?equipo_id=${equipo.id}&estado=todas`);
  const refacciones = useMemo(() => (ordenes.data?.items ?? []).flatMap((w) => w.lines
    .filter((l) => l.concept === 'refaccion' && !l.reverses_line_id && !l.reversed)
    .map((l) => ({ ...l, ot: w.code, fecha: w.closed_on ?? w.created_at?.slice(0, 10) }))), [ordenes.data]);
  const retirado = equipo.status === 'retirado';
  const esManual = (a) => a.category === 'manual';

  return (
    <div className="px-4 py-4 sm:px-5">
      {retirado && (
        <div className="mb-4 flex items-start gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs text-slate-700">
          <Archive className="mt-0.5 h-4 w-4 shrink-0" />
          <div><p className="font-semibold">Equipo dado de baja</p><p className="mt-0.5 opacity-80">{equipo.retirement_reason}</p></div>
        </div>
      )}

      <section>
        <h3 className="text-sm font-semibold">Identificación</h3>
        <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-3">
          <Field label="Marca" value={equipo.brand} />
          <Field label="Modelo" value={equipo.model} />
          <Field label="Número de serie" value={equipo.serial_number} />
          <Field label="Ubicación" value={equipo.location} />
          <Field label="Estación productiva" value={equipo.station_label} />
          {SEDES_ACTIVAS && <Field label="Sede" value={equipo.site_name} />}
          <Field label="Responsable" value={equipo.responsible_name} />
        </dl>
        {equipo.notes && <p className="mt-3 rounded-md bg-muted/40 px-3 py-2 text-[11px] text-muted-foreground">{equipo.notes}</p>}
      </section>

      <Separator className="my-4" />

      <section>
        <h3 className="text-sm font-semibold">Compra y garantía</h3>
        <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-3">
          <Field label="Proveedor" value={equipo.supplier} />
          <Field label="Fecha de compra" value={equipo.purchase_date} />
          <Field label="Instalación" value={equipo.installation_date} />
          {verEconomia && <Field label="Costo de adquisición" value={money(equipo.acquisition_cost)} />}
        </dl>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <div className="rounded-lg border bg-card p-3">
            <div className="flex items-center justify-between">
              <span className="text-[11px] text-muted-foreground">Garantía</span>
              {equipo.warranty_status === 'vigente' ? (
                <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-medium text-emerald-700"><CheckCircle2 className="h-3 w-3" /> Vigente</span>
              ) : equipo.warranty_status === 'vencida' ? (
                <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-medium text-slate-700"><XCircle className="h-3 w-3" /> Vencida</span>
              ) : <span className="text-[10px] text-muted-foreground">Sin dato</span>}
            </div>
            <p className="mt-2 text-[13px] text-foreground">Fin de garantía: <span className="font-medium">{equipo.warranty_end ?? '—'}</span></p>
          </div>
          <Adjuntos entidad="equipo" id={equipo.id} titulo="Manual técnico" categoria="manual" visibilidad="interna" filtrar={esManual}
            puedeGestionar={puedeGestionar} vacio="Sin manual adjunto." compacto />
        </div>
      </section>

      <Separator className="my-4" />

      <section>
        <h3 className="text-sm font-semibold">Vida útil</h3>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-card p-3">
          <div>
            <p className="text-[11px] text-muted-foreground">Vida útil estimada</p>
            <p className="text-[13px] font-medium">{equipo.useful_life_years ? `${equipo.useful_life_years} años` : 'Sin configurar'}</p>
          </div>
          {onIrVista && (
            <Button variant="outline" size="sm" className="h-9 gap-1.5" onClick={() => onIrVista('vidautil')}>
              Ver vida útil y costos <ArrowRight className="h-3.5 w-3.5" />
            </Button>
          )}
        </div>
      </section>

      <Separator className="my-4" />

      <section>
        <h3 className="text-sm font-semibold">Archivos</h3>
        <div className="mt-3">
          <Adjuntos entidad="equipo" id={equipo.id} titulo="Fotos, certificados y otros documentos" categoria="documento" visibilidad="interna"
            filtrar={(a) => !esManual(a)} puedeGestionar={puedeGestionar} vacio="Sin documentos adicionales." />
        </div>
      </section>

      <Separator className="my-4" />

      <section>
        <h3 className="text-sm font-semibold">Refacciones registradas</h3>
        {ordenes.error ? <p className="mt-2 text-[11px] text-red-700">No se pudieron cargar las refacciones.</p>
          : refacciones.length === 0 ? <p className="mt-2 text-[11px] text-muted-foreground">{ordenes.loading ? 'Cargando…' : 'Sin refacciones registradas.'}</p>
            : (
              <div className="mt-3 divide-y rounded-lg border">
                {refacciones.map((r) => (
                  <div key={r.id} className="flex items-center justify-between px-3 py-2 text-[12px]">
                    <span className="min-w-0 truncate">{r.description}{r.quantity && <span className="text-muted-foreground"> × {Number(r.quantity)}</span>}</span>
                    <span className="flex shrink-0 items-center gap-2 text-[11px] text-muted-foreground">
                      <span className="font-mono">{r.ot}</span>{r.fecha}
                      {verEconomia && <span className="font-mono text-foreground">{r.amount === null ? 'sin costo' : money(r.amount)}</span>}
                    </span>
                  </div>
                ))}
              </div>
            )}
      </section>
    </div>
  );
};

export default FichaEquipo;
