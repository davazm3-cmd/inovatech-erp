// Experimento desechable: sólo ejecutar como hijo de clonar-evidencia.mjs
// dentro de entorno-prueba.mjs en el clúster exclusivo de escala.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {performance} from 'node:perf_hooks';
import pg from 'pg';
import {cargarConfig,ownerDb,LAB_ID} from '../../../apps/api/src/config.js';
import {crearLecturaTablero,resumenTablero,coincideUnidad,ordenarUnidades,sinHiloTablero} from '../../../apps/api/src/dominio/tablero-produccion.js';

const cfg=cargarConfig(),config={...cfg,labId:LAB_ID};
if(cfg.environment!=='desarrollo'||cfg.db.port!==55465||process.env.ERP_COMPOSE_PROJECT!=='inovatech-escala-20261009'
  ||!/^innovatech_erp_local_test_p6_production_read$/.test(cfg.db.database))throw new Error('Sólo clon p6_production_read');
const c=new pg.Client({...ownerDb(cfg),statement_timeout:120000});
await c.connect();
const normalize=value=>JSON.parse(JSON.stringify(value));
const auth={user_id:'a0000000-0000-4000-8000-000000000001',grants:[{permission:'produccion.leer',scope:'laboratorio'}],links:[],auth_revision:'1',second_factor:true};
const f={q:'',categoria:'all',prioridad:'all',sla:'all',solo_incorporadas:false,entregadas:false,
  solo_prioritarias:false,solo_hoy:false,vista:'tablero',inspeccion:'pendiente'};
let stage='preparar';
try{
  const identity=(await c.query(`SELECT shobj_description(oid,'pg_database') AS marker FROM pg_database WHERE datname=current_database()`)).rows[0];
  assert.equal(identity.marker,'entorno-prueba');
  await c.query('CREATE SCHEMA p6_read_probe');
  await c.query(`CREATE TABLE p6_read_probe.state(laboratory_id uuid PRIMARY KEY,version bigint NOT NULL,summary jsonb NOT NULL)`);
  await c.query(`CREATE TABLE p6_read_probe.rows(laboratory_id uuid NOT NULL,version bigint NOT NULL,sort_rank bigint NOT NULL,payload jsonb NOT NULL,
    PRIMARY KEY(laboratory_id,version,sort_rank))`);
  await c.query(`CREATE TABLE p6_read_probe.refs(laboratory_id uuid NOT NULL,cut_id uuid NOT NULL,position bigint NOT NULL,
    version bigint NOT NULL,sort_rank bigint NOT NULL,PRIMARY KEY(laboratory_id,cut_id,position))`);
  await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ');
  stage='lector canónico';
  const start=performance.now();
  const data=await crearLecturaTablero(sinHiloTablero(config))(c,auth,{detalleEntregadas:false});
  const summary=normalize(resumenTablero(data));
  const ordered=ordenarUnidades(data.model.units.filter(u=>coincideUnidad(u,f,data.hoy,data.motor,cfg.laboratoryTimezone)),
    data.motor,data.model.stations,f.vista);
  const canonical=normalize(ordered);
  const canonicalMs=performance.now()-start;
  stage='backfill';
  const backfillStart=performance.now();
  await c.query('INSERT INTO p6_read_probe.state VALUES($1,1,$2::jsonb)',[LAB_ID,JSON.stringify(summary)]);
  for(let offset=0;offset<canonical.length;offset+=200){
    const chunk=canonical.slice(offset,offset+200);
    await c.query(`INSERT INTO p6_read_probe.rows(laboratory_id,version,sort_rank,payload)
      SELECT $1,1,$2+ordinality,payload FROM jsonb_array_elements($3::jsonb) WITH ORDINALITY AS x(payload,ordinality)`,
    [LAB_ID,offset,JSON.stringify(chunk)]);
  }
  await c.query('COMMIT');
  const backfillMs=performance.now()-backfillStart;
  stage='corte experimental';
  const cutId=randomUUID(),cutStart=performance.now();
  await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ');
  const row=(await c.query('SELECT version,summary FROM p6_read_probe.state WHERE laboratory_id=$1',[LAB_ID])).rows[0];
  assert.deepEqual(row.summary,summary);
  const count=Number((await c.query('SELECT count(*)::int AS n FROM p6_read_probe.rows WHERE laboratory_id=$1 AND version=$2',[LAB_ID,row.version])).rows[0].n);
  assert.equal(count,canonical.length);
  await c.query(`INSERT INTO p6_read_probe.refs(laboratory_id,cut_id,position,version,sort_rank)
    SELECT $1,$2,row_number() OVER(ORDER BY sort_rank),version,sort_rank FROM p6_read_probe.rows
    WHERE laboratory_id=$1 AND version=$3 ORDER BY sort_rank`,[LAB_ID,cutId,row.version]);
  await c.query('COMMIT');
  const cutMs=performance.now()-cutStart;
  stage='todas las páginas';
  const pageStart=performance.now(),seen=[];
  for(let after=0;after<count;after+=50){
    const rows=(await c.query(`SELECT r.position,x.payload FROM p6_read_probe.refs r
      JOIN p6_read_probe.rows x ON (x.laboratory_id,x.version,x.sort_rank)=(r.laboratory_id,r.version,r.sort_rank)
      WHERE r.laboratory_id=$1 AND r.cut_id=$2 AND r.position>$3 ORDER BY r.position LIMIT 50`,[LAB_ID,cutId,after])).rows;
    seen.push(...rows.map(x=>x.payload));
  }
  assert.deepEqual(seen,canonical);
  const pageMs=performance.now()-pageStart;
  const sizes=(await c.query(`SELECT pg_total_relation_size('p6_read_probe.rows')::bigint AS rows_bytes,
    pg_total_relation_size('p6_read_probe.refs')::bigint AS refs_bytes`)).rows[0];
  console.log(JSON.stringify({parity:true,summary:true,total:count,pages:Math.ceil(count/50),
    canonical_ms:canonicalMs,backfill_ms:backfillMs,cut_ms:cutMs,pages_ms:pageMs,
    rows_bytes:String(sizes.rows_bytes),refs_bytes:String(sizes.refs_bytes),
    limitation:'Backfill canónico único; sin mantenimiento incremental ni vigencia temporal'}));
}catch(e){console.error(JSON.stringify({stage,error:e.message}));throw e;}finally{await c.end();}
