// Prototipo desechable: backfill por conjunto de hechos de Órdenes y lectura
// SQL de resumen/página. Se ejecuta SOLO sobre copia anual aislada del arnés.
import pg from 'pg';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {cargarConfig,ownerDb} from '../../../apps/api/src/config.js';
import {ESTADO_GENERAL_SQL,UNIDADES_LATERAL,COBRO_LATERAL,POR_DECIDIR_SQL} from '../../../apps/api/src/dominio/ordenes.js';
import {estadoMaterialesSql} from '../../../apps/api/src/dominio/inventarios.js';
import {isoText} from '../../../apps/api/src/comun.js';
import {contarOrdenes} from '../../../apps/api/src/dominio/filtros-ordenes.js';

const cfg=cargarConfig();
if(cfg.environment!=='desarrollo'||cfg.db.port!==55465||process.env.ERP_COMPOSE_PROJECT!=='inovatech-escala-20261009'
  || cfg.db.database!=='innovatech_erp_local_test_p6_orders_projection')throw new Error('Se requiere copia p6_orders_projection del arnés');
const source=await readFile(new URL('../../../apps/api/src/modulos/tablero-ordenes.js',import.meta.url),'utf8');
const once=(re,label)=>{const m=[...source.matchAll(re)];if(m.length!==1)throw new Error(`Plantilla ${label}: ${m.length}`);return m[0][1];};
const baseSource=once(/const baseSql = ([\s\S]*?);\nconst BASE_SQL/g,'baseSql');
const baseSql=Function('ESTADO_GENERAL_SQL','UNIDADES_LATERAL','COBRO_LATERAL','POR_DECIDIR_SQL','estadoMaterialesSql','isoText',
  `return ${baseSource}`)(ESTADO_GENERAL_SQL,UNIDADES_LATERAL,COBRO_LATERAL,POR_DECIDIR_SQL,estadoMaterialesSql,isoText);
const sqlTemplate=once(/const sourceQuery=\{name:[\s\S]*?,text:`([\s\S]*?)`, values:/g,'Órdenes');
const c=new pg.Client({...ownerDb(cfg),statement_timeout:120000});await c.connect();
const ms=fn=>{const t=performance.now();return Promise.resolve(fn()).then(result=>({result,ms:+(performance.now()-t).toFixed(2)}));};
try{
  await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ');
  const lab=(await c.query('SELECT id FROM laboratory_context LIMIT 1')).rows[0].id;
  const valid=(await c.query('SELECT public.health_material_valid($1) AS ok',[lab])).rows[0].ok;
  assert.equal(valid,true,'la copia requiere hechos D20 válidos');
  const sql=Function('baseSql','POR_DECIDIR_SQL','proyeccionD20',`return \`${sqlTemplate}\``)(baseSql,POR_DECIDIR_SQL,valid);
  const args=[lab,60,false,cfg.laboratoryTimezone];
  await c.query('SET LOCAL plan_cache_mode = force_generic_plan');
  const canonical=await ms(()=>c.query(sql,args));
  const oracle=canonical.result.rows.sort((a,b)=>BigInt(a.__order_position)<BigInt(b.__order_position)?-1:1);
  await c.query('CREATE SCHEMA p6_orders_probe');
  await c.query(`CREATE TABLE p6_orders_probe.facts(laboratory_id uuid NOT NULL,order_id uuid NOT NULL,sort_position bigint NOT NULL,
    raw jsonb NOT NULL,PRIMARY KEY(laboratory_id,order_id))`);
  await c.query('CREATE UNIQUE INDEX facts_sort ON p6_orders_probe.facts(laboratory_id,sort_position)');
  const lsnBefore=(await c.query('SELECT pg_current_wal_lsn() AS lsn')).rows[0].lsn;
  const backfill=await ms(()=>c.query(`INSERT INTO p6_orders_probe.facts(laboratory_id,order_id,sort_position,raw)
    SELECT $1,x.order_id,x.__order_position::bigint,to_jsonb(x) FROM (${sql}) x`,args));
  const bytes=(await c.query(`SELECT pg_total_relation_size('p6_orders_probe.facts')::bigint::text AS bytes,
    pg_wal_lsn_diff(pg_current_wal_lsn(),$1::pg_lsn)::bigint::text AS wal_bytes`,[lsnBefore])).rows[0];
  const projected=await ms(()=>c.query(`SELECT raw FROM p6_orders_probe.facts WHERE laboratory_id=$1 ORDER BY sort_position`,[lab]));
  assert.equal(projected.result.rowCount,oracle.length);
  for(let i=0;i<oracle.length;i++)assert.deepStrictEqual(projected.result.rows[i].raw,oracle[i]);
  const summary=await ms(()=>c.query(`SELECT raw->>'estado_general' AS state,count(*)::int AS n
    FROM p6_orders_probe.facts WHERE laboratory_id=$1 GROUP BY raw->>'estado_general'`,[lab]));
  const counts={all:oracle.length,historial:0};
  for(const {state,n} of summary.result.rows){counts[state]=n;if(state==='entregada')counts.historial=n;}
  assert.deepStrictEqual(counts,contarOrdenes(oracle));
  const page=await ms(()=>c.query(`SELECT raw FROM p6_orders_probe.facts WHERE laboratory_id=$1
    AND sort_position>$2 ORDER BY sort_position LIMIT 50`,[lab,0]));
  assert.deepStrictEqual(page.result.rows.map(r=>r.raw),oracle.slice(0,50));
  const page2=await ms(()=>c.query(`SELECT raw FROM p6_orders_probe.facts WHERE laboratory_id=$1
    AND sort_position>$2 ORDER BY sort_position LIMIT 50`,[lab,50]));
  assert.deepStrictEqual(page2.result.rows.map(r=>r.raw),oracle.slice(50,100));
  const explain=(await c.query(`EXPLAIN (ANALYZE,BUFFERS,FORMAT JSON) SELECT raw FROM p6_orders_probe.facts
    WHERE laboratory_id=$1 AND sort_position>$2 ORDER BY sort_position LIMIT 50`,[lab,0])).rows[0]['QUERY PLAN'][0];
  console.log(JSON.stringify({source_rows:oracle.length,source_ms:canonical.ms,backfill_ms:backfill.ms,
    projection_bytes:bytes.bytes,wal_bytes:bytes.wal_bytes,full_projection_read_ms:projected.ms,
    summary_ms:summary.ms,page_ms:page.ms,page2_ms:page2.ms,page_plan_ms:explain['Execution Time'],
    parity:{all_rows:true,summary:true,first_two_pages:true},valid_d20:valid}));
  await c.query('ROLLBACK');
}finally{await c.end();}
