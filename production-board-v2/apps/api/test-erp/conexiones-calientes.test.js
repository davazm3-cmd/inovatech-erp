import {test, after} from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import {owner, sesion, nuevaApp, cliente, config} from './helpers.js';
import {calentarConexiones} from '../src/conexiones.js';

// Conexiones calientes (§13.17, ajuste técnico sin decisión): el proceso que lo pide (server.js y la prueba de volumen) abre
// al arrancar las `max` conexiones del pool, las calienta con las lecturas que registran los módulos (las listas del tablero)
// y las conserva (min = max): no se cierran a los 10 s de inactividad. pool.max y connectionTimeoutMillis no cambian.
after(async () => {await owner.end();});

// Las conexiones de la API (innovatech_api) en la base de prueba; al cerrarse, su proceso del servidor tarda un momento en irse.
const conexionesApi = async () => Number((await owner.query(`SELECT count(*) AS n FROM pg_stat_activity
  WHERE datname=current_database() AND usename=$1`, [config.db.user])).rows[0].n);

test('al arrancar, la API con calentarConexiones abre y calienta sus max conexiones y las conserva inactivas', async () => {
  const antes = await conexionesApi();
  const lineas = [];
  const app = await nuevaApp({calentarConexiones: true, registro: l => lineas.push(l)});
  try {
    await app.ready();
    const ev = lineas.find(l => l.evento === 'conexiones_calientes');
    assert.ok(ev, JSON.stringify(lineas));
    assert.equal(ev.conexiones, config.db.max, 'todas las conexiones del pool (max no cambia)');
    assert.ok(ev.lecturas >= 2, 'las listas de Órdenes y de Producción › Unidades');
    assert.equal(await conexionesApi() - antes, config.db.max);
    // Más allá de la inactividad de 10 s del pool, siguen abiertas (min = max).
    await new Promise(r => setTimeout(r, 11000));
    assert.equal(await conexionesApi() - antes, config.db.max, 'no se cierran por inactividad');
    const http = cliente(app), s = await sesion('coordinador');
    assert.equal((await http.get(s, '/api/v1/tablero/ordenes')).status, 200);
    assert.equal((await http.get(s, '/api/v1/produccion/unidades')).status, 200);
  } finally {
    await app.close();
  }
  let quedan = await conexionesApi();
  for (let i = 0; i < 40 && quedan > antes; i++) {await new Promise(r => setTimeout(r, 100)); quedan = await conexionesApi();}
  assert.equal(quedan, antes, 'al cerrar la API no queda ninguna conexión');
});

test('sin la opción (las pruebas), el pool no abre ni calienta sus conexiones al arrancar', async () => {
  const antes = await conexionesApi();
  const lineas = [];
  const app = await nuevaApp({registro: l => lineas.push(l)});
  try {
    await app.ready();
    assert.equal(lineas.find(l => l.evento === 'conexiones_calientes'), undefined);
    // Solo la que usó el arranque (laboratorio, versión del esquema, zona horaria).
    assert.ok(await conexionesApi() - antes <= 1);
  } finally {
    await app.close();
  }
});

test('calentar es de mejor esfuerzo: una lectura que falla se registra, la conexión se descarta y el pool sigue sirviendo', async () => {
  const pool = new pg.Pool({...config.db, max: 2});
  const errores = [];
  try {
    const n = await calentarConexiones(pool, [c => c.query('SELECT 1/0')], (donde, e) => errores.push([donde, e.code]));
    assert.equal(n, 2);
    assert.deepEqual(errores, [['pg-calentar', '22012'], ['pg-calentar', '22012']]);
    assert.equal(pool.totalCount, 0, 'las conexiones que fallaron se descartan');
    assert.equal((await pool.query('SELECT 1 AS uno')).rows[0].uno, 1);
    assert.equal(pool.waitingCount, 0);
  } finally {
    await pool.end();
  }
});
