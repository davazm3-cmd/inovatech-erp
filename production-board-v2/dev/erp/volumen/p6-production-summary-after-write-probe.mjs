// Prototipo aislado: hechos angostos versionados y resumen exacto tras un avance real.
import assert from 'node:assert/strict';
import {isDeepStrictEqual} from 'node:util';
import {performance} from 'node:perf_hooks';
import pg from 'pg';
import {cargarConfig,ownerDb,LAB_ID} from '../../../apps/api/src/config.js';
import {crearLecturaTablero,crearFinDeDiaEnZona,resumenTablero,unidadesBajoDemanda,sinHiloTablero} from '../../../apps/api/src/dominio/tablero-produccion.js';
import {leerEstructura,leerHistorial,leerUnidadesDeOrden} from '../../../apps/api/src/modulos/produccion.js';
import {prepararOperacion} from '../../../shared/flujo/operacion.js';
import {crearMotorFlujo} from '../../../shared/flujo/motor.js';
import {kpiPrecisionPronostico} from '../../../shared/flujo/precisionPronostico.js';
import {nuevaApp,cliente,sesion,capturarOrden,aprobarOrden,owner} from '../../../apps/api/test-erp/helpers.js';

const cfg=cargarConfig(),config={...cfg,labId:LAB_ID};
if(cfg.environment!=='desarrollo'||cfg.db.port!==55465||process.env.ERP_COMPOSE_PROJECT!=='inovatech-escala-20261009'
  ||cfg.db.database!=='innovatech_erp_local_test_p6_production_summary_write')throw new Error('Sólo clon p6_production_summary_write');
const c=new pg.Client({...ownerDb(cfg),statement_timeout:120000});
const old=new pg.Client({...ownerDb(cfg),statement_timeout:120000});
const auth={grants:[{permission:'produccion.leer',scope:'laboratorio'}],links:[],auth_revision:'1',second_factor:true};
const normalize=x=>JSON.parse(JSON.stringify(x));
const round1=n=>Math.round(n*10)/10;
const WIP=new Set(['EN_COLA','ASIGNADA','EN_PROCESO','INSPECCION','RETRABAJO','BLOQUEADA']);
const sum=(xs,fn)=>xs.reduce((a,x)=>a+(fn(x)||0),0);
const stationsOf=estructura=>estructura.stations.filter(s=>s.active&&s.on_board)
  .sort((a,b)=>a.ordinal-b.ordinal||a.code.localeCompare(b.code))
  .map(s=>({id:s.code,uuid:s.id,label:s.label,kind:s.kind,responsable:s.responsible}));

function narrow(u,startedTs,stationFlow){
  const remainingMs=sum((u.nodes??[]).filter(n=>n.ordinal>=u.nodeOrdinal),n=>
    ((stationFlow[n.station_code]?.waitBaseH??0)+(n.estimated_minutes??stationFlow[n.station_code]?.procesoMin??0)/60)*3600000);
  return {id:u.id,uuid:u.uuid??null,station:u.station,estadoCodigo:u.estadoCodigo,
    pending:Boolean(u.pendiente),delivered:Boolean(u.delivered),staticSla:u.sla,
    orderCode:u.orderCode,orderId:u.orderId,paciente:u.paciente,dentista:u.dentista,
    enteredTs:u.enteredTs??null,startedTs:startedTs??null,dueTs:u.dueTs??null,
    remainingMs,processMin:u.processMin,capacidadRestanteMin:u.capacidadRestanteMin??0,
    retrabajos:u.retrabajos,eficiencia:u.eficiencia??null,
    calidad:{paso:u.calidad.paso,tieneNoConformidad:u.calidad.tieneNoConformidad,
      materialsShortage:u.calidad.materialsShortage},
    nextStation:u.nodes?.find(n=>n.ordinal===u.nodeOrdinal+1)?.station_code??null,
    futureStations:u.nodes?.filter(n=>u.pendiente||n.ordinal>u.nodeOrdinal).map(n=>n.station_code)??[]};
}
function atClock(f,now,umbral){
  if(f.pending)return {...f,pendiente:true,waitingHours:0,bufferH:null,sla:'ok',etaTs:null,nodeOrdinal:0,nodes:[]};
  const waitingHours=f.delivered||f.pending?0:round1(Math.max(0,((f.startedTs??now)-f.enteredTs)/3600000));
  const etaTs=now+f.remainingMs;
  const bufferH=f.dueTs==null?null:round1((f.dueTs-etaTs)/3600000);
  const sla=f.delivered?f.staticSla:bufferH!=null&&bufferH<0?'incumplido':
    bufferH!=null&&umbral!=null&&bufferH<umbral?'en-riesgo':'ok';
  return {...f,pendiente:false,waitingHours,bufferH,sla,etaTs,nodeOrdinal:0,
    nodes:f.nextStation?[{ordinal:1,station_code:f.nextStation}]:[]};
}
async function contextFromSources(client,facts,baseline){
  const clock=(await client.query(`SELECT to_char(transaction_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS now,
    (transaction_timestamp() AT TIME ZONE $1)::date::text AS today`,[config.laboratoryTimezone])).rows[0];
  const estructura=await leerEstructura(client,config,{query:{}},auth);
  const historial=await leerHistorial(client,config,{query:{dias:30}},auth);
  const processed=(await client.query(`SELECT s.code,count(*)::int AS n FROM production_unit_events e
    JOIN stations s ON (s.laboratory_id,s.id)=(e.laboratory_id,e.from_station_id)
    WHERE e.laboratory_id=$1 AND e.type IN ('salida','entregada')
      AND e.at>=($3::date::timestamp AT TIME ZONE $2) AND e.at<(($3::date+1)::timestamp AT TIME ZONE $2)
    GROUP BY s.code`,[LAB_ID,config.laboratoryTimezone,clock.today])).rows;
  const stations=stationsOf(estructura);
  const prepared=prepararOperacion({unidades:{items:[],pending:[],now:clock.now,today:clock.today,
    processed_today:Object.fromEntries(processed.map(r=>[r.code,r.n]))},estructura,historial,
    bi:{estado:baseline.parametros.forecastEstado}},stations,config.laboratoryTimezone);
  const p=prepared.parametros;
  p.forecastAccuracy=baseline.parametros.forecastAccuracy;
  const counts=Object.fromEntries(stations.map(s=>[s.id,0]));
  for(const f of facts)if(!f.delivered)for(const code of f.futureStations)if(counts[code]!=null)counts[code]++;
  const days=p.plazos?.diasHabiles??null;
  p.capacityForecast=Array.from({length:days??0},(_,i)=>{
    const row={day:['Lun','Mar','Mié','Jue','Vie','Sáb','Dom'][i]};
    for(const [code,n] of Object.entries(counts))row[code]=Math.floor(n/days)+(i<n%days?1:0);
    return row;
  });
  const motor=crearMotorFlujo({STATIONS:stations,FLOW_NOW_ISO:p.now,STATION_FLOW:p.stationFlow,
    PLAZOS:p.plazos??{umbralRiesgoH:null,umbralIncumplimientoH:null,jornadaH:null,diasHabiles:null},
    FLOW_HISTORY:p.history,FLOW_COSTS:{...p.costs,disponible:Boolean(p.costs)},FLOW_EVENT_LABELS:{},
    CONSTRAINT_ACTIONS:p.constraintActions,CAPACITY_FORECAST:p.capacityForecast,
    FORECAST_ACCURACY:p.forecastAccuracy,FORECAST_ESTADO:p.forecastEstado,
    RESTRICCIONES:p.restricciones??{pesos:null,saturacion:null,metaOtd:null},
    timezone:config.laboratoryTimezone,finDeDia:crearFinDeDiaEnZona(config.laboratoryTimezone)});
  return {p,prepared,motor,estructura,now:Date.parse(clock.now)};
}
function summaryFromFacts(facts,ctx,baseline){
  const {motor,p,prepared,estructura,now}=ctx;
  const units=facts.map(f=>atClock(f,now,p.plazos?.umbralRiesgoH??null));
  const stations=motor.computeStationMetrics(units);
  const constraint=motor.computeActiveConstraint(stations);
  const capacity=motor.computeCapacity(stations);
  const periodo=prepared.entrada.periodo;
  const kpis=motor.computeExecutiveKpis(units,stations,capacity,periodo);
  const sla=motor.computeSla(units,stations);
  sla.counts={atRisk:sla.atRisk.length,ordersAtRisk:sla.ordersAtRisk.length,live:sla.live.length};
  sla.buckets=[h=>h<0,h=>h>=0&&h<6,h=>h>=6&&h<18,h=>h>=18&&h<48,h=>h>=48]
    .map(test=>sla.live.filter(u=>test(u.bufferH)).length);
  const calidad=motor.computeQualityMetrics(units);
  calidad.ncRegistros=baseline.model.calidad.ncRegistros;
  const live=motor.activeUnits(units);
  const destajo={registros:0,pagables:0,sinEvidencia:0,estimadoTotal:null,unidadesConRegistro:0,
    unidadesSinRegistro:live.filter(u=>!u.pendiente).length,estacionesSinRegistro:0};
  const pronostico=motor.computeForecast(units,stations,constraint,calidad);
  const model={units,stations,constraint,kpis,sla,capacity,calidad,destajo,pronostico,periodo};
  model.validacion=motor.validateModel(model);
  model.eficienciaSerie=motor.flowEfficiencyTrend(units);
  return resumenTablero({model,parametros:p,hoy:prepared.hoy,estructura,
    economyVisible:baseline.economyVisible,costsVisible:estructura.costs_visible,
    hayOrdenes:baseline.hayOrdenes});
}
async function readFacts(client){return (await client.query(`SELECT fact FROM p6_summary_probe.facts
  WHERE laboratory_id=$1 ORDER BY ordinal`,[LAB_ID])).rows.map(r=>r.fact);}
function compactPlan(plan){
  const root=plan.Plan,nodes=[];
  const visit=node=>{if(node['Temp Written Blocks']||node['Temp Read Blocks']||node['Sort Method'])
    nodes.push({type:node['Node Type'],sort:node['Sort Method'],temp_write:node['Temp Written Blocks']??0,
      temp_read:node['Temp Read Blocks']??0,rows:node['Actual Rows']});
    for(const child of node.Plans??[])visit(child);};
  visit(root);
  return {execution_ms:plan['Execution Time'],root:root['Node Type'],rows:root['Actual Rows'],
    shared_hit:root['Shared Hit Blocks']??0,shared_read:root['Shared Read Blocks']??0,
    temp_write:root['Temp Written Blocks']??0,temp_read:root['Temp Read Blocks']??0,nodes};
}
async function sqlActiveAggregates(client,ctx,plans=null){
  const t=performance.now();
  let index=0;
  const run=async(sql,params)=>{
    const result=await client.query(sql,params);
    if(plans){const explain=(await client.query(`EXPLAIN (ANALYZE,BUFFERS,FORMAT JSON) ${sql}`,params)).rows[0]['QUERY PLAN'][0];
      plans.push({query:index,plan:compactPlan(explain)});}
    index++;return result;
  };
  const rows=(await run(`WITH base AS (
      SELECT fact->>'station' AS station,fact->>'estadoCodigo' AS state,
        (fact->>'pending')::boolean AS pending,(fact->>'delivered')::boolean AS delivered,
        fact->>'nextStation' AS next_station,fact->>'orderCode' AS order_code,
        (fact->>'enteredTs')::numeric AS entered_ms,(fact->>'startedTs')::numeric AS started_ms,
        (fact->>'dueTs')::numeric AS due_ms,(fact->>'remainingMs')::numeric AS remaining_ms,
        (fact->>'processMin')::numeric AS process_min,
        (fact->>'capacidadRestanteMin')::numeric AS capacity_min,
        (fact->>'retrabajos')::numeric AS reworks,
        (fact->'calidad'->>'materialsShortage')::boolean AS material_shortage,
        (fact->'calidad'->>'tieneNoConformidad')::boolean AS open_nc
      FROM p6_summary_probe.facts WHERE laboratory_id=$1
    ), dynamic AS (
      SELECT *,state IN ('EN_COLA','ASIGNADA','EN_PROCESO','INSPECCION','RETRABAJO','BLOQUEADA') AS wip,
        floor(greatest(0::numeric,(coalesce(started_ms,$2::numeric)-entered_ms)/3600000)*10+0.5)/10 AS waiting_h,
        CASE WHEN due_ms IS NULL THEN NULL ELSE floor(((due_ms-($2::numeric+remaining_ms))/3600000)*10+0.5)/10 END AS buffer_h
      FROM base WHERE NOT delivered
    ), classified AS (
      SELECT *,CASE WHEN pending THEN 'ok' WHEN buffer_h<0 THEN 'incumplido'
        WHEN $3::numeric IS NOT NULL AND buffer_h<$3::numeric THEN 'en-riesgo' ELSE 'ok' END AS sla FROM dynamic
    ) SELECT station,count(*)::int AS units,count(*) FILTER(WHERE wip)::int AS wip,
      coalesce(sum(waiting_h) FILTER(WHERE wip),0)::float8 AS wait_total,
      coalesce(sum(process_min) FILTER(WHERE wip),0)::float8 AS process_total,
      count(*) FILTER(WHERE sla<>'ok')::int AS risk,
      coalesce(sum(reworks),0)::int AS reworks,
      count(*) FILTER(WHERE pending)::int AS pending,
      count(*) FILTER(WHERE wip AND next_station IS NOT NULL)::int AS next_count,
      count(*) FILTER(WHERE state='RETRABAJO')::int AS rework_count,
      count(*) FILTER(WHERE state='BLOQUEADA' AND material_shortage)::int AS blocked_material,
      count(*) FILTER(WHERE open_nc)::int AS open_nc
    FROM classified GROUP BY station ORDER BY station`,
    [LAB_ID,ctx.now,ctx.p.plazos?.umbralRiesgoH??null])).rows;
  const incoming=(await run(`SELECT fact->>'nextStation' AS station,count(*)::int AS n
    FROM p6_summary_probe.facts WHERE laboratory_id=$1 AND (fact->>'delivered')::boolean=false
      AND (fact->>'estadoCodigo') IN ('EN_COLA','ASIGNADA','EN_PROCESO','INSPECCION','RETRABAJO','BLOQUEADA')
      AND fact->>'nextStation' IS NOT NULL GROUP BY 1`,[LAB_ID])).rows;
  const global=(await run(`WITH base AS (
      SELECT fact->>'estadoCodigo' AS state,(fact->>'pending')::boolean AS pending,
        (fact->>'delivered')::boolean AS delivered,fact->>'orderCode' AS order_code,
        (fact->>'dueTs')::numeric AS due_ms,(fact->>'remainingMs')::numeric AS remaining_ms,
        (fact->>'capacidadRestanteMin')::numeric AS capacity_min,
        (fact->'calidad'->>'materialsShortage')::boolean AS material_shortage,
        (fact->'calidad'->>'tieneNoConformidad')::boolean AS open_nc
      FROM p6_summary_probe.facts WHERE laboratory_id=$1
    ), dynamic AS (
      SELECT *,CASE WHEN due_ms IS NULL THEN NULL
        ELSE floor(((due_ms-($2::numeric+remaining_ms))/3600000)*10+0.5)/10 END AS buffer_h
      FROM base WHERE NOT delivered
    ), classified AS (
      SELECT *,CASE WHEN pending THEN 'ok' WHEN buffer_h<0 THEN 'incumplido'
        WHEN $3::numeric IS NOT NULL AND buffer_h<$3::numeric THEN 'en-riesgo' ELSE 'ok' END AS sla
      FROM dynamic
    ) SELECT count(*) FILTER(WHERE NOT pending)::int AS live,
      count(*) FILTER(WHERE NOT pending AND sla<>'ok')::int AS risk,
      count(DISTINCT order_code) FILTER(WHERE NOT pending AND sla<>'ok')::int AS risk_orders,
      coalesce(sum(capacity_min) FILTER(WHERE NOT pending AND sla<>'ok'),0)::int AS committed_min,
      count(*) FILTER(WHERE NOT pending AND sla='incumplido')::int AS breached,
      count(*) FILTER(WHERE NOT pending AND sla='en-riesgo' AND buffer_h<$4::numeric)::int AS predicted,
      count(*) FILTER(WHERE NOT pending AND coalesce(buffer_h,0)<0)::int AS b0,
      count(*) FILTER(WHERE NOT pending AND coalesce(buffer_h,0)>=0 AND coalesce(buffer_h,0)<6)::int AS b1,
      count(*) FILTER(WHERE NOT pending AND coalesce(buffer_h,0)>=6 AND coalesce(buffer_h,0)<18)::int AS b2,
      count(*) FILTER(WHERE NOT pending AND coalesce(buffer_h,0)>=18 AND coalesce(buffer_h,0)<48)::int AS b3,
      count(*) FILTER(WHERE NOT pending AND coalesce(buffer_h,0)>=48)::int AS b4,
      count(*) FILTER(WHERE state IN ('EN_COLA','ASIGNADA','EN_PROCESO','INSPECCION','RETRABAJO','BLOQUEADA'))::int AS wip,
      count(*) FILTER(WHERE state='RETRABAJO')::int AS rework,
      count(*) FILTER(WHERE state='BLOQUEADA' AND material_shortage)::int AS blocked_material,
      count(*) FILTER(WHERE open_nc)::int AS open_nc
    FROM classified`,[LAB_ID,ctx.now,ctx.p.plazos?.umbralRiesgoH??null,
    ctx.p.plazos?.umbralIncumplimientoH??null])).rows[0];
  const quality=(await run(`SELECT fact->>'estadoCodigo' AS state,count(*)::int AS units,
    count(*) FILTER(WHERE (fact->>'pending')::boolean=false AND fact->'calidad'->>'paso'='APROBADO')::int AS released
    FROM p6_summary_probe.facts WHERE laboratory_id=$1 GROUP BY 1 ORDER BY 1`,[LAB_ID])).rows;
  const forecast=(await run(`SELECT future.station,count(*)::int AS n FROM p6_summary_probe.facts f,
    LATERAL jsonb_array_elements_text(f.fact->'futureStations') AS future(station)
    WHERE f.laboratory_id=$1 AND (f.fact->>'delivered')::boolean=false GROUP BY future.station ORDER BY future.station`,[LAB_ID])).rows;
  const registeredNc=(await run(`SELECT count(DISTINCT nc.unit_id)::int AS n
    FROM nonconformities nc JOIN production_units pu ON (pu.laboratory_id,pu.id)=(nc.laboratory_id,nc.unit_id)
    WHERE nc.laboratory_id=$1 AND nc.status<>'cerrada' AND pu.status<>'entregada'`,[LAB_ID])).rows[0].n;
  return {rows,incoming,global,quality,forecast,registeredNc,ms:performance.now()-t,
    bytes:Buffer.byteLength(JSON.stringify({rows,incoming,global,quality,forecast,registeredNc}))};
}
function stationAggregateDiff(aggregate,model){
  const by=Object.fromEntries(aggregate.rows.map(r=>[r.station,r]));
  const incoming=Object.fromEntries(aggregate.incoming.map(r=>[r.station,r.n]));
  return model.stations.flatMap(s=>{
    const r=by[s.id]??{units:0,wip:0,wait_total:0,process_total:0,risk:0,reworks:0,pending:0};
    const check={unidadesEnEstacion:r.units,wip:r.wip,waitH:r.wip?round1(r.wait_total/r.wip):0,
      processMin:r.wip?Math.round(r.process_total/r.wip):s.processMin,
      slaRisk:r.risk,retrabajos:r.reworks,incoming:(incoming[s.id]??0)+r.pending};
    return Object.entries(check).filter(([k,v])=>s[k]!==v).map(([k,v])=>({station:s.id,key:k,expected:s[k],actual:v}));
  });
}
function globalAggregateDiff(aggregate,data){
  const {global:g,quality,forecast}=aggregate,{model,parameters}=data;
  const checks={
    live:[g.live,model.sla.counts.live],risk:[g.risk,model.sla.counts.atRisk],
    riskOrders:[g.risk_orders,model.sla.counts.ordersAtRisk],
    committedMin:[g.committed_min,model.sla.committedMin],
    breached:[g.breached,model.sla.prediccion.incumplidas],
    predicted:[parameters.plazos?.umbralIncumplimientoH==null?null:g.predicted,model.sla.prediccion.predichas],
    wip:[g.wip,model.kpis.find(k=>k.id==='wip').value],
    rework:[g.rework,model.calidad.retrabajosActivos],
    openNc:[g.open_nc,model.calidad.ncAbiertas],
    released:[sum(quality,r=>r.released),model.calidad.liberadas],
    destajo:[g.live,model.destajo.unidadesSinRegistro]};
  for(let i=0;i<5;i++)checks[`bucket${i}`]=[g[`b${i}`],model.sla.buckets[i]];
  const stateCounts=Object.fromEntries(quality.map(r=>[r.state,r.units]));
  for(const [state,n] of Object.entries(model.calidad.porEstado))checks[`quality:${state}`]=[stateCounts[state]??0,n];
  const futureCounts=Object.fromEntries(forecast.map(r=>[r.station,r.n]));
  for(const station of model.stations)checks[`future:${station.id}`]=[futureCounts[station.id]??0,
    sum(parameters.capacityForecast,d=>d[station.id]??0)];
  return Object.entries(checks).filter(([,pair])=>pair[0]!==pair[1]).map(([key,[actual,expected]])=>({key,actual,expected}));
}
function stationsFromSql(aggregate,ctx){
  const stations=stationsOf(ctx.estructura),flow=ctx.p.stationFlow;
  const by=Object.fromEntries(aggregate.rows.map(r=>[r.station,r]));
  const next=Object.fromEntries(aggregate.incoming.map(r=>[r.station,r.n]));
  const costs=ctx.p.costs,restr=ctx.p.restricciones;
  const rows=stations.map(s=>{
    const a=by[s.id]??{units:0,wip:0,wait_total:0,process_total:0,risk:0,reworks:0,pending:0};
    const cfg=flow[s.id]??{capacityUnitsDay:0,processedToday:0,procesoMin:0,waitBaseH:0,headcount:0,turno:'—'};
    const wip=a.wip,waitH=wip?a.wait_total/wip:0,processMin=wip?a.process_total/wip:cfg.procesoMin;
    const capacityTotal=cfg.capacityUnitsDay||0,processedToday=cfg.processedToday||0;
    const used=processedToday+wip,available=capacityTotal-used,overload=Math.max(0,-available);
    const incoming=(next[s.id]??0)+a.pending,reserved=Math.min(Math.max(0,available),incoming);
    const utilization=Math.round(used/Math.max(capacityTotal,1)*100);
    return {unidadesEnEstacion:a.units,incoming,sobrecapacidad:overload,capacityFree:available-reserved,
      motivoSobrecapacidad:overload>0?`${processedToday} procesadas hoy + ${wip} en proceso = ${used} UP utilizadas frente a ${capacityTotal} UP de capacidad total: exceso de ${overload} UP que no alcanzan a procesarse hoy`:null,
      id:s.id,label:s.label,index:s.index,icon:s.icon,tile:s.tile,bar:s.bar,kind:s.kind,
      responsable:cfg.responsable||s.responsable||null,headcount:cfg.headcount,turno:cfg.turno,
      wip,waitH:round1(waitH),processMin:Math.round(processMin||0),capacityTotal,processedToday,
      load:used,capacityUsed:used,capacityReserved:reserved,capacityAvailable:available,
      utilization,saturacion:ctx.motor.nivelSaturacion(utilization),flowEff:wip?
        Math.round(processMin/60/Math.max(waitH+processMin/60,0.01)*100):null,
      slaRisk:a.risk,retrabajos:a.reworks,units:[],configurada:Boolean(flow[s.id])};
  });
  const maxSat=Math.max(...rows.map(r=>r.utilization),1),maxWait=Math.max(...rows.map(r=>r.waitH),0.1);
  const totalWip=Math.max(sum(rows,r=>r.wip),1),maxRisk=Math.max(...rows.map(r=>r.slaRisk),1);
  for(const r of rows){
    const pesos=restr.pesos;
    const score=pesos?pesos.utilizacion*r.utilization/maxSat+pesos.espera*r.waitH/maxWait+
      pesos.wip*r.wip/totalWip*(rows.length/2)+pesos.riesgo*r.slaRisk/maxRisk:null;
    r.constraintScore=score==null?null:Math.round(Math.min(100,Math.max(0,score)));
    const excess=Math.max(0,r.wip-r.capacityTotal);
    r.costOfDelay=costs?Math.round(excess*costs.costoDemoraPorPUDia+r.wip*r.waitH*costs.costoHoraEsperaWIP):null;
    r.prioridad=r.constraintScore==null?null:r.constraintScore>=75?'critica':r.constraintScore>=50?'alta':r.constraintScore>=30?'media':'baja';
    r.accion=ctx.p.constraintActions[r.id]?.[0]||null;
  }
  return rows;
}
function basicModelFromSql(aggregate,ctx,baseline){
  const stations=stationsFromSql(aggregate,ctx),capacity=ctx.motor.computeCapacity(stations);
  const constraint=ctx.motor.computeActiveConstraint(stations),g=aggregate.global;
  const status=Object.fromEntries(aggregate.quality.map(r=>[r.state,r.units]));
  const count=state=>status[state]??0;
  const calidad={pendientesInspeccion:count('INSPECCION'),retrabajosActivos:count('RETRABAJO'),
    bloqueadas:count('BLOQUEADA'),liberadas:sum(aggregate.quality,r=>r.released),
    listasLogistica:count('COMPLETADA'),entregadas:count('ENTREGADA'),ncAbiertas:g.open_nc,
    porEstado:Object.fromEntries(Object.keys(ctx.motor.UP_ESTADOS).map(state=>[state,count(state)])),
    ncRegistros:[]};
  const dailyCapacityMin=sum(stations,s=>s.capacityTotal*(ctx.p.stationFlow[s.id]?.procesoMin||0));
  const threshold=ctx.p.plazos?.umbralIncumplimientoH??null;
  const predicted=threshold==null?null:g.predicted,total=predicted==null?null:g.breached+predicted;
  const sla={atRisk:[],ordersAtRisk:[],committedMin:g.committed_min,
    committedPct:Math.round(g.committed_min/Math.max(dailyCapacityMin,1)*100),
    prediccion:{incumplidas:g.breached,predichas:predicted,total,
      probabilidad:total==null?null:g.live?Math.round(total/g.live*100):0,umbral:threshold},
    live:[],counts:{atRisk:g.risk,ordersAtRisk:g.risk_orders,live:g.live},
    buckets:[g.b0,g.b1,g.b2,g.b3,g.b4]};
  const destajo={registros:0,pagables:0,sinEvidencia:0,estimadoTotal:null,
    unidadesConRegistro:0,unidadesSinRegistro:g.live,estacionesSinRegistro:0};
  return {stations,capacity,constraint,calidad,sla,destajo};
}
function basicModelDiff(actual,summary){
  return Object.keys(actual).filter(key=>{
    const projected=key==='constraint'&&actual.constraint?{...actual.constraint,
      siguiente:actual.constraint.siguiente?{...actual.constraint.siguiente,units:[]}:null}:actual[key];
    return !isDeepStrictEqual(normalize(projected),normalize(summary.model[key]));
  });
}
let efficiencyOrderBy=true;
async function sqlEfficiency(client,ctx,plans=null){
  const days=ctx.p.history.map(d=>d.iso),start=performance.now();
  const sql=`WITH records AS (
      SELECT fact->'eficiencia' AS e FROM p6_summary_probe.facts
      WHERE laboratory_id=$1 AND fact->'eficiencia'->>'entregaDia'=ANY($2::text[])
    ), values_by_unit AS (
      SELECT e->>'entregaDia' AS day,coalesce((e->>'visitas')::numeric,0) AS visits,
        coalesce((e->>'visitasConInicio')::numeric,0) AS started_visits,
        coalesce((e->>'segundosProceso')::numeric,0) AS process_seconds,
        (e->>'segundosCiclo')::numeric AS cycle_seconds,
        (e->>'minutosEstandar')::numeric AS standard_minutes,
        (e->>'horasDesdeIngreso')::numeric AS input_hours FROM records
    ), measures AS (
      SELECT *,visits>0 AND started_visits=visits AND cycle_seconds>0 AS complete,
        CASE WHEN $3::numeric>0 AND input_hours>=0 THEN least(100,
          (standard_minutes/60)/greatest(1,(input_hours/24)*$3::numeric)*100) ELSE NULL END AS estimate
      FROM values_by_unit
    ) SELECT day,count(*)::int AS delivered,
      coalesce(sum(visits),0)::float8 AS visits,coalesce(sum(started_visits),0)::float8 AS started_visits,
      count(*) FILTER(WHERE complete)::int AS measured,
      coalesce(sum(process_seconds) FILTER(WHERE complete),0)::float8 AS process_seconds,
      coalesce(sum(cycle_seconds) FILTER(WHERE complete),0)::float8 AS cycle_seconds,
      count(estimate)::int AS estimated,
      CASE WHEN count(estimate)>0 THEN floor(avg(estimate)+0.5)::int ELSE NULL END AS estimate_day
      FROM measures GROUP BY day${efficiencyOrderBy?' ORDER BY day':''}`;
  const params=[LAB_ID,days,ctx.p.plazos?.jornadaH??null];
  const rows=(await client.query(sql,params)).rows;
  if(plans){const explain=(await client.query(`EXPLAIN (ANALYZE,BUFFERS,FORMAT JSON) ${sql}`,params)).rows[0]['QUERY PLAN'][0];
    plans.push({query:'efficiency',plan:compactPlan(explain)});}
  return {rows,days,ms:performance.now()-start,bytes:Buffer.byteLength(JSON.stringify(rows))};
}
function efficiencyFromSql(aggregate,ctx){
  const by=Object.fromEntries(aggregate.rows.map(r=>[r.day,r]));
  const series=aggregate.days.map((iso,i)=>{
    const row=by[iso];
    return {iso,medida:row?.measured&&row.cycle_seconds>0?
      Math.round(row.process_seconds/row.cycle_seconds*100):null,
    estimada:row?.estimate_day??null,day:ctx.p.history[i]?.day??iso};
  });
  const period=days=>{
    const rows=days.map(d=>by[d]).filter(Boolean);
    const process=sum(rows,r=>r.process_seconds),cycle=sum(rows,r=>r.cycle_seconds);
    const measured=sum(rows,r=>r.measured),delivered=sum(rows,r=>r.delivered);
    const estimates=rows.map(r=>r.estimate_day).filter(v=>v!==null);
    return {medida:{valor:measured&&cycle>0?Math.round(process/cycle*100):null,
      upMedidas:measured,upEntregadas:delivered,visitas:sum(rows,r=>r.visits),
      visitasConInicio:sum(rows,r=>r.started_visits),horasProceso:process/3600,horasCiclo:cycle/3600},
      estimada:{valor:estimates.length?Math.round(sum(estimates,v=>v)/estimates.length):null,
        upEntregadas:delivered,diasConEntregas:estimates.length}};
  };
  const now=period(aggregate.days.slice(-7)),prev=period(aggregate.days.slice(-14,-7));
  const n=aggregate.days.slice(-7).length;
  const cobertura=`${now.medida.upMedidas} de ${now.medida.upEntregadas} UP entregadas (${n} días) con inicio en todas sus visitas · `
    +`${now.medida.visitasConInicio} de ${now.medida.visitas} visitas con inicio`;
  const base={...now,cobertura};
  let kpi;
  if(now.medida.valor!=null){
    kpi={...base,fuente:'medida',value:now.medida.valor,display:`${now.medida.valor}%`,label:'Eficiencia de Flujo',
      delta:prev.medida.valor==null?null:now.medida.valor-prev.medida.valor,
      hint:`Medida: Σ (salida − inicio) de las visitas ÷ Σ tiempo de ciclo (incorporación → entrega) · ${cobertura}`};
  }else if(now.estimada.valor!=null){
    kpi={...base,fuente:'estimada',value:now.estimada.valor,display:`${now.estimada.valor}% est.`,label:'Eficiencia de Flujo (estimada)',
      delta:prev.estimada.valor==null?null:now.estimada.valor-prev.estimada.valor,
      hint:`Estimación, no medición: ninguna UP entregada en ${n} días tiene inicio en todas sus visitas (${cobertura}). `+
        'Minutos estándar de la ruta ÷ tiempo de ciclo en horas laborables (días desde el ingreso × jornada configurada)'};
  }else{
    kpi={...base,fuente:null,value:null,display:'—',label:'Eficiencia de Flujo',delta:null,
      hint:`Sin UP entregadas con medición completa ni estimación posible en ${n} días (la estimación requiere la jornada configurada) · ${cobertura}`};
  }
  return {series,kpi};
}
function flowKpiRow(eff){
  return {id:'flowEff',label:eff.label,short:'Eficiencia',value:eff.value,display:eff.display,
    delta:eff.delta,good:'up',hint:eff.hint,fuente:eff.fuente,cobertura:eff.cobertura,
    sub:eff.fuente==='medida'?`Medida · ${eff.medida.upMedidas} de ${eff.medida.upEntregadas} UP`:
      eff.fuente==='estimada'?'Estimación · minutos estándar':'Sin datos'};
}
function kpisFromSql(aggregate,basic,efficiency,ctx){
  const g=aggregate.global,{stations,capacity}=basic,p=ctx.p,periodo=ctx.prepared.entrada.periodo;
  const wip=g.wip,throughput=stations.find(s=>s.kind==='entrega')?.processedToday??0;
  const risk=p.plazos?.umbralRiesgoH==null?null:g.risk;
  const reworkPct=wip?round1(g.rework/wip*100):0;
  const duwot=periodo.throughputDia?round1(wip/periodo.throughputDia):null;
  const precision=kpiPrecisionPronostico(p.forecastAccuracy,p.forecastEstado);
  const d=(a,b)=>a==null||b==null?null:round1(a-b);
  return [
    {id:'throughput',label:'Producción Diaria',short:'Producción Diaria',value:throughput,display:`${throughput} UP`,unit:'UP',delta:d(throughput,periodo.throughputAyer),good:'up',hint:'UP entregadas hoy (cierre de la estación Entrega)'},
    {id:'otd',label:'Entregas a Tiempo',short:'Entregas a Tiempo',value:periodo.otd??null,display:periodo.otd==null?'—':`${periodo.otd}%`,delta:d(periodo.otd,periodo.otdPrev),good:'up',hint:'UP entregadas en o antes de su Fecha Compromiso, últimos 7 días'},
    {id:'leadTime',label:'Tiempo de Ciclo',short:'Tiempo de Ciclo',value:periodo.leadTime??null,display:periodo.leadTime==null?'—':`${periodo.leadTime} días`,unit:'días',delta:d(periodo.leadTime,periodo.leadTimePrev),good:'down',hint:'Promedio ingreso → entrega de las UP entregadas, últimos 7 días'},
    flowKpiRow(efficiency.kpi),
    {id:'rework',label:'Retrabajo',short:'Retrabajo',value:reworkPct,display:`${reworkPct}%`,delta:null,good:'down',hint:'% del Trabajo en Proceso con estado Retrabajo (ahora)'},
    {id:'wip',label:'Trabajo en Proceso',short:'Trabajo en Proceso',value:wip,display:`${wip} UP`,unit:'UP',delta:d(wip,periodo.wipAyer),good:'down',hint:'UP en estados En cola, Asignada, En proceso, Inspección, Retrabajo o Bloqueada (no incluye Creada, Completada ni Entregada)'},
    {id:'capacity',label:'Utilización',short:'Utilización',value:capacity.utilization,display:`${capacity.utilization}%`,delta:null,good:'flat',hint:`Capacidad Utilizada ${capacity.used} ÷ Capacidad Total ${capacity.total} UP × 100 (todas las estaciones, hoy)`},
    {id:'slaRisk',label:'Riesgo de Entrega',short:'Riesgo de Entrega',value:risk,display:risk==null?'—':`${risk} UP`,unit:'UP',delta:null,good:'down',hint:`UP no entregadas con Buffer Disponible menor a ${p.plazos?.umbralRiesgoH??'—'} h o con Fecha Compromiso ya incumplida`,tone:risk>0?'danger':'ok'},
    {id:'duwot',label:'Días de Trabajo en Proceso',short:'Días TEP',value:duwot,display:duwot==null?'—':`${duwot} días`,unit:'días',delta:null,good:'down',hint:'Trabajo en proceso ÷ producción diaria media de 7 días (Ley de Little)'},
    {id:'forecast',label:'Precisión del Pronóstico',short:'Pronóstico',value:precision.value,display:precision.display,delta:null,good:'up',hint:precision.hint,sub:precision.sub},
  ];
}
function forecastFromSql(aggregate,basic,ctx){
  const p=ctx.p,dias=p.plazos?.diasHabiles??null;
  const empty={limitante:null,capacidadDiaria:0,capacidadSemana:0,enRetrabajo:0,reworkShare:0,
    perdidaRetrabajo:0,capacidadEfectiva:0,cargaLimitante:0,cargaInsuficiente:0,
    demandaNoAtendida:0,produccionEsperada:0,brecha:0,brechaPct:0,significativa:false,
    factores:[],pasos:[],porEstacion:[],dias:[],diasHabiles:dias};
  if(!dias)return {...empty,pendiente:'Configuración pendiente: días hábiles por semana (Configuración › Plazos de producción).'};
  if(!basic.stations.length)return empty;
  const limitante=[...basic.stations].sort((a,b)=>a.capacityTotal-b.capacityTotal||b.constraintScore-a.constraintScore)[0];
  const capacidadDiaria=limitante.capacityTotal,capacidadSemana=capacidadDiaria*dias;
  const enRetrabajo=aggregate.global.rework,reworkShare=aggregate.global.wip?enRetrabajo/aggregate.global.wip:0;
  const perdidaRetrabajo=Math.round(capacidadSemana*reworkShare),capacidadEfectiva=capacidadSemana-perdidaRetrabajo;
  const porEstacion=basic.stations.map(r=>{
    const demanda=sum(p.capacityForecast,d=>d[r.id]||0),capacidad=r.capacityTotal*dias,carga=r.wip+demanda;
    const utilizacion=Math.round(carga/Math.max(capacidad,1)*100);
    return {id:r.id,label:r.label,tep:r.wip,demanda,carga,capacidad,utilizacion,
      saturacion:ctx.motor.nivelSaturacion(utilizacion)};
  });
  const lim=porEstacion.find(x=>x.id===limitante.id);
  const produccionEsperada=Math.max(0,Math.min(lim.carga,capacidadEfectiva));
  const cargaInsuficiente=capacidadEfectiva-produccionEsperada;
  const demandaNoAtendida=Math.max(0,lim.carga-capacidadEfectiva);
  const brecha=capacidadSemana-produccionEsperada,brechaPct=Math.round(brecha/Math.max(capacidadSemana,1)*100);
  const diasSerie=p.capacityForecast.map(d=>({day:d.day,demanda:d[limitante.id]||0,capacidad:capacidadDiaria}));
  const alta=p.restricciones.saturacion?.alta??null;
  const saturadas=alta==null?[]:porEstacion.filter(x=>x.utilizacion>=alta).sort((a,b)=>b.utilizacion-a.utilizacion);
  const bloqueadasMaterial=aggregate.global.blocked_material,ncAbiertas=basic.calidad.ncAbiertas;
  const factores=[
    {id:'restricciones',label:'Cuello de botella',activo:true,valor:`${capacidadDiaria} UP/día`,
      detalle:`${limitante.label} tiene la menor capacidad (${capacidadDiaria} UP/día × ${dias} días = ${capacidadSemana} UP): fija el techo del sistema`+
        (basic.constraint&&basic.constraint.id!==limitante.id?`. Cuello de botella hoy: ${basic.constraint.label}`:'')},
    {id:'capacidad',label:'Falta de capacidad',activo:demandaNoAtendida>0,valor:`${demandaNoAtendida} UP`,
      detalle:demandaNoAtendida>0?
        `Carga en ${limitante.label} ${lim.carga} UP (${lim.tep} en proceso + ${lim.demanda} por llegar) > capacidad efectiva ${capacidadEfectiva} UP: ${demandaNoAtendida} UP pasan a la semana siguiente`:
        `La capacidad efectiva (${capacidadEfectiva} UP) cubre la carga conocida (${lim.carga} UP)`},
    {id:'saturacion',label:'Saturación',activo:saturadas.length>0,valor:`${saturadas.length} est.`,
      detalle:alta==null?'Sin umbrales de saturación configurados (configuración pendiente)':saturadas.length?
        `Utilización prevista ≥ ${alta} %: ${saturadas.map(x=>`${x.label} ${x.utilizacion}%`).join(' · ')}`:
        `Ninguna estación con utilización prevista ≥ ${alta} %`},
    {id:'materiales',label:'Riesgo de materiales',activo:bloqueadasMaterial>0,valor:`${bloqueadasMaterial} UP`,
      detalle:bloqueadasMaterial>0?'UP con material faltante (sin existencia para surtir): Calidad no puede liberarlas sin justificación':'Sin UP con material faltante'},
    {id:'calidad',label:'Riesgo de calidad',activo:enRetrabajo>0||ncAbiertas>0,
      valor:perdidaRetrabajo>0?`−${perdidaRetrabajo} UP`:'0 UP',
      detalle:`${enRetrabajo} UP en retrabajo (${round1(reworkShare*100)} % del Trabajo en Proceso) consumen ${perdidaRetrabajo} UP de capacidad · ${ncAbiertas} UP con no conformidad abierta`},
  ];
  const pasos=[
    {id:'capacidad',label:'Capacidad próxima semana',valor:capacidadSemana,tipo:'base'},
    {id:'retrabajo',label:'Retrabajo (riesgo de calidad)',valor:-perdidaRetrabajo,tipo:'resta'},
    {id:'carga',label:`Carga insuficiente en ${limitante.label}`,valor:-cargaInsuficiente,tipo:'resta'},
    {id:'esperada',label:'Producción esperada',valor:produccionEsperada,tipo:'total'},
  ];
  return {limitante:{id:limitante.id,label:limitante.label},capacidadDiaria,capacidadSemana,
    enRetrabajo,reworkShare,perdidaRetrabajo,capacidadEfectiva,cargaLimitante:lim.carga,
    cargaInsuficiente,demandaNoAtendida,produccionEsperada,brecha,brechaPct,
    significativa:brechaPct>=5||demandaNoAtendida>0,factores,pasos,porEstacion,dias:diasSerie,diasHabiles:dias};
}
function validationFromSql(aggregate,basic,kpis,forecast){
  const checks=[],add=(grupo,regla,ok,detalle)=>checks.push({grupo,regla,ok:!!ok,detalle});
  const pct=(a,b)=>Math.round(a/Math.max(b,1)*100),c=basic.capacity;
  add('Capacidad','Total = Utilizada + Disponible · Sistema',c.total===c.used+c.available,
    `${c.total} = ${c.used} + (${c.available})`);
  add('Capacidad','Disponible = Libre + Reservada · Sistema',c.available===c.free+c.reserved,
    `${c.available} = ${c.free} + ${c.reserved}`);
  add('Capacidad','Utilización = Utilizada ÷ Total × 100 · Sistema',c.utilization===pct(c.used,c.total),
    `${c.used} ÷ ${c.total} = ${c.utilization}%`);
  for(const r of basic.stations){
    add('Capacidad',`Total = Utilizada + Disponible · ${r.label}`,r.capacityTotal===r.capacityUsed+r.capacityAvailable,
      `${r.capacityTotal} = ${r.capacityUsed} + (${r.capacityAvailable})`);
    add('Capacidad',`Disponible = Libre + Reservada · ${r.label}`,r.capacityAvailable===r.capacityFree+r.capacityReserved,
      `${r.capacityAvailable} = ${r.capacityFree} + ${r.capacityReserved}`);
    add('Capacidad',`Utilización y Sobrecapacidad · ${r.label}`,
      r.utilization===pct(r.capacityUsed,r.capacityTotal)&&(r.capacityUsed>r.capacityTotal)===(r.sobrecapacidad>0),
      `${r.capacityUsed} ÷ ${r.capacityTotal} = ${r.utilization}%${r.sobrecapacidad?` · sobrecapacidad ${r.sobrecapacidad} UP`:''}`);
  }
  const kpi=id=>kpis.find(k=>k.id===id)?.value;
  const wipEstados=aggregate.global.wip,wipEstaciones=sum(basic.stations,r=>r.wip);
  add('Trabajo en Proceso','Indicador = UP en estados oficiales = Σ estaciones',
    kpi('wip')===wipEstados&&wipEstados===wipEstaciones,
    `${kpi('wip')} = ${wipEstados} = ${wipEstaciones}`);
  add('Trabajo en Proceso','No incluye Completada ni Entregada',true,'6 estados oficiales');
  if(kpi('slaRisk')!=null)add('Riesgo de Entrega','Indicador = Σ por estación',
    kpi('slaRisk')===sum(basic.stations,r=>r.slaRisk),`${kpi('slaRisk')} UP`);
  const entrega=basic.stations.find(r=>r.kind==='entrega');
  add('Producción Diaria','Indicador = UP procesadas hoy en Entrega',
    kpi('throughput')===(entrega?.processedToday??0),`${kpi('throughput')} = ${entrega?.processedToday??0}`);
  add('Utilización','Indicador = Utilización del sistema',kpi('capacity')===c.utilization,`${c.utilization}% = ${c.utilization}%`);
  const ncUnidades=aggregate.global.open_nc,unidadesConNcRegistrada=aggregate.registeredNc;
  add('Calidad','UP activas con NC pendiente = UP con registros abiertos visibles',
    ncUnidades===unidadesConNcRegistrada,`${ncUnidades} = ${unidadesConNcRegistrada}`);
  if(forecast.limitante){
    add('Pronóstico','Producción Esperada ≤ Capacidad Próxima Semana',
      forecast.produccionEsperada<=forecast.capacidadSemana,
      `${forecast.produccionEsperada} ≤ ${forecast.capacidadSemana}`);
    add('Pronóstico','Brecha = Retrabajo + Carga insuficiente',
      forecast.brecha===forecast.perdidaRetrabajo+forecast.cargaInsuficiente,
      `${forecast.brecha} = ${forecast.perdidaRetrabajo} + ${forecast.cargaInsuficiente}`);
  }
  const fallas=checks.filter(x=>!x.ok);
  return {checks,ok:fallas.length===0,fallas};
}
function installForecastCounts(ctx,aggregate){
  const counts=Object.fromEntries(stationsOf(ctx.estructura).map(s=>[s.id,0]));
  for(const r of aggregate.forecast)if(Object.hasOwn(counts,r.station))counts[r.station]=r.n;
  const days=ctx.p.plazos?.diasHabiles??null;
  ctx.p.capacityForecast=Array.from({length:days??0},(_,i)=>{
    const row={day:['Lun','Mar','Mié','Jue','Vie','Sáb','Dom'][i]};
    for(const [code,n] of Object.entries(counts))row[code]=Math.floor(n/days)+(i<n%days?1:0);
    return row;
  });
}
function publicSummaryFromSql(aggregate,efficiency,ctx,baseline){
  const basic=basicModelFromSql(aggregate,ctx,baseline);
  const kpis=kpisFromSql(aggregate,basic,efficiency,ctx);
  const pronostico=forecastFromSql(aggregate,basic,ctx);
  const validacion=validationFromSql(aggregate,basic,kpis,pronostico);
  const model={units:[],...basic,kpis,pronostico,validacion,
    periodo:ctx.prepared.entrada.periodo,eficienciaSerie:efficiency.series};
  return resumenTablero({model,parametros:ctx.p,hoy:ctx.prepared.hoy,estructura:ctx.estructura,
    economyVisible:baseline.economyVisible,costsVisible:ctx.estructura.costs_visible,
    hayOrdenes:baseline.hayOrdenes});
}
async function concurrentStrictSummary(baseline,n=20){
  const peers=Array.from({length:n},()=>new pg.Client({...ownerDb(cfg),statement_timeout:120000}));
  let peak=process.memoryUsage().rss;
  const watch=setInterval(()=>{peak=Math.max(peak,process.memoryUsage().rss);},10);
  const cpuStart=process.cpuUsage(),start=performance.now();
  try{
    const settled=await Promise.allSettled(peers.map(async client=>{
      const started=performance.now();
      await client.connect();
      try{
        await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
        const contextStart=performance.now();
        const ctx=await contextFromSources(client,[],baseline);
        const contextMs=performance.now()-contextStart,activeStart=performance.now();
        const aggregate=await sqlActiveAggregates(client,ctx);
        const activeMs=performance.now()-activeStart;
        installForecastCounts(ctx,aggregate);
        const dailyStart=performance.now();
        const daily=await sqlEfficiency(client,ctx);
        const dailyMs=performance.now()-dailyStart,composeStart=performance.now();
        const efficiency=efficiencyFromSql(daily,ctx);
        const result=publicSummaryFromSql(aggregate,efficiency,ctx,baseline);
        const composeMs=performance.now()-composeStart;
        await client.query('COMMIT');
        return {ms:performance.now()-started,bytes:Buffer.byteLength(JSON.stringify(result)),
          aggregate_bytes:aggregate.bytes,daily_rows:daily.rows.length,
          context_ms:contextMs,active_ms:activeMs,daily_ms:dailyMs,compose_ms:composeMs};
      }catch(error){await client.query('ROLLBACK').catch(()=>{});throw error;}
    }));
    const failed=settled.find(r=>r.status==='rejected');if(failed)throw failed.reason;
    const results=settled.map(r=>r.value);
    const durations=results.map(r=>r.ms).sort((a,b)=>a-b),cpu=process.cpuUsage(cpuStart);
    return {n,p95_ms:durations[Math.ceil(n*0.95)-1],max_ms:durations.at(-1),
      min_ms:durations[0],wall_ms:performance.now()-start,cpu_user_ms:cpu.user/1000,
      cpu_system_ms:cpu.system/1000,rss_peak_bytes:Math.max(peak,process.memoryUsage().rss),
      result_bytes:results[0].bytes,aggregate_bytes:results[0].aggregate_bytes,
      daily_rows:results[0].daily_rows,
      phases:Object.fromEntries(['context','active','daily','compose'].map(phase=>{
        const sorted=results.map(r=>r[`${phase}_ms`]).sort((a,b)=>a-b);
        return [phase,{p95_ms:sorted[Math.ceil(n*0.95)-1],max_ms:sorted.at(-1)}];
      }))};
  }finally{clearInterval(watch);await Promise.allSettled(peers.map(client=>client.end()));}
}

let app;
try{
  await c.connect();await old.connect();
  assert.equal((await c.query(`SELECT shobj_description(oid,'pg_database') AS marker FROM pg_database WHERE datname=current_database()`)).rows[0].marker,'entorno-prueba');
  app=await nuevaApp();const http=cliente(app);
  const recepcion=await sesion('recepcion'),coordinador=await sesion('coordinador'),tecnico=await sesion('tecnico');
  const captured=await capturarOrden(http,recepcion,{patient:'P6 resumen delta sintético'});
  await aprobarOrden(http,coordinador,captured.orderId,{incorporar:true});
  const unitId=(await owner.query('SELECT id FROM production_units WHERE laboratory_id=$1 AND order_id=$2 ORDER BY unit_number LIMIT 1',
    [LAB_ID,captured.orderId])).rows[0].id;
  const rev=(await owner.query('SELECT revision::text FROM production_units WHERE laboratory_id=$1 AND id=$2',[LAB_ID,unitId])).rows[0].revision;
  assert.equal((await http.post(tecnico,`/api/v1/produccion/unidades/${unitId}/inicio`,{expected_revision:rev})).status,200);
  await c.query('CREATE SCHEMA p6_summary_probe');
  await c.query(`CREATE TABLE p6_summary_probe.facts(laboratory_id uuid NOT NULL,ordinal int NOT NULL,
    unit_key text NOT NULL,fact jsonb NOT NULL,PRIMARY KEY(laboratory_id,ordinal),UNIQUE(laboratory_id,unit_key))`);
  await c.query(`CREATE TABLE p6_summary_probe.state(laboratory_id uuid PRIMARY KEY,version bigint NOT NULL)`);
  await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ');
  const before=await crearLecturaTablero(sinHiloTablero(config))(c,auth,{detalleEntregadas:false});
  const baselineSummary=resumenTablero(before);
  const startRows=(await c.query(`SELECT id,floor(extract(epoch FROM started_at)*1000)::bigint AS started_ms
    FROM production_units WHERE laboratory_id=$1`,[LAB_ID])).rows;
  const starts=new Map(startRows.map(r=>[r.id,r.started_ms==null?null:Number(r.started_ms)]));
  const facts=before.model.units.map(u=>narrow(u,starts.get(u.uuid),before.parametros.stationFlow));
  for(let i=0;i<facts.length;i+=300){
    await c.query(`INSERT INTO p6_summary_probe.facts
      SELECT $1,ordinal,unit_key,fact FROM jsonb_to_recordset($2::jsonb)
      AS x(ordinal int,unit_key text,fact jsonb)`,[LAB_ID,JSON.stringify(facts.slice(i,i+300)
        .map((fact,j)=>({ordinal:i+j,unit_key:fact.uuid??`pending:${fact.id}:${i+j}`,fact})))]);
  }
  await c.query('INSERT INTO p6_summary_probe.state VALUES($1,1)',[LAB_ID]);
  const baselineStart=performance.now();
  const baselineFacts=await readFacts(c);
  const baselineCtx=await contextFromSources(c,baselineFacts,before);
  const projectedBefore=summaryFromFacts(baselineFacts,baselineCtx,before);
  const aggregateBefore=await sqlActiveAggregates(c,baselineCtx);
  const aggregateBeforeDiff=stationAggregateDiff(aggregateBefore,before.model);
  const aggregateBeforeGlobalDiff=globalAggregateDiff(aggregateBefore,{model:before.model,parameters:baselineCtx.p});
  const sqlStationsBefore=stationsFromSql(aggregateBefore,baselineCtx);
  const sqlStationsBeforeParity=isDeepStrictEqual(normalize(sqlStationsBefore),normalize(before.model.stations.map(s=>({...s,units:[]}))));
  const sqlBasicBefore=basicModelFromSql(aggregateBefore,baselineCtx,before);
  const sqlBasicBeforeDiff=basicModelDiff(sqlBasicBefore,baselineSummary);
  const sqlEfficiencyBefore=await sqlEfficiency(c,baselineCtx);
  const efficiencyBefore=efficiencyFromSql(sqlEfficiencyBefore,baselineCtx);
  const sqlEfficiencyBeforeParity=isDeepStrictEqual(normalize(efficiencyBefore.series),normalize(baselineSummary.model.eficienciaSerie))
    &&isDeepStrictEqual(normalize(flowKpiRow(efficiencyBefore.kpi)),normalize(baselineSummary.model.kpis.find(k=>k.id==='flowEff')));
  const sqlKpisBefore=kpisFromSql(aggregateBefore,sqlBasicBefore,efficiencyBefore,baselineCtx);
  const sqlKpisBeforeParity=isDeepStrictEqual(normalize(sqlKpisBefore),normalize(baselineSummary.model.kpis));
  const sqlForecastBefore=forecastFromSql(aggregateBefore,sqlBasicBefore,baselineCtx);
  const sqlForecastBeforeParity=isDeepStrictEqual(normalize(sqlForecastBefore),normalize(baselineSummary.model.pronostico));
  const sqlValidationBefore=validationFromSql(aggregateBefore,sqlBasicBefore,sqlKpisBefore,sqlForecastBefore);
  const sqlValidationBeforeParity=isDeepStrictEqual(normalize(sqlValidationBefore),normalize(baselineSummary.model.validacion));
  const strictBeforeStart=performance.now();
  const strictBeforeCtx=await contextFromSources(c,[],before);
  const strictBeforeAgg=await sqlActiveAggregates(c,strictBeforeCtx);
  installForecastCounts(strictBeforeCtx,strictBeforeAgg);
  const strictBeforeEff=efficiencyFromSql(await sqlEfficiency(c,strictBeforeCtx),strictBeforeCtx);
  const strictBefore=publicSummaryFromSql(strictBeforeAgg,strictBeforeEff,strictBeforeCtx,before);
  const strictBeforeMs=performance.now()-strictBeforeStart;
  const strictBeforeParity=isDeepStrictEqual(normalize(strictBefore),normalize(baselineSummary));
  const baselineMs=performance.now()-baselineStart;
  const beforeParity=isDeepStrictEqual(normalize(projectedBefore),normalize(baselineSummary));
  if(!beforeParity)console.log(JSON.stringify({phase:'before',
    model_mismatch:Object.keys(baselineSummary.model).filter(k=>!isDeepStrictEqual(normalize(projectedBefore.model[k]),normalize(baselineSummary.model[k]))),
    top_mismatch:Object.keys(baselineSummary).filter(k=>k!=='model'&&!isDeepStrictEqual(normalize(projectedBefore[k]),normalize(baselineSummary[k]))),
    params_mismatch:Object.keys(baselineSummary.parametros).filter(k=>!isDeepStrictEqual(normalize(projectedBefore.parametros[k]),normalize(baselineSummary.parametros[k]))),
    stations_mismatch:baselineSummary.model.stations.map((s,i)=>({id:s.id,
      keys:Object.keys(s).filter(k=>!isDeepStrictEqual(projectedBefore.model.stations[i][k],s[k]))})).filter(s=>s.keys.length),
    sla_mismatch:Object.keys(baselineSummary.model.sla).filter(k=>!isDeepStrictEqual(projectedBefore.model.sla[k],baselineSummary.model.sla[k])),
    destajo_expected:baselineSummary.model.destajo,destajo_actual:projectedBefore.model.destajo,
    units_before:before.model.units.length,units_facts:baselineFacts.length,
    active_before:before.model.units.filter(u=>!u.delivered).length,
    active_facts:baselineFacts.filter(u=>!u.delivered).length}));
  await c.query('COMMIT');
  assert.equal(beforeParity,true,'paridad inicial completa');
  await old.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  assert.equal(Number((await old.query('SELECT version FROM p6_summary_probe.state WHERE laboratory_id=$1',[LAB_ID])).rows[0].version),1);
  const movedRevision=(await owner.query('SELECT revision::text FROM production_units WHERE laboratory_id=$1 AND id=$2',[LAB_ID,unitId])).rows[0].revision;
  const moved=await http.post(tecnico,`/api/v1/produccion/unidades/${unitId}/avance`,{expected_revision:movedRevision});
  assert.equal(moved.status,200,JSON.stringify(moved.body));
  const rawAfter=await leerUnidadesDeOrden(c,config,auth,captured.orderId,unitId);
  const publicAfter=(await unidadesBajoDemanda(c,config,auth,{unitId}))[0];
  assert.ok(publicAfter);
  const rawFact=narrow(publicAfter,rawAfter.items[0].started_at?Date.parse(rawAfter.items[0].started_at):null,
    before.parametros.stationFlow);
  assert.equal(rawFact.uuid,unitId);
  const walStart=(await c.query('SELECT pg_current_wal_lsn()::text AS lsn')).rows[0].lsn;
  const updateStart=performance.now();
  await c.query('BEGIN');
  const updated=await c.query(`UPDATE p6_summary_probe.facts SET fact=$3::jsonb
    WHERE laboratory_id=$1 AND unit_key=$2`,[LAB_ID,unitId,JSON.stringify(rawFact)]);
  assert.equal(updated.rowCount,1);
  await c.query('UPDATE p6_summary_probe.state SET version=2 WHERE laboratory_id=$1',[LAB_ID]);
  await c.query('COMMIT');
  const updateMs=performance.now()-updateStart;
  const walEnd=(await c.query('SELECT pg_current_wal_lsn()::text AS lsn')).rows[0].lsn;
  const walBytes=(await c.query('SELECT pg_wal_lsn_diff($1::pg_lsn,$2::pg_lsn)::text AS n',[walEnd,walStart])).rows[0].n;
  assert.equal(Number((await old.query('SELECT version FROM p6_summary_probe.state WHERE laboratory_id=$1',[LAB_ID])).rows[0].version),1);
  await old.query('ROLLBACK');
  await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  const projectedStart=performance.now();
  const updatedFacts=await readFacts(c);
  const afterCtx=await contextFromSources(c,updatedFacts,before);
  const projectedAfter=summaryFromFacts(updatedFacts,afterCtx,before);
  const aggregateAfter=await sqlActiveAggregates(c,afterCtx);
  const projectedMs=performance.now()-projectedStart;
  const oracleStart=performance.now();
  const after=await crearLecturaTablero(sinHiloTablero(config))(c,auth,{detalleEntregadas:false});
  const oracleMs=performance.now()-oracleStart;
  const oracleSummary=resumenTablero(after);
  const aggregateAfterDiff=stationAggregateDiff(aggregateAfter,after.model);
  const aggregateAfterGlobalDiff=globalAggregateDiff(aggregateAfter,{model:after.model,parameters:afterCtx.p});
  const sqlStationsAfter=stationsFromSql(aggregateAfter,afterCtx);
  const sqlStationsAfterParity=isDeepStrictEqual(normalize(sqlStationsAfter),normalize(after.model.stations.map(s=>({...s,units:[]}))));
  const sqlBasicAfter=basicModelFromSql(aggregateAfter,afterCtx,before);
  const sqlBasicAfterDiff=basicModelDiff(sqlBasicAfter,oracleSummary);
  const sqlEfficiencyAfter=await sqlEfficiency(c,afterCtx);
  const efficiencyAfter=efficiencyFromSql(sqlEfficiencyAfter,afterCtx);
  const sqlEfficiencyAfterParity=isDeepStrictEqual(normalize(efficiencyAfter.series),normalize(oracleSummary.model.eficienciaSerie))
    &&isDeepStrictEqual(normalize(flowKpiRow(efficiencyAfter.kpi)),normalize(oracleSummary.model.kpis.find(k=>k.id==='flowEff')));
  const sqlKpisAfter=kpisFromSql(aggregateAfter,sqlBasicAfter,efficiencyAfter,afterCtx);
  const sqlKpisAfterParity=isDeepStrictEqual(normalize(sqlKpisAfter),normalize(oracleSummary.model.kpis));
  const sqlForecastAfter=forecastFromSql(aggregateAfter,sqlBasicAfter,afterCtx);
  const sqlForecastAfterParity=isDeepStrictEqual(normalize(sqlForecastAfter),normalize(oracleSummary.model.pronostico));
  const sqlValidationAfter=validationFromSql(aggregateAfter,sqlBasicAfter,sqlKpisAfter,sqlForecastAfter);
  const sqlValidationAfterParity=isDeepStrictEqual(normalize(sqlValidationAfter),normalize(oracleSummary.model.validacion));
  const strictAfterStart=performance.now();
  const strictAfterCtx=await contextFromSources(c,[],before);
  const strictAfterAgg=await sqlActiveAggregates(c,strictAfterCtx);
  installForecastCounts(strictAfterCtx,strictAfterAgg);
  const strictAfterEff=efficiencyFromSql(await sqlEfficiency(c,strictAfterCtx),strictAfterCtx);
  const strictAfter=publicSummaryFromSql(strictAfterAgg,strictAfterEff,strictAfterCtx,before);
  const strictAfterMs=performance.now()-strictAfterStart;
  const strictAfterParity=isDeepStrictEqual(normalize(strictAfter),normalize(oracleSummary));
  const statsSql=`SELECT blks_hit,blks_read,tup_returned,temp_bytes FROM pg_stat_database WHERE datname=current_database()`;
  await c.query('SELECT pg_stat_clear_snapshot()');
  const statsBefore=(await c.query(statsSql)).rows[0];
  const concurrent=await concurrentStrictSummary(before,20);
  await c.query('SELECT pg_stat_clear_snapshot()');
  const statsAfter=(await c.query(statsSql)).rows[0];
  concurrent.pg_stats_delta=Object.fromEntries(Object.keys(statsBefore).map(k=>[k,
    (BigInt(statsAfter[k])-BigInt(statsBefore[k])).toString()]));
  const plans=[];
  await sqlActiveAggregates(c,strictAfterCtx,plans);
  await sqlEfficiency(c,strictAfterCtx,plans);
  const parity=isDeepStrictEqual(normalize(projectedAfter),normalize(oracleSummary));
  const mismatch=Object.keys(oracleSummary.model).filter(k=>!isDeepStrictEqual(normalize(projectedAfter.model[k]),normalize(oracleSummary.model[k])));
  const topMismatch=Object.keys(oracleSummary).filter(k=>k!=='model'&&!isDeepStrictEqual(normalize(projectedAfter[k]),normalize(oracleSummary[k])));
  const size=(await c.query(`SELECT pg_total_relation_size('p6_summary_probe.facts')::bigint AS bytes`)).rows[0].bytes;
  console.log(JSON.stringify({before_parity:beforeParity,after_parity:parity,model_mismatch:mismatch,top_mismatch:topMismatch,
    facts:updatedFacts.length,baseline_ms:baselineMs,projected_ms:projectedMs,oracle_ms:oracleMs,
    sql_station_before_parity:aggregateBeforeDiff.length===0,sql_station_after_parity:aggregateAfterDiff.length===0,
    sql_station_before_ms:aggregateBefore.ms,sql_station_after_ms:aggregateAfter.ms,
    sql_station_bytes:aggregateAfter.bytes,rss_bytes:process.memoryUsage().rss,
    sql_station_before_mismatch:aggregateBeforeDiff,sql_station_after_mismatch:aggregateAfterDiff,
    sql_global_before_parity:aggregateBeforeGlobalDiff.length===0,
    sql_global_after_parity:aggregateAfterGlobalDiff.length===0,
    sql_global_before_mismatch:aggregateBeforeGlobalDiff,
    sql_global_after_mismatch:aggregateAfterGlobalDiff,
    sql_stations_deep_before:sqlStationsBeforeParity,sql_stations_deep_after:sqlStationsAfterParity,
    sql_basic_before_mismatch:sqlBasicBeforeDiff,sql_basic_after_mismatch:sqlBasicAfterDiff,
    sql_efficiency_before:sqlEfficiencyBeforeParity,sql_efficiency_after:sqlEfficiencyAfterParity,
    sql_efficiency_rows:sqlEfficiencyAfter.rows.length,sql_efficiency_ms:sqlEfficiencyAfter.ms,
    sql_kpis_before:sqlKpisBeforeParity,sql_kpis_after:sqlKpisAfterParity,
    sql_forecast_before:sqlForecastBeforeParity,sql_forecast_after:sqlForecastAfterParity,
    sql_validation_before:sqlValidationBeforeParity,sql_validation_after:sqlValidationAfterParity,
    sql_validation_checks_mismatch:sqlValidationAfterParity?undefined:sqlValidationAfter.checks.map((x,i)=>isDeepStrictEqual(x,oracleSummary.model.validacion.checks[i])?null:i).filter(i=>i!==null),
    strict_summary_before:strictBeforeParity,strict_summary_after:strictAfterParity,
    strict_summary_before_ms:strictBeforeMs,strict_summary_after_ms:strictAfterMs,
    concurrent,plans,
    strict_model_mismatch:strictAfterParity?undefined:Object.keys(oracleSummary.model).filter(k=>!isDeepStrictEqual(normalize(strictAfter.model[k]),normalize(oracleSummary.model[k]))),
    strict_top_mismatch:strictAfterParity?undefined:Object.keys(oracleSummary).filter(k=>k!=='model'&&!isDeepStrictEqual(normalize(strictAfter[k]),normalize(oracleSummary[k]))),
    sql_forecast_keys_mismatch:sqlForecastAfterParity?undefined:Object.keys(oracleSummary.model.pronostico).filter(k=>!isDeepStrictEqual(normalize(sqlForecastAfter[k]),normalize(oracleSummary.model.pronostico[k]))),
    sql_kpi_mismatch:sqlKpisAfterParity?undefined:sqlKpisAfter.map((k,i)=>isDeepStrictEqual(normalize(k),normalize(oracleSummary.model.kpis[i]))?null:k.id).filter(Boolean),
    sql_station_keys_mismatch:sqlStationsAfterParity?undefined:after.model.stations.map((s,i)=>({station:s.id,
      keys:Object.keys(s).filter(k=>k!=='units'&&!isDeepStrictEqual(sqlStationsAfter[i][k],s[k]))})).filter(x=>x.keys.length),
    update_ms:updateMs,wal_bytes:walBytes,relation_bytes:String(size),
    initial_station:before.model.units.find(u=>u.uuid===unitId)?.station,
    final_station:after.model.units.find(u=>u.uuid===unitId)?.station,
    caveat:'Backfill inicial canónico; NC y BI base estáticos sólo para avance; fuente puntual fuera de transacción de negocio; RR antiguo no es retención durable de cortes; sin endpoint'}));
  await c.query('ROLLBACK');
  // A/B/A uses the same populated clone, clock-independent fixture and SQL. The
  // two expression indexes are experimental; this script owns a disposable DB.
  const indexBench=async label=>{
    await c.query('SELECT pg_stat_clear_snapshot()');
    const first=(await c.query(statsSql)).rows[0];
    const result=await concurrentStrictSummary(before,20);
    await c.query('SELECT pg_stat_clear_snapshot()');
    const last=(await c.query(statsSql)).rows[0];
    result.pg_stats_delta=Object.fromEntries(Object.keys(first).map(k=>[k,
      (BigInt(last[k])-BigInt(first[k])).toString()]));
    await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const context=await contextFromSources(c,[],before),selectPlans=[];
    await sqlActiveAggregates(c,context,selectPlans);
    await sqlEfficiency(c,context,selectPlans);
    await c.query('ROLLBACK');
    return {label,bench:result,plans:selectPlans.filter(p=>p.query===0||p.query==='efficiency')};
  };
  await c.query(`CREATE INDEX p6_fact_station_active_idx ON p6_summary_probe.facts
    (laboratory_id,(fact->>'station')) WHERE ((fact->>'delivered')::boolean=false)`);
  await c.query(`CREATE INDEX p6_fact_effday_idx ON p6_summary_probe.facts
    (laboratory_id,(fact->'eficiencia'->>'entregaDia'))
    WHERE (fact->'eficiencia'->>'entregaDia') IS NOT NULL`);
  await c.query('ANALYZE p6_summary_probe.facts');
  const indexed=await indexBench('B_expression_indexes');
  const indexBytes=(await c.query(`SELECT pg_total_relation_size('p6_summary_probe.facts')::bigint AS total,
    pg_indexes_size('p6_summary_probe.facts')::bigint AS indexes`)).rows[0];
  await c.query('DROP INDEX p6_summary_probe.p6_fact_station_active_idx');
  await c.query('DROP INDEX p6_summary_probe.p6_fact_effday_idx');
  await c.query('ANALYZE p6_summary_probe.facts');
  const restored=await indexBench('A2_without_indexes');
  console.log(JSON.stringify({experiment:'production_aggregate_index_aba',a1:concurrent,
    b:indexed,a2:restored,index_bytes:indexBytes}));
  // The caller keys daily rows by day, so SQL ordering of this aggregate is
  // unnecessary. Compare this single query shape under unchanged table/indexes.
  await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  const orderCtx=await contextFromSources(c,[],before);
  const orderAgg=await sqlActiveAggregates(c,orderCtx);
  installForecastCounts(orderCtx,orderAgg);
  const orderedDaily=await sqlEfficiency(c,orderCtx);
  efficiencyOrderBy=false;
  const unorderedDaily=await sqlEfficiency(c,orderCtx);
  const orderedPublic=publicSummaryFromSql(orderAgg,efficiencyFromSql(orderedDaily,orderCtx),orderCtx,before);
  const unorderedPublic=publicSummaryFromSql(orderAgg,efficiencyFromSql(unorderedDaily,orderCtx),orderCtx,before);
  const freshCanonical=resumenTablero(await crearLecturaTablero(sinHiloTablero(config))(c,auth,{detalleEntregadas:false}));
  const unorderedExact=isDeepStrictEqual(normalize(unorderedPublic),normalize(orderedPublic))
    &&isDeepStrictEqual(normalize(unorderedPublic),normalize(freshCanonical));
  assert.equal(unorderedExact,true,'paridad pública completa sin ORDER BY diario');
  await c.query('ROLLBACK');
  const unordered=await indexBench('B2_efficiency_without_order');
  efficiencyOrderBy=true;
  const orderedAgain=await indexBench('A3_efficiency_with_order');
  console.log(JSON.stringify({experiment:'production_efficiency_order_aba',
    a1:restored,b:unordered,a2:orderedAgain,deep_parity:unorderedExact}));
  assert.equal(parity,true);
  assert.deepEqual(aggregateBeforeDiff,[]);assert.deepEqual(aggregateAfterDiff,[]);
  assert.deepEqual(aggregateBeforeGlobalDiff,[]);assert.deepEqual(aggregateAfterGlobalDiff,[]);
  assert.equal(sqlStationsBeforeParity,true);assert.equal(sqlStationsAfterParity,true);
  assert.deepEqual(sqlBasicBeforeDiff,[]);assert.deepEqual(sqlBasicAfterDiff,[]);
  assert.equal(sqlEfficiencyBeforeParity,true);assert.equal(sqlEfficiencyAfterParity,true);
  assert.equal(sqlKpisBeforeParity,true);assert.equal(sqlKpisAfterParity,true);
  assert.equal(sqlForecastBeforeParity,true);assert.equal(sqlForecastAfterParity,true);
  assert.equal(sqlValidationBeforeParity,true);assert.equal(sqlValidationAfterParity,true);
  assert.equal(strictBeforeParity,true);assert.equal(strictAfterParity,true);
}finally{if(app)await app.close();await owner.end();await old.end();await c.end();}
