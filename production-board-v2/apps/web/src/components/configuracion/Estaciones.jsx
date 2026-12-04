import { SEDES_ACTIVAS } from '@/lib/sedes';
import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import { ArrowDown, ArrowUp, Check, ExternalLink, GitBranch, Loader2, Plus, Route } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import { useApiQuery, useCommand } from '@/lib/useApi';
import { useSession } from '@/lib/session';
import { puedeAbrir } from '@/lib/orderConfig';
import {
  Aviso, AvisoVersionVigente, Campo, CompactTable, Confirmar, Consulta, EstadoPill, NativeSelect, RowMenu, avisarCambio, leerDeLista, mensajeError,
  useRecargaAlCambiar, useVersionVigente,
} from './shared';

// Estaciones y líneas de producción (API del módulo Rutas: /produccion/estaciones y /produccion/lineas); este es el único lugar
// donde se editan (SPEC-PRODUCCION D-P5). Las estaciones
// son comunes a todas las líneas; el «flujo por tipo de trabajo» es la secuencia de nodos de la ruta publicada de cada
// línea y se edita en Producción → Rutas de producción (borrador, validación y publicación), no aquí.
const TIPOS = { operativa: 'Operativa', calidad: 'Calidad', entrega: 'Entrega' };
const TIPOS_NODO = { obligatorio: 'Obligatorio', opcional: 'Opcional', condicional: 'Condicional', paralelo: 'Paralelo', decision: 'Decisión' };
const CODIGO = /^[a-z][a-z0-9_]{1,30}$/;
// H-111: tras un 409 de revisión el diálogo conserva lo escrito y adopta la versión vigente (useVersionVigente). En las
// acciones de una fila (activar o desactivar) no hay nada escrito: se avisa y se vuelve a leer la lista.
const conflictoFila = (e) => {
  if (e.status === 409 && e.code === 'REVISION_CAMBIO') { avisarCambio(); return 'Otra persona la cambió; se actualizó la lista. Revisa y vuelve a intentarlo.'; }
  return mensajeError(e);
};
const CAMPOS_ESTACION = [
  { k: 'label', f: 'label', label: 'Nombre' }, { k: 'description', f: 'description', label: 'Descripción' },
  { k: 'kind', f: 'kind', label: 'Tipo', fmt: (v) => TIPOS[v] ?? v }, { k: 'on_board', f: 'on_board', v: (s) => s.on_board, label: 'En el tablero', fmt: (v) => (v ? 'sí' : 'no') },
  { k: 'responsible', f: 'responsible_user_id', v: (s) => s.responsible?.id ?? '', label: 'Responsable', fmt: (v) => v?.display_name ?? v?.name ?? 'Sin responsable' },
  ...(SEDES_ACTIVAS ? [{ k: 'site', f: 'site_id', v: (s) => s.site?.id ?? '', label: 'Sede', fmt: (v) => v?.display_name ?? v?.name ?? 'Sin sede' }] : []),
  { k: 'block_stops', f: 'block_stops', v: (s) => (s.block_stops === true ? 'si' : s.block_stops === false ? 'no' : ''), label: 'Bloqueo de equipo', fmt: (v) => (v === 'si' || v === true ? 'Detiene' : v === 'no' || v === false ? 'Solo avisa' : 'Sin elegir') },
  { k: 'active', label: 'Estado', fmt: (v) => (v ? 'activa' : 'inactiva') },
];
const CAMPOS_LINEA = [{ k: 'label', f: 'label', label: 'Nombre' }, { k: 'active', label: 'Estado', fmt: (v) => (v ? 'activa' : 'inactiva') }];

function EstacionDialog({ estacion, users, sites, onClose, onDone }) {
  const { enviarComando } = useCommand();
  const version = useVersionVigente(estacion, { leer: leerDeLista('/produccion/estaciones', estacion?.id, 'stations'), campos: CAMPOS_ESTACION });
  const [form, setForm] = useState({
    code: '', label: estacion?.label ?? '', description: estacion?.description ?? '', kind: estacion?.kind ?? 'operativa',
    on_board: estacion?.on_board ?? true, responsible_user_id: estacion?.responsible?.id ?? '', site_id: estacion?.site?.id ?? '',
    block_stops: estacion?.block_stops === true ? 'si' : estacion?.block_stops === false ? 'no' : '',
  });
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState('');
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const codigoOk = !form.code.trim() || CODIGO.test(form.code.trim());
  const valido = form.label.trim() && form.label.trim().length <= 80 && form.description.length <= 200 && codigoOk;
  const enviar = async () => {
    setOcupado(true); setError('');
    const campos = {
      label: form.label.trim(), description: form.description.trim() || null, kind: form.kind, on_board: form.on_board,
      responsible_user_id: form.responsible_user_id || null, site_id: form.site_id || null,
    };
    // DEC-4: sin valor de fábrica; solo se envía cuando el laboratorio ya eligió.
    if (form.block_stops) campos.block_stops = form.block_stops === 'si';
    try {
      const r = estacion
        ? await enviarComando(`/produccion/estaciones/${estacion.id}`, { ...campos, expected_revision: version.revision })
        : await enviarComando('/produccion/estaciones', { ...campos, ...(form.code.trim() ? { code: form.code.trim() } : {}) });
      toast.success(estacion ? 'Estación actualizada' : 'Estación agregada', { description: `${campos.label} · ${r.station_code}` });
      avisarCambio();
      onDone();
    } catch (e) { if (await version.resolver(e, { form, setForm })) avisarCambio(); else setError(mensajeError(e)); } finally { setOcupado(false); }
  };
  return (
    <Dialog open onOpenChange={(v) => { if (!v && !ocupado) onClose(); }}>
      <DialogContent className="max-h-[90vh] max-w-lg overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="text-base">{estacion ? `Editar estación ${estacion.code}` : 'Agregar estación'}</DialogTitle>
          <DialogDescription className="text-xs">La estación es común a todas las líneas; para usarla en un flujo, agrégala a la ruta en Producción → Rutas.</DialogDescription>
        </DialogHeader>
        {error && <Aviso tono="rojo" role="alert">{error}</Aviso>}
        <AvisoVersionVigente cambiados={version.cambiados} />
        <div className="grid gap-3 sm:grid-cols-2">
          <Campo label="Nombre" htmlFor="est-nombre"><Input id="est-nombre" value={form.label} onChange={set('label')} maxLength={80} className="h-8 text-xs" /></Campo>
          {!estacion && (
            <Campo label="Código (opcional)" htmlFor="est-code" hint="Vacío: se genera a partir del nombre. No se edita después." error={codigoOk ? null : 'Minúsculas, números y _ ; empieza con letra.'}>
              <Input id="est-code" value={form.code} onChange={set('code')} maxLength={31} className="h-8 font-mono text-xs" />
            </Campo>
          )}
          <Campo label="Tipo" htmlFor="est-tipo" hint="Solo puede haber una estación activa de Calidad y una de Entrega.">
            <NativeSelect id="est-tipo" value={form.kind} onChange={set('kind')}>
              {Object.entries(TIPOS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </NativeSelect>
          </Campo>
          <Campo label="Responsable" htmlFor="est-resp">
            <NativeSelect id="est-resp" value={form.responsible_user_id} onChange={set('responsible_user_id')}>
              <option value="">Sin responsable</option>
              {users.map((u) => <option key={u.id} value={u.id}>{u.display_name}{u.position ? ` · ${u.position}` : ''}</option>)}
              {estacion?.responsible && !users.some((u) => u.id === estacion.responsible.id) && <option value={estacion.responsible.id}>{estacion.responsible.display_name} (inactivo)</option>}
            </NativeSelect>
          </Campo>
          {SEDES_ACTIVAS && (
            <Campo label="Sede" htmlFor="est-sede">
              <NativeSelect id="est-sede" value={form.site_id} onChange={set('site_id')}>
                <option value="">Sin sede</option>
                {sites.map((s) => <option key={s.id} value={s.id}>{s.display_name}</option>)}
                {estacion?.site && !sites.some((s) => s.id === estacion.site.id) && <option value={estacion.site.id}>{estacion.site.display_name} (baja)</option>}
              </NativeSelect>
            </Campo>
          )}
          {estacion && (
            <Campo label="Bloqueo de un equipo de esta estación" htmlFor="est-bloqueo" hint="«Detiene»: no entran piezas hasta que un supervisor fuerce con motivo. «Solo avisa»: se muestra el bloqueo y las piezas siguen entrando.">
              <NativeSelect id="est-bloqueo" value={form.block_stops} onChange={set('block_stops')}>
                {!estacion.block_stops && estacion.block_stops !== false && <option value="">Sin elegir</option>}
                <option value="si">Detiene</option>
                <option value="no">Solo avisa</option>
              </NativeSelect>
            </Campo>
          )}
          <label className="flex items-center justify-between gap-3 text-xs sm:pt-5">
            <span>Visible en el tablero</span>
            <Switch checked={form.on_board} onCheckedChange={(v) => setForm((f) => ({ ...f, on_board: v }))} aria-label="Visible en el tablero" />
          </label>
        </div>
        <Campo label="Descripción (opcional)" htmlFor="est-desc">
          <Textarea id="est-desc" value={form.description} onChange={set('description')} maxLength={200} rows={2} className="text-xs" />
        </Campo>
        <DialogFooter className="gap-2">
          <Button variant="ghost" size="sm" onClick={onClose} disabled={ocupado}>Cancelar</Button>
          <Button size="sm" onClick={enviar} disabled={ocupado || !valido}>{ocupado ? 'Guardando…' : estacion ? 'Guardar estación' : 'Agregar estación'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// Flujo por línea: nodos de la versión publicada (o del borrador si aún no hay publicada) de cada ruta de la línea.
// Tablets de una estación (paso 4 de la hoja de ruta): la tablet se registra abriendo este diálogo EN ella, porque el
// servidor le deja una cookie propia; desde otro equipo solo se consultan y revocan. El escáner toma la estación de esa
// cookie, nunca de lo que mande el navegador.
function TabletsDialog({ estacion, onClose }) {
  const { enviarComando } = useCommand();
  const lista = useApiQuery(`/produccion/estaciones/${estacion.id}/dispositivos`);
  const [etiqueta, setEtiqueta] = useState('');
  const [revocar, setRevocar] = useState(null);
  const [motivo, setMotivo] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState('');
  const registrar = async () => {
    setOcupado(true); setError('');
    try {
      await enviarComando(`/produccion/estaciones/${estacion.id}/dispositivos`, { etiqueta: etiqueta.trim() });
      toast.success('Tablet registrada', { description: `${etiqueta.trim()} · ${estacion.label}. Abre /estacion en esta tablet.` });
      setEtiqueta(''); lista.reload();
    } catch (e) { setError(mensajeError(e)); } finally { setOcupado(false); }
  };
  const confirmarRevocacion = async () => {
    setOcupado(true); setError('');
    try {
      await enviarComando(`/produccion/dispositivos/${revocar.id}/revocacion`, { motivo: motivo.trim() });
      toast.success('Tablet revocada', { description: revocar.label });
      setRevocar(null); setMotivo(''); lista.reload();
    } catch (e) { setError(mensajeError(e)); if (e.status === 404) lista.reload(); } finally { setOcupado(false); }
  };
  return (
    <Dialog open onOpenChange={(v) => { if (!v && !ocupado) onClose(); }}>
      <DialogContent className="max-h-[90vh] max-w-lg overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="text-base">Tablets de {estacion.label}</DialogTitle>
          <DialogDescription className="text-xs">Para registrar una tablet, abre este diálogo en la propia tablet: queda ligada a esta estación en ese navegador. Revocarla la desconecta del escáner.</DialogDescription>
        </DialogHeader>
        {lista.loading && !lista.data && <p role="status" className="text-xs text-muted-foreground">Cargando tablets…</p>}
        {lista.error && <Aviso tono="ambar">No se pudieron consultar las tablets: {mensajeError(lista.error)}</Aviso>}
        {lista.data && (
          <ul aria-label="Tablets registradas" className="space-y-1.5">
            {!lista.data.items.length && <li className="text-[11px] text-muted-foreground">Ninguna tablet registrada en esta estación.</li>}
            {lista.data.items.map((d) => (
              <li key={d.id} className={cn('flex items-center justify-between gap-2 rounded-md border px-2.5 py-1.5 text-xs', !d.active && 'opacity-60')}>
                <span className="min-w-0">
                  <span className="font-medium">{d.label}</span>
                  {!d.active && <span className="ml-1.5"><EstadoPill estado="inactivo" label="Revocada" /></span>}
                  {!d.active && d.revoke_reason && <span className="block text-[10px] text-muted-foreground">Motivo: {d.revoke_reason}</span>}
                </span>
                {d.active && <Button size="sm" variant="ghost" className="h-7 text-xs text-destructive" disabled={ocupado} onClick={() => { setRevocar(d); setMotivo(''); setError(''); }}>Revocar…</Button>}
              </li>
            ))}
          </ul>
        )}
        {revocar ? (
          <div className="space-y-2 rounded-md border border-red-200 bg-red-50/50 p-3">
            <Campo label={`Motivo para revocar «${revocar.label}»`} htmlFor="tablet-motivo">
              <Textarea id="tablet-motivo" value={motivo} onChange={(e) => setMotivo(e.target.value)} maxLength={500} rows={2} className="text-xs" />
            </Campo>
            <div className="flex justify-end gap-2">
              <Button size="sm" variant="ghost" disabled={ocupado} onClick={() => setRevocar(null)}>Cancelar</Button>
              <Button size="sm" variant="destructive" disabled={ocupado || !motivo.trim()} onClick={confirmarRevocacion}>{ocupado ? 'Revocando…' : 'Revocar tablet'}</Button>
            </div>
          </div>
        ) : (
          <Campo label="Registrar esta tablet" htmlFor="tablet-etiqueta" hint="Nombre para reconocerla, por ejemplo «Tablet Diseño 1».">
            <div className="flex gap-2">
              <Input id="tablet-etiqueta" value={etiqueta} onChange={(e) => setEtiqueta(e.target.value)} maxLength={120} className="h-8 text-xs" />
              <Button size="sm" className="h-8 text-xs" disabled={ocupado || !etiqueta.trim()} onClick={registrar}>{ocupado ? 'Registrando…' : 'Registrar'}</Button>
            </div>
          </Campo>
        )}
        {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
        <DialogFooter><Button variant="ghost" size="sm" onClick={onClose} disabled={ocupado}>Cerrar</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function FlujoPorLinea({ rutas, estaciones, onNavigateModule }) {
  const { can } = useSession();
  const lineas = useMemo(() => {
    const m = new Map();
    for (const r of rutas.routes) {
      const l = m.get(r.line.code) ?? { ...r.line, rutas: [] };
      l.rutas.push(r);
      m.set(r.line.code, l);
    }
    return [...m.values()].sort((a, b) => a.label.localeCompare(b.label));
  }, [rutas]);
  const [sel, setSel] = useState(null);
  const linea = lineas.find((l) => l.code === sel) ?? lineas[0];
  const etiqueta = (code) => estaciones.find((s) => s.code === code)?.label ?? code;
  return (
    <div className="mt-4 rounded-lg border bg-background p-3">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 text-[12px] font-semibold text-foreground"><Route className="h-3.5 w-3.5 text-primary" /> Flujo por tipo de trabajo</p>
        {/* AUD-65: solo a quien puede abrir Producción › Rutas de producción. */}
        {onNavigateModule && puedeAbrir('produccion', 'rutas', can) && (
          <Button size="sm" variant="outline" className="h-7 gap-1.5 text-[11px]" onClick={() => onNavigateModule('produccion', 'rutas')}
            title="El flujo de cada línea se edita en Producción › Rutas de producción">
            Abrir Rutas de producción <ExternalLink className="h-3 w-3" />
          </Button>
        )}
      </div>
      <p className="mb-2 text-[10px] text-muted-foreground">
        La secuencia de cada línea es la ruta publicada (las unidades en curso conservan la versión con la que iniciaron). Para cambiarla se crea un borrador de la ruta, se valida y se publica en Producción → pestaña «Rutas de producción».
      </p>
      {!lineas.length ? <p className="text-[11px] text-muted-foreground">Sin rutas registradas.</p> : (
        <>
          <div role="tablist" aria-label="Líneas de producción" className="mb-2 flex flex-wrap gap-1.5">
            {lineas.map((l) => (
              <button key={l.code} type="button" role="tab" aria-selected={l.code === linea.code} onClick={() => setSel(l.code)}
                className={cn('rounded-full border px-3 py-1 text-[11px] font-medium transition-colors',
                  l.code === linea.code ? 'border-primary bg-primary/10 text-primary' : 'border-border bg-background text-muted-foreground hover:text-foreground')}>
                {l.label}<span className="ml-1.5 text-[10px] opacity-70">{l.rutas.length}</span>
              </button>
            ))}
          </div>
          <div className="space-y-2">
            {linea.rutas.map((r) => (
              <div key={r.id} data-ruta={r.code} className="rounded-md border p-2.5">
                <p className="flex flex-wrap items-center gap-1.5 text-[12px] font-medium text-foreground">
                  <GitBranch className="h-3.5 w-3.5 text-muted-foreground" /> {r.name}
                  <span className="font-mono text-[10px] text-muted-foreground">{r.code}</span>
                  {r.current ? <EstadoPill estado={r.current.status === 'publicada' ? 'activa' : 'pendiente'} label={`${r.current.status === 'publicada' ? 'Publicada' : 'Borrador'} v${r.current.version}`} />
                    : <EstadoPill estado="baja" label="Sin versión" />}
                  {!r.active && <EstadoPill estado="baja" label="Ruta inactiva" />}
                </p>
                {r.current?.nodes?.length ? (
                  <ol className="mt-2 space-y-1">
                    {r.current.nodes.map((n) => (
                      <li key={n.ordinal} className="flex items-center gap-2 text-[11px]">
                        <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded bg-primary/10 font-mono text-[10px] font-semibold text-primary">{String(n.ordinal).padStart(2, '0')}</span>
                        <span className="font-medium text-foreground">{n.label}</span>
                        <span className="text-muted-foreground">· {etiqueta(n.station_code)}</span>
                        {n.node_type !== 'obligatorio' && <span className="rounded-full border px-1.5 text-[10px] text-muted-foreground">{TIPOS_NODO[n.node_type] ?? n.node_type}</span>}
                      </li>
                    ))}
                  </ol>
                ) : <p className="mt-1 text-[11px] text-muted-foreground">Sin nodos.</p>}
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

export function EstacionesView({ onNavigateModule }) {
  const { enviarComando } = useCommand();
  const query = useApiQuery('/produccion/estaciones');
  const rutas = useApiQuery('/produccion/rutas');
  useRecargaAlCambiar(() => { query.reload(); rutas.reload(); });
  const [dialogo, setDialogo] = useState(null);
  const [estado, setEstado] = useState(null);
  const [tablets, setTablets] = useState(null);
  const [orden, setOrden] = useState(null); // ids en el orden propuesto (borrador local)
  const [ocupado, setOcupado] = useState(false);

  const cambiarEstado = async () => {
    setOcupado(true);
    try {
      await enviarComando(`/produccion/estaciones/${estado.id}`, { expected_revision: estado.revision, active: !estado.active });
      toast.success(estado.active ? 'Estación desactivada' : 'Estación reactivada', { description: estado.label });
      setEstado(null);
      avisarCambio();
    } catch (e) {
      toast.error(estado.active ? 'No se desactivó la estación' : 'No se reactivó la estación', { description: conflictoFila(e) });
    } finally { setOcupado(false); }
  };
  const guardarOrden = async (stations) => {
    setOcupado(true);
    try {
      const items = orden.map((id) => ({ id, expected_revision: stations.find((s) => s.id === id).revision }));
      const r = await enviarComando('/produccion/estaciones/orden', { items });
      toast.success('Orden de estaciones guardado', { description: `${r.updated} estación(es) cambiaron de posición` });
      setOrden(null);
      avisarCambio();
    } catch (e) {
      toast.error('No se guardó el orden', { description: e.status === 409 ? `${mensajeError(e)}. Se recargaron las estaciones vigentes.` : mensajeError(e) });
      if (e.status === 409) { setOrden(null); query.reload(); }
    } finally { setOcupado(false); }
  };

  return (
    <Consulta query={query} label="Cargando estaciones…" restricted="Tu perfil no puede consultar las estaciones de producción.">
      {(data) => {
        const porId = new Map(data.stations.map((s) => [s.id, s]));
        const lista = orden ? orden.map((id) => porId.get(id)).filter(Boolean) : data.stations;
        const mover = (i, d) => {
          const ids = lista.map((s) => s.id);
          [ids[i], ids[i + d]] = [ids[i + d], ids[i]];
          setOrden(ids.join() === data.stations.map((s) => s.id).join() ? null : ids);
        };
        const responsables = [...new Map(data.stations.filter((s) => s.active && s.responsible).map((s) => [s.responsible.id, s.responsible])).values()];
        return (
          <div className="pb-3">
            <div className="flex flex-wrap items-center justify-between gap-2 px-1 pb-3 pt-2">
              <p className="text-[11px] text-muted-foreground">
                {data.stations.filter((s) => s.active).length} estaciones activas · {data.stations.length} registradas
                {!data.capacity_configured && ' · capacidad pendiente de configurar'}
              </p>
              <Button size="sm" className="h-8 gap-1.5 text-xs" disabled={!data.puede_editar || Boolean(orden)} onClick={() => setDialogo({ estacion: null })}
                title={data.puede_editar ? undefined : 'Requiere configurar Producción'}>
                <Plus className="h-3.5 w-3.5" /> Agregar estación
              </Button>
            </div>
            <ol className="space-y-2">
              {lista.map((s, i) => (
                <li key={s.id} className={cn('flex items-start gap-3 rounded-lg border bg-background px-3 py-2.5', !s.active && 'opacity-60')}>
                  <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-primary/10 font-mono text-[11px] font-semibold text-primary">
                    {String(i + 1).padStart(2, '0')}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-center gap-1.5 text-[13px] font-medium text-foreground">
                      {s.label}
                      <span className="font-mono text-[10px] font-normal text-muted-foreground">{s.code}</span>
                      {s.kind !== 'operativa' && <span className="rounded-full border border-violet-200 bg-violet-50 px-1.5 text-[10px] text-violet-700">{TIPOS[s.kind]}</span>}
                      {!s.on_board && <span className="rounded-full border px-1.5 text-[10px] text-muted-foreground">fuera del tablero</span>}
                      {!s.active && <EstadoPill estado="inactivo" label="Inactiva" />}
                    </p>
                    {s.description && <p className="text-[11px] text-muted-foreground">{s.description}</p>}
                    {s.block_stops == null
                      ? <p className="mt-1 text-[11px] text-amber-700" data-testid="estacion-bloqueo-sin-elegir">Falta elegir si el bloqueo detiene esta estación.</p>
                      : <p className="mt-1 text-[10px] text-muted-foreground">Bloqueo de equipo: {s.block_stops ? 'detiene' : 'solo avisa'}</p>}
                    <p className="mt-1 text-[11px] text-foreground/80">
                      <span className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">Responsable: </span>{s.responsible?.display_name ?? 'Sin responsable'}
                      {s.site && <span className="text-muted-foreground"> · {s.site.display_name}</span>}
                    </p>
                    <p className="mt-0.5 text-[10px] text-muted-foreground">
                      {s.units_here} UP aquí · {s.units_pending} por llegar
                      {s.capacity ? ` · ${s.capacity.capacidad_dia}/día · ${s.capacity.minutos_estandar} min estándar` : ' · sin capacidad configurada'}
                      {s.published_routes.length ? ` · rutas: ${s.published_routes.join(', ')}` : ' · en ninguna ruta publicada'}
                    </p>
                  </div>
                  {data.puede_editar && (
                    <div className="flex shrink-0 items-center gap-0.5">
                      <button type="button" disabled={i === 0 || ocupado} onClick={() => mover(i, -1)} aria-label={`Subir ${s.label}`}
                        className="flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground hover:bg-muted disabled:opacity-30"><ArrowUp className="h-3.5 w-3.5" /></button>
                      <button type="button" disabled={i === lista.length - 1 || ocupado} onClick={() => mover(i, 1)} aria-label={`Bajar ${s.label}`}
                        className="flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground hover:bg-muted disabled:opacity-30"><ArrowDown className="h-3.5 w-3.5" /></button>
                      <RowMenu label={`Acciones de ${s.label}`} acciones={[
                        { label: 'Editar…', disabled: Boolean(orden), onSelect: () => setDialogo({ estacion: s }) },
                        { label: 'Tablets…', disabled: Boolean(orden), onSelect: () => setTablets(s) },
                        { label: s.active ? 'Desactivar' : 'Reactivar', destructive: s.active, disabled: Boolean(orden), onSelect: () => setEstado(s) },
                      ]} />
                    </div>
                  )}
                </li>
              ))}
            </ol>
            {orden && (
              <div role="region" aria-label="Orden de estaciones sin guardar" className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50/60 px-3 py-2">
                <span className="text-[11px] font-medium text-amber-800">Orden modificado (afecta el orden de presentación en el tablero; no cambia las rutas)</span>
                <div className="flex gap-2">
                  <Button size="sm" variant="ghost" className="h-8 text-xs" disabled={ocupado} onClick={() => setOrden(null)}>Descartar</Button>
                  <Button size="sm" className="h-8 gap-1.5 text-xs" disabled={ocupado} onClick={() => guardarOrden(data.stations)}>
                    {ocupado ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />} Guardar orden
                  </Button>
                </div>
              </div>
            )}
            {!data.puede_editar && <p className="mt-2 px-1 text-[10px] text-muted-foreground">Solo lectura: administrar estaciones requiere el permiso de configuración de Producción.</p>}

            {rutas.data && <FlujoPorLinea rutas={rutas.data} estaciones={data.stations} onNavigateModule={onNavigateModule} />}
            {rutas.error && <Aviso tono="ambar" className="mt-3">No se pudo consultar el flujo por línea: {mensajeError(rutas.error)}</Aviso>}

            <div className="mt-4 rounded-lg border bg-muted/30 p-3">
              <p className="mb-1 text-[11px] font-semibold text-foreground">Responsables asignados</p>
              <p className="mb-2 text-[10px] text-muted-foreground">Base para medir la productividad de cada responsable por estación.</p>
              <div className="flex flex-wrap gap-1.5">
                {!responsables.length && <span className="text-[11px] text-muted-foreground">Ninguna estación tiene responsable.</span>}
                {responsables.map((u) => {
                  const n = data.stations.filter((s) => s.active && s.responsible?.id === u.id).length;
                  return (
                    <span key={u.id} className="inline-flex items-center gap-1.5 rounded-full border border-primary/30 bg-primary/10 px-2.5 py-1 text-[11px] text-primary">
                      {u.display_name}<span className="font-mono text-[10px] text-primary/70">{n} {n === 1 ? 'estación' : 'estaciones'}</span>
                    </span>
                  );
                })}
              </div>
            </div>

            {tablets && <TabletsDialog estacion={tablets} onClose={() => setTablets(null)} />}
            {dialogo && <EstacionDialog estacion={dialogo.estacion} users={data.users} sites={data.sites} onClose={() => setDialogo(null)} onDone={() => setDialogo(null)} />}
            <Confirmar abierto={Boolean(estado)} titulo={estado?.active ? 'Desactivar estación' : 'Reactivar estación'} accion={estado?.active ? 'Desactivar' : 'Reactivar'}
              destructiva={estado?.active} ocupado={ocupado} onConfirmar={cambiarEstado} onCancelar={() => setEstado(null)}
              descripcion={estado?.active
                ? <p>«{estado?.label}» dejará de ofrecerse. El servidor lo rechaza si tiene unidades en curso o si una ruta publicada la usa.</p>
                : <p>«{estado?.label}» volverá a estar disponible para las rutas.</p>} />
          </div>
        );
      }}
    </Consulta>
  );
}

function LineaDialog({ linea, onClose, onDone }) {
  const { enviarComando } = useCommand();
  const [form, setForm] = useState({ code: '', label: linea?.label ?? '' });
  const version = useVersionVigente(linea, { leer: leerDeLista('/produccion/lineas', linea?.id, 'lines'), campos: CAMPOS_LINEA });
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState('');
  const codigoOk = !form.code.trim() || CODIGO.test(form.code.trim());
  const valido = form.label.trim() && form.label.trim().length <= 80 && codigoOk;
  const enviar = async () => {
    setOcupado(true); setError('');
    try {
      const r = linea
        ? await enviarComando(`/produccion/lineas/${linea.id}`, { expected_revision: version.revision, label: form.label.trim() })
        : await enviarComando('/produccion/lineas', { label: form.label.trim(), ...(form.code.trim() ? { code: form.code.trim() } : {}) });
      toast.success(linea ? 'Línea actualizada' : 'Línea agregada', { description: `${form.label.trim()} · ${r.line_code}` });
      avisarCambio();
      onDone();
    } catch (e) { if (await version.resolver(e, { form, setForm })) avisarCambio(); else setError(mensajeError(e)); } finally { setOcupado(false); }
  };
  return (
    <Dialog open onOpenChange={(v) => { if (!v && !ocupado) onClose(); }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="text-base">{linea ? `Editar línea ${linea.code}` : 'Agregar línea de producción'}</DialogTitle>
          <DialogDescription className="text-xs">El código identifica la línea en rutas, tarifas y plazos; no se edita después.</DialogDescription>
        </DialogHeader>
        {error && <Aviso tono="rojo" role="alert">{error}</Aviso>}
        <AvisoVersionVigente cambiados={version.cambiados} />
        <Campo label="Nombre" htmlFor="lin-nombre"><Input id="lin-nombre" value={form.label} onChange={(e) => setForm((f) => ({ ...f, label: e.target.value }))} maxLength={80} className="h-8 text-xs" /></Campo>
        {!linea && (
          <Campo label="Código (opcional)" htmlFor="lin-code" hint="Vacío: se genera a partir del nombre." error={codigoOk ? null : 'Minúsculas, números y _ ; empieza con letra.'}>
            <Input id="lin-code" value={form.code} onChange={(e) => setForm((f) => ({ ...f, code: e.target.value }))} maxLength={31} className="h-8 font-mono text-xs" />
          </Campo>
        )}
        <DialogFooter className="gap-2">
          <Button variant="ghost" size="sm" onClick={onClose} disabled={ocupado}>Cancelar</Button>
          <Button size="sm" onClick={enviar} disabled={ocupado || !valido}>{ocupado ? 'Guardando…' : linea ? 'Guardar línea' : 'Agregar línea'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function LineasView() {
  const { enviarComando } = useCommand();
  const query = useApiQuery('/produccion/lineas');
  useRecargaAlCambiar(query.reload);
  const [dialogo, setDialogo] = useState(null);
  const [estado, setEstado] = useState(null);
  const [ocupado, setOcupado] = useState(false);
  const cambiarEstado = async () => {
    setOcupado(true);
    try {
      await enviarComando(`/produccion/lineas/${estado.id}`, { expected_revision: estado.revision, active: !estado.active });
      toast.success(estado.active ? 'Línea desactivada' : 'Línea reactivada', { description: estado.label });
      setEstado(null);
      avisarCambio();
    } catch (e) {
      toast.error(estado.active ? 'No se desactivó la línea' : 'No se reactivó la línea', { description: conflictoFila(e) });
    } finally { setOcupado(false); }
  };
  return (
    <Consulta query={query} label="Cargando líneas…" restricted="Tu perfil no puede consultar las líneas de producción.">
      {(data) => (
        <div className="pb-3">
          <div className="flex items-center justify-between px-1 pb-3 pt-2">
            <p className="text-[11px] text-muted-foreground">{data.lines.filter((l) => l.active).length} líneas activas{data.plazos_configured ? '' : ' · plazos pendientes de configurar'}</p>
            <Button size="sm" className="h-8 gap-1.5 text-xs" disabled={!data.puede_editar} onClick={() => setDialogo({ linea: null })}
              title={data.puede_editar ? undefined : 'Requiere configurar Producción'}>
              <Plus className="h-3.5 w-3.5" /> Agregar línea
            </Button>
          </div>
          <CompactTable
            rows={data.lines}
            rowClassName={(r) => (r.active ? undefined : 'opacity-60')}
            columns={[
              { key: 'label', label: 'Línea', render: (r) => (<div><p className="font-medium text-foreground">{r.label}</p><p className="font-mono text-[10px] text-muted-foreground">{r.code}</p></div>) },
              { key: 'rutas', label: 'Rutas', render: (r) => <span className="text-foreground/80">{r.routes_active} activas de {r.routes_total}</span> },
              { key: 'variantes', label: 'Variantes', render: (r) => <span className="text-muted-foreground">{r.catalog_items}</span> },
              { key: 'up', label: 'UP en curso', render: (r) => <span className="text-muted-foreground">{r.units_in_progress}</span> },
              { key: 'plazo', label: 'Plazo sugerido', render: (r) => <span className="text-muted-foreground">{r.plazo_dias === null ? 'Sin plazo' : `${r.plazo_dias} días`}</span> },
              { key: 'estado', label: 'Estado', render: (r) => <EstadoPill estado={r.active ? 'activa' : 'baja'} /> },
              { key: 'acciones', label: '', className: 'w-10', render: (r) => (
                <RowMenu label={`Acciones de ${r.label}`} acciones={[
                  { label: 'Editar nombre…', disabled: !data.puede_editar, onSelect: () => setDialogo({ linea: r }) },
                  { label: r.active ? 'Desactivar' : 'Reactivar', destructive: r.active, disabled: !data.puede_editar, onSelect: () => setEstado(r) },
                ]} />
              ) },
            ]}
          />
          <p className="mt-2 px-1 text-[10px] text-muted-foreground">El plazo sugerido se edita en «Plazos sugeridos de compromiso»; las rutas y el ruteo del catálogo, en Producción → Rutas de producción.</p>
          {dialogo && <LineaDialog linea={dialogo.linea} onClose={() => setDialogo(null)} onDone={() => setDialogo(null)} />}
          <Confirmar abierto={Boolean(estado)} titulo={estado?.active ? 'Desactivar línea' : 'Reactivar línea'} accion={estado?.active ? 'Desactivar' : 'Reactivar'}
            destructiva={estado?.active} ocupado={ocupado} onConfirmar={cambiarEstado} onCancelar={() => setEstado(null)}
            descripcion={estado?.active
              ? <p>«{estado?.label}» dejará de ofrecerse. El servidor lo rechaza si tiene rutas activas o variantes del catálogo asignadas.</p>
              : <p>«{estado?.label}» volverá a estar disponible.</p>} />
        </div>
      )}
    </Consulta>
  );
}
