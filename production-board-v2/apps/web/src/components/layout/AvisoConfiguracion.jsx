import { Settings2 } from 'lucide-react';
import { avisoConfiguracion } from '@/lib/operacion';

// Aviso de configuración pendiente (H-49, etapa 6 de la auditoría del 2026-10-06). Antes era una franja con claves técnicas
// («produccion.capacidad»), sin enlace y para todos. Ahora:
//  · a quien puede guardar un ajuste: su nombre como lo dice Configuración y un enlace a la categoría donde se captura;
//  · a quien no puede: una línea corta, sin nombres técnicos («Faltan ajustes del laboratorio; pídalos a la administración»).
// `pendientes`: configuracionPendiente() de lib/operacion.js; `onAbrir(categoria)` abre Configuración en esa categoría.
export default function AvisoConfiguracion({ pendientes, can, onAbrir }) {
  if (!pendientes?.length) return null;
  const { grupos, ajenos } = avisoConfiguracion(pendientes, can);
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
