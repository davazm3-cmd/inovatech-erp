import { useCallback, useRef, useState } from 'react';
import { toast } from 'sonner';
import { ApiError, command, newKey } from '@/lib/api';
import { avisarCambioFinanzas, mensajeServidor } from './shared';

// Ejecuta un comando de Finanzas. Si el resultado es incierto (red caída o 5xx), el siguiente intento con el MISMO
// cuerpo reutiliza la misma clave de idempotencia: el servidor reproduce el resultado y nunca duplica el registro.
// Un rechazo del servidor (4xx) es terminal: el siguiente intento usa una clave nueva.
export function useComando() {
  const [busy, setBusy] = useState(false);
  const pendiente = useRef(null);
  const run = useCallback(async (path, body, { exito, onError, silencioso = false } = {}) => {
    const huella = `${path}|${JSON.stringify(body)}`;
    const key = pendiente.current?.huella === huella ? pendiente.current.key : newKey();
    pendiente.current = { huella, key };
    setBusy(true);
    try {
      const r = await command(path, body, { key });
      pendiente.current = null;
      if (exito) toast.success(typeof exito === 'function' ? exito(r) : exito);
      avisarCambioFinanzas();
      return { ok: true, r };
    } catch (e) {
      const incierto = !(e instanceof ApiError) || e.status >= 500;
      if (!incierto) pendiente.current = null;
      if (!silencioso) {
        toast.error(incierto ? 'No se pudo confirmar el resultado. Vuelve a intentarlo: se reutilizará la misma clave de operación y no se duplicará.' : mensajeServidor(e),
          { description: e.code && !incierto ? e.code : undefined });
      }
      onError?.(e);
      return { ok: false, e, incierto };
    } finally {
      setBusy(false);
    }
  }, []);
  return { run, busy };
}
