import { useEffect, useMemo, useState } from 'react';
import {
  Package,
  AlertTriangle,
  ArrowLeft,
  Layers,
  Plus,
  CalendarClock,
  Ban,
  Banknote,
  Pencil,
  CheckCircle2,
  Circle,
  Stamp,
  Tag,
  Undo2,
  Printer,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Checkbox } from '@/components/ui/checkbox';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useApiQuery } from '@/lib/useApi';
import { useConfirmar } from '@/components/ui/confirmar';
import { useEntorno } from '@/lib/session';
import { cn } from '@/lib/utils';
import { DotBadge, Badge, VistaApi, EmptyState, FormDialog, Campo, Field, useLogistica, useAccion } from './shared';
import { CONTENIDO_MAX, errorContenido, errorPeso, cambiosBulto } from './datosBulto';
import { imprimirEtiquetasBulto, marcasReparto } from './etiquetaBulto';
import { fecha } from '@/lib/fechas';

export const ESTADO_ENVIO = {
  consolidado: { label: 'Empacado', tone: 'emerald' },
  parcial: { label: 'Empacando', tone: 'amber' },
  excepcion: { label: 'Con excepción', tone: 'red' },
  resguardo: { label: 'En resguardo', tone: 'orange' },
  en_ruta: { label: 'En ruta', tone: 'sky' },
  entregada: { label: 'Entregado', tone: 'violet' },
};
export const estadoDe = (s) => (s.status === 'resguardo' ? 'resguardo' : s.status === 'en_ruta' ? 'en_ruta' : s.status === 'entregada' ? 'entregada'
  : s.incidents.length || !s.preparacion.liberacion_tecnica ? 'excepcion' : s.preparacion.empacado ? 'consolidado' : 'parcial');

// Ventana de entrega: fecha + franja de la configuración (logistica.despacho.ventanas) o franja manual. Las franjas son del
// laboratorio; llamarlas «de ejemplo» solo vale en desarrollo, con la semilla (R11 de la revisión de la etapa 3).
export function VentanaCampos({ value, onChange, ventanas, sugerencia }) {
  const entorno = useEntorno();
  const franja = ventanas?.find((v) => v.inicio === value.start && v.fin === value.end)?.id ?? (value.start ? 'manual' : 'ninguna');
  const pista = entorno === 'desarrollo' ? 'Franjas de ejemplo de la configuración.' : 'Franjas de la configuración del laboratorio.';
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <Campo label="Fecha de entrega">
        <Input type="date" value={value.date} onChange={(e) => onChange({ ...value, date: e.target.value })} className="h-9 text-xs" data-testid="ventana-fecha" />
      </Campo>
      <Campo label="Franja" hint={sugerencia ?? pista}>
        <Select value={franja} onValueChange={(id) => {
          if (id === 'ninguna') onChange({ ...value, start: '', end: '' });
          else if (id !== 'manual') { const v = ventanas.find((x) => x.id === id); onChange({ ...value, start: v.inicio, end: v.fin }); }
        }}>
          <SelectTrigger className="h-9 text-xs" data-testid="ventana-franja"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="ninguna">Sin confirmar</SelectItem>
            {(ventanas ?? []).map((v) => <SelectItem key={v.id} value={v.id}>{v.etiqueta} · {v.inicio}–{v.fin}</SelectItem>)}
            {franja === 'manual' && <SelectItem value="manual">{value.start}–{value.end}</SelectItem>}
          </SelectContent>
        </Select>
      </Campo>
    </div>
  );
}
export const ventanaBody = (v) => (v.start ? { window_date: v.date, window_start: v.start, window_end: v.end } : { window_date: v.date || null, window_start: null, window_end: null });

// ESC-C4: marca de color (día de entrega o zona) en la tarjeta, igual que en la etiqueta impresa.
const Marca = ({ titulo, marca, vacia }) => (
  <span
    className={cn('inline-flex items-center rounded px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide', !marca?.color && 'border border-dashed text-muted-foreground')}
    style={marca?.color ? { background: marca.color.fondo, color: marca.color.texto } : undefined}
    title={titulo}
  >
    {marca ? marca.nombre : vacia}
  </span>
);

const SELLADO = {
  abierto: { label: 'Abierto', tone: 'amber' },
  sellado: { label: 'Sellado', tone: 'emerald' },
};

const textoVentana = (c) => (c.window_start ? `${fecha(c.window_date)} ${c.window_start}–${c.window_end}` : 'Sin confirmar');

// Página de un envío: datos, trabajos, bultos con su lista de empaque, sello, etiqueta e incidencias de armado.
// Empaque: receta copiada de `logistica.empaque` al crear el bulto. Marcar pasos NO sella; sellar exige los pasos
// obligatorios (y número de sello si la configuración lo exige). Reabrir un bulto sellado exige motivo.
const EnvioDetalle = ({ envioCodigo: codigoProp }) => {
  const { opciones, permisos, today, envioAbierto, abrirEnvio } = useLogistica();
  const codigo = codigoProp ?? envioAbierto;
  const query = useApiQuery('/logistica/envios');
  const { ejecutar, busy } = useAccion(query.reload);
  // H-116: descartar un bulto vacío pide confirmación (no se deshace).
  const { pedir, confirmacion } = useConfirmar();
  const [dialog, setDialog] = useState(null); // {tipo, ...}
  const [form, setForm] = useState({});
  const [sellos, setSellos] = useState({});
  const [motivo, setMotivo] = useState('');
  const ventanas = opciones?.settings?.['logistica.despacho']?.ventanas ?? [];
  const tipos = opciones?.incident_types ?? [];
  const operar = Boolean(permisos.operar);
  const exigeSello = Boolean(opciones?.settings?.['logistica.empaque']?.exigir_numero_sello);
  const volver = () => abrirEnvio?.(null);

  const abrir = (tipo, extra = {}) => { setDialog({ tipo, ...extra }); setForm(extra.form ?? {}); };
  const cerrar = () => { setDialog(null); setForm({}); setMotivo(''); };
  const listo = (r) => { if (r) cerrar(); return r; };
  const alternarUnidad = (id) => (v) => setForm((f) => ({ ...f, units: v ? [...(f.units ?? []), id] : (f.units ?? []).filter((x) => x !== id) }));

  const envios = useMemo(() => query.data?.items ?? [], [query.data]);
  const c = envios.find((e) => e.code === codigo);
  // Un código de la dirección que ya no existe (enlace viejo, otro laboratorio) se quita en vez de dejar la página vacía.
  useEffect(() => { if (query.data && !c) abrirEnvio?.(null); }, [query.data, c, abrirEnvio]);

  return (
    <>
      <VistaApi query={query} label="Cargando envío…" restrictedTitle="Envíos restringidos">
        {(d) => {
          if (!c) {
            return (
              <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-6">
                <Button variant="ghost" size="sm" className="mb-3 h-9 gap-1.5 px-2 text-xs" onClick={volver}><ArrowLeft className="h-3.5 w-3.5" /> Envíos</Button>
                <EmptyState icon={Package} title="No se encontró el envío" description="Ya no está entre los envíos activos o entregados en los últimos 7 días." />
              </div>
            );
          }
          const meta = ESTADO_ENVIO[estadoDe(c)];
          const vigente = ['abierta', 'resguardo'].includes(c.status);
          const editable = vigente && operar;
          const abiertos = c.packages.filter((p) => p.status === 'abierto');
          const zonas = opciones?.zones ?? [];

          return (
            <div className="flex min-h-0 flex-1 flex-col" data-testid={`envio-${c.code}`}>
              <div className="flex shrink-0 flex-wrap items-center gap-3 border-b bg-card px-4 py-2.5 sm:px-5">
                <Button variant="ghost" size="sm" className="h-9 gap-1.5 px-2 text-xs" onClick={volver}><ArrowLeft className="h-3.5 w-3.5" /> Envíos</Button>
                <h1 className="font-mono text-base font-semibold">{c.code}</h1>
                <span className="text-sm text-foreground">{c.destination_name}</span>
                <DotBadge tone={meta.tone}>{meta.label}</DotBadge>
                {c.collect_on_delivery && <Badge tone="amber"><Banknote className="h-3 w-3" /> Cobro</Badge>}
                {vigente && (
                  <Button variant="outline" size="sm" className="ml-auto h-9 gap-1.5 bg-card text-xs text-red-700" disabled={!editable}
                    onClick={() => abrir('cancelar', { envio: c, form: { motivo: '' } })}><Ban className="h-3.5 w-3.5" /> Cancelar envío</Button>
                )}
              </div>

              <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4 sm:px-6">
                {c.incidents.length > 0 && (
                  <div className="space-y-1.5">
                    {c.incidents.map((ex) => (
                      <div key={ex.id} className="flex items-center justify-between gap-2 rounded-md border border-red-200 bg-red-50 px-2.5 py-1.5">
                        <span className="flex min-w-0 items-center gap-1.5 text-[12px] text-red-700">
                          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                          <span className="truncate">{ex.code} · {ex.type_label}: {ex.description}</span>
                        </span>
                        <Button variant="ghost" size="sm" className="h-9 shrink-0 px-2 text-xs text-red-700 hover:bg-red-100" disabled={!operar}
                          onClick={() => abrir('resolver', { incidente: ex, form: { nota: '' } })}>
                          Resolver
                        </Button>
                      </div>
                    ))}
                  </div>
                )}

                <section className="rounded-xl border bg-card" aria-label="Datos del envío">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2.5">
                    <h2 className="text-sm font-semibold">Datos del envío</h2>
                    {vigente && (
                      <div className="flex flex-wrap gap-2">
                        <Button variant="outline" size="sm" className="h-9 gap-1.5 bg-card text-xs" disabled={!editable} data-testid={`ventana-${c.code}`}
                          onClick={() => abrir('datos', { envio: c, form: { ventana: { date: c.window_date ?? today, start: c.window_start ?? '', end: c.window_end ?? '' }, cobro: c.collect_on_delivery, direccion: c.delivery_address ?? '', notas: c.notes ?? '' } })}>
                          <CalendarClock className="h-3.5 w-3.5" /> Ventana, dirección y cobro</Button>
                        <Button variant="outline" size="sm" className="h-9 gap-1.5 bg-card text-xs" disabled={!editable}
                          onClick={() => abrir('excepcion', { envio: c, form: { tipo: tipos[0]?.code, detalle: '' } })}><AlertTriangle className="h-3.5 w-3.5" /> Registrar excepción</Button>
                      </div>
                    )}
                  </div>
                  <dl className="grid gap-3 px-4 py-3 sm:grid-cols-2 lg:grid-cols-4">
                    <Field label="Clínica" value={c.destination_name} />
                    <Field label="Dirección" value={c.delivery_address || '—'} />
                    <Field label="Ventana de entrega" value={textoVentana(c)} />
                    <Field label="Ruta" value={c.route_code ?? 'Sin ruta'} />
                  </dl>
                  {c.notes && <p className="border-t px-4 py-2 text-[12px] text-muted-foreground">{c.notes}</p>}
                </section>

                <section className="rounded-xl border bg-card" aria-label="Trabajos">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2.5">
                    <h2 className="flex items-center gap-1.5 text-sm font-semibold"><Layers className="h-4 w-4 text-primary" /> Trabajos · {c.units.length}</h2>
                    {vigente && (
                      <Button variant="outline" size="sm" className="h-9 gap-1.5 bg-card text-xs" disabled={!editable}
                        onClick={() => abrir('agregar', { envio: c, form: { units: [] } })}><Plus className="h-3.5 w-3.5" /> Agregar trabajos</Button>
                    )}
                  </div>
                  <div className="space-y-1.5 p-3">
                    {c.units.map((u) => {
                      const pkg = c.packages.find((p) => p.id === u.package_id);
                      return (
                        <div key={u.unit_id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border bg-muted/30 px-3 py-2 text-[12px]">
                          <div className="min-w-0">
                            <p className="font-mono font-medium text-foreground">{u.unit_code} · {u.folio}</p>
                            <p className="truncate text-[11px] text-muted-foreground">{u.work_name} · {u.unit_status === 'lista' ? 'liberado' : u.unit_status === 'entregada' ? 'entregado' : `en ${u.station_label}`}</p>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <span className="text-[11px] text-muted-foreground">Bulto:</span>
                            {editable && (!pkg || pkg.status === 'abierto') && abiertos.length > 0 ? (
                              <Select value={u.package_id ?? 'ninguno'} onValueChange={(pid) => {
                                const destino = c.packages.find((p) => p.id === pid);
                                if (destino) ejecutar(`/logistica/bultos/${destino.id}/unidades`, { expected_revision: destino.revision, unit_ids: [u.unit_id] }, { success: `${u.unit_code} → ${destino.code}` });
                              }}>
                                <SelectTrigger aria-label={`Bulto de ${u.unit_code}`} className="h-9 w-[130px] text-xs"><SelectValue /></SelectTrigger>
                                <SelectContent>
                                  {!u.package_id && <SelectItem value="ninguno">Sin bulto</SelectItem>}
                                  {abiertos.map((p) => <SelectItem key={p.id} value={p.id}>{p.code}</SelectItem>)}
                                </SelectContent>
                              </Select>
                            ) : (
                              <span className="font-mono text-[11px]">{pkg?.code ?? 'sin bulto'}</span>
                            )}
                            {editable && (!pkg || pkg.status === 'abierto') && (
                              <Button variant="ghost" size="sm" className="h-9 px-2 text-xs text-red-700" onClick={() => abrir('retirar', { envio: c, unidad: u, form: { motivo: '' } })}>Retirar</Button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>

                <section aria-label="Bultos">
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                    <h2 className="flex items-center gap-1.5 text-sm font-semibold"><Package className="h-4 w-4 text-primary" /> Bultos · {c.packages.length}</h2>
                    {vigente && (
                      <Button variant="outline" size="sm" className="h-9 gap-1.5 bg-card text-xs" disabled={!editable}
                        onClick={() => abrir('bulto', { envio: c, form: { units: [], descripcion: '', peso: '' } })}><Plus className="h-3.5 w-3.5" /> Nuevo bulto</Button>
                    )}
                  </div>
                  <div className="grid gap-3 lg:grid-cols-2">
                    {c.packages.map((b) => {
                      const sello = SELLADO[b.status];
                      const empacable = b.status === 'abierto' || b.status === 'sellado';
                      const unidades = c.units.filter((u) => u.package_id === b.id);
                      const checklist = b.checklist ?? [];
                      const hechos = checklist.filter((r) => r.done).length;
                      const completo = checklist.filter((r) => r.required).every((r) => r.done);
                      const abierto = b.status === 'abierto';
                      const folios = [...new Set(unidades.map((u) => u.folio))];
                      const numeroSello = sellos[b.id] ?? '';
                      const falta = !completo ? 'Falta completar la lista de empaque'
                        : !unidades.length ? 'El bulto no tiene trabajos'
                          : exigeSello && !numeroSello.trim() ? 'Falta el número de sello' : null;
                      const marcas = marcasReparto(c, zonas);
                      return (
                        <div key={b.id} className="rounded-xl border bg-card" data-testid={`bulto-${b.code}`}>
                          <div className="flex items-center justify-between gap-2 border-b p-3.5">
                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                <span className="font-mono text-[12px] font-semibold text-foreground">{b.code}</span>
                                {sello ? <DotBadge tone={sello.tone}>{sello.label}</DotBadge> : <span className="text-[11px] text-muted-foreground">{b.status}</span>}
                              </div>
                              {b.cell_code && <p className="mt-1 text-[11px] text-muted-foreground">Celda {b.cell_code}</p>}
                            </div>
                            <Package className="h-5 w-5 shrink-0 text-muted-foreground" strokeWidth={1.7} />
                          </div>

                          <div className="border-b px-3.5 py-2.5" data-testid={`bulto-datos-${b.code}`}>
                            <p className="truncate text-[12px] text-foreground">{b.description ?? 'Sin descripción'}{b.weight_kg ? ` · ${b.weight_kg} kg` : ''}</p>
                            {/* Contenido y peso solo cambian con el bulto abierto (el servidor y la base lo repiten); sin
                                logistica.operar la acción no se muestra. */}
                            {editable && abierto && (
                              <div className="mt-1 flex flex-wrap items-center gap-1">
                                <Button variant="ghost" size="sm" className="h-9 gap-1 px-2 text-xs" data-testid={`editar-bulto-${b.code}`}
                                  onClick={() => abrir('editarBulto', { envio: c, bulto: b, form: { contenido: b.description ?? '', peso: b.weight_kg ?? '' } })}>
                                  <Pencil className="h-3.5 w-3.5" /> Editar contenido y peso
                                </Button>
                                {!unidades.length && (
                                  <Button variant="ghost" size="sm" className="h-9 px-2 text-xs" onClick={() => pedir({
                                    titulo: `¿Descartar el bulto ${b.code}?`,
                                    descripcion: 'El bulto vacío queda cancelado y ya no se puede usar; si hace falta otro, se crea uno nuevo.',
                                    confirmar: 'Descartar bulto', destructiva: true,
                                    accion: () => ejecutar(`/logistica/bultos/${b.id}/descarte`, { expected_revision: b.revision }, { success: `${b.code} descartado` }),
                                  })}>Descartar bulto vacío</Button>
                                )}
                              </div>
                            )}
                          </div>

                          {empacable && (
                            <>
                              <div className="border-b px-3.5 py-2.5">
                                <div className="flex items-center justify-between gap-2">
                                  <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground"><Tag className="h-3 w-3" /> Etiqueta</p>
                                  <Button variant="outline" size="sm" className="h-9 gap-1.5 bg-card px-2 text-xs" data-testid={`etiqueta-${b.code}`}
                                    onClick={() => imprimirEtiquetasBulto([{ bulto: { ...b, units: unidades }, envio: c, folios }], zonas)}>
                                    <Printer className="h-3.5 w-3.5" /> Imprimir etiqueta
                                  </Button>
                                </div>
                                <div className="mt-1.5 flex flex-wrap gap-1.5" data-testid={`marcas-${b.code}`}>
                                  <Marca titulo="Color del día de entrega" marca={marcas.dia} vacia="Sin día de entrega" />
                                  <Marca titulo="Color de la zona" marca={marcas.zona} vacia="Sin zona" />
                                </div>
                                <dl className="mt-1.5 grid grid-cols-3 gap-2 rounded-md border border-dashed bg-muted/20 px-2.5 py-2">
                                  <Field label="Folio" value={folios.join(', ') || '—'} />
                                  <Field label="Destino" value={c.destination_name} />
                                  <Field label="Ventana" value={c.window_start ? `${c.window_start}–${c.window_end}` : 'Sin confirmar'} />
                                </dl>
                                <p className="mt-1 text-[11px] text-muted-foreground">Trabajos: {unidades.map((u) => u.unit_code).join(', ') || 'ninguno (mueve trabajos a este bulto)'}</p>
                              </div>

                              <div className="px-3.5 py-3">
                                <div className="flex items-center justify-between">
                                  <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Lista de empaque</p>
                                  <span className="font-mono text-[11px] text-muted-foreground">{hechos} de {checklist.length}</span>
                                </div>
                                <div className="mt-2 space-y-1">
                                  {checklist.map((r) => (
                                    <button
                                      key={r.id}
                                      type="button"
                                      disabled={!abierto || !operar || busy}
                                      data-testid={`receta-${b.code}-${r.id}`}
                                      onClick={() => ejecutar(`/logistica/bultos/${b.id}/receta`, { expected_revision: b.revision, item_id: r.id, hecho: !r.done })}
                                      className="flex min-h-9 w-full items-center gap-2 rounded-md border px-2.5 py-2 text-left text-[12px] transition-colors hover:border-primary/40 disabled:cursor-not-allowed disabled:opacity-70"
                                    >
                                      {r.done ? <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" /> : <Circle className="h-4 w-4 shrink-0 text-muted-foreground" />}
                                      <span className={cn(r.done ? 'text-foreground' : 'text-foreground/80')}>{r.label}</span>
                                      {r.required && <span className="ml-auto text-[10px] uppercase tracking-wide text-muted-foreground">obligatorio</span>}
                                    </button>
                                  ))}
                                </div>
                              </div>

                              <div className="flex flex-wrap items-center gap-2 border-t px-3.5 py-2.5">
                                {abierto ? (
                                  <>
                                    <Input value={numeroSello} onChange={(e) => setSellos((x) => ({ ...x, [b.id]: e.target.value }))}
                                      placeholder={exigeSello ? 'Número de sello (obligatorio)' : 'Número de sello (opcional)'} className="h-9 min-w-[160px] flex-1 text-xs" disabled={!operar}
                                      aria-label={`Número de sello de ${b.code}`} data-testid={`sello-${b.code}`} />
                                    <Button size="sm" className="h-9 gap-1.5" disabled={Boolean(falta) || !operar || busy}
                                      data-testid={`sellar-${b.code}`}
                                      onClick={() => ejecutar(`/logistica/bultos/${b.id}/sello`, { expected_revision: b.revision, ...(numeroSello.trim() ? { seal_number: numeroSello.trim() } : {}) },
                                        { success: (x) => `${x.package_code} sellado` })}>
                                      <Stamp className="h-3.5 w-3.5" /> Sellar bulto
                                    </Button>
                                    {falta && <p className="w-full text-[11px] text-muted-foreground">{falta}</p>}
                                  </>
                                ) : (
                                  <>
                                    <span className="flex-1 text-[12px] text-muted-foreground">Sellado{b.seal_number ? ` · sello ${b.seal_number}` : ''}</span>
                                    <Button variant="outline" size="sm" className="h-9 gap-1.5 bg-card" disabled={!operar} onClick={() => abrir('reabrir', { bulto: b })}>
                                      <Undo2 className="h-3.5 w-3.5" /> Reabrir
                                    </Button>
                                  </>
                                )}
                              </div>
                            </>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </section>
              </div>

              {/* Diálogos de acciones */}
              <FormDialog open={dialog?.tipo === 'datos'} onOpenChange={(o) => !o && cerrar()} title={`Datos del envío ${dialog?.envio?.code ?? ''}`} busy={busy}
                onSubmit={async () => listo(await ejecutar(`/logistica/envios/${dialog.envio.id}/datos`, { expected_revision: dialog.envio.revision, ...ventanaBody(form.ventana),
                  collect_on_delivery: Boolean(form.cobro), delivery_address: form.direccion?.trim() || null, notes: form.notas?.trim() || null }, { success: 'Envío actualizado' }))}>
                {form.ventana && <VentanaCampos value={form.ventana} onChange={(ventana) => setForm((f) => ({ ...f, ventana }))} ventanas={ventanas} />}
                <Campo label="Dirección de entrega del envío" hint="Corregirla aquí no cambia la ficha del dentista.">
                  <Textarea value={form.direccion ?? ''} onChange={(e) => setForm((f) => ({ ...f, direccion: e.target.value }))} className="min-h-[50px] text-xs" />
                </Campo>
                <label className="flex items-center gap-2 text-[12px]"><Checkbox checked={Boolean(form.cobro)} onCheckedChange={(v) => setForm((f) => ({ ...f, cobro: Boolean(v) }))} /> Cobro en entrega</label>
                <Campo label="Notas"><Textarea value={form.notas ?? ''} onChange={(e) => setForm((f) => ({ ...f, notas: e.target.value }))} className="min-h-[50px] text-xs" /></Campo>
              </FormDialog>

              <FormDialog open={dialog?.tipo === 'bulto'} onOpenChange={(o) => !o && cerrar()} title={`Nuevo bulto en ${dialog?.envio?.code ?? ''}`} busy={busy} submitLabel="Crear bulto"
                onSubmit={async () => listo(await ejecutar(`/logistica/envios/${dialog.envio.id}/bultos`, { expected_revision: dialog.envio.revision, unit_ids: form.units,
                  ...(form.descripcion?.trim() ? { description: form.descripcion.trim() } : {}), ...(form.peso?.trim() ? { weight_kg: form.peso.trim() } : {}) },
                  { success: (x) => `${x.package_code} creado` }))}>
                <Campo label="Mover trabajos al bulto (de bultos abiertos)">
                  <div className="space-y-1 rounded-md border p-2">
                    {dialog?.envio?.units.filter((u) => { const p = dialog.envio.packages.find((x) => x.id === u.package_id); return !p || p.status === 'abierto'; }).map((u) => (
                      <label key={u.unit_id} className="flex items-center gap-2 text-[12px]">
                        <Checkbox checked={form.units?.includes(u.unit_id)} onCheckedChange={alternarUnidad(u.unit_id)} />
                        <span className="font-mono">{u.unit_code}</span> · {u.folio}
                      </label>
                    ))}
                  </div>
                </Campo>
                <Campo label="Contenido"><Input value={form.descripcion ?? ''} onChange={(e) => setForm((f) => ({ ...f, descripcion: e.target.value }))} className="h-9 text-xs" /></Campo>
                <Campo label="Peso (kg)"><Input value={form.peso ?? ''} onChange={(e) => setForm((f) => ({ ...f, peso: e.target.value }))} className="h-9 text-xs" inputMode="decimal" /></Campo>
              </FormDialog>

              {/* Contenido y peso de un bulto abierto. Mismas reglas que el esquema del servidor (datosBulto.js); solo viajan los
                  campos que cambian (vacío = borrar). Si otro usuario cambió el bulto (409 REVISION_CAMBIO) el formulario se
                  cierra y la vista se recarga con el dato vigente; cualquier otro rechazo del servidor queda a la vista. */}
              <FormDialog open={dialog?.tipo === 'editarBulto'} onOpenChange={(o) => !o && cerrar()} title={`Contenido y peso de ${dialog?.bulto?.code ?? ''}`} busy={busy}
                description="Un campo vacío se borra."
                disabled={Boolean(errorContenido(form.contenido) || errorPeso(form.peso)) || !Object.keys(cambiosBulto(dialog?.bulto, form)).length}
                onSubmit={async () => listo(await ejecutar(`/logistica/bultos/${dialog.bulto.id}/datos`, { expected_revision: dialog.bulto.revision, ...cambiosBulto(dialog.bulto, form) },
                  { success: `${dialog.bulto.code}: contenido y peso guardados`, onError: (e) => { if (e.code === 'REVISION_CAMBIO') cerrar(); } }))}>
                <Campo label="Contenido" htmlFor="bulto-contenido" hint={`Opcional · hasta ${CONTENIDO_MAX} caracteres.`}>
                  <Input id="bulto-contenido" value={form.contenido ?? ''} onChange={(e) => setForm((f) => ({ ...f, contenido: e.target.value }))} className="h-9 text-xs"
                    aria-invalid={Boolean(errorContenido(form.contenido))} data-testid="bulto-contenido" />
                  {errorContenido(form.contenido) && <p className="text-[11px] text-red-700" data-testid="bulto-contenido-error">{errorContenido(form.contenido)}</p>}
                </Campo>
                <Campo label="Peso (kg)" htmlFor="bulto-peso" hint="Opcional.">
                  <Input id="bulto-peso" value={form.peso ?? ''} onChange={(e) => setForm((f) => ({ ...f, peso: e.target.value }))} className="h-9 text-xs" inputMode="decimal"
                    aria-invalid={Boolean(errorPeso(form.peso))} data-testid="bulto-peso" />
                  {errorPeso(form.peso) && <p className="text-[11px] text-red-700" data-testid="bulto-peso-error">{errorPeso(form.peso)}</p>}
                </Campo>
              </FormDialog>

              <FormDialog open={dialog?.tipo === 'agregar'} onOpenChange={(o) => !o && cerrar()} title={`Agregar trabajos a ${dialog?.envio?.code ?? ''}`} busy={busy} disabled={!form.units?.length}
                onSubmit={async () => listo(await ejecutar(`/logistica/envios/${dialog.envio.id}/unidades`, { expected_revision: dialog.envio.revision, agregar: form.units },
                  { success: (x) => `Agregados: ${x.agregadas.join(', ')}` }))}>
                {(() => {
                  const grupo = d.candidatos.find((g) => g.customer_id === dialog?.envio?.customer_id);
                  if (!grupo) return <p className="text-xs text-muted-foreground">No hay trabajos listos de la misma clínica sin envío.</p>;
                  return (
                    <div className="space-y-1 rounded-md border p-2">
                      {grupo.units.map((u) => (
                        <label key={u.unit_id} className="flex items-center gap-2 text-[12px]">
                          <Checkbox checked={form.units?.includes(u.unit_id)} onCheckedChange={alternarUnidad(u.unit_id)} />
                          <span className="font-mono">{u.unit_code}</span> · {u.folio} · {u.work_name}
                        </label>
                      ))}
                    </div>
                  );
                })()}
              </FormDialog>

              <FormDialog open={dialog?.tipo === 'retirar'} onOpenChange={(o) => !o && cerrar()} title={`Retirar ${dialog?.unidad?.unit_code ?? ''}`} busy={busy} destructive submitLabel="Retirar"
                disabled={!form.motivo?.trim()}
                onSubmit={async () => listo(await ejecutar(`/logistica/envios/${dialog.envio.id}/unidades`, { expected_revision: dialog.envio.revision, retirar: [dialog.unidad.unit_id], motivo: form.motivo.trim() },
                  { success: `${dialog.unidad.unit_code} retirado de ${dialog.envio.code}` }))}>
                <Campo label="Motivo (obligatorio)"><Textarea value={form.motivo ?? ''} onChange={(e) => setForm((f) => ({ ...f, motivo: e.target.value }))} className="min-h-[60px] text-xs" /></Campo>
              </FormDialog>

              <FormDialog open={dialog?.tipo === 'excepcion'} onOpenChange={(o) => !o && cerrar()} title={`Excepción en ${dialog?.envio?.code ?? ''}`} busy={busy} submitLabel="Registrar"
                disabled={!form.detalle?.trim() || !form.tipo}
                onSubmit={async () => listo(await ejecutar('/logistica/incidencias', { stage: 'consolidacion', shipment_id: dialog.envio.id, expected_revision: dialog.envio.revision,
                  type_code: form.tipo, description: form.detalle.trim() }, { success: (x) => `${x.incident_code} registrada` }))}>
                <Campo label="Tipo">
                  <Select value={form.tipo} onValueChange={(tipo) => setForm((f) => ({ ...f, tipo }))}>
                    <SelectTrigger className="h-9 text-xs"><SelectValue /></SelectTrigger>
                    <SelectContent>{tipos.map((t) => <SelectItem key={t.code} value={t.code}>{t.label}</SelectItem>)}</SelectContent>
                  </Select>
                </Campo>
                <Campo label="Detalle"><Textarea value={form.detalle ?? ''} onChange={(e) => setForm((f) => ({ ...f, detalle: e.target.value }))} className="min-h-[60px] text-xs" /></Campo>
              </FormDialog>

              <FormDialog open={dialog?.tipo === 'resolver'} onOpenChange={(o) => !o && cerrar()} title={`Resolver ${dialog?.incidente?.code ?? ''}`} busy={busy} submitLabel="Resolver"
                description={dialog?.incidente?.description} disabled={!form.nota?.trim()}
                onSubmit={async () => listo(await ejecutar(`/logistica/incidencias/${dialog.incidente.id}/resolucion`, { expected_revision: dialog.incidente.revision, resolution: form.nota.trim() },
                  { success: `${dialog.incidente.code} resuelta` }))}>
                <Campo label="Resolución (obligatoria)"><Textarea value={form.nota ?? ''} onChange={(e) => setForm((f) => ({ ...f, nota: e.target.value }))} className="min-h-[60px] text-xs" /></Campo>
              </FormDialog>

              <FormDialog open={dialog?.tipo === 'cancelar'} onOpenChange={(o) => !o && cerrar()} title={`Cancelar ${dialog?.envio?.code ?? ''}`} busy={busy} destructive submitLabel="Cancelar envío"
                description="Los trabajos vuelven a quedar disponibles para armar envío; los bultos se cancelan y liberan su celda." disabled={!form.motivo?.trim()}
                onSubmit={async () => {
                  const r = listo(await ejecutar(`/logistica/envios/${dialog.envio.id}/cancelacion`, { expected_revision: dialog.envio.revision, motivo: form.motivo.trim() },
                    { success: `${dialog.envio.code} cancelado` }));
                  if (r) volver();
                }}>
                <Campo label="Motivo (obligatorio)"><Textarea value={form.motivo ?? ''} onChange={(e) => setForm((f) => ({ ...f, motivo: e.target.value }))} className="min-h-[60px] text-xs" /></Campo>
              </FormDialog>

              <FormDialog open={dialog?.tipo === 'reabrir'} onOpenChange={(o) => !o && cerrar()} title={`Reabrir ${dialog?.bulto?.code ?? ''}`} busy={busy} submitLabel="Reabrir" destructive
                description="El bulto sale de su celda y vuelve a empaque; su contenido podrá modificarse." disabled={!motivo.trim()}
                onSubmit={async () => listo(await ejecutar(`/logistica/bultos/${dialog.bulto.id}/reapertura`, { expected_revision: dialog.bulto.revision, motivo: motivo.trim() }, { success: `${dialog.bulto.code} reabierto` }))}>
                <Campo label="Motivo (obligatorio)"><Textarea value={motivo} onChange={(e) => setMotivo(e.target.value)} className="min-h-[60px] text-xs" /></Campo>
              </FormDialog>
            </div>
          );
        }}
      </VistaApi>
      {confirmacion}
    </>
  );
};

export default EnvioDetalle;
export { EnvioDetalle };
