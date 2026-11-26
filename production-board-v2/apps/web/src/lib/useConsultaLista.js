import {useCallback, useEffect, useRef, useState} from 'react';
import {api, command} from './api';

// No descarga el resto del conjunto. Un corte y su cursor pertenecen a una sola combinación de filtros.
// LIS-30 (David, 2026-11-26): al volver a leer la misma lista (refresh: tras un comando o «Actualizar») la página que se ve
// se queda en pantalla hasta que llega la nueva, en vez de vaciarse. Con otro path o filtros sí se vacía: es otra lista.
// `parchar(esFila, cambios)` cambia en la página que se ve los campos que trajo la respuesta de un comando, mientras llega la
// lectura exacta que la reemplaza.
export function useConsultaLista(path, filters) {
  const filterKey = JSON.stringify(filters);
  const [version, setVersion] = useState(0);
  const [state, setState] = useState({data: null, loading: true, error: null, cut: null, cursors: [null], index: 0});
  const sequence = useRef(0);
  const controller = useRef(null);
  const leida = useRef(null);
  const refresh = useCallback(() => setVersion(v => v + 1), []);
  const parchar = useCallback((esFila, cambios) => setState(s => s.data?.items
    ? {...s, data: {...s.data, items: s.data.items.map(i => esFila(i) ? {...i, ...cambios} : i)}} : s), []);
  useEffect(() => {
    const seq = ++sequence.current;
    if (!path) {leida.current = null; setState({data: null, loading: false, error: null, cut: null, cursors: [null], index: 0}); return;}
    controller.current?.abort();
    const abort = new AbortController(); controller.current = abort;
    const misma = leida.current === `${path}|${filterKey}`;
    leida.current = `${path}|${filterKey}`;
    setState(s => misma && s.data ? {...s, loading: true, error: null}
      : {data: null, loading: true, error: null, cut: null, cursors: [null], index: 0});
    const timer = setTimeout(async () => {
      try {
        const cut = await command(`${path}/consultas`, JSON.parse(filterKey), {signal: abort.signal});
        const data = await api(`${path}?consulta_id=${cut.consulta_id}&limit=50`, {signal: abort.signal});
        if (!abort.signal.aborted && seq === sequence.current) setState({data, cut, loading: false, error: null, cursors: [null], index: 0});
      } catch (error) {if (!abort.signal.aborted && seq === sequence.current) setState(s => ({...s, loading: false, error}));}
    }, 200);
    return () => {clearTimeout(timer); controller.current?.abort();};
  }, [path, filterKey, version]);

  const go = async direction => {
    if (state.loading || !state.cut) return;
    const index = state.index + direction;
    const cursor = direction > 0 ? state.data?.next_cursor : state.cursors[index];
    if (index < 0 || (direction > 0 && !cursor)) return;
    const seq = ++sequence.current;
    controller.current?.abort(); const abort = new AbortController(); controller.current = abort;
    setState(s => ({...s, loading: true, error: null}));
    try {
      const data = await api(`${path}?consulta_id=${state.cut.consulta_id}&limit=50${cursor ? `&cursor=${cursor}` : ''}`, {signal: abort.signal});
      if (!abort.signal.aborted && seq === sequence.current) setState(s => {
        const cursors = [...s.cursors]; cursors[index] = cursor;
        return {...s, data, loading: false, index, cursors};
      });
    } catch (error) {if (!abort.signal.aborted && seq === sequence.current) setState(s => ({...s, loading: false, error}));}
  };
  return {...state, refresh, parchar, previous: () => go(-1), next: () => go(1)};
}
