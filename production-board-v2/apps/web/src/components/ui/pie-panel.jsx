import { Maximize2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from './button';

// Pie de botones de un panel: si no caben en una fila, pasan a la siguiente; ningún botón queda cortado contra la orilla.
export function PiePanel({ className, children, ...props }) {
  return <div className={cn('flex shrink-0 flex-wrap items-center justify-end gap-2 border-t bg-card px-4 py-3', className)} {...props}>{children}</div>;
}

// «Detalle completo»: mismo texto, ícono y lugar (encabezado del panel) en todos los paneles que lo tienen.
export function BotonDetalleCompleto({ onClick, testId = 'detalle-completo', className }) {
  return (
    <Button type="button" variant="outline" size="sm" onClick={onClick} data-testid={testId} className={cn('h-8 shrink-0 gap-1.5 text-xs', className)}>
      <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />Detalle completo
    </Button>
  );
}
