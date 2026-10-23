import CapturaChatPanel from '@/components/captura/CapturaChatPanel';
import { useSession } from '@/lib/session';

// Chat de la orden desde Producción: es el mismo hilo que la clínica o el dentista ven en su Captura. El servidor
// decide si la orden admite chat (las anteriores a la Captura de orden no lo tienen) y si la persona puede leerlo.
const ChatOrden = ({ detalle }) => {
  const { session } = useSession();
  return (
    <div className="flex-1 overflow-y-auto px-4 py-4 sm:px-6 text-sm [&_h2]:mb-1 [&_h2]:text-base [&_h2]:font-semibold [&_summary]:cursor-pointer [&_summary]:font-medium [&_summary]:text-primary [&_ol]:my-3 [&_ol]:space-y-3 [&_li]:rounded-lg [&_li]:border [&_li]:bg-card [&_li]:px-3 [&_li]:py-2 [&_textarea]:mt-1 [&_textarea]:block [&_textarea]:w-full [&_textarea]:rounded-md [&_textarea]:border [&_textarea]:p-2 [&_button]:mr-2 [&_button]:mt-2 [&_button]:rounded-md [&_button]:border [&_button]:bg-card [&_button]:px-3 [&_button]:py-1.5 [&_button]:text-xs [&_button]:font-medium [&_button:disabled]:opacity-50">
      <CapturaChatPanel
        orderId={detalle.order_id}
        cycle={{ cancelled_at: detalle.cancelled_at, delivered_at: detalle.delivered_at }}
        permissions={{ lab: session?.lab_capabilities ?? [], context: [] }}
      />
    </div>
  );
};

export default ChatOrden;
