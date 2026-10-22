import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import {owner, sesion, nuevaApp, cliente, config} from './helpers.js';
import {digest} from '../src/security.js';

// Volumen en CI (2026-10-09): con 20 usuarios en el tablero, el pool de la API (10 conexiones) se llenó y la espera de una
// conexión pasó de 5 s (503 «timeout exceeded when trying to connect»). Cada toma de conexión vuelve a la cola del pool: el
// gancho onRequest autenticaba por el pool (cinco consultas sueltas) y luego refrescaba la sesión, siete tomas por petición
// además de la de la ruta. Aquí se fija el presupuesto: una lectura toma DOS conexiones del pool de la API (el refresco de la
// sesión y la transacción de la ruta) y nunca una anidada dentro de su transacción.
let app, http;
const S = {};
const tomas = [];
let contando = false, abiertas = 0;
const conectarOriginal = pg.Pool.prototype.connect;

// Cada toma del pool del runtime (innovatech_api; no el del dueño con el que la prueba prepara datos) se anota con las
// conexiones que la API ya retenía en ese momento: una toma con otra retenida es una conexión anidada.
function retener(c) {
  abiertas++;
  const liberar = c.release;
  c.release = (...a) => {abiertas--; c.release = liberar; return liberar.apply(c, a);};
  return c;
}
before(async () => {
  pg.Pool.prototype.connect = function (cb) {
    if (!contando || this.options.user !== config.db.user) return conectarOriginal.call(this, cb);
    tomas.push({anidada: abiertas > 0});
    if (cb) return conectarOriginal.call(this, (err, c, done) => cb(err, err ? c : retener(c), done));
    return conectarOriginal.call(this).then(retener);
  };
  app = await nuevaApp();
  http = cliente(app);
  for (const u of ['admin', 'coordinador']) S[u] = await sesion(u);
});
after(async () => {
  pg.Pool.prototype.connect = conectarOriginal;
  await app.close(); await owner.end();
});

async function medir(s, url) {
  tomas.length = 0; contando = true;
  try {return await http.get(s, url);} finally {contando = false;}
}

test('una lectura del tablero toma dos conexiones del pool, una tras otra: el refresco de la sesión y la transacción de la ruta', async () => {
  for (const [s, url] of [[S.coordinador, '/api/v1/tablero/ordenes?dias_historial=60'], [S.coordinador, '/api/v1/produccion/unidades?dias_entregadas=30'],
    [S.coordinador, '/api/v1/produccion/historial?dias=30'], [S.admin, '/api/v1/produccion/estructura'], [S.coordinador, '/api/v1/calidad/no-conformidades']]) {
    const r = await medir(s, url);
    assert.equal(r.status, 200, `${url}: ${JSON.stringify(r.body)}`);
    assert.equal(tomas.length, 2, `${url}: ${tomas.length} tomas de conexión (presupuesto: 2)`);
    assert.deepEqual(tomas.filter(t => t.anidada), [], `${url}: tomó una conexión con otra retenida`);
    assert.equal(abiertas, 0, `${url}: dejó una conexión sin liberar`);
  }
});

test('el refresco valida la sesión antes de moverla: la inactividad no la corta (decisión 1) y la revocada responde 401 sin refrescarse', async () => {
  const s = await sesion('coordinador');
  const hash = digest(s.token);
  const visto = async () => (await owner.query('SELECT last_seen_at FROM sessions WHERE token_hash=$1', [hash])).rows[0].last_seen_at;
  await owner.query("UPDATE sessions SET last_seen_at=now()-interval '10 minutes' WHERE token_hash=$1", [hash]);
  const antes = await visto();
  assert.equal((await http.get(s, '/api/v1/produccion/estructura')).status, 200);
  assert.ok((await visto()) > antes, 'una petición válida refresca el último uso');
  // Decisión 1 de cierre (David, 2026-10-21): la sesión no se cierra por inactividad.
  await owner.query("UPDATE sessions SET last_seen_at=now()-interval '31 minutes' WHERE token_hash=$1", [hash]);
  const inactiva = await visto();
  assert.equal((await http.get(s, '/api/v1/produccion/estructura')).status, 200, '31 minutos sin uso no cortan la sesión');
  assert.ok((await visto()) > inactiva, 'y el uso la refresca');
  await owner.query('UPDATE sessions SET last_seen_at=now(),revoked=true WHERE token_hash=$1', [hash]);
  const revocada = await visto();
  const r = await http.get(s, '/api/v1/produccion/estructura');
  assert.equal(r.status, 401); assert.equal(r.body.code, 'SESION_REQUERIDA');
  assert.equal((await visto()).getTime(), revocada.getTime(), 'una sesión revocada no se refresca');
});
