// Restaura únicamente una base nueva desechable; nunca intercambia ni borra la base del arnés.
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {createReadStream} from 'node:fs';
import {mkdir,readFile} from 'node:fs/promises';
import {performance} from 'node:perf_hooks';
import {resolve,sep} from 'node:path';
import {pipeline} from 'node:stream/promises';
import {verificarPaquete,archivoSeguro} from './manifiesto.mjs';
import {entornoRecuperacion,inventarioAdjuntos,contarFuentes,procesoDocker,pg,ownerDb,checkDatabaseIdentity,checkRuntimePrivilegeBoundary,readMigrations} from './base-prueba.mjs';
import {crearAlmacenamientoPrueba} from './almacenamiento-prueba.mjs';
import {probarApiRestaurada} from './probar-api-restaurada.mjs';
import {comprobarEspacio} from './comprobar-espacio.mjs';
import {verificarProyeccionesRestauradas} from './validar-proyecciones.mjs';
import {verificarCompatibilidadCodigo} from './version-codigo.mjs';
import {limpiarDestino} from './limpiar-destino.mjs';
import {verificarFallbackUnidadesRestauradas} from './verificar-unidades-fallback.mjs';
import {analizarRestaurado} from './analizar-restaurado.mjs';

const [directory,...extra]=process.argv.slice(2);
const flags={objects:null,api:false,wait:0,annual:false,old:false};
for(let i=0;i<extra.length;i++) {
  if(extra[i]==='--objetos-fs' && !flags.objects && extra[i+1])flags.objects=extra[++i];
  else if(extra[i]==='--api' && !flags.api)flags.api=true;
  else if(extra[i]==='--esperar-cola-ms' && /^\d+$/.test(extra[i+1]??''))flags.wait=Number(extra[++i]);
  else if(extra[i]==='--exigir-anual')flags.annual=true;
  else if(extra[i]==='--exigir-400-dias')flags.old=true;
  else throw new Error(`Opción de recuperación inválida: ${extra[i]}`);
}
if(!directory || !Number.isSafeInteger(flags.wait) || flags.wait>14400000 || (flags.wait || flags.annual || flags.old) && !flags.api)
  throw new Error('Uso: ensayar.mjs <paquete> [--objetos-fs <FS-nuevo>] [--api [--esperar-cola-ms N] [--exigir-anual] [--exigir-400-dias]]');
const start=performance.now();
// Ningún acceso a DB ni CREATE hasta comprobar TODOS los artefactos.
const manifest=await verificarPaquete(resolve(directory));
const code=verificarCompatibilidadCodigo(manifest.code_commit);
if(manifest.attachments.some(a=>a.storage==='object') && !flags.objects) throw new Error('OBJETOS_NO_INTEGRADOS: proporcionar FS destino nuevo; no se permite restaurar DB sin sus versiones');
const {config,owner,container}=await entornoRecuperacion();
const target=`innovatech_erp_local_test_rec_${randomBytes(6).toString('hex')}`;
const admin=new pg.Client({...ownerDb(config),database:'postgres'});
let created=false,restored,storage,objectsDirectory,objectsCreated=false;
try {
  if(manifest.database!==config.db.database) throw new Error('Origen del paquete distinto de la base marcada del arnés');
  const expected=(await readMigrations()).map(({name,sha256})=>({name,sha256}));
  assert.deepEqual(manifest.migrations,expected,'El código debe corresponder al historial del respaldo');
  const bundleBytes=BigInt(manifest.dump.byte_size)+manifest.attachments.filter(a=>a.storage==='object').reduce((n,a)=>n+BigInt(a.byte_size),0n);
  const disk=await comprobarEspacio({client:owner,container,directory:directory,bundleBytes});
  if(flags.objects) {
    objectsDirectory=resolve(flags.objects);
    if(objectsDirectory===resolve(directory) || objectsDirectory.startsWith(resolve(directory)+sep))throw new Error('FS destino fuera del paquete');
    await mkdir(objectsDirectory,{mode:0o700});
    objectsCreated=true;
    storage=await crearAlmacenamientoPrueba({config:{...config,db:{...config.db,database:target}},root:objectsDirectory});
    for(const a of manifest.attachments.filter(a=>a.storage==='object')) {
      const content=await readFile(await archivoSeguro(resolve(directory),a.object.path));
      await storage.restaurar({...a.object,laboratory_id:a.laboratory_id},content);
    }
  }
  await admin.connect();
  await admin.query(`CREATE DATABASE ${target} OWNER innovatech_owner`);created=true;
  await admin.query(`REVOKE TEMPORARY ON DATABASE ${target} FROM PUBLIC`);
  await admin.query(`COMMENT ON DATABASE ${target} IS 'entorno-prueba'`);
  const {p,completion}=procesoDocker(container,['pg_restore','-U','innovatech_owner','-d',target,'--no-owner','--exit-on-error','--single-transaction'],true);
  try {await pipeline(createReadStream(await archivoSeguro(resolve(directory),manifest.dump.path)),p.stdin);await completion;}
  catch(e) {p.kill('SIGTERM');await completion.catch(()=>{});throw e;}
  restored=new pg.Client({...ownerDb(config),database:target});await restored.connect();
  // Adaptación explícita sólo del marcador al nombre efímero, igual que el copiador sintético.
  await restored.query('UPDATE innovatech_database_identity SET database_name=$1',[target]);
  const restoredConfig={...config,db:{...config.db,database:target}};
  await restored.query('BEGIN READ ONLY');
  try {
    await checkDatabaseIdentity(restored,restoredConfig,await readMigrations());
    await checkRuntimePrivilegeBoundary(restored);
    assert.deepEqual(await contarFuentes(restored),manifest.sources,'Conteos de fuentes restaurados completos');
    assert.deepEqual(await inventarioAdjuntos(restored,{storage}),manifest.attachments,'Adjuntos restaurados completos: IDs, tamaños y hashes');
  } finally {await restored.query('ROLLBACK');}
  // Los OID/relfilenode cambian al restaurar. Regenerar guardias en la copia nueva,
  // El trabajo administrativo usa un plazo acotado propio; las lecturas HTTP
  // conservan los 10 segundos de configuración y el origen permanece intacto.
  await restored.query('BEGIN');
  const rebuildStart=performance.now();
  const rebuildProgress=setInterval(()=>console.log(JSON.stringify({stage:'rebuilding_projections',elapsed_ms:Math.round(performance.now()-rebuildStart),limit_ms:900000})),10000);
  try {
    await restored.query("SET LOCAL statement_timeout='15min'");
    await restored.query('SELECT health_production_rebuild(),health_custody_rebuild(),health_material_rebuild(),inventory_demand_original_rebuild()');await restored.query('COMMIT');
  } catch(e) {await restored.query('ROLLBACK');throw e;}
  finally {clearInterval(rebuildProgress);}
  // pg_dump no incluye estadísticas del planner. También analizar los derivados
  // reconstruidos antes de aceptar lecturas; el tiempo forma parte de la recuperación.
  const statistics=await analizarRestaurado(restored,restoredConfig);
  const unidades=await verificarFallbackUnidadesRestauradas(restored,restoredConfig,manifest);
  const lab=(await restored.query('SELECT id FROM laboratory_context')).rows[0].id;
  let recoveryProof;
  await restored.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  try {recoveryProof=await verificarProyeccionesRestauradas(restored,lab);}
  finally {await restored.query('ROLLBACK');}
  const proof=recoveryProof.projections;
  const api=flags.api?await probarApiRestaurada({client:restored,config:restoredConfig,manifest,storage,waitQueueMs:flags.wait,requireAnnual:flags.annual,require400:flags.old}):null;
  console.log(JSON.stringify({rehearsal:true,source:config.db.database,temporary_database:target,attachments:manifest.attachments.length,objects:manifest.attachments.filter(a=>a.storage==='object').length,code,projections:proof,statistics,unidades,original_keys:recoveryProof.original_keys,disk,elapsed_ms:Math.round(performance.now()-start),scope:'local-synthetic',api,aws_rto_proven:false,api_available_proven:Boolean(api)}));
} finally {
  await limpiarDestino({restored,owner,admin,created,target,storage,objectsCreated,objectsDirectory});
}
