import { useMemo, useState } from 'react';
import {
  Search,
  RotateCcw,
  Cog,
  ShieldAlert,
  FileText,
  Wrench,
  CheckCircle2,
  XCircle,
  PackageSearch,
  Send,
  AlertTriangle,
  Archive,
  Undo2,
  Info,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Separator } from '@/components/ui/separator';
import { cn } from '@/lib/utils';
import { EQUIPO_STATUS, money } from './meta';
import { useEquipos, useComandoEquipos, useConsultaEquipos } from './datos';
import { EquipoFormSheet, OrdenDialog, FallaDialog, MotivoDialog, Adjuntos } from './dialogos';
import SolicitarRepuestoDialog from './SolicitarRepuestoDialog';
import { useSession } from '@/lib/session';
import {
  EmptyState,
  StatusBadge,
  TipoBadge,
  EquipoIcon,
  Field,
  toneBadge,
  SoloLectura,
} from './shared';

const FichaTecnica = ({ selectedId, setSelectedId }) => {
  const { lista } = useEquipos();
  const [search, setSearch] = useState('');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return lista;
    return lista.filter((e) => [e.code, e.name, e.brand, e.model, e.serial_number].join(' ').toLowerCase().includes(q));
  }, [lista, search]);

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
        <FileText className="h-3.5 w-3.5 text-muted-foreground" />
        <p className="text-[11px] text-muted-foreground">
          Ficha técnica por equipo: datos del fabricante, garantía, manual, ubicación y estado operativo.
        </p>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          icon={Cog}
          title={lista.length ? 'Ningún equipo coincide con la búsqueda' : 'Aún no hay equipos registrados'}
          description="Ajusta la búsqueda para ver la ficha técnica de un equipo."
          action={hasFilters && <Button variant="outline" size="sm" className="mt-4 gap-1.5 bg-card" onClick={clear}><RotateCcw className="h-3.5 w-3.5" /> Limpiar</Button>}
        />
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
                  <p className="mt-0.5 text-[11px] text-muted-foreground">{[e.brand, e.model].filter(Boolean).join(' · ') || '—'}</p>
                </button>
              );
            })}
          </div>

          <div className={cn('min-h-0 flex-1', selected ? 'flex' : 'hidden lg:flex')}>
            {selected ? (
              <FichaDetalle key={selected.id} equipo={selected} />
            ) : (
              <EmptyState icon={Cog} title="Selecciona un equipo" description="Elige un equipo de la lista para ver su ficha técnica, datos del fabricante y estado operativo." />
            )}
          </div>
        </div>
      )}
    </div>
  );
};

const FichaDetalle = ({ equipo }) => {
  const { puedeGestionar, verEconomia } = useEquipos();
  const { ejecutar, busy } = useComandoEquipos();
  const [editar, setEditar] = useState(false);
  const [programar, setProgramar] = useState(false);
  const [falla, setFalla] = useState(false);
  const [liberar, setLiberar] = useState(false);
  const [baja, setBaja] = useState(false);
  const [repuesto, setRepuesto] = useState(false);
  // Presentación: la solicitud de compra exige `inventario.comprar` (el servidor vuelve a autorizar).
  const { can } = useSession();
  const puedeComprar = can('inventario.comprar');
  const meta = EQUIPO_STATUS[equipo.status];
  const ordenes = useConsultaEquipos(`/equipos/ordenes?equipo_id=${equipo.id}&estado=todas`);
  const refacciones = useMemo(() => (ordenes.data?.items ?? []).flatMap((w) => w.lines
    .filter((l) => l.concept === 'refaccion' && !l.reverses_line_id && !l.reversed)
    .map((l) => ({ ...l, ot: w.code, fecha: w.closed_on ?? w.created_at?.slice(0, 10) }))), [ordenes.data]);
  const retirado = equipo.status === 'retirado';
  const esManual = (a) => a.category === 'manual';

  return (
    <div className="flex h-full min-h-0 w-full flex-col">
      <div className="shrink-0 border-b bg-card px-4 py-3 sm:px-5">
        <div className="flex items-start gap-3">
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
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-5">
        {(equipo.status === 'bloqueado' || equipo.status === 'fallando') && (
          <div className={cn('mb-4 flex items-start gap-2 rounded-lg border px-3 py-2.5 text-xs', toneBadge(meta.tone))}>
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
            <div>
              <p className="font-semibold">{equipo.status === 'bloqueado' ? `Bloqueo productivo activo · ${equipo.active_block?.code ?? ''}` : 'Equipo con falla abierta'}</p>
              <p className="mt-0.5 opacity-80">
                {equipo.status === 'bloqueado'
                  ? `${equipo.active_block?.reason ?? ''} El equipo no debe usarse en producción hasta liberar el bloqueo; si su estación está configurada como «Detiene», el tablero no deja entrar piezas sin que un supervisor fuerce.`
                  : 'El equipo tiene una orden correctiva por falla abierta; no debe usarse hasta su diagnóstico y reparación.'}
              </p>
            </div>
          </div>
        )}
        {retirado && (
          <div className="mb-4 flex items-start gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs text-slate-700">
            <Archive className="mt-0.5 h-4 w-4 shrink-0" />
            <div><p className="font-semibold">Equipo dado de baja</p><p className="mt-0.5 opacity-80">{equipo.retirement_reason}</p></div>
          </div>
        )}

        <section>
          <h3 className="text-sm font-semibold">Datos del fabricante</h3>
          <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-3">
            <Field label="Marca" value={equipo.brand} />
            <Field label="Modelo" value={equipo.model} />
            <Field label="Número de serie" value={equipo.serial_number} />
            <Field label="Proveedor" value={equipo.supplier} />
            <Field label="Fecha de compra" value={equipo.purchase_date} />
            <Field label="Instalación" value={equipo.installation_date} />
            <Field label="Ubicación" value={equipo.location} />
            <Field label="Estación productiva" value={equipo.station_label} />
            <Field label="Sede" value={equipo.site_name} />
            <Field label="Responsable" value={equipo.responsible_name} />
            <Field label="Vida útil estimada" value={equipo.useful_life_years ? `${equipo.useful_life_years} años` : 'Valor configurado'} />
            {verEconomia && <Field label="Costo de adquisición" value={money(equipo.acquisition_cost)} />}
          </dl>
          {equipo.notes && <p className="mt-3 rounded-md bg-muted/40 px-3 py-2 text-[11px] text-muted-foreground">{equipo.notes}</p>}
        </section>

        <Separator className="my-4" />

        <section>
          <h3 className="text-sm font-semibold">Garantía y manual</h3>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <div className="rounded-lg border bg-card p-3">
              <div className="flex items-center justify-between">
                <span className="text-[11px] text-muted-foreground">Vigencia de garantía</span>
                {equipo.warranty_status === 'vigente' ? (
                  <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-medium text-emerald-700"><CheckCircle2 className="h-3 w-3" /> Vigente</span>
                ) : equipo.warranty_status === 'vencida' ? (
                  <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-medium text-slate-700"><XCircle className="h-3 w-3" /> Vencida</span>
                ) : <span className="text-[10px] text-muted-foreground">Sin dato</span>}
              </div>
              <p className="mt-2 text-[13px] text-foreground">Fin de garantía: <span className="font-medium">{equipo.warranty_end ?? '—'}</span></p>
              <p className="mt-1 text-[10px] text-muted-foreground">Calculada con la fecha de hoy del laboratorio.</p>
            </div>
            <Adjuntos entidad="equipo" id={equipo.id} titulo="Manual técnico" categoria="manual" visibilidad="interna" filtrar={esManual}
              puedeGestionar={puedeGestionar} vacio="Sin manual adjunto." compacto />
          </div>
          <div className="mt-3">
            <Adjuntos entidad="equipo" id={equipo.id} titulo="Fotos, certificados y otros documentos" categoria="documento" visibilidad="interna"
              filtrar={(a) => !esManual(a)} puedeGestionar={puedeGestionar} vacio="Sin documentos adicionales." />
          </div>
        </section>

        <Separator className="my-4" />

        <section>
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold">Refacciones registradas</h3>
            <span className="inline-flex items-center gap-1 text-[10px] text-muted-foreground"><PackageSearch className="h-3 w-3" /> Fuente: órdenes de mantenimiento</span>
          </div>
          <p className="mt-1 flex items-start gap-1.5 text-[11px] text-muted-foreground">
            <Info className="mt-0.5 h-3 w-3 shrink-0" />
            Piezas usadas en servicios (texto y costo). El vínculo con SKU y existencias de Inventarios queda pendiente de integración con ese módulo: Equipos no mueve saldos.
          </p>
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

      <div className="shrink-0 border-t bg-card px-4 py-3 sm:px-5">
        <div className="flex flex-wrap items-center gap-2">
          {puedeGestionar ? (
            <>
              <Button size="sm" className="gap-1.5" onClick={() => setEditar(true)}><FileText className="h-3.5 w-3.5" /> Editar ficha</Button>
              {!retirado && <Button variant="outline" size="sm" className="gap-1.5" onClick={() => setProgramar(true)}><Wrench className="h-3.5 w-3.5" /> Programar mantenimiento</Button>}
              {!retirado && <Button variant="outline" size="sm" className="gap-1.5" onClick={() => setFalla(true)}><AlertTriangle className="h-3.5 w-3.5" /> Registrar falla</Button>}
              {equipo.active_block && (
                <Button variant="outline" size="sm" className="gap-1.5 border-emerald-200 text-emerald-700 hover:bg-emerald-50" onClick={() => setLiberar(true)}>
                  <ShieldAlert className="h-3.5 w-3.5" /> Liberar bloqueo
                </Button>
              )}
              <Button variant="ghost" size="sm" className="gap-1.5 text-muted-foreground" onClick={() => setBaja(true)}>
                {retirado ? <><Undo2 className="h-3.5 w-3.5" /> Reactivar</> : <><Archive className="h-3.5 w-3.5" /> Dar de baja</>}
              </Button>
            </>
          ) : <SoloLectura />}
          {puedeComprar ? (
            <Button variant="outline" size="sm" className="gap-1.5" onClick={() => setRepuesto(true)}>
              <Send className="h-3.5 w-3.5" /> Solicitar repuesto
            </Button>
          ) : (
            <Button variant="outline" size="sm" className="gap-1.5" disabled title="Requiere el permiso de compras de Inventarios (inventario.comprar)">
              <Send className="h-3.5 w-3.5" /> Solicitar repuesto
            </Button>
          )}
        </div>
      </div>

      <EquipoFormSheet open={editar} onOpenChange={setEditar} equipo={equipo} />
      <SolicitarRepuestoDialog open={repuesto} onOpenChange={setRepuesto} equipo={equipo} />
      <OrdenDialog open={programar} onOpenChange={setProgramar} equipoId={equipo.id} />
      <FallaDialog open={falla} onOpenChange={setFalla} equipoId={equipo.id} />
      <MotivoDialog open={liberar} onOpenChange={setLiberar} title={`Liberar bloqueo ${equipo.active_block?.code ?? ''}`}
        description="El equipo y su estación vuelven a quedar disponibles. Indica la resolución." label="Resolución" confirmLabel="Liberar" busy={busy}
        onConfirm={(note) => ejecutar(`/equipos/bloqueos/${equipo.active_block.id}/liberacion`, { expected_revision: equipo.active_block.revision, note }, { success: 'Bloqueo liberado' })} />
      <MotivoDialog open={baja} onOpenChange={setBaja} title={retirado ? `Reactivar ${equipo.code}` : `Dar de baja ${equipo.code}`}
        description={retirado ? 'El equipo vuelve al catálogo operativo.' : 'Baja lógica: el equipo y su historial se conservan. Requiere cerrar órdenes y liberar bloqueos.'}
        confirmLabel={retirado ? 'Reactivar' : 'Dar de baja'} destructive={!retirado} busy={busy}
        onConfirm={(reason) => ejecutar(`/equipos/${equipo.id}/${retirado ? 'reactivacion' : 'baja'}`, { expected_revision: equipo.revision, reason },
          { success: retirado ? 'Equipo reactivado' : 'Equipo dado de baja' })} />
    </div>
  );
};

export default FichaTecnica;
