import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Workflow, ArrowLeft, ArrowRight, Plus, XCircle, AlertCircle, AlertTriangle, Info, MapPin, CircleDot, FileCheck2, Package,
  GitBranch, CheckCircle2, ShieldCheck, Copy, FilePlus2, RotateCcw,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Separator } from '@/components/ui/separator';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useApiQuery } from '@/lib/useApi';
import { cn } from '@/lib/utils';
import { TIPOS_NODO, TIPOS_ESTACION, ESTADO_VERSION, cantidad } from './constantes';
import { AvisoSoloLectura, Chip, estadoConsulta, useAccion, useConfirmacion } from './comun';

let secuencia = 0;
const nuevaClave = () => `n${Date.now()}-${secuencia += 1}`;
const aFormulario = (n) => ({
  key: nuevaClave(), node_code: n.node_code ?? null, label: n.label ?? '', station_id: n.station_id ?? null,
  node_type: n.node_type ?? 'obligatorio', estimated_minutes: n.estimated_minutes === null || n.estimated_minutes === undefined ? '' : String(n.estimated_minutes),
});

// Valida en el navegador lo mismo que el servidor rechazaría con 422 (el servidor sigue siendo la autoridad).
function erroresNodos(nodos) {
  const errores = {};
  nodos.forEach((n, i) => {
    const e = [];
    if (!n.label.trim()) e.push('la etiqueta es obligatoria');
    if (n.label.trim().length > 120) e.push('la etiqueta admite hasta 120 caracteres');
    if (!n.station_id) e.push('asigna una estación física');
    if (n.estimated_minutes !== '' && (!/^\d{1,6}$/.test(n.estimated_minutes) || Number(n.estimated_minutes) > 100000)) e.push('el tiempo debe ser un entero de 0 a 100000 minutos');
    if (e.length) errores[n.key] = `Nodo ${i + 1}: ${e.join(', ')}`;
  });
  return errores;
}
const aCarga = (nodos) => nodos.map((n) => ({
  node_code: n.node_code, label: n.label.trim(), station_id: n.station_id, node_type: n.node_type,
  estimated_minutes: n.estimated_minutes === '' ? null : Number(n.estimated_minutes),
}));

const EditorRuta = ({ routeId, lines, puedeEditar, onBack, onCreated, onVersiones, onChanged }) => {
  const detalle = useApiQuery(routeId ? `/produccion/rutas/${routeId}` : null);
  const estaciones = useApiQuery('/produccion/estaciones');
  const { ejecutar, busy } = useAccion();
  const { confirmar, dialogo } = useConfirmacion();
  const [meta, setMeta] = useState({ name: '', variant: '', line_id: '' });
  const [nodos, setNodos] = useState([]);
  const [notas, setNotas] = useState('');
  const [sucio, setSucio] = useState(false);
  const [conflicto, setConflicto] = useState(false);
  const [errores, setErrores] = useState({});
  const cargado = useRef(null);

  const data = detalle.data;
  const versiones = data?.versions ?? [];
  const borrador = versiones.find((v) => v.status === 'borrador') ?? null;
  const publicada = versiones.find((v) => v.status === 'publicada') ?? null;
  const vista = borrador ?? publicada ?? versiones[0] ?? null;
  const esNueva = !routeId;
  const editableNodos = puedeEditar && (esNueva || !!borrador);
  const stations = useMemo(() => estaciones.data?.stations ?? [], [estaciones.data]);
  const stationById = useMemo(() => Object.fromEntries(stations.map((s) => [s.id, s])), [stations]);

  // Carga el formulario desde el servidor (borrador o versión vigente). No pisa cambios locales sin guardar.
  useEffect(() => {
    if (esNueva) {
      if (cargado.current !== 'nueva') {
        cargado.current = 'nueva';
        setMeta({ name: '', variant: '', line_id: lines.find((l) => l.active)?.id ?? '' });
        setNodos([]); setNotas(''); setSucio(false); setErrores({}); setConflicto(false);
      }
      return;
    }
    if (!data) return;
    const firma = `${data.route.id}:${data.route.revision}`;
    if (cargado.current === firma || (sucio && cargado.current?.startsWith(`${data.route.id}:`))) return;
    cargado.current = firma;
    setMeta({ name: data.route.name, variant: data.route.variant ?? '', line_id: data.route.line.id });
    setNodos((vista?.nodes ?? []).map(aFormulario));
    setNotas(borrador?.notes ?? '');
    setSucio(false); setErrores({}); setConflicto(false);
  }, [esNueva, data, lines, sucio, vista, borrador]);

  const marcar = () => { setSucio(true); setErrores({}); };
  const updateNodo = (key, field, value) => { setNodos((prev) => prev.map((n) => (n.key === key ? { ...n, [field]: value } : n))); marcar(); };
  const addNodo = () => { setNodos((prev) => [...prev, aFormulario({ label: 'Nuevo nodo' })]); marcar(); };
  const removeNodo = (key) => { setNodos((prev) => prev.filter((n) => n.key !== key)); marcar(); };
  const moveNodo = (key, dir) => {
    setNodos((prev) => {
      const idx = prev.findIndex((n) => n.key === key), target = idx + dir;
      if (target < 0 || target >= prev.length) return prev;
      const copia = [...prev];
      [copia[idx], copia[target]] = [copia[target], copia[idx]];
      return copia;
    });
    marcar();
  };
  const calidad = stations.find((s) => s.kind === 'calidad' && s.active);
  const entrega = stations.find((s) => s.kind === 'entrega' && s.active);
  const tieneCierre = nodos.some((n) => stationById[n.station_id]?.kind === 'calidad') && stationById[nodos.at(-1)?.station_id]?.kind === 'entrega';
  // Completa el cierre decidido: un nodo de Calidad (si falta) y el nodo de Entrega al final (se mueve si ya existe).
  const addCierre = () => {
    setNodos((prev) => {
      const kindOf = (n) => stationById[n.station_id]?.kind;
      const final = prev.find((n) => kindOf(n) === 'entrega');
      const resto = prev.filter((n) => n !== final);
      const conCalidad = resto.some((n) => kindOf(n) === 'calidad') ? resto : [...resto, aFormulario({ label: 'Inspección final', station_id: calidad?.id ?? null })];
      return [...conCalidad, final ?? aFormulario({ label: 'Folio, empaque y entrega', station_id: entrega?.id ?? null })];
    });
    marcar();
  };

  const recargar = () => { cargado.current = null; setSucio(false); setConflicto(false); detalle.reload(); estaciones.reload(); };

  const guardar = async () => {
    if (!meta.name.trim()) { toast.error('Indica el nombre de la ruta'); return; }
    if (!meta.line_id) { toast.error('Elige la línea (tipo de trabajo)'); return; }
    const errs = erroresNodos(nodos);
    setErrores(errs);
    if (Object.keys(errs).length) { toast.error('Revisa los nodos marcados', { description: Object.values(errs)[0] }); return; }
    if (esNueva) {
      const res = await ejecutar('/produccion/rutas', {
        name: meta.name, line_id: meta.line_id, variant: meta.variant || null, notes: notas || null, nodes: aCarga(nodos),
      }, { success: (r) => `Ruta ${r.route_code} creada con el borrador v1` });
      if (res) { setSucio(false); onChanged?.(); onCreated(res.route_id); }
      return;
    }
    const cambiosRuta = {};
    if (meta.name.trim() !== data.route.name) cambiosRuta.name = meta.name;
    if ((meta.variant || null) !== (data.route.variant ?? null)) cambiosRuta.variant = meta.variant || null;
    if (meta.line_id !== data.route.line.id) cambiosRuta.line_id = meta.line_id;
    const res = await ejecutar(`/produccion/rutas/${data.route.id}/versiones/${borrador.version}`, {
      expected_revision: data.route.revision, notes: notas || null, nodes: aCarga(nodos),
      ...(Object.keys(cambiosRuta).length ? { ruta: cambiosRuta } : {}),
    }, { success: `Borrador v${borrador.version} guardado`, onConflict: () => setConflicto(true) });
    if (res) { setSucio(false); detalle.reload(); onChanged?.(); }
  };

  const guardarDatos = async () => {
    if (!meta.name.trim()) { toast.error('Indica el nombre de la ruta'); return; }
    const body = { expected_revision: data.route.revision };
    if (meta.name.trim() !== data.route.name) body.name = meta.name;
    if ((meta.variant || null) !== (data.route.variant ?? null)) body.variant = meta.variant || null;
    if (meta.line_id !== data.route.line.id) body.line_id = meta.line_id;
    const res = await ejecutar(`/produccion/rutas/${data.route.id}`, body, { success: 'Datos de la ruta guardados', onConflict: () => setConflicto(true) });
    if (res) { setSucio(false); detalle.reload(); onChanged?.(); }
  };

  const crearBorrador = async (origen) => {
    const res = await ejecutar(`/produccion/rutas/${data.route.id}/versiones`, { expected_revision: data.route.revision, origen }, {
      success: (r) => `Borrador v${r.version} creado${origen === 'publicada' ? ` a partir de v${publicada.version}` : ''}`, onConflict: recargar,
    });
    if (res) { setSucio(false); detalle.reload(); onChanged?.(); }
  };

  const volver = async () => {
    if (sucio && !(await confirmar({ titulo: 'Hay cambios sin guardar', descripcion: <p>Si sales del editor se perderán los cambios locales del borrador.</p>, accion: 'Salir sin guardar', peligro: true }))) return;
    onBack();
  };

  if (!esNueva) {
    const estado = estadoConsulta(detalle, { cargando: 'Cargando la ruta…', restringido: 'Tu perfil no tiene permiso para ver rutas de producción.' });
    if (estado) return estado;
  }
  const estadoEst = estadoConsulta(estaciones, { cargando: 'Cargando estaciones…' });
  if (estadoEst) return estadoEst;

  const materialesDe = (code) => (data?.materials ?? []).filter((m) => m.node_code === code);
  const metaEditable = puedeEditar;
  const estadoVista = esNueva ? 'borrador' : vista?.status;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b bg-card px-4 py-2.5 sm:px-5">
        <div className="flex min-w-0 items-center gap-2">
          <button onClick={volver} className="inline-flex items-center gap-1 text-[11px] text-muted-foreground transition-colors hover:text-foreground">
            <ArrowLeft className="h-3.5 w-3.5" /> Rutas
          </button>
          <span className="text-muted-foreground/40">/</span>
          <Workflow className="h-4 w-4 shrink-0 text-primary" />
          <h2 className="truncate text-sm font-semibold">{esNueva ? 'Nueva ruta' : 'Editor de ruta'}</h2>
          {estadoVista && <Chip tone={ESTADO_VERSION[estadoVista]?.tone}>{ESTADO_VERSION[estadoVista]?.label}</Chip>}
          {!esNueva && !data.route.active && <Chip tone="slate">Ruta inactiva</Chip>}
          {sucio && <Chip tone="orange">Cambios sin guardar</Chip>}
        </div>
        <div className="flex items-center gap-2">
          {!esNueva && (
            <Button variant="ghost" size="sm" className="h-7 gap-1.5 text-xs" onClick={() => onVersiones(data.route.id)}>
              <GitBranch className="h-3.5 w-3.5" /> Versiones y publicación
            </Button>
          )}
          {editableNodos && (
            <Button size="sm" className="h-7 gap-1.5 text-xs" disabled={busy || (!sucio && !esNueva)} onClick={guardar}>
              <FileCheck2 className="h-3.5 w-3.5" /> {esNueva ? 'Crear ruta y guardar borrador' : 'Guardar borrador'}
            </Button>
          )}
          {!esNueva && !borrador && puedeEditar && (
            <Button size="sm" variant="outline" className="h-7 gap-1.5 text-xs" disabled={busy || !sucio} onClick={guardarDatos}>
              <FileCheck2 className="h-3.5 w-3.5" /> Guardar datos de la ruta
            </Button>
          )}
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-5">
        {!puedeEditar && <div className="mb-3"><AvisoSoloLectura /></div>}
        {conflicto && (
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-orange-200 bg-orange-50 px-3 py-2.5 text-[11px] text-orange-800">
            <span className="inline-flex items-center gap-1.5"><AlertTriangle className="h-4 w-4" /> Otra persona modificó esta ruta mientras la editabas. Tus cambios no se guardaron.</span>
            <Button size="sm" variant="outline" className="h-7 gap-1.5 bg-card text-xs" onClick={recargar}><RotateCcw className="h-3.5 w-3.5" /> Recargar la versión vigente</Button>
          </div>
        )}
        {!esNueva && !borrador && (
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-blue-200 bg-blue-50/60 px-3 py-2.5 text-[11px] text-blue-800">
            <span className="inline-flex items-center gap-1.5">
              <Info className="h-4 w-4 shrink-0" />
              {publicada
                ? `La versión publicada v${publicada.version} es inmutable. Para cambiar la secuencia crea un borrador; las UP en curso conservarán su versión.`
                : 'La ruta no tiene versión publicada ni borrador. Crea un borrador para definir su secuencia.'}
            </span>
            {puedeEditar && (
              <span className="flex flex-wrap gap-2">
                {publicada && (
                  <Button size="sm" className="h-7 gap-1.5 text-xs" disabled={busy || sucio} onClick={() => crearBorrador('publicada')}>
                    <Copy className="h-3.5 w-3.5" /> Crear borrador desde v{publicada.version}
                  </Button>
                )}
                <Button size="sm" variant="outline" className="h-7 gap-1.5 bg-card text-xs" disabled={busy || sucio} onClick={() => crearBorrador('vacia')}>
                  <FilePlus2 className="h-3.5 w-3.5" /> Crear borrador vacío
                </Button>
              </span>
            )}
          </div>
        )}

        {/* Datos de la ruta */}
        <div className="grid gap-3 rounded-lg border bg-card p-3.5 sm:grid-cols-2">
          <div className="grid gap-1.5">
            <Label className="text-xs" htmlFor="ruta-nombre">Nombre de la ruta</Label>
            <Input id="ruta-nombre" value={meta.name} disabled={!metaEditable} maxLength={160} placeholder="Ej. Corona de zirconio"
              onChange={(e) => { setMeta({ ...meta, name: e.target.value }); marcar(); }} className="h-8 text-xs" />
          </div>
          <div className="grid gap-1.5">
            <Label className="text-xs" htmlFor="ruta-variante">Variante de tipo de trabajo (descripción)</Label>
            <Input id="ruta-variante" value={meta.variant} disabled={!metaEditable} maxLength={160} placeholder="Ej. Corona unitaria · zirconio"
              onChange={(e) => { setMeta({ ...meta, variant: e.target.value }); marcar(); }} className="h-8 text-xs" />
          </div>
          <div className="grid gap-1.5">
            <Label className="text-xs">Tipo de trabajo (línea de producción)</Label>
            <Select value={meta.line_id} disabled={!metaEditable} onValueChange={(v) => { setMeta({ ...meta, line_id: v }); marcar(); }}>
              <SelectTrigger className="h-8 text-xs" aria-label="Línea de producción"><SelectValue placeholder="Elige la línea" /></SelectTrigger>
              <SelectContent>
                {lines.map((l) => (
                  <SelectItem key={l.id} value={l.id} disabled={!l.active && l.id !== meta.line_id}>{l.label}{l.active ? '' : ' (inactiva)'}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="flex items-end gap-2 text-[11px] text-muted-foreground">
            {esNueva
              ? <span>El código se asigna al guardar · se crea el borrador v1</span>
              : <><span className="font-mono">{data.route.code}</span> · <span>{vista ? `v${vista.version}` : 'sin versiones'}</span> · <span>revisión {data.route.revision}</span></>}
          </div>
          {editableNodos && (
            <div className="grid gap-1.5 sm:col-span-2">
              <Label className="text-xs" htmlFor="ruta-notas">Notas del borrador</Label>
              <Textarea id="ruta-notas" value={notas} maxLength={2000} rows={2} placeholder="Qué cambia en esta versión"
                onChange={(e) => { setNotas(e.target.value); marcar(); }} className="text-xs" />
            </div>
          )}
        </div>

        {/* Estaciones físicas disponibles (referencia) */}
        <div className="mt-4">
          <h3 className="flex items-center gap-1.5 text-sm font-semibold">
            <MapPin className="h-4 w-4 text-muted-foreground" /> Estaciones físicas disponibles
          </h3>
          <p className="mt-0.5 text-[11px] text-muted-foreground">
            Puestos de trabajo reales del laboratorio. Un nodo de ruta referencia una estación física, pero no es lo mismo. Se administran en «Estaciones y líneas».
          </p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {stations.filter((s) => s.active).map((s) => (
              <span key={s.id} className="inline-flex items-center gap-1 rounded-md border border-border bg-muted/40 px-2 py-1 text-[11px] text-muted-foreground" title={s.description || undefined}>
                <MapPin className="h-3 w-3" /> {s.label}
                {(s.kind !== 'operativa' && s.label !== TIPOS_ESTACION[s.kind].label) && <span className="text-muted-foreground/60">· {TIPOS_ESTACION[s.kind].label}</span>}
                {s.description && <span className="text-muted-foreground/60">· {s.description}</span>}
              </span>
            ))}
          </div>
        </div>

        <Separator className="my-4" />

        {/* Secuencia de nodos */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="flex items-center gap-1.5 text-sm font-semibold">
              <CircleDot className="h-4 w-4 text-primary" /> Secuencia de nodos de ruta
              {vista && !esNueva && <span className="text-[11px] font-normal text-muted-foreground">· v{vista.version} {ESTADO_VERSION[vista.status]?.label.toLowerCase()}</span>}
            </h3>
            <p className="mt-0.5 text-[11px] text-muted-foreground">
              {editableNodos ? 'Ordena con las flechas. ' : ''}El tipo (obligatorio, opcional, condicional, paralelo o decisión) queda registrado; el motor actual recorre todos los nodos en secuencia.
            </p>
          </div>
          {editableNodos && (
            <div className="flex flex-wrap gap-1.5">
              {!tieneCierre && (
                <Button variant="outline" size="sm" className="h-7 gap-1.5 px-2 text-xs" onClick={addCierre} disabled={!calidad || !entrega}>
                  <ShieldCheck className="h-3.5 w-3.5" /> Agregar cierre Calidad → Entrega
                </Button>
              )}
              <Button variant="ghost" size="sm" className="h-7 gap-1.5 px-2 text-xs" onClick={addNodo}>
                <Plus className="h-3.5 w-3.5" /> Agregar nodo
              </Button>
            </div>
          )}
        </div>

        <ol className="mt-3 space-y-2">
          {nodos.map((n, i) => {
            const st = stationById[n.station_id];
            const mats = n.node_code ? materialesDe(n.node_code) : [];
            const tipo = TIPOS_NODO[n.node_type] ?? TIPOS_NODO.obligatorio;
            return (
              <li key={n.key} data-nodo={i + 1} className={cn('rounded-lg border bg-card p-3', errores[n.key] && 'border-red-300 ring-1 ring-red-200')}>
                <div className="flex items-start gap-3">
                  <div className="flex flex-col items-center gap-1 pt-1">
                    <span className="flex h-6 w-6 items-center justify-center rounded-full bg-primary/10 font-mono text-[11px] font-semibold text-primary">{i + 1}</span>
                    {editableNodos && (
                      <div className="flex flex-col">
                        <button onClick={() => moveNodo(n.key, -1)} disabled={i === 0} className="text-muted-foreground/60 transition-colors hover:text-foreground disabled:opacity-30" aria-label="Subir">
                          <ArrowLeft className="h-3 w-3 rotate-90" />
                        </button>
                        <button onClick={() => moveNodo(n.key, 1)} disabled={i === nodos.length - 1} className="text-muted-foreground/60 transition-colors hover:text-foreground disabled:opacity-30" aria-label="Bajar">
                          <ArrowRight className="h-3 w-3 rotate-90" />
                        </button>
                      </div>
                    )}
                  </div>

                  <div className="grid min-w-0 flex-1 gap-2 sm:grid-cols-[1fr_170px_130px_90px]">
                    <div className="grid min-w-0 gap-1">
                      <Label className="text-[10px] text-muted-foreground">Etiqueta del nodo</Label>
                      <Input value={n.label} disabled={!editableNodos} maxLength={120} aria-label={`Etiqueta del nodo ${i + 1}`}
                        onChange={(e) => updateNodo(n.key, 'label', e.target.value)} className="h-8 text-xs" />
                    </div>
                    <div className="grid min-w-0 gap-1">
                      <Label className="text-[10px] text-muted-foreground">Estación física</Label>
                      <Select value={n.station_id || 'none'} disabled={!editableNodos} onValueChange={(v) => updateNodo(n.key, 'station_id', v === 'none' ? null : v)}>
                        <SelectTrigger className="h-8 min-w-0 text-xs" aria-label={`Estación del nodo ${i + 1}`}><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="none">Sin asignar</SelectItem>
                          {stations.map((s) => (
                            <SelectItem key={s.id} value={s.id} disabled={!s.active && s.id !== n.station_id}>
                              {s.label}{s.kind !== 'operativa' && s.label !== TIPOS_ESTACION[s.kind].label ? ` · ${TIPOS_ESTACION[s.kind].label}` : ''}{s.active ? '' : ' (inactiva)'}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="grid min-w-0 gap-1">
                      <Label className="text-[10px] text-muted-foreground">Tipo de nodo</Label>
                      <Select value={n.node_type} disabled={!editableNodos} onValueChange={(v) => updateNodo(n.key, 'node_type', v)}>
                        <SelectTrigger className="h-8 min-w-0 text-xs" aria-label={`Tipo del nodo ${i + 1}`}><SelectValue /></SelectTrigger>
                        <SelectContent>
                          {Object.entries(TIPOS_NODO).map(([k, v]) => <SelectItem key={k} value={k}>{v.label}</SelectItem>)}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="grid min-w-0 gap-1">
                      <Label className="text-[10px] text-muted-foreground">Tiempo (min)</Label>
                      <Input inputMode="numeric" value={n.estimated_minutes} disabled={!editableNodos} placeholder="—" aria-label={`Tiempo del nodo ${i + 1}`}
                        onChange={(e) => updateNodo(n.key, 'estimated_minutes', e.target.value.replace(/[^\d]/g, '').slice(0, 6))} className="h-8 text-xs" />
                    </div>
                  </div>

                  {editableNodos && (
                    <Button variant="ghost" size="sm" className="mt-5 h-7 shrink-0 px-1.5 text-muted-foreground" onClick={() => removeNodo(n.key)} aria-label={`Quitar nodo ${i + 1}`}>
                      <XCircle className="h-3.5 w-3.5" />
                    </Button>
                  )}
                </div>

                <div className="mt-2 flex flex-wrap items-center gap-2 pl-9 text-[10px]">
                  <Chip tone={tipo.tone}>{tipo.label}</Chip>
                  {st ? (
                    <span className={cn('inline-flex items-center gap-1', st.active ? 'text-muted-foreground' : 'text-red-600')}>
                      <MapPin className="h-3 w-3" /> Estación física: {st.label}{st.kind !== 'operativa' && st.label !== TIPOS_ESTACION[st.kind].label ? ` (${TIPOS_ESTACION[st.kind].label})` : ''}{st.active ? '' : ' · inactiva'}
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-amber-600"><AlertCircle className="h-3 w-3" /> Nodo sin estación física asignada</span>
                  )}
                  {n.node_code
                    ? <span className="font-mono text-muted-foreground/70" title="Código estable del nodo (lo usan las recetas)">{n.node_code}</span>
                    : <span className="text-muted-foreground/70">código al guardar</span>}
                </div>
                {errores[n.key] && <p className="mt-1.5 pl-9 text-[11px] text-red-600">{errores[n.key]}</p>}
                {mats.length > 0 && (
                  <div className="mt-1.5 flex flex-wrap items-center gap-1 pl-9">
                    <span className="inline-flex items-center gap-1 text-[10px] font-medium text-muted-foreground"><Package className="h-3 w-3" /> Material sugerido (recetas):</span>
                    {mats.map((m, k) => (
                      <span key={`${m.sku_code}-${k}`} title={m.variant} className="inline-flex items-center gap-1 rounded-md border border-border bg-muted/40 px-1.5 py-0.5 text-[10px] text-muted-foreground">
                        <span className="font-mono">{m.sku_code}</span> · {cantidad(m.quantity)} {m.unit}
                      </span>
                    ))}
                  </div>
                )}
              </li>
            );
          })}
        </ol>
        {!nodos.length && (
          <div className="mt-3 rounded-lg border border-dashed bg-card/60 px-4 py-6 text-center text-[12px] text-muted-foreground">
            {editableNodos ? 'La secuencia está vacía. Agrega los nodos de producción y cierra con Calidad → Entrega.' : 'Esta versión no tiene nodos.'}
          </div>
        )}

        {/* Validación del borrador guardado (servidor) */}
        {!esNueva && data.validation && (
          <div className="mt-4 rounded-lg border bg-card p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="flex items-center gap-1.5 text-sm font-semibold"><FileCheck2 className="h-4 w-4 text-primary" /> Validación del borrador v{data.validation.version}</h3>
              {data.validation.publicable
                ? <Chip tone="emerald"><CheckCircle2 className="h-3 w-3" /> Listo para publicar</Chip>
                : <Chip tone="red"><AlertTriangle className="h-3 w-3" /> Con pendientes</Chip>}
            </div>
            {sucio && <p className="mt-1 text-[11px] text-orange-700">Guarda el borrador para actualizar la validación.</p>}
            <ul className="mt-2 space-y-1">
              {data.validation.reglas.filter((r) => !r.ok).map((r) => (
                <li key={r.id} className={cn('text-[11px]', r.severidad === 'bloqueante' ? 'text-red-700' : 'text-amber-700')}>
                  {r.severidad === 'bloqueante' ? '✕' : '!'} {r.label}: {r.detalle}
                </li>
              ))}
              {data.validation.reglas.every((r) => r.ok) && <li className="text-[11px] text-emerald-700">Todas las verificaciones se cumplen.</li>}
            </ul>
            <Button variant="outline" size="sm" className="mt-2 h-7 gap-1.5 text-xs" onClick={() => onVersiones(data.route.id)}>
              <GitBranch className="h-3.5 w-3.5" /> Publicar desde Versiones
            </Button>
          </div>
        )}

        <div className="mt-4 flex items-start gap-2 rounded-lg border border-blue-200 bg-blue-50/60 px-3 py-2.5 text-[11px] text-blue-700">
          <Info className="mt-0.5 h-4 w-4 shrink-0" />
          <p>
            <span className="font-semibold">Estación física ≠ nodo de ruta.</span> Una estación física es el puesto de trabajo; un nodo es el paso lógico en la secuencia. Varios nodos pueden ocurrir en la misma estación.
            Toda versión publicada termina en Calidad → Entrega: la UP no sale de Calidad sin inspección aprobada.
          </p>
        </div>
      </div>
      {dialogo}
    </div>
  );
};

export default EditorRuta;
