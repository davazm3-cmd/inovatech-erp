// Restaura un respaldo de la base del perfil erp (solo la pila local de desarrollo). Es DESTRUCTIVO para el contenido actual
// de esa base, así que:
//  1. exige el indicador --confirmar;
//  2. verifica el archivo ANTES de tocar nada: su huella sha256 (<archivo>.sha256, la escribe erp:respaldo) y que
//     pg_restore lo lea y sea un respaldo de esta aplicación (marcador innovatech_database_identity);
//  3. exige que la API esté detenida (no debe haber conexiones del rol innovatech_api);
//  4. crea un respaldo del estado actual (npm run erp:respaldo);
//  5. restaura en una base TEMPORAL, en una sola transacción (--single-transaction); si falla, la base actual queda intacta;
//  6. retira TEMPORARY a PUBLIC en la base restaurada, como hace 001 (pg_dump no guarda los permisos de la base, H-28/OPE-03),
//     y conserva el comentario de la base anterior (la marca del arnés de pruebas);
//  7. intercambia las dos bases en una sola transacción (renombrar) y verifica la restaurada como lo hace el migrador
//     (marcador, historial de migraciones y frontera de privilegios del runtime); si no pasa, deshace el intercambio;
//  8. borra la base anterior (el respaldo del paso 4 la conserva).
// Uso: npm run erp:restaurar -- <archivo.dump> --confirmar [--sin-huella]
//   --sin-huella: acepta un respaldo anterior a este cambio, sin archivo .sha256 (lo dice en la salida).
import {spawn, spawnSync} from 'node:child_process';
import {createReadStream, existsSync} from 'node:fs';
import {readFile} from 'node:fs/promises';
import {createHash, randomBytes} from 'node:crypto';
import {basename, resolve} from 'node:path';
import {pipeline} from 'node:stream/promises';
import {fileURLToPath} from 'node:url';
import pg from 'pg';

const args = process.argv.slice(2);
const file = args.find(a => !a.startsWith('--'));
if (!file || !args.includes('--confirmar')) {
  console.error('uso: npm run erp:restaurar -- <archivo.dump> --confirmar [--sin-huella]\nReemplaza el contenido de la base erp; antes verifica el archivo y crea un respaldo automático del estado actual.');
  process.exit(2);
}
process.env.APP_ENV ??= 'desarrollo';
const {cargarConfig, ownerDb} = await import('../../apps/api/src/config.js');
const {readMigrations, checkDatabaseIdentity, checkRuntimePrivilegeBoundary} = await import('../../apps/api/src/database-identity.js');
const project = process.env.ERP_COMPOSE_PROJECT || 'inovatech-erp-local';
const database = process.env.ERP_DB_NAME || 'innovatech_erp_local';
if (!/^innovatech_erp_local(?:_test_[a-z0-9_]{1,40})?$/.test(database)) throw new Error('ERP_DB_NAME inválido');
const config = cargarConfig();
if (config.environment !== 'desarrollo' || config.db.database !== database) throw new Error('erp:restaurar es solo para la pila local de desarrollo.');
const compose = fileURLToPath(new URL('../compose.erp.yml', import.meta.url));
const id = spawnSync('docker', ['compose', '-p', project, '-f', compose, 'ps', '-q', 'postgres'], {encoding: 'utf8'}).stdout.trim();
if (!id) throw new Error(`No hay contenedor postgres en ejecución para el proyecto ${project}.`);
const psql = sql => spawnSync('docker', ['exec', id, 'psql', '-U', 'innovatech_owner', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-Atc', sql], {encoding: 'utf8'});
const ok = (sql, que) => {
  const r = psql(sql);
  if (r.status !== 0) throw new Error(`${que}: ${r.stderr.trim()}`);
  return r.stdout.trim();
};
// pg_restore dentro del contenedor, con el archivo por flujo (sin cargarlo en memoria).
async function pgRestore(argumentos) {
  const p = spawn('docker', ['exec', '-i', id, 'pg_restore', '-U', 'innovatech_owner', ...argumentos], {stdio: ['pipe', 'pipe', 'pipe']});
  let salida = '', error = '';
  p.stdout.on('data', d => {salida += d;});
  p.stderr.on('data', d => {error = (error + d).slice(-4000);});
  const fin = new Promise(listo => p.on('close', listo));
  await pipeline(createReadStream(origen), p.stdin).catch(() => {});
  return {status: await fin, salida, error};
}

// 1-2. Verificación del archivo.
const origen = resolve(file);
if (!existsSync(origen)) throw new Error(`No existe ${origen}.`);
console.log('1/6 Verificando el archivo…');
const lado = `${origen}.sha256`;
if (existsSync(lado)) {
  const esperada = (await readFile(lado, 'utf8')).trim().split(/\s+/)[0];
  const hash = createHash('sha256');
  await pipeline(createReadStream(origen), async function* (fuente) {for await (const d of fuente) hash.update(d);});
  if (hash.digest('hex') !== esperada) throw new Error(`La huella de ${basename(origen)} no coincide con ${basename(lado)}: el archivo está dañado o no es ese respaldo. No se restaura nada.`);
} else if (args.includes('--sin-huella')) {
  console.log(`   Sin ${basename(lado)} (--sin-huella): se confía en que pg_restore lea el archivo completo.`);
} else {
  throw new Error(`Falta ${basename(lado)}: sin huella no se restaura (respaldos anteriores: --sin-huella). No se restaura nada.`);
}
const lista = await pgRestore(['--list']);
if (lista.status !== 0) throw new Error(`pg_restore no puede leer el archivo: ${lista.error.slice(0, 500)} No se restaura nada.`);
if (!/TABLE DATA public innovatech_database_identity /.test(lista.salida)) throw new Error('El archivo no es un respaldo de esta aplicación (sin marcador innovatech_database_identity). No se restaura nada.');

// 3. API detenida.
if (Number(ok(`SELECT count(*) FROM pg_stat_activity WHERE datname='${database}' AND usename='innovatech_api'`, 'conexiones')) > 0) {
  throw new Error('La API sigue conectada a la base. Deténgala (Ctrl+C en npm run erp:api) antes de restaurar.');
}

// 4. Respaldo previo del estado actual.
console.log('2/6 Respaldo previo del estado actual…');
const before = spawnSync(process.execPath, [fileURLToPath(new URL('./respaldo.mjs', import.meta.url))], {stdio: 'inherit', env: process.env});
if (before.status !== 0) throw new Error('No se pudo crear el respaldo previo; no se restaura nada.');

// 5-6. Restauración en una base temporal (nombres cortos: nunca se truncan a 63 caracteres sobre la base real).
const sufijo = randomBytes(4).toString('hex');
const temporal = `innovatech_erp_restaurar_${sufijo}`, anterior = `innovatech_erp_anterior_${sufijo}`;
console.log('3/6 Restaurando en una base temporal…');
ok(`CREATE DATABASE ${temporal} OWNER innovatech_owner`, 'crear la base temporal');
try {
  ok(`REVOKE TEMPORARY ON DATABASE ${temporal} FROM PUBLIC`, 'permisos de la base');
  const comentario = ok(`SELECT shobj_description(oid,'pg_database') FROM pg_database WHERE datname='${database}'`, 'comentario');
  if (comentario) ok(`COMMENT ON DATABASE ${temporal} IS '${comentario.replaceAll("'", "''")}'`, 'comentario');
  const r = await pgRestore(['-d', temporal, '--no-owner', '--exit-on-error', '--single-transaction']);
  if (r.status !== 0) throw new Error(`pg_restore falló: ${r.error.slice(0, 800)}`);
} catch (e) {
  psql(`DROP DATABASE IF EXISTS ${temporal}`);
  throw new Error(`${e.message}\nLa base ${database} quedó intacta.`);
}

// 7. Intercambio atómico y verificación de la restaurada.
console.log('4/6 Intercambiando las bases…');
ok(`SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname IN ('${database}','${temporal}') AND pid<>pg_backend_pid()`, 'cerrar conexiones');
ok(`BEGIN; ALTER DATABASE ${database} RENAME TO ${anterior}; ALTER DATABASE ${temporal} RENAME TO ${database}; COMMIT;`, 'intercambio');
console.log('5/6 Verificando la base restaurada (marcador, historial y frontera de privilegios)…');
try {
  const pool = new pg.Pool({...ownerDb(config), max: 1});
  try {
    const c = await pool.connect();
    try {
      await c.query('BEGIN READ ONLY');
      await checkDatabaseIdentity(c, config, await readMigrations());
      await checkRuntimePrivilegeBoundary(c);
      if ((await c.query("SELECT has_database_privilege('innovatech_api',current_database(),'TEMPORARY') AS t")).rows[0].t) {
        throw new Error('PERMISOS_INCOMPATIBLES: el runtime puede crear tablas temporales.');
      }
    } finally {await c.query('ROLLBACK').catch(() => {}); c.release();}
  } finally {await pool.end();}
} catch (e) {
  ok(`SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname='${database}' AND pid<>pg_backend_pid()`, 'cerrar conexiones');
  ok(`BEGIN; ALTER DATABASE ${database} RENAME TO ${temporal}; ALTER DATABASE ${anterior} RENAME TO ${database}; COMMIT;`, 'deshacer el intercambio');
  psql(`DROP DATABASE IF EXISTS ${temporal}`);
  throw new Error(`La base restaurada no pasó la verificación (${e.message}). Se deshizo el intercambio: ${database} quedó como estaba.`);
}

// 8. La base anterior ya no hace falta: la conserva el respaldo del paso 2.
console.log('6/6 Retirando la base anterior…');
ok(`DROP DATABASE ${anterior}`, 'retirar la base anterior');
console.log(`Base ${database} restaurada desde ${basename(origen)} y verificada. Inicie de nuevo la API (npm run erp:api).`);
