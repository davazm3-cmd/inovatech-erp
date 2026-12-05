import { useMemo, useState } from 'react';
import { Search, RotateCcw, CheckCircle2, Plus, Link2, Unlink, Inbox, AlertTriangle } from 'lucide-react';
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
import { useApiQuery } from '@/lib/useApi';
import { VistaApi, DotBadge, EmptyState, FormDialog, Campo, useLogistica, useAccion } from './shared';
import { RECOLECCION_ESTADOS } from './constantes';
import { fecha as fechaLab } from '@/lib/fechas';

// Recolecciones (SPEC-LOGISTICA RL-30): entrada física de impresiones y modelos. Nunca crea órdenes: vincula órdenes
// existentes del mismo cliente o queda pendiente de vincular. Iniciar y marcar recolectada se hacen en Entregas (RL-43).
const Recolecciones = () => {
  const { opciones, permisos, today } = useLogistica();
  const [fecha, setFecha] = useState(today ?? '');
  const [estado, setEstado] = useState('all');
  const [pendientes, setPendientes] = useState(false);
  const [search, setSearch] = useState('');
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

  const items = useMemo(() => query.data?.items ?? [], [query.data]);
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return items;
    return items.filter((rc) => [rc.code, rc.origin_name, rc.courier, ...rc.orders.map((o) => o.folio)].join(' ').toLowerCase().includes(q));
  }, [items, search]);
  const hasFilters = estado !== 'all' || pendientes || search.trim() !== '' || fecha !== (today ?? '');
  const clear = () => { setEstado('all'); setPendientes(false); setSearch(''); setFecha(today ?? ''); };

  return (
    <VistaApi query={query} label="Cargando recolecciones…" restrictedTitle="Recolecciones restringidas">
      {() => (
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b bg-card px-4 py-2.5 sm:px-5">
            <h2 className="text-[15px] font-semibold text-foreground">Recolecciones</h2>
            <Button size="sm" className="ml-auto h-9 gap-1.5 text-xs" disabled={!operar} data-testid="nueva-recoleccion"
              onClick={() => abrir('nueva', null, { cliente: '', fecha: today, inicio: '', fin: '', mensajero: 'ninguno', casos: '', notas: '' })}>
              <Plus className="h-3.5 w-3.5" /> Programar recolección
            </Button>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2 border-b bg-muted/20 px-4 py-2 sm:px-5">
            <div className="relative min-w-[200px] flex-1">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar recolección, clínica u orden…" className="h-9 pl-8 text-xs" aria-label="Buscar recolecciones" />
            </div>
            <label className="flex items-center gap-1.5 text-[12px] text-muted-foreground">
              Fecha:
              <Input type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} className="h-9 w-[150px] text-xs" disabled={pendientes} aria-label="Fecha de las recolecciones" data-testid="recolecciones-fecha" />
            </label>
            <label className="flex items-center gap-1.5 text-[12px] text-muted-foreground">
              Estado:
              <Select value={estado} onValueChange={setEstado}>
                <SelectTrigger aria-label="Filtrar por estado" className="h-9 w-[170px] text-xs"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Todos los estados</SelectItem>
                  {Object.entries(RECOLECCION_ESTADOS).map(([k, v]) => <SelectItem key={k} value={k}>{v.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </label>
            <Button variant={pendientes ? 'default' : 'outline'} size="sm" className="h-9 gap-1.5 text-xs" onClick={() => setPendientes((x) => !x)}>
              <Link2 className="h-3.5 w-3.5" /> Pendientes de vincular
            </Button>
            {hasFilters && (
              <Button variant="ghost" size="sm" className="h-9 gap-1.5 px-2 text-xs text-muted-foreground" onClick={clear}>
                <RotateCcw className="h-3 w-3" /> Quitar filtros
              </Button>
            )}
            <span className="ml-auto text-[11px] text-muted-foreground">Mostrando {filtered.length} de {items.length}</span>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto">
            {filtered.length === 0 ? (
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
                  {filtered.map((rc) => (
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
                      <TableCell className="font-mono text-[11px]">{fechaLab(rc.pickup_date, { tabla: true })}{rc.window_start ? ` · ${rc.window_start}–${rc.window_end}` : ''}</TableCell>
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
                              <button type="button" title="Desvincular" aria-label={`Desvincular ${o.folio}`} onClick={() => abrir('desvincular', rc, { orden: o, motivo: '' })}><Unlink className="h-3 w-3 text-red-700" /></button>
                            )}
                          </span>
                        ))}
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex flex-wrap items-center justify-end gap-1">
                          {rc.status === 'programada' && (
                            <Button variant="ghost" size="sm" className="h-9 px-2 text-[11px]" disabled={!operar}
                              onClick={() => abrir('editar', rc, { fecha: rc.pickup_date, inicio: rc.window_start ?? '', fin: rc.window_end ?? '', mensajero: rc.courier_staff_id ?? 'ninguno', casos: String(rc.expected_cases ?? '') })}>Editar</Button>
                          )}
                          {['programada', 'recolectada'].includes(rc.status) && (
                            <Button variant="ghost" size="sm" className="h-9 px-2 text-[11px] text-emerald-700" disabled={!operar} data-testid={`recibir-${rc.code}`}
                              onClick={() => abrir('recibir', rc, { casos: String(rc.collected_cases ?? rc.expected_cases ?? ''), motivo: '' })}>
                              <CheckCircle2 className="mr-1 h-3 w-3" /> Recibir</Button>
                          )}
                          {rc.status !== 'cancelada' && (
                            <Button variant="ghost" size="sm" className="h-9 px-2 text-[11px]" disabled={!operar} data-testid={`vincular-${rc.code}`} onClick={() => abrir('vincular', rc, { orden: '' })}>
                              <Link2 className="mr-1 h-3 w-3" /> Vincular orden</Button>
                          )}
                          {['programada', 'en_ruta', 'recolectada'].includes(rc.status) && (
                            <Button variant="ghost" size="sm" className="h-9 px-2 text-[11px]" disabled={!operar}
                              onClick={() => abrir('incidencia', rc, { tipo: opciones?.incident_types?.[0]?.code, detalle: '' })}>Incidencia</Button>
                          )}
                          {['programada', 'en_ruta'].includes(rc.status) && (
                            <Button variant="ghost" size="sm" className="h-9 px-2 text-[11px] text-red-700" disabled={!operar} onClick={() => abrir('cancelar', rc, { motivo: '' })}>Cancelar</Button>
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
            description="La dirección sale del perfil del cliente, salvo que la corrijas aquí." disabled={!form.cliente || !form.fecha}
            onSubmit={async () => listo(await ejecutar('/logistica/recolecciones', { customer_id: form.cliente, pickup_date: form.fecha,
              ...(form.inicio && form.fin ? { window_start: form.inicio, window_end: form.fin } : {}), ...(form.mensajero !== 'ninguno' ? { courier_staff_id: form.mensajero } : {}),
              ...(form.casos ? { expected_cases: Number(form.casos) } : {}), ...(form.direccion?.trim() ? { address: form.direccion.trim() } : {}), notes: form.notas?.trim() || null },
              { success: (x) => `${x.pickup_code} programada` }))}>
            <Campo label="Cliente (clínica o dentista independiente)">
              <Select value={form.cliente} onValueChange={(c) => setForm((f) => ({ ...f, cliente: c }))}>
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

          <FormDialog open={dialog?.tipo === 'recibir'} onOpenChange={(o) => !o && setDialog(null)} title={`Recibir en el laboratorio · ${dialog?.rc?.code ?? ''}`} busy={busy} submitLabel="Registrar recepción"
            description={dialog?.rc ? `Esperados: ${dialog.rc.collected_cases ?? dialog.rc.expected_cases ?? '—'} caso(s). Si cuentas otro número, explica la diferencia.` : ''} disabled={form.casos === ''}
            onSubmit={async () => listo(await ejecutar(`/logistica/recolecciones/${dialog.rc.id}/estado`, { expected_revision: dialog.rc.revision, status: 'recibida', cases: Number(form.casos),
              ...(form.motivo?.trim() ? { motivo: form.motivo.trim() } : {}) }, { success: `${dialog.rc.code} recibida` }))}>
            <Campo label="Casos recibidos"><Input type="number" min="0" max="500" value={form.casos ?? ''} onChange={(e) => setForm((f) => ({ ...f, casos: e.target.value }))} className="h-9 text-xs" data-testid="recibir-casos" /></Campo>
            <Campo label="Motivo de la diferencia (si aplica)"><Textarea value={form.motivo ?? ''} onChange={(e) => setForm((f) => ({ ...f, motivo: e.target.value }))} className="min-h-[50px] text-xs" /></Campo>
          </FormDialog>

          <FormDialog open={dialog?.tipo === 'vincular'} onOpenChange={(o) => !o && setDialog(null)} title={`Vincular orden a ${dialog?.rc?.code ?? ''}`} busy={busy} submitLabel="Vincular"
            description="Órdenes ya capturadas del mismo cliente." disabled={!form.orden}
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
};

export default Recolecciones;
