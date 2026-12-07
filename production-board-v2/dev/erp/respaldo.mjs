// Respaldo lógico de la base del perfil erp (pg_dump formato custom, incluye archivos adjuntos en bytea).
// Uso: npm run erp:respaldo [-- <directorio>]   → <directorio>/innovatech_erp_local-AAAAMMDD-HHMMSS-mmm.dump
//                                                 y su huella <…>.dump.sha256 (formato de `shasum -a 256`).
// No detiene servicios ni modifica datos. Se ejecuta dentro del contenedor postgres del proyecto.
// OPE-11: la salida de pg_dump va por flujo al archivo (sin tope de memoria: los adjuntos llegan a 70 MiB cada uno) y la
// huella se calcula al vuelo; el archivo solo toma su nombre final si pg_dump terminó bien. `erp:restaurar` exige la huella.
import {spawn, spawnSync} from 'node:child_process';
import {createWriteStream, existsSync} from 'node:fs';
import {mkdir, stat, rename, rm, writeFile} from 'node:fs/promises';
import {basename, resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {Transform} from 'node:stream';
import {pipeline} from 'node:stream/promises';
import {fileURLToPath} from 'node:url';

const project = process.env.ERP_COMPOSE_PROJECT || 'inovatech-erp-local';
const database = process.env.ERP_DB_NAME || 'innovatech_erp_local';
if (!/^innovatech_erp_local(?:_test_[a-z0-9_]{1,40})?$/.test(database)) throw new Error('ERP_DB_NAME inválido');
const dir = resolve(process.argv[2] || 'respaldos');
await mkdir(dir, {recursive: true});
// Nombre con milisegundos y nunca sobre un archivo existente (un respaldo previo a restaurar podría caer en el mismo segundo
// y en la misma carpeta que el archivo que se restaura).
const stamp = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').replace('.', '-').slice(0, 19);
let target = resolve(dir, `${database}-${stamp}.dump`);
for (let n = 2; existsSync(target) || existsSync(`${target}.parcial`); n++) target = resolve(dir, `${database}-${stamp}-${n}.dump`);

// fileURLToPath (no URL.pathname): la ruta del proyecto puede tener espacios («APPS IA»).
const container = spawnSync('docker', ['compose', '-p', project, '-f', fileURLToPath(new URL('../compose.erp.yml', import.meta.url)), 'ps', '-q', 'postgres'], {encoding: 'utf8'});
const id = container.stdout.trim();
if (!id) throw new Error(`No hay contenedor postgres en ejecución para el proyecto ${project}. Ejecute npm run erp:up.`);

const tmp = `${target}.parcial`;
const hash = createHash('sha256');
const dump = spawn('docker', ['exec', id, 'pg_dump', '-U', 'innovatech_owner', '-d', database, '-Fc', '--no-owner'], {stdio: ['ignore', 'pipe', 'pipe']});
let error = '';
dump.stderr.on('data', d => {error = (error + d).slice(-2000);});
const fin = new Promise(ok => dump.on('close', ok));
try {
  await pipeline(dump.stdout, new Transform({transform(chunk, _enc, cb) {hash.update(chunk); cb(null, chunk);}}), createWriteStream(tmp));
  const status = await fin;
  if (status !== 0) throw new Error(`pg_dump falló (estado ${status}): ${error.slice(0, 500)}`);
} catch (e) {
  await rm(tmp, {force: true});
  throw e;
}
await rename(tmp, target);
const huella = hash.digest('hex');
await writeFile(`${target}.sha256`, `${huella}  ${basename(target)}\n`);
console.log(`Respaldo creado: ${target} (${(await stat(target)).size} bytes, sha256 ${huella}; huella en ${basename(target)}.sha256)`);
