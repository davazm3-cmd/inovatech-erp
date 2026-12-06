import { useEffect, useState } from 'react';
import { Search, RotateCcw, Building2, Plus, Pencil, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle,
} from '@/components/ui/sheet';
import { cn } from '@/lib/utils';
import { AvisoDatosLaboratorio } from '@/components/shared/AvisoDatosLaboratorio';
import { toneBadge } from './shared';
import { QueryState, Vacio, CampoSelect, CampoTexto, CampoNota } from './ui';
import { useDebounced, useInvCommand, useInvQuery, usePermisos } from './useInventario';

const RATING_BADGE = {
  A: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  B: 'border-amber-200 bg-amber-50 text-amber-700',
  C: 'border-slate-200 bg-slate-50 text-slate-600',
};
const vacio = { code: '', name: '', category_code: '', contact_name: '', email: '', phone: '', lead_time_days: '', rating: '', notes: '', active: true };

// Alta/edición de proveedor. El código es inmutable; desactivar conserva el historial (OC y recepciones).
function ProveedorSheet({ proveedor, onOpenChange }) {
  const open = !!proveedor;
  const nuevo = proveedor && !proveedor.id;
  const catalogos = useInvQuery(open ? '/inventario/catalogos' : null);
  const [f, setF] = useState(vacio);
  const { run, busy } = useInvCommand();
  useEffect(() => {
    if (!proveedor) return;
    setF(proveedor.id ? {
      code: proveedor.code, name: proveedor.name, category_code: proveedor.category_code ?? '', contact_name: proveedor.contact_name ?? '', email: proveedor.email ?? '',
      phone: proveedor.phone ?? '', lead_time_days: proveedor.lead_time_days === null ? '' : String(proveedor.lead_time_days), rating: proveedor.rating ?? '', notes: proveedor.notes ?? '',
      active: proveedor.active,
    } : vacio);
  }, [proveedor]);
  const set = (k) => (v) => setF((x) => ({ ...x, [k]: v }));
  const plazoOk = f.lead_time_days === '' || /^\d{1,3}$/.test(f.lead_time_days);
  const valido = f.name.trim() && (!nuevo || /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(f.code.trim())) && plazoOk;
  const guardar = async () => {
    const datos = {
      name: f.name.trim(), category_code: f.category_code || null, contact_name: f.contact_name.trim() || null, email: f.email.trim() || null,
      phone: f.phone.trim() || null, lead_time_days: f.lead_time_days === '' ? null : Number(f.lead_time_days), rating: f.rating || null, notes: f.notes.trim() || null, active: f.active,
    };
    const r = nuevo
      ? await run('/inventario/proveedores', { code: f.code.trim(), ...datos }, { success: (x) => `Proveedor ${x.supplier_code} creado` })
      : await run(`/inventario/proveedores/${proveedor.id}`, { expected_revision: proveedor.revision, ...datos }, { success: (x) => `Proveedor ${x.supplier_code} actualizado` });
    if (r) onOpenChange(false);
  };
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-md">
        <SheetHeader>
          <SheetTitle className="text-base">{nuevo ? 'Nuevo proveedor' : `Proveedor ${proveedor?.code}`}</SheetTitle>
          <SheetDescription className="text-xs">Datos de contacto internos del laboratorio. Enviar pedidos por correo no está disponible en este entorno.</SheetDescription>
        </SheetHeader>
        <div className="grid gap-3 px-4 py-4">
          {nuevo && <CampoTexto label="Código" value={f.code} onChange={set('code')} placeholder="PRV-E" data-testid="inv-prov-codigo" hint="Letras, números, punto, guion; no se puede cambiar después." />}
          <CampoTexto label="Nombre" value={f.name} onChange={set('name')} placeholder="Razón social o nombre comercial" data-testid="inv-prov-nombre" />
          <CampoSelect label="Categoría" value={f.category_code} onChange={set('category_code')} ninguno="Sin categoría"
            options={(catalogos.data?.categorias ?? []).filter((c) => c.active).map((c) => ({ value: c.code, label: c.label }))} />
          <div className="grid grid-cols-2 gap-3">
            <CampoTexto label="Contacto" value={f.contact_name} onChange={set('contact_name')} />
            <CampoTexto label="Teléfono" value={f.phone} onChange={set('phone')} />
          </div>
          <CampoTexto label="Correo" value={f.email} onChange={set('email')} placeholder="ventas@proveedor.example" />
          <div className="grid grid-cols-2 gap-3">
            <CampoTexto label="Plazo de entrega (días)" value={f.lead_time_days} onChange={set('lead_time_days')} placeholder="7" />
            <CampoSelect label="Calificación" value={f.rating} onChange={set('rating')} ninguno="Sin calificar" options={['A', 'B', 'C'].map((r) => ({ value: r, label: r }))} />
          </div>
          <CampoNota label="Notas" value={f.notes} onChange={set('notes')} />
          <label className="flex items-center gap-2 text-xs"><Switch checked={f.active} onCheckedChange={set('active')} /> Activo</label>
        </div>
        <SheetFooter className="px-4 pb-6">
          <Button className="gap-1.5" disabled={!valido || busy} onClick={guardar} data-testid="inv-prov-guardar">
            {busy && <Loader2 className="h-4 w-4 animate-spin" />} Guardar
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}

const Proveedores = () => {
  const permisos = usePermisos();
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('all');
  const [active, setActive] = useState('todos');
  const [editar, setEditar] = useState(null);
  const q = useDebounced(search.trim());
  const params = new URLSearchParams({ estado: active });
  if (q) params.set('q', q);
  if (category !== 'all') params.set('categoria', category);
  const query = useInvQuery(`/inventario/proveedores?${params}`);
  const catalogos = useInvQuery('/inventario/catalogos');
  const hasFilters = search.trim() !== '' || category !== 'all' || active !== 'todos';
  const clear = () => { setSearch(''); setCategory('all'); setActive('todos'); };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b bg-card px-4 py-2.5 sm:px-5">
        <div className="relative min-w-[180px] flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar proveedor o contacto…" className="h-8 pl-8 text-xs" />
        </div>
        {(catalogos.data?.categorias ?? []).length > 0 && <Select value={category} onValueChange={setCategory}>
          <SelectTrigger aria-label="Filtrar por categoría" className="h-8 w-[170px] text-xs"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Todas las categorías</SelectItem>
            {(catalogos.data?.categorias ?? []).map((c) => <SelectItem key={c.code} value={c.code}>{c.label}</SelectItem>)}
          </SelectContent>
        </Select>}
        <Select value={active} onValueChange={setActive}>
          <SelectTrigger aria-label="Filtrar por estado" className="h-8 w-[140px] text-xs"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="todos">Todos</SelectItem>
            <SelectItem value="activos">Activos</SelectItem>
            <SelectItem value="inactivos">Inactivos</SelectItem>
          </SelectContent>
        </Select>
        {hasFilters && (
          <Button variant="ghost" size="sm" className="h-8 gap-1.5 px-2 text-xs text-muted-foreground" onClick={clear}><RotateCcw className="h-3 w-3" /> Quitar filtros</Button>
        )}
        {permisos.proveedores && (
          <Button size="sm" className="h-8 gap-1.5" onClick={() => setEditar({})} data-testid="inv-prov-nuevo"><Plus className="h-3.5 w-3.5" /> Nuevo proveedor</Button>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-2 border-b bg-muted/20 px-4 py-2 sm:px-5">
        <Building2 className="h-3.5 w-3.5 text-muted-foreground" />
        <p className="text-[11px] text-muted-foreground">Directorio de proveedores. Los costos se gestionan en Compras y no se exponen a perfiles sin permiso.</p>
      </div>

      <div className="min-h-0 flex-1 overflow-auto">
        <QueryState query={query}>
          {(d) => { const conCategoria = d.items.some((p) => p.category_label); return (d.items.length === 0 ? (
            <div>
              {/* H-48 (AUD-19): el directorio vacío de una instalación nueva dice que los proveedores los da el laboratorio. */}
              {!hasFilters && (
                <AvisoDatosLaboratorio className="mx-4 mt-4 sm:mx-5" testId="aviso-datos-proveedores"
                  mientras="no se pueden pedir cotizaciones ni emitir órdenes de compra.">
                  Los proveedores del laboratorio (razón comercial, contacto, categoría y días de crédito) los da el laboratorio.
                </AvisoDatosLaboratorio>
              )}
              <Vacio icon={Building2} title={hasFilters ? 'Ningún proveedor coincide con los filtros' : 'Sin proveedores'}
                description="Registra proveedores para cotizar y emitir órdenes de compra."
                action={hasFilters ? <Button variant="outline" size="sm" className="mt-4 gap-1.5 bg-card" onClick={clear}><RotateCcw className="h-3.5 w-3.5" /> Quitar filtros</Button> : null} />
            </div>
          ) : (
            <Table>
              <TableHeader className="sticky top-0 bg-card">
                <TableRow>
                  <TableHead className="text-xs">Código</TableHead>
                  <TableHead className="text-xs">Proveedor</TableHead>
                  {conCategoria && <TableHead className="text-xs">Categoría</TableHead>}
                  <TableHead className="text-xs">Contacto</TableHead>
                  <TableHead className="text-xs">Plazo</TableHead>
                  <TableHead className="text-xs">Calificación</TableHead>
                  <TableHead className="text-right text-xs">Artículos · OC abiertas</TableHead>
                  <TableHead className="text-xs">Estado</TableHead>
                  {permisos.proveedores && <TableHead className="w-10" />}
                </TableRow>
              </TableHeader>
              <TableBody>
                {d.items.map((p) => (
                  <TableRow key={p.id} data-testid="inv-prov-fila">
                    <TableCell className="font-mono text-[11px] text-muted-foreground">{p.code}</TableCell>
                    <TableCell className="text-[12px] font-medium text-foreground">{p.name}</TableCell>
                    {conCategoria && <TableCell className="text-[11px] text-foreground/80">{p.category_label ?? '—'}</TableCell>}
                    <TableCell className="text-[11px] text-muted-foreground">
                      {p.contact_name ?? '—'}
                      {(p.email || p.phone) && <div className="font-mono text-[10px]">{[p.email, p.phone].filter(Boolean).join(' · ')}</div>}
                    </TableCell>
                    <TableCell className="text-[11px] text-foreground/80">{p.lead_time_days === null ? '—' : `${p.lead_time_days} día(s)`}</TableCell>
                    <TableCell>{p.rating ? <span className={cn('rounded-full border px-1.5 py-0.5 text-[10px] font-semibold', RATING_BADGE[p.rating])}>{p.rating}</span> : '—'}</TableCell>
                    <TableCell className="text-right font-mono text-[11px] tabular-nums">{p.skus} · {p.open_orders}</TableCell>
                    <TableCell>
                      <span className={cn('rounded-full border px-1.5 py-0.5 text-[10px] font-medium', p.active ? toneBadge('emerald') : toneBadge('slate'))}>{p.active ? 'Activo' : 'Inactivo'}</span>
                    </TableCell>
                    {permisos.proveedores && (
                      <TableCell><Button variant="ghost" size="sm" className="h-7 px-2" title="Editar" onClick={() => setEditar(p)}><Pencil className="h-3 w-3" /></Button></TableCell>
                    )}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )); }}
        </QueryState>
      </div>

      <div className="shrink-0 border-t bg-card px-4 py-2 sm:px-5">
        <p className="text-[11px] text-muted-foreground">{query.data?.items?.length ?? 0} proveedor(es)</p>
      </div>
      <ProveedorSheet proveedor={editar} onOpenChange={(o) => !o && setEditar(null)} />
    </div>
  );
};

export default Proveedores;
