// Restaura un respaldo de la base del perfil erp. Es DESTRUCTIVO para el contenido actual de esa base, así que:
//  1. exige el indicador --confirmar;
//  2. antes de tocar nada crea automáticamente un respaldo del estado actual (npm run erp:respaldo);
//  3. exige que la API esté detenida (no debe haber conexiones del rol innovatech_api).
// Uso: npm run erp:restaurar -- <archivo.dump> --confirmar
import {spawnSync} from 'node:child_process';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const args = process.argv.slice(2);
const file = args.find(a => !a.startsWith('--'));
if (!file || !args.includes('--confirmar')) {
  console.error('uso: npm run erp:restaurar -- <archivo.dump> --confirmar\nReemplaza el contenido de la base erp; antes crea un respaldo automático del estado actual.');
  process.exit(2);
}
const project = process.env.ERP_COMPOSE_PROJECT || 'labden-erp-local';
const database = process.env.ERP_DB_NAME || 'innovatech_erp_local';
if (!/^innovatech_erp_local(?:_test_[a-z0-9_]{1,40})?$/.test(database)) throw new Error('ERP_DB_NAME inválido');
const compose = fileURLToPath(new URL('../compose.erp.yml', import.meta.url));
const id = spawnSync('docker', ['compose', '-p', project, '-f', compose, 'ps', '-q', 'postgres'], {encoding: 'utf8'}).stdout.trim();
if (!id) throw new Error(`No hay contenedor postgres en ejecución para el proyecto ${project}.`);
const psql = sql => spawnSync('docker', ['exec', id, 'psql', '-U', 'innovatech_owner', '-d', 'postgres', '-Atc', sql], {encoding: 'utf8'});

const active = psql(`SELECT count(*) FROM pg_stat_activity WHERE datname='${database}' AND usename='innovatech_api'`);
if (active.status !== 0) throw new Error(active.stderr);
if (Number(active.stdout.trim()) > 0) throw new Error('La API sigue conectada a la base. Deténgala (Ctrl+C en npm run erp:api) antes de restaurar.');

console.log('1/3 Respaldo previo del estado actual…');
const before = spawnSync(process.execPath, [fileURLToPath(new URL('./respaldo.mjs', import.meta.url))], {stdio: 'inherit', env: process.env});
if (before.status !== 0) throw new Error('No se pudo crear el respaldo previo; no se restaura nada.');

console.log('2/3 Restaurando…');
const content = await readFile(resolve(file));
const drop = psql(`SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname='${database}' AND pid<>pg_backend_pid()`);
if (drop.status !== 0) throw new Error(drop.stderr);
for (const sql of [`DROP DATABASE IF EXISTS ${database}`, `CREATE DATABASE ${database} OWNER innovatech_owner`]) {
  const r = psql(sql);
  if (r.status !== 0) throw new Error(`${sql}: ${r.stderr}`);
}
const restore = spawnSync('docker', ['exec', '-i', id, 'pg_restore', '-U', 'innovatech_owner', '-d', database, '--no-owner', '--exit-on-error'], {input: content, maxBuffer: 1024 * 1024 * 64});
if (restore.status !== 0) throw new Error(`pg_restore falló: ${restore.stderr?.toString().slice(0, 800)}`);
console.log(`3/3 Base ${database} restaurada desde ${file}. Inicie de nuevo la API (npm run erp:api).`);
