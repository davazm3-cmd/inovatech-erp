import pg from 'pg';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
import {cargarConfig, ownerDb} from './config.js';
import {assertAdminTarget, readMigrations, checkDatabaseIdentity} from './database-identity.js';
import {resolverLaboratorio} from './laboratorio.js';
import {auditarInventario} from './dominio/consistencia-inventario.js';

// Auditoría de consistencia de Inventarios sobre la base configurada (solo lectura, sin bloqueos de escritura). Termina con
// código 1 si alguna comprobación de nivel «error» falla; los avisos se informan sin fallar.
export async function auditar(config = cargarConfig()) {
  assertAdminTarget(config);
  const pool = new pg.Pool(ownerDb(config));
  let client;
  try {
    client = await pool.connect();
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    await checkDatabaseIdentity(client, config, await readMigrations());
    config = await resolverLaboratorio(client, config);
    const r = await auditarInventario(client, config);
    await client.query('COMMIT');
    for (const x of r.checks) {
      const marca = x.failures === 0 ? 'ok   ' : x.level === 'error' ? 'FALLA' : 'aviso';
      console.log(`${marca} ${x.code.padEnd(24)} ${String(x.failures).padStart(4)}  ${x.description}`);
      for (const e of x.failures ? x.examples : []) console.log(`        ${JSON.stringify(e)}`);
    }
    console.log(r.ok ? 'Inventarios consistente.' : 'Inventarios INCONSISTENTE.');
    return r;
  } catch (error) {
    if (client) await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client?.release();
    await pool.end();
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const r = await auditar();
  process.exitCode = r.ok ? 0 : 1;
}
