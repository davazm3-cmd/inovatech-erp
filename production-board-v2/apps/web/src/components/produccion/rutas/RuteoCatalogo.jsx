import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import { Package, Search, Save, AlertTriangle, Plus, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useApiQuery } from '@/lib/useApi';
import { AvisoDatosLaboratorio } from '@/components/shared/AvisoDatosLaboratorio';
import { EmptyState } from '../StateViews';
import { AvisoSoloLectura, Chip, SubHeader, estadoConsulta, useAccion, usePermisosRutas } from './comun';

const CATEGORIAS = { fija: 'Fija', removible: 'Removible', implante: 'Implante', barras: 'Barras' };

// Alta de una ruta alterna de la variante (bloque D, opción c; decisión de David del 2026-10-05). Solo rutas activas con
// versión publicada, distintas de la propuesta y de las alternas vigentes. El servidor lo vuelve a validar y avisa si la receta
// usa pasos que la ruta no tiene. Con condición (220, PRO-57: metal y prueba que indica el dentista) la alterna se usa sola al
// pasar a producción cuando el trabajo la cumple; sin condición, solo la elige quien revisa.
const SIN = '__sin__';
const METALES = { impreso: 'Impreso', colado: 'Colado (cerámico o NPG)' };
function textoCondicion(alt) {
  const partes = [];
  if (alt.when_metal) partes.push(`metal ${METALES[alt.when_metal].toLowerCase()}`);
  if (alt.when_proof_code) partes.push(`${alt.when_with_proof ? 'con' : 'sin'} ${alt.when_proof_label ?? 'la prueba indicada'}`);
  return partes.join(', ');
}
function AltaAlternaDialog({ item, routes, lines, onOpenChange, onDone }) {
  const { ejecutar, busy } = useAccion();
  const [routeId, setRouteId] = useState('');
  const [motivo, setMotivo] = useState('');
  const [metal, setMetal] = useState(SIN);
  const [prueba, setPrueba] = useState(SIN);
  const [conPrueba, setConPrueba] = useState('si');
  const pruebas = useApiQuery('/catalogos-tecnicos/pruebas');
  const propuesta = item.assignment;
  const opciones = routes.filter((r) => r.active && r.published_version !== null && r.id !== propuesta?.route.id
    && !item.alternates.some((a) => a.route_id === r.id));
  const linea = (id) => lines.find((l) => l.id === id)?.label ?? '—';
  const guardar = async () => {
    const res = await ejecutar(`/produccion/ruteo/${item.catalog_item_id}/alternas`, {
      route_id: routeId, reason: motivo.trim(), when_metal: metal === SIN ? null : metal,
      when_proof_code: prueba === SIN ? null : prueba, when_with_proof: prueba === SIN ? null : conPrueba === 'si',
    });
    if (!res) return;
    const ruta = routes.find((r) => r.id === routeId);
    toast.success(`Ruta alterna ${ruta?.code ?? ''} declarada para ${item.display_name}`, res.missing_recipe_nodes?.length ? {
      description: `La receta usa pasos que esta ruta no tiene (${res.missing_recipe_nodes.join(', ')}): esos consumos no quedarán ligados a un paso.`,
    } : undefined);
    onDone();
  };
  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg" data-testid="alterna-dialogo">
        <DialogHeader>
          <DialogTitle>Ruta alterna de {item.display_name}</DialogTitle>
          <DialogDescription>
            Ruta propuesta: {propuesta ? `${propuesta.route.code} · ${propuesta.route.name}` : '—'}. Sin condición, quien revisa una orden podrá elegir la
            alterna por trabajo, con motivo. Con condición, el trabajo que la cumple pasa a producción por ella solo. Si es de otra línea, el trabajo toma
            la línea de esa ruta.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <div className="grid gap-1.5">
            <Label className="text-xs">Ruta alterna</Label>
            <Select value={routeId} onValueChange={setRouteId}>
              <SelectTrigger className="h-9 text-xs" aria-label="Ruta alterna"><SelectValue placeholder={opciones.length ? 'Elige una ruta publicada' : 'No hay otras rutas publicadas'} /></SelectTrigger>
              <SelectContent>
                {opciones.map((r) => (
                  <SelectItem key={r.id} value={r.id}>
                    {r.code} · {r.name} · v{r.published_version}{r.line_id !== propuesta?.line.id ? ` · línea ${linea(r.line_id)}` : ''}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="grid min-w-0 gap-1.5">
              <Label className="text-xs">Cuando el metal es</Label>
              <Select value={metal} onValueChange={setMetal}>
                <SelectTrigger className="h-9 text-xs" aria-label="Condición de metal" data-testid="alterna-metal"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={SIN}>Sin condición de metal</SelectItem>
                  {Object.entries(METALES).map(([v, l]) => <SelectItem key={v} value={v}>{l}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            {/* min-w-0: sin él, «Sin condición de prueba» empujaba el selector fuera del recuadro (revisión coordinador 2026-11-12). */}
            <div className="grid min-w-0 gap-1.5">
              <Label className="text-xs">Cuando el trabajo</Label>
              <div className="flex min-w-0 gap-1.5">
                <Select value={conPrueba} onValueChange={setConPrueba} disabled={prueba === SIN}>
                  <SelectTrigger className="h-9 w-[92px] shrink-0 text-xs" aria-label="Lleva o no la prueba"><SelectValue /></SelectTrigger>
                  <SelectContent><SelectItem value="si">lleva</SelectItem><SelectItem value="no">no lleva</SelectItem></SelectContent>
                </Select>
                <Select value={prueba} onValueChange={setPrueba}>
                  <SelectTrigger className="h-9 min-w-0 flex-1 text-xs [&>span]:truncate" aria-label="Condición de prueba" data-testid="alterna-prueba"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value={SIN}>Sin condición de prueba</SelectItem>
                    {(pruebas.data?.items ?? []).map((p) => <SelectItem key={p.code} value={p.code}>{p.label}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            </div>
          </div>
          <div className="grid gap-1.5">
            <Label className="text-xs" htmlFor="alterna-motivo">Motivo</Label>
            <Textarea id="alterna-motivo" value={motivo} maxLength={500} onChange={(e) => setMotivo(e.target.value)} className="min-h-[70px] text-sm"
              placeholder="Cuándo se fabrica este producto por esa ruta" />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>Cancelar</Button>
          <Button disabled={busy || !routeId || !motivo.trim()} onClick={guardar} data-testid="alterna-guardar">Declarar ruta alterna</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function RetiroAlternaDialog({ item, alterna, onOpenChange, onDone }) {
  const { ejecutar, busy } = useAccion();
  const [motivo, setMotivo] = useState('');
  const retirar = async () => {
    const res = await ejecutar(`/produccion/ruteo/alternas/${alterna.id}/retiro`, { reason: motivo.trim() }, {
      success: `Ruta alterna ${alterna.code} retirada de ${item.display_name}`,
    });
    if (res) onDone();
  };
  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md" data-testid="retirar-alterna-dialogo">
        <DialogHeader>
          <DialogTitle>Retirar la ruta alterna {alterna.code}</DialogTitle>
          <DialogDescription>
            {item.display_name} deja de poder incorporarse por {alterna.code}. Las UP que ya entraron por ella conservan su ruta.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-1.5">
          <Label className="text-xs" htmlFor="retiro-alterna-motivo">Motivo del retiro</Label>
          <Textarea id="retiro-alterna-motivo" value={motivo} maxLength={500} onChange={(e) => setMotivo(e.target.value)} className="min-h-[70px] text-sm" />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>Cancelar</Button>
          <Button variant="destructive" disabled={busy || !motivo.trim()} onClick={retirar} data-testid="alterna-retirar-confirmar">Retirar</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// Ruteo del catálogo: cada variante propone una línea y una ruta con versión publicada, compatibles entre sí
// (SPEC-02 §9.4), y puede tener rutas alternas que declara el laboratorio. Al revisar o incorporar una orden, quien revisa
// solo puede ajustar la ruta de un trabajo hacia una de esas alternas, con motivo (bloque D, opción c).
const RuteoCatalogo = ({ onChanged }) => {
  const { puedeEditar } = usePermisosRutas();
  const ruteo = useApiQuery('/produccion/ruteo');
  const { ejecutar, busy } = useAccion();
  const [buscar, setBuscar] = useState('');
  const [categoria, setCategoria] = useState('all');
  const [cambios, setCambios] = useState({}); // catalog_item_id → {line_id, route_id}
  const [alta, setAlta] = useState(null); // variante a la que se agrega una alterna
  const [retiro, setRetiro] = useState(null); // {item, alterna}

  const items = useMemo(() => ruteo.data?.items ?? [], [ruteo.data]);
  const filtradas = useMemo(() => {
    const q = buscar.trim().toLowerCase();
    return items.filter((i) => (categoria === 'all' || i.category === categoria) && (!q || i.display_name.toLowerCase().includes(q)
      || i.assignment?.route.code.toLowerCase().includes(q) || i.alternates?.some((a) => a.code.toLowerCase().includes(q))));
  }, [items, buscar, categoria]);

  const estado = estadoConsulta(ruteo, { cargando: 'Cargando el ruteo del catálogo…' });
  if (estado) return estado;
  const { routes, lines } = ruteo.data;
  const asignables = (lineId) => routes.filter((r) => r.line_id === lineId && r.active && r.published_version !== null);

  const valor = (i) => cambios[i.catalog_item_id] ?? { line_id: i.assignment?.line.id ?? '', route_id: i.assignment?.route.id ?? '' };
  const cambiar = (i, campo, v) => {
    const actual = valor(i);
    const siguiente = campo === 'line_id' ? { line_id: v, route_id: asignables(v).some((r) => r.id === actual.route_id) ? actual.route_id : '' } : { ...actual, route_id: v };
    setCambios((p) => ({ ...p, [i.catalog_item_id]: siguiente }));
  };
  const guardar = async (i) => {
    const v = valor(i);
    const res = await ejecutar(`/produccion/ruteo/${i.catalog_item_id}`, { expected_revision: i.assignment?.revision ?? '0', line_id: v.line_id, route_id: v.route_id }, {
      success: `Ruta asignada a ${i.display_name}`, onConflict: ruteo.reload,
    });
    if (res) {
      setCambios((p) => { const { [i.catalog_item_id]: _, ...resto } = p; return resto; });
      ruteo.reload();
      onChanged?.();
    }
  };
  const recargar = () => { setAlta(null); setRetiro(null); ruteo.reload(); onChanged?.(); };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <SubHeader icon={Package} title="Ruteo del catálogo" count={items.length}>
        <div className="relative">
          <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input value={buscar} onChange={(e) => setBuscar(e.target.value)} placeholder="Buscar variante o ruta" className="h-7 w-[200px] pl-7 text-[11px]" aria-label="Buscar variante" />
        </div>
        <Select value={categoria} onValueChange={setCategoria}>
          <SelectTrigger className="h-7 w-[140px] text-[11px]" aria-label="Categoría"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Todas las categorías</SelectItem>
            {Object.entries(CATEGORIAS).map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}
          </SelectContent>
        </Select>
      </SubHeader>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-5">
        {!puedeEditar && <div className="mb-3"><AvisoSoloLectura /></div>}
        <AvisoDatosLaboratorio className="mb-3" testId="aviso-datos-rutas-alternas"
          mientras="quien revisa una orden solo puede incorporar cada trabajo por la ruta propuesta del catálogo.">
          Las rutas alternas de cada producto (otra forma válida de fabricarlo, por ejemplo con otro proceso) las declara el laboratorio.
        </AvisoDatosLaboratorio>
        <p className="mb-3 text-[11px] text-muted-foreground">
          Cada variante del catálogo propone su línea y su ruta al incorporar el trabajo. Solo se asignan rutas activas con versión publicada de la misma línea.
          Quien revisa la orden puede cambiar la ruta de un trabajo solo a una de sus rutas alternas, con motivo. Una alterna con condición (metal o
          prueba que indica el dentista) se usa sola cuando el trabajo la cumple.
        </p>
        <div className="overflow-x-auto rounded-lg border bg-card">
          <table className="w-full text-xs">
            <thead className="bg-muted/50 text-[10px] uppercase tracking-wide text-muted-foreground">
              <tr>
                <th className="px-3 py-2 text-left font-medium">Variante</th>
                <th className="px-3 py-2 text-left font-medium">Categoría</th>
                <th className="px-3 py-2 text-left font-medium">Línea</th>
                <th className="px-3 py-2 text-left font-medium">Ruta propuesta</th>
                <th className="px-3 py-2 text-left font-medium">Rutas alternas</th>
                <th className="px-3 py-2 text-left font-medium">Estado</th>
                {puedeEditar && <th className="px-3 py-2" />}
              </tr>
            </thead>
            <tbody className="divide-y">
              {filtradas.map((i) => {
                const v = valor(i);
                const pendiente = !!cambios[i.catalog_item_id] && (v.line_id !== (i.assignment?.line.id ?? '') || v.route_id !== (i.assignment?.route.id ?? ''));
                const a = i.assignment;
                const alerta = !a ? 'Sin ruta asignada' : !a.route.active ? 'Ruta inactiva' : a.route.published_version === null ? 'Ruta sin versión publicada' : null;
                return (
                  <tr key={i.catalog_item_id} data-variante={i.display_name} className="align-top">
                    <td className="px-3 py-2 font-medium">{i.display_name}</td>
                    <td className="px-3 py-2 text-muted-foreground">{CATEGORIAS[i.category] ?? i.category}</td>
                    <td className="px-3 py-2">
                      {puedeEditar ? (
                        <Select value={v.line_id} onValueChange={(x) => cambiar(i, 'line_id', x)}>
                          <SelectTrigger className="h-7 w-[140px] text-[11px]" aria-label={`Línea de ${i.display_name}`}><SelectValue placeholder="Línea" /></SelectTrigger>
                          <SelectContent>
                            {lines.map((l) => <SelectItem key={l.id} value={l.id} disabled={!l.active}>{l.label}{l.active ? '' : ' (inactiva)'}</SelectItem>)}
                          </SelectContent>
                        </Select>
                      ) : (a?.line.label ?? '—')}
                    </td>
                    <td className="px-3 py-2">
                      {puedeEditar ? (
                        <Select value={v.route_id} onValueChange={(x) => cambiar(i, 'route_id', x)} disabled={!v.line_id}>
                          <SelectTrigger className="h-7 w-[260px] text-[11px]" aria-label={`Ruta de ${i.display_name}`}><SelectValue placeholder="Elige una ruta publicada" /></SelectTrigger>
                          <SelectContent>
                            {asignables(v.line_id).map((r) => <SelectItem key={r.id} value={r.id}>{r.code} · {r.name} · v{r.published_version}</SelectItem>)}
                            {a && !asignables(v.line_id).some((r) => r.id === a.route.id) && v.route_id === a.route.id && (
                              <SelectItem value={a.route.id} disabled>{a.route.code} · {a.route.name} (no asignable)</SelectItem>
                            )}
                          </SelectContent>
                        </Select>
                      ) : (a ? <span><span className="font-mono">{a.route.code}</span> · {a.route.name}{a.route.published_version !== null ? ` · v${a.route.published_version}` : ''}</span> : '—')}
                    </td>
                    <td className="px-3 py-2" data-testid="rutas-alternas">
                      <div className="flex max-w-[260px] flex-wrap items-center gap-1">
                        {i.alternates.map((alt) => (
                          <Chip key={alt.id} tone={alt.active && alt.published_version !== null ? 'violet' : 'orange'} className="gap-0.5"
                            title={`${alt.code} · ${alt.name} · línea ${alt.line_label}.${textoCondicion(alt) ? ` Se usa sola cuando: ${textoCondicion(alt)}.` : ''} Motivo: ${alt.reason}${alt.declared_by ? ` (${alt.declared_by})` : ''}`}>
                            <span data-testid="ruta-alterna" className="font-mono">{alt.code}</span>
                            {textoCondicion(alt) && <span data-testid="ruta-alterna-condicion">· {textoCondicion(alt)}</span>}
                            {!(alt.active && alt.published_version !== null) && <span>· no utilizable</span>}
                            {puedeEditar && (
                              <button type="button" className="ml-0.5 rounded-full p-0.5 hover:bg-violet-100" aria-label={`Retirar la ruta alterna ${alt.code} de ${i.display_name}`}
                                onClick={() => setRetiro({ item: i, alterna: alt })} data-testid="retirar-alterna"><X className="h-3 w-3" /></button>
                            )}
                          </Chip>
                        ))}
                        {!i.alternates.length && !puedeEditar && <span className="text-muted-foreground">—</span>}
                        {puedeEditar && a && (
                          <Button size="sm" variant="ghost" className="h-6 gap-1 px-1.5 text-[11px]" onClick={() => setAlta(i)}
                            aria-label={`Agregar ruta alterna a ${i.display_name}`} data-testid="agregar-alterna">
                            <Plus className="h-3 w-3" /> Alterna
                          </Button>
                        )}
                      </div>
                    </td>
                    <td className="px-3 py-2">
                      {alerta ? <Chip tone="orange"><AlertTriangle className="h-3 w-3" /> {alerta}</Chip> : <Chip tone="emerald">Lista para incorporar</Chip>}
                    </td>
                    {puedeEditar && (
                      <td className="px-3 py-2 text-right">
                        <Button size="sm" variant={pendiente ? 'default' : 'ghost'} className="h-7 gap-1.5 text-[11px]" disabled={!pendiente || !v.route_id || busy} onClick={() => guardar(i)}>
                          <Save className="h-3.5 w-3.5" /> Guardar
                        </Button>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {!filtradas.length && <EmptyState icon={Package} title="Sin variantes para este filtro" description="Cambia la búsqueda o la categoría." />}
      </div>
      {alta && <AltaAlternaDialog item={alta} routes={routes} lines={lines} onOpenChange={(o) => { if (!o) setAlta(null); }} onDone={recargar} />}
      {retiro && <RetiroAlternaDialog item={retiro.item} alterna={retiro.alterna} onOpenChange={(o) => { if (!o) setRetiro(null); }} onDone={recargar} />}
    </div>
  );
};

export default RuteoCatalogo;
