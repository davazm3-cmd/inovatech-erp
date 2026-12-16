import { toast } from 'sonner';
import { api, describeError } from '@/lib/api';

// Entregar sin envío (tablero de Órdenes y Producción): las unidades de la orden, o null si no se entrega desde aquí. Una orden
// con material del dentista se entrega por Logística (David, 2026-10-22): se dice antes de llenar el diálogo, no al rechazarlo.
export async function unidadesPorEntregar(orderId) {
  try {
    // El detalle puede no estar al alcance de quien solo opera Logística: entonces decide el servidor al entregar.
    const [unidades, orden] = await Promise.all([api(`/produccion/ordenes/${orderId}/unidades`), api(`/tablero/ordenes/${orderId}`).catch(() => null)]);
    if (orden?.material_dejado?.length) {
      toast.message('Se entrega por Logística', { description: 'La orden trae material del dentista: el envío registra si se regresa o va en el trabajo.' });
      return null;
    }
    return unidades.items.filter((u) => !u.pendiente);
  } catch (error) { toast.error(describeError(error)); return null; }
}
