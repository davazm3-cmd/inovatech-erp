import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Check, FileSpreadsheet, Loader2, Pencil, Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import { useApiQuery, useCommand } from '@/lib/useApi';
import { api } from '@/lib/api';
import { useSession } from '@/lib/session';
import { useCambiosSinGuardar } from '@/lib/recargaSegura';
import { Aviso, AvisoVersionVigente, Campo, CompactTable, Consulta, EstadoPill, NativeSelect, RestrictedState, avisarCambio, leerDeLista, mensajeError, pesos, useRecargaAlCambiar, useVersionVigente } from './shared';

const PRECIO = /^(0|[1-9][0-9]{0,11})(\.[0-9]{1,2})?$/;
// Texto numérico sin ceros sobrantes ('10.0000' → '10'), sin pasar por flotante.
// Un concepto puede llevar un precio por papel del puente o por celda del removible (R-100): cada uno es una fila con su detalle.
const nombreFila = (v) => (v.detalle ? `${v.display_name} · ${v.detalle}` : v.display_name);
const esCero = (t) => /^0(\.0{1,2})?$/.test(String(t).trim());
const limpio = (t) => (String(t).includes('.') ? String(t).replace(/\.?0+$/, '') : String(t));
// H-111: tras un 409 de revisión el diálogo conserva lo escrito y adopta la versión vigente (useVersionVigente).
const CAMPOS_LISTA = [
  { k: 'name', f: 'name', label: 'Nombre' }, { k: 'is_default', f: 'is_default', v: (l) => l.is_default, label: 'Predeterminada', fmt: (v) => (v ? 'sí' : 'no') },
  { k: 'active', f: 'active', v: (l) => l.active, label: 'Estado', fmt: (v) => (v ? 'activa' : 'inactiva') },
];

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
          <DialogDescription className="text-xs">Moneda MXN. La lista predeterminada se usa cuando el cliente no tiene lista propia.</DialogDescription>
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
          <span>Lista predeterminada<span className="block text-xs text-muted-foreground">Marcarla desmarca la predeterminada actual. La predeterminada no se desmarca directamente: marca otra.</span></span>
          <Switch checked={form.is_default} disabled={lista?.is_default} onCheckedChange={(v) => setForm((f) => ({ ...f, is_default: v, active: v ? true : f.active }))} aria-label="Lista predeterminada" />
        </label>
        {lista && (
          <label className="flex items-center justify-between gap-3 text-xs">
            <span>Activa<span className="block text-xs text-muted-foreground">No se da de baja mientras la usen clientes.</span></span>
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
  const candidatas = variantes.filter((v) => !v.incluido && listas.some((l) => !v.precios[l.id]));
  const [variante, setVariante] = useState('');
  const [precios, setPrecios] = useState({});
  const sel = candidatas.find((v) => v.id === variante);
  const faltantes = sel ? listas.filter((l) => !sel.precios[l.id]) : [];
  const capturados = faltantes.filter((l) => (precios[l.id] ?? '').trim());
  const validos = capturados.every((l) => PRECIO.test(precios[l.id].trim()));
  return (
    <div className="mb-3 rounded-lg border border-dashed border-primary/40 bg-primary/5 p-3">
      <p className="mb-2 text-xs font-medium text-primary">Nuevo precio manual</p>
      {!candidatas.length ? <p className="text-xs text-muted-foreground">Todas las variantes del catálogo ya tienen precio en las listas activas.</p> : (
        <div className="space-y-2">
          <NativeSelect value={variante} onChange={(e) => { setVariante(e.target.value); setPrecios({}); }} aria-label="Variante del catálogo">
            <option value="">Selecciona la variante del catálogo…</option>
            {candidatas.map((v) => <option key={v.id} value={v.id}>{nombreFila(v)} · {v.category}</option>)}
          </NativeSelect>
          {sel && (
            <div className="grid gap-2 sm:grid-cols-3">
              {faltantes.map((l) => (
                <label key={l.id} className="space-y-1">
                  <span className="block text-xs font-medium uppercase tracking-wide text-muted-foreground">{l.name} ($)</span>
                  <Input value={precios[l.id] ?? ''} onChange={(e) => setPrecios((p) => ({ ...p, [l.id]: e.target.value }))} inputMode="decimal" aria-label={`Precio en ${l.name}`}
                    className={cn('h-8 font-mono text-xs', (precios[l.id] ?? '').trim() && !PRECIO.test(precios[l.id].trim()) && 'border-red-400')} />
                </label>
              ))}
            </div>
          )}
        </div>
      )}
      <div className="mt-2 flex items-center gap-2">
        <Button size="sm" className="h-7 gap-1.5 text-xs" disabled={!sel || !capturados.length || !validos}
          onClick={() => onAgregar(capturados.map((l) => ({ listId: l.id, filaId: sel.id, price: precios[l.id].trim() })))}>
          <Plus className="h-3 w-3" /> Agregar a la lista
        </Button>
        <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={onCancelar}>Cancelar</Button>
        <span className="text-xs text-muted-foreground">Se guarda junto con los demás cambios, con su motivo.</span>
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
    try { vigente = (await api('/configuracion/precios'))?.variantes?.find((v) => v.id === variante.id) ?? null; } catch { vigente = null; }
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
        retiros: elegidas.map((l) => ({ price_list_id: l.id, catalog_item_id: variante.catalog_item_id, price_key: variante.price_key, expected_revision: variante.precios[l.id].revision })) });
      toast.success('Precio retirado', { description: `${nombreFila(variante)} · ${r.retirados} lista(s) · motivo registrado en auditoría` });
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
          <DialogTitle className="text-base">Retirar precio de {nombreFila(variante)}</DialogTitle>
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
  useCambiosSinGuardar('precios', Object.keys(borrador).length > 0, { etiqueta: 'las listas de precios' }); // regla única (lib/recargaSegura.js)
  const [motivo, setMotivo] = useState('');
  const [sinCargo, setSinCargo] = useState(false);
  const [agregando, setAgregando] = useState(false);
  const [retirando, setRetirando] = useState(null);
  const [ocupado, setOcupado] = useState(false);
  const clave = (l, i) => `${l}:${i}`;
  const guardar = async (data) => {
    const cambios = Object.entries(borrador).map(([k, price]) => {
      const listId = k.slice(0, k.indexOf(':')), filaId = k.slice(listId.length + 1);
      const variante = data.variantes.find((v) => v.id === filaId);
      // Un precio retirado se reactiva con la revisión de su fila; uno que nunca existió, con '0'.
      const actual = variante?.precios[listId] ?? variante?.retirados?.[listId];
      return { price_list_id: listId, catalog_item_id: variante?.catalog_item_id, price_key: variante?.price_key, expected_revision: actual?.revision ?? '0', price: price.trim(), sin_cargo: esCero(price) };
    });
    setOcupado(true);
    try {
      const r = await enviarComando('/configuracion/precios', { reason: motivo.trim(), cambios });
      toast.success('Precios guardados', { description: `${r.aplicados} precio(s) aplicados · motivo registrado en auditoría` });
      setBorrador({}); setMotivo(''); setSinCargo(false); setAgregando(false);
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
        const ceros = Object.values(borrador).filter(esCero).length;
        const invalidos = Object.values(borrador).some((v) => !PRECIO.test(v.trim()));
        return (
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 px-1 pb-3 pt-2">
              <p className="text-xs text-muted-foreground">Precio por variante del catálogo · pesos MXN · {listas.length} listas activas</p>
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
                onAgregar={(filas) => { setBorrador((b) => ({ ...b, ...Object.fromEntries(filas.map((f) => [clave(f.listId, f.filaId), f.price])) })); setAgregando(false); }} />
            )}
            <CompactTable
              rows={data.variantes}
              rowKey={(r) => r.id}
              rowClassName={(r) => (r.enabled ? undefined : 'opacity-60')}
              columns={[
                { key: 'variante', label: 'Tipo de trabajo', render: (r) => (
                  <div><p className="font-medium text-foreground">{r.display_name}</p>{r.detalle && <p className="text-xs text-foreground">{r.detalle}</p>}<p className="text-xs text-muted-foreground">{r.category} · {r.unit}{r.enabled ? '' : ' · deshabilitada en el catálogo'}</p>
                    {r.por_revisar && <p className="text-xs font-medium text-amber-700" data-por-revisar="si">Por revisar: la unidad de cobro cambió de {r.por_revisar_de} a {r.por_revisar_a}</p>}</div>
                ) },
                ...listas.map((l) => ({
                  key: l.id, label: `${l.name}${l.is_default ? ' ★' : ''}`, render: (r) => {
                    const actual = r.precios[l.id];
                    const retirado = r.retirados?.[l.id];
                    if (r.incluido) return <span className="text-xs text-muted-foreground">Incluido</span>;
                    const k = clave(l.id, r.id);
                    const valor = borrador[k] ?? (actual ? limpio(actual.price) : '');
                    if (!editar) return <span className="font-mono text-foreground/80" title={retirado ? `Retirado: ${retirado.reason}` : undefined}>{actual ? pesos(actual.price) : retirado ? 'Retirado' : '—'}</span>;
                    const sucio = k in borrador;
                    return (
                      <Input value={valor} inputMode="decimal" placeholder={retirado ? 'Retirado' : 'Sin precio'} aria-label={`Precio de ${nombreFila(r)} en ${l.name}`}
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
                          setSinCargo(false);
                        }}
                        className={cn('h-7 w-28 font-mono text-xs', sucio && 'border-amber-400 bg-amber-50', sucio && !PRECIO.test(valor.trim()) && 'border-red-400 bg-red-50')} />
                    );
                  },
                })),
                { key: 'acciones', label: '', className: 'w-10', render: (r) => {
                  const puede = editar && listas.some((l) => r.precios[l.id]);
                  return (
                    <button type="button" disabled={!puede} aria-label={`Retirar precio de ${nombreFila(r)}`} onClick={() => setRetirando(r)}
                      title={puede ? 'Retirar precio de una lista (con motivo)' : 'Sin precios vigentes que retirar'}
                      className="flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground hover:bg-red-50 hover:text-red-700 disabled:opacity-40 disabled:hover:bg-transparent">
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  );
                } },
              ]}
            />
            {data.listas.some((l) => !l.active) && <p className="mt-2 px-1 text-xs text-muted-foreground">Las listas dadas de baja no se muestran ni admiten precios.</p>}
            {retirando && (
              <RetirarPrecioDialog variante={retirando} listas={listas} onClose={() => setRetirando(null)}
                onDone={async () => { setRetirando(null); await query.reload(); onListasChanged(); }} />
            )}
            {editar && pendientes > 0 && (
              <div className="mt-3 flex flex-wrap items-center gap-2 rounded-lg border border-amber-200 bg-amber-50/60 px-3 py-2">
                <span className="text-xs font-medium text-amber-800">{pendientes} precio(s) modificado(s){invalidos ? ' · hay importes no válidos (vacío o más de 2 decimales)' : ''}</span>
                <Input value={motivo} onChange={(e) => setMotivo(e.target.value)} maxLength={500} placeholder="Motivo del cambio (obligatorio)" aria-label="Motivo del cambio de precios"
                  className="h-8 min-w-[200px] flex-1 bg-card text-xs" />
                {ceros > 0 && (
                  <label className="flex items-center gap-2 text-xs text-amber-900">
                    <input type="checkbox" checked={sinCargo} onChange={(e) => setSinCargo(e.target.checked)} data-testid="precios-sin-cargo" />
                    Confirmo que {ceros === 1 ? 'el precio en $0 va sin cargo' : `los ${ceros} precios en $0 van sin cargo`}
                  </label>
                )}
                <Button size="sm" variant="ghost" className="h-8 text-xs" disabled={ocupado} onClick={() => { setBorrador({}); setMotivo(''); setSinCargo(false); }}>Descartar</Button>
                <Button size="sm" className="h-8 gap-1.5 text-xs" disabled={ocupado || invalidos || !motivo.trim() || (ceros > 0 && !sinCargo)} onClick={() => guardar(data)}>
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
              <span key={l.id} className={cn('inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-1 text-xs', l.active ? 'bg-background' : 'bg-muted/40 text-muted-foreground')}>
                <span className="font-medium">{l.name}</span>
                <span className="font-mono text-xs text-muted-foreground">{l.code}</span>
                {l.is_default && <span className="whitespace-nowrap rounded-full bg-primary/10 px-1.5 text-xs font-medium text-primary">Predeterminada</span>}
                {!l.active && <EstadoPill estado="baja" />}
                <span className="text-xs text-muted-foreground">{l.precios} precios · {l.clientes} clientes</span>
                {data.puede_gestionar && (
                  <button type="button" className="rounded p-0.5 text-muted-foreground hover:text-foreground" aria-label={`Editar lista ${l.name}`} onClick={() => setDialogo({ lista: l })}>
                    <Pencil className="h-3 w-3" />
                  </button>
                )}
              </span>
            ))}
            <Button size="sm" variant="outline" className="h-7 gap-1 text-xs" disabled={!data.puede_gestionar} onClick={() => setDialogo({ lista: null })}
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

