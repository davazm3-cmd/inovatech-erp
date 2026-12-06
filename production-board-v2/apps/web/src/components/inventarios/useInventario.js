import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { conFechas } from '@/lib/fechas';
import { useApiQuery, useCommand } from '@/lib/useApi';
import { api, describeError, ApiError } from '@/lib/api';
import { useSession } from '@/lib/session';
import { useInventarios } from './InventariosContext';
import { fijarZonaHoraria } from './meta';
import { useConsultaLista } from '@/lib/useConsultaLista';

// Consulta del inventario que se vuelve a pedir cuando otro comando del módulo cambia datos (versión del contexto).
export function useInvQuery(path) {
  const { version } = useInventarios();
  const query = useApiQuery(path);
  const primera = useRef(true);
  const { reload } = query;
  useEffect(() => {
    if (primera.current) { primera.current = false; return; }
    reload();
  }, [version, reload]);
  return query;
}

export function useInvConsultaLista(path, filters) {
  const { version } = useInventarios();
  const pagina = useConsultaLista(path, filters);
  const primera = useRef(true);
  const { refresh } = pagina;
  useEffect(() => {
    if (primera.current) { primera.current = false; return; }
    refresh();
  }, [version, refresh]);
  return {...pagina, data: pagina.error ? null : pagina.data, reload: refresh};
}

// Mensaje para la interfaz a partir de un error del API (sin el prefijo técnico del código). Un resultado incierto (red o
// 5xx en un comando) dice que pudo quedar hecho y que reintentar no lo duplica (describeError).
export function mensajeError(error) {
  if (!error?.incierto && error instanceof ApiError && error.status && ![401, 403, 503].includes(error.status)) return conFechas(error.message) || describeError(error);
  return describeError(error);
}

// Comando del inventario: idempotente, avisa el resultado e invalida las vistas abiertas. La clave de operación se conserva
// para el MISMO comando (ruta y cuerpo) hasta tener una respuesta definitiva (DEF-INV-02): si la respuesta se pierde (red o
// 5xx) y se vuelve a enviar lo mismo, o se envía dos veces seguidas, el servidor reproduce el resultado en vez de aplicarlo
// otra vez. Un acuse o un rechazo del servidor (4xx) cierran el intento: el siguiente envío es una operación nueva. La
// retención es la común de useCommand (lib/intentos.js).
export const AVISO_LISTA_CAMBIO = 'La lista cambió y se actualizó; revisa y vuelve a intentarlo.';

export function useInvCommand() {
  const { invalidate } = useInventarios();
  const { run, busy } = useCommand();
  // `listaFoto` (LIS-30): el comando sale de una lista que puede ser una foto de hasta 30 s (Consumo UP, Diferencias); un 409
  // ahí dice que lo que se veía ya cambió y el aviso lo explica. En los demás comandos un 409 solo relee las vistas.
  const ejecutar = useCallback(async (path, body, { success, onError, key, listaFoto = false } = {}) => {
    const r = await run(path, body, {
      success,
      key,
      onError: (error) => {
        // LIS-30: un 409 dice que lo que se veía ya cambió: se vuelven a leer las vistas abiertas y, si el comando salió de una
        // lista con foto, el aviso lo dice; no se escribió nada. El servidor marca como autor a quien recibió el 409, así que
        // esa relectura es exacta (commands.js).
        const conflicto = error instanceof ApiError && error.status === 409;
        const cambio = conflicto && listaFoto;
        if (conflicto) invalidate();
        if (onError) onError(error);
        // H-110: el aviso no muestra el código interno del rechazo; el mensaje ya lo explica.
        else toast.error(mensajeError(error), cambio ? { description: AVISO_LISTA_CAMBIO } : undefined);
      },
    });
    if (r) invalidate();
    return r;
  }, [run, invalidate]);
  return { run: ejecutar, busy };
}

// Permisos con alcance laboratorio de la sesión (solo presentación: el servidor vuelve a autorizar cada acción).
export function usePermisos() {
  const { can, status, session } = useSession();
  fijarZonaHoraria(session?.laboratory_timezone);
  const ok = (...p) => status === 'ready' && can(...p);
  return {
    listo: status === 'ready',
    leer: ok('inventario.leer'),
    costos: ok('inventario.costos'),
    ajustar: ok('inventario.ajustar'),
    surtir: ok('inventario.surtir'),
    recibir: ok('inventario.recibir'),
    comprar: ok('inventario.comprar'),
    aprobarCompras: ok('inventario.aprobar_compras'),
    configurar: ok('inventario.configurar'),
    configurarAlmacenes: ok('inventario.configurar', 'configuracion.gestionar'),
    consumir: ok('inventario.surtir', 'produccion.operar'),
    transferir: ok('inventario.ajustar'),
    recall: ok('inventario.ajustar', 'calidad.gestionar'),
    liberarMaterial: ok('calidad.liberar_material'),
    resolver: ok('inventario.resolver'),
    inutilizar: ok('calidad.gestionar', 'produccion.supervisar'),
    planificar: ok('inventario.configurar', 'inventario.comprar'),
    proveedores: ok('inventario.comprar', 'inventario.configurar'),
    ubicar: ok('inventario.ajustar', 'inventario.recibir', 'inventario.configurar'),
    equipos: ok('equipos.leer'),
    equiposGestionar: ok('equipos.gestionar'),
    ordenes: ok('ordenes.leer'),
  };
}

// Valor estable tras una pausa (búsquedas que consultan al servidor).
export function useDebounced(value, ms = 300) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

// Lista con cursor opaco: primera página por useInvQuery y páginas siguientes acumuladas con «Cargar más».
export function usePaginado(path, campo = 'items') {
  const query = useInvQuery(path);
  const [extra, setExtra] = useState({ items: [], cursor: null, cargando: false });
  useEffect(() => { setExtra({ items: [], cursor: null, cargando: false }); }, [query.data]);
  const next = extra.cursor ?? query.data?.next_cursor ?? null;
  const cargarMas = useCallback(async () => {
    if (!next) return;
    setExtra((e) => ({ ...e, cargando: true }));
    try {
      const sep = path.includes('?') ? '&' : '?';
      const r = await api(`${path}${sep}cursor=${encodeURIComponent(next)}`);
      setExtra((e) => ({ items: [...e.items, ...(r[campo] ?? [])], cursor: r.next_cursor ?? '', cargando: false }));
    } catch (error) {
      toast.error(mensajeError(error));
      setExtra((e) => ({ ...e, cargando: false }));
    }
  }, [next, path, campo]);
  const items = query.data ? [...(query.data[campo] ?? []), ...extra.items] : [];
  return { ...query, items, nextCursor: extra.cursor === '' ? null : next, cargarMas, cargandoMas: extra.cargando };
}
