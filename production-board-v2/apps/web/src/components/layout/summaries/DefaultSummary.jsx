import { Info } from 'lucide-react';
import { EjemploNote } from './shared';

// Resumen mínimo para módulos sin resumen operativo dedicado
// (Dentistas, Configuración). Datos mock marcados como ejemplo.
const DefaultSummary = ({ moduleLabel }) => {
  return (
    <div className="flex-1 space-y-5 overflow-y-auto px-4 py-4">
      <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
        {moduleLabel || 'Módulo'}
      </p>
      <div className="rounded-lg border bg-background p-4">
        <div className="flex items-center gap-2 text-xs font-semibold">
          <Info className="h-3.5 w-3.5 text-primary" />
          Resumen no disponible
        </div>
        <p className="mt-2 text-[11px] leading-snug text-muted-foreground">
          Este módulo aún no cuenta con un resumen contextual en el sidebar.
          El contenido principal está a la derecha.
        </p>
      </div>
      <EjemploNote />
    </div>
  );
};

export default DefaultSummary;
