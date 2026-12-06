import { Fragment, useMemo, useState } from 'react';
import { RotateCcw, Plus, ShieldAlert, Lock, Wrench } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { api, describeError } from '@/lib/api';
import { BLOQUEO_ESTADO, fechaCorta } from './meta';
import { useEquipos, useComandoEquipos, useConsultaEquipos } from './datos';
import { BloqueoDialog, MotivoDialog, CierreSheet, OrdenDialog } from './dialogos';
import { Badge, EmptyState, EstadoConsulta, SoloLectura, toneBadge } from './shared';

import { fecha as fechaLab } from '@/lib/fechas';
const SEGMENTOS = [
  { id: 'vigentes', label: 'Vigentes', test: (b) => b.estado === 'activo' },
  { id: 'programados', label: 'Programados', test: (b) => b.estado === 'programado' },
  { id: 'liberados', label: 'Liberados', test: (b) => b.estado === 'liberado' || b.estado === 'vencido' },
  { id: 'todos', label: 'Todos', test: () => true },
];

const Bloqueos = ({ equipoId, onOpenFicha }) => {
  const { puedeGestionar } = useEquipos();
  const { ejecutar, busy } = useComandoEquipos();
  const q = useConsultaEquipos('/equipos/bloqueos');
  const [segmento, setSegmento] = useState('vigentes');
  const [nuevo, setNuevo] = useState(false);
  const [liberar, setLiberar] = useState(null);
  const [abierta, setAbierta] = useState(null);
  const [cerrar, setCerrar] = useState(null);
  const [correctiva, setCorrectiva] = useState(null);
  const items = useMemo(() => (q.data?.items ?? []).filter((b) => !equipoId || b.equipment_id === equipoId), [q.data, equipoId]);
  const seg = SEGMENTOS.find((s) => s.id === segmento);
  const filtered = useMemo(() => items.filter(seg.test), [items, seg]);

  // «Registrar reparación» (SPEC-EQUIPOS RE-25): cierra la orden correctiva ligada, con la liberación del bloqueo marcada de
  // entrada, o abre una correctiva nueva si el bloqueo no tiene orden abierta.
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
        <div role="tablist" aria-label="Estado de los bloqueos" className="flex flex-wrap items-center gap-1">
          {SEGMENTOS.map((s) => {
            const n = items.filter(s.test).length;
            const on = s.id === segmento;
            return (
              <button key={s.id} type="button" role="tab" aria-selected={on} onClick={() => setSegmento(s.id)}
                className={cn('inline-flex h-9 items-center gap-1.5 rounded-lg border px-3 text-xs font-medium', on ? 'border-primary bg-primary/10 text-primary' : 'border-border bg-card text-muted-foreground hover:bg-muted/40')}>
                {s.label}<span className="rounded-full bg-muted px-1.5 text-[11px]">{n}</span>
              </button>
            );
          })}
        </div>
        <span className="text-xs text-muted-foreground">Mostrando {filtered.length} de {items.length}</span>
        {puedeGestionar && <Button size="sm" className="ml-auto h-9 gap-1.5" onClick={() => setNuevo(true)}><Plus className="h-3.5 w-3.5" /> Registrar bloqueo</Button>}
      </div>

      <EstadoConsulta query={q} loadingLabel="Cargando bloqueos…">
        {filtered.length === 0 ? (
          <EmptyState icon={ShieldAlert} title={items.length ? 'Ningún bloqueo en este grupo' : 'Sin bloqueos registrados'}
            description={items.length ? 'Cambia de grupo para ver los demás bloqueos.' : 'Cuando un equipo se bloquee, aparecerá aquí.'}
            action={items.length > 0 && segmento !== 'todos' && <Button variant="outline" size="sm" className="mt-4 gap-1.5 bg-card" onClick={() => setSegmento('todos')}><RotateCcw className="h-3.5 w-3.5" /> Ver todos</Button>} />
        ) : (
          <div className="min-h-0 flex-1 overflow-auto px-4 py-4 sm:px-6">
            <div className="overflow-hidden rounded-xl border bg-card">
              <table className="w-full text-left text-[12px]">
                <thead className="border-b bg-muted/30 text-[11px] text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2 font-medium">Folio</th>
                    {!equipoId && <th className="px-3 py-2 font-medium">Equipo</th>}
                    <th className="px-3 py-2 font-medium">Desde</th>
                    <th className="px-3 py-2 font-medium">Hasta</th>
                    <th className="px-3 py-2 font-medium">Motivo</th>
                    <th className="px-3 py-2 font-medium">Estación</th>
                    <th className="px-3 py-2 font-medium">Piezas</th>
                    <th className="px-3 py-2 font-medium">Estado</th>
                    <th className="px-3 py-2"><span className="sr-only">Acciones</span></th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {filtered.map((b) => {
                    const emeta = BLOQUEO_ESTADO[b.estado];
                    const vigente = b.estado === 'activo';
                    const enCurso = b.estado === 'activo' || b.estado === 'programado';
                    const piezas = b.unidades_afectadas;
                    return (
                      <Fragment key={b.id}>
                        <tr className="align-top">
                          <td className="px-3 py-2.5 font-mono text-[11px]">{b.code}{b.work_order_code && <Badge tone="slate" className="ml-1.5">{b.work_order_code}</Badge>}</td>
                          {!equipoId && (
                            <td className="px-3 py-2.5">
                              <span className="font-mono text-[11px] text-muted-foreground">{b.equipment_code}</span>
                              <span className="ml-1.5 text-foreground">{b.equipment_name}</span>
                              {onOpenFicha && <button type="button" className="ml-2 text-[11px] font-medium text-primary hover:underline" onClick={() => onOpenFicha(b.equipment_id, 'bloqueos')}>Ver ficha</button>}
                            </td>
                          )}
                          <td className="whitespace-nowrap px-3 py-2.5">{b.starts_at ? fechaCorta(b.starts_at) : '—'}</td>
                          <td className="whitespace-nowrap px-3 py-2.5">
                            {b.estado === 'liberado' ? `Liberado ${fechaCorta(b.released_at)}` : b.ends_at ? fechaCorta(b.ends_at) : 'Sin liberar'}
                          </td>
                          <td className="px-3 py-2.5">
                            {b.reason}
                            {b.release_note && <p className="mt-0.5 text-[11px] text-muted-foreground">Resolución: {b.release_note}</p>}
                          </td>
                          <td className="px-3 py-2.5">
                            {b.station_label ?? 'Sin estación'}
                            {b.station_id && b.station_block_stops === true && <p className="text-[11px] text-muted-foreground">Detiene la estación</p>}
                          </td>
                          <td className="px-3 py-2.5">
                            {enCurso && b.station_id ? (
                              <>
                                {piezas ? `${piezas} ${piezas === 1 ? 'pieza esperando' : 'piezas esperando'}` : '—'}
                                {piezas > 0 && q.data?.detalle_unidades && (
                                  <button type="button" className="mt-0.5 block text-[11px] font-medium text-primary hover:underline" aria-expanded={abierta === b.id}
                                    onClick={() => setAbierta(abierta === b.id ? null : b.id)}>
                                    {abierta === b.id ? 'Ocultar piezas' : 'Ver piezas'}
                                  </button>
                                )}
                              </>
                            ) : '—'}
                          </td>
                          <td className="px-3 py-2.5">
                            <span className={cn('inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium', toneBadge(emeta.tone))}>
                              {vigente && <Lock className="h-3 w-3" aria-hidden="true" />}
                              {vigente ? 'Vigente' : emeta.label}
                            </span>
                          </td>
                          <td className="px-3 py-2.5 text-right">
                            {vigente && (puedeGestionar ? (
                              <div className="flex justify-end gap-1.5">
                                <Button variant="outline" size="sm" className="h-9 gap-1.5 bg-card" onClick={() => reparar(b)}><Wrench className="h-3.5 w-3.5" /> Registrar reparación</Button>
                                <Button size="sm" className="h-9" onClick={() => setLiberar(b)}>Liberar</Button>
                              </div>
                            ) : <SoloLectura />)}
                          </td>
                        </tr>
                        {enCurso && b.station_id && b.station_block_stops == null && (
                          <tr>
                            <td colSpan={9} className="px-3 pb-2.5">
                              <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-800" data-testid="bloqueo-sin-elegir">
                                Falta elegir si el bloqueo detiene esta estación (Configuración › Estaciones). Mientras tanto no detiene.
                              </p>
                            </td>
                          </tr>
                        )}
                        {abierta === b.id && b.unidades?.length > 0 && (
                          <tr>
                            <td colSpan={9} className="px-3 pb-3">
                              <div className="divide-y rounded-md border bg-card">
                                {b.unidades.map((u) => (
                                  <div key={u.unit_id} className="flex items-center justify-between gap-2 px-2.5 py-1.5 text-[11px]">
                                    <div className="min-w-0">
                                      <span className="font-mono font-medium text-foreground">{u.code}</span>
                                      <span className="ml-2 font-mono text-muted-foreground">{u.folio}</span>
                                      <span className="ml-2 truncate text-muted-foreground">{u.work_name}</span>
                                    </div>
                                    <span className="shrink-0 text-muted-foreground">{u.customer_name}{u.committed_due_date && ` · ${fechaLab(u.committed_due_date)}`}</span>
                                  </div>
                                ))}
                              </div>
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </EstadoConsulta>
      <CierreSheet open={Boolean(cerrar)} onOpenChange={(o) => !o && setCerrar(null)} orden={cerrar} liberarPorDefecto />
      <OrdenDialog open={Boolean(correctiva)} onOpenChange={(o) => !o && setCorrectiva(null)} equipoId={correctiva?.equipment_id} kind="correctivo" />
      <BloqueoDialog open={nuevo} onOpenChange={setNuevo} equipoId={equipoId} />
      <MotivoDialog open={Boolean(liberar)} onOpenChange={(o) => !o && setLiberar(null)} title={`Liberar bloqueo ${liberar?.code ?? ''}`} busy={busy}
        description={liberar ? `${liberar.equipment_code} · ${liberar.reason}` : ''} label="Resolución" confirmLabel="Liberar"
        onConfirm={(note) => ejecutar(`/equipos/bloqueos/${liberar.id}/liberacion`, { expected_revision: liberar.revision, note }, { success: `Bloqueo ${liberar.code} liberado` })} />
    </div>
  );
};

export default Bloqueos;
