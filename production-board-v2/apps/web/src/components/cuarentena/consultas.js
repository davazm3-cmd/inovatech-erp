import { useCallback, useEffect, useRef, useState } from 'react';
import { api, ApiError } from '@/lib/api';

// Incremento II · consultas de SOLO LECTURA de la bandeja de cuarentena. La interfaz no aporta
// garantías transaccionales: evita peticiones redundantes y descarta respuestas obsoletas. El
// servidor es la autoridad de permisos; un 401/403 se entrega a `onAuth`, que desmonta todo el
// contenido protegido (las respuestas pendientes ya no tienen dónde aplicarse).
const EMPTY = Object.freeze({ key: null, items: [], next: null, tokens: [], loaded: false, error: null, page: null });
export const authStatus = (failure) => (failure?.status === 401 || failure?.status === 403 ? failure.status : null);

// Texto de error definido por la interfaz: nunca se muestra texto crudo del servidor.
export function describeFailure(failure) {
  if (failure?.status === 404) return 'El recurso solicitado no existe en este laboratorio.';
  if (failure?.code === 'CURSOR_INCOMPATIBLE' || failure?.code === 'CURSOR_INVALIDO') return 'La continuación ya no es válida; vuelve a consultar desde el inicio.';
  if (failure instanceof ApiError) return `No se pudo consultar (${failure.code ?? `HTTP ${failure.status}`}). Puedes reintentar.`;
  return 'Fallo de transporte al consultar. Puedes reintentar.';
}

// Paginador con identidad de consulta (`key`: evento, sección, trabajo o versión, revisión).
//  - Cambiar la identidad invalida resultados, cursor, respuestas y errores tardíos.
//  - Exclusión síncrona antes del primer await: una sola petición en vuelo por identidad.
//  - Token propio por petición; solo quien sigue siendo dueño libera la exclusión (finally).
//  - Aplicación única: la página se incorpora solo si generación, identidad y cursor vigente
//    coinciden con los de origen.
//  - Un fallo de transporte conserva filas y cursor; reintentar vuelve a pedir la misma página.
export function usePaginator(key, buildPath, onAuth) {
  const [state, setState] = useState(EMPTY);
  const [busy, setBusy] = useState(null);
  const stateRef = useRef(state);
  const keyRef = useRef(key);
  const pathRef = useRef(buildPath);
  const authRef = useRef(onAuth);
  stateRef.current = state; keyRef.current = key; pathRef.current = buildPath; authRef.current = onAuth;
  const gen = useRef(0);
  const pending = useRef(null);

  useEffect(() => {
    gen.current += 1; pending.current = null; setBusy(null);
    setState((old) => (old.key === key ? old : EMPTY));
  }, [key]);

  const run = useCallback(async (first) => {
    const k = keyRef.current;
    if (!k) return;
    const owner = pending.current;
    if (owner?.key === k && (owner.first || !first)) return;
    let cursor = null;
    if (first) gen.current += 1;
    else {
      const current = stateRef.current;
      if (current.key !== k || !current.next) return;
      cursor = current.next;
    }
    const g = gen.current;
    const token = { key: k, first, cursor };
    pending.current = token; setBusy({ key: k, first });
    try {
      const page = await api(pathRef.current(cursor));
      if (g !== gen.current || keyRef.current !== k) return;
      const pageTokens = typeof page.state_token === 'string' ? [page.state_token] : [];
      if (first) setState({ key: k, items: page.items, next: page.next_cursor ?? null, tokens: pageTokens, loaded: true, error: null, page });
      else setState((old) => (g === gen.current && old.key === k && old.next === cursor
        ? { ...old, items: [...old.items, ...page.items], next: page.next_cursor ?? null, tokens: [...old.tokens, ...pageTokens], error: null }
        : old));
    } catch (failure) {
      if (g !== gen.current || keyRef.current !== k) return;
      const status = authStatus(failure);
      if (status) { authRef.current?.(status); return; }
      const error = describeFailure(failure);
      setState((old) => (old.key === k ? { ...old, error } : { ...EMPTY, key: k, error }));
    } finally {
      if (pending.current === token) { pending.current = null; setBusy(null); }
    }
  }, []);
  const load = useCallback(() => run(true), [run]);
  const more = useCallback(() => run(false), [run]);
  const visible = state.key === key && key ? state : EMPTY;
  const loading = busy && busy.key === key ? (busy.first ? 'first' : 'more') : null;
  return { ...visible, loading, load, more };
}

// Cabecera del evento. Cada carga (inicial o «Actualizar») abre una revisión nueva: las secciones
// dependientes usan la revisión en su identidad y quedan invalidadas.
export function useEventHeader(eventId, onAuth) {
  const [state, setState] = useState({ rev: 0, data: null, error: null, loading: false });
  const gen = useRef(0);
  const authRef = useRef(onAuth);
  authRef.current = onAuth;
  const load = useCallback(async () => {
    const g = (gen.current += 1);
    setState((old) => ({ rev: old.rev + 1, data: null, error: null, loading: true }));
    try {
      const data = await api(`/inventario/eventos/${eventId}`);
      if (g === gen.current) setState((old) => ({ ...old, data, loading: false }));
    } catch (failure) {
      if (g !== gen.current) return;
      const status = authStatus(failure);
      if (status) { authRef.current?.(status); return; }
      setState((old) => ({ ...old, error: describeFailure(failure), loading: false }));
    }
  }, [eventId]);
  useEffect(() => { load(); }, [load]);
  return { ...state, load };
}
