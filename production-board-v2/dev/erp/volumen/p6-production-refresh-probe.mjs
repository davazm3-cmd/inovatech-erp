// Experimento desechable: sólo ejecutar como hijo de clonar-evidencia.mjs
// dentro de entorno-prueba.mjs en el clúster exclusivo de escala.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {performance} from 'node:perf_hooks';
import pg from 'pg';
import {cargarConfig,ownerDb,LAB_ID} from '../../../apps/api/src/config.js';
import {crearLecturaTablero,resumenTablero,coincideUnidad,ordenarUnidades,sinHiloTablero} from '../../../apps/api/src/dominio/tablero-produccion.js';
import {nuevaApp,cliente,sesion,capturarOrden,owner} from '../../../apps/api/test-erp/helpers.js';

const cfg=cargarConfig(),config={...cfg,labId:LAB_ID};
if(cfg.environment!=='desarrollo'||cfg.db.port!==55465||process.env.ERP_COMPOSE_PROJECT!=='inovatech-escala-20261009'
  ||!/^innovatech_erp_local_test_p6_production_refresh$/.test(cfg.db.database))throw new Error('Sólo clon p6_production_refresh');
const c=new pg.Client({...ownerDb(cfg),statement_timeout:120000});
await c.connect();
const normalize=value=>JSON.parse(JSON.stringify(value));
const auth={user_id:'a0000000-0000-4000-8000-000000000001',grants:[{permission:'produccion.leer',scope:'laboratorio'}],links:[],auth_revision:'1',second_factor:true};
const f={q:'',categoria:'all',prioridad:'all',sla:'all',solo_incorporadas:false,entregadas:false,
  solo_prioritarias:false,solo_hoy:false,vista:'tablero',inspeccion:'pendiente'};
let stage='preparar';
let app,reader;
let rssPeak=process.memoryUsage().rss,heapPeak=process.memoryUsage().heapUsed;
const sample=setInterval(()=>{const m=process.memoryUsage();rssPeak=Math.max(rssPeak,m.rss);heapPeak=Math.max(heapPeak,m.heapUsed);},10);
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
  stage='comandos reales';
  app=await nuevaApp();const http=cliente(app);
  const recepcion=await sesion('recepcion'),coordinador=await sesion('coordinador');
  reader=new pg.Client({...ownerDb(cfg),statement_timeout:120000});await reader.connect();
  let captured;
  const actions=[
    async()=>{captured=await capturarOrden(http,recepcion,{patient:'P6 reconstrucción sintética'});return 'captura';},
    async()=>{
      let detail=(await http.get(coordinador,`/api/v1/tablero/ordenes/${captured.orderId}`)).body;
      const review=await http.post(coordinador,`/api/v1/tablero/ordenes/${captured.orderId}/revision`,
        {expected_revision:detail.revision,observations:'Devolver orden sintética para corrección'});
      assert.equal(review.status,200,JSON.stringify(review.body));
      detail=(await http.get(coordinador,`/api/v1/tablero/ordenes/${captured.orderId}`)).body;
      const work=(await owner.query(`SELECT w.id,wv.catalog_item_id,wv.catalog_item_version::text AS version,wv.quantity::text AS quantity,
        wv.unit,wv.details_schema_version,ci.category FROM works w JOIN work_versions wv ON
        (wv.laboratory_id,wv.work_id,wv.work_revision)=(w.laboratory_id,w.id,w.work_revision)
        JOIN catalog_items ci ON (ci.laboratory_id,ci.id)=(wv.laboratory_id,wv.catalog_item_id)
        WHERE w.laboratory_id=$1 AND w.order_id=$2 ORDER BY w.position LIMIT 1`,[LAB_ID,captured.orderId])).rows[0];
      const payload={contract_version:'2',customer_id:captured.customerId,context_id:captured.contextId,
        expected_revision:detail.revision,reason:'Corrección de prueba',header:{patient_reference:'P6 corregida sintética'},
        works:[{work_id:work.id,category:work.category,catalog_item_id:work.catalog_item_id,
          catalog_item_version:work.version,quantity:work.quantity,unit:work.unit,
          details_schema_version:work.details_schema_version,description:'Corrección sintética'}]};
      const response=await http.raw(recepcion,{method:'PATCH',url:`/api/v1/orders/${captured.orderId}`,payload,
        headers:{'idempotency-key':randomUUID(),'x-order-context':captured.contextId}});
      assert.equal(response.status,200,JSON.stringify(response.body));return 'corrección';
    },
    async()=>{
      const detail=(await http.get(coordinador,`/api/v1/tablero/ordenes/${captured.orderId}`)).body;
      const response=await http.post(coordinador,`/api/v1/tablero/ordenes/${captured.orderId}/cancelacion`,
        {expected_revision:detail.revision,reason:'Cancelación de prueba'});
      assert.equal(response.status,200,JSON.stringify(response.body));return 'cancelación';
    },
  ];
  let version=1;
  for(const action of actions){
    await reader.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const old=(await reader.query('SELECT version FROM p6_read_probe.state WHERE laboratory_id=$1',[LAB_ID])).rows[0].version;
    assert.equal(Number(old),version);
    const type=await action();
    assert.equal(Number((await reader.query('SELECT version FROM p6_read_probe.state WHERE laboratory_id=$1',[LAB_ID])).rows[0].version),version);
    const walBefore=(await c.query('SELECT pg_current_wal_lsn()::text AS lsn')).rows[0].lsn;
    const rssBefore=process.memoryUsage().rss,heapBefore=process.memoryUsage().heapUsed;
    rssPeak=rssBefore;heapPeak=heapBefore;
    stage=`reconstruir ${type}`;
    const started=performance.now();
    await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ');
    const fresh=await crearLecturaTablero(sinHiloTablero(config))(c,auth,{detalleEntregadas:false});
    const nextSummary=normalize(resumenTablero(fresh));
    const nextItems=normalize(ordenarUnidades(fresh.model.units.filter(u=>coincideUnidad(u,f,fresh.hoy,fresh.motor,cfg.laboratoryTimezone)),
      fresh.motor,fresh.model.stations,f.vista));
    const buildMs=performance.now()-started;
    version+=1;
    await c.query('UPDATE p6_read_probe.state SET version=$2,summary=$3::jsonb WHERE laboratory_id=$1',
      [LAB_ID,version,JSON.stringify(nextSummary)]);
    for(let offset=0;offset<nextItems.length;offset+=200){
      await c.query(`INSERT INTO p6_read_probe.rows(laboratory_id,version,sort_rank,payload)
        SELECT $1,$2,$3+ordinality,payload FROM jsonb_array_elements($4::jsonb) WITH ORDINALITY AS x(payload,ordinality)`,
      [LAB_ID,version,offset,JSON.stringify(nextItems.slice(offset,offset+200))]);
    }
    const newCut=randomUUID();
    await c.query(`INSERT INTO p6_read_probe.refs(laboratory_id,cut_id,position,version,sort_rank)
      SELECT $1,$2,row_number() OVER(ORDER BY sort_rank),version,sort_rank FROM p6_read_probe.rows
      WHERE laboratory_id=$1 AND version=$3 ORDER BY sort_rank`,[LAB_ID,newCut,version]);
    await c.query('COMMIT');
    const totalMs=performance.now()-started;
    const walAfter=(await c.query('SELECT pg_current_wal_lsn()::text AS lsn')).rows[0].lsn;
    const walBytes=(await c.query('SELECT pg_wal_lsn_diff($1::pg_lsn,$2::pg_lsn)::text AS bytes',[walAfter,walBefore])).rows[0].bytes;
    assert.equal(Number((await reader.query('SELECT version FROM p6_read_probe.state WHERE laboratory_id=$1',[LAB_ID])).rows[0].version),version-1);
    await reader.query('ROLLBACK');
    assert.equal(Number((await reader.query('SELECT version FROM p6_read_probe.state WHERE laboratory_id=$1',[LAB_ID])).rows[0].version),version);
    const projected=(await c.query('SELECT summary FROM p6_read_probe.state WHERE laboratory_id=$1',[LAB_ID])).rows[0].summary;
    assert.deepEqual(projected,nextSummary);
    const total=Number((await c.query('SELECT count(*)::int AS n FROM p6_read_probe.refs WHERE laboratory_id=$1 AND cut_id=$2',[LAB_ID,newCut])).rows[0].n);
    assert.equal(total,nextItems.length);
    const first=(await c.query(`SELECT x.payload FROM p6_read_probe.refs r JOIN p6_read_probe.rows x ON
      (x.laboratory_id,x.version,x.sort_rank)=(r.laboratory_id,r.version,r.sort_rank)
      WHERE r.laboratory_id=$1 AND r.cut_id=$2 ORDER BY r.position LIMIT 50`,[LAB_ID,newCut])).rows.map(r=>r.payload);
    assert.deepEqual(first,nextItems.slice(0,50));
    const footprint=(await c.query(`SELECT pg_relation_size('p6_read_probe.rows')::bigint AS heap_bytes,
      pg_indexes_size('p6_read_probe.rows')::bigint AS index_bytes,
      pg_total_relation_size('p6_read_probe.rows')::bigint AS rows_total,
      pg_total_relation_size('p6_read_probe.refs')::bigint AS refs_total`)).rows[0];
    console.log(JSON.stringify({action:type,version,parity:true,total,build_ms:buildMs,rebuild_commit_ms:totalMs,
      wal_bytes:walBytes,rss_before:rssBefore,rss_peak:rssPeak,heap_before:heapBefore,heap_peak:heapPeak,
      footprint:Object.fromEntries(Object.entries(footprint).map(([k,v])=>[k,String(v)])),
      caveat:'Rebuild after business commit, not atomic with business write'}));
  }
}catch(e){console.error(JSON.stringify({stage,error:e.message}));throw e;}finally{
  clearInterval(sample);if(reader)await reader.end();if(app)await app.close();await owner.end();await c.end();
}
