// Consistencia de marca y hecho de UP en clon anual. Cobertura parcial de ensayo.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import pg from 'pg';
import {cargarConfig,ownerDb} from '../../../apps/api/src/config.js';
import {estadoMaterialesSql} from '../../../apps/api/src/dominio/inventarios.js';
import {isoText} from '../../../apps/api/src/comun.js';

const cfg=cargarConfig();
if(cfg.environment!=='desarrollo'||cfg.db.port!==55465||process.env.ERP_COMPOSE_PROJECT!=='inovatech-escala-20261009'
  || cfg.db.database!=='innovatech_erp_local_test_p6_consumption_mvcc')throw new Error('Se requiere copia p6_consumption_mvcc del arnés');
const source=await readFile(new URL('../../../apps/api/src/modulos/inventarios/operaciones.js',import.meta.url),'utf8');
const matches=[...source.matchAll(/const units = \(await c\.query\(`([\s\S]*?)`, \[config\.labId/g)];
if(matches.length!==1)throw new Error(`Plantilla UP no unívoca: ${matches.length}`);
const unitSql=Function('isoText','estadoMaterialesSql','proyeccionD20',`return \`${matches[0][1]}\``)(isoText,estadoMaterialesSql,true);
const point=unitSql.replace('WHERE pu.laboratory_id=$1 AND (','WHERE pu.laboratory_id=$1 AND pu.id=$5 AND (');
assert.equal((point.match(/pu\.id=\$5/g)??[]).length,1);
const clients=[];
const connect=async()=>{const c=new pg.Client({...ownerDb(cfg),statement_timeout:120000});await c.connect();clients.push(c);return c;};
try{
  const base=await connect();
  const mark=(await base.query(`SELECT shobj_description(oid,'pg_database') AS mark FROM pg_database WHERE datname=current_database()`)).rows[0].mark;
  assert.equal(mark,'entorno-prueba');
  const lab=(await base.query('SELECT id FROM laboratory_context LIMIT 1')).rows[0].id;
  assert.equal((await base.query('SELECT public.health_material_valid($1) AS ok',[lab])).rows[0].ok,true);
  const args=[lab,'activas',30,null];
  const candidates=(await base.query(`SELECT id FROM production_units WHERE laboratory_id=$1 AND status='en_flujo'
    AND quality_status='pendiente' ORDER BY id LIMIT 2`,[lab])).rows.map(x=>x.id);
  assert.equal(candidates.length,2);
  const fresh=async(c,id)=>(await c.query(point,[...args,id])).rows[0];
  await base.query('BEGIN');
  await base.query('CREATE SCHEMA p6_consumption_probe');
  await base.query(`CREATE TABLE p6_consumption_probe.facts(laboratory_id uuid NOT NULL,unit_id uuid NOT NULL,
    raw jsonb NOT NULL,PRIMARY KEY(laboratory_id,unit_id))`);
  await base.query(`CREATE TABLE p6_consumption_probe.dirty(laboratory_id uuid NOT NULL,unit_id uuid NOT NULL,
    PRIMARY KEY(laboratory_id,unit_id))`);
  await base.query('CREATE TABLE p6_consumption_probe.global_dirty(laboratory_id uuid PRIMARY KEY)');
  await base.query(`CREATE FUNCTION p6_consumption_probe.mark_unit() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      IF TG_OP IN ('UPDATE','DELETE') THEN
        INSERT INTO p6_consumption_probe.dirty VALUES(OLD.laboratory_id,OLD.id) ON CONFLICT DO NOTHING;
      END IF;
      IF TG_OP IN ('UPDATE','INSERT') THEN
        INSERT INTO p6_consumption_probe.dirty VALUES(NEW.laboratory_id,NEW.id) ON CONFLICT DO NOTHING;
      END IF;
      RETURN NULL;
    END $$`);
  await base.query(`CREATE TRIGGER p6_consumption_mark AFTER INSERT OR UPDATE OR DELETE ON public.production_units
    FOR EACH ROW EXECUTE FUNCTION p6_consumption_probe.mark_unit()`);
  await base.query(`CREATE FUNCTION p6_consumption_probe.mark_global() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      IF TG_OP IN ('UPDATE','DELETE') THEN
        INSERT INTO p6_consumption_probe.global_dirty VALUES(OLD.laboratory_id) ON CONFLICT DO NOTHING;
      END IF;
      IF TG_OP IN ('UPDATE','INSERT') THEN
        INSERT INTO p6_consumption_probe.global_dirty VALUES(NEW.laboratory_id) ON CONFLICT DO NOTHING;
      END IF;
      RETURN NULL;
    END $$`);
  await base.query(`CREATE TRIGGER p6_consumption_global AFTER INSERT OR UPDATE OR DELETE ON public.stations
    FOR EACH ROW EXECUTE FUNCTION p6_consumption_probe.mark_global()`);
  for(const id of candidates)await base.query(`INSERT INTO p6_consumption_probe.facts(laboratory_id,unit_id,raw) VALUES($1,$2,$3)`,
    [lab,id,await fresh(base,id)]);
  await base.query('COMMIT');
  const read=async(c,id)=>{
    const global=(await c.query('SELECT EXISTS(SELECT 1 FROM p6_consumption_probe.global_dirty WHERE laboratory_id=$1) AS hit',[lab])).rows[0].hit;
    if(global)return {fallback:true,row:await fresh(c,id),dirty:false};
    const dirty=(await c.query('SELECT EXISTS(SELECT 1 FROM p6_consumption_probe.dirty WHERE laboratory_id=$1 AND unit_id=$2) AS hit',[lab,id])).rows[0].hit;
    const row=dirty?await fresh(c,id):(await c.query('SELECT raw FROM p6_consumption_probe.facts WHERE laboratory_id=$1 AND unit_id=$2',[lab,id])).rows[0].raw;
    return {fallback:false,row,dirty};
  };
  for(const id of candidates)assert.deepStrictEqual((await read(base,id)).row,await fresh(base,id));
  const old=await connect(),a=await connect(),b=await connect(),now=await connect();
  await old.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  const oldRows=await Promise.all(candidates.map(id=>fresh(old,id)));
  await a.query('BEGIN');await b.query('BEGIN');
  const update=`UPDATE production_units SET revision=revision+1,quality_status='aprobada'
    WHERE laboratory_id=$1 AND id=$2`;
  assert.equal((await a.query(update,[lab,candidates[0]])).rowCount,1);
  assert.equal((await b.query(update,[lab,candidates[1]])).rowCount,1);
  await b.query('COMMIT');
  await now.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  assert.equal((await read(now,candidates[0])).dirty,false);
  assert.equal((await read(now,candidates[1])).dirty,true);
  for(const id of candidates)assert.deepStrictEqual((await read(now,id)).row,await fresh(now,id));
  await now.query('ROLLBACK');
  await a.query('COMMIT');
  for(let i=0;i<2;i++)assert.deepStrictEqual((await read(old,candidates[i])).row,oldRows[i]);
  await old.query('ROLLBACK');
  await old.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  for(const id of candidates){assert.equal((await read(old,id)).dirty,true);assert.deepStrictEqual((await read(old,id)).row,await fresh(old,id));}
  await base.query('BEGIN');
  for(const id of candidates){await base.query(`UPDATE p6_consumption_probe.facts SET raw=$3 WHERE laboratory_id=$1 AND unit_id=$2`,
    [lab,id,await fresh(base,id)]);await base.query('DELETE FROM p6_consumption_probe.dirty WHERE laboratory_id=$1 AND unit_id=$2',[lab,id]);}
  await base.query('COMMIT');
  for(const id of candidates){assert.equal((await read(old,id)).dirty,true);assert.deepStrictEqual((await read(old,id)).row,await fresh(old,id));}
  await old.query('ROLLBACK');
  for(const id of candidates){assert.equal((await read(base,id)).dirty,false);assert.deepStrictEqual((await read(base,id)).row,await fresh(base,id));}
  await a.query('BEGIN');assert.equal((await a.query(update,[lab,candidates[0]])).rowCount,1);await a.query('ROLLBACK');
  assert.equal((await read(base,candidates[0])).dirty,false);
  const station=(await base.query('SELECT id FROM stations WHERE laboratory_id=$1 ORDER BY id LIMIT 1',[lab])).rows[0];
  assert.ok(station);
  await base.query('BEGIN');
  assert.equal((await base.query(`UPDATE stations SET revision=revision+1,label=label WHERE laboratory_id=$1 AND id=$2`,[lab,station.id])).rowCount,1);
  await base.query('COMMIT');
  assert.equal((await read(base,candidates[0])).fallback,true);
  console.log(JSON.stringify({units_tested:2,source_parity:true,inverse_commits:true,old_rr:true,
    reconciliation:true,rollback:true,station_fallback:true,scope:'trigger parcial y datos sintéticos'}));
}finally{await Promise.allSettled(clients.map(async c=>{await c.query('ROLLBACK').catch(()=>{});await c.end();}));}
