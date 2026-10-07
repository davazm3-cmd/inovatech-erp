import pg from 'pg';
import {createHash, createHmac, pbkdf2Sync, randomBytes} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
import {cargarConfig, ownerDb} from './config.js';
import {assertAdminTarget, readMigrations, checkDatabaseIdentity, initializeIdentity, checkRuntimePrivilegeBoundary} from './database-identity.js';

// Verificador SCRAM-SHA-256 de PostgreSQL (RFC 5802 / RFC 7677), calculado aquí con node:crypto (H-30, OPE-06): la
// contraseña del runtime nunca viaja ni queda en el texto de una sentencia (que la base puede registrar con
// log_statement o al fallar); solo viaja el verificador, como hace `\password` de psql. Formato que acepta ALTER ROLE:
// SCRAM-SHA-256$<iteraciones>:<sal>$<StoredKey>:<ServerKey>, en base64.
// PostgreSQL aplica SASLprep a la contraseña; para ASCII imprimible es la identidad. Para no calcular un verificador que
// la base no reconozca, se exige ASCII imprimible (las contraseñas generadas lo son).
export function verificadorScram(password, {iteraciones = 4096, sal = randomBytes(16)} = {}) {
  if (typeof password !== 'string' || !/^[\x20-\x7e]{1,500}$/.test(password)) {
    throw new Error('La contraseña del runtime (DB_PASSWORD) debe usar solo caracteres ASCII imprimibles (sin acentos ni ñ).');
  }
  const salted = pbkdf2Sync(Buffer.from(password, 'utf8'), sal, iteraciones, 32, 'sha256');
  const clientKey = createHmac('sha256', salted).update('Client Key').digest();
  const storedKey = createHash('sha256').update(clientKey).digest();
  const serverKey = createHmac('sha256', salted).update('Server Key').digest();
  return `SCRAM-SHA-256$${iteraciones}:${sal.toString('base64')}$${storedKey.toString('base64')}:${serverKey.toString('base64')}`;
}

// Un solo migrador a la vez por CLÚSTER: el bloqueo consultivo 7130301 es por base, pero `innovatech_api` es un rol del
// clúster; dos `migrar` simultáneos (en dos bases del mismo clúster) chocan al cambiar su contraseña con «tuple
// concurrently updated» y el que pierde se revierte entero. Basta con volver a ejecutarlo.
export async function migrate(config = cargarConfig()) {
  assertAdminTarget(config);
  const migrations = await readMigrations();
  // Antes de conectar: un verificador imposible no debe dejar migraciones a medias.
  const verificador = verificadorScram(config.db.password);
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
    // Contraseña del runtime: la de la configuración (en producción, DB_PASSWORD), como verificador SCRAM. Nunca vive en una
    // migración ni en el texto de la sentencia.
    const sql = (await client.query("SELECT format('ALTER ROLE innovatech_api PASSWORD %L', $1::text) AS q", [verificador])).rows[0].q;
    await client.query(sql);
    await client.query('COMMIT');
  } catch (error) {
    if (client) await client.query('ROLLBACK');
    throw error;
  } finally {
    client?.release();
    await pool.end();
  }
}

// Desde la línea de comandos (el arnés de pruebas y `npm run migrar`): si otro migrador del mismo clúster cambió el rol a la vez
// («tuple concurrently updated», XX000), esta transacción ya se revirtió entera; se reintenta unas veces con espera creciente.
export async function migrarConReintento(config = cargarConfig(), {intentos = 5, espera = ms => new Promise(r => setTimeout(r, ms)), ejecutar = migrate} = {}) {
  for (let intento = 1; ; intento++) {
    try {
      return await ejecutar(config);
    } catch (error) {
      const choque = error?.code === 'XX000' && /tuple concurrently updated/.test(String(error.message));
      if (!choque || intento >= intentos) throw error;
      console.error(`Otro migrador cambió el rol innovatech_api a la vez (intento ${intento} de ${intentos}); se reintenta.`);
      await espera(300 * intento);
    }
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) await migrarConReintento();
