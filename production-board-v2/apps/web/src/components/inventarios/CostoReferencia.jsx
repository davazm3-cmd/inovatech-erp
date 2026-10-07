import { useEffect, useMemo, useState } from 'react';
import { Coins, Loader2, Pencil, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { AvisoDatosLaboratorio } from '@/components/shared/AvisoDatosLaboratorio';
import { cn } from '@/lib/utils';
import { fmtMoney, isQty } from './meta';
import { CampoTexto, QueryState, Vacio } from './ui';
import { useInvCommand, useInvQuery, usePermisos } from './useInventario';

// AUD-35 (David, 2026-10-07): quien tiene el permiso de costos («Pagos y costos») captura el costo de referencia de un artículo,
// solo ese dato (POST /inventario/articulos/:id/costo-referencia), desde el catálogo, el detalle del artículo o Compras. Editar el
// resto del artículo sigue con «Configurar inventario». AUD-36: una referencia vacía o en cero es «sin referencia»: el lote que
// entra sin costo de compra queda «sin costo» y no suma al valor del inventario (nunca vale $0).
const limpio = (v) => (v === null || v === undefined ? '' : String(v).includes('.') ? String(v).replace(/0+$/, '').replace(/\.$/, '') : String(v));
export const sinReferencia = (v) => v === null || v === undefined || !/[1-9]/.test(String(v));

// Texto del costo de referencia para quien lo ve: el monto o «sin referencia» (también en cero).
export const textoReferencia = (v) => (sinReferencia(v) ? `Sin referencia${v !== null && v !== undefined ? ' (en cero)' : ''}` : fmtMoney(v));

// Diálogo del costo de referencia. `articulo`: {id, code, name, unit, reference_cost, revision} (revisión del perfil).
export function CostoReferenciaDialog({ articulo, onOpenChange, onGuardado }) {
  const open = !!articulo;
  const [costo, setCosto] = useState('');
  const { run, busy } = useInvCommand();
  useEffect(() => { if (open) setCosto(limpio(articulo.reference_cost)); }, [open, articulo]);
  const texto = costo.trim();
  const valido = texto === '' || isQty(texto, { positive: false });
  const igual = texto === limpio(articulo?.reference_cost);
  const guardar = async () => {
    const r = await run(`/inventario/articulos/${articulo.id}/costo-referencia`, { expected_revision: articulo.revision ?? '0', reference_cost: texto === '' ? null : texto },
      { success: (x) => (texto === '' || !/[1-9]/.test(texto) ? `${x.sku_code}: sin costo de referencia` : `${x.sku_code}: costo de referencia ${fmtMoney(texto)}`) });
    if (r) { onOpenChange(false); onGuardado && onGuardado(r); }
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md" data-testid="inv-costo-ref-dialogo">
        <DialogHeader>
          <DialogTitle className="text-base">Costo de referencia · {articulo?.code}</DialogTitle>
          <DialogDescription className="text-xs">{articulo?.name}. Solo cambia este dato del artículo; lo demás lo edita quien configura el inventario.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-2">
          <CampoTexto label={`Costo de referencia (MXN por ${articulo?.unit ?? 'unidad'})`} value={costo} onChange={setCosto} placeholder="0.00"
            data-testid="inv-costo-ref-valor"
            hint="Lo toman la carga inicial de una línea sin costo y la valuación de un lote sin costo de compra. Vacío o en cero: sin referencia, y esos lotes quedan «sin costo» (no suman al valor; nunca valen $0)." />
          {!valido && <p className="text-[11px] text-red-600">Un número mayor o igual a cero, con punto decimal y hasta 4 decimales.</p>}
        </div>
        <DialogFooter>
          <Button variant="outline" size="sm" onClick={() => onOpenChange(false)}>Cancelar</Button>
          <Button size="sm" disabled={!valido || igual || busy} onClick={guardar} data-testid="inv-costo-ref-guardar">
            {busy && <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />} Guardar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// Botón «Cambiar» del costo de referencia (solo con el permiso de costos; el servidor lo vuelve a exigir).
export function CambiarCostoReferencia({ articulo, onGuardado, className }) {
  const permisos = usePermisos();
  const [abrir, setAbrir] = useState(false);
  if (!permisos.costos) return null;
  return (
    <>
      <Button type="button" variant="ghost" size="sm" className={cn('h-6 gap-1 px-1.5 text-[10px] text-primary', className)}
        onClick={(e) => { e.stopPropagation(); setAbrir(true); }} data-testid="inv-costo-ref-cambiar">
        <Pencil className="h-3 w-3" /> Cambiar
      </Button>
      <CostoReferenciaDialog articulo={abrir ? articulo : null} onOpenChange={(o) => !o && setAbrir(false)} onGuardado={onGuardado} />
    </>
  );
}

// Compras › Costos de referencia: la lista de artículos con su costo de referencia, para «Pagos y costos», que entra a Compras sin
// leer el resto del inventario (las opciones de Compras traen la referencia y la revisión del perfil solo con el permiso de costos).
export default function CostosReferencia() {
  const query = useInvQuery('/inventario/compras/catalogos');
  const [buscar, setBuscar] = useState('');
  const [editar, setEditar] = useState(null);
  const [soloSin, setSoloSin] = useState(false);
  const t = buscar.trim().toLowerCase();
  const articulos = useMemo(() => (query.data?.articulos ?? [])
    .filter((a) => a.active && (!t || `${a.code} ${a.name}`.toLowerCase().includes(t)) && (!soloSin || sinReferencia(a.reference_cost))), [query.data, t, soloSin]);
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b bg-card px-4 py-2.5 sm:px-5">
        <div className="relative min-w-[180px] flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input value={buscar} onChange={(e) => setBuscar(e.target.value)} placeholder="Buscar código o artículo…" className="h-8 pl-8 text-xs" aria-label="Buscar artículo" />
        </div>
        <label className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
          <input type="checkbox" className="h-3.5 w-3.5 accent-primary" checked={soloSin} onChange={(e) => setSoloSin(e.target.checked)} data-testid="inv-costo-ref-solo-sin" />
          Solo sin referencia
        </label>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-5">
        <AvisoDatosLaboratorio testId="aviso-datos-costo-referencia" className="mb-3"
          mientras="la carga inicial deja «sin costo» las líneas que no traen costo y los lotes sin costo de compra no suman al valor del inventario.">
          El costo de referencia de cada artículo (lo que cuesta por unidad de existencia, en MXN) lo da el laboratorio.
        </AvisoDatosLaboratorio>
        <QueryState query={query} restrictedTitle="Acceso restringido" restrictedText="El costo de referencia lo captura quien tiene el permiso de costos («Pagos y costos»).">
          {(d) => (!d.costs_visible ? (
            <Vacio icon={Coins} title="Sin permiso de costos" description="El costo de referencia lo ve y lo captura quien tiene «Pagos y costos»." />
          ) : articulos.length === 0 ? (
            <Vacio icon={Coins} title="Ningún artículo coincide" description="Ajusta la búsqueda o quita el filtro." />
          ) : (
            <div className="overflow-x-auto rounded-lg border">
              <table className="w-full text-xs" data-testid="inv-costo-ref-tabla">
                <thead className="bg-muted/40 text-[10px] uppercase tracking-wide text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2 text-left font-medium">Artículo</th>
                    <th className="px-3 py-2 text-left font-medium">Unidad</th>
                    <th className="px-3 py-2 text-right font-medium">Costo de referencia</th>
                    <th className="px-3 py-2" />
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {articulos.map((a) => (
                    <tr key={a.id} data-testid="inv-costo-ref-fila" data-codigo={a.code}>
                      <td className="px-3 py-2"><p className="font-medium text-foreground">{a.name}</p><p className="font-mono text-[10px] text-muted-foreground">{a.code}</p></td>
                      <td className="px-3 py-2 text-foreground/80">{a.unit}</td>
                      <td className={cn('px-3 py-2 text-right font-mono tabular-nums', sinReferencia(a.reference_cost) ? 'text-amber-700' : 'text-foreground')}
                        data-testid="inv-costo-ref-monto">{textoReferencia(a.reference_cost)}</td>
                      <td className="px-3 py-2 text-right">
                        <Button size="sm" variant="outline" className="h-6 gap-1 px-2 text-[10px]" data-testid="inv-costo-ref-cambiar"
                          onClick={() => setEditar({ id: a.id, code: a.code, name: a.name, unit: a.unit, reference_cost: a.reference_cost, revision: a.profile_revision })}>
                          <Pencil className="h-3 w-3" /> Cambiar
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
        </QueryState>
      </div>
      <CostoReferenciaDialog articulo={editar} onOpenChange={(o) => !o && setEditar(null)} />
    </div>
  );
}
