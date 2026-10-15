// Prototipo aislado: marcas pendientes y overlay RR por orden. Nunca usar fuera de entorno-prueba.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import pg from 'pg';
import {cargarConfig,ownerDb} from '../../../apps/api/src/config.js';
import {ESTADO_GENERAL_SQL,UNIDADES_LATERAL,COBRO_LATERAL,POR_DECIDIR_SQL} from '../../../apps/api/src/dominio/ordenes.js';
import {estadoMaterialesSql} from '../../../apps/api/src/dominio/inventarios.js';
import {isoText} from '../../../apps/api/src/comun.js';

const cfg=cargarConfig();
if(cfg.environment!=='desarrollo'||cfg.db.port!==55465||process.env.ERP_COMPOSE_PROJECT!=='inovatech-escala-20261009'
  ||cfg.db.database!=='innovatech_erp_local_test_p6_orders_overlay')throw new Error('Solo clon p6_orders_overlay');
const source=await readFile(new URL('../../../apps/api/src/modulos/tablero-ordenes.js',import.meta.url),'utf8');
const one=(re,label)=>{const m=[...source.matchAll(re)];if(m.length!==1)throw new Error(`${label}: ${m.length}`);return m[0][1];};
const baseSource=one(/const baseSql = ([\s\S]*?);\nconst BASE_SQL/g,'baseSql');
const baseSql=Function('ESTADO_GENERAL_SQL','UNIDADES_LATERAL','COBRO_LATERAL','POR_DECIDIR_SQL','estadoMaterialesSql','isoText',
  `return ${baseSource}`)(ESTADO_GENERAL_SQL,UNIDADES_LATERAL,COBRO_LATERAL,POR_DECIDIR_SQL,estadoMaterialesSql,isoText);
const template=one(/const rows = \(await c\.query\(\{name:[\s\S]*?,text:`([\s\S]*?)`, values:/g,'Órdenes');
const fullSql=Function('baseSql','POR_DECIDIR_SQL','proyeccionD20',`return \`${template}\``)(baseSql,POR_DECIDIR_SQL,true);
const pointSql=fullSql.replace('WHERE a.laboratory_id=$1 AND (','WHERE a.laboratory_id=$1 AND a.order_id=$5 AND (')
  .replace('WHERE o.laboratory_id=$1 AND (','WHERE o.laboratory_id=$1 AND o.id=$5 AND (');
assert.equal((pointSql.match(/a\.order_id=\$5/g)??[]).length,1);
assert.equal((pointSql.match(/o\.id=\$5/g)??[]).length,1);
const clients=[];
const connect=async()=>{const c=new pg.Client({...ownerDb(cfg),statement_timeout:120000});await c.connect();clients.push(c);return c;};
const percentile=(xs,p)=>{const s=xs.toSorted((a,b)=>a-b);return +(s[Math.ceil(s.length*p)-1]??0).toFixed(2);};
try{
  const c=await connect();
  assert.equal((await c.query("SELECT shobj_description(oid,'pg_database') AS mark FROM pg_database WHERE datname=current_database()"))
    .rows[0].mark,'entorno-prueba');
  const lab=(await c.query('SELECT id FROM laboratory_context LIMIT 1')).rows[0].id;
  const args=[lab,60,true,cfg.laboratoryTimezone];
  const canonical=async client=>(await client.query(fullSql,args)).rows
    .sort((a,b)=>BigInt(a.__order_position)<BigInt(b.__order_position)?-1:1)
    .map(({__order_position,...raw})=>raw);
  const initial=await canonical(c);
  assert.equal((await c.query('SELECT public.unit_change_valid() AS valid')).rows[0].valid,true);
  await c.query('BEGIN');
  await c.query('CREATE SCHEMA p6_orders_overlay');
  await c.query(`CREATE TABLE p6_orders_overlay.current(laboratory_id uuid NOT NULL,order_id uuid NOT NULL,
    submitted_at timestamptz NOT NULL,raw jsonb NOT NULL,PRIMARY KEY(laboratory_id,order_id))`);
  await c.query('CREATE INDEX current_sort ON p6_orders_overlay.current(laboratory_id,submitted_at DESC,order_id)');
  await c.query(`CREATE TABLE p6_orders_overlay.pending(laboratory_id uuid NOT NULL,order_id uuid NOT NULL,
    scope text NOT NULL,PRIMARY KEY(laboratory_id,order_id))`);
  await c.query(`INSERT INTO p6_orders_overlay.current
    SELECT $1,x.order_id,x.submitted_at::timestamptz,to_jsonb(x)-'__order_position' FROM (${fullSql}) x`,args);
  await c.query(`CREATE FUNCTION p6_orders_overlay.mark() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
    SET search_path=pg_catalog,pg_temp AS $body$
    DECLARE v jsonb; lab uuid; affected uuid; kind text;
    BEGIN
      FOR v IN SELECT value FROM jsonb_array_elements(CASE TG_OP WHEN 'INSERT' THEN jsonb_build_array(to_jsonb(NEW))
        WHEN 'DELETE' THEN jsonb_build_array(to_jsonb(OLD)) ELSE jsonb_build_array(to_jsonb(OLD),to_jsonb(NEW)) END) LOOP
        lab:=(v->>'laboratory_id')::uuid; kind:=TG_ARGV[0]; affected:=NULL;
        IF kind='order' THEN affected:=(v->>TG_ARGV[1])::uuid;
        ELSIF kind='work' THEN
          IF TG_TABLE_NAME='works' THEN affected:=(v->>'order_id')::uuid;
          ELSE SELECT w.order_id INTO affected FROM public.works w WHERE w.laboratory_id=lab AND w.id=(v->>TG_ARGV[1])::uuid; END IF;
        ELSIF kind='unit' THEN
          IF TG_TABLE_NAME='production_units' THEN affected:=(v->>'order_id')::uuid;
          ELSE SELECT u.order_id INTO affected FROM public.production_units u WHERE u.laboratory_id=lab AND u.id=(v->>TG_ARGV[1])::uuid; END IF;
        END IF;
        IF affected IS NULL THEN kind:='global';affected:='00000000-0000-0000-0000-000000000000'::uuid;
        ELSE kind:='order';END IF;
        INSERT INTO p6_orders_overlay.pending VALUES(lab,affected,kind) ON CONFLICT DO NOTHING;
      END LOOP;RETURN NULL;
    END $body$`);
  for(const [table,scope,field] of [['order_admin','order','order_id'],['works','work','id'],
    ['production_units','unit','id'],['order_terminations','order','order_id'],['catalog_item_routing','global','-']]){
    await c.query(`CREATE TRIGGER p6_order_mark AFTER INSERT OR UPDATE OR DELETE ON public.${table}
      FOR EACH ROW EXECUTE FUNCTION p6_orders_overlay.mark('${scope}','${field}')`);
    await c.query(`ALTER TABLE public.${table} ENABLE ALWAYS TRIGGER p6_order_mark`);
  }
  await c.query('REVOKE ALL ON SCHEMA p6_orders_overlay FROM PUBLIC,innovatech_api');
  await c.query('REVOKE ALL ON ALL TABLES IN SCHEMA p6_orders_overlay FROM PUBLIC,innovatech_api');
  await c.query('REVOKE ALL ON ALL FUNCTIONS IN SCHEMA p6_orders_overlay FROM PUBLIC,innovatech_api');
  await c.query('COMMIT');
  assert.equal((await c.query('SELECT public.unit_change_valid() AS valid')).rows[0].valid,true,
    'triggers propios en fuentes 101 coexisten con certificado 101');
  const viewFingerprint=async(client=c)=>(await client.query(`SELECT md5(c.oid::text||':'||coalesce(c.reloptions::text,'')||':'||c.xmin::text||':'||
      r.xmin::text||':'||pg_get_viewdef(c.oid,true)) AS fp
    FROM pg_class c JOIN pg_rewrite r ON r.ev_class=c.oid AND r.rulename='_RETURN'
    WHERE c.oid='public.inventory_pending_demand'::regclass AND c.relkind='v'`)).rows[0]?.fp;
  const originalView=await viewFingerprint();assert.ok(originalView);
  await c.query('BEGIN');
  await c.query('ALTER VIEW public.inventory_pending_demand SET (security_barrier=true)');
  assert.notEqual(await viewFingerprint(),originalView,'DDL de VIEW invalida fingerprint');
  await c.query('ROLLBACK');
  assert.equal(await viewFingerprint(),originalView);
  const overlay=async client=>{
    if(!(await client.query('SELECT public.unit_change_valid() AS valid')).rows[0].valid)return {fallback:'101'};
    if(await viewFingerprint(client)!==originalView)return {fallback:'view'};
    const marks=(await client.query(`SELECT order_id,scope FROM p6_orders_overlay.pending
      WHERE laboratory_id=$1 ORDER BY order_id LIMIT 21`,[lab])).rows;
    if(marks.some(x=>x.scope==='global'))return {fallback:'global'};
    if(marks.length>20)return {fallback:'excess'};
    const patches=[];
    for(const mark of marks){
      const row=(await client.query(pointSql,[...args,mark.order_id])).rows[0];
      if(row){const {__order_position,...raw}=row;patches.push({order_id:mark.order_id,raw,submitted_at:raw.submitted_at});}
      else patches.push({order_id:mark.order_id,raw:null,submitted_at:null});
    }
    const merged=`WITH patch AS (SELECT * FROM jsonb_to_recordset($2::jsonb)
        AS x(order_id uuid,raw jsonb,submitted_at timestamptz)),
      rows AS (SELECT c.order_id,c.raw,c.submitted_at FROM p6_orders_overlay.current c
        WHERE c.laboratory_id=$1 AND NOT EXISTS(SELECT 1 FROM patch p WHERE p.order_id=c.order_id)
        UNION ALL SELECT order_id,raw,submitted_at FROM patch WHERE raw IS NOT NULL)
      SELECT raw FROM rows ORDER BY submitted_at DESC,order_id LIMIT 50`;
    const page=(await client.query(merged,[lab,JSON.stringify(patches)])).rows.map(x=>x.raw);
    const counts=(await client.query(`WITH patch AS (SELECT * FROM jsonb_to_recordset($2::jsonb) AS x(order_id uuid,raw jsonb)),
      rows AS (SELECT c.raw FROM p6_orders_overlay.current c WHERE c.laboratory_id=$1
        AND NOT EXISTS(SELECT 1 FROM patch p WHERE p.order_id=c.order_id)
        UNION ALL SELECT raw FROM patch WHERE raw IS NOT NULL)
      SELECT raw->>'estado_general' AS state,count(*)::int AS n FROM rows GROUP BY 1`,[lab,JSON.stringify(patches)])).rows;
    return {page,counts,dirty:marks.length};
  };
  const countOf=rows=>Object.entries(Object.groupBy(rows,r=>r.estado_general)).map(([state,items])=>({state,n:items.length}))
    .sort((a,b)=>a.state.localeCompare(b.state));
  const assertOverlay=async client=>{
    const projected=await overlay(client);assert.ok(!projected.fallback,JSON.stringify(projected));
    const truth=await canonical(client);
    assert.deepStrictEqual(projected.page,truth.slice(0,50));
    assert.deepStrictEqual(projected.counts.toSorted((a,b)=>a.state.localeCompare(b.state)),countOf(truth));
    return projected;
  };
  await assertOverlay(c);
  const changed=initial.find(r=>r.cancelled_at===null&&r.delivered_at===null)?.order_id;assert.ok(changed);
  const oldRr=await connect();await oldRr.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  await assertOverlay(oldRr);
  const beforeWal=(await c.query('SELECT pg_current_wal_lsn() AS lsn')).rows[0].lsn;
  await c.query(`UPDATE public.order_admin SET revision=revision+1,
    priority=CASE WHEN priority='urgente' THEN 'alta' ELSE 'urgente' END
    WHERE laboratory_id=$1 AND order_id=$2`,[lab,changed]);
  const afterWal=(await c.query('SELECT pg_current_wal_lsn() AS lsn')).rows[0].lsn;
  const overlayStart=performance.now();const dirty=await assertOverlay(c);const overlayMs=performance.now()-overlayStart;
  assert.equal(dirty.dirty,1);
  const prior=await assertOverlay(oldRr);assert.equal(prior.dirty,0);await oldRr.query('COMMIT');
  const beforeReconcile=await connect();await beforeReconcile.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  await assertOverlay(beforeReconcile);
  const replacement=(await c.query(pointSql,[...args,changed])).rows[0];
  const {__order_position,...fresh}=replacement;
  await c.query('BEGIN');
  await c.query(`INSERT INTO p6_orders_overlay.current VALUES($1,$2,$3,$4::jsonb)
    ON CONFLICT(laboratory_id,order_id) DO UPDATE SET submitted_at=excluded.submitted_at,raw=excluded.raw`,
    [lab,changed,fresh.submitted_at,JSON.stringify(fresh)]);
  await c.query('DELETE FROM p6_orders_overlay.pending WHERE laboratory_id=$1 AND order_id=$2',[lab,changed]);
  await c.query('COMMIT');
  assert.equal((await assertOverlay(c)).dirty,0);
  assert.equal((await assertOverlay(beforeReconcile)).dirty,1);await beforeReconcile.query('COMMIT');
  // 20 lectores simultáneos del mismo cambio pendiente; mide el costo de overlay sin materializar 4k JSON en Node.
  await c.query(`UPDATE public.order_admin SET revision=revision+1,
    priority=CASE WHEN priority='urgente' THEN 'alta' ELSE 'urgente' END
    WHERE laboratory_id=$1 AND order_id=$2`,[lab,changed]);
  const readers=await Promise.all(Array.from({length:20},()=>connect()));
  const rssBefore=process.memoryUsage().rss;
  const timings=await Promise.all(readers.map(async reader=>{const started=performance.now();
    const result=await overlay(reader);assert.ok(!result.fallback&&result.dirty===1);return performance.now()-started;}));
  await assertOverlay(c);
  const rssAfter=process.memoryUsage().rss;
  const work=(await c.query(`SELECT w.id,w.order_id FROM public.works w
    JOIN p6_orders_overlay.current x ON (x.laboratory_id,x.order_id)=(w.laboratory_id,w.order_id)
    WHERE w.laboratory_id=$1 AND NOT EXISTS(SELECT 1 FROM public.production_units u
      WHERE u.laboratory_id=w.laboratory_id AND u.work_id=w.id) LIMIT 1`,[lab])).rows[0];
  assert.ok(work,'trabajo sin UP');
  await c.query('BEGIN');
  await c.query(`INSERT INTO public.work_versions(laboratory_id,work_id,work_revision,catalog_item_id,
    catalog_item_version,description,quantity,unit,instructions,details_schema_version,details)
    SELECT v.laboratory_id,v.work_id,v.work_revision+1,v.catalog_item_id,v.catalog_item_version,
      v.description,v.quantity,v.unit,v.instructions,v.details_schema_version,v.details
    FROM public.work_versions v JOIN public.works w ON (w.laboratory_id,w.id,w.work_revision)=
      (v.laboratory_id,v.work_id,v.work_revision) WHERE w.laboratory_id=$1 AND w.id=$2`,[lab,work.id]);
  await c.query('UPDATE public.works SET work_revision=work_revision+1 WHERE laboratory_id=$1 AND id=$2',[lab,work.id]);
  await c.query('COMMIT');
  assert.ok((await c.query('SELECT 1 FROM p6_orders_overlay.pending WHERE laboratory_id=$1 AND order_id=$2',[lab,work.order_id])).rowCount);
  const unit=(await c.query(`SELECT u.id,u.order_id FROM public.production_units u
    WHERE u.laboratory_id=$1 AND u.status<>'entregada' LIMIT 1`,[lab])).rows[0];assert.ok(unit);
  await c.query('UPDATE public.production_units SET revision=revision+1 WHERE laboratory_id=$1 AND id=$2',[lab,unit.id]);
  assert.ok((await c.query('SELECT 1 FROM p6_orders_overlay.pending WHERE laboratory_id=$1 AND order_id=$2',[lab,unit.order_id])).rowCount);
  await c.query(`UPDATE public.catalog_item_routing SET revision=revision+1 WHERE laboratory_id=$1 AND catalog_item_id=(
    SELECT catalog_item_id FROM public.catalog_item_routing WHERE laboratory_id=$1 ORDER BY catalog_item_id LIMIT 1)`,[lab]);
  assert.equal((await overlay(c)).fallback,'global');
  await c.query('DELETE FROM p6_orders_overlay.pending');
  await c.query(`INSERT INTO p6_orders_overlay.pending SELECT $1,x.order_id,'order'
    FROM p6_orders_overlay.current x WHERE x.laboratory_id=$1 ORDER BY x.order_id LIMIT 21`,[lab]);
  assert.equal((await overlay(c)).fallback,'excess');
  const walBytes=(await c.query('SELECT pg_wal_lsn_diff($2,$1)::bigint AS bytes',[beforeWal,afterWal])).rows[0].bytes;
  console.log(JSON.stringify({initial_rows:initial.length,unit_change_valid_after_own_triggers:true,
    view_fingerprint_ddl_detected:true,overlay_order_ms:+overlayMs.toFixed(2),overlay_dirty:dirty.dirty,
    old_rr_and_reconcile_parity:true,actors:20,concurrent_p95_ms:percentile(timings,0.95),
    rss_delta_bytes:rssAfter-rssBefore,order_admin_wal_bytes:walBytes,
    work_without_up_mark:true,unit_mark:true,global_fallback:true,excess_fallback:true,
    scope:'subset triggers experimental; no auth/HTTP; gate OFF'}));
}finally{await Promise.allSettled(clients.map(async x=>{await x.query('ROLLBACK').catch(()=>{});await x.end();}));}
