import { SEDES_ACTIVAS } from '@/lib/sedes';
import { useState, useEffect } from 'react';
import { toast } from 'sonner';
import {
  X, MapPin, Phone, Mail, Clock, ExternalLink, Lock, Wallet, StickyNote, Building2, LayoutDashboard, Plus, Pencil, RefreshCw, Unlink, ShieldCheck, Stethoscope,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Cajon } from '@/components/ui/cajon';
import { FichaRegistro } from '@/components/ui/ficha-registro';
import { PiePanel, BotonDetalleCompleto } from '@/components/ui/pie-panel';
import { useApiQuery } from '@/lib/useApi';
import { cn } from '@/lib/utils';
import { ESPECIALIDADES, QUIEN_CREA_ORDENES, QUIEN_APRUEBA, VIS_OPCIONES, TIPO_CLIENTE, POR_DECIDIR } from './catalogos';
import { ClinicaEstadoBadge, CanalBadge, ClinicaIcon, Field, money, QueryState, Badge, EstadoCobroBadge, Plegable } from './shared';
import { SeccionNotas, SeccionArchivos } from './Secciones';
import { ClienteFormDialog, CambiarEstadoDialog, ContactoDialog, PortalConfigDialog, VincularDialog, ConfirmarDialog, NotaDialog, useEnvio } from './Dialogos';

import { fecha as fechaLab } from '@/lib/fechas';
// Ficha de clínica (o de la cuenta de un doctor independiente). Todo se lee del servidor; los importes solo llegan con permiso de
// economía. Dos presentaciones del mismo registro (Paneles Fase 4, David 2026-12-05): panel angosto con lo esencial (datos generales,
// saldo y contacto principal) y, con `pagina`, página completa con pestañas (`FichaRegistro`). Las acciones son las mismas en ambas.
const FichaClinica = ({ clienteId, onClose, onInvalido, onDetalle, pagina = false, perms, opciones, onOpenPortal, onOpenOrdenes, onOpenProduccion, onNavigateModule, onOpenDoctor, onChanged }) => {
  const q = useApiQuery(clienteId ? `/dentistas/clientes/${clienteId}` : null, { keepPrevious: 'misma-ruta' });
  const [editar, setEditar] = useState(false);
  const [estado, setEstado] = useState(false);
  const [contacto, setContacto] = useState(undefined); // undefined: cerrado · null: nuevo · objeto: editar
  const [portal, setPortal] = useState(false);
  const [vincular, setVincular] = useState(false);
  const [desvincular, setDesvincular] = useState(null);
  const [nota, setNota] = useState(false);
  const [notasVersion, setNotasVersion] = useState(0);
  const [pestana, setPestana] = useState('resumen');
  const envio = useEnvio();
  const refrescar = () => { q.reload(); onChanged?.(); };
  // Un id de la dirección que no existe (enlace viejo o ajeno) cierra la ficha y quita el registro.
  const invalido = onInvalido ?? onClose;
  useEffect(() => { if ([400, 403, 404].includes(q.error?.status)) invalido(); }, [q.error, invalido]);
  const plano = pagina;
  const envolver = (children) => (pagina
    ? <div className="flex h-full min-h-0 w-full flex-1 flex-col" data-testid="ficha-clinica-pagina">{children}</div>
    // H-52: cajón con Escape, foco dentro y regreso al cerrar (components/ui/cajon.jsx). Angosto: solo lo esencial.
    : <Cajon onClose={onClose} etiqueta="Ficha de clínica" tamano="angosto" testId="ficha-clinica-panel" vistazo>{children}</Cajon>);

  return envolver(
        <QueryState query={q} loadingLabel="Cargando ficha de la clínica…">
          {(c) => {
            const esClinica = c.tipo === 'clinic';
            const vencido = c.economia.visible && Number(c.economia.vencido) > 0;
            const info = c.estado_info;
            const activos = c.doctores.filter((d) => d.vinculo_activo);
            const responsable = c.contactos.find((x) => x.id === c.portal?.responsable_id);
            const casosActivos = activos.reduce((n, d) => n + (d.casos_activos || 0), 0);
            const principal = c.contactos.find((x) => x.es_principal && x.activo) ?? c.contactos.find((x) => x.activo);
            const insignias = (
              <>
                <ClinicaEstadoBadge estado={c.estado} />
                {!c.activo && <Badge tone="slate">Cuenta desactivada</Badge>}
                {c.canales.map((ch) => <CanalBadge key={ch} canal={ch} />)}
              </>
            );
            const aviso = (['suspendido', 'inactivo'].includes(c.estado) || vencido) && (
              <div className={cn('flex items-start gap-2 rounded-lg border px-3 py-2.5 text-xs', pagina ? 'mx-4 mt-3 sm:mx-5' : 'mb-4', vencido ? 'border-orange-200 bg-orange-50 text-orange-700' : 'border-amber-200 bg-amber-50 text-amber-700')}>
                <Wallet className="mt-0.5 h-4 w-4 shrink-0" />
                <div>
                  <p className="font-semibold">{['suspendido', 'inactivo'].includes(c.estado) ? (c.estado === 'inactivo' ? 'Cuenta dada de baja' : 'Cuenta suspendida') : 'Saldo vencido'}</p>
                  <p className="mt-0.5 opacity-80">
                    {['suspendido', 'inactivo'].includes(c.estado)
                      ? `${info?.descripcion ?? ''}${info?.bloquea_aprobacion ? ' · La configuración vigente bloquea la aprobación de nuevas órdenes.' : ''}`
                      : `Tiene ${money(c.economia.vencido)} vencido. La cobranza la lleva Finanzas.`}
                  </p>
                </div>
              </div>
            );
            // Acciones del registro: el pie del panel y el encabezado de la página llevan las mismas.
            const acciones = (
              <>
                {esClinica && <Button size="sm" className="gap-1.5" onClick={() => onOpenPortal?.(c.id)}><LayoutDashboard className="h-3.5 w-3.5" /> Abrir portal de clínica</Button>}
                {perms.gestionar && (
                  <>
                    <Button variant="outline" size="sm" className="gap-1.5" onClick={() => setEditar(true)}><Building2 className="h-3.5 w-3.5" /> Editar ficha</Button>
                    <Button variant="outline" size="sm" className="gap-1.5" onClick={() => setEstado(true)}><RefreshCw className="h-3.5 w-3.5" /> Cambiar estado</Button>
                  </>
                )}
                {perms.notas && <Button variant="outline" size="sm" className="gap-1.5" onClick={() => setNota(true)}><StickyNote className="h-3.5 w-3.5" /> Agregar nota</Button>}
                {!perms.gestionar && <span className="inline-flex items-center gap-1 text-xs text-muted-foreground"><Lock className="h-3 w-3" /> Solo lectura</span>}
              </>
            );
            const datosGenerales = (
              <section>
                <h4 className="text-sm font-semibold">Datos generales</h4>
                <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3">
                  <Field label="Nombre comercial" value={c.nombre} />
                  <Field label="Razón social" value={c.razon_social} />
                  <Field label="Última orden" value={fechaLab(c.ordenes.ultima)} />
                  <Field label="Órdenes activas" value={`${c.ordenes.activas}`} />
                  <Field label="Órdenes (90 días)" value={`${c.ordenes.ultimos_90_dias}`} />
                  <Field label="Órdenes totales" value={`${c.ordenes.total}`} />
                  {SEDES_ACTIVAS && <Field label="Sede" value={c.site_name} />}
                </dl>
              </section>
            );
            const contactoPrincipal = (
              <section data-testid="ficha-contacto-principal">
                <h4 className="text-sm font-semibold">Contacto principal</h4>
                {principal ? (
                  <div className="mt-3 space-y-1 text-[13px]">
                    <p className="font-medium text-foreground break-words">{principal.nombre}{principal.rol ? <span className="font-normal text-muted-foreground"> · {principal.rol}</span> : null}</p>
                    <p className="flex items-start gap-2 break-words"><Phone className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" /> {principal.telefono || c.telefono || '—'}</p>
                    <p className="flex items-start gap-2 break-all"><Mail className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" /> {principal.email || c.email || '—'}</p>
                  </div>
                ) : (
                  <div className="mt-3 space-y-1 text-[13px]">
                    <p className="text-muted-foreground">Sin contactos registrados.</p>
                    <p className="flex items-start gap-2 break-words"><Phone className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" /> {c.telefono || '—'}</p>
                    <p className="flex items-start gap-2 break-all"><Mail className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" /> {c.email || '—'}</p>
                  </div>
                )}
              </section>
            );
            const saldoResumen = c.economia.visible && (
              <section data-testid="ficha-saldo-resumen">
                <h4 className="text-sm font-semibold">Saldo</h4>
                <div className="mt-3 flex items-center justify-between gap-3">
                  <span className="text-xs text-muted-foreground">Saldo por cobrar</span>
                  <span className={cn('font-mono text-[13px] font-semibold tabular-nums', vencido ? 'text-orange-700' : 'text-foreground')}>{money(c.economia.saldo)}</span>
                </div>
                <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-2">
                  <Field label="Vencido" value={money(c.economia.vencido)} />
                  {/* AUD-73: lo por decidir sigue en el saldo, pero no es vencido: va aparte. */}
                  {Number(c.economia.por_decidir) > 0 && <Field label={POR_DECIDIR} value={`${money(c.economia.por_decidir)} aparte del vencido`} />}
                  <Field label="Doctores asociados" value={`${activos.length}`} />
                </dl>
                <div className="mt-2 flex flex-wrap items-center gap-2"><EstadoCobroBadge estado={c.economia.estado_cobro} />
                  {c.economia.ultimo_pago && <span className="text-xs text-muted-foreground">Último pago {fechaLab(c.economia.ultimo_pago.fecha)} · {money(c.economia.ultimo_pago.monto)}</span>}</div>
                {perms.finanzas && (
                  <button type="button" onClick={() => onNavigateModule?.('finanzas', 'estados', { customerId: c.id })} data-testid="ficha-ver-estado-cuenta"
                    className="mt-2 inline-flex items-center gap-1 text-xs text-primary hover:underline">Ver estado de cuenta en Finanzas <ExternalLink className="h-3 w-3" /></button>
                )}
              </section>
            );
            const resumenPagina = <div className="space-y-5">{datosGenerales}{contactoPrincipal}{saldoResumen}</div>;
            const SECCIONES = {
              resumen: resumenPagina,
              contacto: (
                <Plegable plano={plano} titulo="Contacto y horarios" icono={MapPin} resumen={[c.telefono, c.horario].filter(Boolean).join(' · ') || 'Sin datos de contacto'} testId="ficha-seccion-contacto">
                      <div className="space-y-2.5 text-[12px]">
                        <p className="flex items-start gap-2"><MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" /> {c.direccion || '—'}{c.zone_code ? ` · zona ${c.zone_code}` : ''}</p>
                        <p className="flex items-start gap-2"><Phone className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" /> {c.telefono || '—'}</p>
                        <p className="flex items-start gap-2"><Mail className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" /> {c.email || '—'}</p>
                        <p className="flex items-start gap-2"><Clock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" /> {c.horario || '—'}</p>
                      </div>
                    </Plegable>
              ),
              contactos: (
                <Plegable plano={plano} titulo="Contactos" icono={Phone} testId="ficha-seccion-contactos"
                      resumen={c.contactos.length === 0 ? 'Sin contactos' : `${c.contactos.length} ${c.contactos.length === 1 ? 'contacto' : 'contactos'}`}
                      acciones={perms.gestionar && <button type="button" onClick={() => setContacto(null)} className="inline-flex items-center gap-1 text-xs text-primary hover:underline"><Plus className="h-3 w-3" /> Agregar contacto</button>}>
                      {c.contactos.length === 0 ? (
                        <p className="text-xs text-muted-foreground">Sin contactos registrados.</p>
                      ) : (
                        <div className="divide-y rounded-lg border">
                          {c.contactos.map((ct) => (
                            <div key={ct.id} className={cn('flex items-start justify-between gap-2 px-3 py-2.5', !ct.activo && 'opacity-60')}>
                              <div className="min-w-0">
                                <p className="flex flex-wrap items-center gap-1.5 text-[12px] font-medium text-foreground">
                                  {ct.nombre}
                                  {ct.es_principal && <Badge tone="blue">Principal</Badge>}
                                  {ct.es_facturacion && <Badge tone="emerald">Pagos</Badge>}
                                  {ct.id === c.portal?.responsable_id && <Badge tone="violet">Responsable financiero</Badge>}
                                  {!ct.activo && <Badge tone="slate">Inactivo</Badge>}
                                </p>
                                <p className="text-xs text-muted-foreground">{ct.rol || 'Sin rol'}</p>
                                <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
                                  <span className="inline-flex items-center gap-1"><Phone className="h-3 w-3" /> {ct.telefono || '—'}</span>
                                  <span className="inline-flex items-center gap-1"><Mail className="h-3 w-3" /> {ct.email || '—'}</span>
                                </div>
                              </div>
                              {perms.gestionar && (
                                <Button variant="ghost" size="sm" className="h-7 shrink-0 px-2 text-xs" onClick={() => setContacto(ct)} aria-label={`Editar contacto ${ct.nombre}`}><Pencil className="h-3 w-3" /></Button>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </Plegable>
              ),
              doctores: (
                <Plegable plano={plano} titulo="Doctores asociados" icono={Stethoscope} testId="ficha-seccion-doctores"
                      resumen={c.doctores.length === 0 ? 'Sin doctores' : `${activos.length} ${activos.length === 1 ? 'doctor' : 'doctores'} · ${casosActivos} ${casosActivos === 1 ? 'caso activo' : 'casos activos'}`}
                      acciones={(
                        <>
                          {perms.ordenes && (
                            <button type="button" onClick={() => onOpenOrdenes?.({ clinicaId: c.id })} className="inline-flex items-center gap-1 text-xs text-primary hover:underline">Ver en Órdenes <ExternalLink className="h-3 w-3" /></button>
                          )}
                          {perms.produccion && (
                            <button type="button" onClick={() => onOpenProduccion?.({ clinicaId: c.id })} className="inline-flex items-center gap-1 text-xs text-primary hover:underline">Ver en Producción <ExternalLink className="h-3 w-3" /></button>
                          )}
                        </>
                      )}>
                      {c.doctores.length === 0 ? (
                        <p className="text-xs text-muted-foreground">Sin doctores asociados.</p>
                      ) : (
                        <div className="divide-y rounded-lg border">
                          {c.doctores.map((d) => (
                            <div key={d.id} className={cn('flex items-center justify-between gap-2 px-3 py-2.5', !d.vinculo_activo && 'opacity-60')}>
                              <button type="button" className="min-w-0 flex-1 text-left" onClick={() => onOpenDoctor?.(d.id)}>
                                <p className="truncate text-[12px] font-medium text-foreground hover:underline">{d.nombre}</p>
                                <p className="text-xs text-muted-foreground">{ESPECIALIDADES[d.especialidad] ?? 'Sin especialidad'}{d.vinculo_activo ? '' : ' · vínculo inactivo'}{d.ultima_orden ? ` · última ${fechaLab(d.ultima_orden)}` : ''}</p>
                              </button>
                              {perms.ordenes ? (
                                <button type="button" onClick={() => onOpenOrdenes?.({ doctorId: d.id, clinicaId: c.id })} className="shrink-0 text-xs font-medium text-primary hover:underline">
                                  {d.casos_activos} {d.casos_activos === 1 ? 'caso' : 'casos'}
                                </button>
                              ) : <span className="shrink-0 text-xs text-muted-foreground">{d.casos_activos} {d.casos_activos === 1 ? 'caso' : 'casos'}</span>}
                              {perms.gestionar && d.vinculo_activo && (
                                <Button variant="ghost" size="sm" className="h-7 shrink-0 px-1.5 text-xs text-red-700" onClick={() => { envio.setError(null); setDesvincular(d); }} aria-label={`Desvincular ${d.nombre}`}><Unlink className="h-3 w-3" /></Button>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                      {perms.gestionar && c.tipo === 'clinic' && (
                        <Button variant="outline" size="sm" className="mt-2 h-7 gap-1 text-xs" onClick={() => setVincular(true)}><Plus className="h-3 w-3" /> Asociar doctor</Button>
                      )}
                    </Plegable>
              ),
              matriz: (
                <Plegable plano={plano} titulo="Cuenta matriz" icono={Building2} testId="ficha-seccion-matriz"
                        resumen={c.portal ? `Responsable: ${responsable?.nombre ?? 'sin asignar'}` : 'Sin configurar'}
                        acciones={(
                          <>
                            {perms.gestionar && <button type="button" onClick={() => setPortal(true)} className="inline-flex items-center gap-1 text-xs text-primary hover:underline"><ShieldCheck className="h-3 w-3" /> Qué ve la clínica</button>}
                            <button type="button" onClick={() => onOpenPortal?.(c.id)} className="inline-flex items-center gap-1 text-xs text-primary hover:underline">Abrir portal <ExternalLink className="h-3 w-3" /></button>
                          </>
                        )}>
                        <p className="text-xs text-muted-foreground">La clínica sigue las órdenes de sus dentistas. Por ahora el portal solo lo ve el laboratorio, como vista previa.</p>
                        {c.portal ? (
                          <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-2.5">
                            <Field label="Quién crea órdenes" value={QUIEN_CREA_ORDENES[c.portal.quien_crea]} />
                            <Field label="Quién aprueba cargos" value={QUIEN_APRUEBA[c.portal.quien_aprueba]} />
                            <Field label="Qué ve" value={c.portal.visibilidad.map((k) => VIS_OPCIONES.find((o) => o.key === k)?.label.split(' (')[0] ?? k).join(', ') || 'Nada'} />
                            <Field label="Responsable financiero" value={responsable?.nombre} />
                          </dl>
                        ) : (
                          <p className="mt-2 text-xs text-muted-foreground">Sin configuración de cuenta matriz.</p>
                        )}
                      </Plegable>
              ),
              saldo: c.economia.visible && (
                <Plegable plano={plano} titulo="Saldo" icono={Wallet} testId="ficha-seccion-saldo"
                        resumen={`${money(c.economia.saldo)} por cobrar${vencido ? ` · ${money(c.economia.vencido)} vencido` : ''}`}
                        acciones={perms.finanzas && (
                          <button type="button" onClick={() => onNavigateModule?.('finanzas', 'estados', { customerId: c.id })} data-testid="ficha-ver-estado-cuenta"
                            className="inline-flex items-center gap-1 text-xs text-primary hover:underline">Ver estado de cuenta en Finanzas <ExternalLink className="h-3 w-3" /></button>
                        )}>
                        <div className="flex items-center justify-between">
                          <span className="text-xs text-muted-foreground">Saldo por cobrar</span>
                          <span className={cn('font-mono text-[13px] font-semibold tabular-nums', vencido ? 'text-orange-700' : 'text-foreground')}>{money(c.economia.saldo)}</span>
                        </div>
                        <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-2">
                          <Field label="Vencido" value={money(c.economia.vencido)} />
                          {/* AUD-73: lo por decidir (orden cancelada antes de producción con saldo) sigue en el saldo, pero no es vencido: va aparte. */}
                          {Number(c.economia.por_decidir) > 0 && <Field label={POR_DECIDIR} value={`${money(c.economia.por_decidir)} aparte del vencido`} />}
                          <Field label="Facturado en el año" value={money(c.economia.facturado_anio)} />
                          {/* AUD-37: las canceladas antes de producción quedan fuera del facturado; las canceladas en producción, dentro por su neto. */}
                          <Field label="Canceladas antes de producción (año)" value={`${c.economia.canceladas_anio.ordenes} · ${money(c.economia.canceladas_anio.importe)} fuera del facturado`} />
                          <Field label="Canceladas en producción (año)"
                            value={`${c.economia.canceladas_en_produccion_anio.ordenes} · ${money(c.economia.canceladas_en_produccion_anio.neto)} neto en el facturado`} />
                          <Field label="Límite de crédito" value={c.condiciones.limite_credito ? money(c.condiciones.limite_credito) : 'Sin límite registrado'} />
                          <Field label="Días de crédito" value={c.condiciones.dias_credito ?? 'Valor por defecto'} />
                        </dl>
                        <div className="mt-2 flex items-center gap-2"><EstadoCobroBadge estado={c.economia.estado_cobro} />
                          {c.economia.ultimo_pago && <span className="text-xs text-muted-foreground">Último pago {fechaLab(c.economia.ultimo_pago.fecha)} · {money(c.economia.ultimo_pago.monto)}</span>}</div>
                      </Plegable>
              ),
              notas: <SeccionNotas plano={plano} entidad="cliente" entidadId={c.id} nombre={c.nombre} perms={perms} opciones={opciones} version={notasVersion} onChanged={refrescar} />,
              archivos: <SeccionArchivos plano={plano} entidad="cliente" entidadId={c.id} nombre={c.nombre} perms={perms} opciones={opciones} onChanged={onChanged} />,
            };
            const pestanas = [
              { id: 'resumen', label: 'Resumen' },
              { id: 'contacto', label: 'Contacto y horarios' },
              { id: 'contactos', label: 'Contactos', contador: c.contactos.length },
              { id: 'doctores', label: 'Doctores asociados', contador: activos.length },
              ...(esClinica ? [{ id: 'matriz', label: 'Cuenta matriz' }] : []),
              ...(c.economia.visible ? [{ id: 'saldo', label: 'Saldo' }] : []),
              { id: 'notas', label: 'Notas internas' },
              { id: 'archivos', label: 'Archivos' },
            ];
            const pestanaVigente = pestanas.some((p) => p.id === pestana) ? pestana : 'resumen';
            const dialogos = (
              <>
                {editar && <ClienteFormDialog cliente={c} opciones={opciones} economia={perms.economia} onClose={() => setEditar(false)} onSaved={refrescar} />}
                <CambiarEstadoDialog cliente={estado ? c : null} opciones={opciones} onClose={() => setEstado(false)} onSaved={refrescar} />
                <ContactoDialog open={contacto !== undefined} clienteId={c.id} contacto={contacto ?? null} onClose={() => setContacto(undefined)} onSaved={refrescar} />
                <PortalConfigDialog open={portal} clienteId={c.id} onClose={() => setPortal(false)} onSaved={refrescar} />
                <VincularDialog open={vincular} onClose={() => setVincular(false)} clienteId={c.id} opciones={opciones} excluir={activos.map((d) => d.id)} onSaved={refrescar} />
                <ConfirmarDialog open={Boolean(desvincular)} onClose={() => setDesvincular(null)} title="Desvincular doctor" confirmar="Desvincular" busy={envio.busy} error={envio.error}
                  description={desvincular ? `${desvincular.nombre} dejará de estar asociado a ${c.nombre}. Sus órdenes anteriores conservan su cliente responsable; no se transfieren.` : ''}
                  onConfirm={async () => {
                    const r = await envio.enviar('/dentistas/vinculos', { cliente_id: c.id, dentista_id: desvincular.id, activo: false });
                    if (r) { toast.success('Vínculo desactivado'); setDesvincular(null); refrescar(); }
                  }} />
                <NotaDialog open={nota} onClose={() => setNota(false)} entidadFija={{ entidad: 'cliente', id: c.id, nombre: c.nombre }} opciones={opciones}
                  onSaved={() => { setNotasVersion((v) => v + 1); onChanged?.(); }} />
              </>
            );

            if (pagina) {
              return (
                <>
                  <FichaRegistro
                    volver={{ etiqueta: 'Clínicas', onClick: onClose, testId: 'ficha-volver' }}
                    icono={<ClinicaIcon size="lg" />}
                    codigo={`${c.codigo || 'Sin código'} · ${TIPO_CLIENTE[c.tipo]}`}
                    insignias={insignias}
                    titulo={c.nombre}
                    subtitulo={c.razon_social || 'Sin razón social'}
                    acciones={acciones}
                    avisos={aviso || undefined}
                    pestanas={pestanas} pestana={pestanaVigente} onPestana={setPestana} etiquetaPestanas="Secciones de la clínica"
                    idBase="ficha-clinica" testIdPestana={(id) => `ficha-pestana-${id}`}>
                    {SECCIONES[pestanaVigente]}
                  </FichaRegistro>
                  {dialogos}
                </>
              );
            }
            return (
              <>
                {/* Cabecera: el código y los botones en una fila; el nombre debajo, completo y sin cortarse. */}
                <div className="shrink-0 border-b px-4 py-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="min-w-0 font-mono text-xs text-muted-foreground break-words">{c.codigo || 'Sin código'} · {TIPO_CLIENTE[c.tipo]}</p>
                    <div className="flex shrink-0 items-center gap-1">
                      <BotonDetalleCompleto onClick={() => onDetalle?.(c.id)} />
                      <Button variant="ghost" size="sm" className="h-8 w-8 shrink-0 p-0" onClick={onClose} aria-label="Cerrar ficha"><X className="h-4 w-4" /></Button>
                    </div>
                  </div>
                  <div className="mt-2 flex items-start gap-3">
                    <ClinicaIcon size="lg" />
                    <div className="min-w-0">
                      <h3 className="text-sm font-bold leading-snug tracking-tight break-words">{c.nombre}</h3>
                      <p className="text-xs text-muted-foreground break-words">{c.razon_social || 'Sin razón social'}</p>
                      <div className="mt-1.5 flex flex-wrap items-center gap-2">{insignias}</div>
                    </div>
                  </div>
                </div>

                <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-4 py-4">
                  {aviso}
                  {datosGenerales}
                  {contactoPrincipal}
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

export default FichaClinica;
