import { useMemo, useState } from 'react';
import { Search, RotateCcw, PackageSearch, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Separator } from '@/components/ui/separator';
import { SkuPhoto, Field } from './shared';
import { AvisoConteoCiego, QueryState, Vacio } from './ui';
import { useDebounced, useInvQuery, usePermisos } from './useInventario';
import { fmtQty } from './meta';
import { cn } from '@/lib/utils';
import { AvisoDatosLaboratorio } from '@/components/shared/AvisoDatosLaboratorio';
import ArticuloForm from './ArticuloForm';
import { CambiarCostoReferencia, sinReferencia, textoReferencia } from './CostoReferencia';

const Catalogo = ({ onSelectSku }) => {
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('all');
  const [estado, setEstado] = useState('activos');
  const [nuevo, setNuevo] = useState(false);
  const permisos = usePermisos();
  const q = useDebounced(search.trim());
  const params = new URLSearchParams({ estado });
  if (q) params.set('q', q);
  if (category !== 'all') params.set('categoria', category);
  const query = useInvQuery(`/inventario/articulos?${params}`);
  const catalogos = useInvQuery('/inventario/catalogos');
  const categorias = useMemo(() => catalogos.data?.categorias ?? [], [catalogos.data]);
  const catMap = useMemo(() => Object.fromEntries(categorias.map((c) => [c.code, c])), [categorias]);

  const hasFilters = search.trim() !== '' || category !== 'all' || estado !== 'activos';
  const clear = () => { setSearch(''); setCategory('all'); setEstado('activos'); };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b bg-card px-4 py-2.5 sm:px-5">
        <div className="relative min-w-[180px] flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar código, artículo o presentación…" className="h-8 pl-8 text-xs" />
        </div>
        <Select value={category} onValueChange={setCategory}>
          <SelectTrigger aria-label="Filtrar por categoría" className="h-8 w-[170px] text-xs"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Todas las categorías</SelectItem>
            {categorias.map((c) => <SelectItem key={c.code} value={c.code}>{c.label}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={estado} onValueChange={setEstado}>
          <SelectTrigger aria-label="Filtrar por estado" className="h-8 w-[130px] text-xs"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="activos">Activos</SelectItem>
            <SelectItem value="inactivos">Inactivos</SelectItem>
            <SelectItem value="todos">Todos</SelectItem>
          </SelectContent>
        </Select>
        {hasFilters && (
          <Button variant="ghost" size="sm" className="h-8 gap-1.5 px-2 text-xs text-muted-foreground" onClick={clear}>
            <RotateCcw className="h-3 w-3" /> Limpiar
          </Button>
        )}
        {permisos.configurar && (
          <Button size="sm" className="h-8 gap-1.5" onClick={() => setNuevo(true)} data-testid="inv-art-nuevo">
            <Plus className="h-3.5 w-3.5" /> Nuevo artículo
          </Button>
        )}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-6">
        <AvisoConteoCiego aviso={query.data?.blind_count} />
        <QueryState query={query}>
          {(d) => (d.items.length === 0 ? (hasFilters ? (
            <Vacio
              icon={PackageSearch}
              title="Ningún artículo coincide con los filtros"
              description="Ajusta la búsqueda o limpia los filtros para ver el catálogo completo."
              action={<Button variant="outline" size="sm" className="mt-4 gap-1.5 bg-card" onClick={clear}><RotateCcw className="h-3.5 w-3.5" /> Limpiar filtros</Button>}
            />
          ) : (
            // H-48 (AUD-19): el catálogo vacío de una instalación nueva dice que los artículos los da el laboratorio.
            <div className="grid gap-3">
              <AvisoDatosLaboratorio testId="aviso-datos-articulos"
                mientras="no hay qué recibir, surtir ni consumir: las recetas y las compras no tienen artículos.">
                El catálogo de artículos (código, nombre, categoría, unidad y presentación de cada material) lo da el laboratorio.
              </AvisoDatosLaboratorio>
              <Vacio icon={PackageSearch} title="Sin artículos en el catálogo" description="Registra el primero con «Nuevo artículo»." />
            </div>
          )) : (
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {d.items.map((s) => (
                <div key={s.id} className="group flex flex-col rounded-xl border bg-card transition-colors hover:border-primary/40">
                  <button onClick={() => onSelectSku && onSelectSku(s.id)} data-testid="inv-art-tarjeta" className="flex flex-1 gap-3 p-3.5 text-left">
                    <SkuPhoto photo={s.photo_key} name={s.name} size="lg" />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-[11px] text-muted-foreground">{s.code}</span>
                        <span className="rounded-full border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
                          {s.active ? (catMap[s.category_code]?.label || s.category_label || 'Sin categoría') : 'Inactivo'}
                        </span>
                      </div>
                      <h3 className="mt-1 text-[13px] font-semibold leading-snug text-foreground">{s.name}</h3>
                      <Separator className="my-2.5" />
                      <dl className="grid grid-cols-2 gap-x-3 gap-y-2">
                        <Field label="Presentación" value={s.presentation ? `${s.presentation}${s.purchase_factor ? ` (${fmtQty(s.purchase_factor)} ${s.unit})` : ''}` : '—'} />
                        <Field label="Unidad" value={s.unit} />
                        <Field label="Almacenamiento" value={s.storage} />
                        <Field label="Mín. / Máx." value={s.reorder_min ? `${fmtQty(s.reorder_min)} / ${fmtQty(s.reorder_max)} ${s.unit}` : 'Sin punto de reorden'} />
                        <Field label="Existencia" value={fmtQty(s.on_hand, s.unit)} />
                        <Field label="Rendimiento" value={s.yield_per_unit ? `${fmtQty(s.yield_per_unit)} ${s.yield_label}` : '—'} />
                      </dl>
                      <p className="mt-2 text-[10px] font-medium text-primary opacity-0 transition-opacity group-hover:opacity-100">Ver detalle de artículo →</p>
                    </div>
                  </button>
                  {/* AUD-35: el costo de referencia lo cambia aquí quien tiene el permiso de costos (solo ese dato). */}
                  {d.costs_visible && (
                    <div className="flex items-center justify-between gap-2 border-t px-3.5 py-2" data-testid="inv-art-tarjeta-costo" data-codigo={s.code}>
                      <span className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">Costo de referencia</span>
                      <span className={cn('flex items-center gap-1 font-mono text-[12px] tabular-nums', sinReferencia(s.reference_cost) ? 'text-amber-700' : 'text-foreground')}>
                        {textoReferencia(s.reference_cost)}
                        <CambiarCostoReferencia articulo={{ id: s.id, code: s.code, name: s.name, unit: s.unit, reference_cost: s.reference_cost, revision: s.revision }} />
                      </span>
                    </div>
                  )}
                </div>
              ))}
            </div>
          ))}
        </QueryState>
        <p className="mt-4 text-center text-[11px] text-muted-foreground">
          Íconos ilustrativos · los costos solo se muestran a quien tiene «Pagos y costos».
        </p>
      </div>
      <ArticuloForm open={nuevo} onOpenChange={setNuevo} onSaved={(r) => onSelectSku && onSelectSku(r.sku_id)} />
    </div>
  );
};

export default Catalogo;
