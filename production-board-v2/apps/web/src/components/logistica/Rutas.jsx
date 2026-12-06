import { SEDES_ACTIVAS } from '@/lib/sedes';
import { useEffect, useMemo, useState } from 'react';
import {
  Route as RouteIcon,
  MapPin,
  Package,
  Clock,
  Banknote,
  Search,
  RotateCcw,
  Plus,
  ArrowUp,
  ArrowDown,
  Send,
  Users,
  Ban,
  CheckCircle2,
  CalendarDays,
  Pencil,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useApiQuery } from '@/lib/useApi';
import { useConfirmar } from '@/components/ui/confirmar';
import { useEntorno } from '@/lib/session';
import { cn } from '@/lib/utils';
import { DotBadge, VistaApi, FormDialog, Campo, EmptyState, useLogistica, useAccion } from './shared';
import { RUTA_ESTADOS } from './constantes';
import { textoTrabajosEnviado } from '../../../../../shared/captura-textos-elementos.mjs';

import { fecha as fechaLab } from '@/lib/fechas';
const SOL_ESTADO = {
  pendiente: { label: 'Sin ruta', tone: 'amber' },
  asignada: { label: 'Asignada (borrador)', tone: 'sky' },
  publicada: { label: 'Publicada', tone: 'emerald' },
};

// Capacidad de una ruta nueva: la propone la configuración logistica.despacho del laboratorio. Rotularla «(ejemplo)» solo
// vale en desarrollo, con la semilla (R11 de la revisión de la etapa 3).
export function CampoCapacidad({ value, onChange }) {
  const entorno = useEntorno();
  return (
    <Campo label="Capacidad (bultos)" hint={`Valor por defecto del laboratorio${entorno === 'desarrollo' ? ' (ejemplo)' : ''}.`}>
      <Input type="number" min="1" max="500" value={value ?? ''} onChange={(e) => onChange(e.target.value)} className="h-9 text-xs" />
    </Campo>
  );
}

// Rutas: rutas por fecha con mensajero (personal con rol «mensajero»), capacidad en bultos (configuración
// logistica.despacho), secuencia de paradas y publicación al mensajero. El servidor valida que el envío esté listo, la
// fecha de ventana y la capacidad.
const Rutas = () => {
  const { opciones, permisos, today, navegar } = useLogistica();
  const [fecha, setFecha] = useState(today ?? '');
  const query = useApiQuery(`/logistica/rutas${fecha ? `?fecha=${fecha}` : ''}`);
  const { ejecutar, busy } = useAccion(query.reload);
  // H-116: publicar y cerrar una ruta piden confirmación (no se deshacen); el servidor vuelve a revisar sus condiciones.
  const { pedir, confirmacion } = useConfirmar();
  const [search, setSearch] = useState('');
  const [selRuta, setSelRuta] = useState(null);
  const [dialog, setDialog] = useState(null);
  const [form, setForm] = useState({});
  const operar = Boolean(permisos.operar);
  const despacho = opciones?.settings?.['logistica.despacho'];
  const hayFiltros = Boolean(search);
  const [manFecha, setManFecha] = useState('');
  const [manCliente, setManCliente] = useState('');

  const rutas = useMemo(() => query.data?.rutas ?? [], [query.data]);
  useEffect(() => {
    if (!rutas.length) { setSelRuta(null); return; }
    if (!rutas.some((r) => r.id === selRuta)) setSelRuta(rutas[0].id);
  }, [rutas, selRuta]);
  const rutaSel = rutas.find((r) => r.id === selRuta) ?? null;
  const asignables = rutas.filter((r) => ['borrador', 'publicada'].includes(r.status) && r.route_date === (query.data?.fecha ?? fecha));

  const todas = useMemo(() => query.data?.solicitudes ?? [], [query.data]);
  const solicitudes = useMemo(() => {
    const q = search.trim().toLowerCase();
    const all = todas;
    if (!q) return all;
    return all.filter((s) => [s.code, s.destino, ...(SEDES_ACTIVAS ? [s.sede] : []), s.route_code, ...(s.folios ?? [])].join(' ').toLowerCase().includes(q));
  }, [todas, search]);

  const abrir = (tipo, f = {}) => { setDialog(tipo); setForm(f); };
  const cerrar = (r) => { if (r) { setDialog(null); setForm({}); } };

  // Secuencia completa de paradas (el servidor exige exactamente las de la ruta) con la parada movida una posición.
  const mover = (idx, dir) => {
    const seq = rutaSel.paradas.map((p) => p.shipment_id);
    const j = idx + dir;
    if (j < 0 || j >= seq.length) return;
    [seq[idx], seq[j]] = [seq[j], seq[idx]];
    ejecutar(`/logistica/rutas/${rutaSel.id}/secuencia`, { expected_revision: rutaSel.revision, shipment_ids: seq },
      { success: `${rutaSel.paradas[idx].code} pasa a la parada ${j + 1} de ${rutaSel.code}` });
  };

  return (
    <>
    <VistaApi query={query} label="Cargando rutas…" restrictedTitle="Rutas restringidas">
      {(d) => (
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2 border-b bg-card px-4 py-2.5 sm:px-5">
            <h2 className="mr-2 text-sm font-semibold">Rutas</h2>
            <label className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
              <CalendarDays className="h-3.5 w-3.5" /> Fecha:
              <Input type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} className="h-8 w-[150px] text-xs" aria-label="Fecha de las rutas" data-testid="despacho-fecha" />
            </label>
            <div className="relative min-w-0 flex-1 basis-full sm:min-w-[200px] sm:basis-auto">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar envío, clínica, folio o ruta…" aria-label="Buscar envíos por asignar" className="h-8 pl-8 text-xs" />
            </div>
            {hayFiltros && (
              <Button variant="ghost" size="sm" className="h-8 gap-1.5 px-2 text-xs text-muted-foreground" onClick={() => setSearch('')}><RotateCcw className="h-3 w-3" /> Quitar filtros</Button>
            )}
            <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
              Manifiesto:
              <Input type="date" value={manFecha || fecha} onChange={(e) => setManFecha(e.target.value)} className="h-8 w-[150px] text-xs" aria-label="Fecha del manifiesto" data-testid="manifiesto-fecha" />
              <Select value={manCliente || 'todas'} onValueChange={(v) => setManCliente(v === 'todas' ? '' : v)}>
                <SelectTrigger aria-label="Clínica del manifiesto" className="h-8 w-[160px] max-w-full text-xs" data-testid="manifiesto-clinica"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="todas">Todas las clínicas</SelectItem>
                  {(opciones?.customers ?? []).map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}
                </SelectContent>
              </Select>
              <Button asChild variant="outline" size="sm" className="h-9 text-xs">
                <a data-testid="manifiesto-descarga" href={`/api/v1/logistica/manifiesto?formato=csv&fecha=${manFecha || fecha}${manCliente ? `&cliente=${manCliente}` : ''}`}>Descargar manifiesto</a>
              </Button>
            </div>
          </div>

          <div className="grid min-h-0 min-w-0 flex-1 grid-cols-1 lg:grid-cols-2">
            <div className="min-h-0 min-w-0 overflow-y-auto border-b px-4 py-4 sm:px-5 lg:border-b-0 lg:border-r">
              <h2 className="flex items-center gap-2 text-sm font-semibold"><MapPin className="h-4 w-4 text-primary" /> Envíos por asignar</h2>
              <p className="mt-1 text-[11px] text-muted-foreground">Mostrando {solicitudes.length} de {todas.length}</p>
              {solicitudes.length === 0 && <p className="mt-3 text-xs text-muted-foreground">{todas.length ? 'Ningún envío coincide con la búsqueda.' : 'No hay envíos por asignar.'}</p>}
              <div className="mt-3 space-y-2">
                {solicitudes.map((s) => {
                  const meta = SOL_ESTADO[s.estado];
                  const listo = s.faltantes.length === 0 || (s.faltantes.length === 1 && s.faltantes[0] === 'ubicación en almacén' && !despacho?.exigir_ubicacion_antes_de_ruta);
                  return (
                    <div key={s.shipment_id} className="rounded-lg border bg-card p-3" data-testid={`solicitud-${s.code}`}>
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-[11px] font-semibold text-foreground">{s.code}</span>
                        <DotBadge tone={meta.tone}>{meta.label}{s.route_code ? ` · ${s.route_code}` : ''}</DotBadge>
                      </div>
                      <p className="mt-1 truncate text-[12px] text-foreground">{s.destino}</p>
                      <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-muted-foreground">
                        <span className="inline-flex items-center gap-1"><Package className="h-3 w-3" /> {s.bultos} bulto(s)</span>
                        <span className="inline-flex items-center gap-1"><Clock className="h-3 w-3" /> {s.ventana ? `${fechaLab(s.window_date, { tabla: true })} ${s.ventana}` : 'sin ventana'}</span>
                        <span className="font-mono">{(s.folios ?? []).join(', ')}</span>
                        {s.cobro && <span className="inline-flex items-center gap-1 text-amber-700"><Banknote className="h-3 w-3" /> Cobro en entrega</span>}
                      </div>
                      {listo ? <p className="mt-1.5 text-[11px] text-emerald-700">Listo para ruta</p> : <p className="mt-1.5 text-[11px] text-amber-700">No listo: falta {s.faltantes.join(', ')}</p>}
                      {(s.material ?? []).some((o) => o.material_regreso.length > 0) && (
                        <div className="mt-2 rounded-md border border-amber-200 bg-amber-50/50 p-2" data-testid={`material-${s.code}`}>
                          <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Material que dejó el dentista</p>
                          {s.material_pendiente && <p className="mt-1 text-[11px] font-medium text-amber-700" data-testid={`material-aviso-${s.code}`}>Falta registrar el material del dentista</p>}
                          {s.material.filter((o) => o.material_regreso.length > 0).map((o) => (
                            <div key={o.order_id} className="mt-1.5">
                              <p className="font-mono text-[10px] text-muted-foreground">{o.folio}</p>
                              {o.material_regreso.map((pz) => (
                                <div key={pz.item_no} className="mt-1 flex flex-wrap items-center gap-1.5">
                                  <span className="min-w-0 flex-1 text-[11px]">{pz.other_text ? `${pz.label} (${pz.other_text})` : pz.label}{textoTrabajosEnviado(pz.trabajos)}</span>
                                  {pz.outcome ? (
                                    <>
                                      <DotBadge tone={pz.outcome === 'regresa' ? 'sky' : 'emerald'}>{pz.outcome === 'regresa' ? 'Se regresa' : 'Va en el trabajo'}</DotBadge>
                                      {pz.corregido && <span className="text-[10px] italic text-muted-foreground" data-testid={`material-corregido-${s.code}-${o.folio}-${pz.item_no}`}>corregido</span>}
                                      {pz.shipment_id === s.shipment_id && (
                                        <Button size="sm" variant="ghost" className="h-9 px-2 text-[11px] sm:h-7" disabled={!operar || busy}
                                          data-testid={`material-corregir-${s.code}-${o.folio}-${pz.item_no}`}
                                          onClick={() => abrir('corregir', { shipment_id: s.shipment_id, order_id: o.order_id, item_no: pz.item_no, label: pz.label, actual: pz.outcome })}>
                                          Corregir
                                        </Button>
                                      )}
                                    </>
                                  ) : (
                                    ['regresa', 'va_en_trabajo'].map((outcome) => (
                                      <Button key={outcome} size="sm" variant="outline" className="h-9 bg-card px-2 text-[11px] sm:h-7" disabled={!operar || busy}
                                        data-testid={`material-${outcome}-${s.code}-${o.folio}-${pz.item_no}`}
                                        onClick={() => ejecutar(`/logistica/envios/${s.shipment_id}/material-regreso`,
                                          { expected_revision: s.revision, items: [{ order_id: o.order_id, item_no: pz.item_no, outcome }] },
                                          { success: `${pz.label}: ${outcome === 'regresa' ? 'se regresa' : 'va en el trabajo'}` })}>
                                        {outcome === 'regresa' ? 'Se regresa' : 'Va en el trabajo'}
                                      </Button>
                                    ))
                                  )}
                                </div>
                              ))}
                            </div>
                          ))}
                        </div>
                      )}
                      <div className="mt-2.5 flex min-w-0 items-center gap-2">
                        <span className="shrink-0 text-[11px] text-muted-foreground">Asignar a ruta:</span>
                        <Select value={s.route_id ?? 'none'} disabled={!operar || busy || (!listo && !s.route_id)}
                          onValueChange={(v) => ejecutar(`/logistica/envios/${s.shipment_id}/ruta`, { expected_revision: s.revision, route_id: v === 'none' ? null : v },
                            { success: (x) => (x.route_code ? `${s.code} → ${x.route_code}${x.capacity_warning ? ' (capacidad excedida)' : ''}` : `${s.code} sin ruta`) })}>
                          <SelectTrigger aria-label={`Ruta de ${s.code}`} className="h-9 min-w-0 flex-1 text-[12px] sm:h-7 sm:text-[11px]" data-testid={`asignar-${s.code}`}><SelectValue /></SelectTrigger>
                          <SelectContent>
                            <SelectItem value="none">Sin asignar</SelectItem>
                            {asignables.map((r) => <SelectItem key={r.id} value={r.id}>{r.code} · {r.courier_name} ({r.carga_bultos}/{r.capacity_bultos})</SelectItem>)}
                            {s.route_id && !asignables.some((r) => r.id === s.route_id) && <SelectItem value={s.route_id}>{s.route_code}</SelectItem>}
                          </SelectContent>
                        </Select>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="flex min-h-0 min-w-0 flex-col">
              <div className="flex shrink-0 flex-wrap items-center gap-2 border-b bg-muted/20 px-4 py-2.5 sm:px-5">
                <RouteIcon className="h-4 w-4 text-primary" />
                <span className="text-[12px] font-semibold">Rutas del {fechaLab(d.fecha)}</span>
                <Select value={selRuta ?? ''} onValueChange={setSelRuta} disabled={!rutas.length}>
                  <SelectTrigger aria-label="Ruta seleccionada" className="h-9 w-full min-w-0 text-[12px] sm:h-7 sm:w-[180px] sm:text-[11px]" data-testid="ruta-selector"><SelectValue placeholder="Sin rutas" /></SelectTrigger>
                  <SelectContent>{rutas.map((r) => <SelectItem key={r.id} value={r.id}>{r.code} · {RUTA_ESTADOS[r.status]?.label}</SelectItem>)}</SelectContent>
                </Select>
                <Button size="sm" variant="outline" className="ml-auto h-9 gap-1 bg-card text-[12px]" disabled={!operar} data-testid="nueva-ruta"
                  onClick={() => abrir('nueva', { courier: opciones?.my_courier_id ?? opciones?.couriers?.[0]?.id ?? '', zona: 'ninguna', capacidad: String(despacho?.capacidad_bultos_ruta ?? ''), inicio: '', fin: '', notas: '' })}>
                  <Plus className="h-3 w-3" /> Nueva ruta
                </Button>
              </div>

              {!rutaSel ? (
                <EmptyState icon={RouteIcon} title="Sin rutas para esta fecha" description="Crea una ruta con su mensajero y asigna envíos listos." />
              ) : (
                <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-5">
                  <div className="rounded-xl border bg-card p-3.5" data-testid={`ruta-${rutaSel.code}`}>
                    <div className="flex items-center justify-between">
                      <div>
                        <p className="font-mono text-[13px] font-bold text-foreground">{rutaSel.code}</p>
                        <p className="mt-0.5 flex items-center gap-1.5 text-[11px] text-muted-foreground">
                          <Users className="h-3 w-3" /> {rutaSel.courier_name} · {rutaSel.zone_code ? `zona ${rutaSel.zone_code}` : 'sin zona'}{rutaSel.window_start ? ` · ${rutaSel.window_start}–${rutaSel.window_end}` : ''}
                        </p>
                      </div>
                      <DotBadge tone={RUTA_ESTADOS[rutaSel.status]?.tone}>{RUTA_ESTADOS[rutaSel.status]?.label}</DotBadge>
                    </div>
                    <div className="mt-3">
                      <div className="flex items-center justify-between text-[10px] text-muted-foreground">
                        <span>Capacidad</span><span className="font-mono">{rutaSel.carga_bultos}/{rutaSel.capacity_bultos} bultos</span>
                      </div>
                      <div className="mt-1 h-2 overflow-hidden rounded-full bg-muted">
                        <div className={cn('h-full rounded-full', rutaSel.carga_bultos > rutaSel.capacity_bultos ? 'bg-orange-500' : 'bg-primary')}
                          style={{ width: `${Math.min(100, (rutaSel.carga_bultos / rutaSel.capacity_bultos) * 100)}%` }} />
                      </div>
                    </div>
                    <div className="mt-3">
                      <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Secuencia de paradas</p>
                      {rutaSel.paradas.length === 0 && <p className="mt-2 text-[11px] text-muted-foreground">Sin paradas: asigna envíos desde «Envíos por asignar».</p>}
                      <div className="mt-2 space-y-1.5">
                        {rutaSel.paradas.map((p, idx) => (
                          <div key={p.shipment_id} className="flex items-center gap-2 rounded-md border bg-muted/20 px-2.5 py-2" data-testid={`orden-parada-${p.code}`}>
                            <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-primary text-[10px] font-bold text-primary-foreground">{idx + 1}</span>
                            <div className="min-w-0 flex-1">
                              <p className="truncate font-mono text-[11px] font-medium text-foreground">{p.code} · {p.status === 'entregada' ? 'entregado' : p.status === 'en_ruta' ? 'en ruta' : 'por cargar'}</p>
                              <p className="truncate text-[10px] text-muted-foreground">{p.destino} · {p.ventana ?? 'sin ventana'} · {p.bultos} bulto(s)</p>
                            </div>
                            {/* Ordenar paradas exige logistica.operar: sin el permiso, las flechas no se muestran. */}
                            {operar && (
                              <div className="flex shrink-0 items-center gap-0.5">
                                <Button variant="ghost" size="sm" className="h-9 w-9 p-0 sm:h-6 sm:w-6" onClick={() => mover(idx, -1)} disabled={idx === 0 || busy || ['cerrada', 'cancelada'].includes(rutaSel.status)}
                                  aria-label={`Subir ${p.code}`} data-testid={`subir-${p.code}`}>
                                  <ArrowUp className="h-3.5 w-3.5" />
                                </Button>
                                <Button variant="ghost" size="sm" className="h-9 w-9 p-0 sm:h-6 sm:w-6" onClick={() => mover(idx, 1)} disabled={idx === rutaSel.paradas.length - 1 || busy || ['cerrada', 'cancelada'].includes(rutaSel.status)}
                                  aria-label={`Bajar ${p.code}`} data-testid={`bajar-${p.code}`}>
                                  <ArrowDown className="h-3.5 w-3.5" />
                                </Button>
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                    <div className="mt-3 grid gap-2">
                      {rutaSel.status === 'borrador' && (
                        <Button size="sm" className="h-9 w-full gap-1.5" disabled={!rutaSel.paradas.length || !operar || busy} data-testid="publicar-ruta"
                          onClick={() => pedir({
                            titulo: `¿Publicar la ruta ${rutaSel.code} a ${rutaSel.courier_name}?`,
                            descripcion: `La ruta pasa a «Publicada» con ${rutaSel.paradas.length} parada(s): ${rutaSel.courier_name} la verá en su app para cargar los bultos y se avisa a Logística. Ya no vuelve a borrador; mientras no salga a reparto se puede editar o cancelar.`,
                            confirmar: 'Publicar ruta',
                            accion: () => ejecutar(`/logistica/rutas/${rutaSel.id}/publicacion`, { expected_revision: rutaSel.revision }, { success: `Ruta ${rutaSel.code} publicada a ${rutaSel.courier_name}` }),
                          })}>
                          <Send className="h-3.5 w-3.5" /> Publicar ruta al mensajero
                        </Button>
                      )}
                      {['publicada', 'en_ruta'].includes(rutaSel.status) && (
                        <p className="text-[11px] text-muted-foreground">
                          Ya está con el mensajero.{' '}
                          <button type="button" className="font-medium text-primary underline-offset-2 hover:underline" onClick={() => navegar('entregas')}>Ver en Entregas</button>
                        </p>
                      )}
                      {rutaSel.status === 'en_ruta' && (
                        <Button size="sm" variant="outline" className="h-9 w-full gap-1.5 bg-card" disabled={!operar || busy}
                          onClick={() => pedir({
                            titulo: `¿Cerrar la ruta ${rutaSel.code}?`,
                            descripcion: 'La ruta queda cerrada y ya no admite cambios. Solo se puede cerrar cuando cada parada se entregó, se devolvió o se retiró.',
                            confirmar: 'Cerrar ruta',
                            accion: () => ejecutar(`/logistica/rutas/${rutaSel.id}/cierre`, { expected_revision: rutaSel.revision }, { success: `Ruta ${rutaSel.code} cerrada` }),
                          })}>
                          <CheckCircle2 className="h-3.5 w-3.5" /> Cerrar ruta
                        </Button>
                      )}
                      {['borrador', 'publicada'].includes(rutaSel.status) && (
                        <div className="flex gap-2">
                          <Button size="sm" variant="outline" className="h-9 flex-1 gap-1.5 bg-card" disabled={!operar}
                            onClick={() => abrir('editar', { courier: rutaSel.courier_staff_id, capacidad: String(rutaSel.capacity_bultos), inicio: rutaSel.window_start ?? '', fin: rutaSel.window_end ?? '' })}>
                            <Pencil className="h-3.5 w-3.5" /> Editar
                          </Button>
                          <Button size="sm" variant="outline" className="h-9 flex-1 gap-1.5 bg-card text-red-700" disabled={!operar} onClick={() => abrir('cancelar', { motivo: '' })}>
                            <Ban className="h-3.5 w-3.5" /> Cancelar ruta
                          </Button>
                        </div>
                      )}
                      {rutaSel.cancel_reason && <p className="text-[11px] text-red-700">Cancelada: {rutaSel.cancel_reason}</p>}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>

          <FormDialog open={dialog === 'nueva'} onOpenChange={(o) => !o && setDialog(null)} title="Nueva ruta de reparto" busy={busy} submitLabel="Crear ruta"
            description={`Fecha ${fechaLab(d.fecha)}.`} disabled={!form.courier}
            onSubmit={async () => cerrar(await ejecutar('/logistica/rutas', { route_date: d.fecha, courier_staff_id: form.courier,
              ...(form.zona && form.zona !== 'ninguna' ? { zone_code: form.zona } : {}), ...(form.capacidad ? { capacity_bultos: Number(form.capacidad) } : {}),
              ...(form.inicio && form.fin ? { window_start: form.inicio, window_end: form.fin } : {}), notes: form.notas?.trim() || null },
              { success: (x) => `Ruta ${x.route_code} creada` }))}>
            <Campo label="Mensajero">
              <Select value={form.courier} onValueChange={(courier) => setForm((f) => ({ ...f, courier }))}>
                <SelectTrigger className="h-9 text-xs" data-testid="ruta-mensajero"><SelectValue placeholder="Selecciona" /></SelectTrigger>
                <SelectContent>{(opciones?.couriers ?? []).map((m) => <SelectItem key={m.id} value={m.id}>{m.name}</SelectItem>)}</SelectContent>
              </Select>
            </Campo>
            <Campo label="Zona">
              <Select value={form.zona} onValueChange={(zona) => setForm((f) => ({ ...f, zona }))}>
                <SelectTrigger className="h-9 text-xs"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="ninguna">Sin zona</SelectItem>
                  {(opciones?.zones ?? []).map((z) => <SelectItem key={z.code} value={z.code}>{z.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </Campo>
            <CampoCapacidad value={form.capacidad} onChange={(capacidad) => setForm((f) => ({ ...f, capacidad }))} />
            <div className="grid grid-cols-2 gap-3">
              <Campo label="Salida desde"><Input type="time" value={form.inicio ?? ''} onChange={(e) => setForm((f) => ({ ...f, inicio: e.target.value }))} className="h-9 text-xs" /></Campo>
              <Campo label="Hasta"><Input type="time" value={form.fin ?? ''} onChange={(e) => setForm((f) => ({ ...f, fin: e.target.value }))} className="h-9 text-xs" /></Campo>
            </div>
            <Campo label="Notas"><Textarea value={form.notas ?? ''} onChange={(e) => setForm((f) => ({ ...f, notas: e.target.value }))} className="min-h-[50px] text-xs" /></Campo>
          </FormDialog>

          <FormDialog open={dialog === 'editar'} onOpenChange={(o) => !o && setDialog(null)} title={`Editar ${rutaSel?.code ?? ''}`} busy={busy}
            onSubmit={async () => cerrar(await ejecutar(`/logistica/rutas/${rutaSel.id}/datos`, { expected_revision: rutaSel.revision,
              ...(form.courier !== rutaSel.courier_staff_id ? { courier_staff_id: form.courier } : {}),
              ...(Number(form.capacidad) !== rutaSel.capacity_bultos ? { capacity_bultos: Number(form.capacidad) } : {}),
              window_start: form.inicio || null, window_end: form.fin || null },
              { success: (x) => (x.capacity_warning ? 'Ruta actualizada (la carga excede la capacidad)' : 'Ruta actualizada') }))}>
            <Campo label="Mensajero">
              <Select value={form.courier} onValueChange={(courier) => setForm((f) => ({ ...f, courier }))}>
                <SelectTrigger className="h-9 text-xs"><SelectValue /></SelectTrigger>
                <SelectContent>{(opciones?.couriers ?? []).map((m) => <SelectItem key={m.id} value={m.id}>{m.name}</SelectItem>)}</SelectContent>
              </Select>
            </Campo>
            <Campo label="Capacidad (bultos)"><Input type="number" min="1" max="500" value={form.capacidad ?? ''} onChange={(e) => setForm((f) => ({ ...f, capacidad: e.target.value }))} className="h-9 text-xs" /></Campo>
            <div className="grid grid-cols-2 gap-3">
              <Campo label="Salida desde"><Input type="time" value={form.inicio ?? ''} onChange={(e) => setForm((f) => ({ ...f, inicio: e.target.value }))} className="h-9 text-xs" /></Campo>
              <Campo label="Hasta"><Input type="time" value={form.fin ?? ''} onChange={(e) => setForm((f) => ({ ...f, fin: e.target.value }))} className="h-9 text-xs" /></Campo>
            </div>
          </FormDialog>

          <FormDialog open={dialog === 'corregir'} onOpenChange={(o) => !o && setDialog(null)} title={`Corregir: ${form.label ?? ''}`} busy={busy} submitLabel="Guardar corrección"
            description={form.actual ? `Hoy: ${form.actual === 'regresa' ? 'se regresa' : 'va en el trabajo'}. Pasa a: ${form.actual === 'regresa' ? 'va en el trabajo' : 'se regresa'}. Queda registrado quién lo corrigió y por qué. Solo se puede corregir mientras el envío siga abierto.` : ''}
            disabled={!form.motivo?.trim()}
            onSubmit={async () => cerrar(await ejecutar(`/logistica/envios/${form.shipment_id}/material-regreso/correccion`,
              { expected_revision: (query.data?.solicitudes ?? []).find((x) => x.shipment_id === form.shipment_id)?.revision,
                items: [{ order_id: form.order_id, item_no: form.item_no, outcome: form.actual === 'regresa' ? 'va_en_trabajo' : 'regresa', reason: form.motivo.trim() }] },
              { success: `${form.label}: resultado corregido` }))}>
            <Campo label="Motivo (obligatorio)"><Textarea value={form.motivo ?? ''} maxLength={500} onChange={(e) => setForm((f) => ({ ...f, motivo: e.target.value }))} className="min-h-[60px] text-xs" data-testid="material-correccion-motivo" /></Campo>
          </FormDialog>

          <FormDialog open={dialog === 'cancelar'} onOpenChange={(o) => !o && setDialog(null)} title={`Cancelar ${rutaSel?.code ?? ''}`} busy={busy} destructive submitLabel="Cancelar ruta"
            description="Sus envíos quedan sin ruta para reasignarse." disabled={!form.motivo?.trim()}
            onSubmit={async () => cerrar(await ejecutar(`/logistica/rutas/${rutaSel.id}/cancelacion`, { expected_revision: rutaSel.revision, motivo: form.motivo.trim() },
              { success: `Ruta ${rutaSel.code} cancelada` }))}>
            <Campo label="Motivo (obligatorio)"><Textarea value={form.motivo ?? ''} onChange={(e) => setForm((f) => ({ ...f, motivo: e.target.value }))} className="min-h-[60px] text-xs" /></Campo>
          </FormDialog>
        </div>
      )}
    </VistaApi>
    {confirmacion}
    </>
  );
};

export default Rutas;
