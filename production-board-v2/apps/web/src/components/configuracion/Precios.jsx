import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Check, FileSpreadsheet, Loader2, Pencil, Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import { useApiQuery, useCommand } from '@/lib/useApi';
import { api } from '@/lib/api';
import { Faltan } from '@/components/ui/campo';
import { useSession } from '@/lib/session';
import { Aviso, AvisoVersionVigente, Campo, CompactTable, Confirmar, Consulta, EstadoPill, NativeSelect, RestrictedState, RowMenu, avisarCambio, leerDeLista, mensajeError, pesos, useRecargaAlCambiar, useVersionVigente } from './shared';

const PORCENTAJE = /^(100(\.0{1,4})?|[1-9]?[0-9](\.[0-9]{1,4})?)$/;
const PRECIO = /^(0|[1-9][0-9]{0,11})(\.[0-9]{1,2})?$/;
// Texto numérico sin ceros sobrantes ('10.0000' → '10'), sin pasar por flotante.
const limpio = (t) => (String(t).includes('.') ? String(t).replace(/\.?0+$/, '') : String(t));
// H-111: tras un 409 de revisión el diálogo conserva lo escrito y adopta la versión vigente (useVersionVigente).
const CAMPOS_SEGMENTO = [
  { k: 'name', f: 'name', label: 'Nombre' }, { k: 'description', f: 'description', label: 'Descripción' },
  { k: 'discount_pct', f: 'discount_pct', v: (s) => limpio(s.discount_pct), label: 'Descuento', fmt: (v) => `${limpio(v)}%` },
  { k: 'price_list_id', f: 'price_list_id', label: 'Lista de precios', fmt: (_, s) => s.price_list_name || 'Predeterminada' },
  { k: 'active', label: 'Estado', fmt: (v) => (v ? 'activo' : 'de baja') },
];
const CAMPOS_LISTA = [
  { k: 'name', f: 'name', label: 'Nombre' }, { k: 'is_default', f: 'is_default', v: (l) => l.is_default, label: 'Predeterminada', fmt: (v) => (v ? 'sí' : 'no') },
  { k: 'active', f: 'active', v: (l) => l.active, label: 'Estado', fmt: (v) => (v ? 'activa' : 'inactiva') },
];

// ── Segmentos ───────────────────────────────────────────────────────────────────────────────────────────────────────
function SegmentoDialog({ segmento, listas, onClose, onDone }) {
  const { enviarComando } = useCommand();
  const version = useVersionVigente(segmento, { leer: leerDeLista('/configuracion/segmentos', segmento?.id), campos: CAMPOS_SEGMENTO });
  const [form, setForm] = useState({
    code: segmento?.code ?? '', name: segmento?.name ?? '', description: segmento?.description ?? '',
    discount_pct: segmento ? limpio(segmento.discount_pct) : '0', price_list_id: segmento?.price_list_id ?? '',
  });
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState('');
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const codigoOk = /^[a-z0-9][a-z0-9_-]{0,39}$/.test(form.code.trim());
  const descuentoOk = PORCENTAJE.test(form.discount_pct.trim());
  const valido = (segmento || codigoOk) && form.name.trim() && form.name.trim().length <= 120 && form.description.length <= 500 && descuentoOk;
  const opciones = listas.filter((l) => l.active || l.id === segmento?.price_list_id);
  const enviar = async () => {
    setOcupado(true); setError('');
    const campos = { name: form.name.trim(), description: form.description.trim() || null, discount_pct: form.discount_pct.trim(), price_list_id: form.price_list_id || null };
    try {
      if (segmento) await enviarComando(`/configuracion/segmentos/${segmento.id}`, { ...campos, expected_revision: version.revision, active: version.actual?.active ?? segmento.active });
      else await enviarComando('/configuracion/segmentos', { ...campos, code: form.code.trim() });
      toast.success(segmento ? 'Segmento actualizado' : 'Segmento creado', { description: campos.name });
      avisarCambio();
      onDone();
    } catch (e) { if (await version.resolver(e, { form, setForm })) avisarCambio(); else setError(mensajeError(e)); } finally { setOcupado(false); }
  };
  return (
    <Dialog open onOpenChange={(v) => { if (!v && !ocupado) onClose(); }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="text-base">{segmento ? `Editar segmento ${segmento.name}` : 'Nuevo segmento'}</DialogTitle>
          <DialogDescription className="text-xs">El descuento se aplica sobre la lista del segmento al cotizar la orden, si la regla «Precio según segmento» está activa.</DialogDescription>
        </DialogHeader>
        {error && <Aviso tono="rojo" role="alert">{error}</Aviso>}
        <AvisoVersionVigente cambiados={version.cambiados} />
        {!segmento && (
          <Campo label="Clave" htmlFor="seg-code" required hint="Minúsculas, números, guion o guion bajo." error={form.code && !codigoOk ? 'Formato no válido.' : null}>
            <Input id="seg-code" value={form.code} onChange={set('code')} maxLength={40} className="h-8 font-mono text-xs" />
          </Campo>
        )}
        <Campo label="Nombre" htmlFor="seg-nombre" required><Input id="seg-nombre" value={form.name} onChange={set('name')} maxLength={120} className="h-8 text-xs" /></Campo>
        <Campo label="Descripción (opcional)" htmlFor="seg-desc"><Textarea id="seg-desc" value={form.description} onChange={set('description')} maxLength={500} rows={2} className="text-xs" /></Campo>
        <div className="grid gap-3 sm:grid-cols-2">
          <Campo label="Descuento (%)" htmlFor="seg-desc-pct" error={descuentoOk ? null : 'De 0 a 100, hasta 4 decimales.'}>
            <Input id="seg-desc-pct" value={form.discount_pct} onChange={set('discount_pct')} inputMode="decimal" className="h-8 w-28 font-mono text-xs" />
          </Campo>
          <Campo label="Lista de precios" htmlFor="seg-lista">
            <NativeSelect id="seg-lista" value={form.price_list_id} onChange={set('price_list_id')}>
              <option value="">Sin lista propia (usa la predeterminada)</option>
              {opciones.map((l) => <option key={l.id} value={l.id}>{l.name}{l.active ? '' : ' (baja)'}</option>)}
            </NativeSelect>
          </Campo>
        </div>
        {/* H-51: con el botón apagado se dice qué falta. */}
        {!valido && <Faltan lista={[!segmento && (!form.code.trim() ? 'la clave' : !codigoOk && 'una clave válida'), !form.name.trim() && 'el nombre',
          !descuentoOk && 'un descuento válido (de 0 a 100)']} />}
        <DialogFooter className="gap-2">
          <Button variant="ghost" size="sm" onClick={onClose} disabled={ocupado}>Cancelar</Button>
          <Button size="sm" onClick={enviar} disabled={ocupado || !valido}>{ocupado ? 'Guardando…' : segmento ? 'Guardar segmento' : 'Crear segmento'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function SegmentosView() {
  const { enviarComando } = useCommand();
  const query = useApiQuery('/configuracion/segmentos');
  useRecargaAlCambiar(query.reload);
  const [dialogo, setDialogo] = useState(null);
  const [estado, setEstado] = useState(null);
  const [ocupado, setOcupado] = useState(false);
  const cambiarEstado = async () => {
    setOcupado(true);
    const s = estado;
    try {
      await enviarComando(`/configuracion/segmentos/${s.id}`, { expected_revision: s.revision, name: s.name, description: s.description, discount_pct: s.discount_pct, price_list_id: s.price_list_id, active: !s.active });
      toast.success(s.active ? 'Segmento dado de baja' : 'Segmento reactivado', { description: s.name });
      avisarCambio();
      setEstado(null);
      query.reload();
    } catch (e) { toast.error(mensajeError(e)); } finally { setOcupado(false); }
  };
  return (
    <Consulta query={query} label="Cargando segmentos…">
      {(data) => (
        <div className="pb-3">
          <div className="flex items-center justify-between px-1 pb-3 pt-2">
            <p className="text-[11px] text-muted-foreground">{data.items.filter((s) => s.active).length} segmentos activos</p>
            <Button size="sm" className="h-8 gap-1.5 text-xs" disabled={!data.puede_gestionar} title={data.puede_gestionar ? undefined : 'Requiere gestionar la configuración'} onClick={() => setDialogo({ segmento: null })}>
              <Plus className="h-3.5 w-3.5" /> Nuevo segmento
            </Button>
          </div>
          <CompactTable
            rows={data.items}
            rowClassName={(r) => (r.active ? undefined : 'opacity-60')}
            columns={[
              { key: 'name', label: 'Segmento', render: (r) => (<div><p className="font-medium text-foreground">{r.name}</p><p className="font-mono text-[10px] text-muted-foreground">{r.code}</p>
                {r.excepciones_por_revisar?.length > 0 && <p className="text-[10px] font-medium text-amber-700" data-excepciones-por-revisar="si">Excepciones por revisar: {r.excepciones_por_revisar.map((e) => `${e.concepto} (excepción ${limpio(e.excepcion)}, lista ${limpio(e.lista)})`).join('; ')}</p>}</div>) },
              { key: 'description', label: 'Descripción', render: (r) => <span className="text-muted-foreground">{r.description || '—'}</span> },
              { key: 'discount', label: 'Descuento', render: (r) => <span className="font-mono text-foreground/80">{limpio(r.discount_pct)}%</span> },
              { key: 'lista', label: 'Lista de precios', render: (r) => <span className="text-foreground/80">{r.price_list_name || 'Predeterminada'}</span> },
              { key: 'clientes', label: 'Clientes', render: (r) => <span className="text-muted-foreground">{r.clientes}</span> },
              { key: 'estado', label: 'Estado', render: (r) => <EstadoPill estado={r.active ? 'activo' : 'baja'} /> },
              { key: 'acciones', label: '', className: 'w-10', render: (r) => (
                <RowMenu label={`Acciones de ${r.name}`} acciones={[
                  { label: 'Editar…', disabled: !data.puede_gestionar, onSelect: () => setDialogo({ segmento: r }) },
                  { label: r.active ? 'Dar de baja' : 'Reactivar', destructive: r.active, disabled: !data.puede_gestionar, onSelect: () => setEstado(r) },
                ]} />
              ) },
            ]}
          />
          {dialogo && <SegmentoDialog segmento={dialogo.segmento} listas={data.listas} onClose={() => setDialogo(null)} onDone={() => { setDialogo(null); query.reload(); }} />}
          <Confirmar abierto={Boolean(estado)} titulo={estado?.active ? 'Dar de baja el segmento' : 'Reactivar el segmento'} accion={estado?.active ? 'Dar de baja' : 'Reactivar'}
            destructiva={estado?.active} ocupado={ocupado} onConfirmar={cambiarEstado} onCancelar={() => setEstado(null)}
            descripcion={estado?.active
              ? <><p>{estado?.clientes} cliente(s) tienen este segmento{estado?.clientes_afectados?.length ? `: ${estado.clientes_afectados.join(', ')}` : ''}. Mientras esté de baja, sus órdenes se cotizan con su lista propia o la predeterminada, sin el descuento del segmento.</p></>
              : <p>{estado?.name} volverá a aplicarse a sus clientes.</p>} />
        </div>
      )}
    </Consulta>
  );
}

// ── Listas de precios ───────────────────────────────────────────────────────────────────────────────────────────────
function ListaDialog({ lista, onClose, onDone }) {
  const { enviarComando } = useCommand();
  const [form, setForm] = useState({ code: lista?.code ?? '', name: lista?.name ?? '', is_default: lista?.is_default ?? false, active: lista?.active ?? true });
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState('');
  const version = useVersionVigente(lista, { leer: leerDeLista('/configuracion/listas-precios', lista?.id), campos: CAMPOS_LISTA });
  const codigoOk = /^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$/.test(form.code.trim());
  const valido = (lista || codigoOk) && form.name.trim() && form.name.trim().length <= 120;
  const enviar = async () => {
    setOcupado(true); setError('');
    try {
      if (lista) await enviarComando(`/configuracion/listas-precios/${lista.id}`, { expected_revision: version.revision, name: form.name.trim(), is_default: form.is_default, active: form.active });
      else await enviarComando('/configuracion/listas-precios', { code: form.code.trim(), name: form.name.trim(), is_default: form.is_default });
      toast.success(lista ? 'Lista actualizada' : 'Lista creada', { description: form.name.trim() });
      avisarCambio();
      onDone();
    } catch (e) { if (await version.resolver(e, { form, setForm })) avisarCambio(); else setError(mensajeError(e)); } finally { setOcupado(false); }
  };
  return (
    <Dialog open onOpenChange={(v) => { if (!v && !ocupado) onClose(); }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="text-base">{lista ? `Editar lista ${lista.code}` : 'Nueva lista de precios'}</DialogTitle>
          <DialogDescription className="text-xs">Moneda MXN. La lista predeterminada se usa cuando el cliente y su segmento no tienen lista propia.</DialogDescription>
        </DialogHeader>
        {error && <Aviso tono="rojo" role="alert">{error}</Aviso>}
        <AvisoVersionVigente cambiados={version.cambiados} />
        {!lista && (
          <Campo label="Clave" htmlFor="lista-code" hint="Letras, números, punto, guion o guion bajo." error={form.code && !codigoOk ? 'Formato no válido.' : null}>
            <Input id="lista-code" value={form.code} onChange={(e) => setForm((f) => ({ ...f, code: e.target.value }))} maxLength={40} className="h-8 font-mono text-xs" />
          </Campo>
        )}
        <Campo label="Nombre" htmlFor="lista-nombre"><Input id="lista-nombre" value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} maxLength={120} className="h-8 text-xs" /></Campo>
        <label className="flex items-center justify-between gap-3 text-xs">
          <span>Lista predeterminada<span className="block text-[10px] text-muted-foreground">Marcarla desmarca la predeterminada actual. La predeterminada no se desmarca directamente: marca otra.</span></span>
          <Switch checked={form.is_default} disabled={lista?.is_default} onCheckedChange={(v) => setForm((f) => ({ ...f, is_default: v, active: v ? true : f.active }))} aria-label="Lista predeterminada" />
        </label>
        {lista && (
          <label className="flex items-center justify-between gap-3 text-xs">
            <span>Activa<span className="block text-[10px] text-muted-foreground">No se da de baja mientras la usen segmentos activos o clientes.</span></span>
            <Switch checked={form.active} disabled={form.is_default} onCheckedChange={(v) => setForm((f) => ({ ...f, active: v }))} aria-label="Lista activa" />
          </label>
        )}
        <DialogFooter className="gap-2">
          <Button variant="ghost" size="sm" onClick={onClose} disabled={ocupado}>Cancelar</Button>
          <Button size="sm" onClick={enviar} disabled={ocupado || !valido}>{ocupado ? 'Guardando…' : lista ? 'Guardar lista' : 'Crear lista'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function AgregarPrecio({ variantes, listas, onAgregar, onCancelar }) {
  const candidatas = variantes.filter((v) => listas.some((l) => !v.precios[l.id]));
  const [variante, setVariante] = useState('');
  const [precios, setPrecios] = useState({});
  const sel = candidatas.find((v) => v.catalog_item_id === variante);
  const faltantes = sel ? listas.filter((l) => !sel.precios[l.id]) : [];
  const capturados = faltantes.filter((l) => (precios[l.id] ?? '').trim());
  const validos = capturados.every((l) => PRECIO.test(precios[l.id].trim()));
  return (
    <div className="mb-3 rounded-lg border border-dashed border-primary/40 bg-primary/5 p-3">
      <p className="mb-2 text-[11px] font-medium text-primary">Nuevo precio manual</p>
      {!candidatas.length ? <p className="text-[11px] text-muted-foreground">Todas las variantes del catálogo ya tienen precio en las listas activas.</p> : (
        <div className="space-y-2">
          <NativeSelect value={variante} onChange={(e) => { setVariante(e.target.value); setPrecios({}); }} aria-label="Variante del catálogo">
            <option value="">Selecciona la variante del catálogo…</option>
            {candidatas.map((v) => <option key={v.catalog_item_id} value={v.catalog_item_id}>{v.display_name} · {v.category}</option>)}
          </NativeSelect>
          {sel && (
            <div className="grid gap-2 sm:grid-cols-3">
              {faltantes.map((l) => (
                <label key={l.id} className="space-y-1">
                  <span className="block text-[10px] font-medium uppercase tracking-wide text-muted-foreground">{l.name} ($)</span>
                  <Input value={precios[l.id] ?? ''} onChange={(e) => setPrecios((p) => ({ ...p, [l.id]: e.target.value }))} inputMode="decimal" aria-label={`Precio en ${l.name}`}
                    className={cn('h-8 font-mono text-xs', (precios[l.id] ?? '').trim() && !PRECIO.test(precios[l.id].trim()) && 'border-red-400')} />
                </label>
              ))}
            </div>
          )}
        </div>
      )}
      <div className="mt-2 flex items-center gap-2">
        <Button size="sm" className="h-7 gap-1.5 text-[11px]" disabled={!sel || !capturados.length || !validos}
          onClick={() => onAgregar(capturados.map((l) => ({ listId: l.id, itemId: sel.catalog_item_id, price: precios[l.id].trim() })))}>
          <Plus className="h-3 w-3" /> Agregar a la lista
        </Button>
        <Button size="sm" variant="ghost" className="h-7 text-[11px]" onClick={onCancelar}>Cancelar</Button>
        <span className="text-[10px] text-muted-foreground">Se guarda junto con los demás cambios, con su motivo.</span>
      </div>
    </div>
  );
}

// Retirar precios de una variante (037): retiro lógico con motivo; la cotización los trata como faltantes. Volver a
// capturar un importe en esa lista lo reactiva.
function RetirarPrecioDialog({ variante: abierta, listas, onClose, onDone }) {
  const { enviarComando } = useCommand();
  // H-111: tras un 409 de revisión se vuelven a leer los precios de la variante (sus revisiones vigentes); el motivo y las listas
  // marcadas se conservan y se dice qué precio cambió la otra persona.
  const [variante, setVariante] = useState(abierta);
  const [cambiados, setCambiados] = useState(null);
  const conPrecio = listas.filter((l) => variante.precios[l.id]);
  const [marcadas, setMarcadas] = useState(() => (conPrecio.length === 1 ? { [conPrecio[0].id]: true } : {}));
  const [motivo, setMotivo] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState('');
  const elegidas = conPrecio.filter((l) => marcadas[l.id]);
  const adoptarVigente = async () => {
    let vigente = null;
    try { vigente = (await api('/configuracion/precios'))?.variantes?.find((v) => v.catalog_item_id === variante.catalog_item_id) ?? null; } catch { vigente = null; }
    if (!vigente) return false;
    setCambiados(listas.filter((l) => (variante.precios[l.id]?.revision ?? null) !== (vigente.precios[l.id]?.revision ?? null))
      .map((l) => ({ label: l.name, valor: vigente.precios[l.id] ? pesos(vigente.precios[l.id].price) : 'retirado' })));
    setVariante(vigente);
    return true;
  };
  const enviar = async () => {
    setOcupado(true); setError('');
    try {
      const r = await enviarComando('/configuracion/precios/retiro', { reason: motivo.trim(),
        retiros: elegidas.map((l) => ({ price_list_id: l.id, catalog_item_id: variante.catalog_item_id, expected_revision: variante.precios[l.id].revision })) });
      toast.success('Precio retirado', { description: `${variante.display_name} · ${r.retirados} lista(s) · motivo registrado en auditoría` });
      avisarCambio();
      onDone();
    } catch (e) {
      if (e.status === 409 && e.code === 'REVISION_CAMBIO' && await adoptarVigente()) avisarCambio();
      else setError(mensajeError(e));
    } finally { setOcupado(false); }
  };
  return (
    <Dialog open onOpenChange={(v) => { if (!v && !ocupado) onClose(); }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="text-base">Retirar precio de {variante.display_name}</DialogTitle>
          <DialogDescription className="text-xs">El precio no se borra: queda retirado con su motivo. Al cotizar cuenta como faltante y la orden se aprueba con importe manual y motivo. Capturar de nuevo un importe lo reactiva.</DialogDescription>
        </DialogHeader>
        {error && <Aviso tono="rojo" role="alert">{error}</Aviso>}
        <AvisoVersionVigente cambiados={cambiados} />
        <div className="grid gap-1.5">
          {conPrecio.map((l) => (
            <label key={l.id} className="flex items-center justify-between gap-3 text-xs">
              <span><input type="checkbox" className="mr-2 align-middle" checked={Boolean(marcadas[l.id])} onChange={(e) => setMarcadas((m) => ({ ...m, [l.id]: e.target.checked }))}
                aria-label={`Retirar de ${l.name}`} />{l.name}</span>
              <span className="font-mono text-foreground/80">{pesos(variante.precios[l.id].price)}</span>
            </label>
          ))}
        </div>
        <Campo label="Motivo" htmlFor="retiro-motivo"><Input id="retiro-motivo" value={motivo} onChange={(e) => setMotivo(e.target.value)} maxLength={500} className="h-8 text-xs" /></Campo>
        <DialogFooter className="gap-2">
          <Button variant="ghost" size="sm" onClick={onClose} disabled={ocupado}>Cancelar</Button>
          <Button size="sm" variant="destructive" onClick={enviar} disabled={ocupado || !elegidas.length || !motivo.trim()}>{ocupado ? 'Retirando…' : 'Retirar precio'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function MatrizPrecios({ onListasChanged, version }) {
  const { enviarComando } = useCommand();
  const query = useApiQuery('/configuracion/precios');
  useEffect(() => { if (version) query.reload(); }, [version]); // eslint-disable-line react-hooks/exhaustive-deps
  const [borrador, setBorrador] = useState({});
  const [motivo, setMotivo] = useState('');
  const [agregando, setAgregando] = useState(false);
  const [retirando, setRetirando] = useState(null);
  const [ocupado, setOcupado] = useState(false);
  const clave = (l, i) => `${l}:${i}`;
  const guardar = async (data) => {
    const cambios = Object.entries(borrador).map(([k, price]) => {
      const [listId, itemId] = k.split(':');
      const variante = data.variantes.find((v) => v.catalog_item_id === itemId);
      // Un precio retirado se reactiva con la revisión de su fila; uno que nunca existió, con '0'.
      const actual = variante?.precios[listId] ?? variante?.retirados?.[listId];
      return { price_list_id: listId, catalog_item_id: itemId, expected_revision: actual?.revision ?? '0', price: price.trim() };
    });
    setOcupado(true);
    try {
      const r = await enviarComando('/configuracion/precios', { reason: motivo.trim(), cambios });
      toast.success('Precios guardados', { description: `${r.aplicados} precio(s) aplicados · motivo registrado en auditoría` });
      setBorrador({}); setMotivo(''); setAgregando(false);
      avisarCambio();
      await query.reload();
      onListasChanged();
    } catch (e) {
      toast.error('No se guardaron los precios', { description: e.status === 409 ? `${mensajeError(e)}. Se recargaron los precios vigentes: revisa tus cambios y vuelve a guardar.` : mensajeError(e) });
      if (e.status === 409) query.reload();
    } finally { setOcupado(false); }
  };
  return (
    <Consulta query={query} label="Cargando precios…" restricted="Los importes solo los ve quien tiene permiso de economía (finanzas u órdenes con importes).">
      {(data) => {
        const listas = data.listas.filter((l) => l.active);
        const editar = data.puede_editar;
        const pendientes = Object.keys(borrador).length;
        const invalidos = Object.values(borrador).some((v) => !PRECIO.test(v.trim()));
        return (
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 px-1 pb-3 pt-2">
              <p className="text-[11px] text-muted-foreground">Precio por variante del catálogo · pesos MXN · {listas.length} listas activas</p>
              <div className="flex items-center gap-2">
                <Button size="sm" variant="outline" className="h-8 gap-1.5 text-xs" disabled title="No disponible en este entorno: la importación de archivos Excel no está implementada">
                  <FileSpreadsheet className="h-3.5 w-3.5" /> Importar Excel
                </Button>
                <Button size="sm" className="h-8 gap-1.5 text-xs" disabled={!editar || !listas.length} onClick={() => setAgregando((v) => !v)}
                  title={editar ? undefined : 'Requiere gestionar la configuración y ver importes'}>
                  <Plus className="h-3.5 w-3.5" /> Agregar precio manual
                </Button>
              </div>
            </div>
            {agregando && editar && (
              <AgregarPrecio variantes={data.variantes} listas={listas} onCancelar={() => setAgregando(false)}
                onAgregar={(filas) => { setBorrador((b) => ({ ...b, ...Object.fromEntries(filas.map((f) => [clave(f.listId, f.itemId), f.price])) })); setAgregando(false); }} />
            )}
            <CompactTable
              rows={data.variantes}
              rowKey={(r) => r.catalog_item_id}
              rowClassName={(r) => (r.enabled ? undefined : 'opacity-60')}
              columns={[
                { key: 'variante', label: 'Tipo de trabajo', render: (r) => (
                  <div><p className="font-medium text-foreground">{r.display_name}</p><p className="text-[10px] text-muted-foreground">{r.category} · {r.unit}{r.enabled ? '' : ' · deshabilitada en el catálogo'}</p>
                    {r.por_revisar && <p className="text-[10px] font-medium text-amber-700" data-por-revisar="si">Por revisar: la unidad de cobro cambió de {r.por_revisar_de} a {r.por_revisar_a}</p>}</div>
                ) },
                ...listas.map((l) => ({
                  key: l.id, label: `${l.name}${l.is_default ? ' ★' : ''}`, render: (r) => {
                    const actual = r.precios[l.id];
                    const retirado = r.retirados?.[l.id];
                    const k = clave(l.id, r.catalog_item_id);
                    const valor = borrador[k] ?? (actual ? limpio(actual.price) : '');
                    if (!editar) return <span className="font-mono text-foreground/80" title={retirado ? `Retirado: ${retirado.reason}` : undefined}>{actual ? pesos(actual.price) : retirado ? 'Retirado' : '—'}</span>;
                    const sucio = k in borrador;
                    return (
                      <Input value={valor} inputMode="decimal" placeholder={retirado ? 'Retirado' : 'Sin precio'} aria-label={`Precio de ${r.display_name} en ${l.name}`}
                        title={retirado ? `Retirado: ${retirado.reason}. Capturar un importe lo reactiva.` : undefined} data-retirado={retirado ? 'si' : undefined}
                        onChange={(e) => {
                          const v = e.target.value;
                          // Volver al valor vigente (o a vacío si no había precio) retira el cambio del borrador.
                          const igualVigente = actual ? v.trim() === limpio(actual.price) : v.trim() === '';
                          setBorrador((b) => {
                            const n = { ...b };
                            if (igualVigente) delete n[k];
                            else n[k] = v;
                            return n;
                          });
                        }}
                        className={cn('h-7 w-28 font-mono text-xs', sucio && 'border-amber-400 bg-amber-50', sucio && !PRECIO.test(valor.trim()) && 'border-red-400 bg-red-50')} />
                    );
                  },
                })),
                { key: 'acciones', label: '', className: 'w-10', render: (r) => {
                  const puede = editar && listas.some((l) => r.precios[l.id]);
                  return (
                    <button type="button" disabled={!puede} aria-label={`Retirar precio de ${r.display_name}`} onClick={() => setRetirando(r)}
                      title={puede ? 'Retirar precio de una lista (con motivo)' : 'Sin precios vigentes que retirar'}
                      className="flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground hover:bg-red-50 hover:text-red-700 disabled:opacity-40 disabled:hover:bg-transparent">
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  );
                } },
              ]}
            />
            {data.listas.some((l) => !l.active) && <p className="mt-2 px-1 text-[10px] text-muted-foreground">Las listas dadas de baja no se muestran ni admiten precios.</p>}
            {retirando && (
              <RetirarPrecioDialog variante={retirando} listas={listas} onClose={() => setRetirando(null)}
                onDone={async () => { setRetirando(null); await query.reload(); onListasChanged(); }} />
            )}
            {editar && pendientes > 0 && (
              <div className="mt-3 flex flex-wrap items-center gap-2 rounded-lg border border-amber-200 bg-amber-50/60 px-3 py-2">
                <span className="text-[11px] font-medium text-amber-800">{pendientes} precio(s) modificado(s){invalidos ? ' · hay importes no válidos (vacío o más de 2 decimales)' : ''}</span>
                <Input value={motivo} onChange={(e) => setMotivo(e.target.value)} maxLength={500} placeholder="Motivo del cambio (obligatorio)" aria-label="Motivo del cambio de precios"
                  className="h-8 min-w-[200px] flex-1 bg-card text-xs" />
                <Button size="sm" variant="ghost" className="h-8 text-xs" disabled={ocupado} onClick={() => { setBorrador({}); setMotivo(''); }}>Descartar</Button>
                <Button size="sm" className="h-8 gap-1.5 text-xs" disabled={ocupado || invalidos || !motivo.trim()} onClick={() => guardar(data)}>
                  {ocupado ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />} Guardar precios
                </Button>
              </div>
            )}
          </div>
        );
      }}
    </Consulta>
  );
}

export function ListasPreciosView() {
  const { can } = useSession();
  const listas = useApiQuery('/configuracion/listas-precios');
  useRecargaAlCambiar(listas.reload);
  const [dialogo, setDialogo] = useState(null);
  const [version, setVersion] = useState(0);
  const economia = can('finanzas.leer', 'ordenes.economia');
  return (
    <div className="pb-3">
      <Consulta query={listas} label="Cargando listas…">
        {(data) => (
          <div className="flex flex-wrap items-center gap-2 px-1 pt-2">
            {data.items.map((l) => (
              <span key={l.id} className={cn('inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px]', l.active ? 'bg-background' : 'bg-muted/40 text-muted-foreground')}>
                <span className="font-medium">{l.name}</span>
                <span className="font-mono text-[10px] text-muted-foreground">{l.code}</span>
                {l.is_default && <span className="rounded-full bg-primary/10 px-1.5 text-[10px] font-medium text-primary">Predeterminada</span>}
                {!l.active && <EstadoPill estado="baja" />}
                <span className="text-[10px] text-muted-foreground">{l.precios} precios · {l.segmentos} segm. · {l.clientes} clientes</span>
                {data.puede_gestionar && (
                  <button type="button" className="rounded p-0.5 text-muted-foreground hover:text-foreground" aria-label={`Editar lista ${l.name}`} onClick={() => setDialogo({ lista: l })}>
                    <Pencil className="h-3 w-3" />
                  </button>
                )}
              </span>
            ))}
            <Button size="sm" variant="outline" className="h-7 gap-1 text-[11px]" disabled={!data.puede_gestionar} onClick={() => setDialogo({ lista: null })}
              title={data.puede_gestionar ? undefined : 'Requiere gestionar la configuración'}>
              <Plus className="h-3 w-3" /> Nueva lista
            </Button>
          </div>
        )}
      </Consulta>
      {economia ? <MatrizPrecios onListasChanged={listas.reload} version={version} /> : (
        <RestrictedState compact title="Importes restringidos" description="Los precios solo los ve quien tiene permiso de economía (finanzas u órdenes con importes)." />
      )}
      {dialogo && <ListaDialog lista={dialogo.lista} onClose={() => setDialogo(null)} onDone={() => { setDialogo(null); listas.reload(); setVersion((v) => v + 1); }} />}
    </div>
  );
}

