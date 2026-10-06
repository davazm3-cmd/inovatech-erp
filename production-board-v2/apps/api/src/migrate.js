import pg from 'pg';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
import {localConfig, ownerDb} from './config.js';
import {assertAdminTarget, readMigrations, checkDatabaseIdentity, initializeIdentity, checkRuntimePrivilegeBoundary} from './database-identity.js';

export async function migrate(config = localConfig()) {
  assertAdminTarget(config);
  const migrations = await readMigrations();
  const pool = new pg.Pool(ownerDb(config));
  let client;
  try {
    client = await pool.connect();
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock(7130301)');
    const identity = await checkDatabaseIdentity(client, config, migrations, {allowEmpty: true});
    await checkRuntimePrivilegeBoundary(client);
    if (identity.fresh) await initializeIdentity(client, config);
    for (const migration of migrations.slice(identity.applied)) {
      await client.query(migration.sql);
      await client.query('INSERT INTO public.schema_migrations(name,sha256) VALUES($1,$2)',
        [migration.name, migration.sha256]);
      console.log(`Aplicada ${migration.name}`);
    }
    // The applied history must match the explicit runtime privilege contract before it is committed.
    await checkRuntimePrivilegeBoundary(client);
    await client.query('COMMIT');
  } catch (error) {
    if (client) await client.query('ROLLBACK');
    throw error;
  } finally {
    client?.release();
    await pool.end();
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) await migrate();
