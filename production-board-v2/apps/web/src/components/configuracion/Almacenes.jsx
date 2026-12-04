import { SEDES_ACTIVAS } from '@/lib/sedes';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { MapPin, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import { useApiQuery, useCommand } from '@/lib/useApi';
import { useSession } from '@/lib/session';
import { Aviso, AvisoVersionVigente, Campo, CompactTable, Consulta, EstadoPill, NativeSelect, RowMenu, avisarCambio, leerDeLista, mensajeError, useRecargaAlCambiar, useVersionVigente } from './shared';

// Almacenes y ubicaciones (API de Inventarios: /inventario/almacenes). Leer: inventario.leer o configuracion.leer; editar:
// inventario.configurar o configuracion.gestionar (el servidor lo vuelve a autorizar). El código no cambia después del alta;
// desactivar exige motivo y el servidor lo rechaza con existencia, reservas abiertas, compras abiertas o si es el
// almacén predeterminado (el que recibe las reservas de las órdenes).
const TIPOS = { materiales: 'Materiales', produccion: 'Producción (trabajo en proceso)', salida: 'Salida (producto terminado)', cuarentena: 'Cuarentena', otro: 'Otro' };
const CODIGO = /^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$/;
const CODIGO_UBICACION = /^[A-Za-z0-9][A-Za-z0-9._-]{0,29}$/;
const nulo = (t) => (t.trim() ? t.trim() : null);
// H-111: tras un 409 de revisión el diálogo conserva lo escrito y adopta la versión vigente (useVersionVigente).
const ALMACENES = '/inventario/almacenes?estado=todos';
const CAMPOS_ALMACEN = [
  { k: 'name', f: 'name', label: 'Nombre' }, { k: 'kind', f: 'kind', label: 'Tipo', fmt: (v) => TIPOS[v] ?? v },
  ...(SEDES_ACTIVAS ? [{ k: 'site_id', f: 'site_id', label: 'Sede', fmt: (_, a) => a.site_name ?? 'Sin sede' }] : []),
  { k: 'address', f: 'address', label: 'Dirección' }, { k: 'description', f: 'description', label: 'Descripción' },
  { k: 'active', label: 'Estado', fmt: (v) => (v ? 'activo' : 'inactivo') },
];

function AlmacenDialog({ almacen, kinds, sedes, onClose }) {
  const { enviarComando } = useCommand();
  const version = useVersionVigente(almacen, { leer: leerDeLista(ALMACENES, almacen?.id), campos: CAMPOS_ALMACEN });
  const [form, setForm] = useState({
    code: '', name: almacen?.name ?? '', kind: almacen?.kind ?? 'materiales', site_id: almacen?.site_id ?? '',
    address: almacen?.address ?? '', description: almacen?.description ?? '',
  });
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState('');
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const codigoOk = Boolean(almacen) || CODIGO.test(form.code.trim());
  const valido = codigoOk && form.name.trim() && form.name.trim().length <= 120 && form.address.length <= 300 && form.description.length <= 500;
  const enviar = async () => {
    setOcupado(true); setError('');
    const perfil = { kind: form.kind, site_id: form.site_id || null, address: nulo(form.address), description: nulo(form.description) };
    try {
      const r = almacen
        ? await enviarComando(`/inventario/almacenes/${almacen.id}`, { expected_revision: version.revision, name: form.name.trim(), ...perfil })
        : await enviarComando('/inventario/almacenes', { code: form.code.trim(), name: form.name.trim(), ...perfil });
      toast.success(almacen ? 'Almacén actualizado' : 'Almacén agregado', { description: `${form.name.trim()} · ${r.warehouse_code}` });
      avisarCambio();
      onClose();
    } catch (e) { if (await version.resolver(e, { form, setForm })) avisarCambio(); else setError(mensajeError(e)); } finally { setOcupado(false); }
  };
  // Sin permiso para listar sedes, la sede actual se conserva tal cual (no se puede cambiar desde aquí).
  const sedeActual = almacen?.site_id && !sedes?.some((s) => s.id === almacen.site_id) ? { id: almacen.site_id, display_name: `${almacen.site_name ?? 'Sede actual'}${sedes ? ' (baja)' : ''}` } : null;
  return (
    <Dialog open onOpenChange={(v) => { if (!v && !ocupado) onClose(); }}>
      <DialogContent className="max-h-[90vh] max-w-lg overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="text-base">{almacen ? `Editar almacén ${almacen.code}` : 'Agregar almacén'}</DialogTitle>
          <DialogDescription className="text-xs">El código identifica el almacén en existencias, reservas y compras; no se edita después.</DialogDescription>
        </DialogHeader>
        {error && <Aviso tono="rojo" role="alert">{error}</Aviso>}
        <AvisoVersionVigente cambiados={version.cambiados} />
        <div className="grid gap-3 sm:grid-cols-2">
          {!almacen && (
            <Campo label="Código" htmlFor="alm-code" hint="Letras, números, punto, guion o guion bajo (hasta 40)." error={form.code && !codigoOk ? 'Código no válido.' : null}>
              <Input id="alm-code" value={form.code} onChange={set('code')} maxLength={40} className="h-8 font-mono text-xs" />
            </Campo>
          )}
          <Campo label="Nombre" htmlFor="alm-nombre"><Input id="alm-nombre" value={form.name} onChange={set('name')} maxLength={120} className="h-8 text-xs" /></Campo>
          <Campo label="Tipo" htmlFor="alm-tipo">
            <NativeSelect id="alm-tipo" value={form.kind} onChange={set('kind')}>
              {kinds.map((k) => <option key={k} value={k}>{TIPOS[k] ?? k}</option>)}
            </NativeSelect>
          </Campo>
          {SEDES_ACTIVAS && (
            <Campo label="Sede" htmlFor="alm-sede" hint={sedes ? undefined : 'Tu perfil no consulta las sedes: se conserva la actual.'}>
              <NativeSelect id="alm-sede" value={form.site_id} onChange={set('site_id')} disabled={!sedes}>
                <option value="">Sin sede</option>
                {(sedes ?? []).filter((s) => s.active).map((s) => <option key={s.id} value={s.id}>{s.display_name}</option>)}
                {sedeActual && <option value={sedeActual.id}>{sedeActual.display_name}</option>}
              </NativeSelect>
            </Campo>
          )}
        </div>
        <Campo label="Dirección (opcional)" htmlFor="alm-dir"><Input id="alm-dir" value={form.address} onChange={set('address')} maxLength={300} className="h-8 text-xs" /></Campo>
        <Campo label="Descripción (opcional)" htmlFor="alm-desc">
          <Textarea id="alm-desc" value={form.description} onChange={set('description')} maxLength={500} rows={2} className="text-xs" />
        </Campo>
        <DialogFooter className="gap-2">
          <Button variant="ghost" size="sm" onClick={onClose} disabled={ocupado}>Cancelar</Button>
          <Button size="sm" onClick={enviar} disabled={ocupado || !valido}>{ocupado ? 'Guardando…' : almacen ? 'Guardar almacén' : 'Agregar almacén'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// Activar o desactivar con motivo obligatorio (queda en la auditoría de Inventarios).
function EstadoDialog({ almacen, onClose }) {
  const { enviarComando } = useCommand();
  const [motivo, setMotivo] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState('');
  const activar = !almacen.active;
  const version = useVersionVigente(almacen, { leer: leerDeLista(ALMACENES, almacen.id), campos: CAMPOS_ALMACEN });
  const enviar = async () => {
    setOcupado(true); setError('');
    try {
      await enviarComando(`/inventario/almacenes/${almacen.id}/estado`, { expected_revision: version.revision, active: activar, reason: motivo.trim() });
      toast.success(activar ? 'Almacén reactivado' : 'Almacén desactivado', { description: `${almacen.name} · ${almacen.code}` });
      avisarCambio();
      onClose();
    } catch (e) { if (await version.resolver(e)) avisarCambio(); else setError(mensajeError(e)); } finally { setOcupado(false); }
  };
  return (
    <Dialog open onOpenChange={(v) => { if (!v && !ocupado) onClose(); }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="text-base">{activar ? 'Reactivar almacén' : 'Desactivar almacén'}</DialogTitle>
          <DialogDescription className="text-xs">
            {activar
              ? `«${almacen.name}» volverá a recibir existencias.`
              : `«${almacen.name}» dejará de ofrecerse. No se puede desactivar si tiene existencia, reservas o compras abiertas, o si es el almacén predeterminado.`}
          </DialogDescription>
        </DialogHeader>
        {error && <Aviso tono="rojo" role="alert">{error}</Aviso>}
        <AvisoVersionVigente cambiados={version.cambiados} />
        <Campo label="Motivo (obligatorio)" htmlFor="alm-motivo">
          <Textarea id="alm-motivo" value={motivo} onChange={(e) => setMotivo(e.target.value)} maxLength={500} rows={2} className="text-xs" />
        </Campo>
        <DialogFooter className="gap-2">
          <Button variant="ghost" size="sm" onClick={onClose} disabled={ocupado}>Cancelar</Button>
          <Button size="sm" variant={activar ? 'default' : 'destructive'} onClick={enviar} disabled={ocupado || !motivo.trim()}>
            {ocupado ? 'Procesando…' : activar ? 'Reactivar' : 'Desactivar'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function FilaUbicacion({ u, puedeEditar }) {
  const { enviarComando } = useCommand();
  const [label, setLabel] = useState(u.label);
  // H-111: la fila se conserva al recargar (clave por id): lo escrito no se pierde tras un 409; si no se había tocado, toma el
  // nombre vigente.
  const guardado = useRef(u.label);
  useEffect(() => { setLabel((l) => (l === guardado.current ? u.label : l)); guardado.current = u.label; }, [u.label]);
  const [ocupado, setOcupado] = useState(false);
  const guardar = async (cambios) => {
    setOcupado(true);
    try {
      await enviarComando(`/inventario/ubicaciones/${u.id}`, { expected_revision: u.revision, label: (cambios.label ?? u.label).trim(), active: cambios.active ?? u.active });
      toast.success('Ubicación actualizada', { description: u.code });
      avisarCambio();
    } catch (e) {
      // H-111: con un 409 de revisión se conserva lo escrito y se vuelve a leer la lista (trae la revisión vigente): basta con
      // volver a guardar. Otro rechazo regresa al nombre guardado.
      if (e.status === 409 && e.code === 'REVISION_CAMBIO') {
        toast.warning('Otra persona cambió esta ubicación', { description: 'Se conservó lo que escribiste y se actualizó la lista; revisa y vuelve a guardar.' });
        avisarCambio();
      } else {
        toast.error('No se actualizó la ubicación', { description: mensajeError(e) });
        setLabel(u.label);
      }
    } finally { setOcupado(false); }
  };
  return (
    <tr className={cn(!u.active && 'opacity-60')}>
      <td className="px-2 py-1.5 font-mono text-[11px] text-muted-foreground">{u.code}</td>
      <td className="px-2 py-1.5">
        {puedeEditar ? (
          <div className="flex items-center gap-1.5">
            <Input value={label} onChange={(e) => setLabel(e.target.value)} maxLength={120} aria-label={`Nombre de la ubicación ${u.code}`} className="h-7 text-xs" disabled={ocupado} />
            {label.trim() !== u.label && (
              <Button size="sm" variant="outline" className="h-7 px-2 text-[11px]" disabled={ocupado || !label.trim()} onClick={() => guardar({ label })}>Guardar</Button>
            )}
          </div>
        ) : <span className="text-foreground">{u.label}</span>}
      </td>
      <td className="px-2 py-1.5 text-[11px] text-muted-foreground">{u.positions}</td>
      <td className="px-2 py-1.5">
        {puedeEditar
          ? <Switch checked={u.active} disabled={ocupado} onCheckedChange={(v) => guardar({ active: v })} aria-label={`Ubicación ${u.code} activa`} />
          : <EstadoPill estado={u.active ? 'activa' : 'baja'} />}
      </td>
    </tr>
  );
}

function UbicacionesDialog({ almacen, puedeEditar, onClose }) {
  const { enviarComando } = useCommand();
  const query = useApiQuery(`/inventario/almacenes/${almacen.id}/ubicaciones`);
  useRecargaAlCambiar(query.reload);
  const [nueva, setNueva] = useState({ code: '', label: '' });
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState('');
  const codigoOk = CODIGO_UBICACION.test(nueva.code.trim());
  const agregar = async () => {
    setOcupado(true); setError('');
    try {
      const r = await enviarComando(`/inventario/almacenes/${almacen.id}/ubicaciones`, { code: nueva.code.trim(), label: nueva.label.trim() });
      toast.success('Ubicación agregada', { description: `${r.location_code} · ${almacen.code}` });
      setNueva({ code: '', label: '' });
      avisarCambio();
    } catch (e) { setError(mensajeError(e)); } finally { setOcupado(false); }
  };
  return (
    <Dialog open onOpenChange={(v) => { if (!v && !ocupado) onClose(); }}>
      <DialogContent className="max-h-[90vh] max-w-xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="text-base">Ubicaciones de {almacen.name}</DialogTitle>
          <DialogDescription className="text-xs">Lugares dentro del almacén (estante, refrigerador…). Informativas: ubicar un lote no mueve existencia.</DialogDescription>
        </DialogHeader>
        <Consulta query={query} label="Cargando ubicaciones…" restricted="Tu perfil no puede consultar las ubicaciones.">
          {(data) => (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-[12px]">
                <thead>
                  <tr className="border-b text-[10px] uppercase tracking-wide text-muted-foreground">
                    <th className="px-2 py-1.5 font-semibold">Código</th><th className="px-2 py-1.5 font-semibold">Nombre</th>
                    <th className="px-2 py-1.5 font-semibold">Lotes</th><th className="px-2 py-1.5 font-semibold">Activa</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {data.items.map((u) => <FilaUbicacion key={u.id} u={u} puedeEditar={puedeEditar} />)}
                </tbody>
              </table>
              {!data.items.length && <p className="py-3 text-center text-[11px] text-muted-foreground">Sin ubicaciones.</p>}
            </div>
          )}
        </Consulta>
        {puedeEditar && (almacen.active ? (
          <div className="space-y-2 rounded-md border bg-muted/20 p-2.5">
            <p className="text-[11px] font-medium text-foreground">Agregar ubicación</p>
            {error && <Aviso tono="rojo" role="alert">{error}</Aviso>}
            <div className="flex flex-wrap items-end gap-2">
              <Campo label="Código" htmlFor="ubi-code" error={nueva.code && !codigoOk ? 'Código no válido.' : null}>
                <Input id="ubi-code" value={nueva.code} onChange={(e) => setNueva((n) => ({ ...n, code: e.target.value }))} maxLength={30} className="h-8 w-32 font-mono text-xs" />
              </Campo>
              <Campo label="Nombre" htmlFor="ubi-label" className="min-w-[180px] flex-1">
                <Input id="ubi-label" value={nueva.label} onChange={(e) => setNueva((n) => ({ ...n, label: e.target.value }))} maxLength={120} className="h-8 text-xs" />
              </Campo>
              <Button size="sm" className="h-8 gap-1.5 text-xs" disabled={ocupado || !codigoOk || !nueva.label.trim()} onClick={agregar}>
                <Plus className="h-3.5 w-3.5" /> Agregar ubicación
              </Button>
            </div>
          </div>
        ) : <Aviso tono="ambar">El almacén está inactivo: reactívalo para agregar ubicaciones.</Aviso>)}
        <DialogFooter>
          <Button variant="ghost" size="sm" onClick={onClose} disabled={ocupado}>Cerrar</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function AlmacenesView() {
  const { can } = useSession();
  const puedeEditar = can('inventario.configurar', 'configuracion.gestionar');
  const [inactivos, setInactivos] = useState(false);
  const query = useApiQuery(`/inventario/almacenes?estado=${inactivos ? 'todos' : 'activos'}`);
  const sedes = useApiQuery(SEDES_ACTIVAS && can('configuracion.leer') ? '/configuracion/sedes' : null);
  useRecargaAlCambiar(query.reload);
  const [dialogo, setDialogo] = useState(null);
  return (
    <Consulta query={query} label="Cargando almacenes…" restricted="Tu perfil no puede consultar los almacenes.">
      {(data) => (
        <div className="pb-3">
          <div className="flex flex-wrap items-center justify-between gap-2 px-1 pb-3 pt-2">
            <p className="text-[11px] text-muted-foreground">
              {data.items.filter((a) => a.active).length} almacenes activos{inactivos ? ` · ${data.items.length} en total` : ''}
            </p>
            <div className="flex items-center gap-3">
              <label className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                <Switch checked={inactivos} onCheckedChange={setInactivos} aria-label="Mostrar almacenes inactivos" /> Mostrar inactivos
              </label>
              <Button size="sm" className="h-8 gap-1.5 text-xs" disabled={!puedeEditar} title={puedeEditar ? undefined : 'Requiere configurar Inventarios'}
                onClick={() => setDialogo({ tipo: 'almacen', almacen: null })}>
                <Plus className="h-3.5 w-3.5" /> Agregar almacén
              </Button>
            </div>
          </div>
          <CompactTable
            rows={data.items}
            rowClassName={(r) => (r.active ? undefined : 'opacity-60')}
            columns={[
              { key: 'name', label: 'Almacén', render: (r) => (
                <div>
                  <p className="flex flex-wrap items-center gap-1.5 font-medium text-foreground">
                    {r.name}
                    {r.is_default && <span className="rounded-full border border-primary/30 bg-primary/10 px-1.5 text-[10px] font-medium text-primary">Predeterminado</span>}
                  </p>
                  <p className="font-mono text-[10px] text-muted-foreground">{r.code}</p>
                </div>
              ) },
              { key: 'kind', label: 'Tipo', render: (r) => <span className="text-foreground/80">{r.kind ? TIPOS[r.kind] ?? r.kind : 'Sin perfil'}</span> },
              ...(SEDES_ACTIVAS ? [{ key: 'site', label: 'Sede', render: (r) => <span className="text-muted-foreground">{r.site_name ?? '—'}</span> }] : []),
              { key: 'existencia', label: 'Existencia', render: (r) => (
                <div className="text-muted-foreground">
                  <p>{r.skus} artículos · {r.positions} lotes</p>
                  <p className="text-[10px]">{r.open_reservations === 1 ? '1 reserva abierta' : `${r.open_reservations} reservas abiertas`}</p>
                </div>
              ) },
              { key: 'ubicaciones', label: 'Ubicaciones', render: (r) => (
                <button type="button" onClick={() => setDialogo({ tipo: 'ubicaciones', almacen: r })} className="inline-flex items-center gap-1 text-primary hover:underline"
                  aria-label={`Ubicaciones de ${r.name}`}>
                  <MapPin className="h-3 w-3" /> {r.locations}
                </button>
              ) },
              { key: 'estado', label: 'Estado', render: (r) => <EstadoPill estado={r.active ? 'activo' : 'inactivo'} /> },
              { key: 'acciones', label: '', className: 'w-10', render: (r) => (
                <RowMenu label={`Acciones de ${r.name}`} acciones={[
                  { label: 'Editar…', disabled: !puedeEditar, onSelect: () => setDialogo({ tipo: 'almacen', almacen: r }) },
                  { label: 'Ubicaciones…', onSelect: () => setDialogo({ tipo: 'ubicaciones', almacen: r }) },
                  { label: r.active ? 'Desactivar…' : 'Reactivar…', destructive: r.active, disabled: !puedeEditar || (r.active && r.is_default),
                    title: r.active && r.is_default ? 'El almacén predeterminado recibe las reservas de las órdenes' : undefined, onSelect: () => setDialogo({ tipo: 'estado', almacen: r }) },
                ]} />
              ) },
            ]}
          />
          {!puedeEditar && <p className="mt-2 px-1 text-[10px] text-muted-foreground">Solo lectura: administrar almacenes requiere configurar Inventarios.</p>}
          {dialogo?.tipo === 'almacen' && (
            <AlmacenDialog almacen={dialogo.almacen} kinds={data.kinds} sedes={sedes.data?.items ?? null} onClose={() => setDialogo(null)} />
          )}
          {dialogo?.tipo === 'estado' && <EstadoDialog almacen={dialogo.almacen} onClose={() => setDialogo(null)} />}
          {dialogo?.tipo === 'ubicaciones' && <UbicacionesDialog almacen={dialogo.almacen} puedeEditar={puedeEditar} onClose={() => setDialogo(null)} />}
        </div>
      )}
    </Consulta>
  );
}
