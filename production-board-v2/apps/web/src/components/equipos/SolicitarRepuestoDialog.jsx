import { useEffect, useMemo, useState } from 'react';
import { Loader2, Send } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { CampoNota, CampoSelect, CampoTexto } from '@/components/inventarios/ui';
import { useInvCommand, useInvQuery } from '@/components/inventarios/useInventario';
import { isQty } from '@/components/inventarios/meta';
import { Faltan } from '@/components/ui/campo';

// «Solicitar repuesto» desde la ficha del equipo: crea una solicitud de compra en Inventarios (artículo, almacén destino
// y cantidad) con el equipo en el motivo. Cotización, orden de compra y recepción siguen en Inventarios · Compras; el
// servidor vuelve a autorizar (`inventario.comprar`).
// `detalleInicial` (opcional): texto con que se abre el detalle; Inventarios › Equipos y mantenimiento lo llena con la orden y la
// refacción registrada (H-103).
export default function SolicitarRepuestoDialog({ open, onOpenChange, equipo, detalleInicial = '' }) {
  const catalogos = useInvQuery(open ? '/inventario/catalogos' : null);
  const cat = catalogos.data;
  const [sku, setSku] = useState('');
  const [almacen, setAlmacen] = useState('');
  const [cantidad, setCantidad] = useState('1');
  const [nota, setNota] = useState('');
  const { run, busy } = useInvCommand();

  useEffect(() => {
    if (open) { setSku(''); setCantidad('1'); setNota(detalleInicial); }
  }, [open, detalleInicial]);
  useEffect(() => { if (cat && !almacen) setAlmacen(cat.default_warehouse_id ?? ''); }, [cat, almacen]);

  const articulos = useMemo(() => (cat?.articulos ?? []).filter((a) => a.active), [cat]);
  const listo = Boolean(sku && almacen && isQty(cantidad));

  const enviar = async () => {
    const motivo = `Repuesto para equipo ${equipo.code} · ${equipo.name}${nota.trim() ? ` — ${nota.trim()}` : ''}`.slice(0, 500);
    const r = await run('/inventario/compras/solicitudes', { sku_id: sku, warehouse_id: almacen, quantity: cantidad.trim(), reason: motivo },
      { success: (x) => `Solicitud ${x.folio} creada en Inventarios · Compras` });
    if (r) onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base"><Send className="h-4 w-4 text-primary" /> Solicitar repuesto</DialogTitle>
          <DialogDescription className="text-xs">
            {equipo.code} · {equipo.name}. Se crea una solicitud de compra en Inventarios; la cotización, la orden de compra y la
            recepción se gestionan en Inventarios · Compras.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <CampoSelect label="Artículo (repuesto)" required value={sku} onChange={setSku} testId="equipo-repuesto-articulo"
            placeholder={catalogos.loading ? 'Cargando artículos…' : 'Selecciona el artículo…'}
            options={articulos.map((a) => ({ value: a.id, label: `${a.code} · ${a.name}` }))} />
          <CampoSelect label="Almacén destino" required value={almacen} onChange={setAlmacen}
            options={(cat?.almacenes ?? []).filter((w) => w.active).map((w) => ({ value: w.id, label: w.name }))} />
          <CampoTexto label="Cantidad" required value={cantidad} onChange={setCantidad} data-testid="equipo-repuesto-cantidad"
            error={cantidad.trim() && !isQty(cantidad) ? 'Escribe una cantidad mayor que cero con punto decimal (hasta 4 decimales).' : null} />
          <CampoNota value={nota} onChange={setNota} placeholder="Detalle (pieza, falla, orden de mantenimiento)…" />
          {catalogos.error && <p className="text-xs text-destructive">No se pudo leer el catálogo de Inventarios.</p>}
        </div>
        {!listo && <Faltan lista={[!sku && 'el artículo', !almacen && 'el almacén destino', !cantidad.trim() ? 'la cantidad' : !isQty(cantidad) && 'una cantidad válida']} />}
        <DialogFooter className="gap-2 sm:gap-2">
          <Button variant="ghost" onClick={() => onOpenChange(false)}>Cancelar</Button>
          <Button className="gap-1.5" disabled={!listo || busy} onClick={enviar} data-testid="equipo-repuesto-enviar">
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />} Crear solicitud
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
