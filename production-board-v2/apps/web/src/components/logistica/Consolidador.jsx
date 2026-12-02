import { useMemo, useState } from 'react';
import {
  Package,
  AlertTriangle,
  Search,
  RotateCcw,
  Layers,
  Plus,
  CalendarClock,
  Ban,
  Boxes,
  Banknote,
  Pencil,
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
import { useApiQuery } from '@/lib/useApi';
import { useConfirmar } from '@/components/ui/confirmar';
import { useEntorno } from '@/lib/session';
import { DotBadge, Badge, VistaApi, ReglasAviso, EmptyState, FormDialog, Campo, PrioridadBadge, useLogistica, useAccion } from './shared';
import { CONTENIDO_MAX, errorContenido, errorPeso, cambiosBulto } from './datosBulto';
import { PREFERIDA, franjaSugerida } from '@/lib/ventanas';

const ESTADO_CONS = {
  consolidado: { label: 'Consolidado', tone: 'emerald' },
  parcial: { label: 'Empaque pendiente', tone: 'amber' },
  excepcion: { label: 'Con excepción', tone: 'red' },
  resguardo: { label: 'En resguardo', tone: 'orange' },
  en_ruta: { label: 'En ruta', tone: 'sky' },
  entregada: { label: 'Entregado', tone: 'violet' },
};
const estadoDe = (s) => (s.status === 'resguardo' ? 'resguardo' : s.status === 'en_ruta' ? 'en_ruta' : s.status === 'entregada' ? 'entregada'
  : s.incidents.length || !s.preparacion.liberacion_tecnica ? 'excepcion' : s.preparacion.empacado ? 'consolidado' : 'parcial');

// Ventana de entrega: fecha + franja de la configuración (logistica.despacho.ventanas) o franja manual. Las franjas son del
// laboratorio; llamarlas «de ejemplo» solo vale en desarrollo, con la semilla (R11 de la revisión de la etapa 3).
export function VentanaCampos({ value, onChange, ventanas, sugerencia }) {
  const entorno = useEntorno();
  const franja = ventanas?.find((v) => v.inicio === value.start && v.fin === value.end)?.id ?? (value.start ? 'manual' : 'ninguna');
  const pista = `${entorno === 'desarrollo' ? 'Franjas de ejemplo de la configuración' : 'Franjas de la configuración del laboratorio'}; el servidor valida inicio < fin.`;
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
const ventanaBody = (v) => (v.start ? { window_date: v.date, window_start: v.start, window_end: v.end } : { window_date: v.date || null, window_start: null, window_end: null });

const Consolidador = () => {
  const { opciones, permisos, today } = useLogistica();
  const query = useApiQuery('/logistica/envios');
  const { ejecutar, busy } = useAccion(query.reload);
  // H-116: descartar un bulto vacío pide confirmación (no se deshace).
  const { pedir, confirmacion } = useConfirmar();
  const [search, setSearch] = useState('');
  const [expandido, setExpandido] = useState(null);
  const [dialog, setDialog] = useState(null); // {tipo, ...}
  const [form, setForm] = useState({});
  const ventanas = opciones?.settings?.['logistica.despacho']?.ventanas ?? [];
  const preferida = opciones?.settings?.['logistica.despacho']?.ventana_preferida ?? null;
  const sugerida = franjaSugerida(preferida, ventanas);
  const textoSugerencia = preferida ? `Ventana preferida del laboratorio: ${PREFERIDA[preferida]}${sugerida ? ` (se sugiere ${sugerida.etiqueta})` : ''}. Puedes cambiarla.` : undefined;
  const tipos = opciones?.incident_types ?? [];
  const operar = Boolean(permisos.operar);

  const items = useMemo(() => query.data?.items ?? [], [query.data]);
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return items;
    return items.filter((c) => [c.code, c.destination_name, c.site_name, ...c.units.map((u) => `${u.folio} ${u.unit_code}`)].join(' ').toLowerCase().includes(q));
  }, [items, search]);

  const abrir = (tipo, extra = {}) => { setDialog({ tipo, ...extra }); setForm(extra.form ?? {}); };
  const cerrar = () => { setDialog(null); setForm({}); };
  const listo = (r) => { if (r) cerrar(); };

  const crearEnvio = async () => {
    const r = await ejecutar('/logistica/envios', { unit_ids: form.units, ...ventanaBody(form.ventana), collect_on_delivery: Boolean(form.cobro), notes: form.notas?.trim() || null },
      { success: (x) => `${x.shipment_code} creado con ${x.units.length} partida(s) · ${x.package_code}` });
    listo(r);
  };

  return (
    <>
    <VistaApi query={query} label="Cargando consolidaciones…" restrictedTitle="Consolidación restringida">
      {(d) => (
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="flex shrink-0 flex-wrap items-center gap-2 border-b bg-card px-4 py-2.5 sm:px-5">
            <div className="relative min-w-[200px] flex-1">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar envío, destino, sede, folio o UP…" className="h-8 pl-8 text-xs" />
            </div>
            {search && (
              <Button variant="ghost" size="sm" className="h-8 gap-1.5 px-2 text-xs text-muted-foreground" onClick={() => setSearch('')}>
                <RotateCcw className="h-3 w-3" /> Limpiar
              </Button>
            )}
          </div>

          <ReglasAviso reglas={['N partidas → M bultos', 'Una UP en un solo envío vigente', 'Un envío = un cliente destino']} />

          <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-6">
            {/* Unidades listas por consolidar */}
            <div className="mb-4 rounded-xl border bg-card" data-testid="candidatos">
              <div className="flex items-center gap-2 border-b px-4 py-2.5">
                <Layers className="h-4 w-4 text-primary" />
                <h2 className="text-sm font-semibold">UP liberadas por consolidar</h2>
                <span className="text-[11px] text-muted-foreground">liberadas por Calidad y en Entrega, sin envío</span>
              </div>
              {d.candidatos.length === 0 ? (
                <p className="px-4 py-4 text-xs text-muted-foreground">No hay unidades listas sin consolidar.</p>
              ) : (
                <div className="grid gap-2 p-3 lg:grid-cols-2">
                  {d.candidatos.map((g) => (
                    <div key={g.customer_id ?? 'sin'} className="rounded-lg border p-3">
                      <div className="flex items-center justify-between gap-2">
                        <p className="truncate text-[12px] font-semibold">{g.customer_name}</p>
                        <span className="text-[10px] text-muted-foreground">{g.site_name ?? 'Sin sede'} · {g.zone_code ? `zona ${g.zone_code}` : 'sin zona'}</span>
                      </div>
                      <ul className="mt-1.5 space-y-1">
                        {g.units.map((u) => (
                          <li key={u.unit_id} className="flex items-center justify-between gap-2 text-[11px]">
                            <span><span className="font-mono font-semibold">{u.unit_code}</span> · <span className="font-mono">{u.folio}</span> · {u.work_name}</span>
                            <PrioridadBadge prioridad={u.priority} />
                          </li>
                        ))}
                      </ul>
                      <Button size="sm" className="mt-2 h-7 gap-1.5 text-[11px]" disabled={!operar || !g.customer_id} data-testid={`crear-envio-${g.units[0].folio}`}
                        title={operar ? undefined : 'Requiere logistica.operar'}
                        onClick={() => abrir('crear', { grupo: g, form: { units: g.units.map((u) => u.unit_id), ventana: { date: today, start: sugerida?.inicio ?? '', end: sugerida?.fin ?? '' }, cobro: false } })}>
                        <Plus className="h-3.5 w-3.5" /> Crear envío
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {filtered.length === 0 ? (
              <EmptyState icon={Boxes} title="Sin consolidaciones" description="Crea un envío a partir de las UP liberadas por Calidad." />
            ) : (
              <div className="grid gap-3 lg:grid-cols-2">
                {filtered.map((c) => {
                  const open = expandido === c.id;
                  const meta = ESTADO_CONS[estadoDe(c)];
                  const editable = ['abierta', 'resguardo'].includes(c.status) && operar;
                  const abiertos = c.packages.filter((p) => p.status === 'abierto');
                  return (
                    <div key={c.id} className="rounded-xl border bg-card" data-testid={`envio-${c.code}`}>
                      <button onClick={() => setExpandido((s) => (s === c.id ? null : c.id))} className="flex w-full items-center justify-between gap-3 p-3.5 text-left">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-[12px] font-semibold text-foreground">{c.code}</span>
                            <DotBadge tone={meta.tone}>{meta.label}</DotBadge>
                            {c.collect_on_delivery && <Badge tone="amber"><Banknote className="h-3 w-3" /> Cobro</Badge>}
                          </div>
                          <p className="mt-1 truncate text-[12px] text-foreground">{c.destination_name}</p>
                          <p className="mt-0.5 text-[10px] text-muted-foreground">
                            {c.site_name ?? 'Sin sede'} · {c.window_start ? `${c.window_date} ${c.window_start}–${c.window_end}` : 'ventana sin confirmar'}
                            {c.route_code ? ` · ${c.route_code}` : ''}
                          </p>
                        </div>
                        <div className="flex shrink-0 items-center gap-3 text-center">
                          <div>
                            <p className="font-mono text-base font-bold tabular-nums text-foreground">{c.units.length}</p>
                            <p className="text-[10px] uppercase tracking-wide text-muted-foreground">partidas</p>
                          </div>
                          <div className="h-8 w-px bg-border" />
                          <div>
                            <p className="font-mono text-base font-bold tabular-nums text-foreground">{c.packages.length}</p>
                            <p className="text-[10px] uppercase tracking-wide text-muted-foreground">bultos</p>
                          </div>
                        </div>
                      </button>

                      {c.incidents.length > 0 && (
                        <div className="space-y-1.5 border-t px-3.5 py-2.5">
                          {c.incidents.map((ex) => (
                            <div key={ex.id} className="flex items-center justify-between gap-2 rounded-md border border-red-200 bg-red-50 px-2.5 py-1.5">
                              <span className="flex min-w-0 items-center gap-1.5 text-[11px] text-red-700">
                                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                                <span className="truncate">{ex.code} · {ex.type_label}: {ex.description}</span>
                              </span>
                              <Button variant="ghost" size="sm" className="h-6 shrink-0 px-2 text-[10px] text-red-700 hover:bg-red-100" disabled={!operar}
                                onClick={() => abrir('resolver', { incidente: ex, form: { nota: '' } })}>
                                Resolver
                              </Button>
                            </div>
                          ))}
                        </div>
                      )}

                      {open && (
                        <div className="border-t px-3.5 py-3">
                          <div className="grid gap-3 sm:grid-cols-2">
                            <div>
                              <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground"><Layers className="h-3 w-3" /> Partidas</p>
                              <div className="mt-1.5 space-y-1">
                                {c.units.map((u) => {
                                  const pkg = c.packages.find((p) => p.id === u.package_id);
                                  return (
                                    <div key={u.unit_id} className="rounded-md border bg-muted/30 px-2 py-1.5 text-[11px]">
                                      <p className="font-mono font-medium text-foreground">{u.unit_code} · {u.folio}</p>
                                      <p className="truncate text-[10px] text-muted-foreground">{u.work_name} · {u.unit_status === 'lista' ? 'liberada' : u.unit_status === 'entregada' ? 'entregada' : `en ${u.station_label}`}</p>
                                      <div className="mt-1 flex items-center gap-1.5">
                                        <span className="text-[10px] text-muted-foreground">Bulto:</span>
                                        {editable && (!pkg || pkg.status === 'abierto') && abiertos.length > 0 ? (
                                          <Select value={u.package_id ?? 'ninguno'} onValueChange={(pid) => {
                                            const destino = c.packages.find((p) => p.id === pid);
                                            if (destino) ejecutar(`/logistica/bultos/${destino.id}/unidades`, { expected_revision: destino.revision, unit_ids: [u.unit_id] }, { success: `${u.unit_code} → ${destino.code}` });
                                          }}>
                                            <SelectTrigger aria-label={`Bulto de ${u.unit_code}`} className="h-6 flex-1 text-[10px]"><SelectValue /></SelectTrigger>
                                            <SelectContent>
                                              {!u.package_id && <SelectItem value="ninguno">Sin bulto</SelectItem>}
                                              {abiertos.map((p) => <SelectItem key={p.id} value={p.id}>{p.code}</SelectItem>)}
                                            </SelectContent>
                                          </Select>
                                        ) : (
                                          <span className="font-mono text-[10px]">{pkg?.code ?? 'sin bulto'}</span>
                                        )}
                                        {editable && (!pkg || pkg.status === 'abierto') && (
                                          <Button variant="ghost" size="sm" className="h-6 px-1.5 text-[10px] text-red-700" onClick={() => abrir('retirar', { envio: c, unidad: u, form: { motivo: '' } })}>Retirar</Button>
                                        )}
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>
                            </div>
                            <div>
                              <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground"><Package className="h-3 w-3" /> Bultos</p>
                              <div className="mt-1.5 space-y-1">
                                {c.packages.map((b) => (
                                  <div key={b.id} className="rounded-md border bg-muted/30 px-2 py-1.5" data-testid={`bulto-datos-${b.code}`}>
                                    <div className="flex items-center justify-between gap-2">
                                      <p className="font-mono text-[11px] font-medium text-foreground">{b.code}</p>
                                      <span className="text-[10px] text-muted-foreground">{b.status}{b.cell_code ? ` · celda ${b.cell_code}` : ''}</span>
                                    </div>
                                    <p className="truncate text-[10px] text-muted-foreground">{b.description ?? 'Sin descripción'}{b.weight_kg ? ` · ${b.weight_kg} kg` : ''}</p>
                                    {/* Contenido y peso solo cambian con el bulto abierto (el servidor y la base lo repiten); sin
                                        logistica.operar la acción no se muestra. */}
                                    {editable && b.status === 'abierto' && (
                                      <div className="flex flex-wrap items-center gap-1">
                                        <Button variant="ghost" size="sm" className="h-6 gap-1 px-1.5 text-[10px]" data-testid={`editar-bulto-${b.code}`}
                                          onClick={() => abrir('editarBulto', { envio: c, bulto: b, form: { contenido: b.description ?? '', peso: b.weight_kg ?? '' } })}>
                                          <Pencil className="h-3 w-3" /> Editar contenido y peso
                                        </Button>
                                        {!c.units.some((u) => u.package_id === b.id) && (
                                          <Button variant="ghost" size="sm" className="h-6 px-1.5 text-[10px]" onClick={() => pedir({
                                            titulo: `¿Descartar el bulto ${b.code}?`,
                                            descripcion: 'El bulto vacío queda cancelado y ya no se puede usar; si hace falta otro, se crea uno nuevo.',
                                            confirmar: 'Descartar bulto', destructiva: true,
                                            accion: () => ejecutar(`/logistica/bultos/${b.id}/descarte`, { expected_revision: b.revision }, { success: `${b.code} descartado` }),
                                          })}>Descartar bulto vacío</Button>
                                        )}
                                      </div>
                                    )}
                                  </div>
                                ))}
                              </div>
                            </div>
                          </div>
                          {['abierta', 'resguardo'].includes(c.status) && (
                            <div className="mt-3 flex flex-wrap gap-1.5 border-t pt-3">
                              <Button variant="outline" size="sm" className="h-7 gap-1 bg-card text-[11px]" disabled={!editable}
                                onClick={() => abrir('bulto', { envio: c, form: { units: [], descripcion: '', peso: '' } })}><Plus className="h-3 w-3" /> Nuevo bulto</Button>
                              <Button variant="outline" size="sm" className="h-7 gap-1 bg-card text-[11px]" disabled={!editable}
                                onClick={() => abrir('agregar', { envio: c, form: { units: [] } })}><Layers className="h-3 w-3" /> Agregar partidas</Button>
                              <Button variant="outline" size="sm" className="h-7 gap-1 bg-card text-[11px]" disabled={!editable} data-testid={`ventana-${c.code}`}
                                onClick={() => abrir('datos', { envio: c, form: { ventana: { date: c.window_date ?? today, start: c.window_start ?? '', end: c.window_end ?? '' }, cobro: c.collect_on_delivery, direccion: c.delivery_address ?? '', notas: c.notes ?? '' } })}>
                                <CalendarClock className="h-3 w-3" /> Ventana, dirección y cobro</Button>
                              <Button variant="outline" size="sm" className="h-7 gap-1 bg-card text-[11px]" disabled={!editable}
                                onClick={() => abrir('excepcion', { envio: c, form: { tipo: tipos[0]?.code, detalle: '' } })}><AlertTriangle className="h-3 w-3" /> Registrar excepción</Button>
                              <Button variant="outline" size="sm" className="h-7 gap-1 bg-card text-[11px] text-red-700" disabled={!editable}
                                onClick={() => abrir('cancelar', { envio: c, form: { motivo: '' } })}><Ban className="h-3 w-3" /> Cancelar envío</Button>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
            <p className="mt-4 text-center text-[11px] text-muted-foreground">{filtered.length} consolidaciones activas o entregadas en los últimos 7 días</p>
          </div>

          {/* Diálogos de acciones */}
          <FormDialog open={dialog?.tipo === 'crear'} onOpenChange={(o) => !o && cerrar()} title="Crear envío" busy={busy} submitLabel="Crear envío" onSubmit={crearEnvio}
            description={dialog?.grupo ? `${dialog.grupo.customer_name}: se crea un bulto abierto con la receta de empaque vigente.` : ''}
            disabled={!form.units?.length}>
            {dialog?.grupo && (
              <>
                <Campo label="Partidas (UP liberadas)">
                  <div className="space-y-1 rounded-md border p-2">
                    {dialog.grupo.units.map((u) => (
                      <label key={u.unit_id} className="flex items-center gap-2 text-[12px]">
                        <Checkbox checked={form.units?.includes(u.unit_id)} onCheckedChange={(v) => setForm((f) => ({ ...f, units: v ? [...f.units, u.unit_id] : f.units.filter((x) => x !== u.unit_id) }))} />
                        <span className="font-mono">{u.unit_code}</span> · {u.folio} · {u.work_name}
                      </label>
                    ))}
                  </div>
                </Campo>
                <VentanaCampos value={form.ventana} onChange={(ventana) => setForm((f) => ({ ...f, ventana }))} ventanas={ventanas} sugerencia={textoSugerencia} />
                <label className="flex items-center gap-2 text-[12px]"><Checkbox checked={Boolean(form.cobro)} onCheckedChange={(v) => setForm((f) => ({ ...f, cobro: Boolean(v) }))} /> Cobro en entrega (el mensajero registra el efectivo recibido)</label>
                <Campo label="Notas"><Textarea value={form.notas ?? ''} onChange={(e) => setForm((f) => ({ ...f, notas: e.target.value }))} className="min-h-[60px] text-xs" /></Campo>
              </>
            )}
          </FormDialog>

          <FormDialog open={dialog?.tipo === 'datos'} onOpenChange={(o) => !o && cerrar()} title={`Datos del envío ${dialog?.envio?.code ?? ''}`} busy={busy}
            onSubmit={async () => listo(await ejecutar(`/logistica/envios/${dialog.envio.id}/datos`, { expected_revision: dialog.envio.revision, ...ventanaBody(form.ventana),
              collect_on_delivery: Boolean(form.cobro), delivery_address: form.direccion?.trim() || null, notes: form.notas?.trim() || null }, { success: 'Envío actualizado' }))}>
            {form.ventana && <VentanaCampos value={form.ventana} onChange={(ventana) => setForm((f) => ({ ...f, ventana }))} ventanas={ventanas} />}
            <Campo label="Dirección de entrega del envío" hint="Copia del perfil del cliente al consolidar; corregirla aquí no cambia el maestro de Dentistas.">
              <Textarea value={form.direccion ?? ''} onChange={(e) => setForm((f) => ({ ...f, direccion: e.target.value }))} className="min-h-[50px] text-xs" />
            </Campo>
            <label className="flex items-center gap-2 text-[12px]"><Checkbox checked={Boolean(form.cobro)} onCheckedChange={(v) => setForm((f) => ({ ...f, cobro: Boolean(v) }))} /> Cobro en entrega</label>
            <Campo label="Notas"><Textarea value={form.notas ?? ''} onChange={(e) => setForm((f) => ({ ...f, notas: e.target.value }))} className="min-h-[50px] text-xs" /></Campo>
          </FormDialog>

          <FormDialog open={dialog?.tipo === 'bulto'} onOpenChange={(o) => !o && cerrar()} title={`Nuevo bulto en ${dialog?.envio?.code ?? ''}`} busy={busy} submitLabel="Crear bulto"
            onSubmit={async () => listo(await ejecutar(`/logistica/envios/${dialog.envio.id}/bultos`, { expected_revision: dialog.envio.revision, unit_ids: form.units,
              ...(form.descripcion?.trim() ? { description: form.descripcion.trim() } : {}), ...(form.peso?.trim() ? { weight_kg: form.peso.trim() } : {}) },
              { success: (x) => `${x.package_code} creado` }))}>
            <Campo label="Mover partidas al bulto (de bultos abiertos)">
              <div className="space-y-1 rounded-md border p-2">
                {dialog?.envio?.units.filter((u) => { const p = dialog.envio.packages.find((x) => x.id === u.package_id); return !p || p.status === 'abierto'; }).map((u) => (
                  <label key={u.unit_id} className="flex items-center gap-2 text-[12px]">
                    <Checkbox checked={form.units?.includes(u.unit_id)} onCheckedChange={(v) => setForm((f) => ({ ...f, units: v ? [...f.units, u.unit_id] : f.units.filter((x) => x !== u.unit_id) }))} />
                    <span className="font-mono">{u.unit_code}</span> · {u.folio}
                  </label>
                ))}
              </div>
            </Campo>
            <Campo label="Contenido"><Input value={form.descripcion ?? ''} onChange={(e) => setForm((f) => ({ ...f, descripcion: e.target.value }))} className="h-9 text-xs" /></Campo>
            <Campo label="Peso (kg)" hint="Hasta 3 decimales"><Input value={form.peso ?? ''} onChange={(e) => setForm((f) => ({ ...f, peso: e.target.value }))} className="h-9 text-xs" inputMode="decimal" /></Campo>
          </FormDialog>

          {/* Contenido y peso de un bulto abierto. Mismas reglas que el esquema del servidor (datosBulto.js); solo viajan los
              campos que cambian (vacío = borrar). Si otro usuario cambió el bulto (409 REVISION_CAMBIO) el formulario se
              cierra y la vista se recarga con el dato vigente; cualquier otro rechazo del servidor queda a la vista. */}
          <FormDialog open={dialog?.tipo === 'editarBulto'} onOpenChange={(o) => !o && cerrar()} title={`Contenido y peso de ${dialog?.bulto?.code ?? ''}`} busy={busy}
            description="Solo mientras el bulto está abierto (antes de sellar). Un campo vacío se borra."
            disabled={Boolean(errorContenido(form.contenido) || errorPeso(form.peso)) || !Object.keys(cambiosBulto(dialog?.bulto, form)).length}
            onSubmit={async () => listo(await ejecutar(`/logistica/bultos/${dialog.bulto.id}/datos`, { expected_revision: dialog.bulto.revision, ...cambiosBulto(dialog.bulto, form) },
              { success: `${dialog.bulto.code}: contenido y peso guardados`, onError: (e) => { if (e.code === 'REVISION_CAMBIO') cerrar(); } }))}>
            <Campo label="Contenido" htmlFor="bulto-contenido" hint={`Opcional · hasta ${CONTENIDO_MAX} caracteres.`}>
              <Input id="bulto-contenido" value={form.contenido ?? ''} onChange={(e) => setForm((f) => ({ ...f, contenido: e.target.value }))} className="h-9 text-xs"
                aria-invalid={Boolean(errorContenido(form.contenido))} data-testid="bulto-contenido" />
              {errorContenido(form.contenido) && <p className="text-[11px] text-red-700" data-testid="bulto-contenido-error">{errorContenido(form.contenido)}</p>}
            </Campo>
            <Campo label="Peso (kg)" htmlFor="bulto-peso" hint="Opcional · mayor que cero, hasta 5 enteros y 3 decimales.">
              <Input id="bulto-peso" value={form.peso ?? ''} onChange={(e) => setForm((f) => ({ ...f, peso: e.target.value }))} className="h-9 text-xs" inputMode="decimal"
                aria-invalid={Boolean(errorPeso(form.peso))} data-testid="bulto-peso" />
              {errorPeso(form.peso) && <p className="text-[11px] text-red-700" data-testid="bulto-peso-error">{errorPeso(form.peso)}</p>}
            </Campo>
          </FormDialog>

          <FormDialog open={dialog?.tipo === 'agregar'} onOpenChange={(o) => !o && cerrar()} title={`Agregar partidas a ${dialog?.envio?.code ?? ''}`} busy={busy} disabled={!form.units?.length}
            onSubmit={async () => listo(await ejecutar(`/logistica/envios/${dialog.envio.id}/unidades`, { expected_revision: dialog.envio.revision, agregar: form.units },
              { success: (x) => `Agregadas: ${x.agregadas.join(', ')}` }))}>
            {(() => {
              const grupo = d.candidatos.find((g) => g.customer_id === dialog?.envio?.customer_id);
              if (!grupo) return <p className="text-xs text-muted-foreground">No hay UP liberadas del mismo cliente sin consolidar.</p>;
              return (
                <div className="space-y-1 rounded-md border p-2">
                  {grupo.units.map((u) => (
                    <label key={u.unit_id} className="flex items-center gap-2 text-[12px]">
                      <Checkbox checked={form.units?.includes(u.unit_id)} onCheckedChange={(v) => setForm((f) => ({ ...f, units: v ? [...f.units, u.unit_id] : f.units.filter((x) => x !== u.unit_id) }))} />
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
              { success: `${dialog.unidad.unit_code} retirada de ${dialog.envio.code}` }))}>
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
            description="Las UP vuelven a quedar disponibles para consolidar; los bultos se cancelan y liberan su celda." disabled={!form.motivo?.trim()}
            onSubmit={async () => listo(await ejecutar(`/logistica/envios/${dialog.envio.id}/cancelacion`, { expected_revision: dialog.envio.revision, motivo: form.motivo.trim() },
              { success: `${dialog.envio.code} cancelado` }))}>
            <Campo label="Motivo (obligatorio)"><Textarea value={form.motivo ?? ''} onChange={(e) => setForm((f) => ({ ...f, motivo: e.target.value }))} className="min-h-[60px] text-xs" /></Campo>
          </FormDialog>
        </div>
      )}
    </VistaApi>
    {confirmacion}
    </>
  );
};

export default Consolidador;
