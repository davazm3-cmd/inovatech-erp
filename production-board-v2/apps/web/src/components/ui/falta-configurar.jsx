import { Lock, Settings2 } from 'lucide-react';
import { cn } from '@/lib/utils';

// Estados de un indicador que no se puede calcular (auditoría de UX del 2026-12-05, A1/B4; ERP-GUIA-MODULOS «Falta configurar»).
// En lugar del número calculado sin su dato (0, −18, 900 %, «—»), el indicador dice qué falta en una línea:
//  · FaltaConfigurar: falta un ajuste del laboratorio. Con `onConfigurar` (quien puede abrir Configuración) lleva un botón
//    «Configurar» que abre la categoría donde se captura; sin él, «Pídelo a la administración».
//  · SinAcceso: a la persona le falta un permiso. No hay nada que configurar: «Requiere acceso a … · pídelo a la administración».
// `variante`: «franja» ocupa el ancho de la sección; «tarjeta» va dentro de una tarjeta de indicador, en lugar de la cifra.
export function FaltaConfigurar({ que, onConfigurar, variante = 'franja', testId = 'falta-configurar', className }) {
  const tarjeta = variante === 'tarjeta';
  return (
    <div role="status" data-testid={testId}
      className={cn('flex flex-wrap items-center gap-x-2 gap-y-1 text-amber-900',
        tarjeta ? 'mt-1.5 text-[12px]' : 'rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2 text-[13px]', className)}>
      <Settings2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>Falta configurar <strong className="font-semibold">{que}</strong></span>
      {onConfigurar ? (
        <button type="button" onClick={onConfigurar} data-testid={`${testId}-ir`}
          className="whitespace-nowrap font-semibold text-primary underline-offset-2 hover:underline">
          Configurar
        </button>
      ) : (
        <span className="whitespace-nowrap text-amber-800">· pídelo a la administración</span>
      )}
    </div>
  );
}

export function SinAcceso({ acceso, variante = 'franja', testId = 'sin-acceso', className }) {
  const tarjeta = variante === 'tarjeta';
  return (
    <div role="status" data-testid={testId}
      className={cn('flex flex-wrap items-center gap-x-2 gap-y-1 text-muted-foreground',
        tarjeta ? 'mt-1.5 text-[12px]' : 'rounded-lg border bg-muted/40 px-3.5 py-2 text-[13px]', className)}>
      <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>Requiere acceso a <strong className="font-semibold text-foreground">{acceso}</strong> · pídelo a la administración</span>
    </div>
  );
}

// Tarjeta de indicador (misma caja que las demás tarjetas de la fila) cuyo valor no se puede calcular.
const CajaIndicador = ({ label, children, testId }) => (
  <div className="flex flex-col rounded-xl border bg-card p-3.5 text-left" data-testid={testId}>
    <p className="text-[12px] font-medium text-muted-foreground">{label}</p>
    {children}
  </div>
);
export const TarjetaFaltaConfigurar = ({ label, que, onConfigurar, testId }) => (
  <CajaIndicador label={label} testId={testId}><FaltaConfigurar variante="tarjeta" que={que} onConfigurar={onConfigurar} testId={`${testId}-aviso`} /></CajaIndicador>
);
export const TarjetaSinAcceso = ({ label, acceso, testId }) => (
  <CajaIndicador label={label} testId={testId}><SinAcceso variante="tarjeta" acceso={acceso} testId={`${testId}-aviso`} /></CajaIndicador>
);
