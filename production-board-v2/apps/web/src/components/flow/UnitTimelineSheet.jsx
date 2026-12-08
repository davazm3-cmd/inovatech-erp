import { Stethoscope } from 'lucide-react';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { PiePanel, BotonDetalleCompleto } from '@/components/ui/pie-panel';
import { SpecialtyBadge } from '@/components/shared/SpecialtyBadge';
import { SlaChip } from './shared';
import {
  useDatosUnidad, SeccionDondeVa, SeccionContenido, SeccionTiempos, SeccionMateriales, SeccionRegresos, SeccionLineaTiempo, AccionesUnidad,
} from './DetalleUnidad';

// Panel amplio de la Unidad de Producción (SPEC-PRODUCCION RP-14; absorbe Detalle de partida, D-P6): dónde va, lo que pide la orden
// para la estación, tiempos, materiales, regresos y retrabajos y la línea de tiempo, con las acciones de la tarjeta. Paneles Fase 5
// (David, 2026-12-05): panel amplio con el tablero a la izquierda y «Detalle completo» que abre la página de la UP (PaginaUnidad).
// Las secciones y las acciones viven en DetalleUnidad.jsx y son las mismas que las de la página.
// `onOpenOrder(unit)`: abre la orden de la unidad (D-P6); sin él, el folio se muestra sin enlace. Las acciones cierran el panel
// y llaman a los mismos manejadores que la tarjeta. `onDetalleCompleto(unit)`: abre la página de la UP.
const UnitTimelineSheet = ({ unit, open, onOpenChange, onOpenOrder, onDetalleCompleto, onComplete, onStart, onReturn, onMove, onDeliver, onInspect, onOpenInventarios }) => {
  // Los datos se vuelven a leer cada vez que se abre.
  const datos = useDatosUnidad(unit, open);
  if (!unit) return null;

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" tamano="amplio" className="flex flex-col gap-0 p-0" data-testid="up-panel">
        <SheetHeader className="border-b px-5 py-4 text-left">
          <div className="flex items-start justify-between gap-3 pr-8">
            <SheetTitle className="flex flex-wrap items-center gap-2 font-mono text-base font-bold">
              {unit.id}
              <SpecialtyBadge category={unit.category} />
              <SlaChip sla={unit.sla} />
            </SheetTitle>
            {onDetalleCompleto && <BotonDetalleCompleto onClick={() => onDetalleCompleto(unit)} testId="detalle-completo" />}
          </div>
          <p className="mt-1 text-[15px] font-semibold leading-snug">{unit.tipo}{unit.detalle ? <span className="font-normal text-muted-foreground"> · {unit.detalle}</span> : null}</p>
          <SheetDescription className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-[12.5px]">
            <span className="text-foreground/80">{unit.paciente}</span>
            <span aria-hidden="true">·</span>
            <span className="inline-flex items-center gap-1"><Stethoscope className="h-3 w-3" /> {unit.dentista}</span>
            <span aria-hidden="true">·</span>
            {onOpenOrder && unit.orderId ? (
              <button type="button" onClick={() => onOpenOrder(unit)} data-testid="abrir-orden-desde-unidad" className="font-medium text-primary underline-offset-2 hover:underline">
                Orden <span className="font-mono">{unit.orderCode}</span> ›
              </button>
            ) : <span>Orden <span className="font-mono">{unit.orderCode}</span></span>}
          </SheetDescription>
          <button type="button" className="mt-2 self-start text-xs font-medium text-primary underline" onClick={datos.recargar}>
            Actualizar contenido y eventos
          </button>
        </SheetHeader>

        <div className="min-h-0 flex-1 overflow-y-auto">
          <SeccionDondeVa unit={unit} datos={datos} />
          <SeccionContenido datos={datos} />
          <SeccionTiempos unit={unit} datos={datos} />
          <SeccionMateriales unit={unit} datos={datos} onOpenInventarios={onOpenInventarios} />
          <SeccionRegresos datos={datos} />
          <SeccionLineaTiempo datos={datos} />
        </div>

        {!unit.pendiente && !unit.delivered && (
          <PiePanel className="justify-start px-5" data-testid="up-panel-pie">
            <AccionesUnidad unit={unit} onComplete={onComplete} onStart={onStart} onReturn={onReturn} onMove={onMove} onDeliver={onDeliver}
              onInspect={onInspect} antes={() => onOpenChange?.(false)} testIdPrefijo="up-panel" />
          </PiePanel>
        )}
      </SheetContent>
    </Sheet>
  );
};

export default UnitTimelineSheet;
