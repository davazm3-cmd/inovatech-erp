export const categoriaDeLinea = (line) => ({ fija: 'fija', removible: 'removible', implanto: 'implantologia', barras: 'barras' }[line] || 'otros');
import {unidadParaEficiencia,kpiEficienciaFlujo,serieEficiencia} from './eficienciaFlujo.js';
import {kpiPrecisionPronostico} from './precisionPronostico.js';

const HOUR = 3600 * 1000;
const round1 = (n) => Math.round(n * 10) / 10;
const clamp = (n, a, b) => Math.min(b, Math.max(a, n));

// Derivación pura de una UP activa a partir de su memo preparada: no muta la memo ni lee estado global.
// `memo`: {unidad, procesoAntesMin, procesoMin, restanteH, startedTs}; `PLAZOS`: {jornadaH, umbralRiesgoH} (pueden faltar).
// Derivación pura de una pendiente memorizada: misma fórmula y mismo orden de claves que la rama de `pending`.
export function derivarUnidadPendiente(estable, nowMs) {
  const edad=round1(Math.max(0,nowMs-estable.createdTs)/(24*HOUR));
  return {...estable,flowAgeDays:edad,leadTimeDays:edad};
}

export function derivarUnidadActiva(memo, nowMs, PLAZOS) {
  const now = nowMs;
  const jornada = PLAZOS?.jornadaH ?? null;
  const umbralRiesgo = PLAZOS?.umbralRiesgoH ?? null;
  const preparada = memo;
  const base=preparada.unidad;
  const edadH=Math.max(0,(now-base.createdTs)/HOUR);
  const proceso=preparada.procesoAntesMin+(preparada.startedTs ? Math.min(preparada.procesoMin,(now-preparada.startedTs)/60000):0);
  const horasLaborables=jornada?Math.max(1,(edadH/24)*jornada):null;
  const etaTs=now+preparada.restanteH*HOUR;
  const bufferH=base.dueTs==null?null:round1((base.dueTs-etaTs)/HOUR);
  const sla=bufferH!=null&&bufferH<0?'incumplido':bufferH!=null&&umbralRiesgo!=null&&bufferH<umbralRiesgo?'en-riesgo':'ok';
  return {...base,flowAgeDays:round1(edadH/24),leadTimeDays:round1(edadH/24),
    waitingHours:round1(Math.max(0,((preparada.startedTs??now)-base.enteredTs)/HOUR)),
    capacidadConsumidaMin:Math.round(proceso),flowEfficiency:horasLaborables?clamp(Math.round(proceso/60/horasLaborables*100),0,100):null,
    etaTs,bufferH,sla};
}

// Una instancia por cálculo: configuración y reloj no se comparten entre peticiones.
export function crearMotorFlujo(contexto) {
const {STATIONS,FLOW_NOW_ISO,STATION_FLOW,PLAZOS,FLOW_HISTORY,FLOW_COSTS,FLOW_EVENT_LABELS,CONSTRAINT_ACTIONS,CAPACITY_FORECAST,FORECAST_ACCURACY,FORECAST_ESTADO,RESTRICCIONES} = contexto;
const DAY = 24 * HOUR;
const ahora = () => new Date(FLOW_NOW_ISO).getTime();

const responsableDeEstacion = (stationId) =>
  STATION_FLOW[stationId]?.responsable || STATIONS.find((s) => s.id === stationId)?.responsable || null;

// Índice de cada estación en el tablero (enlace vivo; se recalcula al aplicar las estaciones del servidor).
let STATION_INDEX = {};
const indexarEstaciones = () => {
  STATION_INDEX = Object.fromEntries(STATIONS.map((s, i) => [s.id, i]));
};
indexarEstaciones();
const stationLabel = (id) => STATIONS.find((s) => s.id === id)?.label || id;

// ── Estados oficiales de la Unidad de Producción (agregado raíz) ───────────
const UP_ESTADOS = {
  CREADA:     { label: 'Creada',     tone: 'slate' },
  EN_COLA:    { label: 'En cola',    tone: 'slate' },
  ASIGNADA:   { label: 'Asignada',   tone: 'sky' },
  EN_PROCESO: { label: 'En proceso', tone: 'sky' },
  INSPECCION: { label: 'Inspección', tone: 'violet' },
  RETRABAJO:  { label: 'Retrabajo',  tone: 'amber' },
  BLOQUEADA:  { label: 'Bloqueada',  tone: 'red' },
  EN_ESPERA:  { label: 'En espera',  tone: 'amber' },
  COMPLETADA: { label: 'Completada', tone: 'emerald' },
  ENTREGADA:  { label: 'Entregada',  tone: 'emerald' },
};

const sum = (arr, fn) => arr.reduce((a, x) => a + (fn(x) || 0), 0);

// ── Formato ────────────────────────────────────────────────────────────────
const fmtHours = (h) => {
  if (h == null || Number.isNaN(h)) return '—';
  if (h < 1) return `${Math.round(h * 60)}m`;
  if (h < 24) {
    const whole = Math.floor(h);
    const min = Math.round((h - whole) * 60);
    return min ? `${whole}h ${String(min).padStart(2, '0')}m` : `${whole}h`;
  }
  return `${round1(h / 24)}d`;
};
const fmtDays = (d) => (d == null || Number.isNaN(d) ? '—' : `${round1(d)} d`);
const fmtMin = (m) => (m == null || Number.isNaN(m) ? '—' : m >= 60 ? fmtHours(m / 60) : `${Math.round(m)}m`);
const fmtPct = (p) => (p == null || Number.isNaN(p) ? '—' : `${Math.round(p)}%`);
// Importes: sin permiso de economía (o sin costos configurados) el valor llega como null y se muestra «—».
const fmtMXN = (n) =>
  n == null || Number.isNaN(Number(n)) ? '—' : Number(n).toLocaleString('es-MX', { style: 'currency', currency: 'MXN', maximumFractionDigits: 0 });

let reloj = null;
const fmtClock = ts => {
  const date = new Date(ts);
  if (Number.isNaN(date.getTime())) return date.toLocaleString('es-MX');
  reloj ??= new Intl.DateTimeFormat('es-MX', {day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit',
    ...(contexto.timezone ? {timeZone:contexto.timezone} : {})});
  return reloj.format(date).replace(',', ' ·');
};

// Fin del día (zona del navegador) de una fecha YYYY-MM-DD: la fecha compromiso vence al cerrar ese día.
const finDeDia = contexto.finDeDia ?? ((isoDate) => (isoDate ? new Date(`${isoDate}T23:59:59`).getTime() : null));

// Línea de producción → categoría visual de la interfaz.


// ── Eventos de la UP (servidor) → línea de tiempo ─────────────────────────
const EVENTO_UP = {
  creada: { type: 'ProductionUnitCreated', label: () => FLOW_EVENT_LABELS.ProductionUnitCreated },
  entrada: { type: 'Assigned', label: (e) => `Asignada a ${stationLabel(e.to_station ?? e.station)}` },
  inicio: { type: 'Started', label: (e) => `Iniciada en ${stationLabel(e.to_station ?? e.from_station ?? e.station)}` },
  salida: { type: 'Completed', label: (e) => `Procesada en ${stationLabel(e.from_station ?? e.station)}` },
  regreso: { type: 'ReturnedToStation', label: (e) => (e.return_type === 'retrabajo' ? FLOW_EVENT_LABELS.ReworkRequested : FLOW_EVENT_LABELS.ReturnedToStation) },
  calidad_aprobada: { type: 'QualityReleased', label: () => FLOW_EVENT_LABELS.QualityReleased },
  calidad_rechazada: { type: 'QualityRejected', label: () => FLOW_EVENT_LABELS.QualityRejected },
  retrabajo_iniciado: { type: 'ReworkRequested', label: () => 'Retrabajo iniciado' },
  retrabajo_completado: { type: 'ReworkCompleted', label: () => 'Retrabajo completado' },
  lista: { type: 'ReadyForDelivery', label: () => 'Lista para entrega' },
  entregada: { type: 'Delivered', label: () => FLOW_EVENT_LABELS.Delivered },
  excepcion: { type: 'Exception', label: () => 'Movimiento excepcional' },
  // H-104: la UP se cancela con su orden (dominio/flujo.js emite el evento «cancelada»); antes se veía la palabra técnica.
  cancelada: { type: 'Cancelled', label: () => 'Cancelada con su orden' },
  // 194: la espera no mueve la UP; el motivo va en cause.
  espera_iniciada: { type: 'OnHold', label: (e) => (e.cause ? `En espera: ${e.cause}` : 'En espera') },
  espera_liberada: { type: 'HoldReleased', label: () => 'Espera liberada' },
};
const eventoDeUnidad = (e, unitCode) => {
  const def = EVENTO_UP[e.type] || { type: e.type, label: () => e.type };
  const ts = new Date(e.at).getTime();
  const station = e.to_station ?? e.from_station ?? e.station ?? null;
  const participacion = e.data?.participacion;
  return {
    id: `${unitCode}-${e.seq ?? ts}`,
    type: def.type,
    label: def.label(e),
    ts,
    hora: fmtClock(ts),
    user: e.technician ? `${e.actor} · ${e.technician}` : e.actor,
    station: e.type === 'regreso' ? `${stationLabel(e.from_station)} → ${stationLabel(e.to_station)}` : station ? stationLabel(station) : '—',
    stationId: station,
    durationMin: null,
    causa: e.cause || null,
    detail: e.note || (participacion ? `Participación: ${participacion.completitud ?? 'completa'}${participacion.evidencia ? ' · con evidencia' : ''}` : null),
  };
};

// ── Production Units desde el servidor ────────────────────────────────────
// `apiUnits`: GET /produccion/unidades (items); `pending`: trabajos aún sin incorporar (se muestran como CREADA,
// sin acciones de flujo); `ordersById`: órdenes del tablero ya adaptadas; `rutas`: nodos por ruta y versión.
const deriveProductionUnits = ({ apiUnits = [], pending = [], ordersById = {}, rutas = {}, ncsPorUnidad = {}, routing = {} } = {}) => {
  const now = ahora();
  // Sin produccion.plazos no hay jornada ni umbral de riesgo: no se suponen (DEF-05).
  const jornada = PLAZOS.jornadaH ?? null;
  const umbralRiesgo = PLAZOS.umbralRiesgoH ?? null;
  const units = [];
  const porOrden = {};
  for (const u of apiUnits) (porOrden[u.order_id] ||= []).push(u);
  const stdMin = (n) => n.estimated_minutes ?? STATION_FLOW[n.station_code]?.procesoMin ?? 0;
  // Solo intermedios de esta llamada: rutas/configuración pueden cambiar antes
  // de la siguiente. No compartir arrays públicos ni datos propios de una UP.
  const geometriaPorRuta = new WeakMap();
  const geometria = (nodes, ordinal) => {
    let posiciones = geometriaPorRuta.get(nodes);
    if (!posiciones) { posiciones = new Map(); geometriaPorRuta.set(nodes, posiciones); }
    let g = posiciones.get(ordinal);
    if (!g) {
      const antes = nodes.filter(n => n.ordinal < ordinal);
      const desde = nodes.filter(n => n.ordinal >= ordinal);
      g = { actual: nodes.find(n => n.ordinal === ordinal),
        procesoAntesMin: sum(antes, stdMin), procesoRestanteMin: sum(desde, stdMin),
        procesoTotalMin: sum(nodes, stdMin),
        restanteH: sum(desde, n => (STATION_FLOW[n.station_code]?.waitBaseH ?? 0) + stdMin(n) / 60),
        // Algún paso por hacer sin tiempo en Configuración → Tiempos de producción: la ETA usa el estándar de la estación.
        estimacionIncompleta: desde.some(n => n.time_missing),
        ruta: nodes.map(n => n.station_code), estacionesAntes: antes.map(n => n.station_code) };
      posiciones.set(ordinal, g);
    }
    return g;
  };
  for (const u of apiUnits) {
    // Costura del servidor: solo UP entregadas de una preparación inmutable y
    // versionada. Sus tiempos terminan en delivered_at y no dependen de «ahora».
    // El motor de navegador y los llamadores sin esta costura siguen calculando.
    const estable=u.status==='entregada'?contexto.unidadesEntregadas?.get(u):null;
    if(estable){units.push(estable);continue;}
    const preparada=u.status!=='entregada'?contexto.unidadesActivas?.get(u):null;
    if(preparada){units.push(derivarUnidadActiva(preparada,now,PLAZOS));continue;}
    const order = ordersById[u.order_id] || null;
    const hermanas = porOrden[u.order_id];
    const nodes = rutas[`${u.route_code}@${u.route_version}#${u.catalog_item_id}`] || rutas[`${u.route_code}@${u.route_version}`] || [];
    const station = u.station_code;
    const stationIndex = STATION_INDEX[station] ?? 0;
    const cfg = STATION_FLOW[station] || {};
    const createdTs = new Date(u.submitted_at).getTime();
    const enteredTs = new Date(u.entered_at).getTime();
    const startedTs = u.started_at ? new Date(u.started_at).getTime() : null;
    const delivered = u.status === 'entregada';
    const deliveredTs = delivered && u.delivered_at ? new Date(u.delivered_at).getTime() : null;
    const finTs = deliveredTs ?? now;
    const flowAgeH = Math.max(0, (finTs - createdTs) / HOUR);
    const waitingHours = delivered ? 0 : round1(Math.max(0, ((startedTs ?? now) - enteredTs) / HOUR));
    const g = geometria(nodes, u.node_ordinal);
    const actual = g.actual;
    const processMin = actual ? stdMin(actual) : cfg.procesoMin ?? 0;
    const procesoAcumMin = delivered ? g.procesoTotalMin : g.procesoAntesMin + (startedTs ? Math.min(processMin, (now - startedTs) / 60000) : 0);
    const procesoRestanteMin = delivered ? 0 : g.procesoRestanteMin;
    // ETA estimada: espera base + minutos estándar de lo que falta de la ruta (desde ahora).
    const restanteH = delivered ? 0 : g.restanteH;
    const etaTs = delivered ? deliveredTs : now + restanteH * HOUR;
    const dueTs = finDeDia(u.committed_due_date);
    const bufferH = dueTs == null ? null : round1((dueTs - etaTs) / HOUR);
    let sla = 'ok';
    if (delivered) sla = dueTs == null || deliveredTs <= dueTs ? 'cumplido' : 'incumplido';
    else if (bufferH != null && bufferH < 0) sla = 'incumplido';
    else if (bufferH != null && umbralRiesgo != null && bufferH < umbralRiesgo) sla = 'en-riesgo';
    // Eficiencia de flujo estimada: minutos estándar procesados ÷ tiempo de ciclo en horas laborables.
    const horasLaborables = jornada ? Math.max(1, (flowAgeH / 24) * jornada) : null;
    const flowEfficiency = horasLaborables ? clamp(Math.round((procesoAcumMin / 60 / horasLaborables) * 100), 0, 100) : null;
    const paso = delivered || u.quality_status === 'aprobada' ? 'APROBADO' : u.quality_status === 'rechazada' ? 'RECHAZADO' : 'PENDIENTE';
    // Materiales: completos = el consumo registrado cubre la demanda y no queda material entregado por resolver (o no hay
    // demanda); «surtido» = entregado a la custodia de producción sin consumo suficiente; faltante = no hay existencia para surtir.
    const materialsComplete = !u.materials_status || u.materials_status === 'sin-demanda' || u.materials_status === 'consumido';
    const materialsShortage = u.materials_status === 'incompleto';
    const ncs = ncsPorUnidad[u.unit_id] || [];
    const reworkActivos = u.reworks_open;
    const pu = {
      id: u.code,
      uuid: u.unit_id,
      revision: u.revision,
      tipo: u.work_name,
      detalle: Number(u.quantity) > 1 ? `${Number(u.quantity)} ${u.unit}` : '',
      indexInOrder: hermanas.indexOf(u) + 1,
      totalInOrder: hermanas.length,
      orderId: u.order_id,
      orderCode: u.folio,
      dentista: u.dentist_name,
      doctorId: u.dentist_id,
      customerId: u.customer_id,
      clinicaId: u.customer_kind === 'clinic' ? u.customer_id : null,
      paciente: u.patient_reference,
      category: categoriaDeLinea(u.line_code),
      line: u.line_code,
      priority: u.priority,
      sede: u.site_code,
      monto: u.amount_share ?? null,
      station,
      stationKind: u.station_kind,
      stationIndex,
      nodeOrdinal: u.node_ordinal,
      nodeLabel: u.node_label,
      nodesTotal: u.nodes_total,
      routeCode: u.route_code,
      routeVersion: u.route_version,
      nodes,
      status: u.status,
      started: Boolean(startedTs),
      delivered,
      deliveredTs,
      createdTs,
      enteredTs,
      flowAgeDays: round1(flowAgeH / 24),
      leadTimeDays: round1(flowAgeH / 24),
      waitingHours,
      processMin: Math.round(processMin),
      capacidadConsumidaMin: Math.round(procesoAcumMin),
      capacidadRestanteMin: Math.round(procesoRestanteMin),
      flowEfficiency,
      retrabajos: u.reworks_total,
      reworkActivos,
      reworkRecords: [],
      regresos: u.returns_count,
      slaDays: dueTs == null ? null : round1((dueTs - createdTs) / DAY),
      dueTs,
      etaTs,
      bufferH,
      sla,
      estimacionIncompleta: !delivered && g.estimacionIncompleta,
      calidad: {
        paso,
        tieneNoConformidad: u.ncs_open > 0,
        ncIds: ncs.map((n) => n.code),
        ncAbiertas: u.ncs_open,
        materialsComplete,
        materialsShortage,
        materialsStatus: u.materials_status,
        evidenceCount: u.evidence_count,
        operator: u.last_technician || null,
        completedAt: u.station_kind === 'calidad' ? u.entered_at : null,
        decision: u.last_inspection ? { paso: u.last_inspection.outcome === 'aprobada' ? 'APROBADO' : 'RECHAZADO', at: u.last_inspection.at, intento: u.last_inspection.attempt } : null,
      },
      materiales: [],
      // Destajo: las participaciones las proyecta su módulo; aquí solo el recorrido de estaciones.
      destajo: { registros: [], pagables: 0, sinEvidencia: 0, estimado: 0, lineas: [], estacionesRecorridas: [...g.estacionesAntes], estacionesSinRegistro: [] },
      order,
      pendiente: false,
    };
    // La espera (194) la pone una persona con motivo: manda sobre el resto mientras dure.
    pu.espera = u.on_hold_at ? { desde: u.on_hold_at, motivo: u.hold_reason } : null;
    pu.estadoCodigo = delivered ? 'ENTREGADA'
      : u.on_hold_at ? 'EN_ESPERA'
      : reworkActivos > 0 ? 'RETRABAJO'
      : paso === 'RECHAZADO' || materialsShortage ? 'BLOQUEADA'
      : u.status === 'lista' ? 'COMPLETADA'
      : u.station_kind === 'calidad' ? 'INSPECCION'
      : startedTs ? 'EN_PROCESO'
      : 'EN_COLA';
    pu.estado = UP_ESTADOS[pu.estadoCodigo].label;
    pu.ruta = [...g.ruta];
    // Medición del flujo registrada por el servidor (visitas, inicio, proceso y ciclo) + minutos estándar de la ruta
    // (estos solo alimentan la estimación de respaldo).
    pu.eficiencia = unidadParaEficiencia(u, g.procesoTotalMin);
    pu.timeline = [];
    pu.historial = pu.timeline;
    pu.partidaRef = u.code;
    pu.ultimoEvento = u.last_event ? eventoDeUnidad(u.last_event, u.code) : null;
    if(delivered)contexto.unidadesEntregadas?.set(u,pu);
    else contexto.unidadesActivas?.set(u,{unidad:pu,procesoAntesMin:g.procesoAntesMin,procesoMin:processMin,restanteH,startedTs});
    units.push(pu);
  }
  // Trabajos de órdenes aún no incorporadas: entran al tablero como CREADA en la primera estación de su ruta.
  for (const w of pending) {
    const estable=contexto.unidadesPendientes?.get(w);
    if(estable){units.push(derivarUnidadPendiente(estable,now));continue;}
    const order = ordersById[w.order_id] || null;
    const r = routing[w.catalog_item_id];
    const nodes = r ? rutas[`${r.key}#${w.catalog_item_id}`] || rutas[r.key] || [] : [];
    const station = nodes[0]?.station_code ?? STATIONS[0]?.id;
    const createdTs = new Date(w.submitted_at).getTime();
    const dueTs = finDeDia(w.committed_due_date);
    const units0 = {
      id: `${w.folio}·T${w.position ?? 1}`,
      uuid: null,
      tipo: w.work_name,
      detalle: w.review_status === 'revisada_conforme' ? 'Aprobada · pendiente de incorporar' : w.review_status === 'requiere_correccion' ? 'En revisión · requiere corrección' : 'En revisión',
      indexInOrder: 1,
      totalInOrder: 1,
      orderId: w.order_id,
      orderCode: w.folio,
      dentista: w.dentist_name,
      doctorId: order?.doctorId ?? null,
      customerId: order?.customerId ?? null,
      clinicaId: order?.clinicaId ?? null,
      paciente: w.patient_reference,
      category: categoriaDeLinea(r?.line_code),
      line: r?.line_code ?? null,
      priority: w.priority,
      sede: order?.sede ?? null,
      monto: null,
      station,
      stationKind: 'operativa',
      stationIndex: STATION_INDEX[station] ?? 0,
      nodes,
      status: 'pendiente',
      started: false,
      delivered: false,
      deliveredTs: null,
      createdTs,
      enteredTs: createdTs,
      flowAgeDays: round1(Math.max(0, now - createdTs) / DAY),
      leadTimeDays: round1(Math.max(0, now - createdTs) / DAY),
      waitingHours: 0,
      processMin: 0,
      capacidadConsumidaMin: 0,
      capacidadRestanteMin: Math.round(sum(nodes, stdMin)),
      flowEfficiency: 0,
      retrabajos: 0,
      reworkActivos: 0,
      reworkRecords: [],
      regresos: 0,
      slaDays: null,
      dueTs,
      etaTs: null,
      bufferH: null,
      sla: 'ok',
      estimacionIncompleta: nodes.some(n => n.time_missing),
      calidad: { paso: 'PENDIENTE', tieneNoConformidad: false, ncIds: [], ncAbiertas: 0, materialsComplete: true, materialsShortage: false, materialsStatus: null, evidenceCount: 0, operator: null, completedAt: null, decision: null },
      materiales: [],
      destajo: { registros: [], pagables: 0, sinEvidencia: 0, estimado: 0, lineas: [], estacionesRecorridas: [], estacionesSinRegistro: [] },
      order,
      pendiente: true,
      estadoCodigo: 'CREADA',
      estado: UP_ESTADOS.CREADA.label,
      ruta: nodes.map((n) => n.station_code),
      timeline: [],
      historial: [],
      partidaRef: null,
      ultimoEvento: null,
    };
    contexto.unidadesPendientes?.set(w,units0);
    units.push(units0);
  }
  return units;
};

const activeUnits = (units) => units.filter((u) => !u.delivered && STATION_INDEX[u.station] != null);

// Trabajo en Proceso (definición oficial): solo estos estados cuentan.
// Excluye CREADA (aún no entra al flujo), COMPLETADA y ENTREGADA.
const WIP_ESTADOS = ['EN_COLA', 'ASIGNADA', 'EN_PROCESO', 'INSPECCION', 'RETRABAJO', 'BLOQUEADA', 'EN_ESPERA'];
const esTrabajoEnProceso = (u) => WIP_ESTADOS.includes(u.estadoCodigo);
const wipUnits = (units) => activeUnits(units).filter(esTrabajoEnProceso);

// ── Métricas por estación ──────────────────────────────────────────────────
// ── Definiciones oficiales de capacidad (horizonte: hoy, por estación) ─────
//   Capacidad Total      = UP máximas procesables en el día (configuración `produccion.capacidad`).
//   Capacidad Utilizada  = UP ya consumidas (procesadas hoy, hechos) + comprometidas (en proceso en la estación).
//   Capacidad Disponible = Total − Utilizada. Es negativa cuando hay Sobrecapacidad.
//   Capacidad Reservada  = parte de la Disponible asignada a UP que llegarán desde la estación anterior
//                          (0 cuando no hay Disponible).
//   Capacidad Libre      = Disponible − Reservada.
//   Utilización %        = Utilizada ÷ Total × 100. Si supera 100 % hay Sobrecapacidad (= −Disponible).
// Las dos identidades se cumplen siempre, también en sobrecapacidad:
//   Total = Utilizada + Disponible   ·   Disponible = Libre + Reservada
//
// Saturación = nivel de la Utilización según los umbrales configurados (`produccion.restricciones`).
const nivelSaturacion = (utilization) => {
  const t = RESTRICCIONES.saturacion;
  if (!t) return { id: 'pendiente', label: 'Sin umbrales (configuración pendiente)', tone: 'slate' };
  if (utilization > t.saturada) return { id: 'sobrecapacidad', label: 'Sobrecapacidad', tone: 'red' };
  if (utilization === t.saturada) return { id: 'saturada', label: 'Saturada', tone: 'red' };
  if (utilization >= t.alta) return { id: 'alta', label: 'Alta', tone: 'amber' };
  if (utilization >= t.normal) return { id: 'normal', label: 'Normal', tone: 'emerald' };
  return { id: 'baja', label: 'Baja', tone: 'sky' };
};
const computeStationMetrics = (units) => {
  const live = activeUnits(units);
  const enProceso = live.filter(esTrabajoEnProceso);
  const costos = FLOW_COSTS;
  const rows = STATIONS.map((s) => {
    const cfg = STATION_FLOW[s.id] || { capacityUnitsDay: 0, processedToday: 0, procesoMin: 0, waitBaseH: 0, headcount: 0, turno: '—' };
    const inStation = live.filter((u) => u.station === s.id);
    const wipUnitsHere = enProceso.filter((u) => u.station === s.id);
    const wip = wipUnitsHere.length;
    const waitH = wip ? wipUnitsHere.reduce((a, u) => a + u.waitingHours, 0) / wip : 0;
    const processMin = wip ? wipUnitsHere.reduce((a, u) => a + u.processMin, 0) / wip : cfg.procesoMin;
    const capacityTotal = cfg.capacityUnitsDay || 0;
    const processedToday = cfg.processedToday || 0;
    const utilizada = processedToday + wip;
    const disponible = capacityTotal - utilizada;
    const sobrecapacidad = Math.max(0, -disponible);
    // UP que llegarán a esta estación: las en proceso cuyo SIGUIENTE nodo de ruta está aquí, más los trabajos por
    // incorporar que esperan en ella (CREADA, aún sin entrar al flujo).
    const incoming = enProceso.filter((u) => u.nodes?.find((n) => n.ordinal === u.nodeOrdinal + 1)?.station_code === s.id).length
      + inStation.filter((u) => u.pendiente).length;
    const reservada = Math.min(Math.max(0, disponible), incoming);
    const libre = disponible - reservada;
    const utilization = Math.round((utilizada / Math.max(capacityTotal, 1)) * 100);
    const saturacion = nivelSaturacion(utilization);
    const flowEff = wip ? Math.round((processMin / 60 / Math.max(waitH + processMin / 60, 0.01)) * 100) : null;
    const slaRisk = inStation.filter((u) => u.sla !== 'ok').length;
    const retrabajos = inStation.reduce((a, u) => a + u.retrabajos, 0);
    return {
      unidadesEnEstacion: inStation.length,
      incoming,
      sobrecapacidad,
      capacityFree: libre,
      motivoSobrecapacidad: sobrecapacidad > 0
        ? `${processedToday} procesadas hoy + ${wip} en proceso = ${utilizada} UP utilizadas frente a ${capacityTotal} UP de capacidad total: exceso de ${sobrecapacidad} UP que no alcanzan a procesarse hoy`
        : null,
      id: s.id,
      label: s.label,
      index: s.index,
      icon: s.icon,
      tile: s.tile,
      bar: s.bar,
      kind: s.kind,
      responsable: responsableDeEstacion(s.id),
      headcount: cfg.headcount,
      turno: cfg.turno,
      wip,
      waitH: round1(waitH),
      processMin: Math.round(processMin || 0),
      capacityTotal,
      processedToday,
      load: utilizada,
      capacityUsed: utilizada,
      capacityReserved: reservada,
      capacityAvailable: disponible,
      utilization,
      saturacion,
      flowEff,
      slaRisk,
      retrabajos,
      units: inStation,
      configurada: Boolean(STATION_FLOW[s.id]),
    };
  });

  // Constraint Score (0–100): combinación normalizada de saturación, espera, participación de trabajo en proceso
  // y riesgo de entrega, con los pesos configurados. Lógica TOC: la restricción es la estación que más limita.
  const pesos = RESTRICCIONES.pesos;
  const maxSat = Math.max(...rows.map((r) => r.utilization), 1);
  const maxWait = Math.max(...rows.map((r) => r.waitH), 0.1);
  const totalWip = Math.max(rows.reduce((a, r) => a + r.wip, 0), 1);
  const maxRisk = Math.max(...rows.map((r) => r.slaRisk), 1);
  for (const r of rows) {
    // Sin pesos configurados (produccion.restricciones) no hay puntaje: no se suponen pesos (DEF-05).
    const score = pesos ?
      pesos.utilizacion * (r.utilization / maxSat) +
      pesos.espera * (r.waitH / maxWait) +
      pesos.wip * (r.wip / totalWip) * (STATIONS.length / 2) +
      pesos.riesgo * (r.slaRisk / maxRisk) : null;
    r.constraintScore = score == null ? null : Math.round(clamp(score, 0, 100));
    // Cost of Delay (estimación con costos de referencia): UP excedentes × costo/día + horas de espera × costo WIP. Las UP en
    // riesgo no suman: el costo esperado de su retraso no está configurado (antes se suponía medio día por UP, DEF-05).
    const excess = Math.max(0, r.wip - r.capacityTotal);
    r.costOfDelay = costos.disponible
      ? Math.round(excess * costos.costoDemoraPorPUDia + r.wip * r.waitH * costos.costoHoraEsperaWIP)
      : null;
    r.prioridad = r.constraintScore == null ? null : r.constraintScore >= 75 ? 'critica' : r.constraintScore >= 50 ? 'alta' : r.constraintScore >= 30 ? 'media' : 'baja';
    r.accion = (CONSTRAINT_ACTIONS[r.id] || [])[0] || null;
  }
  return rows;
};

// ── Restricción activa (TOC) ───────────────────────────────────────────────
const computeActiveConstraint = (stationMetrics) => {
  // Sin puntaje configurado no se señala restricción (configuración pendiente).
  if (!RESTRICCIONES.pesos) return null;
  const sorted = [...stationMetrics].sort((a, b) => b.constraintScore - a.constraintScore);
  const c = sorted[0];
  if (!c) return null;
  const costos = FLOW_COSTS;
  // Impacto en throughput: unidades/día que el sistema deja de entregar porque la restricción no alcanza la demanda.
  const demand = c.load;
  const impactoUnidadesDia = -Math.max(0, demand - c.capacityTotal);
  const horasPerdidasDia = PLAZOS.jornadaH ? Math.max(0, (c.load - c.capacityTotal) / Math.max(c.capacityTotal, 1)) * PLAZOS.jornadaH : null;
  const costoEstimado = costos.disponible && horasPerdidasDia != null
    ? Math.round(Math.abs(impactoUnidadesDia) * costos.margenPromedioPU + horasPerdidasDia * costos.costoHoraRestriccion + (c.costOfDelay || 0))
    : null;
  return {
    ...c,
    impactoUnidadesDia,
    costoEstimado,
    acciones: CONSTRAINT_ACTIONS[c.id] || [],
    siguiente: sorted[1] || null,
  };
};

// ── Eficiencia de Flujo (periodo) ──────────────────────────────────────────
// Ventanas: los últimos 7 días del historial (zona del laboratorio, incluye hoy) y los 7 anteriores, igual que los demás
// indicadores de 7 días. Cada UP entregada se ubica por su día de entrega calculado en el servidor.
const ventanasEficiencia = () => ({
  dias: FLOW_HISTORY.slice(-7).map((d) => d.iso),
  diasPrevios: FLOW_HISTORY.slice(-14, -7).map((d) => d.iso),
});
const unidadesEficiencia = (units) => units.filter((u) => u.eficiencia).map((u) => u.eficiencia);
const flowEfficiencyKpi = (units) => kpiEficienciaFlujo({ unidades: unidadesEficiencia(units), ...ventanasEficiencia(), jornadaH: PLAZOS.jornadaH });
// Serie diaria (medida y estimada por separado) para Producción › Analítica de flujo.
const flowEfficiencyTrend = (units) =>
  serieEficiencia(unidadesEficiencia(units), FLOW_HISTORY.map((d) => d.iso), PLAZOS.jornadaH)
    .map((p, i) => ({ ...p, day: FLOW_HISTORY[i]?.day ?? p.iso }));

// ── KPIs ejecutivos ────────────────────────────────────────────────────────
// `periodo`: agregados reales de los últimos 7 días frente a los 7 anteriores (lib/operacion.js).
const computeExecutiveKpis = (units, stationMetrics, capacity, periodo = {}) => {
  const live = activeUnits(units);
  const enProceso = live.filter(esTrabajoEnProceso);
  const wip = enProceso.length;
  const throughput = stationMetrics.find((r) => r.kind === 'entrega')?.processedToday ?? 0;
  const capacityUtilization = capacity.utilization;
  // Sin umbral de riesgo configurado no se puede decir qué UP están en riesgo (configuración pendiente).
  const slaRisk = PLAZOS.umbralRiesgoH == null ? null : live.filter((u) => u.sla !== 'ok').length;
  const reworkPct = enProceso.length ? round1((enProceso.filter((u) => u.estadoCodigo === 'RETRABAJO').length / enProceso.length) * 100) : 0;
  const duwot = periodo.throughputDia ? round1(wip / periodo.throughputDia) : null; // Ley de Little: WIP / producción diaria media
  const precision = kpiPrecisionPronostico(FORECAST_ACCURACY, FORECAST_ESTADO);
  const eficiencia = flowEfficiencyKpi(units);
  const d = (a, b) => (a == null || b == null ? null : round1(a - b));
  return [
    { id: 'throughput', label: 'Producción Diaria', short: 'Producción Diaria', value: throughput, display: `${throughput} UP`, unit: 'UP', delta: d(throughput, periodo.throughputAyer), good: 'up', hint: 'UP entregadas hoy (cierre de la estación Entrega)' },
    { id: 'otd', label: 'Entregas a Tiempo', short: 'Entregas a Tiempo', value: periodo.otd ?? null, display: periodo.otd == null ? '—' : `${periodo.otd}%`, delta: d(periodo.otd, periodo.otdPrev), good: 'up', hint: 'UP entregadas en o antes de su Fecha Compromiso, últimos 7 días' },
    { id: 'leadTime', label: 'Tiempo de Ciclo', short: 'Tiempo de Ciclo', value: periodo.leadTime ?? null, display: periodo.leadTime == null ? '—' : `${periodo.leadTime} días`, unit: 'días', delta: d(periodo.leadTime, periodo.leadTimePrev), good: 'down', hint: 'Promedio ingreso → entrega de las UP entregadas, últimos 7 días' },
    { id: 'flowEff', label: eficiencia.label, short: 'Eficiencia', value: eficiencia.value, display: eficiencia.display, delta: eficiencia.delta, good: 'up', hint: eficiencia.hint,
      fuente: eficiencia.fuente, cobertura: eficiencia.cobertura,
      sub: eficiencia.fuente === 'medida' ? `Medida · ${eficiencia.medida.upMedidas} de ${eficiencia.medida.upEntregadas} UP` : eficiencia.fuente === 'estimada' ? 'Estimación · minutos estándar' : 'Sin datos' },
    { id: 'rework', label: 'Retrabajo', short: 'Retrabajo', value: reworkPct, display: `${reworkPct}%`, delta: null, good: 'down', hint: '% del Trabajo en Proceso con estado Retrabajo (ahora)' },
    { id: 'wip', label: 'Trabajo en Proceso', short: 'Trabajo en Proceso', value: wip, display: `${wip} UP`, unit: 'UP', delta: d(wip, periodo.wipAyer), good: 'down', hint: 'UP en estados En cola, Asignada, En proceso, Inspección, Retrabajo o Bloqueada (no incluye Creada, Completada ni Entregada)' },
    { id: 'capacity', label: 'Utilización', short: 'Utilización', value: capacityUtilization, display: `${capacityUtilization}%`, delta: null, good: 'flat', hint: `Capacidad Utilizada ${capacity.used} ÷ Capacidad Total ${capacity.total} UP × 100 (todas las estaciones, hoy)` },
    { id: 'slaRisk', label: 'Riesgo de Entrega', short: 'Riesgo de Entrega', value: slaRisk, display: slaRisk == null ? '—' : `${slaRisk} UP`, unit: 'UP', delta: null, good: 'down', hint: `UP no entregadas con Buffer Disponible menor a ${PLAZOS.umbralRiesgoH ?? '—'} h o con Fecha Compromiso ya incumplida`, tone: slaRisk > 0 ? 'danger' : 'ok' },
    { id: 'duwot', label: 'Días de Trabajo en Proceso', short: 'Días TEP', value: duwot, display: duwot == null ? '—' : `${duwot} días`, unit: 'días', delta: null, good: 'down', hint: 'Trabajo en proceso ÷ producción diaria media de 7 días (Ley de Little)' },
    { id: 'forecast', label: 'Precisión del Pronóstico', short: 'Pronóstico', value: precision.value, display: precision.display, delta: null, good: 'up', hint: precision.hint,
      sub: precision.sub },
  ];
};

// ── Motor de Riesgo de Entrega ──────────────────────────────────────────────
const computeSla = (units, stationMetrics) => {
  const live = activeUnits(units).filter((u) => !u.pendiente);
  const atRisk = live.filter((u) => u.sla !== 'ok').sort((a, b) => (a.bufferH ?? 0) - (b.bufferH ?? 0));
  const ordersAtRisk = Object.values(
    atRisk.reduce((acc, u) => {
      if (!acc[u.orderCode]) acc[u.orderCode] = { orderCode: u.orderCode, orderId: u.orderId, paciente: u.paciente, dentista: u.dentista, units: [], worstBuffer: u.bufferH, dueTs: u.dueTs };
      acc[u.orderCode].units.push(u);
      acc[u.orderCode].worstBuffer = Math.min(acc[u.orderCode].worstBuffer, u.bufferH);
      return acc;
    }, {}),
  ).sort((a, b) => a.worstBuffer - b.worstBuffer);

  // Capacidad comprometida: minutos estándar pendientes de las UP en riesgo vs capacidad diaria en minutos.
  const committedMin = atRisk.reduce((a, u) => a + u.capacidadRestanteMin, 0);
  const dailyCapacityMin = stationMetrics.reduce((a, r) => a + r.capacityTotal * (STATION_FLOW[r.id]?.procesoMin || 0), 0);
  const committedPct = Math.round((committedMin / Math.max(dailyCapacityMin, 1)) * 100);

  // Predicción de incumplimiento: UP cuya ETA ya excede el compromiso + las que caerían con buffer bajo el umbral.
  // Sin umbral de incumplimiento configurado, la predicción queda pendiente; las ya incumplidas se cuentan igual.
  const umbral = PLAZOS.umbralIncumplimientoH ?? null;
  const incumplidas = live.filter((u) => u.sla === 'incumplido').length;
  const predichas = umbral == null ? null : live.filter((u) => u.sla === 'en-riesgo' && u.bufferH < umbral).length;
  const total = predichas == null ? null : incumplidas + predichas;
  const prediccion = { incumplidas, predichas, total, probabilidad: total == null ? null : live.length ? Math.round((total / live.length) * 100) : 0, umbral };

  // UP con algún paso por hacer sin tiempo en Configuración → Tiempos de producción: su ETA usa el estándar de la estación.
  const incompletas = live.filter((u) => u.estimacionIncompleta).length;

  return { atRisk, ordersAtRisk, committedMin, committedPct, prediccion, live, incompletas };
};

// ── Capacity Engine ────────────────────────────────────────────────────────
const computeCapacity = (stationMetrics) => {
  const total = sum(stationMetrics, (r) => r.capacityTotal);
  const used = sum(stationMetrics, (r) => r.capacityUsed);
  const available = total - used;
  const reserved = sum(stationMetrics, (r) => r.capacityReserved);
  const free = available - reserved;
  const sobrecapacidad = sum(stationMetrics, (r) => r.sobrecapacidad);
  const estacionesSobrecargadas = stationMetrics
    .filter((r) => r.sobrecapacidad > 0)
    .map((r) => ({ id: r.id, label: r.label, exceso: r.sobrecapacidad, utilization: r.utilization, motivo: r.motivoSobrecapacidad }));
  const utilization = Math.round((used / Math.max(total, 1)) * 100);
  return { total, used, available, reserved, free, sobrecapacidad, estacionesSobrecargadas, utilization, saturacion: nivelSaturacion(utilization) };
};

// ── Pronóstico (horizonte: próxima semana, días hábiles configurados) ─────
//   Capacidad Próxima Semana = la estación de menor capacidad limita una línea en serie → su capacidad diaria ×
//     días hábiles.
//   Producción Esperada = mín(carga de la estación limitante, capacidad efectiva), donde
//       carga              = Trabajo en Proceso actual en ella + carga conocida que llegará (UP en curso aguas arriba
//                            y trabajos por incorporar cuya ruta pasa por ella)
//       capacidad efectiva = Capacidad Próxima Semana − capacidad que consume el retrabajo
//       retrabajo          = Capacidad Próxima Semana × (UP en RETRABAJO ÷ Trabajo en Proceso)
//   Por construcción Producción Esperada ≤ Capacidad Próxima Semana y Brecha = Retrabajo + Carga insuficiente.
let DIAS_HABILES_SEMANA = null;
const computeForecast = (units, stationMetrics, constraint, calidad) => {
  // Sin días hábiles configurados (produccion.plazos) no hay pronóstico semanal: no se suponen 5 (DEF-05).
  DIAS_HABILES_SEMANA = PLAZOS.diasHabiles ?? null;
  const dias = DIAS_HABILES_SEMANA;
  const live = activeUnits(units);
  const enProceso = live.filter(esTrabajoEnProceso);
  const vacio = { limitante: null, capacidadDiaria: 0, capacidadSemana: 0, enRetrabajo: 0, reworkShare: 0, perdidaRetrabajo: 0, capacidadEfectiva: 0,
    cargaLimitante: 0, cargaInsuficiente: 0, demandaNoAtendida: 0, produccionEsperada: 0, brecha: 0, brechaPct: 0, significativa: false,
    factores: [], pasos: [], porEstacion: [], dias: [], diasHabiles: dias };
  if (!dias) return { ...vacio, pendiente: 'Configuración pendiente: días hábiles por semana (Configuración › Plazos de producción).' };
  if (!stationMetrics.length) return vacio;
  const limitante = [...stationMetrics].sort((a, b) => a.capacityTotal - b.capacityTotal || b.constraintScore - a.constraintScore)[0];
  const capacidadDiaria = limitante.capacityTotal;
  const capacidadSemana = capacidadDiaria * dias;

  const enRetrabajo = enProceso.filter((u) => u.estadoCodigo === 'RETRABAJO').length;
  const reworkShare = enProceso.length ? enRetrabajo / enProceso.length : 0;
  const perdidaRetrabajo = Math.round(capacidadSemana * reworkShare);
  const capacidadEfectiva = capacidadSemana - perdidaRetrabajo;

  const porEstacion = stationMetrics.map((r) => {
    const demanda = CAPACITY_FORECAST.reduce((a, d) => a + (d[r.id] || 0), 0);
    const capacidad = r.capacityTotal * dias;
    const carga = r.wip + demanda;
    const utilizacion = Math.round((carga / Math.max(capacidad, 1)) * 100);
    return { id: r.id, label: r.label, tep: r.wip, demanda, carga, capacidad, utilizacion, saturacion: nivelSaturacion(utilizacion) };
  });
  const lim = porEstacion.find((p) => p.id === limitante.id);
  const produccionEsperada = Math.max(0, Math.min(lim.carga, capacidadEfectiva));
  const cargaInsuficiente = capacidadEfectiva - produccionEsperada;
  const demandaNoAtendida = Math.max(0, lim.carga - capacidadEfectiva);
  const brecha = capacidadSemana - produccionEsperada;
  const brechaPct = Math.round((brecha / Math.max(capacidadSemana, 1)) * 100);
  const diasSerie = CAPACITY_FORECAST.map((d) => ({ day: d.day, demanda: d[limitante.id] || 0, capacidad: capacidadDiaria }));

  const alta = RESTRICCIONES.saturacion?.alta ?? null;
  const saturadas = alta == null ? [] : porEstacion.filter((p) => p.utilizacion >= alta).sort((a, b) => b.utilizacion - a.utilizacion);
  const bloqueadasMaterial = live.filter((u) => u.estadoCodigo === 'BLOQUEADA' && u.calidad.materialsShortage).length;
  const ncAbiertas = calidad?.ncAbiertas ?? 0;
  const factores = [
    {
      id: 'restricciones', label: 'Restricciones', activo: true, valor: `${capacidadDiaria} UP/día`,
      detalle: `${limitante.label} tiene la menor capacidad (${capacidadDiaria} UP/día × ${dias} días = ${capacidadSemana} UP): fija el techo del sistema`
        + (constraint && constraint.id !== limitante.id ? `. Restricción activa hoy: ${constraint.label}` : ''),
    },
    {
      id: 'capacidad', label: 'Falta de capacidad', activo: demandaNoAtendida > 0, valor: `${demandaNoAtendida} UP`,
      detalle: demandaNoAtendida > 0
        ? `Carga en ${limitante.label} ${lim.carga} UP (${lim.tep} en proceso + ${lim.demanda} por llegar) > capacidad efectiva ${capacidadEfectiva} UP: ${demandaNoAtendida} UP pasan a la semana siguiente`
        : `La capacidad efectiva (${capacidadEfectiva} UP) cubre la carga conocida (${lim.carga} UP)`,
    },
    {
      id: 'saturacion', label: 'Saturación', activo: saturadas.length > 0, valor: `${saturadas.length} est.`,
      detalle: alta == null ? 'Sin umbrales de saturación configurados (configuración pendiente)'
        : saturadas.length
          ? `Utilización prevista ≥ ${alta} %: ${saturadas.map((p) => `${p.label} ${p.utilizacion}%`).join(' · ')}`
          : `Ninguna estación con utilización prevista ≥ ${alta} %`,
    },
    {
      id: 'materiales', label: 'Riesgo de materiales', activo: bloqueadasMaterial > 0, valor: `${bloqueadasMaterial} UP`,
      detalle: bloqueadasMaterial > 0 ? 'UP con material faltante (sin existencia para surtir): Calidad no puede liberarlas sin justificación' : 'Sin UP con material faltante',
    },
    {
      id: 'calidad', label: 'Riesgo de calidad', activo: enRetrabajo > 0 || ncAbiertas > 0, valor: perdidaRetrabajo > 0 ? `−${perdidaRetrabajo} UP` : '0 UP',
      detalle: `${enRetrabajo} UP en retrabajo (${round1(reworkShare * 100)} % del Trabajo en Proceso) consumen ${perdidaRetrabajo} UP de capacidad · ${ncAbiertas} UP con no conformidad abierta`,
    },
  ];
  const pasos = [
    { id: 'capacidad', label: 'Capacidad próxima semana', valor: capacidadSemana, tipo: 'base' },
    { id: 'retrabajo', label: 'Retrabajo (riesgo de calidad)', valor: -perdidaRetrabajo, tipo: 'resta' },
    { id: 'carga', label: `Carga insuficiente en ${limitante.label}`, valor: -cargaInsuficiente, tipo: 'resta' },
    { id: 'esperada', label: 'Producción esperada', valor: produccionEsperada, tipo: 'total' },
  ];
  return {
    limitante: { id: limitante.id, label: limitante.label },
    capacidadDiaria,
    capacidadSemana,
    enRetrabajo,
    reworkShare,
    perdidaRetrabajo,
    capacidadEfectiva,
    cargaLimitante: lim.carga,
    cargaInsuficiente,
    demandaNoAtendida,
    produccionEsperada,
    brecha,
    brechaPct,
    significativa: brechaPct >= 5 || demandaNoAtendida > 0,
    factores,
    pasos,
    porEstacion,
    dias: diasSerie,
    diasHabiles: dias,
  };
};

// ── Validación operacional: ninguna métrica se presenta si se contradice ───
const validateModel = (m) => {
  const checks = [];
  const add = (grupo, regla, ok, detalle) => checks.push({ grupo, regla, ok: !!ok, detalle });
  const pct = (a, b) => Math.round((a / Math.max(b, 1)) * 100);
  const c = m.capacity;
  add('Capacidad', 'Total = Utilizada + Disponible · Sistema', c.total === c.used + c.available, `${c.total} = ${c.used} + (${c.available})`);
  add('Capacidad', 'Disponible = Libre + Reservada · Sistema', c.available === c.free + c.reserved, `${c.available} = ${c.free} + ${c.reserved}`);
  add('Capacidad', 'Utilización = Utilizada ÷ Total × 100 · Sistema', c.utilization === pct(c.used, c.total), `${c.used} ÷ ${c.total} = ${c.utilization}%`);
  for (const r of m.stations) {
    add('Capacidad', `Total = Utilizada + Disponible · ${r.label}`, r.capacityTotal === r.capacityUsed + r.capacityAvailable, `${r.capacityTotal} = ${r.capacityUsed} + (${r.capacityAvailable})`);
    add('Capacidad', `Disponible = Libre + Reservada · ${r.label}`, r.capacityAvailable === r.capacityFree + r.capacityReserved, `${r.capacityAvailable} = ${r.capacityFree} + ${r.capacityReserved}`);
    add('Capacidad', `Utilización y Sobrecapacidad · ${r.label}`, r.utilization === pct(r.capacityUsed, r.capacityTotal) && (r.capacityUsed > r.capacityTotal) === (r.sobrecapacidad > 0), `${r.capacityUsed} ÷ ${r.capacityTotal} = ${r.utilization}%${r.sobrecapacidad ? ` · sobrecapacidad ${r.sobrecapacidad} UP` : ''}`);
  }
  const kpi = (id) => m.kpis.find((k) => k.id === id)?.value;
  const wipEstados = activeUnits(m.units).filter(esTrabajoEnProceso).length;
  const wipEstaciones = m.stations.reduce((a, r) => a + r.wip, 0);
  add('Trabajo en Proceso', 'Indicador = UP en estados oficiales = Σ estaciones', kpi('wip') === wipEstados && wipEstados === wipEstaciones, `${kpi('wip')} = ${wipEstados} = ${wipEstaciones}`);
  add('Trabajo en Proceso', 'No incluye Completada ni Entregada', !m.units.some((u) => esTrabajoEnProceso(u) && (u.estadoCodigo === 'COMPLETADA' || u.estadoCodigo === 'ENTREGADA')), `${WIP_ESTADOS.length} estados oficiales`);
  if (kpi('slaRisk') != null) add('Riesgo de Entrega', 'Indicador = Σ por estación', kpi('slaRisk') === m.stations.reduce((a, r) => a + r.slaRisk, 0), `${kpi('slaRisk')} UP`);
  const entrega = m.stations.find((r) => r.kind === 'entrega');
  add('Producción Diaria', 'Indicador = UP procesadas hoy en Entrega', kpi('throughput') === (entrega?.processedToday ?? 0), `${kpi('throughput')} = ${entrega?.processedToday ?? 0}`);
  add('Utilización', 'Indicador = Utilización del sistema', kpi('capacity') === c.utilization, `${kpi('capacity')}% = ${c.utilization}%`);
  const ncUnidades = m.units.filter((u) => u.calidad.tieneNoConformidad && !u.delivered).length;
  const ncRegistros = m.calidad.ncRegistros || [];
  const unidadesConNcRegistrada = new Set(ncRegistros.filter((nc) => nc.unidadActiva).map((nc) => nc.upId)).size;
  add('Calidad', 'UP activas con NC pendiente = UP con registros abiertos visibles', ncUnidades === unidadesConNcRegistrada, `${ncUnidades} = ${unidadesConNcRegistrada}`);
  const p = m.pronostico;
  if (p.limitante) {
    add('Pronóstico', 'Producción Esperada ≤ Capacidad Próxima Semana', p.produccionEsperada <= p.capacidadSemana, `${p.produccionEsperada} ≤ ${p.capacidadSemana}`);
    add('Pronóstico', 'Brecha = Retrabajo + Carga insuficiente', p.brecha === p.perdidaRetrabajo + p.cargaInsuficiente, `${p.brecha} = ${p.perdidaRetrabajo} + ${p.cargaInsuficiente}`);
  }
  const fallas = checks.filter((x) => !x.ok);
  if (fallas.length && typeof console !== 'undefined') console.warn('[LABDEN] Validación operacional con inconsistencias:', fallas);
  return { checks, ok: fallas.length === 0, fallas };
};

// ── Flow Analytics ─────────────────────────────────────────────────────────
const flowTrends = () => FLOW_HISTORY;

const constraintTrend = () =>
  FLOW_HISTORY.filter((d) => d.constraint).map((d) => ({ day: d.day, station: d.constraint, label: stationLabel(d.constraint) }));

// ── Agrupación por estación para el tablero ────────────────────────────────
const PRIORITY_WEIGHT = { urgente: 0, alta: 1, normal: 2 };
// Columnas del tablero. Las UP entregadas solo llegan aquí si el tablero las muestra (`produccion.tablero.mostrar_entregadas`):
// van al final de su estación y solo se consultan.
const groupUnitsByStation = (units) => {
  const map = {};
  for (const s of STATIONS) map[s.id] = [];
  for (const u of units.filter((x) => STATION_INDEX[x.station] != null)) map[u.station]?.push(u);
  for (const s of STATIONS) {
    map[s.id].sort((a, b) => {
      if (a.delivered !== b.delivered) return a.delivered ? 1 : -1;
      // Las UP en flujo antes que los trabajos por incorporar; incumplidas/en riesgo primero, prioridad, mayor espera.
      if (a.pendiente !== b.pendiente) return a.pendiente ? 1 : -1;
      const sa = a.sla === 'ok' ? 1 : 0;
      const sb = b.sla === 'ok' ? 1 : 0;
      if (sa !== sb) return sa - sb;
      const pa = PRIORITY_WEIGHT[a.priority] ?? 2;
      const pb = PRIORITY_WEIGHT[b.priority] ?? 2;
      if (pa !== pb) return pa - pb;
      return b.waitingHours - a.waitingHours;
    });
  }
  return map;
};

const SLA_META = {
  cancelada: {label:'Cancelada',chip:'border-slate-200 bg-slate-50 text-slate-700',dot:'bg-slate-500'},
  ok: { label: 'En tiempo', chip: 'border-emerald-200 bg-emerald-50 text-emerald-700', dot: 'bg-emerald-500' },
  'en-riesgo': { label: 'En riesgo', chip: 'border-amber-200 bg-amber-50 text-amber-800', dot: 'bg-amber-500' },
  incumplido: { label: 'Incumplido', chip: 'border-red-200 bg-red-50 text-red-700', dot: 'bg-red-500' },
  cumplido: { label: 'Cumplido', chip: 'border-emerald-200 bg-emerald-50 text-emerald-700', dot: 'bg-emerald-500' },
};

const scoreTone = (score) =>
  score == null ? 'slate' : score >= 75 ? 'red' : score >= 50 ? 'amber' : score >= 30 ? 'sky' : 'emerald';

// ── Métricas de Calidad derivadas de las UP (fuente única de verdad) ──────
const computeQualityMetrics = (units) => {
  const by = (code) => units.filter((u) => u.estadoCodigo === code).length;
  return {
    pendientesInspeccion: by('INSPECCION'),
    retrabajosActivos: by('RETRABAJO'),
    bloqueadas: by('BLOQUEADA'),
    liberadas: units.filter((u) => !u.pendiente && u.calidad.paso === 'APROBADO').length,
    listasLogistica: by('COMPLETADA'),
    entregadas: by('ENTREGADA'),
    ncAbiertas: units.filter((u) => u.calidad.tieneNoConformidad && !u.delivered).length,
    porEstado: Object.fromEntries(Object.keys(UP_ESTADOS).map((c) => [c, by(c)])),
  };
};

// Historial consolidado de Calidad: lo construye la pestaña Historial con /calidad (inspecciones, NC, retrabajos).
const historialDesdeUnidades = (units) => {
  const out = [];
  for (const u of units) {
    for (const ev of u.timeline) {
      out.push({ id: ev.id, unitId: u.id, partidaId: u.id, type: 'revisión', actor: ev.user || 'Sistema', date: fmtClock(ev.ts), ts: ev.ts, action: ev.label, detail: ev.detail, station: ev.station });
    }
  }
  return out.sort((a, b) => b.ts - a.ts);
};

// Vista "partida" de una UP para las pantallas de Calidad (Inspección).
const partidaDesdeUnidad = (u) => {
  const prev = u.nodes?.filter((n) => n.ordinal < u.nodeOrdinal).at(-1);
  const enCalidad = u.stationKind === 'calidad';
  const qualityStatus = u.calidad.paso === 'APROBADO' ? 'liberada' : u.calidad.paso === 'RECHAZADO' ? 'rechazada' : enCalidad ? 'en-inspeccion' : 'pendiente';
  return {
    id: u.id,
    upId: u.id,
    uuid: u.uuid,
    revision: u.revision,
    partidaRef: u.partidaRef,
    ordenCode: u.orderCode,
    orderId: u.orderId,
    partidaLabel: `Unidad ${u.indexInOrder} de ${u.totalInOrder}`,
    patient: u.paciente,
    doctor: u.dentista,
    work: u.detalle ? `${u.tipo} · ${u.detalle}` : u.tipo,
    category: u.category,
    sede: u.sede,
    priority: u.priority === 'normal' ? 'normal' : 'alta',
    intakeDate: new Date(u.createdTs).toISOString().slice(0, 10),
    completedAt: enCalidad ? fmtClock(u.enteredTs) : null,
    operator: u.calidad.operator,
    productionStatus: enCalidad || u.stationKind === 'entrega' || u.delivered ? 'completada' : 'en-produccion',
    qualityStatus,
    deliveryStatus: u.delivered ? 'entregada' : 'pendiente',
    lastStation: prev ? stationLabel(prev.station_code) : '—',
    materialsComplete: u.calidad.materialsComplete,
    materialsShortage: u.calidad.materialsShortage,
    materialsStatus: u.calidad.materialsStatus,
    evidenceCount: u.calidad.evidenceCount,
    estadoCodigo: u.estadoCodigo,
    estado: u.estado,
    enCalidad,
    nodes: u.nodes,
    nodeOrdinal: u.nodeOrdinal,
    station: u.station,
    decision: u.calidad.decision,
  };
};

const MODELO_VACIO_ENTRADA = { apiUnits: [], pending: [], ordersById: {}, rutas: {}, ncsPorUnidad: {}, ncsAbiertas: [], routing: {}, periodo: {} };

// Calcula todo el modelo de flujo de una vez a partir de los hechos del servidor (lib/operacion.js).
const buildFlowModel = (datos) => {
  const d = datos && !Array.isArray(datos) ? { ...MODELO_VACIO_ENTRADA, ...datos } : MODELO_VACIO_ENTRADA;
  indexarEstaciones();
  const units = deriveProductionUnits(d);
  const stations = computeStationMetrics(units);
  const constraint = computeActiveConstraint(stations);
  const capacity = computeCapacity(stations);
  const kpis = computeExecutiveKpis(units, stations, capacity, d.periodo);
  const sla = computeSla(units, stations);
  const calidad = computeQualityMetrics(units);
  const live = activeUnits(units);
  const destajo = {
    registros: 0, pagables: 0, sinEvidencia: 0, estimadoTotal: null, unidadesConRegistro: 0,
    unidadesSinRegistro: live.filter((u) => !u.pendiente).length, estacionesSinRegistro: 0,
  };
  const porCodigo = Object.fromEntries(units.filter((u) => u.uuid).map((u) => [u.uuid, u]));
  // No conformidades abiertas (abierta / en revisión) resueltas a su UP.
  calidad.ncRegistros = d.ncsAbiertas.map((nc) => {
    const u = porCodigo[nc.unit_id];
    return { ...nc, id: nc.code, upId: u?.id ?? nc.unit_code, unidadExiste: Boolean(u), unidadActiva: Boolean(u && !u.delivered) };
  });
  const unitIdDeRef = (ref) => (porCodigo[ref]?.id ?? ref);
  const pronostico = computeForecast(units, stations, constraint, calidad);
  const model = { units, stations, constraint, kpis, sla, capacity, calidad, destajo, pronostico, unitIdDeRef, periodo: d.periodo };
  model.validacion = validateModel(model);
  return model;
};

indexarEstaciones();
return {responsableDeEstacion,STATION_INDEX,stationLabel,UP_ESTADOS,fmtHours,fmtDays,fmtMin,fmtPct,fmtMXN,fmtClock,finDeDia,categoriaDeLinea,eventoDeUnidad,deriveProductionUnits,activeUnits,WIP_ESTADOS,esTrabajoEnProceso,wipUnits,nivelSaturacion,computeStationMetrics,computeActiveConstraint,flowEfficiencyKpi,flowEfficiencyTrend,computeExecutiveKpis,computeSla,computeCapacity,get DIAS_HABILES_SEMANA(){return DIAS_HABILES_SEMANA;},computeForecast,validateModel,flowTrends,constraintTrend,groupUnitsByStation,SLA_META,scoreTone,computeQualityMetrics,historialDesdeUnidades,partidaDesdeUnidad,buildFlowModel};
}
