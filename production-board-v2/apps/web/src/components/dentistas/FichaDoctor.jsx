import { useState } from 'react';
import { toast } from 'sonner';
import {
  X, ExternalLink, Lock, Wallet, StickyNote, Stethoscope, AlertTriangle, SlidersHorizontal, Truck, MessageSquare, History, BarChart3, Building2, Plus, Unlink,
  UserPlus, Pencil, CheckCircle2, ChevronDown,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import { Cajon } from '@/components/ui/cajon';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { useApiQuery } from '@/lib/useApi';
import { cn } from '@/lib/utils';
import { ESPECIALIDADES, DOCTOR_SEGMENTO, CANALES } from './catalogos';
import {
  SegmentoBadge, CanalBadge, EspecialidadBadge, Avatar, Field, money, QueryState, Badge, ClinicaEstadoBadge, EstadoGeneralBadge, Restringido,
} from './shared';
import { SeccionNotas, SeccionArchivos, severidadMeta, useResolverAlerta } from './Secciones';
import { DoctorFormDialog, PreferenciasDialog, VincularDialog, CuentaIndependienteDialog, ConfirmarDialog, NotaDialog, DescuentoDoctorDialog, useEnvio } from './Dialogos';

// Ficha de doctor: datos, vínculos con clínicas (N:M) y cuenta independiente, preferencias, casos reales (órdenes donde
// es solicitante), estadísticas derivadas, alertas, notas y archivos. Importes solo con permiso de economía.
const FichaDoctor = ({ doctorId, onClose, perms, opciones, onOpenOrdenes, onOpenProduccion, onNavigateModule, onNavigateTab, onOpenClinica, onChanged }) => {
  const q = useApiQuery(doctorId ? `/dentistas/doctores/${doctorId}` : null, { keepPrevious: false });
  const [editar, setEditar] = useState(false);
  const [prefs, setPrefs] = useState(false);
  const [vincular, setVincular] = useState(false);
  const [cuenta, setCuenta] = useState(false);
  const [desvincular, setDesvincular] = useState(null);
  const [nota, setNota] = useState(false);
  const [descuento, setDescuento] = useState(false);
  const [notasVersion, setNotasVersion] = useState(0);
  const envio = useEnvio();
  const refrescar = () => { q.reload(); onChanged?.(); };
  const { resolver, dialog: resolverDialog } = useResolverAlerta(() => { refrescar(); setNotasVersion((v) => v + 1); });

  return (
    // H-52: cajón con Escape, foco dentro y regreso al cerrar (components/ui/cajon.jsx).
    <Cajon onClose={onClose} etiqueta="Ficha de doctor">
        <QueryState query={q} loadingLabel="Cargando ficha del doctor…">
          {(d) => {
            const activos = d.vinculos.filter((v) => v.activo);
            const clinicas = activos.filter((v) => v.tipo === 'clinic');
            const tieneCritica = d.alertas.some((a) => a.severidad === 'critica');
            const p = d.preferencias ?? {};
            const est = d.estadisticas;
            const clinicaUnica = clinicas.length === 1 ? clinicas[0].cliente_id : undefined;
            // AUD-75 (David, 2026-10-08): «Estado de cuenta» abre Finanzas › Estados de cuenta ya filtrado por la cuenta del doctor: sus
            // vínculos activos (clínicas y cuenta propia), cada uno un cliente con su estado de cuenta. Con varios, primero la lista para
            // elegir uno; sin ninguno no hay qué abrir y el botón no aparece. Solo se muestra si la sesión abre esa pestaña
            // (perms.finanzas = puedeAbrir('finanzas', 'estados'), AUD-65).
            const cuentas = activos;
            const verEstadoCuenta = (clienteId) => onNavigateModule?.('finanzas', 'estados', { customerId: clienteId });
            return (
              <>
                <div className="flex shrink-0 items-start justify-between gap-3 border-b px-4 py-3">
                  <div className="flex min-w-0 items-start gap-3">
                    <Avatar nombre={d.nombre} size="lg" />
                    <div className="min-w-0">
                      <p className="font-mono text-[10px] text-muted-foreground">{d.codigo || 'Sin código'}</p>
                      <h3 className="mt-0.5 truncate text-sm font-bold tracking-tight">{d.nombre}</h3>
                      <p className="truncate text-[11px] text-muted-foreground">{clinicas.map((v) => v.nombre).join(', ') || (d.cuenta_independiente ? 'Doctor independiente' : 'Sin clínica')}</p>
                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                        <EspecialidadBadge especialidad={d.especialidad} />
                        <SegmentoBadge segmento={d.segmento} />
                        <CanalBadge canal={d.canal} />
                        {!d.activo && <Badge tone="slate">Inactivo</Badge>}
                      </div>
                    </div>
                  </div>
                  <Button variant="ghost" size="sm" className="h-8 w-8 shrink-0 p-0" onClick={onClose} aria-label="Cerrar ficha"><X className="h-4 w-4" /></Button>
                </div>

                <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
                  {d.alertas.length > 0 && (
                    <div className={cn('mb-4 rounded-lg border px-3 py-2.5 text-xs', tieneCritica ? 'border-red-200 bg-red-50 text-red-700' : 'border-amber-200 bg-amber-50 text-amber-700')}>
                      <div className="flex items-center gap-1.5 font-semibold"><AlertTriangle className="h-4 w-4" /> Alertas y pendientes</div>
                      <ul className="mt-1.5 space-y-1">
                        {d.alertas.map((a) => (
                          <li key={a.id} className="flex items-start gap-1.5 opacity-90">
                            <span className={cn('mt-1 h-1.5 w-1.5 shrink-0 rounded-full', severidadMeta(a.severidad).dot)} />
                            <span className="min-w-0 flex-1">{a.texto}</span>
                            {perms.notas && (
                              <button type="button" className="inline-flex shrink-0 items-center gap-0.5 text-[11px] font-medium underline-offset-2 hover:underline" onClick={() => resolver(a)}>
                                <CheckCircle2 className="h-3 w-3" /> Resolver
                              </button>
                            )}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  <section>
                    <h4 className="text-sm font-semibold">Datos generales</h4>
                    <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3">
                      <Field label="Nombre" value={d.nombre} />
                      <Field label="Especialidad" value={ESPECIALIDADES[d.especialidad]} />
                      <Field label="Segmento" value={DOCTOR_SEGMENTO[d.segmento]?.label} />
                      <Field label="Canal preferido" value={CANALES[d.canal]?.label} />
                      <Field label="Teléfono" value={d.telefono} />
                      <Field label="Correo" value={d.email} />
                      <Field label="Frecuencia (90 días)" value={`${est.ordenes_90_dias} ${est.ordenes_90_dias === 1 ? 'orden' : 'órdenes'}`} />
                      <Field label="Casos activos" value={`${est.casos_activos}`} />
                      <Field label="Última orden" value={est.ultima_orden} />
                    </dl>
                  </section>

                  <Separator className="my-4" />

                  <section>
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-1.5"><Building2 className="h-3.5 w-3.5 text-muted-foreground" /><h4 className="text-sm font-semibold">Clínicas y cuenta propia</h4></div>
                      {perms.gestionar && (
                        <div className="flex items-center gap-2">
                          <button type="button" onClick={() => setVincular(true)} className="inline-flex items-center gap-1 text-[11px] text-primary hover:underline"><Plus className="h-3 w-3" /> Asociar a clínica</button>
                          {!d.cuenta_independiente && <button type="button" onClick={() => setCuenta(true)} className="inline-flex items-center gap-1 text-[11px] text-primary hover:underline"><UserPlus className="h-3 w-3" /> Cuenta independiente</button>}
                        </div>
                      )}
                    </div>
                    {d.vinculos.length === 0 ? (
                      <p className="mt-2 text-[11px] text-muted-foreground">Sin vínculos: el doctor no puede ser solicitante de órdenes hasta asociarse a una clínica o tener cuenta propia.</p>
                    ) : (
                      <div className="mt-2 divide-y rounded-lg border">
                        {d.vinculos.map((v) => (
                          <div key={v.cliente_id} className={cn('flex items-center justify-between gap-2 px-3 py-2', !v.activo && 'opacity-60')}>
                            <button type="button" className="min-w-0 flex-1 text-left" onClick={() => onOpenClinica?.(v.cliente_id)}>
                              <p className="truncate text-[12px] font-medium hover:underline">{v.nombre}</p>
                              <p className="text-[11px] text-muted-foreground">{v.tipo === 'clinic' ? 'Clínica' : 'Cuenta independiente'}{v.activo ? '' : ' · vínculo inactivo'}</p>
                            </button>
                            <ClinicaEstadoBadge estado={v.estado} />
                            {perms.gestionar && v.activo && v.tipo === 'clinic' && (
                              <Button variant="ghost" size="sm" className="h-7 shrink-0 px-1.5 text-[11px] text-red-700" onClick={() => { envio.setError(null); setDesvincular(v); }} aria-label={`Desvincular de ${v.nombre}`}><Unlink className="h-3 w-3" /></Button>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </section>

                  <Separator className="my-4" />

                  <section>
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-1.5"><SlidersHorizontal className="h-3.5 w-3.5 text-muted-foreground" /><h4 className="text-sm font-semibold">Preferencias técnicas frecuentes</h4></div>
                      {perms.gestionar && <button type="button" onClick={() => setPrefs(true)} className="inline-flex items-center gap-1 text-[11px] text-primary hover:underline"><Pencil className="h-3 w-3" /> Editar preferencias</button>}
                    </div>
                    {(p.tecnicas ?? []).length === 0 ? (
                      <p className="mt-2 text-[11px] text-muted-foreground">Sin preferencias técnicas registradas.</p>
                    ) : (
                      <ul className="mt-2 space-y-1.5">
                        {p.tecnicas.map((t, i) => (
                          <li key={`${i}-${t}`} className="flex items-start gap-2 rounded-lg border bg-muted/20 px-3 py-2 text-[12px] text-foreground">
                            <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-primary" /><span>{t}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </section>

                  <Separator className="my-4" />

                  <section>
                    <div className="flex items-center gap-1.5"><Truck className="h-3.5 w-3.5 text-muted-foreground" /><h4 className="text-sm font-semibold">Preferencias de entrega</h4></div>
                    <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3">
                      <Field label="Horario preferido" value={p.entrega?.horario} />
                      <Field label="Frecuencia" value={p.entrega?.frecuencia} />
                      <Field label="Vía" value={p.entrega?.via} />
                    </dl>
                    {p.entrega?.observaciones && <p className="mt-2 rounded-lg border bg-muted/20 px-3 py-2 text-[12px] text-foreground">{p.entrega.observaciones}</p>}
                  </section>

                  <Separator className="my-4" />

                  <section>
                    <div className="flex items-center gap-1.5"><MessageSquare className="h-3.5 w-3.5 text-muted-foreground" /><h4 className="text-sm font-semibold">Preferencias de comunicación</h4></div>
                    <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3">
                      <Field label="Canal preferido" value={CANALES[d.canal]?.label} />
                      <Field label="Horario" value={p.comunicacion?.horario} />
                      <Field label="Reportes" value={p.comunicacion?.reportes} />
                      <Field label="Copia a" value={p.comunicacion?.copia} />
                    </dl>
                    <p className="mt-2 text-[11px] text-muted-foreground">Envíos por WhatsApp, correo o llamada: no disponibles en este entorno (sin servicios externos).</p>
                  </section>

                  <Separator className="my-4" />

                  <section>
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-1.5"><History className="h-3.5 w-3.5 text-muted-foreground" /><h4 className="text-sm font-semibold">Historial de casos</h4></div>
                      <div className="flex flex-wrap items-center gap-2">
                        {perms.ordenes && <button type="button" onClick={() => onOpenOrdenes?.({ doctorId: d.id, ...(clinicaUnica ? { clinicaId: clinicaUnica } : {}) })} className="inline-flex items-center gap-1 text-[11px] text-primary hover:underline">Ver en Órdenes <ExternalLink className="h-3 w-3" /></button>}
                        {perms.produccion && <button type="button" onClick={() => onOpenProduccion?.({ doctorId: d.id })} className="inline-flex items-center gap-1 text-[11px] text-primary hover:underline">Ver en Producción <ExternalLink className="h-3 w-3" /></button>}
                        <button type="button" onClick={() => { onClose(); onNavigateTab?.('historial', { dentista: d.id }); }} className="inline-flex items-center gap-1 text-[11px] text-muted-foreground hover:underline">Historial</button>
                      </div>
                    </div>
                    {d.casos.length === 0 ? (
                      <p className="mt-2 text-[11px] text-muted-foreground">Sin órdenes registradas como solicitante.</p>
                    ) : (
                      <div className="mt-2 divide-y rounded-lg border">
                        {d.casos.map((o) => (
                          <button key={o.order_id} type="button" disabled={!perms.ordenes}
                            onClick={() => onOpenOrdenes?.({ doctorId: d.id, ...(o.cliente_tipo === 'clinic' ? { clinicaId: o.cliente_id } : {}) })}
                            className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left transition-colors hover:bg-muted/40 disabled:cursor-default">
                            <div className="min-w-0">
                              <p className="truncate text-[12px] font-medium text-foreground">{o.trabajo || 'Sin trabajos'}</p>
                              <p className="font-mono text-[10px] text-muted-foreground">{o.folio} · {o.fecha} · {o.cliente ?? 'Sin cliente'}</p>
                            </div>
                            <EstadoGeneralBadge estado={o.estado_general} />
                          </button>
                        ))}
                      </div>
                    )}
                  </section>

                  <Separator className="my-4" />

                  <section>
                    <div className="flex items-center gap-1.5"><BarChart3 className="h-3.5 w-3.5 text-muted-foreground" /><h4 className="text-sm font-semibold">Estadísticas básicas</h4></div>
                    <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3">
                      <Field label="Órdenes totales" value={`${est.ordenes_total}`} />
                      <Field label="Órdenes (año)" value={`${est.ordenes_anio}`} />
                      <Field label="Facturación (año)" value={d.economia.visible ? money(d.economia.facturado_anio) : <Restringido />} />
                      <Field label="Facturación histórica" value={d.economia.visible ? money(d.economia.facturado_total) : <Restringido />} />
                      <Field label="Promedio por orden" value={d.economia.visible ? money(d.economia.promedio_orden) : <Restringido />} />
                      <Field label="Tiempo entrega prom." value={est.entrega_promedio_dias ? `${est.entrega_promedio_dias} días` : '—'} />
                      <Field label="Entregas a tiempo" value={est.entregadas_con_compromiso ? `${est.entregadas_a_tiempo} de ${est.entregadas_con_compromiso}` : '—'} />
                      <Field label="Retrabajos" value={`${est.retrabajos}`} />
                      <Field label="Tasa de retrabajo" value={est.tasa_retrabajo !== null ? `${est.tasa_retrabajo}%` : '—'} />
                    </dl>
                    <p className="mt-2 text-[10px] text-muted-foreground">
                      Derivadas de las órdenes donde es solicitante. La facturación son cargos menos notas de crédito, cada uno en su fecha, sin órdenes canceladas antes de producción; promedio por orden =
                      facturación histórica ÷ órdenes con cargo. Tasa de retrabajo = órdenes con retrabajo / órdenes incorporadas a producción.
                    </p>
                  </section>

                  {d.descuento && (
                    <>
                      <Separator className="my-4" />
                      <section data-seccion="descuento-dentista">
                        <div className="flex items-center justify-between">
                          <h4 className="text-sm font-semibold">Descuento del dentista</h4>
                          {d.descuento.perfil && <Button variant="outline" size="sm" className="h-7 text-[11px]" onClick={() => setDescuento(true)}>Cambiar</Button>}
                        </div>
                        <p className="mt-2 text-[12px]">{d.descuento.pct != null ? `${Number(d.descuento.pct)} %` : 'Sin descuento'}</p>
                        <p className="mt-1 text-[10px] text-muted-foreground">
                          {d.descuento.politica?.activo
                            ? `Encendido en Configuración: lo reciben solo los doctores con porcentaje${d.descuento.politica.tope_pct != null ? ` (máximo ${Number(d.descuento.politica.tope_pct)} %)` : ''}.`
                            : 'Apagado en Configuración › Captura de órdenes › Descuento del dentista: este porcentaje no se aplica hasta que el laboratorio lo encienda.'}
                          {!d.descuento.perfil && ' Guarde primero los datos del doctor para poder darle descuento.'}
                        </p>
                      </section>
                    </>
                  )}

                  <Separator className="my-4" />

                  <section>
                    <div className="flex items-center justify-between">
                      <h4 className="text-sm font-semibold">Estado de cuenta (resumen)</h4>
                      {/* AUD-90 (David, 2026-10-08): antes «Ir a Finanzas» (abría el Resumen). Hace lo mismo que el botón del pie, con
                          sus reglas (AUD-65, AUD-75): una cuenta, directo a su estado de cuenta; varias, la lista para elegir. */}
                      {perms.finanzas && (
                        <AccesoEstadoCuenta cuentas={cuentas} onVer={verEstadoCuenta} boton={({ onClick, lista }) => (
                          <button type="button" onClick={onClick} className="inline-flex items-center gap-1 text-[11px] text-primary hover:underline">
                            Ver estado de cuenta {lista ? <ChevronDown className="h-3 w-3" /> : <ExternalLink className="h-3 w-3" />}
                          </button>
                        )} />
                      )}
                    </div>
                    <div className="mt-2 rounded-lg border bg-card p-3">
                      {d.economia.visible ? (
                        <>
                          <div className="flex items-center justify-between">
                            <span className="text-[11px] text-muted-foreground">Facturación histórica</span>
                            <span className="font-mono text-[13px] font-semibold tabular-nums">{money(d.economia.facturado_total)}</span>
                          </div>
                          <div className="mt-1 flex items-center justify-between">
                            <span className="text-[11px] text-muted-foreground">Saldo de sus órdenes</span>
                            <span className="font-mono text-[12px] tabular-nums">{money(d.economia.saldo_ordenes)}</span>
                          </div>
                        </>
                      ) : (
                        <div className="flex items-center justify-between"><span className="text-[11px] text-muted-foreground">Facturación y saldos</span><Restringido /></div>
                      )}
                      <p className="mt-1.5 text-[11px] text-muted-foreground">El saldo pertenece al cliente responsable de cada orden (clínica o cuenta propia). Pagos y crédito los gobierna Finanzas.</p>
                    </div>
                  </section>

                  <Separator className="my-4" />
                  <SeccionNotas entidad="dentista" entidadId={d.id} nombre={d.nombre} perms={perms} opciones={opciones} version={notasVersion} onChanged={refrescar} />
                  <Separator className="my-4" />
                  <SeccionArchivos entidad="dentista" entidadId={d.id} nombre={d.nombre} perms={perms} opciones={opciones} onChanged={onChanged} />
                </div>

                <div className="shrink-0 border-t px-4 py-3">
                  <div className="flex flex-wrap items-center gap-2">
                    {perms.gestionar && <Button size="sm" className="gap-1.5" onClick={() => setEditar(true)}><Stethoscope className="h-3.5 w-3.5" /> Editar ficha</Button>}
                    {perms.notas && <Button variant="outline" size="sm" className="gap-1.5" onClick={() => setNota(true)}><StickyNote className="h-3.5 w-3.5" /> Agregar nota</Button>}
                    {perms.finanzas && (
                      <AccesoEstadoCuenta cuentas={cuentas} onVer={verEstadoCuenta} boton={({ onClick, lista }) => (
                        <Button variant="outline" size="sm" className="ml-auto gap-1.5" onClick={onClick}>
                          <Wallet className="h-3.5 w-3.5" /> Estado de cuenta {lista && <ChevronDown className="h-3.5 w-3.5" />}
                        </Button>
                      )} />
                    )}
                    {!perms.gestionar && <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground"><Lock className="h-3 w-3" /> Solo lectura</span>}
                  </div>
                </div>

                <DoctorFormDialog open={editar} doctor={d} opciones={opciones} onClose={() => setEditar(false)} onSaved={refrescar} />
                {prefs && <PreferenciasDialog doctor={d} onClose={() => setPrefs(false)} onSaved={refrescar} />}
                <VincularDialog open={vincular} onClose={() => setVincular(false)} dentistaId={d.id} opciones={opciones} excluir={clinicas.map((v) => v.cliente_id)} onSaved={refrescar} />
                {cuenta && <CuentaIndependienteDialog doctor={d} opciones={opciones} onClose={() => setCuenta(false)} onSaved={refrescar} />}
                <ConfirmarDialog open={Boolean(desvincular)} onClose={() => setDesvincular(null)} title="Desvincular de la clínica" confirmar="Desvincular" busy={envio.busy} error={envio.error}
                  description={desvincular ? `${d.nombre} dejará de estar asociado a ${desvincular.nombre}. Las órdenes anteriores conservan su cliente responsable.` : ''}
                  onConfirm={async () => {
                    const r = await envio.enviar('/dentistas/vinculos', { cliente_id: desvincular.cliente_id, dentista_id: d.id, activo: false });
                    if (r) { toast.success('Vínculo desactivado'); setDesvincular(null); refrescar(); }
                  }} />
                <DescuentoDoctorDialog open={descuento} onClose={() => setDescuento(false)} doctor={d} onSaved={refrescar} />
                <NotaDialog open={nota} onClose={() => setNota(false)} entidadFija={{ entidad: 'dentista', id: d.id, nombre: d.nombre }} opciones={opciones}
                  onSaved={() => { setNotasVersion((v) => v + 1); refrescar(); }} />
                {resolverDialog}
              </>
            );
          }}
        </QueryState>
    </Cajon>
  );
};

// Acceso al estado de cuenta del doctor (AUD-75; AUD-90: el botón del pie y «Ver estado de cuenta» del resumen son el mismo):
// sin vínculos activos no aparece; con una cuenta abre Finanzas › Estados de cuenta con ella; con varias, primero la lista para
// elegir. `boton({ onClick, lista })` dibuja el disparador; quien lo usa ya comprobó el permiso (perms.finanzas, AUD-65).
const AccesoEstadoCuenta = ({ cuentas, onVer, boton }) => {
  if (!cuentas.length) return null;
  if (cuentas.length === 1) return boton({ onClick: () => onVer(cuentas[0].cliente_id), lista: false });
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>{boton({ lista: true })}</DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-72">
        <DropdownMenuLabel className="text-xs">{cuentas.some((v) => v.tipo !== 'clinic') ? 'Elige la clínica o la cuenta propia' : 'Elige la clínica'}</DropdownMenuLabel>
        <DropdownMenuSeparator />
        {cuentas.map((v) => (
          <DropdownMenuItem key={v.cliente_id} onSelect={() => onVer(v.cliente_id)} className="text-xs">
            <span className="min-w-0 flex-1 truncate">{v.nombre}</span>
            <span className="shrink-0 text-[10px] text-muted-foreground">{v.tipo === 'clinic' ? 'Clínica' : 'Cuenta propia'}</span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
};

export default FichaDoctor;
