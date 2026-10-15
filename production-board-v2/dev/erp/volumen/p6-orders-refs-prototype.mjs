// Corte por referencias a RAW inmutable; sólo clon anual descartable.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {cargarConfig,ownerDb} from '../../../apps/api/src/config.js';
import {ESTADO_GENERAL_SQL,UNIDADES_LATERAL,COBRO_LATERAL,POR_DECIDIR_SQL} from '../../../apps/api/src/dominio/ordenes.js';
import {estadoMaterialesSql} from '../../../apps/api/src/dominio/inventarios.js';
import {isoText} from '../../../apps/api/src/comun.js';
import {coincideOrden,contarOrdenes} from '../../../apps/api/src/dominio/filtros-ordenes.js';
import {estadoCobro} from '../../../apps/api/src/dominio/ordenes.js';

const cfg=cargarConfig();
if(cfg.environment!=='desarrollo'||cfg.db.port!==55465||process.env.ERP_COMPOSE_PROJECT!=='inovatech-escala-20261009'
  ||cfg.db.database!=='innovatech_erp_local_test_p6_orders_refs')throw new Error('Se requiere copia p6_orders_refs del arnés');
const source=await readFile(new URL('../../../apps/api/src/modulos/tablero-ordenes.js',import.meta.url),'utf8');
const one=(re,label)=>{const m=[...source.matchAll(re)];if(m.length!==1)throw new Error(`Plantilla ${label}: ${m.length}`);return m[0][1];};
const baseSource=one(/const baseSql = ([\s\S]*?);\nconst BASE_SQL/g,'baseSql');
const baseSql=Function('ESTADO_GENERAL_SQL','UNIDADES_LATERAL','COBRO_LATERAL','POR_DECIDIR_SQL','estadoMaterialesSql','isoText',
  `return ${baseSource}`)(ESTADO_GENERAL_SQL,UNIDADES_LATERAL,COBRO_LATERAL,POR_DECIDIR_SQL,estadoMaterialesSql,isoText);
const template=one(/const rows = \(await c\.query\(\{name:[\s\S]*?,text:`([\s\S]*?)`, values:/g,'Órdenes');
const fullSql=Function('baseSql','POR_DECIDIR_SQL','proyeccionD20',`return \`${template}\``)(baseSql,POR_DECIDIR_SQL,true);
const pointSql=fullSql.replace('WHERE a.laboratory_id=$1 AND (','WHERE a.laboratory_id=$1 AND a.order_id=$5 AND (')
  .replace('WHERE o.laboratory_id=$1 AND (','WHERE o.laboratory_id=$1 AND o.id=$5 AND (');
assert.equal((pointSql.match(/a\.order_id=\$5/g)??[]).length,1);
assert.equal((pointSql.match(/o\.id=\$5/g)??[]).length,1);
const clients=[];const connect=async()=>{const c=new pg.Client({...ownerDb(cfg),statement_timeout:120000});await c.connect();clients.push(c);return c;};
const normalized=s=>String(s??'').toLowerCase().normalize('NFD').replace(/\p{M}/gu,'');
const fields=r=>[r.folio,r.patient_reference,r.dentist_name,r.customer_name,r.works?.map(w=>w[2]).join(' ')].map(normalized);
const category=r=>({fija:'fija',removible:'removible',implanto:'implantologia'})[r.works?.[0]?.[7]]??'otros';
const publicRow=(r,today,economy)=>{
  const {order_amount,charge_id,charge_folio,charge_amount,balance,due_date,por_decidir:ignored,...rest}=r;
  return {...rest,works:rest.works.map(([work_id,position,name,category,catalog_item_id,quantity,unit,line_code])=>
    ({work_id,position,name,category,catalog_item_id,quantity,unit,line_code})),
    economy:economy?{visible:true,amount:order_amount,charge_id,charge_folio,charge_amount,balance,due_date,
      payment_status:estadoCobro(r,today)}:{visible:false}};
};
try{
  const c=await connect();
  assert.equal((await c.query("SELECT shobj_description(oid,'pg_database') AS mark FROM pg_database WHERE datname=current_database()"))
    .rows[0].mark,'entorno-prueba');
  const lab=(await c.query('SELECT id FROM laboratory_context LIMIT 1')).rows[0].id;
  assert.equal((await c.query('SELECT public.health_material_valid($1) AS valid',[lab])).rows[0].valid,true);
  const args=[lab,60,false,cfg.laboratoryTimezone];
  const canonical=async client=>(await client.query(fullSql,args)).rows.sort((a,b)=>BigInt(a.__order_position)<BigInt(b.__order_position)?-1:1)
    .map(({__order_position,...raw})=>raw);
  const started=performance.now();const expected=await canonical(c);const sourceMs=performance.now()-started;
  await c.query('BEGIN');
  await c.query('CREATE SCHEMA p6_orders_refs');
  await c.query(`CREATE TABLE p6_orders_refs.current(laboratory_id uuid NOT NULL,order_id uuid NOT NULL,
    version_id uuid NOT NULL,submitted_at timestamptz NOT NULL,raw jsonb NOT NULL,category text,search_fields text[],
    PRIMARY KEY(laboratory_id,order_id))`);
  await c.query('CREATE INDEX current_sort ON p6_orders_refs.current(laboratory_id,submitted_at DESC,order_id)');
  await c.query(`CREATE TABLE p6_orders_refs.versions(laboratory_id uuid NOT NULL,order_id uuid NOT NULL,
    version_id uuid NOT NULL,raw jsonb NOT NULL,PRIMARY KEY(laboratory_id,order_id,version_id))`);
  await c.query(`CREATE TABLE p6_orders_refs.refs(cut_id uuid NOT NULL,position bigint NOT NULL,order_id uuid NOT NULL,
    version_id uuid NOT NULL,PRIMARY KEY(cut_id,position))`);
  await c.query(`INSERT INTO p6_orders_refs.current(laboratory_id,order_id,version_id,submitted_at,raw)
    SELECT $1,x.order_id,gen_random_uuid(),x.submitted_at::timestamptz,to_jsonb(x)-'__order_position' FROM (${fullSql}) x`,args);
  await c.query(`INSERT INTO p6_orders_refs.versions SELECT laboratory_id,order_id,version_id,raw FROM p6_orders_refs.current`);
  for(let i=0;i<expected.length;i+=500){
    const batch=expected.slice(i,i+500).map(r=>({order_id:r.order_id,category:category(r),search_fields:fields(r)}));
    await c.query(`UPDATE p6_orders_refs.current f SET category=x.category,search_fields=x.search_fields
      FROM jsonb_to_recordset($2::jsonb) AS x(order_id uuid,category text,search_fields text[])
      WHERE f.laboratory_id=$1 AND f.order_id=x.order_id`,[lab,JSON.stringify(batch)]);
  }
  await c.query('COMMIT');
  const today=(await c.query('SELECT (transaction_timestamp() AT TIME ZONE $1)::date::text AS today',[cfg.laboratoryTimezone])).rows[0].today;
  const defaults={estado:'all',categoria:'all',prioridad:'all',cobranza:'all',solo_prioritarias:false,solo_hoy:false,q:''};
  const filterSql=`SELECT order_id,version_id FROM p6_orders_refs.current f WHERE laboratory_id=$1
    AND ($2::text='all' OR raw->>'estado_general'=$2)
    AND ($3::text='all' OR category=$3)
    AND ($4::text='all' OR raw->>'priority'=$4)
    AND ($5::uuid IS NULL OR (raw->>'dentist_id')::uuid=$5)
    AND ($6::text='all' OR CASE WHEN raw->>'charge_id' IS NULL THEN 'sin-cargo'
      WHEN (raw->>'balance')::numeric<=0 THEN 'pagado' WHEN raw->>'por_decidir'='true' THEN 'por-decidir'
      WHEN raw->>'due_date'<$7 THEN 'vencido' ELSE 'pendiente' END=$6)
    AND ($8::text IS NULL OR ($8='independiente' AND raw->>'customer_kind' IS DISTINCT FROM 'clinic')
      OR ($8<>'independiente' AND raw->>'customer_kind'='clinic' AND raw->>'customer_id'=$8))
    AND (NOT $9::boolean OR raw->>'priority'<>'normal')
    AND (NOT $10::boolean OR raw->>'submitted_day'=$7)
    AND ($11::text='' OR EXISTS(SELECT 1 FROM unnest(search_fields) AS s(v) WHERE strpos(s.v,$11)>0))
    ORDER BY submitted_at DESC,order_id`;
  const filter=async q=>{
    const opts={...defaults,...q};
    const args=[lab,opts.estado==='historial'?'entregada':opts.estado,opts.categoria,opts.prioridad,
      opts.dentista??null,opts.cobranza,today,opts.clinica??null,opts.solo_prioritarias,opts.solo_hoy,normalized(opts.q)];
    return (await c.query(filterSql,args)).rows;
  };
  const cases=[{}, {estado:'en-proceso'},{estado:'historial'},{categoria:'fija'},{prioridad:'urgente'},
    {dentista:expected.find(r=>r.dentist_id)?.dentist_id},{clinica:'independiente'},
    {clinica:expected.find(r=>r.customer_kind==='clinic')?.customer_id},{cobranza:'pendiente'},
    {cobranza:'por-decidir'},{solo_prioritarias:true},{solo_hoy:true},
    {q:'á'},{q:expected.find(r=>r.patient_reference)?.patient_reference?.slice(0,5)??'a'},
    {estado:'en-proceso',categoria:'fija',solo_prioritarias:true,q:'a'}];
  let filtered=0;
  for(const partial of cases){
    const q={...defaults,...partial};
    if(q.clinica===undefined&&partial.clinica===undefined)delete q.clinica;
    const actual=(await filter(q)).map(x=>x.order_id);
    const oracle=expected.map(r=>publicRow(r,today,true)).filter(r=>coincideOrden(r,q,today)).map(r=>r.order_id);
    assert.deepStrictEqual(actual,oracle,`filtro ${JSON.stringify(partial)}`);
    filtered++;
  }
  const counts=contarOrdenes(expected.map(r=>publicRow(r,today,true)));
  const countsSql=(await c.query(`SELECT raw->>'estado_general' AS state,count(*)::int AS n
    FROM p6_orders_refs.current WHERE laboratory_id=$1 GROUP BY raw->>'estado_general'`,[lab])).rows;
  assert.equal(counts.all,expected.length);
  for(const row of countsSql)assert.equal(counts[row.state],row.n);
  assert.equal(counts.historial,counts.entregada??0);
  const firstCut=randomUUID();
  const refsStarted=performance.now();
  await c.query(`INSERT INTO p6_orders_refs.refs(cut_id,position,order_id,version_id)
    SELECT $2,row_number() OVER(ORDER BY submitted_at DESC,order_id),order_id,version_id
    FROM p6_orders_refs.current WHERE laboratory_id=$1`,[lab,firstCut]);
  const refsMs=performance.now()-refsStarted;
  const page=async(client,cut,after=0)=>(await client.query(`SELECT v.raw FROM p6_orders_refs.refs r
    JOIN p6_orders_refs.versions v ON (v.laboratory_id,v.order_id,v.version_id)=($1,r.order_id,r.version_id)
    WHERE r.cut_id=$2 AND r.position>$3 ORDER BY r.position LIMIT 50`,[lab,cut,after])).rows.map(x=>x.raw);
  const pageStarted=performance.now();const first=await page(c,firstCut);const pageMs=performance.now()-pageStarted;
  assert.deepStrictEqual(first,expected.slice(0,50));
  const allPages=[];
  for(let after=0;after<expected.length;after+=50)allPages.push(...await page(c,firstCut,after));
  assert.deepStrictEqual(allPages,expected,'todas las páginas conservan orden y RAW');
  const changed=expected[0].order_id;
  await c.query('BEGIN');
  await c.query(`UPDATE order_admin SET revision=revision+1,priority=CASE WHEN priority='urgente' THEN 'alta' ELSE 'urgente' END
    WHERE laboratory_id=$1 AND order_id=$2`,[lab,changed]);
  await c.query('COMMIT');
  const {__order_position:ignored,...updated}=(await c.query(pointSql,[...args,changed])).rows[0];
  assert.ok(updated&&ignored);
  const version=randomUUID();
  await c.query('BEGIN');
  await c.query('INSERT INTO p6_orders_refs.versions VALUES($1,$2,$3,$4::jsonb)',[lab,changed,version,JSON.stringify(updated)]);
  await c.query(`UPDATE p6_orders_refs.current SET version_id=$3,raw=$4::jsonb WHERE laboratory_id=$1 AND order_id=$2`,
    [lab,changed,version,JSON.stringify(updated)]);
  await c.query('COMMIT');
  const secondCut=randomUUID();
  await c.query(`INSERT INTO p6_orders_refs.refs(cut_id,position,order_id,version_id)
    SELECT $2,row_number() OVER(ORDER BY submitted_at DESC,order_id),order_id,version_id
    FROM p6_orders_refs.current WHERE laboratory_id=$1`,[lab,secondCut]);
  assert.deepStrictEqual(await page(c,firstCut),expected.slice(0,50),'corte antiguo conserva RAW');
  const fresh=await canonical(c);
  assert.deepStrictEqual(await page(c,secondCut),fresh.slice(0,50),'corte nuevo observa actualización');
  const bytes=(await c.query(`SELECT pg_total_relation_size('p6_orders_refs.current')::bigint AS current,
    pg_total_relation_size('p6_orders_refs.versions')::bigint AS versions,
    pg_total_relation_size('p6_orders_refs.refs')::bigint AS refs`)).rows[0];
  console.log(JSON.stringify({rows:expected.length,canonical_source_ms:+sourceMs.toFixed(2),refs_insert_ms:+refsMs.toFixed(2),
    first_page_ms:+pageMs.toFixed(2),old_and_new_cut_parity:true,all_pages_parity:true,filters_parity:filtered,summary_parity:true,bytes,
    scope:'default window; refs only, no auth/meta'}));
}finally{await Promise.allSettled(clients.map(async c=>{await c.query('ROLLBACK').catch(()=>{});await c.end();}));}
