// Reutiliza una base sintética conservada, SOLO como hijo del arnés y en la instancia exclusiva de rendimiento.
// No se admite la base de trabajo ni otro proyecto. Después aplica las migraciones actuales sin cambiar la semilla.
import pg from 'pg';
import {spawnSync} from 'node:child_process';
import {cargarConfig, ownerDb} from '../../../apps/api/src/config.js';
import {APPLICATION_ID} from '../../../apps/api/src/database-identity.js';

const cfg = cargarConfig(), source = process.argv[2], target = cfg.db.database;
const name = /^innovatech_erp_local_test_[a-z0-9_]{1,40}$/;
if (cfg.environment !== 'desarrollo' || cfg.db.port !== 55465 || process.env.ERP_COMPOSE_PROJECT !== 'inovatech-escala-20261009'
  || !name.test(source ?? '') || !name.test(target) || source === target) throw new Error('Solo bases sintéticas distintas de la instancia exclusiva');
// Copiar físicamente la base es preparación, no una petición: su plazo es independiente del runtime (10 s).
// Un año sintético (26 000 órdenes, ~9 GB) no se copia en 2 min en un volumen de red: 30 min para preparar.
const PREPARACION_MS = 1800000;
const admin = new pg.Client({...ownerDb(cfg), database: 'postgres', statement_timeout: PREPARACION_MS});
await admin.connect();
try {
  const marks = (await admin.query(`SELECT datname,shobj_description(oid,'pg_database') AS marker FROM pg_database WHERE datname=ANY($1::text[])`, [[source, target]])).rows;
  if (marks.length !== 2 || marks.some(r => r.marker !== 'entorno-prueba')) throw new Error('Origen y destino deben pertenecer al arnés');
  const original = new pg.Client({...ownerDb(cfg), database: source}); await original.connect();
  try {
    const m = (await original.query('SELECT application_id,environment_id FROM innovatech_database_identity')).rows;
    if (m.length !== 1 || m[0].application_id !== APPLICATION_ID || m[0].environment_id !== 'desarrollo') throw new Error('Origen sintético incompatible');
  } finally {await original.end();}
  // El arnés acaba de crear target, sin servidores. No termina conexiones ajenas ni fuerza la copia.
  await admin.query(`DROP DATABASE ${target}`);
  await admin.query(`CREATE DATABASE ${target} TEMPLATE ${source} OWNER innovatech_owner`);
  await admin.query(`COMMENT ON DATABASE ${target} IS 'entorno-prueba'`);
  // CREATE DATABASE TEMPLATE no copia el ACL de la base: repetir la frontera de 001, sin conceder TEMP al runtime.
  await admin.query(`REVOKE TEMPORARY ON DATABASE ${target} FROM PUBLIC`);
} finally {await admin.end();}
const cloned = new pg.Client(ownerDb(cfg)); await cloned.connect();
try {await cloned.query('UPDATE innovatech_database_identity SET database_name=$1', [target]);} finally {await cloned.end();}
const migrated = spawnSync(process.execPath, ['apps/api/src/migrate.js'], {stdio: 'inherit', env: process.env});
if (migrated.status !== 0) process.exit(migrated.status ?? 1);
// Las copias masivas conservadas pueden tener estadísticas anteriores al volumen.
// Actualizarlas solo en la copia desechable; nunca en el origen de la evidencia.
const statistics = new pg.Client({...ownerDb(cfg), statement_timeout: PREPARACION_MS});
await statistics.connect();
try {
  // La evidencia histórica conserva cuatro índices de ensayo ajenos a las migraciones.
  // Retirarlos SOLO del destino evita acreditar rendimiento dependiente de DDL no publicado.
  const ensayos=(await statistics.query(`SELECT indexname,indexdef FROM pg_indexes WHERE schemaname='public'
    AND indexname=ANY($1::text[])`,[['prueba_salud_bitacora','prueba_salud_operaciones','prueba_salud_salidas','prueba_salud_visitas']])).rows;
  for(const x of ensayos) await statistics.query(`DROP INDEX public."${x.indexname}"`);
  console.log(JSON.stringify({preparacion:'índices de ensayo retirados solo de la copia',indices:ensayos}));
  // La replicación histórica insertó números explícitos sin avanzar las identidades.
  // Reparar solamente la copia permite usar comandos reales en los casos adicionales.
  const identities=(await statistics.query(`SELECT c.relname,a.attname,pg_get_serial_sequence('public.'||quote_ident(c.relname),a.attname) AS sequence
    FROM pg_class c JOIN pg_attribute a ON a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped
    WHERE c.relnamespace='public'::regnamespace AND c.relkind='r' AND a.attidentity IN ('a','d')`)).rows;
  const ident=s=>`"${s.replaceAll('"','""')}"`;
  for(const x of identities)await statistics.query(`SELECT setval($1::regclass,greatest(coalesce(max(${ident(x.attname)}),0),1),count(*)>0)
    FROM public.${ident(x.relname)}`,[x.sequence]);
  console.log(`Preparación sintética: ${identities.length} secuencias de identidad alineadas en la copia; origen intacto.`);
  await statistics.query('ANALYZE');
} finally {await statistics.end();}
if (process.argv.length > 3) {
  const run = spawnSync(process.execPath, process.argv.slice(3), {stdio: 'inherit', env: process.env});
  if(run.signal || run.error)console.error(`El verificador no terminó normalmente: ${run.signal ?? run.error.message}`);
  process.exit(run.status ?? 1);
}
