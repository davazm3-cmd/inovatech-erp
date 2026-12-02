import { Settings2 } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { avisoConfiguracion } from '@/lib/operacion';

// Aviso de configuración pendiente (H-49, etapa 6 de la auditoría del 2026-10-06). Antes era una franja con claves técnicas
// («produccion.capacidad»), sin enlace y para todos. Ahora:
//  · a quien puede guardar un ajuste: su nombre como lo dice Configuración y un enlace a la categoría donde se captura;
//  · a quien no puede: una línea corta, sin nombres técnicos («Faltan ajustes del laboratorio; pídalos a la administración»).
// `pendientes`: configuracionPendiente() de lib/operacion.js; `onAbrir(categoria)` abre Configuración en esa categoría.
// `compacto` (SPEC-PRODUCCION RP-10): va dentro de la franja de indicadores de Producción como «Faltan N ajustes para calcular
// los “—”» y el botón «Configurar», que despliega los mismos nombres y enlaces.
export default function AvisoConfiguracion({ pendientes, can, onAbrir, compacto = false }) {
  if (!pendientes?.length) return null;
  const { grupos, ajenos } = avisoConfiguracion(pendientes, can);
  if (compacto) {
    const n = pendientes.length;
    return (
      <div role="status" data-testid="aviso-configuracion"
        className="ml-auto flex shrink-0 items-center gap-2 self-center rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1 text-[12px] text-amber-900">
        <Settings2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span className="whitespace-nowrap"><strong className="font-semibold">Faltan {n} {n === 1 ? 'ajuste' : 'ajustes'}</strong> para calcular los «—»</span>
        {grupos.length > 0 ? (
          <Popover>
            <PopoverTrigger asChild>
              <button type="button" className="whitespace-nowrap font-semibold underline underline-offset-2 hover:text-amber-950" data-testid="aviso-configuracion-abrir">Configurar</button>
            </PopoverTrigger>
            <PopoverContent align="end" className="w-80 space-y-2 p-3 text-[13px]">
              {grupos.map((g) => (
                <div key={g.categoria}>
                  <p className="text-muted-foreground">{g.nombres.join(', ')}</p>
                  <button type="button" className="font-medium text-primary hover:underline" onClick={() => onAbrir?.(g.categoria)}
                    data-testid={`aviso-configuracion-ir-${g.categoria}`}>
                    Configuración › {g.categoriaNombre}
                  </button>
                </div>
              ))}
              {ajenos > 0 && <p className="text-muted-foreground" data-testid="aviso-configuracion-ajeno">Otros ajustes los configura la administración.</p>}
            </PopoverContent>
          </Popover>
        ) : (
          <span className="whitespace-nowrap" data-testid="aviso-configuracion-ajeno">Pídalos a la administración.</span>
        )}
      </div>
    );
  }
  return (
    <div role="status" data-testid="aviso-configuracion"
      className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-amber-200 bg-amber-50 px-4 py-1.5 text-[11px] text-amber-900">
      <Settings2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      {grupos.length > 0 && (
        <span>
          Faltan ajustes del laboratorio:{' '}
          {grupos.map((g, i) => (
            <span key={g.categoria}>
              {i > 0 && ' · '}
              {g.nombres.join(', ')}{' '}
              <button type="button" className="font-medium underline underline-offset-2 hover:text-amber-950" onClick={() => onAbrir?.(g.categoria)}
                data-testid={`aviso-configuracion-ir-${g.categoria}`}>
                (Configuración › {g.categoriaNombre})
              </button>
            </span>
          ))}
          . Las métricas que dependen de ellos no se calculan hasta configurarlos.
        </span>
      )}
      {ajenos > 0 && (
        <span data-testid="aviso-configuracion-ajeno">
          {grupos.length > 0 ? 'Otros ajustes los configura la administración.' : 'Faltan ajustes del laboratorio; pídalos a la administración. Algunas métricas no se calculan mientras falten.'}
        </span>
      )}
    </div>
  );
}
