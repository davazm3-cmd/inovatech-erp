import { useEffect, useState } from 'react';
import { Loader2, Save } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle,
} from '@/components/ui/sheet';
import { CampoSelect, CampoTexto, CampoNota, NoDisponible } from './ui';
import { Faltan } from '@/components/ui/campo';
import { Checkbox } from '@/components/ui/checkbox';
import { useInvCommand, useInvQuery, usePermisos } from './useInventario';
import { PHOTO_KEYS } from './shared';
import { QUANTITY_RE } from './meta';

const limpio = (v) => (v === null || v === undefined ? '' : String(v).includes('.') ? String(v).replace(/0+$/, '').replace(/\.$/, '') : String(v));
const opcional = (v) => (v.trim() ? v.trim() : null);

// Alta y edición de artículo (SKU + perfil). La unidad de existencia se elige al crear y no cambia (movimientos y recetas
// la fijan). El costo de referencia solo lo ve y edita quien tiene inventario.costos. AUD-36: vacío o en cero es «sin
// referencia» (el lote queda «sin costo», nunca en $0); el campo lo dice igual que el diálogo de Costos de referencia.
export default function ArticuloForm({ open, onOpenChange, articulo = null, onSaved }) {
  const permisos = usePermisos();
  const catalogos = useInvQuery(open ? '/inventario/catalogos' : null);
  const cat = catalogos.data;
  const { run, busy } = useInvCommand();
  const nuevo = !articulo;
  const [f, setF] = useState({});
  useEffect(() => {
    if (!open) return;
    setF({
      code: articulo?.code ?? '', name: articulo?.name ?? '', unit: articulo?.unit ?? '', category_code: articulo?.category_code ?? '',
      presentation: articulo?.presentation ?? '', storage: articulo?.storage ?? '', purchase_unit: articulo?.purchase_unit ?? '',
      purchase_factor: limpio(articulo?.purchase_factor), reference_cost: limpio(articulo?.reference_cost), default_supplier_id: articulo?.default_supplier_id ?? '',
      yield_per_unit: limpio(articulo?.yield_per_unit), yield_label: articulo?.yield_label ?? '', photo_key: articulo?.photo_key ?? '', notes: articulo?.notes ?? '', whole_units: articulo?.whole_units === true,
    });
  }, [open, articulo]);
  const set = (k) => (v) => setF((x) => ({ ...x, [k]: v }));
  const num = (v) => !v.trim() || QUANTITY_RE.test(v.trim());
  const coherente = (!!f.purchase_unit?.trim() === !!f.purchase_factor?.trim()) && (!!f.yield_per_unit?.trim() === !!f.yield_label?.trim());
  const valido = f.name?.trim() && (!nuevo || (f.code?.trim() && f.unit)) && num(f.purchase_factor ?? '') && num(f.yield_per_unit ?? '') && num(f.reference_cost ?? '') && coherente;
  // H-51: el motivo de cada número inválido va junto a su campo y lo que falta, junto al botón apagado.
  const FORMATO = 'Escribe un número con punto decimal (hasta 4 decimales, sin separadores de miles).';
  const errNum = (k) => (f[k]?.trim() && !num(f[k]) ? FORMATO : null);
  const falta = [nuevo && !f.code?.trim() && 'el código', !f.name?.trim() && 'el nombre', nuevo && !f.unit && 'la unidad de existencia',
    (errNum('purchase_factor') || errNum('yield_per_unit') || errNum('reference_cost')) && 'corregir los números marcados',
    !coherente && 'capturar juntos la unidad de compra y su factor, y el rendimiento y su etiqueta'];

  const guardar = async () => {
    const perfil = {
      category_code: f.category_code || null, presentation: opcional(f.presentation), storage: opcional(f.storage),
      purchase_unit: opcional(f.purchase_unit), purchase_factor: opcional(f.purchase_factor), default_supplier_id: f.default_supplier_id || null,
      yield_per_unit: opcional(f.yield_per_unit), yield_label: opcional(f.yield_label), photo_key: f.photo_key || null, notes: opcional(f.notes), whole_units: f.whole_units === true,
      ...(permisos.costos ? { reference_cost: opcional(f.reference_cost) } : {}),
    };
    const r = nuevo
      ? await run('/inventario/articulos', { code: f.code.trim(), name: f.name.trim(), unit: f.unit, ...perfil }, { success: (x) => `Artículo ${x.sku_code} creado` })
      : await run(`/inventario/articulos/${articulo.id}`, { expected_revision: articulo.profile_revision ?? articulo.revision ?? '0', name: f.name.trim(), ...perfil },
        { success: (x) => `Artículo ${x.sku_code} actualizado` });
    if (r) { onOpenChange(false); onSaved && onSaved(r); }
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-md">
        <SheetHeader>
          <SheetTitle className="text-base">{nuevo ? 'Nuevo artículo' : `Editar ${articulo.code}`}</SheetTitle>
          <SheetDescription className="text-xs">
            {nuevo ? 'La unidad de existencia se fija al crear el artículo; las compras pueden usar otra presentación con su factor.' : 'Los cambios quedan en la auditoría con la revisión del perfil.'}
          </SheetDescription>
        </SheetHeader>
        <div className="grid gap-3 px-4 py-4">
          {nuevo && <CampoTexto label="Código" required value={f.code} onChange={set('code')} placeholder="SKU-…" data-testid="inv-art-codigo" />}
          <CampoTexto label="Nombre" required value={f.name} onChange={set('name')} data-testid="inv-art-nombre" />
          {nuevo ? (
            <CampoSelect label="Unidad de existencia" required value={f.unit} onChange={set('unit')} testId="inv-art-unidad"
              options={(cat?.unidades ?? []).filter((u) => u.active).map((u) => ({ value: u.code, label: `${u.label} (${u.code})` }))} />
          ) : (
            <NoDisponible>Unidad de existencia: <b>{articulo.unit}</b> (no cambia una vez creado el artículo).</NoDisponible>
          )}
          <CampoSelect label="Categoría" value={f.category_code} onChange={set('category_code')} ninguno="Sin categoría"
            options={(cat?.categorias ?? []).filter((c) => c.active || c.code === f.category_code).map((c) => ({ value: c.code, label: c.label }))} />
          <div className="grid grid-cols-2 gap-3">
            <CampoTexto label="Presentación" value={f.presentation} onChange={set('presentation')} placeholder="Caja x 5 discos" />
            <CampoTexto label="Almacenamiento" value={f.storage} onChange={set('storage')} placeholder="Seco · ambiente" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <CampoTexto label="Unidad de compra" value={f.purchase_unit} onChange={set('purchase_unit')} placeholder="caja" />
            <CampoTexto label="Factor a unidad de existencia" value={f.purchase_factor} onChange={set('purchase_factor')} placeholder="5" hint="Unidades de existencia por unidad de compra" error={errNum('purchase_factor')} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <CampoTexto label="Rendimiento por unidad" value={f.yield_per_unit} onChange={set('yield_per_unit')} placeholder="8" hint="Piezas por unidad física (unidades abiertas)" error={errNum('yield_per_unit')} />
            <CampoTexto label="Etiqueta del rendimiento" value={f.yield_label} onChange={set('yield_label')} placeholder="restauraciones" />
          </div>
          {!coherente && <p className="text-xs text-amber-700">Unidad de compra y factor, así como rendimiento y su etiqueta, se capturan juntos.</p>}
          {permisos.costos ? (
            <CampoTexto label="Costo de referencia (MXN por unidad de existencia)" value={f.reference_cost} onChange={set('reference_cost')} placeholder="0.00" error={errNum('reference_cost')}
              hint="Base del método estándar y respaldo cuando una entrada no trae costo de compra. Vacío o en cero: sin referencia, y esos lotes quedan «sin costo» (no suman al valor; nunca valen $0)." />
          ) : (
            <NoDisponible>El costo de referencia solo lo ve quien tiene «Pagos y costos».</NoDisponible>
          )}
          <CampoSelect label="Proveedor habitual" value={f.default_supplier_id} onChange={set('default_supplier_id')} ninguno="Sin proveedor habitual"
            options={(cat?.proveedores ?? []).filter((p) => p.active || p.id === f.default_supplier_id).map((p) => ({ value: p.id, label: p.name }))} />
          <label className="flex items-start gap-2 text-sm">
            <Checkbox checked={f.whole_units === true} onCheckedChange={(on) => setF((x) => ({ ...x, whole_units: on === true }))} data-testid="inv-art-pieza-entera" className="mt-0.5" />
            <span>
              <span className="font-medium">Pieza entera</span>
              <span className="block text-xs text-muted-foreground">No se mueven fracciones; para usar parte de una pieza, ábrela en Unidades abiertas.</span>
            </span>
          </label>
          <CampoSelect label="Ícono" value={f.photo_key} onChange={set('photo_key')} ninguno="Genérico" options={PHOTO_KEYS.map((k) => ({ value: k, label: k }))} />
          <CampoNota label="Notas" value={f.notes} onChange={set('notes')} />
        </div>
        <SheetFooter className="flex-col gap-2 px-4 pb-6 sm:flex-col sm:space-x-0">
          {!valido && !busy && <Faltan lista={falta} />}
          <Button className="gap-1.5" disabled={!valido || busy} onClick={guardar} data-testid="inv-art-guardar">
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />} {nuevo ? 'Crear artículo' : 'Guardar cambios'}
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
