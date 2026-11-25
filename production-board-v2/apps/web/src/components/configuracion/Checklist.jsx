import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { ArrowDown, ArrowUp, Check, Loader2, Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { cn } from '@/lib/utils';
import { useApiQuery, useCommand } from '@/lib/useApi';
import { useSession } from '@/lib/session';
import { useCambiosSinGuardar } from '@/lib/recargaSegura';
import { Aviso, Consulta, NativeSelect, fechaHora, mensajeError } from './shared';

// Checklist de inspección (API de Calidad: GET /calidad/checklists, POST /calidad/checklists/:id/version). Cada guardado
// publica una versión nueva e inmutable; las inspecciones ya registradas conservan la versión con la que se hicieron.
const CLAVE = /^[a-z0-9][a-z0-9_-]{0,39}$/;
const TIPOS = { check: 'Casilla', text: 'Texto' };

function errores(items) {
  const e = [];
  if (!items.length) e.push('El checklist necesita al menos un punto.');
  if (items.length > 50) e.push('Máximo 50 puntos.');
  if (new Set(items.map((i) => i.id)).size !== items.length) e.push('Hay claves repetidas.');
  if (items.some((i) => !i.label.trim() || i.label.trim().length > 200)) e.push('Cada punto necesita un nombre (máx. 200 caracteres).');
  return e;
}

export function ChecklistView() {
  const { enviarComando } = useCommand();
  const { can } = useSession();
  const query = useApiQuery('/calidad/checklists');
  const puede = can('calidad.configurar');
  const [sel, setSel] = useState(null);
  const [borrador, setBorrador] = useState(null);
  const [nuevo, setNuevo] = useState(null);
  const [motivo, setMotivo] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const lista = query.data?.items ?? [];
  const cl = lista.find((x) => x.id === sel) ?? lista[0];
  useEffect(() => { if (cl) setBorrador(cl.items.map((i) => ({ ...i }))); }, [cl?.id, cl?.current_version]); // eslint-disable-line react-hooks/exhaustive-deps

  const dirty = Boolean(cl && borrador && JSON.stringify(borrador) !== JSON.stringify(cl.items));
  useCambiosSinGuardar('checklist', dirty, { etiqueta: 'el checklist de inspección' }); // regla única (lib/recargaSegura.js)
  const problemas = borrador ? errores(borrador) : [];
  const set = (i, campo, v) => setBorrador((b) => b.map((x, j) => (j === i ? { ...x, [campo]: v } : x)));
  const mover = (i, d) => setBorrador((b) => { const n = [...b]; [n[i], n[i + d]] = [n[i + d], n[i]]; return n; });
  const publicar = async () => {
    setOcupado(true);
    try {
      const r = await enviarComando(`/calidad/checklists/${cl.id}/version`, { expected_revision: cl.revision, items: borrador.map((i) => ({ ...i, label: i.label.trim() })), reason: motivo.trim() });
      toast.success('Checklist publicado', { description: `${cl.name} · versión ${r.version}` });
      setMotivo('');
      await query.reload();
    } catch (e) {
      toast.error('No se publicó el checklist', { description: e.status === 409 ? `${mensajeError(e)}. Recarga para ver la versión vigente.` : mensajeError(e) });
    } finally { setOcupado(false); }
  };

  return (
    <Consulta query={query} label="Cargando checklist…" restricted="Tu perfil no puede consultar los checklists de Calidad.">
      {() => !cl || !borrador ? <p className="py-6 text-center text-[11px] text-muted-foreground">No hay checklists registrados.</p> : (
        <div className="pb-3">
          <div className="flex flex-wrap items-center justify-between gap-2 px-1 pb-3 pt-2">
            <div className="flex flex-wrap items-center gap-2">
              {lista.length > 1 && (
                <NativeSelect value={cl.id} onChange={(e) => setSel(e.target.value)} aria-label="Checklist" className="w-56">
                  {lista.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                </NativeSelect>
              )}
              <p className="text-[11px] text-muted-foreground">
                {cl.name} · versión {cl.current_version} · {borrador.length} puntos{cl.line_code ? ` · línea ${cl.line_code}` : ''} · {fechaHora(cl.version_at)}
              </p>
            </div>
            <Button size="sm" className="h-8 gap-1.5 text-xs" disabled={!puede || Boolean(nuevo)} title={puede ? undefined : 'Requiere configurar Calidad'}
              onClick={() => setNuevo({ id: '', label: '', type: 'check', required: false })}>
              <Plus className="h-3.5 w-3.5" /> Agregar punto
            </Button>
          </div>
          <p className="px-1 pb-2 text-[10px] text-muted-foreground">Motivo de la versión vigente: {cl.reason}</p>
          {nuevo && (
            <div className="mb-3 rounded-lg border border-dashed border-primary/40 bg-primary/5 p-3">
              <p className="mb-2 text-[11px] font-medium text-primary">Nuevo punto de inspección</p>
              <div className="grid gap-2 sm:grid-cols-[8rem_1fr_7rem_auto]">
                <Input value={nuevo.id} onChange={(e) => setNuevo((n) => ({ ...n, id: e.target.value }))} placeholder="clave" aria-label="Clave del punto" maxLength={40}
                  className={cn('h-8 font-mono text-xs', nuevo.id && !CLAVE.test(nuevo.id) && 'border-red-400')} />
                <Input value={nuevo.label} onChange={(e) => setNuevo((n) => ({ ...n, label: e.target.value }))} placeholder="Punto de inspección" aria-label="Punto de inspección" maxLength={200} className="h-8 text-xs" />
                <NativeSelect value={nuevo.type} onChange={(e) => setNuevo((n) => ({ ...n, type: e.target.value }))} aria-label="Tipo de punto">
                  <option value="check">Casilla</option><option value="text">Texto</option>
                </NativeSelect>
                <label className="flex items-center gap-1.5 text-[11px]"><Switch checked={nuevo.required} onCheckedChange={(v) => setNuevo((n) => ({ ...n, required: v }))} aria-label="Obligatorio" /> Obligatorio</label>
              </div>
              {nuevo.id && borrador.some((i) => i.id === nuevo.id) && <p className="mt-1 text-[10px] text-red-700">Esa clave ya existe en el checklist.</p>}
              <div className="mt-2 flex gap-2">
                <Button size="sm" className="h-7 gap-1.5 text-[11px]" disabled={!CLAVE.test(nuevo.id) || !nuevo.label.trim() || borrador.some((i) => i.id === nuevo.id)}
                  onClick={() => { setBorrador((b) => [...b, { ...nuevo, label: nuevo.label.trim() }]); setNuevo(null); }}>
                  <Plus className="h-3 w-3" /> Agregar al checklist
                </Button>
                <Button size="sm" variant="ghost" className="h-7 text-[11px]" onClick={() => setNuevo(null)}>Cancelar</Button>
              </div>
            </div>
          )}
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-[12px]">
              <thead>
                <tr className="border-b text-[10px] uppercase tracking-wide text-muted-foreground">
                  <th className="px-3 py-2 font-semibold">Clave</th><th className="px-3 py-2 font-semibold">Punto de inspección</th>
                  <th className="px-3 py-2 font-semibold">Tipo</th><th className="px-3 py-2 font-semibold">Obligatorio</th><th className="w-24" />
                </tr>
              </thead>
              <tbody className="divide-y">
                {borrador.map((it, i) => (
                  <tr key={it.id}>
                    <td className="px-3 py-2 align-top font-mono text-[11px] text-muted-foreground">{it.id}</td>
                    <td className="px-3 py-2 align-top">
                      {puede ? <Input value={it.label} onChange={(e) => set(i, 'label', e.target.value)} maxLength={200} aria-label={`Punto ${it.id}`} className="h-7 text-xs" />
                        : <span className="font-medium text-foreground">{it.label}</span>}
                    </td>
                    <td className="px-3 py-2 align-top">
                      {puede ? (
                        <NativeSelect value={it.type} onChange={(e) => set(i, 'type', e.target.value)} aria-label={`Tipo de ${it.id}`} className="w-24">
                          <option value="check">Casilla</option><option value="text">Texto</option>
                        </NativeSelect>
                      ) : <span className="text-foreground/80">{TIPOS[it.type]}</span>}
                    </td>
                    <td className="px-3 py-2 align-top">
                      {puede ? <Switch checked={it.required} onCheckedChange={(v) => set(i, 'required', v)} aria-label={`Obligatorio ${it.id}`} />
                        : <span className="text-foreground/80">{it.required ? 'Sí' : 'No'}</span>}
                    </td>
                    <td className="px-1 py-2 align-top">
                      {puede && (
                        <div className="flex items-center gap-0.5">
                          <button type="button" disabled={i === 0} onClick={() => mover(i, -1)} aria-label={`Subir ${it.id}`} className="flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground hover:bg-muted disabled:opacity-30"><ArrowUp className="h-3.5 w-3.5" /></button>
                          <button type="button" disabled={i === borrador.length - 1} onClick={() => mover(i, 1)} aria-label={`Bajar ${it.id}`} className="flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground hover:bg-muted disabled:opacity-30"><ArrowDown className="h-3.5 w-3.5" /></button>
                          <button type="button" onClick={() => setBorrador((b) => b.filter((_, j) => j !== i))} aria-label={`Quitar ${it.id}`} className="flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground hover:bg-red-50 hover:text-red-700"><Trash2 className="h-3.5 w-3.5" /></button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!puede && <p className="mt-2 px-1 text-[10px] text-muted-foreground">Solo lectura: publicar una versión requiere el permiso de configuración de Calidad.</p>}
          {puede && dirty && (
            <div className="mt-3 space-y-2 rounded-lg border border-amber-200 bg-amber-50/60 px-3 py-2">
              {problemas.length > 0 && <Aviso tono="rojo">{problemas.join(' ')}</Aviso>}
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[11px] font-medium text-amber-800">Cambios sin publicar</span>
                <Input value={motivo} onChange={(e) => setMotivo(e.target.value)} maxLength={500} placeholder="Motivo de la nueva versión (obligatorio)" aria-label="Motivo de la nueva versión"
                  className="h-8 min-w-[200px] flex-1 bg-card text-xs" />
                <Button size="sm" variant="ghost" className="h-8 text-xs" disabled={ocupado} onClick={() => { setBorrador(cl.items.map((x) => ({ ...x }))); setMotivo(''); }}>Descartar</Button>
                <Button size="sm" className="h-8 gap-1.5 text-xs" disabled={ocupado || problemas.length > 0 || !motivo.trim()} onClick={publicar}>
                  {ocupado ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />} Publicar versión {cl.current_version + 1}
                </Button>
              </div>
              <p className="text-[10px] text-amber-800/80">Las inspecciones ya registradas conservan la versión con la que se hicieron.</p>
            </div>
          )}
        </div>
      )}
    </Consulta>
  );
}
