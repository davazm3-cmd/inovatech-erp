import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { useApiQuery, useCommand } from '@/lib/useApi';
import { api, describeError, ApiError } from '@/lib/api';
import { useSession } from '@/lib/session';
import { useInventarios } from './InventariosContext';
import { sinCodigo, fijarZonaHoraria } from './meta';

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

// Mensaje para la interfaz a partir de un error del API (sin el prefijo técnico del código).
export function mensajeError(error) {
  if (error instanceof ApiError && error.status && ![401, 403, 503].includes(error.status)) return sinCodigo(error.message) || describeError(error);
  return describeError(error);
}

// Sin respuesta definitiva del servidor: falla de red o 5xx (la transacción no se confirmó o no se sabe si se confirmó).
const sinRespuestaDefinitiva = (error) => !(error instanceof ApiError) || !error.status || error.status >= 500;

// Comando del inventario: idempotente, avisa el resultado e invalida las vistas abiertas. La clave de operación se conserva
// para el MISMO comando (ruta y cuerpo) hasta tener una respuesta definitiva (DEF-INV-02): si la respuesta se pierde (red o
// 5xx) y se vuelve a enviar lo mismo, o se envía dos veces seguidas, el servidor reproduce el resultado en vez de aplicarlo
// otra vez. Un acuse o un rechazo del servidor (4xx) cierran el intento: el siguiente envío es una operación nueva.
export function useInvCommand() {
  const { invalidate } = useInventarios();
  const { run, busy } = useCommand();
  const intentos = useRef(new Map());
  const ejecutar = useCallback(async (path, body, { success, onError, key } = {}) => {
    const firma = `${path} ${JSON.stringify(body ?? {})}`;
    if (!key && !intentos.current.has(firma)) intentos.current.set(firma, crypto.randomUUID());
    const clave = key ?? intentos.current.get(firma);
    const r = await run(path, body, {
      success,
      key: clave,
      onError: (error) => {
        if (!key && !sinRespuestaDefinitiva(error)) intentos.current.delete(firma);
        if (onError) onError(error);
        else toast.error(mensajeError(error), { description: error.code && error.code !== 'DATOS_INVALIDOS' ? error.code : undefined });
      },
    });
    if (r) {
      if (!key) intentos.current.delete(firma);
      invalidate();
    }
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
    transferir: ok('inventario.ajustar', 'inventario.surtir'),
    recall: ok('inventario.ajustar', 'calidad.gestionar'),
    liberarMaterial: ok('calidad.liberar_material'),
    resolver: ok('inventario.resolver'),
    inutilizar: ok('calidad.gestionar', 'produccion.supervisar'),
    planificar: ok('inventario.configurar', 'inventario.comprar'),
    proveedores: ok('inventario.comprar', 'inventario.configurar'),
    verCompras: ok('inventario.comprar', 'inventario.costos', 'inventario.aprobar_compras'),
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
