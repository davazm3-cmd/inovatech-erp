// Crea (si no existe), migra y siembra una base de PRUEBA de desarrollo en la pila de Compose indicada.
// Solo admite nombres innovatech_erp_local_test_<caso>; nunca toca la base de trabajo innovatech_erp_local.
// Uso: node --env-file-if-exists=.env dev/erp/base-prueba.mjs <caso> [--recrear] [--instalar|--pre101]
//   --recrear: elimina y vuelve a crear ESA base de prueba (desechable por definición) antes de migrar y sembrar.
//   --instalar: en lugar de la semilla de ejemplo, la instalación real (npm run instalar): laboratorio vacío con su primer
//               administrador, la cuenta admin-lab del Keycloak local.
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const [caso, ...flags] = process.argv.slice(2);
if (!caso || !/^[a-z0-9_]{1,40}$/.test(caso)) {
  console.error('uso: node dev/erp/base-prueba.mjs <caso: [a-z0-9_]{1,40}> [--recrear]');
  process.exit(2);
}
const pre101 = flags.includes('--pre101');
if (pre101 && flags.includes('--instalar')) throw new Error('--pre101 y --instalar son incompatibles');
if (flags.some(flag => !['--recrear', '--instalar', '--pre101'].includes(flag))) throw new Error('opción desconocida');
const db = `innovatech_erp_local_test_${caso}`;
const project = process.env.ERP_COMPOSE_PROJECT || 'inovatech-erp-local';
if (!/^[a-z0-9][a-z0-9_-]{2,60}$/.test(project)) throw new Error('ERP_COMPOSE_PROJECT inválido');
const container = `${project}-postgres-1`;
const psql = sql => {
  const r = spawnSync('docker', ['exec', container, 'psql', '-U', 'innovatech_owner', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-Atc', sql], {encoding: 'utf8'});
  if (r.status !== 0) throw new Error(`psql falló: ${r.stderr}`);
  return r.stdout.trim();
};
// Marca de las bases de prueba creadas por este script o por el arnés (dev/erp/entorno-prueba.mjs): solo esas se borran.
const MARCA = 'entorno-prueba';
const estado = psql(`SELECT 'existe:'||coalesce(shobj_description(oid,'pg_database'),'') FROM pg_database WHERE datname='${db}'`);
const existe = estado !== '';
if (existe && flags.includes('--recrear')) {
  if (estado !== `existe:${MARCA}`) {
    console.error(`La base ${db} ya existe y no la creó el arnés de pruebas (sin la marca «${MARCA}»): no se borra. Elija otro caso.`);
    process.exit(3);
  }
  psql(`SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname='${db}' AND pid<>pg_backend_pid()`);
  psql(`DROP DATABASE ${db}`);
  console.log(`Base de prueba ${db} eliminada para recrearla.`);
}
if (!existe || flags.includes('--recrear')) {
  psql(`CREATE DATABASE ${db} OWNER innovatech_owner`);
  psql(`COMMENT ON DATABASE ${db} IS '${MARCA}'`);
  console.log(`Base de prueba ${db} creada en ${container}.`);
}
const env = {...process.env, APP_ENV: 'desarrollo', ERP_DB_NAME: db};
const root = fileURLToPath(new URL('../../', import.meta.url));
// admin-lab del realm local (src/semillas/identidades.js): su subject es fijo.
const ADMIN_LAB = ['--admin-nombre', 'Administración de prueba', '--admin-subject', '55555555-5555-4555-8555-555555555501'];
const steps = pre101 ? [['dev/erp/migrar-pre101.mjs']] : [['apps/api/src/migrate.js'], flags.includes('--instalar') ? ['apps/api/src/instalar.js', ...ADMIN_LAB] : ['apps/api/src/seed.js']];
for (const step of steps) {
  const r = spawnSync(process.execPath, step, {cwd: root, env, stdio: 'inherit'});
  if (r.status !== 0) process.exit(r.status ?? 1);
}
console.log(`Lista: ERP_DB_NAME=${db}`);
