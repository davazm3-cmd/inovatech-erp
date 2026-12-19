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
import { AvisoTotalParcial, QueryState, Vacio } from './ui';
import { useDebounced, useInvQuery } from './useInventario';
import { fmtQty } from './meta';
import { cn } from '@/lib/utils';
import { AvisoDatosLaboratorio } from '@/components/shared/AvisoDatosLaboratorio';
import { CambiarCostoReferencia, sinReferencia, textoReferencia } from './CostoReferencia';

// Auditoría de UX (David, 2026-12-05, A2): la columna principal es lo disponible; lo reservado, en cuarentena, caducado, dañado
// o bloqueado se ve al pasar el cursor (o al enfocar la cifra). «Bajo mínimo» es el estado de reorden de «Por reordenar»
// (crítico o por reordenar en alguno de sus almacenes): naranja, y rojo si no queda nada disponible.
const DESGLOSE = [['reservado', 'Reservado'], ['cuarentena', 'En cuarentena'], ['caducado', 'Caducado'], ['danado', 'Dañado'], ['bloqueado', 'Bloqueado']];
const bajoMinimo = (s) => s.reorder_status === 'critico' || s.reorder_status === 'reorden';

function Disponible({ s }) {
  const [abierto, setAbierto] = useState(false);
  if (s.stock_hidden) return '—';
  const partes = DESGLOSE.filter(([k]) => Number(s.by_state?.[k]) > 0);
  if (!partes.length) return fmtQty(s.available, s.unit);
  // Se abre al pasar el cursor, al enfocar o al tocar; Escape lo cierra (WCAG 1.4.13).
  return (
    <span className="relative inline-block" onMouseEnter={() => setAbierto(true)} onMouseLeave={() => setAbierto(false)}>
      <button type="button" className="cursor-help underline decoration-dotted underline-offset-4" data-testid="inv-art-disponible"
        aria-expanded={abierto} onClick={() => setAbierto((v) => !v)} onFocus={() => setAbierto(true)} onBlur={() => setAbierto(false)}
        onKeyDown={(e) => { if (e.key === 'Escape') setAbierto(false); }}
        aria-label={`${fmtQty(s.available, s.unit)} disponibles; ${partes.map(([k, l]) => `${l.toLowerCase()} ${fmtQty(s.by_state[k], s.unit)}`).join(', ')}; total ${fmtQty(s.on_hand, s.unit)}`}>
        {fmtQty(s.available, s.unit)}
      </button>
      {abierto && (
        <span role="tooltip" data-testid="inv-art-desglose"
          className="absolute right-0 top-full z-20 mt-1 block min-w-[190px] rounded-lg border bg-popover px-3 py-2 text-left font-sans text-[12px] text-popover-foreground shadow-md">
          {partes.map(([k, l]) => (
            <span key={k} className="flex justify-between gap-4"><span className="text-muted-foreground">{l}</span><span className="font-mono tabular-nums">{fmtQty(s.by_state[k], s.unit)}</span></span>
          ))}
          <span className="mt-1 flex justify-between gap-4 border-t pt-1 font-medium"><span>Total</span><span className="font-mono tabular-nums">{fmtQty(s.on_hand, s.unit)}</span></span>
        </span>
      )}
    </span>
  );
}

const Catalogo = ({ onSelectSku }) => {
  const { parametros, escribir } = useDireccion();
  const direccionRef = useRef({ parametros, escribir });
  direccionRef.current = { parametros, escribir };
  const [search, setSearch] = useState(parametros.q ?? '');
  const [category, setCategory] = useState('all');
  const [estado, setEstado] = useState('activos');
  const [soloBajoMinimo, setSoloBajoMinimo] = useState(false);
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

  const hasFilters = search.trim() !== '' || category !== 'all' || estado !== 'activos' || soloBajoMinimo;
  const clear = () => { setSearch(''); setCategory('all'); setEstado('activos'); setSoloBajoMinimo(false); };
  const nBajoMinimo = (query.data?.items ?? []).filter(bajoMinimo).length;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b bg-card px-4 py-2.5 sm:px-5">
        <div className="relative min-w-[180px] flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar código, artículo o presentación…" className="h-8 pl-8 text-xs" />
        </div>
        {/* B8 (David, 2026-12-05): sin categorías dadas de alta no hay filtro ni columna de categoría. */}
        {categorias.length > 0 && <Select value={category} onValueChange={setCategory}>
          <span className="text-xs font-medium text-muted-foreground">Categoría</span>
        <SelectTrigger aria-label="Filtrar por categoría" className="h-8 w-[170px] text-xs"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Todas las categorías</SelectItem>
            {categorias.map((c) => <SelectItem key={c.code} value={c.code}>{c.label}</SelectItem>)}
          </SelectContent>
        </Select>}
        <Select value={estado} onValueChange={setEstado}>
          <span className="text-xs font-medium text-muted-foreground">Estado</span>
        <SelectTrigger aria-label="Filtrar por estado" className="h-8 w-[130px] text-xs"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="activos">Activos</SelectItem>
            <SelectItem value="inactivos">Inactivos</SelectItem>
            <SelectItem value="todos">Todos</SelectItem>
          </SelectContent>
        </Select>
        <button type="button" aria-pressed={soloBajoMinimo} onClick={() => setSoloBajoMinimo((v) => !v)} data-testid="inv-art-filtro-bajo-minimo"
          className={cn('h-8 rounded-full border px-3 text-xs font-medium transition-colors',
            soloBajoMinimo ? 'border-amber-300 bg-amber-50 text-amber-900' : 'bg-card text-muted-foreground hover:bg-muted hover:text-foreground')}>
          Bajo mínimo{query.data ? ` · ${nBajoMinimo}` : ''}
        </button>
        {hasFilters && (
          <Button variant="ghost" size="sm" className="h-8 gap-1.5 px-2 text-xs text-muted-foreground" onClick={clear}>
            <RotateCcw className="h-3 w-3" /> Quitar filtros
          </Button>
        )}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-6">
        <AvisoTotalParcial parcial={query.data?.partial_total} />
        <QueryState query={query}>
          {(datos) => { const d = soloBajoMinimo ? { ...datos, items: datos.items.filter(bajoMinimo) } : datos; const conCategoria = categorias.length > 0 && d.items.some((s) => s.category_code); return (d.items.length === 0 ? (hasFilters ? (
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
                    {conCategoria && <TableHead className="text-xs">Categoría</TableHead>}
                    <TableHead className="text-right text-xs">Disponible</TableHead>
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
                          <span className="block font-mono text-xs text-primary">{s.code}</span>
                          <span className="block text-[13px] font-medium text-foreground hover:text-primary">{s.name}</span>
                        </button>
                        {!s.active && <span className="mt-1 inline-block whitespace-nowrap rounded-full border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-xs font-medium text-slate-600">Inactivo</span>}
                      </TableCell>
                      {conCategoria && <TableCell className="text-[12px] text-foreground/80">{catMap[s.category_code]?.label || s.category_label || 'Sin categoría'}</TableCell>}
                      <TableCell className="text-right font-mono text-[12px] tabular-nums"><Disponible s={s} /></TableCell>
                      <TableCell className="text-[12px] text-foreground/80">
                        <span className="flex flex-wrap items-center gap-1.5">
                          {s.reorder_min ? `${fmtQty(s.reorder_min)} / ${fmtQty(s.reorder_max)} ${s.unit}` : 'Sin punto de reorden'}
                          {bajoMinimo(s) && (
                            <span data-testid="inv-art-bajo-minimo" data-tono={Number(s.available) > 0 ? 'naranja' : 'rojo'}
                              className={cn('whitespace-nowrap rounded-full border px-1.5 py-0.5 text-[12px] font-medium',
                                Number(s.available) > 0 ? 'border-amber-200 bg-amber-50 text-amber-800' : 'border-red-200 bg-red-50 text-red-700')}>
                              Bajo mínimo
                            </span>
                          )}
                        </span>
                      </TableCell>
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
              <p className="mt-3 text-xs text-muted-foreground" data-testid="inv-art-pie">Mostrando {d.items.length} de {datos.total ?? datos.items.length} artículos</p>
            </>
          )); }}
        </QueryState>
      </div>
    </div>
  );
};

export default Catalogo;
