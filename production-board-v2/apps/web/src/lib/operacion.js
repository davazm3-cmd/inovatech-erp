import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {ordenDesdeApi as adaptarOrden} from '../../../../shared/flujo/operacion.js';
import { api } from '@/lib/api';
import { aplicarEstaciones, STATIONS } from '@/lib/orderConfig';
import { aplicarParametrosFlujo } from '@/data/flow';
import { buildFlowModel } from '@/lib/flow';
import { CATEGORIAS } from '@/components/configuracion/estructura';

// Ajustes sin los que no se calculan métricas del tablero (aviso de configuración pendiente). H-49 (etapa 6 de la auditoría del
// 2026-10-06): el aviso nombra cada ajuste como lo nombra Configuración (título de su sección y categoría en estructura.js), no con
// su clave técnica, y solo ofrece el enlace a quien puede guardarlo. `escribir` repite los permisos de escritura del servidor
// (AMBITOS en apps/api/src/ajustes/base.js; tests/aviso-configuracion.test.mjs comprueba que coinciden): es presentación, el
// servidor vuelve a autorizar cada cambio. `campo`: el ajuste existe pero le falta ese dato.
const AJUSTES_TABLERO = [
  { clave: 'produccion.capacidad', escribir: ['configuracion.gestionar', 'produccion.configurar'] },
  { clave: 'produccion.plazos', escribir: ['configuracion.gestionar', 'produccion.configurar'] },
  { clave: 'produccion.restricciones', escribir: ['configuracion.gestionar', 'produccion.configurar'] },
  { clave: 'laboratorio.operacion', campo: 'dia_inicio_semana', escribir: ['configuracion.gestionar'] },
];

// Ajustes que faltan, con su nombre para personas: `{ clave, nombre, categoria, categoriaNombre, escribir }`. Sin la estructura
// de Producción (la sesión no la lee) no se informa nada.
export function configuracionPendiente(estructura) {
  if (!estructura) return [];
  return AJUSTES_TABLERO.filter(({ clave, campo }) => {
    const valor = estructura.settings?.[clave];
    return campo ? !valor?.[campo] : !valor;
  }).map(({ clave, campo, escribir }) => {
    const categoria = CATEGORIAS.find((c) => c.sections.some((s) => s.scope === clave));
    const seccion = categoria?.sections.find((s) => s.scope === clave);
    const dato = campo && seccion?.fields?.find((f) => f.id === campo);
    return {
      clave,
      nombre: dato ? `${seccion.title}: ${dato.label.toLowerCase()}` : seccion?.title ?? clave,
      categoria: categoria?.id ?? null,
      categoriaNombre: categoria?.label ?? null,
      escribir,
    };
  });
}

// Qué dice el aviso a esta sesión: los ajustes que puede guardar, agrupados por categoría de Configuración (con enlace), y cuántos
// le faltan que no puede guardar (para esos, una línea corta: «pídalos a la administración»).
export function avisoConfiguracion(pendientes, can) {
  const grupos = [];
  let ajenos = 0;
  for (const p of pendientes ?? []) {
    if (!p.categoria || !can(...p.escribir)) { ajenos += 1; continue; }
    let g = grupos.find((x) => x.categoria === p.categoria);
    if (!g) grupos.push(g = { categoria: p.categoria, categoriaNombre: p.categoriaNombre, nombres: [] });
    g.nombres.push(p.nombre);
  }
  return { grupos, ajenos };
}

// Datos operativos del tablero (Órdenes + Producción + Calidad) leídos del servidor. Sustituye a las órdenes de
// ejemplo y a los movimientos en memoria del prototipo: cada acción es un comando y, al terminar, se vuelve a leer.

export const ordenDesdeApi = (o,hoy) => adaptarOrden(o,hoy,STATIONS);

// Los cálculos vienen del servidor; iconos y clases pertenecen a la presentación.
export function modeloPresentacion(model) {
  const estacion = row => row ? {...STATIONS.find(s=>s.id===row.id),...row} : null;
  return {...model,stations:model.stations.map(estacion),
    constraint:model.constraint ? {...estacion(model.constraint),siguiente:estacion(model.constraint.siguiente)} : null};
}

export function useOperacion(can) {
  const verOrdenes = can('ordenes.leer');
  const verProduccion = can('produccion.leer', 'ordenes.leer');
  const verCalidad = can('calidad.leer', 'produccion.leer');
  // Precisión del pronóstico (barra ejecutiva): semanas cerradas con pronóstico registrado en Inteligencia.
  const [state, setState] = useState({ status: 'loading', raw: null, error: null, loadedAt: null });
  const seq = useRef(0);

  // Carga inicial, sondeo y recarga tras un comando: la foto compartida del servidor (hasta 1 minuto de atraso, P7
  // frescura). Solo el botón «Actualizar» (recargarExacto) pide la lectura exacta al momento.
  const load = useCallback(async (exacta = false) => {
    const id = ++seq.current;
    const sufijo = exacta === true ? '?actualizar=1' : '';
    setState((prev) => ({ ...prev, status: prev.raw ? 'refreshing' : 'loading', error: null }));
    try {
      const [ordenes, resumen] = await Promise.all([
        verOrdenes ? api(`/tablero/ordenes/resumen${sufijo}`) : null,
        verProduccion ? api(`/produccion/resumen${sufijo}`) : null,
      ]);
      if (id !== seq.current) return;
      setState({ status: 'ready', raw: { ordenes, resumen }, error: null, loadedAt: Date.now() });
    } catch (error) {
      if (id !== seq.current) return;
      setState((prev) => ({ ...prev, status: prev.raw ? 'ready' : 'error', error }));
    }
  }, [verOrdenes, verProduccion]);

  const recargarExacto = useCallback(() => load(true), [load]);
  useEffect(() => { load(); }, [load]);
  // Refresco periódico: otros usuarios mueven UP y registran calidad.
  useEffect(() => {
    const t = setInterval(() => { if (document.visibilityState === 'visible') load(); }, 60000);
    return () => clearInterval(t);
  }, [load]);

  const derivado = useMemo(() => {
    const raw = state.raw;
    if (!raw) return { orders: [], flowModel: buildFlowModel(null), ordersById: {} };
    const resumen = raw.resumen;
    const hoy = raw.ordenes?.today || resumen?.hoy;
    if (resumen?.estructura) aplicarEstaciones(resumen.estructura.stations);
    if (resumen?.parametros) aplicarParametrosFlujo(resumen.parametros);
    const orders = (raw.ordenes?.items || []).map(o => ordenDesdeApi(o,hoy));
    return {orders, ordersById: Object.fromEntries(orders.map(o => [o.id,o])),
      ordersSummary: raw.ordenes,
      flowModel: resumen?.model ? modeloPresentacion(resumen.model) : buildFlowModel(null), hoy, estructura: resumen?.estructura,
      economyVisible: Boolean(raw.ordenes?.economy_visible), costsVisible: Boolean(resumen?.costsVisible),
      configPendiente: configuracionPendiente(resumen?.estructura),
      hayOrdenes: raw.ordenes?.hay_ordenes ?? resumen?.hayOrdenes ?? null,
      calculadoEn: {ordenes: raw.ordenes?.calculado_en ?? null, produccion: resumen?.calculado_en ?? null}};
  }, [state.raw]);

  return { ...derivado, status: state.status, error: state.error, loadedAt: state.loadedAt, reload: load, recargarExacto, permisos: { verOrdenes, verProduccion, verCalidad } };
}
