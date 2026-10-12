// Ejercicio local, solo base marcada. pg_dump y manifiesto usan la misma instantánea.
import {spawnSync} from 'node:child_process';
import {createWriteStream} from 'node:fs';
import {mkdir,rename,rm} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pipeline} from 'node:stream/promises';
import {entornoRecuperacion,inventarioAdjuntos,contarFuentes,procesoDocker} from './base-prueba.mjs';
import {huellaArchivo,escribirManifiesto,verificarPaquete} from './manifiesto.mjs';
import {crearAlmacenamientoPrueba} from './almacenamiento-prueba.mjs';
import {escribirDespuesCorte} from './escribir-despues-corte.mjs';
import {comprobarEspacio} from './comprobar-espacio.mjs';

const [directory,...extra]=process.argv.slice(2);
let objectsRoot=null,concurrentWrite=false;
for(let i=0;i<extra.length;i++) {
  if(extra[i]==='--objetos-fs' && !objectsRoot && extra[i+1])objectsRoot=extra[++i];
  else if(extra[i]==='--escritura-concurrente' && !concurrentWrite)concurrentWrite=true;
  else throw new Error(`Opción de respaldo inválida: ${extra[i]}`);
}
if(!directory)throw new Error('Uso: preparar.mjs <directorio-nuevo> [--objetos-fs <FS-privado>] [--escritura-concurrente]');
const {config,owner,container}=await entornoRecuperacion();
const target=resolve(directory),partial=target+'.parcial';let created=false;
let storage,afterCutAttachment=null;
try {
  if(objectsRoot)storage=await crearAlmacenamientoPrueba({config,root:objectsRoot});
  const git=spawnSync('git',['rev-parse','HEAD'],{encoding:'utf8'});
  if(git.status!==0) throw new Error('Falta revisión Git');
  const dirty=spawnSync('git',['status','--porcelain','--','apps/api/src','apps/api/migrations'],{encoding:'utf8'});
  if(dirty.status!==0 || dirty.stdout.trim()) throw new Error('Fuentes API/migraciones deben corresponder al commit registrado');
  await mkdir(partial,{mode:0o700});created=true;
  await owner.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  const cut=(await owner.query('SELECT pg_export_snapshot() AS snapshot,clock_timestamp() AS captured_at')).rows[0];
  const snapshot=cut.snapshot;
  const lab=(await owner.query('SELECT id FROM laboratory_context')).rows;
  if(lab.length!==1)throw new Error('Se exige un laboratorio');
  const objectTable=(await owner.query("SELECT to_regclass('public.attachment_objects') IS NOT NULL AS present")).rows[0].present;
  const externalBytes=objectTable?BigInt((await owner.query('SELECT coalesce(sum(byte_size),0)::text AS bytes FROM attachment_objects WHERE laboratory_id=$1',[lab[0].id])).rows[0].bytes):0n;
  const databaseBytes=BigInt((await owner.query('SELECT pg_database_size(current_database())::text AS bytes')).rows[0].bytes);
  const disk=await comprobarEspacio({client:owner,container,directory:partial,bundleBytes:databaseBytes+externalBytes});
  if(concurrentWrite)afterCutAttachment=await escribirDespuesCorte(config);
  const attachments=await inventarioAdjuntos(owner,{storage,packageRoot:partial});
  if(afterCutAttachment && attachments.some(a=>a.id===afterCutAttachment))throw new Error('El manifiesto mezcló el adjunto posterior al snapshot');
  const sources=await contarFuentes(owner);
  const migrations=(await owner.query('SELECT name,sha256 FROM schema_migrations ORDER BY name')).rows;
  const {p,completion}=procesoDocker(container,['pg_dump','-U','innovatech_owner','-d',config.db.database,'-Fc','--no-owner',`--snapshot=${snapshot}`]);
  try {await pipeline(p.stdout,createWriteStream(resolve(partial,'base.dump'),{flags:'wx',mode:0o600}));await completion;}
  catch(e) {p.kill('SIGTERM');await completion.catch(()=>{});throw e;}
  const dump={path:'base.dump',...await huellaArchivo(resolve(partial,'base.dump'))};
  await escribirManifiesto(partial,{format:'inovatech-recuperacion-local-v1',created_at:cut.captured_at.toISOString(),code_commit:git.stdout.trim(),database:config.db.database,snapshot,migrations,dump,attachments,sources});
  await verificarPaquete(partial);
  await owner.query('ROLLBACK');
  await mkdir(target,{mode:0o700});
  try {await rename(partial,resolve(target,'paquete'));} catch(e) {await rm(target,{recursive:true});throw e;}
  console.log(JSON.stringify({prepared:true,package:resolve(target,'paquete'),attachments:attachments.length,objects:attachments.filter(a=>a.storage==='object').length,after_cut_attachment:afterCutAttachment,disk}));
} finally {
  await owner.query('ROLLBACK').catch(()=>{});await owner.end();
  await storage?.close();
  if(created) await rm(partial,{recursive:true,force:true});
}
