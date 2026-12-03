import { useMemo, useState } from 'react';
import {
  ClipboardCheck,
  Search,
  RotateCcw,
  CheckCircle2,
  Undo2,
  Camera,
  Info,
  Plus,
  Link2,
  Unlink,
  Inbox,
  Truck,
  AlertTriangle,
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { toast } from 'sonner';
import { useApiQuery, useCommand } from '@/lib/useApi';
import { describeError } from '@/lib/api';
import { useConfirmar } from '@/components/ui/confirmar';
import { cn } from '@/lib/utils';
import { VistaApi, EntregaBadge, ResguardoAviso, DotBadge, EmptyState, ReglasAviso, FormDialog, Campo, money, fechaHora, useLogistica, useAccion } from './shared';
import { RECOLECCION_ESTADOS } from './constantes';

const CIERRE = {
  cerrado: { label: 'Cerrado', tone: 'emerald' },
  pendiente: { label: 'Pendiente', tone: 'amber' },
};

// ── Entrada: recolecciones de impresiones/modelos. NUNCA crea órdenes (la captura vive en Órdenes): vincula órdenes
// existentes del mismo cliente o la deja pendiente de vincular.
function Recolecciones() {
  const { opciones, permisos, today } = useLogistica();
  const [fecha, setFecha] = useState(today ?? '');
  const [estado, setEstado] = useState('all');
  const [pendientes, setPendientes] = useState(false);
  const qs = new URLSearchParams({ ...(fecha && !pendientes ? { fecha } : {}), ...(estado !== 'all' ? { estado } : {}), ...(pendientes ? { pendientes_vincular: '1' } : {}) });
  const query = useApiQuery(`/logistica/recolecciones?${qs}`);
  const { ejecutar, busy } = useAccion(query.reload);
  const [dialog, setDialog] = useState(null);
  const [form, setForm] = useState({});
  const operar = Boolean(permisos.operar);
  const candidatas = useApiQuery(dialog?.tipo === 'vincular' ? `/logistica/recolecciones/${dialog.rc.id}/ordenes-candidatas` : null);
  const abrir = (tipo, rc, f = {}) => { setDialog({ tipo, rc }); setForm(f); };
  const listo = (r) => { if (r) { setDialog(null); setForm({}); } };
  const cliente = opciones?.customers?.find((c) => c.id === form.cliente);

  return (
    <VistaApi query={query} label="Cargando recolecciones…" restrictedTitle="Recolecciones restringidas">
      {(d) => (
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="flex shrink-0 flex-wrap items-center gap-2 border-b bg-card px-4 py-2.5 sm:px-5">
            <Input type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} className="h-8 w-[150px] text-xs" disabled={pendientes} aria-label="Fecha de las recolecciones" data-testid="recolecciones-fecha" />
            <Select value={estado} onValueChange={setEstado}>
              <SelectTrigger aria-label="Filtrar por estado" className="h-8 w-[170px] text-xs"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todos los estados</SelectItem>
                {Object.entries(RECOLECCION_ESTADOS).map(([k, v]) => <SelectItem key={k} value={k}>{v.label}</SelectItem>)}
              </SelectContent>
            </Select>
            <Button variant={pendientes ? 'default' : 'outline'} size="sm" className="h-8 gap-1.5 text-xs" onClick={() => setPendientes((x) => !x)}>
              <Link2 className="h-3.5 w-3.5" /> Pendientes de vincular
            </Button>
            <Button size="sm" className="ml-auto h-8 gap-1.5 text-xs" disabled={!operar} data-testid="nueva-recoleccion"
              onClick={() => abrir('nueva', null, { cliente: '', fecha: today, inicio: '', fin: '', mensajero: 'ninguno', casos: '', notas: '' })}>
              <Plus className="h-3.5 w-3.5" /> Programar recolección
            </Button>
          </div>
          <div className="flex shrink-0 items-start gap-2 border-b bg-muted/20 px-4 py-2 sm:px-5">
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary/70" />
            <p className="text-[11px] text-muted-foreground">
              <span className="font-medium">Entrada física</span> de impresiones y modelos desde la clínica. Registrar una recolección <span className="font-medium">no crea órdenes</span>:
              la orden se captura en Órdenes y aquí solo se vincula (mismo cliente) o queda pendiente de vincular. La estación Recepción de Producción es otra etapa.
            </p>
          </div>
          <div className="min-h-0 flex-1 overflow-auto">
            {d.items.length === 0 ? (
              <EmptyState icon={Inbox} title="Sin recolecciones" description={pendientes ? 'No hay recolecciones recibidas pendientes de vincular.' : 'No hay recolecciones con estos filtros.'} />
            ) : (
              <Table>
                <TableHeader className="sticky top-0 bg-card">
                  <TableRow>
                    <TableHead className="text-xs">Recolección</TableHead>
                    <TableHead className="text-xs">Clínica / cliente</TableHead>
                    <TableHead className="text-xs">Fecha · ventana</TableHead>
                    <TableHead className="text-xs">Mensajero</TableHead>
                    <TableHead className="text-center text-xs">Casos</TableHead>
                    <TableHead className="text-xs">Estado</TableHead>
                    <TableHead className="text-xs">Órdenes vinculadas</TableHead>
                    <TableHead className="text-right text-xs">Acciones</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {d.items.map((rc) => (
                    <TableRow key={rc.id} data-testid={`rc-${rc.code}`}>
                      <TableCell className="font-mono text-[11px]">{rc.code}</TableCell>
                      <TableCell className="text-[12px]">
                        <p className="font-medium">{rc.origin_name}</p>
                        <p className="text-[10px] text-muted-foreground">{rc.address ?? 'Sin dirección'}</p>
                        {rc.incidents.map((i) => (
                          <p key={i.id} className="flex items-center gap-1 text-[10px] text-red-700">
                            <AlertTriangle className="h-3 w-3 shrink-0" /> {i.code}: {i.description}
                            {operar && (
                              <button type="button" className="ml-1 font-semibold underline" data-testid={`resolver-${i.code}`}
                                onClick={() => abrir('resolver', rc, { incidencia: i, nota: '' })}>Resolver</button>
                            )}
                          </p>
                        ))}
                      </TableCell>
                      <TableCell className="font-mono text-[11px]">{rc.pickup_date}{rc.window_start ? ` · ${rc.window_start}–${rc.window_end}` : ''}</TableCell>
                      <TableCell className="text-[11px]">{rc.courier ?? <span className="text-amber-700">Por confirmar</span>}</TableCell>
                      <TableCell className="text-center font-mono text-[11px]">
                        {rc.received_cases ?? '—'} / {rc.collected_cases ?? '—'} / {rc.expected_cases ?? '—'}
                        <p className="font-sans text-[10px] text-muted-foreground">recibidos / recogidos / esperados</p>
                      </TableCell>
                      <TableCell><DotBadge tone={RECOLECCION_ESTADOS[rc.status]?.tone}>{RECOLECCION_ESTADOS[rc.status]?.label}</DotBadge></TableCell>
                      <TableCell className="text-[11px]">
                        {rc.orders.length === 0 ? <span className="text-amber-700">{rc.status === 'recibida' ? 'Pendiente de vincular' : '—'}</span> : rc.orders.map((o) => (
                          <span key={o.link_id} className="mr-1 inline-flex items-center gap-1 rounded border bg-muted/30 px-1.5 py-0.5 font-mono text-[10px]">
                            {o.folio}
                            {operar && rc.status !== 'cancelada' && (
                              <button type="button" title="Desvincular" onClick={() => abrir('desvincular', rc, { orden: o, motivo: '' })}><Unlink className="h-3 w-3 text-red-700" /></button>
                            )}
                          </span>
                        ))}
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex flex-wrap items-center justify-end gap-1">
                          {rc.status === 'programada' && (
                            <Button variant="ghost" size="sm" className="h-7 px-2 text-[10px]" disabled={!operar}
                              onClick={() => abrir('editar', rc, { fecha: rc.pickup_date, inicio: rc.window_start ?? '', fin: rc.window_end ?? '', mensajero: rc.courier_staff_id ?? 'ninguno', casos: String(rc.expected_cases ?? '') })}>Editar</Button>
                          )}
                          {rc.status === 'programada' && (
                            <Button variant="ghost" size="sm" className="h-7 px-2 text-[10px]" disabled={!operar || busy || !rc.courier_staff_id}
                              onClick={() => ejecutar(`/logistica/recolecciones/${rc.id}/estado`, { expected_revision: rc.revision, status: 'en_ruta' }, { success: `${rc.code} en ruta` })}>
                              <Truck className="mr-1 h-3 w-3" /> En ruta</Button>
                          )}
                          {rc.status === 'en_ruta' && (
                            <Button variant="ghost" size="sm" className="h-7 px-2 text-[10px]" disabled={!operar} onClick={() => abrir('recolectada', rc, { casos: String(rc.expected_cases ?? '') })}>Recolectada</Button>
                          )}
                          {['programada', 'recolectada'].includes(rc.status) && (
                            <Button variant="ghost" size="sm" className="h-7 px-2 text-[10px] text-emerald-700" disabled={!operar} data-testid={`recibir-${rc.code}`}
                              onClick={() => abrir('recibir', rc, { casos: String(rc.collected_cases ?? rc.expected_cases ?? ''), motivo: '' })}>
                              <CheckCircle2 className="mr-1 h-3 w-3" /> Recibir</Button>
                          )}
                          {rc.status !== 'cancelada' && (
                            <Button variant="ghost" size="sm" className="h-7 px-2 text-[10px]" disabled={!operar} data-testid={`vincular-${rc.code}`} onClick={() => abrir('vincular', rc, { orden: '' })}>
                              <Link2 className="mr-1 h-3 w-3" /> Vincular orden</Button>
                          )}
                          {['programada', 'en_ruta', 'recolectada'].includes(rc.status) && (
                            <Button variant="ghost" size="sm" className="h-7 px-2 text-[10px]" disabled={!operar}
                              onClick={() => abrir('incidencia', rc, { tipo: opciones?.incident_types?.[0]?.code, detalle: '' })}>Incidencia</Button>
                          )}
                          {['programada', 'en_ruta'].includes(rc.status) && (
                            <Button variant="ghost" size="sm" className="h-7 px-2 text-[10px] text-red-700" disabled={!operar} onClick={() => abrir('cancelar', rc, { motivo: '' })}>Cancelar</Button>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </div>

          <FormDialog open={dialog?.tipo === 'nueva'} onOpenChange={(o) => !o && setDialog(null)} title="Programar recolección" busy={busy} submitLabel="Programar"
            description="Entrada de impresiones o modelos. La dirección se toma del perfil del cliente (Dentistas) salvo que la corrijas aquí." disabled={!form.cliente || !form.fecha}
            onSubmit={async () => listo(await ejecutar('/logistica/recolecciones', { customer_id: form.cliente, pickup_date: form.fecha,
              ...(form.inicio && form.fin ? { window_start: form.inicio, window_end: form.fin } : {}), ...(form.mensajero !== 'ninguno' ? { courier_staff_id: form.mensajero } : {}),
              ...(form.casos ? { expected_cases: Number(form.casos) } : {}), ...(form.direccion?.trim() ? { address: form.direccion.trim() } : {}), notes: form.notas?.trim() || null },
              { success: (x) => `${x.pickup_code} programada` }))}>
            <Campo label="Cliente (clínica o dentista independiente)">
              <Select value={form.cliente} onValueChange={(cliente) => setForm((f) => ({ ...f, cliente }))}>
                <SelectTrigger className="h-9 text-xs" data-testid="recoleccion-cliente"><SelectValue placeholder="Selecciona" /></SelectTrigger>
                <SelectContent>{(opciones?.customers ?? []).map((c) => <SelectItem key={c.id} value={c.id}>{c.name}{c.code ? ` · ${c.code}` : ''}</SelectItem>)}</SelectContent>
              </Select>
            </Campo>
            {cliente && <p className="text-[10px] text-muted-foreground">Dirección: {cliente.address ?? 'sin registrar'} · horario {cliente.schedule ?? '—'} · zona {cliente.zone_code ?? '—'}</p>}
            <div className="grid grid-cols-3 gap-3">
              <Campo label="Fecha"><Input type="date" value={form.fecha ?? ''} onChange={(e) => setForm((f) => ({ ...f, fecha: e.target.value }))} className="h-9 text-xs" /></Campo>
              <Campo label="Desde"><Input type="time" value={form.inicio ?? ''} onChange={(e) => setForm((f) => ({ ...f, inicio: e.target.value }))} className="h-9 text-xs" /></Campo>
              <Campo label="Hasta"><Input type="time" value={form.fin ?? ''} onChange={(e) => setForm((f) => ({ ...f, fin: e.target.value }))} className="h-9 text-xs" /></Campo>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Campo label="Mensajero">
                <Select value={form.mensajero} onValueChange={(mensajero) => setForm((f) => ({ ...f, mensajero }))}>
                  <SelectTrigger className="h-9 text-xs"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ninguno">Por confirmar</SelectItem>
                    {(opciones?.couriers ?? []).map((m) => <SelectItem key={m.id} value={m.id}>{m.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              </Campo>
              <Campo label="Casos esperados"><Input type="number" min="1" max="500" value={form.casos ?? ''} onChange={(e) => setForm((f) => ({ ...f, casos: e.target.value }))} className="h-9 text-xs" /></Campo>
            </div>
            <Campo label="Dirección (opcional, si difiere)"><Input value={form.direccion ?? ''} onChange={(e) => setForm((f) => ({ ...f, direccion: e.target.value }))} className="h-9 text-xs" /></Campo>
            <Campo label="Notas"><Textarea value={form.notas ?? ''} onChange={(e) => setForm((f) => ({ ...f, notas: e.target.value }))} className="min-h-[50px] text-xs" /></Campo>
          </FormDialog>

          <FormDialog open={dialog?.tipo === 'editar'} onOpenChange={(o) => !o && setDialog(null)} title={`Editar ${dialog?.rc?.code ?? ''}`} busy={busy}
            onSubmit={async () => listo(await ejecutar(`/logistica/recolecciones/${dialog.rc.id}/datos`, { expected_revision: dialog.rc.revision, pickup_date: form.fecha,
              window_start: form.inicio || null, window_end: form.fin || null, courier_staff_id: form.mensajero === 'ninguno' ? null : form.mensajero,
              expected_cases: form.casos ? Number(form.casos) : null }, { success: 'Recolección actualizada' }))}>
            <div className="grid grid-cols-3 gap-3">
              <Campo label="Fecha"><Input type="date" value={form.fecha ?? ''} onChange={(e) => setForm((f) => ({ ...f, fecha: e.target.value }))} className="h-9 text-xs" /></Campo>
              <Campo label="Desde"><Input type="time" value={form.inicio ?? ''} onChange={(e) => setForm((f) => ({ ...f, inicio: e.target.value }))} className="h-9 text-xs" /></Campo>
              <Campo label="Hasta"><Input type="time" value={form.fin ?? ''} onChange={(e) => setForm((f) => ({ ...f, fin: e.target.value }))} className="h-9 text-xs" /></Campo>
            </div>
            <Campo label="Mensajero">
              <Select value={form.mensajero} onValueChange={(mensajero) => setForm((f) => ({ ...f, mensajero }))}>
                <SelectTrigger className="h-9 text-xs"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="ninguno">Por confirmar</SelectItem>
                  {(opciones?.couriers ?? []).map((m) => <SelectItem key={m.id} value={m.id}>{m.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </Campo>
            <Campo label="Casos esperados"><Input type="number" min="1" max="500" value={form.casos ?? ''} onChange={(e) => setForm((f) => ({ ...f, casos: e.target.value }))} className="h-9 text-xs" /></Campo>
          </FormDialog>

          <FormDialog open={dialog?.tipo === 'recolectada'} onOpenChange={(o) => !o && setDialog(null)} title={`Recolectada · ${dialog?.rc?.code ?? ''}`} busy={busy} disabled={form.casos === ''}
            onSubmit={async () => listo(await ejecutar(`/logistica/recolecciones/${dialog.rc.id}/estado`, { expected_revision: dialog.rc.revision, status: 'recolectada', cases: Number(form.casos) },
              { success: `${dialog.rc.code} recolectada` }))}>
            <Campo label="Casos recogidos"><Input type="number" min="0" max="500" value={form.casos ?? ''} onChange={(e) => setForm((f) => ({ ...f, casos: e.target.value }))} className="h-9 text-xs" /></Campo>
          </FormDialog>

          <FormDialog open={dialog?.tipo === 'recibir'} onOpenChange={(o) => !o && setDialog(null)} title={`Recibir en el laboratorio · ${dialog?.rc?.code ?? ''}`} busy={busy} submitLabel="Registrar recepción"
            description={dialog?.rc ? `Esperados: ${dialog.rc.collected_cases ?? dialog.rc.expected_cases ?? '—'} caso(s). Si cuentas otro número, explica la diferencia.` : ''} disabled={form.casos === ''}
            onSubmit={async () => listo(await ejecutar(`/logistica/recolecciones/${dialog.rc.id}/estado`, { expected_revision: dialog.rc.revision, status: 'recibida', cases: Number(form.casos),
              ...(form.motivo?.trim() ? { motivo: form.motivo.trim() } : {}) }, { success: `${dialog.rc.code} recibida` }))}>
            <Campo label="Casos recibidos"><Input type="number" min="0" max="500" value={form.casos ?? ''} onChange={(e) => setForm((f) => ({ ...f, casos: e.target.value }))} className="h-9 text-xs" data-testid="recibir-casos" /></Campo>
            <Campo label="Motivo de la diferencia (si aplica)"><Textarea value={form.motivo ?? ''} onChange={(e) => setForm((f) => ({ ...f, motivo: e.target.value }))} className="min-h-[50px] text-xs" /></Campo>
          </FormDialog>

          <FormDialog open={dialog?.tipo === 'vincular'} onOpenChange={(o) => !o && setDialog(null)} title={`Vincular orden a ${dialog?.rc?.code ?? ''}`} busy={busy} submitLabel="Vincular"
            description="Solo órdenes ya capturadas del mismo cliente. Para una orden nueva, captúrala primero en Órdenes." disabled={!form.orden}
            onSubmit={async () => listo(await ejecutar(`/logistica/recolecciones/${dialog.rc.id}/ordenes`, { expected_revision: dialog.rc.revision, order_id: form.orden, accion: 'vincular' },
              { success: (x) => `${x.folio} vinculada` }))}>
            {candidatas.loading ? <p className="text-xs text-muted-foreground">Cargando órdenes del cliente…</p> : (candidatas.data?.items ?? []).length === 0 ? (
              <p className="text-xs text-muted-foreground">El cliente no tiene órdenes abiertas sin vincular a esta recolección.</p>
            ) : (
              <Campo label="Orden">
                <Select value={form.orden} onValueChange={(orden) => setForm((f) => ({ ...f, orden }))}>
                  <SelectTrigger className="h-9 text-xs" data-testid="vincular-orden"><SelectValue placeholder="Selecciona la orden" /></SelectTrigger>
                  <SelectContent>{candidatas.data.items.map((o) => <SelectItem key={o.order_id} value={o.order_id}>{o.folio} · {o.dentist_name} · {o.works}</SelectItem>)}</SelectContent>
                </Select>
              </Campo>
            )}
          </FormDialog>

          <FormDialog open={dialog?.tipo === 'desvincular'} onOpenChange={(o) => !o && setDialog(null)} title={`Desvincular ${form.orden?.folio ?? ''}`} busy={busy} destructive submitLabel="Desvincular"
            disabled={!form.motivo?.trim()}
            onSubmit={async () => listo(await ejecutar(`/logistica/recolecciones/${dialog.rc.id}/ordenes`, { expected_revision: dialog.rc.revision, order_id: form.orden.order_id,
              accion: 'desvincular', motivo: form.motivo.trim() }, { success: `${form.orden.folio} desvinculada` }))}>
            <Campo label="Motivo (obligatorio)"><Textarea value={form.motivo ?? ''} onChange={(e) => setForm((f) => ({ ...f, motivo: e.target.value }))} className="min-h-[50px] text-xs" /></Campo>
          </FormDialog>

          <FormDialog open={dialog?.tipo === 'incidencia'} onOpenChange={(o) => !o && setDialog(null)} title={`Incidencia en ${dialog?.rc?.code ?? ''}`} busy={busy} destructive submitLabel="Registrar"
            disabled={!form.detalle?.trim() || !form.tipo}
            onSubmit={async () => listo(await ejecutar('/logistica/incidencias', { stage: 'recoleccion', pickup_id: dialog.rc.id, expected_revision: dialog.rc.revision, type_code: form.tipo,
              description: form.detalle.trim() }, { success: (x) => `${x.incident_code} registrada` }))}>
            <Campo label="Tipo">
              <Select value={form.tipo} onValueChange={(tipo) => setForm((f) => ({ ...f, tipo }))}>
                <SelectTrigger className="h-9 text-xs"><SelectValue /></SelectTrigger>
                <SelectContent>{(opciones?.incident_types ?? []).map((t) => <SelectItem key={t.code} value={t.code}>{t.label}</SelectItem>)}</SelectContent>
              </Select>
            </Campo>
            <Campo label="Detalle"><Textarea value={form.detalle ?? ''} onChange={(e) => setForm((f) => ({ ...f, detalle: e.target.value }))} className="min-h-[50px] text-xs" /></Campo>
          </FormDialog>

          <FormDialog open={dialog?.tipo === 'resolver'} onOpenChange={(o) => !o && setDialog(null)} title={`Resolver ${form.incidencia?.code ?? ''}`} busy={busy} submitLabel="Resolver"
            description={form.incidencia?.description} disabled={!form.nota?.trim()}
            onSubmit={async () => listo(await ejecutar(`/logistica/incidencias/${form.incidencia.id}/resolucion`, { expected_revision: form.incidencia.revision, resolution: form.nota.trim() },
              { success: `${form.incidencia.code} resuelta` }))}>
            <Campo label="Resolución (obligatoria)"><Textarea value={form.nota ?? ''} onChange={(e) => setForm((f) => ({ ...f, nota: e.target.value }))} className="min-h-[50px] text-xs" /></Campo>
          </FormDialog>

          <FormDialog open={dialog?.tipo === 'cancelar'} onOpenChange={(o) => !o && setDialog(null)} title={`Cancelar ${dialog?.rc?.code ?? ''}`} busy={busy} destructive submitLabel="Cancelar recolección"
            disabled={!form.motivo?.trim()}
            onSubmit={async () => listo(await ejecutar(`/logistica/recolecciones/${dialog.rc.id}/estado`, { expected_revision: dialog.rc.revision, status: 'cancelada', motivo: form.motivo.trim() },
              { success: `${dialog.rc.code} cancelada` }))}>
            <Campo label="Motivo (obligatorio)"><Textarea value={form.motivo ?? ''} onChange={(e) => setForm((f) => ({ ...f, motivo: e.target.value }))} className="min-h-[50px] text-xs" /></Campo>
          </FormDialog>
        </div>
      )}
    </VistaApi>
  );
}

// ── Salida: acuse de entrega por salida a ruta (Recepción final del prototipo).
function Acuses() {
  const { permisos } = useLogistica();
  const query = useApiQuery('/logistica/acuses');
  const { ejecutar, busy } = useAccion(query.reload);
  // H-116: cerrar un acuse pide confirmación (no se deshace); el servidor exige entregados + devueltos = cargados.
  const { pedir, confirmacion } = useConfirmar();
  const [search, setSearch] = useState('');
  const [estadoFiltro, setEstadoFiltro] = useState('all');
  const [devolver, setDevolver] = useState(null);
  const [motivo, setMotivo] = useState('');
  const [subiendo, setSubiendo] = useState(false);
  const { subirArchivo } = useCommand();
  const operar = Boolean(permisos.operar);

  const items = useMemo(() => query.data?.items ?? [], [query.data]);
  // DV-1201-08: «no entregado» exige la foto de la parada. Tras subirla la lista se recarga y el acuse trae su cuenta al día.
  const acuseDevolver = devolver ? items.find((x) => x.id === devolver.id) ?? devolver : null;
  const subirEvidencia = async (r, file) => {
    if (!file) return;
    setSubiendo(true);
    try {
      await subirArchivo({ entidad: 'envio', id: r.shipment_id, file, visibilidad: 'interna', categoria: 'evidencia_entrega' });
      toast.success(`Evidencia adjunta a ${r.shipment_code}`, { description: file.name });
      await query.reload();
    } catch (e) {
      toast.error(describeError(e));
    } finally {
      setSubiendo(false);
    }
  };
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((r) => {
      if (estadoFiltro !== 'all' && r.status !== estadoFiltro) return false;
      if (q) return [r.code, r.shipment_code, ...(r.folios ?? []), r.destino, r.route_code].join(' ').toLowerCase().includes(q);
      return true;
    });
  }, [items, search, estadoFiltro]);
  const hasFilters = search.trim() !== '' || estadoFiltro !== 'all';
  const clear = () => { setSearch(''); setEstadoFiltro('all'); };

  return (
    <>
    <VistaApi query={query} label="Cargando acuses de entrega…" restrictedTitle="Recepción restringida">
      {(d) => (
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="flex shrink-0 flex-wrap items-center gap-2 border-b bg-card px-4 py-2.5 sm:px-5">
            <div className="relative min-w-[200px] flex-1">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar acuse, envío, folio o ruta…" className="h-8 pl-8 text-xs" />
            </div>
            <Select value={estadoFiltro} onValueChange={setEstadoFiltro}>
              <SelectTrigger aria-label="Filtrar por estado" className="h-8 w-[180px] text-xs"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todos los estados</SelectItem>
                <SelectItem value="en_ruta">En ruta (pendiente)</SelectItem>
                <SelectItem value="entregado">Entregado</SelectItem>
                <SelectItem value="parcial">Parcial</SelectItem>
                <SelectItem value="devuelto">Devuelto</SelectItem>
                <SelectItem value="incidencia">Incidencia</SelectItem>
              </SelectContent>
            </Select>
            {hasFilters && <Button variant="ghost" size="sm" className="h-8 gap-1.5 px-2 text-xs text-muted-foreground" onClick={clear}><RotateCcw className="h-3 w-3" /> Limpiar</Button>}
          </div>

          <ReglasAviso reglas={['Acuse de entrega ≠ recepción de compras', 'Entregado no significa pagado', 'Devoluciones con motivo', 'Cierre solo cuando bultos = recibidos + devueltos']} />

          <div className="min-h-0 flex-1 overflow-auto">
            {filtered.length === 0 ? (
              <EmptyState icon={ClipboardCheck} title={hasFilters ? 'Ningún acuse coincide con los filtros' : 'Sin acuses de entrega'}
                description="Cada salida a ruta (Escanear en Mensajero) genera un acuse que se cierra al entregar o devolver todos sus bultos." />
            ) : (
              <Table>
                <TableHeader className="sticky top-0 bg-card">
                  <TableRow>
                    <TableHead className="text-xs">Acuse · folio</TableHead>
                    <TableHead className="text-xs">Destino</TableHead>
                    <TableHead className="text-xs">Ruta</TableHead>
                    <TableHead className="text-center text-xs">Bultos / Recibidos</TableHead>
                    <TableHead className="text-xs">Estado</TableHead>
                    <TableHead className="text-right text-xs">Cobro</TableHead>
                    <TableHead className="text-xs">Evidencia</TableHead>
                    <TableHead className="text-xs">Cierre</TableHead>
                    <TableHead className="text-right text-xs">Acciones</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filtered.map((r) => (
                    <TableRow key={r.id} data-testid={`acuse-${r.code}`}>
                      <TableCell className="font-mono text-[11px] text-muted-foreground">{r.code}<p className="text-foreground">{(r.folios ?? []).join(', ')}</p><p>{r.shipment_code}</p></TableCell>
                      <TableCell className="text-[12px] font-medium text-foreground">{r.destino}<p className="text-[10px] font-normal text-muted-foreground">Recibe: {r.received_by ?? '—'}</p><ResguardoAviso resguardo={r.resguardo} className="mt-1 font-normal" /></TableCell>
                      <TableCell className="font-mono text-[11px] text-foreground/80">{r.route_code}<p className="font-sans text-[10px] text-muted-foreground">{r.courier}</p></TableCell>
                      <TableCell className="text-center font-mono text-[11px] tabular-nums">
                        <span className={cn(r.delivered_count < r.packages_count && r.delivered_count > 0 ? 'text-violet-600' : 'text-foreground')}>{r.delivered_count}/{r.packages_count}</span>
                        {r.returned_count > 0 && <p className="text-[10px] text-orange-700">{r.returned_count} devuelto(s)</p>}
                      </TableCell>
                      <TableCell><EntregaBadge estado={r.status} /></TableCell>
                      <TableCell className="text-right font-mono text-[12px] tabular-nums">
                        {!r.efectivo ? <span className="text-muted-foreground">—</span> : r.efectivo.map((x) => (
                          <p key={x.folio} className="text-amber-700">{x.amount ? money(x.amount) : x.folio}</p>
                        ))}
                      </TableCell>
                      <TableCell>
                        {r.evidencias > 0 ? <span className="inline-flex items-center gap-1 text-[11px] text-foreground/80"><Camera className="h-3 w-3" /> {r.evidencias} archivo(s)</span>
                          : <span className="text-[11px] text-muted-foreground">Sin evidencia</span>}
                        {r.return_reason && <p className="text-[10px] text-orange-700">Devolución: {r.return_reason}</p>}
                      </TableCell>
                      <TableCell>
                        <DotBadge tone={CIERRE[r.cierre].tone}>{CIERRE[r.cierre].label}</DotBadge>
                        {r.closed_at && <p className="text-[10px] text-muted-foreground">{fechaHora(r.closed_at)}</p>}
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex items-center justify-end gap-1">
                          <Button variant="ghost" size="sm" className="h-7 gap-1 px-2 text-[10px] text-red-700 hover:bg-red-50" disabled={r.pendientes === 0 || !operar || busy}
                            onClick={() => { setDevolver(r); setMotivo(''); }}>
                            <Undo2 className="h-3 w-3" /> Devolver
                          </Button>
                          <Button variant="ghost" size="sm" className="h-7 gap-1 px-2 text-[10px] text-emerald-700 hover:bg-emerald-50" data-testid={`cerrar-${r.code}`}
                            disabled={r.cierre === 'cerrado' || r.pendientes > 0 || !operar || busy}
                            title={r.pendientes > 0 ? 'Quedan bultos con el mensajero' : undefined}
                            onClick={() => pedir({
                              titulo: `¿Cerrar el acuse ${r.code}?`,
                              descripcion: `Queda cerrado con ${r.delivered_count} de ${r.packages_count} bulto(s) entregado(s)${r.returned_count > 0 ? ` y ${r.returned_count} devuelto(s)` : ''}, y ya no admite cambios.`,
                              confirmar: 'Cerrar acuse',
                              accion: () => ejecutar(`/logistica/acuses/${r.id}/cierre`, { expected_revision: r.revision }, { success: `${r.code} cerrado` }),
                            })}>
                            <CheckCircle2 className="h-3 w-3" /> Cerrar
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </div>
          <div className="shrink-0 border-t bg-card px-4 py-2 sm:px-5">
            <p className="text-[11px] text-muted-foreground">{filtered.length} de {items.length} acuses (abiertos y de los últimos 30 días){d.caja_visible ? '' : ' · importes de cobro visibles solo con permiso de caja'}</p>
          </div>

          <FormDialog open={!!devolver} onOpenChange={(o) => !o && setDevolver(null)} title={`Devolver ${devolver?.shipment_code ?? ''} al laboratorio`} busy={busy} destructive submitLabel="Registrar devolución"
            description="Los bultos pendientes regresan al laboratorio y pasan siempre a revisión de Calidad, sin stock falso ni movimiento de Inventarios; el envío vuelve a quedar por rutear." disabled={!motivo.trim() || !acuseDevolver?.evidencias_sin_usar}
            onSubmit={async () => {
              const r = await ejecutar(`/logistica/envios/${acuseDevolver.shipment_id}/devolucion`, { expected_revision: acuseDevolver.shipment_revision, motivo: motivo.trim() },
                { success: (x) => `Devolución registrada · ${x.returned.join(', ')}` });
              if (r) setDevolver(null);
            }}>
            <Campo label="Motivo (obligatorio)"><Textarea value={motivo} onChange={(e) => setMotivo(e.target.value)} className="min-h-[60px] text-xs" /></Campo>
            {acuseDevolver && (
              <Campo label="Evidencia: foto · obligatoria" hint={`${acuseDevolver.evidencias_sin_usar ?? 0} foto(s) nueva(s) sin usar; cada marca de la parada necesita la suya. PNG, JPG o WEBP.`}>
                <Input type="file" accept="image/png,image/jpeg,image/webp" disabled={subiendo} data-testid="devolucion-evidencia"
                  onChange={(e) => { subirEvidencia(acuseDevolver, e.target.files?.[0]); e.target.value = ''; }} className="h-9 text-xs" />
              </Campo>
            )}
          </FormDialog>
        </div>
      )}
    </VistaApi>
    {confirmacion}
    </>
  );
}

const Recepcion = () => {
  const [vista, setVista] = useState('entrada');
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 items-center gap-1 border-b bg-muted/30 px-4 py-1.5 sm:px-5" role="tablist">
        {[['entrada', 'Entrada · recolecciones', Inbox], ['salida', 'Salida · acuse final', ClipboardCheck]].map(([id, label, Icon]) => (
          <button key={id} type="button" role="tab" aria-selected={vista === id} data-testid={`recepcion-${id}`} onClick={() => setVista(id)}
            className={cn('inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-[12px] font-medium',
              vista === id ? 'bg-card text-primary shadow-sm' : 'text-muted-foreground hover:text-foreground')}>
            <Icon className="h-3.5 w-3.5" /> {label}
          </button>
        ))}
      </div>
      {vista === 'entrada' ? <Recolecciones /> : <Acuses />}
    </div>
  );
};

export default Recepcion;
