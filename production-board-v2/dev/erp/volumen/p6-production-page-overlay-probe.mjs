// Ensayo aislado de refs durables y overlay temporal de sólo 50 filas por GET.
import assert from 'node:assert/strict';
import {isDeepStrictEqual} from 'node:util';
import {randomUUID} from 'node:crypto';
import {performance} from 'node:perf_hooks';
import pg from 'pg';
import {cargarConfig,ownerDb,LAB_ID} from '../../../apps/api/src/config.js';
import {crearLecturaTablero,coincideUnidad,ordenarUnidades,sinHiloTablero} from '../../../apps/api/src/dominio/tablero-produccion.js';
import {nuevaApp,cliente,sesion,capturarOrden,aprobarOrden,owner} from '../../../apps/api/test-erp/helpers.js';

const cfg=cargarConfig(),config={...cfg,labId:LAB_ID};
if(cfg.environment!=='desarrollo'||cfg.db.port!==55465||process.env.ERP_COMPOSE_PROJECT!=='inovatech-escala-20261009'
  ||cfg.db.database!=='innovatech_erp_local_test_p6_production_page_overlay')throw new Error('Sólo clon p6_production_page_overlay');
const c=new pg.Client({...ownerDb(cfg),statement_timeout:120000});
const auth={grants:[{permission:'produccion.leer',scope:'laboratorio'}],links:[],auth_revision:'1',second_factor:true};
const f={q:'',categoria:'all',prioridad:'all',sla:'all',solo_incorporadas:false,entregadas:false,
  solo_prioritarias:false,solo_hoy:false,vista:'tablero',inspeccion:'pendiente'};
const norm=x=>JSON.parse(JSON.stringify(x));
const rankSql=`WITH latest AS (
 SELECT DISTINCT ON (unit_key) row_id,unit_key,station_rank,delivered,pending,priority_rank,sort_key,operand
 FROM p6_cut_probe.rows WHERE laboratory_id=$1 AND version<=$2
 ORDER BY unit_key,version DESC
), dynamic AS (
 SELECT *,CASE WHEN pending THEN 0 ELSE floor(greatest(0::numeric,
   (coalesce((operand->>'startedTs')::numeric,$4::numeric)-(operand->>'enteredTs')::numeric)/3600000)*10+0.5)/10 END AS waiting_h,
   CASE WHEN pending THEN 1 WHEN (operand->>'dueTs') IS NULL THEN 1
     WHEN floor((((operand->>'dueTs')::numeric-($4::numeric+(operand->>'remainingH')::numeric*3600000))
       /3600000)*10+0.5)/10<coalesce($5::numeric,0) THEN 0 ELSE 1 END AS risk_rank
 FROM latest WHERE NOT delivered
), ranked AS (
 SELECT row_id,row_number() OVER(ORDER BY station_rank,
   CASE WHEN station_rank=9999 THEN 0 ELSE delivered::int END,
   CASE WHEN station_rank=9999 THEN 0 ELSE pending::int END,
   CASE WHEN station_rank=9999 THEN 0 ELSE risk_rank END,
   CASE WHEN station_rank=9999 THEN 0 ELSE priority_rank END,
   CASE WHEN station_rank=9999 THEN 0 ELSE -waiting_h END,
   sort_key COLLATE "C") AS pos
 FROM dynamic
)
INSERT INTO p6_cut_probe.refs(laboratory_id,cut_id,pos,row_id,clock_ms)
SELECT $1,$3,pos,row_id,$4 FROM ranked`;
const stationRank=stations=>new Map(stations.map((s,i)=>[s.id,i]));
const round1=n=>Math.round(n*10)/10;
function operand(u,startedTs,flow){
  const std=n=>n.estimated_minutes??flow[n.station_code]?.procesoMin??0;
  const nodes=u.nodes??[],current=nodes.find(n=>n.ordinal===u.nodeOrdinal);
  const remaining=nodes.filter(n=>n.ordinal>=u.nodeOrdinal);
  return {createdTs:u.createdTs,enteredTs:u.enteredTs,startedTs,deliveredTs:u.deliveredTs,
    dueTs:u.dueTs,processBeforeMin:nodes.filter(n=>n.ordinal<u.nodeOrdinal).reduce((s,n)=>s+std(n),0),
    processMin:current?std(current):flow[u.station]?.procesoMin??0,
    remainingH:remaining.reduce((s,n)=>s+(flow[n.station_code]?.waitBaseH??0)+std(n)/60,0)};
}
function overlay(u,o,now,jornada,umbral){
  if(u.delivered)return u;
  const ageH=Math.max(0,(now-o.createdTs)/3600000),age=round1(ageH/24);
  if(u.pendiente)return {...u,flowAgeDays:age,leadTimeDays:age};
  const process=o.processBeforeMin+(o.startedTs?Math.min(o.processMin,(now-o.startedTs)/60000):0);
  const laborHours=jornada?Math.max(1,ageH/24*jornada):null;
  const etaTs=now+o.remainingH*3600000;
  const bufferH=o.dueTs==null?null:round1((o.dueTs-etaTs)/3600000);
  const sla=bufferH!=null&&bufferH<0?'incumplido':bufferH!=null&&umbral!=null&&bufferH<umbral?'en-riesgo':'ok';
  return {...u,flowAgeDays:age,leadTimeDays:age,
    waitingHours:round1(Math.max(0,((o.startedTs??now)-o.enteredTs)/3600000)),
    capacidadConsumidaMin:Math.round(process),
    flowEfficiency:laborHours?Math.min(100,Math.max(0,Math.round(process/60/laborHours*100))):null,
    etaTs,bufferH,sla};
}
function row(u,ordinal,rank,version,starts,flow){
  return {unit_key:u.uuid??`pending:${u.id}:${ordinal}`,source_ordinal:ordinal,
    station_rank:rank.get(u.station)??9999,delivered:Boolean(u.delivered),pending:Boolean(u.pendiente),
    priority_rank:u.priority==='alta'?0:1,
    sort_key:u.uuid??u.id,version,payload:u,operand:operand(u,starts.get(u.uuid)??null,flow)};
}
async function insertRows(rows){
  for(let i=0;i<rows.length;i+=300){
    await c.query(`INSERT INTO p6_cut_probe.rows
      (laboratory_id,version,unit_key,source_ordinal,station_rank,delivered,pending,priority_rank,sort_key,payload,operand)
      SELECT $1,version,unit_key,source_ordinal,station_rank,delivered,pending,priority_rank,sort_key,payload,operand
      FROM jsonb_to_recordset($2::jsonb) AS x(version int,unit_key text,source_ordinal int,station_rank int,
      delivered boolean,pending boolean,priority_rank int,sort_key text,payload jsonb,operand jsonb)`,
      [LAB_ID,JSON.stringify(rows.slice(i,i+300))]);
  }
}
async function createCut(version,clock,umbral){
  const id=randomUUID(),start=performance.now();
  await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ');
  await c.query(rankSql,[LAB_ID,version,id,clock,umbral]);
  await c.query('COMMIT');
  return {id,ms:performance.now()-start};
}
async function page(cutId,ctx,offset=0){
  return (await c.query(`SELECT r.payload,r.operand,f.clock_ms FROM p6_cut_probe.refs f JOIN p6_cut_probe.rows r ON r.row_id=f.row_id
    WHERE f.laboratory_id=$1 AND f.cut_id=$2 AND f.pos>$3 ORDER BY f.pos LIMIT 50`,[LAB_ID,cutId,offset])).rows
    .map(r=>overlay(r.payload,r.operand,Number(r.clock_ms),ctx.jornada,ctx.umbral));
}
async function allPages(cutId,ctx){
  const result=[];for(let i=0;;i+=50){const chunk=await page(cutId,ctx,i);result.push(...chunk);if(chunk.length<50)break;}return result;
}
let app;
try{
  await c.connect();
  assert.equal((await c.query(`SELECT shobj_description(oid,'pg_database') AS marker FROM pg_database WHERE datname=current_database()`)).rows[0].marker,'entorno-prueba');
  app=await nuevaApp();const http=cliente(app);
  const reception=await sesion('recepcion'),coord=await sesion('coordinador'),tech=await sesion('tecnico');
  const captured=await capturarOrden(http,reception,{patient:'P6 corte inmutable sintético'});
  await aprobarOrden(http,coord,captured.orderId,{incorporar:true});
  const unitId=(await owner.query('SELECT id FROM production_units WHERE laboratory_id=$1 AND order_id=$2 ORDER BY unit_number LIMIT 1',
    [LAB_ID,captured.orderId])).rows[0].id;
  const rev=(await owner.query('SELECT revision::text FROM production_units WHERE laboratory_id=$1 AND id=$2',[LAB_ID,unitId])).rows[0].revision;
  assert.equal((await http.post(tech,`/api/v1/produccion/unidades/${unitId}/inicio`,{expected_revision:rev})).status,200);
  await c.query('CREATE SCHEMA p6_cut_probe');
  await c.query(`CREATE TABLE p6_cut_probe.rows(row_id bigserial PRIMARY KEY,laboratory_id uuid NOT NULL,version int NOT NULL,
    unit_key text NOT NULL,source_ordinal int NOT NULL,station_rank int NOT NULL,delivered boolean NOT NULL,
    pending boolean NOT NULL,priority_rank int NOT NULL,
    sort_key text NOT NULL,payload jsonb NOT NULL,operand jsonb NOT NULL,UNIQUE(laboratory_id,unit_key,version))`);
  await c.query('CREATE INDEX ON p6_cut_probe.rows(laboratory_id,version,unit_key)');
  await c.query(`CREATE TABLE p6_cut_probe.refs(laboratory_id uuid NOT NULL,cut_id uuid NOT NULL,pos bigint NOT NULL,
    row_id bigint NOT NULL REFERENCES p6_cut_probe.rows(row_id),clock_ms numeric NOT NULL,
    PRIMARY KEY(laboratory_id,cut_id,pos))`);
  await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ');
  const before=await crearLecturaTablero(sinHiloTablero(config))(c,auth,{detalleEntregadas:false});
  const pendingByStation=new Map();
  for(const u of before.model.units.filter(u=>u.pendiente))pendingByStation.set(u.station,(pendingByStation.get(u.station)??0)+1);
  assert.ok([...pendingByStation.values()].some(n=>n>=2),'fixture requiere dos pendientes en misma estación');
  const canonicalBefore=norm(ordenarUnidades(before.model.units.filter(u=>coincideUnidad(u,f,before.hoy,before.motor,cfg.laboratoryTimezone)),
    before.motor,before.model.stations,f.vista));
  const rank=stationRank(before.model.stations);
  const startsRows=(await c.query(`SELECT id,started_at
    FROM production_units WHERE laboratory_id=$1`,[LAB_ID])).rows;
  const starts=new Map(startsRows.map(r=>[r.id,r.started_at==null?null:new Date(r.started_at).getTime()]));
  await insertRows(before.model.units.map((u,i)=>row(u,i,rank,1,starts,before.parametros.stationFlow)));
  await c.query('COMMIT');
  const ctx1={jornada:before.parametros.plazos?.jornadaH??null,
    umbral:before.parametros.plazos?.umbralRiesgoH??null};
  const cut1=await createCut(1,Date.parse(before.parametros.now),ctx1.umbral),beforeRows=await allPages(cut1.id,ctx1);
  const beforeExact=JSON.stringify(beforeRows.map(u=>u.uuid??u.id))===JSON.stringify(canonicalBefore.map(u=>u.uuid??u.id));
  if(!beforeExact){const first=beforeRows.findIndex((u,i)=>(u.uuid??u.id)!==(canonicalBefore[i]?.uuid??canonicalBefore[i]?.id));
    const brief=u=>u&&({id:u.uuid??u.id,station:u.station,pending:u.pendiente,delivered:u.delivered,
      priority:u.priority,sla:u.sla,waitingHours:u.waitingHours,bufferH:u.bufferH});
    console.log(JSON.stringify({phase:'before',first_mismatch:first,count_sql:beforeRows.length,
      count_expected:canonicalBefore.length,sql_neighbors:beforeRows.slice(first-3,first+4).map(brief),
      canonical_neighbors:canonicalBefore.slice(first-3,first+4).map(brief)}));}
  assert.equal(beforeExact,true,'orden SQL inicial');
  const beforePayloadExact=isDeepStrictEqual(norm(beforeRows),norm(canonicalBefore));
  if(!beforePayloadExact){const first=beforeRows.findIndex((u,i)=>!isDeepStrictEqual(norm(u),norm(canonicalBefore[i])));
    console.log(JSON.stringify({phase:'before_payload',first,actual:beforeRows[first],expected:canonicalBefore[first]}));}
  assert.equal(beforePayloadExact,true,'payload temporal inicial');
  const oldPage1=norm(await page(cut1.id,ctx1,0));
  const movedRev=(await owner.query('SELECT revision::text FROM production_units WHERE laboratory_id=$1 AND id=$2',[LAB_ID,unitId])).rows[0].revision;
  assert.equal((await http.post(tech,`/api/v1/produccion/unidades/${unitId}/avance`,{expected_revision:movedRev})).status,200);
  await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  const after=await crearLecturaTablero(sinHiloTablero(config))(c,auth,{detalleEntregadas:false});
  const canonicalAfter=norm(ordenarUnidades(after.model.units.filter(u=>coincideUnidad(u,f,after.hoy,after.motor,cfg.laboratoryTimezone)),
    after.motor,after.model.stations,f.vista));
  await c.query('COMMIT');
  const changed=after.model.units.find(u=>u.uuid===unitId);
  assert.ok(changed);
  const walStart=(await c.query('SELECT pg_current_wal_lsn()::text AS lsn')).rows[0].lsn;
  await insertRows([row(changed,before.model.units.findIndex(u=>u.uuid===unitId),rank,2,starts,after.parametros.stationFlow)]);
  const ctx2={jornada:after.parametros.plazos?.jornadaH??null,
    umbral:after.parametros.plazos?.umbralRiesgoH??null};
  const cut2=await createCut(2,Date.parse(after.parametros.now),ctx2.umbral);
  const walEnd=(await c.query('SELECT pg_current_wal_lsn()::text AS lsn')).rows[0].lsn;
  const walBytes=(await c.query('SELECT pg_wal_lsn_diff($1::pg_lsn,$2::pg_lsn)::text AS n',[walEnd,walStart])).rows[0].n;
  const afterRows=await allPages(cut2.id,ctx2),oldPage1After=norm(await page(cut1.id,ctx1,0));
  const oldExact=JSON.stringify(oldPage1After)===JSON.stringify(oldPage1);
  const afterExact=isDeepStrictEqual(norm(afterRows),norm(canonicalAfter));
  const first=afterRows.findIndex((u,i)=>(u.uuid??u.id)!==(canonicalAfter[i]?.uuid??canonicalAfter[i]?.id));
  const brief=u=>u&&({id:u.uuid??u.id,station:u.station,delivered:u.delivered,pending:u.pendiente,
    sla:u.sla,priority:u.priority,waitingHours:u.waitingHours,bufferH:u.bufferH,enteredTs:u.enteredTs});
  if(!afterExact)console.log(JSON.stringify({phase:'after_order_diagnostic',before_now:before.parametros.now,
    after_now:after.parametros.now,
    changed:brief(changed),first,sql_neighbors:afterRows.slice(Math.max(0,first-3),first+4).map(brief),
    canonical_neighbors:canonicalAfter.slice(Math.max(0,first-3),first+4).map(brief),
    first_payload_diff:afterRows.findIndex((u,i)=>!isDeepStrictEqual(norm(u),norm(canonicalAfter[i])))}));
  const sizes=(await c.query(`SELECT pg_total_relation_size('p6_cut_probe.rows')::bigint AS rows_bytes,
    pg_total_relation_size('p6_cut_probe.refs')::bigint AS refs_bytes`)).rows[0];
  console.log(JSON.stringify({before_exact:beforeExact,before_payload_exact:beforePayloadExact,after_exact:afterExact,old_page_exact:oldExact,
    first_mismatch:first,count:afterRows.length,cut1_ms:cut1.ms,cut2_ms:cut2.ms,
    pending_by_station:Object.fromEntries(pendingByStation),
    rows_bytes:String(sizes.rows_bytes),refs_bytes:String(sizes.refs_bytes),wal_v2_cut_bytes:walBytes,
    caveat:'Default filter only; clock frozen by oracle then cut created; v2 row borrowed from canonical after business commit; no authorization/expiration'}));
  assert.equal(oldExact,true);assert.equal(afterExact,true);
}finally{if(app)await app.close();await owner.end();await c.end();}
