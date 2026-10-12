// Restaura únicamente una base nueva desechable; nunca intercambia ni borra la base del arnés.
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {createReadStream} from 'node:fs';
import {performance} from 'node:perf_hooks';
import {resolve} from 'node:path';
import {pipeline} from 'node:stream/promises';
import {verificarPaquete,archivoSeguro} from './manifiesto.mjs';
import {entornoRecuperacion,inventarioAdjuntos,contarFuentes,procesoDocker,pg,ownerDb,checkDatabaseIdentity,checkRuntimePrivilegeBoundary,readMigrations} from './base-prueba.mjs';

const [directory,...extra]=process.argv.slice(2);
if(!directory || extra.length) throw new Error('Uso: node dev/erp/archivos/ensayar.mjs <paquete>');
const start=performance.now();
// Ningún acceso a DB ni CREATE hasta comprobar TODOS los artefactos.
const manifest=await verificarPaquete(resolve(directory));
if(manifest.attachments.some(a=>a.storage!=='bytea')) throw new Error('OBJETOS_NO_INTEGRADOS: este ensayo de DB admite sólo bytea actual; no simula un producto S3 inexistente');
const {config,owner,container}=await entornoRecuperacion();
const target=`innovatech_erp_local_test_rec_${randomBytes(6).toString('hex')}`;
const admin=new pg.Client({...ownerDb(config),database:'postgres'});
let created=false,restored;
try {
  if(manifest.database!==config.db.database) throw new Error('Origen del paquete distinto de la base marcada del arnés');
  const expected=(await readMigrations()).map(({name,sha256})=>({name,sha256}));
  assert.deepEqual(manifest.migrations,expected,'El código debe corresponder al historial del respaldo');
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
    assert.deepEqual(await inventarioAdjuntos(restored),manifest.attachments,'Adjuntos restaurados completos: IDs, tamaños y hashes');
  } finally {await restored.query('ROLLBACK');}
  // Los OID/relfilenode cambian al restaurar. Regenerar guardias en la copia nueva,
  // sin aumentar el plazo SQL ni alterar las proyecciones del origen.
  await restored.query('BEGIN');
  try {await restored.query('SELECT health_production_rebuild(),health_custody_rebuild(),health_material_rebuild()');await restored.query('COMMIT');}
  catch(e) {await restored.query('ROLLBACK');throw e;}
  const lab=(await restored.query('SELECT id FROM laboratory_context')).rows[0].id;
  const proof=(await restored.query('SELECT health_production_valid($1) AS production,health_custody_valid($1) AS custody,health_material_valid($1) AS material',[lab])).rows[0];
  assert.ok(Object.values(proof).every(x=>x===true),'Proyecciones válidas después de reconstrucción');
  console.log(JSON.stringify({rehearsal:true,source:config.db.database,temporary_database:target,attachments:manifest.attachments.length,projections:proof,elapsed_ms:Math.round(performance.now()-start),scope:'local-bytea-synthetic',aws_rto_proven:false,api_available_proven:false}));
} finally {
  await restored?.end().catch(()=>{});await owner.end();
  try {
    if(created) {
      const mark=(await admin.query("SELECT shobj_description(oid,'pg_database') AS marker FROM pg_database WHERE datname=$1",[target])).rows[0]?.marker;
      if(mark!=='entorno-prueba') throw new Error('No se elimina destino sin marca: investigar');
      // Sin FORCE/terminación de sesiones: una conexión ajena impide eliminarlo.
      await admin.query(`DROP DATABASE ${target}`);
    }
  } finally {await admin.end().catch(()=>{});}
}
