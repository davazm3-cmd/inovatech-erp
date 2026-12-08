import { cn } from '@/lib/utils';

// Selector segmentado de las vistas unidas de Inventarios (SPEC-INVENTARIOS RI-02..RI-06): Existencias (por artículo o por
// ubicación), Consumo, Conteos y Valor y reportes. Cada opción lleva su testid, que conserva el de la pestaña que antes era.
const Subvistas = ({ opciones, value, onChange, ariaLabel }) => (
  <div role="group" aria-label={ariaLabel} className="flex shrink-0 items-center gap-1 overflow-x-auto border-b bg-muted/30 px-4 py-1.5 sm:px-5">
    {opciones.map((o) => (
      <button key={o.id} type="button" onClick={() => onChange(o.id)} data-testid={o.testId} aria-pressed={value === o.id}
        className={cn('shrink-0 rounded-md px-2.5 py-1 text-[12px] font-medium', value === o.id ? 'bg-card text-primary shadow-sm' : 'text-muted-foreground hover:text-foreground')}>
        {o.label}
      </button>
    ))}
  </div>
);

export default Subvistas;
