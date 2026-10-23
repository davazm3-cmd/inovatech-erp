// Resumen y página de Consumo bajo 20 lecturas concurrentes, sólo en clon anual.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {performance} from 'node:perf_hooks';
import pg from 'pg';
import {cargarConfig,ownerDb} from '../../../apps/api/src/config.js';
import {estadoMaterialesSql} from '../../../apps/api/src/dominio/inventarios.js';
import {isoText} from '../../../apps/api/src/comun.js';

const cfg=cargarConfig();
if(cfg.environment!=='desarrollo'||cfg.db.port!==55465||process.env.ERP_COMPOSE_PROJECT!=='inovatech-escala-20261009'
  || cfg.db.database!=='innovatech_erp_local_test_p6_consumption_concurrent')throw new Error('Se requiere copia p6_consumption_concurrent del arnés');
const source=await readFile(new URL('../../../apps/api/src/modulos/inventarios/operaciones.js',import.meta.url),'utf8');
const one=(re,label)=>{const m=[...source.matchAll(re)];if(m.length!==1)throw new Error(`Plantilla ${label}: ${m.length}`);return m[0][1];};
const unitTemplate=one(/const units = \(await c\.query\(`([\s\S]*?)`, \[config\.labId/g,'unidades');
const materialTemplate=one(/const calculo = workIds\.length \? \(await c\.query\(`([\s\S]*?)`, \[config\.labId/g,'materiales');
const lotsTemplate=one(/const lotes = workIds\.length \? \(await c\.query\(`([\s\S]*?)`, \[config\.labId/g,'lotes');
const render=(template,names,values)=>Function(...names,`return \`${template}\``)(...values);
const client=new pg.Client({...ownerDb(cfg),statement_timeout:120000});await client.connect();
const timed=async(fn)=>{const start=performance.now(),value=await fn();return {value,ms:+(performance.now()-start).toFixed(2)};};
try{
  const mark=(await client.query(`SELECT shobj_description(oid,'pg_database') AS mark FROM pg_database WHERE datname=current_database()`)).rows[0].mark;
  assert.equal(mark,'entorno-prueba');
  await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ');
  const lab=(await client.query('SELECT id FROM laboratory_context LIMIT 1')).rows[0].id;
  assert.equal((await client.query('SELECT public.health_material_valid($1) AS ok',[lab])).rows[0].ok,true);
  const unitSql=render(unitTemplate,['isoText','estadoMaterialesSql','proyeccionD20'],[isoText,estadoMaterialesSql,true]);
  const units=(await client.query(unitSql,[lab,'activas',30,null])).rows;
  const workIds=[...new Set(units.map(x=>x.work_id))];
  const method='promedio_ponderado';
  const materialSql=render(materialTemplate,['metodo'],[method]);
  const full=(await client.query(materialSql,[lab,workIds,method])).rows[0];
  assert.ok(units.length>0 && full.mats.length>0);
  const lotSql=render(lotsTemplate,[],[]);
  const canonicalLots=(await client.query(lotSql,[lab,workIds])).rows[0].n;
  const byWork=new Map();
  for(const m of full.mats){const {work_id,...item}=m;const group=byWork.get(work_id)??[];group.push(item);byWork.set(work_id,group);}
  const costByWork=new Map(full.costos.map(x=>[x.work_id,x.costo]));
  const expectedItems=units.map(u=>({...u,cost:costByWork.get(u.work_id)??'0.00',materials:byWork.get(u.work_id)??[]}));
  const contribution=await timed(()=>client.query(`SELECT ch.work_id,sum(ch.quantity*ch.unit_cost) AS total,
    sum(ch.quantity*ch.unit_cost) FILTER (WHERE ch.rework_id IS NOT NULL) AS rework,count(*)::int AS charges
    FROM inventory_material_charges($1,$3::text,NULL) ch WHERE ch.work_id=ANY($2::uuid[])
    GROUP BY ch.work_id`,[lab,workIds,method]));
  const monetary=new Map(contribution.value.rows.map(x=>[x.work_id,x]));
  await client.query('CREATE SCHEMA p6_consumption_probe');
  await client.query(`CREATE TABLE p6_consumption_probe.units(laboratory_id uuid NOT NULL,id uuid NOT NULL,
    work_id uuid NOT NULL,unit_number bigint NOT NULL,raw jsonb NOT NULL,PRIMARY KEY(laboratory_id,id))`);
  await client.query('CREATE INDEX units_page ON p6_consumption_probe.units(laboratory_id,unit_number)');
  await client.query(`CREATE TABLE p6_consumption_probe.work(laboratory_id uuid NOT NULL,id uuid NOT NULL,
    total numeric,rework numeric,charges integer NOT NULL,cost_text text,materials jsonb NOT NULL,
    PRIMARY KEY(laboratory_id,id))`);
  await client.query(`CREATE TABLE p6_consumption_probe.lots(laboratory_id uuid NOT NULL,work_id uuid NOT NULL,
    lot_id uuid NOT NULL,PRIMARY KEY(laboratory_id,work_id,lot_id))`);
  const unitBackfill=await timed(()=>client.query(`INSERT INTO p6_consumption_probe.units(laboratory_id,id,work_id,unit_number,raw)
    SELECT $1,pu.id,pu.work_id,pu.unit_number,x.value FROM jsonb_array_elements($2::jsonb) x
    JOIN production_units pu ON (pu.laboratory_id,pu.id)=($1,(x.value->>'id')::uuid)`,[lab,JSON.stringify(units)]));
  const workPayload=workIds.map(id=>({id,total:monetary.get(id)?.total??null,rework:monetary.get(id)?.rework??null,
    charges:monetary.get(id)?.charges??0,cost_text:costByWork.get(id)??null,materials:byWork.get(id)??[]}));
  const workBackfill=await timed(()=>client.query(`INSERT INTO p6_consumption_probe.work(laboratory_id,id,total,rework,charges,cost_text,materials)
    SELECT $1,(x->>'id')::uuid,(x->>'total')::numeric,(x->>'rework')::numeric,(x->>'charges')::integer,
      x->>'cost_text',x->'materials' FROM jsonb_array_elements($2::jsonb) x`,[lab,JSON.stringify(workPayload)]));
  await client.query(`INSERT INTO p6_consumption_probe.lots(laboratory_id,work_id,lot_id)
    SELECT DISTINCT $1::uuid,work_id,lot_id FROM inventory_consumptions_net
    WHERE laboratory_id=$1 AND quantity>0 AND lot_id IS NOT NULL AND work_id=ANY($2::uuid[])`,[lab,workIds]);
  const page=await timed(()=>client.query(`SELECT u.raw||jsonb_build_object('cost',coalesce(w.cost_text,'0.00'),'materials',w.materials) AS item
    FROM p6_consumption_probe.units u JOIN p6_consumption_probe.work w ON (w.laboratory_id,w.id)=(u.laboratory_id,u.work_id)
    WHERE u.laboratory_id=$1 ORDER BY u.unit_number LIMIT 50`,[lab]));
  assert.deepStrictEqual(page.value.rows.map(x=>x.item),expectedItems.slice(0,50));
  const summary=await timed(()=>client.query(`SELECT count(*)::int AS ups,
    count(*) FILTER (WHERE u.raw->>'status' IN ('en_flujo','lista'))::int AS ups_en_flujo,
    sum((u.raw->>'reworks')::int)::int AS retrabajos,
    count(*) FILTER (WHERE w.charges>0)::int AS ups_con_material,
    round(sum(w.total),2)::text AS costo_total,
    round(sum(w.total) FILTER (WHERE u.raw->>'status' IN ('en_flujo','lista')),2)::text AS costo_en_proceso,
    round(sum(w.rework),2)::text AS costo_retrabajo
    FROM p6_consumption_probe.units u JOIN p6_consumption_probe.work w
      ON (w.laboratory_id,w.id)=(u.laboratory_id,u.work_id) WHERE u.laboratory_id=$1`,[lab]));
  const got=summary.value.rows[0];
  assert.equal(got.ups,units.length);
  assert.equal(got.ups_en_flujo,units.filter(x=>['en_flujo','lista'].includes(x.status)).length);
  assert.equal(got.retrabajos,units.reduce((n,x)=>n+x.reworks,0));
  assert.equal(got.ups_con_material,full.kpi.ups_con_material);
  for(const [field,original] of [['costo_total',full.kpi.total],['costo_en_proceso',full.kpi.en_proceso],
    ['costo_retrabajo',full.kpi.retrabajo]])assert.equal(got[field],original,field);
  const stations=(await client.query(`SELECT s.ordinal,jsonb_build_object('code',s.code,'label',s.label,
    'costo',round(sum(w.total),2)::text) AS payload FROM p6_consumption_probe.units u
    JOIN p6_consumption_probe.work w ON (w.laboratory_id,w.id)=(u.laboratory_id,u.work_id)
    JOIN production_units pu ON (pu.laboratory_id,pu.id)=(u.laboratory_id,u.id)
    JOIN stations s ON (s.laboratory_id,s.id)=(pu.laboratory_id,pu.station_id)
    WHERE u.laboratory_id=$1 AND u.raw->>'status' IN ('en_flujo','lista') AND w.charges>0
    GROUP BY s.code,s.label,s.ordinal ORDER BY s.ordinal`,[lab])).rows.map(x=>x.payload);
  assert.deepStrictEqual(stations,full.estaciones);
  const distinctLots=(await client.query(`SELECT count(DISTINCT lot_id)::int AS n FROM p6_consumption_probe.lots
    WHERE laboratory_id=$1`,[lab])).rows[0].n;
  assert.equal(distinctLots,canonicalLots);
  const costMethodParity=[];
  for(const alternate of ['estandar','identificado_por_lote',null]){
    const alternateSql=render(materialTemplate,['metodo'],[alternate]);
    const alternateFull=(await client.query(alternateSql,[lab,workIds,alternate])).rows[0];
    const alternateByWork=new Map();
    for(const item of alternateFull.mats){
      const {work_id,...material}=item;
      const group=alternateByWork.get(work_id)??[];
      group.push(material);
      alternateByWork.set(work_id,group);
    }
    const alternateCosts=new Map(alternateFull.costos.map(x=>[x.work_id,x.costo]));
    const alternateContribution=alternate ? (await client.query(`SELECT ch.work_id,sum(ch.quantity*ch.unit_cost) AS total,
      sum(ch.quantity*ch.unit_cost) FILTER (WHERE ch.rework_id IS NOT NULL) AS rework,count(*)::int AS charges
      FROM inventory_material_charges($1,$3::text,NULL) ch WHERE ch.work_id=ANY($2::uuid[]) GROUP BY ch.work_id`,
    [lab,workIds,alternate])).rows : [];
    const contributionByWork=new Map(alternateContribution.map(x=>[x.work_id,x]));
    const alternatePayload=workIds.map(id=>({id,cost_text:alternateCosts.get(id)??null,materials:alternateByWork.get(id)??[],
      total:contributionByWork.get(id)?.total??null,rework:contributionByWork.get(id)?.rework??null,
      charges:contributionByWork.get(id)?.charges??0}));
    await client.query(`UPDATE p6_consumption_probe.work w SET cost_text=x.cost_text,materials=x.materials,
      total=x.total,rework=x.rework,charges=x.charges
      FROM (SELECT (v->>'id')::uuid AS id,v->>'cost_text' AS cost_text,v->'materials' AS materials,
        (v->>'total')::numeric AS total,(v->>'rework')::numeric AS rework,(v->>'charges')::int AS charges
        FROM jsonb_array_elements($2::jsonb) v) x WHERE w.laboratory_id=$1 AND w.id=x.id`,[lab,JSON.stringify(alternatePayload)]);
    const alternatePage=(await client.query(`SELECT u.raw||jsonb_build_object('cost',CASE WHEN $2::text IS NULL THEN NULL
        ELSE coalesce(w.cost_text,'0.00') END,'materials',w.materials) AS item
      FROM p6_consumption_probe.units u JOIN p6_consumption_probe.work w ON (w.laboratory_id,w.id)=(u.laboratory_id,u.work_id)
      WHERE u.laboratory_id=$1 ORDER BY u.unit_number LIMIT 50`,[lab,alternate])).rows.map(x=>x.item);
    const alternateExpected=units.slice(0,50).map(u=>({...u,cost:alternate ? alternateCosts.get(u.work_id)??'0.00' : null,
      materials:alternateByWork.get(u.work_id)??[]}));
    assert.deepStrictEqual(alternatePage,alternateExpected,`método ${alternate}`);
    const alternateKpi=(await client.query(`SELECT CASE WHEN $2::text IS NULL THEN NULL
      ELSE count(*) FILTER (WHERE w.charges>0)::int END AS ups_con_material,
      round(sum(w.total),2)::text AS costo_total,
      round(sum(w.total) FILTER (WHERE u.raw->>'status' IN ('en_flujo','lista')),2)::text AS costo_en_proceso,
      round(sum(w.rework),2)::text AS costo_retrabajo
      FROM p6_consumption_probe.units u JOIN p6_consumption_probe.work w
        ON (w.laboratory_id,w.id)=(u.laboratory_id,u.work_id) WHERE u.laboratory_id=$1`,[lab,alternate])).rows[0];
    if(alternate){
      assert.equal(alternateKpi.ups_con_material,alternateFull.kpi.ups_con_material);
      for(const [field,original] of [['costo_total',alternateFull.kpi.total],
        ['costo_en_proceso',alternateFull.kpi.en_proceso],['costo_retrabajo',alternateFull.kpi.retrabajo]])
        assert.equal(alternateKpi[field],original,`${alternate}:${field}`);
    }else{
      assert.equal(alternateKpi.ups_con_material,null);
      assert.equal(alternateKpi.costo_total,null);
      assert.equal(alternateKpi.costo_en_proceso,null);
      assert.equal(alternateKpi.costo_retrabajo,null);
    }
    const alternateStations=(await client.query(`SELECT s.ordinal,jsonb_build_object('code',s.code,'label',s.label,
      'costo',round(sum(w.total),2)::text) AS payload FROM p6_consumption_probe.units u
      JOIN p6_consumption_probe.work w ON (w.laboratory_id,w.id)=(u.laboratory_id,u.work_id)
      JOIN production_units pu ON (pu.laboratory_id,pu.id)=(u.laboratory_id,u.id)
      JOIN stations s ON (s.laboratory_id,s.id)=(pu.laboratory_id,pu.station_id)
      WHERE u.laboratory_id=$1 AND u.raw->>'status' IN ('en_flujo','lista') AND w.charges>0
      GROUP BY s.code,s.label,s.ordinal ORDER BY s.ordinal`,[lab])).rows.map(x=>x.payload);
    assert.deepStrictEqual(alternateStations,alternate ? alternateFull.estaciones : [],`estaciones ${alternate}`);
    costMethodParity.push(alternate??'sin_metodo');
  }
  await client.query(`UPDATE p6_consumption_probe.work w SET cost_text=x.cost_text,materials=x.materials,
    total=x.total,rework=x.rework,charges=x.charges
    FROM (SELECT (v->>'id')::uuid AS id,v->>'cost_text' AS cost_text,v->'materials' AS materials,
      (v->>'total')::numeric AS total,(v->>'rework')::numeric AS rework,(v->>'charges')::int AS charges
      FROM jsonb_array_elements($2::jsonb) v) x WHERE w.laboratory_id=$1 AND w.id=x.id`,[lab,JSON.stringify(workPayload)]);
  const bytes=(await client.query(`SELECT sum(pg_total_relation_size(c.oid))::bigint::text AS bytes FROM pg_class c
    WHERE c.relnamespace='p6_consumption_probe'::regnamespace AND c.relkind='r'`)).rows[0].bytes;
  await client.query('COMMIT');
  const pool=new pg.Pool({...ownerDb(cfg),max:20,connectionTimeoutMillis:30000,statement_timeout:120000});
  const rssBefore=process.memoryUsage().rss;
  const concurrentStart=performance.now();
  let readings;
  try{
    readings=await Promise.all(Array.from({length:20},async()=>{
      const c=await pool.connect(),start=performance.now();
      try{
        await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
        const rPage=await c.query(`SELECT u.raw||jsonb_build_object('cost',coalesce(w.cost_text,'0.00'),'materials',w.materials) AS item
            FROM p6_consumption_probe.units u JOIN p6_consumption_probe.work w ON (w.laboratory_id,w.id)=(u.laboratory_id,u.work_id)
            WHERE u.laboratory_id=$1 ORDER BY u.unit_number LIMIT 50`,[lab]);
        const rSummary=await c.query(`SELECT count(*)::int AS ups,count(*) FILTER (WHERE u.raw->>'status' IN ('en_flujo','lista'))::int AS ups_en_flujo,
            sum((u.raw->>'reworks')::int)::int AS retrabajos,count(*) FILTER (WHERE w.charges>0)::int AS ups_con_material,
            round(sum(w.total),2)::text AS costo_total,
            round(sum(w.total) FILTER (WHERE u.raw->>'status' IN ('en_flujo','lista')),2)::text AS costo_en_proceso,
            round(sum(w.rework),2)::text AS costo_retrabajo
            FROM p6_consumption_probe.units u JOIN p6_consumption_probe.work w
              ON (w.laboratory_id,w.id)=(u.laboratory_id,u.work_id) WHERE u.laboratory_id=$1`,[lab]);
        const rLots=await c.query('SELECT count(DISTINCT lot_id)::int AS n FROM p6_consumption_probe.lots WHERE laboratory_id=$1',[lab]);
        assert.deepStrictEqual(rPage.rows.map(x=>x.item),expectedItems.slice(0,50));
        assert.deepStrictEqual(rSummary.rows[0],got);
        assert.equal(rLots.rows[0].n,canonicalLots);
        await c.query('COMMIT');
        return +(performance.now()-start).toFixed(2);
      }catch(e){await c.query('ROLLBACK').catch(()=>{});throw e;}finally{c.release();}
    }));
  }finally{await pool.end();}
  const sorted=[...readings].sort((a,b)=>a-b);
  console.log(JSON.stringify({units:units.length,works:workIds.length,materials:full.mats.length,
    page_ms:page.ms,summary_ms:summary.ms,unit_backfill_ms:unitBackfill.ms,work_backfill_ms:workBackfill.ms,
    contribution_ms:contribution.ms,projection_bytes:bytes,lots:distinctLots,
    concurrent_20:{p95_ms:sorted[Math.ceil(sorted.length*.95)-1],max_ms:sorted.at(-1),wall_ms:+(performance.now()-concurrentStart).toFixed(2),
      rss_before:rssBefore,rss_after:process.memoryUsage().rss},
    parity:{first_page:true,kpis:true,stations:true,distinct_lots:true,cost_methods:['promedio_ponderado',...costMethodParity]},
    scope:'default window, static snapshot; no HTTP/auth/writes'}));
}finally{await client.query('ROLLBACK').catch(()=>{});await client.end();}
