// Diálogo genérico de la regla única de cambios sin guardar (David, 2026-11-22; lib/guardaSalida.js y lib/recargaSegura.js).
// Lo abre salirConGuarda cuando alguna pantalla tiene su marca propia: cambio de módulo, cambio de categoría en Configuración y
// cerrar el editor de rutas. Captura queda fuera y conserva su flujo.
import { Confirmar } from '@/components/configuracion/shared';
import { cancelarSalida, confirmarSalida, useSalidaPendiente } from '@/lib/guardaSalida';
import { etiquetasCambios } from '@/lib/recargaSegura';

const enLista = (xs) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} y ${xs[xs.length - 1]}`);

export default function ConfirmarSalida() {
  const pendiente = useSalidaPendiente();
  // Se desmonta en cuanto se resuelve, sin animación de cierre: al salir no queda un diálogo cerrándose sobre el módulo nuevo
  // (como antes, cuando el diálogo de Configuración se iba con la página).
  if (!pendiente) return null;
  return (
    <Confirmar
      abierto
      titulo="Cambios sin guardar"
      descripcion={<p>Tienes cambios sin guardar en {enLista(etiquetasCambios())}. Si sales ahora se descartarán.</p>}
      accion="Descartar y salir"
      destructiva
      onConfirmar={confirmarSalida}
      onCancelar={cancelarSalida}
    />
  );
}
