import { useCallback, useState } from 'react';
import { toast } from 'sonner';
import { describeError } from '@/lib/api';
import { esIncierto } from '@/lib/intentos';
import { useCommand } from '@/lib/useApi';
import { avisarCambioFinanzas, mensajeServidor } from './shared';

// Ejecuta un comando de Finanzas. Si el resultado es incierto (red caída o 5xx), el siguiente intento con el MISMO
// cuerpo reutiliza la misma clave de idempotencia: el servidor reproduce el resultado y nunca duplica el registro.
// Un rechazo del servidor (4xx) es terminal: el siguiente intento usa una clave nueva. La retención es la común de
// useCommand (lib/intentos.js). `silencioso` deja el aviso de error al llamador (`onError`).
export function useComando() {
  const { enviarComando } = useCommand();
  const [busy, setBusy] = useState(false);
  const run = useCallback(async (path, body, { exito, onError, silencioso = false } = {}) => {
    setBusy(true);
    try {
      const r = await enviarComando(path, body);
      if (exito) toast.success(typeof exito === 'function' ? exito(r) : exito);
      avisarCambioFinanzas();
      return { ok: true, r };
    } catch (e) {
      const incierto = esIncierto(e);
      if (!silencioso) toast.error(incierto ? describeError(e) : mensajeServidor(e), { description: e.code && !incierto ? e.code : undefined });
      onError?.(e);
      return { ok: false, e, incierto };
    } finally {
      setBusy(false);
    }
  }, [enviarComando]);
  return { run, busy };
}
