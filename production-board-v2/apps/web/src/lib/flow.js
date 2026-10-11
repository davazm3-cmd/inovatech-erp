// ───────────────────────────────────────────────────────────────────────────
// LABDEN 2.0 · Flow Engine
//
// Capa de dominio operacional: a partir de HECHOS del servidor (Unidades de Producción, sus eventos, la orden y
// la configuración versionada del laboratorio) deriva las métricas de flujo: Trabajo en Proceso, espera,
// saturación, restricción activa (TOC), Riesgo de Entrega, Eficiencia de Flujo, Costo de Retraso y Días de
// Trabajo en Proceso.
//
// Reglas:
//  - La Orden es la unidad comercial (folio); la Unidad de Producción (una por trabajo) es la que FLUYE.
//  - Nada aquí escribe ni simula: posiciones, tiempos, calidad y retrabajos son los registrados en la base.
//  - Lo que es estimación (ETA, eficiencia con minutos estándar, carga de la próxima semana) se calcula con los
//    estándares configurados por el laboratorio y así se rotula en la interfaz.
//  - La Eficiencia de Flujo del periodo es MEDIDA (eventos «inicio» y «salida» de cada visita) cuando hay UP entregadas
//    con inicio en todas sus visitas, con su cobertura; si no, se muestra la estimación rotulada «est.»
//    (lib/eficienciaFlujo.js). La Precisión del Pronóstico promedia las semanas cerradas que calcula el servidor
//    (lib/precisionPronostico.js). Fórmulas, supuestos y límites: docs/ERP-ESTIMACIONES.md.
// ───────────────────────────────────────────────────────────────────────────

import {crearMotorFlujo} from '../../../../shared/flujo/motor.js';
import { STATIONS } from '@/lib/orderConfig';
import {
  FLOW_NOW_ISO,
  STATION_FLOW,
  PLAZOS,
  FLOW_HISTORY,
  FLOW_COSTS,
  FLOW_EVENT_LABELS,
  CONSTRAINT_ACTIONS,
  CAPACITY_FORECAST,
  FORECAST_ACCURACY,
  FORECAST_ESTADO,
  RESTRICCIONES,
} from '@/data/flow';


const motor = () => crearMotorFlujo({STATIONS,FLOW_NOW_ISO,STATION_FLOW,PLAZOS,FLOW_HISTORY,FLOW_COSTS,FLOW_EVENT_LABELS,CONSTRAINT_ACTIONS,CAPACITY_FORECAST,FORECAST_ACCURACY,FORECAST_ESTADO,RESTRICCIONES});
export const responsableDeEstacion = (...args) => motor().responsableDeEstacion(...args);
export const STATION_INDEX = new Proxy({}, {get: (_,key) => motor().STATION_INDEX[key], ownKeys: () => Object.keys(motor().STATION_INDEX), getOwnPropertyDescriptor: () => ({enumerable: true, configurable: true})});
export const stationLabel = (...args) => motor().stationLabel(...args);
export const UP_ESTADOS = motor().UP_ESTADOS;
export const fmtHours = (...args) => motor().fmtHours(...args);
export const fmtDays = (...args) => motor().fmtDays(...args);
export const fmtMin = (...args) => motor().fmtMin(...args);
export const fmtPct = (...args) => motor().fmtPct(...args);
export const fmtMXN = (...args) => motor().fmtMXN(...args);
export const fmtClock = (...args) => motor().fmtClock(...args);
export const finDeDia = (...args) => motor().finDeDia(...args);
export const categoriaDeLinea = (...args) => motor().categoriaDeLinea(...args);
export const eventoDeUnidad = (...args) => motor().eventoDeUnidad(...args);
export const deriveProductionUnits = (...args) => motor().deriveProductionUnits(...args);
export const activeUnits = (...args) => motor().activeUnits(...args);
export const WIP_ESTADOS = motor().WIP_ESTADOS;
export const esTrabajoEnProceso = (...args) => motor().esTrabajoEnProceso(...args);
export const wipUnits = (...args) => motor().wipUnits(...args);
export const nivelSaturacion = (...args) => motor().nivelSaturacion(...args);
export const computeStationMetrics = (...args) => motor().computeStationMetrics(...args);
export const computeActiveConstraint = (...args) => motor().computeActiveConstraint(...args);
export const flowEfficiencyKpi = (...args) => motor().flowEfficiencyKpi(...args);
export const flowEfficiencyTrend = (...args) => motor().flowEfficiencyTrend(...args);
export const computeExecutiveKpis = (...args) => motor().computeExecutiveKpis(...args);
export const computeSla = (...args) => motor().computeSla(...args);
export const computeCapacity = (...args) => motor().computeCapacity(...args);
export let DIAS_HABILES_SEMANA = null;
export const computeForecast = (...args) => {const m=motor(); const result=m.computeForecast(...args); DIAS_HABILES_SEMANA=m.DIAS_HABILES_SEMANA; return result;};
export const validateModel = (...args) => motor().validateModel(...args);
export const flowTrends = (...args) => motor().flowTrends(...args);
export const constraintTrend = (...args) => motor().constraintTrend(...args);
export const groupUnitsByStation = (...args) => motor().groupUnitsByStation(...args);
export const SLA_META = motor().SLA_META;
export const scoreTone = (...args) => motor().scoreTone(...args);
export const computeQualityMetrics = (...args) => motor().computeQualityMetrics(...args);
export const historialDesdeUnidades = (...args) => motor().historialDesdeUnidades(...args);
export const partidaDesdeUnidad = (...args) => motor().partidaDesdeUnidad(...args);
export const buildFlowModel = (...args) => {const m=motor(); const result=m.buildFlowModel(...args); DIAS_HABILES_SEMANA=m.DIAS_HABILES_SEMANA; return result;};
