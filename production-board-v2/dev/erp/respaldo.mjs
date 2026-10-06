// Respaldo lógico de la base del perfil erp (pg_dump formato custom, incluye archivos adjuntos en bytea).
// Uso: npm run erp:respaldo [-- <directorio>]   → <directorio>/innovatech_erp_local-AAAAMMDD-HHMMSS.dump
// No detiene servicios ni modifica datos. Se ejecuta dentro del contenedor postgres del proyecto.
import {spawnSync} from 'node:child_process';
import {createWriteStream} from 'node:fs';
import {mkdir, stat, rename} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {createReadStream} from 'node:fs';
import {fileURLToPath} from 'node:url';

const project = process.env.ERP_COMPOSE_PROJECT || 'labden-erp-local';
const database = process.env.ERP_DB_NAME || 'innovatech_erp_local';
if (!/^innovatech_erp_local(?:_test_[a-z0-9_]{1,40})?$/.test(database)) throw new Error('ERP_DB_NAME inválido');
const dir = resolve(process.argv[2] || 'respaldos');
await mkdir(dir, {recursive: true});
const stamp = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
const target = resolve(dir, `${database}-${stamp}.dump`);

// fileURLToPath (no URL.pathname): la ruta del proyecto puede tener espacios («APPS IA»).
const container = spawnSync('docker', ['compose', '-p', project, '-f', fileURLToPath(new URL('../compose.erp.yml', import.meta.url)), 'ps', '-q', 'postgres'], {encoding: 'utf8'});
const id = container.stdout.trim();
if (!id) throw new Error(`No hay contenedor postgres en ejecución para el proyecto ${project}. Ejecute npm run erp:up.`);

const tmp = `${target}.parcial`;
const out = createWriteStream(tmp);
const dump = spawnSync('docker', ['exec', id, 'pg_dump', '-U', 'innovatech_owner', '-d', database, '-Fc', '--no-owner'], {maxBuffer: 1024 * 1024 * 1024});
if (dump.status !== 0) throw new Error(`pg_dump falló: ${dump.stderr?.toString().slice(0, 500)}`);
await new Promise((ok, fail) => out.end(dump.stdout, err => (err ? fail(err) : ok())));
await rename(tmp, target);
const hash = createHash('sha256');
await new Promise((ok, fail) => createReadStream(target).on('data', d => hash.update(d)).on('end', ok).on('error', fail));
console.log(`Respaldo creado: ${target} (${(await stat(target)).size} bytes, sha256 ${hash.digest('hex')})`);
