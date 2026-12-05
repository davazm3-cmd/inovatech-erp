import { useEffect, useMemo, useRef, useState } from 'react';
import { useDireccion } from '@/lib/useRegistro';
import { Search, RotateCcw, PackageSearch } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { AvisoConteoCiego, QueryState, Vacio } from './ui';
import { useDebounced, useInvQuery } from './useInventario';
import { fmtQty } from './meta';
import { cn } from '@/lib/utils';
import { AvisoDatosLaboratorio } from '@/components/shared/AvisoDatosLaboratorio';
import { CambiarCostoReferencia, sinReferencia, textoReferencia } from './CostoReferencia';

const Catalogo = ({ onSelectSku }) => {
  const { parametros, escribir } = useDireccion();
  const direccionRef = useRef({ parametros, escribir });
  direccionRef.current = { parametros, escribir };
  const [search, setSearch] = useState(parametros.q ?? '');
  const [category, setCategory] = useState('all');
  const [estado, setEstado] = useState('activos');
  const q = useDebounced(search.trim());
  // La búsqueda ya retrasada pasa a la dirección (una sola palabra; con espacios, lib/navegacion.js la quita).
  useEffect(() => {
    const { parametros: p, escribir: e } = direccionRef.current;
    if ((p.q ?? '') !== q) e({ q: q || null });
  }, [q]);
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
          <span className="text-[11px] font-medium text-muted-foreground">Categoría</span>
        <SelectTrigger aria-label="Filtrar por categoría" className="h-8 w-[170px] text-xs"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Todas las categorías</SelectItem>
            {categorias.map((c) => <SelectItem key={c.code} value={c.code}>{c.label}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={estado} onValueChange={setEstado}>
          <span className="text-[11px] font-medium text-muted-foreground">Estado</span>
        <SelectTrigger aria-label="Filtrar por estado" className="h-8 w-[130px] text-xs"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="activos">Activos</SelectItem>
            <SelectItem value="inactivos">Inactivos</SelectItem>
            <SelectItem value="todos">Todos</SelectItem>
          </SelectContent>
        </Select>
        {hasFilters && (
          <Button variant="ghost" size="sm" className="h-8 gap-1.5 px-2 text-xs text-muted-foreground" onClick={clear}>
            <RotateCcw className="h-3 w-3" /> Quitar filtros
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
              description="Ajusta la búsqueda o quita los filtros para ver todos los artículos."
              action={<Button variant="outline" size="sm" className="mt-4 gap-1.5 bg-card" onClick={clear}><RotateCcw className="h-3.5 w-3.5" /> Quitar filtros</Button>}
            />
          ) : (
            // H-48 (AUD-19): el catálogo vacío de una instalación nueva dice que los artículos los da el laboratorio.
            <div className="grid gap-3">
              <AvisoDatosLaboratorio testId="aviso-datos-articulos"
                mientras="no hay qué recibir, surtir ni consumir: las recetas y las compras no tienen artículos.">
                El catálogo de artículos (código, nombre, categoría, unidad y presentación de cada material) lo da el laboratorio.
              </AvisoDatosLaboratorio>
              <Vacio icon={PackageSearch} title="Sin artículos en el catálogo" description="Registra el primero con «Nuevo artículo», arriba a la derecha." />
            </div>
          )) : (
            <>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="text-xs">Clave y artículo</TableHead>
                    <TableHead className="text-xs">Categoría</TableHead>
                    <TableHead className="text-right text-xs">Existencia</TableHead>
                    <TableHead className="text-xs">Mín. / Máx.</TableHead>
                    <TableHead className="text-right text-xs">Ubicaciones</TableHead>
                    {d.costs_visible && <TableHead className="text-xs">Costo de referencia</TableHead>}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {d.items.map((s) => (
                    <TableRow key={s.id} className="hover:bg-muted/40">
                      <TableCell>
                        <button type="button" onClick={() => onSelectSku && onSelectSku(s.id, s.code)} data-testid="inv-art-tarjeta" className="text-left">
                          <span className="block font-mono text-[11px] text-primary">{s.code}</span>
                          <span className="block text-[13px] font-medium text-foreground hover:text-primary">{s.name}</span>
                        </button>
                        {!s.active && <span className="mt-1 inline-block rounded-full border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">Inactivo</span>}
                      </TableCell>
                      <TableCell className="text-[12px] text-foreground/80">{catMap[s.category_code]?.label || s.category_label || 'Sin categoría'}</TableCell>
                      <TableCell className="text-right font-mono text-[12px] tabular-nums">{s.stock_hidden ? '—' : fmtQty(s.on_hand, s.unit)}</TableCell>
                      <TableCell className="text-[12px] text-foreground/80">{s.reorder_min ? `${fmtQty(s.reorder_min)} / ${fmtQty(s.reorder_max)} ${s.unit}` : 'Sin punto de reorden'}</TableCell>
                      <TableCell className="text-right font-mono text-[12px] tabular-nums">{s.stock_hidden ? '—' : (s.positions ?? 0)}</TableCell>
                      {/* AUD-35: el costo de referencia lo cambia aquí quien tiene el permiso de costos (solo ese dato). */}
                      {d.costs_visible && (
                        <TableCell data-testid="inv-art-tarjeta-costo" data-codigo={s.code}>
                          <span className={cn('flex items-center gap-1 font-mono text-[12px] tabular-nums', sinReferencia(s.reference_cost) ? 'text-amber-700' : 'text-foreground')}>
                            {textoReferencia(s.reference_cost)}
                            <CambiarCostoReferencia articulo={{ id: s.id, code: s.code, name: s.name, unit: s.unit, reference_cost: s.reference_cost, revision: s.revision }} />
                          </span>
                        </TableCell>
                      )}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              <p className="mt-3 text-[11px] text-muted-foreground" data-testid="inv-art-pie">Mostrando {d.items.length} de {d.total ?? d.items.length} artículos</p>
            </>
          ))}
        </QueryState>
      </div>
    </div>
  );
};

export default Catalogo;
