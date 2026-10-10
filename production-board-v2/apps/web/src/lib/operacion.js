import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '@/lib/api';
import { aplicarEstaciones, STATIONS } from '@/lib/orderConfig';
import { aplicarParametrosFlujo } from '@/data/flow';
import { buildFlowModel, categoriaDeLinea } from '@/lib/flow';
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

const fechaLocal = (iso) => new Date(iso).toLocaleDateString('sv-SE');
const horaLocal = (iso) => new Date(iso).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit', hour12: false });

// Texto de ingreso como en el prototipo: «Hoy 09:47», «Ayer 16:40», «10 mar 16:22».
function textoIngreso(iso, hoy) {
  const f = fechaLocal(iso);
  const ayer = new Date(new Date(`${hoy}T12:00:00`).getTime() - 86400000).toLocaleDateString('sv-SE');
  if (f === hoy) return `Hoy ${horaLocal(iso)}`;
  if (f === ayer) return `Ayer ${horaLocal(iso)}`;
  return `${new Date(iso).toLocaleDateString('es-MX', { day: '2-digit', month: 'short' }).replace('.', '')} ${horaLocal(iso)}`;
}

// Orden del API → forma que usan las vistas del prototipo (OrdenesPage, Sidebar, Dentistas…).
export function ordenDesdeApi(o, hoy) {
  const works = o.works || [];
  const estaciones = o.stations || [];
  const masAtrasada = estaciones.length ? [...estaciones].sort((a, b) => STATIONS.findIndex((s) => s.id === a) - STATIONS.findIndex((s) => s.id === b))[0] : null;
  const economia = o.economy?.visible ? o.economy : null;
  return {
    id: o.order_id,
    code: o.folio,
    patient: o.patient_reference,
    doctor: o.dentist_name,
    doctorId: o.dentist_id,
    customerId: o.customer_id,
    customerName: o.customer_name,
    customerKind: o.customer_kind,
    clinicaId: o.customer_kind === 'clinic' ? o.customer_id : null,
    clinicaNombre: o.customer_kind === 'clinic' ? o.customer_name : null,
    work: works.map((w) => `${w.name}${Number(w.quantity) > 1 ? ` × ${Number(w.quantity)}` : ''}`).join(' + ') || '—',
    works,
    category: categoriaDeLinea(works[0]?.line_code),
    priority: o.priority,
    // D27: una orden cancelada no avanza; su progreso no se presenta como completo.
    station: o.estado_general === 'cancelada' ? 'cancelada' : o.estado_general === 'entregada' ? 'entregado' : masAtrasada || (o.units_total ? 'entrega' : null),
    sede: o.site_code,
    sedeNombre: o.site_name,
    entered: textoIngreso(o.submitted_at, hoy),
    today: fechaLocal(o.submitted_at) === hoy,
    fecha: fechaLocal(o.submitted_at),
    submittedAt: o.submitted_at,
    estadoGeneral: o.estado_general,
    reviewStatus: o.review_status,
    incorporationStatus: o.incorporation_status,
    committedDueDate: o.committed_due_date,
    requestedDueDate: o.requested_due_date,
    receivedAt: o.received_at,
    deliveredAt: o.delivered_at,
    terminatedAt: o.terminated_at ?? null,
    cancelledAt: o.cancelled_at ?? null,
    cancelReason: o.cancel_reason ?? null,
    revision: o.revision,
    unidades: o.units_total,
    unitsDelivered: o.units_delivered,
    unitsReady: o.units_ready,
    unitsInFlow: o.units_in_flow,
    unitsCancelled: o.units_cancelled ?? 0,
    materialsStatus: o.materials_status,
    economiaVisible: Boolean(economia),
    monto: economia ? (economia.amount != null ? Number(economia.amount) : null) : null,
    saldo: economia ? (economia.balance != null ? Number(economia.balance) : economia.amount != null ? Number(economia.amount) : null) : null,
    estadoAdmin: economia ? economia.payment_status : null,
    chargeFolio: economia?.charge_folio ?? null,
    dueDate: economia?.due_date ?? null,
  };
}

// Serie diaria real + agregados de 7 días frente a los 7 anteriores.
function historiaYPeriodo(historial, estaciones, capacidad) {
  const days = historial?.days || [];
  const porDia = {};
  for (const f of historial?.station_flow || []) {
    if (f.type !== 'salida') continue;
    (porDia[f.day] ||= {})[f.code] = (porDia[f.day][f.code] || 0) + f.n;
  }
  const history = days.map((d) => {
    const salidas = porDia[d.day] || {};
    let constraint = null;
    let peor = -1;
    for (const s of estaciones) {
      const cap = capacidad[s.id]?.capacidad_dia;
      if (!cap) continue;
      const u = (salidas[s.id] || 0) / cap;
      if (u > peor) { peor = u; constraint = s.id; }
    }
    return {
      day: new Date(`${d.day}T12:00:00`).toLocaleDateString('es-MX', { day: '2-digit', month: 'short' }).replace('.', ''),
      iso: d.day,
      throughput: d.delivered,
      otd: d.delivered ? Math.round((d.delivered_on_time / d.delivered) * 100) : null,
      leadTime: d.lead_time_days != null ? Number(d.lead_time_days) : null,
      wip: d.wip_close,
      rework: d.wip_close ? Math.round((d.reworks / d.wip_close) * 1000) / 10 : 0,
      created: d.created,
      reworks: d.reworks,
      nonconformities: d.nonconformities,
      constraint: peor > 0 ? constraint : null,
    };
  });
  const tramo = (desde, hasta) => {
    const sel = history.slice(Math.max(0, history.length - hasta), history.length - desde);
    const entregadas = sel.reduce((a, d) => a + d.throughput, 0);
    const aTiempo = days.slice(Math.max(0, days.length - hasta), days.length - desde).reduce((a, d) => a + d.delivered_on_time, 0);
    const lt = sel.filter((d) => d.leadTime != null);
    return {
      otd: entregadas ? Math.round((aTiempo / entregadas) * 100) : null,
      leadTime: lt.length ? Math.round((lt.reduce((a, d) => a + d.leadTime * d.throughput, 0) / Math.max(1, lt.reduce((a, d) => a + d.throughput, 0))) * 10) / 10 : null,
      throughputDia: sel.length ? Math.round((entregadas / sel.length) * 10) / 10 : null,
    };
  };
  const actual = tramo(0, 7);
  const previo = tramo(7, 14);
  const ayer = history.at(-2);
  return {
    history,
    periodo: {
      otd: actual.otd, otdPrev: previo.otd, leadTime: actual.leadTime, leadTimePrev: previo.leadTime,
      throughputDia: actual.throughputDia, throughputAyer: ayer?.throughput ?? null, wipAyer: ayer?.wip ?? null,
    },
    porDia,
  };
}

export function useOperacion(can) {
  const verOrdenes = can('ordenes.leer');
  const verProduccion = can('produccion.leer', 'ordenes.leer');
  const verCalidad = can('calidad.leer', 'produccion.leer');
  // Precisión del pronóstico (barra ejecutiva): semanas cerradas con pronóstico registrado en Inteligencia.
  const verBI = can('inteligencia.leer');
  const [state, setState] = useState({ status: 'loading', raw: null, error: null, loadedAt: null });
  const seq = useRef(0);

  const load = useCallback(async () => {
    const id = ++seq.current;
    setState((prev) => ({ ...prev, status: prev.raw ? 'refreshing' : 'loading', error: null }));
    try {
      const [ordenes, unidades, estructura, historial, ncs, bi] = await Promise.all([
        verOrdenes ? api('/tablero/ordenes?dias_historial=60') : null,
        verProduccion ? api('/produccion/unidades?dias_entregadas=30') : null,
        verProduccion ? api('/produccion/estructura') : null,
        verProduccion ? api('/produccion/historial?dias=30') : null,
        verCalidad ? api('/calidad/no-conformidades') : null,
        // Opcional: si Inteligencia no responde (p. ej., configuración pendiente), el tablero sigue sin ese indicador y
        // dice por qué (sin permiso, no disponible) en lugar de presentarlo como «sin historia».
        verBI ? api('/inteligencia/operacional').then((datos) => ({ estado: 'ok', datos }), () => ({ estado: 'no_disponible' })) : { estado: 'sin_permiso' },
      ]);
      if (id !== seq.current) return;
      setState({ status: 'ready', raw: { ordenes, unidades, estructura, historial, ncs, bi }, error: null, loadedAt: Date.now() });
    } catch (error) {
      if (id !== seq.current) return;
      setState((prev) => ({ ...prev, status: prev.raw ? 'ready' : 'error', error }));
    }
  }, [verOrdenes, verProduccion, verCalidad, verBI]);

  useEffect(() => { load(); }, [load]);
  // Refresco periódico: otros usuarios mueven UP y registran calidad.
  useEffect(() => {
    const t = setInterval(() => { if (document.visibilityState === 'visible') load(); }, 60000);
    return () => clearInterval(t);
  }, [load]);

  const derivado = useMemo(() => {
    const raw = state.raw;
    if (!raw) return { orders: [], flowModel: buildFlowModel(null), ordersById: {} };
    const hoy = raw.ordenes?.today || raw.unidades?.today || new Date().toLocaleDateString('sv-SE');
    const estructura = raw.estructura;
    if (estructura) aplicarEstaciones(estructura.stations);
    const capacidad = estructura?.settings?.['produccion.capacidad']?.estaciones || {};
    const plazos = estructura?.settings?.['produccion.plazos'] || null;
    const restr = estructura?.settings?.['produccion.restricciones'] || null;
    const acciones = estructura?.settings?.['produccion.acciones_restriccion']?.estaciones || {};
    const costos = estructura?.settings?.['produccion.costos'] || null;
    const responsable = Object.fromEntries((estructura?.stations || []).map((s) => [s.code, s.responsible]));
    const processed = raw.unidades?.processed_today || {};
    const stationFlow = {};
    for (const [code, c] of Object.entries(capacidad)) {
      stationFlow[code] = { capacityUnitsDay: c.capacidad_dia, processedToday: processed[code] || 0, procesoMin: c.minutos_estandar, waitBaseH: c.espera_base_horas,
        headcount: c.personal, turno: c.turno, responsable: responsable[code] || null };
    }
    // Nodos de cada versión de ruta (clave «código@versión») y ruteo del catálogo hacia la versión publicada.
    const rutas = {};
    const routing = {};
    for (const r of estructura?.routes || []) {
      for (const v of r.versions || []) rutas[`${r.code}@${v.version}`] = (r.nodes || []).filter((n) => n.version === v.version);
    }
    for (const x of estructura?.routing || []) {
      const r = (estructura.routes || []).find((rt) => rt.id === x.route_id);
      const pub = r?.versions?.find((v) => v.status === 'publicada');
      if (pub) routing[x.catalog_item_id] = { key: `${r.code}@${pub.version}`, line_code: x.line_code };
    }
    const apiUnits = raw.unidades?.items || [];
    const { history, periodo, porDia } = historiaYPeriodo(raw.historial, STATIONS, capacidad);
    // Utilización real de la semana en curso, desde el día de inicio configurado (laboratorio.operacion.dia_inicio_semana,
    // el mismo que agrupa las semanas en Inteligencia). Sin ese ajuste no se arma la semana: configuración pendiente.
    const hoyDate = new Date(`${hoy}T12:00:00`);
    const inicioSemana = estructura?.settings?.['laboratorio.operacion']?.dia_inicio_semana ?? null;
    let todayWeekIndex = null, weekDays = [], capacityHeatmap = [];
    if (inicioSemana === 'lunes' || inicioSemana === 'domingo') {
      const primerDia = inicioSemana === 'domingo' ? 0 : 1;
      todayWeekIndex = (hoyDate.getDay() - primerDia + 7) % 7;
      const inicio = new Date(hoyDate.getTime() - todayWeekIndex * 86400000);
      const semana = Array.from({ length: 7 }, (_, i) => new Date(inicio.getTime() + i * 86400000).toLocaleDateString('sv-SE'));
      weekDays = Array.from({ length: 7 }, (_, i) => ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'][(primerDia + i) % 7]);
      capacityHeatmap = STATIONS.map((s) => ({
        station: s.id,
        values: semana.map((d, i) => (i > todayWeekIndex || !capacidad[s.id]?.capacidad_dia ? 0 : Math.round(((porDia[d]?.[s.id] || 0) / capacidad[s.id].capacidad_dia) * 100))),
      }));
    }
    // Entregas acumuladas por hora de hoy.
    let acumulado = 0;
    const horas = Object.fromEntries((raw.historial?.today_hourly || []).map((h) => [h.hour, h.n]));
    const horaActual = new Date(raw.unidades?.now || Date.now()).getHours();
    const throughputToday = [];
    for (let h = 7; h <= Math.max(horaActual, 8); h += 1) { acumulado += horas[h] || 0; throughputToday.push({ hour: String(h).padStart(2, '0'), units: acumulado }); }
    // Carga conocida de la próxima semana: trabajos por incorporar + UP en curso que aún pasarán por cada estación.
    const cargaEstacion = Object.fromEntries(STATIONS.map((s) => [s.id, 0]));
    for (const u of apiUnits) {
      if (u.status === 'entregada') continue;
      for (const n of rutas[`${u.route_code}@${u.route_version}`] || []) if (n.ordinal > u.node_ordinal && cargaEstacion[n.station_code] != null) cargaEstacion[n.station_code] += 1;
    }
    for (const w of raw.unidades?.pending || []) {
      const r = routing[w.catalog_item_id];
      for (const n of (r && rutas[r.key]) || []) if (cargaEstacion[n.station_code] != null) cargaEstacion[n.station_code] += 1;
    }
    // Sin días hábiles configurados no se reparte la carga de la próxima semana (no se suponen 5, DEF-05).
    const diasHabiles = plazos?.dias_habiles_semana ?? null;
    const capacityForecast = Array.from({ length: diasHabiles ?? 0 }, (_, i) => {
      const fila = { day: ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'][i] };
      for (const [code, n] of Object.entries(cargaEstacion)) fila[code] = Math.floor(n / diasHabiles) + (i < n % diasHabiles ? 1 : 0);
      return fila;
    });
    aplicarParametrosFlujo({
      now: raw.unidades?.now,
      stationFlow,
      slaDays: plazos?.dias_por_linea || {},
      slaPriorityFactor: plazos?.factor_prioridad || {},
      plazos: plazos ? { umbralRiesgoH: plazos.umbral_riesgo_horas, umbralIncumplimientoH: plazos.umbral_incumplimiento_horas, jornadaH: plazos.jornada_horas, diasHabiles } : undefined,
      history,
      throughputToday,
      capacityForecast,
      capacityHeatmap,
      todayWeekIndex,
      weekDays,
      constraintActions: Object.fromEntries(Object.entries(acciones).map(([code, list]) => [code, list.map((a, i) => ({ id: `${code}-${i + 1}`, ...a, impacto: a.impacto || '—' }))])),
      costs: costos ? { costoDemoraPorPUDia: costos.costo_demora_up_dia, costoHoraEsperaWIP: costos.costo_hora_espera_wip, margenPromedioPU: costos.margen_promedio_up,
        costoRetrabajoPU: costos.costo_retrabajo_up, costoHoraRestriccion: costos.costo_hora_restriccion } : null,
      restricciones: restr ? { pesos: restr.pesos, saturacion: restr.saturacion, metaOtd: restr.meta_otd } : undefined,
      forecastAccuracy: (raw.bi?.datos?.precision?.historial || []).filter((x) => x.precision != null)
        .map((x) => ({ semana: x.inicio, accuracy: Number(x.precision) })),
      forecastEstado: raw.bi?.estado ?? 'sin_permiso',
    });
    const orders = (raw.ordenes?.items || []).map((o) => ordenDesdeApi(o, hoy));
    const ordersById = Object.fromEntries(orders.map((o) => [o.id, o]));
    const ncs = raw.ncs?.items || [];
    const ncsPorUnidad = {};
    for (const nc of ncs) (ncsPorUnidad[nc.unit_id] ||= []).push(nc);
    const flowModel = buildFlowModel({
      apiUnits, pending: raw.unidades?.pending || [], ordersById, rutas, routing, ncsPorUnidad,
      ncsAbiertas: ncs.filter((nc) => nc.status !== 'cerrada'), periodo,
    });
    return {
      orders, ordersById, flowModel, hoy, estructura,
      economyVisible: Boolean(raw.ordenes?.economy_visible), costsVisible: Boolean(estructura?.costs_visible),
      configPendiente: configuracionPendiente(estructura),
      // H-113: ¿el laboratorio tiene alguna orden, aunque quede fuera de los 60 días del tablero? null si no se sabe.
      hayOrdenes: typeof raw.ordenes?.hay_ordenes === 'boolean' ? raw.ordenes.hay_ordenes : null,
    };
  }, [state.raw]);

  return { ...derivado, status: state.status, error: state.error, loadedAt: state.loadedAt, reload: load, permisos: { verOrdenes, verProduccion, verCalidad } };
}
