import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import {
  Smartphone,
  Wifi,
  Navigation,
  ScanLine,
  Camera,
  AlertTriangle,
  Clock,
  Package,
  Banknote,
  CheckCircle2,
  Undo2,
  Truck,
  Loader2,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetFooter,
} from '@/components/ui/sheet';
import { useApiQuery, useCommand } from '@/lib/useApi';
import { describeError } from '@/lib/api';
import { DotBadge, EntregaBadge, ResguardoAviso, VistaApi, Field, ReglasAviso, EmptyState, FormDialog, Campo, NoDisponible, useLogistica, useAccion, fijarZona } from './shared';
import { RECOLECCION_ESTADOS, RUTA_ESTADOS } from './constantes';

// Vista del mensajero: rutas publicadas o en curso, paradas en orden y recolecciones asignadas. Escanear = cargar los
// bultos (salen del almacén y quedan en custodia del mensajero); confirmar entrega exige quién recibe y, si la
// configuración lo pide, foto o firma adjunta; registra la entrega de las UP (origen Logística) sin duplicarlas.
const Mensajero = () => {
  const { subirArchivo } = useCommand();
  const { opciones, permisos, today } = useLogistica();
  const [staffId, setStaffId] = useState('');
  const [fecha, setFecha] = useState(today ?? '');
  const params = new URLSearchParams({ ...(staffId ? { staff_id: staffId } : {}), ...(fecha ? { fecha } : {}) });
  const query = useApiQuery(`/logistica/mensajero?${params}`);
  const { ejecutar, busy } = useAccion(query.reload);
  const [entrega, setEntrega] = useState(null); // parada
  const [navegar, setNavegar] = useState(null);
  const [incidencia, setIncidencia] = useState(null);
  const [devolver, setDevolver] = useState(null);
  const [recolectar, setRecolectar] = useState(null);
  const [reintentar, setReintentar] = useState(null); // {parada, incidencia}: resolver la incidencia para volver a intentar la entrega
  const [form, setForm] = useState({});
  const [pruebasAbiertas,setPruebasAbiertas]=useState([]);
  const [subiendo, setSubiendo] = useState(false);
  const operar = Boolean(permisos.operar);
  // LOG-03 (P-3): el rol «Mensajero» solo ve su ruta y confirma la entrega con evidencia (obligatoria si la configuración lo exige) o marca «no entregado» (evidencia siempre obligatoria, DV-1201-08) y registra el efectivo que cobra;
  // cargar (escanear), incidencias y recolecciones siguen siendo de quien opera Logística. El servidor vuelve a autorizar todo.
  const propio = Boolean(permisos.mensajero);
  const entregar = operar || propio;
  const tipos = opciones?.incident_types ?? [];

  useEffect(() => { if (query.data?.courier && !staffId) setStaffId(query.data.courier.id); }, [query.data, staffId]);
  useEffect(() => { if (query.data?.fecha && !fecha) setFecha(query.data.fecha); }, [query.data, fecha]);
  useEffect(() => { fijarZona(query.data?.timezone); }, [query.data?.timezone]);
  const exigeEvidencia = Boolean(query.data?.entrega?.exigir_evidencia);
  // Sin entrega parcial permitida (logistica.entrega.permitir_entrega_parcial), todos los bultos van marcados y no se desmarcan:
  // el servidor lo rechazaría con 409 ENTREGA_PARCIAL_NO_PERMITIDA.
  const permiteParcial = query.data?.entrega?.permitir_entrega_parcial === true;
  const paradaVigente = (p) => query.data?.rutas.flatMap((r) => r.paradas).find((x) => x.shipment_id === p?.shipment_id) ?? p;

  const abrirEntrega = (p) => {
    setEntrega(p);
    setPruebasAbiertas([]);
    setForm({ recibe: '', bultos: p.bultos_en_ruta.map((b) => b.id), monto: '', recibo: '', nota: '' });
  };
  const subirEvidencia = async (p, file) => {
    if (!file) return;
    setSubiendo(true);
    try {
      await subirArchivo({ entidad: 'envio', id: p.shipment_id, file, visibilidad: 'interna', categoria: 'evidencia_entrega' });
      toast.success(`Evidencia adjunta a ${p.code}`, { description: file.name });
      await query.reload();
    } catch (e) {
      toast.error(describeError(e));
    } finally {
      setSubiendo(false);
    }
  };
  const confirmarEntrega = async () => {
    const p = paradaVigente(entrega);
    const parcial = form.bultos.length < p.bultos_en_ruta.length;
    const r = await ejecutar(`/logistica/envios/${p.shipment_id}/entrega`, {
      expected_revision: p.revision, received_by: form.recibe.trim(), ...(parcial ? { package_ids: form.bultos } : {}),
      ...(form.nota?.trim() ? { nota: form.nota.trim() } : {}),
      ...(pruebasAbiertas.length ? { motivo_pruebas: form.motivoPruebas?.trim() ?? '' } : {}),
      ...(form.monto?.trim() ? { cobro: { amount: form.monto.trim(), ...(form.recibo?.trim() ? { receipt_reference: form.recibo.trim() } : {}) } } : {}),
    }, {
      success: (x) => `Entrega confirmada · ${p.destino}${x.orders_delivered.length ? ` · ${x.orders_delivered.join(', ')} entregada(s)` : ''}${x.cash_folio ? ` · efectivo ${x.cash_folio} en custodia` : ''}${x.skipped_units.length ? ` · ya entregadas por el tablero: ${x.skipped_units.join(', ')}` : ''}`,
      onError: (error) => {if(error.code==='AVISO_SIN_MOTIVO')setPruebasAbiertas(error.body?.acceptance_errors??[]);},
    });
    if (r) setEntrega(null);
  };

  return (
    <VistaApi query={query} label="Cargando la ruta del mensajero…" restrictedTitle="Vista de mensajero restringida">
      {(d) => {
        const paradaEntrega = entrega ? paradaVigente(entrega) : null;
        return (
          <div className="flex min-h-0 flex-1 flex-col">
            {/* H-114 (restos de la etapa 6): en el teléfono el selector y la fecha bajan a su propia línea (antes se cortaba la
                fecha) y los controles miden 36 px de alto; desde 640 px, como antes. */}
            <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b bg-card px-4 py-2.5 sm:px-5">
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <Smartphone className="h-4 w-4 text-primary" />
                <span className="text-[12px] font-semibold">App mensajero</span>
                {d.solo_propio ? (
                  <span className="text-[12px] text-muted-foreground" data-testid="mensajero-nombre">{d.courier?.name ?? 'Sin personal de mensajería ligado a tu cuenta'}</span>
                ) : (
                  <Select value={staffId || d.courier?.id || ''} onValueChange={setStaffId}>
                    <SelectTrigger aria-label="Mensajero" className="h-9 w-full min-w-0 text-[12px] sm:h-7 sm:w-[220px] sm:text-[11px]" data-testid="mensajero-selector"><SelectValue placeholder="Sin mensajeros" /></SelectTrigger>
                    <SelectContent>{d.couriers.map((m) => <SelectItem key={m.id} value={m.id}>{m.name}</SelectItem>)}</SelectContent>
                  </Select>
                )}
                <Input type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} className="h-9 w-full min-w-0 text-[12px] sm:h-7 sm:w-[140px] sm:text-[11px]" aria-label="Fecha del reparto" />
              </div>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[10px] font-medium text-emerald-700"
                title="El modo sin conexión (cola de sincronización) no existe en este entorno: cada acción requiere conexión con el servidor.">
                <Wifi className="h-3 w-3" /> En línea · sin modo offline
              </span>
            </div>

            <ReglasAviso reglas={['Navegación mínima por parada', exigeEvidencia ? 'Evidencia (foto o firma) obligatoria al entregar' : 'Evidencia recomendada al entregar', 'Cobro en custodia no es conciliación']} />

            <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-6">
              {d.rutas.length === 0 && d.recolecciones.length === 0 && (
                <EmptyState icon={Truck} title="Sin rutas ni recolecciones" description={`${d.courier?.name ?? 'El mensajero'} no tiene rutas publicadas ni recolecciones el ${d.fecha}.`} />
              )}
              {d.rutas.map((ruta) => (
                <div key={ruta.id} className="mx-auto mb-5 max-w-md">
                  <div className="rounded-xl border bg-card p-3.5">
                    <div className="flex items-center justify-between">
                      <div>
                        <p className="font-mono text-[13px] font-bold text-foreground">Ruta {ruta.code}</p>
                        <p className="text-[11px] text-muted-foreground">{ruta.site_name ?? 'Sin sede'} · {ruta.zone_code ? `zona ${ruta.zone_code}` : 'sin zona'} · {RUTA_ESTADOS[ruta.status]?.label ?? ruta.status}</p>
                      </div>
                      <span className="font-mono text-[11px] text-muted-foreground">{ruta.paradas.filter((p) => p.estado === 'entregado').length}/{ruta.paradas.length} paradas</span>
                    </div>
                  </div>
                  <div className="mt-3 space-y-2.5">
                    {ruta.paradas.map((p, idx) => {
                      const enCurso = ['en_ruta', 'parcial', 'incidencia'].includes(p.estado);
                      return (
                        <div key={p.shipment_id} className="rounded-xl border bg-card p-3.5" data-testid={`parada-${p.code}`}>
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <span className="flex h-6 w-6 items-center justify-center rounded-full bg-primary text-[10px] font-bold text-primary-foreground">{idx + 1}</span>
                              <span className="font-mono text-[11px] font-semibold text-foreground">{p.code}</span>
                            </div>
                            <EntregaBadge estado={p.estado} />
                          </div>
                          <p className="mt-2 truncate text-[13px] font-medium text-foreground">{p.destino}</p>
                          <ResguardoAviso resguardo={p.resguardo} className="mt-1" />
                          <p className="mt-0.5 truncate text-[11px] text-muted-foreground">{p.direccion ?? 'Sin dirección registrada'}</p>
                          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-muted-foreground">
                            <span className="inline-flex items-center gap-1"><Clock className="h-3 w-3" /> {p.ventana ?? 'sin ventana'}</span>
                            <span className="inline-flex items-center gap-1"><Package className="h-3 w-3" /> {p.bultos} bultos{p.bultos_entregados ? ` · ${p.bultos_entregados} entregados` : ''}</span>
                            <span className="font-mono">{p.folios.join(', ')}</span>
                            {p.cobro && <span className="inline-flex items-center gap-1 text-amber-700"><Banknote className="h-3 w-3" /> Cobro en entrega</span>}
                          </div>
                          {p.incidencias.length > 0 && (
                            <div className="mt-2 space-y-1">
                              {p.incidencias.map((inc) => (
                                <div key={inc.id} className="flex items-center justify-between gap-2 rounded-md border border-red-200 bg-red-50 px-2 py-1 text-[10px] text-red-700">
                                  <span className="flex min-w-0 items-center gap-1.5 break-words"><AlertTriangle className="h-3 w-3 shrink-0" /> {inc.code} · {inc.type_label}: {inc.description}</span>
                                  {inc.stage === 'entrega' && operar && (
                                    <Button variant="ghost" size="sm" className="h-8 shrink-0 px-2 text-[11px] text-red-700 hover:bg-red-100 sm:h-6 sm:text-[10px]"
                                      data-testid={`reintentar-${inc.code}`} onClick={() => { setReintentar({ parada: p, incidencia: inc }); setForm({ nota: '' }); }}>
                                      Reintentar
                                    </Button>
                                  )}
                                </div>
                              ))}
                            </div>
                          )}
                          {p.evidencias_sin_usar > 0 && (
                            <div className="mt-2 flex flex-wrap gap-1">
                              <span className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 text-[10px] text-emerald-700">
                                <Camera className="h-3 w-3" /> {p.evidencias_sin_usar} foto(s) sin usar
                              </span>
                            </div>
                          )}
                          {/* Cargar, entregar (total o parcial), incidencia y devolución exigen logistica.operar: sin el permiso
                              solo queda «Navegar» (consulta). El servidor vuelve a autorizar cada comando (403). */}
                          {p.material_pendiente && (
                            <p className="mt-2 text-[11px] text-amber-700" data-testid={`material-pendiente-${p.code}`}>Falta registrar el material del dentista (en Despacho).</p>
                          )}
                          <div className="mt-3 flex flex-wrap gap-2">
                            {operar && (
                              <Button variant="outline" size="sm" className="h-9 gap-1.5 sm:h-7 bg-card" data-testid={`escanear-${p.code}`}
                                disabled={p.estado !== 'pendiente' || busy || ruta.status === 'cerrada' || p.material_pendiente}
                                onClick={() => ejecutar(`/logistica/envios/${p.shipment_id}/carga`, { expected_revision: p.revision },
                                  { success: (x) => `${x.packages.length} bulto(s) cargados · ${x.dispatch_code}` })}>
                                <ScanLine className="h-3.5 w-3.5" /> Escanear
                              </Button>
                            )}
                            <Button variant="outline" size="sm" className="h-9 gap-1.5 sm:h-7 bg-card" onClick={() => setNavegar(p)}>
                              <Navigation className="h-3.5 w-3.5" /> Navegar
                            </Button>
                            {entregar && (
                              <>
                                <Button size="sm" className="h-9 gap-1.5 sm:h-7" disabled={!enCurso || p.material_pendiente} onClick={() => abrirEntrega(p)} data-testid={`entregar-${p.code}`}>
                                  <CheckCircle2 className="h-3.5 w-3.5" /> Confirmar entrega
                                </Button>
                                {operar && (
                                  <Button variant="outline" size="sm" className="h-9 gap-1.5 sm:h-7 bg-card text-red-700 hover:bg-red-50" disabled={!['en_ruta', 'parcial'].includes(p.estado)}
                                    onClick={() => { setIncidencia(p); setForm({ tipo: tipos[0]?.code, detalle: '' }); }}>
                                    <AlertTriangle className="h-3.5 w-3.5" /> Incidencia
                                  </Button>
                                )}
                                <Button variant="outline" size="sm" className="h-9 gap-1.5 sm:h-7 bg-card" disabled={!enCurso} onClick={() => { setDevolver(p); setForm({ motivo: '' }); }} data-testid={`devolver-${p.code}`}>
                                  <Undo2 className="h-3.5 w-3.5" /> {operar ? 'Devolver' : 'No entregado'}
                                </Button>
                              </>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}

              {d.recolecciones.length > 0 && (
                <div className="mx-auto max-w-md">
                  <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Recolecciones asignadas</p>
                  <div className="space-y-2">
                    {d.recolecciones.map((rc) => (
                      <div key={rc.id} className="rounded-xl border bg-card p-3" data-testid={`recoleccion-${rc.code}`}>
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-[11px] font-semibold">{rc.code}</span>
                          <DotBadge tone={RECOLECCION_ESTADOS[rc.status]?.tone}>{RECOLECCION_ESTADOS[rc.status]?.label}</DotBadge>
                        </div>
                        <p className="mt-1 text-[12px] font-medium">{rc.origin_name}</p>
                        <p className="text-[11px] text-muted-foreground">{rc.address ?? 'Sin dirección'} · {rc.window_start ? `${rc.window_start}–${rc.window_end}` : 'sin ventana'} · {rc.expected_cases ?? '—'} caso(s)</p>
                        <div className="mt-2 flex gap-2">
                          <Button size="sm" variant="outline" className="h-9 bg-card text-[12px] sm:h-7 sm:text-[11px]" disabled={rc.status !== 'programada' || !operar || busy}
                            onClick={() => ejecutar(`/logistica/recolecciones/${rc.id}/estado`, { expected_revision: rc.revision, status: 'en_ruta' }, { success: `${rc.code} en ruta` })}>
                            Salir a recolectar
                          </Button>
                          <Button size="sm" className="h-9 text-[12px] sm:h-7 sm:text-[11px]" disabled={rc.status !== 'en_ruta' || !operar}
                            onClick={() => { setRecolectar(rc); setForm({ casos: String(rc.expected_cases ?? '') }); }}>
                            Recolectada
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Navegar: solo dirección y ventana (sin mapas en este entorno) */}
            <Sheet open={!!navegar} onOpenChange={(o) => !o && setNavegar(null)}>
              <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-sm">
                {navegar && (
                  <>
                    <SheetHeader>
                      <SheetTitle className="font-mono text-base">{navegar.code}</SheetTitle>
                      <SheetDescription className="text-xs">{navegar.destino}</SheetDescription>
                    </SheetHeader>
                    <div className="grid gap-3 px-4 py-4">
                      <div className="flex items-center gap-2 rounded-lg border bg-muted/30 px-3 py-2.5 text-[12px] text-foreground">
                        <Navigation className="h-4 w-4 text-primary" />{navegar.direccion ?? 'Sin dirección registrada'}
                      </div>
                      <NoDisponible>Mapas, navegación GPS y rastreo: no disponibles en este entorno</NoDisponible>
                      <dl className="grid grid-cols-2 gap-3 rounded-lg border bg-card p-3">
                        <Field label="Ventana" value={navegar.ventana ?? 'Sin ventana'} />
                        <Field label="Bultos" value={`${navegar.bultos}`} />
                        <Field label="Cobro" value={navegar.cobro ? 'Cobro en entrega' : 'Sin cobro'} />
                        <Field label="Estado" value={<EntregaBadge estado={navegar.estado} />} />
                      </dl>
                    </div>
                  </>
                )}
              </SheetContent>
            </Sheet>

            {/* Confirmar entrega */}
            <Sheet open={!!entrega} onOpenChange={(o) => !o && setEntrega(null)}>
              <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-sm">
                {paradaEntrega && (
                  <>
                    <SheetHeader>
                      <SheetTitle className="text-base">Confirmar entrega</SheetTitle>
                      <SheetDescription className="text-xs">{paradaEntrega.code} · {paradaEntrega.destino}</SheetDescription>
                    </SheetHeader>
                    <div className="grid gap-3 px-4 py-4">
                      <Campo label="Quién recibe (nombre)" htmlFor="recibe">
                        <Input id="recibe" value={form.recibe ?? ''} onChange={(e) => setForm((f) => ({ ...f, recibe: e.target.value }))} className="h-9 text-xs" data-testid="entrega-recibe" />
                      </Campo>
                      <Campo label={`Evidencia: foto o firma (imagen)${exigeEvidencia ? ' · obligatoria' : ''}`}
                        hint={`${paradaEntrega.evidencias_sin_usar} foto(s) nueva(s) sin usar; cada marca de la parada necesita la suya. PNG, JPG o WEBP; se guarda en el servidor y se lee con permiso.`}>
                        <Input type="file" accept="image/png,image/jpeg,image/webp" disabled={subiendo || !entregar} data-testid="entrega-evidencia"
                          onChange={(e) => { subirEvidencia(paradaEntrega, e.target.files?.[0]); e.target.value = ''; }} className="h-9 text-xs" />
                        {subiendo && <span className="inline-flex items-center gap-1 text-[10px] text-muted-foreground"><Loader2 className="h-3 w-3 animate-spin" /> Subiendo…</span>}
                      </Campo>
                      <Campo label="Bultos entregados" hint={permiteParcial ? 'Desmarca los que no se entregan (entrega parcial).'
                        : 'La configuración exige entregar todos los bultos: la entrega parcial no está permitida.'}>
                        <div className="space-y-1 rounded-md border p-2">
                          {paradaEntrega.bultos_en_ruta.map((b) => (
                            <label key={b.id} className="flex items-center gap-2 text-[12px]">
                              <Checkbox checked={form.bultos?.includes(b.id)} data-testid={`entrega-bulto-${b.code}`} disabled={!permiteParcial}
                                onCheckedChange={(v) => setForm((f) => ({ ...f, bultos: v ? [...f.bultos, b.id] : f.bultos.filter((x) => x !== b.id) }))} />
                              <span className="font-mono">{b.code}</span>
                            </label>
                          ))}
                        </div>
                      </Campo>
                      {permisos.caja || propio ? (
                        <div className="grid grid-cols-2 gap-3">
                          <Campo label="Efectivo recibido (MXN)" hint={propio && !operar ? 'Queda pendiente hasta que Caja lo recibe; no es un pago.' : 'Queda en custodia del mensajero; no es un pago.'}>
                            <Input value={form.monto ?? ''} onChange={(e) => setForm((f) => ({ ...f, monto: e.target.value }))} placeholder="0.00" inputMode="decimal" className="h-9 text-xs" data-testid="entrega-monto" />
                          </Campo>
                          <Campo label="Recibo entregado (ref.)"><Input value={form.recibo ?? ''} onChange={(e) => setForm((f) => ({ ...f, recibo: e.target.value }))} className="h-9 text-xs" /></Campo>
                        </div>
                      ) : (
                        paradaEntrega.cobro && <p className="text-[11px] text-amber-700">Cobro en entrega: el registro del efectivo requiere permiso de caja.</p>
                      )}
                      <Campo label="Nota"><Textarea value={form.nota ?? ''} onChange={(e) => setForm((f) => ({ ...f, nota: e.target.value }))} className="min-h-[50px] text-xs" /></Campo>
                      {pruebasAbiertas.length>0&&<section role="alert" className="rounded border border-amber-400 bg-amber-50 p-3 text-xs text-amber-950">
                        <p>Hay pruebas abiertas en los trabajos de esta entrega. Revisa cada una y confirma con un motivo para continuar:</p>
                        <ul className="mt-2 list-disc pl-5">{pruebasAbiertas.map((p,i)=><li key={i}>{p.message}</li>)}</ul>
                        <Campo label="Motivo de entrega con pruebas abiertas"><Textarea value={form.motivoPruebas??''} onChange={(e)=>setForm(f=>({...f,motivoPruebas:e.target.value}))} className="mt-2 min-h-[70px] text-xs" /><small>{Array.from(form.motivoPruebas??'').length} / 500 caracteres</small></Campo>
                      </section>}
                    </div>
                    <SheetFooter className="px-4 pb-6">
                      <Button className="gap-1.5" onClick={confirmarEntrega} data-testid="entrega-confirmar"
                        disabled={busy || !form.recibe?.trim() || !form.bultos?.length || (exigeEvidencia && !paradaEntrega.evidencias_sin_usar) || (pruebasAbiertas.length>0&&(!form.motivoPruebas?.trim()||Array.from(form.motivoPruebas.trim()).length>500))}>
                        <CheckCircle2 className="h-4 w-4" /> Confirmar entrega
                      </Button>
                    </SheetFooter>
                  </>
                )}
              </SheetContent>
            </Sheet>

            <FormDialog open={!!incidencia} onOpenChange={(o) => !o && setIncidencia(null)} title="Registrar incidencia" busy={busy} destructive submitLabel="Registrar incidencia"
              description={incidencia ? `${incidencia.code} · ${incidencia.destino}. La parada queda en «Resolver» hasta reintentar o devolver.` : ''} disabled={!form.detalle?.trim() || !form.tipo}
              onSubmit={async () => {
                const p = paradaVigente(incidencia);
                const r = await ejecutar('/logistica/incidencias', { stage: 'entrega', shipment_id: p.shipment_id, expected_revision: p.revision, type_code: form.tipo,
                  description: form.detalle.trim() }, { success: (x) => `${x.incident_code} registrada` });
                if (r) setIncidencia(null);
              }}>
              <Campo label="Tipo de incidencia">
                <Select value={form.tipo} onValueChange={(tipo) => setForm((f) => ({ ...f, tipo }))}>
                  <SelectTrigger className="h-9 text-xs"><SelectValue /></SelectTrigger>
                  <SelectContent>{tipos.map((t) => <SelectItem key={t.code} value={t.code}>{t.label}</SelectItem>)}</SelectContent>
                </Select>
              </Campo>
              <Campo label="Detalle"><Textarea value={form.detalle ?? ''} onChange={(e) => setForm((f) => ({ ...f, detalle: e.target.value }))} className="min-h-[60px] text-xs" /></Campo>
            </FormDialog>

            <FormDialog open={!!devolver} onOpenChange={(o) => !o && setDevolver(null)} title={`Devolver ${devolver?.code ?? ''} al laboratorio`} busy={busy} destructive submitLabel="Registrar devolución"
              description="Los bultos no entregados regresan al laboratorio (pendientes de ubicar) y pasan siempre a revisión de Calidad, sin stock falso ni movimiento de Inventarios." disabled={!form.motivo?.trim() || !paradaVigente(devolver)?.evidencias_sin_usar}
              onSubmit={async () => {
                const p = paradaVigente(devolver);
                const r = await ejecutar(`/logistica/envios/${p.shipment_id}/devolucion`, { expected_revision: p.revision, motivo: form.motivo.trim() },
                  { success: (x) => `Devolución registrada · ${x.returned.join(', ')}` });
                if (r) setDevolver(null);
              }}>
              <Campo label="Motivo (obligatorio)"><Textarea value={form.motivo ?? ''} onChange={(e) => setForm((f) => ({ ...f, motivo: e.target.value }))} className="min-h-[60px] text-xs" /></Campo>
              {devolver && (
                <Campo label="Evidencia: foto · obligatoria" hint={`${paradaVigente(devolver).evidencias_sin_usar} foto(s) nueva(s) sin usar; cada marca de la parada necesita la suya. PNG, JPG o WEBP.`}>
                  <Input type="file" accept="image/png,image/jpeg,image/webp" disabled={subiendo} data-testid="devolucion-evidencia"
                    onChange={(e) => { subirEvidencia(paradaVigente(devolver), e.target.files?.[0]); e.target.value = ''; }} className="h-9 text-xs" />
                  {subiendo && <span className="inline-flex items-center gap-1 text-[10px] text-muted-foreground"><Loader2 className="h-3 w-3 animate-spin" /> Subiendo…</span>}
                </Campo>
              )}
            </FormDialog>

            <FormDialog open={!!reintentar} onOpenChange={(o) => !o && setReintentar(null)} title={`Reintentar entrega · ${reintentar?.parada?.code ?? ''}`} busy={busy}
              submitLabel="Resolver y reintentar" description={reintentar ? `${reintentar.incidencia.code}: ${reintentar.incidencia.description}. Los bultos siguen con el mensajero; la parada vuelve a «en ruta».` : ''}
              disabled={!form.nota?.trim()}
              onSubmit={async () => {
                const r = await ejecutar(`/logistica/incidencias/${reintentar.incidencia.id}/resolucion`, { expected_revision: reintentar.incidencia.revision, resolution: form.nota.trim() },
                  { success: `${reintentar.incidencia.code} resuelta · ${reintentar.parada.code} en ruta` });
                if (r) setReintentar(null);
              }}>
              <Campo label="Cómo se resuelve (obligatorio)"><Textarea value={form.nota ?? ''} onChange={(e) => setForm((f) => ({ ...f, nota: e.target.value }))} className="min-h-[60px] text-xs" /></Campo>
            </FormDialog>

            <FormDialog open={!!recolectar} onOpenChange={(o) => !o && setRecolectar(null)} title={`Recolectada · ${recolectar?.code ?? ''}`} busy={busy}
              disabled={form.casos === '' || form.casos === undefined}
              onSubmit={async () => {
                const r = await ejecutar(`/logistica/recolecciones/${recolectar.id}/estado`, { expected_revision: recolectar.revision, status: 'recolectada', cases: Number(form.casos) },
                  { success: `${recolectar.code} recolectada` });
                if (r) setRecolectar(null);
              }}>
              <Campo label="Casos recogidos"><Input type="number" min="0" max="500" value={form.casos ?? ''} onChange={(e) => setForm((f) => ({ ...f, casos: e.target.value }))} className="h-9 text-xs" /></Campo>
            </FormDialog>
          </div>
        );
      }}
    </VistaApi>
  );
};

export default Mensajero;
