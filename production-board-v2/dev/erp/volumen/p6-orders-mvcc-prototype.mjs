// Prototipo descartable de filas proyectadas + marcas transaccionales.
// No es migración ni lector de producto. Sólo se ejecuta en clon del arnés.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import pg from 'pg';
import {cargarConfig,ownerDb} from '../../../apps/api/src/config.js';
import {ESTADO_GENERAL_SQL,UNIDADES_LATERAL,COBRO_LATERAL,POR_DECIDIR_SQL} from '../../../apps/api/src/dominio/ordenes.js';
import {estadoMaterialesSql} from '../../../apps/api/src/dominio/inventarios.js';
import {isoText} from '../../../apps/api/src/comun.js';

const cfg=cargarConfig();
if(cfg.environment!=='desarrollo'||cfg.db.port!==55465||process.env.ERP_COMPOSE_PROJECT!=='inovatech-escala-20261009'
  || cfg.db.database!=='innovatech_erp_local_test_p6_orders_mvcc')throw new Error('Se requiere copia p6_orders_mvcc del arnés');
const source=await readFile(new URL('../../../apps/api/src/modulos/tablero-ordenes.js',import.meta.url),'utf8');
const once=(re,label)=>{const m=[...source.matchAll(re)];if(m.length!==1)throw new Error(`Plantilla ${label}: ${m.length}`);return m[0][1];};
const baseSource=once(/const baseSql = ([\s\S]*?);\nconst BASE_SQL/g,'baseSql');
const baseSql=Function('ESTADO_GENERAL_SQL','UNIDADES_LATERAL','COBRO_LATERAL','POR_DECIDIR_SQL','estadoMaterialesSql','isoText',
  `return ${baseSource}`)(ESTADO_GENERAL_SQL,UNIDADES_LATERAL,COBRO_LATERAL,POR_DECIDIR_SQL,estadoMaterialesSql,isoText);
const template=once(/const rows = \(await c\.query\(\{name:[\s\S]*?,text:`([\s\S]*?)`, values:/g,'Órdenes');
const db=()=>new pg.Client({...ownerDb(cfg),statement_timeout:120000});
const clients=[];
const connect=async()=>{const c=db();await c.connect();clients.push(c);return c;};
const noPosition=({__order_position,...row})=>row;
const order=(a,b)=>BigInt(a.__order_position)<BigInt(b.__order_position)?-1:1;
const compare=(actual,expected,label)=>{
  assert.equal(actual.length,expected.length,`${label}: cardinalidad`);
  for(let i=0;i<actual.length;i++)assert.deepStrictEqual(noPosition(actual[i]),noPosition(expected[i]),`${label}: posición ${i}`);
};
let setup;
try{
  setup=await connect();
  const mark=(await setup.query(`SELECT shobj_description(oid,'pg_database') AS mark
    FROM pg_database WHERE datname=current_database()`)).rows[0].mark;
  assert.equal(mark,'entorno-prueba');
  const lab=(await setup.query('SELECT id FROM laboratory_context LIMIT 1')).rows[0].id;
  assert.equal((await setup.query('SELECT public.health_material_valid($1) AS ok',[lab])).rows[0].ok,true);
  const sql=Function('baseSql','POR_DECIDIR_SQL','proyeccionD20',`return \`${template}\``)(baseSql,POR_DECIDIR_SQL,true);
  const point=sql.replace('WHERE a.laboratory_id=$1 AND (','WHERE a.laboratory_id=$1 AND a.order_id=$5 AND (')
    .replace('WHERE o.laboratory_id=$1 AND (','WHERE o.laboratory_id=$1 AND o.id=$5 AND (');
  assert.equal((point.match(/a\.order_id=\$5/g)??[]).length,1);
  assert.equal((point.match(/o\.id=\$5/g)??[]).length,1);
  const args=[lab,60,false,cfg.laboratoryTimezone];
  const canonical=async c=>(await c.query(sql,args)).rows.sort(order);
  await setup.query('BEGIN');
  await setup.query('CREATE SCHEMA p6_orders_probe');
  await setup.query(`CREATE TABLE p6_orders_probe.facts(laboratory_id uuid NOT NULL,order_id uuid NOT NULL,
    submitted_at timestamptz NOT NULL,raw jsonb NOT NULL,PRIMARY KEY(laboratory_id,order_id))`);
  await setup.query('CREATE INDEX facts_sort ON p6_orders_probe.facts(laboratory_id,submitted_at DESC,order_id)');
  await setup.query(`CREATE TABLE p6_orders_probe.dirty(laboratory_id uuid NOT NULL,order_id uuid NOT NULL,
    PRIMARY KEY(laboratory_id,order_id))`);
  await setup.query(`CREATE TABLE p6_orders_probe.global_dirty(laboratory_id uuid PRIMARY KEY)`);
  await setup.query(`CREATE FUNCTION p6_orders_probe.mark_order() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      IF TG_OP IN ('UPDATE','DELETE') THEN
        INSERT INTO p6_orders_probe.dirty VALUES(OLD.laboratory_id,OLD.order_id) ON CONFLICT DO NOTHING;
      END IF;
      IF TG_OP IN ('UPDATE','INSERT') THEN
        INSERT INTO p6_orders_probe.dirty VALUES(NEW.laboratory_id,NEW.order_id) ON CONFLICT DO NOTHING;
      END IF;
      RETURN NULL;
    END $$`);
  await setup.query(`CREATE TRIGGER p6_orders_mark AFTER INSERT OR UPDATE OR DELETE ON public.order_admin
    FOR EACH ROW EXECUTE FUNCTION p6_orders_probe.mark_order()`);
  await setup.query(`CREATE FUNCTION p6_orders_probe.mark_global() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      IF TG_OP IN ('UPDATE','DELETE') THEN
        INSERT INTO p6_orders_probe.global_dirty VALUES(OLD.laboratory_id) ON CONFLICT DO NOTHING;
      END IF;
      IF TG_OP IN ('UPDATE','INSERT') THEN
        INSERT INTO p6_orders_probe.global_dirty VALUES(NEW.laboratory_id) ON CONFLICT DO NOTHING;
      END IF;
      RETURN NULL;
    END $$`);
  await setup.query(`CREATE TRIGGER p6_orders_global AFTER INSERT OR UPDATE OR DELETE ON public.sites
    FOR EACH ROW EXECUTE FUNCTION p6_orders_probe.mark_global()`);
  const initial=await canonical(setup);
  await setup.query(`INSERT INTO p6_orders_probe.facts(laboratory_id,order_id,submitted_at,raw)
    SELECT $1,x.order_id,x.submitted_at::timestamptz,to_jsonb(x)-'__order_position' FROM (${sql}) x`,args);
  await setup.query('COMMIT');
  const selectProjection=async c=>{
    const global=(await c.query('SELECT EXISTS(SELECT 1 FROM p6_orders_probe.global_dirty WHERE laboratory_id=$1) AS hit',[lab])).rows[0].hit;
    if(global)return {fallback:true,rows:await canonical(c),dirty:0};
    const dirty=(await c.query('SELECT order_id FROM p6_orders_probe.dirty WHERE laboratory_id=$1',[lab])).rows;
    const projected=(await c.query(`SELECT raw FROM p6_orders_probe.facts WHERE laboratory_id=$1`,[lab])).rows.map(r=>r.raw);
    const map=new Map(projected.map(r=>[r.order_id,r]));
    for(const {order_id} of dirty){
      const updated=(await c.query(point,[...args,order_id])).rows[0];
      if(updated)map.set(order_id,noPosition(updated));else map.delete(order_id);
    }
    const rows=[...map.values()].sort((a,b)=>{
      // isoText conserva seis dígitos de microsegundo; Date los truncaría.
      const byDate=b.submitted_at.localeCompare(a.submitted_at);
      return byDate||a.order_id.localeCompare(b.order_id);
    });
    return {fallback:false,rows,dirty:dirty.length};
  };
  const readSql=async c=>{
    const global=(await c.query('SELECT EXISTS(SELECT 1 FROM p6_orders_probe.global_dirty WHERE laboratory_id=$1) AS hit',[lab])).rows[0].hit;
    const dirty=(await c.query('SELECT order_id FROM p6_orders_probe.dirty WHERE laboratory_id=$1',[lab])).rows;
    if(global||dirty.length>20)return {fallback:true,dirty:dirty.length};
    const overlay=[];
    for(const {order_id} of dirty){
      const updated=(await c.query(point,[...args,order_id])).rows[0];
      if(updated)overlay.push(noPosition(updated));
    }
    const values=[lab,JSON.stringify(overlay),dirty.map(x=>x.order_id)];
    const candidate=`WITH overlay AS (SELECT value AS raw,(value->>'submitted_at')::timestamptz AS submitted_at,
      (value->>'order_id')::uuid AS order_id FROM jsonb_array_elements($2::jsonb)),
      candidate AS (SELECT f.raw,f.submitted_at,f.order_id FROM p6_orders_probe.facts f
        WHERE f.laboratory_id=$1 AND NOT (f.order_id=ANY($3::uuid[]))
        UNION ALL SELECT raw,submitted_at,order_id FROM overlay)`;
    const started=performance.now();
    const top=(await c.query(`${candidate} SELECT raw FROM candidate ORDER BY submitted_at DESC,order_id LIMIT 50`,values)).rows.map(x=>x.raw);
    const pageMs=+(performance.now()-started).toFixed(2);
    const summary=(await c.query(`${candidate} SELECT raw->>'estado_general' AS state,count(*)::int AS n
      FROM candidate GROUP BY raw->>'estado_general'`,values)).rows;
    return {fallback:false,top,summary,dirty:dirty.length,pageMs};
  };
  const checkSql=async(c,label)=>{
    const expected=await canonical(c),read=await readSql(c);
    assert.equal(read.fallback,false,`${label}: respaldo inesperado`);
    compare(read.top,expected.slice(0,50),`${label}: top 50 SQL`);
    const counts=new Map();for(const row of expected)counts.set(row.estado_general,(counts.get(row.estado_general)??0)+1);
    assert.deepStrictEqual(new Map(read.summary.map(x=>[x.state,x.n])),counts,`${label}: resumen SQL`);
    return read;
  };
  const first=await selectProjection(setup);compare(first.rows,initial,'inicial');
  const firstSql=await checkSql(setup,'inicial');
  const ids=initial.slice(0,2).map(r=>r.order_id);
  assert.equal(ids.length,2);
  const old=await connect(),writerA=await connect(),writerB=await connect(),reader=await connect();
  await old.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  const oldExpected=await canonical(old);
  await writerA.query('BEGIN');await writerB.query('BEGIN');
  await writerA.query(`UPDATE order_admin SET revision=revision+1,priority=CASE WHEN priority='urgente' THEN 'alta' ELSE 'urgente' END
    WHERE laboratory_id=$1 AND order_id=$2`,[lab,ids[0]]);
  await writerB.query(`UPDATE order_admin SET revision=revision+1,priority=CASE WHEN priority='urgente' THEN 'alta' ELSE 'urgente' END
    WHERE laboratory_id=$1 AND order_id=$2`,[lab,ids[1]]);
  await writerB.query('COMMIT');
  await reader.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  const between=await selectProjection(reader);compare(between.rows,await canonical(reader),'commit B antes de A');
  assert.equal(between.dirty,1);
  const betweenSql=await checkSql(reader,'commit B antes de A');
  await reader.query('ROLLBACK');
  await writerA.query('COMMIT');
  compare((await selectProjection(old)).rows,oldExpected,'RR antigua después de ambos commits');
  await old.query('ROLLBACK');
  await reader.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  const after=await selectProjection(reader);compare(after.rows,await canonical(reader),'commits inversos');
  assert.equal(after.dirty,2);
  const afterSql=await checkSql(reader,'commits inversos');
  await reader.query('ROLLBACK');
  await old.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  await checkSql(old,'RR anterior a reconciliación');
  // Reconcilia marcas y hechos en una transacción; un RR anterior seguiría
  // viendo el hecho y la marca previos por MVCC.
  await setup.query('BEGIN');
  for(const id of ids){
    await setup.query(`INSERT INTO p6_orders_probe.facts(laboratory_id,order_id,submitted_at,raw)
      SELECT $1,x.order_id,x.submitted_at::timestamptz,to_jsonb(x)-'__order_position'
      FROM (${point}) x ON CONFLICT(laboratory_id,order_id) DO UPDATE SET
        submitted_at=EXCLUDED.submitted_at,raw=EXCLUDED.raw`,[...args,id]);
    await setup.query('DELETE FROM p6_orders_probe.dirty WHERE laboratory_id=$1 AND order_id=$2',[lab,id]);
  }
  await setup.query('COMMIT');
  const clean=await selectProjection(setup);compare(clean.rows,await canonical(setup),'después de reconciliar');
  assert.equal(clean.dirty,0);
  const cleanSql=await checkSql(setup,'después de reconciliar');
  const historic=await checkSql(old,'RR antiguo después de reconciliar');
  assert.equal(historic.dirty,2);
  await old.query('ROLLBACK');
  await writerA.query('BEGIN');
  await writerA.query(`UPDATE order_admin SET revision=revision+1,priority=CASE WHEN priority='urgente' THEN 'alta' ELSE 'urgente' END
    WHERE laboratory_id=$1 AND order_id=$2`,[lab,ids[0]]);
  await writerA.query('ROLLBACK');
  const rolledBack=await checkSql(setup,'rollback de negocio');
  assert.equal(rolledBack.dirty,0);
  assert.ok((await setup.query('SELECT count(*)::int AS n FROM sites WHERE laboratory_id=$1',[lab])).rows[0].n>0);
  await setup.query('BEGIN');
  const siteUpdate=await setup.query(`UPDATE sites SET revision=revision+1,display_name=display_name WHERE laboratory_id=$1
    AND id=(SELECT id FROM sites WHERE laboratory_id=$1 ORDER BY id LIMIT 1)`,[lab]);
  assert.equal(siteUpdate.rowCount,1);
  await setup.query('COMMIT');
  const shared=await selectProjection(setup);
  assert.equal(shared.fallback,true);
  assert.equal((await readSql(setup)).fallback,true);
  compare(shared.rows,await canonical(setup),'fallback por sede');
  console.log(JSON.stringify({initial_rows:initial.length,order_updates:2,dirty_after_inverse:after.dirty,
    old_rr_parity:true,intermediate_parity:true,after_inverse_parity:true,after_reconcile_parity:true,
    sql_top50_and_summary_parity:true,sql_page_ms:[firstSql.pageMs,betweenSql.pageMs,afterSql.pageMs,cleanSql.pageMs],
    rollback_parity:true,shared_fallback:true,scope:'prototipo descartable; cobertura parcial'}));
}finally{
  await Promise.allSettled(clients.map(async c=>{await c.query('ROLLBACK').catch(()=>{});await c.end();}));
}
