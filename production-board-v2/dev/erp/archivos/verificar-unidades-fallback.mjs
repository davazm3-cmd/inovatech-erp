// Sólo destinos nuevos del ensayo. No elimina marcas ni certifica un proveedor AWS.
import assert from 'node:assert/strict';

const LOG_STATE_SQL=`WITH expected(table_name,column_name,column_type,position) AS(VALUES
  ('unit_changes','laboratory_id','uuid',1),('unit_changes','instance_started','timestamp with time zone',2),
  ('unit_changes','transaction_id','xid8',3),('unit_changes','scope_kind','text',4),('unit_changes','scope_id','uuid',5),
  ('unit_change_state','id','text',1),('unit_change_state','fingerprint','text',2)),
  tables AS(SELECT c.* FROM pg_class c WHERE c.oid IN('public.unit_changes'::regclass,'public.unit_change_state'::regclass)),
  columns AS(SELECT e.*,a.attname,a.attnotnull,format_type(a.atttypid,a.atttypmod) AS actual_type FROM expected e
    LEFT JOIN pg_attribute a ON a.attrelid=to_regclass('public.'||e.table_name) AND a.attnum=e.position AND NOT a.attisdropped),
  guard AS(SELECT * FROM pg_trigger WHERE tgrelid='public.unit_changes'::regclass AND tgname='unit_changes_immutable')
  SELECT (SELECT count(*)=2 AND bool_and(relkind='r' AND NOT relrowsecurity) FROM tables)
    AND (SELECT count(*)=7 AND bool_and(coalesce(attname=column_name AND attnotnull AND actual_type=column_type,false)) FROM columns)
    AND (SELECT count(*)=7 FROM pg_attribute WHERE attrelid IN('public.unit_changes'::regclass,'public.unit_change_state'::regclass) AND attnum>0 AND NOT attisdropped)
    AND EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.unit_changes'::regclass AND contype='p' AND conkey=ARRAY[1,2,3,4,5]::smallint[])
    AND EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.unit_change_state'::regclass AND contype='p' AND conkey=ARRAY[1]::smallint[])
    AND (SELECT count(*)=1 AND bool_and(tgenabled='A' AND tgtype=58 AND tgqual IS NULL AND tgattr=''::int2vector
      AND tgnargs=0 AND tgargs='\\x'::bytea AND NOT tgdeferrable AND NOT tginitdeferred
      AND tgfoid='public.unit_changes_immutable()'::regprocedure) FROM guard)
    AND NOT has_table_privilege('innovatech_api','public.unit_changes','INSERT,UPDATE,DELETE,TRUNCATE')
    AND NOT has_table_privilege('innovatech_api','public.unit_change_state','INSERT,UPDATE,DELETE,TRUNCATE')
    AND NOT has_any_column_privilege('innovatech_api','public.unit_changes','INSERT,UPDATE')
    AND NOT has_any_column_privilege('innovatech_api','public.unit_change_state','INSERT,UPDATE')
    AND NOT has_function_privilege('innovatech_api','public.unit_record_change()','EXECUTE') AS log_state_complete`;

export async function verificarFallbackUnidadesRestauradas(client,config,manifest,{leerRaw,contar}={}) {
  const required=manifest.migrations.some(m=>m.name==='101_unidades_marcas_fuente.sql');
  const presence=(await client.query(`SELECT to_regclass('public.unit_changes') IS NOT NULL AS log,
    to_regclass('public.unit_change_state') IS NOT NULL AS state,
    to_regprocedure('public.unit_change_fingerprint()') IS NOT NULL AS fingerprint,
    to_regprocedure('public.unit_change_valid()') IS NOT NULL AS valid`)).rows[0];
  if(!required){assert.ok(Object.values(presence).every(v=>v===false),'Fuente Unidades inesperada sin migración101');return {required:false};}
  assert.ok(Object.values(presence).every(v=>v===true),'Fuente Unidades101 incompleta');
  assert.equal(config.environment,'desarrollo');
  assert.match(config.db.database,/^innovatech_erp_local_test_rec_[a-f0-9]{12}$/);
  const identity=(await client.query(`SELECT current_user AS owner,current_database() AS database,
    shobj_description(oid,'pg_database') AS marker FROM pg_database WHERE datname=current_database()`)).rows[0];
  assert.equal(identity.owner,'innovatech_owner');assert.equal(identity.database,config.db.database);assert.equal(identity.marker,'entorno-prueba');
  const labs=(await client.query('SELECT id,environment FROM laboratory_context')).rows;
  assert.equal(labs.length,1);assert.equal(labs[0].environment,config.environment);
  if(config.labId)assert.equal(config.labId,labs[0].id,'Laboratorio de recuperación distinto');
  const rawConfig=Object.freeze({...config,labId:labs[0].id});
  contar??=async c=>{const {contarFuentes}=await import('./base-prueba.mjs');return contarFuentes(c);};
  leerRaw??=async(c,cfg)=>{const {listaUnidades}=await import('../../../apps/api/src/modulos/produccion.js');return (await listaUnidades(c,cfg,30,{detalleEntregadas:true})).rows;};
  await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ');
  try {
    await client.query('LOCK TABLE public.unit_change_state IN EXCLUSIVE MODE');
    assert.equal((await client.query(LOG_STATE_SQL)).rows[0].log_state_complete,true,'Log/estado Unidades no verificables: no iniciar API');
    assert.deepEqual(await contar(client),manifest.sources,'Fuentes completas antes de verificar Unidades');
    const before=(await client.query(`SELECT public.unit_change_valid() AS valid,
      (SELECT fingerprint FROM unit_change_state WHERE id='unidades') AS previous`)).rows[0];
    assert.equal(typeof before.previous,'string','Falta estado Unidades');
    assert.equal(before.valid,false,'Restore no puede heredar una certificación Unidades válida');
    // Fuerza el camino canónico público sin permitir una entrada RAW anterior.
    const canonicalClient={query:async(...args)=>{
      if(typeof args[0]==='string'&&args[0].includes('public.unit_change_state')&&args[0].includes(' AS disponible'))return {rows:[{disponible:false}]};
      return client.query(...args);
    }};
    const canonical=await leerRaw(canonicalClient,rawConfig);
    let producers=0;
    const observed={query:async(...args)=>{
      if(typeof args[0]==='object'&&args[0]?.name?.startsWith('produccion-lista-unidades'))producers++;
      return client.query(...args);
    }};
    assert.deepEqual(await leerRaw(observed,rawConfig),canonical,'RAW fallback distinto del cálculo canónico completo');
    assert.equal(producers,1,'Primera lectura fallback debe ejecutar el productor RAW');
    assert.deepEqual(await leerRaw(observed,rawConfig),canonical,'Reuso RAW distinto del cálculo canónico completo');
    assert.equal(producers,2,'Fuente inválida debe recalcular RAW, nunca reutilizar una certificación stale');
    assert.deepEqual((await client.query(`SELECT public.unit_change_valid() AS valid,
      (SELECT fingerprint FROM unit_change_state WHERE id='unidades') AS previous`)).rows[0],
      {valid:false,previous:before.previous},'El ensayo no renueva la certificación Unidades');
    await client.query('COMMIT');
    assert.equal((await client.query('SELECT public.unit_change_valid() AS valid')).rows[0].valid,false,'Certificación concurrente inesperada');
    return {required:true,valid:false,raw_rows:canonical.length,canonical_equal:true,cache_disabled:true,automatic_recertification:false};
  }catch(error){await client.query('ROLLBACK');throw error;}
}
