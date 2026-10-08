import { useState } from 'react';
import { toast } from 'sonner';
import {
  X, MapPin, Phone, Mail, Clock, ExternalLink, Lock, Wallet, StickyNote, Building2, LayoutDashboard, Plus, Pencil, RefreshCw, Unlink, ShieldCheck,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import { useApiQuery } from '@/lib/useApi';
import { cn } from '@/lib/utils';
import { ESPECIALIDADES, QUIEN_CREA_ORDENES, QUIEN_APRUEBA, VIS_OPCIONES, TIPO_CLIENTE, CLINICA_ESTADO, POR_DECIDIR } from './catalogos';
import { ClinicaEstadoBadge, CanalBadge, ClinicaIcon, Field, money, QueryState, Badge, EstadoCobroBadge, Restringido } from './shared';
import { SeccionNotas, SeccionArchivos } from './Secciones';
import { ClienteFormDialog, CambiarEstadoDialog, ContactoDialog, PortalConfigDialog, VincularDialog, ConfirmarDialog, NotaDialog, useEnvio } from './Dialogos';

// Ficha de clínica (o de la cuenta de un doctor independiente). Todo se lee del servidor; los importes solo llegan con
// permiso de economía.
const FichaClinica = ({ clienteId, onClose, perms, opciones, onOpenPortal, onOpenOrdenes, onOpenProduccion, onNavigateModule, onNavigateTab, onOpenDoctor, onChanged }) => {
  const q = useApiQuery(clienteId ? `/dentistas/clientes/${clienteId}` : null, { keepPrevious: false });
  const [editar, setEditar] = useState(false);
  const [estado, setEstado] = useState(false);
  const [contacto, setContacto] = useState(undefined); // undefined: cerrado · null: nuevo · objeto: editar
  const [portal, setPortal] = useState(false);
  const [vincular, setVincular] = useState(false);
  const [desvincular, setDesvincular] = useState(null);
  const [nota, setNota] = useState(false);
  const [notasVersion, setNotasVersion] = useState(0);
  const envio = useEnvio();
  const refrescar = () => { q.reload(); onChanged?.(); };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/30" onClick={onClose}>
      <div className="flex h-full w-full max-w-lg flex-col border-l bg-card shadow-xl" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="Ficha de clínica">
        <QueryState query={q} loadingLabel="Cargando ficha de la clínica…">
          {(c) => {
            const esClinica = c.tipo === 'clinic';
            const vencido = c.economia.visible && Number(c.economia.vencido) > 0;
            const info = c.estado_info;
            const activos = c.doctores.filter((d) => d.vinculo_activo);
            const responsable = c.contactos.find((x) => x.id === c.portal?.responsable_id);
            return (
              <>
                {/* Cabecera */}
                <div className="flex shrink-0 items-start justify-between gap-3 border-b px-4 py-3">
                  <div className="flex min-w-0 items-start gap-3">
                    <ClinicaIcon size="lg" />
                    <div className="min-w-0">
                      <p className="font-mono text-[10px] text-muted-foreground">{c.codigo || 'Sin código'} · {TIPO_CLIENTE[c.tipo]}</p>
                      <h3 className="mt-0.5 truncate text-sm font-bold tracking-tight">{c.nombre}</h3>
                      <p className="truncate text-[11px] text-muted-foreground">{c.razon_social || 'Sin razón social'}</p>
                      <div className="mt-1.5 flex flex-wrap items-center gap-2">
                        <ClinicaEstadoBadge estado={c.estado} />
                        {!c.activo && <Badge tone="slate">Cuenta desactivada</Badge>}
                        {c.canales.map((ch) => <CanalBadge key={ch} canal={ch} />)}
                      </div>
                    </div>
                  </div>
                  <Button variant="ghost" size="sm" className="h-8 w-8 shrink-0 p-0" onClick={onClose} aria-label="Cerrar ficha"><X className="h-4 w-4" /></Button>
                </div>

                {/* Cuerpo */}
                <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
                  {(['suspendido', 'inactivo'].includes(c.estado) || vencido) && (
                    <div className={cn('mb-4 flex items-start gap-2 rounded-lg border px-3 py-2.5 text-xs', vencido ? 'border-red-200 bg-red-50 text-red-700' : 'border-amber-200 bg-amber-50 text-amber-700')}>
                      <Wallet className="mt-0.5 h-4 w-4 shrink-0" />
                      <div>
                        <p className="font-semibold">{['suspendido', 'inactivo'].includes(c.estado) ? `Cuenta ${CLINICA_ESTADO[c.estado].label.toLowerCase()}` : 'Saldo vencido'}</p>
                        <p className="mt-0.5 opacity-80">
                          {['suspendido', 'inactivo'].includes(c.estado)
                            ? `${info?.descripcion ?? ''}${info?.bloquea_aprobacion ? ' · La configuración vigente bloquea la aprobación de nuevas órdenes.' : ''}`
                            : `Existe saldo vencido de ${money(c.economia.vencido)}. Coordinar cobranza con Finanzas.`}
                        </p>
                      </div>
                    </div>
                  )}

                  <section>
                    <h4 className="text-sm font-semibold">Datos generales</h4>
                    <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3">
                      <Field label="Nombre comercial" value={c.nombre} />
                      <Field label="Razón social" value={c.razon_social} />
                      <Field label="Última orden" value={c.ordenes.ultima} />
                      <Field label="Órdenes activas" value={`${c.ordenes.activas}`} />
                      <Field label="Órdenes (90 días)" value={`${c.ordenes.ultimos_90_dias}`} />
                      <Field label="Órdenes totales" value={`${c.ordenes.total}`} />
                      <Field label="Sede" value={c.site_name} />
                      <Field label="Segmento comercial" value={c.segmento?.name} />
                    </dl>
                  </section>

                  <Separator className="my-4" />

                  <section>
                    <h4 className="text-sm font-semibold">Contacto, dirección y horarios</h4>
                    <div className="mt-3 space-y-2.5 text-[12px]">
                      <p className="flex items-start gap-2"><MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" /> {c.direccion || '—'}{c.zone_code ? ` · zona ${c.zone_code}` : ''}</p>
                      <p className="flex items-start gap-2"><Phone className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" /> {c.telefono || '—'}</p>
                      <p className="flex items-start gap-2"><Mail className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" /> {c.email || '—'}</p>
                      <p className="flex items-start gap-2"><Clock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" /> {c.horario || '—'}</p>
                    </div>
                  </section>

                  <Separator className="my-4" />

                  <section>
                    <div className="flex items-center justify-between">
                      <h4 className="text-sm font-semibold">Contactos</h4>
                      {perms.gestionar && <button type="button" onClick={() => setContacto(null)} className="inline-flex items-center gap-1 text-[11px] text-primary hover:underline"><Plus className="h-3 w-3" /> Agregar contacto</button>}
                    </div>
                    {c.contactos.length === 0 ? (
                      <p className="mt-2 text-[11px] text-muted-foreground">Sin contactos registrados.</p>
                    ) : (
                      <div className="mt-2 divide-y rounded-lg border">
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
                              <p className="text-[11px] text-muted-foreground">{ct.rol || 'Sin rol'}</p>
                              <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-muted-foreground">
                                <span className="inline-flex items-center gap-1"><Phone className="h-3 w-3" /> {ct.telefono || '—'}</span>
                                <span className="inline-flex items-center gap-1"><Mail className="h-3 w-3" /> {ct.email || '—'}</span>
                              </div>
                            </div>
                            {perms.gestionar && (
                              <Button variant="ghost" size="sm" className="h-7 shrink-0 px-2 text-[11px]" onClick={() => setContacto(ct)} aria-label={`Editar contacto ${ct.nombre}`}><Pencil className="h-3 w-3" /></Button>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </section>

                  <Separator className="my-4" />

                  <section>
                    <div className="flex items-center justify-between gap-2">
                      <h4 className="text-sm font-semibold">Doctores asociados</h4>
                      <div className="flex flex-wrap items-center justify-end gap-2">
                        {perms.ordenes && (
                          <button type="button" onClick={() => onOpenOrdenes?.({ clinicaId: c.id })} className="inline-flex items-center gap-1 text-[11px] text-primary hover:underline">Ver en Órdenes <ExternalLink className="h-3 w-3" /></button>
                        )}
                        {perms.produccion && (
                          <button type="button" onClick={() => onOpenProduccion?.({ clinicaId: c.id })} className="inline-flex items-center gap-1 text-[11px] text-primary hover:underline">Ver en Producción <ExternalLink className="h-3 w-3" /></button>
                        )}
                        <button type="button" onClick={() => { onClose(); onNavigateTab?.('doctores'); }} className="inline-flex items-center gap-1 text-[11px] text-muted-foreground hover:underline">Directorio</button>
                      </div>
                    </div>
                    {c.doctores.length === 0 ? (
                      <p className="mt-2 text-[11px] text-muted-foreground">Sin doctores asociados.</p>
                    ) : (
                      <div className="mt-2 divide-y rounded-lg border">
                        {c.doctores.map((d) => (
                          <div key={d.id} className={cn('flex items-center justify-between gap-2 px-3 py-2.5', !d.vinculo_activo && 'opacity-60')}>
                            <button type="button" className="min-w-0 flex-1 text-left" onClick={() => onOpenDoctor?.(d.id)}>
                              <p className="truncate text-[12px] font-medium text-foreground hover:underline">{d.nombre}</p>
                              <p className="text-[11px] text-muted-foreground">{ESPECIALIDADES[d.especialidad] ?? 'Sin especialidad'}{d.vinculo_activo ? '' : ' · vínculo inactivo'}{d.ultima_orden ? ` · última ${d.ultima_orden}` : ''}</p>
                            </button>
                            {perms.ordenes ? (
                              <button type="button" onClick={() => onOpenOrdenes?.({ doctorId: d.id, clinicaId: c.id })} className="shrink-0 text-[11px] font-medium text-primary hover:underline">
                                {d.casos_activos} {d.casos_activos === 1 ? 'caso' : 'casos'}
                              </button>
                            ) : <span className="shrink-0 text-[11px] text-muted-foreground">{d.casos_activos} {d.casos_activos === 1 ? 'caso' : 'casos'}</span>}
                            {perms.gestionar && d.vinculo_activo && (
                              <Button variant="ghost" size="sm" className="h-7 shrink-0 px-1.5 text-[11px] text-red-600" onClick={() => { envio.setError(null); setDesvincular(d); }} aria-label={`Desvincular ${d.nombre}`}><Unlink className="h-3 w-3" /></Button>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                    {perms.gestionar && c.tipo === 'clinic' && (
                      <Button variant="outline" size="sm" className="mt-2 h-7 gap-1 text-[11px]" onClick={() => setVincular(true)}><Plus className="h-3 w-3" /> Asociar doctor</Button>
                    )}
                  </section>

                  {esClinica && (
                    <>
                      <Separator className="my-4" />
                      <section>
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-1.5"><Building2 className="h-3.5 w-3.5 text-sky-600" /><h4 className="text-sm font-semibold">Cuenta matriz</h4></div>
                          <div className="flex items-center gap-2">
                            {perms.gestionar && <button type="button" onClick={() => setPortal(true)} className="inline-flex items-center gap-1 text-[11px] text-primary hover:underline"><ShieldCheck className="h-3 w-3" /> Permisos</button>}
                            <button type="button" onClick={() => onOpenPortal?.(c.id)} className="inline-flex items-center gap-1 text-[11px] text-primary hover:underline">Abrir portal <ExternalLink className="h-3 w-3" /></button>
                          </div>
                        </div>
                        <p className="mt-1 text-[11px] text-muted-foreground">La clínica supervisa las órdenes de sus dentistas con control limitado. Portal disponible solo como vista previa interna del laboratorio.</p>
                        {c.portal ? (
                          <div className="mt-2 rounded-lg border bg-card p-3">
                            <dl className="grid grid-cols-2 gap-x-4 gap-y-2.5">
                              <Field label="Quién crea órdenes" value={QUIEN_CREA_ORDENES[c.portal.quien_crea]} />
                              <Field label="Quién aprueba cargos" value={QUIEN_APRUEBA[c.portal.quien_aprueba]} />
                              <Field label="Visualización" value={c.portal.visibilidad.map((k) => VIS_OPCIONES.find((o) => o.key === k)?.label.split(' (')[0] ?? k).join(', ') || 'Nada'} />
                              <Field label="Responsable financiero" value={responsable?.nombre} />
                            </dl>
                          </div>
                        ) : (
                          <p className="mt-2 text-[11px] text-muted-foreground">Sin configuración de cuenta matriz.</p>
                        )}
                      </section>
                    </>
                  )}

                  <Separator className="my-4" />

                  <section>
                    <div className="flex items-center justify-between">
                      <h4 className="text-sm font-semibold">Estado de cuenta (resumen)</h4>
                      {perms.finanzas && <button type="button" onClick={() => onNavigateModule?.('finanzas')} className="inline-flex items-center gap-1 text-[11px] text-primary hover:underline">Ir a Finanzas <ExternalLink className="h-3 w-3" /></button>}
                    </div>
                    <div className="mt-2 rounded-lg border bg-card p-3">
                      {c.economia.visible ? (
                        <>
                          <div className="flex items-center justify-between">
                            <span className="text-[11px] text-muted-foreground">Saldo por cobrar (CxC)</span>
                            <span className={cn('font-mono text-[13px] font-semibold tabular-nums', vencido ? 'text-red-600' : 'text-foreground')}>{money(c.economia.saldo)}</span>
                          </div>
                          <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-2">
                            <Field label="Vencido" value={money(c.economia.vencido)} />
                            {/* AUD-73: lo por decidir (orden cancelada antes de producción con saldo) sigue en el saldo, pero no es vencido: va aparte. */}
                            {Number(c.economia.por_decidir) > 0 && <Field label={POR_DECIDIR} value={`${money(c.economia.por_decidir)} aparte del vencido`} />}
                            <Field label="Facturado (año)" value={money(c.economia.facturado_anio)} />
                            {/* AUD-37: las canceladas antes de producción quedan fuera del facturado; las canceladas en producción, dentro por su neto. */}
                            <Field label="Canceladas antes de producción (año)" value={`${c.economia.canceladas_anio.ordenes} · ${money(c.economia.canceladas_anio.importe)} fuera del facturado`} />
                            <Field label="Canceladas en producción (año)"
                              value={`${c.economia.canceladas_en_produccion_anio.ordenes} · ${money(c.economia.canceladas_en_produccion_anio.neto)} neto en el facturado`} />
                            <Field label="Límite de crédito" value={c.condiciones.limite_credito ? money(c.condiciones.limite_credito) : 'Sin límite registrado'} />
                            <Field label="Días de crédito" value={c.condiciones.dias_credito ?? 'Valor por defecto'} />
                          </dl>
                          <div className="mt-2 flex items-center gap-2"><EstadoCobroBadge estado={c.economia.estado_cobro} />
                            {c.economia.ultimo_pago && <span className="text-[11px] text-muted-foreground">Último pago {c.economia.ultimo_pago.fecha} · {money(c.economia.ultimo_pago.monto)}</span>}</div>
                        </>
                      ) : (
                        <div className="flex items-center justify-between"><span className="text-[11px] text-muted-foreground">Saldos y facturación</span><Restringido /></div>
                      )}
                      <p className="mt-1.5 text-[11px] text-muted-foreground">Lectura de cuentas por cobrar. Pagos, crédito y conciliación los gobierna Finanzas.</p>
                    </div>
                  </section>

                  <Separator className="my-4" />
                  <SeccionNotas entidad="cliente" entidadId={c.id} nombre={c.nombre} perms={perms} opciones={opciones} version={notasVersion} onChanged={refrescar} />
                  <Separator className="my-4" />
                  <SeccionArchivos entidad="cliente" entidadId={c.id} nombre={c.nombre} perms={perms} opciones={opciones} onChanged={onChanged} />
                </div>

                {/* Pie */}
                <div className="shrink-0 border-t px-4 py-3">
                  <div className="flex flex-wrap items-center gap-2">
                    {esClinica && (
                      <Button size="sm" className="gap-1.5" onClick={() => onOpenPortal?.(c.id)}><LayoutDashboard className="h-3.5 w-3.5" /> Abrir portal de clínica</Button>
                    )}
                    {perms.gestionar && (
                      <>
                        <Button variant="outline" size="sm" className="gap-1.5" onClick={() => setEditar(true)}><Building2 className="h-3.5 w-3.5" /> Editar ficha</Button>
                        <Button variant="outline" size="sm" className="gap-1.5" onClick={() => setEstado(true)}><RefreshCw className="h-3.5 w-3.5" /> Cambiar estado</Button>
                      </>
                    )}
                    {perms.notas && (
                      <Button variant="outline" size="sm" className="gap-1.5" onClick={() => setNota(true)}><StickyNote className="h-3.5 w-3.5" /> Agregar nota</Button>
                    )}
                    {perms.finanzas && (
                      <Button variant="outline" size="sm" className="ml-auto gap-1.5" onClick={() => onNavigateModule?.('finanzas')}><Wallet className="h-3.5 w-3.5" /> Finanzas</Button>
                    )}
                    {!perms.gestionar && (
                      <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground"><Lock className="h-3 w-3" /> Solo lectura</span>
                    )}
                  </div>
                </div>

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
          }}
        </QueryState>
      </div>
    </div>
  );
};

export default FichaClinica;
