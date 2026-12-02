// Prueba pequeña: pg_dump/pg_restore reales, siempre en bases nuevas del arnés.
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {mkdtemp,rm} from 'node:fs/promises';
import {createReadStream,createWriteStream} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pipeline} from 'node:stream/promises';
import {entornoRecuperacion,contarFuentes,procesoDocker,pg,ownerDb,readMigrations,checkDatabaseIdentity,checkRuntimePrivilegeBoundary} from './base-prueba.mjs';
import {verificarFallbackUnidadesRestauradas} from './verificar-unidades-fallback.mjs';
import {limpiarDestino} from './limpiar-destino.mjs';
import {listaUnidades} from '../../../apps/api/src/modulos/produccion.js';
import {dbConLaboratorio} from '../../../apps/api/src/conexiones.js';

const {config,owner,container}=await entornoRecuperacion();
const target=`innovatech_erp_local_test_rec_${randomBytes(6).toString('hex')}`;
const root=await mkdtemp(join(tmpdir(),'inovatech-r9-unidades101-')),dump=join(root,'base.dump');
const admin=new pg.Client({...ownerDb(config),database:'postgres'});
let restored,runtime,created=false,approved=false;
try{
  const migrations=await readMigrations();assert.ok(migrations.some(x=>x.name==='101_unidades_marcas_fuente.sql'),'Esta prueba exige101');
  await checkDatabaseIdentity(owner,config,migrations);await checkRuntimePrivilegeBoundary(owner);
  await owner.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  let manifest;
  try{
    const snapshot=(await owner.query('SELECT pg_export_snapshot() AS snapshot')).rows[0].snapshot;
    manifest={migrations,sources:await contarFuentes(owner)};
    const {p,completion}=procesoDocker(container,['pg_dump','-U','innovatech_owner','-d',config.db.database,'-Fc','--no-owner',`--snapshot=${snapshot}`]);
    try{await pipeline(p.stdout,createWriteStream(dump,{flags:'wx',mode:0o600}));await completion;}
    catch(error){p.kill('SIGTERM');await completion.catch(()=>{});throw error;}
  }finally{await owner.query('ROLLBACK');}
  await admin.connect();await admin.query(`CREATE DATABASE ${target} OWNER innovatech_owner`);created=true;
  await admin.query(`REVOKE TEMPORARY ON DATABASE ${target} FROM PUBLIC`);await admin.query(`COMMENT ON DATABASE ${target} IS 'entorno-prueba'`);
  const {p,completion}=procesoDocker(container,['pg_restore','-U','innovatech_owner','-d',target,'--no-owner','--exit-on-error','--single-transaction'],true);
  try{await pipeline(createReadStream(dump),p.stdin);await completion;}
  catch(error){p.kill('SIGTERM');await completion.catch(()=>{});throw error;}
  restored=new pg.Client({...ownerDb(config),database:target});await restored.connect();
  await restored.query('UPDATE innovatech_database_identity SET database_name=$1',[target]);
  const laboratoryId=(await restored.query('SELECT id FROM laboratory_context')).rows[0].id;
  const destination={...config,labId:laboratoryId,db:{...config.db,database:target}};
  await checkDatabaseIdentity(restored,destination,migrations);await checkRuntimePrivilegeBoundary(restored);
  assert.deepEqual(await contarFuentes(restored),manifest.sources);
  await restored.query('BEGIN');
  try{await restored.query("SET LOCAL statement_timeout='15min'");await restored.query('SELECT health_production_rebuild(),health_custody_rebuild(),health_material_rebuild(),inventory_demand_original_rebuild()');await restored.query('COMMIT');}
  catch(error){await restored.query('ROLLBACK');throw error;}
  assert.equal((await restored.query('SELECT unit_change_valid() AS valid')).rows[0].valid,false,'Restore no hereda certificación de OID/relfilenode');
  const state=(await restored.query("SELECT fingerprint FROM unit_change_state WHERE id='unidades'")).rows[0].fingerprint;
  await restored.query('ALTER TABLE unit_changes DISABLE TRIGGER unit_changes_immutable');
  try{
    await assert.rejects(verificarFallbackUnidadesRestauradas(restored,destination,manifest));
    assert.equal((await restored.query("SELECT fingerprint FROM unit_change_state WHERE id='unidades'")).rows[0].fingerprint,state,'Negativo no certifica estado');
  }finally{await restored.query('ALTER TABLE unit_changes ENABLE ALWAYS TRIGGER unit_changes_immutable');}
  const proof=await verificarFallbackUnidadesRestauradas(restored,destination,manifest);assert.equal(proof.automatic_recertification,false);
  runtime=new pg.Client(dbConLaboratorio(destination.db,destination.labId));await runtime.connect();let producers=0;
  const observed={query:async(...args)=>{if(typeof args[0]==='object'&&args[0]?.name?.startsWith('produccion-lista-unidades'))producers++;return runtime.query(...args);}};
  const stable=Object.freeze({...destination});
  await runtime.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  let before;
  try{before=(await listaUnidades(observed,stable,30)).rows;assert.deepEqual((await listaUnidades(observed,stable,30)).rows,before);assert.equal(producers,2);}
  finally{await runtime.query('ROLLBACK');}
  const unit=before.find(x=>x.status==='en_flujo');assert.ok(unit,'La prueba pequeña exige una UP sintética en flujo');
  const priority=unit.priority==='normal'?'alta':'normal';
  const changed=await restored.query('UPDATE order_admin SET priority=$3,revision=revision+1 WHERE laboratory_id=$1 AND order_id=$2',[laboratoryId,unit.order_id,priority]);assert.equal(changed.rowCount,1);
  assert.equal((await restored.query('SELECT unit_change_valid() AS valid')).rows[0].valid,false);
  await runtime.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  try{
    const after=(await listaUnidades(observed,stable,30)).rows;assert.equal(producers,3,'Fallback vuelve a calcular tras la escritura');
    assert.equal(after.find(x=>x.unit_id===unit.unit_id).priority,priority);assert.notDeepEqual(after,before);
    assert.deepEqual((await listaUnidades(observed,stable,30)).rows,after);assert.equal(producers,4,'Fuente stale nunca reutiliza RAW');
    const canonical={query:async(...args)=>typeof args[0]==='string'&&args[0].includes('public.unit_change_state')&&args[0].includes(' AS disponible')?{rows:[{disponible:false}]}:runtime.query(...args)};
    assert.deepEqual((await listaUnidades(canonical,{...destination},30)).rows,after,'Todos los campos iguales al RAW canónico');
  }finally{await runtime.query('ROLLBACK');}
  await checkRuntimePrivilegeBoundary(restored);approved=true;
  console.log(JSON.stringify({approved:true,scope:'local-synthetic-pg-dump-restore',migration:'101',source:config.db.database,destination:target,unidades:proof,negative_incomplete_log:true,post_restore_write_visible:true,raw_canonical_equal:true,aws_proven:false}));
}finally{
  try{await runtime?.end();}finally{
    let cleaned=false;
    try{await limpiarDestino({restored,owner,admin,created,target,storage:null,objectsCreated:false});cleaned=true;}
    finally{if(approved&&cleaned)await rm(root,{recursive:true,force:true});else console.error(`Ensayo/limpieza incompletos: dump privado conservado en ${root}`);}
  }
}
