import {test, after} from 'node:test';
import assert from 'node:assert/strict';
import {setTimeout as esperar} from 'node:timers/promises';
import pg from 'pg';
import {owner, config} from './helpers.js';
import {vigilarConexiones} from '../src/conexiones.js';
import {LIMITE_INACTIVA_EN_TRANSACCION, LIMITE_TRANSACCION} from '../src/config.js';
import {poolRuntime} from '../src/conexiones.js';

// A3 (auditoría a6d120d): las conexiones de la API cortan la transacción inactiva a los 30 s y toda transacción a los 60 s
// (transaction_timeout, PostgreSQL 17 o más). Las del dueño (migrar, instalar, semillas, auditoría) no llevan estos límites.
after(async () => {await owner.end();});

const ajustes = async c => (await c.query(`SELECT current_setting('idle_in_transaction_session_timeout') AS inactiva,
  current_setting('transaction_timeout', true) AS total, current_setting('statement_timeout') AS sentencia,
  current_setting('server_version_num')::int AS version`)).rows[0];

test('una conexión de la API lleva los dos límites y conserva el de sentencia', async () => {
  const pool = vigilarConexiones(poolRuntime(config, {max: 1}));
  try {
    const a = await ajustes(pool);
    assert.equal(LIMITE_INACTIVA_EN_TRANSACCION, '30s');
    assert.equal(LIMITE_TRANSACCION, '60s');
    assert.equal(a.inactiva, '30s');
    assert.equal(a.sentencia, '10s');
    if (a.version >= 170000) assert.equal(a.total, '1min');
    else assert.ok(a.total === null || a.total === '', `sin transaction_timeout antes de PostgreSQL 17: ${a.total}`);
  } finally {
    await pool.end();
  }
});

test('una conexión del dueño no lleva los límites de la API', async () => {
  const a = await ajustes(owner);
  assert.equal(a.inactiva, '0');
  if (a.version >= 170000) assert.equal(a.total, '0');
});

test('si la base corta una transacción inactiva, la petición recibe el error y el pool sigue sirviendo', async () => {
  const errores = [];
  // Mismo pool que la API, con el límite bajado a 300 ms solo para no esperar 30 s.
  const pool = vigilarConexiones(new pg.Pool({...config.db, max: 1, options: '-c idle_in_transaction_session_timeout=300ms'}),
    (donde, e) => errores.push([donde, e.code]));
  try {
    const c = await pool.connect();
    let roto = null;
    try {
      await c.query('BEGIN');
      await c.query('SELECT 1');
      await esperar(900);
      await assert.rejects(c.query('SELECT 1'));
    } catch (e) {roto = e;} finally {c.release(true);}
    if (roto) throw roto;
    assert.equal((await pool.query('SELECT 1 AS ok')).rows[0].ok, 1);
    assert.ok(errores.some(([donde]) => donde === 'pg-cliente-en-uso'), JSON.stringify(errores));
  } finally {
    await pool.end();
  }
});
