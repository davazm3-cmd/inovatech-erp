import {crearMotorFlujo} from '../../../../shared/flujo/motor.js';
import {prepararOperacion} from '../../../../shared/flujo/operacion.js';
import {leerUnidades, leerEstructura, leerHistorial, leerUnidadesDeOrden} from '../modulos/produccion.js';
import {leerNoConformidades} from '../modulos/calidad.js';
import {labScope,isoText} from '../comun.js';
import {contexto, precisionPronostico} from './inteligencia.js';
import {crearCacheLectura,congelarLectura} from './salud-cache.js';
import {ambito} from '../ajustes/index.js';
import {crearColaConsultas} from '../cola-consultas.js';
import {crearTrazaDominioProduccion,medirAsync,medirSync} from './p7-production-trace.js';

const unidadesEntregadasPorPreparacion=new WeakMap();
const contextosComerciales=new WeakMap();

// Fin del día civil en la zona del laboratorio, independiente de TZ del proceso.
export function crearFinDeDiaEnZona(timezone) {
  const parts = new Intl.DateTimeFormat('sv-SE', {timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'});
  const dates = new Map();
  return day => {
    if (!day) return null;
    if (dates.has(day)) return dates.get(day);
    const target = Date.parse(`${day}T23:59:59Z`);
    let value = target;
    for (let i = 0; i < 3; i++) {
      const p = Object.fromEntries(parts.formatToParts(new Date(value)).map(x => [x.type, x.value]));
      const local = Date.parse(`${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}Z`);
      value += target - local;
    }
    dates.set(day,value);
    return value;
  };
}
export const finDeDiaEnZona = (day,timezone) => crearFinDeDiaEnZona(timezone)(day);

// El motor no necesita cartera, materiales de toda la orden ni datos para dibujar su listado administrativo.
async function contextoComercial(c,config,unidades) {
  const ids=[...new Set([...unidades.items,...unidades.pending].map(u=>u.order_id))];
  let cache=contextosComerciales.get(config);
  if(!cache){cache=crearCacheLectura({nombre:'contexto_comercial',limite:4});contextosComerciales.set(config,cache);}
  const base=await cache(c,{lab:config.labId,tz:config.laboratoryTimezone,ids},async client=>
    congelarLectura(await contextoComercialCanonico(client,config,ids)));
  return {...base,today:unidades.today,economy_visible:unidades.economy_visible};
}

async function contextoComercialCanonico(c,config,ids) {
  const items=(await c.query(`SELECT o.id AS order_id,oa.folio,h.patient_reference,d.id AS dentist_id,d.display_name AS dentist_name,
    cu.id AS customer_id,cu.kind AS customer_kind,cu.display_name AS customer_name,s.code AS site_code,
    (o.submitted_at AT TIME ZONE $2)::date::text AS submitted_day,
    (SELECT json_agg(json_build_object('name',cv.display_name,'quantity',wv.quantity::text) ORDER BY w.position)
      FROM works w JOIN work_versions wv ON (wv.laboratory_id,wv.work_id,wv.work_revision)=(w.laboratory_id,w.id,w.work_revision)
      JOIN catalog_item_versions cv ON (cv.laboratory_id,cv.item_id,cv.version)=(wv.laboratory_id,wv.catalog_item_id,wv.catalog_item_version)
      WHERE w.laboratory_id=o.laboratory_id AND w.order_id=o.id AND w.retired_at IS NULL) AS works
    FROM orders o JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(o.laboratory_id,o.id)
    JOIN order_header_versions h ON (h.laboratory_id,h.order_id,h.header_revision)=(o.laboratory_id,o.id,o.header_revision)
    JOIN dentists d ON (d.laboratory_id,d.id)=(h.laboratory_id,h.requesting_dentist_id)
    LEFT JOIN customers cu ON (cu.laboratory_id,cu.id)=(o.laboratory_id,o.customer_id)
    LEFT JOIN sites s ON (s.laboratory_id,s.id)=(oa.laboratory_id,oa.site_id)
    WHERE o.laboratory_id=$1 AND o.id=ANY($3::uuid[])`,[config.labId,config.laboratoryTimezone,ids])).rows;
  const hay = ids.length>0 || (await c.query('SELECT EXISTS(SELECT 1 FROM orders WHERE laboratory_id=$1) AS hay',[config.labId])).rows[0].hay;
  return {items,hay_ordenes:hay};
}

function adaptarContexto(o,hoy) {
  return {id:o.order_id,code:o.folio,patient:o.patient_reference,doctor:o.dentist_name,doctorId:o.dentist_id,
    customerId:o.customer_id,customerName:o.customer_name,customerKind:o.customer_kind,
    clinicaId:o.customer_kind==='clinic' ? o.customer_id : null,sede:o.site_code,today:o.submitted_day===hoy,
    work:(o.works ?? []).map(w=>`${w.name}${Number(w.quantity)>1 ? ` × ${Number(w.quantity)}` : ''}`).join(' + ') || '—'};
}

// Todas las lecturas comparten la transacción del llamador y su autorización.
export async function calcularTablero(c, config, auth,{detalleEntregadas=false}={}) {
  return construirTablero(await leerDatosTablero(c,config,auth,{detalleEntregadas}),config);
}

async function leerDatosTablero(c,config,auth,{detalleEntregadas=false}={},trace=null) {
  // listaUnidades cambia plan_cache_mode solo para su sentencia preparada;
  // terminarla antes de las otras lecturas conserva ese alcance.
  const unidades=await medirAsync(trace,'leer_unidades',()=>
    leerUnidades(c,config,{query:{dias_entregadas:30}},auth,{detalleEntregadas}));
  const estructura=await medirAsync(trace,'leer_estructura',()=>leerEstructura(c,config,{query:{}},auth));
  const historial=await medirAsync(trace,'leer_historial',()=>leerHistorial(c,config,{query:{dias:30}},auth));
  const lecturas=crearColaConsultas(c);
  const precision=async()=>{
    if(!labScope(auth,'inteligencia.leer'))return {estado:'sin_permiso'};
    const ctx = await contexto(lecturas, config, auth);
    return {estado:'ok',datos:{precision:await precisionPronostico(lecturas,{...ctx,hoy:unidades.today})}};
  };
  const [ordenes,ncs,bi]=await Promise.all([
    labScope(auth,'ordenes.leer')?medirAsync(trace,'contexto_comercial',()=>contextoComercial(lecturas,config,unidades)):null,
    ['produccion.leer','calidad.leer'].some(p=>labScope(auth,p))?
      medirAsync(trace,'leer_no_conformidades',()=>leerNoConformidades(lecturas,config,{query:{}},auth,true)):null,
    medirAsync(trace,'leer_precision',precision),
  ]);
  return {unidades,estructura,historial,ordenes,ncs,bi};
}

// Reutiliza fuentes SQL, nunca el motor ni el reloj de la presentación. La
// vigencia termina al salir el primer hecho de las ventanas móviles de 30 días
// o al cambiar la fecha civil. No se usa una edad arbitraria como garantía.
export function crearLecturaTablero(config) {
  const cache=crearCacheLectura({nombre:'tablero',limite:4,vigencia:raw=>raw.vence_ms,vigenciaDesde:raw=>raw.desde_ms});
  const reloj=async c=>(await c.query(`SELECT ${isoText('transaction_timestamp()')} AS ahora,
    (extract(epoch FROM transaction_timestamp())*1000)::text AS instante,
    (transaction_timestamp() AT TIME ZONE $1)::date::text AS hoy`,[config.laboratoryTimezone])).rows[0];
  return async(c,auth,options={})=>{
    const trace=crearTrazaDominioProduccion();
    try {
      const t=await medirAsync(trace,'reloj',()=>reloj(c));
      const ctx={lab:config.labId,tz:config.laboratoryTimezone,hoy:t.hoy,ahora:t.instante,
        visibilidad:{economia:['ordenes.economia','finanzas.leer'].some(p=>labScope(auth,p)),
          costos:ambito('produccion.costos').leer.some(p=>labScope(auth,p)),
          comercial:labScope(auth,'ordenes.leer'),ncs:['produccion.leer','calidad.leer'].some(p=>labScope(auth,p)),
          bi:labScope(auth,'inteligencia.leer')},detalleEntregadas:Boolean(options.detalleEntregadas)};
      const raw=await medirAsync(trace,'espera_cache',()=>cache(c,ctx,async client=>{
        const bounds=await medirAsync(trace,'limites_vigencia',async()=>(await client.query(`SELECT (extract(epoch FROM least(
          (($2::date+1)::timestamp AT TIME ZONE $3),
          ((date_trunc('hour',transaction_timestamp() AT TIME ZONE $3)+interval '1 hour') AT TIME ZONE $3),
          (SELECT min(delivered_at)+interval '30 days' FROM production_units WHERE laboratory_id=$1 AND status='entregada'
            AND delivered_at>transaction_timestamp()-interval '30 days'),
          (SELECT min(at)+interval '30 days' FROM production_unit_events WHERE laboratory_id=$1 AND type IN ('entrada','salida','regreso')
            AND at>transaction_timestamp()-interval '30 days')))*1000)::text AS vence,
          (extract(epoch FROM greatest(($2::date::timestamp AT TIME ZONE $3),
            (date_trunc('hour',transaction_timestamp() AT TIME ZONE $3) AT TIME ZONE $3),
            (SELECT max(delivered_at)+interval '30 days' FROM production_units WHERE laboratory_id=$1 AND status='entregada'
              AND delivered_at<=transaction_timestamp()-interval '30 days'),
            (SELECT max(at)+interval '30 days' FROM production_unit_events WHERE laboratory_id=$1 AND type IN ('entrada','salida','regreso')
              AND at<=transaction_timestamp()-interval '30 days')))*1000)::text AS desde`,[config.labId,t.hoy,config.laboratoryTimezone])).rows[0]);
        const source=await medirAsync(trace,'leer_datos_tablero',()=>leerDatosTablero(client,config,auth,options,trace));
        const preparation=medirSync(trace,'preparar_tablero',()=>prepararTablero(source,config));
        return medirSync(trace,'congelar_preparacion',()=>congelarLectura({preparacion:preparation,
          vence_ms:Math.floor(Number(bounds.vence))-1,desde_ms:Math.ceil(Number(bounds.desde))+1}));
      }));
      // transaction_timestamp es constante durante esta lectura, incluso
      // si el cálculo termina después de una frontera de su ventana.
      return medirSync(trace,'construir_preparado',()=>construirPreparado(raw.preparacion,config,false,t.ahora,trace));
    } finally { trace?.finish(); }
  };
}

export async function unidadesBajoDemanda(c,config,auth,{orderId,unitId}) {
  if (unitId) {
    const row=(await c.query('SELECT order_id FROM production_units WHERE laboratory_id=$1 AND id=$2',[config.labId,unitId])).rows[0];
    if (!row) return [];
    orderId=row.order_id;
  }
  const unidades=await leerUnidadesDeOrden(c,config,auth,orderId,null);
  const estructura=await leerEstructura(c,config,{query:{}},auth);
  const items=construirTablero({unidades,estructura,historial:{},ordenes:null,ncs:null,bi:{estado:'sin_permiso'}},config,true).model.units
    .map(u=>u.status==='cancelada' ? {...u,estadoCodigo:'CANCELADA',estado:'Cancelada',sla:'cancelada',bufferH:null,etaTs:null} : u);
  return unitId ? items.filter(u=>u.uuid===unitId) : items;
}

function construirTablero(raw, config, detalle = false) {
  return construirPreparado(prepararTablero(raw,config),config,detalle);
}

function prepararTablero(raw,config) {
  const {estructura}=raw;
  const stations = estructura.stations.filter(s => s.active && s.on_board)
    .sort((a,b) => a.ordinal-b.ordinal || a.code.localeCompare(b.code))
    .map(s => ({id: s.code, uuid: s.id, label: s.label, kind: s.kind, responsable: s.responsible}));
  const preparado = prepararOperacion(raw, stations, config.laboratoryTimezone,adaptarContexto);
  return {stations,preparado};
}

function construirPreparado({stations,preparado},config,detalle=false,ahora=null,trace=null) {
  const p = ahora===null?preparado.parametros:{...preparado.parametros,now:ahora};
  let unidadesEntregadas;
  if(Object.isFrozen(preparado)){
    let map=unidadesEntregadasPorPreparacion.get(preparado);
    if(!map){map=new WeakMap();unidadesEntregadasPorPreparacion.set(preparado,map);}
    unidadesEntregadas={get:u=>map.get(u),set:(u,value)=>map.set(u,congelarLectura(value))};
  }
  const motor = crearMotorFlujo({STATIONS: stations, FLOW_NOW_ISO: p.now, STATION_FLOW: p.stationFlow,
    unidadesEntregadas,unidadesPendientes:unidadesEntregadas,unidadesActivas:unidadesEntregadas,
    PLAZOS: p.plazos ?? {umbralRiesgoH: null, umbralIncumplimientoH: null, jornadaH: null, diasHabiles: null},
    FLOW_HISTORY: p.history, FLOW_COSTS: {...p.costs, disponible: Boolean(p.costs)}, FLOW_EVENT_LABELS: {},
    CONSTRAINT_ACTIONS: p.constraintActions, CAPACITY_FORECAST: p.capacityForecast, FORECAST_ACCURACY: p.forecastAccuracy,
    FORECAST_ESTADO: p.forecastEstado, RESTRICCIONES: p.restricciones ?? {pesos: null, saturacion: null, metaOtd: null},
    timezone: config.laboratoryTimezone, finDeDia: crearFinDeDiaEnZona(config.laboratoryTimezone)});
  if (detalle) return {...preparado,parametros:p,motor,model:{units:motor.deriveProductionUnits(preparado.entrada)}};
  const model = medirSync(trace,'build_flow_model',()=>motor.buildFlowModel(preparado.entrada));
  model.eficienciaSerie = motor.flowEfficiencyTrend(model.units);
  model.sla.counts = {atRisk: model.sla.atRisk.length, ordersAtRisk: model.sla.ordersAtRisk.length, live: model.sla.live.length};
  model.sla.buckets = [h => h < 0, h => h >= 0 && h < 6, h => h >= 6 && h < 18, h => h >= 18 && h < 48, h => h >= 48]
    .map(test => model.sla.live.filter(u => test(u.bufferH)).length);
  return {...preparado,parametros:p, model, motor};
}

// No referencia filas: el tamaño de las métricas depende de estaciones y ventana, no del número de UP.
export function resumenTablero({model, parametros, hoy, estructura, economyVisible, costsVisible, hayOrdenes}) {
  const compactStation = s => s ? {...s, units: []} : null;
  const constraint = model.constraint ? {...compactStation(model.constraint), siguiente: compactStation(model.constraint.siguiente)} : null;
  // La función nunca cruza JSON, pero su cierre retenía todas las UP mientras
  // se guardaba el corte. El resumen conserva únicamente sus datos publicables.
  const {unitIdDeRef,...publicModel}=model;
  return {parametros, hoy, estructura, economyVisible, costsVisible, hayOrdenes,
    model: {...publicModel, units: [], stations: model.stations.map(compactStation), constraint,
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
