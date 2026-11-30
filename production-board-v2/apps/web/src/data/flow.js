// ───────────────────────────────────────────────────────────────────────────
// LABDEN 2.0 · Parámetros de flujo VIGENTES
//
// Ya no hay series ni parámetros de ejemplo en el código: todo se carga del servidor al abrir el tablero
// (configuración versionada del laboratorio + hechos registrados) mediante aplicarParametrosFlujo(), que llama
// lib/operacion.js. Los exports son enlaces vivos: los componentes que los importan ven siempre los valores
// aplicados. Antes de la primera carga están vacíos.
//
// Vocabulario oficial del producto:
//   Unidad de Producción (UP) · Flujo · Capacidad · Restricción · Producción Diaria ·
//   Tiempo de Ciclo · Trabajo en Proceso · Eficiencia de Flujo · Riesgo de Entrega · Retrabajo ·
//   Route · Station · Events
// ───────────────────────────────────────────────────────────────────────────

// "Ahora" del servidor en la última carga (las edades de flujo se calculan contra este instante).
export let FLOW_NOW_ISO = new Date().toISOString();

// Parámetros operativos por estación (claves = código de estación), de `produccion.capacidad`:
// { capacityUnitsDay, processedToday, procesoMin, waitBaseH, headcount, turno, responsable }.
export let STATION_FLOW = {};

// Plazos sugeridos (`produccion.plazos`): días por línea y factor por prioridad. Solo sugieren la fecha compromiso;
// la fecha vigente de cada orden es la que confirmó el revisor al aprobar.
export let SLA_DAYS = {};
export let SLA_PRIORITY_FACTOR = {};
// Umbrales de riesgo (`produccion.plazos`), jornada laboral y días hábiles. Sin configuración quedan nulos y lo que dependa de
// ellos se presenta como «configuración pendiente»: no se suponen valores (DEF-05).
const SIN_PLAZOS = Object.freeze({ umbralRiesgoH: null, umbralIncumplimientoH: null, jornadaH: null, diasHabiles: null });
export let PLAZOS = SIN_PLAZOS;

// Serie diaria real (últimos días): { day, iso, throughput, otd, leadTime, flowEff, wip, rework, constraint }.
export let FLOW_HISTORY = [];

// Entregas acumuladas por hora del día actual: { hour, units }.
export let THROUGHPUT_TODAY = [];

// Carga conocida de la próxima semana por estación (UP en curso + trabajos por incorporar, repartida en días hábiles).
export let CAPACITY_FORECAST = [];

// Utilización real (%) por estación × día de la semana en curso (salidas ÷ capacidad configurada).
export let CAPACITY_HEATMAP = [];
// Días de la semana en curso desde el inicio configurado (laboratorio.operacion.dia_inicio_semana); sin ajuste, ninguno.
export let WEEK_DAYS = [];
export let TODAY_WEEK_INDEX = null;

// Cuello de botella y saturación (`produccion.restricciones`): pesos del puntaje y umbrales de saturación (% de utilización). Sin
// configuración, nulos: ni puntaje de restricción ni niveles de saturación (DEF-05).
const SIN_RESTRICCIONES = Object.freeze({ pesos: null, saturacion: null, metaOtd: null });
export let RESTRICCIONES = SIN_RESTRICCIONES;

// Acciones sugeridas por estación cuando es restricción (`produccion.acciones_restriccion`).
export let CONSTRAINT_ACTIONS = {};

// Costos de referencia (`produccion.costos`). `disponible: false` cuando el usuario no tiene permiso de verlos
// o el laboratorio no los ha configurado: las vistas muestran «—» en lugar de importes.
const SIN_COSTOS = Object.freeze({ costoDemoraPorPUDia: 0, costoHoraEsperaWIP: 0, margenPromedioPU: 0, costoRetrabajoPU: 0, costoHoraRestriccion: 0, disponible: false });
export let FLOW_COSTS = SIN_COSTOS;

// Precisión del pronóstico por semana cerrada (la calcula Inteligencia) y el estado de esa lectura: 'ok', 'sin_permiso'
// (el usuario no lee Inteligencia) o 'no_disponible' (la lectura falló). Sin semanas, el indicador dice cuál de los tres es.
export let FORECAST_ACCURACY = [];
export let FORECAST_ESTADO = 'ok';

export function aplicarParametrosFlujo(p) {
  FLOW_NOW_ISO = p.now ?? new Date().toISOString();
  STATION_FLOW = p.stationFlow ?? {};
  SLA_DAYS = p.slaDays ?? {};
  SLA_PRIORITY_FACTOR = p.slaPriorityFactor ?? {};
  PLAZOS = p.plazos ?? SIN_PLAZOS;
  FLOW_HISTORY = p.history ?? [];
  THROUGHPUT_TODAY = p.throughputToday ?? [];
  CAPACITY_FORECAST = p.capacityForecast ?? [];
  CAPACITY_HEATMAP = p.capacityHeatmap ?? [];
  TODAY_WEEK_INDEX = p.todayWeekIndex ?? null;
  WEEK_DAYS = p.weekDays ?? [];
  CONSTRAINT_ACTIONS = p.constraintActions ?? {};
  RESTRICCIONES = p.restricciones ?? SIN_RESTRICCIONES;
  FLOW_COSTS = p.costs ? { ...p.costs, disponible: true } : SIN_COSTOS;
  FORECAST_ACCURACY = p.forecastAccuracy ?? [];
  FORECAST_ESTADO = p.forecastEstado ?? 'ok';
}

// Catálogo de eventos de flujo (Event Storming · lenguaje ubicuo).
// Los tipos (claves) son el código técnico del evento; la UI muestra solo la
// etiqueta en español.
export const FLOW_EVENT_LABELS = {
  OrderCreated: 'Orden creada',
  ProductionUnitCreated: 'Unidad creada',
  AssignedToScan: 'Asignada a Escaneo',
  ScanCompleted: 'Procesada en Escaneo',
  AssignedToReception: 'Asignada a Recepción',
  ReceptionCompleted: 'Procesada en Recepción',
  AssignedToDesign: 'Asignada a Diseño',
  DesignStarted: 'Diseño iniciado',
  DesignCompleted: 'Procesada en Diseño',
  AssignedToProduction: 'Asignada a Producción',
  ProductionCompleted: 'Procesada en Producción',
  AssignedToFinishing: 'Asignada a Acabado',
  FinishingCompleted: 'Procesada en Acabado',
  AssignedToQuality: 'Asignada a Calidad',
  QualityReleased: 'Inspeccionada y liberada',
  ReworkRequested: 'Retrabajada',
  ReturnedToStation: 'Regresada a estación',
  QualityRejected: 'Inspeccionada y rechazada',
  QualityReview: 'Revisión registrada',
  EvidenceAttached: 'Evidencia adjuntada',
  NonConformityRegistered: 'No conformidad registrada',
  ParticipationRecorded: 'Participación registrada',
  AssignedToDelivery: 'Asignada a Entrega',
  Delivered: 'Entregada',
};

// Eventos de entrada/salida por estación (para construir la línea de tiempo).
export const STATION_EVENTS = {
  escaneo:   { in: 'AssignedToScan',       out: 'ScanCompleted' },
  recepcion: { in: 'AssignedToReception',  out: 'ReceptionCompleted' },
  diseno:    { in: 'AssignedToDesign',     out: 'DesignCompleted', started: 'DesignStarted' },
  produccion:     { in: 'AssignedToProduction', out: 'ProductionCompleted' },
  acabado:     { in: 'AssignedToFinishing',  out: 'FinishingCompleted' },
  calidad:   { in: 'AssignedToQuality',    out: 'QualityReleased' },
  entrega:   { in: 'AssignedToDelivery',   out: 'Delivered' },
};
