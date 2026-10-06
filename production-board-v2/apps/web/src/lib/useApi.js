import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { api, command, describeError } from '@/lib/api';

// Consulta GET con estados reales de carga/error (sustituyen a los simuladores de estado del prototipo).
// `path` null desactiva la consulta. `reload()` vuelve a pedir los datos sin desmontar la vista.
export function useApiQuery(path, { keepPrevious = true } = {}) {
  const [state, setState] = useState({ data: null, error: null, loading: Boolean(path) });
  const seq = useRef(0);
  const load = useCallback(async () => {
    if (!path) { setState({ data: null, error: null, loading: false }); return; }
    const id = ++seq.current;
    setState((prev) => ({ data: keepPrevious ? prev.data : null, error: null, loading: true }));
    try {
      const data = await api(path);
      if (id === seq.current) setState({ data, error: null, loading: false });
    } catch (error) {
      if (id === seq.current) setState((prev) => ({ data: keepPrevious ? prev.data : null, error, loading: false }));
    }
  }, [path, keepPrevious]);
  useEffect(() => { load(); }, [load]);
  return { ...state, reload: load };
}

// Ejecuta un comando con aviso de resultado. Devuelve el acuse o null si falló (el error ya se mostró).
export function useCommand() {
  const [busy, setBusy] = useState(false);
  const run = useCallback(async (path, body, { success, onError, key } = {}) => {
    setBusy(true);
    try {
      const result = await command(path, body, key ? { key } : {});
      if (success) toast.success(typeof success === 'function' ? success(result) : success);
      return result;
    } catch (error) {
      if (onError) onError(error);
      else toast.error(describeError(error), { description: error.code && error.code !== 'DATOS_INVALIDOS' ? error.code : undefined });
      return null;
    } finally {
      setBusy(false);
    }
  }, []);
  return { run, busy };
}
