import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {alternarId, consultaLimpia, guardaDeSecuencia, opcionesConSeleccion, RETARDO_BUSQUEDA_MS} from './selector-busqueda.mjs';

// ARR-06 · selector con búsqueda en el servidor. No recibe la lista completa: pide `buscar(texto)` con retardo corto.
// `resolver(id)` trae el elemento ya guardado aunque no esté en la página de resultados. `multiple` maneja varios ids.
// `accionInicial` ({etiqueta, onElegir}) agrega una acción como primera opción (después de «vacio»), p. ej. «+ Nuevo dentista».
// `comparar` (a, b) ordena la lista sin fijar arriba al elegido.
// Cada item necesita `id`; `etiqueta(item)` da el texto y `detalle(item)` un texto secundario opcional.
export default function SelectorBusqueda({
  buscar, resolver, etiqueta, detalle, value = '', values = [], onChange, onChangeMany, multiple = false, ariaLabel, placeholder = 'Escribe para buscar…',
  vacio = null, accionInicial = null, comparar = null, clave = '', disabled = false, elegido = null, idDe = (x) => x.id, className = '', inputProps = {},
}) {
  const [texto, setTexto] = useState(''), [abierto, setAbierto] = useState(false), [items, setItems] = useState([]);
  const [cargando, setCargando] = useState(false), [error, setError] = useState('');
  const [conocidos, setConocidos] = useState({});            // id → item ya visto (para mostrar lo elegido)
  const secuencia = useRef(guardaDeSecuencia()), temporizador = useRef(null), raiz = useRef(null);
  const ids = multiple ? values : (value ? [value] : []);

  // `buscar` y `resolver` pueden cambiar de identidad en cada render; `clave` indica cuándo cambia de verdad la consulta (cliente, contexto…).
  const buscarRef = useRef(buscar), resolverRef = useRef(resolver);
  buscarRef.current = buscar; resolverRef.current = resolver;
  const recordar = useCallback((lista) => setConocidos((c) => { const n = {...c}; for (const i of lista) n[idDe(i)] = i; return n; }), [idDe]);
  const lanzar = useCallback(async (q) => {
    const n = secuencia.current.nueva();
    setCargando(true); setError('');
    try {
      const r = await buscarRef.current(q);
      if (!secuencia.current.vigente(n)) return;
      setItems(r); recordar(r);
    } catch (e) {
      if (secuencia.current.vigente(n)) setError(e?.message || 'No se pudo buscar.');
    } finally { if (secuencia.current.vigente(n)) setCargando(false); }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clave, recordar]);

  useEffect(() => { setItems([]); }, [clave]);
  // Escribir dispara la consulta con retardo corto; al abrir sin texto se muestra la primera página.
  useEffect(() => {
    if (!abierto) return undefined;
    clearTimeout(temporizador.current);
    temporizador.current = setTimeout(() => lanzar(consultaLimpia(texto)), texto ? RETARDO_BUSQUEDA_MS : 0);
    return () => clearTimeout(temporizador.current);
  }, [abierto, texto, lanzar]);

  // Lo ya guardado se resuelve por id si no se conoce (edición de un borrador, p. ej.).
  useEffect(() => {
    if (!resolverRef.current) return undefined;
    let vivo = true;
    for (const id of ids) {
      if (conocidos[id] || (elegido && idDe(elegido) === id)) continue;
      Promise.resolve(resolverRef.current(id)).then((item) => { if (vivo && item) recordar([item]); }).catch(() => {});
    }
    return () => { vivo = false; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ids.join('|'), clave]);

  useEffect(() => {
    if (!abierto) return undefined;
    const fuera = (e) => { if (raiz.current && !raiz.current.contains(e.target)) setAbierto(false); };
    document.addEventListener('mousedown', fuera);
    return () => document.removeEventListener('mousedown', fuera);
  }, [abierto]);

  const mapa = useMemo(() => ({...conocidos, ...(elegido ? {[idDe(elegido)]: elegido} : {})}), [conocidos, elegido, idDe]);
  const seleccionados = ids.map((id) => mapa[id]).filter(Boolean);
  // Con `comparar` la lista va en ese orden y el elegido no se fija arriba: ocupa su lugar.
  const base = opcionesConSeleccion(items, multiple ? [] : seleccionados, idDe);
  const opciones = comparar ? [...base].sort(comparar) : base;
  const actual = !multiple && value ? (mapa[value] ? etiqueta(mapa[value]) : '…') : (vacio ?? '');

  const elegir = (item) => {
    if (multiple) { onChangeMany?.(alternarId(values, idDe(item)), {...mapa, [idDe(item)]: item}); return; }
    onChange?.(idDe(item), item); setAbierto(false); setTexto('');
  };

  return (
    <div ref={raiz} className={`relative ${className}`} data-testid="selector-busqueda">
      {multiple && seleccionados.length > 0 && (
        <ul className="mb-1 flex flex-wrap gap-1" aria-label="Seleccionados">
          {seleccionados.map((s) => (
            <li key={idDe(s)} className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs">
              {etiqueta(s)}
              <button type="button" aria-label={`Quitar ${etiqueta(s)}`} disabled={disabled} onClick={() => onChangeMany?.(values.filter((x) => x !== idDe(s)), mapa)}>×</button>
            </li>
          ))}
        </ul>
      )}
      <input
        {...inputProps}
        role="combobox" aria-expanded={abierto} aria-autocomplete="list" aria-label={ariaLabel} autoComplete="off" disabled={disabled}
        className="w-full rounded-md border bg-background px-2 py-1.5 text-sm"
        placeholder={multiple ? placeholder : (actual || placeholder)}
        value={abierto ? texto : (multiple ? '' : (value ? actual : ''))}
        onFocus={() => setAbierto(true)} onChange={(e) => { setTexto(e.target.value); setAbierto(true); }}
        onKeyDown={(e) => { if (e.key === 'Escape') setAbierto(false); }}
      />
      {abierto && (
        <ul role="listbox" aria-label={ariaLabel} className="absolute z-20 mt-1 max-h-60 w-full overflow-auto rounded-md border bg-popover p-1 text-sm shadow-md">
          {vacio !== null && !multiple && (
            <li role="option" aria-selected={!value} className="cursor-pointer rounded px-2 py-1 hover:bg-accent" onMouseDown={(e) => { e.preventDefault(); onChange?.('', null); setAbierto(false); setTexto(''); }}>{vacio}</li>
          )}
          {accionInicial && !multiple && (
            <li role="option" data-accion-lista="nuevo-dentista" aria-selected={false} className="cursor-pointer rounded px-2 py-1 font-semibold text-primary hover:bg-accent" onMouseDown={(e) => { e.preventDefault(); setAbierto(false); setTexto(''); accionInicial.onElegir(); }}>{accionInicial.etiqueta}</li>
          )}
          {opciones.map((item) => {
            const marcado = ids.includes(idDe(item));
            return (
              <li key={idDe(item)} role="option" aria-selected={marcado} className="cursor-pointer rounded px-2 py-1 hover:bg-accent" onMouseDown={(e) => { e.preventDefault(); elegir(item); }}>
                {multiple && <span aria-hidden="true">{marcado ? '☑ ' : '☐ '}</span>}{etiqueta(item)}
                {detalle && detalle(item) ? <span className="ml-2 text-xs text-muted-foreground">{detalle(item)}</span> : null}
              </li>
            );
          })}
          {cargando && <li className="px-2 py-1 text-xs text-muted-foreground" role="status">Buscando…</li>}
          {error && <li className="px-2 py-1 text-xs text-destructive" role="alert">{error}</li>}
          {!cargando && !error && opciones.length === 0 && <li className="px-2 py-1 text-xs text-muted-foreground">Sin resultados. Escribe otro nombre o código.</li>}
          {!cargando && !error && items.length >= 20 && <li className="px-2 py-1 text-xs text-muted-foreground">Se muestran los primeros resultados; escribe más para acotar.</li>}
        </ul>
      )}
    </div>
  );
}
