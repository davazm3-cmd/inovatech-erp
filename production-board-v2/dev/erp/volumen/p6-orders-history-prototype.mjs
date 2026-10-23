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
import {owner,sesion,nuevaApp,cliente,capturarOrden,aprobarOrden} from '../../../apps/api/test-erp/helpers.js';
import {clinicaNueva,cargoDe,pagar,cancelar,seCobra} from '../../../apps/api/test-erp/vencidos-comun.js';

const cfg=cargarConfig();
if(cfg.environment!=='desarrollo'||cfg.db.port!==55465||process.env.ERP_COMPOSE_PROJECT!=='inovatech-escala-20261009'
  ||cfg.db.database!=='innovatech_erp_local_test_p6_orders_history')throw new Error('Se requiere copia p6_orders_history del arnés');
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
let app;
try{
  const c=await connect();
  assert.equal((await c.query("SELECT shobj_description(oid,'pg_database') AS mark FROM pg_database WHERE datname=current_database()"))
    .rows[0].mark,'entorno-prueba');
  const lab=(await c.query('SELECT id FROM laboratory_context LIMIT 1')).rows[0].id;
  assert.equal((await c.query('SELECT public.health_material_valid($1) AS valid',[lab])).rows[0].valid,true);
  app=await nuevaApp();
  const http=cliente(app);
  const sessions=Object.fromEntries(await Promise.all(['admin','finanzas','recepcion','coordinador']
    .map(async user=>[user,await sesion(user)])));
  const clinic=await clinicaNueva(http,sessions.recepcion,{etiqueta:'P6-REF-HISTORY'});
  const fixture=await capturarOrden(http,sessions.recepcion,{customerCode:clinic.code,
    patient:'Paciente P6 histórico · SINTÉTICO'});
  await aprobarOrden(http,sessions.coordinador,fixture.orderId,{incorporar:false});
  const charge=await cargoDe(fixture.orderId);
  assert.ok(charge,'cargo de orden aprobada');
  await pagar(http,sessions.finanzas,clinic.id,charge.id,'100.00');
  await cancelar(http,sessions.admin,fixture.orderId,'P6 cancelación histórica · SINTÉTICO');
  const fixtureOwner=await owner.connect();
  try{
    await fixtureOwner.query('BEGIN');
    await fixtureOwner.query('SET LOCAL session_replication_role = replica');
    const moved=await fixtureOwner.query("UPDATE order_admin SET cancelled_at=clock_timestamp()-interval '90 days' WHERE laboratory_id=$1 AND order_id=$2 AND cancelled_at IS NOT NULL",
      [lab,fixture.orderId]);
    assert.equal(moved.rowCount,1);
    await fixtureOwner.query('COMMIT');
  }catch(error){await fixtureOwner.query('ROLLBACK');throw error;}finally{fixtureOwner.release();}
  const fixtureState=(await c.query(`SELECT (SELECT count(*)::int FROM production_units WHERE laboratory_id=$1 AND order_id=$2) AS units,
    (SELECT ch.amount-coalesce(sum(pa.amount),0)-coalesce((SELECT sum(cc.amount) FROM charge_credits cc WHERE cc.laboratory_id=ch.laboratory_id AND cc.charge_id=ch.id),0)
      FROM charges ch LEFT JOIN payment_applications pa ON (pa.laboratory_id,pa.charge_id)=(ch.laboratory_id,ch.id)
      WHERE ch.laboratory_id=$1 AND ch.id=$3 GROUP BY ch.laboratory_id,ch.id) AS balance`,[lab,fixture.orderId,charge.id])).rows[0];
  assert.equal(fixtureState.units,0,'orden histórica sin UP');
  assert.ok(Number(fixtureState.balance)>0,'cargo pendiente real');
  const args=[lab,60,true,cfg.laboratoryTimezone];
  const canonical=async(client,porDecidir=true)=>(await client.query(fullSql,[lab,60,porDecidir,cfg.laboratoryTimezone])).rows
    .sort((a,b)=>BigInt(a.__order_position)<BigInt(b.__order_position)?-1:1)
    .map(({__order_position,...raw})=>raw);
  const started=performance.now();const expected=await canonical(c);const sourceMs=performance.now()-started;
  const defaultExpected=await canonical(c,false);
  assert.ok(expected.some(r=>r.order_id===fixture.orderId&&r.por_decidir),'la fuente excepcional incluye fixture');
  assert.ok(!defaultExpected.some(r=>r.order_id===fixture.orderId),'la fuente normal excluye fixture');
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
  await c.query(`CREATE TABLE p6_orders_refs.economy_changes(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    laboratory_id uuid NOT NULL,order_id uuid,transaction_id xid8 NOT NULL,scope text NOT NULL,source text NOT NULL)`);
  await c.query(`CREATE FUNCTION p6_orders_refs.raw_for_order(uuid,integer,boolean,text,uuid)
    RETURNS jsonb LANGUAGE sql STABLE SET search_path=pg_catalog,public,pg_temp AS $body$
    SELECT to_jsonb(x)-'__order_position' FROM (${pointSql.trim().replace(/;$/,'')}) x LIMIT 1
    $body$`);
  await c.query(`CREATE FUNCTION p6_orders_refs.refresh_on_economy() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $body$
    DECLARE lab uuid; old_charge uuid; new_charge uuid; old_order uuid; new_order uuid;
      affected uuid; next_raw jsonb; next_version uuid;
    BEGIN
      lab:=CASE WHEN TG_OP='DELETE' THEN OLD.laboratory_id ELSE NEW.laboratory_id END;
      IF TG_TABLE_NAME='charges' THEN
        IF TG_OP<>'INSERT' THEN old_order:=OLD.order_id; END IF;
        IF TG_OP<>'DELETE' THEN new_order:=NEW.order_id; END IF;
      ELSE
        IF TG_TABLE_NAME='collection_decision_reversals' THEN
          IF TG_OP<>'INSERT' THEN
            SELECT d.charge_id INTO old_charge FROM public.collection_decisions d
              WHERE d.laboratory_id=lab AND d.id=OLD.decision_id;
          END IF;
          IF TG_OP<>'DELETE' THEN
            SELECT d.charge_id INTO new_charge FROM public.collection_decisions d
              WHERE d.laboratory_id=lab AND d.id=NEW.decision_id;
          END IF;
        ELSE
          IF TG_OP<>'INSERT' THEN old_charge:=OLD.charge_id; END IF;
          IF TG_OP<>'DELETE' THEN new_charge:=NEW.charge_id; END IF;
        END IF;
        IF old_charge IS NOT NULL THEN
          SELECT ch.order_id INTO old_order FROM public.charges ch WHERE ch.laboratory_id=lab AND ch.id=old_charge;
        END IF;
        IF new_charge IS NOT NULL THEN
          SELECT ch.order_id INTO new_order FROM public.charges ch WHERE ch.laboratory_id=lab AND ch.id=new_charge;
        END IF;
      END IF;
      IF old_order IS NULL AND new_order IS NULL THEN
        INSERT INTO p6_orders_refs.economy_changes(laboratory_id,order_id,transaction_id,scope,source)
          VALUES(lab,NULL,pg_current_xact_id(),'global',TG_TABLE_NAME);
      ELSE
        FOR affected IN SELECT DISTINCT x FROM unnest(ARRAY[old_order,new_order]) x WHERE x IS NOT NULL LOOP
          INSERT INTO p6_orders_refs.economy_changes(laboratory_id,order_id,transaction_id,scope,source)
            VALUES(lab,affected,pg_current_xact_id(),'order',TG_TABLE_NAME);
          next_raw:=p6_orders_refs.raw_for_order(lab,60,true,'${cfg.laboratoryTimezone.replaceAll("'","''")}',affected);
          DELETE FROM p6_orders_refs.current WHERE laboratory_id=lab AND order_id=affected;
          IF next_raw IS NOT NULL THEN
            next_version:=gen_random_uuid();
            INSERT INTO p6_orders_refs.versions(laboratory_id,order_id,version_id,raw)
              VALUES(lab,affected,next_version,next_raw);
            INSERT INTO p6_orders_refs.current(laboratory_id,order_id,version_id,submitted_at,raw)
              VALUES(lab,affected,next_version,(next_raw->>'submitted_at')::timestamptz,next_raw);
          END IF;
        END LOOP;
      END IF;
      IF TG_OP='DELETE' THEN RETURN OLD; END IF;
      RETURN NEW;
    END $body$`);
  for(const table of ['charges','payment_applications','charge_credits','collection_decisions','collection_decision_reversals']){
    await c.query(`CREATE CONSTRAINT TRIGGER p6_refresh_economy AFTER INSERT OR UPDATE OR DELETE ON public.${table}
      DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION p6_orders_refs.refresh_on_economy()`);
    await c.query(`ALTER TABLE public.${table} ENABLE ALWAYS TRIGGER p6_refresh_economy`);
  }
  await c.query(`REVOKE ALL ON SCHEMA p6_orders_refs FROM PUBLIC,innovatech_api`);
  await c.query(`REVOKE ALL ON ALL TABLES IN SCHEMA p6_orders_refs FROM PUBLIC,innovatech_api`);
  await c.query(`REVOKE ALL ON ALL FUNCTIONS IN SCHEMA p6_orders_refs FROM PUBLIC,innovatech_api`);
  await c.query(`CREATE TABLE p6_orders_refs.certification(fingerprint text NOT NULL,instance_started timestamptz NOT NULL)`);
  const coverage=async()=>{
    const row=(await c.query(`SELECT count(*) FILTER(WHERE t.tgname='p6_refresh_economy')::int AS triggers,
      bool_and(t.tgenabled='A' AND t.tgdeferrable AND t.tginitdeferred
        AND t.tgfoid='p6_orders_refs.refresh_on_economy()'::regprocedure)
        FILTER(WHERE t.tgname='p6_refresh_economy') AS triggers_valid,
      md5(string_agg(t.tgrelid::regclass::text||':'||t.tgenabled::text||':'||t.xmin::text||':'||pg_get_triggerdef(t.oid)
        ||':'||p.xmin::text||':'||pg_get_functiondef(t.tgfoid),','
        ORDER BY t.tgrelid::regclass::text)
        ||pg_get_functiondef('p6_orders_refs.refresh_on_economy()'::regprocedure)
        ||pg_get_functiondef('p6_orders_refs.raw_for_order(uuid,integer,boolean,text,uuid)'::regprocedure)
        ||(SELECT x.xmin::text FROM pg_proc x WHERE x.oid='p6_orders_refs.raw_for_order(uuid,integer,boolean,text,uuid)'::regprocedure)) AS fingerprint
      FROM pg_trigger t JOIN pg_proc p ON p.oid=t.tgfoid WHERE NOT t.tgisinternal
        AND t.tgrelid=ANY(ARRAY['public.charges'::regclass,'public.payment_applications'::regclass,
          'public.charge_credits'::regclass,'public.collection_decisions'::regclass,
          'public.collection_decision_reversals'::regclass])`)).rows[0];
    const acls=(await c.query(`SELECT bool_and(NOT has_table_privilege('innovatech_api',x.table_oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE')) AS closed
      FROM (VALUES ('p6_orders_refs.current'::regclass),('p6_orders_refs.versions'::regclass),
        ('p6_orders_refs.refs'::regclass),('p6_orders_refs.economy_changes'::regclass),
        ('p6_orders_refs.certification'::regclass)) x(table_oid)`)).rows[0].closed;
    const state=(await c.query('SELECT fingerprint,instance_started=pg_postmaster_start_time() AS same_instance FROM p6_orders_refs.certification')).rows[0];
    return row.triggers===5&&row.triggers_valid&&row.fingerprint===state.fingerprint&&state.same_instance&&acls;
  };
  const initialFingerprint=(await c.query(`SELECT md5(string_agg(t.tgrelid::regclass::text||':'||t.tgenabled::text||':'||t.xmin::text||':'||pg_get_triggerdef(t.oid)
      ||':'||p.xmin::text||':'||pg_get_functiondef(t.tgfoid),','
      ORDER BY t.tgrelid::regclass::text)
      ||pg_get_functiondef('p6_orders_refs.refresh_on_economy()'::regprocedure)
      ||pg_get_functiondef('p6_orders_refs.raw_for_order(uuid,integer,boolean,text,uuid)'::regprocedure)
      ||(SELECT x.xmin::text FROM pg_proc x WHERE x.oid='p6_orders_refs.raw_for_order(uuid,integer,boolean,text,uuid)'::regprocedure)) AS fingerprint
    FROM pg_trigger t JOIN pg_proc p ON p.oid=t.tgfoid WHERE NOT t.tgisinternal AND t.tgrelid=ANY(ARRAY[
      'public.charges'::regclass,'public.payment_applications'::regclass,'public.charge_credits'::regclass,
      'public.collection_decisions'::regclass,'public.collection_decision_reversals'::regclass])`)).rows[0].fingerprint;
  await c.query(`INSERT INTO p6_orders_refs.certification VALUES($1,pg_postmaster_start_time())`,[initialFingerprint]);
  assert.equal(await coverage(),true,'certificado experimental inicial');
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
    AND ((raw->>'delivered_at' IS NULL AND raw->>'cancelled_at' IS NULL)
      OR coalesce(raw->>'delivered_at',raw->>'cancelled_at')::timestamptz>transaction_timestamp()-make_interval(days=>60)
      OR ($12::boolean AND raw->>'cancelled_at' IS NOT NULL AND raw->>'por_decidir'='true'))
    ORDER BY submitted_at DESC,order_id`;
  const filter=async q=>{
    const opts={...defaults,...q};
    const args=[lab,opts.estado==='historial'?'entregada':opts.estado,opts.categoria,opts.prioridad,
      opts.dentista??null,opts.cobranza,today,opts.clinica??null,opts.solo_prioritarias,opts.solo_hoy,normalized(opts.q),
      opts.cobranza==='por-decidir'];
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
    const source=q.cobranza==='por-decidir'?expected:defaultExpected;
    const oracle=source.map(r=>publicRow(r,today,true)).filter(r=>coincideOrden(r,q,today)).map(r=>r.order_id);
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
  const changed=expected.find(r=>r.cancelled_at===null&&r.delivered_at===null)?.order_id;
  assert.ok(changed,'orden abierta para mutación del corte');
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
  const pointSamples=[];
  for(let i=0;i<12;i++){
    const t=performance.now();
    await c.query('SELECT p6_orders_refs.raw_for_order($1,60,true,$2,$3) AS raw',[lab,cfg.laboratoryTimezone,fixture.orderId]);
    pointSamples.push(performance.now()-t);
  }
  pointSamples.sort((a,b)=>a-b);
  const beforeCommitReader=await connect();
  await beforeCommitReader.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  const beforeCommitRow=(await beforeCommitReader.query(`SELECT raw FROM p6_orders_refs.current
    WHERE laboratory_id=$1 AND order_id=$2`,[lab,fixture.orderId])).rows[0]?.raw;
  assert.ok(beforeCommitRow?.por_decidir);
  const beforeDecision=(await c.query('SELECT pg_current_wal_lsn() AS lsn')).rows[0].lsn;
  const decisionStart=performance.now();
  const decision=await seCobra(http,sessions.finanzas,clinic.id,charge.id,'P6 decidir cobrar · SINTÉTICO');
  const decisionWallMs=performance.now()-decisionStart;
  const afterDecision=(await c.query('SELECT pg_current_wal_lsn() AS lsn')).rows[0].lsn;
  const oldRaw=(await c.query(`SELECT raw FROM p6_orders_refs.versions
    WHERE laboratory_id=$1 AND order_id=$2 ORDER BY version_id LIMIT 1`,[lab,fixture.orderId])).rows[0]?.raw;
  assert.ok(oldRaw?.por_decidir,'la versión anterior conserva por-decidir');
  const marks=(await c.query(`SELECT scope,order_id FROM p6_orders_refs.economy_changes WHERE laboratory_id=$1`,[lab])).rows;
  assert.ok(marks.length>=1&&marks.every(m=>m.scope==='order'&&m.order_id===fixture.orderId));
  const projectedAfter=(await c.query(`SELECT order_id FROM p6_orders_refs.current WHERE laboratory_id=$1 AND order_id=$2`,
    [lab,fixture.orderId])).rows;
  assert.equal(projectedAfter.length,0,'la misma transacción de decisión retiró la orden fuera de ventana');
  assert.deepStrictEqual((await beforeCommitReader.query(`SELECT raw FROM p6_orders_refs.current
    WHERE laboratory_id=$1 AND order_id=$2`,[lab,fixture.orderId])).rows[0]?.raw,beforeCommitRow,
  'RR anterior al commit ve la fila vieja');
  await beforeCommitReader.query('COMMIT');
  const canonicalAfter=await canonical(c);
  assert.ok(!canonicalAfter.some(r=>r.order_id===fixture.orderId),'fuente canónica retira la orden tras decisión');
  assert.deepStrictEqual(await page(c,firstCut),expected.slice(0,50),'corte previo permanece inmutable');
  const beforeReversalReader=await connect();
  await beforeReversalReader.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  assert.equal((await beforeReversalReader.query(`SELECT count(*)::int AS n FROM p6_orders_refs.current
    WHERE laboratory_id=$1 AND order_id=$2`,[lab,fixture.orderId])).rows[0].n,0);
  const reversalBody={reason:'P6 revertir decisión · SINTÉTICO',
    expected_account_revision:(await http.get(sessions.finanzas,`/api/v1/finanzas/cuentas/${clinic.id}`)).body.revision};
  const reversalStart=performance.now();
  const reversed=await http.post(sessions.finanzas,`/api/v1/finanzas/decisiones-cobranza/${decision.decision_id}/reversion`,reversalBody);
  const reversalWallMs=performance.now()-reversalStart;
  assert.equal(reversed.status,201,JSON.stringify(reversed.body));
  const restored=(await c.query(`SELECT raw FROM p6_orders_refs.current WHERE laboratory_id=$1 AND order_id=$2`,
    [lab,fixture.orderId])).rows[0]?.raw;
  assert.ok(restored?.por_decidir,'reverso repone la orden histórica por decidir');
  assert.deepStrictEqual(restored,(await canonical(c)).find(r=>r.order_id===fixture.orderId));
  assert.equal((await beforeReversalReader.query(`SELECT count(*)::int AS n FROM p6_orders_refs.current
    WHERE laboratory_id=$1 AND order_id=$2`,[lab,fixture.orderId])).rows[0].n,0,
  'RR anterior al reverso conserva ausencia');
  await beforeReversalReader.query('COMMIT');
  const allMarks=(await c.query(`SELECT scope,order_id FROM p6_orders_refs.economy_changes WHERE laboratory_id=$1`,[lab])).rows;
  assert.equal(allMarks.length,2,'decisión y reverso generan marca propia');
  const projectedFor=async orderId=>(await c.query(`SELECT raw FROM p6_orders_refs.current
    WHERE laboratory_id=$1 AND order_id=$2`,[lab,orderId])).rows[0]?.raw;
  const canonicalFor=async orderId=>{
    const source=(await c.query(pointSql,[lab,60,true,cfg.laboratoryTimezone,orderId])).rows[0];
    if(!source)return undefined;
    const {__order_position,...raw}=source;
    return raw;
  };
  const paidOrder=await capturarOrden(http,sessions.recepcion,{customerCode:clinic.code,
    patient:'Paciente P6 aplicación · SINTÉTICO'});
  await aprobarOrden(http,sessions.coordinador,paidOrder.orderId,{incorporar:false});
  assert.deepStrictEqual(await projectedFor(paidOrder.orderId),await canonicalFor(paidOrder.orderId),
    'charge trigger proyecta cargo creado por aprobación');
  const paidCharge=await cargoDe(paidOrder.orderId);
  await pagar(http,sessions.finanzas,clinic.id,paidCharge.id,'100.00');
  assert.deepStrictEqual(await projectedFor(paidOrder.orderId),await canonicalFor(paidOrder.orderId),
    'payment_application trigger proyecta saldo posterior');
  const creditOrder=await capturarOrden(http,sessions.recepcion,{customerCode:clinic.code,
    patient:'Paciente P6 nota · SINTÉTICO'});
  await aprobarOrden(http,sessions.coordinador,creditOrder.orderId,{incorporar:false});
  const creditCharge=await cargoDe(creditOrder.orderId);
  await cancelar(http,sessions.admin,creditOrder.orderId,'P6 cancelación sin pago · SINTÉTICO');
  assert.deepStrictEqual(await projectedFor(creditOrder.orderId),await canonicalFor(creditOrder.orderId),
    'credit trigger proyecta cancelación y nota en commit');
  assert.equal((await c.query(`SELECT count(*)::int AS n FROM charge_credits
    WHERE laboratory_id=$1 AND charge_id=$2`,[lab,creditCharge.id])).rows[0].n,1);
  const sourceCounts=(await c.query(`SELECT source,count(*)::int AS n FROM p6_orders_refs.economy_changes
    WHERE laboratory_id=$1 GROUP BY source ORDER BY source`,[lab])).rows;
  for(const source of ['charges','payment_applications','charge_credits','collection_decisions','collection_decision_reversals'])
    assert.ok(sourceCounts.some(row=>row.source===source&&row.n>0),`marca de ${source}`);
  assert.equal(await coverage(),true,'cobertura sigue certificada tras comandos');
  await c.query('BEGIN');
  await c.query('ALTER TABLE public.collection_decisions DISABLE TRIGGER p6_refresh_economy');
  assert.equal(await coverage(),false,'falla cerrado ante trigger deshabilitado');
  await c.query('ROLLBACK');
  assert.equal(await coverage(),true);
  await c.query('BEGIN');
  await c.query('ALTER FUNCTION p6_orders_refs.raw_for_order(uuid,integer,boolean,text,uuid) SET search_path=public');
  assert.equal(await coverage(),false,'falla cerrado ante cambio de definición SQL');
  await c.query('ROLLBACK');
  assert.equal(await coverage(),true);
  await c.query('BEGIN');
  await c.query("UPDATE p6_orders_refs.certification SET instance_started=pg_postmaster_start_time()-interval '1 second'");
  assert.equal(await coverage(),false,'falla cerrado ante estado de reinicio distinto');
  await c.query('ROLLBACK');
  assert.equal(await coverage(),true);
  // SQL sintético sólo en clon: las guardas del producto hacen inmutables los cargos.
  // Desactivarlas invalida el certificado; permite probar commit inverso/rollback del mecanismo.
  await c.query('ALTER TABLE public.charges DISABLE TRIGGER immutable_charge');
  assert.equal(await coverage(),false,'la guarda de negocio ausente invalida el certificado');
  const inverseReader=await connect();
  await inverseReader.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  const inverseBefore=(await inverseReader.query(`SELECT order_id,raw FROM p6_orders_refs.current
    WHERE laboratory_id=$1 AND order_id=ANY($2::uuid[]) ORDER BY order_id`,
    [lab,[paidOrder.orderId,creditOrder.orderId]])).rows;
  const txA=await connect();const txB=await connect();
  await txA.query('BEGIN');
  await txA.query(`UPDATE public.charges SET due_date=due_date+1 WHERE laboratory_id=$1 AND id=$2`,[lab,paidCharge.id]);
  await txB.query('BEGIN');
  await txB.query(`UPDATE public.charges SET due_date=due_date+2 WHERE laboratory_id=$1 AND id=$2`,[lab,creditCharge.id]);
  await txB.query('COMMIT');
  assert.deepStrictEqual(await projectedFor(creditOrder.orderId),await canonicalFor(creditOrder.orderId),
    'B confirma primero y refresca su orden');
  await txA.query('COMMIT');
  assert.deepStrictEqual(await projectedFor(paidOrder.orderId),await canonicalFor(paidOrder.orderId),
    'A confirma después y refresca su orden');
  assert.deepStrictEqual((await inverseReader.query(`SELECT order_id,raw FROM p6_orders_refs.current
    WHERE laboratory_id=$1 AND order_id=ANY($2::uuid[]) ORDER BY order_id`,
    [lab,[paidOrder.orderId,creditOrder.orderId]])).rows,inverseBefore,'RR vieja conserva ambas filas');
  await inverseReader.query('COMMIT');
  const beforeRollback=(await c.query(`SELECT count(*)::int AS n FROM p6_orders_refs.economy_changes`)).rows[0].n;
  await txA.query('BEGIN');
  await txA.query(`UPDATE public.charges SET due_date=due_date+1 WHERE laboratory_id=$1 AND id=$2`,[lab,paidCharge.id]);
  await txA.query('ROLLBACK');
  assert.equal((await c.query(`SELECT count(*)::int AS n FROM p6_orders_refs.economy_changes`)).rows[0].n,beforeRollback,
    'rollback no deja marca económica');
  assert.deepStrictEqual(await projectedFor(paidOrder.orderId),await canonicalFor(paidOrder.orderId));
  await c.query('ALTER TABLE public.charges ENABLE TRIGGER immutable_charge');
  assert.equal(await coverage(),false,'restaurar guarda NO acredita cambios durante pérdida de cobertura');
  const walBytes=(await c.query('SELECT pg_wal_lsn_diff($2,$1)::bigint AS bytes',[beforeDecision,afterDecision])).rows[0].bytes;
  const bytes=(await c.query(`SELECT pg_total_relation_size('p6_orders_refs.current')::bigint AS current,
    pg_total_relation_size('p6_orders_refs.versions')::bigint AS versions,
    pg_total_relation_size('p6_orders_refs.refs')::bigint AS refs`)).rows[0];
  console.log(JSON.stringify({rows:expected.length,default_rows:defaultExpected.length,fixture_old_cancelled:true,fixture_no_up:true,
    old_cancelled_extra:expected.length-defaultExpected.length,canonical_source_ms:+sourceMs.toFixed(2),refs_insert_ms:+refsMs.toFixed(2),
    first_page_ms:+pageMs.toFixed(2),old_and_new_cut_parity:true,all_pages_parity:true,filters_parity:filtered,summary_parity:true,bytes,
    real_collection_decision_atomic_refresh:true,real_collection_reversal_atomic_refresh:true,old_rr_parity:true,
    real_collection_decision_mark:marks[0].scope,decision_wal_bytes:walBytes,
    decision_wall_ms:+decisionWallMs.toFixed(2),reversal_wall_ms:+reversalWallMs.toFixed(2),
    point_source_p95_ms:+pointSamples[Math.ceil(pointSamples.length*0.95)-1].toFixed(2),
    real_economy_sources_parity:sourceCounts,coverage_fail_closed:true,restore_requires_rebuild:true,
    inverse_commits_and_rollback:true,
    scope:'por-decidir fuera de ventana; refs only, no auth/meta'}));
}finally{await app?.close();await owner.end();await Promise.allSettled(clients.map(async c=>{await c.query('ROLLBACK').catch(()=>{});await c.end();}));}
