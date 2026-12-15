// Ensayo aislado de orden SQL y referencias inmutables a páginas de Producción.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {performance} from 'node:perf_hooks';
import pg from 'pg';
import {cargarConfig,ownerDb,LAB_ID} from '../../../apps/api/src/config.js';
import {crearLecturaTablero,coincideUnidad,ordenarUnidades,unidadesBajoDemanda,sinHiloTablero} from '../../../apps/api/src/dominio/tablero-produccion.js';
import {nuevaApp,cliente,sesion,capturarOrden,aprobarOrden,owner} from '../../../apps/api/test-erp/helpers.js';

const cfg=cargarConfig(),config={...cfg,labId:LAB_ID};
if(cfg.environment!=='desarrollo'||cfg.db.port!==55465||process.env.ERP_COMPOSE_PROJECT!=='inovatech-escala-20261009'
  ||cfg.db.database!=='innovatech_erp_local_test_p6_production_sql_cut')throw new Error('Sólo clon p6_production_sql_cut');
const c=new pg.Client({...ownerDb(cfg),statement_timeout:120000});
const auth={grants:[{permission:'produccion.leer',scope:'laboratorio'}],links:[],auth_revision:'1',second_factor:true};
const f={q:'',categoria:'all',prioridad:'all',sla:'all',solo_incorporadas:false,entregadas:false,
  solo_prioritarias:false,solo_hoy:false,vista:'tablero',inspeccion:'pendiente'};
const norm=x=>JSON.parse(JSON.stringify(x));
const rankSql=`WITH latest AS (
 SELECT DISTINCT ON (unit_key) row_id,unit_key,source_ordinal,station_rank,delivered,pending,risk_rank,priority_rank,waiting_h,sort_key,payload
 FROM p6_cut_probe.rows WHERE laboratory_id=$1 AND version<=$2
 ORDER BY unit_key,version DESC
), ranked AS (
 SELECT row_id,row_number() OVER(ORDER BY station_rank,delivered,pending,risk_rank,priority_rank,waiting_h DESC,sort_key COLLATE "C") AS pos
 FROM latest WHERE NOT delivered
)
INSERT INTO p6_cut_probe.refs(laboratory_id,cut_id,pos,row_id)
SELECT $1,$3,pos,row_id FROM ranked`;
const stationRank=stations=>new Map(stations.map((s,i)=>[s.id,i]));
function row(u,ordinal,rank,version){
  return {unit_key:u.uuid??`pending:${u.id}:${ordinal}`,source_ordinal:ordinal,
    station_rank:rank.get(u.station)??9999,delivered:Boolean(u.delivered),pending:Boolean(u.pendiente),
    risk_rank:u.sla==='ok'?1:0,priority_rank:u.priority==='alta'?0:1,
    waiting_h:u.waitingHours??0,sort_key:u.uuid??u.id,version,payload:u};
}
async function insertRows(rows){
  for(let i=0;i<rows.length;i+=300){
    await c.query(`INSERT INTO p6_cut_probe.rows
      (laboratory_id,version,unit_key,source_ordinal,station_rank,delivered,pending,risk_rank,priority_rank,waiting_h,sort_key,payload)
      SELECT $1,version,unit_key,source_ordinal,station_rank,delivered,pending,risk_rank,priority_rank,waiting_h,sort_key,payload
      FROM jsonb_to_recordset($2::jsonb) AS x(version int,unit_key text,source_ordinal int,station_rank int,
      delivered boolean,pending boolean,risk_rank int,priority_rank int,waiting_h numeric,sort_key text,payload jsonb)`,
      [LAB_ID,JSON.stringify(rows.slice(i,i+300))]);
  }
}
async function createCut(version){
  const id=randomUUID(),start=performance.now();
  await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ');
  await c.query(rankSql,[LAB_ID,version,id]);
  await c.query('COMMIT');
  return {id,ms:performance.now()-start};
}
async function page(cutId,offset=0){
  return (await c.query(`SELECT r.payload FROM p6_cut_probe.refs f JOIN p6_cut_probe.rows r ON r.row_id=f.row_id
    WHERE f.laboratory_id=$1 AND f.cut_id=$2 AND f.pos>$3 ORDER BY f.pos LIMIT 50`,[LAB_ID,cutId,offset])).rows.map(r=>r.payload);
}
async function allPages(cutId){
  const result=[];for(let i=0;;i+=50){const chunk=await page(cutId,i);result.push(...chunk);if(chunk.length<50)break;}return result;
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
    pending boolean NOT NULL,risk_rank int NOT NULL,priority_rank int NOT NULL,waiting_h numeric NOT NULL,
    sort_key text NOT NULL,payload jsonb NOT NULL,UNIQUE(laboratory_id,unit_key,version))`);
  await c.query('CREATE INDEX ON p6_cut_probe.rows(laboratory_id,version,unit_key)');
  await c.query(`CREATE TABLE p6_cut_probe.refs(laboratory_id uuid NOT NULL,cut_id uuid NOT NULL,pos bigint NOT NULL,
    row_id bigint NOT NULL REFERENCES p6_cut_probe.rows(row_id),PRIMARY KEY(laboratory_id,cut_id,pos))`);
  await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ');
  const before=await crearLecturaTablero(sinHiloTablero(config))(c,auth,{detalleEntregadas:false});
  const canonicalBefore=norm(ordenarUnidades(before.model.units.filter(u=>coincideUnidad(u,f,before.hoy,before.motor,cfg.laboratoryTimezone)),
    before.motor,before.model.stations,f.vista));
  const rank=stationRank(before.model.stations);
  await insertRows(before.model.units.map((u,i)=>row(u,i,rank,1)));
  await c.query('COMMIT');
  const cut1=await createCut(1),beforeRows=await allPages(cut1.id);
  const beforeExact=JSON.stringify(beforeRows.map(u=>u.uuid??u.id))===JSON.stringify(canonicalBefore.map(u=>u.uuid??u.id));
  if(!beforeExact)console.log(JSON.stringify({phase:'before',first_mismatch:beforeRows.findIndex((u,i)=>(u.uuid??u.id)!==(canonicalBefore[i]?.uuid??canonicalBefore[i]?.id)),
    count_sql:beforeRows.length,count_expected:canonicalBefore.length}));
  assert.equal(beforeExact,true,'orden SQL inicial');
  const oldPage1=norm(await page(cut1.id,0));
  const movedRev=(await owner.query('SELECT revision::text FROM production_units WHERE laboratory_id=$1 AND id=$2',[LAB_ID,unitId])).rows[0].revision;
  assert.equal((await http.post(tech,`/api/v1/produccion/unidades/${unitId}/avance`,{expected_revision:movedRev})).status,200);
  const changed=(await unidadesBajoDemanda(c,config,auth,{unitId}))[0];
  assert.ok(changed);
  const walStart=(await c.query('SELECT pg_current_wal_lsn()::text AS lsn')).rows[0].lsn;
  await insertRows([row(changed,before.model.units.findIndex(u=>u.uuid===unitId),rank,2)]);
  const cut2=await createCut(2);
  const walEnd=(await c.query('SELECT pg_current_wal_lsn()::text AS lsn')).rows[0].lsn;
  const walBytes=(await c.query('SELECT pg_wal_lsn_diff($1::pg_lsn,$2::pg_lsn)::text AS n',[walEnd,walStart])).rows[0].n;
  await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  const after=await crearLecturaTablero(sinHiloTablero(config))(c,auth,{detalleEntregadas:false});
  const canonicalAfter=norm(ordenarUnidades(after.model.units.filter(u=>coincideUnidad(u,f,after.hoy,after.motor,cfg.laboratoryTimezone)),
    after.motor,after.model.stations,f.vista));
  await c.query('COMMIT');
  const afterRows=await allPages(cut2.id),oldPage1After=norm(await page(cut1.id,0));
  const oldExact=JSON.stringify(oldPage1After)===JSON.stringify(oldPage1);
  const afterExact=JSON.stringify(afterRows.map(u=>u.uuid??u.id))===JSON.stringify(canonicalAfter.map(u=>u.uuid??u.id));
  const first=afterRows.findIndex((u,i)=>(u.uuid??u.id)!==(canonicalAfter[i]?.uuid??canonicalAfter[i]?.id));
  const brief=u=>u&&({id:u.uuid??u.id,station:u.station,delivered:u.delivered,pending:u.pendiente,
    sla:u.sla,priority:u.priority,waitingHours:u.waitingHours,bufferH:u.bufferH,enteredTs:u.enteredTs});
  if(!afterExact)console.log(JSON.stringify({phase:'after_order_diagnostic',before_now:before.parametros.now,
    after_now:after.parametros.now,changed_punctual_matches_canonical:JSON.stringify(norm(changed))===JSON.stringify(norm(after.model.units.find(u=>u.uuid===unitId))),
    changed:brief(changed),first,sql_neighbors:afterRows.slice(Math.max(0,first-3),first+4).map(brief),
    canonical_neighbors:canonicalAfter.slice(Math.max(0,first-3),first+4).map(brief)}));
  const sizes=(await c.query(`SELECT pg_total_relation_size('p6_cut_probe.rows')::bigint AS rows_bytes,
    pg_total_relation_size('p6_cut_probe.refs')::bigint AS refs_bytes`)).rows[0];
  console.log(JSON.stringify({before_exact:beforeExact,after_exact:afterExact,old_page_exact:oldExact,
    first_mismatch:first,count:afterRows.length,cut1_ms:cut1.ms,cut2_ms:cut2.ms,
    rows_bytes:String(sizes.rows_bytes),refs_bytes:String(sizes.refs_bytes),wal_v2_cut_bytes:walBytes,
    caveat:'Default filter only; static waiting/SLA clock; row v2 written after business commit; no authorization/expiration'}));
  assert.equal(oldExact,true);assert.equal(afterExact,true);
}finally{if(app)await app.close();await owner.end();await c.end();}
