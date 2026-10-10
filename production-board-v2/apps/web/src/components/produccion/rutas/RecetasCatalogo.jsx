import { useEffect, useMemo, useState } from 'react';
import { FlaskConical, Plus, Trash2, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useApiQuery } from '@/lib/useApi';
import { cn } from '@/lib/utils';
import { AvisoDatosLaboratorio } from '@/components/shared/AvisoDatosLaboratorio';
import { Chip, SubHeader, estadoConsulta, useAccion } from './comun';

// D9 (David, 2026-10-04): recetas editables y versionadas por Producción (produccion.recetas); Almacén y quien lee Producción
// las consultan. Cada orden conserva la receta con la que se envió. D7: una línea puede declarar su rendimiento (piezas por
// unidad de existencia, p. ej. coronas por disco); entonces la orden pide la fracción que realmente usa.
const CATEGORIAS = { fija: 'Fija', removible: 'Removible', implante: 'Implante', ortodoncia: 'Ortodoncia', guardas: 'Guardas', servicios: 'Servicios' };
const ORIGEN = { sintetica: ['Ejemplo de desarrollo', 'slate'], referencia: ['Referencia por confirmar', 'amber'], laboratorio: ['Del laboratorio', 'emerald'] };
const CANTIDAD = /^(0|[1-9][0-9]{0,9})(\.[0-9]{1,4})?$/;
const SIN_PASO = '__sin_paso__';

const Origen = ({ source }) => (source ? <Chip tone={ORIGEN[source]?.[1] ?? 'slate'}>{ORIGEN[source]?.[0] ?? source}</Chip> : <Chip tone="red">Sin receta</Chip>);
const nuevaLinea = () => ({ key: crypto.randomUUID(), sku_id: '', modo: 'cantidad', valor: '', route_node: SIN_PASO, note: '' });
// AUD-16 (H-91): el rendimiento de la ficha del artículo es el valor sugerido al crear la línea; en la orden manda el de la receta.
const rendimientoFicha = (articulos, skuId) => articulos.find((a) => a.id === skuId)?.yield_per_unit?.replace(/\.?0+$/, '') ?? null;

function Editor({ detalle, articulos, onPublicada }) {
  const { ejecutar, busy } = useAccion();
  const [lineas, setLineas] = useState([]);
  const [motivo, setMotivo] = useState('');
  useEffect(() => {
    setLineas(detalle.lines.length ? detalle.lines.map((l) => ({ key: crypto.randomUUID(), sku_id: l.sku_id, modo: l.yield_pieces ? 'rendimiento' : 'cantidad',
      valor: (l.yield_pieces ?? l.quantity).replace(/\.?0+$/, ''), route_node: l.route_node ?? SIN_PASO, note: l.note ?? '' })) : [nuevaLinea()]);
    setMotivo('');
  }, [detalle]);
  const set = (key, campo, v) => setLineas((xs) => xs.map((x) => (x.key === key ? { ...x, [campo]: v } : x)));
  const repetidos = lineas.filter((l, i) => l.sku_id && lineas.findIndex((x) => x.sku_id === l.sku_id) !== i).length;
  const validas = lineas.length > 0 && lineas.every((l) => l.sku_id && CANTIDAD.test(l.valor.trim()) && /[1-9]/.test(l.valor)) && !repetidos && motivo.trim();
  const publicar = () => ejecutar(`/produccion/recetas/${detalle.id}`, {
    expected_version: detalle.recipe_version, reason: motivo.trim(), notes: null,
    lines: lineas.map((l) => ({ sku_id: l.sku_id, ...(l.modo === 'rendimiento' ? { yield_pieces: l.valor.trim() } : { quantity: l.valor.trim() }),
      route_node: l.route_node === SIN_PASO ? null : l.route_node, note: l.note.trim() || null })),
  }, { success: (x) => `Receta publicada: versión ${x.recipe_version} (${x.lines} materiales)${x.yield_warnings?.length ? ` · rendimiento distinto del de la ficha en ${x.yield_warnings.map((w) => w.sku_code).join(', ')}` : ''}`,
    onConflict: onPublicada }).then((r) => { if (r) onPublicada(); });
  return (
    <section className="grid gap-2 rounded-lg border p-3" data-testid="receta-editor">
      <p className="text-[11px] text-muted-foreground">Nueva versión de la receta. La vigente sigue aplicando a las órdenes ya enviadas; la nueva aplica a las que se envíen después.
        Por línea: cantidad por pieza, o rendimiento (piezas por unidad de existencia, p. ej. coronas por disco), con el que la orden pide la fracción que usa.</p>
      {lineas.map((l) => (
        <div key={l.key} className="grid grid-cols-12 items-end gap-2 text-xs" data-testid="receta-linea-editor">
          <div className="col-span-12 sm:col-span-3">
            <Select value={l.sku_id} onValueChange={(v) => setLineas((xs) => xs.map((x) => {
              if (x.key !== l.key) return x;
              const sugerido = rendimientoFicha(articulos, v);
              return sugerido && !x.valor.trim() ? { ...x, sku_id: v, modo: 'rendimiento', valor: sugerido } : { ...x, sku_id: v };
            }))}>
              <SelectTrigger className="h-8 text-xs" aria-label="Material"><SelectValue placeholder="Material…" /></SelectTrigger>
              <SelectContent>{articulos.map((a) => <SelectItem key={a.id} value={a.id} className="text-xs">{a.code} · {a.name} ({a.unit})</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="col-span-6 sm:col-span-2">
            <Select value={l.modo} onValueChange={(v) => set(l.key, 'modo', v)}>
              <SelectTrigger className="h-8 text-xs" aria-label="Tipo de cantidad"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="cantidad" className="text-xs">Cantidad por pieza</SelectItem>
                <SelectItem value="rendimiento" className="text-xs">Rendimiento (piezas por unidad)</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <Input className="col-span-6 h-8 text-xs sm:col-span-2" value={l.valor} onChange={(e) => set(l.key, 'valor', e.target.value)} aria-label="Valor" placeholder="0" />
          <div className="col-span-6 sm:col-span-2">
            <Select value={l.route_node} onValueChange={(v) => set(l.key, 'route_node', v)}>
              <SelectTrigger className="h-8 text-xs" aria-label="Paso de la ruta"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={SIN_PASO} className="text-xs">Sin paso</SelectItem>
                {detalle.nodes.map((n) => <SelectItem key={n.code} value={n.code} className="text-xs">{n.label}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <Input className="col-span-5 h-8 text-xs sm:col-span-2" value={l.note} onChange={(e) => set(l.key, 'note', e.target.value)} aria-label="Nota o fuente" placeholder="Nota o fuente" />
          <Button size="icon" variant="ghost" className="col-span-1 h-8 w-8" aria-label="Quitar material" onClick={() => setLineas((xs) => xs.filter((x) => x.key !== l.key))}>
            <Trash2 className="h-3.5 w-3.5" />
          </Button>
        </div>
      ))}
      {repetidos > 0 && <p className="text-[11px] text-red-700">Un material aparece dos veces: deje una sola línea por material.</p>}
      <Button size="sm" variant="outline" className="h-7 w-fit text-xs" onClick={() => setLineas((xs) => [...xs, nuevaLinea()])}><Plus className="mr-1 h-3.5 w-3.5" />Material</Button>
      <Textarea value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Motivo del cambio (p. ej., recetas del laboratorio entregadas el …)" className="min-h-[48px] text-xs"
        aria-label="Motivo del cambio" />
      <Button size="sm" className="h-8 w-fit text-xs" disabled={!validas || busy} onClick={publicar} data-testid="receta-publicar">Publicar versión</Button>
    </section>
  );
}

const RecetasCatalogo = () => {
  const lista = useApiQuery('/produccion/recetas');
  const articulos = useApiQuery('/inventario/articulos?estado=activos');
  const [buscar, setBuscar] = useState('');
  const [sel, setSel] = useState(null);
  const detalle = useApiQuery(sel ? `/produccion/recetas/${sel}` : null);
  const items = useMemo(() => {
    const q = buscar.trim().toLowerCase();
    return (lista.data?.items ?? []).filter((i) => !q || i.name.toLowerCase().includes(q) || i.category.includes(q));
  }, [lista.data, buscar]);
  const estado = estadoConsulta(lista, { cargando: 'Cargando recetas…' });
  if (estado) return estado;
  const d = detalle.data;
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <SubHeader icon={FlaskConical} title="Recetas del catálogo" count={items.length}>
        <div className="relative w-56">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input value={buscar} onChange={(e) => setBuscar(e.target.value)} placeholder="Buscar variante…" className="h-8 pl-8 text-xs" />
        </div>
      </SubHeader>
      <div className="grid min-h-0 flex-1 gap-3 overflow-y-auto px-4 py-3 sm:px-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <div className="grid min-w-0 content-start gap-2">
          <AvisoDatosLaboratorio testId="aviso-datos-recetas"
            mientras="la demanda, las reservas y el costo esperado de cada orden salen de las referencias cargadas, que pueden no coincidir con la práctica del laboratorio.">
            Las recetas reales (materiales, cantidad por pieza y rendimiento de cada disco o bloque) las da el laboratorio. Las cargadas son referencias investigadas con sus fuentes, por confirmar.
          </AvisoDatosLaboratorio>
          <div className="overflow-hidden rounded-lg border">
            {items.map((i) => (
              <button key={i.id} type="button" onClick={() => setSel(i.id)} data-testid="receta-fila"
                className={cn('grid w-full min-w-0 gap-0.5 border-b px-3 py-2 text-left text-xs last:border-b-0 hover:bg-muted/40', sel === i.id && 'bg-muted/60')}>
                <span className="flex min-w-0 items-center gap-2">
                  <span className="min-w-0 flex-1 truncate font-medium">{i.name}</span>
                  <Origen source={i.source} />
                </span>
                <span className="truncate text-[10px] text-muted-foreground">
                  {CATEGORIAS[i.category] ?? i.category} · {i.lines} material(es){i.lines_with_yield ? ` · ${i.lines_with_yield} con rendimiento` : ''}
                </span>
              </button>
            ))}
          </div>
        </div>
        <div className="grid min-w-0 content-start gap-3">
          {!sel && <p className="text-xs text-muted-foreground">Elija una variante para ver su receta y su historial.</p>}
          {sel && (estadoConsulta(detalle, { cargando: 'Cargando receta…' }) || (d && (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm font-semibold">{d.name}</h3>
                <Chip>{CATEGORIAS[d.category] ?? d.category}</Chip>
                <span className="text-[11px] text-muted-foreground">Versión {d.recipe_version}{d.route_code ? ` · ruta ${d.route_code}` : ''} · por {d.unit}</span>
              </div>
              <div className="overflow-x-auto">
              <table className="w-full text-xs" data-testid="receta-lineas">
                <thead><tr className="text-left text-[10px] text-muted-foreground"><th className="py-1">Material</th><th>Por pieza</th><th>Rendimiento</th><th>Paso</th><th>Nota</th></tr></thead>
                <tbody>{d.lines.map((l) => (
                  <tr key={l.line} className="border-t">
                    <td className="py-1.5"><span className="font-mono">{l.sku_code}</span> <span className="text-muted-foreground">{l.sku_name}</span></td>
                    <td>{l.quantity.replace(/\.?0+$/, '')} {l.unit}</td>
                    <td>{l.yield_pieces ? `${l.yield_pieces.replace(/\.?0+$/, '')} ${Number(l.yield_pieces) === 1 ? 'pieza' : 'piezas'} por ${l.unit}` : '—'}
                      {l.rendimiento_difiere && <span className="block text-[10px] text-amber-700" data-testid="receta-rendimiento-difiere">La ficha dice {l.yield_per_unit_ficha.replace(/\.?0+$/, '')}: manda la receta</span>}</td>
                    <td>{d.nodes.find((n) => n.code === l.route_node)?.label ?? l.route_node ?? '—'}</td>
                    <td className="max-w-[220px] truncate text-muted-foreground" title={l.note ?? ''}>{l.note ?? '—'}</td>
                  </tr>
                ))}</tbody>
              </table>
              </div>
              {!d.lines.length && <p className="text-xs text-red-700">Sin receta: la orden queda sin demanda de material{d.critical ? ' y su evento se detiene para revisión' : ''}.</p>}
              {d.versions[0]?.notes && (
                <div className={cn('whitespace-pre-line rounded-lg border px-3 py-2 text-[11px]', d.versions[0].source === 'referencia' ? 'border-amber-200 bg-amber-50/60 text-amber-900' : 'bg-muted/30')}
                  data-testid="receta-notas">
                  <p className="mb-0.5 font-medium">Notas de la versión {d.versions[0].version}</p>
                  {d.versions[0].notes}
                </div>
              )}
              <details className="text-[11px]">
                <summary className="cursor-pointer text-muted-foreground">Historial ({d.versions.length} versiones)</summary>
                <ul className="mt-1 grid gap-0.5">{d.versions.map((v) => (
                  <li key={v.version}>v{v.version} · {v.source_label} · {v.lines} materiales · {v.reason}{v.created_by ? ` · ${v.created_by}` : ''}</li>
                ))}</ul>
              </details>
              {d.can_edit
                ? <Editor detalle={d} articulos={articulos.data?.items ?? []} onPublicada={() => { detalle.reload(); lista.reload(); }} />
                : <p className="text-[11px] text-muted-foreground">Solo consulta: mantener recetas requiere el permiso «Mantener recetas» de Producción.</p>}
            </>
          )))}
        </div>
      </div>
    </div>
  );
};

export default RecetasCatalogo;
