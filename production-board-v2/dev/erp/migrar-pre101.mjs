// Solo para la prueba de actualización sintética. Crea el prefijo íntegro hasta 107_captura_ciclo (antes 100)
// en una base nueva y marcada por base-prueba.mjs; nunca modifica una base existente.
import pg from 'pg';
import {cargarConfig, ownerDb} from '../../apps/api/src/config.js';
import {assertAdminTarget, readMigrations, checkDatabaseIdentity, initializeIdentity, checkRuntimePrivilegeBoundary} from '../../apps/api/src/database-identity.js';

const config = cargarConfig();
assertAdminTarget(config);
if (!/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(config.db.database)) throw new Error('pre101 exige una base de prueba');
const migrations = await readMigrations();
const end = migrations.findIndex(({name}) => name === '107_captura_ciclo.sql');
if (end < 0 || migrations[end + 1]?.name !== '108_captura_precios.sql') throw new Error('prefijo 100/101 inesperado');
const pool = new pg.Pool(ownerDb(config));
const client = await pool.connect();
try {
  await client.query('BEGIN');
  await client.query('SELECT pg_advisory_xact_lock(7130301)');
  const marker = (await client.query("SELECT shobj_description(oid,'pg_database') AS marker FROM pg_database WHERE datname=current_database()")).rows[0]?.marker;
  if (marker !== 'entorno-prueba') throw new Error('pre101 exige una base marcada por el arnés');
  const identity = await checkDatabaseIdentity(client, config, migrations, {allowEmpty: true});
  if (!identity.fresh) throw new Error('pre101 exige una base vacía');
  await checkRuntimePrivilegeBoundary(client);
  await initializeIdentity(client, config);
  for (const migration of migrations.slice(0, end + 1)) {
    await client.query(migration.sql);
    await client.query('INSERT INTO public.schema_migrations(name,sha256) VALUES($1,$2)', [migration.name, migration.sha256]);
  }
  await checkRuntimePrivilegeBoundary(client);
  await client.query('COMMIT');
  console.log(`[pre101] ${end + 1} migraciones aplicadas; última ${migrations[end].name}`);
} catch (error) {
  await client.query('ROLLBACK');
  throw error;
} finally {
  client.release();
  await pool.end();
}
