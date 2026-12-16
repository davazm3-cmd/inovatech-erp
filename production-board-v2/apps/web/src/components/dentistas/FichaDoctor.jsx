import { useState, useEffect } from 'react';
import { toast } from 'sonner';
import {
  X, ExternalLink, Lock, Wallet, StickyNote, Stethoscope, AlertTriangle, SlidersHorizontal, Truck, MessageSquare, History, BarChart3, Building2, Plus, Unlink,
  UserPlus, Pencil, CheckCircle2, ChevronDown, Phone, Mail,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Cajon } from '@/components/ui/cajon';
import { FichaRegistro } from '@/components/ui/ficha-registro';
import { PiePanel, BotonDetalleCompleto } from '@/components/ui/pie-panel';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { useApiQuery } from '@/lib/useApi';
import { describeError } from '@/lib/api';
import { cn } from '@/lib/utils';
import { ESPECIALIDADES, DOCTOR_SEGMENTO, CANALES } from './catalogos';
import {
  SegmentoBadge, CanalBadge, EspecialidadBadge, Avatar, Field, money, QueryState, Badge, ClinicaEstadoBadge, EstadoGeneralBadge, Plegable,
} from './shared';
import { SeccionNotas, SeccionArchivos, severidadMeta, useResolverAlerta } from './Secciones';
import { DoctorFormDialog, PreferenciasDialog, VincularDialog, CuentaIndependienteDialog, ConfirmarDialog, NotaDialog, useEnvio } from './Dialogos';

import { fecha as fechaLab } from '@/lib/fechas';
// Ficha de doctor: datos, vínculos con clínicas (N:M) y cuenta independiente, preferencias, casos reales (órdenes donde es
// solicitante), estadísticas derivadas, alertas, notas y archivos. Importes solo con permiso de economía. Dos presentaciones del
// mismo registro (Paneles Fase 4, David 2026-12-05): panel angosto con lo esencial y, con `pagina`, página completa con pestañas.
const FichaDoctor = ({ doctorId, onClose, onInvalido, onDetalle, pagina = false, perms, opciones, onOpenOrdenes, onOpenProduccion, onNavigateModule, onNavigateTab, onOpenClinica, onChanged }) => {
  const q = useApiQuery(doctorId ? `/dentistas/doctores/${doctorId}` : null, { keepPrevious: 'misma-ruta' });
  const [editar, setEditar] = useState(false);
  const [prefs, setPrefs] = useState(false);
  const [vincular, setVincular] = useState(false);
  const [cuenta, setCuenta] = useState(false);
  const [desvincular, setDesvincular] = useState(null);
  const [nota, setNota] = useState(false);
  const [notasVersion, setNotasVersion] = useState(0);
  const [pestana, setPestana] = useState('resumen');
  const envio = useEnvio();
  const refrescar = () => { q.reload(); onChanged?.(); };
  // Un id de la dirección que no existe (enlace viejo o ajeno) cierra la ficha y quita el registro.
  const invalido = onInvalido ?? onClose;
  useEffect(() => { if ([400, 403, 404].includes(q.error?.status)) invalido(); }, [q.error, invalido]);
  const { resolver, dialog: resolverDialog } = useResolverAlerta(() => { refrescar(); setNotasVersion((v) => v + 1); });
  const plano = pagina;
  const envolver = (children) => (pagina
    ? <div className="flex h-full min-h-0 w-full flex-1 flex-col" data-testid="ficha-doctor-pagina">{children}</div>
    // H-52: cajón con Escape, foco dentro y regreso al cerrar (components/ui/cajon.jsx). Angosto: solo lo esencial.
    : <Cajon onClose={onClose} etiqueta="Ficha de doctor" tamano="angosto" testId="ficha-doctor-panel" vistazo>{children}</Cajon>);

  return envolver(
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
            // Un doctor pide por una sola clínica o por su cuenta propia: solo sin ninguna activa se le asocia otra.
            const puedeAsociar = perms.gestionar && d.activo && activos.length === 0;
            const propiaInactiva = d.vinculos.find((v) => !v.activo && v.tipo !== 'clinic');
            const cuentas = activos;
            const verEstadoCuenta = (clienteId) => onNavigateModule?.('finanzas', 'estados', { customerId: clienteId });
            const insignias = (
              <>
                <EspecialidadBadge especialidad={d.especialidad} />
                <SegmentoBadge segmento={d.segmento} />
                <CanalBadge canal={d.canal} />
                {!d.activo && <Badge tone="slate">Inactivo</Badge>}
              </>
            );
            const subtituloClinicas = clinicas.map((v) => v.nombre).join(', ') || (d.cuenta_independiente ? 'Doctor independiente' : 'Sin clínica');
            const alertas = d.alertas.length > 0 && (
              <div className={cn('rounded-lg border px-3 py-2.5 text-xs', pagina ? 'mx-4 mt-3 sm:mx-5' : 'mb-4', tieneCritica ? 'border-red-200 bg-red-50 text-red-700' : 'border-amber-200 bg-amber-50 text-amber-700')}>
                <div className="flex items-center gap-1.5 font-semibold"><AlertTriangle className="h-4 w-4" /> Alertas y pendientes</div>
                <ul className="mt-1.5 space-y-1">
                  {d.alertas.map((a) => (
                    <li key={a.id} className="flex items-start gap-1.5 opacity-90">
                      <span className={cn('mt-1 h-1.5 w-1.5 shrink-0 rounded-full', severidadMeta(a.severidad).dot)} />
                      <span className="min-w-0 flex-1">{a.texto}</span>
                      {perms.notas && (
                        <button type="button" className="inline-flex shrink-0 items-center gap-0.5 text-xs font-medium underline-offset-2 hover:underline" onClick={() => resolver(a)}>
                          <CheckCircle2 className="h-3 w-3" /> Resolver
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            );
            // Acciones del registro: el pie del panel y el encabezado de la página llevan las mismas.
            const acciones = (
              <>
                {perms.gestionar && <Button size="sm" className="gap-1.5" onClick={() => setEditar(true)}><Stethoscope className="h-3.5 w-3.5" /> Editar ficha</Button>}
                {perms.notas && <Button variant="outline" size="sm" className="gap-1.5" onClick={() => setNota(true)}><StickyNote className="h-3.5 w-3.5" /> Agregar nota</Button>}
                {perms.finanzas && (
                  <AccesoEstadoCuenta cuentas={cuentas} onVer={verEstadoCuenta} boton={({ onClick, lista }) => (
                    <Button variant="outline" size="sm" className="gap-1.5" onClick={onClick}>
                      <Wallet className="h-3.5 w-3.5" /> Estado de cuenta {lista && <ChevronDown className="h-3.5 w-3.5" />}
                    </Button>
                  )} />
                )}
                {!perms.gestionar && <span className="inline-flex items-center gap-1 text-xs text-muted-foreground"><Lock className="h-3 w-3" /> Solo lectura</span>}
              </>
            );
            const datosGenerales = (
              <section>
                <h4 className="text-sm font-semibold">Datos generales</h4>
                <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3">
                  <Field label="Nombre" value={d.nombre} />
                  <Field label="Especialidad" value={ESPECIALIDADES[d.especialidad]} />
                  <Field label="Segmento" value={DOCTOR_SEGMENTO[d.segmento]?.label} />
                  <Field label="Canal preferido" value={CANALES[d.canal]?.label} />
                  <Field label="Frecuencia (90 días)" value={`${est.ordenes_90_dias} ${est.ordenes_90_dias === 1 ? 'orden' : 'órdenes'}`} />
                  <Field label="Casos activos" value={`${est.casos_activos}`} />
                  <Field label="Última orden" value={fechaLab(est.ultima_orden)} />
                </dl>
              </section>
            );
            const contacto = (
              <section data-testid="ficha-contacto-principal">
                <h4 className="text-sm font-semibold">Contacto</h4>
                <div className="mt-3 space-y-1 text-[13px]">
                  <p className="flex items-start gap-2 break-words"><Phone className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" /> {d.telefono || '—'}</p>
                  <p className="flex items-start gap-2 break-all"><Mail className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" /> {d.email || '—'}</p>
                </div>
              </section>
            );
            const saldoResumen = d.economia.visible && (
              <section data-testid="ficha-saldo-resumen">
                <h4 className="text-sm font-semibold">Saldo</h4>
                <div className="mt-3 flex items-center justify-between gap-3">
                  <span className="text-xs text-muted-foreground">Saldo de sus órdenes</span>
                  <span className="font-mono text-[13px] font-semibold tabular-nums">{money(d.economia.saldo_ordenes)}</span>
                </div>
                <div className="mt-1 flex items-center justify-between gap-3">
                  <span className="text-xs text-muted-foreground">Facturado en total</span>
                  <span className="font-mono text-[12px] tabular-nums">{money(d.economia.facturado_total)}</span>
                </div>
              </section>
            );
            const SECCIONES = {
              resumen: <div className="space-y-5">{datosGenerales}{contacto}{saldoResumen}</div>,
              clinicas: (
                <Plegable plano={plano} titulo="Clínicas y cuenta propia" icono={Building2} testId="ficha-seccion-clinicas"
                    resumen={d.vinculos.length === 0 ? 'Sin vínculos' : `${clinicas.length} ${clinicas.length === 1 ? 'clínica' : 'clínicas'}${d.cuenta_independiente ? ' · cuenta propia' : ''}`}
                    acciones={puedeAsociar && (
                      <>
                        <button type="button" onClick={() => setVincular(true)} className="inline-flex items-center gap-1 text-xs text-primary hover:underline"><Plus className="h-3 w-3" /> Asociar a clínica</button>
                        {!propiaInactiva && opciones?.independientes?.permitir_independientes && <button type="button" onClick={() => setCuenta(true)} className="inline-flex items-center gap-1 text-xs text-primary hover:underline"><UserPlus className="h-3 w-3" /> Cuenta independiente</button>}
                      </>
                    )}>
                    {envio.error && !desvincular && <p role="alert" className="mt-2 text-xs text-red-700">{describeError(envio.error)}</p>}
                    {d.vinculos.length === 0 ? (
                      <p className="mt-2 text-xs text-muted-foreground">Sin vínculos: el doctor no puede ser solicitante de órdenes hasta asociarse a una clínica o tener cuenta propia.</p>
                    ) : (
                      <div className="mt-2 divide-y rounded-lg border">
                        {d.vinculos.map((v) => (
                          <div key={v.cliente_id} className={cn('flex items-center justify-between gap-2 px-3 py-2', !v.activo && 'opacity-60')}>
                            <button type="button" className="min-w-0 flex-1 text-left" onClick={() => onOpenClinica?.(v.cliente_id)}>
                              <p className="truncate text-[12px] font-medium hover:underline">{v.nombre}</p>
                              <p className="text-xs text-muted-foreground">{v.tipo === 'clinic' ? 'Clínica' : v.tipo === 'laboratorio' ? 'Cuenta de laboratorio' : 'Cuenta independiente'}{v.activo ? '' : ' · vínculo inactivo'}</p>
                            </button>
                            <ClinicaEstadoBadge estado={v.estado} />
                            {puedeAsociar && v.cliente_id === propiaInactiva?.cliente_id && (
                              <Button variant="outline" size="sm" className="h-7 shrink-0 text-xs" disabled={envio.busy} data-testid="doctor-reactivar-cuenta" onClick={async () => {
                                const r = await envio.enviar('/dentistas/vinculos', { cliente_id: v.cliente_id, dentista_id: d.id, activo: true });
                                if (r) { toast.success('Cuenta propia activa de nuevo'); refrescar(); }
                              }}>Volver a usar</Button>
                            )}
                            {perms.gestionar && v.activo && v.tipo === 'clinic' && (
                              <Button variant="ghost" size="sm" className="h-7 shrink-0 px-1.5 text-xs text-red-700" onClick={() => { envio.setError(null); setDesvincular(v); }} aria-label={`Desvincular de ${v.nombre}`}><Unlink className="h-3 w-3" /></Button>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </Plegable>
              ),
              preferencias: (
                <div className="space-y-3">
                  <Plegable plano={plano} titulo="Preferencias técnicas" icono={SlidersHorizontal} testId="ficha-seccion-preferencias"
                    resumen={(p.tecnicas ?? []).length === 0 ? 'Sin registrar' : `${p.tecnicas.length} ${p.tecnicas.length === 1 ? 'preferencia' : 'preferencias'}`}
                    acciones={perms.gestionar && <button type="button" onClick={() => setPrefs(true)} className="inline-flex items-center gap-1 text-xs text-primary hover:underline"><Pencil className="h-3 w-3" /> Editar preferencias</button>}>
                    {(p.tecnicas ?? []).length === 0 ? (
                      <p className="mt-2 text-xs text-muted-foreground">Sin preferencias técnicas registradas.</p>
                    ) : (
                      <ul className="mt-2 space-y-1.5">
                        {p.tecnicas.map((t, i) => (
                          <li key={`${i}-${t}`} className="flex items-start gap-2 rounded-lg border bg-muted/20 px-3 py-2 text-[12px] text-foreground">
                            <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-primary" /><span>{t}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </Plegable>
                  <Plegable plano={plano} titulo="Entrega" icono={Truck} testId="ficha-seccion-entrega"
                    resumen={[p.entrega?.horario, p.entrega?.via].filter(Boolean).join(' · ') || 'Sin registrar'}>
                    <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3">
                      <Field label="Horario preferido" value={p.entrega?.horario} />
                      <Field label="Frecuencia" value={p.entrega?.frecuencia} />
                      <Field label="Vía" value={p.entrega?.via} />
                    </dl>
                    {p.entrega?.observaciones && <p className="mt-2 rounded-lg border bg-muted/20 px-3 py-2 text-[12px] text-foreground">{p.entrega.observaciones}</p>}
                  </Plegable>
                  <Plegable plano={plano} titulo="Comunicación" icono={MessageSquare} testId="ficha-seccion-comunicacion"
                    resumen={[CANALES[d.canal]?.label, p.comunicacion?.horario].filter(Boolean).join(' · ') || 'Sin registrar'}>
                    <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3">
                      <Field label="Canal preferido" value={CANALES[d.canal]?.label} />
                      <Field label="Horario" value={p.comunicacion?.horario} />
                      <Field label="Reportes" value={p.comunicacion?.reportes} />
                      <Field label="Copia a" value={p.comunicacion?.copia} />
                    </dl>
                  </Plegable>
                </div>
              ),
              casos: (
                <Plegable plano={plano} titulo="Casos" icono={History} testId="ficha-seccion-casos"
                    resumen={d.casos.length === 0 ? 'Sin órdenes' : `${est.casos_activos} ${est.casos_activos === 1 ? 'activo' : 'activos'} · ${d.casos.length} recientes`}
                    acciones={(
                      <>
                        {perms.ordenes && <button type="button" onClick={() => onOpenOrdenes?.({ doctorId: d.id, ...(clinicaUnica ? { clinicaId: clinicaUnica } : {}) })} className="inline-flex items-center gap-1 text-xs text-primary hover:underline">Ver en Órdenes <ExternalLink className="h-3 w-3" /></button>}
                        {perms.produccion && <button type="button" onClick={() => onOpenProduccion?.({ doctorId: d.id })} className="inline-flex items-center gap-1 text-xs text-primary hover:underline">Ver en Producción <ExternalLink className="h-3 w-3" /></button>}
                        <button type="button" onClick={() => { onClose(); onNavigateTab?.('historial', { dentista: d.id }); }} className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:underline">Historial</button>
                      </>
                    )}>
                    {d.casos.length === 0 ? (
                      <p className="mt-2 text-xs text-muted-foreground">Sin órdenes registradas como solicitante.</p>
                    ) : (
                      <div className="mt-2 divide-y rounded-lg border">
                        {d.casos.map((o) => (
                          <button key={o.order_id} type="button" disabled={!perms.ordenes}
                            onClick={() => onOpenOrdenes?.({ doctorId: d.id, ...(o.cliente_tipo === 'clinic' ? { clinicaId: o.cliente_id } : {}) })}
                            className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left transition-colors hover:bg-muted/40 disabled:cursor-default">
                            <div className="min-w-0">
                              <p className="truncate text-[12px] font-medium text-foreground">{o.trabajo || 'Sin trabajos'}</p>
                              <p className="font-mono text-xs text-muted-foreground">{o.folio} · {fechaLab(o.fecha)} · {o.cliente ?? 'Sin cliente'}</p>
                            </div>
                            <EstadoGeneralBadge estado={o.estado_general} />
                          </button>
                        ))}
                      </div>
                    )}
                  </Plegable>
              ),
              cifras: (
                <Plegable plano={plano} titulo="Cifras del doctor" icono={BarChart3} testId="ficha-seccion-cifras"
                    resumen={`${est.ordenes_anio} ${est.ordenes_anio === 1 ? 'orden' : 'órdenes'} en el año · ${est.retrabajos} ${est.retrabajos === 1 ? 'retrabajo' : 'retrabajos'}`}>
                    <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3">
                      <Field label="Órdenes totales" value={`${est.ordenes_total}`} />
                      <Field label="Órdenes (año)" value={`${est.ordenes_anio}`} />
                      {d.economia.visible && <Field label="Facturado en el año" value={money(d.economia.facturado_anio)} />}
                      {d.economia.visible && <Field label="Facturado en total" value={money(d.economia.facturado_total)} />}
                      {d.economia.visible && <Field label="Promedio por orden" value={money(d.economia.promedio_orden)} />}
                      <Field label="Tiempo entrega prom." value={est.entrega_promedio_dias ? `${est.entrega_promedio_dias} días` : '—'} />
                      <Field label="Entregas a tiempo" value={est.entregadas_con_compromiso ? `${est.entregadas_a_tiempo} de ${est.entregadas_con_compromiso}` : '—'} />
                      <Field label="Retrabajos" value={`${est.retrabajos}`} />
                      <Field label="Tasa de retrabajo" value={est.tasa_retrabajo !== null ? `${est.tasa_retrabajo}%` : '—'} />
                    </dl>
                  </Plegable>
              ),
              saldo: d.economia.visible && (
                <Plegable plano={plano} titulo="Saldo" icono={Wallet} testId="ficha-seccion-saldo" resumen={`${money(d.economia.saldo_ordenes)} por cobrar de sus órdenes`}
                      acciones={perms.finanzas && (
                        <AccesoEstadoCuenta cuentas={cuentas} onVer={verEstadoCuenta} boton={({ onClick, lista }) => (
                          <button type="button" onClick={onClick} data-testid="ficha-ver-estado-cuenta" className="inline-flex items-center gap-1 text-xs text-primary hover:underline">
                            Ver estado de cuenta en Finanzas {lista ? <ChevronDown className="h-3 w-3" /> : <ExternalLink className="h-3 w-3" />}
                          </button>
                        )} />
                      )}>
                      <div className="flex items-center justify-between">
                        <span className="text-xs text-muted-foreground">Facturado en total</span>
                        <span className="font-mono text-[13px] font-semibold tabular-nums">{money(d.economia.facturado_total)}</span>
                      </div>
                      <div className="mt-1 flex items-center justify-between">
                        <span className="text-xs text-muted-foreground">Saldo de sus órdenes</span>
                        <span className="font-mono text-[12px] tabular-nums">{money(d.economia.saldo_ordenes)}</span>
                      </div>
                      <p className="mt-1.5 text-xs text-muted-foreground">El saldo es de quien responde por cada orden: la clínica o la cuenta propia del doctor.</p>
                    </Plegable>
              ),
              notas: <SeccionNotas plano={plano} entidad="dentista" entidadId={d.id} nombre={d.nombre} perms={perms} opciones={opciones} version={notasVersion} onChanged={refrescar} />,
              archivos: <SeccionArchivos plano={plano} entidad="dentista" entidadId={d.id} nombre={d.nombre} perms={perms} opciones={opciones} onChanged={onChanged} />,
            };
            const pestanas = [
              { id: 'resumen', label: 'Resumen' },
              { id: 'clinicas', label: 'Clínicas y cuenta propia', contador: d.vinculos.length },
              { id: 'preferencias', label: 'Preferencias' },
              { id: 'casos', label: 'Casos' },
              { id: 'cifras', label: 'Cifras' },
              ...(d.economia.visible ? [{ id: 'saldo', label: 'Saldo' }] : []),
              { id: 'notas', label: 'Notas internas' },
              { id: 'archivos', label: 'Archivos' },
            ];
            const pestanaVigente = pestanas.some((x) => x.id === pestana) ? pestana : 'resumen';
            const dialogos = (
              <>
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
                <NotaDialog open={nota} onClose={() => setNota(false)} entidadFija={{ entidad: 'dentista', id: d.id, nombre: d.nombre }} opciones={opciones}
                  onSaved={() => { setNotasVersion((v) => v + 1); refrescar(); }} />
                {resolverDialog}
              </>
            );

            if (pagina) {
              return (
                <>
                  <FichaRegistro
                    volver={{ etiqueta: 'Doctores', onClick: onClose, testId: 'ficha-volver' }}
                    icono={<Avatar nombre={d.nombre} size="lg" />}
                    codigo={d.codigo || 'Sin código'}
                    insignias={insignias}
                    titulo={d.nombre}
                    subtitulo={subtituloClinicas}
                    acciones={acciones}
                    avisos={alertas || undefined}
                    pestanas={pestanas} pestana={pestanaVigente} onPestana={setPestana} etiquetaPestanas="Secciones del doctor"
                    idBase="ficha-doctor" testIdPestana={(id) => `ficha-pestana-${id}`}>
                    {SECCIONES[pestanaVigente]}
                  </FichaRegistro>
                  {dialogos}
                </>
              );
            }
            return (
              <>
                <div className="shrink-0 border-b px-4 py-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="min-w-0 font-mono text-xs text-muted-foreground break-words">{d.codigo || 'Sin código'}</p>
                    <div className="flex shrink-0 items-center gap-1">
                      <BotonDetalleCompleto onClick={() => onDetalle?.(d.id)} />
                      <Button variant="ghost" size="sm" className="h-8 w-8 shrink-0 p-0" onClick={onClose} aria-label="Cerrar ficha"><X className="h-4 w-4" /></Button>
                    </div>
                  </div>
                  <div className="mt-2 flex items-start gap-3">
                    <Avatar nombre={d.nombre} size="lg" />
                    <div className="min-w-0">
                      <h3 className="text-sm font-bold leading-snug tracking-tight break-words">{d.nombre}</h3>
                      <p className="text-xs text-muted-foreground break-words">{subtituloClinicas}</p>
                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">{insignias}</div>
                    </div>
                  </div>
                </div>

                <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-4 py-4">
                  {alertas}
                  {datosGenerales}
                  {contacto}
                  {saldoResumen}
                </div>

                <PiePanel>{acciones}</PiePanel>
                {dialogos}
              </>
            );
          }}
        </QueryState>,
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
            <span className="shrink-0 text-xs text-muted-foreground">{v.tipo === 'clinic' ? 'Clínica' : 'Cuenta propia'}</span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
};

export default FichaDoctor;
