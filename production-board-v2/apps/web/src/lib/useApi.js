import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { api, command, describeError, upload } from '@/lib/api';
import { crearIntentos, enviarConIntentos, firmaArchivo } from '@/lib/intentos';

// Consulta GET con estados reales de carga/error (sustituyen a los simuladores de estado del prototipo).
// `path` null desactiva la consulta. `reload()` vuelve a pedir los datos sin desmontar la vista. `deOtraConsulta`: los datos que
// quedan en pantalla son de otra ruta (p. ej. el filtro anterior), no de la que se pidió. `keepPrevious: 'misma-ruta'`: releer la
// misma ruta conserva lo que está en pantalla (una ficha que se guarda no se vacía ni se vuelve a montar); otra ruta empieza vacía.
export function useApiQuery(path, { keepPrevious = true } = {}) {
  const [state, setState] = useState({ data: null, ruta: null, error: null, loading: Boolean(path) });
  const seq = useRef(0);
  const load = useCallback(async () => {
    if (!path) { setState({ data: null, ruta: null, error: null, loading: false }); return; }
    const id = ++seq.current;
    const conservar = (prev) => (keepPrevious === 'misma-ruta' ? prev.ruta === path : keepPrevious) ? prev.data : null;
    setState((prev) => ({ data: conservar(prev), ruta: prev.ruta, error: null, loading: true }));
    try {
      const data = await api(path);
      if (id === seq.current) setState({ data, ruta: path, error: null, loading: false });
    } catch (error) {
      if (id === seq.current) setState((prev) => ({ data: conservar(prev), ruta: prev.ruta, error, loading: false }));
    }
  }, [path, keepPrevious]);
  useEffect(() => { load(); }, [load]);
  const { ruta, ...visible } = state;
  return { ...visible, deOtraConsulta: Boolean(state.data) && ruta !== path, reload: load };
}

// Reportes con foto compartida (P7 frescura): la primera carga recibe la foto del servidor (hasta 15 min de atraso);
// `actualizar()` pide la lectura exacta al momento y la pantalla sigue exacta desde entonces.
export function useLecturaConFoto(path, opciones) {
  const [exacta, setExacta] = useState(false);
  const consulta = useApiQuery(path && exacta ? `${path}${path.includes('?') ? '&' : '?'}actualizar=1` : path, opciones);
  const { reload } = consulta;
  const actualizar = useCallback(() => { if (exacta) reload(); else setExacta(true); }, [exacta, reload]);
  return { ...consulta, actualizar };
}

// Comandos de la web. Todo comando (y toda subida de archivo) pasa por este gancho, que conserva la clave de idempotencia
// por intención (lib/intentos.js, H-01): mientras el resultado sea incierto (red caída o 5xx), reenviar desde la misma
// pantalla el mismo cuerpo lleva la misma clave y el servidor reproduce el acuse en lugar de registrar otra vez. Un acuse
// (2xx) o un rechazo (4xx) cierran el intento. Una `key` explícita del llamador se respeta tal cual.
//   - run(path, body, {success, onError, key}): avisa el resultado; devuelve el acuse o null si falló (el error ya se
//     mostró o lo recibió `onError`);
//   - enviarComando(path, body, {key}): la misma retención sin avisos; devuelve el acuse o lanza el error (con
//     `incierto: true` si no hubo respuesta definitiva) para las pantallas que lo muestran a su manera;
//   - subirArchivo({entidad, id, file, visibilidad, categoria, key}): subida con la misma retención (huella: destino y archivo).
export function useCommand() {
  const [busy, setBusy] = useState(false);
  const [intentos] = useState(() => crearIntentos());
  const enviarComando = useCallback((path, body, opciones) => enviarConIntentos(intentos, command, path, body, opciones), [intentos]);
  const subirArchivo = useCallback(({ key, ...args }) => enviarConIntentos(intentos, (_destino, _firma, { key: clave }) => upload({ ...args, key: clave }),
    '/archivos', firmaArchivo(args), { key }), [intentos]);
  const run = useCallback(async (path, body, { success, onError, key } = {}) => {
    setBusy(true);
    try {
      const result = await enviarComando(path, body, { key });
      if (success) toast.success(typeof success === 'function' ? success(result) : success);
      return result;
    } catch (error) {
      if (onError) onError(error);
      // H-110: el aviso no muestra el código interno del rechazo (p. ej. SESION_REQUERIDA o TRANSICION_INVALIDA); el mensaje
      // del servidor ya lo explica.
      else toast.error(describeError(error));
      return null;
    } finally {
      setBusy(false);
    }
  }, [enviarComando]);
  return { run, busy, enviarComando, subirArchivo };
}
