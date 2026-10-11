import {crearMotorFlujo} from '../../../../shared/flujo/motor.js';
import {prepararOperacion} from '../../../../shared/flujo/operacion.js';
import {leerUnidades, leerEstructura, leerHistorial, leerUnidadesDeOrden} from '../modulos/produccion.js';
import {leerOrdenesTablero} from '../modulos/tablero-ordenes.js';
import {leerNoConformidades} from '../modulos/calidad.js';
import {labScope} from '../comun.js';
import {contexto, precisionPronostico} from './inteligencia.js';

// Fin del día civil en la zona del laboratorio, independiente de TZ del proceso.
export function finDeDiaEnZona(day, timezone) {
  if (!day) return null;
  const target = Date.parse(`${day}T23:59:59Z`);
  const parts = new Intl.DateTimeFormat('sv-SE', {timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'});
  let value = target;
  for (let i = 0; i < 3; i++) {
    const p = Object.fromEntries(parts.formatToParts(new Date(value)).map(x => [x.type, x.value]));
    const local = Date.parse(`${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}Z`);
    value += target - local;
  }
  return value;
}

// Todas las lecturas comparten la transacción del llamador y su autorización.
export async function calcularTablero(c, config, auth) {
  const unidades = await leerUnidades(c, config, {query: {dias_entregadas: 30}}, auth);
  const estructura = await leerEstructura(c, config, {query: {}}, auth);
  const historial = await leerHistorial(c, config, {query: {dias: 30}}, auth);
  const ordenes = labScope(auth, 'ordenes.leer') ? await leerOrdenesTablero(c, config, {query: {dias_historial: 60}}, auth) : null;
  const ncs = ['produccion.leer','calidad.leer'].some(p => labScope(auth,p))
    ? await leerNoConformidades(c, config, {query: {}}, auth, true) : null;
  let bi = {estado: 'sin_permiso'};
  if (labScope(auth, 'inteligencia.leer')) {
    const ctx = await contexto(c, config, auth);
    bi = {estado: 'ok', datos: {precision: await precisionPronostico(c, ctx)}};
  }
  return construirTablero({unidades,estructura,historial,ordenes,ncs,bi},config);
}

export async function unidadesBajoDemanda(c,config,auth,{orderId,unitId}) {
  if (unitId) {
    const row=(await c.query('SELECT order_id FROM production_units WHERE laboratory_id=$1 AND id=$2',[config.labId,unitId])).rows[0];
    if (!row) return [];
    orderId=row.order_id;
  }
  const unidades=await leerUnidadesDeOrden(c,config,auth,orderId,null);
  const estructura=await leerEstructura(c,config,{query:{}},auth);
  const items=construirTablero({unidades,estructura,historial:{},ordenes:null,ncs:null,bi:{estado:'sin_permiso'}},config).model.units
    .map(u=>u.status==='cancelada' ? {...u,estadoCodigo:'CANCELADA',estado:'Cancelada',sla:'cancelada',bufferH:null,etaTs:null} : u);
  return unitId ? items.filter(u=>u.uuid===unitId) : items;
}

function construirTablero(raw, config) {
  const {estructura}=raw;
  const stations = estructura.stations.filter(s => s.active && s.on_board)
    .sort((a,b) => a.ordinal-b.ordinal || a.code.localeCompare(b.code))
    .map(s => ({id: s.code, uuid: s.id, label: s.label, kind: s.kind, responsable: s.responsible}));
  const preparado = prepararOperacion(raw, stations, config.laboratoryTimezone);
  const p = preparado.parametros;
  const motor = crearMotorFlujo({STATIONS: stations, FLOW_NOW_ISO: p.now, STATION_FLOW: p.stationFlow,
    PLAZOS: p.plazos ?? {umbralRiesgoH: null, umbralIncumplimientoH: null, jornadaH: null, diasHabiles: null},
    FLOW_HISTORY: p.history, FLOW_COSTS: {...p.costs, disponible: Boolean(p.costs)}, FLOW_EVENT_LABELS: {},
    CONSTRAINT_ACTIONS: p.constraintActions, CAPACITY_FORECAST: p.capacityForecast, FORECAST_ACCURACY: p.forecastAccuracy,
    FORECAST_ESTADO: p.forecastEstado, RESTRICCIONES: p.restricciones ?? {pesos: null, saturacion: null, metaOtd: null},
    timezone: config.laboratoryTimezone, finDeDia: day => finDeDiaEnZona(day, config.laboratoryTimezone)});
  const model = motor.buildFlowModel(preparado.entrada);
  model.eficienciaSerie = motor.flowEfficiencyTrend(model.units);
  model.sla.counts = {atRisk: model.sla.atRisk.length, ordersAtRisk: model.sla.ordersAtRisk.length, live: model.sla.live.length};
  model.sla.buckets = [h => h < 0, h => h >= 0 && h < 6, h => h >= 6 && h < 18, h => h >= 18 && h < 48, h => h >= 48]
    .map(test => model.sla.live.filter(u => test(u.bufferH)).length);
  return {...preparado, model, motor};
}

// No referencia filas: el tamaño de las métricas depende de estaciones y ventana, no del número de UP.
export function resumenTablero({model, parametros, hoy, estructura, economyVisible, costsVisible, hayOrdenes}) {
  const compactStation = s => s ? {...s, units: []} : null;
  const constraint = model.constraint ? {...compactStation(model.constraint), siguiente: compactStation(model.constraint.siguiente)} : null;
  return {parametros, hoy, estructura, economyVisible, costsVisible, hayOrdenes,
    model: {...model, units: [], stations: model.stations.map(compactStation), constraint,
      sla: {...model.sla, atRisk: [], ordersAtRisk: [], live: []}, calidad: {...model.calidad, ncRegistros: []}}};
}

const normal = v => String(v ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
export function coincideUnidad(u, f, today, motor, timezone) {
  if (f.solo_incorporadas && u.pendiente) return false;
  if (f.unidad && u.uuid !== f.unidad) return false;
  if (f.orden && u.orderId !== f.orden) return false;
  if (!f.entregadas && u.delivered) return false;
  if (f.estacion && u.station !== f.estacion) return false;
  if (f.categoria !== 'all' && u.category !== f.categoria) return false;
  if (f.prioridad !== 'all' && u.priority !== f.prioridad) return false;
  if (f.dentista && u.doctorId !== f.dentista) return false;
  if (f.clinica === 'independiente' ? Boolean(u.clinicaId) : f.clinica && u.clinicaId !== f.clinica) return false;
  if (f.sla !== 'all' && u.sla !== f.sla) return false;
  if (f.solo_prioritarias && u.priority === 'normal') return false;
  if (f.solo_hoy && new Date(u.createdTs).toLocaleDateString('sv-SE',{timeZone: timezone}) !== today) return false;
  if (f.vista === 'riesgo' && (u.pendiente || u.delivered || u.sla === 'ok')) return false;
  if (f.vista === 'inspeccion') {
    if (u.pendiente || u.delivered) return false;
    const p = motor.partidaDesdeUnidad(u), pendiente = p.enCalidad && !['liberada','rechazada'].includes(p.qualityStatus);
    if (f.inspeccion === 'pendiente' && !pendiente) return false;
    if (f.inspeccion === 'alta' && (!pendiente || p.priority !== 'alta')) return false;
    if (f.inspeccion === 'hoy' && (!p.enCalidad || new Date(u.enteredTs).toLocaleDateString('sv-SE',{timeZone: timezone}) !== today)) return false;
    if (f.inspeccion === 'bloqueados' && !((p.enCalidad && !p.materialsComplete) || p.qualityStatus === 'rechazada')) return false;
    if (f.inspeccion === 'liberadas' && p.qualityStatus !== 'liberada') return false;
    if (f.inspeccion === 'logistica' && !(p.qualityStatus === 'liberada' && p.deliveryStatus === 'pendiente' && p.estadoCodigo === 'COMPLETADA')) return false;
  }
  return !f.q || [u.id,u.tipo,u.orderCode,u.paciente,u.dentista,u.order?.customerName,u.order?.work].some(v => normal(v).includes(normal(f.q)));
}

// Mantiene el orden del tablero completo: UP en flujo, riesgo, prioridad y espera.
// El ID resuelve empates antes del orden estable del motor; el riesgo usa buffer global.
export function ordenarUnidades(items,motor,stations,vista) {
  const key=u=>u.uuid ?? u.id;
  const stable=[...items].sort((a,b)=>key(a).localeCompare(key(b)));
  if (vista==='riesgo') return stable.sort((a,b)=>(a.bufferH ?? 0)-(b.bufferH ?? 0));
  if (vista==='inspeccion') return items;
  const grouped=motor.groupUnitsByStation(stable);
  const known=new Set(stations.map(s=>s.id));
  return [...stations.flatMap(s=>grouped[s.id] ?? []),...stable.filter(u=>!known.has(u.station))];
}
