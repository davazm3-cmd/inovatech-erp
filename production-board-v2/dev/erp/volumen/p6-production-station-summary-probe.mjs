// Agregados de estación desde contribuciones por UP en clon anual desechable.
import assert from 'node:assert/strict';
import {isDeepStrictEqual} from 'node:util';
import pg from 'pg';
import {performance} from 'node:perf_hooks';
import {cargarConfig,ownerDb,LAB_ID} from '../../../apps/api/src/config.js';
import {crearLecturaTablero,resumenTablero,sinHiloTablero} from '../../../apps/api/src/dominio/tablero-produccion.js';
import {leerHistorial} from '../../../apps/api/src/modulos/produccion.js';
import {historiaYPeriodo} from '../../../shared/flujo/operacion.js';

const cfg=cargarConfig(),config={...cfg,labId:LAB_ID};
if(cfg.environment!=='desarrollo'||cfg.db.port!==55465||process.env.ERP_COMPOSE_PROJECT!=='inovatech-escala-20261009'
  ||cfg.db.database!=='innovatech_erp_local_test_p6_station_summary')throw new Error('Sólo clon p6_station_summary');
const c=new pg.Client({...ownerDb(cfg),statement_timeout:120000});
const auth={grants:[{permission:'produccion.leer',scope:'laboratorio'}],links:[],auth_revision:'1',second_factor:true};
const normalize=x=>JSON.parse(JSON.stringify(x));
const round1=n=>Math.round(n*10)/10;
const sum=(xs,fn)=>xs.reduce((a,x)=>a+(fn(x)||0),0);
try{
  await c.connect();
  assert.equal((await c.query(`SELECT shobj_description(oid,'pg_database') AS marker FROM pg_database WHERE datname=current_database()`)).rows[0].marker,'entorno-prueba');
  await c.query('CREATE SCHEMA p6_station_probe');
  await c.query(`CREATE TABLE p6_station_probe.contrib(laboratory_id uuid NOT NULL,station text NOT NULL,
    wip int NOT NULL,waiting double precision NOT NULL,process int NOT NULL,risk int NOT NULL,reworks int NOT NULL,
    next_station text,pending int NOT NULL)`);
  await c.query(`CREATE TABLE p6_station_probe.quality(laboratory_id uuid NOT NULL,status text NOT NULL,
    pending boolean NOT NULL,quality_step text,open_nc boolean NOT NULL,delivered boolean NOT NULL)`);
  await c.query(`CREATE TABLE p6_station_probe.active_clock(laboratory_id uuid NOT NULL,station text NOT NULL,
    entered_ms bigint NOT NULL,started_ms bigint)`);
  await c.query(`CREATE TABLE p6_station_probe.active_sla(laboratory_id uuid NOT NULL,pending boolean NOT NULL,
    order_code text,due_ms numeric,remaining_ms numeric,capacity_min int NOT NULL)`);
  await c.query(`CREATE TABLE p6_station_probe.slim_facts(laboratory_id uuid NOT NULL,ordinal int NOT NULL,
    fact jsonb NOT NULL,PRIMARY KEY(laboratory_id,ordinal))`);
  await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ');
  const data=await crearLecturaTablero(sinHiloTablero(config))(c,auth,{detalleEntregadas:false});
  const stations=data.model.stations.map(s=>s.id),known=new Set(stations);
  const active=data.model.units.filter(u=>!u.delivered&&known.has(u.station));
  const wipCodes=new Set(['EN_COLA','ASIGNADA','EN_PROCESO','INSPECCION','RETRABAJO','BLOQUEADA']);
  const contributions=active.map(u=>({station:u.station,wip:Number(wipCodes.has(u.estadoCodigo)),
    waiting:wipCodes.has(u.estadoCodigo)?u.waitingHours:0,process:wipCodes.has(u.estadoCodigo)?u.processMin:0,
    risk:Number(u.sla!=='ok'),reworks:u.retrabajos,
    next_station:wipCodes.has(u.estadoCodigo)?u.nodes?.find(n=>n.ordinal===u.nodeOrdinal+1)?.station_code??null:null,
    pending:Number(Boolean(u.pendiente))}));
  const t=performance.now();
  for(let i=0;i<contributions.length;i+=500){
    await c.query(`INSERT INTO p6_station_probe.contrib
      SELECT $1,station,wip,waiting,process,risk,reworks,next_station,pending
      FROM jsonb_to_recordset($2::jsonb) AS x(station text,wip int,waiting double precision,process int,risk int,reworks int,next_station text,pending int)`,
      [LAB_ID,JSON.stringify(contributions.slice(i,i+500))]);
  }
  const grouped=(await c.query(`SELECT station,count(*)::int AS units,sum(wip)::int AS wip,sum(waiting) AS wait_total,
    sum(process)::int AS process_total,sum(risk)::int AS risk,sum(reworks)::int AS reworks,
    sum(pending)::int AS pending FROM p6_station_probe.contrib WHERE laboratory_id=$1 GROUP BY station`,[LAB_ID])).rows;
  const incoming=(await c.query(`SELECT next_station AS station,count(*)::int AS incoming FROM p6_station_probe.contrib
    WHERE laboratory_id=$1 AND next_station IS NOT NULL GROUP BY next_station`,[LAB_ID])).rows;
  const aggregateMs=performance.now()-t;
  const clockIds=active.filter(u=>wipCodes.has(u.estadoCodigo)).map(u=>u.uuid);
  const tc=performance.now();
  await c.query(`INSERT INTO p6_station_probe.active_clock
    SELECT pu.laboratory_id,s.code,
      floor(extract(epoch FROM pu.entered_at)*1000)::bigint,
      floor(extract(epoch FROM pu.started_at)*1000)::bigint
    FROM production_units pu JOIN stations s ON (s.laboratory_id,s.id)=(pu.laboratory_id,pu.station_id)
    WHERE pu.laboratory_id=$1 AND pu.id=ANY($2::uuid[])`,[LAB_ID,clockIds]);
  const clockRows=(await c.query(`SELECT station,
    sum(floor(greatest(0::numeric,(coalesce(started_ms,$2::bigint)-entered_ms)::numeric/3600000)*10+0.5)/10)::double precision AS waiting
    FROM p6_station_probe.active_clock WHERE laboratory_id=$1 GROUP BY station`,
    [LAB_ID,Date.parse(data.parametros.now)])).rows;
  const clockMs=performance.now()-tc;
  const clockBy=Object.fromEntries(clockRows.map(r=>[r.station,r.waiting]));
  const clockMismatches=grouped.filter(r=>Math.abs((clockBy[r.station]??0)-r.wait_total)>1e-6
    || round1((clockBy[r.station]??0)/Math.max(r.wip,1))!==round1(r.wait_total/Math.max(r.wip,1)))
    .map(r=>({station:r.station,expected:r.wait_total,actual:clockBy[r.station]}));
  const by=Object.fromEntries(grouped.map(r=>[r.station,r])),next=Object.fromEntries(incoming.map(r=>[r.station,r.incoming]));
  const flow=data.parametros.stationFlow,restr=data.parametros.restricciones,costs=data.parametros.costs;
  const rows=data.model.stations.map((_,i)=>{
    const s=data.model.stations[i],a=by[s.id]??{units:0,wip:0,wait_total:0,process_total:0,risk:0,reworks:0,pending:0};
    const cfgStation=flow[s.id]??{capacityUnitsDay:0,processedToday:0,procesoMin:0,waitBaseH:0,headcount:0,turno:'—'};
    const wip=a.wip,waitH=wip?a.wait_total/wip:0;
    const processMin=wip?a.process_total/wip:cfgStation.procesoMin;
    const capacityTotal=cfgStation.capacityUnitsDay||0,processedToday=cfgStation.processedToday||0;
    const utilizada=processedToday+wip,disponible=capacityTotal-utilizada,sobrecapacidad=Math.max(0,-disponible);
    const incomingCount=(next[s.id]??0)+a.pending;
    const reservada=Math.min(Math.max(0,disponible),incomingCount),libre=disponible-reservada;
    const utilization=Math.round(utilizada/Math.max(capacityTotal,1)*100);
    const flowEff=wip?Math.round(processMin/60/Math.max(waitH+processMin/60,0.01)*100):null;
    return {id:s.id,label:s.label,index:s.index,icon:s.icon,tile:s.tile,bar:s.bar,kind:s.kind,
      unidadesEnEstacion:a.units,incoming:incomingCount,sobrecapacidad,capacityFree:libre,
      motivoSobrecapacidad:sobrecapacidad>0?`${processedToday} procesadas hoy + ${wip} en proceso = ${utilizada} UP utilizadas frente a ${capacityTotal} UP de capacidad total: exceso de ${sobrecapacidad} UP que no alcanzan a procesarse hoy`:null,
      wip,waitH:round1(waitH),processMin:Math.round(processMin||0),capacityTotal,processedToday,load:utilizada,
      capacityUsed:utilizada,capacityReserved:reservada,capacityAvailable:disponible,utilization,
      saturacion:data.motor.nivelSaturacion(utilization),flowEff,slaRisk:a.risk,retrabajos:a.reworks,units:[],
      responsable:cfgStation.responsable||s.responsable||null,headcount:cfgStation.headcount,turno:cfgStation.turno,
      configurada:Boolean(flow[s.id])};
  });
  const maxSat=Math.max(...rows.map(r=>r.utilization),1),maxWait=Math.max(...rows.map(r=>r.waitH),0.1);
  const totalWip=Math.max(sum(rows,r=>r.wip),1),maxRisk=Math.max(...rows.map(r=>r.slaRisk),1);
  for(const r of rows){
    const weights=restr?.pesos;
    const score=weights?weights.utilizacion*r.utilization/maxSat+weights.espera*r.waitH/maxWait+
      weights.wip*r.wip/totalWip*(rows.length/2)+weights.riesgo*r.slaRisk/maxRisk:null;
    r.constraintScore=score==null?null:Math.round(Math.min(100,Math.max(0,score)));
    const excess=Math.max(0,r.wip-r.capacityTotal);
    r.costOfDelay=costs?Math.round(excess*costs.costoDemoraPorPUDia+r.wip*r.waitH*costs.costoHoraEsperaWIP):null;
    r.prioridad=r.constraintScore==null?null:r.constraintScore>=75?'critica':r.constraintScore>=50?'alta':r.constraintScore>=30?'media':'baja';
    r.accion=data.parametros.constraintActions[r.id]?.[0]||null;
  }
  const expected=normalize(data.model.stations.map(({units,...s})=>s));
  const actual=normalize(rows.map(({units,...s})=>s));
  const mismatches=[];
  for(let i=0;i<expected.length;i++)for(const key of Object.keys(expected[i])){
    if(!Object.hasOwn(actual[i],key))mismatches.push({station:expected[i].id,key,missing:true});
  }
  for(let i=0;i<expected.length;i++)for(const key of new Set([...Object.keys(expected[i]),...Object.keys(actual[i])])){
    if(JSON.stringify(expected[i][key])!==JSON.stringify(actual[i][key]))mismatches.push({station:expected[i].id,key,expected:expected[i][key],actual:actual[i][key]});
  }
  const qualityItems=data.model.units.map(u=>({status:u.estadoCodigo,pending:Boolean(u.pendiente),
    quality_step:u.calidad.paso,open_nc:Boolean(u.calidad.tieneNoConformidad),delivered:Boolean(u.delivered)}));
  const tq=performance.now();
  for(let i=0;i<qualityItems.length;i+=500){
    await c.query(`INSERT INTO p6_station_probe.quality
      SELECT $1,status,pending,quality_step,open_nc,delivered FROM jsonb_to_recordset($2::jsonb)
      AS x(status text,pending boolean,quality_step text,open_nc boolean,delivered boolean)`,
      [LAB_ID,JSON.stringify(qualityItems.slice(i,i+500))]);
  }
  const qualityRows=(await c.query(`SELECT status,count(*)::int AS units,
    count(*) FILTER (WHERE NOT pending AND quality_step='APROBADO')::int AS released,
    count(*) FILTER (WHERE open_nc AND NOT delivered)::int AS open_nc
    FROM p6_station_probe.quality WHERE laboratory_id=$1 GROUP BY status`,[LAB_ID])).rows;
  const qualityMs=performance.now()-tq;
  const statusCounts=Object.fromEntries(qualityRows.map(r=>[r.status,r.units]));
  const countStatus=code=>statusCounts[code]??0;
  const quality={pendientesInspeccion:countStatus('INSPECCION'),retrabajosActivos:countStatus('RETRABAJO'),
    bloqueadas:countStatus('BLOQUEADA'),liberadas:sum(qualityRows,r=>r.released),
    listasLogistica:countStatus('COMPLETADA'),entregadas:countStatus('ENTREGADA'),
    ncAbiertas:sum(qualityRows,r=>r.open_nc),porEstado:Object.fromEntries(Object.keys(data.model.calidad.porEstado).map(k=>[k,countStatus(k)]))};
  const expectedQuality=normalize((({ncRegistros,...rest})=>rest)(data.model.calidad));
  const qualityParity=JSON.stringify(normalize(quality))===JSON.stringify(expectedQuality);
  const capacityTotal=sum(rows,r=>r.capacityTotal),capacityUsed=sum(rows,r=>r.capacityUsed);
  const capacityAvailable=capacityTotal-capacityUsed,capacityReserved=sum(rows,r=>r.capacityReserved);
  const capacityUtilization=Math.round(capacityUsed/Math.max(capacityTotal,1)*100);
  const capacity={total:capacityTotal,used:capacityUsed,available:capacityAvailable,reserved:capacityReserved,
    free:capacityAvailable-capacityReserved,sobrecapacidad:sum(rows,r=>r.sobrecapacidad),
    estacionesSobrecargadas:rows.filter(r=>r.sobrecapacidad>0).map(r=>({id:r.id,label:r.label,
      exceso:r.sobrecapacidad,utilization:r.utilization,motivo:r.motivoSobrecapacidad})),
    utilization:capacityUtilization,saturacion:data.motor.nivelSaturacion(capacityUtilization)};
  const capacityParity=JSON.stringify(normalize(capacity))===JSON.stringify(normalize(data.model.capacity));
  const constraint=data.motor.computeActiveConstraint(rows);
  const compactConstraint=x=>x?{...x,units:[],siguiente:x.siguiente?{...x.siguiente,units:[]}:null}:null;
  const constraintParity=isDeepStrictEqual(normalize(compactConstraint(constraint)),
    normalize(compactConstraint(data.model.constraint)));
  const publicSummary=resumenTablero(data);
  const tp=performance.now();
  const historySource=await leerHistorial(c,config,{query:{dias:30}},auth);
  const stationDefs=data.estructura.stations.filter(s=>s.active&&s.on_board)
    .sort((a,b)=>a.ordinal-b.ordinal||a.code.localeCompare(b.code))
    .map(s=>({id:s.code,uuid:s.id,label:s.label,kind:s.kind,responsable:s.responsible}));
  const period=historiaYPeriodo(historySource,stationDefs,
    data.estructura.settings?.['produccion.capacidad']?.estaciones||{}).periodo;
  const periodMs=performance.now()-tp;
  const periodParity=isDeepStrictEqual(normalize(period),normalize(publicSummary.model.periodo));
  const nowMs=Date.parse(data.parametros.now);
  const slaItems=active.map(u=>({pending:Boolean(u.pendiente),order_code:u.orderCode,
    due_ms:u.dueTs??null,remaining_ms:u.etaTs==null?null:u.etaTs-nowMs,
    capacity_min:u.capacidadRestanteMin??0}));
  const ts=performance.now();
  for(let i=0;i<slaItems.length;i+=500){
    await c.query(`INSERT INTO p6_station_probe.active_sla
      SELECT $1,pending,order_code,due_ms,remaining_ms,capacity_min FROM jsonb_to_recordset($2::jsonb)
      AS x(pending boolean,order_code text,due_ms numeric,remaining_ms numeric,capacity_min int)`,
      [LAB_ID,JSON.stringify(slaItems.slice(i,i+500))]);
  }
  const thresholds=data.parametros.plazos??{};
  const slaRow=(await c.query(`WITH buffer AS (
      SELECT order_code,capacity_min,
        CASE WHEN due_ms IS NULL THEN NULL
          ELSE floor(((due_ms-($2::numeric+remaining_ms))/3600000)*10+0.5)/10 END AS buffer_h
      FROM p6_station_probe.active_sla WHERE laboratory_id=$1 AND NOT pending
    ), classified AS (
      SELECT *,CASE WHEN buffer_h<0 THEN 'incumplido'
        WHEN $3::numeric IS NOT NULL AND buffer_h<$3::numeric THEN 'en-riesgo' ELSE 'ok' END AS sla
      FROM buffer
    ) SELECT count(*)::int AS live,count(*) FILTER (WHERE sla<>'ok')::int AS risk,
      count(DISTINCT order_code) FILTER (WHERE sla<>'ok')::int AS risk_orders,
      coalesce(sum(capacity_min) FILTER (WHERE sla<>'ok'),0)::int AS committed_min,
      count(*) FILTER (WHERE sla='incumplido')::int AS breached,
      count(*) FILTER (WHERE sla='en-riesgo' AND buffer_h<$4::numeric)::int AS predicted,
      count(*) FILTER (WHERE coalesce(buffer_h,0)<0)::int AS b0,
      count(*) FILTER (WHERE coalesce(buffer_h,0)>=0 AND coalesce(buffer_h,0)<6)::int AS b1,
      count(*) FILTER (WHERE coalesce(buffer_h,0)>=6 AND coalesce(buffer_h,0)<18)::int AS b2,
      count(*) FILTER (WHERE coalesce(buffer_h,0)>=18 AND coalesce(buffer_h,0)<48)::int AS b3,
      count(*) FILTER (WHERE coalesce(buffer_h,0)>=48)::int AS b4
    FROM classified`,[LAB_ID,nowMs,thresholds.umbralRiesgoH??null,thresholds.umbralIncumplimientoH??null])).rows[0];
  const slaMs=performance.now()-ts;
  const dailyCapacityMin=sum(rows,r=>r.capacityTotal*(flow[r.id]?.procesoMin||0));
  const committedPct=Math.round(slaRow.committed_min/Math.max(dailyCapacityMin,1)*100);
  const predicted=thresholds.umbralIncumplimientoH==null?null:slaRow.predicted;
  const totalPredicted=predicted==null?null:slaRow.breached+predicted;
  const sla={atRisk:[],ordersAtRisk:[],committedMin:slaRow.committed_min,committedPct,
    prediccion:{incumplidas:slaRow.breached,predichas:predicted,total:totalPredicted,
      probabilidad:totalPredicted==null?null:slaRow.live?Math.round(totalPredicted/slaRow.live*100):0,
      umbral:thresholds.umbralIncumplimientoH??null},live:[],
    counts:{atRisk:slaRow.risk,ordersAtRisk:slaRow.risk_orders,live:slaRow.live},
    buckets:[slaRow.b0,slaRow.b1,slaRow.b2,slaRow.b3,slaRow.b4]};
  const slaParity=isDeepStrictEqual(normalize(sla),normalize(publicSummary.model.sla));
  const destajo={registros:0,pagables:0,sinEvidencia:0,estimadoTotal:null,unidadesConRegistro:0,
    unidadesSinRegistro:slaRow.live,estacionesSinRegistro:0};
  const destajoParity=isDeepStrictEqual(normalize(destajo),normalize(publicSummary.model.destajo));
  const kpiFacts=data.model.units.map(u=>({delivered:u.delivered,station:u.station,
    estadoCodigo:u.estadoCodigo,sla:u.sla,eficiencia:u.eficiencia,pendiente:u.pendiente,
    calidad:{tieneNoConformidad:u.calidad.tieneNoConformidad,materialsShortage:u.calidad.materialsShortage}}));
  const ti=performance.now();
  for(let i=0;i<kpiFacts.length;i+=500){
    await c.query(`INSERT INTO p6_station_probe.slim_facts
      SELECT $1,ordinal,fact FROM jsonb_to_recordset($2::jsonb) AS x(ordinal int,fact jsonb)`,
      [LAB_ID,JSON.stringify(kpiFacts.slice(i,i+500).map((fact,j)=>({ordinal:i+j,fact})))]);
  }
  const factInsertMs=performance.now()-ti;
  const tr=performance.now();
  const readFacts=(await c.query(`SELECT fact FROM p6_station_probe.slim_facts
    WHERE laboratory_id=$1 ORDER BY ordinal`,[LAB_ID])).rows.map(r=>r.fact);
  const factReadMs=performance.now()-tr;
  const factRelationBytes=(await c.query(`SELECT pg_total_relation_size('p6_station_probe.slim_facts')::bigint AS bytes`)).rows[0].bytes;
  const efficiencyStart=performance.now();
  const efficiencyDays=data.model.eficienciaSerie.map(r=>r.iso);
  const efficiencyRows=(await c.query(`WITH records AS (
    SELECT fact->'eficiencia' AS e FROM p6_station_probe.slim_facts
    WHERE laboratory_id=$1 AND fact->'eficiencia'->>'entregaDia'=ANY($2::text[])
  ), fact_values AS (
    SELECT e->>'entregaDia' AS day,
      coalesce((e->>'visitas')::numeric,0) AS visits,
      coalesce((e->>'visitasConInicio')::numeric,0) AS started_visits,
      coalesce((e->>'segundosProceso')::numeric,0) AS process_seconds,
      (e->>'segundosCiclo')::numeric AS cycle_seconds,
      (e->>'minutosEstandar')::numeric AS standard_minutes,
      (e->>'horasDesdeIngreso')::numeric AS input_hours
    FROM records
  ), measures AS (
    SELECT *,visits>0 AND started_visits=visits AND cycle_seconds>0 AS complete,
      CASE WHEN $3::numeric>0 AND input_hours>=0 THEN least(100,
        (standard_minutes/60)/greatest(1,(input_hours/24)*$3::numeric)*100) ELSE NULL END AS estimate
    FROM fact_values
  ) SELECT day,count(*)::int AS delivered,
    coalesce(sum(visits),0)::numeric AS visits,coalesce(sum(started_visits),0)::numeric AS started_visits,
    count(*) FILTER(WHERE complete)::int AS measured,
    coalesce(sum(process_seconds) FILTER(WHERE complete),0)::numeric AS process_seconds,
    coalesce(sum(cycle_seconds) FILTER(WHERE complete),0)::numeric AS cycle_seconds,
    count(estimate)::int AS estimated,
    CASE WHEN count(estimate)>0 THEN floor(avg(estimate)+0.5)::int ELSE NULL END AS estimate_day
    FROM measures GROUP BY day ORDER BY day`,
    [LAB_ID,efficiencyDays,data.parametros.plazos?.jornadaH??null])).rows;
  const efficiencyMs=performance.now()-efficiencyStart;
  const effBy=Object.fromEntries(efficiencyRows.map(r=>[r.day,r]));
  const efficiencySeries=efficiencyDays.map((iso,i)=>{
    const r=effBy[iso];
    return {iso,medida:r?.measured&&Number(r.cycle_seconds)>0?
      Math.round(Number(r.process_seconds)/Number(r.cycle_seconds)*100):null,
    estimada:r?.estimate_day??null,day:data.model.eficienciaSerie[i].day};
  });
  const efficiencySeriesParity=isDeepStrictEqual(normalize(efficiencySeries),normalize(data.model.eficienciaSerie));
  const efficiencyCurrent=efficiencyRows.filter(r=>efficiencyDays.slice(-7).includes(r.day));
  const efficiencyPrevious=efficiencyRows.filter(r=>efficiencyDays.slice(-14,-7).includes(r.day));
  const periodEfficiency=rows=>{
    const process=sum(rows,r=>Number(r.process_seconds)),cycle=sum(rows,r=>Number(r.cycle_seconds));
    const measured=sum(rows,r=>r.measured),delivered=sum(rows,r=>r.delivered);
    const estimates=rows.map(r=>r.estimate_day).filter(x=>x!==null);
    return {measured:measured&&cycle>0?Math.round(process/cycle*100):null,measuredCount:measured,
      estimated:estimates.length?Math.round(sum(estimates,x=>x)/estimates.length):null,
      estimatedDays:estimates.length,delivered,visits:sum(rows,r=>Number(r.visits)),startedVisits:sum(rows,r=>Number(r.started_visits))};
  };
  const currentEfficiency=periodEfficiency(efficiencyCurrent),previousEfficiency=periodEfficiency(efficiencyPrevious);
  const expectedEfficiency=data.model.kpis.find(k=>k.id==='flowEff');
  const source=currentEfficiency.measured!==null?'medida':currentEfficiency.estimated!==null?'estimada':null;
  const delta=source==='medida'?(previousEfficiency.measured===null?null:currentEfficiency.measured-previousEfficiency.measured)
    :source==='estimada'?(previousEfficiency.estimated===null?null:currentEfficiency.estimated-previousEfficiency.estimated):null;
  const coverage=`${currentEfficiency.measuredCount} de ${currentEfficiency.delivered} UP entregadas (7 días) con inicio en todas sus visitas · `
    +`${currentEfficiency.startedVisits} de ${currentEfficiency.visits} visitas con inicio`;
  const efficiencyKpiParity=(currentEfficiency.measured??currentEfficiency.estimated)===expectedEfficiency.value
    &&source===expectedEfficiency.fuente&&delta===expectedEfficiency.delta&&coverage===expectedEfficiency.cobertura;
  const tk=performance.now();
  const kpis=data.motor.computeExecutiveKpis(readFacts,rows,capacity,period);
  const kpiMs=performance.now()-tk;
  const kpiParity=isDeepStrictEqual(normalize(kpis),normalize(publicSummary.model.kpis));
  const tf=performance.now();
  const qualityForValidation={...quality,ncRegistros:data.model.calidad.ncRegistros};
  const pronostico=data.motor.computeForecast(readFacts,rows,constraint,qualityForValidation);
  const validacion=data.motor.validateModel({units:readFacts,stations:rows,kpis,capacity,
    calidad:qualityForValidation,pronostico});
  const eficienciaSerie=data.motor.flowEfficiencyTrend(readFacts);
  const remainingFormulaMs=performance.now()-tf;
  const pronosticoParity=isDeepStrictEqual(normalize(pronostico),normalize(publicSummary.model.pronostico));
  const validacionParity=isDeepStrictEqual(normalize(validacion),normalize(publicSummary.model.validacion));
  const eficienciaSerieParity=isDeepStrictEqual(normalize(eficienciaSerie),normalize(publicSummary.model.eficienciaSerie));
  const projectedSummary={parametros:data.parametros,hoy:data.hoy,estructura:data.estructura,
    economyVisible:data.economyVisible,costsVisible:data.costsVisible,hayOrdenes:data.hayOrdenes,
    model:{units:[],stations:rows,constraint:compactConstraint(constraint),kpis,sla,capacity,
      calidad:{...quality,ncRegistros:[]},destajo,pronostico,periodo:period,validacion,eficienciaSerie}};
  const publicSummaryParity=isDeepStrictEqual(normalize(projectedSummary),normalize(publicSummary));
  const publicSummaryMismatch=Object.keys(publicSummary.model).filter(k=>
    !isDeepStrictEqual(normalize(projectedSummary.model[k]),normalize(publicSummary.model[k])));
  const validatedFields=['units','stations','capacity','constraint','sla','destajo','periodo','kpis',
    'pronostico','validacion','eficienciaSerie',
    'calidad.ncRegistros','calidad.pendientesInspeccion','calidad.retrabajosActivos',
    'calidad.bloqueadas','calidad.liberadas','calidad.listasLogistica','calidad.entregadas','calidad.ncAbiertas',
    'calidad.porEstado'];
  const unresolvedFields=Object.keys(publicSummary.model).flatMap(key=>key==='calidad'
    ?Object.keys(publicSummary.model.calidad).filter(k=>!validatedFields.includes(`calidad.${k}`)).map(k=>`calidad.${k}`)
    :validatedFields.includes(key)?[]:[key]);
  const size=(await c.query(`SELECT pg_total_relation_size('p6_station_probe.contrib')::bigint AS bytes`)).rows[0].bytes;
  console.log(JSON.stringify({active:active.length,units:data.model.units.length,stations:stations.length,
    aggregate_ms:aggregateMs,relation_bytes:String(size),station_parity:mismatches.length===0,
    quality_ms:qualityMs,quality_parity:qualityParity,capacity_parity:capacityParity,
    constraint_parity:constraintParity,sla_parity:slaParity,sla_ms:slaMs,
    destajo_parity:destajoParity,kpi_parity:kpiParity,kpi_ms:kpiMs,kpi_facts:readFacts.length,
    fact_insert_ms:factInsertMs,fact_read_ms:factReadMs,fact_relation_bytes:String(factRelationBytes),
    pronostico_parity:pronosticoParity,validacion_parity:validacionParity,
    eficiencia_serie_parity:eficienciaSerieParity,remaining_formula_ms:remainingFormulaMs,
    efficiency_sql_series_parity:efficiencySeriesParity,efficiency_sql_kpi_parity:efficiencyKpiParity,
    efficiency_sql_rows:efficiencyRows.length,efficiency_sql_ms:efficiencyMs,
    efficiency_sql_current:efficiencyKpiParity?undefined:currentEfficiency,
    public_summary_parity:publicSummaryParity,public_summary_mismatch:publicSummaryMismatch,
    kpi_mismatch:kpiParity?undefined:kpis.map((k,i)=>isDeepStrictEqual(normalize(k),normalize(publicSummary.model.kpis[i]))?null:k.id).filter(Boolean),
    period_parity:periodParity,period_ms:periodMs,
    sla_mismatch:slaParity?undefined:Object.keys(sla).filter(k=>!isDeepStrictEqual(normalize(sla[k]),normalize(publicSummary.model.sla[k]))),
    constraint_mismatch:constraintParity?undefined:{expected:data.model.constraint?.id,actual:constraint?.id},
    validated_fields:validatedFields,unresolved_fields:unresolvedFields,
    clock_items:clockIds.length,clock_ms:clockMs,clock_parity:clockMismatches.length===0,
    clock_mismatches:clockMismatches.slice(0,10),
    quality_expected:qualityParity?undefined:expectedQuality,quality_actual:qualityParity?undefined:quality,
    capacity_expected:capacityParity?undefined:data.model.capacity,capacity_actual:capacityParity?undefined:capacity,
    mismatches:mismatches.slice(0,20)}));
  await c.query('ROLLBACK');
  assert.deepEqual(mismatches,[]);
  assert.equal(qualityParity,true);
  assert.equal(capacityParity,true);
  assert.equal(constraintParity,true);
  assert.equal(slaParity,true);
  assert.equal(periodParity,true);
  assert.equal(destajoParity,true);
  assert.equal(kpiParity,true);
  assert.equal(pronosticoParity,true);
  assert.equal(validacionParity,true);
  assert.equal(eficienciaSerieParity,true);
  assert.equal(efficiencySeriesParity,true);
  assert.equal(efficiencyKpiParity,true);
  assert.equal(publicSummaryParity,true);
  assert.deepEqual(clockMismatches,[]);
}finally{await c.end();}
